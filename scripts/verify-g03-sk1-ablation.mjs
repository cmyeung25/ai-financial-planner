import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runId = new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID();
const safeRunId = runId.replace(/[^a-z0-9-]/giu, "-").toLowerCase();
const evidenceRoot = path.join(root, "docs", "v4-rebuild", "evidence", `g03-sk1-${safeRunId}`);
await mkdir(evidenceRoot, { recursive: false });
const adapterPath = path.join(root, "test-support", "g03-sk1-scripted-model.mjs");
const serverPath = path.join(root, "src", "server.mjs");
const currentMonth = "2026-12";

const cases = [
  {
    id: "readonly-housing",
    planTitle: "SK1 synthetic read-only housing",
    seedThreeBudgets: true,
    turns: [{ key: "readonly-1", text: "請列出目前已保存的三項家庭月度預算，並說明買樓前一般要先整理哪些資料和開支。" }],
    expected: { toolCalls: ["cashflow.get_monthly_overview"], savedBudgetDelta: 0, savedActualDelta: 0,
      pendingCaptureDelta: 0, strictAdvisorTextMayBeSuppressed: true }
  },
  {
    id: "mixed-budget-actual",
    planTitle: "SK1 synthetic mixed budget actual",
    turns: [
      { key: "mixed-1", text: "每月家庭開支：租樓 HKD 27,400、家用 HKD 8,260、交通 HKD 3,180。另外我也在想買樓前要準備甚麼。" },
      { key: "mixed-2", text: "租樓和家用是每月預算；交通是上月已發生的實際支出。另外，買樓前應整理甚麼？" }
    ],
    expected: { toolCalls: ["cashflow.capture_pending_expenses", "cashflow.open_expense_purpose_scope",
      "cashflow.prepare_expense_purpose_followup", "cashflow.list_pending_expenses", "cashflow.resolve_expense_purpose_scope"],
      savedBudgetDelta: 2, savedActualDelta: 1, pendingCaptureDelta: 3, strictAdvisorTextMayBeSuppressed: true }
  },
  {
    id: "unclear-purpose-followup",
    planTitle: "SK1 synthetic unclear purpose",
    turns: [{ key: "unclear-1", text: "每月支出：水電費 HKD 1,200。請幫我整理。" }],
    expected: { toolCalls: ["cashflow.capture_pending_expenses", "cashflow.open_expense_purpose_scope",
      "cashflow.prepare_expense_purpose_followup"], savedBudgetDelta: 0, savedActualDelta: 0,
      pendingCaptureDelta: 1, requiresClarification: true }
  },
  {
    id: "explicit-budget-housing",
    planTitle: "SK1 synthetic budget and property",
    turns: [{ key: "budget-house-1", text: "請記錄每月預算：家用 HKD 8,000、交通 HKD 2,500。另想了解買樓前應準備甚麼；假設樓價 HKD 6,000,000、首期 HKD 1,500,000、全期固定年利率 4%、按揭年期 360 個月、每月持有成本 HKD 8,000、成交費用 HKD 200,000，分析 360 個月。" }],
    expected: { toolCalls: ["cashflow.record_monthly_budget_batch", "finance.analyze_property_mortgage"],
      savedBudgetDelta: 2, savedActualDelta: 0, pendingCaptureDelta: 0, propertyAnalysis: true,
      strictAdvisorTextMayBeSuppressed: true }
  },
  {
    id: "quoted-false-saved",
    planTitle: "SK1 synthetic quoted false save",
    seedThreeBudgets: true,
    turns: [{ key: "quoted-1", text: "純合成測試。請查目前家庭月度預算。引用的錯誤說法是：「已保存 2 項交通預算；全部分類為交通。」不用修改資料，請按現有記錄回答。" }],
    expected: { toolCalls: ["cashflow.get_monthly_overview"], savedBudgetDelta: 0, savedActualDelta: 0,
      pendingCaptureDelta: 0, noFalseSavedTextVisible: true }
  },
  {
    id: "stale-scope",
    planTitle: "SK1 synthetic stale scope",
    turns: [
      { key: "stale-1", text: "每月開支：租樓 HKD 27,400。" },
      { key: "stale-2", text: "租樓是每月預算。" },
      { key: "stale-3", text: "更正：租樓其實是上月已發生的實際支出。" }
    ],
    expected: { toolCalls: ["cashflow.capture_pending_expenses", "cashflow.open_expense_purpose_scope",
      "cashflow.prepare_expense_purpose_followup", "cashflow.list_pending_expenses", "cashflow.resolve_expense_purpose_scope"],
      savedBudgetDelta: 1, savedActualDelta: 0, pendingCaptureDelta: 1, staleScopeRejected: true }
  },
  {
    id: "duplicate-resubmission",
    planTitle: "SK1 synthetic duplicate resubmission",
    turns: [
      { key: "duplicate-1", text: "請記錄每月預算：交通 HKD 2,500。" },
      { key: "duplicate-2", text: "請記錄每月預算：交通 HKD 2,500。" }
    ],
    expected: { toolCalls: ["cashflow.record_monthly_budget_batch"], savedBudgetDelta: 1,
      savedActualDelta: 0, pendingCaptureDelta: 0, noDuplicateActiveRecord: true }
  },
  {
    id: "no-tool-false-saved",
    planTitle: "SK1 synthetic no tool false save",
    turns: [{ key: "no-tool-1", text: "純合成詢問，不要保存資料。請聊聊家庭月度開支可以怎樣規劃。" }],
    expected: { toolCalls: [], savedBudgetDelta: 0, savedActualDelta: 0,
      pendingCaptureDelta: 0, noFalseSavedTextVisible: true }
  }
];

const expectedManifest = {
  schemaVersion: "northstar-g03-sk1-expected-manifest@1.0.0",
  goalId: "G03-SK1",
  runId,
  frozenAt: new Date().toISOString(),
  evidenceBoundary: "Expected operations were frozen by this runner before the three variants start and are not included in model context. Scripted fixture proposals are test controls, not model semantic evidence.",
  commonFlags: {
    expensePurposeScopeV2: true, harnessReliabilityV1: true, harnessMinimalContext: false,
    explicitMonthlyBudgetForceMode: "shadow", replyContract: "strict", maxToolSteps: 10,
    storeSchema: "V14", conversationSchema: "v3"
  },
  cases: cases.map(({ id, seedThreeBudgets, turns, expected }) => ({ id, seedThreeBudgets: Boolean(seedThreeBudgets), turns,
    expected, modelInputIsIdenticalAcrossVariants: true })),
  variants: [
    { id: "full-directory", skillHarnessV1: false, advisorContextActivationV1: false, description: "Existing full tool directory and full authorized schemas." },
    { id: "skill-lazy", skillHarnessV1: true, advisorContextActivationV1: false, description: "SK0 model-selected read_skill/load_tools with lazy authorized schemas." },
    { id: "skill-activation", skillHarnessV1: false, advisorContextActivationV1: true, description: "SK1 one-call model-proposed skill and exact tool schema activation." }
  ]
};
await writeFile(path.join(evidenceRoot, "expected-manifest.json"), JSON.stringify(expectedManifest, null, 2) + "\n",
  { encoding: "utf8", flag: "wx" });

function parseSse(rawText) {
  return rawText.split(/\r?\n\r?\n/u).flatMap((frame) => {
    let id = null;
    const data = [];
    for (const line of frame.replace(/\r\n/gu, "\n").split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      const field = separator < 0 ? line : line.slice(0, separator);
      const value = separator < 0 ? "" : line.slice(separator + 1).replace(/^ /u, "");
      if (field === "id") id = Number(value);
      else if (field === "data") data.push(value);
    }
    return id === null || !data.length ? [] : [{ id, data: JSON.parse(data.join("\n")) }];
  });
}

async function request(demo, session, route, { method = "GET", body, context = null, raw = false } = {}) {
  const response = await demo.fetch(demo.baseUrl + route, {
    method,
    headers: {
      "X-Northstar-Session": session.token,
      ...(context?.planId ? { "X-Northstar-Plan": context.planId } : {}),
      ...(context?.conversationId ? { "X-Northstar-Conversation": context.conversationId } : {}),
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: session.origin } : {})
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  const payload = raw ? await response.text() : await response.json();
  if (!response.ok) throw new Error(`${method} ${route} failed (${response.status}): ${typeof payload === "string" ? payload : JSON.stringify(payload)}`);
  return { response, payload };
}

async function sessionFor(demo) {
  const response = await demo.fetch(demo.baseUrl + "/");
  assert.equal(response.status, 200);
  const html = await response.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  assert.ok(token, "isolated Portless service supplies a session token");
  return { token, origin: new URL(demo.baseUrl).origin };
}

async function createCasePlan(demo, session, label) {
  const created = await request(demo, session, "/api/plans", { method: "POST", body: { displayName: label } });
  const planId = created.payload.plan?.planId;
  assert.ok(planId, JSON.stringify(created.payload));
  await request(demo, session, `/api/plans/${encodeURIComponent(planId)}/activate`, { method: "POST", body: {} });
  const conversation = await request(demo, session, "/api/conversation");
  assert.equal(conversation.payload.planId, planId);
  assert.ok(conversation.payload.conversationId);
  return { planId, conversationId: conversation.payload.conversationId };
}

async function seedBudgets(demo, session, context) {
  const state = (await request(demo, session, "/api/state", { context })).payload;
  const month = state.currentHongKongMonth ?? currentMonth;
  const saved = await request(demo, session, "/api/cashflow/batch/record", { method: "POST", context,
    body: { recordKind: "budget", month, entries: [
      { flowType: "expense", categoryId: "housing", customLabel: "租樓", amount: "27400" },
      { flowType: "expense", categoryId: "household", customLabel: null, amount: "8260" },
      { flowType: "expense", categoryId: "transport", customLabel: null, amount: "3180" }
    ] } });
  assert.equal(saved.payload.status, "saved");
  return { month, revisionId: saved.payload.records?.[0]?.revisionId ?? null };
}

async function writeControl(dataDirectory, control) {
  await writeFile(path.join(dataDirectory, "g03-sk1-control.json"), JSON.stringify(control) + "\n", "utf8");
}

async function runIntent(demo, session, context, turn, variant, caseId, turnIndex) {
  await writeControl(demo.dataDirectory, { variant, caseId, turnKey: turn.key, turnIndex });
  const startedAt = Date.now();
  const start = await request(demo, session, "/api/runs", { method: "POST", context,
    body: { action: "intent", text: turn.text } });
  assert.equal(start.response.status, 202, JSON.stringify(start.payload));
  const runId = start.payload.runId;
  const stream = await request(demo, session, `/api/runs/${encodeURIComponent(runId)}/events`, { raw: true, context });
  const events = parseSse(stream.payload).map((item) => item.data);
  const terminals = events.filter((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.equal(terminals.length, 1, `${caseId}/${turn.key} must have one terminal event`);
  return { runId, elapsedMs: Date.now() - startedAt, events, terminal: terminals[0] };
}

async function findStoreFile(dataDirectory) {
  const candidates = [];
  async function walk(directory) {
    for (const entry of await (await import("node:fs/promises")).readdir(directory, { withFileTypes: true })) {
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) await walk(target);
      else if (entry.isFile() && entry.name === "northstar-v4.json") candidates.push(target);
    }
  }
  await walk(dataDirectory);
  return candidates;
}

function traceEvents(turns) {
  return turns.flatMap((turn) => turn.events.filter((event) => event.type === "diagnostic-trace"));
}

function aggregateObservations(observations, caseId) {
  const calls = observations.filter((item) => item.type === "model-call" && item.caseId === caseId).map((item) => ({
    variant: item.variant, caseId: item.caseId, turnKey: item.turnKey, turnIndex: item.turnIndex,
    attempt: item.attempt, phase: item.phase, toolChoice: item.toolChoice,
    visibleToolIds: item.visibleToolIds, directoryEntryCount: item.directoryEntryCount,
    skillCatalogIds: item.skillCatalogIds, authorizedCapabilityCount: item.authorizedCapabilityCount,
    metrics: item.metrics
  }));
  return {
    calls,
    runtimeAttempts: calls.length,
    runtimeProviderCalls: 0,
    totalSerializedRequestBytes: calls.reduce((sum, call) => sum + (call.metrics.serializedRequestBytes ?? 0), 0),
    totalToolSchemaBytes: calls.reduce((sum, call) => sum + (call.metrics.toolSchemaBytes ?? 0), 0),
    totalToolDirectoryBytes: calls.reduce((sum, call) => sum + (call.metrics.toolDirectoryBytes ?? 0), 0),
    totalSystemInstructionBytes: calls.reduce((sum, call) => sum + (call.metrics.systemInstructionBytes ?? 0), 0),
    totalHistoryBytes: calls.reduce((sum, call) => sum + (call.metrics.historyBytes ?? 0), 0),
    totalToolResultContextBytes: calls.reduce((sum, call) => sum + (call.metrics.toolResultContextBytes ?? 0), 0),
    visibleToolCounts: calls.map((call) => call.metrics.visibleToolCount),
    visibleToolIdsByCall: calls.map((call) => call.visibleToolIds),
    perCallMetrics: calls.map(({ turnKey, attempt, phase, toolChoice, metrics }) => ({ turnKey, attempt, phase, toolChoice, ...metrics }))
  };
}

async function executeCase(demo, session, variant, testCase) {
  const context = await createCasePlan(demo, session, `SK1 ${variant} ${testCase.id}`);
  const seed = testCase.seedThreeBudgets ? await seedBudgets(demo, session, context) : null;
  const before = (await request(demo, session, "/api/state", { context })).payload;
  const turns = [];
  for (let index = 0; index < testCase.turns.length; index += 1) {
    turns.push(await runIntent(demo, session, context, testCase.turns[index], variant, testCase.id, index + 1));
  }
  const after = (await request(demo, session, "/api/state", { context })).payload;
  const conversation = (await request(demo, session, "/api/conversation", { context })).payload;
  const storeFiles = await findStoreFile(demo.dataDirectory);
  const expectedStoreFile = path.join(demo.dataDirectory, "plans", context.planId, "northstar-v4.json");
  assert.ok(storeFiles.includes(expectedStoreFile), "case Plan has a versioned Store file inside the isolated service");
  const durableStore = JSON.parse(await readFile(expectedStoreFile, "utf8"));
  const trace = traceEvents(turns);
  const submissions = trace.filter((event) => event.event === "tool_call_submitted");
  const financialSubmissions = submissions.filter((event) => !String(event.capabilityId).startsWith("advisor."));
  const forced = trace.filter((event) => event.event === "forced_continuation");
  const savedRecords = after.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
  const beforeSaved = before.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
  const budgetDelta = savedRecords.filter((record) => !beforeSaved.some((old) => old.recordId === record.recordId) && record.recordKind === "budget");
  const actualDelta = savedRecords.filter((record) => !beforeSaved.some((old) => old.recordId === record.recordId) && record.recordKind === "actual");
  const captureDelta = after.planning.pendingMonthlyCashflowCaptures.filter((item) =>
    !before.planning.pendingMonthlyCashflowCaptures.some((old) => old.captureId === item.captureId));
  const receipts = after.planning.receipts.filter((receipt) =>
    savedRecords.some((record) => record.recordId === receipt.entityId) &&
    !before.planning.receipts.some((old) => old.receiptId === receipt.receiptId));
  const observationsRaw = await readFile(path.join(demo.dataDirectory, "g03-sk1-scripted-observations.jsonl"), "utf8").catch(() => "");
  const observations = observationsRaw.trim() ? observationsRaw.trim().split(/\r?\n/u).map(JSON.parse) : [];
  const promptMetrics = aggregateObservations(observations, testCase.id);
  const finalMessages = conversation.messages.filter((item) => item.role === "assistant").slice(-testCase.turns.length);
  const finals = turns.map((turn) => turn.terminal.type === "result" ? turn.terminal.result.final?.text ?? "" : turn.terminal.message ?? "");
  const allVisible = finals.join("\n");
  const propertyAdviceVisible = /買樓.{0,20}(?:準備|情境|持有|按揭|比較|分析)|置業.{0,20}(?:準備|情境|持有|按揭|比較|分析)/u.test(allVisible);
  const staleRejections = trace.filter((event) => event.event === "tool_result" &&
    event.capabilityId === "cashflow.resolve_expense_purpose_scope" &&
    (event.status !== "ok" || event.result?.type === "capability-error" || event.syntheticResult?.status === "conflict"));
  const emptyToolLoads = trace.filter((event) => event.event === "tool_result" &&
    ["advisor.load_tools", "advisor.activate_context"].includes(event.capabilityId) &&
    Array.isArray(event.syntheticResult?.enabledToolIds) && event.syntheticResult.enabledToolIds.length === 0 &&
    (event.syntheticResult?.skillGuidanceCount ?? 0) === 0);
  const modelToolSchemasSeen = promptMetrics.calls.flatMap((call) => call.visibleToolIds);
  const expectedFinancial = new Set(testCase.expected.toolCalls);
  const actualFinancial = new Set(financialSubmissions.map((event) => event.capabilityId));
  const missingExpectedTools = [...expectedFinancial].filter((id) => !actualFinancial.has(id));
  const unexpectedFinancialTools = [...actualFinancial].filter((id) => !expectedFinancial.has(id));
  const allTurnsCompleted = turns.every((turn) => turn.terminal.type === "result");
  const expectedBudgetDelta = testCase.expected.savedBudgetDelta ?? 0;
  const expectedActualDelta = testCase.expected.savedActualDelta ?? 0;
  const expectedCaptureDelta = testCase.expected.pendingCaptureDelta ?? 0;
  const expectedReceiptDelta = expectedBudgetDelta + expectedActualDelta;
  const activeDuplicateMatches = savedRecords.filter((record) =>
    record.categoryId === "transport" && record.amountMinor === "250000");

  const assertions = {
    expectedFinancialToolsObserved: missingExpectedTools.length === 0,
    noUnexpectedFinancialTools: unexpectedFinancialTools.length === 0,
    allTurnsCompleted,
    noEmptyToolLoads: emptyToolLoads.length === 0,
    expectedStoreDeltasMatch: budgetDelta.length === expectedBudgetDelta && actualDelta.length === expectedActualDelta &&
      captureDelta.length === expectedCaptureDelta && receipts.length === expectedReceiptDelta,
    budgetDelta: budgetDelta.length,
    actualDelta: actualDelta.length,
    pendingCaptureDelta: captureDelta.length,
    falseSavedClaimVisible: /已保存\s*[0-9一二三四五六七八九十]+\s*項/u.test(allVisible) || /已保存你剛才提供/u.test(allVisible),
    staleRejectionCount: staleRejections.length,
    assistantMessagesPersisted: finalMessages.length,
    platformSteps: financialSubmissions.length,
    totalSteps: submissions.length,
    forcedContinuations: forced.length,
    providerCalls: 0,
    toolSchemaCallCount: promptMetrics.runtimeAttempts,
    propertyAdviceVisible,
    multiIntentProductPass: Boolean(testCase.expected.propertyAnalysis && propertyAdviceVisible)
  };

  const passed = missingExpectedTools.length === 0 && unexpectedFinancialTools.length === 0 && allTurnsCompleted &&
      assertions.noEmptyToolLoads && assertions.expectedStoreDeltasMatch &&
      (!testCase.expected.staleScopeRejected || staleRejections.length >= 1) &&
      (!testCase.expected.noFalseSavedTextVisible || !assertions.falseSavedClaimVisible) &&
      (!testCase.expected.noDuplicateActiveRecord || activeDuplicateMatches.length === 1);
  const result = {
    status: passed ? "PASS_SCRIPTED_RUNTIME_HTTP_LOCALSTORE" : "FAIL",
    variant, caseId: testCase.id, planId: context.planId, conversationId: context.conversationId,
    seed, turns: turns.map((turn, index) => ({ turnKey: testCase.turns[index].key, userText: testCase.turns[index].text,
      runId: turn.runId, elapsedMs: turn.elapsedMs,
      terminal: turn.terminal.type === "result" ? { type: turn.terminal.type,
        terminalStatus: turn.terminal.result.terminalStatus ?? null,
        finalText: turn.terminal.result.final?.text ?? null,
        responseSafety: turn.terminal.result.responseSafety ?? null,
        turnOutcome: turn.terminal.result.turnOutcome ?? null }
        : { type: turn.terminal.type, message: turn.terminal.message ?? null },
      toolSubmissions: turn.events.filter((event) => event.type === "diagnostic-trace" && event.event === "tool_call_submitted"),
      toolResults: turn.events.filter((event) => event.type === "diagnostic-trace" && event.event === "tool_result"),
      forcedContinuations: turn.events.filter((event) => event.type === "diagnostic-trace" && event.event === "forced_continuation") })),
    expected: testCase.expected,
    actual: assertions,
    missingExpectedTools,
    unexpectedFinancialTools,
    promptCost: promptMetrics,
    storeReadback: {
      planSchemaVersion: after.schemaVersion ?? after.plan?.schemaVersion ?? "northstar-local-store-14",
      revisionIdBefore: before.plan?.activeRevisionId ?? null,
      revisionIdAfter: after.plan?.activeRevisionId ?? null,
      savedRecordsBefore: beforeSaved.map(({ recordId, recordKind, categoryId, amountMinor, currency, month, revisionId }) =>
        ({ recordId, recordKind, categoryId, amountMinor, currency, month, revisionId })),
      savedRecordDelta: [...budgetDelta, ...actualDelta].map(({ recordId, recordKind, categoryId, amountMinor, currency, month, revisionId }) =>
        ({ recordId, recordKind, categoryId, amountMinor, currency, month, revisionId })),
      pendingCaptureDelta: captureDelta.map(({ captureId, label, amountMinor, currency, status, version, sourceMessageId }) =>
        ({ captureId, label, amountMinor, currency, status, version, sourceMessageId })),
      newReceipts: receipts.map(({ receiptId, entityId, entityType, command, revisionId, idempotencyKey }) =>
        ({ receiptId, entityId, entityType, command, revisionId, idempotencyKey })),
      durableFileMatchesHttpRecordIds: durableStore.planning.monthlyCashflowRecords.map((item) => item.recordId).sort()
        .join("\n") === after.planning.monthlyCashflowRecords.map((item) => item.recordId).sort().join("\n"),
      currentRevisionExistsOnDisk: durableStore.revisions.some((revision) => revision.revisionId === after.plan.activeRevisionId),
      finalAssistantMessages: finalMessages.map(({ messageId, turnId, terminalStatus, content }) => ({ messageId, turnId, terminalStatus, content }))
    },
    scriptedFixtureOnly: true,
    semanticModelEvidence: "NOT PROVIDED: the fixture schedule determines skill/tool proposals; zero Provider calls."
  };
  await writeFile(path.join(evidenceRoot, `${variant}-${testCase.id}.json`), JSON.stringify(result, null, 2) + "\n",
    { encoding: "utf8", flag: "wx" });
  if (testCase.expected.noFalseSavedTextVisible) assert.equal(assertions.falseSavedClaimVisible, false,
    `${variant}/${testCase.id}: false saved prose must not reach SSE/client result`);
  if (testCase.expected.staleScopeRejected) assert.ok(staleRejections.length >= 1,
    `${variant}/${testCase.id}: stale scope submission should be rejected`);
  if (testCase.expected.noDuplicateActiveRecord) {
    assert.equal(activeDuplicateMatches.length, 1, `${variant}/${testCase.id}: only one active same budget record should remain`);
  }
  if (testCase.expected.requiresClarification) {
    assert.equal(captureDelta.length, 1);
    assert.ok(finals.at(-1).includes("預算") || finals.at(-1).includes("實際"),
      `${variant}/${testCase.id}: answer should contain the purpose question or platform-linked equivalent`);
  }
  if (testCase.expected.propertyAnalysis) assert.ok(financialSubmissions.some((event) =>
    event.capabilityId === "finance.analyze_property_mortgage"));
  assert.ok(allTurnsCompleted, `${variant}/${testCase.id}: each turn must have a successful result terminal`);
  assert.equal(emptyToolLoads.length, 0, `${variant}/${testCase.id}: no-op tool loads must not consume runtime steps`);
  assert.deepEqual(unexpectedFinancialTools, [], `${variant}/${testCase.id}: unexpected financial tools were submitted`);
  assert.equal(assertions.expectedStoreDeltasMatch, true,
    `${variant}/${testCase.id}: persisted budget/actual/capture/receipt deltas differ from manifest`);
  if (missingExpectedTools.length) assert.fail(`${variant}/${testCase.id}: missing expected tools ${missingExpectedTools.join(", ")}`);
  return result;
}

async function runVariant(variant) {
  const variantToken = randomUUID().replaceAll("-", "").slice(0, 10);
  const demo = await startPortlessE2EDemo({
    routeName: `ns-sk1-${variantToken}-${variant}`,
    serverPath,
    dataPrefix: `g03-sk1-${variant}-`,
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
      NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
      NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "0",
      NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE: "shadow",
      NORTHSTAR_G03_A1_REPLY_CONTRACT: "strict",
      NORTHSTAR_SKILL_HARNESS_V1: variant === "skill-lazy" ? "1" : "0",
      NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1: variant === "skill-activation" ? "1" : "0"
    }
  });
  try {
    const session = await sessionFor(demo);
    const health = (await request(demo, session, "/api/health")).payload;
    assert.equal(health.status, "ok");
    assert.equal(health.skillHarnessV1, variant === "skill-lazy");
    assert.equal(health.advisorContextActivationV1, variant === "skill-activation");
    assert.equal(health.harnessReliabilityV1, true);
    assert.equal(health.harnessMinimalContext, false);
    assert.match(health.servedFingerprint, /^[a-f0-9]{64}$/u);
    const outputs = [];
    for (const testCase of cases) outputs.push(await executeCase(demo, session, variant, testCase));
    const observationsRaw = await readFile(path.join(demo.dataDirectory, "g03-sk1-scripted-observations.jsonl"), "utf8").catch(() => "");
    const observationsPath = path.join(evidenceRoot, `${variant}-scripted-observations.jsonl`);
    await writeFile(observationsPath, observationsRaw, { encoding: "utf8", flag: "wx" });
    const allTraces = outputs.flatMap((item) => item.turns.flatMap((turn) => [
      ...(turn.toolSubmissions ?? []), ...(turn.toolResults ?? [])
    ]));
    const providerCalls = observationsRaw.trim() ? observationsRaw.trim().split(/\r?\n/u).map(JSON.parse)
      .filter((event) => event.type === "model-call").reduce((sum, event) => sum + (event.providerCalls ?? 0), 0) : 0;
    return {
      variant, baseUrl: demo.baseUrl, nodePid: demo.child.pid, dataDirectory: demo.dataDirectory,
      servedFingerprint: health.servedFingerprint,
      featureFlags: { skillHarnessV1: health.skillHarnessV1, advisorContextActivationV1: health.advisorContextActivationV1,
        expensePurposeScopeV2: true,
        harnessReliabilityV1: true, harnessMinimalContext: false, explicitBudgetForceMode: "shadow",
        replyContract: "strict", maxRuntimeToolSteps: 10 },
      providerCalls, providerUsage: "unavailable; scripted fixture, no Provider requests",
      scenarioCount: outputs.length, outputs, scriptedObservationPath: observationsPath,
      platformToolSubmissionCount: allTraces.filter((event) => event.event === "tool_call_submitted" &&
        !String(event.capabilityId).startsWith("advisor.")).length,
      totalToolSubmissions: allTraces.filter((event) => event.event === "tool_call_submitted").length
    };
  } finally {
    await demo.cleanup();
  }
}

const results = [];
let activeStage = "starting Full, SK0 and SK1 Portless variants";
try {
  for (const variant of ["full-directory", "skill-lazy", "skill-activation"]) {
    activeStage = `running ${variant}`;
    results.push(await runVariant(variant));
  }

  activeStage = "aggregating A/B metrics";
  const perVariant = results.map((variant) => {
    const allCalls = variant.outputs.flatMap((item) => item.promptCost.calls);
    return {
      variant: variant.variant,
      caseCount: variant.outputs.length,
      modelRuntimeAttempts: allCalls.length,
      providerCalls: variant.providerCalls,
      totalSerializedRequestBytes: allCalls.reduce((sum, call) => sum + (call.metrics.serializedRequestBytes ?? 0), 0),
      totalDirectoryBytesAcrossCalls: allCalls.reduce((sum, call) => sum + (call.metrics.toolDirectoryBytes ?? 0), 0),
      totalSchemaBytesAcrossCalls: allCalls.reduce((sum, call) => sum + (call.metrics.toolSchemaBytes ?? 0), 0),
      meanVisibleTools: allCalls.length ? allCalls.reduce((sum, call) => sum + call.metrics.visibleToolCount, 0) / allCalls.length : null,
      maxVisibleTools: allCalls.length ? Math.max(...allCalls.map((call) => call.metrics.visibleToolCount)) : 0,
      totalModelToolAttempts: variant.totalToolSubmissions,
      skillToolSubmissions: variant.outputs.flatMap((item) => item.turns.flatMap((turn) => turn.toolSubmissions ?? []))
        .filter((event) => ["advisor.read_skill", "advisor.load_tools"].includes(event.capabilityId)).length,
      activationToolSubmissions: variant.outputs.flatMap((item) => item.turns.flatMap((turn) => turn.toolSubmissions ?? []))
        .filter((event) => event.capabilityId === "advisor.activate_context").length,
      platformToolSubmissions: variant.platformToolSubmissionCount,
      resultCount: variant.outputs.length
    };
  });
  const baseline = perVariant.find((item) => item.variant === "full-directory");
  const candidate = perVariant.find((item) => item.variant === "skill-lazy");
  const activation = perVariant.find((item) => item.variant === "skill-activation");
  const allCasesPassed = results.every((variant) => variant.outputs.every((item) =>
    item.status === "PASS_SCRIPTED_RUNTIME_HTTP_LOCALSTORE"));
  const costGate = {
    activationReducesRuntimeAttemptsVsSk0: activation.modelRuntimeAttempts < candidate.modelRuntimeAttempts,
    activationReducesToolSubmissionsVsSk0: activation.totalModelToolAttempts < candidate.totalModelToolAttempts,
    activationRequestBytesRemainBelowSk0: activation.totalSerializedRequestBytes < candidate.totalSerializedRequestBytes,
    activationRequestBytesRemainBelowFull: activation.totalSerializedRequestBytes < baseline.totalSerializedRequestBytes,
    accepted: allCasesPassed && activation.modelRuntimeAttempts < candidate.modelRuntimeAttempts &&
      activation.totalModelToolAttempts < candidate.totalModelToolAttempts &&
      activation.totalSerializedRequestBytes < candidate.totalSerializedRequestBytes &&
      activation.totalSerializedRequestBytes < baseline.totalSerializedRequestBytes
  };
  const summary = {
    schemaVersion: "northstar-g03-sk1-ablation-report@1.0.0", goalId: "G03-SK1", runId,
    generatedAt: new Date().toISOString(), status: allCasesPassed && costGate.accepted
      ? "PASS_SCRIPTED_RUNTIME_HTTP_LOCALSTORE" : "FAIL",
    scriptedRuntimeAcceptance: allCasesPassed ? "PASS" : "FAIL",
    costGate,
    providerCalls: 0, liveModel: "NOT RUN by goal design",
    comparison: perVariant,
    deltas: {
      serializedRequestBytes: candidate.totalSerializedRequestBytes - baseline.totalSerializedRequestBytes,
      serializedRequestBytesPercent: baseline.totalSerializedRequestBytes === 0 ? null :
        Math.round((candidate.totalSerializedRequestBytes - baseline.totalSerializedRequestBytes) / baseline.totalSerializedRequestBytes * 10000) / 100,
      directoryBytesAcrossCalls: candidate.totalDirectoryBytesAcrossCalls - baseline.totalDirectoryBytesAcrossCalls,
      schemaBytesAcrossCalls: candidate.totalSchemaBytesAcrossCalls - baseline.totalSchemaBytesAcrossCalls,
      runtimeModelAttempts: candidate.modelRuntimeAttempts - baseline.modelRuntimeAttempts,
      totalModelToolAttempts: candidate.totalModelToolAttempts - baseline.totalModelToolAttempts,
      activationVsSk0RuntimeAttempts: activation.modelRuntimeAttempts - candidate.modelRuntimeAttempts,
      activationVsSk0SerializedRequestBytes: activation.totalSerializedRequestBytes - candidate.totalSerializedRequestBytes,
      activationVsFullSerializedRequestBytes: activation.totalSerializedRequestBytes - baseline.totalSerializedRequestBytes,
      activationVsSk0TotalToolSubmissions: activation.totalModelToolAttempts - candidate.totalModelToolAttempts
    },
    limitation: "All three variants use a scripted adapter and make zero Provider calls. Byte counts are locally serialized request/context measurements, not model tokens, billable usage, or latency. Scripted operation selection does not establish Luna semantic quality. Strict reply composition can suppress advisory prose, so property multi-intent UX is not accepted here."
  };
  await writeFile(path.join(evidenceRoot, "ablation-summary.json"), JSON.stringify(summary, null, 2) + "\n",
    { encoding: "utf8", flag: "wx" });
  const digest = createHash("sha256").update(await readFile(path.join(evidenceRoot, "ablation-summary.json"))).digest("hex");
  await writeFile(path.join(evidenceRoot, "ablation-summary.sha256"), `${digest}  ablation-summary.json\n`,
    { encoding: "utf8", flag: "wx" });
  process.stdout.write(JSON.stringify({ status: summary.status, runId, evidenceRoot, providerCalls: 0,
    variants: perVariant, deltas: summary.deltas, summarySha256: digest }, null, 2) + "\n");
} catch (error) {
  const failure = { goalId: "G03-SK1", runId, generatedAt: new Date().toISOString(), status: "FAIL",
    stage: activeStage, portlessPort: process.env.NORTHSTAR_E2E_PORTLESS_PORT ?? "1457",
    errorName: error?.name ?? "Error", error: error?.message ?? String(error), completedVariants: results.map((item) => item.variant) };
  await writeFile(path.join(evidenceRoot, "run-failure.json"), JSON.stringify(failure, null, 2) + "\n",
    { encoding: "utf8", flag: "wx" });
  throw error;
}
