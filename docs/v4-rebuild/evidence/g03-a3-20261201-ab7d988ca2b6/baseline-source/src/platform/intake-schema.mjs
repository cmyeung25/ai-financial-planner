import { FINANCIAL_FIELD_DEFINITION_BY_ID, FINANCIAL_FIELD_DICTIONARY } from "../domain/financial-field-dictionary.mjs";

export const BUDGET_FORM = Object.freeze({
  formId: "family-budget-v2",
  schemaVersion: "intake-family-budget-2",
  purpose: "初步計算搬屋、孩子照顧和教育費後每月還剩多少",
  actions: ["submit_partial", "mark_unknown", "skip"],
  fields: [
    {
      fieldId: "monthly_income",
      label: FINANCIAL_FIELD_DEFINITION_BY_ID.monthly_income.label,
      help: "填每月扣稅後的收入；不清楚可留空。",
      effectiveMonthHelp: "不清楚從哪個月開始，可留空。",
      requiredForAnalysis: true,
      allowEstimate: true
    },
    {
      fieldId: "current_rent",
      label: FINANCIAL_FIELD_DEFINITION_BY_ID.current_rent.label,
      help: "用來比較搬屋前後的租金。",
      effectiveMonthHelp: "不清楚從哪個月開始，可留空。",
      requiredForAnalysis: false,
      allowEstimate: true
    },
    {
      fieldId: "target_rent",
      label: FINANCIAL_FIELD_DEFINITION_BY_ID.target_rent.label,
      help: "還未找到合適的房子，可先填估算，之後再更正。",
      effectiveMonthHelp: "不清楚從哪個月開始，可留空。",
      requiredForAnalysis: true,
      allowEstimate: true
    },
    {
      fieldId: "monthly_commitments",
      label: FINANCIAL_FIELD_DEFINITION_BY_ID.monthly_commitments.label,
      help: "包括日常開支和還款；不包括租金、孩子照顧和教育費。",
      effectiveMonthHelp: "不清楚從哪個月開始，可留空。",
      requiredForAnalysis: true,
      allowEstimate: true
    },
    {
      fieldId: "care_education",
      label: FINANCIAL_FIELD_DEFINITION_BY_ID.care_education.label,
      help: "包括托兒費、興趣班和學費；不清楚可留空。",
      effectiveMonthHelp: "不清楚從哪個月開始，可留空。",
      requiredForAnalysis: true,
      allowEstimate: true
    }
  ]
});

export const FIELD_BY_ID = Object.freeze(Object.fromEntries(
  BUDGET_FORM.fields.map((field) => [field.fieldId, field])
));

export const BUDGET_FIELD_DICTIONARY = Object.freeze({
  ...FINANCIAL_FIELD_DICTIONARY,
  purpose: BUDGET_FORM.purpose,
  fields: Object.freeze(FINANCIAL_FIELD_DICTIONARY.fields.map((definition) => {
    const formField = FIELD_BY_ID[definition.fieldId];
    return Object.freeze({ ...definition, requiredForBudgetCandidate: formField.requiredForAnalysis, allowEstimate: formField.allowEstimate });
  }))
});

export const BUDGET_FIELD_DEFINITION_BY_ID = Object.freeze(Object.fromEntries(
  BUDGET_FIELD_DICTIONARY.fields.map((field) => [field.fieldId, field])
));

export const SCENARIO_FORM = Object.freeze({
  formId: "monthly-cashflow-scenario-v1",
  schemaVersion: "scenario-budget-changes-1",
  purpose: "設定新安排的每月租金或孩子照顧和教育費",
  fields: [
    {
      fieldId: "target_rent",
      label: "新安排的租金（每月）",
      help: "只填和目前不同的金額；留空就沿用目前金額。",
      effectiveMonthHelp: "不清楚從哪個月開始，可留空。"
    },
    {
      fieldId: "care_education",
      label: "新安排的孩子照顧和教育費（每月）",
      help: "只填和目前不同的金額；留空就沿用目前金額。",
      effectiveMonthHelp: "不清楚從哪個月開始，可留空。"
    }
  ]
});
