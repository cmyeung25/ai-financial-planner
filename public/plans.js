const sessionToken = document.querySelector('meta[name="ns-token"]').content;
const planList = document.querySelector("#plan-list");
const plansCount = document.querySelector("#plans-count");
const form = document.querySelector("#plan-create-form");
const nameInput = document.querySelector("#plan-name");
const submitButton = document.querySelector("#plan-create-submit");
const createStatus = document.querySelector("#plan-create-status");
const searchInput = document.querySelector("#plans-search");
const renameDialog = document.querySelector("#plan-rename-dialog");
const renameForm = document.querySelector("#plan-rename-form");
const renameNameInput = document.querySelector("#plan-rename-name");
const renameStatus = document.querySelector("#plan-rename-status");
const deleteDialog = document.querySelector("#plan-delete-dialog");
const deleteForm = document.querySelector("#plan-delete-form");
const deleteNameInput = document.querySelector("#plan-delete-name");
const deleteSummary = document.querySelector("#plan-delete-summary");
const deleteStatus = document.querySelector("#plan-delete-status");
const deleteSubmit = document.querySelector("#plan-delete-submit");
let activePlanId = null;
let planRecords = [];
let editingPlan = null;
let deletingPlan = null;

async function api(path, body, method) {
  const headers = { "X-Northstar-Session": sessionToken };
  const options = { method: method ?? (body === undefined ? "GET" : "POST"), headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const response = await fetch(path, options);
  let result = {};
  try { result = await response.json(); } catch { /* Report the request error below. */ }
  if (!response.ok) throw new Error(result.message || "這次操作未能完成。");
  return result;
}

function element(tagName, className, text) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatDate(value) {
  if (!value) return "還沒有記錄";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "日期未提供";
  return new Intl.DateTimeFormat("zh-HK", { dateStyle: "medium" }).format(date);
}

function stat(label, value) {
  const item = element("span", "plan-stat");
  item.append(element("strong", "", value), element("span", "", label));
  return item;
}

function renderPlans(result) {
  activePlanId = result.activePlanId;
  planRecords = Array.isArray(result.plans) ? result.plans : [];
  plansCount.textContent = String(planRecords.length).padStart(2, "0");
  planList.setAttribute("aria-busy", "false");
  planList.replaceChildren();

  const query = searchInput?.value.trim().toLocaleLowerCase("zh-HK") ?? "";
  const filtered = planRecords.filter((plan) => !query || plan.displayName.toLocaleLowerCase("zh-HK").includes(query));
  if (!filtered.length) {
    const empty = element("section", "plan-search-empty");
    empty.append(element("h3", "", query ? "找不到符合的計劃" : "尚未有計劃"));
    empty.append(element("p", "", query ? "試試其他名稱，或清除搜尋顯示全部計劃。" : "建立第一份計劃後，策劃師會陪你從目標、財務現況或自由探索開始。"));
    if (query) {
      const clear = element("button", "ns-button ns-button--secondary", "清除搜尋");
      clear.type = "button";
      clear.addEventListener("click", () => {
        searchInput.value = "";
        renderPlans({ activePlanId, plans: planRecords });
        searchInput.focus();
      });
      empty.append(clear);
    } else {
      const create = element("button", "ns-button ns-button--primary", "建立第一份計劃");
      create.type = "button";
      create.addEventListener("click", () => nameInput.focus());
      empty.append(create);
    }
    planList.append(empty);
    return;
  }

  for (const plan of filtered) {
    const card = element("article", "plan-card" + (plan.isActive ? " is-active" : ""));
    const marker = element("div", "plan-card-marker", plan.isActive ? "✳" : String(plan.revisionNumber).padStart(2, "0"));
    marker.setAttribute("aria-hidden", "true");
    const body = element("div", "plan-card-body");
    const statusLine = element("div", "plan-card-statusline");
    statusLine.append(
      element("span", plan.isActive ? "plan-status plan-status--active" : "plan-status", plan.isActive ? "目前計劃" : "記錄在這部電腦"),
      element("span", "plan-card-date", "最近一次更新 · " + formatDate(plan.updatedAt))
    );
    body.append(statusLine, element("h3", "plan-card-title", plan.displayName));
    const stats = element("div", "plan-card-stats");
    stats.append(
      stat("已保存目標", String(plan.goalCount ?? 0)),
      stat("對話", String(plan.conversationCount ?? 0)),
      stat("回訪", String(plan.reviewSessionCount ?? 0)),
      stat("財務項目", String(plan.financialItemCount ?? 0))
    );
    body.append(stats);
    const actions = element("div", "plan-card-actions");
    const openButton = element("button", plan.isActive ? "ns-button ns-button--secondary" : "ns-button ns-button--primary", plan.isActive ? "繼續使用" : "開啟計劃");
    openButton.type = "button";
    openButton.classList.add("plan-card-open");
    openButton.addEventListener("click", () => openPlan(plan.planId, openButton));
    const renameButton = element("button", "ns-button ns-button--quiet", "改名");
    renameButton.type = "button";
    renameButton.setAttribute("aria-label", "更改計劃「" + plan.displayName + "」名稱");
    renameButton.addEventListener("click", () => openRenameDialog(plan));
    const deleteButton = element("button", "ns-button ns-button--danger", "刪除");
    deleteButton.type = "button";
    deleteButton.setAttribute("aria-label", "永久刪除計劃「" + plan.displayName + "」");
    deleteButton.addEventListener("click", () => openDeleteDialog(plan));
    actions.append(openButton, renameButton, deleteButton);
    card.append(marker, body, actions);
    planList.append(card);
  }
}

async function loadPlans() {
  planList.setAttribute("aria-busy", "true");
  try {
    renderPlans(await api("/api/plans"));
  } catch (error) {
    planList.setAttribute("aria-busy", "false");
    planList.replaceChildren(element("p", "plan-list-error", "未能讀取計劃：" + error.message));
  }
}

async function openPlan(planId, button) {
  button.disabled = true;
  button.textContent = "正在讀取…";
  try {
    await api("/api/plans/" + encodeURIComponent(planId) + "/activate", {});
    window.location.assign("/");
  } catch (error) {
    button.disabled = false;
    button.textContent = planId === activePlanId ? "繼續使用" : "開啟計劃";
    createStatus.dataset.state = "error";
    createStatus.textContent = error.message;
  }
}

function setDialogStatus(node, message, state = "") {
  node.textContent = message;
  node.dataset.state = state;
}

function normalizeTypedName(value) {
  return value.trim().replace(/\s+/gu, " ");
}

function openRenameDialog(plan) {
  editingPlan = plan;
  renameNameInput.value = plan.displayName;
  setDialogStatus(renameStatus, "");
  renameDialog.showModal();
  renameNameInput.focus();
  renameNameInput.select();
}

function openDeleteDialog(plan) {
  if (planRecords.length <= 1) {
    createStatus.dataset.state = "error";
    createStatus.textContent = "至少要保留一份計劃。先建立另一份，再刪除這份計劃。";
    return;
  }
  deletingPlan = plan;
  deleteNameInput.value = "";
  deleteNameInput.setAttribute("aria-label", "輸入「" + plan.displayName + "」確認刪除");
  const financialRecordCount = (plan.factCount ?? 0) + (plan.financialFactCount ?? 0) +
    (plan.balanceObservationCount ?? 0) + (plan.actualObservationCount ?? 0) + (plan.monthlyCashflowRecordCount ?? 0);
  deleteSummary.textContent = "「" + plan.displayName + "」內的所有資料會永久刪除，包括 " +
    financialRecordCount + " 筆財務記錄、" + (plan.financialItemCount ?? 0) + " 個資產／負債項目、" +
    (plan.goalCount ?? 0) + " 個目標、" + (plan.reviewSessionCount ?? 0) + " 次回訪、" +
    (plan.projectionRunCount ?? 0) + " 份未來影響記錄、" + (plan.conversationCount ?? 0) + " 段對話及 " +
    (plan.memoryCount ?? 0) + " 項計劃記憶。此操作不能復原。";
  setDialogStatus(deleteStatus, "");
  deleteSubmit.disabled = true;
  deleteDialog.showModal();
  deleteNameInput.focus();
}

deleteNameInput.addEventListener("input", () => {
  deleteSubmit.disabled = !deletingPlan || normalizeTypedName(deleteNameInput.value) !== deletingPlan.displayName;
});

renameForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editingPlan) return;
  const submit = renameForm.querySelector('button[type="submit"]');
  submit.disabled = true;
  renameNameInput.disabled = true;
  setDialogStatus(renameStatus, "正在更新名稱…", "pending");
  try {
    const result = await api("/api/plans/" + encodeURIComponent(editingPlan.planId), {
      displayName: renameNameInput.value
    }, "PATCH");
    renderPlans(result);
    renameDialog.close();
    editingPlan = null;
    createStatus.dataset.state = "success";
    createStatus.textContent = "計劃名稱已更新。";
  } catch (error) {
    setDialogStatus(renameStatus, error.message, "error");
  } finally {
    submit.disabled = false;
    renameNameInput.disabled = false;
  }
});

deleteForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!deletingPlan || normalizeTypedName(deleteNameInput.value) !== deletingPlan.displayName) return;
  const wasActive = deletingPlan.planId === activePlanId;
  deleteSubmit.disabled = true;
  deleteNameInput.disabled = true;
  setDialogStatus(deleteStatus, "正在刪除計劃和其中資料…", "pending");
  try {
    const result = await api("/api/plans/" + encodeURIComponent(deletingPlan.planId), {
      confirmationName: deleteNameInput.value
    }, "DELETE");
    renderPlans(result);
    deleteDialog.close();
    deletingPlan = null;
    if (wasActive) {
      window.location.assign("/");
      return;
    }
    createStatus.dataset.state = result.cleanupPending ? "error" : "success";
    createStatus.textContent = result.cleanupPending
      ? "計劃已從清單移除；部分本機暫存檔仍待清理。"
      : "計劃和其中資料已永久刪除。";
  } catch (error) {
    setDialogStatus(deleteStatus, error.message, "error");
  } finally {
    deleteNameInput.disabled = false;
    deleteSubmit.disabled = !deletingPlan || normalizeTypedName(deleteNameInput.value) !== deletingPlan.displayName;
  }
});

document.querySelectorAll("[data-close-plan-dialog]").forEach((button) => {
  button.addEventListener("click", () => {
    const dialog = button.closest("dialog");
    dialog?.close();
  });
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const displayName = nameInput.value.trim();
  if (!displayName) {
    nameInput.focus();
    return;
  }
  submitButton.disabled = true;
  nameInput.disabled = true;
  createStatus.dataset.state = "pending";
  createStatus.textContent = "正在建立計劃…";
  try {
    const result = await api("/api/plans", { displayName });
    renderPlans(result);
    form.reset();
    createStatus.dataset.state = "success";
    createStatus.textContent = "計劃已建立。開啟後就可以開始記錄資料。";
    nameInput.focus();
  } catch (error) {
    createStatus.dataset.state = "error";
    createStatus.textContent = error.message;
  } finally {
    submitButton.disabled = false;
    nameInput.disabled = false;
  }
});

document.querySelector("#plans-refresh").addEventListener("click", loadPlans);
searchInput?.addEventListener("input", () => renderPlans({ activePlanId, plans: planRecords }));
const params = new URLSearchParams(window.location.search);
if (params.get("create") === "1") requestAnimationFrame(() => nameInput.focus());
if (params.has("search") && searchInput) searchInput.value = params.get("search") ?? "";
loadPlans();
