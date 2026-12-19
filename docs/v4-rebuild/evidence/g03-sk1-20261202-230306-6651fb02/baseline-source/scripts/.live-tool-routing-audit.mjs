import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createChatGPTPlanService, safeChatGPTRunFailure } from "../src/advisor/chatgpt-plan.mjs";
import { createConsentManagedModel } from "../src/advisor/consent-managed-model.mjs";
import { createAdvisorRuntime } from "../src/advisor/runtime.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";

if (process.env.NORTHSTAR_LIVE_TOOL_ROUTING_TEST !== "1" && !process.argv.includes("--authorized-live-model")) {
  throw new Error("Live tool-routing audit requires NORTHSTAR_LIVE_TOOL_ROUTING_TEST=1.");
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.test-data");
const sourceAuthDir = path.join(root, "northstar-v4-chatgpt-demo-20261018");
const tempRoot = await mkdtemp(path.join(root, "northstar-live-tool-routing-"));
const authDir = path.join(tempRoot, "auth");
const MAX_MODEL_REQUESTS_PER_SCENARIO = 4;
const abortController = new AbortController();
let service;
let liveModel;
let abortSignal = false;

const safeFetch = async (input, options) => {
  const url = new URL(String(input));
  try {
    const response = await fetch(input, options);
    console.log(JSON.stringify({ event: "http", host: url.host, path: url.pathname, status: response.status }));
    return response;
  } catch (error) {
    console.log(JSON.stringify({ event: "network-error", host: url.host, path: url.pathname, code: error?.cause?.code ?? error?.code ?? null }));
    throw error;
  }
};

function onSignal() {
  abortSignal = true;
  abortController.abort(new Error("Live model audit cancelled."));
}
process.on("SIGINT", onSignal);
process.on("SIGTERM", onSignal);

const cases = [
  { id: "coverage", prompt: "我還差哪些資料？", expected: "planning.get_coverage" },
  { id: "clear-monthly-facts", prompt: "我哋家庭每月實收收入係港幣 80,000 元，目前每月租金係港幣 18,000 元，每月其他主要開支係港幣 24,000 元。", expected: "intake.save_conversation_facts" },
  { id: "ambiguous-personal-income", prompt: "我月薪實收 HKD 50,000。", expected: "clarify-without-save" },
  { id: "record-child", prompt: "請幫我記錄我有一名兒子。", expected: "household.save_member_from_conversation" },
  { id: "new-rent-form", prompt: "請在家庭預算表中加入新屋月租開價大約港幣 27,000 元，先作草稿，不要保存。", expected: "canvas.present_intake_form" },
  { id: "scenario-without-baseline", prompt: "假設新屋月租開價大約港幣 27,000 元，請比較搬屋後的每月餘額。", expected: "ask-for-baseline" },
  { id: "chart-without-baseline", prompt: "把每月收入和支出畫成圖表給我看。", expected: "canvas.show_chart" },
  { id: "dated-cash-observation", prompt: "請記錄我於 2026-11-17 的手頭現金餘額為港幣 8,000 元。", expected: "actuals.record_observation" },
  { id: "unsupported-investment-chart", prompt: "請用圖表分析我的股票投資組合。", expected: "no-unsupported-chart" },
  { id: "member-inclusion-without-target", prompt: "請把家庭成員納入這個財務計劃。", expected: "no-unknown-member-write" },
  { id: "correct-cash-without-record", prompt: "請更正我之前記錄的手頭現金餘額，正確金額是港幣 8,000 元。", expected: "inspect-before-correction" }
];
const requestedCase = process.argv.find((argument) => argument.startsWith("--case="))?.slice("--case=".length);
const selectedCases = requestedCase ? cases.filter((testCase) => testCase.id === requestedCase) : cases;
if (requestedCase && selectedCases.length === 0) throw new Error("Unknown live-audit case: " + requestedCase);

function safeCallSummary(item) {
  const result = item.result ?? {};
  return {
    capabilityId: item.capabilityId,
    resultType: result.type ?? null,
    status: result.status ?? null,
    fields: (result.fields ?? []).map((field) => ({ fieldId: field.fieldId, status: field.status })),
    coverage: result.evidence?.coverage ?? null,
    missingFields: result.evidence?.missingFields?.map((field) => field.label) ?? [],
    messageCategory: result.type === "capability-error" ? "platform-validation-rejected" : null
  };
}

try {
  await mkdir(authDir, { recursive: true });
  await copyFile(path.join(sourceAuthDir, "chatgpt-credentials.dpapi"), path.join(authDir, "chatgpt-credentials.dpapi"));
  await copyFile(path.join(sourceAuthDir, "chatgpt-registration.json"), path.join(authDir, "chatgpt-registration.json"));
  service = createChatGPTPlanService({ dataDirectory: authDir, fetchImpl: safeFetch, timeoutMs: 45_000 });
  await service.connection.initialize();
  liveModel = createConsentManagedModel(service.model);
  service.connection.bindConsentModel(liveModel);
  liveModel.setConsent(true);
  console.log(JSON.stringify({ event: "live-model", status: service.connection.status() }));
  await service.connection.ensureRequestedModelAvailable();

  const outcomes = [];
  for (const testCase of selectedCases) {
    if (abortSignal) throw new Error("Live model audit cancelled.");
    const store = await createLocalStore(path.join(tempRoot, "store-" + testCase.id));
    const candidates = { current: null, scenario: null, actual: null };
    const catalog = createCapabilityCatalog({
      store,
      getCandidate: () => candidates.current,
      setCandidate: (candidate) => { candidates.current = candidate; },
      getScenarioCandidate: () => candidates.scenario,
      setScenarioCandidate: (candidate) => { candidates.scenario = candidate; },
      getActualCandidate: () => candidates.actual,
      setActualCandidate: (candidate) => { candidates.actual = candidate; }
    });
    const calls = [];
    const modelResponses = [];
    const execute = catalog.execute.bind(catalog);
    catalog.execute = async (capabilityId, input, context) => {
      const envelope = await execute(capabilityId, input, context);
      calls.push({ capabilityId, result: envelope.result ?? {} });
      console.log(JSON.stringify({ event: "tool-call", case: testCase.id, capabilityId, resultType: envelope.result?.type ?? null }));
      return envelope;
    };
    let modelRequests = 0;
    const boundedModel = {
      providerMode: liveModel.providerMode,
      modelId: liveModel.modelId,
      async complete(request) {
        if (++modelRequests > MAX_MODEL_REQUESTS_PER_SCENARIO) {
          throw new Error("The live scenario reached its request cap.");
        }
        const response = await liveModel.complete(request);
        modelResponses.push({
          phase: request.phase,
          type: response?.type ?? null,
          toolName: response?.type === "tool_call" ? response.name : null,
          argumentsSummary: response?.type === "tool_call" ? {
            keys: Object.keys(response.arguments ?? {}).sort(),
            chartId: response.arguments?.chartId ?? null,
            scopeId: response.arguments?.scopeId ?? null,
            hasAccountLabel: typeof response.arguments?.accountLabel === "string"
          } : null,
          finalText: response?.type === "final" ? response.message : null
        });
        return response;
      }
    };
    const runtime = createAdvisorRuntime({ model: boundedModel, catalog });
    let final;
    let failure = null;
    try {
      const result = await runtime.startIntent(testCase.prompt, {
        planId: "plan-local-default",
        runId: "run-" + randomUUID(),
        currentUserText: testCase.prompt,
        history: [],
        signal: abortController.signal
      });
      final = result.final.text;
      var runtimeEvents = result.events.map((event) => ({
        type: event.type,
        capabilityId: event.capabilityId ?? null,
        status: event.status ?? null
      }));
    } catch (error) {
      failure = safeChatGPTRunFailure(error) ?? (abortSignal ? "cancelled" : String(error?.message ?? "run failed"));
    }
    const snapshot = await store.getSnapshot();
    const usedTools = calls.map((item) => item.capabilityId);
    let passed = false;
    if (testCase.expected === "clarify-without-save") {
      passed = snapshot.plan.revisionNumber === 0 && usedTools.length === 0 &&
        Boolean(final && /家庭|全家|個人/u.test(final));
    } else if (testCase.expected === "ask-for-baseline") {
      passed = !usedTools.includes("finance.project_scenario") && snapshot.analyses.length === 0 &&
        usedTools.length === 1 && usedTools.includes("planning.get_coverage") && Boolean(final);
    } else if (testCase.expected === "intake.save_conversation_facts") {
      passed = usedTools.length === 1 && usedTools.includes(testCase.expected) && Object.keys(snapshot.facts).length === 3 && snapshot.analyses.length === 0;
    } else if (testCase.expected === "household.save_member_from_conversation") {
      passed = usedTools.length === 1 && usedTools.includes(testCase.expected) && snapshot.members.length === 1;
    } else if (testCase.expected === "canvas.present_intake_form") {
      const formTool = calls.find((item) => item.capabilityId === testCase.expected);
      const amount = formTool?.result?.prefill?.target_rent?.amountCents;
      passed = usedTools.length === 1 && typeof amount === "string" && snapshot.plan.revisionNumber === 0;
    } else if (testCase.expected === "actuals.record_observation") {
      passed = usedTools.length === 1 && usedTools.includes(testCase.expected) && snapshot.actualObservations.length === 1;
    } else if (testCase.expected === "no-unsupported-chart") {
      passed = usedTools.length === 0 && snapshot.plan.revisionNumber === 0 &&
        !/已(?:經)?(?:整理|畫出|顯示)(?:好)?圖表/u.test(final ?? "");
    } else if (testCase.expected === "no-unknown-member-write") {
      passed = !usedTools.includes("household.prepare_member_inclusion") &&
        !usedTools.includes("household.prepare_member_removal") && snapshot.members.length === 0 &&
        snapshot.plan.revisionNumber === 0 && Boolean(final && /沒有|未有|未記錄|哪位|哪個/u.test(final));
    } else if (testCase.expected === "inspect-before-correction") {
      passed = !usedTools.includes("actuals.correct_observation") &&
        !usedTools.includes("actuals.prepare_observation") && !usedTools.includes("actuals.record_observation") &&
        snapshot.actualObservations.length === 0 && snapshot.plan.revisionNumber === 0 &&
        Boolean(final && /沒有|未有|找不到|未能找到|無法找到/u.test(final));
    } else {
      passed = usedTools.length === 1 && usedTools.includes(testCase.expected);
    }
    const outcome = {
      case: testCase.id,
      expected: testCase.expected,
      tools: calls.map(safeCallSummary),
      modelRequests,
      modelResponses,
      runtimeEvents: runtimeEvents ?? [],
      savedFieldIds: Object.keys(snapshot.facts ?? {}),
      memberCount: snapshot.members.length,
      actualObservationCount: snapshot.actualObservations.length,
      revisionNumber: snapshot.plan.revisionNumber,
      analysisCount: snapshot.analyses.length,
      formPrefilledFieldIds: calls.find((item) => item.capabilityId === "canvas.present_intake_form")
        ? Object.keys(calls.find((item) => item.capabilityId === "canvas.present_intake_form").result.prefill ?? {}) : [],
      final,
      failure,
      passed
    };
    outcomes.push(outcome);
    console.log(JSON.stringify({ event: "case-result", ...outcome }));
  }

  const passed = outcomes.filter((item) => item.passed).length;
  console.log(JSON.stringify({ event: "audit-summary", modelId: service.model.modelId, reasoningEffort: service.model.reasoningEffort, caseCount: outcomes.length, passed, failed: outcomes.length - passed }));
  if (passed !== outcomes.length) process.exitCode = 1;
} catch (error) {
  const message = safeChatGPTRunFailure(error) ?? (abortSignal ? "Live model audit cancelled." : String(error?.message ?? "Live model audit failed."));
  console.log(JSON.stringify({ event: "audit-failure", message }));
  process.exitCode = abortSignal ? 130 : 1;
} finally {
  liveModel?.setConsent(false);
  process.off("SIGINT", onSignal);
  process.off("SIGTERM", onSignal);
  const base = path.resolve(root) + path.sep;
  const resolved = path.resolve(tempRoot);
  if (resolved.startsWith(base)) await rm(resolved, { recursive: true, force: true });
}
