import { z } from "zod";
import { assessDeclaredValidityPeriod } from "./financial-data-validity.mjs";
import { FINANCIAL_FIELD_DICTIONARIES } from "./financial-field-dictionary.mjs";

export const REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA_VERSION = "1.0.0";

const nonNegativeCount = z.number().int().nonnegative();
const countRecord = z.object({
  within_declared_period: nonNegativeCount,
  expired: nonNegativeCount,
  not_yet_valid: nonNegativeCount,
  no_declared_period: nonNegativeCount
}).strict();
const certaintyRecord = z.object({
  confirmed: nonNegativeCount,
  estimate: nonNegativeCount,
  assumption: nonNegativeCount,
  unknown: nonNegativeCount
}).strict();

export const REGISTERED_FINANCIAL_FACT_FIELD_SCHEMA = z.object({
  fieldId: z.string().min(1).max(160).regex(/^[a-z0-9][a-z0-9._-]*$/u),
  label: z.string().min(1).max(120),
  meaning: z.string().min(1).max(600),
  dictionaryId: z.string().min(1).max(120),
  dictionaryVersion: z.string().regex(/^\d+\.\d+\.\d+$/u),
  dictionaryCompleteness: z.string().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/u),
  dataScope: z.string().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/u),
  temporalBasis: z.string().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/u),
  temporalRole: z.string().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/u),
  unit: z.string().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/u),
  currency: z.union([z.literal("any"), z.string().regex(/^[A-Z]{3}$/u)]),
  cadence: z.string().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/u),
  dataState: z.enum(["recorded", "explicitly_unknown", "mixed", "not_recorded", "scenario_only"]),
  savedFactCount: nonNegativeCount,
  certaintyCounts: certaintyRecord,
  declaredValidityCounts: countRecord,
  recordCollection: z.literal("planning.financialFacts"),
  calculationStatus: z.literal("not_mapped")
}).strict().superRefine((field, context) => {
  const certaintyCount = Object.values(field.certaintyCounts).reduce((sum, count) => sum + count, 0);
  const validityCount = Object.values(field.declaredValidityCounts).reduce((sum, count) => sum + count, 0);
  if (certaintyCount !== field.savedFactCount || validityCount !== field.savedFactCount) {
    context.addIssue({ code: "custom", message: "certainty and declared validity counts must match savedFactCount" });
  }
  const unknownCount = field.certaintyCounts.unknown;
  if (field.dataState === "not_recorded" && field.savedFactCount !== 0 ||
      field.dataState === "explicitly_unknown" && (field.savedFactCount < 1 || unknownCount !== field.savedFactCount) ||
      field.dataState === "recorded" && (field.savedFactCount < 1 || unknownCount !== 0) ||
      field.dataState === "mixed" && (unknownCount < 1 || unknownCount >= field.savedFactCount) ||
      field.dataState === "scenario_only" && field.temporalRole !== "scenario_input" ||
      field.dataState !== "scenario_only" && field.temporalRole === "scenario_input") {
    context.addIssue({ code: "custom", path: ["dataState"], message: "dataState must agree with saved certainty counts and temporal role" });
  }
});

export const REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA = z.object({
  schemaVersion: z.literal(REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA_VERSION),
  authority: z.literal("registered_field_record_inventory_only"),
  sourceCollection: z.literal("planning.financialFacts"),
  completenessAssessment: z.literal("not_assessed"),
  fields: z.array(REGISTERED_FINANCIAL_FACT_FIELD_SCHEMA).min(1)
}).strict().superRefine((inventory, context) => {
  const fieldIds = inventory.fields.map((field) => field.fieldId);
  if (new Set(fieldIds).size !== fieldIds.length) {
    context.addIssue({ code: "custom", path: ["fields"], message: "field IDs must be unique in the inventory" });
  }
});

export function buildRegisteredFinancialFactFieldInventory(financialFacts, asOfDate) {
  if (!Array.isArray(financialFacts)) throw new TypeError("FinancialFacts must be an array.");
  const savedFacts = financialFacts.filter((fact) => fact.status === "saved");
  const fields = FINANCIAL_FIELD_DICTIONARIES.flatMap((dictionary) => dictionary.fields.map((definition) => {
    const facts = savedFacts.filter((fact) => fact.fieldId === definition.fieldId);
    const certaintyCounts = { confirmed: 0, estimate: 0, assumption: 0, unknown: 0 };
    const declaredValidityCounts = { within_declared_period: 0, expired: 0, not_yet_valid: 0, no_declared_period: 0 };
    for (const fact of facts) {
      certaintyCounts[fact.certainty] += 1;
      declaredValidityCounts[assessDeclaredValidityPeriod(fact, asOfDate)] += 1;
    }
    const scenarioOnly = definition.temporalRole === "scenario_input";
    const unknownCount = certaintyCounts.unknown;
    const dataState = scenarioOnly ? "scenario_only" : facts.length === 0 ? "not_recorded" :
      unknownCount === facts.length ? "explicitly_unknown" : unknownCount > 0 ? "mixed" : "recorded";
    return {
      fieldId: definition.fieldId,
      label: definition.label,
      meaning: definition.meaning,
      dictionaryId: dictionary.dictionaryId,
      dictionaryVersion: dictionary.version,
      dictionaryCompleteness: dictionary.completeness,
      dataScope: definition.dataScope,
      temporalBasis: definition.temporalBasis,
      temporalRole: definition.temporalRole,
      unit: definition.unit,
      currency: definition.currency,
      cadence: definition.cadence,
      dataState,
      savedFactCount: facts.length,
      certaintyCounts,
      declaredValidityCounts,
      recordCollection: "planning.financialFacts",
      calculationStatus: "not_mapped"
    };
  }));
  return REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA.parse({
    schemaVersion: REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA_VERSION,
    authority: "registered_field_record_inventory_only",
    sourceCollection: "planning.financialFacts",
    completenessAssessment: "not_assessed",
    fields
  });
}
