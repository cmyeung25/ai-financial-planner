import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidenceRoot = process.env.NORTHSTAR_G03_A3R_EVIDENCE_DIRECTORY
  ? path.resolve(process.env.NORTHSTAR_G03_A3R_EVIDENCE_DIRECTORY) : null;
if (!evidenceRoot) throw new Error("Set NORTHSTAR_G03_A3R_EVIDENCE_DIRECTORY to a new unique evidence directory.");
await mkdir(evidenceRoot, { recursive: false });

const modelPath = path.join(root, "test-support", "g03-a3-terminal-model.mjs");
const cases = [];
const expectedManifest = {
  goal: "G03-A3R",
  suite: "synthetic-write-followed-by-model-failure-and-terminal-persistence",
  providerCalls: 0,
  limits: { storeSchema: "V14", maxRuntimeToolSteps: 10 },
  cases: [
    { id: "write-then-second-model-error", expected: "three saved records remain verified; assistant terminal is incomplete and durable" },
    { id: "write-then-second-model-incomplete", expected: "three saved records remain verified; provider-incomplete status is durable" },
    { id: "write-then-double-assistant-append-failure", expected: "Store writes remain; no assistant message is fabricated; one truthful terminal is replayable in the live run registry" }
  ],
  modelProposalsAreScripted: true
};
await writeFile(path.join(evidenceRoot, "expected-manifest.json"), JSON.stringify(expectedManifest, null, 2) + "\n",
  { encoding: "utf8", flag: "wx" });

function safePart(value) { return value.replace(/[^a-z0-9-]/giu, "-").toLowerCase(); }

async function findFiles(directory, wantedName, results = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) await findFiles(fullPath, wantedName, results);
    else if (entry.isFile() && entry.name === wantedName) results.push(fullPath);
  }
  return results;
}

async function request(demo, session, pathname, { method = "GET", body, raw = false } = {}) {
  const response = await demo.fetch(demo.baseUrl + pathname, {
    method,
    headers: { "X-Northstar-Session": session.token,
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: session.origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: raw ? await response.text() : await response.json() };
}

async function sessionFor(demo) {
  const response = await demo.fetch(demo.baseUrl + "/");
  assert.equal(response.status, 200);
  const html = await response.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  assert.ok(token, "local service issues a session token");
  return { token, origin: new URL(demo.baseUrl).origin };
}

function parseSse(raw) {
  return raw.split(/\r?\n\r?\n/u).flatMap((frame) => {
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

async function events(demo, session, runId) {
  const response = await request(demo, session, `/api/runs/${encodeURIComponent(runId)}/events`, { raw: true });
  assert.equal(response.response.status, 200, response.body);
  return { raw: response.body, events: parseSse(response.body).map((item) => item.data) };
}

async function runOne(id, scenario, { failAssistantAppend = false } = {}) {
  const runDirectory = path.join(evidenceRoot, `case-${safePart(id)}`);
  await mkdir(runDirectory, { recursive: false });
  const routeSuffix = randomUUID().replaceAll("-", "").slice(-10);
  const envOverrides = {
    NODE_ENV: "test",
    NORTHSTAR_TEST_ADVISOR_MODULE: modelPath,
    NORTHSTAR_TEST_ADVISOR_SCENARIO: scenario,
    NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
    NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
    NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
    NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1",
    NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE: "shadow",
    NORTHSTAR_G03_A1_REPLY_CONTRACT: "strict",
    ...(failAssistantAppend ? { NORTHSTAR_TEST_FAIL_ASSISTANT_APPEND_ALWAYS: "1" } : {})
  };
  const demo = await startPortlessE2EDemo({
    routeName: `ns-a3r-${routeSuffix}-${safePart(id)}`,
    serverPath: path.join(root, "src", "server.mjs"),
    dataPrefix: `g03-a3r-${safePart(id)}-`,
    envOverrides
  });
  try {
    const session = await sessionFor(demo);
    const health = await request(demo, session, "/api/health");
    assert.equal(health.response.status, 200);
    assert.match(health.body.servedFingerprint, /^[a-f0-9]{64}$/u);
    const userText = "A3 合成資料：請保存三項每月預算：租樓 HKD 27,400、家用 HKD 8,260、交通 HKD 3,180。";
    const started = await request(demo, session, "/api/runs", { method: "POST", body: { action: "intent", text: userText } });
    assert.equal(started.response.status, 202, JSON.stringify(started.body));
    const runId = started.body.runId;
    const firstStream = await events(demo, session, runId);
    const terminals = firstStream.events.filter((item) => ["result", "error", "cancelled"].includes(item.type));
    assert.equal(terminals.length, 1, JSON.stringify(firstStream.events.map((item) => item.type)));
    const terminal = terminals[0];
    const state = (await request(demo, session, "/api/state")).body;
    const conversation = (await request(demo, session, "/api/conversation")).body;
    const storeFiles = await findFiles(demo.dataDirectory, "northstar-v4.json");
    assert.equal(storeFiles.length, 1, "isolated service has one active finance store file");
    const durableStore = JSON.parse(await readFile(storeFiles[0], "utf8"));
    const currentUser = conversation.messages.findLast((item) => item.role === "user" && item.content === userText);
    assert.ok(currentUser?.turnId);
    const assistant = conversation.messages.find((item) => item.role === "assistant" && item.turnId === currentUser.turnId) ?? null;
    const savedRecords = state.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    const savedRecordIds = savedRecords.map((record) => record.recordId);
    const receipts = state.planning.receipts.filter((receipt) => receipt.entityType === "monthly_cashflow_record" &&
      savedRecordIds.includes(receipt.entityId));
    const currentRevision = state.plan.activeRevisionId;
    const activeRevision = durableStore.revisions.find((revision) => revision.revisionId === currentRevision) ?? null;
    const runTrace = firstStream.events.filter((item) => item.type === "diagnostic-trace");
    const submittedWrites = runTrace.filter((item) => item.event === "tool_call_submitted" &&
      item.capabilityId === "cashflow.record_monthly_budget_batch");
    const results = runTrace.filter((item) => item.event === "tool_result" &&
      item.capabilityId === "cashflow.record_monthly_budget_batch");
    const ledger = await readFile(path.join(demo.dataDirectory, "g03-a3-scripted-model-ledger.jsonl"), "utf8");
    await writeFile(path.join(runDirectory, "model-ledger.jsonl"), ledger, { encoding: "utf8", flag: "wx" });

    assert.equal(savedRecords.length, 3);
    assert.equal(receipts.length, 3);
    assert.ok(activeRevision);
    assert.ok(savedRecordIds.every((recordId) => activeRevision.cashflowRecordIds.includes(recordId)));
    assert.ok(receipts.every((receipt) => durableStore.planning.receipts.some((persisted) =>
      persisted.receiptId === receipt.receiptId && persisted.entityId === receipt.entityId)));
    assert.equal(submittedWrites.length, 1);
    assert.equal(results.length, 1);
    assert.equal(results[0].dataVersionAfter, currentRevision);
    if (failAssistantAppend) {
      assert.equal(terminal.type, "error");
      assert.equal(terminal.terminalStatus, "incomplete");
      assert.equal(terminal.persistenceStatus, "failed");
      assert.equal(terminal.assistantMessageId, null);
      assert.equal(assistant, null, "failed append must not create a phantom assistant message");
      assert.match(terminal.message, /3 項已經 Store／回條核實保存/u);
      assert.match(terminal.message, /AI 回覆未能完成/u);
      const injectedEvents = firstStream.events.filter((item) => item.type === "diagnostic-trace" &&
        ["test_conversation_append_failure_injected", "test_failure_reply_append_failed", "test_terminal_fallback_append_failed"].includes(item.event));
      assert.deepEqual(injectedEvents.map((item) => item.event), [
        "test_conversation_append_failure_injected", "test_failure_reply_append_failed", "test_terminal_fallback_append_failed"
      ]);
      const replay = await events(demo, session, runId);
      const replayTerminals = replay.events.filter((item) => ["result", "error", "cancelled"].includes(item.type));
      assert.equal(replayTerminals.length, 1);
      assert.deepEqual(replayTerminals[0], terminal, "same-process reconnect returns the same terminal payload");
      assert.equal((await request(demo, session, "/api/conversation")).body.messages.some((item) =>
        item.role === "assistant" && item.turnId === currentUser.turnId), false);
      const output = { status: "PASS", route: new URL(demo.baseUrl).hostname, baseUrl: demo.baseUrl,
        nodePid: demo.child.pid, dataDirectory: demo.dataDirectory, servedFingerprint: health.body.servedFingerprint,
        featureFlags: { expensePurposeScopeV2: true, harnessReliabilityV1: true, harnessMinimalContext: true,
          explicitBudgetForceMode: "shadow", replyContract: "strict" },
        model: { provider: "scripted", id: health.body.providerMode, providerCalls: 0 },
        runId, terminal: { type: terminal.type, terminalStatus: terminal.terminalStatus,
          terminalOrigin: terminal.terminalOrigin, persistenceStatus: terminal.persistenceStatus,
          assistantMessageId: terminal.assistantMessageId, clientMessage: terminal.message },
        failedAppendStages: injectedEvents.map((item) => item.event),
        storeReadback: { revisionId: currentRevision, records: savedRecords.map(({ recordId, customLabel, amountMinor,
          currency, categoryId, recordKind, month, status }) => ({ recordId, customLabel, amountMinor, currency,
          categoryId, recordKind, month, status })), receipts: receipts.map(({ receiptId, entityId, command }) =>
          ({ receiptId, entityId, command })), revisionContainsAllRecords: true,
          operationRevisionId: results[0].dataVersionAfter },
        persistedAssistant: null, sseTerminalCount: terminals.length, reconnectTerminalCount: replayTerminals.length,
        reconnectPayloadEqual: true, dataRemainsSaved: true,
        limitation: "Run terminal is replayable only while this process-local Run Registry remains alive; no assistant message was fabricated." };
      await writeFile(path.join(runDirectory, "case-result.json"), JSON.stringify(output, null, 2) + "\n",
        { encoding: "utf8", flag: "wx" });
      return output;
    }

    assert.equal(terminal.type, "result");
    const successfulResult = terminal.result;
    assert.equal(successfulResult.terminalStatus, "incomplete");
    assert.equal(successfulResult.responseSafety.persistenceStatus, "verified");
    assert.ok(successfulResult.assistantMessageId);
    assert.ok(assistant);
    assert.equal(assistant.messageId, successfulResult.assistantMessageId);
    assert.equal(assistant.terminalStatus, "incomplete");
    assert.equal(assistant.content, successfulResult.final.text);
    assert.match(assistant.content, /3 項已經 Store／回條核實保存/u);
    assert.match(assistant.content, /AI 回覆未能完成/u);
    assert.equal(successfulResult.turnOutcome.counts["classified-saved"], 3);
    assert.ok(successfulResult.turnOutcome.items.every((item) => item.status === "classified-saved" &&
      item.readbackVerified && item.receiptId && item.recordId && item.revisionId === currentRevision));
    const ledgerRows = ledger.trim().split(/\r?\n/u).map(JSON.parse);
    const modelAttempts = ledgerRows.filter((item) => item.event === "model_attempt");
    assert.ok(modelAttempts.length >= 2, JSON.stringify(modelAttempts));
    assert.ok(ledgerRows.some((item) => item.event === "model_attempt_failed"));
    const output = { status: "PASS", route: new URL(demo.baseUrl).hostname, baseUrl: demo.baseUrl,
      nodePid: demo.child.pid, dataDirectory: demo.dataDirectory, servedFingerprint: health.body.servedFingerprint,
      featureFlags: { expensePurposeScopeV2: true, harnessReliabilityV1: true, harnessMinimalContext: true,
        explicitBudgetForceMode: "shadow", replyContract: "strict" },
      model: { provider: "scripted", providerCalls: 0, attempts: modelAttempts.length,
        failedAttempts: ledgerRows.filter((item) => item.event === "model_attempt_failed") },
      runId, userText, submittedWrites, toolResults: results,
      terminal: { type: terminal.type, terminalStatus: successfulResult.terminalStatus,
        terminalOrigin: terminal.terminalOrigin, persistenceStatus: successfulResult.responseSafety.persistenceStatus,
        assistantMessageId: successfulResult.assistantMessageId, clientMessage: successfulResult.final.text },
      turnOutcome: successfulResult.turnOutcome,
      storeReadback: { revisionId: currentRevision, records: savedRecords.map(({ recordId, customLabel, amountMinor,
        currency, categoryId, recordKind, month, status }) => ({ recordId, customLabel, amountMinor, currency,
        categoryId, recordKind, month, status })), receipts: receipts.map(({ receiptId, entityId, command }) =>
        ({ receiptId, entityId, command })), revisionContainsAllRecords: true,
        operationRevisionId: results[0].dataVersionAfter },
      persistedAssistant: { messageId: assistant.messageId, turnId: assistant.turnId,
        terminalStatus: assistant.terminalStatus, content: assistant.content },
      sseTerminalCount: terminals.length, dataRemainsSaved: true };
    await writeFile(path.join(runDirectory, "case-result.json"), JSON.stringify(output, null, 2) + "\n",
      { encoding: "utf8", flag: "wx" });
    return output;
  } finally {
    await demo.cleanup();
  }
}

for (const [id, scenario, options] of [
  ["write-then-second-model-error", "a3-write-second-call-error", {}],
  ["write-then-second-model-incomplete", "a3-write-second-call-incomplete", {}],
  ["write-then-double-assistant-append-failure", "a3-write-second-call-incomplete", { failAssistantAppend: true }]
]) {
  const started = Date.now();
  try {
    cases.push({ id, result: await runOne(id, scenario, options), durationMs: Date.now() - started });
  } catch (error) {
    cases.push({ id, status: "FAIL", errorName: error?.name ?? "Error", error: error?.message ?? String(error),
      durationMs: Date.now() - started });
    throw error;
  }
}

const report = { goal: "G03-A3R", generatedAt: new Date().toISOString(), expectedManifest,
  providerCalls: 0, cases, passCount: cases.filter((item) => item.result?.status === "PASS").length,
  failCount: cases.filter((item) => item.result?.status !== "PASS").length,
  status: cases.every((item) => item.result?.status === "PASS") ? "PASS" : "FAIL" };
const reportPath = path.join(evidenceRoot, "a3r-terminal-cases.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
const checksum = createHash("sha256").update(await readFile(reportPath)).digest("hex");
await writeFile(path.join(evidenceRoot, "a3r-terminal-cases.sha256"), `${checksum}  a3r-terminal-cases.json\n`,
  { encoding: "utf8", flag: "wx" });
process.stdout.write(JSON.stringify({ status: report.status, passCount: report.passCount,
  failCount: report.failCount, reportPath, checksum, cases: cases.map(({ id, result }) => ({ id,
    status: result?.status ?? "FAIL", terminalStatus: result?.terminal?.terminalStatus ?? null,
    persistenceStatus: result?.terminal?.persistenceStatus ?? null })) }, null, 2) + "\n");
if (report.failCount) process.exitCode = 1;
