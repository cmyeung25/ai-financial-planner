import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../../../../test-support/portless-e2e.mjs";

const evidenceDirectory = path.dirname(fileURLToPath(import.meta.url));
const rootDirectory = path.resolve(evidenceDirectory, "../../../../");
const demo = await startPortlessE2EDemo({
  routeName: "ns-g03-l0-preflight-20261203",
  serverPath: path.join(rootDirectory, "src", "server.mjs"),
  dataPrefix: "g03-l0-preflight-20261203-",
  envOverrides: {
    NODE_ENV: "test",
    NORTHSTAR_ADVISOR_PROVIDER: "chatgpt-plan",
    NORTHSTAR_E2E_HTTP_DIAGNOSTICS: "1"
  }
});

try {
  const pageResponse = await demo.fetch(demo.baseUrl + "/");
  const html = await pageResponse.text();
  const sessionToken = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  if (pageResponse.status !== 200 || !sessionToken) throw new Error("Isolated Portless page did not provide a local session.");

  async function getJson(route) {
    const response = await demo.fetch(demo.baseUrl + route, { headers: { "X-Northstar-Session": sessionToken } });
    const body = await response.json();
    return { status: response.status, body };
  }

  const [health, consent, connection, plans, financialFacts, cashflow, availability] = await Promise.all([
    getJson("/api/health"),
    getJson("/api/consent"),
    getJson("/api/chatgpt/session"),
    getJson("/api/plans"),
    getJson("/api/financial-facts"),
    getJson("/api/cashflow/overview"),
    getJson("/api/chatgpt/model-availability")
  ]);

  const report = {
    goal: "G03-L0",
    kind: "read-only-isolated-provider-preflight",
    generatedAt: new Date().toISOString(),
    inferenceSent: false,
    externalProviderRequests: 0,
    service: {
      route: new URL(demo.baseUrl).host,
      baseUrl: demo.baseUrl,
      proxyPort: Number(new URL(demo.baseUrl).port),
      portlessStateDirectory: path.join(demo.dataDirectory, ".portless-state"),
      portlessRunnerProcessId: demo.child.pid,
      serverReportedProcessId: health.body.processId,
      storeRoot: demo.dataDirectory,
      syntheticDataIsolated: demo.dataDirectory.startsWith(path.join(rootDirectory, ".test-data") + path.sep)
    },
    health: { httpStatus: health.status, ...health.body },
    consent: { httpStatus: consent.status, ...consent.body },
    connection: { httpStatus: connection.status, ...connection.body },
    modelAvailability: { httpStatus: availability.status, ...availability.body,
      interpretation: availability.status === 409 ? "blocked_without_provider_request_because_isolated_credential_is_not_connected" : "see_status" },
    planStore: {
      plansHttpStatus: plans.status,
      planList: plans.body,
      financialFactsHttpStatus: financialFacts.status,
      financialFacts: financialFacts.body,
      cashflowHttpStatus: cashflow.status,
      cashflow: cashflow.body
    },
    decision: {
      status: !consent.body.granted ? "BLOCKED_CONSENT_FALSE" : availability.body.available === true ? "READY" : "BLOCKED_AVAILABILITY_UNKNOWN_OR_UNAVAILABLE",
      reason: !consent.body.granted
        ? "Fresh isolated service has no user-granted provider consent; no consent action was performed."
        : availability.body.available === true ? null : "Provider availability was not positively verified."
    }
  };
  const outputPath = path.join(evidenceDirectory, "provider-preflight-readonly.json");
  await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  process.stdout.write(JSON.stringify({ status: report.decision.status, outputPath,
    route: report.service.route, pid: report.service.serverReportedProcessId,
    fingerprint: report.health.servedFingerprint, model: report.connection.modelId,
    effort: report.connection.reasoningEffort, consent: report.consent.granted,
    connected: report.connection.connected, usageEnabled: report.connection.usageEnabled,
    availabilityHttp: report.modelAvailability.httpStatus, inferenceSent: report.inferenceSent }, null, 2) + "\n");
  process.stdout.write("READY_FOR_BROWSER_RELOAD\n");
  await new Promise((resolve) => process.stdin.once("data", resolve));
} finally {
  await demo.cleanup();
  process.stdout.write("PORTLESS_PREFLIGHT_SERVICE_STOPPED\n");
}
