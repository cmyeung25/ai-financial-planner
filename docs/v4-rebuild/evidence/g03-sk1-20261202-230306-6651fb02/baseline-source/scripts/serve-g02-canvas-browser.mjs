import { appendFile, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidencePath = path.join(rootDirectory, "docs", "v4-rebuild", "evidence", "g02-r2", "canvas-browser-state.jsonl");
const demo = await startPortlessE2EDemo({
  routeName: "northstar-v4-g02-canvas",
  serverPath: path.join(rootDirectory, "src", "server.mjs"),
  dataPrefix: "northstar-v4-g02-canvas-",
  envOverrides: {
    NORTHSTAR_INTAKE_RECONCILIATION: "on",
    NORTHSTAR_ADVISOR_PROVIDER: "synthetic-local-fixture"
  }
});

const { baseUrl, dataDirectory, fetch: fetchPortless } = demo;
const pageResponse = await fetchPortless(baseUrl + "/");
const pageHtml = await pageResponse.text();
if (!pageResponse.ok) throw new Error("Synthetic Canvas browser page failed with HTTP " + pageResponse.status);
const token = pageHtml.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
if (!token) throw new Error("Synthetic Canvas browser session did not expose a local session token.");

await writeFile(evidencePath, "", "utf8");
let lastSignature = null;
let sampling = Promise.resolve();

async function sampleStore() {
  const response = await fetchPortless(baseUrl + "/api/state", { headers: { "X-Northstar-Session": token } });
  if (!response.ok) throw new Error("Canvas state readback failed with HTTP " + response.status);
  const apiState = await response.json();
  const diskState = JSON.parse(await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8"));
  const facts = (diskState.planning?.financialFacts ?? []).map((fact) => ({
    recordId: fact.factId,
    fieldId: fact.fieldId,
    value: fact.value,
    unit: fact.unit,
    currency: fact.currency,
    cadence: fact.cadence,
    status: fact.status
  }));
  const cashflowRecords = (diskState.planning?.monthlyCashflowRecords ?? []).map((record) => ({
    recordId: record.recordId,
    recordKind: record.recordKind,
    flowType: record.flowType,
    categoryId: record.categoryId,
    month: record.month,
    amountMinor: record.amountMinor,
    currency: record.currency,
    status: record.status,
    supersedesRecordId: record.supersedesRecordId
  }));
  const cashflowReceipts = (diskState.planning?.receipts ?? []).filter((receipt) => receipt.entityType === "monthly_cashflow_record")
    .map((receipt) => ({
      receiptId: receipt.receiptId,
      entityId: receipt.entityId,
      entityType: receipt.entityType,
      command: receipt.command
    }));
  const revisionChain = (diskState.revisions ?? []).map((revision) => ({
    revisionId: revision.revisionId,
    revisionNumber: revision.revisionNumber,
    command: revision.command,
    cashflowRecordIds: revision.cashflowRecordIds ?? []
  }));
  const apiCashflowRecords = (apiState.planning?.monthlyCashflowRecords ?? []).map((record) => ({
    recordId: record.recordId,
    recordKind: record.recordKind,
    flowType: record.flowType,
    categoryId: record.categoryId,
    month: record.month,
    amountMinor: record.amountMinor,
    currency: record.currency,
    status: record.status,
    supersedesRecordId: record.supersedesRecordId
  }));
  const apiCashflowReceipts = (apiState.planning?.receipts ?? []).filter((receipt) => receipt.entityType === "monthly_cashflow_record")
    .map((receipt) => ({
      receiptId: receipt.receiptId,
      entityId: receipt.entityId,
      entityType: receipt.entityType,
      command: receipt.command
    }));
  const evidence = {
    observedAt: new Date().toISOString(),
    planId: apiState.plan.planId,
    activeRevisionId: apiState.plan.activeRevisionId,
    revisionNumber: apiState.plan.revisionNumber,
    factRecords: facts,
    cashflowRecords,
    cashflowReceipts,
    revisionChain,
    apiMatchesDisk: apiState.plan.activeRevisionId === diskState.plan.activeRevisionId &&
      apiState.plan.revisionNumber === diskState.plan.revisionNumber &&
      JSON.stringify(apiState.planning?.financialFacts ?? []) === JSON.stringify(diskState.planning?.financialFacts ?? []) &&
      JSON.stringify(apiCashflowRecords) === JSON.stringify(cashflowRecords) &&
      JSON.stringify(apiCashflowReceipts) === JSON.stringify(cashflowReceipts)
  };
  const signature = JSON.stringify({
    planId: evidence.planId,
    activeRevisionId: evidence.activeRevisionId,
    revisionNumber: evidence.revisionNumber,
    factRecords: evidence.factRecords,
    cashflowRecords: evidence.cashflowRecords,
    cashflowReceipts: evidence.cashflowReceipts,
    revisionChain: evidence.revisionChain
  });
  if (signature !== lastSignature) {
    lastSignature = signature;
    await appendFile(evidencePath, JSON.stringify(evidence) + "\n", "utf8");
  }
}

await sampleStore();
const interval = setInterval(() => {
  sampling = sampling.then(sampleStore).catch((error) => appendFile(evidencePath,
    JSON.stringify({ observedAt: new Date().toISOString(), sampleError: error.message }) + "\n", "utf8"));
}, 500);
interval.unref?.();

process.stdout.write(JSON.stringify({
  status: "ready",
  url: baseUrl,
  providerMode: "synthetic-local-fixture",
  featureFlag: "NORTHSTAR_INTAKE_RECONCILIATION=on",
  isolatedDataDirectory: dataDirectory,
  stateEvidencePath: evidencePath
}) + "\n");

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  clearInterval(interval);
  await sampling;
  await sampleStore();
  await demo.cleanup();
  process.stdout.write(JSON.stringify({ status: "stopped", stateEvidencePath: evidencePath }) + "\n");
  process.exitCode = 0;
}

process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  if (chunk.split(/\r?\n/u).some((line) => line.trim().toLowerCase() === "stop")) void stop();
});
process.stdin.resume();
process.on("SIGINT", () => { void stop(); });
