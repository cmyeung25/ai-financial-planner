export function skillHarnessV1Enabled(environment = process.env) {
  return environment.NORTHSTAR_SKILL_HARNESS_V1 === "1";
}
