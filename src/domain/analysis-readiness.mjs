import { assessDeclaredValidityPeriod } from "./financial-data-validity.mjs";
import policyRegistrySource from "./financial-data-requirement-policy-registry.json" with { type: "json" };

const GOAL_CATEGORIES = new Set([
  "housing", "education", "retirement", "career", "caregiving", "emergency_reserve", "debt_reduction", "other", "unclassified"
]);
const POLICY_STATUSES = new Set(["draft", "pending_review", "approved", "rejected", "retired"]);
const CERTAINTY_VALUES = new Set(["confirmed", "estimate", "assumption"]);
const VALIDITY_VALUES = new Set(["within_declared_period", "no_declared_period"]);
const JURISDICTION_INDEPENDENT = "jurisdiction_independent";
const DATA_KINDS = new Set(["financial_fact", "financial_item", "balance_observation"]);
const ITEM_CATEGORIES_BY_KIND = Object.freeze({
  asset: new Set(["cash", "deposit", "investment", "property", "pension", "other", "unclassified"]),
  liability: new Set(["mortgage", "loan", "credit_card", "other", "unclassified"]),
  income: new Set(["salary", "business", "rental", "interest", "other", "unclassified"]),
  expense: new Set(["housing", "education", "care", "living", "insurance", "tax", "other", "unclassified"])
});

function validPolicyId(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9._-]{0,119}$/u.test(value);
}

function validFieldId(value) {
  return typeof value === "string" && value.length >= 1 && value.length <= 160 && /^[a-z0-9][a-z0-9._-]*$/u.test(value);
}

function validLabel(value) {
  return typeof value === "string" && value.trim() === value && value.length >= 1 && value.length <= 120 && !/[\u0000-\u001f\u007f]/u.test(value);
}

function validDateOrMonth(value) {
  if (typeof value !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12][0-9]|3[01]))?$/u.test(value)) return false;
  if (value.length === 7) return true;
  const parsed = Date.parse(value + "T00:00:00Z");
  return !Number.isNaN(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
}

function periodStart(value) {
  return value.length === 7 ? value + "-01" : value;
}

function periodEnd(value) {
  if (value.length !== 7) return value;
  const [year, month] = value.split("-").map(Number);
  const lastDate = new Date(0);
  lastDate.setUTCFullYear(year, month, 0);
  lastDate.setUTCHours(0, 0, 0, 0);
  return lastDate.toISOString().slice(0, 10);
}

function validTimestamp(value) {
  return typeof value === "string" && validDateOrMonth(value.slice(0, 10)) && value.length > 10 &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value) && !Number.isNaN(Date.parse(value));
}

function validApprovalEvidenceRef(value) {
  return typeof value === "string" && value.trim() === value && value.length >= 1 && value.length <= 180 && !/[\u0000-\u001f\u007f]/u.test(value);
}

function validJurisdiction(value) {
  return value === JURISDICTION_INDEPENDENT || typeof value === "string" && /^[A-Z]{2}$/u.test(value);
}

function validApproval(approval, status) {
  if (!approval || typeof approval !== "object" || Array.isArray(approval) ||
      Object.keys(approval).sort().join(",") !== "approvedAt,evidenceRef,reviewerRef") return false;
  if (status === "approved") return validPolicyId(approval.reviewerRef) && validTimestamp(approval.approvedAt) && validApprovalEvidenceRef(approval.evidenceRef);
  return approval.reviewerRef === null && approval.approvedAt === null && approval.evidenceRef === null;
}

function validFieldDictionaryRef(reference) {
  return reference && typeof reference === "object" && !Array.isArray(reference) &&
    Object.keys(reference).sort().join(",") === "dictionaryId,version" &&
    validPolicyId(reference.dictionaryId) && typeof reference.version === "string" && /^\d+\.\d+\.\d+$/u.test(reference.version);
}

function validRequirement(requirement) {
  if (!requirement || typeof requirement !== "object" || Array.isArray(requirement)) return false;
  const expectedKeys = ["requirementId", "label", "requiredness", "minimumCount", "dataKind", "selector", "acceptedCertainty", "acceptedValidityStatuses"];
  if (Object.keys(requirement).sort().join(",") !== expectedKeys.sort().join(",") ||
      !validPolicyId(requirement.requirementId) || !validLabel(requirement.label) || !DATA_KINDS.has(requirement.dataKind) ||
      !["required", "optional"].includes(requirement.requiredness) ||
      !Number.isInteger(requirement.minimumCount) || requirement.minimumCount < 1 || requirement.minimumCount > 100 ||
      !Array.isArray(requirement.acceptedCertainty) ||
      new Set(requirement.acceptedCertainty).size !== requirement.acceptedCertainty.length ||
      requirement.acceptedCertainty.some((certainty) => !CERTAINTY_VALUES.has(certainty)) ||
      !Array.isArray(requirement.acceptedValidityStatuses) ||
      new Set(requirement.acceptedValidityStatuses).size !== requirement.acceptedValidityStatuses.length ||
      requirement.acceptedValidityStatuses.some((status) => !VALIDITY_VALUES.has(status))) return false;
  if (!requirement.selector || typeof requirement.selector !== "object" || Array.isArray(requirement.selector)) return false;
  if (requirement.dataKind === "financial_fact") {
    return Object.keys(requirement.selector).sort().join(",") === "fieldId,scopeMode" && validFieldId(requirement.selector.fieldId) &&
      ["plan_only", "any_scope"].includes(requirement.selector.scopeMode) && requirement.acceptedCertainty.length > 0 &&
      requirement.acceptedValidityStatuses.length > 0;
  }
  if (Object.keys(requirement.selector).sort().join(",") !== "category,kind" ||
      !Object.hasOwn(ITEM_CATEGORIES_BY_KIND, requirement.selector.kind) ||
      !ITEM_CATEGORIES_BY_KIND[requirement.selector.kind].has(requirement.selector.category)) return false;
  if (requirement.dataKind === "balance_observation") {
    return ["asset", "liability"].includes(requirement.selector.kind) && requirement.acceptedCertainty.length > 0 &&
      requirement.acceptedValidityStatuses.length === 0;
  }
  return requirement.acceptedCertainty.length === 0 && requirement.acceptedValidityStatuses.length === 0;
}

export function validateFinancialDataRequirementPolicy(policy) {
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) return false;
  const expectedKeys = ["policyId", "version", "status", "scope", "fieldDictionary", "jurisdiction", "effectivePeriod", "approval", "requirements"];
  const scopeKeys = Object.keys(policy.scope ?? {}).sort().join(",");
  const validScope = policy.scope?.kind === "holistic_review"
    ? scopeKeys === "kind"
    : policy.scope?.kind === "goal_category" && scopeKeys === "goalCategory,kind" && GOAL_CATEGORIES.has(policy.scope.goalCategory);
  if (Object.keys(policy).sort().join(",") !== expectedKeys.sort().join(",") ||
      !validPolicyId(policy.policyId) || typeof policy.version !== "string" || !/^\d+\.\d+\.\d+$/u.test(policy.version) ||
      !POLICY_STATUSES.has(policy.status) || !policy.scope || typeof policy.scope !== "object" || Array.isArray(policy.scope) || !validScope ||
      !(policy.fieldDictionary === null || validFieldDictionaryRef(policy.fieldDictionary)) || !validJurisdiction(policy.jurisdiction) ||
      !policy.effectivePeriod || typeof policy.effectivePeriod !== "object" || Array.isArray(policy.effectivePeriod) ||
      Object.keys(policy.effectivePeriod).sort().join(",") !== "validFrom,validTo" || !validDateOrMonth(policy.effectivePeriod.validFrom) ||
      !(policy.effectivePeriod.validTo === null || validDateOrMonth(policy.effectivePeriod.validTo)) ||
      (policy.effectivePeriod.validTo !== null && periodStart(policy.effectivePeriod.validFrom) > periodEnd(policy.effectivePeriod.validTo)) ||
      !validApproval(policy.approval, policy.status) || !Array.isArray(policy.requirements) || policy.requirements.length === 0 ||
      policy.requirements.length > 100 || policy.requirements.some((requirement) => !validRequirement(requirement)) ||
      !policy.requirements.some((requirement) => requirement.requiredness === "required") ||
      (policy.requirements.some((requirement) => requirement.dataKind === "financial_fact") !== (policy.fieldDictionary !== null)) ||
      new Set(policy.requirements.map((requirement) => requirement.requirementId)).size !== policy.requirements.length) return false;
  return true;
}

export function validateFinancialDataRequirementPolicyRegistry(registry) {
  if (!registry || typeof registry !== "object" || Array.isArray(registry) ||
      Object.keys(registry).sort().join(",") !== "policies,registryId,registryVersion" ||
      registry.registryId !== "northstar-financial-data-requirement-policies" ||
      typeof registry.registryVersion !== "string" || !/^\d+\.\d+\.\d+$/u.test(registry.registryVersion) ||
      !Array.isArray(registry.policies) || registry.policies.length > 500 ||
      registry.policies.some((policy) => !validateFinancialDataRequirementPolicy(policy))) return false;
  const policyRevisions = registry.policies.map((policy) => policy.policyId + "@" + policy.version);
  return new Set(policyRevisions).size === policyRevisions.length;
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

const policyRegistry = structuredClone(policyRegistrySource);
if (!validateFinancialDataRequirementPolicyRegistry(policyRegistry)) {
  throw new TypeError("Financial data requirement policy registry is invalid.");
}

export const FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY = deepFreeze(policyRegistry);
export const FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_ID = FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY.registryId;
export const FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_VERSION = FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY.registryVersion;
export const FINANCIAL_DATA_REQUIREMENT_POLICIES = FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY.policies;

export function getFinancialDataRequirementPolicyRegistrySnapshot() {
  return structuredClone(FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY);
}

function validAssessmentScope(scope) {
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) return false;
  if (scope.kind === "holistic_review") return Object.keys(scope).length === 1;
  return scope.kind === "goal_category" && Object.keys(scope).sort().join(",") === "goalCategory,kind" && GOAL_CATEGORIES.has(scope.goalCategory);
}

function policyScopeMatches(policy, scope) {
  return policy.scope.kind === scope.kind && (scope.kind === "holistic_review" || policy.scope.goalCategory === scope.goalCategory);
}

function selectFinancialDataRequirementPolicy({ policies, scope, jurisdiction, asOfDate }) {
  if (!validAssessmentScope(scope)) return { policy: null, reasonCode: scope?.kind === "goal_category" ? "goal_category_unset" : "analysis_scope_invalid" };
  const scopePolicies = policies.filter((policy) => policyScopeMatches(policy, scope));
  const approvedScopePolicies = scopePolicies.filter((policy) => policy.status === "approved");
  if (!approvedScopePolicies.length) return { policy: null, reasonCode: scope.kind === "holistic_review" ? "no_approved_profile_readiness_policy" : "no_approved_goal_readiness_policy" };
  if (jurisdiction !== null && !validJurisdiction(jurisdiction)) return { policy: null, reasonCode: "invalid_jurisdiction_context" };
  const jurisdictionSpecific = jurisdiction === null ? [] : approvedScopePolicies.filter((policy) => policy.jurisdiction === jurisdiction);
  const jurisdictionIndependent = approvedScopePolicies.filter((policy) => policy.jurisdiction === JURISDICTION_INDEPENDENT);
  const approved = jurisdictionSpecific.length ? jurisdictionSpecific : jurisdictionIndependent;
  if (!approved.length) {
    return { policy: null, reasonCode: jurisdiction === null ? "jurisdiction_not_recorded" : "no_approved_policy_for_jurisdiction" };
  }
  const effective = approved.filter((policy) => assessDeclaredValidityPeriod(policy.effectivePeriod, asOfDate) === "within_declared_period");
  if (effective.length > 1) return { policy: null, reasonCode: "overlapping_approved_data_policies" };
  if (effective.length === 1) return { policy: effective[0], reasonCode: null };
  return { policy: null, reasonCode: "no_effective_approved_data_policy" };
}

function evidenceMatchesRequirement(evidence, requirement) {
  if (evidence.dataKind !== requirement.dataKind) return false;
  if (requirement.dataKind === "financial_fact") {
    return evidence.fieldId === requirement.selector.fieldId &&
      (requirement.selector.scopeMode === "any_scope" || evidence.scopeKind === "plan");
  }
  return evidence.kind === requirement.selector.kind && evidence.category === requirement.selector.category;
}

function classifyEvidence(evidence, requirement) {
  if (requirement.dataKind === "financial_fact") {
    if (evidence.certainty === "unknown" || evidence.valuePresent !== true) return { usable: false, status: "explicitly_unknown", validityStatus: evidence.validityStatus };
    if (!requirement.acceptedCertainty.includes(evidence.certainty)) return { usable: false, status: "certainty_not_accepted", validityStatus: evidence.validityStatus };
    if (!requirement.acceptedValidityStatuses.includes(evidence.validityStatus)) {
      return { usable: false, status: evidence.validityStatus === "no_declared_period" ? "validity_period_missing" : evidence.validityStatus, validityStatus: evidence.validityStatus };
    }
    return { usable: true, status: "provided", validityStatus: evidence.validityStatus, freshnessStatus: "not_assessed" };
  }
  if (requirement.dataKind === "balance_observation") {
    if (!requirement.acceptedCertainty.includes(evidence.certainty)) return { usable: false, status: "certainty_not_accepted", freshnessStatus: "not_assessed" };
    return { usable: true, status: "provided", freshnessStatus: "not_assessed" };
  }
  return { usable: true, status: "provided" };
}

function assessRequirement(requirement, evidence) {
  const matchingEvidence = evidence.filter((item) => evidenceMatchesRequirement(item, requirement));
  const classified = matchingEvidence.map((item) => ({ evidenceId: item.evidenceId, ...classifyEvidence(item, requirement) }));
  const usableEvidence = classified.filter((item) => item.usable);
  const status = usableEvidence.length >= requirement.minimumCount
    ? "provided"
    : matchingEvidence.length === 0
      ? "missing"
      : usableEvidence.length > 0
        ? "insufficient_count"
        : classified.some((item) => item.status === "not_yet_valid")
          ? "not_yet_valid"
          : classified.some((item) => item.status === "expired")
            ? "expired"
            : classified.some((item) => item.status === "validity_period_missing")
              ? "validity_period_missing"
              : classified.some((item) => item.status === "certainty_not_accepted")
                ? "certainty_not_accepted"
                : "explicitly_unknown";
  return {
    requirementId: requirement.requirementId,
    dataKind: requirement.dataKind,
    fieldId: requirement.dataKind === "financial_fact" ? requirement.selector.fieldId : null,
    label: requirement.label,
    requiredness: requirement.requiredness,
    status,
    minimumCount: requirement.minimumCount,
    matchingCount: matchingEvidence.length,
    usableCount: usableEvidence.length,
    evidenceIds: usableEvidence.map((item) => item.evidenceId),
    freshnessStatus: requirement.dataKind === "financial_item" ? null : "not_assessed",
    issueCounts: classified.reduce((counts, item) => {
      if (!item.usable) counts[item.status] = (counts[item.status] ?? 0) + 1;
      return counts;
    }, {})
  };
}

export function assessFinancialDataRequirementCoverage({ scope, jurisdiction = null, evidence, asOfDate, policies = FINANCIAL_DATA_REQUIREMENT_POLICIES, fieldDictionaries = [] }) {
  assessDeclaredValidityPeriod({ validFrom: null, validTo: null }, asOfDate);
  if (!Array.isArray(policies) || policies.some((policy) => !validateFinancialDataRequirementPolicy(policy))) {
    throw new TypeError("Financial data requirement policies must match the versioned policy contract.");
  }
  if (!Array.isArray(evidence)) throw new TypeError("Financial data evidence is required for input coverage.");
  if (!Array.isArray(fieldDictionaries)) throw new TypeError("Field dictionaries are required to resolve financial data requirements.");
  const selection = selectFinancialDataRequirementPolicy({ policies, scope, jurisdiction, asOfDate });
  if (!selection.policy) {
    return {
      status: "not_assessed",
      scope: validAssessmentScope(scope) ? structuredClone(scope) : null,
      policyId: null,
      policyVersion: null,
      reasonCode: selection.reasonCode,
      requirements: [],
      resultAuthority: "data_requirement_coverage_only"
    };
  }
  const factRequirements = selection.policy.requirements.filter((requirement) => requirement.dataKind === "financial_fact");
  let dictionary = null;
  if (factRequirements.length) {
    dictionary = fieldDictionaries.find((item) => item?.dictionaryId === selection.policy.fieldDictionary.dictionaryId &&
      item?.version === selection.policy.fieldDictionary.version);
    if (!dictionary || !Array.isArray(dictionary.fields)) {
      return {
        status: "not_assessed",
        scope: structuredClone(scope),
        policyId: selection.policy.policyId,
        policyVersion: selection.policy.version,
        reasonCode: "policy_field_dictionary_unavailable",
        requirements: [],
        resultAuthority: "data_requirement_coverage_only"
      };
    }
    const definitions = new Map(dictionary.fields.map((field) => [field.fieldId, field]));
    const policyFields = factRequirements.map((requirement) => definitions.get(requirement.selector.fieldId));
    if (policyFields.some((field) => !field)) {
      return {
        status: "not_assessed",
        scope: structuredClone(scope),
        policyId: selection.policy.policyId,
        policyVersion: selection.policy.version,
        reasonCode: "policy_field_not_registered",
        requirements: [],
        resultAuthority: "data_requirement_coverage_only"
      };
    }
    if (policyFields.some((field) => field.temporalRole === "scenario_input" || field.dataScope === "scenario")) {
      return {
        status: "not_assessed",
        scope: structuredClone(scope),
        policyId: selection.policy.policyId,
        policyVersion: selection.policy.version,
        reasonCode: "policy_field_not_current_fact",
        requirements: [],
        resultAuthority: "data_requirement_coverage_only"
      };
    }
  }
  const requirements = selection.policy.requirements.map((requirement) => assessRequirement(requirement, evidence));
  const requiredRequirements = requirements.filter((requirement) => requirement.requiredness === "required");
  return {
    status: requiredRequirements.every((requirement) => requirement.status === "provided") ? "required_inputs_satisfied" : "required_inputs_missing",
    scope: structuredClone(scope),
    policyId: selection.policy.policyId,
    policyVersion: selection.policy.version,
    fieldDictionary: structuredClone(selection.policy.fieldDictionary),
    reasonCode: null,
    requirements,
    resultAuthority: "data_requirement_coverage_only"
  };
}

export function assessGoalDataRequirementCoverage({ goalCategory, ...options }) {
  return assessFinancialDataRequirementCoverage({ ...options, scope: { kind: "goal_category", goalCategory } });
}

export function assessHolisticDataRequirementCoverage(options) {
  return assessFinancialDataRequirementCoverage({ ...options, scope: { kind: "holistic_review" } });
}
