import test from "node:test";
import assert from "node:assert/strict";
import { comparePlanRevisionData } from "../src/domain/review-plan-revision-comparison.mjs";

const budgetFact = (fieldId, amountCents, certainty = "confirmed") => ({
  fieldId,
  amountCents,
  currency: "HKD",
  certainty,
  validFrom: null,
  validTo: null,
  sourceLabel: "你在對話中提供"
});

const genericFact = ({ factId, fieldId, value, certainty = "confirmed", financialItemId = null }) => ({
  factId,
  fieldId,
  value,
  unit: "minor_currency_unit",
  currency: "HKD",
  cadence: "monthly",
  certainty,
  temporalBasis: "current",
  validFrom: null,
  validTo: null,
  subjectId: null,
  financialItemId,
  ownerId: null,
  payerId: null,
  sourceLabel: "你在對話中提供"
});

test("review comparison reports exact revision changes without calculating totals or deltas", () => {
  const oldIncome = genericFact({ factId: "fact-old-income", fieldId: "monthly_income", value: "8000000", certainty: "estimate" });
  const retiredSavings = genericFact({ factId: "fact-old-savings", fieldId: "liquid_savings", value: "15000000" });
  const newIncome = genericFact({ factId: "fact-new-income", fieldId: "monthly_income", value: "9000000" });
  const newExpense = genericFact({ factId: "fact-new-expense", fieldId: "current_flow_amount", value: "230000", financialItemId: "item-synthetic-care" });
  const itemRevisionBefore = {
    financialItemId: "item-synthetic-cash", financialItemRevisionId: "item-revision-cash-1", revisionNumber: 1,
    kind: "asset", category: "cash", label: "Cash savings", currency: "HKD", liquidityClass: "liquid",
    investabilityClass: "not_investable", encumbranceStatus: "unencumbered", securedByFinancialItemId: null,
    status: "active", confirmedAt: "2026-09-01T00:00:00.000Z"
  };
  const itemRevisionAfter = { ...itemRevisionBefore, financialItemRevisionId: "item-revision-cash-2", revisionNumber: 2,
    label: "Emergency cash", confirmedAt: "2026-11-01T00:00:00.000Z" };
  const newItemRevision = {
    financialItemId: "item-synthetic-loan", financialItemRevisionId: "item-revision-loan-1", revisionNumber: 1,
    kind: "liability", category: "loan", label: "Personal loan", currency: "HKD", liquidityClass: "not_applicable",
    investabilityClass: "not_applicable", encumbranceStatus: "unencumbered", securedByFinancialItemId: null,
    status: "active", confirmedAt: "2026-11-02T00:00:00.000Z"
  };
  const observationBefore = {
    observationId: "observation-cash-before", financialItemId: "item-synthetic-cash", financialItemRevisionId: itemRevisionBefore.financialItemRevisionId,
    amountMinor: "1000000", currency: "HKD", asOfDate: "2026-09-30", precision: "rounded", certainty: "estimate",
    source: "user_statement", ownerId: null, payerId: null, observationKind: "reported", supersedesObservationId: null
  };
  const observationAfter = { ...observationBefore, observationId: "observation-cash-after", financialItemRevisionId: itemRevisionAfter.financialItemRevisionId,
    amountMinor: "1250000", asOfDate: "2026-11-15" };
  const newObservation = {
    observationId: "observation-loan-current", financialItemId: "item-synthetic-loan", financialItemRevisionId: newItemRevision.financialItemRevisionId,
    amountMinor: "800000", currency: "HKD", asOfDate: "2026-11-15", precision: "exact", certainty: "confirmed",
    source: "user_statement", ownerId: null, payerId: null, observationKind: "reported", supersedesObservationId: null
  };
  const baselineRevision = {
    revisionId: "revision-review-end",
    revisionNumber: 2,
    createdAt: "2026-10-01T00:00:00.000Z",
    scopeStatus: "partial",
    householdCompleteness: "unknown",
    goalDiscoveryState: "exploring",
    facts: { monthly_income: budgetFact("monthly_income", "8000000", "estimate") },
    financialFactIds: [oldIncome.factId, retiredSavings.factId],
    financialItemRevisionRefs: [{ financialItemId: itemRevisionBefore.financialItemId, financialItemRevisionId: itemRevisionBefore.financialItemRevisionId }],
    balanceObservationIds: [observationBefore.observationId],
    members: [{ personId: "person-child", relationship: "child", planningInclusion: "unknown", ageObservation: null }]
  };
  const currentRevision = {
    revisionId: "revision-current",
    revisionNumber: 4,
    createdAt: "2026-11-19T00:00:00.000Z",
    scopeStatus: "confirmed",
    householdCompleteness: "partial",
    goalDiscoveryState: "goal_led",
    facts: { monthly_income: budgetFact("monthly_income", "9000000") },
    financialFactIds: [newIncome.factId, newExpense.factId],
    financialItemRevisionRefs: [
      { financialItemId: itemRevisionAfter.financialItemId, financialItemRevisionId: itemRevisionAfter.financialItemRevisionId },
      { financialItemId: newItemRevision.financialItemId, financialItemRevisionId: newItemRevision.financialItemRevisionId }
    ],
    balanceObservationIds: [newObservation.observationId, observationAfter.observationId],
    members: [
      { personId: "person-child", relationship: "child", planningInclusion: "included", ageObservation: null },
      { personId: "person-partner", relationship: "partner", planningInclusion: "unknown", ageObservation: null }
    ]
  };
  const result = comparePlanRevisionData({
    baselineRevision,
    currentRevision,
    financialFacts: [oldIncome, retiredSavings, newIncome, newExpense],
    financialItemRevisions: [itemRevisionBefore, itemRevisionAfter, newItemRevision],
    balanceObservations: [observationBefore, observationAfter, newObservation]
  });

  assert.equal(result.comparisonStatus, "compared");
  assert.equal(result.comparisonScope, "plan_revision_and_financial_record_snapshots");
  assert.equal(result.financialRecordSnapshotStatus, "available");
  assert.equal(result.hasChanges, true);
  assert.deepEqual(result.planFieldChanges.map((change) => change.fieldId), ["scopeStatus", "householdCompleteness", "goalDiscoveryState"]);
  assert.equal(result.legacyBudgetFieldChanges[0].before.amountCents, "8000000");
  assert.equal(result.legacyBudgetFieldChanges[0].after.amountCents, "9000000");
  assert.equal(Object.hasOwn(result.legacyBudgetFieldChanges[0], "difference"), false);
  assert.deepEqual(result.members.added.map((member) => member.relationship), ["partner"]);
  assert.equal(result.members.changed[0].after.planningInclusion, "included");
  assert.equal(result.genericFinancialFacts.changed[0].before.value, "8000000");
  assert.equal(result.genericFinancialFacts.changed[0].after.value, "9000000");
  assert.equal(result.genericFinancialFacts.added[0].fieldId, "current_flow_amount");
  assert.equal(result.genericFinancialFacts.removed[0].fieldId, "liquid_savings");
  assert.deepEqual(result.genericFinancialFacts.reaffirmed, []);
  assert.equal(result.financialItems.revised[0].after.label, "Emergency cash");
  assert.equal(result.financialItems.added[0].kind, "liability");
  assert.equal(result.balanceObservations.changed[0].before.amountMinor, "1000000");
  assert.equal(result.balanceObservations.changed[0].after.amountMinor, "1250000");
  assert.equal(Object.hasOwn(result.balanceObservations.changed[0], "difference"), false);
  assert.equal(result.balanceObservations.added[0].financialItemId, "item-synthetic-loan");
  assert.ok(result.limitations.some((limitation) => limitation.includes("BalanceObservation")));
});

test("review comparison distinguishes unchanged data from an unavailable revision baseline", () => {
  const revision = {
    revisionId: "revision-same",
    revisionNumber: 1,
    createdAt: "2026-11-19T00:00:00.000Z",
    scopeStatus: "unknown",
    householdCompleteness: "unknown",
    goalDiscoveryState: "not_discussed",
    facts: {},
    financialFactIds: [],
    financialItemRevisionRefs: [],
    balanceObservationIds: [],
    cashflowRecordIds: [],
    members: []
  };
  const unchanged = comparePlanRevisionData({ baselineRevision: revision, currentRevision: structuredClone(revision) });
  assert.equal(unchanged.comparisonStatus, "compared");
  assert.equal(unchanged.hasChanges, false);
  const legacyUnavailable = comparePlanRevisionData({
    baselineRevision: { ...revision, financialItemRevisionRefs: null, balanceObservationIds: null },
    currentRevision: { ...revision, financialItemRevisionRefs: null, balanceObservationIds: null }
  });
  assert.equal(legacyUnavailable.hasChanges, null);
  assert.equal(legacyUnavailable.financialRecordSnapshotStatus, "unavailable_legacy_snapshot");
  assert.equal(legacyUnavailable.financialItems, null);
  const unavailable = comparePlanRevisionData({ baselineRevision: null, currentRevision: revision });
  assert.equal(unavailable.comparisonStatus, "revision_unavailable");
  assert.equal(unavailable.hasChanges, null);
});
