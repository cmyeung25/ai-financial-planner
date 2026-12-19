import { appendFile } from "node:fs/promises";
import path from "node:path";
import { createChatGPTPlanService } from "../src/advisor/chatgpt-plan.mjs";

const REQUIRED_SCOPE = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";

function fakeProtection() {
  return {
    protect: async (value) => "synthetic-protected:" + Buffer.from(value, "utf8").toString("base64"),
    unprotect: async (value) => Buffer.from(value.replace("synthetic-protected:", ""), "base64").toString("utf8")
  };
}

function createSyntheticProviderFetch(dataDirectory) {
  const state = { tokenRequests: 0, modelCatalogRequests: 0, responsesFetchCount: 0, unexpectedResponsesFetchCount: 0 };
  const tracePath = path.join(dataDirectory, "g03-l0-provider-fetch-ledger.jsonl");
  const trace = async (event) => appendFile(tracePath, JSON.stringify({ source: "synthetic-fetch-fixture", ...event }) + "\n", "utf8");
  const fetchImpl = async (input, options = {}) => {
    const url = String(input);
    const pathname = new URL(url).pathname;
    if (pathname.endsWith("/oauth/token")) {
      state.tokenRequests += 1;
      await trace({ event: "oauth-token-mock", attempt: state.tokenRequests });
      return new Response(JSON.stringify({ access_token: "SYNTHETIC_ACCESS_TOKEN", refresh_token: "SYNTHETIC_REFRESH_TOKEN",
        id_token: "SYNTHETIC_ID_TOKEN", token_type: "Bearer", expires_in: 3600, scope: REQUIRED_SCOPE }),
      { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (pathname.endsWith("/v1/models")) {
      state.modelCatalogRequests += 1;
      await trace({ event: "model-catalog-mock", attempt: state.modelCatalogRequests });
      return new Response(JSON.stringify({ models: [{ slug: "gpt-6-luna", display_name: "Luna Max", visibility: "list" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (pathname.endsWith("/v1/responses")) {
      state.responsesFetchCount += 1;
      if (state.responsesFetchCount > 1) state.unexpectedResponsesFetchCount += 1;
      const body = JSON.parse(options.body);
      await trace({ event: "responses-fetch-mock", attempt: state.responsesFetchCount,
        requestBytes: Buffer.byteLength(options.body, "utf8"), model: body.model, reasoningEffort: body.reasoning?.effort });
      const output = { id: "resp_synthetic_l0_budget_write", status: "completed", output: [{
        type: "function_call", id: "fc_synthetic_l0_budget_write", name: "cashflow_record_monthly_budget_batch",
        arguments: JSON.stringify({ entries: [{ flowType: "expense", categoryId: "household", customLabel: null,
          amount: "1000", sourceExcerpt: "每月預算：家用 HKD 1,000" }] })
      }], usage: { input_tokens: 61, output_tokens: 12, total_tokens: 73 } };
      const frame = "data: " + JSON.stringify({ type: "response.completed", response: output }) + "\n\n";
      return new Response(frame, { status: 200, headers: { "Content-Type": "text/event-stream", "x-request-id": "req_synthetic_l0_budget" } });
    }
    await trace({ event: "unexpected-mock-endpoint", method: options.method ?? "GET" });
    throw new Error("Unexpected synthetic provider test endpoint.");
  };
  fetchImpl.state = state;
  return fetchImpl;
}

export async function createScriptedAdvisorModel({ dataDirectory }) {
  const credentialDirectory = path.join(dataDirectory, "synthetic-provider-credentials");
  const fetchImpl = createSyntheticProviderFetch(dataDirectory);
  const service = createChatGPTPlanService({ dataDirectory: credentialDirectory, fetchImpl, supported: true,
    ...fakeProtection(), verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" }) });
  await service.connection.initialize();
  const redirectUri = "http://127.0.0.1:43217/auth/callback";
  const { authorizationUrl } = await service.connection.createAuthorizationUrl(redirectUri);
  const authorization = new URL(authorizationUrl);
  const state = authorization.searchParams.get("state");
  const clientId = "oaiapp-synthetic-budget-client";
  await service.connection.handleCallback(redirectUri + "?code=synthetic-auth-code&state=" + encodeURIComponent(state) +
    "&client_id=" + encodeURIComponent(clientId));

  // The real ChatGPT Plan adapter is exercised, but every network request is
  // intercepted by the synthetic fetch fixture. Never label this as a Live call.
  return {
    ...service.model,
    providerMode: "synthetic-chatgpt-plan-budget-test",
    fetchFixture: fetchImpl,
    fetchFixtureState: fetchImpl.state
  };
}
