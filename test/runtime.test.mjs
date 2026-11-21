import test from "node:test";
import assert from "node:assert/strict";
import { SyntheticAdvisorModel } from "../src/advisor/runtime.mjs";
import { createTestRuntime } from "./helpers/runtime-with-test-catalog.mjs";
import { explicitlyRequestsUnchangedActualObservation } from "../src/platform/intent-policy.mjs";
import { CapabilityError } from "../src/platform/capabilities.mjs";

test("advisor harness executes an allowlisted platform tool and returns to the model for a final reply", async () => {
  const phases = [];
  const executed = [];
  let receivedSessionAnalysis;
  const model = {
    providerMode: "synthetic-test",
    async complete({ phase, recentSessionAnalysis }) {
      phases.push(phase);
      receivedSessionAnalysis = recentSessionAnalysis;
      if (phase === "understand_intent") return {
        type: "tool_call",
        name: "canvas.present_intake_form",
        arguments: { formId: "family-budget-v2", prefillCandidates: [] }
      };
      return { type: "final", message: "請核對共享 Canvas。" };
    }
  };
  const catalog = {
    async execute(name, input, context) {
      executed.push({ name, input, context });
      return { status: "ok", result: { form: { formId: "family-budget-v2", fields: [] }, prefill: {} } };
    }
  };
  const runtime = createTestRuntime({ model, catalog });
  const streamedEvents = [];
  const result = await runtime.startIntent("想整理合成搬屋安排", {
    planId: "plan-local-default",
    currentUserText: "想整理合成搬屋安排",
    recentSessionAnalysis: { type: "session-only-financial-analysis", persisted: false, evidence: { coverage: "complete_for_metric" } },
    history: [],
    onEvent: (event) => streamedEvents.push(event)
  });
  assert.deepEqual(phases, ["understand_intent", "explain_form"]);
  assert.equal(executed.length, 1);
  assert.equal(executed[0].name, "canvas.present_intake_form");
  assert.equal(executed[0].context.planId, "plan-local-default");
  assert.deepEqual(receivedSessionAnalysis, { type: "session-only-financial-analysis", persisted: false, evidence: { coverage: "complete_for_metric" } });
  assert.equal(result.form.formId, "family-budget-v2");
  assert.equal(result.final.text, "請核對共享 Canvas。");
  assert.ok(result.events.some((event) => event.type === "form"));
  assert.deepEqual(streamedEvents, result.events, "the harness publishes each user-visible event as it is produced");
});

test("advisor harness exposes grouped fact intake as one user-review action and withholds its confirmation tool", async () => {
  const facts = [{
    fieldId: "monthly_childcare_estimate", subjectId: null, financialItemId: null, value: "350000",
    unit: "minor_currency_unit", currency: "HKD", cadence: "monthly", certainty: "estimate",
    temporalBasis: "user-stated-current-month", validFrom: null, validTo: null, ownerId: null, payerId: null
  }];
  const executed = [];
  let calls = 0;
  const phases = [];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete({ phase, tools }) {
        calls += 1;
        phases.push(phase);
        if (phase === "understand_intent") {
          assert.ok(tools.some((tool) => tool.function.name === "financial_facts_prepare_batch"));
          assert.equal(tools.some((tool) => tool.function.name === "financial_facts_confirm_batch"), false,
            "the model may prepare a group but cannot confirm it");
          return { type: "tool_call", name: "financial_facts.prepare_batch", arguments: { facts } };
        }
        return { type: "final", message: "資料已整理成一組候選，請核對後再保存。" };
      }
    },
    catalog: {
      async execute(name, input) {
        executed.push({ name, input });
        return { status: "ok", result: { type: "financial-fact-batch-candidate", persisted: false, candidate: { facts } } };
      }
    }
  });
  const result = await runtime.startIntent("我想先記下這筆每月照顧費估算", {
    planId: "plan-local-default", currentUserText: "我想先記下這筆每月照顧費估算", history: []
  });
  assert.equal(calls, 2);
  assert.deepEqual(phases, ["understand_intent", "explain_tool_result"]);
  assert.deepEqual(executed, [{ name: "financial_facts.prepare_batch", input: { facts } }]);
  assert.equal(result.capabilityResult.type, "financial-fact-batch-candidate");
  assert.match(result.final.text, /請核對後再保存/u);
});

test("a completed temporary target comparison blocks a duplicate scenario-comparison tool", async () => {
  const phases = [];
  const currentUserText = "一次性搬屋費估計 HK$60,000；每月希望儲蓄 HK$20,000";
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete({ phase, tools }) {
        phases.push(phase);
        if (phase === "understand_intent") return {
          type: "tool_call",
          name: "finance.compare_session_analysis_targets",
          arguments: {
            oneTimeCost: { amount: "60000", sourceExcerpt: "一次性搬屋費估計 HK$60,000" },
            monthlySavingsTarget: { amount: "20000", sourceExcerpt: "每月希望儲蓄 HK$20,000" }
          }
        };
        for (const blocked of ["finance_compare_scenarios", "finance_project_monthly_cashflow", "finance_project_scenario", "finance_compare_monthly_cashflow"]) {
          assert.equal(tools.some((tool) => tool.function.name === blocked), false, blocked + " is redundant after the completed target comparison");
        }
        assert.equal(tools.some((tool) => tool.function.name === "canvas_add_session_note"), false, "a completed one-time comparison is not an instruction to write a note");
        return { type: "final", message: "已完成這次比較。" };
      }
    },
    catalog: {
      async execute() {
        return { status: "ok", result: { type: "session-analysis-comparison", persisted: false } };
      }
    }
  });
  const result = await runtime.startIntent(currentUserText, {
    planId: "plan-local-default", currentUserText, history: [],
    recentSessionAnalysis: { type: "session-only-financial-analysis", persisted: false }
  });
  assert.deepEqual(phases, ["understand_intent", "explain_session_analysis_comparison"]);
  assert.equal(result.final.text, "已完成這次比較。");
});

test("typed platform validation failures return to the model for a clear follow-up", async () => {
  const events = [];
  let modelCalls = 0;
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-validation-recovery-test",
      async complete({ phase, toolResult, tools }) {
        modelCalls += 1;
        if (phase === "understand_intent") return {
          type: "tool_call",
          name: "intake.save_conversation_facts",
          arguments: {
            updates: [{
              fieldId: "monthly_income",
              amount: "72000",
              certainty: "confirmed",
              sourceExcerpt: "我的月薪港幣 72,000 元"
            }]
          }
        };
        assert.equal(toolResult?.result?.type, "capability-error");
        assert.equal(toolResult?.result?.status, "invalid");
        assert.equal(tools.some((tool) => tool.function.name === "intake_save_conversation_facts"), false,
          "a rejected action is removed from the remaining tool list");
        return { type: "final", message: "這句只說了個人月薪，我需要先確認是不是家庭每月實收收入。" };
      }
    },
    catalog: {
      async execute() {
        throw new CapabilityError("invalid", "我未能確認這是家庭每月實收收入，沒有保存。請先補充清楚。 ");
      }
    }
  });
  const result = await runtime.startIntent("請記下我的月薪港幣 72,000 元。", {
    planId: "plan-local-default",
    currentUserText: "請記下我的月薪港幣 72,000 元。",
    history: [],
    onEvent: (event) => events.push(event)
  });
  assert.equal(modelCalls, 2);
  assert.match(result.final.text, /家庭每月實收收入/u);
  assert.equal(result.conversationFactSave, null);
  assert.equal(result.toolResults[0].result.type, "capability-error");
  assert.deepEqual(events.filter((event) => event.type === "tool-status").map((event) => event.status), ["running", "failed"]);
  assert.equal(events.some((event) => event.type === "final"), true);
});

test("repeated identical tool calls reuse the first result without running the capability again", async () => {
  let modelCalls = 0;
  let capabilityCalls = 0;
  const toolInput = { formId: "family-budget-v2", prefillCandidates: [] };
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-repeat-call-test",
      async complete({ toolResult, tools }) {
        modelCalls += 1;
        if (modelCalls === 1) return { type: "tool_call", name: "canvas.present_intake_form", arguments: toolInput };
        if (modelCalls === 2) {
          assert.equal(toolResult?.result?.form?.formId, "family-budget-v2");
          return { type: "tool_call", name: "canvas.present_intake_form", arguments: toolInput };
        }
        assert.equal(toolResult?.result?.type, "tool-call-deduplicated");
        assert.equal(tools.some((tool) => tool.function.name === "canvas_present_intake_form"), false);
        return { type: "final", message: "表格已準備好，請填寫已知資料。" };
      }
    },
    catalog: {
      async execute() {
        capabilityCalls += 1;
        return { status: "ok", result: { form: { formId: "family-budget-v2", fields: [] }, prefill: {} } };
      }
    }
  });
  const result = await runtime.startIntent("請整理家庭月度預算", {
    planId: "plan-local-default",
    currentUserText: "請整理家庭月度預算",
    history: []
  });
  assert.equal(modelCalls, 3);
  assert.equal(capabilityCalls, 1);
  assert.equal(result.form.formId, "family-budget-v2");
  assert.match(result.final.text, /表格已準備好/u);
  assert.equal(result.toolResults.length, 1);
});

test("a saved actual observation blocks sibling actual-observation writes in the same turn", async () => {
  const calls = [];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete({ phase, tools, toolResult }) {
        if (phase === "understand_intent") return {
          type: "tool_call",
          name: "actuals.record_observation",
          arguments: {
            scopeId: "single_cash_account",
            accountLabel: "日常儲蓄",
            asOfDate: "2026-11-15",
            amount: "128000",
            certainty: "confirmed",
            sourceExcerpt: "請記錄日常儲蓄，2026-11-15 餘額港幣 128,000 元。"
          }
        };
        assert.equal(tools.some((tool) => tool.function.name === "actuals_record_observation"), false);
        assert.equal(tools.some((tool) => tool.function.name === "actuals_prepare_observation"), false);
        assert.equal(tools.some((tool) => tool.function.name === "actuals_correct_observation"), false);
        assert.equal(tools.some((tool) => tool.function.name === "canvas_present_actual_observation_form"), false);
        assert.equal(tools.some((tool) => tool.function.name === "plan_get_assets_liabilities"), false);
        return { type: "final", message: "已記錄這筆現金餘額。" };
      }
    },
    catalog: {
      async execute(name, input) {
        calls.push({ name, input });
        return {
          status: "ok",
          result: {
            type: "actual-observation-save",
            status: "ok",
            observation: { observationId: "actual-synthetic", ...input }
          }
        };
      }
    }
  });
  const result = await runtime.startIntent("請記錄日常儲蓄，2026-11-15 餘額港幣 128,000 元。", {
    planId: "plan-local-default",
    currentUserText: "請記錄日常儲蓄，2026-11-15 餘額港幣 128,000 元。",
    history: []
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "actuals.record_observation");
  assert.match(result.final.text, /已記錄/u);
});

test("a presented prefilled budget form does not trigger a redundant session-draft read", async () => {
  const calls = [];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete({ phase, tools, toolResult }) {
        if (phase === "understand_intent") return {
          type: "tool_call",
          name: "canvas.present_intake_form",
          arguments: {
            formId: "family-budget-v2",
            prefillCandidates: [{ fieldId: "monthly_income", amountCents: "8700000", sourceExcerpt: "全家每月實收收入約港幣 87,000 元" }]
          }
        };
        assert.equal(tools.some((tool) => tool.function.name === "intake_get_session_draft"), false);
        assert.equal(tools.some((tool) => tool.function.name === "intake_get_form_schema"), false);
        assert.equal(tools.some((tool) => tool.function.name === "canvas_add_session_note"), false);
        assert.equal(tools.some((tool) => tool.function.name === "canvas_present_actual_observation_form"), false);
        assert.equal(tools.some((tool) => tool.function.name === "canvas_show_chart"), false);
        assert.equal(toolResult?.result?.prefill?.monthly_income?.amountCents, "8700000");
        return { type: "final", message: "Canvas 草稿已填入家庭每月收入；尚未保存。" };
      }
    },
    catalog: {
      async execute(name, input) {
        calls.push({ name, input });
        return { status: "ok", result: {
          form: { formId: "family-budget-v2", fields: [] },
          prefill: { monthly_income: { amountCents: "8700000", sourceExcerpt: "全家每月實收收入約港幣 87,000 元" } }
        } };
      }
    }
  });
  const result = await runtime.startIntent("只用今次試算資料，不要保存。", {
    planId: "plan-local-default",
    currentUserText: "只用今次試算資料，不要保存。",
    history: []
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "canvas.present_intake_form");
  assert.equal(result.form.formId, "family-budget-v2");
  assert.equal(result.prefill.monthly_income.amountCents, "8700000");
});

test("a successful conversation fact save blocks redundant reads and revision preparation", async () => {
  const currentUserText = "請記錄家庭每月實收收入港幣 92,000 元。";
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete({ phase, tools }) {
        if (phase === "understand_intent") return {
          type: "tool_call",
          name: "intake.save_conversation_facts",
          arguments: { updates: [{ fieldId: "monthly_income", amount: "92000", certainty: "confirmed", sourceExcerpt: currentUserText }] }
        };
        assert.equal(tools.some((tool) => tool.function.name === "intake_get_session_draft"), false);
        assert.equal(tools.some((tool) => tool.function.name === "intake_save_conversation_facts"), false);
        assert.equal(tools.some((tool) => tool.function.name === "canvas_add_session_note"), false);
        assert.equal(tools.some((tool) => tool.function.name === "intake_get_form_schema"), false);
        assert.equal(tools.some((tool) => tool.function.name === "canvas_add_session_note"), false);
        assert.equal(tools.some((tool) => tool.function.name === "plan_get_revision"), false);
        assert.equal(tools.some((tool) => tool.function.name === "plan_prepare_revision"), false);
        return { type: "final", message: "已記錄家庭每月實收收入。" };
      }
    },
    catalog: {
      async execute() {
        return { status: "ok", result: { type: "conversation-fact-save", status: "saved", savedFields: ["monthly_income"] } };
      }
    }
  });
  const result = await runtime.startIntent(currentUserText, {
    planId: "plan-local-default", currentUserText, history: []
  });
  assert.equal(result.final.text, "已記錄家庭每月實收收入。");
});

test("a presented cash-balance form blocks a conflicting monthly budget form in the same turn", async () => {
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete({ phase, tools }) {
        if (phase === "understand_intent") return {
          type: "tool_call",
          name: "canvas.present_actual_observation_form",
          arguments: { observationAction: "record" }
        };
        assert.equal(tools.some((tool) => tool.function.name === "canvas_present_intake_form"), false);
        assert.equal(tools.some((tool) => tool.function.name === "canvas_add_session_note"), false);
        assert.equal(tools.some((tool) => tool.function.name === "canvas_show_chart"), false);
        return { type: "final", message: "現金記錄表格已顯示。" };
      }
    },
    catalog: {
      async execute() {
        return { status: "ok", result: {
          type: "actual-observation-form",
          form: { formId: "cash-observation-v1", fields: [] },
          observationAction: "record",
          available: true
        } };
      }
    }
  });
  const result = await runtime.startIntent("請記錄今天的現金餘額。", {
    planId: "plan-local-default",
    currentUserText: "請記錄今天的現金餘額。",
    history: []
  });
  assert.equal(result.actualObservationForm.formId, "cash-observation-v1");
});

test("advisor harness refuses a model supplied tool outside the platform catalog allowlist", async () => {
  let executeCalled = false;
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete() { return { type: "tool_call", name: "filesystem.read", arguments: {} }; }
    },
    catalog: { async execute() { executeCalled = true; } }
  });
  await assert.rejects(runtime.startIntent("整理合成搬屋安排", {
    planId: "plan-local-default",
    currentUserText: "整理合成搬屋安排",
    history: []
  }), /不支援的功能/u);
  assert.equal(executeCalled, false);
});

test("advisor selects the fixed Actual form only for explicit requests and never pre-fills the unknown date or balance", async () => {
  const phases = [];
  const calls = [];
  const form = {
    formId: "actual-cash-observation-v1",
    fields: [{ fieldId: "asOfDate" }, { fieldId: "amount" }]
  };
  const runtime = createTestRuntime({
    model: new SyntheticAdvisorModel(),
    catalog: {
      async execute(name, input, context) {
        calls.push({ name, input, currentUserText: context.currentUserText });
        return { status: "ok", result: {
            type: "actual-observation-form", form,
            observationAction: explicitlyRequestsUnchangedActualObservation(context.currentUserText) ? "unchanged" : "record",
            available: true
          } };
      }
    }
  });
  const requested = "請記錄一筆現金戶口餘額觀察";
  const result = await runtime.startIntent(requested, {
    runId: "run-synthetic-actual-form",
    planId: "plan-local-default",
    currentUserText: requested,
    history: [],
    onEvent: (event) => phases.push(event.type)
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "canvas.present_actual_observation_form");
  assert.equal(calls[0].currentUserText, requested);
  assert.deepEqual(calls[0].input, { observationAction: "record" });
  assert.equal(result.form, null, "Actual input is not misidentified as the monthly budget form");
  assert.equal(result.actualObservationForm.formId, "actual-cash-observation-v1");
  assert.equal(Object.hasOwn(result.actualObservationForm, "prefill"), false);
  assert.ok(phases.includes("actual-observation-form"));
  assert.match(result.final.text, /日期、餘額和這個金額是否估算/u);

  const unchangedText = "請記錄一筆現金戶口餘額未變";
  const unchanged = await runtime.startIntent(unchangedText, {
    planId: "plan-local-default", currentUserText: unchangedText, history: []
  });
  assert.equal(unchanged.actualObservationAction, "unchanged");
  assert.ok(unchanged.events.some((event) => event.type === "actual-observation-form" && event.observationAction === "unchanged"));
  assert.match(unchanged.final.text, /列出可沿用的一筆記錄/u);

  const ambiguous = await runtime.startIntent("我想看看戶口安排", {
    planId: "plan-local-default", currentUserText: "我想看看戶口安排", history: []
  });
  assert.equal(ambiguous.actualObservationForm, null, "ambiguous account language does not open the write-oriented form");
  const thirdParty = "請記錄我朋友的現金戶口餘額";
  const thirdPartyResult = await runtime.startIntent(thirdParty, {
    planId: "plan-local-default", currentUserText: thirdParty, history: []
  });
  assert.equal(thirdPartyResult.actualObservationForm, null, "third-party balances are not routed into the current household plan");
  const vague = "戶口餘額好似無變";
  const vagueResult = await runtime.startIntent(vague, {
    planId: "plan-local-default", currentUserText: vague, history: []
  });
  assert.equal(vagueResult.actualObservationForm, null, "an unchanged observation still needs an explicit record request");
  assert.equal(calls.length, 2);
});

test("advisor harness routes an explicit session note through its typed platform capability", async () => {
  const phases = [];
  const executed = [];
  const noteText = "synthetic reminder to compare two rent options";
  const model = {
    providerMode: "synthetic-test",
    async complete({ phase }) {
      phases.push(phase);
      if (phase === "understand_intent") return {
        type: "tool_call",
        name: "canvas.add_session_note",
        arguments: { noteText, intentExcerpt: "Please note this" }
      };
      return { type: "final", message: "已將明確要求的筆記放到本次 Canvas。" };
    }
  };
  const catalog = {
    async execute(name, input, context) {
      executed.push({ name, input, context });
      return { status: "ok", result: { note: { noteId: "note-synthetic", text: noteText } } };
    }
  };
  const runtime = createTestRuntime({ model, catalog });
  const result = await runtime.startIntent("Please note this: " + noteText, {
    planId: "plan-local-default",
    currentUserText: "Please note this: " + noteText,
    history: []
  });
  assert.deepEqual(phases, ["understand_intent", "explain_session_note"]);
  assert.equal(executed[0].name, "canvas.add_session_note");
  assert.equal(executed[0].context.currentUserText, "Please note this: " + noteText);
  assert.equal(result.sessionNote.noteId, "note-synthetic");
  assert.ok(result.events.some((event) => event.type === "session-note"));
});

test("advisor harness converts an explicitly selected note through only the approved intake capability", async () => {
  const phases = [];
  const executed = [];
  const noteText = "家庭每月實收收入大約 HK$80,000";
  const model = {
    providerMode: "synthetic-test",
    async complete({ phase, history }) {
      phases.push({ phase, history });
      if (phase === "convert_session_note") return {
        type: "tool_call",
        name: "canvas.present_intake_form",
        arguments: {
          formId: "family-budget-v2",
          prefillCandidates: [{ fieldId: "monthly_income", amountCents: "8000000", sourceExcerpt: noteText }]
        }
      };
      return { type: "final", message: "已整理成待核對欄位，尚未保存。" };
    }
  };
  const catalog = {
    async execute(name, input, context) {
      executed.push({ name, input, context });
      return { status: "ok", result: { form: { formId: "family-budget-v2", fields: [] }, prefill: { monthly_income: { amountCents: "8000000", sourceExcerpt: noteText } } } };
    }
  };
  const runtime = createTestRuntime({ model, catalog });
  const result = await runtime.convertSessionNote({
    noteText,
    noteId: "note-synthetic",
    context: {
      planId: "plan-local-default",
      history: [{ role: "user", content: "prior private turn excluded" }]
    }
  });
  assert.deepEqual(phases.map((item) => item.phase), ["convert_session_note", "explain_session_note_conversion"]);
  assert.deepEqual(phases[0].history, []);
  assert.deepEqual(phases[1].history, []);
  assert.equal(executed.length, 1);
  assert.equal(executed[0].name, "canvas.present_intake_form");
  assert.equal(executed[0].context.currentUserText, noteText);
  assert.equal(result.noteId, "note-synthetic");
  assert.equal(result.prefill.monthly_income.amountCents, "8000000");
});

test("advisor harness rejects a note conversion attempt to call any capability beyond the approved form", async () => {
  let executeCalled = false;
  const runtime = createTestRuntime({
    model: { providerMode: "synthetic-test", async complete() { return { type: "tool_call", name: "canvas.add_session_note", arguments: { noteText: "synthetic note", intentExcerpt: "save this note" } }; } },
    catalog: { async execute() { executeCalled = true; } }
  });
  await assert.rejects(runtime.convertSessionNote({
    noteText: "synthetic note",
    noteId: "note-synthetic",
    context: { planId: "plan-local-default", history: [] }
  }), /不支援的功能/u);
  assert.equal(executeCalled, false);
});

test("synthetic advisor does not treat an annual income note as a monthly value", async () => {
  let executeCalled = false;
  const runtime = createTestRuntime({
    model: new SyntheticAdvisorModel(),
    catalog: { async execute() { executeCalled = true; } }
  });
  const result = await runtime.convertSessionNote({
    noteText: "家庭收入每年 HK$960,000",
    noteId: "note-synthetic-annual",
    context: { planId: "plan-local-default", history: [] }
  });
  assert.equal(result.form, null);
  assert.equal(executeCalled, false);
  assert.match(result.final.text, /不會新增資料/u);
});

test("synthetic advisor emits the required typed status for provided and unknown form corrections", async () => {
  const model = new SyntheticAdvisorModel();
  const provided = await model.complete({
    phase: "update_form_draft",
    text: "每月其他主要開支大約 HK$26,000"
  });
  assert.equal(provided.type, "tool_call");
  assert.equal(provided.name, "intake.update_session_draft");
  assert.deepEqual(provided.arguments.updates, [{
    fieldId: "monthly_commitments",
    status: "provided",
    amount: "26000",
    certainty: "estimate",
    sourceExcerpt: "每月其他主要開支大約 HK$26,000"
  }]);

  const unknown = await model.complete({
    phase: "update_form_draft",
    text: "目前每月租金不清楚"
  });
  assert.deepEqual(unknown.arguments.updates, [{
    fieldId: "current_rent",
    status: "unknown",
    amount: null,
    certainty: null,
    sourceExcerpt: "目前每月租金不清楚"
  }]);
});

test("synthetic advisor can execute a correction tool only when an open form is supplied", async () => {
  const text = "每月其他主要開支大約 HK$26,000";
  const currentFormValues = {
    monthly_income: { amount: "80000", certainty: "estimate" },
    monthly_commitments: { amount: "24000", certainty: "estimate" }
  };
  const calls = [];
  const runtime = createTestRuntime({
    model: new SyntheticAdvisorModel(),
    catalog: {
      async execute(name, input) {
        calls.push({ name, input });
        return {
          status: "ok",
          result: {
            formId: "family-budget-v2",
            values: [
              { fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" },
              { fieldId: "monthly_commitments", amountCents: "2600000", certainty: "estimate" }
            ],
            prefill: { monthly_commitments: { amountCents: "2600000", sourceExcerpt: text } },
            sourceByField: {}
          }
        };
      }
    }
  });
  const result = await runtime.updateFormDraft({
    text,
    formId: "family-budget-v2",
    currentFormValues,
    context: {
      runId: "run-synthetic-form-correction",
      planId: "plan-local-default",
      currentUserText: text,
      currentFormValues,
      history: []
    }
  });
  assert.deepEqual(calls, [{
    name: "intake.update_session_draft",
    input: {
      formId: "family-budget-v2",
      updates: [{
        fieldId: "monthly_commitments",
        status: "provided",
        amount: "26000",
        certainty: "estimate",
        sourceExcerpt: text
      }]
    }
  }]);
  assert.equal(result.formPatch.prefill.monthly_commitments.amountCents, "2600000");
});

test("synthetic advisor asks for focus before a broad child life change and records a child only on explicit request", async () => {
  const model = new SyntheticAdvisorModel();
  const explicit = "我個BB而家大約三個月大，想先整理家庭安排";
  const focusQuestion = await model.complete({ phase: "understand_intent", text: explicit, history: [] });
  assert.equal(focusQuestion.type, "final");
  assert.match(focusQuestion.message, /最想先安排哪一件事/u);

  const chosenFocus = await model.complete({
    phase: "understand_intent",
    text: "我想先處理托兒和住屋預算",
    history: [
      { role: "user", content: explicit },
      { role: "assistant", content: focusQuestion.message }
    ]
  });
  assert.equal(chosenFocus.type, "tool_call");
  assert.equal(chosenFocus.name, "canvas.present_intake_form");

  const explicitRecord = "請記錄子女關係：我個BB而家大約三個月大";
  const candidate = await model.complete({ phase: "understand_intent", text: explicitRecord });
  assert.equal(candidate.type, "tool_call");
  assert.equal(candidate.name, "household.save_member_from_conversation");
  assert.equal(candidate.arguments.sourceExcerpt, explicitRecord);

  const explicitPartnerRecord = "請記錄伴侶關係：我個伴侶";
  const partnerCandidate = await model.complete({ phase: "understand_intent", text: explicitPartnerRecord });
  assert.equal(partnerCandidate.type, "tool_call");
  assert.equal(partnerCandidate.name, "household.save_member_from_conversation");
  assert.equal(partnerCandidate.arguments.sourceExcerpt, explicitPartnerRecord);

  const thirdParty = await model.complete({ phase: "understand_intent", text: "我朋友個BB而家三個月大，想整理家庭安排" });
  assert.equal(thirdParty.type, "final");
  assert.match(thirdParty.message, /第三者/u);

  const thirdPartyPartner = await model.complete({ phase: "understand_intent", text: "請記錄家庭關係：我朋友的伴侶，想整理家庭安排" });
  assert.equal(thirdPartyPartner.type, "final");
  assert.match(thirdPartyPartner.message, /第三者/u);
});

test("model-selected form and member tools are not blocked by keyword gates", async () => {
  const text = "請記錄子女關係：我個BB而家大約三個月大";
  for (const toolCall of [
    { name: "canvas.present_intake_form", arguments: { formId: "family-budget-v2", prefillCandidates: [] } },
    { name: "household.save_member_from_conversation", arguments: { sourceExcerpt: text } }
  ]) {
    const executed = [];
    const runtime = createTestRuntime({
      model: {
        providerMode: "synthetic-test",
        async complete({ phase }) {
          return phase === "understand_intent"
            ? { type: "tool_call", ...toolCall }
            : { type: "final", message: "已按平台資料整理完成。" };
        }
      },
      catalog: { async execute(name) {
        executed.push(name);
        return name === "canvas.present_intake_form"
          ? { status: "ok", result: { form: { formId: "family-budget-v2", fields: [] }, prefill: {} } }
          : { status: "ok", result: { type: "household-member-save", status: "saved", member: { personId: "member-synthetic", relationship: "child", ageObservation: null } } };
      } }
    });
    const result = await runtime.startIntent(text, {
      planId: "plan-local-default",
      currentUserText: text,
      history: []
    });
    assert.deepEqual(executed, [toolCall.name]);
    assert.equal(result.form?.formId === "family-budget-v2" || result.householdMemberSave?.member.personId === "member-synthetic", true);
  }
});

test("harness saves a clear household request and never lets the model confirm a separate plan change", async () => {
  const calls = [];
  const model = {
    providerMode: "synthetic-test",
    async complete({ phase }) {
      if (phase === "understand_intent") return {
        type: "tool_call",
        name: "household.save_member_from_conversation",
        arguments: { sourceExcerpt: "請記錄子女關係：我個BB大約三個月" }
      };
      return { type: "final", message: "家庭關係已記下。" };
    }
  };
  const catalog = {
    async execute(name, input, context) {
      calls.push({ name, input, context });
      return { status: "ok", result: {
        type: "household-member-save",
        status: "saved",
        member: { personId: "member-synthetic", relationship: "child" },
        receipt: { receiptId: "receipt-member-synthetic", revisionId: "revision-member-synthetic" }
      } };
    }
  };
  const runtime = createTestRuntime({ model, catalog });
  const sourceText = "請記錄子女關係：我個BB大約三個月";
  const result = await runtime.startIntent(sourceText, {
    planId: "plan-local-default",
    currentUserText: sourceText,
    history: []
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, "household.save_member_from_conversation");
  assert.equal(calls[0].context.currentUserText, sourceText);
  assert.equal(result.householdMemberSave.status, "saved");
  assert.ok(result.events.some((event) => event.type === "household-member-save" && event.status === "saved"));

  const malicious = createTestRuntime({
    model: { providerMode: "synthetic-test", async complete() {
      return { type: "tool_call", name: "plan.publish_revision", arguments: { candidateId: "candidate-synthetic", confirmationToken: "token-synthetic" } };
    } },
    catalog: { async execute() { throw new Error("must not execute confirmed-write tool from model"); } }
  });
  await assert.rejects(malicious.startIntent(sourceText, {
    planId: "plan-local-default",
    currentUserText: sourceText,
    history: []
  }), /不支援的功能/u);
});
