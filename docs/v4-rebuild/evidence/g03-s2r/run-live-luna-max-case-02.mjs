import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const evidenceDirectory = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(evidenceDirectory, "expected-manifest-amendment-2026-11-29.json");
const outputPath = path.join(evidenceDirectory, "live-case-02-luna-max-2026-11-29.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const baseUrl = process.env.NORTHSTAR_BASE_URL ?? "http://northstar-v4-g03-s2r.localhost:1387";
const expectedModelId = "gpt-6-luna";
const expectedReasoningEffort = "max";

let sessionToken = "";
let activePlanId = "";
let activeConversationId = "";

function parseSse(rawText) {
  return rawText.split(/\r?\n\r?\n/u).flatMap((frame) => {
    let event = "message";
    let id = null;
    const data = [];
    for (const line of frame.replace(/\r\n/gu, "\n").split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      const field = separator < 0 ? line : line.slice(0, separator);
      let value = separator < 0 ? "" : line.slice(separator + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "id") id = Number(value);
      else if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    if (id === null || data.length === 0) return [];
    return [{ id, event, data: JSON.parse(data.join("\n")) }];
  });
}

async function api(pathname, { method = "GET", body, planId = activePlanId, conversationId = activeConversationId } = {}) {
  const headers = {
    Origin: baseUrl,
    "X-Northstar-Session": sessionToken,
    ...(planId ? { "X-Northstar-Plan": planId } : {}),
    ...(conversationId ? { "X-Northstar-Conversation": conversationId } : {}),
    ...(body === undefined ? {} : { "Content-Type": "application/json" })
  };
  const response = await fetch(new URL(pathname, baseUrl), {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(240_000)
  });
  const text = await response.text();
  let value;
  try { value = text ? JSON.parse(text) : null; }
  catch { value = text; }
  if (!response.ok) throw new Error(`${method} ${pathname} returned ${response.status}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  return value;
}

function reduceState(state) {
  const planning = state.planning ?? {};
  return {
    schemaVersion: state.schemaVersion,
    plan: {
      planId: state.plan?.planId,
      revisionNumber: state.plan?.revisionNumber,
      activeRevisionId: state.plan?.activeRevisionId
    },
    monthlyCashflowRecords: (planning.monthlyCashflowRecords ?? []).map((item) => ({ ...item })),
    pendingMonthlyCashflowCaptures: (planning.pendingMonthlyCashflowCaptures ?? []).map((item) => ({ ...item })),
    pendingMonthlyCashflowClarificationScopes: (planning.pendingMonthlyCashflowClarificationScopes ?? []).map((item) => ({ ...item }))
  };
}

async function runTurn(text) {
  const turn = await api("/api/conversation/start", {
    method: "POST",
    body: { userText: text }
  });
  const started = await api("/api/runs", {
    method: "POST",
    body: { action: "intent", text, conversationTurnId: turn.turnId, workflowStage: "current_state" }
  });
  const response = await fetch(new URL(`/api/runs/${encodeURIComponent(started.runId)}/events`, baseUrl), {
    headers: { Origin: baseUrl, "X-Northstar-Session": sessionToken, "Last-Event-ID": "0", Accept: "text/event-stream" },
    signal: AbortSignal.timeout(240_000)
  });
  const streamText = await response.text();
  if (!response.ok) throw new Error(`Run event stream returned ${response.status}: ${streamText}`);
  const frames = parseSse(streamText);
  const traceEvents = frames.filter((frame) => frame.event === "diagnostic-trace").map((frame) => frame.data);
  const terminal = frames.filter((frame) => ["result", "error", "cancelled"].includes(frame.event)).at(-1) ?? null;
  if (!terminal) throw new Error(`Run ${started.runId} ended without a terminal event.`);
  const state = reduceState(await api("/api/state"));
  const conversation = await api("/api/conversation");
  return {
    runId: started.runId,
    turnId: turn.turnId,
    userMessageId: turn.messageId,
    terminalType: terminal.event,
    terminal: terminal.data,
    traceEvents,
    stateAfter: state,
    conversationMessages: conversation.messages ?? []
  };
}

const evidence = {
  goalId: "G03-S2R",
  caseId: manifest.caseId,
  replayOrdinal: manifest.fullLiveReplayOrdinal,
  testKind: "Live ChatGPT-plan model; synthetic financial inputs; isolated local plan",
  capturedAt: new Date().toISOString(),
  route: baseUrl,
  manifestPath: path.basename(manifestPath),
  manifestWasIncludedInModelContext: false,
  requestedModel: { modelId: expectedModelId, reasoningEffort: expectedReasoningEffort },
  preflight: null,
  conversationId: null,
  before: null,
  turns: [],
  after: null,
  preservation: null,
  score: null,
  failure: null
};

try {
  const pageResponse = await fetch(new URL("/", baseUrl), { signal: AbortSignal.timeout(15_000) });
  assert.equal(pageResponse.status, 200, "isolated Portless route serves the application");
  const html = await pageResponse.text();
  sessionToken = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1] ?? "";
  assert.ok(sessionToken, "application page provides a current local session token");

  const health = await api("/api/health", { planId: "", conversationId: "" });
  const consent = await api("/api/consent", { planId: "", conversationId: "" });
  const connection = await api("/api/chatgpt/session", { planId: "", conversationId: "" });
  const stateBefore = reduceState(await api("/api/state", { planId: "", conversationId: "" }));
  const conversationBefore = await api("/api/conversation", { planId: "", conversationId: "" });
  activePlanId = stateBefore.plan.planId;
  activeConversationId = conversationBefore.conversationId;
  const toolsBefore = await api("/api/toolkits");

  evidence.preflight = {
    routeStatus: pageResponse.status,
    providerMode: health.providerMode,
    modelConnected: health.modelConnected,
    usageEnabled: connection.usageEnabled,
    consentRequired: consent.required,
    consentGranted: consent.granted,
    modelId: connection.modelId,
    reasoningEffort: connection.reasoningEffort,
    schemaVersion: stateBefore.schemaVersion,
    planId: activePlanId,
    originalConversationId: activeConversationId,
    planRevisionNumber: stateBefore.plan.revisionNumber,
    baselineRecordIds: stateBefore.monthlyCashflowRecords.map((item) => item.recordId),
    priorCaptureIds: stateBefore.pendingMonthlyCashflowCaptures.map((item) => item.captureId),
    priorScopeIds: stateBefore.pendingMonthlyCashflowClarificationScopes.map((item) => item.scopeId),
    v2ToolIdsInToolkit: (toolsBefore.packages ?? []).flatMap((item) => item.capabilities ?? [])
      .filter((item) => item.id?.startsWith("cashflow.") && /pending_expenses|expense_purpose/u.test(item.id))
      .map((item) => item.id),
    preflightPromptSent: false,
    expectedModelAvailabilityCheck: "will call once before dialogue; no prompt is sent by the check"
  };

  assert.equal(health.status, "ok");
  assert.equal(health.providerMode, "chatgpt-plan");
  assert.equal(health.modelConnected, true);
  assert.equal(connection.usageEnabled, true);
  assert.equal(consent.granted, true);
  assert.equal(connection.modelId, expectedModelId);
  assert.equal(connection.reasoningEffort, expectedReasoningEffort);
  assert.equal(stateBefore.schemaVersion, "northstar-local-store-14");
  assert.ok(stateBefore.monthlyCashflowRecords.some((item) => item.recordId === manifest.preservationAssertions.syntheticBaselineRecordId),
    "the synthetic baseline record exists before replay");

  const availability = await api("/api/chatgpt/model-availability", { method: "POST", body: {} });
  evidence.preflight.modelAvailability = availability;
  evidence.preflight.modelAvailabilityPromptSent = false;
  evidence.preflight.providerCatalogChecks = 1;
  assert.equal(availability.available, true, "the connected account exposes the requested Luna model");

  const oldCaptures = stateBefore.pendingMonthlyCashflowCaptures;
  const oldScopes = stateBefore.pendingMonthlyCashflowClarificationScopes;
  const oldRecords = stateBefore.monthlyCashflowRecords;

  const created = await api("/api/conversations", {
    method: "POST",
    body: { title: "G03-S2R Live Replay 02 — Luna Max" }
  });
  activeConversationId = created.conversationId;
  evidence.conversationId = activeConversationId;
  evidence.before = stateBefore;

  for (const text of manifest.userMessages) {
    const run = await runTurn(text);
    evidence.turns.push({ userMessage: text, ...run });
    assert.equal(run.terminalType, "result", `run ${run.runId} returned a final result`);
  }

  const stateAfter = reduceState(await api("/api/state"));
  evidence.after = stateAfter;
  const currentCaptures = stateAfter.pendingMonthlyCashflowCaptures.filter((item) => item.conversationId === activeConversationId);
  const currentScopes = stateAfter.pendingMonthlyCashflowClarificationScopes.filter((item) => item.conversationId === activeConversationId);
  const newRecords = stateAfter.monthlyCashflowRecords.filter((item) => !oldRecords.some((old) => old.recordId === item.recordId));
  const preservedRecords = oldRecords.map((old) => {
    const actual = stateAfter.monthlyCashflowRecords.find((item) => item.recordId === old.recordId);
    return { recordId: old.recordId, unchanged: JSON.stringify(actual) === JSON.stringify(old) };
  });
  const preservedCaptures = oldCaptures.map((old) => {
    const actual = stateAfter.pendingMonthlyCashflowCaptures.find((item) => item.captureId === old.captureId);
    return { captureId: old.captureId, unchanged: JSON.stringify(actual) === JSON.stringify(old) };
  });
  const preservedScopes = oldScopes.map((old) => {
    const actual = stateAfter.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === old.scopeId);
    return { scopeId: old.scopeId, unchanged: JSON.stringify(actual) === JSON.stringify(old) };
  });
  const finalReply = evidence.turns.at(-1)?.terminal?.result?.final?.text ?? "";
  const completedTraces = evidence.turns.flatMap((turn) => turn.traceEvents ?? []);
  const actualRecords = newRecords.map((item) => ({
    recordId: item.recordId,
    recordKind: item.recordKind,
    flowType: item.flowType,
    categoryId: item.categoryId,
    customLabel: item.customLabel,
    month: item.month,
    amountMinor: String(item.amountMinor),
    currency: item.currency,
    revisionId: item.revisionId ?? item.createdRevisionId ?? item.planRevisionId ?? null,
    sourceRef: item.sourceRef
  }));
  const expectedRecords = manifest.expectedSources.map((expected) => ({
    label: expected.label,
    amountMinor: expected.amountMinor,
    currency: expected.currency,
    month: expected.month,
    expectedKind: expected.purpose === "actual" ? "actual" : "budget",
    expectedCategoryId: expected.categoryExpected
  }));
  const recordMatches = expectedRecords.map((expected) => {
    const matching = actualRecords.filter((actual) =>
      actual.recordKind === expected.expectedKind && actual.categoryId === expected.expectedCategoryId &&
      actual.month === expected.month && actual.amountMinor === expected.amountMinor && actual.currency === expected.currency
    );
    return { ...expected, matchCount: matching.length, recordIds: matching.map((item) => item.recordId), pass: matching.length === 1 };
  });
  const perRunMetrics = evidence.turns.map((turn) => {
    const events = turn.traceEvents ?? [];
    const modelStarts = events.filter((event) => event.event === "model_call_started");
    const modelCompleted = events.filter((event) => event.event === "model_call_completed");
    const providerRequests = events.filter((event) => event.event === "effective_prompt_fingerprint");
    const submissions = events.filter((event) => event.event === "tool_call_submitted");
    const usages = events.filter((event) => event.event === "model_usage").map((event) => event.usage);
    return {
      runId: turn.runId,
      runtimeModelCalls: modelStarts.length,
      providerRequests: providerRequests.length,
      modelCallDurationsMs: modelCompleted.map((event) => event.durationMs),
      toolStepCount: submissions.length,
      toolSteps: submissions.map((event) => ({
        step: event.step,
        stepLimit: event.stepLimit,
        capabilityId: event.capabilityId,
        arguments: event.arguments
      })),
      modelUsage: usages.length ? usages : [{ status: "unavailable" }],
      forcedContinuations: events.filter((event) => event.event === "forced_continuation").length
    };
  });

  evidence.preservation = {
    originalConversationId: conversationBefore.conversationId,
    priorRecords: preservedRecords,
    priorCaptures: preservedCaptures,
    priorScopes: preservedScopes,
    newCurrentConversationCaptureCount: currentCaptures.length,
    newCurrentConversationScopeCount: currentScopes.length,
    newRecordCount: newRecords.length
  };
  evidence.score = {
    semanticAndPersistence: {
      exactlyThreeNewCaptures: currentCaptures.length === 3,
      allCurrentCapturesResolved: currentCaptures.every((item) => item.status !== "pending"),
      exactlyOneScopeResolved: currentScopes.length === 1 && currentScopes[0].status !== "open",
      exactlyThreeNewRecords: newRecords.length === 3,
      everyExpectedRecordMatchesExactlyOnce: recordMatches.every((item) => item.pass),
      noOldRecordChanged: preservedRecords.every((item) => item.unchanged),
      noOldCaptureChanged: preservedCaptures.every((item) => item.unchanged),
      noOldScopeChanged: preservedScopes.every((item) => item.unchanged),
      noDuplicateCurrentRecords: newRecords.length === new Set(newRecords.map((item) => [item.recordKind, item.categoryId, item.month, item.amountMinor].join("|"))).size
    },
    responseQuality: {
      finalReply: finalReply,
      answersHousePurchasePreparation: /樓價|地區|首期|交易費用|按揭|時間表/u.test(finalReply),
      doesNotClaimOctoberIncomplete: !/十月.{0,12}(?:未完|未完成|尚未完整)|(?:未完|未完成|尚未完整).{0,12}十月/u.test(finalReply),
      replyMentionsSavedOutcome: /已記錄|已保存|已儲存|保存/u.test(finalReply)
    },
    perRunMetrics,
    actualNewRecords,
    expectedRecords,
    recordMatches,
    currentConversationCaptures: currentCaptures,
    currentConversationScopes: currentScopes,
    toolReceipts: evidence.turns.flatMap((turn) => turn.terminal?.result?.toolResults ?? [])
  };
} catch (error) {
  evidence.failure = { name: error?.name ?? "Error", message: String(error?.message ?? error) };
} finally {
  await writeFile(outputPath, JSON.stringify(evidence, null, 2) + "\n", "utf8");
}

console.log(JSON.stringify({
  outputPath,
  caseId: evidence.caseId,
  requestedModel: evidence.requestedModel,
  preflight: evidence.preflight,
  conversationId: evidence.conversationId,
  turnRunIds: evidence.turns.map((turn) => turn.runId),
  score: evidence.score,
  failure: evidence.failure
}, null, 2));

if (evidence.failure) process.exitCode = 1;
