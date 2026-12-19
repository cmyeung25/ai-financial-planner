import { spawnSync } from "node:child_process";
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../../../../../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../");
const evidenceRoot = path.dirname(fileURLToPath(import.meta.url));
const credentialDirectory = path.join(root, ".test-data", "northstar-v4-chatgpt-demo-20261018");
const credentialFilePresent = await stat(path.join(credentialDirectory, "chatgpt-credentials.dpapi")).then(() => true, () => false);
const proxyPort = Number(process.env.NORTHSTAR_E2E_PORTLESS_PORT ?? "1464");
const flags = {
  expensePurposeScopeV2: true,
  harnessReliabilityV1: true,
  harnessMinimalContext: true,
  explicitBudgetForceMode: "shadow",
  replyContract: "strict",
  maxRuntimeToolSteps: 10,
  storeSchemaRequired: "northstar-local-store-14"
};
const demo = await startPortlessE2EDemo({
  routeName: "ns-a3r-preflight-" + Date.now().toString(36),
  serverPath: path.join(root, "src", "server.mjs"),
  dataPrefix: "g03-a3r-provider-preflight-",
  envOverrides: {
    NODE_ENV: "production",
    NORTHSTAR_ADVISOR_PROVIDER: "chatgpt-plan",
    NORTHSTAR_CHATGPT_CREDENTIAL_DIR: credentialDirectory,
    NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
    NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
    NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1",
    NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE: "shadow",
    NORTHSTAR_G03_A1_REPLY_CONTRACT: "strict"
  }
});

try {
  const rootResponse = await demo.fetch(demo.baseUrl + "/");
  const rootHtml = await rootResponse.text();
  const sessionToken = rootHtml.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  if (rootResponse.status !== 200 || !sessionToken) throw new Error("Isolated local session was not established.");
  const origin = new URL(demo.baseUrl).origin;
  const headers = { Origin: origin, "X-Northstar-Session": sessionToken };
  const healthResponse = await demo.fetch(demo.baseUrl + "/api/health", { headers });
  const health = await healthResponse.json();
  const stateResponse = await demo.fetch(demo.baseUrl + "/api/state", { headers });
  const state = await stateResponse.json();
  const store = JSON.parse(await readFile(path.join(demo.dataDirectory, "northstar-v4.json"), "utf8"));
  const blankState = {
    activeRevisionId: state.plan?.activeRevisionId ?? null,
    revisionNumber: state.plan?.revisionNumber ?? null,
    savedBudgets: (state.planning?.monthlyCashflowRecords ?? []).filter((item) => item.status === "saved" && item.recordKind === "budget").length,
    savedActuals: (state.planning?.monthlyCashflowRecords ?? []).filter((item) => item.status === "saved" && item.recordKind === "actual").length,
    pendingCaptures: (state.planning?.pendingMonthlyCashflowCaptures ?? []).filter((item) => item.status === "pending").length,
    savedFacts: (state.planning?.financialFacts ?? []).filter((item) => item.status === "saved").length,
    savedItems: (state.planning?.financialItems ?? []).filter((item) => item.status === "saved").length,
    storeSchema: store.schemaVersion ?? null
  };
  const availability = health.modelConnected === true
    ? await demo.fetch(demo.baseUrl + "/api/chatgpt/model-availability", {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}"
    })
    : null;
  const availabilityBody = availability ? await availability.json() : null;

  const portlessEnv = {
    ...process.env,
    PORTLESS_STATE_DIR: path.join(demo.dataDirectory, ".portless-state"),
    PORTLESS_PORT: String(proxyPort),
    PORTLESS_HTTPS: "0"
  };
  const cliPath = path.join(process.env.APPDATA ?? "", "npm", "node_modules", "portless", "dist", "cli.js");
  const portless = spawnSync(process.execPath, [cliPath, "list"], {
    cwd: root, env: portlessEnv, encoding: "utf8", windowsHide: true
  });
  const portlessList = portless.stdout + portless.stderr;
  const report = {
    goal: "G03-A3R",
    kind: "isolated-chatgpt-plan-provider-preflight-only-diagnostic-002",
    generatedAt: new Date().toISOString(),
    provenance: {
      baseUrl: demo.baseUrl,
      route: new URL(demo.baseUrl).hostname,
      proxyPort,
      nodePid: demo.child.pid,
      dataDirectory: demo.dataDirectory,
      credentialDirectoryIsSeparateFromDataDirectory: path.resolve(credentialDirectory) !== path.resolve(demo.dataDirectory),
      credentialFilePresent,
      portlessListExitCode: portless.status,
      portlessRouteVisible: portless.status === 0 && portlessList.includes(new URL(demo.baseUrl).hostname),
      portlessList,
      localTimeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      flags,
      servedFingerprint: health.servedFingerprint ?? null
    },
    provider: {
      providerMode: health.providerMode ?? null,
      modelConnected: health.modelConnected ?? null,
      modelConfigured: health.modelConfigured ?? null,
      consentRequired: health.consentRequired ?? null,
      consentGranted: health.consentGranted ?? null,
      modelAvailabilityHttpStatus: availability?.status ?? null,
      requestedModelAvailable: availabilityBody?.available ?? false,
      modelAvailabilitySafeCode: availabilityBody?.code ?? null,
      modelId: availabilityBody?.modelId ?? null,
      reasoningEffort: availabilityBody?.reasoningEffort ?? null,
      inferenceRequests: 0,
      inferenceUsage: "not applicable; no Responses inference was sent"
    },
    store: { ...blankState, blankSyntheticPlan: Object.values(blankState).filter((value) => typeof value === "number").every((value) => value === 0) && blankState.storeSchema === "northstar-local-store-14" },
    limitations: [
      "Model-availability check is not an inference call and does not prove inference usage will be reported.",
      "This preflight does not grant app consent or start a conversation.",
      "Runtime/provider attempt and input-token caps are not enforced by the existing Runtime; no Live prompt was sent."
    ]
  };
  await writeFile(path.join(evidenceRoot, "provider-preflight-diagnostic-002.json"), JSON.stringify(report, null, 2) + "\n", {
    encoding: "utf8", flag: "wx"
  });
  process.stdout.write(JSON.stringify({ status: "PREFLIGHT_ONLY", route: report.provenance.route,
    port: proxyPort, servedFingerprint: report.provenance.servedFingerprint,
    portlessRouteVisible: report.provenance.portlessRouteVisible,
    providerMode: report.provider.providerMode, connected: report.provider.modelConnected,
    modelAvailable: report.provider.requestedModelAvailable, modelId: report.provider.modelId,
    effort: report.provider.reasoningEffort, consentGranted: report.provider.consentGranted,
    storeSchema: blankState.storeSchema, blankSyntheticPlan: report.store.blankSyntheticPlan,
    inferenceRequests: 0, safeCode: report.provider.modelAvailabilitySafeCode,
    artifact: path.join(evidenceRoot, "provider-preflight-diagnostic-002.json") }, null, 2) + "\n");
  if (portless.status !== 0 || !report.provenance.portlessRouteVisible) process.exitCode = 1;
} finally {
  await demo.cleanup();
  await writeFile(path.join(evidenceRoot, "provider-preflight-diagnostic-002-service-stopped.txt"),
    `stoppedAt=${new Date().toISOString()}\n`, { encoding: "utf8", flag: "wx" });
}
