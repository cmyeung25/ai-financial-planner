import { GOAL_CATEGORY_IDS } from "../domain/financial-planning-taxonomy.mjs";

/**
 * Optional planning topics for guided discovery when a user is unsure where to start.
 * These entries are conversation prompts only; they are not eligibility rules,
 * financial advice, priority rankings, or deterministic calculation inputs.
 */
export const PLANNING_DISCOVERY_TOPICS = Object.freeze({
  version: "northstar-planning-discovery-topics@1.1.0",
  usage: "conversation_prompt_only",
  // Life-stage patterns are usable only when the user has described the
  // situation. They select possible conversation topics, never required goals.
  selfReportedLifeStagePatterns: Object.freeze([
    Object.freeze({
      patternId: "starting-independent-life",
      label: "開始獨立生活或建立自己的財務安排",
      contextExamples: "用戶自述剛開始工作、搬出來住或開始管理自己的收支",
      topicGoalCategories: Object.freeze(["career", "housing", "emergency_reserve"])
    }),
    Object.freeze({
      patternId: "combining-household-finances",
      label: "組織家庭或改變共同財務安排",
      contextExamples: "用戶自述結婚、同居、共同安排家庭開支或家庭財務範圍有變",
      topicGoalCategories: Object.freeze(["housing", "emergency_reserve", "debt_reduction"])
    }),
    Object.freeze({
      patternId: "raising-children",
      label: "迎接或照顧成長中的子女",
      contextExamples: "用戶自述有新成員、育兒安排改變或正在考慮教育安排",
      topicGoalCategories: Object.freeze(["caregiving", "education", "housing"])
    }),
    Object.freeze({
      patternId: "career-or-income-transition",
      label: "轉工、自僱或收入安排轉變",
      contextExamples: "用戶自述轉職、收入不穩、自僱、停薪或工作時間改變",
      topicGoalCategories: Object.freeze(["career", "emergency_reserve", "debt_reduction"])
    }),
    Object.freeze({
      patternId: "supporting-multiple-generations",
      label: "同時承擔多代照顧責任",
      contextExamples: "用戶自述同時照顧子女、長者或其他家庭成員，或相關責任有變",
      topicGoalCategories: Object.freeze(["caregiving", "education", "retirement"])
    }),
    Object.freeze({
      patternId: "preparing-for-retirement",
      label: "開始準備退休或改變退休時間",
      contextExamples: "用戶自述正在考慮退休時間、退休生活或退休後收入安排",
      topicGoalCategories: Object.freeze(["retirement", "housing", "emergency_reserve"])
    }),
    Object.freeze({
      patternId: "adjusting-in-retirement",
      label: "退休後調整生活和財務安排",
      contextExamples: "用戶自述已退休，並想檢視日常開支、居住或照顧安排",
      topicGoalCategories: Object.freeze(["retirement", "housing", "caregiving"])
    })
  ]),
  topics: Object.freeze([
    Object.freeze({
      goalCategory: "housing",
      label: "住屋安排",
      contextExamples: "用戶提及搬屋、置業、租住安排改變或住屋成本",
      starterQuestion: "住屋安排近期有沒有改變，或者你想先檢視這個方向？"
    }),
    Object.freeze({
      goalCategory: "education",
      label: "教育安排",
      contextExamples: "用戶提及子女或家庭成員的教育、培訓或相關支出",
      starterQuestion: "教育安排或相關支出，是否你現階段想了解的方向？"
    }),
    Object.freeze({
      goalCategory: "career",
      label: "工作與收入變化",
      contextExamples: "用戶提及轉工、暫停工作、自僱或工作安排可能改變",
      starterQuestion: "工作或收入安排有沒有可能改變，值得一併檢視？"
    }),
    Object.freeze({
      goalCategory: "caregiving",
      label: "照顧安排",
      contextExamples: "用戶提及照顧子女、長者、伴侶或其他家庭成員",
      starterQuestion: "照顧家人的安排，有沒有你想納入財務檢視的部分？"
    }),
    Object.freeze({
      goalCategory: "emergency_reserve",
      label: "收入變化與應急緩衝",
      contextExamples: "用戶提及收入不穩、工作變化、突發支出或對短期資金感到不安",
      starterQuestion: "你想先看看目前的收入和支出安排，還是先談談短期資金方面的擔心？"
    }),
    Object.freeze({
      goalCategory: "debt_reduction",
      label: "借貸與還款安排",
      contextExamples: "用戶提及貸款、按揭、信用卡結欠或還款壓力",
      starterQuestion: "現有借貸或還款安排，是否你想先了解的部分？"
    }),
    Object.freeze({
      goalCategory: "retirement",
      label: "退休生活與收入",
      contextExamples: "用戶自述正在準備退休、接近退休或想了解退休後的生活安排",
      starterQuestion: "退休時間或退休後的收入安排，是否你想開始檢視的方向？"
    })
  ])
});

for (const topic of PLANNING_DISCOVERY_TOPICS.topics) {
  if (!GOAL_CATEGORY_IDS.includes(topic.goalCategory)) {
    throw new Error("Planning discovery topic has an unregistered goal category: " + topic.goalCategory);
  }
}

const patternIds = new Set();
for (const pattern of PLANNING_DISCOVERY_TOPICS.selfReportedLifeStagePatterns) {
  if (!/^[a-z0-9-]+$/u.test(pattern.patternId) || patternIds.has(pattern.patternId) ||
      !pattern.label.trim() || !pattern.contextExamples.trim() ||
      !Array.isArray(pattern.topicGoalCategories) || pattern.topicGoalCategories.length === 0 ||
      new Set(pattern.topicGoalCategories).size !== pattern.topicGoalCategories.length ||
      pattern.topicGoalCategories.some((category) => !GOAL_CATEGORY_IDS.includes(category))) {
    throw new Error("Invalid or duplicate self-reported life-stage discovery pattern: " + pattern.patternId);
  }
  patternIds.add(pattern.patternId);
}
