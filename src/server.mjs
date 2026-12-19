import {v7Enabled,financialMemory} from './platform/advisor-v7.mjs';
import { publicQuestionSession } from "./platform/question-session.mjs";
import {advisorV6Mode} from './platform/advisor-v6.mjs';
import { applyExecutionPlanDefaults } from "./advisor/execution-plan.mjs";
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createPlanWorkspace, PlanWorkspaceError } from "./persistence/plan-workspace.mjs";
import { createCapabilityCatalog, CapabilityError } from "./platform/capabilities.mjs";
import { buildToolkitOverview } from "./platform/toolkit-directory.mjs";
import { BUDGET_FORM, SCENARIO_FORM } from "./platform/intake-schema.mjs";
import { parseMoneyToCents } from "./domain/money.mjs";
import { buildMonthlyCashflowOverview, isMonthlyCashflowCategory, MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS, previousCalendarMonth } from "./domain/monthly-cashflow-planning.mjs";
import { SyntheticAdvisorModel, createAdvisorRuntime } from "./advisor/runtime.mjs";
import { createConfiguredAdvisorModel } from "./advisor/local-model.mjs";
import { createConsentManagedModel } from "./advisor/consent-managed-model.mjs";
import { createChatGPTPlanService, safeAuthorizationFailureCode, safeChatGPTRunFailure, safeModelAvailabilityFailure } from "./advisor/chatgpt-plan.mjs";
import { createRunRegistry } from "./advisor/run-registry.mjs";
import { resolveProviderRequestBudgetLimits } from "./advisor/provider-request-budget.mjs";
import { isAdvisorWorkflowStage } from "./advisor/planning-advisor-contract.mjs";
import { executionPlanEnabled } from "./advisor/execution-plan.mjs";
import { harnessMinimalContextEnabled, harnessReliabilityV1Enabled } from "./platform/harness-reliability-feature.mjs";
import { skillActivationV1Enabled, skillHarnessV1Enabled } from "./platform/skill-harness-feature.mjs";
import { buildVerifiedExpenseTurnOutcome, composeVerifiedExpenseTurnResponse, propertyExplanation, renderVerifiedExpenseTurnOutcome } from "./platform/verified-turn-outcome.mjs";
import { householdProfile, relevantGaps } from "./platform/advisor-profile.mjs";
import { independentAdvice, advisorAnswer, advisorGaps, interviewMemory, interviewState } from "./platform/advisor-answer.mjs";
import { auditAdvisorOperations, auditNotice } from "./platform/advisor-operation-audit.mjs";
import { composeTypedAdvisoryResponse, composeVerifiedReadOnlyResponse, g03A1ReplyContractMode } from "./platform/g03-a1-reply-contracts.mjs";
import { readListPageQuery } from "./http/list-page-query.mjs";
import { encodeHttpResponseBody } from "./http/response-compression.mjs";
import { INTAKE_TRACE_SCHEMA_VERSION, safeTraceFailure } from "./advisor/intake-observability.mjs";
import { INTAKE_COVERAGE_SCHEMA_VERSION, createIntakeCoverageProofKey, intakeCoverageEnabled, reconcileIntakeCoverage } from "./advisor/intake-coverage-reconciliation.mjs";

const rootDirectory = path.dirname(fileURLToPath(import.meta.url));
const interactiveQuestionsEnabled = () => process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1 === "1";
const workspaceDirectory = path.resolve(rootDirectory, "..");
const publicDirectory = path.join(workspaceDirectory, "public");
const INTAKE_TRACE_SOURCE_FILES = [
  "src/advisor/execution-plan.mjs",
  "src/platform/advisor-answer.mjs",
  "src/platform/advisor-profile.mjs",
  "src/platform/advisor-v7.mjs",
  "src/platform/advisor-v6.mjs",
  "src/platform/advisor-autonomy.mjs",
  "src/platform/advisor-expression.mjs",
  "src/platform/advisor-interview.mjs",
  "src/platform/question-session.mjs",
  "src/advisor/interactive-questions.mjs",
  "src/platform/advisor-operation-audit.mjs",
  "src/persistence/advisor-audit-store.mjs",
  "src/server.mjs",
  "src/advisor/runtime.mjs",
  "src/advisor/intake-observability.mjs",
  "src/advisor/intake-coverage-reconciliation.mjs",
  "src/advisor/local-model.mjs",
  "src/advisor/execution-messages.mjs",
  "src/advisor/chatgpt-plan.mjs",
  "src/advisor/skill-catalog.mjs",
  "src/advisor/skills/household-cashflow/SKILL.md",
  "src/advisor/skills/property-planning/SKILL.md",
  "src/advisor/consent-managed-model.mjs",
  "src/advisor/planning-advisor-contract.mjs",
  "src/advisor/run-registry.mjs",
  "src/advisor/provider-request-budget.mjs",
  "src/platform/harness-reliability-feature.mjs",
  "src/platform/skill-harness-feature.mjs",
  "src/platform/tool-directory.mjs",
  "src/platform/capabilities.mjs",
  "src/platform/expense-purpose-scope-feature.mjs",
  "src/platform/intake-schema.mjs",
  "src/platform/intent-policy.mjs",
  "src/domain/money.mjs",
  "src/domain/monthly-cashflow-planning.mjs",
  "src/domain/registered-financial-fact-inventory.mjs",
  "src/persistence/local-store.mjs",
  "src/persistence/plan-workspace.mjs",
  "src/persistence/conversation-store.mjs",
  "public/app.js",
  "public/workspace-tools.js",
  "public/styles.css",
  "package.json"
];
const sourceFingerprint = await (async () => {
  const digest = createHash("sha256");
  for (const relativePath of INTAKE_TRACE_SOURCE_FILES) {
    digest.update(relativePath).update("\0").update(await readFile(path.join(workspaceDirectory, relativePath)));
  }
  return digest.digest("hex");
})();
const portlessOrigin = (() => {
  if (!process.env.PORTLESS_URL) return null;
  const value = new URL(process.env.PORTLESS_URL);
  if (!["http:", "https:"].includes(value.protocol) || !value.hostname.endsWith(".localhost") ||
      value.username || value.password || value.pathname !== "/" || value.search || value.hash) {
    throw new Error("PORTLESS_URL 必須是本機 .localhost 網址。");
  }
  return { host: value.host, origin: value.origin };
})();
applyExecutionPlanDefaults(process.env);
const dataDirectory = process.env.NORTHSTAR_DATA_DIR
  ? path.resolve(process.env.NORTHSTAR_DATA_DIR)
  : path.join(workspaceDirectory, ".northstar-data");
const chatGPTCredentialDirectory = process.env.NORTHSTAR_CHATGPT_CREDENTIAL_DIR
  ? path.resolve(process.env.NORTHSTAR_CHATGPT_CREDENTIAL_DIR)
  : dataDirectory;
// Keep one stable desktop URL by default. PORT=0 remains available to isolated tests.
const requestedPort = Number(process.env.PORT ?? "51854");
if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65535) {
  throw new Error("PORT 必須是 0 至 65535 的整數。");
}

const localTrialOptIn = process.env.NORTHSTAR_TEST_QWEN4_OPT_IN === "1";
if (localTrialOptIn) {
  const env = process.env;
  if (env.NODE_ENV !== "test" || requestedPort !== 4298 || portlessOrigin ||
      env.NORTHSTAR_TEST_ADVISOR_MODULE || env.NORTHSTAR_ADVISOR_PROVIDER !== "local-openai-compatible" ||
      env.NORTHSTAR_MODEL_ID !== "qwen4" || env.NORTHSTAR_MODEL_BASE_URL !== "http://127.0.0.1:1355" ||
      env.NORTHSTAR_MODEL_HOST_HEADER !== "qwen4.localhost:1355" ||
      path.dirname(dataDirectory) !== path.join(workspaceDirectory, ".test-data")) {
    throw new Error("Qwen4 opt-in requires the isolated local test service.");
  }
  // Exclusive creation prevents inheriting consent on an existing plan.
  await mkdir(dataDirectory);
}
const planWorkspace = await createPlanWorkspace(dataDirectory);
const store = planWorkspace.store;
const candidates = new Map();
const scenarioCandidates = new Map();
const actualCandidates = new Map();
const restoreCandidates = new Map();
const sessionHistory = await planWorkspace.getConversationModelHistory({ limit: 24 });
let recentSessionAnalysis = null;
const providerRequestBudgetLimits = resolveProviderRequestBudgetLimits(process.env);
const runRegistry = createRunRegistry({ maxRuns: 32, maxActiveRuns: 1, retentionMs: 5 * 60_000,
  providerRequestBudgetLimits });
let draftSources = {};
let planSwitchInProgress = false;
let activePlanOperations = 0;
const sessionToken = randomBytes(32).toString("base64url");
const getInterviewMemory = async () => {
  const {planning}=await store.getSnapshot();
  const state=interviewState(planning,sessionHistory);
  if(v7Enabled())state.financialMemory=financialMemory(planning,sessionHistory);
  const gaps=advisorGaps(planning,sessionHistory);
  return process.env.NORTHSTAR_ADVISOR_RESPONSE_V3==="1"
    ? {...state,openGaps:relevantGaps(planning,gaps)}
    : {...state,openGaps:gaps};
};
const chatGPTPlanService = process.env.NORTHSTAR_ADVISOR_PROVIDER === "chatgpt-plan"
  ? createChatGPTPlanService({ dataDirectory, credentialDirectory: chatGPTCredentialDirectory,
      getInterviewMemory,
      getAdvisorGaps: async () => advisorGaps((await store.getSnapshot()).planning, sessionHistory) })
  : null;
let lastChatGPTAuthorizationFailure = null;
await chatGPTPlanService?.connection.initialize();
const testAdvisorModule = process.env.NORTHSTAR_TEST_ADVISOR_MODULE;
let configuredModel;
if (testAdvisorModule) {
  const testSupportRoot = path.resolve(workspaceDirectory, "test-support") + path.sep;
  const resolvedTestModule = path.resolve(testAdvisorModule);
  const testDataRoot = path.resolve(workspaceDirectory, ".test-data") + path.sep;
  if (process.env.NODE_ENV !== "test" || chatGPTPlanService || !process.env.NORTHSTAR_DATA_DIR ||
      !resolvedTestModule.startsWith(testSupportRoot) || !dataDirectory.startsWith(testDataRoot)) {
    throw new Error("Scripted advisor injection is restricted to isolated test-only Portless runs.");
  }
  const scriptedAdapter = await import(pathToFileURL(resolvedTestModule).href);
  if (typeof scriptedAdapter.createScriptedAdvisorModel !== "function") {
    throw new Error("The test advisor module must export createScriptedAdvisorModel.");
  }
  configuredModel = await scriptedAdapter.createScriptedAdvisorModel({ dataDirectory });
} else {
  configuredModel = chatGPTPlanService?.model ?? createConfiguredAdvisorModel(process.env,getInterviewMemory) ?? new SyntheticAdvisorModel();
}
const model = createConsentManagedModel(configuredModel);
if (localTrialOptIn && model.providerMode === "local-openai-compatible" && model.modelId === "qwen4") {
  model.setConsent(true);
}
const modelTraceSettings = {
  providerMode: configuredModel.providerMode ?? "unknown",
  modelId: configuredModel.modelId ?? null,
  reasoningEffort: configuredModel.reasoningEffort ?? null
};
chatGPTPlanService?.connection.bindConsentModel(model);
const catalog = createCapabilityCatalog({
  store,
  getActiveConversationId: () => planWorkspace.getActiveConversationId(),
  listConversationIds: () => planWorkspace.listConversationIds(),
  getCandidate: (candidateId) => candidates.get(candidateId) ?? null,
  setCandidate: (candidate) => {
    candidates.set(candidate.candidateId, { ...candidate, sessionToken });
    while (candidates.size > 100) candidates.delete(candidates.keys().next().value);
  },
  getScenarioCandidate: (candidateId) => scenarioCandidates.get(candidateId) ?? null,
  getActualCandidate: (candidateId) => actualCandidates.get(candidateId) ?? null,
  setActualCandidate: (candidate) => {
    actualCandidates.set(candidate.candidateId, { ...candidate, sessionToken });
    while (actualCandidates.size > 50) actualCandidates.delete(actualCandidates.keys().next().value);
  }
});
const runtime = createAdvisorRuntime({ model, catalog,
  getProviderRequestBudget: (runId) => runRegistry.getProviderRequestBudget(runId) });
// A send carries a server-defined profile. Keep it bound to this run, not to
// a mutable global preference shared by tabs or other ongoing conversations.
const defaultRuntime = runtime;
const profiles = new Map();
function addProfile(id, label, adapter) {
  profiles.set(id, {
    option: { id, label, providerMode: adapter.providerMode },
    adapter,
    runtime: createAdvisorRuntime({ model: adapter, catalog,
      getProviderRequestBudget: runId => runRegistry.getProviderRequestBudget(runId) })
  });
}
if (chatGPTPlanService) {
  addProfile("luna-max", "GPT-6 Luna · Max", chatGPTPlanService.model);
  addProfile("astra-low", "GPT-6.3 Astra · Low", chatGPTPlanService.forModel("gpt-6.3-astra","low"));
}
if (!testAdvisorModule && (chatGPTPlanService || configuredModel.providerMode==="local-openai-compatible")) {
  if (!chatGPTPlanService && configuredModel.modelId !== "qwen4") {
    addProfile("local", configuredModel.modelId, configuredModel);
  } else {
    const local = chatGPTPlanService ? {
      NORTHSTAR_ADVISOR_PROVIDER:"local-openai-compatible", NORTHSTAR_MODEL_ID:"qwen4",
      NORTHSTAR_MODEL_BASE_URL:"http://127.0.0.1:1355", NORTHSTAR_MODEL_HOST_HEADER:"qwen4.localhost:1355"
    } : process.env;
    for (const effort of ["low","high","off"]) {
      const label = {low:"Low",high:"High",off:"Thinking Off"}[effort];
      addProfile("qwen4-"+effort, "Qwen4 · "+label, createConfiguredAdvisorModel({
        ...local, NORTHSTAR_MODEL_REASONING_EFFORT:effort, NORTHSTAR_MODEL_ADVISOR_THINKING_OFF:"0",
        NORTHSTAR_MODEL_TIMEOUT_MS:local.NORTHSTAR_MODEL_TIMEOUT_MS ?? "3600000"
      },getInterviewMemory));
    }
  }
}
const profilePaths = new Set(["/api/runs","/api/session-notes/convert","/api/forms/update",
  "/api/forms/submit","/api/forms/confirm","/api/chatgpt/model-availability"]);
const rateCounts = new Map();
const WINDOW_MS = 60_000;
const RATE_LIMIT = 90;
const MAX_BODY_BYTES = 24 * 1024;
const verifiedFailureReplyCandidates = new WeakMap();

function isPlanManagementPath(pathname) {
  return pathname === "/api/plans" || /^\/api\/plans\/[^/]+(?:\/(?:activate|reset))?$/u.test(pathname);
}

async function resetActiveConversationRuntime() {
  sessionHistory.length = 0;
  sessionHistory.push(...await planWorkspace.getConversationModelHistory({ limit: 24 }));
  recentSessionAnalysis = null;
  candidates.clear();
  scenarioCandidates.clear();
  actualCandidates.clear();
  restoreCandidates.clear();
  catalog.clearSessionState();
  draftSources = {};
  runRegistry.clear();
}

function currentHongKongMonth() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit"
  }).formatToParts(new Date()).filter((part) => part.type !== "literal").map(({ type, value }) => [type, value]));
  return parts.year + "-" + parts.month;
}

function chatGPTConnectionStatus() {
  const status = chatGPTPlanService?.connection.status() ?? null;
  return status && lastChatGPTAuthorizationFailure
    ? { ...status, lastAuthorizationFailure: lastChatGPTAuthorizationFailure }
    : status;
}

async function analyzeActivePlan() {
  const envelope = await catalog.execute("finance.project_monthly_cashflow", {}, {
    planId: store.getActivePlanId(),
    runId: "run-" + randomUUID()
  });
  return envelope.result.evidence;
}

function invalidateRecentSessionAnalysis(result) {
  const writesPlanData = (result?.toolResults ?? []).some((item) => {
    const status = item?.result?.status;
    if (item?.capabilityId === "intake.save_conversation_facts") return ["saved", "already_saved"].includes(status);
    if (item?.capabilityId === "household.save_member_from_conversation") return ["saved", "already_saved"].includes(status);
    if (["financial_facts.prepare", "financial_facts.prepare_batch", "financial_items.prepare", "financial_items.prepare_batch", "financial_items.revise", "balance_observations.prepare", "balance_observations.prepare_batch"].includes(item?.capabilityId)) {
      return /-save$/u.test(item?.result?.type ?? "");
    }
    if (item?.capabilityId === "finance.project_monthly_cashflow") return item.result?.type === "cashflow-analysis";
    return false;
  });
  if (writesPlanData) recentSessionAnalysis = null;
}

class HttpError extends Error {
  constructor(statusCode, message, details = {}) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

function applySecurityHeaders(response, isHtml = false) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
  );
  response.setHeader("Cache-Control", "no-store");
  if (isHtml) response.setHeader("Content-Type", "text/html; charset=utf-8");
}

function sendJson(response, statusCode, body) {
  applySecurityHeaders(response);
  const bodyText = JSON.stringify(body);
  const encoded = encodeHttpResponseBody(bodyText, response.acceptEncoding);
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    ...encoded.headers
  });
  response.end(encoded.body);
}

function writeRunEvent(response, event) {
  response.write("id: " + event.id + "\nevent: " + event.type + "\ndata: " + JSON.stringify(event.data) + "\n\n");
}

function streamRunEvents(request, response, runId, afterEventId) {
  const current = runRegistry.get(runId);
  if (!current) throw new HttpError(404, "本次工作階段的整理記錄已不存在。請重新輸入你的想法。");
  if (afterEventId > current.lastEventId) throw new HttpError(400, "指定的整理進度尚未出現。");

  applySecurityHeaders(response);
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });
  let lastSentEventId = afterEventId;
  let heartbeat = null;
  let ended = false;
  let subscription;
  const finish = () => {
    if (ended) return;
    ended = true;
    if (heartbeat) clearInterval(heartbeat);
    subscription?.unsubscribe();
    if (!response.writableEnded) response.end();
  };
  const send = (event) => {
    if (ended || event.id <= lastSentEventId) return;
    lastSentEventId = event.id;
    writeRunEvent(response, event);
    if (["result", "error", "cancelled"].includes(event.type)) finish();
  };

  subscription = runRegistry.subscribe(runId, afterEventId, send);
  if (!subscription) {
    finish();
    return;
  }
  response.once("close", finish);
  for (const event of subscription.events) send(event);
  if (subscription.status !== "running" && subscription.status !== "finalizing") {
    finish();
    return;
  }
  response.write(": connected\n\n");
  heartbeat = setInterval(() => {
    if (!ended && !response.writableEnded) response.write(": keep-alive\n\n");
  }, 15_000);
  heartbeat.unref?.();
  request.once("aborted", finish);
}

function clientKey(request) {
  return request.socket.remoteAddress ?? "unknown";
}

function checkRateLimit(request) {
  const key = clientKey(request);
  const now = Date.now();
  const current = rateCounts.get(key);
  if (!current || now - current.start > WINDOW_MS) {
    rateCounts.set(key, { start: now, count: 1 });
    return;
  }
  current.count += 1;
  if (current.count > RATE_LIMIT) throw new HttpError(429, "操作太頻密，請稍後再試。");
}

function requireLocalOrigin(request) {
  const host = request.headers.host ?? "";
  const acceptedHosts = new Set([
    "127.0.0.1:" + actualPort,
    "localhost:" + actualPort,
    ...(portlessOrigin ? [portlessOrigin.host] : [])
  ]);
  if (!acceptedHosts.has(host)) throw new HttpError(403, "只接受本機工作階段。");
  const origin = request.headers.origin;
  const acceptedOrigins = new Set([
    "http://" + host,
    ...(portlessOrigin && host === portlessOrigin.host ? [portlessOrigin.origin] : [])
  ]);
  if (!acceptedOrigins.has(origin)) throw new HttpError(403, "本次操作來源未通過驗證。");
}

function requireLocalHost(request) {
  const host = request.headers.host ?? "";
  const acceptedHosts = new Set([
    "127.0.0.1:" + actualPort,
    "localhost:" + actualPort,
    ...(portlessOrigin ? [portlessOrigin.host] : [])
  ]);
  if (!acceptedHosts.has(host)) throw new HttpError(403, "只接受本機工作階段。");
}

function requireSession(request) {
  if (request.headers["x-northstar-session"] !== sessionToken) {
    throw new HttpError(403, "本機工作階段已失效，請重新載入頁面。");
  }
}

function requireActivePlan(request) {
  const requestedPlanId = request.headers["x-northstar-plan"];
  if (requestedPlanId !== undefined && requestedPlanId !== store.getActivePlanId()) {
    throw new HttpError(409, "目前選用的計劃已變更；請重新載入本頁，再確認目前計劃。", {
      code: "active_plan_changed",
      activePlanId: store.getActivePlanId()
    });
  }
}

function requireActiveConversation(request) {
  const requestedConversationId = request.headers["x-northstar-conversation"];
  if (requestedConversationId !== undefined && requestedConversationId !== planWorkspace.getActiveConversationId()) {
    throw new HttpError(409, "目前選用的對話已變更；請重新載入本頁，再確認目前對話。", {
      code: "active_conversation_changed",
      activeConversationId: planWorkspace.getActiveConversationId()
    });
  }
}

function requireAdvisorConsent(selected) {
  if (selected) {
    if (selected.adapter.providerMode === 'chatgpt-plan' && !chatGPTConnectionStatus()?.connected)
      throw new HttpError(403, '請先到設定連接 ChatGPT，或選擇本機模型。');
    return;
  }
  if (model.consentRequired && !model.consentGranted) {
    throw new HttpError(403, model.providerMode === "chatgpt-plan"
      ? "ChatGPT 對話傳送目前未開啟；請檢查設定。"
      : "本機模型尚未取得本工作階段的明確同意；請先閱讀資料範圍後勾選同意。");
  }
  if (model.providerMode === "chatgpt-plan" && !chatGPTConnectionStatus()?.connected) {
    throw new HttpError(403, "請先連接 ChatGPT 並授權使用 ChatGPT 用量；本次對話尚未送出。");
  }
}

async function readJson(request, maxBytes = MAX_BODY_BYTES) {
  const contentType = request.headers["content-type"] ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "請使用 JSON 格式提交資料。");
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new HttpError(413, "本次資料超過大小限制。");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "提交內容格式不正確。");
  }
}

function mapCapabilityStatus(status) {
  if (status === "invalid") return 400;
  if (status === "needs_confirmation") return 409;
  if (status === "conflict") return 409;
  if (status === "unavailable") return 410;
  return 500;
}

async function resolveConversationTurnId(candidateTurnId, userText) {
  const startedTurn = candidateTurnId ? null : await planWorkspace.startConversationTurn(userText);
  const turnId = candidateTurnId ?? startedTurn.turnId;
  if (typeof turnId !== "string" || !/^conversation-turn-[0-9a-f-]{36}$/u.test(turnId)) {
    throw new HttpError(400, "這則對話的識別資料無效。 ");
  }
  const messages = await planWorkspace.getConversationMessages();
  const userMessage = messages.find((message) => message.turnId === turnId && message.role === "user");
  const hasAssistantReply = messages.some((message) => message.turnId === turnId && message.role === "assistant");
  if (!userMessage || userMessage.content !== userText || hasAssistantReply) {
    throw new HttpError(409, "這則對話已失效；請重新提交。 ");
  }
  const linkedQuestion = messages.find(message => message.questionSession &&
    Object.values(message.questionSession.submissions).some(submission => submission.turnId === turnId));
  if (linkedQuestion) {
    if (linkedQuestion.questionSession.status === "cancelled") throw new HttpError(409, "這組問題已取消。");
    if (messages.at(-1)?.turnId !== turnId) throw new HttpError(409, "這個問題答案已被後續對話取代。");
    const financialRevision = (await store.getSnapshot()).plan.activeRevisionId;
    if (linkedQuestion.questionSession.financialRevision !== financialRevision) {
      throw new HttpError(409, "財務資料已更新，這個問題答案已失效。", { code: "question_financial_revision_changed" });
    }
  }
  return { turnId, messageId: startedTurn?.messageId ?? userMessage.messageId };
}

function startBackgroundRun({ selected, execute, onResult = (result) => result, onFailure = null, cancellable = true, metadata = {}, errorMessage = "本次整理未能完成；沒有顯示保存成功。請檢查本機顧問連線後重試。" }) {
  const runId = "run-" + randomUUID();
  const controller = new AbortController();
  const runMetadata = {
    planId: store.getActivePlanId(),
    conversationId: planWorkspace.getActiveConversationId(),
    sourceFingerprint,
    messageId: metadata.messageId ?? metadata.conversationTurnId ?? null,
    ...modelTraceSettings,
    ...(selected ? { providerMode:selected.adapter.providerMode, modelId:selected.adapter.modelId, reasoningEffort:selected.adapter.reasoningEffort ?? null } : {}),
    ...metadata
  };
  if (!runRegistry.create({ runId, controller, cancellable, metadata: runMetadata })) {
    throw new HttpError(409, "目前已有一項整理工作進行中，請稍後再試。");
  }
  const errorText = (error) => typeof errorMessage === "function" ? errorMessage(error) : errorMessage;
  const persistTerminalFallback = async ({ terminalStatus, message }) => {
    const turnId = metadata.conversationTurnId;
    if (typeof turnId !== "string") return { clientMessage: message, terminalStatus, assistantMessageId: null, persistenceStatus: "not-applicable" };
    try {
      const before = await planWorkspace.getConversationMessages();
      const existing = before.find((item) => item.role === "assistant" && item.turnId === turnId);
      if (existing) return { clientMessage: existing.content, terminalStatus: existing.terminalStatus ?? terminalStatus,
        assistantMessageId: existing.messageId, persistenceStatus: existing.terminalStatus === terminalStatus ? "verified" : "mismatch" };
      let appended;
      try {
        appended = await planWorkspace.appendConversationAssistant(message, { turnId, contextIncluded: true, terminalStatus });
      } catch (error) {
        if (process.env.NODE_ENV === "test" && error?.code === "NORTHSTAR_TEST_ASSISTANT_APPEND_FAILURE") {
          runRegistry.publish(runId, { type: "diagnostic-trace", schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
            event: "test_terminal_fallback_append_failed", runId, terminalStatus, persistenceMutationStarted: false });
        }
        throw error;
      }
      const after = await planWorkspace.getConversationMessages();
      const persisted = after.find((item) => item.messageId === appended?.message?.messageId && item.role === "assistant" &&
        item.turnId === turnId && item.content === message && item.terminalStatus === terminalStatus);
      return persisted
        ? { clientMessage: persisted.content, terminalStatus, assistantMessageId: persisted.messageId, persistenceStatus: "verified" }
        : { clientMessage: message, terminalStatus, assistantMessageId: null, persistenceStatus: "failed" };
    } catch {
      return { clientMessage: message, terminalStatus, assistantMessageId: null, persistenceStatus: "failed" };
    }
  };
  const failureText = "【平台整理狀態】本回合未能完成，資料保存狀態未能核實。請重新載入 Canvas 核對。";
  void Promise.resolve().then(() => execute({
    runId,
    signal: controller.signal,
    onEvent: (event) => runRegistry.publish(runId, event)
  })).then(async (result) => {
    const claim = runRegistry.beginFinalization(runId, {
      origin: "runtime_result_ready",
      terminalStatus: result?.providerIncomplete === true ? "incomplete" : "completed"
    });
    if (claim?.status === "cancelled") {
      const cancellation = runRegistry.getCancellationOutcome(runId);
      let failureResult = null;
      try { failureResult = await onFailure?.({ runId, reason: "cancelled" }); } catch { /* A persistence failure is reflected in the terminal event. */ }
      const persisted = failureResult?.persistenceStatus === "verified"
        ? failureResult
        : await persistTerminalFallback({ terminalStatus: "cancelled", message: cancellation?.message ?? "本次整理已取消；結果狀態未能核實。" });
      runRegistry.finishCancelled(runId, {
        message: persisted.clientMessage,
        completedEffects: cancellation?.completedEffects ?? claim.completedEffects,
        assistantMessageId: persisted.assistantMessageId,
        persistenceStatus: persisted.persistenceStatus,
        terminalOrigin: persisted.persistenceStatus === "verified" ? "user_cancelled_persisted" : "user_cancelled_unpersisted"
      });
      return;
    }
    const response = await onResult(result) ?? result;
    const { events, ...clientResult } = response;
    runRegistry.complete(runId, clientResult, {
      terminalStatus: clientResult?.terminalStatus ?? (clientResult?.providerIncomplete === true ? "incomplete" : "completed"),
      terminalOrigin: clientResult?.terminalOrigin ?? "assistant_persisted"
    });
  }).catch(async (error) => {
    const wasCancelled = controller.signal.aborted || runRegistry.get(runId)?.cancelRequested === true;
    const diagnostic = safeTraceFailure(error);
    const terminalStatus = diagnostic.category === "incomplete" || error?.northstarTurnProgress?.providerIncomplete === true
      ? "incomplete" : "failed";
    const origin = wasCancelled ? "user_cancelled"
      : terminalStatus === "incomplete" ? "provider_incomplete" : "runtime_failure";
    const claim = runRegistry.beginFinalization(runId, { origin, terminalStatus });
    if (claim?.status === "finished") return;
    if (wasCancelled || claim?.status === "cancelled") {
      const cancellation = runRegistry.getCancellationOutcome(runId);
      let failureResult = null;
      try { failureResult = await onFailure?.({ runId, reason: "cancelled", error }); } catch { /* Use the safe terminal fallback below. */ }
      const persisted = failureResult?.persistenceStatus === "verified"
        ? failureResult
        : await persistTerminalFallback({ terminalStatus: "cancelled", message: cancellation?.message ?? "本次整理已取消；結果狀態未能核實。" });
      runRegistry.finishCancelled(runId, {
        message: persisted.clientMessage,
        completedEffects: cancellation?.completedEffects ?? claim?.completedEffects,
        assistantMessageId: persisted.assistantMessageId,
        persistenceStatus: persisted.persistenceStatus,
        terminalOrigin: persisted.persistenceStatus === "verified" ? "user_cancelled_persisted" : "user_cancelled_unpersisted"
      });
      return;
    }
    let failureResult = null;
    let failureHandlerError = null;
    try { failureResult = await onFailure?.({ runId, reason: "failed", error }); }
    catch (failureError) {
      failureHandlerError = failureError;
      if (process.env.NODE_ENV === "test" && failureError?.code === "NORTHSTAR_TEST_ASSISTANT_APPEND_FAILURE") {
        runRegistry.publish(runId, { type: "diagnostic-trace", schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
          event: "test_failure_reply_append_failed", runId, persistenceMutationStarted: false });
      }
      /* The durable fallback records an explicit unverified result when possible. */
    }
    if (failureResult?.terminalStatus === "completed" && failureResult.persistenceStatus === "verified") {
      runRegistry.complete(runId, { final: { text: failureResult.clientMessage }, assistantMessageId: failureResult.assistantMessageId,
        terminalStatus: "completed" }, { terminalStatus: "completed", terminalOrigin: "assistant_readback_after_runtime_error" });
      return;
    }
    const verifiedCandidate = failureHandlerError && typeof failureHandlerError === "object"
      ? verifiedFailureReplyCandidates.get(failureHandlerError) : null;
    const candidateMessage = typeof failureResult?.clientMessage === "string" ? failureResult.clientMessage
      : typeof verifiedCandidate === "string" ? verifiedCandidate
        : typeof error?.chatGPTRunDiagnostic === "object" ? safeChatGPTRunFailure(error) ?? failureText : errorText(error);
    const persisted = failureResult?.persistenceStatus === "verified"
      ? failureResult
      : await persistTerminalFallback({ terminalStatus, message: candidateMessage || failureText });
    const message = persisted.clientMessage;
    const details = error instanceof CapabilityError ? error.details : null;
    runRegistry.fail(runId, message, details, diagnostic, {
      terminalStatus,
      terminalOrigin: persisted.persistenceStatus === "verified" ? "assistant_persisted_failure" : "assistant_persistence_failed",
      assistantMessageId: persisted.assistantMessageId,
      persistenceStatus: persisted.persistenceStatus
    });
  });
  return { runId, providerMode: runMetadata.providerMode, cancellable };
}

async function handleApiInternal(request, response, requestUrl) {
  requireLocalHost(request);
  requireSession(request);
  const pathname = requestUrl.pathname;
  const profileId = request.method === "POST" && profilePaths.has(pathname) ? request.headers["x-northstar-model"] : undefined;
  const selected = profiles.get(profileId);
  if (profileId !== undefined && !selected) throw new HttpError(400, "所選模型不可用，請重新選擇。");
  const runtime = selected?.runtime ?? defaultRuntime;
  const isPlanManagementRequest = isPlanManagementPath(pathname);
  const isRunStatusRequest = pathname === "/api/runs/active" || /^\/api\/runs\/run-[0-9a-f-]{36}\/events$/u.test(pathname);
  if (!isPlanManagementRequest && !isRunStatusRequest) {
    requireActivePlan(request);
    requireActiveConversation(request);
  }
  const eventRoute = pathname.match(/^\/api\/runs\/(run-[0-9a-f-]{36})\/events$/u);
  if (eventRoute) {
    if (request.method !== "GET") throw new HttpError(405, "不支援此操作方式。");
    requireLocalHost(request);
    requireSession(request);
    const lastEventHeader = request.headers["last-event-id"] ?? "0";
    if (!/^\d+$/u.test(lastEventHeader)) throw new HttpError(400, "整理進度編號格式不正確。");
    return streamRunEvents(request, response, eventRoute[1], Number(lastEventHeader));
  }

  if (pathname === "/api/runs/active") {
    if (request.method !== "GET") throw new HttpError(405, "不支援此操作方式。");
    return sendJson(response, 200, { run: runRegistry.getActive() });
  }

  if (request.method === "GET" && pathname === "/api/health") {
    requireLocalHost(request);
    requireSession(request);
    const snapshot = await store.getSnapshot();
    return sendJson(response, 200, {
      status: "ok",
      appVersion: "0.2.0",
      providerMode: runtime.providerMode,
      consentRequired: model.consentRequired,
      consentGranted: model.consentGranted,
      modelConnected: Boolean(chatGPTConnectionStatus()?.connected),
      ...(runtime.providerMode === 'local-openai-compatible' ? { modelId: configuredModel.modelId, reasoningEffort: configuredModel.reasoningEffort } : {}),
      advisorAutonomyV7:v7Enabled(),
      advisorAutonomyV6: advisorV6Mode(),
      advisorAutonomyV5: process.env.NORTHSTAR_ADVISOR_AUTONOMY_V5==="1",
      advisorAutonomyV4: process.env.NORTHSTAR_ADVISOR_AUTONOMY_V4==="1",
      advisorResponseV3: process.env.NORTHSTAR_ADVISOR_RESPONSE_V3==="1",
      advisorResponseV2: process.env.NORTHSTAR_ADVISOR_RESPONSE_V2==="1",
      modelConfigured: runtime.providerMode !== "synthetic-local-fixture",
      servedFingerprint: sourceFingerprint,
      processId: process.pid,
      providerRequestBudget: {
        scope: "per-run",
        limits: { ...providerRequestBudgetLimits },
        maxRequestBytesBasis: "exact serialized Responses request JSON UTF-8 bytes",
        cumulativeBytesBasis: "sum of exact serialized Responses request JSON UTF-8 bytes",
        tokenCapStatus: "not_guaranteed",
        tokenUsageReconciliation: "provider-response-usage-required; unknown usage blocks later requests"
      },
      harnessReliabilityV1: harnessReliabilityV1Enabled(),
      harnessMinimalContext: harnessMinimalContextEnabled(),
      executionPlanV1: executionPlanEnabled(),
      interactiveQuestionsV1: interactiveQuestionsEnabled(),
      skillHarnessV1: skillHarnessV1Enabled(),
      advisorContextActivationV1: skillActivationV1Enabled(),
      database: "versioned-atomic-local-json",
      planRevision: snapshot.plan.revisionNumber,
      transcriptPersistence: true
    });
  }

  if (request.method === "GET" && pathname === "/api/toolkits") {
    requireLocalHost(request);
    requireSession(request);
    return sendJson(response, 200, buildToolkitOverview(catalog.listTools()));
  }

  if (request.method === "GET" && pathname === "/api/plans") {
    requireLocalHost(request);
    requireSession(request);
    return sendJson(response, 200, await planWorkspace.listPlans());
  }

  const planResetRoute = pathname.match(/^\/api\/plans\/([^/]+)\/reset$/u);
  if (planResetRoute && request.method === "POST") {
    requireLocalOrigin(request);
    checkRateLimit(request);
    if (request.headers["x-northstar-plan"] !== planResetRoute[1] || !request.headers["x-northstar-conversation"]) {
      throw new HttpError(409, "請重新載入計劃，再清除資料。");
    }
    requireActivePlan(request);
    requireActiveConversation(request);
    const body = await readJson(request);
    if (!body || typeof body.confirmationName !== "string" || Object.keys(body).length !== 1) {
      throw new HttpError(400, "請輸入計劃名稱確認清除資料。");
    }
    if (planSwitchInProgress || activePlanOperations > 0 || runRegistry.hasActiveRuns()) {
      throw new HttpError(409, "目前有計劃工作進行中，完成後再清除資料。");
    }
    planSwitchInProgress = true;
    try {
      requireActivePlan(request);
      requireActiveConversation(request);
      const result = await planWorkspace.resetPlan(planResetRoute[1], body.confirmationName);
      await resetActiveConversationRuntime();
      return sendJson(response, 200, result);
    } catch (error) {
      if (error instanceof PlanWorkspaceError) throw new HttpError(error.statusCode, error.message);
      throw error;
    } finally {
      planSwitchInProgress = false;
    }
  }

  const planRecordRoute = pathname.match(/^\/api\/plans\/([^/]+)$/u);
  if (planRecordRoute && (request.method === "PATCH" || request.method === "DELETE")) {
    requireLocalOrigin(request);
    checkRateLimit(request);
    const body = await readJson(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new HttpError(400, "計劃資料格式不正確。");
    }
    let targetPlanId;
    try {
      targetPlanId = decodeURIComponent(planRecordRoute[1]);
    } catch {
      throw new HttpError(400, "計劃識別資料格式不正確。");
    }
    if (request.method === "PATCH") {
      if (Object.keys(body).length !== 1 || typeof body.displayName !== "string") {
        throw new HttpError(400, "請提供新的計劃名稱。");
      }
      try {
        const plan = await planWorkspace.renamePlan(targetPlanId, body.displayName);
        return sendJson(response, 200, { status: "renamed", plan, ...(await planWorkspace.listPlans()) });
      } catch (error) {
        if (error instanceof PlanWorkspaceError) throw new HttpError(error.statusCode, error.message);
        if (error instanceof TypeError) throw new HttpError(400, error.message);
        throw error;
      }
    }
    if (Object.keys(body).length !== 1 || typeof body.confirmationName !== "string") {
      throw new HttpError(400, "永久刪除計劃需要輸入計劃名稱確認。");
    }
    if (planSwitchInProgress) throw new HttpError(409, "另一項計劃操作仍在進行中，請稍後再試。");
    if (activePlanOperations > 0 || runRegistry.hasActiveRuns()) {
      throw new HttpError(409, "目前有整理工作進行中，完成後再刪除計劃。");
    }
    planSwitchInProgress = true;
    try {
      const wasActive = targetPlanId === store.getActivePlanId();
      const deleted = await planWorkspace.deletePlan(targetPlanId, body.confirmationName);
      if (wasActive) await resetActiveConversationRuntime();
      return sendJson(response, 200, { ...deleted, ...(await planWorkspace.listPlans()) });
    } catch (error) {
      if (error instanceof PlanWorkspaceError) throw new HttpError(error.statusCode, error.message);
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    } finally {
      planSwitchInProgress = false;
    }
  }

  if (request.method === "GET" && pathname === "/api/conversations") {
    requireLocalHost(request);
    requireSession(request);
    return sendJson(response, 200, { planId: store.getActivePlanId(), ...(await planWorkspace.listConversations()) });
  }

  if (request.method === "GET" && pathname === "/api/conversation") {
    requireLocalHost(request);
    requireSession(request);
    const conversation = await planWorkspace.getConversationWithAudits({ interactiveQuestions: interactiveQuestionsEnabled() });
    const active = runRegistry.getActive();
    if (active?.metadata?.conversationId === conversation.conversationId) {
      for (const message of conversation.messages) {
        if (message.questionSession?.resume && message.questionSession.resume.turnId === active.metadata.conversationTurnId) message.questionSession.resume = null;
      }
    }
    return sendJson(response, 200, conversation);
  }

  if (request.method === "GET" && pathname === "/api/memory") {
    requireLocalHost(request);
    requireSession(request);
    return sendJson(response, 200, { planId: store.getActivePlanId(), items: await planWorkspace.getPlanMemory() });
  }

  if (request.method === "GET" && pathname === "/api/advisor/models") {
    const options = Array.from(profiles.values(), p => p.option);
    const preferred = configuredModel.modelId === "qwen4" ? "qwen4-"+(configuredModel.reasoningEffort ?? "low") :
      profiles.has("qwen4-low") ? "qwen4-low" : options[0]?.id;
    return sendJson(response, 200, { options, preferred, providerMode:configuredModel.providerMode, connection:chatGPTConnectionStatus() });
  }
  if (request.method === "GET" && pathname === "/api/consent") {
    requireLocalHost(request);
    requireSession(request);
    return sendJson(response, 200, {
      providerMode: runtime.providerMode,
      required: model.consentRequired,
      granted: model.consentGranted,
      ...(runtime.providerMode === "synthetic-local-fixture"
        ? {}
        : { connection: chatGPTConnectionStatus() })
    });
  }

  if (request.method === "GET" && pathname === "/api/chatgpt/session") {
    requireLocalHost(request);
    requireSession(request);
    return sendJson(response, 200, chatGPTConnectionStatus() ?? {
      supported: false,
      connected: false,
      usageEnabled: false,
      modelId: null,
      reasoningEffort: null,
      credentialProtection: "unavailable"
    });
  }

  if (request.method === "GET" && pathname === "/api/state") {
    requireLocalHost(request);
    requireSession(request);
    const snapshot = await store.getSnapshot();
    snapshot.customerProfile=householdProfile(snapshot.planning);
    snapshot.plan.displayName = planWorkspace.getActivePlanName();
    snapshot.currentHongKongMonth = currentHongKongMonth();
    snapshot.previousCompletedHongKongMonth = previousCalendarMonth(snapshot.currentHongKongMonth);
    snapshot.monthlyCashflowOverview = buildMonthlyCashflowOverview(
      snapshot.planning.monthlyCashflowRecords,
      snapshot.currentHongKongMonth,
      snapshot.plan.activeRevisionId
    );
    return sendJson(response, 200, snapshot);
  }
  if (request.method === "GET" && pathname === "/api/cashflow/overview") {
    const suppliedMonth = requestUrl.searchParams.get("month");
    if ([...requestUrl.searchParams.keys()].some((key) => key !== "month") ||
        (suppliedMonth !== null && !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(suppliedMonth))) {
      throw new HttpError(400, "請提供有效月份（YYYY-MM）。");
    }
    const snapshot = await store.getSnapshot();
    const month = suppliedMonth ?? currentHongKongMonth();
    return sendJson(response, 200, buildMonthlyCashflowOverview(snapshot.planning.monthlyCashflowRecords, month, snapshot.plan.activeRevisionId));
  }
  if (request.method === "GET" && pathname === "/api/planning") {
    requireLocalHost(request);
    requireSession(request);
    const snapshot = await store.getSnapshot();
    return sendJson(response, 200, {
      planId: snapshot.plan.planId,
      planRevisionId: snapshot.plan.activeRevisionId,
      planRevisionNumber: snapshot.plan.revisionNumber,
      goalDiscoveryState: snapshot.plan.goalDiscoveryState,
      goalDiscoveryStateUpdatedAt: snapshot.plan.goalDiscoveryStateUpdatedAt,
      planning: await store.getPlanningSnapshot()
    });
  }
  const goalHistoryRoute = pathname.match(/^\/api\/goals\/([A-Za-z0-9_-]{1,160})\/revisions$/u);
  if (request.method === "GET" && goalHistoryRoute) {
    requireLocalHost(request);
    requireSession(request);
    const input = { goalId: goalHistoryRoute[1] };
    const limitText = requestUrl.searchParams.get("limit");
    const beforeRevisionText = requestUrl.searchParams.get("beforeRevisionNumber");
    if (limitText !== null) input.limit = Number(limitText);
    if (beforeRevisionText !== null) input.beforeRevisionNumber = Number(beforeRevisionText);
    const envelope = await catalog.execute("planning.get_goal_history", input, {
      planId: store.getActivePlanId(), runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, envelope.result);
  }
  const goalReviewHistoryRoute = pathname.match(/^\/api\/goals\/([A-Za-z0-9_-]{1,160})\/reviews$/u);
  if (request.method === "GET" && goalReviewHistoryRoute) {
    requireLocalHost(request);
    requireSession(request);
    const input = {
      goalId: goalReviewHistoryRoute[1],
      ...readListPageQuery(requestUrl.searchParams, {
        beforeTimestampKey: "beforeStartedAt", beforeIdKey: "beforeReviewSessionId"
      })
    };
    const envelope = await catalog.execute("planning.get_goal_review_history", input, {
      planId: store.getActivePlanId(), runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, envelope.result);
  }
  if (request.method === "GET" && pathname === "/api/financial-items") {
    requireLocalHost(request);
    requireSession(request);
    const limitText = requestUrl.searchParams.get("limit");
    const envelope = await catalog.execute("financial_items.list", limitText ? { limit: Number(limitText) } : {}, {
      planId: store.getActivePlanId(), runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, envelope.result);
  }
  if (request.method === "GET" && pathname === "/api/financial-facts") {
    requireLocalHost(request);
    requireSession(request);
    const fieldId = requestUrl.searchParams.get("fieldId");
    const limitText = requestUrl.searchParams.get("limit");
    const input = {};
    if (fieldId !== null) input.fieldId = fieldId;
    if (limitText !== null) input.limit = Number(limitText);
    const envelope = await catalog.execute("financial_facts.list", input, {
      planId: store.getActivePlanId(), runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, envelope.result);
  }
  if (request.method === "GET" && pathname === "/api/balance-observations") {
    requireLocalHost(request);
    requireSession(request);
    const input = {};
    const financialItemId = requestUrl.searchParams.get("financialItemId");
    const limitText = requestUrl.searchParams.get("limit");
    if (financialItemId !== null) input.financialItemId = financialItemId;
    if (limitText !== null) input.limit = Number(limitText);
    const envelope = await catalog.execute("balance_observations.list", input, {
      planId: store.getActivePlanId(), runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, envelope.result);
  }
  if (request.method === "GET" && pathname === "/api/reviews") {
    requireLocalHost(request);
    requireSession(request);
    const input = readListPageQuery(requestUrl.searchParams, {
      beforeTimestampKey: "beforeStartedAt", beforeIdKey: "beforeReviewSessionId"
    });
    const envelope = await catalog.execute("reviews.list", input, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, envelope.result);
  }
  if (request.method === "GET" && pathname === "/api/action-items") {
    requireLocalHost(request);
    requireSession(request);
    const input = readListPageQuery(requestUrl.searchParams, {
      beforeTimestampKey: "beforeCreatedAt", beforeIdKey: "beforeActionItemId"
    });
    const envelope = await catalog.execute("action_items.list", input, {
      planId: store.getActivePlanId(), runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, envelope.result);
  }
  if (request.method === "GET" && pathname === "/api/projections") {
    requireLocalHost(request);
    requireSession(request);
    const input = readListPageQuery(requestUrl.searchParams, {
      beforeTimestampKey: "beforeGeneratedAt", beforeIdKey: "beforeProjectionRunId"
    });
    const envelope = await catalog.execute("projection.list", input, {
      planId: store.getActivePlanId(), runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, envelope.result);
  }
  if (request.method === "GET" && pathname === "/api/session-notes") {
    requireLocalHost(request);
    requireSession(request);
    const result = await catalog.execute("canvas.list_session_notes", {}, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, { notes: result.result.notes });
  }
  if (request.method === "GET" && pathname === "/api/session-draft") {
    requireLocalHost(request);
    requireSession(request);
    const result = await catalog.execute("intake.get_session_draft", {}, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID()
    });
    return sendJson(response, 200, result.result);
  }
  if (request.method === "GET" && pathname === "/api/forms/budget") {
    requireLocalHost(request);
    requireSession(request);
    draftSources = {};
    return sendJson(response, 200, BUDGET_FORM);
  }
  if (request.method === "GET" && pathname === "/api/forms/scenario") {
    requireLocalHost(request);
    requireSession(request);
    return sendJson(response, 200, SCENARIO_FORM);
  }
  if (request.method === "GET" && pathname === "/api/backup") {
    requireLocalHost(request);
    requireSession(request);
    const backup = await store.createBackup();
    const backupText = JSON.stringify(backup, null, 2) + "\n";
    applySecurityHeaders(response);
    const encoded = encodeHttpResponseBody(backupText, response.acceptEncoding);
    response.writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="northstar-v4-backup.json"',
      ...encoded.headers
    });
    response.end(encoded.body);
    return;
  }

  if (request.method !== "POST") throw new HttpError(405, "不支援此操作方式。");
  requireLocalOrigin(request);
  requireSession(request);
  checkRateLimit(request);
  const body = await readJson(request, pathname.startsWith("/api/backup/")
    ? 4 * 1024 * 1024
    : pathname === "/api/conversation/messages" ? 512 * 1024 : MAX_BODY_BYTES);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "提交內容格式不正確。");
  }

  if (pathname === "/api/plans") {
    if (Object.keys(body).length !== 1 || typeof body.displayName !== "string") {
      throw new HttpError(400, "請提供計劃名稱。");
    }
    try {
      const plan = await planWorkspace.createPlan(body.displayName);
      return sendJson(response, 201, { status: "created", plan, ...(await planWorkspace.listPlans()) });
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    }
  }

  const planningRun = () => ({ planId: store.getActivePlanId(), runId: "run-" + randomUUID() });
  const requireConfirmedRequest = (value) => {
    if (value !== true) throw new HttpError(409, "保存前需要你明確確認畫面上顯示的內容。");
  };
  const optionalIdempotencyKey = (value) => {
    if (value === undefined) return undefined;
    if (typeof value !== "string" || value.length < 1 || value.length > 200) throw new HttpError(400, "操作識別資料格式不正確。");
    return value;
  };

  if (pathname === "/api/cashflow/batch/record") {
    if (Object.keys(body).some((key) => !["recordKind", "month", "entries", "requestId"].includes(key)) ||
        !["budget", "actual"].includes(body.recordKind) || typeof body.month !== "string" ||
        !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(body.month) || !Array.isArray(body.entries) ||
        body.entries.length < 1 || body.entries.length > 25 ||
        (body.requestId !== undefined && (typeof body.requestId !== "string" || body.requestId.length < 1 || body.requestId.length > 120))) {
      throw new HttpError(400, "分類預算／實際資料格式不正確。 ");
    }
    if (body.recordKind === "actual" && body.month >= currentHongKongMonth()) {
      throw new HttpError(400, "實際盤點只記錄已結束月份的整月合計；請選擇本月之前的月份。 ");
    }
    const snapshot = await store.getSnapshot();
    const seen = new Set();
    const inputs = [];
    for (const entry of body.entries) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry) ||
          Object.keys(entry).some((key) => !["flowType", "categoryId", "customLabel", "amount"].includes(key)) ||
          !["income", "expense"].includes(entry.flowType) || !isMonthlyCashflowCategory(entry.flowType, entry.categoryId) ||
          !(entry.customLabel === undefined || entry.customLabel === null || typeof entry.customLabel === "string" && entry.customLabel.trim() === entry.customLabel && entry.customLabel.length > 0 && entry.customLabel.length <= 80) ||
          typeof entry.amount !== "string") {
        throw new HttpError(400, "請檢查收入／開支分類和金額。 ");
      }
      const key = entry.flowType + ":" + entry.categoryId + ":" + (entry.customLabel ?? "");
      if (seen.has(key)) throw new HttpError(400, "同一分類在這次盤點中只能輸入一次。 ");
      seen.add(key);
      let amountMinor;
      try { amountMinor = parseMoneyToCents(entry.amount); }
      catch (error) { throw new HttpError(400, error.message); }
      if (BigInt(amountMinor) < 0n) throw new HttpError(400, "收入和預算／實際開支金額不能是負數。 ");
      const existing = snapshot.planning.monthlyCashflowRecords.find((record) => record.status === "saved" &&
        record.recordKind === body.recordKind && record.flowType === entry.flowType && record.categoryId === entry.categoryId &&
        (record.customLabel ?? null) === (entry.customLabel ?? null) && record.month === body.month) ?? null;
      if (existing && existing.amountMinor === amountMinor && existing.currency === snapshot.plan.currency) continue;
      inputs.push({
        recordKind: body.recordKind,
        flowType: entry.flowType,
        categoryId: entry.categoryId,
        customLabel: entry.customLabel ?? null,
        month: body.month,
        amountMinor,
        currency: snapshot.plan.currency,
        certainty: "estimate",
        supersedesRecordId: existing?.recordId ?? null
      });
    }
    if (!inputs.length) return sendJson(response, 200, { status: "unchanged", recordKind: body.recordKind, month: body.month, entries: [] });
    const batchId = body.requestId ?? "monthly-cashflow-" + randomUUID();
    const payloadHash = createHash("sha256").update(JSON.stringify(inputs)).digest("hex");
    const result = await store.createMonthlyCashflowBatch({
      inputs,
      expectedRevisionId: snapshot.plan.activeRevisionId,
      sourceRef: planWorkspace.getActiveConversationId() ?? "canvas-monthly-cashflow",
      batchId,
      payloadHash
    });
    if (result.status === "conflict") throw new HttpError(409, "計劃資料已有更新；請重新載入後再記錄。 ");
    if (result.status !== "ok") throw new HttpError(400, "分類預算／實際資料未能保存。 ");
    const savedSnapshot = await store.getSnapshot();
    return sendJson(response, 200, {
      status: "saved",
      recordKind: body.recordKind,
      month: body.month,
      records: result.monthlyCashflowRecords,
      revisionNumber: result.receipts[0]?.revisionNumber ?? savedSnapshot.plan.revisionNumber,
      replayed: result.replayed,
      overview: buildMonthlyCashflowOverview(savedSnapshot.planning.monthlyCashflowRecords, body.month, savedSnapshot.plan.activeRevisionId)
    });
  }

  if (pathname === "/api/cashflow/record/remove") {
    if (Object.keys(body).some((key) => !["recordId", "expectedRevisionId", "requestId"].includes(key)) ||
        typeof body.recordId !== "string" || body.recordId.length < 1 || body.recordId.length > 160 ||
        typeof body.expectedRevisionId !== "string" || body.expectedRevisionId.length < 1 || body.expectedRevisionId.length > 160 ||
        typeof body.requestId !== "string" || body.requestId.length < 1 || body.requestId.length > 120) {
      throw new HttpError(400, "分類預算／實際移除資料格式不正確。");
    }
    const result = await store.removeMonthlyCashflowRecord({
      recordId: body.recordId,
      expectedRevisionId: body.expectedRevisionId,
      sourceRef: planWorkspace.getActiveConversationId() ?? "canvas-monthly-cashflow-remove",
      idempotencyKey: "monthly-cashflow-remove:" + body.requestId,
      payloadHash: createHash("sha256").update(JSON.stringify({ recordId: body.recordId, expectedRevisionId: body.expectedRevisionId })).digest("hex")
    });
    if (result.status === "conflict") throw new HttpError(409, "計劃資料已有更新；請重新載入後再移除。");
    if (result.status === "not_found") throw new HttpError(404, "這筆分類預算／實際已不存在或不再有效。");
    if (result.status !== "ok") throw new HttpError(400, "分類預算／實際未能移除。");
    const savedSnapshot = await store.getSnapshot();
    return sendJson(response, 200, { status: "removed", record: result.record, replayed: result.replayed,
      planRevisionId: result.planRevisionId,
      overview: buildMonthlyCashflowOverview(savedSnapshot.planning.monthlyCashflowRecords,
        result.record?.month ?? currentHongKongMonth(), savedSnapshot.plan.activeRevisionId) });
  }

  if (pathname === "/api/cashflow/pending/update") {
    if (Object.keys(body).some((key) => !["captureId", "expectedVersion", "label", "amount", "currency"].includes(key)) ||
        typeof body.captureId !== "string" || body.captureId.length < 1 || body.captureId.length > 160 ||
        !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1 ||
        typeof body.label !== "string" || body.label.trim() !== body.label || body.label.length < 1 || body.label.length > 120 ||
        typeof body.amount !== "string" ||
        !(body.currency === null || typeof body.currency === "string" && /^[A-Z]{3}$/u.test(body.currency))) {
      throw new HttpError(400, "待整理開支更改格式不正確。 ");
    }
    let amountMinor;
    try { amountMinor = parseMoneyToCents(body.amount); }
    catch (error) { throw new HttpError(400, error.message); }
    if (BigInt(amountMinor) < 0n) throw new HttpError(400, "開支金額不能是負數。 ");
    const result = await store.updatePendingMonthlyCashflowCapture({
      captureId: body.captureId, expectedVersion: body.expectedVersion, label: body.label, amountMinor, currency: body.currency
    });
    if (result.status === "not_found") throw new HttpError(404, "這項待整理開支已不存在或已整理。 ");
    if (result.status === "conflict") throw new HttpError(409, "這項資料已有更新；請重新載入後再更改。 ");
    if (result.status !== "ok") throw new HttpError(400, "待整理開支未能更新。 ");
    return sendJson(response, 200, { status: "updated", capture: result.capture });
  }

  if (pathname === "/api/cashflow/pending/remove") {
    if (Object.keys(body).some((key) => !["captureId", "expectedVersion"].includes(key)) ||
        typeof body.captureId !== "string" || body.captureId.length < 1 || body.captureId.length > 160 ||
        !Number.isInteger(body.expectedVersion) || body.expectedVersion < 1) {
      throw new HttpError(400, "待整理開支移除資料格式不正確。 ");
    }
    const result = await store.removePendingMonthlyCashflowCapture({ captureId: body.captureId, expectedVersion: body.expectedVersion });
    if (result.status === "not_found") throw new HttpError(404, "這項待整理開支已不存在或已整理。 ");
    if (result.status === "conflict") throw new HttpError(409, "這項資料已有更新；請重新載入後再移除。 ");
    if (result.status !== "ok") throw new HttpError(400, "待整理開支未能移除。 ");
    return sendJson(response, 200, { status: "removed", captureId: result.capture.captureId });
  }

  if (pathname === "/api/planning/goal-discovery/confirm") {
    if (Object.keys(body).some((key) => !["state", "confirmed", "idempotencyKey"].includes(key))) throw new HttpError(400, "目標探索狀態資料格式不正確。");
    requireConfirmedRequest(body.confirmed);
    const snapshot = await store.getSnapshot();
    const envelope = await catalog.execute("planning.update_goal_discovery_state", { state: body.state }, {
      ...planningRun(), userConfirmed: true, expectedRevisionId: snapshot.plan.activeRevisionId,
      idempotencyKey: optionalIdempotencyKey(body.idempotencyKey)
    });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/goals/prepare") {
    const envelope = await catalog.execute("goals.prepare", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/goals/confirm") {
    if (Object.keys(body).some((key) => !["draftId", "confirmed"].includes(key)) || typeof body.draftId !== "string") {
      throw new HttpError(400, "目標草稿確認資料無效。");
    }
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("goals.confirm", { draftId: body.draftId }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/goals/revisions/preview") {
    if (Object.keys(body).some((key) => !["goalId", "expectedGoalRevisionId", "revision"].includes(key))) throw new HttpError(400, "目標修訂資料格式不正確。");
    const envelope = await catalog.execute("goals.revise", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/goals/revisions/confirm") {
    if (Object.keys(body).some((key) => !["draftId", "confirmed"].includes(key)) || typeof body.draftId !== "string") throw new HttpError(400, "目標修訂確認資料無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("goals.revise", { draftId: body.draftId }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-items/prepare") {
    const envelope = await catalog.execute("financial_items.prepare", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-items/prepare-batch") {
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "items") || !Array.isArray(body.items)) {
      throw new HttpError(400, "財務項目組合格式無效。");
    }
    const envelope = await catalog.execute("financial_items.prepare_batch", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-facts/prepare") {
    const envelope = await catalog.execute("financial_facts.prepare", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-facts/prepare-batch") {
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "facts") || !Array.isArray(body.facts)) {
      throw new HttpError(400, "財務資料組合格式無效。");
    }
    const envelope = await catalog.execute("financial_facts.prepare_batch", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-facts/confirm") {
    if (Object.keys(body).some((key) => !["draftId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.draftId !== "string" || typeof body.confirmationToken !== "string") throw new HttpError(400, "財務資料確認格式無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("financial_facts.confirm", { draftId: body.draftId, confirmationToken: body.confirmationToken }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-facts/confirm-batch") {
    if (Object.keys(body).some((key) => !["draftId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.draftId !== "string" || typeof body.confirmationToken !== "string") throw new HttpError(400, "財務資料組合確認格式無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("financial_facts.confirm_batch", {
      draftId: body.draftId, confirmationToken: body.confirmationToken
    }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-facts/retire/prepare") {
    if (Object.keys(body).some((key) => key !== "factId") || typeof body.factId !== "string") throw new HttpError(400, "請選擇一筆要封存的財務資料。");
    const envelope = await catalog.execute("financial_facts.prepare_retire", { factId: body.factId }, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-facts/retire/confirm") {
    if (Object.keys(body).some((key) => !["draftId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.draftId !== "string" || typeof body.confirmationToken !== "string") throw new HttpError(400, "財務資料封存確認格式無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("financial_facts.confirm_retire", { draftId: body.draftId, confirmationToken: body.confirmationToken }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-items/confirm") {
    if (Object.keys(body).some((key) => !["draftId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.draftId !== "string" || typeof body.confirmationToken !== "string") throw new HttpError(400, "財務項目確認資料無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("financial_items.confirm", { draftId: body.draftId, confirmationToken: body.confirmationToken }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-items/confirm-batch") {
    if (Object.keys(body).some((key) => !["draftId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.draftId !== "string" || typeof body.confirmationToken !== "string") throw new HttpError(400, "財務項目組合確認格式無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("financial_items.confirm_batch", {
      draftId: body.draftId, confirmationToken: body.confirmationToken
    }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-items/revisions/preview") {
    if (Object.keys(body).some((key) => !["financialItemId", "expectedFinancialItemRevisionId", "revision"].includes(key))) throw new HttpError(400, "財務項目修訂資料格式不正確。");
    const envelope = await catalog.execute("financial_items.revise", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/financial-items/revisions/confirm") {
    if (Object.keys(body).some((key) => !["draftId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.draftId !== "string" || typeof body.confirmationToken !== "string") throw new HttpError(400, "財務項目修訂確認資料無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("financial_items.revise", { draftId: body.draftId, confirmationToken: body.confirmationToken }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/balance-observations/prepare") {
    const envelope = await catalog.execute("balance_observations.prepare", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/balance-observations/prepare-batch") {
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "observations") || !Array.isArray(body.observations)) {
      throw new HttpError(400, "餘額觀察組合格式無效。");
    }
    const envelope = await catalog.execute("balance_observations.prepare_batch", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/balance-observations/confirm") {
    if (Object.keys(body).some((key) => !["draftId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.draftId !== "string" || typeof body.confirmationToken !== "string") throw new HttpError(400, "餘額觀察確認資料無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("balance_observations.confirm", { draftId: body.draftId, confirmationToken: body.confirmationToken }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/balance-observations/confirm-batch") {
    if (Object.keys(body).some((key) => !["draftId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.draftId !== "string" || typeof body.confirmationToken !== "string") throw new HttpError(400, "餘額觀察組合確認格式無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("balance_observations.confirm_batch", {
      draftId: body.draftId, confirmationToken: body.confirmationToken
    }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/projections/prepare") {
    const envelope = await catalog.execute("projection.prepare", body, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/projections/confirm") {
    if (Object.keys(body).some((key) => !["draftId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.draftId !== "string" || typeof body.confirmationToken !== "string") throw new HttpError(400, "Projection 確認資料無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("projection.confirm", { draftId: body.draftId, confirmationToken: body.confirmationToken }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/reviews/start") {
    if (Object.keys(body).some((key) => !["kind", "focus", "idempotencyKey"].includes(key))) throw new HttpError(400, "檢視開始資料格式不正確。");
    const envelope = await catalog.execute("reviews.start", { kind: body.kind, focus: body.focus ?? null }, {
      ...planningRun(), explicitUserAction: true, idempotencyKey: optionalIdempotencyKey(body.idempotencyKey)
    });
    return sendJson(response, 201, envelope.result);
  }

  const reviewLinksRoute = pathname.match(/^\/api\/reviews\/(review-[0-9a-f-]{36})\/links$/u);
  if (reviewLinksRoute) {
    if (Object.keys(body).some((key) => !["conversationIds", "goalRevisionRefs", "projectionRunIds", "idempotencyKey"].includes(key))) throw new HttpError(400, "檢視連結資料格式不正確。");
    const envelope = await catalog.execute("reviews.link_context", {
      reviewSessionId: reviewLinksRoute[1], goalRevisionRefs: body.goalRevisionRefs ?? [], projectionRunIds: body.projectionRunIds ?? []
    }, {
      ...planningRun(), explicitUserAction: true, selectedConversationIds: body.conversationIds ?? [],
      idempotencyKey: optionalIdempotencyKey(body.idempotencyKey)
    });
    return sendJson(response, 200, envelope.result);
  }

  const reviewSummaryPreviewRoute = pathname.match(/^\/api\/reviews\/(review-[0-9a-f-]{36})\/summary\/preview$/u);
  if (reviewSummaryPreviewRoute) {
    const envelope = await catalog.execute("reviews.prepare_summary", {
      ...body, reviewSessionId: reviewSummaryPreviewRoute[1]
    }, { ...planningRun(), explicitUserAction: true });
    return sendJson(response, 200, envelope.result);
  }

  const reviewSummaryConfirmRoute = pathname.match(/^\/api\/reviews\/(review-[0-9a-f-]{36})\/summary\/confirm$/u);
  if (reviewSummaryConfirmRoute) {
    if (Object.keys(body).some((key) => !["draftId", "confirmed"].includes(key)) || typeof body.draftId !== "string") throw new HttpError(400, "檢視摘要確認資料無效。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("reviews.confirm_summary", {
      reviewSessionId: reviewSummaryConfirmRoute[1], draftId: body.draftId
    }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  const reviewCancelRoute = pathname.match(/^\/api\/reviews\/(review-[0-9a-f-]{36})\/cancel$/u);
  if (reviewCancelRoute) {
    if (Object.keys(body).some((key) => key !== "confirmed")) throw new HttpError(400, "檢視取消資料格式不正確。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("reviews.cancel", { reviewSessionId: reviewCancelRoute[1] }, { ...planningRun(), userConfirmed: true });
    return sendJson(response, 200, envelope.result);
  }

  const actionItemStatusRoute = pathname.match(/^\/api\/action-items\/([A-Za-z0-9_-]{1,160})\/status$/u);
  if (actionItemStatusRoute) {
    if (Object.keys(body).some((key) => !["status", "expectedUpdatedAt", "confirmed", "idempotencyKey"].includes(key)) ||
        typeof body.status !== "string" || typeof body.expectedUpdatedAt !== "string") throw new HttpError(400, "後續行動狀態格式不正確。");
    requireConfirmedRequest(body.confirmed);
    const envelope = await catalog.execute("action_items.update_status", {
      actionItemId: actionItemStatusRoute[1], status: body.status, expectedUpdatedAt: body.expectedUpdatedAt
    }, { ...planningRun(), userConfirmed: true, idempotencyKey: optionalIdempotencyKey(body.idempotencyKey) });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/conversations") {
    if (Object.keys(body).some((key) => key !== "title") ||
        (body.title !== undefined && typeof body.title !== "string")) {
      throw new HttpError(400, "對話名稱格式不正確。");
    }
    if (planSwitchInProgress) throw new HttpError(409, "目前正在切換工作範圍，請稍後再試。");
    if (activePlanOperations > 1 || runRegistry.hasActiveRuns()) throw new HttpError(409, "目前有整理工作進行中，完成後再開新對話。");
    planSwitchInProgress = true;
    try {
      const conversation = await planWorkspace.createConversation(body.title ?? "新對話");
      sessionHistory.length = 0;
      recentSessionAnalysis = null;
      candidates.clear();
      scenarioCandidates.clear();
      actualCandidates.clear();
      restoreCandidates.clear();
      catalog.clearSessionState();
      draftSources = {};
      runRegistry.clear();
      return sendJson(response, 201, { status: "created", ...conversation, ...(await planWorkspace.listConversations()) });
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    } finally {
      planSwitchInProgress = false;
    }
  }

  const conversationActivation = pathname.match(/^\/api\/conversations\/(conversation-[0-9a-f-]{36})\/activate$/u);
  if (conversationActivation) {
    if (Object.keys(body).length !== 0) throw new HttpError(400, "切換對話不接受額外資料。");
    if (planSwitchInProgress) throw new HttpError(409, "目前正在切換工作範圍，請稍後再試。");
    if (activePlanOperations > 1 || runRegistry.hasActiveRuns()) throw new HttpError(409, "目前有整理工作進行中，完成後再切換對話。");
    planSwitchInProgress = true;
    try {
      const changed = conversationActivation[1] !== planWorkspace.getActiveConversationId();
      if (!await planWorkspace.activateConversation(conversationActivation[1])) throw new HttpError(404, "找不到這段對話。");
      if (changed) {
        sessionHistory.length = 0;
        sessionHistory.push(...await planWorkspace.getConversationModelHistory({ limit: 24 }));
        recentSessionAnalysis = null;
        candidates.clear();
        scenarioCandidates.clear();
        actualCandidates.clear();
        restoreCandidates.clear();
        catalog.clearSessionState();
        draftSources = {};
        runRegistry.clear();
      }
      return sendJson(response, 200, { status: "active", ...(await planWorkspace.listConversations()) });
    } finally {
      planSwitchInProgress = false;
    }
  }

  const conversationRename = pathname.match(/^\/api\/conversations\/(conversation-[0-9a-f-]{36})\/rename$/u);
  if (conversationRename) {
    if (Object.keys(body).length !== 1 || typeof body.title !== "string") throw new HttpError(400, "請提供新的對話名稱。");
    try {
      const conversation = await planWorkspace.renameConversation(conversationRename[1], body.title);
      return sendJson(response, 200, { status: "renamed", ...conversation });
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    }
  }

  const conversationLifecycle = pathname.match(/^\/api\/conversations\/(conversation-[0-9a-f-]{36})\/(archive|restore|delete)$/u);
  if (conversationLifecycle) {
    const [, conversationId, action] = conversationLifecycle;
    if (action === "delete") {
      if (Object.keys(body).some((key) => key !== "confirmed")) throw new HttpError(400, "永久刪除對話不接受額外資料。");
      requireConfirmedRequest(body.confirmed);
    } else if (Object.keys(body).length !== 0) {
      throw new HttpError(400, "封存或還原對話不接受額外資料。");
    }
    if (planSwitchInProgress) throw new HttpError(409, "目前正在切換工作範圍，請稍後再試。");
    if (activePlanOperations > 1 || runRegistry.hasActiveRuns()) throw new HttpError(409, "目前有整理工作進行中，完成後再操作對話。");
    planSwitchInProgress = true;
    try {
      const activeBefore = planWorkspace.getActiveConversationId();
      const result = action === "archive"
        ? await planWorkspace.archiveConversation(conversationId)
        : action === "restore"
          ? await planWorkspace.restoreConversation(conversationId)
          : await planWorkspace.deleteConversation(conversationId);
      const activeConversationId = result.activeConversationId ?? activeBefore;
      if (activeConversationId !== activeBefore) await resetActiveConversationRuntime();
      return sendJson(response, 200, {
        status: result.status,
        activeConversationId,
        ...(await planWorkspace.listConversations())
      });
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    } finally {
      planSwitchInProgress = false;
    }
  }

  if (pathname === "/api/memory") {
    const allowedKeys = new Set(["kind", "content", "sourceConversationId"]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key)) ||
        !["preference", "context"].includes(body.kind) || typeof body.content !== "string" ||
        (body.sourceConversationId !== undefined && typeof body.sourceConversationId !== "string")) {
      throw new HttpError(400, "計劃記憶格式不正確。");
    }
    try {
      const item = await planWorkspace.addPlanMemory({
        kind: body.kind,
        content: body.content,
        sourceConversationId: body.sourceConversationId ?? null
      });
      return sendJson(response, 201, { status: "saved", item });
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    }
  }

  const memoryUpdate = pathname.match(/^\/api\/memory\/(memory-[0-9a-f-]{36})$/u);
  if (memoryUpdate) {
    if (Object.keys(body).length !== 2 || !["preference", "context"].includes(body.kind) || typeof body.content !== "string") {
      throw new HttpError(400, "計劃記憶格式不正確。");
    }
    try {
      const item = await planWorkspace.updatePlanMemory(memoryUpdate[1], { kind: body.kind, content: body.content });
      return sendJson(response, 200, { status: "updated", item });
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    }
  }

  const memoryDelete = pathname.match(/^\/api\/memory\/(memory-[0-9a-f-]{36})\/delete$/u);
  if (memoryDelete) {
    if (Object.keys(body).length !== 0) throw new HttpError(400, "刪除記憶不接受額外資料。");
    try {
      await planWorkspace.removePlanMemory(memoryDelete[1]);
      return sendJson(response, 200, { status: "deleted" });
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    }
  }

  if (pathname === "/api/questions/respond") {
    if (!interactiveQuestionsEnabled()) throw new HttpError(404, "找不到此功能。");
    requireActivePlan(request);
    requireActiveConversation(request);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some(key => !["planId","conversationId","assistantMessageId","sessionId","expectedRevision","submissionId","answers","action"].includes(key)) ||
        body.planId !== store.getActivePlanId() || body.conversationId !== planWorkspace.getActiveConversationId())
      throw new HttpError(409, "問題所屬計劃或對話已變更。");
    try {
      return sendJson(response, 200, await planWorkspace.respondToQuestions(body));
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, "問題答案格式不正確。");
      if (error.message?.startsWith("Question")) throw new HttpError(409, "問題已失效或已提交，請重新載入對話。");
      throw error;
    }
  }

  if (pathname === "/api/conversation/start") {
    if (Object.keys(body).length !== 1 || typeof body.userText !== "string") {
      throw new HttpError(400, "請提供要記錄的對話內容。");
    }
    try {
      const started = await planWorkspace.startConversationTurn(body.userText.trim());
      return sendJson(response, 201, started);
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    }
  }

  if (pathname === "/api/conversation/messages") {
    const allowedKeys = new Set(["content", "turnId"]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key)) || typeof body.content !== "string" ||
        (body.turnId !== undefined && body.turnId !== null && typeof body.turnId !== "string")) {
      throw new HttpError(400, "對話回覆格式不正確。");
    }
    try {
      const saved = await planWorkspace.appendConversationAssistant(body.content, {
        turnId: body.turnId ?? null,
        contextIncluded: false
      });
      if (saved.message?.questionSession) {
        const { questionSession, ...message } = saved.message;
        saved.message = interactiveQuestionsEnabled() ? { ...message, questionSession: publicQuestionSession(questionSession) } : message;
      }
      return sendJson(response, 200, { status: "saved", ...saved });
    } catch (error) {
      if (error instanceof TypeError) throw new HttpError(400, error.message);
      throw error;
    }
  }

  const activateRoute = pathname.match(/^\/api\/plans\/(plan-local-default|plan-[0-9a-f-]{36})\/activate$/u);
  if (activateRoute) {
    if (Object.keys(body).length !== 0) throw new HttpError(400, "切換計劃不接受額外資料。");
    const targetPlanId = activateRoute[1];
    if (!planWorkspace.hasPlan(targetPlanId)) throw new HttpError(404, "找不到這個計劃。");
    if (planSwitchInProgress) throw new HttpError(409, "另一項計劃切換仍在進行中，請稍後再試。");
    if (activePlanOperations > 0) throw new HttpError(409, "目前有計劃資料操作仍在完成，請稍後再切換。");
    if (runRegistry.hasActiveRuns()) throw new HttpError(409, "目前有整理工作進行中，完成後再切換計劃。");
    const changed = targetPlanId !== store.getActivePlanId();
    planSwitchInProgress = true;
    try {
      await planWorkspace.activatePlan(targetPlanId);
      if (changed) {
        recentSessionAnalysis = null;
        sessionHistory.length = 0;
        sessionHistory.push(...await planWorkspace.getConversationModelHistory({ limit: 24 }));
        candidates.clear();
        scenarioCandidates.clear();
        actualCandidates.clear();
        restoreCandidates.clear();
        catalog.clearSessionState();
        draftSources = {};
        runRegistry.clear();
      }
    } finally {
      planSwitchInProgress = false;
    }
    return sendJson(response, 200, { status: "active", ...(await planWorkspace.listPlans()) });
  }

  if (pathname === "/api/facts/conversation-undo") {
    if (Object.keys(body).some((key) => key !== "receiptId") || typeof body.receiptId !== "string") {
      throw new HttpError(400, "請從這次保存回條撤回資料。");
    }
    const result = await catalog.execute("intake.undo_conversation_fact_save", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    recentSessionAnalysis = null;
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/consent") {
    if (Object.keys(body).some((key) => key !== "granted") || typeof body.granted !== "boolean") {
      throw new HttpError(400, "請明確選擇同意或撤回顧問資料傳送。");
    }
    if (body.granted && model.providerMode === "chatgpt-plan" && !chatGPTConnectionStatus()?.connected) {
      throw new HttpError(409, "請先連接 ChatGPT 並授權使用 ChatGPT 用量，再選擇是否傳送對話。");
    }
    model.setConsent(body.granted);
    if (!body.granted) {
      recentSessionAnalysis = null;
      sessionHistory.length = 0;
      draftSources = {};
    }
    return sendJson(response, 200, {
      providerMode: runtime.providerMode,
      required: model.consentRequired,
      granted: model.consentGranted,
      ...(runtime.providerMode === "synthetic-local-fixture"
        ? {}
        : { connection: chatGPTConnectionStatus() })
    });
  }

  if (pathname === "/api/chatgpt/connect") {
    if (Object.keys(body).length > 0) throw new HttpError(400, "ChatGPT 連接不接受額外資料。");
    if (!chatGPTPlanService) throw new HttpError(404, "此本機服務尚未設定 ChatGPT 用量連接。");
    lastChatGPTAuthorizationFailure = null;
    const redirectUri = "http://127.0.0.1:" + actualPort + "/auth/callback";
    return sendJson(response, 200, await chatGPTPlanService.connection.createAuthorizationUrl(redirectUri));
  }

  if (pathname === "/api/chatgpt/disconnect") {
    if (Object.keys(body).length > 0) throw new HttpError(400, "解除連接不接受額外資料。");
    if (!chatGPTPlanService) throw new HttpError(404, "此本機服務尚未設定 ChatGPT 用量連接。");
    model.setConsent(false);
    recentSessionAnalysis = null;
    sessionHistory.length = 0;
    draftSources = {};
    lastChatGPTAuthorizationFailure = null;
    return sendJson(response, 200, await chatGPTPlanService.connection.disconnect());
  }

  if (pathname === "/api/chatgpt/model-availability") {
    requireLocalHost(request);
    requireSession(request);
    if (Object.keys(body).length > 0) throw new HttpError(400, "模型檢查不接受額外資料。");
    if (!chatGPTPlanService) throw new HttpError(404, "此本機服務尚未設定 ChatGPT 用量連接。");
    if (!chatGPTConnectionStatus()?.connected) throw new HttpError(409, "請先在平台設定連接 ChatGPT，再檢查模型可用性。");
    try {
      const requested = selected?.adapter.providerMode === 'chatgpt-plan' ? selected.adapter : chatGPTPlanService.model;
      await chatGPTPlanService.connection.ensureRequestedModelAvailable(requested.modelId);
      return sendJson(response, 200, {
        available: true,
        modelId: requested.modelId,
        reasoningEffort: requested.reasoningEffort,
        message: "此 ChatGPT 帳戶提供所選模型。這項檢查沒有傳送對話。"
      });
    } catch (error) {
      return sendJson(response, 200, safeModelAvailabilityFailure(error));
    }
  }

  const cancelRoute = pathname.match(/^\/api\/runs\/(run-[0-9a-f-]{36})\/cancel$/u);
  if (cancelRoute) {
    if (Object.keys(body).length) throw new HttpError(400, "取消操作不接受額外資料。");
    const run = runRegistry.get(cancelRoute[1]);
    if (!run) throw new HttpError(404, "本次工作階段的整理記錄已不存在。");
    const outcome = runRegistry.cancel(cancelRoute[1]);
    if (outcome.status === "not-cancellable") {
      throw new HttpError(409, "這項已確認的本機操作不可中途取消；請等待回條和分析結果。 ");
    }
    if (outcome.status === "finished") {
      throw new HttpError(409, "本次整理已完成，沒有執行取消。");
    }
    if (outcome.status === "finalizing") {
      throw new HttpError(409, "本次整理已進入保存及核對階段，沒有執行取消。");
    }
    return sendJson(response, 202, {
      runId: cancelRoute[1],
      status: "cancelling",
      completedEffects: outcome.completedEffects
    });
  }

  if (pathname === "/api/household/members/inclusion-preview") {
    if (Object.keys(body).some((key) => !["personId", "planningInclusion"].includes(key)) ||
        typeof body.personId !== "string" || !["included", "excluded"].includes(body.planningInclusion)) {
      throw new HttpError(400, "請選擇這名成員是否納入目前計劃。");
    }
    const result = await catalog.execute("household.prepare_member_inclusion", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/household/members/inclusion-confirm") {
    if (Object.keys(body).some((key) => !["candidateId", "confirmationToken"].includes(key)) ||
        typeof body.candidateId !== "string" || typeof body.confirmationToken !== "string") {
      throw new HttpError(400, "請在共享 Canvas 確認這項納入狀態更改。");
    }
    const committed = await catalog.execute("household.commit_member_inclusion", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      userConfirmed: true
    });
    let evidence = null;
    let analysisError = null;
    try { evidence = await analyzeActivePlan(); }
    catch { analysisError = "成員納入狀態已保存；本次財務分析未完成，請稍後重新載入。"; }
    return sendJson(response, 200, {
      ...committed.result,
      revisionNumber: committed.result.receipt.revisionNumber,
      evidence,
      analysisError
    });
  }

  if (pathname === "/api/household/members/inclusion-discard") {
    if (Object.keys(body).some((key) => key !== "candidateId") || typeof body.candidateId !== "string") {
      throw new HttpError(400, "請選擇是否保留這項納入狀態更改。");
    }
    const result = await catalog.execute("household.discard_member_inclusion", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/household/members/removal-preview") {
    if (Object.keys(body).some((key) => key !== "personId") || typeof body.personId !== "string") {
      throw new HttpError(400, "請選擇一項目前計劃內的家庭關係記錄。");
    }
    const result = await catalog.execute("household.prepare_member_removal", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/household/members/removal-confirm") {
    if (Object.keys(body).some((key) => !["candidateId", "confirmationToken"].includes(key)) ||
        typeof body.candidateId !== "string" || typeof body.confirmationToken !== "string") {
      throw new HttpError(400, "請在 Canvas 確認這項關係記錄移除。");
    }
    const committed = await catalog.execute("household.commit_member_removal", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      userConfirmed: true
    });
    let evidence = null;
    let analysisError = null;
    try {
      evidence = await analyzeActivePlan();
    } catch {
      analysisError = "關係記錄已從目前計劃移除；本次財務分析未完成，請稍後重新載入。";
    }
    return sendJson(response, 200, {
      ...committed.result,
      revisionNumber: committed.result.receipt.revisionNumber,
      replayed: committed.result.replayed,
      evidence,
      analysisError
    });
  }

  if (pathname === "/api/household/members/removal-discard") {
    if (Object.keys(body).some((key) => key !== "candidateId") || typeof body.candidateId !== "string") {
      throw new HttpError(400, "請選擇是否保留這項家庭關係記錄。");
    }
    const result = await catalog.execute("household.discard_member_removal", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/session-notes/update") {
    const result = await catalog.execute("canvas.update_session_note", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/session-notes/delete") {
    const result = await catalog.execute("canvas.delete_session_note", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/forms/pause") {
    const result = await catalog.execute("intake.pause_session_draft", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      sourceByField: draftSources,
      explicitUserAction: true
    });
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/forms/resume") {
    const result = await catalog.execute("intake.resume_session_draft", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    draftSources = result.result.sourceByField;
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/forms/discard") {
    const result = await catalog.execute("intake.discard_session_draft", body, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    draftSources = {};
    return sendJson(response, 200, result.result);
  }

  if (pathname === "/api/session-notes/convert") {
    requireAdvisorConsent(selected);
    if (Object.keys(body).some((key) => key !== "noteId") || typeof body.noteId !== "string") {
      throw new HttpError(400, "請選擇一項本次工作階段筆記。");
    }
    const runId = "run-" + randomUUID();
    const noteResult = await catalog.execute("canvas.get_session_note", { noteId: body.noteId }, {
      planId: store.getActivePlanId(),
      runId,
      explicitUserAction: true
    });
    const controller = new AbortController();
    response.once("close", () => {
      if (!response.writableEnded) controller.abort(new Error("本次筆記整理已取消。"));
    });
    const result = await runtime.convertSessionNote({
      noteText: noteResult.result.note.text,
      noteId: body.noteId,
      context: {
        planId: store.getActivePlanId(),
        signal: controller.signal
      }
    });
    if (controller.signal.aborted) return;
    for (const [fieldId, source] of Object.entries(result.prefill ?? {})) {
      draftSources[fieldId] ??= {
        sourceRef: "session-note:" + body.noteId,
        sourceLabel: "本次會談筆記（你要求整理並在 Canvas 核對）",
        sourceExcerpt: source.sourceExcerpt,
        amountCents: source.amountCents,
        certainty: "estimate"
      };
    }
    return sendJson(response, 200, result);
  }

  if (pathname === "/api/runs") {
    const action = body.action ?? "intent";
    const keysByAction = {
      intent: new Set(["action", "text", "formId", "values", "conversationTurnId", "workflowStage"]),
      "form-correction": new Set(["action", "text", "formId", "values", "conversationTurnId"]),
      "convert-note": new Set(["action", "noteId"]),
      "submit-form": new Set(["action", "formId", "values"]),
      "confirm-form": new Set(["action", "candidateId", "confirmationToken"])
    };
    const allowedKeys = keysByAction[action];
    if (!allowedKeys || Object.keys(body).some((key) => !allowedKeys.has(key))) {
      throw new HttpError(400, "這項顧問整理要求包含未核准的資料欄位或操作。");
    }
    if (action !== "submit-form") requireAdvisorConsent(selected);

    if (action === "convert-note") {
      if (typeof body.noteId !== "string") throw new HttpError(400, "請選擇一項本次工作階段筆記。");
      const started = startBackgroundRun({ selected,
        metadata: { action, noteId: body.noteId },
        execute: async ({ runId, signal, onEvent }) => {
          const noteResult = await catalog.execute("canvas.get_session_note", { noteId: body.noteId }, {
            planId: store.getActivePlanId(),
            runId,
            explicitUserAction: true,
            signal
          });
          if (signal.aborted) throw signal.reason;
          return runtime.convertSessionNote({
            noteText: noteResult.result.note.text,
            noteId: body.noteId,
            context: { runId, planId: store.getActivePlanId(), signal, onEvent }
          });
        },
        onResult: (result) => {
          for (const [fieldId, source] of Object.entries(result.prefill ?? {})) {
            draftSources[fieldId] ??= {
              sourceRef: "session-note:" + body.noteId,
              sourceLabel: "本次會談筆記（你要求整理並在 Canvas 核對）",
              sourceExcerpt: source.sourceExcerpt,
              amountCents: source.amountCents,
              certainty: "estimate"
            };
          }
          return result;
        },
        errorMessage: (error) => safeChatGPTRunFailure(error) ?? "筆記整理未能完成；原筆記和計劃資料都沒有改變。"
      });
      return sendJson(response, 202, started);
    }

    if (action === "submit-form") {
      if (body.formId !== BUDGET_FORM.formId || !body.values || typeof body.values !== "object" || Array.isArray(body.values)) {
        throw new HttpError(400, "請提交目前 Canvas 表格內的欄位。 ");
      }
      const values = structuredClone(body.values);
      const sourceByField = structuredClone(draftSources);
      const started = startBackgroundRun({ selected,
        cancellable: false,
        metadata: { action },
        execute: async ({ runId, signal, onEvent }) => {
          const envelope = await catalog.execute("intake.submit_candidate", {
            formId: body.formId,
            values
          }, { planId: store.getActivePlanId(), runId, sourceByField });
          const candidate = envelope.result.candidate;
          const result = await runtime.confirmIntakeCandidate({
            candidateId: candidate.candidateId,
            confirmationToken: candidate.confirmationToken,
            context: {
              planId: store.getActivePlanId(),
              runId,
              userConfirmed: true,
              expectedRevisionId: candidate.expectedRevisionId,
              history: sessionHistory.slice(-12),
              planMemory: await planWorkspace.getPlanMemory(),
              signal,
              onEvent
            }
          });
          recentSessionAnalysis = null;
          draftSources = {};
          return result;
        },
        errorMessage: (error) => error instanceof CapabilityError
          ? error.message
          : "表格驗證未能完成；正式計劃沒有改變。"
      });
      return sendJson(response, 202, started);
    }

    if (action === "confirm-form") {
      if (typeof body.candidateId !== "string" || typeof body.confirmationToken !== "string") {
        throw new HttpError(400, "請在 Canvas 明確確認待保存資料。 ");
      }
      const candidate = candidates.get(body.candidateId);
      if (!candidate || candidate.sessionToken !== sessionToken || candidate.expiresAt < Date.now()) {
        throw new HttpError(410, "這份待確認資料已失效，請重新核對。 ");
      }
      if (candidate.confirmationToken !== body.confirmationToken) {
        throw new HttpError(400, "確認資訊不相符，資料尚未保存。 ");
      }
      const started = startBackgroundRun({ selected,
        cancellable: false,
        metadata: { action },
        execute: async ({ runId, signal, onEvent }) => runtime.confirmIntakeCandidate({
          candidateId: candidate.candidateId,
          confirmationToken: candidate.confirmationToken,
          context: {
            planId: store.getActivePlanId(),
            runId,
            userConfirmed: true,
            expectedRevisionId: candidate.expectedRevisionId,
            history: sessionHistory.slice(-12),
            planMemory: await planWorkspace.getPlanMemory(),
            signal,
            onEvent
          }
        }),
        onResult: (result) => {
          recentSessionAnalysis = null;
          draftSources = {};
          return result;
        },
        errorMessage: (error) => error instanceof CapabilityError
          ? error.message
          : "保存操作未能完成；請重新載入本機計劃核對實際版本。"
      });
      return sendJson(response, 202, started);
    }

    if (action === "form-correction") {
      if (
        typeof body.text !== "string" || body.text.trim().length < 2 || body.text.length > 1200 ||
        body.formId !== BUDGET_FORM.formId || !body.values || typeof body.values !== "object" || Array.isArray(body.values)
      ) {
        throw new HttpError(400, "請輸入要更正的內容，並保留目前 Canvas 草稿。");
      }
      const text = body.text.trim();
      const { turnId: conversationTurnId, messageId } = await resolveConversationTurnId(body.conversationTurnId, text);
      const currentFormValues = structuredClone(body.values);
      const history = sessionHistory.slice(-12);
      const sourceByField = structuredClone(draftSources);
      const dataVersionBefore = (await store.getSnapshot()).plan.activeRevisionId;
      const started = startBackgroundRun({ selected,
        metadata: { action, conversationTurnId, messageId },
        execute: async ({ runId, signal, onEvent }) => runtime.updateFormDraft({
          text,
          formId: body.formId,
          currentFormValues,
          context: {
            runId,
            planId: store.getActivePlanId(),
            conversationId: planWorkspace.getActiveConversationId(),
            messageId,
            sourceFingerprint,
            dataVersionBefore,
            currentUserText: text,
            currentFormValues,
            sourceByField,
            history,
            planMemory: await planWorkspace.getPlanMemory(),
            signal,
            onEvent
          }
        }),
        onResult: async (result) => {
          if (result.formPatch?.sourceByField) draftSources = result.formPatch.sourceByField;
          await planWorkspace.appendConversationAssistant(result.final.text, {
            turnId: conversationTurnId,
            contextIncluded: true
          });
          sessionHistory.push({ role: "user", content: text }, { role: "assistant", content: result.final.text });
          while (sessionHistory.length > 24) sessionHistory.splice(0, 2);
          return result;
        },
        errorMessage: (error) => safeChatGPTRunFailure(error) ?? "本次資料更正未能完成；Canvas 草稿沒有提交為正式計劃。"
      });
      return sendJson(response, 202, started);
    }

    if (typeof body.text !== "string" || body.text.trim().length < 2 || body.text.length > 1200) {
      throw new HttpError(400, "請輸入 2 至 1,200 字的規劃想法。");
    }
    const text = body.text.trim();
    if (body.workflowStage !== undefined && body.workflowStage !== null && !isAdvisorWorkflowStage(body.workflowStage)) {
      throw new HttpError(400, "目前選取的規劃階段無法識別；請重新選擇後再試。");
    }
    const hasFormContext = Object.hasOwn(body, "formId") || Object.hasOwn(body, "values");
    if (hasFormContext && (body.formId !== BUDGET_FORM.formId || !body.values || typeof body.values !== "object" || Array.isArray(body.values))) {
      throw new HttpError(400, "目前表格資料格式不正確；請重新載入表格後再試。 ");
    }
    const currentFormValues = hasFormContext ? structuredClone(body.values) : null;
    const currentDraftSources = currentFormValues ? structuredClone(draftSources) : {};
    const { turnId: conversationTurnId, messageId } = await resolveConversationTurnId(body.conversationTurnId, text);
    const intakeCoverageSourceMessages = await planWorkspace.getConversationMessages();
    const history = sessionHistory.slice(-12);
    const beforeAdvisorTurn = await store.getSnapshot();
    const linkedQuestion = intakeCoverageSourceMessages.find(message => message.questionSession &&
      Object.values(message.questionSession.submissions).some(submission => submission.turnId === conversationTurnId));
    if (linkedQuestion && linkedQuestion.questionSession.financialRevision !== beforeAdvisorTurn.plan.activeRevisionId) {
      throw new HttpError(409, "財務資料已更新，這個問題答案已失效。", { code: "question_financial_revision_changed" });
    }
    const persistedAuditConversationId = planWorkspace.getActiveConversationId();
    const dataVersionBefore = beforeAdvisorTurn.plan.activeRevisionId;
    const intakeCoverageProofKey = intakeCoverageEnabled() ? createIntakeCoverageProofKey() : null;
    let coverageReconciliationPublished = false;
    const publishCoverageReconciliation = async (runId) => {
      if (!intakeCoverageEnabled() || !messageId || coverageReconciliationPublished) return;
      coverageReconciliationPublished = true;
      try {
        const runEvents = runRegistry.get(runId)?.events?.map((event) => event.data) ?? [];
        const storeSnapshot = await store.getSnapshot();
        const operationRevisionIds = [...new Set(runEvents.filter((event) => event?.event === "tool_result")
          .map((event) => event.dataVersionAfter).filter((revisionId) => typeof revisionId === "string"))];
        const operationRevisions = (await Promise.all(operationRevisionIds.map((revisionId) => store.getRevision(revisionId))))
          .filter(Boolean);
        const revisionsById = new Map((storeSnapshot.revisions ?? []).map((revision) => [revision.revisionId, revision]));
        for (const revision of operationRevisions) revisionsById.set(revision.revisionId, revision);
        const reconciliationSnapshot = { ...storeSnapshot, revisions: [...revisionsById.values()] };
        const reconciliation = reconcileIntakeCoverage({ runId, runEvents, sourceMessages: intakeCoverageSourceMessages,
          storeSnapshot: reconciliationSnapshot, proofKey: intakeCoverageProofKey });
        runRegistry.publish(runId, {
          type: "diagnostic-trace", schemaVersion: INTAKE_COVERAGE_SCHEMA_VERSION,
          event: "intake_coverage_reconciled", runId, reconciliation
        });
      } catch (error) {
        runRegistry.publish(runId, {
          type: "diagnostic-trace", schemaVersion: INTAKE_COVERAGE_SCHEMA_VERSION,
          event: "intake_coverage_unavailable", runId,
          reason: error?.name === "TypeError" ? "invalid_reconciliation_input" : "reconciliation_failed"
        });
      }
    };
    const started = startBackgroundRun({ selected,
      metadata: { action: "intent", conversationTurnId, messageId },
      execute: async ({ runId, signal, onEvent }) => runtime.startIntent(text, {
        runId,
        planId: store.getActivePlanId(),
        conversationId: planWorkspace.getActiveConversationId(),
        messageId,
        intakeCoverageSourceMessages,
        intakeCoverageProofKey,
        sourceFingerprint,
        dataVersionBefore,
        currentUserText: text,
        diagnosticTraceMode: process.env.NODE_ENV === "test" && process.env.NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE === "1"
          ? "full-synthetic" : undefined,
        workflowStage: body.workflowStage ?? null,
        currentFormValues,
        sourceByField: currentFormValues ? structuredClone(draftSources) : undefined,
        history,
        planMemory: await planWorkspace.getPlanMemory(),
        recentSessionAnalysis: recentSessionAnalysis?.planId === store.getActivePlanId()
          ? recentSessionAnalysis.analysis
          : null,
        signal,
        onNonCancellableOperation: () => runRegistry.setCancellable(runId, false),
        onEvent
      }),
      onResult: async (result) => {
        invalidateRecentSessionAnalysis(result);
        if (result.formPatch?.sourceByField) draftSources = structuredClone(result.formPatch.sourceByField);
        if (result.form) {
          const nextSources = currentFormValues ? { ...currentDraftSources } : {};
          for (const [fieldId, source] of Object.entries(result.prefill ?? {})) {
            nextSources[fieldId] = {
              sourceRef: "session-turn:" + result.runId,
              sourceLabel: "你在對話中提供",
              sourceExcerpt: source.sourceExcerpt,
              amountCents: source.amountCents,
              certainty: "estimate"
            };
          }
          draftSources = nextSources;
          result.form = { ...result.form, prefill: result.prefill };
        }
        const preparedQuestions = [...new Map((result.toolResults ?? []).flatMap((item) => {
          if (item.capabilityId !== "cashflow.prepare_expense_purpose_followup" || item.status !== "ok") return [];
          const prepared = item.result?.type === "tool-call-deduplicated" ? item.result.originalResult : item.result;
          const payload = prepared?.type === "expense-purpose-scope" ? prepared : prepared?.result?.type === "expense-purpose-scope" ? prepared.result : null;
          return payload?.status === "question_prepared" && typeof payload.scopeId === "string" &&
            typeof payload.questionText === "string" && payload.questionText.trim().length >= 8
            ? [[payload.scopeId, payload.questionText]] : [];
        }))];
        const uniquePreparedQuestionTexts = [...new Set(preparedQuestions.map(([, questionText]) => questionText))];
        const reliabilityV1 = harnessReliabilityV1Enabled();
        const expenseWriteCapabilities = [
          "cashflow.record_monthly_actual",
          "cashflow.capture_pending_expenses", "cashflow.resolve_expense_purpose_scope", "cashflow.record_monthly_budget_batch"
        ];
        const hasFinancialWriteActivity = (result.toolResults ?? []).some((item) => expenseWriteCapabilities.includes(item.capabilityId)) ||
          (result.proposedToolCalls ?? []).some((item) => expenseWriteCapabilities.includes(item.capabilityId));
        const replyContractMode = reliabilityV1 ? g03A1ReplyContractMode() : "strict";
        let turnOutcome = null;
        if (reliabilityV1) {
          const activePlanId = store.getActivePlanId();
          const activeConversationId = planWorkspace.getActiveConversationId();
          try {
            const outcomeSnapshot = await store.getSnapshot();
            turnOutcome = await buildVerifiedExpenseTurnOutcome({ toolResults: result.toolResults,
              proposedToolCalls: result.proposedToolCalls, providerIncomplete: result.providerIncomplete,
              snapshot: outcomeSnapshot,
              getRevision: (revisionId) => store.getRevision(revisionId), planId: activePlanId,
              conversationId: activeConversationId, messageId });
          } catch {
            if (hasFinancialWriteActivity) {
              turnOutcome = {
                schemaVersion: "northstar-verified-expense-turn-outcome@1.0.0",
                planId: activePlanId, conversationId: activeConversationId, messageId,
                status: "unresolved", complete: false, providerIncomplete: Boolean(result.providerIncomplete), readbackVerified: false,
                counts: { "pending-captured": 0, "classified-saved": 0, rejected: 0, conflict: 0, unresolved: 1, "not-attempted": 0 },
                items: [{ capabilityId: "cashflow.expense_turn", status: "unresolved", captureId: null, recordId: null,
                  sourceMessageId: messageId, sourceVersion: null, recordVersion: null, receiptId: null, revisionId: null,
                  readbackVerified: false, label: null, amountMinor: null, currency: null, recordKind: null, month: null,
                  reason: "store_readback_failed" }]
              };
            }
          }
          if (turnOutcome) {
            result.turnOutcome = turnOutcome;
            runRegistry.publish(result.runId, {
              type: "diagnostic-trace", schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
              event: "verified_expense_turn_outcome",
              runId: result.runId,
              status: turnOutcome.status,
              complete: turnOutcome.complete,
              readbackVerified: turnOutcome.readbackVerified,
              counts: turnOutcome.counts
            });
          }
        }
        let assistantContent = result.final.text;
        if (reliabilityV1) {
          let composed = null;
          const activePlanId = store.getActivePlanId();
          if (replyContractMode === "verified-read-only" && !hasFinancialWriteActivity &&
              result.providerIncomplete !== true && uniquePreparedQuestionTexts.length === 0 &&
              (result.toolResults ?? []).length > 0 &&
              (result.toolResults ?? []).every((item) => item.capabilityId === "cashflow.get_monthly_overview") &&
              (result.proposedToolCalls ?? []).every((item) => item.capabilityId === "cashflow.get_monthly_overview")) {
            try {
              const readOnly = await composeVerifiedReadOnlyResponse({ toolResults: result.toolResults,
                snapshot: await store.getSnapshot(), getRevision: (revisionId) => store.getRevision(revisionId), planId: activePlanId });
              if (readOnly) composed = { text: readOnly.text, modelTextSuppressed: true, source: readOnly.source,
                verified: readOnly.verified, reason: readOnly.reason ?? null };
            } catch {
              composed = { text: "【平台資料狀態】未能讀回資料核對版本；請以 Canvas 目前顯示為準。",
                modelTextSuppressed: true, source: "verified-platform-read-only-fallback", verified: false,
                reason: "store_readback_failed" };
            }
          } else if (replyContractMode === "typed-advisory") {
            try {
              const typed = await composeTypedAdvisoryResponse({ modelText: result.final.text, toolResults: result.toolResults,
                snapshot: await store.getSnapshot(), getRevision: (revisionId) => store.getRevision(revisionId), planId: activePlanId,
                outcome: turnOutcome, hasFinancialWriteActivity, providerIncomplete: result.providerIncomplete === true,
                preparedQuestions: uniquePreparedQuestionTexts });
              if (typed.accepted) composed = { text: typed.text, modelTextSuppressed: false, source: typed.source,
                verified: typed.factsVerified, advisoryTextVerified: typed.advisoryTextVerified,
                advisoryTextMayContainUnsupportedClaims: typed.advisoryTextMayContainUnsupportedClaims,
                recordIds: typed.recordIds, receiptIds: typed.receiptIds, revisionId: typed.revisionId };
            } catch {
              composed = null;
            }
          }
          if (!composed && process.env.NORTHSTAR_GROUNDED_PROPERTY === "1" && replyContractMode === "strict" &&
              !result.providerIncomplete && !uniquePreparedQuestionTexts.length &&
              (!hasFinancialWriteActivity || (turnOutcome?.complete && turnOutcome.readbackVerified))) {
            const current = await store.getSnapshot();
            const explanation = propertyExplanation(result.toolResults ?? [], current.plan.activeRevisionId, result.final.text);
            if (explanation) composed = { source: "grounded-property", modelTextSuppressed: true,
              text: [renderVerifiedExpenseTurnOutcome(turnOutcome), explanation].filter(Boolean).join("\n\n") };
          }
          let notice = "";
          if (replyContractMode === "strict" && process.env.NORTHSTAR_ADVISOR_ANSWER === "1" && harnessMinimalContextEnabled()) {
            try {
              const snapshot = await store.getSnapshot();
              const audit = auditAdvisorOperations({ text, messageId, before: beforeAdvisorTurn, snapshot, result });
              result.operationAudit = audit;
              notice = auditNotice(audit);
              if (audit.observations.some(o=>o.status==="source-conflict") && !uniquePreparedQuestionTexts.length) {
                composed = {source:"advisor-source-conflict",modelTextSuppressed:true,verified:false,text:""};
              } else if (!audit.entries.some(e=>e.status === "mismatch")) {
                composed ??= advisorAnswer({ result, snapshot, audit, questions: uniquePreparedQuestionTexts, outcome: turnOutcome, history: intakeCoverageSourceMessages, deferred:result.executionPlanCompleted ? interviewMemory(sessionHistory).deferred : [] });
                if(process.env.NORTHSTAR_ADVISOR_AUTONOMY_V5==="1" && !result.providerIncomplete &&
                    !uniquePreparedQuestionTexts.length && (result.adviceOnly || result.planInterrupted)){
                  const untouched=!result.toolResults?.length && audit.revisionBefore===audit.revisionAfter;
                  const operationText=composed?.text ?? (untouched
                    ? (result.adviceOnly==="proposal_rejected" ? "今次未能核對操作，計劃資料沒有改動。" : null)
                    : renderVerifiedExpenseTurnOutcome(turnOutcome));
                  if(untouched || operationText){
                    const independent=independentAdvice({result,operationText,history:intakeCoverageSourceMessages,
                      planning:snapshot.planning,paused:interviewMemory(sessionHistory).deferred,allowAsk:untouched});
                    if(independent)composed=composed?{...independent,...composed,text:independent.text}:independent;
                  }
                }
                if (composed?.source==="advisor-actual-conflict" && audit.observations.length===1) notice="";
                if (composed?.comparisons?.length) audit.comparisons = composed.comparisons;
                if (composed?.allocations?.length) audit.allocations = composed.allocations;
                if (composed?.verified && (result.executionPlanCompleted ?
                    result.toolResults.some(t=>t.result?.status==="unchanged") : result.toolResults?.at(-1)?.result?.status === "unchanged") &&
                    audit.observations.every(o=>o.status === "existing-value-only")) notice = "";
                if (!composed && notice && !result.providerIncomplete && !uniquePreparedQuestionTexts.length &&
                    !result.toolResults?.length && !result.proposedToolCalls?.length &&
                    audit.revisionBefore === audit.revisionAfter && audit.observations.every(o=>o.status === "unmatched")) {
                  composed = {source:"advisor-no-submission",modelTextSuppressed:true,
                    text:"如要記入計劃，可以說明這筆金額的用途和月份，或在 Canvas 的「財務資料」直接填寫。"};
                }
              }
            } catch { notice = "本輪未能完成金額對帳，請查看財務資料。"; }
          }
          composed ??= composeVerifiedExpenseTurnResponse({ modelText: result.final.text, outcome: turnOutcome,
            hasFinancialWriteActivity, preparedQuestions: uniquePreparedQuestionTexts,
            providerIncomplete: result.providerIncomplete === true });
          assistantContent = [notice,composed.text].filter(Boolean).join("\n\n");
          result.responseSafety = { modelTextSuppressed: composed.modelTextSuppressed, source: composed.source,
            ...(composed.analysisDisposition ? {analysisDisposition:composed.analysisDisposition} : {}),
            ...(composed.authoredGuide ? {authoredGuide:composed.authoredGuide} : {}),
            ...(composed.questionDecision ? { questionDecision: composed.questionDecision } : {}),
            ...(composed.reviewEvidence ? { reviewEvidence: composed.reviewEvidence } : {}),
            ...(composed.verified === undefined ? {} : { verified: composed.verified }),
            ...(composed.reason ? { reason: composed.reason } : {}),
            ...(composed.advisoryTextVerified === undefined ? {} : {
              advisoryTextVerified: composed.advisoryTextVerified,
              advisoryTextMayContainUnsupportedClaims: composed.advisoryTextMayContainUnsupportedClaims
            }),
            ...(composed.recordIds ? { recordIds: composed.recordIds, receiptIds: composed.receiptIds, revisionId: composed.revisionId } : {}) };
          if (composed.source !== "model") result.final = { ...result.final, text: assistantContent };
        } else {
          const legacyPreparedQuestions = [...new Set(preparedQuestions
            .map(([, questionText]) => questionText)
            .filter((questionText) => typeof questionText === "string" && result.final.text.includes(questionText)))];
          if (legacyPreparedQuestions.length) assistantContent = [result.final.text, ...legacyPreparedQuestions].filter(Boolean).join("\n\n");
        }
        const terminalStatus = result.providerIncomplete === true ? "incomplete" : "completed";
        const questionSession = interactiveQuestionsEnabled() && terminalStatus === "completed" &&
          result.final?.interaction?.version === 1 ? result.final.interaction.questions : undefined;
        const questionNarrative = questionSession && result.final.interaction.narrative;
        if (typeof questionNarrative === "string" && !hasFinancialWriteActivity &&
            !result.toolResults?.length && !result.proposedToolCalls?.length &&
            !uniquePreparedQuestionTexts.length && result.operationAudit?.observations?.length === 0 &&
            result.operationAudit.revisionBefore === result.operationAudit.revisionAfter) {
          assistantContent = questionNarrative;
          result.responseSafety = {modelTextSuppressed:true, source:"platform-question"};
        } else if (typeof questionNarrative === "string" && !assistantContent.includes(questionNarrative)) {
          assistantContent += "\n\n" + questionNarrative;
        }
        const questionFinancialRevision = questionSession ? (await store.getSnapshot()).plan.activeRevisionId : null;
        let appendedAssistant;
        try {
          appendedAssistant = await planWorkspace.appendConversationAssistant(assistantContent, {
            turnId: conversationTurnId,
            contextIncluded: !result.sessionNote,
            terminalStatus,
            ...(questionSession ? { questionSession, financialRevision: questionFinancialRevision } : {})
          });
        } catch (error) {
          if (reliabilityV1 && error && typeof error === "object") {
            error.northstarTurnProgress = { toolResults: result.toolResults ?? [],
            proposedToolCalls: result.proposedToolCalls ?? [], providerIncomplete: result.providerIncomplete === true,
              assistantAppendFailed: true };
          }
          throw error;
        }
        const persistedMessagesAfterAppend = await planWorkspace.getConversationMessages();
        const persistedAssistantAfterAppend = persistedMessagesAfterAppend.find((message) =>
          message.messageId === appendedAssistant?.message?.messageId && message.role === "assistant" &&
          message.turnId === conversationTurnId && message.content === assistantContent && message.terminalStatus === terminalStatus) ?? null;
        if (!persistedAssistantAfterAppend) {
          const error = new Error("Conversation Store readback did not match the terminal assistant response.");
          error.code = "NORTHSTAR_TERMINAL_READBACK_MISMATCH";
          throw error;
        }
        result.final = { ...result.final, text: persistedAssistantAfterAppend.content };
        result.assistantMessageId = persistedAssistantAfterAppend.messageId;
        if (persistedAssistantAfterAppend.questionSession) {
          result.questionSession = publicQuestionSession(persistedAssistantAfterAppend.questionSession);
        }
        result.assistantText = persistedAssistantAfterAppend.content;
        result.terminalStatus = terminalStatus;
        result.terminalOrigin = "assistant_persisted_and_read_back";
        const audit = result.operationAudit;
        if (audit && (audit.observations.length || audit.entries.length || audit.comparisons?.length || audit.allocations?.length)) {
          try {
            result.auditRecord = await planWorkspace.recordConversationAudit(beforeAdvisorTurn.plan.planId,
              persistedAuditConversationId, result.assistantMessageId, audit);
          } catch {
            // A missing audit index must never turn a committed answer into a second terminal result.
            result.auditUnavailable = true;
          }
        }
        result.responseSafety = { ...(result.responseSafety ?? {}), persistenceStatus: "verified",
          assistantMessageId: persistedAssistantAfterAppend.messageId, terminalStatus };
        const terminalAppendDelayMs = Number(process.env.NORTHSTAR_TEST_TERMINAL_APPEND_DELAY_MS);
        if (process.env.NODE_ENV === "test" && Number.isInteger(terminalAppendDelayMs) &&
            terminalAppendDelayMs > 0 && terminalAppendDelayMs <= 5_000) {
          await new Promise((resolve) => setTimeout(resolve, terminalAppendDelayMs));
        }
        if (appendedAssistant?.message?.messageId) {
          const preparedScopeIds = reliabilityV1
            ? preparedQuestions.map(([scopeId]) => scopeId)
            : [...new Set((result.toolResults ?? []).flatMap((item) => {
              if (item.capabilityId !== "cashflow.prepare_expense_purpose_followup" || item.status !== "ok") return [];
              const prepared = item.result?.type === "tool-call-deduplicated" ? item.result.originalResult : item.result;
              const exactQuestion = prepared?.type === "expense-purpose-scope" && prepared.status === "question_prepared" &&
                typeof prepared.questionText === "string" && prepared.questionText.length >= 8 &&
                result.final.text.includes(prepared.questionText);
              return exactQuestion ? [prepared.scopeId] : [];
            }))];
          if (preparedScopeIds.length) {
            const persistedAssistant = persistedAssistantAfterAppend;
            const eachPreparedQuestionDisplayedOnce = uniquePreparedQuestionTexts.every((questionText) =>
              assistantContent.split(questionText).length - 1 === 1);
            if (!persistedAssistant || reliabilityV1 && !eachPreparedQuestionDisplayedOnce) {
              runRegistry.publish(result.runId, {
                type: "diagnostic-trace", schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
                event: "scope_question_linkage_failed", runId: result.runId,
                assistantMessageId: appendedAssistant.message.messageId, scopeIds: preparedScopeIds, linkedScopeIds: [],
                storeReadback: true, attachmentStatus: "displayed_message_mismatch"
              });
            } else {
              const attachment = await store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: messageId,
                conversationId: planWorkspace.getActiveConversationId(), questionMessageId: appendedAssistant.message.messageId,
                scopeIds: preparedScopeIds });
              const questionReadback = await store.getSnapshot();
              const linkedScopeIds = questionReadback.planning.pendingMonthlyCashflowClarificationScopes
                .filter((scope) => scope.conversationId === planWorkspace.getActiveConversationId() &&
                  scope.questionMessageIds.includes(appendedAssistant.message.messageId))
                .map((scope) => scope.scopeId);
              const linkageSucceeded = attachment.status === "ok" && preparedScopeIds.every((scopeId) => linkedScopeIds.includes(scopeId));
              runRegistry.publish(result.runId, {
                type: "diagnostic-trace", schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
                event: linkageSucceeded ? "scope_question_linked" : "scope_question_linkage_failed",
                runId: result.runId, assistantMessageId: appendedAssistant.message.messageId,
                scopeIds: preparedScopeIds, linkedScopeIds, storeReadback: true,
                attachmentStatus: attachment.status
              });
            }
          }
        }
        if (!result.sessionNote) {
          const assistant = { role: "assistant", content: result.final.text };
          if (result.responseSafety?.source==="advisor-actual-conflict") Object.defineProperty(assistant,"expenseConflict",{value:true});
          if (result.executionPlanCompleted && result.responseSafety?.questionDecision?.deferred)
            Object.defineProperty(assistant,"deferredGaps",{value:result.responseSafety.questionDecision.deferred});
          sessionHistory.push({ role: "user", content: text }, assistant);
          while (sessionHistory.length > 24) sessionHistory.splice(0, 2);
        }
        await publishCoverageReconciliation(result.runId);
        return result;
      },
      onFailure: async ({ runId, reason, error }) => {
        if (process.env.NODE_ENV === "test" && error?.code === "NORTHSTAR_TEST_ASSISTANT_APPEND_FAILURE") {
          runRegistry.publish(runId, { type: "diagnostic-trace", schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
            event: "test_conversation_append_failure_injected", runId, persistenceMutationStarted: false });
        }
        await publishCoverageReconciliation(runId);
        const progress = error?.northstarTurnProgress ?? { toolResults: [], proposedToolCalls: [], providerIncomplete: false };
        const providerIncomplete = progress.providerIncomplete === true;
        const terminalStatus = reason === "cancelled" ? "cancelled" : providerIncomplete ? "incomplete" : "failed";
        const partialToolResults = Array.isArray(progress.toolResults) ? progress.toolResults : [];
        const proposedToolCalls = Array.isArray(progress.proposedToolCalls) ? progress.proposedToolCalls : [];
        const preparedOnFailure = [...new Map(partialToolResults.flatMap((item) => {
          if (item.capabilityId !== "cashflow.prepare_expense_purpose_followup" || item.status !== "ok") return [];
          const prepared = item.result?.type === "tool-call-deduplicated" ? item.result.originalResult : item.result;
          const payload = prepared?.type === "expense-purpose-scope" ? prepared
            : prepared?.result?.type === "expense-purpose-scope" ? prepared.result : null;
          return payload?.status === "question_prepared" && typeof payload.scopeId === "string" &&
            typeof payload.questionText === "string" && payload.questionText.trim().length >= 8
            ? [[payload.scopeId, payload.questionText]] : [];
        }))];
        const preparedQuestionTexts = [...new Set(preparedOnFailure.map(([, questionText]) => questionText))];
        const hasFinancialWriteActivity = [...partialToolResults, ...proposedToolCalls].some((item) => [
          "cashflow.record_monthly_actual",
          "cashflow.capture_pending_expenses", "cashflow.resolve_expense_purpose_scope", "cashflow.record_monthly_budget_batch"
        ].includes(item.capabilityId));
        let failureOutcome = null;
        if (reason !== "cancelled") try {
          const outcomeSnapshot = await store.getSnapshot();
          failureOutcome = await buildVerifiedExpenseTurnOutcome({ toolResults: partialToolResults,
            proposedToolCalls, providerIncomplete, snapshot: outcomeSnapshot,
            getRevision: (revisionId) => store.getRevision(revisionId), planId: store.getActivePlanId(),
            conversationId: planWorkspace.getActiveConversationId(), messageId });
        } catch {
          if (hasFinancialWriteActivity) {
            failureOutcome = { schemaVersion: "northstar-verified-expense-turn-outcome@1.0.0",
              planId: store.getActivePlanId(), conversationId: planWorkspace.getActiveConversationId(), messageId,
              status: "unresolved", complete: false, providerIncomplete, readbackVerified: false,
              counts: { "pending-captured": 0, "classified-saved": 0, rejected: 0, conflict: 0, unresolved: 1, "not-attempted": 0 },
              items: [{ capabilityId: "cashflow.expense_turn", status: "unresolved", sourceMessageId: messageId,
                captureId: null, recordId: null, sourceVersion: null, recordVersion: null, receiptId: null,
                revisionId: null, readbackVerified: false, label: null, amountMinor: null, currency: null,
                recordKind: null, month: null, reason: "store_readback_failed" }] };
          }
        }
        const cancellation = reason === "cancelled" ? runRegistry.getCancellationOutcome(runId) : null;
        const existingStatusFallback = "【平台整理狀態】本回合未能完成，資料保存狀態未能核實。請重新載入 Canvas 核對。";
        const failureReply = reason === "cancelled" ? null : harnessReliabilityV1Enabled()
          ? composeVerifiedExpenseTurnResponse({ modelText: "", outcome: failureOutcome,
            hasFinancialWriteActivity, preparedQuestions: preparedQuestionTexts, providerIncomplete })
          : null;
        const providerBudgetBlocked = error?.chatGPTRunDiagnostic?.code === "provider_budget_exceeded";
        const providerBoundaryMessage = providerBudgetBlocked
          ? "【Provider 傳送上限】本回合已到達安全傳送上限，沒有再送出 Provider 請求。"
          : null;
        const assistantContent = reason === "cancelled" ? cancellation?.message ?? "本次整理已取消；結果狀態未能核實。"
          : providerBoundaryMessage
            ? [providerBoundaryMessage, failureReply?.text].filter(Boolean).join("\n\n")
            : failureReply?.text || (safeChatGPTRunFailure(error) ?? existingStatusFallback);
        const messagesBeforeAppend = await planWorkspace.getConversationMessages();
        const existingAssistant = messagesBeforeAppend.find((item) => item.role === "assistant" && item.turnId === conversationTurnId);
        if (existingAssistant) return { clientMessage: existingAssistant.content,
          terminalStatus: existingAssistant.terminalStatus ?? terminalStatus,
          assistantMessageId: existingAssistant.messageId,
          persistenceStatus: existingAssistant.terminalStatus === terminalStatus ? "verified" : "mismatch" };
        let appended;
        try {
          appended = await planWorkspace.appendConversationAssistant(assistantContent, {
            turnId: conversationTurnId, contextIncluded: true, terminalStatus
          });
        } catch (appendError) {
          if (appendError && typeof appendError === "object") {
            verifiedFailureReplyCandidates.set(appendError, assistantContent);
          }
          throw appendError;
        }
        const persistedMessages = await planWorkspace.getConversationMessages();
        const persistedAssistant = persistedMessages.find((item) => item.messageId === appended?.message?.messageId &&
          item.role === "assistant" && item.turnId === conversationTurnId && item.content === assistantContent &&
          item.terminalStatus === terminalStatus);
        if (persistedAssistant && preparedOnFailure.length) {
          const questionsShownOnce = preparedQuestionTexts.every((questionText) => assistantContent.split(questionText).length - 1 === 1);
          if (questionsShownOnce) {
            try {
              const attachment = await store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: messageId,
                conversationId: planWorkspace.getActiveConversationId(), questionMessageId: persistedAssistant.messageId,
                scopeIds: preparedOnFailure.map(([scopeId]) => scopeId) });
              const readback = await store.getSnapshot();
              const linkedScopeIds = readback.planning.pendingMonthlyCashflowClarificationScopes
                .filter((scope) => scope.conversationId === planWorkspace.getActiveConversationId() &&
                  scope.questionMessageIds.includes(persistedAssistant.messageId)).map((scope) => scope.scopeId);
              runRegistry.publish(runId, { type: "diagnostic-trace", schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
                event: attachment.status === "ok" && preparedOnFailure.every(([scopeId]) => linkedScopeIds.includes(scopeId))
                  ? "scope_question_linked" : "scope_question_linkage_failed",
                runId, assistantMessageId: persistedAssistant.messageId,
                scopeIds: preparedOnFailure.map(([scopeId]) => scopeId), linkedScopeIds, storeReadback: true,
                attachmentStatus: attachment.status, failurePath: true });
            } catch {
              runRegistry.publish(runId, { type: "diagnostic-trace", schemaVersion: INTAKE_TRACE_SCHEMA_VERSION,
                event: "scope_question_linkage_failed", runId, assistantMessageId: persistedAssistant.messageId,
                scopeIds: preparedOnFailure.map(([scopeId]) => scopeId), linkedScopeIds: [], storeReadback: false,
                attachmentStatus: "readback_failed", failurePath: true });
            }
          }
        }
        return { clientMessage: persistedAssistant?.content ?? assistantContent,
          terminalStatus, assistantMessageId: persistedAssistant?.messageId ?? null,
          persistenceStatus: persistedAssistant ? "verified" : "failed" };
      },
      errorMessage: (error) => harnessReliabilityV1Enabled()
        ? "【平台整理狀態】本回合未能完成，資料保存狀態尚未核實。請查看 Canvas。"
        : safeChatGPTRunFailure(error) ?? "本次顧問整理未能完成；請查看 Canvas 的資料狀態後再試。"
    });
    return sendJson(response, 202, started);
  }

  if (pathname === "/api/forms/update") {
    requireAdvisorConsent(selected);
    if (
      typeof body.text !== "string" || body.text.trim().length < 2 || body.text.length > 1200 ||
      body.formId !== BUDGET_FORM.formId || !body.values || typeof body.values !== "object" || Array.isArray(body.values)
    ) {
      throw new HttpError(400, "請輸入要更正的內容，並保留目前 Canvas 草稿。");
    }
    const text = body.text.trim();
    const controller = new AbortController();
    response.once("close", () => {
      if (!response.writableEnded) controller.abort(new Error("本次規劃已取消。"));
    });
    const result = await runtime.updateFormDraft({
      text,
      formId: body.formId,
      currentFormValues: body.values,
      context: {
        planId: store.getActivePlanId(),
        currentUserText: text,
        currentFormValues: body.values,
        sourceByField: draftSources,
        history: sessionHistory.slice(-12),
        planMemory: await planWorkspace.getPlanMemory(),
        signal: controller.signal
      }
    });
    if (controller.signal.aborted) return;
    const formPatch = result.formPatch;
    if (formPatch?.sourceByField) draftSources = formPatch.sourceByField;
    sessionHistory.push({ role: "user", content: text }, { role: "assistant", content: result.final.text });
    while (sessionHistory.length > 24) sessionHistory.splice(0, 2);
    return sendJson(response, 200, {
      ...result,
      formPatch: formPatch ? {
        form: formPatch.form,
        values: formPatch.values,
        prefill: formPatch.prefill
      } : null
    });
  }

  if (pathname === "/api/scope/confirm") {
    const snapshot = await store.getSnapshot();
    const labels = {
      partial: "只整理目前明確列出的部分範圍",
      confirmed: "已確認目前已包括所有希望納入的計劃成員"
    };
    if (!Object.hasOwn(labels, body.scopeStatus)) throw new HttpError(400, "請選擇部分範圍或確認目前計劃範圍。");
    const runId = "run-" + randomUUID();
    const envelope = await catalog.execute("plan.confirm_scope", {
      scopeStatus: body.scopeStatus,
      confirmationLabel: labels[body.scopeStatus]
    }, {
      planId: store.getActivePlanId(),
      runId,
      userConfirmed: body.confirmed === true,
      expectedRevisionId: snapshot.plan.activeRevisionId,
      idempotencyKey: "scope:" + runId
    });
    let evidence = null;
    let analysisError = null;
    try { evidence = await analyzeActivePlan(); }
    catch { analysisError = "範圍已保存；最新分析暫時未完成。"; }
    return sendJson(response, 200, { ...envelope.result, evidence, analysisError });
  }

  if (pathname === "/api/household/completeness/confirm") {
    const snapshot = await store.getSnapshot();
    if (!["partial", "confirmed"].includes(body.householdCompleteness)) {
      throw new HttpError(400, "請選擇目前家庭成員清單是否仍有缺漏。");
    }
    const runId = "run-" + randomUUID();
    const envelope = await catalog.execute("household.confirm_completeness", {
      householdCompleteness: body.householdCompleteness
    }, {
      planId: store.getActivePlanId(),
      runId,
      explicitUserAction: true,
      userConfirmed: body.confirmed === true,
      expectedRevisionId: snapshot.plan.activeRevisionId,
      idempotencyKey: "household-completeness:" + runId
    });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/scenarios/preview") {
    const snapshot = await store.getSnapshot();
    const runId = "run-" + randomUUID();
    const envelope = await catalog.execute("finance.project_scenario", {
      changes: body.changes
    }, {
      planId: store.getActivePlanId(),
      runId,
      expectedRevisionId: snapshot.plan.activeRevisionId,
      explicitUserAction: true
    });
    const evidence = envelope.result.evidence;
    const scenarioId = "scenario-" + randomUUID();
    const candidateId = "scenario-candidate-" + randomUUID();
    const confirmationToken = randomUUID();
    const scenario = {
      scenarioId,
      label: typeof body.label === "string" ? body.label.trim().slice(0, 80) || "方案 B" : "方案 B",
      baseRevisionId: snapshot.plan.activeRevisionId,
      changes: evidence.changes,
      evidence,
      createdAt: new Date().toISOString(),
      status: "pending-confirmation"
    };
    const payloadHash = JSON.stringify({ baseRevisionId: scenario.baseRevisionId, changes: scenario.changes });
    scenarioCandidates.set(candidateId, {
      candidateId,
      confirmationToken,
      expectedRevisionId: snapshot.plan.activeRevisionId,
      expiresAt: Date.now() + 15 * 60 * 1000,
      scenario,
      payloadHash
    });
    while (scenarioCandidates.size > 50) scenarioCandidates.delete(scenarioCandidates.keys().next().value);
    return sendJson(response, 200, {
      status: "preview",
      candidateId,
      confirmationToken,
      expiresAt: Date.now() + 15 * 60 * 1000,
      evidence,
      scenario
    });
  }

  if (pathname === "/api/scenarios/save") {
    if (typeof body.candidateId !== "string" || typeof body.confirmationToken !== "string") {
      throw new HttpError(400, "方案確認資訊無效。");
    }
    const candidate = scenarioCandidates.get(body.candidateId);
    if (!candidate || candidate.expiresAt < Date.now() || candidate.confirmationToken !== body.confirmationToken) {
      throw new HttpError(410, "方案預覽已失效，請重新比較。");
    }
    const runId = "run-" + randomUUID();
    const envelope = await catalog.execute("plan.save_scenario", {
      candidateId: body.candidateId,
      confirmationToken: body.confirmationToken
    }, {
      planId: store.getActivePlanId(),
      runId,
      userConfirmed: body.confirmed === true,
      expectedRevisionId: candidate.expectedRevisionId
    });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/scenarios/adopt") {
    if (typeof body.scenarioId !== "string") throw new HttpError(400, "方案識別資料無效。");
    const snapshot = await store.getSnapshot();
    const runId = "run-" + randomUUID();
    const envelope = await catalog.execute("comparison.adopt", {
      scenarioId: body.scenarioId
    }, {
      planId: store.getActivePlanId(),
      runId,
      userConfirmed: body.confirmed === true,
      expectedRevisionId: snapshot.plan.activeRevisionId,
      idempotencyKey: typeof body.idempotencyKey === "string"
        ? body.idempotencyKey
        : "adopt:" + body.scenarioId
    });
    const result = envelope.result;
    let evidence = null;
    let analysisError = null;
    try { evidence = await analyzeActivePlan(); }
    catch { analysisError = "方案已保存為新版本；最新分析暫時未完成。"; }
    return sendJson(response, 200, {
      receipt: result.receipt,
      replayed: result.replayed,
      revisionNumber: result.receipt.revisionNumber,
      evidence,
      analysisError
    });
  }

  if (pathname === "/api/actuals/record") {
    if (Object.keys(body).some((key) => !["accountLabel", "amount", "asOfDate", "scopeId", "supersedesObservationId", "unchanged", "requestId"].includes(key)) ||
        typeof body.amount !== "string" || typeof body.asOfDate !== "string" || typeof body.scopeId !== "string" ||
        (body.accountLabel !== undefined && body.accountLabel !== null && typeof body.accountLabel !== "string") ||
        (body.supersedesObservationId !== undefined && typeof body.supersedesObservationId !== "string") ||
        (body.unchanged !== undefined && typeof body.unchanged !== "boolean")) {
      throw new HttpError(400, "現金餘額資料格式不正確。 ");
    }
    const runId = "run-" + randomUUID();
    const snapshot = await store.getSnapshot();
    const superseded = body.supersedesObservationId
      ? snapshot.actualObservations.find((item) => item.observationId === body.supersedesObservationId) ?? null
      : null;
    const envelope = await catalog.execute("actuals.record_observation", {
      accountLabel: body.accountLabel === "" ? null : body.accountLabel ?? null,
      amount: body.amount,
      asOfDate: body.asOfDate,
      scopeId: body.scopeId,
      supersedesObservationId: body.supersedesObservationId ?? null,
      unchanged: body.unchanged === true
    }, {
      planId: store.getActivePlanId(), runId, sessionToken, explicitUserAction: true,
      idempotencyKey: typeof body.requestId === "string" && body.requestId.length <= 120 ? "actual-form:" + body.requestId : runId
    });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/actuals/preview") {
    const accountLabel = body.accountLabel === "" ? null : body.accountLabel ?? null;
    if (body.unchanged !== true) {
      const runId = "run-" + randomUUID();
      const capabilityId = body.supersedesObservationId ? "actuals.correct_observation" : "actuals.prepare_observation";
      const capabilityInput = body.supersedesObservationId
        ? { observationId: body.supersedesObservationId, scopeId: body.scopeId, accountLabel, asOfDate: body.asOfDate, amount: body.amount, certainty: body.certainty }
        : { scopeId: body.scopeId, accountLabel, asOfDate: body.asOfDate, amount: body.amount, certainty: body.certainty };
      const envelope = await catalog.execute(capabilityId, capabilityInput, {
        planId: store.getActivePlanId(),
        runId,
        sessionToken,
        explicitUserAction: true
      });
      return sendJson(response, 200, envelope.result);
    }
    const validAccountLabel = accountLabel === null || (
      typeof accountLabel === "string" && accountLabel.length <= 80 && accountLabel.trim() === accountLabel && !/[\u0000-\u001f\u007f]/u.test(accountLabel)
    );
    if (
      Object.keys(body).some((key) => !["accountLabel", "amount", "asOfDate", "certainty", "scopeId", "supersedesObservationId", "unchanged"].includes(key)) ||
      typeof body.amount !== "string" ||
      typeof body.asOfDate !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/u.test(body.asOfDate) ||
      Number.isNaN(Date.parse(body.asOfDate + "T00:00:00Z")) ||
      new Date(body.asOfDate + "T00:00:00Z").toISOString().slice(0, 10) !== body.asOfDate ||
      !["confirmed", "estimate", "unknown"].includes(body.certainty) ||
      !["single_cash_account", "cash_on_hand"].includes(body.scopeId) ||
      !validAccountLabel ||
      (body.scopeId === "single_cash_account" && accountLabel === null && !body.supersedesObservationId) ||
      (body.scopeId === "cash_on_hand" && accountLabel !== null) ||
      (body.unchanged !== undefined && typeof body.unchanged !== "boolean") ||
      (body.unchanged === true && typeof body.supersedesObservationId !== "string")
    ) {
      throw new HttpError(400, "請輸入有效觀察日期、金額和資料狀態；現金帳戶需要本機短名稱，請勿填寫帳號或卡號。");
    }
    let amountCents;
    try { amountCents = parseMoneyToCents(body.amount); }
    catch (error) { throw new HttpError(400, error.message); }
    if (
      body.supersedesObservationId !== undefined &&
      body.supersedesObservationId !== null &&
      typeof body.supersedesObservationId !== "string"
    ) {
      throw new HttpError(400, "更正來源識別資料無效。");
    }
    let supersedesObservation = null;
    if (body.supersedesObservationId) {
      const snapshot = await store.getSnapshot();
      supersedesObservation = snapshot.actualObservations.find((item) => item.observationId === body.supersedesObservationId) ?? null;
      if (!supersedesObservation || supersedesObservation.scopeId !== body.scopeId || supersedesObservation.accountLabel !== accountLabel) {
        throw new HttpError(400, "更正必須保留原本的觀察範圍和戶口標籤。");
      }
      if (snapshot.actualObservations.some((item) => item.supersedesObservationId === body.supersedesObservationId)) {
        throw new HttpError(409, "這筆觀察已有更新的更正記錄；請從最新一筆開始更正。");
      }
      if (body.unchanged === true && (
        amountCents !== supersedesObservation.amountCents ||
        body.certainty !== supersedesObservation.certainty ||
        body.asOfDate <= supersedesObservation.asOfDate
      )) {
        throw new HttpError(400, "未變觀察須沿用所選前一筆餘額與資料狀態，並選擇較後日期。");
      }
      supersedesObservation = {
        observationId: supersedesObservation.observationId,
        scopeId: supersedesObservation.scopeId,
        accountLabel: supersedesObservation.accountLabel,
        asOfDate: supersedesObservation.asOfDate,
        amountCents: supersedesObservation.amountCents,
        certainty: supersedesObservation.certainty,
        sourceLabel: supersedesObservation.sourceLabel,
        recordedAt: supersedesObservation.recordedAt
      };
    }
    const candidateId = "actual-candidate-" + randomUUID();
    const confirmationToken = randomUUID();
    const amount = (BigInt(amountCents) / 100n).toString() + "." + (BigInt(amountCents) % 100n).toString().padStart(2, "0");
    const observation = {
      amount,
      amountCents,
      observationKind: body.unchanged === true ? "unchanged" : body.supersedesObservationId ? "correction" : "reported",
      unchanged: body.unchanged === true,
      scopeId: body.scopeId,
      accountLabel,
      asOfDate: body.asOfDate,
      certainty: body.certainty,
      supersedesObservationId: body.supersedesObservationId ?? null
    };
    actualCandidates.set(candidateId, {
      candidateId,
      confirmationToken,
      expiresAt: Date.now() + 15 * 60 * 1000,
      observation,
      supersedesObservation,
      sessionToken
    });
    while (actualCandidates.size > 50) actualCandidates.delete(actualCandidates.keys().next().value);
    return sendJson(response, 200, {
      candidateId,
      confirmationToken,
      observation,
      supersedesObservation,
      status: "validated_pending_confirmation"
    });
  }

  if (pathname === "/api/actuals/confirm") {
    if (Object.keys(body).some((key) => !["candidateId", "confirmationToken", "confirmed"].includes(key)) ||
        typeof body.candidateId !== "string" || typeof body.confirmationToken !== "string" || body.confirmed !== true) {
      throw new HttpError(400, "觀察確認資訊無效。");
    }
    const candidate = actualCandidates.get(body.candidateId);
    if (!candidate || candidate.sessionToken !== sessionToken || candidate.expiresAt < Date.now() || candidate.confirmationToken !== body.confirmationToken) {
      throw new HttpError(410, "待確認觀察已失效，請重新輸入。");
    }
    const runId = "run-" + randomUUID();
    const { amountCents: _validatedCents, observationKind: _validatedKind, ...observationInput } = candidate.observation;
    const envelope = await catalog.execute("actuals.record_observation", observationInput, {
      planId: store.getActivePlanId(),
      runId,
      userConfirmed: body.confirmed === true,
      idempotencyKey: candidate.candidateId
    });
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/backup/preview") {
    const preview = store.previewBackup(body.backup);
    if (preview.status !== "ok") throw new HttpError(400, preview.message);
    const candidateId = "restore-candidate-" + randomUUID();
    const confirmationToken = randomUUID();
    restoreCandidates.set(candidateId, {
      candidateId,
      confirmationToken,
      expiresAt: Date.now() + 15 * 60 * 1000,
      expectedRevisionId: preview.expectedRevisionId,
      backup: body.backup
    });
    return sendJson(response, 200, { ...preview, candidateId, confirmationToken });
  }

  if (pathname === "/api/backup/confirm") {
    if (typeof body.candidateId !== "string" || typeof body.confirmationToken !== "string") {
      throw new HttpError(400, "復原確認資料無效。");
    }
    const candidate = restoreCandidates.get(body.candidateId);
    if (!candidate || candidate.expiresAt < Date.now() || candidate.confirmationToken !== body.confirmationToken) {
      throw new HttpError(410, "備份預覽已失效，請重新選擇檔案。");
    }
    if (body.confirmed !== true) throw new HttpError(409, "復原前需要你明確確認。");
    const restored = await store.restoreBackup({
      backup: candidate.backup,
      expectedRevisionId: candidate.expectedRevisionId,
      idempotencyKey: candidate.candidateId
    });
    if (restored.status === "conflict") {
      throw new HttpError(409, "目前計劃在預覽後已有更新，備份沒有復原。請重新載入並預覽。");
    }
    if (restored.status !== "ok") throw new HttpError(400, "備份資料未能復原。");
    recentSessionAnalysis = null;
    sessionHistory.splice(0);
    sessionHistory.push(...await planWorkspace.getConversationModelHistory({ limit: 24 }));
    await catalog.execute("intake.discard_session_draft", {}, {
      planId: store.getActivePlanId(),
      runId: "run-" + randomUUID(),
      explicitUserAction: true
    });
    candidates.clear();
    scenarioCandidates.clear();
    actualCandidates.clear();
    catalog.clearSessionState();
    draftSources = {};
    return sendJson(response, 200, { status: "restored", receipt: restored.receipt, replayed: restored.replayed ?? false });
  }

  if (pathname === "/api/forms/analyze-session") {
    if (Object.keys(body).some((key) => !["formId", "values"].includes(key)) ||
        typeof body.formId !== "string" || !body.values || typeof body.values !== "object" || Array.isArray(body.values)) {
      throw new HttpError(400, "本次分析只接受目前核准表格的欄位。 ");
    }
    const runId = "run-" + randomUUID();
    const envelope = await catalog.execute("finance.analyze_session_form", {
      formId: body.formId,
      values: body.values
    }, {
      planId: store.getActivePlanId(),
      runId,
      explicitUserAction: true,
      sourceByField: structuredClone(draftSources)
    });
    recentSessionAnalysis = {
      planId: store.getActivePlanId(),
      analysis: envelope.result
    };
    return sendJson(response, 200, envelope.result);
  }

  if (pathname === "/api/forms/submit") {
    const runId = "run-" + randomUUID();
    const envelope = await catalog.execute("intake.submit_candidate", {
      formId: body.formId,
      values: body.values
    }, { planId: store.getActivePlanId(), runId, sourceByField: draftSources });
    const candidate = envelope.result.candidate;
    const result = await runtime.confirmIntakeCandidate({
      candidateId: candidate.candidateId,
      confirmationToken: candidate.confirmationToken,
      context: {
        planId: store.getActivePlanId(), runId, userConfirmed: true,
        expectedRevisionId: candidate.expectedRevisionId,
        history: sessionHistory.slice(-12), planMemory: await planWorkspace.getPlanMemory()
      }
    });
    recentSessionAnalysis = null;
    draftSources = {};
    return sendJson(response, 200, result);
  }

  if (pathname === "/api/forms/confirm") {
    requireAdvisorConsent(selected);
    if (typeof body.candidateId !== "string" || typeof body.confirmationToken !== "string") {
      throw new HttpError(400, "確認資訊無效，請重新核對表格。");
    }
    const candidate = candidates.get(body.candidateId);
    if (!candidate || candidate.sessionToken !== sessionToken) {
      throw new HttpError(410, "待確認資料已失效，請重新開始。");
    }
    const runId = "run-" + randomUUID();
    const context = {
      planId: store.getActivePlanId(),
      runId,
      userConfirmed: true,
      expectedRevisionId: candidate.expectedRevisionId,
      history: sessionHistory.slice(-12),
      planMemory: await planWorkspace.getPlanMemory()
    };
    const committed = await catalog.execute("plan.publish_revision", {
      candidateId: body.candidateId,
      confirmationToken: body.confirmationToken
    }, context);
    const receipt = committed.result.receipt;
    draftSources = {};
    let analysis = null;
    let analysisError = null;
    try {
      analysis = await runtime.analyzeAfterConfirmation({ context, receipt });
    } catch {
      analysisError = "資料已保存；分析暫時未完成，可重新載入後再試。";
    }
    const snapshot = await store.getSnapshot();
    return sendJson(response, 200, {
      receipt,
      revisionId: receipt.revisionId,
      revisionNumber: receipt.revisionNumber,
      replayed: committed.result.replayed,
      evidence: analysis?.evidence ?? snapshot.lastAnalysis ?? null,
      final: analysis?.final ?? { text: analysisError ?? "資料已保存。分析結果未能顯示。" },
      events: analysis?.events ?? [
        { type: "started", runId },
        { type: "tool-status", status: "completed", title: "已按你的確認保存至本機計劃" },
        { type: "error", text: analysisError ?? "分析未完成" }
      ],
      analysisError
    });
  }

  throw new HttpError(404, "找不到這個本機功能。");
}

async function handleApi(request, response, requestUrl) {
  requireLocalHost(request);
  requireSession(request);
  const pathname = requestUrl.pathname;
  const isPlanManagementRequest = isPlanManagementPath(pathname);
  if (isPlanManagementRequest) return handleApiInternal(request, response, requestUrl);
  if (planSwitchInProgress) throw new HttpError(409, "正在切換計劃；請稍候再試。", { code: "plan_switch_in_progress" });
  activePlanOperations += 1;
  try {
    return await handleApiInternal(request, response, requestUrl);
  } finally {
    activePlanOperations -= 1;
  }
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml"
};

async function serveStatic(request, response, pathname) {
  if (request.method !== "GET") throw new HttpError(404, "找不到此頁面。");
  const relativePath = pathname === "/" ? "index.html"
    : pathname === "/plans" ? "plans.html"
      : pathname === "/toolkits" ? "toolkits.html"
        : pathname.replace(/^\/+/, "");
  const absolutePath = path.resolve(publicDirectory, relativePath);
  if (!absolutePath.startsWith(publicDirectory + path.sep) && absolutePath !== path.join(publicDirectory, "index.html")) {
    throw new HttpError(404, "找不到此頁面。");
  }
  try {
    const contentType = mimeTypes[path.extname(absolutePath)] ?? "application/octet-stream";
    if (absolutePath.endsWith(".html")) {
      let html = await readFile(absolutePath, "utf8");
      html = html.replace("__NORTHSTAR_SESSION_TOKEN__", sessionToken);
      html = html.replace("__NORTHSTAR_ACTIVE_PLAN_ID__", store.getActivePlanId());
      applySecurityHeaders(response, true);
      const encoded = encodeHttpResponseBody(html, response.acceptEncoding);
      response.writeHead(200, {
        "Content-Type": contentType,
        ...encoded.headers
      });
      response.end(encoded.body);
      return;
    }
    const content = await readFile(absolutePath);
    applySecurityHeaders(response);
    const encoded = encodeHttpResponseBody(content, response.acceptEncoding);
    response.writeHead(200, {
      "Content-Type": contentType,
      ...encoded.headers
    });
    response.end(encoded.body);
  } catch (error) {
    if (error.code === "ENOENT") throw new HttpError(404, "找不到此頁面。");
    throw error;
  }
}

let actualPort = requestedPort;
const server = createServer(async (request, response) => {
  response.acceptEncoding = request.headers["accept-encoding"];
  try {
    const requestUrl = new URL(request.url ?? "/", "http://127.0.0.1");
    if (process.env.NORTHSTAR_E2E_HTTP_DIAGNOSTICS === "1" &&
        (requestUrl.pathname === "/api/state" || requestUrl.pathname === "/api/backup")) {
      response.once("finish", () => process.stdout.write("E2E HTTP response finished: " + request.method + " " + requestUrl.pathname + "\n"));
      response.once("close", () => {
        if (!response.writableFinished) process.stdout.write("E2E HTTP response closed early: " + request.method + " " + requestUrl.pathname + "\n");
      });
    }
    if (requestUrl.pathname === "/auth/callback") {
      if (request.method !== "GET") throw new HttpError(405, "不支援此操作方式。");
      requireLocalHost(request);
      if (!chatGPTPlanService) throw new HttpError(404, "找不到 ChatGPT 授權回傳頁面。");
      const callbackUrl = "http://" + (request.headers.host ?? "") + (request.url ?? "/");
      try {
        await chatGPTPlanService.connection.handleCallback(callbackUrl);
        lastChatGPTAuthorizationFailure = null;
        model.setConsent(false);
        recentSessionAnalysis = null;
        sessionHistory.length = 0;
        draftSources = {};
        applySecurityHeaders(response, true);
        response.writeHead(303, { Location: "/auth-complete.html?status=connected" });
      } catch (error) {
        const reason = safeAuthorizationFailureCode(error);
        lastChatGPTAuthorizationFailure = reason;
        process.stderr.write("[ChatGPT authorization] failed: " + reason + "\n");
        applySecurityHeaders(response, true);
        response.writeHead(303, { Location: "/auth-complete.html?status=failed&reason=" + reason });
      }
      response.end();
      return;
    }
    if (requestUrl.pathname.startsWith("/api/")) {
      await handleApi(request, response, requestUrl);
      return;
    }
    await serveStatic(request, response, decodeURIComponent(requestUrl.pathname));
  } catch (error) {
    if (response.headersSent || response.destroyed) {
      response.destroy();
      return;
    }
    if (error instanceof CapabilityError) {
      sendJson(response, mapCapabilityStatus(error.status), {
        status: error.status,
        message: error.message,
        ...error.details
      });
      return;
    }
    if (error instanceof HttpError) {
      sendJson(response, error.statusCode, {
        status: "error",
        message: error.message,
        ...error.details
      });
      return;
    }
    sendJson(response, 500, {
      status: "error",
      message: "本機服務未能完成操作；沒有顯示成功或保存回條。"
    });
  }
});

server.listen(requestedPort, "127.0.0.1", () => {
  actualPort = server.address().port;
  process.stdout.write("North Star V4 local demo: http://127.0.0.1:" + actualPort + "\n");
  process.stdout.write("Local data: " + store.filePath + "\n");
  process.stdout.write(runtime.providerMode === "local-openai-compatible"
    ? "Advisor route: explicit local OpenAI-compatible endpoint (connection is checked per run; no hosted fallback)\n"
    : runtime.providerMode === "chatgpt-plan"
      ? "Advisor route: optional ChatGPT plan usage; " + configuredModel.modelId + "/" + configuredModel.reasoningEffort + ", local DPAPI credentials, no API key\n"
      : "Advisor route: synthetic local fixture (no live model connection)\n");
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

