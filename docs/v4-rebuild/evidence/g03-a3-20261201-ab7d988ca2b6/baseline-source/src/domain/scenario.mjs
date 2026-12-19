import { createHash } from "node:crypto";
import { CALC_POLICY_ID, CALC_POLICY_REVIEW_STATUS, projectMonthlyCashflow } from "./cashflow.mjs";

export const COMPARISON_VERSION = "monthly-cashflow-comparison-demo-0.1.0";
export const ALLOWED_SCENARIO_CHANGES = Object.freeze(new Set(["target_rent", "care_education"]));

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function hash(value) {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

export function compareMonthlyCashflow({
  facts,
  planId,
  revisionId,
  changes,
  comparisonId,
  baselineEvidenceId,
  proposedEvidenceId,
  generatedAt
}) {
  if (![comparisonId, baselineEvidenceId, proposedEvidenceId, generatedAt].every((value) => typeof value === "string" && value.length > 0)) {
    throw new Error("方案分析需要由平台提供識別碼與生成時間。");
  }
  if (!Array.isArray(changes) || changes.length === 0) throw new Error("請至少設定一項方案變化。");
  const changedIds = new Set();
  const scenarioFacts = structuredClone(facts);
  const normalizedChanges = [];
  for (const change of changes) {
    if (
      !change || !ALLOWED_SCENARIO_CHANGES.has(change.fieldId) ||
      changedIds.has(change.fieldId) ||
      typeof change.amountCents !== "string" ||
      !/^\d+$/u.test(change.amountCents) ||
      !["confirmed", "estimate"].includes(change.certainty) ||
      (change.effectiveMonth !== null && change.effectiveMonth !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/u.test(change.effectiveMonth))
    ) {
      throw new Error("方案變化不符合核准欄位或格式。");
    }
    changedIds.add(change.fieldId);
    const factId = "scenario-fact-" + change.fieldId;
    scenarioFacts[change.fieldId] = {
      factId,
      fieldId: change.fieldId,
      amountCents: change.amountCents,
      currency: "HKD",
      unit: "monthly",
      source: "user_statement",
      sourceRef: "scenario-preview",
      sourceLabel: "你在本機方案預覽中設定",
      certainty: change.certainty,
      temporalBasis: change.effectiveMonth ? "user-selected-effective-month" : "effective-month-unspecified",
      validFrom: change.effectiveMonth ?? null,
      status: "candidate"
    };
    normalizedChanges.push({ ...change, effectiveMonth: change.effectiveMonth ?? null });
  }
  normalizedChanges.sort((left, right) => left.fieldId.localeCompare(right.fieldId));

  const baseline = projectMonthlyCashflow({
    facts,
    planId,
    revisionId,
    evidenceId: baselineEvidenceId,
    generatedAt
  });
  const proposed = projectMonthlyCashflow({
    facts: scenarioFacts,
    planId,
    revisionId,
    evidenceId: proposedEvidenceId,
    generatedAt
  });
  const evidence = {
    evidenceId: comparisonId,
    comparisonVersion: COMPARISON_VERSION,
    metricId: "monthly_residual_cashflow",
    currency: "HKD",
    unit: "per-month",
    planId,
    baseRevisionId: revisionId,
    calcPolicyId: CALC_POLICY_ID,
    calcPolicyReviewStatus: CALC_POLICY_REVIEW_STATUS,
    inputHash: hash({ baseline: baseline.inputHash, changes: normalizedChanges }),
    generatedAt,
    status: "preview",
    changes: normalizedChanges,
    baseline,
    proposed,
    coverage: baseline.coverage === "complete_for_metric" && proposed.coverage === "complete_for_metric"
      ? "complete_for_metric"
      : "insufficient",
    limitations: [
      "這是固定目前資料與列明方案變化的本機 what-if 預覽；不會修改現行計劃。",
      "示範計算政策尚待合資格財務 reviewer 核對，不可用來宣稱負擔能力或投資可行性。",
      "只有你明確確認後，才會保存方案或將方案變化寫成新計劃版本。"
    ]
  };
  if (evidence.coverage === "complete_for_metric") {
    evidence.deltaCents = (BigInt(proposed.valueCents) - BigInt(baseline.valueCents)).toString();
  }
  return evidence;
}
