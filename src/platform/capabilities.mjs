import { createHash, randomUUID } from "node:crypto";
import { expensePurposeScopeV2Enabled } from "./expense-purpose-scope-feature.mjs";
import { harnessReliabilityV1Enabled } from "./harness-reliability-feature.mjs";
import { BUDGET_FIELD_DEFINITION_BY_ID, BUDGET_FIELD_DICTIONARY, BUDGET_FORM, FIELD_BY_ID } from "./intake-schema.mjs";
import { classifyFinancialFactField, FINANCIAL_FIELD_DICTIONARIES, FINANCIAL_FIELD_DEFINITION_BY_ID } from "../domain/financial-field-dictionary.mjs";
import { assessDeclaredValidityPeriod } from "../domain/financial-data-validity.mjs";
import { buildRegisteredFinancialFactFieldInventory } from "../domain/registered-financial-fact-inventory.mjs";
import { parsePlanningCoverageResult } from "../domain/planning-coverage-contract.mjs";
import { snapshotFinancialRecords } from "../domain/financial-record-snapshot.mjs";
import { hasGoalDependencyCycle } from "../domain/goal-dependencies.mjs";
import { comparePlanRevisionData } from "../domain/review-plan-revision-comparison.mjs";
import { compareReviewProgress } from "../domain/review-progress-comparison.mjs";
import {
  FINANCIAL_PLANNING_TAXONOMY_VERSION,
  FINANCIAL_ITEM_KIND_DEFINITIONS,
  GOAL_CATEGORY_DEFINITIONS,
  PROJECTION_METRIC_DEFINITIONS,
  FINANCIAL_ITEM_CATEGORIES_BY_KIND,
  GOAL_CATEGORY_IDS,
  GOAL_PRIORITY_IDS,
  GOAL_STATUS_IDS,
  REVIEW_KIND_IDS,
  PROJECTION_METRIC_IDS
} from "../domain/financial-planning-taxonomy.mjs";
import {
  assessGoalDataRequirementCoverage,
  assessHolisticDataRequirementCoverage,
  FINANCIAL_DATA_REQUIREMENT_POLICIES,
  FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_ID,
  FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_VERSION
} from "../domain/analysis-readiness.mjs";
import { decimalFromCents, parseMoneyToCents } from "../domain/money.mjs";
import { buildMonthlyCashflowOverview, MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS, MONTHLY_CASHFLOW_CATEGORY_SOURCE_TERMS, previousCalendarMonth } from "../domain/monthly-cashflow-planning.mjs";
import { CALC_POLICY_ID, CALC_POLICY_REVIEW_STATUS, projectMonthlyCashflow } from "../domain/cashflow.mjs";
import { buildUnapprovedCapitalProjection, CAPITAL_PROJECTION_REVIEW_STATUS } from "../domain/capital-projection.mjs";
import { compareSessionAnalysisTargets } from "../domain/session-analysis-comparison.mjs";
import { ALLOWED_SCENARIO_CHANGES, compareMonthlyCashflow } from "../domain/scenario.mjs";
import {
  FINANCIAL_TOOLKIT_PACKAGES,
  analyzeFinancialToolkit,
  canonicalToolkitInputHash,
  TOOLKIT_CALC_POLICY_ID,
  TOOLKIT_CALC_REVIEW_STATUS
} from "../domain/financial-toolkit-analysis.mjs";
import { hasIntakeFieldAlias, hasUnsupportedIntakeFrequency } from "./intake-aliases.mjs";
import { MODEL_TOOLS } from "./tool-directory.mjs";

export class CapabilityError extends Error {
  constructor(status, message, details = {}) {
    super(message);
    this.name = "CapabilityError";
    this.status = status;
    this.details = details;
  }
}

function currentHongKongDate() {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date()).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

const HOUSEHOLD_RELATIONSHIP = /(?:我|我哋|我們)(?:個|的|嘅)?(?:(?:有)?(?:一個|一位|一名|另一(?:個|位|名)|第二(?:個|位|名)|第三(?:個|位|名)|第[二三四五六七八九十\d]+(?:個|位|名))?)?(?:子女|BB|小朋友|孩子|仔仔|囡囡|兒子|女兒|伴侶|另一半|先生|太太|丈夫|妻子|老公|老婆)/u;
const MULTIPLE_HOUSEHOLD_MEMBERS = /(?:兩|二|三|四|五|六|七|八|九|十|[2-9]\d*)\s*(?:個|位|名)\s*(?:子女|BB|小朋友|孩子|仔仔|囡囡|兒子|女兒)/u;
const THIRD_PARTY_RELATIONSHIP = /(?:我(?:的|個|嘅)?(?:朋友|同事|鄰居|親戚)|朋友(?:的|個|嘅)|佢(?:的|個|嘅))/u;
const MODEL_TOOL_BY_ID = new Map(MODEL_TOOLS.map((tool) => [tool.function.name, tool.function]));
const THIRD_PARTY_FINANCE = /(?:我(?:的|個|嘅)?(?:朋友|同事|鄰居|親戚)|朋友(?:的|個|嘅)|佢(?:的|個|嘅))/u;
const THIRD_PARTY_ATTRIBUTION = /(?:我(?:的|個|嘅)?(?:朋友|同事|鄰居|親戚)|朋友|同事|鄰居|親戚|佢)(?:.{0,12})(?:話|講|表示|提到|認為)/u;
const HYPOTHETICAL_FINANCE = /(?:如果|假如|若果|假設|假想|預計|目標|新租金|搬屋|打算|考慮|可能會|方案|比較|what\s*if|would\s+be)/iu;
const HOUSEHOLD_SCOPE = /(?:家庭|全家|我哋|我們)/u;
const MONTHLY_BASIS = /(?:每月|每個月|月度|月薪|月入|月租|月供)/u;
const AS_IS_MONTHLY_EXPENSES_TOTAL_SOURCE = /(?:開支|支出|費用|花(?:費|了|咗)?|expenses?)/iu;
const AS_IS_HOUSEHOLD_INCOME_SOURCE = /(?:(?:家庭|全家|一家|我哋|我們|我和伴侶|我同伴侶).{0,24}(?:收入|月入|薪金|月薪)|(?:收入|月入|薪金|月薪).{0,8}(?:合共|合計|總額))/u;
const AGE_OBSERVATION = /(?:(?:而家|依家|現在|目前)\s*)?(?:(大約|大概|約)\s*)?([0-9]{1,2}|[零一二兩三四五六七八九十]+)\s*(個月|月|歲|年)(?:\s*(左右|大))?/u;
const AS_IS_CURRENT_STATE_FIELD_IDS = new Set([
  "as_is_monthly_income_self",
  "as_is_monthly_income_partner",
  "as_is_monthly_income_household",
  "as_is_cash_on_hand",
  "as_is_monthly_expenses_total",
  "as_is_annual_travel_budget"
]);

function withCurrentAsIsDate(fact) {
  if (!isRecord(fact) || fact.validFrom !== null || fact.temporalBasis !== "current-state" ||
      !AS_IS_CURRENT_STATE_FIELD_IDS.has(fact.fieldId)) return fact;
  return { ...fact, validFrom: currentHongKongDate() };
}

function withFinancialFactDefaults(fact) {
  if (!isRecord(fact)) return fact;
  const withLegacyCertainty = Object.hasOwn(fact, "certainty")
    ? fact
    : { ...fact, certainty: fact.value === null ? "unknown" : "confirmed" };
  return withCurrentAsIsDate(withLegacyCertainty);
}

function parseChineseInteger(value) {
  if (/^\d+$/u.test(value)) return Number(value);
  const digit = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const smallUnits = { 十: 10, 百: 100, 千: 1_000 };
  let total = 0;
  let current = 0;
  let lastUnit = 10_000;
  let previousWasDigit = false;
  for (const character of value) {
    if (Object.hasOwn(digit, character)) {
      if (previousWasDigit) return NaN;
      current = digit[character];
      previousWasDigit = character !== "零";
      continue;
    }
    const unit = smallUnits[character];
    if (!unit || unit >= lastUnit) return NaN;
    total += (current || 1) * unit;
    current = 0;
    lastUnit = unit;
    previousWasDigit = false;
  }
  return total + current;
}

function explicitHouseholdRelationshipObservation(sourceExcerpt, context) {
  if (typeof sourceExcerpt !== "string" || sourceExcerpt.length > 500 ||
      !context.currentUserText || !context.currentUserText.includes(sourceExcerpt) ||
      THIRD_PARTY_RELATIONSHIP.test(sourceExcerpt) || MULTIPLE_HOUSEHOLD_MEMBERS.test(sourceExcerpt) || !HOUSEHOLD_RELATIONSHIP.test(sourceExcerpt)) return null;
  const relationshipMatches = sourceExcerpt.match(new RegExp(HOUSEHOLD_RELATIONSHIP.source, "gu")) ?? [];
  if (relationshipMatches.length !== 1) return null;
  const ageMatches = [...sourceExcerpt.matchAll(new RegExp(AGE_OBSERVATION.source, "gu"))];
  if (ageMatches.length > 1) return null;
  let ageObservation = null;
  if (ageMatches.length === 1) {
    const match = ageMatches[0];
    const amount = parseChineseInteger(match[2]);
    const unit = ["個月", "月"].includes(match[3]) ? "months" : "years";
    if (!Number.isInteger(amount) || amount < 1 || (unit === "months" ? amount > 1200 : amount > 100)) return null;
    ageObservation = {
      amount: String(amount),
      unit,
      precision: match[1] || match[4] ? "approximate" : "stated",
      asOf: /(?:而家|依家|現在|目前)/u.test(match[0]) ? new Date().toISOString() : null
    };
  }
  const relationship = /(?:伴侶|另一半|先生|太太|丈夫|妻子|老公|老婆)/u.test(relationshipMatches[0]) ? "partner" : "child";
  return { relationship, ageObservation };
}

function explicitlyAddsAnotherHouseholdMember(sourceExcerpt) {
  return /(?:另一(?:個|位|名)|第[二三四五六七八九十\d]+(?:個|位|名)|再加(?:一個|一位|一名)?|多(?:一個|一位|一名)?|新增(?:一個|一位|一名)?)/u.test(sourceExcerpt);
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasExactKeys(value, keys) {
  return isRecord(value) && Object.keys(value).sort().join(",") === [...keys].sort().join(",");
}

function canonicalPlanningJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalPlanningJson).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalPlanningJson(value[key])).join(",") + "}";
  return JSON.stringify(value);
}

function planningPayloadHash(value) {
  return createHash("sha256").update(canonicalPlanningJson(value)).digest("hex");
}

function validPlanningText(value, max = 2000) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
}

function validPlanningDate(value) {
  if (value === null) return true;
  if (typeof value !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?$/u.test(value)) return false;
  if (value.length === 7) return true;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function validGoalPeriodInput(value) {
  return value === null || (hasExactKeys(value, ["start", "end", "precision", "certainty"]) &&
    validPlanningDate(value.start) && validPlanningDate(value.end) &&
    ["exact_date", "month", "year", "range", "unknown"].includes(value.precision) &&
    ["confirmed", "estimate", "assumption", "unknown", "declined"].includes(value.certainty));
}

function validFinancialTargetInput(value) {
  if (value === null) return true;
  if (!hasExactKeys(value, ["measure", "amountMinor", "currency", "asOfDate", "cadence", "capitalMetric"]) ||
      !["one_time_cost", "recurring_cashflow", "capital_level", "debt_balance", "other"].includes(value.measure) ||
      typeof value.amountMinor !== "string" || !/^(?:0|[1-9][0-9]*)$/u.test(value.amountMinor) ||
      typeof value.currency !== "string" || !/^[A-Z]{3}$/u.test(value.currency) || !validPlanningDate(value.asOfDate) ||
      !(value.cadence === null || ["one_time", "weekly", "monthly", "quarterly", "yearly"].includes(value.cadence)) ||
      !(value.capitalMetric === null || PROJECTION_METRIC_IDS.includes(value.capitalMetric))) return false;
  if (value.measure === "recurring_cashflow" && !["weekly", "monthly", "quarterly", "yearly"].includes(value.cadence)) return false;
  if (value.measure === "capital_level" && !value.capitalMetric) return false;
  return true;
}

function validGoalContentInput(input, { create = false } = {}) {
  const keys = create
    ? ["description", "category", "priority", "targetPeriod", "financialTarget"]
    : ["description", "category", "status", "priority", "targetPeriod", "financialTarget", "relatedPersonIds", "dependsOnGoalIds"];
  return hasExactKeys(input, keys) && validPlanningText(input.description) &&
    (input.category === null || GOAL_CATEGORY_IDS.includes(input.category)) &&
    (!Object.hasOwn(input, "status") || GOAL_STATUS_IDS.includes(input.status)) &&
    (input.priority === null || GOAL_PRIORITY_IDS.includes(input.priority)) &&
    validGoalPeriodInput(input.targetPeriod) && validFinancialTargetInput(input.financialTarget) &&
    (create || (Array.isArray(input.relatedPersonIds) && new Set(input.relatedPersonIds).size === input.relatedPersonIds.length && input.relatedPersonIds.every((item) => typeof item === "string" && item.length <= 160) &&
      Array.isArray(input.dependsOnGoalIds) && new Set(input.dependsOnGoalIds).size === input.dependsOnGoalIds.length && input.dependsOnGoalIds.every((item) => typeof item === "string" && item.length <= 160)));
}

function validFinancialItemInput(input, { revise = false } = {}) {
  const keys = ["kind", "category", "label", "currency", "liquidityClass", "investabilityClass", "encumbranceStatus", "securedByFinancialItemId", ...(revise ? ["status"] : [])];
  if (!hasExactKeys(input, keys) || !Object.hasOwn(FINANCIAL_ITEM_CATEGORIES_BY_KIND, input.kind) || !FINANCIAL_ITEM_CATEGORIES_BY_KIND[input.kind].includes(input.category) ||
      !validPlanningText(input.label, 80) || input.label.trim() !== input.label || !(input.currency === null || /^[A-Z]{3}$/u.test(input.currency)) ||
      !["immediate", "short_term", "illiquid", "restricted", "unknown", "not_applicable"].includes(input.liquidityClass) ||
      !["investable", "not_investable", "unknown", "not_applicable"].includes(input.investabilityClass) ||
      !["unencumbered", "encumbered", "unknown", "not_applicable"].includes(input.encumbranceStatus) ||
      !(input.securedByFinancialItemId === null || (typeof input.securedByFinancialItemId === "string" && input.securedByFinancialItemId.length <= 160)) ||
      (revise && !["active", "closed"].includes(input.status))) return false;
  if (["income", "expense"].includes(input.kind)) return input.liquidityClass === "not_applicable" && input.investabilityClass === "not_applicable" && input.encumbranceStatus === "not_applicable" && input.securedByFinancialItemId === null;
  return input.kind === "liability" || input.securedByFinancialItemId === null;
}

function validFinancialFactInput(input) {
  const keys = ["fieldId", "subjectId", "financialItemId", "value", "unit", "currency", "cadence", "certainty", "temporalBasis", "validFrom", "validTo", "ownerId", "payerId"];
  const inputKeys = isRecord(input) ? Object.keys(input).sort() : [];
  if (!isRecord(input) || inputKeys.some((key) => !keys.includes(key) && key !== "sourceExcerpt") ||
      keys.some((key) => !Object.hasOwn(input, key)) ||
      (Object.hasOwn(input, "sourceExcerpt") && (typeof input.sourceExcerpt !== "string" || input.sourceExcerpt.trim() !== input.sourceExcerpt || input.sourceExcerpt.length < 1 || input.sourceExcerpt.length > 500)) ||
      !validPlanningText(input.fieldId, 160) || input.fieldId.trim() !== input.fieldId ||
      !validPlanningText(input.unit, 160) || input.unit.trim() !== input.unit || !validPlanningText(input.temporalBasis, 160) || input.temporalBasis.trim() !== input.temporalBasis ||
      !(input.subjectId === null || typeof input.subjectId === "string" && input.subjectId.length <= 160) ||
      !(input.financialItemId === null || typeof input.financialItemId === "string" && input.financialItemId.length <= 160) ||
      !(input.value === null || typeof input.value === "string" && input.value.trim().length > 0 && input.value.length <= 2000 || typeof input.value === "boolean") ||
      !(input.currency === null || typeof input.currency === "string" && /^[A-Z]{3}$/u.test(input.currency)) ||
      !(input.cadence === null || ["one_time", "weekly", "monthly", "quarterly", "yearly"].includes(input.cadence)) ||
      !["confirmed", "estimate", "assumption", "unknown"].includes(input.certainty) ||
      !validPlanningDate(input.validFrom) || !validPlanningDate(input.validTo) ||
      !(input.ownerId === null || typeof input.ownerId === "string" && input.ownerId.length <= 160) ||
      !(input.payerId === null || typeof input.payerId === "string" && input.payerId.length <= 160)) return false;
  if ((input.certainty === "unknown") !== (input.value === null)) return false;
  if (input.unit === "minor_currency_unit" && (typeof input.value !== "string" || !/^-?(0|[1-9][0-9]*)$/u.test(input.value) || input.currency === null)) return false;
  if (input.validFrom !== null && input.validTo !== null && input.validFrom > input.validTo) return false;
  return true;
}

function sourceAmountToMinorUnits(sourceExcerpt) {
  const amountPattern = /([0-9][\d,]*(?:\.\d{1,2})?|[零一二兩三四五六七八九十百千]+)\s*(萬|万|千|k)?\s*(?:元|蚊)?/giu;
  const matches = [...sourceExcerpt.matchAll(amountPattern)].filter((match) => {
    const before = sourceExcerpt.slice(0, match.index ?? 0);
    const after = sourceExcerpt.slice((match.index ?? 0) + match[0].length);
    const unquantifiedApproximationBefore = /(?:差不多|差唔多)\s*(?:(?:HKD|HK\$|港幣|港元)\s*)?$/iu.test(before);
    const openEndedAfter = /^\s*(?:幾|几|多|左右|上下|以上|以下|有多|多於|多于|少於|少于|餘|余|開|十|百|千|萬|万)/u.test(after);
    return !unquantifiedApproximationBefore && !openEndedAfter && !/^(?:個月|個年|年|週|星期|日)/u.test(after);
  });
  if (matches.length !== 1) return null;
  const [, amountText, magnitude = ""] = matches[0];
  const chineseAmount = /^[零一二兩三四五六七八九十百千]+$/u.test(amountText);
  let amountCents;
  try {
    amountCents = chineseAmount ? BigInt(parseChineseInteger(amountText)) * 100n : BigInt(parseMoneyToCents(amountText));
  } catch {
    return null;
  }
  const multiplier = magnitude.toLowerCase() === "k" ? 1_000n : magnitude === "千" ? 1_000n : magnitude === "萬" || magnitude === "万" ? 10_000n : 1n;
  return (amountCents * multiplier).toString();
}

function majorCurrencyAmountFromMinorUnits(value) {
  const minorUnits = BigInt(value);
  const negative = minorUnits < 0n;
  const absolute = negative ? -minorUnits : minorUnits;
  const whole = absolute / 100n;
  const fraction = absolute % 100n;
  return (negative ? "-" : "") + whole.toString() +
    (fraction === 0n ? "" : "." + fraction.toString().padStart(2, "0"));
}

export function explicitCurrentStateCoverageFacts(text) {
  if (HYPOTHETICAL_FINANCE.test(text) ||
      /(?:不要保存|不要記錄|唔好記|只供本次|去年|上年|之前|以前|更正|改為|改做|唔係|不是|[？?])/u.test(text)) return [];
  const candidates = [];
  for (const excerpt of text.split(/[，、；;。！？!\n]|,(?!\d{3}(?:\D|$))/u).map((part) => part.trim())) {
    if (isThirdPartyFinancialSource(excerpt, text)) continue;
    let fieldId;
    let cadence = null;
    if (AS_IS_HOUSEHOLD_INCOME_SOURCE.test(excerpt) && /(?:合共|合計|總額|總收入)/u.test(excerpt) &&
        /(?:每月|每個月|月薪|月入)/u.test(excerpt)) {
      fieldId = "as_is_monthly_income_household";
      cadence = "monthly";
    } else if (/(?:手頭(?:上)?(?:的)?現金|(?:而家|現在|目前).{0,16}現金|手頭(?:上)?有\s*(?:(?:HKD|港幣|港元)\s*)?[\d,]+(?:\.\d{1,2})?\s*現金)/u.test(excerpt) &&
        !/(?:戶口|賬戶|帳戶|定期|包括|其中|每日|每月|每年|餘額)/u.test(excerpt)) {
      fieldId = "as_is_cash_on_hand";
    } else if (/(?:每年|年度)/u.test(excerpt) && /(?:預留|預算)/u.test(excerpt) && /(?:旅行|旅遊|旅費)/u.test(excerpt)) {
      fieldId = "as_is_annual_travel_budget";
      cadence = "yearly";
    }
    if (!fieldId) continue;
    const amount = sourceAmountToMinorUnits(excerpt);
    if (amount === null) continue;
    candidates.push({
      fieldId, cadence, value: majorCurrencyAmountFromMinorUnits(amount),
      currency: explicitCurrencyCode(excerpt) ?? explicitWholeMessageCurrency(text), unit: "currency_amount",
      subjectId: null, financialItemId: null, ownerId: null, payerId: null,
      temporalBasis: "current-state", validFrom: null, validTo: null, sourceExcerpt: excerpt
    });
  }
  return candidates.filter((fact) => candidates.filter((other) => other.fieldId === fact.fieldId).length === 1);
}

function explicitCurrencyCode(sourceExcerpt) {
  if (typeof sourceExcerpt !== "string") return null;
  const match = sourceExcerpt.match(/\b(HKD|USD|CAD|AUD|GBP|EUR|JPY|CNY|SGD)\b|HK\$|港幣|港元|美元|美金|人民幣|人民币|澳元|加元|英鎊|英镑|歐元|欧元|日圓|日元|新加坡元/iu);
  if (!match) return null;
  const token = match[0];
  if (/^(?:HKD|HK\$|港幣|港元)$/iu.test(token)) return "HKD";
  if (/^(?:USD|美元|美金)$/iu.test(token)) return "USD";
  if (/^(?:CNY|人民幣|人民币)$/iu.test(token)) return "CNY";
  if (/^(?:SGD|新加坡元)$/iu.test(token)) return "SGD";
  if (/^(?:AUD|澳元)$/iu.test(token)) return "AUD";
  if (/^(?:CAD|加元)$/iu.test(token)) return "CAD";
  if (/^(?:GBP|英鎊|英镑)$/iu.test(token)) return "GBP";
  if (/^(?:EUR|歐元|欧元)$/iu.test(token)) return "EUR";
  if (/^(?:JPY|日圓|日元)$/iu.test(token)) return "JPY";
  return token.toUpperCase();
}

function explicitWholeMessageCurrency(source) {
  if (typeof source !== "string" ||
      !/(?:全部|所有|全都)(?:金額|數字|資料)?(?:都)?(?:是|係|為|用)\s*(?:港元|港幣|HKD|HK\$|USD|美元|美金)/iu.test(source)) return null;
  const currencies = [...new Set([...source.matchAll(/\b(?:HKD|USD|CAD|AUD|GBP|EUR|JPY|CNY|SGD)\b|HK\$|港幣|港元|美元|美金|人民幣|人民币|澳元|加元|英鎊|英镑|歐元|欧元|日圓|日元|新加坡元/giu)]
    .map((match) => explicitCurrencyCode(match[0])).filter(Boolean))];
  return currencies.length === 1 ? currencies[0] : null;
}

function asIsCurrencyClarification(context, currencySourceExcerpt) {
  const currentUserText = typeof context?.currentUserText === "string" ? context.currentUserText : "";
  if (typeof currencySourceExcerpt !== "string" || currencySourceExcerpt.length < 1 ||
      currencySourceExcerpt.length > 120 || !currentUserText.includes(currencySourceExcerpt) ||
      !/(?:全部|所有|各項|每項|上述|以上|整批|全都|都用|都係|all|every)/iu.test(currencySourceExcerpt)) return null;
  const lastAssistantMessage = Array.isArray(context?.history)
    ? [...context.history].reverse().find((item) => item?.role === "assistant" && typeof item.content === "string")?.content ?? ""
    : "";
  const assistantAskedBroadCurrency = /(?:貨幣|幣別|幣種|港幣|港元|HK\$|\bHKD\b|currency)/iu.test(lastAssistantMessage) &&
    /(?:嗎|？|\?|what|which|whether)/iu.test(lastAssistantMessage) &&
    /(?:這些金額|所有金額|全部金額|各項金額|上述金額|以上金額|這些數字|全部資料|these amounts|all amounts)/iu.test(lastAssistantMessage);
  if (!assistantAskedBroadCurrency) return null;
  const matches = [...currencySourceExcerpt.matchAll(/\b(HKD|USD|CAD|AUD|GBP|EUR|JPY|CNY|SGD)\b|HK\$|港幣|港元|美元|美金|人民幣|人民币|澳元|加元|英鎊|英镑|歐元|欧元|日圓|日元|新加坡元/giu)];
  const currencies = [...new Set(matches.map((match) => explicitCurrencyCode(match[0])).filter(Boolean))];
  return currencies.length === 1 ? currencies[0] : null;
}

const AS_IS_CURRENCY_FIELD_MENTIONS = Object.freeze({
  as_is_monthly_income_self: /(?:本人每月收入|本人收入|我每月收入|我月薪|我的月薪|我的收入)/u,
  as_is_monthly_income_partner: /(?:伴侶每月收入|太太每月收入|老婆每月收入|妻子每月收入|丈夫每月收入|老公每月收入|伴侶收入|太太收入|老婆收入|妻子收入|丈夫收入|老公收入)/u,
  as_is_monthly_income_household: /家庭每月收入|全家每月收入/u,
  as_is_cash_on_hand: /(?:現有手頭現金|手頭上現金|手頭現金|現金)/u,
  as_is_monthly_expenses_total: /(?:每月開支總額|每月支出總額|每月總開支|每月總支出|開支總額|支出總額)/u,
  as_is_annual_travel_budget: /(?:家庭年度旅遊預算|年度旅遊預算|每年旅遊預算|每年旅行預算|旅遊預算|旅費預算)/u
});

function asIsSpecificCurrencyClarificationDetails(context, currencySourceExcerpt = null) {
  const currentUserText = typeof context?.currentUserText === "string" ? context.currentUserText : "";
  const sourceExcerpt = typeof currencySourceExcerpt === "string"
    ? currencySourceExcerpt
    : currentUserText.length <= 120 ? currentUserText : null;
  if (typeof sourceExcerpt !== "string" || sourceExcerpt.length < 1 ||
      sourceExcerpt.length > 120 || !currentUserText.includes(sourceExcerpt)) return null;
  const lastAssistantMessage = Array.isArray(context?.history)
    ? [...context.history].reverse().find((item) => item?.role === "assistant" && typeof item.content === "string")?.content ?? ""
    : "";
  const question = lastAssistantMessage.match(/[^。！？?]*幣別未提供[^。！？?]*[？?]/u)?.[0] ?? "";
  if (!question) return null;
  const questionTargets = Object.entries(AS_IS_CURRENCY_FIELD_MENTIONS)
    .filter(([, pattern]) => pattern.test(question))
    .map(([targetFieldId]) => targetFieldId);
  if (questionTargets.length !== 1) return null;
  const targetFieldId = questionTargets[0];

  const currencyPattern = /\b(HKD|USD|CAD|AUD|GBP|EUR|JPY|CNY|SGD)\b|HK\$|港幣|港元|美元|美金|人民幣|人民币|澳元|加元|英鎊|英镑|歐元|欧元|日圓|日元|新加坡元/giu;
  const answerMentions = Object.entries(AS_IS_CURRENCY_FIELD_MENTIONS)
    .filter(([, pattern]) => pattern.test(sourceExcerpt))
    .map(([mentionedFieldId]) => mentionedFieldId);
  const targetPattern = AS_IS_CURRENCY_FIELD_MENTIONS[targetFieldId];
  const targetClauses = sourceExcerpt.split(/[。！？?；，\n]|,(?!\d{3}(?:\D|$))/u).filter((clause) => targetPattern?.test(clause));
  if (targetClauses.length) {
    const currencies = [...new Set(targetClauses.flatMap((clause) =>
      [...clause.matchAll(currencyPattern)].map((match) => explicitCurrencyCode(match[0])).filter(Boolean)))];
    return currencies.length === 1 ? { fieldId: targetFieldId, currency: currencies[0] } : null;
  }
  if (answerMentions.length) return null;
  const currencies = [...new Set([...sourceExcerpt.matchAll(currencyPattern)]
    .map((match) => explicitCurrencyCode(match[0])).filter(Boolean))];
  return currencies.length === 1 ? { fieldId: targetFieldId, currency: currencies[0] } : null;
}

function asIsSpecificCurrencyClarification(context, currencySourceExcerpt, fieldId) {
  const clarification = asIsSpecificCurrencyClarificationDetails(context, currencySourceExcerpt);
  return clarification?.fieldId === fieldId ? clarification.currency : null;
}

function withSourceBackedAsIsCurrency(fact, context, currencyClarificationExcerpt = null) {
  if (!isRecord(fact) || FINANCIAL_FIELD_DEFINITION_BY_ID[fact.fieldId] ||
      !AS_IS_CURRENT_STATE_FIELD_IDS.has(fact.fieldId) || fact.unit !== "currency_amount" ||
      fact.value === null || typeof fact.sourceExcerpt !== "string") return fact;
  const sourceCurrency = explicitCurrencyCode(fact.sourceExcerpt) ??
    explicitWholeMessageCurrency(conversationUserSources(context).find((source) => source.includes(fact.sourceExcerpt)));
  if (sourceCurrency !== null) return { ...fact, currency: sourceCurrency };

  const explicitlyClarifiedCurrency = asIsCurrencyClarification(context, currencyClarificationExcerpt);
  if (explicitlyClarifiedCurrency !== null) return { ...fact, currency: explicitlyClarifiedCurrency };
  const specificallyClarifiedCurrency = asIsSpecificCurrencyClarification(context, currencyClarificationExcerpt, fact.fieldId);
  if (specificallyClarifiedCurrency !== null) return { ...fact, currency: specificallyClarifiedCurrency };

  const currentUserText = typeof context?.currentUserText === "string" ? context.currentUserText.trim() : "";
  const lastAssistantMessage = Array.isArray(context?.history)
    ? [...context.history].reverse().find((item) => item?.role === "assistant" && typeof item.content === "string")?.content ?? ""
    : "";
  const assistantAskedCurrency = /(?:貨幣|幣別|幣種|港幣|港元|HK\$|\bHKD\b|\bcurrency\b)/iu.test(lastAssistantMessage) &&
    /(?:嗎|？|\?|what|which|whether)/iu.test(lastAssistantMessage);
  const currencyAnswer = /^(?:(?:是|係|對|啱|沒錯|正確|yes|yeah|yep)\s*)?(?:HKD|HK\$|USD|CAD|AUD|GBP|EUR|JPY|CNY|SGD|港幣|港元|美元|美金|人民幣|人民币|澳元|加元|英鎊|英镑|歐元|欧元|日圓|日元|新加坡元)\s*[。.!！?？]?$/iu;
  const affirmativeAnswer = /^(?:是|係|對|啱|沒錯|正確|yes|yeah|yep|ok)[。.!！]?$/iu;
  const clarifiedCurrency = assistantAskedCurrency && currencyAnswer.test(currentUserText)
    ? explicitCurrencyCode(currentUserText)
    : assistantAskedCurrency && affirmativeAnswer.test(currentUserText)
      ? explicitCurrencyCode(lastAssistantMessage)
      : null;
  return clarifiedCurrency === null ? { ...fact, currency: null } : { ...fact, currency: clarifiedCurrency };
}

function financialFactSourceMatches(fact, context) {
  if (typeof context.currentUserText !== "string" || context.currentUserText.length === 0) return true;
  if (typeof fact.sourceExcerpt !== "string") return false;
  const source = conversationUserSources(context).find((item) => item.includes(fact.sourceExcerpt));
  if (!source || isThirdPartyFinancialSource(fact.sourceExcerpt, source) ||
      /(?:不想提供|拒絕提供|不要記錄|不要保存|唔想講|唔好記錄|唔要記低)/u.test(fact.sourceExcerpt)) return false;
  const fieldSourcePatterns = {
    as_is_monthly_income_self: /(?:本人|我|my\s+(?:monthly\s+)?(?:salary|income))/iu,
    as_is_monthly_income_partner: /(?:太太|老婆|妻子|丈夫|老公|伴侶|partner|spouse)/iu,
    as_is_cash_on_hand: /(?:現金|存款|cash)/iu,
    as_is_monthly_income_household: AS_IS_HOUSEHOLD_INCOME_SOURCE,
    as_is_monthly_expenses_total: AS_IS_MONTHLY_EXPENSES_TOTAL_SOURCE,
    as_is_annual_travel_budget: /(?:旅遊|旅行|旅費|travel|holiday)/iu
  };
  const fieldPattern = fieldSourcePatterns[fact.fieldId];
  if (fieldPattern && !fieldPattern.test(fact.sourceExcerpt)) return false;
  if (["as_is_monthly_income_self", "as_is_monthly_income_partner", "as_is_monthly_income_household"].includes(fact.fieldId) &&
      /(?:開支|支出|花費|expenses?|spending)/iu.test(fact.sourceExcerpt)) return false;
  if (["as_is_monthly_income_self", "as_is_monthly_income_partner", "as_is_monthly_income_household"].includes(fact.fieldId)) {
    const before = source.slice(0, source.indexOf(fact.sourceExcerpt));
    const expenseHeadings = [...before.matchAll(/(?:每月|每個月|月度)?(?:家庭)?(?:開支|支出|花費)/gu)];
    const lastExpense = expenseHeadings.at(-1)?.index ?? -1;
    const incomeHeadings = [...before.matchAll(/(?:收入|月薪|月入|薪金|薪水|工資)/gu)];
    const lastIncome = incomeHeadings.at(-1)?.index ?? -1;
    if (lastExpense > lastIncome && !/(?:收入|月薪|月入|薪金|薪水|工資)/u.test(fact.sourceExcerpt)) return false;
  }
  if (fact.unit === "minor_currency_unit" && fact.value !== null &&
      sourceAmountToMinorUnits(fact.sourceExcerpt) !== fact.value) return false;
  if (fact.unit === "currency_amount" && fact.value !== null) {
    const sourceAmount = sourceAmountToMinorUnits(fact.sourceExcerpt);
    try {
      if (sourceAmount === null || BigInt(parseMoneyToCents(fact.value)) !== BigInt(sourceAmount)) return false;
    } catch {
      return false;
    }
  }
  const statedCurrency = explicitCurrencyCode(fact.sourceExcerpt);
  if (statedCurrency && fact.currency !== statedCurrency) return false;
  const statedMonthly = /(?:每月|每個月|月薪|月入|月租|月供|monthly)/iu.test(fact.sourceExcerpt);
  const statedYearly = /(?:每年|每年度|年度|一年|annual(?:ly)?|yearly)/iu.test(fact.sourceExcerpt);
  if (statedMonthly && fact.cadence !== "monthly") return false;
  if (statedYearly && fact.cadence !== "yearly") return false;
  return true;
}

function withFinancialFactSourceExcerpt(fact, context) {
  if (!isRecord(fact) ||
      typeof context.currentUserText !== "string" || context.currentUserText.length === 0) return fact;
  const expectedAmount = fact.unit === "minor_currency_unit"
    ? fact.value
    : fact.unit === "currency_amount" && fact.value !== null
      ? (() => { try { return parseMoneyToCents(fact.value); } catch { return null; } })()
      : null;
  const fieldSourcePatterns = {
    as_is_monthly_income_self: /(?:本人|我|my\s+(?:monthly\s+)?(?:salary|income))/iu,
    as_is_monthly_income_partner: /(?:太太|老婆|妻子|丈夫|老公|伴侶|partner|spouse)/iu,
    as_is_cash_on_hand: /(?:現金|存款|cash)/iu,
    as_is_monthly_income_household: AS_IS_HOUSEHOLD_INCOME_SOURCE,
    as_is_monthly_expenses_total: AS_IS_MONTHLY_EXPENSES_TOTAL_SOURCE,
    as_is_annual_travel_budget: /(?:旅遊|旅行|旅費|travel|holiday)/iu
  };
  const fieldPattern = fieldSourcePatterns[fact.fieldId];
  if (!fieldPattern) return fact;
  const providedExcerpt = typeof fact.sourceExcerpt === "string" ? fact.sourceExcerpt : null;
  const allSources = conversationUserSources(context);
  const excerptSources = providedExcerpt === null ? [] : allSources.filter((source) => source.includes(providedExcerpt));
  if (providedExcerpt !== null && excerptSources.length === 0) return fact;
  // A supplied source and value are evidence to validate, not a hint to
  // replace the amount with another clause belonging to the same person.
  if (providedExcerpt !== null && fieldPattern.test(providedExcerpt)) {
    const sourceAmount = sourceAmountToMinorUnits(providedExcerpt);
    if (sourceAmount === null) return fact;
    return {
      ...fact,
      value: fact.unit === "minor_currency_unit" ? sourceAmount :
        fact.unit === "currency_amount" ? majorCurrencyAmountFromMinorUnits(sourceAmount) : fact.value
    };
  }

  const sourceClauses = (sources) => sources.flatMap((source) =>
    source.split(/[，；;。！？!?\n]|,(?!\d{3}(?:\D|$))/u)
      .map((clause) => clause.trim())
      .filter((clause) => clause.length > 0 && fieldPattern.test(clause))
      .map((clause) => ({ clause, sourceAmount: sourceAmountToMinorUnits(clause) }))
      .filter(({ sourceAmount }) => sourceAmount !== null)
  );
  if (providedExcerpt !== null) {
    const sourceAmount = sourceAmountToMinorUnits(providedExcerpt);
    const matching = sourceClauses(excerptSources).filter((candidate) => candidate.sourceAmount === sourceAmount);
    if (sourceAmount === null || matching.length !== 1) return fact;
    return {
      ...fact,
      value: fact.unit === "minor_currency_unit" ? sourceAmount :
        fact.unit === "currency_amount" ? majorCurrencyAmountFromMinorUnits(sourceAmount) : fact.value,
      sourceExcerpt: matching[0].clause
    };
  }
  const normalizeToSource = ({ clause, sourceAmount }) => ({
    ...fact,
    value: fact.unit === "minor_currency_unit"
      ? sourceAmount
      : fact.unit === "currency_amount"
        ? majorCurrencyAmountFromMinorUnits(sourceAmount)
        : fact.value,
    sourceExcerpt: clause
  });

  const currentTextHasField = fieldPattern.test(context.currentUserText);
  const currentCandidates = sourceClauses([context.currentUserText]);
  if (currentCandidates.length === 1) return normalizeToSource(currentCandidates[0]);
  if (currentTextHasField) return fact;

  const excerptAlreadyVerifiesFact = providedExcerpt !== null &&
    fieldPattern.test(providedExcerpt) && expectedAmount !== null && typeof expectedAmount === "string" &&
    sourceAmountToMinorUnits(providedExcerpt) === expectedAmount;
  if (excerptAlreadyVerifiesFact) return fact;

  const candidateSources = excerptSources.length > 0 ? excerptSources : allSources;
  const candidates = sourceClauses(candidateSources);
  const unique = [...new Map(candidates.map(({ clause, sourceAmount }) => [clause, sourceAmount])).entries()];
  if (unique.length !== 1) return fact;
  const [clause, sourceAmount] = unique[0];
  return normalizeToSource({ clause, sourceAmount });
}

function canonicalConversationFactField(fact) {
  if (["as_is_monthly_household_income", "as_is_monthly_income_household_combined"].includes(fact.fieldId)) {
    return { ...fact, fieldId: "as_is_monthly_income_household" };
  }
  return fact;
}

function canonicalAsIsCurrencyClarificationFact(snapshot, context, clarification) {
  if (!clarification || !AS_IS_CURRENT_STATE_FIELD_IDS.has(clarification.fieldId)) return null;
  const matchingFacts = snapshot.planning.financialFacts.filter((fact) => fact.status === "saved" && fact.fieldId === clarification.fieldId);
  if (matchingFacts.length !== 1 || matchingFacts[0].currency !== null || matchingFacts[0].value === null ||
      matchingFacts[0].unit !== "currency_amount") return null;
  const savedFact = matchingFacts[0];
  const fieldMention = AS_IS_CURRENCY_FIELD_MENTIONS[clarification.fieldId];
  const targetClauses = (context.currentUserText ?? "").split(/[。！？?；，\n]|,(?!\d{3}(?:\D|$))/u).filter((clause) => fieldMention?.test(clause));
  if (targetClauses.length) {
    const currentAmounts = [...new Set(targetClauses.map(sourceAmountToMinorUnits).filter(Boolean))];
    if (currentAmounts.length > 1) return null;
    if (currentAmounts.length === 1) {
      let savedAmount;
      try { savedAmount = parseMoneyToCents(savedFact.value); } catch { return null; }
      if (BigInt(currentAmounts[0]) !== BigInt(savedAmount)) return null;
    }
  }
  const candidate = withFinancialFactDefaults(withFinancialFactSourceExcerpt({
    fieldId: savedFact.fieldId,
    subjectId: savedFact.subjectId,
    financialItemId: savedFact.financialItemId,
    value: savedFact.value,
    unit: savedFact.unit,
    currency: clarification.currency,
    cadence: savedFact.cadence,
    certainty: savedFact.certainty,
    temporalBasis: savedFact.temporalBasis,
    validFrom: savedFact.validFrom,
    validTo: savedFact.validTo,
    ownerId: savedFact.ownerId,
    payerId: savedFact.payerId
  }, context));
  const sourced = withSourceBackedAsIsCurrency(candidate, context, context.currentUserText);
  return sourced.currency === clarification.currency && financialFactSourceMatches(sourced, context) ? sourced : null;
}

function financialFactStorageInput(fact) {
  const { sourceExcerpt: _sourceExcerpt, ...storedInput } = fact;
  return storedInput;
}

function preserveExpenseTotalPurpose(input, snapshot) {
  if (input.fieldId !== "as_is_monthly_expenses_total") return input;
  const previous = snapshot.planning.financialFacts.find((fact) => fact.status === "saved" &&
    fact.fieldId === input.fieldId && (fact.subjectId ?? null) === input.subjectId &&
    fact.financialItemId === input.financialItemId);
  return previous?.purpose ? { ...input, purpose: previous.purpose } : input;
}

function existingConversationFact(snapshot, fact, context, currencyClarificationExcerpt) {
  const compactLean=context.planStartRevision!==undefined && fact.fieldId==="as_is_low_season_monthly_income_self";
  if (!context.currentUserText || !fact.sourceExcerpt || (!compactLean && !AS_IS_CURRENT_STATE_FIELD_IDS.has(fact.fieldId))) return null;
  const previous = snapshot.planning.financialFacts.find((item) => item.status === "saved" &&
    item.fieldId === fact.fieldId && item.subjectId === fact.subjectId && item.financialItemId === fact.financialItemId);
  if (!previous) return null;
  const sameValue = String(previous.value).replaceAll(",", "") === String(fact.value).replaceAll(",", "") &&
    previous.unit === fact.unit;
  const currentSource = context.currentUserText.includes(fact.sourceExcerpt);
  if (!currentSource) {
    const currencyUpdate = sameValue && fact.currency && fact.currency !== previous.currency &&
      (asIsSpecificCurrencyClarificationDetails(context, currencyClarificationExcerpt)?.fieldId === fact.fieldId ||
        (previous.currency === null && !explicitCurrencyCode(fact.sourceExcerpt)));
    return currencyUpdate ? null : previous;
  }
  return sameValue && ["currency", "cadence", "temporalBasis", "validFrom", "validTo", "ownerId", "payerId"]
    .every((key) => previous[key] === fact[key]) ? previous : null;
}

function financialItemCurrentRevision(snapshot, financialItemId) {
  const item = snapshot.planning.financialItems.find((entry) => entry.financialItemId === financialItemId);
  return item ? snapshot.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === item.currentRevisionId) ?? null : null;
}

function describeFinancialFactField(fact, financialItemRevision = null) {
  const definition = Object.hasOwn(FINANCIAL_FIELD_DEFINITION_BY_ID, fact.fieldId) ? FINANCIAL_FIELD_DEFINITION_BY_ID[fact.fieldId] : null;
  const dictionary = definition ? FINANCIAL_FIELD_DICTIONARIES.find((item) => item.fields.some((field) => field.fieldId === fact.fieldId)) : null;
  const dictionaryStatus = classifyFinancialFactField(fact, {
    financialItemKind: financialItemRevision?.kind ?? null,
    financialItemStatus: financialItemRevision?.status ?? null
  });
  return {
    dictionaryId: dictionary?.dictionaryId ?? null,
    dictionaryVersion: dictionary?.version ?? null,
    dictionaryStatus,
    definition: definition ? { label: definition.label, meaning: definition.meaning, valueKind: definition.valueKind, dataScope: definition.dataScope,
      unit: definition.unit, currency: definition.currency, cadence: definition.cadence, temporalBasis: definition.temporalBasis,
      temporalRole: definition.temporalRole, allowedFinancialItemKinds: definition.allowedFinancialItemKinds ?? null } : null,
    calculationStatus: "not_mapped"
  };
}

function presentFinancialFact(fact, asOfDate = currentHongKongDate(), financialItemRevision = null) {
  const { certainty: _legacyCertainty, ...providedFact } = fact;
  return {
    ...providedFact,
    fieldInterpretation: describeFinancialFactField(fact, financialItemRevision),
    declaredValidityPeriod: { asOfDate, status: assessDeclaredValidityPeriod(fact, asOfDate) },
    freshnessStatus: "not_assessed"
  };
}

function presentBalanceObservation(observation) {
  const { certainty: _legacyCertainty, precision: _legacyPrecision, ...providedObservation } = observation;
  return providedObservation;
}

function presentFinancialEvidence(value) {
  if (Array.isArray(value)) return value.map(presentFinancialEvidence);
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => key !== "certainty" && key !== "containsEstimates")
    .map(([key, entry]) => [key, presentFinancialEvidence(entry)]));
}

function financialItemRevisionIndexes(snapshot) {
  const financialItemRevisionById = new Map(snapshot.planning.financialItemRevisions.map((revision) => [revision.financialItemRevisionId, revision]));
  const currentRevisionByItemId = new Map(snapshot.planning.financialItems.map((item) => [
    item.financialItemId,
    financialItemRevisionById.get(item.currentRevisionId) ?? null
  ]));
  return { financialItemRevisionById, currentRevisionByItemId };
}

function latestEligibleBalanceObservationByItem(snapshot) {
  const observationById = new Map(snapshot.planning.balanceObservations.map((observation) => [observation.observationId, observation]));
  return new Map(snapshotFinancialRecords(snapshot.planning).balanceObservationIds.map((id) => {
    const observation = observationById.get(id);
    return [observation.financialItemId, observation];
  }));
}

function buildFinancialRequirementEvidence(snapshot, asOfDate) {
  const itemIndexes = financialItemRevisionIndexes(snapshot);
  const { financialItemRevisionById, currentRevisionByItemId } = itemIndexes;
  const evidence = snapshot.planning.financialFacts.filter((fact) => fact.status === "saved").flatMap((fact) => {
    const linkedItemRevision = fact.financialItemId ? currentRevisionByItemId.get(fact.financialItemId) : null;
    const dictionaryStatus = classifyFinancialFactField(fact, {
      financialItemKind: linkedItemRevision?.kind ?? null,
      financialItemStatus: linkedItemRevision?.status ?? null
    });
    if (dictionaryStatus === "scenario_input_only" || dictionaryStatus === "definition_mismatch") return [];
    return [{
      evidenceId: fact.factId,
      dataKind: "financial_fact",
      fieldId: fact.fieldId,
      scopeKind: (fact.subjectId ?? null) === null && (fact.financialItemId ?? null) === null ? "plan" : "scoped",
      valuePresent: fact.value !== null,
      validityStatus: assessDeclaredValidityPeriod(fact, asOfDate)
    }];
  });
  for (const item of snapshot.planning.financialItems) {
    const revision = currentRevisionByItemId.get(item.financialItemId);
    if (revision?.status !== "active") continue;
    evidence.push({ evidenceId: item.financialItemId, dataKind: "financial_item", kind: revision.kind, category: revision.category });
  }
  for (const [financialItemId, observation] of latestEligibleBalanceObservationByItem(snapshot)) {
    const currentRevision = currentRevisionByItemId.get(financialItemId);
    evidence.push({
      evidenceId: observation.observationId,
      dataKind: "balance_observation",
      kind: currentRevision.kind,
      category: currentRevision.category,
      valuePresent: true,
      asOfDate: observation.asOfDate,
      freshnessStatus: "not_assessed"
    });
  }
  return evidence;
}

function buildFinancialItemRecordInventory(snapshot, asOfDate) {
  const itemIndexes = financialItemRevisionIndexes(snapshot);
  const { currentRevisionByItemId } = itemIndexes;
  const activeItems = snapshot.planning.financialItems.flatMap((item) => {
    const revision = currentRevisionByItemId.get(item.financialItemId);
    return revision?.status === "active" ? [{ financialItemId: item.financialItemId, revision }] : [];
  });
  const balanceObservationByItemId = latestEligibleBalanceObservationByItem(snapshot);
  const currentFlowFactsByItemId = new Map();
  for (const fact of snapshot.planning.financialFacts.filter((item) => item.status === "saved")) {
    if (!fact.financialItemId) continue;
    const revision = currentRevisionByItemId.get(fact.financialItemId);
    const dictionaryStatus = classifyFinancialFactField(fact, {
      financialItemKind: revision?.kind ?? null,
      financialItemStatus: revision?.status ?? null
    });
    if (dictionaryStatus !== "financial_item_field") continue;
    const facts = currentFlowFactsByItemId.get(fact.financialItemId) ?? [];
    facts.push({ factId: fact.factId, validityStatus: assessDeclaredValidityPeriod(fact, asOfDate) });
    currentFlowFactsByItemId.set(fact.financialItemId, facts);
  }
  return FINANCIAL_ITEM_KIND_DEFINITIONS.map((kind) => ({
    kindId: kind.id,
    kindLabel: kind.label,
    recordKind: kind.amountRecord,
    inventoryMeaning: "active_item_record_presence_only",
    calculationStatus: "not_mapped",
    freshnessStatus: "not_assessed",
    categories: kind.categories.map((category) => {
      const items = activeItems.filter((item) => item.revision.kind === kind.id && item.revision.category === category.id);
      return {
        categoryId: category.id,
        label: category.label,
        itemCount: items.length,
        itemsWithLinkedRecordCount: items.filter((item) => kind.amountRecord === "balance_observation"
          ? balanceObservationByItemId.has(item.financialItemId)
          : currentFlowFactsByItemId.has(item.financialItemId)).length,
        itemsWithoutLinkedRecordCount: items.filter((item) => kind.amountRecord === "balance_observation"
          ? !balanceObservationByItemId.has(item.financialItemId)
          : !currentFlowFactsByItemId.has(item.financialItemId)).length,
        declaredValidityCounts: kind.amountRecord === "financial_fact_current_flow"
          ? items.reduce((counts, item) => {
            for (const fact of currentFlowFactsByItemId.get(item.financialItemId) ?? []) counts[fact.validityStatus] += 1;
            return counts;
          }, { within_declared_period: 0, expired: 0, not_yet_valid: 0, no_declared_period: 0 })
          : null
      };
    })
  }));
}

function financialFactFieldPolicyError(input) {
  const status = classifyFinancialFactField(input);
  return ["scenario_input_only", "definition_mismatch"].includes(status) ? status : null;
}

function validBalanceObservationInput(input) {
  return hasExactKeys(input, ["financialItemId", "amountMinor", "currency", "asOfDate", "precision", "certainty", "ownerId", "payerId", "observationKind", "supersedesObservationId"]) &&
    typeof input.financialItemId === "string" && input.financialItemId.length <= 160 && typeof input.amountMinor === "string" && /^(0|[1-9][0-9]*)$/u.test(input.amountMinor) &&
    typeof input.currency === "string" && /^[A-Z]{3}$/u.test(input.currency) && validPlanningDate(input.asOfDate) && input.asOfDate?.length === 10 &&
    ["exact", "rounded", "approximate"].includes(input.precision) && ["confirmed", "estimate", "assumption"].includes(input.certainty) &&
    (input.ownerId === null || input.ownerId === "person-self" || (typeof input.ownerId === "string" && input.ownerId.length <= 160)) &&
    (input.payerId === null || input.payerId === "person-self" || (typeof input.payerId === "string" && input.payerId.length <= 160)) &&
    ["reported", "unchanged", "correction"].includes(input.observationKind) &&
    (input.supersedesObservationId === null || (typeof input.supersedesObservationId === "string" && input.supersedesObservationId.length <= 160)) &&
    ((input.observationKind === "reported") === (input.supersedesObservationId === null));
}

function validBalanceObservationBatchInput(input) {
  return hasExactKeys(input, ["financialItemId", "amountMinor", "currency", "asOfDate", "precision", "certainty", "ownerId", "payerId"]) &&
    validBalanceObservationInput({ ...input, observationKind: "reported", supersedesObservationId: null });
}

function isThirdPartyFinancialSource(sourceExcerpt, sourceText) {
  if (typeof sourceExcerpt !== "string" || THIRD_PARTY_FINANCE.test(sourceExcerpt)) return true;
  if (typeof sourceText !== "string") return false;
  const excerptStart = sourceText.indexOf(sourceExcerpt);
  if (excerptStart < 0) return false;
  const prefix = sourceText.slice(0, excerptStart);
  const lastClauseBoundary = Math.max(...["，", ",", "；", ";", "。", "！", "？", "!", "?", "\n"].map((boundary) => prefix.lastIndexOf(boundary)));
  const currentClausePrefix = prefix.slice(lastClauseBoundary + 1);
  const attributionContext = prefix.slice(Math.max(0, prefix.length - 50));
  return THIRD_PARTY_FINANCE.test(currentClausePrefix) || THIRD_PARTY_ATTRIBUTION.test(attributionContext);
}

function isExactActualObservationSource(input, context) {
  if (!isRecord(input) || typeof input.sourceExcerpt !== "string" ||
      input.sourceExcerpt.length < 1 || input.sourceExcerpt.length > 500 ||
      typeof context.currentUserText !== "string" || !context.currentUserText.includes(input.sourceExcerpt) ||
      isThirdPartyFinancialSource(input.sourceExcerpt, context.currentUserText)) return false;
  const amounts = [...input.sourceExcerpt.matchAll(/(?:HKD|HK\$|港幣|港元)\s*([\d,]+(?:\.\d{1,2})?)/giu)];
  if (amounts.length !== 1) return false;
  try {
    if (parseMoneyToCents(amounts[0][1]) !== parseMoneyToCents(input.amount)) return false;
  } catch {
    return false;
  }
  const dates = [...input.sourceExcerpt.matchAll(/(\d{4})(?:-|\/|年)(\d{1,2})(?:-|\/|月)(\d{1,2})(?:日|號)?/gu)];
  if (dates.length !== 1) return false;
  const [, year, month, day] = dates[0];
  const normalizedDate = year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0");
  if (normalizedDate !== input.asOfDate || Number.isNaN(Date.parse(normalizedDate + "T00:00:00Z")) ||
      new Date(normalizedDate + "T00:00:00Z").toISOString().slice(0, 10) !== normalizedDate) return false;
  if (input.scopeId === "cash_on_hand") {
    return input.accountLabel == null && /(?:手頭現金|身上現金|現金餘額|現金結餘|cash\s+on\s+hand)/iu.test(input.sourceExcerpt);
  }
  const label = input.accountLabel;
  return input.scopeId === "single_cash_account" && typeof label === "string" && label.length > 0 &&
    label.trim() === label && input.sourceExcerpt.includes(label) && !/\d{5,}/u.test(label) &&
    !/(?:戶口號碼|帳戶號碼|賬戶號碼|卡號|信用卡號)/u.test(label);
}

function validateEffectiveMonth(value, fieldId = "effective_month") {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/u.test(value)) {
    throw new CapabilityError("invalid", "適用月份請使用年月選擇器，或留空標示未指明。", {
      fieldErrors: { [fieldId]: "請選擇有效月份，或留空。" }
    });
  }
  return value;
}

function sourceClauseAround(sourceExcerpt, sourceText) {
  if (typeof sourceExcerpt !== "string" || typeof sourceText !== "string") return sourceExcerpt ?? "";
  const start = sourceText.indexOf(sourceExcerpt);
  if (start < 0) return sourceExcerpt;
  const end = start + sourceExcerpt.length;
  const boundaries = /[，,；;。！？!?\n]/gu;
  let clauseStart = 0;
  let clauseEnd = sourceText.length;
  for (const match of sourceText.matchAll(boundaries)) {
    const position = match.index ?? 0;
    if (position < start) clauseStart = position + match[0].length;
    else if (position >= end) {
      clauseEnd = position;
      break;
    }
  }
  return sourceText.slice(clauseStart, clauseEnd).trim();
}

function singleAmountFieldExcerpt(fieldId, sourceExcerpt, amountCents) {
  const clauses = sourceExcerpt.split(/[，；;。！？!？\n]+|,(?=\s|[^\d])/u).map((clause) => clause.trim()).filter(Boolean);
  const matching = clauses.filter((clause) => {
    if (!hasIntakeFieldAlias(fieldId, clause)) return false;
    const amounts = [...clause.matchAll(/(?:HKD|HK\$|港幣|港元)\s*([\d,]+(?:\.\d{1,2})?)/giu)];
    if (amounts.length !== 1) return false;
    try { return parseMoneyToCents(amounts[0][1]) === amountCents; }
    catch { return false; }
  });
  return matching.length === 1 ? matching[0] : sourceExcerpt;
}

function isClearConversationFact(fieldId, sourceExcerpt, sourceText = sourceExcerpt) {
  const sourceClause = sourceClauseAround(sourceExcerpt, sourceText);
  if (isThirdPartyFinancialSource(sourceExcerpt, sourceText)) return false;
  if (fieldId === "target_rent") {
    return MONTHLY_BASIS.test(sourceExcerpt) &&
      !/(?:如果|假如|若果|假設|假想|方案|比較|what\s*if|would\s+be)/iu.test(sourceClause);
  }
  if (HYPOTHETICAL_FINANCE.test(sourceClause) || !HOUSEHOLD_SCOPE.test(sourceText) || !MONTHLY_BASIS.test(sourceText)) return false;
  if (fieldId === "monthly_income") {
    return /(?:家庭|全家|我哋|我們).{0,12}(?:實收收入|收入)|(?:實收收入|收入).{0,12}(?:家庭|全家|我哋|我們)/u.test(sourceClause) &&
      /(?:實收|稅後|扣稅後)/u.test(sourceClause);
  }
  if (fieldId === "current_rent") {
    return /(?:目前|現時|依家|而家)/u.test(sourceClause) && /(?:租金|月租)/u.test(sourceExcerpt);
  }
  return ["monthly_commitments", "care_education"].includes(fieldId);
}

function conversationUserSources(context) {
  return [
    ...(typeof context.currentUserText === "string" ? [context.currentUserText] : []),
    ...(Array.isArray(context.history) ? context.history.filter((item) => item?.role === "user" && typeof item.content === "string").map((item) => item.content) : [])
  ];
}

function conversationAssistantMessages(context) {
  return Array.isArray(context.history)
    ? context.history.filter((item) => item?.role === "assistant" && typeof item.content === "string").map((item) => item.content)
    : [];
}

function monthlyBudgetCurrencyClarification(context, currencySourceExcerpt) {
  const currentUserText = typeof context.currentUserText === "string" ? context.currentUserText : "";
  if (typeof currencySourceExcerpt !== "string" || currencySourceExcerpt.length < 1 || currencySourceExcerpt.length > 120 ||
      !currentUserText.includes(currencySourceExcerpt)) return null;

  const lastAssistantMessage = conversationAssistantMessages(context).at(-1) ?? "";
  const assistantAskedCurrency = /(?:貨幣|幣別|幣種|港幣|港元|HK\$|\bHKD\b|\bcurrency\b)/iu.test(lastAssistantMessage) &&
    /(?:嗎|？|\?|what|which|whether)/iu.test(lastAssistantMessage);
  if (!assistantAskedCurrency) return null;

  const currencyMatches = [...currencySourceExcerpt.matchAll(/\b(HKD|USD|CAD|AUD|GBP|EUR|JPY|CNY)\b|HK\$|港幣|港元/giu)];
  const currencies = [...new Set(currencyMatches.map((match) => /^(?:HKD|HK\$|港幣|港元)$/iu.test(match[0]) ? "HKD" : match[1].toUpperCase()))];
  const affirmativeOnly = /^(?:(?:是|係|對|啱|沒錯|正確|yes|yeah|yep|ok)[，,、\s]*)*[。.!！?？]*$/iu.test(currencySourceExcerpt.trim());
  const currencyFromQuestion = explicitCurrencyCode(lastAssistantMessage);
  const clarifiedCurrency = currencies.length === 1
    ? currencies[0]
    : currencies.length === 0 && affirmativeOnly
      ? currencyFromQuestion
      : null;
  if (!clarifiedCurrency || currencies.length > 1) return null;

  const currentMessageBindsMonthlyBudgets = /(?:全部|所有|每項|每筆|上述|以上|列出|這些|都)/u.test(currentUserText) &&
    /(?:每月|每個月|月度)/u.test(currentUserText) && /(?:預算|budget)/iu.test(currentUserText);
  const assistantAskedAboutMonthlyBudgets = /(?:每月|每個月|月度)/u.test(lastAssistantMessage) &&
    /(?:預算|budget|開支|支出|expenses?)/iu.test(lastAssistantMessage);
  const historyHasMonthlyBudgetSource = conversationUserSources(context).some((source) =>
    /(?:每月|每個月|月度)/u.test(source) && /(?:預算|budget)/iu.test(source));
  if (!historyHasMonthlyBudgetSource || (!currentMessageBindsMonthlyBudgets && !assistantAskedAboutMonthlyBudgets)) return null;
  return clarifiedCurrency;
}

function monthlyBudgetSharedCurrency(context, currencySourceExcerpt, entries) {
  const currentUserText = typeof context.currentUserText === "string" ? context.currentUserText : "";
  if (!Array.isArray(entries) || entries.length === 0 ||
      entries.some((entry) => typeof entry?.sourceExcerpt !== "string" || !currentUserText.includes(entry.sourceExcerpt)) ||
      !/(?:每月|每個月|月度)/u.test(currentUserText) || !/(?:預算|budget|預留)/iu.test(currentUserText)) return null;
  let currencySource = currentUserText;
  let currencyMatches;
  if (currencySourceExcerpt !== undefined) {
    if (typeof currencySourceExcerpt !== "string" || currencySourceExcerpt.length < 1 || currencySourceExcerpt.length > 160 ||
        !currentUserText.includes(currencySourceExcerpt) ||
        !/(?:全部|所有|各項|每項|每筆|上述|以上|整批|全都|都用|都係|均為|皆為|一律|all|every|each)/iu.test(currencySourceExcerpt)) return null;
    currencySource = currencySourceExcerpt;
    currencyMatches = [...currencySource.matchAll(/\b(HKD|USD|CAD|AUD|GBP|EUR|JPY|CNY)\b|HK\$|港幣|港元/giu)];
  } else {
    const sharedCurrencyPattern = /(?:均為|皆為|都用|都係|(?:全部|所有|各項|每項|每筆|上述|以上|整批|全都)(?:金額|預算)?(?:都)?(?:是|為|用|係)?|一律(?:都)?(?:是|為|用|係)?|all\s+(?:listed\s+)?(?:amounts|budgets)\s+(?:are|in))\s*(?:金額|預算)?\s*(HKD|USD|CAD|AUD|GBP|EUR|JPY|CNY|HK\$|港幣|港元)/giu;
    currencyMatches = [...currencySource.matchAll(sharedCurrencyPattern)];
  }
  const currencies = [...new Set(currencyMatches.map((match) => {
    const token = match[1] ?? match[0];
    return /^(?:HKD|HK\$|港幣|港元)$/iu.test(token) ? "HKD" : token.toUpperCase();
  }))];
  return currencies.length === 1 ? currencies[0] : null;
}


function validateMonthlyCashflowPrefill(candidate, recordKind, context) {
  if (!isRecord(candidate) || Object.keys(candidate).some((key) => !["flowType", "categoryId", "amount", "certainty", "sourceExcerpt"].includes(key)) ||
      !["income", "expense"].includes(candidate.flowType) || typeof candidate.categoryId !== "string" ||
      typeof candidate.sourceExcerpt !== "string" ||
      candidate.sourceExcerpt.length < 1 || candidate.sourceExcerpt.length > 120) {
    throw new CapabilityError("invalid", "分類收支表格的預填欄位格式不正確。 ");
  }
  const category = MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS[candidate.flowType].find((item) => item.id === candidate.categoryId);
  const categoryTerms = [category?.label, ...(MONTHLY_CASHFLOW_CATEGORY_SOURCE_TERMS[candidate.flowType][candidate.categoryId] ?? [])].filter(Boolean);
  const sources = conversationUserSources(context);
  const source = sources.find((item) => item.includes(candidate.sourceExcerpt));
  if (!category || !categoryTerms.some((term) => candidate.sourceExcerpt.includes(term)) || !source ||
      isThirdPartyFinancialSource(candidate.sourceExcerpt, source) || /(?:不想提供|拒絕提供|不要記錄|不要保存|唔想講|唔好記錄|唔要記低)/u.test(candidate.sourceExcerpt)) {
    throw new CapabilityError("invalid", "分類收支預填未能在你的原句中核對；請在表格自行輸入。 ");
  }
  if (recordKind === "actual" && (HYPOTHETICAL_FINANCE.test(candidate.sourceExcerpt) || /(?:可能|或許|未必)/u.test(candidate.sourceExcerpt))) {
    throw new CapabilityError("invalid", "方案或預計金額不能預填到實際盤點；請在表格核對該月已發生金額。 ");
  }

  const amountMatches = [...candidate.sourceExcerpt.matchAll(/(?:(?:HKD|HK\$|港幣|港元)\s*)?([\d,]+(?:\.\d{1,2})?)\s*(?:元|蚊)?/giu)];
  if (amountMatches.length !== 1 ||
      /(?:未知|不清楚|不知道|不記得|未有資料|未有數字|未確定|唔知|唔清楚|記唔起)/u.test(candidate.sourceExcerpt)) {
    throw new CapabilityError("invalid", "分類金額預填需要有一個清楚的原句金額。 ");
  }
  let amountMinor;
  let sourceAmountMinor;
  try {
    amountMinor = parseMoneyToCents(candidate.amount);
    sourceAmountMinor = parseMoneyToCents(amountMatches[0][1]);
  } catch {
    throw new CapabilityError("invalid", "分類金額預填格式不正確。 ");
  }
  if (amountMinor !== sourceAmountMinor) {
    throw new CapabilityError("invalid", "分類金額與用戶原句不相符。 ");
  }
  return { amount: decimalFromCents(amountMinor), certainty: "estimate", sourceExcerpt: candidate.sourceExcerpt };
}

function cleanMonthlyBudgetLabel(value) {
  return value
    .replace(/\b(?:HKD|USD|CAD|AUD|GBP|EUR|JPY|CNY)\b|HK\$|港幣|港元/giu, " ")
    .replace(/[\d,]+(?:\.\d{1,2})?\s*(?:元|蚊)?/gu, " ")
    .replace(/(?:每個月|每月|月度|每年度|每年|年度|預算|預留|實際|計劃)/gu, " ")
    .replace(/[，,、：:；;。.!！?？()（）]/gu, " ")
    .replace(/\s+/gu, " ")
    .replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, "")
    .trim();
}

function normalizeMonthlyBudgetCategory(candidate) {
  const sourceExcerpt = candidate.sourceExcerpt;
  const literalLabel = typeof candidate.customLabel === "string" && sourceExcerpt.includes(candidate.customLabel)
    ? cleanMonthlyBudgetLabel(candidate.customLabel)
    : null;
  const matchingCategories = Object.entries(MONTHLY_CASHFLOW_CATEGORY_SOURCE_TERMS.expense)
    .filter(([, terms]) => terms.some((term) => sourceExcerpt.includes(term)))
    .map(([categoryId]) => categoryId);
  if (matchingCategories.length === 1) {
    return { categoryId: matchingCategories[0], customLabel: literalLabel || null };
  }
  if (matchingCategories.length > 1) return null;
  const customLabel = literalLabel || cleanMonthlyBudgetLabel(sourceExcerpt);
  if (!customLabel || !/[\p{L}\p{N}]/u.test(customLabel)) return null;
  return { categoryId: "other", customLabel };
}

function validateMonthlyBudgetEntry(candidate, context, planCurrency, clarifiedCurrency = null, sharedCurrency = null) {
  const allowedKeys = ["flowType", "categoryId", "customLabel", "amount", "sourceExcerpt"];
  if (!isRecord(candidate) || Object.keys(candidate).some((key) => !allowedKeys.includes(key)) ||
      candidate.flowType !== "expense" || typeof candidate.categoryId !== "string" ||
      !(candidate.customLabel === null || typeof candidate.customLabel === "string" && candidate.customLabel.trim() === candidate.customLabel && candidate.customLabel.length <= 80) ||
      typeof candidate.sourceExcerpt !== "string" || candidate.sourceExcerpt.length < 1 || candidate.sourceExcerpt.length > 320) {
    throw new CapabilityError("invalid", "分類預算項目格式不正確；沒有保存資料。");
  }
  const source = conversationUserSources(context).find((item) => item.includes(candidate.sourceExcerpt));
  if (!source) throw new CapabilityError("invalid", "sourceExcerpt 不是用戶原句中的連續原文。請逐字摘錄該項名稱和一個金額，不要改寫或加入文字。");
  if (isThirdPartyFinancialSource(candidate.sourceExcerpt, source) ||
      /(?:不想提供|拒絕提供|不要記錄|不要保存|唔想講|唔好記錄|唔要記低)/u.test(candidate.sourceExcerpt)) {
    throw new CapabilityError("invalid", "這項來源文字不是用戶直接提供的可保存預算；沒有保存資料。");
  }
  const normalizedCategory = normalizeMonthlyBudgetCategory(candidate);
  if (!normalizedCategory) throw new CapabilityError("invalid", "這項支出的標準分類或自訂標籤仍無法從該筆原句安全判定。請使用原句中的一個分類詞；若沒有標準分類詞，請將原句名稱逐字放入 customLabel。");
  if (HYPOTHETICAL_FINANCE.test(candidate.sourceExcerpt) || /(?:可能|或許|未必|如果|假設|情境)/u.test(candidate.sourceExcerpt)) {
    throw new CapabilityError("invalid", "假設或方案金額不能保存為目前月度預算；沒有保存資料。");
  }
  if (/(?:每年|每年度|年度|annual(?:ly)?|yearly)/iu.test(candidate.sourceExcerpt)) {
    throw new CapabilityError("invalid", "年度金額不能記錄為月度預算；沒有保存資料。");
  }
  const amountMatches = [...candidate.sourceExcerpt.matchAll(/(?:(?:HKD|HK\$|港幣|港元)\s*)?([\d,]+(?:\.\d{1,2})?)\s*(?:元|蚊)?/giu)];
  if (amountMatches.length !== 1 ||
      /(?:未知|不清楚|不知道|不記得|未有資料|未有數字|未確定|唔知|唔清楚|記唔起)/u.test(candidate.sourceExcerpt)) {
    throw new CapabilityError("invalid", "分類預算需要一個清楚的原句金額；沒有保存資料。");
  }
  let amountMinor;
  try {
    amountMinor = parseMoneyToCents(amountMatches[0][1]);
  } catch {
    throw new CapabilityError("invalid", "分類預算金額格式不正確；沒有保存資料。");
  }
  const statedCurrency = explicitCurrencyCode(candidate.sourceExcerpt) ?? sharedCurrency ?? clarifiedCurrency;
  if (!statedCurrency || statedCurrency !== planCurrency) {
    throw new CapabilityError("needs_user_input", "分類預算幣別未能清楚記錄；已知金額沒有因此保存，請先說明幣別。", { reason: "currency_missing_or_mismatch" });
  }
  return { flowType: "expense", categoryId: normalizedCategory.categoryId, customLabel: normalizedCategory.customLabel,
    amountMinor, currency: statedCurrency, sourceExcerpt: candidate.sourceExcerpt };
}

function validatePendingMonthlyExpense(candidate, context) {
  const allowedKeys = ["label", "sourceExcerpt"];
  if (!isRecord(candidate) || Object.keys(candidate).some((key) => !allowedKeys.includes(key)) ||
      typeof candidate.label !== "string" || candidate.label.trim() !== candidate.label || candidate.label.length < 1 || candidate.label.length > 120 ||
      typeof candidate.sourceExcerpt !== "string" ||
      candidate.sourceExcerpt.length < 1 || candidate.sourceExcerpt.length > 320 || !candidate.sourceExcerpt.includes(candidate.label)) {
    throw new CapabilityError("invalid", "每月開支項目的名稱或原句格式不正確；沒有保存資料。 ");
  }
  const source = conversationUserSources(context).find((item) => item.includes(candidate.sourceExcerpt));
  if (!source || !MONTHLY_BASIS.test(source)) throw new CapabilityError("invalid", "每月開支項目必須來自用戶原句中的每月資料；沒有保存資料。 ");
  if (isThirdPartyFinancialSource(candidate.sourceExcerpt, source) ||
      /(?:不想提供|拒絕提供|不要記錄|不要保存|唔想講|唔好記錄|唔要記低)/u.test(candidate.sourceExcerpt) ||
      HYPOTHETICAL_FINANCE.test(candidate.sourceExcerpt) || /(?:每年|每年度|年度|annual(?:ly)?|yearly)/iu.test(candidate.sourceExcerpt)) {
    throw new CapabilityError("invalid", "這項來源文字不是可保存的目前每月開支；沒有保存資料。 ");
  }
  const amountMatches = [...candidate.sourceExcerpt.matchAll(/(?:(?:HKD|HK\$|港幣|港元|USD|美元|美金|CNY|人民幣|人民币|AUD|澳元|CAD|加元|GBP|英鎊|英镑|EUR|歐元|欧元|JPY|日圓|日元|SGD|新加坡元)\s*)?([\d,]+(?:\.\d{1,2})?)\s*(?:元|蚊)?/giu)];
  if (amountMatches.length !== 1 || /(?:未知|不清楚|不知道|不記得|未有資料|未有數字|未確定|唔知|唔清楚|記唔起)/u.test(candidate.sourceExcerpt)) {
    throw new CapabilityError("invalid", "每項待整理開支要有一個清楚金額；沒有保存資料。 ");
  }
  let amountMinor;
  try {
    amountMinor = parseMoneyToCents(amountMatches[0][1]);
  } catch {
    throw new CapabilityError("invalid", "每月開支金額格式不正確；沒有保存資料。 ");
  }
  return {
    label: candidate.label,
    amountMinor,
    currency: explicitCurrencyCode(candidate.sourceExcerpt) ?? explicitWholeMessageCurrency(source),
    sourceExcerpt: candidate.sourceExcerpt
  };
}

function explicitExpenseSourcePeriod(source) {
  const text = String(source ?? "");
  const numeric = [...text.matchAll(/(20\d{2})\s*(?:-|\/|\.|年)\s*(1[0-2]|0?[1-9])(?:\s*(?:-|\/|\.|月)\s*(3[01]|[12]\d|0?[1-9]))?(?!\d)/gu)];
  if (numeric.length === 1) return { year: Number(numeric[0][1]), month: Number(numeric[0][2]),
    day: numeric[0][3] ? Number(numeric[0][3]) : null };
  if (numeric.length > 1) return null;
  const chineseMonths = new Map([
    ["一", 1], ["二", 2], ["三", 3], ["四", 4], ["五", 5], ["六", 6], ["七", 7], ["八", 8], ["九", 9],
    ["十", 10], ["十一", 11], ["十二", 12]
  ]);
  const chinese = [...text.matchAll(/(十一|十二|十|[一二三四五六七八九])月/gu)]
    .filter((match) => !(match[1] === "一" && match.index > 0 && text[match.index - 1] === "另"));
  if (chinese.length !== 1) return null;
  const month = chineseMonths.get(chinese[0][1]);
  return month ? { year: null, month, day: null } : null;
}

function sourcePeriodsAreDistinct(leftSource, rightSource) {
  const left = explicitExpenseSourcePeriod(leftSource);
  const right = explicitExpenseSourcePeriod(rightSource);
  if (!left || !right) return false;
  if (left.month !== right.month) return true;
  if (left.year !== null && right.year !== null && left.year !== right.year) return true;
  return left.year === right.year && left.year !== null && left.day !== null && right.day !== null && left.day !== right.day;
}

function monthlyCashflowPurposeClarification(context, sourceExcerpt) {
  const currentUserText = typeof context.currentUserText === "string" ? context.currentUserText : "";
  if (typeof sourceExcerpt !== "string" || sourceExcerpt.length < 1 || sourceExcerpt.length > 160 || !currentUserText.includes(sourceExcerpt)) return null;
  const lastAssistantMessage = conversationAssistantMessages(context).at(-1) ?? "";
  const assistantAskedBudgetOrActual = /(?:預算|budget)/iu.test(lastAssistantMessage) && /(?:實際|已花|花費|開支|支出|actual|spent)/iu.test(lastAssistantMessage);
  const clarifiedBudget = /(?:預算|budget)/iu.test(sourceExcerpt) && !/(?:實際|已發生|已花|actual|spent)/iu.test(sourceExcerpt);
  return assistantAskedBudgetOrActual && clarifiedBudget ? sourceExcerpt : null;
}

function validateSessionAnalysisComparisonTarget(target, targetKind, context) {
  if (target === null) return null;
  if (!isRecord(target) || Object.keys(target).some((key) => !["amount", "sourceExcerpt"].includes(key)) ||
      typeof target.amount !== "string" || typeof target.sourceExcerpt !== "string" ||
      target.sourceExcerpt.length < 1 || target.sourceExcerpt.length > 120) {
    throw new CapabilityError("invalid", "比較金額的格式不正確；沒有保存資料。");
  }
  const source = conversationUserSources(context).find((item) => item.includes(target.sourceExcerpt));
  if (!source) throw new CapabilityError("invalid", "比較金額未能在你的原句中核對；沒有保存資料。");
  const sourceAmounts = [...target.sourceExcerpt.matchAll(/(?:HKD|HK\$|港幣|港元)\s*([\d,]+(?:\.\d{1,2})?)/giu)];
  if (sourceAmounts.length !== 1) throw new CapabilityError("invalid", "比較金額未能從原句清楚確認港幣金額；沒有保存資料。");
  let amountCents;
  let sourceAmountCents;
  try {
    amountCents = parseMoneyToCents(target.amount);
    sourceAmountCents = parseMoneyToCents(sourceAmounts[0][1]);
  } catch {
    throw new CapabilityError("invalid", "比較金額格式不正確；沒有保存資料。");
  }
  if (amountCents !== sourceAmountCents) throw new CapabilityError("invalid", "比較金額與原句不相符；沒有保存資料。");
  if (targetKind === "one-time-cost" && !/(?:一次性|一次過|一筆|搬屋費|搬屋支出|搬屋成本)/u.test(target.sourceExcerpt)) {
    throw new CapabilityError("invalid", "這項比較需要原句明確說明一次性費用；沒有保存資料。");
  }
  if (targetKind === "monthly-savings-target" &&
      (!/(?:每月|每個月)/u.test(target.sourceExcerpt) || !/(?:儲蓄|存起|留起|留下|留低|留|保留|緊急預備)/u.test(target.sourceExcerpt))) {
    throw new CapabilityError("invalid", "這項比較需要原句明確說明每月儲蓄目標；沒有保存資料。");
  }
  return amountCents;
}

function explicitlyRequestsSessionNote(text) {
  return typeof text === "string" && /(?:記低|記下|寫低|寫下|加到(?:會談)?筆記|保存(?:為|成)?(?:一項)?筆記|存下(?:這|呢)(?:項|件)?(?:資料|事情|筆記)|please\s+(?:save|write|add)\s+(?:this\s+)?(?:as\s+)?a?\s*note|please\s+note\s+this|make\s+a\s+note|add\s+this\s+to\s+(?:my\s+)?notes)/iu.test(text);
}

// Convert a model-selected, single monetary declaration to the existing batch contract.
// No amount, date, identity or currency is supplied by the model independently.
// A leading monthly qualifier can cover adjacent coordinated income clauses.
// Do not borrow a period from conversation history, a different sentence or a budget.
const trailingIncome=/^(每月|每個月)?\s*(我本人|本人|我(?:太太|老婆|伴侶|老公|丈夫)?|太太|老婆|伴侶|老公|丈夫)\s*(每月|每個月)?\s*有?\s*(?:HKD|港幣|港元|USD|美元)?\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*[萬万]?\s*(?:港幣|港元|美元)?\s*收入$/iu;
function coordinatedIncome(fieldId,excerpt,text){
  const m=excerpt.match(trailingIncome);
  if(!m)return false;
  const self= /^(我本人|本人|我)$/u.test(m[2]);
  if(fieldId!==(self?"as_is_monthly_income_self":"as_is_monthly_income_partner"))return false;
  if(m[1]||m[3])return true;
  const index=text.indexOf(excerpt);
  if(index<1 || index!==text.lastIndexOf(excerpt))return false;
  const prefix=text.slice(0,index).trimEnd();
  if(!/[，、,]$/u.test(prefix))return false;
  const prior=prefix.slice(0,-1).split(/[，、。；;！？!?\n]|,(?!\d{3}(?:\D|$))/u).at(-1).trim().match(trailingIncome);
  return !!prior?.[1] && self!==/^(我本人|本人|我)$/u.test(prior[2]);
}

export function planFactFromSource({fieldId,sourceExcerpt},text="") {
  const coordinated=coordinatedIncome(fieldId,sourceExcerpt,text);
  const directCash=fieldId==="as_is_cash_on_hand" && /^(?:而家|現在|目前)\s*(?:我本人|本人|我)\s*有\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*[萬万]?\s*現金$/u.test(sourceExcerpt);
  const cash=fieldId==="as_is_cash_on_hand",lean=fieldId==="as_is_low_season_monthly_income_self";
  const currency=explicitCurrencyCode(sourceExcerpt), minor=sourceAmountToMinorUnits(sourceExcerpt);
  if(minor===null || (lean && (!currency || currency==="JPY"))) return null;
  if(!currency && !coordinated && !directCash) {
    // Only exact present-tense declarations. Never assign the plan currency by default.
    const subject={
      as_is_monthly_income_self:/^(?:我本人|本人|我)(?:每月收入|月薪|月入)$/u,
      as_is_monthly_income_partner:/^(?:太太|老婆|伴侶|老公|丈夫)(?:每月收入|月薪|月入)$/u,
      as_is_monthly_income_household:/^家庭每月(?:總)?收入$/u,
      as_is_cash_on_hand:/^(?:而家|現在|目前)?手頭(?:上)?(?:有|現金|有現金)$/u
    }[fieldId];
    const match=sourceExcerpt.match(/^([\p{Script=Han}]+)\s*(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?\s*(?:萬|万)?\s*(現金)?$/u);
    if(!match || !subject?.test(match[1]) || (match[2]&&!cash)) return null;
  }
  if(!cash && !coordinated && (!MONTHLY_BASIS.test(sourceExcerpt) && !/月薪|月入/u.test(sourceExcerpt) ||
      !/收入|月薪|月入|薪金|工資|income|salary/iu.test(sourceExcerpt))) return null;
  if(lean!==/淡季/u.test(sourceExcerpt) || /支出|開支|預算|每年|曾經|去年|之前/u.test(sourceExcerpt)) return null;
  if((lean || fieldId==="as_is_monthly_income_self") && /太太|老婆|伴侶|丈夫|老公|家庭|合共/u.test(sourceExcerpt)) return null;
  if(lean && !/本人|我/u.test(sourceExcerpt)) return null;
  if(cash && !directCash && !explicitCurrentStateCoverageFacts(sourceExcerpt).some(f=>f.fieldId===fieldId)) return null;
  return {fieldId,sourceExcerpt,currency,unit:lean?"minor_currency_unit":"currency_amount",
    value:lean?minor:majorCurrencyAmountFromMinorUnits(minor),cadence:cash?null:"monthly",
    temporalBasis:"current-state",subjectId:null,financialItemId:null,ownerId:null,payerId:null,validFrom:null,validTo:null};
}

// Reconstruct only a platform-issued question in the last completed turn.
// No amounts, record IDs or currency codes supplied by the model are trusted.
const currencySubjects=new Map([
  ["你的每月收入","as_is_monthly_income_self"],["伴侶的每月收入","as_is_monthly_income_partner"],
  ["家庭每月收入","as_is_monthly_income_household"],["手頭現金","as_is_cash_on_hand"]
]);
export function currencyReplyFacts(text,messages=[]) {
  if(!/^(?:全部|全都|都)?(?:係|是|用)?\s*(?:HKD|港幣|港元|USD|美元|美金|人民幣|CNY|GBP|英鎊|JPY|日圓|CAD|AUD|EUR|SGD)[。！!]?$/iu.test(text.trim()))return null;
  const prior=messages.at(-1)?.role==="user" ? messages.slice(0,-1) : messages;
  const question=prior.at(-1),source=prior.at(-2);
  if(question?.role!=="assistant" || source?.role!=="user" || !question.turnId ||
     question.turnId!==source.turnId || question.terminalStatus!=="completed" ||
     !question.contextIncluded || !source.contextIncluded)return null;
  const labels=question.content.split("\n").at(-1).match(/^(.+)的幣別未提供，請問用的是甚麼貨幣？$/u)?.[1].split("、");
  if(!labels?.length || new Set(labels).size!==labels.length)return null;
  const clauses=source.content.split(/[，、；;。！!\n]|,(?!\d{3}(?:\D|$))/u).map(s=>s.trim()).filter(Boolean);
  const facts=[];
  for(const label of labels){
    const fieldId=currencySubjects.get(label);
    if(!fieldId)return null;
    const matches=clauses.map(sourceExcerpt=>planFactFromSource({fieldId,sourceExcerpt},source.content)).filter(f=>f && f.currency===null);
    if(matches.length!==1)return null;
    facts.push({...matches[0],currency:explicitCurrencyCode(text)});
  }
  return {facts,source,question};
}

function verifyPlanBatch(context,snapshot,rows,conversationId){
  if(context.planStartRevision===undefined) return;
  if(context.planStartRevision!==snapshot.plan.activeRevisionId)
    throw new CapabilityError("conflict","計劃資料已更新，沒有覆蓋較新的記錄。");
  const text=context.currentUserText?.trim() ?? "";
  const reply=currencyReplyFacts(text,context.intakeCoverageSourceMessages);
  if(reply && rows[0]?.fieldId){
    const {facts,question,source}=reply;
    const reject=()=>{throw new CapabilityError("conflict","上次提問的資料已變動，未能更新幣別。");};
    if(!context.messageId || context.conversationId!==conversationId || context.planBatches ||
        facts.length!==rows.length || context.history?.at(-1)?.content!==question.content)reject();
    for(const [i,f] of facts.entries()){
      if(Object.keys(f).some(k=>rows[i][k]!==f[k]))reject();
      const active=snapshot.planning.financialFacts.filter(x=>x.status==="saved" && x.fieldId===f.fieldId);
      const current=active[0];
      if(active.length!==1 || current.currency!==null || current.value!==f.value ||
        current.sourceRef!==conversationId || current.unit!==f.unit || current.cadence!==f.cadence ||
        current.subjectId!==null || current.financialItemId!==null || current.ownerId!==null || current.payerId!==null ||
        !(current.createdAt>=source.createdAt && current.createdAt<=question.createdAt) ||
        snapshot.planning.receipts.filter(r=>r.entityId===current.factId && r.receiptId &&
          r.command==="confirm-financial-fact-batch").length!==1)reject();
    }
    return;
  }
  if(context.planBatches){
    const [facts,budget]=context.planBatches;
    const expected=rows[0]?.fieldId ? facts.facts : budget.entries;
    if(rows.length!==expected.length || rows.some((row,i)=>row.sourceExcerpt!==expected[i].sourceExcerpt ||
        row.fieldId!==expected[i].fieldId || row.categoryId!==expected[i].categoryId))
      throw new CapabilityError("invalid","操作與這輪的計劃不符。");
    rows=[...facts.facts,...budget.entries];
    const seen=new Set();
    for(const entry of budget.entries){
      const validated=validateMonthlyBudgetEntry(entry,context,snapshot.plan.currency);
      if(validated.categoryId!==entry.categoryId || validated.customLabel || seen.has(entry.categoryId) ||
         !MONTHLY_BASIS.test(entry.sourceExcerpt) ||
         snapshot.planning.pendingMonthlyCashflowCaptures.some(c=>c.status==="pending" && c.sourceExcerpt===entry.sourceExcerpt))
        throw new CapabilityError("needs_user_input","請先釐清月度預算的分類和用途。");
      seen.add(entry.categoryId);
    }
  }
  if(!context.messageId || context.conversationId!==conversationId || !text || explicitlyDeclinesPlanSave(text) ||
    HYPOTHETICAL_FINANCE.test(text) || /[「」“”"『』]|引用|例子|示例|不要|唔好|唔係|不是|不用|暫不|只供|唔使|上個?月|下個?月|去年|明年|以往|以前/u.test(text) ||
    rows.some(r=>!r.sourceExcerpt || !text.includes(r.sourceExcerpt)) ||
    new Set(rows.map(r=>r.sourceExcerpt)).size!==rows.length)
    throw new CapabilityError("needs_user_input","未能核對當輪的財務聲明，沒有寫入。");
  // Only standalone clauses can authorize these compact writes. An omitted amount or
  // a question about the quoted amount must not silently become a partial save.
  const clauses=text.split(/[，、；;。！!\n]|,(?!\d{3}(?:\D|$))/u).map(s=>s.trim()).filter(Boolean);
  const spans=rows.map(r=>r.sourceExcerpt);
  if(rows.some(r=>r.categoryId && (!/(預算|預留|budget)/iu.test(r.sourceExcerpt) ||
    !explicitCurrencyCode(r.sourceExcerpt) || /實際|actual/iu.test(r.sourceExcerpt))))
    throw new CapabilityError("needs_user_input","未能逐項核對預算用途及幣別，沒有寫入。");
  if(spans.some(s=>clauses.filter(x=>x===s).length!==1 || /[?？]/u.test(s)) ||
      clauses.some(s=>!spans.includes(s) && /\d/u.test(s)))
    throw new CapabilityError("needs_user_input","請把需要記錄的項目和問題分開，這次沒有寫入。");
}

function explicitlyDeclinesPlanSave(text) {
  if (typeof text !== "string") return false;
  return /(?:\b(?:do\s+not|don't|dont|no\s+need\s+to|without)\s+(?:save|store|persist|record)\b|(?:唔好|不要|不需|不必|無需|不用|勿|暫時別|暫時不要|暫時唔好|先不要|先唔好|暫不|暂时不要|暂时唔好|先不要|先唔好)\s*(?:再\s*)?(?:保存|儲存|存入|記錄|記低|記下|寫入)|(?:不保存|唔保存|不儲存|唔儲存|不存入|唔存入|不寫入|唔寫入)|(?:\b(?:do\s+not|don't|dont)\s+(?:modify|change|update|add)\s+(?:any|all)\s+(?:data|records|plan)\b|(?:唔好|不要|不需|不必|無需|不用|勿|暫時別|暫時不要|暫時唔好|先不要|先唔好|暫不|暂时不要|暂时唔好|先不要|先唔好)\s*(?:再\s*)?(?:修改|更改|更新|新增)\s*(?:任何|全部|所有)(?:計劃資料|資料|記錄|收支|預算|項目)?))/iu.test(text);
}

function explicitlyRequestsPlanSave(text) {
  return typeof text === "string" && !explicitlyDeclinesPlanSave(text) &&
    /(?:保存|儲存|存入|寫入).{0,24}(?:計劃|資料|數字|記錄|預算)?|(?:記低|記下|記錄).{0,24}(?:計劃|資料|數字|租金|開支|收入)/iu.test(text);
}

function validateScenarioSources(rawChanges, context) {
  if (!Array.isArray(rawChanges) || rawChanges.length < 1 || rawChanges.length > 2) {
    throw new CapabilityError("invalid", "方案需要一至兩項核准的月度變化。");
  }
  const sanitized = [];
  const seen = new Set();
  for (const change of rawChanges) {
    if (!isRecord(change) || Object.keys(change).some((key) => !["fieldId", "amount", "certainty", "effectiveMonth", "sourceExcerpt"].includes(key)) ||
        !ALLOWED_SCENARIO_CHANGES.has(change.fieldId) || seen.has(change.fieldId) || typeof change.amount !== "string" ||
        (change.certainty !== undefined && !["confirmed", "estimate"].includes(change.certainty))) {
      throw new CapabilityError("invalid", "方案欄位或金額格式不正確。");
    }
    seen.add(change.fieldId);
    const effectiveMonth = validateEffectiveMonth(change.effectiveMonth);
    let amountCents;
    try { amountCents = parseMoneyToCents(change.amount); } catch (error) { throw new CapabilityError("invalid", error.message); }
    if (context.explicitUserAction !== true) {
      const excerpt = change.sourceExcerpt;
      if (typeof excerpt !== "string" || excerpt.length < 1 || excerpt.length > 120 ||
          !conversationUserSources(context).some((source) => source.includes(excerpt)) ||
          !hasIntakeFieldAlias(change.fieldId, excerpt) || hasUnsupportedIntakeFrequency(excerpt) || isThirdPartyFinancialSource(excerpt, conversationUserSources(context).find((source) => source.includes(excerpt)))) {
        throw new CapabilityError("invalid", "方案變化需要可在用戶原句中核對的欄位和金額。");
      }
      const matchingAmounts = [...excerpt.matchAll(/(?:HKD|HK\$|\$)?\s*(\d[\d,]*(?:\.\d{1,2})?)/giu)].filter((match) => {
        try { return parseMoneyToCents(match[1]) === amountCents; } catch { return false; }
      });
      if (matchingAmounts.length !== 1 || (effectiveMonth && !excerpt.includes(effectiveMonth))) {
        throw new CapabilityError("invalid", "方案金額或月份與用戶原句不相符。");
      }
    }
    sanitized.push({ fieldId: change.fieldId, amount: change.amount, certainty: "estimate", effectiveMonth });
  }
  return sanitized;
}

function actualObservationForm() {
  return {
    formId: "actual-cash-observation-v1",
    purpose: "記錄單一現金範圍在指定日期的餘額；不推算收益或總資產",
    fields: [
      { fieldId: "scopeId", label: "觀察範圍", control: "select", options: ["single_cash_account", "cash_on_hand"], required: true },
      { fieldId: "accountLabel", label: "本機戶口短名稱", control: "text", requiredWhen: { scopeId: "single_cash_account" }, maxLength: 80 },
      { fieldId: "asOfDate", label: "觀察日期", control: "date", required: true },
      { fieldId: "amount", label: "餘額 · HKD", control: "money", required: true }
    ],
    actions: ["save"],
    destination: "本機 Actual 觀察時間線"
  };
}

function validateFormPayload(input, { allowEmpty = false, participantIds = null } = {}) {
  if (!isRecord(input)) throw new CapabilityError("invalid", "表格資料格式不正確。");
  const { formId, values } = input;
  if (formId !== BUDGET_FORM.formId) {
    throw new CapabilityError("invalid", "這張表格已無法使用，請重新開始。");
  }
  if (Object.keys(input).some((key) => !["formId", "values"].includes(key))) {
    throw new CapabilityError("invalid", "表格包含未核准的輸入。");
  }
  if (!isRecord(values)) {
    throw new CapabilityError("invalid", "表格資料格式不正確。");
  }

  const errors = {};
  const normalized = [];
  for (const key of Object.keys(values)) {
    if (!FIELD_BY_ID[key]) errors[key] = "這個欄位不在目前表格內。";
  }
  if (Object.keys(errors).length > 0) {
    throw new CapabilityError("invalid", "表格包含未核准的欄位。", { fieldErrors: errors });
  }

  for (const [fieldId, rawValue] of Object.entries(values)) {
    if (!isRecord(rawValue)) {
      errors[fieldId] = "請重新選擇欄位狀態。";
      continue;
    }
    if (Object.keys(rawValue).some((key) => !["amount", "certainty", "status", "effectiveMonth", "ownerId", "payerId"].includes(key))) {
      errors[fieldId] = "欄位包含未核准的輸入。";
      continue;
    }
    const ownerId = rawValue.ownerId === "" ? null : rawValue.ownerId ?? null;
    const payerId = rawValue.payerId === "" ? null : rawValue.payerId ?? null;
    const invalidPersonId = (value) => value !== null && (typeof value !== "string" || value.length > 120 || (participantIds && !participantIds.has(value)));
    if (invalidPersonId(ownerId) || invalidPersonId(payerId)) {
      errors[fieldId] = "擁有人及付款者必須各自選擇一位已記錄的家庭參與者，或保持未知。";
      continue;
    }
    let effectiveMonth;
    try {
      effectiveMonth = validateEffectiveMonth(rawValue.effectiveMonth, fieldId);
    } catch (error) {
      errors[fieldId] = error.message;
      continue;
    }
    if (rawValue.status === "unknown") {
      if (Object.hasOwn(rawValue, "amount")) {
        errors[fieldId] = "標示未知時請清除金額。";
        continue;
      }
      normalized.push({ fieldId, amountCents: null, certainty: "unknown", effectiveMonth, ownerId, payerId });
      continue;
    }
    if (typeof rawValue.amount !== "string" || !rawValue.amount.trim()) {
      errors[fieldId] = "請輸入金額；未填的項目會保持未記錄。";
      continue;
    }
    try {
      normalized.push({
        fieldId,
        amountCents: parseMoneyToCents(rawValue.amount),
        certainty: "estimate",
        effectiveMonth,
        ownerId,
        payerId
      });
    } catch (error) {
      errors[fieldId] = error.message;
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new CapabilityError("invalid", "有欄位需要修正，資料尚未保存。", { fieldErrors: errors });
  }
  if (!allowEmpty && normalized.length === 0) {
    throw new CapabilityError("invalid", "請至少提供一項資料，或明確標示未知。");
  }

  normalized.sort((left, right) => left.fieldId.localeCompare(right.fieldId));
  return normalized;
}

function toolkitMoneyToCents(value, signed) {
  const normalized = value.trim();
  const negative = normalized.startsWith("-");
  if (negative && !signed) throw new Error("此金額不可為負數。");
  const absolute = negative ? normalized.slice(1) : normalized;
  const cents = BigInt(parseMoneyToCents(absolute));
  return (negative ? -cents : cents).toString();
}

function toolkitPercentToBps(value) {
  const match = /^(-?)(\d{1,4})(?:\.(\d{1,2}))?$/u.exec(value.trim());
  if (!match) throw new Error("百分比格式不正確，請用最多兩位小數的數字。");
  const magnitude = BigInt(match[2]) * 100n + BigInt((match[3] ?? "").padEnd(2, "0") || "0");
  return (match[1] === "-" ? -magnitude : magnitude).toString();
}

function toolkitSourceMatches(field, value, excerpt) {
  if (field.unit === "enum") {
    if (!field.options?.includes(value)) return false;
    if (/^position\dAvailability$/u.test(field.id)) {
      if (value === "available_now") return /(?:可用|可取|可提取|可動用|流動|available|liquid)/iu.test(excerpt) && !/(?:不可|不能|未能|不可以|未確認|未知|不清楚)/u.test(excerpt);
      if (value === "restricted") return /(?:鎖定|受限制|受限|未到期|不能提取|不可提取|restricted|locked)/iu.test(excerpt);
      if (value === "unknown") return /(?:不清楚|不確定|未確認|未知|未有資料|unknown|not sure)/iu.test(excerpt);
    }
    if (/^quote\dProductType$/u.test(field.id)) {
      const productTerms = {
        life_protection: /(?:人壽|壽險|人壽保險|life insurance)/iu,
        medical_insurance: /(?:醫療保險|醫療保障|醫保|medical insurance)/iu,
        annuity: /(?:年金|annuity)/iu,
        reverse_mortgage: /(?:逆按揭|安老按揭|reverse mortgage)/iu,
        other: /(?:其他類|其他產品|other product)/iu
      };
      return productTerms[value]?.test(excerpt) ?? false;
    }
    return false;
  }
  if (field.unit === "money" || field.unit === "signed-money") {
    const matches = [...excerpt.matchAll(/(?:HKD|HK\$|港幣|港元)\s*(-?\d[\d,]*(?:\.\d{1,2})?)/giu)];
    return matches.length === 1 && toolkitMoneyToCents(matches[0][1], field.signed) === toolkitMoneyToCents(value, field.signed);
  }
  if (field.unit === "percent") {
    const matches = [...excerpt.matchAll(/(-?\d[\d,]*(?:\.\d{1,2})?)\s*%/gu)];
    if (matches.length !== 1) return false;
    const sourceRate = matches[0][1].replaceAll(",", "");
    return toolkitPercentToBps(sourceRate) === toolkitPercentToBps(value);
  }
  const matches = [...excerpt.matchAll(/(\d[\d,]*)\s*(個月|个月|月|年|期|months?|years?)/giu)];
  if (matches.length !== 1) return false;
  const amount = BigInt(matches[0][1].replaceAll(",", ""));
  const sourceMonths = /^(?:年|years?)$/iu.test(matches[0][2]) ? amount * 12n : amount;
  return sourceMonths.toString() === value;
}

function toolkitAssumptionIsExplicit(fieldId, excerpt) {
  if (fieldId === "annualMortgageRate" || /^debt\dAnnualRate$/u.test(fieldId)) {
    return /(?:固定|不變|全期維持|期內維持)/u.test(excerpt);
  }
  if (/^(?:position\dAnnualReturn|preRetirementAnnualReturn|retirementAnnualReturn)$/u.test(fieldId)) {
    return /(?:假設|預期|預計|情境)/u.test(excerpt) && /(?:回報|收益)/u.test(excerpt);
  }
  if (fieldId === "baselineAnnualReturn") {
    return /(?:假設|預期|預計|基準|一般)/u.test(excerpt) && /(?:回報|收益)/u.test(excerpt);
  }
  if (fieldId === "stressAnnualReturn") {
    return /(?:假設|預期|預計|壓力|保守|下行)/u.test(excerpt) && /(?:回報|收益)/u.test(excerpt);
  }
  if (fieldId === "annualInflationRate") return /(?:假設|預期|預計|情境)/u.test(excerpt) && /(?:通脹|通胀|物價|CPI)/iu.test(excerpt);
  if (fieldId === "incomeShockRate") return /(?:收入|入息)/u.test(excerpt) && /(?:變|增|升|減|跌|衝擊|壓力)/u.test(excerpt);
  if (fieldId === "expenseShockRate") return /(?:支出|開支|費用)/u.test(excerpt) && /(?:變|增|升|減|跌|衝擊|壓力)/u.test(excerpt);
  return true;
}

function toolkitSourceFieldMatches(fieldId, excerpt) {
  const tests = [
    [/^purchasePrice$/u, /(?:樓價|房價|買入價|物業價格|購買價)/u],
    [/^downPayment$/u, /(?:首期|首付|首期款)/u],
    [/^annualMortgageRate$/u, /(?:按揭|利率)/u],
    [/^loanTermMonths$/u, /(?:按揭|供款期|貸款期|年期)/u],
    [/^monthlyOwnershipCost$/u, /(?:持有成本|管理費|差餉|地租|維修|保險費)/u],
    [/^closingCosts$/u, /(?:成交費|律師費|印花稅|佣金|一次性費用)/u],
    [/^analysisHorizonMonths$/u, /(?:比較|分析|測試|期間)/u],
    [/^currentMonthlyRent$/u, /(?:租金|月租)/u],
    [/^monthlyExtraPayment$/u, /(?:額外還款|多還|額外月供)/u],
    [/^debt\dBalance$/u, /(?:結欠|欠款|債務|貸款|信用卡|卡數)/u],
    [/^debt\dAnnualRate$/u, /(?:利率|APR|年息)/iu],
    [/^debt\dMinimumPayment$/u, /(?:最低還款|每月還款|月供)/u],
    [/^position\dCurrentValue$/u, /(?:投資|持倉|股票|基金|債券|MPF|現值|估值)/iu],
    [/^position\dMonthlyFlow$/u, /(?:每月供款|每月提款|淨資金流|每月投資)/u],
    [/^position\dAnnualReturn$/u, /回報|收益/u],
    [/^position\dAvailability$/u, /(?:可用性|可用|可取|可提取|可動用|流動|鎖定|受限制|未確認|未知|available|liquid|restricted|locked|unknown|not sure)/iu],
    [/^horizonMonths$/u, /(?:投影|期間|年期|測試期)/u],
    [/^currentAssets$/u, /(?:目前資產|投資資產|退休儲備|現值|資產)/u],
    [/^monthlyContribution$/u, /(?:每月供款|每月儲蓄|每月投資)/u],
    [/^monthsToRetirement$/u, /(?:退休|目標日期|距離)/u],
    [/^preRetirementAnnualReturn$/u, /回報|收益/u],
    [/^retirementMonthlySpending$/u, /(?:退休.*(?:支出|開支|生活費)|退休後.*(?:支出|開支|生活費))/u],
    [/^retirementMonthlyIncome$/u, /(?:退休收入|退休後收入|退休後每月收入|年金|MPF收入)/iu],
    [/^retirementMonths$/u, /(?:退休後|退休期|提款期|領取期|年期|期間)/u],
    [/^retirementAnnualReturn$/u, /回報|收益/u],
    [/^quote\dMonthlyPremium$/u, /(?:保費|每月付款|月付|月供)/u],
    [/^quote\dProductType$/u, /(?:人壽|壽險|醫療保險|醫療保障|醫保|年金|逆按揭|安老按揭|其他產品|life insurance|annuity|reverse mortgage)/iu],
    [/^quote\dCoverageAmount$/u, /(?:保障額|保額|保險金額)/u],
    [/^quote\dMonthlyPayout$/u, /(?:每月年金|每月收款|每月領取|每月提款)/u],
    [/^quote\dUpfrontCost$/u, /(?:一次性付款|一次過付款|手續費|預繳)/u],
    [/^quote\dUpfrontPayout$/u, /(?:一次過收款|一次性收款|首期收款|貸款額)/u],
    [/^quote\dPropertyValue$/u, /(?:物業估值|樓價|物業價值)/u],
    [/^quote\dAnnualInterestRate$/u, /(?:利率|年息)/u],
    [/^quote\dProtectionTermMonths$/u, /(?:保障期|有效期)/u],
    [/^quote\dPremiumTermMonths$/u, /(?:供款期|繳費期|付款期)/u],
    [/^quote\dPayoutTermMonths$/u, /(?:領取期|提款期|派付期|年金期)/u],
    [/^monthlyIncome$/u, /(?:收入|入息|月薪)/u],
    [/^monthlyExpenses$/u, /(?:支出|開支|生活費)/u],
    [/^annualInflationRate$/u, /(?:通脹|通胀|物價|CPI)/iu],
    [/^incomeShockRate$/u, /(?:收入|入息)/u],
    [/^expenseShockRate$/u, /(?:支出|開支|費用)/u],
    [/^investableAssetBalance$/u, /(?:可投資資產|投資資產|資產現值|投資組合現值)/u],
    [/^baselineAnnualReturn$/u, /(?:回報|收益)/u],
    [/^stressAnnualReturn$/u, /(?:回報|收益)/u]
  ];
  const match = tests.find(([pattern]) => pattern.test(fieldId));
  return !match || match[1].test(excerpt);
}

function validateFinancialToolkitInput(toolkit, input, context) {
  if (!isRecord(input) || Object.keys(input).some((key) => !["values", "sourceExcerpts"].includes(key)) ||
      !isRecord(input.values) || !isRecord(input.sourceExcerpts)) {
    throw new CapabilityError("invalid", "金融工具包輸入格式不正確；沒有保存資料。");
  }
  const fieldById = new Map(toolkit.fields.map((field) => [field.id, field]));
  if (Object.keys(input.values).some((fieldId) => !fieldById.has(fieldId)) ||
      Object.keys(input.sourceExcerpts).some((fieldId) => !fieldById.has(fieldId))) {
    throw new CapabilityError("invalid", "金融工具包包含不支援的欄位；沒有保存資料。");
  }
  const userSources = conversationUserSources(context);
  const values = {};
  const sourceExcerpts = {};
  for (const [fieldId, rawValue] of Object.entries(input.values)) {
    if (rawValue === null || rawValue === undefined) {
      if (input.sourceExcerpts[fieldId] !== undefined) throw new CapabilityError("invalid", "未知欄位不能附帶數字來源；沒有保存資料。");
      continue;
    }
    if (typeof rawValue !== "string" || rawValue.length > 30) throw new CapabilityError("invalid", "金融工具包的數字欄位格式不正確；沒有保存資料。");
    const excerpt = input.sourceExcerpts[fieldId];
    if (typeof excerpt !== "string" || excerpt.length < 1 || excerpt.length > 500 ||
        !userSources.some((source) => source.includes(excerpt)) ||
        isThirdPartyFinancialSource(excerpt, userSources.find((source) => source.includes(excerpt)))) {
      throw new CapabilityError("invalid", "每個欄位都需要可在用戶原話中核對的來源摘錄；沒有保存資料。");
    }
    const field = fieldById.get(fieldId);
    if (!toolkitAssumptionIsExplicit(fieldId, excerpt)) {
      const reason = fieldId === "annualMortgageRate" || /^debt\dAnnualRate$/u.test(fieldId)
        ? "利率需要明確說明為固定／不變"
        : /AnnualReturn$/u.test(fieldId) || /^(?:preRetirementAnnualReturn|retirementAnnualReturn)$/u.test(fieldId)
          ? "回報需要明確標示為假設或情境"
          : fieldId === "annualInflationRate" ? "通脹需要明確標示為假設或情境"
            : "收入或支出變動需要明確說明方向";
      throw new CapabilityError("invalid", `${field.label}未能核對：${reason}；沒有保存資料。`);
    }
    if (!toolkitSourceFieldMatches(fieldId, excerpt)) {
      throw new CapabilityError("invalid", `${field.label}未能從這段原話確認欄位用途；請補充欄位名稱和數字。沒有保存資料。`);
    }
    let normalized;
    try {
      normalized = field.unit === "enum"
        ? field.options.includes(rawValue) ? rawValue : (() => { throw new Error("選項不受支援。"); })()
        : field.unit === "money" || field.unit === "signed-money"
          ? toolkitMoneyToCents(rawValue, field.signed)
          : field.unit === "percent"
            ? toolkitPercentToBps(rawValue)
            : (/^\d{1,4}$/u.test(rawValue) ? rawValue : (() => { throw new Error("月數需為整數。"); })());
      if (!toolkitSourceMatches(field, rawValue, excerpt)) throw new Error("來源數字與欄位不一致。");
    } catch {
      throw new CapabilityError("invalid", `${field.label}未能與原話中的港幣金額、百分比或期間核對；沒有保存資料。`);
    }
    values[fieldId] = normalized;
    sourceExcerpts[fieldId] = excerpt;
  }
  for (const fieldId of Object.keys(input.sourceExcerpts)) {
    if (!Object.hasOwn(input.values, fieldId) || input.values[fieldId] === null) {
      throw new CapabilityError("invalid", "來源摘錄沒有對應的數字欄位；沒有保存資料。");
    }
  }
  return { values, sourceExcerpts };
}

export function createCapabilityCatalog({ store, getCandidate, setCandidate, getScenarioCandidate, getActualCandidate, setActualCandidate, getActiveConversationId = () => null, listConversationIds = async () => [] }) {
  const sessionNotes = new Map();
  const householdMemberWrites = new Map();
  const householdMemberInclusionCandidates = new Map();
  const householdMemberRemovalCandidates = new Map();
  const goalCandidates = new Map();
  const reviewSummaryCandidates = new Map();
  const financialFactCandidates = new Map();
  const financialFactBatchCandidates = new Map();
  const financialItemCandidates = new Map();
  const financialItemBatchCandidates = new Map();
  const balanceObservationCandidates = new Map();
  const balanceObservationBatchCandidates = new Map();
  const projectionCandidates = new Map();
  let sessionDraft = null;

  function keepSessionCandidate(map, candidate, maximum = 100) {
    map.set(candidate.draftId, candidate);
    while (map.size > maximum) map.delete(map.keys().next().value);
  }

  function planningEnvelope(result, context, dataVersion = context.expectedRevisionId ?? null) {
    return {
      status: "ok", runId: context.runId, dataVersion, result,
      evidenceRefs: [], uiEvents: [], limitations: result?.limitations ?? [], retryable: false
    };
  }

  function throwPlanningStatus(result, message) {
    if (result?.status === "conflict") throw new CapabilityError("conflict", "計劃資料已有更新，請重新載入後再確認。", result);
    if (result?.status === "not_found") throw new CapabilityError("unavailable", "找不到這項目標或檢視記錄。", result);
    if (result?.status === "closed") throw new CapabilityError("conflict", "這次檢視已結束，不能再修改。", result);
    if (result?.status === "idempotency_conflict") throw new CapabilityError("conflict", "重覆操作的內容不一致；沒有新增資料。", result);
    if (result?.status === "invalid_state") throw new CapabilityError("invalid", "目前目標狀態與已保存目標不相符。", result);
    if (result?.status === "invalid_dependency_cycle") throw new CapabilityError("invalid", "目標依賴關係不能形成循環；沒有保存修訂。", result);
    if (result?.status !== "ok" && result?.status !== "unchanged") throw new CapabilityError("invalid", message, result);
  }

  function sessionDraftSummary() {
    if (!sessionDraft) return null;
    return {
      formId: sessionDraft.formId,
      status: sessionDraft.status,
      fieldCount: BUDGET_FORM.fields.length,
      answeredCount: sessionDraft.values.length,
      updatedAt: sessionDraft.updatedAt
    };
  }

  function matchingDraftSources(values, sources) {
    return Object.fromEntries(values.flatMap((field) => {
      const source = sources?.[field.fieldId];
      return source && source.certainty === field.certainty && source.amountCents === field.amountCents
        ? [[field.fieldId, { ...source }]]
        : [];
    }));
  }

  function saveSessionDraft(values, sources, status = "active") {
    sessionDraft = {
      formId: BUDGET_FORM.formId,
      values: values.map((value) => ({ ...value })),
      sourceByField: matchingDraftSources(values, sources),
      status,
      updatedAt: new Date().toISOString()
    };
    return sessionDraftSummary();
  }

  const definitions = Object.freeze({
    "canvas.add_session_note": {
      access: "session-write",
      confirmation: "explicit-user-intent",
      purpose: "只在用戶清楚要求保存或寫下筆記時，將其原句放到共享 Canvas",
      limits: ["查詢已保存資料、表達擔心或要求檢查記錄，不代表要求新增筆記", "只記錄用戶當前訊息中的原句", "只保留在本次工作階段，不寫入長期資料"],
      presentation: "session-note"
    },
    "canvas.list_session_notes": {
      access: "session-read",
      confirmation: "none",
      purpose: "讀取只存在於本次工作階段的 Canvas 會談筆記"
    },
    "canvas.get_session_note": {
      access: "session-read",
      confirmation: "explicit-user-action",
      purpose: "只在用戶要求整理指定筆記時提供該筆記文字作為資料候選來源"
    },
    "canvas.update_session_note": {
      access: "session-write",
      confirmation: "explicit-user-action",
      purpose: "按用戶明確操作修改本次工作階段的會談筆記"
    },
    "canvas.delete_session_note": {
      access: "session-write",
      confirmation: "explicit-user-action",
      purpose: "按用戶明確操作刪除本次工作階段的會談筆記"
    },
    "canvas.present_intake_form": {
      access: "read",
      confirmation: "none",
      purpose: "用戶要輸入每月收入、租金和常規開支，或收集月度分析資料時，顯示本機核准的家庭預算表格",
      limits: ["只適用於重複出現的每月收支，不適用於指定日期的現金餘額觀察", "單純查詢缺項時先用文字回答", "未有來源支持的欄位保持空白", "可引用本次對話中用戶曾提供的原句", "每輪只顯示一種輸入表格"],
      presentation: "intake-form"
    },
    "canvas.present_monthly_cashflow_form": {
      access: "read",
      confirmation: "none",
      purpose: "按用戶明確要求打開月度分類預算或實際盤點 Canvas；保存仍須逐項核對並明確確認",
      limits: ["預算按選定月份開始生效；實際只屬於選定月份", "空白分類不會改動亦不代表零", "預算和實際保持分開，逐分類比較", "每輪只顯示一種輸入表格", "不使用此表記錄指定日期的現金餘額"],
      presentation: "monthly-cashflow-form"
    },
    "cashflow.get_monthly_overview": {
      access: "read",
      confirmation: "none",
      purpose: "讀取指定月份已保存的分類預算和實際盤點",
      limits: ["逐分類比較，不把未記錄當作零", "不跨幣別加總", "算術差異不代表預算合適與否或財務健康"],
      presentation: "monthly-cashflow-overview"
    },
    "cashflow.capture_pending_expenses": {
      access: "confirmed-write", confirmation: "explicit-user-intent",
      purpose: "先保存已提供但尚未分清預算或實際的每月開支名稱和金額",
      limits: ["保留每項原名、金額、原句和明確幣別", "不推斷預算或實際", "待整理項目不納入收支計算", "不因資料不完整而略過已提供的金額"],
      presentation: "pending-monthly-cashflow-captures"
    },
    "cashflow.list_pending_expenses": {
      access: "read", confirmation: "none",
      purpose: "讀取仍待釐清的每月開支項目，供後續分類處理",
      limits: ["只讀取目前計劃的待整理資料", "不把待整理資料當作預算或實際", "不納入計算"],
      presentation: "pending-monthly-cashflow-captures"
    },
    "cashflow.open_expense_purpose_scope": {
      access: "session-write", confirmation: "explicit-user-intent",
      purpose: "把顧問要提出的預算／實際澄清問題綁定到選定待整理項目及版本",
      limits: ["只開啟當前對話的待整理項目", "不分類、不建立財務記錄、不改變計算"],
      presentation: "pending-monthly-cashflow-captures"
    },
    "cashflow.prepare_expense_purpose_followup": {
      access: "session-write", confirmation: "explicit-user-intent",
      purpose: "把下一則助手澄清問題關聯至仍未解決的用途範圍",
      limits: ["只關聯現存 scope", "不更改財務資料或授權保存"],
      presentation: "pending-monthly-cashflow-captures"
    },
    "cashflow.resolve_expense_purpose_scope": {
      access: "confirmed-write", confirmation: "explicit-user-intent",
      purpose: "按用戶跨輪回答把指定待整理支出存為預算或實際開支",
      limits: ["只操作同一對話有效 scope 內未過期的 capture ID／版本", "保留來源金額和原名稱", "預算與實際分開記錄", "未知幣別不保存為收支記錄", "每筆保存回條須經 Store reread 核實"],
      presentation: "monthly-cashflow-overview"
    },
    "cashflow.record_monthly_actual": {
      access: "confirmed-write", confirmation: "explicit-user-intent",
      purpose: "記錄已結束月份明確提供的單一分類整月實際支出",
      limits: ["只接受本輪直接陳述的整月金額", "不覆蓋現有實際記錄或更改預算"],
      presentation: "monthly-cashflow-overview"
    },
    "cashflow.record_monthly_budget_batch": {
      access: "confirmed-write",
      confirmation: "explicit-user-intent",
      purpose: "按用戶已提供的明確原句，直接記錄一組分類月度預算",
      limits: ["只記錄明確預算，不把實際開支或假設當預算", "每筆金額和分類都要能追溯至對話原文", "可從待整理項目轉成分類預算並原子標記來源已整理", "標準分類不貼切時保留獨立自訂標籤", "一次原子保存並保留更正歷史"],
      presentation: "monthly-cashflow-overview"
    },
    "canvas.present_actual_observation_form": {
      access: "read",
      confirmation: "none",
      purpose: "只在用戶要記錄指定日期現金餘額時，顯示本機核准的現金觀察表格",
      limits: ["不適用於每月收入、租金或常規開支分析", "與月度預算表格互斥；同一輪只可顯示一種輸入表格", "不預填用戶未提供的日期、金額或資料狀態", "保存須經獨立預覽和用戶確認"],
      presentation: "actual-observation-form"
    },
    "canvas.show_chart": {
      access: "read",
      confirmation: "none",
      purpose: "按用戶意圖顯示收支瀑布圖、支出拆解、方案比較或同一現金帳戶的日期走勢",
      limits: ["只顯示平台核准且有足夠來源資料的圖表", "金額和來源由平台重算；空白不當作零", "方案圖只讀取基於目前版本保存的方案", "現金走勢只顯示同一範圍和帳戶標籤的多個日期，不合併帳戶", "不保存或更改計劃資料"],
      presentation: "cashflow-chart"
    },
    "household.save_member_from_conversation": {
      access: "confirmed-write",
      confirmation: "explicit-user-intent",
      purpose: "模型判斷保存意圖清楚時，按當前原話直接保存一項本人子女或伴侶關係觀察；不要求每次在 Canvas 再確認",
      limits: ["只接受目前用戶訊息中清楚指向一位本人子女或伴侶的原句", "含糊、矛盾或可能是另一位既有成員時先詢問，不保存", "姓名、生日、規劃納入狀態和家庭完整性不會推斷", "保存不會改變財務計算"],
      presentation: "household-member-save"
    },
    "household.prepare_member_inclusion": {
      access: "draft-write",
      confirmation: "explicit-user-review",
      purpose: "按用戶對話準備更新一名已記錄成員是否納入目前計劃；保存前仍需核對",
      limits: ["每輪最多準備一項待核對改動"]
    },
    "household.commit_member_inclusion": {
      access: "confirmed-write",
      confirmation: "explicit-user-confirmation",
      purpose: "保存用戶明確選擇的成員規劃範圍狀態，不分配財務資料或更改計算"
    },
    "household.discard_member_inclusion": {
      access: "session-write",
      confirmation: "explicit-user-action",
      purpose: "取消尚未確認的成員規劃範圍候選"
    },
    "household.prepare_member_removal": {
      access: "draft-write",
      confirmation: "explicit-user-review",
      purpose: "按用戶對話準備移除一項已記錄家庭關係；保存前仍需核對",
      limits: ["每輪最多準備一項待核對改動"]
    },
    "household.commit_member_removal": {
      access: "confirmed-write",
      confirmation: "explicit-user-confirmation",
      purpose: "按用戶確認把一項關係記錄從新 Current revision 移除，並保留舊版本歷史"
    },
    "household.discard_member_removal": {
      access: "session-write",
      confirmation: "explicit-user-action",
      purpose: "按用戶操作取消尚未確認的關係記錄移除候選"
    },
    "intake.get_session_draft": {
      access: "session-read",
      confirmation: "none",
      purpose: "讀取目前 Canvas 預算表格或已暫留草稿的欄位狀態，並分清未保存草稿和已保存計劃資料"
    },
    "intake.pause_session_draft": {
      access: "session-write",
      confirmation: "explicit-user-action",
      purpose: "按用戶要求暫留未保存的表格資料，供目前工作階段稍後繼續"
    },
    "intake.resume_session_draft": {
      access: "session-read",
      confirmation: "explicit-user-action",
      purpose: "按用戶要求取回目前工作階段暫留的表格資料"
    },
    "intake.discard_session_draft": {
      access: "session-write",
      confirmation: "explicit-user-action",
      purpose: "按用戶明確確認丟棄目前工作階段未保存的表格草稿"
    },
    "intake.update_session_draft": {
      access: "draft-write",
      confirmation: "none",
      requires: ["active-budget-form"],
      purpose: "按用戶本次對話更正 Canvas 暫存表格，不保存計劃資料",
      limits: ["只更新目前開啟的核准表格草稿", "更正內容須有用戶訊息支持", "不保存計劃資料"],
      presentation: "intake-form-update"
    },
    "intake.save_conversation_facts": {
      access: "confirmed-write",
      confirmation: "explicit-user-intent",
      purpose: "把來源和月度口徑清楚的家庭預算事實記入本機計劃；不同的已存值不會被直接覆蓋",
      limits: ["只接受核准的家庭每月欄位和用戶原句來源；多欄引用只有在欄位、金額和分隔句明確時才會縮小至該欄原句", "拒絕有多個可能金額或來源不清的引用", "明確要求保存到計劃的新租金估算可直接記錄；單次假設仍留在草稿或情境", "同一句另有搬屋計劃時，仍可保存獨立而清楚的目前租金原句", "拒絕第三者資料及衝突覆寫", "成功保存後提供回條和撤回方式"],
      presentation: "fact-receipt"
    },
    "intake.undo_conversation_fact_save": {
      access: "confirmed-write",
      confirmation: "explicit-user-action",
      purpose: "只撤回最近一筆對話自動記錄，並且不覆蓋其後已更新的計劃版本"
    },
    "intake.validate_candidate": {
      access: "draft-write",
      confirmation: "none",
      purpose: "解析並驗證用戶剛提交的表格"
    },
    "finance.analyze_session_form": {
      access: "analysis",
      confirmation: "explicit-user-action",
      purpose: "以核准表格欄位執行只供本次工作階段的 deterministic 分析，不保存候選或結果"
    },
    "finance.compare_session_analysis_targets": {
      access: "analysis",
      confirmation: "none",
      requires: ["complete-session-analysis"],
      purpose: "以最近一次未保存的計劃試算，核對明確提供的每月儲蓄目標或一次性費用比例",
      limits: ["只用最新完成的工作階段試算及原話中的明確金額", "不判斷可用現金或負擔能力", "不保存資料或結果"],
      presentation: "session-analysis-comparison"
    },
    "intake.commit_budget": {
      access: "confirmed-write",
      confirmation: "explicit-user-confirmation",
      purpose: "保存用戶明確確認的每月規劃資料"
    },
    "finance.project_monthly_cashflow": {
      access: "analysis",
      confirmation: "none",
      purpose: "按已保存資料計算每月現金流餘額",
      limits: ["只計算目前本機計劃", "平台財務邏輯提供權威結果", "資料不足時回報缺項，不猜測缺失數字", "完成用戶要求的比較時，直接說明目前和新安排的餘額；後續核對改用 evidence.explain_current_cashflow"],
      presentation: "cashflow-evidence"
    },
    ...Object.fromEntries(FINANCIAL_TOOLKIT_PACKAGES.map((toolkit) => [toolkit.capabilityId, {
      access: "analysis",
      confirmation: "none",
      purpose: toolkit.summary,
      requiredFields: [...toolkit.required],
      limits: [...toolkit.limits, "只用可核對的用戶原話；不保存為 plan facts，對話逐字稿仍依本機既有政策保存"],
      presentation: "financial-toolkit-analysis"
    }])),
    "evidence.explain_current_cashflow": {
      access: "analysis",
      confirmation: "none",
      purpose: "讀取目前版本已保存的現金流試算和來源事實，回答用戶對這項既有試算的問題",
      limits: ["讀取目前版本已有試算，供用戶重看、核對金額和來源；不會重新計算", "用戶問哪些資料已記錄或缺少時，改用 planning.get_coverage", "沒有目前版本已保存試算時回報未有可解釋結果", "不保存或更改資料"],
      presentation: "cashflow-source-explanation"
    },
    "planning.get_scope": {
      access: "read", confirmation: "none", purpose: "讀取用戶明確記錄的計劃範圍和家庭成員清單狀態；未知仍保留未知",
      limits: ["不推斷家庭是否完整", "只列已記錄參與者及其納入狀態"], presentation: "scope-summary"
    },
    "planning.get_coverage": {
      access: "read", confirmation: "none", purpose: "顯示已定義的月度預算欄位覆蓋，以及金融項目和泛用財務事實的記錄盤點",
      limits: ["budgetCandidateInputCoverage 只檢查窄範圍表格的 required inputs，不代表金融政策已批准", "itemRecordInventory 只盤點有效 FinancialItem 及其相符餘額觀察／收支 Fact；沒有記錄不代表必需或欠缺", "只對比用戶提供的 validFrom／validTo；沒有欄位 freshness policy 時 freshnessStatus 必須是 not_assessed", "保存金額和來源請查閱 plan.get_revision", "未記錄不等於零", "金融項目數量不代表完整財務 profile", "泛用欄位未列入字典時標為 unregistered", "沒有 Goal 專屬或全面檢視 readiness policy 時狀態必須是 not_assessed", "不推算總資產或財務健康分數", "只讀本機計劃"], presentation: "coverage-summary"
    },
    "planning.get_goals": {
      access: "read", confirmation: "none", purpose: "讀取計劃的目標探索狀態和已確認保存的多個目標",
      limits: ["空清單不表示用戶說過目前沒有目標", "不從對話或記憶推斷已保存目標"], presentation: "goals-summary"
    },
    "planning.get_goal_history": {
      access: "read", confirmation: "none", purpose: "按 Goal ID 分頁讀取已確認的 GoalRevision 歷史",
      limits: ["只讀取目前 Plan 內同一 Goal 的正式版本", "按 revisionNumber 由新至舊排序，不讀取對話逐字稿"], presentation: "goal-history"
    },
    "planning.get_goal_review_history": {
      access: "read", confirmation: "none", purpose: "按 Goal ID 分頁讀取曾明確連結該目標的 ReviewSession 摘要脈絡",
      limits: ["只讀取目前 Plan 內明確連結該 Goal 的檢視", "只回傳已確認摘要中明確連結該 Goal 的決定和行動", "只在單一 Goal 的 goal_review 回傳該次已確認總結", "不載入逐字稿、不推斷真實進度或財務表現"], presentation: "goal-review-history"
    },
    "planning.update_goal_discovery_state": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "按用戶明確選擇更新 Plan 的目標探索狀態並追加 Plan revision",
      limits: ["不允許模型選擇 unrecorded", "goal_led 必須已有保存 Goal", "none_for_now 不可與 active Goal 並存"]
    },
    "goals.prepare": {
      access: "draft-write", confirmation: "none", purpose: "將用戶明確說出的持續方向整理成 session-only Goal 候選",
      limits: ["Goal 可選且每個 Plan 可有多個", "不自動填入未知時間、金額、優先度或分類", "候選未確認前不進 Plan、記憶或 Projection"], presentation: "goal-candidate"
    },
    "goals.confirm": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "只按用戶確認保存指定 Goal 候選並追加版本",
      limits: ["只接受平台簽發且未過期的候選 ID", "首個 Goal 與 goal_led 狀態在同一交易保存"]
    },
    "goals.revise": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "按用戶確認追加 GoalRevision，不覆寫舊版本",
      limits: ["必須提供目前 Goal revision ID 防止覆蓋", "目前 Goal 依賴關係必須無循環", "不同 Goal revision 不改寫舊 Projection"]
    },
    "reviews.start": {
      access: "confirmed-write", confirmation: "explicit-user-intent", purpose: "按用戶要求開始首次、定期、生活事件、目標或資料檢視",
      limits: ["ReviewSession 可沒有 Goal", "由可信上下文連結目前 Plan 與對話", "不要求固定週期"], presentation: "review-session"
    },
    "reviews.list": {
      access: "read", confirmation: "none", purpose: "按穩定游標分頁讀取本 Plan 已完成或進行中的 ReviewSession 及用戶確認摘要",
      limits: ["不載入或複製完整逐字稿", "未確認的摘要草稿不會出現", "續頁游標必須指向本 Plan 中相符的 ReviewSession"]
    },
    "reviews.compare_plan_data": {
      access: "read", confirmation: "none", purpose: "把指定已完成 ReviewSession 的結束 PlanRevision 與本 Plan 目前版本作唯讀比較",
      limits: ["比較 PlanRevision 固定的計劃欄位、legacy 預算、家庭範圍、通用 FinancialFacts、FinancialItem revisions、eligible BalanceObservations，以及按月份／分類固定的月度預算和實際記錄", "舊 PlanRevision 沒有相關快照時明確標示 unavailable", "不比較 Goal、ActionItem 或 ProjectionRun；不計算總額／差額，不評估 freshness、健康度或可行性"], presentation: "review-plan-revision-comparison"
    },
    "reviews.compare_progress": {
      access: "read", confirmation: "none", purpose: "比較已完成回訪明確連結的 Goals 和已保存 ActionItem 狀態歷程",
      limits: ["只比較基準 ReviewSession 明確連結的 Goal revisions；其他既有 Goal 只回數量並標示不在基準範圍", "Goal revision 和 ActionItem 變更均使用穩定 cursor 有界分頁", "只讀已保存 ActionItem 狀態，單項最多顯示 50 個事件；不推斷實際進展或完成情況", "同時間戳邊界不確定時標示 boundaryUncertain", "不計算金額、資本影響、可行性、財務健康或 freshness"], presentation: "review-progress-comparison"
    },
    "action_items.list": {
      access: "read", confirmation: "none", purpose: "按穩定游標分頁讀取跨回訪保存的用戶接受行動及目前狀態",
      limits: ["只包含用戶確認完成檢視摘要時接受的 next steps", "不把顧問建議或模型生成步驟當成用戶承諾", "沒有期限或目標連結時保留空值", "續頁游標必須指向本 Plan 中相符的 ActionItem"]
    },
    "action_items.update_status": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "按用戶在平台明確確認更新一項後續行動狀態",
      limits: ["必須比對目前版本時間避免覆蓋", "保留狀態變化歷程", "不更改 Goal 或財務資料"]
    },
    "reviews.link_context": {
      access: "confirmed-write", confirmation: "explicit-user-intent", purpose: "按用戶要求把目前對話、已選取的額外對話、Goal revisions 或實際檢視的 ProjectionRuns 連結到開啟中的 ReviewSession",
      limits: ["平台自動連結目前對話；額外對話只接受明確選取且屬於同一 Plan 的 ID", "Goal revision 和 ProjectionRun 必須屬於同一 Plan", "已完成檢視不能改寫"]
    },
    "reviews.prepare_summary": {
      access: "draft-write", confirmation: "none", purpose: "整理本次 ReviewSession 的摘要候選供用戶核對",
      limits: ["只記錄用戶確認的決定", "候選摘要維持 session-only，不複製逐字稿或 Plan Memory"], presentation: "review-summary-candidate"
    },
    "reviews.confirm_summary": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "只在用戶核對後結束 ReviewSession 並保存結構化摘要",
      limits: ["只接受平台簽發的摘要 draft ID", "完成後不可覆寫摘要，修正需在新的 ReviewSession 記錄"]
    },
    "reviews.cancel": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "按用戶確認取消開啟中的 ReviewSession",
      limits: ["不刪除已保存 Plan／Goal／財務資料"]
    },
    "financial_items.list": {
      access: "read", confirmation: "none", purpose: "讀取已保存的資產、負債、收入和支出項目及其目前分類版本",
      limits: ["只列明已記錄項目，不把未記錄解讀成零", "不合計或推斷總資產"]
    },
    "financial_items.prepare": {
      access: "confirmed-write", confirmation: "explicit-user-intent", purpose: "驗證並直接記錄由用戶提供的財務項目身份和分類",
      limits: ["只保留項目身份與分類，不代表已提供餘額", "平台驗證分類和項目引用，不要求用戶再核實一次"]
    },
    "financial_items.prepare_batch": {
      access: "confirmed-write", confirmation: "explicit-user-intent", purpose: "驗證並直接記錄一組由用戶提供的財務項目身份和分類",
      limits: ["只接受 1 至 10 筆項目身份與分類，不包含餘額或收支金額", "整組只產生一個 Plan revision 並作原子保存", "任何項目無效或引用不成立時整組均不保存"], presentation: "receipt"
    },
    "financial_items.confirm": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "只按用戶明確確認保存財務項目",
      limits: ["只接受平台簽發且未過期的候選", "保存後分類變更追加新版本"]
    },
    "financial_items.confirm_batch": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "只按用戶明確確認，以一個 Plan revision 原子保存整組財務項目身份",
      limits: ["只接受平台簽發且未過期的整組候選", "任何版本衝突時整組不保存", "每筆只建立項目身份與分類，不建立餘額或收支 Fact", "不得由 LLM 自行呼叫"]
    },
    "financial_facts.list": {
      access: "read", confirmation: "none", purpose: "讀取用戶提供並已記錄的通用財務資料及其資料狀態和有效期",
      limits: ["只顯示已保存的結構化資料", "欄位解讀只限目前窄範圍預算字典", "未登記欄位和所有 generic Fact 均不映射計算", "未知值保持未知，不以零代替", "不把來源或完整度等同真實性"]
    },
    "financial_facts.set_expense_total_purpose": {
      access: "confirmed-write", confirmation: "explicit-user-intent",
      purpose: "按用戶對上一個問題的回答，記錄已保存的未分類每月開支總額是預算還是平常實際開支",
      limits: ["不更改原有金額或拆分分類", "保留舊版本及修改回條"], presentation: "receipt"
    },
    "financial_facts.prepare": {
      access: "confirmed-write", confirmation: "explicit-user-intent", purpose: "驗證並直接記錄一筆由用戶提供的財務資料",
      limits: ["平台先驗證欄位格式、資料範圍和目前版本；不要求用戶另外核實數字", "未登記欄位保持未登記", "沒有計算映射的 generic Fact 不投入 Projection"] , presentation: "receipt"
    },
    "financial_facts.prepare_batch": {
      access: "confirmed-write", confirmation: "explicit-user-intent", purpose: "驗證並直接記錄一組由用戶提供的相關財務資料",
      limits: ["只接受 1 至 10 筆各自有效且範圍不重複的 Fact", "全面現況檢視可記錄已提供但幣別／日期／成員範圍未明的金額；未提供欄位保持 null", "未分類每月支出總額保持為獨立總額，不分派至類別或計算類別差額", "整組只產生一個 Plan revision 並作原子保存", "其中一項無效時整組均不保存", "未登記欄位維持未登記，Fact 不映射計算或 Projection"], presentation: "receipt"
    },
    "financial_facts.confirm": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "只按用戶明確確認保存一項通用財務資料",
      limits: ["只接受平台簽發且未過期的候選", "相同欄位範圍追加新值並標記現行舊值 superseded", "Plan revision 固定當時有效財務資料 ID"]
    },
    "financial_facts.confirm_batch": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "只按用戶明確確認，以一個 Plan revision 原子保存整組通用財務資料",
      limits: ["只接受平台簽發且未過期的整組候選", "任何變更衝突時整組不保存", "相同欄位範圍追加新值並標記現行舊值 superseded", "不得由 LLM 自行呼叫"]
    },
    "financial_facts.prepare_retire": {
      access: "draft-write", confirmation: "explicit-user-action", purpose: "按用戶在 Canvas 對一筆已保存 Fact 的明確操作，準備封存該資料",
      limits: ["只建立短期候選，不改動資料", "顯示原 Fact 和引用欄位供確認", "封存後歷史 PlanRevision 與 Projection 引用仍保留"], presentation: "financial-fact-retire-candidate"
    },
    "financial_facts.confirm_retire": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "只按用戶明確確認，將指定 Fact 從目前有效資料中封存",
      limits: ["只接受平台簽發且未過期的候選", "追加 PlanRevision 並保留 Fact 歷史", "不得由 LLM 自行呼叫"]
    },
    "financial_items.revise": {
      access: "confirmed-write", confirmation: "explicit-user-intent", purpose: "按用戶明確更正直接追加財務項目分類或狀態版本",
      limits: ["必須提供目前 item revision ID", "平台會拒絕過期版本", "舊 Projection 所引用的版本不會被改寫"]
    },
    "balance_observations.list": {
      access: "read", confirmation: "none", purpose: "讀取指定資產或負債的日期餘額觀察與更正鏈",
      limits: ["觀察值不代表期間回報", "不自動跨項目或跨幣別合計"]
    },
    "balance_observations.prepare": {
      access: "confirmed-write", confirmation: "explicit-user-intent", purpose: "驗證並直接記錄一筆連結至指定資產或負債的日期餘額",
      limits: ["平台檢查項目、日期、幣別和格式，不要求用戶另行核實數字", "更正及未變觀察追加紀錄，不覆寫歷史"]
    },
    "balance_observations.prepare_batch": {
      access: "confirmed-write", confirmation: "explicit-user-intent", purpose: "驗證並直接記錄一組已保存資產／負債的日期餘額",
      limits: ["只接受 1 至 10 筆各自有明確日期、幣別和金額的新增觀察", "每項 FinancialItem 在一組中只可出現一次", "整組只產生一個 Plan revision 並作原子保存", "修正或未變觀察仍使用單筆工具"], presentation: "receipt"
    },
    "balance_observations.confirm": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "只按用戶明確確認保存日期餘額觀察",
      limits: ["候選必須仍對應同一 Plan 和 FinancialItem revision"]
    },
    "balance_observations.confirm_batch": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "只按用戶明確確認，以一個 Plan revision 原子保存整組日期餘額觀察",
      limits: ["只接受平台簽發且未過期的整組候選", "任何資料版本衝突或無效時整組不保存", "批次只接受新增 reported observation，不覆寫或更正歷史", "不得由 LLM 自行呼叫"]
    },
    "projection.list": {
      access: "read", confirmation: "none", purpose: "按穩定游標分頁讀取已保存的不可變 ProjectionRuns 及其資料覆蓋與金融政策狀態",
      limits: ["不把條件式投影表達為承諾或保證", "未批准政策不會輸出權威資本數字", "續頁游標必須指向本 Plan 中相符的 ProjectionRun"]
    },
    "projection.prepare": {
      access: "draft-write", confirmation: "explicit-user-review", purpose: "準備一個固定 Plan、Goal、財務資料版本和月份範圍的 Projection 候選",
      limits: ["只接受已保存的 Goal revision 和用戶提供假設", "來源對話會供 ReviewSession 關聯判斷，不寫入財務計算", "政策未經批准時計算結果維持 insufficient"]
    },
    "projection.confirm": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "按用戶確認保存本次 ProjectionRun vintage，並在來源對話只屬一個開啟 ReviewSession 時一併連結",
      limits: ["資料版本在核對後有改動便拒絕保存", "多個符合的 ReviewSession 不作猜測", "每次新假設另存為新 run"]
    },
    "plan.get_summary": {
      access: "read", confirmation: "none", purpose: "讀取計劃版本和資料數量摘要，不暴露原始儲存內容",
      presentation: "plan-summary"
    },
    "plan.get_assets_liabilities": {
      access: "read", confirmation: "none", purpose: "列出已保存的資產／負債金融項目、目前分類版本及其日期餘額觀察，也顯示舊版 P05 現金觀察",
      limits: ["項目清單不代表完整資產負債表", "不把未記錄解讀成零", "不自動合計項目或跨幣別換算", "不把月度供款當負債本金"], presentation: "assets-liabilities-summary"
    },
    "plan.get_revision": {
      access: "read", confirmation: "none", purpose: "讀取指定或目前版本的已保存金額、確定或估算狀態、來源摘要和保存回條",
      presentation: "revision-summary"
    },
    "evidence.trace_item": {
      access: "read", confirmation: "none", purpose: "按識別碼查找一項本機資料的有限來源軌跡，包括 Goal／revision、回訪、後續行動及 Projection",
      limits: ["只接受一個已知識別碼，不提供原始資料庫或任意查詢", "ReviewSession 只回傳結構化記錄和已確認摘要，不回傳對話逐字稿"], presentation: "evidence-trace"
    },
    "evidence.list_assumptions": {
      access: "read", confirmation: "none", purpose: "列出現行財務計算規則及明確限制",
      presentation: "assumption-list"
    },
    "intake.get_form_schema": {
      access: "read", confirmation: "none", purpose: "讀取平台核准的固定表格欄位和限制",
      limits: ["模型不可建立或更改欄位"], presentation: "form-schema"
    },
    "intake.submit_candidate": {
      access: "draft-write", confirmation: "explicit-user-review", requires: ["active-budget-form"], purpose: "驗證用戶提交的核准表格並建立短期候選，不保存計劃",
      limits: ["只接受固定家庭預算欄位", "候選需用戶在 Canvas 確認才可保存", "每輪最多準備一項待核對改動"], presentation: "form-candidate"
    },
    "finance.project_scenario": {
      access: "analysis", confirmation: "none", purpose: "以平台固定計算規則試算單一暫存方案",
      limits: ["不保存方案", "每個方案最多更改租金或育兒教育費各一項"], presentation: "scenario-comparison"
    },
    "finance.compare_scenarios": {
      access: "analysis", confirmation: "none", purpose: "以同一 Current 版本確定性比較最多三個暫存方案",
      limits: ["不保存方案", "缺少輸入時照實標示"], presentation: "scenario-comparison"
    },
    "plan.prepare_revision": {
      access: "draft-write", confirmation: "explicit-user-confirmation", requires: ["active-budget-form"], purpose: "舊版相容入口；目前表格提交由平台直接記錄，不供助手建立二次確認候選",
      limits: ["每輪最多準備一項待核對改動"],
      presentation: "revision-candidate"
    },
    "plan.publish_revision": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "用戶在 Canvas 確認後才把版本候選發布為新 Current",
      presentation: "receipt"
    },
    "comparison.review": {
      access: "read", confirmation: "none", purpose: "查看已保存方案的確定性比較證據",
      presentation: "scenario-review"
    },
    "comparison.adopt": {
      access: "confirmed-write", confirmation: "explicit-user-confirmation", purpose: "用戶明確確認後將已保存方案設為新的 Current 版本",
      presentation: "receipt"
    },
    "actuals.prepare_observation": {
      access: "draft-write", confirmation: "explicit-user-confirmation", purpose: "舊版候選相容入口；新輸入使用 actuals.record_observation 直接記錄",
      limits: ["不推算收益或總資產", "不得收集戶口號碼或卡號"], presentation: "actual-observation-candidate"
    },
    "actuals.correct_observation": {
      access: "draft-write", confirmation: "explicit-user-confirmation", purpose: "舊版候選相容入口；新更正使用 actuals.record_observation 直接記錄",
      limits: ["保留原觀察歷史"], presentation: "actual-observation-candidate"
    },
    "canvas.show_note": {
      access: "session-read", confirmation: "explicit-user-action", purpose: "在 Canvas 顯示用戶指定的本次會談筆記",
      presentation: "session-note"
    },
    "canvas.show_receipt": {
      access: "read", confirmation: "explicit-user-action", purpose: "在 Canvas 顯示用戶指定的本機保存回條",
      presentation: "receipt"
    },
    "finance.compare_monthly_cashflow": {
      access: "analysis",
      confirmation: "none",
      purpose: "以固定 Current 版本預覽一項或多項核准的月度方案變化"
    },
    "plan.confirm_scope": {
      access: "confirmed-write",
      confirmation: "explicit-user-confirmation",
      purpose: "按用戶選擇記錄計劃範圍是否部分或已確認"
    },
    "household.confirm_completeness": {
      access: "confirmed-write",
      confirmation: "explicit-user-confirmation",
      purpose: "只按用戶明確選擇記錄家庭成員清單是否部分或已列全；不改計劃納入、資料完整性或財務計算"
    },
    "plan.save_scenario": {
      access: "confirmed-write",
      confirmation: "explicit-user-confirmation",
      purpose: "保存用戶已核對的 A/B 方案草稿"
    },
    "plan.adopt_scenario": {
      access: "confirmed-write",
      confirmation: "explicit-user-confirmation",
      purpose: "按明確確認將方案變化寫入新的 Current revision"
    },
    "actuals.record_observation": {
      access: "confirmed-write",
      confirmation: "explicit-user-intent",
      purpose: "按用戶清楚提供的日期、單一範圍和金額，直接記錄一筆現金餘額觀察；不改計劃或推導收益"
    }
  });

  function listTools() {
    return Object.entries(definitions).filter(([id]) => id !== "cashflow.record_monthly_actual" ||
      (process.env.NORTHSTAR_ADVISOR_ANSWER === "1" && expensePurposeScopeV2Enabled())).filter(([id]) => expensePurposeScopeV2Enabled() || ![
      "cashflow.open_expense_purpose_scope", "cashflow.prepare_expense_purpose_followup", "cashflow.resolve_expense_purpose_scope"
    ].includes(id)).map(([id, definition]) => ({
      id,
      purpose: definition.purpose,
      description: MODEL_TOOL_BY_ID.get(id)?.description ?? definition.purpose,
      inputSchema: MODEL_TOOL_BY_ID.has(id) ? structuredClone(MODEL_TOOL_BY_ID.get(id).parameters) : null,
      access: definition.access,
      confirmation: definition.confirmation,
      requires: definition.requires ?? [],
      requiredFields: definition.requiredFields ?? [],
      limits: definition.limits ?? [],
      presentation: definition.presentation ?? "platform-managed"
    }));
  }

  async function execute(capabilityId, input, context) {
    if (capabilityId === "cashflow.record_monthly_actual" &&
        (process.env.NORTHSTAR_ADVISOR_ANSWER !== "1" || !expensePurposeScopeV2Enabled())) {
      throw new CapabilityError("unavailable", "直接記錄整月實際支出尚未開啟。");
    }
    if (!expensePurposeScopeV2Enabled() && ["cashflow.open_expense_purpose_scope", "cashflow.prepare_expense_purpose_followup", "cashflow.resolve_expense_purpose_scope"].includes(capabilityId)) {
      throw new CapabilityError("unavailable", "每月開支用途澄清新路徑目前已停用。 ");
    }
    if (!definitions[capabilityId]) {
      throw new CapabilityError("unavailable", "要求的顧問功能目前未提供。");
    }
    if (!context || typeof context.planId !== "string" || !/^(?:plan-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|plan-local-default)$/u.test(context.planId) || !context.runId) {
      throw new CapabilityError("invalid", "本次工作環境未通過驗證。");
    }
    if (capabilityId === "financial_facts.prepare" && isRecord(input)) {
      input = { ...input, certainty: input.certainty ?? (input.value === null ? "unknown" : "estimate") };
    } else if (capabilityId === "financial_facts.prepare_batch" && isRecord(input) && Array.isArray(input.facts)) {
      input = { ...input, facts: input.facts.map((fact) => isRecord(fact)
        ? { ...fact, certainty: fact.certainty ?? (fact.value === null ? "unknown" : "estimate") }
        : fact) };
    } else if (capabilityId === "balance_observations.prepare" && isRecord(input)) {
      input = { ...input, precision: input.precision ?? "rounded", certainty: input.certainty ?? "estimate" };
    } else if (capabilityId === "balance_observations.prepare_batch" && isRecord(input) && Array.isArray(input.observations)) {
      input = { ...input, observations: input.observations.map((observation) => isRecord(observation)
        ? { ...observation, precision: observation.precision ?? "rounded", certainty: observation.certainty ?? "estimate" }
        : observation) };
    }
    if (context.userConfirmed !== true &&
        ["intake.save_conversation_facts", "household.save_member_from_conversation", "actuals.record_observation", "cashflow.record_monthly_budget_batch", "cashflow.capture_pending_expenses", "cashflow.resolve_expense_purpose_scope"].includes(capabilityId) &&
        explicitlyDeclinesPlanSave(context.currentUserText)) {
      throw new CapabilityError("invalid", "按照你的要求，資料只供今次使用，沒有保存到計劃。", {
        reason: "user_declined_persistence"
      });
    }

    if (["planning.get_goals", "planning.get_goal_history", "planning.get_goal_review_history", "reviews.list", "reviews.compare_plan_data", "reviews.compare_progress", "action_items.list"].includes(capabilityId)) {
      if (!isRecord(input)) throw new CapabilityError("invalid", "規劃資料查詢格式不正確。");
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      const planning = snapshot.planning;
      if (capabilityId === "planning.get_goals") {
        if (Object.keys(input).length) throw new CapabilityError("invalid", "目標查詢不接受其他輸入。");
        return planningEnvelope({
          type: "goals-summary",
          goalDiscoveryState: snapshot.plan.goalDiscoveryState,
          goalDiscoveryStateUpdatedAt: snapshot.plan.goalDiscoveryStateUpdatedAt,
          goals: planning.goals.map((goal) => ({
            ...goal,
            currentRevision: planning.goalRevisions.find((revision) => revision.goalRevisionId === goal.currentRevisionId) ?? null
          })),
          readOnly: true
        }, context, snapshot.plan.activeRevisionId);
      }
      if (capabilityId === "planning.get_goal_history") {
        if (Object.keys(input).some((key) => !["goalId", "limit", "beforeRevisionNumber"].includes(key)) ||
            typeof input.goalId !== "string" || input.goalId.length < 1 || input.goalId.length > 160 ||
            (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 50)) ||
            (input.beforeRevisionNumber !== undefined && (!Number.isInteger(input.beforeRevisionNumber) || input.beforeRevisionNumber < 1))) {
          throw new CapabilityError("invalid", "目標版本查詢格式不正確。");
        }
        const goal = planning.goals.find((item) => item.goalId === input.goalId);
        if (!goal) throw new CapabilityError("unavailable", "找不到這項本機目標。");
        const allRevisions = planning.goalRevisions
          .filter((revision) => revision.goalId === goal.goalId)
          .sort((left, right) => right.revisionNumber - left.revisionNumber);
        const eligible = input.beforeRevisionNumber === undefined
          ? allRevisions
          : allRevisions.filter((revision) => revision.revisionNumber < input.beforeRevisionNumber);
        const limit = input.limit ?? 10;
        const revisions = eligible.slice(0, limit);
        const hasMore = eligible.length > revisions.length;
        return planningEnvelope({
          type: "goal-history",
          goal: { ...goal, currentRevision: planning.goalRevisions.find((item) => item.goalRevisionId === goal.currentRevisionId) ?? null },
          revisions,
          page: { limit, hasMore, nextBeforeRevisionNumber: hasMore ? revisions.at(-1).revisionNumber : null },
          readOnly: true
        }, context, snapshot.plan.activeRevisionId);
      }
      if (capabilityId === "planning.get_goal_review_history") {
        if (Object.keys(input).some((key) => !["goalId", "limit", "beforeStartedAt", "beforeReviewSessionId"].includes(key)) ||
            typeof input.goalId !== "string" || input.goalId.length < 1 || input.goalId.length > 160 ||
            (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 50)) ||
            ((input.beforeStartedAt === undefined) !== (input.beforeReviewSessionId === undefined)) ||
            (input.beforeStartedAt !== undefined && (typeof input.beforeStartedAt !== "string" || input.beforeStartedAt.length > 40)) ||
            (input.beforeReviewSessionId !== undefined && (typeof input.beforeReviewSessionId !== "string" || input.beforeReviewSessionId.length < 1 || input.beforeReviewSessionId.length > 160))) {
          throw new CapabilityError("invalid", "目標回訪歷史查詢格式不正確。");
        }
        const goal = planning.goals.find((item) => item.goalId === input.goalId);
        if (!goal) throw new CapabilityError("unavailable", "找不到這項本機目標。");
        const revisionsById = new Map(planning.goalRevisions.map((revision) => [revision.goalRevisionId, revision]));
        const relatedSessions = planning.reviewSessions
          .filter((session) => session.goalRevisionRefs.some((ref) => ref.goalId === goal.goalId))
          .sort((left, right) => right.startedAt.localeCompare(left.startedAt) ||
            (left.reviewSessionId === right.reviewSessionId ? 0 : left.reviewSessionId < right.reviewSessionId ? 1 : -1));
        let eligibleSessions = relatedSessions;
        if (input.beforeReviewSessionId !== undefined) {
          const cursorSession = relatedSessions.find((session) => session.reviewSessionId === input.beforeReviewSessionId);
          if (!cursorSession || cursorSession.startedAt !== input.beforeStartedAt) {
            throw new CapabilityError("invalid", "目標回訪歷史游標與本計劃資料不符。");
          }
          eligibleSessions = relatedSessions.filter((session) =>
            session.startedAt < input.beforeStartedAt ||
            (session.startedAt === input.beforeStartedAt && session.reviewSessionId < input.beforeReviewSessionId));
        }
        const limit = input.limit ?? 10;
        const pageSessions = eligibleSessions.slice(0, limit);
        const hasMore = eligibleSessions.length > pageSessions.length;
        const actionItemsByReview = new Map();
        for (const item of planning.actionItems) {
          if (item.goalIds.includes(goal.goalId)) {
            const items = actionItemsByReview.get(item.reviewSessionId) ?? [];
            items.push(item);
            actionItemsByReview.set(item.reviewSessionId, items);
          }
        }
        const sessions = pageSessions.map((session) => {
          const goalRevisionRefs = session.goalRevisionRefs
            .filter((ref) => ref.goalId === goal.goalId)
            .map((ref) => revisionsById.get(ref.goalRevisionId))
            .filter((revision) => revision?.goalId === goal.goalId)
            .sort((left, right) => left.revisionNumber - right.revisionNumber);
          const decisions = (session.summary?.confirmedDecisions ?? []).filter((decision) => decision.goalIds.includes(goal.goalId));
          const actions = (actionItemsByReview.get(session.reviewSessionId) ?? [])
            .sort((left, right) => left.createdAt.localeCompare(right.createdAt) ||
              (left.actionItemId === right.actionItemId ? 0 : left.actionItemId < right.actionItemId ? -1 : 1));
          const linkedProjectionIds = new Set(session.projectionRunIds);
          const projectionRuns = planning.projectionRuns
            .filter((run) => linkedProjectionIds.has(run.projectionRunId) && run.goalRevisionRefs.some((ref) => ref.goalId === goal.goalId))
            .sort((left, right) => left.generatedAt.localeCompare(right.generatedAt) ||
              (left.projectionRunId === right.projectionRunId ? 0 : left.projectionRunId < right.projectionRunId ? -1 : 1));
          const linkedGoalIds = new Set(session.goalRevisionRefs.map((ref) => ref.goalId));
          const confirmedGoalReviewOverview = session.kind === "goal_review" && session.status === "completed" &&
            linkedGoalIds.size === 1 && linkedGoalIds.has(goal.goalId) &&
            typeof session.summary?.overview === "string" && typeof session.summary?.confirmedAt === "string"
            ? { text: session.summary.overview, confirmedAt: session.summary.confirmedAt }
            : null;
          return {
            reviewSession: {
              reviewSessionId: session.reviewSessionId, kind: session.kind, status: session.status,
              startedAt: session.startedAt, completedAt: session.completedAt
            },
            confirmedGoalReviewOverview,
            goalRevisions: goalRevisionRefs.slice(0, 10).map((revision) => ({
              goalRevisionId: revision.goalRevisionId, revisionNumber: revision.revisionNumber,
              description: revision.description, category: revision.category, status: revision.status,
              priority: revision.priority, targetPeriod: revision.targetPeriod, confirmedAt: revision.confirmedAt
            })),
            goalRevisionsTotal: goalRevisionRefs.length,
            confirmedDecisions: decisions.slice(0, 10).map(({ text, confirmedAt, projectionRunId }) => ({ text, confirmedAt, projectionRunId })),
            confirmedDecisionsTotal: decisions.length,
            acceptedActions: actions.slice(0, 10).map(({ text, status, createdAt, updatedAt }) => ({
              text, currentStatus: status, createdAt, statusLastChangedAt: updatedAt
            })),
            acceptedActionsTotal: actions.length,
            projectionRuns: projectionRuns.slice(0, 10).map(({ projectionRunId, variant, status, generatedAt, calcPolicyReviewStatus }) => ({
              projectionRunId, variant, status, generatedAt, calcPolicyReviewStatus
            })),
            projectionRunsTotal: projectionRuns.length
          };
        });
        const lastSession = pageSessions.at(-1) ?? null;
        const currentRevision = revisionsById.get(goal.currentRevisionId) ?? null;
        return planningEnvelope({
          type: "goal-review-history",
          goal: currentRevision ? { goalId: goal.goalId, currentRevision: {
            goalRevisionId: currentRevision.goalRevisionId, revisionNumber: currentRevision.revisionNumber,
            description: currentRevision.description, category: currentRevision.category, status: currentRevision.status
          } } : { goalId: goal.goalId, currentRevision: null },
          sessions,
          page: {
            limit, hasMore,
            nextCursor: hasMore && lastSession
              ? { beforeStartedAt: lastSession.startedAt, beforeReviewSessionId: lastSession.reviewSessionId }
              : null
          },
          readOnly: true,
          transcriptIncluded: false
        }, context, snapshot.plan.activeRevisionId);
      }
      if (capabilityId === "reviews.compare_plan_data") {
        if (Object.keys(input).some((key) => key !== "reviewSessionId") || typeof input.reviewSessionId !== "string" ||
            input.reviewSessionId.length < 1 || input.reviewSessionId.length > 160) {
          throw new CapabilityError("invalid", "回訪版本比較格式不正確。");
        }
        const reviewSession = planning.reviewSessions.find((item) => item.reviewSessionId === input.reviewSessionId);
        if (!reviewSession) throw new CapabilityError("unavailable", "找不到這次已保存的回訪記錄。");
        if (reviewSession.status !== "completed" || !reviewSession.summary) {
          throw new CapabilityError("unavailable", "只能以已完成並保存摘要的回訪作比較起點。");
        }
        const baselineRevision = reviewSession.endRevisionId ? await store.getRevision(reviewSession.endRevisionId) : null;
        const currentRevision = snapshot.plan.activeRevisionId ? await store.getRevision(snapshot.plan.activeRevisionId) : null;
        const comparison = comparePlanRevisionData({
          baselineRevision,
          currentRevision,
          financialFacts: planning.financialFacts,
          financialItemRevisions: planning.financialItemRevisions,
          balanceObservations: planning.balanceObservations,
          monthlyCashflowRecords: planning.monthlyCashflowRecords
        });
        return planningEnvelope({
          ...presentFinancialEvidence(comparison),
          baselineReviewSession: {
            reviewSessionId: reviewSession.reviewSessionId,
            kind: reviewSession.kind,
            completedAt: reviewSession.completedAt,
            endRevisionId: reviewSession.endRevisionId
          }
        }, context, snapshot.plan.activeRevisionId);
      }
      if (capabilityId === "reviews.compare_progress") {
        if (Object.keys(input).some((key) => !["reviewSessionId", "goalLimit", "beforeGoalId", "limit", "beforeCreatedAt", "beforeActionItemId"].includes(key)) ||
            typeof input.reviewSessionId !== "string" || input.reviewSessionId.length < 1 || input.reviewSessionId.length > 160 ||
            (input.goalLimit !== undefined && (!Number.isInteger(input.goalLimit) || input.goalLimit < 1 || input.goalLimit > 50)) ||
            (input.beforeGoalId !== undefined && (typeof input.beforeGoalId !== "string" || input.beforeGoalId.length < 1 || input.beforeGoalId.length > 160)) ||
            (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100)) ||
            ((input.beforeCreatedAt === undefined) !== (input.beforeActionItemId === undefined)) ||
            (input.beforeCreatedAt !== undefined && (typeof input.beforeCreatedAt !== "string" || input.beforeCreatedAt.length > 40)) ||
            (input.beforeActionItemId !== undefined && (typeof input.beforeActionItemId !== "string" || input.beforeActionItemId.length < 1 || input.beforeActionItemId.length > 160))) {
          throw new CapabilityError("invalid", "回訪目標與行動比較格式不正確。");
        }
        const reviewSession = planning.reviewSessions.find((item) => item.reviewSessionId === input.reviewSessionId);
        if (!reviewSession) throw new CapabilityError("unavailable", "找不到這次已保存的回訪記錄。");
        if (reviewSession.status !== "completed" || !reviewSession.summary) {
          throw new CapabilityError("unavailable", "只能以已完成並保存摘要的回訪作比較起點。");
        }
        const comparison = compareReviewProgress({
          baselineReview: reviewSession,
          goals: planning.goals,
          goalRevisions: planning.goalRevisions,
          actionItems: planning.actionItems,
          limit: input.limit ?? 50,
          goalLimit: input.goalLimit ?? 25,
          beforeGoalId: input.beforeGoalId,
          beforeCreatedAt: input.beforeCreatedAt,
          beforeActionItemId: input.beforeActionItemId
        });
        if (comparison.comparisonStatus !== "compared") throw new CapabilityError("unavailable", "無法還原這次回訪的目標和行動基準。");
        if (!comparison.goals?.page?.cursorValid) throw new CapabilityError("invalid", "目標比較游標必須指向這次比較中的 Goal。");
        if (!comparison.actions?.page?.cursorValid) throw new CapabilityError("invalid", "回訪比較游標必須指向同一計劃中符合本次比較的行動記錄。");
        delete comparison.goals.page.cursorValid;
        delete comparison.actions.page.cursorValid;
        return planningEnvelope({
          ...comparison,
          baselineReviewSession: {
            reviewSessionId: reviewSession.reviewSessionId,
            kind: reviewSession.kind,
            completedAt: reviewSession.completedAt
          }
        }, context, snapshot.plan.activeRevisionId);
      }
      if (capabilityId === "action_items.list") {
        if (Object.keys(input).some((key) => !["limit", "beforeCreatedAt", "beforeActionItemId"].includes(key)) ||
            (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100)) ||
            ((input.beforeCreatedAt === undefined) !== (input.beforeActionItemId === undefined)) ||
            (input.beforeCreatedAt !== undefined && (typeof input.beforeCreatedAt !== "string" || input.beforeCreatedAt.length > 40)) ||
            (input.beforeActionItemId !== undefined && (typeof input.beforeActionItemId !== "string" || input.beforeActionItemId.length < 1 || input.beforeActionItemId.length > 160))) {
          throw new CapabilityError("invalid", "後續行動查詢格式不正確。");
        }
        const limit = input.limit ?? 50;
        const allItems = [...planning.actionItems]
          .sort((left, right) => right.createdAt.localeCompare(left.createdAt) ||
            (left.actionItemId === right.actionItemId ? 0 : left.actionItemId < right.actionItemId ? 1 : -1));
        let eligibleItems = allItems;
        if (input.beforeActionItemId !== undefined) {
          const cursorItem = allItems.find((item) => item.actionItemId === input.beforeActionItemId);
          if (!cursorItem || cursorItem.createdAt !== input.beforeCreatedAt) {
            throw new CapabilityError("invalid", "後續行動游標與本計劃資料不符。");
          }
          eligibleItems = allItems.filter((item) =>
            item.createdAt < input.beforeCreatedAt ||
            (item.createdAt === input.beforeCreatedAt && item.actionItemId < input.beforeActionItemId));
        }
        const pageItems = eligibleItems.slice(0, limit);
        const hasMore = eligibleItems.length > pageItems.length;
        const items = pageItems.map((item) => ({ ...item }));
        const lastItem = items.at(-1) ?? null;
        return planningEnvelope({
          type: "action-item-list", items, itemCount: planning.actionItems.length,
          page: {
            limit, hasMore,
            nextCursor: hasMore && lastItem
              ? { beforeCreatedAt: lastItem.createdAt, beforeActionItemId: lastItem.actionItemId }
              : null
          },
          readOnly: true
        }, context, snapshot.plan.activeRevisionId);
      }
      if (Object.keys(input).some((key) => !["limit", "beforeStartedAt", "beforeReviewSessionId"].includes(key)) ||
          (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 50)) ||
          ((input.beforeStartedAt === undefined) !== (input.beforeReviewSessionId === undefined)) ||
          (input.beforeStartedAt !== undefined && (typeof input.beforeStartedAt !== "string" || input.beforeStartedAt.length > 40)) ||
          (input.beforeReviewSessionId !== undefined && (typeof input.beforeReviewSessionId !== "string" || input.beforeReviewSessionId.length < 1 || input.beforeReviewSessionId.length > 160))) {
        throw new CapabilityError("invalid", "檢視記錄查詢格式不正確。");
      }
      const allSessions = [...planning.reviewSessions]
        .sort((left, right) => right.startedAt.localeCompare(left.startedAt) ||
          (left.reviewSessionId === right.reviewSessionId ? 0 : left.reviewSessionId < right.reviewSessionId ? 1 : -1));
      let eligibleSessions = allSessions;
      if (input.beforeReviewSessionId !== undefined) {
        const cursorSession = allSessions.find((session) => session.reviewSessionId === input.beforeReviewSessionId);
        if (!cursorSession || cursorSession.startedAt !== input.beforeStartedAt) {
          throw new CapabilityError("invalid", "檢視記錄游標與本計劃資料不符。");
        }
        eligibleSessions = allSessions.filter((session) =>
          session.startedAt < input.beforeStartedAt ||
          (session.startedAt === input.beforeStartedAt && session.reviewSessionId < input.beforeReviewSessionId));
      }
      const limit = input.limit ?? 10;
      const pageSessions = eligibleSessions.slice(0, limit);
      const hasMore = eligibleSessions.length > pageSessions.length;
      const sessions = pageSessions
        .map((reviewSession) => ({ ...reviewSession }));
      const lastSession = sessions.at(-1) ?? null;
      return planningEnvelope({
        type: "review-session-list", sessions,
        page: {
          limit, hasMore,
          nextCursor: hasMore && lastSession
            ? { beforeStartedAt: lastSession.startedAt, beforeReviewSessionId: lastSession.reviewSessionId }
            : null
        },
        readOnly: true
      }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "planning.update_goal_discovery_state") {
      if (!hasExactKeys(input, ["state"]) || !["not_discussed", "exploring", "none_for_now", "goal_led"].includes(input.state)) {
        throw new CapabilityError("invalid", "請選擇有效的目標探索狀態。");
      }
      if (context.userConfirmed !== true) throw new CapabilityError("invalid", "更新目標探索狀態前需要用戶明確確認。");
      const snapshot = await store.getSnapshot();
      const payloadHash = planningPayloadHash({ state: input.state, expectedRevisionId: snapshot.plan.activeRevisionId });
      const saved = await store.setGoalDiscoveryState({
        nextState: input.state,
        expectedRevisionId: snapshot.plan.activeRevisionId,
        idempotencyKey: context.idempotencyKey ?? "goal-state:" + context.runId,
        payloadHash
      });
      throwPlanningStatus(saved, "目標狀態未能保存。");
      return planningEnvelope({ type: "goal-discovery-state-save", ...saved }, context, saved.revisionId);
    }

    if (capabilityId === "goals.prepare") {
      if (!validGoalContentInput(input, { create: true })) throw new CapabilityError("invalid", "目標內容未符合平台資料格式；沒有保存資料。");
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      const conversationId = getActiveConversationId();
      const draftId = "goal-draft-" + randomUUID();
      const candidate = {
        draftId, kind: "create", planId: context.planId, expectedRevisionId: snapshot.plan.activeRevisionId,
        conversationId, input: structuredClone(input), expiresAt: Date.now() + 15 * 60 * 1000
      };
      keepSessionCandidate(goalCandidates, candidate);
      return planningEnvelope({
        type: "goal-candidate", status: "pending_confirmation", draftId, expiresAt: candidate.expiresAt,
        goal: structuredClone(input), unknownDetails: [
          input.category === null ? "category" : null,
          input.priority === null ? "priority" : null,
          input.targetPeriod === null ? "targetPeriod" : null,
          input.financialTarget === null ? "financialTarget" : null
        ].filter(Boolean), persisted: false
      }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "goals.confirm") {
      if (!hasExactKeys(input, ["draftId"]) || typeof input.draftId !== "string" || context.userConfirmed !== true) {
        throw new CapabilityError("invalid", "只可在用戶確認目標草稿後保存。");
      }
      const candidate = goalCandidates.get(input.draftId);
      if (!candidate || candidate.kind !== "create" || candidate.planId !== context.planId || candidate.expiresAt < Date.now()) {
        goalCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認目標草稿已失效，請重新整理。");
      }
      const saved = await store.createGoal({
        input: candidate.input, expectedRevisionId: candidate.expectedRevisionId,
        idempotencyKey: "goal-confirm:" + candidate.draftId,
        payloadHash: planningPayloadHash(candidate.input), conversationId: candidate.conversationId
      });
      goalCandidates.delete(input.draftId);
      throwPlanningStatus(saved, "目標未能保存。");
      return planningEnvelope({ type: "goal-save", ...saved }, context, saved.planRevisionId ?? null);
    }

    if (capabilityId === "goals.revise") {
      if (hasExactKeys(input, ["draftId"])) {
        if (typeof input.draftId !== "string" || context.userConfirmed !== true) throw new CapabilityError("invalid", "只可在用戶確認目標修訂後保存。");
        const candidate = goalCandidates.get(input.draftId);
        if (!candidate || candidate.kind !== "revise" || candidate.planId !== context.planId || candidate.expiresAt < Date.now()) {
          goalCandidates.delete(input.draftId);
          throw new CapabilityError("unavailable", "待確認目標修訂已失效，請重新載入。");
        }
        const saved = await store.reviseGoal({
          goalId: candidate.goalId, expectedGoalRevisionId: candidate.expectedGoalRevisionId,
          input: candidate.input, conversationId: candidate.conversationId,
          idempotencyKey: "goal-revise:" + candidate.draftId,
          payloadHash: planningPayloadHash(candidate.input)
        });
        goalCandidates.delete(input.draftId);
        throwPlanningStatus(saved, "目標修訂未能保存。");
        return planningEnvelope({ type: "goal-revision-save", ...saved }, context, saved.goalRevision?.goalRevisionId ?? null);
      }
      if (!hasExactKeys(input, ["goalId", "expectedGoalRevisionId", "revision"]) || context.explicitUserAction !== true ||
          typeof input.goalId !== "string" || typeof input.expectedGoalRevisionId !== "string" || !validGoalContentInput(input.revision)) {
        throw new CapabilityError("invalid", "目標修訂資料未能驗證；沒有保存資料。");
      }
      const snapshot = await store.getSnapshot();
      const goal = snapshot.planning.goals.find((item) => item.goalId === input.goalId);
      const currentRevision = goal && snapshot.planning.goalRevisions.find((item) => item.goalRevisionId === goal.currentRevisionId);
      if (!currentRevision || currentRevision.goalRevisionId !== input.expectedGoalRevisionId) throw new CapabilityError("conflict", "目標已經有更新版本，請重新載入。");
      const people = new Set(["person-self", ...snapshot.members.map((member) => member.personId)]);
      const goals = new Set(snapshot.planning.goals.map((item) => item.goalId));
      if (input.revision.relatedPersonIds.some((id) => !people.has(id)) ||
          input.revision.dependsOnGoalIds.some((id) => id === input.goalId || !goals.has(id))) {
        throw new CapabilityError("invalid", "目標關聯只可選擇此計劃內已記錄的人物或其他目標。");
      }
      const currentGoalDependencies = snapshot.planning.goals.map((item) => ({
        goalId: item.goalId,
        dependsOnGoalIds: item.goalId === input.goalId
          ? input.revision.dependsOnGoalIds
          : snapshot.planning.goalRevisions.find((revision) => revision.goalRevisionId === item.currentRevisionId)?.dependsOnGoalIds ?? []
      }));
      if (hasGoalDependencyCycle(currentGoalDependencies)) {
        throw new CapabilityError("invalid", "目標依賴關係不能形成循環；沒有保存修訂。");
      }
      const conversationId = getActiveConversationId();
      const draftId = "goal-revision-draft-" + randomUUID();
      const candidate = {
        draftId, kind: "revise", planId: context.planId, expectedRevisionId: snapshot.plan.activeRevisionId,
        goalId: input.goalId, expectedGoalRevisionId: input.expectedGoalRevisionId,
        conversationId, input: structuredClone(input.revision), expiresAt: Date.now() + 15 * 60 * 1000
      };
      keepSessionCandidate(goalCandidates, candidate);
      return planningEnvelope({ type: "goal-revision-candidate", status: "pending_confirmation", draftId,
        goalId: input.goalId, previousRevision: currentRevision, proposedRevision: candidate.input,
        expiresAt: candidate.expiresAt, persisted: false }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "reviews.start") {
      if (!hasExactKeys(input, ["kind", "focus"]) || !REVIEW_KIND_IDS.includes(input.kind) ||
          !(input.focus === null || (typeof input.focus === "string" && input.focus.length <= 2000))) throw new CapabilityError("invalid", "檢視開始資料格式不正確。");
      const conversationId = getActiveConversationId();
      const knownConversationIds = await listConversationIds();
      if (!conversationId || !knownConversationIds.includes(conversationId)) throw new CapabilityError("unavailable", "目前對話未能連結至本機計劃。");
      const snapshot = await store.getSnapshot();
      const inputHash = planningPayloadHash({ kind: input.kind, focus: input.focus, conversationId, revisionId: snapshot.plan.activeRevisionId });
      const saved = await store.startReviewSession({
        kind: input.kind, focus: input.focus, conversationId,
        idempotencyKey: context.idempotencyKey ?? "review-start:" + context.runId, payloadHash: inputHash
      });
      throwPlanningStatus(saved, "未能開始這次檢視。");
      return planningEnvelope({ type: "review-session", ...saved }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "reviews.link_context") {
      const selectedConversationIds = context.selectedConversationIds ?? [];
      if (!hasExactKeys(input, ["reviewSessionId", "goalRevisionRefs", "projectionRunIds"]) ||
          typeof input.reviewSessionId !== "string" || !Array.isArray(input.goalRevisionRefs) || input.goalRevisionRefs.length > 100 ||
          new Set(input.goalRevisionRefs.map((ref) => ref?.goalId + ":" + ref?.goalRevisionId)).size !== input.goalRevisionRefs.length ||
          !Array.isArray(input.projectionRunIds) || input.projectionRunIds.length > 100 ||
          new Set(input.projectionRunIds).size !== input.projectionRunIds.length ||
          !input.projectionRunIds.every((id) => typeof id === "string" && id.length > 0 && id.length <= 160) ||
          !Array.isArray(selectedConversationIds) || selectedConversationIds.length > 100 ||
          !selectedConversationIds.every((id) => typeof id === "string" && id.length > 0 && id.length <= 160)) {
        throw new CapabilityError("invalid", "檢視連結資料格式不正確。");
      }
      const activeConversationId = getActiveConversationId();
      const knownConversations = new Set(await listConversationIds());
      if (typeof activeConversationId !== "string" || !knownConversations.has(activeConversationId) ||
          selectedConversationIds.some((id) => !knownConversations.has(id))) {
        throw new CapabilityError("invalid", "只能連結目前計劃內的對話。");
      }
      const conversationIds = [...new Set([activeConversationId, ...selectedConversationIds])];
      const snapshot = await store.getSnapshot();
      const validRevisionRefs = new Set(snapshot.planning.goalRevisions.map((revision) => revision.goalId + ":" + revision.goalRevisionId));
      if (input.goalRevisionRefs.some((ref) => !hasExactKeys(ref, ["goalId", "goalRevisionId"]) || !validRevisionRefs.has(ref.goalId + ":" + ref.goalRevisionId))) {
        throw new CapabilityError("invalid", "只能連結此計劃中已保存的目標版本。");
      }
      const validProjectionRunIds = new Set(snapshot.planning.projectionRuns.map((run) => run.projectionRunId));
      if (input.projectionRunIds.some((id) => !validProjectionRunIds.has(id))) {
        throw new CapabilityError("invalid", "只能連結此計劃中已保存的 Projection。");
      }
      const saved = await store.appendReviewLinks({
        reviewSessionId: input.reviewSessionId,
        conversationIds,
        goalRevisionRefs: input.goalRevisionRefs,
        projectionRunIds: input.projectionRunIds,
        idempotencyKey: context.idempotencyKey ?? "review-link:" + context.runId,
        payloadHash: planningPayloadHash({ reviewSessionId: input.reviewSessionId, conversationIds, goalRevisionRefs: input.goalRevisionRefs,
          projectionRunIds: input.projectionRunIds })
      });
      throwPlanningStatus(saved, "未能連結檢視資料。");
      return planningEnvelope({ type: "review-context-link", ...saved }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "reviews.prepare_summary") {
      const expectedKeys = ["reviewSessionId", "overview", "confirmedDecisions", "nextSteps", "reviewedFactIds", "reviewedObservationIds", "reviewedAssumptionIds"];
      const exactShape = hasExactKeys(input, expectedKeys) || hasExactKeys(input, [...expectedKeys, "nextStepGoalIds"]);
      if (!exactShape || typeof input.reviewSessionId !== "string" || !validPlanningText(input.overview) ||
          !Array.isArray(input.confirmedDecisions) || !input.confirmedDecisions.every((item) => hasExactKeys(item, ["text", "goalIds", "projectionRunId"]) &&
            validPlanningText(item.text) && Array.isArray(item.goalIds) && item.goalIds.every((id) => typeof id === "string") &&
            (item.projectionRunId === null || typeof item.projectionRunId === "string")) ||
          !Array.isArray(input.nextSteps) || input.nextSteps.length > 100 || !input.nextSteps.every((step) => validPlanningText(step)) ||
          (input.nextStepGoalIds !== undefined && (!Array.isArray(input.nextStepGoalIds) || input.nextStepGoalIds.length > 100 || input.nextStepGoalIds.length !== input.nextSteps.length ||
            input.nextStepGoalIds.some((ids) => !Array.isArray(ids) || ids.length > 100 || new Set(ids).size !== ids.length ||
              !ids.every((id) => typeof id === "string" && id.length > 0 && id.length <= 160)))) ||
          ![input.reviewedFactIds, input.reviewedObservationIds, input.reviewedAssumptionIds].every((ids) => Array.isArray(ids) && new Set(ids).size === ids.length && ids.every((id) => typeof id === "string"))) {
        throw new CapabilityError("invalid", "檢視摘要候選資料格式不正確。");
      }
      const snapshot = await store.getSnapshot();
      const review = snapshot.planning.reviewSessions.find((item) => item.reviewSessionId === input.reviewSessionId);
      if (!review || review.status !== "open") throw new CapabilityError("conflict", "只可為開啟中的檢視準備摘要。");
      const reviewedFactIds = new Set([
        ...Object.values(snapshot.facts ?? {}).map((fact) => fact.factId),
        ...snapshot.planning.financialFacts.map((fact) => fact.factId)
      ]);
      for (const revisionSummary of snapshot.revisions) {
        const revision = await store.getRevision(revisionSummary.revisionId);
        for (const fact of Object.values(revision?.facts ?? {})) reviewedFactIds.add(fact.factId);
      }
      const reviewedObservationIds = new Set([
        ...snapshot.actualObservations.map((item) => item.observationId),
        ...snapshot.planning.balanceObservations.map((item) => item.observationId)
      ]);
      const reviewedAssumptionIds = new Set(snapshot.planning.projectionRuns.flatMap((run) => (run.assumptions ?? []).map((item) => item.assumptionId)));
      const allGoalIds = new Set(snapshot.planning.goals.map((goal) => goal.goalId));
      const linkedGoalIds = new Set(review.goalRevisionRefs.map((ref) => ref.goalId));
      const linkedProjectionIds = new Set(review.projectionRunIds);
      const nextStepGoalIds = input.nextStepGoalIds ?? input.nextSteps.map(() => []);
      if (input.reviewedFactIds.some((id) => !reviewedFactIds.has(id)) || input.reviewedObservationIds.some((id) => !reviewedObservationIds.has(id)) ||
          input.reviewedAssumptionIds.some((id) => !reviewedAssumptionIds.has(id)) ||
          nextStepGoalIds.some((ids) => ids.some((id) => !allGoalIds.has(id) || !linkedGoalIds.has(id))) ||
          input.confirmedDecisions.some((item) => item.goalIds.some((id) => !allGoalIds.has(id) || !linkedGoalIds.has(id)) ||
            (item.projectionRunId !== null && !linkedProjectionIds.has(item.projectionRunId)))) {
        throw new CapabilityError("invalid", "摘要只可引用此計劃內、且已連結到本次檢視的資料。");
      }
      const draftId = "review-summary-draft-" + randomUUID();
      const candidate = {
        draftId, planId: context.planId, reviewSessionId: input.reviewSessionId,
        expectedRevisionId: snapshot.plan.activeRevisionId,
        summaryDraft: structuredClone({ ...input, nextStepGoalIds, reviewSessionId: undefined }), expiresAt: Date.now() + 15 * 60 * 1000
      };
      delete candidate.summaryDraft.reviewSessionId;
      keepSessionCandidate(reviewSummaryCandidates, candidate);
      return planningEnvelope({ type: "review-summary-candidate", status: "pending_confirmation", draftId,
        reviewSessionId: input.reviewSessionId, summary: candidate.summaryDraft, expiresAt: candidate.expiresAt, persisted: false }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "reviews.confirm_summary") {
      if (!hasExactKeys(input, ["reviewSessionId", "draftId"]) || context.userConfirmed !== true) throw new CapabilityError("invalid", "保存檢視摘要前需要用戶明確確認。");
      const candidate = reviewSummaryCandidates.get(input.draftId);
      if (!candidate || candidate.planId !== context.planId || candidate.reviewSessionId !== input.reviewSessionId || candidate.expiresAt < Date.now()) {
        reviewSummaryCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認檢視摘要已失效，請重新整理。");
      }
      const saved = await store.completeReviewSession({
        reviewSessionId: candidate.reviewSessionId, summaryDraft: candidate.summaryDraft,
        expectedRevisionId: candidate.expectedRevisionId,
        idempotencyKey: "review-summary:" + candidate.draftId,
        payloadHash: planningPayloadHash(candidate.summaryDraft)
      });
      reviewSummaryCandidates.delete(input.draftId);
      throwPlanningStatus(saved, "檢視摘要未能保存。");
      return planningEnvelope({ type: "review-summary-save", ...saved }, context, saved.reviewSession?.endRevisionId ?? null);
    }

    if (capabilityId === "reviews.cancel") {
      if (!hasExactKeys(input, ["reviewSessionId"]) || typeof input.reviewSessionId !== "string" || context.userConfirmed !== true) {
        throw new CapabilityError("invalid", "取消檢視前需要用戶明確確認。");
      }
      const saved = await store.cancelReviewSession({
        reviewSessionId: input.reviewSessionId,
        idempotencyKey: context.idempotencyKey ?? "review-cancel:" + context.runId,
        payloadHash: planningPayloadHash(input)
      });
      throwPlanningStatus(saved, "未能取消這次檢視。");
      const snapshot = await store.getSnapshot();
      return planningEnvelope({ type: "review-session-cancel", ...saved }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "action_items.update_status") {
      if (!hasExactKeys(input, ["actionItemId", "status", "expectedUpdatedAt"]) || context.userConfirmed !== true ||
          typeof input.actionItemId !== "string" || typeof input.expectedUpdatedAt !== "string") {
        throw new CapabilityError("invalid", "更新後續行動前需要用戶核對及確認。");
      }
      const payload = { actionItemId: input.actionItemId, status: input.status, expectedUpdatedAt: input.expectedUpdatedAt };
      const saved = await store.updateActionItemStatus({
        ...payload,
        idempotencyKey: context.idempotencyKey ?? "action-item-status:" + context.runId,
        payloadHash: planningPayloadHash(payload)
      });
      if (saved.status === "invalid_transition") throw new CapabilityError("conflict", "這項後續行動目前不能轉換到所選狀態。");
      if (saved.status === "not_found") throw new CapabilityError("unavailable", "找不到這項後續行動。");
      throwPlanningStatus(saved, "後續行動狀態未能更新。");
      const snapshot = await store.getSnapshot();
      return planningEnvelope({ type: "action-item-status-save", ...saved }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "financial_items.list" || capabilityId === "balance_observations.list") {
      if (!isRecord(input)) throw new CapabilityError("invalid", "財務資料查詢格式不正確。");
      const allowed = capabilityId === "financial_items.list" ? ["limit"] : ["financialItemId", "limit"];
      if (Object.keys(input).some((key) => !allowed.includes(key)) ||
          (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 50)) ||
          (input.financialItemId !== undefined && typeof input.financialItemId !== "string")) throw new CapabilityError("invalid", "財務資料查詢格式不正確。");
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      const limit = input.limit ?? 20;
      if (capabilityId === "financial_items.list") {
        const items = snapshot.planning.financialItems.slice(-limit).map((item) => ({
          ...item,
          currentRevision: snapshot.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === item.currentRevisionId) ?? null,
          observations: snapshot.planning.balanceObservations.filter((observation) => observation.financialItemId === item.financialItemId).slice(-10).map(presentBalanceObservation)
        }));
        return planningEnvelope({ type: "financial-items-summary", items, itemCount: snapshot.planning.financialItems.length, readOnly: true }, context, snapshot.plan.activeRevisionId);
      }
      const observations = snapshot.planning.balanceObservations
        .filter((observation) => !input.financialItemId || observation.financialItemId === input.financialItemId)
        .slice(-limit);
      if (input.financialItemId && !snapshot.planning.financialItems.some((item) => item.financialItemId === input.financialItemId)) throw new CapabilityError("unavailable", "找不到這筆計劃內的財務項目。");
      return planningEnvelope({ type: "balance-observation-history", observations: observations.map(presentBalanceObservation), readOnly: true }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "financial_facts.list") {
      if (!isRecord(input) || Object.keys(input).some((key) => key !== "fieldId" && key !== "limit") ||
          (input.fieldId !== undefined && (typeof input.fieldId !== "string" || input.fieldId.length > 160)) ||
          (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100))) {
        throw new CapabilityError("invalid", "通用財務資料查詢格式不正確。");
      }
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      const facts = snapshot.planning.financialFacts.filter((fact) => fact.status === "saved" && (!input.fieldId || fact.fieldId === input.fieldId));
      const asOfDate = currentHongKongDate();
      return planningEnvelope({ type: "financial-facts-summary", facts: facts.slice(- (input.limit ?? 50)).map((fact) =>
        presentFinancialFact(fact, asOfDate, financialItemCurrentRevision(snapshot, fact.financialItemId))),
        factCount: facts.length, asOfDate, freshnessStatus: "not_assessed", readOnly: true }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "financial_facts.prepare") {
      if (!isRecord(input) || Object.keys(input).some((key) => !["fieldId", "subjectId", "financialItemId", "value", "unit", "currency", "cadence", "certainty", "temporalBasis", "validFrom", "validTo", "ownerId", "payerId", "sourceExcerpt", "currencyClarificationExcerpt"].includes(key)) ||
          (input.currencyClarificationExcerpt !== undefined && (typeof input.currencyClarificationExcerpt !== "string" || input.currencyClarificationExcerpt.trim() !== input.currencyClarificationExcerpt || input.currencyClarificationExcerpt.length < 1 || input.currencyClarificationExcerpt.length > 120))) {
        throw new CapabilityError("invalid", "財務資料格式不正確；沒有保存資料。");
      }
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      const specificCurrencyClarification = asIsSpecificCurrencyClarificationDetails(context, input.currencyClarificationExcerpt);
      const clarifiedSavedFact = canonicalAsIsCurrencyClarificationFact(snapshot, context, specificCurrencyClarification);
      const { currencyClarificationExcerpt, ...rawFactInput } = input;
      const factInput = clarifiedSavedFact ?? withSourceBackedAsIsCurrency(
        withFinancialFactDefaults(withFinancialFactSourceExcerpt(canonicalConversationFactField(rawFactInput), context)), context, currencyClarificationExcerpt
      );
      if (!validFinancialFactInput(factInput)) throw new CapabilityError("invalid", "財務資料未通過平台欄位核對；沒有保存資料。");
      if (!financialFactSourceMatches(factInput, context)) throw new CapabilityError("invalid", "這筆數值或欄位未能在你的原句中核對；沒有保存資料。");
      const fieldPolicyError = financialFactFieldPolicyError(factInput);
      if (fieldPolicyError === "scenario_input_only") throw new CapabilityError("invalid", "這是情境輸入欄位，不能保存成目前財務事實；請使用對應的方案分析。");
      if (fieldPolicyError === "definition_mismatch") throw new CapabilityError("invalid", "資料範圍、單位或週期與已登記欄位定義不一致；沒有保存資料。");
      const financialItem = factInput.financialItemId === null ? null : snapshot.planning.financialItems.find((item) => item.financialItemId === factInput.financialItemId);
      const fieldDefinition = FINANCIAL_FIELD_DEFINITION_BY_ID[factInput.fieldId] ?? null;
      const financialItemRevision = financialItem
        ? snapshot.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === financialItem.currentRevisionId) ?? null
        : null;
      const personIds = new Set(["person-self", ...snapshot.members.map((member) => member.personId)]);
      if ((input.financialItemId !== null && !financialItem) ||
          (fieldDefinition?.dataScope === "financial_item" && (!financialItemRevision || financialItemRevision.status !== "active" ||
            !fieldDefinition.allowedFinancialItemKinds?.includes(financialItemRevision.kind) ||
            (financialItemRevision.currency !== null && financialItemRevision.currency !== factInput.currency) ||
            (factInput.value !== null && factInput.unit === "minor_currency_unit" && BigInt(factInput.value) < 0n))) ||
          (factInput.subjectId !== null && !personIds.has(factInput.subjectId)) ||
          (factInput.ownerId !== null && !personIds.has(factInput.ownerId)) || (factInput.payerId !== null && !personIds.has(factInput.payerId))) {
        throw new CapabilityError("invalid", "資料項目或家庭成員引用不屬於目前計劃；沒有保存資料。");
      }
      const existing = existingConversationFact(snapshot, factInput, context, currencyClarificationExcerpt);
      if (existing) return planningEnvelope({
        type: "financial-fact-save", status: "ok", replayed: true,
        unchangedFacts: [presentFinancialFact(existing)], fact: null, receipt: null
      }, context, snapshot.plan.activeRevisionId);
      context.onNonCancellableOperation?.(capabilityId);
      const storedFactInput = preserveExpenseTotalPurpose(financialFactStorageInput(factInput), snapshot);
      const saved = await store.createFinancialFact({ input: storedFactInput, expectedRevisionId: snapshot.plan.activeRevisionId,
        sourceRef: getActiveConversationId() ?? "session-run:" + context.runId,
        idempotencyKey: "financial-fact-tool:" + context.runId, payloadHash: planningPayloadHash(storedFactInput) });
      throwPlanningStatus(saved, "財務資料未能記錄。 ");
      const { financialFact: savedFact, ...saveDetails } = saved;
      return planningEnvelope({ type: "financial-fact-save", ...saveDetails,
        fact: presentFinancialFact(savedFact) }, context, saved.planRevisionId);
    }

    if (capabilityId === "financial_facts.set_expense_total_purpose") {
      if (!hasExactKeys(input, ["purpose", "sourceExcerpt"]) ||
          !["budget", "actual"].includes(input.purpose) || typeof input.sourceExcerpt !== "string" ||
          input.sourceExcerpt.length < 1 || input.sourceExcerpt.length > 160 ||
          !context.currentUserText?.includes(input.sourceExcerpt)) {
        throw new CapabilityError("invalid", "未能核對總額用途；原有金額仍然保留。");
      }
      const previousAssistant = conversationAssistantMessages(context).at(-1) ?? "";
      const budget = /預算|budget/iu.test(input.sourceExcerpt);
      const actual = /實際|已花|已支付|已經花|actual/iu.test(input.sourceExcerpt);
      if (!/每月.*開支.*未分類/u.test(previousAssistant) ||
          !/預算/u.test(previousAssistant) || !/實際/u.test(previousAssistant) ||
          budget === actual || (input.purpose === "budget") !== budget) {
        throw new CapabilityError("needs_user_input", "未能確定總額是預算還是實際開支；原有金額仍然保留。");
      }
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "計劃範圍不相符。");
      const candidates = snapshot.planning.financialFacts.filter((fact) =>
        fact.status === "saved" && fact.fieldId === "as_is_monthly_expenses_total");
      if (candidates.length !== 1) throw new CapabilityError("needs_user_input", "未能唯一識別每月開支總額；原有資料仍然保留。");
      const previous = candidates[0];
      const statedAmounts = [...input.sourceExcerpt.matchAll(/(?<!\d)(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?(?!\d)/gu)];
      if (statedAmounts.length > 1 || statedAmounts.length === 1 &&
          BigInt(parseMoneyToCents(statedAmounts[0][0])) !== BigInt(previous.unit === "minor_currency_unit" ? previous.value : parseMoneyToCents(previous.value))) {
        throw new CapabilityError("needs_user_input", "這次回答的金額與已記錄總額不同；請說明是否要更改金額。");
      }
      const statedCurrency = explicitCurrencyCode(input.sourceExcerpt);
      if (statedCurrency && previous.currency && statedCurrency !== previous.currency) {
        throw new CapabilityError("needs_user_input", "這次回答的幣別與已記錄總額不同；請說明是否要更改幣別。");
      }
      if (previous.purpose === input.purpose && (!statedCurrency || previous.currency === statedCurrency)) {
        return planningEnvelope({ type: "financial-fact-save", status: "ok", replayed: true,
          fact: presentFinancialFact(previous), receipt: null }, context, snapshot.plan.activeRevisionId);
      }
      const keys = ["fieldId", "subjectId", "financialItemId", "value", "unit", "currency", "cadence", "certainty", "temporalBasis", "validFrom", "validTo", "ownerId", "payerId"];
      const savedInput = Object.fromEntries(keys.map((key) => [key, previous[key] ?? null]));
      savedInput.currency = statedCurrency ?? previous.currency;
      savedInput.purpose = input.purpose;
      context.onNonCancellableOperation?.(capabilityId);
      const saved = await store.createFinancialFact({
        input: savedInput, expectedRevisionId: snapshot.plan.activeRevisionId,
        sourceRef: getActiveConversationId() ?? "session-run:" + context.runId,
        idempotencyKey: "expense-total-purpose:" + context.runId, payloadHash: planningPayloadHash(savedInput)
      });
      throwPlanningStatus(saved, "未能記錄總額用途；原有金額仍然保留。");
      const { financialFact, ...details } = saved;
      return planningEnvelope({ type: "financial-fact-save", ...details, fact: presentFinancialFact(financialFact) }, context, saved.planRevisionId);
    }

    if (capabilityId === "financial_facts.prepare_batch") {
      if (!isRecord(input) || Object.keys(input).some((key) => !["facts", "currencyClarificationExcerpt"].includes(key)) ||
          (input.currencyClarificationExcerpt !== undefined && (typeof input.currencyClarificationExcerpt !== "string" || input.currencyClarificationExcerpt.trim() !== input.currencyClarificationExcerpt || input.currencyClarificationExcerpt.length < 1 || input.currencyClarificationExcerpt.length > 120)) ||
          !Array.isArray(input.facts) || input.facts.length < 1 || input.facts.length > 10 ||
          !input.facts.every(validFinancialFactInput)) throw new CapabilityError("invalid", "財務資料組合格式不正確；沒有保存資料。");
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      const specificCurrencyClarification = asIsSpecificCurrencyClarificationDetails(context, input.currencyClarificationExcerpt);
      const clarifiedSavedFact = canonicalAsIsCurrencyClarificationFact(snapshot, context, specificCurrencyClarification);
      verifyPlanBatch(context,snapshot,input.facts,getActiveConversationId());
      const factInputs = input.facts.map((fact) => withSourceBackedAsIsCurrency(
        withFinancialFactDefaults(withFinancialFactSourceExcerpt(canonicalConversationFactField(fact), context)), context, input.currencyClarificationExcerpt
      ));
      if (clarifiedSavedFact) {
        const targetIndex = factInputs.findIndex((fact) => fact.fieldId === clarifiedSavedFact.fieldId &&
          fact.subjectId === clarifiedSavedFact.subjectId && fact.financialItemId === clarifiedSavedFact.financialItemId);
        const targetFieldAlreadyPresent = factInputs.some((fact) => fact.fieldId === clarifiedSavedFact.fieldId);
        if (targetIndex >= 0) factInputs[targetIndex] = clarifiedSavedFact;
        else if (!targetFieldAlreadyPresent && factInputs.length < 10) factInputs.push(clarifiedSavedFact);
      }
      const semanticKeys = new Set();
      for (const fact of factInputs) {
        if (!financialFactSourceMatches(fact, context)) throw new CapabilityError("invalid", "組合中有數值或欄位未能在你的原句中核對；沒有保存資料。");
        const semanticKey = JSON.stringify([fact.fieldId, fact.subjectId, fact.financialItemId]);
        if (semanticKeys.has(semanticKey)) throw new CapabilityError("invalid", "同一資料欄位範圍在一組候選中只能出現一次；沒有保存資料。");
        semanticKeys.add(semanticKey);
        const fieldPolicyError = financialFactFieldPolicyError(fact);
        if (fieldPolicyError === "scenario_input_only") throw new CapabilityError("invalid", "情境輸入欄位不能保存為目前財務事實；整組均沒有保存。");
        if (fieldPolicyError === "definition_mismatch") throw new CapabilityError("invalid", "資料範圍、單位或週期與已登記欄位定義不一致；整組均沒有保存。");
      }
      const personIds = new Set(["person-self", ...snapshot.members.map((member) => member.personId)]);
      for (const fact of factInputs) {
        const financialItem = fact.financialItemId === null ? null : snapshot.planning.financialItems.find((item) => item.financialItemId === fact.financialItemId);
        const fieldDefinition = FINANCIAL_FIELD_DEFINITION_BY_ID[fact.fieldId] ?? null;
        const financialItemRevision = financialItem
          ? snapshot.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === financialItem.currentRevisionId) ?? null
          : null;
        if ((fact.financialItemId !== null && !financialItem) ||
            (fieldDefinition?.dataScope === "financial_item" && (!financialItemRevision || financialItemRevision.status !== "active" ||
              !fieldDefinition.allowedFinancialItemKinds?.includes(financialItemRevision.kind) ||
              (financialItemRevision.currency !== null && financialItemRevision.currency !== fact.currency) ||
              (fact.value !== null && fact.unit === "minor_currency_unit" && BigInt(fact.value) < 0n))) ||
            (fact.subjectId !== null && !personIds.has(fact.subjectId)) ||
            (fact.ownerId !== null && !personIds.has(fact.ownerId)) || (fact.payerId !== null && !personIds.has(fact.payerId))) {
          throw new CapabilityError("invalid", "組合中的資料項目或家庭成員引用不屬於目前計劃；整組均沒有保存。");
        }
      }
      const unchangedFacts = [];
      const storedFactInputs = [];
      for (const fact of factInputs) {
        if(context.planStartRevision!==undefined && fact.fieldId==="as_is_low_season_monthly_income_self" &&
            snapshot.planning.financialFacts.some(f=>f.status==="saved" && f.fieldId===fact.fieldId) &&
            !existingConversationFact(snapshot,fact,context))
          throw new CapabilityError("conflict","已有淡季收入記錄，請先在財務資料更正原有金額。");
        const existing = existingConversationFact(snapshot, fact, context, input.currencyClarificationExcerpt);
        if (existing) unchangedFacts.push(presentFinancialFact(existing));
        else storedFactInputs.push(preserveExpenseTotalPurpose(financialFactStorageInput(fact), snapshot));
      }
      if (!storedFactInputs.length) return planningEnvelope({
        type: "financial-fact-batch-save", status: "ok", replayed: true,
        unchangedFacts, facts: [], receipts: []
      }, context, snapshot.plan.activeRevisionId);
      context.onNonCancellableOperation?.(capabilityId);
      const batchId = "financial-fact-tool-batch:" + context.runId +
        (context.repairCurrentStateFacts === true ? ":coverage-repair" : "");
      const saved = await store.createFinancialFactBatch({
        inputs: storedFactInputs, expectedRevisionId: snapshot.plan.activeRevisionId,
        sourceRef: getActiveConversationId() ?? "session-run:" + context.runId,
        batchId, payloadHash: planningPayloadHash(storedFactInputs)
      });
      throwPlanningStatus(saved, "這組財務資料未能記錄。 ");
      const financialItemRevisions = new Map(snapshot.planning.financialItemRevisions.map((revision) => [revision.financialItemId, revision]));
      const { financialFacts: savedFacts, ...saveDetails } = saved;
      return planningEnvelope({ type: "financial-fact-batch-save", ...saveDetails, unchangedFacts,
        facts: savedFacts.map((fact) => presentFinancialFact(fact, currentHongKongDate(), financialItemRevisions.get(fact.financialItemId) ?? null))
      }, context, saved.planRevisionId);
    }

    if (capabilityId === "financial_facts.confirm_batch") {
      if (!hasExactKeys(input, ["draftId", "confirmationToken"]) || context.userConfirmed !== true) {
        throw new CapabilityError("invalid", "保存這組財務資料前需要用戶明確確認。");
      }
      const candidate = financialFactBatchCandidates.get(input.draftId);
      if (!candidate || candidate.kind !== "create_batch" || candidate.planId !== context.planId || candidate.expiresAt < Date.now() ||
          candidate.confirmationToken !== input.confirmationToken) {
        financialFactBatchCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認財務資料組合已失效，請重新整理。");
      }
      if (candidate.savedResult) {
        return planningEnvelope({ type: "financial-fact-batch-save", ...structuredClone(candidate.savedResult), replayed: true }, context,
          candidate.savedResult.planRevisionId ?? candidate.expectedRevisionId);
      }
      const saved = await store.createFinancialFactBatch({
        inputs: candidate.inputs, expectedRevisionId: candidate.expectedRevisionId, sourceRef: candidate.sourceRef,
        batchId: candidate.draftId, payloadHash: planningPayloadHash(candidate.inputs)
      });
      if (saved.status !== "ok") financialFactBatchCandidates.delete(input.draftId);
      throwPlanningStatus(saved, "這組財務資料未能保存。");
      candidate.savedResult = structuredClone(saved);
      return planningEnvelope({ type: "financial-fact-batch-save", ...saved }, context, saved.planRevisionId ?? candidate.expectedRevisionId);
    }

    if (capabilityId === "financial_facts.confirm") {
      if (!hasExactKeys(input, ["draftId", "confirmationToken"]) || context.userConfirmed !== true) throw new CapabilityError("invalid", "保存財務資料前需要用戶明確確認。");
      const candidate = financialFactCandidates.get(input.draftId);
      if (!candidate || candidate.kind !== "create" || candidate.planId !== context.planId || candidate.expiresAt < Date.now() || candidate.confirmationToken !== input.confirmationToken) {
        financialFactCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認財務資料已失效，請重新整理。");
      }
      const saved = await store.createFinancialFact({ input: candidate.input, sourceRef: candidate.sourceRef,
        expectedRevisionId: candidate.expectedRevisionId, idempotencyKey: "financial-fact:" + candidate.draftId,
        payloadHash: planningPayloadHash(candidate.input) });
      financialFactCandidates.delete(input.draftId);
      throwPlanningStatus(saved, "財務資料未能保存。");
      return planningEnvelope({ type: "financial-fact-save", ...saved }, context, saved.planRevisionId ?? candidate.expectedRevisionId);
    }

    if (capabilityId === "financial_facts.prepare_retire") {
      if (!hasExactKeys(input, ["factId"]) || typeof input.factId !== "string" || context.explicitUserAction !== true) {
        throw new CapabilityError("invalid", "請在共享 Canvas 明確選擇要封存的財務資料。");
      }
      const snapshot = await store.getSnapshot();
      const financialFact = snapshot.planning.financialFacts.find((fact) => fact.factId === input.factId && fact.status === "saved");
      if (!financialFact) throw new CapabilityError("unavailable", "找不到目前有效的財務資料。");
      const draftId = "financial-fact-retire-draft-" + randomUUID();
      const candidate = { draftId, candidateId: draftId, confirmationToken: randomUUID(), kind: "retire", planId: context.planId,
        factId: financialFact.factId, expectedRevisionId: snapshot.plan.activeRevisionId, expiresAt: Date.now() + 15 * 60 * 1000 };
      keepSessionCandidate(financialFactCandidates, candidate);
      return planningEnvelope({ type: "financial-fact-retire-candidate", status: "pending_confirmation", candidate: {
        candidateId: draftId, draftId, confirmationToken: candidate.confirmationToken,
        fact: presentFinancialFact(financialFact, currentHongKongDate(), financialItemCurrentRevision(snapshot, financialFact.financialItemId)), expiresAt: candidate.expiresAt
      }, persisted: false }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "financial_facts.confirm_retire") {
      if (!hasExactKeys(input, ["draftId", "confirmationToken"]) || context.userConfirmed !== true) throw new CapabilityError("invalid", "封存財務資料前需要用戶明確確認。");
      const candidate = financialFactCandidates.get(input.draftId);
      if (!candidate || candidate.kind !== "retire" || candidate.planId !== context.planId || candidate.expiresAt < Date.now() || candidate.confirmationToken !== input.confirmationToken) {
        financialFactCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認封存操作已失效，請重新選擇。");
      }
      const payloadHash = planningPayloadHash({ factId: candidate.factId, expectedRevisionId: candidate.expectedRevisionId });
      const saved = await store.supersedeFinancialFact({ factId: candidate.factId, expectedRevisionId: candidate.expectedRevisionId,
        idempotencyKey: "financial-fact-retire:" + candidate.draftId, payloadHash });
      financialFactCandidates.delete(input.draftId);
      if (saved.status === "not_found") throw new CapabilityError("unavailable", "這筆財務資料已被封存或找不到。");
      throwPlanningStatus(saved, "財務資料未能封存。");
      return planningEnvelope({ type: "financial-fact-retire", ...saved }, context, saved.planRevisionId ?? candidate.expectedRevisionId);
    }

    if (capabilityId === "financial_items.prepare_batch") {
      if (!isRecord(input) || !hasExactKeys(input, ["items"]) || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 10 ||
          !input.items.every(validFinancialItemInput)) throw new CapabilityError("invalid", "財務項目組合格式不正確；沒有保存資料。 ");
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      for (const item of input.items) {
        if (item.securedByFinancialItemId === null) continue;
        const secured = snapshot.planning.financialItems.find((entry) => entry.financialItemId === item.securedByFinancialItemId);
        const revision = secured && snapshot.planning.financialItemRevisions.find((entry) => entry.financialItemRevisionId === secured.currentRevisionId);
        if (!revision || revision.kind !== "asset" || revision.status !== "active") {
          throw new CapabilityError("invalid", "組合中的抵押項目必須連結至本計劃內已確認的有效資產；整組均沒有保存。");
        }
      }
      context.onNonCancellableOperation?.(capabilityId);
      const batchId = "financial-item-tool-batch:" + context.runId;
      const saved = await store.createFinancialItemBatch({
        inputs: input.items, expectedRevisionId: snapshot.plan.activeRevisionId,
        batchId, payloadHash: planningPayloadHash(input.items)
      });
      throwPlanningStatus(saved, "這組財務項目未能記錄。 ");
      return planningEnvelope({ type: "financial-item-batch-save", ...saved }, context, saved.planRevisionId);
    }

    if (capabilityId === "financial_items.confirm_batch") {
      if (!hasExactKeys(input, ["draftId", "confirmationToken"]) || context.userConfirmed !== true) {
        throw new CapabilityError("invalid", "保存這組財務項目前需要用戶明確確認。");
      }
      const candidate = financialItemBatchCandidates.get(input.draftId);
      if (!candidate || candidate.kind !== "create_batch" || candidate.planId !== context.planId || candidate.expiresAt < Date.now() ||
          candidate.confirmationToken !== input.confirmationToken) {
        financialItemBatchCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認財務項目組合已失效，請重新整理。");
      }
      if (candidate.savedResult) {
        return planningEnvelope({ type: "financial-item-batch-save", ...structuredClone(candidate.savedResult), replayed: true }, context,
          candidate.savedResult.planRevisionId ?? candidate.expectedRevisionId);
      }
      const saved = await store.createFinancialItemBatch({
        inputs: candidate.inputs, expectedRevisionId: candidate.expectedRevisionId, batchId: candidate.draftId,
        payloadHash: planningPayloadHash(candidate.inputs)
      });
      if (saved.status !== "ok") financialItemBatchCandidates.delete(input.draftId);
      throwPlanningStatus(saved, "這組財務項目未能保存。");
      candidate.savedResult = structuredClone(saved);
      return planningEnvelope({ type: "financial-item-batch-save", ...saved }, context, saved.planRevisionId ?? candidate.expectedRevisionId);
    }

    if (capabilityId === "financial_items.prepare") {
      if (!validFinancialItemInput(input)) throw new CapabilityError("invalid", "財務項目資料未通過平台格式核對；沒有保存資料。");
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      if (input.securedByFinancialItemId !== null) {
        const secured = snapshot.planning.financialItems.find((item) => item.financialItemId === input.securedByFinancialItemId);
        const revision = secured && snapshot.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === secured.currentRevisionId);
        if (!revision || revision.kind !== "asset" || revision.status !== "active") throw new CapabilityError("invalid", "抵押項目必須連結至本計劃內已確認的有效資產。");
      }
      context.onNonCancellableOperation?.(capabilityId);
      const saved = await store.createFinancialItem({ input, expectedRevisionId: snapshot.plan.activeRevisionId,
        idempotencyKey: "financial-item-tool:" + context.runId, payloadHash: planningPayloadHash(input) });
      throwPlanningStatus(saved, "財務項目未能記錄。 ");
      return planningEnvelope({ type: "financial-item-save", ...saved }, context, saved.planRevisionId);
    }

    if (capabilityId === "financial_items.confirm") {
      if (!hasExactKeys(input, ["draftId", "confirmationToken"]) || context.userConfirmed !== true) throw new CapabilityError("invalid", "保存財務項目前需要用戶明確確認。");
      const candidate = financialItemCandidates.get(input.draftId);
      if (!candidate || candidate.kind !== "create" || candidate.planId !== context.planId || candidate.expiresAt < Date.now() || candidate.confirmationToken !== input.confirmationToken) {
        financialItemCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認財務項目已失效，請重新整理。");
      }
      const saved = await store.createFinancialItem({ input: candidate.input, expectedRevisionId: candidate.expectedRevisionId,
        idempotencyKey: "financial-item-create:" + candidate.draftId, payloadHash: planningPayloadHash(candidate.input) });
      financialItemCandidates.delete(input.draftId);
      throwPlanningStatus(saved, "財務項目未能保存。");
      return planningEnvelope({ type: "financial-item-save", ...saved }, context, saved.planRevisionId ?? candidate.expectedRevisionId);
    }

    if (capabilityId === "financial_items.revise") {
      if (hasExactKeys(input, ["draftId", "confirmationToken"])) {
        if (context.userConfirmed !== true) throw new CapabilityError("invalid", "保存財務項目修訂前需要用戶明確確認。");
        const candidate = financialItemCandidates.get(input.draftId);
        if (!candidate || candidate.kind !== "revise" || candidate.planId !== context.planId || candidate.expiresAt < Date.now() || candidate.confirmationToken !== input.confirmationToken) {
          financialItemCandidates.delete(input.draftId);
          throw new CapabilityError("unavailable", "待確認財務項目修訂已失效，請重新整理。");
        }
        const saved = await store.reviseFinancialItem({ financialItemId: candidate.financialItemId,
          expectedFinancialItemRevisionId: candidate.expectedFinancialItemRevisionId, input: candidate.input,
          expectedRevisionId: candidate.expectedRevisionId, idempotencyKey: "financial-item-revise:" + candidate.draftId,
          payloadHash: planningPayloadHash(candidate.input) });
        financialItemCandidates.delete(input.draftId);
        throwPlanningStatus(saved, "財務項目修訂未能保存。");
        return planningEnvelope({ type: "financial-item-revision-save", ...saved }, context, saved.planRevisionId ?? candidate.expectedRevisionId);
      }
      if (!hasExactKeys(input, ["financialItemId", "expectedFinancialItemRevisionId", "revision"]) ||
          typeof input.financialItemId !== "string" || typeof input.expectedFinancialItemRevisionId !== "string" || !validFinancialItemInput(input.revision, { revise: true })) {
        throw new CapabilityError("invalid", "財務項目修訂資料未通過核對；沒有保存資料。");
      }
      const snapshot = await store.getSnapshot();
      const financialItem = snapshot.planning.financialItems.find((item) => item.financialItemId === input.financialItemId);
      const current = financialItem && snapshot.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === financialItem.currentRevisionId);
      if (!current || current.financialItemRevisionId !== input.expectedFinancialItemRevisionId) throw new CapabilityError("conflict", "財務項目已有更新版本，請重新載入。");
      if (input.revision.securedByFinancialItemId !== null) {
        const securedItem = snapshot.planning.financialItems.find((item) => item.financialItemId === input.revision.securedByFinancialItemId);
        const securedRevision = securedItem && snapshot.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === securedItem.currentRevisionId);
        if (!securedRevision || securedRevision.kind !== "asset" || securedItem.financialItemId === input.financialItemId) throw new CapabilityError("invalid", "抵押項目必須是另一筆有效資產。");
      }
      context.onNonCancellableOperation?.(capabilityId);
      const saved = await store.reviseFinancialItem({
        financialItemId: input.financialItemId,
        expectedFinancialItemRevisionId: input.expectedFinancialItemRevisionId,
        input: input.revision,
        expectedRevisionId: snapshot.plan.activeRevisionId,
        idempotencyKey: "financial-item-revise-tool:" + context.runId,
        payloadHash: planningPayloadHash(input.revision)
      });
      throwPlanningStatus(saved, "財務項目修訂未能記錄。 ");
      return planningEnvelope({ type: "financial-item-revision-save", ...saved }, context, saved.planRevisionId);
    }

    if (capabilityId === "balance_observations.prepare_batch") {
      const observations = isRecord(input) && Array.isArray(input.observations)
        ? input.observations.map((item) => isRecord(item) && item.asOfDate === null
          ? { ...item, asOfDate: currentHongKongDate() }
          : item)
        : null;
      if (!isRecord(input) || !hasExactKeys(input, ["observations"]) || !observations ||
          observations.length < 1 || observations.length > 10 || !observations.every(validBalanceObservationBatchInput) ||
          new Set(observations.map((item) => item.financialItemId)).size !== observations.length) {
        throw new CapabilityError("invalid", "餘額觀察組合格式不正確；每項已保存資產或負債只可出現一次，沒有保存資料。");
      }
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      const personIds = new Set(["person-self", ...snapshot.members.map((member) => member.personId)]);
      const financialItemRevisionRefs = [];
      for (const observation of observations) {
        const financialItem = snapshot.planning.financialItems.find((item) => item.financialItemId === observation.financialItemId);
        const itemRevision = financialItem && snapshot.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === financialItem.currentRevisionId);
        if (!itemRevision || itemRevision.status !== "active" || !["asset", "liability"].includes(itemRevision.kind) ||
            (itemRevision.currency !== null && itemRevision.currency !== observation.currency)) {
          throw new CapabilityError("invalid", "組合中的餘額只可連結至同幣別的有效資產或負債項目；整組均沒有保存。");
        }
        if ((observation.ownerId !== null && !personIds.has(observation.ownerId)) || (observation.payerId !== null && !personIds.has(observation.payerId))) {
          throw new CapabilityError("invalid", "組合中的擁有人或付款者只能選擇此計劃內已記錄的參與者；整組均沒有保存。");
        }
        financialItemRevisionRefs.push({ financialItemId: observation.financialItemId, financialItemRevisionId: itemRevision.financialItemRevisionId });
      }
      context.onNonCancellableOperation?.(capabilityId);
      const batchId = "balance-observation-tool-batch:" + context.runId;
      const saved = await store.recordBalanceObservationBatch({
        inputs: observations, financialItemRevisionRefs,
        expectedRevisionId: snapshot.plan.activeRevisionId, batchId,
        payloadHash: planningPayloadHash({ inputs: observations, financialItemRevisionRefs }),
        sourceRef: getActiveConversationId() ?? "session-run:" + context.runId
      });
      throwPlanningStatus(saved, "這組資產／負債餘額未能記錄。 ");
      const { observations: savedObservations, ...saveDetails } = saved;
      return planningEnvelope({ type: "balance-observation-batch-save", ...saveDetails,
        observations: savedObservations.map(presentBalanceObservation) }, context, saved.planRevisionId);
    }

    if (capabilityId === "balance_observations.confirm_batch") {
      if (!hasExactKeys(input, ["draftId", "confirmationToken"]) || context.userConfirmed !== true) {
        throw new CapabilityError("invalid", "保存這組餘額觀察前需要用戶明確確認。");
      }
      const candidate = balanceObservationBatchCandidates.get(input.draftId);
      if (!candidate || candidate.planId !== context.planId || candidate.expiresAt < Date.now() || candidate.confirmationToken !== input.confirmationToken) {
        balanceObservationBatchCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認餘額觀察組合已失效，請重新整理。");
      }
      if (candidate.savedResult) {
        const replay = structuredClone(candidate.savedResult);
        const { observations: savedObservations, ...saveDetails } = replay;
        return planningEnvelope({ type: "balance-observation-batch-save", ...saveDetails,
          observations: savedObservations.map(presentBalanceObservation), replayed: true }, context,
          candidate.savedResult.planRevisionId ?? candidate.expectedRevisionId);
      }
      const saved = await store.recordBalanceObservationBatch({
        inputs: candidate.inputs, financialItemRevisionRefs: candidate.financialItemRevisionRefs,
        expectedRevisionId: candidate.expectedRevisionId, batchId: candidate.draftId,
        payloadHash: planningPayloadHash({ inputs: candidate.inputs, financialItemRevisionRefs: candidate.financialItemRevisionRefs }),
        sourceRef: candidate.sourceRef
      });
      if (saved.status !== "ok") balanceObservationBatchCandidates.delete(input.draftId);
      throwPlanningStatus(saved, "這組餘額觀察未能保存。");
      candidate.savedResult = structuredClone(saved);
      const { observations: savedObservations, ...saveDetails } = saved;
      return planningEnvelope({ type: "balance-observation-batch-save", ...saveDetails,
        observations: savedObservations.map(presentBalanceObservation) }, context, saved.planRevisionId ?? candidate.expectedRevisionId);
    }

    if (capabilityId === "balance_observations.prepare") {
      if (!validBalanceObservationInput(input)) throw new CapabilityError("invalid", "資產餘額資料格式不正確；沒有保存資料。");
      const snapshot = await store.getSnapshot();
      const financialItem = snapshot.planning.financialItems.find((item) => item.financialItemId === input.financialItemId);
      const itemRevision = financialItem && snapshot.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === financialItem.currentRevisionId);
      if (!itemRevision || itemRevision.status !== "active" || !["asset", "liability"].includes(itemRevision.kind) ||
          (itemRevision.currency !== null && itemRevision.currency !== input.currency)) throw new CapabilityError("invalid", "餘額只可連結至同幣別的有效資產或負債項目。");
      const personIds = new Set(["person-self", ...snapshot.members.map((member) => member.personId)]);
      if ((input.ownerId !== null && !personIds.has(input.ownerId)) || (input.payerId !== null && !personIds.has(input.payerId))) throw new CapabilityError("invalid", "擁有人或付款者只能選擇此計劃內已記錄的參與者。");
      if (input.observationKind !== "reported") {
        const parent = snapshot.planning.balanceObservations.find((item) => item.observationId === input.supersedesObservationId);
        if (!parent || parent.financialItemId !== input.financialItemId || parent.currency !== input.currency || snapshot.planning.balanceObservations.some((item) => item.supersedesObservationId === parent.observationId)) {
          throw new CapabilityError("conflict", "更正或未變觀察必須連結此項目的最新餘額紀錄。");
        }
        if (input.observationKind === "unchanged" && (input.amountMinor !== parent.amountMinor || input.ownerId !== parent.ownerId || input.payerId !== parent.payerId || input.asOfDate <= parent.asOfDate)) {
          throw new CapabilityError("invalid", "未變觀察必須沿用最新金額和負責／付款範圍，並使用較後日期。");
        }
        if (input.observationKind === "unchanged") {
          input = { ...input, certainty: parent.certainty, precision: parent.precision };
        }
      }
      context.onNonCancellableOperation?.(capabilityId);
      const saved = await store.recordBalanceObservation({ input, expectedRevisionId: snapshot.plan.activeRevisionId,
        expectedFinancialItemRevisionId: itemRevision.financialItemRevisionId,
        // A single run may legitimately record balances for several distinct
        // assets/liabilities. Scope the retry key to the item so a second
        // observation in that same run is not mistaken for conflicting input.
        idempotencyKey: "balance-observation-tool:" + context.runId + ":" + input.financialItemId,
        payloadHash: planningPayloadHash(input),
        sourceRef: getActiveConversationId() ?? "session-run:" + context.runId });
      throwPlanningStatus(saved, "資產／負債餘額未能記錄。 ");
      const { observation: savedObservation, ...saveDetails } = saved;
      return planningEnvelope({ type: "balance-observation-save", ...saveDetails,
        observation: presentBalanceObservation(savedObservation) }, context, saved.planRevisionId);
    }

    if (capabilityId === "balance_observations.confirm") {
      if (!hasExactKeys(input, ["draftId", "confirmationToken"]) || context.userConfirmed !== true) throw new CapabilityError("invalid", "保存餘額觀察前需要用戶明確確認。");
      const candidate = balanceObservationCandidates.get(input.draftId);
      if (!candidate || candidate.planId !== context.planId || candidate.expiresAt < Date.now() || candidate.confirmationToken !== input.confirmationToken) {
        balanceObservationCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認餘額觀察已失效，請重新整理。");
      }
      const saved = await store.recordBalanceObservation({ input: candidate.input, expectedRevisionId: candidate.expectedRevisionId,
        expectedFinancialItemRevisionId: candidate.expectedFinancialItemRevisionId,
        idempotencyKey: "balance-observation:" + candidate.draftId,
        payloadHash: planningPayloadHash(candidate.input), sourceRef: candidate.sourceRef });
      balanceObservationCandidates.delete(input.draftId);
      throwPlanningStatus(saved, "餘額觀察未能保存。");
      const { observation: savedObservation, ...saveDetails } = saved;
      return planningEnvelope({ type: "balance-observation-save", ...saveDetails,
        observation: presentBalanceObservation(savedObservation) }, context, saved.planRevisionId ?? candidate.expectedRevisionId);
    }

    if (capabilityId === "projection.list") {
      if (!isRecord(input) || Object.keys(input).some((key) => !["limit", "beforeGeneratedAt", "beforeProjectionRunId"].includes(key)) ||
          (input.limit !== undefined && (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 20)) ||
          ((input.beforeGeneratedAt === undefined) !== (input.beforeProjectionRunId === undefined)) ||
          (input.beforeGeneratedAt !== undefined && (typeof input.beforeGeneratedAt !== "string" || input.beforeGeneratedAt.length > 40)) ||
          (input.beforeProjectionRunId !== undefined && (typeof input.beforeProjectionRunId !== "string" || input.beforeProjectionRunId.length < 1 || input.beforeProjectionRunId.length > 160))) {
        throw new CapabilityError("invalid", "Projection 查詢格式不正確。");
      }
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      const limit = input.limit ?? 10;
      const allRuns = [...snapshot.planning.projectionRuns]
        .sort((left, right) => right.generatedAt.localeCompare(left.generatedAt) ||
          (left.projectionRunId === right.projectionRunId ? 0 : left.projectionRunId < right.projectionRunId ? 1 : -1));
      let eligibleRuns = allRuns;
      if (input.beforeProjectionRunId !== undefined) {
        const cursorRun = allRuns.find((run) => run.projectionRunId === input.beforeProjectionRunId);
        if (!cursorRun || cursorRun.generatedAt !== input.beforeGeneratedAt) {
          throw new CapabilityError("invalid", "Projection 游標與本計劃資料不符。");
        }
        eligibleRuns = allRuns.filter((run) =>
          run.generatedAt < input.beforeGeneratedAt ||
          (run.generatedAt === input.beforeGeneratedAt && run.projectionRunId < input.beforeProjectionRunId));
      }
      const runs = eligibleRuns.slice(0, limit);
      const hasMore = eligibleRuns.length > runs.length;
      const lastRun = runs.at(-1) ?? null;
      return planningEnvelope({
        type: "projection-run-list", runs,
        page: {
          limit, hasMore,
          nextCursor: hasMore && lastRun
            ? { beforeGeneratedAt: lastRun.generatedAt, beforeProjectionRunId: lastRun.projectionRunId }
            : null
        },
        readOnly: true
      }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "projection.prepare") {
      const keys = ["variant", "startMonth", "endMonth", "goalRevisionRefs", "scenarioId", "assumptions"];
      if (!hasExactKeys(input, keys) || !["baseline", "goal", "portfolio"].includes(input.variant) ||
          typeof input.startMonth !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(input.startMonth) ||
          typeof input.endMonth !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(input.endMonth) || input.startMonth > input.endMonth ||
          !Array.isArray(input.goalRevisionRefs) || !Array.isArray(input.assumptions) ||
          !(input.scenarioId === null || typeof input.scenarioId === "string")) throw new CapabilityError("invalid", "Projection 請求資料格式不正確。");
      if ((input.variant === "baseline" && (input.goalRevisionRefs.length > 0 || input.assumptions.length > 0)) ||
          (input.variant === "goal" && input.goalRevisionRefs.length !== 1) || (input.variant === "portfolio" && input.goalRevisionRefs.length < 2)) {
        throw new CapabilityError("invalid", "Projection 類型和目標數量不相符。");
      }
      const snapshot = await store.getSnapshot();
      if (!snapshot.plan.activeRevisionId) throw new CapabilityError("unavailable", "目前計劃尚未有可引用的資料版本；請先確認一項資料後再建立 Projection 檢視。");
      const monthStart = input.startMonth.split("-").map(Number);
      const monthEnd = input.endMonth.split("-").map(Number);
      const horizon = (monthEnd[0] - monthStart[0]) * 12 + monthEnd[1] - monthStart[1] + 1;
      if (horizon > 600) throw new CapabilityError("invalid", "目前 Projection 請求最多容許 600 個月。");
      const goalRefKeys = new Set();
      for (const ref of input.goalRevisionRefs) {
        if (!hasExactKeys(ref, ["goalId", "goalRevisionId"]) || typeof ref.goalId !== "string" || typeof ref.goalRevisionId !== "string") throw new CapabilityError("invalid", "目標版本引用格式不正確。");
        const goal = snapshot.planning.goals.find((item) => item.goalId === ref.goalId);
        if (!goal || goal.currentRevisionId !== ref.goalRevisionId || goalRefKeys.has(ref.goalId)) throw new CapabilityError("conflict", "目標選擇只接受目前已確認的目標版本。");
        goalRefKeys.add(ref.goalId);
      }
      if (input.scenarioId !== null) {
        throw new CapabilityError("unavailable", "目前的收支方案尚未有經審閱的長期資本 Projection 對應方式，請先以明確的目標和假設建立 Projection。");
      }
      const validAssumptions = input.assumptions.every((assumption) => hasExactKeys(assumption, ["fieldId", "value", "unit", "currency", "certainty"]) &&
        validPlanningText(assumption.fieldId, 160) &&
        (typeof assumption.value === "string" || typeof assumption.value === "boolean") && validPlanningText(assumption.unit, 160) &&
        (assumption.currency === null || (typeof assumption.currency === "string" && /^[A-Z]{3}$/u.test(assumption.currency))) &&
        ["estimate", "assumption"].includes(assumption.certainty));
      if (!validAssumptions || new Set(input.assumptions.map((assumption) => assumption.fieldId)).size !== input.assumptions.length) {
        throw new CapabilityError("invalid", "Projection 假設資料格式不正確或欄位重複。");
      }
      const financialRecordSnapshot = snapshotFinancialRecords({ ...snapshot.planning, includeClosedItems: false });
      const financialItemRevisionRefs = financialRecordSnapshot.financialItemRevisionRefs;
      const sourceFactIds = [
        ...Object.values(snapshot.facts).map((fact) => fact.factId),
        ...snapshot.planning.financialFacts.filter((fact) => fact.status === "saved").map((fact) => fact.factId)
      ].sort();
      const sourceObservationIds = financialRecordSnapshot.balanceObservationIds;
      const assumptionSourceRef = getActiveConversationId() ?? "session-run-" + context.runId;
      const request = { ...structuredClone(input), assumptionSourceRef };
      const inputHash = planningPayloadHash({
        request, planRevisionId: snapshot.plan.activeRevisionId, currency: snapshot.plan.currency,
        goalRevisionRefs: input.goalRevisionRefs, financialItemRevisionRefs, sourceFactIds, sourceObservationIds
      });
      const draftId = "projection-draft-" + randomUUID();
      const candidate = { draftId, candidateId: draftId, confirmationToken: randomUUID(), planId: context.planId,
        expectedRevisionId: snapshot.plan.activeRevisionId, currency: snapshot.plan.currency, request,
        sourceConversationId: getActiveConversationId(),
        goalRevisionRefs: structuredClone(input.goalRevisionRefs), financialItemRevisionRefs, sourceFactIds, sourceObservationIds,
        inputHash, expiresAt: Date.now() + 15 * 60 * 1000 };
      keepSessionCandidate(projectionCandidates, candidate, 50);
      return planningEnvelope({ type: "projection-candidate", status: "pending_confirmation", candidate: {
        candidateId: draftId, draftId, confirmationToken: candidate.confirmationToken,
        request: structuredClone(input), planRevisionId: snapshot.plan.activeRevisionId, currency: snapshot.plan.currency,
        financialItemRevisionCount: financialItemRevisionRefs.length, sourceBalanceObservationCount: sourceObservationIds.length,
        projectedMetrics: PROJECTION_METRIC_IDS,
        policyReviewStatus: CAPITAL_PROJECTION_REVIEW_STATUS,
        limitation: "目前只能記錄這個 Projection 請求及其資料版本；未有獲批政策前不會產生資本數字。",
        expiresAt: candidate.expiresAt
      }, persisted: false }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "projection.confirm") {
      if (!hasExactKeys(input, ["draftId", "confirmationToken"]) || context.userConfirmed !== true) throw new CapabilityError("invalid", "保存 Projection 前需要用戶明確確認。");
      const candidate = projectionCandidates.get(input.draftId);
      if (!candidate || candidate.planId !== context.planId || candidate.expiresAt < Date.now() || candidate.confirmationToken !== input.confirmationToken) {
        projectionCandidates.delete(input.draftId);
        throw new CapabilityError("unavailable", "待確認 Projection 已失效，請重新整理。");
      }
      const projectionRunId = "projection-run-" + randomUUID();
      const run = buildUnapprovedCapitalProjection({
        request: candidate.request, planId: candidate.planId, planRevisionId: candidate.expectedRevisionId,
        currency: candidate.currency, goalRevisionRefs: candidate.goalRevisionRefs,
        financialItemRevisionRefs: candidate.financialItemRevisionRefs, sourceFactIds: candidate.sourceFactIds,
        sourceObservationIds: candidate.sourceObservationIds, inputHash: candidate.inputHash,
        projectionRunId, generatedAt: new Date().toISOString()
      });
      const saved = await store.saveProjectionRun({ run, expectedRevisionId: candidate.expectedRevisionId,
        idempotencyKey: "projection-run:" + candidate.draftId, payloadHash: candidate.inputHash,
        sourceConversationId: candidate.sourceConversationId });
      projectionCandidates.delete(input.draftId);
      throwPlanningStatus(saved, "ProjectionRun 未能保存。");
      return planningEnvelope({ type: "projection-run", ...saved }, context, candidate.expectedRevisionId);
    }
    const financialToolkit = FINANCIAL_TOOLKIT_PACKAGES.find((item) => item.capabilityId === capabilityId);
    if (financialToolkit) {
      const normalized = validateFinancialToolkitInput(financialToolkit, input, context);
      let analysis;
      try {
        analysis = analyzeFinancialToolkit(financialToolkit.id, normalized.values);
      } catch (error) {
        throw new CapabilityError("invalid", error instanceof Error ? error.message : "金融工具包無法按這組輸入計算；沒有保存資料。");
      }
      const inputHash = canonicalToolkitInputHash(financialToolkit.id, normalized.values, normalized.sourceExcerpts);
      const evidenceId = "toolkit-evidence-" + inputHash.slice(0, 24);
      const evidence = {
        evidenceId,
        packageId: financialToolkit.id,
        packageTitle: financialToolkit.title,
        calcPolicyId: TOOLKIT_CALC_POLICY_ID,
        calcPolicyReviewStatus: TOOLKIT_CALC_REVIEW_STATUS,
        inputHash,
        generatedAt: new Date().toISOString(),
        coverage: analysis.status,
        sourceBasis: "user-stated",
        fieldCatalog: financialToolkit.fields.map(({ id, label, unit }) => ({ id, label, unit })),
        inputs: Object.entries(normalized.values).map(([fieldId, value]) => {
          const field = financialToolkit.fields.find((item) => item.id === fieldId);
          return {
            fieldId,
            label: field?.label ?? fieldId,
            unit: field?.unit ?? "unknown",
            value,
            sourceExcerpt: normalized.sourceExcerpts[fieldId]
          };
        }),
        analysis,
        limitations: analysis.limitations ?? [...financialToolkit.limits]
      };
      return {
        status: "ok",
        runId: context.runId,
        dataVersion: null,
        result: { type: "toolkit-analysis", packageId: financialToolkit.id, evidence, persisted: false, persistedToPlan: false, readOnly: true },
        evidenceRefs: [evidenceId],
        uiEvents: [],
        limitations: evidence.limitations,
        retryable: false
      };
    }
    let result;
    let dataVersion = context.expectedRevisionId ?? null;

    const aliases = {
      "intake.submit_candidate": "intake.validate_candidate",
      "plan.prepare_revision": "intake.validate_candidate",
      "plan.publish_revision": "intake.commit_budget",
      "comparison.adopt": "plan.adopt_scenario",
      "canvas.show_note": "canvas.get_session_note"
    };
    if (capabilityId === "finance.project_scenario") {
      if (!isRecord(input) || Object.keys(input).some((key) => key !== "changes")) throw new CapabilityError("invalid", "方案預覽格式不正確。");
      const changes = validateScenarioSources(input.changes, context);
      const comparison = await execute("finance.compare_monthly_cashflow", { changes }, context);
      const evidence = comparison.result.evidence;
      return { ...comparison, result: { type: "scenario-comparison", baseRevisionId: evidence.baseRevisionId,
        evidence, comparisons: [{ label: "方案", evidence }], persisted: false } };
    }
    if (capabilityId === "comparison.adopt") {
      return execute(aliases[capabilityId], input, context);
    }
    if (capabilityId === "plan.publish_revision") {
      return execute(aliases[capabilityId], input, context);
    }
    if (capabilityId === "intake.submit_candidate" || capabilityId === "plan.prepare_revision") {
      return execute(aliases[capabilityId], input, context);
    }
    if (capabilityId === "canvas.show_note") {
      return execute(aliases[capabilityId], input, context);
    }
    if (capabilityId === "finance.compare_scenarios") {
      if (!isRecord(input) || Object.keys(input).some((key) => key !== "scenarios") || !Array.isArray(input.scenarios) || input.scenarios.length < 1 || input.scenarios.length > 3) {
        throw new CapabilityError("invalid", "請提供一至三個比較方案。");
      }
      const snapshot = await store.getSnapshot();
      const comparisons = [];
      for (let index = 0; index < input.scenarios.length; index += 1) {
        const scenario = input.scenarios[index];
        if (!isRecord(scenario) || Object.keys(scenario).some((key) => !["label", "changes"].includes(key)) ||
            typeof scenario.label !== "string" || scenario.label.trim().length < 1 || scenario.label.length > 80 || !Array.isArray(scenario.changes)) {
          throw new CapabilityError("invalid", "方案名稱或欄位格式不正確。");
        }
        const changes = validateScenarioSources(scenario.changes, context);
        const comparison = await execute("finance.compare_monthly_cashflow", { changes }, {
          ...context, runId: context.runId + "-scenario-" + String(index + 1), expectedRevisionId: snapshot.plan.activeRevisionId
        });
        comparisons.push({ label: scenario.label.trim(), evidence: comparison.result.evidence });
      }
      return {
        status: "ok", runId: context.runId, dataVersion: snapshot.plan.activeRevisionId,
        result: { type: "scenario-comparison", baseRevisionId: snapshot.plan.activeRevisionId, comparisons, persisted: false },
        evidenceRefs: comparisons.map((item) => item.evidence.evidenceId), uiEvents: [], limitations: [], retryable: false
      };
    }

    if (capabilityId === "cashflow.capture_pending_expenses") {
      if (!isRecord(input) || Object.keys(input).some((key) => key !== "items") || !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 25) {
        throw new CapabilityError("invalid", "待整理開支清單格式不正確；沒有保存資料。 ");
      }
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符；沒有保存資料。 ");
      const captures = input.items.map((candidate) => validatePendingMonthlyExpense(candidate, context));
      if (new Set(captures.map((capture) => capture.sourceExcerpt)).size !== captures.length) throw new CapabilityError("invalid", "待整理清單包含重複原文；沒有保存資料。 ");
      const conversationId = getActiveConversationId() ?? "conversation-run-" + context.runId;
      if (harnessReliabilityV1Enabled()) {
        const priorCaptures = snapshot.planning.pendingMonthlyCashflowCaptures.filter((existing) =>
          existing.planId === context.planId && existing.conversationId === conversationId &&
          existing.sourceMessageId !== (context.messageId ?? null) && ["pending", "resolved", "removed"].includes(existing.status));
        const sourceMessages = Array.isArray(context.intakeCoverageSourceMessages)
          ? context.intakeCoverageSourceMessages.filter((message) => message?.role === "user" && typeof message?.messageId === "string")
          : [];
        const sourceTextByMessageId = new Map(sourceMessages.map((message) => [message.messageId, message.content]));
        if (typeof context.messageId === "string" && typeof context.currentUserText === "string") {
          sourceTextByMessageId.set(context.messageId, context.currentUserText);
        }
        const repeated = [];
        const lineageReused = [];
        for (const candidate of captures) {
          const possible = priorCaptures.filter((existing) => existing.label === candidate.label && existing.currency === candidate.currency);
          const sameSource = priorCaptures.filter((existing) => existing.sourceExcerpt === candidate.sourceExcerpt);
          if (!possible.length && !sameSource.length) continue;
          const exact = possible.filter((existing) => existing.amountMinor === candidate.amountMinor &&
            existing.sourceExcerpt === candidate.sourceExcerpt);
          const sourceOwners = sourceMessages.filter((message) => message.content.includes(candidate.sourceExcerpt));
          if (exact.length === 1 && exact[0].version === 1 && ["pending", "resolved"].includes(exact[0].status) &&
              !context.currentUserText?.includes(candidate.sourceExcerpt) && sourceOwners.length === 1 &&
              sourceOwners[0].messageId === exact[0].sourceMessageId) {
            lineageReused.push(exact[0]);
            continue;
          }
          const isDistinctCurrentSource = typeof context.messageId === "string" &&
            context.currentUserText?.includes(candidate.sourceExcerpt) && possible.length > 0 &&
            possible.every((existing) => existing.sourceMessageId !== context.messageId &&
              sourcePeriodsAreDistinct(sourceTextByMessageId.get(existing.sourceMessageId), context.currentUserText));
          if (isDistinctCurrentSource) continue;
          repeated.push({ label: candidate.label, sourceExcerpt: candidate.sourceExcerpt,
            candidateCaptures: [...new Map([...possible, ...sameSource].map((existing) => [existing.captureId, existing])).values()]
              .map((existing) => ({ captureId: existing.captureId, sourceMessageId: existing.sourceMessageId,
              status: existing.status, version: existing.version, amountMinor: existing.amountMinor, currency: existing.currency,
              resolvedRecordIds: existing.resolvedRecordIds })) });
        }
        if (lineageReused.length > 0 && lineageReused.length < captures.length) {
          repeated.push(...lineageReused.map((existing) => ({ label: existing.label, sourceExcerpt: existing.sourceExcerpt,
            candidateCaptures: [{ captureId: existing.captureId, sourceMessageId: existing.sourceMessageId,
              status: existing.status, version: existing.version, amountMinor: existing.amountMinor, currency: existing.currency,
              resolvedRecordIds: existing.resolvedRecordIds }] })));
        }
        if (repeated.length) {
          return planningEnvelope({ type: "pending-monthly-cashflow-captures", status: "ambiguous_repeat",
            persisted: false, savedCount: 0, captures: [], repeatedCandidates: repeated,
            message: "這些開支與本對話已有的項目相似；未新增資料。請先釐清是沿用原項目，還是另有不同開支。" },
          context, snapshot.plan.activeRevisionId);
        }
        if (lineageReused.length === captures.length) {
          const readback = await store.getSnapshot();
          const reusedCaptures = lineageReused.map((item) => readback.planning.pendingMonthlyCashflowCaptures
            .find((candidate) => candidate.captureId === item.captureId));
          const readbackMatches = reusedCaptures.every((item, index) => item && item.planId === context.planId &&
            item.conversationId === conversationId && item.sourceMessageId === lineageReused[index].sourceMessageId &&
            item.label === captures[index].label && item.amountMinor === captures[index].amountMinor &&
            item.currency === captures[index].currency && item.sourceExcerpt === captures[index].sourceExcerpt &&
            ["pending", "resolved"].includes(item.status));
          if (!readbackMatches) throw new CapabilityError("conflict", "原有開支資料已有更新；沒有新增重複資料。 ");
          return planningEnvelope({ type: "pending-monthly-cashflow-captures", status: "lineage_reused",
            persisted: true, readbackVerified: true, savedCount: 0, reusedCount: reusedCaptures.length,
            captures: reusedCaptures.map(({ captureId, label, amountMinor, currency, cadence, sourceExcerpt, version, sourceMessageId, status }) =>
              ({ captureId, label, amountMinor, currency, cadence, sourceExcerpt, version, sourceMessageId, status })),
            excludedFromCalculations: true }, context, readback.plan.activeRevisionId);
        }
      }
      const saved = await store.capturePendingMonthlyCashflowBatch({
        captures, planId: context.planId, conversationId,
        sourceMessageId: context.messageId ?? null,
        batchId: "pending-monthly-expense-message:" + (context.messageId ?? context.runId), payloadHash: planningPayloadHash(captures)
      });
      if (saved.status === "idempotency_conflict") throw new CapabilityError("conflict", "這批待整理資料和先前保存內容不一致；沒有重複加入。 ");
      throwPlanningStatus(saved, "待整理開支未能保存；其他已記錄資料不受影響。 ");
      const readback = await store.getSnapshot();
      const readbackCaptures = saved.captures.map((item) => readback.planning.pendingMonthlyCashflowCaptures
        .find((candidate) => candidate.captureId === item.captureId));
      const readbackMatches = readbackCaptures.every((item, index) => item && item.planId === context.planId &&
        item.conversationId === conversationId && item.sourceMessageId === (context.messageId ?? null) &&
        item.status === "pending" && item.version === 1 && item.label === captures[index].label &&
        item.amountMinor === captures[index].amountMinor && item.currency === captures[index].currency &&
        item.cadence === "monthly" && item.sourceExcerpt === captures[index].sourceExcerpt);
      if (!readbackMatches) throw new CapabilityError("error", "待整理開支未能從本機資料重讀；沒有顯示保存成功。 ");
      return planningEnvelope({ type: "pending-monthly-cashflow-captures", status: "saved", savedCount: readbackCaptures.length,
        persisted: true, readbackVerified: true, receipt: null, captures: readbackCaptures.map(({ captureId, label, amountMinor, currency, cadence, sourceExcerpt, version, sourceMessageId }) =>
          ({ captureId, label, amountMinor, currency, cadence, sourceExcerpt, version, sourceMessageId, status: "pending" })),
        excludedFromCalculations: true, replayed: saved.replayed
      }, context, readback.plan.activeRevisionId);
    }

    if (capabilityId === "cashflow.list_pending_expenses") {
      if (!isRecord(input) || Object.keys(input).length) throw new CapabilityError("invalid", "待整理開支查詢不接受其他輸入。 ");
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。 ");
      const conversationId = getActiveConversationId();
      const scopes = snapshot.planning.pendingMonthlyCashflowClarificationScopes.filter((scope) => scope.conversationId === conversationId &&
        ["awaiting_question", "open", "partially_resolved", "resolved"].includes(scope.status));
      const scopedCaptureIds = new Set(scopes.flatMap((scope) => scope.captureRefs.map((ref) => ref.captureId)));
      const captures = snapshot.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.conversationId === conversationId &&
        (capture.status === "pending" || scopedCaptureIds.has(capture.captureId)));
      return planningEnvelope({ type: "pending-monthly-cashflow-captures", captures, scopes, count: captures.length,
        excludedFromCalculations: true, readOnly: true }, context, snapshot.plan.activeRevisionId);
    }

    if (capabilityId === "cashflow.open_expense_purpose_scope") {
      if (!isRecord(input) || Object.keys(input).some((key) => key !== "captureIds") || !Array.isArray(input.captureIds) ||
          input.captureIds.length < 1 || input.captureIds.length > 25 || input.captureIds.some((id) => typeof id !== "string") ||
          new Set(input.captureIds).size !== input.captureIds.length || !context.messageId) {
        throw new CapabilityError("invalid", "用途釐清範圍格式不正確；沒有更改財務資料。 ");
      }
      const conversationId = getActiveConversationId();
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId || !conversationId) throw new CapabilityError("invalid", "目前對話或計劃範圍不相符。 ");
      const captures = [...input.captureIds].sort().map((captureId) => snapshot.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === captureId));
      if (captures.some((capture) => !capture || capture.conversationId !== conversationId || !["pending", "resolved"].includes(capture.status))) {
        throw new CapabilityError("conflict", "有項目不屬於目前對話或已被更改；沒有開啟澄清範圍。請重新讀取 Canvas。 ");
      }
      const captureRefs = captures.map((capture) => {
        const priorScope = capture.status === "resolved"
          ? [...snapshot.planning.pendingMonthlyCashflowClarificationScopes].reverse().find((scope) => scope.conversationId === conversationId &&
            scope.status === "resolved" && scope.captureRefs.some((ref) => ref.captureId === capture.captureId && ref.status === "saved" &&
              ref.recordId === capture.resolvedRecordIds.at(-1))) ?? null
          : null;
        return { captureId: capture.captureId, expectedVersion: capture.version, priorScopeId: priorScope?.scopeId ?? null };
      });
      if (captures.some((capture, index) => capture.status === "resolved" && captureRefs[index].priorScopeId === null)) {
        throw new CapabilityError("conflict", "已保存項目找不到仍有效的來源記錄；沒有開啟更正範圍。 ");
      }
      const scopeId = "monthly-expense-purpose-scope:" + createHash("sha256").update(conversationId + "\u0000" + context.messageId + "\u0000" +
        [...input.captureIds].sort().join("\u0000")).digest("hex").slice(0, 40);
      const opened = await store.openPendingMonthlyCashflowClarificationScope({ scopeId, planId: context.planId, conversationId,
        openingMessageId: context.messageId, captureRefs });
      throwPlanningStatus(opened, "用途釐清範圍未能開啟；沒有更改財務資料。 ");
      const readback = await store.getSnapshot();
      const persistedScope = readback.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId === scopeId);
      if (!persistedScope || persistedScope.captureRefs.length !== captures.length) throw new CapabilityError("error", "用途釐清範圍未能從本機資料重讀；沒有顯示保存成功。 ");
      return planningEnvelope({ type: "expense-purpose-scope", status: "open", scopeId, captureRefs: persistedScope.captureRefs,
        questionMessageIds: persistedScope.questionMessageIds, persisted: true, replayed: opened.replayed }, context, readback.plan.activeRevisionId);
    }

    if (capabilityId === "cashflow.prepare_expense_purpose_followup") {
      if (!isRecord(input) || Object.keys(input).some((key) => !["scopeId", "questionText"].includes(key)) ||
          typeof input.scopeId !== "string" || typeof input.questionText !== "string" || input.questionText.trim() !== input.questionText ||
          input.questionText.length < 8 || input.questionText.length > 240 || !context.messageId) {
        throw new CapabilityError("invalid", "用途澄清問題格式不正確。 ");
      }
      const conversationId = getActiveConversationId();
      const snapshot = await store.getSnapshot();
      const scope = snapshot.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === input.scopeId && item.conversationId === conversationId);
      if (!scope || !["open", "partially_resolved"].includes(scope.status)) throw new CapabilityError("conflict", "這項澄清範圍已過期或已處理。 ");
      const prepared = await store.preparePendingMonthlyCashflowClarificationQuestion({ scopeId: scope.scopeId, conversationId, messageId: context.messageId });
      throwPlanningStatus(prepared, "無法關聯這項後續問題；財務資料未更改。 ");
      const readback = await store.getSnapshot();
      if (!readback.planning.pendingMonthlyCashflowClarificationScopes.some((item) => item.scopeId === scope.scopeId && item.questionPromptMessageId === context.messageId)) {
        throw new CapabilityError("error", "後續問題關聯未能從本機資料重讀。 ");
      }
      return planningEnvelope({ type: "expense-purpose-scope", status: "question_prepared", scopeId: scope.scopeId,
        questionText: input.questionText, persisted: true }, context, readback.plan.activeRevisionId);
    }

    if (capabilityId === "cashflow.resolve_expense_purpose_scope") {
      if (!isRecord(input) || Object.keys(input).some((key) => !["scopeId", "items"].includes(key)) || typeof input.scopeId !== "string" ||
          !Array.isArray(input.items) || input.items.length < 1 || input.items.length > 25 || !context.messageId || !context.intakeCoverageSourceMessages) {
        throw new CapabilityError("invalid", "用途整理資料格式不正確；沒有保存資料。 ");
      }
      const conversationId = getActiveConversationId();
      const snapshot = await store.getSnapshot();
      const scope = snapshot.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === input.scopeId && item.conversationId === conversationId);
      const hasPriorAnswerReceipt = scope && snapshot.planning.receipts.some((receipt) => receipt.idempotencyKey ===
        "monthly-cashflow-purpose-scope:" + scope.scopeId + ":" + context.messageId);
      if (!scope || !["open", "partially_resolved", "awaiting_question", ...(hasPriorAnswerReceipt ? ["resolved"] : [])].includes(scope.status) || scope.questionMessageIds.length === 0) {
        throw new CapabilityError("conflict", "這項用途釐清範圍已過期，或目前對話尚未有可回應的助手問題；沒有保存資料。 ");
      }
      const messages = context.intakeCoverageSourceMessages;
      const currentIndex = messages.findIndex((message) => message?.messageId === context.messageId && message.role === "user" && message.content === context.currentUserText);
      const openingIndex = messages.findIndex((message) => message?.messageId === scope.openingMessageId && message.role === "user");
      const latestAssistantIndex = currentIndex < 0 ? -1 : messages.findLastIndex((message, index) => index < currentIndex && message?.role === "assistant");
      const latestAssistantId = latestAssistantIndex >= 0 ? messages[latestAssistantIndex]?.messageId : null;
      const linkedQuestionIndex = messages.findLastIndex((message, index) => index < currentIndex &&
        message.role === "assistant" && scope.questionMessageIds.includes(message.messageId));
      const interveningUser = linkedQuestionIndex >= 0 && messages.slice(linkedQuestionIndex + 1, currentIndex)
        .some((message) => message?.role === "user");
      const displaced = interveningUser || !scope.questionMessageIds.includes(latestAssistantId);
      // A delayed answer must identify a unique open question and a named member of it.
      // The model still selects the scope and proposes the classification of each item.
      const answer = context.currentUserText;
      const explicitReturn = displaced && /^(?:答返|回答|回到|講返|回覆|回應|接續)\s*(?:之前|剛才|頭先|上次|早前)/u.test(answer.trim()) &&
        !/(?:唔好|不要|不用|假設|如果|不改|取消|[?？])/u.test(answer) &&
        snapshot.planning.pendingMonthlyCashflowClarificationScopes.filter(candidate =>
          candidate.conversationId === conversationId && ["open", "partially_resolved", "awaiting_question"].includes(candidate.status)).length === 1 &&
        scope.captureRefs.some(ref => input.items.some(item => item?.captureId === ref.captureId) &&
          snapshot.planning.pendingMonthlyCashflowCaptures.some(capture => capture.captureId === ref.captureId &&
            capture.status === "pending" && capture.version === ref.expectedVersion && capture.label && answer.includes(capture.label)));
      if (currentIndex < 0 || openingIndex < 0 || linkedQuestionIndex <= openingIndex || (displaced && !explicitReturn)) {
        throw new CapabilityError("conflict", "目前回覆並非緊接這項用途範圍已關聯的助手問題；沒有保存資料。 ");
      }
      if (input.items.some((item) => !isRecord(item) || Object.keys(item).some((key) => !["captureId", "purpose", "categoryId", "currencyExcerpt"].includes(key)) ||
          typeof item.captureId !== "string" || !(item.purpose === null || ["budget", "actual"].includes(item.purpose)) ||
          !(item.categoryId === null || MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS.expense.some((category) => category.id === item.categoryId)) ||
          !(item.currencyExcerpt === null || typeof item.currencyExcerpt === "string"))) {
        throw new CapabilityError("invalid", "用途分類項目的欄位不正確；沒有保存資料。 ");
      }
      if (new Set(input.items.map((item) => item.captureId)).size !== input.items.length) throw new CapabilityError("invalid", "用途分類清單有重複項目；沒有保存資料。 ");
      const activeRefs = new Map(scope.captureRefs.filter((ref) => ["open", "needs_currency"].includes(ref.status) || hasPriorAnswerReceipt && ref.status === "saved")
        .map((ref) => [ref.captureId, ref]));
      const rejected = [];
      const normalizedItems = [];
      for (const item of input.items) {
        const ref = activeRefs.get(item.captureId);
        const capture = snapshot.planning.pendingMonthlyCashflowCaptures.find((candidate) => candidate.captureId === item.captureId);
        if (!ref || !capture || capture.version !== ref.expectedVersion || !["pending", "resolved"].includes(capture.status)) {
          rejected.push({ captureId: item.captureId, status: "rejected", reason: "stale_or_out_of_scope" });
          continue;
        }
        let currency = null;
        let allowCurrencyChange = false;
        if (item.currencyExcerpt !== null) {
          if (typeof item.currencyExcerpt !== "string" || item.currencyExcerpt.length < 1 || item.currencyExcerpt.length > 120 ||
              !context.currentUserText.includes(item.currencyExcerpt)) {
            rejected.push({ captureId: item.captureId, status: "rejected", reason: "currency_source_not_in_current_answer" });
            continue;
          }
          currency = explicitCurrencyCode(item.currencyExcerpt);
          if (!currency) {
            rejected.push({ captureId: item.captureId, status: "rejected", reason: "currency_not_explicit" });
            continue;
          }
          allowCurrencyChange = currency !== capture.currency;
        }
        const nextCurrency = currency ?? capture.currency;
        const purpose = item.purpose;
        if (purpose === null && !currency) {
          rejected.push({ captureId: item.captureId, status: "rejected", reason: "purpose_unresolved" });
          continue;
        }
        if (purpose !== null && purpose !== "budget" && purpose !== "actual") {
          rejected.push({ captureId: item.captureId, status: "rejected", reason: "purpose_invalid" });
          continue;
        }
        const month = purpose === null ? null : purpose === "budget"
          ? currentHongKongDate().slice(0, 7)
          : previousCalendarMonth(currentHongKongDate().slice(0, 7));
        normalizedItems.push({ captureId: item.captureId, purpose, categoryId: purpose === null ? null : item.categoryId ?? "unclassified",
          currency, month, allowCurrencyChange });
      }
      if (!normalizedItems.length) {
        return planningEnvelope({ type: "expense-purpose-scope-resolution", status: "rejected", scopeId: scope.scopeId,
          outcomes: rejected, needsFollowup: true, savedCount: 0, excludedFromCalculations: true, persisted: false }, context, snapshot.plan.activeRevisionId);
      }
      context.onNonCancellableOperation?.(capabilityId);
      const stableBatchId = "expense-purpose:" + createHash("sha256").update(scope.scopeId + "\u0000" + context.messageId).digest("hex").slice(0, 40);
      const saved = await store.resolvePendingMonthlyCashflowPurposeScope({ scopeId: scope.scopeId, conversationId, answerMessageId: context.messageId,
        expectedRevisionId: snapshot.plan.activeRevisionId, sourceRef: conversationId, batchId: stableBatchId,
        payloadHash: planningPayloadHash({ scopeId: scope.scopeId, answerMessageId: context.messageId,
          items: [...normalizedItems].sort((left, right) => left.captureId.localeCompare(right.captureId)) }),
        items: [...normalizedItems].sort((left, right) => left.captureId.localeCompare(right.captureId)) });
      if (saved.status === "rejected") {
        return planningEnvelope({ type: "expense-purpose-scope-resolution", status: "rejected", scopeId: scope.scopeId,
          outcomes: [...(saved.rejected ?? []), ...rejected], rejected: [...(saved.rejected ?? []), ...rejected], savedCount: 0,
          needsFollowup: true, persisted: false }, context, snapshot.plan.activeRevisionId);
      }
      if (saved.status !== "ok" && saved.status !== "partial") throwPlanningStatus(saved, "用途整理未能保存；未變更其他已記錄資料。 ");
      const readback = await store.getSnapshot();
      const persistedScope = readback.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === scope.scopeId);
      const readbackOutcomes = saved.outcomes ?? (saved.replayed ? (saved.records ?? []).map(({ record, receipt }) => ({
        captureId: persistedScope.captureRefs.find((ref) => ref.recordId === record?.recordId)?.captureId ?? null,
        status: "unchanged", recordId: record?.recordId ?? null, receiptId: receipt?.receiptId ?? null
      })) : []);
      const durable = (saved.records ?? []).every(({ record, receipt }) => Boolean(record && receipt && receipt.entityType === "monthly_cashflow_record" &&
        receipt.entityId === record.recordId && readback.planning.monthlyCashflowRecords.some((candidate) => candidate.recordId === record.recordId && candidate.status === "saved") &&
        readback.planning.receipts.some((candidate) => candidate.receiptId === receipt.receiptId && candidate.entityId === record.recordId)));
      const scopeReceipt = readback.planning.receipts.find((receipt) => receipt.receiptId === saved.scopeReceipt?.receiptId &&
        receipt.entityType === "monthly_cashflow_clarification_scope" && receipt.entityId === scope.scopeId);
      if (!persistedScope || !scopeReceipt || persistedScope.receiptId !== scopeReceipt.receiptId || !durable) {
        throw new CapabilityError("error", "用途分類未能通過保存回條和本機重讀核對；沒有顯示保存成功。 ");
      }
      const outcomes = [...readbackOutcomes, ...rejected];
      const unresolvedCaptureIds = persistedScope.captureRefs.filter((ref) => ["open", "needs_currency"].includes(ref.status)).map((ref) => ref.captureId);
      const resolutionStatus = saved.status === "partial" || rejected.length || unresolvedCaptureIds.length ? "partial" : saved.status;
      return planningEnvelope({ type: "expense-purpose-scope-resolution", status: resolutionStatus, scopeId: scope.scopeId,
        outcomes, savedCount: outcomes.filter((item) => item.status === "saved").length,
        unchangedCount: outcomes.filter((item) => item.status === "unchanged").length,
        needsCurrency: outcomes.filter((item) => item.status === "needs_currency").map((item) => item.captureId),
        rejected: outcomes.filter((item) => item.status === "rejected"), needsFollowup: persistedScope.status !== "resolved",
        unresolvedCaptureIds,
        scopeReceiptId: scopeReceipt.receiptId,
        recordReceipts: (saved.records ?? []).map(({ record, receipt }) => ({ recordId: record.recordId, receiptId: receipt.receiptId })),
        records: (saved.records ?? []).map(({ record }) => ({ recordId: record.recordId, recordKind: record.recordKind,
          categoryId: record.categoryId, label: record.customLabel ?? record.categoryId, amountMinor: record.amountMinor,
          currency: record.currency, month: record.month })), persisted: true, replayed: saved.replayed }, context, readback.plan.activeRevisionId);
    }

    if (capabilityId === "cashflow.record_monthly_actual") {
      const fullText = context.currentUserText?.trim() ?? "";
      const source = fullText.replace(/。\s*[\p{L} ]{0,24}(?:如何|怎樣|點樣|點)(?:檢視|規劃|安排|分析|比較|改善|分配|準備)[？?]$/u,"。");
      const reject = () => { throw new CapabilityError("needs_user_input", "未能核對已結束月份、整月實際支出、分類或幣別，沒有寫入。"); };
      if (!isRecord(input) || Object.keys(input).some(k => !["month","categoryId","sourceExcerpt"].includes(k)) ||
          !context.messageId || context.conversationId !== getActiveConversationId() ||
          explicitlyDeclinesPlanSave(fullText) || /(?:不|唔|勿|別|莫|禁止|拒絕|假設|如果|示例|例子)/u.test(fullText.slice(source.length)) ||
          typeof input.sourceExcerpt !== "string" ||
          !source.startsWith(input.sourceExcerpt) || input.sourceExcerpt.length > 320) reject();
      // Validate the complete declaration, not a model-selected substring inside a quote or denial.
      const match = source.match(/^(?:請記錄|請記低|記錄)?\s*(上個月|上月|上個月份)?\s*(?:即\s*)?(?:(\d{4})\s*(?:年|-)\s*(\d{1,2})\s*月?)?\s*(?:全月|整月)?\s*([\p{L} ]{1,20}?)\s*(?:全月|整月)?實際(?:開支|支出|花咗|花了|用了|用咗|合計|總額)?\s*(?:係|是|為)?\s*(港幣|港元|HKD|HK\$)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*(?:元|蚊)?(?:[，,]\s*預算不變)?[。.!！]?$/iu);
      if (!match || !match[1] && !match[2] || !source.slice(input.sourceExcerpt.length).match(/^(?:[，,]\s*預算不變)?[。.!！]?$/u) ||
          !Object.hasOwn(MONTHLY_CASHFLOW_CATEGORY_SOURCE_TERMS.expense,input.categoryId) ||
          !input.sourceExcerpt.includes(match[4]) || !input.sourceExcerpt.includes("實際") ||
          !MONTHLY_CASHFLOW_CATEGORY_SOURCE_TERMS.expense[input.categoryId]?.includes(match[4].trim())) reject();
      const current = currentHongKongDate().slice(0,7);
      const previous = previousCalendarMonth(current);
      const month = match[2] ? match[2] + "-" + match[3].padStart(2,"0") : previous;
      if (input.month !== month || month >= current || (match[1] && month !== previous) ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) reject();
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId || snapshot.plan.currency !== "HKD") reject();
      if (context.planStartRevision !== undefined && context.planStartRevision !== snapshot.plan.activeRevisionId)
        throw new CapabilityError("conflict","計劃資料已更新，沒有覆蓋較新的記錄。");
      const amountMinor = parseMoneyToCents(match[6] + (match[7] ? "." + match[7] : ""));
      const categoryId = input.categoryId;
      const existing = snapshot.planning.monthlyCashflowRecords.filter(r => r.status === "saved" &&
        r.recordKind === "actual" && r.flowType === "expense" && r.categoryId === categoryId && r.month === month);
      if (snapshot.planning.pendingMonthlyCashflowCaptures.some(c => c.status === "pending" &&
          c.conversationId === context.conversationId && c.amountMinor === amountMinor)) reject();
      if (existing.length) {
        if(context.planStartRevision!==undefined && existing.length===1 && existing[0].currency==="HKD" &&
            existing[0].customLabel===null && existing[0].amountMinor!==amountMinor)
          throw new CapabilityError("conflict","該月已有不同金額，未覆蓋原有記錄。",{
            actualConflict:{recordId:existing[0].recordId,month,categoryId,amountMinor,revisionId:snapshot.plan.activeRevisionId}
          });
        if (existing.length !== 1 || existing[0].amountMinor !== amountMinor || existing[0].currency !== "HKD" ||
            existing[0].customLabel !== null) throw new CapabilityError("conflict", "該月已有實際支出，未覆蓋原有記錄。");
        return planningEnvelope({type:"monthly-cashflow-save",status:"unchanged",recordKind:"actual",month,
          savedCount:0,unchangedCount:1,records:[],unchangedIds:[existing[0].recordId]},context,snapshot.plan.activeRevisionId);
      }
      const inputs = [{recordKind:"actual",flowType:"expense",categoryId,customLabel:null,month,
        amountMinor,currency:"HKD",certainty:"estimate",supersedesRecordId:null}];
      context.onNonCancellableOperation?.(capabilityId);
      const saved = await store.createMonthlyCashflowBatch({inputs,expectedRevisionId:snapshot.plan.activeRevisionId,
        sourceRef:context.conversationId,batchId:"monthly-actual-tool:"+context.runId+":"+month+":"+categoryId,
        payloadHash:planningPayloadHash({inputs})});
      throwPlanningStatus(saved,"未能記錄整月實際支出。");
      return planningEnvelope({type:"monthly-cashflow-save",status:"saved",recordKind:"actual",month,
        savedCount:1,unchangedCount:0,receipts:saved.receipts.map(({receiptId,entityId})=>({receiptId,entityId})),
        records:saved.monthlyCashflowRecords.map(r=>({recordId:r.recordId,categoryId,
          label:match[4].trim(),amountMinor:r.amountMinor,currency:r.currency,month:r.month,recordKind:r.recordKind})),
        planRevisionId:saved.planRevisionId,replayed:saved.replayed},context,saved.planRevisionId);
    }
    if (capabilityId === "cashflow.record_monthly_budget_batch") {
      if (!isRecord(input) || Object.keys(input).some((key) => !["entries", "currencyClarificationExcerpt", "sharedCurrencyExcerpt", "purposeClarificationExcerpt"].includes(key)) || !Array.isArray(input.entries) ||
          input.entries.length < 1 || input.entries.length > 25) {
        throw new CapabilityError("invalid", "分類月度預算格式不正確；沒有保存資料。");
      }
      if (expensePurposeScopeV2Enabled() && input.entries.some((entry) => entry?.captureId)) {
        throw new CapabilityError("needs_user_input", "待整理開支請使用 cashflow.resolve_expense_purpose_scope，這個預算工具不處理跨輪用途釐清。 ");
      }
      const clarifiedCurrency = monthlyBudgetCurrencyClarification(context, input.currencyClarificationExcerpt);
      const purposeClarification = expensePurposeScopeV2Enabled() ? null : monthlyCashflowPurposeClarification(context, input.purposeClarificationExcerpt);
      const sharedCurrency = monthlyBudgetSharedCurrency(context, input.sharedCurrencyExcerpt, input.entries);
      const userSources = conversationUserSources(context);
      const currentMessageDescribesBudget = /(?:預算|budget|預留)/iu.test(context.currentUserText ?? "");
      const currentMessageDescribesMonthly = MONTHLY_BASIS.test(context.currentUserText ?? "") ||
        /(?:今個月|今月|本月|這個月|这个月|this month)/iu.test(context.currentUserText ?? "");
      const historyDescribesMonthlyBudget = userSources.some((source) =>
        /(?:預算|budget|預留)/iu.test(source) && MONTHLY_BASIS.test(source));
      const isBoundCurrencyFollowUp = clarifiedCurrency !== null && historyDescribesMonthlyBudget;
      if (!currentMessageDescribesBudget && !isBoundCurrencyFollowUp && !purposeClarification) {
        throw new CapabilityError("needs_user_input", "我未能判斷這些金額是預算還是已發生的實際開支；資料沒有保存。", { reason: "budget_or_actual_unclear" });
      }
      if (!currentMessageDescribesMonthly && !isBoundCurrencyFollowUp && !purposeClarification) {
        throw new CapabilityError("needs_user_input", "我未能確定這些預算是否按月；資料沒有保存。", { reason: "monthly_cadence_unclear" });
      }
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符；沒有保存資料。");
      verifyPlanBatch(context,snapshot,input.entries,getActiveConversationId());
      if (expensePurposeScopeV2Enabled()) {
        const pendingSourceExcerpts = new Set(snapshot.planning.pendingMonthlyCashflowCaptures
          .filter((capture) => capture.conversationId === getActiveConversationId() && capture.status === "pending")
          .map((capture) => capture.sourceExcerpt));
        if (input.entries.some((entry) => entry.captureId || pendingSourceExcerpts.has(entry.sourceExcerpt))) {
          throw new CapabilityError("needs_user_input", "待整理項目必須通過有效用途 scope 轉成預算或實際；沒有重複新增。 ");
        }
      }
      const month = currentHongKongDate().slice(0, 7);
      const seen = new Set();
      const pendingCaptures = snapshot.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.status === "pending");
      const entries = input.entries.map((candidate) => {
        if (candidate?.captureId === undefined) return validateMonthlyBudgetEntry(candidate, context, snapshot.plan.currency, clarifiedCurrency, sharedCurrency);
        if (typeof candidate.captureId !== "string") throw new CapabilityError("invalid", "待整理開支識別資料格式不正確；沒有保存資料。 ");
        const capture = pendingCaptures.find((item) => item.captureId === candidate.captureId);
        if (!capture || candidate.sourceExcerpt !== capture.sourceExcerpt) {
          throw new CapabilityError("conflict", "待整理開支與目前資料不相符；沒有保存預算。請重新讀取 Canvas 資料。 ");
        }
        const { captureId, ...entry } = candidate;
        const sourceText = userSources.find((source) => source.includes(capture.sourceExcerpt));
        const statedWholeCurrency = explicitWholeMessageCurrency(sourceText);
        const validated = validateMonthlyBudgetEntry(entry, context, snapshot.plan.currency, clarifiedCurrency, sharedCurrency ?? statedWholeCurrency);
        if (validated.amountMinor !== capture.amountMinor || (capture.currency !== null && validated.currency !== capture.currency)) {
          throw new CapabilityError("invalid", "預算金額或幣別與原待整理項目不相符；沒有保存資料。 ");
        }
        return { ...validated, captureId };
      });
      const inputs = [];
      const captureBindings = [];
      const unchangedIds = [];
      for (const entry of entries) {
        if (/(?:更正|改為|改成|取代|修正)/u.test(context.currentUserText ?? "") && !entry.captureId) {
          const candidates = snapshot.planning.monthlyCashflowRecords.filter(record =>
            record.status === "saved" && record.recordKind === "budget" && record.month === month &&
            record.categoryId === entry.categoryId && record.flowType === entry.flowType);
          const matching = candidates.filter(record => record.customLabel && entry.sourceExcerpt.includes(record.customLabel));
          const target = matching.length === 1 ? matching[0] :
            candidates.length === 1 && !candidates[0].customLabel && !entry.customLabel ? candidates[0] : null;
          if (!target || !context.currentUserText.includes(entry.sourceExcerpt)) {
            throw new CapabilityError("needs_user_input", "未能唯一識別要更正的本月預算，請指出原有項目名稱。");
          }
          entry.customLabel = target.customLabel ?? null;
        }
        const key = [entry.flowType, entry.categoryId, entry.customLabel ?? ""].join("\u0000");
        if (seen.has(key)) throw new CapabilityError("invalid", "同一分類和標籤在這組預算中重複；沒有保存資料。");
        seen.add(key);
        const active = snapshot.planning.monthlyCashflowRecords.find((record) => record.status === "saved" &&
          record.recordKind === "budget" && record.flowType === entry.flowType && record.categoryId === entry.categoryId &&
          (record.customLabel ?? null) === (entry.customLabel ?? null) && record.month === month) ?? null;
        if (active && active.amountMinor === entry.amountMinor && active.currency === entry.currency && !entry.captureId) {
          unchangedIds.push(active.recordId);
          continue;
        }
        const inputIndex = inputs.length;
        inputs.push({ recordKind: "budget", flowType: entry.flowType, categoryId: entry.categoryId, customLabel: entry.customLabel,
          month, amountMinor: entry.amountMinor, currency: entry.currency, certainty: "estimate", supersedesRecordId: active?.recordId ?? null });
        if (entry.captureId) captureBindings.push({ captureId: entry.captureId, inputIndex });
      }
      if (!inputs.length) return planningEnvelope({ type: "monthly-cashflow-save", status: "unchanged", recordKind: "budget", month,
        savedCount: 0, unchangedCount: entries.length, records: [], unchangedIds }, context, snapshot.plan.activeRevisionId);
      context.onNonCancellableOperation?.(capabilityId);
      const saved = await store.createMonthlyCashflowBatch({
        inputs, expectedRevisionId: snapshot.plan.activeRevisionId,
        sourceRef: getActiveConversationId() ?? "session-run:" + context.runId,
        batchId: "monthly-cashflow-tool:" + context.runId,
        payloadHash: planningPayloadHash({ inputs, captureBindings }), captureBindings
      });
      throwPlanningStatus(saved, "分類月度預算未能保存；其他已記錄資料不受影響。");
      return planningEnvelope({ type: "monthly-cashflow-save", status: "saved", recordKind: "budget", month,
        ...(context.planStartRevision!==undefined ? {receipts:saved.receipts.map(({receiptId,entityId})=>({receiptId,entityId}))} : {}),
        savedCount: saved.monthlyCashflowRecords.length, unchangedCount: entries.length - inputs.length,
        records: saved.monthlyCashflowRecords.map((record) => ({ recordId: record.recordId, categoryId: record.categoryId, label: record.customLabel ??
          MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS.expense.find((category) => category.id === record.categoryId)?.label ?? record.categoryId,
        amountMinor: record.amountMinor, currency: record.currency, month: record.month })),
        planRevisionId: saved.planRevisionId, replayed: saved.replayed }, context, saved.planRevisionId);
    }

    if (capabilityId === "cashflow.get_monthly_overview" || capabilityId === "plan.get_summary" || capabilityId === "planning.get_scope" ||
        capabilityId === "planning.get_coverage" ||
        capabilityId === "plan.get_assets_liabilities" || capabilityId === "plan.get_revision" ||
        capabilityId === "evidence.trace_item" ||
        capabilityId === "evidence.list_assumptions" || capabilityId === "intake.get_form_schema" ||
        capabilityId === "canvas.show_receipt" || capabilityId === "comparison.review") {
      const snapshot = await store.getSnapshot();
      dataVersion = snapshot.plan.activeRevisionId;
      if (!isRecord(input)) throw new CapabilityError("invalid", "查詢格式不正確。");
      if (capabilityId === "cashflow.get_monthly_overview") {
        if (Object.keys(input).some((key) => key !== "month") ||
            (input.month !== undefined && (typeof input.month !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(input.month)))) {
          throw new CapabilityError("invalid", "月份必須使用 YYYY-MM 格式。");
        }
        const month = input.month ?? currentHongKongDate().slice(0, 7);
        result = buildMonthlyCashflowOverview(snapshot.planning.monthlyCashflowRecords, month, snapshot.plan.activeRevisionId);
      } else if (capabilityId === "plan.get_summary") {
        if (Object.keys(input).length) throw new CapabilityError("invalid", "計劃摘要不接受其他輸入。");
        result = { type: "plan-summary", planId: snapshot.plan.planId, currency: snapshot.plan.currency, scopeStatus: snapshot.plan.scopeStatus,
          householdCompleteness: snapshot.plan.householdCompleteness, activeRevisionId: snapshot.plan.activeRevisionId,
          revisionNumber: snapshot.plan.revisionNumber, factCount: Object.keys(snapshot.facts).length, memberCount: snapshot.members.length,
          receiptCount: snapshot.receiptCount, analysisCount: snapshot.analysisCount, scenarioCount: snapshot.scenarios.length,
          actualObservationCount: snapshot.actualObservations.length, financialFactCount: snapshot.planning.financialFacts.filter((fact) => fact.status === "saved").length, goalCount: snapshot.planning.goals.length,
          reviewSessionCount: snapshot.planning.reviewSessions.length, financialItemCount: snapshot.planning.financialItems.length,
          balanceObservationCount: snapshot.planning.balanceObservations.length, projectionRunCount: snapshot.planning.projectionRuns.length, readOnly: true };
      } else if (capabilityId === "planning.get_scope") {
        if (Object.keys(input).length) throw new CapabilityError("invalid", "計劃範圍查詢不接受其他輸入。");
        result = { type: "scope-summary", status: snapshot.plan.scopeStatus ?? "unknown", householdCompleteness: snapshot.plan.householdCompleteness ?? "unknown",
          participantCount: snapshot.members.length, participants: snapshot.members.map(({ personId, relationship, planningInclusion }) => ({ personId, relationship, planningInclusion })), readOnly: true };
      } else if (capabilityId === "planning.get_coverage") {
        if (Object.keys(input).length) throw new CapabilityError("invalid", "資料覆蓋查詢不接受其他輸入。");
        const asOfDate = currentHongKongDate();
        const fields = BUDGET_FORM.fields.map((field) => {
          const fact = snapshot.facts?.[field.fieldId] ?? null;
          const definition = BUDGET_FIELD_DEFINITION_BY_ID[field.fieldId];
          return { fieldId: field.fieldId, label: field.label, status: !fact ? "not_provided" : fact.amountCents === null ? "explicitly_unknown" : "provided",
            requiredForAnalysis: field.requiredForAnalysis, effectiveMonth: fact?.validFrom ?? null,
            sourceLabel: fact?.sourceLabel ?? null,
            declaredValidityPeriod: fact ? { asOfDate, status: assessDeclaredValidityPeriod(fact, asOfDate) } : null,
            freshnessStatus: fact ? "not_assessed" : null,
            definition: definition ? { meaning: definition.meaning, valueKind: definition.valueKind, dataScope: definition.dataScope, unit: definition.unit,
              currency: definition.currency, cadence: definition.cadence, temporalBasis: definition.temporalBasis, temporalRole: definition.temporalRole } : null };
        });
        const requiredBudgetFields = fields.filter((field) => field.requiredForAnalysis);
        const missingOrUnknownRequiredFields = requiredBudgetFields.filter((field) => field.status !== "provided");
        const outOfPeriodRequiredFields = requiredBudgetFields.filter((field) =>
          ["expired", "not_yet_valid"].includes(field.declaredValidityPeriod?.status));
        result = { type: "budget-coverage", revisionId: dataVersion, scopeStatus: snapshot.plan.scopeStatus ?? "unknown",
          householdCompleteness: snapshot.plan.householdCompleteness ?? "unknown", fields,
          actualCashObservations: { count: snapshot.actualObservations.length, status: snapshot.actualObservations.length ? "recorded" : "not_recorded" },
          counts: { provided: fields.filter((item) => item.status === "provided").length, explicitlyUnknown: fields.filter((item) => item.status === "explicitly_unknown").length,
            notProvided: fields.filter((item) => item.status === "not_provided").length,
            requiredNotProvided: missingOrUnknownRequiredFields.length },
          budgetCandidateInputCoverage: {
            analysisSchemaId: BUDGET_FORM.formId,
            schemaVersion: BUDGET_FORM.schemaVersion,
            status: missingOrUnknownRequiredFields.length ? "required_inputs_missing_or_unknown" :
              outOfPeriodRequiredFields.length ? "required_inputs_outside_declared_period" : "required_inputs_present",
            requiredFieldIds: requiredBudgetFields.map((field) => field.fieldId),
            missingOrUnknownRequiredFieldIds: missingOrUnknownRequiredFields.map((field) => field.fieldId),
            outOfPeriodRequiredFieldIds: outOfPeriodRequiredFields.map((field) => field.fieldId),
            freshnessStatus: "not_assessed",
            calcPolicyId: CALC_POLICY_ID,
            calcPolicyReviewStatus: CALC_POLICY_REVIEW_STATUS,
            resultAuthority: "candidate_input_coverage_only"
          },
          readOnly: true };
        result.financialProfile = {
          asOfDate,
          freshnessStatus: "not_assessed",
          fieldDictionary: {
            dictionaryId: BUDGET_FIELD_DICTIONARY.dictionaryId,
            version: BUDGET_FIELD_DICTIONARY.version,
            scope: BUDGET_FIELD_DICTIONARY.scope,
            completeness: BUDGET_FIELD_DICTIONARY.completeness,
            purpose: BUDGET_FIELD_DICTIONARY.purpose
          },
          registeredFieldDictionaries: FINANCIAL_FIELD_DICTIONARIES.map(({ dictionaryId, version, scope, completeness, purpose }) => ({
            dictionaryId, version, scope, completeness, purpose
          })),
          dataTaxonomy: {
            version: FINANCIAL_PLANNING_TAXONOMY_VERSION,
            authority: "record_taxonomy_only",
            calculationPolicyStatus: "not_defined_by_taxonomy",
            goalCategories: GOAL_CATEGORY_DEFINITIONS,
            financialItemKinds: FINANCIAL_ITEM_KIND_DEFINITIONS,
            projectionMetrics: PROJECTION_METRIC_DEFINITIONS
          },
          financialItemCount: snapshot.planning.financialItems.length,
          assetCount: snapshot.planning.financialItems.filter((item) => snapshot.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === item.currentRevisionId)?.kind === "asset").length,
          liabilityCount: snapshot.planning.financialItems.filter((item) => snapshot.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === item.currentRevisionId)?.kind === "liability").length,
          incomeCount: snapshot.planning.financialItems.filter((item) => snapshot.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === item.currentRevisionId)?.kind === "income").length,
          expenseCount: snapshot.planning.financialItems.filter((item) => snapshot.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === item.currentRevisionId)?.kind === "expense").length,
          itemRecordInventory: {
            status: "record_presence_only",
            completenessAssessment: "not_assessed",
            calculationReadiness: "not_assessed",
            kinds: buildFinancialItemRecordInventory(snapshot, asOfDate)
          },
          balanceObservationCount: snapshot.planning.balanceObservations.length,
          financialFactCount: snapshot.planning.financialFacts.filter((fact) => fact.status === "saved").length,
          factsByField: (() => {
            const groups = new Map();
            for (const fact of snapshot.planning.financialFacts.filter((item) => item.status === "saved")) {
              const definition = Object.hasOwn(FINANCIAL_FIELD_DEFINITION_BY_ID, fact.fieldId) ? FINANCIAL_FIELD_DEFINITION_BY_ID[fact.fieldId] : null;
              let group = groups.get(fact.fieldId);
              if (!group) {
                group = {
                  fieldId: fact.fieldId,
                  label: definition?.label ?? null,
                  dictionaryStatus: !definition ? "unregistered" : definition.temporalRole === "scenario_input" ? "scenario_input_only" :
                    definition.dataScope === "financial_item" ? "financial_item_field" : "budget_field",
                  count: 0,
                  validityPeriodCounts: { within_declared_period: 0, expired: 0, not_yet_valid: 0, no_declared_period: 0 }
                };
                groups.set(fact.fieldId, group);
              }
              group.count += 1;
              group.validityPeriodCounts[assessDeclaredValidityPeriod(fact, asOfDate)] += 1;
            }
            return [...groups.values()].sort((left, right) => left.fieldId.localeCompare(right.fieldId));
          })(),
          registeredFinancialFactFieldInventory: buildRegisteredFinancialFactFieldInventory(snapshot.planning.financialFacts, asOfDate),
          totals: null,
          status: snapshot.planning.financialItems.length || snapshot.planning.financialFacts.some((fact) => fact.status === "saved") ? "partial" : "not_collected",
          statusMeaning: "record_inventory_only",
          completenessAssessment: { status: "not_assessed", policyId: null, reasonCode: "no_approved_profile_readiness_policy" }
        };
        const financialReadinessEvidence = buildFinancialRequirementEvidence(snapshot, asOfDate);
        const holisticInputRequirementCoverage = assessHolisticDataRequirementCoverage({
          jurisdiction: null,
          evidence: financialReadinessEvidence,
          asOfDate,
          policies: FINANCIAL_DATA_REQUIREMENT_POLICIES,
          fieldDictionaries: FINANCIAL_FIELD_DICTIONARIES
        });
        result.analysisReadiness = {
          asOfDate,
          resultAuthority: "data_requirement_coverage_only",
          policyRegistryId: FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_ID,
          policyRegistryVersion: FINANCIAL_DATA_REQUIREMENT_POLICY_REGISTRY_VERSION,
          holisticReview: { status: holisticInputRequirementCoverage.status, policyId: holisticInputRequirementCoverage.policyId,
            policyVersion: holisticInputRequirementCoverage.policyVersion, reasonCode: holisticInputRequirementCoverage.reasonCode,
            inputRequirementCoverage: holisticInputRequirementCoverage, calculationReadiness: "not_assessed" },
          goals: snapshot.planning.goals.map((goal) => {
            const goalRevision = snapshot.planning.goalRevisions.find((revision) => revision.goalRevisionId === goal.currentRevisionId) ?? null;
            const inputRequirementCoverage = assessGoalDataRequirementCoverage({
              goalCategory: goalRevision?.category ?? null,
              jurisdiction: null,
              evidence: financialReadinessEvidence,
              asOfDate,
              policies: FINANCIAL_DATA_REQUIREMENT_POLICIES,
              fieldDictionaries: FINANCIAL_FIELD_DICTIONARIES
            });
            return {
              goalId: goal.goalId,
              goalCategory: goalRevision?.category ?? null,
              status: inputRequirementCoverage.status,
              policyId: inputRequirementCoverage.policyId,
              policyVersion: inputRequirementCoverage.policyVersion,
              reasonCode: inputRequirementCoverage.reasonCode,
              inputRequirementCoverage,
              calculationReadiness: { status: "not_assessed", reasonCode: "no_approved_goal_calculation_policy" }
            };
          })
        };
      } else if (capabilityId === "plan.get_assets_liabilities") {
        if (Object.keys(input).length) throw new CapabilityError("invalid", "資產負債查詢不接受其他輸入。");
        const financialItems = snapshot.planning.financialItems.map((item) => ({
          financialItemId: item.financialItemId,
          currentRevision: snapshot.planning.financialItemRevisions.find((revision) => revision.financialItemRevisionId === item.currentRevisionId) ?? null,
          observations: snapshot.planning.balanceObservations.filter((observation) => observation.financialItemId === item.financialItemId).map(presentBalanceObservation)
        }));
        result = { type: "assets-liabilities-summary", financialFacts: snapshot.planning.financialFacts.filter((fact) => fact.status === "saved").map((fact) =>
          presentFinancialFact(fact, currentHongKongDate(), financialItemCurrentRevision(snapshot, fact.financialItemId))), financialItems,
          assets: snapshot.actualObservations.map((item) => ({ observationId: item.observationId,
            type: item.scopeId, label: item.accountLabel, amountCents: item.amountCents, currency: item.currency, asOfDate: item.asOfDate,
            supersedesObservationId: item.supersedesObservationId })),
          assetCoverage: financialItems.some((item) => item.currentRevision?.kind === "asset") || snapshot.actualObservations.length ? "partial_observations_only" : "not_collected",
          liabilities: financialItems.filter((item) => item.currentRevision?.kind === "liability"),
          liabilityCoverage: financialItems.some((item) => item.currentRevision?.kind === "liability") ? "partial" : "not_collected",
          totals: null, readOnly: true };
      } else if (capabilityId === "plan.get_revision") {
        if (Object.keys(input).some((key) => key !== "revisionId") || (input.revisionId !== undefined && typeof input.revisionId !== "string")) throw new CapabilityError("invalid", "版本查詢格式不正確。");
        const revisionId = input.revisionId ?? snapshot.plan.activeRevisionId;
        const revision = revisionId ? await store.getRevision(revisionId) : null;
        if (revisionId && !revision) throw new CapabilityError("unavailable", "找不到這個本機版本。");
        const receipt = revision ? snapshot.receipts.find((item) => item.revisionId === revision.revisionId) ?? null : null;
        const pinnedFinancialFacts = revision
          ? revision.financialFactIds.map((factId) => snapshot.planning.financialFacts.find((fact) => fact.factId === factId)).filter(Boolean)
            .map((fact) => presentFinancialFact({ ...fact, status: "saved" }, revision.createdAt.slice(0, 10),
              financialItemCurrentRevision(snapshot, fact.financialItemId)))
          : [];
        result = { type: "revision-summary", revision: revision ? { revisionId: revision.revisionId, revisionNumber: revision.revisionNumber,
          parentRevisionId: revision.parentRevisionId, command: revision.command, createdAt: revision.createdAt, scopeStatus: revision.scopeStatus,
          householdCompleteness: revision.householdCompleteness, fields: Object.values(revision.facts).map((fact) => ({ fieldId: fact.fieldId,
            status: fact.amountCents === null ? "explicitly_unknown" : "provided", amountCents: fact.amountCents, sourceLabel: fact.sourceLabel })),
          financialFacts: pinnedFinancialFacts } : null,
          receipt: receipt ? { receiptId: receipt.receiptId, status: receipt.status, committedAt: receipt.committedAt, changedFields: receipt.changedFields } : null, readOnly: true };
      } else if (capabilityId === "evidence.trace_item") {
        if (Object.keys(input).length !== 1 || typeof input.itemId !== "string" || input.itemId.length < 1 || input.itemId.length > 120) throw new CapabilityError("invalid", "來源識別資料格式不正確。");
        const itemId = input.itemId;
        const revision = snapshot.revisions.find((item) => item.revisionId === itemId) ? await store.getRevision(itemId) : null;
        let fact = Object.values(snapshot.facts).find((item) => item.factId === itemId) ?? null;
        if (!fact) {
          for (const revisionSummary of [...snapshot.revisions].reverse()) {
            const historical = await store.getRevision(revisionSummary.revisionId);
            fact = Object.values(historical?.facts ?? {}).find((item) => item.factId === itemId) ?? null;
            if (fact) break;
          }
        }
        const receipt = snapshot.receipts.find((item) => item.receiptId === itemId) ?? null;
        const planningReceipt = snapshot.planning.receipts.find((item) => item.receiptId === itemId) ?? null;
        const evidence = snapshot.analyses.find((item) => item.evidenceId === itemId) ?? null;
        const scenario = snapshot.scenarios.find((item) => item.scenarioId === itemId) ?? null;
        const observation = snapshot.actualObservations.find((item) => item.observationId === itemId) ?? null;
        const balanceObservation = snapshot.planning.balanceObservations.find((item) => item.observationId === itemId) ?? null;
        const financialFact = snapshot.planning.financialFacts.find((item) => item.factId === itemId) ?? null;
        const financialItem = snapshot.planning.financialItems.find((item) => item.financialItemId === itemId) ?? null;
        const financialItemRevision = snapshot.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === itemId) ?? null;
        const goal = snapshot.planning.goals.find((item) => item.goalId === itemId) ?? null;
        const goalRevision = snapshot.planning.goalRevisions.find((item) => item.goalRevisionId === itemId) ?? null;
        const reviewSession = snapshot.planning.reviewSessions.find((item) => item.reviewSessionId === itemId) ?? null;
        const actionItem = snapshot.planning.actionItems.find((item) => item.actionItemId === itemId) ?? null;
        const projectionRun = snapshot.planning.projectionRuns.find((item) => item.projectionRunId === itemId) ?? null;
        const traced = fact ? { type: "fact", item: fact } : revision ? { type: "revision", item: { revisionId: revision.revisionId, revisionNumber: revision.revisionNumber, command: revision.command, createdAt: revision.createdAt, factCount: Object.keys(revision.facts).length } }
          : receipt ? { type: "receipt", item: receipt } : planningReceipt ? { type: "planning-receipt", item: planningReceipt } : evidence ? { type: "evidence", item: evidence }
          : scenario ? { type: "scenario", item: { scenarioId: scenario.scenarioId, label: scenario.label, status: scenario.status, baseRevisionId: scenario.baseRevisionId, evidence: scenario.evidence } }
          : observation ? { type: "actual-observation", item: observation } : balanceObservation ? { type: "balance-observation", item: balanceObservation }
          : financialFact ? { type: "financial-fact", item: presentFinancialFact(financialFact, currentHongKongDate(), financialItemCurrentRevision(snapshot, financialFact.financialItemId)) }
          : financialItem ? { type: "financial-item", item: { ...financialItem, currentRevision: snapshot.planning.financialItemRevisions.find((item) => item.financialItemRevisionId === financialItem.currentRevisionId) ?? null } }
          : financialItemRevision ? { type: "financial-item-revision", item: financialItemRevision }
          : goal ? { type: "goal", item: { ...goal, currentRevision: snapshot.planning.goalRevisions.find((item) => item.goalRevisionId === goal.currentRevisionId) ?? null } }
          : goalRevision ? { type: "goal-revision", item: goalRevision }
          : reviewSession ? { type: "review-session", item: reviewSession }
          : actionItem ? { type: "action-item", item: actionItem }
          : projectionRun ? { type: "projection-run", item: projectionRun } : null;
        if (!traced) throw new CapabilityError("unavailable", "找不到這項本機資料來源。");
        result = { ...traced, type: "evidence-trace", itemType: traced.type, readOnly: true };
      } else if (capabilityId === "evidence.list_assumptions") {
        if (Object.keys(input).length) throw new CapabilityError("invalid", "計算假設查詢不接受其他輸入。");
        result = { type: "assumption-list", metricId: "monthly_residual_cashflow", calcPolicyId: CALC_POLICY_ID,
          reviewStatus: CALC_POLICY_REVIEW_STATUS, included: ["實收月收入", "預計新租金", "其他主要月開支", "育兒及教育月開支"],
          optionalComparison: "目前租金（只用來算現況比較）", excluded: ["稅項", "未列出的債務", "一次性支出", "其他資產", "通脹", "投資回報"],
          limitations: ["未填欄位不當作零", "只計算列明項目，不代表家庭完整收支", "結果不是負擔能力、借貸或投資建議"], readOnly: true };
      } else if (capabilityId === "intake.get_form_schema") {
        if (Object.keys(input).length !== 1 || input.formId !== BUDGET_FORM.formId) throw new CapabilityError("invalid", "目前只支援核准的家庭預算表格。");
        result = { type: "form-schema", form: structuredClone(BUDGET_FORM), readOnly: true };
      } else if (capabilityId === "canvas.show_receipt") {
        if (Object.keys(input).length !== 1 || typeof input.receiptId !== "string") throw new CapabilityError("invalid", "回條查詢格式不正確。");
        const receipt = snapshot.receipts.find((item) => item.receiptId === input.receiptId) ?? snapshot.planning.receipts.find((item) => item.receiptId === input.receiptId);
        if (!receipt) throw new CapabilityError("unavailable", "找不到這張本機保存回條。");
        result = { type: "receipt", receipt: { receiptId: receipt.receiptId, status: receipt.status, command: receipt.command, revisionId: receipt.revisionId,
          revisionNumber: receipt.revisionNumber, committedAt: receipt.committedAt, changedFields: receipt.changedFields }, readOnly: true };
      } else if (capabilityId === "comparison.review") {
        if (Object.keys(input).some((key) => key !== "scenarioId") || (input.scenarioId !== undefined && typeof input.scenarioId !== "string")) throw new CapabilityError("invalid", "方案查詢格式不正確。");
        const scenarios = input.scenarioId ? snapshot.scenarios.filter((item) => item.scenarioId === input.scenarioId) : snapshot.scenarios;
        if (input.scenarioId && scenarios.length === 0) throw new CapabilityError("unavailable", "找不到這項已保存方案。");
        result = { type: "scenario-review", scenarios: scenarios.map((item) => ({ scenarioId: item.scenarioId, label: item.label, status: item.status,
         baseRevisionId: item.baseRevisionId, createdAt: item.createdAt, adoptedRevisionId: item.adoptedRevisionId ?? null, evidence: presentFinancialEvidence(item.evidence) })), readOnly: true };
      }
    }

    if (capabilityId === "actuals.prepare_observation" || capabilityId === "actuals.correct_observation") {
      if (!isRecord(input)) throw new CapabilityError("invalid", "現金觀察資料格式不正確。");
      const isCorrection = capabilityId === "actuals.correct_observation";
      const observationId = isCorrection ? input.observationId : null;
      const allowedKeys = isCorrection ? ["observationId", "scopeId", "accountLabel", "asOfDate", "amount", "certainty", "sourceExcerpt"] : ["scopeId", "accountLabel", "asOfDate", "amount", "certainty", "sourceExcerpt"];
      if (Object.keys(input).some((key) => !allowedKeys.includes(key))) throw new CapabilityError("invalid", "現金觀察包含未核准欄位。");
      if (context.explicitUserAction !== true && !isExactActualObservationSource(input, context)) {
        throw new CapabilityError("invalid", "我未能從你這句原話核對日期、港幣金額和現金範圍。請補充清楚後再準備核對資料。");
      }
      const accountLabel = input.accountLabel ?? null;
      const snapshot = await store.getSnapshot();
      const source = isCorrection ? snapshot.actualObservations.find((item) => item.observationId === observationId) : null;
      const invalidAccountLabel = accountLabel !== null && (typeof accountLabel !== "string" || accountLabel.length > 80 || accountLabel.trim() !== accountLabel || /[\u0000-\u001f\u007f]/u.test(accountLabel));
      if (isCorrection && (!source || source.scopeId !== input.scopeId || source.accountLabel !== accountLabel)) {
        throw new CapabilityError("invalid", "更正必須保留原本的觀察範圍和戶口標籤。");
      }
      if (isCorrection && source && snapshot.actualObservations.some((item) => item.supersedesObservationId === observationId)) {
        throw new CapabilityError("conflict", "這筆觀察已有更新的更正記錄；請從最新一筆開始更正。");
      }
      if (!isRecord(input) || !["single_cash_account", "cash_on_hand"].includes(input.scopeId) || invalidAccountLabel ||
          (input.scopeId === "single_cash_account" && accountLabel === null) || (input.scopeId === "cash_on_hand" && accountLabel !== null) ||
          typeof input.asOfDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/u.test(input.asOfDate) ||
          Number.isNaN(Date.parse(input.asOfDate + "T00:00:00Z")) || new Date(input.asOfDate + "T00:00:00Z").toISOString().slice(0, 10) !== input.asOfDate ||
          typeof input.amount !== "string" || !["confirmed", "estimate", "unknown"].includes(input.certainty)) {
          throw new CapabilityError("invalid", "請檢查觀察範圍、日期和金額；更正需選同一範圍的最新一筆。");
      }
      let amountCents;
      try { amountCents = parseMoneyToCents(input.amount); } catch (error) { throw new CapabilityError("invalid", error.message); }
      const candidateId = "actual-candidate-" + randomUUID();
      const confirmationToken = randomUUID();
      const observation = { amount: input.amount, amountCents, observationKind: isCorrection ? "correction" : "reported", unchanged: false,
        scopeId: input.scopeId, accountLabel, asOfDate: input.asOfDate, certainty: input.certainty, supersedesObservationId: observationId };
      const candidate = { candidateId, confirmationToken, expiresAt: Date.now() + 15 * 60 * 1000, observation,
        supersedesObservation: source ? { observationId: source.observationId, scopeId: source.scopeId, accountLabel: source.accountLabel,
          asOfDate: source.asOfDate, amountCents: source.amountCents, certainty: source.certainty, sourceLabel: source.sourceLabel, recordedAt: source.recordedAt } : null };
      setActualCandidate?.(candidate);
      result = { type: "actual-observation-candidate", status: "validated_pending_confirmation", candidateId, confirmationToken, observation,
        supersedesObservation: candidate.supersedesObservation, requiresUserConfirmation: true };
    }

    if (capabilityId === "household.save_member_from_conversation") {
      if (!isRecord(input) || Object.keys(input).some((key) => key !== "sourceExcerpt") || typeof input.sourceExcerpt !== "string") {
        throw new CapabilityError("invalid", "家庭關係資料格式不正確。 ");
      }
      const sourceExcerpt = input.sourceExcerpt;
      const cachedWrite = householdMemberWrites.get(context.runId);
      if (cachedWrite && cachedWrite.sourceExcerpt !== sourceExcerpt) {
        result = { type: "household-member-save", status: "needs_review", message: "本次對話已整理另一項家庭關係，請先核對後再記錄。" };
      } else if (!context.currentUserText || !context.currentUserText.includes(sourceExcerpt)) {
        result = { type: "household-member-save", status: "needs_review", message: "我未能在你這次的訊息找到這段原話，這次沒有記錄。" };
      } else {
        const observation = explicitHouseholdRelationshipObservation(sourceExcerpt, context);
        if (!observation) {
          result = { type: "household-member-save", status: "needs_review", message: "我未能從這句原話確認一項明確的本人家庭關係或年齡資料。" };
        } else {
          const snapshot = await store.getSnapshot();
          if (snapshot.plan.planId !== context.planId) throw new CapabilityError("invalid", "本機計劃範圍不相符。 ");
          const sameRelationship = snapshot.members.filter((member) => member.relationship === observation.relationship);
          if (!cachedWrite && sameRelationship.length > 0 && !explicitlyAddsAnotherHouseholdMember(sourceExcerpt)) {
            result = { type: "household-member-save", status: "needs_review", message: "目前已有同類家庭關係記錄。請先說明這次是新增另一位，還是要更正現有記錄。" };
          } else {
            const member = cachedWrite?.member ?? {
              personId: "person-" + randomUUID(),
              relationship: observation.relationship,
              planningInclusion: "unknown",
              ageObservation: observation.ageObservation,
              sourceRef: "session-turn:" + context.runId,
              sourceLabel: "你在對話中明確提供",
              createdAt: new Date().toISOString()
            };
            const expectedRevisionId = cachedWrite ? cachedWrite.expectedRevisionId : snapshot.plan.activeRevisionId;
            householdMemberWrites.set(context.runId, { sourceExcerpt, member, expectedRevisionId });
            context.onNonCancellableOperation?.(capabilityId);
            const committed = await store.addHouseholdMember({
              member,
              idempotencyKey: "household-member-save:" + context.runId,
              payloadHash: JSON.stringify({ member, expectedRevisionId }),
              expectedRevisionId
            });
            if (committed.status === "conflict") {
              result = { type: "household-member-save", status: "needs_review", message: "家庭資料剛有更新，這次沒有保存。請重新查看最新的家庭成員資料。" };
            } else if (committed.status !== "ok") {
              throw new CapabilityError("invalid", "家庭關係資料未能保存，計劃沒有改動。 ");
            } else {
              dataVersion = committed.receipt.revisionId;
              result = {
                type: "household-member-save",
                status: committed.replayed ? "already_saved" : "saved",
                member: committed.revision?.members.find((item) => item.personId === member.personId) ?? member,
                receipt: committed.receipt,
                replayed: committed.replayed,
                effect: "關係觀察已保存；姓名、生日、家庭範圍和規劃納入狀態仍未知；不影響財務計算"
              };
            }
          }
        }
      }
    } else if (capabilityId === "household.prepare_member_inclusion") {
      if (!isRecord(input) ||
          Object.keys(input).some((key) => !["personId", "planningInclusion", "sourceExcerpt"].includes(key)) ||
          typeof input.personId !== "string" || !["included", "excluded"].includes(input.planningInclusion) ||
          (context.explicitUserAction !== true && (typeof input.sourceExcerpt !== "string" || !context.currentUserText?.includes(input.sourceExcerpt)))) {
        throw new CapabilityError("invalid", "請提供對話中的原句，並指出要更新哪位已記錄成員。 ");
      }
      const snapshot = await store.getSnapshot();
      const memberIndex = snapshot.members.findIndex((item) => item.personId === input.personId);
      if (memberIndex < 0) throw new CapabilityError("unavailable", "這項家庭關係記錄已不在目前計劃內。 ");
      const member = snapshot.members[memberIndex];
      if (member.planningInclusion === input.planningInclusion) {
        throw new CapabilityError("invalid", "目前已是這個納入狀態，沒有需要保存的更改。 ");
      }
      const candidate = {
        candidateId: "member-inclusion-candidate-" + randomUUID(),
        confirmationToken: randomUUID(),
        expiresAt: Date.now() + (15 * 60 * 1000),
        expectedRevisionId: snapshot.plan.activeRevisionId,
        memberOrdinal: memberIndex + 1,
        personId: member.personId,
        relationship: member.relationship,
        ageObservation: structuredClone(member.ageObservation),
        currentPlanningInclusion: member.planningInclusion,
        planningInclusion: input.planningInclusion,
        sourceLabel: context.explicitUserAction === true ? "你在共享 Canvas 明確選擇" : "你在對話中提供"
      };
      householdMemberInclusionCandidates.set(candidate.candidateId, candidate);
      while (householdMemberInclusionCandidates.size > 50) householdMemberInclusionCandidates.delete(householdMemberInclusionCandidates.keys().next().value);
      result = { candidate };
    } else if (capabilityId === "household.commit_member_inclusion") {
      if (context.userConfirmed !== true) {
        throw new CapabilityError("needs_confirmation", "保存成員納入狀態前需要你在 Canvas 明確確認。 ");
      }
      if (!isRecord(input) || Object.keys(input).some((key) => !["candidateId", "confirmationToken"].includes(key)) ||
          typeof input.candidateId !== "string" || typeof input.confirmationToken !== "string") {
        throw new CapabilityError("invalid", "成員納入狀態確認資料不正確。 ");
      }
      const candidate = householdMemberInclusionCandidates.get(input.candidateId);
      if (!candidate || candidate.expiresAt < Date.now()) {
        throw new CapabilityError("unavailable", "這項待確認納入狀態已過期，請重新選擇。 ");
      }
      if (candidate.confirmationToken !== input.confirmationToken) {
        throw new CapabilityError("invalid", "確認資訊不相符，納入狀態沒有保存。 ");
      }
      const payloadHash = JSON.stringify({ personId: candidate.personId, planningInclusion: candidate.planningInclusion, expectedRevisionId: candidate.expectedRevisionId });
      const committed = await store.setHouseholdMemberInclusion({
        personId: candidate.personId,
        planningInclusion: candidate.planningInclusion,
        idempotencyKey: candidate.candidateId,
        payloadHash,
        expectedRevisionId: candidate.expectedRevisionId
      });
      if (committed.status === "conflict") {
        throw new CapabilityError("conflict", "計劃版本已有更新，沒有保存納入狀態；請重新載入再核對。 ");
      }
      if (committed.status !== "ok") throw new CapabilityError("invalid", "納入狀態沒有保存，請重新載入並核對。 ");
      dataVersion = committed.receipt.revisionId;
      result = { ...committed, candidate };
    } else if (capabilityId === "household.discard_member_inclusion") {
      if (context.explicitUserAction !== true || !isRecord(input) || Object.keys(input).some((key) => key !== "candidateId") ||
          typeof input.candidateId !== "string") {
        throw new CapabilityError("invalid", "請在共享 Canvas 明確取消這項納入狀態更改。 ");
      }
      result = { discarded: householdMemberInclusionCandidates.delete(input.candidateId) };
    } else if (capabilityId === "household.prepare_member_removal") {
      if (!isRecord(input) ||
          Object.keys(input).some((key) => !["personId", "sourceExcerpt"].includes(key)) || typeof input.personId !== "string" ||
          (context.explicitUserAction !== true && (typeof input.sourceExcerpt !== "string" || !context.currentUserText?.includes(input.sourceExcerpt)))) {
        throw new CapabilityError("invalid", "請提供對話中的原句，並指出要移除哪項已記錄關係。 ");
      }
      const snapshot = await store.getSnapshot();
      const memberIndex = snapshot.members.findIndex((item) => item.personId === input.personId);
      if (memberIndex < 0) throw new CapabilityError("unavailable", "這項關係記錄已不在目前計劃內。 ");
      if (Object.values(snapshot.facts).some((fact) => fact.ownerId === input.personId || fact.payerId === input.personId) ||
          snapshot.planning.financialFacts.some((fact) => fact.status === "saved" && (fact.subjectId === input.personId || fact.ownerId === input.personId || fact.payerId === input.personId))) {
        throw new CapabilityError("invalid", "這位家庭成員仍被有效財務資料引用；請先更新或在共享 Canvas 封存相關 Fact，再移除關係記錄。 ");
      }
      const currentGoalReferences = snapshot.planning.goals.some((goal) =>
        snapshot.planning.goalRevisions.find((revision) => revision.goalRevisionId === goal.currentRevisionId)?.relatedPersonIds.includes(input.personId));
      const supersededObservationIds = new Set(snapshot.planning.balanceObservations
        .map((observation) => observation.supersedesObservationId).filter(Boolean));
      const currentObservationReferences = snapshot.planning.balanceObservations.some((observation) =>
        !supersededObservationIds.has(observation.observationId) && (observation.ownerId === input.personId || observation.payerId === input.personId));
      if (currentGoalReferences || currentObservationReferences) {
        throw new CapabilityError("invalid", "這位家庭參與者仍連結至目標或資產餘額；請先更新相關紀錄再移除。 ");
      }
      const member = snapshot.members[memberIndex];
      const candidate = {
        candidateId: "member-removal-candidate-" + randomUUID(),
        confirmationToken: randomUUID(),
        expiresAt: Date.now() + (15 * 60 * 1000),
        expectedRevisionId: snapshot.plan.activeRevisionId,
        memberOrdinal: memberIndex + 1,
        member: {
          personId: member.personId,
          relationship: member.relationship,
          planningInclusion: member.planningInclusion,
          ageObservation: structuredClone(member.ageObservation),
          sourceLabel: member.sourceLabel
        }
      };
      householdMemberRemovalCandidates.set(candidate.candidateId, candidate);
      result = { candidate };
    } else if (capabilityId === "household.commit_member_removal") {
      if (context.userConfirmed !== true) {
        throw new CapabilityError("needs_confirmation", "移除關係記錄前需要你在 Canvas 明確確認。 ");
      }
      if (!isRecord(input) || Object.keys(input).some((key) => !["candidateId", "confirmationToken"].includes(key)) ||
          typeof input.candidateId !== "string" || typeof input.confirmationToken !== "string") {
        throw new CapabilityError("invalid", "家庭關係移除確認資料不正確。 ");
      }
      const candidate = householdMemberRemovalCandidates.get(input.candidateId);
      if (!candidate || candidate.expiresAt < Date.now()) {
        throw new CapabilityError("unavailable", "這項待確認移除操作已過期，請重新選擇。 ");
      }
      if (candidate.confirmationToken !== input.confirmationToken) {
        throw new CapabilityError("invalid", "確認資訊不相符，沒有移除家庭關係。 ");
      }
      const payloadHash = JSON.stringify({ personId: candidate.member.personId, expectedRevisionId: candidate.expectedRevisionId });
      const committed = await store.removeHouseholdMember({
        personId: candidate.member.personId,
        idempotencyKey: candidate.candidateId,
        payloadHash,
        expectedRevisionId: candidate.expectedRevisionId
      });
      if (committed.status === "conflict") {
        throw new CapabilityError("conflict", "計劃版本已有更新，沒有移除這項關係；請重新載入再核對。 ");
      }
      if (committed.status === "financial_fact_reference") throw new CapabilityError("invalid", "這位家庭成員仍被有效財務 Fact 引用；請先更新或封存相關 Fact。 ");
      if (committed.status !== "ok") throw new CapabilityError("invalid", "家庭關係記錄未能移除。 ");
      dataVersion = committed.receipt.revisionId;
      result = { ...committed, candidate };
    } else if (capabilityId === "household.discard_member_removal") {
      if (context.explicitUserAction !== true || !isRecord(input) ||
          Object.keys(input).some((key) => key !== "candidateId") || typeof input.candidateId !== "string") {
        throw new CapabilityError("invalid", "請在 Canvas 明確選擇保留這項家庭關係記錄。 ");
      }
      result = { discarded: householdMemberRemovalCandidates.delete(input.candidateId) };
    } else if (capabilityId === "intake.get_session_draft") {
      if (!isRecord(input) || Object.keys(input).length > 0) {
        throw new CapabilityError("invalid", "暫存表格查詢格式不正確。");
      }
      const snapshot = typeof store.getSnapshot === "function" ? await store.getSnapshot() : { facts: {} };
      const currentValues = isRecord(context.currentFormValues) ? context.currentFormValues : null;
      const values = currentValues
        ? validateFormPayload({ formId: BUDGET_FORM.formId, values: currentValues }, { allowEmpty: true })
        : sessionDraft?.values ?? [];
      const sources = currentValues
        ? matchingDraftSources(values, context.sourceByField)
        : sessionDraft?.sourceByField ?? {};
      const currentSummary = currentValues
        ? {
            formId: BUDGET_FORM.formId,
            status: "active",
            fieldCount: BUDGET_FORM.fields.length,
            answeredCount: values.length,
            updatedAt: null
          }
        : sessionDraftSummary();
      result = {
        type: "session-draft-summary",
        summary: currentSummary,
        values: currentValues ? Object.fromEntries(values.map((field) => [field.fieldId, {
          ...(field.amountCents !== null ? { amountCents: field.amountCents } : {}),
          certainty: field.certainty,
          effectiveMonth: field.effectiveMonth,
          status: field.certainty === "unknown" ? "unknown" : "provided",
          sourceLabel: sources[field.fieldId]?.sourceLabel ?? (snapshot.facts?.[field.fieldId] ? "已保存於目前計劃" : "本次表格草稿")
        }])) : {},
        savedFieldIds: Object.keys(snapshot.facts ?? {}),
        readOnly: true
      };
    } else if (capabilityId === "intake.pause_session_draft") {
      if (
        context.explicitUserAction !== true || !isRecord(input) ||
        Object.keys(input).some((key) => !["formId", "values"].includes(key))
      ) {
        throw new CapabilityError("invalid", "暫存表格前需要你在 Canvas 明確選擇稍後處理。");
      }
      const values = validateFormPayload(input, { allowEmpty: true });
      const summary = saveSessionDraft(values, context.sourceByField, "paused");
      result = { summary };
    } else if (capabilityId === "intake.resume_session_draft") {
      if (context.explicitUserAction !== true || !isRecord(input) || Object.keys(input).length > 0) {
        throw new CapabilityError("invalid", "請在 Canvas 明確選擇繼續表格。");
      }
      if (!sessionDraft) throw new CapabilityError("unavailable", "目前工作階段沒有可繼續的表格草稿。");
      sessionDraft.status = "active";
      sessionDraft.updatedAt = new Date().toISOString();
      const prefill = Object.fromEntries(sessionDraft.values.flatMap((field) => {
        const source = sessionDraft.sourceByField[field.fieldId];
        if (!source?.sourceExcerpt) return [];
        return [[field.fieldId, {
          ...(field.amountCents !== null ? { amountCents: field.amountCents } : {}),
          ...(field.certainty !== "unknown" ? { certainty: field.certainty } : {}),
          ...(field.certainty === "unknown" ? { status: "unknown" } : {}),
          sourceExcerpt: source.sourceExcerpt
        }]];
      }));
      result = {
        form: BUDGET_FORM,
        values: sessionDraft.values.map((value) => ({ ...value })),
        prefill,
        sourceByField: structuredClone(sessionDraft.sourceByField),
        summary: sessionDraftSummary()
      };
    } else if (capabilityId === "intake.discard_session_draft") {
      if (context.explicitUserAction !== true || !isRecord(input) || Object.keys(input).length > 0) {
        throw new CapabilityError("invalid", "丟棄表格草稿前需要你明確確認。");
      }
      const discarded = Boolean(sessionDraft);
      sessionDraft = null;
      result = { discarded };
    } else if (capabilityId === "canvas.add_session_note") {
      if (
        !isRecord(input) || Object.keys(input).some((key) => !["noteText", "intentExcerpt"].includes(key)) ||
        typeof input.noteText !== "string" || input.noteText.trim().length === 0 || input.noteText.length > 500 ||
        typeof context.currentUserText !== "string" || context.currentUserText.length > 1200 ||
        !context.currentUserText.includes(input.noteText.trim()) ||
        typeof input.intentExcerpt !== "string" || input.intentExcerpt.length < 1 || input.intentExcerpt.length > 200 ||
        !context.currentUserText.includes(input.intentExcerpt) || !explicitlyRequestsSessionNote(input.intentExcerpt)
      ) {
        throw new CapabilityError("invalid", "這次沒有新增筆記；只有你明確要求記下或保存筆記時，才會記錄你的原句。");
      }
      if (sessionNotes.size >= 20) throw new CapabilityError("invalid", "本次工作階段最多保留 20 項會談筆記。 ");
      const note = {
        noteId: "note-" + randomUUID(),
        text: input.noteText.trim(),
        createdAt: new Date().toISOString(),
        updatedAt: null
      };
      sessionNotes.set(note.noteId, note);
      result = { note };
    } else if (capabilityId === "canvas.list_session_notes") {
      if (!isRecord(input) || Object.keys(input).length > 0) {
        throw new CapabilityError("invalid", "會談筆記查詢格式不正確。");
      }
      result = { notes: [...sessionNotes.values()] };
    } else if (capabilityId === "canvas.get_session_note") {
      if (
        !isRecord(input) ||
        Object.keys(input).some((key) => key !== "noteId") || typeof input.noteId !== "string"
      ) {
        throw new CapabilityError("invalid", "請在 Canvas 明確選擇一項筆記再整理資料。");
      }
      const note = sessionNotes.get(input.noteId);
      if (!note) throw new CapabilityError("unavailable", "這項本次工作階段筆記已不存在。");
      result = { note };
    } else if (capabilityId === "canvas.update_session_note") {
      if (
        context.explicitUserAction !== true || !isRecord(input) ||
        Object.keys(input).some((key) => !["noteId", "text"].includes(key)) ||
        typeof input.noteId !== "string" || typeof input.text !== "string" ||
        input.text.trim().length === 0 || input.text.length > 500
      ) {
        throw new CapabilityError("invalid", "請在 Canvas 明確修改筆記，內容不可空白且最多 500 字。");
      }
      const existing = sessionNotes.get(input.noteId);
      if (!existing) throw new CapabilityError("unavailable", "這項本次工作階段筆記已不存在。");
      const note = { ...existing, text: input.text.trim(), updatedAt: new Date().toISOString() };
      sessionNotes.set(note.noteId, note);
      result = { note };
    } else if (capabilityId === "canvas.delete_session_note") {
      if (
        context.explicitUserAction !== true || !isRecord(input) ||
        Object.keys(input).some((key) => key !== "noteId") || typeof input.noteId !== "string"
      ) {
        throw new CapabilityError("invalid", "請在 Canvas 明確選擇要刪除的筆記。");
      }
      if (!sessionNotes.has(input.noteId)) throw new CapabilityError("unavailable", "這項本次工作階段筆記已不存在。");
      sessionNotes.delete(input.noteId);
      result = { noteId: input.noteId, deleted: true };
    } else if (capabilityId === "canvas.present_monthly_cashflow_form") {
      if (!isRecord(input) || Object.keys(input).some((key) => !["recordKind", "month", "prefillCandidates"].includes(key)) ||
          !["budget", "actual"].includes(input.recordKind) ||
          (input.month !== undefined && (typeof input.month !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(input.month))) ||
          (input.prefillCandidates !== undefined && (!Array.isArray(input.prefillCandidates) || input.prefillCandidates.length > 25))) {
        throw new CapabilityError("invalid", "分類預算／每月實際盤點表格格式不正確。");
      }
      const currentMonth = currentHongKongDate().slice(0, 7);
      if (input.recordKind === "actual" && input.month !== undefined && input.month >= currentMonth) {
        throw new CapabilityError("invalid", "實際盤點只記錄已結束月份的整月合計；請選擇本月之前的月份。 ");
      }
      const prefill = {};
      const seenPrefill = new Set();
      for (const candidate of input.prefillCandidates ?? []) {
        const key = candidate?.flowType + ":" + candidate?.categoryId;
        if (seenPrefill.has(key)) throw new CapabilityError("invalid", "同一分類只能預填一次；請在表格核對其他金額。 ");
        seenPrefill.add(key);
        prefill[key] = validateMonthlyCashflowPrefill(candidate, input.recordKind, context);
      }
      result = {
        type: "monthly-cashflow-form",
        recordKind: input.recordKind,
        month: input.month ?? (input.recordKind === "actual" ? previousCalendarMonth(currentMonth) : currentMonth),
        prefill,
        readOnly: true
      };
    } else if (capabilityId === "canvas.present_actual_observation_form") {
      if (
        !isRecord(input) || Object.keys(input).some((key) => key !== "observationAction") ||
        !["record", "unchanged"].includes(input.observationAction)
      ) {
        throw new CapabilityError("invalid", "現金餘額觀察動作不受支援。");
      }
      const unchanged = input.observationAction === "unchanged";
      const snapshot = unchanged ? await store.getSnapshot() : null;
      const supersededIds = new Set((snapshot?.actualObservations ?? []).map((item) => item.supersedesObservationId).filter(Boolean));
      const hasAvailableSource = (snapshot?.actualObservations ?? []).some((item) => !supersededIds.has(item.observationId));
      result = {
        type: "actual-observation-form",
        form: actualObservationForm(),
        observationAction: unchanged ? "unchanged" : "record",
        available: !unchanged || hasAvailableSource
      };
    } else if (capabilityId === "canvas.present_intake_form") {
      if (
        !isRecord(input) || input.formId !== BUDGET_FORM.formId || !Array.isArray(input.prefillCandidates) ||
        Object.keys(input).some((key) => !["formId", "prefillCandidates"].includes(key))
      ) {
        throw new CapabilityError("invalid", "顧問提供的表格選擇不受支援。");
      }
      const allowedPrefill = new Set(BUDGET_FORM.fields.map((field) => field.fieldId));
      const prefill = {};
      const seenPrefill = new Set();
      for (const candidate of input.prefillCandidates) {
        if (
          !isRecord(candidate) || !allowedPrefill.has(candidate.fieldId) || seenPrefill.has(candidate.fieldId) ||
          Object.keys(candidate).some((key) => !["fieldId", "amountCents", "sourceExcerpt"].includes(key)) ||
          typeof candidate.amountCents !== "string"
        ) {
          throw new CapabilityError("invalid", "預填欄位不符合本機表格規格。");
        }
        seenPrefill.add(candidate.fieldId);
        const sourceExcerpt = typeof candidate.sourceExcerpt === "string" ? candidate.sourceExcerpt : "";
        const matchingSource = conversationUserSources(context).find((source) => source.includes(sourceExcerpt));
        const sourceAmounts = [...sourceExcerpt.matchAll(/(?:(?:HKD|HK\$|港幣|港元)\s*)?([\d,]+(?:\.\d{1,2})?)\s*(?:元|蚊)?/giu)];
        if (
          !matchingSource || !sourceExcerpt ||
          isThirdPartyFinancialSource(sourceExcerpt, matchingSource) ||
          hasUnsupportedIntakeFrequency(sourceExcerpt) ||
          sourceAmounts.length !== 1 || !hasIntakeFieldAlias(candidate.fieldId, sourceExcerpt) ||
          (candidate.fieldId === "monthly_income" && (!/(?:實收|稅後|扣稅後)/u.test(sourceExcerpt) || !HOUSEHOLD_SCOPE.test(sourceExcerpt)))
        ) {
          throw new CapabilityError("invalid", "預填資料沒有可核對的用戶原句。");
        }
        let supportedCents;
        try {
          supportedCents = parseMoneyToCents(sourceAmounts[0][1]);
        } catch {
          throw new CapabilityError("invalid", "預填金額格式不正確。");
        }
        if (supportedCents !== candidate.amountCents) {
          throw new CapabilityError("invalid", "預填金額與用戶原句不相符。");
        }
        prefill[candidate.fieldId] = {
          amountCents: candidate.amountCents,
          certainty: /(?:大約|大概|估計|估算|左右|約|預計|目標)/u.test(sourceExcerpt) ? "estimate" : "confirmed",
          sourceExcerpt: sourceExcerpt.slice(0, 100)
        };
      }
      result = { form: BUDGET_FORM, prefill };
    } else if (capabilityId === "intake.save_conversation_facts") {
      const allowedFields = new Set(["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"]);
      if (!isRecord(input) || Object.keys(input).some((key) => key !== "updates") || !Array.isArray(input.updates) ||
          input.updates.length < 1 || input.updates.length > 5) {
        throw new CapabilityError("invalid", "這句話未能整理成可安全記下的資料。你可以繼續用對話說明，或打開表格補充。 ");
      }
      const sources = conversationUserSources(context);
      const snapshot = await store.getSnapshot();
      const currentValues = snapshot.facts ?? {};
      const seen = new Set();
      const values = [];
      for (const update of input.updates) {
        const matchingSources = typeof update?.sourceExcerpt === "string"
          ? sources.filter((source) => source.includes(update.sourceExcerpt))
          : [];
        let sourceExcerpt = typeof update?.sourceExcerpt === "string" ? update.sourceExcerpt : "";
        let amountCents = null;
        try { amountCents = parseMoneyToCents(update?.amount); } catch { /* Report a safe field-specific validation result below. */ }
        if (amountCents !== null && sourceExcerpt.length <= 100) {
          sourceExcerpt = singleAmountFieldExcerpt(update?.fieldId, sourceExcerpt, amountCents);
        }
        const sourceText = matchingSources.find((source) =>
          !isThirdPartyFinancialSource(update.sourceExcerpt, source) &&
          !hasUnsupportedIntakeFrequency(sourceExcerpt) &&
          isClearConversationFact(update.fieldId, sourceExcerpt, source)
        ) ?? matchingSources[0] ?? null;
        const sourceIsClear = Boolean(sourceText &&
          !isThirdPartyFinancialSource(update.sourceExcerpt, sourceText) &&
          !hasUnsupportedIntakeFrequency(sourceExcerpt) &&
          isClearConversationFact(update.fieldId, sourceExcerpt, sourceText));
        const certaintySource = sourceText ? sourceClauseAround(sourceExcerpt, sourceText) : sourceExcerpt;
        const statedCertainty = /(?:大約|大概|估計|估算|左右|約)/u.test(certaintySource) ? "estimate" : "confirmed";
        const existing = currentValues[update?.fieldId];
        const sameAsSaved = existing && existing.amountCents === amountCents &&
          existing.certainty === (sourceIsClear ? statedCertainty : update?.certainty);
        const explicitTargetRentSave = update?.fieldId !== "target_rent" || (
          typeof update.intentExcerpt === "string" && update.intentExcerpt.length > 0 &&
          update.intentExcerpt.length <= 200 && typeof context.currentUserText === "string" &&
          context.currentUserText.includes(update.intentExcerpt) &&
          explicitlyRequestsPlanSave(update.intentExcerpt)
        );
        if (update?.fieldId === "monthly_income" && sourceText && !HOUSEHOLD_SCOPE.test(sourceText) && !sameAsSaved) {
          throw new CapabilityError("invalid", "這句只說明個人月薪，還未說明家庭每月實收收入。沒有保存。這是個人收入，還是全家合計？");
        }
        if (update?.fieldId === "monthly_income" && sourceText && HOUSEHOLD_SCOPE.test(sourceText) && !/(?:實收|稅後|扣稅後)/u.test(sourceText) && !sameAsSaved) {
          throw new CapabilityError("invalid", "我需要知道家庭每月扣稅後實際收到的收入。沒有保存。你可以補充這個金額嗎？");
        }
        if (!isRecord(update) || !allowedFields.has(update.fieldId) || seen.has(update.fieldId) ||
            Object.keys(update).some((key) => !["fieldId", "amount", "certainty", "sourceExcerpt", "intentExcerpt"].includes(key)) ||
            amountCents === null ||
            !["confirmed", "estimate"].includes(update.certainty) ||
            typeof update.sourceExcerpt !== "string" || update.sourceExcerpt.length > 100 ||
            !explicitTargetRentSave ||
            !sourceText || isThirdPartyFinancialSource(update.sourceExcerpt, sourceText) ||
            !(hasIntakeFieldAlias(update.fieldId, sourceExcerpt) || hasIntakeFieldAlias(update.fieldId, sourceClauseAround(sourceExcerpt, sourceText))) ||
            hasUnsupportedIntakeFrequency(sourceExcerpt) || (!sameAsSaved && !isClearConversationFact(update.fieldId, sourceExcerpt, sourceText))) {
          const label = FIELD_BY_ID[update?.fieldId]?.label ?? "這項資料";
          throw new CapabilityError("invalid", label + "未能從你的原句核對每月範圍、金額或來源，沒有保存。你可以補充「每月港幣金額」或用表格核對。", {
            fieldId: allowedFields.has(update?.fieldId) ? update.fieldId : null,
            reason: "source_or_format_mismatch"
          });
        }
        seen.add(update.fieldId);
        const amountMatches = [...sourceExcerpt.matchAll(/(?:HKD|HK\$|港幣|港元)\s*([\d,]+(?:\.\d{1,2})?)/giu)];
        if (amountMatches.length !== 1) {
          throw new CapabilityError("invalid", "我未能確認金額幣別，沒有保存。你可以補上港幣金額，或用表格核對。 ");
        }
        let sourceAmountCents;
        try { sourceAmountCents = parseMoneyToCents(amountMatches[0][1]); }
        catch { sourceAmountCents = null; }
        if (sourceAmountCents !== amountCents) {
          throw new CapabilityError("invalid", FIELD_BY_ID[update.fieldId].label + "金額與你在對話中提供的資料不一致，沒有保存。", {
            fieldId: update.fieldId,
            reason: "amount_mismatch"
          });
        }
        const certainty = statedCertainty;
        if (/(?:下個月|下月|明年|今年|上月|上個月|\d{4}[-年/.]\d{1,2})/u.test(sourceExcerpt) ||
            /(?:由.{0,8}付款|付款者|擁有人|屬於.{0,8}(?:我|他|她|伴侶|小朋友))/u.test(sourceExcerpt)) {
          throw new CapabilityError("invalid", FIELD_BY_ID[update.fieldId].label + "涉及指定月份或付款安排，沒有保存；請分開提供目前的每月資料。", {
            fieldId: update.fieldId,
            reason: "dated_or_attributed_fact"
          });
        }
        values.push({
          fieldId: update.fieldId,
          amountCents,
          certainty,
          effectiveMonth: null,
          ownerId: null,
          payerId: null,
          source: "user_statement",
          sourceRef: "session-turn:" + context.runId,
          sourceLabel: "你在對話中提供"
        });
      }
      const conflicts = values.filter((value) => {
        const existing = currentValues[value.fieldId];
        return existing && (existing.amountCents !== value.amountCents || existing.certainty !== value.certainty);
      });
      if (conflicts.length > 0) {
        result = {
          type: "conversation-fact-save",
          status: "needs_review",
          fields: conflicts.map(({ fieldId }) => ({ fieldId, label: FIELD_BY_ID[fieldId].label, status: "needs_review" })),
          message: "計劃中已有不同資料，這次沒有覆蓋。"
        };
      } else {
        const changed = values.filter((value) => !currentValues[value.fieldId]);
        if (changed.length === 0) {
          result = {
            type: "conversation-fact-save",
            status: "already_saved",
            fields: values.map(({ fieldId, amountCents, certainty }) => ({
              fieldId,
              label: FIELD_BY_ID[fieldId].label,
              status: "already_saved",
              amountCents,
              certainty
            }))
          };
        } else {
          const payloadHash = JSON.stringify(changed.map(({ fieldId, amountCents, certainty }) => ({ fieldId, amountCents, certainty })));
          const committed = await store.commitBudget({
            candidateId: "conversation-facts:" + context.runId,
            payloadHash,
            expectedRevisionId: snapshot.plan.activeRevisionId,
            values: changed,
            command: "conversation-fact-auto-save"
          });
          if (committed.status !== "ok") {
            if (committed.status === "conflict") {
              result = { type: "conversation-fact-save", status: "needs_review", fields: changed.map(({ fieldId }) => ({ fieldId, label: FIELD_BY_ID[fieldId].label, status: "needs_review" })), message: "計劃剛有更新，這次沒有覆蓋。" };
            } else {
              throw new CapabilityError("invalid", "這次資料未能保存，沒有更改本機計劃。 ");
            }
          } else {
            dataVersion = committed.receipt.revisionId;
            result = {
              type: "conversation-fact-save",
              status: "saved",
              receipt: committed.receipt,
              fields: values.map(({ fieldId, amountCents, certainty }) => ({
                fieldId,
                label: FIELD_BY_ID[fieldId].label,
                status: changed.some((value) => value.fieldId === fieldId) ? "saved" : "already_saved",
                amountCents,
                certainty
              })),
              replayed: committed.replayed,
              alreadySaved: values.filter((value) => currentValues[value.fieldId]).map(({ fieldId }) => ({ fieldId, label: FIELD_BY_ID[fieldId].label, status: "already_saved" }))
            };
          }
        }
      }
    } else if (capabilityId === "intake.undo_conversation_fact_save") {
      if (context.explicitUserAction !== true || !isRecord(input) || Object.keys(input).some((key) => key !== "receiptId") || typeof input.receiptId !== "string") {
        throw new CapabilityError("invalid", "請從本次保存回條操作撤回。 ");
      }
      const snapshot = await store.getSnapshot();
      const undone = await store.undoConversationFactAutoSave({ receiptId: input.receiptId, expectedRevisionId: snapshot.plan.activeRevisionId });
      if (undone.status === "conflict") throw new CapabilityError("conflict", "計劃已經有後續更新；我沒有撤回其他資料。請查看最新版本。 ");
      if (undone.status !== "ok") throw new CapabilityError("unavailable", "這筆資料目前不能撤回。 ");
      dataVersion = undone.receipt.revisionId;
      result = { type: "conversation-fact-undo", receipt: undone.receipt, replayed: undone.replayed };
    } else if (capabilityId === "intake.update_session_draft") {
      if (
        !isRecord(input) || input.formId !== BUDGET_FORM.formId || !Array.isArray(input.updates) ||
        Object.keys(input).some((key) => !["formId", "updates"].includes(key)) ||
        !context.currentUserText || !isRecord(context.currentFormValues)
      ) {
        throw new CapabilityError("invalid", "對話更正資料格式不正確。請直接核對 Canvas 表格。");
      }
      const current = validateFormPayload({ formId: input.formId, values: context.currentFormValues }, { allowEmpty: true });
      const values = new Map(current.map((field) => [field.fieldId, field]));
      const seen = new Set();
      const prefill = {};
      const sourceByField = { ...(context.sourceByField ?? {}) };
      for (const update of input.updates) {
        if (
          !isRecord(update) || !FIELD_BY_ID[update.fieldId] || seen.has(update.fieldId) ||
          typeof update.sourceExcerpt !== "string" || update.sourceExcerpt.length > 100 ||
          !context.currentUserText.includes(update.sourceExcerpt) ||
          !hasIntakeFieldAlias(update.fieldId, update.sourceExcerpt)
        ) {
          throw new CapabilityError("invalid", "更正內容沒有對應到可核對的原句和核准欄位。");
        }
        seen.add(update.fieldId);
        if (update.status === "unknown") {
          if (Object.keys(update).some((key) => !["fieldId", "status", "amount", "certainty", "sourceExcerpt"].includes(key)) ||
              update.amount !== null || !/(暫時未知|未知道|未知|唔知|不清楚|未確定)/u.test(update.sourceExcerpt)) {
            throw new CapabilityError("invalid", "未知狀態必須由用戶原句明確表示。");
          }
          const previous = values.get(update.fieldId);
          values.set(update.fieldId, {
            fieldId: update.fieldId,
            amountCents: null,
            certainty: "unknown",
            effectiveMonth: previous?.effectiveMonth ?? null,
            ownerId: previous?.ownerId ?? null,
            payerId: previous?.payerId ?? null
          });
          sourceByField[update.fieldId] = { sourceRef: "session-turn:" + context.runId, sourceLabel: "你在對話中提供", sourceExcerpt: update.sourceExcerpt, amountCents: null, certainty: "unknown" };
          continue;
        }
        let amountCents = null;
        try { amountCents = parseMoneyToCents(update.amount); } catch { /* The field-specific message below explains the expected format. */ }
        if (update.status !== "provided" || Object.keys(update).some((key) => !["fieldId", "status", "amount", "certainty", "sourceExcerpt"].includes(key)) ||
            amountCents === null) {
          throw new CapabilityError("invalid", FIELD_BY_ID[update.fieldId].label + "更正格式不正確；請用港幣金額，例如 27000。", {
            fieldId: update.fieldId,
            reason: "invalid_amount"
          });
        }
        const amountMatch = update.sourceExcerpt.match(/(?:HKD|HK\$|港幣|港元|\$)?\s*(\d[\d,]*(?:\.\d{1,2})?)/iu);
        let sourceAmountCents;
        try { sourceAmountCents = amountMatch ? parseMoneyToCents(amountMatch[1]) : null; }
        catch { sourceAmountCents = null; }
        if (!amountMatch || sourceAmountCents !== amountCents) {
          throw new CapabilityError("invalid", FIELD_BY_ID[update.fieldId].label + "更正金額與你的原句不相符，草稿沒有更改。", {
            fieldId: update.fieldId,
            reason: "amount_mismatch"
          });
        }
        const certainty = "estimate";
        const previous = values.get(update.fieldId);
        values.set(update.fieldId, {
          fieldId: update.fieldId,
          amountCents,
          certainty,
          effectiveMonth: previous?.effectiveMonth ?? null,
          ownerId: previous?.ownerId ?? null,
          payerId: previous?.payerId ?? null
        });
        prefill[update.fieldId] = { amountCents, sourceExcerpt: update.sourceExcerpt };
        sourceByField[update.fieldId] = { sourceRef: "session-turn:" + context.runId, sourceLabel: "你在對話中提供", sourceExcerpt: update.sourceExcerpt, amountCents, certainty };
      }
      if (input.updates.length === 0 || input.updates.length > BUDGET_FORM.fields.length) {
        throw new CapabilityError("invalid", "請指出需要更正的欄位。");
      }
      const normalizedValues = [...values.values()].sort((left, right) => left.fieldId.localeCompare(right.fieldId));
      saveSessionDraft(normalizedValues, sourceByField, "active");
      result = {
        form: BUDGET_FORM,
        formId: BUDGET_FORM.formId,
        values: normalizedValues,
        prefill,
        sourceByField
      };
    } else if (capabilityId === "intake.validate_candidate") {
      const snapshot = await store.getSnapshot();
      const participantIds = new Set(["person-self", ...snapshot.members.map((member) => member.personId)]);
      const values = validateFormPayload(input, { participantIds });
      saveSessionDraft(values, context.sourceByField, "candidate");
      const candidateId = "candidate-" + randomUUID();
      const expectedRevisionId = snapshot.plan.activeRevisionId;
      const confirmationToken = randomUUID();
      const expiresAt = Date.now() + (15 * 60 * 1000);
      const fields = values.map((value) => {
        const schema = FIELD_BY_ID[value.fieldId];
        const source = context.sourceByField?.[value.fieldId];
        const sourceMatches = source && source.amountCents === value.amountCents && source.certainty === value.certainty;
        return {
          ...value,
          label: schema.label,
          source: sourceMatches ? source.sourceLabel : "你在共享 Canvas 表格提供",
          destination: "你確認後保存至本機計劃",
          sourceRef: sourceMatches ? source.sourceRef : "canvas-submit:" + context.runId,
          sourceLabel: sourceMatches ? source.sourceLabel : "你在共享 Canvas 表格提供",
          status: "validated"
        };
      });
      result = {
        candidate: {
          candidateId,
          confirmationToken,
          expiresAt,
          expectedRevisionId,
          fields
        }
      };
      setCandidate?.({ ...result.candidate, sessionToken: context.sessionToken ?? null });
    } else if (capabilityId === "finance.analyze_session_form") {
      if (context.explicitUserAction !== true) {
        throw new CapabilityError("invalid", "只供本次分析必須由你在共享 Canvas 明確啟動。 ");
      }
      if (!isRecord(input) || Object.keys(input).some((key) => !["formId", "values"].includes(key))) {
        throw new CapabilityError("invalid", "本次分析只接受目前核准表格的欄位。 ");
      }
      const snapshot = await store.getSnapshot();
      const participantIds = new Set(["person-self", ...snapshot.members.map((member) => member.personId)]);
      const values = validateFormPayload(input, { participantIds });
      const valuesById = new Map(values.map((value) => [value.fieldId, value]));
      const facts = {};
      const fields = BUDGET_FORM.fields.map((schema) => {
        const value = valuesById.get(schema.fieldId);
        if (!value) {
          return {
            fieldId: schema.fieldId,
            label: schema.label,
            status: "not_provided",
            certainty: null,
            amountCents: null,
            effectiveMonth: null,
            ownerId: null,
            payerId: null,
            source: "本次未提供",
            validation: "尚未提供；沒有用零代替",
            destination: "只供本次工作階段，不保存至計劃"
          };
        }
        const source = context.sourceByField?.[schema.fieldId];
        const sourceMatches = source && source.amountCents === value.amountCents && source.certainty === value.certainty;
        const sourceLabel = sourceMatches ? source.sourceLabel : "你在共享 Canvas 表格提供";
        const factIdDigest = createHash("sha256").update(JSON.stringify({
          fieldId: value.fieldId,
          amountCents: value.amountCents,
          certainty: value.certainty,
          effectiveMonth: value.effectiveMonth,
          ownerId: value.ownerId,
          payerId: value.payerId,
          sourceLabel
        })).digest("hex").slice(0, 24);
        const factId = "session-fact-" + value.fieldId + "-" + factIdDigest;
        facts[value.fieldId] = {
          factId,
          fieldId: value.fieldId,
          amountCents: value.amountCents,
          currency: "HKD",
          unit: "monthly",
          certainty: value.certainty,
          validFrom: value.effectiveMonth,
          ownerId: value.ownerId,
          payerId: value.payerId,
          sourceLabel
        };
        return {
          ...value,
          factId,
          label: schema.label,
          status: value.certainty === "unknown" ? "unknown" : "provided",
          source: sourceLabel,
          validation: "本機核准欄位及格式驗證通過",
          destination: "只供本次工作階段，不保存至計劃"
        };
      });
      const evidence = projectMonthlyCashflow({
        facts,
        planId: snapshot.plan.planId,
        revisionId: null,
        evidenceId: "evidence-session-" + randomUUID(),
        generatedAt: new Date().toISOString()
      });
      dataVersion = "session-only";
      result = {
        type: "session-only-financial-analysis",
        status: "session_only",
        persisted: false,
        destination: "只供本次工作階段；不保存資料、候選或分析結果",
        fields,
        evidence
      };
    } else if (capabilityId === "finance.compare_session_analysis_targets") {
      const analysis = context.recentSessionAnalysis;
      const evidence = analysis?.evidence;
      const monthlyBalanceCents = evidence?.proposed?.valueCents ?? evidence?.valueCents;
      if (analysis?.type !== "session-only-financial-analysis" || analysis.persisted !== false ||
          evidence?.coverage !== "complete_for_metric" || typeof monthlyBalanceCents !== "string" ||
          !/^-?\d+$/u.test(monthlyBalanceCents)) {
        throw new CapabilityError("invalid", "目前沒有可用的完整本次試算結果；沒有保存資料。");
      }
      if (!isRecord(input) || Object.keys(input).some((key) => !["oneTimeCost", "monthlySavingsTarget"].includes(key))) {
        throw new CapabilityError("invalid", "比較內容不符合平台規格；沒有保存資料。");
      }
      const oneTimeCostCents = validateSessionAnalysisComparisonTarget(input.oneTimeCost, "one-time-cost", context);
      const monthlySavingsTargetCents = validateSessionAnalysisComparisonTarget(input.monthlySavingsTarget, "monthly-savings-target", context);
      if (oneTimeCostCents === null && monthlySavingsTargetCents === null) {
        throw new CapabilityError("invalid", "請提供明確的一次性費用或每月儲蓄目標，才可比較；沒有保存資料。");
      }
      result = compareSessionAnalysisTargets({ monthlyBalanceCents, oneTimeCostCents, monthlySavingsTargetCents });
    } else if (capabilityId === "intake.commit_budget") {
      if (context.userConfirmed !== true) {
        throw new CapabilityError("needs_confirmation", "保存前需要你在 Canvas 明確確認。");
      }
      if (!isRecord(input) || typeof input.candidateId !== "string" || typeof input.confirmationToken !== "string") {
        throw new CapabilityError("invalid", "確認資訊無效，請重新核對表格。");
      }
      const candidate = getCandidate(input.candidateId);
      if (!candidate || candidate.expiresAt < Date.now()) {
        throw new CapabilityError("unavailable", "這份待確認資料已過期，請重新填寫。");
      }
      if (candidate.confirmationToken !== input.confirmationToken) {
        throw new CapabilityError("invalid", "確認資訊無效，資料尚未保存。");
      }
      if (candidate.expectedRevisionId !== context.expectedRevisionId) {
        throw new CapabilityError("conflict", "計劃版本已有更新，請重新載入並核對資料。");
      }

      const values = candidate.fields.map(({ fieldId, amountCents, certainty, effectiveMonth, ownerId, payerId, sourceRef, sourceLabel }) => ({
        fieldId, amountCents, certainty, effectiveMonth, ownerId, payerId, sourceRef, sourceLabel
      }));
      const payloadHash = JSON.stringify(values);
      const committed = await store.commitBudget({
        candidateId: candidate.candidateId,
        payloadHash,
        expectedRevisionId: candidate.expectedRevisionId,
        values
      });
      if (committed.status !== "ok") {
        const status = committed.status === "conflict" ? "conflict" : "invalid";
        const message = committed.status === "conflict"
          ? "計劃版本已有更新，沒有覆蓋任何資料。請重新載入並核對。"
          : "這次保存與先前確認的內容不同，沒有重複寫入。";
        throw new CapabilityError(status, message, { activeRevisionId: committed.activeRevisionId });
      }
      sessionDraft = null;
      dataVersion = committed.receipt.revisionId;
      result = { receipt: committed.receipt, replayed: committed.replayed };
    } else if (capabilityId === "canvas.show_chart") {
      const chartIds = [
        "cashflow_balance_comparison",
        "monthly_income_expense_breakdown",
        "cashflow_waterfall",
        "monthly_expense_breakdown",
        "scenario_balance_comparison",
        "cash_balance_history"
      ];
      const allowedKeys = ["chartId", "scopeId", "accountLabel"];
      if (!isRecord(input) || !chartIds.includes(input.chartId) || Object.keys(input).some((key) => !allowedKeys.includes(key))) {
        throw new CapabilityError("invalid", "圖表種類或輸入格式不受支援。 ");
      }
      const requestedScopeId = input.scopeId ?? undefined;
      const requestedAccountLabel = input.accountLabel ?? undefined;
      const isScenarioChart = input.chartId === "scenario_balance_comparison";
      const isActualHistoryChart = input.chartId === "cash_balance_history";
      if (isScenarioChart) {
        if (requestedScopeId !== undefined || requestedAccountLabel !== undefined) {
          throw new CapabilityError("invalid", "方案比較圖不接受現金帳戶選擇。 ");
        }
      } else if (isActualHistoryChart) {
        const accountLabelIsValid = requestedAccountLabel === undefined ||
          (typeof requestedAccountLabel === "string" && requestedAccountLabel.length > 0 && requestedAccountLabel.length <= 80 &&
            requestedAccountLabel.trim() === requestedAccountLabel && !/[\u0000-\u001f\u007f]/u.test(requestedAccountLabel));
        if (!accountLabelIsValid ||
            (requestedScopeId !== undefined && !["single_cash_account", "cash_on_hand"].includes(requestedScopeId)) ||
            (requestedScopeId === "single_cash_account" && typeof requestedAccountLabel !== "string") ||
            (requestedScopeId === "cash_on_hand" && requestedAccountLabel !== undefined)) {
          throw new CapabilityError("invalid", "現金走勢圖只接受核准的現金範圍和本機帳戶短名稱。 ");
        }
      } else if (requestedScopeId !== undefined || requestedAccountLabel !== undefined) {
        throw new CapabilityError("invalid", "這種收支圖不接受方案或帳戶選擇。 ");
      }

      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) {
        throw new CapabilityError("invalid", "本機計劃範圍不相符。 ");
      }

      if (isActualHistoryChart) {
        const supersededIds = new Set(snapshot.actualObservations.map((item) => item.supersedesObservationId).filter(Boolean));
        const groups = new Map();
        for (const item of snapshot.actualObservations) {
          if (supersededIds.has(item.observationId)) continue;
          const key = JSON.stringify([item.scopeId, item.accountLabel]);
          if (!groups.has(key)) groups.set(key, { scopeId: item.scopeId, accountLabel: item.accountLabel, points: [] });
          groups.get(key).points.push(item);
        }
        const grouped = [...groups.values()].map((group) => {
          const points = [...group.points].sort((a, b) => a.asOfDate.localeCompare(b.asOfDate) || a.recordedAt.localeCompare(b.recordedAt));
          const dates = points.map((item) => item.asOfDate);
          const label = group.scopeId === "cash_on_hand" ? "手頭現金" : group.accountLabel;
          return { ...group, label, points, hasDuplicateDate: new Set(dates).size !== dates.length };
        });
        const eligible = grouped.filter((group) => new Set(group.points.map((item) => item.asOfDate)).size >= 2 && !group.hasDuplicateDate);
          const hasSelector = requestedScopeId !== undefined || requestedAccountLabel !== undefined;
        let selected = null;
        if (hasSelector) {
          const matches = grouped.filter((group) =>
              (requestedScopeId === undefined || group.scopeId === requestedScopeId) &&
              (requestedAccountLabel === undefined || group.accountLabel === requestedAccountLabel)
          );
          if (matches.length === 1) selected = matches[0];
          else if (matches.length > 1) {
            result = {
              type: "chart-presentation", status: "needs_user_input", chartId: input.chartId,
              message: "有幾組現金記錄符合這個名稱，請選一組帳戶。",
              choices: eligible.map(({ scopeId, accountLabel, label, points }) => ({ scopeId, accountLabel, label, pointCount: points.length })), readOnly: true
            };
          } else {
            result = { type: "chart-presentation", status: "unavailable", chartId: input.chartId,
              message: "找不到符合所選帳戶的現金記錄。", choices: eligible.map(({ scopeId, accountLabel, label, points }) => ({ scopeId, accountLabel, label, pointCount: points.length })), readOnly: true };
          }
        } else if (eligible.length === 1) {
          selected = eligible[0];
        } else if (eligible.length > 1) {
          result = {
            type: "chart-presentation", status: "needs_user_input", chartId: input.chartId,
            message: "找到多組有日期的現金記錄。請選擇要看的帳戶；平台不會把帳戶合併。",
            choices: eligible.map(({ scopeId, accountLabel, label, points }) => ({ scopeId, accountLabel, label, pointCount: points.length })), readOnly: true
          };
        } else {
          const hasRepeatedDates = grouped.some((group) => group.hasDuplicateDate);
          result = {
            type: "chart-presentation", status: "insufficient", chartId: input.chartId,
            message: hasRepeatedDates
              ? "同一帳戶有重複日期的現金記錄，請先更正或整理記錄。"
              : "同一帳戶至少要有兩個不同日期的現金記錄，才可以畫走勢圖。",
            readOnly: true
          };
        }
        if (selected) {
          const distinctDates = new Set(selected.points.map((item) => item.asOfDate));
          if (distinctDates.size < 2 || selected.hasDuplicateDate) {
            result = { type: "chart-presentation", status: "insufficient", chartId: input.chartId,
              message: selected.hasDuplicateDate
                ? "同一帳戶有重複日期的現金記錄，請先更正或整理記錄。"
                : "這個帳戶目前少於兩個不同日期的現金記錄。", readOnly: true };
          } else {
            result = {
              type: "chart-presentation", status: "available", chartId: input.chartId,
              account: { scopeId: selected.scopeId, accountLabel: selected.accountLabel, label: selected.label },
              points: selected.points.map(({ observationId, amountCents, asOfDate, observationKind, sourceLabel }) =>
                ({ observationId, amountCents, asOfDate, observationKind, sourceLabel })),
              readOnly: true,
              limitations: ["只顯示所選帳戶的已保存現金餘額觀察", "不計算利息、投資回報或總資產"]
            };
          }
        }
      } else if (isScenarioChart) {
        dataVersion = snapshot.plan.activeRevisionId ?? null;
        if (!dataVersion) {
          result = { type: "chart-presentation", status: "unavailable", chartId: input.chartId,
            message: "目前沒有已保存的計劃版本可作比較。", readOnly: true };
        } else {
          const selected = snapshot.scenarios
            .filter((scenario) => scenario.status === "saved" && scenario.baseRevisionId === dataVersion)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
          if (selected.length === 0) {
            result = { type: "chart-presentation", status: "unavailable", chartId: input.chartId,
              message: "目前版本沒有已保存的方案可作 A／B 比較。", readOnly: true };
          } else {
            const malformed = selected.some((scenario) => {
              const evidence = scenario?.evidence;
              const baseline = evidence?.baseline?.proposed?.valueCents;
              const proposed = evidence?.proposed?.proposed?.valueCents;
              return evidence?.coverage !== "complete_for_metric" || typeof baseline !== "string" || typeof proposed !== "string" ||
                !/^-?\d+$/u.test(baseline) || !/^-?\d+$/u.test(proposed);
            });
            const baselines = malformed ? [] : selected.map((scenario) => scenario.evidence.baseline.proposed.valueCents);
            if (malformed || new Set(baselines).size !== 1) {
              result = { type: "chart-presentation", status: "insufficient", chartId: input.chartId,
                message: "方案資料未能用同一個完整 Current 結果比較；沒有畫部分圖表。", readOnly: true };
            } else {
              result = {
                type: "chart-presentation", status: "available", chartId: input.chartId,
                scenarios: selected.map(({ scenarioId, label, baseRevisionId, createdAt, evidence }) => ({ scenarioId, label, baseRevisionId, createdAt, evidence: presentFinancialEvidence(evidence) })),
                readOnly: true,
                limitations: ["只比較已保存且以目前版本為基準的方案", "只顯示列明項目的每月餘額，不代表負擔能力判斷"]
              };
            }
          }
        }
      } else {
        dataVersion = snapshot.plan.activeRevisionId ?? null;
        if (!dataVersion) {
          result = {
            type: "chart-presentation", status: "unavailable", chartId: input.chartId,
            message: "目前還沒有已保存的計劃版本，沒有資料可供繪圖。", readOnly: true
          };
        } else {
          const evidence = projectMonthlyCashflow({
            facts: snapshot.facts,
            planId: snapshot.plan.planId,
            revisionId: dataVersion,
            evidenceId: "evidence-" + randomUUID(),
            generatedAt: new Date().toISOString()
          });
          const missingFields = [...evidence.missingFields];
          if (input.chartId === "cashflow_balance_comparison" && !evidence.current) {
            missingFields.push({ fieldId: "current_rent", label: "目前每月租金" });
          }
          result = {
            type: "chart-presentation",
            status: evidence.coverage === "complete_for_metric" && missingFields.length === 0 ? "available" : "insufficient",
            chartId: input.chartId,
            evidence: presentFinancialEvidence(evidence),
            missingFields,
            readOnly: true,
            limitations: ["只列已提供的每月項目，不代表完整家庭收支"]
          };
        }
      }
    } else if (capabilityId === "finance.project_monthly_cashflow") {
      if (!isRecord(input) || Object.keys(input).length > 0) {
        throw new CapabilityError("invalid", "分析只接受目前本機計劃，不接受外部計劃參數。");
      }
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) {
        throw new CapabilityError("invalid", "本機計劃範圍不相符。");
      }
      const evidence = projectMonthlyCashflow({
        facts: snapshot.facts,
        planId: snapshot.plan.planId,
        revisionId: snapshot.plan.activeRevisionId,
        evidenceId: "evidence-" + randomUUID(),
        generatedAt: new Date().toISOString()
      });
      const persisted = evidence.coverage === "complete_for_metric" && Boolean(snapshot.plan.activeRevisionId);
      const resultEvidence = persisted
        ? await store.saveAnalysis({
          evidence,
          idempotencyKey: "analysis:" + (context.receiptId ?? snapshot.plan.activeRevisionId) + ":" + CALC_POLICY_ID
        })
        : evidence;
      dataVersion = snapshot.plan.activeRevisionId;
      result = { type: "cashflow-analysis", evidence: presentFinancialEvidence(resultEvidence), persisted, readOnly: true };
    } else if (capabilityId === "evidence.explain_current_cashflow") {
      if (!isRecord(input) || Object.keys(input).length > 0) {
        throw new CapabilityError("invalid", "來源說明只讀取目前本機計劃，不接受其他輸入。 ");
      }
      const snapshot = await store.getSnapshot();
      if (snapshot.plan.planId !== context.planId) {
        throw new CapabilityError("invalid", "本機計劃範圍不相符。 ");
      }
      dataVersion = snapshot.plan.activeRevisionId;
      if (!dataVersion) {
        result = {
          type: "analysis-explanation",
          status: "unavailable",
          message: "目前還沒有已保存的計劃版本，因此沒有計算來源可供解釋。",
          readOnly: true
        };
      } else {
        const evidence = (snapshot.analyses ?? []).findLast((item) => item.revisionId === dataVersion) ?? null;
        if (!evidence) {
          result = {
            type: "analysis-explanation",
            status: "unavailable",
            message: "目前版本沒有已保存的現金流試算，因此沒有已保存的計算來源可供解釋。",
            readOnly: true
          };
        } else {
          const sourceFactIds = new Set(evidence.sourceFactIds);
          const sourceFacts = Object.values(snapshot.facts)
            .filter((fact) => sourceFactIds.has(fact.factId))
            .map((fact) => ({
              factId: fact.factId,
              fieldId: fact.fieldId,
              amountCents: fact.amountCents,
              currency: fact.currency,
              unit: fact.unit,
              sourceLabel: fact.sourceLabel,
              validFrom: fact.validFrom,
              ownerId: fact.ownerId ?? null,
              payerId: fact.payerId ?? null
            }));
          result = { type: "analysis-explanation", status: "available", evidence: presentFinancialEvidence(evidence), sourceFacts, readOnly: true };
        }
      }
    } else if (capabilityId === "finance.compare_monthly_cashflow") {
      if (!isRecord(input) || !Array.isArray(input.changes)) {
        throw new CapabilityError("invalid", "方案分析格式不正確。");
      }
      const snapshot = await store.getSnapshot();
      const expectedRevisionId = context.expectedRevisionId ?? snapshot.plan.activeRevisionId;
      if (snapshot.plan.activeRevisionId !== expectedRevisionId) {
        throw new CapabilityError("conflict", "計劃版本已有更新，請重新載入後再比較。", {
          activeRevisionId: snapshot.plan.activeRevisionId
        });
      }
      const seen = new Set();
      const changes = input.changes.map((raw) => {
        if (!isRecord(raw) || !ALLOWED_SCENARIO_CHANGES.has(raw.fieldId) || seen.has(raw.fieldId)) {
          throw new CapabilityError("invalid", "方案只可更改核准的租金或育兒教育欄位。");
        }
        seen.add(raw.fieldId);
        if (!["confirmed", "estimate"].includes(raw.certainty)) {
          throw new CapabilityError("invalid", "方案金額需標示為直接確認或估算。");
        }
        let amountCents;
        try {
          amountCents = parseMoneyToCents(raw.amount);
        } catch (error) {
          throw new CapabilityError("invalid", error.message, {
            fieldErrors: { [raw.fieldId]: error.message }
          });
        }
        const effectiveMonth = validateEffectiveMonth(raw.effectiveMonth);
        return { fieldId: raw.fieldId, amountCents, certainty: raw.certainty, effectiveMonth };
      });
      let evidence;
      try {
        evidence = compareMonthlyCashflow({
          facts: snapshot.facts,
          planId: snapshot.plan.planId,
          revisionId: snapshot.plan.activeRevisionId,
          changes,
          comparisonId: "comparison-" + randomUUID(),
          baselineEvidenceId: "evidence-" + randomUUID(),
          proposedEvidenceId: "evidence-" + randomUUID(),
          generatedAt: new Date().toISOString()
        });
      } catch (error) {
        throw new CapabilityError("invalid", error.message);
      }
      dataVersion = snapshot.plan.activeRevisionId;
      result = { evidence: presentFinancialEvidence(evidence) };
    } else if (capabilityId === "plan.confirm_scope") {
      if (!isRecord(input) || !["partial", "confirmed"].includes(input.scopeStatus)) {
        throw new CapabilityError("invalid", "請選擇部分範圍或明確確認目前範圍。");
      }
      if (context.userConfirmed !== true) {
        throw new CapabilityError("needs_confirmation", "記錄計劃範圍前需要你明確確認。");
      }
      const allowedLabels = {
        partial: "只整理目前明確列出的部分範圍",
        confirmed: "已確認目前已包括所有希望納入的計劃成員"
      };
      if (input.confirmationLabel !== allowedLabels[input.scopeStatus]) {
        throw new CapabilityError("invalid", "範圍確認摘要不符合核准選項。");
      }
      const snapshot = await store.getSnapshot();
      const expectedRevisionId = context.expectedRevisionId ?? snapshot.plan.activeRevisionId;
      const committed = await store.confirmScope({
        idempotencyKey: context.idempotencyKey ?? context.runId,
        payloadHash: JSON.stringify({ scopeStatus: input.scopeStatus, confirmationLabel: input.confirmationLabel }),
        expectedRevisionId,
        scopeStatus: input.scopeStatus,
        confirmationLabel: input.confirmationLabel
      });
      if (committed.status === "conflict") throw new CapabilityError("conflict", "計劃版本已有更新，範圍沒有保存。");
      if (committed.status !== "ok") throw new CapabilityError("invalid", "範圍沒有保存，請重新核對。");
      dataVersion = committed.receipt.revisionId;
      result = committed;
    } else if (capabilityId === "household.confirm_completeness") {
      if (!isRecord(input) || !["partial", "confirmed"].includes(input.householdCompleteness)) {
        throw new CapabilityError("invalid", "請選擇目前家庭成員清單是否仍有缺漏。 ");
      }
      if (context.explicitUserAction !== true || context.userConfirmed !== true) {
        throw new CapabilityError("needs_confirmation", "記錄家庭成員清單狀態前需要你在 Canvas 明確確認。 ");
      }
      const snapshot = await store.getSnapshot();
      const expectedRevisionId = context.expectedRevisionId ?? snapshot.plan.activeRevisionId;
      const committed = await store.confirmHouseholdCompleteness({
        idempotencyKey: context.idempotencyKey ?? context.runId,
        payloadHash: JSON.stringify({ householdCompleteness: input.householdCompleteness }),
        expectedRevisionId,
        householdCompleteness: input.householdCompleteness
      });
      if (committed.status === "conflict") throw new CapabilityError("conflict", "家庭關係資料已有更新，成員清單狀態沒有保存。 ");
      if (committed.status !== "ok") throw new CapabilityError("invalid", "家庭成員清單狀態沒有保存，請重新核對。 ");
      dataVersion = committed.receipt.revisionId;
      result = committed;
    } else if (capabilityId === "plan.save_scenario") {
      if (context.userConfirmed !== true) {
        throw new CapabilityError("needs_confirmation", "保存方案草稿前需要你明確確認。");
      }
      if (!isRecord(input) || typeof input.candidateId !== "string" || typeof input.confirmationToken !== "string") {
        throw new CapabilityError("invalid", "方案確認資料無效。");
      }
      const candidate = getScenarioCandidate?.(input.candidateId);
      if (!candidate || candidate.expiresAt < Date.now() || candidate.confirmationToken !== input.confirmationToken) {
        throw new CapabilityError("unavailable", "方案預覽已過期，請重新比較。");
      }
      const committed = await store.saveScenario({
        scenario: candidate.scenario,
        idempotencyKey: candidate.candidateId,
        payloadHash: candidate.payloadHash
      });
      if (committed.status === "conflict") throw new CapabilityError("conflict", "計劃版本已有更新，請重新比較。");
      if (committed.status !== "ok") throw new CapabilityError("invalid", "方案沒有保存。");
      dataVersion = committed.scenario.baseRevisionId;
      result = committed;
    } else if (capabilityId === "plan.adopt_scenario") {
      if (context.userConfirmed !== true) {
        throw new CapabilityError("needs_confirmation", "採用方案前需要你明確確認。");
      }
      if (!isRecord(input) || typeof input.scenarioId !== "string") {
        throw new CapabilityError("invalid", "方案識別資料無效。");
      }
      const snapshot = await store.getSnapshot();
      const expectedRevisionId = context.expectedRevisionId ?? snapshot.plan.activeRevisionId;
      const committed = await store.adoptScenario({
        scenarioId: input.scenarioId,
        expectedRevisionId,
        idempotencyKey: context.idempotencyKey ?? context.runId
      });
      if (committed.status === "conflict") throw new CapabilityError("conflict", "Current 版本已更新或方案基準過期，沒有覆蓋資料。");
      if (committed.status !== "ok") throw new CapabilityError("invalid", "方案未能採用。");
      dataVersion = committed.receipt.revisionId;
      result = committed;
    } else if (capabilityId === "actuals.record_observation") {
      const directConversationSave = context.userConfirmed !== true && context.explicitUserAction !== true;
      if (directConversationSave && (input?.supersedesObservationId || input?.unchanged === true || !isExactActualObservationSource(input, context))) {
        throw new CapabilityError("invalid", "我未能從你這句原話核對日期、港幣金額和現金範圍。請補充清楚後再記錄。");
      }
      const accountLabel = input?.accountLabel ?? null;
      const isUnchanged = input?.unchanged === true;
      let certainty = "unknown";
      const validAccountLabel = accountLabel === null || (
        typeof accountLabel === "string" && accountLabel.length <= 80 && accountLabel.trim() === accountLabel && !/[\u0000-\u001f\u007f]/u.test(accountLabel)
      );
      if (
        !isRecord(input) ||
        Object.keys(input).some((key) => !["accountLabel", "amount", "asOfDate", "scopeId", "supersedesObservationId", "unchanged", "sourceExcerpt"].includes(key)) ||
        typeof input.amount !== "string" ||
        typeof input.asOfDate !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/u.test(input.asOfDate) ||
        Number.isNaN(Date.parse(input.asOfDate + "T00:00:00Z")) ||
        new Date(input.asOfDate + "T00:00:00Z").toISOString().slice(0, 10) !== input.asOfDate ||
        !["single_cash_account", "cash_on_hand"].includes(input.scopeId) ||
        !validAccountLabel ||
        (input.scopeId === "single_cash_account" && accountLabel === null && !input.supersedesObservationId) ||
        (input.scopeId === "cash_on_hand" && accountLabel !== null) ||
        (input.supersedesObservationId !== null && input.supersedesObservationId !== undefined && typeof input.supersedesObservationId !== "string") ||
        (input.unchanged !== undefined && typeof input.unchanged !== "boolean") ||
        (isUnchanged && typeof input.supersedesObservationId !== "string")
      ) {
        throw new CapabilityError("invalid", "請輸入有效觀察日期、金額和資料狀態；現金帳戶需要本機短名稱，請勿填寫帳號或卡號。");
      }
      let amountCents;
      try {
        amountCents = parseMoneyToCents(input.amount);
      } catch (error) {
        throw new CapabilityError("invalid", error.message);
      }
      if (directConversationSave) {
        const snapshot = await store.getSnapshot();
        const supersededIds = new Set(snapshot.actualObservations.map((item) => item.supersedesObservationId).filter(Boolean));
        const existing = [...snapshot.actualObservations].reverse().find((item) =>
          !supersededIds.has(item.observationId) && item.scopeId === input.scopeId &&
          item.accountLabel === accountLabel && item.asOfDate === input.asOfDate
        );
        if (existing) {
          result = existing.amountCents === amountCents
            ? { status: "already_saved", observation: presentBalanceObservation(existing), replayed: true }
            : { status: "needs_review", existingObservation: existing, message: "同一範圍和日期已有一筆不同的現金記錄；這次沒有保存。" };
          return {
            status: "ok",
            runId: context.runId,
            dataVersion: context.expectedRevisionId ?? null,
            result,
            evidenceRefs: [],
            uiEvents: [],
            limitations: [],
            retryable: false
          };
        }
      }
      if (input.supersedesObservationId) {
        const snapshot = await store.getSnapshot();
        const superseded = snapshot.actualObservations.find((item) => item.observationId === input.supersedesObservationId);
        if (!superseded || superseded.scopeId !== input.scopeId || superseded.accountLabel !== accountLabel) {
          throw new CapabilityError("invalid", "更正必須連結同一範圍和戶口標籤內已保存的觀察。");
        }
        if (isUnchanged) certainty = superseded.certainty;
        if (snapshot.actualObservations.some((item) => item.supersedesObservationId === input.supersedesObservationId)) {
          throw new CapabilityError("conflict", "這筆觀察已有更新的更正記錄；請從最新一筆開始更正。");
        }
        if (isUnchanged && (amountCents !== superseded.amountCents || input.asOfDate <= superseded.asOfDate)) {
          throw new CapabilityError("invalid", "沿用餘額時須保留原金額，並選擇較後日期。");
        }
      }
      const committed = await store.recordActualObservation({
        observation: {
          type: "cash-balance-observation",
          scopeId: input.scopeId,
          accountLabel,
          amountCents,
          currency: "HKD",
          asOfDate: input.asOfDate,
          certainty,
          observationKind: isUnchanged ? "unchanged" : input.supersedesObservationId ? "correction" : "reported",
          supersedesObservationId: input.supersedesObservationId ?? null,
          source: "user_statement"
        },
        sourceLabel: directConversationSave ? "你在對話中提供" : context.explicitUserAction === true ? "你在本機實際觀察表格提供" : "按你在 Canvas 提交的資料記錄",
        idempotencyKey: context.idempotencyKey ?? context.runId
      });
      if (committed.status === "conflict") {
        throw new CapabilityError("conflict", "這筆觀察已有更新的更正記錄；沒有新增資料。請重新載入時間線。 ");
      }
      if (committed.status !== "ok") {
        throw new CapabilityError("invalid", "更正來源已不存在或範圍不符；沒有新增資料。 ");
      }
      result = { ...committed, observation: presentBalanceObservation(committed.observation) };
    }

    if (capabilityId === "planning.get_coverage") result = parsePlanningCoverageResult(result);
    return {
      status: "ok",
      runId: context.runId,
      dataVersion,
      result,
      evidenceRefs: result?.evidence?.evidenceId ? [result.evidence.evidenceId] : [],
      uiEvents: [],
      limitations: result?.evidence?.limitations ?? [],
      retryable: false
    };
  }

  function clearSessionState() {
    sessionNotes.clear();
    householdMemberWrites.clear();
    householdMemberInclusionCandidates.clear();
    householdMemberRemovalCandidates.clear();
    goalCandidates.clear();
    reviewSummaryCandidates.clear();
    financialFactCandidates.clear();
    financialFactBatchCandidates.clear();
    financialItemCandidates.clear();
    financialItemBatchCandidates.clear();
    balanceObservationCandidates.clear();
    balanceObservationBatchCandidates.clear();
    projectionCandidates.clear();
    sessionDraft = null;
  }

  return { definitions, listTools, execute, clearSessionState };
}

export { validateFormPayload };
