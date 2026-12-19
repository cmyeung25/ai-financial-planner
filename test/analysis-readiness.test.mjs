import test from "node:test";
import assert from "node:assert/strict";
import {
  FINANCIAL_DATA_REQUIREMENT_POLICIES,
  FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY,
  FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_ID,
  FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_VERSION,
  assessFinancialDataRequirementCoverage,
  assessGoalDataRequirementCoverage,
  assessHolisticDataRequirementCoverage,
  getFinancialDataRequirementPolicyRegistrySnapshot,
  validateFinancialDataRequirementPolicyRegistry,
  validateFinancialDataRequirementPolicy
} from "../src/domain/analysis-readiness.mjs";
import { FINANCIAL_FIELD_DICTIONARIES, FINANCIAL_FIELD_DICTIONARY } from "../src/domain/financial-field-dictionary.mjs";

const AS_OF_DATE = "2026-11-19";

function factRequirement({ requirementId = "income", fieldId = "monthly_income", requiredness = "required", minimumCount = 1,
  scopeMode = "plan_only", acceptedValidityStatuses = ["within_declared_period", "no_declared_period"] } = {}) {
  return {
    requirementId, label: "每月收入", requiredness, minimumCount, dataKind: "financial_fact",
    selector: { fieldId, scopeMode }, acceptedValidityStatuses
  };
}

function itemRequirement({ requirementId = "mortgage", requiredness = "required", minimumCount = 1,
  dataKind = "financial_item", kind = "liability", category = "mortgage", acceptedValidityStatuses = [] } = {}) {
  return {
    requirementId, label: "按揭項目", requiredness, minimumCount, dataKind,
    selector: { kind, category }, acceptedValidityStatuses
  };
}

function policy({
  policyId = "synthetic-readiness", version = "1.0.0", status = "approved", scope = { kind: "holistic_review" },
  fieldDictionary = { dictionaryId: FINANCIAL_FIELD_DICTIONARY.dictionaryId, version: FINANCIAL_FIELD_DICTIONARY.version },
  jurisdiction = "HK", validFrom = "2026-01-01", validTo = null,
  requirements = [factRequirement()], reviewerRef = "synthetic-finance-reviewer", approvedAt = "2026-01-01T00:00:00Z",
  evidenceRef = "synthetic-policy-review"
} = {}) {
  return {
    policyId, version, status, scope, fieldDictionary, jurisdiction,
    effectivePeriod: { validFrom, validTo },
    approval: status === "approved" ? { reviewerRef, approvedAt, evidenceRef } : { reviewerRef: null, approvedAt: null, evidenceRef: null },
    requirements
  };
}

function factEvidence({ evidenceId = "fact-1", fieldId = "monthly_income", scopeKind = "plan",
  valuePresent = true, validityStatus = "within_declared_period" } = {}) {
  return { evidenceId, dataKind: "financial_fact", fieldId, scopeKind, valuePresent, validityStatus };
}

function assess({ policies, scope = { kind: "holistic_review" }, jurisdiction = "HK", evidence = [], fieldDictionaries = FINANCIAL_FIELD_DICTIONARIES } = {}) {
  return assessFinancialDataRequirementCoverage({ scope, jurisdiction, evidence, asOfDate: AS_OF_DATE, policies, fieldDictionaries });
}

test("an empty production registry keeps holistic and Goal readiness not assessed", () => {
  assert.deepEqual(FINANCIAL_DATA_REQUIREMENT_POLICIES, []);
  assert.equal(assessHolisticDataRequirementCoverage({ evidence: [], asOfDate: AS_OF_DATE }).reasonCode,
    "no_approved_profile_readiness_policy");
  assert.equal(assessGoalDataRequirementCoverage({ goalCategory: "retirement", evidence: [], asOfDate: AS_OF_DATE }).reasonCode,
    "no_approved_goal_readiness_policy");
});

test("the data-requirement registry is versioned, immutable at runtime, and rejects duplicate policy revisions", () => {
  assert.equal(FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_ID, "northstar-financial-data-requirement-policies");
  assert.equal(FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_VERSION, "1.1.0");
  assert.deepEqual(FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY, {
    registryId: FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_ID,
    registryVersion: FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_VERSION,
    policies: []
  });
  assert.equal(Object.isFrozen(FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY), true);
  assert.equal(Object.isFrozen(FINANCIAL_DATA_REQUIREMENT_POLICIES), true);
  const pending = policy({ policyId: "registry-synthetic-policy", status: "pending_review" });
  const registry = { registryId: FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_ID, registryVersion: "1.1.0", policies: [pending] };
  assert.equal(validateFinancialDataRequirementPolicyRegistry(registry), true);
  assert.equal(validateFinancialDataRequirementPolicyRegistry({ ...registry, policies: [pending, pending] }), false);
  assert.equal(validateFinancialDataRequirementPolicyRegistry({ ...registry, extra: true }), false);

  const snapshot = getFinancialDataRequirementPolicyRegistrySnapshot();
  snapshot.policies.push(pending);
  assert.deepEqual(FINANCIAL_DATA_REQUIREMENT_POLICIES, []);
});

test("policy contract distinguishes review states and rejects malformed or unapproved approval evidence", () => {
  const pending = policy({ status: "pending_review" });
  assert.equal(validateFinancialDataRequirementPolicy(pending), true);
  assert.equal(assess({ policies: [pending], evidence: [factEvidence()] }).status, "not_assessed");
  assert.equal(assess({ policies: [pending], evidence: [factEvidence()] }).reasonCode, "no_approved_profile_readiness_policy");

  const approvedWithoutReviewer = policy({ reviewerRef: "", evidenceRef: "" });
  assert.equal(validateFinancialDataRequirementPolicy(approvedWithoutReviewer), false);
  assert.throws(() => assess({ policies: [approvedWithoutReviewer] }), /versioned policy contract/u);
  assert.equal(validateFinancialDataRequirementPolicy({ ...pending, unexpected: true }), false);
});

test("policy selection honors exact scope, jurisdiction precedence, effective dates, and overlap rejection", () => {
  const independent = policy({ policyId: "independent", jurisdiction: "jurisdiction_independent" });
  const hongKong = policy({ policyId: "hong-kong", jurisdiction: "HK" });
  const selected = assess({ policies: [independent, hongKong], evidence: [factEvidence()] });
  assert.equal(selected.status, "required_inputs_satisfied");
  assert.equal(selected.policyId, "hong-kong");

  const independentOnly = assess({ policies: [independent], jurisdiction: null, evidence: [factEvidence()] });
  assert.equal(independentOnly.policyId, "independent");
  assert.equal(assess({ policies: [hongKong], jurisdiction: null }).reasonCode, "jurisdiction_not_recorded");
  assert.equal(assess({ policies: [policy({ validFrom: "2027-01-01" })] }).reasonCode, "no_effective_approved_data_policy");
  assert.equal(assess({ policies: [hongKong, policy({ policyId: "hk-overlap" })] }).reasonCode,
    "overlapping_approved_data_policies");
  assert.equal(assess({ policies: [hongKong], jurisdiction: "US" }).reasonCode, "no_approved_policy_for_jurisdiction");
  assert.equal(assess({ policies: [hongKong], jurisdiction: "not-a-country" }).reasonCode, "invalid_jurisdiction_context");
});

test("Fact requirements match field and scope, then classify unknown and declared period separately", () => {
  const selectedPolicy = policy({ requirements: [factRequirement({ acceptedValidityStatuses: ["within_declared_period"] })] });
  assert.equal(assess({ policies: [selectedPolicy], evidence: [] }).requirements[0].status, "missing");
  assert.equal(assess({ policies: [selectedPolicy], evidence: [factEvidence({ scopeKind: "scoped" })] }).requirements[0].status, "missing");
  assert.equal(assess({ policies: [selectedPolicy], evidence: [factEvidence({ fieldId: "current_rent" })] }).requirements[0].status, "missing");

  const unknown = assess({ policies: [selectedPolicy], evidence: [factEvidence({ valuePresent: false })] });
  assert.equal(unknown.status, "required_inputs_missing");
  assert.equal(unknown.requirements[0].status, "explicitly_unknown");
  const noPeriod = assess({ policies: [selectedPolicy], evidence: [factEvidence({ validityStatus: "no_declared_period" })] });
  assert.equal(noPeriod.requirements[0].status, "validity_period_missing");

  const provided = assess({ policies: [selectedPolicy], evidence: [factEvidence()] });
  assert.equal(provided.status, "required_inputs_satisfied");
  assert.equal(provided.requirements[0].freshnessStatus, "not_assessed");
  assert.equal(provided.resultAuthority, "data_requirement_coverage_only");
});

test("Fact requirements require the pinned dictionary version and cannot use scenario-only fields as current facts", () => {
  const missingDictionary = policy({
    requirements: [factRequirement({ fieldId: "unknown.registered.field" })]
  });
  assert.equal(assess({ policies: [missingDictionary] }).reasonCode, "policy_field_not_registered");

  const scenarioOnly = policy({ requirements: [factRequirement({ fieldId: "target_rent" })] });
  assert.equal(assess({ policies: [scenarioOnly] }).reasonCode, "policy_field_not_current_fact");

  const wrongDictionaryVersion = policy({
    fieldDictionary: { dictionaryId: FINANCIAL_FIELD_DICTIONARY.dictionaryId, version: "9.9.9" }
  });
  assert.equal(assess({ policies: [wrongDictionaryVersion] }).reasonCode, "policy_field_dictionary_unavailable");
});

test("item and balance requirements honor minimum counts, requiredness, and freshness limits", () => {
  const requirements = [
    itemRequirement({ minimumCount: 2 }),
    itemRequirement({ requirementId: "balance", dataKind: "balance_observation", minimumCount: 1 }),
    itemRequirement({ requirementId: "optional-cash", requiredness: "optional", kind: "asset", category: "cash" })
  ];
  const selectedPolicy = policy({ fieldDictionary: null, requirements });
  const mortgageItem = { evidenceId: "mortgage-1", dataKind: "financial_item", kind: "liability", category: "mortgage" };
  const mortgage2 = { ...mortgageItem, evidenceId: "mortgage-2" };
  const balance = { evidenceId: "balance-1", dataKind: "balance_observation", kind: "liability", category: "mortgage", freshnessStatus: "not_assessed" };

  const oneOfTwo = assess({ policies: [selectedPolicy], evidence: [mortgageItem, balance] });
  assert.equal(oneOfTwo.status, "required_inputs_missing");
  assert.equal(oneOfTwo.requirements[0].status, "insufficient_count");
  assert.equal(oneOfTwo.requirements[1].freshnessStatus, "not_assessed");
  const complete = assess({ policies: [selectedPolicy], evidence: [mortgageItem, mortgage2, balance] });
  assert.equal(complete.status, "required_inputs_satisfied");

  const missingBalance = assess({ policies: [selectedPolicy], evidence: [mortgageItem, mortgage2] });
  assert.equal(missingBalance.requirements[1].status, "missing");
  assert.equal(missingBalance.status, "required_inputs_missing");
});

test("Goal-category assessment does not borrow a policy from a different category", () => {
  const housingPolicy = policy({ scope: { kind: "goal_category", goalCategory: "housing" } });
  const assessment = assess({ policies: [housingPolicy], scope: { kind: "goal_category", goalCategory: "retirement" }, evidence: [factEvidence()] });
  assert.equal(assessment.status, "not_assessed");
  assert.equal(assessment.reasonCode, "no_approved_goal_readiness_policy");
});
