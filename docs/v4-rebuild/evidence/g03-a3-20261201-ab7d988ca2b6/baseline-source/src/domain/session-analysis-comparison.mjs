export const SESSION_ANALYSIS_COMPARISON_POLICY_ID = "session-analysis-comparison-v1";

function integerCents(value, name, signed = false) {
  if (typeof value !== "string" || !(signed ? /^-?\d+$/u : /^\d+$/u).test(value)) {
    throw new Error(name + " must be a non-negative integer number of cents.");
  }
  return BigInt(value);
}

function roundedTenths(numerator, denominator) {
  if (numerator < 0n || denominator <= 0n) return null;
  return ((numerator * 10n) + (denominator / 2n)) / denominator;
}

function formatTenths(value) {
  if (value === null) return null;
  return (value / 10n).toString() + "." + (value % 10n).toString();
}

export function compareSessionAnalysisTargets({ monthlyBalanceCents, oneTimeCostCents = null, monthlySavingsTargetCents = null }) {
  const monthlyBalance = integerCents(monthlyBalanceCents, "monthlyBalanceCents", true);
  const oneTimeCost = oneTimeCostCents === null ? null : integerCents(oneTimeCostCents, "oneTimeCostCents");
  const savingsTarget = monthlySavingsTargetCents === null ? null : integerCents(monthlySavingsTargetCents, "monthlySavingsTargetCents");
  if (oneTimeCost === null && savingsTarget === null) {
    throw new Error("At least one explicit comparison target is required.");
  }
  if (oneTimeCost === 0n || savingsTarget === 0n) {
    throw new Error("Comparison targets must be greater than zero.");
  }

  const savingsDifference = savingsTarget === null ? null : monthlyBalance - savingsTarget;
  const equivalentMonthsTenths = oneTimeCost === null ? null : roundedTenths(oneTimeCost, monthlyBalance);

  return {
    type: "session-analysis-comparison",
    calculationPolicyId: SESSION_ANALYSIS_COMPARISON_POLICY_ID,
    persisted: false,
    monthlyBalanceCents: monthlyBalance.toString(),
    oneTimeCostCents: oneTimeCost?.toString() ?? null,
    equivalentMonths: equivalentMonthsTenths === null ? null : formatTenths(equivalentMonthsTenths),
    monthlySavingsTargetCents: savingsTarget?.toString() ?? null,
    monthlySavingsDifferenceCents: savingsDifference?.toString() ?? null,
    monthlySavingsTargetStatus: savingsDifference === null
      ? null
      : savingsDifference > 0n ? "above" : savingsDifference < 0n ? "below" : "equal",
    limitations: [
      "Compares the one-time cost with the session-only monthly balance; it does not confirm available cash or affordability.",
      "The monthly balance includes listed items only and excludes unlisted expenses and one-time costs.",
      "The comparison is temporary and is not saved to the plan."
    ]
  };
}
