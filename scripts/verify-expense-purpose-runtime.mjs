import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTestEvidenceDirectory } from "./test-evidence-directory.mjs";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";
import { STORE_SCHEMA } from "../src/persistence/local-store.mjs";
import { previousCalendarMonth } from "../src/domain/monthly-cashflow-planning.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { directory: evidenceDirectory, runId: evidenceRunId } = await createTestEvidenceDirectory({
  projectRoot: rootDirectory, suite: "g03-s2-runtime"
});
const adapterPath = path.join(rootDirectory, "test-support", "scripted-expense-purpose-model.mjs");
const report = {
  type: "synthetic-runtime-http-evidence",
  goal: "G03-S2",
  evidenceRunId,
  generatedAt: new Date().toISOString(),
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

async function readSession(demo) {
  const page = await demo.fetch(demo.baseUrl + "/");
  assert.equal(page.status, 200);
  const html = await page.text();
  const match = html.match(/<meta name="ns-token" content="([^"]+)">/u);
  assert.ok(match, "server page provides a new session token after restart");
  return { token: match[1], origin: new URL(demo.baseUrl).origin };
}

async function request(demo, { url, token, origin, method = "GET", body, raw = false }) {
  const response = await demo.fetch(url, {
    method,
    headers: {
      "X-Northstar-Session": token,
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: origin } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: raw ? await response.text() : await response.json() };
}

async function runIntent(demo, session, text) {
  const started = await request(demo, { url: demo.baseUrl + "/api/runs", ...session, method: "POST", body: { action: "intent", text } });
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  const stream = await request(demo, {
    url: demo.baseUrl + "/api/runs/" + encodeURIComponent(started.body.runId) + "/events",
    token: session.token,
    raw: true
  });
  assert.equal(stream.response.status, 200, stream.body);
  const events = parseSse(stream.body);
  assert.equal(events.at(-1)?.data.type, "result", JSON.stringify({
    types: events.map(({ data }) => data.type),
    last: events.at(-1)?.data,
    diagnostics: events.filter(({ data }) => data.type === "diagnostic-trace").map(({ data }) => ({
      event: data.event, phase: data.phase, capabilityId: data.capabilityId, failure: data.failure,
      syntheticArguments: data.syntheticArguments, syntheticResult: data.syntheticResult
    }))
  }, null, 2));
  return { ...events.at(-1).data.result, runId: started.body.runId, streamEvents: events.map(({ data }) => data) };
}

function summarizeRun(run) {
  const diagnostic = (run.streamEvents ?? []).filter((event) => event.event);
  const modelCalls = diagnostic.filter((event) => event.event === "model_call_completed");
  const toolSubmissions = diagnostic.filter((event) => event.event === "tool_call_submitted");
  const toolResults = diagnostic.filter((event) => event.event === "tool_result");
  return {
    runId: run.runId,
    finalReply: run.final?.text,
    runtimeModelCalls: modelCalls.length,
    providerCalls: 0,
    usage: modelCalls.map((event) => event.usage ?? { status: "unavailable", providerMode: event.providerMode }),
    modelLatenciesMs: modelCalls.map((event) => event.durationMs),
    forcedContinuations: diagnostic.filter((event) => event.event === "forced_continuation").length,
    toolSubmissions: toolSubmissions.map((event) => ({ capabilityId: event.capabilityId, arguments: event.syntheticArguments ?? event.arguments })),
    toolResults: toolResults.map((event) => ({ capabilityId: event.capabilityId, result: event.syntheticResult ?? event.result,
      dataVersionBefore: event.dataVersionBefore, dataVersionAfter: event.dataVersionAfter }))
  };
}

async function runAllBudgetRestartBackupCase() {
  const demo = await startPortlessE2EDemo({
    routeName: "northstar-v4-g03-s2-all-budget",
    serverPath: path.join(rootDirectory, "src", "server.mjs"),
    dataPrefix: "g03-s2-runtime-",
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
      NORTHSTAR_TEST_ADVISOR_SCENARIO: "all-budget",
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1"
    }
  });
  try {
    let session = await readSession(demo);
    const source = "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。";
    const intake = await runIntent(demo, session, source);
    const runTrace = intake.streamEvents.filter((event) => event.type === "diagnostic-trace" &&
      ["model_call_started", "model_call_completed", "tool_call_submitted", "tool_result", "framework_run_interrupted", "run_terminated"].includes(event.event))
      .map(({ event, phase, capabilityId, selectedToolId, syntheticArguments, syntheticResult, failure, termination }) =>
        ({ event, phase, capabilityId, selectedToolId, syntheticArguments, syntheticResult, failure, termination }));
    assert.match(intake.final.text, /每項每月支出/u, JSON.stringify(runTrace, null, 2));
    const firstState = await request(demo, { url: demo.baseUrl + "/api/state", ...session });
    assert.equal(firstState.body.schemaVersion, STORE_SCHEMA);
    assert.equal(firstState.body.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length, 3);
    assert.equal(firstState.body.planning.monthlyCashflowRecords.length, 0);
    const scope = firstState.body.planning.pendingMonthlyCashflowClarificationScopes[0];
    assert.equal(scope.status, "open");
    assert.equal(scope.questionMessageIds.length, 1);
    assert.ok(intake.toolResults.some((item) => item.capabilityId === "cashflow.prepare_expense_purpose_followup" &&
      item.result.questionText && intake.final.text.includes(item.result.questionText)));
    const backup = JSON.parse((await request(demo, { url: demo.baseUrl + "/api/backup", ...session, raw: true })).body);
    assert.equal(backup.payload.schemaVersion, STORE_SCHEMA);
    assert.equal(backup.payload.planning.pendingMonthlyCashflowClarificationScopes[0].scopeId, scope.scopeId);
    const preview = await request(demo, { url: demo.baseUrl + "/api/backup/preview", ...session, method: "POST", body: { backup } });
    assert.equal(preview.response.status, 200, JSON.stringify(preview.body));
    const restored = await request(demo, { url: demo.baseUrl + "/api/backup/confirm", ...session, method: "POST", body: {
      candidateId: preview.body.candidateId, confirmationToken: preview.body.confirmationToken, confirmed: true
    } });
    assert.equal(restored.response.status, 200, JSON.stringify(restored.body));
    assert.equal((await request(demo, { url: demo.baseUrl + "/api/state", ...session })).body.planning.pendingMonthlyCashflowClarificationScopes[0].scopeId, scope.scopeId);

    await demo.restartApp({ envOverrides: { NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "0" } });
    session = await readSession(demo);
    const offTools = await request(demo, { url: demo.baseUrl + "/api/toolkits", ...session });
    const offCapabilityIds = offTools.body.packages.flatMap((item) => item.capabilities).map((item) => item.id ?? item.capabilityId);
    const observationsAtFlagOff = (await readFile(path.join(demo.dataDirectory, "g03-s2-scripted-model-observations.jsonl"), "utf8"))
      .trim().split(/\r?\n/u).map((line) => JSON.parse(line));
    assert.equal(observationsAtFlagOff.filter((entry) => entry.type === "adapter-started").at(-1)?.expensePurposeScopeFlag, "0",
      "the restarted test server loaded the requested off flag");
    assert.equal(offCapabilityIds.includes("cashflow.resolve_expense_purpose_scope"), false, JSON.stringify(offCapabilityIds));
    const offState = await request(demo, { url: demo.baseUrl + "/api/state", ...session });
    assert.equal(offState.body.schemaVersion, STORE_SCHEMA, "feature rollback does not downgrade persisted schema V14");
    assert.equal(offState.body.planning.pendingMonthlyCashflowClarificationScopes[0].scopeId, scope.scopeId);
    assert.equal(offState.body.planning.monthlyCashflowRecords.length, 0);

    await demo.restartApp({ envOverrides: { NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1" } });
    session = await readSession(demo);
    const reopenedState = await request(demo, { url: demo.baseUrl + "/api/state", ...session });
    assert.equal(reopenedState.body.planning.pendingMonthlyCashflowClarificationScopes[0].scopeId, scope.scopeId);
    assert.equal(reopenedState.body.planning.pendingMonthlyCashflowClarificationScopes[0].questionMessageIds[0], scope.questionMessageIds[0]);
    const answer = await runIntent(demo, session, "全部係預算");
    assert.match(answer.final.text, /已保存 3 項/u);
    const state = await request(demo, { url: demo.baseUrl + "/api/state", ...session });
    const records = state.body.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
    assert.equal(records.length, 3);
    assert.ok(records.every((item) => item.recordKind === "budget"));
    const disk = JSON.parse(await readFile(path.join(demo.dataDirectory, "northstar-v4.json"), "utf8"));
    assert.deepEqual(disk.planning.monthlyCashflowRecords.filter((item) => item.status === "saved").map((item) => item.recordId).sort(),
      records.map((item) => item.recordId).sort());
    assert.equal(disk.planning.receipts.filter((item) => records.some((record) => record.recordId === item.entityId)).length, 3);
    const scriptedObservation = (await readFile(path.join(demo.dataDirectory, "g03-s2-scripted-model-observations.jsonl"), "utf8"))
      .trim().split(/\r?\n/u).map((line) => JSON.parse(line));
    assert.ok(scriptedObservation.some((entry) => entry.latestStoreScopes?.some((item) => item.scopeId === scope.scopeId &&
      item.questionMessageIds.includes(scope.questionMessageIds[0]))), "after restart, the scripted model receives the persisted scope and its exact question ID from Store readback");
    report.cases.push({
      id: "G03-S2-ALL-BUDGET-RESTART-RESTORE-FLAG",
      modelKind: "scripted synthetic test adapter; not semantic model evidence",
      userSource: source,
      userAnswer: "全部係預算",
      scope: { scopeId: scope.scopeId, statusAfterQuestion: "open", questionMessageIds: scope.questionMessageIds,
        captureRefs: scope.captureRefs },
      intakeRun: summarizeRun(intake),
      answerRun: summarizeRun(answer),
      storeReadback: { schemaVersion: state.body.schemaVersion, activeRevisionId: state.body.plan.activeRevisionId,
        records: records.map(({ recordId, recordKind, categoryId, amountMinor, currency, month }) =>
          ({ recordId, recordKind, categoryId, amountMinor, currency, month })),
        receipts: disk.planning.receipts.filter((item) => records.some((record) => record.recordId === item.entityId)),
        storeReloadMatchedApi: true },
      backupRestore: { preview: "PASS", confirm: "PASS", sameScopeIdAfterRestore: true },
      flagRollback: { offHidesV2Tools: true, schemaRemainedV14: true, existingScopePreserved: true, reenabledThenResolved: true },
      scriptedModelObservations: scriptedObservation
    });
  } finally {
    await demo.cleanup();
  }
}

async function runMultiScopeWrongQuestionCase() {
  const demo = await startPortlessE2EDemo({
    routeName: "northstar-v4-g03-s2-wrong-scope",
    serverPath: path.join(rootDirectory, "src", "server.mjs"),
    dataPrefix: "g03-s2-wrong-scope-",
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
      NORTHSTAR_TEST_ADVISOR_SCENARIO: "multi-scope-wrong",
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1"
    }
  });
  try {
    const session = await readSession(demo);
    const initialRun = await runIntent(demo, session, "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。");
    const before = await request(demo, { url: demo.baseUrl + "/api/state", ...session });
    assert.equal(before.body.planning.pendingMonthlyCashflowClarificationScopes.length, 2);
    const questionOwners = before.body.planning.pendingMonthlyCashflowClarificationScopes.filter((scope) => scope.questionMessageIds.length === 1);
    assert.equal(questionOwners.length, 1);
    const attemptedWrongScope = await runIntent(demo, session, "全部係預算");
    assert.match(attemptedWrongScope.final.text, /沒有保存資料/u);
    const after = await request(demo, { url: demo.baseUrl + "/api/state", ...session });
    assert.equal(after.body.planning.monthlyCashflowRecords.length, 0,
      "a valid scope ID in the same conversation cannot be resolved without its own prepared assistant question");
    report.cases.push({
      id: "G03-S2-WRONG-SCOPE-CURRENT-QUESTION",
      modelKind: "scripted synthetic test adapter; tests platform rejection, not model semantics",
      source: "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。",
      initialRun: summarizeRun(initialRun),
      scopesBefore: before.body.planning.pendingMonthlyCashflowClarificationScopes.map((scope) => ({ scopeId: scope.scopeId,
        status: scope.status, questionMessageIds: scope.questionMessageIds, captureRefs: scope.captureRefs })),
      assistantQuestionOwnerScopeId: questionOwners[0].scopeId,
      attemptedAnswer: "全部係預算",
      attemptedToolResults: summarizeRun(attemptedWrongScope),
      storeReadback: summarizeStoreState(after.body),
      expected: "valid but unasked scope must be rejected",
      actual: "no cashflow records written; final reply says no save"
    });
  } finally {
    await demo.cleanup();
  }
}

async function runTwoAskedScopesWrongSelectionCase() {
  const demo = await startScopedScenario("two-asked-scopes-wrong-selection", "two-question-wrong-scope");
  try {
    const session = await readSession(demo);
    const firstSource = "第一組每月開支：租樓 HKD 27,400。";
    const firstRun = await runIntent(demo, session, firstSource);
    const afterFirst = await readPlatformState(demo, session);
    assert.equal(afterFirst.planning.pendingMonthlyCashflowClarificationScopes.length, 1);
    const firstScope = afterFirst.planning.pendingMonthlyCashflowClarificationScopes[0];
    assert.equal(firstScope.questionMessageIds.length, 1);
    assert.match(firstRun.final.text, /第一組租樓/u);

    const secondSource = "第二組每月開支：家用 HKD 8,260。";
    const secondRun = await runIntent(demo, session, secondSource);
    const afterSecond = await readPlatformState(demo, session);
    assert.equal(afterSecond.planning.pendingMonthlyCashflowClarificationScopes.length, 2);
    const secondScope = afterSecond.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId !== firstScope.scopeId);
    assert.ok(secondScope);
    assert.equal(secondScope.questionMessageIds.length, 1);
    assert.notEqual(secondScope.questionMessageIds[0], firstScope.questionMessageIds[0]);
    assert.match(secondRun.final.text, /第二組家用/u);

    // The scripted model intentionally chooses the older, previously asked scope even though
    // the immediately preceding assistant question is bound to the second scope.
    const wrongSelection = await runIntent(demo, session, "第一組租樓全部係預算");
    const rejected = wrongSelection.toolResults.findLast((item) => item.capabilityId === "cashflow.resolve_expense_purpose_scope");
    assert.equal(rejected?.status, "conflict", JSON.stringify(rejected));
    assert.match(wrongSelection.final.text, /沒有保存資料/u);

    const afterWrongSelection = await readPlatformState(demo, session);
    const pending = afterWrongSelection.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending");
    const expensePurposeReceipts = afterWrongSelection.planning.receipts.filter((receipt) =>
      ["monthly_cashflow_record", "monthly_cashflow_clarification_scope"].includes(receipt.entityType));
    const otherPlanningReceipts = afterWrongSelection.planning.receipts.filter((receipt) =>
      !["monthly_cashflow_record", "monthly_cashflow_clarification_scope"].includes(receipt.entityType))
      .map(({ receiptId, command, entityType, entityId, idempotencyKey }) => ({ receiptId, command, entityType, entityId, idempotencyKey }));
    assert.equal(pending.length, 2);
    assert.equal(afterWrongSelection.planning.monthlyCashflowRecords.filter((item) => item.status === "saved").length, 0);
    assert.equal(expensePurposeReceipts.length, 0);
    const latestAssistantQuestionId = secondScope.questionMessageIds[0];
    assert.ok(!firstScope.questionMessageIds.includes(latestAssistantQuestionId));

    report.cases.push({
      id: "G03-S2-TWO-ASKED-SCOPES-WRONG-CURRENT-QUESTION",
      modelKind: "scripted synthetic adapter deliberately selects an older asked scope; platform guard evidence only",
      conversation: [
        { user: firstSource, assistantQuestionMessageId: firstScope.questionMessageIds[0], scopeId: firstScope.scopeId },
        { user: secondSource, assistantQuestionMessageId: secondScope.questionMessageIds[0], scopeId: secondScope.scopeId },
        { user: "第一組租樓全部係預算", deliberatelySelectedScopeId: firstScope.scopeId }
      ],
      expected: "reject the older question-linked scope because the latest assistant question belongs to the second scope",
      actual: {
        latestAssistantQuestionId,
        selectedScopeId: firstScope.scopeId,
        toolResult: rejected,
        finalReply: wrongSelection.final.text,
        persistedMonthlyCashflowRecordCount: 0,
        remainingPendingCaptureIds: pending.map((item) => item.captureId),
        expensePurposeReceiptCount: expensePurposeReceipts.length,
        otherPlanningReceipts
      },
      runs: { firstIntake: summarizeRun(firstRun), secondIntake: summarizeRun(secondRun), wrongSelection: summarizeRun(wrongSelection) },
      storeReadback: summarizeStoreState(afterWrongSelection)
    });
  } finally {
    await demo.cleanup();
  }
}

async function startScopedScenario(name, scenario) {
  return startPortlessE2EDemo({
    routeName: "northstar-v4-g03-s2-" + name,
    serverPath: path.join(rootDirectory, "src", "server.mjs"),
    dataPrefix: "g03-s2-" + name + "-",
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
      NORTHSTAR_TEST_ADVISOR_SCENARIO: scenario,
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1"
    }
  });
}

async function readPlatformState(demo, session) {
  const response = await request(demo, { url: demo.baseUrl + "/api/state", ...session });
  assert.equal(response.response.status, 200, JSON.stringify(response.body));
  return response.body;
}

function summarizeStoreState(state) {
  const planning = state.planning;
  const activeRecords = planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
  return {
    schemaVersion: state.schemaVersion,
    activeRevisionId: state.plan.activeRevisionId,
    pendingCaptures: planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending")
      .map(({ captureId, label, amountMinor, currency, version }) => ({ captureId, label, amountMinor, currency, version })),
    scopes: planning.pendingMonthlyCashflowClarificationScopes.map(({ scopeId, status, questionMessageIds, captureRefs }) => ({
      scopeId, status, questionMessageIds, captureRefs
    })),
    records: activeRecords.map(({ recordId, version, recordKind, categoryId, amountMinor, currency, month }) => ({
      recordId, version: version ?? null, recordKind, categoryId, amountMinor, currency, month
    })),
    receipts: planning.receipts.filter((receipt) => activeRecords.some((record) => record.recordId === receipt.entityId))
      .map(({ receiptId, command, entityType, entityId, idempotencyKey }) => ({ receiptId, command, entityType, entityId, idempotencyKey })),
    duplicateActiveRecordCount: activeRecords.length - new Set(activeRecords.map((record) =>
      [record.recordKind, record.categoryId, record.amountMinor, record.currency, record.month].join("|"))).size
  };
}

async function beginScopedExpenseIntake(demo, source = "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。") {
  const session = await readSession(demo);
  const intake = await runIntent(demo, session, source);
  assert.match(intake.final.text, /每項每月支出/u, "intake must append a scope-linked question");
  const state = await readPlatformState(demo, session);
  assert.equal(state.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length, 3);
  assert.equal(state.planning.monthlyCashflowRecords.length, 0);
  assert.ok(state.planning.pendingMonthlyCashflowClarificationScopes.some((scope) => scope.status === "open" && scope.questionMessageIds.length === 1));
  return { session, intake, state };
}

async function runMixedRuntimeCase() {
  const demo = await startScopedScenario("mixed", "mixed");
  try {
    const { session, intake, state: before } = await beginScopedExpenseIntake(demo);
    const answer = "只有租樓是上月實際開支，其餘都是預算";
    const resolution = await runIntent(demo, session, answer);
    const after = await readPlatformState(demo, session);
    const records = after.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
    assert.equal(records.length, 3);
    assert.equal(records.filter((item) => item.recordKind === "actual").length, 1);
    assert.equal(records.filter((item) => item.recordKind === "budget").length, 2);
    assert.equal(records.find((item) => item.recordKind === "actual")?.categoryId, "housing");
    assert.equal(records.find((item) => item.recordKind === "actual")?.month, previousCalendarMonth(
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7)));
    assert.match(resolution.final.text, /2 項分類每月預算及 1 項已完成月份的實際開支/u);
    assert.equal(after.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length, 0);
    const toolResult = resolution.toolResults.findLast((item) => item.capabilityId === "cashflow.resolve_expense_purpose_scope");
    report.cases.push({ id: "G03-S2-RUNTIME-MIXED-EXCLUSION", modelKind: "scripted synthetic adapter; execution contract only",
      source: "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。", answer,
      expected: { budgetCount: 2, actualCount: 1, actualCategory: "housing", pendingCount: 0 },
      intakeRun: summarizeRun(intake), resolutionRun: summarizeRun(resolution),
      resolutionReceipt: toolResult?.result?.scopeReceiptId ?? null,
      storeReadback: summarizeStoreState(after), finalReply: resolution.final.text,
      interpretation: "Scripted arguments deliberately exercise the expected mixed choice; this is not Live semantic evidence.",
      storeBefore: summarizeStoreState(before) });
  } finally {
    await demo.cleanup();
  }
}

async function runPartialRuntimeCase() {
  const demo = await startScopedScenario("partial", "partial-out-of-scope");
  try {
    const { session, intake } = await beginScopedExpenseIntake(demo);
    const answer = "全部係預算";
    const resolution = await runIntent(demo, session, answer);
    const after = await readPlatformState(demo, session);
    const saved = after.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
    const scopeResult = resolution.toolResults.findLast((item) => item.capabilityId === "cashflow.resolve_expense_purpose_scope")?.result;
    assert.equal(saved.length, 1);
    assert.equal(after.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length, 2);
    assert.ok(scopeResult?.rejected?.some((item) => item.captureId === "monthly-cashflow-capture-outside-scope"));
    assert.match(resolution.final.text, /部分項目已保存/u);
    report.cases.push({ id: "G03-S2-RUNTIME-PARTIAL-OUT-OF-SCOPE", modelKind: "scripted synthetic adapter; execution contract only",
      source: "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。", answer,
      expected: { savedCount: 1, unresolvedCount: 2, outOfScopeRejected: true, truthfulPartialReply: true },
      intakeRun: summarizeRun(intake), resolutionRun: summarizeRun(resolution),
      storeReadback: summarizeStoreState(after), finalReply: resolution.final.text });
  } finally {
    await demo.cleanup();
  }
}

async function runCurrencyOnlyRuntimeCase() {
  const demo = await startScopedScenario("currency-only", "currency-only");
  try {
    const source = "每月家庭開支：租樓 27,400，家用 8,260，交通 3,180。";
    const { session, intake } = await beginScopedExpenseIntake(demo, source);
    const currencyAnswer = await runIntent(demo, session, "全部係港幣");
    const afterCurrency = await readPlatformState(demo, session);
    assert.equal(afterCurrency.planning.monthlyCashflowRecords.length, 0);
    assert.ok(afterCurrency.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending")
      .every((item) => item.currency === "HKD"));
    assert.match(currencyAnswer.final.text, /預算還是已發生的實際開支/u, JSON.stringify(summarizeRun(currencyAnswer), null, 2));
    const scopeAfterCurrency = afterCurrency.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.status === "open");
    assert.ok(scopeAfterCurrency?.questionMessageIds.length >= 2);
    const purposeAnswer = await runIntent(demo, session, "全部係預算");
    const afterPurpose = await readPlatformState(demo, session);
    const records = afterPurpose.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
    assert.equal(records.length, 3);
    assert.ok(records.every((item) => item.recordKind === "budget" && item.currency === "HKD"));
    report.cases.push({ id: "G03-S2-RUNTIME-CURRENCY-ONLY-THEN-BUDGET", modelKind: "scripted synthetic adapter; execution contract only",
      source, currencyAnswerText: "全部係港幣", purposeAnswerText: "全部係預算",
      expected: { afterCurrencyRecordCount: 0, afterCurrency: "HKD", purposeStillOpenAfterCurrency: true, finalBudgetCount: 3 },
      intakeRun: summarizeRun(intake), currencyRun: summarizeRun(currencyAnswer), purposeRun: summarizeRun(purposeAnswer),
      afterCurrency: summarizeStoreState(afterCurrency), storeReadback: summarizeStoreState(afterPurpose),
      finalReply: purposeAnswer.final.text });
  } finally {
    await demo.cleanup();
  }
}

async function runAmbiguousRuntimeCase() {
  const demo = await startScopedScenario("ambiguous", "ambiguous");
  try {
    const { session, intake } = await beginScopedExpenseIntake(demo);
    const answer = "大概都係啦";
    const clarification = await runIntent(demo, session, answer);
    const state = await readPlatformState(demo, session);
    const scope = state.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.status === "open");
    assert.equal(state.planning.monthlyCashflowRecords.length, 0);
    assert.equal(state.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length, 3);
    assert.ok(scope?.questionMessageIds.length >= 2);
    assert.match(clarification.final.text, /預算，還是記錄已發生的實際開支/u);
    report.cases.push({ id: "G03-S2-RUNTIME-AMBIGUOUS-ANSWER", modelKind: "scripted synthetic adapter; question-link contract only",
      source: "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。", answer,
      expected: { recordsWritten: 0, pendingCount: 3, followupBoundToSameScope: true },
      intakeRun: summarizeRun(intake), clarificationRun: summarizeRun(clarification),
      storeReadback: summarizeStoreState(state), finalReply: clarification.final.text });
  } finally {
    await demo.cleanup();
  }
}

async function runRefusalRuntimeCase() {
  const demo = await startScopedScenario("refusal", "refusal");
  try {
    const { session, intake } = await beginScopedExpenseIntake(demo);
    const answer = "我未想好，遲啲先分類";
    const refusal = await runIntent(demo, session, answer);
    const state = await readPlatformState(demo, session);
    assert.equal(state.planning.monthlyCashflowRecords.length, 0);
    assert.equal(state.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length, 3);
    assert.match(refusal.final.text, /不會替你分類/u);
    assert.equal(refusal.toolResults.some((item) => item.capabilityId === "cashflow.resolve_expense_purpose_scope"), false);
    report.cases.push({ id: "G03-S2-RUNTIME-USER-REFUSAL", modelKind: "scripted synthetic adapter; no classification submitted",
      source: "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。", answer,
      expected: { recordsWritten: 0, pendingCount: 3, noPurposeWrite: true },
      intakeRun: summarizeRun(intake), refusalRun: summarizeRun(refusal),
      storeReadback: summarizeStoreState(state), finalReply: refusal.final.text });
  } finally {
    await demo.cleanup();
  }
}

async function runStaleQuestionRuntimeCase() {
  const demo = await startScopedScenario("stale-question", "stale-question");
  try {
    const { session, intake } = await beginScopedExpenseIntake(demo);
    const topicChange = await runIntent(demo, session, "另外想問教育基金點睇？");
    assert.match(topicChange.final.text, /教育基金/u);
    const staleAnswer = await runIntent(demo, session, "全部係預算");
    const after = await readPlatformState(demo, session);
    assert.equal(after.planning.monthlyCashflowRecords.length, 0);
    assert.match(staleAnswer.final.text, /沒有保存資料/u);
    const rejected = staleAnswer.toolResults.findLast((item) => item.capabilityId === "cashflow.resolve_expense_purpose_scope");
    assert.equal(rejected?.status, "conflict");
    report.cases.push({ id: "G03-S2-RUNTIME-STALE-QUESTION-AFTER-TOPIC-SWITCH", modelKind: "scripted synthetic adapter; platform must reject stale authority",
      source: "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。",
      topicChangeText: "另外想問教育基金點睇？", staleAnswerText: "全部係預算",
      expected: { interveningAssistantReply: true, recordsWritten: 0, staleScopeRejected: true },
      intakeRun: summarizeRun(intake), topicChangeRun: summarizeRun(topicChange), staleAnswerRun: summarizeRun(staleAnswer),
      storeReadback: summarizeStoreState(after), finalReply: staleAnswer.final.text });
  } finally {
    await demo.cleanup();
  }
}

async function runMonthlyCadenceAliasRuntimeCase() {
  const demo = await startScopedScenario("monthly-cadence-alias", "source-capture-diagnostic");
  try {
    const session = await readSession(demo);
    const source = "另一組合成月度開支（新增項目，不要更改先前已保存資料）：會所費 HKD 900、學校雜費 HKD 4,600、交通費 HKD 2,100。";
    const intake = await runIntent(demo, session, source);
    const state = await readPlatformState(demo, session);
    const captures = state.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending");
    assert.deepEqual(captures.map(({ label, amountMinor, currency }) => [label, amountMinor, currency]), [
      ["會所費", "90000", "HKD"], ["學校雜費", "460000", "HKD"], ["交通費", "210000", "HKD"]
    ]);
    assert.equal(state.planning.monthlyCashflowRecords.length, 0, "captured source facts remain pending until purpose is clarified");
    assert.equal(state.planning.pendingMonthlyCashflowClarificationScopes[0]?.status, "open");
    assert.match(intake.final.text, /預算還是已發生的實際開支/u);
    const captureResult = intake.toolResults.findLast((item) => item.capabilityId === "cashflow.capture_pending_expenses");
    assert.equal(captureResult?.result?.status, "saved", JSON.stringify(captureResult));
    report.cases.push({
      id: "G03-S2-RUNTIME-MONTHLY-CADENCE-ALIAS",
      modelKind: "scripted synthetic adapter; validates capability and Runtime/HTTP persistence, not provider semantics",
      userSource: source,
      expected: { captures: 3, labels: ["會所費", "學校雜費", "交通費"], monthlyCashflowRecords: 0, asksPurposeQuestion: true },
      runtimeRun: summarizeRun(intake),
      storeReadback: summarizeStoreState(state),
      actual: { captures: captures.length, monthlyCashflowRecords: state.planning.monthlyCashflowRecords.length,
        finalReply: intake.final.text }
    });
  } finally {
    await demo.cleanup();
  }
}

await mkdir(evidenceDirectory, { recursive: true });
await runAllBudgetRestartBackupCase();
await runMultiScopeWrongQuestionCase();
await runTwoAskedScopesWrongSelectionCase();
await runMixedRuntimeCase();
await runPartialRuntimeCase();
await runCurrencyOnlyRuntimeCase();
await runAmbiguousRuntimeCase();
await runRefusalRuntimeCase();
await runStaleQuestionRuntimeCase();
await runMonthlyCadenceAliasRuntimeCase();
await writeFile(path.join(evidenceDirectory, "runtime-http-scripted-cases.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
process.stdout.write("PASS: scripted Runtime/HTTP scope cases; " + report.cases.length + " cases; no provider calls\n");
