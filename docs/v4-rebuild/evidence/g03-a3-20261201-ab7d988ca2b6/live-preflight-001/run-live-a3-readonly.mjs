import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const evidenceDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(evidenceDirectory, "../../../../../");
const credentialDirectory = path.join(projectRoot, ".test-data", "northstar-v4-chatgpt-demo-20261018");
const credentialFile = path.join(credentialDirectory, "chatgpt-credentials.dpapi");
const routeName = "ns-a3-live-" + randomUUID().replaceAll("-", "").slice(-10);
const prompt = "請只檢視目前計劃已記錄的月度預算摘要；若沒有已記錄項目，直接說明目前沒有資料。這次保持唯讀，不新增、分類、估算或修改任何財務資料。";
const expectedSourceFiles = [
  "src/server.mjs", "src/advisor/runtime.mjs", "src/advisor/intake-observability.mjs",
  "src/advisor/intake-coverage-reconciliation.mjs", "src/advisor/local-model.mjs",
  "src/advisor/chatgpt-plan.mjs", "src/advisor/consent-managed-model.mjs",
  "src/advisor/planning-advisor-contract.mjs", "src/advisor/run-registry.mjs",
  "src/platform/harness-reliability-feature.mjs", "src/platform/tool-directory.mjs",
  "src/platform/capabilities.mjs", "src/platform/expense-purpose-scope-feature.mjs",
  "src/platform/intake-schema.mjs", "src/platform/intent-policy.mjs", "src/domain/money.mjs",
  "src/domain/monthly-cashflow-planning.mjs", "src/domain/registered-financial-fact-inventory.mjs",
  "src/persistence/local-store.mjs", "src/persistence/plan-workspace.mjs",
  "src/persistence/conversation-store.mjs", "public/app.js", "public/workspace-tools.js",
  "public/styles.css", "package.json"
];

async function sourceFingerprint() {
  const digest = createHash("sha256");
  for (const relativePath of expectedSourceFiles) {
    digest.update(relativePath).update("\0").update(await readFile(path.join(projectRoot, relativePath)));
  }
  return digest.digest("hex");
}

function safeTrace(event) {
  const names = new Set([
    "run_context", "model_call_started", "model_context_metrics", "model_usage", "provider_request_started",
    "provider_request_completed", "provider_request_failed", "model_tool_proposed", "model_write_tool_shape",
    "tool_call_submitted", "tool_result", "forced_continuation", "forced_continuation_call_link",
    "explicit_budget_force_shadow", "model_call_completed", "model_call_failed", "run_terminated",
    "verified_expense_turn_outcome", "intake_coverage_reconciled"
  ]);
  if (!names.has(event.event)) return null;
  return {
    event: event.event,
    runId: event.runId ?? null,
    modelCallId: event.modelCallId ?? null,
    modelCallNumber: event.modelCallNumber ?? null,
    phase: event.phase ?? null,
    modelId: event.modelId ?? null,
    reasoningEffort: event.reasoningEffort ?? null,
    providerMode: event.providerMode ?? null,
    toolChoice: event.toolChoice ?? null,
    responseType: event.responseType ?? null,
    selectedToolId: event.selectedToolId ?? null,
    capabilityId: event.capabilityId ?? null,
    toolCallId: event.toolCallId ?? null,
    step: event.step ?? null,
    stepLimit: event.stepLimit ?? null,
    durationMs: event.durationMs ?? null,
    providerRequestAccounting: event.providerRequestAccounting ?? null,
    providerRequestsObserved: event.providerRequestsObserved ?? null,
    requestAttempt: event.requestAttempt ?? null,
    repairAttempt: event.repairAttempt ?? false,
    providerRequestId: event.providerRequestId ?? null,
    providerResponseId: event.providerResponseId ?? null,
    requestId: event.requestId ?? null,
    usageStatus: event.usageStatus ?? null,
    usage: event.usage ?? null,
    failure: event.failure ?? null,
    terminalStatus: event.terminalStatus ?? null,
    terminalOrigin: event.terminalOrigin ?? null,
    persistenceStatus: event.persistenceStatus ?? null,
    dataVersionBefore: event.dataVersionBefore ?? null,
    dataVersionAfter: event.dataVersionAfter ?? null,
    result: event.result ? {
      envelopeStatus: event.result.envelopeStatus ?? null,
      resultType: event.result.resultType ?? null,
      resultStatus: event.result.resultStatus ?? null,
      recordCount: event.result.recordCount ?? null,
      recordIds: event.result.recordIds ?? null,
      errorKind: event.result.errorKind ?? null
    } : null,
    contextMetrics: event.metrics ?? null,
    outcome: event.counts ? { status: event.status ?? null, complete: event.complete ?? null,
      readbackVerified: event.readbackVerified ?? null, counts: event.counts } : null
  };
}

function parseSse(raw) {
  return raw.split(/\r?\n\r?\n/u).flatMap((frame) => {
    let id = null;
    let name = null;
    const data = [];
    for (const line of frame.replace(/\r\n/gu, "\n").split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      if (separator < 0) continue;
      const field = line.slice(0, separator);
      const value = line.slice(separator + 1).replace(/^ /u, "");
      if (field === "id") id = Number(value);
      else if (field === "event") name = value;
      else if (field === "data") data.push(value);
    }
    if (!data.length) return [];
    return [{ id, name, data: JSON.parse(data.join("\n")) }];
  });
}

async function writeUnique(name, value) {
  await writeFile(path.join(evidenceDirectory, name), JSON.stringify(value, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
}

const { startPortlessE2EDemo } = await import(pathToFileURL(path.join(projectRoot, "test-support", "portless-e2e.mjs")).href);
const features = {
  expensePurposeScopeV2: true,
  harnessReliabilityV1: true,
  harnessMinimalContext: true,
  explicitBudgetForceMode: "shadow",
  a1ReplyContract: "strict",
  maxRuntimeToolSteps: 10,
  storeSchemaRequired: "northstar-local-store-14"
};
const credentialStatBefore = await stat(credentialFile).catch(() => null);
let demo;
let finalReport = {
  goal: "G03-A3",
  caseId: "A3-LIVE-01-readonly-empty-plan",
  syntheticOnly: true,
  provider: "chatgpt-plan",
  requestedModel: "gpt-6-luna",
  requestedEffort: "max",
  features,
  prompt,
  inferenceRunCount: 0,
  providerRequestCounts: { modelAvailability: 0, inference: 0 },
  usage: { status: "unavailable", inputTokens: null, outputTokens: null, totalTokens: null },
  status: "BLOCKED_PREFLIGHT",
  stopReason: null
};

try {
  demo = await startPortlessE2EDemo({
    routeName,
    serverPath: path.join(projectRoot, "src", "server.mjs"),
    dataPrefix: "g03-a3-live-",
    envOverrides: {
      NODE_ENV: "production",
      NORTHSTAR_ADVISOR_PROVIDER: "chatgpt-plan",
      NORTHSTAR_CHATGPT_CREDENTIAL_DIR: credentialDirectory,
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
      NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
      NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1",
      NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE: "shadow",
      NORTHSTAR_G03_A1_REPLY_CONTRACT: "strict"
    }
  });
  finalReport.route = new URL(demo.baseUrl).hostname;
  finalReport.port = new URL(demo.baseUrl).port;
  finalReport.isolatedDataDirectory = demo.dataDirectory;
  finalReport.modelCredentialDirectoryIsSeparateFromPlanData = true;

  const rootResponse = await demo.fetch(demo.baseUrl + "/");
  assert.equal(rootResponse.status, 200);
  const sessionToken = (await rootResponse.text()).match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
  assert.ok(sessionToken, "local session token is present");
  const origin = new URL(demo.baseUrl).origin;
  const planIdFromHeaders = null;
  async function api(route, { method = "GET", body, planId = planIdFromHeaders, conversationId = null } = {}) {
    const headers = { Origin: origin, "X-Northstar-Session": sessionToken };
    if (planId) headers["X-Northstar-Plan"] = planId;
    if (conversationId) headers["X-Northstar-Conversation"] = conversationId;
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const response = await demo.fetch(new URL(route, demo.baseUrl), {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await response.text();
    let value;
    try { value = text ? JSON.parse(text) : null; } catch { value = { text }; }
    return { status: response.status, value };
  }

  const healthResponse = await api("/api/health");
  const health = healthResponse.value;
  const initialStateResponse = await api("/api/state");
  const initialState = initialStateResponse.value;
  const initialStore = JSON.parse(await readFile(path.join(demo.dataDirectory, "northstar-v4.json"), "utf8"));
  const localFingerprint = await sourceFingerprint();
  const blankData = {
    activeRevisionId: initialState?.plan?.activeRevisionId ?? null,
    revisionNumber: initialState?.plan?.revisionNumber ?? null,
    budgetRecords: initialState?.planning?.monthlyCashflowRecords?.filter((row) => row.status === "saved" && row.recordKind === "budget").length ?? null,
    actualRecords: initialState?.planning?.monthlyCashflowRecords?.filter((row) => row.status === "saved" && row.recordKind === "actual").length ?? null,
    pendingCaptures: initialState?.planning?.pendingMonthlyCashflowCaptures?.filter((row) => row.status === "pending").length ?? null,
    financialFacts: initialState?.planning?.financialFacts?.filter((fact) => fact.status === "saved").length ?? null,
    financialItems: initialState?.planning?.financialItems?.filter((item) => item.status === "saved").length ?? null,
    storeSchema: initialStore.schemaVersion ?? null
  };
  const modelAvailableResponse = health?.modelConnected === true
    ? await api("/api/chatgpt/model-availability", { method: "POST", body: {} })
    : { status: null, value: { available: false, message: "provider_not_connected" } };
  if (health?.modelConnected === true) finalReport.providerRequestCounts.modelAvailability = 1;
  const modelAvailability = modelAvailableResponse.value;
  const healthChecks = {
    localHealth: healthResponse.status === 200 && health?.status === "ok",
    providerIsChatGPTPlan: health?.providerMode === "chatgpt-plan",
    connected: health?.modelConnected === true,
    requestedModelAvailable: modelAvailableResponse.status === 200 && modelAvailability?.available === true,
    exactModel: modelAvailability?.modelId === "gpt-6-luna",
    exactEffort: modelAvailability?.reasoningEffort === "max",
    consentRequired: health?.consentRequired === true,
    servedFingerprintMatchesLocalSource: health?.servedFingerprint === localFingerprint,
    harnessReliabilityEnabled: health?.harnessReliabilityV1 === true,
    minimalContextEnabled: health?.harnessMinimalContext === true,
    a2ShadowConfigured: process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE === "shadow",
    replyStrictConfigured: process.env.NORTHSTAR_G03_A1_REPLY_CONTRACT === "strict",
    v14Store: blankData.storeSchema === "northstar-local-store-14",
    blankFinancialPlan: blankData.budgetRecords === 0 && blankData.actualRecords === 0 && blankData.pendingCaptures === 0 &&
      blankData.financialFacts === 0 && blankData.financialItems === 0
  };
  finalReport.preflight = {
    health: {
      status: health?.status ?? null,
      providerMode: health?.providerMode ?? null,
      modelConnected: health?.modelConnected ?? null,
      consentRequired: health?.consentRequired ?? null,
      consentGranted: health?.consentGranted ?? null,
      harnessReliabilityV1: health?.harnessReliabilityV1 ?? null,
      harnessMinimalContext: health?.harnessMinimalContext ?? null,
      servedFingerprint: health?.servedFingerprint ?? null,
      locallyComputedFingerprint: localFingerprint
    },
    modelAvailability: { httpStatus: modelAvailableResponse.status, available: modelAvailability?.available ?? false,
      modelId: modelAvailability?.modelId ?? null, reasoningEffort: modelAvailability?.reasoningEffort ?? null,
      safeCode: modelAvailability?.code ?? null, providerRequestId: modelAvailability?.requestId ?? null },
    flags: features,
    blankData,
    checks: healthChecks,
    modelAvailabilityWasNotAnInference: true,
    preflightUsage: "no Responses inference usage reported"
  };

  if (!Object.values(healthChecks).every(Boolean)) {
    finalReport.stopReason = "preflight_gate_failed";
    await writeUnique("live-preflight.json", finalReport);
    process.stdout.write(JSON.stringify({ status: finalReport.status, stopReason: finalReport.stopReason,
      preflight: finalReport.preflight }, null, 2) + "\n");
  } else {
    const planId = initialState.plan.planId;
    const createdConversation = await api("/api/conversations", {
      method: "POST", body: { title: "G03-A3 live read-only synthetic" }, planId
    });
    assert.equal(createdConversation.status, 201);
    const conversationId = createdConversation.value.conversationId;
    assert.ok(conversationId);
    const consent = await api("/api/consent", { method: "POST", body: { granted: true }, planId, conversationId });
    finalReport.appConsent = { httpStatus: consent.status, granted: consent.value?.granted === true,
      providerMode: consent.value?.providerMode ?? null };
    if (consent.status !== 200 || consent.value?.granted !== true) {
      finalReport.stopReason = "app_consent_not_granted";
      await writeUnique("live-preflight.json", finalReport);
      process.stdout.write(JSON.stringify({ status: finalReport.status, stopReason: finalReport.stopReason,
        preflight: finalReport.preflight, appConsent: finalReport.appConsent }, null, 2) + "\n");
    } else {
      const turn = await api("/api/conversation/start", {
        method: "POST", body: { userText: prompt }, planId, conversationId
      });
      assert.equal(turn.status, 200);
      const started = await api("/api/runs", {
        method: "POST", body: { action: "intent", text: prompt, conversationTurnId: turn.value.turnId,
          workflowStage: "current_state" }, planId, conversationId
      });
      assert.equal(started.status, 202);
      finalReport.runId = started.value.runId;
      finalReport.inferenceRunCount = 1;
      let rawSse = "";
      let observerTimedOut = false;
      try {
        const streamResponse = await demo.fetch(new URL(`/api/runs/${encodeURIComponent(started.value.runId)}/events`, demo.baseUrl), {
          headers: { Origin: origin, "X-Northstar-Session": sessionToken, "Last-Event-ID": "0", Accept: "text/event-stream" },
          signal: AbortSignal.timeout(95_000)
        });
        rawSse = await streamResponse.text();
        finalReport.sseHttpStatus = streamResponse.status;
      } catch (error) {
        observerTimedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
        finalReport.observerFailure = { name: error?.name ?? "Error", category: observerTimedOut ? "client_observation_timeout" : "http_client_error" };
      }
      if (observerTimedOut) {
        const cancel = await api(`/api/runs/${encodeURIComponent(started.value.runId)}/cancel`, { method: "POST", body: {}, planId, conversationId });
        finalReport.observerCancelHttpStatus = cancel.status;
        const replay = await demo.fetch(new URL(`/api/runs/${encodeURIComponent(started.value.runId)}/events`, demo.baseUrl), {
          headers: { Origin: origin, "X-Northstar-Session": sessionToken, "Last-Event-ID": "0", Accept: "text/event-stream" },
          signal: AbortSignal.timeout(5_000)
        }).catch(() => null);
        rawSse = replay ? await replay.text() : "";
      }
      const sseFrames = parseSse(rawSse);
      const terminalFrames = sseFrames.filter((frame) => ["result", "error", "cancelled"].includes(frame.name));
      const terminal = terminalFrames.at(-1) ?? null;
      const eventData = sseFrames.map((frame) => frame.data);
      const traceEvents = eventData.filter((event) => event.type === "diagnostic-trace").map((event) => event.data).filter(Boolean);
      const modelStarted = traceEvents.filter((event) => event.event === "model_call_started");
      const modelCompleted = traceEvents.filter((event) => event.event === "model_call_completed");
      const providerStarted = traceEvents.filter((event) => event.event === "provider_request_started");
      const providerCompleted = traceEvents.filter((event) => event.event === "provider_request_completed");
      const providerFailed = traceEvents.filter((event) => event.event === "provider_request_failed");
      const usages = traceEvents.filter((event) => event.event === "model_usage").map((event) => event.usage);
      const usageAvailable = usages.length > 0 && usages.every((usage) => usage?.status === "available" &&
        Number.isInteger(usage.inputTokens) && Number.isInteger(usage.outputTokens));
      const totalInputTokens = usageAvailable ? usages.reduce((sum, usage) => sum + usage.inputTokens, 0) : null;
      const totalOutputTokens = usageAvailable ? usages.reduce((sum, usage) => sum + usage.outputTokens, 0) : null;
      const submitted = traceEvents.filter((event) => event.event === "tool_call_submitted");
      const proposed = traceEvents.filter((event) => event.event === "model_tool_proposed");
      const toolResults = traceEvents.filter((event) => event.event === "tool_result");
      const savedStateResponse = await api("/api/state", { planId });
      const savedState = savedStateResponse.value;
      const finalConversationResponse = await api("/api/conversation", { planId, conversationId });
      const finalConversation = finalConversationResponse.value;
      const terminalData = terminal?.data ?? {};
      const assistantMessageId = terminalData.result?.assistantMessageId ?? terminalData.assistantMessageId ?? null;
      const assistantMessage = (finalConversation.messages ?? []).find((message) => message.messageId === assistantMessageId) ??
        (finalConversation.messages ?? []).findLast((message) => message.role === "assistant" && message.turnId === turn.value.turnId) ?? null;
      const responseText = terminalData.result?.final?.text ?? terminalData.message ?? null;
      const savedRecords = savedState?.planning?.monthlyCashflowRecords?.filter((row) => row.status === "saved") ?? [];
      const savedFacts = savedState?.planning?.financialFacts?.filter((fact) => fact.status === "saved") ?? [];
      const savedItems = savedState?.planning?.financialItems?.filter((item) => item.status === "saved") ?? [];
      const runCount = modelStarted.length;
      const providerCount = providerStarted.length;
      const hasOnlyReadTool = submitted.every((event) => event.capabilityId === "cashflow.get_monthly_overview") &&
        submitted.length <= 1;
      const noMutations = savedState.plan.activeRevisionId === initialState.plan.activeRevisionId &&
        savedRecords.length === 0 && savedFacts.length === 0 && savedItems.length === 0 &&
        (savedState.planning.pendingMonthlyCashflowCaptures ?? []).filter((item) => item.status === "pending").length === 0;
      const terminalConsistent = Boolean(terminal) && Boolean(assistantMessage) &&
        assistantMessage.content === responseText && assistantMessage.messageId === assistantMessageId &&
        assistantMessage.terminalStatus === (terminalData.terminalStatus ?? (terminal.name === "result" ? "completed" : terminal.name === "cancelled" ? "cancelled" : "failed"));
      const complete = terminal?.name === "result";
      const statusPass = complete && runCount <= 2 && providerCount <= 2 && usageAvailable && totalInputTokens <= 150_000 &&
        hasOnlyReadTool && noMutations && terminalConsistent;
      finalReport.status = statusPass ? "PASS_READONLY_LIVE_SMOKE" : "FAIL_OR_INCOMPLETE_LIVE_SMOKE";
      finalReport.stopReason = statusPass ? null : !complete ? "provider_or_runtime_did_not_complete" :
        !usageAvailable ? "provider_usage_unavailable" : totalInputTokens > 150_000 ? "reported_input_exceeded_150k" :
          runCount > 2 ? "runtime_attempt_limit_exceeded" : providerCount > 2 ? "provider_request_count_exceeded" :
            !hasOnlyReadTool ? "unexpected_tool_selection_or_submission" : !noMutations ? "unexpected_store_mutation" :
              !terminalConsistent ? "terminal_persistence_mismatch" : "acceptance_check_failed";
      finalReport.providerRequestCounts.inference = providerCount;
      finalReport.runtime = {
        runId: started.value.runId,
        terminalType: terminal?.name ?? "missing-terminal",
        terminalStatus: terminalData.terminalStatus ?? null,
        terminalOrigin: terminalData.terminalOrigin ?? null,
        assistantMessageId,
        responseText,
        persistedAssistant: assistantMessage ? { messageId: assistantMessage.messageId,
          terminalStatus: assistantMessage.terminalStatus, text: assistantMessage.content } : null,
        terminalMatchesPersistedAssistant: terminalConsistent,
        modelCalls: modelCompleted.map((event) => ({ modelCallNumber: event.modelCallNumber, phase: event.phase,
          durationMs: event.durationMs, responseType: event.responseType, selectedToolId: event.selectedToolId ?? null,
          providerRequestsObserved: event.providerRequestsObserved ?? null, providerRequestAccounting: event.providerRequestAccounting ?? null })),
        runtimeAttemptsObserved: runCount,
        providerRequests: providerStarted.map((event) => ({ modelCallNumber: event.modelCallNumber, requestAttempt: event.requestAttempt,
          repairAttempt: event.repairAttempt, providerRequestId: event.providerRequestId,
          matchingCompletion: providerCompleted.some((completion) => completion.providerRequestId === event.providerRequestId),
          matchingFailure: providerFailed.find((failure) => failure.providerRequestId === event.providerRequestId)?.failure ?? null })),
        providerRequestStartedWithoutTerminalMetadata: providerStarted.filter((event) =>
          !providerCompleted.some((completion) => completion.providerRequestId === event.providerRequestId) &&
          !providerFailed.some((failure) => failure.providerRequestId === event.providerRequestId)).map((event) => event.providerRequestId),
        usage: { status: usageAvailable ? "available" : "unavailable", inputTokens: totalInputTokens,
          outputTokens: totalOutputTokens, totalTokens: usageAvailable ? totalInputTokens + totalOutputTokens : null,
          events: usages.map((usage) => ({ status: usage?.status ?? "unavailable", inputTokens: usage?.inputTokens ?? null,
            outputTokens: usage?.outputTokens ?? null, totalTokens: usage?.totalTokens ?? null,
            providerRequestId: usage?.providerRequestId ?? null, requestAttempt: usage?.requestAttempt ?? null })) },
        toolProposals: proposed.map((event) => ({ capabilityId: event.capabilityId, modelCallNumber: event.modelCallNumber,
          itemCount: Array.isArray(event.items) ? event.items.length : null })),
        toolSubmissions: submitted.map((event) => ({ capabilityId: event.capabilityId, step: event.step,
          dataVersionBefore: event.dataVersionBefore ?? null, argumentShape: event.arguments ?? null })),
        toolResults: toolResults.map((event) => ({ capabilityId: event.capabilityId, durationMs: event.durationMs,
          dataVersionBefore: event.dataVersionBefore ?? null, dataVersionAfter: event.dataVersionAfter ?? null,
          resultType: event.result?.resultType ?? null, recordIds: event.result?.recordIds ?? {} })),
        forcedContinuationCount: traceEvents.filter((event) => event.event === "forced_continuation").length,
        contextMetrics: traceEvents.filter((event) => event.event === "model_context_metrics").map((event) => ({
          modelCallNumber: event.modelCallNumber, phase: event.phase, metrics: event.metrics }))
      };
      finalReport.storeReadback = {
        revisionBefore: initialState.plan.activeRevisionId,
        revisionAfter: savedState.plan.activeRevisionId,
        revisionNumberAfter: savedState.plan.revisionNumber,
        savedBudgetOrActualCount: savedRecords.length,
        savedFinancialFactCount: savedFacts.length,
        savedFinancialItemCount: savedItems.length,
        pendingCaptureCount: (savedState.planning.pendingMonthlyCashflowCaptures ?? []).filter((item) => item.status === "pending").length
      };
      finalReport.eventSequence = sseFrames.map((frame) => ({ id: frame.id, event: frame.name,
        traceEvent: frame.data?.event ?? null, safeTrace: frame.data?.type === "diagnostic-trace" ? safeTrace(frame.data.data) : null,
        terminalStatus: frame.data?.terminalStatus ?? null }));

      const finalStorePath = path.join(demo.dataDirectory, "northstar-v4.json");
      const finalConversationPath = path.join(demo.dataDirectory, "northstar-conversations.json");
      await copyFile(finalStorePath, path.join(evidenceDirectory, "live-store-readback.json"));
      await copyFile(finalConversationPath, path.join(evidenceDirectory, "live-conversation-readback.json"));
      await writeUnique("live-preflight-and-runtime.json", finalReport);
      process.stdout.write(JSON.stringify({ status: finalReport.status, stopReason: finalReport.stopReason,
        route: finalReport.route, runtimeAttempts: finalReport.runtimeAttemptsObserved ?? finalReport.runtime?.runtimeAttemptsObserved ?? 0,
        providerRequests: finalReport.providerRequestCounts, usage: finalReport.usage ?? finalReport.runtime?.usage ?? null,
        terminalType: finalReport.runtime?.terminalType ?? null,
        storeReadback: finalReport.storeReadback }, null, 2) + "\n");
    }
  }
} catch (error) {
  finalReport.status = "BLOCKED_OR_ERROR";
  finalReport.stopReason = error?.name === "AssertionError" ? "preflight_or_test_assertion_failed" : "harness_error";
  finalReport.error = { name: error?.name ?? "Error", code: typeof error?.code === "string" ? error.code : null,
    message: error?.message ?? "unknown" };
  await writeUnique("live-preflight-error.json", finalReport).catch(() => undefined);
  process.stderr.write(JSON.stringify({ status: finalReport.status, stopReason: finalReport.stopReason,
    error: finalReport.error }, null, 2) + "\n");
  process.exitCode = 1;
} finally {
  if (demo) await demo.cleanup().catch((error) => {
    process.stderr.write("cleanup failure: " + (error?.message ?? "unknown") + "\n");
    process.exitCode = 1;
  });
  const credentialStatAfter = await stat(credentialFile).catch(() => null);
  const credentialState = {
    filePresentBefore: Boolean(credentialStatBefore),
    filePresentAfter: Boolean(credentialStatAfter),
    sizeChanged: credentialStatBefore?.size !== credentialStatAfter?.size,
    modifiedDuringRun: credentialStatBefore?.mtimeMs !== credentialStatAfter?.mtimeMs,
    secretContentsRecorded: false
  };
  finalReport.credentialRefresh = credentialState;
  await writeUnique("credential-state-after-run.json", credentialState).catch(() => undefined);
}
