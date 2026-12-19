import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTestEvidenceDirectory } from "./test-evidence-directory.mjs";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { directory: evidenceDirectory, runId: evidenceRunId } = await createTestEvidenceDirectory({
  projectRoot: rootDirectory, suite: "g03-h1-harness"
});
const adapterPath = path.join(rootDirectory, "test-support", "scripted-expense-purpose-model.mjs");
const QUESTION = "你列出的每項每月支出，分別是預算還是已發生的實際開支？";
const SOURCE = "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。也想知道買樓前應先準備甚麼？";
const rows = [
  { label: "租樓", sourceExcerpt: "租樓 HKD 27,400", amountMinor: "2740000", categoryId: "housing" },
  { label: "家用", sourceExcerpt: "家用 HKD 8,260", amountMinor: "826000", categoryId: "household" },
  { label: "交通", sourceExcerpt: "交通 HKD 3,180", amountMinor: "318000", categoryId: "transport" }
];

function parseSse(rawText) {
  return rawText.split(/\r?\n\r?\n/u).flatMap((frame) => {
    let id = null;
    const data = [];
    for (const line of frame.replace(/\r\n/gu, "\n").split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      const field = separator < 0 ? line : line.slice(0, separator);
      let value = separator < 0 ? "" : line.slice(separator + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "id") id = Number(value);
      else if (field === "data") data.push(value);
    }
    return id === null || !data.length ? [] : [{ id, data: JSON.parse(data.join("\n")) }];
  });
}

async function readSession(demo) {
  const response = await demo.fetch(demo.baseUrl + "/");
  assert.equal(response.status, 200);
  const html = await response.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  assert.ok(token, "isolated server returns a session token");
  return { token, origin: new URL(demo.baseUrl).origin };
}

async function request(demo, { url, token, origin, method = "GET", body, raw = false }) {
  const response = await demo.fetch(url, {
    method,
    headers: { "X-Northstar-Session": token,
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: raw ? await response.text() : await response.json() };
}

async function runIntent(demo, session, text) {
  const started = await request(demo, { url: demo.baseUrl + "/api/runs", ...session, method: "POST", body: { action: "intent", text } });
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  const stream = await request(demo, { url: demo.baseUrl + "/api/runs/" + encodeURIComponent(started.body.runId) + "/events",
    token: session.token, raw: true });
  assert.equal(stream.response.status, 200, stream.body);
  return { runId: started.body.runId, events: parseSse(stream.body) };
}

function eventData(run) {
  return run.events.map((event) => event.data);
}

function diagnostics(run) {
  return eventData(run).filter((event) => event.type === "diagnostic-trace").map((event) => event);
}

function toolIds(run) {
  return diagnostics(run).filter((event) => event.event === "tool_call_submitted").map((event) => event.capabilityId);
}

function traceSummary(run) {
  const traces = diagnostics(run);
  const metrics = new Map(traces.filter((event) => event.event === "model_context_metrics")
    .map((event) => [event.modelCallNumber, event.metrics]));
  return {
    modelCalls: traces.filter((event) => event.event === "model_call_started").map((event) => ({
      modelCallNumber: event.modelCallNumber, phase: event.phase, toolChoice: event.toolChoice,
      availableToolIds: event.availableToolIds, context: metrics.get(event.modelCallNumber) ?? null
    })),
    forcedContinuations: traces.filter((event) => event.event === "forced_continuation")
      .map(({ phase, reason, capabilityId }) => ({ phase, reason, capabilityId })),
    toolSubmissions: traces.filter((event) => event.event === "tool_call_submitted").map((event) => ({
      capabilityId: event.capabilityId, step: event.step, toolCallId: event.toolCallId,
      dataVersionBefore: event.dataVersionBefore, arguments: event.syntheticArguments ?? event.arguments
    })),
    toolResults: traces.filter((event) => event.event === "tool_result").map((event) => ({
      capabilityId: event.capabilityId, status: event.status, dataVersionBefore: event.dataVersionBefore,
      dataVersionAfter: event.dataVersionAfter, result: event.syntheticResult ?? event.result
    })),
    scopeQuestionLinkage: traces.filter((event) => event.event.startsWith("scope_question_"))
      .map(({ event, assistantMessageId, scopeIds, linkedScopeIds, storeReadback, attachmentStatus }) =>
        ({ event, assistantMessageId, scopeIds, linkedScopeIds, storeReadback, attachmentStatus }))
  };
}

async function startCase({ routeName, prefix, scenario, reliability = true, minimalContext = true }) {
  return startPortlessE2EDemo({
    routeName,
    serverPath: path.join(rootDirectory, "src", "server.mjs"),
    dataPrefix: prefix,
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
      NORTHSTAR_TEST_ADVISOR_SCENARIO: scenario,
      NORTHSTAR_TEST_ADVISOR_TRACE_FILENAME: "g03-h1-scripted-model-observations.jsonl",
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
      NORTHSTAR_HARNESS_RELIABILITY_V1: reliability ? "1" : "0",
      NORTHSTAR_HARNESS_MINIMAL_CONTEXT: minimalContext ? "1" : "0"
    }
  });
}

async function runAbCase({ minimalContext, routeName, prefix }) {
  const demo = await startCase({ routeName, prefix, scenario: "h1-multi-intent", reliability: true, minimalContext });
  try {
    const session = await readSession(demo);
    const health = (await request(demo, { url: demo.baseUrl + "/api/health", ...session })).body;
    assert.equal(health.harnessReliabilityV1, true);
    assert.equal(health.harnessMinimalContext, minimalContext);
    assert.equal(typeof health.servedFingerprint, "string");
    const initial = await runIntent(demo, session, SOURCE);
    const initialResult = eventData(initial).find((event) => event.type === "result");
    assert.ok(initialResult, JSON.stringify(eventData(initial).at(-1)));
    assert.equal(initialResult.result.final.text.split(QUESTION).length - 1, 1, "the prepared question is visible once");
    assert.equal(initialResult.result.responseSafety?.modelTextSuppressed, true,
      "H2 fail-closed response composition suppresses unverified multi-intent prose");
    const afterQuestion = (await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body;
    const conversationAfterQuestion = (await request(demo, { url: demo.baseUrl + "/api/conversation", ...session })).body;
    const initialAssistant = conversationAfterQuestion.messages.filter((message) => message.role === "assistant").at(-1)?.content ?? "";
    const openScope = afterQuestion.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.status === "open");
    assert.ok(openScope);
    assert.equal(openScope.questionMessageIds.length, 1);
    const questionMessage = conversationAfterQuestion.messages.find((message) => message.messageId === openScope.questionMessageIds[0]);
    assert.ok(questionMessage);
    assert.equal(questionMessage.content, initialResult.result.final.text, "the actual linked assistant message matches the SSE final text");
    assert.match(questionMessage.content, /不顯示模型自由文字/u, "the current V1 policy explicitly discloses its strict response boundary");
    assert.equal(/買樓前|首期|按揭/u.test(questionMessage.content), false,
      "H2 deliberately does not claim complete multi-intent preservation");

    const answer = await runIntent(demo, session, "全部係預算，另外買樓前應整理甚麼？");
    const answerResult = eventData(answer).find((event) => event.type === "result");
    assert.ok(answerResult, JSON.stringify(eventData(answer).at(-1)));
    const state = (await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body;
    const conversation = (await request(demo, { url: demo.baseUrl + "/api/conversation", ...session })).body;
    const disk = JSON.parse(await readFile(path.join(demo.dataDirectory, "northstar-v4.json"), "utf8"));
    const records = state.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.equal(records.length, 3);
    assert.ok(records.every((record) => record.recordKind === "budget" && record.month === state.currentHongKongMonth));
    assert.equal(records.filter((record) => record.categoryId === "housing").length, 1);
    assert.equal(records.filter((record) => record.categoryId === "household").length, 1);
    assert.equal(records.filter((record) => record.categoryId === "transport").length, 1);
    assert.deepEqual(disk.planning.monthlyCashflowRecords.filter((record) => record.status === "saved").map((record) => record.recordId).sort(),
      records.map((record) => record.recordId).sort(), "fresh Store file readback matches HTTP Canvas state");
    assert.equal(state.planning.receipts.filter((receipt) => records.some((record) => record.recordId === receipt.entityId)).length, 3);
    const observations = (await readFile(path.join(demo.dataDirectory, "g03-h1-scripted-model-observations.jsonl"), "utf8"))
      .trim().split(/\r?\n/u).map((line) => JSON.parse(line));
    const modelCalls = observations.filter((entry) => entry.type === "model-call");
    const runtimeCalls = diagnostics(initial).concat(diagnostics(answer)).filter((event) => event.event === "model_call_started").length;
    const submissions = toolIds(initial).concat(toolIds(answer));
    const housingTool = "finance_analyze_property_mortgage";
    assert.ok(modelCalls.some((entry) => entry.visibleTools.includes(housingTool)), "property analysis capability remains available in the intake turn");
    const metrics = modelCalls.map((entry) => ({ phase: entry.phase, directoryEntryCount: entry.toolDirectoryEntryCount,
      visibleToolCount: entry.visibleTools.length, ...entry.promptMetrics }));
    const finalAssistant = conversation.messages.filter((message) => message.role === "assistant").at(-1)?.content ?? "";
    const housingAnswerObserved = /樓價|首期|按揭/u.test(initialAssistant + " " + finalAssistant);
    assert.equal(answerResult.result.responseSafety?.modelTextSuppressed, true);
    assert.equal(housingAnswerObserved, false, "both mixed-intent model prose replies are suppressed under H2 write-turn policy");
    return {
      variant: minimalContext ? "minimal-active-tools" : "full-catalog-baseline",
      servedFingerprint: health.servedFingerprint,
      featureFlags: { expensePurposeScopeV2: true, harnessReliabilityV1: true, harnessMinimalContext: minimalContext },
      runtimeModelAttempts: runtimeCalls,
      providerReceipts: 0,
      providerUsage: "unavailable (synthetic adapter)",
      toolSubmissions: submissions,
      visibleToolIdsByCall: modelCalls.map((entry) => entry.visibleTools),
      housingCapabilityVisible: modelCalls.some((entry) => entry.visibleTools.includes(housingTool)),
      contextByCall: metrics,
      totalPromptBytes: metrics.reduce((sum, item) => sum + (item.serializedRequestBytes ?? 0), 0),
      traceEvidence: { initial: traceSummary(initial), followup: traceSummary(answer) },
      initialReply: initialResult.result.final.text,
      answerReply: answerResult.result.final.text,
      initialAssistantMessage: initialAssistant,
      lastAssistantMessage: finalAssistant,
      captureCountAfterIntake: afterQuestion.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length,
      scope: { scopeId: openScope.scopeId, questionMessageId: questionMessage.messageId, questionReadbackLinked: true },
      durableRecords: records.map(({ recordId, recordKind, categoryId, amountMinor, currency, month, revisionId }) =>
        ({ recordId, recordKind, categoryId, amountMinor, currency, month, revisionId })),
      matchingReceipts: state.planning.receipts.filter((receipt) => records.some((record) => record.recordId === receipt.entityId)),
      storeReloadMatchedHttp: true,
      modelReplyIncludesHousingGuidance: housingAnswerObserved,
      multiIntentAdvisorReplySuppressed: true,
      finalAssistantMessage: finalAssistant,
      scriptedFixtureOnly: true
    };
  } finally {
    await demo.cleanup();
  }
}

async function runRepeatedSourceGuard() {
  const demo = await startCase({ routeName: "northstar-v4-g03-h1-repeat", prefix: "g03-h1-repeat-", scenario: "h1-duplicate", reliability: true });
  try {
    const session = await readSession(demo);
    const initial = await runIntent(demo, session, "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。");
    assert.ok(eventData(initial).some((event) => event.type === "result"));
    const before = (await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body;
    const originalIds = before.planning.pendingMonthlyCashflowCaptures.map((item) => item.captureId).sort();
    const lineage = await runIntent(demo, session, "請沿用之前提供的三項，全部係預算。");
    assert.ok(eventData(lineage).some((event) => event.type === "result"));
    const lineageCapture = diagnostics(lineage).find((event) => event.event === "tool_result" &&
      event.capabilityId === "cashflow.capture_pending_expenses");
    const lineageOutput = lineageCapture?.syntheticResult ?? lineageCapture?.result ?? null;
    const lineagePayload = lineageOutput?.result ?? lineageOutput;
    assert.equal(lineagePayload?.status, "lineage_reused", JSON.stringify(lineageCapture));
    assert.equal(lineagePayload?.readbackVerified, true);
    assert.equal(lineagePayload?.reusedCount, 3);
    assert.deepEqual(lineagePayload.captures.map((item) => item.captureId).sort(), originalIds);
    const afterLineage = (await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body;
    assert.equal(afterLineage.planning.pendingMonthlyCashflowCaptures.length, 3);
    assert.deepEqual(afterLineage.planning.pendingMonthlyCashflowCaptures.map((item) => item.captureId).sort(), originalIds);
    const lineageRecords = afterLineage.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
    assert.equal(lineageRecords.length, 3);
    assert.equal(afterLineage.planning.receipts.filter((receipt) => lineageRecords.some((item) => item.recordId === receipt.entityId)).length,
      3, "each durable record still has one matching receipt; lineage reuse adds no record receipt");

    // Repeating the complete financial source text creates a second source owner,
    // so the adapter must not silently decide it is a replay of the first turn.
    const duplicate = await runIntent(demo, session, "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。");
    assert.ok(eventData(duplicate).some((event) => event.type === "result"));
    const duplicateEvents = diagnostics(duplicate);
    const captureResult = duplicateEvents.find((event) => event.event === "tool_result" &&
      event.capabilityId === "cashflow.capture_pending_expenses");
    const captureOutput = captureResult?.syntheticResult ?? captureResult?.result ?? null;
    const capturePayload = captureOutput?.result ?? captureOutput;
    assert.equal(capturePayload?.status, "ambiguous_repeat", JSON.stringify(captureResult));
    const after = (await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body;
    assert.equal(after.planning.pendingMonthlyCashflowCaptures.length, 3);
    assert.deepEqual(after.planning.pendingMonthlyCashflowCaptures.map((item) => item.captureId).sort(),
      originalIds);
    assert.equal(after.planning.monthlyCashflowRecords.filter((item) => item.status === "saved").length, 3);
    const toolResult = capturePayload;
    return { lineageReuse: { status: lineagePayload.status, reusedCount: lineagePayload.reusedCount,
      captures: lineagePayload.captures.map(({ captureId, sourceMessageId, version, status }) => ({ captureId, sourceMessageId, version, status })),
      readbackVerified: lineagePayload.readbackVerified, recordsAfterReuse: 3, matchingRecordReceipts: 3 },
      fullSourceResubmission: { status: toolResult?.status, candidateIds: toolResult?.repeatedCandidates?.flatMap((item) =>
        item.candidateCaptures?.map((capture) => capture.captureId) ?? []) ?? [],
      capturesBefore: before.planning.pendingMonthlyCashflowCaptures.length,
      capturesAfter: after.planning.pendingMonthlyCashflowCaptures.length, newIdsAdded: false, recordsAfter: 3 },
      finalReply: eventData(duplicate).find((event) => event.type === "result")?.result?.final?.text ?? null,
      storeReadbackMatched: true, scriptedFixtureOnly: true };
  } finally {
    await demo.cleanup();
  }
}

async function runUnaskedQuestionGuard() {
  const demo = await startCase({ routeName: "northstar-v4-g03-h1-no-question", prefix: "g03-h1-no-question-", scenario: "h1-no-append", reliability: true });
  try {
    const session = await readSession(demo);
    const initial = await runIntent(demo, session, "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。");
    assert.ok(eventData(initial).some((event) => ["result", "error"].includes(event.type)), "synthetic preparation interruption is observed");
    const beforeAnswer = (await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body;
    const awaiting = beforeAnswer.planning.pendingMonthlyCashflowClarificationScopes[0];
    assert.equal(awaiting.questionMessageIds.length, 0);
    const assistantBeforeAnswer = (await request(demo, { url: demo.baseUrl + "/api/conversation", ...session })).body.messages
      .filter((message) => message.role === "assistant").at(-1)?.content ?? "";
    assert.equal(assistantBeforeAnswer.includes(QUESTION), false, "no purpose question was appended");
    const answer = await runIntent(demo, session, "全部係預算");
    assert.ok(eventData(answer).some((event) => event.type === "result"));
    const attempt = diagnostics(answer).find((event) => event.event === "tool_result" &&
      event.capabilityId === "cashflow.resolve_expense_purpose_scope");
    assert.ok(attempt, JSON.stringify(diagnostics(answer)));
    const after = (await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body;
    assert.equal(after.planning.monthlyCashflowRecords.length, 0, "answer to an unappended question cannot authorize resolution");
    assert.equal(after.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length, 3);
    return { prepareSucceeded: false, assistantQuestionAppended: false, assistantReply: assistantBeforeAnswer,
      questionMessageIds: awaiting.questionMessageIds,
      resolutionAttemptStatus: attempt.status, resolutionToolResult: attempt.result,
      savedRecords: after.planning.monthlyCashflowRecords.length, unauthorizedResolutionPrevented: true, scriptedFixtureOnly: true };
  } finally {
    await demo.cleanup();
  }
}

async function runQuestionRewriteGuard() {
  const demo = await startCase({ routeName: "northstar-v4-g03-h1-rewrite", prefix: "g03-h1-rewrite-", scenario: "h1-question-rewrite", reliability: true });
  try {
    const session = await readSession(demo);
    const run = await runIntent(demo, session, "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。");
    assert.ok(eventData(run).some((event) => event.type === "result"), JSON.stringify(eventData(run)));
    const state = (await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body;
    const conversation = (await request(demo, { url: demo.baseUrl + "/api/conversation", ...session })).body;
    const scope = state.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.status === "open");
    assert.ok(scope);
    assert.equal(scope.questionMessageIds.length, 1);
    const assistant = conversation.messages.find((item) => item.messageId === scope.questionMessageIds[0]);
    assert.ok(assistant);
    assert.equal(assistant.content.split(QUESTION).length - 1, 1, "the linked clarification question is displayed exactly once");
    assert.equal(assistant.content.includes("你列出的開支，打算當作每月預算"), false,
      "untrusted model paraphrase is not displayed alongside the authoritative prepared question");
    const terminalReply = eventData(run).find((event) => event.type === "result")?.result?.final?.text ?? "";
    assert.equal(terminalReply, assistant.content, "runtime response and persisted linked assistant message have identical text");
    return { modelFinalBeforeAppend: "你列出的開支，打算當作每月預算，還是已經發生的實際支出？",
      appendedAssistantMessageId: assistant.messageId, assistantMessage: assistant.content, scopeId: scope.scopeId,
      questionMessageIds: scope.questionMessageIds, linkageReadbackVerified: true, captureCount: state.planning.pendingMonthlyCashflowCaptures.length,
      behavior: "The linked Message ID points to the persisted response; the paraphrase is suppressed and the prepared question is displayed once.",
      trace: traceSummary(run), scriptedFixtureOnly: true };
  } finally { await demo.cleanup(); }
}

async function runFalseSavedClaimDiagnostic() {
  const demo = await startCase({ routeName: "northstar-v4-g03-h1-false-saved", prefix: "g03-h1-false-saved-", scenario: "h1-false-saved", reliability: true });
  try {
    const session = await readSession(demo);
    const run = await runIntent(demo, session, "每月家庭開支：雜項金額待補。");
    assert.ok(eventData(run).some((event) => event.type === "result"), JSON.stringify(eventData(run)));
    const state = (await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body;
    const terminalResult = eventData(run).find((event) => event.type === "result")?.result;
    const reply = terminalResult?.final?.text ?? "";
    const failedCapture = diagnostics(run).find((event) => event.event === "tool_result" &&
      event.capabilityId === "cashflow.capture_pending_expenses" && event.status !== "ok");
    assert.ok(failedCapture, "capture is rejected because the source has no numeric amount");
    assert.equal(state.planning.pendingMonthlyCashflowCaptures.length, 0);
    assert.equal(state.planning.monthlyCashflowRecords.length, 0);
    assert.equal(reply.includes("已保存你列出的每月開支"), false,
      "a rejected write with zero Store rows must not display the model's false save claim");
    assert.equal(terminalResult?.turnOutcome?.items?.[0]?.status, "rejected");
    assert.equal(terminalResult?.turnOutcome?.readbackVerified, true);
    assert.equal(terminalResult?.responseSafety?.modelTextSuppressed, true);
    assert.match(reply, /1 項被平台拒絕/u);
    const conversation = (await request(demo, { url: demo.baseUrl + "/api/conversation", ...session })).body;
    assert.equal(conversation.messages.filter((message) => message.role === "assistant").at(-1)?.content, reply,
      "the SSE response and persisted assistant message match exactly");
    return { toolResult: failedCapture.syntheticResult ?? failedCapture.result, captures: 0, records: 0, modelReply: reply,
      turnOutcome: terminalResult.turnOutcome, responseSafety: terminalResult.responseSafety,
      responseQuality: "FAIL-CLOSED: all free prose is suppressed for financial-write turns; Store-backed rejection is displayed. No phrase classifier or extra model call was introduced.",
      scriptedAdversarialFixtureOnly: true };
  } finally { await demo.cleanup(); }
}

const report = {
  goalId: "G03-H2R",
  evidenceRunId,
  suite: "G03-H1 regression scenarios re-run under the H2 fail-closed response contract",
  type: "synthetic-runtime-http-harness-reliability-evidence",
  generatedAt: new Date().toISOString(),
  modelConfiguration: { modelId: "gpt-6-luna", reasoningEffort: "max", fixture: "scripted-expense-purpose-model", liveProviderCalls: 0 },
  comparisonContract: { sameSource: SOURCE, sameFollowup: "全部係預算，另外買樓前應整理甚麼？",
    storeSchema: "V14", stepCap: 10, V2: "exact opt-in NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1" },
  cases: []
};

const baseline = await runAbCase({ minimalContext: false, routeName: "northstar-v4-g03-h1-baseline", prefix: "g03-h1-baseline-" });
const minimal = await runAbCase({ minimalContext: true, routeName: "northstar-v4-g03-h1-minimal", prefix: "g03-h1-minimal-" });
assert.deepEqual(baseline.toolSubmissions, minimal.toolSubmissions, "A/B must preserve platform tool submissions");
const stableRecordProjection = (records) => records.map(({ recordKind, categoryId, amountMinor, currency, month }) =>
  ({ recordKind, categoryId, amountMinor, currency, month })).sort((left, right) => left.categoryId.localeCompare(right.categoryId));
assert.deepEqual(stableRecordProjection(baseline.durableRecords), stableRecordProjection(minimal.durableRecords), "A/B must preserve Store writes");
assert.ok(minimal.totalPromptBytes < baseline.totalPromptBytes,
  JSON.stringify({ baselineBytes: baseline.totalPromptBytes, minimalBytes: minimal.totalPromptBytes }));
assert.ok(minimal.housingCapabilityVisible && baseline.housingCapabilityVisible);
report.cases.push({ id: "H1-CONTEXT-AB-EXPENSE-AND-HOUSING", expected: "same schemas/steps/writes/reply; less serialized context after forced phases; property tool preserved",
  actual: { baseline, minimal, toolSubmissionsEqual: true, durableWritesEqual: true, housingCapabilityPreserved: true,
    promptBytesReduced: minimal.totalPromptBytes < baseline.totalPromptBytes } });
report.cases.push({ id: "H1-REPEATED-SOURCE-DOES-NOT-DUPLICATE", ...(await runRepeatedSourceGuard()) });
report.cases.push({ id: "H1-UNAPPENDED-QUESTION-CANNOT-AUTHORIZE-RESOLVE", ...(await runUnaskedQuestionGuard()) });
report.cases.push({ id: "H1-PARAPHRASED-QUESTION-LINKS-ACTUAL-APPENDED-MESSAGE", ...(await runQuestionRewriteGuard()) });
report.cases.push({ id: "H1-FALSE-SAVED-CLAIM-LIMIT", ...(await runFalseSavedClaimDiagnostic()) });

const artifactPath = path.join(evidenceDirectory, "h1-regression-runtime-http.json");
await writeFile(artifactPath, JSON.stringify(report, null, 2) + "\n", "utf8");
process.stdout.write("PASS: G03-H1 synthetic Runtime/HTTP A/B, duplicate-source and unasked-question guards\n");
process.stdout.write("Evidence: " + path.relative(rootDirectory, artifactPath).replaceAll("\\", "/") + "\n");
