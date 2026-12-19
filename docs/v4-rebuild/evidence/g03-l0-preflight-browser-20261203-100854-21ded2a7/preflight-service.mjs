import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../../../../test-support/portless-e2e.mjs";
const evidenceDirectory = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(evidenceDirectory, "../../../../");
const modelPath = path.join(root, "src", "server.mjs");
const suffix = randomUUID().replaceAll("-", "").slice(-8);
const routeName = `ns-g03-l0-readiness-${suffix}`;
const demo = await startPortlessE2EDemo({
  routeName,
  serverPath: modelPath,
  dataPrefix: `g03-l0-readiness-${suffix}-`,
  envOverrides: {
    NODE_ENV: "test", NORTHSTAR_ADVISOR_PROVIDER: "chatgpt-plan",
    NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "0", NORTHSTAR_HARNESS_RELIABILITY_V1: "0",
    NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "0", NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE: "shadow",
    NORTHSTAR_SKILL_HARNESS_V1: "0", NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1: "0",
    NORTHSTAR_G03_A1_REPLY_CONTRACT: "strict", NORTHSTAR_PROVIDER_BUDGET_MAX_REQUESTS: "24",
    NORTHSTAR_PROVIDER_BUDGET_MAX_REQUEST_BYTES: "2097152",
    NORTHSTAR_PROVIDER_BUDGET_MAX_CUMULATIVE_BYTES: "8388608"
  }
});
async function jsonRequest(sessionToken, route, { method = "GET", body } = {}) {
  const response = await demo.fetch(demo.baseUrl + route, {
    method,
    headers: { "X-Northstar-Session": sessionToken,
      ...(method === "POST" ? { Origin: new URL(demo.baseUrl).origin, "Content-Type": "application/json" } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  let parsed = null;
  try { parsed = await response.json(); } catch {}
  return { status: response.status, body: parsed };
}
async function findFiles(directory, name, results = []) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, item.name);
    if (item.isDirectory()) await findFiles(absolute, name, results);
    else if (item.isFile() && item.name === name) results.push(absolute);
  }
  return results;
}
try {
  const landing = await demo.fetch(demo.baseUrl + "/");
  const html = await landing.text();
  const sessionToken = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  if (landing.status !== 200 || !sessionToken) throw new Error("isolated preflight page/session unavailable");
  const [health, consent, connection, plans, financialFacts, state, conversation, activeRuns, toolkits, availability] = await Promise.all([
    jsonRequest(sessionToken, "/api/health"), jsonRequest(sessionToken, "/api/consent"),
    jsonRequest(sessionToken, "/api/chatgpt/session"), jsonRequest(sessionToken, "/api/plans"),
    jsonRequest(sessionToken, "/api/financial-facts"), jsonRequest(sessionToken, "/api/state"),
    jsonRequest(sessionToken, "/api/conversation"), jsonRequest(sessionToken, "/api/runs/active"),
    jsonRequest(sessionToken, "/api/toolkits"), jsonRequest(sessionToken, "/api/chatgpt/model-availability", { method: "POST", body: {} })
  ]);
  const files = await findFiles(demo.dataDirectory, "northstar-v4.json");
  const stored = files.length === 1 ? JSON.parse(await readFile(files[0], "utf8")) : null;
  const counts = {
    savedFinancialFacts: financialFacts.body?.factCount ?? null,
    monthlyCashflowRecords: state.body?.planning?.monthlyCashflowRecords?.length ?? null,
    pendingCaptures: state.body?.planning?.pendingMonthlyCashflowCaptures?.length ?? null,
    conversationMessages: conversation.body?.messages?.length ?? null,
    activeRun: activeRuns.body?.runId ?? null,
    visibleToolkitIds: toolkits.body?.toolkits?.flatMap((item) => item.tools ?? []).map((item) => item.id ?? item.capabilityId).filter(Boolean) ?? []
  };
  const noProviderRequest = connection.body?.connected !== true && availability.status === 409;
  const consentGranted = consent.body?.granted === true;
  const availabilityKnown = availability.body && typeof availability.body.available === "boolean";
  const report = {
    goal: "G03-L0", kind: "read-only-isolated-provider-preflight", generatedAt: new Date().toISOString(),
    asOfDateHongKong: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong" }).format(new Date()),
    inferenceSent: false, modelCatalogRequestMade: !noProviderRequest, responsesProviderRequestsMade: 0,
    service: { route: new URL(demo.baseUrl).host, baseUrl: demo.baseUrl, proxyPort: Number(new URL(demo.baseUrl).port),
      portlessChildPid: demo.child.pid, serverPid: health.body?.processId ?? null, servedFingerprint: health.body?.servedFingerprint ?? null,
      storeRoot: demo.dataDirectory, syntheticIsolated: demo.dataDirectory.startsWith(path.join(root, ".test-data") + path.sep) },
    runtime: { providerMode: health.body?.providerMode ?? null, modelId: connection.body?.modelId ?? null,
      reasoningEffort: connection.body?.reasoningEffort ?? null, timezone: "Asia/Hong_Kong",
      storeSchema: stored?.schemaVersion ?? stored?.schema?.version ?? null,
      conversationSchema: stored?.conversationSchemaVersion ?? stored?.conversation?.schemaVersion ?? null,
      featureFlags: { expensePurposeScopeV2: health.body?.expensePurposeScopeV2 ?? false,
        harnessReliabilityV1: health.body?.harnessReliabilityV1 ?? false,
        harnessMinimalContext: health.body?.harnessMinimalContext ?? false,
        explicitMonthlyBudgetForceMode: "shadow", skillHarnessV1: health.body?.skillHarnessV1 ?? false,
        advisorContextActivationV1: health.body?.advisorContextActivationV1 ?? false,
        replyContract: "strict" },
      providerBudget: health.body?.providerRequestBudget ?? null },
    consent: { required: consent.body?.required ?? null, granted: consentGranted },
    connection: { supported: connection.body?.supported ?? null, connected: connection.body?.connected ?? null,
      usageEnabled: connection.body?.usageEnabled ?? null, modelId: connection.body?.modelId ?? null,
      reasoningEffort: connection.body?.reasoningEffort ?? null },
    modelAvailability: { httpStatus: availability.status, available: availabilityKnown ? availability.body.available : null,
      response: availability.body, providerRequestMade: !noProviderRequest },
    syntheticPlan: { activePlanId: plans.body?.activePlanId ?? null, planCount: plans.body?.plans?.length ?? null,
      revision: plans.body?.plans?.[0]?.revisionNumber ?? null, counts },
    decision: !consentGranted ? { status: "BLOCKED_CONSENT_FALSE", reason: "No user-granted consent exists for this fresh process; no consent action was performed." }
      : !connection.body?.connected ? { status: "BLOCKED_CONNECTION_UNAVAILABLE", reason: "No connected provider account was observed." }
      : !availabilityKnown || availability.body.available !== true ? { status: "BLOCKED_AVAILABILITY_UNKNOWN_OR_UNAVAILABLE", reason: "Provider model availability was not positively verified." }
      : { status: "READY_FOR_SEPARATE_REVIEW", reason: null },
    evidenceClassification: "Read-only local API observations; no inference and no account consent action."
  };
  await writeFile(path.join(evidenceDirectory, "preflight.json"), JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  process.stdout.write(JSON.stringify({ status: report.decision.status, route: report.service.route,
    portlessPid: report.service.portlessChildPid, serverPid: report.service.serverPid,
    fingerprint: report.service.servedFingerprint, planId: report.syntheticPlan.activePlanId,
    schema: report.runtime.storeSchema, model: report.runtime.modelId, effort: report.runtime.reasoningEffort,
    flags: report.runtime.featureFlags, consent: report.consent.granted, connected: report.connection.connected,
    usageEnabled: report.connection.usageEnabled, availability: report.modelAvailability.available,
    providerBudget: report.runtime.providerBudget, counts: report.syntheticPlan.counts,
    inferenceSent: report.inferenceSent, modelCatalogRequestMade: report.modelCatalogRequestMade }, null, 2) + "\n");
  process.stdout.write("READY_FOR_SAME_INSTANCE_BROWSER_RELOAD\n");
  await new Promise((resolve) => process.stdin.once("data", resolve));
} finally {
  await demo.cleanup();
  process.stdout.write("ISOLATED_PREFLIGHT_STOPPED\n");
}
