import test from "node:test";
import assert from "node:assert/strict";
import {
  buildVerifiedExpenseTurnOutcome,
  composeVerifiedExpenseTurnResponse
} from "../src/platform/verified-turn-outcome.mjs";

const PLAN_ID = "plan-synthetic-h2r";
const CONVERSATION_ID = "conversation-synthetic-h2r";
const MESSAGE_ID = "message-synthetic-h2r";

function baseSnapshot(planning = {}) {
  return {
    plan: { planId: PLAN_ID },
    planning: {
      monthlyCashflowRecords: [],
      pendingMonthlyCashflowCaptures: [],
      receipts: [],
      pendingMonthlyCashflowClarificationScopes: [],
      ...planning
    }
  };
}

function batchToolResult({ status = "saved", records = [], dataVersion = "revision-synthetic-1" } = {}) {
  return {
    toolCallId: "call-budget-synthetic",
    capabilityId: "cashflow.record_monthly_budget_batch",
    status: "ok",
    dataVersion,
    result: {
      type: "monthly-cashflow-save", status, recordKind: "budget", month: "2026-11", records
    }
  };
}

function savedSnapshot({ recordId = "cashflow-record-1", receiptId = "receipt-1", amountMinor = "2740000" } = {}) {
  return baseSnapshot({
    monthlyCashflowRecords: [{
      recordId, planId: PLAN_ID, status: "saved", recordKind: "budget", categoryId: "housing",
      amountMinor, currency: "HKD", month: "2026-11", customLabel: "租樓"
    }],
    receipts: [{
      receiptId, entityType: "monthly_cashflow_record", entityId: recordId,
      command: "record-monthly-cashflow-batch"
    }]
  });
}

async function build(toolResults, snapshot, options = {}) {
  return buildVerifiedExpenseTurnOutcome({
    toolResults,
    proposedToolCalls: options.proposedToolCalls ?? [],
    providerIncomplete: options.providerIncomplete ?? false,
    snapshot,
    getRevision: async (revisionId) => revisionId === "revision-synthetic-1"
      ? { revisionId, cashflowRecordIds: ["cashflow-record-1"] }
      : null,
    planId: PLAN_ID,
    conversationId: CONVERSATION_ID,
    messageId: MESSAGE_ID
  });
}

test("negative: unchanged empty budget batch is not classified-saved without a record, receipt, revision and readback", async () => {
  const outcome = await build([batchToolResult({ status: "unchanged", records: [] })], baseSnapshot());
  assert.ok(outcome);
  assert.equal(outcome.complete, false);
  assert.equal(outcome.status, "unresolved");
  assert.equal(outcome.items.some((item) => item.status === "classified-saved"), false);
  assert.equal(outcome.items[0].reason, "unchanged_batch_has_no_record_receipt_or_revision");
  assert.equal(composeVerifiedExpenseTurnResponse({
    modelText: "已保存了。", outcome, hasFinancialWriteActivity: true
  }).text.includes("已經 Store／回條核實保存"), false);
});

test("positive control: classified-saved requires matching record, unique receipt, revision and Store readback", async () => {
  const records = [{ recordId: "cashflow-record-1", categoryId: "housing", amountMinor: "2740000",
    currency: "HKD", month: "2026-11", label: "租樓" }];
  const outcome = await build([batchToolResult({ records })], savedSnapshot());
  assert.equal(outcome.complete, true);
  assert.equal(outcome.items.length, 1);
  assert.equal(outcome.items[0].status, "classified-saved");
  assert.equal(outcome.items[0].recordId, "cashflow-record-1");
  assert.equal(outcome.items[0].receiptId, "receipt-1");
  assert.equal(outcome.items[0].revisionId, "revision-synthetic-1");
  assert.equal(outcome.items[0].readbackVerified, true);
});

test("negative: missing or duplicate receipt cannot become classified-saved", async () => {
  const records = [{ recordId: "cashflow-record-1", categoryId: "housing", amountMinor: "2740000",
    currency: "HKD", month: "2026-11", label: "租樓" }];
  const missingReceipt = await build([batchToolResult({ records })], baseSnapshot({
    monthlyCashflowRecords: savedSnapshot().planning.monthlyCashflowRecords
  }));
  assert.equal(missingReceipt.items[0].status, "unresolved");
  assert.equal(missingReceipt.complete, false);

  const duplicateReceipts = await build([batchToolResult({ records })], baseSnapshot({
    monthlyCashflowRecords: savedSnapshot().planning.monthlyCashflowRecords,
    receipts: [
      { receiptId: "receipt-1", entityType: "monthly_cashflow_record", entityId: "cashflow-record-1", command: "record-monthly-cashflow-batch" },
      { receiptId: "receipt-2", entityType: "monthly_cashflow_record", entityId: "cashflow-record-1", command: "record-monthly-cashflow-batch" }
    ]
  }));
  assert.equal(duplicateReceipts.items[0].status, "unresolved");
  assert.equal(duplicateReceipts.items[0].reason, "receipt_missing_or_ambiguous");
});

test("negative: revision or payload mismatch cannot become classified-saved", async () => {
  const records = [{ recordId: "cashflow-record-1", categoryId: "housing", amountMinor: "2740000",
    currency: "HKD", month: "2026-11", label: "租樓" }];
  const withoutRevision = await build([batchToolResult({ records, dataVersion: "revision-missing" })], savedSnapshot());
  assert.equal(withoutRevision.items[0].status, "unresolved");
  assert.equal(withoutRevision.items[0].reason, "operation_revision_missing_record");

  const payloadMismatch = await build([batchToolResult({ records })], savedSnapshot({ amountMinor: "3000000" }));
  assert.equal(payloadMismatch.items[0].status, "unresolved");
  assert.equal(payloadMismatch.items[0].reason, "tool_result_differs_from_store");
});

test("negative: pending capture must reread the same source message and capture version", async () => {
  const capture = { captureId: "capture-1", planId: PLAN_ID, conversationId: CONVERSATION_ID,
    sourceMessageId: MESSAGE_ID, version: 1, label: "租樓", amountMinor: "2740000", currency: "HKD",
    sourceExcerpt: "租樓 HKD 27,400", status: "pending" };
  const toolResult = { toolCallId: "call-capture", capabilityId: "cashflow.capture_pending_expenses", status: "ok",
    result: { type: "planning-capability-result", status: "ok", result: { type: "pending-monthly-cashflow-captures",
      status: "saved", readbackVerified: true, captures: [capture] } } };
  const mismatchedStore = baseSnapshot({ pendingMonthlyCashflowCaptures: [{ ...capture, sourceMessageId: "message-other-source" }] });
  const outcome = await build([toolResult], mismatchedStore);
  assert.equal(outcome.items[0].status, "unresolved");
  assert.equal(outcome.items[0].readbackVerified, false);
  assert.equal(outcome.items[0].reason, "capture_missing_or_changed_on_store_readback");
});

test("negative: proposal without a submitted expense tool is explicitly not-attempted", async () => {
  const outcome = await build([], baseSnapshot(), { proposedToolCalls: [{
    toolCallId: "call-not-submitted", capabilityId: "cashflow.capture_pending_expenses", itemCount: 2
  }] });
  assert.ok(outcome);
  assert.equal(outcome.complete, false);
  assert.equal(outcome.items.some((item) => item.status === "not-attempted"), true);
});

test("negative: financial save status suppresses every model claim, including an unrelated advisory answer", async () => {
  const outcome = await build([batchToolResult({ records: [{ recordId: "cashflow-record-1", categoryId: "housing",
    amountMinor: "2740000", currency: "HKD", month: "2026-11", label: "租樓" }] })], savedSnapshot());
  const reply = composeVerifiedExpenseTurnResponse({
    modelText: "已保存租金。另外，買樓要先比較首期和按揭。", outcome, hasFinancialWriteActivity: true
  });
  assert.equal(reply.modelTextSuppressed, true);
  assert.equal(reply.text.includes("買樓要先比較首期"), false);
  assert.equal(reply.text.includes("已保存租金"), false);
  assert.match(reply.text, /不顯示模型自由文字/u);
  assert.match(reply.text, /已核實/u);
});

test("negative: no tool proposal or submission cannot trust a bare model saved claim", () => {
  const reply = composeVerifiedExpenseTurnResponse({ modelText: "已保存你剛才提供的每月支出。" });
  assert.equal(reply.source, "verified-platform-outcome");
  assert.equal(reply.modelTextSuppressed, true);
  assert.equal(reply.text.includes("已保存你剛才提供的每月支出"), false);
  assert.match(reply.text, /沒有可由 Store／保存回條核實/u);
});

test("response contract maps every verified expense outcome state to platform-owned text", () => {
  const item = (status, extra = {}) => ({ capabilityId: "cashflow.record_monthly_budget_batch", status,
    recordId: null, receiptId: null, revisionId: null, readbackVerified: false, ...extra });
  const cases = [
    { name: "pending", outcome: { status: "pending-captured", complete: false, providerIncomplete: false,
      counts: { "pending-captured": 1 }, items: [item("pending-captured")] }, expected: /待整理清單/u },
    { name: "complete", outcome: { status: "classified-saved", complete: true, providerIncomplete: false,
      counts: { "classified-saved": 1 }, items: [item("classified-saved", { recordKind: "budget", readbackVerified: true, receiptId: "receipt-synthetic" })] }, expected: /1 項預算/u },
    { name: "partial", outcome: { status: "partial", complete: false, providerIncomplete: false,
      counts: { "classified-saved": 1, "pending-captured": 1, rejected: 1 }, items: [item("classified-saved"), item("pending-captured"), item("rejected")] }, expected: /仍只是待整理資料.*被平台拒絕/u },
    { name: "rejected", outcome: { status: "rejected", complete: false, providerIncomplete: false,
      counts: { rejected: 1 }, items: [item("rejected")] }, expected: /被平台拒絕/u },
    { name: "conflict", outcome: { status: "conflict", complete: false, providerIncomplete: false,
      counts: { conflict: 1 }, items: [item("conflict")] }, expected: /版本衝突/u },
    { name: "unresolved", outcome: { status: "unresolved", complete: false, providerIncomplete: false,
      counts: { unresolved: 1 }, items: [item("unresolved")] }, expected: /保存狀態未能核實/u },
    { name: "not-attempted", outcome: { status: "not-attempted", complete: false, providerIncomplete: false,
      counts: { "not-attempted": 1 }, items: [item("not-attempted")] }, expected: /沒有提交保存操作/u },
    { name: "provider-incomplete", outcome: { status: "unresolved", complete: false, providerIncomplete: true,
      counts: {}, items: [] }, expected: /未能完成/u }
  ];
  for (const scenario of cases) {
    const reply = composeVerifiedExpenseTurnResponse({ modelText: "已保存 99 項不同類別。", outcome: scenario.outcome,
      hasFinancialWriteActivity: true, providerIncomplete: scenario.outcome.providerIncomplete });
    assert.equal(reply.modelTextSuppressed, true, scenario.name);
    assert.equal(reply.text.includes("已保存 99 項"), false, scenario.name);
    assert.match(reply.text, scenario.expected, scenario.name);
  }
  const noToolReply = composeVerifiedExpenseTurnResponse({ modelText: "已保存 99 項不同類別。" });
  assert.equal(noToolReply.text.includes("已保存 99 項"), false);
  assert.match(noToolReply.text, /沒有可由 Store／保存回條核實/u);
});

test("negative: provider-incomplete turn cannot fall back to model success prose", () => {
  const reply = composeVerifiedExpenseTurnResponse({
    modelText: "全部已保存。", providerIncomplete: true
  });
  assert.equal(reply.modelTextSuppressed, true);
  assert.equal(reply.text.includes("全部已保存"), false);
  assert.match(reply.text, /保存狀態尚未核實/u);
});

test("negative: repeated prepared question is emitted once and model paraphrase is suppressed", () => {
  const question = "這些金額是預算還是實際開支？";
  const reply = composeVerifiedExpenseTurnResponse({
    modelText: "你列的支出是否都是預算？", preparedQuestions: [question, question]
  });
  assert.equal(reply.text.split(question).length - 1, 1);
  assert.equal(reply.text.includes("你列的支出是否都是預算"), false);
});

test("tradeoff: non-write advisor answer is also suppressed without semantic validation", () => {
  const reply = composeVerifiedExpenseTurnResponse({ modelText: "買樓前可以先比較首期、月供和預留現金。" });
  assert.equal(reply.modelTextSuppressed, true);
  assert.equal(reply.text.includes("買樓前可以先比較首期"), false);
  assert.match(reply.text, /不顯示模型自由文字/u);
});
