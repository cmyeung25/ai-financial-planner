import test from "node:test";
import assert from "node:assert/strict";
import { createAdvisorRuntime } from "../src/advisor/runtime.mjs";
import { createCapabilityCatalog, CapabilityError } from "../src/platform/capabilities.mjs";
import { MODEL_TOOLS } from "../src/platform/tool-directory.mjs";
import { normalizeMessage, phaseMessages } from "../src/advisor/local-model.mjs";

process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 = "1";
process.env.NORTHSTAR_ADVISOR_ANSWER = "1";

test("every model tool has one matching catalog contract, and review-only actions stay internal", () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const entries = catalog.listTools();
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const modelIds = MODEL_TOOLS.map((tool) => tool.function.name);

  assert.equal(new Set(modelIds).size, modelIds.length, "model function names are unique");
  for (const tool of MODEL_TOOLS) {
    const entry = byId.get(tool.function.name);
    assert.ok(entry, tool.function.name + " has a catalog entry");
    assert.deepEqual(entry.inputSchema, tool.function.parameters, tool.function.name + " has one matching input schema");
    assert.ok(entry.description && entry.purpose && entry.access && entry.confirmation && entry.presentation,
      tool.function.name + " has complete discovery metadata");
  }
  for (const entry of entries.filter((item) => item.inputSchema)) {
    assert.ok(modelIds.includes(entry.id), entry.id + " has a provider tool schema");
  }

  assert.equal(byId.get("intake.submit_candidate").inputSchema, null,
    "the browser form submit route remains platform-owned and is not a second LLM submission tool");
  assert.equal(modelIds.includes("intake.submit_candidate"), false);
  assert.ok(modelIds.includes("financial_facts.prepare_batch"));
  assert.match(byId.get("cashflow.capture_pending_expenses").description,
    /On later turns, read cashflow\.list_pending_expenses before capturing.*continue with the existing capture and scope IDs.*leave it unresolved/iu);
  assert.match(byId.get("cashflow.record_monthly_budget_batch").description, /exact sourceExcerpt.*omit amount.*reuse the stored amount/u);
  assert.equal(byId.get("cashflow.record_monthly_budget_batch").inputSchema.properties.entries.items.required.includes("amount"), false);
  assert.match(byId.get("cashflow.record_monthly_budget_batch").description, /immediately preceding currency question.*currencyClarificationExcerpt/u);
  assert.equal(byId.get("cashflow.record_monthly_budget_batch").inputSchema.properties.currencyClarificationExcerpt.maxLength, 120);
  assert.ok(modelIds.includes("cashflow.open_expense_purpose_scope"));
  assert.ok(modelIds.includes("cashflow.prepare_expense_purpose_followup"));
  assert.ok(modelIds.includes("cashflow.resolve_expense_purpose_scope"));
  assert.equal(byId.get("cashflow.open_expense_purpose_scope").confirmation, "explicit-user-intent");
  assert.equal(byId.get("cashflow.resolve_expense_purpose_scope").confirmation, "explicit-user-intent");
  assert.match(byId.get("cashflow.resolve_expense_purpose_scope").description,
    /current answer and full conversation context.*purpose=null.*only clarifies currency/iu);
  assert.deepEqual(byId.get("cashflow.resolve_expense_purpose_scope").inputSchema.properties.items.items.required,
    ["captureId", "purpose", "categoryId", "currencyExcerpt"]);
  assert.equal(byId.get("financial_facts.prepare").inputSchema.properties.currencyClarificationExcerpt.maxLength, 120);
  assert.equal(byId.get("financial_facts.prepare_batch").inputSchema.properties.currencyClarificationExcerpt.maxLength, 120);
  assert.equal(modelIds.includes("intake.save_conversation_facts"), false,
    "legacy budget-specific intake is not part of the current-state model tool set");
  assert.ok(modelIds.includes("plan.prepare_revision"), "the single model-facing path validates an open form for review");
  assert.equal(byId.get("plan.publish_revision").confirmation, "explicit-user-confirmation");
  assert.equal(byId.get("comparison.adopt").confirmation, "explicit-user-confirmation");
  assert.match(byId.get("canvas.show_chart").description, /monthly_income_expense_breakdown.*monthly_expense_breakdown.*cashflow_waterfall/);
  assert.match(byId.get("canvas.show_chart").description, /without asking again/);
  assert.match(byId.get("canvas.show_chart").inputSchema.properties.scopeId.description, /only with cash_balance_history/);
  assert.match(byId.get("canvas.show_chart").description, /For every chart except cash_balance_history, pass only chartId/);
  assert.match(byId.get("canvas.present_intake_form").description, /If they ask what information is needed, explain the relevant inputs in chat first; do not open a form just to list them/);
  assert.match(byId.get("canvas.present_intake_form").description, /Open an empty form only when the user clearly asks to start entering data now/u);
  assert.match(byId.get("financial_facts.prepare_batch").description, /Keep each person's amount separate/u);
  assert.match(byId.get("financial_facts.prepare_batch").description, /Do not ask for a second review or confirmation/u);
  assert.match(byId.get("household.save_member_from_conversation").description, /Never call this tool when the current message says not to save/u);
  assert.match(byId.get("actuals.record_observation").description, /Never call this tool when the current message says not to save/u);
  assert.equal(byId.get("actuals.record_observation").inputSchema.properties.certainty, undefined);
  assert.match(byId.get("finance.compare_session_analysis_targets").description,
    /monthlySavingsTarget excerpt must contain 每月 or 每個月.*HKD marker/u);
  assert.match(byId.get("finance.compare_session_analysis_targets").inputSchema.properties.monthlySavingsTarget.anyOf?.[0]?.properties?.sourceExcerpt?.description ??
    byId.get("finance.compare_session_analysis_targets").inputSchema.properties.monthlySavingsTarget.properties?.sourceExcerpt?.description ?? "",
    /每月 or 每個月/iu);
  assert.match(byId.get("canvas.add_session_note").description, /separate, non-financial note.*directly asks you to keep a note/u);
  assert.match(byId.get("canvas.add_session_note").description, /find missing information.*read-only/u);
  assert.match(byId.get("planning.get_coverage").description, /Do not use for a one-time Canvas analysis/);
  assert.match(byId.get("finance.project_monthly_cashflow").description, /When this tool completes a requested comparison, explain both current and proposed balances/);
  assert.match(byId.get("evidence.explain_current_cashflow").description, /restat(?:e|ing), confirm, or explain the current-versus-proposed balances/);
  assert.match(byId.get("financial_facts.prepare_batch").description,
    /use this to preserve clear amounts the user already gave.*do not make them repeat those amounts/u);
  assert.match(byId.get("financial_facts.prepare_batch").description, /without asking the user to label confidence/u);
  assert.match(byId.get("canvas.present_intake_form").description, /If the user only describes a worry.*ask one short question in chat/u);
  assert.match(byId.get("canvas.show_chart").description, /if they ask whether a move will feel tight.*not automatically a chart/u);
  assert.equal(byId.get("financial_facts.prepare_batch").inputSchema.properties.facts.items.properties.certainty, undefined);
  assert.equal(byId.get("financial_facts.prepare_batch").inputSchema.properties.facts.items.properties.sourceExcerpt.type, "string");
  assert.deepEqual(byId.get("intake.update_session_draft").inputSchema.properties.updates.items.required,
    ["fieldId", "status", "amount", "sourceExcerpt"]);
  assert.deepEqual(byId.get("intake.update_session_draft").inputSchema.properties.updates.items.properties.amount.type, ["string", "null"]);
  assert.match(byId.get("intake.update_session_draft").inputSchema.properties.updates.items.properties.sourceExcerpt.description, /field and amount/u);
  assert.match(byId.get("intake.update_session_draft").description, /Do not use this to save newly shared facts.*Never save the plan/u);
  const advisorInstructions = phaseMessages({ phase: "understand_intent", text: "請記下合成資料。" });
  assert.ok(advisorInstructions.some((message) => message.role === "system" && message.content.includes("copy one exact, continuous piece of the user's message")));
  assert.ok(advisorInstructions.some((message) => message.role === "system" &&
    message.content.includes("If its meaning is clear but an optional detail is absent, record what was stated and leave that detail blank")));
  assert.ok(advisorInstructions.some((message) => message.role === "system" && message.content.includes("Do not open an empty form unless the user clearly asks to start entering data now")));
  assert.ok(advisorInstructions.some((message) => message.role === "system" && message.content.includes("If the user's current message says not to save")));
  assert.ok(advisorInstructions.some((message) => message.role === "system" && message.content.includes("one person's salary cannot stand in for the whole household's income")));
  assert.ok(advisorInstructions.some((message) => message.role === "system" && message.content.includes("give one clear next step after the list")));
  assert.ok(advisorInstructions.some((message) => message.role === "system" && message.content.includes("Plan facts belong in the plan facts tool, never duplicated in a note")));
  assert.ok(advisorInstructions.some((message) => message.role === "system" && message.content.includes("what information is missing?")));
  assert.ok(advisorInstructions.some((message) => message.role === "system" && message.content.includes("Do not ask the user to classify a number as estimated or confirmed")));
});

test("model can read saved ActionItems but cannot change their status", () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const entries = new Map(catalog.listTools().map((entry) => [entry.id, entry]));
  const modelIds = MODEL_TOOLS.map((tool) => tool.function.name);

  assert.ok(modelIds.includes("action_items.list"), "the advisor can read user-confirmed follow-up actions");
  assert.ok(entries.get("action_items.list").inputSchema);
  assert.equal(entries.get("action_items.update_status").inputSchema, null,
    "the model cannot directly change a user's follow-up action status");
  assert.equal(modelIds.includes("action_items.update_status"), false);
  assert.equal(entries.get("action_items.update_status").confirmation, "explicit-user-confirmation");
});

test("draft corrections accept plain HKD values and normalize them to cents", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const result = await catalog.execute("intake.update_session_draft", {
    formId: "family-budget-v2",
    updates: [{
      fieldId: "target_rent",
      status: "provided",
      amount: "28000",
      certainty: "estimate",
      sourceExcerpt: "新屋月租更正為大約港幣 28,000 元"
    }]
  }, {
    planId: "plan-local-default",
    runId: "run-synthetic-draft-hkd",
    currentUserText: "新屋月租更正為大約港幣 28,000 元",
    currentFormValues: { target_rent: { amount: "27000", certainty: "estimate" } },
    sourceByField: {}
  });

  assert.equal(result.result.values.find((item) => item.fieldId === "target_rent").amountCents, "2800000");
  assert.equal(result.result.prefill.target_rent.amountCents, "2800000");
});

test("a mixed current-rent and moving sentence saves only the current rent clause", async () => {
  const snapshot = { plan: { planId: "plan-local-default", activeRevisionId: null }, facts: {} };
  const store = {
    async getSnapshot() { return structuredClone(snapshot); },
    async commitBudget({ values }) {
      for (const value of values) snapshot.facts[value.fieldId] = structuredClone(value);
      snapshot.plan.activeRevisionId = "revision-synthetic-rent";
      return { status: "ok", receipt: { receiptId: "receipt-synthetic-rent", revisionId: "revision-synthetic-rent" } };
    }
  };
  const catalog = createCapabilityCatalog({ store });
  const text = "我哋而家每月租金係港幣 18,000 元，另外考慮搬屋，新屋月租開價約 HKD 27,000 元。";
  const excerpt = "我哋而家每月租金係港幣 18,000 元";
  const saved = await catalog.execute("intake.save_conversation_facts", {
    updates: [{ fieldId: "current_rent", amount: "18000", certainty: "confirmed", sourceExcerpt: excerpt }]
  }, { planId: "plan-local-default", runId: "run-synthetic-mixed-rent", currentUserText: text });

  assert.equal(saved.result.status, "saved");
  assert.equal(snapshot.facts.current_rent.amountCents, "1800000");
  assert.equal(Object.hasOwn(snapshot.facts, "target_rent"), false,
    "a proposed rent in the same message is not copied into saved current facts");
});

test("a clearly requested proposed rent can be saved from an exact earlier source excerpt", async () => {
  const snapshot = { plan: { planId: "plan-local-default", activeRevisionId: null }, facts: {} };
  const store = {
    async getSnapshot() { return structuredClone(snapshot); },
    async commitBudget({ values }) {
      for (const value of values) snapshot.facts[value.fieldId] = structuredClone(value);
      snapshot.plan.activeRevisionId = "revision-synthetic-target-rent";
      return { status: "ok", receipt: { receiptId: "receipt-synthetic-target-rent", revisionId: "revision-synthetic-target-rent" } };
    }
  };
  const catalog = createCapabilityCatalog({ store });
  const source = "新屋月租開價大約港幣 27,000 元";
  const intentExcerpt = "我想正式把剛才的新屋月租估算保存到目前計劃";
  const saved = await catalog.execute("intake.save_conversation_facts", {
    updates: [{
      fieldId: "target_rent",
      amount: "27000",
      certainty: "estimate",
      sourceExcerpt: source,
      intentExcerpt
    }]
  }, {
    planId: "plan-local-default",
    runId: "run-synthetic-explicit-target-rent-save",
    currentUserText: intentExcerpt + "，麻煩幫我記低。",
    history: [{ role: "user", content: source }]
  });

  assert.equal(saved.result.status, "saved");
  assert.equal(snapshot.facts.target_rent.amountCents, "2700000");
  assert.equal(snapshot.facts.target_rent.certainty, "estimate");
  assert.equal(saved.result.fields[0].fieldId, "target_rent");
});

test("a proposed rent cannot be saved without a current-turn exact save-intent excerpt", async () => {
  const catalog = createCapabilityCatalog({ store: {
    async getSnapshot() { return { plan: { planId: "plan-local-default", activeRevisionId: null }, facts: {} }; }
  } });
  const source = "新屋月租開價大約港幣 27,000 元";
  await assert.rejects(catalog.execute("intake.save_conversation_facts", {
    updates: [{ fieldId: "target_rent", amount: "27000", certainty: "estimate", sourceExcerpt: source }]
  }, {
    planId: "plan-local-default",
    runId: "run-synthetic-target-rent-no-intent",
    currentUserText: "可否只用這個租金做一次假設試算？",
    history: [{ role: "user", content: source }]
  }), (error) => error instanceof CapabilityError && error.status === "invalid");
});

test("field excerpts cannot hide a nearby third-party source, while a separate user clause still passes", async () => {
  const snapshot = { plan: { planId: "plan-local-default", activeRevisionId: null }, facts: {} };
  const store = {
    async getSnapshot() { return structuredClone(snapshot); },
    async commitBudget({ values }) {
      for (const value of values) snapshot.facts[value.fieldId] = structuredClone(value);
      snapshot.plan.activeRevisionId = "revision-synthetic-income";
      return { status: "ok", receipt: { receiptId: "receipt-synthetic-income", revisionId: "revision-synthetic-income" } };
    }
  };
  const catalog = createCapabilityCatalog({ store });
  const base = { planId: "plan-local-default", runId: "run-synthetic-third-party" };

  await assert.rejects(catalog.execute("intake.save_conversation_facts", {
    updates: [{ fieldId: "monthly_income", amount: "60000", certainty: "confirmed", sourceExcerpt: "家庭每月實收收入為 HKD 60,000" }]
  }, { ...base, currentUserText: "我朋友的家庭每月實收收入為 HKD 60,000" }),
  (error) => error instanceof CapabilityError && error.status === "invalid");

  const mixedText = "我哋家庭每月實收收入為 HKD 80,000，朋友的家庭每月實收收入為 HKD 60,000。";
  const saved = await catalog.execute("intake.save_conversation_facts", {
    updates: [{ fieldId: "monthly_income", amount: "80000", certainty: "confirmed", sourceExcerpt: "我哋家庭每月實收收入為 HKD 80,000" }]
  }, { ...base, runId: "run-synthetic-own-fact", currentUserText: mixedText });
  assert.equal(saved.result.status, "saved");
  assert.equal(snapshot.facts.monthly_income.amountCents, "8000000");
});

test("fact saving prefers a clear prior source when a follow-up repeats the amount without household scope", async () => {
  const snapshot = { plan: { planId: "plan-local-default", activeRevisionId: null }, facts: {} };
  const store = {
    async getSnapshot() { return structuredClone(snapshot); },
    async commitBudget({ values }) {
      for (const value of values) snapshot.facts[value.fieldId] = structuredClone(value);
      snapshot.plan.activeRevisionId = "revision-synthetic-prior-source";
      return { status: "ok", receipt: { receiptId: "receipt-synthetic-prior-source", revisionId: "revision-synthetic-prior-source" } };
    }
  };
  const catalog = createCapabilityCatalog({ store });
  const earlierSource = "我哋全家每月實收收入大約港幣 87,000 元。";
  const currentText = "收入大約港幣 87,000 元，可以按剛才講的記低。";
  const saved = await catalog.execute("intake.save_conversation_facts", {
    updates: [{ fieldId: "monthly_income", amount: "87000", certainty: "confirmed", sourceExcerpt: "實收收入大約港幣 87,000 元" }]
  }, {
    planId: "plan-local-default",
    runId: "run-synthetic-prior-source",
    currentUserText: currentText,
    history: [{ role: "user", content: earlierSource }]
  });

  assert.equal(saved.result.status, "saved");
  assert.equal(snapshot.facts.monthly_income.amountCents, "8700000");
  assert.equal(snapshot.facts.monthly_income.certainty, "estimate",
    "the platform derives estimate status from the exact source wording");
});

test("intake prefill accepts a punctuated source from an earlier user turn", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const source = "我睇中嗰間新屋，月租開價大約港幣 27,000 元。";
  const currentRentSource = "我哋而家每月租金係港幣 18,000 元。";
  const form = await catalog.execute("canvas.present_intake_form", {
    formId: "family-budget-v2",
    prefillCandidates: [
      { fieldId: "target_rent", amountCents: "2700000", sourceExcerpt: source },
      { fieldId: "current_rent", amountCents: "1800000", sourceExcerpt: currentRentSource }
    ]
  }, {
    planId: "plan-local-default",
    runId: "run-synthetic-target-rent-prefill",
    currentUserText: "可以幫我看看還差什麼資料嗎？",
    history: [{ role: "user", content: source + currentRentSource }]
  });

  assert.equal(form.result.prefill.target_rent.amountCents, "2700000");
  assert.equal(form.result.prefill.target_rent.certainty, "estimate");
  assert.equal(form.result.prefill.target_rent.sourceExcerpt, source);
  assert.equal(form.result.prefill.current_rent.certainty, "confirmed");
});

test("intake prefill can verify one amount when the source clause continues with an explanation", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const source = "其他主要開支每月大約港幣 31,000 元，已包括日常開支和債務供款";
  const form = await catalog.execute("canvas.present_intake_form", {
    formId: "family-budget-v2",
    prefillCandidates: [{ fieldId: "monthly_commitments", amountCents: "3100000", sourceExcerpt: source }]
  }, {
    planId: "plan-local-default",
    runId: "run-synthetic-explanatory-prefill",
    currentUserText: "我的每月開支是：" + source + "。"
  });

  assert.equal(form.result.prefill.monthly_commitments.amountCents, "3100000");
  assert.equal(form.result.prefill.monthly_commitments.certainty, "estimate");
});

test("intake prefill rejects a source clause containing multiple amounts", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const source = "我哋家庭實收收入港幣 87,000 元，現有租金港幣 18,000 元";
  await assert.rejects(catalog.execute("canvas.present_intake_form", {
    formId: "family-budget-v2",
    prefillCandidates: [{ fieldId: "monthly_income", amountCents: "8700000", sourceExcerpt: source }]
  }, {
    planId: "plan-local-default",
    runId: "run-synthetic-ambiguous-prefill",
    currentUserText: source
  }), (error) => error instanceof CapabilityError && error.status === "invalid");
});

test("a capability validation failure reaches the next Agents SDK model turn with its safe explanation", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const messagesSeen = [];
  let calls = 0;
  const model = {
    providerMode: "tool-contract-harness-check",
    async complete(request) {
      calls += 1;
      messagesSeen.push(request);
      if (calls === 1) {
        return {
          type: "tool_call",
          name: "canvas.present_intake_form",
          arguments: {
            formId: "family-budget-v2",
            prefillCandidates: [{
              fieldId: "target_rent",
              amountCents: "999000",
              sourceExcerpt: "我睇中嗰間新屋，月租開價大約港幣 27,000 元。"
            }]
          }
        };
      }
      assert.equal(request.phase, "explain_form");
      assert.equal(request.toolResult?.result?.type, "capability-error");
      assert.match(request.toolResult.result.message, /預填金額與用戶原句不相符/u);
      assert.equal(request.tools.some((tool) => tool.function.name === "canvas_present_intake_form"), false,
        "the rejected capability cannot be repeated in the same run");
      const followupMessages = phaseMessages({
        phase: request.phase,
        text: request.text,
        toolResult: request.toolResult,
        toolResults: request.toolResults,
        history: request.history,
        toolDirectory: request.toolDirectory
      });
      assert.ok(followupMessages.some((message) => message.role === "system" &&
        message.content.includes(request.toolResult.result.message)), "the exact platform question is forwarded to the LLM");
      return { type: "final", message: "我沒有填入這項租金，因為金額和你說的不相符。" };
    }
  };
  const runtime = createAdvisorRuntime({ model, catalog });
  const source = "我睇中嗰間新屋，月租開價大約港幣 27,000 元。";
  const result = await runtime.startIntent(source, {
    planId: "plan-local-default",
    runId: "run-synthetic-capability-error-followup",
    currentUserText: source,
    history: []
  });

  assert.equal(calls, 2);
  assert.equal(result.form, null);
  assert.equal(result.final.text, "我沒有填入這項租金，因為金額和你說的不相符。");
});

test("the dated cash form gets a truthful explanation and cannot be opened twice in one run", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  let calls = 0;
  const model = {
    providerMode: "tool-contract-harness-check",
    async complete(request) {
      calls += 1;
      if (calls === 1) {
        return {
          type: "tool_call",
          name: "canvas.present_actual_observation_form",
          arguments: { observationAction: "record" }
        };
      }
      assert.equal(request.phase, "explain_actual_observation_form");
      assert.equal(request.toolResult?.result?.type, "actual-observation-form");
      assert.equal(request.toolResult.result.available, true);
      assert.equal(request.tools.some((tool) => tool.function.name === "canvas_present_actual_observation_form"), false);
      const followupMessages = phaseMessages({
        phase: request.phase,
        text: request.text,
        toolResult: request.toolResult,
        toolResults: request.toolResults,
        history: request.history,
        toolDirectory: request.toolDirectory
      });
      assert.ok(followupMessages.some((message) => message.role === "system" &&
        message.content.includes("The Canvas now shows a form for one dated cash balance")));
      return { type: "final", message: "Canvas 已打開餘額表格；資料尚未保存。" };
    }
  };
  const runtime = createAdvisorRuntime({ model, catalog });
  const result = await runtime.startIntent("請幫我記錄現金餘額", {
    planId: "plan-local-default",
    runId: "run-synthetic-actual-observation-form",
    currentUserText: "請幫我記錄現金餘額",
    history: []
  });

  assert.equal(calls, 2);
  assert.equal(result.actualObservationForm.formId, "actual-cash-observation-v1");
  assert.equal(result.actualObservationAction, "record");
  assert.equal(result.final.text, "Canvas 已打開餘額表格；資料尚未保存。");
});

test("a completed chart request leaves no unrelated tools open in its explanation turn", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const calls = [];
  catalog.execute = async (capabilityId, input) => {
    calls.push({ capabilityId, input });
    return {
      status: "unavailable",
      result: { type: "chart-presentation", status: "unavailable", chartId: input.chartId, message: "目前沒有足夠資料畫出這張圖。" }
    };
  };
  let turns = 0;
  const model = {
    providerMode: "chart-terminal-contract-check",
    async complete(request) {
      turns += 1;
      if (turns === 1) return {
        type: "tool_call",
        name: "canvas.show_chart",
        arguments: { chartId: "monthly_income_expense_breakdown", scopeId: null, accountLabel: null }
      };
      assert.equal(request.phase, "explain_chart");
      assert.equal(request.tools.length, 0, "a displayed chart result ends the chart task; no notes or record-reading tools may be invented next");
      return { type: "final", message: "目前沒有足夠資料畫出這張圖。" };
    }
  };
  const runtime = createAdvisorRuntime({ model, catalog });
  const result = await runtime.startIntent("把每月收入和支出畫成圖表給我看。", {
    planId: "plan-local-default",
    runId: "run-synthetic-chart-terminal",
    currentUserText: "把每月收入和支出畫成圖表給我看。",
    history: []
  });

  assert.equal(turns, 2);
  assert.deepEqual(calls, [{ capabilityId: "canvas.show_chart", input: {
    chartId: "monthly_income_expense_breakdown", scopeId: null, accountLabel: null
  } }]);
  assert.equal(result.final.text, "目前沒有足夠資料畫出這張圖。");
});

test("a rejected chart input returns its platform reason and ends the tool turn", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  catalog.execute = async () => ({
    status: "invalid",
    result: { type: "capability-error", status: "invalid", message: "圖表種類或輸入格式不受支援。" }
  });
  let turns = 0;
  const model = {
    providerMode: "chart-error-contract-check",
    async complete(request) {
      turns += 1;
      if (turns === 1) return { type: "tool_call", name: "canvas.show_chart", arguments: { chartId: "monthly_income_expense_breakdown" } };
      assert.equal(request.phase, "explain_chart");
      assert.equal(request.tools.length, 0);
      const prompts = phaseMessages({ phase: request.phase, text: request.text, toolResult: request.toolResult });
      assert.ok(prompts.some((message) => message.role === "system" && message.content.includes("圖表種類或輸入格式不受支援")));
      return { type: "final", message: "平台未能顯示圖表；圖表設定不受支援。" };
    }
  };
  const runtime = createAdvisorRuntime({ model, catalog });
  const result = await runtime.startIntent("把每月收入和支出畫成圖表給我看。", {
    planId: "plan-local-default",
    runId: "run-synthetic-chart-invalid",
    currentUserText: "把每月收入和支出畫成圖表給我看。",
    history: []
  });
  assert.equal(turns, 2);
  assert.match(result.final.text, /未能顯示圖表/u);
});

test("successful direct saves cannot be repeated by the model in the same turn", async () => {
  for (const scenario of [
    {
      capabilityId: "household.save_member_from_conversation",
      result: { type: "household-member-save", status: "saved" },
      input: { sourceExcerpt: "請記錄我有一名兒子" }
    },
    {
      capabilityId: "actuals.record_observation",
      result: { status: "ok", observation: { observationId: "observation-synthetic" } },
      input: { scopeId: "cash_on_hand", asOfDate: "2026-11-17", amount: "8000", sourceExcerpt: "手頭現金港幣 8,000 元" }
    }
  ]) {
    const catalog = createCapabilityCatalog({ store: {} });
    let executed = 0;
    catalog.execute = async () => {
      executed += 1;
      return { status: "ok", result: scenario.result };
    };
    let turns = 0;
    const model = {
      providerMode: "direct-save-once-contract-check",
      async complete(request) {
        turns += 1;
        if (turns === 1) return { type: "tool_call", name: scenario.capabilityId, arguments: scenario.input };
        assert.equal(request.tools.some((tool) => tool.function.name === scenario.capabilityId.replaceAll(".", "_")), false);
        return { type: "final", message: "已完成這項記錄。" };
      }
    };
    const runtime = createAdvisorRuntime({ model, catalog });
    await runtime.startIntent("記錄一項已說明的資料", {
      planId: "plan-local-default",
      runId: "run-synthetic-direct-save-once-" + scenario.capabilityId,
      currentUserText: "記錄一項已說明的資料",
      history: []
    });
    assert.equal(executed, 1, scenario.capabilityId + " executes only once in one turn");
    assert.equal(turns, 2);
  }
});

test("a missing cash record cannot trigger a fabricated correction or new cash save", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  let executionCount = 0;
  catalog.execute = async () => {
    executionCount += 1;
    return { status: "ok", result: { type: "assets-liabilities-summary", assets: [], assetCoverage: "not_collected" } };
  };
  let turns = 0;
  const model = {
    providerMode: "missing-cash-record-contract-check",
    async complete(request) {
      turns += 1;
      if (turns === 1) return { type: "tool_call", name: "plan.get_assets_liabilities", arguments: {} };
      assert.equal(request.phase, "explain_assets_liabilities");
      for (const id of ["actuals_prepare_observation", "actuals_correct_observation", "actuals_record_observation"]) {
        assert.equal(request.tools.some((tool) => tool.function.name === id), false, id + " is blocked when no prior cash record exists");
      }
      const prompts = phaseMessages({ phase: request.phase, text: request.text, toolResult: request.toolResult });
      assert.ok(prompts.some((message) => message.role === "system" && message.content.includes("no old record is available")));
      return { type: "final", message: "我找不到可更正的舊現金記錄，沒有作出更改。" };
    }
  };
  const runtime = createAdvisorRuntime({ model, catalog });
  const result = await runtime.startIntent("更正我之前記錄的手頭現金餘額。", {
    planId: "plan-local-default",
    runId: "run-synthetic-no-cash-record",
    currentUserText: "更正我之前記錄的手頭現金餘額。",
    history: []
  });

  assert.equal(executionCount, 1);
  assert.equal(turns, 2);
  assert.match(result.final.text, /找不到可更正/u);
});

test("insufficient scenario results tell the LLM which baseline fields block the calculation", () => {
  const result = phaseMessages({
    phase: "explain_tool_result",
    text: "請比較新租金",
    toolResult: {
      result: {
        type: "scenario-comparison",
        comparisons: [{ evidence: {
          coverage: "insufficient",
          baseline: { missingFields: [{ fieldId: "monthly_income", label: "家庭每月實收收入" }] },
          proposed: { missingFields: [{ fieldId: "monthly_income", label: "家庭每月實收收入" }] }
        } }]
      }
    }
  });
  const instruction = result.find((message) => message.role === "system" && message.content.includes("saved baseline is missing"));
  assert.ok(instruction);
  assert.match(instruction.content, /家庭每月實收收入/u);
  assert.match(instruction.content, /no result was calculated/u);
  assert.match(instruction.content, /Do not say the scenario was compared/u);
});

test("saved facts and one-time form drafts stay distinct in advisor replies", () => {
  const toolResults = [{
    name: "intake_save_conversation_facts",
    value: {
      status: "ok",
      result: {
        type: "conversation-fact-save",
        status: "saved",
        fields: [
          { fieldId: "monthly_income", label: "家庭每月實收收入", status: "saved" },
          { fieldId: "current_rent", label: "目前每月租金", status: "saved" }
        ]
      }
    }
  }];
  const formReply = normalizeMessage({ role: "assistant", content: "所有資料都沒有保存。" }, "explain_form", {
    toolResult: { result: { form: {}, prefill: { target_rent: { amountCents: "2700000" } } } },
    toolResults
  });
  assert.match(formReply.message, /已記錄：家庭每月實收收入、目前每月租金/u);
  assert.match(formReply.message, /預計新租金也只在草稿內/u);
  assert.doesNotMatch(formReply.message, /沒有保存/u);

  const analysisReply = normalizeMessage({ role: "assistant", content: "沒有任何資料留下。" }, "explain_analysis", {
    toolResult: { result: { type: "session-only-financial-analysis", persisted: false } },
    toolResults
  });
  assert.match(analysisReply.message, /只供本次參考/u);
  assert.match(analysisReply.message, /之前另行記錄的資料仍在計劃內/u);
});

test("tool receipts override a contradictory form reply and preserve saved versus draft status", () => {
  const coverage = {
    type: "budget-coverage",
    fields: [
      { fieldId: "monthly_income", label: "家庭每月實收收入", status: "provided" },
      { fieldId: "target_rent", label: "預計每月新租金", status: "not_provided" }
    ]
  };
  const reply = normalizeMessage({ role: "assistant", content: "我無法開啟表格，甚麼也沒有保存。" }, "explain_form", {
    toolResult: { result: { form: {}, prefill: { monthly_income: { amountCents: "8700000" }, target_rent: { amountCents: "2700000" } } } },
    toolResults: [{ name: "planning_get_coverage", value: { status: "ok", result: coverage } }]
  });
  assert.match(reply.message, /目前計劃已有記錄：家庭每月實收收入/u);
  assert.match(reply.message, /預算表格仍是草稿，還未記錄/u);
  assert.match(reply.message, /預計新租金也只在草稿內/u);
  assert.doesNotMatch(reply.message, /無法開啟/u);
});

test("coverage replies distinguish a filled draft value from data not yet supplied", () => {
  const coverage = {
    type: "budget-coverage",
    fields: [
      { fieldId: "monthly_income", label: "家庭每月實收收入", status: "provided" },
      { fieldId: "target_rent", label: "預計每月新租金", status: "not_provided" },
      { fieldId: "monthly_commitments", label: "每月其他主要開支", status: "provided" },
      { fieldId: "care_education", label: "每月育兒及教育開支", status: "provided" }
    ]
  };
  const draft = {
    type: "session-draft-summary",
    values: {
      monthly_income: { amountCents: "8700000", status: "provided" },
      target_rent: { amountCents: "2700000", status: "provided" },
      monthly_commitments: { amountCents: "3100000", status: "provided" },
      care_education: { amountCents: "800000", status: "provided" }
    },
    savedFieldIds: ["monthly_income", "monthly_commitments", "care_education"]
  };
  const reply = normalizeMessage({ role: "assistant", content: "新租金尚未提供。" }, "explain_tool_result", {
    toolResult: { status: "ok", result: coverage },
    toolResults: [
      { name: "intake_get_session_draft", value: { status: "ok", result: draft } },
      { name: "planning_get_coverage", value: { status: "ok", result: coverage } }
    ]
  });

  assert.match(reply.message, /目前計劃已記錄/u);
  assert.match(reply.message, /資料區的表格另有尚未記錄的資料/u);
  assert.match(reply.message, /已填：搬屋後租金（每月）/u);
  assert.match(reply.message, /要填的項目已齊，可按「只供本次分析」計算/u);
  assert.doesNotMatch(reply.message, /尚未提供：預計每月新租金/u);
});

test("opening and prefilling a budget form blocks a redundant draft correction in the same turn", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  let calls = 0;
  const model = {
    providerMode: "form-prefill-update-boundary-check",
    async complete(request) {
      calls += 1;
      if (calls === 1) {
        return {
          type: "tool_call",
          name: "canvas.present_intake_form",
          arguments: { formId: "family-budget-v2", prefillCandidates: [] }
        };
      }
      assert.equal(request.tools.some((tool) => tool.function.name === "intake_update_session_draft"), false);
      return { type: "final", message: "表格已打開。" };
    }
  };
  const runtime = createAdvisorRuntime({ model, catalog });
  const result = await runtime.startIntent("顯示家庭預算表格", {
    planId: "plan-local-default",
    runId: "run-synthetic-form-prefill-update-boundary",
    currentUserText: "顯示家庭預算表格",
    history: [],
    currentFormValues: { current_rent: { amount: "18000", certainty: "confirmed" } }
  });

  assert.equal(calls, 2);
  assert.equal(result.form.formId, "family-budget-v2");
});

test("blank intake forms give a concrete next step and keep the draft unsaved", () => {
  const reply = normalizeMessage({ role: "assistant", content: "資料都保存好了。" }, "explain_form", {
    toolResult: { status: "ok", result: { form: { formId: "family-budget-v2" }, prefill: {} } }
  });
  assert.match(reply.message, /目前掌握的每月收入、住屋、主要開支和照顧或教育費/u);
  assert.match(reply.message, /按一次記錄便會保存/u);
  assert.doesNotMatch(reply.message, /資料都保存好了/u);
});

test("unavailable chart replies follow the chart result instead of claiming success", () => {
  const reply = normalizeMessage({ role: "assistant", content: "圖表已顯示。" }, "explain_chart", {
    toolResult: {
      status: "unavailable",
      chartId: "cashflow_balance_comparison",
      message: "目前沒有足夠的已保存資料。",
      choices: []
    }
  });
  assert.match(reply.message, /未能顯示/u);
  assert.match(reply.message, /目前沒有足夠的已保存資料/u);
  assert.doesNotMatch(reply.message, /圖表已顯示/u);
});

test("candidate replies do not hide a successful fact save earlier in the same tool turn", () => {
  const saved = {
    type: "conversation-fact-save",
    status: "saved",
    fields: [{ fieldId: "monthly_income", label: "家庭每月實收收入", status: "saved" }]
  };
  const reply = normalizeMessage({ role: "assistant", content: "所有資料都未保存。" }, "explain_plan_candidate", {
    toolResult: { result: { candidate: { candidateId: "candidate-synthetic" } } },
    toolResults: [{ name: "intake_save_conversation_facts", value: { status: "ok", result: saved } }]
  });
  assert.match(reply.message, /已記錄：家庭每月實收收入/u);
  assert.match(reply.message, /計劃修改已準備好，還未記錄/u);
  assert.doesNotMatch(reply.message, /所有資料都未保存/u);
});

test("save-error replies use the platform reason and current saved coverage", () => {
  const coverage = {
    type: "budget-coverage",
    fields: [{ fieldId: "current_rent", label: "目前每月租金", status: "provided" }]
  };
  const reply = normalizeMessage({ role: "assistant", content: "已經全部保存。" }, "explain_conversation_fact_save", {
    toolResult: { result: { type: "capability-error", message: "新租金未能核對來源，沒有保存。" } },
    toolResults: [{ name: "planning_get_coverage", value: { status: "ok", result: coverage } }]
  });
  assert.match(reply.message, /目前已記錄：目前每月租金/u);
  assert.match(reply.message, /新租金未能核對來源/u);
  assert.doesNotMatch(reply.message, /已經全部保存/u);
});

test("save confirmation states the exact amount without confidence classification", () => {
  const reply = normalizeMessage({ role: "assistant", content: "已記錄資料。" }, "explain_conversation_fact_save", {
    toolResult: { result: { type: "conversation-fact-save", status: "saved" } },
    toolResults: [{
      name: "intake_save_conversation_facts",
      value: {
        status: "ok",
        result: {
          type: "conversation-fact-save",
          status: "saved",
          fields: [{
            fieldId: "care_education",
            label: "每月育兒及教育開支",
            status: "saved",
            amountCents: "320000",
            certainty: "estimate"
          }]
        }
      }
    }]
  });
  assert.match(reply.message, /已記錄：每月育兒及教育開支 HK\$3,200/u);
  assert.doesNotMatch(reply.message, /估算|已核實|已確認/u);
});

test("draft update errors do not claim the form failed to open or the draft changed", () => {
  const reply = normalizeMessage({ role: "assistant", content: "我已成功更新。" }, "explain_form", {
    toolResult: { result: { type: "capability-error", message: "更正內容沒有對應到可核對的原句和核准欄位。" } },
    toolResults: [{ name: "canvas_present_intake_form", value: { status: "ok", result: { form: { formId: "family-budget-v2" } } } }]
  });
  assert.match(reply.message, /資料區原有的預算表格仍在/u);
  assert.match(reply.message, /沒有對應到可核對的原句/u);
  assert.match(reply.message, /沒有記錄新的計劃資料/u);
  assert.doesNotMatch(reply.message, /成功更新/u);
});

test("saved-data questions answer from current coverage even after the user describes a conflicting screen", () => {
  const coverage = {
    type: "budget-coverage",
    fields: [
      { fieldId: "monthly_income", label: "家庭每月實收收入", status: "provided" },
      { fieldId: "current_rent", label: "目前每月租金", status: "provided" },
      { fieldId: "target_rent", label: "預計每月新租金", status: "not_provided" }
    ]
  };
  const reply = normalizeMessage({ role: "assistant", content: "我不能確認有沒有保存。" }, "explain_tool_result", {
    toolResult: { result: { type: "revision-summary", revision: { fields: [] } } },
    toolResults: [{ name: "planning_get_coverage", value: { status: "ok", result: coverage } }]
  });
  assert.match(reply.message, /目前計劃已記錄：家庭每月實收收入、目前每月租金/u);
  assert.match(reply.message, /尚未提供：預計每月新租金/u);
  assert.match(reply.message, /對話告訴我知道的數字，不清楚的項目留空/u);
  assert.doesNotMatch(reply.message, /不能確認/u);
});

test("one-time analysis replies use only exact platform evidence values", () => {
  const complete = normalizeMessage({ role: "assistant", content: "我無法計算。" }, "explain_analysis", {
    toolResult: { result: {
      type: "session-only-financial-analysis",
      evidence: {
        coverage: "complete_for_metric",
        proposed: { valueCents: "2100000" },
        current: { valueCents: "3000000" }
      }
    } }
  });
  assert.match(complete.message, /目前每月餘額約 HK\$30,000/u);
  assert.match(complete.message, /新安排後每月餘額約 HK\$21,000/u);
  assert.match(complete.message, /沒有記錄到計劃/u);

  const incomplete = normalizeMessage({ role: "assistant", content: "已經算好。" }, "explain_analysis", {
    toolResult: { result: {
      type: "session-only-financial-analysis",
      evidence: {
        coverage: "insufficient",
        missingFields: [{ fieldId: "target_rent", label: "預計每月新租金" }]
      }
    } }
  });
  assert.match(incomplete.message, /沒有算出每月餘額/u);
  assert.match(incomplete.message, /預計每月新租金/u);
  assert.doesNotMatch(incomplete.message, /已經算好/u);
});

test("saved cashflow explanation gives the LLM exact display values and allows direct answers", () => {
  const messages = phaseMessages({
    phase: "explain_analysis",
    text: "請告訴我搬屋前後每月各剩多少。",
    toolResult: {
      status: "ok",
      result: {
        type: "cashflow-analysis",
        persisted: true,
        evidence: {
          coverage: "complete_for_metric",
          containsEstimates: true,
          current: { valueCents: "3000000" },
          proposed: { valueCents: "2100000" }
        }
      }
    }
  });
  const systemText = messages.filter((item) => item.role === "system").map((item) => item.content).join("\n");
  assert.match(systemText, /currentMonthlyBalance.*HK\$30,000/u);
  assert.match(systemText, /proposedMonthlyBalance.*HK\$21,000/u);
  assert.match(systemText, /state both current and proposed monthly balances/u);
  assert.doesNotMatch(systemText, /Do not repeat numeric values/u);
});
