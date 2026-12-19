import test from "node:test";
import assert from "node:assert/strict";
import {
  TOOLKIT_CALC_POLICY_ID,
  TOOLKIT_CALC_REVIEW_STATUS,
  analyzeFinancialToolkit
} from "../src/domain/financial-toolkit-analysis.mjs";
import { calculateCandidateReference } from "../test-support/financial-toolkit-reference.mjs";

const syntheticCase = (packageId, values) => ({
  result: analyzeFinancialToolkit(packageId, values),
  reference: calculateCandidateReference(packageId, values)
});

test("candidate golden: fixed-rate mortgage schedule rounds each monthly interest to cents", () => {
  const { result, reference } = syntheticCase("property-mortgage", {
    purchasePrice: "1000000", downPayment: "0", annualMortgageRate: "1200", loanTermMonths: "12",
    monthlyOwnershipCost: "0", closingCosts: "0", analysisHorizonMonths: "12"
  });
  assert.deepEqual(reference, {
    loanPrincipalCents: "1000000", monthlyPaymentCents: "88849", firstMonthInterestCents: "10000",
    firstMonthBalanceCents: "921151", finalPaymentCents: "88847", finalBalanceCents: "0", totalInterestCents: "66186"
  });
  assert.deepEqual({
    loanPrincipalCents: result.loanPrincipalCents,
    monthlyPaymentCents: result.monthlyMortgagePaymentCents,
    firstMonthInterestCents: result.schedulePreview[0].interestCents,
    firstMonthBalanceCents: result.schedulePreview[0].balanceCents,
    finalPaymentCents: result.schedulePreview[11].paymentCents,
    finalBalanceCents: result.schedulePreview[11].balanceCents,
    totalInterestCents: result.totalInterestOverLoanCents
  }, reference);
  assert.equal(result.loanPrincipalCents, "1000000");
  assert.equal(result.monthlyMortgagePaymentCents, "88849");
  assert.equal(result.schedulePreview[0].interestCents, "10000");
  assert.equal(result.schedulePreview[0].balanceCents, "921151");
  assert.equal(result.schedulePreview[11].paymentCents, "88847");
  assert.equal(result.schedulePreview[11].balanceCents, "0");
  assert.equal(result.totalInterestOverLoanCents, "66186");
});

test("candidate golden: one debt applies monthly interest before the stated minimum payment", () => {
  const { result, reference } = syntheticCase("debt-planning", {
    debt1Balance: "10000", debt1AnnualRate: "1200", debt1MinimumPayment: "2000", monthlyExtraPayment: "0"
  });
  assert.deepEqual(reference, {
    paidOffMonth: 6, totalInterestCents: "311", totalPaidCents: "10311",
    interestByMonth: ["100", "81", "62", "42", "23", "3"]
  });
  for (const strategy of result.strategies) {
    assert.deepEqual({
      paidOffMonth: strategy.paidOffMonth,
      totalInterestCents: strategy.totalInterestCents,
      totalPaidCents: strategy.totalPaidCents,
      interestByMonth: strategy.checkpoints.map((point) => point.interestCents)
    }, reference);
    assert.equal(strategy.status, "paid_off_under_assumptions");
    assert.equal(strategy.paidOffMonth, 6);
    assert.equal(strategy.totalInterestCents, "311");
    assert.equal(strategy.totalPaidCents, "10311");
    assert.deepEqual(strategy.checkpoints.map((point) => point.interestCents), ["100", "81", "62", "42", "23", "3"]);
  }
});

test("candidate golden: monthly investment return is applied before the stated contribution", () => {
  const { result, reference } = syntheticCase("investment-cashflow", {
    position1CurrentValue: "10000", position1MonthlyFlow: "1000", position1AnnualReturn: "1200",
    position1Availability: "available_now", horizonMonths: "12"
  });
  assert.deepEqual(reference, { projectedValueCents: "23950", allocationBps: "10000", depletedAtMonth: null });
  assert.deepEqual({
    projectedValueCents: result.positions[0].projectedValueCents,
    allocationBps: result.positions[0].allocationBps,
    depletedAtMonth: result.positions[0].depletedAtMonth
  }, reference);
  assert.equal(result.positions[0].allocationBps, "10000");
  assert.equal(result.positions[0].projectedValueCents, "23950");
  assert.equal(result.positions[0].depletedAtMonth, null);
});

test("candidate golden: target-date accumulation and stated retirement withdrawals stay separate", () => {
  const { result, reference } = syntheticCase("retirement-milestones", {
    currentAssets: "1000000", monthlyContribution: "0", monthsToRetirement: "12", preRetirementAnnualReturn: "1200",
    retirementMonthlySpending: "100000", retirementMonthlyIncome: "0", retirementMonths: "12", retirementAnnualReturn: "0"
  });
  assert.deepEqual(reference, {
    projectedAssetsAtTargetDateCents: "1126825", requiredCapitalCents: "1200000", differenceCents: "-73175",
    shortfallMonth: 12, shortfallCents: "73175"
  });
  assert.deepEqual({
    projectedAssetsAtTargetDateCents: result.projectedAssetsAtTargetDateCents,
    requiredCapitalCents: result.modelledStartingCapitalForStatedWithdrawalsCents,
    differenceCents: result.differenceUnderStatedAssumptionsCents,
    shortfallMonth: result.shortfallAtRetirementMonth,
    shortfallCents: result.shortfallAtRetirementMonthCents
  }, reference);
  assert.equal(result.projectedAssetsAtTargetDateCents, "1126825");
  assert.equal(result.modelledStartingCapitalForStatedWithdrawalsCents, "1200000");
  assert.equal(result.differenceUnderStatedAssumptionsCents, "-73175");
  assert.equal(result.shortfallAtRetirementMonth, 12);
  assert.equal(result.shortfallAtRetirementMonthCents, "73175");
});

test("candidate golden: quote arithmetic keeps coverage separate from recurring and upfront costs", () => {
  const { result, reference } = syntheticCase("insurance-annuity", {
    quote1ProductType: "life_protection", quote1MonthlyPremium: "10000", quote1CoverageAmount: "1000000",
    quote1ProtectionTermMonths: "12", quote1PremiumTermMonths: "12", quote1UpfrontCost: "100"
  });
  assert.deepEqual(reference, {
    coverageCents: "1000000", recurringPremiumsCents: "120000", totalPremiumsCents: "120100", comparisonStatus: "single_quote_only"
  });
  assert.deepEqual({
    coverageCents: result.quotes[0].statedCoverageCents,
    recurringPremiumsCents: result.quotes[0].recurringPremiumsOverTermCents,
    totalPremiumsCents: result.quotes[0].totalPremiumsIncludingUpfrontCents,
    comparisonStatus: result.comparisonStatus
  }, reference);
  assert.equal(result.quotes[0].statedCoverageCents, "1000000");
  assert.equal(result.quotes[0].recurringPremiumsOverTermCents, "120000");
  assert.equal(result.quotes[0].totalPremiumsIncludingUpfrontCents, "120100");
  assert.equal(result.comparisonStatus, "single_quote_only");
});

test("candidate golden: purchasing-power output separates nominal from current purchasing power", () => {
  const { result, reference } = syntheticCase("purchasing-power", {
    monthlyIncome: "1000000", monthlyExpenses: "500000", annualInflationRate: "1200", horizonMonths: "12",
    incomeShockRate: "0", expenseShockRate: "0"
  });
  assert.deepEqual(reference, {
    futureMonthlyExpensesNominalCents: "563413", futureMonthlyBalanceNominalCents: "436587",
    futureMonthlyIncomeRealCents: "887449", futureMonthlyExpensesRealCents: "500000", futureMonthlyBalanceRealCents: "387449"
  });
  assert.deepEqual({
    futureMonthlyExpensesNominalCents: result.futureMonthlyExpensesNominalCents,
    futureMonthlyBalanceNominalCents: result.futureMonthlyBalanceNominalCents,
    futureMonthlyIncomeRealCents: result.futureMonthlyIncomeInCurrentPurchasingPowerCents,
    futureMonthlyExpensesRealCents: result.futureMonthlyExpensesInCurrentPurchasingPowerCents,
    futureMonthlyBalanceRealCents: result.futureMonthlyBalanceInCurrentPurchasingPowerCents
  }, reference);
  assert.equal(result.futureMonthlyExpensesNominalCents, "563413");
  assert.equal(result.futureMonthlyBalanceNominalCents, "436587");
  assert.equal(result.futureMonthlyIncomeInCurrentPurchasingPowerCents, "887449");
  assert.equal(result.futureMonthlyExpensesInCurrentPurchasingPowerCents, "500000");
  assert.equal(result.futureMonthlyBalanceInCurrentPurchasingPowerCents, "387449");
});

test("candidate golden outputs remain explicitly unapproved financial scenarios", () => {
  assert.equal(TOOLKIT_CALC_POLICY_ID, "user-assumption-finance-scenarios-0.2.0");
  assert.equal(TOOLKIT_CALC_REVIEW_STATUS, "pending-independent-finance-review");
});
