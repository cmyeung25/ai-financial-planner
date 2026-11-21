import test from "node:test";
import assert from "node:assert/strict";
import {
  FINANCIAL_FIELD_DEFINITION_SCHEMA,
  FINANCIAL_FIELD_DICTIONARIES,
  FINANCIAL_FIELD_DICTIONARY_SCHEMA,
  FINANCIAL_FIELD_DICTIONARY,
  FINANCIAL_ITEM_FIELD_DICTIONARY,
  validateFinancialFieldDictionaries
} from "../src/domain/financial-field-dictionary.mjs";

test("the current financial field dictionaries satisfy their versioned structure", () => {
  assert.equal(FINANCIAL_FIELD_DICTIONARIES.length, 2);
  assert.deepEqual(FINANCIAL_FIELD_DICTIONARIES.map((dictionary) => dictionary.dictionaryId), [
    "northstar-monthly-budget-fields",
    "northstar-financial-item-fields"
  ]);
  assert.equal(FINANCIAL_FIELD_DICTIONARY_SCHEMA.parse(FINANCIAL_FIELD_DICTIONARY).version, "1.0.0");
  assert.equal(FINANCIAL_FIELD_DICTIONARY_SCHEMA.parse(FINANCIAL_ITEM_FIELD_DICTIONARY).version, "1.0.0");
  assert.deepEqual(FINANCIAL_FIELD_DICTIONARY.fields.map((field) => field.fieldId), [
    "monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"
  ]);
  assert.deepEqual(FINANCIAL_ITEM_FIELD_DICTIONARY.fields[0].allowedFinancialItemKinds, ["income", "expense"]);
});

test("field dictionary contracts reject duplicate IDs and inconsistent scope semantics", () => {
  const budget = structuredClone(FINANCIAL_FIELD_DICTIONARY);
  budget.fields.push({ ...budget.fields[0], label: "Duplicate field" });
  assert.equal(FINANCIAL_FIELD_DICTIONARY_SCHEMA.safeParse(budget).success, false);

  const itemField = structuredClone(FINANCIAL_ITEM_FIELD_DICTIONARY.fields[0]);
  itemField.temporalRole = "scenario_input";
  assert.equal(FINANCIAL_FIELD_DEFINITION_SCHEMA.safeParse(itemField).success, false);

  const scenarioField = structuredClone(FINANCIAL_FIELD_DICTIONARY.fields.find((field) => field.dataScope === "scenario"));
  scenarioField.temporalBasis = "current";
  assert.equal(FINANCIAL_FIELD_DEFINITION_SCHEMA.safeParse(scenarioField).success, false);

  const dictionaries = structuredClone(FINANCIAL_FIELD_DICTIONARIES);
  dictionaries[1].fields[0].fieldId = dictionaries[0].fields[0].fieldId;
  assert.throws(() => validateFinancialFieldDictionaries(dictionaries), /unique across the active dictionaries/u);

  const duplicateVersion = structuredClone(FINANCIAL_FIELD_DICTIONARIES);
  duplicateVersion[1].dictionaryId = duplicateVersion[0].dictionaryId;
  duplicateVersion[1].version = duplicateVersion[0].version;
  assert.throws(() => validateFinancialFieldDictionaries(duplicateVersion), /ID\/version pairs must be unique/u);
});
