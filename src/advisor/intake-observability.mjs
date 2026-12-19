export const INTAKE_TRACE_SCHEMA_VERSION = "northstar-intake-trace@1.0.0";

export function intakeTraceEnabled(env = process.env) {
  return env.NORTHSTAR_INTAKE_TRACE !== "off";
}

const DIAGNOSTIC_CATEGORIES = new Set([
  "context_missing", "semantic_mismatch", "tool_not_selected", "tool_parameter_mismatch",
  "write_rejected", "persistence_mismatch", "duplicate_write", "version_conflict",
  "step_limit_exhausted", "provider_quota", "provider_error", "provider_budget_exceeded",
  "reply_mismatch", "canvas_mismatch"
]);
const SAFE_PROVIDER_BUDGET_REASONS = new Set([
  "run_closed", "run_aborted", "usage_or_response_unknown", "request_limit",
  "request_bytes_limit", "cumulative_bytes_limit", "request_bytes_unavailable",
  "invalid_adapter_attempt"
]);
const SAFE_PROVIDER_INCOMPLETE_REASONS = new Set([
  "max_output_tokens",
  "max_messages",
  "content_filter",
  "steered"
]);
const SAFE_TOOL_CALL_ERROR_REASONS = new Set([
  "invalid_arguments", "invalid_tool_arguments", "schema_validation_failed", "tool_execution_failed",
  "unsupported_tool", "tool_call_id_mismatch", "tool_call_error"
]);

function safeProviderResponseId(value) {
  return typeof value === "string" && /^resp_[A-Za-z0-9_-]{4,120}$/u.test(value) ? value : null;
}

export function diagnoseIntakeRun(evidence = {}) {
  const findings = [];
  const add = (category, supportedBy) => {
    if (!DIAGNOSTIC_CATEGORIES.has(category)) return;
    findings.push({ category, supportedBy: [...new Set(supportedBy.filter(Boolean))] });
  };
  if (evidence.currentMessageIncluded === false) add("context_missing", ["model_context.currentMessage.included=false"]);
  if (evidence.stepLimitReached === true) add("step_limit_exhausted", ["trace.tool_step_limit_exceeded"]);
  if (evidence.providerFailure === "quota") add("provider_quota", ["trace.provider_failure.category=quota"]);
  else if (evidence.providerFailure === true) add("provider_error", ["trace.model_call_failed"]);
  if (evidence.writeRejected === true) add("write_rejected", ["trace.tool_result.status=invalid|conflict|error"]);
  if (evidence.versionConflict === true) add("version_conflict", ["trace.tool_result.status=conflict"]);
  if (evidence.toolSelected === false && evidence.expectedToolSelectionAvailable === true) {
    add("tool_not_selected", ["independent_expected_tool", "trace.no_matching_tool_call"]);
  }
  if (evidence.parametersMismatch === true && evidence.fullSyntheticArgumentsAvailable === true) {
    add("tool_parameter_mismatch", ["independent_expected_arguments", "trace.synthetic_tool_arguments"]);
  }
  if (evidence.acceptedRecordIds && evidence.reloadedRecordIds &&
      evidence.acceptedRecordIds.slice().sort().join("\0") !== evidence.reloadedRecordIds.slice().sort().join("\0")) {
    add("persistence_mismatch", ["tool_receipt.record_ids", "store_reload.record_ids"]);
  }
  if (Number.isInteger(evidence.expectedRecordCount) && Number.isInteger(evidence.actualRecordCount) &&
      evidence.actualRecordCount > evidence.expectedRecordCount) {
    add("duplicate_write", ["independent_expected_record_count", "store_reload.record_count"]);
  }
  if (evidence.replyMatches === false) add("reply_mismatch", ["independent_reply_assertion"]);
  if (evidence.canvasMatches === false) add("canvas_mismatch", ["browser_canvas_reload_assertion"]);
  if (evidence.semanticMismatch === true && evidence.expectedInterpretation && evidence.actualInterpretation) {
    add("semantic_mismatch", ["independent_expected_interpretation", "observed_submitted_arguments"]);
  }
  return findings.length ? findings : [{ category: "UNKNOWN", supportedBy: [] }];
}

const TRACE_RECORD_ID_KEYS = new Set([
  "receiptId", "receiptIds", "factId", "factIds", "recordId", "recordIds", "captureId", "captureIds",
  "financialItemId", "financialItemIds", "observationId", "observationIds",
  "revisionId", "planRevisionId", "supersedesRecordId"
]);

function numericUsage(value, keys) {
  const result = {};
  for (const key of keys) {
    const amount = value?.[key];
    result[key] = Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
  }
  return result;
}

export function normalizeModelUsage(value, providerMode) {
  if (!value || typeof value !== "object") {
    return { status: "unavailable", providerMode: providerMode ?? null };
  }

  const inputTokens = value.input_tokens ?? value.prompt_tokens;
  const outputTokens = value.output_tokens ?? value.completion_tokens;
  const totalTokens = value.total_tokens;
  const normalized = numericUsage({
    inputTokens: typeof inputTokens === "number" ? inputTokens : null,
    outputTokens: typeof outputTokens === "number" ? outputTokens : null,
    totalTokens: typeof totalTokens === "number" ? totalTokens : null
  }, ["inputTokens", "outputTokens", "totalTokens"]);
  if (Object.values(normalized).every((count) => count === null)) {
    return { status: "unavailable", providerMode: providerMode ?? null };
  }
  return { status: "available", providerMode: providerMode ?? null, ...normalized };
}

export function summarizeToolArguments(value) {
  const summary = { keys: [], arrayCounts: {}, stringLengths: {}, scalarValueCount: 0 };
  const visit = (entry, path = "") => {
    if (Array.isArray(entry)) {
      summary.arrayCounts[path || "root"] = entry.length;
      entry.forEach((item, index) => visit(item, path ? `${path}[${index}]` : `[${index}]`));
      return;
    }
    if (!entry || typeof entry !== "object") {
      if (entry !== null && entry !== undefined) summary.scalarValueCount += 1;
      if (typeof entry === "string" && /sourceExcerpt|text|message|label|description/iu.test(path)) {
        summary.stringLengths[path || "root"] = entry.length;
      }
      return;
    }
    for (const [key, child] of Object.entries(entry)) {
      const childPath = path ? `${path}.${key}` : key;
      summary.keys.push(childPath);
      visit(child, childPath);
    }
  };
  visit(value);
  summary.keys.sort();
  return summary;
}

export function summarizeToolResult(envelope) {
  const result = envelope?.result && typeof envelope.result === "object" ? envelope.result : {};
  const recordIds = {};
  const visit = (value) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!value || typeof value !== "object") return;
    for (const [key, child] of Object.entries(value)) {
      if (TRACE_RECORD_ID_KEYS.has(key)) {
        const values = Array.isArray(child) ? child : [child];
        const ids = values.filter((item) => typeof item === "string");
        if (ids.length) recordIds[key] = [...new Set([...(recordIds[key] ?? []), ...ids])];
      } else if (child && typeof child === "object") {
        visit(child);
      }
    }
  };
  visit(result);
  const rows = result.facts ?? result.financialFacts ?? result.entries ?? result.records ?? result.items;
  const factRows = result.facts ?? result.financialFacts;
  return {
    envelopeStatus: envelope?.status ?? null,
    resultType: result.type ?? null,
    resultStatus: result.status ?? null,
    recordIds,
    recordCount: Array.isArray(rows) ? rows.length : null,
    fieldIds: Array.isArray(factRows) ? factRows.map((fact) => fact.fieldId).filter((id) => typeof id === "string") : [],
    categoryIds: Array.isArray(result.entries) ? result.entries.map((entry) => entry.categoryId).filter((id) => typeof id === "string") : [],
    errorKind: result.type === "capability-error" ? result.status ?? "rejected" : null
  };
}

export function safeTraceFailure(error) {
  const provider = error?.chatGPTRunDiagnostic;
  if (provider && typeof provider === "object") {
    return {
      category: provider.code ?? "provider_error",
      httpStatus: Number.isInteger(provider.status) ? provider.status : null,
      providerCode: typeof provider.providerCode === "string" ? provider.providerCode : null,
      requestId: typeof provider.requestId === "string" ? provider.requestId : null,
      ...(typeof provider.incompleteReason === "string" && SAFE_PROVIDER_INCOMPLETE_REASONS.has(provider.incompleteReason)
        ? { incompleteReason: provider.incompleteReason } : {}),
      ...(typeof provider.budgetReason === "string" && SAFE_PROVIDER_BUDGET_REASONS.has(provider.budgetReason)
        ? { budgetReason: provider.budgetReason } : {}),
      ...(safeProviderResponseId(provider.providerResponseId)
        ? { providerResponseId: safeProviderResponseId(provider.providerResponseId) } : {})
    };
  }
  if (typeof error?.status === "string" && ["invalid", "conflict", "not_found", "forbidden"].includes(error.status)) {
    return { category: "capability_rejection", status: error.status };
  }
  if (error?.name === "ToolCallError") {
    const candidateReason = [error.reason, error.code, error.status].find((value) =>
      typeof value === "string" && SAFE_TOOL_CALL_ERROR_REASONS.has(value));
    return { category: "tool_call_error", errorType: "ToolCallError", reason: candidateReason ?? "unavailable" };
  }
  return { category: error?.name === "AbortError" ? "cancelled" : "runtime_error", errorName: error?.name ?? "Error" };
}

export function buildContextTrace({ text, history = [], planMemory = [], currentForm, recentSessionAnalysis, workflowStage, toolResults = [], recoveryInstruction, syntheticTrace = false }) {
  const context = {
    currentMessage: { included: typeof text === "string", characterCount: typeof text === "string" ? text.length : null },
    history: {
      messageCount: history.length,
      source: history.length ? "active_conversation_model_history" : "none",
      roles: history.reduce((counts, item) => {
        const role = typeof item?.role === "string" ? item.role : "unknown";
        counts[role] = (counts[role] ?? 0) + 1;
        return counts;
      }, {})
    },
    planMemoryItemCount: Array.isArray(planMemory) ? planMemory.length : null,
    sources: [
      ...(typeof text === "string" ? ["current_user_message"] : []),
      ...(history.length ? ["recent_conversation_history"] : []),
      ...(Array.isArray(planMemory) && planMemory.length ? ["plan_memory"] : []),
      ...(currentForm ? ["current_form"] : []),
      ...(recentSessionAnalysis ? ["recent_session_analysis"] : []),
      ...(toolResults.length ? ["platform_tool_results"] : []),
      ...(recoveryInstruction ? ["forced_recovery_instruction"] : [])
    ],
    currentFormIncluded: Boolean(currentForm),
    recentSessionAnalysisIncluded: Boolean(recentSessionAnalysis),
    workflowStage: workflowStage ?? null,
    toolResultCount: toolResults.length,
    recoveryInstructionIncluded: Boolean(recoveryInstruction)
  };
  if (syntheticTrace) {
    context.syntheticContent = {
      currentMessage: text ?? null,
      history: structuredClone(history),
      planMemory: structuredClone(planMemory),
      currentForm: currentForm ? structuredClone(currentForm) : null,
      recentSessionAnalysis: recentSessionAnalysis ? structuredClone(recentSessionAnalysis) : null,
      toolResults: structuredClone(toolResults)
    };
  }
  return context;
}
