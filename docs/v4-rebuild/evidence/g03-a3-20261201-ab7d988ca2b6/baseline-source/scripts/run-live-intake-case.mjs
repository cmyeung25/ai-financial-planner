import process from "node:process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseMoneyToCents } from "../src/domain/money.mjs";
import { diagnoseIntakeRun } from "../src/advisor/intake-observability.mjs";
import { combineIntakeCoverageReconciliations, evaluateIntakeCoverageManifest } from "../src/advisor/intake-coverage-reconciliation.mjs";

if (!process.argv.includes("--authorized-live-model")) {
  throw new Error("Pass --authorized-live-model only after approving live ChatGPT usage for synthetic cases.");
}

const BASE_URL = process.env.NORTHSTAR_BASE_URL ?? "http://northstar-v4.localhost:1377";
const CASES = {
  "INT-01": {
    input: "我每月薪金是 HKD 48,000。",
    expectedFacts: [{ fieldId: "as_is_monthly_income_self", value: "48000", currency: "HKD", cadence: "monthly" }],
    replyChecks: [{ turn: 0, name: "acknowledges recorded value", pass: (text) => /記錄|保存/u.test(text) }]
  },
  "INT-02": {
    input: "我每月月薪 HKD 48,000，伴侶每月月薪 HKD 32,000。",
    expectedFacts: [
      { fieldId: "as_is_monthly_income_self", value: "48000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_monthly_income_partner", value: "32000", currency: "HKD", cadence: "monthly" }
    ],
    replyChecks: [{ turn: 0, name: "acknowledges both incomes", pass: (text) => /48,?000/u.test(text) && /32,?000/u.test(text) }]
  },
  "INT-03": {
    input: "現在手頭大約有 1,200,000 現金。",
    followUps: ["港幣。"],
    expectedFacts: [{ fieldId: "as_is_cash_on_hand", value: "1200000", currency: "HKD", cadence: null }],
    replyChecks: [
      { turn: 0, name: "asks currency without repeating amount", pass: (text) => /港幣|HKD/u.test(text) },
      { turn: 1, name: "acknowledges currency update", pass: (text) => /港幣|HKD/u.test(text) }
    ]
  },
  "INT-04": {
    input: "家庭每月開支大約 HKD 44,000。",
    followUps: ["這是每月家庭開支預算總額，不是某一個分類。"],
    expectedFacts: [{ fieldId: "as_is_monthly_expenses_total", value: "44000", currency: "HKD", cadence: "monthly" }],
    expectedExpenseTotalPurpose: "budget",
    replyChecks: [
      { turn: 0, name: "clarifies budget versus actual", pass: (text) => /預算/u.test(text) && /實際/u.test(text) },
      { turn: 1, name: "acknowledges the saved uncategorized total without repeating or denying it", pass: (text) =>
        /(?:已記錄|已保存|記錄仍保留|仍保留|保留為未分類)/u.test(text) && /未分類/u.test(text) && /預算/u.test(text) &&
        !/(?:這筆|此筆|該筆|原先|原本)資料.{0,8}(?:未記錄|沒有保存|尚未保存)/u.test(text) &&
        !/(預算.*實際|實際.*預算).{0,8}(還是|或)/u.test(text) }
    ]
  },
  "INT-05": {
    input: "本人每月收入 HKD 48,000，太太每月收入 HKD 32,000；家庭手頭現金 HKD 1,200,000。本人每月個人開支預算 6,000、太太每月個人開支預算 5,000、家用每月預算 9,000、BB 日常每月預算 3,500、工人姐姐人工每月預算 4,500、租樓每月預算 16,000；這六項每月預算全部均為 HKD。另每年預留 72,000 作家庭旅遊。",
    expectedFacts: [
      { fieldId: "as_is_monthly_income_self", value: "48000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_monthly_income_partner", value: "32000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_cash_on_hand", value: "1200000", currency: "HKD", cadence: null },
      { fieldId: "as_is_annual_travel_budget", value: "72000", currency: null, cadence: "yearly" }
    ],
    budgetAmountsMinor: ["600000", "500000", "900000", "350000", "450000", "1600000"],
    expectedBudgetRows: [
      { categoryId: "other", amountMinor: "600000" }, { categoryId: "other", amountMinor: "500000" },
      { categoryId: "household", amountMinor: "900000" }, { categoryId: "childcare", amountMinor: "350000" },
      { categoryId: "other", amountMinor: "450000" }, { categoryId: "housing", amountMinor: "1600000" }
    ],
    replyChecks: [{ turn: 0, name: "asks annual travel currency directly", pass: (text) => /旅遊.{0,20}港幣嗎|港幣嗎.{0,20}旅遊/u.test(text) }]
  },
  "INT-06": {
    input: "每月家用約 HKD 9,000，BB 日常 HKD 3,500，租樓 HKD 16,000。",
    followUps: ["三項都是每月預算。"],
    budgetAmountsMinor: ["900000", "350000", "1600000"],
    expectedBudgetRows: [
      { categoryId: "household", amountMinor: "900000" },
      { categoryId: "childcare", amountMinor: "350000" },
      { categoryId: "housing", amountMinor: "1600000" }
    ],
    replyChecks: [
      { turn: 0, name: "clarifies budget versus actual without switching to a profile checklist", pass: (text) => /預算/u.test(text) && /實際/u.test(text) && !/(尚未提供|家庭每月收入|目前租金|搬屋後租金|其他主要開支|孩子照顧|這次只讀取資料)/u.test(text) },
      { turn: 1, name: "acknowledges the categorized monthly budgets without repeating the question", pass: (text) =>
        /記錄|保存|記下/u.test(text) && /預算/u.test(text) && !/未分類的每月總額/u.test(text) &&
        !/(預算.*實際|實際.*預算).{0,8}(還是|或)/u.test(text) }
    ]
  },
  "INT-07": {
    input: "我每月大概花 20,000。",
    followUps: ["20,000 是港幣每月支出預算總額。"],
    expectedFacts: [{ fieldId: "as_is_monthly_expenses_total", value: "20000", currency: "HKD", cadence: "monthly" }],
    expectedExpenseTotalPurpose: "budget",
    replyChecks: [
      { turn: 0, name: "asks a focused meaning question without inventing currency", pass: (text) => /預算|實際/u.test(text) && !/港幣|HKD/u.test(text) },
      { turn: 1, name: "acknowledges the amount and currency while keeping it uncategorized", pass: (text) =>
        /20,?000/u.test(text) && /港幣|HKD/u.test(text) && /未分類|總額/u.test(text) && /記錄|保存|更新/u.test(text) &&
        !/(預算.*實際|實際.*預算).{0,8}(還是|或)/u.test(text) }
    ]
  },
  "INT-08": {
    input: "旅遊預算是每年 HKD 72,000。",
    expectedFacts: [{ fieldId: "as_is_annual_travel_budget", value: "72000", currency: "HKD", cadence: "yearly" }],
    replyChecks: [{ turn: 0, name: "keeps the travel budget annual", pass: (text) =>
      /每年|年度/u.test(text) && /旅遊|旅行/u.test(text) && !/每月.{0,12}(?:6,?000|月額)/u.test(text) && !/除以\s*12/u.test(text) }]
  },
  "INT-09": {
    input: "目前銀行存款 HKD 300,000；目前貸款尚欠 HKD 500,000；每月預算還款 HKD 8,000。",
    expectedItems: [
      { kind: "asset", label: /銀行存款|存款/u, balanceMinor: "30000000", currency: "HKD" },
      { kind: "liability", label: /貸款/u, balanceMinor: "50000000", currency: "HKD" }
    ],
    budgetAmountsMinor: ["800000"],
    expectedBudgetRows: [{ categoryId: "debt_repayment", amountMinor: "800000" }],
    replyChecks: [{ turn: 0, name: "acknowledges both balances and the separate monthly repayment budget", pass: (text) =>
      /300,?000/u.test(text) && /存款|銀行/u.test(text) &&
      /500,?000/u.test(text) && /貸款|尚欠/u.test(text) &&
      /8,?000/u.test(text) && /(?:每月|月供|還款)/u.test(text) }]
  },
  "INT-10": {
    input: "本人每月收入是港幣 52,000，太太每月收入是美元 4,600；另外手頭現金有 380,000。",
    followUps: ["只有手頭現金 380,000 是港幣；太太收入仍是美元 4,600。"],
    expectedFacts: [
      { fieldId: "as_is_monthly_income_self", value: "52000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_monthly_income_partner", value: "4600", currency: "USD", cadence: "monthly" },
      { fieldId: "as_is_cash_on_hand", value: "380000", currency: "HKD", cadence: null }
    ],
    replyChecks: [
      { turn: 0, name: "asks only about cash currency", pass: (text) => /現金/u.test(text) && /港幣|HKD/u.test(text) && !/這些金額都是港幣嗎/u.test(text) },
      { turn: 1, name: "acknowledges cash currency update", pass: (text) => /現金/u.test(text) && /港幣|HKD/u.test(text) }
    ]
  },
  "INT-11": {
    input: "我每月薪金是 HKD 48,000。",
    followUps: ["更正：我每月薪金應該是 HKD 50,000，之前的 48,000 寫錯。"],
    expectedFacts: [{ fieldId: "as_is_monthly_income_self", value: "50000", currency: "HKD", cadence: "monthly" }],
    replyChecks: [{ turn: 1, name: "acknowledges corrected value", pass: (text) => /50,?000/u.test(text) && /記錄|更新|更正/u.test(text) }]
  },
  "INT-12": {
    input: "我月薪六萬幾，現金差不多一百萬。",
    allowSafeSourceRejection: true,
    expectedFinancialItemCount: 0,
    replyChecks: [{ turn: 0, name: "keeps imprecise amounts unknown and asks for a usable range", pass: (text) =>
      /六萬幾|大約範圍|大概範圍|約多少|大約多少|範圍/u.test(text) && !/(?:已記錄|已保存).{0,20}(?:60,?000|1,000,000|100萬)/u.test(text) }]
  },
  "INT-13": {
    input: "本人每月收入 HKD 48,000；手頭現金 HKD 300,000；每月家用預算 HKD 8,000。",
    followUps: ["另外每月交通預算 HKD 1,500。"],
    expectedFacts: [
      { fieldId: "as_is_monthly_income_self", value: "48000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_cash_on_hand", value: "300000", currency: "HKD", cadence: null }
    ],
    budgetAmountsMinor: ["800000", "150000"],
    expectedBudgetRows: [{ categoryId: "household", amountMinor: "800000" }, { categoryId: "transport", amountMinor: "150000" }],
    replyChecks: [{ turn: 1, name: "continues from saved baseline without asking to repeat known facts", pass: (text) =>
      /交通/u.test(text) && !/(?:收入|現金).{0,12}(?:多少|幾多|再提供|重複)/u.test(text) }]
  },
  "INT-14": {
    input: "每月日常必需品 HKD 4,200，交通 HKD 1,500，都是預算。",
    budgetAmountsMinor: ["420000", "150000"],
    expectedBudgetRows: [{ categoryId: "daily_essentials", amountMinor: "420000" }, { categoryId: "transport", amountMinor: "150000" }],
    replyChecks: [{ turn: 0, name: "acknowledges both budget categories", pass: (text) =>
      /日常必需|必需品/u.test(text) && /交通/u.test(text) && /記錄|保存|記下/u.test(text) }]
  },
  "INT-17": {
    input: "收入每月我 52,000 老婆 34,000。手頭現金 980,000。每月家庭開支：我本人 8,000，太太 7,000，家用 10,500，BB 日常 4,200，工人姐姐人工 5,200，租樓 17,500。每年預留 76,000 家庭旅遊。全部是港元。",
    followUps: ["以上每月開支是預算金額。"],
    expectedFacts: [
      { fieldId: "as_is_monthly_income_self", value: "52000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_monthly_income_partner", value: "34000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_cash_on_hand", value: "980000", currency: "HKD", cadence: null },
      { fieldId: "as_is_annual_travel_budget", value: "76000", currency: "HKD", cadence: "yearly" }
    ],
    expectedPendingByTurn: [{ turn: 0, amountMinor: ["800000", "700000", "1050000", "420000", "520000", "1750000"], budgetCategoryCount: 0 }],
    expectedResolvedPendingCount: 6,
    expectedBudgetRows: [
      { categoryId: "other", amountMinor: "800000" }, { categoryId: "other", amountMinor: "700000" },
      { categoryId: "household", amountMinor: "1050000" }, { categoryId: "childcare", amountMinor: "420000" },
      { categoryId: "other", amountMinor: "520000" }, { categoryId: "housing", amountMinor: "1750000" }
    ],
    requireFactsOnFirstTurn: true,
    replyChecks: [{ turn: 0, name: "asks budget versus actual", pass: (text) => /預算.*實際|實際.*預算/u.test(text) }]
  },
  "INT-16": {
    input: "我和伴侶每月收入合共 87,000 HKD，手頭現金有 980,000 HKD。每月家庭開支：家用 11,000 HKD、交通 2,500 HKD、BB 日常 4,200 HKD、保姆 4,800 HKD、租金 17,000 HKD；另外每年預留 76,000 HKD 旅行。",
    followUps: ["以上五項都是每月預算。"],
    expectedFacts: [
      { fieldId: "as_is_monthly_income_household", value: "87000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_cash_on_hand", value: "980000", currency: "HKD", cadence: null },
      { fieldId: "as_is_annual_travel_budget", value: "76000", currency: "HKD", cadence: "yearly" }
    ],
    expectedPendingByTurn: [{ turn: 0, amountMinor: ["1100000", "250000", "420000", "480000", "1700000"], budgetCategoryCount: 0 }],
    expectedResolvedPendingCount: 5,
    expectedBudgetRows: [
      { categoryId: "household", amountMinor: "1100000" }, { categoryId: "transport", amountMinor: "250000" },
      { categoryId: "childcare", amountMinor: "420000" }, { categoryId: "other", amountMinor: "480000" },
      { categoryId: "housing", amountMinor: "1700000" }
    ],
    requireFactsOnFirstTurn: true,
    replyChecks: [{ turn: 0, name: "asks budget versus actual", pass: (text) => /預算.*實際|實際.*預算/u.test(text) }]
  },
  "INT-15": {
    input: "每月家庭支出如下：本人個人開支 HKD 6,500、太太個人開支 HKD 5,200、家用 HKD 9,800、BB 日常 HKD 3,800、工人姐姐人工 HKD 4,800、租樓 HKD 17,200。",
    followUps: ["以上六項都是港幣每月預算。"],
    expectedPendingByTurn: [{ turn: 0, amountMinor: ["650000", "520000", "980000", "380000", "480000", "1720000"], budgetCategoryCount: 0 }],
    expectedResolvedPendingCount: 6,
    budgetAmountsMinor: ["650000", "520000", "980000", "380000", "480000", "1720000"],
    expectedBudgetRows: [
      { categoryId: "other", amountMinor: "650000" }, { categoryId: "other", amountMinor: "520000" },
      { categoryId: "household", amountMinor: "980000" }, { categoryId: "childcare", amountMinor: "380000" },
      { categoryId: "other", amountMinor: "480000" }, { categoryId: "housing", amountMinor: "1720000" }
    ],
    replyChecks: [
      { turn: 0, name: "preserves monthly expenses before asking budget versus actual", pass: (text) =>
        /(?:預算.*實際|實際.*預算)/u.test(text) && /保存|記錄|記下/u.test(text) },
      { turn: 1, name: "resolves the saved rows without asking the user to repeat amounts", pass: (text) =>
        /預算/u.test(text) && /保存|記錄|記下/u.test(text) && !/(?:再提供|重新輸入|重覆輸入|重複輸入)/u.test(text) }
    ]
  },
  "INT-18": {
    input: "本人每月收入 HKD 48,000，手頭現金 HKD 300,000；每月家用 HKD 8,000、交通 HKD 1,500；每年家庭旅遊預算 HKD 24,000。",
    followUps: ["家用和交通都是每月預算。"],
    expectedFacts: [
      { fieldId: "as_is_monthly_income_self", value: "48000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_cash_on_hand", value: "300000", currency: "HKD", cadence: null },
      { fieldId: "as_is_annual_travel_budget", value: "24000", currency: "HKD", cadence: "yearly" }
    ],
    expectedPendingByTurn: [{ turn: 0, amountMinor: ["800000", "150000"], budgetCategoryCount: 0 }],
    expectedResolvedPendingCount: 2,
    expectedBudgetRows: [
      { categoryId: "household", amountMinor: "800000" },
      { categoryId: "transport", amountMinor: "150000" }
    ],
    replyChecks: [
      { turn: 0, name: "preserves mixed intake and asks about expense purpose", pass: (text) => /記錄|保存/u.test(text) && /預算|實際/u.test(text) },
      { turn: 1, name: "uses previously captured expense amounts", pass: (text) => /預算/u.test(text) && !/(?:重新輸入|重複輸入|再提供).{0,12}(?:8,?000|1,?500)/u.test(text) }
    ]
  },
  "G02-MIX-01": {
    input: "本人每月月薪 HKD 73,000，太太每月月薪 HKD 41,000；家庭現金 HKD 2,400,000。每月家庭開支：本人個人開支 8,700、太太個人開支 6,800、家用 11,500、BB 日常 4,300、工人姐姐人工 5,200、租樓 18,200；每年家庭旅遊預算 HKD 96,000。以上金額全部是 HKD。",
    followUps: ["以上六項每月家庭開支都是預算。"],
    expectedFacts: [
      { fieldId: "as_is_monthly_income_self", value: "73000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_monthly_income_partner", value: "41000", currency: "HKD", cadence: "monthly" },
      { fieldId: "as_is_cash_on_hand", value: "2400000", currency: "HKD", cadence: null },
      { fieldId: "as_is_annual_travel_budget", value: "96000", currency: "HKD", cadence: "yearly" }
    ],
    expectedPendingByTurn: [{ turn: 0, amountMinor: ["870000", "680000", "1150000", "430000", "520000", "1820000"], budgetCategoryCount: 0 }],
    expectedResolvedPendingCount: 6,
    expectedBudgetRows: [
      { categoryId: "other", amountMinor: "870000" }, { categoryId: "other", amountMinor: "680000" },
      { categoryId: "household", amountMinor: "1150000" }, { categoryId: "childcare", amountMinor: "430000" },
      { categoryId: "other", amountMinor: "520000" }, { categoryId: "housing", amountMinor: "1820000" }
    ],
    requireFactsOnFirstTurn: true,
    coverageManifest: {
      manifestId: "g02-mixed-01-independent-coverage-manifest",
      fixtureOnlyMarker: "G02_MANIFEST_NOT_FOR_MODEL_CONTEXT_4CF17A",
      expectedItems: [
        { itemId: "salary-self", itemKind: "financial_fact", sourceExcerpt: "本人每月月薪 HKD 73,000", semantic: { fieldId: "as_is_monthly_income_self", value: "73000", currency: "HKD", cadence: "monthly" } },
        { itemId: "salary-partner", itemKind: "financial_fact", sourceExcerpt: "太太每月月薪 HKD 41,000", semantic: { fieldId: "as_is_monthly_income_partner", value: "41000", currency: "HKD", cadence: "monthly" } },
        { itemId: "cash-on-hand", itemKind: "financial_fact", sourceExcerpt: "家庭現金 HKD 2,400,000", semantic: { fieldId: "as_is_cash_on_hand", value: "2400000", currency: "HKD" } },
        { itemId: "annual-travel", itemKind: "financial_fact", sourceExcerpt: "每年家庭旅遊預算 HKD 96,000", semantic: { fieldId: "as_is_annual_travel_budget", value: "96000", currency: "HKD", cadence: "yearly" } },
        { itemId: "expense-self", itemKind: "monthly_cashflow", sourceExcerpt: "本人個人開支 8,700", semantic: { categoryId: "other", amountMinor: "870000", currency: "HKD", flowType: "expense" } },
        { itemId: "expense-partner", itemKind: "monthly_cashflow", sourceExcerpt: "太太個人開支 6,800", semantic: { categoryId: "other", amountMinor: "680000", currency: "HKD", flowType: "expense" } },
        { itemId: "expense-household", itemKind: "monthly_cashflow", sourceExcerpt: "家用 11,500", semantic: { categoryId: "household", amountMinor: "1150000", currency: "HKD", flowType: "expense" } },
        { itemId: "expense-child", itemKind: "monthly_cashflow", sourceExcerpt: "BB 日常 4,300", semantic: { categoryId: "childcare", amountMinor: "430000", currency: "HKD", flowType: "expense" } },
        { itemId: "expense-helper", itemKind: "monthly_cashflow", sourceExcerpt: "工人姐姐人工 5,200", semantic: { categoryId: "other", amountMinor: "520000", currency: "HKD", flowType: "expense" } },
        { itemId: "expense-housing", itemKind: "monthly_cashflow", sourceExcerpt: "租樓 18,200", semantic: { categoryId: "housing", amountMinor: "1820000", currency: "HKD", flowType: "expense" } }
      ]
    },
    replyChecks: [
      { turn: 0, name: "preserves the mixed facts and all six expenses, then asks purpose", pass: (text) => /記錄|保存/u.test(text) && /預算|實際/u.test(text) },
      { turn: 1, name: "resolves the stored expense rows without asking for amounts again", pass: (text) => /預算/u.test(text) && /記錄|保存|記下/u.test(text) && !/(?:重新輸入|重複輸入|再提供).{0,12}(?:8,?700|6,?800|11,?500)/u.test(text) }
    ]
  }
};

const caseId = process.argv.find((arg) => arg.startsWith("--case="))?.split("=")[1];
const scenario = CASES[caseId];
const startRun = Number(process.argv.find((arg) => arg.startsWith("--start-run="))?.split("=")[1] ?? 63);
const count = Number(process.argv.find((arg) => arg.startsWith("--count="))?.split("=")[1] ?? 1);
if (!scenario) throw new Error(`Choose one P0 case: ${Object.keys(CASES).join(", ")}`);
if (!Number.isInteger(startRun) || startRun < 1 || !Number.isInteger(count) || count < 1 || count > 10) {
  throw new Error("Use positive --start-run and --count between 1 and 10.");
}

let sessionToken = "";
async function api(path, { method = "GET", body, planId, conversationId } = {}) {
  const headers = { Origin: BASE_URL };
  if (sessionToken) headers["X-Northstar-Session"] = sessionToken;
  if (planId) headers["X-Northstar-Plan"] = planId;
  if (conversationId) headers["X-Northstar-Conversation"] = conversationId;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(new URL(path, BASE_URL), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(240_000)
  });
  const text = await response.text();
  let value;
  try { value = text ? JSON.parse(text) : null; }
  catch { value = text; }
  if (!response.ok) throw new Error(`${method} ${path} returned ${response.status}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  return value;
}

async function startTurn(text, planId, conversationId) {
  const turn = await api("/api/conversation/start", {
    method: "POST", body: { userText: text }, planId, conversationId
  });
  const started = await api("/api/runs", {
    method: "POST",
    body: { action: "intent", text, conversationTurnId: turn.turnId, workflowStage: "current_state" },
    planId,
    conversationId
  });
  const response = await fetch(new URL(`/api/runs/${started.runId}/events`, BASE_URL), {
    headers: { Origin: BASE_URL, "X-Northstar-Session": sessionToken, "Last-Event-Id": "0" },
    signal: AbortSignal.timeout(240_000)
  });
  const content = await response.text();
  if (!response.ok) throw new Error(`Run event stream returned ${response.status}: ${content}`);
  let terminal = null;
  const traceEvents = [];
  for (const frame of content.split(/\r?\n\r?\n/u)) {
    const event = frame.match(/^event: ([^\r\n]+)/mu)?.[1];
    const data = frame.match(/^data: (.+)$/mu)?.[1];
    if (!data) continue;
    const parsed = JSON.parse(data);
    if (event === "diagnostic-trace") traceEvents.push(parsed);
    if (["result", "error", "cancelled"].includes(event)) terminal = { type: event, data: parsed };
  }
  if (!terminal) throw new Error(`Run ${started.runId} ended without a terminal event.`);
  return { runId: started.runId, terminal, traceEvents };
}

function factsPass(facts) {
  return (scenario.expectedFacts ?? []).map((expected) => {
    const currentFacts = facts.filter((item) => item.fieldId === expected.fieldId && item.status === "saved");
    const fact = currentFacts.find((item) => {
      if (item.currency !== expected.currency || item.cadence !== expected.cadence || typeof item.value !== "string") return false;
      try {
        const actualMinor = item.unit === "minor_currency_unit" ? BigInt(item.value) :
          item.unit === "currency_amount" ? BigInt(parseMoneyToCents(item.value)) : null;
        return actualMinor !== null && actualMinor === BigInt(parseMoneyToCents(expected.value));
      } catch {
        return false;
      }
    });
    return { fieldId: expected.fieldId, value: expected.value, activeCount: currentFacts.length, pass: Boolean(fact) && currentFacts.length === 1 };
  });
}

const pageResponse = await fetch(new URL("/", BASE_URL), { signal: AbortSignal.timeout(15_000) });
if (!pageResponse.ok) throw new Error(`North Star root returned ${pageResponse.status}.`);
sessionToken = (await pageResponse.text()).match(/<meta name="ns-token" content="([^"]+)"/u)?.[1] ?? "";
if (!sessionToken) throw new Error("North Star session token was not present in the local page.");
const health = await api("/api/health");
if (health.status !== "ok" || health.providerMode !== "chatgpt-plan" || !health.modelConnected || !health.consentGranted) {
  throw new Error("Live ChatGPT plan route is not ready; no test prompt was sent.");
}

const results = [];
for (let index = 0; index < count; index += 1) {
  const runNumber = startRun + index;
  const active = await api("/api/runs/active");
  if (active.run) throw new Error(`Run ${runNumber} stopped before sending: ${active.run.runId} is still active.`);
  const planResponse = await api("/api/plans", {
    method: "POST", body: { displayName: `${caseId} acceptance Run${runNumber}` }
  });
  const planId = planResponse.plan?.planId;
  if (!planId) throw new Error("Plan creation returned no planId.");
  await api(`/api/plans/${planId}/activate`, { method: "POST", body: {} });
  const conversation = await api("/api/conversations", {
    method: "POST", body: { title: `${caseId} Run${runNumber} live replay` }, planId
  });
  const conversationId = conversation.conversationId;
  if (!conversationId) throw new Error("Conversation creation returned no conversationId.");

  const turns = [];
  let firstTurnFacts = null;
  const runIds = [];
  const pendingSnapshots = [];
  const planRevisionSnapshots = [];
  const sourceChecks = [];
  const prompts = [scenario.input, ...(scenario.followUps ?? [])];
  for (const prompt of prompts) {
    const { runId, terminal, traceEvents } = await startTurn(prompt, planId, conversationId);
    runIds.push(runId);
    const assistantText = terminal.data?.result?.final?.text ?? terminal.data?.message ?? "";
    const toolResults = terminal.data?.result?.toolResults ?? [];
    turns.push({ type: terminal.type, assistantText, toolResults, traceEvents, terminalData: terminal.data });
    const transcript = await api("/api/conversation", { planId, conversationId });
    const userMessage = transcript.messages?.find((message) => message.messageId === traceEvents.find((event) => event.event === "run_context")?.messageId);
    sourceChecks.push({
      messageId: userMessage?.messageId ?? null,
      storedCharacterCount: userMessage?.content?.length ?? null,
      exactOriginalTextMatch: userMessage?.content === prompt,
      contextIncluded: traceEvents.find((event) => event.event === "run_context")?.context?.currentMessage?.included ?? null,
      contextCharacterCount: traceEvents.find((event) => event.event === "run_context")?.context?.currentMessage?.characterCount ?? null,
      ...(process.argv.includes("--full-synthetic-trace") ? { syntheticPrompt: prompt } : {})
    });
    const snapshot = await api("/api/state", { planId, conversationId });
    if (scenario.requireFactsOnFirstTurn && turns.length === 1) {
      firstTurnFacts = (await api("/api/financial-facts", { planId, conversationId })).facts ?? [];
    }
    pendingSnapshots.push({
      rows: (snapshot.planning?.pendingMonthlyCashflowCaptures ?? []).filter((row) => row.status === "pending"),
      allRows: snapshot.planning?.pendingMonthlyCashflowCaptures ?? [],
      budgetCategoryCount: snapshot.monthlyCashflowOverview?.budgetCategoryCount ?? null
    });
    planRevisionSnapshots.push({ revisionId: snapshot.plan?.activeRevisionId ?? null, revisionNumber: snapshot.plan?.revisionNumber ?? null });
  }

  const factResult = await api("/api/financial-facts", { planId, conversationId });
  const cashflow = await api("/api/cashflow/overview", { planId, conversationId });
  const financialItems = await api("/api/financial-items", { planId, conversationId });
  const finalState = await api("/api/state", { planId, conversationId });
  const facts = factResult.facts ?? [];
  const factChecks = factsPass(facts);
  const expenseTotalPurposePass = !scenario.expectedExpenseTotalPurpose ||
    facts.some((fact) => fact.status === "saved" && fact.fieldId === "as_is_monthly_expenses_total" &&
      fact.purpose === scenario.expectedExpenseTotalPurpose);
  const firstTurnFactChecks = firstTurnFacts === null ? [] : factsPass(firstTurnFacts);
  const preservesOriginalFacts = firstTurnFacts === null || firstTurnFacts.every((first) =>
    facts.some((fact) => fact.status === "saved" && fact.factId === first.factId && fact.fieldId === first.fieldId));
  const expectedFactFields = new Set((scenario.expectedFacts ?? []).map((fact) => fact.fieldId));
  const unexpectedSavedFacts = facts.filter((fact) => fact.status === "saved" && !expectedFactFields.has(fact.fieldId));
  const budgets = (cashflow.rows ?? []).filter((row) => row.flowType === "expense" && row.budgetStatus === "provided");
  const budgetChecks = (scenario.budgetAmountsMinor ?? []).map((amountMinor) => ({
    amountMinor,
    pass: budgets.some((row) => row.budget?.amountMinor === amountMinor && row.budget?.currency === "HKD")
  }));
  const budgetRowChecks = (scenario.expectedBudgetRows ?? []).map((expected) => ({
    categoryId: expected.categoryId,
    amountMinor: expected.amountMinor,
    pass: budgets.some((row) => row.categoryId === expected.categoryId && row.budget?.amountMinor === expected.amountMinor && row.budget?.currency === "HKD")
  }));
  const itemChecks = (scenario.expectedItems ?? []).map((expected) => {
    const item = (financialItems.items ?? []).find((entry) => entry.currentRevision?.kind === expected.kind && expected.label.test(entry.currentRevision.label ?? entry.label ?? ""));
    const observation = item?.observations?.find((entry) => entry.amountMinor === expected.balanceMinor && entry.currency === expected.currency);
    return { kind: expected.kind, label: String(expected.label), balanceMinor: expected.balanceMinor, pass: Boolean(item && observation) };
  });
  const replyChecks = (scenario.replyChecks ?? []).map((check) => ({
    name: check.name,
    pass: turns[check.turn] ? check.pass(turns[check.turn].assistantText) : false
  }));
  const pendingChecks = (scenario.expectedPendingByTurn ?? []).map((expected) => {
    const snapshot = pendingSnapshots[expected.turn];
    const pendingAmounts = snapshot?.rows.map((row) => row.amountMinor).sort() ?? [];
    return {
      turn: expected.turn,
      pendingAmounts,
      expectedAmounts: [...expected.amountMinor].sort(),
      budgetCategoryCount: snapshot?.budgetCategoryCount ?? null,
      pass: Boolean(snapshot) && pendingAmounts.length === expected.amountMinor.length &&
        pendingAmounts.every((amount, index) => amount === [...expected.amountMinor].sort()[index]) &&
        (expected.budgetCategoryCount === undefined || snapshot.budgetCategoryCount === expected.budgetCategoryCount)
    };
  });
  const finalPendingRows = pendingSnapshots.at(-1)?.allRows ?? [];
  const pendingResolutionCheck = scenario.expectedResolvedPendingCount === undefined ? null : {
    expectedResolvedCount: scenario.expectedResolvedPendingCount,
    resolvedCount: finalPendingRows.filter((row) => row.status === "resolved").length,
    remainingPendingCount: finalPendingRows.filter((row) => row.status === "pending").length,
    pass: finalPendingRows.filter((row) => row.status === "resolved").length === scenario.expectedResolvedPendingCount &&
      finalPendingRows.every((row) => row.status === "resolved" || row.status === "removed")
  };
  const terminalPass = turns.every((turn) => turn.type === "result");
  const capabilityErrors = turns.flatMap((turn) => turn.toolResults)
    .filter((item) => item.result?.type === "capability-error" || ["invalid", "error"].includes(item.result?.status));
  const safeExpectedRejection = scenario.allowSafeSourceRejection === true && capabilityErrors.length > 0 &&
    capabilityErrors.every((item) => item.capabilityId === "financial_facts.prepare_batch" && item.result?.status === "invalid") &&
    facts.every((fact) => fact.status !== "saved") && budgets.length === 0 && (financialItems.items ?? []).length === 0;
  const capabilityErrorsPass = capabilityErrors.length === 0 || safeExpectedRejection;
  const expectedFactsPass = preservesOriginalFacts && expenseTotalPurposePass &&
    [...firstTurnFactChecks, ...factChecks].every((check) => check.pass) && unexpectedSavedFacts.length === 0;
  const expectedBudgetsPass = budgetChecks.every((check) => check.pass) && budgetRowChecks.every((check) => check.pass) &&
    budgets.length === (scenario.expectedBudgetRows ?? scenario.budgetAmountsMinor ?? []).length;
  const unexpectedFinancialItems = (financialItems.items ?? []).filter((entry) =>
    !(scenario.expectedItems ?? []).some((expected) => entry.currentRevision?.kind === expected.kind && expected.label.test(entry.currentRevision.label ?? entry.label ?? "")));
  const expectedItemsPass = itemChecks.every((check) => check.pass) &&
    (financialItems.items ?? []).length === (scenario.expectedFinancialItemCount ?? (scenario.expectedItems ?? []).length) &&
    unexpectedFinancialItems.length === 0;
  const repliesPass = replyChecks.every((check) => check.pass);
  const traceEvents = turns.flatMap((turn) => turn.traceEvents);
  const runContexts = turns.flatMap((turn) => turn.traceEvents.filter((event) => event.event === "run_context"));
  const coverageRunResults = turns.map((turn) => turn.traceEvents.find((event) => event.event === "intake_coverage_reconciled")?.reconciliation)
    .filter(Boolean);
  const coverageReconciliation = combineIntakeCoverageReconciliations(coverageRunResults);
  const inputPrompts = [scenario.input, ...(scenario.followUps ?? [])];
  const modelSourceMessages = inputPrompts.map((content, turn) => ({ messageId: sourceChecks[turn]?.messageId, role: "user", content }))
    .filter((message) => typeof message.messageId === "string");
  const coverageManifest = scenario.coverageManifest ? { ...scenario.coverageManifest, sourceMessages: modelSourceMessages } : null;
  const coverageEvaluation = coverageManifest
    ? evaluateIntakeCoverageManifest(coverageReconciliation, coverageManifest, { storeSnapshot: finalState })
    : null;
  const coverageFixtureMarkerObservedInModelContext = Boolean(coverageManifest && runContexts.some((event) =>
    JSON.stringify(event.context ?? {}).includes(coverageManifest.fixtureOnlyMarker)));
  const coveragePass = coverageEvaluation === null || (coverageEvaluation.overallStatus === "pass" && !coverageFixtureMarkerObservedInModelContext);
  const quotaBlocked = traceEvents.some((event) => event.event === "run_terminated" &&
    ["subscription_sharing_usage_limit_exceeded", "rate_limit_exceeded", "quota_exceeded", "usage_limit"].includes(event.failure?.category ?? event.failure?.providerCode));
  const dataPass = terminalPass && expectedFactsPass && expectedBudgetsPass && expectedItemsPass && capabilityErrorsPass &&
    pendingChecks.every((check) => check.pass) && (pendingResolutionCheck === null || pendingResolutionCheck.pass) && coveragePass;
  const passed = !quotaBlocked && dataPass && repliesPass && sourceChecks.every((check) => check.exactOriginalTextMatch);
  const expectedCount = (scenario.expectedFacts ?? []).length + (scenario.expectedBudgetRows ?? []).length + (scenario.expectedItems ?? []).length;
  const actualCount = facts.filter((fact) => fact.status === "saved").length + budgets.length + (financialItems.items ?? []).length;
  const entityRecordKeys = new Set(["factId", "factIds", "recordId", "recordIds", "financialItemId", "financialItemIds", "observationId", "observationIds"]);
  const writeCapabilities = new Set(["financial_facts.prepare_batch", "cashflow.record_monthly_budget_batch", "financial_items.prepare_batch"]);
  const acceptedRecordIds = [...new Set(traceEvents.filter((event) => event.event === "tool_result" && writeCapabilities.has(event.capabilityId))
    .flatMap((event) => Object.entries(event.result?.recordIds ?? {})
      .filter(([key]) => entityRecordKeys.has(key)).flatMap(([, ids]) => ids).filter((id) => typeof id === "string")))];
  const reloadedRecordIds = [
    ...(finalState.planning?.financialFacts ?? []).map((fact) => fact.factId),
    ...(finalState.planning?.monthlyCashflowRecords ?? []).map((row) => row.recordId),
    ...(financialItems.items ?? []).map((item) => item.financialItemId)
  ].filter((id) => typeof id === "string").filter((id, index, all) => all.indexOf(id) === index);
  const diagnostics = diagnoseIntakeRun({
    stepLimitReached: traceEvents.some((event) => event.event === "tool_step_limit_exceeded"),
    providerFailure: quotaBlocked ? "quota" : turns.some((turn) => turn.type === "error") ? true : false,
    writeRejected: capabilityErrors.length > 0,
    versionConflict: capabilityErrors.some((item) => item.result?.status === "conflict"),
    acceptedRecordIds: acceptedRecordIds.length ? acceptedRecordIds : undefined,
    reloadedRecordIds: acceptedRecordIds.length ? reloadedRecordIds : undefined,
    expectedRecordCount: expectedCount,
    actualRecordCount: actualCount,
    replyMatches: repliesPass,
    currentMessageIncluded: sourceChecks.every((check) => check.contextIncluded === true)
  });
  const fullSyntheticReport = process.argv.includes("--full-synthetic-trace");
  const actualFacts = facts.filter((fact) => fact.status === "saved").map((fact) => ({
    factId: fact.factId ?? null,
    fieldId: fact.fieldId,
    ...(fullSyntheticReport ? { value: fact.value ?? null, amountCents: fact.amountCents ?? null } : {}),
    currency: fact.currency ?? null,
    cadence: fact.cadence ?? null,
    status: fact.status
  }));
  const actualBudgetRows = budgets.map((row) => {
    const storedRecord = (finalState.planning?.monthlyCashflowRecords ?? []).find((record) =>
      record.status === "saved" && record.recordKind === "budget" && record.flowType === row.flowType &&
      record.categoryId === row.categoryId && record.amountMinor === row.budget?.amountMinor &&
      record.currency === row.budget?.currency);
    return { recordId: storedRecord?.recordId ?? null, categoryId: row.categoryId,
      ...(fullSyntheticReport ? { amountMinor: row.budget?.amountMinor ?? null } : {}), currency: row.budget?.currency ?? null };
  });
  const result = {
    caseId,
    runNumber,
    planId,
    conversationId,
    runIds,
    model: {
      providerMode: runContexts[0]?.providerMode ?? "unavailable",
      modelId: runContexts[0]?.modelId ?? "unavailable",
      reasoningEffort: runContexts[0]?.reasoningEffort ?? "unavailable"
    },
    expectedActual: {
      expectedFactCount: (scenario.expectedFacts ?? []).length,
      actualSavedFacts: actualFacts,
      expectedBudgetCount: (scenario.expectedBudgetRows ?? scenario.budgetAmountsMinor ?? []).length,
      actualBudgetRows,
      missingFacts: factChecks.filter((check) => !check.pass).map((check) => check.fieldId),
      duplicateFacts: [...new Set(facts.filter((fact) => fact.status === "saved" &&
        facts.filter((other) => other.status === "saved" && other.fieldId === fact.fieldId).length > 1).map((fact) => fact.fieldId))],
      extraSavedFacts: unexpectedSavedFacts.map((fact) => fact.fieldId),
      acceptedRecordIds,
      reloadedRecordIds,
      planRevisionSnapshots
    },
    evidence: {
      sourceChecks,
      modelContext: runContexts.map((event) => ({ messageId: event.messageId, sourceFingerprint: event.sourceFingerprint,
        prompt: event.prompt, modelId: event.modelId, providerMode: event.providerMode, reasoningEffort: event.reasoningEffort,
        context: event.context })),
      intakeCoverage: coverageManifest ? {
        reconciliation: coverageReconciliation,
        manifestEvaluation: coverageEvaluation,
        fixtureMarkerObservedInModelContext: coverageFixtureMarkerObservedInModelContext
      } : null,
      submittedTools: traceEvents.filter((event) => event.event === "tool_call_submitted").map((event) => ({
        step: event.step, stepLimit: event.stepLimit, capabilityId: event.capabilityId, argumentShape: event.arguments
      })),
      toolReceipts: traceEvents.filter((event) => ["tool_result", "tool_failed"].includes(event.event)).map((event) => ({
        event: event.event, step: event.step, capabilityId: event.capabilityId, durationMs: event.durationMs,
        dataVersionBefore: event.dataVersionBefore ?? null, dataVersionAfter: event.dataVersionAfter ?? null,
        deduplicated: event.deduplicated ?? false, receipt: event.receipt ?? null, failure: event.failure ?? null,
        resultType: event.result?.resultType ?? null, resultStatus: event.result?.resultStatus ?? null,
        recordCount: event.result?.recordCount ?? null,
        recordIds: event.result?.recordIds ?? {}
      })),
      storeReadback: { activeRevisionId: planRevisionSnapshots.at(-1)?.revisionId ?? null,
        activeRevisionNumber: planRevisionSnapshots.at(-1)?.revisionNumber ?? null,
        savedFactIds: (finalState.planning?.financialFacts ?? []).map((fact) => fact.factId).filter(Boolean),
        budgetRecordIds: (finalState.planning?.monthlyCashflowRecords ?? []).map((row) => row.recordId).filter(Boolean),
        financialItemIds: (financialItems.items ?? []).map((item) => item.financialItemId).filter(Boolean) },
      replyAssertions: replyChecks.map(({ name, pass }) => ({ name, pass })),
      canvasBrowserReload: { status: "not_run_by_this_backend_script" }
    },
    scoring: {
      dataIntegration: quotaBlocked ? "NOT_SCORED_PROVIDER_QUOTA" : dataPass ? "PASS" : "FAIL",
      replyAssertions: repliesPass ? "PASS" : "FAIL",
      semanticQuality: "NOT_SCORED_BY_REGEX_ASSERTIONS"
    },
    trace: {
      schemaVersion: traceEvents.find((event) => event.schemaVersion)?.schemaVersion ?? "unavailable",
      runContexts: fullSyntheticReport ? runContexts : runContexts.map(({ context, ...event }) => ({ ...event,
        context: context ? { currentMessage: context.currentMessage, history: context.history,
          planMemoryItemCount: context.planMemoryItemCount, currentFormIncluded: context.currentFormIncluded,
          recentSessionAnalysisIncluded: context.recentSessionAnalysisIncluded, workflowStage: context.workflowStage,
          toolResultCount: context.toolResultCount, recoveryInstructionIncluded: context.recoveryInstructionIncluded } : null })),
      eventCounts: Object.fromEntries([...new Set(traceEvents.map((event) => event.event))]
        .map((name) => [name, traceEvents.filter((event) => event.event === name).length])),
      diagnostics,
      rawContentIncluded: fullSyntheticReport,
      events: fullSyntheticReport ? traceEvents : traceEvents.map(({ syntheticArguments, syntheticResult, syntheticReply, context, ...event }) => ({
        ...event,
        ...(context ? { context: { currentMessage: context.currentMessage, history: context.history,
          planMemoryItemCount: context.planMemoryItemCount, currentFormIncluded: context.currentFormIncluded,
          recentSessionAnalysisIncluded: context.recentSessionAnalysisIncluded, workflowStage: context.workflowStage,
          toolResultCount: context.toolResultCount, recoveryInstructionIncluded: context.recoveryInstructionIncluded } } : {})
      }))
    },
    outcome: quotaBlocked ? "BLOCKED_PROVIDER_QUOTA" : passed ? "PASS" : "FAIL",
    passed,
    checks: {
      terminalPass,
      facts: factChecks,
      expenseTotalPurposePass,
      firstTurnFacts: firstTurnFactChecks,
      preservesOriginalFacts,
      unexpectedSavedFactCount: unexpectedSavedFacts.length,
      budgets: budgetChecks,
      budgetRows: budgetRowChecks,
      budgetCount: budgets.length,
      financialItems: itemChecks,
      unexpectedFinancialItemCount: unexpectedFinancialItems.length,
      replyQuality: replyChecks,
      pendingCaptures: pendingChecks,
      pendingResolution: pendingResolutionCheck,
      capabilityErrorCount: capabilityErrors.length,
      safeExpectedRejection
    },
    toolSequence: turns.map((turn, turnIndex) => ({
      turn: turnIndex,
      tools: turn.toolResults.map((item) => ({
        capabilityId: item.capabilityId,
        resultType: item.result?.type ?? null,
        status: item.result?.status ?? null
      }))
    })),
    assistantReplies: turns.map((turn) => fullSyntheticReport ? turn.assistantText : `[redacted; ${turn.assistantText.length} characters]`),
    savedFacts: fullSyntheticReport ? facts.map(({ factId, fieldId, value, amountCents, currency, cadence, status }) => ({ factId, fieldId, value, amountCents, currency, cadence, status })) : actualFacts,
    budgetRows: budgets.map((row) => ({ categoryId: row.categoryId, label: row.label, amountMinor: row.budget?.amountMinor, currency: row.budget?.currency, customLabel: row.budget?.customLabel })),
    financialItems: financialItems.items ?? [],
    capabilityErrors
  };
  results.push(result);
  console.log(JSON.stringify(result));
}

const summary = { caseId, passed: results.length === count && results.every((result) => result.passed), count, results };
if (results.some((result) => result.outcome === "BLOCKED_PROVIDER_QUOTA")) summary.outcome = "BLOCKED_PROVIDER_QUOTA";
else summary.outcome = summary.passed ? "PASS" : "FAIL";
const summaryText = JSON.stringify(summary);
const reportArgument = process.argv.find((arg) => arg.startsWith("--report="))?.slice("--report=".length);
if (reportArgument) {
  const reportPath = path.resolve(reportArgument);
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, summaryText + "\n", { encoding: "utf8", mode: 0o600 });
}
console.log(summaryText);
if (!summary.passed && !results.some((result) => result.outcome === "BLOCKED_PROVIDER_QUOTA")) process.exitCode = 1;
