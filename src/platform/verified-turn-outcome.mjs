const EXPENSE_CAPABILITIES = new Set([
  "cashflow.record_monthly_actual",
  "cashflow.capture_pending_expenses",
  "cashflow.resolve_expense_purpose_scope",
  "cashflow.record_monthly_budget_batch"
]);

const MONTHLY_CASHFLOW_RECEIPT_COMMANDS = new Set([
  "record-monthly-cashflow-batch",
  "resolve-monthly-cashflow-purpose"
]);

function unwrapToolResult(value) {
  let current = value;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    if (current.type === "tool-call-deduplicated" && current.originalResult) {
      current = current.originalResult;
      continue;
    }
    if (current.type === "capability-error") return { envelope: null, payload: current, error: true };
    if (current.result && typeof current.result === "object") {
      const envelope = current;
      current = current.result;
      if (current.type === "capability-error") return { envelope, payload: current, error: true };
      if (current.type === "tool-call-deduplicated" && current.originalResult) {
        current = current.originalResult;
        continue;
      }
      return { envelope, payload: current, error: false };
    }
    return { envelope: null, payload: current, error: false };
  }
  return { envelope: null, payload: current ?? null, error: false };
}

function expenseRecords(snapshot) {
  return Array.isArray(snapshot?.planning?.monthlyCashflowRecords) ? snapshot.planning.monthlyCashflowRecords : [];
}

function pendingCaptures(snapshot) {
  return Array.isArray(snapshot?.planning?.pendingMonthlyCashflowCaptures) ? snapshot.planning.pendingMonthlyCashflowCaptures : [];
}

function planningReceipts(snapshot) {
  return Array.isArray(snapshot?.planning?.receipts) ? snapshot.planning.receipts : [];
}

function revisionIncludesCashflowRecord(revision, recordId) {
  return Boolean(revision && Array.isArray(revision.cashflowRecordIds) && revision.cashflowRecordIds.includes(recordId));
}

async function verifyRecord({ recordId, listedReceiptId, envelope, snapshot, getRevision, planId }) {
  if (typeof recordId !== "string") return { verified: false, reason: "record_id_missing" };
  const record = expenseRecords(snapshot).find((item) => item.recordId === recordId && item.status === "saved") ?? null;
  if (!record || record.planId && record.planId !== planId) return { verified: false, reason: "record_missing_from_store" };
  const matchingReceipts = planningReceipts(snapshot).filter((receipt) => receipt.entityType === "monthly_cashflow_record" &&
    receipt.entityId === recordId && MONTHLY_CASHFLOW_RECEIPT_COMMANDS.has(receipt.command));
  const receipt = typeof listedReceiptId === "string"
    ? matchingReceipts.find((item) => item.receiptId === listedReceiptId) ?? null
    : matchingReceipts.length === 1 ? matchingReceipts[0] : null;
  if (!receipt || matchingReceipts.length !== 1) return { verified: false, reason: "receipt_missing_or_ambiguous", record };
  const revisionId = typeof envelope?.dataVersion === "string" ? envelope.dataVersion
    : typeof envelope?.planRevisionId === "string" ? envelope.planRevisionId
      : typeof envelope?.revisionId === "string" ? envelope.revisionId : null;
  let revision = null;
  if (revisionId && typeof getRevision === "function") {
    try { revision = await getRevision(revisionId); } catch { revision = null; }
  }
  if (!revisionIncludesCashflowRecord(revision, recordId)) {
    return { verified: false, reason: "operation_revision_missing_record", record, receipt, revisionId };
  }
  return { verified: true, record, receipt, revisionId };
}

function currentScope(snapshot, scopeId, conversationId) {
  return snapshot?.planning?.pendingMonthlyCashflowClarificationScopes?.find((scope) =>
    scope.scopeId === scopeId && scope.conversationId === conversationId) ?? null;
}

function baseItem({ capabilityId, status, captureId = null, recordId = null, sourceMessageId = null,
  sourceVersion = null, recordVersion = null, receiptId = null, revisionId = null, readbackVerified = false,
  label = null, amountMinor = null, currency = null, recordKind = null, month = null, reason = null,
  toolCallId = null }) {
  return { capabilityId, status, captureId, recordId, sourceMessageId, sourceVersion, recordVersion,
    receiptId, revisionId, readbackVerified, label, amountMinor, currency, recordKind, month, reason, toolCallId };
}

export async function buildVerifiedExpenseTurnOutcome({ toolResults, proposedToolCalls = [], providerIncomplete = false,
  snapshot, getRevision, planId, conversationId, messageId }) {
  const itemsByKey = new Map();
  let sawExpenseTool = false;
  let storeReadbackAvailable = Boolean(snapshot?.plan?.planId === planId && typeof conversationId === "string");
  const put = (item, key = `${item.capabilityId}:${item.captureId ?? item.recordId ?? itemsByKey.size}`) => itemsByKey.set(key, item);

  for (const toolResult of Array.isArray(toolResults) ? toolResults : []) {
    const capabilityId = toolResult?.capabilityId;
    if (!EXPENSE_CAPABILITIES.has(capabilityId)) continue;
    sawExpenseTool = true;
    const { envelope, payload, error } = unwrapToolResult(toolResult.result);
    const verificationEnvelope = envelope ?? { dataVersion: toolResult.dataVersion };

    if (capabilityId === "cashflow.capture_pending_expenses") {
      if (error || toolResult.status !== "ok" || payload?.status !== "saved" && payload?.status !== "lineage_reused") {
        const currentRows = storeReadbackAvailable && typeof messageId === "string"
          ? pendingCaptures(snapshot).filter((capture) => capture.planId === planId && capture.conversationId === conversationId &&
            capture.sourceMessageId === messageId && capture.status === "pending")
          : [];
        const resultStatus = payload?.status ?? toolResult.status;
        const status = resultStatus === "conflict" || resultStatus === "idempotency_conflict" ? "conflict"
          : currentRows.length ? "unresolved" : "rejected";
        put(baseItem({ capabilityId, status, sourceMessageId: messageId ?? null,
          readbackVerified: storeReadbackAvailable && typeof messageId === "string",
          reason: payload?.message ?? resultStatus ?? "capture_not_saved" }));
        continue;
      }
      const returnedCaptures = Array.isArray(payload.captures) ? payload.captures : [];
      if (!returnedCaptures.length || payload.readbackVerified !== true) {
        put(baseItem({ capabilityId, status: "unresolved", sourceMessageId: messageId ?? null,
          readbackVerified: false, reason: "capture_result_lacks_verified_store_readback" }));
        continue;
      }
      for (const returned of returnedCaptures) {
        const persisted = storeReadbackAvailable ? pendingCaptures(snapshot).find((capture) =>
          capture.captureId === returned.captureId && capture.planId === planId && capture.conversationId === conversationId &&
          capture.sourceMessageId === returned.sourceMessageId && capture.sourceMessageId &&
          capture.version === returned.version && capture.label === returned.label && capture.amountMinor === returned.amountMinor &&
          capture.currency === returned.currency && capture.sourceExcerpt === returned.sourceExcerpt &&
          ["pending", "resolved"].includes(capture.status)) : null;
        if (!persisted) {
          put(baseItem({ capabilityId, status: "unresolved", captureId: returned.captureId ?? null,
            sourceMessageId: returned.sourceMessageId ?? null, sourceVersion: returned.version ?? null,
            label: returned.label ?? null, amountMinor: returned.amountMinor ?? null, currency: returned.currency ?? null,
            readbackVerified: false, reason: "capture_missing_or_changed_on_store_readback" }));
          continue;
        }
        const resolvedRecord = persisted.status === "resolved" ? expenseRecords(snapshot).find((record) =>
          persisted.resolvedRecordIds?.includes(record.recordId) && record.status === "saved") : null;
        const resolvedVerification = resolvedRecord ? await verifyRecord({ recordId: resolvedRecord.recordId, listedReceiptId: null,
          envelope: verificationEnvelope, snapshot, getRevision, planId }) : null;
        put(baseItem({ capabilityId,
          status: resolvedRecord ? resolvedVerification?.verified ? "classified-saved" : "unresolved" : "pending-captured",
          captureId: persisted.captureId, recordId: resolvedRecord?.recordId ?? null,
          sourceMessageId: persisted.sourceMessageId, sourceVersion: persisted.version,
          receiptId: resolvedVerification?.receipt?.receiptId ?? null,
          revisionId: resolvedVerification?.revisionId ?? envelope?.dataVersion ?? null,
          readbackVerified: resolvedRecord ? Boolean(resolvedVerification?.verified) : true,
          label: persisted.label, amountMinor: persisted.amountMinor, currency: persisted.currency,
          recordKind: resolvedRecord?.recordKind ?? null, month: resolvedRecord?.month ?? null,
          reason: payload.status === "lineage_reused"
            ? resolvedRecord && !resolvedVerification?.verified ? resolvedVerification?.reason ?? "resolved_record_not_verified" : "existing_source_lineage_reused"
            : null }));
      }
      continue;
    }

    if (capabilityId === "cashflow.resolve_expense_purpose_scope") {
      if (error || toolResult.status !== "ok" || payload?.type !== "expense-purpose-scope-resolution") {
        const status = payload?.status === "conflict" || toolResult.status === "conflict" ? "conflict" : "rejected";
        put(baseItem({ capabilityId, status, sourceMessageId: messageId ?? null,
          readbackVerified: storeReadbackAvailable, reason: payload?.message ?? payload?.status ?? "resolution_not_saved" }));
        continue;
      }
      const scope = currentScope(snapshot, payload.scopeId, conversationId);
      const operationOutcomes = Array.isArray(payload.outcomes) ? payload.outcomes : [];
      const listedReceipts = new Map((payload.recordReceipts ?? []).map((item) => [item.recordId, item.receiptId]));
      const listedRecords = new Map((payload.records ?? []).map((item) => [item.recordId, item]));
      const represented = new Set();
      for (const operation of operationOutcomes) {
        if (typeof operation.captureId !== "string") continue;
        represented.add(operation.captureId);
        const capture = pendingCaptures(snapshot).find((item) => item.captureId === operation.captureId &&
          item.planId === planId && item.conversationId === conversationId) ?? null;
        if (["saved", "unchanged"].includes(operation.status) && typeof operation.recordId === "string") {
          const verified = await verifyRecord({ recordId: operation.recordId,
            listedReceiptId: operation.receiptId ?? listedReceipts.get(operation.recordId), envelope: verificationEnvelope,
            snapshot, getRevision, planId });
          const captureLinked = capture?.status === "resolved" && capture.resolvedRecordIds?.includes(operation.recordId);
          const listed = listedRecords.get(operation.recordId);
          const payloadMatches = Boolean(listed && verified.record && listed.recordKind === verified.record.recordKind &&
            listed.categoryId === verified.record.categoryId && listed.amountMinor === verified.record.amountMinor &&
            listed.currency === verified.record.currency && listed.month === verified.record.month);
          const status = verified.verified && captureLinked && payloadMatches ? "classified-saved" : "unresolved";
          put(baseItem({ capabilityId, status, captureId: operation.captureId, recordId: operation.recordId,
            sourceMessageId: capture?.sourceMessageId ?? null,
            sourceVersion: scope?.captureRefs?.find((ref) => ref.captureId === operation.captureId)?.expectedVersion ?? null,
            recordVersion: capture?.version ?? null,
            receiptId: verified.receipt?.receiptId ?? operation.receiptId ?? listedReceipts.get(operation.recordId) ?? null,
            revisionId: verified.revisionId ?? null, readbackVerified: verified.verified && captureLinked && payloadMatches,
            label: verified.record?.customLabel ?? verified.record?.categoryId ?? listed?.label ?? null,
            amountMinor: verified.record?.amountMinor ?? listed?.amountMinor ?? null,
            currency: verified.record?.currency ?? listed?.currency ?? null,
            recordKind: verified.record?.recordKind ?? listed?.recordKind ?? null,
            month: verified.record?.month ?? listed?.month ?? null,
            reason: verified.reason ?? (!captureLinked ? "capture_to_record_link_missing" : !payloadMatches ? "tool_result_differs_from_store" : null) }));
        } else {
          const status = operation.status === "rejected" ? "rejected"
            : operation.status === "conflict" ? "conflict"
              : operation.status === "needs_currency" || operation.status === "unresolved" ? "unresolved" : "unresolved";
          put(baseItem({ capabilityId, status, captureId: operation.captureId,
            sourceMessageId: capture?.sourceMessageId ?? null,
            sourceVersion: scope?.captureRefs?.find((ref) => ref.captureId === operation.captureId)?.expectedVersion ?? null,
            recordVersion: capture?.version ?? null, readbackVerified: Boolean(storeReadbackAvailable && capture),
            label: capture?.label ?? null, amountMinor: capture?.amountMinor ?? null, currency: capture?.currency ?? null,
            reason: operation.reason ?? operation.status ?? "purpose_not_classified" }));
        }
      }
      for (const ref of scope?.captureRefs ?? []) {
        if (represented.has(ref.captureId) || !["open", "needs_currency"].includes(ref.status)) continue;
        const capture = pendingCaptures(snapshot).find((item) => item.captureId === ref.captureId) ?? null;
        put(baseItem({ capabilityId, status: "not-attempted", captureId: ref.captureId,
          sourceMessageId: capture?.sourceMessageId ?? null, sourceVersion: ref.expectedVersion,
          recordVersion: capture?.version ?? null, readbackVerified: Boolean(storeReadbackAvailable && capture),
          label: capture?.label ?? null, amountMinor: capture?.amountMinor ?? null, currency: capture?.currency ?? null,
          reason: "scope_capture_not_present_in_tool_submission" }));
      }
      if (!operationOutcomes.length && !scope) {
        put(baseItem({ capabilityId, status: "unresolved", readbackVerified: false,
          reason: "scope_or_item_outcomes_missing_from_store_and_tool_result" }));
      }
      continue;
    }

    if (["cashflow.record_monthly_budget_batch","cashflow.record_monthly_actual"].includes(capabilityId)) {
      if (error || toolResult.status !== "ok" || payload?.type !== "monthly-cashflow-save" ||
          !["saved", "unchanged"].includes(payload.status)) {
        const status = payload?.status === "conflict" || toolResult.status === "conflict" ? "conflict" : "rejected";
        put(baseItem({ capabilityId, status, sourceMessageId: messageId ?? null,
          readbackVerified: storeReadbackAvailable, reason: payload?.message ?? payload?.status ?? "budget_batch_not_saved" }));
        continue;
      }
      if (payload.status === "unchanged" && storeReadbackAvailable && payload.savedCount === 0 &&
          payload.records?.length === 0 && Array.isArray(payload.unchangedIds) && payload.unchangedCount > 0 &&
          payload.unchangedIds.length === payload.unchangedCount && new Set(payload.unchangedIds).size === payload.unchangedCount &&
          payload.recordKind === (capabilityId === "cashflow.record_monthly_actual" ? "actual" : "budget") &&
          verificationEnvelope.dataVersion === snapshot.plan.activeRevisionId) {
        for (const recordId of payload.unchangedIds) {
          const v = await verifyRecord({recordId, envelope:verificationEnvelope, snapshot, getRevision, planId});
          const r = v.record;
          const valid = v.verified && r.flowType === "expense" && r.recordKind === payload.recordKind && r.month === payload.month;
          put(baseItem({capabilityId, recordId, sourceMessageId:messageId, status:valid ? "unchanged" : "unresolved",
            readbackVerified:valid, receiptId:v.receipt?.receiptId, revisionId:v.revisionId,
            label:r?.customLabel ?? r?.categoryId, amountMinor:r?.amountMinor, currency:r?.currency,
            recordKind:r?.recordKind, month:r?.month, reason:valid ? null : v.reason ?? "replay_mismatch"}));
        }
        continue;
      }
      if (payload.status === "unchanged") {
        put(baseItem({capabilityId,status:"unresolved",readbackVerified:false,reason:"unchanged_batch_has_no_record_receipt_or_revision"}));
        continue;
      }
      for (const listed of payload.records ?? []) {
        const verified = await verifyRecord({ recordId: listed.recordId, listedReceiptId: null,
          envelope: verificationEnvelope, snapshot, getRevision, planId });
        const payloadMatches = Boolean(verified.record && verified.record.recordKind === payload.recordKind &&
          payload.recordKind === (capabilityId === "cashflow.record_monthly_actual" ? "actual" : "budget") &&
          verified.record.categoryId === listed.categoryId && verified.record.amountMinor === listed.amountMinor &&
          verified.record.currency === listed.currency && verified.record.month === listed.month);
        put(baseItem({ capabilityId, status: verified.verified && payloadMatches ? "classified-saved" : "unresolved",
          recordId: listed.recordId, sourceMessageId: messageId ?? null,
          receiptId: verified.receipt?.receiptId ?? null, revisionId: verified.revisionId ?? null,
          readbackVerified: verified.verified && payloadMatches,
          label: verified.record?.customLabel ?? verified.record?.categoryId ?? listed.label ?? null,
          amountMinor: verified.record?.amountMinor ?? listed.amountMinor ?? null,
          currency: verified.record?.currency ?? listed.currency ?? null,
          recordKind: verified.record?.recordKind ?? null, month: verified.record?.month ?? listed.month ?? null,
          reason: verified.reason ?? (!payloadMatches ? "tool_result_differs_from_store" : null) }));
      }
      if (!Array.isArray(payload.records) || payload.records.length === 0) {
        put(baseItem({ capabilityId, status: "unresolved",
          sourceMessageId: messageId ?? null, readbackVerified: false,
          reason: "saved_batch_contains_no_rows" }));
      }
    }
  }

  const expenseProposals = (Array.isArray(proposedToolCalls) ? proposedToolCalls : [])
    .filter((proposal) => EXPENSE_CAPABILITIES.has(proposal?.capabilityId));
  const resultsByCallId = new Set((Array.isArray(toolResults) ? toolResults : [])
    .map((item) => item?.toolCallId).filter((id) => typeof id === "string"));
  for (const proposal of expenseProposals) {
    if (typeof proposal.toolCallId === "string" && resultsByCallId.has(proposal.toolCallId)) continue;
    sawExpenseTool = true;
    const status = typeof proposal.toolCallId === "string" ? "not-attempted" : "unresolved";
    const count = Number.isInteger(proposal.itemCount) && proposal.itemCount > 0 && proposal.itemCount <= 25
      ? proposal.itemCount : 1;
    for (let ordinal = 0; ordinal < count; ordinal += 1) {
      put(baseItem({ capabilityId: proposal.capabilityId, status, sourceMessageId: messageId ?? null,
        readbackVerified: false, toolCallId: proposal.toolCallId ?? null,
        reason: typeof proposal.toolCallId === "string" ? "proposed_tool_call_not_submitted" : "proposal_submission_link_missing" }),
      `proposal:${proposal.toolCallId ?? proposal.capabilityId}:${ordinal}`);
    }
  }

  if (!sawExpenseTool) {
    if (!providerIncomplete) return null;
    return {
      schemaVersion: "northstar-verified-expense-turn-outcome@1.0.0",
      planId, conversationId, messageId, status: "unresolved", complete: false,
      providerIncomplete: true, readbackVerified: false,
      counts: { "pending-captured": 0, "classified-saved": 0, unchanged: 0, rejected: 0, conflict: 0, unresolved: 0, "not-attempted": 0 },
      items: []
    };
  }
  const items = [...itemsByKey.values()];
  const counts = Object.fromEntries(["pending-captured", "classified-saved", "unchanged", "rejected", "conflict", "unresolved", "not-attempted"]
    .map((status) => [status, items.filter((item) => item.status === status).length]));
  const statuses = new Set(items.map((item) => item.status));
  const status = providerIncomplete ? "partial" : statuses.size === 1 ? items[0]?.status ?? "unresolved"
    : statuses.has("rejected") || statuses.has("conflict") || statuses.has("unresolved") || statuses.has("not-attempted") ? "partial" : "mixed";
  const allClassifiedSaved = !providerIncomplete && items.length > 0 && items.every((item) => item.status === "classified-saved" && item.readbackVerified && item.receiptId);
  return {
    schemaVersion: "northstar-verified-expense-turn-outcome@1.0.0",
    planId, conversationId, messageId,
    status: allClassifiedSaved ? "classified-saved" : status,
    complete: allClassifiedSaved,
    providerIncomplete: Boolean(providerIncomplete),
    readbackVerified: storeReadbackAvailable && items.every((item) => item.readbackVerified),
    counts,
    items
  };
}

export function renderVerifiedExpenseTurnOutcome(outcome) {
  if (!outcome || !Array.isArray(outcome.items)) return null;
  if (!outcome.items.length) return outcome.providerIncomplete
    ? "【平台整理狀態】本回合未能完成，資料保存狀態尚未核實。請查看 Canvas。"
    : null;
  const count = (status) => outcome.counts?.[status] ?? 0;
  if (outcome.complete) {
    const saved = outcome.items.filter((item) => item.status === "classified-saved");
    const budgets = saved.filter((item) => item.recordKind === "budget").length;
    const actuals = saved.filter((item) => item.recordKind === "actual").length;
    const kinds = [budgets ? `${budgets} 項預算` : null, actuals ? `${actuals} 項實際開支` : null].filter(Boolean).join("、");
    return `【平台保存核對】Store 讀回及保存回條已核實 ${kinds || `${saved.length} 項財務記錄`}；詳情可在 Canvas 查看。`;
  }
  const pending = count("pending-captured");
  const rejected = count("rejected");
  const conflicts = count("conflict");
  const unresolved = count("unresolved");
  const notAttempted = count("not-attempted");
  const prefix = "【平台整理狀態】";
  if (pending && !rejected && !conflicts && !unresolved && !notAttempted && !outcome.providerIncomplete) {
    return `${prefix}已把 ${pending} 項保留在待整理清單；尚未正式保存為預算或實際開支，也不納入收支計算。請回答下方的用途問題後再分類。`;
  }
  const parts = [];
  if (count("unchanged")) parts.push(count("unchanged") + " 項與已有記錄相同，毋須再改");
  if (count("classified-saved")) parts.push(`${count("classified-saved")} 項已經 Store／回條核實保存`);
  if (pending) parts.push(`${pending} 項仍只是待整理資料，不納入收支計算`);
  if (rejected) parts.push(`${rejected} 項被平台拒絕，未能完成`);
  if (conflicts) parts.push(`${conflicts} 項遇到版本衝突，未能完成`);
  if (unresolved) parts.push(`${unresolved} 項的保存狀態未能核實`);
  if (notAttempted) parts.push(`${notAttempted} 項沒有提交保存操作`);
  if (outcome.providerIncomplete) parts.push("AI 回覆未能完成");
  return `${prefix}${parts.join("；") || "本回合資料整理未完成"}。請以 Canvas 中逐項狀態為準。`;
}

export function propertyExplanation(results, revision, modelText) {
  const matches = results.filter(item => item.capabilityId === "finance.analyze_property_mortgage");
  if (matches.length !== 1) return null;
  const [item] = matches;
  const evidence = item.result?.evidence;
  const a = evidence?.analysis;
  if (item.status !== "ok" || revision === undefined || item.dataVersion !== revision ||
      evidence?.packageId !== "property-mortgage" || evidence.coverage !== "available" ||
      a?.type !== "property-mortgage-analysis" || a.status !== "available" || a.currency !== "HKD") return null;
  const cents = [a.upfrontCashRequiredCents, a.monthlyMortgagePaymentCents, a.monthlyMortgageAndOwnershipCashCents];
  if (!cents.every(v => typeof v === "string" && /^\d+$/.test(v))) return null;
  const [upfront, payment, monthly] = cents.map(v =>
    (BigInt(v) / 100n).toLocaleString("en-US") + "." + v.padStart(2, "0").slice(-2));
  let choice;
  try { choice = JSON.parse(modelText); } catch { return null; }
  if (!["upfront", "monthly"].includes(choice?.focus) || !["reserve", "income"].includes(choice.next) ||
      Object.keys(choice).length !== 2) return null;
  const cash = "按你提供的假設，首期連成交費用合共要準備 HKD " + upfront + "。記得另外預留應急資金。";
  const ongoing = "按全期固定利率計算，每月供款約 HKD " + payment + "，加上持有成本，每月合共約 HKD " + monthly + "。";
  const question = choice.next === "reserve" ? "付清首期和成交費後，你希望手上還有多少現金應急？" :
    "扣除日常開支和其他還款後，你每月有多少收入可以用於住屋？";
  return [choice.focus === "monthly" ? ongoing + cash : cash + ongoing,
    "以上試算只計入你提供的費用，未反映銀行批核或家庭負擔能力，計算方法仍待獨立審閱。", question].join("\n\n");
}

export function composeVerifiedExpenseTurnResponse({ modelText = "", outcome = null, hasFinancialWriteActivity = false,
  preparedQuestions = [], providerIncomplete = false }) {
  const questions = [...new Set((Array.isArray(preparedQuestions) ? preparedQuestions : [])
    .filter((question) => typeof question === "string" && question.trim()).map((question) => question.trim()))];
  const prose = typeof modelText === "string" ? modelText.trim() : "";

  const parts = [];
  const outcomeText = renderVerifiedExpenseTurnOutcome(outcome);
  if (outcomeText) parts.push(outcomeText);
  else if (hasFinancialWriteActivity) parts.push("【平台整理狀態】本回合沒有可核實的保存結果；資料尚未證實完成，請查看 Canvas。");
  else if (providerIncomplete) parts.push("【平台整理狀態】本回合未能完成，資料保存狀態尚未核實。請查看 Canvas。");
  else parts.push("【平台財務狀態】本回合沒有可由 Store／保存回條核實的每月收支保存結果。請查看 Canvas 中逐項資料狀態。");
  parts.push(...questions);
  if (prose) parts.push("【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。");
  return {
    text: parts.filter(Boolean).join("\n\n"),
    modelTextSuppressed: Boolean(prose),
    source: "verified-platform-outcome"
  };
}
