import { appendFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalStore } from "../../../../src/persistence/local-store.mjs";
import { createConversationStore } from "../../../../src/persistence/conversation-store.mjs";
import { createCapabilityCatalog } from "../../../../src/platform/capabilities.mjs";
import { startPortlessE2EDemo } from "../../../../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const evidencePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "canvas-edit-delete-http.jsonl");
const demo = await startPortlessE2EDemo({
  routeName: "northstar-g03-s1-canvas-pending",
  serverPath: path.join(rootDirectory, "src", "server.mjs"),
  dataPrefix: "northstar-v4-g03-s1-canvas-pending-",
  prepareDataDirectory: async (dataDirectory) => {
    const store = await createLocalStore(dataDirectory, { planId: "plan-local-default" });
    const conversationStore = await createConversationStore(dataDirectory, "plan-local-default");
    const source = await conversationStore.startTurn("每月開支：Synthetic rent pending HKD 8,000。");
    const answer = await conversationStore.appendAssistant("Synthetic rent pending 是預算還是已發生的實際開支？", {
      turnId: source.turnId,
      contextIncluded: true
    });
    const sourceMessage = { messageId: source.messageId, role: "user", content: "每月開支：Synthetic rent pending HKD 8,000。" };
    const conversationId = source.conversationId;
    const catalog = createCapabilityCatalog({
      store,
      getCandidate: () => null,
      setCandidate: () => {},
      getScenarioCandidate: () => null,
      getActualCandidate: () => null,
      setActualCandidate: () => {},
      getActiveConversationId: () => conversationId,
      listConversationIds: async () => [conversationId]
    });
    const context = (runId, messageId, currentUserText) => ({
      planId: "plan-local-default", conversationId, runId, toolCallId: "tool-" + runId, messageId,
      currentUserText, history: [], intakeCoverageSourceMessages: [sourceMessage]
    });
    const captured = await catalog.execute("cashflow.capture_pending_expenses", {
      items: [{ label: "Synthetic rent pending", sourceExcerpt: "Synthetic rent pending HKD 8,000" }]
    }, context("g03-canvas-capture", source.messageId, sourceMessage.content));
    const capture = captured.result.captures[0];
    const opened = await catalog.execute("cashflow.open_expense_purpose_scope", { captureIds: [capture.captureId] },
      context("g03-canvas-scope", source.messageId, sourceMessage.content));
    await store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: source.messageId,
      conversationId, questionMessageId: answer.message.messageId });
    await writeFile(path.join(path.dirname(fileURLToPath(import.meta.url)), "canvas-edit-delete-seed.json"), JSON.stringify({
      captureId: capture.captureId, scopeId: opened.result.scopeId, sourceMessageId: source.messageId,
      questionMessageId: answer.message.messageId
    }, null, 2) + "\n", "utf8");
  },
  envOverrides: {
    NORTHSTAR_ADVISOR_PROVIDER: "synthetic-local-fixture",
    NORTHSTAR_INTAKE_RECONCILIATION: "on"
  }
});
const pageResponse = await demo.fetch(demo.baseUrl + "/");
const html = await pageResponse.text();
if (!pageResponse.ok) throw new Error("Synthetic Canvas page returned HTTP " + pageResponse.status);
const token = html.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
if (!token) throw new Error("Synthetic local session token was not available.");
const headers = { "X-Northstar-Session": token };
const conversationResponse = await demo.fetch(demo.baseUrl + "/api/conversation", { headers });
if (!conversationResponse.ok) throw new Error("Could not read the active synthetic conversation.");
const conversationId = (await conversationResponse.json()).conversationId;
const seed = JSON.parse(await readFile(path.join(path.dirname(fileURLToPath(import.meta.url)), "canvas-edit-delete-seed.json"), "utf8"));
const captureId = seed.captureId;
const scopeId = seed.scopeId;
await appendFile(evidencePath, "", "utf8");

async function snapshot(label) {
  const apiResponse = await demo.fetch(demo.baseUrl + "/api/state", { headers });
  if (!apiResponse.ok) throw new Error("/api/state failed with HTTP " + apiResponse.status);
  const apiState = await apiResponse.json();
  const diskState = JSON.parse(await readFile(path.join(demo.dataDirectory, "northstar-v4.json"), "utf8"));
  const apiCapture = apiState.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === captureId);
  const diskCapture = diskState.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === captureId);
  const apiScope = apiState.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === scopeId);
  const diskScope = diskState.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === scopeId);
  const hasNoCashflowRows = apiState.planning.monthlyCashflowRecords.length === 0 && diskState.planning.monthlyCashflowRecords.length === 0;
  const row = {
    observedAt: new Date().toISOString(), label, route: demo.baseUrl,
    captureId, apiCapture: apiCapture ? { label: apiCapture.label, amountMinor: apiCapture.amountMinor,
      currency: apiCapture.currency, version: apiCapture.version, status: apiCapture.status } : null,
    diskCapture: diskCapture ? { label: diskCapture.label, amountMinor: diskCapture.amountMinor,
      currency: diskCapture.currency, version: diskCapture.version, status: diskCapture.status } : null,
    scopeId, apiScope: apiScope ? { status: apiScope.status, captureRefs: apiScope.captureRefs, receiptId: apiScope.receiptId } : null,
    diskScope: diskScope ? { status: diskScope.status, captureRefs: diskScope.captureRefs, receiptId: diskScope.receiptId } : null,
    apiMatchesDisk: JSON.stringify(apiCapture) === JSON.stringify(diskCapture) && JSON.stringify(apiScope) === JSON.stringify(diskScope),
    noCashflowRecords: hasNoCashflowRows
  };
  await appendFile(evidencePath, JSON.stringify(row) + "\n", "utf8");
  process.stdout.write("SNAPSHOT " + JSON.stringify({ label, captureId: row.captureId, capture: row.apiCapture,
    scopeId, scopeStatus: row.apiScope?.status, apiMatchesDisk: row.apiMatchesDisk, noCashflowRecords: row.noCashflowRecords }) + "\n");
  return row;
}

await snapshot("seeded-before-browser-edit");
process.stdout.write("READY " + JSON.stringify({ route: demo.baseUrl, providerMode: "synthetic-local-fixture",
  captureId, scopeId, evidencePath }) + "\n");

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await snapshot("final-before-cleanup");
  await demo.cleanup();
  process.stdout.write("STOPPED: only this task's Portless route, proxy and temporary Store were removed.\n");
  process.exit(0);
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  for (const line of chunk.split(/\r?\n/u).map((item) => item.trim().toLowerCase())) {
    if (line === "snapshot") void snapshot("browser-checkpoint");
    else if (line === "check-stale") {
      process.stdout.write("STALE_CHECK_UNAVAILABLE: use the typed capability test for stale-version rejection.\n");
    } else if (line === "stop") void stop();
  }
});
process.stdin.resume();
process.on("SIGINT", () => { void stop(); });
