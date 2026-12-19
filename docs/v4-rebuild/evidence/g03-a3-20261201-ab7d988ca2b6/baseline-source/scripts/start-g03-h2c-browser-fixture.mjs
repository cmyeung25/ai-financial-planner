import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runToken = randomUUID().replaceAll("-", "").slice(-8);
const routeName = `ns-h2c-ui-${runToken}`;
const demo = await startPortlessE2EDemo({
  routeName,
  serverPath: path.join(root, "src", "server.mjs"),
  dataPrefix: `g03-h2c-ui-${runToken}-`,
  envOverrides: {
    NODE_ENV: "test",
    NORTHSTAR_TEST_ADVISOR_MODULE: path.join(root, "test-support", "scripted-expense-purpose-model.mjs"),
    NORTHSTAR_TEST_ADVISOR_SCENARIO: "h1-question-rewrite",
    NORTHSTAR_TEST_ADVISOR_TRACE_FILENAME: `g03-h2c-browser-${runToken}.jsonl`,
    NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
    NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
    NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
    NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1"
  }
});

async function sessionFor() {
  const response = await demo.fetch(demo.baseUrl + "/");
  assert.equal(response.status, 200);
  const html = await response.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  assert.ok(token);
  return { token, origin: new URL(demo.baseUrl).origin };
}

async function api(session, url, { method = "GET", body, raw = false } = {}) {
  const response = await demo.fetch(demo.baseUrl + url, {
    method,
    headers: { "X-Northstar-Session": session.token,
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: session.origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: raw ? await response.text() : await response.json() };
}

const session = await sessionFor();
const health = (await api(session, "/api/health")).body;
const started = await api(session, "/api/runs", { method: "POST", body: {
  action: "intent", text: "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。"
} });
assert.equal(started.response.status, 202, JSON.stringify(started.body));
const eventResponse = await api(session, `/api/runs/${encodeURIComponent(started.body.runId)}/events`, { raw: true });
assert.equal(eventResponse.response.status, 200);
const eventFrames = eventResponse.body.split(/\r?\n\r?\n/u).flatMap((frame) => {
  const data = frame.split(/\r?\n/u).filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim());
  return data.length ? [JSON.parse(data.join("\n"))] : [];
});
const terminal = eventFrames.findLast((event) => ["result", "error", "cancelled"].includes(event.type));
assert.equal(terminal?.type, "result", JSON.stringify(terminal));
const state = (await api(session, "/api/state")).body;
const captures = state.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.status === "pending");
assert.equal(captures.length, 3);
const scope = state.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.status === "open");
assert.ok(scope);
assert.equal(scope.questionMessageIds.length, 1);

process.stdout.write(JSON.stringify({
  status: "ready",
  routeName,
  baseUrl: demo.baseUrl,
  providerMode: health.providerMode,
  servedFingerprint: health.servedFingerprint,
  flags: { expensePurposeScopeV2: health.expensePurposeScopeV2, harnessReliabilityV1: health.harnessReliabilityV1,
    harnessMinimalContext: health.harnessMinimalContext },
  schemaVersion: state.schemaVersion,
  recordCount: state.planning.monthlyCashflowRecords.length,
  captures: captures.map(({ captureId, label, amountMinor, currency, version }) => ({ captureId, label, amountMinor, currency, version })),
  scope: { scopeId: scope.scopeId, questionMessageIds: scope.questionMessageIds, status: scope.status }
}, null, 2) + "\n");

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  await demo.cleanup();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
await new Promise(() => {});
