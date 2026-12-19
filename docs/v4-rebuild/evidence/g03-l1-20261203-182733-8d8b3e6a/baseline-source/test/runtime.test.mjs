import test from "node:test";
import assert from "node:assert/strict";
import { SyntheticAdvisorModel } from "../src/advisor/runtime.mjs";
import { createTestRuntime } from "./helpers/runtime-with-test-catalog.mjs";
import { explicitlyRequestsUnchangedActualObservation } from "../src/platform/intent-policy.mjs";
import { CapabilityError } from "../src/platform/capabilities.mjs";

process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 = "1";

test("advisor harness executes an allowlisted platform tool and returns to the model for a final reply", async () => {
  const phases = [];
  const executed = [];
  let receivedSessionAnalysis;
  const model = {
    providerMode: "synthetic-test",
    async complete({ phase, recentSessionAnalysis, onPromptFingerprint }) {
      phases.push(phase);
      receivedSessionAnalysis = recentSessionAnalysis;
      onPromptFingerprint?.("a".repeat(64));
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
    conversationId: "conversation-synthetic",
    messageId: "message-synthetic",
    sourceFingerprint: "source-fingerprint-synthetic",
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
  const runContextTrace = result.events.find((event) => event.type === "diagnostic-trace" && event.event === "run_context");
  assert.equal(runContextTrace.planId, "plan-local-default");
  assert.equal(runContextTrace.conversationId, "conversation-synthetic");
  assert.equal(runContextTrace.messageId, "message-synthetic");
  assert.equal(runContextTrace.sourceFingerprint, "source-fingerprint-synthetic");
  assert.equal(runContextTrace.context.currentMessage.included, true);
  assert.ok(result.events.some((event) => event.type === "diagnostic-trace" && event.event === "effective_prompt_fingerprint" && event.fingerprint === "a".repeat(64)));
  assert.ok(result.events.some((event) => event.type === "diagnostic-trace" && event.event === "tool_call_submitted" &&
    event.capabilityId === "canvas.present_intake_form" && event.arguments?.scalarValueCount === 1));
  assert.ok(result.events.some((event) => event.type === "diagnostic-trace" && event.event === "tool_result" && event.capabilityId === "canvas.present_intake_form"));
  assert.deepEqual(streamedEvents, result.events, "the harness publishes each user-visible event as it is produced");
});

test("a partial direct save resumes once and records the remaining explicit financial fact", async () => {
  const currentUserText = "本人月薪 HKD 40,000；每月預算家用 HKD 8,000。";
  const phases = [];
  const executed = [];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-interrupted-save-test",
      async complete({ phase, tools, toolResults, recoveryInstruction }) {
        phases.push(phase);
        if (phase === "save_current_state_financial_facts") return {
          type: "tool_call",
          name: "financial_facts.prepare_batch",
          arguments: { facts: [{
            fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "40000",
            unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
            validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "本人月薪 HKD 40,000"
          }] }
        };
        if (phase === "save_current_state_monthly_budgets" && !recoveryInstruction) throw new Error("synthetic interrupted follow-up");
        if (phase === "save_current_state_monthly_budgets" && recoveryInstruction) {
          assert.match(recoveryInstruction, /Do not repeat successful writes/u);
          assert.equal(toolResults.length, 1);
          assert.equal(toolResults[0].name, "financial_facts_prepare_batch");
          assert.equal(toolResults[0].value.result.type, "financial-fact-batch-save");
          assert.equal(tools.some((tool) => tool.function.name === "financial_facts_prepare_batch"), false,
            "the recovered run must not offer a second write of the saved fact");
          assert.equal(tools.some((tool) => tool.function.name === "cashflow_record_monthly_budget_batch"), true,
            "the remaining monthly budget capability stays available");
          return {
            type: "tool_call",
            name: "cashflow.record_monthly_budget_batch",
            arguments: { entries: [{
              flowType: "expense", categoryId: "household", customLabel: null, amount: "8000",
              sourceExcerpt: "每月預算家用 HKD 8,000"
            }] }
          };
        }
        assert.equal(phase, "explain_monthly_cashflow_save");
        assert.equal(toolResults.length, 2);
        assert.equal(toolResults[1].value.result.type, "monthly-cashflow-save");
        return { type: "final", message: "月薪和每月家用預算已記錄。" };
      }
    },
    catalog: {
      async execute(name) {
        executed.push(name);
        if (name === "financial_facts.prepare_batch") return {
          status: "ok", result: { type: "financial-fact-batch-save", status: "ok", facts: [], receipts: [], planRevisionId: "rev-synthetic-1" }
        };
        assert.equal(name, "cashflow.record_monthly_budget_batch");
        return { status: "ok", result: { type: "monthly-cashflow-save", status: "saved", savedCount: 1, planRevisionId: "rev-synthetic-2" } };
      }
    }
  });

  const streamedEvents = [];
  const result = await runtime.startIntent(currentUserText, {
    planId: "plan-local-default", currentUserText, history: [], onEvent: (event) => streamedEvents.push(event)
  });

  assert.deepEqual(phases, ["save_current_state_financial_facts", "save_current_state_monthly_budgets", "save_current_state_monthly_budgets", "explain_monthly_cashflow_save"]);
  assert.deepEqual(executed, ["financial_facts.prepare_batch", "cashflow.record_monthly_budget_batch"]);
  assert.equal(result.final.text, "月薪和每月家用預算已記錄。");
  assert.equal(result.toolResults.length, 2);
  assert.ok(streamedEvents.some((event) => event.type === "thinking-summary" && /正在接續整理/u.test(event.text)));
  const submitted = result.events.filter((event) => event.type === "diagnostic-trace" && event.event === "tool_call_submitted");
  const receipts = result.events.filter((event) => event.type === "diagnostic-trace" && event.event === "tool_result");
  assert.equal(submitted[0].dataVersionBefore, null);
  assert.equal(receipts[0].dataVersionBefore, null);
  assert.equal(receipts[0].dataVersionAfter, "rev-synthetic-1");
  assert.equal(submitted[1].dataVersionBefore, "rev-synthetic-1", "the second call starts from the first call's accepted version");
  assert.equal(receipts[1].dataVersionBefore, "rev-synthetic-1");
  assert.equal(receipts[1].dataVersionAfter, "rev-synthetic-2");
});

test("provider budget rejection after a direct save propagates as a provider boundary, not incomplete semantics", async () => {
  const currentUserText = "請保存每月預算：家用 HKD 1,000。";
  let modelCalls = 0;
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-provider-budget-test",
      async complete() {
        modelCalls += 1;
        if (modelCalls === 1) return {
          type: "tool_call",
          name: "cashflow.record_monthly_budget_batch",
          arguments: { entries: [{ flowType: "expense", categoryId: "household", customLabel: null,
            amount: "1000", sourceExcerpt: "每月預算：家用 HKD 1,000" }] }
        };
        const error = new Error("synthetic request slot exhausted before fetch");
        error.chatGPTRunDiagnostic = { code: "provider_budget_exceeded", budgetReason: "request_limit" };
        throw error;
      }
    },
    catalog: { async execute(name) {
      assert.equal(name, "cashflow.record_monthly_budget_batch");
      return { status: "ok", result: { type: "monthly-cashflow-save", status: "saved", savedCount: 1,
        planRevisionId: "rev-synthetic-budget-save" } };
    } }
  });
  await assert.rejects(runtime.startIntent(currentUserText, {
    planId: "plan-local-default", currentUserText, history: []
  }), (error) => {
    assert.equal(modelCalls, 2, "the runtime makes no third model attempt after the budget boundary rejection");
    assert.equal(error.chatGPTRunDiagnostic.code, "provider_budget_exceeded");
    assert.equal(error.northstarTurnProgress.providerIncomplete, false);
    assert.equal(error.northstarTurnProgress.toolResults.length, 1);
    assert.equal(error.northstarTurnProgress.toolResults[0].result.type, "monthly-cashflow-save");
    assert.equal(error.northstarTurnProgress.toolResults[0].result.status, "saved");
    return true;
  });
});

test("mixed current-state intake can save monthly budgets and distinct facts in one tool loop", async () => {
  const currentUserText = "本人月薪 HKD 40,000；現金 HKD 250,000；每月預算家用 HKD 8,000；每年旅遊預算 HKD 72,000。";
  const phases = [];
  const executed = [];
  const budgetInput = { entries: [{
    flowType: "expense", categoryId: "household", customLabel: null, amount: "8000",
    sourceExcerpt: "每月預算家用 HKD 8,000"
  }] };
  const factsInput = { facts: [
    {
      fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "40000",
      unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "本人月薪 HKD 40,000"
    },
    {
      fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null, value: "250000",
      unit: "currency_amount", currency: "HKD", cadence: null, temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "現金 HKD 250,000"
    },
    {
      fieldId: "as_is_annual_travel_budget", subjectId: null, financialItemId: null, value: "72000",
      unit: "currency_amount", currency: "HKD", cadence: "yearly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "每年旅遊預算 HKD 72,000"
    }
  ] };
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-mixed-intake-test",
      async complete({ phase, tools, toolResults, toolChoice }) {
        phases.push(phase);
        if (phase === "save_current_state_financial_facts") {
          assert.equal(toolResults.length, 0);
          assert.deepEqual(tools.map((tool) => tool.function.name), ["financial_facts_prepare_batch"]);
          assert.deepEqual(toolChoice, { type: "function", function: { name: "financial_facts_prepare_batch" } });
          return { type: "tool_call", name: "financial_facts.prepare_batch", arguments: factsInput };
        }
        if (phase === "save_current_state_monthly_budgets") {
          assert.equal(toolResults.length, 1);
          assert.equal(toolResults[0].value.result.type, "financial-fact-batch-save");
          assert.deepEqual(tools.map((tool) => tool.function.name), ["cashflow_record_monthly_budget_batch"],
            "after facts save, every explicit monthly budget must be saved before the assistant can finish");
          assert.deepEqual(toolChoice, { type: "function", function: { name: "cashflow_record_monthly_budget_batch" } });
          return { type: "tool_call", name: "cashflow.record_monthly_budget_batch", arguments: budgetInput };
        }
        assert.equal(phase, "explain_monthly_cashflow_save");
        assert.equal(toolResults.length, 2);
        assert.equal(toolResults[1].value.result.type, "monthly-cashflow-save");
        return { type: "final", message: "已記錄月度預算、收入、現金和年度旅遊預算。" };
      }
    },
    catalog: {
      async execute(name, input) {
        executed.push({ name, input });
        if (name === "financial_facts.prepare_batch") {
          return { status: "ok", result: { type: "financial-fact-batch-save", status: "ok", facts: factsInput.facts, receipts: [] } };
        }
        assert.equal(name, "cashflow.record_monthly_budget_batch");
        return { status: "ok", result: { type: "monthly-cashflow-save", status: "saved", savedCount: 1 } };
      }
    }
  });

  const result = await runtime.startIntent(currentUserText, {
    planId: "plan-local-default", currentUserText, history: []
  });

  assert.deepEqual(phases, ["save_current_state_financial_facts", "save_current_state_monthly_budgets", "explain_monthly_cashflow_save"]);
  assert.deepEqual(executed, [
    { name: "financial_facts.prepare_batch", input: factsInput },
    { name: "cashflow.record_monthly_budget_batch", input: budgetInput }
  ]);
  assert.equal(result.toolResults.length, 2);
  assert.match(result.final.text, /年度旅遊預算/u);
});

test("a successful partial batch triggers one repair for the cash missing from its receipt", async () => {
  const currentUserText = "家庭每月收入合共 HKD 87,000，手頭現金有 HKD 980,000。";
  const income = {
    fieldId: "as_is_monthly_income_household", subjectId: null, financialItemId: null,
    value: "87000", unit: "currency_amount", currency: "HKD", cadence: "monthly",
    temporalBasis: "current-state", validFrom: null, validTo: null, ownerId: null, payerId: null,
    sourceExcerpt: "家庭每月收入合共 HKD 87,000"
  };
  const savedBatches = [];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-partial-batch",
      async complete({ phase }) {
        if (phase === "save_current_state_financial_facts") {
          return { type: "tool_call", name: "financial_facts.prepare_batch", arguments: { facts: [income] } };
        }
        return { type: "final", message: "已記錄家庭收入和現金。" };
      }
    },
    catalog: {
      async execute(name, { facts }, context) {
        assert.equal(name, "financial_facts.prepare_batch");
        savedBatches.push({ facts, repair: context.repairCurrentStateFacts });
        return { status: "ok", result: { type: "financial-fact-batch-save", status: "ok", facts, receipts: [] } };
      }
    }
  });
  const result = await runtime.startIntent(currentUserText, { planId: "plan-local-default", currentUserText, history: [] });
  assert.deepEqual(savedBatches.map(({ facts, repair }) => [facts.map(({ fieldId, value }) => [fieldId, value]), repair]), [
    [[["as_is_monthly_income_household", "87000"]], false],
    [[["as_is_cash_on_hand", "980000"]], true]
  ]);
  assert.equal(result.final.text, "已記錄家庭收入和現金。");
});

test("a direct answer to the cash currency question continues from the saved fact", async () => {
  const phases = [];
  const facts = [{
    fieldId: "as_is_cash_on_hand", value: "1200000", unit: "currency_amount",
    currency: null, cadence: null, status: "saved"
  }];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-currency-followup",
      async complete({ phase, toolChoice }) {
        phases.push(phase);
        if (phase === "understand_intent") return { type: "tool_call", name: "financial_facts.list", arguments: {} };
        if (phase === "resolve_cash_currency") {
          assert.equal(toolChoice.function.name, "financial_facts_prepare");
          return { type: "tool_call", name: "financial_facts.prepare", arguments: {
            fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null, value: "1200000",
            unit: "currency_amount", currency: "HKD", cadence: null, temporalBasis: "current-state",
            validFrom: null, validTo: null, ownerId: null, payerId: null,
            sourceExcerpt: "手頭現金 1,200,000", currencyClarificationExcerpt: "港幣"
          } };
        }
        return { type: "final", message: "現金已更新為港幣。" };
      }
    },
    catalog: {
      async execute(name) {
        return name === "financial_facts.list"
          ? { status: "ok", result: { type: "financial-facts-summary", facts } }
          : { status: "ok", result: { type: "financial-fact-save", status: "ok", fact: { ...facts[0], currency: "HKD" } } };
      }
    }
  });
  await runtime.startIntent("港幣。", {
    planId: "plan-local-default", currentUserText: "港幣。",
    history: [
      { role: "user", content: "手頭現金 1,200,000" },
      { role: "assistant", content: "現有手頭現金的幣別未提供；這筆金額是港幣嗎？" }
    ]
  });
  assert.deepEqual(phases, ["understand_intent", "resolve_cash_currency", "explain_tool_result"]);
});

test("a clear monthly budget is a required save step even when no other facts were stated", async () => {
  const currentUserText = "每月預算：家用 HKD 8,000、交通 HKD 1,500。";
  const budgetInput = { entries: [
    { flowType: "expense", categoryId: "household", customLabel: null, amount: "8000", sourceExcerpt: "家用 HKD 8,000" },
    { flowType: "expense", categoryId: "transport", customLabel: null, amount: "1500", sourceExcerpt: "交通 HKD 1,500" }
  ] };
  const phases = [];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-budget-only-intake-test",
      async complete({ phase, tools, toolChoice, toolResults }) {
        phases.push(phase);
        if (phase === "save_current_state_monthly_budgets") {
          assert.equal(toolResults.length, 0);
          assert.deepEqual(tools.map((tool) => tool.function.name), ["cashflow_record_monthly_budget_batch"]);
          assert.deepEqual(toolChoice, { type: "function", function: { name: "cashflow_record_monthly_budget_batch" } });
          return { type: "tool_call", name: "cashflow.record_monthly_budget_batch", arguments: budgetInput };
        }
        assert.equal(phase, "explain_monthly_cashflow_save");
        assert.equal(toolResults[0].value.result.savedCount, 2);
        return { type: "final", message: "兩項月度預算已記錄。" };
      }
    },
    catalog: {
      async execute(name, input) {
        assert.equal(name, "cashflow.record_monthly_budget_batch");
        assert.deepEqual(input, budgetInput);
        return { status: "ok", result: { type: "monthly-cashflow-save", status: "saved", savedCount: 2 } };
      }
    }
  });

  const result = await runtime.startIntent(currentUserText, {
    planId: "plan-local-default", currentUserText, history: []
  });
  assert.deepEqual(phases, ["save_current_state_monthly_budgets", "explain_monthly_cashflow_save"]);
  assert.equal(result.toolResults.length, 1);
  assert.match(result.final.text, /兩項月度預算已記錄/u);
});

test("pending monthly expenses are captured, scoped, then clarified in the model's own words", async () => {
  const phases = [];
  const items = [
    { label: "家用", sourceExcerpt: "家用 HKD 9,800" },
    { label: "租樓", sourceExcerpt: "租樓 HKD 17,200" }
  ];
  const captures = items.map((item, index) => ({ captureId: "capture-pending-" + index, ...item, currency: "HKD", version: 1 }));
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-pending-expense-test",
      async complete({ phase, toolChoice, toolResult, tools }) {
        phases.push(phase);
        if (phase === "capture_current_state_monthly_expenses") return {
          type: "tool_call", name: "cashflow.capture_pending_expenses", arguments: { items }
        };
        if (phase === "open_expense_purpose_clarification_scope") {
          assert.equal(toolResult?.result?.type, "pending-monthly-cashflow-captures");
          assert.equal(toolResult?.result?.savedCount, 2);
          assert.deepEqual(tools.map((tool) => tool.function.name), ["cashflow_open_expense_purpose_scope"]);
          assert.deepEqual(toolChoice, { type: "function", function: { name: "cashflow_open_expense_purpose_scope" } });
          return { type: "tool_call", name: "cashflow.open_expense_purpose_scope", arguments: {
            captureIds: captures.map((capture) => capture.captureId)
          } };
        }
        if (phase === "prepare_expense_clarification_question") return {
          type: "tool_call", name: "cashflow.prepare_expense_purpose_followup", arguments: {
            scopeId: "scope-synthetic", questionText: "這些項目是每月預算還是已發生的實際開支？"
          }
        };
        assert.equal(phase, "understand_intent");
        assert.equal(toolResult?.result?.status, "question_prepared");
        assert.equal(tools.some((tool) => tool.function.name === "cashflow_resolve_expense_purpose_scope"), true,
          "the model may resolve this scope on a later turn, not within its own unanswered prompt");
        return { type: "final", message: "已把兩項每月開支保存在待整理清單，尚未納入計算。這些項目是每月預算還是已發生的實際開支？" };
      }
    },
    catalog: {
      async execute(name, input) {
        if (name === "cashflow.capture_pending_expenses") {
          assert.deepEqual(input, { items });
          return { status: "ok", result: { type: "pending-monthly-cashflow-captures", status: "saved", savedCount: 2,
            captures, excludedFromCalculations: true } };
        }
        if (name === "cashflow.prepare_expense_purpose_followup") return { status: "ok", result: {
          type: "expense-purpose-scope", status: "question_prepared", scopeId: input.scopeId, questionText: input.questionText
        } };
        assert.equal(name, "cashflow.open_expense_purpose_scope");
        assert.deepEqual(input, { captureIds: captures.map((capture) => capture.captureId) });
        return { status: "ok", result: { type: "expense-purpose-scope", status: "open", scopeId: "scope-synthetic",
          captureRefs: captures.map((capture) => ({ captureId: capture.captureId, expectedVersion: capture.version })), persisted: true } };
      }
    }
  });

  const result = await runtime.startIntent("每月家用 HKD 9,800，租樓 HKD 17,200。", {
    planId: "plan-local-default", conversationId: "conversation-pending-expense-test", messageId: "message-pending-expense-source",
    currentUserText: "每月家用 HKD 9,800，租樓 HKD 17,200。", history: []
  });
  assert.deepEqual(phases, ["capture_current_state_monthly_expenses", "open_expense_purpose_clarification_scope",
    "prepare_expense_clarification_question", "understand_intent"]);
  assert.equal(result.final.text, "已把兩項每月開支保存在待整理清單，尚未納入計算。這些項目是每月預算還是已發生的實際開支？");
  assert.deepEqual(result.toolResults.map((item) => item.capabilityId), [
    "cashflow.capture_pending_expenses", "cashflow.open_expense_purpose_scope", "cashflow.prepare_expense_purpose_followup"
  ]);
  assert.ok(result.events.some((event) => event.event === "forced_continuation" &&
    event.reason === "new_pending_expense_capture_requires_scope"));
});

test("mixed current-state intake cannot finish before named monthly expenses are captured", async () => {
  const currentUserText = "本人月薪 HKD 52,000；太太月薪 HKD 34,000；手頭現金 HKD 1,200,000。每月家庭開支：我本人 8,000，太太 7,000，家用 10,500，BB 日常 4,200，工人姐姐人工 5,200，租樓 17,500。每年家庭旅遊預算 90,000。";
  const monthlyExpenseItems = [
    { label: "我本人", sourceExcerpt: "我本人 8,000" },
    { label: "太太", sourceExcerpt: "太太 7,000" },
    { label: "家用", sourceExcerpt: "家用 10,500" },
    { label: "BB 日常", sourceExcerpt: "BB 日常 4,200" },
    { label: "工人姐姐人工", sourceExcerpt: "工人姐姐人工 5,200" },
    { label: "租樓", sourceExcerpt: "租樓 17,500" }
  ];
  const facts = [
    {
      fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "52000",
      unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "本人月薪 HKD 52,000"
    },
    {
      fieldId: "as_is_monthly_income_partner", subjectId: null, financialItemId: null, value: "34000",
      unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "太太月薪 HKD 34,000"
    },
    {
      fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null, value: "1200000",
      unit: "currency_amount", currency: "HKD", cadence: null, temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "手頭現金 HKD 1,200,000"
    },
    {
      fieldId: "as_is_annual_travel_budget", subjectId: null, financialItemId: null, value: "90000",
      unit: "currency_amount", currency: null, cadence: "yearly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "每年家庭旅遊預算 90,000"
    }
  ];
  const phases = [];
  const pendingCaptures = monthlyExpenseItems.map((item, index) => ({ captureId: "capture-" + index, ...item, currency: "HKD", version: 1 }));
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-mixed-ambiguous-expense-intake-test",
      async complete({ phase, tools, toolChoice, toolResults, toolResult }) {
        phases.push(phase);
        if (phase === "save_current_state_financial_facts") {
          assert.deepEqual(tools.map((tool) => tool.function.name), ["financial_facts_prepare_batch"]);
          assert.deepEqual(toolChoice, { type: "function", function: { name: "financial_facts_prepare_batch" } });
          return { type: "tool_call", name: "financial_facts.prepare_batch", arguments: { facts } };
        }
        if (phase === "capture_current_state_monthly_expenses") {
          assert.equal(toolResults.length, 1, "the fact receipt is available before capturing the expenses");
          assert.equal(toolResults[0].value.result.type, "financial-fact-batch-save");
          assert.deepEqual(tools.map((tool) => tool.function.name), ["cashflow_capture_pending_expenses"]);
          assert.deepEqual(toolChoice, { type: "function", function: { name: "cashflow_capture_pending_expenses" } });
          return { type: "tool_call", name: "cashflow.capture_pending_expenses", arguments: { items: monthlyExpenseItems } };
        }
        if (phase === "open_expense_purpose_clarification_scope") {
          assert.equal(toolResult?.result?.savedCount, 6);
          assert.equal(toolResults.length, 2, "both financial facts and captures are visible before opening a scope");
          assert.deepEqual(tools.map((tool) => tool.function.name), ["cashflow_open_expense_purpose_scope"]);
          assert.deepEqual(toolChoice, { type: "function", function: { name: "cashflow_open_expense_purpose_scope" } });
          return { type: "tool_call", name: "cashflow.open_expense_purpose_scope", arguments: {
            captureIds: pendingCaptures.map((capture) => capture.captureId)
          } };
        }
        if (phase === "prepare_expense_clarification_question") return {
          type: "tool_call", name: "cashflow.prepare_expense_purpose_followup", arguments: {
            scopeId: "scope-mixed-intake", questionText: "這些每月金額是預算，還是已發生的實際開支？"
          }
        };
        assert.equal(phase, "understand_intent");
        assert.equal(toolResult?.result?.status, "question_prepared");
        assert.equal(toolResult?.result?.scopeId, "scope-mixed-intake");
        return { type: "final", message: "已把 6 項每月開支保存在待整理清單，未納入計算。你提到的年度旅遊預算仍保留原來週期。這些每月金額是預算，還是已發生的實際開支？" };
      }
    },
    catalog: {
      async execute(name, input) {
        if (name === "financial_facts.prepare_batch") {
          return { status: "ok", result: { type: "financial-fact-batch-save", status: "ok", facts, receipts: [] } };
        }
        if (name === "cashflow.capture_pending_expenses") {
          assert.deepEqual(input, { items: monthlyExpenseItems });
          return { status: "ok", result: { type: "pending-monthly-cashflow-captures", status: "saved", savedCount: 6,
            captures: pendingCaptures, excludedFromCalculations: true } };
        }
        if (name === "cashflow.prepare_expense_purpose_followup") return { status: "ok", result: {
          type: "expense-purpose-scope", status: "question_prepared", scopeId: input.scopeId, questionText: input.questionText
        } };
        assert.equal(name, "cashflow.open_expense_purpose_scope");
        assert.deepEqual(input, { captureIds: pendingCaptures.map((capture) => capture.captureId) });
        return { status: "ok", result: { type: "expense-purpose-scope", status: "open", scopeId: "scope-mixed-intake",
          captureRefs: pendingCaptures.map((capture) => ({ captureId: capture.captureId, expectedVersion: capture.version })), persisted: true } };
      }
    }
  });

  const result = await runtime.startIntent(currentUserText, {
    planId: "plan-local-default", conversationId: "conversation-mixed-intake", messageId: "message-mixed-intake",
    currentUserText, history: []
  });

  assert.deepEqual(phases, [
    "save_current_state_financial_facts",
    "capture_current_state_monthly_expenses",
    "open_expense_purpose_clarification_scope",
    "prepare_expense_clarification_question",
    "understand_intent"
  ]);
  assert.equal(result.toolResults[1].result.savedCount, 6);
  assert.match(result.final.text, /6 項每月開支/u);
  assert.match(result.final.text, /預算，還是已發生的實際開支/u);
  assert.doesNotMatch(JSON.stringify(result.toolResults[1].result.captures), /每年家庭旅遊/u);
});

test("a single monthly expense total is not forced into category pending captures", async () => {
  const currentUserText = "每月家庭開支總額 HKD 30,000。";
  let observedToolChoice;
  let observedPhase;
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-monthly-expense-total-test",
      async complete({ phase, tools, toolChoice }) {
        observedPhase = phase;
        observedToolChoice = toolChoice;
        assert.equal(tools.some((tool) => tool.function.name === "cashflow_capture_pending_expenses"), true,
          "the capability remains available if the model determines that named expense lines were supplied");
        return { type: "final", message: "這是未分類的每月總額，不會自行拆分類別。" };
      }
    },
    catalog: { async execute() { throw new Error("A monthly total should not be forced into category capture."); } }
  });

  await runtime.startIntent(currentUserText, {
    planId: "plan-local-default", currentUserText, history: []
  });

  assert.equal(observedPhase, "understand_intent");
  assert.equal(observedToolChoice, "auto");
});

test("a clear multi-amount budget list uses direct save tools instead of a blank form", async () => {
  let offeredTools = [];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete({ tools }) {
        offeredTools = tools.map((tool) => tool.function.name);
        return { type: "final", message: "已整理。" };
      }
    },
    catalog: { async execute() { throw new Error("No tool call expected."); } }
  });
  await runtime.startIntent("每月日常必需品 HKD 4,200，交通 HKD 1,500，都是預算。", {
    planId: "plan-local-default", currentUserText: "每月日常必需品 HKD 4,200，交通 HKD 1,500，都是預算。", history: []
  });
  assert.equal(offeredTools.includes("canvas_present_monthly_cashflow_form"), false);
  assert.equal(offeredTools.includes("cashflow_record_monthly_budget_batch"), true);
});

test("an explicit request to open the budget form keeps the form tool available", async () => {
  let offeredTools = [];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete({ phase, tools }) {
        if (phase === "understand_intent") {
          offeredTools = tools.map((tool) => tool.function.name);
          return { type: "final", message: "可以。" };
        }
        return { type: "final", message: "可以。" };
      }
    },
    catalog: { async execute() { throw new Error("No tool call expected."); } }
  });
  await runtime.startIntent("請打開預算表格，我想手動輸入。", {
    planId: "plan-local-default", currentUserText: "請打開預算表格，我想手動輸入。", history: []
  });
  assert.equal(offeredTools.includes("canvas_present_monthly_cashflow_form"), true);
});

test("advisor harness exposes grouped fact intake as one direct save without a confirmation tool", async () => {
  const facts = [{
    fieldId: "monthly_childcare_estimate", subjectId: null, financialItemId: null, value: "350000",
    unit: "minor_currency_unit", currency: "HKD", cadence: "monthly",
    temporalBasis: "current-state", validFrom: null, validTo: null, ownerId: null, payerId: null,
    sourceExcerpt: "每月照顧費估算 HKD 3,500"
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
        return { type: "final", message: "資料已記錄。" };
      }
    },
    catalog: {
      async execute(name, input) {
        executed.push({ name, input });
        return { status: "ok", result: { type: "financial-fact-batch-save", status: "ok", persisted: true, facts, receipts: [{ receiptId: "receipt-synthetic" }] } };
      }
    }
  });
  const result = await runtime.startIntent("我想先記下這筆每月照顧費估算", {
    planId: "plan-local-default", currentUserText: "我想先記下這筆每月照顧費估算", history: []
  });
  assert.equal(calls, 2);
  assert.deepEqual(phases, ["understand_intent", "explain_tool_result"]);
  assert.deepEqual(executed, [{ name: "financial_facts.prepare_batch", input: { facts } }]);
  assert.equal(result.capabilityResult.type, "financial-fact-batch-save");
  assert.match(result.final.text, /已記錄/u);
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
        if (phase === "save_current_state_financial_facts") return {
          type: "tool_call",
          name: "financial_facts.prepare_batch",
          arguments: { facts: [{
            fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "72000",
            unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
            validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "我的月薪港幣 72,000 元"
          }] }
        };
        assert.equal(toolResult?.result?.type, "capability-error");
        assert.equal(toolResult?.result?.status, "invalid");
        assert.equal(tools.some((tool) => tool.function.name === "financial_facts_prepare_batch"), false,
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
  const rejectedToolTrace = result.events.find((event) => event.type === "diagnostic-trace" && event.event === "tool_result" &&
    event.capabilityId === "financial_facts.prepare_batch");
  assert.equal(rejectedToolTrace.result.resultStatus, "invalid");
  assert.equal(rejectedToolTrace.dataVersionAfter, null,
    "a rejected operation does not claim a post-operation revision that was not returned by the platform");
  assert.deepEqual(events.filter((event) => event.type === "tool-status").map((event) => event.status), ["running", "failed"]);
  assert.equal(events.some((event) => event.type === "final"), true);
});

test("an invalid monthly-budget batch can be corrected once before the capability is blocked", async () => {
  const currentUserText = "每月預算均為 HKD：家用 9,000。";
  const firstInput = { entries: [{ flowType: "expense", categoryId: "other", customLabel: null, amount: "9000", sourceExcerpt: "家用 9,000" }] };
  const correctedInput = {
    sharedCurrencyExcerpt: "均為 HKD",
    entries: [{ flowType: "expense", categoryId: "household", customLabel: null, amount: "9000", sourceExcerpt: "家用 9,000" }]
  };
  let modelCalls = 0;
  let capabilityCalls = 0;
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-monthly-budget-retry-test",
      async complete({ phase, toolResult, tools }) {
        modelCalls += 1;
        if (modelCalls === 1) return {
          type: "tool_call",
          name: "cashflow.record_monthly_budget_batch",
          arguments: firstInput
        };
        if (modelCalls === 2) {
          assert.equal(phase, "explain_monthly_cashflow_save");
          assert.equal(toolResult?.result?.type, "capability-error");
          assert.equal(toolResult?.result?.status, "invalid");
          const budgetTool = tools.find((tool) => tool.function.name === "cashflow_record_monthly_budget_batch");
          assert.ok(budgetTool, "the budget tool stays available for one corrected attempt");
          assert.deepEqual(budgetTool.function.parameters.properties.entries.items.properties.categoryId.enum,
            ["housing", "daily_essentials", "transport", "household", "childcare", "education", "travel", "insurance", "tax", "debt_repayment", "healthcare", "subscriptions", "other", "unclassified"],
            "the model receives only category IDs accepted by the platform");
          return { type: "tool_call", name: "cashflow.record_monthly_budget_batch", arguments: correctedInput };
        }
        assert.equal(toolResult?.result?.type, "monthly-cashflow-save");
        assert.equal(toolResult?.result?.status, "saved");
        assert.equal(tools.some((tool) => tool.function.name === "cashflow_record_monthly_budget_batch"), false,
          "a successful save blocks another write in the same turn");
        return { type: "final", message: "家用月預算已記錄。" };
      }
    },
    catalog: {
      async execute(name, input) {
        capabilityCalls += 1;
        if (capabilityCalls === 1) throw new CapabilityError("invalid", "分類和金額未能核對。 ");
        assert.equal(name, "cashflow.record_monthly_budget_batch");
        assert.deepEqual(input, correctedInput);
        return { status: "ok", result: { type: "monthly-cashflow-save", status: "saved", savedCount: 1 } };
      }
    }
  });

  const result = await runtime.startIntent(currentUserText, {
    planId: "plan-local-default", currentUserText, history: []
  });
  assert.equal(modelCalls, 3);
  assert.equal(capabilityCalls, 2);
  assert.equal(result.toolResults.length, 2);
  assert.equal(result.toolResults[0].result.status, "invalid");
  assert.equal(result.toolResults[1].result.status, "saved");
  assert.equal(result.final.text, "家用月預算已記錄。");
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
  assert.equal(result.toolResults.length, 2, "the deduplicated result remains in the run state so the model cannot repeat the same capability");
  assert.equal(result.toolResults[1].result.type, "tool-call-deduplicated");
});

test("a duplicate read-only call is recorded and blocks the same read from the next model request", async () => {
  let modelCalls = 0;
  let capabilityCalls = 0;
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-repeat-read-test",
      async complete({ toolResult, tools }) {
        modelCalls += 1;
        const listAvailable = tools.some((tool) => tool.function.name === "cashflow_list_pending_expenses");
        if (modelCalls === 1) {
          assert.equal(listAvailable, true);
          return { type: "tool_call", name: "cashflow.list_pending_expenses", arguments: {} };
        }
        if (modelCalls === 2) {
          assert.equal(toolResult?.result?.type, "pending-monthly-cashflow-captures");
          assert.equal(listAvailable, true, "one successful read is reusable before a duplicate is actually proposed");
          return { type: "tool_call", name: "cashflow.list_pending_expenses", arguments: {} };
        }
        assert.equal(toolResult?.result?.type, "tool-call-deduplicated");
        assert.equal(listAvailable, false, "the duplicate result blocks another identical read loop");
        return { type: "final", message: "我已查看目前待整理項目。" };
      }
    },
    catalog: {
      async execute(name) {
        capabilityCalls += 1;
        assert.equal(name, "cashflow.list_pending_expenses");
        return { status: "ok", result: { type: "pending-monthly-cashflow-captures", captures: [], scopes: [], count: 0 } };
      }
    }
  });
  const result = await runtime.startIntent("請查看目前待整理項目", {
    planId: "plan-local-default", currentUserText: "請查看目前待整理項目", history: []
  });
  assert.equal(modelCalls, 3);
  assert.equal(capabilityCalls, 1);
  assert.equal(result.toolResults.length, 2);
  assert.equal(result.toolResults[1].result.type, "tool-call-deduplicated");
});

test("opening an expense scope requires the model to author and register its natural-language question", async () => {
  const calls = [];
  const scopeId = "monthly-expense-purpose-scope:synthetic-runtime-question";
  const questionText = "這幾項是每月預算，還是已發生的實際開支？";
  let modelCalls = 0;
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-scope-question-test",
      async complete({ phase, toolChoice, toolResult, tools }) {
        modelCalls += 1;
        if (modelCalls === 1) return { type: "tool_call", name: "cashflow.open_expense_purpose_scope", arguments: { captureIds: ["capture-synthetic-1"] } };
        if (modelCalls === 2) {
          assert.equal(phase, "prepare_expense_clarification_question");
          assert.deepEqual(toolChoice, { type: "function", function: { name: "cashflow_prepare_expense_purpose_followup" } });
          assert.deepEqual(tools.map((tool) => tool.function.name), ["cashflow_prepare_expense_purpose_followup"]);
          assert.equal(toolResult?.result?.scopeId, scopeId);
          return { type: "tool_call", name: "cashflow.prepare_expense_purpose_followup", arguments: { scopeId, questionText } };
        }
        assert.equal(toolResult?.result?.status, "question_prepared");
        assert.equal(toolResult?.result?.questionText, questionText);
        return { type: "final", message: "資料已保存為待整理項目。" + questionText };
      }
    },
    catalog: {
      async execute(name, input) {
        calls.push({ name, input });
        if (name === "cashflow.open_expense_purpose_scope") return { status: "ok", result: {
          type: "expense-purpose-scope", status: "open", scopeId, captureRefs: [{ captureId: "capture-synthetic-1", expectedVersion: 1 }]
        } };
        assert.equal(name, "cashflow.prepare_expense_purpose_followup");
        return { status: "ok", result: { type: "expense-purpose-scope", status: "question_prepared", scopeId, questionText: input.questionText } };
      }
    }
  });
  const result = await runtime.startIntent("每月家用金額 HKD 1,000，未分預算或實際", {
    planId: "plan-local-default", currentUserText: "每月家用金額 HKD 1,000，未分預算或實際", history: []
  });
  assert.deepEqual(calls.map((item) => item.name), ["cashflow.open_expense_purpose_scope", "cashflow.prepare_expense_purpose_followup"]);
  assert.equal(result.toolResults.length, 2);
  assert.ok(result.final.text.includes(questionText));
  assert.ok(result.events.some((event) => event.event === "forced_continuation" &&
    event.reason === "new_open_scope_requires_model_authored_question"));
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

test("a successful current-state fact save blocks duplicate writes and revision preparation", async () => {
  const currentUserText = "請記錄家庭每月實收收入港幣 92,000 元。";
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-test",
      async complete({ phase, tools }) {
        if (phase === "save_current_state_financial_facts") return {
          type: "tool_call",
          name: "financial_facts.prepare_batch",
          arguments: { facts: [{
            fieldId: "as_is_monthly_income_household", subjectId: null, financialItemId: null, value: "92000",
            unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
            validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: currentUserText
          }] }
        };
        assert.equal(tools.some((tool) => tool.function.name === "intake_get_session_draft"), false);
        assert.equal(tools.some((tool) => tool.function.name === "financial_facts_prepare_batch"), false);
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
        return { status: "ok", result: { type: "financial-fact-batch-save", status: "ok", facts: [], receipts: [] } };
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
  assert.match(result.final.text, /填上日期、餘額和需要的戶口簡稱/u);

  const unchangedText = "請記錄一筆現金戶口餘額未變";
  const unchanged = await runtime.startIntent(unchangedText, {
    planId: "plan-local-default", currentUserText: unchangedText, history: []
  });
  assert.equal(unchanged.actualObservationAction, "unchanged");
  assert.ok(unchanged.events.some((event) => event.type === "actual-observation-form" && event.observationAction === "unchanged"));
  assert.match(unchanged.final.text, /列出可沿用的記錄/u);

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
