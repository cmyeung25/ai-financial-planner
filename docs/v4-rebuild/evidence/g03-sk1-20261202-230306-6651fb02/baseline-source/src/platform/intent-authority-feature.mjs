const EXPLICIT_MONTHLY_BUDGET_FORCE_MODES = new Set(["shadow", "disabled"]);

export function explicitMonthlyBudgetForceMode(environment = process.env) {
  const mode = environment.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE;
  return EXPLICIT_MONTHLY_BUDGET_FORCE_MODES.has(mode) ? mode : "enforce";
}
