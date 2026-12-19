import test from "node:test";
import assert from "node:assert/strict";
import { createRunRegistry } from "../src/advisor/run-registry.mjs";

test("run registry replays ordered events after the requested event ID without retaining a listener after disconnect", () => {
  const registry = createRunRegistry();
  const controller = new AbortController();
  assert.equal(registry.create({ runId: "run-11111111-1111-4111-8111-111111111111", controller }), true);
  const runId = "run-11111111-1111-4111-8111-111111111111";
  registry.publish(runId, { type: "started", runId });
  registry.publish(runId, { type: "thinking-summary", text: "整理合成資料" });

  const received = [];
  const subscription = registry.subscribe(runId, 1, (event) => received.push(event));
  assert.deepEqual(subscription.events.map((event) => event.id), [2]);
  assert.deepEqual(subscription.events.map((event) => event.type), ["thinking-summary"]);
  subscription.unsubscribe();

  registry.publish(runId, { type: "tool-status", status: "running", title: "核對表格" });
  registry.publish(runId, { type: "diagnostic-trace", event: "run_context", messageId: "message-synthetic" });
  registry.complete(runId, { runId, final: { text: "已完成" } });
  const replay = registry.subscribe(runId, 2, () => {});
  assert.deepEqual(replay.events.map((event) => event.type), ["tool-status", "diagnostic-trace", "diagnostic-trace", "diagnostic-trace", "result"]);
  assert.equal(replay.events.some((event) => event.data.event === "provider_request_budget_closed"), true);
  assert.equal(replay.status, "completed");
  assert.equal(replay.events.find((event) => event.data.event === "run_terminated").data.toolCallCount, 0);
  assert.deepEqual(replay.events.at(-1).data.result.final.text, "已完成");
  replay.unsubscribe();
});

test("run cancellation aborts the model signal and records cancellation instead of a late result", () => {
  const registry = createRunRegistry();
  const controller = new AbortController();
  const runId = "run-22222222-2222-4222-8222-222222222222";
  assert.equal(registry.create({ runId, controller }), true);
  registry.publish(runId, { type: "started", runId });
  registry.publish(runId, { type: "session-note", noteId: "note-synthetic" });
  const cancelling = registry.cancel(runId);
  assert.equal(cancelling.status, "cancelling");
  assert.deepEqual(cancelling.completedEffects, {
    planDataSaved: false,
    sessionNotesRetained: ["note-synthetic"],
    householdMemberReceipts: [],
    financialFactReceipts: [],
    monthlyCashflowRecords: 0,
    pendingExpenseCaptures: 0
  });
  assert.equal(controller.signal.aborted, true);
  registry.complete(runId, { final: { text: "不可發布" } });
  const run = registry.get(runId);
  assert.equal(run.status, "cancelled");
  assert.equal(run.events.at(-1).type, "cancelled");
  assert.deepEqual(run.events.at(-1).data.completedEffects, cancelling.completedEffects);
  assert.equal(run.events.some((event) => event.type === "result"), false);
});

test("run errors report surviving notes and pending household review without claiming a plan write", () => {
  const registry = createRunRegistry();
  const runId = "run-66666666-6666-4666-8666-666666666666";
  assert.equal(registry.create({ runId, controller: new AbortController() }), true);
  registry.publish(runId, { type: "session-note", noteId: "note-synthetic-error" });
  registry.publish(runId, { type: "household-member-save", status: "needs_review" });
  registry.fail(runId, "synthetic validation failure", { fieldErrors: { monthly_income: "Invalid synthetic amount" } });
  const terminal = registry.get(runId).events.at(-1).data;
  assert.equal(terminal.type, "error");
  assert.deepEqual(terminal.details, { fieldErrors: { monthly_income: "Invalid synthetic amount" } });
  assert.deepEqual(terminal.completedEffects, {
    planDataSaved: false,
    sessionNotesRetained: ["note-synthetic-error"],
    householdMemberReceipts: [],
    financialFactReceipts: [],
    monthlyCashflowRecords: 0,
    pendingExpenseCaptures: 0
  });
});

test("cancellation summary keeps track of household data already saved before cancellation", () => {
  const registry = createRunRegistry();
  const runId = "run-88888888-8888-4888-8888-888888888888";
  const controller = new AbortController();
  assert.equal(registry.create({ runId, controller }), true);
  registry.publish(runId, { type: "household-member-save", status: "saved", receiptId: "receipt-household-synthetic" });

  const cancelled = registry.cancel(runId);
  assert.equal(cancelled.status, "cancelling");
  assert.deepEqual(cancelled.completedEffects, {
    planDataSaved: true,
    sessionNotesRetained: [],
    householdMemberReceipts: ["receipt-household-synthetic"],
    financialFactReceipts: [],
    monthlyCashflowRecords: 0,
    pendingExpenseCaptures: 0
  });
  registry.complete(runId, { final: { text: "忽略" } });
  assert.equal(registry.get(runId).events.at(-1).type, "cancelled");
  assert.deepEqual(registry.get(runId).events.at(-1).data.completedEffects, cancelled.completedEffects);
});

test("cancellation reports direct financial facts already committed to the plan", () => {
  const registry = createRunRegistry();
  const runId = "run-99999999-9999-4999-8999-999999999999";
  assert.equal(registry.create({ runId, controller: new AbortController() }), true);
  registry.publish(runId, {
    type: "financial-fact-save",
    status: "saved",
    receiptIds: ["receipt-financial-synthetic"],
    revisionId: "rev-synthetic"
  });
  const cancelled = registry.cancel(runId);
  assert.equal(cancelled.completedEffects.planDataSaved, true);
  assert.deepEqual(cancelled.completedEffects.financialFactReceipts, ["receipt-financial-synthetic"]);
});

test("cancellation reports monthly budget rows already saved to the plan", () => {
  const registry = createRunRegistry();
  const runId = "run-12121212-1212-4121-8121-121212121212";
  assert.equal(registry.create({ runId, controller: new AbortController() }), true);
  registry.publish(runId, { type: "monthly-cashflow-save", status: "saved", recordCount: 6, revisionId: "rev-synthetic-budget" });
  const cancelled = registry.cancel(runId);
  assert.equal(cancelled.completedEffects.planDataSaved, true);
  assert.equal(cancelled.completedEffects.monthlyCashflowRecords, 6);
});

test("cancellation reports pending captures without calling them formal budget records", () => {
  const registry = createRunRegistry();
  const runId = "run-13131313-1313-4131-8131-131313131313";
  assert.equal(registry.create({ runId, controller: new AbortController() }), true);
  registry.publish(runId, { type: "pending-expense-capture-save", status: "saved", captureCount: 3 });
  const outcome = registry.getCancellationOutcome(runId);
  assert.equal(outcome.completedEffects.planDataSaved, true);
  assert.equal(outcome.completedEffects.pendingExpenseCaptures, 3);
  assert.equal(outcome.completedEffects.monthlyCashflowRecords, 0);
  assert.match(outcome.message, /待整理清單/u);
});

test("a cancel request cannot replace a run after terminal persistence has started", () => {
  const registry = createRunRegistry();
  const controller = new AbortController();
  const runId = "run-14141414-1414-4141-8141-141414141414";
  assert.equal(registry.create({ runId, controller }), true);
  assert.equal(registry.beginFinalization(runId, { origin: "assistant_persisting", terminalStatus: "completed" }).status, "claimed");
  assert.deepEqual(registry.cancel(runId), { status: "finalizing", runStatus: "finalizing" });
  assert.equal(controller.signal.aborted, false);
  registry.complete(runId, { final: { text: "合成持久回覆" }, assistantMessageId: "message-synthetic" }, {
    terminalStatus: "completed", terminalOrigin: "assistant_persisted"
  });
  const terminal = registry.get(runId);
  assert.equal(terminal.status, "completed");
  assert.equal(terminal.terminalOrigin, "assistant_persisted");
  assert.equal(terminal.events.filter((event) => ["result", "error", "cancelled"].includes(event.type)).length, 1);
  assert.equal(terminal.events.at(-1).data.result.final.text, "合成持久回覆");
});

test("provider incomplete is a distinct terminal status and emits one final event", () => {
  const registry = createRunRegistry();
  const runId = "run-15151515-1515-4151-8151-151515151515";
  assert.equal(registry.create({ runId, controller: new AbortController() }), true);
  registry.beginFinalization(runId, { origin: "provider_incomplete", terminalStatus: "incomplete" });
  registry.complete(runId, { providerIncomplete: true, final: { text: "合成未完整回覆" } }, {
    terminalStatus: "incomplete", terminalOrigin: "assistant_persisted_incomplete"
  });
  const terminal = registry.get(runId);
  assert.equal(terminal.status, "incomplete");
  assert.equal(terminal.events.at(-1).type, "result");
  assert.equal(terminal.events.at(-1).data.terminalStatus, "incomplete");
});

test("provider request budgets are run-scoped, close at terminal, and expose only accounting metadata", () => {
  const registry = createRunRegistry({ maxActiveRuns: 2, providerRequestBudgetLimits: {
    maxRequests: 1, maxRequestBytes: 1024, maxCumulativeRequestBytes: 1024
  } });
  const runA = "run-budget-a-11111111-1111-4111-8111-111111111111";
  const runB = "run-budget-b-22222222-2222-4222-8222-222222222222";
  assert.equal(registry.create({ runId: runA, controller: new AbortController() }), true);
  assert.equal(registry.create({ runId: runB, controller: new AbortController() }), true);
  const ledgerA = registry.getProviderRequestBudget(runA);
  const ledgerB = registry.getProviderRequestBudget(runB);
  const attemptA = ledgerA.beginAdapterAttempt({ phase: "understand_intent" });
  const attemptB = ledgerB.beginAdapterAttempt({ phase: "understand_intent" });
  const reservationA = ledgerA.reserve({ adapterAttemptId: attemptA.adapterAttemptId, requestBytes: 128 });
  const reservationB = ledgerB.reserve({ adapterAttemptId: attemptB.adapterAttemptId, requestBytes: 256 });
  assert.equal(reservationA.status, "reserved");
  assert.equal(reservationB.status, "reserved", "an independent run receives its own request slot");
  ledgerA.markFetchInvoked(reservationA.reservationId);
  ledgerA.markResponseObserved(reservationA.reservationId, { httpStatus: 200, requestId: "req_safe001" });
  ledgerA.reconcileUsage(reservationA.reservationId, { input_tokens: 8, output_tokens: 2, total_tokens: 10 });
  registry.complete(runA, { final: { text: "合成完成" } });
  assert.equal(ledgerA.snapshot().state, "closed");
  assert.equal(ledgerB.snapshot().state, "open");
  assert.equal(ledgerB.snapshot().reservedRequestSlots, 1);
  const trace = registry.get(runA).events.map((event) => event.data).filter((event) => event.event?.startsWith("provider_"));
  assert.ok(trace.some((event) => event.event === "provider_usage_reconciled"));
  assert.equal(JSON.stringify(trace).includes("system prompt"), false);
  assert.equal(JSON.stringify(trace).includes("secret"), false);
});

test("confirmed write runs cannot be cancelled after the user authorizes the transaction", () => {
  const registry = createRunRegistry();
  const runId = "run-77777777-7777-4777-8777-777777777777";
  const controller = new AbortController();
  assert.equal(registry.create({ runId, controller, cancellable: false }), true);
  registry.publish(runId, { type: "started", runId });
  assert.deepEqual(registry.cancel(runId), { status: "not-cancellable", runStatus: "running" });
  assert.equal(controller.signal.aborted, false);
  registry.publish(runId, { type: "receipt", receipt: { receiptId: "receipt-synthetic" } });
  registry.complete(runId, { receipt: { receiptId: "receipt-synthetic" } });
  const terminal = registry.get(runId);
  assert.equal(terminal.status, "completed");
  assert.equal(terminal.events.at(-1).type, "result");
  assert.equal(terminal.cancellable, false);
});

test("run registry bounds active runs and expires completed replay data", () => {
  let now = 0;
  const registry = createRunRegistry({ maxRuns: 2, maxActiveRuns: 1, retentionMs: 100, now: () => now });
  const firstController = new AbortController();
  const firstId = "run-33333333-3333-4333-8333-333333333333";
  assert.equal(registry.create({ runId: firstId, controller: firstController }), true);
  assert.equal(registry.create({ runId: "run-44444444-4444-4444-8444-444444444444", controller: new AbortController() }), false);
  registry.complete(firstId, { final: { text: "完成" } });
  now = 101;
  assert.equal(registry.get(firstId), null);
  assert.equal(registry.create({ runId: "run-55555555-5555-4555-8555-555555555555", controller: new AbortController() }), true);
});
