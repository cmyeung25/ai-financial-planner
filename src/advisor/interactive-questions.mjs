// Question wording and choices are owned by the platform. Model proposals select topics only.
export const questionTopics = Object.freeze(["goal", "currency", "income", "incomePeriod", "cash"]);
export const questionReasons = Object.freeze(["start", "income", "currency", "cash"]);

const catalog = {
  goal: { prompt: "你今次想處理邊幾方面嘅財務需要？", kind: "multi", options: [
    ["cashflow", "整理每月收支"], ["reserve", "建立應急儲備"], ["housing", "住屋或按揭"],
    ["investment", "投資規劃"], ["retirement", "退休規劃"], ["other", "其他或未決定"] ] },
  currency: { prompt: "呢筆金額主要用邊種貨幣？", kind: "single", options: [
    ["HKD", "港元"], ["USD", "美元"], ["CNY", "人民幣"], ["GBP", "英鎊"], ["EUR", "歐元"], ["other", "其他或未確定"] ] },
  income: { prompt: "你想整理嘅收入大約係幾多？", kind: "text" },
  incomePeriod: { prompt: "呢筆收入係按咩期間計？", kind: "single", options: [
    ["monthly", "每月"], ["annual", "每年"], ["weekly", "每週"], ["other", "其他或未確定"] ] },
  cash: { prompt: "你目前可動用嘅現金大約有幾多？", kind: "text" }
};
const reasons = {
  start: "可以由你最想處理嘅目標開始，再逐步整理相關資料。",
  income: "先了解收入嘅情況，方便之後整理每月收支。",
  currency: "確認貨幣可以避免將不同幣別嘅金額混埋。",
  cash: "了解可動用嘅現金，有助之後檢視應急儲備。"
};

export function composeQuestionInteraction(topics, reason) {
  if (!Array.isArray(topics) || !topics.length || topics.length > 3 ||
      new Set(topics).size !== topics.length || topics.some(t => !questionTopics.includes(t)) ||
      !questionReasons.includes(reason) ||
      !({start:["goal"],income:["income","incomePeriod"],currency:["currency"],cash:["cash"]}[reason]
        .some(t => topics.includes(t)))) return null;
  return {
    interaction: { version: 1, questions: topics.map(topic => {
      const { prompt, kind, options = [] } = catalog[topic];
      return { topic, prompt, kind, options: options.map(([optionId, label]) => ({ optionId, label })), allowSkip: true };
    }) },
    narrative: reasons[reason]
  };
}
