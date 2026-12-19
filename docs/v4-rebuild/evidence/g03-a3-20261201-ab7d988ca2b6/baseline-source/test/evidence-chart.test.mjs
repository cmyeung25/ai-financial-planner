import test from "node:test";
import assert from "node:assert/strict";
import { cashflowBreakdownGeometry, cashflowBreakdownSeries, cashflowChartGeometry, cashflowChartSeries, cashflowSourceGroups } from "../public/evidence-chart.js";

function projection({ valueCents, currentCents, evidenceId }) {
  return {
    evidenceId,
    metricId: "monthly_residual_cashflow",
    currency: "HKD",
    unit: "per-month",
    calcPolicyId: "hk-monthly-cashflow-demo-0.1.0",
    coverage: "complete_for_metric",
    valueCents,
    proposed: { valueCents },
    ...(currentCents === undefined ? {} : { current: { valueCents: currentCents } })
  };
}

test("chart series comes from typed current and proposed evidence, and omits incomplete evidence", () => {
  const evidence = projection({ valueCents: "1900000", currentCents: "2400000", evidenceId: "e-current" });
  assert.deepEqual(cashflowChartSeries(evidence), [
    { key: "A", label: "維持目前租金", valueCents: "2400000" },
    { key: "B", label: "搬屋後", valueCents: "1900000" }
  ]);
  assert.equal(cashflowChartSeries({ ...evidence, coverage: "insufficient" }), null);
  assert.equal(cashflowChartSeries({ ...evidence, calcPolicyId: "unreviewed-unknown" }), null);
});

test("chart series reads scenario A and B projections while preserving the comparison", () => {
  const evidence = {
    metricId: "monthly_residual_cashflow",
    currency: "HKD",
    unit: "per-month",
    calcPolicyId: "hk-monthly-cashflow-demo-0.1.0",
    coverage: "complete_for_metric",
    baseline: projection({ valueCents: "1900000", evidenceId: "e-a" }),
    proposed: projection({ valueCents: "1100000", evidenceId: "e-b" })
  };
  assert.deepEqual(cashflowChartSeries(evidence), [
    { key: "A", label: "目前安排", valueCents: "1900000" },
    { key: "B", label: "新安排", valueCents: "1100000" }
  ]);
});

test("source navigation labels ephemeral evidence as session input, not current plan data", () => {
  const sessionEvidence = projection({ valueCents: "1900000", currentCents: "2400000", evidenceId: "e-session" });
  const savedEvidence = { ...sessionEvidence, revisionId: "revision-synthetic-1" };
  assert.equal(cashflowSourceGroups(sessionEvidence)[0].label, "本次分析");
  assert.equal(cashflowSourceGroups(savedEvidence)[0].label, "目前計劃");
});

test("chart axis uses exact integer ratios and centers zero for negative values", () => {
  const positive = cashflowChartGeometry([
    { valueCents: "2400000" },
    { valueCents: "1900000" }
  ]);
  assert.deepEqual(positive, { zeroPercent: 0, bars: [{ left: 0, width: 100 }, { left: 0, width: 79.16 }] });

  const signed = cashflowChartGeometry([
    { valueCents: "-500000" },
    { valueCents: "500000" }
  ]);
  assert.deepEqual(signed, { zeroPercent: 50, bars: [{ left: 0, width: 50 }, { left: 50, width: 50 }] });
});

test("income and expense chart uses only deterministic signed proposed flow events", () => {
  const evidence = {
    ...projection({ valueCents: "1900000", currentCents: "2400000", evidenceId: "e-breakdown" }),
    flowEvents: [
      { eventId: "proposed:income", series: "proposed", label: "家庭每月實收收入", flowType: "income", amountCents: "8000000", currency: "HKD", unit: "monthly", sourceFactId: "fact-income" },
      { eventId: "proposed:rent", series: "proposed", label: "預計每月新租金", flowType: "housing_expense", amountCents: "-2500000", currency: "HKD", unit: "monthly", sourceFactId: "fact-rent" },
      { eventId: "current:rent", series: "current", label: "目前每月租金", flowType: "housing_expense", amountCents: "-2000000", currency: "HKD", unit: "monthly", sourceFactId: "fact-rent-current" }
    ]
  };
  const series = cashflowBreakdownSeries(evidence);
  assert.deepEqual(series, [
    { key: "proposed:income", label: "家庭每月實收收入", valueCents: "8000000", flowType: "income", sourceFactId: "fact-income" },
    { key: "proposed:rent", label: "預計每月新租金", valueCents: "-2500000", flowType: "housing_expense", sourceFactId: "fact-rent" }
  ]);
  assert.deepEqual(cashflowBreakdownGeometry(series), {
    zeroPercent: 23.8,
    bars: [{ left: 23.8, width: 76.19 }, { left: 0, width: 23.8 }]
  });
  assert.equal(cashflowBreakdownSeries({ ...evidence, coverage: "insufficient" }), null);
  assert.equal(cashflowBreakdownSeries({ ...evidence, flowEvents: [{ ...evidence.flowEvents[0], sourceFactId: undefined }] }), null);
});
