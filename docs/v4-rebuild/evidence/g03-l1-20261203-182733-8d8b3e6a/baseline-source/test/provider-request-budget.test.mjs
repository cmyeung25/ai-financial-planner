import assert from "node:assert/strict";
import test from "node:test";
import { createProviderRequestBudgetLedger } from "../src/advisor/provider-request-budget.mjs";

const RUN_A = "run-11111111-1111-4111-8111-111111111111";
const RUN_B = "run-22222222-2222-4222-8222-222222222222";

function reserve(ledger, requestBytes = 64, options = {}) {
  const attempt = ledger.beginAdapterAttempt({ phase: options.phase ?? "understand_intent", repairAttempt: options.repairAttempt === true });
  return { attempt, result: ledger.reserve({ adapterAttemptId: attempt.adapterAttemptId,
    phase: options.phase ?? "understand_intent", repairAttempt: options.repairAttempt === true, requestBytes }) };
}

test("provider request slots are atomic and the N+1 adapter attempt is rejected without a reservation", async () => {
  const ledger = createProviderRequestBudgetLedger({ runId: RUN_A, limits: {
    maxRequests: 1, maxRequestBytes: 1024, maxCumulativeRequestBytes: 2048
  } });
  const results = await Promise.all(Array.from({ length: 24 }, () => Promise.resolve().then(() => reserve(ledger))));
  assert.equal(results.filter((item) => item.result.status === "reserved").length, 1);
  assert.equal(results.filter((item) => item.result.status === "rejected").length, 23);
  assert.equal(results.filter((item) => item.result.reason === "request_limit").length, 23);
  const snapshot = ledger.snapshot();
  assert.equal(snapshot.adapterRequestAttempts, 24);
  assert.equal(snapshot.reservedRequestSlots, 1);
  assert.equal(snapshot.providerResponsesObserved, 0);
});

test("request and cumulative serialized-byte budgets reject before dispatch without refunding earlier slots", () => {
  const ledger = createProviderRequestBudgetLedger({ runId: RUN_A, limits: {
    maxRequests: 4, maxRequestBytes: 100, maxCumulativeRequestBytes: 120
  } });
  const first = reserve(ledger, 80);
  assert.equal(first.result.status, "reserved");
  ledger.markFetchInvoked(first.result.reservationId);
  ledger.markResponseObserved(first.result.reservationId, { httpStatus: 200, requestId: "req_safe123" });
  ledger.reconcileUsage(first.result.reservationId, { input_tokens: 13, output_tokens: 5, total_tokens: 18 });

  const singleTooLarge = reserve(ledger, 101);
  assert.equal(singleTooLarge.result.status, "rejected");
  assert.equal(singleTooLarge.result.reason, "request_bytes_limit");
  const aggregateTooLarge = reserve(ledger, 41);
  assert.equal(aggregateTooLarge.result.status, "rejected");
  assert.equal(aggregateTooLarge.result.reason, "cumulative_bytes_limit");
  assert.equal(ledger.snapshot().reservedRequestSlots, 1);
  assert.equal(ledger.snapshot().reservedRequestBytes, 80);
});

test("missing or invalid byte measurement fails closed without reserving or dispatching", () => {
  const ledger = createProviderRequestBudgetLedger({ runId: RUN_A, limits: {
    maxRequests: 2, maxRequestBytes: 1024, maxCumulativeRequestBytes: 2048
  } });
  const missing = reserve(ledger, null);
  assert.equal(missing.result.status, "rejected");
  assert.equal(missing.result.reason, "request_bytes_unavailable");
  const invalid = reserve(ledger, Number.NaN);
  assert.equal(invalid.result.status, "rejected");
  assert.equal(invalid.result.reason, "request_bytes_unavailable");
  assert.equal(ledger.snapshot().reservedRequestSlots, 0);
  assert.equal(ledger.snapshot().dispatchInvocations, 0);
});

test("an attempted request with unknown response or usage consumes its slot and blocks later requests", () => {
  const ledger = createProviderRequestBudgetLedger({ runId: RUN_A, limits: {
    maxRequests: 4, maxRequestBytes: 1024, maxCumulativeRequestBytes: 4096
  } });
  const first = reserve(ledger);
  assert.equal(first.result.status, "reserved");
  ledger.markFetchInvoked(first.result.reservationId);
  ledger.markOutcomeUnknown(first.result.reservationId, "transport_outcome_unknown");
  const next = reserve(ledger);
  assert.equal(next.result.status, "rejected");
  assert.equal(next.result.reason, "usage_or_response_unknown");
  const snapshot = ledger.snapshot();
  assert.equal(snapshot.reservedRequestSlots, 1);
  assert.equal(snapshot.dispatchInvocations, 1);
  assert.equal(snapshot.stopReason, "usage_or_response_unknown");
  assert.equal(snapshot.tokenCap.status, "not_guaranteed");
});

test("a completed response with unavailable usage is usable for this reply but closes the ledger for later requests", () => {
  const ledger = createProviderRequestBudgetLedger({ runId: RUN_A, limits: {
    maxRequests: 4, maxRequestBytes: 1024, maxCumulativeRequestBytes: 4096
  } });
  const first = reserve(ledger);
  ledger.markFetchInvoked(first.result.reservationId);
  ledger.markResponseObserved(first.result.reservationId, { httpStatus: 200, requestId: "req_safe123", providerResponseId: "resp_safe123" });
  const reconciled = ledger.reconcileUsage(first.result.reservationId, null);
  assert.equal(reconciled.status, "unknown");
  assert.equal(ledger.snapshot().providerResponsesObserved, 1);
  assert.equal(ledger.snapshot().usageUnknownResponses, 1);
  assert.equal(reserve(ledger).result.reason, "usage_or_response_unknown");
});

test("stream response metadata can enrich the HTTP observation without double-counting provider responses", () => {
  const ledger = createProviderRequestBudgetLedger({ runId: RUN_A, limits: {
    maxRequests: 2, maxRequestBytes: 1024, maxCumulativeRequestBytes: 2048
  } });
  const first = reserve(ledger);
  ledger.markFetchInvoked(first.result.reservationId);
  ledger.markResponseObserved(first.result.reservationId, { httpStatus: 200, requestId: "req_safe123" });
  ledger.markResponseObserved(first.result.reservationId, { httpStatus: 200, requestId: "req_safe123", providerResponseId: "resp_safe123" });
  assert.equal(ledger.snapshot().providerResponsesObserved, 1);
  assert.equal(ledger.snapshot().reservations[0].providerResponseId, "resp_safe123");
});

test("each run owns isolated request slots and terminal or abort closure prevents new dispatch", () => {
  const limits = { maxRequests: 1, maxRequestBytes: 1024, maxCumulativeRequestBytes: 1024 };
  const firstRun = createProviderRequestBudgetLedger({ runId: RUN_A, limits });
  const secondRun = createProviderRequestBudgetLedger({ runId: RUN_B, limits });
  const first = reserve(firstRun);
  assert.equal(first.result.status, "reserved");
  assert.equal(reserve(secondRun).result.status, "reserved");
  firstRun.close("terminal_completed");
  assert.equal(reserve(firstRun).result.reason, "run_closed");
  assert.equal(secondRun.snapshot().reservedRequestSlots, 1);
});

test("usage is reconciled from provider response without claiming a token hard cap", () => {
  const ledger = createProviderRequestBudgetLedger({ runId: RUN_A, limits: {
    maxRequests: 2, maxRequestBytes: 1024, maxCumulativeRequestBytes: 2048
  } });
  const first = reserve(ledger);
  ledger.markFetchInvoked(first.result.reservationId);
  ledger.markResponseObserved(first.result.reservationId, { httpStatus: 200, providerResponseId: "resp_safe123" });
  ledger.reconcileUsage(first.result.reservationId, { input_tokens: 120, output_tokens: 30, total_tokens: 150 });
  const snapshot = ledger.snapshot();
  assert.equal(snapshot.knownInputTokens, 120);
  assert.equal(snapshot.knownOutputTokens, 30);
  assert.equal(snapshot.tokenCap.status, "not_guaranteed");
  assert.equal(snapshot.tokenCap.basis, "post_response_usage_only");
});
