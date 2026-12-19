import test from "node:test";
import assert from "node:assert/strict";
import { createLocalChatModel } from "../src/advisor/local-model.mjs";
import { SyntheticAdvisorModel } from "../src/advisor/runtime.mjs";
import { createTestRuntime } from "./helpers/runtime-with-test-catalog.mjs";

function toolCallResponse(name, args) {
  return new Response(JSON.stringify({
    choices: [{ message: {
      role: "assistant",
      tool_calls: [{ type: "function", function: { name, arguments: JSON.stringify(args) } }]
    } }]
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

test("Agents SDK owns the local model tool cycle and maps its typed tool back to the platform catalog", async () => {
  const previousFetch = globalThis.fetch;
  const requests = [];
  const operations = [];
  globalThis.fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    if (requests.length === 1) {
      return toolCallResponse("canvas_present_intake_form", {
        formId: "family-budget-v2",
        prefillCandidates: []
      });
    }
    return new Response(JSON.stringify({
      choices: [{ message: { role: "assistant", content: "我已整理本次需要核對的每月資料，尚未保存。" } }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const model = createLocalChatModel({
      endpoint: "http://127.0.0.1:11434/v1/chat/completions",
      modelId: "synthetic-framework-integration"
    });
    const catalog = {
      async execute(id, input, context) {
        operations.push({ id, input, runId: context.runId });
        return {
          status: "ok",
          result: {
            form: { formId: input.formId, fields: [{ fieldId: "monthly_income" }] },
            prefill: {}
          }
        };
      }
    };
    const runtime = createTestRuntime({ model, catalog });
    const streamed = [];
    const result = await runtime.startIntent("我想搬屋，請整理每月預算", {
      runId: "run-synthetic-agent-sdk",
      history: [],
      onEvent: (event) => streamed.push(event)
    });

    assert.equal(requests.length, 2, "Runner asks the provider once, runs the tool, then asks for a grounded explanation");
    const exposedToolNames = requests[0].tools.map((item) => item.function.name);
    assert.equal(new Set(exposedToolNames).size, exposedToolNames.length,
      "the run exposes each callable tool once, while keeping form-only and final-confirmation actions out");
    assert.ok(exposedToolNames.length >= 31, "the current planning catalog includes the earlier core tools and newer planning capabilities");
    assert.ok(requests[0].tools.some((item) => item.function.name === "canvas_present_intake_form"));
    assert.ok(requests[0].tools.some((item) => item.function.name === "canvas_present_actual_observation_form"));
    assert.ok(requests[0].tools.some((item) => item.function.name === "canvas_show_chart"));
    assert.equal(requests[0].tools.some((item) => item.function.name === "finance_project_monthly_cashflow"), true,
      "analysis selection is driven by the model's understanding, not a phase keyword gate");
    assert.ok(requests[0].tools.some((item) => item.function.name === "evidence_explain_current_cashflow"));
    assert.ok(requests[0].tools.some((item) => item.function.name === "planning_get_coverage"));
    assert.ok(requests[0].tools.some((item) => item.function.name === "planning_get_goal_history"),
      "the history capability has a runtime schema and is callable by the advisor");
    assert.ok(requests[0].tools.some((item) => item.function.name === "financial_facts_prepare_batch"));
    assert.equal(requests[0].tools.some((item) => item.function.name === "intake_save_conversation_facts"), false);
    assert.equal(requests[0].tool_choice, "auto");
    assert.equal(requests[1].tools.some((item) => item.function.name === "canvas_present_intake_form"), false,
      "the completed form operation cannot repeat in the same run");
    assert.ok(requests[1].tools.some((item) => item.function.name === "planning_get_coverage"),
      "other tools remain available when an explicitly separate user request still needs them");
    assert.equal(requests[1].tool_choice, "auto");
    assert.ok(requests[1].messages.some((item) => item.role === "system" && item.content.includes("budget form now appears alongside the conversation")));
    assert.equal(operations.length, 1);
    assert.equal(operations[0].id, "canvas.present_intake_form", "the SDK-facing underscore name maps to the canonical capability ID");
    assert.equal(operations[0].input.formId, "family-budget-v2");
    assert.equal(result.form.formId, "family-budget-v2");
    assert.equal(result.providerMode, "local-openai-compatible");
    assert.match(result.final.text, /預算表格已打開/u);
    assert.match(result.final.text, /按一次記錄便會保存/u);
    assert.deepEqual(streamed.filter((event) => event.type !== "diagnostic-trace").map((event) => event.type),
      ["started", "thinking-summary", "tool-status", "capability-result", "tool-status", "form", "final"]);
    assert.ok(streamed.some((event) => event.type === "diagnostic-trace" && event.event === "run_context"));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("a natural-language chart request selects one typed Canvas chart backed by platform evidence", async () => {
  const events = [];
  const chartEvidence = {
    evidenceId: "evidence-synthetic-chart",
    revisionId: "revision-synthetic-chart",
    metricId: "monthly_residual_cashflow",
    coverage: "complete_for_metric",
    currency: "HKD",
    unit: "per-month",
    calcPolicyId: "hk-monthly-cashflow-demo-0.1.0",
    flowEvents: [{ series: "proposed", fieldId: "monthly_income", amountCents: "8000000" }]
  };
  const calls = [];
  const runtime = createTestRuntime({
    model: new SyntheticAdvisorModel(),
    catalog: {
      async execute(id, input, context) {
        calls.push({ id, input, currentUserText: context.currentUserText });
        return {
          status: "ok",
          runId: context.runId,
          result: {
            type: "chart-presentation",
            status: "available",
            chartId: input.chartId,
            evidence: chartEvidence,
            readOnly: true
          }
        };
      }
    }
  });
  const result = await runtime.startIntent("可以用圖表拆解每月收入和支出嗎？", {
    runId: "run-synthetic-chart",
    planId: "plan-local-default",
    currentUserText: "可以用圖表拆解每月收入和支出嗎？",
    history: [],
    onEvent: (event) => events.push(event)
  });
  assert.deepEqual(calls, [{
    id: "canvas.show_chart",
    input: { chartId: "monthly_income_expense_breakdown" },
    currentUserText: "可以用圖表拆解每月收入和支出嗎？"
  }]);
  assert.equal(result.chartPresentation.evidence.evidenceId, chartEvidence.evidenceId);
  assert.equal(result.chartPresentation.readOnly, true);
  assert.match(result.final.text, /逐項整理/u);
  assert.ok(events.some((event) => event.type === "chart-presentation" && event.presentation.chartId === "monthly_income_expense_breakdown"));
  assert.equal(events.filter((event) => event.type === "tool-status" && event.status === "completed").length, 1);
});

test("the platform accepts model chart selection by schema without keyword matching", async () => {
  const calls = [];
  const model = {
    providerMode: "synthetic-chart-guard",
    async complete({ phase }) {
      return phase === "understand_intent"
        ? { type: "tool_call", name: "canvas.show_chart", arguments: { chartId: "monthly_income_expense_breakdown" } }
        : { type: "final", message: "已整理圖表。" };
    }
  };
  const runtime = createTestRuntime({
    model,
    catalog: {
      async execute(id, input) {
        calls.push({ id, input });
        return { status: "ok", result: { type: "chart-presentation", status: "available", chartId: input.chartId, evidence: {} } };
      }
    }
  });
  await runtime.startIntent("請比較每月餘額圖表", {
    runId: "run-synthetic-chart-guard",
    planId: "plan-local-default",
    currentUserText: "請比較每月餘額圖表",
    history: []
  });
  assert.deepEqual(calls, [{ id: "canvas.show_chart", input: { chartId: "monthly_income_expense_breakdown" } }]);

  calls.length = 0;
  const unsupported = await runtime.startIntent("請用圖表看看我的投資組合", {
    runId: "run-synthetic-unsupported-chart",
    planId: "plan-local-default",
    currentUserText: "請用圖表看看我的投資組合",
    history: []
  });
  assert.deepEqual(calls, [{ id: "canvas.show_chart", input: { chartId: "monthly_income_expense_breakdown" } }]);
  assert.equal(unsupported.final.text, "已整理圖表。", "the platform leaves semantic intent to the model while keeping chart types fixed");
});

test("natural-language source questions use a typed read-only evidence capability and return it to Canvas", async () => {
  const events = [];
  const evidence = {
    evidenceId: "evidence-synthetic-read-only",
    planId: "plan-local-default",
    revisionId: "revision-synthetic-1",
    coverage: "complete_for_metric",
    valueCents: "1900000",
    sourceFactIds: ["fact-synthetic-income"],
    components: [],
    flowEvents: [],
    limitations: [],
    calcPolicyId: "hk-monthly-cashflow-demo-0.1.0"
  };
  const calls = [];
  const runtime = createTestRuntime({
    model: new SyntheticAdvisorModel(),
    catalog: {
      async execute(id, input) {
        calls.push({ id, input });
        return {
          status: "ok",
          result: {
            type: "analysis-explanation",
            status: "available",
            evidence,
            sourceFacts: [{ factId: "fact-synthetic-income", fieldId: "monthly_income", sourceLabel: "synthetic user entry" }],
            readOnly: true
          }
        };
      }
    }
  });
  const result = await runtime.startIntent("這個每月餘額是怎樣計出來的？", {
    runId: "run-synthetic-source-explanation",
    planId: "plan-local-default",
    history: [],
    onEvent: (event) => events.push(event)
  });
  assert.deepEqual(calls, [{ id: "evidence.explain_current_cashflow", input: {} }]);
  assert.equal(result.analysisExplanation.evidence.evidenceId, evidence.evidenceId);
  assert.equal(result.analysisExplanation.readOnly, true);
  assert.ok(events.some((event) => event.type === "analysis-explanation" && event.explanation.evidence.revisionId === evidence.revisionId));
  assert.match(result.final.text, /沒有更改資料/u);
});

test("natural-language missing-data questions use a typed read-only coverage capability", async () => {
  const events = [];
  const coverage = {
    type: "budget-coverage",
    revisionId: null,
    scopeStatus: "unknown",
    householdCompleteness: "unknown",
    fields: [{ fieldId: "monthly_income", label: "家庭每月實收收入", requiredForAnalysis: true, status: "not_provided" }],
    counts: { provided: 0, explicitlyUnknown: 0, notProvided: 1, requiredNotProvided: 1 },
    readOnly: true
  };
  const calls = [];
  const runtime = createTestRuntime({
    model: new SyntheticAdvisorModel(),
    catalog: {
      async execute(id, input) {
        calls.push({ id, input });
        return { status: "ok", result: coverage };
      }
    }
  });
  const result = await runtime.startIntent("我還差哪些資料？", {
    runId: "run-synthetic-budget-coverage",
    planId: "plan-local-default",
    history: [],
    onEvent: (event) => events.push(event)
  });
  assert.deepEqual(calls, [{ id: "planning.get_coverage", input: {} }]);
  assert.deepEqual(result.budgetCoverage, coverage);
  assert.ok(events.some((event) => event.type === "budget-coverage" && event.coverage.readOnly));
  assert.match(result.final.text, /未填的項目會留空/u);
  assert.doesNotMatch(result.final.text, /\d/u);
});

test("an unexpected capability exception aborts the run and never emits a success or final event", async () => {
  let modelCalls = 0;
  const events = [];
  const model = {
    providerMode: "synthetic-failure-fixture",
    async complete() {
      modelCalls += 1;
      return {
        type: "tool_call",
        name: "canvas.present_intake_form",
        arguments: { formId: "family-budget-v2", prefillCandidates: [] }
      };
    }
  };
  const runtime = createTestRuntime({
    model,
    catalog: { async execute() { throw new Error("synthetic capability failure"); } }
  });
  await assert.rejects(runtime.startIntent("我想搬屋，請整理每月預算", {
    runId: "run-synthetic-tool-error",
    history: [],
    onEvent: (event) => events.push(event)
  }), /synthetic capability failure/u);
  assert.equal(modelCalls, 1, "a failed tool does not silently start another model turn");
  assert.deepEqual(events.filter((event) => event.type === "tool-status").map((event) => event.status), ["running", "failed"]);
  assert.equal(events.some((event) => event.type === "form" || event.type === "final"), false);
});

test("a provider interruption after a successful financial save returns the saved receipt", async () => {
  let modelCalls = 0;
  const fact = {
    fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "48000",
    unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
    validFrom: null, validTo: null, ownerId: null, payerId: null,
    sourceExcerpt: "我每月薪金是 HKD 48,000。"
  };
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-provider-interruption",
      async complete({ phase, recoveryInstruction }) {
        modelCalls += 1;
        if (modelCalls === 1) return { type: "tool_call", name: "financial_facts.prepare", arguments: fact };
        if (modelCalls === 3) {
          assert.equal(phase, "resume_interrupted_tool_run");
          assert.match(recoveryInstruction, /Do not repeat successful writes/u);
        }
        throw new Error("synthetic provider interruption after save");
      }
    },
    catalog: {
      async execute(name) {
        assert.equal(name, "financial_facts.prepare");
        return { status: "ok", result: { type: "financial-fact-save", status: "ok", fact } };
      }
    }
  });
  const result = await runtime.startIntent(fact.sourceExcerpt, {
    runId: "run-synthetic-provider-interruption-after-save",
    planId: "plan-local-default",
    currentUserText: fact.sourceExcerpt,
    history: []
  });

  assert.equal(modelCalls, 3, "the harness gets one bounded recovery attempt after a successful direct save");
  assert.match(result.final.text, /本人每月收入：48,000 HKD/u);
  assert.match(result.final.text, /後續整理回覆未完成/u);
  assert.equal(result.toolResults.length, 1);
});

test("an already cancelled framework run does not invoke its model adapter", async () => {
  const controller = new AbortController();
  controller.abort(new Error("synthetic run cancelled"));
  let modelCalls = 0;
  const runtime = createTestRuntime({
    model: { async complete() { modelCalls += 1; return { type: "final", message: "unexpected" }; } },
    catalog: { async execute() { throw new Error("unexpected tool call"); } }
  });
  await assert.rejects(runtime.startIntent("synthetic cancellation", {
    runId: "run-synthetic-cancelled",
    history: [],
    signal: controller.signal
  }), /synthetic run cancelled/u);
  assert.equal(modelCalls, 0);
});
