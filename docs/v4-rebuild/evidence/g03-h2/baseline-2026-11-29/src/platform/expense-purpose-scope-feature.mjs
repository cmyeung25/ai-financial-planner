export function expensePurposeScopeV2Enabled(environment = process.env) {
  return environment.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 === "1";
}
