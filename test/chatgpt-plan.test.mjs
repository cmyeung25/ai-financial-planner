import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createChatGPTPlanService, safeAuthorizationFailureCode, safeChatGPTRunFailure, safeModelAvailabilityFailure } from "../src/advisor/chatgpt-plan.mjs";
import { createConsentManagedModel } from "../src/advisor/consent-managed-model.mjs";
import { createTestRuntime } from "./helpers/runtime-with-test-catalog.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { createAdvisorRuntime } from "../src/advisor/runtime.mjs";
import { previousCalendarMonth } from "../src/domain/monthly-cashflow-planning.mjs";
import { createProviderRequestBudgetLedger } from "../src/advisor/provider-request-budget.mjs";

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

function createFakeFetch({ responseOutputs = [], responsePaddingBytes = 0, responseOverrides = [], slug="gpt-6-luna" } = {}) {
  const state = { tokenRequest: null, modelRequests: 0, responseRequests: [], responseOutputs: [...responseOutputs],
    responseOverrides: [...responseOverrides] };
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
      return new Response(JSON.stringify({ models: [{ slug, display_name: slug==="gpt-6-luna"?"Luna Max":"Astra", visibility: "list" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (url.endsWith("/v1/responses")) {
      state.responseRequests.push(JSON.parse(options.body));
      const override = state.responseOverrides.shift();
      if (typeof override === "function") return override(options, state);
      if (override instanceof Response) return override;
      const outputItem = state.responseOutputs.shift() ?? {
        type: "function_call",
        id: "fc-synthetic",
        name: "canvas_present_intake_form",
        arguments: JSON.stringify({ formId: "family-budget-v2", prefillCandidates: [] })
      };
      const response = { id: "resp_synthetic", status: "completed", output: [outputItem],
        usage: { input_tokens: 17, output_tokens: 6, total_tokens: 23 } };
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

test("compact advisor sees updated gap keys and can lead with an explanation in one request", async t => {
  const keys = ["NORTHSTAR_COMPACT_ADVISOR","NORTHSTAR_HARNESS_MINIMAL_CONTEXT","NORTHSTAR_HARNESS_RELIABILITY_V1","NORTHSTAR_ADVISOR_ANSWER"];
  for (const key of keys) {
    const old = process.env[key];
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
    process.env[key] = "1";
  }
  const plan = {order:["facts"], next:"lowMonth", explain:["variable"], lead:true};
  const fetchImpl = createFakeFetch({responseOutputs:[{type:"message",role:"assistant",
    content:[{type:"output_text",text:JSON.stringify(plan)}]}]});
  const fixture = await createAuthorizedTestModel({fetchImpl, getAdvisorGaps:async () => ["cash","lowMonth"]});
  try {
    const reply = await fixture.model.complete({phase:"understand_intent",text:"自僱，淡季點預？",history:[],tools:[],toolChoice:"auto"});
    assert.equal(fetchImpl.state.responseRequests.length,1);
    assert.ok(fetchImpl.state.responseRequests[0].instructions.includes('["cash","lowMonth"]'));
    assert.match(fetchImpl.state.responseRequests[0].instructions,/mortgagePayment.*instalment.*spending currency.*essential costs/);
    assert.deepEqual(JSON.parse(reply.message),plan);
  } finally { await fixture.cleanup(); }
});

async function createAuthorizedTestModel({ fetchImpl, prefix = "chatgpt-budget-", measureRequestBytes, getAdvisorGaps,modelId,reasoningEffort } = {}) {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, prefix));
  const service = createChatGPTPlanService({ dataDirectory: directory, fetchImpl, supported: true, getAdvisorGaps,modelId,reasoningEffort,
    ...(measureRequestBytes ? { measureRequestBytes } : {}), ...fakeProtection(),
    verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" }) });
  await service.connection.initialize();
  await authorize(service, fetchImpl.state);
  const model = createConsentManagedModel(service.model);
  model.setConsent(true);
  return {
    directory,
    service,
    model,
    async cleanup() {
      const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  };
}

test("execution plan and full catalog execute identical steps with measured synthetic adapter requests",async t=>{
  const month=previousCalendarMonth(new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Hong_Kong",year:"numeric",month:"2-digit"}).format(new Date()));
  const sourceExcerpt="上月交通實際 HKD 690";
  const text=sourceExcerpt+"，預算不變。退休生活費點樣檢視？";
  const steps=[{tool:"cashflow.record_monthly_actual",input:{month,categoryId:"transport",sourceExcerpt}},
    {tool:"financial_facts.list",input:{}},{tool:"cashflow.get_monthly_overview",input:{month}}];
  const call=(name,args)=>({type:"function_call",name,arguments:JSON.stringify(args)});
  const reply={order:["actual","variance"],next:"none",steps:["pension"]};
  const settings={EXECUTION_PLAN_V1:"0",HARNESS_MINIMAL_CONTEXT:"1",HARNESS_RELIABILITY_V1:"1",COMPACT_ADVISOR:"1",
    ADVISOR_ANSWER:"1",EXPENSE_PURPOSE_SCOPE_V2:"1",EXPLICIT_BUDGET_FORCE_MODE:"shadow",G03_A1_REPLY_CONTRACT:"strict",
    SKILL_HARNESS_V1:"0",ADVISOR_CONTEXT_ACTIVATION_V1:"0"};
  for(const [key,value] of Object.entries(settings)){
    const k="NORTHSTAR_"+key, old=process.env[k];
    t.after(()=>{if(old===undefined) delete process.env[k];else process.env[k]=old;});
    process.env[k]=value;
  }
  const measurements=[];
  for(const planned of [false,true]){
    process.env.NORTHSTAR_EXECUTION_PLAN_V1=planned?"1":"0";
    const responseOutputs=planned?[call("advisor_execute_plan",{steps})]:steps.map(s=>call(s.tool.replaceAll(".","_"),s.input));
    responseOutputs.push({type:"message",role:"assistant",content:[{type:"output_text",text:JSON.stringify(reply)}]});
    const modelId="gpt-6.3-astra";
    const fetchImpl=createFakeFetch({responseOutputs,slug:modelId});
    const fixture=await createAuthorizedTestModel({fetchImpl,getAdvisorGaps:async()=>["cash"],modelId,reasoningEffort:"low"});
    t.after(()=>fixture.cleanup());
    const store=await createLocalStore(fixture.directory);
    const conversationId="conversation-synthetic-plan";
    const catalog=createCapabilityCatalog({store,getActiveConversationId:()=>conversationId,getCandidate:()=>null,
      getScenarioCandidate:()=>null,getActualCandidate:()=>null,listConversationIds:async()=>[conversationId]});
    const runtime=createAdvisorRuntime({catalog,model:fixture.model});
    const result=await runtime.startIntent(text,{runId:"run-plan-compare",messageId:"message-compare",currentUserText:text,
      dataVersionBefore:null,planId:"plan-local-default",conversationId,history:[]});
    assert.deepEqual(result.toolResults.map(x=>x.capabilityId),steps.map(s=>s.tool));
    assert.ok(result.toolResults.every(x=>x.status==="ok"));
    assert.deepEqual(JSON.parse(result.final.text),reply);
    const snapshot=await store.getSnapshot();
    assert.equal(snapshot.planning.monthlyCashflowRecords.length,1);
    const [row]=snapshot.planning.monthlyCashflowRecords;
    assert.equal(row.amountMinor,"69000");
    assert.equal(result.toolResults[0].result.receipts[0].entityId,row.recordId);
    const requests=fetchImpl.state.responseRequests;
    assert.equal(requests.length,planned?2:4);
    if(planned){
      assert.equal(result.planModelCalls,2);
      assert.deepEqual(requests.map(r=>r.tools.length),[2,0]);
      assert.doesNotMatch(JSON.stringify(requests[1].input),/receiptId|recordId|sourceExcerpt/);
      assert.match(requests[1].instructions,/cash/);
    }
    const size=x=>Buffer.byteLength(JSON.stringify(x));
    measurements.push(requests.map(r=>({tools:r.tools.length,schemaBytes:size(r.tools),bytes:size(r),model:r.model,effort:r.reasoning.effort})));
  }
  t.diagnostic(JSON.stringify(measurements));
  const total=rows=>rows.reduce((n,r)=>n+r.bytes,0);
  assert.ok(total(measurements[1])<total(measurements[0]));
  assert.ok(measurements[1][0].schemaBytes<10000);
});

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
      reasoningEffort: "max",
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

test("ChatGPT credentials can stay separate from an isolated financial data directory", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const dataDirectory = await mkdtemp(path.join(temporaryRoot, "chatgpt-isolated-finances-"));
  const credentialDirectory = await mkdtemp(path.join(temporaryRoot, "chatgpt-shared-auth-"));
  const fetchImpl = createFakeFetch();
  const credential = {
    clientId: "oaiapp-synthetic-client",
    subject: "synthetic-subject",
    accessToken: "SYNTHETIC_ACCESS_TOKEN",
    refreshToken: "SYNTHETIC_REFRESH_TOKEN",
    idToken: "SYNTHETIC_ID_TOKEN",
    tokenType: "Bearer",
    scopes: scope.split(" "),
    expiresAt: Date.now() + 60 * 60_000,
    hostId: "urn:uuid:11111111-2222-4333-8444-555555555555"
  };
  try {
    await writeFile(
      path.join(credentialDirectory, "chatgpt-credentials.dpapi"),
      await fakeProtection().protect(JSON.stringify(credential)) + "\n",
      "utf8"
    );
    await writeFile(path.join(credentialDirectory, "chatgpt-registration.json"), JSON.stringify({
      hostId: credential.hostId,
      clientId: credential.clientId
    }), "utf8");
    const service = createChatGPTPlanService({
      dataDirectory,
      credentialDirectory,
      fetchImpl,
      supported: true,
      ...fakeProtection()
    });

    await service.connection.initialize();

    assert.equal(service.connection.status().connected, true);
    await service.connection.ensureRequestedModelAvailable();
    assert.equal(fetchImpl.state.modelRequests, 1);
    await assert.rejects(readFile(path.join(dataDirectory, "chatgpt-credentials.dpapi")), { code: "ENOENT" });
    await assert.rejects(readFile(path.join(dataDirectory, "chatgpt-registration.json")), { code: "ENOENT" });
    assert.equal((await readFile(path.join(credentialDirectory, "chatgpt-credentials.dpapi"), "utf8")).includes("SYNTHETIC_ACCESS_TOKEN"), false);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [dataDirectory, credentialDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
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
    assert.match(formResult.final.text, /未提供的項目留空.*按一次記錄便會保存/u);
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
        "canvas_present_monthly_cashflow_form",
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
    assert.ok(fetchImpl.state.responseRequests.every((request) => request.model === "gpt-6-luna" && request.reasoning.effort === "max" && request.store === false));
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

test("ChatGPT plan model sends Luna Max through Responses and returns one typed harness tool proposal", async () => {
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
    assert.equal(response.type, "tool_call");
    assert.equal(response.name, "canvas_present_intake_form");
    assert.deepEqual(response.arguments, { formId: "family-budget-v2", prefillCandidates: [] });
    assert.match(response.providerRequestId, /^provider-request-[0-9a-f-]{36}$/u);
    assert.equal(response.providerResponseId, "resp_synthetic");
    assert.equal(response.providerRequestCount, 1);
    assert.equal(fetchImpl.state.modelRequests, 1, "the account-specific model list is checked before sending the user's message");
    assert.equal(fetchImpl.state.responseRequests.length, 1);
    const body = fetchImpl.state.responseRequests[0];
    assert.equal(body.model, "gpt-6-luna");
    assert.deepEqual(body.reasoning, { effort: "max" });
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

test("the per-run provider ledger rejects an N+1 normal continuation before fetch", async () => {
  const fetchImpl = createFakeFetch();
  const fixture = await createAuthorizedTestModel({ fetchImpl, prefix: "chatgpt-budget-normal-" });
  const budget = createProviderRequestBudgetLedger({ runId: "run-synthetic-normal-budget", limits: {
    maxRequests: 1, maxRequestBytes: 1024 * 1024, maxCumulativeRequestBytes: 2 * 1024 * 1024
  } });
  try {
    const common = { runId: budget.runId, providerRequestBudget: budget, phase: "understand_intent",
      text: "合成延續測試", history: [], tools: [], toolChoice: "auto" };
    await fixture.model.complete(common);
    await assert.rejects(fixture.model.complete(common), (error) => {
      assert.equal(error.chatGPTRunDiagnostic.code, "provider_budget_exceeded");
      assert.equal(error.chatGPTRunDiagnostic.budgetReason, "request_limit");
      return true;
    });
    assert.equal(fetchImpl.state.responseRequests.length, 1, "the second continuation is rejected before the Responses fetch");
    assert.deepEqual({ attempts: budget.snapshot().adapterRequestAttempts,
      slots: budget.snapshot().reservedRequestSlots, dispatched: budget.snapshot().dispatchInvocations,
      responses: budget.snapshot().providerResponsesObserved }, { attempts: 2, slots: 1, dispatched: 1, responses: 1 });
  } finally { await fixture.cleanup(); }
});

test("the numeric-repair request must reserve a second slot and is blocked before fetch when the run cap is full", async () => {
  const fetchImpl = createFakeFetch({ responseOutputs: [{ type: "message", id: "msg-unsupported-budget-number",
    role: "assistant", content: [{ type: "output_text", text: "收入合計 HKD 88,000，這是稅後嗎？" }] }] });
  const fixture = await createAuthorizedTestModel({ fetchImpl, prefix: "chatgpt-budget-repair-" });
  const budget = createProviderRequestBudgetLedger({ runId: "run-synthetic-repair-budget", limits: {
    maxRequests: 1, maxRequestBytes: 1024 * 1024, maxCumulativeRequestBytes: 2 * 1024 * 1024
  } });
  try {
    await assert.rejects(fixture.model.complete({ runId: budget.runId, providerRequestBudget: budget,
      phase: "understand_intent", text: "合成收入問題", history: [], tools: [], toolChoice: "auto" }), (error) => {
      assert.equal(error.chatGPTRunDiagnostic.code, "provider_budget_exceeded");
      assert.equal(error.chatGPTRunDiagnostic.budgetReason, "request_limit");
      return true;
    });
    assert.equal(fetchImpl.state.responseRequests.length, 1, "numeric repair is rejected before its second fetch");
    assert.equal(budget.snapshot().adapterRequestAttempts, 2);
    assert.equal(budget.snapshot().reservedRequestSlots, 1);
    assert.equal(budget.snapshot().dispatchInvocations, 1);
    assert.equal(budget.snapshot().reservations[0].repairAttempt, false);
  } finally { await fixture.cleanup(); }
});

test("serialized request bytes include the full request and missing byte measurement fails closed", async () => {
  const oversizedFetch = createFakeFetch();
  const oversizedFixture = await createAuthorizedTestModel({ fetchImpl: oversizedFetch, prefix: "chatgpt-budget-bytes-" });
  const byteBudget = createProviderRequestBudgetLedger({ runId: "run-synthetic-byte-budget", limits: {
    maxRequests: 3, maxRequestBytes: 32, maxCumulativeRequestBytes: 64
  } });
  try {
    await assert.rejects(oversizedFixture.model.complete({ runId: byteBudget.runId, providerRequestBudget: byteBudget,
      phase: "understand_intent", text: "完整 request body 會超過限制", history: [], tools: [], toolChoice: "auto" }), (error) => {
      assert.equal(error.chatGPTRunDiagnostic.budgetReason, "request_bytes_limit");
      return true;
    });
    assert.equal(oversizedFetch.state.responseRequests.length, 0);
    assert.equal(byteBudget.snapshot().reservedRequestSlots, 0);
  } finally { await oversizedFixture.cleanup(); }

  const unmeasuredFetch = createFakeFetch();
  const unmeasuredFixture = await createAuthorizedTestModel({ fetchImpl: unmeasuredFetch,
    prefix: "chatgpt-budget-unmeasured-", measureRequestBytes: () => null });
  const unmeasuredBudget = createProviderRequestBudgetLedger({ runId: "run-synthetic-unmeasured-budget", limits: {
    maxRequests: 3, maxRequestBytes: 1024 * 1024, maxCumulativeRequestBytes: 2 * 1024 * 1024
  } });
  try {
    await assert.rejects(unmeasuredFixture.model.complete({ runId: unmeasuredBudget.runId,
      providerRequestBudget: unmeasuredBudget, phase: "understand_intent", text: "bytes 無法測量", history: [],
      tools: [], toolChoice: "auto" }), (error) => {
      assert.equal(error.chatGPTRunDiagnostic.budgetReason, "request_bytes_unavailable");
      return true;
    });
    assert.equal(unmeasuredFetch.state.responseRequests.length, 0, "an unknown byte estimate cannot reach fetch");
    assert.equal(unmeasuredBudget.snapshot().reservedRequestSlots, 0);
  } finally { await unmeasuredFixture.cleanup(); }
});

test("a sent request without provider usage consumes its slot and blocks later calls", async () => {
  const toolProposal = { type: "function_call", id: "fc-no-usage", name: "canvas_present_intake_form",
    arguments: JSON.stringify({ formId: "family-budget-v2", prefillCandidates: [] }) };
  const fetchImpl = createFakeFetch({ responseOverrides: [() => new Response("data: " + JSON.stringify({
    type: "response.completed", response: { id: "resp_no_usage", status: "completed", output: [toolProposal] }
  }) + "\n\n", { status: 200, headers: { "Content-Type": "text/event-stream", "x-request-id": "req_no_usage" } })] });
  const fixture = await createAuthorizedTestModel({ fetchImpl, prefix: "chatgpt-budget-unknown-usage-" });
  const budget = createProviderRequestBudgetLedger({ runId: "run-synthetic-unknown-usage", limits: {
    maxRequests: 4, maxRequestBytes: 1024 * 1024, maxCumulativeRequestBytes: 2 * 1024 * 1024
  } });
  try {
    const common = { runId: budget.runId, providerRequestBudget: budget, phase: "understand_intent",
      text: "無 usage 測試", history: [], tools: [], toolChoice: "auto" };
    const first = await fixture.model.complete(common);
    assert.equal(first.type, "tool_call", "a completed provider response remains available to this turn");
    assert.equal(budget.snapshot().tokenCap.status, "not_guaranteed");
    assert.equal(budget.snapshot().usageUnknownResponses, 1);
    await assert.rejects(fixture.model.complete(common), (error) => {
      assert.equal(error.chatGPTRunDiagnostic.budgetReason, "usage_or_response_unknown");
      return true;
    });
    assert.equal(fetchImpl.state.responseRequests.length, 1);
    assert.equal(budget.snapshot().dispatchInvocations, 1);
  } finally { await fixture.cleanup(); }
});

test("a request with no provider response is not refunded and no retry can dispatch after accounting becomes unknown", async () => {
  const fetchImpl = createFakeFetch({ responseOverrides: [() => { throw new Error("synthetic transport timeout"); }] });
  const fixture = await createAuthorizedTestModel({ fetchImpl, prefix: "chatgpt-budget-transport-" });
  const budget = createProviderRequestBudgetLedger({ runId: "run-synthetic-transport-budget", limits: {
    maxRequests: 4, maxRequestBytes: 1024 * 1024, maxCumulativeRequestBytes: 2 * 1024 * 1024
  } });
  try {
    const common = { runId: budget.runId, providerRequestBudget: budget, phase: "understand_intent",
      text: "合成傳輸中斷", history: [], tools: [], toolChoice: "auto" };
    await assert.rejects(fixture.model.complete(common), (error) => {
      assert.equal(error.chatGPTRunDiagnostic.code, "network");
      return true;
    });
    await assert.rejects(fixture.model.complete(common), (error) => {
      assert.equal(error.chatGPTRunDiagnostic.code, "provider_budget_exceeded");
      assert.equal(error.chatGPTRunDiagnostic.budgetReason, "usage_or_response_unknown");
      return true;
    });
    assert.equal(fetchImpl.state.responseRequests.length, 1, "retry is stopped before a second fetch");
    assert.equal(budget.snapshot().reservedRequestSlots, 1);
    assert.equal(budget.snapshot().dispatchInvocations, 1);
    assert.equal(budget.snapshot().providerResponsesObserved, 0);
    assert.equal(budget.snapshot().usageUnknownResponses, 1);
  } finally { await fixture.cleanup(); }
});

test("closing a completed run ledger prevents a late adapter call from sending", async () => {
  const fetchImpl = createFakeFetch();
  const fixture = await createAuthorizedTestModel({ fetchImpl, prefix: "chatgpt-budget-closed-" });
  const budget = createProviderRequestBudgetLedger({ runId: "run-synthetic-closed-budget", limits: {
    maxRequests: 4, maxRequestBytes: 1024 * 1024, maxCumulativeRequestBytes: 2 * 1024 * 1024
  } });
  try {
    await fixture.model.complete({ runId: budget.runId, providerRequestBudget: budget,
      phase: "understand_intent", text: "完成後關閉 ledger", history: [], tools: [], toolChoice: "auto" });
    budget.close("terminal_completed");
    await assert.rejects(fixture.model.complete({ runId: budget.runId, providerRequestBudget: budget,
      phase: "understand_intent", text: "不得再送", history: [], tools: [], toolChoice: "auto" }), (error) => {
      assert.equal(error.chatGPTRunDiagnostic.budgetReason, "run_closed");
      return true;
    });
    assert.equal(fetchImpl.state.responseRequests.length, 1);
  } finally { await fixture.cleanup(); }
});

test("ChatGPT retries a text draft with the LLM when an unsupported number would hide its useful reply", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-numeric-repair-"));
  const fetchImpl = createFakeFetch({ responseOutputs: [
    {
      type: "message",
      id: "msg-unsupported-number",
      role: "assistant",
      content: [{ type: "output_text", text: "你和太太的收入合計 HKD 88,000，這是稅後嗎？" }]
    },
    {
      type: "message",
      id: "msg-repaired-reply",
      role: "assistant",
      content: [{ type: "output_text", text: "我會把你和太太的收入分開整理。兩筆都是港幣、稅後收入嗎？" }]
    }
  ] });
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
    const providerEvents = { started: [], completed: [], failed: [], usage: [], metrics: [] };

    const result = await model.complete({
      phase: "understand_intent",
      text: "每月我 HKD 52,000，太太 HKD 36,000 收入。",
      history: [{ role: "assistant", content: "想先從每月收入和主要開支開始嗎？" }],
      tools: [],
      toolChoice: "auto",
      onProviderRequestStarted: (event) => providerEvents.started.push(event),
      onProviderRequestCompleted: (event) => providerEvents.completed.push(event),
      onProviderRequestFailed: (event) => providerEvents.failed.push(event),
      onModelUsage: (usage, event) => providerEvents.usage.push({ usage, event }),
      onPromptMetrics: (metrics, event) => providerEvents.metrics.push({ metrics, event })
    });

    assert.equal(result.type, "final");
    assert.equal(result.message, "我會把你和太太的收入分開整理。兩筆都是港幣、稅後收入嗎？");
    assert.equal(result.providerRequestCount, 2);
    assert.match(result.providerRequestId, /^provider-request-[0-9a-f-]{36}$/u);
    assert.equal(fetchImpl.state.responseRequests.length, 2);
    const [original, repair] = fetchImpl.state.responseRequests;
    assert.equal(original.tool_choice, "auto");
    assert.equal(repair.tool_choice, "auto", "the LLM still chooses whether a tool is needed");
    assert.deepEqual(repair.input, original.input);
    assert.match(repair.instructions, /platform rejected the previous text draft/u);
    assert.match(repair.instructions, /with no digits, monetary amounts, number words, sums or totals/u);
    assert.equal(providerEvents.started.length, 2);
    assert.equal(providerEvents.started[0].repairAttempt, false);
    assert.equal(providerEvents.started[1].repairAttempt, true);
    assert.notEqual(providerEvents.started[0].providerRequestId, providerEvents.started[1].providerRequestId);
    assert.equal(providerEvents.completed.length, 2);
    assert.equal(providerEvents.failed.length, 0);
    assert.equal(providerEvents.usage.length, 2);
    assert.equal(providerEvents.metrics.length, 2);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("a numeric-repair provider interruption is tied to its second request and retains bounded metadata", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-numeric-repair-incomplete-"));
  const fetchImpl = createFakeFetch({
    responseOutputs: [{
      type: "message", id: "msg-unsupported-number", role: "assistant",
      content: [{ type: "output_text", text: "你們每月收入合共 HKD 88,000，這是稅後嗎？" }]
    }],
    responseOverrides: [null, () => new Response("data: " + JSON.stringify({
      type: "response.incomplete",
      response: { id: "resp_repair_incomplete", status: "incomplete",
        incomplete_details: { reason: "max_messages" }, usage: { input_tokens: 111, output_tokens: 22, total_tokens: 133 } }
    }) + "\n\n", { status: 200, headers: { "Content-Type": "text/event-stream", "x-request-id": "req_repair_incomplete" } })]
  });
  try {
    const service = createChatGPTPlanService({ dataDirectory: directory, fetchImpl, supported: true, ...fakeProtection(),
      verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" }) });
    await service.connection.initialize();
    await authorize(service, fetchImpl.state);
    const model = createConsentManagedModel(service.model);
    model.setConsent(true);
    const providerEvents = { started: [], completed: [], failed: [], usage: [] };
    await assert.rejects(model.complete({
      phase: "understand_intent", text: "合成詢問收入", history: [], tools: [], toolChoice: "auto",
      onProviderRequestStarted: (event) => providerEvents.started.push(event),
      onProviderRequestCompleted: (event) => providerEvents.completed.push(event),
      onProviderRequestFailed: (event) => providerEvents.failed.push(event),
      onModelUsage: (usage, event) => providerEvents.usage.push({ usage, event })
    }), (error) => {
      assert.equal(safeChatGPTRunFailure(error).includes("ChatGPT 回覆中斷"), true);
      assert.deepEqual(error.chatGPTRunDiagnostic, {
        code: "incomplete", status: 200, requestId: "req_repair_incomplete",
        incompleteReason: "max_messages", providerResponseId: "resp_repair_incomplete"
      });
      return true;
    });
    assert.equal(providerEvents.started.length, 2);
    assert.equal(providerEvents.started[1].repairAttempt, true);
    assert.equal(providerEvents.completed.length, 1);
    assert.equal(providerEvents.failed.length, 1);
    assert.equal(providerEvents.failed[0].providerRequestId, providerEvents.started[1].providerRequestId);
    assert.equal(providerEvents.failed[0].requestId, "req_repair_incomplete");
    assert.equal(providerEvents.failed[0].usageStatus, "available");
    assert.equal(providerEvents.failed[0].failure.incompleteReason, "max_messages");
    assert.equal(providerEvents.usage.length, 2);
    assert.equal(providerEvents.usage[1].usage.input_tokens, 111);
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
      name: "incomplete response keeps bounded provider diagnostics and usage",
      expected: ["ChatGPT 回覆中斷", "HTTP 200", "req_incomplete123"],
      expectedDiagnostic: { incompleteReason: "max_output_tokens", providerResponseId: "resp_synthetic123" },
      expectedUsage: { input_tokens: 321, output_tokens: 654, total_tokens: 975 },
      response: () => new Response("data: " + JSON.stringify({
        type: "response.incomplete",
        response: {
          id: "resp_synthetic123",
          status: "incomplete",
          incomplete_details: { reason: "max_output_tokens" },
          usage: { input_tokens: 321, output_tokens: 654, total_tokens: 975 }
        }
      }) + "\n\n", { status: 200, headers: { "Content-Type": "text/event-stream", "x-request-id": "req_incomplete123" } })
    },
    {
      name: "unknown incomplete reason and invalid response id are not retained",
      expected: ["ChatGPT 回覆中斷", "HTTP 200"],
      forbiddenDiagnostic: ["incompleteReason", "providerResponseId"],
      response: () => new Response("data: " + JSON.stringify({
        type: "response.incomplete",
        response: { id: "SENSITIVE_RESPONSE_ID", incomplete_details: { reason: "SENSITIVE_REASON" } }
      }) + "\n\n", { status: 200, headers: { "Content-Type": "text/event-stream" } })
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
    let runFailure = null;
    let reportedUsage = null;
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
        toolChoice: "none",
        onModelUsage: (usage) => { reportedUsage = usage; }
      }), (error) => {
        runFailure = error;
        const message = safeChatGPTRunFailure(error);
        assert.ok(message, testCase.name);
        for (const item of testCase.expected) assert.ok(message.includes(item), testCase.name + ": " + item);
        assert.doesNotMatch(message, /SENSITIVE/u);
        return true;
      });
      for (const [key, value] of Object.entries(testCase.expectedDiagnostic ?? {})) {
        assert.equal(runFailure?.chatGPTRunDiagnostic?.[key], value, testCase.name + ": " + key);
      }
      for (const key of testCase.forbiddenDiagnostic ?? []) {
        assert.equal(Object.hasOwn(runFailure?.chatGPTRunDiagnostic ?? {}, key), false, testCase.name + ": " + key);
      }
      assert.deepEqual(reportedUsage, testCase.expectedUsage ?? null, testCase.name + ": usage");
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

test("a model request timeout keeps a safe timeout diagnostic instead of becoming a generic runtime error", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "chatgpt-run-timeout-"));
  const baseFetch = createFakeFetch();
  const fetchImpl = async (input, options = {}) => {
    if (String(input).endsWith("/v1/responses")) {
      baseFetch.state.responseRequests.push(JSON.parse(options.body));
      return new Promise((_resolve, reject) => {
        const abort = () => reject(options.signal?.reason ?? new Error("synthetic abort"));
        if (options.signal?.aborted) abort();
        else options.signal?.addEventListener("abort", abort, { once: true });
      });
    }
    return baseFetch(input, options);
  };
  fetchImpl.state = baseFetch.state;
  try {
    const service = createChatGPTPlanService({
      dataDirectory: directory,
      fetchImpl,
      timeoutMs: 10,
      supported: true,
      ...fakeProtection(),
      verifyIdentity: async () => ({ iss: "https://auth.openai.com", sub: "synthetic-subject" })
    });
    await service.connection.initialize();
    await authorize(service, fetchImpl.state);
    await assert.rejects(service.model.complete({
      phase: "understand_intent",
      text: "合成逾時案例",
      tools: [],
      toolChoice: "none"
    }), (error) => {
      assert.equal(error.chatGPTRunDiagnostic?.code, "timeout");
      const message = safeChatGPTRunFailure(error);
      assert.match(message, /回覆逾時/u);
      assert.doesNotMatch(message, /SENSITIVE|synthetic abort/u);
      return true;
    });
    assert.equal(baseFetch.state.responseRequests.length, 1);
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
      /未提供所選模型/u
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

test("picker uses selected profile and checks availability separately from the default", async t => {
  const fetchImpl=createFakeFetch({slug:"gpt-6.3-astra",responseOutputs:[
    {type:"message",role:"assistant",content:[{type:"output_text",text:"合成回覆"}]}
  ]});
  const fixture=await createAuthorizedTestModel({fetchImpl});
  t.after(()=>fixture.cleanup());
  const model=fixture.service.forModel("gpt-6.3-astra","low");
  await model.complete({phase:"understand_intent",text:"合成案例",history:[],tools:[],toolChoice:"auto"});
  assert.equal(fetchImpl.state.responseRequests[0].model,"gpt-6.3-astra");
  assert.equal(fetchImpl.state.responseRequests[0].reasoning.effort,"low");
  await assert.rejects(fixture.service.connection.ensureRequestedModelAvailable());
  assert.equal(fixture.service.model.modelId,"gpt-6-luna");
  assert.equal(fetchImpl.state.responseRequests.length,1);
});
