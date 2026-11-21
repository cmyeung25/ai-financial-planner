import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createChatGPTPlanService, safeAuthorizationFailureCode, safeChatGPTRunFailure, safeModelAvailabilityFailure } from "../src/advisor/chatgpt-plan.mjs";
import { createConsentManagedModel } from "../src/advisor/consent-managed-model.mjs";
import { createTestRuntime } from "./helpers/runtime-with-test-catalog.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporaryRoot = path.join(rootDirectory, ".test-data");
const scope = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const callbackPort = 43217;

function fakeProtection() {
  return {
    protect: async (value) => "synthetic-protected:" + Buffer.from(value, "utf8").toString("base64"),
    unprotect: async (value) => Buffer.from(value.replace("synthetic-protected:", ""), "base64").toString("utf8")
  };
}

async function authorize(service, fetchImpl) {
  const redirectUri = "http://127.0.0.1:" + callbackPort + "/auth/callback";
  const { authorizationUrl } = await service.connection.createAuthorizationUrl(redirectUri);
  const authorization = new URL(authorizationUrl);
  assert.equal(authorization.origin, "https://auth.openai.com");
  assert.equal(authorization.searchParams.get("client_id"), "dynamic_agent_client");
  assert.equal(authorization.searchParams.get("ext_agent_host_id").startsWith("urn:uuid:"), true);
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  assert.equal(authorization.searchParams.get("scope").includes("chatgpt.tokens.use.direct"), true);
  const codeVerifier = authorization.searchParams.get("code_challenge");
  assert.ok(codeVerifier);
  const state = authorization.searchParams.get("state");
  const issuedClientId = "oaiapp-synthetic-client";
  await service.connection.handleCallback(redirectUri + "?code=synthetic-auth-code&state=" + encodeURIComponent(state) + "&client_id=" + encodeURIComponent(issuedClientId));
  assert.equal(fetchImpl.tokenRequest.client_id, issuedClientId);
  assert.ok(fetchImpl.tokenRequest.code_verifier);
  assert.equal(fetchImpl.tokenRequest.redirect_uri, redirectUri);
}

function createFakeFetch({ responseOutputs = [], responsePaddingBytes = 0 } = {}) {
  const state = { tokenRequest: null, modelRequests: 0, responseRequests: [], responseOutputs: [...responseOutputs] };
  const fetchImpl = async (input, options = {}) => {
    const url = String(input);
    if (url.endsWith("/oauth/token")) {
      state.tokenRequest = Object.fromEntries(new URLSearchParams(options.body));
      return new Response(JSON.stringify({
        access_token: "SYNTHETIC_ACCESS_TOKEN",
        refresh_token: "SYNTHETIC_REFRESH_TOKEN",
        id_token: "SYNTHETIC_ID_TOKEN",
        token_type: "Bearer",
        expires_in: 3600,
        scope
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    if (url.endsWith("/v1/models")) {
      state.modelRequests += 1;
      return new Response(JSON.stringify({ models: [{ slug: "gpt-6-luna", display_name: "Luna", visibility: "list" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (url.endsWith("/v1/responses")) {
      state.responseRequests.push(JSON.parse(options.body));
      const outputItem = state.responseOutputs.shift() ?? {
        type: "function_call",
        id: "fc-synthetic",
        name: "canvas_present_intake_form",
        arguments: JSON.stringify({ formId: "family-budget-v2", prefillCandidates: [] })
      };
      const response = { id: "resp-synthetic", status: "completed", output: [outputItem] };
      const frame = "data: " + JSON.stringify({ type: "response.completed", response }) + "\n\n";
      const padding = responsePaddingBytes > 0
        ? "data: " + JSON.stringify({ type: "response.reasoning_summary_text.delta", delta: "x".repeat(responsePaddingBytes) }) + "\n\n"
        : "";
      return new Response(padding + frame, { status: 200, headers: { "Content-Type": "text/event-stream" } });
    }
    throw new Error("Unexpected synthetic test endpoint.");
  };
  fetchImpl.state = state;
  return fetchImpl;
}

test("ChatGPT OAuth uses PKCE and saves only synthetic credentials in protected local storage", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-auth-"));
  const protection = fakeProtection();
  const fetchImpl = createFakeFetch();
  try {
    const service = createChatGPTPlanService({
      dataDirectory: directory,
      fetchImpl,
      supported: true,
      ...protection,
      verifyIdentity: async ({ idToken, clientId, nonce }) => {
        assert.equal(idToken, "SYNTHETIC_ID_TOKEN");
        assert.equal(clientId, "oaiapp-synthetic-client");
        assert.ok(nonce);
        return { iss: "https://auth.openai.com", sub: "synthetic-subject" };
      }
    });
    await service.connection.initialize();
    await authorize(service, fetchImpl.state);
    assert.deepEqual(service.connection.status(), {
      supported: true,
      connected: true,
      usageEnabled: true,
      modelId: "gpt-6-luna",
      reasoningEffort: "high",
      credentialProtection: "Windows DPAPI"
    });
    await service.connection.ensureRequestedModelAvailable();
    await service.connection.ensureRequestedModelAvailable();
    assert.equal(fetchImpl.state.modelRequests, 1, "model availability is checked without a prompt and cached briefly");
    const protectedCredential = await readFile(path.join(directory, "chatgpt-credentials.dpapi"), "utf8");
    assert.equal(protectedCredential.includes("SYNTHETIC_ACCESS_TOKEN"), false);
    assert.equal(protectedCredential.includes("SYNTHETIC_REFRESH_TOKEN"), false);
    const registration = JSON.parse(await readFile(path.join(directory, "chatgpt-registration.json"), "utf8"));
    assert.equal(registration.clientId, "oaiapp-synthetic-client");
    assert.equal(registration.hostId.startsWith("urn:uuid:"), true);
    await service.connection.disconnect();
    assert.equal(service.connection.status().connected, false);
    await assert.rejects(readFile(path.join(directory, "chatgpt-credentials.dpapi")), { code: "ENOENT" });
    await assert.rejects(readFile(path.join(directory, "chatgpt-registration.json")), { code: "ENOENT" });
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("ChatGPT Responses adapter runs through the Agents SDK and selects typed Canvas form and chart tools", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-agent-cycle-"));
  const chartEvidence = {
    evidenceId: "evidence-synthetic-chatgpt-chart",
    revisionId: "revision-synthetic-chatgpt-chart",
    metricId: "monthly_residual_cashflow",
    coverage: "complete_for_metric",
    currency: "HKD",
    unit: "per-month",
    calcPolicyId: "hk-monthly-cashflow-demo-0.1.0",
    flowEvents: []
  };
  const fetchImpl = createFakeFetch({ responseOutputs: [
    {
      type: "function_call",
      id: "fc-form",
      name: "canvas_present_intake_form",
      arguments: JSON.stringify({ formId: "family-budget-v2", prefillCandidates: [] })
    },
    {
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: "明白，我先把需要核對的欄位放在旁邊。你可以補上已知資料，其他先留空。" }]
    },
    {
      type: "function_call",
      id: "fc-chart",
      name: "canvas_show_chart",
      arguments: JSON.stringify({ chartId: "cashflow_balance_comparison" })
    },
    {
      type: "message",
      role: "assistant",
      content: [{ type: "output_text", text: "我把目前和新租金的比較放到右邊，你可以按來源逐項核對。" }]
    }
  ] });
  const service = createChatGPTPlanService({
    dataDirectory: directory,
    fetchImpl,
    supported: true,
    ...fakeProtection(),
    verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" })
  });
  try {
    await service.connection.initialize();
    await authorize(service, fetchImpl.state);
    const model = createConsentManagedModel(service.model);
    service.connection.bindConsentModel(model);
    model.setConsent(true);
    const calls = [];
    const catalog = {
      async execute(id, input, context) {
        calls.push({ id, input, runId: context.runId });
        if (id === "canvas.present_intake_form") {
          return { status: "ok", result: { form: { formId: input.formId, fields: [] }, prefill: {} } };
        }
        if (id === "canvas.show_chart") {
          return { status: "ok", result: {
            type: "chart-presentation",
            status: "available",
            chartId: input.chartId,
            evidence: chartEvidence,
            readOnly: true
          } };
        }
        throw new Error("Unexpected synthetic platform capability: " + id);
      }
    };
    const runtime = createTestRuntime({ model, catalog });
    const formEvents = [];
    const formResult = await runtime.startIntent("我想整理搬屋後的每月收支", {
      runId: "run-chatgpt-form",
      planId: "plan-local-default",
      currentUserText: "我想整理搬屋後的每月收支",
      history: [],
      onEvent: (event) => formEvents.push(event)
    });
    const chartText = "請用圖表比較目前和新租金的每月現金流";
    const chartEvents = [];
    const chartResult = await runtime.startIntent(chartText, {
      runId: "run-chatgpt-chart",
      planId: "plan-local-default",
      currentUserText: chartText,
      history: [],
      onEvent: (event) => chartEvents.push(event)
    });

    assert.equal(formResult.form.formId, "family-budget-v2");
    assert.match(formResult.final.text, /草稿.*還未記錄/u);
    assert.ok(formEvents.some((event) => event.type === "form" && event.formId === "family-budget-v2"));
    assert.equal(chartResult.chartPresentation.chartId, "cashflow_balance_comparison");
    assert.equal(chartResult.chartPresentation.evidence.evidenceId, chartEvidence.evidenceId);
    assert.equal(chartResult.chartPresentation.readOnly, true);
    assert.ok(chartEvents.some((event) => event.type === "chart-presentation" && event.presentation.chartId === "cashflow_balance_comparison"));
    assert.deepEqual(calls.map((call) => call.id), ["canvas.present_intake_form", "canvas.show_chart"]);
    assert.equal(fetchImpl.state.responseRequests.length, 4, "each request/tool/result cycle is driven by the Agents SDK Runner");
    assert.equal(fetchImpl.state.responseRequests[0].tools.some((tool) => tool.name === "canvas_present_intake_form"), true);
    assert.deepEqual(
      fetchImpl.state.responseRequests[1].tools.map((tool) => tool.name),
      fetchImpl.state.responseRequests[0].tools.map((tool) => tool.name).filter((name) => !new Set([
        "canvas_present_intake_form",
        "canvas_present_actual_observation_form",
        "canvas_show_chart",
        "canvas_add_session_note",
        "intake_get_session_draft",
        "intake_get_form_schema"
      ]).has(name)),
      "the completed form action is not offered again while the model explains its result"
    );
    assert.equal(fetchImpl.state.responseRequests[2].tools.some((tool) => tool.name === "canvas_show_chart"), true);
    assert.deepEqual(fetchImpl.state.responseRequests[3].tools, [],
      "a completed chart result is terminal and does not expose unrelated tools");
    assert.ok(fetchImpl.state.responseRequests.every((request) => request.model === "gpt-6-luna" && request.reasoning.effort === "high" && request.store === false));
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("ChatGPT OAuth does not report connected when protected credential persistence fails", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-persist-failure-"));
  const fetchImpl = createFakeFetch();
  const service = createChatGPTPlanService({
    dataDirectory: directory,
    fetchImpl,
    supported: true,
    protect: async () => { throw new Error("synthetic DPAPI write failure"); },
    unprotect: async (value) => value,
    verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" })
  });
  try {
    await service.connection.initialize();
    const redirectUri = "http://127.0.0.1:" + callbackPort + "/auth/callback";
    const { authorizationUrl } = await service.connection.createAuthorizationUrl(redirectUri);
    const authorization = new URL(authorizationUrl);
    await assert.rejects(service.connection.handleCallback(
      redirectUri + "?code=synthetic-auth-code&state=" + encodeURIComponent(authorization.searchParams.get("state")) + "&client_id=oaiapp-synthetic-client"
    ), (error) => {
      assert.match(error.message, /未能安全保存/u);
      assert.doesNotMatch(error.message, /synthetic DPAPI/u);
      assert.equal(safeAuthorizationFailureCode(error), "local_save_failed");
      return true;
    });
    assert.equal(service.connection.status().connected, false);
    await assert.rejects(readFile(path.join(directory, "chatgpt-credentials.dpapi")), { code: "ENOENT" });
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("ChatGPT plan model sends Luna high through Responses and returns one typed harness tool proposal", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-model-"));
  const protection = fakeProtection();
  const fetchImpl = createFakeFetch({ responsePaddingBytes: 160 * 1024 });
  try {
    const service = createChatGPTPlanService({
      dataDirectory: directory,
      fetchImpl,
      supported: true,
      ...protection,
      verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" })
    });
    await service.connection.initialize();
    await authorize(service, fetchImpl.state);
    const model = createConsentManagedModel(service.model);
    service.connection.bindConsentModel(model);
    const tools = [{
      type: "function",
      function: {
        name: "canvas_present_intake_form",
        description: "Present the approved optional budget form.",
        parameters: { type: "object", properties: { formId: { type: "string" } }, required: ["formId"], additionalProperties: false }
      }
    }];
    const requestText = "我想整理搬屋後的每月收支";
    await assert.rejects(model.complete({ phase: "understand_intent", text: requestText, tools, toolChoice: "auto" }), /ChatGPT 對話傳送/u);
    model.setConsent(true);
    const response = await model.complete({ phase: "understand_intent", text: requestText, tools, toolChoice: "auto" });
    assert.deepEqual(response, {
      type: "tool_call",
      name: "canvas_present_intake_form",
      arguments: { formId: "family-budget-v2", prefillCandidates: [] }
    });
    assert.equal(fetchImpl.state.modelRequests, 1, "the account-specific model list is checked before sending the user's message");
    assert.equal(fetchImpl.state.responseRequests.length, 1);
    const body = fetchImpl.state.responseRequests[0];
    assert.equal(body.model, "gpt-6-luna");
    assert.deepEqual(body.reasoning, { effort: "high" });
    assert.equal(body.max_output_tokens, 4096);
    assert.equal(body.store, false);
    assert.equal(body.stream, true);
    assert.equal(body.parallel_tool_calls, false);
    assert.equal(body.tools.length, 1);
    assert.equal(body.tools[0].name, "canvas_present_intake_form");
    assert.ok(body.input.some((item) => item.content === requestText));
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("ChatGPT plan model passes all tool results into the final reply and corrects saved versus draft status", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-tool-results-"));
  const fetchImpl = createFakeFetch({
    responseOutputs: [{
      type: "message",
      id: "msg-synthetic",
      role: "assistant",
      content: [{ type: "output_text", text: "所有資料都沒有保存。" }]
    }]
  });
  try {
    const service = createChatGPTPlanService({
      dataDirectory: directory,
      fetchImpl,
      supported: true,
      ...fakeProtection(),
      verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" })
    });
    await service.connection.initialize();
    await authorize(service, fetchImpl.state);
    const model = createConsentManagedModel(service.model);
    model.setConsent(true);
    const savedResult = {
      type: "conversation-fact-save",
      status: "saved",
      fields: [
        { fieldId: "monthly_income", label: "家庭每月實收收入", status: "saved" },
        { fieldId: "current_rent", label: "目前每月租金", status: "saved" }
      ]
    };
    const formResult = {
      form: { formId: "family-budget-v2" },
      prefill: { target_rent: { amountCents: "2700000" } }
    };
    const result = await model.complete({
      phase: "explain_form",
      text: "請說明剛才的結果",
      toolResult: { status: "ok", result: formResult },
      toolResults: [
        { capabilityId: "intake.save_conversation_facts", result: savedResult },
        { capabilityId: "canvas.present_intake_form", result: formResult }
      ],
      tools: [],
      toolChoice: "none"
    });

    assert.match(result.message, /已記錄：家庭每月實收收入、目前每月租金/u);
    assert.match(result.message, /預計新租金也只在草稿內/u);
    assert.doesNotMatch(result.message, /所有資料都沒有保存/u);
    assert.match(fetchImpl.state.responseRequests[0].instructions, /conversation-fact-save/u);
    assert.match(fetchImpl.state.responseRequests[0].instructions, /saved/u);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("ChatGPT Responses failures expose safe status and reference details without provider bodies", async () => {
  const cases = [
    {
      name: "HTTP rate limit",
      expected: ["ChatGPT 用量目前受限制", "HTTP 429", "subscription_sharing_usage_limit_exceeded", "req_synthetic123"],
      response: () => new Response(JSON.stringify({
        error: { code: "subscription_sharing_usage_limit_exceeded", message: "SENSITIVE_PROVIDER_BODY" }
      }), { status: 429, headers: { "Content-Type": "application/json", "x-request-id": "req_synthetic123" } })
    },
    {
      name: "streamed provider failure",
      expected: ["ChatGPT 用量目前受限制", "HTTP 200", "subscription_sharing_usage_limit_exceeded", "req_synthetic456"],
      response: () => new Response("data: " + JSON.stringify({
        type: "response.failed",
        response: { error: { code: "subscription_sharing_usage_limit_exceeded", message: "SENSITIVE_STREAM_BODY" } }
      }) + "\n\n", { status: 200, headers: { "Content-Type": "text/event-stream", "x-request-id": "req_synthetic456" } })
    },
    {
      name: "unknown streamed provider failure",
      expected: ["ChatGPT 未接受這次模型要求", "HTTP 200", "req_synthetic789"],
      response: () => new Response("data: " + JSON.stringify({
        type: "response.failed",
        response: { error: { code: "SENSITIVE_PROVIDER_CODE", message: "SENSITIVE_STREAM_BODY" } }
      }) + "\n\n", { status: 200, headers: { "Content-Type": "text/event-stream", "x-request-id": "req_synthetic789" } })
    },
    {
      name: "network failure",
      expected: ["暫時無法連接 ChatGPT"],
      response: () => { throw new TypeError("SENSITIVE_NETWORK_DETAIL"); }
    }
  ];

  for (const testCase of cases) {
    await mkdir(temporaryRoot, { recursive: true });
    const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-run-failure-"));
    const baseFetch = createFakeFetch();
    const fetchImpl = async (input, options = {}) => {
      if (String(input).endsWith("/v1/responses")) {
        baseFetch.state.responseRequests.push(JSON.parse(options.body));
        return testCase.response();
      }
      return baseFetch(input, options);
    };
    fetchImpl.state = baseFetch.state;
    try {
      const service = createChatGPTPlanService({
        dataDirectory: directory,
        fetchImpl,
        supported: true,
        ...fakeProtection(),
        verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" })
      });
      await service.connection.initialize();
      await authorize(service, fetchImpl.state);
      await assert.rejects(service.model.complete({
        phase: "understand_intent",
        text: "合成失敗案例",
        tools: [],
        toolChoice: "none"
      }), (error) => {
        const message = safeChatGPTRunFailure(error);
        assert.ok(message, testCase.name);
        for (const item of testCase.expected) assert.ok(message.includes(item), testCase.name + ": " + item);
        assert.doesNotMatch(message, /SENSITIVE/u);
        return true;
      });
      assert.equal(baseFetch.state.responseRequests.length, 1);
    } finally {
      const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("Responses failure diagnostics survive the Agents SDK harness boundary", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-harness-failure-"));
  const baseFetch = createFakeFetch();
  const fetchImpl = async (input, options = {}) => {
    if (String(input).endsWith("/v1/responses")) {
      baseFetch.state.responseRequests.push(JSON.parse(options.body));
      return new Response(JSON.stringify({
        error: { code: "subscription_sharing_usage_limit_exceeded", message: "SENSITIVE_PROVIDER_BODY" }
      }), { status: 429, headers: { "Content-Type": "application/json", "x-request-id": "req_harness123" } });
    }
    return baseFetch(input, options);
  };
  fetchImpl.state = baseFetch.state;
  try {
    const service = createChatGPTPlanService({
      dataDirectory: directory,
      fetchImpl,
      supported: true,
      ...fakeProtection(),
      verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" })
    });
    await service.connection.initialize();
    await authorize(service, fetchImpl.state);
    const model = createConsentManagedModel(service.model);
    model.setConsent(true);
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store, getCandidate: () => null, getScenarioCandidate: () => null });
    const runtime = createTestRuntime({ model, catalog });
    await assert.rejects(runtime.startIntent("合成 harness provider error", {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000012",
      currentUserText: "合成 harness provider error",
      history: []
    }), (error) => {
      const message = safeChatGPTRunFailure(error);
      assert.ok(message);
      assert.match(message, /HTTP 429/u);
      assert.match(message, /req_harness123/u);
      assert.doesNotMatch(message, /SENSITIVE/u);
      return true;
    });
    assert.equal((await store.getSnapshot()).plan.revisionNumber, 0);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("ChatGPT model availability failure blocks the prompt and never falls back to another model", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-model-unavailable-"));
  const protection = fakeProtection();
  const fetchImpl = createFakeFetch();
  fetchImpl.state.modelRequests = 0;
  const originalFetch = fetchImpl;
  const gatedFetch = async (input, options = {}) => {
    if (String(input).endsWith("/v1/models")) {
      originalFetch.state.modelRequests += 1;
      return new Response(JSON.stringify({ models: [{ slug: "gpt-6-sol", visibility: "list" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(input, options);
  };
  gatedFetch.state = fetchImpl.state;
  try {
    const service = createChatGPTPlanService({
      dataDirectory: directory,
      fetchImpl: gatedFetch,
      supported: true,
      ...protection,
      verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" })
    });
    await service.connection.initialize();
    await authorize(service, fetchImpl.state);
    await assert.rejects(
      service.model.complete({ phase: "understand_intent", text: "合成模型不可用測試", tools: [], toolChoice: "none" }),
      /未提供 gpt-6-luna/u
    );
    assert.equal(fetchImpl.state.responseRequests.length, 0, "the prompt never reaches Responses when the requested model is unavailable");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("ChatGPT model catalog failures return safe, specific guidance without exposing provider details", async () => {
  const cases = [
    {
      name: "network",
      expected: "暫時無法連到 ChatGPT 模型清單；沒有傳送對話，請檢查網絡後重試。",
      fetch: async () => { throw new Error("SENSITIVE_NETWORK_DETAIL"); }
    },
    {
      name: "permission denial",
      expected: "ChatGPT 拒絕了模型清單查詢；沒有傳送對話，請確認此帳戶的用量授權。",
      response: new Response(JSON.stringify({ error: { message: "SENSITIVE_PROVIDER_BODY" } }), { status: 403 })
    },
    {
      name: "rate limit",
      expected: "模型清單查詢暫時受限；沒有傳送對話，請稍後重試。",
      response: new Response(JSON.stringify({ error: { message: "SENSITIVE_PROVIDER_BODY" } }), { status: 429 })
    },
    {
      name: "provider unavailable",
      expected: "ChatGPT 暫時無法提供模型清單；沒有傳送對話，請稍後重試。",
      response: new Response(JSON.stringify({ error: { message: "SENSITIVE_PROVIDER_BODY" } }), { status: 503 })
    },
    {
      name: "invalid response",
      expected: "ChatGPT 回傳的模型清單格式無法辨認；沒有傳送對話。",
      expectedDiagnostic: /HTTP 200 · JSON · \d+ bytes · 缺少 models\[\] 清單/u,
      response: new Response(JSON.stringify({ unexpected: "SENSITIVE_PROVIDER_BODY" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    },
    {
      name: "unexpected standard API envelope",
      expected: "ChatGPT 回傳的模型清單格式無法辨認；沒有傳送對話。",
      expectedDiagnostic: /有 data\[\]，但沒有 models\[\] 清單/u,
      response: new Response(JSON.stringify({ object: "list", data: [{ id: "gpt-6-luna" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    },
    {
      name: "oversized catalog",
      expected: "ChatGPT 回傳的模型清單格式無法辨認；沒有傳送對話。",
      expectedDiagnostic: /回覆超過 1 MB 上限/u,
      response: new Response("{}", {
        status: 200,
        headers: { "Content-Length": String(1024 * 1024 + 1), "Content-Type": "application/json" }
      })
    }
  ];

  for (const testCase of cases) {
    await mkdir(temporaryRoot, { recursive: true });
    const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-catalog-failure-"));
    const protection = fakeProtection();
    const baseFetch = createFakeFetch();
    const fetchImpl = async (input, options = {}) => {
      if (String(input).endsWith("/v1/models")) {
        baseFetch.state.modelRequests += 1;
        if (testCase.fetch) return testCase.fetch();
        return testCase.response;
      }
      return baseFetch(input, options);
    };
    fetchImpl.state = baseFetch.state;
    try {
      const service = createChatGPTPlanService({
        dataDirectory: directory,
        fetchImpl,
        supported: true,
        ...protection,
        verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" })
      });
      await service.connection.initialize();
      await authorize(service, fetchImpl.state);
      await assert.rejects(service.connection.ensureRequestedModelAvailable(), (error) => {
        const result = safeModelAvailabilityFailure(error);
        assert.equal(result.available, null);
        assert.equal(result.message, testCase.expected, testCase.name);
        if (testCase.expectedDiagnostic) assert.match(result.diagnostic, testCase.expectedDiagnostic, testCase.name);
        assert.doesNotMatch(result.diagnostic ?? "", /SENSITIVE_PROVIDER_BODY|gpt-6-luna/u);
        assert.doesNotMatch(result.message, /SENSITIVE/u);
        return true;
      });
      assert.equal(fetchImpl.state.responseRequests.length, 0, "a catalog failure never sends a prompt");
    } finally {
      const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});
