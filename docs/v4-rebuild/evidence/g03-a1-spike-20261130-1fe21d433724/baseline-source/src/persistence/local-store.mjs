import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertPlanningRecords, createEmptyPlanningCollections, validGoalDiscoveryState } from "../domain/planning-records.mjs";
import { hasGoalDependencyCycle } from "../domain/goal-dependencies.mjs";
import { snapshotFinancialRecords } from "../domain/financial-record-snapshot.mjs";
import { ACTION_ITEM_STATUS_IDS, ACTION_ITEM_STATUS_TRANSITIONS, FINANCIAL_ITEM_CATEGORIES_BY_KIND } from "../domain/financial-planning-taxonomy.mjs";
import { MONTHLY_BUDGET_FIELD_IDS, financialFactFieldWriteAllowed } from "../domain/financial-field-dictionary.mjs";
import { CALC_POLICY_ID, CALC_POLICY_REVIEW_STATUS } from "../domain/cashflow.mjs";
import { isMonthlyCashflowCategory } from "../domain/monthly-cashflow-planning.mjs";

export const STORE_SCHEMA = "northstar-local-store-14";
const STORE_SCHEMA_V13 = "northstar-local-store-13";
const STORE_SCHEMA_V12 = "northstar-local-store-12";
const STORE_SCHEMA_V11 = "northstar-local-store-11";
const STORE_SCHEMA_V10 = "northstar-local-store-10";
const STORE_SCHEMA_V9 = "northstar-local-store-9";
const STORE_SCHEMA_V8 = "northstar-local-store-8";
const STORE_SCHEMA_V7 = "northstar-local-store-7";
export const BACKUP_FORMAT = "northstar-v4-backup";
const LEGACY_BUDGET_FACT_FIELDS = new Set(MONTHLY_BUDGET_FIELD_IDS);
const STORE_KEYS_V7 = ["schemaVersion", "plan", "revisions", "receipts", "analyses", "scenarios", "actualObservations", "restoreReceipts"];
const STORE_KEYS_V8 = [...STORE_KEYS_V7, "planning"];
const STORE_KEYS = STORE_KEYS_V8;
const FACT_KEYS = ["factId", "fieldId", "amountCents", "currency", "unit", "source", "sourceRef", "sourceLabel", "certainty", "temporalBasis", "validFrom", "validTo", "ownerId", "payerId", "status", "createdAt"];
const FACT_SOURCE_LABELS = new Set([
  "本次規劃對話（已在 Canvas 核對）",
  "你在對話中提供",
  "本次對話提供",
  "本次會談筆記（你要求整理並在 Canvas 核對）",
  "你在共享 Canvas 表格提供",
  "你確認採用的方案"
]);

function clone(value) {
  return structuredClone(value);
}

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function digest(value) {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function createEmptyStore(createdAt, planId = "plan-local-default") {
  return {
    schemaVersion: STORE_SCHEMA,
    plan: {
      planId,
      currency: "HKD",
      scopeStatus: "unknown",
      householdCompleteness: "unknown",
      revisionNumber: 0,
      activeRevisionId: null,
      goalDiscoveryState: "not_discussed",
      goalDiscoveryStateUpdatedAt: createdAt,
      createdAt
    },
    revisions: [],
    receipts: [],
    analyses: [],
    scenarios: [],
    actualObservations: [],
    planning: createEmptyPlanningCollections(),
    restoreReceipts: []
  };
}

function normalizeFactsForCurrentSchema(facts) {
  if (!isRecord(facts)) return facts;
  return Object.fromEntries(Object.entries(facts).map(([fieldId, fact]) => [fieldId,
    isRecord(fact) ? { ...fact, ownerId: fact.ownerId ?? null, payerId: fact.payerId ?? null } : fact
  ]));
}

function migrateActualObservations(observations) {
  return (observations ?? []).map((observation) => ({
    ...observation,
    accountLabel: observation.accountLabel ?? null,
    observationKind: observation.supersedesObservationId ? "correction" : "reported"
  }));
}

function migrateLegacyHouseholdCompletenessToUnknown(state) {
  return {
    ...state,
    schemaVersion: STORE_SCHEMA_V7,
    plan: { ...state.plan, householdCompleteness: "unknown" },
    actualObservations: migrateActualObservations(state.actualObservations),
    revisions: state.revisions.map((revision) => ({
      ...revision,
      householdCompleteness: "unknown"
    }))
  };
}

function migrateStoreV5(state) {
  if (state?.schemaVersion !== "northstar-local-store-5" || !Array.isArray(state.revisions) || !Array.isArray(state.actualObservations)) return null;
  return {
    ...state,
    schemaVersion: STORE_SCHEMA_V7,
    actualObservations: migrateActualObservations(state.actualObservations)
  };
}

function migrateStoreV6(state) {
  if (state?.schemaVersion !== "northstar-local-store-6" || !Array.isArray(state.revisions) || !Array.isArray(state.actualObservations)) return null;
  return { ...state, schemaVersion: STORE_SCHEMA_V7, actualObservations: migrateActualObservations(state.actualObservations) };
}

function migrateStoreV1(state) {
  if (state?.schemaVersion !== "northstar-local-store-1") return null;
  if (!Array.isArray(state.revisions)) return null;
  return migrateLegacyHouseholdCompletenessToUnknown({
    ...state,
    revisions: (state.revisions ?? []).map((revision) => ({ ...revision, facts: normalizeFactsForCurrentSchema(revision.facts), members: [] })),
    scenarios: [],
    actualObservations: [],
    restoreReceipts: []
  });
}

function migrateStoreV2(state) {
  if (state?.schemaVersion !== "northstar-local-store-2") return null;
  if (!Array.isArray(state.revisions)) return null;
  return migrateLegacyHouseholdCompletenessToUnknown({
    ...state,
    revisions: state.revisions.map((revision) => ({ ...revision, facts: normalizeFactsForCurrentSchema(revision.facts), members: [] }))
  });
}

function migrateStoreV3(state) {
  if (state?.schemaVersion !== "northstar-local-store-3" || !Array.isArray(state.revisions)) return null;
  return migrateLegacyHouseholdCompletenessToUnknown({
    ...state,
    revisions: state.revisions.map((revision) => ({ ...revision, facts: normalizeFactsForCurrentSchema(revision.facts) }))
  });
}

function migrateStoreV4(state) {
  if (state?.schemaVersion !== "northstar-local-store-4" || !Array.isArray(state.revisions)) return null;
  return migrateLegacyHouseholdCompletenessToUnknown(state);
}

function migrateStoreV7(state) {
  if (state?.schemaVersion !== STORE_SCHEMA_V7 || !exactKeys(state, STORE_KEYS_V7) ||
      !isRecord(state.plan) || !Array.isArray(state.revisions) || !Array.isArray(state.actualObservations)) return null;
  const unknownState = "unrecorded";
  return {
    ...state,
    schemaVersion: STORE_SCHEMA_V9,
    plan: { ...state.plan, goalDiscoveryState: unknownState, goalDiscoveryStateUpdatedAt: null },
    revisions: state.revisions.map((revision) => ({ ...revision, goalDiscoveryState: unknownState, financialFactIds: [] })),
    planning: {
      domainSchemaVersion: "northstar-financial-planning-domain-1.1.0",
      goals: [], goalRevisions: [], reviewSessions: [], financialFacts: [], financialItems: [],
      financialItemRevisions: [], balanceObservations: [], projectionRuns: [], receipts: []
    }
  };
}

function migrateStoreV8(state) {
  if (state?.schemaVersion !== STORE_SCHEMA_V8 || !exactKeys(state, STORE_KEYS_V8) ||
      !isRecord(state.plan) || !Array.isArray(state.revisions) || !isRecord(state.planning)) return null;
  const oldPlanningKeys = ["domainSchemaVersion", "goals", "goalRevisions", "reviewSessions", "financialItems", "financialItemRevisions", "balanceObservations", "projectionRuns", "receipts"];
  if (!exactKeys(state.planning, oldPlanningKeys) || state.planning.domainSchemaVersion !== "northstar-financial-planning-domain-1.0.0" ||
      !state.revisions.every((revision) => !Object.hasOwn(revision, "financialFactIds"))) return null;
  return {
    ...state,
    schemaVersion: STORE_SCHEMA_V9,
    revisions: state.revisions.map((revision) => ({ ...revision, financialFactIds: [] })),
    planning: { ...state.planning, domainSchemaVersion: "northstar-financial-planning-domain-1.1.0", financialFacts: [] }
  };
}

function migrateStoreV9(state) {
  if (state?.schemaVersion !== STORE_SCHEMA_V9 || !exactKeys(state, STORE_KEYS_V8) || !isRecord(state.planning)) return null;
  const oldPlanningKeys = ["domainSchemaVersion", "goals", "goalRevisions", "reviewSessions", "financialFacts", "financialItems", "financialItemRevisions", "balanceObservations", "projectionRuns", "receipts"];
  if (!exactKeys(state.planning, oldPlanningKeys) || state.planning.domainSchemaVersion !== "northstar-financial-planning-domain-1.1.0") return null;
  const actionItems = [];
  const reviewSessions = state.planning.reviewSessions.map((review) => {
    if (!review || review.status !== "completed" || !review.summary) return review;
    const actionItemIds = (review.summary.nextSteps ?? []).map((text, index) => {
      const actionItemId = "action-migrated-" + createHash("sha256").update(review.reviewSessionId + "\u0000" + index + "\u0000" + text).digest("hex").slice(0, 40);
      const createdAt = review.summary.confirmedAt;
      actionItems.push({
        actionItemId, planId: review.planId, reviewSessionId: review.reviewSessionId, text,
        goalIds: [], dueDate: null, status: "open", createdAt, updatedAt: createdAt, completedAt: null,
        statusHistory: [{ status: "open", changedAt: createdAt }]
      });
      return actionItemId;
    });
    return { ...review, summary: { ...review.summary, actionItemIds } };
  });
  return {
    ...state,
    schemaVersion: STORE_SCHEMA_V10,
    planning: {
      ...state.planning, domainSchemaVersion: "northstar-financial-planning-domain-1.2.0",
      reviewSessions, actionItems
    }
  };
}

function migrateStoreV10(state) {
  if (state?.schemaVersion !== STORE_SCHEMA_V10 || !exactKeys(state, STORE_KEYS_V8) || !isRecord(state.planning)) return null;
  const planningKeys = ["domainSchemaVersion", "goals", "goalRevisions", "reviewSessions", "actionItems", "financialFacts", "financialItems", "financialItemRevisions", "balanceObservations", "projectionRuns", "receipts"];
  if (!exactKeys(state.planning, planningKeys) || state.planning.domainSchemaVersion !== "northstar-financial-planning-domain-1.2.0") return null;
  return {
    ...state,
    schemaVersion: STORE_SCHEMA_V11,
    revisions: state.revisions.map((revision) => ({ ...revision, financialItemRevisionRefs: null, balanceObservationIds: null })),
    planning: { ...state.planning, domainSchemaVersion: "northstar-financial-planning-domain-1.3.0" }
  };
}

function migrateStoreV11(state) {
  if (state?.schemaVersion !== STORE_SCHEMA_V11 || !exactKeys(state, STORE_KEYS_V8) || !isRecord(state.planning)) return null;
  const planningKeys = ["domainSchemaVersion", "goals", "goalRevisions", "reviewSessions", "actionItems", "financialFacts", "financialItems", "financialItemRevisions", "balanceObservations", "projectionRuns", "receipts"];
  if (!exactKeys(state.planning, planningKeys) || state.planning.domainSchemaVersion !== "northstar-financial-planning-domain-1.3.0") return null;
  return {
    ...state,
    schemaVersion: STORE_SCHEMA_V12,
    revisions: state.revisions.map((revision) => ({ ...revision, cashflowRecordIds: [] })),
    planning: {
      ...state.planning,
      domainSchemaVersion: "northstar-financial-planning-domain-1.4.0",
      monthlyCashflowRecords: []
    }
  };
}

function migrateStoreV12(state) {
  if (state?.schemaVersion !== STORE_SCHEMA_V12 || !exactKeys(state, STORE_KEYS_V8) || !isRecord(state.planning)) return null;
  const planningKeys = ["domainSchemaVersion", "goals", "goalRevisions", "reviewSessions", "actionItems", "financialFacts", "monthlyCashflowRecords", "financialItems", "financialItemRevisions", "balanceObservations", "projectionRuns", "receipts"];
  if (!exactKeys(state.planning, planningKeys) || state.planning.domainSchemaVersion !== "northstar-financial-planning-domain-1.4.0") return null;
  return {
    ...state,
    schemaVersion: STORE_SCHEMA_V13,
    planning: {
      ...state.planning,
      domainSchemaVersion: "northstar-financial-planning-domain-1.5.0",
      pendingMonthlyCashflowCaptures: []
    }
  };
}

function migrateStoreV13(state) {
  if (state?.schemaVersion !== STORE_SCHEMA_V13 || !exactKeys(state, STORE_KEYS_V8) || !isRecord(state.planning)) return null;
  const planningKeys = ["domainSchemaVersion", "goals", "goalRevisions", "reviewSessions", "actionItems", "financialFacts", "monthlyCashflowRecords", "pendingMonthlyCashflowCaptures", "financialItems", "financialItemRevisions", "balanceObservations", "projectionRuns", "receipts"];
  if (!exactKeys(state.planning, planningKeys) || state.planning.domainSchemaVersion !== "northstar-financial-planning-domain-1.5.0" ||
      !Array.isArray(state.planning.pendingMonthlyCashflowCaptures)) return null;
  return {
    ...state,
    schemaVersion: STORE_SCHEMA,
    planning: {
      ...state.planning,
      domainSchemaVersion: "northstar-financial-planning-domain-1.6.0",
      pendingMonthlyCashflowCaptures: state.planning.pendingMonthlyCashflowCaptures.map((capture) => ({
        ...capture,
        sourceMessageId: null,
        version: 1
      })),
      pendingMonthlyCashflowClarificationScopes: []
    }
  };
}

function migrateStore(state) {
  if (state?.schemaVersion === STORE_SCHEMA) return state;
  const v7 = migrateStoreV1(state) ?? migrateStoreV2(state) ?? migrateStoreV3(state) ?? migrateStoreV4(state) ?? migrateStoreV5(state) ?? migrateStoreV6(state) ?? (state?.schemaVersion === STORE_SCHEMA_V7 ? state : null);
  if (v7) return migrateStoreV13(migrateStoreV12(migrateStoreV11(migrateStoreV10(migrateStoreV9(migrateStoreV7(v7))))));
  const v8 = migrateStoreV8(state);
  if (v8) return migrateStoreV13(migrateStoreV12(migrateStoreV11(migrateStoreV10(migrateStoreV9(v8)))));
  const migrated = migrateStoreV10(migrateStoreV9(state) ?? state) ?? state;
  const v12 = migrateStoreV12(migrateStoreV11(migrated) ?? migrated) ?? (migrated?.schemaVersion === STORE_SCHEMA_V13 ? migrated : null);
  return migrateStoreV13(v12) ?? (v12?.schemaVersion === STORE_SCHEMA ? v12 : null);
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function exactKeys(value, required, optional = []) {
  if (!isRecord(value)) return false;
  const allowed = new Set([...required, ...optional]);
  return required.every((key) => Object.hasOwn(value, key)) && Object.keys(value).every((key) => allowed.has(key));
}

function boundedString(value, max = 240) {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

function validFinancialItemCreateInput(input) {
  const keys = ["kind", "category", "label", "currency", "liquidityClass", "investabilityClass", "encumbranceStatus", "securedByFinancialItemId"];
  if (!exactKeys(input, keys) || !Object.hasOwn(FINANCIAL_ITEM_CATEGORIES_BY_KIND, input.kind) ||
      !FINANCIAL_ITEM_CATEGORIES_BY_KIND[input.kind].includes(input.category) || !boundedString(input.label, 80) ||
      input.label.trim() !== input.label || /[\u0000-\u001f\u007f]/u.test(input.label) ||
      !(input.currency === null || typeof input.currency === "string" && /^[A-Z]{3}$/u.test(input.currency)) ||
      !["immediate", "short_term", "illiquid", "restricted", "unknown", "not_applicable"].includes(input.liquidityClass) ||
      !["investable", "not_investable", "unknown", "not_applicable"].includes(input.investabilityClass) ||
      !["unencumbered", "encumbered", "unknown", "not_applicable"].includes(input.encumbranceStatus) ||
      !(input.securedByFinancialItemId === null || boundedString(input.securedByFinancialItemId, 160))) return false;
  if (input.kind === "income" || input.kind === "expense") {
    return input.liquidityClass === "not_applicable" && input.investabilityClass === "not_applicable" &&
      input.encumbranceStatus === "not_applicable" && input.securedByFinancialItemId === null;
  }
  return input.kind === "liability" || input.securedByFinancialItemId === null;
}

function validBalanceObservationBatchInput(input) {
  const keys = ["financialItemId", "amountMinor", "currency", "asOfDate", "precision", "certainty", "ownerId", "payerId"];
  if (!exactKeys(input, keys) || !boundedString(input.financialItemId, 160) || typeof input.amountMinor !== "string" ||
      !/^(0|[1-9][0-9]*)$/u.test(input.amountMinor) || typeof input.currency !== "string" || !/^[A-Z]{3}$/u.test(input.currency) ||
      typeof input.asOfDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(input.asOfDate) || Number.isNaN(Date.parse(input.asOfDate + "T00:00:00Z")) ||
      new Date(input.asOfDate + "T00:00:00Z").toISOString().slice(0, 10) !== input.asOfDate ||
      !["exact", "rounded", "approximate"].includes(input.precision) || !["confirmed", "estimate", "assumption"].includes(input.certainty) ||
      !(input.ownerId === null || boundedString(input.ownerId, 160)) || !(input.payerId === null || boundedString(input.payerId, 160))) return false;
  return true;
}

function validPlanId(value) {
  return value === "plan-local-default" || (typeof value === "string" && /^plan-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(value));
}

function validIso(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}

function validMonth(value) {
  return value === null || (typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/u.test(value));
}

function validCents(value, { signed = false, nullable = false } = {}) {
  if (value === null) return nullable;
  if (typeof value !== "string" || !(signed ? /^-?\d+$/u : /^\d+$/u).test(value)) return false;
  try {
    const cents = BigInt(value);
    const magnitude = cents < 0n ? -cents : cents;
    return magnitude <= 99_999_999_999n;
  } catch { return false; }
}

function validPersonReference(value, members) {
  return value === null || value === "person-self" ||
    (typeof value === "string" && members.some((member) => member.personId === value));
}

function validFacts(facts, members = []) {
  if (!isRecord(facts) || Object.keys(facts).some((fieldId) => !LEGACY_BUDGET_FACT_FIELDS.has(fieldId))) return false;
  return Object.entries(facts).every(([fieldId, fact]) => {
    if (!exactKeys(fact, FACT_KEYS)) return false;
    return fact.fieldId === fieldId && boundedString(fact.factId, 120) &&
      (fact.amountCents === null ? fact.certainty === "unknown" : validCents(fact.amountCents) && ["confirmed", "estimate"].includes(fact.certainty)) &&
      fact.currency === "HKD" && fact.unit === "monthly" && fact.source === "user_statement" &&
      boundedString(fact.sourceRef, 180) && /^(session-turn|session-note|canvas-submit|intake|scenario):[\w-]{1,160}$/u.test(fact.sourceRef) && FACT_SOURCE_LABELS.has(fact.sourceLabel) &&
      ["confirmed", "estimate", "unknown"].includes(fact.certainty) &&
      ["user-selected-effective-month", "effective-month-unspecified"].includes(fact.temporalBasis) &&
      validMonth(fact.validFrom) && (fact.validTo === null || validMonth(fact.validTo)) &&
      validPersonReference(fact.ownerId, members) && validPersonReference(fact.payerId, members) &&
      fact.status === "saved" && validIso(fact.createdAt);
  });
}

const MEMBER_KEYS = ["personId", "relationship", "planningInclusion", "ageObservation", "sourceRef", "sourceLabel", "createdAt"];
const MEMBER_SOURCE_LABELS = new Set(["本次規劃對話（已在 Canvas 核對）", "你在對話中明確提供"]);
const MEMBER_REMOVAL_SOURCE_LABEL = "你在共享 Canvas 確認移除";
const MEMBER_INCLUSION_SOURCE_LABEL = "你在共享 Canvas 明確選擇";
const ACTUAL_OBSERVATION_SOURCE_LABELS = new Set(["你在本機實際觀察表格提供", "你在對話中提供"]);
const CASHFLOW_FORMULAS = new Set([
  "實收收入 - 新租金 - 其他主要開支 - 育兒及教育開支",
  // Keep previously saved evidence readable; this is a display label, not a calculation policy.
  "實收收入 - 新租金 - 其他主要開支 - 孩子照顧和教育費"
]);

function validAgeObservation(value) {
  if (value === null) return true;
  if (!exactKeys(value, ["amount", "unit", "precision", "asOf"]) ||
      typeof value.amount !== "string" || !/^\d{1,3}$/u.test(value.amount) ||
      !["months", "years"].includes(value.unit) || !["stated", "approximate"].includes(value.precision) ||
      (value.asOf !== null && !validIso(value.asOf))) return false;
  const amount = Number(value.amount);
  return amount > 0 && (value.unit === "months" ? amount <= 1200 : amount <= 100);
}

function validMembers(members) {
  if (!Array.isArray(members) || members.length > 100) return false;
  const personIds = new Set();
  return members.every((member) => {
    if (!exactKeys(member, MEMBER_KEYS) || !boundedString(member.personId, 120) || personIds.has(member.personId) ||
        !["child", "partner"].includes(member.relationship) || !["unknown", "included", "excluded"].includes(member.planningInclusion) || !validAgeObservation(member.ageObservation) ||
        !boundedString(member.sourceRef, 180) || !/^session-turn:[\w-]{1,160}$/u.test(member.sourceRef) ||
        !MEMBER_SOURCE_LABELS.has(member.sourceLabel) || !validIso(member.createdAt)) return false;
    personIds.add(member.personId);
    return true;
  });
}

function validFlowPersonReference(value) {
  return value === null || value === "person-self" ||
    (typeof value === "string" && /^person-[\w-]{1,116}$/u.test(value));
}

function validFlowEvents(evidence) {
  if (!Object.hasOwn(evidence, "flowEvents")) return true;
  const events = evidence.flowEvents;
  if (!Array.isArray(events) || events.length > 8) return false;
  if (evidence.coverage === "insufficient") return events.length === 0;

  const componentByField = new Map(evidence.components.map((item) => [item.fieldId, item]));
  const expectedFields = [
    ...(evidence.current ? [
      ["current", "monthly_income", "income"],
      ["current", "current_rent", "housing_expense"],
      ["current", "monthly_commitments", "commitments_expense"],
      ["current", "care_education", "care_education_expense"]
    ] : []),
    ["proposed", "monthly_income", "income"],
    ["proposed", "target_rent", "housing_expense"],
    ["proposed", "monthly_commitments", "commitments_expense"],
    ["proposed", "care_education", "care_education_expense"]
  ];
  if (events.length !== expectedFields.length) return false;

  const totals = { current: 0n, proposed: 0n };
  for (const [index, [series, fieldId, flowType]] of expectedFields.entries()) {
    const event = events[index];
    const component = componentByField.get(fieldId);
    if (!component || !exactKeys(event, [
      "eventId", "series", "fieldId", "label", "flowType", "amountCents", "currency", "unit", "effectiveMonth",
      "ownerId", "payerId", "sourceFactId", "sourceLabel"
    ], ["certainty"]) || event.eventId !== series + ":" + fieldId || event.series !== series || event.fieldId !== fieldId ||
        event.label !== component.label || event.flowType !== flowType || !validCents(event.amountCents, { signed: true }) ||
        event.currency !== "HKD" || event.unit !== "monthly" || !validMonth(event.effectiveMonth) ||
        event.effectiveMonth !== component.effectiveMonth || !validFlowPersonReference(event.ownerId) || !validFlowPersonReference(event.payerId) ||
        event.sourceFactId !== component.factId ||
        (event.certainty !== undefined && component.certainty !== undefined && event.certainty !== component.certainty) ||
        event.sourceLabel !== component.sourceLabel) return false;
    const amount = BigInt(event.amountCents);
    if ((flowType === "income" && amount < 0n) || (flowType !== "income" && amount > 0n)) return false;
    totals[series] += amount;
  }
  return totals.proposed.toString() === evidence.valueCents &&
    (!evidence.current || totals.current.toString() === evidence.current.valueCents);
}

function validEvidence(evidence, comparison = false, expectedPlanId = null) {
  const projectionKeys = ["evidenceId", "metricId", "currency", "unit", "planId", "revisionId", "calcPolicyId", "calcPolicyReviewStatus", "inputHash", "generatedAt", "sourceFactIds", "coverage", "missingFields", "periodConflict", "limitations", "period", "components"];
  const projectionOptional = ["valueCents", "formula", "proposed", "current", "rentChangeCents", "idempotencyKey", "flowEvents", "containsEstimates"];
  const comparisonKeys = ["evidenceId", "comparisonVersion", "metricId", "currency", "unit", "planId", "baseRevisionId", "calcPolicyId", "calcPolicyReviewStatus", "inputHash", "generatedAt", "status", "changes", "baseline", "proposed", "coverage", "limitations"];
  const comparisonOptional = ["deltaCents"];
  if (comparison) {
    if (!exactKeys(evidence, comparisonKeys, comparisonOptional) || evidence.comparisonVersion !== "monthly-cashflow-comparison-demo-0.1.0" ||
        evidence.metricId !== "monthly_residual_cashflow" || evidence.currency !== "HKD" || evidence.unit !== "per-month" ||
        !validPlanId(evidence.planId) || (expectedPlanId !== null && evidence.planId !== expectedPlanId) ||
        (evidence.baseRevisionId !== null && !boundedString(evidence.baseRevisionId, 120)) ||
        evidence.calcPolicyId !== CALC_POLICY_ID || evidence.calcPolicyReviewStatus !== CALC_POLICY_REVIEW_STATUS ||
        !/^[a-f0-9]{64}$/u.test(evidence.inputHash) || !validIso(evidence.generatedAt) ||
        evidence.status !== "preview" || !validEvidence(evidence.baseline, false, expectedPlanId) || !validEvidence(evidence.proposed, false, expectedPlanId)) return false;
    if (!Array.isArray(evidence.changes) || evidence.changes.length < 1 || evidence.changes.length > 2) return false;
    const changesValid = evidence.changes.every((change) => exactKeys(change, ["fieldId", "amountCents", "effectiveMonth"], ["certainty"]) &&
      ["target_rent", "care_education"].includes(change.fieldId) && validCents(change.amountCents) &&
      (change.certainty === undefined || ["confirmed", "estimate"].includes(change.certainty)) && validMonth(change.effectiveMonth));
    return changesValid && ["complete_for_metric", "insufficient"].includes(evidence.coverage) &&
      (evidence.coverage === "complete_for_metric" ? validCents(evidence.deltaCents, { signed: true }) : !Object.hasOwn(evidence, "deltaCents")) &&
      Array.isArray(evidence.limitations) && evidence.limitations.length > 0 && evidence.limitations.every((item) => boundedString(item, 500));
  }
  if (!exactKeys(evidence, projectionKeys, projectionOptional)) return false;
  if (
    evidence.metricId !== "monthly_residual_cashflow" || evidence.currency !== "HKD" || evidence.unit !== "per-month" ||
    !validPlanId(evidence.planId) || (expectedPlanId !== null && evidence.planId !== expectedPlanId) ||
    evidence.calcPolicyId !== CALC_POLICY_ID || evidence.calcPolicyReviewStatus !== CALC_POLICY_REVIEW_STATUS ||
    !/^[a-f0-9]{64}$/u.test(evidence.inputHash) || !validIso(evidence.generatedAt) ||
    !["complete_for_metric", "insufficient"].includes(evidence.coverage) || typeof evidence.periodConflict !== "boolean" ||
    (evidence.containsEstimates !== undefined && typeof evidence.containsEstimates !== "boolean") || !Array.isArray(evidence.sourceFactIds) ||
    !Array.isArray(evidence.missingFields) || !Array.isArray(evidence.components) || evidence.components.length > 5 ||
    !Array.isArray(evidence.limitations) || evidence.limitations.length === 0 || !evidence.limitations.every((item) => boundedString(item, 500))
  ) return false;
  if (Object.hasOwn(evidence, "idempotencyKey") && !boundedString(evidence.idempotencyKey, 200)) return false;
  if (!exactKeys(evidence.period, ["start", "end", "basis", "label"]) || evidence.period.basis !== "monthly" ||
      !validMonth(evidence.period.start) || !validMonth(evidence.period.end) || !boundedString(evidence.period.label, 100)) return false;
  if (!evidence.sourceFactIds.every((item) => boundedString(item, 120))) return false;
  if (!evidence.missingFields.every((item) => exactKeys(item, ["fieldId", "label"]) && LEGACY_BUDGET_FACT_FIELDS.has(item.fieldId) && boundedString(item.label, 100))) return false;
  if (!evidence.components.every((item) => exactKeys(item, ["fieldId", "label", "factId", "amountCents", "sourceLabel", "effectiveMonth"], ["certainty"]) &&
      LEGACY_BUDGET_FACT_FIELDS.has(item.fieldId) && boundedString(item.label, 100) && boundedString(item.factId, 120) && validCents(item.amountCents) &&
      (item.certainty === undefined || ["confirmed", "estimate"].includes(item.certainty)) && boundedString(item.sourceLabel, 100) && validMonth(item.effectiveMonth))) return false;
  if (evidence.coverage === "insufficient") return !Object.hasOwn(evidence, "valueCents") && !Object.hasOwn(evidence, "proposed") && !Object.hasOwn(evidence, "current") && validFlowEvents(evidence);
  return validCents(evidence.valueCents, { signed: true }) && CASHFLOW_FORMULAS.has(evidence.formula) &&
    exactKeys(evidence.proposed, ["label", "valueCents"]) && boundedString(evidence.proposed.label, 100) && validCents(evidence.proposed.valueCents, { signed: true }) &&
    (!Object.hasOwn(evidence, "current") || (exactKeys(evidence.current, ["label", "valueCents"]) && boundedString(evidence.current.label, 100) && validCents(evidence.current.valueCents, { signed: true }))) &&
    (!Object.hasOwn(evidence, "rentChangeCents") || validCents(evidence.rentChangeCents, { signed: true })) && validFlowEvents(evidence);
}

function validEvidenceAttribution(evidence, revision) {
  if (!Array.isArray(evidence.flowEvents)) return true;
  return evidence.flowEvents.every((event) => {
    const fact = revision.facts[event.fieldId];
    return fact && fact.factId === event.sourceFactId && event.ownerId === fact.ownerId && event.payerId === fact.payerId &&
      validPersonReference(event.ownerId, revision.members) && validPersonReference(event.payerId, revision.members);
  });
}

function assertStoreShape(state) {
  const planKeys = ["planId", "currency", "scopeStatus", "householdCompleteness", "revisionNumber", "activeRevisionId", "goalDiscoveryState", "goalDiscoveryStateUpdatedAt", "createdAt"];
  const revisionKeys = ["revisionId", "revisionNumber", "parentRevisionId", "command", "calcPolicyId", "scopeStatus", "householdCompleteness", "goalDiscoveryState", "createdAt", "facts", "members", "financialFactIds", "financialItemRevisionRefs", "balanceObservationIds", "cashflowRecordIds"];
  const receiptKeys = ["receiptId", "idempotencyKey", "payloadHash", "status", "command", "revisionId", "revisionNumber", "committedAt", "changedFields"];
  const valid = isRecord(state) && exactKeys(state, STORE_KEYS) && state.schemaVersion === STORE_SCHEMA &&
    exactKeys(state.plan, planKeys) && validPlanId(state.plan.planId) && state.plan.currency === "HKD" &&
    ["unknown", "partial", "confirmed"].includes(state.plan.scopeStatus) && ["unknown", "partial", "confirmed"].includes(state.plan.householdCompleteness) && Number.isInteger(state.plan.revisionNumber) &&
    validGoalDiscoveryState(state.plan.goalDiscoveryState) && (state.plan.goalDiscoveryStateUpdatedAt === null || validIso(state.plan.goalDiscoveryStateUpdatedAt)) &&
    state.plan.revisionNumber >= 0 && (state.plan.activeRevisionId === null || boundedString(state.plan.activeRevisionId, 120)) && validIso(state.plan.createdAt) &&
    Array.isArray(state.revisions) && Array.isArray(state.receipts) && Array.isArray(state.analyses) && Array.isArray(state.scenarios) &&
    Array.isArray(state.actualObservations) && Array.isArray(state.restoreReceipts) && isRecord(state.planning);
  if (!valid) throw new Error("本機資料格式無法安全讀取，原有資料未被改動。");
  if (state.revisions.length !== state.plan.revisionNumber || state.plan.activeRevisionId !== (state.revisions.at(-1)?.revisionId ?? null)) {
    throw new Error("本機資料版本鏈無法安全讀取。");
  }
  const revisionIds = new Set();
  for (let index = 0; index < state.revisions.length; index += 1) {
    const revision = state.revisions[index];
    const priorHouseholdCompleteness = state.revisions[index - 1]?.householdCompleteness ?? "unknown";
    if (!exactKeys(revision, revisionKeys) || !boundedString(revision.revisionId, 120) || revisionIds.has(revision.revisionId) ||
        revision.revisionNumber !== index + 1 || revision.parentRevisionId !== (state.revisions[index - 1]?.revisionId ?? null) ||
        !["confirm-budget-intake", "conversation-fact-auto-save", "undo-conversation-fact-auto-save", "adopt-scenario", "confirm-planning-scope", "confirm-household-completeness", "add-household-member", "set-household-member-inclusion", "remove-household-member", "set-goal-discovery-state", "confirm-goal", "add-financial-item", "add-financial-item-batch", "revise-financial-item", "record-balance-observation", "record-balance-observation-batch", "confirm-financial-fact", "confirm-financial-fact-batch", "supersede-financial-fact", "record-monthly-cashflow-batch", "reclassify-monthly-cashflow-purpose", "resolve-monthly-cashflow-purpose", "remove-monthly-cashflow-record"].includes(revision.command) ||
        revision.calcPolicyId !== CALC_POLICY_ID || !["unknown", "partial", "confirmed"].includes(revision.scopeStatus) ||
        !["unknown", "partial", "confirmed"].includes(revision.householdCompleteness) || !validGoalDiscoveryState(revision.goalDiscoveryState) ||
        !validIso(revision.createdAt) || !validMembers(revision.members) || !validFacts(revision.facts, revision.members)) throw new Error("本機資料版本鏈無法安全讀取。");
    const previousGoalState = state.revisions[index - 1]?.goalDiscoveryState ?? (state.plan.goalDiscoveryState === "unrecorded" ? "unrecorded" : "not_discussed");
    if ((revision.command === "set-goal-discovery-state" && revision.goalDiscoveryState === previousGoalState) ||
        (revision.command === "confirm-goal" && revision.goalDiscoveryState !== "goal_led") ||
        (!['set-goal-discovery-state', 'confirm-goal'].includes(revision.command) && revision.goalDiscoveryState !== previousGoalState)) {
      throw new Error("本機目標探索狀態版本無法安全讀取。");
    }
    const rosterChanged = ["add-household-member", "remove-household-member"].includes(revision.command);
    if ((rosterChanged && revision.householdCompleteness !== "unknown") ||
        (revision.command === "confirm-household-completeness" && revision.householdCompleteness === priorHouseholdCompleteness) ||
        (revision.command !== "confirm-household-completeness" && !rosterChanged && revision.householdCompleteness !== priorHouseholdCompleteness)) {
      throw new Error("本機家庭成員清單狀態版本無法安全讀取。");
    }
    if (rosterChanged && priorHouseholdCompleteness !== "unknown") {
      const receipt = state.receipts.find((item) => item.revisionId === revision.revisionId);
      if (!receipt?.changedFields?.some((item) => item.fieldId === "household_completeness" && item.status === "unknown")) {
        throw new Error("家庭關係變動缺少清單狀態回條。");
      }
    }
    revisionIds.add(revision.revisionId);
  }
  if (state.plan.scopeStatus !== (state.revisions.at(-1)?.scopeStatus ?? "unknown")) throw new Error("本機資料範圍版本無法安全讀取。");
  if (state.plan.householdCompleteness !== (state.revisions.at(-1)?.householdCompleteness ?? "unknown")) throw new Error("本機家庭成員清單狀態無法安全讀取。");
  if (state.plan.goalDiscoveryState !== (state.revisions.at(-1)?.goalDiscoveryState ?? (state.plan.goalDiscoveryState === "unrecorded" ? "unrecorded" : "not_discussed"))) {
    throw new Error("本機目標探索狀態與版本鏈不一致。");
  }
  const receiptIds = new Set();
  for (const receipt of state.receipts) {
    const revision = state.revisions.find((item) => item.revisionId === receipt?.revisionId);
    if (!exactKeys(receipt, receiptKeys) || !revision || receipt.revisionNumber !== revision.revisionNumber || receipt.status !== "saved" ||
        !boundedString(receipt.receiptId, 120) || receiptIds.has(receipt.receiptId) || !boundedString(receipt.idempotencyKey, 200) || !boundedString(receipt.payloadHash, 4096) ||
        receipt.command !== revision.command || !validIso(receipt.committedAt) || !Array.isArray(receipt.changedFields) || receipt.changedFields.length === 0 ||
        !receipt.changedFields.every((item) => {
          if (item?.status === "removed") {
            const autoSavedRevision = state.revisions.find((candidate) => candidate.revisionId === revision.parentRevisionId);
            const originalRevision = autoSavedRevision && state.revisions.find((candidate) => candidate.revisionId === autoSavedRevision.parentRevisionId);
            return revision.command === "undo-conversation-fact-auto-save" &&
              exactKeys(item, ["fieldId", "status", "sourceLabel"]) && LEGACY_BUDGET_FACT_FIELDS.has(item.fieldId) &&
              item.sourceLabel === "你已撤回剛才的記錄" &&
              autoSavedRevision?.command === "conversation-fact-auto-save" &&
              Object.hasOwn(autoSavedRevision.facts, item.fieldId) &&
              !Object.hasOwn(revision.facts, item.fieldId) &&
              !Object.hasOwn(originalRevision?.facts ?? {}, item.fieldId);
          }
          if (item?.fieldId === "planning_scope") {
            return exactKeys(item, ["fieldId", "certainty", "status", "sourceLabel"]) && item.certainty === "confirmed" &&
              ["partial", "confirmed"].includes(item.status) && boundedString(item.sourceLabel, 120);
          }
          if (item?.fieldId === "household_completeness") {
            const userConfirmed = item.certainty === "confirmed" && ["partial", "confirmed"].includes(item.status) &&
              item.sourceLabel === "你在 Canvas 確認家庭成員清單狀態";
            const invalidatedByRosterChange = item.certainty === "unknown" && item.status === "unknown" &&
              item.sourceLabel === "家庭關係清單有變更，原確認已清除";
            return exactKeys(item, ["fieldId", "certainty", "status", "sourceLabel"]) && item.status === revision.householdCompleteness &&
              (userConfirmed || invalidatedByRosterChange);
          }
          if (item?.fieldId === "household_member") {
            const member = revision.members.find((candidate) => candidate.personId === item.personId);
            return exactKeys(item, ["fieldId", "personId", "relationship", "ageObservation", "sourceLabel"]) &&
              ["child", "partner"].includes(item.relationship) && MEMBER_SOURCE_LABELS.has(item.sourceLabel) && member?.sourceLabel === item.sourceLabel && member?.relationship === item.relationship &&
              canonicalJson(item.ageObservation) === canonicalJson(member.ageObservation);
          }
          if (item?.fieldId === "household_member_removed") {
            const previousRevision = state.revisions.find((candidate) => candidate.revisionId === revision.parentRevisionId);
            const memberIndex = previousRevision?.members.findIndex((candidate) => candidate.personId === item.personId) ?? -1;
            const member = memberIndex >= 0 ? previousRevision.members[memberIndex] : null;
            return exactKeys(item, ["fieldId", "personId", "memberOrdinal", "relationship", "ageObservation", "sourceLabel"]) &&
              Number.isInteger(item.memberOrdinal) && item.memberOrdinal === memberIndex + 1 &&
              ["child", "partner"].includes(item.relationship) && item.sourceLabel === MEMBER_REMOVAL_SOURCE_LABEL && member?.relationship === item.relationship &&
              canonicalJson(item.ageObservation) === canonicalJson(member.ageObservation) &&
              !revision.members.some((candidate) => candidate.personId === item.personId);
          }
          if (item?.fieldId === "household_member_inclusion") {
            const previousRevision = state.revisions.find((candidate) => candidate.revisionId === revision.parentRevisionId);
            const previousMember = previousRevision?.members.find((candidate) => candidate.personId === item.personId);
            const memberOrdinal = revision.members.findIndex((candidate) => candidate.personId === item.personId) + 1;
            const member = revision.members.find((candidate) => candidate.personId === item.personId);
            return exactKeys(item, ["fieldId", "personId", "memberOrdinal", "previousStatus", "status", "sourceLabel"], ["relationship"]) &&
              Number.isInteger(item.memberOrdinal) && item.memberOrdinal === memberOrdinal &&
              ["unknown", "included", "excluded"].includes(item.previousStatus) && ["included", "excluded"].includes(item.status) &&
              item.previousStatus !== item.status && item.sourceLabel === MEMBER_INCLUSION_SOURCE_LABEL &&
              (!Object.hasOwn(item, "relationship") || item.relationship === member?.relationship) &&
              previousMember?.planningInclusion === item.previousStatus && member?.planningInclusion === item.status &&
              revision.scopeStatus === previousRevision?.scopeStatus && canonicalJson(revision.facts) === canonicalJson(previousRevision?.facts);
          }
          const fact = revision.facts[item.fieldId];
          return exactKeys(item, ["fieldId", "factId", "certainty", "amountCents"], ["sourceLabel", "validFrom", "ownerId", "payerId"]) && LEGACY_BUDGET_FACT_FIELDS.has(item.fieldId) &&
            boundedString(item.factId, 120) && fact?.factId === item.factId &&
            item.certainty === fact?.certainty && item.amountCents === fact?.amountCents &&
            (!Object.hasOwn(item, "sourceLabel") || (FACT_SOURCE_LABELS.has(item.sourceLabel) && item.sourceLabel === fact?.sourceLabel)) &&
            (!Object.hasOwn(item, "validFrom") || item.validFrom === fact?.validFrom) &&
            (!Object.hasOwn(item, "ownerId") || (item.ownerId === fact?.ownerId && validPersonReference(item.ownerId, revision.members))) &&
            (!Object.hasOwn(item, "payerId") || (item.payerId === fact?.payerId && validPersonReference(item.payerId, revision.members)));
        })) {
      throw new Error("本機保存回條無法安全讀取。");
    }
    receiptIds.add(receipt.receiptId);
  }
  for (const evidence of state.analyses) {
    const revision = state.revisions.find((item) => item.revisionId === evidence?.revisionId);
    if (!validEvidence(evidence, false, state.plan.planId) || !revisionIds.has(evidence.revisionId) || !revision || !validEvidenceAttribution(evidence, revision)) {
      throw new Error("本機分析證據無法安全讀取。");
    }
  }
  for (const scenario of state.scenarios) {
    const required = ["scenarioId", "label", "baseRevisionId", "changes", "evidence", "createdAt", "status", "idempotencyKey", "payloadHash"];
    if (!exactKeys(scenario, required, ["adoptedRevisionId"]) || !boundedString(scenario.scenarioId, 120) || !boundedString(scenario.label, 80) ||
        (scenario.baseRevisionId !== null && !revisionIds.has(scenario.baseRevisionId)) || !validIso(scenario.createdAt) ||
        !["saved", "adopted"].includes(scenario.status) || !boundedString(scenario.idempotencyKey, 200) || !boundedString(scenario.payloadHash, 4096) ||
        !validEvidence(scenario.evidence, true, state.plan.planId) || !Array.isArray(scenario.changes) || scenario.changes.length < 1 || scenario.changes.length > 2 ||
        !scenario.changes.every((change) => exactKeys(change, ["fieldId", "amountCents", "effectiveMonth"], ["certainty"]) &&
          ["target_rent", "care_education"].includes(change.fieldId) && validCents(change.amountCents) &&
          (change.certainty === undefined || ["confirmed", "estimate"].includes(change.certainty)) && validMonth(change.effectiveMonth)) ||
        (scenario.status === "adopted" && !revisionIds.has(scenario.adoptedRevisionId))) throw new Error("本機方案資料無法安全讀取。");
  }
  const actualObservationIds = new Set();
  const actualSuccessorIds = new Set();
  for (let index = 0; index < state.actualObservations.length; index += 1) {
    const observation = state.actualObservations[index];
    const keys = ["type", "scopeId", "accountLabel", "amountCents", "currency", "asOfDate", "certainty", "observationKind", "supersedesObservationId", "source", "observationId", "idempotencyKey", "sourceLabel", "recordedAt", "status"];
    const dateIsValid = typeof observation.asOfDate === "string" && !Number.isNaN(Date.parse(observation.asOfDate + "T00:00:00Z")) &&
      new Date(observation.asOfDate + "T00:00:00Z").toISOString().slice(0, 10) === observation.asOfDate;
    const accountLabelIsValid = observation.accountLabel === null || (
      boundedString(observation.accountLabel, 80) && observation.accountLabel === observation.accountLabel.trim() && !/[\u0000-\u001f\u007f]/u.test(observation.accountLabel)
    );
    if (!exactKeys(observation, keys) || observation.type !== "cash-balance-observation" || !validCents(observation.amountCents) ||
        observation.currency !== "HKD" || observation.source !== "user_statement" ||
        !["single_cash_account", "cash_on_hand"].includes(observation.scopeId) || typeof observation.asOfDate !== "string" ||
        !accountLabelIsValid || (observation.scopeId === "cash_on_hand" && observation.accountLabel !== null) ||
        !dateIsValid ||
        !["confirmed", "estimate", "unknown"].includes(observation.certainty) || !["reported", "unchanged", "correction"].includes(observation.observationKind) || !boundedString(observation.observationId, 120) ||
        (observation.supersedesObservationId !== null && !boundedString(observation.supersedesObservationId, 120)) ||
        !boundedString(observation.idempotencyKey, 200) || !ACTUAL_OBSERVATION_SOURCE_LABELS.has(observation.sourceLabel) || !validIso(observation.recordedAt) || observation.status !== "saved") {
      throw new Error("本機實際觀察無法安全讀取。");
    }
    if (actualObservationIds.has(observation.observationId)) throw new Error("本機實際觀察識別資料重複。");
    actualObservationIds.add(observation.observationId);
    if (observation.observationKind === "reported" && observation.supersedesObservationId !== null) {
      throw new Error("本機實際觀察類型與來源鏈不符。");
    }
    if (observation.observationKind !== "reported" && observation.supersedesObservationId === null) {
      throw new Error("本機實際觀察缺少前一筆來源。");
    }
    if (observation.supersedesObservationId) {
      const parentIndex = state.actualObservations.findIndex((item) => item.observationId === observation.supersedesObservationId);
      const parent = parentIndex >= 0 && parentIndex < index ? state.actualObservations[parentIndex] : null;
      if (!parent || parent.scopeId !== observation.scopeId || parent.accountLabel !== observation.accountLabel || actualSuccessorIds.has(parent.observationId)) {
        throw new Error("本機實際觀察來源鏈無法安全讀取。");
      }
      actualSuccessorIds.add(parent.observationId);
      if (observation.observationKind === "unchanged" &&
          (observation.amountCents !== parent.amountCents || observation.certainty !== parent.certainty || observation.asOfDate <= parent.asOfDate)) {
        throw new Error("本機未變觀察必須沿用前一筆資料並使用較後日期。");
      }
    }
  }
  for (const receipt of state.restoreReceipts) {
    if (!exactKeys(receipt, ["restoreReceiptId", "idempotencyKey", "committedAt", "incomingRevisionId", "previousRevisionId"]) ||
        !boundedString(receipt.restoreReceiptId, 120) || !boundedString(receipt.idempotencyKey, 200) || !validIso(receipt.committedAt) ||
        (receipt.incomingRevisionId !== null && !revisionIds.has(receipt.incomingRevisionId)) ||
        (receipt.previousRevisionId !== null && !boundedString(receipt.previousRevisionId, 120))) throw new Error("本機復原回條無法安全讀取。");
  }
  assertPlanningRecords({ plan: state.plan, revisions: state.revisions, actualObservations: state.actualObservations, planning: state.planning });
}

function makeRevision(draft, { command, facts, members, scopeStatus = draft.plan.scopeStatus, householdCompleteness = draft.plan.householdCompleteness, goalDiscoveryState = draft.plan.goalDiscoveryState, calcPolicyId = CALC_POLICY_ID, createdAt = new Date().toISOString() }) {
  const committedAt = createdAt;
  const revisionNumber = draft.plan.revisionNumber + 1;
  const revisionId = "rev-" + String(revisionNumber).padStart(4, "0") + "-" + randomUUID().slice(0, 8);
  const currentRevision = draft.revisions.find((item) => item.revisionId === draft.plan.activeRevisionId);
  const revision = {
    revisionId,
    revisionNumber,
    parentRevisionId: draft.plan.activeRevisionId,
    command,
    calcPolicyId,
    scopeStatus,
    householdCompleteness,
    goalDiscoveryState,
    createdAt: committedAt,
    facts: clone(facts),
    members: clone(members ?? currentRevision?.members ?? []),
    financialFactIds: draft.planning.financialFacts.filter((fact) => fact.status === "saved").map((fact) => fact.factId).sort(),
    ...snapshotFinancialRecords(draft.planning)
  };
  draft.revisions.push(revision);
  draft.plan.activeRevisionId = revisionId;
  draft.plan.revisionNumber = revisionNumber;
  draft.plan.scopeStatus = scopeStatus;
  draft.plan.householdCompleteness = householdCompleteness;
  if (draft.plan.goalDiscoveryState !== goalDiscoveryState) draft.plan.goalDiscoveryStateUpdatedAt = committedAt;
  draft.plan.goalDiscoveryState = goalDiscoveryState;
  return revision;
}

function makeReceipt({ revision, idempotencyKey, payloadHash, changedFields, command }) {
  return {
    receiptId: "receipt-" + randomUUID(),
    idempotencyKey,
    payloadHash,
    status: "saved",
    command,
    revisionId: revision.revisionId,
    revisionNumber: revision.revisionNumber,
    committedAt: revision.createdAt,
    changedFields
  };
}

function makePlanningReceipt({ idempotencyKey, payloadHash, command, entityType, entityId, committedAt = new Date().toISOString() }) {
  return {
    receiptId: "planning-receipt-" + randomUUID(),
    idempotencyKey,
    payloadHash,
    command,
    entityType,
    entityId,
    committedAt
  };
}

export async function createLocalStore(directory, { beforeRename, planId = "plan-local-default" } = {}) {
  if (beforeRename !== undefined && typeof beforeRename !== "function") {
    throw new TypeError("beforeRename must be a function when provided.");
  }
  if (!validPlanId(planId)) throw new TypeError("planId 格式無效。");
  await mkdir(directory, { recursive: true });
  const filePath = path.join(directory, "northstar-v4.json");
  let state;
  let migrated = false;
  try {
    const text = await readFile(filePath, "utf8");
    const loaded = JSON.parse(text);
    const upgraded = migrateStore(loaded);
    if (upgraded) {
      state = upgraded;
      migrated = true;
    } else {
      state = loaded;
    }
    assertStoreShape(state);
    if (state.plan.planId !== planId) throw new Error("本機計劃識別碼與資料檔不相符，原有資料未被改動。");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    state = createEmptyStore(new Date().toISOString(), planId);
    migrated = true;
  }

  async function persist(nextState) {
    const temporaryPath = filePath + ".tmp-" + process.pid + "-" + randomUUID();
    const serialized = JSON.stringify(nextState, null, 2) + "\n";
    await writeFile(temporaryPath, serialized, { encoding: "utf8", mode: 0o600, flag: "wx" });
    try {
      await beforeRename?.({ temporaryPath, filePath });
      await rename(temporaryPath, filePath);
    } catch (error) {
      await unlink(temporaryPath).catch(() => undefined);
      throw error;
    }
  }

  if (migrated) await persist(state);

  let writeQueue = Promise.resolve();

  function activeFacts(currentState = state) {
    const revision = currentState.revisions.find((item) => item.revisionId === currentState.plan.activeRevisionId);
    return revision ? revision.facts : {};
  }

  function activeMembers(currentState = state) {
    const revision = currentState.revisions.find((item) => item.revisionId === currentState.plan.activeRevisionId);
    return revision ? revision.members : [];
  }

  function linkGoalRevisionToReview(draft, { goalId, goalRevisionId, conversationId }) {
    if (!conversationId) return null;
    const matchingReviews = draft.planning.reviewSessions.filter((review) =>
      review.status === "open" && review.conversationIds.includes(conversationId)
    );
    if (matchingReviews.length !== 1) return null;
    const review = matchingReviews[0];
    const key = goalId + ":" + goalRevisionId;
    if (!review.goalRevisionRefs.some((ref) => ref.goalId + ":" + ref.goalRevisionId === key)) {
      review.goalRevisionRefs.push({ goalId, goalRevisionId });
    }
    return review.reviewSessionId;
  }

  function linkProjectionRunToReview(draft, { projectionRunId, conversationId }) {
    if (!conversationId) return null;
    const matchingReviews = draft.planning.reviewSessions.filter((review) =>
      review.status === "open" && review.conversationIds.includes(conversationId)
    );
    if (matchingReviews.length !== 1) return null;
    const review = matchingReviews[0];
    if (!review.projectionRunIds.includes(projectionRunId)) review.projectionRunIds.push(projectionRunId);
    return review.reviewSessionId;
  }

  function mutate(change) {
    const operation = writeQueue.then(async () => {
      const draft = clone(state);
      const result = await change(draft);
      assertStoreShape(draft);
      await persist(draft);
      state = draft;
      return clone(result);
    });
    writeQueue = operation.catch(() => undefined);
    return operation;
  }

  return {
    filePath,
    async getSnapshot() {
      await writeQueue;
      return clone({
        schemaVersion: state.schemaVersion,
        plan: state.plan,
        facts: activeFacts(),
        members: activeMembers(),
        revisions: state.revisions.map(({ revisionId, revisionNumber, parentRevisionId, command, createdAt, scopeStatus, householdCompleteness, goalDiscoveryState, members }) => ({
          revisionId, revisionNumber, parentRevisionId, command, createdAt, scopeStatus, householdCompleteness, goalDiscoveryState, memberCount: members.length
        })),
        receipts: state.receipts,
        lastReceipt: state.receipts.at(-1) ?? null,
        lastAnalysis: state.analyses.at(-1) ?? null,
        analyses: state.analyses,
        scenarios: state.scenarios,
        actualObservations: state.actualObservations,
        planning: state.planning,
        restoreReceipts: state.restoreReceipts,
        receiptCount: state.receipts.length,
        analysisCount: state.analyses.length
      });
    },
    async getActiveRevision() {
      await writeQueue;
      return clone(state.revisions.find((item) => item.revisionId === state.plan.activeRevisionId) ?? null);
    },
    async getRevision(revisionId) {
      await writeQueue;
      return clone(state.revisions.find((item) => item.revisionId === revisionId) ?? null);
    },
    async commitBudget({ candidateId, payloadHash, expectedRevisionId, values, command = "confirm-budget-intake" }) {
      return mutate((draft) => {
        const previousReceipt = draft.receipts.find((receipt) => receipt.idempotencyKey === candidateId);
        if (previousReceipt) {
          if (previousReceipt.payloadHash !== payloadHash) {
            return { status: "idempotency_conflict", receipt: null, activeRevisionId: draft.plan.activeRevisionId };
          }
          return {
            status: "ok",
            receipt: previousReceipt,
            revision: draft.revisions.find((item) => item.revisionId === previousReceipt.revisionId),
            replayed: true
          };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) {
          return { status: "conflict", receipt: null, activeRevisionId: draft.plan.activeRevisionId };
        }

        const nextFacts = clone(activeFacts(draft));
        const members = activeMembers(draft);
        if (!Array.isArray(values) || values.some((value) =>
          !validPersonReference(value.ownerId ?? null, members) || !validPersonReference(value.payerId ?? null, members)
        )) return { status: "invalid", receipt: null };
        const changedFields = [];
        for (const value of values) {
          const fact = {
            factId: "fact-" + randomUUID(),
            fieldId: value.fieldId,
            amountCents: value.amountCents,
            currency: "HKD",
            unit: value.unit ?? "monthly",
            source: value.source ?? "user_statement",
            sourceRef: value.sourceRef ?? "intake:" + candidateId,
            sourceLabel: value.sourceLabel ?? "你在共享 Canvas 表格提供",
            certainty: value.certainty,
            temporalBasis: value.effectiveMonth ? "user-selected-effective-month" : "effective-month-unspecified",
            validFrom: value.effectiveMonth ?? null,
            validTo: value.validTo ?? null,
            ownerId: value.ownerId ?? null,
            payerId: value.payerId ?? null,
            status: "saved",
            createdAt: new Date().toISOString()
          };
          nextFacts[value.fieldId] = fact;
          changedFields.push({
            fieldId: value.fieldId,
            factId: fact.factId,
            certainty: fact.certainty,
            amountCents: fact.amountCents,
            sourceLabel: fact.sourceLabel,
            validFrom: fact.validFrom,
            ownerId: fact.ownerId,
            payerId: fact.payerId
          });
        }
        const revision = makeRevision(draft, { command, facts: nextFacts });
        const receipt = makeReceipt({ revision, idempotencyKey: candidateId, payloadHash, changedFields, command });
        draft.receipts.push(receipt);
        return { status: "ok", receipt, revision, replayed: false };
      });
    },
    async undoConversationFactAutoSave({ receiptId, expectedRevisionId }) {
      return mutate((draft) => {
        const priorUndo = draft.receipts.find((receipt) => receipt.idempotencyKey === "undo:" + receiptId);
        if (priorUndo) {
          return { status: "ok", receipt: priorUndo, replayed: true };
        }
        const savedReceipt = draft.receipts.find((receipt) => receipt.receiptId === receiptId && receipt.command === "conversation-fact-auto-save");
        if (!savedReceipt || expectedRevisionId !== savedReceipt.revisionId || draft.plan.activeRevisionId !== expectedRevisionId) {
          return { status: "conflict", receipt: null, activeRevisionId: draft.plan.activeRevisionId };
        }
        const savedRevision = draft.revisions.find((revision) => revision.revisionId === savedReceipt.revisionId);
        const previousRevision = savedRevision?.parentRevisionId
          ? draft.revisions.find((revision) => revision.revisionId === savedRevision.parentRevisionId)
          : { facts: {}, members: [] };
        if (!savedRevision || !previousRevision || savedReceipt.changedFields.some((item) => !Object.hasOwn(savedRevision.facts, item.fieldId) || Object.hasOwn(previousRevision.facts, item.fieldId))) {
          return { status: "invalid", receipt: null };
        }
        const revision = makeRevision(draft, { command: "undo-conversation-fact-auto-save", facts: clone(previousRevision.facts) });
        const changedFields = savedReceipt.changedFields.map((item) => ({
          fieldId: item.fieldId,
          status: "removed",
          sourceLabel: "你已撤回剛才的記錄"
        }));
        const payloadHash = JSON.stringify({ receiptId, changedFields });
        const receipt = makeReceipt({
          revision,
          idempotencyKey: "undo:" + receiptId,
          payloadHash,
          changedFields,
          command: "undo-conversation-fact-auto-save"
        });
        draft.receipts.push(receipt);
        return { status: "ok", receipt, revision, replayed: false };
      });
    },
    async addHouseholdMember({ member, idempotencyKey, payloadHash, expectedRevisionId }) {
      return mutate((draft) => {
        const previousReceipt = draft.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (previousReceipt) {
          if (previousReceipt.payloadHash !== payloadHash) return { status: "idempotency_conflict", receipt: null };
          return {
            status: "ok",
            receipt: previousReceipt,
            revision: draft.revisions.find((item) => item.revisionId === previousReceipt.revisionId),
            replayed: true
          };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) {
          return { status: "conflict", receipt: null, activeRevisionId: draft.plan.activeRevisionId };
        }
        const members = activeMembers(draft);
        if (!validMembers([...members, member]) || members.some((item) => item.personId === member.personId)) {
          return { status: "invalid", receipt: null };
        }
        const priorHouseholdCompleteness = draft.plan.householdCompleteness;
        const nextMembers = [...clone(members), clone(member)].sort((left, right) => left.personId.localeCompare(right.personId));
        const revision = makeRevision(draft, {
          command: "add-household-member",
          facts: activeFacts(draft),
          members: nextMembers,
          householdCompleteness: "unknown"
        });
        const changedFields = [{
          fieldId: "household_member",
          personId: member.personId,
          relationship: member.relationship,
          ageObservation: member.ageObservation,
          sourceLabel: member.sourceLabel
        }];
        if (priorHouseholdCompleteness !== "unknown") {
          changedFields.push({
            fieldId: "household_completeness",
            certainty: "unknown",
            status: "unknown",
            sourceLabel: "家庭關係清單有變更，原確認已清除"
          });
        }
        const receipt = makeReceipt({
          revision,
          idempotencyKey,
          payloadHash,
          command: "add-household-member",
          changedFields
        });
        draft.receipts.push(receipt);
        return { status: "ok", receipt, revision, replayed: false };
      });
    },
    async removeHouseholdMember({ personId, idempotencyKey, payloadHash, expectedRevisionId }) {
      return mutate((draft) => {
        const previousReceipt = draft.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (previousReceipt) {
          if (previousReceipt.payloadHash !== payloadHash) return { status: "idempotency_conflict", receipt: null };
          return {
            status: "ok",
            receipt: previousReceipt,
            revision: draft.revisions.find((item) => item.revisionId === previousReceipt.revisionId),
            replayed: true
          };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) {
          return { status: "conflict", receipt: null, activeRevisionId: draft.plan.activeRevisionId };
        }
        const members = activeMembers(draft);
        const memberOrdinal = members.findIndex((item) => item.personId === personId) + 1;
        const member = memberOrdinal > 0 ? members[memberOrdinal - 1] : null;
        if (!member) return { status: "invalid", receipt: null };
        const currentGoalReferences = draft.planning.goals.some((goal) =>
          draft.planning.goalRevisions.find((revision) => revision.goalRevisionId === goal.currentRevisionId)?.relatedPersonIds.includes(personId));
        const supersededObservationIds = new Set(draft.planning.balanceObservations
          .map((observation) => observation.supersedesObservationId).filter(Boolean));
        const currentObservationReferences = draft.planning.balanceObservations.some((observation) =>
          !supersededObservationIds.has(observation.observationId) && (observation.ownerId === personId || observation.payerId === personId));
        const currentGenericFactReferences = draft.planning.financialFacts.some((fact) => fact.status === "saved" &&
          (fact.subjectId === personId || fact.ownerId === personId || fact.payerId === personId));
        const referenced = Object.values(activeFacts(draft)).some((fact) => fact.ownerId === personId || fact.payerId === personId) ||
          currentGenericFactReferences ||
          currentGoalReferences || currentObservationReferences;
        if (referenced) return { status: currentGenericFactReferences ? "financial_fact_reference" : "attribution_reference", receipt: null };
        const priorHouseholdCompleteness = draft.plan.householdCompleteness;
        const nextMembers = members.filter((item) => item.personId !== personId).map(clone);
        const revision = makeRevision(draft, {
          command: "remove-household-member",
          facts: activeFacts(draft),
          members: nextMembers,
          householdCompleteness: "unknown"
        });
        const changedFields = [{
          fieldId: "household_member_removed",
          personId: member.personId,
          memberOrdinal,
          relationship: member.relationship,
          ageObservation: clone(member.ageObservation),
          sourceLabel: MEMBER_REMOVAL_SOURCE_LABEL
        }];
        if (priorHouseholdCompleteness !== "unknown") {
          changedFields.push({
            fieldId: "household_completeness",
            certainty: "unknown",
            status: "unknown",
            sourceLabel: "家庭關係清單有變更，原確認已清除"
          });
        }
        const receipt = makeReceipt({
          revision,
          idempotencyKey,
          payloadHash,
          command: "remove-household-member",
          changedFields
        });
        draft.receipts.push(receipt);
        return { status: "ok", receipt, revision, removedMember: clone(member), replayed: false };
      });
    },
    async setHouseholdMemberInclusion({ personId, planningInclusion, idempotencyKey, payloadHash, expectedRevisionId }) {
      return mutate((draft) => {
        const previousReceipt = draft.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (previousReceipt) {
          if (previousReceipt.payloadHash !== payloadHash) return { status: "idempotency_conflict", receipt: null };
          const previousRevision = draft.revisions.find((item) => item.revisionId === previousReceipt.revisionId);
          return {
            status: "ok",
            receipt: previousReceipt,
            revision: previousRevision,
            member: previousRevision?.members.find((item) => item.personId === personId) ?? null,
            replayed: true
          };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) {
          return { status: "conflict", receipt: null, activeRevisionId: draft.plan.activeRevisionId };
        }
        if (!["included", "excluded"].includes(planningInclusion)) return { status: "invalid", receipt: null };
        const members = activeMembers(draft);
        const memberIndex = members.findIndex((item) => item.personId === personId);
        if (memberIndex < 0) return { status: "invalid", receipt: null };
        const previousMember = members[memberIndex];
        if (previousMember.planningInclusion === planningInclusion) return { status: "unchanged", receipt: null };
        const nextMembers = members.map((item) => clone(item));
        nextMembers[memberIndex].planningInclusion = planningInclusion;
        const revision = makeRevision(draft, {
          command: "set-household-member-inclusion",
          facts: activeFacts(draft),
          members: nextMembers
        });
        const receipt = makeReceipt({
          revision,
          idempotencyKey,
          payloadHash,
          command: "set-household-member-inclusion",
          changedFields: [{
            fieldId: "household_member_inclusion",
            personId,
            memberOrdinal: memberIndex + 1,
            relationship: previousMember.relationship,
            previousStatus: previousMember.planningInclusion,
            status: planningInclusion,
            sourceLabel: MEMBER_INCLUSION_SOURCE_LABEL
          }]
        });
        draft.receipts.push(receipt);
        return { status: "ok", receipt, revision, member: clone(nextMembers[memberIndex]), replayed: false };
      });
    },
    async confirmScope({ idempotencyKey, payloadHash, expectedRevisionId, scopeStatus, confirmationLabel }) {
      return mutate((draft) => {
        const previousReceipt = draft.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (previousReceipt) {
          if (previousReceipt.payloadHash !== payloadHash) return { status: "idempotency_conflict" };
          return { status: "ok", receipt: previousReceipt, replayed: true };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) {
          return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        }
        if (!["partial", "confirmed"].includes(scopeStatus)) return { status: "invalid" };
        if (draft.plan.scopeStatus === scopeStatus) {
          const unchangedReceipt = [...draft.receipts].reverse().find((receipt) =>
            receipt.changedFields?.some((field) => field.fieldId === "planning_scope" && field.status === scopeStatus)
          );
          if (unchangedReceipt) return { status: "ok", receipt: unchangedReceipt, replayed: true };
        }
        const revision = makeRevision(draft, { command: "confirm-planning-scope", facts: activeFacts(draft), scopeStatus });
        const receipt = makeReceipt({
          revision, idempotencyKey, payloadHash,
          command: "confirm-planning-scope",
          changedFields: [{ fieldId: "planning_scope", certainty: "confirmed", status: scopeStatus, sourceLabel: confirmationLabel }]
        });
        draft.receipts.push(receipt);
        return { status: "ok", receipt, replayed: false };
      });
    },
    async confirmHouseholdCompleteness({ idempotencyKey, payloadHash, expectedRevisionId, householdCompleteness }) {
      return mutate((draft) => {
        const previousReceipt = draft.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (previousReceipt) {
          if (previousReceipt.payloadHash !== payloadHash) return { status: "idempotency_conflict" };
          return { status: "ok", receipt: previousReceipt, replayed: true };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) {
          return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        }
        if (!["partial", "confirmed"].includes(householdCompleteness)) return { status: "invalid" };
        if (draft.plan.householdCompleteness === householdCompleteness) {
          const unchangedReceipt = [...draft.receipts].reverse().find((receipt) =>
            receipt.changedFields?.some((field) => field.fieldId === "household_completeness" && field.status === householdCompleteness)
          );
          if (unchangedReceipt) return { status: "ok", receipt: unchangedReceipt, replayed: true };
        }
        const revision = makeRevision(draft, {
          command: "confirm-household-completeness",
          facts: activeFacts(draft),
          householdCompleteness
        });
        const receipt = makeReceipt({
          revision,
          idempotencyKey,
          payloadHash,
          command: "confirm-household-completeness",
          changedFields: [{
            fieldId: "household_completeness",
            certainty: "confirmed",
            status: householdCompleteness,
            sourceLabel: "你在 Canvas 確認家庭成員清單狀態"
          }]
        });
        draft.receipts.push(receipt);
        return { status: "ok", receipt, revision, replayed: false };
      });
    },
    async saveAnalysis({ evidence, idempotencyKey }) {
      return mutate((draft) => {
        const existing = draft.analyses.find((item) => item.idempotencyKey === idempotencyKey);
        if (existing) return existing;
        const record = { ...evidence, idempotencyKey };
        draft.analyses.push(record);
        return record;
      });
    },
    async saveScenario({ scenario, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const existing = draft.scenarios.find((item) => item.idempotencyKey === idempotencyKey);
        if (existing) {
          if (existing.payloadHash !== payloadHash) return { status: "idempotency_conflict" };
          return { status: "ok", scenario: existing, replayed: true };
        }
        if (scenario.baseRevisionId !== draft.plan.activeRevisionId) {
          return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        }
        const saved = { ...scenario, idempotencyKey, payloadHash, status: "saved" };
        draft.scenarios.push(saved);
        return { status: "ok", scenario: saved, replayed: false };
      });
    },
    async adoptScenario({ scenarioId, expectedRevisionId, idempotencyKey }) {
      return mutate((draft) => {
        const previousReceipt = draft.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (previousReceipt) return { status: "ok", receipt: previousReceipt, replayed: true };
        if (draft.plan.activeRevisionId !== expectedRevisionId) {
          return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        }
        const scenario = draft.scenarios.find((item) => item.scenarioId === scenarioId);
        if (!scenario || scenario.status !== "saved" || scenario.baseRevisionId !== expectedRevisionId) {
          return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        }
        const nextFacts = clone(activeFacts(draft));
        const changedFields = [];
        for (const change of scenario.changes) {
          const previousFact = nextFacts[change.fieldId];
          const fact = {
            factId: "fact-" + randomUUID(),
            fieldId: change.fieldId,
            amountCents: change.amountCents,
            currency: "HKD",
            unit: "monthly",
            source: "user_statement",
            sourceRef: "scenario:" + scenarioId,
            sourceLabel: "你確認採用的方案",
            certainty: change.certainty ?? "estimate",
            temporalBasis: change.effectiveMonth ? "user-selected-effective-month" : "effective-month-unspecified",
            validFrom: change.effectiveMonth ?? null,
            validTo: null,
            ownerId: previousFact?.ownerId ?? null,
            payerId: previousFact?.payerId ?? null,
            status: "saved",
            createdAt: new Date().toISOString()
          };
          nextFacts[change.fieldId] = fact;
          changedFields.push({ fieldId: change.fieldId, factId: fact.factId, certainty: fact.certainty, amountCents: fact.amountCents });
        }
        const revision = makeRevision(draft, { command: "adopt-scenario", facts: nextFacts });
        const receipt = makeReceipt({
          revision,
          idempotencyKey,
          payloadHash: digest({ scenarioId, expectedRevisionId }),
          changedFields,
          command: "adopt-scenario"
        });
        scenario.status = "adopted";
        scenario.adoptedRevisionId = revision.revisionId;
        draft.receipts.push(receipt);
        return { status: "ok", receipt, revision, replayed: false };
      });
    },
    async recordActualObservation({ observation, sourceLabel = "你在本機實際觀察表格提供", idempotencyKey }) {
      return mutate((draft) => {
        if (!ACTUAL_OBSERVATION_SOURCE_LABELS.has(sourceLabel)) return { status: "invalid" };
        const existing = draft.actualObservations.find((item) => item.idempotencyKey === idempotencyKey);
        if (existing) return { status: "ok", observation: existing, replayed: true };
        const observationKind = observation.observationKind ?? (observation.supersedesObservationId ? "correction" : "reported");
        if (observation.scopeId === "cash_on_hand" && observation.accountLabel !== null) return { status: "invalid" };
        if (observation.scopeId === "single_cash_account" && observation.accountLabel === null && !observation.supersedesObservationId) return { status: "invalid" };
        if (observationKind === "reported" && observation.supersedesObservationId !== null) return { status: "invalid" };
        if (observationKind !== "reported" && !observation.supersedesObservationId) return { status: "invalid" };
        if (observation.supersedesObservationId) {
          const superseded = draft.actualObservations.find((item) => item.observationId === observation.supersedesObservationId);
          if (!superseded || superseded.scopeId !== observation.scopeId || superseded.accountLabel !== observation.accountLabel) return { status: "invalid" };
          if (draft.actualObservations.some((item) => item.supersedesObservationId === observation.supersedesObservationId)) {
            return { status: "conflict" };
          }
          if (observationKind === "unchanged" &&
              (observation.amountCents !== superseded.amountCents || observation.certainty !== superseded.certainty || observation.asOfDate <= superseded.asOfDate)) {
            return { status: "invalid" };
          }
        } else if (observationKind !== "reported") {
          return { status: "invalid" };
        }
        const saved = {
          ...observation,
          observationKind,
          observationId: "actual-" + randomUUID(),
          idempotencyKey,
          sourceLabel,
          recordedAt: new Date().toISOString(),
          status: "saved"
        };
        draft.actualObservations.push(saved);
        return { status: "ok", observation: saved, replayed: false };
      });
    },
    async getPlanningSnapshot() {
      await writeQueue;
      return clone({
        goalDiscoveryState: state.plan.goalDiscoveryState,
        goalDiscoveryStateUpdatedAt: state.plan.goalDiscoveryStateUpdatedAt,
        goals: state.planning.goals.map((goal) => ({
          ...goal,
          currentRevision: state.planning.goalRevisions.find((item) => item.goalRevisionId === goal.currentRevisionId) ?? null
        })),
        goalRevisions: state.planning.goalRevisions,
        reviewSessions: state.planning.reviewSessions,
        financialFacts: state.planning.financialFacts,
        monthlyCashflowRecords: state.planning.monthlyCashflowRecords,
        financialItems: state.planning.financialItems,
        financialItemRevisions: state.planning.financialItemRevisions,
        balanceObservations: state.planning.balanceObservations,
        projectionRuns: state.planning.projectionRuns,
        receipts: state.planning.receipts
      });
    },
    async capturePendingMonthlyCashflowBatch({ captures, planId, conversationId, sourceMessageId = null, batchId, payloadHash }) {
      return mutate((draft) => {
        if (!Array.isArray(captures) || captures.length < 1 || captures.length > 25 ||
            !boundedString(planId, 160) || planId !== draft.plan.planId || !boundedString(conversationId, 160) ||
            !(sourceMessageId === null || boundedString(sourceMessageId, 160)) ||
            !boundedString(batchId, 120) || !boundedString(payloadHash, 4096)) return { status: "invalid", captures: [] };
        const validCapture = (input) => isRecord(input) && exactKeys(input, ["label", "amountMinor", "currency", "sourceExcerpt"]) &&
          boundedString(input.label, 120) && input.label.trim() === input.label &&
          typeof input.amountMinor === "string" && /^(0|[1-9][0-9]*)$/u.test(input.amountMinor) &&
          (input.currency === null || typeof input.currency === "string" && /^[A-Z]{3}$/u.test(input.currency)) &&
          boundedString(input.sourceExcerpt, 320);
        if (!captures.every(validCapture)) return { status: "invalid", captures: [] };
        const captureIds = captures.map((_capture, index) => "monthly-cashflow-capture-" + digest(batchId + "\u0000" + String(index)).slice(0, 40));
        const existing = captureIds.map((captureId) => draft.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === captureId) ?? null);
        if (existing.some(Boolean)) {
          if (existing.length === captures.length && existing.every((item, index) => item &&
              item.label === captures[index].label && item.amountMinor === captures[index].amountMinor &&
              item.currency === captures[index].currency && item.sourceExcerpt === captures[index].sourceExcerpt &&
              item.conversationId === conversationId && item.sourceMessageId === sourceMessageId)) {
            return { status: "ok", captures: existing, replayed: true };
          }
          return { status: "idempotency_conflict", captures: [] };
        }
        const now = new Date().toISOString();
        const saved = captures.map((capture, index) => ({
          captureId: captureIds[index], planId, conversationId, ...clone(capture), cadence: "monthly", sourceMessageId, version: 1,
          sourceType: "conversation", status: "pending", resolvedRecordIds: [], createdAt: now, updatedAt: now
        }));
        draft.planning.pendingMonthlyCashflowCaptures.push(...saved);
        return { status: "ok", captures: saved, replayed: false };
      });
    },
    async updatePendingMonthlyCashflowCapture({ captureId, expectedVersion, label, amountMinor, currency }) {
      return mutate((draft) => {
        const capture = draft.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === captureId && item.status === "pending");
        if (!capture) return { status: "not_found" };
        if (!Number.isInteger(expectedVersion) || capture.version !== expectedVersion) return { status: "conflict", currentVersion: capture.version };
        if (!boundedString(label, 120) || label.trim() !== label || typeof amountMinor !== "string" ||
            !/^(0|[1-9][0-9]*)$/u.test(amountMinor) || !(currency === null || typeof currency === "string" && /^[A-Z]{3}$/u.test(currency))) {
          return { status: "invalid" };
        }
        capture.label = label;
        capture.amountMinor = amountMinor;
        capture.currency = currency;
        capture.sourceType = "canvas_edit";
        capture.version += 1;
        capture.updatedAt = new Date().toISOString();
        for (const scope of draft.planning.pendingMonthlyCashflowClarificationScopes) {
          const ref = scope.captureRefs.find((item) => item.captureId === captureId && ["open", "needs_currency"].includes(item.status));
          if (!ref) continue;
          ref.status = "stale";
          scope.status = "stale";
          scope.questionPromptMessageId = null;
          scope.updatedAt = capture.updatedAt;
        }
        return { status: "ok", capture };
      });
    },
    async removePendingMonthlyCashflowCapture({ captureId, expectedVersion }) {
      return mutate((draft) => {
        const capture = draft.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === captureId && item.status === "pending");
        if (!capture) return { status: "not_found" };
        if (!Number.isInteger(expectedVersion) || capture.version !== expectedVersion) return { status: "conflict", currentVersion: capture.version };
        capture.status = "removed";
        capture.version += 1;
        capture.updatedAt = new Date().toISOString();
        for (const scope of draft.planning.pendingMonthlyCashflowClarificationScopes) {
          const ref = scope.captureRefs.find((item) => item.captureId === captureId && ["open", "needs_currency"].includes(item.status));
          if (!ref) continue;
          ref.status = "stale";
          scope.status = "stale";
          scope.questionPromptMessageId = null;
          scope.updatedAt = capture.updatedAt;
        }
        return { status: "ok", capture };
      });
    },
    async openPendingMonthlyCashflowClarificationScope({ scopeId, planId, conversationId, openingMessageId, captureRefs }) {
      return mutate((draft) => {
        if (!boundedString(scopeId, 160) || !boundedString(planId, 160) || planId !== draft.plan.planId ||
            !boundedString(conversationId, 160) || !boundedString(openingMessageId, 160) ||
            !Array.isArray(captureRefs) || captureRefs.length < 1 || captureRefs.length > 25 ||
            !captureRefs.every((ref) => isRecord(ref) && exactKeys(ref, ["captureId", "expectedVersion", "priorScopeId"]) &&
              boundedString(ref.captureId, 160) && Number.isInteger(ref.expectedVersion) && ref.expectedVersion > 0 &&
              (ref.priorScopeId === null || boundedString(ref.priorScopeId, 160))) ||
            new Set(captureRefs.map((ref) => ref.captureId)).size !== captureRefs.length) return { status: "invalid", scope: null };
        const existingScope = draft.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === scopeId);
        if (existingScope) {
          const sameRequest = existingScope.openingMessageId === openingMessageId && existingScope.conversationId === conversationId &&
            existingScope.captureRefs.length === captureRefs.length && existingScope.captureRefs.every((item, index) =>
              item.captureId === captureRefs[index].captureId && item.expectedVersion === captureRefs[index].expectedVersion);
          return sameRequest ? { status: "ok", scope: existingScope, replayed: true } : { status: "idempotency_conflict", scope: null };
        }
        const refs = [];
          const questionMessageIds = new Set();
        for (const requested of captureRefs) {
          const capture = draft.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === requested.captureId);
          if (!capture || capture.planId !== planId || capture.conversationId !== conversationId || capture.version !== requested.expectedVersion ||
              !["pending", "resolved"].includes(capture.status)) return { status: "conflict", scope: null };
          const activeScope = draft.planning.pendingMonthlyCashflowClarificationScopes.find((scope) =>
            scope.conversationId === conversationId && ["awaiting_question", "open", "partially_resolved"].includes(scope.status) &&
            scope.captureRefs.some((ref) => ref.captureId === capture.captureId && ["open", "needs_currency"].includes(ref.status)));
          if (activeScope) return { status: "conflict", scope: null, reason: "active_scope_exists" };
          let priorRecordId = null;
          if (capture.status === "resolved") {
            const priorScope = draft.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId === requested.priorScopeId && scope.status === "resolved" &&
              scope.conversationId === conversationId && scope.captureRefs.some((ref) => ref.captureId === capture.captureId && ref.status === "saved"));
            if (!priorScope) return { status: "conflict", scope: null, reason: "prior_scope_missing" };
            priorRecordId = capture.resolvedRecordIds.at(-1) ?? null;
            const priorRecord = draft.planning.monthlyCashflowRecords.find((item) => item.recordId === priorRecordId && item.status === "saved");
            const priorRef = priorScope.captureRefs.find((item) => item.captureId === capture.captureId && item.status === "saved");
            if (!priorRecord || priorRef?.recordId !== priorRecordId) return { status: "conflict", scope: null, reason: "prior_record_changed" };
            // A correction scope must receive a new, explicitly prepared assistant question.
          } else if (requested.priorScopeId !== null) {
            return { status: "invalid", scope: null };
          }
          refs.push({ captureId: capture.captureId, expectedVersion: capture.version, status: "open", purpose: null,
            priorRecordId, recordId: null, receiptId: null, answerMessageId: null });
        }
        const now = new Date().toISOString();
        const scope = {
          scopeId, planId, conversationId, fieldId: "monthly_cashflow_record.recordKind", openingMessageId,
          questionMessageIds: [...questionMessageIds], questionPromptMessageId: null,
          receiptId: null,
          status: "open",
          captureRefs: refs, createdAt: now, updatedAt: now
        };
        draft.planning.pendingMonthlyCashflowClarificationScopes.push(scope);
        return { status: "ok", scope, replayed: false };
      });
    },
    async attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId, conversationId, questionMessageId, scopeIds }) {
      return mutate((draft) => {
        if (!boundedString(openingMessageId, 160) || !boundedString(conversationId, 160) || !boundedString(questionMessageId, 160) ||
            !Array.isArray(scopeIds) || scopeIds.length < 1 || scopeIds.length > 25 || scopeIds.some((scopeId) => !boundedString(scopeId, 160)) ||
            new Set(scopeIds).size !== scopeIds.length) return { status: "invalid", scopeIds: [] };
        const scopes = scopeIds.map((scopeId) => draft.planning.pendingMonthlyCashflowClarificationScopes.find((scope) =>
          scope.scopeId === scopeId && scope.conversationId === conversationId) ?? null);
        if (scopes.some((scope) => !scope || scope.status !== "awaiting_question" || scope.questionPromptMessageId !== openingMessageId ||
            !scope.captureRefs.some((ref) => ["open", "needs_currency"].includes(ref.status)))) return { status: "conflict", scopeIds: [] };
        const now = new Date().toISOString();
        for (const scope of scopes) {
          scope.questionMessageIds = [...new Set([...scope.questionMessageIds, questionMessageId])];
          scope.questionPromptMessageId = null;
          scope.status = "open";
          scope.updatedAt = now;
        }
        return { status: "ok", scopeIds: scopes.map((scope) => scope.scopeId) };
      });
    },
    async preparePendingMonthlyCashflowClarificationQuestion({ scopeId, conversationId, messageId }) {
      return mutate((draft) => {
        if (!boundedString(scopeId, 160) || !boundedString(conversationId, 160) || !boundedString(messageId, 160)) return { status: "invalid" };
        const scope = draft.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === scopeId && item.conversationId === conversationId);
        if (!scope || !["open", "partially_resolved"].includes(scope.status) || !scope.captureRefs.some((ref) => ["open", "needs_currency"].includes(ref.status))) {
          return { status: "conflict" };
        }
        scope.status = "awaiting_question";
        scope.questionPromptMessageId = messageId;
        scope.updatedAt = new Date().toISOString();
        return { status: "ok", scope };
      });
    },
    async resolvePendingMonthlyCashflowPurposeScope({ scopeId, conversationId, answerMessageId, expectedRevisionId, sourceRef, batchId, payloadHash, items }) {
      return mutate((draft) => {
        if (!boundedString(scopeId, 160) || !boundedString(conversationId, 160) || !boundedString(answerMessageId, 160) ||
            !boundedString(sourceRef, 180) || !boundedString(batchId, 120) || !boundedString(payloadHash, 4096) ||
            !Array.isArray(items) || items.length < 1 || items.length > 25) return { status: "invalid" };
        const scope = draft.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === scopeId && item.conversationId === conversationId);
        if (!scope) return { status: "conflict" };
        const scopeIdempotencyKey = `monthly-cashflow-purpose-scope:${scopeId}:${answerMessageId}`;
        const existingScopeReceipt = draft.planning.receipts.find((item) => item.idempotencyKey === scopeIdempotencyKey);
        if (existingScopeReceipt) {
          if (existingScopeReceipt.payloadHash !== payloadHash) return { status: "idempotency_conflict" };
          return { status: "ok", scope, records: scope.captureRefs.filter((ref) => ref.status === "saved").map((ref) => ({
            record: draft.planning.monthlyCashflowRecords.find((record) => record.recordId === ref.recordId),
            receipt: draft.planning.receipts.find((receipt) => receipt.receiptId === ref.receiptId)
          })), scopeReceipt: existingScopeReceipt, planRevisionId: draft.plan.activeRevisionId, replayed: true };
        }
        if (!["open", "partially_resolved", "awaiting_question"].includes(scope.status) || scope.questionMessageIds.length === 0) return { status: "conflict" };
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        if (new Set(items.map((item) => item?.captureId)).size !== items.length) return { status: "invalid" };
        const now = new Date().toISOString();
        const prepared = [];
        const rejected = [];
        const proposedRecords = [];
        for (const item of items) {
          if (!isRecord(item) || !exactKeys(item, ["captureId", "purpose", "categoryId", "currency", "month", "allowCurrencyChange"]) ||
              !boundedString(item.captureId, 160) || !(item.purpose === null || ["budget", "actual"].includes(item.purpose)) ||
              !(item.categoryId === null || isMonthlyCashflowCategory("expense", item.categoryId)) ||
              !(item.currency === null || typeof item.currency === "string" && /^[A-Z]{3}$/u.test(item.currency)) ||
              !(item.month === null || typeof item.month === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/u.test(item.month)) || typeof item.allowCurrencyChange !== "boolean") return { status: "invalid" };
          const ref = scope.captureRefs.find((candidate) => candidate.captureId === item.captureId && ["open", "needs_currency"].includes(candidate.status));
          const capture = draft.planning.pendingMonthlyCashflowCaptures.find((candidate) => candidate.captureId === item.captureId);
          if (!ref || !capture || capture.conversationId !== conversationId || capture.version !== ref.expectedVersion || !["pending", "resolved"].includes(capture.status)) {
            rejected.push({ captureId: item.captureId, status: "rejected", reason: "stale_or_out_of_scope" });
            continue;
          }
          if (item.currency !== null && capture.currency !== item.currency && capture.currency !== null && !item.allowCurrencyChange) {
            rejected.push({ captureId: item.captureId, status: "rejected", reason: "currency_change_not_supported_by_source" });
            continue;
          }
          const nextCurrency = item.currency ?? capture.currency;
          if (item.purpose === null) {
            if (!nextCurrency || capture.status !== "pending") {
              rejected.push({ captureId: item.captureId, status: "rejected", reason: "purpose_or_currency_missing" });
              continue;
            }
            prepared.push({ item, ref, capture, nextCurrency, action: "currency_only" });
            continue;
          }
          if (!nextCurrency) {
            prepared.push({ item, ref, capture, nextCurrency: null, action: "needs_currency" });
            continue;
          }
          if (!item.categoryId || !item.month) {
            rejected.push({ captureId: item.captureId, status: "rejected", reason: "category_or_month_missing" });
            continue;
          }
          if (item.month > new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit" }).format(new Date())) {
            rejected.push({ captureId: item.captureId, status: "rejected", reason: "future_actual_month" });
            continue;
          }
          let priorRecord = null;
          if (capture.status === "resolved") {
            priorRecord = draft.planning.monthlyCashflowRecords.find((record) => record.recordId === ref.priorRecordId && record.status === "saved") ?? null;
            if (!priorRecord || !capture.resolvedRecordIds.includes(priorRecord.recordId)) {
              rejected.push({ captureId: item.captureId, status: "rejected", reason: "prior_record_changed" });
              continue;
            }
            if (priorRecord.recordKind === item.purpose && priorRecord.currency === nextCurrency) {
              const priorReceipt = draft.planning.receipts.find((receipt) => receipt.entityType === "monthly_cashflow_record" && receipt.entityId === priorRecord.recordId);
              if (!priorReceipt) return { status: "invalid" };
              prepared.push({ item, ref, capture, nextCurrency, action: "unchanged", priorRecord, priorReceipt });
              continue;
            }
          }
          const categoryId = priorRecord?.categoryId ?? item.categoryId;
          const customLabel = priorRecord?.customLabel ?? capture.label;
          const month = priorRecord?.recordKind === item.purpose ? priorRecord.month : item.month;
          const active = draft.planning.monthlyCashflowRecords.find((record) => record.status === "saved" && record.recordKind === item.purpose &&
            record.recordId !== priorRecord?.recordId && record.flowType === "expense" && record.categoryId === categoryId &&
            (record.customLabel ?? null) === customLabel && record.month === month) ?? null;
          if (active) {
            if (!priorRecord && active.amountMinor === capture.amountMinor && active.currency === nextCurrency) {
              const priorReceipt = draft.planning.receipts.find((receipt) => receipt.entityType === "monthly_cashflow_record" && receipt.entityId === active.recordId);
              if (!priorReceipt) return { status: "invalid" };
              prepared.push({ item, ref, capture, nextCurrency, action: "link_existing", priorRecord: active, priorReceipt });
              continue;
            }
            rejected.push({ captureId: item.captureId, status: "rejected", reason: "active_record_conflict" });
            continue;
          }
          const record = {
            recordId: "monthly-cashflow-" + randomUUID(), planId: draft.plan.planId, recordKind: item.purpose,
            flowType: "expense", categoryId, customLabel, month, amountMinor: capture.amountMinor, currency: nextCurrency,
            certainty: item.purpose === "budget" ? "estimate" : "confirmed", source: "user_statement", sourceRef,
            sourceLabel: item.purpose === "budget" ? "你在對話中提供的月度預算" : "你在對話中提供的每月實際開支",
            status: "saved", supersedesRecordId: priorRecord?.recordId ?? null, recordedAt: now, reviewedAt: now
          };
          proposedRecords.push({ record, ref, capture, item });
          prepared.push({ item, ref, capture, nextCurrency, action: "save", record });
        }
        if (prepared.length === 0) return { status: "rejected", rejected, scope, records: [], planRevisionId: draft.plan.activeRevisionId };
        const previousRevision = draft.revisions.find((revision) => revision.revisionId === draft.plan.activeRevisionId);
        const committedAt = new Date(Math.max(Date.now(), (Date.parse(previousRevision?.createdAt ?? "") || 0) + 1)).toISOString();
        for (const { record } of proposedRecords) {
          if (record.supersedesRecordId) {
            const prior = draft.planning.monthlyCashflowRecords.find((item) => item.recordId === record.supersedesRecordId);
            if (!prior || prior.status !== "saved") return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
            prior.status = "superseded";
          }
          draft.planning.monthlyCashflowRecords.push(record);
        }
        const hasDurableRecords = proposedRecords.length > 0;
        const planRevision = hasDurableRecords
          ? makeRevision(draft, { command: "resolve-monthly-cashflow-purpose", facts: activeFacts(draft), members: activeMembers(draft), createdAt: committedAt })
          : null;
        const recordReceipts = new Map();
        for (let index = 0; index < proposedRecords.length; index += 1) {
          const { record } = proposedRecords[index];
          const receipt = makePlanningReceipt({ idempotencyKey: `monthly-cashflow-purpose:${batchId}:${String(index).padStart(2, "0")}`,
            payloadHash, command: "resolve-monthly-cashflow-purpose", entityType: "monthly_cashflow_record", entityId: record.recordId, committedAt });
          draft.planning.receipts.push(receipt);
          recordReceipts.set(record.recordId, receipt);
        }
        const outcomeRows = [];
        for (const entry of prepared) {
          const { item, ref, capture, nextCurrency } = entry;
          if (entry.action === "save" || entry.action === "link_existing" || entry.action === "unchanged") {
            const record = entry.record ?? entry.priorRecord;
            const receipt = entry.action === "save" ? recordReceipts.get(record.recordId) : entry.priorReceipt;
            if (capture.status === "pending") {
              capture.resolvedRecordIds = [record.recordId];
            } else if (!capture.resolvedRecordIds.includes(record.recordId)) capture.resolvedRecordIds.push(record.recordId);
            capture.currency = nextCurrency;
            capture.status = "resolved";
            if (entry.action === "save") capture.version += 1;
            capture.updatedAt = committedAt;
            ref.expectedVersion = capture.version;
            ref.purpose = item.purpose;
            ref.status = "saved";
            ref.recordId = record.recordId;
            ref.receiptId = receipt.receiptId;
            ref.priorRecordId = entry.action === "save" ? record.supersedesRecordId : ref.priorRecordId;
            ref.answerMessageId = answerMessageId;
            outcomeRows.push({ captureId: item.captureId, status: entry.action === "save" ? "saved" : "unchanged", recordId: record.recordId, receiptId: receipt.receiptId });
          } else if (entry.action === "needs_currency") {
            ref.purpose = item.purpose;
            ref.status = "needs_currency";
            ref.answerMessageId = answerMessageId;
            outcomeRows.push({ captureId: item.captureId, status: "needs_currency" });
          } else {
            capture.currency = nextCurrency;
            capture.version += 1;
            capture.updatedAt = committedAt;
            ref.expectedVersion = capture.version;
            ref.status = "open";
            ref.purpose = null;
            ref.answerMessageId = answerMessageId;
            outcomeRows.push({ captureId: item.captureId, status: "currency_updated", currency: nextCurrency });
          }
        }
        for (const item of rejected) outcomeRows.push(item);
        scope.status = scope.captureRefs.every((ref) => ref.status === "saved") ? "resolved" : "open";
        scope.questionPromptMessageId = null;
        scope.updatedAt = committedAt;
        const scopeReceipt = makePlanningReceipt({ idempotencyKey: scopeIdempotencyKey, payloadHash,
          command: "resolve-monthly-cashflow-purpose-scope", entityType: "monthly_cashflow_clarification_scope", entityId: scopeId, committedAt });
        draft.planning.receipts.push(scopeReceipt);
        scope.receiptId = scopeReceipt.receiptId;
        return { status: rejected.length ? "partial" : "ok", scope, outcomes: outcomeRows,
          records: prepared.filter((entry) => ["save", "link_existing", "unchanged"].includes(entry.action)).map((entry) => ({
            record: entry.record ?? entry.priorRecord,
            receipt: entry.action === "save" ? recordReceipts.get(entry.record.recordId) : entry.priorReceipt
          })), rejected, scopeReceipt, planRevisionId: planRevision?.revisionId ?? draft.plan.activeRevisionId, replayed: false };
      });
    },
    async updatePendingMonthlyCashflowClarificationScopes({ updates }) {
      return mutate((draft) => {
        if (!Array.isArray(updates) || updates.length < 1 || updates.length > 25) return { status: "invalid" };
        const scopes = updates.map((update) => draft.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId === update.scopeId) ?? null);
        if (scopes.some((scope, index) => !scope || !["open", "partially_resolved"].includes(scope.status) ||
            !Array.isArray(updates[index].refs) || updates[index].refs.length < 1)) return { status: "conflict" };
        for (let index = 0; index < updates.length; index += 1) {
          const update = updates[index];
          const scope = scopes[index];
          for (const result of update.refs) {
            const ref = scope.captureRefs.find((item) => item.captureId === result.captureId && item.expectedVersion === result.expectedVersion &&
              ["open", "needs_currency"].includes(item.status));
            const capture = draft.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === result.captureId && item.status === "pending");
            if (!ref || !capture || capture.version !== result.expectedVersion || !["budget", "actual"].includes(result.purpose) ||
                !boundedString(result.answerMessageId, 160)) return { status: "conflict" };
          }
        }
        const now = new Date().toISOString();
        for (let index = 0; index < updates.length; index += 1) {
          const update = updates[index];
          const scope = scopes[index];
          for (const result of update.refs) {
            const ref = scope.captureRefs.find((item) => item.captureId === result.captureId);
            ref.status = "needs_currency";
            ref.purpose = result.purpose;
            ref.answerMessageId = result.answerMessageId;
          }
          scope.status = scope.captureRefs.every((ref) => ref.status === "saved") ? "resolved" : "partially_resolved";
          scope.updatedAt = now;
        }
        return { status: "ok", scopes };
      });
    },
    async createFinancialFact({ input, expectedRevisionId, sourceRef, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) return prior.payloadHash === payloadHash
          ? { status: "ok", financialFact: draft.planning.financialFacts.find((item) => item.factId === prior.entityId) ?? null,
            planRevisionId: draft.plan.activeRevisionId, receipt: prior, replayed: true }
          : { status: "idempotency_conflict", receipt: null };
        const keys = ["fieldId", "subjectId", "financialItemId", "value", "unit", "currency", "cadence", "certainty", "temporalBasis", "validFrom", "validTo", "ownerId", "payerId"];
        if (!exactKeys(input, keys, ["purpose"]) ||
            !(input.purpose === undefined || input.fieldId === "as_is_monthly_expenses_total" && ["budget", "actual"].includes(input.purpose)) ||
            !financialFactFieldWriteAllowed(input) || !boundedString(sourceRef, 180) || !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        if (input.financialItemId !== null && !draft.planning.financialItems.some((item) => item.financialItemId === input.financialItemId)) return { status: "invalid" };
        const activePersonIds = new Set(["person-self", ...activeMembers(draft).map((member) => member.personId)]);
        if ((input.subjectId !== null && !activePersonIds.has(input.subjectId)) ||
            (input.ownerId !== null && !activePersonIds.has(input.ownerId)) || (input.payerId !== null && !activePersonIds.has(input.payerId))) return { status: "invalid" };
        const now = new Date().toISOString();
        const matchingFacts = draft.planning.financialFacts.filter((item) => item.status === "saved" && item.fieldId === input.fieldId &&
          (item.subjectId ?? null) === input.subjectId && item.financialItemId === input.financialItemId);
        for (const item of matchingFacts) item.status = "superseded";
        const financialFact = {
          factId: "financial-fact-" + randomUUID(), ...clone(input), source: "user_statement", sourceRef,
          sourceLabel: "你在對話中提供", status: "saved", reviewedAt: now, createdAt: now
        };
        draft.planning.financialFacts.push(financialFact);
        const planRevision = makeRevision(draft, { command: "confirm-financial-fact", facts: activeFacts(draft), members: activeMembers(draft) });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "confirm-financial-fact", entityType: "financial_fact", entityId: financialFact.factId, committedAt: now });
        draft.planning.receipts.push(receipt);
        return { status: "ok", financialFact, planRevisionId: planRevision.revisionId, receipt, replayed: false };
      });
    },
    async createFinancialFactBatch({ inputs, expectedRevisionId, sourceRef, batchId, payloadHash }) {
      return mutate((draft) => {
        const prefix = `financial-fact-batch:${batchId}:`;
        const keys = Array.isArray(inputs)
          ? inputs.map((_item, index) => prefix + String(index).padStart(2, "0"))
          : [];
        const existingReceipts = draft.planning.receipts.filter((receipt) => receipt.idempotencyKey.startsWith(prefix));
        if (existingReceipts.length > 0) {
          const priorReceipts = keys.map((idempotencyKey) => draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey) ?? null);
          if (existingReceipts.length === keys.length && priorReceipts.every((receipt) => receipt && receipt.payloadHash === payloadHash)) {
            const receipts = priorReceipts;
            return {
              status: "ok",
              financialFacts: receipts.map((receipt) => draft.planning.financialFacts.find((item) => item.factId === receipt.entityId)).filter(Boolean),
              planRevisionId: draft.plan.activeRevisionId,
              receipts,
              replayed: true
            };
          }
          return { status: "idempotency_conflict", receipts: [] };
        }
        if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 10 ||
            !inputs.every((input) => {
              const factKeys = ["fieldId", "subjectId", "financialItemId", "value", "unit", "currency", "cadence", "certainty", "temporalBasis", "validFrom", "validTo", "ownerId", "payerId"];
              return exactKeys(input, factKeys, ["purpose"]) &&
                (input.purpose === undefined || input.fieldId === "as_is_monthly_expenses_total" && ["budget", "actual"].includes(input.purpose)) &&
                financialFactFieldWriteAllowed(input);
            }) || !boundedString(sourceRef, 180) || !boundedString(batchId, 120) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        const semanticKeys = new Set();
        const activePersonIds = new Set(["person-self", ...activeMembers(draft).map((member) => member.personId)]);
        for (const input of inputs) {
          const semanticKey = JSON.stringify([input.fieldId, input.subjectId, input.financialItemId]);
          if (semanticKeys.has(semanticKey)) return { status: "invalid" };
          semanticKeys.add(semanticKey);
          if ((input.financialItemId !== null && !draft.planning.financialItems.some((item) => item.financialItemId === input.financialItemId)) ||
              (input.subjectId !== null && !activePersonIds.has(input.subjectId)) ||
              (input.ownerId !== null && !activePersonIds.has(input.ownerId)) ||
              (input.payerId !== null && !activePersonIds.has(input.payerId))) return { status: "invalid" };
        }
        const now = new Date().toISOString();
        const financialFacts = inputs.map((input) => {
          const matchingFacts = draft.planning.financialFacts.filter((item) => item.status === "saved" && item.fieldId === input.fieldId &&
            (item.subjectId ?? null) === input.subjectId && item.financialItemId === input.financialItemId);
          for (const item of matchingFacts) item.status = "superseded";
          const financialFact = {
            factId: "financial-fact-" + randomUUID(), ...clone(input), source: "user_statement", sourceRef,
            sourceLabel: "你在對話中提供", status: "saved", reviewedAt: now, createdAt: now
          };
          draft.planning.financialFacts.push(financialFact);
          return financialFact;
        });
        const planRevision = makeRevision(draft, { command: "confirm-financial-fact-batch", facts: activeFacts(draft), members: activeMembers(draft) });
        const receipts = financialFacts.map((financialFact, index) => {
          const receipt = makePlanningReceipt({
            idempotencyKey: keys[index], payloadHash, command: "confirm-financial-fact-batch", entityType: "financial_fact",
            entityId: financialFact.factId, committedAt: now
          });
          draft.planning.receipts.push(receipt);
          return receipt;
        });
        return { status: "ok", financialFacts, planRevisionId: planRevision.revisionId, receipts, replayed: false };
      });
    },
    async createMonthlyCashflowBatch({ inputs, expectedRevisionId, sourceRef, batchId, payloadHash, captureBindings = [], scopeUpdates = [] }) {
      return mutate((draft) => {
        const prefix = `monthly-cashflow-batch:${batchId}:`;
        const keys = Array.isArray(inputs) ? inputs.map((_item, index) => prefix + String(index).padStart(2, "0")) : [];
        const existingReceipts = draft.planning.receipts.filter((receipt) => receipt.idempotencyKey.startsWith(prefix));
        if (existingReceipts.length > 0) {
          const priorReceipts = keys.map((idempotencyKey) => draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey) ?? null);
          if (existingReceipts.length === keys.length && priorReceipts.every((receipt) => receipt && receipt.payloadHash === payloadHash)) {
            return {
              status: "ok",
              monthlyCashflowRecords: priorReceipts.map((receipt) => draft.planning.monthlyCashflowRecords.find((item) => item.recordId === receipt.entityId)).filter(Boolean),
              planRevisionId: draft.plan.activeRevisionId,
              receipts: priorReceipts,
              replayed: true
            };
          }
          return { status: "idempotency_conflict", receipts: [] };
        }
        const inputKeys = ["recordKind", "flowType", "categoryId", "month", "amountMinor", "currency", "certainty", "supersedesRecordId"];
        const validInput = (input) => (exactKeys(input, inputKeys) || exactKeys(input, [...inputKeys, "customLabel"])) &&
          (!Object.hasOwn(input, "customLabel") || input.customLabel === null || boundedString(input.customLabel, 80)) &&
          ["budget", "actual"].includes(input.recordKind) &&
          ["income", "expense"].includes(input.flowType) && isMonthlyCashflowCategory(input.flowType, input.categoryId) &&
          /^\d{4}-(?:0[1-9]|1[0-2])$/u.test(input.month) &&
          (input.amountMinor === null || typeof input.amountMinor === "string" && /^(0|[1-9][0-9]*)$/u.test(input.amountMinor)) &&
          input.currency === draft.plan.currency && ["confirmed", "estimate", "unknown"].includes(input.certainty) &&
          ((input.certainty === "unknown") === (input.amountMinor === null)) &&
          (input.supersedesRecordId === null || boundedString(input.supersedesRecordId, 160));
        if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 25 || !inputs.every(validInput) ||
            !boundedString(sourceRef, 180) || !boundedString(batchId, 120) || !boundedString(payloadHash, 4096) ||
            !Array.isArray(captureBindings) || captureBindings.some((binding) => !isRecord(binding) ||
              !(exactKeys(binding, ["captureId", "inputIndex"]) || exactKeys(binding, ["captureId", "inputIndex", "scopeId", "expectedVersion", "priorRecordId"])) || !boundedString(binding.captureId, 160) ||
              !Number.isInteger(binding.inputIndex) || binding.inputIndex < 0 || binding.inputIndex >= inputs.length) ||
            new Set(captureBindings.map((binding) => binding.captureId)).size !== captureBindings.length ||
            new Set(captureBindings.map((binding) => binding.inputIndex)).size !== captureBindings.length ||
            !Array.isArray(scopeUpdates) || scopeUpdates.length > 25) return { status: "invalid" };
        const refsToUpdate = [];
        for (const update of scopeUpdates) {
          if (!isRecord(update) || !exactKeys(update, ["scopeId", "expectedStatus", "answerMessageId", "refs"]) ||
              !boundedString(update.scopeId, 160) || !["open", "partially_resolved"].includes(update.expectedStatus) ||
              !boundedString(update.answerMessageId, 160) || !Array.isArray(update.refs) || update.refs.length < 1) return { status: "invalid" };
          const scope = draft.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === update.scopeId);
          if (!scope || scope.status !== update.expectedStatus || !scope.questionMessageIds.length) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
          for (const item of update.refs) {
            if (!isRecord(item) || !exactKeys(item, ["captureId", "expectedVersion", "purpose", "status", "inputIndex"]) ||
                !boundedString(item.captureId, 160) || !Number.isInteger(item.expectedVersion) || !["budget", "actual"].includes(item.purpose) ||
                !["saved", "needs_currency"].includes(item.status) ||
                (item.status === "saved" ? !Number.isInteger(item.inputIndex) || item.inputIndex < 0 || item.inputIndex >= inputs.length : item.inputIndex !== null)) {
              return { status: "invalid" };
            }
            const scopedRef = scope.captureRefs.find((ref) => ref.captureId === item.captureId && ref.expectedVersion === item.expectedVersion &&
              ["open", "needs_currency"].includes(ref.status));
            const capture = draft.planning.pendingMonthlyCashflowCaptures.find((candidate) => candidate.captureId === item.captureId);
            if (!scopedRef || !capture || capture.version !== item.expectedVersion || capture.conversationId !== scope.conversationId ||
                (item.status === "saved" && !captureBindings.some((binding) => binding.captureId === item.captureId && binding.inputIndex === item.inputIndex && binding.scopeId === scope.scopeId)) ||
                (item.status === "needs_currency" && capture.status !== "pending")) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
            refsToUpdate.push({ scope, scopedRef, capture, update: item, answerMessageId: update.answerMessageId });
          }
        }
        const capturesToResolve = captureBindings.map((binding) => ({
          binding,
          capture: draft.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === binding.captureId && ["pending", "resolved"].includes(item.status)) ?? null
        }));
        if (capturesToResolve.some(({ binding, capture }) => !capture || capture.planId !== draft.plan.planId ||
            capture.amountMinor !== inputs[binding.inputIndex].amountMinor || capture.currency !== inputs[binding.inputIndex].currency ||
            (binding.scopeId !== undefined && (!Number.isInteger(binding.expectedVersion) || capture.version !== binding.expectedVersion ||
              !boundedString(binding.scopeId, 160))))) {
          return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        const seen = new Set();
        const priorRecords = [];
        for (let index = 0; index < inputs.length; index += 1) {
          const input = inputs[index];
          const key = [input.recordKind, input.flowType, input.categoryId, input.customLabel ?? "", input.month].join("\u0000");
          if (seen.has(key)) return { status: "invalid" };
          seen.add(key);
          const active = draft.planning.monthlyCashflowRecords.find((record) => record.status === "saved" &&
            [record.recordKind, record.flowType, record.categoryId, record.customLabel ?? "", record.month].join("\u0000") === key) ?? null;
          const binding = captureBindings.find((candidate) => candidate.inputIndex === index);
          const reclassifying = binding?.priorRecordId !== undefined && binding.priorRecordId !== null;
          if (reclassifying) {
            const prior = draft.planning.monthlyCashflowRecords.find((record) => record.recordId === binding.priorRecordId && record.status === "saved");
            const capture = capturesToResolve.find((item) => item.binding.captureId === binding.captureId)?.capture;
            if (!prior || prior.recordKind === input.recordKind || capture?.status !== "resolved" ||
                !capture.resolvedRecordIds.includes(prior.recordId) || input.supersedesRecordId !== prior.recordId || active !== null ||
                prior.flowType !== input.flowType || prior.categoryId !== input.categoryId || (prior.customLabel ?? null) !== (input.customLabel ?? null) ||
                prior.amountMinor !== input.amountMinor || prior.currency !== input.currency) {
              return { status: active ? "conflict" : "not_found", activeRevisionId: draft.plan.activeRevisionId };
            }
            priorRecords.push(prior);
            continue;
          }
          if (input.supersedesRecordId === null ? active !== null : !active || active.recordId !== input.supersedesRecordId) {
            return { status: active ? "conflict" : "not_found", activeRevisionId: draft.plan.activeRevisionId };
          }
          priorRecords.push(active);
        }
        const previousRevision = draft.revisions.find((revision) => revision.revisionId === draft.plan.activeRevisionId);
        const now = new Date(Math.max(Date.now(), (Date.parse(previousRevision?.createdAt ?? "") || 0) + 1)).toISOString();
        for (const prior of priorRecords) if (prior) prior.status = "superseded";
        const monthlyCashflowRecords = inputs.map((input) => ({
          recordId: "monthly-cashflow-" + randomUUID(),
          planId: draft.plan.planId,
          ...clone(input),
          customLabel: input.customLabel ?? null,
          source: "user_statement",
          sourceRef,
          sourceLabel: input.recordKind === "budget" ? "你在分類預算表提供" : "你在每月實際盤點表提供",
          status: "saved",
          recordedAt: now,
          reviewedAt: now
        }));
        draft.planning.monthlyCashflowRecords.push(...monthlyCashflowRecords);
        for (const { binding, capture } of capturesToResolve) {
          capture.currency = monthlyCashflowRecords[binding.inputIndex].currency;
          capture.status = "resolved";
          capture.version += 1;
          capture.resolvedRecordIds = [...new Set([...capture.resolvedRecordIds, monthlyCashflowRecords[binding.inputIndex].recordId])];
          capture.updatedAt = now;
        }
        const hasPurposeReclassification = captureBindings.some((binding) => binding.priorRecordId !== undefined && binding.priorRecordId !== null);
        const command = hasPurposeReclassification ? "reclassify-monthly-cashflow-purpose" : "record-monthly-cashflow-batch";
        const planRevision = makeRevision(draft, { command, facts: activeFacts(draft), members: activeMembers(draft), createdAt: now });
        const receipts = monthlyCashflowRecords.map((record, index) => {
          const receipt = makePlanningReceipt({
            idempotencyKey: keys[index], payloadHash, command,
            entityType: "monthly_cashflow_record", entityId: record.recordId, committedAt: now
          });
          draft.planning.receipts.push(receipt);
          return receipt;
        });
        for (const { scope, scopedRef, capture, update, answerMessageId } of refsToUpdate) {
          scopedRef.purpose = update.purpose;
          scopedRef.answerMessageId = answerMessageId;
          if (update.status === "needs_currency") {
            scopedRef.status = "needs_currency";
            continue;
          }
          const record = monthlyCashflowRecords[update.inputIndex];
          const receipt = receipts[update.inputIndex];
          scopedRef.status = "saved";
          scopedRef.recordId = record.recordId;
          scopedRef.receiptId = receipt.receiptId;
          scopedRef.priorRecordId = capture.resolvedRecordIds.find((id) => id !== record.recordId) ?? scopedRef.priorRecordId;
          const activeRefs = scope.captureRefs.filter((ref) => ["open", "needs_currency"].includes(ref.status));
          scope.status = scope.captureRefs.every((ref) => ref.status === "saved") ? "resolved"
            : scope.captureRefs.some((ref) => ref.status === "stale") ? "stale"
              : "partially_resolved";
          scope.updatedAt = now;
        }
        return { status: "ok", monthlyCashflowRecords, planRevisionId: planRevision.revisionId, receipts, replayed: false };
      });
    },
    async removeMonthlyCashflowRecord({ recordId, expectedRevisionId, sourceRef, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const priorReceipt = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (priorReceipt) {
          if (priorReceipt.payloadHash !== payloadHash) return { status: "idempotency_conflict", receipt: null };
          const removedRecord = draft.planning.monthlyCashflowRecords.find((item) => item.recordId === priorReceipt.entityId) ?? null;
          const record = removedRecord?.supersedesRecordId
            ? draft.planning.monthlyCashflowRecords.find((item) => item.recordId === removedRecord.supersedesRecordId) ?? null
            : null;
          return { status: "ok", record, removedRecord, planRevisionId: draft.plan.activeRevisionId, receipt: priorReceipt, replayed: true };
        }
        if (!boundedString(recordId, 160) || !boundedString(sourceRef, 180) || !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) {
          return { status: "invalid" };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        const record = draft.planning.monthlyCashflowRecords.find((item) => item.recordId === recordId && item.status === "saved");
        if (!record) return { status: "not_found" };
        const previousRevision = draft.revisions.find((revision) => revision.revisionId === draft.plan.activeRevisionId);
        const now = new Date(Math.max(Date.now(), (Date.parse(previousRevision?.createdAt ?? "") || 0) + 1)).toISOString();
        record.status = "superseded";
        const removedRecord = {
          ...clone(record), recordId: "monthly-cashflow-" + randomUUID(), status: "removed",
          sourceRef, sourceLabel: "你在現況資料中移除", supersedesRecordId: record.recordId,
          recordedAt: now, reviewedAt: now
        };
        draft.planning.monthlyCashflowRecords.push(removedRecord);
        const planRevision = makeRevision(draft, { command: "remove-monthly-cashflow-record", facts: activeFacts(draft), members: activeMembers(draft), createdAt: now });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "remove-monthly-cashflow-record",
          entityType: "monthly_cashflow_record", entityId: removedRecord.recordId, committedAt: now });
        draft.planning.receipts.push(receipt);
        return { status: "ok", record: clone(record), removedRecord, planRevisionId: planRevision.revisionId, receipt, replayed: false };
      });
    },
    async supersedeFinancialFact({ factId, expectedRevisionId, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) return prior.payloadHash === payloadHash
          ? { status: "ok", financialFact: draft.planning.financialFacts.find((item) => item.factId === prior.entityId) ?? null,
            planRevisionId: draft.plan.activeRevisionId, receipt: prior, replayed: true }
          : { status: "idempotency_conflict", receipt: null };
        if (!boundedString(factId, 160) || !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        const financialFact = draft.planning.financialFacts.find((item) => item.factId === factId && item.status === "saved");
        if (!financialFact) return { status: "not_found" };
        financialFact.status = "superseded";
        const planRevision = makeRevision(draft, { command: "supersede-financial-fact", facts: activeFacts(draft), members: activeMembers(draft) });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "supersede-financial-fact", entityType: "financial_fact", entityId: factId, committedAt: planRevision.createdAt });
        draft.planning.receipts.push(receipt);
        return { status: "ok", financialFact, planRevisionId: planRevision.revisionId, receipt, replayed: false };
      });
    },
    async createFinancialItem({ input, expectedRevisionId, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) return prior.payloadHash === payloadHash
          ? { status: "ok", financialItem: draft.planning.financialItems.find((item) => item.financialItemId === prior.entityId) ?? null,
            financialItemRevision: draft.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === draft.planning.financialItems.find((record) => record.financialItemId === prior.entityId)?.currentRevisionId) ?? null,
            planRevisionId: draft.plan.activeRevisionId, receipt: prior, replayed: true }
          : { status: "idempotency_conflict", receipt: null };
        const keys = ["kind", "category", "label", "currency", "liquidityClass", "investabilityClass", "encumbranceStatus", "securedByFinancialItemId"];
        if (!exactKeys(input, keys) || !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        const now = new Date().toISOString();
        const financialItemId = "financial-item-" + randomUUID();
        const financialItemRevisionId = "financial-item-revision-" + randomUUID();
        const revision = {
          financialItemRevisionId, planId: draft.plan.planId, financialItemId, revisionNumber: 1,
          previousFinancialItemRevisionId: null, ...clone(input), status: "active", confirmedAt: now
        };
        const financialItem = { financialItemId, planId: draft.plan.planId, currentRevisionId: financialItemRevisionId, createdAt: now };
        draft.planning.financialItems.push(financialItem);
        draft.planning.financialItemRevisions.push(revision);
        const planRevision = makeRevision(draft, { command: "add-financial-item", facts: activeFacts(draft), members: activeMembers(draft) });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "add-financial-item", entityType: "financial_item", entityId: financialItemId, committedAt: planRevision.createdAt });
        draft.planning.receipts.push(receipt);
        return { status: "ok", financialItem, financialItemRevision: revision, planRevisionId: planRevision.revisionId, receipt, replayed: false };
      });
    },
    async createFinancialItemBatch({ inputs, expectedRevisionId, batchId, payloadHash }) {
      return mutate((draft) => {
        if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 10 || !inputs.every(validFinancialItemCreateInput) ||
            !boundedString(batchId, 120) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        const prefix = `financial-item-batch:${batchId}:`;
        const keys = inputs.map((_item, index) => prefix + String(index).padStart(2, "0"));
        const existingReceipts = draft.planning.receipts.filter((receipt) => receipt.idempotencyKey.startsWith(prefix));
        if (existingReceipts.length > 0) {
          const priorReceipts = keys.map((idempotencyKey) => draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey) ?? null);
          if (existingReceipts.length === keys.length && priorReceipts.every((receipt) => receipt && receipt.payloadHash === payloadHash)) {
            const financialItems = priorReceipts.map((receipt) => draft.planning.financialItems.find((item) => item.financialItemId === receipt.entityId) ?? null);
            const financialItemRevisions = financialItems.map((item) => {
              if (!item) return null;
              return draft.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === item.currentRevisionId) ?? null;
            });
            if (financialItems.every(Boolean) && financialItemRevisions.every(Boolean)) {
              return { status: "ok", financialItems, financialItemRevisions, planRevisionId: draft.plan.activeRevisionId, receipts: priorReceipts, replayed: true };
            }
          }
          return { status: "idempotency_conflict", receipts: [] };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        for (const input of inputs) {
          if (input.securedByFinancialItemId === null) continue;
          const securedItem = draft.planning.financialItems.find((item) => item.financialItemId === input.securedByFinancialItemId);
          const securedRevision = securedItem && draft.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === securedItem.currentRevisionId);
          if (!securedRevision || securedRevision.kind !== "asset" || securedRevision.status !== "active") return { status: "invalid" };
        }

        const now = new Date().toISOString();
        const records = inputs.map((input) => {
          const financialItemId = "financial-item-" + randomUUID();
          const financialItemRevision = {
            financialItemRevisionId: "financial-item-revision-" + randomUUID(), planId: draft.plan.planId, financialItemId,
            revisionNumber: 1, previousFinancialItemRevisionId: null, ...clone(input), status: "active", confirmedAt: now
          };
          const financialItem = { financialItemId, planId: draft.plan.planId, currentRevisionId: financialItemRevision.financialItemRevisionId, createdAt: now };
          return { financialItem, financialItemRevision };
        });
        draft.planning.financialItems.push(...records.map(({ financialItem }) => financialItem));
        draft.planning.financialItemRevisions.push(...records.map(({ financialItemRevision }) => financialItemRevision));
        const planRevision = makeRevision(draft, { command: "add-financial-item-batch", facts: activeFacts(draft), members: activeMembers(draft) });
        const receipts = records.map(({ financialItem }, index) => {
          const receipt = makePlanningReceipt({
            idempotencyKey: keys[index], payloadHash, command: "confirm-financial-item-batch", entityType: "financial_item",
            entityId: financialItem.financialItemId, committedAt: planRevision.createdAt
          });
          draft.planning.receipts.push(receipt);
          return receipt;
        });
        return {
          status: "ok", financialItems: records.map(({ financialItem }) => financialItem),
          financialItemRevisions: records.map(({ financialItemRevision }) => financialItemRevision),
          planRevisionId: planRevision.revisionId, receipts, replayed: false
        };
      });
    },
    async reviseFinancialItem({ financialItemId, expectedFinancialItemRevisionId, input, expectedRevisionId, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) return prior.payloadHash === payloadHash
          ? { status: "ok", financialItem: draft.planning.financialItems.find((item) => item.financialItemId === prior.entityId) ?? null,
            financialItemRevision: draft.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === draft.planning.financialItems.find((record) => record.financialItemId === prior.entityId)?.currentRevisionId) ?? null,
            planRevisionId: draft.plan.activeRevisionId, receipt: prior, replayed: true }
          : { status: "idempotency_conflict", receipt: null };
        const financialItem = draft.planning.financialItems.find((item) => item.financialItemId === financialItemId);
        const current = financialItem && draft.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === financialItem.currentRevisionId);
        if (!financialItem || !current) return { status: "not_found" };
        if (draft.plan.activeRevisionId !== expectedRevisionId || current.financialItemRevisionId !== expectedFinancialItemRevisionId) {
          return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId, currentFinancialItemRevisionId: current.financialItemRevisionId };
        }
        const keys = ["kind", "category", "label", "currency", "liquidityClass", "investabilityClass", "encumbranceStatus", "securedByFinancialItemId", "status"];
        if (!exactKeys(input, keys) || !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        const now = new Date().toISOString();
        const revision = {
          ...clone(input), planId: draft.plan.planId, financialItemId,
          financialItemRevisionId: "financial-item-revision-" + randomUUID(), revisionNumber: current.revisionNumber + 1,
          previousFinancialItemRevisionId: current.financialItemRevisionId, confirmedAt: now
        };
        draft.planning.financialItemRevisions.push(revision);
        financialItem.currentRevisionId = revision.financialItemRevisionId;
        const planRevision = makeRevision(draft, { command: "revise-financial-item", facts: activeFacts(draft), members: activeMembers(draft) });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "revise-financial-item", entityType: "financial_item", entityId: financialItemId, committedAt: planRevision.createdAt });
        draft.planning.receipts.push(receipt);
        return { status: "ok", financialItem, financialItemRevision: revision, planRevisionId: planRevision.revisionId, receipt, replayed: false };
      });
    },
    async recordBalanceObservation({ input, expectedRevisionId, expectedFinancialItemRevisionId, idempotencyKey, payloadHash, sourceRef }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) return prior.payloadHash === payloadHash
          ? { status: "ok", observation: draft.planning.balanceObservations.find((item) => item.observationId === prior.entityId) ?? null,
            planRevisionId: draft.plan.activeRevisionId, receipt: prior, replayed: true }
          : { status: "idempotency_conflict", receipt: null };
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        const keys = ["financialItemId", "amountMinor", "currency", "asOfDate", "precision", "certainty", "ownerId", "payerId", "observationKind", "supersedesObservationId"];
        if (!exactKeys(input, keys) || !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096) || !boundedString(sourceRef, 180)) return { status: "invalid" };
        const financialItem = draft.planning.financialItems.find((item) => item.financialItemId === input.financialItemId);
        const itemRevision = financialItem && draft.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === financialItem.currentRevisionId);
        if (!financialItem || !itemRevision || itemRevision.status !== "active" || !["asset", "liability"].includes(itemRevision.kind)) return { status: "invalid" };
        if (itemRevision.financialItemRevisionId !== expectedFinancialItemRevisionId) return { status: "conflict", currentFinancialItemRevisionId: itemRevision.financialItemRevisionId };
        if (itemRevision.currency !== null && itemRevision.currency !== input.currency) return { status: "invalid" };
        const activePersonIds = new Set(["person-self", ...activeMembers(draft).map((member) => member.personId)]);
        if ((input.ownerId !== null && !activePersonIds.has(input.ownerId)) || (input.payerId !== null && !activePersonIds.has(input.payerId))) return { status: "invalid" };
        let parent = null;
        if (input.observationKind === "reported") {
          if (input.supersedesObservationId !== null) return { status: "invalid" };
        } else {
          parent = draft.planning.balanceObservations.find((item) => item.observationId === input.supersedesObservationId) ?? null;
          if (!parent || parent.financialItemId !== input.financialItemId || parent.currency !== input.currency ||
              draft.planning.balanceObservations.some((item) => item.supersedesObservationId === parent.observationId)) return { status: "conflict" };
          if (input.observationKind === "unchanged" && (input.amountMinor !== parent.amountMinor || input.ownerId !== parent.ownerId || input.payerId !== parent.payerId || input.asOfDate <= parent.asOfDate)) return { status: "invalid" };
        }
        if (typeof input.amountMinor !== "string" || !/^(0|[1-9][0-9]*)$/u.test(input.amountMinor) ||
            typeof input.currency !== "string" || !/^[A-Z]{3}$/u.test(input.currency) ||
            typeof input.asOfDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(input.asOfDate) || Number.isNaN(Date.parse(input.asOfDate + "T00:00:00Z")) ||
            new Date(input.asOfDate + "T00:00:00Z").toISOString().slice(0, 10) !== input.asOfDate ||
            !["exact", "rounded", "approximate"].includes(input.precision) || !["confirmed", "estimate", "assumption"].includes(input.certainty) ||
            !["reported", "unchanged", "correction"].includes(input.observationKind)) return { status: "invalid" };
        const now = new Date().toISOString();
        const observation = {
          observationId: "balance-observation-" + randomUUID(), planId: draft.plan.planId,
          financialItemId: input.financialItemId, financialItemRevisionId: itemRevision.financialItemRevisionId,
          amountMinor: input.amountMinor, currency: input.currency, asOfDate: input.asOfDate, recordedAt: now,
          precision: input.precision, certainty: input.certainty, source: "user_statement", sourceRef,
          ownerId: input.ownerId, payerId: input.payerId, observationKind: input.observationKind,
          supersedesObservationId: input.supersedesObservationId
        };
        draft.planning.balanceObservations.push(observation);
        const planRevision = makeRevision(draft, { command: "record-balance-observation", facts: activeFacts(draft), members: activeMembers(draft) });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "record-balance-observation", entityType: "balance_observation", entityId: observation.observationId, committedAt: planRevision.createdAt });
        draft.planning.receipts.push(receipt);
        return { status: "ok", observation, planRevisionId: planRevision.revisionId, receipt, replayed: false };
      });
    },
    async recordBalanceObservationBatch({ inputs, financialItemRevisionRefs, expectedRevisionId, batchId, payloadHash, sourceRef }) {
      return mutate((draft) => {
        if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 10 || !inputs.every(validBalanceObservationBatchInput) ||
            !Array.isArray(financialItemRevisionRefs) || financialItemRevisionRefs.length !== inputs.length ||
            !financialItemRevisionRefs.every((ref) => exactKeys(ref, ["financialItemId", "financialItemRevisionId"]) &&
              boundedString(ref.financialItemId, 160) && boundedString(ref.financialItemRevisionId, 160)) ||
            new Set(inputs.map((item) => item.financialItemId)).size !== inputs.length ||
            !boundedString(batchId, 120) || !boundedString(payloadHash, 4096) || !boundedString(sourceRef, 180)) return { status: "invalid" };
        const prefix = `balance-observation-batch:${batchId}:`;
        const keys = inputs.map((_item, index) => prefix + String(index).padStart(2, "0"));
        const existingReceipts = draft.planning.receipts.filter((receipt) => receipt.idempotencyKey.startsWith(prefix));
        if (existingReceipts.length > 0) {
          const priorReceipts = keys.map((idempotencyKey) => draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey) ?? null);
          if (existingReceipts.length === keys.length && priorReceipts.every((receipt) => receipt && receipt.payloadHash === payloadHash)) {
            const observations = priorReceipts.map((receipt) => draft.planning.balanceObservations.find((item) => item.observationId === receipt.entityId) ?? null);
            if (observations.every(Boolean)) {
              return { status: "ok", observations, planRevisionId: draft.plan.activeRevisionId, receipts: priorReceipts, replayed: true };
            }
          }
          return { status: "idempotency_conflict", receipts: [] };
        }
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        const activePersonIds = new Set(["person-self", ...activeMembers(draft).map((member) => member.personId)]);
        for (const [index, input] of inputs.entries()) {
          const ref = financialItemRevisionRefs[index];
          if (ref.financialItemId !== input.financialItemId) return { status: "invalid" };
          const financialItem = draft.planning.financialItems.find((item) => item.financialItemId === input.financialItemId);
          const itemRevision = financialItem && draft.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === financialItem.currentRevisionId);
          if (!financialItem || !itemRevision || itemRevision.status !== "active" || !["asset", "liability"].includes(itemRevision.kind)) return { status: "invalid" };
          if (itemRevision.financialItemRevisionId !== ref.financialItemRevisionId) return { status: "conflict", currentFinancialItemRevisionId: itemRevision.financialItemRevisionId };
          if ((itemRevision.currency !== null && itemRevision.currency !== input.currency) ||
              (input.ownerId !== null && !activePersonIds.has(input.ownerId)) || (input.payerId !== null && !activePersonIds.has(input.payerId))) return { status: "invalid" };
        }

        const now = new Date().toISOString();
        const observations = inputs.map((input, index) => ({
          observationId: "balance-observation-" + randomUUID(), planId: draft.plan.planId,
          financialItemId: input.financialItemId, financialItemRevisionId: financialItemRevisionRefs[index].financialItemRevisionId,
          amountMinor: input.amountMinor, currency: input.currency, asOfDate: input.asOfDate, recordedAt: now,
          precision: input.precision, certainty: input.certainty, source: "user_statement", sourceRef,
          ownerId: input.ownerId, payerId: input.payerId, observationKind: "reported", supersedesObservationId: null
        }));
        draft.planning.balanceObservations.push(...observations);
        const planRevision = makeRevision(draft, { command: "record-balance-observation-batch", facts: activeFacts(draft), members: activeMembers(draft) });
        const receipts = observations.map((observation, index) => {
          const receipt = makePlanningReceipt({
            idempotencyKey: keys[index], payloadHash, command: "record-balance-observation-batch", entityType: "balance_observation",
            entityId: observation.observationId, committedAt: planRevision.createdAt
          });
          draft.planning.receipts.push(receipt);
          return receipt;
        });
        return { status: "ok", observations, planRevisionId: planRevision.revisionId, receipts, replayed: false };
      });
    },
    async saveProjectionRun({ run, expectedRevisionId, idempotencyKey, payloadHash, sourceConversationId = null }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) return prior.payloadHash === payloadHash
          ? { status: "ok", projectionRun: draft.planning.projectionRuns.find((item) => item.projectionRunId === prior.entityId) ?? null, receipt: prior, replayed: true }
          : { status: "idempotency_conflict", receipt: null };
        if (!isRecord(run) || (sourceConversationId !== null && !boundedString(sourceConversationId, 160)) || !Array.isArray(run.goalRevisionRefs) ||
            !run.goalRevisionRefs.every((ref) => isRecord(ref) && boundedString(ref.goalId, 160) && boundedString(ref.goalRevisionId, 160)) ||
            !Array.isArray(run.financialItemRevisionRefs) ||
            !run.financialItemRevisionRefs.every((ref) => isRecord(ref) && boundedString(ref.financialItemId, 160) && boundedString(ref.financialItemRevisionId, 160)) ||
            !Array.isArray(run.sourceObservationIds) || !run.sourceObservationIds.every((id) => boundedString(id, 160))) return { status: "invalid" };
        if (draft.plan.activeRevisionId !== expectedRevisionId || run.planRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        const currentGoalRevisions = new Map(draft.planning.goals.map((goal) => [goal.goalId, goal.currentRevisionId]));
        if (run.goalRevisionRefs.some((ref) => currentGoalRevisions.get(ref.goalId) !== ref.goalRevisionId)) return { status: "conflict" };
        const currentFinancialRevisions = new Map(draft.planning.financialItems.map((item) => [item.financialItemId, item.currentRevisionId]));
        if (run.financialItemRevisionRefs.some((ref) => currentFinancialRevisions.get(ref.financialItemId) !== ref.financialItemRevisionId)) return { status: "conflict" };
        const currentObservationIds = new Set(draft.planning.balanceObservations.map((item) => item.observationId));
        if (run.sourceObservationIds.some((id) => !currentObservationIds.has(id))) return { status: "conflict" };
        if (!boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        draft.planning.projectionRuns.push(clone(run));
        linkProjectionRunToReview(draft, { projectionRunId: run.projectionRunId, conversationId: sourceConversationId });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "save-projection-run", entityType: "projection_run", entityId: run.projectionRunId, committedAt: run.generatedAt });
        draft.planning.receipts.push(receipt);
        return { status: "ok", projectionRun: run, receipt, replayed: false };
      });
    },
    async setGoalDiscoveryState({ nextState, expectedRevisionId, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) return prior.payloadHash === payloadHash
          ? { status: "ok", state: draft.plan.goalDiscoveryState, revisionId: draft.plan.activeRevisionId, receipt: prior, replayed: true }
          : { status: "idempotency_conflict", receipt: null };
        if (!validGoalDiscoveryState(nextState) || nextState === "unrecorded" || !boundedString(idempotencyKey, 200) ||
            !boundedString(payloadHash, 4096)) return { status: "invalid" };
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        if (draft.plan.goalDiscoveryState === nextState) return { status: "unchanged", state: nextState, revisionId: draft.plan.activeRevisionId };
        const activeGoalStatuses = draft.planning.goals.map((goal) => draft.planning.goalRevisions.find((item) => item.goalRevisionId === goal.currentRevisionId)?.status);
        if ((nextState === "goal_led" && draft.planning.goals.length === 0) ||
            (nextState === "none_for_now" && activeGoalStatuses.includes("active")) ||
            (nextState === "not_discussed" && draft.planning.goals.length > 0)) return { status: "invalid_state" };
        const previous = draft.plan.goalDiscoveryState;
        const revision = makeRevision(draft, {
          command: "set-goal-discovery-state",
          facts: activeFacts(draft),
          members: activeMembers(draft),
          goalDiscoveryState: nextState
        });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "set-goal-discovery-state", entityType: "plan", entityId: draft.plan.planId, committedAt: revision.createdAt });
        draft.planning.receipts.push(receipt);
        return { status: "ok", state: nextState, previousState: previous, revisionId: revision.revisionId, receipt, replayed: false };
      });
    },
    async createGoal({ input, expectedRevisionId, idempotencyKey, payloadHash, conversationId = null }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) {
          if (prior.payloadHash !== payloadHash) return { status: "idempotency_conflict", receipt: null };
          return { status: "ok", goal: draft.planning.goals.find((goal) => goal.goalId === prior.entityId) ?? null, receipt: prior, replayed: true };
        }
        if (!isRecord(input) || !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096) ||
            typeof input.description !== "string" || !input.description.trim() || input.description.length > 2000) return { status: "invalid" };
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        if (conversationId !== null && !boundedString(conversationId, 160)) return { status: "invalid" };
        const now = new Date().toISOString();
        const goalId = "goal-" + randomUUID();
        const goalRevisionId = "goal-revision-" + randomUUID();
        const revision = {
          goalRevisionId,
          planId: draft.plan.planId,
          goalId,
          revisionNumber: 1,
          previousGoalRevisionId: null,
          description: input.description.trim(),
          category: input.category ?? null,
          status: "active",
          priority: input.priority ?? null,
          targetPeriod: input.targetPeriod ?? null,
          financialTarget: input.financialTarget ?? null,
          relatedPersonIds: [],
          dependsOnGoalIds: [],
          sourceConversationIds: conversationId ? [conversationId] : [],
          confirmedAt: now
        };
        const goal = { goalId, planId: draft.plan.planId, currentRevisionId: goalRevisionId, createdAt: now, updatedAt: now };
        draft.planning.goals.push(goal);
        draft.planning.goalRevisions.push(revision);
        linkGoalRevisionToReview(draft, { goalId, goalRevisionId, conversationId });
        let planRevision = null;
        if (draft.plan.goalDiscoveryState !== "goal_led") {
          planRevision = makeRevision(draft, {
            command: "confirm-goal",
            facts: activeFacts(draft),
            members: activeMembers(draft),
            goalDiscoveryState: "goal_led"
          });
        }
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "confirm-goal", entityType: "goal", entityId: goalId, committedAt: now });
        draft.planning.receipts.push(receipt);
        return { status: "ok", goal, goalRevision: revision, planRevisionId: planRevision?.revisionId ?? draft.plan.activeRevisionId, receipt, replayed: false };
      });
    },
    async reviseGoal({ goalId, expectedGoalRevisionId, input, idempotencyKey, payloadHash, conversationId = null }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) {
          if (prior.payloadHash !== payloadHash) return { status: "idempotency_conflict", receipt: null };
          const goal = draft.planning.goals.find((item) => item.goalId === prior.entityId) ?? null;
          return { status: "ok", goal, goalRevision: draft.planning.goalRevisions.find((item) => item.goalRevisionId === goal?.currentRevisionId) ?? null, receipt: prior, replayed: true };
        }
        const goal = draft.planning.goals.find((item) => item.goalId === goalId);
        const current = goal && draft.planning.goalRevisions.find((item) => item.goalRevisionId === goal.currentRevisionId);
        if (!goal || !current) return { status: "not_found" };
        if (current.goalRevisionId !== expectedGoalRevisionId) return { status: "conflict", currentGoalRevisionId: current.goalRevisionId };
        if (!exactKeys(input, ["description", "category", "status", "priority", "targetPeriod", "financialTarget", "relatedPersonIds", "dependsOnGoalIds"]) ||
            (conversationId !== null && !boundedString(conversationId, 160)) ||
            !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        const knownGoalIds = new Set(draft.planning.goals.map((item) => item.goalId));
        if (!Array.isArray(input.dependsOnGoalIds) || new Set(input.dependsOnGoalIds).size !== input.dependsOnGoalIds.length ||
            !input.dependsOnGoalIds.every((id) => boundedString(id, 160) && knownGoalIds.has(id))) return { status: "invalid" };
        const currentGoalDependencies = draft.planning.goals.map((item) => ({
          goalId: item.goalId,
          dependsOnGoalIds: item.goalId === goalId
            ? input.dependsOnGoalIds
            : draft.planning.goalRevisions.find((revision) => revision.goalRevisionId === item.currentRevisionId)?.dependsOnGoalIds ?? []
        }));
        if (hasGoalDependencyCycle(currentGoalDependencies)) return { status: "invalid_dependency_cycle" };
        const now = new Date().toISOString();
        const revision = {
          ...current,
          ...input,
          sourceConversationIds: [...new Set([...current.sourceConversationIds, ...(conversationId ? [conversationId] : [])])],
          goalRevisionId: "goal-revision-" + randomUUID(),
          revisionNumber: current.revisionNumber + 1,
          previousGoalRevisionId: current.goalRevisionId,
          confirmedAt: now
        };
        draft.planning.goalRevisions.push(revision);
        goal.currentRevisionId = revision.goalRevisionId;
        goal.updatedAt = now;
        linkGoalRevisionToReview(draft, { goalId, goalRevisionId: revision.goalRevisionId, conversationId });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "revise-goal", entityType: "goal", entityId: goalId, committedAt: now });
        draft.planning.receipts.push(receipt);
        return { status: "ok", goal, goalRevision: revision, receipt, replayed: false };
      });
    },
    async startReviewSession({ kind, focus = null, conversationId, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) {
          if (prior.payloadHash !== payloadHash) return { status: "idempotency_conflict", receipt: null };
          return { status: "ok", reviewSession: draft.planning.reviewSessions.find((item) => item.reviewSessionId === prior.entityId) ?? null, receipt: prior, replayed: true };
        }
        if (!new Set(["initial_planning", "periodic_review", "life_event", "goal_review", "data_update"]).has(kind) ||
            !boundedString(conversationId, 160) || (focus !== null && (typeof focus !== "string" || focus.length > 2000)) ||
            !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        const now = new Date().toISOString();
        const reviewSession = {
          reviewSessionId: "review-" + randomUUID(),
          planId: draft.plan.planId,
          kind,
          status: "open",
          startedAt: now,
          completedAt: null,
          focus,
          startRevisionId: draft.plan.activeRevisionId,
          endRevisionId: null,
          goalDiscoveryStateAtStart: draft.plan.goalDiscoveryState,
          goalDiscoveryStateAtEnd: draft.plan.goalDiscoveryState,
          goalRevisionRefs: [],
          conversationIds: [conversationId],
          projectionRunIds: [],
          summary: null
        };
        draft.planning.reviewSessions.push(reviewSession);
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "start-review-session", entityType: "review_session", entityId: reviewSession.reviewSessionId, committedAt: now });
        draft.planning.receipts.push(receipt);
        return { status: "ok", reviewSession, receipt, replayed: false };
      });
    },
    async appendReviewLinks({ reviewSessionId, conversationIds = [], goalRevisionRefs = [], projectionRunIds = [], idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) {
          if (prior.payloadHash !== payloadHash) return { status: "idempotency_conflict", receipt: null };
          return { status: "ok", reviewSession: draft.planning.reviewSessions.find((item) => item.reviewSessionId === prior.entityId) ?? null, receipt: prior, replayed: true };
        }
        const review = draft.planning.reviewSessions.find((item) => item.reviewSessionId === reviewSessionId);
        if (!review) return { status: "not_found" };
        if (review.status !== "open") return { status: "closed" };
        if (!Array.isArray(conversationIds) || !conversationIds.every((id) => boundedString(id, 160)) ||
            !Array.isArray(goalRevisionRefs) || !goalRevisionRefs.every((ref) => exactKeys(ref, ["goalId", "goalRevisionId"]) && boundedString(ref.goalId, 160) && boundedString(ref.goalRevisionId, 160)) ||
            !Array.isArray(projectionRunIds) || !projectionRunIds.every((id) => boundedString(id, 160)) ||
            !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        review.conversationIds = [...new Set([...review.conversationIds, ...conversationIds])];
        const refs = new Map(review.goalRevisionRefs.map((ref) => [ref.goalId + ":" + ref.goalRevisionId, ref]));
        for (const ref of goalRevisionRefs) refs.set(ref.goalId + ":" + ref.goalRevisionId, ref);
        review.goalRevisionRefs = [...refs.values()];
        review.projectionRunIds = [...new Set([...review.projectionRunIds, ...projectionRunIds])];
        const now = new Date().toISOString();
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "link-review-context", entityType: "review_session", entityId: reviewSessionId, committedAt: now });
        draft.planning.receipts.push(receipt);
        return { status: "ok", reviewSession: review, receipt, replayed: false };
      });
    },
    async completeReviewSession({ reviewSessionId, summaryDraft, expectedRevisionId, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) {
          if (prior.payloadHash !== payloadHash) return { status: "idempotency_conflict", receipt: null };
          return { status: "ok", reviewSession: draft.planning.reviewSessions.find((item) => item.reviewSessionId === prior.entityId) ?? null, receipt: prior, replayed: true };
        }
        const review = draft.planning.reviewSessions.find((item) => item.reviewSessionId === reviewSessionId);
        if (!review) return { status: "not_found" };
        if (review.status !== "open") return { status: "closed" };
        if (draft.plan.activeRevisionId !== expectedRevisionId) return { status: "conflict", activeRevisionId: draft.plan.activeRevisionId };
        if (!isRecord(summaryDraft) || !Array.isArray(summaryDraft.confirmedDecisions) || !Array.isArray(summaryDraft.nextSteps) || summaryDraft.nextSteps.length > 100 ||
            (summaryDraft.nextStepGoalIds !== undefined && (!Array.isArray(summaryDraft.nextStepGoalIds) || summaryDraft.nextStepGoalIds.length > 100 || summaryDraft.nextStepGoalIds.length !== summaryDraft.nextSteps.length ||
              summaryDraft.nextStepGoalIds.some((ids) => !Array.isArray(ids) || new Set(ids).size !== ids.length ||
                ids.length > 100 || !ids.every((id) => boundedString(id, 160) && id.length > 0)))) ||
            !Array.isArray(summaryDraft.reviewedFactIds) || !Array.isArray(summaryDraft.reviewedObservationIds) || !Array.isArray(summaryDraft.reviewedAssumptionIds) ||
            !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        const nextStepGoalIds = summaryDraft.nextStepGoalIds ?? summaryDraft.nextSteps.map(() => []);
        const linkedGoalIds = new Set(review.goalRevisionRefs.map((ref) => ref.goalId));
        if (nextStepGoalIds.some((ids) => ids.some((id) => !linkedGoalIds.has(id)))) return { status: "invalid" };
        const now = new Date().toISOString();
        const summary = {
          overview: summaryDraft.overview,
          confirmedDecisions: summaryDraft.confirmedDecisions.map((decision) => ({
            decisionId: "decision-" + randomUUID(),
            text: decision.text,
            goalIds: decision.goalIds ?? [],
            projectionRunId: decision.projectionRunId ?? null,
            confirmedAt: now
          })),
          nextSteps: summaryDraft.nextSteps,
          actionItemIds: summaryDraft.nextSteps.map(() => "action-" + randomUUID()),
          reviewedFactIds: summaryDraft.reviewedFactIds,
          reviewedObservationIds: summaryDraft.reviewedObservationIds,
          reviewedAssumptionIds: summaryDraft.reviewedAssumptionIds,
          confirmedAt: now
        };
        const actionItems = summary.nextSteps.map((text, index) => ({
          actionItemId: summary.actionItemIds[index],
          planId: draft.plan.planId,
          reviewSessionId,
          text,
          goalIds: nextStepGoalIds[index],
          dueDate: null,
          status: "open",
          createdAt: now,
          updatedAt: now,
          completedAt: null,
          statusHistory: [{ status: "open", changedAt: now }]
        }));
        draft.planning.actionItems.push(...actionItems);
        review.status = "completed";
        review.completedAt = now;
        review.endRevisionId = draft.plan.activeRevisionId;
        review.goalDiscoveryStateAtEnd = draft.plan.goalDiscoveryState;
        review.summary = summary;
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "confirm-review-summary", entityType: "review_session", entityId: reviewSessionId, committedAt: now });
        draft.planning.receipts.push(receipt);
        return { status: "ok", reviewSession: review, receipt, replayed: false };
      });
    },
    async updateActionItemStatus({ actionItemId, status, expectedUpdatedAt, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) {
          if (prior.command !== "update-action-item-status" || prior.entityType !== "action_item" || prior.payloadHash !== payloadHash) {
            return { status: "idempotency_conflict", receipt: null };
          }
          return { status: "ok", actionItem: draft.planning.actionItems.find((item) => item.actionItemId === prior.entityId) ?? null, receipt: prior, replayed: true };
        }
        const item = draft.planning.actionItems.find((entry) => entry.actionItemId === actionItemId);
        if (!item) return { status: "not_found" };
        if (!boundedString(expectedUpdatedAt, 40) || item.updatedAt !== expectedUpdatedAt) return { status: "conflict", currentUpdatedAt: item.updatedAt };
        if (!ACTION_ITEM_STATUS_IDS.includes(status) ||
            !boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        if (status === item.status || !ACTION_ITEM_STATUS_TRANSITIONS[item.status]?.includes(status)) return { status: "invalid_transition" };
        const now = new Date(Math.max(Date.now(), Date.parse(item.updatedAt) + 1)).toISOString();
        item.status = status;
        item.updatedAt = now;
        item.completedAt = status === "completed" ? now : null;
        item.statusHistory.push({ status, changedAt: now });
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "update-action-item-status", entityType: "action_item", entityId: item.actionItemId, committedAt: now });
        draft.planning.receipts.push(receipt);
        return { status: "ok", actionItem: item, receipt, replayed: false };
      });
    },
    async cancelReviewSession({ reviewSessionId, idempotencyKey, payloadHash }) {
      return mutate((draft) => {
        const prior = draft.planning.receipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (prior) return prior.payloadHash === payloadHash
          ? { status: "ok", reviewSession: draft.planning.reviewSessions.find((item) => item.reviewSessionId === prior.entityId) ?? null, receipt: prior, replayed: true }
          : { status: "idempotency_conflict", receipt: null };
        const review = draft.planning.reviewSessions.find((item) => item.reviewSessionId === reviewSessionId);
        if (!review) return { status: "not_found" };
        if (review.status !== "open") return { status: "closed" };
        if (!boundedString(idempotencyKey, 200) || !boundedString(payloadHash, 4096)) return { status: "invalid" };
        review.status = "cancelled";
        review.endRevisionId = draft.plan.activeRevisionId;
        review.goalDiscoveryStateAtEnd = draft.plan.goalDiscoveryState;
        const now = new Date().toISOString();
        const receipt = makePlanningReceipt({ idempotencyKey, payloadHash, command: "cancel-review-session", entityType: "review_session", entityId: reviewSessionId, committedAt: now });
        draft.planning.receipts.push(receipt);
        return { status: "ok", reviewSession: review, receipt, replayed: false };
      });
    },
    async createBackup() {
      await writeQueue;
      const payload = clone(state);
      return {
        format: BACKUP_FORMAT,
        formatVersion: 2,
        createdAt: new Date().toISOString(),
        digest: digest(payload),
        payload
      };
    },
    previewBackup(backup) {
      if (
        !exactKeys(backup, ["format", "formatVersion", "createdAt", "digest", "payload"]) ||
        backup.format !== BACKUP_FORMAT || ![1, 2].includes(backup.formatVersion) ||
        !validIso(backup.createdAt) || !/^[a-f0-9]{64}$/u.test(backup.digest) ||
        !backup.payload || typeof backup.payload !== "object" ||
        backup.digest !== digest(backup.payload)
      ) {
        return { status: "invalid", message: "備份檔案格式或完整性檢查未通過。" };
      }
      const normalizedPayload = migrateStore(backup.payload) ?? backup.payload;
      try {
        assertStoreShape(normalizedPayload);
      } catch {
        return { status: "invalid", message: "備份資料版本或結構不受支援。" };
      }
      if (normalizedPayload.plan.planId !== state.plan.planId) {
        return { status: "invalid", message: "這份備份屬於另一個計劃；請先切換到該計劃再復原。" };
      }
      if (
        !Number.isInteger(normalizedPayload.plan.revisionNumber) ||
        normalizedPayload.plan.revisionNumber < 0 ||
        normalizedPayload.plan.revisionNumber !== normalizedPayload.revisions.length ||
        normalizedPayload.plan.activeRevisionId !== (normalizedPayload.revisions.at(-1)?.revisionId ?? null) ||
        normalizedPayload.revisions.some((revision, index) => revision.revisionNumber !== index + 1 || !revision.facts || typeof revision.facts !== "object")
      ) {
        return { status: "invalid", message: "備份中的計劃版本鏈未通過檢查。" };
      }
      return {
        status: "ok",
        expectedRevisionId: state.plan.activeRevisionId,
        currentRevisionNumber: state.plan.revisionNumber,
        incomingRevisionNumber: normalizedPayload.plan.revisionNumber,
        factCount: Object.keys(normalizedPayload.revisions.at(-1)?.facts ?? {}).length,
        memberCount: normalizedPayload.revisions.at(-1)?.members.length ?? 0,
        receiptCount: normalizedPayload.receipts.length,
        scenarioCount: normalizedPayload.scenarios.length,
        actualObservationCount: normalizedPayload.actualObservations.length,
        financialFactCount: normalizedPayload.planning.financialFacts.filter((fact) => fact.status === "saved").length,
        goalCount: normalizedPayload.planning.goals.length,
        reviewSessionCount: normalizedPayload.planning.reviewSessions.length,
        financialItemCount: normalizedPayload.planning.financialItems.length,
        balanceObservationCount: normalizedPayload.planning.balanceObservations.length,
        projectionRunCount: normalizedPayload.planning.projectionRuns.length,
        includesTranscript: false
      };
    },
    async restoreBackup({ backup, expectedRevisionId, idempotencyKey }) {
      const operation = writeQueue.then(async () => {
        const priorReceipt = state.restoreReceipts.find((receipt) => receipt.idempotencyKey === idempotencyKey);
        if (priorReceipt) return { status: "ok", receipt: priorReceipt, replayed: true };
        const preview = this.previewBackup(backup);
        if (preview.status !== "ok") return { status: "invalid" };
        if (state.plan.activeRevisionId !== expectedRevisionId) {
          return { status: "conflict", activeRevisionId: state.plan.activeRevisionId };
        }
        const restored = clone(migrateStore(backup.payload) ?? backup.payload);
        restored.restoreReceipts ??= [];
        const receipt = {
          restoreReceiptId: "restore-" + randomUUID(),
          idempotencyKey,
          committedAt: new Date().toISOString(),
          incomingRevisionId: restored.plan.activeRevisionId,
          previousRevisionId: state.plan.activeRevisionId
        };
        restored.restoreReceipts.push(receipt);
        await persist(restored);
        state = restored;
        return { status: "ok", receipt };
      });
      writeQueue = operation.catch(() => undefined);
      return operation;
    }
  };
}
