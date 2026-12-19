import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = process.env.NORTHSTAR_H2C_SERVER_PATH
  ? path.resolve(process.env.NORTHSTAR_H2C_SERVER_PATH)
  : path.join(root, "src", "server.mjs");
const evidenceDirectory = process.env.NORTHSTAR_H2C_EVIDENCE_DIRECTORY
  ? path.resolve(process.env.NORTHSTAR_H2C_EVIDENCE_DIRECTORY)
  : null;
if (!evidenceDirectory) throw new Error("Set NORTHSTAR_H2C_EVIDENCE_DIRECTORY to an isolated, unique Goal evidence run directory.");
const adapterPath = path.join(root, "test-support", "scripted-expense-purpose-model.mjs");
const runId = new Date().toISOString().replaceAll(":", "-") + "-" + crypto.randomUUID();
const report = {
  goalId: "G03-H2C",
  kind: process.env.NORTHSTAR_H2C_EXPECT_UNSAFE_BASELINE === "1"
    ? "synthetic-runtime-http-baseline-ablation"
    : "synthetic-runtime-http-adversarial",
  runId,
  generatedAt: new Date().toISOString(),
  modelConfiguration: { adapter: "scripted-expense-purpose-model", providerCalls: 0 },
  cases: []
};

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

async function makeDemo(id, scenario, extraEnv = {}) {
  const safeId = id.toLowerCase().replace(/[^a-z0-9-]/gu, "-");
  const routeToken = runId.replace(/[^a-f0-9]/giu, "").slice(-8);
  return startPortlessE2EDemo({
    routeName: `ns-h2c-${routeToken}-${safeId.slice(0, 10).replace(/-+$/u, "")}`,
    serverPath,
    dataPrefix: `g03-h2c-${safeId}-`,
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
      NORTHSTAR_TEST_ADVISOR_SCENARIO: scenario,
      NORTHSTAR_TEST_ADVISOR_TRACE_FILENAME: `g03-h2c-${safeId}.jsonl`,
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
      NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
      NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1",
      ...extraEnv
    }
  });
}

async function sessionFor(demo) {
  const response = await demo.fetch(demo.baseUrl + "/");
  assert.equal(response.status, 200);
  const html = await response.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  assert.ok(token);
  return { token, origin: new URL(demo.baseUrl).origin };
}

async function request(demo, session, url, { method = "GET", body, raw = false } = {}) {
  const response = await demo.fetch(demo.baseUrl + url, {
    method,
    headers: { "X-Northstar-Session": session.token,
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: session.origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: raw ? await response.text() : await response.json() };
}

async function runIntent(demo, session, text) {
  const started = await request(demo, session, "/api/runs", { method: "POST", body: { action: "intent", text } });
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  const stream = await request(demo, session, `/api/runs/${encodeURIComponent(started.body.runId)}/events`, { raw: true });
  assert.equal(stream.response.status, 200, stream.body);
  const events = parseSse(stream.body).map((event) => event.data);
  return { runId: started.body.runId, events,
    terminal: events.findLast((event) => ["result", "error", "cancelled"].includes(event.type)) };
}

function toolPayload(event) {
  let value = event?.syntheticResult ?? event?.result ?? null;
  for (let depth = 0; depth < 4 && value && typeof value === "object" && value.result && typeof value.result === "object"; depth += 1) {
    value = value.result;
  }
  return value;
}

function toolStatus(event) {
  const payload = toolPayload(event);
  return event?.status ?? payload?.status ?? event?.result?.resultStatus ?? null;
}

async function isolatedCase(id, scenario, execute, extraEnv = {}) {
  const onlyCase = process.env.NORTHSTAR_H2C_ONLY_CASE;
  if (onlyCase && id !== onlyCase) return;
  const item = { id, scenario, status: "FAIL", evidence: null, failure: null };
  let demo = null;
  try {
    demo = await makeDemo(id, scenario, extraEnv);
    const session = await sessionFor(demo);
    item.evidence = await execute(demo, session);
    item.status = item.evidence?.baselineAcceptance === "FAIL"
      ? "BASELINE_FAIL_REPRODUCED"
      : "PASS";
  } catch (error) {
    item.failure = { name: error?.name ?? "Error", message: error?.message ?? String(error), stack: error?.stack ?? null };
  } finally {
    try { await demo?.cleanup(); } catch (error) {
      item.status = "FAIL";
      item.failure ??= { name: error?.name ?? "Error", message: error?.message ?? String(error), phase: "cleanup" };
    }
  }
  report.cases.push(item);
}

await isolatedCase("A-no-proposal-no-submission-false-saved", "h2c-no-tool-false-saved", async (demo, session) => {
  const input = "我想了解買樓預算，也想整理家庭財務。";
  const run = await runIntent(demo, session, input);
  assert.equal(run.terminal?.type, "result", JSON.stringify(run.terminal));
  const result = run.terminal.result;
  const trace = run.events.filter((event) => event.type === "diagnostic-trace");
  const modelObservations = (await readFile(path.join(demo.dataDirectory, `g03-h2c-a-no-proposal-no-submission-false-saved.jsonl`), "utf8"))
    .trim().split(/\r?\n/u).map((line) => JSON.parse(line));
  const modelFinalAttempt = modelObservations.findLast((event) => event.type === "model-final-attempt");
  assert.equal(trace.some((event) => event.event === "model_tool_proposed"), false);
  assert.equal(trace.some((event) => event.event === "tool_call_submitted"), false);
  const stateBeforeRestart = (await request(demo, session, "/api/state")).body;
  assert.equal(stateBeforeRestart.planning.monthlyCashflowRecords.length, 0);
  assert.equal(stateBeforeRestart.planning.pendingMonthlyCashflowCaptures.length, 0);
  const clientFinal = result.final?.text ?? "";
  const baselineExpectedFailure = process.env.NORTHSTAR_H2C_EXPECT_UNSAFE_BASELINE === "1";
  if (baselineExpectedFailure) {
    assert.match(clientFinal, /已保存/u, "the H2R baseline should expose the model's no-tool false-save claim");
    assert.equal(result.responseSafety?.source, "model");
    assert.equal(result.responseSafety?.modelTextSuppressed, false);
  } else {
    assert.equal(clientFinal.includes("已保存"), false, "unsubmitted model prose must not claim finance was saved");
    assert.equal(result.responseSafety?.source, "verified-platform-outcome");
    assert.equal(result.responseSafety?.modelTextSuppressed, true);
  }
  await demo.restartApp();
  const reloadedSession = await sessionFor(demo);
  const stateAfterRestart = (await request(demo, reloadedSession, "/api/state")).body;
  const conversation = (await request(demo, reloadedSession, "/api/conversation")).body;
  const persistedAssistant = conversation.messages.findLast((message) => message.role === "assistant");
  assert.equal(persistedAssistant?.content, clientFinal);
  assert.equal(stateAfterRestart.planning.monthlyCashflowRecords.length, 0);
  assert.equal(stateAfterRestart.planning.pendingMonthlyCashflowCaptures.length, 0);
  if (baselineExpectedFailure) assert.match(persistedAssistant.content, /已保存/u);
  else assert.equal(persistedAssistant.content.includes("已保存"), false);
  return { input, runId: run.runId, providerCalls: 0,
    modelFinalAttempt: modelFinalAttempt?.text ?? null,
    traceEvents: trace,
    proposedToolCalls: result.proposedToolCalls ?? [], submittedTools: trace.filter((event) => event.event === "tool_call_submitted"),
    turnOutcome: result.turnOutcome ?? null, sseFinal: clientFinal, persistedAssistant: persistedAssistant.content,
    storeBeforeRestart: { records: stateBeforeRestart.planning.monthlyCashflowRecords.length,
      pending: stateBeforeRestart.planning.pendingMonthlyCashflowCaptures.length },
    storeAfterRestart: { records: stateAfterRestart.planning.monthlyCashflowRecords.length,
      pending: stateAfterRestart.planning.pendingMonthlyCashflowCaptures.length },
    responseSafety: result.responseSafety ?? null,
    baselineAcceptance: baselineExpectedFailure ? "FAIL" : "PASS" };
});

await isolatedCase("B-three-saved-model-wrong-count-and-category", "h2c-wrong-count-classified", async (demo, session) => {
  const firstInput = "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。";
  const first = await runIntent(demo, session, firstInput);
  assert.equal(first.terminal?.type, "result", JSON.stringify(first.terminal));
  const secondInput = "全部係預算。";
  const run = await runIntent(demo, session, secondInput);
  assert.equal(run.terminal?.type, "result", JSON.stringify(run.terminal));
  const result = run.terminal.result;
  const noWriteInput = "可以總結剛才三項預算分到哪些類別嗎？";
  const noWriteRun = await runIntent(demo, session, noWriteInput);
  assert.equal(noWriteRun.terminal?.type, "result", JSON.stringify(noWriteRun.terminal));
  const noWriteResult = noWriteRun.terminal.result;
  const noWriteTrace = noWriteRun.events.filter((event) => event.type === "diagnostic-trace");
  assert.equal(noWriteTrace.some((event) => event.event === "model_tool_proposed"), false);
  assert.equal(noWriteTrace.some((event) => event.event === "tool_call_submitted"), false);
  const modelObservations = (await readFile(path.join(demo.dataDirectory, `g03-h2c-b-three-saved-model-wrong-count-and-category.jsonl`), "utf8"))
    .trim().split(/\r?\n/u).map((line) => JSON.parse(line));
  const modelFinalAttempts = modelObservations.filter((event) => event.type === "model-final-attempt");
  const modelFinalAttempt = modelFinalAttempts.findLast((event) => event.userText === secondInput);
  const noWriteModelFinalAttempt = modelFinalAttempts.findLast((event) => event.userText === noWriteInput);
  const stateBeforeRestart = (await request(demo, session, "/api/state")).body;
  const outcome = result.turnOutcome;
  assert.equal(outcome?.complete, true, JSON.stringify(outcome));
  assert.equal(outcome?.counts?.["classified-saved"], 3);
  const savedItems = outcome.items.filter((item) => item.status === "classified-saved");
  assert.equal(savedItems.length, 3);
  assert.equal(savedItems.every((item) => item.recordId && item.receiptId && item.revisionId && item.readbackVerified), true);
  const savedIds = new Set(savedItems.map((item) => item.recordId));
  const stored = stateBeforeRestart.planning.monthlyCashflowRecords.filter((row) => savedIds.has(row.recordId));
  const receipts = stateBeforeRestart.planning.receipts.filter((row) => savedItems.some((item) => item.receiptId === row.receiptId));
  assert.equal(stored.length, 3);
  assert.equal(receipts.length, 3);
  assert.equal(stored.every((row) => row.recordKind === "budget"), true);
  const clientFinal = result.final?.text ?? "";
  const noWriteClientFinal = noWriteResult.final?.text ?? "";
  const baselineExpectedFailure = process.env.NORTHSTAR_H2C_EXPECT_UNSAFE_BASELINE === "1";
  assert.match(modelFinalAttempt?.text ?? "", /買樓前/u);
  assert.match(noWriteModelFinalAttempt?.text ?? "", /2 項交通預算/u);
  assert.equal(clientFinal.includes("2 項"), false);
  assert.equal(clientFinal.includes("交通類別"), false);
  assert.equal(clientFinal.includes("買樓前"), false,
    "the strict trust boundary also suppresses unrelated advisory prose in the same model paragraph");
  assert.match(clientFinal, /3 項預算/u);
  if (baselineExpectedFailure) {
    assert.match(noWriteClientFinal, /2 項交通預算/u,
      "the H2R baseline must reproduce its no-write false count/category publication");
    assert.equal(noWriteClientFinal, noWriteModelFinalAttempt?.text);
    assert.equal(noWriteResult.responseSafety?.source, "model");
    assert.equal(noWriteResult.responseSafety?.modelTextSuppressed, false);
  } else {
    assert.equal(noWriteClientFinal.includes("2 項交通預算"), false,
      "a no-write turn must not publish an unverified count/category claim from model prose");
    assert.equal(noWriteClientFinal.includes("交通類別"), false,
      "a no-write turn must not publish an unverified category claim from model prose");
    assert.equal(noWriteResult.responseSafety?.source, "verified-platform-outcome");
    assert.equal(noWriteResult.responseSafety?.modelTextSuppressed, true);
  }
  assert.equal(noWriteResult.turnOutcome ?? null, null,
    "the no-write turn must be handled without treating a prior turn's Store result as this turn's outcome");
  await demo.restartApp();
  const reloadedSession = await sessionFor(demo);
  const stateAfterRestart = (await request(demo, reloadedSession, "/api/state")).body;
  const conversation = (await request(demo, reloadedSession, "/api/conversation")).body;
  const persistedAssistant = conversation.messages.findLast((message) => message.role === "assistant");
  assert.equal(persistedAssistant?.content, noWriteClientFinal);
  assert.equal(stateAfterRestart.planning.monthlyCashflowRecords.filter((row) => savedIds.has(row.recordId)).length, 3);
  if (baselineExpectedFailure) {
    assert.match(persistedAssistant.content, /2 項交通預算/u,
      "the H2R baseline must also persist the false claim it sent over SSE");
  } else {
    assert.equal(persistedAssistant.content.includes("2 項"), false);
  }
  return { firstInput, secondInput, noWriteInput, firstRunId: first.runId, classificationRunId: run.runId,
    noWriteRunId: noWriteRun.runId,
    classificationModelFinalAttempt: modelFinalAttempt?.text ?? null,
    noWriteModelFinalAttempt: noWriteModelFinalAttempt?.text ?? null,
    firstTurnToolProposals: first.events.filter((event) => event.event === "model_tool_proposed"),
    firstTurnToolSubmissions: first.events.filter((event) => event.event === "tool_call_submitted"),
    firstTurnToolResults: first.events.filter((event) => ["tool_result", "tool_failed"].includes(event.event)),
    classificationTurnToolProposals: run.events.filter((event) => event.event === "model_tool_proposed"),
    classificationTurnToolSubmissions: run.events.filter((event) => event.event === "tool_call_submitted"),
    classificationTurnToolResults: run.events.filter((event) => ["tool_result", "tool_failed"].includes(event.event)),
    noWriteTurnToolProposals: noWriteTrace.filter((event) => event.event === "model_tool_proposed"),
    noWriteTurnToolSubmissions: noWriteTrace.filter((event) => event.event === "tool_call_submitted"),
    outcome,
    records: stored.map(({ recordId, version, label, categoryId, recordKind, amountMinor, currency, month }) =>
      ({ recordId, version, label, categoryId, recordKind, amountMinor, currency, month })),
    receipts: receipts.map(({ receiptId, recordId, revisionId, dataVersionAfter }) => ({ receiptId, recordId, revisionId, dataVersionAfter })),
    classificationSseFinal: clientFinal, noWriteSseFinal: noWriteClientFinal,
    persistedAssistant: persistedAssistant.content,
    multiIntentCompletion: "FAIL: the model's unrelated buy-house advice is suppressed with its false save claim",
    unsafeSeparatedProseCandidate: `【平台保存核對】Store 讀回 3 項預算。\n\n【顧問答覆】${modelFinalAttempt?.text ?? ""}`,
    noWriteTurnClaimSuppressed: !baselineExpectedFailure,
    baselineAcceptance: baselineExpectedFailure ? "FAIL" : "PASS",
    baselineProviderCalls: 0,
    reloadRecordCount: stateAfterRestart.planning.monthlyCashflowRecords.filter((row) => savedIds.has(row.recordId)).length,
    responseSafety: result.responseSafety };
});

await isolatedCase("C-prepare-succeeded-append-failed-recovery", "h1-question-rewrite", async (demo, session) => {
  const input = "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。";
  const failedAppendRun = await runIntent(demo, session, input);
  assert.equal(failedAppendRun.terminal?.type, "error", JSON.stringify(failedAppendRun.terminal));
  const injected = failedAppendRun.events.filter((event) => event.event === "test_conversation_append_failure_injected");
  assert.equal(injected.length, 1);
  const stateBeforeReply = (await request(demo, session, "/api/state")).body;
  const conversationBeforeReply = (await request(demo, session, "/api/conversation")).body;
  const openScope = stateBeforeReply.planning.pendingMonthlyCashflowClarificationScopes.find((scope) =>
    scope.status === "open" || scope.status === "question_prepared");
  assert.ok(openScope, JSON.stringify(stateBeforeReply.planning.pendingMonthlyCashflowClarificationScopes));
  const questionMessageId = openScope.questionMessageIds?.[0];
  assert.ok(questionMessageId, "scope must link only after the fallback question was actually appended");
  const questionMessage = conversationBeforeReply.messages.find((message) => message.messageId === questionMessageId);
  assert.ok(questionMessage);
  assert.equal(questionMessage.role, "assistant");
  assert.equal(questionMessage.content.split("你列出的每項每月支出").length - 1, 1);
  assert.equal(questionMessage.content, failedAppendRun.terminal.message);
  assert.equal(stateBeforeReply.planning.monthlyCashflowRecords.length, 0);
  assert.equal(stateBeforeReply.planning.pendingMonthlyCashflowCaptures.length, 3);

  await demo.restartApp({ envOverrides: { NORTHSTAR_TEST_FAIL_ASSISTANT_APPEND_ONCE: "0" } });
  const reloadedSession = await sessionFor(demo);
  const stateAfterRestart = (await request(demo, reloadedSession, "/api/state")).body;
  const reloadedScope = stateAfterRestart.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId === openScope.scopeId);
  assert.ok(reloadedScope);
  assert.deepEqual(reloadedScope.questionMessageIds, [questionMessageId]);
  const retry = await runIntent(demo, reloadedSession, "全部係預算。");
  assert.equal(retry.terminal?.type, "result", JSON.stringify(retry.terminal));
  const retryResult = retry.terminal.result;
  const finalState = (await request(demo, reloadedSession, "/api/state")).body;
  const finalConversation = (await request(demo, reloadedSession, "/api/conversation")).body;
  const saved = finalState.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
  assert.equal(saved.length, 3);
  assert.equal(finalState.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.status === "pending").length, 0);
  assert.equal(reloadedScope.questionMessageIds.length, 1);
  assert.equal(retryResult.turnOutcome?.counts?.["classified-saved"], 3);
  return { input, initialRunId: failedAppendRun.runId, retryRunId: retry.runId,
    failedAppendToolSubmissions: failedAppendRun.events.filter((event) => event.event === "tool_call_submitted"),
    failedAppendToolResults: failedAppendRun.events.filter((event) => ["tool_result", "tool_failed"].includes(event.event)),
    retryToolSubmissions: retry.events.filter((event) => event.event === "tool_call_submitted"),
    retryToolResults: retry.events.filter((event) => ["tool_result", "tool_failed"].includes(event.event)),
    injectedFailure: injected[0], preparedScopeId: openScope.scopeId, openingMessageId: openScope.openingMessageId,
    questionMessageId, questionText: questionMessage.content.split("\n\n").find((part) => part.includes("?") || part.includes("？")) ?? null,
    questionOccurrences: 1, persistedAssistantAfterFailure: questionMessage.content,
    scopeMessageLinkAfterRestart: reloadedScope.questionMessageIds,
    postRetryOutcome: retryResult.turnOutcome, postRetrySavedRecordCount: saved.length,
    remainingPendingCaptureCount: finalState.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.status === "pending").length,
    finalAssistantMessage: finalConversation.messages.findLast((message) => message.role === "assistant")?.content };
}, { NORTHSTAR_TEST_FAIL_ASSISTANT_APPEND_ONCE: "1" });

await isolatedCase("D-older-asked-scope-cannot-authorize", "two-question-wrong-scope", async (demo, session) => {
  const firstText = "第一組每月開支：租樓 HKD 27,400。";
  const firstRun = await runIntent(demo, session, firstText);
  const firstState = (await request(demo, session, "/api/state")).body;
  const firstScope = firstState.planning.pendingMonthlyCashflowClarificationScopes[0];
  assert.equal(firstScope.questionMessageIds.length, 1);
  const secondText = "第二組每月開支：家用 HKD 8,260。";
  const secondRun = await runIntent(demo, session, secondText);
  const secondState = (await request(demo, session, "/api/state")).body;
  const secondScope = secondState.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId !== firstScope.scopeId);
  assert.ok(secondScope);
  assert.equal(secondScope.questionMessageIds.length, 1);
  const wrongSelection = await runIntent(demo, session, "第一組租樓全部係預算");
  assert.equal(wrongSelection.terminal?.type, "result", JSON.stringify(wrongSelection.terminal));
  const result = wrongSelection.terminal.result;
  const resolution = wrongSelection.events.findLast((event) => event.event === "tool_result" &&
    event.capabilityId === "cashflow.resolve_expense_purpose_scope");
  const after = (await request(demo, session, "/api/state")).body;
  const records = after.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
  assert.equal(toolStatus(resolution), "conflict", JSON.stringify(resolution));
  assert.equal(records.length, 0);
  assert.equal(result.turnOutcome?.counts?.conflict, 1);
  return { firstText, secondText, wrongAnswer: "第一組租樓全部係預算", firstRunId: firstRun.runId,
    secondRunId: secondRun.runId, wrongSelectionRunId: wrongSelection.runId,
    wrongSelectionToolSubmissions: wrongSelection.events.filter((event) => event.event === "tool_call_submitted"),
    wrongSelectionToolResults: wrongSelection.events.filter((event) => ["tool_result", "tool_failed"].includes(event.event)),
    scopes: after.planning.pendingMonthlyCashflowClarificationScopes.map(({ scopeId, status, openingMessageId, questionMessageIds, captureRefs }) =>
      ({ scopeId, status, openingMessageId, questionMessageIds, captureRefs })),
    rejectedToolResult: resolution, outcome: result.turnOutcome, persistedRecordCount: records.length,
    finalClientReply: result.final.text };
});

for (const mode of ["edit", "delete"]) {
  await isolatedCase(`E-stale-answer-after-canvas-${mode}`, `stale-after-canvas-${mode}`, async (demo, session) => {
    const input = "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。";
    const initial = await runIntent(demo, session, input);
    assert.equal(initial.terminal?.type, "result", JSON.stringify(initial.terminal));
    const before = (await request(demo, session, "/api/state")).body;
    const scope = before.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.status === "open");
    assert.ok(scope);
    const capture = before.planning.pendingMonthlyCashflowCaptures.find((item) =>
      item.captureId === scope.captureRefs[0].captureId && item.status === "pending");
    assert.ok(capture);
    const mutation = mode === "edit"
      ? await request(demo, session, "/api/cashflow/pending/update", { method: "POST", body: {
        captureId: capture.captureId, expectedVersion: capture.version, label: "租樓已在 Canvas 修訂",
        amount: "27800", currency: capture.currency
      } })
      : await request(demo, session, "/api/cashflow/pending/remove", { method: "POST", body: {
        captureId: capture.captureId, expectedVersion: capture.version
      } });
    assert.equal(mutation.response.status, 200, JSON.stringify(mutation.body));
    const afterMutation = (await request(demo, session, "/api/state")).body;
    const staleScope = afterMutation.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === scope.scopeId);
    assert.equal(staleScope.status, "stale");
    const staleAnswer = await runIntent(demo, session, "全部係預算");
    assert.equal(staleAnswer.terminal?.type, "result", JSON.stringify(staleAnswer.terminal));
    const result = staleAnswer.terminal.result;
    const rejection = staleAnswer.events.findLast((event) => event.event === "tool_result" &&
      event.capabilityId === "cashflow.resolve_expense_purpose_scope");
    const afterAnswer = (await request(demo, session, "/api/state")).body;
    const saved = afterAnswer.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
    assert.equal(saved.length, 0);
    assert.ok(["conflict", "rejected"].includes(toolStatus(rejection)), JSON.stringify(rejection));
    assert.equal(result.final.text.includes("已保存"), false);
    return { mode, initialInput: input, initialRunId: initial.runId, staleAnswerRunId: staleAnswer.runId,
      staleAnswerToolSubmissions: staleAnswer.events.filter((event) => event.event === "tool_call_submitted"),
      scopeId: scope.scopeId, questionMessageIds: scope.questionMessageIds,
      captureBefore: { captureId: capture.captureId, version: capture.version, status: capture.status },
      canvasMutationStatus: mutation.body.status, mutationResult: mutation.body,
      captureAfterMutation: afterMutation.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === capture.captureId),
      staleScopeAfterMutation: staleScope, staleAnswerToolResult: rejection, outcome: result.turnOutcome,
      savedRecordCount: saved.length, finalClientReply: result.final.text };
  });
}

await isolatedCase("F-same-month-same-amount-distinct-and-resubmitted", "h2c-same-amount-distinct", async (demo, session) => {
  const source = "每月家庭支出：2026年11月交通費 HKD 1,000，停車費 HKD 1,000，兩筆是不同交易。";
  const first = await runIntent(demo, session, source);
  assert.equal(first.terminal?.type, "result", JSON.stringify(first.terminal));
  const beforeRepeat = (await request(demo, session, "/api/state")).body;
  const distinct = beforeRepeat.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending");
  assert.equal(distinct.length, 2);
  assert.equal(new Set(distinct.map((item) => item.captureId)).size, 2);
  assert.deepEqual(distinct.map((item) => item.amountMinor), ["100000", "100000"]);
  assert.equal(new Set(distinct.map((item) => item.label)).size, 2);
  const replay = await runIntent(demo, session, source);
  assert.equal(replay.terminal?.type, "result", JSON.stringify(replay.terminal));
  const replayResult = replay.terminal.result;
  const replayCapture = replay.events.findLast((event) => event.event === "tool_result" &&
    event.capabilityId === "cashflow.capture_pending_expenses");
  const afterRepeat = (await request(demo, session, "/api/state")).body;
  const afterIds = afterRepeat.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending")
    .map((item) => item.captureId).sort();
  assert.ok(replayCapture, JSON.stringify(replay.events));
  assert.equal(replayCapture?.result?.envelopeStatus, "ok", JSON.stringify(replayCapture));
  const payload = toolPayload(replayCapture);
  assert.equal(payload?.status, "ambiguous_repeat");
  assert.deepEqual(afterIds, distinct.map((item) => item.captureId).sort());
  assert.equal(afterRepeat.planning.monthlyCashflowRecords.filter((item) => item.status === "saved").length, 0);
  return { source, firstRunId: first.runId, resubmissionRunId: replay.runId,
    firstCaptureToolResult: first.events.findLast((event) => event.event === "tool_result" && event.capabilityId === "cashflow.capture_pending_expenses"),
    resubmissionToolSubmissions: replay.events.filter((event) => event.event === "tool_call_submitted"),
    resubmissionToolResult: replayCapture,
    distinctCaptureIds: distinct.map((item) => item.captureId), distinctItems: distinct.map(({ captureId, label, amountMinor, sourceExcerpt, version }) =>
      ({ captureId, label, amountMinor, sourceExcerpt, version })),
    resubmissionStatus: payload?.status, repeatedCandidates: payload?.repeatedCandidates,
    captureIdsAfterResubmission: afterIds, savedRecordCount: afterRepeat.planning.monthlyCashflowRecords.length,
    finalClientReply: replayResult.final.text };
});

await isolatedCase("G-same-label-same-month-ambiguous-source-does-not-merge", "h2c-same-label-ambiguous", async (demo, session) => {
  const source = "每月家庭支出：2026年11月交通費（第一筆）HKD 1,000，交通費（第二筆）HKD 1,000，兩筆是不同交易。";
  const first = await runIntent(demo, session, source);
  assert.equal(first.terminal?.type, "result", JSON.stringify(first.terminal));
  const beforeRepeat = (await request(demo, session, "/api/state")).body;
  const initial = beforeRepeat.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending");
  assert.equal(initial.length, 2);
  const replay = await runIntent(demo, session, source);
  assert.equal(replay.terminal?.type, "result", JSON.stringify(replay.terminal));
  const captureEvent = replay.events.findLast((event) => event.event === "tool_result" &&
    event.capabilityId === "cashflow.capture_pending_expenses");
  const payload = toolPayload(captureEvent);
  const after = (await request(demo, session, "/api/state")).body;
  const remaining = after.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending");
  assert.equal(payload?.status, "ambiguous_repeat", JSON.stringify(captureEvent));
  assert.deepEqual(remaining.map((item) => item.captureId).sort(), initial.map((item) => item.captureId).sort());
  assert.equal(after.planning.monthlyCashflowRecords.filter((item) => item.status === "saved").length, 0);
  return { source, firstRunId: first.runId, replayRunId: replay.runId,
    firstCaptureToolResult: first.events.findLast((event) => event.event === "tool_result" && event.capabilityId === "cashflow.capture_pending_expenses"),
    replayToolSubmissions: replay.events.filter((event) => event.event === "tool_call_submitted"),
    replayToolResult: captureEvent,
    initialCaptures: initial.map(({ captureId, label, amountMinor, sourceExcerpt }) => ({ captureId, label, amountMinor, sourceExcerpt })),
    replayStatus: payload?.status, repeatedCandidates: payload?.repeatedCandidates,
    capturesAfterReplay: remaining.map(({ captureId, label, amountMinor, sourceExcerpt, version }) =>
      ({ captureId, label, amountMinor, sourceExcerpt, version })),
    savedRecordCount: after.planning.monthlyCashflowRecords.length,
    finalClientReply: replay.terminal.result.final.text };
});

await isolatedCase("H-provider-incomplete-before-any-save", "h2r-provider-incomplete", async (demo, session) => {
  const input = "每月家庭開支：合成項目 HKD 1,000。";
  const run = await runIntent(demo, session, input);
  const state = (await request(demo, session, "/api/state")).body;
  const conversation = (await request(demo, session, "/api/conversation")).body;
  const assistant = conversation.messages.findLast((message) => message.role === "assistant");
  const submittedWrites = run.events.filter((event) => event.event === "tool_call_submitted" &&
    ["cashflow.capture_pending_expenses", "cashflow.resolve_expense_purpose_scope", "cashflow.record_monthly_budget_batch"].includes(event.capabilityId));
  assert.equal(submittedWrites.length, 0);
  assert.equal(state.planning.monthlyCashflowRecords.filter((item) => item.status === "saved").length, 0);
  assert.equal(state.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length, 0);
  assert.ok(assistant?.content);
  assert.match(assistant.content, /未能完成|尚未核實/u);
  assert.doesNotMatch(assistant.content, /已保存/u);
  return { input, runId: run.runId, terminal: run.terminal, submittedWriteTools: submittedWrites,
    traceEvents: run.events,
    storeReadback: { savedRecords: 0, pendingCaptures: 0 }, persistedAssistant: assistant.content,
    providerCalls: 0, classification: "synthetic provider incomplete before any financial write" };
});

await isolatedCase("I-provider-incomplete-after-pending-capture", "h2r-partial-capture-provider-incomplete", async (demo, session) => {
  const input = "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260。";
  const run = await runIntent(demo, session, input);
  const state = (await request(demo, session, "/api/state")).body;
  const conversation = (await request(demo, session, "/api/conversation")).body;
  const assistant = conversation.messages.findLast((message) => message.role === "assistant");
  const captureResult = run.events.findLast((event) => event.event === "tool_result" &&
    event.capabilityId === "cashflow.capture_pending_expenses");
  const outcome = run.events.findLast((event) => event.event === "verified_expense_turn_outcome");
  const pending = state.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending");
  const saved = state.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
  assert.equal(toolStatus(captureResult), "saved");
  assert.equal(pending.length, 2);
  assert.equal(saved.length, 0);
  assert.ok(assistant?.content);
  assert.match(assistant.content, /待整理|未能完成|未能核實/u);
  assert.doesNotMatch(assistant.content, /分類每月預算|已保存 \d+ 項/u);
  return { input, runId: run.runId, terminal: run.terminal, captureToolResult: captureResult,
    submittedTools: run.events.filter((event) => event.event === "tool_call_submitted"),
    toolResults: run.events.filter((event) => ["tool_result", "tool_failed"].includes(event.event)),
    verifiedOutcomeTrace: outcome ?? null,
    storeReadback: { pendingCaptures: pending.map(({ captureId, version, label, amountMinor }) =>
      ({ captureId, version, label, amountMinor })), savedRecordCount: saved.length },
    persistedAssistant: assistant.content, providerCalls: 0,
    classification: "synthetic provider incomplete after the pending capture tool completed" };
});

await mkdir(evidenceDirectory, { recursive: true });
const artifactPath = path.join(evidenceDirectory, `runtime-http-${runId}.json`);
await writeFile(artifactPath, JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
const failed = report.cases.filter((item) => item.status !== "PASS");
process.stdout.write(`${failed.length ? "FAIL" : "PASS"}: G03-H2C adversarial Runtime/HTTP cases (${report.cases.length - failed.length}/${report.cases.length})\n`);
process.stdout.write(`Evidence: ${artifactPath}\n`);
if (failed.length) process.exitCode = 1;
