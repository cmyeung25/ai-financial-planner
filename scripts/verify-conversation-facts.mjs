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
  const frames = text.split(/\r?\n\r?\n/u);
  for (const frame of frames) {
    const data = frame.split(/\r?\n/u).find((line) => line.startsWith("data: "));
    if (!data) continue;
    const event = JSON.parse(data.slice(6));
    if (event.type === "result" || event.type === "error") return event;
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
  const terminal = parseTerminalEvent(stream.body);
  assert.ok(terminal, "the conversation flow returns a terminal result over SSE");
  assert.equal(terminal.type, "result", JSON.stringify(terminal));
  return terminal.result;
}

async function run() {
  const page = await request(baseUrl + "/", { text: true });
  assert.equal(page.response.status, 200);
  const token = page.body.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
  assert.ok(token, "the local page provides its process-scoped session token");
  const origin = new URL(baseUrl).origin;
  const health = await request(baseUrl + "/api/health", { headers: { "X-Northstar-Session": token } });
  assert.equal(health.body.providerMode, "synthetic-local-fixture");
  assert.equal(health.body.modelConfigured, false, "the demo states that a live model is not connected");

  const userText = "我們家庭每月實收收入為 HKD 55,000";
  const savedResult = await runIntent(token, origin, userText);
  assert.equal(savedResult.conversationFactSave.status, "saved");
  assert.equal(savedResult.form, null, "a single clear fact does not force the user through a form");
  assert.match(savedResult.final.text, /記下/u);
  const savedState = await request(baseUrl + "/api/state", { headers: { "X-Northstar-Session": token } });
  assert.equal(savedState.body.plan.revisionNumber, 1);
  assert.equal(savedState.body.facts.monthly_income.amountCents, "5500000");
  assert.equal(savedState.body.facts.monthly_income.sourceLabel, "你在對話中提供");
  assert.equal(savedState.body.facts.monthly_income.ownerId, null);
  assert.equal(savedState.body.facts.monthly_income.payerId, null);
  assert.equal(savedState.body.lastReceipt.command, "conversation-fact-auto-save");

  const personalIncome = await runIntent(token, origin, "我的月薪是 HKD 50,000");
  assert.equal(personalIncome.conversationFactSave, null);
  assert.equal(personalIncome.form, null);
  assert.match(personalIncome.final.text, /個人收入還是家庭合計/u);
  const grossIncome = await runIntent(token, origin, "我們家庭每月收入為 HKD 50,000");
  assert.equal(grossIncome.conversationFactSave, null);
  assert.equal(grossIncome.form, null);
  assert.match(grossIncome.final.text, /扣稅後的實收/u);

  const thirdParty = await runIntent(token, origin, "我朋友的家庭每月實收收入為 HKD 60,000");
  assert.equal(thirdParty.conversationFactSave, null);
  assert.equal(thirdParty.form, null, "third-party finances are neither saved nor placed in the user's form");
  const afterClarifications = await request(baseUrl + "/api/state", { headers: { "X-Northstar-Session": token } });
  assert.equal(afterClarifications.body.plan.revisionNumber, 1);
  assert.equal(afterClarifications.body.facts.monthly_income.amountCents, "5500000");

  const conflictResult = await runIntent(token, origin, "更正：我們家庭每月實收收入為 HKD 60,000");
  assert.equal(conflictResult.conversationFactSave.status, "needs_review");
  const afterConflict = await request(baseUrl + "/api/state", { headers: { "X-Northstar-Session": token } });
  assert.equal(afterConflict.body.plan.revisionNumber, 1);
  assert.equal(afterConflict.body.facts.monthly_income.amountCents, "5500000", "a different saved amount is never overwritten silently");

  const scenario = await runIntent(token, origin, "我想比較搬屋後的新租金 HK$25,000");
  assert.equal(scenario.conversationFactSave, null, "a proposed rent stays in review instead of becoming a current fact");
  assert.equal(scenario.form.formId, "family-budget-v2", "the contextual form remains available as an optional companion");
  assert.equal(scenario.prefill.target_rent.amountCents, "2500000");

  const undo = await post("/api/facts/conversation-undo", token, origin, { receiptId: savedState.body.lastReceipt.receiptId });
  assert.equal(undo.response.status, 200, JSON.stringify(undo.body));
  assert.equal(undo.body.receipt.command, "undo-conversation-fact-auto-save");
  const undoneState = await request(baseUrl + "/api/state", { headers: { "X-Northstar-Session": token } });
  assert.equal(undoneState.body.plan.revisionNumber, 2);
  assert.equal(Object.hasOwn(undoneState.body.facts, "monthly_income"), false);
  assert.equal(undoneState.body.lastReceipt.changedFields[0].status, "removed");
  const storeText = await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8");
  assert.equal(storeText.includes(userText), false, "the transcript itself is not saved in the local plan");

  const appSource = await (await fetchThroughPortless(baseUrl + "/app.js")).text();
  assert.ok(appSource.includes("撤回剛才的記錄"), "Canvas gives the user an immediate undo action");
  assert.ok(appSource.includes("來源："), "Canvas shows a readable field source");
  assert.ok(appSource.includes("以下資料已記下，會繼續使用"), "forms explain that saved facts stay in place when their inputs are blank");
  assert.ok(appSource.includes("繼續填寫表格"), "conversation can save facts while keeping a paused form available");
  assert.ok(appSource.includes("已加入第 "), "the compact save receipt identifies the saved version");
  assert.equal(appSource.includes("CANVAS CARD"), false, "user-facing cards omit internal product jargon");
  process.stdout.write("PASS: synthetic dialogue fact -> typed capability -> local revision/receipt -> review-on-conflict -> optional form -> undo; transcript stays out of storage\n");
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
