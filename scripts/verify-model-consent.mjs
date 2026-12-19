import assert from "node:assert/strict";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modelRequests = [];
const provider = createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  modelRequests.push(body);
  response.writeHead(200, { "Content-Type": "application/json" });
  const evidenceTool = body.tools.find((tool) => tool.function?.name === "evidence_explain_current_cashflow");
  const coverageTool = body.tools.find((tool) => tool.function?.name === "planning_get_coverage");
  const currentUserText = [...body.messages].reverse().find((message) => message.role === "user")?.content ?? "";
  const latestSystemMessage = [...body.messages].reverse().find((message) => message.role === "system")?.content ?? "";
  if (latestSystemMessage.includes("The platform has read the current saved revision and produced typed deterministic evidence and field source metadata.")) {
    response.end(JSON.stringify({
      choices: [{ message: { role: "assistant", content: "資料區已列出每月計算結果、所用資料和計算範圍。" } }]
    }));
    return;
  }
  if (latestSystemMessage.includes("The platform has read the current local plan. Legacy monthly-budget field statuses are")) {
    response.end(JSON.stringify({
      choices: [{ message: { role: "assistant", content: "我已整理目前記錄和未知資料；這次查詢沒有更改計劃。" } }]
    }));
    return;
  }
  if (evidenceTool && /(?:餘額|現金流|試算).{0,12}(?:點解|為什麼|為何|點樣|怎樣|來源)/u.test(currentUserText)) {
    response.end(JSON.stringify({
      choices: [{ message: {
        role: "assistant",
        tool_calls: [{
          type: "function",
          function: { name: evidenceTool.function.name, arguments: "{}" }
        }]
      } }]
    }));
    return;
  }
  if (coverageTool && /(?:資料|欄位).{0,12}(?:未提供|還差|仲差|缺少|欠缺|未填)/u.test(currentUserText)) {
    response.end(JSON.stringify({
      choices: [{ message: {
        role: "assistant",
        tool_calls: [{
          type: "function",
          function: { name: coverageTool.function.name, arguments: "{}" }
        }]
      } }]
    }));
    return;
  }
  if (latestSystemMessage.includes("A short monthly budget form now appears alongside the conversation.")) {
    response.end(JSON.stringify({
      choices: [{ message: { role: "assistant", content: "表格已開啟；你可以核對已填內容，也可以把未知欄位留空。" } }]
    }));
    return;
  }
  if (latestSystemMessage.includes("The local finance capability returned typed evidence.")) {
    response.end(JSON.stringify({
      choices: [{ message: { role: "assistant", content: "Canvas 已列出計算結果、資料來源和適用限制。" } }]
    }));
    return;
  }
  const formTool = body.tools.find((tool) => tool.function?.name === "canvas_present_intake_form");
  if (formTool) {
    response.end(JSON.stringify({
      choices: [{ message: {
        role: "assistant",
        tool_calls: [{
          type: "function",
          function: {
            name: formTool.function.name,
            arguments: JSON.stringify({ formId: "family-budget-v2", prefillCandidates: [] })
          }
        }]
      } }]
    }));
    return;
  }
  const financeTool = body.tools.find((tool) => tool.function?.name === "finance_project_monthly_cashflow");
  if (financeTool) {
    response.end(JSON.stringify({
      choices: [{ message: {
        role: "assistant",
        tool_calls: [{
          type: "function",
          function: { name: financeTool.function.name, arguments: "{}" }
        }]
      } }]
    }));
    return;
  }
  response.end(JSON.stringify({
    choices: [{ message: { role: "assistant", content: "我已整理目前需要核對的每月資料，尚未保存。" } }]
  }));
});
const portlessPort = Number(process.env.NORTHSTAR_E2E_PORTLESS_PORT ?? "1457");
const providerRouteName = "northstar-v4-consent-provider";
const providerUrl = "http://127.0.0.1:" + portlessPort + "/v1/chat/completions";
const providerHostHeader = providerRouteName + ".localhost:" + portlessPort;
const demo = await startPortlessE2EDemo({
  routeName: "northstar-v4-verify-consent",
  serverPath: path.join(rootDirectory, process.argv.includes("--built") ? "dist" : ".", "src", "server.mjs"),
  dataPrefix: "northstar-consent-",
  envOverrides: {
    NORTHSTAR_ADVISOR_PROVIDER: "local-openai-compatible",
    NORTHSTAR_MODEL_BASE_URL: providerUrl,
    NORTHSTAR_MODEL_HOST_HEADER: providerHostHeader,
    NORTHSTAR_MODEL_ID: "consent-integration-synthetic-model"
  }
});
const { baseUrl } = demo;

async function request(url, options = {}) {
  const response = await demo.fetch(url, options);
  const body = options.rawText ? await response.text() : await response.json();
  return { response, body };
}

async function post(route, token, origin, body) {
  return request(baseUrl + route, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Origin": origin,
      "X-Northstar-Session": token
    },
    body: JSON.stringify(body)
  });
}

function parseSse(raw) {
  return raw.split(/\r?\n\r?\n/u).flatMap((frame) => {
    const dataLine = frame.split(/\r?\n/u).find((line) => line.startsWith("data:"));
    if (!dataLine) return [];
    return [JSON.parse(dataLine.slice("data:".length).trim())];
  });
}

async function runOperation(token, origin, operation) {
  const started = await post("/api/runs", token, origin, operation);
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  const stream = await request(baseUrl + "/api/runs/" + encodeURIComponent(started.body.runId) + "/events", {
    headers: { "X-Northstar-Session": token, "Accept": "text/event-stream" },
    rawText: true
  });
  assert.equal(stream.response.status, 200, stream.body);
  const events = parseSse(stream.body);
  assert.equal(events.at(-1)?.type, "result", JSON.stringify({ terminal: events.at(-1), modelRequestCount: modelRequests.length }));
  return { started: started.body, events, result: events.at(-1).result };
}

async function runIntent(token, origin, text) {
  const operation = await runOperation(token, origin, { action: "intent", text });
  return operation.events;
}

try {
  provider.listen(0, "127.0.0.1");
  await new Promise((resolve, reject) => {
    provider.once("listening", resolve);
    provider.once("error", reject);
  });
  await demo.registerAlias(providerRouteName, provider.address().port);
  const providerProbe = await demo.fetchRoute(providerRouteName, providerUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [], tools: [] })
  });
  assert.equal(providerProbe.status, 200, "the test model endpoint is reachable through its named Portless route");
  modelRequests.length = 0;

  const page = await demo.fetch(baseUrl + "/");
  const html = await page.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
  assert.ok(token, "page exposes a per-process session token");
  const origin = new URL(baseUrl).origin;
  const authHeaders = { "X-Northstar-Session": token };

  const initial = await request(baseUrl + "/api/consent", { headers: authHeaders });
  assert.deepEqual(initial.body, { providerMode: "local-openai-compatible", required: true, granted: false, connection: null });
  const blocked = await post("/api/runs", token, origin, {
    action: "intent",
    text: "請整理搬屋後的家庭月度預算"
  });
  assert.equal(blocked.response.status, 403, "API blocks AI runs before session consent");
  assert.equal(modelRequests.length, 0, "unconsented text never reaches the model endpoint");

  const choices=await request(baseUrl+"/api/advisor/models",{headers:authHeaders});
  assert.equal(choices.body.preferred,"local");
  assert.equal(choices.body.options.length,1);
  async function sendWithProfile(profile) {
    return request(baseUrl+"/api/runs",{
      method:"POST",headers:{...authHeaders,Origin:origin,"Content-Type":"application/json","X-Northstar-Model":profile},
      body:JSON.stringify({action:"intent",text:"請整理搬屋後的每月收支"})
    });
  }
  assert.equal((await sendWithProfile("unlisted")).response.status,400);
  assert.equal(modelRequests.length,0);
  const grant = await post("/api/consent", token, origin, { granted: true });
  assert.equal(grant.response.status, 200);
  assert.equal(grant.body.granted, true);
  const firstRunEvents = await runIntent(token, origin, "請整理搬屋後的每月收支");
  assert.equal(modelRequests.length, 2, "explicit consent enables the local model/form/follow-up loop");
  assert.ok(firstRunEvents.some((event) => event.type === "form"), "the local model's typed tool call presents the shared Canvas form");
  assert.equal(firstRunEvents.at(-1)?.result?.form?.formId, "family-budget-v2");
  const firstTurnToolNames = new Set(modelRequests[0].tools.map((tool) => tool.function?.name));
  for (const toolName of [
    "canvas_present_intake_form",
    "financial_facts_prepare",
    "planning_get_coverage",
    "goals_prepare",
    "reviews_start",
    "projection_prepare"
  ]) assert.ok(firstTurnToolNames.has(toolName), "the model can select " + toolName + " from the current capability directory");
  for (const toolName of [
    "goals_confirm",
    "reviews_confirm_summary",
    "financial_items_confirm",
    "financial_facts_confirm",
    "balance_observations_confirm",
    "projection_confirm",
    "plan_publish_revision"
  ]) assert.equal(firstTurnToolNames.has(toolName), false, "the model cannot bypass confirmation with " + toolName);
  assert.equal(modelRequests[0].tool_choice, "auto");
  assert.equal(modelRequests[1].tools.some((tool) => tool.function?.name === "canvas_present_intake_form"), false,
    "the form follow-up cannot replace the already-open form");

  const beforeSubmit = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(beforeSubmit.body.plan.revisionNumber, 0, "opening the form does not write a plan revision");
  const submissionRun = await runOperation(token, origin, {
    action: "submit-form",
    formId: "family-budget-v2",
    values: {
      monthly_income: { amount: "80000", certainty: "estimate", effectiveMonth: "2026-10" },
      current_rent: { amount: "20000", certainty: "estimate", effectiveMonth: "2026-10" },
      target_rent: { amount: "25000", certainty: "estimate", effectiveMonth: "2026-10" },
      monthly_commitments: { amount: "24000", certainty: "estimate", effectiveMonth: "2026-10" },
      care_education: { amount: "12000", certainty: "estimate", effectiveMonth: "2026-10" }
    }
  });
  assert.equal(submissionRun.result.receipt.status, "saved", "one deliberate form submission saves the typed platform data locally");
  assert.equal(submissionRun.events.some((event) => event.type === "form-candidate"), false,
    "one deliberate form submission does not create a second review step");
  assert.deepEqual(
    submissionRun.events.filter((event) => ["receipt", "analysis", "final"].includes(event.type)).map((event) => event.type),
    ["receipt", "analysis", "final"],
    "the one-submit harness-to-Canvas flow emits its save receipt, deterministic evidence, and final response"
  );
  assert.equal(submissionRun.result.evidence?.valueCents, "1900000", JSON.stringify({
    result: submissionRun.result,
    events: submissionRun.events.map(({ type, status, title, message, capabilityId }) => ({ type, status, title, message, capabilityId })),
    modelTurns: modelRequests.slice(2).map((entry) => ({
      choice: entry.tool_choice,
      toolNames: entry.tools.map((tool) => tool.function?.name),
      lastMessage: entry.messages.at(-1)?.content?.slice(0, 160)
    }))
  }));
  assert.equal(submissionRun.result.evidence?.calcPolicyId, "hk-monthly-cashflow-demo-0.1.0");
  const persisted = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(persisted.body.plan.revisionNumber, 1, "one deliberate form submission persists one local revision");
  assert.equal(persisted.body.lastReceipt.revisionId, submissionRun.result.receipt.revisionId);
  assert.equal(modelRequests.length, 4, "only the harness's analysis-tool selection adds another model cycle");
  assert.deepEqual(modelRequests[2].tools.map((tool) => tool.function?.name), ["finance_project_monthly_cashflow"],
    "the model receives only one deterministic finance capability after the confirmed write");
  assert.equal(modelRequests[2].tool_choice, "required");
  assert.ok(modelRequests[3].messages.some((message) => message.content?.includes("The local finance capability returned typed evidence.")),
    "the follow-up receives deterministic evidence and its explanation limits");

  const explanationEvents = await runIntent(token, origin, "這個每月餘額是怎樣計出來的？");
  assert.equal(modelRequests.length, 6, "the source question uses its own bounded model/tool/model cycle");
  assert.ok(explanationEvents.some((event) => event.type === "analysis-explanation"), "the platform result is published to the shared Canvas event stream");
  assert.equal(explanationEvents.at(-1)?.result?.analysisExplanation?.evidence?.valueCents, "1900000");
  assert.equal(explanationEvents.at(-1)?.result?.analysisExplanation?.sourceFacts?.length, 5);
  assert.deepEqual(modelRequests[4].tools.map((tool) => tool.function?.name).filter((name) => name === "evidence_explain_current_cashflow"),
    ["evidence_explain_current_cashflow"], "the natural-language request selects the bounded read-only source capability");
  assert.ok(modelRequests[5].messages.some((message) => message.content?.includes("The platform has read the current saved revision and produced typed deterministic evidence and field source metadata.")),
    "the source follow-up receives evidence guidance after the read-only tool result");
  const sourceFollowup = JSON.stringify(modelRequests[5]);
  assert.equal(sourceFollowup.includes("1900000"), false, "stored calculation results stay on the local Canvas and are not sent back to the model");
  assert.equal(sourceFollowup.includes("8000000"), false, "source fact amounts stay on the local Canvas and are not sent back to the model");
  assert.equal(sourceFollowup.includes("你在共享 Canvas 表格提供"), false, "stored source labels stay on the local Canvas and are not sent back to the model");
  const afterExplanation = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterExplanation.body.plan.revisionNumber, 1, "source explanation does not change the saved revision");
  assert.equal(afterExplanation.body.analysisCount, 1, "read-only explanation does not persist duplicate analysis evidence");

  const coverageEvents = await runIntent(token, origin, "仲有咩資料未提供？");
  assert.equal(modelRequests.length, 8, "the coverage question uses its own bounded model/tool/model cycle");
  assert.ok(coverageEvents.some((event) => event.type === "budget-coverage"), "typed field coverage is published to the shared Canvas event stream");
  assert.deepEqual(modelRequests[6].tools.map((tool) => tool.function?.name).filter((name) => name === "planning_get_coverage"),
    ["planning_get_coverage"], "the natural-language request selects the typed read-only coverage capability");
  assert.ok(modelRequests[7].messages.some((message) => message.content?.includes("The platform has read the current local plan. Legacy monthly-budget field statuses")),
    "the coverage follow-up receives the current read-only inventory and collection limits");
  const coverageFollowup = JSON.stringify(modelRequests[7]);
  assert.equal(coverageFollowup.includes("1900000"), false, "coverage follow-up does not expose a stored calculation amount to the model");
  assert.equal(coverageFollowup.includes("8000000"), false, "coverage follow-up does not expose stored income to the model");
  const afterCoverage = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterCoverage.body.plan.revisionNumber, 1, "coverage does not change the saved revision");
  assert.equal(afterCoverage.body.analysisCount, 1, "coverage does not persist duplicate financial evidence");

  const revoke = await post("/api/consent", token, origin, { granted: false });
  assert.equal(revoke.response.status, 200);
  assert.equal(revoke.body.granted, false);
  const blockedAfterRevoke = await post("/api/runs", token, origin, {
    action: "intent",
    text: "再整理一遍"
  });
  assert.equal(blockedAfterRevoke.response.status, 403, "withdrawing consent blocks subsequent model runs");
  const blockedCorrection = await post("/api/forms/update", token, origin, {
    text: "修正草稿",
    formId: "family-budget-v2",
    values: {}
  });
  assert.equal(blockedCorrection.response.status, 403, "direct form-correction route also checks consent");
  const blockedNoteConversion = await post("/api/session-notes/convert", token, origin, { noteId: "note-synthetic" });
  assert.equal(blockedNoteConversion.response.status, 403, "direct note-conversion route also checks consent");
  const blockedLegacyConfirmation = await post("/api/forms/confirm", token, origin, {
    candidateId: "candidate-synthetic",
    confirmationToken: "token-synthetic"
  });
  assert.equal(blockedLegacyConfirmation.response.status, 403, "direct confirmation/analysis route checks consent before saving");
  assert.equal(modelRequests.length, 8, "revoked session content never reaches the model endpoint");

  const regrant = await post("/api/consent", token, origin, { granted: true });
  assert.equal(regrant.body.granted, true);
  await runIntent(token, origin, "請只用這一句作本次整理");
  assert.equal(modelRequests.length, 10);
  assert.equal(
    JSON.stringify(modelRequests[8]).includes("請整理搬屋後的每月收支"),
    false,
    "withdrawal clears prior conversation context before any later consented run"
  );
  await post("/api/consent",token,origin,{granted:false});
  const picked = await sendWithProfile("local");
  assert.equal(picked.response.status,202);
  const final = await request(baseUrl+"/api/runs/"+picked.body.runId+"/events",{headers:authHeaders,rawText:true});
  assert.equal(parseSse(final.body).at(-1).type,"result");
  assert.equal(modelRequests[10].model,"consent-integration-synthetic-model");
  assert.equal((await request(baseUrl+"/api/consent",{headers:authHeaders})).body.granted,false);
  process.stdout.write("Local model consent and Agents SDK → typed Canvas → local revision → deterministic analysis → read-only evidence and coverage checks passed.\n");
} finally {
  if (provider.listening) await new Promise((resolve) => provider.close(resolve));
  try {
    await demo.removeAlias(providerRouteName);
    await demo.cleanup();
  } catch (error) {
    process.stderr.write("CLEANUP FAILED: " + error.message + "\n");
    process.exitCode = 1;
  }
}
