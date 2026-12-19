import {
  FINANCIAL_ITEM_CATEGORIES_BY_KIND,
  FINANCIAL_ITEM_KIND_IDS,
  ACTION_ITEM_STATUS_IDS,
  ACTION_ITEM_STATUS_TRANSITIONS,
  GOAL_CATEGORY_IDS,
  GOAL_PRIORITY_IDS,
  GOAL_STATUS_IDS,
  PROJECTION_METRIC_IDS,
  REVIEW_KIND_IDS,
  REVIEW_STATUS_IDS
} from "./financial-planning-taxonomy.mjs";
import { snapshotFinancialRecords } from "./financial-record-snapshot.mjs";
import { getCalculationPolicy } from "./calculation-policy-registry.mjs";
import { hasGoalDependencyCycle } from "./goal-dependencies.mjs";
import { snapshotMonthlyCashflowRecordIds, validMonthlyCashflowRecord } from "./monthly-cashflow-planning.mjs";

const DOMAIN_SCHEMA_VERSION = "northstar-financial-planning-domain-1.6.0";
const GOAL_STATES = new Set(["not_discussed", "exploring", "none_for_now", "goal_led", "unrecorded"]);
const GOAL_STATUSES = new Set(GOAL_STATUS_IDS);
const CATEGORIES = new Set(GOAL_CATEGORY_IDS);
const PRIORITIES = new Set(GOAL_PRIORITY_IDS);
const REVIEW_KINDS = new Set(REVIEW_KIND_IDS);
const REVIEW_STATUSES = new Set(REVIEW_STATUS_IDS);
const ACTION_ITEM_STATUSES = new Set(ACTION_ITEM_STATUS_IDS);
const METRICS = new Set(PROJECTION_METRIC_IDS);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value, required, optional = []) {
  if (!isRecord(value)) return false;
  const allowed = new Set([...required, ...optional]);
  return required.every((key) => Object.hasOwn(value, key)) && Object.keys(value).every((key) => allowed.has(key));
}

function validId(value) {
  return typeof value === "string" && value.length >= 1 && value.length <= 160;
}

function validText(value, max = 2000) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}

function validTimestamp(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}

function validDateOrMonth(value) {
  if (value === null) return true;
  if (typeof value !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u.test(value)) return false;
  if (value.length === 7) return true;
  const [year, month, day] = value.split("-").map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return candidate.getUTCFullYear() === year && candidate.getUTCMonth() === month - 1 && candidate.getUTCDate() === day;
}

function uniqueStrings(values, predicate = validId) {
  return Array.isArray(values) && new Set(values).size === values.length && values.every(predicate);
}

function validGoalPeriod(value) {
  if (value === null) return true;
  return exactKeys(value, ["start", "end", "precision", "certainty"]) &&
    validDateOrMonth(value.start) && validDateOrMonth(value.end) &&
    ["exact_date", "month", "year", "range", "unknown"].includes(value.precision) &&
    ["confirmed", "estimate", "assumption", "unknown", "declined"].includes(value.certainty);
}

function validFinancialTarget(value) {
  if (value === null) return true;
  if (!exactKeys(value, ["measure", "amountMinor", "currency", "asOfDate", "cadence", "capitalMetric"]) ||
      !["one_time_cost", "recurring_cashflow", "capital_level", "debt_balance", "other"].includes(value.measure) ||
      typeof value.amountMinor !== "string" || !/^(?:0|[1-9][0-9]*)$/u.test(value.amountMinor) ||
      typeof value.currency !== "string" || !/^[A-Z]{3}$/u.test(value.currency) || !validDateOrMonth(value.asOfDate) ||
      !(value.cadence === null || ["one_time", "weekly", "monthly", "quarterly", "yearly"].includes(value.cadence)) ||
      !(value.capitalMetric === null || METRICS.has(value.capitalMetric))) return false;
  if (value.measure === "recurring_cashflow") return ["weekly", "monthly", "quarterly", "yearly"].includes(value.cadence);
  if (value.measure === "capital_level") return METRICS.has(value.capitalMetric);
  return true;
}

function validGoalRevision(value, planId) {
  return exactKeys(value, ["goalRevisionId", "planId", "goalId", "revisionNumber", "previousGoalRevisionId", "description", "category", "status", "priority", "targetPeriod", "financialTarget", "relatedPersonIds", "dependsOnGoalIds", "sourceConversationIds", "confirmedAt"]) &&
    validId(value.goalRevisionId) && value.planId === planId && validId(value.goalId) && Number.isInteger(value.revisionNumber) && value.revisionNumber >= 1 &&
    (value.previousGoalRevisionId === null || validId(value.previousGoalRevisionId)) && validText(value.description) &&
    (value.category === null || CATEGORIES.has(value.category)) && GOAL_STATUSES.has(value.status) &&
    (value.priority === null || PRIORITIES.has(value.priority)) && validGoalPeriod(value.targetPeriod) && validFinancialTarget(value.financialTarget) &&
    uniqueStrings(value.relatedPersonIds) && uniqueStrings(value.dependsOnGoalIds) && uniqueStrings(value.sourceConversationIds) && validTimestamp(value.confirmedAt);
}

function validReviewDecision(value, goalIds, projectionIds) {
  return exactKeys(value, ["decisionId", "text", "goalIds", "projectionRunId", "confirmedAt"]) &&
    validId(value.decisionId) && validText(value.text) && uniqueStrings(value.goalIds) && value.goalIds.every((id) => goalIds.has(id)) &&
    (value.projectionRunId === null || projectionIds.has(value.projectionRunId)) && validTimestamp(value.confirmedAt);
}

function validActionItem(value, planId, reviewIds, goalIds) {
  if (!exactKeys(value, ["actionItemId", "planId", "reviewSessionId", "text", "goalIds", "dueDate", "status", "createdAt", "updatedAt", "completedAt", "statusHistory"]) ||
      !validId(value.actionItemId) || value.planId !== planId || !reviewIds.has(value.reviewSessionId) || !validText(value.text) ||
      !uniqueStrings(value.goalIds) || value.goalIds.some((id) => !goalIds.has(id)) || !validDateOrMonth(value.dueDate) ||
      !ACTION_ITEM_STATUSES.has(value.status) || !validTimestamp(value.createdAt) || !validTimestamp(value.updatedAt) ||
      !(value.completedAt === null || validTimestamp(value.completedAt)) || !Array.isArray(value.statusHistory) || value.statusHistory.length < 1) return false;
  let previousStatus = null;
  let previousAt = null;
  for (const event of value.statusHistory) {
    if (!exactKeys(event, ["status", "changedAt"]) || !ACTION_ITEM_STATUSES.has(event.status) || !validTimestamp(event.changedAt) ||
        (previousAt !== null && event.changedAt < previousAt)) return false;
    const allowed = previousStatus === null ? event.status === "open" : ACTION_ITEM_STATUS_TRANSITIONS[previousStatus]?.includes(event.status);
    if (!allowed) return false;
    previousStatus = event.status;
    previousAt = event.changedAt;
  }
  return previousStatus === value.status && previousAt === value.updatedAt && value.statusHistory[0].changedAt === value.createdAt &&
    (value.status === "completed" ? value.completedAt === value.updatedAt : value.completedAt === null);
}

function validReviewSummary(value, goalIds, projectionIds, factIds, observationIds, assumptionIds, actionItemIds) {
  if (!exactKeys(value, ["overview", "confirmedDecisions", "nextSteps", "actionItemIds", "reviewedFactIds", "reviewedObservationIds", "reviewedAssumptionIds", "confirmedAt"]) ||
      !validText(value.overview) || !Array.isArray(value.confirmedDecisions) ||
      !value.confirmedDecisions.every((decision) => validReviewDecision(decision, goalIds, projectionIds)) ||
      !Array.isArray(value.nextSteps) || !value.nextSteps.every((step) => validText(step)) ||
      !uniqueStrings(value.actionItemIds) || value.actionItemIds.length !== value.nextSteps.length || value.actionItemIds.some((id) => !actionItemIds.has(id)) ||
      !uniqueStrings(value.reviewedFactIds) || !value.reviewedFactIds.every((id) => factIds.has(id)) ||
      !uniqueStrings(value.reviewedObservationIds) || !value.reviewedObservationIds.every((id) => observationIds.has(id)) ||
      !uniqueStrings(value.reviewedAssumptionIds) || !value.reviewedAssumptionIds.every((id) => assumptionIds.has(id)) ||
      !validTimestamp(value.confirmedAt)) return false;
  return true;
}

const ITEM_KINDS = new Set(FINANCIAL_ITEM_KIND_IDS);
const ITEM_LIQUIDITY = new Set(["immediate", "short_term", "illiquid", "restricted", "unknown", "not_applicable"]);
const ITEM_INVESTABILITY = new Set(["investable", "not_investable", "unknown", "not_applicable"]);
const ITEM_ENCUMBRANCE = new Set(["unencumbered", "encumbered", "unknown", "not_applicable"]);
const FACT_SOURCES = new Set(["user_statement", "imported_user_record", "document", "system_derived"]);
const FACT_CERTAINTY = new Set(["confirmed", "estimate", "assumption"]);
const FINANCIAL_FACT_CERTAINTY = new Set(["confirmed", "estimate", "assumption", "unknown"]);
const FACT_CADENCE = new Set(["one_time", "weekly", "monthly", "quarterly", "yearly"]);
const OBSERVATION_KIND = new Set(["reported", "unchanged", "correction"]);
const PROJECTION_COVERAGE = new Set(["complete_for_metric", "partial", "insufficient"]);

function validCurrency(value) {
  return typeof value === "string" && /^[A-Z]{3}$/u.test(value);
}

function validFinancialFact(value, financialItemIds, personIds) {
  if (!exactKeys(value, ["factId", "fieldId", "value", "unit", "currency", "cadence", "source", "sourceRef", "sourceLabel", "certainty", "temporalBasis", "validFrom", "validTo", "financialItemId", "ownerId", "payerId", "status", "reviewedAt", "createdAt"], ["subjectId", "purpose"]) ||
      !(value.purpose === undefined || value.fieldId === "as_is_monthly_expenses_total" && ["budget", "actual"].includes(value.purpose)) ||
      !validId(value.factId) || !validText(value.fieldId, 160) || value.fieldId.trim() !== value.fieldId ||
      !validText(value.unit, 160) || value.unit.trim() !== value.unit || !validText(value.temporalBasis, 160) || value.temporalBasis.trim() !== value.temporalBasis ||
      !(value.subjectId === undefined || value.subjectId === null || personIds.has(value.subjectId)) ||
      !(value.value === null || typeof value.value === "string" && value.value.trim().length > 0 && value.value.length <= 2000 || typeof value.value === "boolean") ||
      !(value.currency === null || validCurrency(value.currency)) || !(value.cadence === null || FACT_CADENCE.has(value.cadence)) ||
      !FACT_SOURCES.has(value.source) || !(value.sourceRef === null || validId(value.sourceRef)) ||
      !(value.sourceLabel === null || validText(value.sourceLabel, 200)) || !FINANCIAL_FACT_CERTAINTY.has(value.certainty) ||
      !validDateOrMonth(value.validFrom) || !validDateOrMonth(value.validTo) ||
      !(value.financialItemId === null || financialItemIds.has(value.financialItemId)) ||
      !(value.ownerId === null || personIds.has(value.ownerId)) || !(value.payerId === null || personIds.has(value.payerId)) ||
      !["saved", "superseded"].includes(value.status) || !(value.reviewedAt === null || validTimestamp(value.reviewedAt)) || !validTimestamp(value.createdAt)) return false;
  if ((value.certainty === "unknown") !== (value.value === null)) return false;
  if (value.unit === "minor_currency_unit" && (typeof value.value !== "string" || !/^-?(0|[1-9][0-9]*)$/u.test(value.value) || !validCurrency(value.currency))) return false;
  if (value.validFrom !== null && value.validTo !== null && value.validFrom > value.validTo) return false;
  return value.status !== "saved" || value.reviewedAt !== null;
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  return validDateOrMonth(value);
}

function monthIndex(value) {
  if (typeof value !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(value)) return null;
  const [year, month] = value.split("-").map(Number);
  return year * 12 + month - 1;
}

function validFinancialItemRevision(value, planId) {
  if (!exactKeys(value, ["financialItemRevisionId", "planId", "financialItemId", "revisionNumber", "previousFinancialItemRevisionId", "kind", "category", "label", "currency", "liquidityClass", "investabilityClass", "encumbranceStatus", "securedByFinancialItemId", "status", "confirmedAt"]) ||
      !validId(value.financialItemRevisionId) || value.planId !== planId || !validId(value.financialItemId) ||
      !Number.isInteger(value.revisionNumber) || value.revisionNumber < 1 || !(value.previousFinancialItemRevisionId === null || validId(value.previousFinancialItemRevisionId)) ||
      !ITEM_KINDS.has(value.kind) || !validText(value.category, 80) || !validText(value.label, 80) || /[\u0000-\u001f\u007f]/u.test(value.label) ||
      !(value.currency === null || validCurrency(value.currency)) || !ITEM_LIQUIDITY.has(value.liquidityClass) || !ITEM_INVESTABILITY.has(value.investabilityClass) ||
      !ITEM_ENCUMBRANCE.has(value.encumbranceStatus) || !(value.securedByFinancialItemId === null || validId(value.securedByFinancialItemId)) ||
      !["active", "closed"].includes(value.status) || !validTimestamp(value.confirmedAt)) return false;
  if (!FINANCIAL_ITEM_CATEGORIES_BY_KIND[value.kind]?.includes(value.category)) return false;
  if (value.kind === "income" || value.kind === "expense") {
    if (value.liquidityClass !== "not_applicable" || value.investabilityClass !== "not_applicable" || value.encumbranceStatus !== "not_applicable" || value.securedByFinancialItemId !== null) return false;
  }
  if (value.kind !== "liability" && value.securedByFinancialItemId !== null) return false;
  return true;
}

function validBalanceObservation(value, planId, financialItemRevisionById) {
  if (!exactKeys(value, ["observationId", "planId", "financialItemId", "financialItemRevisionId", "amountMinor", "currency", "asOfDate", "recordedAt", "precision", "certainty", "source", "sourceRef", "ownerId", "payerId", "observationKind", "supersedesObservationId"]) ||
      !validId(value.observationId) || value.planId !== planId || !validId(value.financialItemId) || !validId(value.financialItemRevisionId) ||
      typeof value.amountMinor !== "string" || !/^(0|[1-9][0-9]*)$/u.test(value.amountMinor) || !validCurrency(value.currency) || !validDate(value.asOfDate) || !validTimestamp(value.recordedAt) ||
      !["exact", "rounded", "approximate"].includes(value.precision) || !FACT_CERTAINTY.has(value.certainty) || !FACT_SOURCES.has(value.source) ||
      !(value.sourceRef === null || validId(value.sourceRef)) || !(value.ownerId === null || value.ownerId === "person-self" || validId(value.ownerId)) ||
      !(value.payerId === null || value.payerId === "person-self" || validId(value.payerId)) || !OBSERVATION_KIND.has(value.observationKind) ||
      !(value.supersedesObservationId === null || validId(value.supersedesObservationId))) return false;
  const revision = financialItemRevisionById.get(value.financialItemRevisionId);
  if (!revision || revision.financialItemId !== value.financialItemId || !["asset", "liability"].includes(revision.kind) ||
      (revision.currency !== null && revision.currency !== value.currency)) return false;
  return (value.observationKind === "reported") === (value.supersedesObservationId === null);
}

function validProjectionAssumption(value, factIds) {
  return exactKeys(value, ["assumptionId", "fieldId", "value", "unit", "currency", "certainty", "sourceFactId", "sourceRef"]) &&
    validId(value.assumptionId) && validId(value.fieldId) && (typeof value.value === "string" || typeof value.value === "boolean") &&
    validId(value.unit) && (value.currency === null || validCurrency(value.currency)) && FACT_CERTAINTY.has(value.certainty) &&
    (value.sourceFactId === null || factIds.has(value.sourceFactId)) && (value.sourceRef === null || validId(value.sourceRef)) &&
    (value.sourceFactId !== null || value.sourceRef !== null);
}

function validProjectionPoint(value, fromMonth, toMonth) {
  const index = monthIndex(value?.period);
  return exactKeys(value, ["period", "coverage", "missingInputIds"].concat(Object.hasOwn(value ?? {}, "valueMinor") ? ["valueMinor"] : [])) &&
    index !== null && index >= fromMonth && index <= toMonth && PROJECTION_COVERAGE.has(value.coverage) && uniqueStrings(value.missingInputIds) &&
    (value.coverage === "complete_for_metric" ? typeof value.valueMinor === "string" && /^-?(0|[1-9][0-9]*)$/u.test(value.valueMinor) :
      value.coverage === "insufficient" ? !Object.hasOwn(value, "valueMinor") :
        (!Object.hasOwn(value, "valueMinor") || (typeof value.valueMinor === "string" && /^-?(0|[1-9][0-9]*)$/u.test(value.valueMinor))));
}

function validProjectionMetric(value, fromMonth, toMonth) {
  if (!exactKeys(value, ["metricId", "currency", "coverage", "points", "missingInputIds", "limitations"]) ||
      !METRICS.has(value.metricId) || !validCurrency(value.currency) || !PROJECTION_COVERAGE.has(value.coverage) ||
      !Array.isArray(value.points) || !value.points.every((point) => validProjectionPoint(point, fromMonth, toMonth)) ||
      !uniqueStrings(value.missingInputIds) || !Array.isArray(value.limitations) || !value.limitations.every((item) => validText(item, 2000))) return false;
  const periods = value.points.map((point) => point.period);
  if (new Set(periods).size !== periods.length || periods.some((period, index) => index > 0 && periods[index - 1] >= period)) return false;
  return value.coverage === "insufficient" && value.points.every((point) => point.coverage === "insufficient" && !Object.hasOwn(point, "valueMinor"));
}

function validProjectionEvent(value, goalIds, factIds, observationById, financialItemIds, selectedGoalIds, fromMonth, toMonth) {
  const index = monthIndex(value?.period);
  return exactKeys(value, ["eventId", "period", "eventType", "amountMinor", "currency", "financialItemId", "sourceFactIds", "sourceObservationIds", "goalIds", "certainty"]) &&
    validId(value.eventId) && index !== null && index >= fromMonth && index <= toMonth &&
    ["income", "expense", "asset_movement", "liability_movement", "contribution", "withdrawal", "valuation_change", "other"].includes(value.eventType) &&
    typeof value.amountMinor === "string" && /^-?(0|[1-9][0-9]*)$/u.test(value.amountMinor) && validCurrency(value.currency) &&
    (value.financialItemId === null || financialItemIds.has(value.financialItemId)) && uniqueStrings(value.sourceFactIds) && value.sourceFactIds.every((id) => factIds.has(id)) &&
    uniqueStrings(value.sourceObservationIds) && value.sourceObservationIds.every((id) => observationById.has(id) &&
      (value.financialItemId === null || observationById.get(id).financialItemId === value.financialItemId)) &&
    uniqueStrings(value.goalIds) && value.goalIds.every((id) => goalIds.has(id) && selectedGoalIds.has(id)) && FACT_CERTAINTY.has(value.certainty);
}

function validProjectionRun(value, planId, revisionById, goalIds, goalRevisionById, financialItemRevisionById, factIds, balanceObservationById) {
  const keys = ["projectionRunId", "planId", "planRevisionId", "goalRevisionRefs", "financialItemRevisionRefs", "variant", "scenarioId", "comparisonGroupId", "startMonth", "endMonth", "periodicity", "currency", "calcPolicyId", "calcPolicyReviewStatus", "projectionEngineVersion", "inputHash", "generatedAt", "status", "coverage", "sourceFactIds", "sourceObservationIds", "assumptions", "events", "metrics", "limitations"];
  const planRevision = revisionById.get(value?.planRevisionId);
  const calculationPolicy = getCalculationPolicy(value?.calcPolicyId);
  if (!exactKeys(value, keys) || !validId(value.projectionRunId) || value.planId !== planId || !planRevision ||
      !["baseline", "goal", "portfolio"].includes(value.variant) || !(value.scenarioId === null || validId(value.scenarioId)) ||
      !(value.comparisonGroupId === null || validId(value.comparisonGroupId)) || monthIndex(value.startMonth) === null || monthIndex(value.endMonth) === null ||
      monthIndex(value.startMonth) > monthIndex(value.endMonth) || value.periodicity !== "monthly" || !validCurrency(value.currency) ||
      !calculationPolicy || calculationPolicy.domain !== "capital_projection" || calculationPolicy.reviewState !== "pending_review" ||
      calculationPolicy.outputMode !== "no_numeric_output_until_approved" || value.calcPolicyReviewStatus !== calculationPolicy.outputReviewStatus ||
      !validId(value.projectionEngineVersion) || !/^[a-f0-9]{64}$/u.test(value.inputHash) || !validTimestamp(value.generatedAt) ||
      !["complete", "partial", "insufficient"].includes(value.status) || !PROJECTION_COVERAGE.has(value.coverage) ||
      !uniqueStrings(value.sourceFactIds) || !value.sourceFactIds.every((id) => factIds.has(id)) ||
      !uniqueStrings(value.sourceObservationIds) || !value.sourceObservationIds.every((id) => balanceObservationById.has(id)) ||
      !Array.isArray(value.goalRevisionRefs) || !Array.isArray(value.financialItemRevisionRefs) ||
      !Array.isArray(value.assumptions) || !Array.isArray(value.events) || value.events.length !== 0 || !Array.isArray(value.metrics) || value.metrics.length !== 3 ||
      !Array.isArray(value.limitations) || !value.limitations.every((item) => validText(item, 2000))) return false;
  const goalRefIds = new Set();
  const goalRefGoalIds = new Set();
  for (const ref of value.goalRevisionRefs) {
    if (!exactKeys(ref, ["goalId", "goalRevisionId"]) || !goalIds.has(ref.goalId) || goalRevisionById.get(ref.goalRevisionId)?.goalId !== ref.goalId ||
        goalRefIds.has(ref.goalRevisionId) || goalRefGoalIds.has(ref.goalId)) return false;
    goalRefIds.add(ref.goalRevisionId);
    goalRefGoalIds.add(ref.goalId);
  }
  if ((value.variant === "baseline" && value.goalRevisionRefs.length !== 0) ||
      (value.variant === "goal" && value.goalRevisionRefs.length !== 1) ||
      (value.variant === "portfolio" && value.goalRevisionRefs.length < 2)) return false;
  const itemRefIds = new Set();
  const itemRefItemIds = new Set();
  const itemRevisionIdByItemId = new Map();
  for (const ref of value.financialItemRevisionRefs) {
    if (!exactKeys(ref, ["financialItemId", "financialItemRevisionId"]) || financialItemRevisionById.get(ref.financialItemRevisionId)?.financialItemId !== ref.financialItemId ||
        itemRefIds.has(ref.financialItemRevisionId) || itemRefItemIds.has(ref.financialItemId)) return false;
    itemRefIds.add(ref.financialItemRevisionId);
    itemRefItemIds.add(ref.financialItemId);
    itemRevisionIdByItemId.set(ref.financialItemId, ref.financialItemRevisionId);
  }
  if (Array.isArray(planRevision.financialItemRevisionRefs)) {
    const revisionItemRefs = new Map(planRevision.financialItemRevisionRefs.map((ref) => [ref.financialItemId, ref.financialItemRevisionId]));
    if (value.financialItemRevisionRefs.some((ref) => revisionItemRefs.get(ref.financialItemId) !== ref.financialItemRevisionId)) return false;
  }
  if (Array.isArray(planRevision.balanceObservationIds)) {
    const revisionObservationIds = new Set(planRevision.balanceObservationIds);
    if (value.sourceObservationIds.some((id) => !revisionObservationIds.has(id))) return false;
  }
  const revisionFactIds = new Set([
    ...Object.values(planRevision.facts ?? {}).map((fact) => fact?.factId).filter(Boolean),
    ...(Array.isArray(planRevision.financialFactIds) ? planRevision.financialFactIds : [])
  ]);
  if (value.sourceFactIds.some((id) => !revisionFactIds.has(id))) return false;
  if (value.sourceObservationIds.some((id) => {
    const observation = balanceObservationById.get(id);
    const itemRevision = financialItemRevisionById.get(itemRevisionIdByItemId.get(observation.financialItemId));
    const observedRevision = financialItemRevisionById.get(observation.financialItemRevisionId);
    return !itemRevision || !observedRevision || itemRevision.status !== "active" || !["asset", "liability"].includes(itemRevision.kind) ||
      observedRevision.kind !== itemRevision.kind || observedRevision.category !== itemRevision.category ||
      (itemRevision.currency !== null && itemRevision.currency !== observation.currency);
  })) return false;
  const runFactIds = new Set(value.sourceFactIds);
  if (!uniqueStrings(value.assumptions.map((item) => item?.assumptionId)) || !value.assumptions.every((item) => validProjectionAssumption(item, runFactIds))) return false;
  const fromMonth = monthIndex(value.startMonth);
  const toMonth = monthIndex(value.endMonth);
  const selectedGoalIds = goalRefGoalIds;
  if (!uniqueStrings(value.events.map((item) => item?.eventId)) || !value.events.every((event) => validProjectionEvent(event, goalIds, runFactIds, balanceObservationById, itemRefItemIds, selectedGoalIds, fromMonth, toMonth) &&
      event.sourceObservationIds.every((id) => value.sourceObservationIds.includes(id)))) return false;
  if (new Set(value.metrics.map((item) => item?.metricId)).size !== 3 || !value.metrics.every((metric) => validProjectionMetric(metric, fromMonth, toMonth))) return false;
  if (value.metrics.some((metric) => metric.currency !== value.currency)) return false;
  const metricCoverage = value.metrics.map((metric) => metric.coverage);
  const expectedCoverage = metricCoverage.includes("insufficient") ? "insufficient" : metricCoverage.includes("partial") ? "partial" : "complete_for_metric";
  const expectedStatus = expectedCoverage === "complete_for_metric" ? "complete" : expectedCoverage;
  if (value.coverage !== expectedCoverage || value.status !== expectedStatus) return false;
  return true;
}

export function createEmptyPlanningCollections() {
  return {
    domainSchemaVersion: DOMAIN_SCHEMA_VERSION,
    goals: [],
    goalRevisions: [],
    reviewSessions: [],
    actionItems: [],
    financialFacts: [],
    monthlyCashflowRecords: [],
    pendingMonthlyCashflowCaptures: [],
    pendingMonthlyCashflowClarificationScopes: [],
    financialItems: [],
    financialItemRevisions: [],
    balanceObservations: [],
    projectionRuns: [],
    receipts: []
  };
}

export function validGoalDiscoveryState(value) {
  return GOAL_STATES.has(value);
}

export function assertPlanningRecords({ plan, revisions, actualObservations, planning }) {
  if (!exactKeys(planning, ["domainSchemaVersion", "goals", "goalRevisions", "reviewSessions", "actionItems", "financialFacts", "monthlyCashflowRecords", "pendingMonthlyCashflowCaptures", "pendingMonthlyCashflowClarificationScopes", "financialItems", "financialItemRevisions", "balanceObservations", "projectionRuns", "receipts"]) ||
      planning.domainSchemaVersion !== DOMAIN_SCHEMA_VERSION ||
      !Array.isArray(planning.goals) || !Array.isArray(planning.goalRevisions) || !Array.isArray(planning.reviewSessions) ||
      !Array.isArray(planning.actionItems) ||
      !Array.isArray(planning.financialFacts) ||
      !Array.isArray(planning.monthlyCashflowRecords) ||
      !Array.isArray(planning.pendingMonthlyCashflowCaptures) ||
      !Array.isArray(planning.pendingMonthlyCashflowClarificationScopes) ||
      !Array.isArray(planning.financialItems) || !Array.isArray(planning.financialItemRevisions) || !Array.isArray(planning.balanceObservations) ||
      !Array.isArray(planning.projectionRuns) || !Array.isArray(planning.receipts)) throw new Error("長期財務規劃資料格式無法安全讀取。");

  const revisionIds = new Set(revisions.map((revision) => revision.revisionId));
  const revisionById = new Map(revisions.map((revision) => [revision.revisionId, revision]));
  const goalIds = new Set();
  const goalRevisionIds = new Set();
  const latestGoalRevisionById = new Map();
  const goalRevisionsById = new Map();
  for (const revision of planning.goalRevisions) {
    if (!validGoalRevision(revision, plan.planId) || goalRevisionIds.has(revision.goalRevisionId)) throw new Error("目標版本資料無法安全讀取。");
    goalRevisionIds.add(revision.goalRevisionId);
    goalRevisionsById.set(revision.goalRevisionId, revision);
    const history = latestGoalRevisionById.get(revision.goalId) ?? [];
    history.push(revision);
    latestGoalRevisionById.set(revision.goalId, history);
  }
  for (const goal of planning.goals) {
    if (!exactKeys(goal, ["goalId", "planId", "currentRevisionId", "createdAt", "updatedAt"]) ||
        !validId(goal.goalId) || goal.planId !== plan.planId || goalIds.has(goal.goalId) ||
        !validTimestamp(goal.createdAt) || !validTimestamp(goal.updatedAt)) throw new Error("目標資料無法安全讀取。");
    const history = latestGoalRevisionById.get(goal.goalId) ?? [];
    history.sort((a, b) => a.revisionNumber - b.revisionNumber);
    if (!history.length || history.some((item, index) => item.revisionNumber !== index + 1 || item.previousGoalRevisionId !== (history[index - 1]?.goalRevisionId ?? null)) ||
        goal.currentRevisionId !== history.at(-1).goalRevisionId) throw new Error("目標版本鏈無法安全讀取。");
    goalIds.add(goal.goalId);
  }
  if (planning.goalRevisions.some((revision) => !goalIds.has(revision.goalId)) ||
      planning.goalRevisions.some((revision) => revision.dependsOnGoalIds.some((id) => id === revision.goalId || !goalIds.has(id)))) {
    throw new Error("目標關聯無法安全讀取。");
  }
  if (hasGoalDependencyCycle([...goalIds].map((goalId) => ({
    goalId,
    dependsOnGoalIds: latestGoalRevisionById.get(goalId).at(-1).dependsOnGoalIds
  })))) {
    throw new Error("目前目標版本包含循環依賴，無法安全讀取。");
  }
  const currentGoalStatuses = [...goalIds].map((goalId) => latestGoalRevisionById.get(goalId).at(-1).status);
  const activeGoalCount = currentGoalStatuses.filter((status) => status === "active").length;
  if ((plan.goalDiscoveryState === "goal_led" && goalIds.size === 0) ||
      (plan.goalDiscoveryState === "none_for_now" && activeGoalCount > 0) ||
      (plan.goalDiscoveryState === "not_discussed" && goalIds.size > 0)) throw new Error("計劃目標狀態與已保存目標不一致。");

  const factIds = new Set([
    ...revisions.flatMap((revision) => Object.values(revision.facts ?? {}).map((fact) => fact.factId)),
    ...planning.financialFacts.map((fact) => fact.factId)
  ]);
  // Historical goals and observations retain the person references that were
  // valid when saved, even after a participant is removed from the latest plan
  // revision. New writes still validate against the current member list.
  const personIds = new Set(revisions.flatMap((revision) => (revision.members ?? []).map((member) => member.personId)));
  personIds.add("person-self");
  if (planning.goalRevisions.some((revision) => revision.relatedPersonIds.some((id) => !personIds.has(id)))) throw new Error("目標家庭成員關聯無法安全讀取。");
  const observationIds = new Set([
    ...actualObservations.map((item) => item.observationId),
    ...planning.balanceObservations.map((item) => item.observationId)
  ]);
  const financialItemsById = new Map();
  const financialItemRevisionById = new Map();
  const financialItemRevisionsByItem = new Map();
  for (const item of planning.financialItems) {
    if (!exactKeys(item, ["financialItemId", "planId", "currentRevisionId", "createdAt"]) || !validId(item.financialItemId) ||
        item.planId !== plan.planId || financialItemsById.has(item.financialItemId) || !validTimestamp(item.createdAt) || !validId(item.currentRevisionId)) {
      throw new Error("財務項目資料無法安全讀取。");
    }
    financialItemsById.set(item.financialItemId, item);
  }
  const financialFactIds = new Set();
  for (const fact of planning.financialFacts) {
    if (!validFinancialFact(fact, new Set(planning.financialItems.map((item) => item.financialItemId)), personIds) || financialFactIds.has(fact.factId)) {
      throw new Error("通用財務資料無法安全讀取。");
    }
    financialFactIds.add(fact.factId);
  }
  const monthlyCashflowRecordIds = new Set();
  const monthlyCashflowRecordsById = new Map();
  const activeCashflowKeys = new Set();
  for (const record of planning.monthlyCashflowRecords) {
    if (!validMonthlyCashflowRecord(record, plan.planId) || monthlyCashflowRecordIds.has(record.recordId)) {
      throw new Error("每月預算／實際資料格式無法安全讀取。");
    }
    monthlyCashflowRecordIds.add(record.recordId);
    monthlyCashflowRecordsById.set(record.recordId, record);
    if (record.status === "saved") {
      const key = [record.recordKind, record.flowType, record.categoryId, record.customLabel ?? "", record.month].join("\u0000");
      if (activeCashflowKeys.has(key)) throw new Error("同一月份和分類不可有多筆有效預算或實際資料。");
      activeCashflowKeys.add(key);
    }
  }
  const pendingCaptureIds = new Set();
  const pendingCapturesById = new Map();
  for (const capture of planning.pendingMonthlyCashflowCaptures) {
    if (!exactKeys(capture, ["captureId", "planId", "conversationId", "label", "amountMinor", "currency", "cadence", "sourceExcerpt", "sourceType", "sourceMessageId", "version", "status", "resolvedRecordIds", "createdAt", "updatedAt"]) ||
        !validId(capture.captureId) || pendingCaptureIds.has(capture.captureId) || capture.planId !== plan.planId ||
        !validId(capture.conversationId) || !validText(capture.label, 120) ||
        typeof capture.amountMinor !== "string" || !/^(0|[1-9][0-9]*)$/u.test(capture.amountMinor) ||
        !(capture.currency === null || typeof capture.currency === "string" && /^[A-Z]{3}$/u.test(capture.currency)) ||
        capture.cadence !== "monthly" || !validText(capture.sourceExcerpt, 320) ||
        !["conversation", "canvas_edit"].includes(capture.sourceType) ||
        !(capture.sourceMessageId === null || validId(capture.sourceMessageId)) ||
        !Number.isInteger(capture.version) || capture.version < 1 ||
        !["pending", "resolved", "removed"].includes(capture.status) || !Array.isArray(capture.resolvedRecordIds) ||
        !uniqueStrings(capture.resolvedRecordIds) || !validTimestamp(capture.createdAt) || !validTimestamp(capture.updatedAt) ||
        capture.updatedAt < capture.createdAt ||
        (capture.status !== "resolved" && capture.resolvedRecordIds.length !== 0) ||
        (capture.status === "resolved" && capture.resolvedRecordIds.length === 0) ||
        capture.resolvedRecordIds.some((id) => {
          const record = monthlyCashflowRecordsById.get(id);
          return !record || record.flowType !== "expense" || record.amountMinor !== capture.amountMinor;
        }) || (capture.status === "resolved" && monthlyCashflowRecordsById.get(capture.resolvedRecordIds.at(-1))?.currency !== capture.currency)) {
      throw new Error("待整理的每月開支資料無法安全讀取。");
    }
    pendingCaptureIds.add(capture.captureId);
    pendingCapturesById.set(capture.captureId, capture);
  }
  const pendingScopeIds = new Set();
  const pendingScopesById = new Map();
  const cashflowReceiptsById = new Map(planning.receipts.map((receipt) => [receipt.receiptId, receipt]));
  const pendingScopeStatuses = new Set(["awaiting_question", "open", "partially_resolved", "resolved", "stale"]);
  const pendingScopeItemStatuses = new Set(["open", "needs_currency", "saved", "stale", "rejected"]);
  for (const scope of planning.pendingMonthlyCashflowClarificationScopes) {
    if (!exactKeys(scope, ["scopeId", "planId", "conversationId", "fieldId", "openingMessageId", "questionMessageIds", "questionPromptMessageId", "receiptId", "status", "captureRefs", "createdAt", "updatedAt"]) ||
        !validId(scope.scopeId) || pendingScopeIds.has(scope.scopeId) || scope.planId !== plan.planId ||
        !validId(scope.conversationId) || scope.fieldId !== "monthly_cashflow_record.recordKind" ||
        !validId(scope.openingMessageId) || !Array.isArray(scope.questionMessageIds) || !uniqueStrings(scope.questionMessageIds) ||
        !(scope.questionPromptMessageId === null || validId(scope.questionPromptMessageId)) ||
        !(scope.receiptId === null || validId(scope.receiptId)) ||
        (scope.receiptId !== null && (cashflowReceiptsById.get(scope.receiptId)?.entityType !== "monthly_cashflow_clarification_scope" ||
          cashflowReceiptsById.get(scope.receiptId)?.entityId !== scope.scopeId)) ||
        !pendingScopeStatuses.has(scope.status) || !Array.isArray(scope.captureRefs) || scope.captureRefs.length < 1 || scope.captureRefs.length > 25 ||
        !validTimestamp(scope.createdAt) || !validTimestamp(scope.updatedAt) || scope.updatedAt < scope.createdAt ||
        (!(["awaiting_question", "open"].includes(scope.status)) && scope.questionMessageIds.length === 0)) {
      throw new Error("待整理開支用途澄清範圍無法安全讀取。");
    }
    const scopedCaptureIds = new Set();
    for (const ref of scope.captureRefs) {
      const capture = pendingCapturesById.get(ref?.captureId);
      const record = ref?.recordId ? monthlyCashflowRecordsById.get(ref.recordId) : null;
      const receipt = ref?.receiptId ? cashflowReceiptsById.get(ref.receiptId) : null;
      if (!exactKeys(ref, ["captureId", "expectedVersion", "status", "purpose", "priorRecordId", "recordId", "receiptId", "answerMessageId"]) ||
          !capture || scopedCaptureIds.has(ref.captureId) || !Number.isInteger(ref.expectedVersion) || ref.expectedVersion < 1 ||
          ref.expectedVersion > capture.version || !pendingScopeItemStatuses.has(ref.status) ||
          !(ref.purpose === null || ["budget", "actual"].includes(ref.purpose)) ||
          !(ref.priorRecordId === null || validId(ref.priorRecordId)) || !(ref.recordId === null || validId(ref.recordId)) || !(ref.receiptId === null || validId(ref.receiptId)) ||
          !(ref.answerMessageId === null || validId(ref.answerMessageId)) ||
          (ref.status === "saved" && (!record || !receipt || receipt.entityType !== "monthly_cashflow_record" || receipt.entityId !== record.recordId ||
            record.recordKind !== ref.purpose || !capture.resolvedRecordIds.includes(record.recordId))) ||
          (ref.status !== "saved" && (ref.recordId !== null || ref.receiptId !== null)) ||
          (scope.status === "awaiting_question" && !scope.questionPromptMessageId) ||
          (scope.status !== "awaiting_question" && scope.questionPromptMessageId !== null)) {
        throw new Error("待整理開支用途澄清項目無法安全讀取。");
      }
      scopedCaptureIds.add(ref.captureId);
    }
    pendingScopeIds.add(scope.scopeId);
    pendingScopesById.set(scope.scopeId, scope);
  }
  for (const scope of pendingScopesById.values()) {
    if (scope.status === "resolved" && scope.captureRefs.some((ref) => ref.status !== "saved") ||
        scope.status === "stale" && !scope.captureRefs.some((ref) => ref.status === "stale")) {
      throw new Error("待整理開支用途澄清狀態與項目不一致。");
    }
  }
  const cashflowSuccessors = new Set();
  for (const record of planning.monthlyCashflowRecords) {
    if (!record.supersedesRecordId) continue;
    const previous = monthlyCashflowRecordsById.get(record.supersedesRecordId);
    const purposeReclassification = previous && previous.recordKind !== record.recordKind && previous.sourceRef === record.sourceRef &&
      previous.amountMinor === record.amountMinor && previous.certainty !== record.certainty;
    const currencyCorrection = previous && previous.recordKind === record.recordKind && previous.currency !== record.currency &&
      previous.sourceRef === record.sourceRef && previous.amountMinor === record.amountMinor && previous.certainty === record.certainty;
    if (!previous || previous.recordKind !== record.recordKind && !purposeReclassification || previous.flowType !== record.flowType ||
        previous.categoryId !== record.categoryId || (previous.customLabel ?? null) !== (record.customLabel ?? null) ||
        (previous.month !== record.month && !purposeReclassification) || (previous.currency !== record.currency && !currencyCorrection) ||
        !["saved", "superseded", "removed"].includes(record.status) || previous.status !== "superseded" || cashflowSuccessors.has(previous.recordId)) {
      throw new Error("每月預算／實際更正來源鏈無法安全讀取。");
    }
    cashflowSuccessors.add(previous.recordId);
  }
  const savedFactScopes = new Set();
  for (const fact of planning.financialFacts) {
    if (fact.status !== "saved") continue;
    const scope = [fact.fieldId, fact.subjectId ?? null, fact.financialItemId].join("\u0000");
    if (savedFactScopes.has(scope)) throw new Error("同一財務資料範圍不可同時有多個有效值。");
    savedFactScopes.add(scope);
  }
  for (const revision of revisions) {
    if (!Array.isArray(revision.financialFactIds) || !uniqueStrings(revision.financialFactIds) ||
        revision.financialFactIds.some((id) => !financialFactIds.has(id))) throw new Error("計劃版本中的財務資料引用無法安全讀取。");
    const pinnedFacts = revision.financialFactIds.map((id) => planning.financialFacts.find((fact) => fact.factId === id));
    if (pinnedFacts.some((fact) => fact.createdAt > revision.createdAt)) throw new Error("計劃版本引用了尚未建立的財務資料。");
  }
  const currentRevision = revisions.find((revision) => revision.revisionId === plan.activeRevisionId);
  const currentSavedFactIds = planning.financialFacts.filter((fact) => fact.status === "saved").map((fact) => fact.factId).sort();
  if (currentRevision && [...currentRevision.financialFactIds].sort().join("\u0000") !== currentSavedFactIds.join("\u0000")) {
    throw new Error("目前計劃版本與有效財務資料不一致。");
  }
  for (const revision of planning.financialItemRevisions) {
    if (!validFinancialItemRevision(revision, plan.planId) || financialItemRevisionById.has(revision.financialItemRevisionId) || !financialItemsById.has(revision.financialItemId)) {
      throw new Error("財務項目版本資料無法安全讀取。");
    }
    financialItemRevisionById.set(revision.financialItemRevisionId, revision);
    const history = financialItemRevisionsByItem.get(revision.financialItemId) ?? [];
    history.push(revision);
    financialItemRevisionsByItem.set(revision.financialItemId, history);
  }
  for (const [financialItemId, item] of financialItemsById) {
    const history = financialItemRevisionsByItem.get(financialItemId) ?? [];
    history.sort((left, right) => left.revisionNumber - right.revisionNumber);
    if (!history.length || history.some((revision, index) => revision.revisionNumber !== index + 1 || revision.previousFinancialItemRevisionId !== (history[index - 1]?.financialItemRevisionId ?? null)) ||
        item.currentRevisionId !== history.at(-1).financialItemRevisionId) throw new Error("財務項目版本鏈無法安全讀取。");
    if (history.at(-1).securedByFinancialItemId !== null) {
      const secured = financialItemRevisionsByItem.get(history.at(-1).securedByFinancialItemId)?.at(-1);
      if (!secured || secured.kind !== "asset" || secured.financialItemId === financialItemId) throw new Error("抵押資產關聯無法安全讀取。");
    }
  }
  for (const revision of planning.financialItemRevisions) {
    if (revision.securedByFinancialItemId !== null) {
      const secured = financialItemRevisionsByItem.get(revision.securedByFinancialItemId)?.at(-1);
      if (!financialItemsById.has(revision.securedByFinancialItemId) || !secured || secured.kind !== "asset" || secured.financialItemId === revision.financialItemId) {
        throw new Error("抵押資產關聯無法安全讀取。");
      }
    }
  }

  const balanceObservationById = new Map();
  const balanceObservationIds = new Set();
  const successors = new Set();
  for (const observation of planning.balanceObservations) {
    if (!validBalanceObservation(observation, plan.planId, financialItemRevisionById) || balanceObservationById.has(observation.observationId) ||
        (observation.ownerId !== null && !personIds.has(observation.ownerId)) || (observation.payerId !== null && !personIds.has(observation.payerId))) {
      throw new Error("財務餘額觀察資料無法安全讀取。");
    }
    if (observation.supersedesObservationId !== null) {
      const parent = balanceObservationById.get(observation.supersedesObservationId);
      if (!parent || parent.financialItemId !== observation.financialItemId || parent.currency !== observation.currency ||
          (observation.observationKind === "unchanged" && (parent.ownerId !== observation.ownerId || parent.payerId !== observation.payerId)) ||
          successors.has(parent.observationId)) {
        throw new Error("財務餘額觀察來源鏈無法安全讀取。");
      }
      successors.add(parent.observationId);
      if (observation.observationKind === "unchanged" && (parent.amountMinor !== observation.amountMinor || parent.certainty !== observation.certainty || observation.asOfDate <= parent.asOfDate)) {
        throw new Error("未變餘額觀察必須沿用前值並使用較後日期。");
      }
    }
    balanceObservationById.set(observation.observationId, observation);
    balanceObservationIds.add(observation.observationId);
  }

  for (const revision of revisions) {
    if (!Array.isArray(revision.cashflowRecordIds) || !uniqueStrings(revision.cashflowRecordIds) ||
        revision.cashflowRecordIds.some((id) => !monthlyCashflowRecordIds.has(id))) {
      throw new Error("計劃版本中的每月預算／實際資料引用無法安全讀取。");
    }
    const itemRefs = revision.financialItemRevisionRefs;
    const observationRefs = revision.balanceObservationIds;
    if (itemRefs === null && observationRefs === null) continue;
    if (!Array.isArray(itemRefs) || !Array.isArray(observationRefs)) throw new Error("計劃版本的財務快照不完整。");

    const itemsAtRevision = [];
    for (const item of financialItemsById.values()) {
      if (item.createdAt > revision.createdAt) continue;
      const itemRevision = (financialItemRevisionsByItem.get(item.financialItemId) ?? [])
        .filter((candidate) => candidate.confirmedAt <= revision.createdAt)
        .at(-1);
      if (itemRevision) itemsAtRevision.push({ ...item, currentRevisionId: itemRevision.financialItemRevisionId });
    }
    const expectedSnapshot = snapshotFinancialRecords({
      financialItems: itemsAtRevision,
      financialItemRevisions: planning.financialItemRevisions,
      balanceObservations: [...balanceObservationById.values()].filter((item) => item.recordedAt <= revision.createdAt)
    });
    if (JSON.stringify(itemRefs) !== JSON.stringify(expectedSnapshot.financialItemRevisionRefs) ||
        JSON.stringify(observationRefs) !== JSON.stringify(expectedSnapshot.balanceObservationIds) ||
        JSON.stringify(revision.cashflowRecordIds) !== JSON.stringify(snapshotMonthlyCashflowRecordIds(planning.monthlyCashflowRecords, revision.createdAt))) {
      throw new Error("計劃版本的財務快照與當時已確認資料不一致。");
    }
  }
  const activeCashflowRecordIds = snapshotMonthlyCashflowRecordIds(planning.monthlyCashflowRecords);
  const currentPlanRevision = revisions.find((revision) => revision.revisionId === plan.activeRevisionId);
  if (currentPlanRevision && JSON.stringify(currentPlanRevision.cashflowRecordIds) !== JSON.stringify(activeCashflowRecordIds)) {
    throw new Error("目前計劃版本與有效每月預算／實際資料不一致。");
  }

  const projectionIds = new Set();
  const projectionById = new Map();
  for (const run of planning.projectionRuns) {
    if (!validProjectionRun(run, plan.planId, revisionById, goalIds, goalRevisionsById, financialItemRevisionById, factIds, balanceObservationById) || projectionIds.has(run.projectionRunId)) {
      throw new Error("Projection 計算證據無法安全讀取。");
    }
    projectionIds.add(run.projectionRunId);
    projectionById.set(run.projectionRunId, run);
  }
  const assumptionIds = new Set(planning.projectionRuns.flatMap((run) => run.assumptions.map((item) => item.assumptionId)));
  const reviewIds = new Set();
  const actionItemIds = new Set();
  for (const item of planning.actionItems) {
    if (!validActionItem(item, plan.planId, new Set(planning.reviewSessions.map((review) => review.reviewSessionId)), goalIds) || actionItemIds.has(item.actionItemId)) {
      throw new Error("後續行動記錄無法安全讀取。");
    }
    actionItemIds.add(item.actionItemId);
  }
  for (const review of planning.reviewSessions) {
    if (!exactKeys(review, ["reviewSessionId", "planId", "kind", "status", "startedAt", "completedAt", "focus", "startRevisionId", "endRevisionId", "goalDiscoveryStateAtStart", "goalDiscoveryStateAtEnd", "goalRevisionRefs", "conversationIds", "projectionRunIds", "summary"]) ||
        !validId(review.reviewSessionId) || reviewIds.has(review.reviewSessionId) || review.planId !== plan.planId || !REVIEW_KINDS.has(review.kind) || !REVIEW_STATUSES.has(review.status) ||
        !validTimestamp(review.startedAt) || !(review.completedAt === null || validTimestamp(review.completedAt)) ||
        !(review.focus === null || validText(review.focus)) || !(review.startRevisionId === null || revisionIds.has(review.startRevisionId)) ||
        !(review.endRevisionId === null || revisionIds.has(review.endRevisionId)) || !GOAL_STATES.has(review.goalDiscoveryStateAtStart) ||
        !GOAL_STATES.has(review.goalDiscoveryStateAtEnd) || !Array.isArray(review.goalRevisionRefs) || !Array.isArray(review.conversationIds) ||
        review.conversationIds.length < 1 || !uniqueStrings(review.conversationIds) || !uniqueStrings(review.projectionRunIds) ||
        review.projectionRunIds.some((id) => !projectionIds.has(id))) throw new Error("檢視記錄無法安全讀取。");
    const refKeys = new Set();
    for (const ref of review.goalRevisionRefs) {
      const revision = goalRevisionsById.get(ref?.goalRevisionId);
      if (!exactKeys(ref, ["goalId", "goalRevisionId"]) || !goalIds.has(ref.goalId) || !revision || revision.goalId !== ref.goalId) throw new Error("檢視記錄中的目標版本無法安全讀取。");
      const key = ref.goalId + ":" + ref.goalRevisionId;
      if (refKeys.has(key)) throw new Error("檢視記錄包含重覆目標版本。");
      refKeys.add(key);
    }
    if ((review.status === "completed" && (!validTimestamp(review.completedAt) || !isRecord(review.summary))) ||
        (review.status !== "completed" && (review.completedAt !== null || review.summary !== null))) throw new Error("檢視記錄狀態與摘要不一致。");
    if (review.summary !== null && !validReviewSummary(review.summary, goalIds, projectionIds, factIds, observationIds, assumptionIds, actionItemIds)) throw new Error("檢視摘要無法安全讀取。");
    const reviewGoalIds = new Set(review.goalRevisionRefs.map((ref) => ref.goalId));
    if (review.summary !== null && review.summary.actionItemIds.some((id, index) => {
      const item = planning.actionItems.find((action) => action.actionItemId === id);
      return item?.reviewSessionId !== review.reviewSessionId || item?.text !== review.summary.nextSteps[index] ||
        item.goalIds.some((goalId) => !reviewGoalIds.has(goalId));
    })) throw new Error("檢視摘要與後續行動記錄不一致。");
    reviewIds.add(review.reviewSessionId);
  }
  if (planning.actionItems.some((item) => !reviewIds.has(item.reviewSessionId))) throw new Error("後續行動所屬檢視不存在。");

  const receiptIds = new Set();
  const idempotencyKeys = new Set();
  for (const receipt of planning.receipts) {
    if (!exactKeys(receipt, ["receiptId", "idempotencyKey", "payloadHash", "command", "entityType", "entityId", "committedAt"]) ||
        !validId(receipt.receiptId) || receiptIds.has(receipt.receiptId) || !validId(receipt.idempotencyKey) || idempotencyKeys.has(receipt.idempotencyKey) ||
        !validText(receipt.payloadHash, 4096) || !validId(receipt.command) || !["goal", "review_session", "action_item", "plan", "financial_fact", "financial_item", "balance_observation", "monthly_cashflow_record", "monthly_cashflow_clarification_scope", "projection_run"].includes(receipt.entityType) ||
        !validId(receipt.entityId) || !validTimestamp(receipt.committedAt)) throw new Error("長期規劃保存回條無法安全讀取。");
    if ((receipt.entityType === "goal" && !goalIds.has(receipt.entityId)) ||
        (receipt.entityType === "review_session" && !reviewIds.has(receipt.entityId)) ||
        (receipt.entityType === "action_item" && !actionItemIds.has(receipt.entityId)) ||
        (receipt.entityType === "financial_fact" && !financialFactIds.has(receipt.entityId)) ||
        (receipt.entityType === "financial_item" && !financialItemsById.has(receipt.entityId)) ||
        (receipt.entityType === "balance_observation" && !balanceObservationById.has(receipt.entityId)) ||
        (receipt.entityType === "monthly_cashflow_record" && !monthlyCashflowRecordIds.has(receipt.entityId)) ||
        (receipt.entityType === "monthly_cashflow_clarification_scope" && !pendingScopeIds.has(receipt.entityId)) ||
        (receipt.entityType === "projection_run" && !projectionIds.has(receipt.entityId)) ||
        (receipt.entityType === "plan" && receipt.entityId !== plan.planId)) throw new Error("長期規劃保存回條找不到所屬資料。");
    receiptIds.add(receipt.receiptId);
    idempotencyKeys.add(receipt.idempotencyKey);
  }
}
