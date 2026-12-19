import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = path.join(rootDirectory, process.argv.includes("--built") ? "dist" : ".", "src", "server.mjs");
const demo = await startPortlessE2EDemo({
  routeName: "northstar-v4-verify-facts",
  serverPath,
  dataPrefix: "northstar-v4-dialogue-facts-"
});
const { dataDirectory, baseUrl } = demo;
const fetchThroughPortless = demo.fetch;

async function request(url, options = {}) {
  const response = await fetchThroughPortless(url, options);
  const body = options.text ? await response.text() : await response.json();
  return { response, body };
}

async function post(route, token, origin, body) {
  return request(baseUrl + route, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, "X-Northstar-Session": token },
    body: JSON.stringify(body)
  });
}

function parseTerminalEvent(text) {
  const events = [];
  for (const frame of text.split(/\r?\n\r?\n/u)) {
    const data = frame.split(/\r?\n/u).find((line) => line.startsWith("data: "));
    if (!data) continue;
    const event = JSON.parse(data.slice(6));
    events.push(event);
    if (event.type === "result" || event.type === "error") return { terminal: event, events };
  }
  return null;
}

async function runIntent(token, origin, text) {
  const started = await post("/api/runs", token, origin, { action: "intent", text });
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  const stream = await request(baseUrl + "/api/runs/" + encodeURIComponent(started.body.runId) + "/events", {
    headers: { "X-Northstar-Session": token, "Last-Event-ID": "0", Accept: "text/event-stream" },
    text: true
  });
  assert.equal(stream.response.status, 200, stream.body);
  const parsed = parseTerminalEvent(stream.body);
  assert.ok(parsed, "the conversation flow returns a terminal result over SSE");
  assert.equal(parsed.terminal.type, "result", JSON.stringify(parsed.terminal));
  return { ...parsed.terminal.result, streamEvents: parsed.events };
}

async function readState(token) {
  const result = await request(baseUrl + "/api/state", { headers: { "X-Northstar-Session": token } });
  assert.equal(result.response.status, 200);
  return result.body;
}

async function run() {
  const page = await request(baseUrl + "/", { text: true });
  assert.equal(page.response.status, 200);
  const token = page.body.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
  assert.ok(token, "the local page provides its process-scoped session token");
  const origin = new URL(baseUrl).origin;
  const health = await request(baseUrl + "/api/health", { headers: { "X-Northstar-Session": token } });
  assert.equal(health.body.providerMode, "synthetic-local-fixture");
  assert.equal(health.body.modelConfigured, false, "this smoke test does not claim live LLM quality");

  const firstText = "我們家庭每月實收收入為 HKD 55,000";
  const first = await runIntent(token, origin, firstText);
  assert.equal(first.financialFactSave?.type, "financial-fact-batch-save");
  assert.equal(first.financialFactSave?.status, "ok");
  assert.equal(first.form, null, "a clear single fact is saved without forcing a form or second confirmation");
  assert.match(first.final.text, /記下/u);
  assert.ok(first.streamEvents.some((event) => event.type === "financial-fact-save" && event.status === "saved"));

  const firstState = await readState(token);
  assert.equal(firstState.plan.revisionNumber, 1);
  let incomeFacts = firstState.planning.financialFacts.filter((fact) => fact.fieldId === "monthly_income");
  assert.equal(incomeFacts.length, 1);
  assert.equal(incomeFacts[0].value, "5500000");
  assert.equal(incomeFacts[0].currency, "HKD");
  assert.equal(incomeFacts[0].cadence, "monthly");
  assert.equal(incomeFacts[0].status, "saved");

  const personalIncome = await runIntent(token, origin, "我的月薪是 HKD 50,000");
  assert.equal(personalIncome.financialFactSave, null, "the legacy synthetic model does not infer household scope from an individual salary");
  assert.equal((await readState(token)).plan.revisionNumber, 1);

  const thirdParty = await runIntent(token, origin, "我朋友的家庭每月實收收入為 HKD 60,000");
  assert.equal(thirdParty.financialFactSave, null, "third-party figures are not saved to the active household");
  assert.equal((await readState(token)).plan.revisionNumber, 1);

  const correctionText = "更正：我們家庭每月實收收入為 HKD 60,000";
  const correction = await runIntent(token, origin, correctionText);
  assert.equal(correction.financialFactSave?.status, "ok");
  const correctedState = await readState(token);
  assert.equal(correctedState.plan.revisionNumber, 2);
  incomeFacts = correctedState.planning.financialFacts.filter((fact) => fact.fieldId === "monthly_income");
  assert.equal(incomeFacts.filter((fact) => fact.status === "saved").length, 1);
  assert.equal(incomeFacts.find((fact) => fact.status === "saved").value, "6000000");
  assert.equal(incomeFacts.find((fact) => fact.status === "superseded").value, "5500000");

  const currentFact = incomeFacts.find((fact) => fact.status === "saved");
  const retire = await post("/api/financial-facts/retire/prepare", token, origin, { factId: currentFact.factId });
  assert.equal(retire.response.status, 200, JSON.stringify(retire.body));
  assert.equal(retire.body.type, "financial-fact-retire-candidate");
  const removed = await post("/api/financial-facts/retire/confirm", token, origin, {
    draftId: retire.body.candidate.draftId,
    confirmationToken: retire.body.candidate.confirmationToken,
    confirmed: true
  });
  assert.equal(removed.response.status, 200, JSON.stringify(removed.body));
  assert.equal(removed.body.type, "financial-fact-retire");
  const afterRemoval = await readState(token);
  assert.equal(afterRemoval.planning.financialFacts.filter((fact) => fact.status === "saved").length, 0);
  assert.equal(afterRemoval.planning.financialFacts.find((fact) => fact.factId === currentFact.factId).status, "superseded",
    "removal makes the value inactive while retaining the older plan history");

  const persistedText = await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8");
  assert.equal(persistedText.includes(firstText), false, "the financial record does not copy the full transcript");
  assert.equal(persistedText.includes(correctionText), false, "the financial record does not copy correction text");
  const appSource = await (await fetchThroughPortless(baseUrl + "/app.js")).text();
  assert.ok(appSource.includes("財務資料"));
  assert.ok(appSource.includes("從計劃移除"));
  assert.equal(appSource.includes("等你確認後記錄"), false, "new current facts are not held behind a confirmation stage");

  process.stdout.write("PASS: synthetic direct save, source-safe persistence, correction, removal, and truthful scope handling; live LLM/visual quality remain untested\n");
}

try {
  await run();
} catch (error) {
  process.stderr.write("FAIL: " + error.stack + "\n");
  process.exitCode = 1;
} finally {
  try {
    await demo.cleanup();
  } catch (error) {
    process.stderr.write("CLEANUP FAILED: " + error.message + "\n");
    process.exitCode = 1;
  }
}
