import test from "node:test";
import assert from "node:assert/strict";
import { PLANNING_ADVISOR_CONTRACT_VERSION, PLANNING_ADVISOR_INSTRUCTIONS } from "../src/advisor/planning-advisor-contract.mjs";
import { PLANNING_DISCOVERY_TOPICS } from "../src/advisor/planning-discovery-topics.mjs";
import { phaseMessages } from "../src/advisor/local-model.mjs";

test("versioned planning contract is wired into the shared advisor prompt", () => {
  const messages = phaseMessages({ phase: "understand_intent", text: "我不知道從哪裏開始。" });
  const systemText = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");

  assert.match(PLANNING_ADVISOR_CONTRACT_VERSION, /^northstar-advisor-planning-contract@\d+\.\d+\.\d+$/u);
  assert.ok(PLANNING_ADVISOR_INSTRUCTIONS.length >= 8);
  assert.ok(systemText.includes(PLANNING_ADVISOR_CONTRACT_VERSION));
  for (const instruction of PLANNING_ADVISOR_INSTRUCTIONS) {
    assert.ok(systemText.includes(instruction), "every shared planning rule reaches the model context");
  }
  assert.match(systemText, /current_state means understand relevant current facts and the planning direction/u);
  assert.match(systemText, /analysis means answer a chosen goal or decision with approved deterministic evidence/u);
  assert.match(systemText, /do not require a complete profile for a bounded answer/u);
  assert.match(systemText, /save it after platform format and scope validation without asking the user to verify or confirm it/u);
  assert.match(systemText, /Only an explicit currency name or code from the user establishes currency/u);
  assert.match(systemText, /as_is_annual_travel_budget/u);
  assert.match(systemText, /A recurring annual budget must stay tagged by its specific budget field and yearly cadence; do not convert it to a monthly amount or a completed-month actual/u);
  assert.match(systemText, /copy each sourceExcerpt verbatim as a continuous substring from the current or earlier user message/u);
  assert.match(systemText, /pass the exact current-turn answer as currencyClarificationExcerpt/u);
  assert.match(systemText, /pass the exact current-turn answer as currencyClarificationExcerpt to each matching save tool/u);
  assert.match(systemText, /re-save each affected FinancialFact with its original amount/iu);
  assert.match(systemText, /If cashflow\.record_monthly_budget_batch returns an invalid source, category, or amount error.*retry the batch once/u);
  assert.match(systemText, /acknowledge every successful save and any item that remains unsaved/u);
  assert.match(systemText, /record it as as_is_monthly_expenses_total.*do not put it into a category or divide it into a split/u);
  assert.match(systemText, /ordinary spending verbs such as 每月大概花 20,000 as an as_is_monthly_expenses_total/u);
  assert.match(systemText, /whether the total describes current\/typical actual spending or a planned budget/u);
  assert.match(systemText, /If named monthly expense lines do not say whether they are budgets or actual spending, save those lines only as pending expense captures/u);
  assert.match(systemText, /Before capturing on a later turn, read cashflow\.list_pending_expenses.*reuse its existing capture ID and do not create another capture or duplicate scope/iu);
  assert.match(systemText, /the platform extracts the amount and any explicitly stated currency from that excerpt/u);
  assert.match(systemText, /After a new capture succeeds, use its returned capture IDs to open a scope for the items whose purpose needs clarification/u);
  assert.match(systemText, /Do not use a keyword rule or fixed question template to decide what the user's answer means/u);
  assert.match(systemText, /Save any independent clear facts such as income or cash separately/u);
  assert.match(systemText, /treat every clearly stated financial fact in the same user message as one capture task/u);
  assert.match(systemText, /never stop after the first saved category/u);
  assert.match(systemText, /do not send an ambiguous expense batch to the budget\/actual record tools/iu);
  assert.match(systemText, /if the message contains named monthly expense lines but does not say whether they are budgets or actual spending, always save every exact line first with cashflow\.capture_pending_expenses/iu);
  assert.match(systemText, /On a later turn interpret the full conversation, including all\/only\/except, corrections and topic changes, and use cashflow\.resolve_expense_purpose_scope only for still-valid scoped IDs/iu);
  assert.match(systemText, /after the answer, reuse the original amounts and labels without asking the user to repeat them/u);
  assert.match(systemText, /repeats the same saved amount and adds an explicit currency.*update that same uncategorized FinancialFact/u);
  assert.match(systemText, /Do not ask for a currency already stated/u);
  assert.match(systemText, /never repeat that question after a clear answer/u);
  assert.match(systemText, /do not claim it was saved as a categorized budget or actual if the platform has no such record/u);
  assert.match(systemText, /Keep unregistered Facts out of calculations/u);
  assert.equal(messages.at(-1).role, "user", "the versioned contract stays in system context, not the user's message");
});

test("a financial write adds a same-turn reconciliation checkpoint before the final reply", () => {
  const messages = phaseMessages({
    phase: "explain_monthly_cashflow_save",
    text: "合成資料：每月收入 HKD 40,000；每月預算家用 HKD 8,000；年度旅遊預算 HKD 72,000。",
    history: [],
    toolResults: [{
      capabilityId: "cashflow.record_monthly_budget_batch",
      status: "ok",
      result: { type: "monthly-cashflow-save", status: "saved", savedCount: 1 }
    }]
  });
  const systemText = messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
  assert.match(systemText, /Current-state save checkpoint/u);
  assert.match(systemText, /compare every explicit financial amount-bearing clause in the current user message/u);
  assert.match(systemText, /call its distinct available save capability in this same turn/u);
});

test("life-stage discovery patterns are optional prompt groupings with canonical topic references", () => {
  const validGoalCategories = new Set(PLANNING_DISCOVERY_TOPICS.topics.map((topic) => topic.goalCategory));
  const patterns = PLANNING_DISCOVERY_TOPICS.selfReportedLifeStagePatterns;
  assert.equal(PLANNING_DISCOVERY_TOPICS.version, "northstar-planning-discovery-topics@1.1.0");
  assert.equal(PLANNING_DISCOVERY_TOPICS.usage, "conversation_prompt_only");
  assert.ok(patterns.length >= 5);
  assert.equal(new Set(patterns.map((pattern) => pattern.patternId)).size, patterns.length);
  for (const pattern of patterns) {
    assert.ok(pattern.contextExamples.includes("用戶自述"));
    assert.ok(pattern.topicGoalCategories.length > 0);
    assert.ok(pattern.topicGoalCategories.every((category) => validGoalCategories.has(category)));
    assert.equal(Object.hasOwn(pattern, "minimumAge"), false);
    assert.equal(Object.hasOwn(pattern, "maximumAge"), false);
  }
});
