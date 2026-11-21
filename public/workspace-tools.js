import { renderCashflowEvidence } from "./evidence-chart.js";

const FIELD_LABELS = Object.freeze({
  monthly_income: "家庭每月收入（扣稅後）",
  current_rent: "目前租金（每月）",
  target_rent: "搬屋後租金（每月）",
  monthly_commitments: "其他主要開支（每月）",
  care_education: "孩子照顧和教育費（每月）",
  planning_scope: "這份計劃包括哪些人"
});

function fieldLabel(fieldId) {
  return FIELD_LABELS[fieldId] ?? "資料項目";
}

function memberLabel(relationship, ordinal = null) {
  const label = relationship === "partner" ? "伴侶" : relationship === "child" ? "子女" : "家庭成員";
  return label + (ordinal === null ? "" : " " + ordinal);
}

function textElement(element, tag, className, text) {
  return element(tag, className, text);
}

function safeDate(value) {
  if (!value) return "未記錄時間";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "時間格式不清楚";
  return new Intl.DateTimeFormat("zh-HK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Hong_Kong"
  }).format(date);
}

function formatAmount(moneyFromCents, cents) {
  return cents === null || cents === undefined ? "不清楚" : moneyFromCents(cents);
}

function previousCalendarMonth(value) {
  const [yearText, monthText] = value.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  return month === 1
    ? String(year - 1).padStart(4, "0") + "-12"
    : yearText + "-" + String(month - 1).padStart(2, "0");
}

function formatAgeObservation(observation) {
  if (!observation) return "未提供";
  const unit = observation.unit === "months" ? "個月" : "歲";
  const qualifier = observation.precision === "approximate" ? "約 " : "你表示 ";
  return qualifier + observation.amount + unit + (observation.asOf ? "（記錄時）" : "（日期未提供）");
}

function commandLabel(command) {
  const labels = {
    "confirm-budget-intake": "記錄每月收入和開支",
    "conversation-fact-auto-save": "記下對話資料",
    "undo-conversation-fact-auto-save": "取消剛才的記錄",
    "adopt-scenario": "已把新安排加入計劃",
    "confirm-planning-scope": "確認計劃包括哪些人",
    "confirm-household-completeness": "更新家庭成員名單",
    "set-household-member-inclusion": "更新成員是否加入計劃",
    "remove-household-member": "從計劃移除家庭成員",
    "record-monthly-cashflow-batch": "更新分類預算或每月實際"
  };
  return labels[command] ?? "更新計劃";
}

function scopeLabel(status) {
  if (status === "confirmed") return "已確認";
  if (status === "partial") return "只列出部分家庭成員";
  return "還未確認";
}

function householdCompletenessLabel(status) {
  if (status === "confirmed") return "已列出所有家庭成員";
  if (status === "partial") return "還有家庭成員未列出";
  return "還不知道有沒有列出所有家庭成員";
}

function actualScopeLabel(scopeId, accountLabel = null) {
  if (scopeId === "single_cash_account") return "現金戶口" + (accountLabel ? " · " + accountLabel : " · 未命名");
  if (scopeId === "cash_on_hand") return "手頭現金";
  return "未分類記錄";
}

function createCard(element, title, description, status = "待確認", variant = "ns-card--canvas") {
  const card = element("section", "step-card ns-card " + variant);
  const header = element("header", "step-card-header ns-card__header");
  const heading = document.createElement("div");
  heading.append(element("h3", "", title));
  if (description) heading.append(element("p", "", description));
  header.append(heading, element("span", "status-chip ns-badge ns-badge--pending", status));
  card.append(header);
  return card;
}

export function attachWorkspaceTools({
  api,
  element,
  moneyFromCents,
  getSnapshot,
  setSnapshot,
  setCurrentIntent,
  renderForm,
  renderSavedState,
  clearSessionView,
  showToast
}) {
  const canvasContent = document.querySelector("#canvas-content");
  const exportButton = document.querySelector("#export-backup");
  const importInput = document.querySelector("#import-backup");
  const restoreStatus = document.querySelector("#restore-status");

  async function refreshSnapshot() {
    const snapshot = await api("/api/state");
    setSnapshot(snapshot);
    return snapshot;
  }

  function renderHistory(snapshot) {
    canvasContent.replaceChildren();
    const card = createCard(
      element,
      "計劃記錄",
      "每次更新都會記下資料從哪裏來、何時開始，以及金額是估算還是已確認。",
      "記錄在這部電腦"
    );
    const body = element("div", "history-body");
    const overview = element("div", "scope-overview ns-alert ns-alert--info");
    overview.append(
      element("strong", "", "這份計劃包括哪些人：" + scopeLabel(snapshot.plan.scopeStatus)),
      element("span", "", "家庭成員都列出來了嗎？" + householdCompletenessLabel(snapshot.plan.householdCompleteness)),
      element("span", "", "這三件事分開記錄：計劃包括哪些人、是否列出所有家庭成員，以及收入和開支是否已填好。")
    );
    body.append(overview);

    const allRevisions = snapshot.revisions ?? [];
    const revisionsById = new Map(allRevisions.map((item) => [item.revisionId, item]));
    const cashflowRecordsById = new Map((snapshot.planning?.monthlyCashflowRecords ?? []).map((item) => [item.recordId, item]));
    const categoryRows = new Map((snapshot.monthlyCashflowOverview?.rows ?? []).map((item) => [item.flowType + ":" + item.categoryId, item]));
    const revisions = [...allRevisions].reverse();
    if (revisions.length === 0) {
      body.append(element("div", "ns-empty-state", "目前還沒有計劃記錄。"));
    }
    for (const revision of revisions) {
      const entry = element("article", "timeline-entry");
      const receipt = (snapshot.receipts ?? []).find((item) => item.revisionId === revision.revisionId);
      const previousRevision = revision.parentRevisionId ? revisionsById.get(revision.parentRevisionId) : null;
      const previousCashflowIds = new Set(previousRevision?.cashflowRecordIds ?? []);
      const cashflowChanges = (revision.cashflowRecordIds ?? [])
        .filter((recordId) => !previousCashflowIds.has(recordId))
        .map((recordId) => cashflowRecordsById.get(recordId))
        .filter(Boolean);
      const heading = element("div", "timeline-heading");
      heading.append(element("strong", "", "第 " + String(revision.revisionNumber) + " 次更新"));
      heading.append(element("span", "", commandLabel(revision.command)));
      heading.append(element("time", "", safeDate(revision.createdAt)));
      entry.append(heading);
      entry.append(element("p", "timeline-meta", "計劃包括哪些人：" + scopeLabel(revision.scopeStatus) + " · 家庭成員都列出來了嗎？" + householdCompletenessLabel(revision.householdCompleteness)));
      if (receipt?.changedFields?.length) {
        const list = document.createElement("ul");
        for (const field of receipt.changedFields) {
          const label = field.fieldId === "planning_scope" ? "這份計劃包括哪些人"
            : field.fieldId === "household_completeness" ? "家庭成員都列出來了嗎？"
            : field.fieldId === "household_member_removed" ? memberLabel(field.relationship, field.memberOrdinal) + "（已移除）"
              : field.fieldId === "household_member_inclusion" ? memberLabel(field.relationship, field.memberOrdinal) + "（是否加入計劃）"
                : field.fieldId === "household_member" ? memberLabel(field.relationship) + "（已記錄）"
                : fieldLabel(field.fieldId);
          const value = field.fieldId === "household_member_removed"
            ? "之前的記錄仍保留"
              : field.fieldId === "household_member_inclusion" ? (field.status === "included" ? "已加入計劃" : "暫不加入計劃")
              : field.fieldId === "household_member" ? "家庭關係和年齡"
                : field.fieldId === "planning_scope" ? scopeLabel(field.status)
                  : field.fieldId === "household_completeness" ? householdCompletenessLabel(field.status)
                  : field.status === "removed" ? "已撤回"
                  : formatAmount(moneyFromCents, field.amountCents);
          const change = document.createElement("li");
          change.className = "timeline-change";
          const primary = element("div", "timeline-change__primary");
          primary.append(element("strong", "timeline-change__label", label));
          const certaintyLabel = field.certainty === "estimate" ? "估算"
            : field.certainty === "unknown" ? "不清楚"
              : field.certainty === "confirmed" ? "已確認"
                : "";
          primary.append(element("span", "timeline-change__value", value + (certaintyLabel ? " · " + certaintyLabel : "")));
          change.append(primary);

          const metadata = [];
          if (field.sourceLabel) metadata.push("資料從哪裏來：" + (field.sourceLabel.includes("規劃對話") || field.sourceLabel === "你在對話中提供" ? "你在對話中提供" : field.sourceLabel === "你在共享 Canvas 表格提供" ? "你在表格中提供" : field.sourceLabel));
          if (field.fieldId === "household_member" || field.fieldId === "household_member_removed") {
            metadata.push("記下的年齡：" + formatAgeObservation(field.ageObservation));
            metadata.push(field.fieldId === "household_member_removed"
              ? "已從計劃移除，舊記錄仍可查看"
              : "已記在計劃中");
          } else if (field.fieldId === "household_member_inclusion") {
            metadata.push("之前的選擇：" + (field.previousStatus === "included" ? "已加入計劃" : field.previousStatus === "excluded" ? "暫不加入計劃" : "還未確認"));
            metadata.push("不會自動把收入或開支分給家庭成員");
          } else if (field.fieldId === "planning_scope") {
            metadata.push("已更新計劃包括的人");
          } else if (field.fieldId === "household_completeness") {
            metadata.push("不會改變每月收支計算");
          } else {
            if (field.validFrom) metadata.push("開始月份：" + field.validFrom);
            metadata.push("已記在這部電腦");
          }
          if (metadata.length) change.append(element("small", "timeline-change__metadata", metadata.join(" · ")));
          list.append(change);
        }
        entry.append(list);
      }
      if (receipt) entry.append(element("p", "timeline-meta", "記錄日期：" + safeDate(receipt.committedAt)));
      if (cashflowChanges.length) {
        const list = document.createElement("ul");
        for (const record of cashflowChanges) {
          const category = categoryRows.get(record.flowType + ":" + record.categoryId);
          const kindLabel = record.recordKind === "budget" ? "分類預算" : "每月實際";
          const flowLabel = record.flowType === "income" ? "收入" : "開支";
          const label = [kindLabel, flowLabel, category?.label ?? record.categoryId, record.month].join(" · ");
          const value = record.amountMinor === null ? "未知"
            : formatAmount(moneyFromCents, record.amountMinor) + (record.certainty === "estimate" ? " · 估算" : " · 已確認");
          const change = document.createElement("li");
          change.className = "timeline-change";
          const primary = element("div", "timeline-change__primary");
          primary.append(element("strong", "timeline-change__label", label), element("span", "timeline-change__value", value));
          change.append(primary, element("small", "timeline-change__metadata", record.sourceLabel + " · 記錄時間：" + safeDate(record.recordedAt)));
          list.append(change);
        }
        entry.append(list);
      }
      body.append(entry);
    }
    card.append(body);

    if (Object.keys(snapshot.facts ?? {}).length > 0) {
      const current = element("section", "history-section");
      current.append(element("h4", "", "目前記錄的資料"));
      for (const [fieldId, fact] of Object.entries(snapshot.facts)) {
        const row = element("div", "history-fact");
        row.append(element("strong", "", fieldLabel(fieldId)));
        row.append(element("span", "", formatAmount(moneyFromCents, fact.amountCents) + (fact.certainty === "estimate" ? " · 估算" : fact.certainty === "unknown" ? " · 不清楚" : "")));
        row.append(element("small", "", (fact.sourceLabel ?? "你提供的資料") + " · " + (fact.validFrom ?? "開始月份未填") + " · 記錄時間：" + safeDate(fact.createdAt)));
        current.append(row);
      }
      card.append(current);
    }

    const actuals = snapshot.actualObservations ?? [];
    if (actuals.length) {
      const section = element("section", "history-section");
      section.append(element("h4", "", "現金餘額記錄 · 不會計算總數"));
      const supersededIds = new Set(actuals.map((item) => item.supersedesObservationId).filter(Boolean));
      for (const observation of [...actuals].reverse()) {
        const superseded = supersededIds.has(observation.observationId);
        const row = element("div", "history-fact");
        row.append(element("strong", "", actualScopeLabel(observation.scopeId, observation.accountLabel) + " · " + observation.asOfDate));
        const observationKindLabel = observation.observationKind === "unchanged" ? " · 和上次相同" : observation.observationKind === "correction" ? " · 更正" : "";
        row.append(element("span", "", formatAmount(moneyFromCents, observation.amountCents) + observationKindLabel + (observation.certainty === "estimate" ? " · 估算" : " · 確認")));
        if (observation.supersedesObservationId) {
          row.append(element("small", "", (observation.observationKind === "unchanged" ? "沿用上次記錄 · 舊記錄仍在：" : "更正之前記錄 · 舊記錄仍在：") + observation.supersedesObservationId));
        }
        if (superseded) row.append(element("small", "", "這筆記錄已被較新的記錄取代；舊記錄仍在。"));
        row.append(element("small", "", (observation.sourceLabel ?? "你提供的資料") + " · 記錄時間：" + safeDate(observation.recordedAt) + " · 不代表全部財物或投資回報。"));
        if (observation.observationId && !superseded) {
          const unchanged = element("button", "ns-button ns-button--quiet", "記錄和上次相同");
          unchanged.type = "button";
          unchanged.addEventListener("click", () => renderActualForm(observation, true));
          const correct = element("button", "ns-button ns-button--quiet", "更正這筆記錄");
          correct.type = "button";
          correct.addEventListener("click", () => renderActualForm(observation));
          row.append(unchanged, correct);
        }
        section.append(row);
      }
      card.append(section);
    }

    const scenarios = snapshot.scenarios ?? [];
    if (scenarios.length) {
      const section = element("section", "history-section");
      section.append(element("h4", "", "已記錄的比較安排"));
      for (const scenario of [...scenarios].reverse()) {
        const row = element("div", "history-fact");
        row.append(element("strong", "", !scenario.label || scenario.label === "方案 B" ? "新安排" : scenario.label));
        row.append(element("span", "", scenario.status === "adopted" ? "已加入計劃" : scenario.status === "saved" ? "已記錄，還未使用" : scenario.status));
        row.append(element("small", "", "比較建立於 " + safeDate(scenario.createdAt)));
        if (scenario.status === "saved" && scenario.baseRevisionId === snapshot.plan.activeRevisionId) {
          const open = element("button", "ns-button ns-button--secondary", "查看並使用這個安排");
          open.type = "button";
          open.addEventListener("click", () => renderSavedScenario(scenario));
          row.append(open);
        }
        section.append(row);
      }
      card.append(section);
    }
    canvasContent.append(card);
  }

  async function openBudgetEditor() {
    try {
      const [form, snapshot] = await Promise.all([api("/api/forms/budget"), refreshSnapshot()]);
      const values = Object.entries(snapshot.facts ?? {}).map(([fieldId, fact]) => ({
        fieldId,
        amountCents: fact.amountCents,
        certainty: fact.certainty,
        effectiveMonth: fact.validFrom
      }));
      setCurrentIntent("查看或更改目前記錄的每月收支");
      renderForm(form, {}, values, null, null);
      canvasContent.focus?.();
    } catch (error) {
      showToast(error.message, true);
    }
  }

  function monthlyCashflowAmount(record) {
    if (!record) return "未記錄";
    return record.amountMinor === null
      ? "未知"
      : formatAmount(moneyFromCents, record.amountMinor) + (record.certainty === "estimate" ? " · 估算" : " · 已確認");
  }

  function monthlyCashflowInputAmount(record) {
    if (!record || record.amountMinor === null) return "";
    const amountMinor = BigInt(record.amountMinor);
    return (amountMinor / 100n).toString() + "." + (amountMinor % 100n).toString().padStart(2, "0");
  }

  function renderMonthlyCashflowOverview(overview, heading = "分類預算與實際盤點") {
    const card = createCard(
      element,
      heading,
      overview.month + " · 同一分類逐項比較；空白不當作零，也不跨類別加總。",
      "已保存"
    );
    const body = element("div", "operation-body");
    const recordedRows = overview.rows.filter((row) => row.budget || row.actual);
    if (!recordedRows.length) {
      body.append(element("p", "", "這個月份尚未有分類預算或實際盤點記錄。"));
    } else {
      for (const flowType of ["income", "expense"]) {
        const rows = recordedRows.filter((row) => row.flowType === flowType);
        if (!rows.length) continue;
        const section = element("section", "monthly-cashflow-overview-group");
        section.append(element("h4", "", flowType === "income" ? "收入" : "開支"));
        for (const row of rows) {
          const item = element("article", "monthly-cashflow-overview-row");
          item.append(element("strong", "", row.label));
          const values = element("div", "monthly-cashflow-overview-values");
          values.append(
            element("span", "", "預算：" + monthlyCashflowAmount(row.budget)),
            element("span", "", "實際：" + monthlyCashflowAmount(row.actual))
          );
          const variance = row.varianceMinor === null
            ? "暫不能比較"
            : row.varianceStatus === "on_budget" ? "與預算相同"
              : (BigInt(row.varianceMinor) > 0n ? "較預算多 " : "較預算少 ") + formatAmount(moneyFromCents, row.varianceMinor.replace(/^-/, ""));
          values.append(element("span", "monthly-cashflow-variance", "差額：" + variance));
          item.append(values);
          section.append(item);
        }
        body.append(section);
      }
    }
    body.append(element("p", "candidate-source", "差額只表示實際和預算的算術差異，不評價支出是否合適或財務是否健康。"));
    const actions = element("div", "operation-actions");
    const budget = element("button", "ns-button ns-button--secondary", "設定或更新分類預算");
    const actual = element("button", "ns-button ns-button--primary", "盤點已結束月份實際");
    budget.type = actual.type = "button";
    budget.addEventListener("click", () => { void openMonthlyCashflowForm({ recordKind: "budget", month: overview.month }); });
    actual.addEventListener("click", async () => {
      try {
        const snapshot = await refreshSnapshot();
        const selectedActualMonth = overview.month < snapshot.currentHongKongMonth
          ? overview.month
          : snapshot.previousCompletedHongKongMonth;
        await openMonthlyCashflowForm({ recordKind: "actual", month: selectedActualMonth });
      } catch (error) {
        showToast(error.message, true);
      }
    });
    actions.append(budget, actual);
    body.append(actions);
    card.append(body);
    canvasContent.replaceChildren(card);
  }

  async function openMonthlyCashflowForm({ recordKind = "budget", month = null, draftValues = null } = {}) {
    if (!["budget", "actual"].includes(recordKind)) return showToast("分類收支種類無法識別。", true);
    try {
      const snapshot = await refreshSnapshot();
      let selectedMonth = month ?? (recordKind === "actual" ? snapshot.previousCompletedHongKongMonth : snapshot.currentHongKongMonth);
      if (typeof selectedMonth !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/u.test(selectedMonth)) {
        throw new Error("月份格式不正確，請選擇年月。 ");
      }
      setCurrentIntent(recordKind === "budget" ? "整理家庭每月分類預算" : "盤點指定月份的實際收入和開支");
      const title = recordKind === "budget" ? "設定分類預算" : "盤點每月實際收支";
      const description = recordKind === "budget"
        ? "預算代表家庭打算如何安排；由選定月份起生效，之後可按月更新。先整理有用的分類即可。"
        : "記錄已結束月份整月收到的收入和已支付的開支總額；不是月中截至目前的累計。會和預算分開保存。這不是逐筆交易帳。";
      const card = createCard(element, title, description, "草稿未保存");
      const body = element("div", "operation-body");
      let currentDraftValues = draftValues ? { ...draftValues } : {};
      const intro = element("p", "", "有數字才填；留空代表這次不更改該分類，不代表金額是零。你可以用估算，或選「未知」。金額以目前計劃貨幣 " + snapshot.plan.currency + " 記錄。聊天中清楚提及的資料已預填，請逐項核對。");
      const monthField = element("label", "ns-field");
      monthField.append(element("span", "ns-field__label", recordKind === "budget" ? "預算開始月份" : "實際月份"));
      const monthInput = element("input", "ns-input");
      monthInput.type = "month";
      monthInput.required = true;
      monthInput.value = selectedMonth;
      if (recordKind === "actual") monthInput.max = snapshot.previousCompletedHongKongMonth;
      monthField.append(monthInput, element("span", "ns-field__help", recordKind === "budget" ? "預算從這個月起生效；較早月份的記錄不會改寫。" : "只記錄已結束月份的整月實際總額；選擇較早月份，更新會保留舊版本。"));
      const categoryFields = element("div", "monthly-cashflow-fields");
      const error = element("p", "ns-alert ns-alert--warning", "");
      error.hidden = true;
      const form = document.createElement("form");
      form.noValidate = true;
      const actions = element("div", "operation-actions");
      const preview = element("button", "ns-button ns-button--primary", "檢查這次資料");
      preview.type = "submit";
      actions.append(preview);
      const note = element("div", "ns-alert ns-alert--info", "每個分類只記錄一個月度金額。確認後會加入新計劃版本；空白分類、其他月份和現金餘額不會改變。 ");
      form.append(monthField, categoryFields, error, actions, note);
      body.append(intro, form);
      card.append(body);
      canvasContent.replaceChildren(card);

      let overview = await api("/api/cashflow/overview?month=" + encodeURIComponent(selectedMonth));
      let renderedInputs = new Map();
      async function renderCategories(draftValues = null) {
        selectedMonth = monthInput.value;
        if (!/^\d{4}-(0[1-9]|1[0-2])$/u.test(selectedMonth)) return;
        overview = await api("/api/cashflow/overview?month=" + encodeURIComponent(selectedMonth));
        categoryFields.replaceChildren();
        renderedInputs = new Map();
        for (const flowType of ["income", "expense"]) {
          const section = element("section", "monthly-cashflow-section");
          section.append(element("h4", "", flowType === "income" ? "收入分類" : "開支分類"));
          for (const row of overview.rows.filter((item) => item.flowType === flowType)) {
            const currentRecord = flowType === row.flowType ? (recordKind === "budget" ? row.budget : row.actual) : null;
            const current = element("p", "monthly-cashflow-current", recordKind === "budget"
              ? "目前有效預算：" + monthlyCashflowAmount(currentRecord) + (currentRecord && currentRecord.month !== selectedMonth ? " · 自 " + currentRecord.month + " 起" : "")
              : "該月已記錄實際：" + monthlyCashflowAmount(currentRecord));
            const item = element("section", "monthly-cashflow-field");
            const label = element("label", "ns-field__label", row.label);
            const input = element("input", "ns-input");
            input.type = "text";
            input.inputMode = "decimal";
            input.autocomplete = "off";
            input.maxLength = 30;
            input.placeholder = "留空 = 不更改";
            const key = flowType + ":" + row.categoryId;
            input.id = "monthly-cashflow-" + key.replace(/[^a-z0-9_-]/giu, "-");
            label.htmlFor = input.id;
            const certainty = document.createElement("select");
            certainty.className = "ns-select";
            certainty.setAttribute("aria-label", row.label + "的資料狀態");
            certainty.append(
              new Option("選擇狀態", ""),
              new Option("已確認", "confirmed"),
              new Option("估算", "estimate"),
              new Option("未知", "unknown")
            );
            const exactPeriodRecord = currentRecord?.month === selectedMonth ? currentRecord : null;
            if (exactPeriodRecord) {
              input.value = monthlyCashflowInputAmount(exactPeriodRecord);
              certainty.value = exactPeriodRecord.certainty;
            }
            if (currentDraftValues[key]) {
              input.value = currentDraftValues[key].amount ?? "";
              certainty.value = currentDraftValues[key].certainty ?? "";
            }
            const sourceNote = currentDraftValues[key]?.sourceExcerpt
              ? element("small", "candidate-source", "按你說過的原句預填，請核對：「" + currentDraftValues[key].sourceExcerpt + "」")
              : null;
            input.addEventListener("input", () => {
              const wasPrefilled = Boolean(currentDraftValues[key]?.sourceExcerpt);
              currentDraftValues[key] = { amount: input.value, certainty: certainty.value };
              if (wasPrefilled && sourceNote) sourceNote.textContent = "你已修改這項資料，請重新核對分類、金額和狀態。";
            });
            certainty.addEventListener("change", () => {
              const wasPrefilled = Boolean(currentDraftValues[key]?.sourceExcerpt);
              currentDraftValues[key] = { amount: input.value, certainty: certainty.value };
              if (wasPrefilled && sourceNote) sourceNote.textContent = "你已修改這項資料，請重新核對分類、金額和狀態。";
            });
            label.append(input);
            const controls = element("div", "monthly-cashflow-controls");
            controls.append(certainty);
            item.append(label, current, element("small", "ns-field__help", row.meaning), ...(sourceNote ? [sourceNote] : []), controls);
            section.append(item);
            renderedInputs.set(key, { flowType, categoryId: row.categoryId, input, certainty });
          }
          categoryFields.append(section);
        }
      }

      monthInput.addEventListener("change", () => { void renderCategories(currentDraftValues); });
      await renderCategories();
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        error.hidden = true;
        selectedMonth = monthInput.value;
        if (!/^\d{4}-(0[1-9]|1[0-2])$/u.test(selectedMonth)) {
          error.textContent = "請選擇有效月份。";
          error.hidden = false;
          monthInput.focus();
          return;
        }
        if (recordKind === "actual" && selectedMonth >= snapshot.currentHongKongMonth) {
          error.textContent = "實際盤點只記錄已結束月份的整月合計；請選擇本月之前的月份。";
          error.hidden = false;
          monthInput.focus();
          return;
        }
        const entries = [];
        const draftValues = {};
        for (const [key, control] of renderedInputs) {
          const amount = control.input.value.trim();
          const certainty = control.certainty.value;
          draftValues[key] = { amount, certainty };
          if (!amount && !certainty) continue;
          if (certainty === "unknown") {
            if (amount) {
              error.textContent = "選擇「未知」時請留空金額。";
              error.hidden = false;
              control.input.focus();
              return;
            }
            entries.push({ flowType: control.flowType, categoryId: control.categoryId, amount: null, certainty });
          } else {
            if (!amount || !["confirmed", "estimate"].includes(certainty)) {
              error.textContent = "每個有金額的分類都要選「已確認」或「估算」；也可以清空金額和狀態，略過該分類。";
              error.hidden = false;
              control.input.focus();
              return;
            }
            entries.push({ flowType: control.flowType, categoryId: control.categoryId, amount, certainty });
          }
        }
        if (!entries.length) {
          error.textContent = "這次沒有輸入要更新的分類；資料沒有改動。";
          error.hidden = false;
          return;
        }
        preview.disabled = true;
        try {
          const candidate = await api("/api/cashflow/batch/prepare", { recordKind, month: selectedMonth, entries });
          if (candidate.status === "unchanged") {
            showToast("輸入內容和已記錄資料相同，沒有重複新增。");
            preview.disabled = false;
            return;
          }
          renderMonthlyCashflowCandidate(candidate, draftValues);
        } catch (reason) {
          error.textContent = reason.message;
          error.hidden = false;
          preview.disabled = false;
        }
      });
      canvasContent.focus?.();
    } catch (error) {
      showToast(error.message, true);
    }
  }

  function renderMonthlyCashflowCandidate(candidate, draftValues) {
    const kindLabel = candidate.recordKind === "budget" ? "分類預算" : "每月實際盤點";
    const card = createCard(element, "確認這次分類資料", candidate.month + " · " + kindLabel, "等你確認");
    const body = element("div", "operation-body");
    for (const entry of candidate.entries ?? []) {
      const amount = entry.amountMinor === null ? "未知" : formatAmount(moneyFromCents, entry.amountMinor);
      const status = entry.certainty === "estimate" ? "估算" : entry.certainty === "unknown" ? "未知" : "已確認";
      const old = entry.previous
        ? " · 原記錄：" + (entry.previous.amountMinor === null ? "未知" : formatAmount(moneyFromCents, entry.previous.amountMinor))
        : " · 新分類記錄";
      body.append(element("div", "candidate-row", entry.label + "：" + amount + "（" + status + "）" + old));
    }
    body.append(element("p", "candidate-source", "確認後會保存每項分類和本次修訂來源；預算和實際仍會分開，不會把其他月份或未填分類當作零。"));
    const actions = element("div", "candidate-actions");
    const edit = element("button", "ns-button ns-button--secondary", "返回修改");
    edit.type = "button";
    edit.addEventListener("click", () => { void openMonthlyCashflowFormWithDraft(candidate.recordKind, candidate.month, draftValues); });
    const confirm = element("button", "ns-button ns-button--primary", "確認並保存這組資料");
    confirm.type = "button";
    confirm.addEventListener("click", async () => {
      confirm.disabled = true;
      try {
        const saved = await api("/api/cashflow/batch/confirm", {
          candidateId: candidate.candidateId,
          confirmationToken: candidate.confirmationToken,
          confirmed: true
        });
        await refreshSnapshot();
        showToast((saved.recordKind === "budget" ? "分類預算" : "每月實際盤點") + "已保存（第 " + String(saved.revisionNumber) + " 次更新）。");
        renderMonthlyCashflowOverview(saved.overview, "已保存的分類預算與實際盤點");
      } catch (reason) {
        showToast(reason.message, true);
        confirm.disabled = false;
      }
    });
    actions.append(edit, confirm);
    body.append(actions);
    card.append(body);
    canvasContent.replaceChildren(card);
  }

  async function openMonthlyCashflowFormWithDraft(recordKind, month, draftValues) {
    await openMonthlyCashflowForm({ recordKind, month, draftValues });
  }

  function renderScopeCard() {
    const snapshot = getSnapshot();
    const card = createCard(
      element,
      "確認這份計劃包括哪些人",
      "只會記下你的選擇，不會猜測姓名或出生日期。",
      scopeLabel(snapshot?.plan?.scopeStatus ?? "unknown")
    );
    const body = element("div", "operation-body");
    body.append(element("p", "", "你可以只列出已確認的家庭成員，也可以確認想加入計劃的人都已列出。這不代表收入、開支或財物都已記錄。"));
    const actions = element("div", "operation-actions");
    const partial = element("button", "ns-button ns-button--secondary", "只列出目前確認的成員");
    const complete = element("button", "ns-button ns-button--primary", "所有家庭成員都已列出");
    partial.type = complete.type = "button";
    partial.addEventListener("click", () => saveScope("partial", partial));
    complete.addEventListener("click", () => saveScope("confirmed", complete));
    actions.append(partial, complete);
    body.append(actions);
    const completeness = element("section", "scope-completeness-panel");
    completeness.append(
      element("h4", "", "家庭成員都列出來了嗎？"),
      element("p", "", "現在：" + householdCompletenessLabel(snapshot?.plan?.householdCompleteness ?? "unknown")),
      element("p", "", "請按你知道的情況選擇。我們不會按人數猜測。這個選擇不會改變計劃包括哪些人或計算結果；新增或移除成員後，請再確認一次。")
    );
    const completenessLabel = element("label", "ns-field");
    completenessLabel.append(element("span", "ns-field__label", "家庭成員都列出來了嗎？"));
    const completenessSelect = element("select", "ns-select");
    completenessSelect.setAttribute("aria-label", "家庭成員都列出來了嗎？");
    completenessSelect.required = true;
    completenessSelect.append(new Option("請選擇", ""), new Option("還有人未列出", "partial"), new Option("已列出所有家庭成員", "confirmed"));
    completenessLabel.append(completenessSelect);
    const completenessActions = element("div", "operation-actions");
    const saveCompleteness = element("button", "ns-button ns-button--primary", "記錄這個選擇");
    saveCompleteness.type = "button";
    saveCompleteness.addEventListener("click", () => saveHouseholdCompleteness(completenessSelect.value, saveCompleteness));
    completenessActions.append(saveCompleteness);
    completeness.append(completenessLabel, completenessActions);
    body.append(completeness);
    card.append(body);
    canvasContent.replaceChildren(card);
  }

  async function saveScope(scopeStatus, button) {
    button.disabled = true;
    try {
      const result = await api("/api/scope/confirm", { scopeStatus, confirmed: true });
      const snapshot = await refreshSnapshot();
      showToast("已記錄這份計劃包括哪些人（第 " + result.receipt.revisionNumber + " 次更新）。");
      renderHistory(snapshot);
    } catch (error) {
      showToast(error.message, true);
      button.disabled = false;
    }
  }

  async function saveHouseholdCompleteness(householdCompleteness, button) {
    if (!["partial", "confirmed"].includes(householdCompleteness)) {
      showToast("請先回答家庭成員是否都已列出。", true);
      return;
    }
    button.disabled = true;
    try {
      const result = await api("/api/household/completeness/confirm", { householdCompleteness, confirmed: true });
      const snapshot = await refreshSnapshot();
      showToast("已記錄你是否列出所有家庭成員（第 " + result.receipt.revisionNumber + " 次更新）。" + (result.replayed ? "這項資料早已記下。" : ""));
      renderHistory(snapshot);
    } catch (error) {
      showToast(error.message, true);
      button.disabled = false;
    }
  }

  function renderActualForm(supersedesObservation = null, isUnchanged = false) {
    const hasPreviousObservation = Boolean(supersedesObservation?.observationId);
    const isCorrection = hasPreviousObservation && !isUnchanged;
    const card = createCard(
      element,
      isUnchanged ? "記錄餘額和上次相同" : isCorrection ? "更正之前的餘額記錄" : "記錄現金餘額",
      isUnchanged
        ? "請選一個較後的日期。金額和是否估算會沿用你選的上次記錄。"
        : "請填日期和現金餘額。這筆記錄不會用來計算每月剩餘金額或全部財物。",
      "還未記錄"
    );
    const form = element("form", "operation-form ns-library-stack");
    form.noValidate = true;
    const scopeField = element("label", "ns-field");
    scopeField.append(element("span", "ns-field__label", "記錄哪裏的現金"));
    const scope = element("select", "ns-select");
    scope.name = "scopeId";
    scope.required = true;
    scope.append(new Option("一個現金戶口的餘額", "single_cash_account"), new Option("手上的現金", "cash_on_hand"));
    if (hasPreviousObservation) {
      scope.value = supersedesObservation.scopeId;
      scope.disabled = true;
      scopeField.append(element("span", "ns-field__help", isUnchanged
        ? "這筆新記錄會沿用同一戶口和金額，並使用較後日期。"
        : "更正後會和之前的記錄連在一起，並保留原本戶口。"));
    }
    scopeField.append(scope);
    const accountLabelField = element("label", "ns-field");
    accountLabelField.append(element("span", "ns-field__label", "現金戶口名稱"));
    const accountLabel = element("input", "ns-input");
    accountLabel.type = "text";
    accountLabel.name = "accountLabel";
    accountLabel.maxLength = 80;
    accountLabel.autocomplete = "off";
    accountLabel.placeholder = "例如：日常戶口";
    accountLabel.setAttribute("aria-describedby", "actual-account-label-help");
    if (hasPreviousObservation) {
      accountLabel.value = supersedesObservation.accountLabel ?? "";
      accountLabel.readOnly = true;
    }
    const accountLabelHelp = element("span", "ns-field__help", hasPreviousObservation && !supersedesObservation.accountLabel
      ? "上次沒有填名稱；這次也會留空。"
      : "填一個方便辨認的名稱，例如「日常戶口」。不要填戶口號碼或卡號。這個名稱只會留在這部電腦。");
    accountLabelHelp.id = "actual-account-label-help";
    accountLabelField.append(accountLabel, accountLabelHelp);
    const updateAccountLabelField = () => {
      const isCashAccount = scope.value === "single_cash_account";
      accountLabelField.hidden = !isCashAccount;
      accountLabel.required = isCashAccount && !hasPreviousObservation;
      if (!isCashAccount) accountLabel.value = "";
    };
    scope.addEventListener("change", updateAccountLabelField);
    updateAccountLabelField();
    const dateField = element("label", "ns-field");
    dateField.append(element("span", "ns-field__label", "記錄日期"));
    const date = element("input", "ns-input");
    date.type = "date";
    date.name = "asOfDate";
    date.required = true;
    if (isCorrection) date.value = supersedesObservation.asOfDate;
    if (isUnchanged && supersedesObservation?.asOfDate) {
      const nextDay = new Date(supersedesObservation.asOfDate + "T00:00:00Z");
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      date.min = nextDay.toISOString().slice(0, 10);
    }
    dateField.append(date);
    const amountField = element("label", "ns-field");
    amountField.append(element("span", "ns-field__label", "餘額 · 港元"));
    const amount = element("input", "ns-input");
    amount.type = "text";
    amount.name = "amount";
    amount.inputMode = "decimal";
    amount.required = true;
    amount.placeholder = "例如 12500.00";
    if (hasPreviousObservation) {
      const cents = BigInt(supersedesObservation.amountCents);
      amount.value = (cents / 100n).toString() + "." + (cents % 100n).toString().padStart(2, "0");
    }
    if (isUnchanged) amount.readOnly = true;
    amountField.append(amount);
    const certaintyField = element("label", "ns-field");
    certaintyField.append(element("span", "ns-field__label", "這個金額是估算嗎？"));
    const certainty = element("select", "ns-select");
    certainty.name = "certainty";
    certainty.append(new Option("估算", "estimate"), new Option("已確認", "confirmed"));
    if (hasPreviousObservation) certainty.value = supersedesObservation.certainty;
    if (isUnchanged) {
      certainty.disabled = true;
      certaintyField.append(element("span", "ns-field__help", "沿用上次的選擇。"));
    }
    certaintyField.append(certainty);
    const error = element("p", "operation-error ns-field__error", "");
    error.hidden = true;
    const actions = element("div", "operation-actions");
    const preview = element("button", "ns-button ns-button--primary", "查看記錄內容");
    preview.type = "submit";
    actions.append(preview);
    form.append(scopeField, accountLabelField, dateField, amountField, certaintyField, error, actions);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      preview.disabled = true;
      try {
        const candidate = await api("/api/actuals/preview", {
          accountLabel: scope.value === "single_cash_account" ? accountLabel.value.trim() : null,
          scopeId: scope.value,
          asOfDate: date.value,
          amount: amount.value.trim(),
          certainty: certainty.value,
          supersedesObservationId: hasPreviousObservation ? supersedesObservation.observationId : null,
          ...(isUnchanged ? { unchanged: true } : {})
        });
        renderActualCandidate(candidate);
      } catch (reason) {
        error.textContent = reason.message;
        error.hidden = false;
        preview.disabled = false;
      }
    });
    card.append(form, element("div", "ns-alert ns-alert--pending", isUnchanged
      ? "會用上次的金額和狀態新增一筆較後日期的記錄；不會改變目前計劃。"
      : "每筆記錄只寫下一個日期和一個戶口的餘額；空白不會當作零，也不會計算全部財物。"));
    canvasContent.replaceChildren(card);
  }

  async function openActualForm({ action = "record" } = {}) {
    if (action !== "unchanged") {
      renderActualForm();
      return;
    }
    try {
      const snapshot = await refreshSnapshot();
      const observations = snapshot.actualObservations ?? [];
      const supersededIds = new Set(observations.map((item) => item.supersedesObservationId).filter(Boolean));
      const available = [...observations].filter((item) => !supersededIds.has(item.observationId)).reverse();
      const card = createCard(element, "選擇要使用的記錄", "只會使用你選的戶口餘額，不會混入其他戶口的金額。", "只查看這部電腦的資料");
      const body = element("div", "history-body");
      if (available.length === 0) {
        body.append(element("div", "ns-empty-state", "還沒有可沿用的現金餘額記錄。請先記錄一筆；系統不會猜測金額。"));
        const record = element("button", "ns-button ns-button--primary", "先記錄現金餘額");
        record.type = "button";
        record.addEventListener("click", () => renderActualForm());
        body.append(record);
      } else {
        for (const observation of available) {
          const option = element("article", "history-fact");
          option.append(
            element("strong", "", actualScopeLabel(observation.scopeId, observation.accountLabel) + " · " + observation.asOfDate),
            element("span", "", formatAmount(moneyFromCents, observation.amountCents) + (observation.certainty === "estimate" ? " · 估算" : " · 已確認")),
            element("small", "", "只沿用這筆記錄 · 記錄於 " + safeDate(observation.recordedAt))
          );
          const choose = element("button", "ns-button ns-button--secondary", "記錄和上次相同的金額");
          choose.type = "button";
          choose.addEventListener("click", () => renderActualForm(observation, true));
          option.append(choose);
          body.append(option);
        }
      }
      card.append(body);
      canvasContent.replaceChildren(card);
    } catch (error) {
      showToast(error.message, true);
    }
  }

  function renderActualCandidate(candidate) {
    const observation = candidate.observation;
    const isUnchanged = observation.observationKind === "unchanged";
    const card = createCard(element, isUnchanged ? "確認餘額和上次相同" : "確認這筆現金餘額", "確認後會加到現金餘額記錄；不會改變目前計劃或比較結果。", "等你確認");
    const body = element("div", "operation-body");
    if (candidate.supersedesObservation) {
      const previous = candidate.supersedesObservation;
      body.append(element("div", "candidate-source", "之前的記錄：" + actualScopeLabel(previous.scopeId, previous.accountLabel) + " · " + previous.asOfDate + " · " + formatAmount(moneyFromCents, previous.amountCents) + (previous.certainty === "estimate" ? " · 估算" : " · 已確認")));
      body.append(element("div", "candidate-source", (isUnchanged ? "沿用記錄：" : "更正記錄：") + (previous.sourceLabel ?? "之前的記錄") + " · 記錄於 " + safeDate(previous.recordedAt)));
    }
    body.append(element("div", "candidate-row", actualScopeLabel(observation.scopeId, observation.accountLabel) + " · " + observation.asOfDate));
    body.append(element("strong", "candidate-value", formatAmount(moneyFromCents, observation.amountCents) + (observation.certainty === "estimate" ? " · 估算" : " · 已確認")));
    if (isUnchanged) body.append(element("p", "candidate-source", "這筆會記作和上次相同，並沿用原金額和狀態；上次的記錄仍保留。"));
    else if (observation.supersedesObservationId) body.append(element("p", "candidate-source", "這會新增一筆更正記錄；舊記錄仍會保留。"));
    const actions = element("div", "candidate-actions");
    const edit = element("button", "ns-button ns-button--secondary", "返回修改");
    edit.type = "button";
    edit.addEventListener("click", () => renderActualForm(candidate.supersedesObservation, isUnchanged));
    const confirm = element("button", "ns-button ns-button--primary", "確認並記錄");
    confirm.type = "button";
    confirm.addEventListener("click", async () => {
      confirm.disabled = true;
      try {
        await api("/api/actuals/confirm", {
          candidateId: candidate.candidateId,
          confirmationToken: candidate.confirmationToken,
          confirmed: true
        });
        const snapshot = await refreshSnapshot();
        showToast(isUnchanged ? "已記錄餘額和上次相同；目前計劃沒有改變。" : "已記錄現金餘額；目前計劃沒有改變。");
        renderHistory(snapshot);
      } catch (error) {
        showToast(error.message, true);
        confirm.disabled = false;
      }
    });
    actions.append(edit, confirm);
    body.append(actions, element("div", "ns-alert ns-alert--info", isUnchanged
      ? "這筆記錄使用較後日期和上次的金額。戶口名稱只留在這部電腦，不會把其他戶口的錢加在一起，也不會計算投資回報。"
      : "這只記錄某一天的一筆餘額。戶口名稱只留在這部電腦；空白不會當作零，也不會把其他戶口的錢加在一起或計算投資回報。"));
    card.append(body);
    canvasContent.replaceChildren(card);
  }

  async function renderScenarioForm() {
    try {
      const [schema, snapshot] = await Promise.all([api("/api/forms/scenario"), refreshSnapshot()]);
      const card = createCard(
        element,
        "比較目前安排和新安排",
        "會用目前記錄作比較；你填的改動會用來計算新安排。",
        "只作比較，不會改變目前資料"
      );
      const form = element("form", "operation-form");
      form.noValidate = true;
      const rows = [];
      for (const field of schema.fields) {
        const wrapper = element("section", "scenario-field ns-field");
        const label = element("label", "ns-field__label", field.label);
        const amount = element("input", "ns-input");
        amount.type = "text";
        amount.inputMode = "decimal";
        amount.name = field.fieldId;
        amount.placeholder = "有改變才填";
        label.htmlFor = "scenario-" + field.fieldId;
        amount.id = label.htmlFor;
        const help = element("span", "ns-field__help", field.help);
        const meta = element("div", "scenario-field-meta");
        const certainty = element("select", "ns-select");
        certainty.name = field.fieldId + "-certainty";
        certainty.append(new Option("估算", "estimate"), new Option("直接確認", "confirmed"));
        const effectiveMonth = element("input", "ns-input");
        effectiveMonth.type = "month";
        effectiveMonth.name = field.fieldId + "-effectiveMonth";
        effectiveMonth.setAttribute("aria-label", field.label + "的開始月份");
        meta.append(certainty, effectiveMonth);
        wrapper.append(label, amount, help, meta);
        form.append(wrapper);
        rows.push({ field, amount, certainty, effectiveMonth });
      }
      const disclaimer = element("div", "ns-alert ns-alert--pending", "留空表示新安排和目前一樣。若目前資料不清楚，就不能比較。這只比較你列出的每月金額，不會判斷你是否付得起。");
      const error = element("p", "operation-error ns-field__error", "");
      error.hidden = true;
      const actions = element("div", "operation-actions");
      const submit = element("button", "ns-button ns-button--primary", "比較兩個安排");
      submit.type = "submit";
      actions.append(submit);
      form.append(disclaimer, error, actions);
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const changes = rows
          .filter(({ amount }) => amount.value.trim())
          .map(({ field, amount, certainty, effectiveMonth }) => ({
            fieldId: field.fieldId,
            amount: amount.value.trim(),
            certainty: certainty.value,
            effectiveMonth: effectiveMonth.value || null
          }));
        if (changes.length === 0) {
          error.textContent = "請填寫至少一項和目前不同的金額。";
          error.hidden = false;
          return;
        }
        submit.disabled = true;
        try {
          const result = await api("/api/scenarios/preview", { label: "方案 B", changes });
          renderScenarioPreview(result);
        } catch (reason) {
          error.textContent = reason.message;
          error.hidden = false;
          submit.disabled = false;
        }
      });
      card.append(form);
      canvasContent.replaceChildren(card);
    } catch (error) {
      showToast(error.message, true);
    }
  }

  function renderComparisonMetrics(evidence) {
    const metrics = element("div", "comparison-metrics");
    const values = [
      { label: "每月餘額（已列項目）", baseline: evidence.baseline?.valueCents, proposed: evidence.proposed?.valueCents },
      { label: "與目前安排相差", baseline: "0", proposed: evidence.deltaCents ?? null, delta: true }
    ];
    for (const metric of values) {
      const item = element("section", "comparison-metric");
      item.append(element("h4", "", metric.label));
      const pair = element("div", "comparison-metric__pair");
      for (const [label, cents] of [["目前安排", metric.baseline], ["新安排", metric.proposed]]) {
        const value = element("div", "comparison-metric__value");
        value.append(element("span", "comparison-metric__label", label));
        let amount = cents === null || cents === undefined ? "資料不足" : formatAmount(moneyFromCents, cents);
        if (metric.delta && cents !== null && cents !== undefined && /^-?\d+$/u.test(String(cents)) && BigInt(cents) > 0n) {
          amount = "+" + moneyFromCents(cents);
        }
        value.append(element("strong", "comparison-metric__amount", amount));
        pair.append(value);
      }
      item.append(pair);
      metrics.append(item);
    }
    return metrics;
  }

  function renderScenarioPreview(result) {
    const { evidence } = result;
    const card = createCard(
      element,
      "比較結果",
      "左邊是目前安排；右邊只計算你剛才填寫的變動。",
      evidence.coverage === "complete_for_metric" ? "可計算所列項目" : "資料不足",
      "ns-card--insight"
    );
    const body = element("div", "comparison-body");
    if (evidence.coverage === "complete_for_metric") {
      body.append(renderComparisonMetrics(evidence));
      const visualization = renderCashflowEvidence(evidence, { element, moneyFromCents });
      if (visualization) body.append(visualization);
      body.append(element("p", "comparison-delta", "每月餘額相差：" + (BigInt(evidence.deltaCents) > 0n ? "+" : "") + moneyFromCents(evidence.deltaCents)));
    } else {
      body.append(element("div", "ns-alert ns-alert--pending", "資料不足或未填開始月份，所以沒有顯示比較金額。請查看目前資料和新安排的開始月份。"));
      body.append(renderComparisonMetrics(evidence));
    }
    const changeList = document.createElement("ul");
    for (const change of evidence.changes) {
      changeList.append(element("li", "", fieldLabel(change.fieldId) + "：" + moneyFromCents(change.amountCents) + (change.certainty === "estimate" ? " · 估算" : " · 已確認") + " · " + (change.effectiveMonth ?? "開始月份未填")));
    }
      body.append(element("h4", "", "新安排有哪些不同"), changeList);
    body.append(element("div", "ns-alert ns-alert--pending", evidence.limitations.join(" ")));
    const actions = element("div", "operation-actions");
    const edit = element("button", "ns-button ns-button--secondary", "返回修改");
    edit.type = "button";
    edit.addEventListener("click", renderScenarioForm);
    const save = element("button", "ns-button ns-button--primary", "記錄這次比較");
    save.type = "button";
    save.addEventListener("click", async () => {
      save.disabled = true;
      try {
        const committed = await api("/api/scenarios/save", {
          candidateId: result.candidateId,
          confirmationToken: result.confirmationToken,
          confirmed: true
        });
        const snapshot = await refreshSnapshot();
        renderSavedScenario(committed.scenario);
        showToast("比較已記錄；目前安排沒有改變。");
      } catch (error) {
        showToast(error.message, true);
        save.disabled = false;
      }
    });
    actions.append(edit, save);
    body.append(actions);
    card.append(body);
    canvasContent.replaceChildren(card);
  }

  function renderSavedScenario(scenario) {
    const card = createCard(element, !scenario.label || scenario.label === "方案 B" ? "新安排" : scenario.label, "這次比較使用了當時記錄的資料；使用前請再看一次。", "已記錄，還未使用", "ns-card--insight");
    const body = element("div", "comparison-body");
    const evidence = scenario.evidence;
    if (evidence) {
      if (evidence.coverage === "complete_for_metric") {
        body.append(renderComparisonMetrics(evidence));
        const visualization = renderCashflowEvidence(evidence, { element, moneyFromCents });
        if (visualization) body.append(visualization);
      }
      else body.append(element("div", "ns-alert ns-alert--pending", "記錄時資料不足，所以沒有完整的數字比較。"));
      const list = document.createElement("ul");
      for (const change of scenario.changes ?? []) list.append(element("li", "", fieldLabel(change.fieldId) + "：" + moneyFromCents(change.amountCents) + " · " + (change.effectiveMonth ?? "開始月份未填")));
      body.append(element("h4", "", "改用這個安排後會有甚麼改變？"), list);
    }
    if (scenario.baseRevisionId !== getSnapshot()?.plan?.activeRevisionId) {
      body.append(element("div", "ns-alert ns-alert--error", "計劃資料已更新。請重新比較；新安排不會自動加入計劃。"));
      card.append(body);
      canvasContent.replaceChildren(card);
      return;
    }
    const reviewLabel = element("label", "ns-check adoption-review");
    const review = document.createElement("input");
    review.type = "checkbox";
    reviewLabel.append(review, document.createTextNode("我已看過以上改動，知道這個比較不會告訴我是否付得起。"));
    const adopt = element("button", "ns-button ns-button--primary", "改用新安排並記錄");
    adopt.type = "button";
    adopt.disabled = true;
    const adoptionIdempotencyKey = globalThis.crypto?.randomUUID?.() ?? ("adopt-" + Date.now());
    review.addEventListener("change", () => { adopt.disabled = !review.checked; });
    adopt.addEventListener("click", async () => {
      adopt.disabled = true;
      try {
        const result = await api("/api/scenarios/adopt", {
          scenarioId: scenario.scenarioId,
          confirmed: review.checked,
          idempotencyKey: adoptionIdempotencyKey
        });
        const snapshot = await refreshSnapshot();
        showToast("新安排已記錄為第 " + result.revisionNumber + " 次更新。");
        renderSavedState(snapshot);
      } catch (error) {
        showToast(error.message, true);
        adopt.disabled = !review.checked;
      }
    });
    body.append(reviewLabel, adopt);
    card.append(body);
    canvasContent.replaceChildren(card);
  }

  async function exportBackup() {
    try {
      const planId = getSnapshot()?.plan?.planId;
      const headers = { "X-Northstar-Session": document.querySelector('meta[name="ns-token"]').content };
      if (planId) headers["X-Northstar-Plan"] = planId;
      const response = await fetch("/api/backup", { headers });
      if (!response.ok) throw new Error("未能下載備份。");
      const blob = await response.blob();
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.download = "northstar-v4-backup.json";
      link.click();
      URL.revokeObjectURL(url);
      restoreStatus.textContent = "備份已下載。備份不包括對話；對話仍記錄在這部電腦。";
    } catch (error) {
      restoreStatus.textContent = error.message;
      showToast(error.message, true);
    }
  }

  function renderRestorePreview(preview, filename) {
    const card = createCard(element, "還原前先查看", "檔案：" + filename + " · 確認前不會更改目前資料。", "等你確認", "ns-card--receipt");
    const body = element("div", "operation-body");
    body.append(element("p", "", "目前資料是第 " + String(preview.currentRevisionNumber) + " 次記錄；備份資料是第 " + String(preview.incomingRevisionNumber) + " 次記錄。"));
    body.append(element("p", "", "備份有 " + preview.factCount + " 項計劃資料、" + preview.receiptCount + " 份更新記錄、" + preview.scenarioCount + " 個比較安排和 " + preview.actualObservationCount + " 筆現金餘額記錄。"));
    body.append(element("div", "ns-alert ns-alert--info", "檔案和記錄已檢查。備份不包括對話。還原後，計劃資料會換成備份內容；原有對話會保留。"));
    const reviewLabel = element("label", "ns-check restore-review");
    const review = document.createElement("input");
    review.type = "checkbox";
    reviewLabel.append(review, document.createTextNode("我已查看備份內容，並確認要用它還原計劃資料。"));
    const actions = element("div", "operation-actions");
    const confirm = element("button", "ns-button ns-button--primary", "確認還原資料");
    confirm.type = "button";
    confirm.disabled = true;
    review.addEventListener("change", () => { confirm.disabled = !review.checked; });
    confirm.addEventListener("click", async () => {
      confirm.disabled = true;
      try {
        await api("/api/backup/confirm", {
          candidateId: preview.candidateId,
          confirmationToken: preview.confirmationToken,
          confirmed: review.checked
        });
        clearSessionView();
        const snapshot = await refreshSnapshot();
        importInput.value = "";
        restoreStatus.textContent = "計劃資料已按你選擇的備份還原。";
        showToast("計劃資料已還原。");
        renderSavedState(snapshot);
      } catch (error) {
        restoreStatus.textContent = error.message;
        showToast(error.message, true);
        confirm.disabled = !review.checked;
      }
    });
    actions.append(confirm);
    body.append(reviewLabel, actions);
    card.append(body);
    canvasContent.replaceChildren(card);
    canvasContent.focus?.();
  }

  async function importBackup(file) {
    if (!file) return;
    if (file.size > 3_500_000) {
      restoreStatus.textContent = "備份檔案太大，無法預覽。";
      return;
    }
    try {
      const backup = JSON.parse(await file.text());
      const preview = await api("/api/backup/preview", { backup });
      restoreStatus.textContent = "已檢查備份檔案，請先查看還原內容。";
      renderRestorePreview(preview, file.name);
    } catch (error) {
      restoreStatus.textContent = error.message;
      showToast(error.message, true);
    }
  }

  exportButton.addEventListener("click", exportBackup);
  importInput.addEventListener("change", () => importBackup(importInput.files?.[0]));

  return { renderHistory, renderScopeCard, openBudgetEditor, renderScenarioForm, openActualForm, renderActualCandidate, openMonthlyCashflowForm };
}
