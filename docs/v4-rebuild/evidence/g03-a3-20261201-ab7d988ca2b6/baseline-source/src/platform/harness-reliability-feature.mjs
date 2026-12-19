export function harnessReliabilityV1Enabled(environment = process.env) {
  return environment.NORTHSTAR_HARNESS_RELIABILITY_V1 === "1";
}

export function harnessMinimalContextEnabled(environment = process.env) {
  return environment.NORTHSTAR_HARNESS_MINIMAL_CONTEXT === "1";
}
