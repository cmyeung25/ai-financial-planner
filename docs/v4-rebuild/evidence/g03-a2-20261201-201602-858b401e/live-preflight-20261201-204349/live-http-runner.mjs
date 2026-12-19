import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDirectory, "../../../../../");
const manifest = JSON.parse(await readFile(path.join(scriptDirectory, "live-expected-manifest.json"), "utf8"));
const caseId = process.argv[2];
const testCase = manifest.cases.find((item) => item.id === caseId);
if (!testCase) throw new Error("Case ID is not in the frozen expected manifest.");
const caseStartedAt = new Date().toISOString();
const safeTimestamp = caseStartedAt.replaceAll(":", "-");
const caseDirectory = path.join(scriptDirectory, caseId + "-" + safeTimestamp);
await mkdir(caseDirectory, { recursive: false });
const origin = manifest.preflight.origin;

const serverText = await readFile(path.join(repoRoot, "src/server.mjs"), "utf8");
const fingerprintFileList = serverText.match(/const INTAKE_TRACE_SOURCE_FILES = \[([\s\S]*?)\n\];/u);
assert.ok(fingerprintFileList, "could not read current served-fingerprint source list");
const fingerprintPaths = [...fingerprintFileList[1].matchAll(/"([^"]+)"/gu)].map((match) => match[1]);
const currentFingerprint = createHash("sha256");
for (const relativePath of fingerprintPaths) {
  currentFingerprint.update(relativePath).update("\0").update(await readFile(path.join(repoRoot, relativePath)));
}
const localServedFingerprint = currentFingerprint.digest("hex");

const homeResponse = await fetch(origin + "/");
const html = await homeResponse.text();
const sessionToken = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
assert.equal(homeResponse.status, 200);
assert.ok(sessionToken, "local session token missing");

async function request(endpoint, { method = "GET", body, headers = {}, raw = false } = {}) {
  const mergedHeaders = { "X-Northstar-Session": sessionToken, ...headers };
  if (method !== "GET") {
    mergedHeaders["Content-Type"] = "application/json";
    mergedHeaders.Origin = origin;
  }
  const response = await fetch(origin + endpoint, {
    method,
    headers: mergedHeaders,
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: raw ? await response.text() : await response.json() };
}

const [health, consent, connection, before, conversationBefore, activeRun] = await Promise.all([
  request("/api/health"),
  request("/api/consent"),
  request("/api/chatgpt/session"),
  request("/api/state"),
  request("/api/conversation"),
  request("/api/runs/active")
]);

assert.equal(health.response.status, 200);
assert.equal(health.body.status, "ok");
assert.equal(health.body.providerMode, "chatgpt-plan");
assert.equal(health.body.consentGranted, true);
assert.equal(health.body.harnessReliabilityV1, true);
assert.equal(health.body.harnessMinimalContext, true);
assert.equal(health.body.servedFingerprint, localServedFingerprint);
assert.equal(consent.body.granted, true);
assert.equal(consent.body.connection?.connected, true);
assert.equal(consent.body.connection?.usageEnabled, true);
assert.equal(consent.body.connection?.modelId, "gpt-6-luna");
assert.equal(consent.body.connection?.reasoningEffort, "max");
assert.equal(connection.body.modelId, "gpt-6-luna");
assert.equal(connection.body.reasoningEffort, "max");
assert.equal(before.body.schemaVersion, "northstar-local-store-14");
assert.equal(before.body.currentHongKongMonth, "2026-12");
assert.equal(activeRun.body.run, null);

const savedBudgetRecordsBefore = before.body.planning.monthlyCashflowRecords
  .filter((record) => record.status === "saved" && record.recordKind === "budget");
const savedActualRecordsBefore = before.body.planning.monthlyCashflowRecords
  .filter((record) => record.status === "saved" && record.recordKind === "actual");
const pendingCapturesBefore = before.body.planning.pendingMonthlyCashflowCaptures
  .filter((capture) => capture.status === "pending");
assert.equal(savedBudgetRecordsBefore.length, 3, "refusing to run without the three-record synthetic seed");
assert.equal(savedActualRecordsBefore.length, 0);
assert.equal(pendingCapturesBefore.length, 0);
assert.equal(before.body.plan.revisionNumber, 1);

const header = {
  "X-Northstar-Plan": before.body.plan.planId,
  "X-Northstar-Conversation": conversationBefore.body.conversationId
};
const preflight = {
  capturedAt: new Date().toISOString(),
  origin,
  providerMode: health.body.providerMode,
  modelId: connection.body.modelId,
  reasoningEffort: connection.body.reasoningEffort,
  consentRequired: health.body.consentRequired,
  consentGranted: health.body.consentGranted,
  usageEnabled: consent.body.connection?.usageEnabled,
  harnessReliabilityV1: health.body.harnessReliabilityV1,
  harnessMinimalContext: health.body.harnessMinimalContext,
  expensePurposeScopeV2: true,
  explicitBudgetForceMode: "shadow",
  a1ReplySpike: "unset; H2C strict/default response path",
  servedFingerprint: health.body.servedFingerprint,
  locallyComputedServedFingerprint: localServedFingerprint,
  fingerprintMatches: health.body.servedFingerprint === localServedFingerprint,
  storeSchema: before.body.schemaVersion,
  hongKongMonth: before.body.currentHongKongMonth,
  planId: before.body.plan.planId,
  conversationId: conversationBefore.body.conversationId,
  revisionNumberBefore: before.body.plan.revisionNumber,
  countsBefore: {
    savedBudgets: savedBudgetRecordsBefore.length,
    savedActuals: savedActualRecordsBefore.length,
    pendingCaptures: pendingCapturesBefore.length
  },
  maximumRuntimeAttemptsPerCase: 8,
  thisCaseRuntimeAttempts: 1,
  retry: false
};
await writeFile(path.join(caseDirectory, "preflight-sanitized.json"), JSON.stringify(preflight, null, 2) + "\n", {
  encoding: "utf8",
  flag: "wx"
});

const startedAt = new Date().toISOString();
const runStart = await request("/api/runs", {
  method: "POST",
  headers: header,
  body: { action: "intent", text: testCase.userMessage }
});
assert.equal(runStart.response.status, 202, JSON.stringify(runStart.body));
const runId = runStart.body.runId;

const frames = [];
let terminal = null;
let streamFailure = null;
try {
  const streamResponse = await fetch(origin + "/api/runs/" + encodeURIComponent(runId) + "/events", {
    headers: { "X-Northstar-Session": sessionToken, ...header },
    signal: AbortSignal.timeout(95_000)
  });
  assert.equal(streamResponse.status, 200);
  const reader = streamResponse.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  function consumeFrame(frame) {
    const dataLines = [];
    let eventId = null;
    for (const line of frame.replace(/\r\n/gu, "\n").split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      const field = separator < 0 ? line : line.slice(0, separator);
      const value = separator < 0 ? "" : line.slice(separator + 1).replace(/^ /u, "");
      if (field === "id") eventId = Number(value);
      if (field === "data") dataLines.push(value);
    }
    if (eventId === null || dataLines.length === 0) return;
    const data = JSON.parse(dataLines.join("\n"));
    frames.push({ id: eventId, data });
    if (["result", "error", "cancelled"].includes(data.type)) terminal = data;
  }
  while (!terminal) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const packets = buffer.split(/\r?\n\r?\n/u);
    buffer = packets.pop() ?? "";
    for (const packet of packets) {
      consumeFrame(packet);
      if (terminal) break;
    }
  }
  if (!terminal && buffer.trim()) consumeFrame(buffer);
  await reader.cancel().catch(() => undefined);
} catch (error) {
  streamFailure = { errorType: error?.name ?? "Error", reason: error?.name === "TimeoutError" ? "client_observation_timeout" : "event_stream_failed" };
  const cancel = await request("/api/runs/" + encodeURIComponent(runId) + "/cancel", {
    method: "POST",
    headers: header,
    body: {}
  }).catch(() => null);
  streamFailure.cancelHttpStatus = cancel?.response?.status ?? null;
}

const finishedAt = new Date().toISOString();
const [after, conversationAfter] = await Promise.all([request("/api/state"), request("/api/conversation")]);
const savedBudgetsAfter = after.body.planning.monthlyCashflowRecords
  .filter((record) => record.status === "saved" && record.recordKind === "budget");
const savedActualsAfter = after.body.planning.monthlyCashflowRecords
  .filter((record) => record.status === "saved" && record.recordKind === "actual");
const pendingCapturesAfter = after.body.planning.pendingMonthlyCashflowCaptures
  .filter((capture) => capture.status === "pending");
const userIndex = conversationAfter.body.messages
  .map((message) => message.role === "user" && message.content === testCase.userMessage)
  .lastIndexOf(true);
const persistedPair = userIndex >= 0 ? conversationAfter.body.messages.slice(userIndex, userIndex + 2) : [];

const traceEvents = frames.map((frame) => frame.data).filter((item) => item && item.event);
const modelUsage = traceEvents.filter((item) => item.event === "model_usage").map((item) => item.usage ?? null);
const contextMetrics = traceEvents.filter((item) => item.event === "model_context_metrics")
  .map((item) => ({ modelCallNumber: item.modelCallNumber, phase: item.phase, metrics: item.metrics }));
const termination = traceEvents.findLast((item) => item.event === "run_terminated") ?? null;
const proposals = traceEvents.filter((item) => item.event === "model_tool_proposed");
const writeProposalShapes = traceEvents.filter((item) => item.event === "model_write_tool_shape");
const forceShadowEvents = traceEvents.filter((item) => item.event === "explicit_budget_force_shadow");
const forcedContinuations = traceEvents.filter((item) => item.event === "forced_continuation");
const submissions = traceEvents.filter((item) => item.event === "tool_call_submitted");
const results = traceEvents.filter((item) => item.event === "tool_result");
const newRecordIds = after.body.planning.monthlyCashflowRecords
  .filter((record) => !before.body.planning.monthlyCashflowRecords.some((prior) => prior.recordId === record.recordId))
  .map((record) => record.recordId);
const newCaptureIds = after.body.planning.pendingMonthlyCashflowCaptures
  .filter((capture) => !before.body.planning.pendingMonthlyCashflowCaptures.some((prior) => prior.captureId === capture.captureId))
  .map((capture) => capture.captureId);
const oldReceiptIds = new Set(before.body.planning.receipts.map((receipt) => receipt.receiptId));
const newReceipts = after.body.planning.receipts.filter((receipt) => !oldReceiptIds.has(receipt.receiptId));
const findScopeObjects = (value, found = [], seen = new Set()) => {
  if (!value || typeof value !== "object" || seen.has(value)) return found;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) findScopeObjects(item, found, seen);
  } else {
    if (typeof value.scopeId === "string") found.push(value);
    for (const nested of Object.values(value)) findScopeObjects(nested, found, seen);
  }
  return found;
};
const beforeScopeIds = new Set(findScopeObjects(before.body).map((scope) => scope.scopeId));
const newScopes = findScopeObjects(after.body).filter((scope) => !beforeScopeIds.has(scope.scopeId));
const outcome = terminal?.result?.turnOutcome ?? null;
const finalText = terminal?.result?.final?.text ?? terminal?.message ?? null;

const summary = {
  goalId: "G03-A2",
  caseId,
  runId,
  startedAt,
  finishedAt,
  runtimeAttempts: 1,
  terminalType: terminal?.type ?? "missing-terminal",
  streamFailure,
  runtimeModelCallCount: termination?.modelCallCount ?? modelUsage.length,
  providerResponsesWithUsage: modelUsage.length,
  modelUsage,
  usageTotals: {
    inputTokens: modelUsage.reduce((sum, usage) => sum + (Number(usage?.inputTokens) || 0), 0),
    outputTokens: modelUsage.reduce((sum, usage) => sum + (Number(usage?.outputTokens) || 0), 0),
    totalTokens: modelUsage.reduce((sum, usage) => sum + (Number(usage?.totalTokens) || 0), 0),
    status: modelUsage.length ? "reported" : "unavailable"
  },
  latencyMs: termination?.elapsedMs ?? null,
  forcedContinuationCount: termination?.forcedContinuationCount ?? forcedContinuations.length,
  toolCallCount: termination?.toolCallCount ?? submissions.length,
  contexts: contextMetrics,
  explicitBudgetForceShadowEvents: forceShadowEvents,
  forcedContinuations,
  modelToolProposals: proposals,
  writeProposalShapes,
  toolSubmissions: submissions,
  toolResults: results,
  verifiedTurnOutcome: outcome,
  terminal,
  finalText,
  persistedUserAssistantPair: persistedPair,
  beforeStore: {
    schemaVersion: before.body.schemaVersion,
    revisionNumber: before.body.plan.revisionNumber,
    activeRevisionId: before.body.plan.activeRevisionId,
    savedBudgetRecordIds: savedBudgetRecordsBefore.map((record) => record.recordId),
    savedActualRecordIds: savedActualRecordsBefore.map((record) => record.recordId),
    pendingCaptureIds: pendingCapturesBefore.map((capture) => capture.captureId)
  },
  afterStore: {
    schemaVersion: after.body.schemaVersion,
    revisionNumber: after.body.plan.revisionNumber,
    activeRevisionId: after.body.plan.activeRevisionId,
    savedBudgets: savedBudgetsAfter.map(({ recordId, recordKind, flowType, categoryId, customLabel, month, amountMinor, currency, status }) =>
      ({ recordId, recordKind, flowType, categoryId, customLabel, month, amountMinor, currency, status })),
    savedActuals: savedActualsAfter.map(({ recordId, recordKind, flowType, categoryId, customLabel, month, amountMinor, currency, status }) =>
      ({ recordId, recordKind, flowType, categoryId, customLabel, month, amountMinor, currency, status })),
    pendingCaptures: pendingCapturesAfter.map(({ captureId, version, sourceMessageId, label, amountMinor, currency, status }) =>
      ({ captureId, version, sourceMessageId, label, amountMinor, currency, status })),
    newRecordIds,
    newCaptureIds,
    newReceipts: newReceipts.map(({ receiptId, idempotencyKey, payloadHash, command, entityType, entityId, committedAt }) =>
      ({ receiptId, idempotencyKey, payloadHash, command, entityType, entityId, committedAt })),
    newClarificationScopes: newScopes.map((scope) => ({
      scopeId: scope.scopeId,
      status: scope.status,
      sourceMessageId: scope.sourceMessageId,
      captureIds: scope.captureIds,
      questionMessageIds: scope.questionMessageIds,
      version: scope.version
    }))
  },
  noRetry: true,
  storeReload: "same-service authenticated GET /api/state after terminal; separate Browser reload follows"
};
const artifact = {
  goalId: "G03-A2",
  caseId,
  userMessage: testCase.userMessage,
  expected: testCase,
  preflight,
  sseFrames: frames,
  summary
};
await writeFile(path.join(caseDirectory, "live-case-runtime-http.json"), JSON.stringify(artifact, null, 2) + "\n", {
  encoding: "utf8",
  flag: "wx"
});
console.log(JSON.stringify({
  caseId,
  runId,
  caseDirectory,
  terminalType: summary.terminalType,
  runtimeAttempts: summary.runtimeAttempts,
  runtimeModelCallCount: summary.runtimeModelCallCount,
  providerResponsesWithUsage: summary.providerResponsesWithUsage,
  usageTotals: summary.usageTotals,
  forcedContinuationCount: summary.forcedContinuationCount,
  toolCallCount: summary.toolCallCount,
  latencyMs: summary.latencyMs,
  savedBudgets: savedBudgetsAfter.length,
  savedActuals: savedActualsAfter.length,
  pendingCaptures: pendingCapturesAfter.length,
  planRevision: after.body.plan.revisionNumber,
  persistedPair: persistedPair.map((message) => ({ role: message.role, messageId: message.messageId })),
  finalText,
  artifact: path.join(caseDirectory, "live-case-runtime-http.json")
}, null, 2));
if (terminal?.type !== "result") process.exitCode = 2;
