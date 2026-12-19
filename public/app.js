import { attachWorkspaceTools } from "./workspace-tools.js";
import { renderCashBalanceHistory, renderCashflowEvidence, renderCashflowWaterfall } from "./evidence-chart.js";
import { advisorDisclosure } from "./advisor-disclosure.mjs";
import { CHATGPT_AUTH_FAILURES } from "./chatgpt-auth-errors.mjs";
import { readableRunFailure } from "./run-failure-copy.mjs";
import { questionCard } from "./question-card.mjs";

const sessionToken = document.querySelector('meta[name="ns-token"]').content;
const pagePlanId = document.querySelector('meta[name="ns-plan"]').content;
const messageList = document.querySelector("#message-list");
const canvasContent = document.querySelector("#canvas-content");
const composer = document.querySelector("#composer");
const intentInput = document.querySelector("#intent-input");
const sendButton = composer.querySelector('button[type="submit"]');
const cancelButton = document.querySelector("#cancel-run");
const conversationPicker = document.querySelector("#conversation-picker");
const newConversationButton = document.querySelector("#new-conversation");
const renameConversationButton = document.querySelector("#rename-conversation");
const managePlanMemoryButton = document.querySelector("#manage-plan-memory");
const planMemoryDialog = document.querySelector("#plan-memory-dialog");
const planMemoryCloseButton = document.querySelector("#plan-memory-close");
const planMemoryList = document.querySelector("#plan-memory-list");
const planMemoryForm = document.querySelector("#plan-memory-form");
const planMemoryId = document.querySelector("#plan-memory-id");
const planMemoryKind = document.querySelector("#plan-memory-kind");
const planMemoryContent = document.querySelector("#plan-memory-content");
const planMemorySaveButton = document.querySelector("#plan-memory-save");
const planMemoryCancelEditButton = document.querySelector("#plan-memory-edit-cancel");
const modelPicker = document.querySelector("#advisor-model");
const chatgptConnectionActions = document.querySelector("#chatgpt-connection-actions");
const chatgptConnectionStatus = document.querySelector("#chatgpt-connection-status");
const connectChatGPTButton = document.querySelector("#connect-chatgpt");
const disconnectChatGPTButton = document.querySelector("#disconnect-chatgpt");
const checkChatGPTModelButton = document.querySelector("#check-chatgpt-model");
const chatGPTModelCheckStatus = document.querySelector("#chatgpt-model-check-status");
const openPlatformSettingsButton = document.querySelector("#platform-settings-open");
const closePlatformSettingsButtons = [
  document.querySelector("#platform-settings-close"),
  document.querySelector("#platform-settings-done")
].filter(Boolean);
const platformSettingsDialog = document.querySelector("#platform-settings");
const settingsAdvisorMode = document.querySelector("#settings-advisor-mode");
const settingsStatusMark = document.querySelector("#settings-status-mark");
const settingsDataNote = document.querySelector("#settings-data-note");
const examplePrompts = document.querySelector("#example-prompts");
const toastRegion = document.querySelector("#toast-region");
const sidebarPlanList = document.querySelector("#sidebar-plan-list");
const sidebarConversationList = document.querySelector("#sidebar-conversation-list");
const sidebarCurrentPlanName = document.querySelector("#sidebar-current-plan-title");
const workspaceSearch = document.querySelector("#workspace-search");
const conversationHistoryToggle = document.querySelector("#conversation-history-toggle");
const activePlanName = document.querySelector("#active-plan-name");
const activeConversationName = document.querySelector("#active-conversation-name");
const conversationHeading = document.querySelector("#conversation-heading");
const advisorWorkflow = document.querySelector("#advisor-workflow");
const advisorWorkflowLabel = document.querySelector("#advisor-workflow-label");
const advisorWorkflowDescription = document.querySelector("#advisor-workflow-description");
const runRecoveryStatus = document.querySelector("#run-recovery-status");
const runRecoveryTitle = document.querySelector("#run-recovery-title");
const runRecoveryDetail = document.querySelector("#run-recovery-detail");
const advisorWorkflowButtons = [...document.querySelectorAll("[data-workflow-stage]")];
const canvasWorkflowLabel = document.querySelector("#canvas-workflow-label");
const canvasDock = document.querySelector("#canvas-dock");
const canvasLiveView = document.querySelector("#canvas-live-view");
const canvasRecordView = document.querySelector("#canvas-record-view");
const canvasHeading = document.querySelector("#canvas-heading");
const canvasToggle = document.querySelector("#canvas-toggle");
const workspaceShell = document.querySelector(".workspace-shell");
const workspaceScrim = document.querySelector("#workspace-scrim");
const sidebarToggle = document.querySelector("#sidebar-toggle");
const canvasCloseToggle = document.querySelector("#canvas-close-toggle");
const canvasNavItems = [...document.querySelectorAll("[data-canvas-view]")];

let currentForm = null;
let currentIntent = "";
let activeConversationTurnId = null;
let activeConversationId = null;
let conversationRecords = [];
let workspacePlans = [];
let showAllConversations = false;
let activeCanvasView = "summary";
let canvasViewRequest = 0;
let conversationWriteQueue = Promise.resolve();
let pending = false;
let recoveryCheckPending = true;
let activeRunController = null;
let activeRunId = null;
let cancelRequestedBeforeRunId = false;
let latestSnapshot = null;
let sessionNotes = [];
let sessionDraftSummary = null;
let advisorMode = "synthetic-local-fixture";
let workflowStage = null;
const pickerStorageKey = "northstar.advisorModel";
let modelOptions = [];
let pickerReady = false;
const ACTIVE_RUN_STORAGE_KEY = "northstar.activeRunId";
const WORKFLOW_STAGE_STORAGE_PREFIX = "northstar.advisorWorkflowStage";
const WORKFLOW_STAGE_PRESENTATION = Object.freeze({
  current_state: Object.freeze({
    label: "了解現況與規劃方向",
    description: "逐步整理目前資料和規劃方向；可以隨時更正或開始分析。",
    placeholder: "例如：想先整理每月主要開支。先說總額也可以。",
    sendLabel: "開始整理"
  }),
  analysis: Object.freeze({
    label: "分析與比較方案",
    description: "聚焦你提出的目標或安排，說明分析依據和仍未知的資料。",
    placeholder: "例如：想分析一個目標或比較兩種安排。",
    sendLabel: "開始分析"
  }),
  periodic_review: Object.freeze({
    label: "定期檢視",
    description: "整理指定月份的預算和實際收支，或回顧最近的財務變化。",
    placeholder: "例如：想盤點上月的預算和實際開支。",
    sendLabel: "開始檢視"
  })
});
function readStoredActiveRunId() {
  try {
    const runId = window.sessionStorage.getItem(ACTIVE_RUN_STORAGE_KEY);
    return /^run-[0-9a-f-]{36}$/u.test(runId ?? "") ? runId : null;
  } catch {
    return null;
  }
}

function storeActiveRunId(runId) {
  try { window.sessionStorage.setItem(ACTIVE_RUN_STORAGE_KEY, runId); }
  catch { /* The service-side active-run lookup remains available. */ }
}

function clearStoredActiveRunId(runId) {
  try {
    if (window.sessionStorage.getItem(ACTIVE_RUN_STORAGE_KEY) === runId) {
      window.sessionStorage.removeItem(ACTIVE_RUN_STORAGE_KEY);
    }
  } catch { /* A stale hint can be discarded on the next successful lookup. */ }
}

function workflowStageStorageKey(conversationId = activeConversationId) {
  return conversationId ? WORKFLOW_STAGE_STORAGE_PREFIX + "." + pagePlanId + "." + conversationId : null;
}

function updateWorkflowStagePresentation() {
  const selected = WORKFLOW_STAGE_PRESENTATION[workflowStage] ?? null;
  if (advisorWorkflow) advisorWorkflow.dataset.workflowStage = workflowStage ?? "adaptive";
  if (advisorWorkflowLabel) advisorWorkflowLabel.textContent = selected?.label ?? "依你本次問題處理";
  if (advisorWorkflowDescription) advisorWorkflowDescription.textContent = selected?.description ??
    "直接輸入你想處理的事；助手會按問題內容回應，你也可選擇現況整理、分析或定期檢視。";
  if (canvasWorkflowLabel) canvasWorkflowLabel.textContent = selected?.label ?? "依你本次問題處理";
  for (const button of advisorWorkflowButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.workflowStage === workflowStage));
    button.disabled = pending;
  }
  if (intentInput) intentInput.placeholder = selected?.placeholder ?? "例如：我最近有件事想和你談談。";
  const sendLabel = sendButton?.querySelector("span:first-child");
  if (sendLabel) sendLabel.textContent = pending ? "整理中…" : selected?.sendLabel ?? "開始對話";
}

function setWorkflowStage(value, { persist = true } = {}) {
  const next = value === null || value === undefined || value === "" ? null
    : Object.hasOwn(WORKFLOW_STAGE_PRESENTATION, value) ? value : undefined;
  if (next === undefined) return false;
  workflowStage = next;
  if (persist) {
    const key = workflowStageStorageKey();
    if (key) {
      try {
        if (next) window.localStorage.setItem(key, next);
        else window.localStorage.removeItem(key);
      } catch { /* The active conversation still uses the in-memory stage. */ }
    }
  }
  updateWorkflowStagePresentation();
  return true;
}

function restoreWorkflowStage({ isEmptyConversation }) {
  const key = workflowStageStorageKey();
  let saved = null;
  if (key) {
    try { saved = window.localStorage.getItem(key); }
    catch { saved = null; }
  }
  if (!Object.hasOwn(WORKFLOW_STAGE_PRESENTATION, saved)) saved = isEmptyConversation ? "current_state" : null;
  setWorkflowStage(saved, { persist: isEmptyConversation && !saved });
}

function workflowStageFromResults(toolResults) {
  const directSaveTypes = new Set([
    "financial-fact-save", "financial-fact-batch-save", "financial-item-save", "financial-item-batch-save",
    "financial-item-revision-save", "financial-fact-retire", "balance-observation-save", "balance-observation-batch-save",
    "conversation-fact-save", "household-member-save", "monthly-cashflow-save", "pending-monthly-cashflow-captures"
  ]);
  let detected = null;
  for (const item of Array.isArray(toolResults) ? toolResults : []) {
    const result = item?.result ?? {};
    if (["monthly-cashflow-form", "monthly-cashflow-overview", "cash-balance-observation"].includes(result.type)) detected = "periodic_review";
    else if (["toolkit-analysis", "session-only-financial-analysis", "projection-run", "projection-run-list", "cashflow-analysis", "chart-presentation"].includes(result.type)) detected = "analysis";
    else if (directSaveTypes.has(result.type)) detected = "current_state";
  }
  return detected;
}

function updateComposerDisclosure() {
  document.querySelector("#composer-disclosure").textContent = advisorDisclosure(advisorMode).composerText;
}

function advisorLabel() {
  return advisorDisclosure(advisorMode).label;
}

function setAdvisorMode(mode) {
  advisorMode = mode;
  const openingMessage = messageList.querySelector(".opening-message");
  if (openingMessage) {
    const openingLabel = openingMessage.querySelector(".message-meta span");
    if (openingLabel) openingLabel.textContent = mode === "synthetic-local-fixture"
      ? "離線示範"
      : mode === "chatgpt-plan" ? "ChatGPT 理財助手" : "這部電腦上的 AI 助手";
  }
  updateComposerDisclosure();
  if (settingsAdvisorMode) settingsAdvisorMode.textContent = advisorLabel();
}

function showConnection(state) {
  const chatgptMode = state.providerMode === "chatgpt-plan";
  const connection = state.connection;
  const connected = chatgptMode && connection?.connected === true;
  if (settingsStatusMark) settingsStatusMark.dataset.state = connected
    ? "connected"
    : chatgptMode ? "disconnected" : advisorMode === "local-openai-compatible" ? "local-model" : "local";
  if (settingsDataNote) settingsDataNote.textContent = advisorDisclosure(advisorMode).privacyText;
  if (chatgptConnectionActions) chatgptConnectionActions.hidden = !chatgptMode;
  if (connectChatGPTButton) connectChatGPTButton.hidden = !chatgptMode || connected;
  if (disconnectChatGPTButton) disconnectChatGPTButton.hidden = !connected;
  if (checkChatGPTModelButton) checkChatGPTModelButton.hidden = !connected;
  if (chatGPTModelCheckStatus && !connected) {
    chatGPTModelCheckStatus.hidden = true;
    chatGPTModelCheckStatus.textContent = "";
    chatGPTModelCheckStatus.removeAttribute("data-state");
  }
  if (chatgptConnectionStatus && chatgptMode) {
    chatgptConnectionStatus.textContent = !connection?.supported
      ? "目前不能連接 ChatGPT。"
      : connection?.message
        ? connection.message
        : !connected && connection?.lastAuthorizationFailure
          ? (CHATGPT_AUTH_FAILURES[connection.lastAuthorizationFailure] ?? CHATGPT_AUTH_FAILURES.unknown).status
        : connected
          ? "已連接 ChatGPT。第一次傳送前會檢查 AI 是否能使用。"
          : "尚未連接 ChatGPT。連接後，North Star 可以使用你帳戶的 ChatGPT 額度；這不會建立 North Star 帳戶。";
    if (connectChatGPTButton) connectChatGPTButton.disabled = !connection?.supported;
  } else if (chatgptConnectionStatus) {
    chatgptConnectionStatus.textContent = "離線示範不需要連接 ChatGPT。";
  }
  updateComposerDisclosure();
}

function chooseModel() {
  const choice = modelOptions.find(item => item.id === modelPicker.value);
  if (!choice) return;
  setAdvisorMode(choice.providerMode);
  if (settingsDataNote) settingsDataNote.textContent = advisorDisclosure(advisorMode).privacyText;
  if (chatGPTModelCheckStatus) chatGPTModelCheckStatus.hidden = true;
  if (checkChatGPTModelButton) checkChatGPTModelButton.hidden = advisorMode !== "chatgpt-plan" || !connectChatGPTButton.hidden;
}

async function loadModels() {
  const state = await api("/api/advisor/models");
  modelOptions = state.options;
  modelPicker.replaceChildren();
  let preferred = state.preferred;
  try {
    const saved = localStorage.getItem(pickerStorageKey);
    // Migrate the old cloud preference once. Later manual choices still persist.
    const policyKey = pickerStorageKey + ".qwenFirst";
    if (preferred === "qwen4-low" && !localStorage.getItem(policyKey)) {
      if (saved?.startsWith("qwen4-")) preferred = saved;
      localStorage.setItem(pickerStorageKey, preferred);
      localStorage.setItem(policyKey, "1");
    } else preferred = saved || preferred;
  } catch {}
  for (const item of modelOptions) {
    const provider = item.providerMode === "chatgpt-plan" ? "ChatGPT" : "本機";
    modelPicker.add(new Option(provider + " · " + item.label, item.id));
  }
  if (!modelOptions.length) modelPicker.add(new Option("離線示範",""));
  else if (!modelOptions.some(item => item.id === preferred)) {
    modelPicker.add(new Option("請重新選擇模型",""),0);
    preferred = "";
  }
  modelPicker.value = preferred ?? "";
  pickerReady = true;
  sendButton.disabled = pending || recoveryCheckPending;
  modelPicker.disabled = pending || recoveryCheckPending || !modelOptions.length;
  setAdvisorMode(state.providerMode);
  showConnection(state);
  chooseModel();
}
modelPicker.addEventListener("change", () => {
  chooseModel();
  try { localStorage.setItem(pickerStorageKey, modelPicker.value); } catch {}
});

const fieldLabels = {
  monthly_income: "家庭每月收入（扣稅後）",
  current_rent: "目前租金（每月）",
  target_rent: "搬屋後租金（每月）",
  monthly_commitments: "其他主要開支（每月）",
  care_education: "孩子照顧和教育費（每月）",
  as_is_monthly_income_self: "本人每月收入",
  as_is_monthly_income_partner: "伴侶每月收入",
  as_is_monthly_income_household: "家庭每月收入合計",
  as_is_monthly_income_household_combined: "家庭每月收入合計",
  as_is_cash_on_hand: "現有手頭現金",
  as_is_monthly_expenses_total: "每月開支總額（未分類）",
  as_is_annual_travel_budget: "每年家庭旅遊預算",
  planning_scope: "這份計劃包括哪些人"
};

function element(tagName, className, text) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function moneyFromCents(centsValue) {
  if (centsValue === null || centsValue === undefined) return "暫時不清楚";
  const cents = BigInt(centsValue);
  const negative = cents < 0n;
  const absolute = negative ? -cents : cents;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  const formatted = new Intl.NumberFormat("en-HK", { maximumFractionDigits: 0 }).format(whole);
  return (negative ? "-HK$" : "HK$") + formatted + "." + fraction;
}

function inputFromCents(centsValue) {
  if (centsValue === null || centsValue === undefined) return "";
  const cents = BigInt(centsValue);
  const whole = cents / 100n;
  const fraction = (cents % 100n).toString().padStart(2, "0");
  return whole.toString() + "." + fraction;
}

function formatPlainFactValue(value) {
  const match = String(value).match(/^(-?)(\d+)(\.\d+)?$/u);
  if (!match) return String(value);
  const grouped = match[2].replace(/\B(?=(\d{3})+(?!\d))/gu, ",");
  return match[1] + grouped + (match[3] ?? "");
}

function formatMinorAmount(amountMinor) {
  if (amountMinor === null || amountMinor === undefined || !/^-?\d+$/u.test(String(amountMinor))) return "金額未知";
  const minor = BigInt(amountMinor);
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = absolute / 100n;
  const fraction = absolute % 100n;
  const formattedWhole = new Intl.NumberFormat("en-HK", { maximumFractionDigits: 0 }).format(whole);
  return (negative ? "−" : "") + formattedWhole + (fraction === 0n ? "" : "." + fraction.toString().padStart(2, "0"));
}

async function api(path, body, requestOptions = {}) {
  const options = { method: body === undefined ? "GET" : "POST", headers: {} };
  options.headers["X-Northstar-Session"] = sessionToken;
  if (pagePlanId) options.headers["X-Northstar-Plan"] = pagePlanId;
  if (activeConversationId) options.headers["X-Northstar-Conversation"] = activeConversationId;
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.headers["X-Northstar-Session"] = sessionToken;
    if (modelPicker.value) options.headers["X-Northstar-Model"] = modelPicker.value;
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, { ...options, signal: requestOptions.signal });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("North Star 暫時無法讀取回覆內容。");
  }
  if (!response.ok) {
    const error = new Error(result.message || "本次操作未能完成。");
    error.details = result;
    error.status = response.status;
    throw error;
  }
  return result;
}

const resetPlanDataButton = document.querySelector("#reset-plan-data");
resetPlanDataButton?.addEventListener("click", async () => {
  const plan = workspacePlans.find((entry) => entry.planId === pagePlanId);
  if (!plan) {
    showToast("計劃資料尚未載入，請稍後再試。", true);
    return;
  }
  const confirmationName = window.prompt(
    "這會永久清除「" + plan.displayName + "」的財務資料、目標、分析、對話及計劃記憶，並開啟空白對話。計劃和 AI 連接會保留。\n\n請輸入計劃名稱確認。"
  );
  if (confirmationName === null) return;
  resetPlanDataButton.disabled = true;
  try {
    await api("/api/plans/" + encodeURIComponent(pagePlanId) + "/reset", { confirmationName });
    window.location.reload();
  } catch (error) {
    showToast(error.message, true);
    resetPlanDataButton.disabled = false;
  }
});

function parseRunEvent(frame) {
  let id = null;
  const data = [];
  for (const line of frame.replace(/\r\n/gu, "\n").split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const separator = line.indexOf(":");
    const field = separator < 0 ? line : line.slice(0, separator);
    let value = separator < 0 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "id") id = Number(value);
    else if (field === "data") data.push(value);
  }
  if (id === null || data.length === 0) return null;
  return { id, data: JSON.parse(data.join("\n")) };
}

async function consumeRunEvents(runId, onEvent) {
  let lastEventId = 0;
  let failures = 0;
  while (true) {
    let response;
    try {
      response = await fetch("/api/runs/" + encodeURIComponent(runId) + "/events", {
        headers: {
          "X-Northstar-Session": sessionToken,
          ...(pagePlanId ? { "X-Northstar-Plan": pagePlanId } : {}),
          "Last-Event-ID": String(lastEventId),
          "Accept": "text/event-stream"
        }
      });
      if (!response.ok) {
        let body = {};
        try { body = await response.json(); } catch { /* The status is still actionable. */ }
        const error = new Error(body.message || "本次整理進度未能載入。");
        error.status = response.status;
        throw error;
      }
      if (!response.headers.get("content-type")?.startsWith("text/event-stream")) {
        throw new Error("North Star 暫時無法顯示整理進度。");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let terminal = null;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.match(/\r?\n\r?\n/u);
        while (boundary) {
          const boundaryIndex = boundary.index;
          const frame = buffer.slice(0, boundaryIndex);
          buffer = buffer.slice(boundaryIndex + boundary[0].length);
          const parsed = parseRunEvent(frame);
          if (parsed && parsed.id > lastEventId) {
            lastEventId = parsed.id;
            await onEvent(parsed.data);
            if (["result", "error", "cancelled"].includes(parsed.data.type)) {
              terminal = parsed.data;
              break;
            }
          }
          if (terminal) break;
          boundary = buffer.match(/\r?\n\r?\n/u);
        }
        if (terminal) return terminal;
      }
      if (terminal) return terminal;
      throw new Error("整理進度連線中斷。");
    } catch (error) {
      if (error.status && error.status < 500) throw error;
      failures += 1;
      if (failures > 5) throw new Error("本次整理進度暫時無法接回；請重新載入頁面後重試。");
      await new Promise((resolve) => setTimeout(resolve, Math.min(250 * 2 ** (failures - 1), 4000)));
    }
  }
}

async function startAndReceiveRun(action, payload, onEvent) {
  if (!pickerReady || (modelOptions.length && !modelPicker.value)) throw new Error("請先選擇可用的 AI 模型。");
  const created = await api("/api/runs", { action, ...payload });
  activeRunId = created.runId;
  storeActiveRunId(activeRunId);
  cancelButton.hidden = !created.cancellable;
  setAdvisorMode(created.providerMode);
  if (cancelRequestedBeforeRunId) {
    try {
      await api("/api/runs/" + encodeURIComponent(activeRunId) + "/cancel", {});
    } catch (error) {
      if (error.status !== 409) throw error;
    }
  }
  const terminal = await consumeRunEvents(activeRunId, onEvent);
  clearStoredActiveRunId(activeRunId);
  if (terminal.type === "result") {
    setAdvisorMode(terminal.result.providerMode);
    return terminal.result;
  }
  if (terminal.type === "cancelled") {
    const error = new Error(terminal.message || "本次整理已取消。");
    error.name = "AbortError";
    error.completedEffects = terminal.completedEffects;
    throw error;
  }
  const error = new Error(terminal.message || "本次整理未能完成。");
  error.completedEffects = terminal.completedEffects;
  error.details = terminal.details ?? {};
  throw error;
}

function setBusy(value) {
  pending = value;
  const locked = value || recoveryCheckPending;
  modelPicker.disabled = locked || !modelOptions.length;
  sendButton.disabled = locked || !pickerReady;
  cancelButton.hidden = !value;
  cancelButton.disabled = !value;
  sendButton.querySelector("span:first-child").textContent = value ? "整理中…" : (WORKFLOW_STAGE_PRESENTATION[workflowStage]?.sendLabel ?? "開始對話");
  intentInput.disabled = locked;
  if (conversationPicker) conversationPicker.disabled = locked;
  if (newConversationButton) newConversationButton.disabled = locked;
  if (renameConversationButton) renameConversationButton.disabled = locked;
  if (managePlanMemoryButton) managePlanMemoryButton.disabled = locked;
  for (const control of document.querySelectorAll(".sidebar-plan-button, .sidebar-conversation-button, .sidebar-conversation-menu__action")) {
    control.disabled = locked;
  }
  for (const control of advisorWorkflowButtons) control.disabled = locked;
  updateWorkflowStagePresentation();
}

setBusy(false);

function updateRunRecoveryStatus(title, detail, { hidden = false } = {}) {
  if (!runRecoveryStatus) return;
  runRecoveryStatus.hidden = hidden;
  if (runRecoveryTitle) runRecoveryTitle.textContent = title;
  if (runRecoveryDetail) runRecoveryDetail.textContent = detail;
}

function updateRecoveredRunProgress(runEvent, { sameConversation, thinking }) {
  let detail = null;
  if (runEvent.type === "thinking-summary" && typeof runEvent.text === "string") detail = runEvent.text;
  if (runEvent.type === "tool-status" && runEvent.status === "running" && typeof runEvent.title === "string") {
    detail = runEvent.title + "…";
  }
  if (!detail) return;
  updateRunRecoveryStatus("理財助手正在背景整理", detail);
  const summary = thinking?.querySelector(".message-content p");
  if (sameConversation && summary) summary.textContent = detail;
}

function renderRecoveredRunResult(result, recovered = {}) {
  const toolResults = result?.toolResults ?? [];
  const formPatch = result?.formPatch ?? toolResults.findLast((item) => item.capabilityId === "intake.update_session_draft")?.result;
  const monthlyCashflowForm = result?.monthlyCashflowForm ?? recovered.monthlyCashflowForm ?? toolResults.findLast((item) => item.result?.type === "monthly-cashflow-form")?.result;
  const actualObservationForm = result?.actualObservationForm ?? recovered.actualObservationForm;
  const analysisExplanation = result?.analysisExplanation ?? recovered.analysisExplanation ?? toolResults.findLast((item) => item.result?.type === "financial-analysis")?.result;
  const chartPresentation = result?.chartPresentation ?? recovered.chartPresentation ?? toolResults.findLast((item) => item.result?.type === "chart-presentation")?.result;
  const budgetCoverage = result?.budgetCoverage ?? recovered.budgetCoverage ?? toolResults.findLast((item) => item.result?.type === "budget-coverage")?.result;
  const financialToolkitResult = toolResults.findLast((item) => item.result?.type === "toolkit-analysis")?.result;
  if (result?.form) {
    currentForm = result.form;
    renderForm(result.form, result.prefill ?? result.form.prefill ?? {}, null, null, null);
  } else if (formPatch?.form) {
    currentForm = formPatch.form;
    renderForm(formPatch.form, formPatch.prefill ?? {}, formPatch.values ?? [], null, null);
  } else if (monthlyCashflowForm) {
    workspaceTools.openMonthlyCashflowForm(monthlyCashflowForm);
  } else if (actualObservationForm) {
    workspaceTools.openActualForm({ action: result.actualObservationAction ?? "record" });
  } else if (analysisExplanation) {
    renderAnalysisExplanation(analysisExplanation.explanation ?? analysisExplanation);
  } else if (chartPresentation) {
    renderChartPresentation(chartPresentation.presentation ?? chartPresentation);
  } else if (budgetCoverage) {
    renderBudgetCoverage(budgetCoverage.coverage ?? budgetCoverage);
  } else if (financialToolkitResult) {
    renderPlatformCapabilityResult(financialToolkitResult);
  } else if (result?.capabilityResult) {
    renderPlatformCapabilityResult(result.capabilityResult);
  }
  const stageFromResults = workflowStageFromResults(toolResults);
  if (stageFromResults) setWorkflowStage(stageFromResults);
}

async function finishRecoveredRun(run, thinking, sameConversation) {
  let terminal = null;
  let expired = false;
  const recovered = {};
  const onEvent = (runEvent) => {
    updateRecoveredRunProgress(runEvent, { sameConversation, thinking });
    if (runEvent.type === "monthly-cashflow-form") recovered.monthlyCashflowForm = { recordKind: runEvent.recordKind, month: runEvent.month };
    else if (runEvent.type === "actual-observation-form") recovered.actualObservationForm = true;
    else if (runEvent.type === "analysis-explanation") recovered.analysisExplanation = runEvent.explanation;
    else if (runEvent.type === "chart-presentation") recovered.chartPresentation = runEvent.presentation;
    else if (runEvent.type === "budget-coverage") recovered.budgetCoverage = runEvent.coverage;
  };
  while (!terminal && !expired) {
    try {
      terminal = await consumeRunEvents(run.runId, onEvent);
    } catch (error) {
      let active;
      try {
        active = (await api("/api/runs/active")).run;
      } catch {
        updateRunRecoveryStatus("整理工作仍在背景進行", "目前連線中斷；我會繼續嘗試接回進度。頁面可以保持開啟。 ");
        await new Promise((resolve) => window.setTimeout(resolve, 3500));
        continue;
      }
      if (active?.runId === run.runId) {
        updateRunRecoveryStatus("整理工作仍在背景進行", "進度連線中斷；我會自動重新連線並在完成後載入結果。 ");
        await new Promise((resolve) => window.setTimeout(resolve, 2500));
        continue;
      }
      try {
        terminal = await consumeRunEvents(run.runId, onEvent);
      } catch {
        expired = true;
        updateRunRecoveryStatus("背景整理已結束", "進度記錄已過期，正在重新載入目前對話和財務資料。 ");
      }
    }
  }

  try {
    const samePlan = !run.metadata?.planId || run.metadata.planId === pagePlanId;
    if (samePlan) {
      await refreshConversationWorkspace();
      if (terminal?.type === "result" && sameConversation) {
        renderRecoveredRunResult(terminal.result, recovered);
        showToast("背景整理已完成，對話和財務資料已更新。", false);
      } else if ((terminal?.type === "error" || terminal?.type === "cancelled") && sameConversation) {
        const conversation = await api("/api/conversation");
        const turnId = run.metadata?.conversationTurnId;
        const hasReply = turnId && conversation.messages?.some((message) => message.role === "assistant" && message.turnId === turnId);
        if (turnId && !hasReply) {
          activeConversationTurnId = turnId;
          appendCurrentTurnAssistant(terminal.message || "本次整理未能完成；你可以查看資料後再試。 ");
        }
        showToast(terminal.message || "背景整理未能完成。", true);
      } else if (!terminal || terminal.type === "result") {
        showToast("背景整理已結束，對話和財務資料已重新載入。", false);
      } else if (terminal.type === "error" || terminal.type === "cancelled") {
        showToast(terminal.message || "背景整理未能完成。", true);
      }
    } else {
      showToast("背景整理已結束；目前對話和計劃資料已更新。", false);
    }
  } catch (error) {
    showToast("背景整理已結束，但畫面未能更新：「" + error.message + "」。請重新載入頁面。", true);
  } finally {
    clearStoredActiveRunId(run.runId);
    thinking?.remove();
    activeRunController = null;
    activeRunId = null;
    activeConversationTurnId = null;
    setBusy(false);
    updateRunRecoveryStatus("", "", { hidden: true });
  }
}

async function recoverActiveRun() {
  let run = null;
  try {
    run = (await api("/api/runs/active")).run;
  } catch (error) {
    if (error.status !== 404) showToast("暫時未能檢查背景整理狀態：「" + error.message + "」。", true);
  }
  if (!run) {
    const storedRunId = readStoredActiveRunId();
    if (storedRunId) {
      run = {
        runId: storedRunId,
        status: "running",
        cancellable: true,
        metadata: { planId: pagePlanId, conversationId: activeConversationId }
      };
    }
  }
  recoveryCheckPending = false;
  if (!run) {
    setBusy(false);
    return;
  }

  activeRunId = run.runId;
  activeConversationTurnId = run.metadata?.conversationTurnId ?? null;
  const sameConversation = !run.metadata?.conversationId || run.metadata.conversationId === activeConversationId;
  const thinking = sameConversation ? addThinkingMessage() : null;
  setBusy(true);
  cancelButton.hidden = !run.cancellable;
  cancelButton.disabled = !run.cancellable;
  updateRunRecoveryStatus(
    sameConversation ? "已接回背景整理" : "計劃中另一項整理仍在進行",
    sameConversation
      ? "助手仍在整理；完成後會自動更新對話和財務資料。可以留在這個頁面等候。"
      : "目前對話的整理仍在背景進行；完成前暫時不能切換計劃或對話。"
  );
  void finishRecoveredRun(run, thinking, sameConversation);
}

function showToast(message, isError) {
  const toast = element("div", isError ? "toast error" : "toast", message);
  toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 4200);
}

function conversationTimeLabel(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("zh-HK", { dateStyle: "short", timeStyle: "short" }).format(date);
}

function persistConversationAssistant(text, { turnId = null } = {}) {
  const operation = conversationWriteQueue.then(() => api("/api/conversation/messages", {
    content: text,
    turnId
  }));
  conversationWriteQueue = operation.catch((error) => {
    showToast("對話暫時未能記錄：" + error.message, true);
  });
  return conversationWriteQueue;
}

async function flushConversationWrites() {
  await conversationWriteQueue;
}

function renderOperationAudit(audit) {
  const details=element("details","advisor-audit");
  details.append(element("summary","","查看本輪資料核對"));
  const states=new Map([["amount-correlated","金額與本輪操作相符"],["source-conflict","歸屬、分類、用途或月份可能不符"],
    ["existing-value-only","已有同額記錄"],["unmatched","未對應到本輪操作"],["ambiguous","有多個可能對應"]]);
  const list=element("ol","");
  for(const observation of audit.observations) {
    const entry=audit.entries.find(e=>e.id===observation.entityId);
    const state=entry?.status==="pending" ? "已放入待整理清單" : states.get(observation.status);
    list.append(element("li","",state || "未能核對"));
  }
  if(list.childElementCount) details.append(list);
  if(audit.comparisons.length) {
    const count=audit.comparisons.filter(c=>c.status!=="not_comparable").length;
    details.append(element("p","",`可比較預算與實際的項目　${count} / ${audit.comparisons.length}`));
  }
  details.append(element("p","","這是回覆當時的核對紀錄。最新資料請查看 Canvas。"));
  const refs=element("details","");
  refs.append(element("summary","","版本與回條"));
  refs.append(element("p","",audit.revisionAfter ?? "當時沒有版本記錄"));
  for(const entry of audit.entries) refs.append(element("p","",entry.id+" · "+entry.receiptId));
  for(const comparison of audit.comparisons) refs.append(element("p","",comparison.recordIds.join(" · ")));
  for(const allocation of audit.allocations??[]) refs.append(element("p","","預算分配 "+allocation.version+" · "+allocation.recordIds.join(" · ")));
  details.append(refs);
  return details;
}

function attachQuestion(session) {
  const form = questionCard(session, async payload => {
    if (pending || recoveryCheckPending) throw new Error("請等目前回合完成再回答。");
    if (payload.planId !== pagePlanId || payload.conversationId !== activeConversationId) {
      throw new Error("對話已切換，請重新載入。");
    }
    if (!payload.action && !pickerReady) throw new Error("請先選擇可用的 AI 模型。");
    let result;
    setBusy(true);
    try {
      await flushConversationWrites();
      result = await api("/api/questions/respond", payload);
    } catch (error) {
      if (error.status === 409) {
        showToast(error.message, true);
        await loadConversation();
        return;
      }
      throw error;
    } finally {
      setBusy(false);
    }
    if (result.replayed) {
      await loadConversation();
      return;
    }
    const replacement = attachQuestion({...result.session, resume:null});
    form.replaceWith(replacement);
    if (result.turnId) await sendIntent(result.userText, result.turnId);
    if (replacement.isConnected && result.session.status === "partial") {
      replacement.querySelector("input")?.focus();
    } else intentInput.focus();
  });
  if (session.resume && !session.stale && session.status !== "cancelled") {
    const resume = element("button", "ns-button ns-button--secondary ns-button--compact", "繼續處理上次回答");
    resume.type = "button";
    resume.addEventListener("click", async () => {
      if (pending || recoveryCheckPending || session.conversationId !== activeConversationId || session.planId !== pagePlanId) return;
      resume.disabled = true;
      try {
        await sendIntent(session.resume.userText, session.resume.turnId, true);
        await loadConversation();
      } finally { resume.disabled = false; }
    });
    form.prepend(resume);
  }
  return form;
}

function appendMessage(role, text, options = {}) {
  const item = element("article", role === "user" ? "message user-message" : "message assistant-message");
  const timeLabel = conversationTimeLabel(options.createdAt);
  if (role === "user") {
    const content = element("div", "message-content");
    const meta = element("div", "message-meta");
    meta.append(element("strong", "", "你"), element("span", "", options.metaLabel || "本次對話"));
    if (timeLabel) meta.append(element("time", "", timeLabel));
    content.append(meta, element("p", "", text));
    item.append(content, element("span", "user-avatar", "·"));
  } else {
    const avatar = element("div", "advisor-avatar");
    avatar.setAttribute("aria-hidden", "true");
    avatar.append(element("span", "avatar-star", "✳"));
    const content = element("div", "message-content");
    const meta = element("div", "message-meta");
  meta.append(element("strong", "", "理財助手"), element("span", "", timeLabel ? "對話紀錄" : advisorLabel()));
    if (timeLabel) meta.append(element("time", "", timeLabel));
    content.append(meta, element("p", "", text));
    if(options.questionSession) content.append(attachQuestion(options.questionSession));
    if(options.auditRecord) content.append(renderOperationAudit(options.auditRecord));
    if(options.auditUnavailable) content.append(element("small","","本輪核對紀錄暫時無法讀取。"));
    item.append(avatar, content);
  }
  messageList.append(item);
  messageList.scrollTop = messageList.scrollHeight;
  if (role === "assistant" && options.persist !== false) {
    void persistConversationAssistant(text, {
      turnId: options.turnId ?? null
    });
  }
  return item;
}

function sidebarDateLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  if (date.toDateString() === today.toDateString()) return "今日";
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "昨日";
  return new Intl.DateTimeFormat("zh-HK", { month: "numeric", day: "numeric" }).format(date);
}

function renderSidebarPlans() {
  if (!sidebarPlanList) return;
  const query = workspaceSearch?.value.trim().toLocaleLowerCase("zh-HK") ?? "";
  const activePlanId = workspacePlans.find((plan) => plan.isActive)?.planId;
  const plans = workspacePlans
    .filter((plan) => plan.planId !== activePlanId)
    .filter((plan) => !query || plan.displayName.toLocaleLowerCase("zh-HK").includes(query))
    .sort((left, right) => (right.updatedAt ?? right.createdAt).localeCompare(left.updatedAt ?? left.createdAt));
  const visible = query ? plans : plans.slice(0, 3);
  sidebarPlanList.replaceChildren();
  for (const plan of visible) {
    const button = element("button", "sidebar-plan-button", null);
    button.type = "button";
    button.disabled = pending || recoveryCheckPending;
    button.setAttribute("aria-current", "false");
    const marker = element("span", "", "▦");
    marker.setAttribute("aria-hidden", "true");
    const name = element("strong", "", plan.displayName);
    button.append(marker, name);
    button.addEventListener("click", () => activateSidebarPlan(plan.planId, button));
    sidebarPlanList.append(button);
  }
  if (!visible.length) {
    sidebarPlanList.append(element("p", "sidebar-empty", query ? "沒有其他符合的計劃。" : "目前只有這個計劃。"));
  }
  const allPlansLink = document.querySelector("#sidebar-all-plans");
  if (allPlansLink) {
    allPlansLink.textContent = query
      ? "在所有計劃中搜尋"
      : "查看所有計劃" + (workspacePlans.length > 3 ? " · " + workspacePlans.length : "");
    allPlansLink.href = query ? "/plans?search=" + encodeURIComponent(workspaceSearch.value.trim()) : "/plans";
  }
}

async function loadWorkspacePlans() {
  if (!sidebarPlanList) return;
  try {
    const result = await api("/api/plans");
    workspacePlans = Array.isArray(result.plans) ? result.plans : [];
    const active = workspacePlans.find((plan) => plan.planId === result.activePlanId) ?? workspacePlans.find((plan) => plan.isActive);
    if (active) {
      if (activePlanName) activePlanName.textContent = active.displayName;
      if (sidebarCurrentPlanName) sidebarCurrentPlanName.textContent = active.displayName;
    }
    renderSidebarPlans();
  } catch (error) {
    sidebarPlanList.replaceChildren(element("p", "sidebar-empty", "計劃列表暫時未能載入。"));
    showToast("計劃列表暫時未能載入：" + error.message, true);
  }
}

async function activateSidebarPlan(planId, button) {
  if (!button || button.disabled) return;
  button.disabled = true;
  const previous = button.querySelector("strong")?.textContent ?? "計劃";
  if (button.querySelector("strong")) button.querySelector("strong").textContent = "正在切換…";
  try {
    await api("/api/plans/" + encodeURIComponent(planId) + "/activate", {});
    window.location.assign("/");
  } catch (error) {
    button.disabled = false;
    if (button.querySelector("strong")) button.querySelector("strong").textContent = previous;
    showToast(error.message, true);
  }
}

function renderSidebarConversations() {
  if (!sidebarConversationList) return;
  const query = workspaceSearch?.value.trim().toLocaleLowerCase("zh-HK") ?? "";
  const sorted = [...conversationRecords]
    .sort((left, right) => (right.updatedAt ?? right.createdAt).localeCompare(left.updatedAt ?? left.createdAt))
    .filter((conversation) => !query || conversation.title.toLocaleLowerCase("zh-HK").includes(query));
  const matches = sorted.filter((conversation) => !conversation.archivedAt);
  const archived = sorted.filter((conversation) => conversation.archivedAt);
  const visible = query || showAllConversations ? matches : matches.slice(0, 3);
  sidebarConversationList.replaceChildren();
  for (const conversation of visible) {
    sidebarConversationList.append(renderSidebarConversationRow(conversation));
  }
  if (!matches.length) {
    sidebarConversationList.append(element("p", "sidebar-empty", query
      ? (archived.length ? "沒有符合的未封存對話；請查看已封存項目。" : "沒有符合的對話。")
      : "尚未有對話。開始新對話即可接續整理。"));
  }
  if (archived.length) {
    const archive = document.createElement("details");
    archive.className = "sidebar-archived-conversations";
    archive.open = Boolean(query);
    archive.append(element("summary", "", "已封存 · " + String(archived.length)));
    const archiveList = element("div", "sidebar-archived-list");
    for (const conversation of archived) archiveList.append(renderSidebarConversationRow(conversation, { archived: true }));
    archive.append(archiveList);
    sidebarConversationList.append(archive);
  }
  if (conversationHistoryToggle) {
    conversationHistoryToggle.hidden = query.length > 0 || matches.length <= 3;
    conversationHistoryToggle.textContent = showAllConversations ? "收起" : "查看全部";
    conversationHistoryToggle.setAttribute("aria-expanded", String(showAllConversations));
  }
}

function renderSidebarConversationRow(conversation, { archived = false } = {}) {
  const row = element("div", "sidebar-conversation-row");
  if (archived) {
    const label = element("div", "sidebar-archived-conversation-label");
    label.append(element("span", "", "◌"), element("strong", "", conversation.title), element("small", "", "已封存"));
    row.append(label);
  } else {
    const button = element("button", "sidebar-conversation-button", null);
    button.type = "button";
    button.disabled = pending || recoveryCheckPending;
    button.setAttribute("aria-current", conversation.conversationId === activeConversationId ? "page" : "false");
    const mark = element("span", "", "◌");
    mark.setAttribute("aria-hidden", "true");
    button.append(mark, element("strong", "", conversation.title), element("small", "", sidebarDateLabel(conversation.updatedAt)));
    button.addEventListener("click", () => activateSidebarConversation(conversation.conversationId, button));
    row.append(button);
  }

  const menu = document.createElement("details");
  menu.className = "sidebar-conversation-menu";
  const menuToggle = element("summary", "", "⋮");
  menuToggle.setAttribute("aria-label", "對話選項：" + conversation.title);
  menu.append(menuToggle);
  const actions = element("div", "sidebar-conversation-menu__actions");
  const addAction = (label, action, variant = "quiet") => {
    const button = element("button", "sidebar-conversation-menu__action sidebar-conversation-menu__action--" + variant, label);
    button.type = "button";
    button.disabled = pending || recoveryCheckPending;
    button.addEventListener("click", () => {
      menu.open = false;
      void updateConversationLifecycle(conversation, action, button);
    });
    actions.append(button);
  };
  if (archived) addAction("還原對話", "restore", "quiet");
  else addAction("封存對話", "archive", "quiet");
  addAction("永久刪除", "delete", "danger");
  menu.append(actions);
  menu.addEventListener("toggle", () => {
    row.classList.toggle("has-open-menu", menu.open);
    if (!menu.open) {
      menu.classList.remove("is-open-up");
      return;
    }
    requestAnimationFrame(() => {
      if (!menu.isConnected || !menu.open) return;
      const listBounds = sidebarConversationList.getBoundingClientRect();
      const rowBounds = row.getBoundingClientRect();
      const menuBounds = actions.getBoundingClientRect();
      const spaceAbove = rowBounds.top - listBounds.top;
      const spaceBelow = listBounds.bottom - rowBounds.bottom;
      const shouldOpenUp = rowBounds.bottom + menuBounds.height + 6 > listBounds.bottom && spaceAbove > spaceBelow;
      menu.classList.toggle("is-open-up", shouldOpenUp);
    });
  });
  row.append(menu);
  return row;
}

async function updateConversationLifecycle(conversation, action, button) {
  if (action === "delete" && !window.confirm(
    "永久刪除「" + conversation.title + "」的本機對話逐字稿？此操作無法復原。\n\n只會刪除這段本機對話內容；已記錄的財務資料、目標、計劃記憶、回訪摘要和行動記錄會保留。回訪仍可能保留這段對話的識別引用。"
  )) return;
  button.disabled = true;
  const activeBefore = activeConversationId;
  try {
    const result = await api(
      "/api/conversations/" + encodeURIComponent(conversation.conversationId) + "/" + action,
      action === "delete" ? { confirmed: true } : {}
    );
    activeConversationId = result.activeConversationId ?? activeConversationId;
    if (activeConversationId !== activeBefore) await refreshConversationWorkspace();
    else await loadConversationList();
    showToast(action === "archive" ? "對話已封存，可在「已封存」中還原。"
      : action === "restore" ? "已還原對話。"
        : "本機對話逐字稿已永久刪除；計劃資料和回訪記錄已保留。", false);
  } catch (error) {
    button.disabled = false;
    showToast(error.message, true);
  }
}

async function activateSidebarConversation(targetId, button) {
  if (!targetId || targetId === activeConversationId || button?.disabled) return;
  if (button) button.disabled = true;
  try {
    const result = await api("/api/conversations/" + encodeURIComponent(targetId) + "/activate", {});
    activeConversationId = result.activeConversationId ?? targetId;
    await refreshConversationWorkspace();
    if (window.matchMedia("(max-width: 680px)").matches) setSidebarOpen(false);
  } catch (error) {
    showToast(error.message, true);
  } finally {
    if (button) button.disabled = false;
  }
}

async function loadConversationList() {
  const result = await api("/api/conversations");
  if (typeof result.activeConversationId === "string") activeConversationId = result.activeConversationId;
  conversationRecords = result.conversations ?? [];
  if (conversationPicker) {
    conversationPicker.replaceChildren();
    for (const conversation of conversationRecords.filter((item) => !item.archivedAt)) {
      const option = document.createElement("option");
      option.value = conversation.conversationId;
      option.textContent = conversation.title + (conversation.messageCount ? " · " + conversation.messageCount : "");
      conversationPicker.append(option);
    }
    conversationPicker.value = activeConversationId ?? result.activeConversationId ?? "";
  }
  const current = conversationRecords.find((item) => item.conversationId === activeConversationId);
  const title = current?.title ?? "新對話";
  if (activeConversationName) activeConversationName.textContent = title;
  if (conversationHeading) conversationHeading.textContent = title;
  renderSidebarConversations();
}

function emptyConversationWelcome(snapshot) {
  const planning = snapshot?.planning ?? {};
  const goals = planning.goals ?? [];
  const reviews = planning.reviewSessions ?? [];
  const completedReviews = reviews
    .filter((review) => review.status === "completed")
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
  const openReviews = reviews
    .filter((review) => review.status === "open")
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt));
  const hasSavedPlanContext = (snapshot?.plan?.revisionNumber ?? 0) > 0 ||
    Object.keys(snapshot?.facts ?? {}).length > 0 ||
    (planning.financialFacts ?? []).some((fact) => fact.status === "saved") ||
    (planning.financialItems ?? []).length > 0 ||
    (snapshot?.actualObservations ?? []).length > 0 ||
    completedReviews.length > 0 || goals.length > 0;
  const currentStatePrompt = "我想先整理目前財務現況。請先查看已記錄資料，再逐步了解每月收入、實際開支、預算、資產、負債和家庭責任；保留各自的金額和用途，不要把預算當成實際，也不要把未提供的資料當成零。清楚提供的資料請直接記錄，之後需要更改時我會告訴你。每次整理一個相關部分，不要一次列出完整清單。";
  const goalPrompt = "我有一個財務目標想規劃。請先了解目標，再查看已保存資料，逐步了解與它相關的目前財務狀況，釐清後才作個人化分析；確認前不要保存新目標。";
  const newTopicPrompt = "我最近有件事想和你談談，請先聽我說，不要預設我的目標。";
  const noDirectionPrompt = "我還未有清晰方向，想先了解目前財務現況。請先查看已保存資料，再從每月收入和主要開支開始帶我逐步整理。";

  if (!hasSavedPlanContext) {
    return {
      greeting: "你好。開始財務規劃前，我會先陪你了解目前狀況：每月收入、近期實際開支、現有預算、資產、負債和家庭責任，再一起看目標和安排。你提供的現況資料會記錄到計劃中，之後可隨時修改或移除。不用一次答完，我們可以逐步整理。你想先從每月收入和主要開支開始，還是先說最近最想處理的事？",
      prompts: [
        { label: "先整理財務現況", prompt: currentStatePrompt },
        { label: "我有個目標", prompt: goalPrompt },
        { label: "我還未有方向", prompt: noDirectionPrompt }
      ]
    };
  }

  if (openReviews.length) {
    return {
      greeting: "這份計劃有尚未完成的檢視。你可以接續檢視、看看已確認的目標，或開始一個新話題。",
      prompts: [
        { label: "接續未完成檢視", prompt: "我想接續之前未完成的財務檢視，先回顧已確認和待釐清的內容，再問我最近有甚麼變化。" },
        { label: goals.length ? "看看目前目標" : "先看財務現況", prompt: goals.length ? "我想回顧目前已保存的目標，先列出來讓我選一個；暫時不要修改。" : currentStatePrompt },
        { label: "開始新話題", prompt: newTopicPrompt }
      ]
    };
  }

  if (completedReviews.length) {
    return {
      greeting: "這份計劃已有一些資料。你可以回顧上次檢視、看看目標有沒有變，或談最近在意的事。",
      prompts: [
        { label: "回顧上次檢視", prompt: "我想回顧上一次財務檢視，先整理當時確認的重點和接受的行動，再問我最近有甚麼變化。" },
        { label: goals.length ? "看看目前目標" : "先看財務現況", prompt: goals.length ? "我想回顧目前已保存的目標，先列出來讓我選一個；暫時不要修改。" : currentStatePrompt },
        { label: "開始新話題", prompt: newTopicPrompt }
      ]
    };
  }

  return {
    greeting: "這份計劃已有一些已記錄資料，不用重頭整理。你可以先看財務現況、整理一個目標，或談最近在意的事。",
    prompts: [
      { label: "先看財務現況", prompt: currentStatePrompt },
      { label: "整理一個目標", prompt: goalPrompt },
      { label: "開始新話題", prompt: newTopicPrompt }
    ]
  };
}

function renderEmptyConversationWelcome(snapshot) {
  const welcome = emptyConversationWelcome(snapshot);
  const message = appendMessage("assistant", welcome.greeting, { persist: false });
  message.classList.add("opening-message");
  const promptButtons = [...examplePrompts.querySelectorAll("[data-prompt]")];
  welcome.prompts.forEach((prompt, index) => {
    const button = promptButtons[index];
    if (!button) return;
    button.dataset.prompt = prompt.prompt;
    button.setAttribute("aria-label", prompt.label);
    const labelNode = [...button.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    if (labelNode) labelNode.textContent = prompt.label;
  });
  examplePrompts.hidden = false;
}

async function loadConversation(snapshot = latestSnapshot) {
  const conversation = await api("/api/conversation");
  const audits = new Map((conversation.operationAudits ?? []).map(row=>[row.assistantMessageId,row]));
  if (conversation.auditUnavailable) showToast("部分核對紀錄未能讀取，對話內容仍然保留。",true);
  activeConversationId = conversation.conversationId;
  const messages = conversation.messages;
  if (conversationPicker) conversationPicker.value = activeConversationId;
  if (!Array.isArray(messages)) return;
  restoreWorkflowStage({ isEmptyConversation: messages.length === 0 });
  messageList.replaceChildren();
  if (messages.length === 0) {
    renderEmptyConversationWelcome(snapshot);
    return;
  }
  const answeredTurns = new Set(messages
    .filter((message) => message.role === "assistant" && message.turnId)
    .map((message) => message.turnId));
  messageList.replaceChildren();
  for (const message of messages) {
    appendMessage(message.role, message.content, {
      persist: false,
      auditRecord: audits.get(message.messageId),
      questionSession: message.questionSession,
      createdAt: message.createdAt,
      metaLabel: message.role === "user" && message.turnId && !answeredTurns.has(message.turnId) ? "未收到回覆" : undefined
    });
  }
  examplePrompts.hidden = true;
  messageList.scrollTop = messageList.scrollHeight;
}

async function refreshConversationWorkspace() {
  currentForm = null;
  currentIntent = "";
  sessionNotes = [];
  sessionDraftSummary = null;
  activeConversationTurnId = null;
  canvasContent.replaceChildren();
  latestSnapshot = await api("/api/state");
  await loadConversation(latestSnapshot);
  await loadConversationList();
  renderSavedState(latestSnapshot);
  const [notesResult, draftResult] = await Promise.all([api("/api/session-notes"), api("/api/session-draft")]);
  sessionNotes = notesResult.notes ?? [];
  sessionDraftSummary = draftResult.summary ?? null;
  renderSessionNotes();
  renderSessionDraftCard(sessionDraftSummary);
}

const CANVAS_VIEW_TITLES = {
  summary: "計劃摘要",
  goals: "目標",
  data: "財務資料",
  reviews: "回訪",
  projections: "未來影響"
};
const GOAL_CATEGORY_LABELS = {
  housing: "住屋安排", education: "教育安排", retirement: "退休生活", career: "工作與收入變化",
  caregiving: "照顧安排", emergency_reserve: "短期資金緩衝", debt_reduction: "借貸與還款", other: "其他方向", unclassified: "尚未分類"
};
const GOAL_STATUS_LABELS = { active: "進行中", paused: "暫停", completed: "已完成", abandoned: "已放棄" };
const REVIEW_KIND_LABELS = {
  initial_planning: "首次規劃", periodic_review: "定期檢視", life_event: "生活變化檢視",
  goal_review: "目標檢視", data_update: "資料更新檢視"
};
const REVIEW_STATUS_LABELS = { open: "進行中", completed: "已完成", cancelled: "已取消" };
const ACTION_STATUS_LABELS = { open: "未開始", in_progress: "進行中", completed: "已完成", deferred: "稍後處理", cancelled: "已取消" };
const FINANCIAL_KIND_LABELS = { asset: "資產", liability: "負債", income: "收入", expense: "支出" };
const FINANCIAL_CATEGORY_LABELS = {
  cash: "現金", deposit: "存款", investment: "投資資產", property: "物業", pension: "退休資產",
  mortgage: "按揭", loan: "貸款", credit_card: "信用卡欠款", other: "其他", unclassified: "尚未分類",
  salary: "薪金", self_employment: "自僱收入", rental: "租金收入", benefits: "福利或津貼",
  housing: "住屋開支", food: "生活開支", transport: "交通開支", healthcare: "醫療開支", education: "教育開支"
};

function formattedDate(value, options = { dateStyle: "medium" }) {
  if (!value) return "日期未記錄";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat("zh-HK", options).format(date);
}

function formatMinorCurrency(amountMinor, currency = "HKD") {
  if (amountMinor === null || amountMinor === undefined || !/^-?\d+$/u.test(String(amountMinor))) return "金額未知";
  const digits = new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits;
  const scale = 10n ** BigInt(digits);
  const minor = BigInt(amountMinor);
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = absolute / scale;
  const fraction = digits ? "." + (absolute % scale).toString().padStart(digits, "0") : "";
  const formattedWhole = new Intl.NumberFormat("en-HK", { maximumFractionDigits: 0 }).format(whole);
  const symbol = new Intl.NumberFormat("zh-HK", { style: "currency", currency }).formatToParts(0).find((part) => part.type === "currency")?.value ?? currency;
  return (negative ? "−" : "") + symbol + formattedWhole + fraction;
}

function recordTag(label, state = "unknown") {
  const tag = element("span", "record-tag", label);
  tag.dataset.state = state;
  return tag;
}

function recordHeading(title, description, count = null) {
  const header = element("header", "record-view-heading", null);
  const copy = element("div", "", null);
  copy.append(element("h3", "", title), element("p", "", description));
  header.append(copy);
  if (count !== null) header.append(element("span", "record-count", String(count)));
  return header;
}

function recordEmpty(title, description, prompt) {
  const section = element("section", "record-empty", null);
  section.append(element("h4", "", title), element("p", "", description));
  if (prompt) {
    const button = element("button", "ns-button ns-button--secondary", "和策劃師一起整理");
    button.type = "button";
    button.addEventListener("click", () => queueAdvisorPrompt(prompt));
    section.append(button);
  }
  return section;
}

function recordCard(title, body, meta = [], tags = []) {
  const card = element("article", "record-card", null);
  const top = element("div", "record-card-topline", null);
  top.append(element("h4", "", title));
  if (tags.length) {
    const tagWrap = element("div", "", null);
    for (const tag of tags) tagWrap.append(tag);
    top.append(tagWrap);
  }
  card.append(top);
  if (body) card.append(element("p", "", body));
  if (meta.length) {
    const metadata = element("div", "record-card-meta", null);
    for (const text of meta.filter(Boolean)) metadata.append(element("span", "", text));
    card.append(metadata);
  }
  return card;
}

function queueAdvisorPrompt(prompt) {
  if (!intentInput || pending) return;
  intentInput.value = prompt;
  intentInput.style.height = "auto";
  intentInput.style.height = Math.min(intentInput.scrollHeight, 150) + "px";
  void setCanvasView("summary", { refresh: false });
  intentInput.focus();
}

function setCanvasOpen(open) {
  if (!workspaceShell) return;
  workspaceShell.dataset.canvasOpen = String(open);
  if (canvasToggle) {
    canvasToggle.setAttribute("aria-expanded", String(open));
    canvasToggle.setAttribute("aria-label", open ? "關閉 Canvas" : "開啟 Canvas");
  }
  if (open && window.matchMedia("(max-width: 1380px)").matches) {
    workspaceScrim?.removeAttribute("hidden");
  } else if (!workspaceShell.dataset.sidebarOpen || workspaceShell.dataset.sidebarOpen !== "true") {
    workspaceScrim?.setAttribute("hidden", "");
  }
}

function setSidebarOpen(open) {
  if (!workspaceShell) return;
  workspaceShell.dataset.sidebarOpen = String(open);
  if (sidebarToggle) sidebarToggle.setAttribute("aria-expanded", String(open));
  if (open) workspaceScrim?.removeAttribute("hidden");
  else if (!workspaceShell.dataset.canvasOpen || workspaceShell.dataset.canvasOpen !== "true" || !window.matchMedia("(max-width: 1380px)").matches) {
    workspaceScrim?.setAttribute("hidden", "");
  }
}

let usingWideCanvasLayout = window.matchMedia("(min-width: 1381px)").matches;
setCanvasOpen(usingWideCanvasLayout);
window.addEventListener("resize", () => {
  const isWideCanvasLayout = window.matchMedia("(min-width: 1381px)").matches;
  if (isWideCanvasLayout === usingWideCanvasLayout) return;
  usingWideCanvasLayout = isWideCanvasLayout;
  setCanvasOpen(isWideCanvasLayout);
  if (isWideCanvasLayout) setSidebarOpen(false);
});

function queueReviewStatusChange(item, nextStatus, button) {
  const currentLabel = ACTION_STATUS_LABELS[item.status] ?? item.status;
  const nextLabel = ACTION_STATUS_LABELS[nextStatus] ?? nextStatus;
  if (!window.confirm("把「" + item.text + "」的狀態由「" + currentLabel + "」改為「" + nextLabel + "」？")) return;
  void (async () => {
    button.disabled = true;
    try {
      await api("/api/action-items/" + encodeURIComponent(item.actionItemId) + "/status", {
        status: nextStatus,
        expectedUpdatedAt: item.updatedAt,
        confirmed: true,
        idempotencyKey: "canvas-action-status:" + item.actionItemId + ":" + Date.now()
      });
      latestSnapshot = await api("/api/state");
      renderCanvasRecordView("reviews", latestSnapshot);
      showToast("已更新下一步狀態。", false);
    } catch (error) {
      showToast(error.message, true);
    } finally {
      button.disabled = false;
    }
  })();
}

function renderGoalView(snapshot) {
  const planning = snapshot?.planning ?? {};
  const revisions = new Map((planning.goalRevisions ?? []).map((revision) => [revision.goalRevisionId, revision]));
  const goals = (planning.goals ?? []).map((goal) => ({ ...goal, revision: revisions.get(goal.currentRevisionId) })).filter((goal) => goal.revision);
  canvasRecordView.append(recordHeading("目標", "已確認的方向 · 可有多個，也可以暫時沒有", goals.length));
  if (!goals.length) {
    const acknowledgedNone = snapshot?.plan?.goalDiscoveryState === "none_for_now";
    canvasRecordView.append(recordEmpty(
      acknowledgedNone ? "暫時沒有已保存目標" : "未有已確認目標",
      "可以先檢視財務現況，之後再決定是否整理目標。",
      "我想先檢視目前財務狀況，再慢慢探索適合我的方向。"
    ));
    return;
  }
  const list = element("div", "record-card-list", null);
  for (const goal of goals) {
    const revision = goal.revision;
    const period = revision.targetPeriod?.start || revision.targetPeriod?.end
      ? [revision.targetPeriod.start, revision.targetPeriod.end].filter(Boolean).join(" – ")
      : "時間未設定";
    const card = recordCard(
      revision.description,
      null,
      [],
      [
        recordTag(GOAL_STATUS_LABELS[revision.status] ?? revision.status, revision.status === "active" ? "active" : "unknown"),
        revision.category ? recordTag(GOAL_CATEGORY_LABELS[revision.category] ?? "其他方向", "category") : null
      ].filter(Boolean)
    );
    card.classList.add("goal-record-card");
    const meta = element("div", "record-card-meta");
    for (const text of [period, revision.priority && revision.priority !== "unset" ? "優先度：" + ({ essential: "必要", important: "重要", flexible: "可調整" }[revision.priority] ?? revision.priority) : ""].filter(Boolean)) {
      meta.append(element("span", "", text));
    }
    card.append(meta);
    const actions = element("div", "record-action-row", null);
    const discuss = element("button", "ns-button ns-button--quiet ns-button--compact", "檢視目標");
    discuss.type = "button";
    discuss.addEventListener("click", () => queueAdvisorPrompt("我想檢視這個目標：「" + revision.description + "」。請先說明目前保存的方向，再問我是否有新變化；未經我確認不要修改。"));
    actions.append(discuss);
    card.append(actions);
    list.append(card);
  }
  canvasRecordView.append(list);
  const add = element("div", "record-action-row", null);
  const newGoal = element("button", "ns-button ns-button--quiet", "整理另一個目標");
  newGoal.type = "button";
  newGoal.addEventListener("click", () => queueAdvisorPrompt("我想整理另一個可能的財務目標，請先了解並讓我確認後才保存。"));
  add.append(newGoal);
  canvasRecordView.append(add);
}

async function openCanvasWorkspaceAction(action) {
  await setCanvasView("summary", { refresh: false });
  await action();
}

function financialDataRow(label, value, status, state, metadata = [], options = {}) {
  const row = element("article", "financial-data-row");
  const head = element("div", "financial-data-row__head");
  head.append(element("h4", "", label), recordTag(status, state));
  row.append(head, element("strong", "financial-data-row__value", value));
  const visibleMeta = (options.visibleMeta ?? []).filter(Boolean);
  if (visibleMeta.length) {
    const summary = element("div", "financial-data-row__visible-meta");
    for (const item of visibleMeta) {
      const chip = element("span", "", typeof item === "string" ? item : item.label);
      if (typeof item === "object" && item.state) chip.dataset.state = item.state;
      summary.append(chip);
    }
    row.append(summary);
  }
  const detailsMeta = metadata.filter(Boolean);
  if (detailsMeta.length) {
    const details = document.createElement("details");
    details.className = "financial-data-row__details";
    details.append(element("summary", "", "資料細節"));
    const list = element("div", "financial-data-row__metadata");
    for (const item of detailsMeta) list.append(element("span", "", item));
    details.append(list);
    row.append(details);
  }
  return row;
}

function financialFactInputValue(fact) {
  if (fact.value === null || fact.value === undefined) return "";
  return fact.unit === "minor_currency_unit" ? inputFromCents(fact.value) : String(fact.value);
}

function parseFinancialFactInputValue(value, fact) {
  const normalized = value.trim();
  if (!normalized) throw new Error("請輸入新的數值；如要移除這筆資料，請使用「移除」按鈕。");
  if (fact.unit === "boolean") {
    if (!/^(?:true|false)$/u.test(normalized)) throw new Error("請選擇有效的資料狀態。");
    return normalized === "true";
  }
  if (fact.unit !== "minor_currency_unit") return normalized;
  const amount = normalized.replace(/,/gu, "");
  if (!/^-?(?:0|[1-9]\d*)(?:\.\d{1,2})?$/u.test(amount)) throw new Error("請輸入有效金額，最多兩位小數。");
  const negative = amount.startsWith("-");
  const [whole = "0", fraction = ""] = (negative ? amount.slice(1) : amount).split(".");
  const minor = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));
  return (negative ? -minor : minor).toString();
}

function financialFactWriteInput(fact, value) {
  return {
    fieldId: fact.fieldId,
    subjectId: fact.subjectId ?? null,
    financialItemId: fact.financialItemId ?? null,
    value,
    unit: fact.unit,
    currency: fact.currency ?? null,
    cadence: fact.cadence ?? null,
    temporalBasis: fact.temporalBasis,
    validFrom: fact.validFrom ?? null,
    validTo: fact.validTo ?? null,
    ownerId: fact.ownerId ?? null,
    payerId: fact.payerId ?? null
  };
}

function attachFinancialFactActions(row, fact, label) {
  row.classList.add("financial-data-row--editable");
  if (!row.querySelector(".financial-data-row__visible-meta")) row.classList.add("financial-data-row--no-visible-meta");
  const actions = element("div", "financial-data-row__actions");
  const edit = document.createElement("details");
  edit.className = "financial-data-row__edit";
  edit.append(element("summary", "", "更改資料"));
  const form = element("form", "financial-data-row__edit-form");
  const inputLabel = document.createElement("label");
  inputLabel.className = "ns-field__label";
  inputLabel.append(element("span", "", "新數值" + (fact.unit && fact.unit !== "minor_currency_unit" && fact.unit !== "boolean" ? "（" + fact.unit + "）" : "")));
  let valueInput;
  if (fact.unit === "boolean") {
    valueInput = document.createElement("select");
    valueInput.append(new Option("是", "true"), new Option("否", "false"));
    valueInput.value = String(fact.value);
  } else {
    valueInput = document.createElement("input");
    valueInput.type = "text";
    valueInput.inputMode = fact.unit === "minor_currency_unit" ? "decimal" : "text";
    valueInput.value = financialFactInputValue(fact);
    valueInput.placeholder = "輸入新的數值";
    valueInput.autocomplete = "off";
  }
  inputLabel.append(valueInput);
  const help = element("p", "financial-data-row__edit-help", "保存後會更新目前資料；歷史版本仍保留。其他未修改資料會照原樣保留。" );
  const save = element("button", "ns-button ns-button--secondary ns-button--compact", "保存更改");
  save.type = "submit";
  const error = element("p", "financial-data-row__edit-error", "");
  error.setAttribute("role", "status");
  form.append(inputLabel, help, save, error);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    save.disabled = true;
    error.textContent = "";
    try {
      const value = parseFinancialFactInputValue(valueInput.value, fact);
      const result = await api("/api/financial-facts/prepare", financialFactWriteInput(fact, value));
      if (!String(result?.type ?? "").startsWith("financial-fact-") || result.status !== "ok") {
        throw new Error("資料未能保存；請稍後再試。");
      }
      latestSnapshot = await api("/api/state");
      renderCanvasRecordView("data", latestSnapshot);
    } catch (failure) {
      error.textContent = failure.message || "資料未能保存；請稍後再試。";
      save.disabled = false;
    }
  });
  edit.append(form);

  const remove = element("button", "ns-button ns-button--quiet ns-button--compact", "移除");
  remove.type = "button";
  remove.setAttribute("aria-label", "移除「" + label + "」這筆目前資料");
  remove.addEventListener("click", async () => {
    const confirmed = window.confirm("要從目前計劃中移除「" + label + "」嗎？這筆資料會從目前有效資料中移除；舊版本及過往分析仍保留。" );
    if (!confirmed) return;
    remove.disabled = true;
    try {
      const candidate = await api("/api/financial-facts/retire/prepare", { factId: fact.factId });
      if (candidate?.type !== "financial-fact-retire-candidate" || !candidate.candidate?.draftId || !candidate.candidate?.confirmationToken) {
        throw new Error("未能準備移除操作；目前資料沒有更改。");
      }
      const result = await api("/api/financial-facts/retire/confirm", {
        draftId: candidate.candidate.draftId,
        confirmationToken: candidate.candidate.confirmationToken,
        confirmed: true
      });
      if (result?.type !== "financial-fact-retire" || result.status !== "ok") throw new Error("資料未能移除；請重新載入後再試。");
      latestSnapshot = await api("/api/state");
      renderCanvasRecordView("data", latestSnapshot);
    } catch (failure) {
      remove.disabled = false;
      window.alert(failure.message || "資料未能移除；請重新載入後再試。");
    }
  });
  actions.append(edit, remove);
  row.append(actions);
  return row;
}

function attachMonthlyCashflowActions(row, records, label) {
  const activeRecords = (records ?? []).filter((record) => record?.recordId);
  if (!activeRecords.length) return row;
  row.classList.add("financial-data-row--editable");
  const details = document.createElement("details");
  details.className = "financial-data-row__edit";
  details.append(element("summary", "", "更改或移除"));
  const actions = element("div", "financial-data-row__actions");
  for (const record of activeRecords) {
    const actionLabel = record.recordKind === "budget" ? "預算" : "實際";
    const edit = element("button", "ns-button ns-button--secondary ns-button--compact", "更改" + actionLabel);
    edit.type = "button";
    edit.addEventListener("click", () => {
      void openCanvasWorkspaceAction(() => workspaceTools.openMonthlyCashflowForm({ recordKind: record.recordKind, month: record.month }));
    });
    const remove = element("button", "ns-button ns-button--quiet ns-button--compact", "移除" + actionLabel);
    remove.type = "button";
    remove.setAttribute("aria-label", "移除「" + label + "」的" + actionLabel);
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        const result = await api("/api/cashflow/record/remove", {
          recordId: record.recordId,
          expectedRevisionId: latestSnapshot?.plan?.activeRevisionId,
          requestId: crypto.randomUUID()
        });
        if (result?.status !== "removed") throw new Error("資料未能移除；請重新載入後再試。");
        latestSnapshot = await api("/api/state");
        renderCanvasRecordView("data", latestSnapshot);
        showToast("已從目前資料移除「" + label + "」；舊版本仍保留。");
      } catch (failure) {
        remove.disabled = false;
        showToast(failure.message || "資料未能移除；請重新載入後再試。", true);
      }
    });
    actions.append(edit, remove);
  }
  details.append(actions);
  row.append(details);
  return row;
}

function attachPendingMonthlyExpenseActions(row, capture) {
  row.classList.add("financial-data-row--editable");
  const details = document.createElement("details");
  details.className = "financial-data-row__edit";
  details.append(element("summary", "", "更改或移除"));
  const form = element("form", "financial-data-row__edit-form");
  const labelInput = element("input", "ns-input", null);
  labelInput.value = capture.label;
  labelInput.maxLength = 120;
  labelInput.setAttribute("aria-label", "開支名稱");
  const amountInput = element("input", "ns-input", null);
  amountInput.type = "text";
  amountInput.inputMode = "decimal";
  amountInput.value = inputFromCents(capture.amountMinor);
  amountInput.setAttribute("aria-label", "開支金額");
  const currencyInput = element("input", "ns-input", null);
  currencyInput.value = capture.currency ?? "";
  currencyInput.maxLength = 3;
  currencyInput.placeholder = "幣別，例如 HKD";
  currencyInput.setAttribute("aria-label", "幣別；未知道可留空");
  const currencyHelp = element("p", "financial-data-row__edit-help", "幣別不確定時可以留空；這項資料仍不會納入收支計算。 ");
  const save = element("button", "ns-button ns-button--secondary ns-button--compact", "保存更改");
  save.type = "submit";
  const remove = element("button", "ns-button ns-button--quiet ns-button--compact", "移除");
  remove.type = "button";
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const currency = currencyInput.value.trim().toUpperCase() || null;
    if (currency !== null && !/^[A-Z]{3}$/u.test(currency)) {
      window.alert("幣別請使用三個英文字母，例如 HKD；未知道可留空。");
      return;
    }
    save.disabled = true;
    try {
      await api("/api/cashflow/pending/update", {
        captureId: capture.captureId,
        expectedVersion: capture.version,
        label: labelInput.value.trim(),
        amount: amountInput.value.trim(),
        currency
      });
      latestSnapshot = await api("/api/state");
      renderCanvasRecordView("data", latestSnapshot);
      showToast("已更新待整理開支。");
    } catch (failure) {
      if (failure.status === 409) {
        latestSnapshot = await api("/api/state").catch(() => latestSnapshot);
        renderCanvasRecordView("data", latestSnapshot);
      }
      save.disabled = false;
      showToast(failure.message || "待整理開支未能更新。", true);
    }
  });
  remove.addEventListener("click", async () => {
    remove.disabled = true;
    try {
      await api("/api/cashflow/pending/remove", { captureId: capture.captureId, expectedVersion: capture.version });
      latestSnapshot = await api("/api/state");
      renderCanvasRecordView("data", latestSnapshot);
      showToast("已移除這項待整理開支。");
    } catch (failure) {
      if (failure.status === 409) {
        latestSnapshot = await api("/api/state").catch(() => latestSnapshot);
        renderCanvasRecordView("data", latestSnapshot);
      }
      remove.disabled = false;
      showToast(failure.message || "待整理開支未能移除。", true);
    }
  });
  form.append(labelInput, amountInput, currencyInput, currencyHelp, save, remove);
  details.append(form);
  row.append(details);
  return row;
}

function renderFinancialDataView(snapshot) {
  const planning = snapshot?.planning ?? {};
  const facts = (planning.financialFacts ?? []).filter((fact) => fact.status === "saved");
  const monthlyCashflowRecords = (planning.monthlyCashflowRecords ?? []).filter((record) => record.status === "saved");
  const pendingMonthlyCashflowCaptures = (planning.pendingMonthlyCashflowCaptures ?? []).filter((capture) => capture.status === "pending");
  const items = planning.financialItems ?? [];
  const revisions = new Map((planning.financialItemRevisions ?? []).map((revision) => [revision.financialItemRevisionId, revision]));
  const observations = planning.balanceObservations ?? [];
  const supersededObservationIds = new Set(observations.map((item) => item.supersedesObservationId).filter(Boolean));
  const currentObservations = observations.filter((item) => !supersededObservationIds.has(item.observationId));
  const actualObservations = snapshot?.actualObservations ?? [];
  const supersededActualIds = new Set(actualObservations.map((item) => item.supersedesObservationId).filter(Boolean));
  const currentActualObservations = actualObservations.filter((item) => !supersededActualIds.has(item.observationId));
  const budgetFacts = Object.entries(snapshot?.facts ?? {}).filter(([, value]) => value && typeof value === "object");
  const activeItems = items.filter((item) => revisions.get(item.currentRevisionId)?.status === "active");
  const standaloneFacts = facts.filter((fact) => !(fact.fieldId === "current_flow_amount" && fact.financialItemId));
  const recordCount = standaloneFacts.length + activeItems.length + budgetFacts.length + currentActualObservations.length + monthlyCashflowRecords.length;
  const heading = recordHeading("財務資料", recordCount ? "已記錄項目 · 未提供不代表零" : pendingMonthlyCashflowCaptures.length ? "已保存待整理項目 · 未納入收支計算" : "尚未有已保存資料 · 未知不會當作零", recordCount);
  const countBadge = heading.querySelector(".record-count");
  if (countBadge) {
    countBadge.textContent = recordCount + " 項" + (pendingMonthlyCashflowCaptures.length ? " · 待整理 " + pendingMonthlyCashflowCaptures.length + " 項" : "");
    countBadge.setAttribute("aria-label", "已記錄 " + recordCount + " 項" + (pendingMonthlyCashflowCaptures.length ? "，待整理 " + pendingMonthlyCashflowCaptures.length + " 項" : ""));
  }
  canvasRecordView.append(heading);

  const actions = element("div", "financial-data-actions");
  const budget = element("button", "ns-button ns-button--primary", "設定分類預算");
  budget.type = "button";
  budget.addEventListener("click", () => { void openCanvasWorkspaceAction(() => workspaceTools.openMonthlyCashflowForm({ recordKind: "budget" })); });
  const actualFlow = element("button", "ns-button ns-button--secondary", "盤點上月實際收支");
  actualFlow.type = "button";
  actualFlow.addEventListener("click", () => { void openCanvasWorkspaceAction(() => workspaceTools.openMonthlyCashflowForm({ recordKind: "actual" })); });
  const legacyBudget = element("button", "ns-button ns-button--quiet", "管理原有每月欄位");
  legacyBudget.type = "button";
  legacyBudget.addEventListener("click", () => { void openCanvasWorkspaceAction(() => workspaceTools.openBudgetEditor()); });
  const actual = element("button", "ns-button ns-button--quiet", "記錄單日現金餘額");
  actual.type = "button";
  actual.addEventListener("click", () => { void openCanvasWorkspaceAction(() => workspaceTools.openActualForm()); });
  const legacyAction = document.createElement("details");
  legacyAction.className = "financial-data-actions__more";
  legacyAction.append(element("summary", "", "舊版收支欄位"), legacyBudget);
  actions.append(budget, actualFlow, actual, legacyAction);
  canvasRecordView.append(actions);

  if (pendingMonthlyCashflowCaptures.length) {
    const pendingSection = element("section", "financial-data-group financial-data-group--cashflow");
    pendingSection.append(element("h4", "financial-data-group__title", "待整理的每月開支"));
    pendingSection.append(element("p", "financial-data-group__note", "名稱、金額和已提供的幣別已保存；釐清是預算或實際前，不會放入收支計算。"));
    for (const capture of pendingMonthlyCashflowCaptures) {
      const amount = capture.currency ? formatMinorCurrency(capture.amountMinor, capture.currency) : moneyFromCents(capture.amountMinor) + " · 幣別未提供";
      const row = financialDataRow(capture.label, amount, "待釐清", "pending", ["每月", "來源：「" + capture.sourceExcerpt + "」"], {
        visibleMeta: ["每月", capture.currency ?? "幣別未提供"]
      });
      attachPendingMonthlyExpenseActions(row, capture);
      pendingSection.append(row);
    }
    canvasRecordView.append(pendingSection);
  }

  const cashflowOverview = snapshot.monthlyCashflowOverview;
  const cashflowRows = (cashflowOverview?.rows ?? []).filter((row) => row.budget || row.actual);
  const cashflowSection = element("section", "financial-data-group");
  cashflowSection.classList.add("financial-data-group--cashflow");
  const cashflowHeading = element("div", "financial-data-group__heading");
  cashflowHeading.append(element("h4", "financial-data-group__title", "分類預算與每月實際"));
  cashflowHeading.append(element("span", "financial-data-period", "本月 · " + (cashflowOverview?.month ?? snapshot.currentHongKongMonth)));
  cashflowSection.append(cashflowHeading);
  cashflowSection.append(element("p", "financial-data-group__note", "預算按月份沿用；實際只記已結束月份的整月總額。"));
  if (!cashflowRows.length) {
    const empty = element("div", "financial-data-empty");
    const mark = element("span", "financial-data-empty__mark", "—");
    mark.setAttribute("aria-hidden", "true");
    const copy = element("div", "financial-data-empty__copy");
    copy.append(
      element("strong", "", recordCount ? "這個月尚未有分類記錄" : "尚未有財務記錄"),
      element("p", "", recordCount
        ? "可先設定常用分類的預算，月底後再補實際；其他分類可以留空。"
        : "可先設定分類預算，或在對話中說明目前情況；不用一次填完整份資料。")
    );
    empty.append(mark, copy);
    cashflowSection.append(empty);
  } else {
    for (const row of cashflowRows) {
      const formatFlowRecord = (record) => !record ? "未記錄" : record.amountMinor === null ? "未提供金額" :
        formatMinorCurrency(record.amountMinor, record.currency);
      const variance = row.varianceMinor === null ? "暫未能比較"
        : row.varianceStatus === "on_budget" ? "與預算相同"
          : (BigInt(row.varianceMinor) > 0n ? "實際較預算多 " : "實際較預算少 ") + formatMinorCurrency(row.varianceMinor.replace(/^-/, ""), row.budget?.currency ?? row.actual?.currency ?? "HKD");
      const state = row.varianceMinor === null ? "pending" : row.varianceStatus === "on_budget" ? "saved" : "unknown";
      const status = row.varianceMinor === null ? "尚未可比較" : row.varianceStatus === "on_budget" ? "與預算相同" : "與預算有差異";
      const monthMeta = row.budget && row.budget.month !== cashflowOverview.month ? "預算開始月份：" + row.budget.month : "";
      const cashflowRow = financialDataRow(row.label, "預算：" + formatFlowRecord(row.budget) + " · 實際：" + formatFlowRecord(row.actual), status, state,
        [row.categoryLabel ? "分類：" + row.categoryLabel : row.meaning, "差額：" + variance, monthMeta, "實際為該月分類合計；非逐筆交易記錄"]);
      attachMonthlyCashflowActions(cashflowRow, [row.budget, row.actual], row.label);
      cashflowSection.append(cashflowRow);
    }
  }
  canvasRecordView.append(cashflowSection);

  if (recordCount > 0) {
    const groups = [];
    if (budgetFacts.length) {
      const section = element("section", "financial-data-group");
      section.append(element("h4", "financial-data-group__title", "每月收支"));
      for (const [fieldId, fact] of budgetFacts) {
        const status = fact.amountCents === null ? "未提供數值" : "已記錄";
        const state = fact.amountCents === null ? "unknown" : "saved";
        const monthlyField = ["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"].includes(fieldId);
        const value = fact.amountCents === null ? "未提供數值" : moneyFromCents(fact.amountCents) + (monthlyField ? "／月" : "");
        section.append(financialDataRow(fieldLabels[fieldId] ?? fieldId, value, status, state, [fact.validFrom ? "開始月份：" + fact.validFrom : "", fact.sourceLabel ? "來源：" + fact.sourceLabel : ""]));
      }
      groups.push(section);
    }
    if (activeItems.length) {
      const section = element("section", "financial-data-group");
      section.append(element("h4", "financial-data-group__title", "資產與負債"));
      for (const item of activeItems) {
        const revision = revisions.get(item.currentRevisionId);
        if (!revision || revision.status !== "active") continue;
        const latestObservation = currentObservations
          .filter((observation) => observation.financialItemId === item.financialItemId)
          .sort((left, right) => right.asOfDate.localeCompare(left.asOfDate) || right.recordedAt.localeCompare(left.recordedAt))[0];
        const linkedFlow = facts.find((fact) => fact.financialItemId === item.financialItemId && fact.fieldId === "current_flow_amount");
        let value = "尚未記錄金額";
        if (latestObservation) value = formatMinorCurrency(latestObservation.amountMinor, latestObservation.currency) + " · " + latestObservation.asOfDate;
        else if (linkedFlow) value = linkedFlow.value === null ? "未提供數值" : linkedFlow.unit === "minor_currency_unit"
          ? formatMinorCurrency(linkedFlow.value, linkedFlow.currency ?? "HKD") + (linkedFlow.cadence ? "／" + ({ weekly: "週", monthly: "月", quarterly: "季", yearly: "年" }[linkedFlow.cadence] ?? "") : "")
          : String(linkedFlow.value) + (linkedFlow.currency ? " " + linkedFlow.currency : "") + (linkedFlow.unit ? " " + linkedFlow.unit : "");
        const itemStatus = latestObservation ? "已記錄" : linkedFlow?.value === null ? "未知" : linkedFlow ? "已記錄" : "只記錄項目";
        const itemState = itemStatus === "已記錄" ? "saved" : itemStatus === "未知" ? "unknown" : "pending";
        section.append(financialDataRow(
          revision.label,
          value,
          itemStatus,
          itemState,
          [FINANCIAL_KIND_LABELS[revision.kind] ?? revision.kind, FINANCIAL_CATEGORY_LABELS[revision.category] ?? revision.category, revision.currency ? "幣別：" + revision.currency : ""]
        ));
      }
      groups.push(section);
    }
    if (currentActualObservations.length) {
      const section = element("section", "financial-data-group");
      section.append(element("h4", "financial-data-group__title", "現金餘額 · 不合併"));
      const sortedActualObservations = [...currentActualObservations].sort((left, right) => right.asOfDate.localeCompare(left.asOfDate));
      const renderActual = (observation) => {
        const label = observation.scopeId === "cash_on_hand" ? "手頭現金" : observation.accountLabel || "現金帳戶";
        const status = observation.amountCents === null ? "未提供數值" : "已記錄";
        const value = observation.amountCents === null ? "未提供數值" : moneyFromCents(observation.amountCents) + " · " + observation.asOfDate;
        return financialDataRow(label, value, status, observation.amountCents === null ? "unknown" : "saved", [observation.observationKind === "unchanged" ? "沿用上次記錄" : observation.observationKind === "correction" ? "更正記錄" : "獨立日期記錄", "每筆餘額只代表該日期和帳戶；不會合併計算"]);
      };
      for (const observation of sortedActualObservations.slice(0, 5)) section.append(renderActual(observation));
      if (sortedActualObservations.length > 5) {
        const older = document.createElement("details");
        older.className = "record-archive-details";
        older.append(element("summary", "", "較早的記錄 · " + String(sortedActualObservations.length - 5)));
        for (const observation of sortedActualObservations.slice(5)) older.append(renderActual(observation));
        section.append(older);
      }
      groups.push(section);
    }
    const asIsIncomeIds = new Set(["as_is_monthly_income_self", "as_is_monthly_income_partner", "as_is_monthly_income_household", "as_is_monthly_income_household_combined"]);
    const asIsExpenseIds = new Set(["as_is_monthly_expenses_total"]);
    const asIsCashIds = new Set(["as_is_cash_on_hand"]);
    const asIsAnnualBudgetIds = new Set(["as_is_annual_travel_budget"]);
    const factGroups = [
      ["每月收入", standaloneFacts.filter((fact) => asIsIncomeIds.has(fact.fieldId))],
      ["每月開支總額", standaloneFacts.filter((fact) => asIsExpenseIds.has(fact.fieldId))],
      ["每年預算", standaloneFacts.filter((fact) => asIsAnnualBudgetIds.has(fact.fieldId))],
      ["現金與流動資金", standaloneFacts.filter((fact) => asIsCashIds.has(fact.fieldId))],
      ["其他已記錄資料", standaloneFacts.filter((fact) =>
        !asIsIncomeIds.has(fact.fieldId) && !asIsExpenseIds.has(fact.fieldId) &&
        !asIsAnnualBudgetIds.has(fact.fieldId) && !asIsCashIds.has(fact.fieldId))]
    ];
    const renderStandaloneFact = (fact) => {
      const status = fact.value === null ? "未提供數值" : "已記錄";
      const isAsIsFact = asIsIncomeIds.has(fact.fieldId) || asIsExpenseIds.has(fact.fieldId) || asIsCashIds.has(fact.fieldId) || asIsAnnualBudgetIds.has(fact.fieldId);
      const value = fact.value === null ? "未提供數值" : fact.unit === "minor_currency_unit"
        ? fact.currency ? formatMinorCurrency(fact.value, fact.currency) : formatMinorAmount(fact.value)
        : formatPlainFactValue(fact.value) + (fact.currency ? " " + fact.currency : "") + (!isAsIsFact && fact.unit && fact.unit !== "boolean" ? " · " + fact.unit : "");
      const visibleMeta = [];
      const metadata = [
        fact.validFrom || fact.validTo ? "有效期：" + [fact.validFrom, fact.validTo].filter(Boolean).join(" 至 ") : "",
        fact.sourceLabel ? "來源：" + fact.sourceLabel : ""
      ];
      if (isAsIsFact) {
        if (fact.cadence === "monthly") visibleMeta.push("每月");
        if (fact.cadence === "yearly") visibleMeta.push("每年");
        if (fact.fieldId === "as_is_cash_on_hand") {
          visibleMeta.push("類別未細分");
          metadata.push("日期未提供；這不是正式現金餘額觀察");
        }
        visibleMeta.push({ label: fact.currency ?? "幣別未提供", state: fact.currency ? "provided" : "missing" });
        metadata.push(fact.currency ? "幣別：「" + fact.currency + "」" : "幣別未提供");
        metadata.push(fact.cadence === "monthly" ? "週期：每月" : fact.cadence === "yearly" ? "週期：每年" : "週期未提供");
        if (fact.fieldId.startsWith("as_is_monthly_income_")) metadata.push("稅前或稅後口徑未提供");
        if (fact.fieldId === "as_is_monthly_expenses_total") {
          if (fact.purpose === "budget") visibleMeta.push("預算總額");
          else if (fact.purpose === "actual") visibleMeta.push("平常實際開支總額");
          metadata.push(fact.purpose
            ? "尚未拆分到支出分類"
            : "尚未拆分到支出分類；現況開支或預算用途尚未分類");
        }
        if (fact.fieldId === "as_is_annual_travel_budget") metadata.push("年度預算保留為每年金額；沒有換算為每月金額");
        metadata.push("尚未映射至財務計算");
      }
      const row = financialDataRow(
        fieldLabels[fact.fieldId] ?? fact.sourceLabel ?? fact.fieldId,
        value,
        status,
        fact.value === null ? "unknown" : "saved",
        metadata,
        { visibleMeta }
      );
      attachFinancialFactActions(row, fact, fieldLabels[fact.fieldId] ?? fact.sourceLabel ?? fact.fieldId);
      return row;
    };
    for (const [title, groupedFacts] of factGroups) {
      if (!groupedFacts.length) continue;
      const section = element("section", "financial-data-group");
      section.append(element("h4", "financial-data-group__title", title));
      for (const fact of groupedFacts) section.append(renderStandaloneFact(fact));
      groups.push(section);
    }
    const list = element("div", "financial-data-groups");
    list.append(...groups);
    canvasRecordView.append(list);
  }

  const more = document.createElement("details");
  more.className = "financial-data-more";
  more.append(element("summary", "", "計劃範圍與更新紀錄"));
  const scope = element("p", "financial-data-more__note", "計劃成員：「" + (snapshot.plan.scopeStatus === "confirmed" ? "已確認" : snapshot.plan.scopeStatus === "partial" ? "部分列出" : "未確認") + "」 · 家庭名單：「" + householdCompletenessLabel(snapshot.plan.householdCompleteness) + "」");
  const moreActions = element("div", "record-action-row");
  const scopeButton = element("button", "ns-button ns-button--secondary", "更改計劃範圍");
  scopeButton.type = "button";
  scopeButton.addEventListener("click", () => { void openCanvasWorkspaceAction(async () => workspaceTools.renderScopeCard()); });
  const historyButton = element("button", "ns-button ns-button--quiet", "查看更新紀錄");
  historyButton.type = "button";
  historyButton.addEventListener("click", () => { void openCanvasWorkspaceAction(async () => workspaceTools.renderHistory(await api("/api/state"))); });
  moreActions.append(scopeButton, historyButton);
  more.append(scope, moreActions);
  canvasRecordView.append(more);
}

function renderReviewsView(snapshot) {
  const planning = snapshot?.planning ?? {};
  const reviews = [...(planning.reviewSessions ?? [])].sort((left, right) => right.startedAt.localeCompare(left.startedAt));
  const actions = [...(planning.actionItems ?? [])].sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  canvasRecordView.append(recordHeading("回訪", "定期檢視和已確認的行動", reviews.length));
  const begin = element("div", "record-action-row", null);
  const startReview = element("button", "ns-button ns-button--primary", "開始一次檢視");
  startReview.type = "button";
  startReview.addEventListener("click", () => queueAdvisorPrompt("我想開始一次定期財務檢視。請先回顧上次確認的重點，再問我最近有甚麼改變。"));
  begin.append(startReview);
  canvasRecordView.append(begin);
  const openActions = actions.filter((item) => item.status === "open" || item.status === "in_progress");
  const closedActions = actions.filter((item) => item.status === "completed" || item.status === "cancelled");
  canvasRecordView.append(element("h3", "record-section-title", "待辦 · " + String(openActions.length)));
  if (openActions.length) {
    const actionList = element("div", "review-action-list");
    for (const item of openActions) {
      const row = element("article", "review-action-item");
      const content = element("div", "review-action-item__content");
      content.append(element("strong", "", item.text));
      if (item.dueDate) content.append(element("small", "", "日期：" + item.dueDate));
      const control = element("button", "action-status-control", "完成");
      control.type = "button";
      control.addEventListener("click", () => queueReviewStatusChange(item, "completed", control));
      row.append(content, recordTag(ACTION_STATUS_LABELS[item.status] ?? item.status, "active"), control);
      actionList.append(row);
    }
    canvasRecordView.append(actionList);
  } else {
    canvasRecordView.append(element("p", "record-empty-inline", "目前沒有待辦行動。"));
  }
  if (closedActions.length) {
    const closed = document.createElement("details");
    closed.className = "record-archive-details";
    closed.append(element("summary", "", "已完成或取消 · " + String(closedActions.length)));
    const archive = element("div", "review-action-list");
    for (const item of closedActions) {
      const row = element("div", "review-action-item review-action-item--closed");
      row.append(element("span", "", item.text), recordTag(ACTION_STATUS_LABELS[item.status] ?? item.status, item.status === "completed" ? "saved" : "unknown"));
      archive.append(row);
    }
    closed.append(archive);
    canvasRecordView.append(closed);
  }
  canvasRecordView.append(element("h3", "record-section-title", "過往檢視"));
  if (!reviews.length) {
    canvasRecordView.append(recordEmpty("尚未有檢視記錄", "回訪可以不設定目標，直接在對話中開始。", "我想檢視目前的財務狀況，請先整理已知和未知的資料。"));
    return;
  }
  const renderReview = (review) => {
    const label = REVIEW_KIND_LABELS[review.kind] ?? "財務檢視";
    const summary = review.summary;
    const card = recordCard(
      label + (review.focus ? " · " + review.focus : ""),
      null,
      [formattedDate(review.startedAt), review.completedAt ? "完成於 " + formattedDate(review.completedAt) : ""],
      [recordTag(REVIEW_STATUS_LABELS[review.status] ?? review.status, review.status === "completed" ? "saved" : review.status === "open" ? "active" : "unknown")]
    );
    if (summary?.overview) {
      const overview = document.createElement("details");
      overview.className = "record-archive-details";
      overview.append(element("summary", "", "查看檢視摘要"), element("p", "review-summary-copy", summary.overview));
      card.append(overview);
    }
    if (summary?.confirmedDecisions?.length) {
      const details = document.createElement("details");
      details.className = "record-archive-details";
      details.append(element("summary", "", "已確認重點 · " + String(summary.confirmedDecisions.length)));
      const decisions = element("ul", "record-history-list", null);
      for (const decision of summary.confirmedDecisions.slice(0, 5)) decisions.append(element("li", "record-history-item", decision.text));
      details.append(decisions);
      card.append(details);
    }
    return card;
  };
  const reviewList = element("div", "record-card-list", null);
  for (const review of reviews.slice(0, 5)) reviewList.append(renderReview(review));
  canvasRecordView.append(reviewList);
  if (reviews.length > 5) {
    const older = document.createElement("details");
    older.className = "record-archive-details";
    older.append(element("summary", "", "較早的檢視 · " + String(reviews.length - 5)));
    const olderList = element("div", "record-card-list", null);
    for (const review of reviews.slice(5)) olderList.append(renderReview(review));
    older.append(olderList);
    canvasRecordView.append(older);
  }
}

function renderProjectionView(snapshot) {
  const runs = [...(snapshot?.planning?.projectionRuns ?? [])].sort((left, right) => right.generatedAt.localeCompare(left.generatedAt));
  canvasRecordView.append(recordHeading("未來影響", "查看已保存的長期推算", runs.length));
  canvasRecordView.append(element("p", "projection-policy-note", "資本推算政策待專業審閱，目前不提供預測金額。"));
  if (!runs.length) {
    canvasRecordView.append(recordEmpty("尚未有推算記錄", "可以先和策劃師討論想了解的目標和時間。", "我想了解一個目標對未來財務的影響，請先說明目前能分析甚麼。"));
    return;
  }
  const renderRun = (run) => {
    const status = run.coverage === "insufficient" ? "資料或政策不足" : run.coverage === "partial" ? "部分資料" : "需核對政策";
    const variant = run.variant === "baseline" ? "基準情境" : run.variant === "goal" ? "單一目標情境" : "多目標情境";
    const card = recordCard(variant, run.startMonth + " – " + run.endMonth, [formattedDate(run.generatedAt)], [recordTag(status, run.coverage === "insufficient" ? "insufficient" : "pending")]);
    const details = document.createElement("details");
    details.className = "record-archive-details";
    details.append(element("summary", "", "資料版本與限制"));
    const detailList = document.createElement("ul");
    detailList.append(element("li", "record-history-item", "計算政策：「" + (run.calcPolicyReviewStatus ?? "未確認") + "」"));
    for (const limitation of (run.limitations ?? []).slice(0, 3)) detailList.append(element("li", "record-history-item", limitation));
    details.append(detailList);
    card.append(details);
    return card;
  }
  const list = element("div", "record-card-list", null);
  for (const run of runs.slice(0, 5)) list.append(renderRun(run));
  canvasRecordView.append(list);
  if (runs.length > 5) {
    const older = document.createElement("details");
    older.className = "record-archive-details";
    older.append(element("summary", "", "較早的推算 · " + String(runs.length - 5)));
    const olderList = element("div", "record-card-list");
    for (const run of runs.slice(5)) olderList.append(renderRun(run));
    older.append(olderList);
    canvasRecordView.append(older);
  }
}

function renderCanvasRecordView(view, snapshot = latestSnapshot) {
  if (!canvasRecordView) return;
  canvasRecordView.replaceChildren();
  if (view === "goals") renderGoalView(snapshot);
  else if (view === "data") renderFinancialDataView(snapshot);
  else if (view === "reviews") renderReviewsView(snapshot);
  else if (view === "projections") renderProjectionView(snapshot);
}

async function setCanvasView(view, { refresh = true } = {}) {
  if (!Object.hasOwn(CANVAS_VIEW_TITLES, view)) return;
  activeCanvasView = view;
  for (const item of canvasNavItems) {
    const selected = item.dataset.canvasView === view;
    item.classList.toggle("is-active", selected);
    item.setAttribute("aria-pressed", String(selected));
  }
  if (canvasHeading) canvasHeading.textContent = CANVAS_VIEW_TITLES[view];
  const isSummary = view === "summary";
  if (canvasLiveView) canvasLiveView.hidden = !isSummary;
  if (canvasRecordView) canvasRecordView.hidden = isSummary;
  if (isSummary) { renderHouseholdProfile(latestSnapshot?.customerProfile); return; }
  const requestId = ++canvasViewRequest;
  if (canvasRecordView) {
    canvasRecordView.scrollTop = 0;
    canvasRecordView.replaceChildren(element("div", "canvas-loading", "正在讀取計劃資料…"));
  }
  try {
    if (refresh) latestSnapshot = await api("/api/state");
    if (requestId !== canvasViewRequest || activeCanvasView !== view) return;
    renderCanvasRecordView(view, latestSnapshot);
  } catch (error) {
    if (requestId !== canvasViewRequest || activeCanvasView !== view) return;
    canvasRecordView.replaceChildren(recordEmpty("資料暫時未能載入", error.message, null));
  }
}

for (const item of canvasNavItems) item.addEventListener("click", () => { void setCanvasView(item.dataset.canvasView); });
canvasToggle?.addEventListener("click", () => setCanvasOpen(workspaceShell?.dataset.canvasOpen !== "true"));
canvasCloseToggle?.addEventListener("click", () => setCanvasOpen(false));
sidebarToggle?.addEventListener("click", () => setSidebarOpen(workspaceShell?.dataset.sidebarOpen !== "true"));
workspaceScrim?.addEventListener("click", () => { setSidebarOpen(false); setCanvasOpen(false); });
conversationHistoryToggle?.addEventListener("click", () => {
  showAllConversations = !showAllConversations;
  renderSidebarConversations();
});
workspaceSearch?.addEventListener("input", () => { renderSidebarPlans(); renderSidebarConversations(); });
document.addEventListener("click", (event) => {
  for (const menu of document.querySelectorAll(".sidebar-conversation-menu[open]")) {
    if (!menu.contains(event.target)) menu.open = false;
  }
});
sidebarConversationList?.addEventListener("scroll", () => {
  sidebarConversationList.querySelectorAll(".sidebar-conversation-menu[open]").forEach((menu) => { menu.open = false; });
}, { passive: true });
document.addEventListener("keydown", (event) => {
  if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.matches("input, textarea, select, [contenteditable='true']") && !platformSettingsDialog?.open && !planMemoryDialog?.open) {
    event.preventDefault();
    workspaceSearch?.focus();
  }
  if (event.key === "Escape") {
    const openConversationMenus = [...document.querySelectorAll(".sidebar-conversation-menu[open]")];
    if (openConversationMenus.length) {
      openConversationMenus.forEach((menu) => { menu.open = false; });
      return;
    }
    setSidebarOpen(false);
    setCanvasOpen(false);
  }
});

function appendCurrentTurnAssistant(text) {
  return appendMessage("assistant", text, {
    turnId: activeConversationTurnId
  });
}

function clearSessionView() {
  currentForm = null;
  currentIntent = "";
  examplePrompts.hidden = true;
  void loadConversation().then(loadConversationList).catch((error) => showToast("對話紀錄未能載入：" + error.message, true));
}

function addThinkingMessage() {
  const item = element("article", "message assistant-message");
  const avatar = element("div", "advisor-avatar");
  avatar.setAttribute("aria-hidden", "true");
  avatar.append(element("span", "avatar-star", "✳"));
  const content = element("div", "message-content");
  const meta = element("div", "message-meta");
  meta.append(element("strong", "", "理財助手"), element("span", "", "正在整理"));
  const paragraph = element("p", "");
  paragraph.append(document.createTextNode("正整理你提到的安排 "));
  const dots = element("span", "thinking-dots");
  dots.setAttribute("aria-hidden", "true");
  dots.append(element("i"), element("i"), element("i"));
  paragraph.append(dots);
  content.append(meta, paragraph);
  item.append(avatar, content);
  messageList.append(item);
  messageList.scrollTop = messageList.scrollHeight;
  return item;
}

function renderFocusCard(message) {
  canvasContent.replaceChildren();
  const card = element("section", "step-card ns-card ns-card--canvas");
  card.append(stepHeader("先說你想處理的事", "已了解", "告訴我你最在意的安排，我會再找需要的資料。"));
  const copy = element("p", "candidate-note", message);
  card.append(copy);
  const disclosure = element("div", "model-disclosure");
  disclosure.append(element("b", "", "本次工作"), document.createTextNode(advisorDisclosure(advisorMode).cardText));
  card.append(disclosure);
  canvasContent.append(card);
}

function ageObservationLabel(observation) {
  if (!observation) return "未提供";
  const unit = observation.unit === "months" ? "個月" : "歲";
  const precision = observation.precision === "approximate" ? "約 " : "你表示 ";
  return precision + observation.amount + unit + (observation.asOf ? "（記錄時）" : "（日期未提供）");
}

function planningInclusionLabel(status) {
  if (status === "included") return "已加入這份計劃";
  if (status === "excluded") return "暫不加入這份計劃";
  return "尚未確認";
}

function householdCompletenessLabel(status) {
  if (status === "confirmed") return "已列出所有家庭成員";
  if (status === "partial") return "還有家庭成員未列出";
  return "還不知道有沒有列出所有家庭成員";
}

function planningScopeLabel(status) {
  if (status === "confirmed") return "已確認";
  if (status === "partial") return "只列出部分家庭成員";
  return "還未確認";
}

function householdRelationshipLabel(relationship) {
  if (relationship === "child") return "子女";
  if (relationship === "partner") return "伴侶";
  return "家庭成員";
}

function participantLabel(personId) {
  if (personId === "person-self") return "本人";
  if (!personId) return "不清楚";
  const index = (latestSnapshot?.members ?? []).findIndex((member) => member.personId === personId);
  if (index < 0) return "不清楚（已找不到這位成員）";
  return householdRelationshipLabel(latestSnapshot.members[index].relationship) + " " + String(index + 1);
}

function responsibilitySelect(fieldId, fieldLabel, role, selectedId) {
  const labelText = role === "ownerId" ? "誰負責" : "誰付款";
  const label = element("label", "responsibility-field", labelText);
  const select = document.createElement("select");
  select.className = "ns-select responsibility-select";
  select.name = fieldId + "-" + role;
  select.setAttribute("aria-label", fieldLabel + "的" + labelText);
  select.append(new Option("還未選", ""), new Option("我", "person-self"));
  for (const [index, member] of (latestSnapshot?.members ?? []).entries()) {
    select.append(new Option(householdRelationshipLabel(member.relationship) + " " + String(index + 1), member.personId));
  }
  select.value = selectedId ?? "";
  label.append(select);
  return label;
}

function renderHouseholdMemberRemovalCandidate(candidate) {
  canvasContent.replaceChildren();
  const card = element("section", "step-card ns-card ns-card--canvas");
  card.append(stepHeader(
    "從計劃移除這位家庭成員",
    "等你確認",
    "確認後會新增一次計劃更新；之前的記錄仍會保留。只會移除這位成員，不會改變其他資料。"
  ));
  const details = element("div", "saved-summary");
  for (const [label, value] of [
    ["家庭成員", householdRelationshipLabel(candidate.member.relationship) + " " + candidate.memberOrdinal],
    ["記下的年齡", ageObservationLabel(candidate.member.ageObservation)],
    ["姓名及生日", "未提供"],
    ["是否加入這份計劃", planningInclusionLabel(candidate.member.planningInclusion) + "；這次操作不會改變此狀態"],
    ["會有甚麼改變", "只會從目前計劃移除；之前的記錄仍在，也不會改變每月收支計算"]
  ]) {
    const row = element("div", "saved-fact-row");
    row.append(element("span", "", label), element("strong", "", value));
    details.append(row);
  }
  card.append(details, element("p", "candidate-note", "確認後會新增一次計劃更新，並顯示記錄內容。"));
  const actions = element("div", "ns-next-step__actions");
  const confirm = element("button", "ns-button ns-button--danger", "確認移除這位成員");
  confirm.type = "button";
  confirm.addEventListener("click", async () => {
    confirm.disabled = true;
    cancel.disabled = true;
    try {
      const result = await api("/api/household/members/removal-confirm", {
        candidateId: candidate.candidateId,
        confirmationToken: candidate.confirmationToken
      });
      const snapshot = await api("/api/state");
      latestSnapshot = snapshot;
      renderResult(result, snapshot);
      appendMessage("assistant", (result.replayed
        ? "已找到這次移除的原有記錄；之前的記錄仍在。"
        : "已從目前計劃移除這位家庭成員，並新增一次更新；之前的記錄和其他資料都保留。") +
        "計劃包括哪些人：" + planningScopeLabel(snapshot.plan.scopeStatus) + "；家庭成員都列出來了嗎？" + householdCompletenessLabel(snapshot.plan.householdCompleteness) + "。");
      if (result.analysisError) showToast(result.analysisError, true);
    } catch (error) {
      confirm.disabled = false;
      cancel.disabled = false;
      showToast(error.message, true);
    }
  });
  const cancel = element("button", "ns-button ns-button--secondary", "保留記錄");
  cancel.type = "button";
  cancel.addEventListener("click", async () => {
    cancel.disabled = true;
    confirm.disabled = true;
    try {
      await api("/api/household/members/removal-discard", { candidateId: candidate.candidateId });
      if (latestSnapshot?.lastReceipt) renderSavedState(latestSnapshot);
      appendMessage("assistant", "已保留這位家庭成員，沒有新增計劃更新。");
    } catch (error) {
      confirm.disabled = false;
      cancel.disabled = false;
      showToast(error.message, true);
    }
  });
  actions.append(confirm, cancel);
  card.append(actions);
  canvasContent.append(card);
}

function renderHouseholdMemberInclusionCandidate(candidate) {
  canvasContent.replaceChildren();
  const card = element("section", "step-card ns-card ns-card--canvas");
  card.append(stepHeader(
    "確認是否把這位成員加入計劃",
    "等你確認",
    "只會記錄你的選擇，不會猜測是否已列出所有家庭成員，也不會分配收入或開支、改變計算結果。"
  ));
  const details = element("div", "saved-summary");
  for (const [label, value] of [
    ["家庭成員", householdRelationshipLabel(candidate.relationship) + " " + candidate.memberOrdinal],
    ["記下的年齡", ageObservationLabel(candidate.ageObservation)],
    ["姓名及生日", "未提供"],
    ["現在的選擇", planningInclusionLabel(candidate.currentPlanningInclusion)],
    ["確認後的選擇", planningInclusionLabel(candidate.planningInclusion)],
    ["會有甚麼改變", "只會改變這位成員是否加入計劃，不會影響其他成員或每月收支計算"]
  ]) {
    const row = element("div", "saved-fact-row");
    row.append(element("span", "", label), element("strong", "", value));
    details.append(row);
  }
  card.append(details, element("p", "candidate-note", "確認後會記下你的選擇；這不會改變每月收支計算。"));
  const actions = element("div", "ns-next-step__actions");
  const confirm = element("button", "ns-button ns-button--primary", "確認並記錄");
  confirm.type = "button";
    const cancel = element("button", "ns-button ns-button--secondary", "不作更改");
  cancel.type = "button";
  confirm.addEventListener("click", async () => {
    confirm.disabled = true;
    cancel.disabled = true;
    try {
      const result = await api("/api/household/members/inclusion-confirm", {
        candidateId: candidate.candidateId,
        confirmationToken: candidate.confirmationToken
      });
      const snapshot = await api("/api/state");
      latestSnapshot = snapshot;
      renderResult(result, snapshot);
      appendMessage("assistant", result.replayed
        ? "已找到這項家庭成員選擇的原有記錄。"
        : "已按你的選擇記錄這位成員是否加入計劃；其他計劃資料和每月收支計算都沒有改變。");
      if (result.analysisError) showToast(result.analysisError, true);
    } catch (error) {
      confirm.disabled = false;
      cancel.disabled = false;
      showToast(error.message, true);
    }
  });
  cancel.addEventListener("click", async () => {
    confirm.disabled = true;
    cancel.disabled = true;
    try {
      await api("/api/household/members/inclusion-discard", { candidateId: candidate.candidateId });
      const snapshot = await api("/api/state");
      latestSnapshot = snapshot;
      renderSavedState(snapshot);
      appendMessage("assistant", "已保留原有選擇，沒有新增計劃更新。");
    } catch (error) {
      confirm.disabled = false;
      cancel.disabled = false;
      showToast(error.message, true);
    }
  });
  actions.append(confirm, cancel);
  card.append(actions);
  canvasContent.append(card);
}

async function convertSessionNote(noteId) {
  if (pending) return;
  const activeForm = currentForm && canvasContent.querySelector(".budget-form") ? currentForm : null;
  const activeValues = activeForm
    ? readFormValues(activeForm, canvasContent.querySelector(".budget-form"))
    : null;
  activeRunController = null;
  activeRunId = null;
  cancelRequestedBeforeRunId = false;
  setBusy(true);
  const thinking = addThinkingMessage();
  try {
    const result = await startAndReceiveRun("convert-note", { noteId }, (runEvent) => {
      if (runEvent.type === "thinking-summary") {
        const summary = thinking.querySelector(".message-content p");
        if (summary) summary.textContent = runEvent.text;
      } else if (runEvent.type === "tool-status" && runEvent.status === "running") {
        const summary = thinking.querySelector(".message-content p");
        if (summary) summary.textContent = runEvent.title + "…";
      }
    });
    setAdvisorMode(result.providerMode);
    thinking.remove();
    appendMessage("assistant", result.final.text + (activeValues
      ? " 原有表格草稿已保留；這次筆記不會覆蓋已有答案。"
      : " 這些資料還要確認，暫時沒有記錄。"));
    if (result.form) {
      const prefill = { ...result.prefill };
      for (const [fieldId, value] of Object.entries(activeValues ?? {})) {
        if (value.status === "unknown" || value.amount) delete prefill[fieldId];
      }
      currentForm = result.form;
      renderForm(result.form, prefill, activeValues, null, null);
      renderSessionNotes();
    }
  } catch (error) {
    thinking.remove();
    if (error.name === "AbortError") {
      appendMessage("assistant", "筆記整理已取消；原筆記和計劃資料都沒有改變。");
    } else {
      appendMessage("assistant", "筆記整理未能完成；原筆記和計劃資料都沒有改變。");
      showToast(error.message, true);
    }
  } finally {
    activeRunController = null;
    activeRunId = null;
    cancelRequestedBeforeRunId = false;
    setBusy(false);
    intentInput.focus();
  }
}

function renderSessionNotes({ replaceCanvas = false } = {}) {
  if (replaceCanvas) canvasContent.replaceChildren();
  let card = canvasContent.querySelector("#session-note-card");
  if (sessionNotes.length === 0) {
    card?.remove();
    return;
  }
  if (!card) {
    card = element("section", "step-card ns-card ns-card--canvas ns-session-note-card");
    card.id = "session-note-card";
  card.append(stepHeader("這次對話的筆記", "只在這次對話中", "筆記不會加入計劃或備份，也不會用來計算結果。"));
    card.append(element("div", "ns-session-note-list"));
    canvasContent.append(card);
  }
  const list = card.querySelector(".ns-session-note-list");
  list.replaceChildren();
  for (const note of sessionNotes) {
    const item = element("article", "ns-session-note");
    item.append(element("span", "ns-session-note__label", note.updatedAt ? "已修改 · 這次使用" : "你的原句 · 這次使用"));
    const editor = element("textarea", "ns-textarea ns-session-note__editor");
    editor.maxLength = 500;
    editor.rows = 3;
    editor.value = note.text;
    editor.setAttribute("aria-label", "編輯這次對話的筆記");
    item.append(editor);
    const actions = element("div", "ns-session-note__actions");
    const convert = element("button", "ns-button ns-button--secondary", "整理資料，讓我確認");
    convert.type = "button";
    convert.setAttribute("aria-label", "整理這項筆記，準備計劃資料給我確認");
    convert.disabled = true;
    convert.title = "請先記下筆記的修改。";
    convert.addEventListener("click", () => convertSessionNote(note.noteId));
    editor.addEventListener("input", () => {
      convert.disabled = editor.value !== note.text;
      convert.title = convert.disabled ? "請先記下筆記的修改。" : "會先開表格讓你確認，不會立刻記錄資料。";
    });
    convert.disabled = editor.value !== note.text;
    convert.title = convert.disabled ? "請先記下筆記的修改。" : "會先開表格讓你確認，不會立刻記錄資料。";
    const save = element("button", "ns-button ns-button--secondary", "更新筆記");
    save.type = "button";
    save.addEventListener("click", async () => {
      try {
        const result = await api("/api/session-notes/update", { noteId: note.noteId, text: editor.value });
        sessionNotes = sessionNotes.map((entry) => entry.noteId === note.noteId ? result.note : entry);
        renderSessionNotes();
        showToast("這次對話筆記已更新；沒有修改計劃資料。", false);
      } catch (error) {
        showToast(error.message, true);
      }
    });
    const remove = element("button", "ns-button ns-button--danger", "刪除");
    remove.type = "button";
    remove.addEventListener("click", () => {
      const confirmCopy = element("span", "ns-session-note__confirm-copy", "確定要刪除這項筆記嗎？計劃資料不會改變。");
      const confirmDelete = element("button", "ns-button ns-button--danger", "刪除筆記");
      confirmDelete.type = "button";
      confirmDelete.addEventListener("click", async () => {
        confirmDelete.disabled = true;
        try {
          await api("/api/session-notes/delete", { noteId: note.noteId });
          sessionNotes = sessionNotes.filter((entry) => entry.noteId !== note.noteId);
          renderSessionNotes();
          showToast("這次對話筆記已刪除；沒有修改計劃資料。", false);
        } catch (error) {
          showToast(error.message, true);
          confirmDelete.disabled = false;
        }
      });
      const keep = element("button", "ns-button ns-button--quiet", "保留筆記");
      keep.type = "button";
      keep.addEventListener("click", () => renderSessionNotes());
      actions.replaceChildren(confirmCopy, confirmDelete, keep);
    });
    actions.append(convert, save, remove);
    item.append(actions);
    list.append(item);
  }
}

function stepHeader(title, chip, description, ready) {
  const header = element("div", "step-card-header ns-card__header");
  const main = document.createElement("div");
  main.append(element("h3", "", title));
  if (description) main.append(element("p", "", description));
  header.append(main, element("span", ready ? "ns-badge ns-badge--saved" : "ns-badge ns-badge--pending", chip));
  return header;
}

function renderForm(form, prefill, valuesOverride, fieldErrors, generalError) {
  canvasContent.replaceChildren();
  currentForm = form;
  const card = element("section", "step-card ns-card ns-card--canvas");
  card.append(stepHeader("查看或更新每月收支", "已保存可修改", ""));
  const intro = element("div", "form-intro");
  intro.append(element("span", "", "✳"), document.createTextNode("已保存資料會預填 · 只填這次要記錄的項目 · 留空不更改"));
  card.append(intro);

  const formElement = element("form", "budget-form");
  formElement.noValidate = true;
  const errorSummary = element("div", "form-error-summary ns-alert ns-alert--error");
  errorSummary.id = "form-error-summary";
  errorSummary.setAttribute("role", "alert");
  if (generalError) {
    errorSummary.textContent = generalError;
    formElement.append(errorSummary);
  } else {
    errorSummary.hidden = true;
    formElement.append(errorSummary);
  }

  const fieldList = element("div", "budget-field-list");
  formElement.append(fieldList);

  for (const field of form.fields) {
    const fieldId = field.fieldId;
    const override = Array.isArray(valuesOverride)
      ? valuesOverride.find((value) => value.fieldId === fieldId)
      : valuesOverride?.[fieldId];
    const preset = prefill?.[fieldId];
    const row = element("section", "field-row budget-field-card");
    const main = element("div", "field-main");
    const labelLine = element("div", "field-label-line");
    const label = element("label", "field-label ns-field__label", field.label);
    label.htmlFor = "amount-" + fieldId;
    labelLine.append(label);
    if (field.requiredForAnalysis) labelLine.append(element("span", "field-needed", "計算必填"));
    main.append(labelLine);
    const helpDetails = document.createElement("details");
    helpDetails.className = "field-help-details";
    helpDetails.append(element("summary", "", "為何需要？"));
    const help = element("p", "field-help ns-field__help", field.help);
    help.id = "help-" + fieldId;
    helpDetails.append(help);
    main.append(helpDetails);
    const savedFact = latestSnapshot?.facts?.[fieldId];
    const ownerId = override && Object.hasOwn(override, "ownerId") ? override.ownerId : savedFact?.ownerId ?? null;
    const payerId = override && Object.hasOwn(override, "payerId") ? override.payerId : savedFact?.payerId ?? null;
    const responsibility = document.createElement("details");
    responsibility.className = "responsibility-details";
    responsibility.open = Boolean(ownerId || payerId);
    responsibility.append(element("summary", "", "家庭分配"));
    const responsibilitySelects = element("div", "responsibility-selects");
    responsibilitySelects.append(
      responsibilitySelect(fieldId, field.label, "ownerId", ownerId),
      responsibilitySelect(fieldId, field.label, "payerId", payerId)
    );
    responsibility.append(responsibilitySelects);

    const controls = element("div", "field-control");
    controls.append(element("span", "currency-prefix", "HK$"));
    const amount = document.createElement("input");
    amount.className = "money-input ns-input";
    amount.id = "amount-" + fieldId;
    amount.name = fieldId;
    amount.type = "text";
    amount.inputMode = "decimal";
    amount.maxLength = 16;
    amount.autocomplete = "off";
    amount.placeholder = "可以留空";
    amount.value = override?.amountCents !== undefined && override?.amountCents !== null
      ? inputFromCents(override.amountCents)
      : typeof override?.amount === "string"
        ? override.amount
      : preset?.amountCents
        ? inputFromCents(preset.amountCents)
        : savedFact?.amountCents !== undefined && savedFact?.amountCents !== null
          ? inputFromCents(savedFact.amountCents)
          : "";
    controls.append(amount);

    const moreDetails = document.createElement("details");
    moreDetails.className = "budget-field-more";
    moreDetails.append(element("summary", "", ownerId || payerId || savedFact?.validFrom || preset ? "更多選項 · 已有資料" : "更多選項"));
    const moreContent = element("div", "budget-field-more__content");
    const monthControl = document.createElement("input");
    monthControl.className = "effective-input ns-input";
    monthControl.type = "month";
    monthControl.id = "effective-" + fieldId;
    monthControl.name = fieldId + "-effectiveMonth";
    monthControl.setAttribute("aria-label", field.label + "的開始月份");
    monthControl.setAttribute("title", field.effectiveMonthHelp);
    monthControl.value = override?.effectiveMonth ?? (!override && !preset ? savedFact?.validFrom : null) ?? "";
    const monthLabel = element("label", "responsibility-field", "開始月份（可留空）");
    monthLabel.append(monthControl);
    moreContent.append(monthLabel, responsibility);
    if (preset?.sourceExcerpt) {
      const sourceDetails = document.createElement("details");
      sourceDetails.className = "budget-source-details";
      sourceDetails.append(element("summary", "", "查看對話來源"));
      sourceDetails.append(element("p", "prefill-note", "「" + preset.sourceExcerpt + "」"));
      moreContent.append(sourceDetails);
    }
    moreDetails.append(moreContent);
    row.append(main, controls, moreDetails);

    const fieldError = element("p", "field-error ns-field__error", fieldErrors?.[fieldId] || "");
    fieldError.hidden = !fieldErrors?.[fieldId];
    fieldError.id = "error-" + fieldId;
    amount.setAttribute("aria-describedby", "help-" + fieldId + " error-" + fieldId);
    const errorRow = element("div", "field-error-row");
    errorRow.hidden = !fieldErrors?.[fieldId];
    errorRow.append(fieldError);
    fieldError.hidden = !fieldErrors?.[fieldId];

    row.append(errorRow);
    fieldList.append(row);
  }

  const actions = element("div", "form-actions");
  actions.append(element("span", "form-action-note", "按一次便會記錄；之後可在現況中更正或移除。"));
  const actionButtons = element("div", "form-action-buttons");
  const pause = element("button", "ns-button ns-button--quiet", "稍後再填");
  pause.type = "button";
  pause.setAttribute("aria-label", "稍後再填，暫時保留未記錄的內容");
  pause.addEventListener("click", () => pauseFormDraft(form, formElement, pause));
  const analyze = element("button", "ns-button ns-button--secondary", "試算（不保存）");
  analyze.type = "button";
  analyze.setAttribute("aria-label", "只計算這次填寫的資料，不會記錄下來");
  analyze.addEventListener("click", () => analyzeSessionForm(form, formElement, analyze, submit));
  const submit = element("button", "ns-button ns-button--primary", "記錄並查看計算");
  submit.type = "submit";
  submit.append(element("span", "send-arrow", "↗"));
  actionButtons.append(pause, analyze, submit);
  actions.append(actionButtons);
  formElement.append(actions);

  const tail = element("div", "form-tail");
  const sampleButton = element("button", "synthetic-fill ns-button ns-button--suggestion");
  sampleButton.type = "button";
  sampleButton.append(element("span", "synthetic-dot"), document.createTextNode("填入示範數字"));
  sampleButton.setAttribute("aria-label", "以示範金額填入表格");
  sampleButton.addEventListener("click", () => {
    const sampleValues = {
      monthly_income: "80000",
      current_rent: "20000",
      target_rent: "25000",
      monthly_commitments: "24000",
      care_education: "12000"
    };
    for (const [fieldId, value] of Object.entries(sampleValues)) {
      const input = formElement.elements.namedItem(fieldId);
      input.value = value;
      input.disabled = false;
    }
    const currentError = formElement.querySelector(".form-error-summary");
    currentError.hidden = false;
    currentError.textContent = "已填入示範金額；這些不是任何真實家庭的資料。";
    currentError.classList.add("sample-notice");
  });
  tail.append(sampleButton, element("span", "form-action-note", "所有示範金額都是虛構的"));
  const demoDetails = document.createElement("details");
  demoDetails.className = "budget-demo-details";
  demoDetails.append(element("summary", "", "本機示範資料"), element("p", "", "以下數字均為虛構。"), tail);
  formElement.append(demoDetails);

  formElement.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = readFormValues(form, formElement);
    const submitButton = formElement.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    setBusy(true);
    const thinking = addThinkingMessage();
    try {
      const result = await startAndReceiveRun("submit-form", {
        formId: form.formId,
        values
      }, (runEvent) => {
        if (runEvent.type === "thinking-summary") {
          const summary = thinking.querySelector(".message-content p");
          if (summary) summary.textContent = runEvent.text;
        } else if (runEvent.type === "tool-status" && runEvent.status === "running") {
          const summary = thinking.querySelector(".message-content p");
          if (summary) summary.textContent = runEvent.title + "…";
        }
      });
      thinking.remove();
      currentForm = null;
      latestSnapshot = await api("/api/state");
      renderResult(result, latestSnapshot);
      if (result.final?.text) appendMessage("assistant", result.final.text);
    } catch (error) {
      thinking.remove();
      const details = error.details ?? {};
      if (details.fieldErrors) {
        errorSummary.hidden = false;
        errorSummary.textContent = error.message + " 請查看下方標示。";
        for (const field of form.fields) {
          const message = details.fieldErrors[field.fieldId] || "";
          const messageNode = formElement.querySelector("#error-" + field.fieldId);
          messageNode.textContent = message;
          messageNode.hidden = !message;
          messageNode.closest(".field-error-row").hidden = !message;
        }
        errorSummary.scrollIntoView({ block: "nearest", behavior: "smooth" });
        submitButton.disabled = false;
      } else {
        errorSummary.hidden = false;
        errorSummary.textContent = error.message;
        submitButton.disabled = false;
      }
    } finally {
      activeRunController = null;
      activeRunId = null;
      cancelRequestedBeforeRunId = false;
      setBusy(false);
      if (submitButton.isConnected) submitButton.disabled = false;
    }
  });

  canvasContent.append(card);
  renderSessionNotes();
  card.append(formElement);
}

async function analyzeSessionForm(form, formElement, button, submitButton) {
  const values = readFormValues(form, formElement);
  button.disabled = true;
  submitButton.disabled = true;
  setBusy(true);
  const thinking = addThinkingMessage();
  const summary = thinking.querySelector(".message-content p");
  if (summary) summary.textContent = "正在檢查資料和計算結果；這次不會記錄資料。";
  try {
    const result = await api("/api/forms/analyze-session", { formId: form.formId, values });
    thinking.remove();
    renderSessionOnlyAnalysis(result, form);
    appendMessage("assistant", result.evidence.coverage === "insufficient"
      ? "這次整理已完成。有些重要資料還不清楚，所以未能計算每月剩餘金額；這次沒有記錄資料。"
      : "計算結果和所用資料已顯示。這次只是試算，沒有記錄資料。");
  } catch (error) {
    thinking.remove();
    const details = error.details ?? {};
    const errorSummary = formElement.querySelector(".form-error-summary");
    errorSummary.hidden = false;
    errorSummary.textContent = error.message + (details.fieldErrors ? " 請查看下方標示。" : "");
    for (const field of form.fields) {
      const message = details.fieldErrors?.[field.fieldId] || "";
      const messageNode = formElement.querySelector("#error-" + field.fieldId);
      messageNode.textContent = message;
      messageNode.hidden = !message;
      messageNode.closest(".field-error-row").hidden = !message;
    }
    errorSummary.scrollIntoView({ block: "nearest", behavior: "smooth" });
  } finally {
    setBusy(false);
    if (button.isConnected) button.disabled = false;
    if (submitButton.isConnected) submitButton.disabled = false;
  }
}

function renderSessionOnlyAnalysis(result, form) {
  canvasContent.replaceChildren();
  const card = element("section", "step-card ns-card ns-card--canvas");
  card.append(stepHeader("這次計算結果", "不會記錄", "只用你剛才填寫的資料；離開後不會加入計劃。"));
  const list = element("div", "candidate-list session-analysis-fields");
  for (const field of result.fields) {
    const row = element("div", "candidate-row");
    const content = document.createElement("div");
    content.append(element("div", "candidate-label", field.label));
    const valueText = field.status === "unknown"
      ? "暫時不清楚"
      : field.status === "not_provided"
        ? "尚未提供"
        : moneyFromCents(field.amountCents);
    content.append(element("div", "candidate-value", valueText));
    if (field.status === "provided") content.append(element("span", "receipt-field-status", "資料從哪裏來：" + (field.source === "你在共享 Canvas 表格提供" ? "你在表格中提供" : field.source)));
    if (field.status === "provided") {
      content.append(element("span", "receipt-field-status", "按你提供的數字記錄。"));
      if (field.effectiveMonth) content.append(element("span", "receipt-field-status", "開始月份：" + field.effectiveMonth));
    }
    if (field.ownerId || field.payerId) content.append(element("span", "receipt-field-status", "負責：「" + participantLabel(field.ownerId) + "」 · 付款：「" + participantLabel(field.payerId) + "」"));
    const badgeLabel = field.status === "unknown" ? "不清楚" : field.status === "not_provided" ? "尚未提供" : "只計算這次";
    row.append(content, element("span", field.status === "provided" ? "ns-badge ns-badge--pending" : "ns-badge ns-badge--unknown", badgeLabel));
    list.append(row);
  }
  const disclosure = element("div", "model-disclosure");
  disclosure.append(element("b", "", "資料說明"), document.createTextNode("空白不代表零；這次計算沒有改動你的計劃。"));
  card.append(disclosure, list, renderAnalysis(result.evidence));
  const actions = element("div", "candidate-actions");
  const edit = element("button", "ns-button ns-button--secondary", "返回修改");
  edit.type = "button";
  edit.addEventListener("click", () => renderForm(form, form.prefill, result.fields, null));
  const finish = element("button", "ns-button ns-button--quiet", "結束這次整理");
  finish.type = "button";
  finish.addEventListener("click", () => window.location.reload());
  actions.append(edit, finish);
  card.append(actions);
  canvasContent.append(card);
}

async function pauseFormDraft(form, formElement, button) {
  button.disabled = true;
  const submit = formElement.querySelector('button[type="submit"]');
  if (submit) submit.disabled = true;
  try {
    const result = await api("/api/forms/pause", {
      formId: form.formId,
      values: readFormValues(form, formElement)
    });
    sessionDraftSummary = result.summary;
    currentForm = null;
    const snapshot = await api("/api/state");
    latestSnapshot = snapshot;
    renderSavedState(snapshot);
    renderSessionDraftCard(sessionDraftSummary);
    appendMessage("assistant", "已暫時離開這份表格。未填的欄位仍然留白，草稿只會保留在這次使用中，不會加入計劃。你可以稍後繼續填寫。 ");
  } catch (error) {
    showToast(error.message, true);
    button.disabled = false;
    if (submit) submit.disabled = false;
  }
}

function renderSessionDraftCard(summary) {
  canvasContent.querySelector("#session-draft-card")?.remove();
  if (!summary) return;
  const card = element("section", "step-card ns-card ns-card--canvas ns-session-draft-card");
  card.id = "session-draft-card";
  card.append(stepHeader(
    "未完成的表格",
    "只在這次使用",
    "這份草稿還未加入計劃。留白表示你還未填寫；選「我不清楚」才表示你不知道答案。"
  ));
  const detail = element("p", "session-draft-detail", "已整理 " + summary.answeredCount + " 項資料；還未確認計劃包括哪些人。關閉再開 North Star 後，這份草稿會消失。");
  const actions = element("div", "ns-session-note__actions");
  const resume = element("button", "ns-button ns-button--secondary", "繼續填寫");
  resume.type = "button";
  resume.addEventListener("click", async () => {
    resume.disabled = true;
    try {
      const draft = await api("/api/forms/resume", {});
      sessionDraftSummary = null;
      currentForm = draft.form;
      renderForm(draft.form, draft.prefill, draft.values, null, null);
      appendMessage("assistant", "已取回這次使用中的表格草稿。原有資料和資料來源都會保留；你可以繼續填寫、修改，或稍後再繼續。");
    } catch (error) {
      resume.disabled = false;
      showToast(error.message, true);
    }
  });
  const discard = element("button", "ns-button ns-button--danger", "刪除草稿");
  discard.type = "button";
  discard.addEventListener("click", () => {
    if (card.querySelector(".session-draft-confirm")) return;
    const confirmation = element("div", "session-draft-confirm");
    confirmation.append(element("span", "", "這份草稿還未加入計劃；刪除後不能取回。"));
    const confirm = element("button", "ns-button ns-button--danger", "確認刪除草稿");
    confirm.type = "button";
    confirm.addEventListener("click", async () => {
      confirm.disabled = true;
      try {
        await api("/api/forms/discard", {});
        sessionDraftSummary = null;
        currentForm = null;
        renderSessionDraftCard(null);
        showToast("草稿已刪除。", false);
      } catch (error) {
        confirm.disabled = false;
        showToast(error.message, true);
      }
    });
    confirmation.append(confirm);
    card.append(confirmation);
  });
  actions.append(resume, discard);
  card.append(detail, actions);
  canvasContent.insertBefore(card, canvasContent.firstChild);
}

function readFormValues(form, formElement) {
  const values = {};
  for (const field of form.fields) {
    const amount = formElement.elements.namedItem(field.fieldId);
    const effectiveMonth = formElement.elements.namedItem(field.fieldId + "-effectiveMonth").value;
    const ownerId = formElement.elements.namedItem(field.fieldId + "-ownerId").value || null;
    const payerId = formElement.elements.namedItem(field.fieldId + "-payerId").value || null;
    if (amount.value.trim()) values[field.fieldId] = {
      amount: amount.value.trim(),
      ownerId,
      payerId,
      ...(effectiveMonth ? { effectiveMonth } : {})
    };
  }
  return values;
}

function receiptRows(receipt, facts) {
  const rows = element("div", "receipt-rows");
  const sourceFacts = facts ?? {};
  const appendLifecycle = (value, { source }) => {
    if (source) {
      const readableSource = source.includes("規劃對話") || source === "你在對話中提供"
        ? "你在對話中提供"
        : source.includes("Canvas 表格") ? "你在表格中提供" : source;
      value.append(element("span", "receipt-field-status", "資料從哪裏來：" + readableSource));
    }
    value.append(element("span", "receipt-field-status", receipt.command === "undo-conversation-fact-auto-save" ? "已按你的要求撤回" : "已記錄在目前計劃"));
  };
  for (const changed of receipt.changedFields) {
    if (changed.status === "removed") {
      const row = element("div", "receipt-row ns-receipt-row");
      row.append(element("span", "receipt-field-label ns-receipt-row__label", fieldLabels[changed.fieldId] || changed.fieldId));
      const value = element("strong", "receipt-field-value", "已撤回剛才的記錄");
      value.append(element("span", "receipt-field-status", "這項資料不再用於目前計劃。"));
      row.append(value);
      rows.append(row);
      continue;
    }
    if (changed.fieldId === "household_member_removed") {
      const row = element("div", "receipt-row ns-receipt-row");
      row.append(element("span", "receipt-field-label ns-receipt-row__label", householdRelationshipLabel(changed.relationship) + " " + changed.memberOrdinal));
      const value = element("strong", "receipt-field-value");
      value.append(document.createTextNode("已從目前計劃移除"));
      value.append(element("span", "receipt-field-status", "記下的年齡：「" + ageObservationLabel(changed.ageObservation) + "」"));
      value.append(element("span", "receipt-field-status", "之前的記錄仍在；不會用來計算每月收支"));
      appendLifecycle(value, { source: changed.sourceLabel });
      value.classList.add("ns-receipt-row__value");
      row.append(value);
      rows.append(row);
      continue;
    }
    if (changed.fieldId === "household_member_inclusion") {
      const row = element("div", "receipt-row ns-receipt-row");
      row.append(element("span", "receipt-field-label ns-receipt-row__label", householdRelationshipLabel(changed.relationship) + " " + changed.memberOrdinal + " · 是否加入計劃"));
      const value = element("strong", "receipt-field-value");
      value.append(document.createTextNode(changed.status === "included" ? "已加入這份計劃" : "暫不加入這份計劃"));
      value.append(element("span", "receipt-field-status", "已記錄 · 不會自動把收入、開支或財物分給成員"));
      appendLifecycle(value, { source: changed.sourceLabel });
      value.classList.add("ns-receipt-row__value");
      row.append(value);
      rows.append(row);
      continue;
    }
    if (changed.fieldId === "household_completeness") {
      const row = element("div", "receipt-row ns-receipt-row");
      row.append(element("span", "receipt-field-label ns-receipt-row__label", "家庭成員都列出來了嗎？"));
      const understood = householdCompletenessLabel(changed.status);
      const value = element("strong", "receipt-field-value", understood);
      appendLifecycle(value, { source: changed.sourceLabel });
      row.append(value);
      rows.append(row);
      continue;
    }
    if (changed.fieldId === "household_member") {
      const row = element("div", "receipt-row ns-receipt-row");
      row.append(element("span", "receipt-field-label ns-receipt-row__label", householdRelationshipLabel(changed.relationship)));
      const value = element("strong", "receipt-field-value");
      value.append(document.createTextNode("已記錄家庭關係"));
      value.append(element("span", "receipt-field-status", "記下的年齡：「" + ageObservationLabel(changed.ageObservation) + "」"));
      value.append(element("span", "receipt-field-status", "姓名和出生日期未提供"));
      value.append(element("span", "receipt-field-status", "還未確認是否加入計劃"));
      value.append(element("span", "receipt-field-status", "不會用來計算每月收支"));
      appendLifecycle(value, { source: changed.sourceLabel });
      value.classList.add("ns-receipt-row__value");
      row.append(value);
      rows.append(row);
      continue;
    }
    const fact = sourceFacts[changed.fieldId];
    const row = element("div", "receipt-row ns-receipt-row");
    row.append(element("span", "receipt-field-label ns-receipt-row__label", fieldLabels[changed.fieldId] || changed.fieldId));
    const value = element("strong", "receipt-field-value");
    const amount = fact ? fact.amountCents : changed.amountCents;
    const isScope = changed.fieldId === "planning_scope";
    const understood = isScope
      ? planningScopeLabel(changed.status)
      : (amount === null || amount === undefined ? "暫時不清楚" : moneyFromCents(amount));
    value.append(document.createTextNode(understood));
    const sourceLabel = isScope ? changed.sourceLabel : (fact?.sourceLabel ?? changed.sourceLabel ?? "你在共享 Canvas 表格提供");
    appendLifecycle(value, { source: sourceLabel });
    if (changed.fieldId !== "planning_scope") {
      if (fact?.validFrom) value.append(element("span", "receipt-field-status", "開始月份：" + fact.validFrom));
      const owner = fact?.ownerId ?? changed.ownerId;
      const payer = fact?.payerId ?? changed.payerId;
      if (owner || payer) value.append(element("span", "receipt-field-status", "負責：「" + participantLabel(owner) + "」 · 付款：「" + participantLabel(payer) + "」"));
      else value.append(element("span", "receipt-field-status", "還未選擇誰負責或付款。"));
    }
    value.classList.add("ns-receipt-row__value");
    row.append(value);
    rows.append(row);
  }
  return rows;
}

function renderResult(result, snapshot) {
  canvasContent.replaceChildren();
  const card = element("section", "step-card ns-card ns-card--receipt");
  const head = stepHeader("資料已記下", "完成", "你提供的資料已記錄在這部電腦；之後可以查看、更改或移除。", true);
  head.querySelector(".ns-badge").textContent = "已記錄";
  card.append(head);
  const banner = element("div", "receipt-banner");
  banner.append(element("span", "receipt-check", "✓"));
  const bannerText = document.createElement("div");
  bannerText.append(element("strong", "", result.replayed ? "這項資料早已記下" : "已記錄在這部電腦"));
  bannerText.append(element("small", "", "你可以在下方查看記錄。"));
  banner.append(bannerText);
  card.append(banner, receiptRows(result.receipt, snapshot.facts));
  if (result.evidence) card.append(renderAnalysis(result.evidence));
  else {
    const error = element("p", "analysis-missing", result.analysisError || "資料已記錄，但這次分析沒有完成。");
    card.append(error);
  }
  card.append(renderResultActions(result.evidence));
  canvasContent.append(card);
}

function renderResultActions(evidence) {
  const complete = evidence?.coverage === "complete_for_metric";
  const actions = element("div", "result-actions");
  const addAction = (label, action, variant = "secondary") => {
    const button = element("button", "ns-button ns-button--" + variant, label);
    button.type = "button";
    button.addEventListener("click", action);
    actions.append(button);
  };
  addAction(complete ? "更改收支資料" : "補充收支資料", () => { void workspaceTools.openBudgetEditor(); });
  if (complete) {
    addAction("比較另一安排", () => { void workspaceTools.renderScenarioForm(); }, "primary");
    addAction("查看計算用了哪些資料", () => {
      const details = canvasContent.querySelector(".ns-evidence-sources");
      if (!details) return showToast("目前沒有完整的資料清單。", true);
      details.open = true;
      details.scrollIntoView({ block: "center", behavior: "smooth" });
      details.querySelector("summary")?.focus();
    });
  }
  return actions;
}

function renderAnalysis(evidence, { compact = false } = {}) {
  const card = element("section", "analysis-card ns-card ns-card--insight" + (compact ? " analysis-card--compact" : ""));
  const title = element("div", "analysis-title-line");
  title.append(element("h4", "", "每月收入減開支後的餘額"));
  title.append(element("span", "", evidence.coverage === "insufficient" ? "資料不足" : "電腦計算"));
  card.append(title);

  if (evidence.coverage === "insufficient") {
    const missing = element("div", "analysis-missing");
    missing.append(element("strong", "", "目前還不能計算每月餘額"));
    missing.append(document.createTextNode("以下資料目前還未提供；不會當作零："));
    const list = document.createElement("ul");
    for (const field of evidence.missingFields) list.append(element("li", "", field.label));
    missing.append(list);
    card.append(missing);
  } else {
    card.append(element("p", "analysis-kicker", "按已列資料計算的每月餘額"));
    const amount = element("div", "analysis-number" + (BigInt(evidence.valueCents) < 0n ? " negative" : ""));
    amount.append(element("strong", "ns-metric__value", moneyFromCents(evidence.valueCents)));
    amount.append(element("em", "", "每月"));
    card.append(amount);
    card.append(element("p", "analysis-caption", "結果只按目前記錄的項目計算；未列出的收支不包括在內，也不代表完整家庭預算。"));

    const visualization = renderCashflowEvidence(evidence, { element, moneyFromCents });
    if (visualization) card.append(visualization);

    const breakdown = element("div", "cashflow-breakdown");
    const components = Object.fromEntries(evidence.components.map((item) => [item.fieldId, item]));
    const events = evidence.flowEvents ?? [];
    if (events.length > 0) {
      const renderSeries = (series, title, totalLabel, totalCents) => {
        const seriesEvents = events.filter((event) => event.series === series);
        if (seriesEvents.length === 0) return;
        breakdown.append(element("p", "analysis-kicker", title));
        for (const event of seriesEvents) {
          const signedCents = BigInt(event.amountCents);
          const amountCents = (signedCents < 0n ? -signedCents : signedCents).toString();
          addCashflowRow(breakdown, event.label, amountCents, signedCents < 0n ? "−" : "+", event);
        }
        const total = element("div", "cashflow-row total");
        total.append(element("span", "", totalLabel), element("strong", "", moneyFromCents(totalCents)));
        breakdown.append(total);
      };
      if (evidence.current) renderSeries("current", "按目前租金計算", "目前安排的每月餘額", evidence.current.valueCents);
      renderSeries("proposed", "按新租金計算", "新安排的每月餘額", evidence.proposed.valueCents);
    } else {
      addCashflowRow(breakdown, "扣稅後收入", components.monthly_income?.amountCents, "+");
      addCashflowRow(breakdown, "搬屋後租金", components.target_rent?.amountCents, "−");
      addCashflowRow(breakdown, "其他主要開支", components.monthly_commitments?.amountCents, "−");
      addCashflowRow(breakdown, "孩子照顧和教育費", components.care_education?.amountCents, "−");
      if (evidence.current) {
        addCashflowRow(breakdown, "目前租金下的每月餘額", evidence.current.valueCents, "=");
      }
      const total = element("div", "cashflow-row total");
      total.append(element("span", "", "搬屋後的每月餘額"), element("strong", "", moneyFromCents(evidence.proposed.valueCents)));
      breakdown.append(total);
    }
    if (compact) {
      const detail = document.createElement("details");
      detail.className = "analysis-breakdown-details";
      detail.append(element("summary", "", "查看收入、支出和計算項目"), breakdown);
      card.append(detail);
    } else {
      card.append(breakdown);
    }
  }

  const details = document.createElement("details");
  details.className = "analysis-limitations";
  const summary = document.createElement("summary");
  summary.textContent = "怎樣計算和要留意的事";
  details.append(summary);
  const limits = document.createElement("ul");
  for (const limitation of evidence.limitations) limits.append(element("li", "", limitation));
  details.append(limits);
  card.append(details);

  const sourceMeta = element("div", "source-meta");
  sourceMeta.append(element("span", "", "計算方法：示範版 " + evidence.calcPolicyId.replace(/^.*-demo-/u, "")));
  sourceMeta.append(element("span", "", "用了 " + evidence.sourceFactIds.length + " 項已記錄資料"));
  card.append(sourceMeta);
  if (compact && evidence.coverage === "complete_for_metric") {
    const actions = element("div", "result-actions");
    const compare = element("button", "ns-button ns-button--secondary", "比較另一安排");
    compare.type = "button";
    compare.addEventListener("click", () => { void workspaceTools.renderScenarioForm(); });
    actions.append(compare);
    card.append(actions);
  }
  return card;
}

function renderPlanSummaryStats(snapshot, goals, savedDataCount) {
  const actions = (snapshot.planning?.actionItems ?? []).filter((item) => item.status === "open" || item.status === "in_progress");
  const stats = element("div", "plan-summary-stats");
  const addStat = (label, value, detail) => {
    const stat = element("div", "plan-summary-stat");
    stat.append(element("span", "plan-summary-stat__label", label));
    stat.append(element("strong", "plan-summary-stat__value", String(value)));
    stat.append(element("small", "plan-summary-stat__detail", detail));
    stats.append(stat);
  };
  addStat("已保存目標", goals.length, "可同時管理多個方向");
  addStat("財務記錄", savedDataCount, "只計已保存項目");
  addStat("待辦行動", actions.length, "已接受的下一步");
  return stats;
}

function renderCashflowInputStatus(facts) {
  const requiredFields = ["monthly_income", "target_rent", "monthly_commitments", "care_education"];
  const groups = [
    { id: "provided", label: "已有記錄", count: 0 },
    { id: "missing", label: "尚未提供", count: 0 }
  ];
  for (const fieldId of requiredFields) {
    const fact = facts[fieldId];
    const groupId = fact && fact.amountCents !== null ? "provided" : "missing";
    groups.find((group) => group.id === groupId).count += 1;
  }

  const section = element("section", "plan-summary-chart ns-card ns-card--canvas");
  const heading = element("h3", "plan-summary-chart__title", "每月收支資料概況");
  heading.id = "cashflow-input-status-title";
  section.setAttribute("aria-labelledby", heading.id);
  section.append(heading);
  section.append(element("p", "plan-summary-chart__meta", "目前計劃 · 4 項餘額計算資料 · 不代表整體財務完整度"));
  const rows = element("div", "plan-summary-chart__rows");
  const summary = groups.filter((group) => group.count > 0).map((group) => group.label + " " + group.count + " 項").join("；") || "尚未提供資料";
  rows.setAttribute("role", "img");
  rows.setAttribute("aria-label", summary + "。每月餘額計算所需資料，共四項欄位。");
  for (const group of groups) {
    if (!group.count) continue;
    const row = element("div", "plan-summary-chart__row");
    row.append(element("span", "plan-summary-chart__label", group.label));
    const track = element("span", "plan-summary-chart__track");
    track.setAttribute("aria-hidden", "true");
    const fill = element("span", "plan-summary-chart__fill plan-summary-chart__fill--" + group.id);
    fill.style.setProperty("--summary-chart-value", String((group.count / requiredFields.length) * 100) + "%");
    track.append(fill);
    row.append(track, element("strong", "plan-summary-chart__count", group.count + " / 4"));
    rows.append(row);
  }
  section.append(rows);
  section.append(element("p", "plan-summary-chart__note", "只檢視收入、租金、其他主要開支及照顧／教育費；未知、不想提供及未提供都不會當作零。"));
  return section;
}

function renderGoalStatusChart(goals) {
  if (!goals.length) {
    const section = element("section", "plan-summary-direction ns-card ns-card--canvas");
    section.append(element("h3", "plan-summary-chart__title", "目前方向"));
    section.append(element("p", "plan-summary-chart__note", "還未保存目標。可以先檢視現況，也可以慢慢探索想準備的事。"));
    const action = element("button", "ns-button ns-button--quiet ns-button--compact", "和策劃師探索方向");
    action.type = "button";
    action.addEventListener("click", () => queueAdvisorPrompt("我暫時沒有明確的財務目標，想先檢視目前狀況，再慢慢找出適合我的方向。"));
    section.append(action);
    return section;
  }

  const statusLabels = { active: "進行中", paused: "暫停", completed: "已完成", abandoned: "已放棄" };
  const counts = new Map();
  for (const goal of goals) counts.set(goal.revision.status, (counts.get(goal.revision.status) ?? 0) + 1);
  const section = element("section", "plan-summary-chart ns-card ns-card--canvas");
  const heading = element("h3", "plan-summary-chart__title", "目標狀態");
  heading.id = "goal-status-title";
  section.setAttribute("aria-labelledby", heading.id);
  section.append(heading);
  section.append(element("p", "plan-summary-chart__meta", "目前計劃 · " + goals.length + " 個目標 · 單位：個目標"));
  const rows = element("div", "plan-summary-chart__rows");
  const summary = [...counts].map(([status, count]) => (statusLabels[status] ?? "其他狀態") + " " + count + " 個").join("；");
  rows.setAttribute("role", "img");
  rows.setAttribute("aria-label", "目標狀態分佈：" + summary + "。這是狀態數量，不是目標完成度評分。");
  for (const [status, count] of counts) {
    const row = element("div", "plan-summary-chart__row");
    row.append(element("span", "plan-summary-chart__label", statusLabels[status] ?? "其他狀態"));
    const track = element("span", "plan-summary-chart__track");
    track.setAttribute("aria-hidden", "true");
    const fill = element("span", "plan-summary-chart__fill plan-summary-chart__fill--goal");
    fill.style.setProperty("--summary-chart-value", String((count / goals.length) * 100) + "%");
    track.append(fill);
    row.append(track, element("strong", "plan-summary-chart__count", String(count)));
    rows.append(row);
  }
  section.append(rows);
  section.append(element("p", "plan-summary-chart__note", "只顯示已保存目標的狀態；不代表完成度或可行性評分。"));
  return section;
}

function renderAnalysisExplanation(explanation) {
  const card = element("section", "step-card ns-card ns-card--canvas");
  card.append(stepHeader("每月收入和開支是怎樣計算的", explanation.status === "available" ? "查看資料" : "暫無資料", "這次只查看，沒有更改資料。"));
  if (explanation.status !== "available" || !explanation.evidence) {
    card.append(element("p", "analysis-missing", explanation.message || "目前還沒有記錄，沒有計算資料可以查看。"));
    canvasContent.insertBefore(card, canvasContent.firstChild);
    return;
  }

  card.append(renderAnalysis(explanation.evidence));
  if (Array.isArray(explanation.sourceFacts) && explanation.sourceFacts.length > 0) {
    const sources = document.createElement("details");
    sources.className = "ns-evidence-sources";
    sources.append(element("summary", "", "逐項查看資料來源"));
    const list = document.createElement("ul");
    for (const fact of explanation.sourceFacts) {
      const item = document.createElement("li");
      const value = fact.amountCents === null ? "暫時不清楚" : moneyFromCents(fact.amountCents);
      const period = fact.validFrom ? " · 開始月份 " + fact.validFrom : " · 開始月份未填";
      item.textContent = [
        fieldLabels[fact.fieldId] || fact.fieldId,
        value,
        period,
        fact.sourceLabel
      ].filter(Boolean).join(" · ");
      list.append(item);
    }
    sources.append(list);
    card.append(sources);
  }
  canvasContent.insertBefore(card, canvasContent.firstChild);
}

function renderBudgetCoverage(coverage) {
  const card = element("section", "step-card ns-card ns-card--canvas");
  const header = stepHeader("你還可以補充的資料", "目前記錄", "以下內容按目前記錄整理；未提供的金額會留空。");
  header.querySelector(".ns-badge").className = "ns-badge";
  card.append(header);

  const scopeStatus = coverage.scopeStatus === "confirmed"
    ? "已確認計劃會包括哪些人；這不代表收入和開支都已填好。"
    : coverage.scopeStatus === "partial"
      ? "目前只列出部分家庭成員；不會猜測其他成員。"
      : "還未確認計劃會包括哪些人；填了幾項也不代表收入和開支都已填好。";
  card.append(element("p", "coverage-scope-note", scopeStatus));
  card.append(element("p", "coverage-scope-note", "家庭成員都列出來了嗎？「" + householdCompletenessLabel(coverage.householdCompleteness) + "」。這和計劃包括哪些人、收入和開支是否已填好是不同的事。"));

  const list = document.createElement("ul");
  list.className = "coverage-field-list";
  const statusLabels = {
    provided: ["ns-badge ns-badge--saved", "已填寫"],
    explicitly_unknown: ["ns-badge ns-badge--unknown", "未提供數值"],
    not_provided: ["ns-badge ns-badge--pending", "還未填寫"]
  };
  for (const field of coverage.fields ?? []) {
    const row = document.createElement("li");
    row.className = "coverage-field-row";
    const detail = element("div", "coverage-field-detail");
    detail.append(element("strong", "", field.label));
    const descriptors = [];
    if (field.requiredForAnalysis) descriptors.push("計算必填");
    if (field.effectiveMonth) descriptors.push("開始月份 " + field.effectiveMonth);
    if (field.sourceLabel) descriptors.push("來源：" + field.sourceLabel);
    else if (field.status === "not_provided") descriptors.push("目前還沒有記錄");
    if (descriptors.length) detail.append(element("span", "receipt-field-status", descriptors.join(" · ")));
    const [badgeClass, badgeLabel] = statusLabels[field.status] ?? statusLabels.not_provided;
    row.append(detail, element("span", badgeClass, badgeLabel));
    list.append(row);
  }
  card.append(list);

  const nextStep = element("div", "coverage-next-step");
  nextStep.append(element("p", "", coverage.counts?.requiredNotProvided
    ? "目前資料未足以計算。你可以先補充已掌握的數字；暫時沒有的項目留空即可。"
    : "計算需要的資料都已填寫；這不代表家庭資料已全部填齊。"));
  const edit = element("button", "ns-button ns-button--primary", "查看或更改資料");
  edit.type = "button";
  edit.addEventListener("click", () => { void workspaceTools.openBudgetEditor(); });
  nextStep.append(edit);
  card.append(nextStep);

  const sourceMeta = element("div", "source-meta");
  sourceMeta.append(element("span", "", coverage.revisionId ? "根據目前已記錄的資料" : "還未有已記錄的資料"));
  card.append(sourceMeta);
  canvasContent.insertBefore(card, canvasContent.firstChild);
}

function renderFinancialToolkitAnalysis(result) {
  const evidence = result?.evidence;
  if (!evidence?.analysis) return;
  const analysis = evidence.analysis;
  const card = element("section", "step-card ns-card ns-card--canvas");
  const state = analysis.status === "insufficient" ? "資料不足" : analysis.status === "partial" ? "部分資料" : "情境結果";
  card.append(stepHeader(evidence.packageTitle || "金融工具包分析", state, "只按已列明的用戶數字和假設計算；不保存為計劃資料，對話逐字稿仍依本機既有規則保存。"));
  const details = element("div", "saved-summary");
  const addMoney = (label, value, parent = details) => {
    if (value !== null && value !== undefined) addToolkitRow(parent, label, moneyFromCents(value));
  };
  const addText = (label, value) => {
    if (value !== null && value !== undefined && value !== "") addToolkitRow(details, label, value);
  };
  const addToolkitRow = (parent, label, value) => {
    const row = element("div", "saved-fact-row");
    row.append(element("span", "", label), element("strong", "", value));
    parent.append(row);
  };
  const percent = (basisPoints) => {
    if (basisPoints === null || basisPoints === undefined) return "未提供";
    const number = BigInt(basisPoints);
    const negative = number < 0n;
    const absolute = negative ? -number : number;
    return `${negative ? "-" : ""}${absolute / 100n}.${(absolute % 100n).toString().padStart(2, "0")}%`;
  };
  const toolkitChoiceLabel = (value) => ({
    available_now: "明確標示目前可用",
    restricted: "明確標示受限／鎖定",
    unknown: "可用性未知",
    life_protection: "人壽保障",
    medical_insurance: "醫療保險",
    annuity: "年金",
    reverse_mortgage: "逆按揭",
    other: "其他（目前不支援產品專屬分析）"
  })[value] ?? value;
  const addList = (title, items, describe) => {
    if (!Array.isArray(items) || !items.length) return;
    const section = element("section", "analysis-evidence-section");
    section.append(element("h3", "", title));
    const list = element("div", "saved-summary");
    for (const item of items) describe(item, list);
    section.append(list);
    card.append(section);
  };
  card.append(details);

  if (analysis.type === "property-mortgage-analysis") {
    addMoney("貸款本金", analysis.loanPrincipalCents);
    addMoney("每月按揭供款", analysis.monthlyMortgagePaymentCents);
    addMoney("每月供款加持有成本", analysis.monthlyMortgageAndOwnershipCashCents);
    addMoney("首期加成交費（初始現金）", analysis.upfrontCashRequiredCents);
    addMoney("按揭期內總利息", analysis.totalInterestOverLoanCents);
    addMoney("比較期間已還本金", analysis.principalRepaidWithinHorizonCents);
    addMoney("比較期間已付利息", analysis.interestPaidWithinHorizonCents);
    addMoney("比較期間末按揭餘額", analysis.finalBalanceCents);
    if (analysis.comparisons) {
      addMoney("供款期內每月置業現金流減租金", analysis.comparisons.monthlyOwnerCashDifferenceVsRentCents);
      addMoney("比較期間總現金支出差額", analysis.comparisons.outflowDifferenceWithinHorizonCents);
      card.append(element("p", "analysis-caption", analysis.comparisons.note));
    }
    addList("按揭供款（首 12 期）", analysis.schedulePreview, (item, parent) => {
      addToolkitRow(parent, `第 ${item.month} 期`, `供款 ${moneyFromCents(item.paymentCents)} · 本金 ${moneyFromCents(item.principalCents)} · 利息 ${moneyFromCents(item.interestCents)}`);
    });
  } else if (analysis.type === "debt-repayment-analysis") {
    addMoney("納入計算的債務結欠", analysis.includedStartingBalanceCents);
    addMoney("每月額外還款", analysis.monthlyExtraPaymentCents);
    addList("兩種還款排序情境", analysis.strategies, (item, parent) => {
      addToolkitRow(parent, item.strategy, item.paidOffMonth === null ? `600 個月後餘額 ${moneyFromCents(item.remainingBalanceCents)}` : `${item.paidOffMonth} 個月清還 · 總利息 ${moneyFromCents(item.totalInterestCents)}`);
      if (item.paidOffMonth !== null) addToolkitRow(parent, "情境總還款", moneyFromCents(item.totalPaidCents));
    });
  } else if (analysis.type === "investment-cashflow-analysis") {
    addText("投影期間", `${analysis.horizonMonths} 個月`);
    addMoney("已列投資項目現值合計", analysis.allocationBasisCents);
    addMoney("明確標示目前可用的已列資產值", analysis.knownAvailableAssetValueCents);
    addText("可用性資料", analysis.unknownAvailabilityCount
      ? `仍有 ${analysis.unknownAvailabilityCount} 項未知；另有 ${analysis.restrictedAvailabilityCount} 項明確受限。可用資產值只加總明確標示可用的項目。`
      : `所列項目的可用性均有標記；受限項目 ${analysis.restrictedAvailabilityCount} 項。`);
    addList("已列投資項目（只以此清單作比例分母）", analysis.positions, (item, parent) => {
      addToolkitRow(parent, `投資項目 ${item.position}`, `${moneyFromCents(item.currentValueCents)} · 配置 ${item.allocationBps === null ? "未定" : percent(item.allocationBps)}`);
      addToolkitRow(parent, "可用性", toolkitChoiceLabel(item.availability));
      addToolkitRow(parent, "每月供款／提款（負數代表提款）及投影值", `${moneyFromCents(item.monthlyNetFlowCents)} ／ ${moneyFromCents(item.projectedValueCents)}`);
      if (item.depletedAtMonth !== null) addToolkitRow(parent, "餘額耗盡月份", item.depletedAtMonth);
    });
  } else if (analysis.type === "retirement-milestone-analysis") {
    addText("距目標日期", `${analysis.monthsToTargetDate} 個月`);
    addMoney("目標日期資產投影", analysis.projectedAssetsAtTargetDateCents);
    addText("退休提款模型期間", `${analysis.monthsInRetirementModel} 個月`);
    addMoney("明列支出扣其他收入後的每月提款", analysis.monthlyPortfolioWithdrawalUnderInputsCents);
    addMoney("該提款情境所需起始資產現值", analysis.modelledStartingCapitalForStatedWithdrawalsCents);
    addMoney("投影資產減模型現值", analysis.differenceUnderStatedAssumptionsCents);
    addText("所列退休期提款狀態", analysis.requestedPeriodFundingStatus === "shortfall"
      ? `第 ${analysis.shortfallAtRetirementMonth} 個模型月出現短欠`
      : analysis.requestedPeriodFundingStatus === "no_portfolio_withdrawal_required" ? "按已列收支，不需由資產提款" : "按模型假設可覆蓋所列期間");
    addMoney("所列退休期末資產投影", analysis.endingAssetsAfterRequestedPeriodCents);
    addText("600 個月上限內提款可完整支援的月份", analysis.fullyFundedMonthsWithin600MonthModel === null
      ? "按已列收支，不需由資產提款"
      : analysis.runwayStatus === "funded_at_least_600_months" ? "至少 600 個月（模型上限）" : String(analysis.fullyFundedMonthsWithin600MonthModel));
    if (analysis.shortfallAtRetirementMonth !== null) addMoney(`第 ${analysis.shortfallAtRetirementMonth} 個模型月提款短欠`, analysis.shortfallAtRetirementMonthCents);
  } else if (analysis.type === "financial-product-quote-comparison") {
    addList("用戶提供的報價", analysis.quotes, (item, parent) => {
      addToolkitRow(parent, `報價 ${item.quote}`, item.productType ? toolkitChoiceLabel(item.productType) : "產品類別未確認");
      addMoney("列明逆按揭物業估值", item.propertyValueCents, parent);
      if (item.statedAnnualInterestRateBps !== null) addToolkitRow(parent, "列明年利率（只整理報價）", percent(item.statedAnnualInterestRateBps));
      addMoney("列明保障額", item.statedCoverageCents, parent);
      if (item.protectionTermMonths !== null) addToolkitRow(parent, "保障期", `${item.protectionTermMonths} 個月`);
      addMoney("每月保費／付款", item.statedMonthlyPremiumCents, parent);
      if (item.premiumTermMonths !== null) addToolkitRow(parent, "供款期", `${item.premiumTermMonths} 個月`);
      addMoney("每月年金／提款", item.statedMonthlyPayoutCents, parent);
      if (item.payoutTermMonths !== null) addToolkitRow(parent, "年金／提款期", `${item.payoutTermMonths} 個月`);
      addMoney("期間內每月保費／付款合計", item.recurringPremiumsOverTermCents, parent);
      addMoney("保費連同一次性成本合計", item.totalPremiumsIncludingUpfrontCents, parent);
      addMoney("期間內每月年金／提款合計", item.recurringPayoutsOverTermCents, parent);
      addMoney("收款連同一次性收款合計", item.totalPayoutsIncludingUpfrontCents, parent);
    });
    if (analysis.comparisonStatus === "single_quote_only") card.append(element("p", "analysis-caption", "目前只有一份報價，資料區只整理這份內容，尚未形成多份報價比較。"));
    if (analysis.comparisonStatus === "mixed_categories_not_directly_comparable") card.append(element("p", "analysis-caption", "報價產品類別不同；平台分別整理列明資料，不把保障額、付款或收款互相抵銷。"));
    card.append(element("p", "analysis-caption", analysis.note));
  } else if (analysis.type === "purchasing-power-stress-analysis") {
    addText("壓力測試期間", `${analysis.horizonMonths} 個月`);
    addMoney("目前每月收支差額", analysis.currentMonthlyBalanceCents);
    addMoney("未來每月收入（名義）", analysis.futureMonthlyIncomeNominalCents);
    addMoney("未來每月支出（名義）", analysis.futureMonthlyExpensesNominalCents);
    addMoney("未來每月差額（名義）", analysis.futureMonthlyBalanceNominalCents);
    addMoney("未來每月差額（目前購買力）", analysis.futureMonthlyBalanceInCurrentPurchasingPowerCents);
    if (analysis.assetReturnScenario) {
      const scenario = analysis.assetReturnScenario;
      addMoney("另列可投資資產現值", scenario.startingAssetsCents);
      addText("基準／壓力年回報", `${percent(scenario.baselineAnnualReturnBps)} ／ ${percent(scenario.stressAnnualReturnBps)}`);
      addToolkitRow(details, "基準回報下資產名義值／實質值", `${moneyFromCents(scenario.baselineFutureValueNominalCents)} ／ ${moneyFromCents(scenario.baselineFutureValueRealCents)}`);
      addToolkitRow(details, "壓力回報下資產名義值／實質值", `${moneyFromCents(scenario.stressFutureValueNominalCents)} ／ ${moneyFromCents(scenario.stressFutureValueRealCents)}`);
      addMoney("壓力減基準（名義）", scenario.stressMinusBaselineNominalCents);
      addMoney("壓力減基準（目前購買力）", scenario.stressMinusBaselineRealCents);
      addToolkitRow(details, "資產口徑", "不包括未列明的供款、提款或月度收支差額");
    }
  }

  if (analysis.missingFields?.length) {
    const fieldLabels = new Map((evidence.fieldCatalog ?? []).map((field) => [field.id, field.label]));
    card.append(element("p", "analysis-missing", analysis.message || `仍缺少：${analysis.missingFields.map((fieldId) => fieldLabels.get(fieldId) || fieldId).join("、")}`));
  }
  if (evidence.inputs?.length) {
    const sources = element("details", "analysis-source-details");
    sources.append(element("summary", "", "查看輸入和原話來源"));
    const sourceList = element("div", "saved-summary");
    for (const input of evidence.inputs) {
      const shownValue = input.unit === "enum"
        ? toolkitChoiceLabel(input.value)
        : input.unit === "money" || input.unit === "signed-money"
        ? moneyFromCents(input.value)
        : input.unit === "percent" ? percent(input.value) : `${input.value} 個月`;
      addToolkitRow(sourceList, input.label || input.fieldId, shownValue);
      sourceList.append(element("p", "analysis-caption", input.sourceExcerpt));
    }
    sources.append(sourceList);
    card.append(sources);
  }
  if (evidence.limitations?.length) {
    const limits = element("ul", "analysis-limitations");
    for (const limitation of evidence.limitations) limits.append(element("li", "", limitation));
    card.append(limits);
  }
  card.append(element("p", "analysis-caption", `計算版本：${evidence.calcPolicyId} · 財務審閱：${evidence.calcPolicyReviewStatus}`));
  canvasContent.replaceChildren(card);
}

function renderPlatformCapabilityResult(result) {
  if (!result || typeof result !== "object") return;
  if (result.type === "capability-error") {
    const card = element("section", "step-card ns-card ns-card--canvas");
    card.append(stepHeader("資料需要再檢查", "未完成", "這次沒有把資料記錄到目前計劃。"));
    card.append(element("p", "analysis-missing", result.message || "請補充資料後再試。"));
    canvasContent.replaceChildren(card);
    return;
  }
  if (result.type === "session-note") {
    const card = element("section", "step-card ns-card ns-card--canvas");
    card.append(stepHeader("這次對話筆記", "只查看", "這項筆記只留在這次使用中，不會加入家庭計劃。"));
    card.append(element("p", "analysis-caption", result.note?.text || "找不到這項筆記。"));
    canvasContent.replaceChildren(card);
    return;
  }
  if (result.type === "session-note-list") {
    const card = element("section", "step-card ns-card ns-card--canvas");
    card.append(stepHeader("這次對話筆記", "只查看", "這些筆記只留在這次使用中。"));
    if (result.notes?.length) {
      for (const note of result.notes) card.append(element("p", "analysis-caption", note.text));
    } else {
      card.append(element("p", "analysis-caption", "目前沒有對話筆記。"));
    }
    canvasContent.replaceChildren(card);
    return;
  }
  if (result.type === "analysis-explanation") {
    renderAnalysisExplanation(result);
    return;
  }
  if (result.type === "toolkit-analysis") {
    renderFinancialToolkitAnalysis(result);
    return;
  }
  if (result.type === "cashflow-analysis" && result.evidence) {
    const card = element("section", "step-card ns-card ns-card--canvas");
    card.append(stepHeader("每月收入和開支計算", result.evidence.coverage === "insufficient" ? "資料不足" : "查看資料", "按目前已記錄的資料計算；沒有更改計劃內容。"));
    card.append(renderAnalysis(result.evidence));
    canvasContent.replaceChildren(card);
    return;
  }
  if (result.type === "session-draft-summary") {
    if (result.summary) {
      renderSessionDraftCard(result.summary);
    } else {
      const card = element("section", "step-card ns-card ns-card--canvas");
      card.append(stepHeader("未完成的表格", "查看資料", "這次使用沒有未完成的表格草稿。"));
      canvasContent.replaceChildren(card);
    }
    return;
  }
  if (result.type === "household-member-save" && result.status === "needs_review") {
    const card = element("section", "step-card ns-card ns-card--canvas");
    card.append(stepHeader("家庭關係資料", "尚未記錄", "這次沒有記錄家庭關係。"));
    card.append(element("p", "analysis-missing", result.message || "我需要先確認這項資料。"));
    canvasContent.replaceChildren(card);
    return;
  }
  if (result.type === "budget-coverage") {
    renderBudgetCoverage(result);
    return;
  }
  if (result.type === "form-schema" && result.form) {
    currentForm = result.form;
    renderForm(result.form, {}, null, null);
    return;
  }
  if (result.type === "metric-explanation" && result.evidence) {
    renderAnalysisExplanation({ status: result.evidence.coverage === "complete_for_metric" ? "available" : "insufficient", evidence: result.evidence });
    return;
  }

  const titles = {
    "plan-summary": "目前計劃資料",
    "scope-summary": "這份計劃包括哪些人",
    "goals-summary": "已記錄的目標",
    "assets-liabilities-summary": "財物和欠款記錄",
    "revision-summary": "計劃更新記錄",
    "evidence-trace": "資料來源",
    "assumption-list": "計算方法和要留意的事",
    "scenario-comparison": "安排比較",
    "scenario-review": "已記錄的新安排",
    "receipt": "記錄結果"
  };
  const card = element("section", "step-card ns-card ns-card--canvas");
  card.append(stepHeader(titles[result.type] || "計劃資料", "查看資料", "資料來自目前計劃；這次沒有更改已記錄的資料。"));
  const details = element("div", "saved-summary");
  const addRow = (label, value) => {
    if (value === null || value === undefined || value === "") return;
    const row = element("div", "saved-fact-row");
    row.append(element("span", "", label), element("strong", "", String(value)));
    details.append(row);
  };
  const showFact = (fact) => {
    addRow(fieldLabels[fact.fieldId] || fact.fieldId || "資料項目", fact.amountCents === null ? "暫時不清楚" : moneyFromCents(fact.amountCents));
    addRow("資料狀態", fact.status === "saved" ? "已記錄" : fact.status || "未提供");
    if (fact.sourceLabel) addRow("資料從哪裏來", fact.sourceLabel);
    if (fact.validFrom) addRow("開始月份", fact.validFrom);
  };
  const showComparison = (label, evidence) => {
    if (!evidence) return;
    addRow("安排", label === "方案 A" ? "目前安排" : label === "方案 B" ? "新安排" : label);
    addRow("資料情況", evidence.coverage === "complete_for_metric" ? "可比較" : "資料不足");
    if (evidence.baseline?.valueCents !== undefined) addRow("目前安排每月剩餘", moneyFromCents(evidence.baseline.valueCents));
    if (evidence.proposed?.valueCents !== undefined) addRow("新安排每月剩餘", moneyFromCents(evidence.proposed.valueCents));
    if (evidence.deltaCents !== undefined) addRow("兩者相差", moneyFromCents(evidence.deltaCents));
    for (const missing of evidence.proposed?.missingFields ?? []) addRow("還要提供", missing.label);
  };

  if (result.type === "plan-summary") {
    addRow("更新次數", result.revisionNumber || "還沒有記錄");
    addRow("這份計劃包括哪些人", planningScopeLabel(result.scopeStatus));
    addRow("家庭成員都列出來了嗎？", householdCompletenessLabel(result.householdCompleteness));
    addRow("已記錄的收入和開支", result.factCount);
    addRow("已記錄家庭成員", result.memberCount);
    addRow("記錄結果", result.receiptCount);
    addRow("已比較的新安排", result.scenarioCount);
    addRow("現金餘額記錄", result.actualObservationCount);
  } else if (result.type === "scope-summary") {
    addRow("這份計劃包括哪些人", planningScopeLabel(result.status));
    addRow("家庭成員都列出來了嗎？", householdCompletenessLabel(result.householdCompleteness));
    addRow("已記錄成員", result.participantCount);
    for (const person of result.participants ?? []) addRow("家庭成員", householdRelationshipLabel(person.relationship) + " · " + planningInclusionLabel(person.planningInclusion));
  } else if (result.type === "goals-summary") {
    addRow("目標", result.status === "not_recorded" ? "尚未記錄" : "已記錄");
    addRow("說明", result.message);
  } else if (result.type === "assets-liabilities-summary") {
    addRow("財物資料", result.assetCoverage === "not_collected" ? "還未收集" : "只有個別現金記錄，不能代表全部財物");
    for (const asset of result.assets ?? []) {
      addRow(asset.label || "現金記錄", moneyFromCents(asset.amountCents) + " · " + asset.asOfDate);
    }
    addRow("欠款資料", result.liabilityCoverage === "not_collected" ? "還未收集" : "已記錄");
    addRow("總額", "資料未齊，暫時不能計算全部財物或欠款的總額");
  } else if (result.type === "revision-summary") {
    const revision = result.revision;
    if (!revision) addRow("計劃記錄", "還沒有記錄");
    else {
      addRow("更新次數", "第 " + revision.revisionNumber + " 次");
      addRow("更新時間", new Date(revision.createdAt).toLocaleString("zh-HK"));
      addRow("這份計劃包括哪些人", planningScopeLabel(revision.scopeStatus));
      for (const fact of revision.fields ?? []) showFact(fact);
    }
    if (result.receipt) addRow("記錄結果", "已記下 · 改了 " + result.receipt.changedFields.length + " 項");
  } else if (result.type === "evidence-trace") {
    if (result.type === "evidence-trace" && result.item?.fieldId) showFact(result.item);
    else addRow("資料種類", result.itemType || result.item?.command || "已找到");
    if (result.item?.sourceLabel) addRow("資料從哪裏來", result.item.sourceLabel);
    if (result.item?.revisionId) addRow("相關記錄", result.item.revisionId);
    if (result.item?.status) addRow("狀態", result.item.status);
  } else if (result.type === "assumption-list") {
    addRow("計算結果", "每月收入減開支後的餘額");
    addRow("計入了", result.included?.join("、"));
    addRow("沒有計入", result.excluded?.join("、"));
    addRow("檢查情況", result.reviewStatus === "pending-finance-review" ? "計算方法還未經專業人士檢查" : result.reviewStatus);
    for (const limit of result.limitations ?? []) addRow("要留意", limit);
  } else if (result.type === "scenario-comparison") {
    addRow("使用的記錄", result.baseRevisionId ? "目前這份記錄" : "還沒有記錄");
    for (const item of result.comparisons ?? []) showComparison(item.label, item.evidence);
  } else if (result.type === "scenario-review") {
    if (!(result.scenarios ?? []).length) addRow("新安排", "目前沒有已記錄的新安排");
    for (const scenario of result.scenarios ?? []) {
      const scenarioLabel = scenario.label === "方案 B" ? "新安排" : scenario.label;
      addRow("安排名稱", scenarioLabel);
      addRow("狀態", scenario.status === "adopted" ? "已加入計劃" : "已記錄，還未加入計劃");
      showComparison(scenarioLabel, scenario.evidence);
    }
  } else if (result.type === "receipt") {
    const receipt = result.receipt;
    if (receipt) {
      addRow("狀態", "已記錄");
      addRow("記錄次數", "第 " + receipt.revisionNumber + " 次");
      addRow("記錄時間", new Date(receipt.committedAt).toLocaleString("zh-HK"));
      addRow("改了哪些資料", (receipt.changedFields ?? []).map((field) => field.label || field.fieldId).join("、"));
    }
  }
  if (!details.childElementCount) addRow("結果", "目前沒有可顯示的資料。");
  card.append(details);
  if (result.readOnly !== false) card.append(element("p", "analysis-caption", "未記錄的資料保持空白，不會當作零。"));
  canvasContent.replaceChildren(card);
}

function renderToolWriteSummary(toolResults) {
  const rows = [];
  for (const item of toolResults ?? []) {
    const result = item?.result;
    if (item?.capabilityId === "intake.save_conversation_facts" && result?.type === "conversation-fact-save") {
      for (const field of result.fields ?? []) {
        const status = field.status === "saved" ? "已記下" : field.status === "already_saved" ? "早已記下" : "還未記錄，請先檢查";
        rows.push([field.label || fieldLabels[field.fieldId] || field.fieldId || "家庭資料", status]);
      }
    } else if (item?.capabilityId === "household.save_member_from_conversation" && result?.type === "household-member-save") {
      if (["saved", "already_saved"].includes(result.status) && result.member) {
      rows.push([householdRelationshipLabel(result.member.relationship) + (result.member.ageObservation ? " · 年齡「" + ageObservationLabel(result.member.ageObservation) + "」" : ""), result.status === "saved" ? "已記下" : "早已記下"]);
      } else if (result.status === "needs_review") {
        rows.push(["家庭關係資料", "還未記錄，仍需釐清"]);
      }
    } else if (item?.capabilityId === "actuals.record_observation") {
      const observation = result?.observation ?? result?.existingObservation;
      if (observation) {
        const scope = observation.scopeId === "cash_on_hand" ? "手頭現金" : (observation.accountLabel || "現金帳戶") + "餘額";
        const amount = moneyFromCents(observation.amountCents);
        const label = scope + " · " + observation.asOfDate + " · " + amount;
        rows.push([label, result.status === "needs_review" ? "還未記錄，請先檢查" : result.status === "already_saved" || result.replayed ? "早已記下" : "已記下"]);
      }
    } else if (item?.capabilityId === "cashflow.record_monthly_budget_batch" && result?.type === "monthly-cashflow-save") {
      for (const record of result.records ?? []) {
        const label = record.label + " · " + formatMinorCurrency(record.amountMinor, record.currency);
        rows.push([label, result.status === "unchanged" || result.replayed ? "早已記下" : "已記下"]);
      }
    } else if (item?.capabilityId === "cashflow.capture_pending_expenses" && result?.type === "pending-monthly-cashflow-captures") {
      for (const capture of result.captures ?? []) {
        const amount = capture.currency ? formatMinorCurrency(capture.amountMinor, capture.currency) : moneyFromCents(capture.amountMinor) + " · 幣別未提供";
        rows.push([capture.label + " · " + amount, "已保存，待釐清預算或實際"]);
      }
    }
  }
  if (rows.length === 0) return null;
  const card = element("section", "step-card ns-card ns-card--receipt");
  const allSaved = rows.every(([, status]) => ["已記下", "早已記下", "已保存，待釐清預算或實際"].includes(status));
  card.append(stepHeader("這次的記錄結果", allSaved ? "已保存" : "尚未記錄", "待釐清項目不會納入收支計算。", allSaved));
  const list = element("div", "saved-summary");
  for (const [label, status] of rows) {
    const row = element("div", "saved-fact-row");
    row.append(element("span", "", label), element("strong", "", status));
    list.append(row);
  }
  card.append(list);
  return card;
}

function prependToolWriteSummary(toolResults) {
  const card = renderToolWriteSummary(toolResults);
  if (card) canvasContent.insertBefore(card, canvasContent.firstChild);
}

function renderChartPresentation(presentation) {
  const titles = {
    cashflow_balance_comparison: "每月餘額比較",
    monthly_income_expense_breakdown: "每月收入與支出",
    cashflow_waterfall: "每月收入和開支明細",
    monthly_expense_breakdown: "每月支出分類",
    scenario_balance_comparison: "目前安排和新安排比較",
    cash_balance_history: "現金餘額走勢"
  };
  const title = titles[presentation.chartId] || "收入和開支圖表";
  const card = element("section", "step-card ns-card ns-card--canvas");
  const statusLabel = presentation.status === "available" ? "只查看" : presentation.status === "needs_user_input" ? "需要選擇" : "暫無資料";
  card.append(stepHeader(title, statusLabel, "按你已記錄的資料整理；這次沒有更改資料。"));
  const hasChartData = presentation.chartId === "cash_balance_history"
    ? Array.isArray(presentation.points)
    : presentation.chartId === "scenario_balance_comparison"
      ? Array.isArray(presentation.scenarios)
      : Boolean(presentation.evidence);
  if (presentation.status !== "available" || !hasChartData) {
    card.append(element("p", "analysis-missing", presentation.message || "目前資料不足，暫時無法繪製這張圖。"));
    if (Array.isArray(presentation.choices) && presentation.choices.length) {
      const choices = element("ul", "ns-chart-choice-list");
      for (const choice of presentation.choices) {
        const detail = choice.pointCount ? " · " + choice.pointCount + " 筆日期記錄" : "";
        choices.append(element("li", "", String(choice.label || "可選項目") + detail));
      }
      card.append(choices);
    }
    for (const field of presentation.missingFields ?? presentation.evidence?.missingFields ?? []) {
      card.append(element("p", "analysis-missing-item", field.label));
    }
  } else {
    let visualization = null;
    if (presentation.chartId === "cashflow_waterfall") {
      visualization = renderCashflowWaterfall(presentation.evidence, { element, moneyFromCents });
    } else if (presentation.chartId === "cash_balance_history") {
      visualization = renderCashBalanceHistory(presentation, { element, moneyFromCents });
    } else if (presentation.chartId === "scenario_balance_comparison" && Array.isArray(presentation.scenarios)) {
      visualization = element("div", "ns-scenario-chart-set");
      presentation.scenarios.forEach((scenario, index) => {
        const item = element("section", "ns-scenario-chart-set__item");
        const dateLabel = typeof scenario.createdAt === "string" ? " · " + scenario.createdAt.slice(0, 10) : "";
        item.append(element("h3", "ns-scenario-chart-set__title", scenario.label + dateLabel));
        const comparison = renderCashflowEvidence(scenario.evidence, {
          element,
          moneyFromCents,
          chartId: "cashflow_balance_comparison",
          anchorPrefix: "saved-scenario-" + index
        });
        if (comparison) item.append(comparison);
        if (Array.isArray(scenario.evidence?.limitations) && scenario.evidence.limitations.length) {
          item.append(element("p", "ns-evidence-provenance", scenario.evidence.limitations.join(" ")));
        }
        visualization.append(item);
      });
    } else {
      visualization = renderCashflowEvidence(presentation.evidence, { element, moneyFromCents, chartId: presentation.chartId });
    }
    if (visualization) card.append(visualization);
    else card.append(element("p", "analysis-missing", "目前沒有符合這張圖的完整資料；沒有用空白欄位代替零。"));
    if (presentation.chartId !== "cash_balance_history") {
      card.append(element("p", "analysis-caption", "圖表只顯示已列出的項目。打開資料說明，可查看每項資料從哪裏來和開始月份。"));
    }
  }
  canvasContent.replaceChildren(card);
}

function addCashflowRow(parent, label, cents, sign, attribution = null) {
  if (cents === null || cents === undefined) return;
  const row = element("div", "cashflow-row");
  const name = element("span", "cashflow-row-label", sign + " " + label);
  if (attribution) name.append(element("small", "cashflow-attribution", "擁有人：「" + participantLabel(attribution.ownerId) + "」 · 付款者：「" + participantLabel(attribution.payerId) + "」"));
  row.append(name, element("strong", "", moneyFromCents(cents)));
  parent.append(row);
}

function renderHouseholdProfile(profile) {
  const panel=document.querySelector("#household-profile");
  if (!panel) return;
  panel.hidden=!profile;
  const body=panel.querySelector("div");
  body.replaceChildren();
  if (!profile) return;
  const summary=panel.querySelector("summary");
  summary.textContent="家庭財務概況"+(profile.pending?" · 有開支待分類":"");
  for (const [key,title] of [["recorded","已有資料"],["listed","已列項目"],["unknown","未提供"]]) {
    const names=profile.topics.filter(t=>t.status===key).map(t=>t.label);
    if (!names.length) continue;
    const row=document.createElement("p");
    const label=document.createElement("strong");
    label.textContent=title+"　";
    row.append(label,names.join("、"));
    body.append(row);
  }
}

function renderSavedState(snapshot) {
  renderHouseholdProfile(snapshot.customerProfile);
  const activePlanName = document.querySelector("#active-plan-name");
  if (activePlanName) activePlanName.textContent = snapshot.plan.displayName || "未命名計劃";
  if (!snapshot.lastReceipt) return;
  canvasContent.replaceChildren();
  const facts = snapshot.facts || {};
  const values = Object.values(facts);
  const planning = snapshot.planning ?? {};
  const actualObservations = snapshot.actualObservations ?? [];
  const supersededActualIds = new Set(actualObservations.map((item) => item.supersedesObservationId).filter(Boolean));
  const currentActualCount = actualObservations.filter((item) => !supersededActualIds.has(item.observationId)).length;
  const goalRevisions = new Map((planning.goalRevisions ?? []).map((revision) => [revision.goalRevisionId, revision]));
  const goals = (planning.goals ?? []).map((goal) => ({ ...goal, revision: goalRevisions.get(goal.currentRevisionId) })).filter((goal) => goal.revision);
  const financialFacts = (planning.financialFacts ?? []).filter((fact) => fact.status === "saved");
  const financialItemRevisions = new Map((planning.financialItemRevisions ?? []).map((revision) => [revision.financialItemRevisionId, revision]));
  const activeFinancialItems = (planning.financialItems ?? []).filter((item) => financialItemRevisions.get(item.currentRevisionId)?.status === "active");
  const standaloneFinancialFacts = financialFacts.filter((fact) => !(fact.fieldId === "current_flow_amount" && fact.financialItemId));
  const savedDataCount = values.length + standaloneFinancialFacts.length + activeFinancialItems.length + currentActualCount;
  const currentAnalysis = snapshot.lastAnalysis?.revisionId === snapshot.plan.activeRevisionId ? snapshot.lastAnalysis : null;

  const overview = element("section", "plan-summary-overview ns-card ns-card--canvas");
  const overviewHead = element("div", "plan-summary-overview__head");
  const overviewTitle = document.createElement("div");
  overviewTitle.append(element("h3", "", "計劃一覽"));
  overviewTitle.append(element("p", "", "快速掌握已保存的方向和資料。"));
  overviewHead.append(overviewTitle, element("span", "ns-badge ns-badge--saved", "更新 #" + String(snapshot.plan.revisionNumber)));
  overview.append(overviewHead, renderPlanSummaryStats(snapshot, goals, savedDataCount));
  canvasContent.append(overview);
  if (currentAnalysis) canvasContent.append(renderAnalysis(currentAnalysis, { compact: true }));
  canvasContent.append(renderCashflowInputStatus(facts));
  canvasContent.append(renderGoalStatusChart(goals));

  const summary = element("section", "saved-summary");
  const summaryHead = element("div", "saved-summary-head");
  const titleWrap = document.createElement("div");
  titleWrap.append(element("h3", "", "這份計劃包括哪些人"));
  const scopeDescription = snapshot.plan.scopeStatus === "confirmed"
    ? "你已確認這份計劃包括哪些人。"
    : snapshot.plan.scopeStatus === "partial"
      ? "目前只列出部分家庭成員。"
      : "你還未確認這份計劃包括哪些人。";
  titleWrap.append(element("p", "", scopeDescription));
  if (snapshot.plan.householdCompleteness !== "unknown") {
    titleWrap.append(element("p", "", "家庭成員：「" + householdCompletenessLabel(snapshot.plan.householdCompleteness) + "」。"));
  }
  summaryHead.append(titleWrap);
  summary.append(summaryHead);
  for (const fieldId of Object.keys(fieldLabels)) {
    const fact = facts[fieldId];
    if (!fact) continue;
    const row = element("div", "saved-fact-row");
    row.append(element("span", "", fieldLabels[fieldId]));
    const detail = element("strong", "", fact.amountCents === null ? "未提供數值" : moneyFromCents(fact.amountCents));
    const readableSource = fact.sourceLabel === "你在對話中提供" || fact.sourceLabel?.includes("規劃對話")
      ? "你在對話中提供"
      : fact.sourceLabel === "你在共享 Canvas 表格提供" ? "你在表格中提供" : (fact.sourceLabel || "沒有說明資料來源");
    detail.append(element("span", "receipt-field-status", "資料從哪裏來：" + readableSource + (fact.validFrom ? " · 開始月份：" + fact.validFrom : "")));
    if (fact.ownerId || fact.payerId) detail.append(element("span", "receipt-field-status", "負責人：「" + participantLabel(fact.ownerId) + "」 · 付款者：「" + participantLabel(fact.payerId) + "」"));
    else detail.append(element("span", "receipt-field-status", "還未選擇誰負責和付款。"));
    row.append(detail);
    summary.append(row);
  }
  for (const [index, member] of (snapshot.members ?? []).entries()) {
    const row = element("div", "saved-fact-row");
    row.append(element("span", "", householdRelationshipLabel(member.relationship) + " " + String(index + 1)));
    const detailWrap = element("div", "saved-member-detail");
    const detail = element("strong", "", "姓名未提供 · 出生日期未提供");
    detail.append(element("span", "receipt-field-status", "記下的年齡：「" + ageObservationLabel(member.ageObservation) + "」"));
    const inclusionReceipt = [...(snapshot.receipts ?? [])].reverse().find((receipt) =>
      receipt.changedFields?.some((field) => field.fieldId === "household_member_inclusion" && field.personId === member.personId)
    );
    const inclusionSource = inclusionReceipt?.changedFields.find((field) => field.fieldId === "household_member_inclusion" && field.personId === member.personId)?.sourceLabel;
    detail.append(element("span", "receipt-field-status", "是否加入計劃：「" + planningInclusionLabel(member.planningInclusion) + "」" + (inclusionSource ? " · " + inclusionSource : " · 尚未選擇")));
    detail.append(element("span", "receipt-field-status", "這不代表所有收入和開支都已填好，也不會自動把收入或開支分給家庭成員。"));
    const inclusionActions = element("div", "member-scope-actions");
    const addInclusionAction = (label, targetStatus) => {
      const action = element("button", "ns-button ns-button--secondary ns-button--compact", label);
      action.type = "button";
      action.setAttribute("aria-label", label + "：" + householdRelationshipLabel(member.relationship) + " " + String(index + 1));
      action.addEventListener("click", async () => {
        action.disabled = true;
        try {
          const result = await api("/api/household/members/inclusion-preview", {
            personId: member.personId,
            planningInclusion: targetStatus
          });
          renderHouseholdMemberInclusionCandidate(result.candidate);
        } catch (error) {
          action.disabled = false;
          showToast(error.message, true);
        }
      });
      inclusionActions.append(action);
    };
    if (member.planningInclusion !== "included") addInclusionAction("加入這份計劃", "included");
    if (member.planningInclusion !== "excluded") addInclusionAction("不加入這份計劃", "excluded");
    const remove = element("button", "ns-button ns-button--danger ns-button--compact", "從計劃移除");
    remove.type = "button";
    remove.setAttribute("aria-label", "從計劃移除" + householdRelationshipLabel(member.relationship) + " " + String(index + 1));
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        const result = await api("/api/household/members/removal-preview", { personId: member.personId });
        renderHouseholdMemberRemovalCandidate(result.candidate);
      } catch (error) {
        remove.disabled = false;
        showToast(error.message, true);
      }
    });
    detailWrap.append(detail, inclusionActions, remove);
    row.append(detailWrap);
    summary.append(row);
  }
  const savedDetails = document.createElement("details");
  savedDetails.className = "plan-summary-details";
  savedDetails.append(element("summary", "", "查看資料來源與家庭範圍"));
  savedDetails.append(summary);

  const receipt = element("section", "step-card ns-card ns-card--receipt");
  const isConversationSave = snapshot.lastReceipt.command === "conversation-fact-auto-save";
  const wasUndo = snapshot.lastReceipt.command === "undo-conversation-fact-auto-save";
  const banner = element("div", "receipt-banner");
  banner.append(element("span", "receipt-check", "✓"));
  const label = document.createElement("div");
  label.append(element("strong", "", wasUndo ? "剛才的資料已取消記錄" : isConversationSave ? "資料已記下" : "已記在這部電腦"));
  if (isConversationSave) label.append(element("small", "", "已加入第 " + String(snapshot.plan.revisionNumber) + " 次更新。"));
  else if (!wasUndo) label.append(element("small", "", "來源和詳細內容可展開查看。"));
  banner.append(label);
  receipt.append(banner);
  if (!isConversationSave) {
    const receiptDetails = document.createElement("details");
    receiptDetails.className = "plan-summary-details plan-summary-details--receipt";
    receiptDetails.append(element("summary", "", "查看這次更新內容"));
    const receiptItems = receiptRows(snapshot.lastReceipt, facts);
    if (receiptItems) receiptDetails.append(receiptItems);
    receipt.append(receiptDetails);
  }
  if (isConversationSave && snapshot.lastReceipt.revisionId === snapshot.plan.activeRevisionId) {
    const undo = element("button", "ns-button ns-button--secondary ns-button--compact", "撤回剛才的記錄");
    undo.type = "button";
    undo.addEventListener("click", async () => {
      undo.disabled = true;
      try {
        await api("/api/facts/conversation-undo", { receiptId: snapshot.lastReceipt.receiptId });
        latestSnapshot = await api("/api/state");
        renderSavedState(latestSnapshot);
        showToast("已撤回剛才記下的資料。");
      } catch (error) {
        undo.disabled = false;
        showToast(error.message, true);
      }
    });
    receipt.append(undo);
  }
  canvasContent.append(receipt, savedDetails);
  renderSessionNotes();
}

async function reconcileConversationFactSave(save, activeForm, activeFormValues) {
  latestSnapshot = await api("/api/state");
  renderSavedState(latestSnapshot);
  if (save.status === "needs_review") {
    const review = element("div", "ns-alert ns-alert--warning", "這筆資料和原本記錄不同，所以沒有改動原本資料。請先檢查，再決定是否更新。");
    const edit = element("button", "ns-button ns-button--secondary ns-button--compact", "檢查或更正資料");
    edit.type = "button";
    edit.addEventListener("click", () => { void workspaceTools.openBudgetEditor(); });
    review.append(edit);
    canvasContent.prepend(review);
  }
  if (activeForm) {
    const valuesToResume = { ...(activeFormValues ?? {}) };
    for (const saved of save.fields ?? []) {
      const fact = latestSnapshot.facts?.[saved.fieldId];
      if (fact) valuesToResume[saved.fieldId] = {
        amountCents: fact.amountCents,
        effectiveMonth: fact.validFrom,
        ownerId: fact.ownerId,
        payerId: fact.payerId
      };
    }
    const resume = element("button", "ns-button ns-button--secondary ns-button--compact", "繼續填寫表格");
    resume.type = "button";
    resume.addEventListener("click", () => renderForm(activeForm, {}, valuesToResume, null, null));
    canvasContent.append(resume);
    currentForm = activeForm;
  }
}

async function sendIntent(text, existingTurnId = null, alreadyDisplayed = false) {
  const trimmed = text.trim();
  if (!trimmed || pending || recoveryCheckPending) return;
  void setCanvasView("summary", { refresh: false });
  const activeForm = currentForm && canvasContent.querySelector(".budget-form") ? currentForm : null;
  const activeFormValues = activeForm
    ? readFormValues(activeForm, canvasContent.querySelector(".budget-form"))
    : null;
  activeRunController = null;
  activeRunId = null;
  cancelRequestedBeforeRunId = false;
  let runCreatedSessionNote = false;
  let runHouseholdMemberSave = null;
  let runConversationFactSave = null;
  let runActualObservationSave = null;
  let runMonthlyCashflowSave = null;
  let runRequestedActualObservationForm = false;
  let runMonthlyCashflowForm = null;
  let runAnalysisExplanation = null;
  let runBudgetCoverage = null;
  let runChartPresentation = null;
  let runToolResults = [];
  activeConversationTurnId = null;
  currentIntent = trimmed;
  if (!alreadyDisplayed) appendMessage("user", trimmed, { persist: false });
  if (!existingTurnId) {
    intentInput.value = "";
    intentInput.style.height = "auto";
  }
  examplePrompts.hidden = true;
  setBusy(true);
  const thinking = addThinkingMessage();
  try {
    await flushConversationWrites();
    const conversationTurn = existingTurnId ? { turnId: existingTurnId }
      : await api("/api/conversation/start", { userText: trimmed });
    activeConversationTurnId = conversationTurn.turnId;
    let result;
    result = await startAndReceiveRun("intent", {
      text: trimmed,
      conversationTurnId: activeConversationTurnId,
      workflowStage,
      ...(activeForm ? { formId: activeForm.formId, values: activeFormValues } : {})
    }, async (runEvent) => {
      if (runEvent.type === "thinking-summary") {
        const summary = thinking.querySelector(".message-content p");
        if (summary) summary.textContent = runEvent.text;
      } else if (runEvent.type === "tool-status" && runEvent.status === "running") {
        const summary = thinking.querySelector(".message-content p");
        if (summary) summary.textContent = runEvent.title + "…";
      } else if (runEvent.type === "session-note") {
        runCreatedSessionNote = true;
        const latestNotes = await api("/api/session-notes");
        sessionNotes = latestNotes.notes;
        renderSessionNotes({ replaceCanvas: !activeForm });
        renderSessionDraftCard(sessionDraftSummary);
      } else if (runEvent.type === "household-member-save") {
        runHouseholdMemberSave = runEvent;
      } else if (runEvent.type === "conversation-fact-save") {
        runConversationFactSave = runEvent;
      } else if (runEvent.type === "actual-observation-save") {
        runActualObservationSave = runEvent;
      } else if (runEvent.type === "monthly-cashflow-save") {
        runMonthlyCashflowSave = runEvent;
      } else if (runEvent.type === "actual-observation-form") {
        runRequestedActualObservationForm = true;
      } else if (runEvent.type === "monthly-cashflow-form") {
        runMonthlyCashflowForm = { recordKind: runEvent.recordKind, month: runEvent.month };
      } else if (runEvent.type === "analysis-explanation") {
        runAnalysisExplanation = runEvent.explanation;
      } else if (runEvent.type === "budget-coverage") {
        runBudgetCoverage = runEvent.coverage;
      } else if (runEvent.type === "chart-presentation") {
        runChartPresentation = runEvent.presentation;
      } else if (runEvent.type === "capability-result") {
        runToolResults.push({ capabilityId: runEvent.capabilityId, result: runEvent.result });
      } else if (runEvent.type === "cancelled" && runEvent.completedEffects?.sessionNotesRetained?.length) {
        const latestNotes = await api("/api/session-notes");
        sessionNotes = latestNotes.notes;
        renderSessionNotes({ replaceCanvas: !activeForm });
        renderSessionDraftCard(sessionDraftSummary);
      }
    });
    setAdvisorMode(result.providerMode);
    thinking.remove();
    appendMessage("assistant", result.final.text, { turnId: activeConversationTurnId,
      questionSession: result.questionSession,
      persist: !result.questionSession,
      auditRecord:result.auditRecord, auditUnavailable:result.auditUnavailable });
    const toolResults = result.toolResults?.length ? result.toolResults : runToolResults;
    const stageFromResults = workflowStageFromResults(toolResults);
    if (stageFromResults) setWorkflowStage(stageFromResults);
    const directFinancialSaveResult = toolResults.findLast((item) => ["financial-fact-save", "financial-fact-batch-save", "financial-item-save", "financial-item-batch-save", "financial-item-revision-save", "balance-observation-save", "balance-observation-batch-save", "monthly-cashflow-save", "pending-monthly-cashflow-captures"].includes(item.result?.type))?.result;
    const inclusionCandidate = toolResults.findLast((item) => item.capabilityId === "household.prepare_member_inclusion" && item.result?.candidate?.candidateId)?.result?.candidate;
    const removalCandidate = toolResults.findLast((item) => item.capabilityId === "household.prepare_member_removal" && item.result?.candidate?.candidateId)?.result?.candidate;
    const noteToolResult = toolResults.findLast((item) => ["canvas.list_session_notes", "canvas.get_session_note", "canvas.show_note"].includes(item.capabilityId));
    const financialToolkitResult = toolResults.findLast((item) => item.result?.type === "toolkit-analysis")?.result;
    const savedFacts = toolResults.findLast((item) => item.capabilityId === "intake.save_conversation_facts")?.result;
    const savedMember = toolResults.findLast((item) => item.capabilityId === "household.save_member_from_conversation")?.result;
    const savedActualObservation = toolResults.findLast((item) => item.capabilityId === "actuals.record_observation")?.result;
    if (savedMember && ["saved", "already_saved"].includes(savedMember.status)) {
      latestSnapshot = await api("/api/state");
      renderSavedState(latestSnapshot);
    }
    if (savedFacts) await reconcileConversationFactSave(savedFacts, activeForm, activeFormValues);
    if (savedActualObservation) latestSnapshot = await api("/api/state");
    if (inclusionCandidate) {
      renderHouseholdMemberInclusionCandidate(inclusionCandidate);
    } else if (removalCandidate) {
      renderHouseholdMemberRemovalCandidate(removalCandidate);
    } else if (result.monthlyCashflowForm || runMonthlyCashflowForm) {
      currentForm = null;
      workspaceTools.openMonthlyCashflowForm(result.monthlyCashflowForm ?? runMonthlyCashflowForm);
    } else if (result.actualObservationForm || runRequestedActualObservationForm) {
      if (!activeForm) currentForm = null;
      workspaceTools.openActualForm({ action: result.actualObservationAction ?? "record" });
    } else if (result.form) {
      currentForm = result.form;
      const mergedValues = activeForm?.formId === result.form.formId ? { ...(activeFormValues ?? {}) } : {};
      for (const [fieldId, source] of Object.entries(result.prefill ?? {})) {
        if (!Object.hasOwn(mergedValues, fieldId)) {
          mergedValues[fieldId] = {
            amountCents: source.amountCents,
            effectiveMonth: null,
            ownerId: null,
            payerId: null
          };
        }
      }
      for (const saved of savedFacts?.fields ?? []) {
        const fact = latestSnapshot?.facts?.[saved.fieldId];
        if (!fact) continue;
        mergedValues[saved.fieldId] = fact.amountCents === null
          ? { status: "unknown", effectiveMonth: fact.validFrom, ownerId: fact.ownerId, payerId: fact.payerId }
          : {
              amountCents: fact.amountCents,
              effectiveMonth: fact.validFrom,
              ownerId: fact.ownerId,
              payerId: fact.payerId
            };
      }
      renderForm(result.form, result.prefill, mergedValues, null, null);
    } else if (result.formPatch || toolResults.findLast((item) => item.capabilityId === "intake.update_session_draft")) {
      const formPatch = result.formPatch ?? toolResults.findLast((item) => item.capabilityId === "intake.update_session_draft")?.result;
      currentForm = formPatch.form ?? activeForm;
      renderForm(currentForm, formPatch.prefill ?? {}, formPatch.values ?? [], null, null);
    } else if (financialToolkitResult) {
      renderPlatformCapabilityResult(financialToolkitResult);
    } else if (result.analysisExplanation || runAnalysisExplanation) {
      renderAnalysisExplanation(result.analysisExplanation || runAnalysisExplanation);
    } else if (result.chartPresentation || runChartPresentation) {
      renderChartPresentation(result.chartPresentation || runChartPresentation);
    } else if (result.budgetCoverage || runBudgetCoverage) {
      renderBudgetCoverage(result.budgetCoverage || runBudgetCoverage);
    } else if (savedActualObservation) {
      workspaceTools.renderHistory(latestSnapshot);
    } else if (directFinancialSaveResult) {
      latestSnapshot = await api("/api/state");
      renderSavedState(latestSnapshot);
      showToast("已直接記錄財務資料；可在現況表查看、更正或移除。");
    } else if (savedMember) {
      if (["saved", "already_saved"].includes(savedMember.status)) renderSavedState(latestSnapshot);
      else renderPlatformCapabilityResult(savedMember);
    } else if (savedFacts) {
      // reconcileConversationFactSave already rendered the saved state and any review notice.
    } else if (result.sessionNote || toolResults.findLast((item) => item.capabilityId === "canvas.add_session_note")) {
      const note = result.sessionNote ?? toolResults.findLast((item) => item.capabilityId === "canvas.add_session_note")?.result?.note;
      if (note) sessionNotes = [...sessionNotes.filter((entry) => entry.noteId !== note.noteId), note];
      if (!activeForm) currentForm = null;
      renderSessionNotes({ replaceCanvas: !activeForm });
      renderSessionDraftCard(sessionDraftSummary);
    } else if (noteToolResult) {
      renderPlatformCapabilityResult(noteToolResult.capabilityId === "canvas.list_session_notes"
        ? { type: "session-note-list", notes: noteToolResult.result?.notes ?? [] }
        : { type: "session-note", note: noteToolResult.result?.note });
    } else if (result.capabilityResult) {
      renderPlatformCapabilityResult(result.capabilityResult);
    } else {
      renderFocusCard(result.final.text);
    }
    prependToolWriteSummary(toolResults);
  } catch (error) {
    thinking.remove();
    if (!existingTurnId) {
      intentInput.value = trimmed;
      intentInput.style.height = Math.min(intentInput.scrollHeight, 150) + "px";
    }
    const failureReason = readableRunFailure(error);
    const reasonText = failureReason ? "原因：" + failureReason + " " : "";
    if (runHouseholdMemberSave && ["saved", "already_saved"].includes(runHouseholdMemberSave.status)) {
      intentInput.value = "";
      let refreshed = true;
      try {
        latestSnapshot = await api("/api/state");
        renderSavedState(latestSnapshot);
        prependToolWriteSummary(runToolResults);
      } catch {
        refreshed = false;
        showToast("家庭關係已記錄，但資料區暫時未能更新。請重新載入頁面查看。", true);
      }
      appendCurrentTurnAssistant("家庭關係已記下。" +
        (error.name === "AbortError" ? "你取消了後續回覆。" : "但後續回覆未完成。" + reasonText) +
        (refreshed ? "你可以在右側資料區查看記錄。" : "請重新載入頁面查看記錄。"));
      if (error.name !== "AbortError") showToast(error.message, true);
    } else if (runConversationFactSave) {
      let refreshed = true;
      try {
        await reconcileConversationFactSave(runConversationFactSave, activeForm, activeFormValues);
        prependToolWriteSummary(runToolResults);
      } catch {
        refreshed = false;
        showToast("已收到記錄狀態，但資料區暫時未能更新。請重新載入頁面查看。", true);
      }
      const saveOutcome = runConversationFactSave.status === "saved"
        ? "我已把你清楚提供的資料記到這部電腦上的計劃。"
        : runConversationFactSave.status === "already_saved"
          ? "這些資料已記錄在這部電腦上的計劃中。"
          : "這筆資料和原有記錄不同，所以沒有改動原有資料。";
      const ending = error.name === "AbortError" ? "你取消了後續整理。" : "後續回覆未完成。" + reasonText;
      const nextStep = refreshed ? "你可以在右側資料區查看記錄；" : "請重新載入頁面查看記錄；";
      appendCurrentTurnAssistant(saveOutcome + ending + nextStep + "輸入框內的草稿仍保留。 ");
      if (error.name !== "AbortError") showToast(error.message, true);
    } else if (runActualObservationSave) {
      let refreshed = true;
      if (["saved", "already_saved"].includes(runActualObservationSave.status)) {
        try {
          latestSnapshot = await api("/api/state");
          workspaceTools.renderHistory(latestSnapshot);
          prependToolWriteSummary(runToolResults);
        } catch {
          refreshed = false;
          showToast("已收到現金記錄狀態，但資料區暫時未能更新。請重新載入頁面查看。", true);
        }
      }
      const outcome = runActualObservationSave.status === "saved"
        ? "現金餘額已記下。"
        : runActualObservationSave.status === "already_saved"
        ? "這筆現金餘額早已記下，沒有重複記錄。"
        : "同一日期已有不同記錄，這次沒有新增。";
      appendCurrentTurnAssistant(outcome + (error.name === "AbortError" ? "你取消了後續整理。" : "後續回覆未完成。" + reasonText) + (refreshed ? "你可以在右側資料區查看記錄。" : "請重新載入頁面查看記錄。"));
      if (error.name !== "AbortError") showToast(error.message, true);
    } else if (runMonthlyCashflowSave && ["saved", "already_saved"].includes(runMonthlyCashflowSave.status)) {
      let refreshed = true;
      try {
        latestSnapshot = await api("/api/state");
        renderSavedState(latestSnapshot);
        prependToolWriteSummary(runToolResults);
      } catch {
        refreshed = false;
        showToast("已收到月度預算記錄狀態，但資料區暫時未能更新。請重新載入頁面查看。", true);
      }
      appendCurrentTurnAssistant((runMonthlyCashflowSave.status === "saved" ? "月度預算已記下。" : "月度預算早已記下，沒有重複新增。") +
        (error.name === "AbortError" ? "你取消了後續整理。" : "後續回覆未完成。" + reasonText) +
        (refreshed ? "你可以在右側資料區查看、更改或移除。" : "請重新載入頁面查看。"));
      if (error.name !== "AbortError") showToast(error.message, true);
    } else if (error.name === "AbortError") {
      appendCurrentTurnAssistant(runCreatedSessionNote
        ? "這次整理已取消；已完成的對話筆記仍留在資料區，沒有加入計劃。"
        : "本次整理已取消，草稿仍留在輸入框；沒有寫入正式計劃。");
    } else {
      appendCurrentTurnAssistant(runCreatedSessionNote
        ? "這次整理未能完成。" + reasonText + "對話筆記仍留在資料區。"
        : "這次整理未能完成。" + reasonText + "你的文字仍留在輸入框。請查看右側資料，再決定是否重試。");
      showToast(error.message, true);
    }
  } finally {
    await flushConversationWrites();
    await loadConversationList().catch(() => undefined);
    await loadWorkspacePlans();
    activeRunController = null;
    activeRunId = null;
    cancelRequestedBeforeRunId = false;
    activeConversationTurnId = null;
    setBusy(false);
    intentInput.focus();
  }
}

cancelButton.addEventListener("click", async () => {
  if (activeRunId) {
    cancelButton.disabled = true;
    try {
      await api("/api/runs/" + encodeURIComponent(activeRunId) + "/cancel", {});
    } catch (error) {
      if (error.status !== 409) showToast(error.message, true);
    }
    return;
  }
  if (activeRunController) activeRunController.abort();
  else if (pending) {
    cancelRequestedBeforeRunId = true;
    cancelButton.disabled = true;
  }
});

composer.addEventListener("submit", (event) => {
  event.preventDefault();
  sendIntent(intentInput.value);
});

intentInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    composer.requestSubmit();
  }
});

intentInput.addEventListener("input", () => {
  intentInput.style.height = "auto";
  intentInput.style.height = Math.min(intentInput.scrollHeight, 150) + "px";
});

for (const button of advisorWorkflowButtons) {
  button.addEventListener("click", () => {
    if (pending || recoveryCheckPending) return;
    setWorkflowStage(button.dataset.workflowStage);
  });
}

for (const button of document.querySelectorAll("[data-prompt]")) {
  button.addEventListener("click", () => {
    intentInput.value = button.dataset.prompt || "";
    intentInput.style.height = "auto";
    intentInput.style.height = Math.min(intentInput.scrollHeight, 150) + "px";
    intentInput.focus();
    intentInput.setSelectionRange(intentInput.value.length, intentInput.value.length);
  });
}

const workspaceTools = attachWorkspaceTools({
  api,
  element,
  moneyFromCents,
  getSnapshot: () => latestSnapshot,
  setSnapshot: (snapshot) => { latestSnapshot = snapshot; },
  setCurrentIntent: (text) => { currentIntent = text; },
  renderForm,
  renderSavedState,
  clearSessionView,
  showToast
});

function openPlatformSettings() {
  if (platformSettingsDialog && !platformSettingsDialog.open) platformSettingsDialog.showModal();
}

openPlatformSettingsButton?.addEventListener("click", openPlatformSettings);

for (const button of closePlatformSettingsButtons) {
  button.addEventListener("click", () => platformSettingsDialog?.close());
}
platformSettingsDialog?.addEventListener("click", (event) => {
  if (event.target === platformSettingsDialog) platformSettingsDialog.close();
});

function resetPlanMemoryEditor() {
  if (planMemoryId) planMemoryId.value = "";
  if (planMemoryKind) planMemoryKind.value = "preference";
  if (planMemoryContent) planMemoryContent.value = "";
  if (planMemorySaveButton) planMemorySaveButton.textContent = "記下這項內容";
  if (planMemoryCancelEditButton) planMemoryCancelEditButton.hidden = true;
}

function editPlanMemory(item) {
  planMemoryId.value = item.memoryId;
  planMemoryKind.value = item.kind;
  planMemoryContent.value = item.content;
  planMemorySaveButton.textContent = "更新記憶";
  planMemoryCancelEditButton.hidden = false;
  planMemoryContent.focus();
}

function renderPlanMemory(items) {
  planMemoryList.replaceChildren();
  if (!items.length) {
    planMemoryList.append(element("p", "plan-memory-empty", "目前沒有計劃記憶。你可以在下面加入一項偏好或背景。"));
    return;
  }
  for (const item of items) {
    const card = element("article", "plan-memory-item");
    const content = document.createElement("div");
    content.append(element("span", "plan-memory-kind", item.kind === "preference" ? "偏好" : "個人背景"));
    content.append(element("p", "", item.content));
    const actions = element("div", "plan-memory-item-actions");
    const edit = element("button", "ns-button ns-button--quiet ns-button--compact", "修改");
    edit.type = "button";
    edit.addEventListener("click", () => editPlanMemory(item));
    const remove = element("button", "ns-button ns-button--quiet ns-button--compact", "刪除");
    remove.type = "button";
    remove.addEventListener("click", async () => {
      if (!window.confirm("刪除此項計劃記憶？刪除後，助手不會再於其他對話使用它。")) return;
      remove.disabled = true;
      try {
        await api("/api/memory/" + encodeURIComponent(item.memoryId) + "/delete", {});
        resetPlanMemoryEditor();
        await refreshPlanMemory();
        showToast("已刪除計劃記憶。", false);
      } catch (error) {
        remove.disabled = false;
        showToast(error.message, true);
      }
    });
    actions.append(edit, remove);
    card.append(content, actions);
    planMemoryList.append(card);
  }
}

async function refreshPlanMemory() {
  const result = await api("/api/memory");
  renderPlanMemory(Array.isArray(result.items) ? result.items : []);
}

conversationPicker?.addEventListener("change", async () => {
  const targetId = conversationPicker.value;
  if (!targetId || targetId === activeConversationId) return;
  conversationPicker.disabled = true;
  try {
    const result = await api("/api/conversations/" + encodeURIComponent(targetId) + "/activate", {});
    activeConversationId = result.activeConversationId;
    await refreshConversationWorkspace();
  } catch (error) {
    conversationPicker.value = activeConversationId ?? "";
    showToast(error.message, true);
  } finally {
    conversationPicker.disabled = false;
  }
});

newConversationButton?.addEventListener("click", async () => {
  newConversationButton.disabled = true;
  try {
    const result = await api("/api/conversations", {});
    activeConversationId = result.activeConversationId;
    await refreshConversationWorkspace();
  } catch (error) {
    showToast(error.message, true);
  } finally {
    newConversationButton.disabled = false;
  }
});

renameConversationButton?.addEventListener("click", async () => {
  const current = conversationRecords.find((item) => item.conversationId === activeConversationId);
  if (!current) return;
  const title = window.prompt("為這段對話命名", current.title);
  if (title === null || title.trim() === current.title) return;
  renameConversationButton.disabled = true;
  try {
    await api("/api/conversations/" + encodeURIComponent(activeConversationId) + "/rename", { title });
    await loadConversationList();
  } catch (error) {
    showToast(error.message, true);
  } finally {
    renameConversationButton.disabled = false;
  }
});

managePlanMemoryButton?.addEventListener("click", async () => {
  resetPlanMemoryEditor();
  try {
    await refreshPlanMemory();
    planMemoryDialog?.showModal();
  } catch (error) {
    showToast(error.message, true);
  }
});

planMemoryCloseButton?.addEventListener("click", () => planMemoryDialog?.close());
planMemoryDialog?.addEventListener("click", (event) => {
  if (event.target === planMemoryDialog) planMemoryDialog.close();
});
planMemoryDialog?.addEventListener("close", resetPlanMemoryEditor);
planMemoryCancelEditButton?.addEventListener("click", resetPlanMemoryEditor);

planMemoryForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const memoryId = planMemoryId.value;
  const payload = { kind: planMemoryKind.value, content: planMemoryContent.value };
  planMemorySaveButton.disabled = true;
  try {
    if (memoryId) await api("/api/memory/" + encodeURIComponent(memoryId), payload);
    else await api("/api/memory", payload);
    resetPlanMemoryEditor();
    await refreshPlanMemory();
    showToast(memoryId ? "已更新計劃記憶。" : "已記下計劃記憶。", false);
  } catch (error) {
    showToast(error.message, true);
  } finally {
    planMemorySaveButton.disabled = false;
  }
});

connectChatGPTButton?.addEventListener("click", async () => {
  connectChatGPTButton.disabled = true;
  try {
    const result = await api("/api/chatgpt/connect", {});
    window.location.assign(result.authorizationUrl);
  } catch (error) {
    connectChatGPTButton.disabled = false;
    showToast(error.message, true);
  }
});

disconnectChatGPTButton?.addEventListener("click", async () => {
  disconnectChatGPTButton.disabled = true;
  try {
    const connection = await api("/api/chatgpt/disconnect", {});
    showConnection({ providerMode: "chatgpt-plan", connection });
    showToast("已從這部電腦移除 ChatGPT 連線。", false);
  } catch (error) {
    showToast(error.message, true);
  } finally {
    disconnectChatGPTButton.disabled = false;
  }
});

checkChatGPTModelButton?.addEventListener("click", async () => {
  checkChatGPTModelButton.disabled = true;
  if (chatGPTModelCheckStatus) {
    chatGPTModelCheckStatus.hidden = false;
    chatGPTModelCheckStatus.dataset.state = "checking";
    chatGPTModelCheckStatus.textContent = "正在檢查 ChatGPT 是否可用；不會傳送對話…";
  }
  try {
    const result = await api("/api/chatgpt/model-availability", {});
    if (chatGPTModelCheckStatus) {
      chatGPTModelCheckStatus.dataset.state = result.available === true
        ? "available"
        : result.available === false ? "unavailable" : "unknown";
      chatGPTModelCheckStatus.textContent = [
        result.message,
        result.diagnostic ? "技術資料：" + result.diagnostic : ""
      ].filter(Boolean).join("\n");
    }
  } catch (error) {
    if (chatGPTModelCheckStatus) {
      chatGPTModelCheckStatus.dataset.state = "unknown";
      chatGPTModelCheckStatus.textContent = error.message;
    }
  } finally {
    checkChatGPTModelButton.disabled = false;
  }
});

loadModels().catch(() => { modelPicker.replaceChildren(new Option("未能載入模型", "")); showToast("未能載入模型，請重新整理頁面。", true); });

api("/api/state").then(async (snapshot) => {
  latestSnapshot = snapshot;
  renderSavedState(snapshot);
  await loadConversation();
  await loadConversationList();
  await recoverActiveRun();
  await loadWorkspacePlans();
  const [sessionResult, draftResult] = await Promise.all([
    api("/api/session-notes"),
    api("/api/session-draft")
  ]);
  sessionNotes = sessionResult.notes;
  renderSessionNotes();
  sessionDraftSummary = draftResult.summary;
  renderSessionDraftCard(sessionDraftSummary);
}).catch((error) => {
  recoveryCheckPending = false;
  setBusy(false);
  showToast("計劃資料暫時未能載入：" + error.message, true);
});
