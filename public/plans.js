const sessionToken = document.querySelector('meta[name="ns-token"]').content;
const planList = document.querySelector("#plan-list");
const plansCount = document.querySelector("#plans-count");
const form = document.querySelector("#plan-create-form");
const nameInput = document.querySelector("#plan-name");
const submitButton = document.querySelector("#plan-create-submit");
const createStatus = document.querySelector("#plan-create-status");
const searchInput = document.querySelector("#plans-search");
let activePlanId = null;
let planRecords = [];

async function api(path, body) {
  const headers = { "X-Northstar-Session": sessionToken };
  const options = { method: body === undefined ? "GET" : "POST", headers };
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
    openButton.addEventListener("click", () => openPlan(plan.planId, openButton));
    actions.append(openButton);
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
