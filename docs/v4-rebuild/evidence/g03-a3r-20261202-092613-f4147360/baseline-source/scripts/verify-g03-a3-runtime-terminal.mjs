import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { request as httpRequest } from "node:http";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidenceRoot = process.env.NORTHSTAR_G03_A3_EVIDENCE_DIRECTORY
  ? path.resolve(process.env.NORTHSTAR_G03_A3_EVIDENCE_DIRECTORY) : null;
if (!evidenceRoot) throw new Error("Set NORTHSTAR_G03_A3_EVIDENCE_DIRECTORY to a new unique evidence directory.");
await mkdir(evidenceRoot, { recursive: false });
const runId = new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID();
const modelPath = path.join(root, "test-support", "g03-a3-terminal-model.mjs");
const records = [];

function parseSse(text) {
  return text.split(/\r?\n\r?\n/u).flatMap((frame) => {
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

function safeFileName(id) { return id.replace(/[^a-z0-9-]/giu, "-").toLowerCase(); }

async function createDemo(id, scenario, extraEnv = {}) {
  const safeId = safeFileName(id);
  const token = randomUUID().replaceAll("-", "").slice(0, 9);
  return startPortlessE2EDemo({
    routeName: `ns-a3-${token}-${safeId.slice(0, 10).replace(/-+$/u, "")}`,
    serverPath: path.join(root, "src", "server.mjs"),
    dataPrefix: `g03-a3-${safeId}-`,
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: modelPath,
      NORTHSTAR_TEST_ADVISOR_SCENARIO: scenario,
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
      NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
      NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1",
      NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE: "shadow",
      NORTHSTAR_G03_A1_REPLY_CONTRACT: "strict",
      ...extraEnv
    }
  });
}

async function sessionFor(demo) {
  const response = await demo.fetch(demo.baseUrl + "/");
  assert.equal(response.status, 200);
  const token = (await response.text()).match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  assert.ok(token, "server returns a session token");
  return { token, origin: new URL(demo.baseUrl).origin };
}

async function call(demo, session, pathname, { method = "GET", body } = {}) {
  const response = await demo.fetch(demo.baseUrl + pathname, {
    method,
    headers: { "X-Northstar-Session": session.token,
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: session.origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: await response.json() };
}

async function startTurn(demo, session, text) {
  const started = await call(demo, session, "/api/runs", { method: "POST", body: { action: "intent", text } });
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  return started.body.runId;
}

async function eventsThroughPortless(demo, session, runId, { onEvent = null } = {}) {
  const parsed = new URL(demo.baseUrl + `/api/runs/${encodeURIComponent(runId)}/events`);
  return await new Promise((resolve, reject) => {
    let frame = "";
    let responseBody = "";
    const events = [];
    const req = httpRequest({ hostname: "127.0.0.1", port: Number(parsed.port), path: parsed.pathname,
      method: "GET", headers: { Host: parsed.hostname + ":" + parsed.port,
        "X-Northstar-Session": session.token, "Accept-Encoding": "identity", Connection: "close" }, agent: false }, (res) => {
      res.setEncoding("utf8");
      res.on("data", (chunk) => {
        responseBody += chunk;
        frame += chunk;
        const frames = frame.split(/\r?\n\r?\n/u);
        frame = frames.pop() ?? "";
        for (const event of parseSse(frames.join("\n\n"))) {
          events.push(event.data);
          try { onEvent?.(event.data); } catch (error) { req.destroy(error); }
        }
      });
      res.on("end", () => resolve({ status: res.statusCode, events, raw: responseBody }));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.setTimeout(30_000, () => req.destroy(new Error("SSE test request timed out")));
    req.end();
  });
}

async function runTurn(demo, session, text) {
  const runId = await startTurn(demo, session, text);
  const stream = await eventsThroughPortless(demo, session, runId);
  assert.equal(stream.status, 200);
  const terminal = stream.events.findLast((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.ok(terminal, "SSE includes one terminal event");
  return { runId, events: stream.events, terminal };
}

async function state(demo, session) { return (await call(demo, session, "/api/state")).body; }
async function conversation(demo, session) { return (await call(demo, session, "/api/conversation")).body; }
function assistantFor(conv, run) {
  return conv.messages.find((message) => message.messageId === run.terminal.assistantMessageId) ??
    conv.messages.findLast((message) => message.role === "assistant");
}
function recordCase(id, output) { records.push({ id, ...output }); }

async function withDemo(id, scenario, execute, extraEnv = {}) {
  let demo;
  let caseDirectory;
  try {
    demo = await createDemo(id, scenario, extraEnv);
    caseDirectory = path.join(evidenceRoot, `case-${safeFileName(id)}`);
    await mkdir(caseDirectory, { recursive: false });
    const session = await sessionFor(demo);
    const output = await execute(demo, session);
    try {
      const ledger = await readFile(path.join(demo.dataDirectory, "g03-a3-scripted-model-ledger.jsonl"));
      await writeFile(path.join(caseDirectory, "model-ledger.jsonl"), ledger, { flag: "wx" });
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    recordCase(id, { status: "PASS", route: new URL(demo.baseUrl).hostname,
      evidenceDirectory: caseDirectory, ...output });
  } catch (error) {
    recordCase(id, { status: "FAIL", route: demo ? new URL(demo.baseUrl).hostname : null,
      evidenceDirectory: caseDirectory ?? null, errorName: error?.name ?? "Error", error: error?.message ?? String(error) });
    throw error;
  } finally {
    await demo?.cleanup();
  }
}

await withDemo("readonly-success-and-reload", "a3-readonly-success", async (demo, session) => {
  const seed = await runTurn(demo, session, "A3 合成資料：請保存三項每月預算：租樓 HKD 27,400、家用 HKD 8,260、交通 HKD 3,180。");
  assert.equal(seed.terminal.type, "result");
  const seededState = await state(demo, session);
  const seedRevision = seededState.plan.activeRevisionId;
  assert.equal(seededState.planning.monthlyCashflowRecords.length, 3);
  const readonly = await runTurn(demo, session, "列出目前三項預算摘要；引述錯誤句子並明言不要修改任何資料。");
  assert.equal(readonly.terminal.type, "result");
  const trace = readonly.events.filter((event) => event.type === "diagnostic-trace");
  assert.equal(trace.filter((event) => event.event === "tool_call_submitted" &&
    ["cashflow.capture_pending_expenses", "cashflow.resolve_expense_purpose_scope", "cashflow.record_monthly_budget_batch"].includes(event.capabilityId)).length, 0);
  const after = await state(demo, session);
  assert.equal(after.plan.activeRevisionId, seedRevision);
  const persisted = assistantFor({ messages: (await conversation(demo, session)).messages }, readonly);
  assert.equal(persisted?.terminalStatus, "completed");
  assert.equal(persisted?.content, readonly.terminal.result.final.text);
  await demo.restartApp();
  const reloadedSession = await sessionFor(demo);
  const reloadState = await state(demo, reloadedSession);
  const reloadConversation = await conversation(demo, reloadedSession);
  const reloaded = reloadConversation.messages.find((message) => message.messageId === persisted.messageId);
  assert.equal(reloadState.plan.activeRevisionId, seedRevision);
  assert.equal(reloaded?.content, readonly.terminal.result.final.text);
  assert.equal(reloaded?.terminalStatus, "completed");
  const duplicateTerminals = readonly.events.filter((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.equal(duplicateTerminals.length, 1);
  return { seedRunId: seed.runId, seedRecordCount: seededState.planning.monthlyCashflowRecords.length,
    readOnlyRunId: readonly.runId, terminal: readonly.terminal.type, terminalStatus: readonly.terminal.terminalStatus,
    assistantMessageId: persisted.messageId, finalText: persisted.content, persistedStatus: persisted.terminalStatus,
    submittedTools: trace.filter((event) => event.event === "tool_call_submitted").map((event) => event.capabilityId),
    dataVersionBeforeAndAfter: [seedRevision, reloadState.plan.activeRevisionId], duplicateTerminalCount: duplicateTerminals.length,
    resultPath: "runtime_result_ready -> onResult -> append + Store readback -> runRegistry.complete" };
});

for (const [id, scenario, expectedStatus] of [
  ["generic-runtime-error", "a3-readonly-generic-error", "failed"],
  ["provider-incomplete", "a3-readonly-incomplete", "incomplete"]
]) {
  await withDemo(id, scenario, async (demo, session) => {
    await runTurn(demo, session, "A3 合成資料：請保存三項每月預算：租樓 HKD 27,400、家用 HKD 8,260、交通 HKD 3,180。");
    const before = await state(demo, session);
    const run = await runTurn(demo, session, "列出目前預算摘要，保持唯讀。");
    assert.equal(run.terminal.type, "error");
    assert.equal(run.terminal.terminalStatus, expectedStatus);
    assert.equal(run.terminal.persistenceStatus, "verified");
    const messages = (await conversation(demo, session)).messages;
    const assistant = assistantFor({ messages }, run);
    assert.ok(assistant?.messageId);
    assert.equal(assistant.content, run.terminal.message);
    assert.equal(assistant.terminalStatus, expectedStatus);
    const after = await state(demo, session);
    assert.equal(after.plan.activeRevisionId, before.plan.activeRevisionId);
    assert.equal(after.planning.monthlyCashflowRecords.length, 3);
    const terminals = run.events.filter((event) => ["result", "error", "cancelled"].includes(event.type));
    assert.equal(terminals.length, 1);
    await demo.restartApp();
    const reloadedSession = await sessionFor(demo);
    const reloadedAssistant = (await conversation(demo, reloadedSession)).messages.find((message) => message.messageId === assistant.messageId);
    assert.equal(reloadedAssistant?.content, run.terminal.message);
    assert.equal(reloadedAssistant?.terminalStatus, expectedStatus);
    const diagnostics = run.terminal.details ?? null;
    const failureTrace = run.events.findLast((event) => event.type === "diagnostic-trace" && event.event === "run_terminated")?.failure ?? null;
    return { runId: run.runId, terminal: run.terminal.type, terminalStatus: expectedStatus,
      terminalOrigin: run.terminal.terminalOrigin, assistantMessageId: run.terminal.assistantMessageId,
      persistenceStatus: run.terminal.persistenceStatus, finalText: run.terminal.message,
      persistedTextMatches: assistant.content === run.terminal.message, persistedStatus: assistant.terminalStatus,
      restartReadback: { messageId: reloadedAssistant.messageId, terminalStatus: reloadedAssistant.terminalStatus,
        textMatches: reloadedAssistant.content === run.terminal.message },
      readOnlyRevisionUnchanged: after.plan.activeRevisionId === before.plan.activeRevisionId,
      terminalCount: terminals.length, diagnosticDetails: diagnostics, safeFailureTrace: failureTrace };
  });
}

await withDemo("assistant-append-failure-fallback", "a3-readonly-success", async (demo, session) => {
  const started = await call(demo, session, "/api/runs", { method: "POST", body: { action: "intent", text: "查看本月已記錄預算摘要，保持唯讀。" } });
  assert.equal(started.response.status, 202);
  const stream = await eventsThroughPortless(demo, session, started.body.runId);
  const terminal = stream.events.findLast((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.equal(terminal?.type, "error");
  assert.equal(terminal?.terminalStatus, "failed");
  assert.equal(terminal?.persistenceStatus, "verified");
  const injection = stream.events.find((event) => event.event === "test_conversation_append_failure_injected");
  assert.ok(injection, "normal result append failure must enter verified failure path");
  const conv = await conversation(demo, session);
  const assistant = conv.messages.find((message) => message.messageId === terminal.assistantMessageId);
  assert.ok(assistant);
  assert.equal(assistant.content, terminal.message);
  assert.equal(assistant.terminalStatus, "failed");
  const failureTrace = stream.events.findLast((event) => event.type === "diagnostic-trace" && event.event === "run_terminated")?.failure ?? null;
  await demo.restartApp();
  const reloadedSession = await sessionFor(demo);
  const reloaded = (await conversation(demo, reloadedSession)).messages.find((message) => message.messageId === assistant.messageId);
  assert.equal(reloaded?.content, terminal.message);
  assert.equal(reloaded?.terminalStatus, "failed");
  return { runId: started.body.runId, terminal: terminal.type, terminalStatus: terminal.terminalStatus,
    terminalOrigin: terminal.terminalOrigin, appendFailureObserved: true, assistantMessageId: assistant.messageId,
    sseAndStoreTextMatch: assistant.content === terminal.message, persistedStatus: assistant.terminalStatus,
    restartReadback: { messageId: reloaded.messageId, terminalStatus: reloaded.terminalStatus,
      textMatches: reloaded.content === terminal.message },
    safeFailureTrace: failureTrace };
}, { NORTHSTAR_TEST_FAIL_ASSISTANT_APPEND_ONCE: "1" });

await withDemo("sse-subscriber-during-finalizing", "a3-readonly-success", async (demo, session) => {
  const runId = await startTurn(demo, session, "查看本月預算摘要，保持唯讀。");
  let observedStatus = null;
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const active = (await call(demo, session, "/api/runs/active")).body.run;
    if (active?.runId === runId && active.status === "finalizing") {
      observedStatus = active.status;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  assert.equal(observedStatus, "finalizing", "fixture holds the server in the terminal persistence window");
  const stream = await eventsThroughPortless(demo, session, runId);
  const terminal = stream.events.findLast((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.equal(terminal?.type, "result", JSON.stringify(stream.events.map((event) => event.type)));
  const assistant = (await conversation(demo, session)).messages.find((message) =>
    message.messageId === terminal.result.assistantMessageId);
  assert.ok(assistant);
  assert.equal(assistant.content, terminal.result.final.text);
  assert.equal(assistant.terminalStatus, "completed");
  return { runId, subscriberConnectedDuring: observedStatus, terminal: terminal.type,
    assistantMessageId: assistant.messageId, persistedStatus: assistant.terminalStatus,
    sseAndStoreTextMatch: assistant.content === terminal.result.final.text,
    terminalCount: stream.events.filter((event) => ["result", "error", "cancelled"].includes(event.type)).length };
}, { NORTHSTAR_TEST_TERMINAL_APPEND_DELAY_MS: "350" });

await withDemo("cancel-before-terminal", "a3-readonly-delayed", async (demo, session) => {
  const runId = await startTurn(demo, session, "查看本月預算摘要，保持唯讀。");
  let cancelResponse;
  const streamPromise = eventsThroughPortless(demo, session, runId, { onEvent(event) {
    if (!cancelResponse && event.type === "diagnostic-trace" && event.event === "tool_result") {
      cancelResponse = call(demo, session, `/api/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST", body: {} });
    }
  } });
  const stream = await streamPromise;
  const cancelled = await cancelResponse;
  assert.equal(cancelled?.response.status, 202, JSON.stringify(cancelled?.body));
  const terminal = stream.events.findLast((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.equal(terminal?.type, "cancelled");
  assert.equal(terminal?.persistenceStatus, "verified");
  const assistant = (await conversation(demo, session)).messages.find((message) => message.messageId === terminal.assistantMessageId);
  assert.ok(assistant);
  assert.equal(assistant.terminalStatus, "cancelled");
  assert.equal(assistant.content, terminal.message);
  await demo.restartApp();
  const reloadedSession = await sessionFor(demo);
  const reloaded = (await conversation(demo, reloadedSession)).messages.find((message) => message.messageId === assistant.messageId);
  assert.equal(reloaded?.content, terminal.message);
  assert.equal(reloaded?.terminalStatus, "cancelled");
  return { runId, cancelHttpStatus: cancelled.response.status, terminal: terminal.type,
    terminalStatus: terminal.terminalStatus, assistantMessageId: assistant.messageId,
    sseAndStoreTextMatch: assistant.content === terminal.message, persistedStatus: assistant.terminalStatus,
    restartReadback: { messageId: reloaded.messageId, terminalStatus: reloaded.terminalStatus,
      textMatches: reloaded.content === terminal.message },
    terminalCount: stream.events.filter((event) => ["result", "error", "cancelled"].includes(event.type)).length };
}, { NORTHSTAR_A3_SECOND_CALL_GATE_MS: "900" });

await withDemo("cancel-after-terminal-is-rejected", "a3-readonly-success", async (demo, session) => {
  const run = await runTurn(demo, session, "查看本月預算摘要，保持唯讀。");
  const cancel = await call(demo, session, `/api/runs/${encodeURIComponent(run.runId)}/cancel`, { method: "POST", body: {} });
  assert.equal(cancel.response.status, 409);
  const streamAgain = await eventsThroughPortless(demo, session, run.runId);
  const terminals = streamAgain.events.filter((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.equal(terminals.length, 1);
  assert.equal(terminals[0].type, "result");
  return { runId: run.runId, cancelHttpStatus: cancel.response.status, cancelBody: cancel.body,
    originalTerminal: terminals[0].type, terminalStatus: terminals[0].terminalStatus, terminalCount: terminals.length };
});

await withDemo("disconnect-does-not-cancel", "a3-readonly-delayed", async (demo, session) => {
  const runId = await startTurn(demo, session, "查看本月預算摘要，保持唯讀。");
  const parsed = new URL(demo.baseUrl + `/api/runs/${encodeURIComponent(runId)}/events`);
  const client = httpRequest({ hostname: "127.0.0.1", port: Number(parsed.port), path: parsed.pathname,
    method: "GET", headers: { Host: parsed.hostname + ":" + parsed.port, "X-Northstar-Session": session.token,
      "Accept-Encoding": "identity", Connection: "close" }, agent: false });
  let connected = false;
  await new Promise((resolve, reject) => {
    client.on("response", (response) => {
      connected = true;
      response.once("data", () => { response.destroy(); resolve(); });
      response.once("error", () => resolve());
    });
    client.once("error", (error) => connected ? resolve() : reject(error));
    client.setTimeout(5_000, () => client.destroy(new Error("SSE connect timeout")));
    client.end();
  });
  assert.equal(connected, true);
  const stream = await eventsThroughPortless(demo, session, runId);
  const terminal = stream.events.findLast((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.equal(terminal?.type, "result");
  const assistant = (await conversation(demo, session)).messages.find((message) => message.messageId === terminal.result.assistantMessageId);
  assert.equal(assistant?.terminalStatus, "completed");
  assert.equal(assistant?.content, terminal.result.final.text);
  await demo.restartApp();
  const reloadedSession = await sessionFor(demo);
  const reloaded = (await conversation(demo, reloadedSession)).messages.find((message) => message.messageId === assistant.messageId);
  assert.equal(reloaded?.terminalStatus, "completed");
  assert.equal(reloaded?.content, terminal.result.final.text);
  return { runId, clientDisconnected: true, terminal: terminal.type, terminalStatus: terminal.terminalStatus,
    assistantMessageId: assistant.messageId, persistedStatus: assistant.terminalStatus,
    sseAndStoreTextMatch: assistant.content === terminal.result.final.text,
    restartReadback: { messageId: reloaded.messageId, terminalStatus: reloaded.terminalStatus,
      textMatches: reloaded.content === terminal.result.final.text } };
}, { NORTHSTAR_A3_SECOND_CALL_GATE_MS: "300" });

const report = { goal: "G03-A3", suite: "synthetic-runtime-http-terminal-integrity", runId,
  generatedAt: new Date().toISOString(), runtimeConfiguration: {
    provider: "synthetic-scripted-test", providerCalls: 0, model: "scripted-g03-a3-terminal-fixture",
    featureFlags: { expensePurposeScopeV2: true, harnessReliabilityV1: true,
      harnessMinimalContext: true, explicitBudgetForceMode: "shadow", replyContract: "strict" },
    storeSchema: "V14", maxRuntimeToolSteps: 10
  }, result: records.every((item) => item.status === "PASS") ? "PASS" : "FAIL",
  caseCount: records.length, passCount: records.filter((item) => item.status === "PASS").length,
  failCount: records.filter((item) => item.status !== "PASS").length, cases: records };
const reportPath = path.join(evidenceRoot, "runtime-http-terminal-cases.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { flag: "wx", encoding: "utf8" });
const checksum = createHash("sha256").update(await readFile(reportPath)).digest("hex");
await writeFile(path.join(evidenceRoot, "runtime-http-terminal-cases.sha256"), `${checksum}  runtime-http-terminal-cases.json\n`, { flag: "wx" });
console.log(JSON.stringify({ ...report, evidencePath: reportPath, checksum }, null, 2));
if (report.failCount) process.exitCode = 1;
