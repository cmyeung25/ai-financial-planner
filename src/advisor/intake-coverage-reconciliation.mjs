import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const INTAKE_COVERAGE_SCHEMA_VERSION = "northstar-intake-coverage@1.1.0";

const ITEM_SPECS = Object.freeze({
  "financial_facts.prepare": { path: null, kind: "financial_fact", recordKey: "factId" },
  "financial_facts.prepare_batch": { path: "facts", kind: "financial_fact", recordKey: "factId" },
  "financial_items.prepare": { path: null, kind: "financial_item", recordKey: "financialItemId" },
  "financial_items.prepare_batch": { path: "items", kind: "financial_item", recordKey: "financialItemId" },
  "balance_observations.prepare": { path: null, kind: "balance_observation", recordKey: "observationId" },
  "balance_observations.prepare_batch": { path: "observations", kind: "balance_observation", recordKey: "observationId" },
  "cashflow.capture_pending_expenses": { path: "items", kind: "pending_monthly_expense", recordKey: "captureId" },
  "cashflow.record_monthly_budget_batch": { path: "entries", kind: "monthly_cashflow", recordKey: "recordId" },
  "cashflow.record_monthly_actual": { path: null, kind: "monthly_cashflow", recordKey: "recordId" },
  "actuals.record_observation": { path: null, kind: "actual_observation", recordKey: "observationId" }
});

const SEMANTIC_KEYS = Object.freeze([
  "fieldId", "subjectId", "financialItemId", "categoryId", "flowType", "unit", "currency", "cadence",
  "temporalBasis", "validFrom", "validTo", "ownerId", "payerId", "purpose", "kind", "category", "liquidityClass",
  "investabilityClass", "encumbranceStatus", "certainty", "scopeId", "asOfDate", "captureId"
]);
const VALUE_KEYS = new Set(["value", "amount", "amountMinor", "amountCents"]);
const LABEL_KEYS = new Set(["label", "customLabel", "description"]);
const ERROR_STATUSES = new Set(["invalid", "conflict", "forbidden", "not_found", "needs_user_input", "error", "rejected"]);

const FACT_PROOF_FIELDS = Object.freeze([
  "fieldId", "subjectId", "financialItemId", "value", "unit", "currency", "cadence", "certainty",
  "temporalBasis", "validFrom", "validTo", "ownerId", "payerId", "purpose"
]);
const FINANCIAL_ITEM_PROOF_FIELDS = Object.freeze([
  "kind", "category", "label", "currency", "liquidityClass", "investabilityClass", "encumbranceStatus", "securedByFinancialItemId"
]);
const BALANCE_OBSERVATION_PROOF_FIELDS = Object.freeze([
  "financialItemId", "amountMinor", "currency", "asOfDate", "precision", "certainty", "ownerId", "payerId",
  "observationKind", "supersedesObservationId"
]);
const PENDING_EXPENSE_PROOF_FIELDS = Object.freeze(["label", "amountMinor", "currency", "cadence", "sourceExcerpt"]);
const MONTHLY_CASHFLOW_PROOF_FIELDS = Object.freeze(["recordKind", "flowType", "categoryId", "customLabel", "amountMinor", "currency", "month"]);
const ACTUAL_OBSERVATION_PROOF_FIELDS = Object.freeze([
  "scopeId", "accountLabel", "amountCents", "currency", "asOfDate", "observationKind", "supersedesObservationId"
]);

/** Create an ephemeral, per-run key. Do not serialize or send this key to the model. */
export function createIntakeCoverageProofKey() {
  return randomBytes(32);
}

export function intakeCoverageEnabled(env = process.env) {
  return env.NORTHSTAR_INTAKE_RECONCILIATION !== "off" && env.NORTHSTAR_INTAKE_TRACE !== "off";
}

function allMatches(text, needle) {
  const matches = [];
  if (typeof text !== "string" || typeof needle !== "string" || needle.length === 0) return matches;
  let from = 0;
  while (from <= text.length - needle.length) {
    const start = text.indexOf(needle, from);
    if (start < 0) break;
    matches.push({ start, end: start + needle.length });
    from = start + Math.max(1, needle.length);
  }
  return matches;
}

export function locateSourceSpan(sourceExcerpt, sourceMessages = []) {
  if (typeof sourceExcerpt !== "string" || sourceExcerpt.length === 0) {
    return { status: "unavailable", sourceMessageId: null, span: null, candidates: [], reason: "source_excerpt_unavailable" };
  }
  const candidates = [];
  for (const message of sourceMessages) {
    if (message?.role !== "user" || typeof message.messageId !== "string" || typeof message.content !== "string") continue;
    for (const span of allMatches(message.content, sourceExcerpt)) {
      candidates.push({ sourceMessageId: message.messageId, start: span.start, end: span.end });
    }
  }
  if (candidates.length !== 1) {
    return {
      status: candidates.length ? "ambiguous" : "missing",
      sourceMessageId: null,
      span: null,
      candidates: candidates.slice(0, 20),
      reason: candidates.length ? "source_excerpt_matches_multiple_spans" : "source_excerpt_not_found"
    };
  }
  const match = candidates[0];
  const spanId = createHash("sha256").update(`${match.sourceMessageId}\u0000${match.start}\u0000${match.end}`).digest("hex").slice(0, 24);
  return {
    status: "matched",
    sourceMessageId: match.sourceMessageId,
    span: { start: match.start, end: match.end },
    spanId,
    candidates: []
  };
}

function candidatesFor(capabilityId, argumentsValue) {
  const spec = ITEM_SPECS[capabilityId];
  if (!spec || !argumentsValue || typeof argumentsValue !== "object" || Array.isArray(argumentsValue)) return [];
  const value = spec.path === null ? argumentsValue : argumentsValue[spec.path];
  if (spec.path !== null && !Array.isArray(value)) return [];
  const candidates = spec.path === null ? [value] : value;
  return candidates.filter((candidate) => candidate && typeof candidate === "object" && !Array.isArray(candidate))
    .map((candidate, ordinal) => ({ candidate, ordinal, spec }));
}

function intakeResultRows(capabilityId, result) {
  let value = result?.result ?? result ?? {};
  if (value.type === "tool-call-deduplicated" && value.originalResult) value = value.originalResult.result ?? value.originalResult;
  if (capabilityId.startsWith("financial_facts.")) {
    return [...(value.facts ?? (value.fact ? [value.fact] : [])), ...(value.unchangedFacts ?? [])];
  }
  if (capabilityId.startsWith("financial_items.")) {
    const items = value.financialItems ?? (value.financialItem ? [value.financialItem] : []);
    const revisions = value.financialItemRevisions ?? (value.financialItemRevision ? [value.financialItemRevision] : []);
    const revisionsById = new Map(revisions.map((revision) => [revision?.financialItemRevisionId, revision]));
    return items.map((item) => ({
      ...item,
      ...(revisionsById.has(item?.currentRevisionId) ? revisionsById.get(item.currentRevisionId) : {})
    }));
  }
  if (capabilityId.startsWith("balance_observations.")) return value.observations ?? (value.observation ? [value.observation] : []);
  if (capabilityId === "cashflow.capture_pending_expenses") return value.captures ?? [];
  if (["cashflow.record_monthly_budget_batch","cashflow.record_monthly_actual"].includes(capabilityId)) return value.records ?? [];
  if (capabilityId === "actuals.record_observation") return value.observation ? [value.observation] : [];
  return [];
}

function resultIdForRow(capabilityId, row) {
  if (capabilityId.startsWith("financial_facts.")) return row?.factId ?? null;
  if (capabilityId.startsWith("financial_items.")) return row?.financialItemId ?? null;
  if (capabilityId.startsWith("balance_observations.")) return row?.observationId ?? null;
  if (capabilityId === "cashflow.capture_pending_expenses") return row?.captureId ?? null;
  if (["cashflow.record_monthly_budget_batch","cashflow.record_monthly_actual"].includes(capabilityId)) return row?.recordId ?? null;
  if (capabilityId === "actuals.record_observation") return row?.observationId ?? null;
  return null;
}

function moneyToMinor(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const text = String(value).trim();
  if (!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/u.test(text)) return null;
  const negative = text.startsWith("-");
  const unsigned = (negative ? text.slice(1) : text).replaceAll(",", "");
  const [whole, fraction = ""] = unsigned.split(".");
  try {
    const minor = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
    return String(negative ? -minor : minor);
  } catch {
    return null;
  }
}

function currencyFromText(text) {
  if (typeof text !== "string") return null;
  const matches = [];
  const patterns = [
    ["HKD", /\bHKD\b|HK\$|港幣|港元/giu], ["USD", /\bUSD\b|US\$|美元|美金/giu],
    ["CNY", /\bCNY\b|人民幣|人民币/giu], ["AUD", /\bAUD\b|澳元/giu],
    ["CAD", /\bCAD\b|加元/giu], ["GBP", /\bGBP\b|英鎊|英镑/giu],
    ["EUR", /\bEUR\b|歐元|欧元/giu], ["JPY", /\bJPY\b|日圓|日元/giu],
    ["SGD", /\bSGD\b|新加坡元/giu]
  ];
  for (const [currency, pattern] of patterns) if (pattern.test(text)) matches.push(currency);
  const distinct = [...new Set(matches)];
  return distinct.length === 1 ? distinct[0] : null;
}

function sourceCurrency(candidate, sourceMessages, resultRow = null, capabilityId = null, argumentsValue = null) {
  const excerptCurrency = currencyFromText(candidate?.sourceExcerpt);
  if (excerptCurrency) return excerptCurrency;
  for (const text of [argumentsValue?.sharedCurrencyExcerpt, argumentsValue?.currencyClarificationExcerpt]) {
    const currency = currencyFromText(text);
    if (currency) return currency;
  }
  const matchingMessage = sourceMessages.find((message) => message?.role === "user" &&
    typeof candidate?.sourceExcerpt === "string" && message.content?.includes(candidate.sourceExcerpt));
  const messageCurrency = currencyFromText(matchingMessage?.content);
  if (messageCurrency) return messageCurrency;
  if (capabilityId === "actuals.record_observation") return "HKD";
  // Null is a persisted unknown for pending captures. A budget without a clear currency
  // cannot be linked because the capability requires a resolved currency.
  return resultRow?.currency === null ? null : null;
}

function candidateProjection(capabilityId, candidate, { sourceMessages = [], argumentsValue = null, resultRow = null } = {}) {
  if (!candidate || typeof candidate !== "object") return null;
  if (capabilityId.startsWith("financial_facts.")) {
    const required = ["fieldId", "value", "unit"];
    if (!required.every((key) => Object.hasOwn(candidate, key))) return null;
    return Object.fromEntries(FACT_PROOF_FIELDS.filter((key) => Object.hasOwn(candidate, key))
      .map((key) => [key, candidate[key]]));
  }
  if (capabilityId.startsWith("financial_items.")) {
    if (!["kind", "category"].every((key) => Object.hasOwn(candidate, key))) return null;
    return Object.fromEntries(FINANCIAL_ITEM_PROOF_FIELDS.filter((key) => Object.hasOwn(candidate, key))
      .map((key) => [key, candidate[key]]));
  }
  if (capabilityId.startsWith("balance_observations.")) {
    const required = ["financialItemId", "amountMinor", "currency", "asOfDate"];
    if (!required.every((key) => Object.hasOwn(candidate, key))) return null;
    return Object.fromEntries(BALANCE_OBSERVATION_PROOF_FIELDS.filter((key) => Object.hasOwn(candidate, key))
      .map((key) => [key, candidate[key]]));
  }
  if (capabilityId === "cashflow.capture_pending_expenses") {
    const amountMatches = typeof candidate.sourceExcerpt === "string"
      ? [...candidate.sourceExcerpt.matchAll(/(?:(?:HKD|HK\$|港幣|港元|USD|美元|美金|CNY|人民幣|人民币|AUD|澳元|CAD|加元|GBP|英鎊|英镑|EUR|歐元|欧元|JPY|日圓|日元|SGD|新加坡元)\s*)?([\d,]+(?:\.\d{1,2})?)\s*(?:元|蚊)?/giu)]
      : [];
    const amountMinor = amountMatches.length === 1 ? moneyToMinor(amountMatches[0][1]) : null;
    const matchingMessage = sourceMessages.find((message) => message?.role === "user" &&
      typeof candidate.sourceExcerpt === "string" && message.content?.includes(candidate.sourceExcerpt));
    if (!candidate.label || !candidate.sourceExcerpt || amountMinor === null) return null;
    return {
      label: candidate.label,
      amountMinor,
      currency: sourceCurrency(candidate, matchingMessage ? [matchingMessage] : sourceMessages, resultRow, capabilityId, argumentsValue),
      cadence: "monthly",
      sourceExcerpt: candidate.sourceExcerpt
    };
  }
  if (capabilityId === "cashflow.record_monthly_actual") {
    const match = candidate.sourceExcerpt?.match?.(/(?:HKD|HK\$|港元|港幣)\s*([\d,]+(?:\.\d{1,2})?)/iu);
    const amountMinor = match && moneyToMinor(match[1].replaceAll(",",""));
    if (!amountMinor || !candidate.month || !candidate.categoryId) return null;
    return {recordKind:"actual",categoryId:candidate.categoryId,amountMinor,currency:"HKD",month:candidate.month};
  }
  if (capabilityId === "cashflow.record_monthly_budget_batch") {
    const amountMinor = moneyToMinor(candidate.amount);
    if (amountMinor === null || typeof candidate.categoryId !== "string" || typeof candidate.sourceExcerpt !== "string" ||
        !resultRow || !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(resultRow.month ?? "")) return null;
    const currency = sourceCurrency(candidate, sourceMessages, resultRow, capabilityId, argumentsValue);
    if (!currency || currency !== resultRow.currency) return null;
    const projection = {
      recordKind: "budget",
      categoryId: candidate.categoryId,
      amountMinor,
      currency,
      month: resultRow.month
    };
    if (Object.hasOwn(candidate, "flowType")) projection.flowType = candidate.flowType;
    if (Object.hasOwn(candidate, "customLabel")) projection.customLabel = candidate.customLabel;
    return projection;
  }
  if (capabilityId === "actuals.record_observation") {
    const amountCents = moneyToMinor(candidate.amount);
    if (amountCents === null || typeof candidate.scopeId !== "string" || typeof candidate.asOfDate !== "string") return null;
    const projection = {
      scopeId: candidate.scopeId,
      amountCents,
      asOfDate: candidate.asOfDate,
    };
    if (Object.hasOwn(candidate, "accountLabel")) projection.accountLabel = candidate.accountLabel;
    if (Object.hasOwn(candidate, "observationKind")) projection.observationKind = candidate.observationKind;
    else if (candidate.unchanged === true) projection.observationKind = "unchanged";
    else if (candidate.supersedesObservationId) projection.observationKind = "correction";
    if (Object.hasOwn(candidate, "supersedesObservationId")) projection.supersedesObservationId = candidate.supersedesObservationId;
    if (Object.hasOwn(candidate, "currency")) projection.currency = candidate.currency;
    return projection;
  }
  return null;
}

function strictOwnFieldsEqual(expected, actual, fields) {
  return fields.every((key) => Object.hasOwn(expected, key) && Object.hasOwn(actual, key) && expected[key] === actual[key]);
}

function rowMatchesCandidate(capabilityId, candidate, row, { sourceMessages = [], argumentsValue = null } = {}) {
  if (!row || typeof row !== "object") return false;
  if (capabilityId.startsWith("financial_facts.")) {
    const projection = candidateProjection(capabilityId, candidate, { sourceMessages, argumentsValue, resultRow: row });
    return Boolean(projection && strictOwnFieldsEqual(projection, row, Object.keys(projection)));
  }
  if (capabilityId.startsWith("financial_items.")) {
    const projection = candidateProjection(capabilityId, candidate, { sourceMessages, argumentsValue, resultRow: row });
    return Boolean(projection && strictOwnFieldsEqual(projection, row, Object.keys(projection)));
  }
  if (capabilityId.startsWith("balance_observations.")) {
    const projection = candidateProjection(capabilityId, candidate, { sourceMessages, argumentsValue, resultRow: row });
    return Boolean(projection && strictOwnFieldsEqual(projection, row, Object.keys(projection)));
  }
  if (capabilityId === "cashflow.capture_pending_expenses") {
    const projection = candidateProjection(capabilityId, candidate, { sourceMessages, argumentsValue, resultRow: row });
    return Boolean(projection && strictOwnFieldsEqual(projection, row, PENDING_EXPENSE_PROOF_FIELDS));
  }
  if (["cashflow.record_monthly_budget_batch","cashflow.record_monthly_actual"].includes(capabilityId)) {
    const projection = candidateProjection(capabilityId, candidate, { sourceMessages, argumentsValue, resultRow: row });
    if (capabilityId === "cashflow.record_monthly_actual" && row.recordKind !== "actual") return false;
    const resultFields = ["categoryId", "amountMinor", "currency", "month"];
    if (!projection || !resultFields.every((key) => Object.hasOwn(row, key)) ||
        !strictOwnFieldsEqual(projection, row, resultFields)) return false;
    const availableCandidateFields = Object.keys(projection).filter((key) => Object.hasOwn(row, key));
    return strictOwnFieldsEqual(projection, row, availableCandidateFields) && typeof row.label === "string";
  }
  if (capabilityId === "actuals.record_observation") {
    const projection = candidateProjection(capabilityId, candidate, { sourceMessages, argumentsValue, resultRow: row });
    return Boolean(projection && strictOwnFieldsEqual(projection, row, Object.keys(projection).filter((key) => key !== "amountCents")) &&
      row.amountCents !== undefined && String(row.amountCents) === projection.amountCents);
  }
  return false;
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function signDigest(key, value) {
  if (!(Buffer.isBuffer(key) || key instanceof Uint8Array) || key.byteLength < 32) return null;
  return createHmac("sha256", key).update(stableJson(value)).digest("base64url");
}

function digestMatches(expected, actual) {
  if (typeof expected !== "string" || typeof actual !== "string") return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  return left.length === right.length && timingSafeEqual(left, right);
}

function recordReceiptProofPayload({ toolCallId, itemId, capabilityId, recordIds, receiptIds, revisionId,
  sourceMessageId, sourceSpan, semanticKeys, semanticDigest }) {
  return { toolCallId, itemId, capabilityId, recordIds, receiptIds, revisionId,
    sourceMessageId, sourceSpan, semanticKeys, semanticDigest };
}

function resultReceipts(capabilityId, resultEnvelope) {
  let value = resultEnvelope?.result ?? resultEnvelope ?? {};
  if (value.type === "tool-call-deduplicated" && value.originalResult) value = value.originalResult.result ?? value.originalResult;
  const receipts = value.receipts ?? (value.receipt ? [value.receipt] : []);
  return Array.isArray(receipts) ? receipts : [];
}

/** Build item-to-record links for a tool receipt without copying financial values into diagnostics. */
export function linkIntakeItemsToReceipts(capabilityId, argumentsValue, resultEnvelope, {
  toolCallId = null,
  sourceMessages = [],
  revisionId = resultEnvelope?.dataVersion ?? resultEnvelope?.result?.planRevisionId ?? null,
  proofKey = null
} = {}) {
  const candidates = candidatesFor(capabilityId, argumentsValue);
  const rows = intakeResultRows(capabilityId, resultEnvelope);
  const matchingRows = candidates.map(({ candidate }) => rows.map((row, index) =>
    rowMatchesCandidate(capabilityId, candidate, row, { sourceMessages, argumentsValue }) ? index : -1).filter((index) => index >= 0));
  const matchingCandidatesByRow = new Map();
  for (const indexes of matchingRows) for (const index of indexes) matchingCandidatesByRow.set(index, (matchingCandidatesByRow.get(index) ?? 0) + 1);
  const receipts = resultReceipts(capabilityId, resultEnvelope);
  return candidates.map(({ candidate, ordinal }, candidateIndex) => {
    const matches = matchingRows[candidateIndex];
    const rowIndex = matches.length === 1 && matchingCandidatesByRow.get(matches[0]) === 1 ? matches[0] : -1;
    const row = rowIndex >= 0 ? rows[rowIndex] : null;
    const id = resultIdForRow(capabilityId, row);
    const source = locateSourceSpan(candidate.sourceExcerpt, sourceMessages);
    const projected = row && typeof id === "string"
      ? candidateProjection(capabilityId, candidate, { sourceMessages, argumentsValue, resultRow: row })
      : null;
    const semanticKeys = projected ? Object.keys(projected).sort() : [];
    const semanticDigest = projected ? signDigest(proofKey, projected) : null;
    const linkedReceipts = typeof id === "string" ? receipts.filter((receipt) => receipt?.entityId === id) : [];
    const itemId = typeof toolCallId === "string" ? `${toolCallId}:item:${ordinal}` : null;
    const linkStatus = typeof id !== "string" ? (matches.length > 1 ? "ambiguous" : "unavailable")
      : !projected || !semanticDigest ? "unavailable" : "matched";
    const recordIds = linkStatus === "matched" ? [id] : [];
    const receiptIds = linkedReceipts.map((receipt) => receipt.receiptId).filter((receiptId) => typeof receiptId === "string");
    const payload = recordReceiptProofPayload({ toolCallId, itemId, capabilityId, recordIds, receiptIds, revisionId,
      sourceMessageId: source.sourceMessageId, sourceSpan: source.span, semanticKeys, semanticDigest });
    return {
      itemId,
      toolCallId,
      capabilityId,
      ordinal,
      recordIds,
      receiptIds,
      revisionId,
      sourceMessageId: source.sourceMessageId,
      sourceSpan: source.span,
      semanticKeys,
      semanticDigest,
      proof: signDigest(proofKey, payload),
      linkStatus
    };
  });
}

function semanticSummary(candidate, includeSyntheticValues) {
  const semantic = {};
  for (const key of SEMANTIC_KEYS) {
    if (Object.hasOwn(candidate, key) && (candidate[key] === null || ["string", "number", "boolean"].includes(typeof candidate[key]))) {
      semantic[key] = candidate[key];
    }
  }
  for (const key of LABEL_KEYS) {
    if (typeof candidate[key] === "string") {
      semantic.labelLength = candidate[key].length;
      if (includeSyntheticValues) semantic[key] = candidate[key];
    }
  }
  for (const key of VALUE_KEYS) {
    if (Object.hasOwn(candidate, key)) {
      semantic.valuePresent = candidate[key] !== null && candidate[key] !== undefined;
      semantic.valueType = candidate[key] === null ? "null" : typeof candidate[key];
      if (includeSyntheticValues) semantic[key] = candidate[key];
    }
  }
  if (typeof candidate.sourceExcerpt === "string") {
    semantic.sourceExcerptLength = candidate.sourceExcerpt.length;
    if (includeSyntheticValues) semantic.sourceExcerpt = candidate.sourceExcerpt;
  }
  return semantic;
}

export function describeIntakeToolItems(capabilityId, argumentsValue, {
  toolCallId = null,
  sourceMessages = [],
  includeSyntheticValues = false
} = {}) {
  const spec = ITEM_SPECS[capabilityId];
  if (!spec) return [];
  return candidatesFor(capabilityId, argumentsValue).map(({ candidate, ordinal }) => {
    const source = locateSourceSpan(candidate.sourceExcerpt, sourceMessages);
    return {
      itemId: typeof toolCallId === "string" ? `${toolCallId}:item:${ordinal}` : null,
      ordinal,
      itemKind: spec.kind,
      recordKey: spec.recordKey,
      capabilityId,
      source,
      semantic: semanticSummary(candidate, includeSyntheticValues),
      ...(includeSyntheticValues ? { sourceExcerpt: candidate.sourceExcerpt ?? null } : {})
    };
  });
}

function flattenRecordIds(result) {
  const grouped = result?.result?.recordIds ?? result?.recordIds;
  if (!grouped || typeof grouped !== "object") return {};
  return Object.fromEntries(Object.entries(grouped).map(([key, values]) => [key,
    Array.isArray(values) ? values.filter((value) => typeof value === "string") : []
  ]));
}

function idAt(ids, key, ordinal) {
  const list = ids?.[key];
  if (!Array.isArray(list)) return null;
  return list[ordinal] ?? null;
}

function recordsByKind(storeSnapshot) {
  const planning = storeSnapshot?.planning ?? {};
  const facts = [
    ...(Array.isArray(storeSnapshot?.facts) ? storeSnapshot.facts : []),
    ...(Array.isArray(planning.financialFacts) ? planning.financialFacts : [])
  ];
  return {
    financial_fact: uniqueBy(facts, (item) => item?.factId),
    financial_item: uniqueBy(planning.financialItems ?? [], (item) => item?.financialItemId),
    balance_observation: uniqueBy(planning.balanceObservations ?? [], (item) => item?.observationId),
    pending_monthly_expense: uniqueBy(planning.pendingMonthlyCashflowCaptures ?? [], (item) => item?.captureId),
    monthly_cashflow: uniqueBy(planning.monthlyCashflowRecords ?? [], (item) => item?.recordId),
    actual_observation: uniqueBy(storeSnapshot?.actualObservations ?? [], (item) => item?.observationId)
  };
}

function uniqueBy(items, keyFn) {
  const seen = new Set();
  return items.filter((item) => {
    const key = keyFn(item);
    if (typeof key !== "string" || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function findPersistedItem(item, recordId, records) {
  if (!recordId) return null;
  if (item.itemKind === "pending_monthly_expense") {
    const capture = records.pending_monthly_expense.find((record) => record.captureId === recordId);
    if (!capture) return null;
    if (capture.status === "resolved" && Array.isArray(capture.resolvedRecordIds) && capture.resolvedRecordIds.length) {
      const resolvedRecords = capture.resolvedRecordIds.map((id) => records.monthly_cashflow.find((record) => record.recordId === id) ?? null);
      return { record: capture, resolvedRecords };
    }
    return { record: capture, resolvedRecords: [] };
  }
  if (item.itemKind === "financial_item") {
    const financialItem = records.financial_item.find((record) => record.financialItemId === recordId);
    return financialItem ? { record: financialItem } : null;
  }
  const collection = records[item.itemKind] ?? [];
  return collection.find((record) => (record[item.recordKey] ?? record.recordId) === recordId) ?? null;
}

function toolResultForCall(eventsByCall, callId) {
  return typeof callId === "string" ? eventsByCall.get(callId) ?? null : null;
}

function resultStatus(toolResult) {
  const result = toolResult?.result ?? {};
  return result.errorKind || ERROR_STATUSES.has(result.resultStatus) || ERROR_STATUSES.has(result.envelopeStatus)
    ? "rejected"
    : null;
}

function receiptContract(itemKind) {
  if (itemKind === "financial_fact") return { entityType: "financial_fact", commands: ["confirm-financial-fact", "confirm-financial-fact-batch"] };
  if (itemKind === "financial_item") return { entityType: "financial_item", commands: ["add-financial-item", "confirm-financial-item-batch"] };
  if (itemKind === "balance_observation") return { entityType: "balance_observation", commands: ["record-balance-observation", "record-balance-observation-batch"] };
  if (itemKind === "monthly_cashflow") return { entityType: "monthly_cashflow_record", commands: ["record-monthly-cashflow-batch"] };
  if (itemKind === "actual_observation") return { entityType: null, commands: [] };
  return null;
}

function receiptRows(storeSnapshot) {
  return [...(storeSnapshot?.receipts ?? []), ...(storeSnapshot?.planning?.receipts ?? [])];
}

function receiptForRecord(storeSnapshot, item, recordId, linkedReceiptIds = []) {
  const contract = receiptContract(item.itemKind);
  if (!contract?.entityType) return { receipt: null, status: "unsupported_by_store_contract" };
  const all = receiptRows(storeSnapshot).filter((receipt) => receipt?.entityType === contract.entityType &&
    receipt?.entityId === recordId && contract.commands.includes(receipt.command));
  const linked = linkedReceiptIds.filter((id) => typeof id === "string");
  if (linked.length > 1) return { receipt: null, status: "ambiguous" };
  if (linked.length === 1) {
    const exact = all.filter((receipt) => receipt.receiptId === linked[0]);
    return exact.length === 1 ? { receipt: exact[0], status: "matched" } : { receipt: null, status: "missing_or_mismatched" };
  }
  if (all.length === 1) return { receipt: all[0], status: "matched" };
  return { receipt: null, status: all.length ? "ambiguous" : "missing" };
}

function revisionContainsRecord(item, recordId, revision, storeSnapshot) {
  if (!revision || typeof recordId !== "string") return false;
  if (item.itemKind === "financial_fact") return Array.isArray(revision.financialFactIds) && revision.financialFactIds.includes(recordId);
  if (item.itemKind === "monthly_cashflow") return Array.isArray(revision.cashflowRecordIds) && revision.cashflowRecordIds.includes(recordId);
  if (item.itemKind === "balance_observation") return Array.isArray(revision.balanceObservationIds) && revision.balanceObservationIds.includes(recordId);
  if (item.itemKind === "financial_item") {
    const ref = revision.financialItemRevisionRefs?.find((entry) => entry?.financialItemId === recordId);
    const financialItem = storeSnapshot?.planning?.financialItems?.find((entry) => entry.financialItemId === recordId);
    const itemRevision = financialItem && storeSnapshot?.planning?.financialItemRevisions?.find((entry) =>
      entry.financialItemRevisionId === ref?.financialItemRevisionId);
    return Boolean(ref && itemRevision?.financialItemId === recordId);
  }
  return false;
}

function revisionCommandMatchesReceipt(itemKind, revisionCommand, receiptCommand) {
  if (itemKind === "financial_item" && receiptCommand === "confirm-financial-item-batch") return revisionCommand === "add-financial-item-batch";
  const contract = receiptContract(itemKind);
  return Boolean(contract && contract.commands.includes(receiptCommand) && revisionCommand === receiptCommand);
}

function revisionsOf(storeSnapshot) {
  return [...(storeSnapshot?.revisions ?? []), ...(storeSnapshot?.planning?.planRevisions ?? [])];
}

function revisionRelationship(storeSnapshot, item, recordId, operationRevisionId, receipt) {
  if (item.itemKind === "actual_observation") {
    return { matched: false, revisionId: null, reason: "store_contract_has_no_plan_revision_for_actual_observation" };
  }
  const revisions = revisionsOf(storeSnapshot);
  const operationRevision = revisions.find((revision) => revision?.revisionId === operationRevisionId) ?? null;
  if (!operationRevision) {
    return { matched: false, revisionId: operationRevisionId ?? null, reason: "operation_revision_not_found" };
  }
  if (!revisionContainsRecord(item, recordId, operationRevision, storeSnapshot)) {
    return { matched: false, revisionId: operationRevisionId ?? null, reason: "operation_revision_does_not_contain_record" };
  }
  if (!receipt) return { matched: false, revisionId: operationRevision.revisionId, reason: "receipt_missing_for_revision_link" };
  const committedAt = Date.parse(receipt.committedAt ?? "");
  const originCandidates = revisions.filter((revision) => revisionContainsRecord(item, recordId, revision, storeSnapshot) &&
    revisionCommandMatchesReceipt(item.itemKind, revision.command, receipt.command) &&
    Number.isFinite(committedAt) && Number.isFinite(Date.parse(revision.createdAt ?? "")) &&
    Math.abs(Date.parse(revision.createdAt) - committedAt) <= 5000);
  if (originCandidates.length !== 1) {
    return { matched: false, revisionId: operationRevision.revisionId, reason: "receipt_origin_revision_not_uniquely_linked" };
  }
  return { matched: true, revisionId: operationRevision.revisionId, originRevisionId: originCandidates[0].revisionId, reason: null };
}

function recordForSemanticProof(item, recordId, storeSnapshot, operationRevisionId) {
  const records = recordsByKind(storeSnapshot);
  const persisted = findPersistedItem(item, recordId, records);
  if (!persisted) return null;
  if (item.itemKind === "financial_item") {
    const operationRevision = revisionsOf(storeSnapshot).find((revision) => revision?.revisionId === operationRevisionId);
    const itemRef = operationRevision?.financialItemRevisionRefs?.find((entry) => entry?.financialItemId === recordId);
    const revision = storeSnapshot?.planning?.financialItemRevisions?.find((entry) =>
      entry.financialItemRevisionId === itemRef?.financialItemRevisionId);
    return revision ? { ...revision, financialItemId: recordId } : null;
  }
  return persisted.record ?? persisted;
}

function persistedProjection(item, recordId, storeSnapshot, operationRevisionId, semanticKeys) {
  const record = recordForSemanticProof(item, recordId, storeSnapshot, operationRevisionId);
  if (!record) return null;
  const projection = {};
  for (const key of semanticKeys) {
    if (!Object.hasOwn(record, key)) return null;
    projection[key] = key === "amountCents" ? String(record[key]) : record[key];
  }
  return projection;
}

function verifyItemLink(itemReceipt, submission, toolResult, proofKey) {
  if (!itemReceipt || itemReceipt.linkStatus !== "matched" || !(itemReceipt.recordIds?.length > 0) ||
      typeof itemReceipt.itemId !== "string" || itemReceipt.toolCallId !== submission.toolCallId ||
      itemReceipt.capabilityId !== submission.capabilityId || itemReceipt.revisionId !== toolResult?.dataVersionAfter ||
      !Array.isArray(itemReceipt.semanticKeys) || !itemReceipt.semanticKeys.length || typeof itemReceipt.semanticDigest !== "string") return false;
  const payload = recordReceiptProofPayload({
    toolCallId: itemReceipt.toolCallId,
    itemId: itemReceipt.itemId,
    capabilityId: itemReceipt.capabilityId,
    recordIds: itemReceipt.recordIds,
    receiptIds: itemReceipt.receiptIds ?? [],
    revisionId: itemReceipt.revisionId,
    sourceMessageId: itemReceipt.sourceMessageId,
    sourceSpan: itemReceipt.sourceSpan,
    semanticKeys: itemReceipt.semanticKeys,
    semanticDigest: itemReceipt.semanticDigest
  });
  const proposedSource = submission.intakeItems?.find((item) => item?.itemId === itemReceipt.itemId)?.source;
  const sourceMatches = proposedSource?.status === "matched" &&
    proposedSource.sourceMessageId === itemReceipt.sourceMessageId &&
    proposedSource.span?.start === itemReceipt.sourceSpan?.start && proposedSource.span?.end === itemReceipt.sourceSpan?.end;
  return sourceMatches && digestMatches(signDigest(proofKey, payload), itemReceipt.proof);
}

function recordIdKeyForKind(itemKind) {
  if (itemKind === "financial_fact") return "factId";
  if (itemKind === "financial_item") return "financialItemId";
  if (itemKind === "balance_observation" || itemKind === "actual_observation") return "observationId";
  if (itemKind === "pending_monthly_expense") return "captureId";
  if (itemKind === "monthly_cashflow") return "recordId";
  return null;
}

function toolRecordIdsMatchLinks(toolResult, itemReceipts, itemKind) {
  const key = recordIdKeyForKind(itemKind);
  if (!key) return false;
  const reported = flattenRecordIds(toolResult?.result)[key] ?? [];
  const linked = itemReceipts.flatMap((receipt) => receipt?.recordIds ?? []);
  const uniqueReported = [...new Set(reported)].sort();
  const uniqueLinked = [...new Set(linked)].sort();
  return uniqueReported.length === reported.length && uniqueLinked.length === linked.length &&
    JSON.stringify(uniqueReported) === JSON.stringify(uniqueLinked);
}

function coverageRatio(expectedItems, observedItems) {
  const expectedIds = expectedItems.map((item) => item?.itemId);
  const observedIds = observedItems.map((item) => item?.itemId);
  const denominator = expectedItems.length;
  if (!denominator) return { status: "unavailable", numerator: null, denominator: null, reason: "no_model_proposals_observed" };
  const counts = new Map();
  for (const id of observedIds) if (typeof id === "string") counts.set(id, (counts.get(id) ?? 0) + 1);
  const numerator = expectedIds.filter((id) => typeof id === "string" && counts.get(id) === 1).length;
  return { status: "available", numerator, denominator, ratio: numerator / denominator };
}

function executionCoverage(toolSubmissions, toolResults, toolFailures) {
  const submissions = toolSubmissions.flatMap((event) => event.intakeItems ?? []);
  if (!submissions.length) return { status: "unavailable", numerator: null, denominator: null, reason: "no_tool_items_submitted" };
  const resultCalls = new Map();
  for (const event of [...toolResults, ...toolFailures]) {
    if (typeof event.toolCallId === "string") resultCalls.set(event.toolCallId, (resultCalls.get(event.toolCallId) ?? 0) + 1);
  }
  const numerator = submissions.filter((item) => {
    const submitted = toolSubmissions.filter((event) => (event.intakeItems ?? []).some((candidate) => candidate.itemId === item.itemId));
    return submitted.length === 1 && resultCalls.get(submitted[0].toolCallId) === 1;
  }).length;
  return { status: "available", numerator, denominator: submissions.length, ratio: numerator / submissions.length };
}

function durableCoverage(items) {
  const executed = items.filter((item) => item.toolResult &&
    !ERROR_STATUSES.has(item.toolResult.resultStatus) && !ERROR_STATUSES.has(item.toolResult.errorKind));
  if (!executed.length) return { status: "unavailable", numerator: null, denominator: null, reason: "no_successful_tool_results_observed" };
  const numerator = executed.filter((item) => item.persistence?.storeMatched === true &&
    (item.itemKind === "pending_monthly_expense" || item.persistence?.receiptMatched === true && item.persistence?.revisionMatched === true)).length;
  return { status: "available", numerator, denominator: executed.length, ratio: numerator / executed.length };
}

export function reconcileIntakeCoverage({ runId = null, runEvents = [], sourceMessages = [], storeSnapshot = null, includeSyntheticValues = false, proofKey = null } = {}) {
  const diagnosticEvents = runEvents.filter((event) => event?.type === "diagnostic-trace" || event?.event);
  const modelProposals = diagnosticEvents.filter((event) => event.event === "model_tool_proposed");
  const toolSubmissions = diagnosticEvents.filter((event) => event.event === "tool_call_submitted");
  const toolResults = diagnosticEvents.filter((event) => event.event === "tool_result");
  const toolFailures = diagnosticEvents.filter((event) => event.event === "tool_failed");
  const resultsByCallId = new Map();
  for (const event of toolResults) {
    if (typeof event.toolCallId !== "string") continue;
    resultsByCallId.set(event.toolCallId, [...(resultsByCallId.get(event.toolCallId) ?? []), event]);
  }
  const forcedIds = new Set(diagnosticEvents.filter((event) => event.event === "forced_continuation" && typeof event.toolCallId === "string")
    .map((event) => event.toolCallId));
  for (const event of diagnosticEvents.filter((item) => item.event === "forced_continuation_call_link")) {
    if (typeof event.toolCallId === "string") forcedIds.add(event.toolCallId);
  }
  const records = recordsByKind(storeSnapshot);
  const receiptChecks = [];
  const reconciledItems = [];
  const submittedCallIds = new Set(toolSubmissions.map((event) => event.toolCallId).filter(Boolean));

  for (const proposalEvent of modelProposals) {
    for (const proposed of proposalEvent.items ?? []) {
      if (submittedCallIds.has(proposalEvent.toolCallId)) continue;
      reconciledItems.push({
        ...proposed,
        source: proposed.source ?? locateSourceSpan(proposed.sourceExcerpt, sourceMessages),
        modelProposal: { toolCallId: proposalEvent.toolCallId, status: "proposed" },
        toolSubmission: null,
        toolExecution: { status: "not_submitted", resultCount: 0, failureCount: 0 },
        toolResult: null,
        persistence: { recordIds: [], revisionId: null, receiptMatched: false, storeMatched: false, linkAuthenticated: false },
        status: "pending",
        unresolvedReason: "model_proposed_but_tool_call_not_submitted"
      });
    }
  }

  for (const submission of toolSubmissions) {
    const submittedItems = Array.isArray(submission.intakeItems) ? submission.intakeItems : [];
    const matchingProposalEvents = modelProposals.filter((event) => event.toolCallId === submission.toolCallId);
    const proposalEvent = matchingProposalEvents.length === 1 ? matchingProposalEvents[0] : null;
    const proposedItems = proposalEvent?.items ?? [];
    const matchingResults = resultsByCallId.get(submission.toolCallId) ?? [];
    const toolResult = matchingResults.length === 1 ? matchingResults[0] : null;
    const matchingFailures = toolFailures.filter((event) => event.toolCallId === submission.toolCallId);
    const failed = matchingFailures[0] ?? null;
    const terminalEventCount = matchingResults.length + matchingFailures.length;
    const toolExecution = {
      status: terminalEventCount === 0 ? "not_observed"
        : terminalEventCount !== 1 ? "ambiguous"
          : matchingResults.length === 1 ? "result" : "failed",
      resultCount: matchingResults.length,
      failureCount: matchingFailures.length,
      resultStatus: toolResult?.result?.resultStatus ?? toolResult?.result?.envelopeStatus ?? null,
      errorKind: toolResult?.result?.errorKind ?? null,
      failureCategory: failed?.failure?.category ?? null
    };
    const resultLinks = toolResult?.itemReceipts ?? [];
    const recordIdsMatchLinks = Boolean(toolResult && matchingResults.length === 1 &&
      toolRecordIdsMatchLinks(toolResult, resultLinks, submittedItems[0]?.itemKind));
    const rejected = resultStatus(toolResult) || failed;
    for (const item of submittedItems) {
      const revisionId = toolResult?.dataVersionAfter ?? null;
      const sameItemProposals = proposedItems.filter((candidate) => candidate.itemId === item.itemId);
      const proposed = sameItemProposals.length === 1 ? sameItemProposals[0] : null;
      const sameItemReceiptLinks = (toolResult?.itemReceipts ?? []).filter((receipt) => receipt?.itemId === item.itemId);
      const receiptLink = sameItemReceiptLinks.length === 1 ? sameItemReceiptLinks[0] : null;
      const linkAuthenticated = Boolean(toolResult && matchingResults.length === 1 && receiptLink &&
        verifyItemLink(receiptLink, submission, toolResult, proofKey) &&
        recordIdsMatchLinks && receiptLink.itemId === item.itemId && sameItemProposals.length === 1);
      const recordIds = linkAuthenticated ? receiptLink.recordIds.filter((id) => typeof id === "string") : [];
      const persistedRows = recordIds.map((id) => findPersistedItem(item, id, records));
      const storedRows = persistedRows.map((persisted) => persisted?.record ?? persisted ?? null);
      const storeRowsExist = recordIds.length > 0 && storedRows.length === recordIds.length && storedRows.every(Boolean);
      const proofProjectionMatches = storeRowsExist && recordIds.every((id) => {
        const projection = persistedProjection(item, id, storeSnapshot, revisionId, receiptLink.semanticKeys);
        return Boolean(projection && digestMatches(receiptLink.semanticDigest, signDigest(proofKey, projection)));
      });
      const storeMatched = Boolean(storeRowsExist && proofProjectionMatches);
      const captureId = item.itemKind === "pending_monthly_expense"
        ? recordIds[0] ?? null
        : item.semantic?.captureId ?? null;
      const capture = captureId
        ? records.pending_monthly_expense.find((candidate) => candidate.captureId === captureId) ?? null
        : null;
      const resolvedIds = capture?.status === "resolved" && Array.isArray(capture.resolvedRecordIds)
        ? capture.resolvedRecordIds.filter((id) => typeof id === "string")
        : [];
      const receiptChecksForRows = recordIds.map((id, index) => receiptForRecord(storeSnapshot, item, id, receiptLink?.receiptIds ?? []));
      const receiptMatched = item.itemKind !== "pending_monthly_expense" && receiptChecksForRows.length === recordIds.length &&
        recordIds.length > 0 && receiptChecksForRows.every((check) => check.status === "matched");
      const receiptRowsMatched = receiptChecksForRows.map((check) => check.receipt);
      const revisionChecks = recordIds.map((id, index) => revisionRelationship(storeSnapshot, item, id, revisionId, receiptRowsMatched[index]));
      const revisionMatched = item.itemKind !== "pending_monthly_expense" && revisionChecks.length === recordIds.length &&
        recordIds.length > 0 && revisionChecks.every((check) => check.matched);
      const pendingCapture = item.itemKind === "pending_monthly_expense" && storeMatched && storedRows[0]?.status === "pending";
      const pendingCaptureResolved = item.itemKind === "monthly_cashflow" && capture?.status === "pending";
      let status;
      let unresolvedReason = null;
      if (!toolResult && failed) {
        status = "rejected";
        unresolvedReason = failed.failure?.category ?? "tool_execution_failed";
      } else if (rejected) {
        status = "rejected";
        unresolvedReason = toolResult?.result?.errorKind ?? toolResult?.result?.resultStatus ?? toolResult?.result?.envelopeStatus ?? "tool_rejected";
      } else if (!toolResult) {
        status = "pending";
        unresolvedReason = "tool_result_not_observed";
      } else if (pendingCapture && linkAuthenticated && item.source?.status === "matched") {
        status = "pending";
        unresolvedReason = "awaiting_expense_purpose_or_budget_resolution";
      } else if (storeMatched && receiptMatched && revisionMatched && linkAuthenticated && item.source?.status === "matched") {
        status = "saved";
      } else if (pendingCaptureResolved && !recordIds.length) {
        status = "pending";
        unresolvedReason = "pending_capture_not_yet_converted_to_budget_record";
      } else {
        status = "unexplained";
        unresolvedReason = !toolResult ? "tool_result_not_observed"
          : matchingResults.length !== 1 ? "tool_result_link_not_unique"
            : !receiptLink ? "item_to_result_link_missing_or_ambiguous"
              : item.source?.status !== "matched" ? item.source?.reason ?? "source_span_not_linked"
                : !linkAuthenticated ? "item_to_result_link_proof_invalid"
                : !recordIds.length ? "result_record_id_not_uniquely_linked"
                  : !storeRowsExist ? "linked_record_not_found_in_store_readback"
                    : !proofProjectionMatches ? "store_semantic_readback_mismatch"
                      : !receiptMatched ? "store_receipt_not_uniquely_linked_to_record"
                        : !revisionMatched ? (revisionChecks.find((check) => !check.matched)?.reason ?? "receipt_revision_relationship_unverified")
                          : "item_status_not_reconciled";
      }
      const itemReceipt = {
        recordIds,
        receiptIds: receiptRowsMatched.map((receipt) => receipt?.receiptId).filter(Boolean),
        resultLinkStatus: receiptLink?.linkStatus ?? "unavailable",
        linkAuthenticated,
        resultRecordIdsMatched: recordIdsMatchLinks,
        semanticReadbackMatched: proofProjectionMatches,
        pendingCaptureId: captureId,
        revisionId,
        revisionMatched,
        receiptMatched,
        storeMatched,
        receiptStatuses: receiptChecksForRows.map((check) => check.status),
        recordStatuses: storedRows.map((row) => row?.status ?? null),
        originRevisionIds: revisionChecks.map((check) => check.originRevisionId ?? null),
        captureResolvedRecordIds: resolvedIds
      };
      receiptChecks.push(itemReceipt);
      reconciledItems.push({
        ...item,
        source: item.source?.status ? item.source : locateSourceSpan(item.sourceExcerpt ?? proposed?.sourceExcerpt, sourceMessages),
        modelProposal: proposed ? { toolCallId: proposalEvent.toolCallId, status: "proposed" } : null,
        toolSubmission: {
          toolCallId: submission.toolCallId ?? null,
          capabilityId: submission.capabilityId,
          status: "submitted",
          origin: forcedIds.has(submission.toolCallId) ? "platform_forced_continuation" : proposed ? "model_proposal" : "unattributed"
        },
        toolExecution,
        toolResult: toolResult ? {
          resultType: toolResult.result?.resultType ?? null,
          resultStatus: toolResult.result?.resultStatus ?? null,
          errorKind: toolResult.result?.errorKind ?? null,
          deduplicated: toolResult.deduplicated === true,
          dataVersionBefore: toolResult.dataVersionBefore ?? null,
          dataVersionAfter: revisionId
        } : null,
        persistence: itemReceipt,
        status: proposed || forcedIds.has(submission.toolCallId) ? status : "unexplained",
        unresolvedReason: proposed || forcedIds.has(submission.toolCallId) ? unresolvedReason : "submitted_tool_call_has_no_model_proposal_or_forced_origin",
        ...(proposed ? { proposedSemantic: proposed.semantic } : {}),
        ...(receiptLink ? { receiptLinkStatus: receiptLink.linkStatus } : {})
      });
    }
  }

  const statuses = reconciledItems.map((item) => item.status);
  const hasUnresolved = statuses.some((status) => status !== "saved");
  const hasSaved = statuses.includes("saved");
  return {
    schemaVersion: INTAKE_COVERAGE_SCHEMA_VERSION,
    runId,
    modelRecognitionScope: "model_tool_call_arguments_only",
    preSubmissionRecognitionList: "unavailable",
    modelProposedItems: modelProposals.flatMap((event) => event.items ?? []),
    submittedItems: toolSubmissions.flatMap((event) => event.intakeItems ?? []),
    items: reconciledItems,
    itemCount: reconciledItems.length,
    savedCount: statuses.filter((status) => status === "saved").length,
    uniqueSavedRecordCount: new Set(reconciledItems.filter((item) => item.status === "saved")
      .flatMap((item) => item.persistence?.recordIds ?? [])).size,
    pendingCount: statuses.filter((status) => status === "pending").length,
    rejectedCount: statuses.filter((status) => status === "rejected").length,
    unexplainedCount: statuses.filter((status) => status === "unexplained").length,
    overallStatus: !statuses.length ? "no_intake_items_observed"
      : hasUnresolved ? (hasSaved ? "partial" : "incomplete") : "saved",
    independentManifestApplied: false,
    coverage: {
      source: { status: "unavailable", numerator: null, denominator: null, reason: "independent_ground_truth_not_supplied" },
      sourceSpan: { status: "unavailable", numerator: null, denominator: null, reason: "independent_ground_truth_not_supplied" },
      semantic: { status: "unavailable", numerator: null, denominator: null, reason: "independent_ground_truth_not_supplied" },
      submission: coverageRatio(modelProposals.flatMap((event) => event.items ?? []), toolSubmissions.flatMap((event) => event.intakeItems ?? [])),
      execution: executionCoverage(toolSubmissions, toolResults, toolFailures),
      durable: durableCoverage(reconciledItems)
    },
    sourceSpanLimitations: reconciledItems.filter((item) => item.source?.status !== "matched").map((item) => ({
      itemId: item.itemId,
      status: item.source?.status ?? "unavailable",
      reason: item.source?.reason ?? "source_span_unavailable"
    })),
    receiptReadbackCheckCount: receiptChecks.length
  };
}

export function combineIntakeCoverageReconciliations(reconciliations = []) {
  const allItems = reconciliations.flatMap((reconciliation) =>
    (reconciliation?.items ?? []).map((item) => ({ ...item, lifecycleStages: [{
      runId: reconciliation.runId ?? null,
      itemKind: item.itemKind,
      status: item.status,
      toolCallId: item.toolSubmission?.toolCallId ?? item.modelProposal?.toolCallId ?? null,
      recordIds: item.persistence?.recordIds ?? []
    }] })));
  const merged = [];
  const consumed = new Set();
  for (let index = 0; index < allItems.length; index += 1) {
    if (consumed.has(index)) continue;
    const item = allItems[index];
    if (item.itemKind === "pending_monthly_expense" && item.status === "pending") {
      const captureId = item.persistence?.recordIds?.[0] ?? null;
      const successors = allItems.map((candidate, candidateIndex) => ({ candidate, candidateIndex }))
        .filter(({ candidate, candidateIndex }) => candidateIndex !== index && !consumed.has(candidateIndex) &&
          candidate.itemKind === "monthly_cashflow" && candidate.semantic?.captureId === captureId &&
          candidate.persistence?.pendingCaptureId === captureId && candidate.status === "saved");
      const resolvedIds = [...new Set(successors.flatMap(({ candidate }) => candidate.persistence?.recordIds ?? []))].sort();
      const expectedResolvedIds = [...new Set(successors.flatMap(({ candidate }) => candidate.persistence?.captureResolvedRecordIds ?? []))].sort();
      const completeCaptureLineage = captureId && successors.length > 0 && expectedResolvedIds.length > 0 &&
        JSON.stringify(resolvedIds) === JSON.stringify(expectedResolvedIds) &&
        successors.every(({ candidate }) => candidate.persistence?.storeMatched === true && candidate.persistence?.receiptMatched === true &&
          candidate.persistence?.revisionMatched === true && candidate.persistence?.semanticReadbackMatched === true);
      if (completeCaptureLineage) {
        consumed.add(index);
        for (const successor of successors) consumed.add(successor.candidateIndex);
        const savedItems = successors.map(({ candidate }) => candidate);
        const last = savedItems.at(-1);
        merged.push({
          ...last,
          itemId: item.itemId,
          itemKind: "monthly_cashflow",
          lifecycleCaptureId: captureId,
          persistence: {
            ...last.persistence,
            recordIds: resolvedIds,
            pendingCaptureId: captureId,
            storeMatched: savedItems.every((candidate) => candidate.persistence?.storeMatched === true),
            receiptMatched: savedItems.every((candidate) => candidate.persistence?.receiptMatched === true),
            revisionMatched: savedItems.every((candidate) => candidate.persistence?.revisionMatched === true),
            recordStatuses: savedItems.flatMap((candidate) => candidate.persistence?.recordStatuses ?? [])
          },
          lifecycleStages: [
            item.lifecycleStages[0],
            ...savedItems.flatMap((candidate) => candidate.lifecycleStages)
          ],
          status: "saved",
          unresolvedReason: null
        });
        continue;
      }
    }
    consumed.add(index);
    merged.push(item);
  }
  const statuses = merged.map((item) => item.status);
  const hasSaved = statuses.includes("saved");
  const hasUnresolved = statuses.some((status) => status !== "saved");
  return {
    schemaVersion: INTAKE_COVERAGE_SCHEMA_VERSION,
    runIds: reconciliations.map((item) => item?.runId).filter(Boolean),
    modelRecognitionScope: "model_tool_call_arguments_only",
    preSubmissionRecognitionList: "unavailable",
    items: merged,
    itemCount: merged.length,
    savedCount: statuses.filter((status) => status === "saved").length,
    pendingCount: statuses.filter((status) => status === "pending").length,
    rejectedCount: statuses.filter((status) => status === "rejected").length,
    unexplainedCount: statuses.filter((status) => status === "unexplained").length,
    overallStatus: !statuses.length ? "no_intake_items_observed"
      : hasUnresolved ? (hasSaved ? "partial" : "incomplete") : "saved",
    independentManifestApplied: false
  };
}

function sourceEvidenceMatches(expectedSpan, expected, observed) {
  return typeof observed?.itemId === "string" && expectedSpan?.status === "matched" &&
    observed.source?.status === "matched" &&
    observed.source.sourceMessageId === expectedSpan.sourceMessageId &&
    observed.source.span?.start === expectedSpan.span?.start &&
    observed.source.span?.end === expectedSpan.span?.end &&
    (!expected?.itemKind || observed.itemKind === expected.itemKind);
}

function deduplicatedItemAliases(actualItems) {
  const aliases = new Map();
  for (const replay of actualItems) {
    if (replay?.toolResult?.deduplicated !== true || !replay.persistence?.storeMatched ||
        !replay.persistence?.semanticReadbackMatched || typeof replay.itemId !== "string") continue;
    const replayIds = [...new Set(replay.persistence.recordIds ?? [])].sort();
    if (!replayIds.length) continue;
    const primaries = actualItems.filter((candidate) => candidate?.toolResult?.deduplicated !== true &&
      candidate?.persistence?.storeMatched === true && candidate?.persistence?.semanticReadbackMatched === true &&
      candidate.itemKind === replay.itemKind && candidate.source?.status === replay.source?.status &&
      candidate.source?.sourceMessageId === replay.source?.sourceMessageId &&
      candidate.source?.span?.start === replay.source?.span?.start && candidate.source?.span?.end === replay.source?.span?.end &&
      JSON.stringify([...new Set(candidate.persistence?.recordIds ?? [])].sort()) === JSON.stringify(replayIds));
    if (primaries.length === 1 && typeof primaries[0].itemId === "string") aliases.set(replay.itemId, primaries[0].itemId);
  }
  return aliases;
}

function mapExpectedEvidenceToStage(expectedItems, expectedSpans, observedItems, aliases = new Map()) {
  const matchesByExpected = expectedItems.map((expected, expectedIndex) => {
    const groups = new Map();
    observedItems.forEach((observed, observedIndex) => {
      if (!sourceEvidenceMatches(expectedSpans[expectedIndex], expected, observed)) return;
      const canonicalId = aliases.get(observed.itemId) ?? observed.itemId;
      const group = groups.get(canonicalId) ?? [];
      group.push(observedIndex);
      groups.set(canonicalId, group);
    });
    return [...groups.entries()].map(([canonicalId, indexes]) => ({ canonicalId, indexes }));
  });
  const matchingExpectedCounts = new Map();
  for (const groups of matchesByExpected) {
    for (const group of groups) matchingExpectedCounts.set(group.canonicalId, (matchingExpectedCounts.get(group.canonicalId) ?? 0) + 1);
  }
  return matchesByExpected.map((groups) => {
    if (groups.length === 1 && matchingExpectedCounts.get(groups[0].canonicalId) === 1) {
      const group = groups[0];
      const primaryIndexes = group.indexes.filter((index) => observedItems[index]?.itemId === group.canonicalId);
      if (primaryIndexes.length !== 1) return { status: "ambiguous", observedIndex: null, candidateCount: groups.length };
      return { status: "observed", observedIndex: primaryIndexes[0], observedIndexes: group.indexes, candidateCount: 1 };
    }
    if (!groups.length) return { status: "not_observed", observedIndex: null, candidateCount: 0 };
    return { status: "ambiguous", observedIndex: null, candidateCount: groups.length };
  });
}

function manifestCoverage(numerator, expectedCount, unavailableCount = 0) {
  if (!expectedCount) return {
    status: "unavailable", numerator: null, denominator: null,
    reason: "independent_manifest_has_no_expected_items"
  };
  return {
    status: "available", numerator, denominator: expectedCount,
    ratio: numerator / expectedCount, unavailableCount
  };
}

function semanticReadbackForExpected(expected, candidate, storeSnapshot) {
  if (!storeSnapshot) return { match: null, reason: "store_snapshot_unavailable" };
  if (!candidate?.persistence?.recordIds?.length) return { match: null, reason: "no_linked_record_ids" };
  const readbackRows = persistedSemanticFor(candidate, storeSnapshot);
  if (!Array.isArray(readbackRows) || !readbackRows.length) return { match: null, reason: "store_readback_unavailable" };
  if (readbackRows.some((row) => !row)) return { match: null, reason: "linked_store_record_missing" };
  const matches = readbackRows.map((row) => semanticMatches(expected?.semantic ?? {}, row));
  if (matches.some((match) => match === false)) return { match: false, reason: "store_semantic_mismatch" };
  if (matches.every((match) => match === true)) return { match: true, reason: null };
  return { match: null, reason: "expected_semantic_fields_not_all_available" };
}

function durableStoreEvidence(candidate) {
  if (!candidate) return { status: "not_observed", recordIds: [] };
  const persistence = candidate.persistence ?? {};
  const recordIds = Array.isArray(persistence.recordIds) ? persistence.recordIds : [];
  if (candidate.itemKind === "pending_monthly_expense" && persistence.storeMatched === true) {
    return { status: "persisted_pending_capture", recordIds };
  }
  if (persistence.storeMatched === true && persistence.receiptMatched === true &&
      persistence.revisionMatched === true && persistence.linkAuthenticated === true) {
    return { status: "durable", recordIds };
  }
  return { status: "not_verified", recordIds, reason: candidate.unresolvedReason ?? "durable_store_chain_incomplete" };
}

export function evaluateIntakeCoverageManifest(reconciliation, manifest, { storeSnapshot = null } = {}) {
  const expectedItems = Array.isArray(manifest?.expectedItems) ? manifest.expectedItems : [];
  const modelProposedItems = Array.isArray(reconciliation?.modelProposedItems) ? reconciliation.modelProposedItems : [];
  const submittedItems = Array.isArray(reconciliation?.submittedItems) ? reconciliation.submittedItems : [];
  const actualItems = Array.isArray(reconciliation?.items) ? reconciliation.items : [];
  const aliases = deduplicatedItemAliases(actualItems);
  const expectedSpans = expectedItems.map((expected) => expected?.source?.status
    ? expected.source
    : locateSourceSpan(expected?.sourceExcerpt, manifest?.sourceMessages ?? []));
  const proposalMatches = mapExpectedEvidenceToStage(expectedItems, expectedSpans, modelProposedItems, aliases);
  const submissionMatches = mapExpectedEvidenceToStage(expectedItems, expectedSpans, submittedItems, aliases);
  const actualMatches = mapExpectedEvidenceToStage(expectedItems, expectedSpans, actualItems, aliases);
  const usedActualIndexes = new Set();

  const results = expectedItems.map((expected, expectedIndex) => {
    const sourceSpan = expectedSpans[expectedIndex];
    const proposalEvidence = proposalMatches[expectedIndex];
    const submissionEvidence = submissionMatches[expectedIndex];
    const actualEvidence = actualMatches[expectedIndex];
    const proposalItem = proposalEvidence.status === "observed" ? modelProposedItems[proposalEvidence.observedIndex] : null;
    const submissionItem = submissionEvidence.status === "observed" ? submittedItems[submissionEvidence.observedIndex] : null;
    const proposalFinalMatches = proposalItem?.itemId
      ? actualItems.map((item, index) => ({ item, index })).filter(({ item }) => item.itemId === proposalItem.itemId)
      : [];
    const submissionFinalMatches = submissionItem?.itemId
      ? actualItems.map((item, index) => ({ item, index })).filter(({ item }) => item.itemId === submissionItem.itemId &&
        item.toolSubmission?.status === "submitted")
      : [];
    const finalMatches = submissionFinalMatches.length ? submissionFinalMatches : proposalFinalMatches;
    const candidate = finalMatches.length === 1 ? finalMatches[0].item : null;
    const candidateIndex = finalMatches.length === 1 ? finalMatches[0].index : null;
    if (candidateIndex !== null) usedActualIndexes.add(candidateIndex);

    const proposalSubmissionConsistent = !proposalItem || !submissionItem || proposalItem.itemId === submissionItem.itemId;
    const proposalSemanticMatch = proposalItem
      ? semanticMatches(expected?.semantic ?? {}, proposalItem.semantic ?? {})
      : null;
    const linkedFinal = submissionEvidence.status === "observed" && submissionFinalMatches.length === 1
      ? submissionFinalMatches[0].item
      : null;
    const executionValue = linkedFinal?.toolExecution;
    const executionStatus = submissionEvidence.status !== "observed" ? "not_observed"
      : submissionFinalMatches.length !== 1 ? "ambiguous"
        : ["result", "failed"].includes(executionValue?.status) ? executionValue.status
          : executionValue?.status === "ambiguous" ? "ambiguous" : "not_observed";
    const semanticReadback = proposalSubmissionConsistent
      ? semanticReadbackForExpected(expected, candidate, storeSnapshot)
      : { match: null, reason: "proposal_and_submission_item_ids_differ" };
    const durableStore = proposalSubmissionConsistent ? durableStoreEvidence(linkedFinal ?? candidate)
      : { status: "not_verified", recordIds: [], reason: "proposal_and_submission_item_ids_differ" };

    let status = candidate?.status ?? "pending";
    let stage = candidate?.unresolvedReason ?? null;
    let reason = candidate?.unresolvedReason ?? null;
    if (sourceSpan?.status !== "matched") {
      status = "unexplained";
      stage = "expected_source_span_unavailable";
      reason = sourceSpan?.reason ?? "expected_source_span_unavailable";
    } else if (proposalEvidence.status === "ambiguous" || submissionEvidence.status === "ambiguous" ||
               actualEvidence.status === "ambiguous" || !proposalSubmissionConsistent) {
      status = "unexplained";
      stage = "source_link_ambiguous";
      reason = "source_span_matches_multiple_or_conflicting_observed_items";
    } else if (submissionItem && submissionFinalMatches.length !== 1) {
      status = "unexplained";
      stage = "submitted_item_missing_from_reconciliation";
      reason = "submitted_item_id_has_no_unique_reconciled_item";
    } else if (!proposalItem && !submissionItem) {
      status = "pending";
      stage = "source_span_present_but_no_tool_proposal_observed";
      reason = "source_span_present_but_no_tool_proposal_observed_model_understanding_unknown";
    } else if (submissionItem && executionStatus === "not_observed") {
      status = "pending";
      stage = "tool_submission_has_no_terminal_execution_event";
      reason = "tool_submission_has_no_unique_result_or_failure_event";
    } else if (candidate?.status === "saved" && semanticReadback.match !== true) {
      status = "unexplained";
      stage = semanticReadback.match === false ? "saved_record_semantics_do_not_match_manifest" : "saved_record_semantics_unavailable";
      reason = semanticReadback.reason ?? "saved_record_semantics_not_proven_against_manifest";
    } else if (candidate?.status === "saved" && semanticReadback.match === true) {
      status = "saved";
      stage = "durable_store_and_semantic_readback_matched";
      reason = null;
    } else if (candidate?.status === "unexplained" && !reason) {
      stage = "persistence_or_lineage_unverified";
      reason = "persistence_or_lineage_unverified";
    }

    return {
      expectedItemId: expected?.itemId ?? `expected-${expectedIndex}`,
      sourceMessageId: sourceSpan?.sourceMessageId ?? null,
      span: sourceSpan?.span ?? null,
      sourceSpan: {
        status: sourceSpan?.status === "matched" ? "present" : sourceSpan?.status ?? "unavailable",
        sourceMessageId: sourceSpan?.sourceMessageId ?? null,
        span: sourceSpan?.span ?? null,
        meaning: "source_span_presence_does_not_establish_model_understanding"
      },
      proposal: {
        status: proposalEvidence.status,
        itemId: proposalItem?.itemId ?? null,
        capabilityId: proposalItem?.capabilityId ?? null,
        semanticMatch: proposalSemanticMatch
      },
      submission: {
        status: submissionEvidence.status,
        itemId: submissionItem?.itemId ?? null,
        capabilityId: submissionItem?.capabilityId ?? null
      },
      execution: {
        status: executionStatus,
        outcome: executionValue?.status ?? null,
        resultStatus: executionValue?.resultStatus ?? null,
        errorKind: executionValue?.errorKind ?? null,
        failureCategory: executionValue?.failureCategory ?? null
      },
      durableStore,
      actualItemId: candidate?.itemId ?? null,
      actualIndex: candidateIndex,
      semanticMatch: semanticReadback.match,
      semanticEvidenceSource: semanticReadback.match === null ? "unavailable" : "store_readback_vs_manifest",
      semanticReason: semanticReadback.reason,
      proposalSubmissionConsistent,
      status,
      stage,
      reason,
      causeDistinguishable: Boolean(candidate?.unresolvedReason)
    };
  });

  const unexpectedActualItems = actualItems.map((item, index) => ({ item, index }))
    .filter(({ index }) => !usedActualIndexes.has(index)).map(({ item, index }) => ({ ...item, _actualIndex: index }));
  const matchedRecordIds = new Set(actualItems.filter((_item, index) => usedActualIndexes.has(index))
    .flatMap((item) => item.persistence?.recordIds ?? []));
  const deduplicatedReplays = unexpectedActualItems.filter((item) => item.toolResult?.deduplicated === true &&
    item.persistence?.storeMatched === true && item.persistence?.semanticReadbackMatched === true &&
    (item.persistence?.recordIds ?? []).some((id) => matchedRecordIds.has(id)));
  const trulyUnexpectedItems = unexpectedActualItems.filter((item) => !deduplicatedReplays.includes(item));
  const expectedCount = results.length;
  const sourceSpanCount = results.filter((item) => item.sourceSpan.status === "present").length;
  const proposalCount = results.filter((item) => item.proposal.status === "observed").length;
  const submissionCount = results.filter((item) => item.submission.status === "observed").length;
  const executionCount = results.filter((item) => ["result", "failed"].includes(item.execution.status)).length;
  const durableStoreCount = results.filter((item) => ["durable", "persisted_pending_capture"].includes(item.durableStore.status)).length;
  const semanticMatchCount = results.filter((item) => item.semanticMatch === true).length;
  const coverage = expectedCount ? {
    sourceSpan: manifestCoverage(sourceSpanCount, expectedCount, results.filter((item) => item.sourceSpan.status !== "present").length),
    proposal: manifestCoverage(proposalCount, expectedCount, results.filter((item) => item.proposal.status !== "observed").length),
    submission: manifestCoverage(submissionCount, expectedCount, results.filter((item) => item.submission.status !== "observed").length),
    execution: manifestCoverage(executionCount, expectedCount, results.filter((item) => !["result", "failed"].includes(item.execution.status)).length),
    durableStore: manifestCoverage(durableStoreCount, expectedCount, results.filter((item) => !["durable", "persisted_pending_capture"].includes(item.durableStore.status)).length),
    semanticReadback: manifestCoverage(semanticMatchCount, expectedCount, results.filter((item) => item.semanticMatch === null).length),
    semanticMetricMeaning: "expected_manifest_vs_store_readback_only_not_internal_model_understanding"
  } : {
    sourceSpan: manifestCoverage(0, expectedCount),
    proposal: manifestCoverage(0, expectedCount),
    submission: manifestCoverage(0, expectedCount),
    execution: manifestCoverage(0, expectedCount),
    durableStore: manifestCoverage(0, expectedCount),
    semanticReadback: manifestCoverage(0, expectedCount),
    semanticMetricMeaning: "expected_manifest_vs_store_readback_only_not_internal_model_understanding"
  };
  const everyExpectedSaved = expectedCount > 0 && results.every((item) => item.status === "saved");
  return {
    schemaVersion: "northstar-intake-coverage-manifest@1.1.0",
    manifestId: manifest?.manifestId ?? "unavailable",
    fixtureOnlyMarker: manifest?.fixtureOnlyMarker ?? null,
    fixtureAppliedAfterRun: true,
    fixtureInjectedIntoModelContext: false,
    sourceSpanMeaning: "present_in_manifest_source_only_not_model_understanding",
    results,
    expectedCount,
    matchedCount: results.filter((item) => item.actualItemId).length,
    unexplainedCount: results.filter((item) => item.status === "unexplained").length,
    semanticMismatchCount: results.filter((item) => item.semanticMatch === false).length,
    semanticUnavailableCount: results.filter((item) => item.semanticMatch === null).length,
    coverage,
    deduplicatedReplayCount: deduplicatedReplays.length,
    unexpectedActualItems: trulyUnexpectedItems.map((item) => ({ itemId: item.itemId ?? null, actualIndex: item._actualIndex,
      status: item.status, capabilityId: item.capabilityId, reason: typeof item.itemId === "string" ? "not_uniquely_mapped_to_manifest" : "missing_item_id" })),
    overallStatus: everyExpectedSaved && trulyUnexpectedItems.length === 0 ? "pass" : "fail"
  };
}

function semanticMatches(expected, actual) {
  let compared = 0;
  let unavailable = false;
  for (const [key, value] of Object.entries(expected ?? {})) {
    if (!Object.hasOwn(actual ?? {}, key)) {
      unavailable = true;
      continue;
    }
    compared += 1;
    if (actual[key] !== value) return false;
  }
  if (!compared || unavailable) return null;
  return true;
}

function persistedSemanticFor(item, storeSnapshot) {
  if (!storeSnapshot) return null;
  const planning = storeSnapshot.planning ?? {};
  const ids = item.persistence?.recordIds ?? [];
  if (!ids.length) return null;
  return ids.map((id) => {
    if (item.itemKind === "financial_fact") return [...(storeSnapshot.facts ?? []), ...(planning.financialFacts ?? [])].find((candidate) => candidate.factId === id) ?? null;
    if (item.itemKind === "financial_item") {
      const row = (planning.financialItems ?? []).find((candidate) => candidate.financialItemId === id);
      const revisionRef = revisionsOf(storeSnapshot).find((revision) => revision.revisionId === item.persistence?.revisionId)
        ?.financialItemRevisionRefs?.find((entry) => entry.financialItemId === id);
      return (planning.financialItemRevisions ?? []).find((candidate) => candidate.financialItemRevisionId === revisionRef?.financialItemRevisionId) ?? row ?? null;
    }
    if (item.itemKind === "balance_observation") return (planning.balanceObservations ?? []).find((candidate) => candidate.observationId === id) ?? null;
    if (item.itemKind === "pending_monthly_expense") return (planning.pendingMonthlyCashflowCaptures ?? []).find((candidate) => candidate.captureId === id) ?? null;
    if (item.itemKind === "monthly_cashflow") return (planning.monthlyCashflowRecords ?? []).find((candidate) => candidate.recordId === id) ?? null;
    if (item.itemKind === "actual_observation") return (storeSnapshot.actualObservations ?? []).find((candidate) => candidate.observationId === id) ?? null;
    return null;
  });
}
