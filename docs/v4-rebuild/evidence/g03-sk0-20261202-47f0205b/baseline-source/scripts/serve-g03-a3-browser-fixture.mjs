import { randomUUID } from "node:crypto";
import { access, copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDirectory = process.env.NORTHSTAR_G03_A3_BROWSER_EVIDENCE_DIRECTORY
  ? path.resolve(process.env.NORTHSTAR_G03_A3_BROWSER_EVIDENCE_DIRECTORY) : null;
if (!evidenceDirectory) throw new Error("Set NORTHSTAR_G03_A3_BROWSER_EVIDENCE_DIRECTORY to a new unique evidence directory.");
await mkdir(evidenceDirectory, { recursive: false });
const runToken = randomUUID();
const route = `ns-a3-browser-${runToken.replaceAll("-", "").slice(-8)}`;
const demo = await startPortlessE2EDemo({
  routeName: route,
  serverPath: path.join(root, "src", "server.mjs"),
  dataPrefix: "g03-a3-browser-",
  envOverrides: {
    NODE_ENV: "test",
    NORTHSTAR_TEST_ADVISOR_MODULE: path.join(root, "test-support", "g03-a3-terminal-model.mjs"),
    NORTHSTAR_TEST_ADVISOR_SCENARIO: "a3-readonly-success",
    NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
    NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
    NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
    NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1",
    NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE: "shadow",
    NORTHSTAR_G03_A1_REPLY_CONTRACT: "strict"
  }
});
const manifest = { suite: "G03-A3 isolated synthetic Browser reload", route: `${route}.localhost`, baseUrl: demo.baseUrl,
  port: new URL(demo.baseUrl).port, dataDirectory: demo.dataDirectory, nodePid: demo.child.pid,
  syntheticOnly: true, providerCalls: 0, model: "scripted-g03-a3-terminal-fixture", storeSchema: "V14",
  maxRuntimeToolSteps: 10,
  featureFlags: { expensePurposeScopeV2: true, harnessReliabilityV1: true,
    harnessMinimalContext: true, explicitBudgetForceMode: "shadow", replyContract: "strict" },
  startedAt: new Date().toISOString() };
await writeFile(path.join(evidenceDirectory, "browser-service-manifest.json"), JSON.stringify(manifest, null, 2) + "\n",
  { flag: "wx", encoding: "utf8" });
console.log(JSON.stringify(manifest));

let stopping = false;
const stop = async () => {
  if (stopping) return;
  stopping = true;
  try {
    const landing = await demo.fetch(demo.baseUrl + "/");
    const html = await landing.text();
    const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
    if (!token) throw new Error("Could not establish a browser fixture session for readback.");
    const headers = { "X-Northstar-Session": token };
    const conversationResponse = await demo.fetch(demo.baseUrl + "/api/conversation", { headers });
    const stateResponse = await demo.fetch(demo.baseUrl + "/api/state", { headers });
    if (!conversationResponse.ok || !stateResponse.ok) throw new Error("Could not read isolated Browser fixture state before cleanup.");
    const conversation = await conversationResponse.json();
    const state = await stateResponse.json();
    const readback = {
      capturedAt: new Date().toISOString(),
      conversationId: conversation.conversationId ?? null,
      messages: (conversation.messages ?? []).map(({ messageId, turnId, role, content, terminalStatus }) =>
        ({ messageId, turnId, role, content, terminalStatus })),
      activeRevisionId: state.plan?.activeRevisionId ?? null,
      monthlyCashflowRecordCount: state.planning?.monthlyCashflowRecords?.length ?? null,
      pendingCaptureCount: state.planning?.pendingMonthlyCashflowCaptures?.length ?? null,
      syntheticOnly: true
    };
    await writeFile(path.join(evidenceDirectory, "browser-store-readback.json"), JSON.stringify(readback, null, 2) + "\n",
      { flag: "wx", encoding: "utf8" });
    await copyFile(path.join(demo.dataDirectory, "g03-a3-scripted-model-ledger.jsonl"),
      path.join(evidenceDirectory, "model-ledger.jsonl"));
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  await demo.cleanup();
  await writeFile(path.join(evidenceDirectory, "browser-service-stopped.txt"), `stoppedAt=${new Date().toISOString()}\n`,
    { flag: "wx", encoding: "utf8" });
  process.exit(0);
};
process.once("SIGINT", () => { void stop(); });
process.once("SIGTERM", () => { void stop(); });
const stopFile = path.join(evidenceDirectory, "stop-browser-fixture.request");
while (!stopping) {
  try {
    await access(stopFile);
    await stop();
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
