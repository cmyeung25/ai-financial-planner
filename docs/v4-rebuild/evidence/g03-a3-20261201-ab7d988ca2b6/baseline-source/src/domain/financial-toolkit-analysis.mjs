import { createHash } from "node:crypto";
import { getCalculationPolicyForDomain } from "./calculation-policy-registry.mjs";

const TOOLKIT_POLICY = getCalculationPolicyForDomain("user_assumption_toolkits");
export const TOOLKIT_CALC_POLICY_ID = TOOLKIT_POLICY.policyId;
export const TOOLKIT_CALC_REVIEW_STATUS = TOOLKIT_POLICY.outputReviewStatus;
const MONTHLY_DENOMINATOR = 120000n;
const FACTOR_SCALE = 1_000_000_000_000n;
const MAX_MONTHS = 600;

const money = (id, label, { signed = false } = {}) => ({ id, label, unit: signed ? "signed-money" : "money", signed });
const rate = (id, label, { minBps = -9999, maxBps = 100000 } = {}) => ({ id, label, unit: "percent", minBps, maxBps });
const months = (id, label, { max = MAX_MONTHS } = {}) => ({ id, label, unit: "months", max });
const choice = (id, label, options) => ({ id, label, unit: "enum", options: Object.freeze(options) });

const debtFields = [];
const investmentFields = [];
const quoteFields = [];
for (let index = 1; index <= 5; index += 1) {
  debtFields.push(
    money(`debt${index}Balance`, `債務 ${index} 結欠`),
    rate(`debt${index}AnnualRate`, `債務 ${index} 年利率`, { minBps: 0 }),
    money(`debt${index}MinimumPayment`, `債務 ${index} 每月最低還款`)
  );
  investmentFields.push(
    money(`position${index}CurrentValue`, `投資項目 ${index} 現值`),
    money(`position${index}MonthlyFlow`, `投資項目 ${index} 每月淨供款／提款（負數代表提款）`, { signed: true }),
    rate(`position${index}AnnualReturn`, `投資項目 ${index} 年回報假設`),
    choice(`position${index}Availability`, `投資項目 ${index} 可用性`, ["available_now", "restricted", "unknown"])
  );
  if (index <= 3) {
    quoteFields.push(
      choice(`quote${index}ProductType`, `報價 ${index} 產品類別`, ["life_protection", "medical_insurance", "annuity", "reverse_mortgage", "other"]),
      money(`quote${index}MonthlyPremium`, `報價 ${index} 每月保費／付款`),
      money(`quote${index}CoverageAmount`, `報價 ${index} 列明保障額／保額`),
      money(`quote${index}MonthlyPayout`, `報價 ${index} 每月年金／提款`),
      money(`quote${index}UpfrontCost`, `報價 ${index} 一次性付款`),
      money(`quote${index}UpfrontPayout`, `報價 ${index} 一次性收款`),
      money(`quote${index}PropertyValue`, `報價 ${index} 逆按揭列明物業估值`),
      rate(`quote${index}AnnualInterestRate`, `報價 ${index} 列明年利率`, { minBps: 0 }),
      months(`quote${index}ProtectionTermMonths`, `報價 ${index} 保障期`),
      months(`quote${index}PremiumTermMonths`, `報價 ${index} 供款期`),
      months(`quote${index}PayoutTermMonths`, `報價 ${index} 年金／提款期`)
    );
  }
}

export const FINANCIAL_TOOLKIT_PACKAGES = Object.freeze([
  Object.freeze({
    id: "property-mortgage",
    capabilityId: "finance.analyze_property_mortgage",
    title: "置業與按揭",
    category: "置業與信貸",
    summary: "以用戶提供的樓價、首期、固定利率、年期、持有成本與租金，拆分按揭本金、利息及現金流。",
    fields: Object.freeze([
      money("purchasePrice", "樓價"), money("downPayment", "首期"),
      rate("annualMortgageRate", "固定年利率假設", { minBps: 0 }), months("loanTermMonths", "按揭年期", { max: 360 }),
      money("monthlyOwnershipCost", "每月持有成本"), money("closingCosts", "一次性成交費用"),
      months("analysisHorizonMonths", "比較期間"), money("currentMonthlyRent", "替代租金（選填）")
    ]),
    required: Object.freeze(["purchasePrice", "downPayment", "annualMortgageRate", "loanTermMonths", "monthlyOwnershipCost", "closingCosts", "analysisHorizonMonths"]),
    limits: Object.freeze(["利率需由用戶明確說明為全期固定／不變；目前最長 30 年", "不計樓價升跌、稅費自動估算、銀行批核或負擔能力", "計算政策仍待獨立金融審閱"])
  }),
  Object.freeze({
    id: "debt-planning",
    capabilityId: "finance.compare_debt_repayment",
    title: "債務與還款規劃",
    category: "置業與信貸",
    summary: "按用戶提供的結欠、年利率、最低還款和額外還款額，並列兩種還款排序的情境結果。",
    fields: Object.freeze([...debtFields, money("monthlyExtraPayment", "每月額外還款額")]),
    required: Object.freeze(["debt1Balance", "debt1AnnualRate", "debt1MinimumPayment", "monthlyExtraPayment"]),
    limits: Object.freeze(["利息按固定年利率除以 12 的月度情境計算", "不推測利率、銀行最低還款規則、逾期費或信用影響", "結果不是債務清償建議"])
  }),
  Object.freeze({
    id: "investment-cashflow",
    capabilityId: "finance.project_investment_cashflow",
    title: "投資資金流與配置",
    category: "投資與退休",
    summary: "按已提供的投資估值、每月供款／提款、回報和可用性標記，呈現所列項目的配置與情境投影。",
    fields: Object.freeze([...investmentFields, months("horizonMonths", "投影期間")]),
    required: Object.freeze(["position1CurrentValue", "position1MonthlyFlow", "position1AnnualReturn", "horizonMonths"]),
    limits: Object.freeze(["回報和淨供款／提款只使用用戶逐項提供的假設", "配置比例只以已列出的投資項目為分母", "可用資產合計只計明確標記可用的項目；未知可用性不當作不可用", "不作資產配置、適合性或買賣建議"])
  }),
  Object.freeze({
    id: "retirement-milestones",
    capabilityId: "finance.project_retirement_milestone",
    title: "里程碑與退休",
    category: "投資與退休",
    summary: "以指定退休目標日期、資產、供款、支出、收入和回報假設，列出退休現金流、提款現值及可持續提款月份情境。",
    fields: Object.freeze([
      money("currentAssets", "目前指定可投資資產"), money("monthlyContribution", "退休前每月供款"),
      months("monthsToRetirement", "距離目標日期月數"), rate("preRetirementAnnualReturn", "退休前年回報假設"),
      money("retirementMonthlySpending", "退休後每月支出假設"), money("retirementMonthlyIncome", "退休後每月其他收入假設"),
      months("retirementMonths", "退休後計算期間", { max: 600 }), rate("retirementAnnualReturn", "退休後年回報假設")
    ]),
    required: Object.freeze(["currentAssets", "monthlyContribution", "monthsToRetirement", "preRetirementAnnualReturn", "retirementMonthlySpending", "retirementMonthlyIncome", "retirementMonths", "retirementAnnualReturn"]),
    limits: Object.freeze(["金額維持名義值；不自動加入通脹、稅項、MPF 或未列明收入", "可持續提款只按列明的退休期和月提款情境模擬，不能解讀為退休充足性結論", "回報假設不是預測或保證", "提款時點與月回報處理方式仍待獨立財務審閱"])
  }),
  Object.freeze({
    id: "insurance-annuity",
    capabilityId: "finance.compare_financial_product_quotes",
    title: "保險、年金與逆按揭",
    category: "保障與產品報價",
    summary: "分辨最多三份人壽／醫療保障、年金或逆按揭報價，整理各產品類別對應的保障、成本、派付和期間資料。",
    fields: Object.freeze([...quoteFields]),
    required: Object.freeze([]),
    limits: Object.freeze(["按產品類別呈現用戶報價中列明的欄位及名義期間合計", "不推斷承保、保證、資格、現金價值、逆按揭結餘或產品回報", "未有產品類別或期間時保留為缺項，不將不同類別的保障額和現金流互相抵銷", "不作產品推薦或法律／稅務解讀"])
  }),
  Object.freeze({
    id: "purchasing-power",
    capabilityId: "finance.run_purchasing_power_stress_test",
    title: "購買力與壓力測試",
    category: "情境與壓力測試",
    summary: "按用戶明列的收入、支出、通脹、收入變動、支出衝擊和期間，計算名義及實質情境差額。",
    fields: Object.freeze([
      money("monthlyIncome", "目前每月收入"), money("monthlyExpenses", "目前每月支出"),
      rate("annualInflationRate", "年通脹假設", { minBps: 0 }), months("horizonMonths", "壓力測試期間"),
      rate("incomeShockRate", "年收入變動假設"), rate("expenseShockRate", "年支出變動假設"),
      money("investableAssetBalance", "另列的可投資資產現值"),
      rate("baselineAnnualReturn", "基準年回報情境"), rate("stressAnnualReturn", "壓力年回報情境")
    ]),
    required: Object.freeze(["monthlyIncome", "monthlyExpenses", "annualInflationRate", "horizonMonths", "incomeShockRate", "expenseShockRate"]),
    limits: Object.freeze(["通脹與收入／支出變動只按用戶輸入假設", "另列資產只按用戶提供的基準及壓力回報投影，不自動加入收支差額、供款、提款或利率路徑", "名義與實質值按月化年率情境計算，事件時點仍待獨立財務審閱", "壓力情境不是預測或風險承受能力判斷"])
  })
]);

export function toolkitPackageById(packageId) {
  return FINANCIAL_TOOLKIT_PACKAGES.find((item) => item.id === packageId) ?? null;
}

export function canonicalToolkitInputHash(packageId, values, sourceExcerpts = {}) {
  const ordered = (value) => Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));
  const canonical = JSON.stringify({ values: ordered(values), sourceExcerpts: ordered(sourceExcerpts) });
  return createHash("sha256").update(packageId + "\n" + canonical).digest("hex");
}

function roundSigned(numerator, denominator) {
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  const rounded = (absolute + denominator / 2n) / denominator;
  return negative ? -rounded : rounded;
}

function monthlyRateAmount(amountCents, annualRateBps) {
  return roundSigned(amountCents * annualRateBps, MONTHLY_DENOMINATOR);
}

function futureValue(currentCents, monthlyFlowCents, annualRateBps, monthsCount) {
  let balance = currentCents;
  let depletedAtMonth = null;
  for (let month = 1; month <= monthsCount; month += 1) {
    balance += monthlyRateAmount(balance, annualRateBps);
    balance += monthlyFlowCents;
    if (balance < 0n) {
      depletedAtMonth = month;
      balance = 0n;
      break;
    }
  }
  return { balanceCents: balance.toString(), depletedAtMonth };
}

function annuityPresentValue(monthlyCents, annualRateBps, monthsCount) {
  let balance = 0n;
  const denominator = MONTHLY_DENOMINATOR + annualRateBps;
  if (denominator <= 0n) throw new Error("退休後回報假設令月度折算值不具計算條件。");
  for (let month = 0; month < monthsCount; month += 1) {
    balance = roundSigned((balance + monthlyCents) * MONTHLY_DENOMINATOR, denominator);
  }
  return balance;
}

function retirementRunway(startingAssetsCents, monthlyWithdrawalCents, annualRateBps, monthsCount) {
  if (monthlyWithdrawalCents <= 0n) {
    return {
      fullyFundedMonths: null,
      shortfallAtMonth: null,
      shortfallCents: "0",
      endingAssetsCents: futureValue(startingAssetsCents, 0n, annualRateBps, monthsCount).balanceCents,
      status: "no_portfolio_withdrawal_required"
    };
  }
  let balance = startingAssetsCents;
  for (let month = 1; month <= monthsCount; month += 1) {
    const availableForWithdrawal = balance + monthlyRateAmount(balance, annualRateBps);
    if (availableForWithdrawal < monthlyWithdrawalCents) {
      return {
        fullyFundedMonths: month - 1,
        shortfallAtMonth: month,
        shortfallCents: (monthlyWithdrawalCents - availableForWithdrawal).toString(),
        endingAssetsCents: "0",
        status: "shortfall"
      };
    }
    balance = availableForWithdrawal - monthlyWithdrawalCents;
  }
  return {
    fullyFundedMonths: monthsCount,
    shortfallAtMonth: null,
    shortfallCents: "0",
    endingAssetsCents: balance.toString(),
    status: "funded_for_period"
  };
}

function factorAfterMonths(annualRateBps, monthsCount) {
  let factor = FACTOR_SCALE;
  const numerator = MONTHLY_DENOMINATOR + annualRateBps;
  for (let month = 0; month < monthsCount; month += 1) {
    factor = roundSigned(factor * numerator, MONTHLY_DENOMINATOR);
  }
  return factor;
}

function valueAfterRate(amountCents, annualRateBps, monthsCount) {
  return roundSigned(amountCents * factorAfterMonths(annualRateBps, monthsCount), FACTOR_SCALE);
}

function mortgagePaymentCents(principal, annualRateBps, termMonths) {
  if (principal === 0n) return 0n;
  if (annualRateBps === 0n) return (principal + BigInt(termMonths) - 1n) / BigInt(termMonths);
  let low = 0n;
  const firstMonthInterest = monthlyRateAmount(principal, annualRateBps);
  let high = principal + firstMonthInterest * BigInt(termMonths) + 1n;
  const paysOff = (payment) => {
    let balance = principal;
    for (let month = 0; month < termMonths && balance > 0n; month += 1) {
      const due = balance + monthlyRateAmount(balance, annualRateBps);
      balance = due > payment ? due - payment : 0n;
    }
    return balance === 0n;
  };
  while (low < high) {
    const middle = (low + high) / 2n;
    if (paysOff(middle)) high = middle;
    else low = middle + 1n;
  }
  return low;
}

function analyzeProperty(values) {
  const price = BigInt(values.purchasePrice);
  const downPayment = BigInt(values.downPayment);
  if (downPayment > price) throw new Error("首期不可高於樓價；請核對輸入數字。");
  const principal = price - downPayment;
  const annualRateBps = BigInt(values.annualMortgageRate);
  const term = Number(values.loanTermMonths);
  const horizon = Number(values.analysisHorizonMonths);
  const payment = mortgagePaymentCents(principal, annualRateBps, term);
  let balance = principal;
  let totalInterest = 0n;
  let totalPrincipalPaid = 0n;
  let horizonInterest = 0n;
  let horizonPrincipal = 0n;
  const checkpoints = [];
  const preview = [];
  for (let month = 1; month <= term; month += 1) {
    const interest = monthlyRateAmount(balance, annualRateBps);
    const due = balance + interest;
    const installment = due > payment ? payment : due;
    const principalPaid = installment > interest ? installment - interest : 0n;
    balance = due > installment ? due - installment : 0n;
    totalInterest += interest;
    totalPrincipalPaid += principalPaid;
    if (month <= horizon) {
      horizonInterest += interest;
      horizonPrincipal += principalPaid;
    }
    if (month <= 12) preview.push({ month, paymentCents: installment.toString(), principalCents: principalPaid.toString(), interestCents: interest.toString(), balanceCents: balance.toString() });
    if (month % 12 === 0 || month === term) checkpoints.push({ month, balanceCents: balance.toString(), cumulativeInterestCents: totalInterest.toString() });
  }
  const monthlyOwnerCash = payment + BigInt(values.monthlyOwnershipCost);
  const result = {
    type: "property-mortgage-analysis",
    status: "available",
    currency: "HKD",
    loanPrincipalCents: principal.toString(),
    monthlyMortgagePaymentCents: payment.toString(),
    monthlyMortgageAndOwnershipCashCents: monthlyOwnerCash.toString(),
    upfrontCashRequiredCents: (downPayment + BigInt(values.closingCosts)).toString(),
    totalInterestOverLoanCents: totalInterest.toString(),
    totalPrincipalRepaidCents: totalPrincipalPaid.toString(),
    horizonMonths: horizon,
    principalRepaidWithinHorizonCents: horizonPrincipal.toString(),
    interestPaidWithinHorizonCents: horizonInterest.toString(),
    finalBalanceCents: balance.toString(),
    schedulePreview: preview,
    annualCheckpoints: checkpoints,
    comparisons: null,
    limitations: [...toolkitPackageById("property-mortgage").limits]
  };
  if (values.currentMonthlyRent !== undefined) {
    const rent = BigInt(values.currentMonthlyRent);
    const mortgageMonths = Math.min(horizon, term);
    const ownerOutflow = payment * BigInt(mortgageMonths) + BigInt(values.monthlyOwnershipCost) * BigInt(horizon) + downPayment + BigInt(values.closingCosts);
    const rentOutflow = rent * BigInt(horizon);
    result.comparisons = {
      monthlyOwnerCashDifferenceVsRentCents: (monthlyOwnerCash - rent).toString(),
      outflowDifferenceWithinHorizonCents: (ownerOutflow - rentOutflow).toString(),
      note: "差額只比較列明現金流；首期屬現金需求，本金還款另列，不代表租買總成本或資產價值比較。"
    };
  }
  return result;
}

function summarizeDebtOrder(debts, extraPayment, orderBy, label) {
  let balances = debts.map((debt) => BigInt(debt.balance));
  const rates = debts.map((debt) => BigInt(debt.rate));
  const minima = debts.map((debt) => BigInt(debt.minimum));
  let totalInterest = 0n;
  let totalPaid = 0n;
  let paidOffMonth = null;
  const checkpoints = [];
  for (let month = 1; month <= MAX_MONTHS; month += 1) {
    if (balances.every((item) => item === 0n)) { paidOffMonth = month - 1; break; }
    const interests = balances.map((balance, index) => monthlyRateAmount(balance, rates[index]));
    let owed = balances.map((balance, index) => balance + interests[index]);
    let monthInterest = interests.reduce((sum, item) => sum + item, 0n);
    let payment = 0n;
    let freedMinimums = 0n;
    for (let index = 0; index < owed.length; index += 1) {
      const paid = owed[index] < minima[index] ? owed[index] : minima[index];
      owed[index] -= paid;
      payment += paid;
      freedMinimums += minima[index] - paid;
    }
    let remainingExtra = extraPayment + freedMinimums;
    for (const index of orderBy) {
      if (remainingExtra <= 0n) break;
      const paid = owed[index] < remainingExtra ? owed[index] : remainingExtra;
      owed[index] -= paid;
      remainingExtra -= paid;
      payment += paid;
    }
    balances = owed;
    totalInterest += monthInterest;
    totalPaid += payment;
    if (month <= 12 || month % 12 === 0) checkpoints.push({ month, remainingBalanceCents: balances.reduce((sum, item) => sum + item, 0n).toString(), interestCents: monthInterest.toString(), paymentCents: payment.toString() });
  }
  if (balances.every((item) => item === 0n) && paidOffMonth === null) paidOffMonth = MAX_MONTHS;
  return {
    strategy: label,
    status: paidOffMonth === null ? "beyond_600_months" : "paid_off_under_assumptions",
    paidOffMonth,
    totalInterestCents: totalInterest.toString(),
    totalPaidCents: totalPaid.toString(),
    remainingBalanceCents: balances.reduce((sum, item) => sum + item, 0n).toString(),
    checkpoints
  };
}

function analyzeDebt(values) {
  const debts = [];
  const missing = [];
  for (let index = 1; index <= 5; index += 1) {
    const keys = [`debt${index}Balance`, `debt${index}AnnualRate`, `debt${index}MinimumPayment`];
    const hasAny = keys.some((key) => values[key] !== undefined);
    if (!hasAny) continue;
    if (keys.some((key) => values[key] === undefined)) missing.push(...keys.filter((key) => values[key] === undefined));
    else debts.push({ balance: values[keys[0]], rate: values[keys[1]], minimum: values[keys[2]] });
  }
  if (debts.length === 0 || missing.length) {
    return { type: "debt-repayment-analysis", status: "insufficient", missingFields: missing.length ? missing : ["debt1Balance", "debt1AnnualRate", "debt1MinimumPayment"], limitations: [...toolkitPackageById("debt-planning").limits] };
  }
  const extra = BigInt(values.monthlyExtraPayment);
  const avalanche = [...debts.keys()].sort((a, b) => BigInt(debts[b].rate) === BigInt(debts[a].rate) ? a - b : BigInt(debts[b].rate) > BigInt(debts[a].rate) ? 1 : -1);
  const snowball = [...debts.keys()].sort((a, b) => BigInt(debts[a].balance) === BigInt(debts[b].balance) ? a - b : BigInt(debts[a].balance) > BigInt(debts[b].balance) ? 1 : -1);
  return {
    type: "debt-repayment-analysis",
    status: "available",
    currency: "HKD",
    debtCount: debts.length,
    includedStartingBalanceCents: debts.reduce((sum, debt) => sum + BigInt(debt.balance), 0n).toString(),
    monthlyExtraPaymentCents: extra.toString(),
    strategies: [summarizeDebtOrder(debts, extra, avalanche, "按用戶提供利率由高至低的排序"), summarizeDebtOrder(debts, extra, snowball, "按用戶提供結欠由低至高的排序")],
    limitations: [...toolkitPackageById("debt-planning").limits]
  };
}

function analyzeInvestment(values) {
  const horizon = Number(values.horizonMonths);
  const positions = [];
  const missingFields = [];
  for (let index = 1; index <= 5; index += 1) {
    const keys = [`position${index}CurrentValue`, `position${index}MonthlyFlow`, `position${index}AnnualReturn`, `position${index}Availability`];
    const hasAny = keys.some((key) => values[key] !== undefined);
    if (!hasAny) continue;
    const numericKeys = keys.slice(0, 3);
    if (numericKeys.some((key) => values[key] === undefined)) missingFields.push(...numericKeys.filter((key) => values[key] === undefined));
    else positions.push({ current: values[keys[0]], flow: values[keys[1]], rate: values[keys[2]], availability: values[keys[3]] ?? "unknown", index });
  }
  if (positions.length === 0) return { type: "investment-cashflow-analysis", status: "insufficient", missingFields: ["position1CurrentValue", "position1MonthlyFlow", "position1AnnualReturn", "horizonMonths"], limitations: [...toolkitPackageById("investment-cashflow").limits] };
  const totalCurrent = positions.reduce((sum, position) => sum + BigInt(position.current), 0n);
  const knownAvailable = positions.filter((position) => position.availability === "available_now");
  const unknownAvailabilityCount = positions.filter((position) => position.availability === "unknown").length;
  const restrictedAvailabilityCount = positions.filter((position) => position.availability === "restricted").length;
  const availabilityMissing = positions.filter((position) => position.availability === "unknown").map((position) => `position${position.index}Availability`);
  const allMissingFields = [...missingFields, ...availabilityMissing];
  return {
    type: "investment-cashflow-analysis",
    status: allMissingFields.length ? "partial" : "available",
    currency: "HKD",
    horizonMonths: horizon,
    allocationBasisCents: totalCurrent.toString(),
    allocationScope: "只包括已完整提供現值、供款和回報假設的項目",
    knownAvailableAssetValueCents: knownAvailable.reduce((sum, position) => sum + BigInt(position.current), 0n).toString(),
    availabilityCoverage: unknownAvailabilityCount === 0 ? "stated_for_all_included_positions" : "some_availability_unknown",
    unknownAvailabilityCount,
    restrictedAvailabilityCount,
    positions: positions.map((position) => {
      const current = BigInt(position.current);
      const projection = futureValue(current, BigInt(position.flow), BigInt(position.rate), horizon);
      return {
        position: position.index,
        currentValueCents: current.toString(),
        availability: position.availability,
        allocationBps: totalCurrent > 0n ? roundSigned(current * 10000n, totalCurrent).toString() : null,
        monthlyNetFlowCents: position.flow,
        annualReturnAssumptionBps: position.rate,
        projectedValueCents: projection.balanceCents,
        depletedAtMonth: projection.depletedAtMonth
      };
    }),
    missingFields: allMissingFields,
    limitations: [...toolkitPackageById("investment-cashflow").limits]
  };
}

function analyzeRetirement(values) {
  const monthsBefore = Number(values.monthsToRetirement);
  const monthsAfter = Number(values.retirementMonths);
  const projected = futureValue(BigInt(values.currentAssets), BigInt(values.monthlyContribution), BigInt(values.preRetirementAnnualReturn), monthsBefore);
  const netMonthlyWithdrawal = BigInt(values.retirementMonthlySpending) - BigInt(values.retirementMonthlyIncome);
  const required = netMonthlyWithdrawal > 0n
    ? annuityPresentValue(netMonthlyWithdrawal, BigInt(values.retirementAnnualReturn), monthsAfter)
    : 0n;
  const difference = BigInt(projected.balanceCents) - required;
  const requestedPeriodRunway = retirementRunway(BigInt(projected.balanceCents), netMonthlyWithdrawal, BigInt(values.retirementAnnualReturn), monthsAfter);
  const longRunway = retirementRunway(BigInt(projected.balanceCents), netMonthlyWithdrawal, BigInt(values.retirementAnnualReturn), MAX_MONTHS);
  return {
    type: "retirement-milestone-analysis",
    status: "available",
    currency: "HKD",
    monthsToTargetDate: monthsBefore,
    projectedAssetsAtTargetDateCents: projected.balanceCents,
    monthsInRetirementModel: monthsAfter,
    monthlyPortfolioWithdrawalUnderInputsCents: (netMonthlyWithdrawal > 0n ? netMonthlyWithdrawal : 0n).toString(),
    modelledStartingCapitalForStatedWithdrawalsCents: required.toString(),
    differenceUnderStatedAssumptionsCents: difference.toString(),
    requestedPeriodFundingStatus: requestedPeriodRunway.status,
    endingAssetsAfterRequestedPeriodCents: requestedPeriodRunway.endingAssetsCents,
    fullyFundedMonthsWithin600MonthModel: longRunway.fullyFundedMonths,
    shortfallAtRetirementMonth: longRunway.shortfallAtMonth,
    shortfallAtRetirementMonthCents: longRunway.shortfallCents,
    runwayStatus: longRunway.status === "shortfall" ? "shortfall_within_600_months" : longRunway.status === "no_portfolio_withdrawal_required" ? "no_portfolio_withdrawal_required" : "funded_at_least_600_months",
    depletedBeforeTargetDateAtMonth: projected.depletedAtMonth,
    limitations: [...toolkitPackageById("retirement-milestones").limits]
  };
}

function analyzeQuotes(values) {
  const quotes = [];
  const missingFields = [];
  for (let index = 1; index <= 3; index += 1) {
    const prefix = `quote${index}`;
    const keys = ["ProductType", "MonthlyPremium", "CoverageAmount", "MonthlyPayout", "UpfrontCost", "UpfrontPayout", "PropertyValue", "AnnualInterestRate", "ProtectionTermMonths", "PremiumTermMonths", "PayoutTermMonths"].map((suffix) => prefix + suffix);
    const present = keys.some((key) => values[key] !== undefined);
    if (!present) continue;
    const productType = values[prefix + "ProductType"] ?? null;
    const monthlyPremium = values[prefix + "MonthlyPremium"] === undefined ? null : BigInt(values[prefix + "MonthlyPremium"]);
    const monthlyPayout = values[prefix + "MonthlyPayout"] === undefined ? null : BigInt(values[prefix + "MonthlyPayout"]);
    const upfrontCost = values[prefix + "UpfrontCost"] === undefined ? null : BigInt(values[prefix + "UpfrontCost"]);
    const upfrontPayout = values[prefix + "UpfrontPayout"] === undefined ? null : BigInt(values[prefix + "UpfrontPayout"]);
    const protectionTerm = values[prefix + "ProtectionTermMonths"] === undefined ? null : BigInt(values[prefix + "ProtectionTermMonths"]);
    const premiumTerm = values[prefix + "PremiumTermMonths"] === undefined ? null : BigInt(values[prefix + "PremiumTermMonths"]);
    const payoutTerm = values[prefix + "PayoutTermMonths"] === undefined ? null : BigInt(values[prefix + "PayoutTermMonths"]);
    const productMissing = [];
    if (productType === null) productMissing.push(prefix + "ProductType");
    else if (productType === "life_protection" || productType === "medical_insurance") {
      for (const fieldId of ["CoverageAmount", "MonthlyPremium", "ProtectionTermMonths", "PremiumTermMonths"]) {
        if (values[prefix + fieldId] === undefined) productMissing.push(prefix + fieldId);
      }
    } else if (productType === "annuity") {
      if (monthlyPremium === null && upfrontCost === null) productMissing.push(prefix + "MonthlyPremium|UpfrontCost");
      if (monthlyPayout === null && upfrontPayout === null) productMissing.push(prefix + "MonthlyPayout|UpfrontPayout");
      if (monthlyPremium !== null && premiumTerm === null) productMissing.push(prefix + "PremiumTermMonths");
      if (monthlyPayout !== null && payoutTerm === null) productMissing.push(prefix + "PayoutTermMonths");
    } else if (productType === "reverse_mortgage") {
      if (values[prefix + "PropertyValue"] === undefined) productMissing.push(prefix + "PropertyValue");
      if (monthlyPayout === null && upfrontPayout === null) productMissing.push(prefix + "MonthlyPayout|UpfrontPayout");
      if (monthlyPayout !== null && payoutTerm === null) productMissing.push(prefix + "PayoutTermMonths");
      if (values[prefix + "AnnualInterestRate"] === undefined) productMissing.push(prefix + "AnnualInterestRate");
    } else if (productType === "other") {
      productMissing.push(prefix + "ProductType (需選擇已支援類別)");
    }
    missingFields.push(...productMissing);
    quotes.push({
      quote: index,
      productType,
      propertyValueCents: values[prefix + "PropertyValue"] ?? null,
      statedAnnualInterestRateBps: values[prefix + "AnnualInterestRate"] ?? null,
      protectionTermMonths: protectionTerm?.toString() ?? null,
      premiumTermMonths: premiumTerm?.toString() ?? null,
      payoutTermMonths: payoutTerm?.toString() ?? null,
      statedCoverageCents: values[prefix + "CoverageAmount"] ?? null,
      statedMonthlyPremiumCents: monthlyPremium?.toString() ?? null,
      statedMonthlyPayoutCents: monthlyPayout?.toString() ?? null,
      statedUpfrontCostCents: upfrontCost?.toString() ?? null,
      statedUpfrontPayoutCents: upfrontPayout?.toString() ?? null,
      recurringPremiumsOverTermCents: monthlyPremium !== null && premiumTerm !== null ? (monthlyPremium * premiumTerm).toString() : null,
      totalPremiumsIncludingUpfrontCents: monthlyPremium !== null && premiumTerm !== null && upfrontCost !== null ? (monthlyPremium * premiumTerm + upfrontCost).toString() : null,
      recurringPayoutsOverTermCents: monthlyPayout !== null && payoutTerm !== null ? (monthlyPayout * payoutTerm).toString() : null,
      totalPayoutsIncludingUpfrontCents: monthlyPayout !== null && payoutTerm !== null && upfrontPayout !== null ? (monthlyPayout * payoutTerm + upfrontPayout).toString() : null,
      missingFields: productMissing
    });
  }
  const status = quotes.length === 0 ? "insufficient" : missingFields.length ? "partial" : "available";
  const sameProductCategory = quotes.length > 1 && quotes.every((quote) => quote.productType === quotes[0].productType);
  const comparisonStatus = quotes.length === 0
    ? "no_quote"
    : quotes.length === 1
      ? "single_quote_only"
      : status !== "available"
        ? "multiple_quotes_incomplete"
        : sameProductCategory ? "same_category_quote_data" : "mixed_categories_not_directly_comparable";
  return {
    type: "financial-product-quote-comparison",
    status,
    comparisonStatus,
    missingFields: quotes.length ? missingFields : ["quote1ProductType", "quote1MonthlyPremium", "quote1CoverageAmount", "quote1MonthlyPayout"],
    message: quotes.length ? missingFields.length ? "請補充各產品類別需要的列明欄位；未提供的資料仍保持未知。" : quotes.length === 1 ? "目前只有一份完整報價；再提供另一份同類別報價才可作並列比較。" : null : "請提供產品類別及一項報價中的保障額、付款或收款資料。",
    currency: "HKD",
    quotes,
    note: "各產品按其類別分組；一次性保障額、定期成本和現金流分開顯示。名義總額不代表同類、可互換或經折現的價值，也不表示產品利益已獲保證。",
    limitations: [...toolkitPackageById("insurance-annuity").limits]
  };
}

function analyzePurchasingPower(values) {
  const horizon = Number(values.horizonMonths);
  const income = BigInt(values.monthlyIncome);
  const expenses = BigInt(values.monthlyExpenses);
  const inflation = BigInt(values.annualInflationRate);
  const incomeShock = BigInt(values.incomeShockRate);
  const expenseShock = BigInt(values.expenseShockRate);
  const futureIncome = valueAfterRate(income, incomeShock, horizon);
  const inflationFactor = factorAfterMonths(inflation, horizon);
  const shockedExpense = valueAfterRate(valueAfterRate(expenses, inflation, horizon), expenseShock, horizon);
  const realIncome = roundSigned(futureIncome * FACTOR_SCALE, inflationFactor);
  const realExpense = roundSigned(shockedExpense * FACTOR_SCALE, inflationFactor);
  const futureBalance = futureIncome - shockedExpense;
  const realBalance = realIncome - realExpense;
  const assetScenarioFields = ["investableAssetBalance", "baselineAnnualReturn", "stressAnnualReturn"];
  const hasAssetScenario = assetScenarioFields.some((fieldId) => values[fieldId] !== undefined);
  const missingFields = hasAssetScenario ? assetScenarioFields.filter((fieldId) => values[fieldId] === undefined) : [];
  let assetReturnScenario = null;
  if (hasAssetScenario && missingFields.length === 0) {
    const assetBalance = BigInt(values.investableAssetBalance);
    const baselineNominal = valueAfterRate(assetBalance, BigInt(values.baselineAnnualReturn), horizon);
    const stressNominal = valueAfterRate(assetBalance, BigInt(values.stressAnnualReturn), horizon);
    const baselineReal = roundSigned(baselineNominal * FACTOR_SCALE, inflationFactor);
    const stressReal = roundSigned(stressNominal * FACTOR_SCALE, inflationFactor);
    assetReturnScenario = {
      startingAssetsCents: assetBalance.toString(),
      baselineAnnualReturnBps: values.baselineAnnualReturn,
      stressAnnualReturnBps: values.stressAnnualReturn,
      baselineFutureValueNominalCents: baselineNominal.toString(),
      stressFutureValueNominalCents: stressNominal.toString(),
      baselineFutureValueRealCents: baselineReal.toString(),
      stressFutureValueRealCents: stressReal.toString(),
      stressMinusBaselineNominalCents: (stressNominal - baselineNominal).toString(),
      stressMinusBaselineRealCents: (stressReal - baselineReal).toString()
    };
  }
  return {
    type: "purchasing-power-stress-analysis",
    status: missingFields.length ? "partial" : "available",
    currency: "HKD",
    horizonMonths: horizon,
    missingFields,
    currentMonthlyBalanceCents: (income - expenses).toString(),
    futureMonthlyIncomeNominalCents: futureIncome.toString(),
    futureMonthlyExpensesNominalCents: shockedExpense.toString(),
    futureMonthlyBalanceNominalCents: futureBalance.toString(),
    futureMonthlyIncomeInCurrentPurchasingPowerCents: realIncome.toString(),
    futureMonthlyExpensesInCurrentPurchasingPowerCents: realExpense.toString(),
    futureMonthlyBalanceInCurrentPurchasingPowerCents: realBalance.toString(),
    assetReturnScenario,
    limitations: [...toolkitPackageById("purchasing-power").limits]
  };
}

export function analyzeFinancialToolkit(packageId, values) {
  const spec = toolkitPackageById(packageId);
  if (!spec) throw new Error("找不到此金融工具包。");
  for (const fieldId of spec.required) {
    if (values[fieldId] === undefined) {
      const missingFields = spec.required.filter((id) => values[id] === undefined);
      return { type: "toolkit-analysis", packageId, status: "insufficient", missingFields, limitations: [...spec.limits] };
    }
  }
  for (const field of spec.fields) {
    if (values[field.id] === undefined) continue;
    if (field.unit === "enum") {
      if (!field.options.includes(values[field.id])) throw new Error(`${field.label}未使用支援的選項。`);
      continue;
    }
    const numeric = BigInt(values[field.id]);
    if (field.unit === "months" && (numeric < 1n || numeric > BigInt(field.max))) {
      throw new Error(`${field.label}需介乎 1 至 ${field.max} 個月。`);
    }
    if (field.unit === "percent" && (numeric < BigInt(field.minBps) || numeric > BigInt(field.maxBps))) {
      throw new Error(`${field.label}超出本次工具包支援的百分比範圍。`);
    }
    if (!field.signed && (field.unit === "money" || field.unit === "signed-money") && numeric < 0n) {
      throw new Error(`${field.label}不可為負數。`);
    }
  }
  if (packageId === "property-mortgage") return analyzeProperty(values);
  if (packageId === "debt-planning") return analyzeDebt(values);
  if (packageId === "investment-cashflow") return analyzeInvestment(values);
  if (packageId === "retirement-milestones") return analyzeRetirement(values);
  if (packageId === "insurance-annuity") return analyzeQuotes(values);
  return analyzePurchasingPower(values);
}
