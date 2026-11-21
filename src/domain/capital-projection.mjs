import { getCalculationPolicyForDomain } from "./calculation-policy-registry.mjs";

const CAPITAL_POLICY = getCalculationPolicyForDomain("capital_projection");
export const CAPITAL_PROJECTION_POLICY_ID = CAPITAL_POLICY.policyId;
export const CAPITAL_PROJECTION_ENGINE_VERSION = "northstar-capital-projection-engine-0.1.0";
export const CAPITAL_PROJECTION_REVIEW_STATUS = CAPITAL_POLICY.outputReviewStatus;

const CAPITAL_METRICS = Object.freeze(["net_worth", "liquid_capital", "investable_capital"]);
const POLICY_GATE_ID = "finance-policy:capital-definitions-pending-approval";

/**
 * Assemble a version-pinned ProjectionRun when no approved capital policy is
 * available. This function intentionally emits no monetary values or events.
 */
export function buildUnapprovedCapitalProjection({ request, planId, planRevisionId, currency, goalRevisionRefs,
  financialItemRevisionRefs, sourceFactIds, sourceObservationIds, inputHash, projectionRunId, generatedAt }) {
  if (!request || !["baseline", "goal", "portfolio"].includes(request.variant)) throw new TypeError("Projection request variant is invalid.");
  if (typeof planId !== "string" || typeof planRevisionId !== "string" || !/^[A-Z]{3}$/u.test(currency) ||
      !Array.isArray(goalRevisionRefs) || !Array.isArray(financialItemRevisionRefs) || !Array.isArray(sourceFactIds) || !Array.isArray(sourceObservationIds) ||
      !/^[a-f0-9]{64}$/u.test(inputHash) || typeof projectionRunId !== "string" || typeof generatedAt !== "string") {
    throw new TypeError("Projection snapshot references are invalid.");
  }
  const assumptions = request.assumptions.map((assumption, index) => ({
    assumptionId: projectionRunId + ":assumption:" + String(index + 1),
    fieldId: assumption.fieldId,
    value: assumption.value,
    unit: assumption.unit,
    currency: assumption.currency,
    certainty: assumption.certainty,
    sourceFactId: null,
    sourceRef: request.assumptionSourceRef
  }));
  const metricLimitations = [
    "淨資產、流動資本和可投資資本的納入規則尚未獲獨立金融審閱。",
    "目前不能判定資產負債項目的完整度、可用性、抵押處理或跨期變化。",
    "本次只保存資料版本和未知原因，沒有計算或顯示資本數字。"
  ];
  const metrics = CAPITAL_METRICS.map((metricId) => ({
    metricId,
    currency,
    coverage: "insufficient",
    points: [],
    missingInputIds: [POLICY_GATE_ID],
    limitations: [...metricLimitations]
  }));
  return {
    projectionRunId,
    planId,
    planRevisionId,
    goalRevisionRefs: structuredClone(goalRevisionRefs),
    financialItemRevisionRefs: structuredClone(financialItemRevisionRefs),
    variant: request.variant,
    scenarioId: request.scenarioId,
    comparisonGroupId: null,
    startMonth: request.startMonth,
    endMonth: request.endMonth,
    periodicity: "monthly",
    currency,
    calcPolicyId: CAPITAL_PROJECTION_POLICY_ID,
    calcPolicyReviewStatus: CAPITAL_PROJECTION_REVIEW_STATUS,
    projectionEngineVersion: CAPITAL_PROJECTION_ENGINE_VERSION,
    inputHash,
    generatedAt,
    status: "insufficient",
    coverage: "insufficient",
    sourceFactIds: [...new Set(sourceFactIds)].sort(),
    sourceObservationIds: [...new Set(sourceObservationIds)].sort(),
    assumptions,
    events: [],
    metrics,
    limitations: [...metricLimitations]
  };
}
