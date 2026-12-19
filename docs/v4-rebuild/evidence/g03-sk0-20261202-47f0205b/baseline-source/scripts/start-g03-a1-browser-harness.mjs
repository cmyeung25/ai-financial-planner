import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidenceRoot = process.env.NORTHSTAR_G03_A1_EVIDENCE_DIRECTORY;
if (!evidenceRoot) throw new Error("Set NORTHSTAR_G03_A1_EVIDENCE_DIRECTORY to the existing G03-A1 evidence root.");
const runId = new Date().toISOString().replaceAll(":", "-") + "-" + crypto.randomUUID();
const evidenceDirectory = path.join(path.resolve(evidenceRoot), "browser-" + runId);
await mkdir(evidenceDirectory, { recursive: false });
const adapterPath = path.join(root, "test-support", "g03-a1-scripted-model.mjs");
const serverPath = path.join(root, "src", "server.mjs");
const token = runId.replace(/[^a-f0-9]/giu, "").slice(-12);
const demo = await startPortlessE2EDemo({
  routeName: "ns-g03-a1-browser-" + token,
  serverPath,
  dataPrefix: "g03-a1-browser-",
  envOverrides: {
    NODE_ENV: "test",
    NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
    NORTHSTAR_TEST_ADVISOR_TRACE_FILENAME: "g03-a1-browser-model-observations.jsonl",
    NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
    NORTHSTAR_G03_A1_REPLY_CONTRACT: "verified-read-only",
    NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
    NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
    NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1"
  }
});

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

async function request(session, url, { method = "GET", body, raw = false } = {}) {
  const response = await demo.fetch(demo.baseUrl + url, {
    method,
    headers: { "X-Northstar-Session": session.token,
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: session.origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: raw ? await response.text() : await response.json() };
}

async function getSession() {
  const response = await demo.fetch(demo.baseUrl + "/");
  assert.equal(response.status, 200);
  const html = await response.text();
  return { token: html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1], origin: new URL(demo.baseUrl).origin };
}

async function runIntent(session, text) {
  const started = await request(session, "/api/runs", { method: "POST", body: { action: "intent", text } });
  assert.equal(started.response.status, 202);
  const stream = await request(session, `/api/runs/${encodeURIComponent(started.body.runId)}/events`, { raw: true });
  assert.equal(stream.response.status, 200);
  const events = parseSse(stream.body).map((frame) => frame.data);
  const terminal = events.findLast((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.equal(terminal?.type, "result", JSON.stringify(terminal));
  return { runId: started.body.runId, result: terminal.result,
    final: terminal.result.final?.text ?? null, events };
}

const session = await getSession();
assert.ok(session.token);
const seedText = "家庭每月開支預算：租樓 HKD 27,400、交通 HKD 3,180、家用 HKD 8,260。";
const seed = await runIntent(session, seedText);
const queryText = "請列出哪三類預算，並同時告訴我買樓前一般要準備甚麼？";
const summary = await runIntent(session, queryText);
assert.match(summary.final ?? "", /27,400/u);
assert.match(summary.final ?? "", /3,180/u);
assert.match(summary.final ?? "", /8,260/u);
assert.doesNotMatch(summary.final ?? "", /買樓前|已保存 2 項/u);
const state = (await request(session, "/api/state")).body;
const conversation = (await request(session, "/api/conversation")).body;
const artifact = {
  goalId: "G03-A1",
  runId,
  status: "BROWSER_READY",
  mode: "verified-read-only",
  testKind: "scripted adapter + actual HTTP/Store + manual Playwright browser refresh; not Live model evidence",
  url: demo.baseUrl,
  dataDirectory: demo.dataDirectory,
  conversationId: conversation.conversationId ?? null,
  planId: state.plan.planId,
  seed: { userText: seedText, final: seed.final,
    proposals: seed.events.filter((event) => event.event === "model_tool_proposed"),
    submissions: seed.events.filter((event) => event.event === "tool_call_submitted") },
  summary: { userText: queryText, final: summary.final,
    responseSafety: summary.result.responseSafety,
    proposals: summary.events.filter((event) => event.event === "model_tool_proposed"),
    submissions: summary.events.filter((event) => event.event === "tool_call_submitted") },
  records: state.planning.monthlyCashflowRecords.filter((record) => record.status === "saved").map((record) => ({
    recordId: record.recordId, recordKind: record.recordKind, categoryId: record.categoryId,
    amountMinor: record.amountMinor, currency: record.currency, month: record.month })),
  persistedAssistantMessage: conversation.messages.findLast((message) => message.role === "assistant") ?? null,
  browserPostRefreshComparisonExpected: summary.final,
  browserFlags: { reliabilityV1: true, minimalContext: true, expensePurposeScopeV2: true,
    replyContract: "verified-read-only" },
  providerCalls: 0,
  startedAt: new Date().toISOString()
};
const artifactPath = path.join(evidenceDirectory, "browser-session.json");
await writeFile(artifactPath, JSON.stringify(artifact, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
process.stdout.write(`BROWSER_READY ${demo.baseUrl}\n`);
process.stdout.write(`EVIDENCE ${artifactPath}\n`);
process.stdout.write("Refresh the page and inspect the saved summary, then send Ctrl+C to stop this task-owned synthetic server.\n");

await new Promise((resolve) => {
  process.once("SIGINT", resolve);
  process.once("SIGTERM", resolve);
});
await demo.cleanup();
process.stdout.write("BROWSER_HARNESS_STOPPED\n");
