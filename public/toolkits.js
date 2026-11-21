const sessionToken = document.querySelector('meta[name="ns-token"]').content;
const packageList = document.querySelector("#toolkit-package-list");
const roadmapList = document.querySelector("#toolkit-roadmap-list");
const queryInput = document.querySelector("#toolkit-search");
const filterInput = document.querySelector("#toolkit-filter");
const resultNote = document.querySelector("#toolkit-result-note");
const errorNote = document.querySelector("#toolkits-error");
let directory = null;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function appendMetaRow(parent, label, value, className = "") {
  if (!value) return;
  const row = element("div", "toolkit-meta-row " + className);
  row.append(element("span", "toolkit-meta-label", label), element("span", "toolkit-meta-value", value));
  parent.append(row);
}

function renderMetrics(summary) {
  document.querySelector("#metric-capabilities").textContent = String(summary.platformCapabilityCount);
  document.querySelector("#metric-model-schemas").textContent = String(summary.modelSchemaCount);
  document.querySelector("#metric-standard-turn").textContent = String(summary.standardTurnCount);
  document.querySelector("#metric-conditional").textContent = String(summary.conditionalModelCount);
  document.querySelector("#metric-roadmap").textContent = String(summary.roadmapToolkitCount);
}

function makeFieldList(capability) {
  if (!capability.inputFields?.length) return null;
  const list = element("ul", "toolkit-input-list");
  for (const field of capability.inputFields) {
    const item = element("li", "toolkit-input-field");
    item.append(element("code", "toolkit-field-id", field.id));
    item.append(element("span", "toolkit-field-type", field.type));
    if (field.required) item.append(element("span", "toolkit-required", "必填"));
    if (field.options.length) item.append(element("span", "toolkit-field-options", "選項：" + field.options.join("、")));
    list.append(item);
  }
  return list;
}

function renderCapability(capability) {
  const details = element("details", "toolkit-capability");
  details.dataset.search = [capability.id, capability.purpose, capability.description,
    capability.limits.join(" "), capability.inputFields.map((field) => field.id).join(" ")].join(" ").toLocaleLowerCase("zh-Hant");
  details.dataset.exposure = capability.exposure.code;

  const summary = element("summary", "toolkit-capability-summary");
  const identity = element("span", "toolkit-capability-identity");
  identity.append(element("code", "toolkit-capability-id", capability.id));
  identity.append(element("span", "toolkit-capability-purpose", capability.purpose));
  summary.append(identity, element("span", "toolkit-exposure-tag", capability.exposure.label));
  details.append(summary);

  const body = element("div", "toolkit-capability-body");
  body.append(element("p", "toolkit-capability-description", capability.description));
  if (capability.sourceRequired) {
    body.append(element("p", "toolkit-capability-description", "來源要求：每個已填數字都要附用戶原話中的精確摘錄；未知欄位保持空白。"));
  }
  const tags = element("div", "toolkit-capability-tags");
  tags.append(element("span", "toolkit-small-tag", capability.accessLabel));
  tags.append(element("span", "toolkit-small-tag", capability.confirmationLabel));
  if (capability.requires.length) tags.append(element("span", "toolkit-small-tag toolkit-small-tag--conditional", "需要：" + capability.requires.join("、")));
  body.append(tags);

  const fields = makeFieldList(capability);
  if (fields) {
    const fieldSection = element("div", "toolkit-input-section");
    fieldSection.append(element("h4", "", "模型輸入欄位"), fields);
    body.append(fieldSection);
  }
  if (capability.limits.length) {
    const limits = element("ul", "toolkit-limit-list");
    for (const limit of capability.limits) limits.append(element("li", "", limit));
    const section = element("div", "toolkit-limit-section");
    section.append(element("h4", "", "平台限制"), limits);
    body.append(section);
  }
  details.append(body);
  return details;
}

function renderPackage(toolkit) {
  const card = element("details", "toolkit-package");
  card.dataset.status = toolkit.status;
  card.dataset.search = [toolkit.category, toolkit.title, toolkit.summary, toolkit.progress,
    toolkit.nextGate, toolkit.evidence, toolkit.capabilities.map((capability) =>
      [capability.id, capability.purpose, capability.description].join(" ")).join(" ")]
    .join(" ").toLocaleLowerCase("zh-Hant");

  const summary = element("summary", "toolkit-package-summary");
  const main = element("span", "toolkit-package-main");
  const topline = element("span", "toolkit-package-topline");
  topline.append(element("span", "toolkit-category", toolkit.category));
  topline.append(element("span", "toolkit-status toolkit-status--" + toolkit.status, toolkit.statusLabel));
  main.append(topline, element("strong", "toolkit-package-title", toolkit.title),
    element("span", "toolkit-package-summary-copy", toolkit.summary));
  const count = element("span", "toolkit-package-count");
  count.append(element("strong", "", String(toolkit.capabilities.length)), element("span", "", "項能力"));
  count.append(element("small", "", toolkit.capabilities.filter((capability) => capability.inputFields.length || capability.exposure.code !== "platform").length + " 項有模型規格"));
  summary.append(main, count);
  card.append(summary);

  const body = element("div", "toolkit-package-body");
  const progress = element("div", "toolkit-progress-panel");
  progress.append(element("p", "toolkit-progress-copy", toolkit.progress));
  appendMetaRow(progress, "尚待補足", toolkit.nextGate);
  appendMetaRow(progress, "進度依據", toolkit.evidence, "toolkit-evidence-row");
  body.append(progress);
  const capabilities = element("div", "toolkit-capabilities");
  for (const capability of toolkit.capabilities) capabilities.append(renderCapability(capability));
  body.append(capabilities);
  card.append(body);
  return card;
}

function renderRoadmapItem(item) {
  const card = element("article", "toolkit-roadmap-card");
  card.dataset.status = item.status;
  card.dataset.search = [item.priority, item.title, item.description, item.progress, item.reference]
    .join(" ").toLocaleLowerCase("zh-Hant");
  const top = element("div", "toolkit-roadmap-top");
  top.append(element("span", "toolkit-roadmap-priority", item.priority));
  top.append(element("span", "toolkit-status toolkit-status--" + item.status, item.statusLabel));
  card.append(top, element("h3", "", item.title), element("p", "toolkit-roadmap-description", item.description),
    element("p", "toolkit-roadmap-progress", item.progress), element("small", "toolkit-roadmap-reference", "依據：" + item.reference));
  return card;
}

function matchesFilter(code, filter) {
  if (filter === "all") return true;
  if (filter === "model") return code === "model";
  if (filter === "conditional") return code === "conditional";
  if (filter === "protected") return code === "platform" || code === "confirmed";
  return false;
}

function applyFilters() {
  if (!directory) return;
  const query = queryInput.value.trim().toLocaleLowerCase("zh-Hant");
  const filter = filterInput.value;
  let shownCapabilities = 0;
  let shownPackages = 0;

  for (const packageCard of packageList.querySelectorAll(".toolkit-package")) {
    const packageMatches = !query || packageCard.dataset.search.includes(query);
    let shownInPackage = 0;
    for (const capability of packageCard.querySelectorAll(".toolkit-capability")) {
      const visible = matchesFilter(capability.dataset.exposure, filter) &&
        (!query || packageMatches || capability.dataset.search.includes(query));
      capability.hidden = !visible;
      if (visible) shownInPackage += 1;
    }
    const visible = shownInPackage > 0;
    packageCard.hidden = !visible;
    if (visible) {
      shownPackages += 1;
      shownCapabilities += shownInPackage;
    }
  }

  let shownRoadmap = 0;
  for (const card of roadmapList.querySelectorAll(".toolkit-roadmap-card")) {
    const statusMatches = filter === "all" || filter === "proposal" && card.dataset.status === "proposal" ||
      filter === "deferred" && card.dataset.status === "deferred";
    const visible = statusMatches && (!query || card.dataset.search.includes(query));
    card.hidden = !visible;
    if (visible) shownRoadmap += 1;
  }

  const totalShown = shownCapabilities + shownRoadmap;
  resultNote.textContent = query || filter !== "all"
    ? `找到 ${totalShown} 項工具或規劃項目，涵蓋 ${shownPackages} 個現有工具包。`
    : `目前 catalog 有 ${directory.summary.platformCapabilityCount} 項能力，分為 ${directory.packages.length} 個任務工具包；另列 ${directory.roadmap.length} 個尚未開放項目。`;
  document.querySelector(".toolkits-roadmap").hidden = shownRoadmap === 0;
}

function renderDirectory(data) {
  directory = data;
  renderMetrics(data.summary);
  packageList.replaceChildren(...data.packages.map(renderPackage));
  roadmapList.replaceChildren(...data.roadmap.map(renderRoadmapItem));
  document.querySelector("#toolkits-updated").textContent = `進度資料更新：${data.updatedOn} · 依 handoff、工具合約及能力追溯記錄整理`;
  applyFilters();
}

async function loadDirectory() {
  try {
    const response = await fetch("/api/toolkits", { headers: { "X-Northstar-Session": sessionToken } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message ?? "目前無法讀取工具目錄。");
    renderDirectory(data);
    errorNote.hidden = true;
  } catch (error) {
    resultNote.textContent = "未能載入目錄。";
    errorNote.textContent = error instanceof Error ? error.message : "本機工具目錄暫時未能讀取。請重新載入頁面。";
    errorNote.hidden = false;
  }
}

queryInput.addEventListener("input", applyFilters);
filterInput.addEventListener("change", applyFilters);
document.querySelector("#toolkits-expand-all").addEventListener("click", () => {
  for (const card of packageList.querySelectorAll(".toolkit-package")) if (!card.hidden) card.open = true;
});
document.querySelector("#toolkits-collapse-all").addEventListener("click", () => {
  for (const card of packageList.querySelectorAll(".toolkit-package")) card.open = false;
});

loadDirectory();
