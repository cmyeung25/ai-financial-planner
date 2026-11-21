/**
 * Platform inventory for the calculation policies currently used by V4.
 * This is governance metadata, not finance approval or a source of formulas.
 * `reviewState` is the normalized internal term; `outputReviewStatus` keeps
 * existing persisted/tool response vocabulary stable until a versioned
 * contract migration is explicitly chosen.
 */
export const CALCULATION_POLICY_REGISTRY_VERSION = "1.0.0";
export const CALCULATION_POLICY_REGISTRY = Object.freeze([
  Object.freeze({
    policyId: "hk-monthly-cashflow-demo-0.1.0",
    version: "0.1.0",
    domain: "monthly_cashflow",
    reviewState: "pending_review",
    outputReviewStatus: "pending-finance-review",
    outputMode: "candidate_numeric_with_limits",
    review: null
  }),
  Object.freeze({
    policyId: "user-assumption-finance-scenarios-0.2.0",
    version: "0.2.0",
    domain: "user_assumption_toolkits",
    reviewState: "pending_review",
    outputReviewStatus: "pending-independent-finance-review",
    outputMode: "candidate_numeric_with_limits",
    review: null
  }),
  Object.freeze({
    policyId: "capital-projection-pending-review-0.1.0",
    version: "0.1.0",
    domain: "capital_projection",
    reviewState: "pending_review",
    outputReviewStatus: "pending_independent_review",
    outputMode: "no_numeric_output_until_approved",
    review: null
  })
]);

const REVIEW_STATES = new Set(["pending_review", "approved", "rejected", "retired"]);
const OUTPUT_MODES = new Set(["candidate_numeric_with_limits", "no_numeric_output_until_approved"]);

function validPolicy(policy) {
  const expectedKeys = ["policyId", "version", "domain", "reviewState", "outputReviewStatus", "outputMode", "review"];
  if (!policy || Object.keys(policy).sort().join(",") !== [...expectedKeys].sort().join(",") ||
      !/^[a-z0-9][a-z0-9._-]{0,119}$/u.test(policy.policyId) || !/^\d+\.\d+\.\d+$/u.test(policy.version) ||
      !policy.policyId.endsWith(policy.version) ||
      typeof policy.domain !== "string" || !/^[a-z][a-z0-9_]{0,79}$/u.test(policy.domain) || !REVIEW_STATES.has(policy.reviewState) ||
      typeof policy.outputReviewStatus !== "string" || policy.outputReviewStatus.length < 1 || policy.outputReviewStatus.length > 80 ||
      /[\u0000-\u001f\u007f]/u.test(policy.outputReviewStatus) || !OUTPUT_MODES.has(policy.outputMode)) return false;
  if (policy.reviewState === "pending_review" || policy.reviewState === "retired" && policy.review === null) return policy.review === null;
  if (policy.review === null || !policy.review || Object.keys(policy.review).sort().join(",") !== "decisionSummary,evidenceRef,reviewedAt,reviewerRef") return false;
  return typeof policy.review.reviewerRef === "string" && /^[a-z0-9][a-z0-9._-]{0,119}$/u.test(policy.review.reviewerRef) &&
    typeof policy.review.reviewedAt === "string" && !Number.isNaN(Date.parse(policy.review.reviewedAt)) && new Date(policy.review.reviewedAt).toISOString() === policy.review.reviewedAt &&
    typeof policy.review.evidenceRef === "string" && policy.review.evidenceRef.trim() === policy.review.evidenceRef &&
    policy.review.evidenceRef.length > 0 && policy.review.evidenceRef.length <= 180 && !/[\u0000-\u001f\u007f]/u.test(policy.review.evidenceRef) &&
    typeof policy.review.decisionSummary === "string" && policy.review.decisionSummary.trim() === policy.review.decisionSummary &&
    policy.review.decisionSummary.length > 0 && policy.review.decisionSummary.length <= 1200 && !/[\u0000-\u001f\u007f]/u.test(policy.review.decisionSummary);
}

if (CALCULATION_POLICY_REGISTRY.some((policy) => !validPolicy(policy)) ||
    new Set(CALCULATION_POLICY_REGISTRY.map((policy) => policy.policyId)).size !== CALCULATION_POLICY_REGISTRY.length ||
    new Set(CALCULATION_POLICY_REGISTRY.map((policy) => policy.domain)).size !== CALCULATION_POLICY_REGISTRY.length) {
  throw new TypeError("Calculation policy registry is invalid or contains an incomplete approval record.");
}

export function getCalculationPolicy(policyId) {
  return CALCULATION_POLICY_REGISTRY.find((policy) => policy.policyId === policyId) ?? null;
}

export function getCalculationPolicyForDomain(domain) {
  return CALCULATION_POLICY_REGISTRY.find((policy) => policy.domain === domain) ?? null;
}

export function getCalculationPolicyRegistrySnapshot() {
  return structuredClone({ registryVersion: CALCULATION_POLICY_REGISTRY_VERSION, policies: CALCULATION_POLICY_REGISTRY });
}

export function isCalculationPolicyOutputStatus(policyId, outputReviewStatus) {
  return getCalculationPolicy(policyId)?.outputReviewStatus === outputReviewStatus;
}
