import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalStore } from "../../../../src/persistence/local-store.mjs";
import { createCapabilityCatalog } from "../../../../src/platform/capabilities.mjs";
import { buildMonthlyCashflowOverview, previousCalendarMonth } from "../../../../src/domain/monthly-cashflow-planning.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const evidencePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "reconciliation-cases.json");
const tempRoot = path.join(os.tmpdir(), "northstar-v4-g03-s1-evidence-");
const observedAt = new Date().toISOString();
const results = [];
const nowMonth = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit"
}).format(new Date());

function makeCatalog(store, conversationId) {
  return createCapabilityCatalog({
    store,
    getCandidate: () => null,
    setCandidate: () => {},
    getScenarioCandidate: () => null,
    getActualCandidate: () => null,
    setActualCandidate: () => {},
    getActiveConversationId: () => conversationId,
    listConversationIds: async () => [conversationId]
  });
}

function summarizeResult(result) {
  const value = result?.result ?? {};
  return {
    status: value.status ?? result?.status ?? null,
    scopeId: value.scopeId ?? null,
    persisted: value.persisted ?? null,
    replayed: value.replayed ?? false,
    savedCount: value.savedCount ?? 0,
    scopeReceiptId: value.scopeReceiptId ?? null,
    outcomes: value.outcomes ?? [],
    recordReceipts: value.recordReceipts ?? [],
    records: value.records ?? [],
    unresolvedCaptureIds: value.unresolvedCaptureIds ?? [],
    rejected: value.rejected ?? []
  };
}

async function runCase({ name, items, answer, decide, afterOpen, expectedStatus = "ok", currencyOnly = false, replay = false }) {
  await mkdir(tempRoot, { recursive: true });
  const directory = await mkdtemp(path.join(tempRoot, "case-"));
  const conversationId = "conversation-g03-s1-" + name.toLowerCase().replace(/[^a-z0-9]+/gu, "-");
  const store = await createLocalStore(directory);
  const catalog = makeCatalog(store, conversationId);
  const sourceText = "每月家庭開支：" + items.map((item) => item.sourceExcerpt).join("；") + "。";
  const sourceMessage = { messageId: "message-source-" + name, role: "user", content: sourceText };
  const answerMessage = { messageId: "message-answer-" + name, role: "user", content: answer };
  const questionMessage = { messageId: "message-question-" + name, role: "assistant", content: "這些開支是預算，還是已發生的實際開支？" };
  const context = ({ runId, messageId, currentUserText, messages }) => ({
    planId: "plan-local-default", conversationId, runId, toolCallId: "tool-" + runId, messageId,
    currentUserText, history: [], intakeCoverageSourceMessages: messages
  });
  const calls = [];
  const call = async (capabilityId, input, ctx) => {
    const envelope = await catalog.execute(capabilityId, input, ctx);
    calls.push({ capabilityId, input, output: summarizeResult(envelope) });
    return envelope;
  };

  try {
    const capturedEnvelope = await call("cashflow.capture_pending_expenses", { items }, context({
      runId: "capture-" + name, messageId: sourceMessage.messageId, currentUserText: sourceText, messages: [sourceMessage]
    }));
    const captures = capturedEnvelope.result.captures;
    const initialCaptureSnapshot = await store.getSnapshot();
    const initialCaptures = captures.map((capture) => initialCaptureSnapshot.planning.pendingMonthlyCashflowCaptures
      .find((row) => row.captureId === capture.captureId));
    const openedEnvelope = await call("cashflow.open_expense_purpose_scope", {
      captureIds: captures.map((capture) => capture.captureId)
    }, context({ runId: "open-" + name, messageId: sourceMessage.messageId, currentUserText: sourceText, messages: [sourceMessage] }));
    const scopeId = openedEnvelope.result.scopeId;
    await store.attachPendingMonthlyCashflowClarificationQuestion({
      openingMessageId: sourceMessage.messageId, conversationId, questionMessageId: questionMessage.messageId
    });

    if (afterOpen) await afterOpen({ store, captures, scopeId });
    const resolutionInput = { scopeId, items: decide(captures) };
    let resolution;
    try {
      resolution = await call("cashflow.resolve_expense_purpose_scope", resolutionInput, context({
        runId: "resolve-" + name, messageId: answerMessage.messageId, currentUserText: answer,
        messages: [sourceMessage, questionMessage, answerMessage]
      }));
    } catch (error) {
      if (error?.status !== "conflict") throw error;
      calls.push({ capabilityId: "cashflow.resolve_expense_purpose_scope", input: resolutionInput,
        output: { status: "conflict", errorStatus: error.status, message: error.message } });
      resolution = { result: { status: "conflict" } };
    }
    const apiSnapshot = await store.getSnapshot();
    const reopenedStore = await createLocalStore(directory);
    const reopened = await reopenedStore.getSnapshot();
    const savedRows = reopened.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    const scope = reopened.planning.pendingMonthlyCashflowClarificationScopes.find((candidate) => candidate.scopeId === scopeId);
    const overview = buildMonthlyCashflowOverview(reopened.planning.monthlyCashflowRecords, nowMonth, reopened.plan.activeRevisionId);
    const previousOverview = buildMonthlyCashflowOverview(reopened.planning.monthlyCashflowRecords, previousCalendarMonth(nowMonth), reopened.plan.activeRevisionId);
    const pending = reopened.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.conversationId === conversationId && capture.status === "pending");
    const expected = resolution.result.status;
    if (expected !== expectedStatus) throw new Error(name + " expected " + expectedStatus + " but got " + expected);
    let replayEvidence = null;
    if (replay) {
      const countBeforeReplay = (await store.getSnapshot()).planning.monthlyCashflowRecords.filter((record) => record.status === "saved").length;
      const replayEnvelope = await call("cashflow.resolve_expense_purpose_scope", resolutionInput, context({
        runId: "resolve-replay-" + name, messageId: answerMessage.messageId, currentUserText: answer,
        messages: [sourceMessage, questionMessage, answerMessage]
      }));
      const countAfterReplay = (await store.getSnapshot()).planning.monthlyCashflowRecords.filter((record) => record.status === "saved").length;
      if (!replayEnvelope.result.replayed || countAfterReplay !== countBeforeReplay) throw new Error(name + " replay created another financial record.");
      replayEvidence = { status: replayEnvelope.result.status, replayed: replayEnvelope.result.replayed,
        recordReceipts: replayEnvelope.result.recordReceipts, countBeforeReplay, countAfterReplay };
    }
    if (currencyOnly && (savedRows.length !== 0 || pending.length !== captures.length)) {
      throw new Error(name + " must persist currency only while leaving every expense pending. " + JSON.stringify({
        savedRows, pending, captures, captureStatuses: reopened.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.conversationId === conversationId)
      }));
    }
    results.push({
      name,
      sourceText,
      sourceMessageId: sourceMessage.messageId,
      answerText: answer,
      answerMessageId: answerMessage.messageId,
      calls,
      replayEvidence,
      captures: initialCaptures.map(({ captureId, label, amountMinor, currency, cadence, sourceExcerpt, sourceMessageId, version }) =>
        ({ captureId, label, amountMinor, currency, cadence, sourceExcerpt, sourceMessageId, version })),
      scope: scope ? {
        scopeId: scope.scopeId,
        openingMessageId: scope.openingMessageId,
        field: scope.field,
        status: scope.status,
        captureRefs: scope.captureRefs,
        questionMessageIds: scope.questionMessageIds,
        questionPromptMessageId: scope.questionPromptMessageId,
        receiptId: scope.receiptId
      } : null,
      activeRecordsAfterStoreReload: savedRows.map((record) => ({
        recordId: record.recordId,
        recordKind: record.recordKind,
        flowType: record.flowType,
        categoryId: record.categoryId,
        customLabel: record.customLabel,
        month: record.month,
        amountMinor: record.amountMinor,
        currency: record.currency,
        status: record.status,
        sourceRef: record.sourceRef,
        supersedesRecordId: record.supersedesRecordId
      })),
      pendingAfterStoreReload: pending.map(({ captureId, label, amountMinor, currency, version, status, sourceMessageId }) =>
        ({ captureId, label, amountMinor, currency, version, status, sourceMessageId })),
      durableReceiptsAfterStoreReload: reopened.planning.receipts.filter((receipt) =>
        receipt.entityType === "monthly_cashflow_record" || receipt.entityType === "monthly_cashflow_clarification_scope"),
      apiAndReloadedStoreAgree: apiSnapshot.plan.activeRevisionId === reopened.plan.activeRevisionId &&
        JSON.stringify(apiSnapshot.planning.monthlyCashflowRecords) === JSON.stringify(reopened.planning.monthlyCashflowRecords),
      calculation: {
        currentMonth: nowMonth,
        previousCompletedMonth: previousCalendarMonth(nowMonth),
        activeBudgetRowsInCurrentMonth: overview.rows.filter((row) => row.budget).map((row) => ({
          label: row.label, amountMinor: row.budget.amountMinor, currency: row.budget.currency, recordId: row.budget.recordId
        })),
        activeActualRowsInCurrentMonth: overview.rows.filter((row) => row.actual).map((row) => ({
          label: row.label, amountMinor: row.actual.amountMinor, currency: row.actual.currency, recordId: row.actual.recordId
        })),
        activeActualRowsInPreviousCompletedMonth: previousOverview.rows.filter((row) => row.actual).map((row) => ({
          label: row.label, amountMinor: row.actual.amountMinor, currency: row.actual.currency, recordId: row.actual.recordId
        }))
      }
    });
  } finally {
    const resolved = path.resolve(directory);
    if (resolved.startsWith(path.resolve(tempRoot) + path.sep)) await rm(resolved, { recursive: true, force: true });
  }
}

const baseRows = [
  { label: "租樓", sourceExcerpt: "租樓 HKD 27,400" },
  { label: "家用", sourceExcerpt: "家用 HKD 8,260" },
  { label: "交通", sourceExcerpt: "交通 HKD 3,180" }
];

await runCase({
  name: "ALL_BUDGETS",
  items: baseRows,
  answer: "全部係預算",
  replay: true,
  decide: (captures) => captures.map((capture) => ({
    captureId: capture.captureId, purpose: "budget",
    categoryId: capture.label === "租樓" ? "housing" : capture.label === "家用" ? "household" : "transport",
    currencyExcerpt: null
  }))
});

await runCase({
  name: "ONLY_RENT_ACTUAL",
  items: baseRows,
  answer: "只有租金係上月實際，其餘係預算",
  decide: (captures) => captures.map((capture) => ({
    captureId: capture.captureId, purpose: capture.label === "租樓" ? "actual" : "budget",
    categoryId: capture.label === "租樓" ? "housing" : capture.label === "家用" ? "household" : "transport",
    currencyExcerpt: null
  }))
});

await runCase({
  name: "EXCEPT_RENT_PARTIAL",
  items: baseRows,
  answer: "除了租金，其他都是預算",
  expectedStatus: "partial",
  decide: (captures) => captures.filter((capture) => capture.label !== "租樓").map((capture) => ({
    captureId: capture.captureId, purpose: "budget", categoryId: capture.label === "家用" ? "household" : "transport", currencyExcerpt: null
  }))
});

await runCase({
  name: "CURRENCY_ONLY",
  items: [
    { label: "租樓", sourceExcerpt: "租樓 27,400" },
    { label: "家用", sourceExcerpt: "家用 8,260" }
  ],
  answer: "以上金額都是港幣",
  expectedStatus: "partial",
  currencyOnly: true,
  decide: (captures) => [{ captureId: captures[0].captureId, purpose: null, categoryId: null, currencyExcerpt: "港幣" }]
});

await runCase({
  name: "STALE_AFTER_CANVAS_EDIT",
  items: [baseRows[0]],
  answer: "租金係預算",
  expectedStatus: "conflict",
  afterOpen: async ({ store, captures }) => {
    const currentCapture = (await store.getSnapshot()).planning.pendingMonthlyCashflowCaptures
      .find((row) => row.captureId === captures[0].captureId);
    const edit = await store.updatePendingMonthlyCashflowCapture({
      captureId: currentCapture.captureId, expectedVersion: currentCapture.version,
      label: currentCapture.label, amountMinor: "2000000", currency: currentCapture.currency
    });
    if (edit.status !== "ok") throw new Error("Synthetic Canvas edit should update the capture version before stale-answer test.");
  },
  decide: (captures) => [{ captureId: captures[0].captureId, purpose: "budget", categoryId: "housing", currencyExcerpt: null }]
});

const report = {
  goal: "G03-S1",
  observedAt,
  evidenceType: "synthetic direct Tool + LocalStore executions; no Live provider calls",
  cases: results
};
await writeFile(evidencePath, JSON.stringify(report, null, 2) + "\n", "utf8");
process.stdout.write("PASS: wrote " + results.length + " synthetic reconciliation traces to " + evidencePath + "\n");
for (const result of results) {
  process.stdout.write(JSON.stringify({
    name: result.name,
    captureIds: result.captures.map((capture) => capture.captureId),
    scopeId: result.scope?.scopeId,
    result: result.calls.findLast((call) => call.capabilityId === "cashflow.resolve_expense_purpose_scope")?.output.status,
    recordIds: result.activeRecordsAfterStoreReload.map((record) => record.recordId),
    pendingIds: result.pendingAfterStoreReload.map((capture) => capture.captureId),
    storeAgree: result.apiAndReloadedStoreAgree
  }) + "\n");
}
