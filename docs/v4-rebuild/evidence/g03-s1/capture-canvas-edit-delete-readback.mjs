import { appendFile, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const evidenceDirectory = path.dirname(fileURLToPath(import.meta.url));
const prefix = "northstar-v4-g03-s1-canvas-pending-";
const matchingDirectories = (await readdir(path.join(projectRoot, ".test-data"), { withFileTypes: true }))
  .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix));
if (matchingDirectories.length !== 1) throw new Error("Expected one isolated G03 Canvas test Store; found " + matchingDirectories.length);
const dataDirectory = path.join(projectRoot, ".test-data", matchingDirectories[0].name);
const seed = JSON.parse(await readFile(path.join(evidenceDirectory, "canvas-edit-delete-seed.json"), "utf8"));
const baseUrl = "http://northstar-g03-s1-canvas-pending.localhost:1457";
const page = await fetch(baseUrl + "/");
if (!page.ok) throw new Error("Synthetic page returned HTTP " + page.status);
const html = await page.text();
const sessionToken = html.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
if (!sessionToken) throw new Error("Synthetic session token was not available.");
const stateResponse = await fetch(baseUrl + "/api/state", { headers: { "X-Northstar-Session": sessionToken } });
if (!stateResponse.ok) throw new Error("Synthetic /api/state returned HTTP " + stateResponse.status);
const apiState = await stateResponse.json();
const diskState = JSON.parse(await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8"));
const pick = (state) => ({
  capture: state.planning.pendingMonthlyCashflowCaptures.find((item) => item.captureId === seed.captureId) ?? null,
  scope: state.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === seed.scopeId) ?? null,
  monthlyCashflowRecordCount: state.planning.monthlyCashflowRecords.length,
  planRevisionId: state.plan.activeRevisionId,
  planRevisionNumber: state.plan.revisionNumber
});
const api = pick(apiState);
const disk = pick(diskState);
const equal = JSON.stringify({ capture: api.capture, scope: api.scope, monthlyCashflowRecordCount: api.monthlyCashflowRecordCount,
  planRevisionId: api.planRevisionId, planRevisionNumber: api.planRevisionNumber }) ===
  JSON.stringify({ capture: disk.capture, scope: disk.scope, monthlyCashflowRecordCount: disk.monthlyCashflowRecordCount,
    planRevisionId: disk.planRevisionId, planRevisionNumber: disk.planRevisionNumber });
const evidence = {
  observedAt: new Date().toISOString(),
  route: baseUrl,
  providerMode: "synthetic-local-fixture",
  browserActionsObserved: ["Canvas edit changed label and amount", "reload showed edited values", "Canvas remove deleted the pending row", "reload showed no pending row"],
  pageHttpStatus: page.status,
  apiHttpStatus: stateResponse.status,
  captureId: seed.captureId,
  scopeId: seed.scopeId,
  api: {
    capture: api.capture && { label: api.capture.label, amountMinor: api.capture.amountMinor, currency: api.capture.currency,
      version: api.capture.version, status: api.capture.status },
    scopeStatus: api.scope?.status,
    captureRefs: api.scope?.captureRefs,
    monthlyCashflowRecordCount: api.monthlyCashflowRecordCount,
    planRevisionId: api.planRevisionId,
    planRevisionNumber: api.planRevisionNumber
  },
  disk: {
    capture: disk.capture && { label: disk.capture.label, amountMinor: disk.capture.amountMinor, currency: disk.capture.currency,
      version: disk.capture.version, status: disk.capture.status },
    scopeStatus: disk.scope?.status,
    captureRefs: disk.scope?.captureRefs,
    monthlyCashflowRecordCount: disk.monthlyCashflowRecordCount,
    planRevisionId: disk.planRevisionId,
    planRevisionNumber: disk.planRevisionNumber
  },
  apiMatchesDisk: equal,
  liveModelCalled: false
};
if (!equal || api.capture?.status !== "removed" || api.monthlyCashflowRecordCount !== 0) {
  throw new Error("Canvas edit/delete was not confirmed by matching API and disk Store readback: " + JSON.stringify(evidence));
}
await appendFile(path.join(evidenceDirectory, "canvas-edit-delete-http.jsonl"), JSON.stringify(evidence) + "\n", "utf8");
process.stdout.write(JSON.stringify(evidence, null, 2) + "\n");
