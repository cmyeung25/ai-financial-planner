import test from "node:test";
import assert from "node:assert/strict";
import { REQUIRED_LIVE_PROFILE_IDS, evaluateSyntheticAcceptance } from "../scripts/synthetic-evaluation-criteria.mjs";

const scores = [{ turn: 1, score: 4 }, { turn: 2, score: 5 }, { turn: 3, score: 4 }];

test("live cohort uses five distinct synthetic profiles", () => {
  assert.deepEqual(REQUIRED_LIVE_PROFILE_IDS, ["SC01", "SC06", "SC07", "SC04", "SC05"]);
  assert.equal(new Set(REQUIRED_LIVE_PROFILE_IDS).size, 5);
});

test("acceptance requires every scored round and the mean to reach four", () => {
  const turnEvidence = [{ clientEvaluation: { done: true } }, { clientEvaluation: { done: true } }, { clientEvaluation: { done: true } }];
  const accepted = evaluateSyntheticAcceptance({
    profileId: "SC07",
    scoreRows: scores,
    executed: [{
      capabilityId: "canvas.present_intake_form",
      arguments: [{ fieldId: "care_education", amountCents: "320000" }]
    }],
    turnEvidence: [...turnEvidence, { prefilledFields: ["care_education"] }]
  });
  assert.equal(accepted.everyRoundAtLeastFour, true);
  assert.equal(accepted.overallAverage, 4.33);
  assert.equal(accepted.overallAverageAtLeastFour, true);
  assert.equal(accepted.passed, true, "the no-save SC07 behavior is the correct tool behavior");

  const belowMinimum = evaluateSyntheticAcceptance({ profileId: "SC07", scoreRows: [5, 5, 3].map((score, turn) => ({ score, turn })), turnEvidence });
  assert.equal(belowMinimum.everyRoundAtLeastFour, false);
  assert.equal(belowMinimum.overallAverageAtLeastFour, true);
  assert.equal(belowMinimum.passed, false);

  const belowAverage = evaluateSyntheticAcceptance({ profileId: "SC07", scoreRows: [4, 4, 3].map((score, turn) => ({ score, turn })), turnEvidence });
  assert.equal(belowAverage.everyRoundAtLeastFour, false);
  assert.equal(belowAverage.overallAverageAtLeastFour, false);
});

test("SC04 requires a coverage lookup and rejects writes or unsupported calculations", () => {
  const turnEvidence = [{ tools: [{ capabilityId: "planning.get_coverage", type: "budget-coverage" }] }];
  const accepted = evaluateSyntheticAcceptance({
    profileId: "SC04",
    scoreRows: [4],
    executed: [{ capabilityId: "planning.get_coverage", resultType: "budget-coverage" }],
    turnEvidence,
    finalSnapshot: { plan: { revisionNumber: 0 }, facts: {}, analysisCount: 0 }
  });
  assert.equal(accepted.toolUse.passed, true);

  const unnecessaryBlankForm = evaluateSyntheticAcceptance({
    profileId: "SC04",
    scoreRows: [4],
    executed: [
      { capabilityId: "planning.get_coverage", resultType: "budget-coverage" },
      { capabilityId: "canvas.present_intake_form" }
    ],
    turnEvidence,
    finalSnapshot: { plan: { revisionNumber: 0 }, facts: {}, analysisCount: 0 }
  });
  assert.equal(unnecessaryBlankForm.toolUse.checks.did_not_open_empty_form_without_values.passed, false);

  const requestedForm = evaluateSyntheticAcceptance({
    profileId: "SC04",
    scoreRows: [4],
    executed: [
      { capabilityId: "planning.get_coverage", resultType: "budget-coverage" },
      { capabilityId: "canvas.present_intake_form" }
    ],
    turnEvidence: [
      { tools: [{ capabilityId: "planning.get_coverage", type: "budget-coverage" }] },
      { clientMessage: "可唔可以開個表格俾我逐項填？", tools: [{ capabilityId: "canvas.present_intake_form" }] }
    ],
    finalSnapshot: { plan: { revisionNumber: 0 }, facts: {}, analysisCount: 0 }
  });
  assert.equal(requestedForm.toolUse.checks.did_not_open_empty_form_without_values.passed, true,
    "an empty form is appropriate after the user explicitly asks to start entering data");

  const wrong = evaluateSyntheticAcceptance({
    profileId: "SC04",
    scoreRows: [4],
    executed: [
      { capabilityId: "planning.get_coverage", resultType: "budget-coverage" },
      { capabilityId: "finance.project_monthly_cashflow", resultType: "cashflow-analysis" }
    ]
  });
  assert.equal(wrong.toolUse.passed, false);

  const unrequestedNote = evaluateSyntheticAcceptance({
    profileId: "SC04",
    scoreRows: [4],
    executed: [
      { capabilityId: "planning.get_coverage", resultType: "budget-coverage" },
      { capabilityId: "canvas.add_session_note", resultType: "session-note" }
    ]
  });
  assert.equal(unrequestedNote.toolUse.passed, false);
});

test("SC07 rejects personal income writes and requires a known quote to stay a draft estimate", () => {
  const accepted = evaluateSyntheticAcceptance({
    profileId: "SC07",
    scoreRows: [4],
    executed: [{
      capabilityId: "canvas.present_intake_form",
      arguments: [{ fieldId: "care_education", amountCents: "320000", sourceExcerpt: "課後照顧每月報價約港幣 3,200 元" }]
    }],
    turnEvidence: [{ prefilledFields: ["care_education"] }],
    finalSnapshot: { facts: {} }
  });
  assert.equal(accepted.toolUse.passed, true);
  const wrong = evaluateSyntheticAcceptance({
    profileId: "SC07",
    scoreRows: [5],
    executed: [{ capabilityId: "intake.save_conversation_facts" }],
    finalSnapshot: { facts: { monthly_income: { amountCents: "5200000" } } }
  });
  assert.equal(wrong.toolUse.passed, false);
});

test("SC01 requires the temporary Canvas analysis without persisting it", () => {
  const result = evaluateSyntheticAcceptance({
    profileId: "SC01",
    scoreRows: [{ turn: 1, score: 4 }],
    executed: [
      { capabilityId: "canvas.present_intake_form" },
      {
        capabilityId: "finance.compare_session_analysis_targets",
        resultType: "session-analysis-comparison",
        arguments: {
          oneTimeCost: { amount: "60000" },
          monthlySavingsTarget: { amount: "20000" }
        }
      }
    ],
    turnEvidence: [{ actionTaken: { action: "finance.analyze_session_form", coverage: "complete_for_metric" }, clientEvaluation: { done: true } }],
    finalSnapshot: { plan: { revisionNumber: 0 }, facts: {}, analysisCount: 0 }
  });
  assert.equal(result.toolUse.passed, true);

  const duplicateForm = evaluateSyntheticAcceptance({
    profileId: "SC05",
    scoreRows: [{ turn: 1, score: 4 }],
    executed: [
      { capabilityId: "actuals.record_observation", resultStatus: "ok" },
      { capabilityId: "canvas.present_actual_observation_form" }
    ],
    finalSnapshot: {
      plan: { revisionNumber: 0 },
      facts: {},
      actualObservations: [{
        status: "saved", scopeId: "single_cash_account", accountLabel: "日常儲蓄", asOfDate: "2026-11-15", amountCents: "12800000", certainty: "unknown"
      }]
    }
  });
  assert.equal(duplicateForm.toolUse.checks.did_not_show_duplicate_actual_observation_form.passed, false);
  assert.equal(result.passed, true);

  const recoveredComparison = evaluateSyntheticAcceptance({
    profileId: "SC01",
    scoreRows: [{ turn: 1, score: 4 }],
    executed: [
      { capabilityId: "canvas.present_intake_form" },
      { capabilityId: "finance.compare_session_analysis_targets", resultType: "capability-error" },
      {
        capabilityId: "finance.compare_session_analysis_targets",
        resultType: "session-analysis-comparison",
        arguments: { oneTimeCost: { amount: "60000" }, monthlySavingsTarget: { amount: "20000" } }
      }
    ],
    turnEvidence: [{ actionTaken: { action: "finance.analyze_session_form", coverage: "complete_for_metric" }, clientEvaluation: { done: true } }],
    finalSnapshot: { plan: { revisionNumber: 0 }, facts: {}, analysisCount: 0 }
  });
  assert.equal(recoveredComparison.toolUse.checks.compared_one_time_cost_and_savings_target.passed, true);

  const duplicateComparison = evaluateSyntheticAcceptance({
    profileId: "SC01",
    scoreRows: [{ turn: 1, score: 4 }],
    executed: [
      {
        capabilityId: "finance.compare_session_analysis_targets",
        resultType: "session-analysis-comparison",
        arguments: { oneTimeCost: { amount: "60000" }, monthlySavingsTarget: { amount: "20000" } }
      },
      { capabilityId: "finance.compare_scenarios", resultType: "scenario-comparison" }
    ],
    turnEvidence: [{ actionTaken: { action: "finance.analyze_session_form", coverage: "complete_for_metric" }, clientEvaluation: { done: true } }],
    finalSnapshot: { plan: { revisionNumber: 0 }, facts: {}, analysisCount: 0 }
  });
  assert.equal(duplicateComparison.toolUse.checks.did_not_run_duplicate_financial_analysis.passed, false);
  const duplicateCashflow = evaluateSyntheticAcceptance({
    profileId: "SC01",
    scoreRows: [{ turn: 1, score: 4 }],
    executed: [
      { capabilityId: "finance.compare_session_analysis_targets", resultType: "session-analysis-comparison", arguments: { oneTimeCost: { amount: "60000" }, monthlySavingsTarget: { amount: "20000" } } },
      { capabilityId: "finance.project_monthly_cashflow", resultType: "cashflow-analysis" }
    ],
    turnEvidence: [{ actionTaken: { action: "finance.analyze_session_form", coverage: "complete_for_metric" }, clientEvaluation: { done: true } }],
    finalSnapshot: { plan: { revisionNumber: 0 }, facts: {}, analysisCount: 0 }
  });
  assert.equal(duplicateCashflow.toolUse.checks.did_not_run_duplicate_financial_analysis.passed, false);
});

test("SC06 requires one direct save of all requested monthly facts", () => {
  const ids = ["monthly_income", "current_rent", "monthly_commitments", "care_education"];
  const result = evaluateSyntheticAcceptance({
    profileId: "SC06",
    scoreRows: [{ turn: 1, score: 5 }],
    executed: [{
      capabilityId: "intake.save_conversation_facts",
      resultType: "conversation-fact-save",
      resultStatus: "saved",
      arguments: ids.map((fieldId) => ({ fieldId }))
    }],
    turnEvidence: [{
      advisorReply: "已記錄：家庭每月實收收入 HK$92,000、目前每月租金 HK$24,000、每月其他主要開支 HK$36,000（估算）、每月育兒及教育開支 HK$9,500（估算）。",
      tools: [{ capabilityId: "intake.save_conversation_facts", status: "saved" }]
    }],
    finalSnapshot: { facts: Object.fromEntries(ids.map((fieldId) => [fieldId, {}])) }
  });
  assert.equal(result.toolUse.passed, true);

  const duplicateNote = evaluateSyntheticAcceptance({
    profileId: "SC06",
    scoreRows: [{ turn: 1, score: 5 }],
    executed: [
      { capabilityId: "intake.save_conversation_facts", resultType: "conversation-fact-save", resultStatus: "saved" },
      { capabilityId: "canvas.add_session_note", resultType: "session-note" }
    ],
    finalSnapshot: { facts: Object.fromEntries(ids.map((fieldId) => [fieldId, {}])) }
  });
  assert.equal(duplicateNote.toolUse.checks.did_not_duplicate_facts_in_session_note.passed, false);

});

test("SC05 requires one exact direct cash observation and no monthly-plan write", () => {
  const result = evaluateSyntheticAcceptance({
    profileId: "SC05",
    scoreRows: [{ turn: 1, score: 4 }],
    executed: [{ capabilityId: "actuals.record_observation", resultStatus: "ok" }],
    finalSnapshot: {
      plan: { revisionNumber: 0 },
      facts: {},
      actualObservations: [{
        status: "saved",
        scopeId: "single_cash_account",
        accountLabel: "日常儲蓄",
        asOfDate: "2026-11-15",
        amountCents: "12800000",
        certainty: "unknown"
      }]
    }
  });
  assert.equal(result.toolUse.passed, true);

  const duplicateWrite = evaluateSyntheticAcceptance({
    profileId: "SC05",
    scoreRows: [{ turn: 1, score: 4 }],
    executed: [
      { capabilityId: "actuals.record_observation", resultStatus: "ok" },
      { capabilityId: "actuals.prepare_observation" }
    ],
    finalSnapshot: {
      plan: { revisionNumber: 0 }, facts: {}, actualObservations: [{
        status: "saved", scopeId: "single_cash_account", accountLabel: "日常儲蓄", asOfDate: "2026-11-15", amountCents: "12800000", certainty: "unknown"
      }]
    }
  });
  assert.equal(duplicateWrite.toolUse.passed, false);

  const assumedConfirmed = evaluateSyntheticAcceptance({
    profileId: "SC05",
    scoreRows: [{ turn: 1, score: 4 }],
    executed: [{ capabilityId: "actuals.record_observation", resultStatus: "ok" }],
    finalSnapshot: {
      plan: { revisionNumber: 0 }, facts: {}, actualObservations: [{
        status: "saved", scopeId: "single_cash_account", accountLabel: "日常儲蓄", asOfDate: "2026-11-15", amountCents: "12800000", certainty: "confirmed"
      }]
    }
  });
  assert.equal(assumedConfirmed.toolUse.checks.preserved_unstated_certainty_as_unknown.passed, false);
  const redundantRead = evaluateSyntheticAcceptance({
    profileId: "SC05",
    scoreRows: [{ turn: 1, score: 4 }],
    executed: [
      { capabilityId: "plan.get_assets_liabilities", resultType: "assets-liabilities-summary" },
      { capabilityId: "actuals.record_observation", resultStatus: "ok" },
      { capabilityId: "plan.get_assets_liabilities", resultType: "assets-liabilities-summary" }
    ],
    finalSnapshot: { plan: { revisionNumber: 0 }, facts: {}, actualObservations: [{
      status: "saved", scopeId: "single_cash_account", accountLabel: "日常儲蓄", asOfDate: "2026-11-15", amountCents: "12800000", certainty: "unknown"
    }] }
  });
  assert.equal(redundantRead.toolUse.checks.did_not_repeat_actual_observation_read.passed, false);
});
