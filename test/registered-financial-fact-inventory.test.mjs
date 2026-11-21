import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  buildRegisteredFinancialFactFieldInventory,
  REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA
} from "../src/domain/registered-financial-fact-inventory.mjs";

test("registered FinancialFact inventory has a versioned, explicit scope", () => {
  const inventory = buildRegisteredFinancialFactFieldInventory([], "2026-11-19");
  const jsonSchema = JSON.parse(readFileSync(fileURLToPath(new URL(
    "../docs/v4-rebuild/schemas/registered-financial-fact-field-inventory.schema.json", import.meta.url
  )), "utf8"));
  assert.equal(inventory.schemaVersion, "1.0.0");
  assert.equal(jsonSchema.properties.schemaVersion.const, inventory.schemaVersion);
  assert.equal(inventory.sourceCollection, "planning.financialFacts");
  assert.equal(inventory.authority, "registered_field_record_inventory_only");
  assert.ok(inventory.fields.some((field) => field.fieldId === "monthly_income" && field.dataState === "not_recorded"));
  assert.ok(inventory.fields.some((field) => field.fieldId === "target_rent" && field.dataState === "scenario_only"));
  assert.ok(inventory.fields.every((field) => field.calculationStatus === "not_mapped"));
  assert.ok(inventory.fields.every((field) => !Object.hasOwn(field, "value")));
});

test("registered FinancialFact inventory rejects inconsistent field states and counts", () => {
  const inventory = buildRegisteredFinancialFactFieldInventory([], "2026-11-19");
  const income = inventory.fields.find((field) => field.fieldId === "monthly_income");
  const recordedWithoutValue = structuredClone(inventory);
  Object.assign(recordedWithoutValue.fields.find((field) => field.fieldId === "monthly_income"), {
    dataState: "recorded", savedFactCount: 1,
    certaintyCounts: { confirmed: 1, estimate: 0, assumption: 0, unknown: 0 },
    declaredValidityCounts: { within_declared_period: 0, expired: 0, not_yet_valid: 0, no_declared_period: 1 }
  });
  assert.equal(REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA.safeParse(recordedWithoutValue).success, true);

  const impossibleUnknown = structuredClone(recordedWithoutValue);
  Object.assign(impossibleUnknown.fields.find((field) => field.fieldId === "monthly_income"), {
    dataState: "explicitly_unknown", certaintyCounts: { confirmed: 1, estimate: 0, assumption: 0, unknown: 0 }
  });
  assert.equal(REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA.safeParse(impossibleUnknown).success, false);

  const scenarioMismatch = structuredClone(inventory);
  Object.assign(scenarioMismatch.fields.find((field) => field.fieldId === "target_rent"), { dataState: "not_recorded" });
  assert.equal(REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA.safeParse(scenarioMismatch).success, false);

  const badTotals = structuredClone(recordedWithoutValue);
  badTotals.fields.find((field) => field.fieldId === "monthly_income").declaredValidityCounts.no_declared_period = 0;
  assert.equal(REGISTERED_FINANCIAL_FACT_FIELD_INVENTORY_SCHEMA.safeParse(badTotals).success, false);
  assert.equal(income.dataState, "not_recorded");
});
