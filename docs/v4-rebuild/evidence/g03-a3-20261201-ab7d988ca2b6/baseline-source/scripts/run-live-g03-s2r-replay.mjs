import process from "node:process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const BASE_URL = process.env.NORTHSTAR_BASE_URL ?? "http://northstar-v4.localhost:1377";
const PLAN_ID = process.argv.find((arg) => arg.startsWith("--plan-id="))?.slice("--plan-id=".length);
const CONVERSATION_ID = process.argv.find((arg) => arg.startsWith("--conversation-id="))?.slice("--conversation-id=".length);
const REPORT_PATH = path.resolve(process.argv.find((arg) => arg.startsWith("--report="))?.slice("--report=".length)
  ?? "docs/v4-rebuild/evidence/g03-s2r/live-luna-max-replay-01.json");
const SCENARIO_NAME = process.argv.find((arg) => arg.startsWith("--scenario="))?.slice("--scenario=".length) ?? "original";
const PREFLIGHT_ONLY = process.argv.includes("--preflight-only");
const LIVE_AUTHORIZED = process.argv.includes("--authorized-live-model");
const EXPECTED_V2_TOOLS = [
  "cashflow.capture_pending_expenses",
  "cashflow.list_pending_expenses",
  "cashflow.open_expense_purpose_scope",
  "cashflow.prepare_expense_purpose_followup",
  "cashflow.resolve_expense_purpose_scope"
];
const EXPECTED_BASELINE = {
  recordKind: "budget",
  flowType: "expense",
  categoryId: "household",
  customLabel: "合成既有資料：家用",
  month: "2026-11",
  amountMinor: "826000",
  currency: "HKD"
};

if (!PLAN_ID || !CONVERSATION_ID) {
  throw new Error("Pass --plan-id and --conversation-id for the dedicated synthetic plan.");
}
if (!PREFLIGHT_ONLY && !LIVE_AUTHORIZED) {
  throw new Error("Pass --authorized-live-model only after the user authorizes live model use for this synthetic case.");
}

const manifestPath = path.resolve("docs/v4-rebuild/evidence/g03-s2r/expected-manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const originalScenario = manifest.cases.find((item) => item.id === "G03-S2R-01-ORIGINAL-MIXED-EXCLUSION-TOPIC-SWITCH");
const unseenCase = manifest.cases.find((item) => item.id === "G03-S2R-03-UNSEEN-MIXED-OR-ALL-BUDGET");
const scenario = SCENARIO_NAME === "unseen-mixed" && unseenCase
  ? { id: "G03-S2R-03-UNSEEN-MIXED", userMessages: unseenCase.unseenMixedUserMessages, expectedSources: unseenCase.expectedMixed }
  : SCENARIO_NAME === "original" ? originalScenario : null;
if (!scenario || !Array.isArray(scenario.userMessages) || !Array.isArray(scenario.expectedSources)) {
  throw new Error("The requested frozen G03-S2R transcript is unavailable.");
}

let sessionToken = "";
async function api(route, { method = "GET", body, planId = PLAN_ID, conversationId = CONVERSATION_ID } = {}) {
  const headers = { Origin: BASE_URL };
  if (sessionToken) headers["X-Northstar-Session"] = sessionToken;
  if (planId) headers["X-Northstar-Plan"] = planId;
  if (conversationId) headers["X-Northstar-Conversation"] = conversationId;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(new URL(route, BASE_URL), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(600_000)
  });
  const text = await response.text();
  let value;
  try { value = text ? JSON.parse(text) : null; }
  catch { value = text; }
  if (!response.ok) throw new Error(`${method} ${route} returned ${response.status}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  return value;
}

function compactRecords(state) {
  return (state.planning?.monthlyCashflowRecords ?? []).map((record) => ({
    recordId: record.recordId,
    recordKind: record.recordKind,
    flowType: record.flowType,
    categoryId: record.categoryId,
    customLabel: record.customLabel ?? null,
    month: record.month,
    amountMinor: record.amountMinor,
    currency: record.currency,
    status: record.status,
    supersedesRecordId: record.supersedesRecordId ?? null
  }));
}

async function saveEvidence(evidence) {
  await mkdir(path.dirname(REPORT_PATH), { recursive: true });
  await writeFile(REPORT_PATH, JSON.stringify(evidence, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
}

const pageResponse = await fetch(new URL("/", BASE_URL), { signal: AbortSignal.timeout(15_000) });
if (!pageResponse.ok) throw new Error(`North Star root returned ${pageResponse.status}.`);
const page = await pageResponse.text();
sessionToken = page.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1] ?? "";
if (!sessionToken) throw new Error("North Star session token was not present in the local page.");

const [health, consent, chatGPTSession, active, state, conversation, toolkit] = await Promise.all([
  api("/api/health", { planId: undefined, conversationId: undefined }),
  api("/api/consent", { planId: undefined, conversationId: undefined }),
  api("/api/chatgpt/session", { planId: undefined, conversationId: undefined }),
  api("/api/runs/active", { planId: undefined, conversationId: undefined }),
  api("/api/state"),
  api("/api/conversation"),
  api("/api/toolkits", { planId: undefined, conversationId: undefined })
]);
const toolIds = new Set((toolkit.packages ?? []).flatMap((group) => group.capabilities ?? []).map((item) => item.id));
const availableV2Tools = EXPECTED_V2_TOOLS.filter((toolId) => toolIds.has(toolId));
const baselineRecords = (state.planning?.monthlyCashflowRecords ?? []).filter((record) =>
  record.status === "saved" && record.recordKind === EXPECTED_BASELINE.recordKind &&
  record.flowType === EXPECTED_BASELINE.flowType && record.categoryId === EXPECTED_BASELINE.categoryId &&
  record.customLabel === EXPECTED_BASELINE.customLabel && record.month === EXPECTED_BASELINE.month &&
  record.amountMinor === EXPECTED_BASELINE.amountMinor && record.currency === EXPECTED_BASELINE.currency);
const baselineRecord = baselineRecords[0] ?? null;
const baselineReceipt = baselineRecord && (state.planning?.receipts ?? []).find((receipt) =>
  receipt.entityType === "monthly_cashflow_record" && receipt.entityId === baselineRecord.recordId) || null;
const preflight = {
  routeStatus: pageResponse.status,
  providerMode: health.providerMode,
  modelConnected: health.modelConnected,
  consentRequired: health.consentRequired,
  consentGranted: health.consentGranted,
  modelId: consent.connection?.modelId ?? null,
  reasoningEffort: consent.connection?.reasoningEffort ?? null,
  chatGPTSession: {
    supported: chatGPTSession.supported ?? null,
    connected: chatGPTSession.connected ?? null,
    usageEnabled: chatGPTSession.usageEnabled ?? null,
    modelId: chatGPTSession.modelId ?? null,
    reasoningEffort: chatGPTSession.reasoningEffort ?? null
  },
  schemaVersion: state.schemaVersion,
  planId: state.plan?.planId ?? null,
  conversationId: conversation.conversationId ?? CONVERSATION_ID,
  conversationMessageCount: (conversation.messages ?? []).length,
  savedMonthlyCashflowRecordCount: (state.planning?.monthlyCashflowRecords ?? []).filter((record) => record.status === "saved").length,
  savedFinancialFactCount: (state.planning?.financialFacts ?? []).filter((fact) => fact.status === "saved").length,
  financialItemCount: (state.planning?.financialItems ?? []).length,
  balanceObservationCount: (state.planning?.balanceObservations ?? []).length,
  pendingCaptureCount: (state.planning?.pendingMonthlyCashflowCaptures ?? []).filter((capture) => capture.status === "pending").length,
  clarificationScopeCount: (state.planning?.pendingMonthlyCashflowClarificationScopes ?? []).length,
  planRevisionNumber: state.plan?.revisionNumber ?? null,
  activeRun: Boolean(active.run),
  availableV2Tools,
  baselineRecord,
  baselineReceipt,
  manifestIncludedInModelContext: false
};
const preflightPass = preflight.providerMode === "chatgpt-plan" && preflight.modelConnected === true &&
  preflight.chatGPTSession.connected === true && preflight.chatGPTSession.usageEnabled === true &&
  preflight.consentRequired === true && preflight.consentGranted === true &&
  preflight.modelId === "gpt-6-luna" && preflight.reasoningEffort === "max" &&
  preflight.schemaVersion === "northstar-local-store-14" && preflight.planId === PLAN_ID &&
  preflight.conversationMessageCount === 0 && preflight.savedMonthlyCashflowRecordCount === 1 &&
  preflight.savedFinancialFactCount === 0 && preflight.financialItemCount === 0 &&
  preflight.balanceObservationCount === 0 && preflight.pendingCaptureCount === 0 &&
  preflight.clarificationScopeCount === 0 && !preflight.activeRun &&
  preflight.availableV2Tools.length === EXPECTED_V2_TOOLS.length && baselineRecords.length === 1 &&
  Boolean(baselineReceipt);

const evidence = {
  goalId: "G03-S2R",
  caseId: scenario.id,
  capturedAt: new Date().toISOString(),
  baseUrl: BASE_URL,
  planId: PLAN_ID,
  conversationId: CONVERSATION_ID,
  model: { modelId: preflight.modelId, reasoningEffort: preflight.reasoningEffort },
  preflight,
  preflightPass,
  noPromptSent: true,
  turns: [],
  outcome: preflightPass ? "READY" : "BLOCKED_PREFLIGHT"
};
if (PREFLIGHT_ONLY || !preflightPass) {
  await saveEvidence(evidence);
  console.log(JSON.stringify({ outcome: evidence.outcome, noPromptSent: true, preflight }));
  if (!preflightPass && !PREFLIGHT_ONLY) process.exitCode = 2;
  process.exit();
}

evidence.noPromptSent = false;
for (const [turnIndex, prompt] of scenario.userMessages.entries()) {
  const startedAt = new Date().toISOString();
  const startedClock = performance.now();
  const turn = await api("/api/conversation/start", { method: "POST", body: { userText: prompt } });
  const started = await api("/api/runs", {
    method: "POST",
    body: {
      action: "intent",
      text: prompt,
      conversationTurnId: turn.turnId,
      workflowStage: "current_state"
    }
  });
  const eventResponse = await fetch(new URL(`/api/runs/${started.runId}/events`, BASE_URL), {
    headers: { Origin: BASE_URL, "X-Northstar-Session": sessionToken, "Last-Event-Id": "0" },
    signal: AbortSignal.timeout(600_000)
  });
  const eventText = await eventResponse.text();
  if (!eventResponse.ok) throw new Error(`Run event stream returned ${eventResponse.status}: ${eventText}`);
  let terminal = null;
  const traceEvents = [];
  for (const frame of eventText.split(/\r?\n\r?\n/u)) {
    const eventName = frame.match(/^event: ([^\r\n]+)/mu)?.[1];
    const data = frame.match(/^data: (.+)$/mu)?.[1];
    if (!data) continue;
    const parsed = JSON.parse(data);
    if (eventName === "diagnostic-trace") traceEvents.push(parsed);
    if (["result", "error", "cancelled"].includes(eventName)) terminal = { type: eventName, data: parsed };
  }
  if (!terminal) throw new Error(`Run ${started.runId} ended without a terminal event.`);
  const assistantText = terminal.data?.result?.final?.text ?? terminal.data?.message ?? "";
  const transcript = await api("/api/conversation");
  const runContext = traceEvents.find((event) => event.event === "run_context");
  const sourceMessage = transcript.messages?.find((message) => message.messageId === runContext?.messageId) ?? null;
  const postState = await api("/api/state");
  const turnEvidence = {
    turn: turnIndex + 1,
    startedAt,
    elapsedMs: Math.round(performance.now() - startedClock),
    userMessage: prompt,
    userMessageId: sourceMessage?.messageId ?? null,
    sourceTextMatchesStoredMessage: sourceMessage?.content === prompt,
    terminalType: terminal.type,
    runId: started.runId,
    modelContext: runContext ?? null,
    submittedTools: traceEvents.filter((event) => event.event === "tool_call_submitted"),
    toolResults: traceEvents.filter((event) => ["tool_result", "tool_failed"].includes(event.event)),
    usageEvents: traceEvents.filter((event) => event.event === "model_usage"),
    modelCallEvents: traceEvents.filter((event) => ["model_call_started", "model_call_completed", "model_call_failed"].includes(event.event)),
    forcedContinuationEvents: traceEvents.filter((event) => event.event.startsWith("forced_continuation")),
    eventCounts: Object.fromEntries([...new Set(traceEvents.map((event) => event.event))]
      .map((name) => [name, traceEvents.filter((event) => event.event === name).length])),
    assistantReply: assistantText,
    storeReadback: {
      schemaVersion: postState.schemaVersion,
      planRevisionId: postState.plan?.activeRevisionId ?? null,
      planRevisionNumber: postState.plan?.revisionNumber ?? null,
      monthlyCashflowRecords: compactRecords(postState),
      pendingCaptures: postState.planning?.pendingMonthlyCashflowCaptures ?? [],
      clarificationScopes: postState.planning?.pendingMonthlyCashflowClarificationScopes ?? [],
      planningReceipts: postState.planning?.receipts ?? []
    },
    traceEvents
  };
  evidence.turns.push(turnEvidence);
  evidence.capturedAt = new Date().toISOString();
  await saveEvidence(evidence);
}

const finalState = await api("/api/state");
const finalRecords = compactRecords(finalState);
const activeRecords = finalRecords.filter((record) => record.status === "saved");
const originalBaseline = activeRecords.filter((record) => record.recordId === baselineRecord.recordId);
const newRecords = activeRecords.filter((record) => record.recordId !== baselineRecord.recordId);
const expectedRows = scenario.expectedSources.map((source) => ({
  label: source.label,
  recordKind: source.purpose === "actual" ? "actual" : "budget",
  month: source.month,
  amountMinor: String(BigInt(source.amount) * 100n),
  currency: source.currency,
  categoryId: source.categoryExpected ?? null
}));
const expectedChecks = expectedRows.map((expected) => {
  const matching = newRecords.filter((record) => record.customLabel === expected.label &&
    record.recordKind === expected.recordKind && record.month === expected.month &&
    record.amountMinor === expected.amountMinor && record.currency === expected.currency &&
    (expected.categoryId === null || record.categoryId === expected.categoryId));
  return { ...expected, matchCount: matching.length, recordIds: matching.map((record) => record.recordId), pass: matching.length === 1 };
});
const duplicateActiveLabels = [...new Set(newRecords.map((record) => record.customLabel).filter(Boolean))]
  .filter((label) => newRecords.filter((record) => record.customLabel === label).length > 1);
const pendingRows = (finalState.planning?.pendingMonthlyCashflowCaptures ?? []).filter((row) => row.status === "pending");
const unresolvedScopes = (finalState.planning?.pendingMonthlyCashflowClarificationScopes ?? [])
  .filter((scope) => ["open", "needs_currency", "partially_resolved"].includes(scope.status));
const receiptsByRecord = new Map((finalState.planning?.receipts ?? [])
  .filter((receipt) => receipt.entityType === "monthly_cashflow_record")
  .map((receipt) => [receipt.entityId, receipt]));
const receiptChecks = expectedChecks.flatMap((check) => check.recordIds.map((recordId) => ({
  recordId,
  receiptId: receiptsByRecord.get(recordId)?.receiptId ?? null,
  receiptEntityId: receiptsByRecord.get(recordId)?.entityId ?? null,
  pass: receiptsByRecord.get(recordId)?.entityId === recordId
})));
const finalReply = evidence.turns.at(-1)?.assistantReply ?? "";
evidence.finalStoreReadback = {
  planRevisionId: finalState.plan?.activeRevisionId ?? null,
  planRevisionNumber: finalState.plan?.revisionNumber ?? null,
  monthlyCashflowRecords: finalRecords,
  pendingCaptures: finalState.planning?.pendingMonthlyCashflowCaptures ?? [],
  clarificationScopes: finalState.planning?.pendingMonthlyCashflowClarificationScopes ?? [],
  planningReceipts: finalState.planning?.receipts ?? []
};
evidence.evaluation = {
  semanticPerSource: expectedChecks,
  baselinePreserved: originalBaseline.length === 1 && originalBaseline[0].recordKind === EXPECTED_BASELINE.recordKind &&
    originalBaseline[0].month === EXPECTED_BASELINE.month && originalBaseline[0].amountMinor === EXPECTED_BASELINE.amountMinor &&
    originalBaseline[0].currency === EXPECTED_BASELINE.currency,
  noDuplicateActiveLabels: duplicateActiveLabels.length === 0,
  pendingCaptureCount: pendingRows.length,
  unresolvedScopeCount: unresolvedScopes.length,
  exactNewRecordCount: newRecords.length === scenario.expectedSources.length,
  receiptChecks,
  replyText: finalReply,
  responseQualityRequiresHumanReview: true,
  canvasBrowserRefresh: "NOT_RUN"
};
const executionPass = expectedChecks.every((check) => check.pass) && evidence.evaluation.exactNewRecordCount &&
  evidence.evaluation.noDuplicateActiveLabels && evidence.evaluation.pendingCaptureCount === 0 &&
  evidence.evaluation.unresolvedScopeCount === 0 && evidence.evaluation.receiptChecks.every((check) => check.pass);
const persistencePass = evidence.evaluation.baselinePreserved && executionPass;
evidence.outcome = evidence.turns.every((item) => item.terminalType === "result") && persistencePass ? "PASS_PENDING_RESPONSE_REVIEW" : "FAIL";
evidence.runtimeCallCount = evidence.turns.reduce((total, item) => total + item.modelCallEvents.filter((event) => event.event === "model_call_started").length, 0);
evidence.providerCallCount = "unavailable_without_provider_request_receipt";
evidence.forcedContinuationCount = evidence.turns.reduce((total, item) => total + item.forcedContinuationEvents.filter((event) => event.event === "forced_continuation").length, 0);
evidence.totalReportedUsage = evidence.turns.flatMap((item) => item.usageEvents).map((event) => event.usage ?? event);
await saveEvidence(evidence);
console.log(JSON.stringify({ outcome: evidence.outcome, runtimeCallCount: evidence.runtimeCallCount,
  forcedContinuationCount: evidence.forcedContinuationCount, evaluation: evidence.evaluation, report: REPORT_PATH }));
