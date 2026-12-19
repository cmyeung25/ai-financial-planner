import { INTAKE_TRACE_SCHEMA_VERSION } from "./intake-observability.mjs";

const TERMINAL_EVENTS = new Set(["result", "error", "cancelled"]);

export function createRunRegistry({ maxRuns = 32, maxActiveRuns = 1, retentionMs = 5 * 60_000, now = Date.now } = {}) {
  const runs = new Map();

  function prune() {
    const cutoff = now() - retentionMs;
    for (const [runId, run] of runs) {
      if (run.status !== "running" && run.finishedAt < cutoff) runs.delete(runId);
    }
    if (runs.size < maxRuns) return;
    for (const [runId, run] of runs) {
      if (run.status !== "running") runs.delete(runId);
      if (runs.size < maxRuns) break;
    }
  }

  function append(run, data) {
    if (run.status !== "running") return null;
    const event = {
      id: run.nextEventId++,
      type: data.type,
      data: structuredClone(data)
    };
    run.events.push(event);
    if (TERMINAL_EVENTS.has(event.type)) {
      run.status = event.type === "result" ? "completed" : event.type;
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
    return {
      planDataSaved: memberSaveEvents.length > 0 || factSaveEvents.length > 0 || financialFactSaveEvents.length > 0 || monthlyCashflowSaveEvents.length > 0,
      sessionNotesRetained: run.events
        .filter((event) => event.type === "session-note")
        .map((event) => event.data.noteId),
      householdMemberReceipts: memberSaveEvents.map((event) => event.data.receiptId),
      financialFactReceipts: financialFactSaveEvents.flatMap((event) => event.data.receiptIds),
      monthlyCashflowRecords: monthlyCashflowSaveEvents.reduce((total, event) => total + event.data.recordCount, 0)
    };
  }

  function cancellationMessage(run) {
    return cancellationSummary(run).planDataSaved
      ? "本次後續整理已停止；此前已完成的資料仍保存在目前計劃中。"
      : "本次整理已停止；沒有寫入正式計劃。";
  }

  function publishTerminalTrace(run, termination, failure = null) {
    const traceEvents = run.events.filter((event) => event.type === "diagnostic-trace").map((event) => event.data);
    append(run, {
      type: "diagnostic-trace",
      schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
      event: "run_terminated",
      runId: run.runId,
      termination,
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
      const activeCount = [...runs.values()].filter((run) => run.status === "running").length;
      if (activeCount >= maxActiveRuns || runs.size >= maxRuns) return false;
      runs.set(runId, {
        runId,
        controller,
        cancellable,
        metadata: structuredClone(metadata),
        cancelRequested: false,
        createdAt: now(),
        finishedAt: null,
        status: "running",
        events: [],
        nextEventId: 1,
        listeners: new Set()
      });
      return true;
    },

    publish(runId, event) {
      const run = runs.get(runId);
      return run ? append(run, event) : null;
    },

    setCancellable(runId, cancellable) {
      const run = runs.get(runId);
      if (!run || run.status !== "running") return false;
      run.cancellable = Boolean(cancellable);
      return true;
    },

    complete(runId, result) {
      const run = runs.get(runId);
      if (!run) return null;
      if (run.cancelRequested || run.controller.signal.aborted) {
        publishTerminalTrace(run, "cancelled", { category: "user_cancelled" });
        return append(run, {
          type: "cancelled",
          message: cancellationMessage(run),
          completedEffects: cancellationSummary(run)
        });
      }
      publishTerminalTrace(run, "completed");
      return append(run, { type: "result", result });
    },

    fail(runId, message, details = null, diagnostic = null) {
      const run = runs.get(runId);
      if (!run) return null;
      if (run.cancelRequested || run.controller.signal.aborted) {
        publishTerminalTrace(run, "cancelled", { category: "user_cancelled" });
        return append(run, {
          type: "cancelled",
          message: cancellationMessage(run),
          completedEffects: cancellationSummary(run)
        });
      }
      publishTerminalTrace(run, "error", diagnostic);
      return append(run, { type: "error", message, ...(details ? { details } : {}), completedEffects: cancellationSummary(run) });
    },

    cancel(runId) {
      const run = runs.get(runId);
      if (!run) return { status: "missing" };
      if (run.status !== "running") return { status: "finished", runStatus: run.status };
      if (!run.cancellable) return { status: "not-cancellable", runStatus: run.status };
      run.cancelRequested = true;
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
        elapsedMs: run.finishedAt === null ? Math.max(0, now() - run.createdAt) : Math.max(0, run.finishedAt - run.createdAt),
        cancellable: run.cancellable,
        metadata: structuredClone(run.metadata),
        lastEventId: run.nextEventId - 1,
        events: run.events.slice()
      };
    },

    getActive() {
      prune();
      const run = [...runs.values()].find((item) => item.status === "running");
      if (!run) return null;
      return {
        runId: run.runId,
        status: run.status,
        cancellable: run.cancellable,
        metadata: structuredClone(run.metadata),
        createdAt: run.createdAt,
        lastEventId: run.nextEventId - 1
      };
    },

    hasActiveRuns() {
      return [...runs.values()].some((run) => run.status === "running");
    },

    clear() {
      if ([...runs.values()].some((run) => run.status === "running")) return false;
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
