import { z } from "zod";

const definitions = [
  {
    fieldId: "monthly_income",
    label: "家庭每月收入（扣稅後）",
    meaning: "用戶明確提供的家庭每月扣稅後收入總額。",
    dataScope: "household",
    temporalBasis: "current",
    unit: "minor_currency_unit",
    currency: "HKD",
    cadence: "monthly",
    temporalRole: "current_household_flow"
  },
  {
    fieldId: "current_rent",
    label: "目前租金（每月）",
    meaning: "用戶明確提供的家庭目前每月租金。",
    dataScope: "household",
    temporalBasis: "current",
    unit: "minor_currency_unit",
    currency: "HKD",
    cadence: "monthly",
    temporalRole: "current_household_flow"
  },
  {
    fieldId: "target_rent",
    label: "搬屋後租金（每月）",
    meaning: "搬屋或租屋情境中的未來每月租金，不代表目前租金。",
    dataScope: "scenario",
    temporalBasis: "scenario",
    unit: "minor_currency_unit",
    currency: "HKD",
    cadence: "monthly",
    temporalRole: "scenario_input"
  },
  {
    fieldId: "monthly_commitments",
    label: "其他主要開支（每月）",
    meaning: "家庭每月其他主要開支，包括日常支出及還款；不包括租金和孩子照顧／教育費。",
    dataScope: "household",
    temporalBasis: "current",
    unit: "minor_currency_unit",
    currency: "HKD",
    cadence: "monthly",
    temporalRole: "current_household_flow"
  },
  {
    fieldId: "care_education",
    label: "孩子照顧和教育費（每月）",
    meaning: "家庭每月孩子照顧及教育支出。",
    dataScope: "household",
    temporalBasis: "current",
    unit: "minor_currency_unit",
    currency: "HKD",
    cadence: "monthly",
    temporalRole: "current_household_flow"
  }
].map((definition) => Object.freeze({ valueKind: "money", ...definition }));

export const FINANCIAL_FIELD_DICTIONARY = Object.freeze({
  dictionaryId: "northstar-monthly-budget-fields",
  version: "1.0.0",
  scope: "family-budget-v2",
  completeness: "narrow_demo_dictionary",
  fields: Object.freeze(definitions)
});

const financialItemDefinitions = Object.freeze([
  Object.freeze({
    fieldId: "current_flow_amount",
    label: "目前金額",
    meaning: "用戶明確提供或確認的單一收入或支出 FinancialItem 金額，按該 Fact 的 currency 和 cadence 解讀；資產或負債餘額應使用 BalanceObservation。",
    dataScope: "financial_item",
    temporalBasis: "current",
    unit: "minor_currency_unit",
    currency: "any",
    cadence: "variable",
    temporalRole: "current_item_flow",
    valueKind: "money",
    allowedFinancialItemKinds: Object.freeze(["income", "expense"])
  })
]);

export const FINANCIAL_ITEM_FIELD_DICTIONARY = Object.freeze({
  dictionaryId: "northstar-financial-item-fields",
  version: "1.0.0",
  scope: "financial_item_current",
  completeness: "foundational_field_set",
  purpose: "描述單一收入或支出項目的目前金額；不提供金融計算映射。",
  fields: financialItemDefinitions
});

export const FINANCIAL_FIELD_DICTIONARIES = Object.freeze([
  FINANCIAL_FIELD_DICTIONARY,
  FINANCIAL_ITEM_FIELD_DICTIONARY
]);

const dictionaryIdSchema = z.string().min(1).max(120).regex(/^[a-z0-9][a-z0-9._-]*$/u);
const fieldIdSchema = z.string().min(1).max(160).regex(/^[a-z0-9][a-z0-9._-]*$/u);
const identifierSchema = z.string().min(1).max(80).regex(/^[a-z][a-z0-9_]*$/u);

export const FINANCIAL_FIELD_DEFINITION_SCHEMA = z.object({
  fieldId: fieldIdSchema,
  label: z.string().min(1).max(120),
  meaning: z.string().min(1).max(600),
  dataScope: identifierSchema,
  temporalBasis: identifierSchema,
  unit: identifierSchema,
  currency: z.union([z.literal("any"), z.string().regex(/^[A-Z]{3}$/u)]),
  cadence: identifierSchema,
  temporalRole: identifierSchema,
  valueKind: identifierSchema,
  allowedFinancialItemKinds: z.array(z.enum(["income", "expense"])).min(1).optional()
}).strict().superRefine((field, context) => {
  if (field.dataScope === "financial_item" &&
      (!field.allowedFinancialItemKinds || field.temporalRole !== "current_item_flow")) {
    context.addIssue({ code: "custom", message: "financial_item fields require supported item kinds and current_item_flow role" });
  }
  if (field.dataScope !== "financial_item" && field.allowedFinancialItemKinds !== undefined) {
    context.addIssue({ code: "custom", message: "allowedFinancialItemKinds only applies to financial_item fields" });
  }
  if (field.dataScope === "scenario" &&
      (field.temporalBasis !== "scenario" || field.temporalRole !== "scenario_input")) {
    context.addIssue({ code: "custom", message: "scenario fields must use scenario basis and role" });
  }
  if (field.dataScope === "household" &&
      (field.temporalBasis !== "current" || field.temporalRole !== "current_household_flow")) {
    context.addIssue({ code: "custom", message: "household flow fields must use current basis and role" });
  }
});

export const FINANCIAL_FIELD_DICTIONARY_SCHEMA = z.object({
  dictionaryId: dictionaryIdSchema,
  version: z.string().regex(/^\d+\.\d+\.\d+$/u),
  scope: z.string().min(1).max(80).regex(/^[a-z0-9][a-z0-9_-]*$/u),
  completeness: identifierSchema,
  purpose: z.string().min(1).max(500).optional(),
  fields: z.array(FINANCIAL_FIELD_DEFINITION_SCHEMA).min(1).max(500)
}).strict().superRefine((dictionary, context) => {
  const fieldIds = dictionary.fields.map((field) => field.fieldId);
  if (new Set(fieldIds).size !== fieldIds.length) {
    context.addIssue({ code: "custom", path: ["fields"], message: "field IDs must be unique within a dictionary version" });
  }
});

export function validateFinancialFieldDictionaries(dictionaries) {
  if (!Array.isArray(dictionaries)) throw new TypeError("Financial field dictionaries must be an array.");
  const parsed = dictionaries.map((dictionary) => FINANCIAL_FIELD_DICTIONARY_SCHEMA.parse(dictionary));
  const dictionaryVersions = parsed.map((dictionary) => dictionary.dictionaryId + "@" + dictionary.version);
  const fieldIds = parsed.flatMap((dictionary) => dictionary.fields.map((field) => field.fieldId));
  if (new Set(dictionaryVersions).size !== dictionaryVersions.length) {
    throw new Error("Financial field dictionary ID/version pairs must be unique.");
  }
  if (new Set(fieldIds).size !== fieldIds.length) {
    throw new Error("Financial field IDs must be unique across the active dictionaries.");
  }
  return parsed;
}

const definitionsById = Object.create(null);
for (const definition of definitions) definitionsById[definition.fieldId] = definition;
for (const definition of financialItemDefinitions) definitionsById[definition.fieldId] = definition;

export const FINANCIAL_FIELD_DEFINITION_BY_ID = Object.freeze(definitionsById);
export const MONTHLY_BUDGET_FIELD_IDS = Object.freeze(definitions.map((definition) => definition.fieldId));

validateFinancialFieldDictionaries(FINANCIAL_FIELD_DICTIONARIES);

export function classifyFinancialFactField(fact, { financialItemKind = null, financialItemStatus = null } = {}) {
  const definition = fact && Object.hasOwn(FINANCIAL_FIELD_DEFINITION_BY_ID, fact.fieldId)
    ? FINANCIAL_FIELD_DEFINITION_BY_ID[fact.fieldId]
    : null;
  if (!definition) return "unregistered";
  if (definition.temporalRole === "scenario_input") return "scenario_input_only";
  const itemScopeMatches = definition.dataScope === "financial_item"
    ? typeof fact.financialItemId === "string"
    : (fact.subjectId ?? null) === null && (fact.financialItemId ?? null) === null;
  const itemDefinitionMatches = definition.dataScope !== "financial_item" ||
    (financialItemKind === null || definition.allowedFinancialItemKinds.includes(financialItemKind)) &&
    (financialItemStatus === null || financialItemStatus === "active");
  const currencyMatches = definition.currency === "any"
    ? typeof fact.currency === "string" && /^[A-Z]{3}$/u.test(fact.currency)
    : fact.currency === definition.currency;
  const cadenceMatches = definition.cadence === "variable"
    ? ["one_time", "weekly", "monthly", "quarterly", "yearly"].includes(fact.cadence)
    : fact.cadence === definition.cadence;
  if (!itemScopeMatches || !itemDefinitionMatches || fact.temporalBasis !== definition.temporalBasis || fact.unit !== definition.unit ||
      !currencyMatches || !cadenceMatches) return "definition_mismatch";
  return definition.dataScope === "financial_item" ? "financial_item_field" : "budget_field";
}

export function financialFactFieldWriteAllowed(fact) {
  return ["unregistered", "budget_field", "financial_item_field"].includes(classifyFinancialFactField(fact));
}
