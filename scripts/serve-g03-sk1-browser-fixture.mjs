import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidenceDirectory = process.env.NORTHSTAR_SK1_BROWSER_EVIDENCE_DIRECTORY
  ? path.resolve(process.env.NORTHSTAR_SK1_BROWSER_EVIDENCE_DIRECTORY) : null;
if (!evidenceDirectory) throw new Error("Set NORTHSTAR_SK1_BROWSER_EVIDENCE_DIRECTORY to a new unique evidence directory.");
await mkdir(evidenceDirectory, { recursive: false });

const routeName = "northstar-sk1-browser";
const adapterPath = path.join(root, "test-support", "g03-sk1-scripted-model.mjs");
let demo;
let cleanupPromise;

function stop() {
  if (!demo) return Promise.resolve();
  cleanupPromise ??= demo?.cleanup();
  return cleanupPromise;
}

process.once("SIGINT", () => { void stop(); });
process.once("SIGTERM", () => { void stop(); });

try {
  demo = await startPortlessE2EDemo({
    routeName,
    serverPath: path.join(root, "src", "server.mjs"),
    dataPrefix: "g03-sk1-browser-",
    envOverrides: {
      NODE_ENV: "test",
      NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
      NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
      NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
      NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
      NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "0",
      NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE: "shadow",
      NORTHSTAR_G03_A1_REPLY_CONTRACT: "strict",
      NORTHSTAR_SKILL_HARNESS_V1: "0",
      NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1: "1"
    }
  });

  const page = await demo.fetch(demo.baseUrl + "/");
  assert.equal(page.status, 200);
  const html = await page.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  assert.ok(token, "the isolated page supplies its session token");
  const origin = new URL(demo.baseUrl).origin;
  const headers = { "X-Northstar-Session": token, Origin: origin };
  const request = async (route, method = "GET", body = undefined, context = null) => {
    const response = await demo.fetch(demo.baseUrl + route, {
      method,
      headers: {
        ...headers,
        ...(context?.planId ? { "X-Northstar-Plan": context.planId } : {}),
        ...(context?.conversationId ? { "X-Northstar-Conversation": context.conversationId } : {}),
        ...(method === "POST" ? { "Content-Type": "application/json" } : {})
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(`${method} ${route} returned ${response.status}: ${JSON.stringify(payload)}`);
    return payload;
  };

  const created = await request("/api/plans", "POST", { displayName: "SK1 Browser Synthetic Plan" });
  const planId = created.plan?.planId;
  assert.ok(planId, "isolated synthetic plan created");
  await request(`/api/plans/${encodeURIComponent(planId)}/activate`, "POST", {});
  const conversation = await request("/api/conversation");
  const context = { planId, conversationId: conversation.conversationId };
  assert.ok(context.conversationId, "active conversation is returned for the isolated plan");

  const control = {
    variant: "skill-activation", caseId: "explicit-budget-housing", turnKey: "browser-budget-house-1", turnIndex: 1
  };
  await writeFile(path.join(demo.dataDirectory, "g03-sk1-control.json"), JSON.stringify(control) + "\n",
    { encoding: "utf8", flag: "wx" });

  const health = await request("/api/health", "GET", undefined, context);
  assert.equal(health.status, "ok");
  assert.equal(health.skillHarnessV1, false);
  assert.equal(health.advisorContextActivationV1, true);
  const instance = {
    schemaVersion: "northstar-g03-sk1-browser-instance@1.0.0",
    startedAt: new Date().toISOString(),
    baseUrl: demo.baseUrl,
    routeName,
    pid: demo.child.pid,
    portlessProxyPort: Number(new URL(demo.baseUrl).port),
    dataDirectory: demo.dataDirectory,
    planId,
    conversationId: context.conversationId,
    servedFingerprint: health.servedFingerprint,
    skillHarnessV1: health.skillHarnessV1,
    advisorContextActivationV1: health.advisorContextActivationV1,
    storeSchemaExpected: "V14",
    conversationSchemaExpected: "v3",
    model: "scripted-g03-sk1-ablation-fixture (Provider calls: 0)",
    control
  };
  await writeFile(path.join(evidenceDirectory, "browser-instance.json"), JSON.stringify(instance, null, 2) + "\n",
    { encoding: "utf8", flag: "wx" });
  process.stdout.write(JSON.stringify({ status: "READY", ...instance }) + "\n");

  await new Promise((resolve) => {
    const finish = () => resolve();
    process.once("SIGINT", finish);
    process.once("SIGTERM", finish);
  });
  await stop();
  process.stdout.write(JSON.stringify({ status: "STOPPED", routeName, pid: demo.child.pid }) + "\n");
} catch (error) {
  await stop().catch(() => {});
  throw error;
}
