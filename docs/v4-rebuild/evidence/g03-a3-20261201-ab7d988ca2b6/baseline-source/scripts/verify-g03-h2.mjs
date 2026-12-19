import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTestEvidenceDirectory } from "./test-evidence-directory.mjs";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { directory: evidenceDirectory, runId: evidenceRunId } = await createTestEvidenceDirectory({
  projectRoot: root, suite: "g03-h2-runtime"
});
const adapterPath = path.join(root, "test-support", "scripted-expense-purpose-model.mjs");
const QUESTION = "你列出的每項每月支出，分別是預算還是已發生的實際開支？";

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
    diagnostics: events.filter((event) => event.type === "diagnostic-trace") };
}

async function runCase(scenario, routeName, prefix) {
  return startPortlessE2EDemo({
    routeName,
    serverPath: path.join(root, "src", "server.mjs"),
    dataPrefix: prefix,
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
      NORTHSTAR_TEST_ADVISOR_SCENARIO: scenario,
      NORTHSTAR_TEST_ADVISOR_TRACE_FILENAME: `g03-h2-${scenario}.jsonl`,
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
      NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
      NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1"
    }
  });
}

const report = { goalId: "G03-H2", evidenceRunId, type: "scripted-runtime-http-reliability-evidence", generatedAt: new Date().toISOString(),
  modelConfiguration: { intendedModelId: "gpt-6-luna", intendedEffort: "max", adapter: "scripted-expense-purpose-model", providerCalls: 0 },
  cases: [] };

{
  const demo = await runCase("h1-false-saved", "northstar-v4-g03-h2-rejected", "g03-h2-rejected-");
  try {
    const session = await readSession(demo);
    const run = await runIntent(demo, session, "每月家庭開支：雜項金額待補。");
    const result = run.events.find((event) => event.type === "result")?.result;
    assert.ok(result, JSON.stringify(run.events.at(-1)));
    const state = (await request(demo, session, "/api/state")).body;
    const conversation = (await request(demo, session, "/api/conversation")).body;
    const displayed = result.final?.text ?? "";
    assert.equal(state.planning.pendingMonthlyCashflowCaptures.length, 0);
    assert.equal(state.planning.monthlyCashflowRecords.length, 0);
    assert.equal(displayed.includes("已保存你列出的每月開支"), false,
      "a failed tool plus zero Store readback must fail closed, not render the model's saved claim");
    assert.equal(conversation.messages.filter((message) => message.role === "assistant").at(-1)?.content, displayed,
      "the exact safe terminal reply must be the persisted conversation response");
    assert.equal(result.turnOutcome?.items?.[0]?.status, "rejected");
    assert.equal(result.turnOutcome?.items?.[0]?.readbackVerified, true);
    report.cases.push({ id: "H2-REJECTED-WRITE-FALSE-SAVED", expected: "only Store-backed rejected status is displayed",
      actual: { displayed, pendingCaptureCount: state.planning.pendingMonthlyCashflowCaptures.length,
        monthlyCashflowRecordCount: state.planning.monthlyCashflowRecords.length, turnOutcome: result.turnOutcome,
        persistedAssistantMatches: conversation.messages.filter((message) => message.role === "assistant").at(-1)?.content === displayed,
        scriptedFixtureOnly: true } });
  } finally { await demo.cleanup(); }
}

{
  const demo = await runCase("h1-question-rewrite", "northstar-v4-g03-h2-question", "g03-h2-question-");
  try {
    const session = await readSession(demo);
    const run = await runIntent(demo, session, "每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。");
    const result = run.events.find((event) => event.type === "result")?.result;
    assert.ok(result, JSON.stringify(run.events.at(-1)));
    const state = (await request(demo, session, "/api/state")).body;
    const conversation = (await request(demo, session, "/api/conversation")).body;
    const scope = state.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.status === "open");
    assert.ok(scope);
    const linked = conversation.messages.find((message) => message.messageId === scope.questionMessageIds[0]);
    assert.ok(linked);
    const displayed = result.final?.text ?? "";
    assert.equal(displayed.split(QUESTION).length - 1, 1, "the prepared question is visible exactly once");
    assert.equal(displayed.includes("你列出的開支，打算當作每月預算"), false,
      "the paraphrased duplicate is not presented with the linked prepared question");
    assert.equal(linked.content, displayed, "the linked assistant Message ID identifies the actual displayed content");
    assert.equal(result.turnOutcome?.items?.[0]?.status, "pending-captured");
    assert.equal(result.turnOutcome?.items?.[0]?.receiptId ?? null, null,
      "pending captures have no financial-record receipt");
    report.cases.push({ id: "H2-QUESTION-ONCE-AND-PENDING-NOT-BUDGET", expected: "one linked question; pending status is not a saved budget",
      actual: { displayed, scopeId: scope.scopeId, questionMessageId: linked.messageId,
        questionOccurrences: displayed.split(QUESTION).length - 1, pendingCaptureCount: state.planning.pendingMonthlyCashflowCaptures.length,
        savedBudgetCount: state.planning.monthlyCashflowRecords.filter((item) => item.status === "saved" && item.recordKind === "budget").length,
        turnOutcome: result.turnOutcome, scriptedFixtureOnly: true } });
  } finally { await demo.cleanup(); }
}

await mkdir(evidenceDirectory, { recursive: true });
const artifactPath = path.join(evidenceDirectory, "scripted-runtime-http.json");
await writeFile(artifactPath, JSON.stringify(report, null, 2) + "\n", "utf8");
process.stdout.write(`PASS: G03-H2 scripted Runtime/HTTP negative cases (${report.cases.length})\nEvidence: ${artifactPath}\n`);
