import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { advisorDisclosure } from "../public/advisor-disclosure.mjs";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const demo = await startPortlessE2EDemo({
  routeName: "northstar-v4-verify-chatgpt",
  serverPath: path.join(rootDirectory, process.argv.includes("--built") ? "dist" : ".", "src", "server.mjs"),
  dataPrefix: "northstar-chatgpt-plan-",
  envOverrides: { NORTHSTAR_ADVISOR_PROVIDER: "chatgpt-plan" }
});
const { baseUrl } = demo;

async function request(route, options = {}) {
  const response = await demo.fetch(baseUrl + route, options);
  const body = options.rawText ? await response.text() : await response.json();
  return { response, body };
}

async function post(route, token, origin, body) {
  return request(route, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      "X-Northstar-Session": token
    },
    body: JSON.stringify(body)
  });
}

try {
  const page = await demo.fetch(baseUrl + "/");
  const html = await page.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
  assert.ok(token, "local page exposes a process-scoped session token");
  assert.ok(html.includes('id="connect-chatgpt"') && html.includes("連接 ChatGPT"), "the UI offers an explicit ChatGPT connection in platform settings");
  assert.ok(html.includes('id="check-chatgpt-model"'), "the settings offer a prompt-free model availability check");
  assert.match(advisorDisclosure("chatgpt-plan").privacyText, /傳到 OpenAI/u, "the UI discloses external data transfer before model use");
  const origin = new URL(baseUrl).origin;
  const authHeaders = { "X-Northstar-Session": token };

  const health = await request("/api/health", { headers: authHeaders });
  assert.equal(health.body.providerMode, "chatgpt-plan");
  assert.equal(health.body.modelConfigured, true);
  assert.equal(health.body.modelConnected, false, "the app does not claim an account is connected before OAuth");

  const initialConsent = await request("/api/consent", { headers: authHeaders });
  assert.equal(initialConsent.body.required, true);
  assert.equal(initialConsent.body.granted, false);
  assert.equal(initialConsent.body.connection.connected, false);

  const beforeConnection = await post("/api/runs", token, origin, {
    action: "intent",
    text: "合成測試：請整理家庭每月收支"
  });
  assert.equal(beforeConnection.response.status, 403, "the platform blocks model runs until the user connects and consents");
  assert.equal(beforeConnection.body.message.includes("ChatGPT 對話傳送目前未開啟"), true);

  const earlyConsent = await post("/api/consent", token, origin, { granted: true });
  assert.equal(earlyConsent.response.status, 409, "consent cannot be granted until the ChatGPT plan connection is available");

  const earlyModelCheck = await post("/api/chatgpt/model-availability", token, origin, {});
  assert.equal(earlyModelCheck.response.status, 409, "model availability cannot be checked before ChatGPT is connected");

  const started = await post("/api/chatgpt/connect", token, origin, {});
  assert.equal(started.response.status, 200);
  const authorization = new URL(started.body.authorizationUrl);
  assert.equal(authorization.origin, "https://auth.openai.com");
  assert.equal(authorization.searchParams.get("client_id"), "dynamic_agent_client");
  const callback = new URL(authorization.searchParams.get("redirect_uri"));
  assert.equal(callback.protocol, "http:");
  assert.equal(callback.hostname, "127.0.0.1", "OAuth uses the loopback callback required by the local ChatGPT plan adapter");
  assert.ok(Number(callback.port) > 0, "OAuth callback targets the Portless-launched app's assigned loopback port");
  assert.equal(callback.pathname, "/auth/callback");
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  assert.equal(authorization.searchParams.get("scope").includes("chatgpt.tokens.use.direct"), true);
  assert.equal((await request("/api/chatgpt/session", { headers: authHeaders })).body.connected, false);

  // The OAuth provider returns to the app's loopback URI, while ordinary app
  // traffic and readiness checks stay on the named Portless route.
  const failedCallback = await fetch(callback.toString() + "?state=synthetic-invalid-state", { redirect: "manual" });
  assert.equal(failedCallback.status, 303, "the loopback OAuth callback returns a safe result page after validation fails");
  const failureUrl = new URL(failedCallback.headers.get("location"), baseUrl);
  assert.equal(failureUrl.pathname, "/auth-complete.html");
  assert.equal(failureUrl.searchParams.get("status"), "failed");
  assert.equal(failureUrl.searchParams.get("reason"), "state_mismatch");
  assert.equal(failureUrl.searchParams.has("code"), false, "OAuth codes never enter the result URL");
  const failedStatus = await request("/api/chatgpt/session", { headers: authHeaders });
  assert.equal(failedStatus.body.connected, false, "a rejected callback never marks the account connected");
  assert.equal(failedStatus.body.lastAuthorizationFailure, "state_mismatch", "the original app can show actionable failure guidance");

  const disconnected = await post("/api/chatgpt/disconnect", token, origin, {});
  assert.equal(disconnected.response.status, 200);
  assert.equal(disconnected.body.connected, false);
  console.log("PASS: ChatGPT plan provider wiring, local PKCE start, consent block, and synthetic-only route checks.");
} catch (error) {
  console.error(error.stack ?? error.message);
  process.exitCode = 1;
} finally {
  try {
    await demo.cleanup();
  } catch (error) {
    console.error("CLEANUP FAILED: " + error.message);
    process.exitCode = 1;
  }
}
