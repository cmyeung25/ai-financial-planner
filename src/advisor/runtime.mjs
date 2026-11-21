import { randomUUID } from "node:crypto";
import { Agent, Runner, Usage, setTracingDisabled, tool as agentTool } from "@openai/agents";
import { z } from "zod";
import { parseMoneyToCents } from "../domain/money.mjs";
import {
  FINANCIAL_ITEM_CATEGORY_IDS,
  FINANCIAL_ITEM_KIND_IDS,
  GOAL_CATEGORY_IDS,
  GOAL_PRIORITY_IDS,
  GOAL_STATUS_IDS,
  REVIEW_KIND_IDS,
  PROJECTION_METRIC_IDS
} from "../domain/financial-planning-taxonomy.mjs";
import { BUDGET_FORM } from "../platform/intake-schema.mjs";
import { CapabilityError } from "../platform/capabilities.mjs";
import { INTAKE_FIELD_ALIASES, hasUnsupportedIntakeFrequency } from "../platform/intake-aliases.mjs";
import { explicitlyRequestsActualObservation, explicitlyRequestsHouseholdRelationshipRecord, explicitlyRequestsUnchangedActualObservation, hasFirstPersonHouseholdRelationship, requestedCashflowChartId } from "../platform/intent-policy.mjs";
import { FINANCIAL_TOOLKIT_PACKAGES } from "../domain/financial-toolkit-analysis.mjs";
const MAX_TOOL_STEPS = 10;
setTracingDisabled(true);

function moneyAmountFromCents(amountCents) {
  const cents = BigInt(String(amountCents));
  const whole = cents / 100n;
  const fraction = cents % 100n;
  return fraction === 0n
    ? whole.toString()
    : whole.toString() + "." + String(fraction).padStart(2, "0").replace(/0$/u, "");
}

function extractSessionNote(text) {
  const patterns = [
    /(?:請)?(?:幫我)?(?:記低|記下)(?:以下|這句|這點|一下)?[：:，,\s]+(.+)$/u,
    /(?:請)?(?:幫我)?做(?:一個|份)?(?:會談)?筆記[：:，,\s]+(.+)$/u,
    /(?:請)?(?:幫我)?備忘[：:，,\s]+(.+)$/u,
    /(?:please\s+)?(?:note|record)(?:\s+this)?[：:，,\s]+(.+)$/iu
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    const noteText = match?.[1]?.trim();
    if (noteText && noteText.length <= 500) return noteText;
  }
  return null;
}

function explicitTargetRent(text) {
  const patterns = [
    /(?:新屋|新居|新單位)[^。！？；\n]{0,12}?(?:月租|租金)[^\d$]{0,16}(?:HKD|HK\$|港幣|港元|\$)?\s*([\d,]+(?:\.\d{1,2})?)/iu,
    /(?:新租金|目標租金|預計租金)[^\d$]{0,16}(?:HKD|HK\$|港幣|港元|\$)?\s*([\d,]+(?:\.\d{1,2})?)/iu,
    /搬(?:到|去|入)[^。！？；\n]{0,24}?(?:租金|租盤)[^$0-9]{0,12}(?:HKD|HK\$|港幣|港元|\$)?\s*([\d,]+(?:\.\d{1,2})?)/iu
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match) continue;
    if (hasUnsupportedMagnitude(match[0]) || hasUnsupportedIntakeFrequency(match[0])) continue;
    try {
      return {
        fieldId: "target_rent",
        amountCents: parseMoneyToCents(match[1]),
        sourceExcerpt: match[0].slice(0, 100)
      };
    } catch {
      return null;
    }
  }
  return null;
}

function hasUnsupportedMagnitude(text) {
  return /\d[\d,]*(?:\.\d{1,2})?\s*(?:萬|千|百|k|K)(?:元|蚊)?/u.test(text);
}

function findBudgetMentions(text) {
  const mentions = [];
  for (const [fieldId, pattern] of Object.entries(INTAKE_FIELD_ALIASES)) {
    const globalPattern = new RegExp(pattern.source, "gu");
    for (const match of text.matchAll(globalPattern)) {
      mentions.push({ fieldId, start: match.index, end: match.index + match[0].length, alias: match[0] });
    }
  }
  return mentions.sort((left, right) => left.start - right.start || left.end - right.end);
}

function extractBudgetValues(text, includeContext = false) {
  const mentions = findBudgetMentions(text);
  const result = [];
  for (let index = 0; index < mentions.length; index += 1) {
    const mention = mentions[index];
    const nextMention = mentions[index + 1];
    const end = nextMention?.start ?? text.length;
    const segment = text.slice(mention.end, end);
    if (hasUnsupportedMagnitude(segment) || hasUnsupportedIntakeFrequency(mention.alias + segment)) continue;
    const amountMatches = [...segment.matchAll(/(?:HKD|HK\$|港幣|港元|\$)?\s*(\d[\d,]*(?:\.\d{1,2})?)/giu)];
    if (amountMatches.length !== 1) continue;
    const amountMatch = amountMatches[0];
    let amountCents;
    try { amountCents = parseMoneyToCents(amountMatch[1]); }
    catch { continue; }
    const excerptEnd = mention.end + amountMatch.index + amountMatch[0].length;
    const needsContext = includeContext || mention.fieldId === "monthly_income";
    const priorBreaks = needsContext
      ? [text.lastIndexOf("。", mention.start), text.lastIndexOf("！", mention.start), text.lastIndexOf("？", mention.start), text.lastIndexOf("；", mention.start), text.lastIndexOf("，", mention.start), text.lastIndexOf(",", mention.start), text.lastIndexOf("、", mention.start), text.lastIndexOf("\n", mention.start)]
      : [mention.start - 1];
    const excerptStart = Math.max(...priorBreaks) + 1;
    result.push({
      fieldId: mention.fieldId,
      amountCents,
      sourceExcerpt: text.slice(excerptStart, excerptEnd).trim()
    });
  }
  const rent = explicitTargetRent(text);
  if (rent && !result.some((item) => item.fieldId === "target_rent")) {
    result.push({
      ...rent,
    });
  }
  return result;
}

function asksForCashflowExplanation(text) {
  return /(?:(?:點解|為什麼|為何|如何|怎樣|點樣|計算來源|逐項拆解).{0,16}(?:數字|結果|現金流|餘額|試算|計算|租金)|(?:數字|結果|現金流|餘額|試算|計算).{0,16}(?:點解|為什麼|為何|來源|點樣|怎樣))/u.test(text);
}

function asksForBudgetCoverage(text) {
  return /(?:還差|仲差|缺少|欠缺|還缺|仲有咩|還有什麼|還要提供|需要提供|要填什麼|要填咩|資料夠唔夠|資料是否足夠).{0,16}(?:資料|欄位|提供|填|完整|分析)?/u.test(text) ||
    /(?:資料|欄位).{0,12}(?:還差|仲差|缺少|欠缺|未齊|未填|未知)/u.test(text);
}

function parseBudgetUpdates(text) {
  const mentions = findBudgetMentions(text);
  const occurrences = new Map();
  for (const mention of mentions) {
    occurrences.set(mention.fieldId, (occurrences.get(mention.fieldId) ?? 0) + 1);
  }
  const updates = [];
  for (let index = 0; index < mentions.length; index += 1) {
    const mention = mentions[index];
    const nextMention = mentions[index + 1];
    const segment = text.slice(mention.end, nextMention?.start ?? text.length);
    if (occurrences.get(mention.fieldId) !== 1) continue;
    if (/(暫時未知|未知道|未知|唔知|不清楚|未確定)/u.test(segment)) {
      updates.push({
        fieldId: mention.fieldId,
        status: "unknown",
        amount: null,
        certainty: null,
        sourceExcerpt: text.slice(mention.start, nextMention?.start ?? text.length).trim().slice(0, 100)
      });
      continue;
    }
    if (hasUnsupportedMagnitude(segment) || hasUnsupportedIntakeFrequency(mention.alias + segment)) continue;
    const amountMatches = [...segment.matchAll(/(?:HKD|HK\$|港幣|港元|\$)?\s*(\d[\d,]*(?:\.\d{1,2})?)/giu)];
    if (amountMatches.length !== 1) continue;
    let amountCents;
    try { amountCents = parseMoneyToCents(amountMatches[0][1]); }
    catch { continue; }
    const amountMatch = amountMatches[0];
    const sourceExcerpt = text.slice(mention.start, nextMention?.start ?? text.length).trim().slice(0, 100);
    updates.push({
      fieldId: mention.fieldId,
      status: "provided",
      amount: moneyAmountFromCents(amountCents),
      certainty: /(大約|大概|估計|估算|左右|約)/u.test(segment) ? "estimate" : "confirmed",
      sourceExcerpt
    });
  }
  return updates;
}

function relatesToBudget(text) {
  return /(搬屋|搬大|租屋|租樓|租盤|租金|國際學校|學費|托兒|育兒|BB|小朋友|家庭預算|現金流|每月收支|每月開支|收入|月薪|開支)/iu.test(text);
}

function isAutoSaveCandidate(candidate, sourceText = candidate.sourceExcerpt) {
  const source = candidate.sourceExcerpt;
  if (!["monthly_income", "current_rent", "monthly_commitments", "care_education"].includes(candidate.fieldId) ||
      source.length > 100 || !/(?:HKD|HK\$|港幣|港元)/iu.test(source) ||
      !/(?:家庭|全家|我哋|我們)/u.test(sourceText) || !/(?:每月|每個月|月薪|月入|月租|月供)/u.test(sourceText) ||
      /(?:朋友|同事|鄰居|親戚|佢的|佢嘅|如果|假如|若果|假設|假想|預計|目標|新租金|搬屋|打算|考慮|可能會|方案|比較)/u.test(source)) return false;
  if (candidate.fieldId === "monthly_income") return /(?:家庭每月實收收入|每月實收收入|家庭每月收入)/u.test(source) && /(?:實收|稅後|扣稅後)/u.test(source);
  if (candidate.fieldId === "current_rent") return /(?:目前|現時|依家|而家)/u.test(source) && /(?:租金|月租)/u.test(source);
  return true;
}

function conversationFactCandidates(text, history = []) {
  const sources = [
    ...(Array.isArray(history) ? history.filter((item) => item?.role === "user" && typeof item.content === "string").map((item) => item.content) : []),
    text
  ];
  const byField = new Map();
  for (const source of sources) {
    for (const candidate of extractBudgetValues(source, true).filter((item) => isAutoSaveCandidate(item, source))) {
      const items = byField.get(candidate.fieldId) ?? [];
      items.push({ ...candidate, certainty: /(?:大約|大概|估計|估算|左右|約)/u.test(candidate.sourceExcerpt) ? "estimate" : "confirmed" });
      byField.set(candidate.fieldId, items);
    }
  }
  return [...byField.values()]
    .filter((items) => new Set(items.map((item) => item.fieldId + ":" + item.amountCents + ":" + item.certainty)).size === 1)
    .map((items) => items.at(-1));
}

// This deterministic pattern-based advisor is an offline fixture only.
// Model-backed routes select from the platform tool directory and do not use these patterns.
export class SyntheticAdvisorModel {
  constructor() {
    this.providerMode = "synthetic-local-fixture";
  }

  async complete({ phase, text, toolResult, history = [] }) {
    if (phase === "understand_intent") {
      if (explicitlyRequestsActualObservation(text)) {
        return {
          type: "tool_call",
          name: "canvas.present_actual_observation_form",
          arguments: { observationAction: explicitlyRequestsUnchangedActualObservation(text) ? "unchanged" : "record" }
        };
      }
      const noteText = extractSessionNote(text);
      if (noteText && extractBudgetValues(noteText).length === 0 && !explicitlyRequestsHouseholdRelationshipRecord(text)) {
        return {
          type: "tool_call",
          name: "canvas.add_session_note",
          arguments: { noteText, intentExcerpt: text.slice(0, 200) }
        };
      }
      const asksToUsePriorFacts = /(?:用|按|根據|根據|沿用|剛才|剛剛|之前|上面|先前).{0,16}(?:資料|數字|收入|租金|開支|收支|試算|比較|分析)|(?:試算|比較|分析).{0,16}(?:剛才|之前|上面|先前|資料|數字)/u.test(text);
      const currentFacts = conversationFactCandidates(text);
      const priorFacts = asksToUsePriorFacts ? conversationFactCandidates("", history) : [];
      const directFacts = currentFacts.length > 0 ? currentFacts : priorFacts;
      const statedIncome = extractBudgetValues(text, true).find((candidate) => candidate.fieldId === "monthly_income");
      const thirdPartyFinance = /(?:我(?:的|個|嘅)?(?:朋友|同事|鄰居|親戚)|朋友(?:的|個|嘅)|佢(?:的|個|嘅))/u.test(text) &&
        /(?:收入|租金|開支|現金流|財務|預算|月薪)/u.test(text);
      if (thirdPartyFinance) {
        return { type: "final", message: "這句提到的是其他人的資料，我不會把它放進你的家庭計劃。你可以只提供自己希望整理的家庭資料。" };
      }
      if (statedIncome && (!/(?:家庭|全家|我哋|我們)/u.test(statedIncome.sourceExcerpt) || !/(?:實收|稅後|扣稅後)/u.test(statedIncome.sourceExcerpt))) {
        return {
          type: "final",
          message: !/(?:家庭|全家|我哋|我們)/u.test(statedIncome.sourceExcerpt)
            ? "我想先分清這是個人收入還是家庭合計。你可以告訴我家庭每月扣稅後的實收金額嗎？"
            : "這筆收入我想先確認一下：是家庭每月扣稅後的實收金額嗎？"
        };
      }
      if (directFacts.length > 0 && (relatesToBudget(text) || asksToUsePriorFacts)) {
        return {
          type: "tool_call",
          name: "intake.save_conversation_facts",
          arguments: {
            updates: directFacts.map(({ fieldId, amountCents, certainty, sourceExcerpt }) => ({ fieldId, amount: moneyAmountFromCents(amountCents), certainty, sourceExcerpt }))
          }
        };
      }
      const chartId = requestedCashflowChartId(text);
      if (chartId) {
        return {
          type: "tool_call",
          name: "canvas.show_chart",
          arguments: { chartId }
        };
      }
      if (asksForCashflowExplanation(text)) {
        return {
          type: "tool_call",
          name: "evidence.explain_current_cashflow",
          arguments: {}
        };
      }
      if (asksForBudgetCoverage(text)) {
        return {
          type: "tool_call",
          name: "planning.get_coverage",
          arguments: {}
        };
      }
      const thirdPartyRelationship = /(?:我(?:的|個|嘅)?(?:朋友|同事|鄰居|親戚)|朋友(?:的|個|嘅)|佢(?:的|個|嘅)).{0,20}(?:BB|小朋友|孩子|仔仔|囡囡|兒子|女兒|伴侶|另一半|先生|太太|丈夫|妻子|老公|老婆)/u.test(text);
      const explicitRelationship = hasFirstPersonHouseholdRelationship(text);
      const lifeEventOnly = /(BB|新生兒|小朋友|孩子|出世|家庭關係|伴侶|另一半|先生|太太|丈夫|妻子|老公|老婆)/iu.test(text) &&
        !/(搬|租|住屋|學費|教育|學校|托兒|育兒|照顧|預算|收支|現金流|月薪|收入)/iu.test(text);
      if (thirdPartyRelationship && lifeEventOnly) {
        return {
          type: "final",
          message: "你提到的家庭關係可能屬於第三者。我不會把第三者加入你的家庭計劃；如要記錄本人家庭關係，請明確說明。姓名、生日和家庭範圍不會由這句話推斷。"
        };
      }
      if (explicitRelationship && explicitlyRequestsHouseholdRelationshipRecord(text)) {
        return {
          type: "tool_call",
          name: "household.save_member_from_conversation",
          arguments: { sourceExcerpt: text }
        };
      }
      if (explicitRelationship && lifeEventOnly) {
        return {
          type: "final",
          message: "你提到最近有家庭變化。你最想先安排哪一件事？例如住屋、照顧與教育開支，或目前每月收支。你可以先選一件，不用一次整理整個家庭資料。"
        };
      }
      if (!relatesToBudget(text)) {
        return {
          type: "final",
          message: "你最想先處理哪一項？可以只講搬屋、照顧孩子和教育費，或每月收支其中一件；未提供的資料會保持不清楚。"
        };
      }
      if (lifeEventOnly) {
        return {
          type: "final",
          message: "聽起來最近有重要生活變化。你最想先安排哪一件事？例如住屋、照顧與教育，或目前每月收支。你可以先選一件，不用一次整理整個家庭資料。"
        };
      }
      const prefillCandidates = extractBudgetValues(text);
      return {
        type: "tool_call",
        name: "canvas.present_intake_form",
        arguments: {
          formId: "family-budget-v2",
          prefillCandidates
        }
      };
    }
    if (phase === "convert_session_note") {
      const prefillCandidates = extractBudgetValues(text).filter((candidate) => candidate.sourceExcerpt.length <= 100);
      if (prefillCandidates.length === 0) {
        return {
          type: "final",
          message: "這項筆記暫時沒有可記錄的每月收入、租金或開支金額。我會保留原筆記，不會新增資料。"
        };
      }
      return {
        type: "tool_call",
        name: "canvas.present_intake_form",
        arguments: { formId: "family-budget-v2", prefillCandidates }
      };
    }
    if (phase === "update_form_draft") {
      const updates = parseBudgetUpdates(text);
      if (updates.length === 0) {
        return {
          type: "final",
          message: "我還未弄清楚這句話要改表格的哪一項。你可以直接在表格修改，或告訴我項目、金額是否估算，以及開始月份。"
        };
      }
      return {
        type: "tool_call",
        name: "intake.update_session_draft",
        arguments: { formId: "family-budget-v2", updates }
      };
    }
    if (phase === "explain_conversation_fact_save") {
      const saved = toolResult?.result?.status === "saved";
      const alreadySaved = toolResult?.result?.status === "already_saved";
      const needsReview = toolResult?.result?.status === "needs_review";
      return {
        type: "final",
        message: saved
          ? "好，我記下你剛才提到的資料。其他未提到的先留白；你可以繼續跟我說，想一次整理幾項時我再開表格。"
          : alreadySaved
            ? "這項資料已經記下，不會重複新增。你可以繼續跟我說其他收支。"
            : needsReview
              ? "我看到已有另一個金額，剛才提到的資料還未更新。請先檢查一下，再告訴我應以哪個為準。"
              : "這筆資料我還未記下。可以再告訴我它是家庭每月的港元金額嗎？"
      };
    }
    if (phase === "explain_form") {
      const hasPrefill = Object.keys(toolResult.result.prefill ?? {}).length > 0;
      return {
        type: "final",
        message: hasPrefill
          ? "明白，剛才提到的新租金我已填好，請看看是否正確。其他項目可以估算或先留空。"
          : "明白，我們先整理住屋、孩子照顧和教育費。你可以逐項填，也可以在對話慢慢補；要一起查看幾項時，這張表會比較方便。"
      };
    }
    if (phase === "explain_actual_observation_form") {
      if (toolResult?.result?.type === "actual-observation-form" && toolResult.result.observationAction === "unchanged") {
        return {
          type: "final",
          message: toolResult.result.available
          ? "我會先列出可沿用的一筆記錄，再請你提供較後的日期。確認前不會記錄。"
            : "目前沒有可沿用的現金餘額記錄，所以我不會猜金額。請先記下一筆餘額，再選擇記錄未變。"
        };
      }
      return {
        type: "final",
        message: "我會先在資料區準備一筆指定日期的現金餘額記錄。你要填日期、餘額和這個金額是否估算；現金戶口可以加一個簡稱。確認前不會記錄；確認後只會新增現金餘額記錄，不會改變計劃或計算全部財物。"
      };
    }
    if (phase === "explain_monthly_cashflow_form") {
      const isActual = toolResult?.result?.recordKind === "actual";
      return {
        type: "final",
        message: isActual
          ? "我已在資料區準備 " + (toolResult?.result?.month ?? "已結束月份") + " 的分類盤點。這裏記錄該月完整的實際收入和開支總額，會和預算分開保存；你可以只填已掌握的分類，未記錄的先留空。確認前不會保存。"
          : "我已在資料區準備分類預算。預算代表你打算每月如何安排，會從所選月份開始生效；不必一次填完所有分類，先整理最有用的項目即可。確認前不會保存。"
      };
    }
    if (phase === "explain_monthly_cashflow_overview") {
      const overview = toolResult?.result;
      if (overview?.type === "monthly-cashflow-overview") {
        return {
          type: "final",
          message: overview.comparisonCount
            ? overview.month + " 的分類預算和實際盤點已整理在資料區；其中 " + String(overview.comparisonCount) + " 個分類有可比較的金額。差額只是實際與預算的算術比較；未記錄不會當作零。"
            : overview.month + " 的資料已整理在資料區。目前沒有足夠的同分類預算和實際金額可比較；空白分類不代表零。"
        };
      }
      return { type: "final", message: "目前未能整理這個月份的分類資料；沒有更改已記錄的內容。" };
    }
    if (phase === "explain_session_note_conversion") {
      return {
        type: "final",
        message: "我按你選的對話筆記整理出要確認的資料。請檢查每項原話、金額和開始月份；其他欄位可以留空或選「我不清楚」。確認前不會記錄。"
      };
    }
    if (phase === "explain_household_member_save") {
      const outcome = toolResult?.result;
      const saved = outcome?.status === "saved" || outcome?.status === "already_saved";
      return {
        type: "final",
        message: saved
          ? "好，我已記下你清楚提供的家庭關係。姓名、出生日期和是否加入計劃還不清楚；這項記錄不會改變每月收支計算。"
          : outcome?.message ?? "我還未記下這項關係。請補充一點資料，讓我先弄清楚。"
      };
    }
    if (phase === "select_analysis") {
      return {
        type: "tool_call",
        name: "finance.project_monthly_cashflow",
        arguments: {}
      };
    }
    if (phase === "explain_session_note") {
      return {
        type: "final",
        message: "已按你的要求把內容放到資料區。這次的對話筆記只會留在這次對話中，不會加入計劃或備份，也不會用來計算結果。"
      };
    }
    if (phase === "explain_analysis") {
      const evidence = toolResult.result.evidence;
      if (evidence.coverage === "insufficient") {
        return {
          type: "final",
          message: "資料已記錄。還有幾項資料未提供，所以暫時算不出每月剩餘金額；下方會列出可以補上的項目。"
        };
      }
      return {
        type: "final",
        message: "我已記錄你確認的資料。畫面會列出每月剩餘金額、用了哪些資料和怎樣計算；這不能判斷你是否付得起。"
      };
    }
    if (phase === "explain_current_analysis") {
      const explanation = toolResult?.result;
      if (explanation?.status === "unavailable") {
        return {
          type: "final",
          message: explanation.message || "目前還沒有記錄可供查看。"
        };
      }
      if (explanation?.evidence?.coverage === "insufficient") {
        return {
          type: "final",
          message: "我查看目前資料後，發現還有重要項目未提供，所以暫時算不出每月剩餘金額。畫面會列出缺少的資料；這次沒有更改記錄。"
        };
      }
      return {
        type: "final",
        message: "我按你目前記錄的資料重新查看每項收支。畫面會列出金額和資料從哪裏來；這次只是查看，沒有更改資料。"
      };
    }
    if (phase === "explain_chart") {
      const chartId = toolResult?.chartId;
      const status = toolResult?.status;
      if (status === "needs_user_input") {
        const choices = (toolResult.choices ?? []).map((choice) => choice.label).filter((label) => typeof label === "string");
        return { type: "final", message: choices.length
          ? "我找到幾組可看的資料。請先選一組：" + choices.join("、") + "。"
          : "我需要先知道你想看哪個戶口或安排。" };
      }
      if (status === "unavailable") {
        return { type: "final", message: toolResult?.message || "目前沒有合適的已記錄資料可以畫圖。" };
      }
      if (status === "insufficient") {
        return { type: "final", message: toolResult?.message || "目前資料不足，暫時不能畫出這張圖。缺少的項目會列在右邊。" };
      }
      const messages = {
        cashflow_waterfall: "我把已記錄的收入、開支和每月餘額整理成圖表了。你可以在右邊查看各項金額和資料從哪裏來。",
        monthly_expense_breakdown: "我把已記錄的每月開支分項整理好了。右邊會列出圖表和資料來源；圖中只包括已記錄的項目。",
        monthly_income_expense_breakdown: "我按已記錄的每月收入和開支逐項整理好了。你可以在右邊看各項金額和資料來源；未列出的收支不會顯示在圖中。",
        scenario_balance_comparison: "我把目前安排和已記錄的新安排整理成比較圖了。你可以在右邊查看金額和資料來源。",
        cash_balance_history: "我把同一現金戶口在不同日期記錄的餘額整理成走勢圖了。這些記錄不代表利息或投資賺蝕。"
      };
      return {
        type: "final",
        message: messages[chartId] || "我把目前和新租金安排每月剩下的金額放在一起了。你可以在右邊查看計算用了哪些資料；這只包括已記錄的項目。"
      };
    }
    if (phase === "explain_budget_coverage") {
      return {
        type: "final",
        message: "我按目前記錄整理了每項資料的情況。你可以在下方補充或更正；未填的項目會留空，不會當成零。"
      };
    }
    return { type: "final", message: "這次已停止，沒有做其他事。" };
  }
}

function recordEvent(events, onEvent, event) {
  events.push(event);
  onEvent?.(event);
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("本次整理已取消。");
}

const FIELD_ID = z.enum(["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"]);
const SCENARIO_CHANGE = z.object({
  fieldId: z.enum(["target_rent", "care_education"]),
  amount: z.string().min(1).max(30),
  certainty: z.enum(["confirmed", "estimate"]),
  effectiveMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u).nullable().optional(),
  sourceExcerpt: z.string().min(1).max(120)
}).strict();
const BUDGET_VALUE_INPUT = z.object({
  amount: z.string().max(30).optional(),
  certainty: z.enum(["confirmed", "estimate"]).optional(),
  status: z.literal("unknown").optional(),
  effectiveMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u).nullable().optional(),
  ownerId: z.string().max(120).nullable().optional(),
  payerId: z.string().max(120).nullable().optional()
}).strict();
const BUDGET_SUBMISSION_INPUT = z.object({
  formId: z.literal("family-budget-v2"),
  values: z.object({
    monthly_income: BUDGET_VALUE_INPUT.optional(),
    current_rent: BUDGET_VALUE_INPUT.optional(),
    target_rent: BUDGET_VALUE_INPUT.optional(),
    monthly_commitments: BUDGET_VALUE_INPUT.optional(),
    care_education: BUDGET_VALUE_INPUT.optional()
  }).strict()
}).strict();
const SESSION_ANALYSIS_TARGET_INPUT = z.object({
  amount: z.string().min(1).max(30),
  sourceExcerpt: z.string().min(1).max(120)
}).strict().nullable();
function financialToolkitInputSchema(toolkit) {
  const valueFields = Object.fromEntries(toolkit.fields.map((field) => {
    let valueSchema;
    if (field.unit === "enum") {
      valueSchema = z.enum(field.options);
    } else if (field.unit === "months") {
      valueSchema = z.string().regex(/^\d{1,4}$/u).max(30);
    } else if (field.unit === "percent") {
      valueSchema = z.string().regex(/^-?\d{1,4}(?:\.\d{1,2})?$/u).max(30);
    } else {
      valueSchema = z.string().regex(field.signed ? /^-?\d+(?:\.\d{1,2})?$/u : /^\d+(?:\.\d{1,2})?$/u).max(30);
    }
    return [field.id, valueSchema.nullable().optional()];
  }));
  const sourceFields = Object.fromEntries(toolkit.fields.map((field) => [field.id, z.string().min(1).max(500).optional()]));
  return z.object({
    values: z.object(valueFields).strict(),
    sourceExcerpts: z.object(sourceFields).strict()
  }).strict();
}
const FINANCIAL_ITEM_INPUT = z.object({
  kind: z.enum(FINANCIAL_ITEM_KIND_IDS),
  category: z.enum(FINANCIAL_ITEM_CATEGORY_IDS),
  label: z.string().min(1).max(80), currency: z.string().regex(/^[A-Z]{3}$/u).nullable(),
  liquidityClass: z.enum(["immediate", "short_term", "illiquid", "restricted", "unknown", "not_applicable"]),
  investabilityClass: z.enum(["investable", "not_investable", "unknown", "not_applicable"]),
  encumbranceStatus: z.enum(["unencumbered", "encumbered", "unknown", "not_applicable"]),
  securedByFinancialItemId: z.string().max(160).nullable()
}).strict();
const BALANCE_OBSERVATION_BATCH_INPUT = z.object({
  financialItemId: z.string().min(1).max(160), amountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/u), currency: z.string().regex(/^[A-Z]{3}$/u),
  asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u), precision: z.enum(["exact", "rounded", "approximate"]),
  certainty: z.enum(["confirmed", "estimate", "assumption"]), ownerId: z.string().max(160).nullable(), payerId: z.string().max(160).nullable()
}).strict();

const TOOL_SCHEMAS = Object.freeze({
  "canvas.add_session_note": z.object({ noteText: z.string().min(1).max(500), intentExcerpt: z.string().min(1).max(200) }).strict(),
  "canvas.list_session_notes": z.object({}).strict(),
  "intake.get_session_draft": z.object({}).strict(),
  "canvas.present_actual_observation_form": z.object({
    observationAction: z.enum(["record", "unchanged"])
  }).strict(),
  "canvas.present_monthly_cashflow_form": z.object({
    recordKind: z.enum(["budget", "actual"]),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u).optional(),
    prefillCandidates: z.array(z.object({
      flowType: z.enum(["income", "expense"]),
      categoryId: z.string().max(80),
      amount: z.string().max(30).nullable(),
      certainty: z.enum(["confirmed", "estimate", "unknown"]),
      sourceExcerpt: z.string().min(1).max(120)
    }).strict()).max(25).optional()
  }).strict(),
  "cashflow.get_monthly_overview": z.object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u).optional()
  }).strict(),
  "canvas.show_chart": z.object({
    chartId: z.enum([
      "cashflow_balance_comparison",
      "monthly_income_expense_breakdown",
      "cashflow_waterfall",
      "monthly_expense_breakdown",
      "scenario_balance_comparison",
      "cash_balance_history"
    ]),
    scopeId: z.enum(["single_cash_account", "cash_on_hand"]).nullable().optional(),
    accountLabel: z.string().max(80).nullable().optional()
  }).strict().refine((input) => input.chartId === "cash_balance_history" ||
    (input.scopeId == null && input.accountLabel == null), {
    message: "Only cash balance history accepts a cash scope or account label."
  }),
  "canvas.present_intake_form": z.object({
    formId: z.literal("family-budget-v2"),
    prefillCandidates: z.array(z.object({
      fieldId: FIELD_ID,
      amountCents: z.string().regex(/^\d+$/u),
      sourceExcerpt: z.string().max(100)
    }).strict()).max(5)
  }).strict(),
  "household.save_member_from_conversation": z.object({ sourceExcerpt: z.string().min(1).max(500) }).strict(),
  "household.prepare_member_inclusion": z.object({
    personId: z.string().min(1).max(120),
    planningInclusion: z.enum(["included", "excluded"]),
    sourceExcerpt: z.string().min(1).max(300)
  }).strict(),
  "household.prepare_member_removal": z.object({
    personId: z.string().min(1).max(120),
    sourceExcerpt: z.string().min(1).max(300)
  }).strict(),
  "intake.save_conversation_facts": z.object({
    updates: z.array(z.object({
      fieldId: z.enum(["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"]),
      amount: z.string().min(1).max(30),
      certainty: z.enum(["confirmed", "estimate"]),
      sourceExcerpt: z.string().max(100),
      intentExcerpt: z.string().max(200).optional()
    }).strict()).min(1).max(5)
  }).strict(),
  "intake.update_session_draft": z.object({
    formId: z.literal("family-budget-v2"),
    updates: z.array(z.object({
      fieldId: FIELD_ID,
      status: z.enum(["provided", "unknown"]),
      amount: z.string().max(30).nullable(),
      certainty: z.enum(["confirmed", "estimate"]).nullable(),
      sourceExcerpt: z.string().max(100)
    }).strict()).min(1).max(5)
  }).strict(),
  "finance.project_monthly_cashflow": z.object({}).strict(),
  "finance.compare_session_analysis_targets": z.object({
    oneTimeCost: SESSION_ANALYSIS_TARGET_INPUT,
    monthlySavingsTarget: SESSION_ANALYSIS_TARGET_INPUT
  }).strict(),
  "evidence.explain_current_cashflow": z.object({}).strict(),
  "planning.get_scope": z.object({}).strict(),
  "planning.get_coverage": z.object({}).strict(),
  "planning.get_goals": z.object({}).strict(),
  "planning.update_goal_discovery_state": z.object({ state: z.enum(["not_discussed", "exploring", "none_for_now", "goal_led"]) }).strict(),
  "goals.prepare": z.object({
    description: z.string().min(1).max(2000),
    category: z.enum(GOAL_CATEGORY_IDS).nullable(),
    priority: z.enum(GOAL_PRIORITY_IDS).nullable(),
    targetPeriod: z.object({
      start: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
      end: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
      precision: z.enum(["exact_date", "month", "year", "range", "unknown"]),
      certainty: z.enum(["confirmed", "estimate", "assumption", "unknown", "declined"])
    }).strict().nullable(),
    financialTarget: z.object({
      measure: z.enum(["one_time_cost", "recurring_cashflow", "capital_level", "debt_balance", "other"]),
      amountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/u),
      currency: z.string().regex(/^[A-Z]{3}$/u),
      asOfDate: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
      cadence: z.enum(["one_time", "weekly", "monthly", "quarterly", "yearly"]).nullable(),
      capitalMetric: z.enum(PROJECTION_METRIC_IDS).nullable()
    }).strict().nullable()
  }).strict(),
  "goals.confirm": z.object({ draftId: z.string().min(1).max(160) }).strict(),
  "goals.revise": z.object({
    goalId: z.string().min(1).max(160),
    expectedGoalRevisionId: z.string().min(1).max(160),
    revision: z.object({
      description: z.string().min(1).max(2000),
      category: z.enum(GOAL_CATEGORY_IDS).nullable(),
      status: z.enum(GOAL_STATUS_IDS),
      priority: z.enum(GOAL_PRIORITY_IDS).nullable(),
      targetPeriod: z.object({
        start: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
        end: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
        precision: z.enum(["exact_date", "month", "year", "range", "unknown"]),
        certainty: z.enum(["confirmed", "estimate", "assumption", "unknown", "declined"])
      }).strict().nullable(),
      financialTarget: z.object({
        measure: z.enum(["one_time_cost", "recurring_cashflow", "capital_level", "debt_balance", "other"]),
        amountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/u),
        currency: z.string().regex(/^[A-Z]{3}$/u),
        asOfDate: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
        cadence: z.enum(["one_time", "weekly", "monthly", "quarterly", "yearly"]).nullable(),
        capitalMetric: z.enum(PROJECTION_METRIC_IDS).nullable()
      }).strict().nullable(),
      relatedPersonIds: z.array(z.string().min(1).max(160)).max(100),
      dependsOnGoalIds: z.array(z.string().min(1).max(160)).max(100)
    }).strict()
  }).strict(),
  "reviews.start": z.object({
    kind: z.enum(REVIEW_KIND_IDS),
    focus: z.string().max(2000).nullable()
  }).strict(),
  "reviews.list": z.object({
    limit: z.number().int().min(1).max(50).optional(),
    beforeStartedAt: z.string().datetime().optional(),
    beforeReviewSessionId: z.string().min(1).max(160).optional()
  }).strict().refine((input) =>
    (input.beforeStartedAt === undefined) === (input.beforeReviewSessionId === undefined),
  { message: "both review page cursor fields are required" }),
  "reviews.compare_plan_data": z.object({
    reviewSessionId: z.string().min(1).max(160)
  }).strict(),
  "reviews.compare_progress": z.object({
    reviewSessionId: z.string().min(1).max(160),
    goalLimit: z.number().int().min(1).max(50).optional(),
    beforeGoalId: z.string().min(1).max(160).optional(),
    limit: z.number().int().min(1).max(100).optional(),
    beforeCreatedAt: z.string().datetime().optional(),
    beforeActionItemId: z.string().min(1).max(160).optional()
  }).strict().refine((input) =>
    (input.beforeCreatedAt === undefined) === (input.beforeActionItemId === undefined),
  { message: "both progress comparison cursor fields are required" }),
  "action_items.list": z.object({
    limit: z.number().int().min(1).max(100).optional(),
    beforeCreatedAt: z.string().datetime().optional(),
    beforeActionItemId: z.string().min(1).max(160).optional()
  }).strict().refine((input) =>
    (input.beforeCreatedAt === undefined) === (input.beforeActionItemId === undefined),
  { message: "both action item page cursor fields are required" }),
  "reviews.link_context": z.object({
    reviewSessionId: z.string().min(1).max(160),
    goalRevisionRefs: z.array(z.object({ goalId: z.string().min(1).max(160), goalRevisionId: z.string().min(1).max(160) }).strict()).max(100),
    projectionRunIds: z.array(z.string().min(1).max(160)).max(100)
  }).strict(),
  "reviews.prepare_summary": z.object({
    reviewSessionId: z.string().min(1).max(160),
    overview: z.string().min(1).max(2000),
    confirmedDecisions: z.array(z.object({
      text: z.string().min(1).max(2000),
      goalIds: z.array(z.string().min(1).max(160)).max(100),
      projectionRunId: z.string().min(1).max(160).nullable()
    }).strict()).max(100),
    nextSteps: z.array(z.string().min(1).max(2000)).max(100),
    nextStepGoalIds: z.array(z.array(z.string().min(1).max(160)).max(100)).max(100).optional(),
    reviewedFactIds: z.array(z.string().min(1).max(160)).max(500),
    reviewedObservationIds: z.array(z.string().min(1).max(160)).max(500),
    reviewedAssumptionIds: z.array(z.string().min(1).max(160)).max(500)
  }).strict(),
  "reviews.confirm_summary": z.object({ reviewSessionId: z.string().min(1).max(160), draftId: z.string().min(1).max(160) }).strict(),
  "reviews.cancel": z.object({ reviewSessionId: z.string().min(1).max(160) }).strict(),
  "financial_items.list": z.object({ limit: z.number().int().min(1).max(50).optional() }).strict(),
  "financial_items.prepare": FINANCIAL_ITEM_INPUT,
  "financial_items.prepare_batch": z.object({ items: z.array(FINANCIAL_ITEM_INPUT).min(1).max(10) }).strict(),
  "financial_items.confirm": z.object({ draftId: z.string().min(1).max(160), confirmationToken: z.string().min(1).max(160) }).strict(),
  "financial_items.confirm_batch": z.object({ draftId: z.string().min(1).max(160), confirmationToken: z.string().min(1).max(160) }).strict(),
  "financial_facts.list": z.object({ fieldId: z.string().min(1).max(160).optional(), limit: z.number().int().min(1).max(100).optional() }).strict(),
  "financial_facts.prepare": z.object({
    fieldId: z.string().min(1).max(160), subjectId: z.string().max(160).nullable(), financialItemId: z.string().max(160).nullable(),
    value: z.union([z.string().max(2000), z.boolean()]).nullable(), unit: z.string().min(1).max(160), currency: z.string().regex(/^[A-Z]{3}$/u).nullable(),
    cadence: z.enum(["one_time", "weekly", "monthly", "quarterly", "yearly"]).nullable(), certainty: z.enum(["confirmed", "estimate", "assumption", "unknown"]),
    temporalBasis: z.string().min(1).max(160), validFrom: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
    validTo: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
    ownerId: z.string().max(160).nullable(), payerId: z.string().max(160).nullable()
  }).strict(),
  "financial_facts.prepare_batch": z.object({
    facts: z.array(z.object({
      fieldId: z.string().min(1).max(160), subjectId: z.string().max(160).nullable(), financialItemId: z.string().max(160).nullable(),
      value: z.union([z.string().max(2000), z.boolean()]).nullable(), unit: z.string().min(1).max(160), currency: z.string().regex(/^[A-Z]{3}$/u).nullable(),
      cadence: z.enum(["one_time", "weekly", "monthly", "quarterly", "yearly"]).nullable(), certainty: z.enum(["confirmed", "estimate", "assumption", "unknown"]),
      temporalBasis: z.string().min(1).max(160), validFrom: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
      validTo: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
      ownerId: z.string().max(160).nullable(), payerId: z.string().max(160).nullable()
    }).strict()).min(1).max(10)
  }).strict(),
  "financial_facts.confirm": z.object({ draftId: z.string().min(1).max(160), confirmationToken: z.string().min(1).max(160) }).strict(),
  "financial_items.revise": z.object({ financialItemId: z.string().min(1).max(160), expectedFinancialItemRevisionId: z.string().min(1).max(160), revision: z.object({
    kind: z.enum(FINANCIAL_ITEM_KIND_IDS),
    category: z.enum(FINANCIAL_ITEM_CATEGORY_IDS),
    label: z.string().min(1).max(80), currency: z.string().regex(/^[A-Z]{3}$/u).nullable(),
    liquidityClass: z.enum(["immediate", "short_term", "illiquid", "restricted", "unknown", "not_applicable"]),
    investabilityClass: z.enum(["investable", "not_investable", "unknown", "not_applicable"]),
    encumbranceStatus: z.enum(["unencumbered", "encumbered", "unknown", "not_applicable"]),
    securedByFinancialItemId: z.string().max(160).nullable(), status: z.enum(["active", "closed"])
  }).strict() }).strict(),
  "balance_observations.list": z.object({ financialItemId: z.string().min(1).max(160).optional(), limit: z.number().int().min(1).max(50).optional() }).strict(),
  "balance_observations.prepare": z.object({
    financialItemId: z.string().min(1).max(160), amountMinor: z.string().regex(/^(0|[1-9][0-9]*)$/u), currency: z.string().regex(/^[A-Z]{3}$/u),
    asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u), precision: z.enum(["exact", "rounded", "approximate"]),
    certainty: z.enum(["confirmed", "estimate", "assumption"]), ownerId: z.string().max(160).nullable(), payerId: z.string().max(160).nullable(),
    observationKind: z.enum(["reported", "unchanged", "correction"]), supersedesObservationId: z.string().max(160).nullable()
  }).strict(),
  "balance_observations.prepare_batch": z.object({ observations: z.array(BALANCE_OBSERVATION_BATCH_INPUT).min(1).max(10) }).strict(),
  "balance_observations.confirm": z.object({ draftId: z.string().min(1).max(160), confirmationToken: z.string().min(1).max(160) }).strict(),
  "balance_observations.confirm_batch": z.object({ draftId: z.string().min(1).max(160), confirmationToken: z.string().min(1).max(160) }).strict(),
  "projection.list": z.object({
    limit: z.number().int().min(1).max(20).optional(),
    beforeGeneratedAt: z.string().datetime().optional(),
    beforeProjectionRunId: z.string().min(1).max(160).optional()
  }).strict().refine((input) =>
    (input.beforeGeneratedAt === undefined) === (input.beforeProjectionRunId === undefined),
  { message: "both Projection page cursor fields are required" }),
  "projection.prepare": z.object({
    variant: z.enum(["baseline", "goal", "portfolio"]),
    startMonth: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u),
    endMonth: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u),
    goalRevisionRefs: z.array(z.object({ goalId: z.string().min(1).max(160), goalRevisionId: z.string().min(1).max(160) }).strict()).max(100),
    scenarioId: z.null(),
    assumptions: z.array(z.object({
      fieldId: z.string().min(1).max(160), value: z.union([z.string().max(2000), z.boolean()]),
      unit: z.string().min(1).max(160), currency: z.string().regex(/^[A-Z]{3}$/u).nullable(), certainty: z.enum(["estimate", "assumption"])
    }).strict()).max(100)
  }).strict().refine((input) => input.startMonth <= input.endMonth &&
    (input.variant === "baseline" ? input.goalRevisionRefs.length === 0 && input.assumptions.length === 0 :
      input.variant === "goal" ? input.goalRevisionRefs.length === 1 : input.goalRevisionRefs.length >= 2), {
    message: "Projection variant references do not match the selected run type."
  }),
  "projection.confirm": z.object({ draftId: z.string().min(1).max(160), confirmationToken: z.string().min(1).max(160) }).strict(),
  "planning.get_goal_history": z.object({
    goalId: z.string().min(1).max(160), limit: z.number().int().min(1).max(50).optional(),
    beforeRevisionNumber: z.number().int().min(1).optional()
  }).strict(),
  "planning.get_goal_review_history": z.object({
    goalId: z.string().min(1).max(160), limit: z.number().int().min(1).max(50).optional(),
    beforeStartedAt: z.string().datetime().optional(), beforeReviewSessionId: z.string().min(1).max(160).optional()
  }).strict().refine((input) => (input.beforeStartedAt === undefined) === (input.beforeReviewSessionId === undefined),
    { message: "both Goal review history cursor fields are required" }),
  "plan.get_summary": z.object({}).strict(),
  "plan.get_assets_liabilities": z.object({}).strict(),
  "plan.get_revision": z.object({ revisionId: z.string().max(120).optional() }).strict(),
  "evidence.trace_item": z.object({ itemId: z.string().min(1).max(120) }).strict(),
  "evidence.list_assumptions": z.object({}).strict(),
  "intake.get_form_schema": z.object({ formId: z.literal("family-budget-v2") }).strict(),
  "plan.prepare_revision": BUDGET_SUBMISSION_INPUT,
  "actuals.prepare_observation": z.object({
    scopeId: z.enum(["single_cash_account", "cash_on_hand"]),
    accountLabel: z.string().max(80).optional(),
    asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    amount: z.string().min(1).max(30),
    certainty: z.enum(["confirmed", "estimate", "unknown"]),
    sourceExcerpt: z.string().min(1).max(500)
  }).strict(),
  "actuals.correct_observation": z.object({
    observationId: z.string().min(1).max(120),
    scopeId: z.enum(["single_cash_account", "cash_on_hand"]),
    accountLabel: z.string().max(80).optional(),
    asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    amount: z.string().min(1).max(30),
    certainty: z.enum(["confirmed", "estimate", "unknown"]),
    sourceExcerpt: z.string().min(1).max(500)
  }).strict(),
  "actuals.record_observation": z.object({
    scopeId: z.enum(["single_cash_account", "cash_on_hand"]),
    accountLabel: z.string().max(80).optional(),
    asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
    amount: z.string().min(1).max(30),
    certainty: z.enum(["confirmed", "estimate", "unknown"]),
    sourceExcerpt: z.string().min(1).max(500)
  }).strict(),
  "canvas.show_note": z.object({ noteId: z.string().min(1).max(120) }).strict(),
  "canvas.show_receipt": z.object({ receiptId: z.string().min(1).max(120) }).strict(),
  "finance.project_scenario": z.object({ changes: z.array(SCENARIO_CHANGE).min(1).max(2) }).strict(),
  "finance.compare_scenarios": z.object({ scenarios: z.array(z.object({ label: z.string().min(1).max(80), changes: z.array(SCENARIO_CHANGE).min(1).max(2) }).strict()).min(1).max(3) }).strict(),
  "comparison.review": z.object({ scenarioId: z.string().max(120).optional() }).strict(),
  ...Object.fromEntries(FINANCIAL_TOOLKIT_PACKAGES.map((toolkit) => [toolkit.capabilityId, financialToolkitInputSchema(toolkit)]))
});

const TOOL_FOLLOWUP_PHASE = Object.freeze({
  "canvas.add_session_note": "explain_session_note",
  "canvas.list_session_notes": "explain_tool_result",
  "canvas.show_note": "explain_tool_result",
  "canvas.show_receipt": "explain_tool_result",
  "intake.get_session_draft": "explain_tool_result",
  "canvas.present_actual_observation_form": "explain_actual_observation_form",
  "canvas.present_monthly_cashflow_form": "explain_monthly_cashflow_form",
  "cashflow.get_monthly_overview": "explain_monthly_cashflow_overview",
  "canvas.show_chart": "explain_chart",
  "canvas.present_intake_form": "explain_form",
  "household.save_member_from_conversation": "explain_household_member_save",
  "household.prepare_member_inclusion": "explain_household_change_candidate",
  "household.prepare_member_removal": "explain_household_change_candidate",
  "intake.save_conversation_facts": "explain_conversation_fact_save",
  "intake.update_session_draft": "explain_form",
  "finance.project_monthly_cashflow": "explain_analysis",
  "finance.compare_session_analysis_targets": "explain_session_analysis_comparison",
  "evidence.explain_current_cashflow": "explain_current_analysis",
  "finance.project_scenario": "explain_tool_result",
  "finance.compare_scenarios": "explain_tool_result",
  "planning.get_scope": "explain_scope",
  "planning.get_coverage": "explain_budget_coverage",
  "planning.get_goals": "explain_tool_result",
  "planning.get_goal_history": "explain_tool_result",
  "planning.get_goal_review_history": "explain_tool_result",
  "goals.prepare": "explain_tool_result",
  "reviews.start": "explain_tool_result",
  "reviews.list": "explain_tool_result",
  "reviews.compare_plan_data": "explain_tool_result",
  "reviews.compare_progress": "explain_tool_result",
  "action_items.list": "explain_tool_result",
  "reviews.link_context": "explain_tool_result",
  "reviews.prepare_summary": "explain_tool_result",
  "financial_items.prepare": "explain_tool_result",
  "financial_items.prepare_batch": "explain_tool_result",
  "financial_facts.prepare": "explain_tool_result",
  "financial_facts.prepare_batch": "explain_tool_result",
  "balance_observations.prepare": "explain_tool_result",
  "balance_observations.prepare_batch": "explain_tool_result",
  "projection.prepare": "explain_tool_result",
  "plan.get_summary": "explain_tool_result",
  "plan.get_assets_liabilities": "explain_assets_liabilities",
  "plan.get_revision": "explain_tool_result",
  "evidence.trace_item": "explain_tool_result",
  "evidence.list_assumptions": "explain_tool_result",
  "intake.get_form_schema": "explain_tool_result",
  "plan.prepare_revision": "explain_plan_candidate",
  "actuals.prepare_observation": "explain_actual_observation_candidate",
  "actuals.correct_observation": "explain_actual_observation_candidate",
  "actuals.record_observation": "explain_actual_observation_save",
  "comparison.review": "explain_tool_result",
  ...Object.fromEntries(FINANCIAL_TOOLKIT_PACKAGES.map((toolkit) => [toolkit.capabilityId, "explain_financial_toolkit_analysis"]))
});

function sdkToolName(platformId) {
  return platformId.replace(/[^A-Za-z0-9_-]/gu, "_");
}

function toolIdBySdkName(catalog) {
  const entries = catalog.listTools().map(({ id }) => [sdkToolName(id), id]);
  const result = new Map(entries);
  if (result.size !== entries.length) throw new Error("平台能力名稱無法安全映射到 harness 工具名稱。");
  return result;
}

function assistantToolIdsForRun(catalog, context = {}) {
  const satisfiedRequirements = new Set(context.currentFormValues ? ["active-budget-form"] : []);
  const recentEvidence = context.recentSessionAnalysis?.evidence;
  if (context.recentSessionAnalysis?.type === "session-only-financial-analysis" &&
      context.recentSessionAnalysis.persisted === false && recentEvidence?.coverage === "complete_for_metric" &&
      typeof (recentEvidence.proposed?.valueCents ?? recentEvidence.valueCents) === "string") {
    satisfiedRequirements.add("complete-session-analysis");
  }
  const entries = catalog.listTools().filter((entry) => {
    if (!TOOL_SCHEMAS[entry.id] || !entry.inputSchema || entry.confirmation === "explicit-user-confirmation") return false;
    if (!(entry.requires ?? []).every((requirement) => satisfiedRequirements.has(requirement))) return false;
    return true;
  });
  for (const entry of entries) {
    if (!TOOL_SCHEMAS[entry.id] || !entry.inputSchema || !entry.description) {
      throw new Error("平台工具目錄缺少模型輸入規格：" + entry.id);
    }
  }
  return entries.map((entry) => entry.id);
}

function toolDirectoryForModel(catalog, activeToolIds) {
  const active = new Set(activeToolIds);
  return catalog.listTools().map((entry) => ({
    ...entry,
    availableInThisRun: active.has(entry.id)
  }));
}

function parseFrameworkToolResults(input) {
  if (!Array.isArray(input)) return [];
  return input.filter((item) => item?.type === "function_call_result").map((item) => {
    const text = typeof item.output === "string"
      ? item.output
      : item.output?.type === "text" && typeof item.output.text === "string"
        ? item.output.text
        : null;
    if (typeof text !== "string") return { name: item.name, value: null };
    try { return { name: item.name, value: JSON.parse(text) }; }
    catch { return { name: item.name, value: null }; }
  });
}

function parseFrameworkToolResult(input) {
  return parseFrameworkToolResults(input).at(-1) ?? null;
}

function blockedModelToolIds(toolResults, toolIdsBySdkName) {
  const blocked = new Set();
  let coverageNeedsRefresh = false;
  let householdFactsSaved = false;
  let targetComparisonCompleted = false;
  for (const item of toolResults) {
    const capabilityId = toolIdsBySdkName.get(item.name);
    const envelope = item.value ?? {};
    const result = envelope.result ?? {};
    const failed = result.type === "capability-error" || result.type === "tool-call-deduplicated";
    if (failed && capabilityId) blocked.add(capabilityId);
    if (capabilityId === "intake.save_conversation_facts" && result.type === "conversation-fact-save") {
      householdFactsSaved ||= ["saved", "already_saved"].includes(result.status);
      blocked.add(capabilityId);
      blocked.add("intake.get_session_draft");
      blocked.add("intake.get_form_schema");
      blocked.add("canvas.present_intake_form");
      if (householdFactsSaved) {
        blocked.add("canvas.add_session_note");
        blocked.add("plan.get_revision");
        blocked.add("plan.prepare_revision");
      }
    }
    if (capabilityId === "household.save_member_from_conversation" &&
        result.type === "household-member-save" && ["saved", "already_saved"].includes(result.status)) {
      blocked.add(capabilityId);
    }
    if (capabilityId === "actuals.record_observation" &&
        (result.status === "ok" || result.status === "already_saved")) {
      blocked.add(capabilityId);
      blocked.add("actuals.prepare_observation");
      blocked.add("actuals.correct_observation");
      blocked.add("canvas.present_actual_observation_form");
      blocked.add("plan.get_assets_liabilities");
    }
    if (capabilityId === "finance.compare_session_analysis_targets" && result.type === "session-analysis-comparison") {
      targetComparisonCompleted = true;
      blocked.add(capabilityId);
      for (const duplicateAnalysisId of [
        "finance.project_monthly_cashflow",
        "finance.project_scenario",
        "finance.compare_scenarios",
        "finance.compare_monthly_cashflow"
      ]) blocked.add(duplicateAnalysisId);
    }
    if (capabilityId === "plan.get_assets_liabilities" && Array.isArray(result.assets) && result.assets.length === 0) {
      blocked.add("actuals.prepare_observation");
      blocked.add("actuals.correct_observation");
      blocked.add("actuals.record_observation");
    }
    if (["canvas.present_intake_form", "canvas.present_actual_observation_form", "canvas.present_monthly_cashflow_form"].includes(capabilityId) && envelope.status === "ok") {
      blocked.add(capabilityId);
    }
    if (capabilityId === "canvas.present_intake_form" && envelope.status === "ok" && envelope.result?.form) {
      blocked.add("canvas.add_session_note");
      blocked.add("intake.get_session_draft");
      blocked.add("intake.get_form_schema");
      blocked.add("intake.update_session_draft");
      blocked.add("canvas.present_actual_observation_form");
      blocked.add("canvas.present_monthly_cashflow_form");
      blocked.add("canvas.show_chart");
    }
    if (capabilityId === "canvas.present_actual_observation_form" && envelope.status === "ok" && envelope.result?.form) {
      blocked.add("canvas.add_session_note");
      blocked.add("canvas.present_intake_form");
      blocked.add("canvas.present_monthly_cashflow_form");
      blocked.add("canvas.show_chart");
    }
    if (capabilityId === "canvas.present_monthly_cashflow_form" && envelope.status === "ok" && envelope.result?.type === "monthly-cashflow-form") {
      blocked.add("canvas.present_intake_form");
      blocked.add("canvas.present_actual_observation_form");
      blocked.add("canvas.show_chart");
    }
    if (capabilityId === "canvas.show_chart" && typeof envelope.chartId === "string") blocked.add(capabilityId);
    if (capabilityId === "planning.get_coverage" && result.type === "budget-coverage" && !failed) {
      coverageNeedsRefresh = true;
    }
    if (
      capabilityId === "intake.save_conversation_facts" &&
      result.type === "conversation-fact-save" && result.status === "saved"
    ) {
      coverageNeedsRefresh = false;
    }
  }
  if (targetComparisonCompleted) blocked.add("canvas.add_session_note");
  if (coverageNeedsRefresh) blocked.add("planning.get_coverage");
  return blocked;
}

function outputForModelResponse(response, request, toolIdsBySdkName) {
  let normalized = response?.type === "tool_call"
    ? { ...response, name: toolIdsBySdkName.get(response.name) ?? response.name }
    : response;
  if (normalized?.type === "tool_call") {
    const canonicalId = toolIdsBySdkName.get(normalized.name) ?? normalized.name;
    const exposedName = sdkToolName(canonicalId);
    if (!request.tools.some((candidate) => candidate.name === exposedName)) {
      throw new Error("這次操作用了不支援的功能。");
    }
    const callId = "call-" + randomUUID();
    return {
      type: "function_call",
      id: callId,
      callId,
      name: exposedName,
      status: "completed",
      arguments: JSON.stringify(normalized.arguments ?? {})
    };
  }
  const message = typeof normalized?.message === "string" ? normalized.message : "我先整理到這裏。你可以查看旁邊的資料；未確認的內容不會記錄。";
  return {
    type: "message",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text: message }]
  };
}

function createFrameworkModel({ model, phase, text, history, planMemory, currentForm, recentSessionAnalysis, initialToolResult, formExplanationPhase, catalog, activeToolIds }) {
  return {
    async getResponse(request) {
      throwIfAborted(request.signal);
      const toolIdsBySdkName = toolIdBySdkName(catalog);
      const frameworkToolResult = parseFrameworkToolResult(request.input);
      const toolResults = parseFrameworkToolResults(request.input);
      const frameworkToolId = frameworkToolResult ? toolIdsBySdkName.get(frameworkToolResult.name) : null;
      const nextPhase = frameworkToolResult ? TOOL_FOLLOWUP_PHASE[frameworkToolId] ?? "explain_form" : phase;
      const toolResult = frameworkToolResult?.value ?? initialToolResult ?? null;
      const blockedToolIds = blockedModelToolIds(toolResults, toolIdsBySdkName);
      const chartResultIsTerminal = toolResults.some((item) =>
        toolIdsBySdkName.get(item.name) === "canvas.show_chart");
      const availableToolIds = chartResultIsTerminal ? [] : activeToolIds.filter((id) => !blockedToolIds.has(id));
      const currentTools = chartResultIsTerminal ? [] : request.tools.filter((candidate) => !blockedToolIds.has(toolIdsBySdkName.get(candidate.name)));
      const visibleTools = currentTools.map((candidate) => {
        const { $schema, ...parameters } = candidate.parameters ?? {};
        return {
          type: "function",
          function: {
            name: candidate.name,
            description: candidate.description,
            parameters
          }
        };
      });
      const response = await model.complete({
        phase: nextPhase === "explain_form" && phase === "convert_session_note" ? formExplanationPhase : nextPhase,
        text,
        toolResult,
        toolResults,
        history,
        planMemory,
        currentForm,
        recentSessionAnalysis,
        toolDirectory: toolDirectoryForModel(catalog, availableToolIds),
        tools: visibleTools,
        toolChoice: request.modelSettings?.toolChoice ?? "auto",
        signal: request.signal
      });
      const output = outputForModelResponse(response, request, toolIdsBySdkName);
      return { output: [output], usage: new Usage(), responseId: "northstar-" + randomUUID() };
    },
    async *getStreamedResponse() {
      throw new Error("本機模型 adapter 目前只支援非串流 harness 呼叫。");
    },
    getRetryAdvice() {
      return { suggested: false, reason: "North Star does not automatically replay model requests." };
    }
  };
}

const runner = new Runner({ tracingDisabled: true });

function visibleToolEvent(toolName) {
  if (toolName === "canvas.add_session_note") return "已按你的明確要求加入這次對話筆記";
  if (toolName === "canvas.present_intake_form") return "已整理這次要查看的項目";
  if (toolName === "canvas.present_actual_observation_form") return "已準備現金餘額表格";
  if (toolName === "canvas.present_monthly_cashflow_form") return "已準備分類月度收支表格";
  if (toolName === "cashflow.get_monthly_overview") return "正在整理預算和實際盤點";
  if (toolName === "canvas.show_chart") return "正按已記錄資料整理圖表";
  if (toolName === "household.save_member_from_conversation") return "正在記錄家庭關係資料";
  if (toolName === "finance.project_monthly_cashflow") return "已按可用資料完成計算";
  return "助手已完成這一步";
}

function hasPendingReviewCandidate(result) {
  return Boolean(
    (result?.candidate?.candidateId && result.candidate.confirmationToken) ||
    (result?.candidateId && result.confirmationToken && result.requiresUserConfirmation === true)
  );
}

function canonicalToolInput(platformId, value) {
  if (Array.isArray(value)) return value.map((entry) => canonicalToolInput(platformId, entry));
  if (!value || typeof value !== "object") return value;
  if (platformId === "intake.save_conversation_facts" && Array.isArray(value.updates)) {
    return {
      updates: value.updates.map(({ fieldId, amount, certainty, intentExcerpt }) => ({ fieldId, amount, certainty, intentExcerpt: intentExcerpt ?? null }))
        .sort((left, right) => left.fieldId.localeCompare(right.fieldId))
    };
  }
  return Object.fromEntries(Object.keys(value).sort().map((key) => {
    const entry = value[key];
    const normalized = key === "sourceExcerpt" && typeof entry === "string"
      ? entry.normalize("NFKC").replace(/\s+/gu, " ").replace(/[.!?。！？；;，,、]+$/u, "").trim()
      : canonicalToolInput(platformId, entry);
    return [key, normalized];
  }));
}

function makeAgentTools({ allowedTools, catalog, context, runId, events, onEvent, signal, maxToolSteps }) {
  let steps = 0;
  let reviewCandidateCreated = false;
  let toolResult = null;
  const toolResults = [];
  const completedToolCalls = new Map();
  const directoryById = new Map(catalog.listTools().map((entry) => [entry.id, entry]));
  const tools = [...allowedTools].map((platformId) => agentTool({
    name: sdkToolName(platformId),
    description: directoryById.get(platformId)?.description ?? directoryById.get(platformId)?.purpose ?? platformId,
    parameters: TOOL_SCHEMAS[platformId],
    errorFunction: null,
    execute: async (input, _runContext, details) => {
      const currentSignal = details?.signal ?? signal;
      throwIfAborted(currentSignal);
      steps += 1;
      if (steps > maxToolSteps) throw new Error("這次操作的步驟太多，已停止。");
      recordEvent(events, onEvent, { type: "tool-status", status: "running", title: visibleToolEvent(platformId) });
      const toolCallKey = platformId + ":" + JSON.stringify(canonicalToolInput(platformId, input));
      if (completedToolCalls.has(toolCallKey)) {
        toolResult = {
          status: "already_completed",
          runId,
          dataVersion: context.expectedRevisionId ?? null,
          result: {
            type: "tool-call-deduplicated",
            originalResult: completedToolCalls.get(toolCallKey),
            message: "這項相同操作在本輪已完成。請沿用之前的結果，不要再次執行。"
          },
          evidenceRefs: [],
          uiEvents: [],
          limitations: [],
          retryable: false
        };
        recordEvent(events, onEvent, { type: "tool-status", status: "completed", title: "已沿用剛才的資料結果" });
        return toolResult;
      }
      try {
        const requiresReview = directoryById.get(platformId)?.confirmation === "explicit-user-review";
        if (requiresReview && reviewCandidateCreated) {
          toolResult = {
            status: "needs_user_input",
            runId,
            dataVersion: context.expectedRevisionId ?? null,
            result: {
              type: "review-action-limit",
              status: "needs_user_input",
              message: "這次已準備一項修改供你檢查。請先查看和處理它，再準備其他修改。"
            },
            evidenceRefs: [],
            uiEvents: [],
            limitations: [],
            retryable: false
          };
        } else {
          if (["household.save_member_from_conversation", "intake.save_conversation_facts", "actuals.record_observation"].includes(platformId)) {
            context.onNonCancellableOperation?.(platformId);
          }
          toolResult = await catalog.execute(platformId, input, {
            ...context,
            runId,
            signal: currentSignal
          });
          if (requiresReview && hasPendingReviewCandidate(toolResult.result)) reviewCandidateCreated = true;
        }
        completedToolCalls.set(toolCallKey, structuredClone(toolResult.result));
        toolResults.push({ capabilityId: platformId, result: toolResult.result });
        recordEvent(events, onEvent, { type: "capability-result", capabilityId: platformId, result: toolResult.result });
        recordEvent(events, onEvent, { type: "tool-status", status: "completed", title: visibleToolEvent(platformId) });
        if (platformId === "canvas.present_intake_form") {
          recordEvent(events, onEvent, { type: "form", formId: toolResult.result.form.formId });
        } else if (platformId === "canvas.present_actual_observation_form") {
            recordEvent(events, onEvent, {
              type: "actual-observation-form",
              formId: toolResult.result.form.formId,
              observationAction: toolResult.result.observationAction ?? "record"
            });
        } else if (platformId === "canvas.present_monthly_cashflow_form") {
          recordEvent(events, onEvent, {
            type: "monthly-cashflow-form",
            recordKind: toolResult.result.recordKind,
            month: toolResult.result.month
          });
        } else if (platformId === "canvas.add_session_note") {
          recordEvent(events, onEvent, { type: "session-note", noteId: toolResult.result.note.noteId });
        } else if (platformId === "household.save_member_from_conversation") {
          recordEvent(events, onEvent, {
            type: "household-member-save",
            status: toolResult.result.status,
            receiptId: toolResult.result.receipt?.receiptId ?? null,
            revisionId: toolResult.result.receipt?.revisionId ?? null
          });
        } else if (platformId === "intake.save_conversation_facts") {
          recordEvent(events, onEvent, {
            type: "conversation-fact-save",
            status: toolResult.result.status,
            receiptId: toolResult.result.receipt?.receiptId ?? null,
            revisionId: toolResult.result.receipt?.revisionId ?? null,
            fields: (toolResult.result.fields ?? []).map(({ fieldId, status }) => ({ fieldId, status }))
          });
        } else if (platformId === "actuals.record_observation") {
          const savedObservation = toolResult.result?.observation;
          recordEvent(events, onEvent, {
            type: "actual-observation-save",
            status: toolResult.result?.status === "ok" ? (toolResult.result.replayed ? "already_saved" : "saved") : toolResult.result?.status ?? "unknown",
            observationId: savedObservation?.observationId ?? null,
            asOfDate: savedObservation?.asOfDate ?? null
          });
        } else if (platformId === "intake.update_session_draft") {
          recordEvent(events, onEvent, { type: "form-updated", formId: toolResult.result.formId });
        } else if (toolResult.result?.type === "analysis-explanation") {
          recordEvent(events, onEvent, { type: "analysis-explanation", explanation: toolResult.result });
        } else if (platformId === "canvas.show_chart") {
          recordEvent(events, onEvent, { type: "chart-presentation", presentation: toolResult.result });
        } else if (toolResult.result?.type === "budget-coverage") {
          recordEvent(events, onEvent, { type: "budget-coverage", coverage: toolResult.result });
        }
        if (platformId === "canvas.show_chart") {
          return {
            status: toolResult.result.status,
            chartId: toolResult.result.chartId,
            message: toolResult.result.message,
            choices: toolResult.result.choices
          };
        }
        return toolResult;
      } catch (error) {
        recordEvent(events, onEvent, { type: "tool-status", status: "failed", title: visibleToolEvent(platformId) });
        if (error instanceof CapabilityError) {
          toolResult = {
            status: error.status,
            runId,
            dataVersion: context.expectedRevisionId ?? null,
            result: { type: "capability-error", status: error.status, message: error.message },
            evidenceRefs: [],
            uiEvents: [],
            limitations: [],
            retryable: false
          };
          toolResults.push({ capabilityId: platformId, result: toolResult.result });
          recordEvent(events, onEvent, { type: "capability-result", capabilityId: platformId, result: toolResult.result });
          return toolResult;
        }
        throw error;
      }
    }
  }));
  return { tools, getToolResult: () => toolResult, getToolResults: () => structuredClone(toolResults) };
}

async function runFrameworkTurn({
  model,
  phase,
  text = "",
  context,
  catalog,
  runId,
  events,
  onEvent,
  allowedTools,
  currentForm = null,
  initialToolResult = null,
  formExplanationPhase = "explain_form",
  maxToolSteps = MAX_TOOL_STEPS,
  toolChoice = "auto"
}) {
  throwIfAborted(context.signal);
  const { tools, getToolResult, getToolResults } = makeAgentTools({
    allowedTools,
    catalog,
    context,
    runId,
    events,
    onEvent,
    signal: context.signal,
    maxToolSteps
  });
  const frameworkModel = createFrameworkModel({
    model,
    phase,
    text,
    history: context.history ?? [],
    planMemory: context.planMemory ?? [],
    currentForm,
    recentSessionAnalysis: context.recentSessionAnalysis ?? null,
    initialToolResult,
    formExplanationPhase,
    catalog,
    activeToolIds: allowedTools
  });
  const agent = new Agent({
    name: "North Star local advisor",
    instructions: "Write every user-visible reply in simple, natural Hong Kong Traditional Chinese that a typical 12-year-old can understand. Use short sentences and common words. Keep a calm, respectful, professional financial analyst tone: clear, neutral, and evidence-led, never childish, patronizing, dramatic, or salesy. Avoid jargon and explain any necessary financial term in everyday words. State what is known, estimated, or unknown without losing important limits. Use only the typed North Star capabilities provided for this run. Do not calculate or invent financial results. Prepare no more than one action that needs user review in a turn. Unknown information remains unknown.",
    model: frameworkModel,
    tools,
    modelSettings: { temperature: 0, toolChoice },
    toolUseBehavior: "run_llm_again"
  });
  const result = await runner.run(agent, text || "Continue with the confirmed local planning task.", {
    maxTurns: Math.max(1, maxToolSteps + 1),
    signal: context.signal
  });
  throwIfAborted(context.signal);
  return { response: { type: "final", message: result.finalOutput }, toolResult: getToolResult(), toolResults: getToolResults() };
}

export function createAdvisorRuntime({ model, catalog }) {
  const providerMode = model.providerMode ?? "injected-model";
  return {
    providerMode,
    async startIntent(text, context) {
      const runId = context.runId ?? "run-" + randomUUID();
      const events = [];
      recordEvent(events, context.onEvent, { type: "started", runId });
      recordEvent(events, context.onEvent, { type: "thinking-summary", text: "正整理你想處理的規劃方向" });
      const loop = await runFrameworkTurn({
        model,
        phase: "understand_intent",
        text,
        context,
        catalog,
        runId,
        events,
        onEvent: context.onEvent,
        allowedTools: assistantToolIdsForRun(catalog, context),
        currentForm: context.currentFormValues ? { formId: BUDGET_FORM.formId, values: context.currentFormValues } : null
      });
      recordEvent(events, context.onEvent, { type: "final", text: loop.response.message });
      const lastToolResult = (predicate) => loop.toolResults.findLast((item) => predicate(item))?.result ?? null;
      const intakeFormResult = lastToolResult((item) => item.capabilityId === "canvas.present_intake_form" && item.result?.form?.formId === BUDGET_FORM.formId);
      const actualFormResult = lastToolResult((item) => item.result?.type === "actual-observation-form");
      const monthlyCashflowFormResult = lastToolResult((item) => item.result?.type === "monthly-cashflow-form");
      const capabilityResult = loop.toolResult?.result?.type === "tool-call-deduplicated"
        ? loop.toolResult.result.originalResult
        : loop.toolResult?.result ?? null;
      return {
        runId,
        final: { text: loop.response.message },
        form: intakeFormResult?.form ?? null,
        actualObservationForm: actualFormResult?.form ?? null,
        actualObservationAction: actualFormResult?.observationAction ?? null,
        monthlyCashflowForm: monthlyCashflowFormResult ? {
          recordKind: monthlyCashflowFormResult.recordKind,
          month: monthlyCashflowFormResult.month,
          draftValues: monthlyCashflowFormResult.prefill ?? {}
        } : null,
        prefill: intakeFormResult?.prefill ?? {},
        sessionNote: lastToolResult((item) => item.capabilityId === "canvas.add_session_note")?.note ?? null,
        householdMemberSave: lastToolResult((item) => item.result?.type === "household-member-save"),
        conversationFactSave: lastToolResult((item) => item.result?.type === "conversation-fact-save"),
        analysisExplanation: lastToolResult((item) => item.result?.type === "analysis-explanation"),
        budgetCoverage: lastToolResult((item) => item.result?.type === "budget-coverage"),
        chartPresentation: lastToolResult((item) => item.result?.type === "chart-presentation"),
        formPatch: loop.toolResults.findLast((item) => item.capabilityId === "intake.update_session_draft")?.result ?? null,
        toolResults: loop.toolResults,
        capabilityResult,
        events,
        providerMode
      };
    },
    async convertSessionNote({ noteText, noteId, context }) {
      const runId = context.runId ?? "run-" + randomUUID();
      const events = [];
      recordEvent(events, context.onEvent, { type: "started", runId });
      recordEvent(events, context.onEvent, { type: "thinking-summary", text: "正按你的要求檢查筆記中的資料" });
      const loop = await runFrameworkTurn({
        model,
        phase: "convert_session_note",
        text: noteText,
        context: { ...context, currentUserText: noteText, history: [] },
        catalog,
        runId,
        events,
        onEvent: context.onEvent,
        allowedTools: ["canvas.present_intake_form"],
        formExplanationPhase: "explain_session_note_conversion",
        maxToolSteps: 1
      });
      recordEvent(events, context.onEvent, { type: "final", text: loop.response.message });
      return {
        runId,
        noteId,
        final: { text: loop.response.message },
        form: loop.toolResult?.result?.form ?? null,
        prefill: loop.toolResult?.result?.prefill ?? {},
        events,
        providerMode
      };
    },
    async updateFormDraft({ text, formId, currentFormValues, context }) {
      if (formId !== "family-budget-v2") throw new Error("這張表格目前不支援對話更正。");
      const runId = context.runId ?? "run-" + randomUUID();
      const events = [];
      recordEvent(events, context.onEvent, { type: "started", runId });
      recordEvent(events, context.onEvent, { type: "thinking-summary", text: "正檢查你想更正的表格內容" });
      const loop = await runFrameworkTurn({
        model,
        phase: "update_form_draft",
        text,
        currentForm: { formId, values: currentFormValues },
        context: { ...context, currentUserText: text, currentFormValues },
        catalog,
        runId,
        events,
        onEvent: context.onEvent,
        allowedTools: assistantToolIdsForRun(catalog, context),
        maxToolSteps: 1
      });
      recordEvent(events, context.onEvent, { type: "final", text: loop.response.message });
      return {
        runId,
        final: { text: loop.response.message },
        formPatch: loop.toolResult?.result?.values ? loop.toolResult.result : null,
        events,
        providerMode
      };
    },
    async confirmIntakeCandidate({ candidateId, confirmationToken, context }) {
      const runId = context.runId ?? "run-" + randomUUID();
      const events = [];
      const publish = (event) => recordEvent(events, context.onEvent, event);
      publish({ type: "started", runId });
      publish({ type: "thinking-summary", text: "正在記錄你確認過的計劃資料" });
      throwIfAborted(context.signal);
      publish({ type: "tool-status", status: "running", title: "記錄確認過的資料" });
      const committed = await catalog.execute("plan.publish_revision", { candidateId, confirmationToken }, context);
      const receipt = committed.result.receipt;
      publish({ type: "tool-status", status: "completed", title: "已按你的確認記錄資料" });
      publish({ type: "receipt", receipt, replayed: committed.result.replayed });
      publish({ type: "thinking-summary", text: "正在按已記錄的資料計算每月結果" });

      let evidence = null;
      let analysisError = null;
      let final;
      try {
        const loop = await runFrameworkTurn({
          model,
          phase: "select_analysis",
          context: { ...context, receiptId: receipt.receiptId },
          initialToolResult: { status: "ok", result: { receipt } },
          catalog,
          runId,
          events,
          onEvent: context.onEvent,
          allowedTools: ["finance.project_monthly_cashflow"],
          maxToolSteps: 1,
          toolChoice: "required"
        });
        evidence = loop.toolResult?.result?.evidence ?? null;
        if (!evidence) throw new Error("暫時未能取得計算結果。");
        final = { text: loop.response.message };
        publish({ type: "analysis", evidence });
      } catch {
        analysisError = "資料已記錄，但這次分析未完成。請重新載入頁面查看記錄，再試一次。";
        final = { text: "資料已記錄，但這次計算未完成。畫面不會顯示舊結果；請查看記錄後再試。" };
        publish({ type: "analysis-error", message: analysisError });
      }
      publish({ type: "final", text: final.text });
      return {
        runId,
        receipt,
        revisionId: receipt.revisionId,
        revisionNumber: receipt.revisionNumber,
        replayed: committed.result.replayed,
        evidence,
        final,
        analysisError,
        providerMode
      };
    },
    async analyzeAfterConfirmation({ context, receipt }) {
      const runId = "run-" + randomUUID();
      const events = [
        { type: "started", runId },
        { type: "tool-status", status: "completed", title: "已按你的確認記錄資料" },
        { type: "thinking-summary", text: "正檢查可用欄位並準備結果" }
      ];
      const loop = await runFrameworkTurn({
        model,
        phase: "select_analysis",
        context,
        initialToolResult: { status: "ok", result: { receipt } },
        catalog,
        runId,
        events,
        allowedTools: ["finance.project_monthly_cashflow"],
        maxToolSteps: 1,
        toolChoice: "required"
      });
      const evidence = loop.toolResult?.result?.evidence ?? null;
      if (!evidence) throw new Error("暫時未能取得計算結果。");
      events.push({ type: "analysis", evidence });
      events.push({ type: "final", text: loop.response.message });
      return {
        runId,
        final: { text: loop.response.message },
        evidence,
        events,
        providerMode
      };
    }
  };
}
