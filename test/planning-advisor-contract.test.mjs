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
  assert.match(systemText, /consider whether information relevant to the user's current question is missing.*uncertain, or may have changed/u);
  assert.match(systemText, /Ask one useful, relevant question and collect data gradually/u);
  assert.match(systemText, /gradually building a useful financial-data picture as ongoing advisor work, whether or not they arrive with a Goal/u);
  assert.match(systemText, /allow an estimate, unknown, decline, or skip without blocking what can already be answered/u);
  assert.match(systemText, /help build it gradually across reviews/u);
  assert.match(systemText, /initial_planning ReviewSession.*ask one open question/u);
  assert.match(systemText, /a specific goal or simply understand their current finances; do not require a Goal/u);
  assert.match(systemText, /explicit broad current-finances review.*even when the user has no Goal/u);
  assert.match(systemText, /When the user says they feel lost.*guide discovery/u);
  assert.match(systemText, /If the user explicitly asks to begin or return for a review.*follow its nextCursor to retrieve older pages/u);
  assert.match(systemText, /When a user asks what changed.*planning\.get_goal_history/u);
  assert.match(systemText, /use `reviews\.compare_plan_data`.*end PlanRevision.*current one/u);
  assert.match(systemText, /FinancialItem revisions, and eligible latest BalanceObservations pinned by those revisions/u);
  assert.match(systemText, /It does not compare Goal revisions, ActionItems, or ProjectionRuns/u);
  assert.match(systemText, /if financial record snapshots are unavailable.*never say no changes/iu);
  assert.match(systemText, /never say no changes/u);
  assert.match(systemText, /When a user asks to revisit an older ProjectionRun.*follow its nextCursor only if the relevant saved run is missing/u);
  assert.match(systemText, /when the user asks what they agreed to do or what remains open.*follow its nextCursor only if a relevant saved action is missing/u);
  assert.match(systemText, /Never assert a life stage from age, household composition, or assets alone/u);
  assert.match(systemText, /Use life-stage patterns only when the user has described the situation/u);
  assert.match(systemText, /the entry is not a prediction, required intake, advice, or saved Goal/u);
  assert.match(systemText, /do not turn the inventory into an intake checklist/u);
  assert.match(systemText, /do not present every category as a checklist/u);
  assert.match(systemText, /Use `financial_items\.prepare` for a stable asset, liability, income, or expense identity\/category/u);
  assert.match(systemText, /For an asset or liability, prepare a `balance_observations\.prepare` candidate only after its FinancialItem is saved/u);
  assert.match(systemText, /For an income or expense item, use a `current_flow_amount` FinancialFact only with an explicit currency and cadence/u);
  assert.match(systemText,
    /never call `financial_items\.confirm`, `financial_items\.confirm_batch`, `financial_facts\.confirm`, `financial_facts\.confirm_batch`, `balance_observations\.confirm`, or `balance_observations\.confirm_batch` yourself/u);
  assert.equal(messages.at(-1).role, "user", "the versioned contract stays in system context, not the user's message");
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
