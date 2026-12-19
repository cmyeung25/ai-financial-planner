import { createHash } from "node:crypto";
import { getCalculationPolicyForDomain } from "./calculation-policy-registry.mjs";
import { FINANCIAL_FIELD_DEFINITION_BY_ID } from "./financial-field-dictionary.mjs";

const CASHFLOW_POLICY = getCalculationPolicyForDomain("monthly_cashflow");
export const CALC_POLICY_ID = CASHFLOW_POLICY.policyId;
export const CALC_POLICY_REVIEW_STATUS = CASHFLOW_POLICY.outputReviewStatus;

const REQUIRED_FIELDS = [
  "monthly_income",
  "target_rent",
  "monthly_commitments",
  "care_education"
];

const FIELD_LABELS = Object.freeze(Object.fromEntries(
  Object.entries(FINANCIAL_FIELD_DEFINITION_BY_ID).map(([fieldId, definition]) => [fieldId, definition.label])
));

const FLOW_FIELDS = Object.freeze([
  { fieldId: "monthly_income", flowType: "income", sign: 1n },
  { fieldId: "target_rent", flowType: "housing_expense", sign: -1n },
  { fieldId: "monthly_commitments", flowType: "commitments_expense", sign: -1n },
  { fieldId: "care_education", flowType: "care_education_expense", sign: -1n }
]);

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function centsFor(facts, fieldId) {
  const fact = facts[fieldId];
  if (!fact || fact.certainty === "unknown" || fact.amountCents === null || fact.amountCents === undefined) return null;
  return BigInt(fact.amountCents);
}

function canonicalFlowEvents(facts, series, rentFieldId) {
  const fields = FLOW_FIELDS.map((field) => field.fieldId === "target_rent" && rentFieldId !== "target_rent"
    ? { ...field, fieldId: rentFieldId }
    : field);
  return fields.map(({ fieldId, flowType, sign }) => {
    const fact = facts[fieldId];
    return {
      eventId: series + ":" + fieldId,
      series,
      fieldId,
      label: FIELD_LABELS[fieldId],
      flowType,
      amountCents: (BigInt(fact.amountCents) * sign).toString(),
      currency: "HKD",
      unit: "monthly",
      effectiveMonth: fact.validFrom ?? null,
      ownerId: fact.ownerId ?? null,
      payerId: fact.payerId ?? null,
      sourceFactId: fact.factId,
      certainty: fact.certainty,
      sourceLabel: fact.sourceLabel ?? "本機計劃資料"
    };
  });
}

export function projectMonthlyCashflow({ facts, planId, revisionId, evidenceId, generatedAt }) {
  const normalizedFacts = Object.fromEntries(Object.keys(facts).sort().map((key) => [key, facts[key]]));
  const missingFields = REQUIRED_FIELDS.filter((fieldId) => centsFor(normalizedFacts, fieldId) === null);
  const usedFields = ["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"]
    .filter((fieldId) => centsFor(normalizedFacts, fieldId) !== null);
  const effectiveMonths = [...new Set(usedFields.map((fieldId) => normalizedFacts[fieldId].validFrom ?? null))];
  const periodConflict = effectiveMonths.length > 1;
  const effectiveMonth = periodConflict ? null : (effectiveMonths[0] ?? null);
  const sourceFactIds = usedFields.map((fieldId) => normalizedFacts[fieldId].factId).filter(Boolean);
  const inputHash = createHash("sha256").update(canonicalJson(
    Object.fromEntries(usedFields.map((fieldId) => [fieldId, normalizedFacts[fieldId]]))
  )).digest("hex");

  const evidence = {
    evidenceId,
    metricId: "monthly_residual_cashflow",
    currency: "HKD",
    unit: "per-month",
    planId,
    revisionId,
    calcPolicyId: CALC_POLICY_ID,
    calcPolicyReviewStatus: CALC_POLICY_REVIEW_STATUS,
    inputHash,
    generatedAt,
    sourceFactIds,
    coverage: missingFields.length === 0 && !periodConflict ? "complete_for_metric" : "insufficient",
    missingFields: missingFields.map((fieldId) => ({ fieldId, label: FIELD_LABELS[fieldId] })),
    periodConflict,
    limitations: [
      "這套示範計算方法還未經專家檢查；結果不是正式理財建議。",
      "只計算你已列出的每月收入和支出，不代表全部家庭收支。",
      "不包括稅項、未列出的欠款、一次性開支、資產、物價上升或投資回報。",
      "這只是按你提供的數字計算每月餘額，不會判斷你是否付得起，也不是借貸或理財建議。"
    ],
    period: effectiveMonth
      ? { start: effectiveMonth, end: effectiveMonth, basis: "monthly", label: effectiveMonth + " 開始月份" }
      : { start: null, end: null, basis: "monthly", label: periodConflict ? "開始月份不一致，不能一起計算" : "每月金額；開始月份未指定" },
    containsEstimates: usedFields.some((fieldId) => normalizedFacts[fieldId].certainty === "estimate"),
    components: [],
    flowEvents: []
  };

  for (const fieldId of usedFields) {
    const fact = normalizedFacts[fieldId];
    evidence.components.push({
      fieldId,
      label: FIELD_LABELS[fieldId],
      factId: fact.factId,
      amountCents: fact.amountCents,
      certainty: fact.certainty,
      sourceLabel: fact.sourceLabel ?? "本機計劃資料",
      effectiveMonth: fact.validFrom ?? null
    });
  }

  if (missingFields.length > 0 || periodConflict) return evidence;

  const income = centsFor(normalizedFacts, "monthly_income");
  const targetRent = centsFor(normalizedFacts, "target_rent");
  const commitments = centsFor(normalizedFacts, "monthly_commitments");
  const careEducation = centsFor(normalizedFacts, "care_education");
  const proposedResidual = income - targetRent - commitments - careEducation;

  evidence.valueCents = proposedResidual.toString();
  evidence.formula = "實收收入 - 新租金 - 其他主要開支 - 育兒及教育開支";
  evidence.proposed = {
    label: "按新安排計算的每月餘額",
    valueCents: proposedResidual.toString()
  };
  evidence.flowEvents.push(...canonicalFlowEvents(normalizedFacts, "proposed", "target_rent"));

  const currentRent = centsFor(normalizedFacts, "current_rent");
  if (currentRent !== null) {
    const currentResidual = income - currentRent - commitments - careEducation;
    evidence.current = {
    label: "按目前租金計算的每月餘額",
      valueCents: currentResidual.toString()
    };
    evidence.rentChangeCents = (targetRent - currentRent).toString();
    evidence.flowEvents.unshift(...canonicalFlowEvents(normalizedFacts, "current", "current_rent"));
  }

  evidence.limitations.push("每項資料最多可記一位負責人和一位付款人。這些名字只用來查看資料，不會改變示範計算結果；計算方法還未經專家檢查。");

  return evidence;
}
