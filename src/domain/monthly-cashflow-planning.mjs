import { FINANCIAL_ITEM_CATEGORIES_BY_KIND } from "./financial-planning-taxonomy.mjs";

export const MONTHLY_CASHFLOW_PLANNING_VERSION = "northstar-monthly-cashflow-planning@1.1.0";

// Compare only distinct categories. Overlapping custom labels are not additive.
export function budgetAllocation(overview) {
  const budgets=overview.rows.filter(row=>row.flowType==="expense" && row.budget).map(row=>row.budget);
  if(budgets.length<2 || new Set(budgets.map(b=>b.categoryId)).size!==budgets.length ||
    budgets.some(b=>!b.currency || b.currency!==budgets[0].currency || !/^\d+$/.test(b.amountMinor) ||
      b.categoryId==="unclassified" || b.categoryId==="other")) return null;
  budgets.sort((a,b)=>BigInt(a.amountMinor)===BigInt(b.amountMinor)?0:BigInt(a.amountMinor)>BigInt(b.amountMinor)?-1:1);
  const [first,second]=budgets;
  return {version:"budget-allocation@1",month:overview.month,recordIds:budgets.map(b=>b.recordId),
    first:first.categoryId,second:second.categoryId,currency:first.currency,
    differenceMinor:(BigInt(first.amountMinor)-BigInt(second.amountMinor)).toString()};
}

export const MONTHLY_CASHFLOW_CATEGORY_SOURCE_TERMS = Object.freeze({
  income: Object.freeze({
    salary: ["薪金", "工資", "月薪"], business: ["業務收入", "自僱收入"], rental: ["租金收入", "收租"],
    investment: ["投資收入", "股息", "利息收入"], benefit: ["津貼", "福利"], other: ["其他收入"], unclassified: ["尚未分類收入"]
  }),
  expense: Object.freeze({
    housing: ["住屋", "租金", "租樓", "租房", "按揭供款"], daily_essentials: ["日常必需", "日常必須", "必需用品"],
    transport: ["交通"], household: ["家用", "家庭開支", "家居帳單"], childcare: ["育兒", "托兒", "照顧開支", "BB 日常", "BB日常"],
    education: ["教育", "學費", "課外活動"], travel: ["旅遊", "旅行開支"], insurance: ["保險", "保費"],
    tax: ["稅項", "稅款"], debt_repayment: ["債務還款", "貸款供款", "信用卡還款", "還款"], healthcare: ["醫療", "健康開支"],
    subscriptions: ["訂閱", "通訊費"], other: ["其他開支"], unclassified: ["尚未分類開支"]
  })
});

const FLOW_CATEGORIES = Object.freeze({
  income: Object.freeze([
    { id: "salary", label: "薪金收入", meaning: "固定或定期薪金；實際收入按該月合計。" },
    { id: "business", label: "業務收入", meaning: "自僱或業務收入；估算和實際值分開記錄。" },
    { id: "rental", label: "租金收入", meaning: "物業租金收入。" },
    { id: "investment", label: "投資收入", meaning: "利息、股息或其他已收到的投資收入。" },
    { id: "benefit", label: "福利及津貼", meaning: "政府、僱主或其他津貼收入。" },
    { id: "other", label: "其他收入", meaning: "未列於其他收入分類的項目。" },
    { id: "unclassified", label: "尚未分類收入", meaning: "已知是收入，但分類仍未確認。" }
  ]),
  expense: Object.freeze([
    { id: "housing", label: "住屋", meaning: "租金、按揭供款及其他住屋現金支出。" },
    { id: "daily_essentials", label: "日常必需開支", meaning: "日常食物和個人必需用品。" },
    { id: "transport", label: "交通", meaning: "公共交通、車輛及日常出行支出。" },
    { id: "household", label: "家用及家庭開支", meaning: "家庭共同開支、家居帳單及家務支出；避免與個人日常用品重複計算。" },
    { id: "childcare", label: "育兒及照顧", meaning: "托兒、照顧服務及育兒用品。" },
    { id: "education", label: "教育", meaning: "學費、課外活動及教育用品。" },
    { id: "travel", label: "旅遊", meaning: "旅行交通、住宿及相關開支；可按月份預算或記錄該月實際總額。" },
    { id: "insurance", label: "保險", meaning: "保費支出；分類不代表保障或產品評估。" },
    { id: "tax", label: "稅項", meaning: "已列入家庭預算或實際盤點的稅項支出。" },
    { id: "debt_repayment", label: "債務還款", meaning: "貸款、信用卡及其他債務還款現金支出。" },
    { id: "healthcare", label: "醫療及健康", meaning: "醫療、牙科及健康相關支出。" },
    { id: "subscriptions", label: "訂閱及通訊", meaning: "通訊、媒體及其他定期訂閱支出。" },
    { id: "other", label: "其他開支", meaning: "未列於其他開支分類的項目。" },
    { id: "unclassified", label: "尚未分類開支", meaning: "已知是開支，但分類仍未確認。" }
  ])
});

export const MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS = FLOW_CATEGORIES;
export const MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND = Object.freeze(Object.fromEntries(
  Object.entries(FLOW_CATEGORIES).map(([kind, categories]) => [kind, Object.freeze(categories.map(({ id }) => id))])
));

const CATEGORY_BY_KEY = new Map(Object.entries(FLOW_CATEGORIES).flatMap(([kind, categories]) =>
  categories.map((category) => [kind + ":" + category.id, category])
));
const SOURCE_IDS = new Set(["user_statement", "imported_user_record", "document", "system_derived"]);

function isMonth(value) {
  return typeof value === "string" && /^\d{4}-(?:0[1-9]|1[0-2])$/u.test(value);
}

export function previousCalendarMonth(value) {
  if (!isMonth(value)) throw new TypeError("月份格式必須為 YYYY-MM。 ");
  const [yearText, monthText] = value.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  return month === 1
    ? String(year - 1).padStart(4, "0") + "-12"
    : yearText + "-" + String(month - 1).padStart(2, "0");
}

function validText(value, max = 200) {
  return typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/u.test(value);
}

export function isMonthlyCashflowCategory(flowType, categoryId) {
  return CATEGORY_BY_KEY.has(flowType + ":" + categoryId);
}

export function validMonthlyCashflowRecord(value, planId) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = ["recordId", "planId", "recordKind", "flowType", "categoryId", "month", "amountMinor", "currency", "certainty", "source", "sourceRef", "sourceLabel", "status", "supersedesRecordId", "recordedAt", "reviewedAt"];
  const hasCustomLabel = Object.hasOwn(value, "customLabel");
  if (Object.keys(value).length !== keys.length + Number(hasCustomLabel) || keys.some((key) => !Object.hasOwn(value, key)) ||
      (hasCustomLabel && !(value.customLabel === null || validText(value.customLabel, 80)))) return false;
  return validText(value.recordId, 160) && value.planId === planId &&
    ["budget", "actual"].includes(value.recordKind) && ["income", "expense"].includes(value.flowType) &&
    isMonthlyCashflowCategory(value.flowType, value.categoryId) && isMonth(value.month) &&
    (value.amountMinor === null || typeof value.amountMinor === "string" && /^(0|[1-9][0-9]*)$/u.test(value.amountMinor)) &&
    typeof value.currency === "string" && /^[A-Z]{3}$/u.test(value.currency) &&
    ["confirmed", "estimate", "unknown"].includes(value.certainty) &&
    ((value.certainty === "unknown") === (value.amountMinor === null)) && SOURCE_IDS.has(value.source) &&
    (value.sourceRef === null || validText(value.sourceRef, 180)) && validText(value.sourceLabel, 200) &&
    ["saved", "superseded", "removed"].includes(value.status) &&
    (value.supersedesRecordId === null || validText(value.supersedesRecordId, 160)) &&
    typeof value.recordedAt === "string" && Number.isFinite(Date.parse(value.recordedAt)) &&
    typeof value.reviewedAt === "string" && Number.isFinite(Date.parse(value.reviewedAt));
}

export function snapshotMonthlyCashflowRecordIds(records = [], asOfTimestamp = null) {
  const eligible = records.filter((record) => !asOfTimestamp || record.recordedAt <= asOfTimestamp);
  const eligibleIds = new Set(eligible.map((record) => record.recordId));
  const supersededAtSnapshot = new Set(eligible
    .filter((record) => record.supersedesRecordId && eligibleIds.has(record.supersedesRecordId))
    .map((record) => record.supersedesRecordId));
  return eligible.filter((record) => !supersededAtSnapshot.has(record.recordId) && record.status !== "removed")
    .map((record) => record.recordId).sort();
}

function stateOf(record) {
  if (!record) return "not_recorded";
  return record.certainty === "unknown" ? "explicitly_unknown" : "provided";
}

function presentRecord(record) {
  return record ? {
    recordId: record.recordId,
    recordKind: record.recordKind,
    flowType: record.flowType,
    categoryId: record.categoryId,
    month: record.month,
    amountMinor: record.amountMinor,
    currency: record.currency,
    customLabel: record.customLabel ?? null,
    sourceLabel: record.sourceLabel,
    recordedAt: record.recordedAt
  } : null;
}

/**
 * Builds a category-by-category budget/actual view. This reports recorded
 * amounts and arithmetic variances only; actuals represent completed calendar
 * month totals. It does not assess completeness or budget suitability.
 */
export function buildMonthlyCashflowOverview(records = [], month, revisionId = null) {
  if (!isMonth(month)) throw new TypeError("月份格式必須為 YYYY-MM。 ");
  const active = records.filter((record) => record.status === "saved");
  const budgetByCategory = new Map();
  const actualByCategory = new Map();
  const recordedLabelsByCategory = new Map();
  for (const record of active) {
    const categoryKey = record.flowType + ":" + record.categoryId;
    const key = categoryKey + ":" + (record.customLabel ?? "");
    if (record.recordKind === "budget" && record.month <= month || record.recordKind === "actual" && record.month === month) {
      const labels = recordedLabelsByCategory.get(categoryKey) ?? new Set();
      labels.add(record.customLabel ?? "");
      recordedLabelsByCategory.set(categoryKey, labels);
    }
    if (record.recordKind === "budget" && record.month <= month) {
      const current = budgetByCategory.get(key);
      if (!current || record.month > current.month || (record.month === current.month && record.recordedAt > current.recordedAt)) budgetByCategory.set(key, record);
    }
    if (record.recordKind === "actual" && record.month === month) {
      const current = actualByCategory.get(key);
      if (!current || record.recordedAt > current.recordedAt) actualByCategory.set(key, record);
    }
  }
  const rows = Object.entries(FLOW_CATEGORIES).flatMap(([flowType, categories]) => categories.flatMap((category) => {
    const categoryKey = flowType + ":" + category.id;
    const labels = [...(recordedLabelsByCategory.get(categoryKey) ?? new Set([""]))];
    return labels.map((customLabel) => {
    const key = categoryKey + ":" + customLabel;
    const budgetRecord = budgetByCategory.get(key) ?? null;
    const actualRecord = actualByCategory.get(key) ?? null;
    const canCompare = budgetRecord?.amountMinor !== null && budgetRecord?.amountMinor !== undefined &&
      actualRecord?.amountMinor !== null && actualRecord?.amountMinor !== undefined && budgetRecord.currency === actualRecord.currency;
    const varianceMinor = canCompare ? (BigInt(actualRecord.amountMinor) - BigInt(budgetRecord.amountMinor)).toString() : null;
    return {
      flowType,
      categoryId: category.id,
      label: customLabel || category.label,
      categoryLabel: category.label,
      meaning: category.meaning,
      budgetStatus: stateOf(budgetRecord),
      budget: presentRecord(budgetRecord),
      actualStatus: stateOf(actualRecord),
      actual: presentRecord(actualRecord),
      varianceMinor,
      varianceStatus: varianceMinor === null ? "not_comparable" : varianceMinor === "0" ? "on_budget" : BigInt(varianceMinor) > 0n ? "above_budget" : "below_budget"
    };
  });
  }));
  const recordedRows = rows.filter((row) => row.budget || row.actual);
  return {
    type: "monthly-cashflow-overview",
    version: MONTHLY_CASHFLOW_PLANNING_VERSION,
    planRevisionId: revisionId,
    month,
    rows,
    recordedCategoryCount: recordedRows.length,
    budgetCategoryCount: recordedRows.filter((row) => row.budget).length,
    actualCategoryCount: recordedRows.filter((row) => row.actual).length,
    comparisonCount: recordedRows.filter((row) => row.varianceMinor !== null).length,
    readOnly: true,
    limitations: ["預算和實際按分類及月份逐項並列；實際是已結束月份的整月合計，不接受月中截至目前累計；沒有記錄的分類不當作零。", "差額只表示實際金額與預算金額的算術差異，不表示預算是否合適或家庭財務是否健康。", "支出為分類合計，不是逐筆交易帳；不跨幣別合計。"]
  };
}
