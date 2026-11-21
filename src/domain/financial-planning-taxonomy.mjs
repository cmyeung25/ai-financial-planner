/**
 * Canonical identifiers and plain-language meanings for planning records.
 * This taxonomy describes stored data; it does not define suitability,
 * recommendation, readiness, or calculation policy.
 */
export const FINANCIAL_PLANNING_TAXONOMY_VERSION = "northstar-financial-planning-taxonomy@1.1.0";

export const GOAL_CATEGORY_DEFINITIONS = Object.freeze([
  Object.freeze({ id: "housing", label: "住屋安排", meaning: "居住、租住或置業方向。" }),
  Object.freeze({ id: "education", label: "教育安排", meaning: "教育、培訓或相關支出方向。" }),
  Object.freeze({ id: "retirement", label: "退休生活", meaning: "退休時間或退休後生活安排。" }),
  Object.freeze({ id: "career", label: "工作與收入變化", meaning: "工作、事業或收入安排方向。" }),
  Object.freeze({ id: "caregiving", label: "照顧安排", meaning: "照顧家庭成員或相關支援方向。" }),
  Object.freeze({ id: "emergency_reserve", label: "短期資金緩衝", meaning: "用戶明確提出的應急儲備或短期資金方向。" }),
  Object.freeze({ id: "debt_reduction", label: "借貸與還款", meaning: "借貸餘額或還款安排方向。" }),
  Object.freeze({ id: "other", label: "其他方向", meaning: "用戶確認但未納入上述分類的持續方向。" }),
  Object.freeze({ id: "unclassified", label: "尚未分類", meaning: "方向已記錄，但資料不足以確認分類。" })
]);
export const GOAL_CATEGORY_IDS = Object.freeze(GOAL_CATEGORY_DEFINITIONS.map(({ id }) => id));

export const GOAL_STATUS_DEFINITIONS = Object.freeze([
  Object.freeze({ id: "active", label: "進行中" }),
  Object.freeze({ id: "paused", label: "暫停" }),
  Object.freeze({ id: "completed", label: "已完成" }),
  Object.freeze({ id: "abandoned", label: "已放棄" })
]);
export const GOAL_STATUS_IDS = Object.freeze(GOAL_STATUS_DEFINITIONS.map(({ id }) => id));

export const GOAL_PRIORITY_DEFINITIONS = Object.freeze([
  Object.freeze({ id: "essential", label: "必要" }),
  Object.freeze({ id: "important", label: "重要" }),
  Object.freeze({ id: "flexible", label: "可調整" }),
  Object.freeze({ id: "unset", label: "未設定" })
]);
export const GOAL_PRIORITY_IDS = Object.freeze(GOAL_PRIORITY_DEFINITIONS.map(({ id }) => id));

export const REVIEW_KIND_DEFINITIONS = Object.freeze([
  Object.freeze({ id: "initial_planning", label: "首次規劃" }),
  Object.freeze({ id: "periodic_review", label: "定期檢視" }),
  Object.freeze({ id: "life_event", label: "生活變化檢視" }),
  Object.freeze({ id: "goal_review", label: "目標檢視" }),
  Object.freeze({ id: "data_update", label: "資料更新檢視" })
]);
export const REVIEW_KIND_IDS = Object.freeze(REVIEW_KIND_DEFINITIONS.map(({ id }) => id));
export const REVIEW_STATUS_DEFINITIONS = Object.freeze([
  Object.freeze({ id: "open", label: "進行中" }),
  Object.freeze({ id: "completed", label: "已完成" }),
  Object.freeze({ id: "cancelled", label: "已取消" })
]);
export const REVIEW_STATUS_IDS = Object.freeze(REVIEW_STATUS_DEFINITIONS.map(({ id }) => id));

export const ACTION_ITEM_STATUS_DEFINITIONS = Object.freeze([
  Object.freeze({ id: "open", label: "未開始" }),
  Object.freeze({ id: "in_progress", label: "進行中" }),
  Object.freeze({ id: "completed", label: "已完成" }),
  Object.freeze({ id: "deferred", label: "稍後處理" }),
  Object.freeze({ id: "cancelled", label: "已取消" })
]);
export const ACTION_ITEM_STATUS_IDS = Object.freeze(ACTION_ITEM_STATUS_DEFINITIONS.map(({ id }) => id));
export const ACTION_ITEM_STATUS_TRANSITIONS = Object.freeze({
  open: Object.freeze(["in_progress", "completed", "deferred", "cancelled"]),
  in_progress: Object.freeze(["open", "completed", "deferred", "cancelled"]),
  completed: Object.freeze(["open", "in_progress"]),
  deferred: Object.freeze(["open", "in_progress", "cancelled"]),
  cancelled: Object.freeze([])
});

const financialItemKindDefinitions = [
  {
    id: "asset", label: "資產", amountRecord: "balance_observation",
    categories: [
      ["cash", "現金", "現金項目；餘額另以指定日期觀察記錄。"],
      ["deposit", "存款", "存款項目；餘額另以指定日期觀察記錄。"],
      ["investment", "投資資產", "投資項目分類；不代表風險或適合性判斷。"],
      ["property", "物業", "物業資產項目；估值另以指定日期觀察記錄。"],
      ["pension", "退休資產", "退休相關資產項目；估值另以指定日期觀察記錄。"],
      ["other", "其他資產", "未列於其他分類的資產項目。"],
      ["unclassified", "尚未分類資產", "資產項目已記錄，但分類仍未知。"]
    ]
  },
  {
    id: "liability", label: "負債", amountRecord: "balance_observation",
    categories: [
      ["mortgage", "按揭", "按揭負債項目；欠款餘額另以指定日期觀察記錄。"],
      ["loan", "貸款", "貸款負債項目；欠款餘額另以指定日期觀察記錄。"],
      ["credit_card", "信用卡欠款", "信用卡負債項目；欠款餘額另以指定日期觀察記錄。"],
      ["other", "其他負債", "未列於其他分類的負債項目。"],
      ["unclassified", "尚未分類負債", "負債項目已記錄，但分類仍未知。"]
    ]
  },
  {
    id: "income", label: "收入", amountRecord: "financial_fact_current_flow",
    categories: [
      ["salary", "薪金收入", "薪金收入項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["business", "業務收入", "業務收入項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["rental", "租金收入", "租金收入項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["interest", "利息收入", "利息收入項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["investment", "投資收入", "投資收入項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["benefit", "福利及津貼", "福利或津貼收入項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["other", "其他收入", "未列於其他分類的收入項目。"],
      ["unclassified", "尚未分類收入", "收入項目已記錄，但分類仍未知。"]
    ]
  },
  {
    id: "expense", label: "支出", amountRecord: "financial_fact_current_flow",
    categories: [
      ["housing", "住屋支出", "住屋相關支出項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["daily_essentials", "日常必需開支", "日常食物及個人必需用品；金額由連結的 current_flow_amount Fact 記錄。"],
      ["transport", "交通", "公共交通、車輛及日常出行支出。"],
      ["household", "家用及家庭開支", "家庭共同開支、家居帳單及家務支出。"],
      ["childcare", "育兒及照顧", "托兒、照顧服務及育兒用品。"],
      ["education", "教育支出", "教育相關支出項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["care", "照顧支出", "照顧相關支出項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["living", "生活支出", "日常生活支出項目；金額由連結的 current_flow_amount Fact 記錄。"],
      ["travel", "旅遊", "旅遊交通、住宿及其他相關開支。"],
      ["debt_repayment", "債務還款", "貸款、信用卡及其他債務還款支出。"],
      ["healthcare", "醫療及健康", "醫療及健康相關支出。"],
      ["subscriptions", "訂閱及通訊", "通訊、媒體及其他定期訂閱支出。"],
      ["insurance", "保險支出", "保險支出項目；分類不代表產品評估。"],
      ["tax", "稅項支出", "稅項支出項目；分類不代表稅務建議。"],
      ["other", "其他支出", "未列於其他分類的支出項目。"],
      ["unclassified", "尚未分類支出", "支出項目已記錄，但分類仍未知。"]
    ]
  }
].map((kind) => Object.freeze({
  id: kind.id,
  label: kind.label,
  amountRecord: kind.amountRecord,
  categories: Object.freeze(kind.categories.map(([id, label, meaning]) => Object.freeze({ id, label, meaning })))
}));

export const FINANCIAL_ITEM_KIND_DEFINITIONS = Object.freeze(financialItemKindDefinitions);
export const FINANCIAL_ITEM_KIND_IDS = Object.freeze(FINANCIAL_ITEM_KIND_DEFINITIONS.map(({ id }) => id));
export const FINANCIAL_ITEM_CATEGORIES_BY_KIND = Object.freeze(Object.fromEntries(
  FINANCIAL_ITEM_KIND_DEFINITIONS.map(({ id, categories }) => [id, Object.freeze(categories.map(({ id: categoryId }) => categoryId))])
));
export const FINANCIAL_ITEM_CATEGORY_DEFINITIONS = Object.freeze(
  FINANCIAL_ITEM_KIND_DEFINITIONS.flatMap(({ id: kindId, label: kindLabel, amountRecord, categories }) =>
    categories.map((category) => Object.freeze({ ...category, kindId, kindLabel, amountRecord }))
  )
);
export const FINANCIAL_ITEM_CATEGORY_IDS = Object.freeze([...new Set(FINANCIAL_ITEM_CATEGORY_DEFINITIONS.map(({ id }) => id))]);

export const PROJECTION_METRIC_DEFINITIONS = Object.freeze([
  Object.freeze({ id: "net_worth", label: "淨資產", meaning: "名稱只作指標識別；納入規則待金融審閱。" }),
  Object.freeze({ id: "liquid_capital", label: "流動資本", meaning: "名稱只作指標識別；可用性與納入規則待金融審閱。" }),
  Object.freeze({ id: "investable_capital", label: "可投資資本", meaning: "名稱只作指標識別；可投資性與納入規則待金融審閱。" })
]);
export const PROJECTION_METRIC_IDS = Object.freeze(PROJECTION_METRIC_DEFINITIONS.map(({ id }) => id));

export function getFinancialItemCategoryDefinition(kindId, categoryId) {
  return FINANCIAL_ITEM_CATEGORY_DEFINITIONS.find((definition) => definition.kindId === kindId && definition.id === categoryId) ?? null;
}
