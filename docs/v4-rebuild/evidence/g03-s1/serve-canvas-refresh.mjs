import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../../../../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const evidencePath = path.join(path.dirname(fileURLToPath(import.meta.url)), "canvas-refresh-http.json");
const demo = await startPortlessE2EDemo({
  routeName: "northstar-g03-s1-canvas-refresh",
  serverPath: path.join(rootDirectory, "src", "server.mjs"),
  dataPrefix: "northstar-v4-g03-s1-canvas-",
  envOverrides: {
    NORTHSTAR_ADVISOR_PROVIDER: "synthetic-local-fixture",
    NORTHSTAR_INTAKE_RECONCILIATION: "on"
  }
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await demo.cleanup();
  process.stdout.write("STOPPED: task-owned Portless route, proxy and temporary LocalStore were cleaned up.\n");
  process.exit(0);
}

try {
  const page = await demo.fetch(demo.baseUrl + "/");
  if (!page.ok) throw new Error("Canvas page returned HTTP " + page.status);
  const html = await page.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
  if (!token) throw new Error("Local browser session token is missing from the synthetic page.");
  const headers = { "X-Northstar-Session": token };
  const beforeResponse = await demo.fetch(demo.baseUrl + "/api/state", { headers });
  if (!beforeResponse.ok) throw new Error("Initial /api/state read failed with HTTP " + beforeResponse.status);
  const before = await beforeResponse.json();
  const month = before.currentHongKongMonth;
  const writeResponse = await demo.fetch(demo.baseUrl + "/api/cashflow/batch/record", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json", Origin: new URL(demo.baseUrl).origin },
    body: JSON.stringify({
      recordKind: "budget",
      month,
      requestId: "g03-s1-canvas-refresh-synthetic",
      entries: [{ flowType: "expense", categoryId: "other", customLabel: "Synthetic refresh check", amount: "1,234.00" }]
    })
  });
  const write = await writeResponse.json();
  if (!writeResponse.ok || write.status !== "saved") throw new Error("Synthetic HTTP cashflow write failed: " + JSON.stringify(write));

  const apiResponse = await demo.fetch(demo.baseUrl + "/api/state", { headers });
  if (!apiResponse.ok) throw new Error("Post-write /api/state reread failed with HTTP " + apiResponse.status);
  const apiState = await apiResponse.json();
  const disk = JSON.parse(await readFile(path.join(demo.dataDirectory, "northstar-v4.json"), "utf8"));
  const recordId = write.records?.[0]?.recordId;
  const apiRecord = apiState.planning.monthlyCashflowRecords.find((record) => record.recordId === recordId);
  const diskRecord = disk.planning.monthlyCashflowRecords.find((record) => record.recordId === recordId);
  const diskReceipt = disk.planning.receipts.find((receipt) => receipt.entityId === recordId && receipt.entityType === "monthly_cashflow_record");
  if (!apiRecord || !diskRecord || !diskReceipt) throw new Error("Tool-independent HTTP write is missing from API/disk Store readback.");
  if (apiRecord.amountMinor !== "123400" || diskRecord.amountMinor !== "123400" || apiRecord.status !== "saved" || diskRecord.status !== "saved") {
    throw new Error("Synthetic cashflow API/Store readback does not match the expected record.");
  }
  const result = {
    observedAt: new Date().toISOString(),
    route: demo.baseUrl,
    providerMode: "synthetic-local-fixture",
    browserPageStatus: page.status,
    initialStateStatus: beforeResponse.status,
    writeStatus: writeResponse.status,
    apiReadbackStatus: apiResponse.status,
    planId: apiState.plan.planId,
    month,
    recordKind: apiRecord.recordKind,
    flowType: apiRecord.flowType,
    categoryId: apiRecord.categoryId,
    label: apiRecord.customLabel,
    amountMinor: apiRecord.amountMinor,
    currency: apiRecord.currency,
    recordId,
    revisionNumber: apiState.plan.revisionNumber,
    receiptId: diskReceipt.receiptId,
    apiMatchesDisk: apiRecord.recordId === diskRecord.recordId && apiRecord.amountMinor === diskRecord.amountMinor &&
      apiState.plan.activeRevisionId === disk.plan.activeRevisionId && apiState.plan.revisionNumber === disk.plan.revisionNumber,
    liveModelCalled: false,
    temporaryStoreRemovedOnStop: true
  };
  if (!result.apiMatchesDisk) throw new Error("HTTP Store and on-disk Store revision mismatch.");
  await writeFile(evidencePath, JSON.stringify(result, null, 2) + "\n", "utf8");
  process.stdout.write("READY " + JSON.stringify({ route: demo.baseUrl, providerMode: result.providerMode, recordKind: result.recordKind,
    month, recordId, receiptId: result.receiptId, apiMatchesDisk: result.apiMatchesDisk, evidencePath }) + "\n");
} catch (error) {
  await demo.cleanup();
  throw error;
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  if (chunk.split(/\r?\n/u).some((line) => line.trim().toLowerCase() === "stop")) void stop();
});
process.stdin.resume();
process.on("SIGINT", () => { void stop(); });
