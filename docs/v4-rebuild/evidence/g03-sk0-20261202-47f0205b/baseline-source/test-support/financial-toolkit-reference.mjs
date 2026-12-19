const monthlyRate = (annualRateBps) => Number(annualRateBps) / 120000;
const roundCents = (value) => Math.floor(value + 0.5);

function interestCents(balanceCents, annualRateBps) {
  return roundCents(balanceCents * monthlyRate(annualRateBps));
}

function factorAfterMonths(annualRateBps, count) {
  let factor = 1;
  for (let month = 0; month < count; month += 1) {
    factor = roundCents(factor * (1 + monthlyRate(annualRateBps)) * 1_000_000_000_000) / 1_000_000_000_000;
  }
  return factor;
}

function valueAfterRate(amountCents, annualRateBps, count) {
  return roundCents(amountCents * factorAfterMonths(annualRateBps, count));
}

function referenceMortgage(values) {
  const principal = Number(values.purchasePrice) - Number(values.downPayment);
  const rate = monthlyRate(values.annualMortgageRate);
  const term = Number(values.loanTermMonths);
  const payment = rate === 0
    ? Math.ceil(principal / term)
    : Math.ceil(principal * rate / (1 - Math.pow(1 + rate, -term)));
  let balance = principal;
  let totalInterest = 0;
  let firstMonthInterest = 0;
  let firstMonthBalance = 0;
  let finalPayment = 0;
  for (let month = 1; month <= term; month += 1) {
    const interest = interestCents(balance, values.annualMortgageRate);
    const due = balance + interest;
    const installment = Math.min(due, payment);
    balance = Math.max(0, due - installment);
    totalInterest += interest;
    if (month === 1) {
      firstMonthInterest = interest;
      firstMonthBalance = balance;
    }
    if (month === term) finalPayment = installment;
  }
  return {
    loanPrincipalCents: String(principal),
    monthlyPaymentCents: String(payment),
    firstMonthInterestCents: String(firstMonthInterest),
    firstMonthBalanceCents: String(firstMonthBalance),
    finalPaymentCents: String(finalPayment),
    finalBalanceCents: String(balance),
    totalInterestCents: String(totalInterest)
  };
}

function referenceSingleDebt(values) {
  let balance = Number(values.debt1Balance);
  let totalInterest = 0;
  let totalPaid = 0;
  const interestByMonth = [];
  let paidOffMonth = null;
  for (let month = 1; month <= 600 && balance > 0; month += 1) {
    const interest = interestCents(balance, values.debt1AnnualRate);
    const due = balance + interest;
    const payment = Math.min(due, Number(values.debt1MinimumPayment));
    balance = due - payment;
    totalInterest += interest;
    totalPaid += payment;
    interestByMonth.push(String(interest));
    if (balance === 0) paidOffMonth = month;
  }
  return { paidOffMonth, totalInterestCents: String(totalInterest), totalPaidCents: String(totalPaid), interestByMonth };
}

function referenceInvestment(values) {
  let balance = Number(values.position1CurrentValue);
  const contribution = Number(values.position1MonthlyFlow);
  let depletedAtMonth = null;
  for (let month = 1; month <= Number(values.horizonMonths); month += 1) {
    balance += interestCents(balance, values.position1AnnualReturn);
    balance += contribution;
    if (balance < 0) {
      depletedAtMonth = month;
      balance = 0;
      break;
    }
  }
  return {
    projectedValueCents: String(balance),
    allocationBps: "10000",
    depletedAtMonth
  };
}

function referenceRetirement(values) {
  let targetAssets = Number(values.currentAssets);
  for (let month = 0; month < Number(values.monthsToRetirement); month += 1) {
    targetAssets += interestCents(targetAssets, values.preRetirementAnnualReturn);
    targetAssets += Number(values.monthlyContribution);
  }
  const monthlyWithdrawal = Math.max(0, Number(values.retirementMonthlySpending) - Number(values.retirementMonthlyIncome));
  const requiredCapital = monthlyWithdrawal * Number(values.retirementMonths);
  let available = targetAssets;
  let shortfallMonth = null;
  let shortfallCents = 0;
  for (let month = 1; month <= Number(values.retirementMonths); month += 1) {
    const cashBeforeWithdrawal = available + interestCents(available, values.retirementAnnualReturn);
    if (cashBeforeWithdrawal < monthlyWithdrawal) {
      shortfallMonth = month;
      shortfallCents = monthlyWithdrawal - cashBeforeWithdrawal;
      break;
    }
    available = cashBeforeWithdrawal - monthlyWithdrawal;
  }
  return {
    projectedAssetsAtTargetDateCents: String(targetAssets),
    requiredCapitalCents: String(requiredCapital),
    differenceCents: String(targetAssets - requiredCapital),
    shortfallMonth,
    shortfallCents: String(shortfallCents)
  };
}

function referenceQuote(values) {
  const monthlyPremium = Number(values.quote1MonthlyPremium);
  const premiumTerm = Number(values.quote1PremiumTermMonths);
  const upfrontCost = Number(values.quote1UpfrontCost ?? 0);
  return {
    coverageCents: String(values.quote1CoverageAmount),
    recurringPremiumsCents: String(monthlyPremium * premiumTerm),
    totalPremiumsCents: String(monthlyPremium * premiumTerm + upfrontCost),
    comparisonStatus: "single_quote_only"
  };
}

function referencePurchasingPower(values) {
  const horizon = Number(values.horizonMonths);
  const income = valueAfterRate(Number(values.monthlyIncome), values.incomeShockRate, horizon);
  const inflatedExpenses = valueAfterRate(Number(values.monthlyExpenses), values.annualInflationRate, horizon);
  const expenses = valueAfterRate(inflatedExpenses, values.expenseShockRate, horizon);
  const inflationFactor = factorAfterMonths(values.annualInflationRate, horizon);
  const realIncome = roundCents(income / inflationFactor);
  const realExpenses = roundCents(expenses / inflationFactor);
  return {
    futureMonthlyExpensesNominalCents: String(expenses),
    futureMonthlyBalanceNominalCents: String(income - expenses),
    futureMonthlyIncomeRealCents: String(realIncome),
    futureMonthlyExpensesRealCents: String(realExpenses),
    futureMonthlyBalanceRealCents: String(realIncome - realExpenses)
  };
}

export function calculateCandidateReference(packageId, values) {
  switch (packageId) {
    case "property-mortgage": return referenceMortgage(values);
    case "debt-planning": return referenceSingleDebt(values);
    case "investment-cashflow": return referenceInvestment(values);
    case "retirement-milestones": return referenceRetirement(values);
    case "insurance-annuity": return referenceQuote(values);
    case "purchasing-power": return referencePurchasingPower(values);
    default: throw new Error("No independent candidate reference exists for " + packageId + ".");
  }
}
