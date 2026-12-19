import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidenceRoot = process.env.NORTHSTAR_G03_L0_EVIDENCE_DIRECTORY
  ? path.resolve(process.env.NORTHSTAR_G03_L0_EVIDENCE_DIRECTORY) : null;
if (!evidenceRoot) throw new Error("Set NORTHSTAR_G03_L0_EVIDENCE_DIRECTORY to a new unique evidence directory.");
await mkdir(evidenceRoot, { recursive: false });

const modelPath = path.join(root, "test-support", "g03-l0-provider-budget-model.mjs");
const runDirectory = path.join(evidenceRoot, "write-then-provider-budget-rejection");
await mkdir(runDirectory, { recursive: false });
const expectedManifest = {
  goal: "G03-L0",
  caseId: "write-then-provider-budget-rejection",
  kind: "synthetic-provider-adapter-runtime-http-localstore",
  providerCalls: 0,
  expected: {
    maxProviderResponsesRequests: 1,
    firstResponseMaySubmitAndSaveOneBudget: true,
    secondModelResponseMustBeRejectedBeforeFetch: true,
    sseTerminal: "error / failed / persistence verified",
    assistantMatchesSse: true,
    storeReadbackHasRecordAndReceipt: true
  },
  noRealProviderOrPlan: true
};
await writeFile(path.join(evidenceRoot, "expected-manifest.json"), JSON.stringify(expectedManifest, null, 2) + "\n",
  { encoding: "utf8", flag: "wx" });
const executionMetadata = {
  goal: "G03-L0",
  command: process.env.NORTHSTAR_G03_L0_ORIGINAL_COMMAND ?? "node scripts/verify-g03-l0-provider-budget-http.mjs",
  portlessProxyPort: Number(process.env.NORTHSTAR_E2E_PORTLESS_PORT ?? "1457"),
  providerCalls: 0,
  model: "gpt-6-luna",
  reasoningEffort: "max",
  requestLimits: { maxRequests: 1, maxRequestBytes: 2097152, maxCumulativeRequestBytes: 2097152 },
  featureFlags: { harnessReliabilityV1: true, harnessMinimalContext: true,
    skillHarnessV1: false, advisorContextActivationV1: false,
    explicitBudgetForceMode: "shadow", replyContract: "strict" }
};

const routeSuffix = crypto.randomUUID().replaceAll("-", "").slice(-10);
const demo = await startPortlessE2EDemo({
  routeName: `ns-l0-budget-${routeSuffix}`,
  serverPath: path.join(root, "src", "server.mjs"),
  dataPrefix: `g03-l0-budget-http-${routeSuffix}-`,
  envOverrides: {
    NODE_ENV: "test",
    NORTHSTAR_TEST_ADVISOR_MODULE: modelPath,
    NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
    NORTHSTAR_G03_A1_REPLY_CONTRACT: "strict",
    NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
    NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1",
    NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE: "shadow",
    NORTHSTAR_PROVIDER_BUDGET_MAX_REQUESTS: "1",
    NORTHSTAR_PROVIDER_BUDGET_MAX_REQUEST_BYTES: "2097152",
    NORTHSTAR_PROVIDER_BUDGET_MAX_CUMULATIVE_BYTES: "2097152"
  }
});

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

async function request(session, pathname, { method = "GET", body, raw = false } = {}) {
  const response = await demo.fetch(demo.baseUrl + pathname, {
    method,
    headers: { "X-Northstar-Session": session.token,
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: session.origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: raw ? await response.text() : await response.json() };
}

async function findFiles(directory, name, results = []) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) await findFiles(fullPath, name, results);
    else if (entry.isFile() && entry.name === name) results.push(fullPath);
  }
  return results;
}

let result;
try {
  const landing = await demo.fetch(demo.baseUrl + "/");
  assert.equal(landing.status, 200);
  const html = await landing.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  assert.ok(token);
  const session = { token, origin: new URL(demo.baseUrl).origin };
  const health = await request(session, "/api/health");
  assert.equal(health.response.status, 200);
  assert.equal(health.body.providerRequestBudget.limits.maxRequests, 1);
  assert.equal(health.body.providerRequestBudget.tokenCapStatus, "not_guaranteed");

  const userText = "請保存每月預算：家用 HKD 1,000。";
  const started = await request(session, "/api/runs", { method: "POST", body: { action: "intent", text: userText } });
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  const runId = started.body.runId;
  const stream = await request(session, `/api/runs/${encodeURIComponent(runId)}/events`, { raw: true });
  assert.equal(stream.response.status, 200);
  const events = parseSse(stream.body).map((item) => item.data);
  const terminals = events.filter((item) => ["result", "error", "cancelled"].includes(item.type));
  assert.equal(terminals.length, 1);
  const terminal = terminals[0];
  assert.equal(terminal.type, "error", JSON.stringify(terminal));
  assert.equal(terminal.terminalStatus, "failed");
  assert.equal(terminal.persistenceStatus, "verified");
  assert.ok(terminal.assistantMessageId);
  assert.match(terminal.message, /【Provider 傳送上限】/u);
  assert.match(terminal.message, /已核實 1 項預算/u);
  assert.doesNotMatch(terminal.message, /資料保存狀態未能核實/u);

  const state = (await request(session, "/api/state")).body;
  const conversation = (await request(session, "/api/conversation")).body;
  const userMessage = conversation.messages.findLast((item) => item.role === "user" && item.content === userText);
  assert.ok(userMessage?.turnId);
  const assistant = conversation.messages.find((item) => item.role === "assistant" && item.turnId === userMessage.turnId);
  assert.ok(assistant);
  assert.equal(assistant.messageId, terminal.assistantMessageId);
  assert.equal(assistant.terminalStatus, terminal.terminalStatus);
  assert.equal(assistant.content, terminal.message);

  const savedRecords = state.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
  assert.equal(savedRecords.length, 1);
  const savedRecord = savedRecords[0];
  assert.equal(savedRecord.categoryId, "household");
  assert.equal(savedRecord.recordKind, "budget");
  assert.equal(savedRecord.amountMinor, "100000");
  assert.equal(savedRecord.currency, "HKD");
  const receipt = state.planning.receipts.find((item) => item.entityType === "monthly_cashflow_record" && item.entityId === savedRecord.recordId);
  assert.ok(receipt);
  const storeFiles = await findFiles(demo.dataDirectory, "northstar-v4.json");
  assert.equal(storeFiles.length, 1);
  const durableStore = JSON.parse(await readFile(storeFiles[0], "utf8"));
  const persistedRecord = durableStore.planning.monthlyCashflowRecords.find((item) => item.recordId === savedRecord.recordId);
  const persistedReceipt = durableStore.planning.receipts.find((item) => item.receiptId === receipt.receiptId);
  assert.ok(persistedRecord);
  assert.ok(persistedReceipt);

  const traces = events.filter((item) => item.type === "diagnostic-trace");
  const rejected = traces.filter((item) => item.event === "provider_request_budget_rejected");
  assert.equal(rejected.length, 2, JSON.stringify(rejected));
  assert.ok(rejected.every((item) => item.reason === "request_limit"));
  const runtimeRejection = rejected.find((item) => Object.hasOwn(item, "fetchInvoked"));
  assert.ok(runtimeRejection);
  assert.equal(runtimeRejection.fetchInvoked, false);
  const fetchInvoked = traces.filter((item) => item.event === "provider_request_fetch_invoked");
  assert.equal(fetchInvoked.length, 1, JSON.stringify(fetchInvoked));
  const toolSubmissions = traces.filter((item) => item.event === "tool_call_submitted" &&
    item.capabilityId === "cashflow.record_monthly_budget_batch");
  const toolResults = traces.filter((item) => item.event === "tool_result" &&
    item.capabilityId === "cashflow.record_monthly_budget_batch");
  assert.equal(toolSubmissions.length, 1);
  assert.equal(toolResults.length, 1);
  assert.equal(toolResults[0].result.resultType, "monthly-cashflow-save");
  assert.equal(toolResults[0].result.resultStatus, "saved");
  assert.equal(toolResults[0].dataVersionAfter, durableStore.plan.activeRevisionId);

  const adapterTracePath = path.join(demo.dataDirectory, "g03-l0-provider-fetch-ledger.jsonl");
  const adapterTrace = (await readFile(adapterTracePath, "utf8")).trim().split(/\r?\n/u).map(JSON.parse);
  const responseFetches = adapterTrace.filter((item) => item.event === "responses-fetch-mock");
  assert.equal(responseFetches.length, 1, JSON.stringify(adapterTrace));
  assert.equal(responseFetches[0].attempt, 1);
  const providerRun = events.findLast((item) => item.type === "diagnostic-trace" && item.event === "provider_request_budget_closed");
  assert.ok(providerRun);
  assert.equal(providerRun.reservedRequestSlots, 1);
  assert.equal(providerRun.dispatchInvocations, 1);
  assert.equal(providerRun.providerResponsesObserved, 1);

  const output = {
    status: "PASS",
    kind: "synthetic-mock-fetch-runtime-http-localstore",
    noLiveProviderCalls: true,
    service: { route: demo.baseUrl, pid: demo.child.pid, servedFingerprint: health.body.servedFingerprint,
      activePlanId: state.plan.planId, storeRoot: demo.dataDirectory },
    limits: health.body.providerRequestBudget,
    userText,
    runId,
    modelProposal: { source: "mock Responses fixture", tool: "cashflow.record_monthly_budget_batch",
      arguments: { entries: [{ flowType: "expense", categoryId: "household", customLabel: null,
        amount: "1000", sourceExcerpt: "每月預算：家用 HKD 1,000" }] } },
    responseFetchCount: responseFetches.length,
    responsesMock: responseFetches,
    budgetLedgerTrace: traces.filter((item) => item.event.startsWith("provider_") || item.event === "model_call_failed"),
    toolSubmission: toolSubmissions[0],
    toolResult: toolResults[0],
    storeReadback: { revisionId: durableStore.plan.activeRevisionId,
      record: { recordId: persistedRecord.recordId, categoryId: persistedRecord.categoryId, recordKind: persistedRecord.recordKind,
        amountMinor: persistedRecord.amountMinor, currency: persistedRecord.currency, month: persistedRecord.month },
      receipt: { receiptId: persistedReceipt.receiptId, entityId: persistedReceipt.entityId,
        command: persistedReceipt.command },
      durableReadback: true },
    sseTerminal: terminal,
    persistedAssistant: { messageId: assistant.messageId, turnId: assistant.turnId,
      terminalStatus: assistant.terminalStatus, content: assistant.content },
    consistency: { terminalCount: terminals.length, sseEqualsPersistedAssistant: terminal.message === assistant.content,
      terminalStatusEqualsPersisted: terminal.terminalStatus === assistant.terminalStatus,
      providerBudgetRejectionIsExplicit: terminal.message.includes("【Provider 傳送上限】"),
      savedRecordRemainsVerified: Boolean(persistedRecord && persistedReceipt) },
    limitation: "The ChatGPT Plan adapter and provider budget use a fully synthetic fetch mock. No external provider request occurred; the request count is not Live usage."
  };
  result = output;
  await writeFile(path.join(runDirectory, "case-result.json"), JSON.stringify(output, null, 2) + "\n",
    { encoding: "utf8", flag: "wx" });
  await writeFile(path.join(evidenceRoot, "execution.json"), JSON.stringify({ ...executionMetadata,
    exitCode: 0, runId, route: demo.baseUrl, serverPid: demo.child.pid }, null, 2) + "\n",
  { encoding: "utf8", flag: "wx" });
  process.stdout.write(JSON.stringify({ status: output.status, route: output.service.route, runId,
    responsesFetchCount: output.responseFetchCount, reservedSlots: providerRun.reservedRequestSlots,
    terminalStatus: terminal.terminalStatus, persistenceStatus: terminal.persistenceStatus,
    recordId: persistedRecord.recordId, receiptId: persistedReceipt.receiptId,
    finalMessage: terminal.message, evidence: path.join(runDirectory, "case-result.json") }, null, 2) + "\n");
} catch (error) {
  const failure = { status: "FAIL", name: error?.name ?? "Error", message: error?.message ?? String(error),
    stack: error?.stack ?? null, route: demo.baseUrl, pid: demo.child.pid, partialResult: result };
  await writeFile(path.join(runDirectory, "failure.json"), JSON.stringify(failure, null, 2) + "\n",
    { encoding: "utf8", flag: "wx" });
  await writeFile(path.join(evidenceRoot, "execution.json"), JSON.stringify({ ...executionMetadata,
    exitCode: 1, failure: { name: failure.name, message: failure.message }, route: demo.baseUrl,
    serverPid: demo.child.pid }, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  throw error;
} finally {
  const browserHoldMs = Number(process.env.NORTHSTAR_G03_L0_HOLD_SERVER_FOR_BROWSER_MS ?? "0");
  if (Number.isSafeInteger(browserHoldMs) && browserHoldMs > 0) {
    process.stdout.write(JSON.stringify({ status: "BROWSER_INSPECTION_WINDOW", route: demo.baseUrl,
      serverPid: demo.child.pid, holdMs: Math.min(browserHoldMs, 180_000) }) + "\n");
    await new Promise((resolve) => setTimeout(resolve, Math.min(browserHoldMs, 180_000)));
  }
  await demo.cleanup();
}
