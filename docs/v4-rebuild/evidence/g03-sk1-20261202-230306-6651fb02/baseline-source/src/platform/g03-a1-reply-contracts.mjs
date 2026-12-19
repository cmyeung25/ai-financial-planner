import { composeVerifiedExpenseTurnResponse, renderVerifiedExpenseTurnOutcome } from "./verified-turn-outcome.mjs";
import { MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS } from "../domain/monthly-cashflow-planning.mjs";

export const G03_A1_REPLY_CONTRACT_ENV = "NORTHSTAR_G03_A1_REPLY_CONTRACT";
const FINANCIAL_WRITE_V1_ENV = "NORTHSTAR_HARNESS_RELIABILITY_V1";
const MONTHLY_CASHFLOW_RECEIPT_COMMANDS = new Set([
  "record-monthly-cashflow-batch",
  "resolve-monthly-cashflow-purpose"
]);
const FACT_KEYS = ["recordId", "revisionId", "recordKind", "categoryId", "month", "amountMinor", "currency"];
const ADVICE_KEYS = ["text", "evidenceRecordIds"];

export function g03A1ReplyContractMode(environment = process.env) {
  if (environment[FINANCIAL_WRITE_V1_ENV] !== "1") return "strict";
  const mode = environment[G03_A1_REPLY_CONTRACT_ENV];
  return mode === "verified-read-only" || mode === "typed-advisory" ? mode : "strict";
}

export function g03A1TypedAdvisoryInstruction(environment = process.env) {
  if (g03A1ReplyContractMode(environment) !== "typed-advisory") return null;
  return [
    "For a final advisor reply, return one JSON object only, with no Markdown fences, using this exact shape:",
    '{"type":"northstar-typed-advisory@1","facts":[{"recordId":"...","revisionId":"...","recordKind":"budget|actual","categoryId":"...","month":"YYYY-MM","amountMinor":"...","currency":"HKD"}],"advice":[{"text":"...","evidenceRecordIds":[]}]}',
    "Use only record IDs and values present in tool results. Include one fact object for each financial record you cite. Use an empty facts array when no saved record is needed. Advice text is shown as model-authored and is not verified sentence by sentence; never use it to report whether data was saved, changed, or deleted. Do not add keys."
  ].join(" ");
}

function unwrapToolResult(value) {
  let current = value;
  let envelope = null;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth += 1) {
    if (current.type === "tool-call-deduplicated" && current.originalResult) {
      current = current.originalResult;
      continue;
    }
    if (current.result && typeof current.result === "object") {
      envelope = current;
      current = current.result;
      continue;
    }
    return { envelope, payload: current };
  }
  return { envelope, payload: current ?? null };
}

function monthlyOverview(toolResults) {
  for (const toolResult of Array.isArray(toolResults) ? toolResults : []) {
    if (toolResult?.capabilityId !== "cashflow.get_monthly_overview" || toolResult.status !== "ok") continue;
    const { envelope, payload } = unwrapToolResult(toolResult.result);
    if (payload?.type === "monthly-cashflow-overview" && payload.readOnly === true &&
        Array.isArray(payload.rows) && /^\d{4}-(0[1-9]|1[0-2])$/u.test(payload.month)) {
      return { envelope, payload };
    }
  }
  return null;
}

function savedCashflowRecords(snapshot, planId) {
  return (Array.isArray(snapshot?.planning?.monthlyCashflowRecords) ? snapshot.planning.monthlyCashflowRecords : [])
    .filter((record) => record?.status === "saved" && (!record.planId || record.planId === planId));
}

function listedRecordIds(overview) {
  const ids = [];
  for (const row of overview.rows) {
    for (const record of [row.budget, row.actual]) {
      if (typeof record?.recordId === "string") ids.push(record.recordId);
    }
  }
  return [...new Set(ids)];
}

function listedRecords(overview) {
  const records = [];
  for (const row of overview.rows) {
    if (typeof row?.flowType !== "string" || typeof row?.categoryId !== "string") continue;
    for (const [key, expectedKind] of [["budget", "budget"], ["actual", "actual"]]) {
      const record = row[key];
      if (!record || typeof record !== "object" || typeof record.recordId !== "string") continue;
      records.push({ ...record, flowType: row.flowType, rowCategoryId: row.categoryId,
        rowCategoryLabel: typeof row.categoryLabel === "string" ? row.categoryLabel : null,
        expectedKind });
    }
  }
  return records;
}

async function verifyCashflowRecords({ recordIds, snapshot, getRevision, planId, expectedRevisionId }) {
  if (!snapshot?.plan || snapshot.plan.planId !== planId || snapshot.plan.activeRevisionId !== expectedRevisionId) {
    return { ok: false, reason: "plan_or_active_revision_mismatch", records: [] };
  }
  const records = savedCashflowRecords(snapshot, planId);
  const receipts = Array.isArray(snapshot?.planning?.receipts) ? snapshot.planning.receipts : [];
  let revision = null;
  if (typeof getRevision === "function") {
    try { revision = await getRevision(expectedRevisionId); } catch { revision = null; }
  }
  if (!revision || !Array.isArray(revision.cashflowRecordIds)) {
    return { ok: false, reason: "revision_readback_missing", records: [] };
  }
  const verified = [];
  for (const recordId of recordIds) {
    const record = records.find((item) => item.recordId === recordId);
    if (!record || !revision.cashflowRecordIds.includes(recordId) ||
        !MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS[record.flowType]?.some((category) => category.id === record.categoryId)) {
      return { ok: false, reason: "record_not_in_store_revision", records: [] };
    }
    const matchingReceipts = receipts.filter((receipt) => receipt.entityType === "monthly_cashflow_record" &&
      receipt.entityId === recordId && MONTHLY_CASHFLOW_RECEIPT_COMMANDS.has(receipt.command));
    if (matchingReceipts.length !== 1) return { ok: false, reason: "record_receipt_missing_or_ambiguous", records: [] };
    verified.push({ record, receiptId: matchingReceipts[0].receiptId, revisionId: expectedRevisionId });
  }
  return { ok: true, reason: null, records: verified };
}

function formatAmountMinor(amountMinor, currency) {
  if (amountMinor === null) return (currency || "幣別未提供") + "（未提供金額）";
  if (typeof amountMinor !== "string" || !/^-?\d+$/u.test(amountMinor)) return null;
  const minor = BigInt(amountMinor);
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = absolute / 100n;
  const fraction = absolute % 100n;
  const formattedWhole = new Intl.NumberFormat("en-HK", { maximumFractionDigits: 0 }).format(whole);
  const decimal = fraction === 0n ? "" : "." + fraction.toString().padStart(2, "0");
  return (currency || "幣別未提供") + " " + (negative ? "-" : "") + formattedWhole + decimal;
}

function renderVerifiedRecords(records, month, categoryLabels = new Map()) {
  const budgets = records.filter(({ record }) => record.recordKind === "budget");
  const actuals = records.filter(({ record }) => record.recordKind === "actual");
  if (!records.length) {
    return "【已保存的每月收支｜" + month + "】目前沒有相符的已保存預算或實際開支；未記錄不代表金額為零。";
  }
  const lines = ["【已保存的每月收支｜" + month + "】"];
  for (const [title, items] of [["預算", budgets], ["實際開支", actuals]]) {
    if (!items.length) continue;
    lines.push(title + "：");
    for (const { record } of items) {
      const category = categoryLabels.get(record.flowType + ":" + record.categoryId) ?? record.categoryId;
      const label = typeof record.customLabel === "string" && record.customLabel ? "（" + record.customLabel + "）" : "";
      const amount = formatAmountMinor(record.amountMinor, record.currency);
      if (!amount) return null;
      const effectiveFrom = record.recordKind === "budget" && record.month !== month ? "（自 " + record.month + " 生效）" : "";
      lines.push("• " + category + label + effectiveFrom + "：" + amount);
    }
  }
  lines.push("以上只列出該月份可讀回的分類記錄；未列出的分類不代表零開支。");
  return lines.join("\n");
}

export async function composeVerifiedReadOnlyResponse({ toolResults, snapshot, getRevision, planId }) {
  const read = monthlyOverview(toolResults);
  if (!read) return null;
  const overview = read.payload;
  const revisionId = overview.planRevisionId ?? read.envelope?.dataVersion ?? read.envelope?.revisionId ?? null;
  if (typeof revisionId !== "string" || read.envelope?.dataVersion && read.envelope.dataVersion !== revisionId) return null;
  const visibleRecords = listedRecords(overview);
  if (visibleRecords.some((item) => item.recordKind !== item.expectedKind || item.categoryId !== item.rowCategoryId ||
      (item.recordKind === "budget" ? item.month > overview.month : item.month !== overview.month) ||
      !["income", "expense"].includes(item.flowType))) {
    return { text: "【平台資料狀態】分類摘要與資料版本未能核對；請以 Canvas 目前顯示為準。", source: "verified-platform-read-only-fallback",
      verified: false, reason: "overview_row_mismatch", recordIds: [], revisionId };
  }
  const verified = await verifyCashflowRecords({
    recordIds: listedRecordIds(overview), snapshot, getRevision, planId, expectedRevisionId: revisionId
  });
  if (!verified.ok) return {
    text: "【平台資料狀態】讀取摘要時，資料版本或保存回條未能對上；請以 Canvas 目前顯示為準。",
    source: "verified-platform-read-only-fallback",
    verified: false,
    reason: verified.reason,
    recordIds: [],
    revisionId
  };
  const storeRecordsById = new Map(verified.records.map(({ record }) => [record.recordId, record]));
  const listedById = new Map(visibleRecords.map((record) => [record.recordId, record]));
  for (const recordId of listedRecordIds(overview)) {
    const listed = listedById.get(recordId);
    const stored = storeRecordsById.get(recordId);
    if (!listed || !stored || listed.flowType !== stored.flowType || listed.recordKind !== stored.recordKind ||
        listed.categoryId !== stored.categoryId || listed.month !== stored.month ||
        listed.amountMinor !== stored.amountMinor || listed.currency !== stored.currency ||
        (listed.customLabel ?? null) !== (stored.customLabel ?? null)) {
      return { text: "【平台資料狀態】分類摘要內容與 Store 重讀未能對上；請以 Canvas 目前顯示為準。",
        source: "verified-platform-read-only-fallback", verified: false, reason: "overview_store_payload_mismatch",
        recordIds: [], revisionId };
    }
  }
  const labels = new Map(overview.rows.filter((row) => typeof row?.categoryLabel === "string")
    .map((row) => [row.flowType + ":" + row.categoryId, row.categoryLabel]));
  const text = renderVerifiedRecords(verified.records, overview.month, labels);
  if (!text) return {
    text: "【平台資料狀態】部分資料未能安全呈現；請以 Canvas 目前顯示為準。",
    source: "verified-platform-read-only-fallback",
    verified: false,
    reason: "record_payload_invalid",
    recordIds: [],
    revisionId
  };
  return {
    text,
    source: "verified-platform-read-only",
    verified: true,
    recordIds: verified.records.map(({ record }) => record.recordId),
    receiptIds: verified.records.map(({ receiptId }) => receiptId),
    revisionId,
    month: overview.month
  };
}

function parseTypedAdvisory(modelText) {
  if (typeof modelText !== "string" || !modelText.trim()) return { ok: false, reason: "empty" };
  let parsed;
  try { parsed = JSON.parse(modelText.trim()); } catch { return { ok: false, reason: "invalid_json" }; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) ||
      Object.keys(parsed).sort().join(",") !== "advice,facts,type" ||
      parsed.type !== "northstar-typed-advisory@1" || !Array.isArray(parsed.facts) ||
      !Array.isArray(parsed.advice) || parsed.facts.length > 50 || parsed.advice.length > 5) {
    return { ok: false, reason: "schema_mismatch" };
  }
  for (const fact of parsed.facts) {
    if (!fact || typeof fact !== "object" || Array.isArray(fact) ||
        Object.keys(fact).sort().join(",") !== [...FACT_KEYS].sort().join(",") ||
        typeof fact.recordId !== "string" || typeof fact.revisionId !== "string" ||
        !["budget", "actual"].includes(fact.recordKind) ||
        typeof fact.categoryId !== "string" || typeof fact.month !== "string" ||
        !/^\d{4}-(0[1-9]|1[0-2])$/u.test(fact.month) ||
        typeof fact.amountMinor !== "string" || !/^\d+$/u.test(fact.amountMinor) ||
        typeof fact.currency !== "string" || !/^[A-Z]{3}$/u.test(fact.currency)) {
      return { ok: false, reason: "fact_schema_mismatch" };
    }
  }
  for (const item of parsed.advice) {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        Object.keys(item).sort().join(",") !== [...ADVICE_KEYS].sort().join(",") ||
        typeof item.text !== "string" || !item.text.trim() || item.text.length > 2_000 ||
        !Array.isArray(item.evidenceRecordIds) || item.evidenceRecordIds.length > 25 ||
        item.evidenceRecordIds.some((recordId) => typeof recordId !== "string")) {
      return { ok: false, reason: "advice_schema_mismatch" };
    }
  }
  return { ok: true, candidate: parsed };
}

export async function composeTypedAdvisoryResponse({ modelText, toolResults = [], snapshot, getRevision, planId,
  outcome = null, hasFinancialWriteActivity = false, providerIncomplete = false, preparedQuestions = [] }) {
  if (providerIncomplete) return { accepted: false, reason: "provider_incomplete" };
  const parsed = parseTypedAdvisory(modelText);
  if (!parsed.ok) return { accepted: false, reason: parsed.reason };
  const candidate = parsed.candidate;
  const read = monthlyOverview(toolResults);
  const allowedIds = new Set(read ? listedRecordIds(read.payload) : []);
  const uniqueIds = [...new Set(candidate.facts.map((fact) => fact.recordId))];
  const referencedIds = [...new Set(candidate.advice.flatMap((item) => item.evidenceRecordIds))];
  if (uniqueIds.length !== candidate.facts.length || referencedIds.some((recordId) => !uniqueIds.includes(recordId))) {
    return { accepted: false, reason: "advisory_references_require_one_verified_fact_each" };
  }
  if ((uniqueIds.length || referencedIds.length) && !read) {
    return { accepted: false, reason: "financial_references_not_observed_in_tool_results" };
  }
  if (read) {
    const readRevision = read.payload.planRevisionId ?? read.envelope?.dataVersion ?? read.envelope?.revisionId ?? null;
    if (typeof readRevision !== "string" || read.envelope?.dataVersion && read.envelope.dataVersion !== readRevision) {
      return { accepted: false, reason: "overview_revision_missing_or_mismatched" };
    }
    for (const recordId of uniqueIds) {
      if (!allowedIds.has(recordId)) return { accepted: false, reason: "fact_outside_read_scope" };
    }
    for (const recordId of referencedIds) {
      if (!allowedIds.has(recordId)) return { accepted: false, reason: "advice_reference_outside_read_scope" };
    }
  }
  const revisionIds = [...new Set(candidate.facts.map((fact) => fact.revisionId))];
  if (revisionIds.some((revisionId) => snapshot?.plan?.activeRevisionId !== revisionId)) {
    return { accepted: false, reason: "stale_claim_revision" };
  }
  const expectedRevisionId = revisionIds[0] ?? read?.payload.planRevisionId ?? read?.envelope?.dataVersion ??
    read?.envelope?.revisionId ?? snapshot?.plan?.activeRevisionId ?? null;
  if (typeof expectedRevisionId !== "string") return { accepted: false, reason: "active_revision_missing" };
  const verified = await verifyCashflowRecords({
    recordIds: [...new Set([...uniqueIds, ...referencedIds])], snapshot, getRevision, planId, expectedRevisionId
  });
  if (!verified.ok) return { accepted: false, reason: verified.reason };
  const recordsById = new Map(verified.records.map(({ record }) => [record.recordId, record]));
  for (const fact of candidate.facts) {
    const record = recordsById.get(fact.recordId);
    if (!record || fact.revisionId !== expectedRevisionId || fact.recordKind !== record.recordKind ||
        fact.categoryId !== record.categoryId || fact.month !== record.month ||
        fact.amountMinor !== record.amountMinor || fact.currency !== record.currency) {
      return { accepted: false, reason: "fact_does_not_match_store" };
    }
  }
  const authoritativeRecords = candidate.facts.length
    ? candidate.facts.map((fact) => ({ record: recordsById.get(fact.recordId),
        receiptId: verified.records.find((item) => item.record.recordId === fact.recordId)?.receiptId }))
    : [];
  let statusText = renderVerifiedExpenseTurnOutcome(outcome);
  if (!statusText && read) {
    const summary = await composeVerifiedReadOnlyResponse({ toolResults, snapshot, getRevision, planId });
    if (!summary?.verified) return { accepted: false, reason: summary?.reason ?? "overview_not_verified" };
    statusText = summary.text;
  }
  if (!statusText && hasFinancialWriteActivity) {
    statusText = composeVerifiedExpenseTurnResponse({ outcome, hasFinancialWriteActivity,
      preparedQuestions, providerIncomplete }).text;
  }
  const adviceText = candidate.advice.map((item) => item.text.trim()).filter(Boolean);
  const parts = [];
  if (statusText) parts.push(statusText);
  for (const question of [...new Set(preparedQuestions.filter((item) => typeof item === "string" && item.trim()))]) {
    parts.push(question);
  }
  if (authoritativeRecords.length) {
    const labels = new Map(read?.payload.rows.filter((row) => typeof row?.categoryLabel === "string")
      .map((row) => [row.flowType + ":" + row.categoryId, row.categoryLabel]) ?? []);
    const factsText = renderVerifiedRecords(authoritativeRecords.map((item) => ({ record: item.record,
      receiptId: item.receiptId, revisionId: expectedRevisionId })), read?.payload.month ?? authoritativeRecords[0].record.month, labels);
    if (!factsText) return { accepted: false, reason: "validated_fact_render_failed" };
    if (factsText !== statusText) parts.push(factsText);
  }
  if (adviceText.length) {
    parts.push("【AI 顧問建議｜以下文字未經逐句事實核實】\n" + adviceText.join("\n\n"));
  }
  return {
    accepted: true,
    text: parts.join("\n\n"),
    source: "typed-advisory-experimental",
    factsVerified: true,
    advisoryTextVerified: false,
    advisoryTextMayContainUnsupportedClaims: true,
    recordIds: authoritativeRecords.map(({ record }) => record.recordId),
    receiptIds: authoritativeRecords.map(({ receiptId }) => receiptId),
    revisionId: expectedRevisionId
  };
}
