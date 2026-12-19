import { randomUUID } from "node:crypto";

export const PROVIDER_REQUEST_BUDGET_POLICY_VERSION = "northstar-provider-request-budget@1.0.0";

// This is a per-run guard for serialized request size and request count. It is
// deliberately not presented as a tokenizer or a pre-send token ceiling.
export const DEFAULT_PROVIDER_REQUEST_BUDGET_LIMITS = Object.freeze({
  maxRequests: 24,
  maxRequestBytes: 2 * 1024 * 1024,
  maxCumulativeRequestBytes: 8 * 1024 * 1024
});

const SAFE_PHASES = new Set([
  "understand_intent", "explain_form", "update_form_draft", "convert_session_note",
  "select_analysis", "explain_session_note_conversion", "provider_request"
]);
const SAFE_STOP_REASONS = new Set([
  "terminal_completed", "terminal_failed", "terminal_incomplete", "terminal_cancelled",
  "cancel_requested", "usage_or_response_unknown", "budget_configuration_invalid"
]);
const SAFE_REJECTION_REASONS = new Set([
  "run_closed", "run_aborted", "usage_or_response_unknown", "request_limit",
  "request_bytes_limit", "cumulative_bytes_limit", "request_bytes_unavailable",
  "invalid_adapter_attempt"
]);

function positiveSafeInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function validatedLimits(limits = DEFAULT_PROVIDER_REQUEST_BUDGET_LIMITS) {
  const normalized = {
    maxRequests: limits?.maxRequests,
    maxRequestBytes: limits?.maxRequestBytes,
    maxCumulativeRequestBytes: limits?.maxCumulativeRequestBytes
  };
  if (!positiveSafeInteger(normalized.maxRequests) || normalized.maxRequests > 256 ||
      !positiveSafeInteger(normalized.maxRequestBytes) || normalized.maxRequestBytes > 64 * 1024 * 1024 ||
      !positiveSafeInteger(normalized.maxCumulativeRequestBytes) || normalized.maxCumulativeRequestBytes > 256 * 1024 * 1024) {
    throw new TypeError("Provider request budget limits must be positive bounded integers.");
  }
  return Object.freeze(normalized);
}

export function resolveProviderRequestBudgetLimits(environment = process.env) {
  const read = (name, fallback) => {
    const raw = environment?.[name];
    if (raw === undefined || raw === "") return fallback;
    if (!/^\d+$/u.test(raw)) throw new TypeError("Invalid Provider request budget configuration.");
    const value = Number(raw);
    if (!positiveSafeInteger(value)) throw new TypeError("Invalid Provider request budget configuration.");
    return value;
  };
  return validatedLimits({
    maxRequests: read("NORTHSTAR_PROVIDER_BUDGET_MAX_REQUESTS", DEFAULT_PROVIDER_REQUEST_BUDGET_LIMITS.maxRequests),
    maxRequestBytes: read("NORTHSTAR_PROVIDER_BUDGET_MAX_REQUEST_BYTES", DEFAULT_PROVIDER_REQUEST_BUDGET_LIMITS.maxRequestBytes),
    maxCumulativeRequestBytes: read("NORTHSTAR_PROVIDER_BUDGET_MAX_CUMULATIVE_BYTES", DEFAULT_PROVIDER_REQUEST_BUDGET_LIMITS.maxCumulativeRequestBytes)
  });
}

function safeRequestId(value) {
  return typeof value === "string" && /^req_[A-Za-z0-9_-]{4,120}$/u.test(value) ? value : null;
}

function safeResponseId(value) {
  return typeof value === "string" && /^resp_[A-Za-z0-9_-]{4,120}$/u.test(value) ? value : null;
}

function nonNegativeInteger(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function safePhase(value) {
  return SAFE_PHASES.has(value) ? value : "provider_request";
}

function safeStopReason(value) {
  return SAFE_STOP_REASONS.has(value) ? value : "terminal_failed";
}

export function createProviderRequestBudgetLedger({
  runId,
  limits = DEFAULT_PROVIDER_REQUEST_BUDGET_LIMITS,
  onEvent = () => {},
  signal = null
} = {}) {
  if (typeof runId !== "string" || runId.length < 1 || runId.length > 160) {
    throw new TypeError("Provider request budget requires a run identifier.");
  }
  const budgetLimits = validatedLimits(limits);
  const adapterAttempts = [];
  const reservations = [];
  const reservationById = new Map();
  let state = "open";
  let stopReason = null;
  let reservedRequestBytes = 0;
  let dispatchInvocations = 0;
  let providerResponsesObserved = 0;
  let usageKnownResponses = 0;
  let usageUnknownResponses = 0;
  let knownInputTokens = 0;
  let knownOutputTokens = 0;
  let knownTotalTokens = 0;

  const emit = (event) => {
    try { onEvent({ schemaVersion: PROVIDER_REQUEST_BUDGET_POLICY_VERSION, runId, ...event }); }
    catch { /* Evidence listeners must not bypass or alter budget enforcement. */ }
  };

  function reject(reason, attempt = null) {
    const safeReason = SAFE_REJECTION_REASONS.has(reason) ? reason : "invalid_adapter_attempt";
    emit({ event: "provider_request_budget_rejected", reason: safeReason,
      ...(attempt ? { adapterAttemptId: attempt.adapterAttemptId, adapterAttempt: attempt.number,
        phase: attempt.phase, repairAttempt: attempt.repairAttempt } : {}) });
    return { status: "rejected", reason: safeReason };
  }

  if (signal?.aborted) {
    state = "closed";
    stopReason = "cancel_requested";
  } else if (signal?.addEventListener) {
    signal.addEventListener("abort", () => close("cancel_requested"), { once: true });
  }

  function close(reason = "terminal_failed") {
    if (state === "closed") return false;
    state = "closed";
    stopReason = safeStopReason(reason);
    emit({ event: "provider_request_budget_closed", reason: stopReason,
      adapterRequestAttempts: adapterAttempts.length, reservedRequestSlots: reservations.length,
      dispatchInvocations, providerResponsesObserved, usageUnknownResponses });
    return true;
  }

  function beginAdapterAttempt({ phase, repairAttempt = false } = {}) {
    const attempt = {
      adapterAttemptId: "adapter-attempt-" + randomUUID(),
      number: adapterAttempts.length + 1,
      phase: safePhase(phase),
      repairAttempt: repairAttempt === true,
      reservationId: null,
      status: "attempted"
    };
    adapterAttempts.push(attempt);
    emit({ event: "provider_adapter_request_attempt", adapterAttemptId: attempt.adapterAttemptId,
      adapterAttempt: attempt.number, phase: attempt.phase, repairAttempt: attempt.repairAttempt });
    return { adapterAttemptId: attempt.adapterAttemptId, number: attempt.number };
  }

  function reserve({ adapterAttemptId, phase, repairAttempt = false, requestBytes } = {}) {
    const attempt = adapterAttempts.find((item) => item.adapterAttemptId === adapterAttemptId);
    if (!attempt) return reject("invalid_adapter_attempt");
    if (signal?.aborted) return reject("run_aborted", attempt);
    if (stopReason === "usage_or_response_unknown") return reject("usage_or_response_unknown", attempt);
    if (state !== "open") return reject("run_closed", attempt);
    if (!nonNegativeInteger(requestBytes)) return reject("request_bytes_unavailable", attempt);
    if (reservations.length >= budgetLimits.maxRequests) return reject("request_limit", attempt);
    if (requestBytes > budgetLimits.maxRequestBytes) return reject("request_bytes_limit", attempt);
    if (reservedRequestBytes + requestBytes > budgetLimits.maxCumulativeRequestBytes) {
      return reject("cumulative_bytes_limit", attempt);
    }

    // This method is synchronous: the reservation and counters change in one
    // event-loop turn, before the adapter can invoke fetch. A reservation is
    // never refunded, including transport timeout/cancel after dispatch.
    const reservation = {
      reservationId: "provider-reservation-" + randomUUID(),
      adapterAttemptId: attempt.adapterAttemptId,
      adapterAttempt: attempt.number,
      phase: safePhase(phase ?? attempt.phase),
      repairAttempt: repairAttempt === true || attempt.repairAttempt,
      requestBytes,
      fetchInvoked: false,
      responseObserved: false,
      usageStatus: "pending",
      httpStatus: null,
      requestId: null,
      providerResponseId: null,
      inputTokens: null,
      outputTokens: null,
      totalTokens: null
    };
    attempt.reservationId = reservation.reservationId;
    attempt.status = "reserved";
    reservations.push(reservation);
    reservationById.set(reservation.reservationId, reservation);
    reservedRequestBytes += requestBytes;
    emit({ event: "provider_request_budget_reserved", reservationId: reservation.reservationId,
      adapterAttemptId: attempt.adapterAttemptId, adapterAttempt: attempt.number, phase: reservation.phase,
      repairAttempt: reservation.repairAttempt, requestBytes, reservedRequestSlots: reservations.length,
      reservedRequestBytes, maxRequests: budgetLimits.maxRequests,
      maxRequestBytes: budgetLimits.maxRequestBytes,
      maxCumulativeRequestBytes: budgetLimits.maxCumulativeRequestBytes });
    return { status: "reserved", reservationId: reservation.reservationId,
      adapterAttemptId: attempt.adapterAttemptId, requestBytes, slot: reservations.length };
  }

  function getReservation(reservationId) {
    return reservationById.get(reservationId) ?? null;
  }

  function markFetchInvoked(reservationId) {
    const reservation = getReservation(reservationId);
    if (!reservation || reservation.fetchInvoked || state !== "open" || signal?.aborted) return false;
    reservation.fetchInvoked = true;
    dispatchInvocations += 1;
    const attempt = adapterAttempts.find((item) => item.adapterAttemptId === reservation.adapterAttemptId);
    if (attempt) attempt.status = "fetch_invoked";
    emit({ event: "provider_request_fetch_invoked", reservationId, adapterAttemptId: reservation.adapterAttemptId,
      adapterAttempt: reservation.adapterAttempt, phase: reservation.phase, repairAttempt: reservation.repairAttempt,
      dispatchInvocations, requestBytes: reservation.requestBytes });
    return true;
  }

  function markResponseObserved(reservationId, { httpStatus = null, requestId = null, providerResponseId = null } = {}) {
    const reservation = getReservation(reservationId);
    if (!reservation || !reservation.fetchInvoked) return false;
    const firstObservation = !reservation.responseObserved;
    reservation.responseObserved = true;
    if (Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599) reservation.httpStatus = httpStatus;
    reservation.requestId = safeRequestId(requestId) ?? reservation.requestId;
    reservation.providerResponseId = safeResponseId(providerResponseId) ?? reservation.providerResponseId;
    if (firstObservation) providerResponsesObserved += 1;
    const attempt = adapterAttempts.find((item) => item.adapterAttemptId === reservation.adapterAttemptId);
    if (attempt) attempt.status = "provider_response_observed";
    if (firstObservation || providerResponseId || requestId) {
      emit({ event: firstObservation ? "provider_response_observed" : "provider_response_metadata_enriched",
        reservationId, adapterAttemptId: reservation.adapterAttemptId,
        adapterAttempt: reservation.adapterAttempt, phase: reservation.phase, repairAttempt: reservation.repairAttempt,
        httpStatus: reservation.httpStatus, requestId: reservation.requestId,
        providerResponseId: reservation.providerResponseId, providerResponsesObserved });
    }
    return true;
  }

  function markOutcomeUnknown(reservationId, reason = "usage_or_response_unknown") {
    const reservation = getReservation(reservationId);
    if (!reservation) return false;
    if (reservation.usageStatus === "available" || reservation.usageStatus === "unknown") return false;
    reservation.usageStatus = "unknown";
    usageUnknownResponses += 1;
    const attempt = adapterAttempts.find((item) => item.adapterAttemptId === reservation.adapterAttemptId);
    if (attempt) attempt.status = "outcome_unknown";
    if (reason !== "usage_or_response_unknown") emit({ event: "provider_request_outcome_unknown",
      reservationId, adapterAttemptId: reservation.adapterAttemptId, reason: "usage_or_response_unknown" });
    if (state === "open") close("usage_or_response_unknown");
    return true;
  }

  function reconcileUsage(reservationId, usage) {
    const reservation = getReservation(reservationId);
    if (!reservation) return { status: "missing_reservation" };
    if (reservation.usageStatus === "available") return { status: "already_reconciled" };
    const inputTokens = usage?.input_tokens ?? usage?.prompt_tokens;
    const outputTokens = usage?.output_tokens ?? usage?.completion_tokens;
    const totalTokens = usage?.total_tokens;
    if (!nonNegativeInteger(inputTokens) || !nonNegativeInteger(outputTokens) || !nonNegativeInteger(totalTokens)) {
      markOutcomeUnknown(reservationId);
      return { status: "unknown" };
    }
    reservation.inputTokens = inputTokens;
    reservation.outputTokens = outputTokens;
    reservation.totalTokens = totalTokens;
    reservation.usageStatus = "available";
    usageKnownResponses += 1;
    knownInputTokens += inputTokens;
    knownOutputTokens += outputTokens;
    knownTotalTokens += totalTokens;
    const attempt = adapterAttempts.find((item) => item.adapterAttemptId === reservation.adapterAttemptId);
    if (attempt) attempt.status = "usage_reconciled";
    emit({ event: "provider_usage_reconciled", reservationId, adapterAttemptId: reservation.adapterAttemptId,
      adapterAttempt: reservation.adapterAttempt, phase: reservation.phase, repairAttempt: reservation.repairAttempt,
      inputTokens, outputTokens, totalTokens, usageKnownResponses });
    return { status: "available", inputTokens, outputTokens, totalTokens };
  }

  function snapshot() {
    return {
      schemaVersion: PROVIDER_REQUEST_BUDGET_POLICY_VERSION,
      runId,
      state,
      stopReason,
      limits: { ...budgetLimits },
      adapterRequestAttempts: adapterAttempts.length,
      reservedRequestSlots: reservations.length,
      reservedRequestBytes,
      dispatchInvocations,
      providerResponsesObserved,
      usageKnownResponses,
      usageUnknownResponses,
      knownInputTokens,
      knownOutputTokens,
      knownTotalTokens,
      tokenCap: { status: "not_guaranteed", basis: "post_response_usage_only" },
      attempts: adapterAttempts.map((attempt) => ({ ...attempt })),
      reservations: reservations.map(({ reservationId, adapterAttemptId, adapterAttempt, phase, repairAttempt,
        requestBytes, fetchInvoked, responseObserved, usageStatus, httpStatus, requestId, providerResponseId,
        inputTokens, outputTokens, totalTokens }) => ({ reservationId, adapterAttemptId, adapterAttempt, phase,
        repairAttempt, requestBytes, fetchInvoked, responseObserved, usageStatus, httpStatus, requestId,
        providerResponseId, inputTokens, outputTokens, totalTokens }))
    };
  }

  return Object.freeze({ runId, limits: budgetLimits, beginAdapterAttempt, reserve, markFetchInvoked,
    markResponseObserved, markOutcomeUnknown, reconcileUsage, close, snapshot });
}
