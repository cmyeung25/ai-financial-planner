import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMessage, phaseMessages } from "../src/advisor/local-model.mjs";

const coverage = {
  type: "budget-coverage",
  fields: [{ fieldId: "monthly_income", label: "家庭每月實收收入", status: "provided" }],
  actualCashObservations: { count: 0, status: "not_recorded" }
};
const revision = {
  type: "revision-summary",
  revision: { fields: [
    { fieldId: "monthly_income", status: "provided", amountCents: "9200000", certainty: "confirmed" },
    { fieldId: "monthly_commitments", status: "provided", amountCents: "3600000", certainty: "estimate" }
  ] }
};
const toolResults = [
  { capabilityId: "planning.get_coverage", result: coverage },
  { capabilityId: "plan.get_revision", result: revision }
];

test("saved-value questions can use a revision result even when coverage was also queried", () => {
  const response = normalizeMessage({
    content: "目前已保存的家庭收入是 HK$92,000，其他主要開支是 HK$36,000。"
  }, "explain_tool_result", {
    text: "請列出已保存的金額。",
    toolResult: { result: revision },
    toolResults
  });
  assert.equal(response.type, "final");
  assert.match(response.message, /HK\$92,000/u);
  assert.match(response.message, /HK\$36,000/u);
  assert.doesNotMatch(response.message, /尚未提供/u);
});

test("revision fallback states the saved amounts without confidence labels", () => {
  const response = normalizeMessage({ content: "" }, "explain_tool_result", {
    text: "核對已保存的金額。",
    toolResult: { result: revision },
    toolResults
  });
  assert.match(response.message, /家庭每月收入（扣稅後）：HK\$92,000/u);
  assert.match(response.message, /其他主要開支（每月）：HK\$36,000/u);
  assert.doesNotMatch(response.message, /已確認|估算/u);
});

test("revision fallback reports saved current-state FinancialFacts instead of claiming no changes", () => {
  const financialFactRevision = {
    type: "revision-summary",
    revision: {
      fields: [],
      financialFacts: [{
        fieldId: "as_is_cash_on_hand",
        value: "2450000",
        unit: "currency_amount",
        currency: "HKD",
        cadence: null,
        status: "saved"
      }]
    }
  };
  const response = normalizeMessage({ content: "" }, "explain_tool_result", {
    text: "是港幣。",
    toolResult: { result: financialFactRevision }
  });
  assert.equal(response.type, "final");
  assert.equal(response.message, "目前版本已記錄：現有手頭現金：2,450,000 HKD。");
  assert.doesNotMatch(response.message, /沒有每月收支資料|沒有作出更改|只查看資料/u);
});

test("revision fallback formats minor-unit FinancialFacts and preserves their field labels", () => {
  const financialFactRevision = {
    type: "revision-summary",
    revision: {
      fields: [],
      financialFacts: [{
        fieldId: "monthly_income",
        value: "9200000",
        unit: "minor_currency_unit",
        currency: "HKD",
        cadence: "monthly",
        fieldInterpretation: { definition: { label: "家庭每月實收收入" } },
        status: "saved"
      }]
    }
  };
  const response = normalizeMessage({ content: "" }, "explain_tool_result", {
    text: "請查看現有記錄。",
    toolResult: { result: financialFactRevision }
  });
  assert.equal(response.message, "目前版本已記錄：家庭每月實收收入：92,000 HKD。");
});

test("form fallback acknowledges a saved cash currency clarification", () => {
  const savedFact = {
    type: "financial-fact-save",
    status: "ok",
    fact: {
      fieldId: "as_is_cash_on_hand",
      value: "2450000",
      unit: "currency_amount",
      currency: "HKD",
      status: "saved"
    }
  };
  const response = normalizeMessage({ content: "" }, "explain_form", {
    text: "是港幣。",
    toolResult: { result: { type: "capability-error", message: "表格未能顯示。" } },
    toolResults: [{ name: "financial_facts.prepare", value: { status: "ok", result: savedFact } }]
  });
  assert.equal(response.type, "final");
  assert.match(response.message, /現金資料已標示為港幣/u);
  assert.match(response.message, /下一步可以整理每月家庭開支/u);
  assert.doesNotMatch(response.message, /未能確認表格是否已顯示|沒有記錄/u);
});

test("successful current-state saves keep currency clarifications moving to the next intake step", () => {
  const savedFact = {
    type: "financial-fact-save",
    status: "ok",
    fact: {
      fieldId: "as_is_cash_on_hand",
      value: "2450000",
      unit: "currency_amount",
      currency: "HKD",
      status: "saved"
    }
  };
  const response = normalizeMessage({ content: "收到，港幣已記錄在這筆現金資料中。" }, "explain_tool_result", {
    text: "是港幣。",
    toolResult: { result: savedFact },
    toolResults: [{ name: "financial_facts.prepare", value: { status: "ok", result: savedFact } }]
  });
  assert.equal(response.type, "final");
  assert.match(response.message, /每月主要開支/u);
  assert.match(response.message, /先說總額也可以/u);
  assert.doesNotMatch(response.message, /沒有作出更改|沒有保存資料/u);
});

test("mixed-currency receipt asks only for the currency of the fact that is missing one", () => {
  const savedFacts = [
    { fieldId: "as_is_monthly_income_self", value: "52000", unit: "currency_amount", currency: "HKD", cadence: "monthly", status: "saved" },
    { fieldId: "as_is_monthly_income_partner", value: "4600", unit: "currency_amount", currency: "USD", cadence: "monthly", status: "saved" },
    { fieldId: "as_is_cash_on_hand", value: "380000", unit: "currency_amount", currency: null, cadence: null, status: "saved" }
  ];
  const savedBatch = { type: "financial-fact-batch-save", status: "ok", facts: savedFacts };
  const response = normalizeMessage({ content: "已記錄。" }, "explain_tool_result", {
    text: "本人每月港幣 52,000，太太每月美元 4,600，現金 380,000。",
    toolResult: { result: savedBatch },
    toolResults: [{ name: "financial_facts.prepare_batch", value: { status: "ok", result: savedBatch } }]
  });
  assert.match(response.message, /現有手頭現金的幣別未提供；這筆金額是港幣嗎/u);
  assert.doesNotMatch(response.message, /這些金額都是港幣嗎/u);
  assert.doesNotMatch(response.message, /伴侶每月收入的幣別未提供/u);
});

test("a receipt combines all successful financial-fact saves made while answering one clarification", () => {
  const cash = { fieldId: "as_is_cash_on_hand", value: "380000", unit: "currency_amount", currency: "HKD", cadence: null, status: "saved" };
  const incomes = [
    { fieldId: "as_is_monthly_income_self", value: "52000", unit: "currency_amount", currency: "HKD", cadence: "monthly", status: "saved" },
    { fieldId: "as_is_monthly_income_partner", value: "4600", unit: "currency_amount", currency: "USD", cadence: "monthly", status: "saved" }
  ];
  const firstSave = { type: "financial-fact-save", status: "ok", fact: cash };
  const secondSave = { type: "financial-fact-batch-save", status: "ok", facts: incomes };
  const response = normalizeMessage({ content: "已記錄收入。" }, "explain_tool_result", {
    text: "只有手頭現金 380,000 是港幣；太太收入仍是美元 4,600。",
    toolResult: { result: secondSave },
    toolResults: [
      { name: "financial_facts.prepare", value: { status: "ok", result: firstSave } },
      { name: "financial_facts.prepare_batch", value: { status: "ok", result: secondSave } }
    ]
  });
  assert.match(response.message, /現有手頭現金：380,000 HKD/u);
  assert.match(response.message, /本人每月收入：52,000 HKD/u);
  assert.match(response.message, /伴侶每月收入：4,600 USD/u);
  assert.match(response.message, /現金只按你提供的範圍記錄/u);
});

test("a reply after combined saves acknowledges monthly budgets and does not ask for them again", () => {
  const annualTravel = {
    fieldId: "as_is_annual_travel_budget", value: "72000", unit: "currency_amount",
    currency: "HKD", cadence: "yearly", status: "saved"
  };
  const response = normalizeMessage({ content: "請再提供每月開支總額。" }, "explain_tool_result", {
    text: "是，全部都是港幣；每月六項是預算，旅遊是每年預算。",
    toolResult: { result: { type: "monthly-cashflow-save", status: "saved", savedCount: 6 } },
    toolResults: [
      { capabilityId: "financial_facts.prepare_batch", result: { type: "financial-fact-batch-save", status: "ok", facts: [annualTravel] } },
      { capabilityId: "cashflow.record_monthly_budget_batch", result: {
        type: "monthly-cashflow-save", status: "saved", savedCount: 6,
        records: [{ label: "家用及家庭開支" }, { label: "住屋" }]
      } }
    ]
  });
  assert.match(response.message, /月度分類預算已記錄/u);
  assert.match(response.message, /年度旅遊預算也已按 HKD 記錄，週期保留為每年/u);
  assert.doesNotMatch(response.message, /再提供每月開支|整理每月家庭開支|分類之後再分/u);
});

test("a reply after combined saves directly clarifies missing annual travel currency", () => {
  const annualTravel = {
    fieldId: "as_is_annual_travel_budget", value: "150000", unit: "currency_amount",
    currency: null, cadence: "yearly", status: "saved"
  };
  const response = normalizeMessage({ content: "收到，旅遊預算已經記錄。" }, "explain_tool_result", {
    text: "每月六項是預算，另外每年預留 150,000 作家庭旅遊。",
    toolResult: { result: { type: "monthly-cashflow-save", status: "saved", savedCount: 6 } },
    toolResults: [
      { capabilityId: "financial_facts.prepare_batch", result: { type: "financial-fact-batch-save", status: "ok", facts: [annualTravel] } },
      { capabilityId: "cashflow.record_monthly_budget_batch", result: {
        type: "monthly-cashflow-save", status: "saved", savedCount: 6,
        records: [{ label: "家用及家庭開支" }, { label: "住屋" }]
      } }
    ]
  });
  assert.match(response.message, /月度分類預算已記錄/u);
  assert.match(response.message, /年度旅遊預算已記錄，但幣別仍未保存/u);
  assert.match(response.message, /這筆年度旅遊預算是港幣嗎？/u);
  assert.doesNotMatch(response.message, /下一步可以整理其他家庭資產/u);
});

test("advisor prompt tells the model to answer saved-value questions without confidence labels", () => {
  const messages = phaseMessages({
    phase: "explain_tool_result",
    text: "請列出已保存的金額。",
    toolResult: { result: revision },
    toolResults: toolResults.map((item) => ({ name: item.capabilityId, value: { status: "ok", result: item.result } }))
  });
  assert.equal(messages.some((item) => item.role === "system" && item.content.includes("HK$92,000")), true);
  assert.equal(messages.some((item) => item.role === "system" && item.content.includes("without assigning confidence labels")), true);
});
