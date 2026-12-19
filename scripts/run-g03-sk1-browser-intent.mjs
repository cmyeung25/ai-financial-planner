import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const instancePath = process.env.NORTHSTAR_SK1_BROWSER_INSTANCE;
const evidenceDirectory = process.env.NORTHSTAR_SK1_BROWSER_EVIDENCE_DIRECTORY;
if (!instancePath || !evidenceDirectory) {
  throw new Error("Set NORTHSTAR_SK1_BROWSER_INSTANCE and NORTHSTAR_SK1_BROWSER_EVIDENCE_DIRECTORY.");
}
const instance = JSON.parse(await readFile(instancePath, "utf8"));
const baseUrl = instance.baseUrl;
const pageResponse = await fetch(baseUrl + "/");
assert.equal(pageResponse.status, 200);
const html = await pageResponse.text();
const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
assert.ok(token, "same Portless Browser fixture must supply a session token");
const origin = new URL(baseUrl).origin;
const headers = {
  "X-Northstar-Session": token,
  "X-Northstar-Plan": instance.planId,
  "X-Northstar-Conversation": instance.conversationId,
  "Content-Type": "application/json",
  Origin: origin
};
const request = async (route, options = {}) => {
  const response = await fetch(baseUrl + route, { ...options, headers: { ...headers, ...(options.headers ?? {}) } });
  const text = await response.text();
  let payload;
  try { payload = JSON.parse(text); } catch { payload = text; }
  if (!response.ok) throw new Error(`${options.method ?? "GET"} ${route} failed (${response.status}): ${text}`);
  return { response, payload };
};
const health = (await request("/api/health")).payload;
assert.equal(health.servedFingerprint, instance.servedFingerprint, "Browser, API and Store must use one served build");
assert.equal(health.advisorContextActivationV1, true);
const userText = "請記錄每月預算：家用 HKD 8,000、交通 HKD 2,500。另想了解買樓前應準備甚麼；假設樓價 HKD 6,000,000、首期 HKD 1,500,000、全期固定年利率 4%、按揭年期 360 個月、每月持有成本 HKD 8,000、成交費用 HKD 200,000，分析 360 個月。";
const started = await request("/api/runs", { method: "POST", body: JSON.stringify({ action: "intent", text: userText }) });
assert.equal(started.response.status, 202);
const runId = started.payload.runId;
const streamResponse = await fetch(baseUrl + `/api/runs/${encodeURIComponent(runId)}/events`, { headers });
assert.equal(streamResponse.status, 200);
const sseText = await streamResponse.text();
const sseEvents = sseText.split(/\r?\n\r?\n/u).flatMap((frame) => {
  const data = frame.replace(/\r\n/gu, "\n").split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart());
  if (!data.length) return [];
  try { return [JSON.parse(data.join("\n"))]; } catch { return []; }
});
const terminals = sseEvents.filter((event) => ["result", "error", "cancelled"].includes(event.type));
assert.equal(terminals.length, 1, "one Browser-originated API run must have one terminal event");
assert.equal(terminals[0].type, "result");
const conversation = (await request("/api/conversation")).payload;
const state = (await request("/api/state")).payload;
const storePath = path.join(instance.dataDirectory, "plans", instance.planId, "northstar-v4.json");
const durableStore = JSON.parse(await readFile(storePath, "utf8"));
const assistantMessage = conversation.messages.filter((message) => message.role === "assistant").at(-1);
const finalText = terminals[0].result?.final?.text ?? null;
assert.ok(assistantMessage, "assistant terminal must persist in Conversation v3");
assert.equal(assistantMessage.content, finalText, "SSE and persisted assistant response must match");
const savedRecords = state.planning.monthlyCashflowRecords.filter((record) =>
  record.status === "saved" && ["household", "transport"].includes(record.categoryId));
const receipts = state.planning.receipts.filter((receipt) => savedRecords.some((record) => record.recordId === receipt.entityId));
assert.equal(savedRecords.length, 2);
assert.equal(receipts.length, 2);
assert.ok(durableStore.revisions.some((revision) => revision.revisionId === state.plan.activeRevisionId));
const trace = sseEvents.filter((event) => event.type === "diagnostic-trace");
const toolSubmissions = trace.filter((event) => event.event === "tool_call_submitted");
const activationCalls = toolSubmissions.filter((event) => event.capabilityId === "advisor.activate_context");
assert.ok(activationCalls.length >= 1);
const artifact = {
  schemaVersion: "northstar-g03-sk1-browser-intent@1.0.0",
  generatedAt: new Date().toISOString(),
  baseUrl,
  routeName: instance.routeName,
  serverPid: instance.pid,
  servedFingerprint: health.servedFingerprint,
  planId: instance.planId,
  conversationId: instance.conversationId,
  storePath,
  model: instance.model,
  providerCalls: 0,
  userText,
  runId,
  terminal: terminals[0],
  toolSubmissions,
  toolResults: trace.filter((event) => event.event === "tool_result"),
  recordReadback: savedRecords.map(({ recordId, recordKind, categoryId, amountMinor, currency, month, revisionId }) =>
    ({ recordId, recordKind, categoryId, amountMinor, currency, month, revisionId })),
  receipts: receipts.map(({ receiptId, entityId, command, revisionId }) => ({ receiptId, entityId, command, revisionId })),
  durableRecordIds: durableStore.planning.monthlyCashflowRecords.map((record) => record.recordId),
  activeRevisionId: state.plan.activeRevisionId,
  conversationMessage: { messageId: assistantMessage.messageId, terminalStatus: assistantMessage.terminalStatus, content: assistantMessage.content },
  sseFinalText: finalText,
  forcedContinuations: trace.filter((event) => event.event === "forced_continuation"),
  browserReloadExpectedToShowPersistedConversation: true,
  strictAdvisorTextMayBeSuppressed: true,
  scriptedFixtureOnly: true
};
await mkdir(evidenceDirectory, { recursive: false }).catch((error) => {
  if (error.code !== "EEXIST") throw error;
});
const artifactPath = path.join(evidenceDirectory, "same-instance-api-run.json");
await writeFile(artifactPath, JSON.stringify(artifact, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
process.stdout.write(JSON.stringify({ status: "PASS_SAME_INSTANCE_API", artifactPath, baseUrl, runId,
  servedFingerprint: health.servedFingerprint, providerCalls: 0, activationCalls: activationCalls.length,
  recordCount: savedRecords.length, receiptCount: receipts.length, assistantMessageId: assistantMessage.messageId,
  terminalType: terminals[0].type, finalText, strictAdvisorTextMayBeSuppressed: true }, null, 2) + "\n");
