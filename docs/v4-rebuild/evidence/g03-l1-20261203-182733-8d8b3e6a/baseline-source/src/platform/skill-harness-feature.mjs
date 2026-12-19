export function skillHarnessV1Enabled(environment = process.env) {
  return environment.NORTHSTAR_SKILL_HARNESS_V1 === "1";
}

export function skillActivationV1Enabled(environment = process.env) {
  return environment.NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1 === "1";
}
