import { z } from "zod";
import planningCoverageJsonSchema from "../../docs/v4-rebuild/schemas/planning-coverage.schema.json" with { type: "json" };
import { REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA } from "./registered-financial-fact-inventory.mjs";

const schemaForZod = structuredClone(planningCoverageJsonSchema);
schemaForZod.$defs.financialProfile.properties.registeredFinancialFactFieldInventory = true;

const planningCoverageShape = z.fromJSONSchema(schemaForZod, { defaultTarget: "draft-2020-12" });

export function parsePlanningCoverageResult(value) {
  const parsed = planningCoverageShape.safeParse(value);
  if (!parsed.success) {
    const issueSummary = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "$"}: ${issue.message}`)
      .join("; ");
    throw new TypeError(`planning.get_coverage result does not match its versioned JSON Schema (${issueSummary}).`);
  }
  const inventory = REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA.safeParse(
    parsed.data.financialProfile.registeredFinancialFactFieldInventory
  );
  if (!inventory.success) {
    throw new TypeError("planning.get_coverage registered field inventory is invalid.");
  }
  return {
    ...parsed.data,
    financialProfile: {
      ...parsed.data.financialProfile,
      registeredFinancialFactFieldInventory: inventory.data
    }
  };
}
