import assert from "node:assert/strict";
import test from "node:test";
import { summarizeVisibleToolResult, syntheticCanvasSummary } from "../scripts/synthetic-client-evidence.mjs";

test("synthetic evaluator receives the cash observation details visible on Canvas", () => {
  const summary = syntheticCanvasSummary({
    actualObservationFormVisible: true,
    prefill: {
      monthly_income: { amountCents: "8700000", certainty: "estimate" }
    },
    currentFormValues: {
      monthly_income: { amount: "87000", certainty: "estimate" }
    },
    actualObservations: [{
      scopeId: "single_cash_account",
      accountLabel: "日常儲蓄",
      asOfDate: "2026-11-15",
      amountCents: "12800000",
      certainty: "confirmed"
    }]
  });
  assert.equal(summary.actualObservationFormVisible, true);
  assert.deepEqual(summary.visiblePrefilledBudgetValues, [{
    fieldId: "monthly_income",
    amount: "HK$87,000",
    certainty: "estimate"
  }]);
  assert.equal(summary.budgetDraftFieldStates[0].amount, "HK$87,000");
  assert.deepEqual(summary.visibleCashObservations, [{
    scopeId: "single_cash_account",
    accountLabel: "日常儲蓄",
    asOfDate: "2026-11-15",
    amount: "HK$128,000",
    certainty: "confirmed",
    observationKind: null,
    supersedesObservationId: null
  }]);
});

test("tool summaries retain the visible details needed to judge save receipts and notes", () => {
  const savedFacts = summarizeVisibleToolResult({
    capabilityId: "intake.save_conversation_facts",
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
  });
  assert.deepEqual(savedFacts.savedFields, [{
    fieldId: "care_education",
    label: "每月育兒及教育開支",
    status: "saved",
    amount: "HK$3,200",
    certainty: "estimate"
  }]);

  const comparison = summarizeVisibleToolResult({
    capabilityId: "finance.compare_session_analysis_targets",
    result: {
      type: "session-analysis-comparison",
      monthlyBalanceCents: "2100000",
      oneTimeCostCents: "6000000",
      monthlySavingsTargetCents: "2000000",
      monthlySavingsDifferenceCents: "100000",
      equivalentMonths: "2.9",
      persisted: false
    }
  });
  assert.deepEqual(comparison.sessionAnalysisComparison, {
    monthlyBalance: "HK$21,000",
    oneTimeCost: "HK$60,000",
    monthlySavingsTarget: "HK$20,000",
    monthlySavingsDifference: "HK$1,000",
    monthsEquivalent: "2.9",
    persisted: false,
    limitations: []
  });

  const save = summarizeVisibleToolResult({
    capabilityId: "actuals.record_observation",
    result: {
      type: "actual-observation-save",
      status: "ok",
      observation: {
        scopeId: "cash_on_hand",
        asOfDate: "2026-11-15",
        amountCents: "250000",
        certainty: "estimate"
      }
    }
  });
  assert.equal(save.observation.amount, "HK$2,500");
  assert.equal(save.observation.asOfDate, "2026-11-15");

  const note = summarizeVisibleToolResult({
    capabilityId: "canvas.add_session_note",
    result: { note: { noteId: "note-1", text: "稍後再整理照顧安排" } }
  });
  assert.deepEqual(note.note, { noteId: "note-1", text: "稍後再整理照顧安排" });

  const revision = summarizeVisibleToolResult({
    capabilityId: "plan.get_revision",
    result: {
      type: "revision-summary",
      revision: { fields: [{ fieldId: "monthly_commitments", status: "provided", amountCents: "3600000", certainty: "estimate" }] }
    }
  });
  assert.deepEqual(revision.revisionFields, [{
    fieldId: "monthly_commitments",
    status: "provided",
    amount: "HK$36,000",
    certainty: "estimate",
    sourceLabel: null
  }]);

  const canvas = syntheticCanvasSummary({
    analysisComparison: {
      monthlyBalanceCents: "2100000",
      oneTimeCostCents: "6000000",
      monthlySavingsTargetCents: "2000000",
      monthlySavingsDifferenceCents: "100000",
      equivalentMonths: "2.9",
      persisted: false
    }
  });
  assert.equal(canvas.sessionAnalysisComparison.oneTimeCost, "HK$60,000");
  assert.equal(canvas.sessionAnalysisComparison.persisted, false);
});
