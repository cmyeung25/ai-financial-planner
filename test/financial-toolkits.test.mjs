import test from "node:test";
import assert from "node:assert/strict";
import {
  FINANCIAL_TOOLKIT_PACKAGES,
  TOOLKIT_CALC_POLICY_ID,
  analyzeFinancialToolkit
} from "../src/domain/financial-toolkit-analysis.mjs";
import { CapabilityError, createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { buildToolkitOverview } from "../src/platform/toolkit-directory.mjs";

test("the six roadmap packages expose unique executable model capabilities", () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const entries = catalog.listTools();
  const ids = new Set(entries.map((entry) => entry.id));
  assert.equal(FINANCIAL_TOOLKIT_PACKAGES.length, 6);
  for (const toolkit of FINANCIAL_TOOLKIT_PACKAGES) {
    assert.ok(ids.has(toolkit.capabilityId), toolkit.capabilityId);
    assert.ok(entries.find((entry) => entry.id === toolkit.capabilityId).inputSchema);
  }
  const overview = buildToolkitOverview(entries);
  for (const toolkit of FINANCIAL_TOOLKIT_PACKAGES) {
    const card = overview.packages.find((item) => item.id === toolkit.id);
    assert.ok(card, toolkit.id);
    assert.equal(card.capabilities[0].id, toolkit.capabilityId);
    assert.equal(card.capabilities[0].sourceRequired, true);
  }
  const investmentSchema = entries.find((entry) => entry.id === "finance.project_investment_cashflow").inputSchema;
  assert.deepEqual(investmentSchema.properties.values.properties.position1Availability.enum, ["available_now", "restricted", "unknown", null]);
});

test("property mortgage uses integer-cent amortization and respects the HK term ceiling", () => {
  const result = analyzeFinancialToolkit("property-mortgage", {
    purchasePrice: "100000000",
    downPayment: "20000000",
    annualMortgageRate: "0",
    loanTermMonths: "12",
    monthlyOwnershipCost: "0",
    closingCosts: "0",
    analysisHorizonMonths: "6"
  });
  assert.equal(result.status, "available");
  assert.equal(result.loanPrincipalCents, "80000000");
  assert.equal(result.monthlyMortgagePaymentCents, "6666667");
  assert.equal(result.totalInterestOverLoanCents, "0");
  assert.equal(result.principalRepaidWithinHorizonCents, "40000002");
  assert.equal(result.finalBalanceCents, "0");
  assert.throws(() => analyzeFinancialToolkit("property-mortgage", {
    purchasePrice: "100000000", downPayment: "0", annualMortgageRate: "0",
    loanTermMonths: "361", monthlyOwnershipCost: "0", closingCosts: "0", analysisHorizonMonths: "12"
  }), /1 至 360 個月/u);
  assert.throws(() => analyzeFinancialToolkit("property-mortgage", {
    purchasePrice: "100", downPayment: "101", annualMortgageRate: "0",
    loanTermMonths: "12", monthlyOwnershipCost: "0", closingCosts: "0", analysisHorizonMonths: "12"
  }), /首期不可高於樓價/u);
});

test("debt repayment compares both orderings and keeps the user-provided minimums", () => {
  const result = analyzeFinancialToolkit("debt-planning", {
    debt1Balance: "200000", debt1AnnualRate: "1800", debt1MinimumPayment: "3000",
    debt2Balance: "100000", debt2AnnualRate: "600", debt2MinimumPayment: "3000",
    monthlyExtraPayment: "10000"
  });
  assert.equal(result.status, "available");
  assert.equal(result.debtCount, 2);
  assert.equal(result.strategies.length, 2);
  assert.equal(result.strategies[0].status, "paid_off_under_assumptions");
  assert.ok(BigInt(result.strategies[0].totalInterestCents) < BigInt(result.strategies[1].totalInterestCents));
});

test("debt repayment rolls a paid-off minimum into the remaining repayment budget", () => {
  const result = analyzeFinancialToolkit("debt-planning", {
    debt1Balance: "5000", debt1AnnualRate: "0", debt1MinimumPayment: "5000",
    debt2Balance: "30000", debt2AnnualRate: "0", debt2MinimumPayment: "1000",
    monthlyExtraPayment: "0"
  });
  assert.equal(result.strategies[0].paidOffMonth, 6);
  assert.equal(result.strategies[1].paidOffMonth, 6);
  assert.equal(result.strategies[0].totalPaidCents, "35000");
});

test("investment projection handles monthly contributions, allocation basis and depletion", () => {
  const result = analyzeFinancialToolkit("investment-cashflow", {
    position1CurrentValue: "100000", position1MonthlyFlow: "10000", position1AnnualReturn: "0", position1Availability: "available_now", horizonMonths: "12"
  });
  assert.equal(result.status, "available");
  assert.equal(result.allocationBasisCents, "100000");
  assert.equal(result.positions[0].allocationBps, "10000");
  assert.equal(result.positions[0].projectedValueCents, "220000");
  const depleted = analyzeFinancialToolkit("investment-cashflow", {
    position1CurrentValue: "10000", position1MonthlyFlow: "-20000", position1AnnualReturn: "0", position1Availability: "available_now", horizonMonths: "12"
  });
  assert.equal(depleted.positions[0].depletedAtMonth, 1);
  assert.equal(depleted.positions[0].projectedValueCents, "0");
});

test("investment projection reports only explicitly available capital and keeps unknown access visible", () => {
  const result = analyzeFinancialToolkit("investment-cashflow", {
    position1CurrentValue: "100000", position1MonthlyFlow: "0", position1AnnualReturn: "0", position1Availability: "available_now",
    position2CurrentValue: "200000", position2MonthlyFlow: "0", position2AnnualReturn: "0", position2Availability: "restricted",
    position3CurrentValue: "300000", position3MonthlyFlow: "0", position3AnnualReturn: "0", horizonMonths: "12"
  });
  assert.equal(result.status, "partial");
  assert.equal(result.knownAvailableAssetValueCents, "100000");
  assert.equal(result.unknownAvailabilityCount, 1);
  assert.equal(result.restrictedAvailabilityCount, 1);
  assert.deepEqual(result.missingFields, ["position3Availability"]);
});

test("retirement milestone separates pre-retirement accumulation from the stated withdrawal period", () => {
  const result = analyzeFinancialToolkit("retirement-milestones", {
    currentAssets: "1000000", monthlyContribution: "0", monthsToRetirement: "12", preRetirementAnnualReturn: "0",
    retirementMonthlySpending: "100000", retirementMonthlyIncome: "0", retirementMonths: "12", retirementAnnualReturn: "0"
  });
  assert.equal(result.projectedAssetsAtTargetDateCents, "1000000");
  assert.equal(result.modelledStartingCapitalForStatedWithdrawalsCents, "1200000");
  assert.equal(result.differenceUnderStatedAssumptionsCents, "-200000");
  assert.equal(result.requestedPeriodFundingStatus, "shortfall");
  assert.equal(result.shortfallAtRetirementMonth, 11);
  assert.equal(result.fullyFundedMonthsWithin600MonthModel, 10);
  assert.equal(result.shortfallAtRetirementMonthCents, "100000");
});

test("quote totals remain unknown when a required upfront amount or term is missing", () => {
  const result = analyzeFinancialToolkit("insurance-annuity", {
    quote1ProductType: "life_protection", quote1MonthlyPremium: "10000", quote1PremiumTermMonths: "12",
    quote1CoverageAmount: "100000", quote1ProtectionTermMonths: "12"
  });
  assert.equal(result.quotes[0].recurringPremiumsOverTermCents, "120000");
  assert.equal(result.quotes[0].totalPremiumsIncludingUpfrontCents, null);
  assert.equal(result.quotes[0].totalPayoutsIncludingUpfrontCents, null);
  assert.equal(result.status, "available");
  assert.equal(result.comparisonStatus, "single_quote_only");
});

test("quote comparison separates insurance and annuity periods and marks mixed categories", () => {
  const result = analyzeFinancialToolkit("insurance-annuity", {
    quote1ProductType: "life_protection", quote1MonthlyPremium: "50000", quote1CoverageAmount: "100000000",
    quote1ProtectionTermMonths: "240", quote1PremiumTermMonths: "240", quote1UpfrontCost: "0",
    quote2ProductType: "annuity", quote2UpfrontCost: "100000000", quote2MonthlyPayout: "100000",
    quote2PayoutTermMonths: "120", quote2UpfrontPayout: "0"
  });
  assert.equal(result.status, "available");
  assert.equal(result.quotes[0].recurringPremiumsOverTermCents, "12000000");
  assert.equal(result.quotes[1].recurringPayoutsOverTermCents, "12000000");
  assert.equal(result.comparisonStatus, "mixed_categories_not_directly_comparable");
});

test("purchasing power keeps nominal values and converts them back through the inflation factor", () => {
  const result = analyzeFinancialToolkit("purchasing-power", {
    monthlyIncome: "1000000", monthlyExpenses: "500000", annualInflationRate: "1200",
    horizonMonths: "1", incomeShockRate: "0", expenseShockRate: "0"
  });
  assert.equal(result.futureMonthlyIncomeNominalCents, "1000000");
  assert.equal(result.futureMonthlyExpensesNominalCents, "505000");
  assert.equal(result.futureMonthlyExpensesInCurrentPurchasingPowerCents, "500000");
  assert.equal(result.futureMonthlyBalanceInCurrentPurchasingPowerCents, "490099");
  assert.equal(TOOLKIT_CALC_POLICY_ID, "user-assumption-finance-scenarios-0.2.0");
});

test("purchasing power compares user-stated baseline and stress asset returns in nominal and real terms", () => {
  const result = analyzeFinancialToolkit("purchasing-power", {
    monthlyIncome: "1000000", monthlyExpenses: "500000", annualInflationRate: "300",
    horizonMonths: "120", incomeShockRate: "0", expenseShockRate: "0",
    investableAssetBalance: "100000000", baselineAnnualReturn: "600", stressAnnualReturn: "-2000"
  });
  assert.equal(result.status, "available");
  assert.ok(BigInt(result.assetReturnScenario.baselineFutureValueNominalCents) > BigInt(result.assetReturnScenario.stressFutureValueNominalCents));
  assert.ok(BigInt(result.assetReturnScenario.baselineFutureValueRealCents) < BigInt(result.assetReturnScenario.baselineFutureValueNominalCents));
  assert.ok(BigInt(result.assetReturnScenario.stressMinusBaselineRealCents) < 0n);
});

test("capability execution verifies exact user-source excerpts and returns evidence without saving plan facts", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const source = "樓價 HK$1,000,000，首期 HK$200,000，按揭全期固定利率 0%，按揭年期 12 個月，每月管理費 HK$0，一次性成交費 HK$0，比較期間 12 個月。";
  const result = await catalog.execute("finance.analyze_property_mortgage", {
    values: {
      purchasePrice: "1000000", downPayment: "200000", annualMortgageRate: "0", loanTermMonths: "12",
      monthlyOwnershipCost: "0", closingCosts: "0", analysisHorizonMonths: "12"
    },
    sourceExcerpts: {
      purchasePrice: "樓價 HK$1,000,000", downPayment: "首期 HK$200,000", annualMortgageRate: "按揭全期固定利率 0%",
      loanTermMonths: "按揭年期 12 個月", monthlyOwnershipCost: "每月管理費 HK$0", closingCosts: "一次性成交費 HK$0",
      analysisHorizonMonths: "比較期間 12 個月"
    }
  }, { planId: "plan-local-default", runId: "synthetic-toolkit-run", currentUserText: source });
  assert.equal(result.status, "ok");
  assert.equal(result.result.type, "toolkit-analysis");
  assert.equal(result.result.persistedToPlan, false);
  assert.equal(result.result.evidence.analysis.monthlyMortgagePaymentCents, "6666667");
  assert.equal(result.result.evidence.inputs.length, 7);

  await assert.rejects(() => catalog.execute("finance.analyze_property_mortgage", {
    values: { annualMortgageRate: "0" },
    sourceExcerpts: { annualMortgageRate: "按揭年利率 0%" }
  }, { planId: "plan-local-default", runId: "synthetic-invalid-run", currentUserText: "按揭年利率 0%" }), CapabilityError);
});

test("product type enums and product-specific quote periods are source checked", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  const source = "人壽保險保額 HK$1,000,000，月保費 HK$500，保障期 20 年，供款期 20 年。";
  const result = await catalog.execute("finance.compare_financial_product_quotes", {
    values: {
      quote1ProductType: "life_protection", quote1CoverageAmount: "1000000", quote1MonthlyPremium: "500",
      quote1ProtectionTermMonths: "240", quote1PremiumTermMonths: "240"
    },
    sourceExcerpts: {
      quote1ProductType: "人壽保險", quote1CoverageAmount: "保額 HK$1,000,000", quote1MonthlyPremium: "月保費 HK$500",
      quote1ProtectionTermMonths: "保障期 20 年", quote1PremiumTermMonths: "供款期 20 年"
    }
  }, { planId: "plan-local-default", runId: "synthetic-quote-run", currentUserText: source });
  assert.equal(result.status, "ok");
  assert.equal(result.result.evidence.analysis.status, "available");
  assert.equal(result.result.evidence.analysis.quotes[0].productType, "life_protection");
  assert.equal(result.result.persistedToPlan, false);
});
