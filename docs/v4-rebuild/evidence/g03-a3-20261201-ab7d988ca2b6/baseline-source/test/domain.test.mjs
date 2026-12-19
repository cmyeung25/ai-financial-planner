import test from "node:test";
import assert from "node:assert/strict";
import { parseMoneyToCents } from "../src/domain/money.mjs";
import { projectMonthlyCashflow } from "../src/domain/cashflow.mjs";
import { compareMonthlyCashflow } from "../src/domain/scenario.mjs";

function facts(overrides = {}) {
  const base = {
    monthly_income: { factId: "f-income", amountCents: "8000000", certainty: "confirmed", validFrom: "2026-10" },
    current_rent: { factId: "f-current-rent", amountCents: "2000000", certainty: "estimate", validFrom: "2026-10" },
    target_rent: { factId: "f-target-rent", amountCents: "2500000", certainty: "estimate", validFrom: "2026-10" },
    monthly_commitments: { factId: "f-commitments", amountCents: "2400000", certainty: "confirmed", validFrom: "2026-10" },
    care_education: { factId: "f-care", amountCents: "1200000", certainty: "estimate", validFrom: "2026-10" }
  };
  return { ...base, ...overrides };
}

const ids = {
  planId: "synthetic-plan",
  revisionId: "synthetic-revision",
  evidenceId: "synthetic-evidence",
  generatedAt: "2026-10-17T00:00:00.000Z"
};

test("money parser accepts bounded HKD values and rejects ambiguous or negative values", () => {
  assert.equal(parseMoneyToCents("80,000.50"), "8000050");
  assert.throws(() => parseMoneyToCents("-1"));
  assert.throws(() => parseMoneyToCents("8,00"));
  assert.throws(() => parseMoneyToCents("1000000000"));
});

test("cashflow engineering golden uses integer cents and identifies its pending formula policy", () => {
  const evidence = projectMonthlyCashflow({ facts: facts(), ...ids });
  assert.equal(evidence.valueCents, "1900000");
  assert.equal(evidence.current.valueCents, "2400000");
  assert.equal(evidence.coverage, "complete_for_metric");
  assert.equal(evidence.calcPolicyReviewStatus, "pending-finance-review");
  assert.equal(evidence.formula, "實收收入 - 新租金 - 其他主要開支 - 育兒及教育開支");
  assert.deepEqual(evidence.sourceFactIds, ["f-income", "f-current-rent", "f-target-rent", "f-commitments", "f-care"]);
  assert.deepEqual(evidence.flowEvents.map(({ series, fieldId, amountCents }) => [series, fieldId, amountCents]), [
    ["current", "monthly_income", "8000000"],
    ["current", "current_rent", "-2000000"],
    ["current", "monthly_commitments", "-2400000"],
    ["current", "care_education", "-1200000"],
    ["proposed", "monthly_income", "8000000"],
    ["proposed", "target_rent", "-2500000"],
    ["proposed", "monthly_commitments", "-2400000"],
    ["proposed", "care_education", "-1200000"]
  ]);
  assert.ok(evidence.flowEvents.every((event) => event.ownerId === null && event.payerId === null));
  assert.equal(evidence.flowEvents.filter((event) => event.series === "current").reduce((total, event) => total + BigInt(event.amountCents), 0n).toString(), evidence.current.valueCents);
  assert.equal(evidence.flowEvents.filter((event) => event.series === "proposed").reduce((total, event) => total + BigInt(event.amountCents), 0n).toString(), evidence.valueCents);

  const reorderedFacts = Object.fromEntries(Object.entries(facts()).reverse());
  const reorderedEvidence = projectMonthlyCashflow({ facts: reorderedFacts, ...ids });
  assert.deepEqual(reorderedEvidence.flowEvents, evidence.flowEvents, "canonical flow event order does not depend on fact object key order");
  assert.equal(reorderedEvidence.inputHash, evidence.inputHash);
});

test("unknown and mismatched effective periods suppress numeric conclusions", () => {
  const unknown = projectMonthlyCashflow({
    facts: facts({ monthly_income: { factId: "f-income", amountCents: null, certainty: "unknown", validFrom: null } }),
    ...ids
  });
  assert.equal(unknown.coverage, "insufficient");
  assert.equal(Object.hasOwn(unknown, "valueCents"), false);
  assert.deepEqual(unknown.flowEvents, [], "incomplete evidence does not emit a partial total sequence");
  assert.deepEqual(unknown.missingFields.map((field) => field.fieldId), ["monthly_income"]);

  const periodConflict = projectMonthlyCashflow({
    facts: facts({ care_education: { factId: "f-care", amountCents: "1200000", certainty: "estimate", validFrom: "2027-01" } }),
    ...ids
  });
  assert.equal(periodConflict.periodConflict, true);
  assert.equal(periodConflict.coverage, "insufficient");
  assert.equal(Object.hasOwn(periodConflict, "valueCents"), false);
});

test("single-person owner and payer references flow to evidence without changing aggregate totals", () => {
  const attributedFacts = facts({
    monthly_income: { ...facts().monthly_income, ownerId: "person-self", payerId: null },
    target_rent: { ...facts().target_rent, ownerId: "person-partner-synthetic", payerId: "person-self" }
  });
  const evidence = projectMonthlyCashflow({ facts: attributedFacts, ...ids });
  const income = evidence.flowEvents.find((event) => event.series === "proposed" && event.fieldId === "monthly_income");
  const rent = evidence.flowEvents.find((event) => event.series === "proposed" && event.fieldId === "target_rent");
  assert.equal(income.ownerId, "person-self");
  assert.equal(income.payerId, null);
  assert.equal(rent.ownerId, "person-partner-synthetic");
  assert.equal(rent.payerId, "person-self");
  assert.equal(evidence.valueCents, "1900000", "individual attribution is not applied to the combined cashflow formula");
});

test("scenario comparison is a preview and does not mutate its baseline", () => {
  const original = facts();
  const evidence = compareMonthlyCashflow({
    facts: original,
    planId: ids.planId,
    revisionId: ids.revisionId,
    changes: [{ fieldId: "target_rent", amountCents: "3000000", certainty: "estimate", effectiveMonth: "2026-10" }],
    comparisonId: "comparison-synthetic",
    baselineEvidenceId: "baseline-synthetic",
    proposedEvidenceId: "proposed-synthetic",
    generatedAt: ids.generatedAt
  });
  assert.equal(evidence.baseline.valueCents, "1900000");
  assert.equal(evidence.proposed.valueCents, "1400000");
  assert.equal(evidence.deltaCents, "-500000");
  assert.equal(evidence.status, "preview");
  assert.equal(original.target_rent.amountCents, "2500000");
  assert.equal(evidence.calcPolicyReviewStatus, "pending-finance-review");
});
