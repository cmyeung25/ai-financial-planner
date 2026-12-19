import {v7Enabled} from "../platform/advisor-v7.mjs";
import { createHash, randomUUID } from "node:crypto";
import { Agent, Runner, Usage, setTracingDisabled, tool as agentTool } from "@openai/agents";
import { z } from "zod";
import { normalizeMessage } from "./local-model.mjs";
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
import { CapabilityError, explicitCurrentStateCoverageFacts } from "../platform/capabilities.mjs";
import { expensePurposeScopeV2Enabled } from "../platform/expense-purpose-scope-feature.mjs";
import { harnessMinimalContextEnabled, harnessReliabilityV1Enabled } from "../platform/harness-reliability-feature.mjs";
import { explicitMonthlyBudgetForceMode } from "../platform/intent-authority-feature.mjs";
import { executionPlanEnabled, planContract, completionFromPlan, compactEvidence, queueRevisionValid, scopeToolAllowed } from "./execution-plan.mjs";
import { skillActivationV1Enabled, skillHarnessV1Enabled } from "../platform/skill-harness-feature.mjs";
import {
  ADVISOR_CONTEXT_ACTIVATION_TOOL_ID,
  ADVISOR_CONTEXT_ACTIVATION_TOOL_IDS,
  ADVISOR_SKILL_TOOL_IDS,
  ADVISOR_SKILL_CATALOG_VERSION,
  advisorActivationContextFingerprint,
  activateAuthorizedAdvisorContext,
  activationAwareToolDirectory,
  advisorToolSchemaFingerprint,
  enableAuthorizedToolSchemas,
  readAdvisorSkill,
  refreshAdvisorActivationContext,
  rotateAdvisorActivationContext,
  skillAwareToolDirectory
} from "./skill-catalog.mjs";
import { MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND } from "../domain/monthly-cashflow-planning.mjs";
import { INTAKE_FIELD_ALIASES, hasUnsupportedIntakeFrequency } from "../platform/intake-aliases.mjs";
import { explicitlyRequestsActualObservation, explicitlyRequestsHouseholdRelationshipRecord, explicitlyRequestsUnchangedActualObservation, hasFirstPersonHouseholdRelationship, requestedCashflowChartId } from "../platform/intent-policy.mjs";
import { FINANCIAL_TOOLKIT_PACKAGES } from "../domain/financial-toolkit-analysis.mjs";
import { PLANNING_ADVISOR_CONTRACT_VERSION, PLANNING_ADVISOR_INSTRUCTIONS } from "./planning-advisor-contract.mjs";
import {
  INTAKE_TRACE_SCHEMA_VERSION,
  buildContextTrace,
  intakeTraceEnabled,
  normalizeModelUsage,
  safeTraceFailure,
  summarizeToolArguments,
  summarizeToolResult
} from "./intake-observability.mjs";
import {
  describeIntakeToolItems,
  intakeCoverageEnabled,
  linkIntakeItemsToReceipts,
  reconcileIntakeCoverage
} from "./intake-coverage-reconciliation.mjs";
const MAX_TOOL_STEPS = 10;
setTracingDisabled(true);

const ADVISOR_SYSTEM_INSTRUCTIONS = "Write every user-visible reply in simple, natural Hong Kong Traditional Chinese that a typical 12-year-old can understand. Use short sentences and common words. Keep a calm, respectful, professional financial analyst tone: clear, neutral, and evidence-led, never childish, patronizing, dramatic, or salesy. Avoid jargon and explain any necessary financial term in everyday language. State what the user provided, how the data is being used, and what relevant information is still missing. Use only the typed North Star capabilities provided for this run. Do not calculate or invent financial results. Prepare no more than one action that needs user review in a turn. Unknown information remains unknown.";
const ADVISOR_PROMPT_FINGERPRINT = createHash("sha256")
  .update(JSON.stringify({ system: ADVISOR_SYSTEM_INSTRUCTIONS, planning: PLANNING_ADVISOR_INSTRUCTIONS }))
  .digest("hex");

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
      items.push(candidate);
      byField.set(candidate.fieldId, items);
    }
  }
  return [...byField.values()]
    .filter((items) => new Set(items.map((item) => item.fieldId + ":" + item.amountCents)).size === 1)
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
          name: "financial_facts.prepare_batch",
          arguments: {
            facts: directFacts.map(({ fieldId, amountCents, sourceExcerpt }) => ({
              fieldId,
              subjectId: null,
              financialItemId: null,
              value: String(amountCents),
              unit: "minor_currency_unit",
              currency: "HKD",
              cadence: "monthly",
              temporalBasis: "current",
              validFrom: null,
              validTo: null,
              ownerId: null,
              payerId: null,
              sourceExcerpt
            }))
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
        message: "我還未弄清楚你想改表格的哪一項。你可以告訴我項目和新金額，或直接在表格修改。"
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
    if (phase === "explain_tool_result") {
      const result = toolResult?.result;
      if (["financial-fact-save", "financial-fact-batch-save"].includes(result?.type)) {
        const saved = result.status === "ok";
        return {
          type: "final",
          message: saved
            ? "我已記下你剛才提供的財務資料。可以繼續整理另一部分現況；未提供的內容會保持空白，不會當成零。"
            : "這次沒有記下財務資料；我會保留未提供的內容，不會把它當成零。"
        };
      }
      return { type: "final", message: "我已按目前記錄整理結果；未提供的資料會保持空白。" };
    }
    if (phase === "explain_form") {
      const hasPrefill = Object.keys(toolResult.result.prefill ?? {}).length > 0;
      return {
        type: "final",
        message: hasPrefill
          ? "明白，剛才提到的新租金已填入表格。其他項目可填上目前掌握的數字或先留空；按一次記錄後就會保存，需要時再更改即可。"
          : "明白，我們先整理住屋、孩子照顧和教育費。你可以逐項填，也可以在對話慢慢補；要一起查看幾項時，這張表會比較方便。"
      };
    }
    if (phase === "explain_actual_observation_form") {
      if (toolResult?.result?.type === "actual-observation-form" && toolResult.result.observationAction === "unchanged") {
        return {
          type: "final",
          message: toolResult.result.available
          ? "我會先列出可沿用的記錄，再請你提供較後的日期；按一次記錄就會新增這個日期的餘額。"
            : "目前沒有可沿用的現金餘額記錄，所以我不會猜金額。請先記下一筆餘額，再選擇記錄未變。"
        };
      }
      return {
        type: "final",
        message: "我已在資料區打開現金餘額表格。填上日期、餘額和需要的戶口簡稱，再按一次記錄即可；之後可在現況表更改或移除。這只記錄指定日期的現金，不代表全部財物。"
      };
    }
    if (phase === "explain_monthly_cashflow_form") {
      const isActual = toolResult?.result?.recordKind === "actual";
      return {
        type: "final",
        message: isActual
          ? "資料區已打開 " + (toolResult?.result?.month ?? "已結束月份") + " 的分類盤點。實際收入和開支會與預算分開保存；只填目前掌握的分類即可，留白的項目不會當成零。按一次記錄便會保存。"
          : "資料區已打開分類預算。預算代表打算每月如何安排，會從所選月份開始生效；只填目前掌握而有用的分類即可。按一次記錄便會保存，需要時再更改。"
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
    if (phase === "explain_monthly_cashflow_save") {
      const saved = toolResult?.result?.type === "monthly-cashflow-save" && toolResult.result.status === "saved";
      const unchanged = toolResult?.result?.type === "monthly-cashflow-save" && toolResult.result.status === "unchanged";
      return { type: "final", message: saved
        ? "已把你列出的月度預算記到計劃，個別名稱會保留在分類資料中；之後可在資料區修改或移除。"
        : unchanged ? "這些月度預算早已記錄，沒有重複新增。"
          : "月度預算沒有保存；已記錄的其他資料不受影響。" };
    }
    if (phase === "explain_pending_expenses_save") {
      const result = toolResult?.result;
      const saved = result?.type === "pending-monthly-cashflow-captures" && result.status === "saved";
      return { type: "final", message: saved
        ? "已把你提供的 " + String(result.savedCount ?? 0) + " 項每月開支逐項保存在 Canvas 的待整理清單。它們尚未列作預算或實際開支，也不會納入計算。這些金額是你打算設定的預算，還是已發生的實際開支？不用重說數字。"
        : "這次未能保存待整理開支；已記錄的其他資料不受影響。" };
    }
    if (phase === "explain_session_note_conversion") {
      return {
        type: "final",
        message: "我已把筆記中能辨認的資料放進表格。你可以直接修改要記錄的欄位；按一次「記錄」便會保存，未填的欄位會保持空白。"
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

function recordDiagnosticTrace(events, onEvent, data) {
  if (!intakeTraceEnabled()) return;
  recordEvent(events, onEvent, {
    type: "diagnostic-trace",
    schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
    ...data
  });
}

function fullSyntheticTraceEnabled(context, model) {
  return context.diagnosticTraceMode === "full-synthetic" &&
    typeof model.providerMode === "string" && model.providerMode.startsWith("synthetic-");
}

function toolSchemaFingerprint(tools) {
  const schemas = tools.map((tool) => ({
    name: tool.name,
    parameters: tool.parameters ?? null
  }));
  return createHash("sha256").update(JSON.stringify(schemas)).digest("hex");
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("本次整理已取消。");
}

const FIELD_ID = z.enum(["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"]);
const SCENARIO_CHANGE = z.object({
  fieldId: z.enum(["target_rent", "care_education"]),
  amount: z.string().min(1).max(30),
  effectiveMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u).nullable().optional(),
  sourceExcerpt: z.string().min(1).max(120)
}).strict();
const BUDGET_VALUE_INPUT = z.object({
  amount: z.string().max(30).optional(),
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
  asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u).nullable(), ownerId: z.string().max(160).nullable(), payerId: z.string().max(160).nullable()
}).strict();

const TOOL_SCHEMAS = Object.freeze({
  "advisor.activate_context": z.object({
    skillIds: z.array(z.string().min(1).max(100)).max(2),
    toolIds: z.array(z.string().min(1).max(120)).max(12),
    catalogVersion: z.string().min(1).max(40),
    contextToken: z.string().min(1).max(100)
  }).strict(),
  "advisor.read_skill": z.object({
    skillId: z.enum(["household-cashflow", "property-planning"])
  }).strict(),
  "advisor.load_tools": z.object({
    toolIds: z.array(z.string().min(1).max(120)).min(1).max(12)
  }).strict(),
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
      sourceExcerpt: z.string().min(1).max(120)
    }).strict()).max(25).optional()
  }).strict(),
  "cashflow.get_monthly_overview": z.object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u).optional()
  }).strict(),
  "cashflow.capture_pending_expenses": z.object({
    items: z.array(z.object({
      label: z.string().min(1).max(120),
      sourceExcerpt: z.string().min(1).max(320)
    }).strict()).min(1).max(25)
  }).strict(),
  "cashflow.list_pending_expenses": z.object({}).strict(),
  "cashflow.open_expense_purpose_scope": z.object({
    captureIds: z.array(z.string().min(1).max(160)).min(1).max(25)
  }).strict(),
  "cashflow.prepare_expense_purpose_followup": z.object({
    scopeId: z.string().min(1).max(160),
    questionText: z.string().min(8).max(240)
  }).strict(),
  "cashflow.resolve_expense_purpose_scope": z.object({
    scopeId: z.string().min(1).max(160),
    items: z.array(z.object({
      captureId: z.string().min(1).max(160),
      purpose: z.enum(["budget", "actual"]).nullable(),
      categoryId: z.enum(MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND.expense).nullable(),
      currencyExcerpt: z.string().min(1).max(120).nullable()
    }).strict()).min(1).max(25)
  }).strict(),
  "cashflow.record_monthly_actual": z.object({
    month:z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])$/u),
    categoryId:z.enum(MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND.expense),
    sourceExcerpt:z.string().min(1).max(320)
  }).strict(),
  "cashflow.record_monthly_budget_batch": z.object({
    currencyClarificationExcerpt: z.string().min(1).max(120).optional(),
    sharedCurrencyExcerpt: z.string().min(1).max(160).optional(),
    purposeClarificationExcerpt: z.string().min(1).max(160).optional(),
    entries: z.array(z.object({
      flowType: z.literal("expense"),
      categoryId: z.enum(MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND.expense),
      customLabel: z.string().max(80).nullable(),
      amount: z.string().max(30).optional(),
      sourceExcerpt: z.string().min(1).max(320),
      captureId: z.string().min(1).max(160).optional()
    }).strict()).min(1).max(25)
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
  "financial_facts.set_expense_total_purpose": z.object({
    purpose: z.enum(["budget", "actual"]), sourceExcerpt: z.string().min(1).max(160)
  }).strict(),
  "financial_facts.prepare": z.object({
    fieldId: z.string().min(1).max(160), subjectId: z.string().max(160).nullable(), financialItemId: z.string().max(160).nullable(),
    value: z.union([z.string().max(2000), z.boolean()]).nullable(), unit: z.string().min(1).max(160), currency: z.string().regex(/^[A-Z]{3}$/u).nullable(),
    cadence: z.enum(["one_time", "weekly", "monthly", "quarterly", "yearly"]).nullable(),
    temporalBasis: z.string().min(1).max(160), validFrom: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
    validTo: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
    ownerId: z.string().max(160).nullable(), payerId: z.string().max(160).nullable(), sourceExcerpt: z.string().min(1).max(500).optional(),
    currencyClarificationExcerpt: z.string().min(1).max(120).optional()
  }).strict(),
  "financial_facts.prepare_batch": z.object({
    facts: z.array(z.object({
      fieldId: z.string().min(1).max(160), subjectId: z.string().max(160).nullable(), financialItemId: z.string().max(160).nullable(),
      value: z.union([z.string().max(2000), z.boolean()]).nullable(), unit: z.string().min(1).max(160), currency: z.string().regex(/^[A-Z]{3}$/u).nullable(),
      cadence: z.enum(["one_time", "weekly", "monthly", "quarterly", "yearly"]).nullable(),
      temporalBasis: z.string().min(1).max(160), validFrom: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
      validTo: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u).nullable(),
      ownerId: z.string().max(160).nullable(), payerId: z.string().max(160).nullable(), sourceExcerpt: z.string().min(1).max(500).optional()
    }).strict()).min(1).max(10),
    currencyClarificationExcerpt: z.string().min(1).max(120).optional()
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
    asOfDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u), ownerId: z.string().max(160).nullable(), payerId: z.string().max(160).nullable(),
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
  "advisor.read_skill": "understand_intent",
  "advisor.load_tools": "understand_intent",
  "canvas.add_session_note": "explain_session_note",
  "canvas.list_session_notes": "explain_tool_result",
  "canvas.show_note": "explain_tool_result",
  "canvas.show_receipt": "explain_tool_result",
  "intake.get_session_draft": "explain_tool_result",
  "canvas.present_actual_observation_form": "explain_actual_observation_form",
  "canvas.present_monthly_cashflow_form": "explain_monthly_cashflow_form",
  "cashflow.get_monthly_overview": "explain_monthly_cashflow_overview",
  "cashflow.capture_pending_expenses": "understand_intent",
  "cashflow.list_pending_expenses": "understand_intent",
  "cashflow.open_expense_purpose_scope": "understand_intent",
  "cashflow.prepare_expense_purpose_followup": "understand_intent",
  "cashflow.resolve_expense_purpose_scope": "understand_intent",
  "cashflow.record_monthly_budget_batch": "explain_monthly_cashflow_save",
  "cashflow.record_monthly_actual": "explain_monthly_cashflow_save",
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
  "financial_facts.list": "explain_tool_result",
  "financial_facts.set_expense_total_purpose": "explain_tool_result",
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

function toolIdBySdkName(catalog, contextMetaToolIds = []) {
  const entries = catalog.listTools().map(({ id }) => [sdkToolName(id), id]);
  entries.push(...contextMetaToolIds.map((id) => [sdkToolName(id), id]));
  const result = new Map(entries);
  if (result.size !== entries.length) throw new Error("平台能力名稱無法安全映射到 harness 工具名稱。");
  return result;
}

function activationSchemaFingerprints(catalog, toolIds) {
  const entries = new Map(catalog.listTools().map((entry) => [entry.id, entry]));
  return Object.fromEntries([...toolIds].sort().map((id) => [id, createHash("sha256").update(JSON.stringify({
    runtime: TOOL_SCHEMAS[id] ? toolSchemaFingerprint([{ name: sdkToolName(id), parameters: TOOL_SCHEMAS[id] }]) : null,
    directory: advisorToolSchemaFingerprint(entries.get(id)?.inputSchema ?? null)
  })).digest("hex")]));
}

function createSkillHarnessState(mode, allowedTools, context, catalog) {
  if (!mode) return null;
  const metaToolIds = mode === "activation" ? ADVISOR_CONTEXT_ACTIVATION_TOOL_IDS : ADVISOR_SKILL_TOOL_IDS;
  const authorizedToolIds = new Set(allowedTools);
  const schemaFingerprints = activationSchemaFingerprints(catalog, authorizedToolIds);
  const state = {
    mode,
    metaToolIds,
    authorizedToolIds,
    loadedToolIds: new Set(),
    loadedSkillVersions: new Map(),
    forcedToolIds: new Set(),
    planId: context.planId ?? null,
    dataVersion: context.dataVersionBefore ?? context.expectedRevisionId ?? null,
    scopeEpoch: 0,
    schemaFingerprints,
    contextToken: "activation-context-" + randomUUID(),
    contextGeneration: 0,
    lastInvalidationReason: null
  };
  if (mode === "activation") {
    state.bindingFingerprint = advisorActivationContextFingerprint({
      planId: state.planId,
      authorizedToolIds,
      dataVersion: state.dataVersion,
      scopeEpoch: state.scopeEpoch,
      catalogVersion: ADVISOR_SKILL_CATALOG_VERSION,
      schemaFingerprints
    });
  }
  return state;
}

const ACTIVATION_SCOPE_MUTATION_TOOLS = new Set([
  "cashflow.capture_pending_expenses",
  "cashflow.open_expense_purpose_scope",
  "cashflow.prepare_expense_purpose_followup",
  "cashflow.resolve_expense_purpose_scope"
]);

function hasAmountWithCue(text, cue) {
  const amountPattern = /(?:HKD|HK\$|港幣|港元|USD|美金|美元)?\s*\d[\d,]*(?:\.\d+)?/iu;
  return String(text ?? "").split(/[；;。\n]/u).some((clause) => cue.test(clause) && amountPattern.test(clause));
}

function splitFinancialClauses(text) {
  return String(text ?? "").split(/[，、；;。！？\n…]|,(?!\d)/u);
}

function hasExplicitAsIsFinancialFactCue(text) {
  const source = String(text ?? "");
  if (/(?:假設|假如|情景|只供本次分析|只作假設|不要記錄|不要保存)/u.test(source)) return false;
  const hasIncome = source.split(/[；;。\n]/u).some((clause) =>
    /(?:月薪|月入|每月|每個月)/u.test(clause) &&
    hasAmountWithCue(clause, /(?:收入|月薪|薪金|薪水|工資|入息|月入)/iu));
  const hasCash = hasAmountWithCue(source, /(?:現金|現鈔|手頭|存款)/iu);
  const hasAnnualTravel = hasAmountWithCue(source, /(?:每年|年度|一年|年間)/iu) &&
    hasAmountWithCue(source, /(?:旅遊|旅行)/iu) && hasAmountWithCue(source, /(?:預算|預留|開支|費用)/iu);
  return hasIncome || hasCash || hasAnnualTravel;
}

function hasUnrecordedAsIsFinancialFacts(text, toolResults) {
  const results = Array.isArray(toolResults) ? toolResults : [];
  const factsWereAttempted = results.some((item) => item?.capabilityId === "financial_facts.prepare" ||
    item?.capabilityId === "financial_facts.prepare_batch");
  return !factsWereAttempted && hasExplicitAsIsFinancialFactCue(text);
}

function hasUnrecordedExplicitMonthlyBudget(text, toolResults) {
  const results = Array.isArray(toolResults) ? toolResults : [];
  const factsWereAttempted = results.some((item) => item?.capabilityId === "financial_facts.prepare" ||
    item?.capabilityId === "financial_facts.prepare_batch");
  const cashflowWasAttempted = results.some((item) => ["cashflow.record_monthly_budget_batch", "cashflow.capture_pending_expenses"].includes(item?.capabilityId));
  if (cashflowWasAttempted) return false;
  const source = String(text ?? "");
  const hasFinancialFactsToSave = !factsWereAttempted && hasExplicitAsIsFinancialFactCue(source);
  if (hasFinancialFactsToSave) return false;
  const monthlyBudgetHeading = source.match(/(?:每月|每個月|月度).{0,16}預算|預算.{0,16}(?:每月|每個月|月度)/u);
  if (!monthlyBudgetHeading) return false;
  const budgetSection = source.slice(monthlyBudgetHeading.index);
  const entries = splitFinancialClauses(budgetSection).filter((clause) =>
    !/(?:每年|每年度|年度|annual(?:ly)?|yearly)/iu.test(clause) &&
    hasAmountWithCue(clause, /./u) &&
    /(?:開支|支出|家用|住屋|租樓|交通|育兒|日常|租金|保險|學費|醫療|旅遊|旅行|人工|BB|托兒)/iu.test(clause));
  return entries.length > 0;
}

function hasUnrecordedAmbiguousMonthlyExpenseLines(text, toolResults) {
  const results = Array.isArray(toolResults) ? toolResults : [];
  const cashflowWasAttempted = results.some((item) => [
    "cashflow.record_monthly_budget_batch", "cashflow.capture_pending_expenses"
  ].includes(item?.capabilityId));
  if (cashflowWasAttempted) return false;

  const source = String(text ?? "");
  if (!/(?:每月|每個月|月度)/u.test(source) ||
      /(?:假設|假如|情景|只供本次分析|只作假設|不要記錄|不要保存)/u.test(source) ||
      /(?:每月|每個月|月度).{0,32}(?:預算|預留|實際開支|已經花|已花|已支付)|(?:預算|預留|實際開支|已經花|已花|已支付).{0,32}(?:每月|每個月|月度)/iu.test(source)) return false;

  const clauses = splitFinancialClauses(source)
    .filter((clause) => !/(?:每年|每年度|年度|annual(?:ly)?|yearly)/iu.test(clause) &&
      hasAmountWithCue(clause, /(?:家用|租金|租樓|租房|房租|按揭|交通|育兒|托兒|BB|工人姐姐|外傭|家傭|保險|保費|學費|教育|醫療|電話費|通訊費|水電|水費|電費|旅遊|旅行|餐費|伙食|管理費|訂閱|網費)/iu));
  if (clauses.length > 0) return true;

  const expenseHeading = source.match(/(?:每月|每個月|月度).{0,16}(?:家庭)?(?:開支|支出|花費)|(?:家庭)?(?:開支|支出|花費).{0,16}(?:每月|每個月|月度)/u);
  if (!expenseHeading) return false;
  const expenseList = source.slice(expenseHeading.index + expenseHeading[0].length);
  const personItems = splitFinancialClauses(expenseList)
    .filter((clause) => !/(?:每年|每年度|年度|annual(?:ly)?|yearly)/iu.test(clause) &&
      /(?:本人|我|太太|老婆|妻子|丈夫|老公)/u.test(clause) && hasAmountWithCue(clause, /./u));
  return personItems.length >= 2;
}

function assistantToolIdsForRun(catalog, context = {}, userText = "") {
  const satisfiedRequirements = new Set(context.currentFormValues ? ["active-budget-form"] : []);
  const recentEvidence = context.recentSessionAnalysis?.evidence;
  const explicitlyRequestsCashflowForm = /(?:開|打開|開啟|叫出|顯示|用|透過).{0,10}(?:分類)?(?:月度)?(?:預算|現金流)(?:表|表格|表單|介面)/u.test(userText);
  const hasMultiAmountBudgetList = /預算/u.test(userText) &&
    [...userText.matchAll(/(?:HKD|HK\$|港幣|港元|USD|美金|美元)?\s*\d[\d,]*(?:\.\d+)?/giu)].length >= 2;
  if (context.recentSessionAnalysis?.type === "session-only-financial-analysis" &&
      context.recentSessionAnalysis.persisted === false && recentEvidence?.coverage === "complete_for_metric" &&
      typeof (recentEvidence.proposed?.valueCents ?? recentEvidence.valueCents) === "string") {
    satisfiedRequirements.add("complete-session-analysis");
  }
  const entries = catalog.listTools().filter((entry) => {
    if (!TOOL_SCHEMAS[entry.id] || !entry.inputSchema || entry.confirmation === "explicit-user-confirmation" ||
        entry.id === "intake.save_conversation_facts") return false;
    if (!(entry.requires ?? []).every((requirement) => satisfiedRequirements.has(requirement))) return false;
    if (entry.id === "canvas.present_monthly_cashflow_form" && hasMultiAmountBudgetList && !explicitlyRequestsCashflowForm) return false;
    return true;
  });
  for (const entry of entries) {
    if (!TOOL_SCHEMAS[entry.id] || !entry.inputSchema || !entry.description) {
      throw new Error("平台工具目錄缺少模型輸入規格：" + entry.id);
    }
  }
  return entries.map((entry) => entry.id);
}

function toolDirectoryForModel(catalog, activeToolIds, minimal = false) {
  const active = new Set(activeToolIds);
  const entries = catalog.listTools().filter((entry) => !minimal || active.has(entry.id));
  return entries.map((entry) => ({
    ...(minimal ? { id: entry.id } : entry),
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
    const retryableMonthlyBudgetValidationFailure = capabilityId === "cashflow.record_monthly_budget_batch" &&
      result.type === "capability-error" && result.status === "invalid" &&
      toolResults.filter((candidate) => toolIdsBySdkName.get(candidate.name) === capabilityId &&
        candidate.value?.result?.type === "capability-error" && candidate.value?.result?.status === "invalid").length < 2;
    if (failed && capabilityId && !retryableMonthlyBudgetValidationFailure) blocked.add(capabilityId);
    if (capabilityId === "cashflow.capture_pending_expenses" && result.type === "pending-monthly-cashflow-captures" && result.status === "saved") {
      blocked.add(capabilityId);
    }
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
    if (capabilityId === "cashflow.record_monthly_budget_batch" && result.type === "monthly-cashflow-save" &&
        ["saved", "unchanged"].includes(result.status)) {
      blocked.add(capabilityId);
      blocked.add("canvas.present_monthly_cashflow_form");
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
    if (["financial_facts.prepare", "financial_facts.prepare_batch"].includes(capabilityId) &&
        ["financial-fact-save", "financial-fact-batch-save"].includes(result.type) && result.status === "ok") {
      blocked.add("financial_facts.prepare");
      blocked.add("financial_facts.prepare_batch");
      blocked.add("intake.get_session_draft");
      blocked.add("intake.get_form_schema");
      blocked.add("canvas.present_intake_form");
      blocked.add("canvas.add_session_note");
      blocked.add("plan.get_revision");
      blocked.add("plan.prepare_revision");
      coverageNeedsRefresh = false;
    }
  }
  if (targetComparisonCompleted) blocked.add("canvas.add_session_note");
  if (coverageNeedsRefresh) blocked.add("planning.get_coverage");
  return blocked;
}

function outputForModelResponse(response, request, toolIdsBySdkName, suppliedToolCallId = null) {
  let normalized = response?.type === "tool_call"
    ? { ...response, name: toolIdsBySdkName.get(response.name) ?? response.name }
    : response;
  if (normalized?.type === "tool_call") {
    const canonicalId = toolIdsBySdkName.get(normalized.name) ?? normalized.name;
    const exposedName = sdkToolName(canonicalId);
    if (!request.tools.some((candidate) => candidate.name === exposedName)) {
      throw new Error("這次操作用了不支援的功能。");
    }
    const callId = suppliedToolCallId ?? "call-" + randomUUID();
    return {
      type: "function_call",
      id: callId,
      callId,
      name: exposedName,
      status: "completed",
      arguments: JSON.stringify(normalized.arguments ?? {})
    };
  }
  const message = typeof normalized?.message === "string" ? normalized.message : "我先整理到這裏。你可以查看旁邊的資料；尚未保存的內容不會變成計劃資料。";
  return {
    type: "message",
    role: "assistant",
    status: "completed",
    content: [{ type: "output_text", text: message }]
  };
}

function createFrameworkModel({ model, phase, text, history, planMemory, currentForm, recentSessionAnalysis, workflowStage, initialToolResult, formExplanationPhase, catalog, activeToolIds, skillHarnessState = null, getToolResult, getToolResults, getProposedToolCalls, recoveryState, events, onEvent, runId, maxToolSteps, traceFullSynthetic, traceIntakeCoverage, intakeCoverageSourceMessages = [] }) {
  return {
    async getResponse(request) {
      throwIfAborted(request.signal);
      const toolIdsBySdkName = toolIdBySdkName(catalog, skillHarnessState?.metaToolIds ?? []);
      if (skillHarnessState?.mode === "activation") {
        const currentSchemaFingerprints = activationSchemaFingerprints(catalog, skillHarnessState.authorizedToolIds);
        const bindingFingerprint = advisorActivationContextFingerprint({
          planId: skillHarnessState.planId,
          authorizedToolIds: skillHarnessState.authorizedToolIds,
          dataVersion: skillHarnessState.dataVersion,
          scopeEpoch: skillHarnessState.scopeEpoch,
          catalogVersion: ADVISOR_SKILL_CATALOG_VERSION,
          schemaFingerprints: currentSchemaFingerprints
        });
        const previousToken = skillHarnessState.contextToken;
        const refreshed = refreshAdvisorActivationContext(skillHarnessState, bindingFingerprint);
        if (refreshed) {
          skillHarnessState.schemaFingerprints = currentSchemaFingerprints;
          recordDiagnosticTrace(events, onEvent, {
            event: "advisor_context_activation_invalidated",
            runId,
            reason: skillHarnessState.lastInvalidationReason,
            contextGeneration: skillHarnessState.contextGeneration,
            previousTokenReplaced: previousToken !== skillHarnessState.contextToken,
            loadedToolCountCleared: true
          });
        }
      }
      const rememberExpenseProposal = (response, toolCallId, origin) => {
        if (response?.type !== "tool_call") return;
        const capabilityId = toolIdsBySdkName.get(response.name) ?? response.name;
        if (!["cashflow.capture_pending_expenses", "cashflow.resolve_expense_purpose_scope",
          "cashflow.record_monthly_actual", "cashflow.record_monthly_budget_batch"].includes(capabilityId)) return;
        const args = response.arguments && typeof response.arguments === "object" ? response.arguments : {};
        const proposedItems = capabilityId === "cashflow.record_monthly_actual" ? [args] :
          capabilityId === "cashflow.record_monthly_budget_batch" ? args.entries : args.items;
        getProposedToolCalls().push({
          toolCallId,
          capabilityId,
          itemCount: Array.isArray(proposedItems) ? Math.min(25, proposedItems.length) : null,
          origin,
          argumentShape: summarizeToolArguments(args)
        });
      };
      const frameworkToolResult = parseFrameworkToolResult(request.input);
      const toolResults = getToolResults().map((item) => ({
        name: sdkToolName(item.capabilityId),
        value: { status: item.status ?? "ok", result: item.result }
      }));
      const frameworkToolId = frameworkToolResult ? toolIdsBySdkName.get(frameworkToolResult.name) : null;
      const nextPhase = frameworkToolResult
        ? frameworkToolId === "cashflow.capture_pending_expenses" && !expensePurposeScopeV2Enabled()
          ? "explain_pending_expenses_save"
          : TOOL_FOLLOWUP_PHASE[frameworkToolId] ?? "explain_form"
        : recoveryState.active ? "resume_interrupted_tool_run" : phase;
      const toolResult = frameworkToolResult?.value ?? getToolResult() ?? initialToolResult ?? null;
      const blockedToolIds = blockedModelToolIds(toolResults, toolIdsBySdkName);
      const currentRunResults = getToolResults();
      const planning = recoveryState.planMode && !recoveryState.expanded;
      const independent=planning && process.env.NORTHSTAR_ADVISOR_AUTONOMY_V5==="1";
      const adviceOnly=independent && !!recoveryState.adviceOnly;
      const queue = recoveryState.queue;
      const finishPlan = () => ({output:[outputForModelResponse({type:"final",message:"未能完成所有操作，請查看已核實的結果。"},
        request,toolIdsBySdkName)],usage:new Usage(),responseId:"northstar-"+randomUUID()});
      if (queue && !adviceOnly) {
        const i = currentRunResults.length;
        const last = currentRunResults.at(-1);
        const recoverable = i===queue.sent && last?.result?.type==="capability-error" &&
          (last.result.actualConflict || (i===2 && queue.multi && last.capabilityId==="cashflow.record_monthly_budget_batch"));
        const next = recoverable ? null : queue.steps[i];
        if (recoverable) {
          queue.interrupted=true;
          recordDiagnosticTrace(events,onEvent,{event:"execution_plan_advice_only",runId,step:i,reason:last.status});
        } else if (i !== queue.sent || !queueRevisionValid(queue.steps,currentRunResults) ||
            (next && (blockedToolIds.has(next.name) || !activeToolIds.includes(next.name) || i >= maxToolSteps))) {
          recordDiagnosticTrace(events,onEvent,{event:"execution_plan_stopped",runId,step:i});
          if(independent && i===queue.sent){
            queue.interrupted=true;
            recoveryState.adviceOnly="tool_stopped";
            return this.getResponse(request);
          }
          return finishPlan();
        }
        const completion = !recoverable && !next && completionFromPlan(queue,currentRunResults);
        if (completion) {
          recoveryState.planCompleted = true;
          if (queue.interaction) recoveryState.interaction = queue.interaction;
          recoveryState.lastReplySource = "platform_plan";
          recordDiagnosticTrace(events,onEvent,{event:JSON.parse(completion).next!=="none" ? "execution_plan_conditional_question" : queue.advice==="none" ? "execution_plan_receipt_only" : "execution_plan_direct_answer",runId,step:i,advice:queue.advice});
          return {output:[outputForModelResponse({type:"final",message:completion},
            request,toolIdsBySdkName)],usage:new Usage(),responseId:"northstar-"+randomUUID()};
        }
        if (next) {
          const callId = "call-"+randomUUID();
          rememberExpenseProposal(next,callId,"model_proposal");
          if(traceIntakeCoverage && next.name==="cashflow.record_monthly_budget_batch"){
            const items=describeIntakeToolItems(next.name,next.arguments,{toolCallId:callId,
              sourceMessages:intakeCoverageSourceMessages,includeSyntheticValues:traceFullSynthetic});
            recordDiagnosticTrace(events,onEvent,{event:"model_tool_proposed",runId,modelCallNumber:recoveryState.modelCallCount,
              toolCallId:callId,capabilityId:next.name,recognitionScope:"tool_call_arguments_only",
              preSubmissionRecognitionList:"unavailable",items});
          }
          queue.sent++;
          recordDiagnosticTrace(events,onEvent,{event:"execution_plan_step",runId,modelCallId:queue.modelCallId,
            toolCallId:callId,capabilityId:next.name,step:i+1});
          return {output:[outputForModelResponse(next,request,toolIdsBySdkName,callId)],
            usage:new Usage(),responseId:"northstar-"+randomUUID()};
        }
      }
      const enforceCurrentStateChecklist = !recoveryState.planMode && phase === "understand_intent" && model.providerMode !== "synthetic-local-fixture";
      const priorAssistant = [...history].reverse().find((item) => item.role === "assistant")?.content ?? "";
      const answerBudget = /預算|budget/iu.test(text);
      const answerActual = /實際|已花|已支付|已經花|actual/iu.test(text);
      const purposeToolName = sdkToolName("financial_facts.set_expense_total_purpose");
      if (enforceCurrentStateChecklist && currentRunResults.length === 0 && text.length <= 160 &&
          /每月.*開支.*未分類/u.test(priorAssistant) && /預算/u.test(priorAssistant) &&
          /實際/u.test(priorAssistant) && answerBudget !== answerActual &&
          request.tools.some((candidate) => candidate.name === purposeToolName)) {
        recoveryState.lastReplySource = "platform_forced_continuation";
        const toolCallId = "call-" + randomUUID();
        const forcedResponse = { type: "tool_call", name: purposeToolName,
          arguments: { purpose: answerBudget ? "budget" : "actual", sourceExcerpt: text } };
        rememberExpenseProposal(forcedResponse, toolCallId, "platform_forced_followup");
        recordDiagnosticTrace(events, onEvent, {
          event: "forced_continuation",
          runId,
          ...(intakeCoverageEnabled() ? { toolCallId } : {}),
          phase: "resolve_monthly_expense_total_purpose",
          capabilityId: "financial_facts.set_expense_total_purpose",
          reason: "prior_question_answered_with_budget_or_actual"
        });
        return { output: [outputForModelResponse(forcedResponse, request, toolIdsBySdkName, toolCallId)], usage: new Usage(), responseId: "northstar-" + randomUUID() };
      }
      const factResults = currentRunResults.filter((item) =>
        ["financial_facts.prepare", "financial_facts.prepare_batch"].includes(item.capabilityId));
      const savedFacts = factResults.filter(({ result }) => result.status === "ok")
        .flatMap(({ result }) => [...(result.facts ?? (result.fact ? [result.fact] : [])), ...(result.unchangedFacts ?? [])]);
      const missingFacts = enforceCurrentStateChecklist && factResults.length
        ? explicitCurrentStateCoverageFacts(text).filter((expected) => !savedFacts.some((saved) =>
          saved.fieldId === expected.fieldId && saved.value === expected.value &&
          saved.currency === expected.currency && saved.cadence === expected.cadence))
        : [];
      const batchTool = sdkToolName("financial_facts.prepare_batch");
      if (missingFacts.length && !recoveryState.repairAttempted &&
          request.tools.some((candidate) => candidate.name === batchTool)) {
        recoveryState.repairAttempted = true;
        const toolCallId = "call-" + randomUUID();
        const forcedResponse = { type: "tool_call", name: batchTool, arguments: { facts: missingFacts } };
        rememberExpenseProposal(forcedResponse, toolCallId, "platform_forced_continuation");
        recordDiagnosticTrace(events, onEvent, {
          event: "forced_continuation",
          runId,
          ...(intakeCoverageEnabled() ? { toolCallId } : {}),
          phase: "repair_missing_explicit_facts",
          capabilityId: "financial_facts.prepare_batch",
          reason: "saved_tool_receipts_do_not_cover_explicit_facts",
          missingFieldIds: missingFacts.map((fact) => fact.fieldId),
          ...(traceFullSynthetic ? { syntheticMissingFacts: structuredClone(missingFacts) } : {})
        });
        return { output: [outputForModelResponse(forcedResponse, request, toolIdsBySdkName, toolCallId)], usage: new Usage(), responseId: "northstar-" + randomUUID() };
      }
      const completeAsIsFacts = enforceCurrentStateChecklist && hasUnrecordedAsIsFinancialFacts(text, currentRunResults);
      const monthlyBudgetForceMode = explicitMonthlyBudgetForceMode();
      const monthlyBudgetForceCandidate = enforceCurrentStateChecklist && monthlyBudgetForceMode !== "disabled" &&
        !completeAsIsFacts && hasUnrecordedExplicitMonthlyBudget(text, currentRunResults);
      const completeMonthlyBudgets = monthlyBudgetForceMode === "enforce" && monthlyBudgetForceCandidate;
      if (monthlyBudgetForceMode === "shadow" && monthlyBudgetForceCandidate &&
          !recoveryState.monthlyBudgetForceShadowRecorded) {
        recoveryState.monthlyBudgetForceShadowRecorded = true;
        recordDiagnosticTrace(events, onEvent, {
          event: "explicit_budget_force_shadow",
          runId,
          mode: monthlyBudgetForceMode,
          reason: "unrecorded_explicit_monthly_budgets",
          action: "model_selects_next_capability"
        });
      }
      const completeAmbiguousMonthlyExpenses = enforceCurrentStateChecklist && !completeAsIsFacts && !completeMonthlyBudgets &&
        hasUnrecordedAmbiguousMonthlyExpenseLines(text, currentRunResults);
      const pendingList = currentRunResults.findLast((item) =>
        item.capabilityId === "cashflow.list_pending_expenses" &&
        item.result?.type === "pending-monthly-cashflow-captures");
      const lastAssistant = [...history].reverse().find((item) => item.role === "assistant")?.content ?? "";
      const newlyOpenedExpenseScope = currentRunResults.findLast((item) =>
        item.capabilityId === "cashflow.open_expense_purpose_scope" &&
        item.result?.type === "expense-purpose-scope" && item.result.status === "open" &&
        !currentRunResults.some((candidate) => candidate.capabilityId === "cashflow.prepare_expense_purpose_followup" &&
          candidate.result?.type === "expense-purpose-scope" && candidate.result.status === "question_prepared" &&
          candidate.result.scopeId === item.result.scopeId));
      const newlyCapturedPendingExpenses = expensePurposeScopeV2Enabled()
        ? currentRunResults.findLast((item) => item.capabilityId === "cashflow.capture_pending_expenses" &&
          item.status === "ok" && item.result?.type === "pending-monthly-cashflow-captures" &&
          item.result.status === "saved" && Array.isArray(item.result.captures) && item.result.captures.length > 0 &&
          item.result.captures.some((capture) => typeof capture?.captureId === "string" &&
            !currentRunResults.some((candidate) => candidate.capabilityId === "cashflow.open_expense_purpose_scope" &&
              candidate.result?.type === "expense-purpose-scope" && candidate.result.status === "open" &&
              candidate.result.captureRefs?.some((reference) => reference.captureId === capture.captureId))))
        : null;
      const factList = currentRunResults.findLast((item) =>
        item.capabilityId === "financial_facts.list" && item.result?.type === "financial-facts-summary");
      const resolvingCashCurrency = factList?.result?.facts?.filter((fact) =>
        fact.fieldId === "as_is_cash_on_hand" && fact.currency === null && fact.value !== null).length === 1 &&
        /現金.*幣別未提供.*[？?]/u.test(lastAssistant) &&
        /^(?:(?:是|係|對)\s*)?(?:港幣|港元|HKD|HK\$)[。.!！\s]*$/iu.test(text) &&
        !currentRunResults.some((item) => ["financial_facts.prepare", "financial_facts.prepare_batch"].includes(item.capabilityId));
      const legacyPendingPurposeContinuation = !expensePurposeScopeV2Enabled() && pendingList?.result?.captures?.length > 0 &&
        /預算|budget/iu.test(text) && !/實際|已花|actual/iu.test(text) &&
        /全部|所有|以上|上述|這些|預算金額|^(?:是|係)?預算[。！!\s]*$/iu.test(text) &&
        /預算/u.test(lastAssistant) && /實際|支出|開支/u.test(lastAssistant) &&
        !currentRunResults.some((item) => item.capabilityId === "cashflow.record_monthly_budget_batch");
      const modelSelectsSemanticWrites = recoveryState.planMode || skillHarnessState?.mode === "activation";
      const requiredFollowupToolId = newlyOpenedExpenseScope ? "cashflow.prepare_expense_purpose_followup"
        : newlyCapturedPendingExpenses ? "cashflow.open_expense_purpose_scope"
        : !modelSelectsSemanticWrites && completeAsIsFacts ? "financial_facts.prepare_batch"
        : !modelSelectsSemanticWrites && completeMonthlyBudgets ? "cashflow.record_monthly_budget_batch"
          : !modelSelectsSemanticWrites && completeAmbiguousMonthlyExpenses ? "cashflow.capture_pending_expenses"
          : !modelSelectsSemanticWrites && legacyPendingPurposeContinuation ? "cashflow.record_monthly_budget_batch"
              : !modelSelectsSemanticWrites && resolvingCashCurrency ? "financial_facts.prepare" : null;
      const requiredFollowupPhase = newlyOpenedExpenseScope ? "prepare_expense_clarification_question"
        : newlyCapturedPendingExpenses ? "open_expense_purpose_clarification_scope"
        : completeAsIsFacts ? "save_current_state_financial_facts"
        : completeMonthlyBudgets ? "save_current_state_monthly_budgets"
          : completeAmbiguousMonthlyExpenses ? "capture_current_state_monthly_expenses"
            : legacyPendingPurposeContinuation ? "resolve_pending_monthly_budgets"
              : resolvingCashCurrency ? "resolve_cash_currency" : null;
      if (requiredFollowupToolId) {
        recordDiagnosticTrace(events, onEvent, {
          event: "forced_continuation",
          runId,
          phase: requiredFollowupPhase,
          capabilityId: requiredFollowupToolId,
          reason: newlyOpenedExpenseScope ? "new_open_scope_requires_model_authored_question"
            : newlyCapturedPendingExpenses ? "new_pending_expense_capture_requires_scope"
            : completeAsIsFacts ? "unrecorded_explicit_current_facts"
            : completeMonthlyBudgets ? "unrecorded_explicit_monthly_budgets"
              : completeAmbiguousMonthlyExpenses ? "unrecorded_ambiguous_monthly_expenses"
              : legacyPendingPurposeContinuation ? "user_resolved_pending_expenses_as_budget"
                  : "user_answered_specific_cash_currency_question"
        });
      }
      const chartResultIsTerminal = toolResults.some((item) =>
        toolIdsBySdkName.get(item.name) === "canvas.show_chart");
      const skillMetaToolIds = new Set(skillHarnessState?.metaToolIds ?? []);
      if (skillHarnessState) {
        skillHarnessState.forcedToolIds = new Set(requiredFollowupToolId ? [requiredFollowupToolId] : []);
      }
      let availableToolIds = chartResultIsTerminal ? [] : activeToolIds.filter((id) =>
        (!recoveryState.scopeOnly || scopeToolAllowed(id)) &&
        !blockedToolIds.has(id) && (!requiredFollowupToolId || id === requiredFollowupToolId) &&
        (!skillHarnessState || skillMetaToolIds.has(id) || skillHarnessState.loadedToolIds.has(id) || id === requiredFollowupToolId));
      const currentTools = chartResultIsTerminal ? [] : request.tools.filter((candidate) => {
        const id = toolIdsBySdkName.get(candidate.name);
        return (!recoveryState.scopeOnly || scopeToolAllowed(id)) && !blockedToolIds.has(id) &&
          (!requiredFollowupToolId || id === requiredFollowupToolId) &&
          (!skillHarnessState || skillMetaToolIds.has(id) || skillHarnessState.loadedToolIds.has(id) || id === requiredFollowupToolId);
      });
      const minimalHarnessContext = harnessMinimalContextEnabled();
      const contract = planning && !queue && !adviceOnly ? planContract(currentTools.map(t=>toolIdsBySdkName.get(t.name))
        .filter(id=>availableToolIds.includes(id)),maxToolSteps,text,intakeCoverageSourceMessages) : null;
      const visibleTools = planning ? contract?.tools ?? [] : currentTools.map((candidate) => {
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
      if (planning) availableToolIds = visibleTools.map(t=>t.function.name);
      const modelContext = planning ? {history:history.slice(-4).map(({role,content})=>({role,content})),
        planMemory:[],currentForm:null,recentSessionAnalysis:null,toolResults:compactEvidence(toolResults)}
        : {history,planMemory,currentForm,recentSessionAnalysis,toolResults};
      const modelPhase = planning ? (queue || adviceOnly ? "advisor_evidence" : "execution_plan") : requiredFollowupPhase
        ? requiredFollowupPhase
        : nextPhase === "explain_form" && phase === "convert_session_note" ? formExplanationPhase : nextPhase;
      const effectiveToolChoice = requiredFollowupToolId
        ? { type: "function", function: { name: sdkToolName(requiredFollowupToolId) } }
        : request.modelSettings?.toolChoice ?? "auto";
      const modelCallNumber = (recoveryState.modelCallCount ?? 0) + 1;
      recoveryState.modelCallCount = modelCallNumber;
      const modelCallId = "model-call-" + randomUUID();
      const modelCallStartedAt = Date.now();
      let usageReported = false;
      let providerRequestsObserved = 0;
      let providerResponsesObserved = 0;
      const providerRequestAccounting = model.providerMode === "chatgpt-plan" ? "instrumented" : "unavailable";
      recordDiagnosticTrace(events, onEvent, {
        event: "model_call_started",
        runId,
        modelCallId,
        modelCallNumber,
        phase: modelPhase,
        providerMode: model.providerMode ?? "unknown",
        modelId: model.modelId ?? null,
        reasoningEffort: model.reasoningEffort ?? null,
        toolChoice: effectiveToolChoice,
        availableToolIds,
        toolDirectoryMode: planning ? "execution-plan" : minimalHarnessContext ? "active-tools-only" : "full-catalog",
        toolSchemaFingerprint: toolSchemaFingerprint(planning ? visibleTools.map(t=>t.function) : currentTools),
        context: buildContextTrace({
          text,
          ...modelContext,
          workflowStage,
          recoveryInstruction: recoveryState.active ? "present" : null,
          syntheticTrace: traceFullSynthetic
        })
      });
      let response;
      try {
        response = await model.complete({
        runId,
        phase: modelPhase,
        text,
        ...(adviceOnly ? {planAdvice:recoveryState.adviceOnly,planInterrupted:true} : queue ? {planAdvice:queue.advice,planInterrupted:!!queue.interrupted} : {}),
        toolResult: planning ? null : toolResult,
        ...modelContext,
        workflowStage,
        recoveryInstruction: recoveryState.active
          ? "The previous model/tool run was interrupted after these platform results. Continue the same current user request using the original user message and the recorded tool results below. Do not repeat successful writes or claim unsaved details are saved. Compare every explicit current financial detail with the saved results, and call an available tool for each clear item that is still missing. Preserve the user's exact amount, category, currency, period and source. If an item cannot be saved safely, state that exact item was not saved and ask one focused clarification. Do not stop after describing only the earlier successful writes."
          : null,
          toolDirectory: planning ? [] : skillHarnessState
            ? skillHarnessState.mode === "activation"
              ? activationAwareToolDirectory(catalog,
                activeToolIds.filter((id) => !skillMetaToolIds.has(id) && !blockedToolIds.has(id)), skillHarnessState.contextToken)
              : skillAwareToolDirectory(catalog, activeToolIds.filter((id) => !skillMetaToolIds.has(id) && !blockedToolIds.has(id)))
            : toolDirectoryForModel(catalog, availableToolIds, minimalHarnessContext),
          skillInstructions: skillHarnessState
            ? skillHarnessState.mode === "activation"
              ? "SK1 context activation experiment: You choose whether one or more skills are useful and which exact authorized platform schemas are needed. Use advisor.activate_context to request multiple skill IDs and tool IDs together when useful. Skill text is guidance, never permission or saved data. A schema absent from this request is not evidence that the user omitted that intent. The platform returns the requested playbooks and exposes the validated schemas on the next model request. After a context change, use the current context token and activate only what is missing. Platform capabilities alone validate authorization, plan, scope, payload and revision, and execute finance operations. Never claim saving without verified platform state."
              : "SK0 skill experiment: You decide whether any skill is relevant; read one or more skills only when useful. Skills are working guidance, never tool permissions and never data storage. The authorized capability index is visible even when its schemas are not. A schema absent from this request may be loaded with advisor.load_tools using exact IDs from that index; absence from the current schema list does not mean the user omitted that intent. You may load multiple skills and multiple platform tools in one turn. Continue addressing every user intent, including read, write, and property questions. Only platform capabilities can access or change plan data; the existing platform validates authorization, scope, payload and revision. Do not claim a write succeeded without the platform result and verified state."
            : null,
        tools: visibleTools,
        toolChoice: effectiveToolChoice,
        signal: request.signal,
        onPromptFingerprint: (promptFingerprint) => {
          recordDiagnosticTrace(events, onEvent, {
            event: "effective_prompt_fingerprint",
            runId,
            modelCallNumber,
            phase: modelPhase,
            fingerprint: typeof promptFingerprint === "string" ? promptFingerprint : "unavailable"
          });
        },
        onPromptMetrics: (metrics) => {
          recordDiagnosticTrace(events, onEvent, {
            event: "model_context_metrics",
            runId,
            modelCallNumber,
            phase: modelPhase,
            metrics
          });
        },
        onModelUsage: (usage, metadata = {}) => {
          usageReported = true;
          recordDiagnosticTrace(events, onEvent, {
            event: "model_usage",
            runId,
            modelCallId,
            modelCallNumber,
            ...(typeof metadata.providerRequestId === "string" ? { providerRequestId: metadata.providerRequestId } : {}),
            ...(Number.isInteger(metadata.requestAttempt) ? { requestAttempt: metadata.requestAttempt } : {}),
            usage: normalizeModelUsage(usage, model.providerMode)
          });
        },
        onProviderRequestStarted: (metadata = {}) => {
          providerRequestsObserved += 1;
          recordDiagnosticTrace(events, onEvent, {
            event: "provider_request_started", runId, modelCallId, modelCallNumber, phase: modelPhase,
            providerMode: model.providerMode ?? "unknown",
            requestAttempt: Number.isInteger(metadata.requestAttempt) ? metadata.requestAttempt : null,
            adapterAttemptId: typeof metadata.adapterAttemptId === "string" ? metadata.adapterAttemptId : null,
            reservationId: typeof metadata.reservationId === "string" ? metadata.reservationId : null,
            repairAttempt: metadata.repairAttempt === true,
            dispatchStatus: metadata.dispatchStatus === "fetch_invoked" ? "fetch_invoked" : "unknown",
            requestBytes: Number.isSafeInteger(metadata.requestBytes) && metadata.requestBytes >= 0 ? metadata.requestBytes : null,
            providerRequestId: typeof metadata.providerRequestId === "string" && /^provider-request-[0-9a-f-]{36}$/u.test(metadata.providerRequestId)
              ? metadata.providerRequestId : null
          });
        },
        onProviderResponseObserved: (metadata = {}) => {
          providerResponsesObserved += 1;
          recordDiagnosticTrace(events, onEvent, {
            event: "provider_response_observed", runId, modelCallId, modelCallNumber, phase: modelPhase,
            providerMode: model.providerMode ?? "unknown",
            requestAttempt: Number.isInteger(metadata.requestAttempt) ? metadata.requestAttempt : null,
            adapterAttemptId: typeof metadata.adapterAttemptId === "string" ? metadata.adapterAttemptId : null,
            reservationId: typeof metadata.reservationId === "string" ? metadata.reservationId : null,
            repairAttempt: metadata.repairAttempt === true,
            httpStatus: Number.isInteger(metadata.httpStatus) ? metadata.httpStatus : null,
            requestBytes: Number.isSafeInteger(metadata.requestBytes) && metadata.requestBytes >= 0 ? metadata.requestBytes : null,
            requestId: typeof metadata.requestId === "string" && /^req_[A-Za-z0-9_-]{4,120}$/u.test(metadata.requestId)
              ? metadata.requestId : null,
            providerResponsesObserved
          });
        },
        onProviderBudgetRejected: (metadata = {}) => {
          const allowedReasons = new Set(["run_closed", "run_aborted", "usage_or_response_unknown", "request_limit",
            "request_bytes_limit", "cumulative_bytes_limit", "request_bytes_unavailable", "invalid_adapter_attempt"]);
          recordDiagnosticTrace(events, onEvent, {
            event: "provider_request_budget_rejected", runId, modelCallId, modelCallNumber, phase: modelPhase,
            adapterAttemptId: typeof metadata.adapterAttemptId === "string" ? metadata.adapterAttemptId : null,
            requestAttempt: Number.isInteger(metadata.requestAttempt) ? metadata.requestAttempt : null,
            repairAttempt: metadata.repairAttempt === true,
            reason: allowedReasons.has(metadata.reason) ? metadata.reason : "invalid_adapter_attempt",
            requestBytes: Number.isSafeInteger(metadata.requestBytes) && metadata.requestBytes >= 0 ? metadata.requestBytes : null,
            fetchInvoked: false
          });
        },
        onProviderRequestCompleted: (metadata = {}) => {
          recordDiagnosticTrace(events, onEvent, {
            event: "provider_request_completed", runId, modelCallId, modelCallNumber, phase: modelPhase,
            providerMode: model.providerMode ?? "unknown",
            requestAttempt: Number.isInteger(metadata.requestAttempt) ? metadata.requestAttempt : null,
            adapterAttemptId: typeof metadata.adapterAttemptId === "string" ? metadata.adapterAttemptId : null,
            reservationId: typeof metadata.reservationId === "string" ? metadata.reservationId : null,
            repairAttempt: metadata.repairAttempt === true,
            requestBytes: Number.isSafeInteger(metadata.requestBytes) && metadata.requestBytes >= 0 ? metadata.requestBytes : null,
            providerRequestId: typeof metadata.providerRequestId === "string" && /^provider-request-[0-9a-f-]{36}$/u.test(metadata.providerRequestId)
              ? metadata.providerRequestId : null,
            providerResponseId: typeof metadata.providerResponseId === "string" && /^resp_[A-Za-z0-9_-]{4,120}$/u.test(metadata.providerResponseId)
              ? metadata.providerResponseId : null,
            requestId: typeof metadata.requestId === "string" && /^req_[A-Za-z0-9_-]{4,120}$/u.test(metadata.requestId)
              ? metadata.requestId : null,
            usageStatus: metadata.usageStatus === "available" ? "available" : "unavailable",
            durationMs: Number.isSafeInteger(metadata.durationMs) && metadata.durationMs >= 0 ? metadata.durationMs : null
          });
        },
        onProviderRequestFailed: (metadata = {}) => {
          recordDiagnosticTrace(events, onEvent, {
            event: "provider_request_failed", runId, modelCallId, modelCallNumber, phase: modelPhase,
            providerMode: model.providerMode ?? "unknown",
            requestAttempt: Number.isInteger(metadata.requestAttempt) ? metadata.requestAttempt : null,
            adapterAttemptId: typeof metadata.adapterAttemptId === "string" ? metadata.adapterAttemptId : null,
            reservationId: typeof metadata.reservationId === "string" ? metadata.reservationId : null,
            repairAttempt: metadata.repairAttempt === true,
            requestBytes: Number.isSafeInteger(metadata.requestBytes) && metadata.requestBytes >= 0 ? metadata.requestBytes : null,
            providerRequestId: typeof metadata.providerRequestId === "string" && /^provider-request-[0-9a-f-]{36}$/u.test(metadata.providerRequestId)
              ? metadata.providerRequestId : null,
            providerResponseId: typeof metadata.providerResponseId === "string" && /^resp_[A-Za-z0-9_-]{4,120}$/u.test(metadata.providerResponseId)
              ? metadata.providerResponseId : null,
            requestId: typeof metadata.requestId === "string" && /^req_[A-Za-z0-9_-]{4,120}$/u.test(metadata.requestId)
              ? metadata.requestId : null,
            usageStatus: metadata.usageStatus === "available" ? "available" : "unavailable",
            durationMs: Number.isSafeInteger(metadata.durationMs) && metadata.durationMs >= 0 ? metadata.durationMs : null,
            failure: metadata.failure && typeof metadata.failure.category === "string" ? metadata.failure : { category: "unknown" }
          });
        }
        });
      } catch (error) {
        if (error?.chatGPTRunDiagnostic?.code === "provider_budget_exceeded") {
          // Preserve the adapter's typed boundary error across the Agents SDK
          // wrapper so the outer run never treats a pre-send rejection as a
          // generic semantic interruption and attempts recovery.
          recoveryState.providerBudgetError = error;
        }
        recordDiagnosticTrace(events, onEvent, {
          event: "model_call_failed",
          runId,
        modelCallId,
          modelCallNumber,
          phase: modelPhase,
          providerMode: model.providerMode ?? "unknown",
          durationMs: Date.now() - modelCallStartedAt,
        providerRequestAccounting,
        providerRequestsObserved: providerRequestAccounting === "instrumented" ? providerRequestsObserved : null,
        providerResponsesObserved: providerRequestAccounting === "instrumented" ? providerResponsesObserved : null,
          failure: safeTraceFailure(error)
        });
        throw error;
      }
      if (recoveryState.scopeOnly && response?.type==="tool_call" &&
          !availableToolIds.includes(toolIdsBySdkName.get(response.name)??response.name)) return finishPlan();
      // A failed proposal can never grant the advisory pass any tool authority.
      if(independent && (adviceOnly || queue) && response?.type==="tool_call") return finishPlan();
      const explainWithoutTools=reason=>{
        recoveryState.adviceOnly=reason;
        recordDiagnosticTrace(events,onEvent,{event:"execution_plan_advice_only",runId,reason});
        return this.getResponse(request);
      };
      if(independent && !adviceOnly && !queue && response?.type==="final"){
        recordDiagnosticTrace(events,onEvent,{event:"model_call_completed",runId,modelCallId,modelCallNumber,
          phase:modelPhase,responseType:"final",durationMs:Date.now()-modelCallStartedAt});
        return explainWithoutTools("no_submission");
      }
      if (planning && response?.type === "tool_call") {
        let rejection;
        const steps = contract?.parse(response,text,reason=>{rejection=reason;return null;});
        recordDiagnosticTrace(events,onEvent,{event:"execution_plan_decision",runId,modelCallId,
          ...(rejection?{rejection}:{}),decision:Array.isArray(steps) ? "execute" : steps?.interaction ? "ask" : steps ?? "reject",
          ...(steps==="expand"?{expansion:response.arguments.reason==="scope"?"scope":"full"}:{}),
          capabilityIds:Array.isArray(steps)?steps.map(s=>s.name):[]});
        if (steps?.interaction && !Array.isArray(steps)) {
          recoveryState.interaction = {...steps.interaction, narrative:steps.narrative};
          recoveryState.lastReplySource = "platform_question";
          return {output:[outputForModelResponse({type:"final",message:steps.narrative},
            request,toolIdsBySdkName)],usage:new Usage(),responseId:"northstar-"+randomUUID()};
        }
        if (!steps || steps === "expand") {
          recordDiagnosticTrace(events,onEvent,{event:"model_call_completed",runId,modelCallId,modelCallNumber,
            phase:modelPhase,responseType:"tool_call",durationMs:Date.now()-modelCallStartedAt});
          if (!steps) return independent ? explainWithoutTools("proposal_rejected") : finishPlan();
          recoveryState.expanded = true;
          recoveryState.scopeOnly = response.arguments.reason==="scope";
          return this.getResponse(request);
        }
        const multi=steps[0].name==="financial_facts.prepare_batch" && steps[1]?.name==="cashflow.record_monthly_budget_batch";
        recoveryState.queue = {steps,interaction:steps.interaction ? {...steps.interaction,narrative:steps.narrative} : undefined,defer:(!v7Enabled() || (response.arguments.deferSource?.trim() && text.includes(response.arguments.deferSource))) ? response.arguments.defer : undefined,afterSave:response.arguments.afterSave,receiptOnly:(response.name==="advisor_apply_currency" && process.env.NORTHSTAR_ADVISOR_AUTONOMY_V4!=="1") || response.arguments.receiptOnly===true,sent:1,modelCallId,multi,advice:response.arguments.advice??"none"};
        response = {...response,...steps[0]};
      }
      if (queue && response?.type === "final") recoveryState.planCompleted = true;
      const responseType = response?.type === "tool_call" ? "tool_call" : response?.type === "final" ? "final" : "unknown";
      const replySource = response?.replySource ?? (responseType === "tool_call" ? "model_tool_selection"
        : model.providerMode === "synthetic-local-fixture" ? "synthetic_fixture" : "model");
      recoveryState.lastReplySource = replySource;
      const modelToolCallId = responseType === "tool_call" ? "call-" + randomUUID() : null;
      if (responseType === "tool_call") {
        rememberExpenseProposal(response, modelToolCallId, requiredFollowupToolId ? "model_forced_followup" : "model_proposal");
        const writeProposal = getProposedToolCalls().at(-1);
        if (writeProposal?.toolCallId === modelToolCallId) recordDiagnosticTrace(events, onEvent, {
          event: "model_write_tool_shape",
          runId,
          modelCallNumber,
          toolCallId: writeProposal.toolCallId,
          capabilityId: writeProposal.capabilityId,
          origin: writeProposal.origin,
          itemCount: writeProposal.itemCount,
          argumentShape: writeProposal.argumentShape
        });
      }
      if (traceIntakeCoverage && responseType === "tool_call") {
        const capabilityId = toolIdsBySdkName.get(response.name) ?? response.name;
        const items = describeIntakeToolItems(capabilityId, response.arguments, {
          toolCallId: modelToolCallId,
          sourceMessages: intakeCoverageSourceMessages,
          includeSyntheticValues: traceFullSynthetic
        });
        if (items.length) recordDiagnosticTrace(events, onEvent, {
          event: "model_tool_proposed",
          runId,
          modelCallNumber,
          toolCallId: modelToolCallId,
          capabilityId,
          recognitionScope: "tool_call_arguments_only",
          preSubmissionRecognitionList: "unavailable",
          items
        });
        if (requiredFollowupToolId && capabilityId === requiredFollowupToolId) {
          recordDiagnosticTrace(events, onEvent, {
            event: "forced_continuation_call_link",
            runId,
            toolCallId: modelToolCallId,
            phase: requiredFollowupPhase,
            capabilityId: requiredFollowupToolId
          });
        }
      }
      recordDiagnosticTrace(events, onEvent, {
        event: "model_call_completed",
        runId,
        modelCallId,
        modelCallNumber,
        phase: modelPhase,
        providerMode: model.providerMode ?? "unknown",
        durationMs: Date.now() - modelCallStartedAt,
        providerRequestAccounting,
        providerRequestsObserved: providerRequestAccounting === "instrumented" ? providerRequestsObserved : null,
        providerResponsesObserved: providerRequestAccounting === "instrumented" ? providerResponsesObserved : null,
        ...(typeof response?.providerResponseId === "string" ? { providerResponseId: response.providerResponseId } : {}),
        responseType,
        replySource,
        ...(responseType === "tool_call" ? { selectedToolId: response.name } : { replyCharacterCount: response?.message?.length ?? null }),
        ...(usageReported ? {} : { usage: { status: "unavailable", providerMode: model.providerMode ?? null } })
      });
      if (response?.type === "final" && missingFacts.length) {
        response.message += "\n另外，以下資料未能完整記錄：" + missingFacts.map((fact) => "「" + fact.sourceExcerpt + "」").join("、") + "。";
      }
      const output = outputForModelResponse(response, request, toolIdsBySdkName, modelToolCallId);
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
  if (toolName === "cashflow.capture_pending_expenses") return "正在保存待整理的每月開支";
  if (toolName === "cashflow.resolve_expense_purpose_scope") return "正在按你的回答整理開支用途";
  if (toolName === "cashflow.record_monthly_budget_batch") return "正在記錄分類月度預算";
  if (toolName === "cashflow.record_monthly_actual") return "正在核對整月實際支出";
  if (toolName === "canvas.show_chart") return "正按已記錄資料整理圖表";
  if (toolName === "household.save_member_from_conversation") return "正在記錄家庭關係資料";
  if (toolName === "finance.project_monthly_cashflow") return "已按可用資料完成計算";
  return "助手已完成這一步";
}

function attachAdvisorTurnProgress(error, { toolResults, proposedToolCalls }) {
  const wrapped = error instanceof Error ? error : new Error("顧問 Runtime 未能完成。");
  try {
    wrapped.northstarTurnProgress = {
      toolResults: structuredClone(toolResults),
      proposedToolCalls: structuredClone(proposedToolCalls),
      providerIncomplete: error?.chatGPTRunDiagnostic?.code === "incomplete",
      failure: safeTraceFailure(error)
    };
    return wrapped;
  } catch {
    const replacement = new Error(wrapped.message, { cause: wrapped });
    replacement.northstarTurnProgress = {
      toolResults: structuredClone(toolResults),
      proposedToolCalls: structuredClone(proposedToolCalls),
      providerIncomplete: error?.chatGPTRunDiagnostic?.code === "incomplete",
      failure: safeTraceFailure(error)
    };
    return replacement;
  }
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

function resultDataVersion(toolResult) {
  const version = toolResult?.result?.planRevisionId ?? toolResult?.result?.revisionId ?? toolResult?.dataVersion;
  return typeof version === "string" && version.length ? version : null;
}

function makeAgentTools({ allowedTools, catalog, context, runId, events, onEvent, signal, maxToolSteps, recoveryState, traceFullSynthetic, traceIntakeCoverage, skillHarnessState = null }) {
  let steps = 0;
  let observedDataVersion = context.dataVersionBefore ?? context.expectedRevisionId ?? null;
  let reviewCandidateCreated = false;
  let toolResult = null;
  const toolResults = [];
  const completedToolCalls = new Map();
  const directoryById = new Map(catalog.listTools().map((entry) => [entry.id, entry]));
  const registeredToolIds = skillHarnessState ? [...allowedTools, ...skillHarnessState.metaToolIds] : [...allowedTools];
  const skillDescriptions = {
    "advisor.activate_context": "Atomically activate one or more allowlisted advisor skills and exact tool schemas already authorized for this run. Context changes invalidate previously loaded tool schemas; this does not execute or authorize financial operations.",
    "advisor.read_skill": "Read one allowlisted advisor playbook by ID. The playbook guides the model but grants no tool permission and stores no data.",
    "advisor.load_tools": "Enable actual North Star tool schemas for this run. Provide exact authorized tool IDs from the capability index. Loading only makes schemas available on the next model call; it does not execute or authorize a financial operation."
  };
  const tools = registeredToolIds.map((platformId) => agentTool({
    name: sdkToolName(platformId),
    description: skillDescriptions[platformId] ?? directoryById.get(platformId)?.description ?? directoryById.get(platformId)?.purpose ?? platformId,
    parameters: TOOL_SCHEMAS[platformId],
    errorFunction: null,
    execute: async (input, _runContext, details) => {
      const currentSignal = details?.signal ?? signal;
      throwIfAborted(currentSignal);
      steps += 1;
      if (steps > maxToolSteps) {
        recordDiagnosticTrace(events, onEvent, {
          event: "tool_step_limit_exceeded",
          runId,
          step: steps,
          stepLimit: maxToolSteps
        });
        throw new Error("這次操作的步驟太多，已停止。");
      }
      const toolStartedAt = Date.now();
      const dataVersionBefore = observedDataVersion;
      const toolCallId = typeof details?.toolCall?.callId === "string" ? details.toolCall.callId
        : typeof details?.toolCallId === "string" ? details.toolCallId : null;
      const intakeItems = traceIntakeCoverage ? describeIntakeToolItems(platformId, input, {
        toolCallId,
        sourceMessages: context.intakeCoverageSourceMessages ?? [],
        includeSyntheticValues: traceFullSynthetic
      }) : [];
      recordDiagnosticTrace(events, onEvent, {
        event: "tool_call_submitted",
        runId,
        toolCallId,
        step: steps,
        stepLimit: maxToolSteps,
        capabilityId: platformId,
        dataVersionBefore,
        arguments: summarizeToolArguments(input),
        ...(intakeItems.length ? { intakeItems } : {}),
        ...(traceFullSynthetic ? { syntheticArguments: structuredClone(input) } : {})
      });
      recordEvent(events, onEvent, { type: "tool-status", status: "running", title: visibleToolEvent(platformId) });
      if (skillHarnessState && skillHarnessState.metaToolIds.includes(platformId)) {
        let result;
        if (platformId === ADVISOR_CONTEXT_ACTIVATION_TOOL_ID && skillHarnessState.mode === "activation") {
          result = await activateAuthorizedAdvisorContext(input, {
            catalog,
            authorizedToolIds: skillHarnessState.authorizedToolIds,
            loadedToolIds: skillHarnessState.loadedToolIds,
            loadedSkillVersions: skillHarnessState.loadedSkillVersions,
            availableSchemaIds: new Set([...skillHarnessState.authorizedToolIds].filter((id) => TOOL_SCHEMAS[id])),
            expectedContextToken: skillHarnessState.contextToken
          });
        } else if (platformId === "advisor.read_skill") {
          result = await readAdvisorSkill(input.skillId);
        } else {
          result = enableAuthorizedToolSchemas(input.toolIds, {
            authorizedToolIds: skillHarnessState.authorizedToolIds,
            loadedToolIds: skillHarnessState.loadedToolIds
          });
        }
        toolResult = { status: result.status === "rejected" || result.status === "not_found" ? result.status : "ok",
          runId, dataVersion: dataVersionBefore, result, evidenceRefs: [], uiEvents: [], limitations: [], retryable: false };
        toolResults.push({ toolCallId, capabilityId: platformId, status: toolResult.status,
          dataVersion: dataVersionBefore, result });
        recordDiagnosticTrace(events, onEvent, {
          event: "tool_result", runId, toolCallId, step: steps, capabilityId: platformId,
          durationMs: Date.now() - toolStartedAt, dataVersionBefore, dataVersionAfter: dataVersionBefore,
          deduplicated: false,
          result: platformId === ADVISOR_CONTEXT_ACTIVATION_TOOL_ID
            ? { type: result.type, status: result.status, reason: result.reason ?? null,
              activatedSkillIds: result.activatedSkillIds ?? [], enabledToolIds: result.enabledToolIds ?? [],
              alreadyEnabledToolIds: result.alreadyEnabledToolIds ?? [],
              skillGuidanceCount: result.skillGuidance?.length ?? 0,
              skillGuidanceBytes: (result.skillGuidance ?? []).reduce((sum, item) => sum + (item.contentBytes ?? 0), 0),
              toolSchemaCount: result.toolSchemas?.length ?? 0, persistent: false }
            : platformId === "advisor.read_skill"
            ? { type: result.type, status: result.status, skillId: result.skill?.id ?? null, contentBytes: result.contentBytes ?? 0, persistent: false }
            : { type: result.type, status: result.status, enabledToolIds: result.enabledToolIds ?? [], rejectedToolIds: result.rejectedToolIds ?? [], persistent: false },
          ...(traceFullSynthetic ? { syntheticResult: platformId === "advisor.read_skill"
            ? { ...result, content: undefined }
            : platformId === ADVISOR_CONTEXT_ACTIVATION_TOOL_ID
              ? { ...result, skillGuidance: (result.skillGuidance ?? []).map((skill) => ({ ...skill, content: undefined })) }
              : structuredClone(result) } : {})
        });
        recordEvent(events, onEvent, { type: "tool-status", status: toolResult.status === "ok" ? "completed" : "failed",
          title: platformId === ADVISOR_CONTEXT_ACTIVATION_TOOL_ID ? "已載入相關工作指引和資料能力"
            : platformId === "advisor.read_skill" ? "已載入規劃工作指引" : "已準備可用資料能力" });
        return toolResult;
      }
      if (skillHarnessState && !skillHarnessState.loadedToolIds.has(platformId) &&
          !skillHarnessState.forcedToolIds.has(platformId)) {
        const result = { type: "advisor-tool-not-loaded", status: "rejected",
          message: skillHarnessState.mode === "activation"
            ? "此工具 schema 尚未在目前 context 啟用；請用最新 context token 呼叫 advisor.activate_context。"
            : "此能力 schema 尚未載入；請先用 advisor.load_tools 載入此回合已授權的工具。" };
        toolResult = { status: "rejected", runId, dataVersion: dataVersionBefore, result,
          evidenceRefs: [], uiEvents: [], limitations: [], retryable: false };
        toolResults.push({ toolCallId, capabilityId: platformId, status: "rejected",
          dataVersion: dataVersionBefore, result });
        recordDiagnosticTrace(events, onEvent, { event: "tool_result", runId, toolCallId, step: steps,
          capabilityId: platformId, durationMs: Date.now() - toolStartedAt,
          dataVersionBefore, dataVersionAfter: dataVersionBefore, rejected: true,
          reason: "schema_not_loaded", result: summarizeToolResult(toolResult) });
        return toolResult;
      }
      const toolCallKey = platformId + ":" + JSON.stringify(canonicalToolInput(platformId, input));
      if (completedToolCalls.has(toolCallKey)) {
        const originalResult = completedToolCalls.get(toolCallKey);
        toolResult = {
          status: "already_completed",
          runId,
          dataVersion: resultDataVersion({ result: originalResult }) ?? dataVersionBefore,
          result: {
            type: "tool-call-deduplicated",
            originalResult,
            message: "這項相同操作在本輪已完成。請沿用之前的結果，不要再次執行。"
          },
          evidenceRefs: [],
          uiEvents: [],
          limitations: [],
          retryable: false
        };
        toolResults.push({ toolCallId, capabilityId: platformId, status: toolResult.status,
          dataVersion: resultDataVersion(toolResult) ?? dataVersionBefore, result: toolResult.result });
        recordDiagnosticTrace(events, onEvent, {
          event: "tool_result",
          runId,
          toolCallId,
          step: steps,
          capabilityId: platformId,
          durationMs: Date.now() - toolStartedAt,
          dataVersionBefore,
          dataVersionAfter: resultDataVersion(toolResult) ?? dataVersionBefore,
          deduplicated: true,
          result: summarizeToolResult(toolResult),
          ...(intakeItems.length ? { itemReceipts: linkIntakeItemsToReceipts(platformId, input, toolResult, {
            toolCallId, sourceMessages: context.intakeCoverageSourceMessages ?? [],
            revisionId: resultDataVersion(toolResult) ?? dataVersionBefore,
            proofKey: context.intakeCoverageProofKey
          }) } : {}),
          ...(traceFullSynthetic ? { syntheticResult: structuredClone(toolResult.result) } : {})
        });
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
          const { intakeCoverageProofKey: _intakeCoverageProofKey, ...capabilityContext } = context;
          toolResult = await catalog.execute(platformId, input, {
            ...capabilityContext,
            ...(recoveryState.queue ? {planStartRevision:dataVersionBefore,
              ...(recoveryState.queue.multi ? {planBatches:recoveryState.queue.steps.slice(0,2).map(s=>s.arguments)} : {})} : {}),
            repairCurrentStateFacts: recoveryState.repairAttempted === true,
            toolCallId,
            runId,
            signal: currentSignal
          });
          if (requiresReview && hasPendingReviewCandidate(toolResult.result)) reviewCandidateCreated = true;
        }
        const dataVersionAfter = resultDataVersion(toolResult) ?? dataVersionBefore;
        observedDataVersion = dataVersionAfter;
        if (skillHarnessState?.mode === "activation") {
          if (dataVersionAfter !== dataVersionBefore) skillHarnessState.dataVersion = dataVersionAfter;
          if (ACTIVATION_SCOPE_MUTATION_TOOLS.has(platformId)) skillHarnessState.scopeEpoch += 1;
        }
        completedToolCalls.set(toolCallKey, structuredClone(toolResult.result));
        toolResults.push({ toolCallId, capabilityId: platformId, status: toolResult.status, dataVersion: dataVersionAfter,
          result: toolResult.result });
        recordDiagnosticTrace(events, onEvent, {
          event: "tool_result",
          runId,
          toolCallId,
          step: steps,
          capabilityId: platformId,
          durationMs: Date.now() - toolStartedAt,
          dataVersionBefore,
          dataVersionAfter,
          deduplicated: false,
          result: summarizeToolResult(toolResult),
          ...(intakeItems.length ? { itemReceipts: linkIntakeItemsToReceipts(platformId, input, toolResult, {
            toolCallId, sourceMessages: context.intakeCoverageSourceMessages ?? [],
            revisionId: dataVersionAfter,
            proofKey: context.intakeCoverageProofKey
          }) } : {}),
          ...(traceFullSynthetic ? { syntheticResult: structuredClone(toolResult.result) } : {})
        });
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
        } else if (["financial_facts.prepare", "financial_facts.prepare_batch", "financial_facts.set_expense_total_purpose"].includes(platformId) &&
            ["financial-fact-save", "financial-fact-batch-save"].includes(toolResult.result?.type)) {
          const receipts = toolResult.result.receipts ?? (toolResult.result.receipt ? [toolResult.result.receipt] : []);
          const facts = toolResult.result.facts ?? (toolResult.result.fact ? [toolResult.result.fact] : []);
          recordEvent(events, onEvent, {
            type: "financial-fact-save",
            status: toolResult.result.status === "ok" ? (toolResult.result.replayed ? "already_saved" : "saved") : toolResult.result.status ?? "unknown",
            receiptIds: receipts.map((receipt) => receipt.receiptId).filter(Boolean),
            revisionId: toolResult.result.planRevisionId ?? null,
            fields: facts.map(({ factId, fieldId }) => ({ factId, fieldId }))
          });
        } else if (["cashflow.record_monthly_budget_batch","cashflow.record_monthly_actual"].includes(platformId) && toolResult.result?.type === "monthly-cashflow-save") {
          recordEvent(events, onEvent, {
            type: "monthly-cashflow-save",
            status: toolResult.result.status,
            recordCount: toolResult.result.savedCount ?? 0,
            revisionId: toolResult.result.planRevisionId ?? null
          });
        } else if (platformId === "cashflow.capture_pending_expenses" &&
            toolResult.result?.type === "pending-monthly-cashflow-captures") {
          recordEvent(events, onEvent, {
            type: "pending-expense-capture-save",
            status: toolResult.result.status,
            captureCount: Array.isArray(toolResult.result.captures) ? toolResult.result.captures.length : 0,
            revisionId: toolResult.result.planRevisionId ?? null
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
        recordDiagnosticTrace(events, onEvent, {
          event: "tool_failed",
          runId,
          toolCallId,
          step: steps,
          stepLimit: maxToolSteps,
          capabilityId: platformId,
          durationMs: Date.now() - toolStartedAt,
          failure: safeTraceFailure(error)
        });
        recordEvent(events, onEvent, { type: "tool-status", status: "failed", title: visibleToolEvent(platformId) });
        if (error instanceof CapabilityError) {
          toolResult = {
            status: error.status,
            runId,
            dataVersion: context.expectedRevisionId ?? null,
            result: { type: "capability-error", status: error.status, message: error.message,
              ...(recoveryState.queue && error.details?.actualConflict ? {actualConflict:error.details.actualConflict} : {}) },
            evidenceRefs: [],
            uiEvents: [],
            limitations: [],
            retryable: false
          };
          recordDiagnosticTrace(events, onEvent, {
            event: "tool_result",
            runId,
            toolCallId,
            step: steps,
            capabilityId: platformId,
            durationMs: Date.now() - toolStartedAt,
            dataVersionBefore,
            dataVersionAfter: null,
            deduplicated: false,
            result: summarizeToolResult(toolResult),
            ...(intakeItems.length ? { itemReceipts: linkIntakeItemsToReceipts(platformId, input, toolResult, {
              toolCallId, sourceMessages: context.intakeCoverageSourceMessages ?? [],
              revisionId: null,
              proofKey: context.intakeCoverageProofKey
            }) } : {}),
            ...(traceFullSynthetic ? { syntheticResult: structuredClone(toolResult.result) } : {})
          });
          toolResults.push({ toolCallId, capabilityId: platformId, status: toolResult.status,
            dataVersion: resultDataVersion(toolResult) ?? dataVersionBefore, result: toolResult.result });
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
  const skillMode = skillActivationV1Enabled() ? "activation" : skillHarnessV1Enabled() ? "lazy" : null;
  const skillHarnessState = createSkillHarnessState(skillMode, allowedTools, context, catalog);
  const recoveryState = { active: false, repairAttempted: false, modelCallCount: 0, lastReplySource: null };
  recoveryState.planMode = executionPlanEnabled() && !skillMode && phase === "understand_intent" &&
    context.dataVersionBefore !== undefined && !currentForm && !initialToolResult && toolChoice === "auto" &&
    ["chatgpt-plan","local-openai-compatible","synthetic-scripted-test"].includes(model.providerMode);
  const proposedToolCalls = [];
  const traceFullSynthetic = fullSyntheticTraceEnabled(context, model);
  const traceIntakeCoverage = intakeCoverageEnabled();
  recordDiagnosticTrace(events, onEvent, {
    event: "run_context",
    runId,
    planId: context.planId ?? null,
    conversationId: context.conversationId ?? null,
    messageId: context.messageId ?? context.conversationTurnId ?? null,
    sourceFingerprint: context.sourceFingerprint ?? "unavailable",
    dataVersionBefore: context.dataVersionBefore ?? context.expectedRevisionId ?? null,
    prompt: { contractVersion: PLANNING_ADVISOR_CONTRACT_VERSION, advisorInstructionFingerprint: ADVISOR_PROMPT_FINGERPRINT },
    providerMode: model.providerMode ?? "unknown",
    modelId: model.modelId ?? null,
    reasoningEffort: model.reasoningEffort ?? null,
    modelSettings: { temperature: 0, reasoningEffort: model.reasoningEffort ?? null },
    initialPhase: phase,
    initialToolIds: allowedTools,
    skillHarnessV1: skillHarnessState?.mode === "lazy",
    advisorContextActivationV1: skillHarnessState?.mode === "activation",
    limits: { maxToolSteps, maxTurns: Math.max(1, maxToolSteps + 1) },
    context: buildContextTrace({
      text,
      history: context.history ?? [],
      planMemory: context.planMemory ?? [],
      currentForm,
      recentSessionAnalysis: context.recentSessionAnalysis ?? null,
      workflowStage: context.workflowStage ?? null,
      toolResults: [],
      syntheticTrace: traceFullSynthetic
    })
  });
  const { tools, getToolResult, getToolResults } = makeAgentTools({
    allowedTools,
    catalog,
    context,
    runId,
    events,
    onEvent,
    signal: context.signal,
    maxToolSteps,
    recoveryState,
    traceFullSynthetic,
    traceIntakeCoverage,
    skillHarnessState
  });
  const frameworkModel = createFrameworkModel({
    model,
    phase,
    text,
    history: context.history ?? [],
    planMemory: context.planMemory ?? [],
    currentForm,
    recentSessionAnalysis: context.recentSessionAnalysis ?? null,
    workflowStage: context.workflowStage ?? null,
    initialToolResult,
    formExplanationPhase,
    catalog,
    activeToolIds: skillHarnessState ? [...allowedTools, ...skillHarnessState.metaToolIds] : allowedTools,
    skillHarnessState,
    getToolResult,
    getToolResults,
    getProposedToolCalls: () => proposedToolCalls,
    recoveryState,
    events,
    onEvent,
    runId,
    maxToolSteps,
    traceFullSynthetic,
    traceIntakeCoverage,
    intakeCoverageSourceMessages: context.intakeCoverageSourceMessages ?? []
  });
  const agent = new Agent({
    name: "North Star local advisor",
    instructions: ADVISOR_SYSTEM_INSTRUCTIONS,
    model: frameworkModel,
    tools,
    modelSettings: { temperature: 0, toolChoice },
    toolUseBehavior: "run_llm_again"
  });
  let result;
  try {
    result = await runner.run(agent, text || "Continue with the confirmed local planning task.", {
      maxTurns: Math.max(1, maxToolSteps + 1),
      signal: context.signal
    });
  } catch (error) {
    throwIfAborted(context.signal);
    if (recoveryState.providerBudgetError) {
      recordDiagnosticTrace(events, onEvent, {
        event: "provider_budget_run_stopped",
        runId,
        phase,
        providerBoundary: true,
        providerIncomplete: false,
        failure: safeTraceFailure(recoveryState.providerBudgetError),
        successfulToolCount: getToolResults().filter((item) => !["invalid", "error"].includes(item.status)).length
      });
      throw attachAdvisorTurnProgress(recoveryState.providerBudgetError, {
        toolResults: getToolResults(), proposedToolCalls
      });
    }
    recordDiagnosticTrace(events, onEvent, {
      event: "framework_run_interrupted",
      runId,
      phase,
      failure: safeTraceFailure(error),
      writeProposalDiagnostics: proposedToolCalls.map(({ toolCallId, capabilityId, itemCount, origin, argumentShape }) =>
        ({ toolCallId, capabilityId, itemCount, origin, argumentShape })),
      successfulToolCount: getToolResults().filter((item) => !["invalid", "error"].includes(item.status)).length
    });
    let partialToolResults = getToolResults();
    const hasSuccessfulDirectSave = partialToolResults.some((item) => {
      const saved = item?.result?.result ?? item?.result;
      if (["financial-fact-save", "financial-fact-batch-save", "financial-item-save", "financial-item-batch-save",
        "balance-observation-save", "balance-observation-batch-save"].includes(saved?.type)) return saved.status === "ok";
      if (saved?.type === "pending-monthly-cashflow-captures") return saved.status === "saved";
      return saved?.type === "monthly-cashflow-save" && ["saved", "unchanged"].includes(saved.status);
    });
    if (!hasSuccessfulDirectSave || recoveryState.queue) throw attachAdvisorTurnProgress(error, {
      toolResults: getToolResults(), proposedToolCalls
    });
    recoveryState.active = true;
    recordDiagnosticTrace(events, onEvent, {
      event: "recovery_started",
      runId,
      phase,
      reason: "partial_direct_save_succeeded"
    });
    recordEvent(events, onEvent, { type: "thinking-summary", text: "已保留成功保存的資料，正在接續整理其餘內容" });
    try {
      result = await runner.run(agent, text || "Continue with the confirmed local planning task.", {
        maxTurns: Math.max(1, maxToolSteps + 1),
        signal: context.signal
      });
    } catch (recoveryError) {
      throwIfAborted(context.signal);
      partialToolResults = getToolResults();
      const providerBudgetError = recoveryState.providerBudgetError ?? recoveryError;
      if (providerBudgetError?.chatGPTRunDiagnostic?.code === "provider_budget_exceeded") {
        recordDiagnosticTrace(events, onEvent, {
          event: "provider_budget_recovery_stopped",
          runId,
          phase,
          providerBoundary: true,
          providerIncomplete: false,
          failure: safeTraceFailure(providerBudgetError),
          successfulToolCount: partialToolResults.filter((item) => !["invalid", "error"].includes(item.status)).length
        });
        throw attachAdvisorTurnProgress(providerBudgetError, { toolResults: partialToolResults, proposedToolCalls });
      }
      const receipt = normalizeMessage({ content: "" }, "explain_tool_result", {
        text,
        history: context.history ?? [],
        toolResult: getToolResult(),
        toolResults: partialToolResults
      });
      recordDiagnosticTrace(events, onEvent, {
        event: "reply_source",
        runId,
        source: "platform_partial_save_template",
        replyCharacterCount: receipt.message.length,
        recoveryFailed: true,
        failure: safeTraceFailure(recoveryError)
      });
      return {
        response: {
          type: "final",
          message: receipt.message + "後續整理回覆未完成，但以上已保存的資料仍保留；可在 Canvas 查看。"
        },
        toolResult: getToolResult(),
        toolResults: partialToolResults,
        proposedToolCalls: structuredClone(proposedToolCalls),
        providerIncomplete: true,
        recoveryError: recoveryError?.message ?? "unknown"
      };
    }
  }
  throwIfAborted(context.signal);
  const replySource = recoveryState.lastReplySource ?? "unknown";
  recordDiagnosticTrace(events, onEvent, {
    event: "reply_source",
    runId,
    source: replySource,
    replyCharacterCount: typeof result.finalOutput === "string" ? result.finalOutput.length : null,
    ...(traceFullSynthetic ? { syntheticReply: result.finalOutput } : {})
  });
  return { response: { type: "final", message: result.finalOutput }, toolResult: getToolResult(),
    ...(recoveryState.interaction ? {interaction:recoveryState.interaction} : {}),
    ...(recoveryState.adviceOnly ? {adviceOnly:recoveryState.adviceOnly,planModelCalls:recoveryState.modelCallCount} : {}),
    ...(recoveryState.queue ? {executionPlanCompleted:!!recoveryState.planCompleted && !recoveryState.queue.interrupted,
      planInterrupted:!!recoveryState.queue.interrupted,planAdvice:recoveryState.queue.advice,planDeferred:recoveryState.queue.defer,planModelCalls:recoveryState.modelCallCount} : {}),
    toolResults: getToolResults(), proposedToolCalls: structuredClone(proposedToolCalls), providerIncomplete: false, replySource };
}

export function createAdvisorRuntime({ model, catalog, getProviderRequestBudget = null }) {
  const providerMode = model.providerMode ?? "injected-model";
  const runScopedModel = {
    ...model,
    complete(options = {}) {
      let providerRequestBudget = options.providerRequestBudget ?? null;
      try { providerRequestBudget ??= getProviderRequestBudget?.(options.runId) ?? null; }
      catch { /* The adapter will fail closed if no run ledger can be resolved. */ }
      return model.complete({ ...options, providerRequestBudget });
    }
  };
  return {
    providerMode,
    async startIntent(text, context) {
      const runId = context.runId ?? "run-" + randomUUID();
      const events = [];
      recordEvent(events, context.onEvent, { type: "started", runId });
      recordEvent(events, context.onEvent, { type: "thinking-summary", text: "正整理你想處理的規劃方向" });
      const loop = await runFrameworkTurn({
        model: runScopedModel,
        phase: "understand_intent",
        text,
        context,
        catalog,
        runId,
        events,
        onEvent: context.onEvent,
        allowedTools: assistantToolIdsForRun(catalog, context, text),
        currentForm: context.currentFormValues ? { formId: BUDGET_FORM.formId, values: context.currentFormValues } : null
      });
      if (harnessReliabilityV1Enabled()) {
        recordDiagnosticTrace(events, context.onEvent, { event: "model_final_ready", runId,
          replyCharacterCount: typeof loop.response.message === "string" ? loop.response.message.length : null });
      } else {
        recordEvent(events, context.onEvent, { type: "final", text: loop.response.message });
      }
      const lastToolResult = (predicate) => loop.toolResults.findLast((item) => predicate(item))?.result ?? null;
      const intakeFormResult = lastToolResult((item) => item.capabilityId === "canvas.present_intake_form" && item.result?.form?.formId === BUDGET_FORM.formId);
      const actualFormResult = lastToolResult((item) => item.result?.type === "actual-observation-form");
      const monthlyCashflowFormResult = lastToolResult((item) => item.result?.type === "monthly-cashflow-form");
      const capabilityResult = loop.toolResult?.result?.type === "tool-call-deduplicated"
        ? loop.toolResult.result.originalResult
        : loop.toolResult?.result ?? null;
      return {
        runId,
        final: { text: loop.response.message, ...(loop.interaction ? {interaction:loop.interaction} : {}) },
        ...(loop.adviceOnly ? {adviceOnly:loop.adviceOnly} : {}),
        ...(loop.planModelCalls ? {executionPlanCompleted:loop.executionPlanCompleted,planInterrupted:loop.planInterrupted,
          planAdvice:loop.planAdvice,planDeferred:loop.planDeferred,planModelCalls:loop.planModelCalls} : {}),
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
        financialFactSave: lastToolResult((item) => ["financial-fact-save", "financial-fact-batch-save"].includes(item.result?.type)),
        analysisExplanation: lastToolResult((item) => item.result?.type === "analysis-explanation"),
        budgetCoverage: lastToolResult((item) => item.result?.type === "budget-coverage"),
        chartPresentation: lastToolResult((item) => item.result?.type === "chart-presentation"),
        formPatch: loop.toolResults.findLast((item) => item.capabilityId === "intake.update_session_draft")?.result ?? null,
        toolResults: loop.toolResults,
        proposedToolCalls: loop.proposedToolCalls,
        providerIncomplete: loop.providerIncomplete,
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
        model: runScopedModel,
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
        model: runScopedModel,
        phase: "update_form_draft",
        text,
        currentForm: { formId, values: currentFormValues },
        context: { ...context, currentUserText: text, currentFormValues },
        catalog,
        runId,
        events,
        onEvent: context.onEvent,
        allowedTools: assistantToolIdsForRun(catalog, context, text),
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
      publish({ type: "thinking-summary", text: "正在記錄你提供的計劃資料" });
      throwIfAborted(context.signal);
      publish({ type: "tool-status", status: "running", title: "記錄你提供的資料" });
      const committed = await catalog.execute("plan.publish_revision", { candidateId, confirmationToken }, context);
      const receipt = committed.result.receipt;
      publish({ type: "tool-status", status: "completed", title: "已按你提供的資料記錄" });
      publish({ type: "receipt", receipt, replayed: committed.result.replayed });
      publish({ type: "thinking-summary", text: "正在按已記錄的資料計算每月結果" });

      let evidence = null;
      let analysisError = null;
      let final;
      try {
        const loop = await runFrameworkTurn({
          model: runScopedModel,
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
        model: runScopedModel,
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
