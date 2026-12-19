import { INTAKE_TRACE_SCHEMA_VERSION } from "./intake-observability.mjs";
import { createProviderRequestBudgetLedger, DEFAULT_PROVIDER_REQUEST_BUDGET_LIMITS } from "./provider-request-budget.mjs";

const TERMINAL_EVENTS = new Set(["result", "error", "cancelled"]);
const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled", "incomplete"]);

function isActive(run) {
  return run.status === "running" || (run.status === "finalizing" && run.finishedAt === null);
}

function terminalStatusFor(event) {
  const status = event.data?.terminalStatus ?? event.terminalStatus;
  if (event.type === "result") return status === "incomplete" ? "incomplete" : "completed";
  if (event.type === "cancelled") return "cancelled";
  return status === "incomplete" ? "incomplete" : "failed";
}

export function createRunRegistry({ maxRuns = 32, maxActiveRuns = 1, retentionMs = 5 * 60_000, now = Date.now,
  providerRequestBudgetLimits = DEFAULT_PROVIDER_REQUEST_BUDGET_LIMITS } = {}) {
  const runs = new Map();

  function prune() {
    const cutoff = now() - retentionMs;
    for (const [runId, run] of runs) {
      if (!isActive(run) && run.finishedAt < cutoff) runs.delete(runId);
    }
    if (runs.size < maxRuns) return;
    for (const [runId, run] of runs) {
      if (!isActive(run)) runs.delete(runId);
      if (runs.size < maxRuns) break;
    }
  }

  function append(run, data) {
    if (!isActive(run)) return null;
    const event = {
      id: run.nextEventId++,
      type: data.type,
      data: structuredClone(data)
    };
    run.events.push(event);
    if (TERMINAL_EVENTS.has(event.type)) {
      run.status = terminalStatusFor(event);
      run.terminalOrigin = data.terminalOrigin ?? run.finalizationOrigin ?? "runtime";
      run.finishedAt = now();
    }
    for (const listener of run.listeners) {
      try { listener(event); } catch { /* A disconnected subscriber must not stop a run. */ }
    }
    return event;
  }

  function cancellationSummary(run) {
    const memberSaveEvents = run.events.filter((event) => event.type === "household-member-save" &&
      ["saved", "already_saved"].includes(event.data.status) && typeof event.data.receiptId === "string");
    const factSaveEvents = run.events.filter((event) => event.type === "conversation-fact-save" && event.data.status === "saved");
    const financialFactSaveEvents = run.events.filter((event) => event.type === "financial-fact-save" &&
      ["saved", "already_saved"].includes(event.data.status) && Array.isArray(event.data.receiptIds) && event.data.receiptIds.length > 0);
    const monthlyCashflowSaveEvents = run.events.filter((event) => event.type === "monthly-cashflow-save" &&
      ["saved", "already_saved"].includes(event.data.status) && event.data.recordCount > 0);
    const pendingExpenseCaptureEvents = run.events.filter((event) => event.type === "pending-expense-capture-save" &&
      event.data.status === "saved" && event.data.captureCount > 0);
    const savedRecordCount = monthlyCashflowSaveEvents.reduce((total, event) => total + event.data.recordCount, 0);
    const pendingCaptureCount = pendingExpenseCaptureEvents.reduce((total, event) => total + event.data.captureCount, 0);
    return {
      planDataSaved: memberSaveEvents.length > 0 || factSaveEvents.length > 0 || financialFactSaveEvents.length > 0 ||
        savedRecordCount > 0 || pendingCaptureCount > 0,
      sessionNotesRetained: run.events
        .filter((event) => event.type === "session-note")
        .map((event) => event.data.noteId),
      householdMemberReceipts: memberSaveEvents.map((event) => event.data.receiptId),
      financialFactReceipts: financialFactSaveEvents.flatMap((event) => event.data.receiptIds),
      monthlyCashflowRecords: savedRecordCount,
      pendingExpenseCaptures: pendingCaptureCount
    };
  }

  function cancellationMessage(run) {
    const summary = cancellationSummary(run);
    if (summary.monthlyCashflowRecords > 0 || summary.financialFactReceipts.length > 0 ||
        summary.householdMemberReceipts.length > 0) return "本次後續整理已停止；此前已保存的資料仍保留在目前計劃中。";
    if (summary.pendingExpenseCaptures > 0) return "本次整理已停止；已提供的開支仍暫存在待整理清單，尚未分類為預算或實際。";
    return "本次整理已取消；沒有資料寫入計劃。";
  }

  function publishTerminalTrace(run, termination, failure = null, terminalOrigin = null) {
    const traceEvents = run.events.filter((event) => event.type === "diagnostic-trace").map((event) => event.data);
    append(run, {
      type: "diagnostic-trace",
      schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
      event: "run_terminated",
      runId: run.runId,
      termination,
      terminalOrigin: terminalOrigin ?? run.finalizationOrigin ?? "runtime",
      elapsedMs: Math.max(0, now() - run.createdAt),
      modelCallCount: traceEvents.filter((event) => event.event === "model_call_started").length,
      toolCallCount: traceEvents.filter((event) => event.event === "tool_call_submitted").length,
      forcedContinuationCount: traceEvents.filter((event) => event.event === "forced_continuation").length,
      ...(failure ? { failure } : {})
    });
  }

  return {
    create({ runId, controller, cancellable = true, metadata = {} }) {
      prune();
      const activeCount = [...runs.values()].filter(isActive).length;
      if (activeCount >= maxActiveRuns || runs.size >= maxRuns) return false;
      const run = {
        runId,
        controller,
        cancellable,
        metadata: structuredClone(metadata),
        cancelRequested: false,
        finalizationStarted: false,
        finalizationOrigin: null,
        terminalOrigin: null,
        terminalStatus: null,
        createdAt: now(),
        finishedAt: null,
        status: "running",
        events: [],
        nextEventId: 1,
        listeners: new Set()
      };
      runs.set(runId, run);
      run.providerRequestBudget = createProviderRequestBudgetLedger({
        runId,
        limits: providerRequestBudgetLimits,
        signal: controller?.signal,
        onEvent: (budgetEvent) => {
          const { schemaVersion, runId: budgetRunId, ...eventData } = budgetEvent;
          append(run, { type: "diagnostic-trace", schemaVersion, ...eventData, runId: budgetRunId });
        }
      });
      return true;
    },

    getProviderRequestBudget(runId) {
      return runs.get(runId)?.providerRequestBudget ?? null;
    },

    publish(runId, event) {
      const run = runs.get(runId);
      return run ? append(run, event) : null;
    },

    setCancellable(runId, cancellable) {
      const run = runs.get(runId);
      if (!run || run.status !== "running" || run.finalizationStarted) return false;
      run.cancellable = Boolean(cancellable);
      return true;
    },

    beginFinalization(runId, { origin = "server", terminalStatus = "completed" } = {}) {
      const run = runs.get(runId);
      if (!run) return null;
      if (!isActive(run)) return { status: "finished", runStatus: run.status };
      if (run.finalizationStarted) return { status: "finalizing", terminalStatus: run.terminalStatus };
      run.finalizationStarted = true;
      run.cancellable = false;
      run.terminalOrigin = origin;
      if (run.cancelRequested || run.controller.signal.aborted) {
        run.terminalStatus = "cancelled";
        run.finalizationOrigin = "user_cancelled";
        run.providerRequestBudget?.close("terminal_cancelled");
        return { status: "cancelled", completedEffects: cancellationSummary(run) };
      }
      run.terminalStatus = TERMINAL_STATUSES.has(terminalStatus) ? terminalStatus : "completed";
      run.finalizationOrigin = origin;
      run.providerRequestBudget?.close(run.terminalStatus === "incomplete" ? "terminal_incomplete"
        : run.terminalStatus === "failed" ? "terminal_failed" : "terminal_completed");
      run.status = "finalizing";
      return { status: "claimed", terminalStatus: run.terminalStatus };
    },

    complete(runId, result, { terminalStatus = result?.terminalStatus ?? "completed", terminalOrigin = null } = {}) {
      const run = runs.get(runId);
      if (!run) return null;
      if (!run.finalizationStarted) {
        const claim = this.beginFinalization(runId, { origin: terminalOrigin ?? "server", terminalStatus });
        if (claim?.status === "cancelled") return this.finishCancelled(runId, {
          message: cancellationMessage(run), completedEffects: claim.completedEffects,
          persistenceStatus: "unavailable", terminalOrigin: "user_cancelled"
        });
      }
      if (run.status !== "finalizing") return null;
      run.terminalStatus = TERMINAL_STATUSES.has(terminalStatus) ? terminalStatus : "completed";
      const origin = terminalOrigin ?? run.finalizationOrigin ?? "server_persisted_result";
      publishTerminalTrace(run, run.terminalStatus, null, origin);
      return append(run, { type: "result", result, terminalStatus: run.terminalStatus, terminalOrigin: origin });
    },

    fail(runId, message, details = null, diagnostic = null, { terminalStatus = "failed", terminalOrigin = null,
      assistantMessageId = null, persistenceStatus = "unavailable" } = {}) {
      const run = runs.get(runId);
      if (!run) return null;
      if (!run.finalizationStarted) {
        const claim = this.beginFinalization(runId, { origin: terminalOrigin ?? "runtime_failure", terminalStatus });
        if (claim?.status === "cancelled") return this.finishCancelled(runId, {
          message: cancellationMessage(run), completedEffects: claim.completedEffects,
          persistenceStatus: "unavailable", terminalOrigin: "user_cancelled"
        });
      }
      if (run.status !== "finalizing") return null;
      run.terminalStatus = terminalStatus === "incomplete" ? "incomplete" : "failed";
      const origin = terminalOrigin ?? run.finalizationOrigin ?? "runtime_failure";
      publishTerminalTrace(run, run.terminalStatus, diagnostic, origin);
      return append(run, { type: "error", message, ...(details ? { details } : {}),
        terminalStatus: run.terminalStatus, terminalOrigin: origin, assistantMessageId,
        persistenceStatus, completedEffects: cancellationSummary(run) });
    },

    finishCancelled(runId, { message = null, completedEffects = null, assistantMessageId = null,
      persistenceStatus = "unavailable", terminalOrigin = "user_cancelled" } = {}) {
      const run = runs.get(runId);
      if (!run || !isActive(run)) return null;
      if (run.finalizationStarted && run.terminalStatus !== "cancelled") return null;
      run.finalizationStarted = true;
      run.cancellable = false;
      run.providerRequestBudget?.close("terminal_cancelled");
      run.terminalStatus = "cancelled";
      run.terminalOrigin = terminalOrigin;
      run.finalizationOrigin = terminalOrigin;
      publishTerminalTrace(run, "cancelled", { category: "user_cancelled" }, terminalOrigin);
      return append(run, { type: "cancelled", message: message ?? cancellationMessage(run),
        assistantMessageId, persistenceStatus, completedEffects: completedEffects ?? cancellationSummary(run),
        terminalStatus: "cancelled", terminalOrigin });
    },

    cancel(runId) {
      const run = runs.get(runId);
      if (!run) return { status: "missing" };
      if (!isActive(run)) return { status: "finished", runStatus: run.status };
      if (run.finalizationStarted || run.status === "finalizing") return { status: "finalizing", runStatus: run.status };
      if (run.status !== "running") return { status: "finished", runStatus: run.status };
      if (!run.cancellable) return { status: "not-cancellable", runStatus: run.status };
      run.cancelRequested = true;
      run.providerRequestBudget?.close("cancel_requested");
      if (!run.controller.signal.aborted) run.controller.abort(new Error("本次規劃已取消。"));
      return { status: "cancelling", completedEffects: cancellationSummary(run) };
    },

    get(runId) {
      prune();
      const run = runs.get(runId);
      if (!run) return null;
      return {
        runId: run.runId,
        status: run.status,
        createdAt: run.createdAt,
        finishedAt: run.finishedAt,
        terminalOrigin: run.terminalOrigin,
        terminalStatus: run.terminalStatus,
        cancelRequested: run.cancelRequested,
        finalizationStarted: run.finalizationStarted,
        elapsedMs: run.finishedAt === null ? Math.max(0, now() - run.createdAt) : Math.max(0, run.finishedAt - run.createdAt),
        cancellable: run.cancellable,
        metadata: structuredClone(run.metadata),
        providerRequestBudget: run.providerRequestBudget?.snapshot() ?? null,
        lastEventId: run.nextEventId - 1,
        events: run.events.slice()
      };
    },

    getCancellationOutcome(runId) {
      const run = runs.get(runId);
      if (!run) return null;
      return { message: cancellationMessage(run), completedEffects: cancellationSummary(run) };
    },

    getActive() {
      prune();
      const run = [...runs.values()].find(isActive);
      if (!run) return null;
      return {
        runId: run.runId,
        status: run.finalizationStarted ? "finalizing" : run.status,
        cancellable: run.cancellable,
        metadata: structuredClone(run.metadata),
        providerRequestBudget: run.providerRequestBudget?.snapshot() ?? null,
        createdAt: run.createdAt,
        lastEventId: run.nextEventId - 1
      };
    },

    hasActiveRuns() {
      return [...runs.values()].some(isActive);
    },

    clear() {
      if ([...runs.values()].some(isActive)) return false;
      runs.clear();
      return true;
    },

    subscribe(runId, afterEventId, listener) {
      prune();
      const run = runs.get(runId);
      if (!run) return null;
      run.listeners.add(listener);
      return {
        status: run.status,
        lastEventId: run.nextEventId - 1,
        events: run.events.filter((event) => event.id > afterEventId),
        unsubscribe() { run.listeners.delete(listener); }
      };
    }
  };
}
