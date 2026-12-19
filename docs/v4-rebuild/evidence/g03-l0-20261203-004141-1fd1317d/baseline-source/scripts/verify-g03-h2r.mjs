import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTestEvidenceDirectory } from "./test-evidence-directory.mjs";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { directory: evidenceDirectory, runId: evidenceRunId } = await createTestEvidenceDirectory({
  projectRoot: root, suite: "g03-h2r-runtime"
});
const adapterPath = path.join(root, "test-support", "scripted-expense-purpose-model.mjs");
const QUESTION = "你列出的每項每月支出，分別是預算還是已發生的實際開支？";
const EXPENSE_CAPABILITIES = new Set([
  "cashflow.capture_pending_expenses", "cashflow.resolve_expense_purpose_scope", "cashflow.record_monthly_budget_batch"
]);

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

async function makeDemo(id, scenario) {
  return startPortlessE2EDemo({
    routeName: `northstar-v4-g03-h2r-${id}`,
    serverPath: path.join(root, "src", "server.mjs"),
    dataPrefix: `g03-h2r-${id}-`,
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
      NORTHSTAR_TEST_ADVISOR_SCENARIO: scenario,
      NORTHSTAR_TEST_ADVISOR_TRACE_FILENAME: `g03-h2r-${id}.jsonl`,
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
      NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
      NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1"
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
  return { runId: started.body.runId, events, terminal: events.findLast((event) => ["result", "error", "cancelled"].includes(event.type)) };
}

const report = {
  goalId: "G03-H2R",
  evidenceRunId,
  kind: "synthetic-runtime-http-acceptance",
  generatedAt: new Date().toISOString(),
  modelConfiguration: { intendedModelId: "gpt-6-luna", intendedEffort: "max", adapter: "scripted-expense-purpose-model", providerCalls: 0 },
  independentCases: []
};

async function isolatedCase(id, scenario, execute) {
  const result = { id, scenario, status: "FAIL", evidence: null, failure: null };
  let demo = null;
  try {
    demo = await makeDemo(id, scenario);
    const session = await sessionFor(demo);
    result.evidence = await execute(demo, session);
    result.status = "PASS";
  } catch (error) {
    result.failure = { name: error?.name ?? "Error", message: error?.message ?? String(error) };
  } finally {
    try { await demo?.cleanup(); } catch (error) {
      result.status = "FAIL";
      result.failure ??= { name: error?.name ?? "Error", message: error?.message ?? String(error), phase: "cleanup" };
    }
  }
  report.independentCases.push(result);
}

await isolatedCase("rejected-false-saved", "h1-false-saved", async (demo, session) => {
  const run = await runIntent(demo, session, "每月家庭開支：雜項金額待補。");
  assert.equal(run.terminal?.type, "result");
  const result = run.terminal.result;
  const state = (await request(demo, session, "/api/state")).body;
  const conversation = (await request(demo, session, "/api/conversation")).body;
  const assistant = conversation.messages.findLast((message) => message.role === "assistant");
  const displayed = result.final?.text ?? "";
  assert.equal(state.planning.pendingMonthlyCashflowCaptures.length, 0);
  assert.equal(state.planning.monthlyCashflowRecords.length, 0);
  assert.equal(result.turnOutcome?.items?.[0]?.status, "rejected");
  assert.equal(displayed.includes("已保存你列出的每月開支"), false);
  assert.equal(result.responseSafety?.modelTextSuppressed, true);
  assert.equal(assistant?.content, displayed);
  return { runId: run.runId, userMessageId: result.turnOutcome?.messageId, turnOutcome: result.turnOutcome,
    pendingCaptureCount: state.planning.pendingMonthlyCashflowCaptures.length,
    monthlyCashflowRecordCount: state.planning.monthlyCashflowRecords.length,
    sseFinal: displayed, persistedAssistant: assistant?.content,
    diagnosticEvents: run.events.filter((event) => event.type === "diagnostic-trace")
      .map(({ event, toolCallId, capabilityId, status, complete }) => ({ event, toolCallId, capabilityId, status, complete })) };
});

await isolatedCase("question-once-pending", "h1-question-rewrite", async (demo, session) => {
  const run = await runIntent(demo, session, "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。");
  assert.equal(run.terminal?.type, "result");
  const result = run.terminal.result;
  const state = (await request(demo, session, "/api/state")).body;
  const conversation = (await request(demo, session, "/api/conversation")).body;
  const scope = state.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.status === "open");
  assert.ok(scope);
  const questionMessage = conversation.messages.find((item) => item.messageId === scope.questionMessageIds[0]);
  assert.ok(questionMessage);
  const displayed = result.final?.text ?? "";
  assert.equal(displayed.split(QUESTION).length - 1, 1);
  assert.equal(displayed.includes("你列出的開支，打算當作每月預算"), false);
  assert.equal(questionMessage.content, displayed);
  assert.equal(result.turnOutcome?.status, "pending-captured");
  assert.equal(result.turnOutcome?.items.length, 3);
  assert.equal(state.planning.monthlyCashflowRecords.length, 0);
  assert.equal(result.responseSafety?.modelTextSuppressed, true);
  return { runId: run.runId, scopeId: scope.scopeId, questionMessageId: questionMessage.messageId,
    questionText: QUESTION, occurrenceCount: displayed.split(QUESTION).length - 1,
    captures: state.planning.pendingMonthlyCashflowCaptures.map(({ captureId, sourceMessageId, version, amountMinor, currency }) =>
      ({ captureId, sourceMessageId, version, amountMinor, currency })), outcome: result.turnOutcome,
    sseFinal: displayed, persistedAssistant: questionMessage.content };
});

await isolatedCase("no-write-incomplete", "h2r-provider-incomplete", async (demo, session) => {
  const run = await runIntent(demo, session, "幫我整理家庭財務。");
  assert.equal(run.terminal?.type, "error");
  const state = (await request(demo, session, "/api/state")).body;
  const conversation = (await request(demo, session, "/api/conversation")).body;
  const assistant = conversation.messages.findLast((message) => message.role === "assistant");
  assert.equal(state.planning.monthlyCashflowRecords.length, 0);
  assert.equal(state.planning.pendingMonthlyCashflowCaptures.length, 0);
  assert.ok(assistant);
  assert.equal(assistant.content, run.terminal.message);
  assert.match(run.terminal.message, /資料保存狀態尚未核實/u);
  assert.equal(run.terminal.message.includes("已保存"), false);
  return { runId: run.runId, terminal: run.terminal, persistedAssistant: assistant.content, store: {
    pendingCount: state.planning.pendingMonthlyCashflowCaptures.length,
    recordCount: state.planning.monthlyCashflowRecords.length },
    diagnostics: run.events.filter((event) => event.type === "diagnostic-trace")
      .map(({ event, modelCallNumber, failure }) => ({ event, modelCallNumber, failure })) };
});

await isolatedCase("pending-capture-provider-incomplete", "h2r-partial-capture-provider-incomplete", async (demo, session) => {
  const run = await runIntent(demo, session, "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260。");
  assert.equal(run.terminal?.type, "result");
  const result = run.terminal.result;
  const state = (await request(demo, session, "/api/state")).body;
  const conversation = (await request(demo, session, "/api/conversation")).body;
  const assistant = conversation.messages.findLast((message) => message.role === "assistant");
  assert.equal(result.providerIncomplete, true);
  assert.equal(result.turnOutcome?.providerIncomplete, true);
  assert.equal(result.turnOutcome?.counts?.["pending-captured"], 2);
  assert.equal(state.planning.pendingMonthlyCashflowCaptures.length, 2);
  assert.equal(state.planning.monthlyCashflowRecords.length, 0);
  assert.ok(assistant);
  assert.equal(assistant.content, result.final.text);
  assert.match(result.final.text, /AI 回覆未能完成/u);
  assert.match(result.final.text, /不納入收支計算/u);
  assert.equal(result.final.text.includes("後續整理回覆未完成"), false);
  return { runId: run.runId, outcome: result.turnOutcome, finalText: result.final.text,
    persistedAssistant: assistant.content,
    pendingCaptures: state.planning.pendingMonthlyCashflowCaptures.map(({ captureId, sourceMessageId, version, amountMinor, currency }) =>
      ({ captureId, sourceMessageId, version, amountMinor, currency })), records: state.planning.monthlyCashflowRecords };
});

await isolatedCase("classified-saved-positive", "h2r-classified-success", async (demo, session) => {
  const first = await runIntent(demo, session, "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。");
  assert.equal(first.terminal?.type, "result");
  const second = await runIntent(demo, session, "全部係預算。");
  assert.equal(second.terminal?.type, "result");
  const result = second.terminal.result;
  const state = (await request(demo, session, "/api/state")).body;
  const conversation = (await request(demo, session, "/api/conversation")).body;
  const assistant = conversation.messages.findLast((message) => message.role === "assistant");
  assert.equal(result.turnOutcome?.complete, true, JSON.stringify({ terminal: second.terminal,
    turnOutcome: result.turnOutcome, records: state.planning.monthlyCashflowRecords,
    receipts: state.planning.receipts, diagnostics: second.events.filter((event) => event.type === "diagnostic-trace") }));
  assert.equal(result.turnOutcome?.counts?.["classified-saved"], 3);
  assert.equal(result.turnOutcome.items.every((item) => item.recordId && item.receiptId && item.revisionId && item.readbackVerified), true);
  assert.equal(state.planning.monthlyCashflowRecords.filter((item) => item.status === "saved" && item.recordKind === "budget").length, 3);
  assert.equal(assistant.content, result.final.text);
  assert.equal(result.responseSafety?.modelTextSuppressed, true);
  assert.equal(result.final.text.includes("已保存 3 項分類每月預算"), false);
  return { firstRunId: first.runId, secondRunId: second.runId, outcome: result.turnOutcome,
    records: state.planning.monthlyCashflowRecords.map(({ recordId, status, recordKind, amountMinor, currency, month }) =>
      ({ recordId, status, recordKind, amountMinor, currency, month })),
    receipts: state.planning.receipts.filter((item) => result.turnOutcome.items.some((row) => row.receiptId === item.receiptId)),
    finalText: result.final.text, persistedAssistant: assistant.content };
});

await mkdir(evidenceDirectory, { recursive: true });
const artifactPath = path.join(evidenceDirectory, "runtime-http-cases.json");
await writeFile(artifactPath, JSON.stringify(report, null, 2) + "\n", "utf8");
const failed = report.independentCases.filter((item) => item.status !== "PASS");
process.stdout.write(`${failed.length ? "FAIL" : "PASS"}: G03-H2R isolated scripted Runtime/HTTP cases ` +
  `(${report.independentCases.length - failed.length}/${report.independentCases.length})\nEvidence: ${artifactPath}\n`);
if (failed.length) process.exitCode = 1;
