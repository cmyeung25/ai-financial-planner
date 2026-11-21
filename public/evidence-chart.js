const FIELD_LABELS = Object.freeze({
  monthly_income: "家庭每月收入（扣稅後）",
  current_rent: "目前租金（每月）",
  target_rent: "搬屋後租金（每月）",
  monthly_commitments: "其他主要開支（每月）",
  care_education: "孩子照顧和教育費（每月）"
});

function collapsibleEvidenceTable(element, tableWrap, summary = "查看數字表格") {
  const details = document.createElement("details");
  details.className = "ns-evidence-table-details";
  details.append(element("summary", "", summary), tableWrap);
  return details;
}

function isCents(value) {
  return typeof value === "string" && /^-?\d+$/u.test(value);
}

export function cashflowChartSeries(evidence) {
  if (!evidence || evidence.metricId !== "monthly_residual_cashflow" || evidence.coverage !== "complete_for_metric" ||
      evidence.currency !== "HKD" || evidence.unit !== "per-month" || evidence.calcPolicyId !== "hk-monthly-cashflow-demo-0.1.0") return null;
  if (evidence.baseline && evidence.proposed) {
    const baseline = evidence.baseline.proposed?.valueCents;
    const proposed = evidence.proposed.proposed?.valueCents;
    if (!isCents(baseline) || !isCents(proposed)) return null;
    return [
      { key: "A", label: "目前安排", valueCents: baseline },
      { key: "B", label: "新安排", valueCents: proposed }
    ];
  }
  const current = evidence.current?.valueCents;
  const proposed = evidence.proposed?.valueCents;
  if (!isCents(current) || !isCents(proposed)) return null;
  return [
    { key: "A", label: "維持目前租金", valueCents: current },
    { key: "B", label: "搬屋後", valueCents: proposed }
  ];
}

export function cashflowChartGeometry(series) {
  if (!Array.isArray(series) || series.length !== 2 || !series.every((item) => isCents(item.valueCents))) return null;
  const values = series.map((item) => BigInt(item.valueCents));
  const minimum = values.reduce((result, value) => value < result ? value : result, 0n);
  const maximum = values.reduce((result, value) => value > result ? value : result, 0n);
  const span = maximum - minimum || 1n;
  const percent = (numerator) => Number((numerator * 10_000n) / span) / 100;
  const zeroPercent = percent(-minimum);
  const bars = values.map((value) => {
    const left = value < 0n ? percent(value - minimum) : zeroPercent;
    const width = percent(value < 0n ? -value : value);
    return { left, width };
  });
  return { zeroPercent, bars };
}

export function cashflowBreakdownSeries(evidence) {
  if (!evidence || evidence.metricId !== "monthly_residual_cashflow" || evidence.coverage !== "complete_for_metric" ||
      evidence.currency !== "HKD" || evidence.unit !== "per-month" || evidence.calcPolicyId !== "hk-monthly-cashflow-demo-0.1.0" ||
      !Array.isArray(evidence.flowEvents)) return null;
  const events = evidence.flowEvents.filter((item) => item.series === "proposed");
  if (events.length === 0 || events.some((item) => !isCents(item.amountCents) || item.currency !== "HKD" || item.unit !== "monthly" ||
      typeof item.label !== "string" || typeof item.flowType !== "string" || !item.sourceFactId)) return null;
  return events.map((item) => ({
    key: item.eventId,
    label: item.label,
    valueCents: item.amountCents,
    flowType: item.flowType,
    sourceFactId: item.sourceFactId
  }));
}

export function cashflowExpenseBreakdownSeries(evidence) {
  const series = cashflowBreakdownSeries(evidence);
  return series?.filter((item) => item.flowType !== "income") ?? null;
}

export function cashflowBreakdownGeometry(series) {
  if (!Array.isArray(series) || series.length === 0 || !series.every((item) => isCents(item.valueCents))) return null;
  const values = series.map((item) => BigInt(item.valueCents));
  const minimum = values.reduce((result, value) => value < result ? value : result, 0n);
  const maximum = values.reduce((result, value) => value > result ? value : result, 0n);
  const span = maximum - minimum || 1n;
  const percent = (numerator) => Number((numerator * 10_000n) / span) / 100;
  const zeroPercent = percent(-minimum);
  const bars = values.map((value) => ({
    left: value < 0n ? percent(value - minimum) : zeroPercent,
    width: percent(value < 0n ? -value : value)
  }));
  return { zeroPercent, bars };
}

export function cashflowWaterfallSteps(evidence) {
  if (!evidence || evidence.metricId !== "monthly_residual_cashflow" || evidence.coverage !== "complete_for_metric" ||
      evidence.currency !== "HKD" || evidence.unit !== "per-month" || evidence.calcPolicyId !== "hk-monthly-cashflow-demo-0.1.0" ||
      !Array.isArray(evidence.flowEvents) || !isCents(evidence.proposed?.valueCents)) return null;
  const events = evidence.flowEvents.filter((item) => item.series === "proposed");
  if (events.length === 0 || events.some((item) => !isCents(item.amountCents) || item.currency !== "HKD" || item.unit !== "monthly" ||
      typeof item.label !== "string" || !item.sourceFactId)) return null;
  let running = 0n;
  const steps = events.map((item) => {
    const startCents = running;
    running += BigInt(item.amountCents);
    return { ...item, startCents: startCents.toString(), endCents: running.toString(), kind: "flow" };
  });
  if (running.toString() !== evidence.proposed.valueCents) return null;
  steps.push({
    eventId: "proposed:monthly_residual_cashflow",
    label: "收入減去開支後的每月餘額",
    amountCents: evidence.proposed.valueCents,
    startCents: "0",
    endCents: evidence.proposed.valueCents,
    kind: "total",
    sourceLabel: "平台按上列項目計算",
    certainty: evidence.containsEstimates ? "estimate" : "confirmed"
  });
  return steps;
}

export function cashflowWaterfallGeometry(steps) {
  if (!Array.isArray(steps) || steps.length < 2 || !steps.every((step) => isCents(step.startCents) && isCents(step.endCents))) return null;
  const values = [0n, ...steps.flatMap((step) => [BigInt(step.startCents), BigInt(step.endCents)])];
  const minimum = values.reduce((result, value) => value < result ? value : result, 0n);
  const maximum = values.reduce((result, value) => value > result ? value : result, 0n);
  const span = maximum - minimum || 1n;
  const percent = (value) => Number(((value - minimum) * 10_000n) / span) / 100;
  return {
    zeroPercent: percent(0n),
    bars: steps.map((step) => {
      const start = BigInt(step.startCents);
      const end = BigInt(step.endCents);
      return { left: Math.min(percent(start), percent(end)), width: Math.abs(percent(end) - percent(start)) };
    })
  };
}

export function cashflowSourceGroups(evidence) {
  if (evidence.baseline && evidence.proposed) {
    return [
      { key: "A", label: "目前安排", evidence: evidence.baseline },
      { key: "B", label: "新安排", evidence: evidence.proposed }
    ];
  }
  return [{ key: "current", label: evidence.revisionId ? "目前計劃" : "本次分析", evidence }];
}

function sourceId(groupKey, fieldId, anchorPrefix = "") {
  return "evidence-source-" + (anchorPrefix ? anchorPrefix + "-" : "") + groupKey + "-" + fieldId;
}

export function renderCashflowEvidence(evidence, { element, moneyFromCents, chartId = "cashflow_balance_comparison", anchorPrefix = "" }) {
  const isBreakdown = chartId === "monthly_income_expense_breakdown" || chartId === "monthly_expense_breakdown";
  const isExpenseOnly = chartId === "monthly_expense_breakdown";
  const series = isExpenseOnly ? cashflowExpenseBreakdownSeries(evidence)
    : isBreakdown ? cashflowBreakdownSeries(evidence) : cashflowChartSeries(evidence);
  const geometry = isBreakdown ? cashflowBreakdownGeometry(series) : cashflowChartGeometry(series);
  if (!series || !geometry) return null;

  const isComparison = Boolean(evidence.baseline && evidence.proposed);
  const anchorEvidence = isComparison ? evidence.baseline : evidence;
  const period = anchorEvidence.period?.label ?? "開始月份未填";
  const generatedAt = evidence.generatedAt ? new Intl.DateTimeFormat("zh-HK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Hong_Kong"
  }).format(new Date(evidence.generatedAt)) : "生成時間未記錄";
  const signedMoney = (valueCents) => {
    const value = BigInt(valueCents);
    const magnitude = value < 0n ? (-value).toString() : value.toString();
    return (value < 0n ? "−" : "+") + moneyFromCents(magnitude);
  };
  const summary = isBreakdown
    ? series.map((item) => item.label + " " + signedMoney(item.valueCents)).join("；")
    : series.map((item) => item.label + "每月餘額 " + moneyFromCents(item.valueCents)).join("；");
  const chartTitle = isExpenseOnly ? "每月已記錄支出項目"
    : isBreakdown ? "每月收入和開支明細" : "每月餘額比較";

  const wrapper = element("section", "ns-evidence-visualization");
  const figure = document.createElement("figure");
  figure.className = "ns-evidence-figure";
  const caption = document.createElement("figcaption");
  caption.append(
    element("strong", "ns-evidence-figure__title", chartTitle),
    element("span", "ns-evidence-figure__meta", "港元 · 每月 · " + period)
  );
  const chart = element("div", "ns-bar-chart ns-bar-chart--evidence");
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", summary + "。結果只計算已列出的資料。" );
  for (let index = 0; index < series.length; index += 1) {
    const item = series[index];
    const row = element("div", "ns-bar-chart__row");
    row.append(element("span", "ns-bar-chart__label", item.label));
    const track = element("span", "ns-bar-chart__track");
    track.setAttribute("aria-hidden", "true");
    const axis = element("span", "ns-bar-chart__axis");
    axis.style.setProperty("--ns-zero-position", geometry.zeroPercent + "%");
    const fill = element("span", "ns-bar-chart__fill" + (!isBreakdown && index === 1 ? " ns-bar-chart__fill--compare" : ""));
    fill.style.setProperty("--ns-bar-left", geometry.bars[index].left + "%");
    fill.style.setProperty("--ns-bar-width", geometry.bars[index].width + "%");
    if (BigInt(item.valueCents) < 0n) fill.classList.add("ns-bar-chart__fill--negative");
    track.append(axis, fill);
    row.append(track, element("strong", "ns-bar-chart__amount", isBreakdown ? signedMoney(item.valueCents) : moneyFromCents(item.valueCents)));
    chart.append(row);
  }
  figure.append(caption, chart);
  wrapper.append(figure);

  const tableWrap = element("div", "ns-table-wrap ns-evidence-table-wrap");
  const table = element("table", "ns-data-table ns-evidence-table");
  table.setAttribute("aria-label", isExpenseOnly ? "每月已記錄的開支" : isBreakdown ? "每月收入和開支明細" : "每月餘額比較數據");
  const head = document.createElement("thead");
  const heading = document.createElement("tr");
  for (const label of isBreakdown ? ["項目", "每月金額 · 港元"] : ["安排", "每月剩餘 · 港元"]) {
    const cell = element("th", "", label);
    cell.scope = "col";
    heading.append(cell);
  }
  head.append(heading);
  const body = document.createElement("tbody");
  for (const item of series) {
    const row = document.createElement("tr");
    const label = element("th", "", item.label);
    label.scope = "row";
    row.append(label, element("td", "", isBreakdown ? signedMoney(item.valueCents) : moneyFromCents(item.valueCents)));
    body.append(row);
  }
  table.append(head, body);
  tableWrap.append(table);
  wrapper.append(collapsibleEvidenceTable(element, tableWrap));

  const groups = cashflowSourceGroups(evidence);
  const links = element("nav", "ns-evidence-source-links");
  links.setAttribute("aria-label", "查看計算用了哪些資料");
  const sourceDetails = document.createElement("details");
  sourceDetails.className = "ns-evidence-sources";
  const sourceSummary = document.createElement("summary");
  const sourceCount = groups.reduce((count, group) => count + (group.evidence.components?.length ?? 0), 0);
  sourceSummary.textContent = "計算用了哪些資料（" + sourceCount + " 項）";
  sourceDetails.append(sourceSummary);
  const sourceList = document.createElement("ul");
  for (const group of groups) {
    for (const component of group.evidence.components ?? []) {
      const anchor = sourceId(group.key, component.fieldId, anchorPrefix);
      const link = element("a", "ns-button ns-button--quiet ns-evidence-source-link", group.label + " · " + (FIELD_LABELS[component.fieldId] ?? component.label));
      link.href = "#" + anchor;
      links.append(link);

      const row = element("li", "ns-evidence-source");
      row.id = anchor;
      row.append(element("strong", "", (FIELD_LABELS[component.fieldId] ?? component.label) + " · " + group.label));
      row.append(element("span", "", moneyFromCents(component.amountCents) + " · " + (component.certainty === "estimate" ? "估算" : "已確認")));
      row.append(element("span", "", (component.sourceLabel || "沒有記錄來源") + " · " + (component.effectiveMonth || "開始月份未填")));
      sourceList.append(row);
    }
  }
  sourceDetails.append(sourceList);
  wrapper.append(links, sourceDetails);

  const policyReview = evidence.calcPolicyReviewStatus === "pending-finance-review" ? "這種計算方法還未經專業人士檢查" : "這種計算方法已記錄在平台";
  const policyVersion = String(evidence.calcPolicyId ?? "").match(/\d+\.\d+\.\d+/u)?.[0] ?? "示範版";
  const provenance = element("p", "ns-evidence-provenance", "只計算已列出的項目 · 示範計算方法 " + policyVersion + " · " + policyReview + " · 計算時間：" + generatedAt);
  wrapper.append(provenance);
  return wrapper;
}

export function renderCashflowWaterfall(evidence, { element, moneyFromCents }) {
  const steps = cashflowWaterfallSteps(evidence);
  const geometry = cashflowWaterfallGeometry(steps);
  if (!steps || !geometry) return null;
  const signedMoney = (valueCents) => {
    const value = BigInt(valueCents);
    const magnitude = value < 0n ? (-value).toString() : value.toString();
    return (value < 0n ? "−" : "+") + moneyFromCents(magnitude);
  };
  const wrapper = element("section", "ns-evidence-visualization");
  const figure = document.createElement("figure");
  figure.className = "ns-evidence-figure";
  const caption = document.createElement("figcaption");
  caption.append(
    element("strong", "ns-evidence-figure__title", "收入減去開支後的每月餘額"),
    element("span", "ns-evidence-figure__meta", "港元 · 每月 · " + (evidence.period?.label ?? "開始月份未填"))
  );
  const chart = element("div", "ns-waterfall-chart");
  const summary = steps.map((step) => step.label + " " + signedMoney(step.amountCents)).join("；");
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", summary + "。只計已列項目，空白不當作零。");
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index];
    const amount = BigInt(step.amountCents);
    const row = element("div", "ns-waterfall-chart__row");
    row.append(element("span", "ns-waterfall-chart__label", step.label));
    const track = element("span", "ns-waterfall-chart__track");
    const axis = element("span", "ns-bar-chart__axis");
    axis.style.setProperty("--ns-zero-position", geometry.zeroPercent + "%");
    const fill = element("span", "ns-waterfall-chart__fill");
    fill.classList.add(step.kind === "total" ? "ns-waterfall-chart__fill--total" : amount < 0n ? "ns-waterfall-chart__fill--negative" : "ns-waterfall-chart__fill--positive");
    if (amount < 0n) fill.classList.add("ns-waterfall-chart__fill--negative");
    fill.style.setProperty("--ns-bar-left", geometry.bars[index].left + "%");
    fill.style.setProperty("--ns-bar-width", geometry.bars[index].width + "%");
    track.append(axis, fill);
    row.append(track, element("strong", "ns-waterfall-chart__amount", signedMoney(step.amountCents)));
    chart.append(row);
  }
  figure.append(caption, chart);
  wrapper.append(figure);

  const tableWrap = element("div", "ns-table-wrap ns-evidence-table-wrap");
  const table = element("table", "ns-data-table ns-evidence-table");
  table.setAttribute("aria-label", "每月收入、開支和餘額明細");
  const head = document.createElement("thead");
  const heading = document.createElement("tr");
  for (const label of ["項目", "每月金額 · 港元", "資料來源和情況"]) {
    const cell = element("th", "", label);
    cell.scope = "col";
    heading.append(cell);
  }
  head.append(heading);
  const body = document.createElement("tbody");
  for (const step of steps) {
    const row = document.createElement("tr");
    const label = element("th", "", step.label);
    label.scope = "row";
    const source = step.kind === "total" ? step.sourceLabel : [step.sourceLabel || "來源未記錄", step.effectiveMonth || "開始月份未填", step.certainty === "estimate" ? "估算" : "已確認"].join(" · ");
    row.append(label, element("td", "", signedMoney(step.amountCents)), element("td", "", source));
    body.append(row);
  }
  table.append(head, body);
  tableWrap.append(table);
  wrapper.append(collapsibleEvidenceTable(element, tableWrap));
  wrapper.append(element("p", "ns-evidence-provenance", "只計算已記錄的每月項目，未包括所有家庭收入和開支；計算方法還未經專業人士檢查。"));
  return wrapper;
}

export function renderCashBalanceHistory(presentation, { element, moneyFromCents }) {
  const points = presentation?.points;
  if (!presentation?.account || typeof presentation.account.label !== "string" || !Array.isArray(points) || points.length < 2 || points.some((point) => !isCents(point.amountCents) ||
      typeof point.asOfDate !== "string" || Number.isNaN(Date.parse(point.asOfDate + "T00:00:00Z")))) return null;
  const values = points.map((point) => BigInt(point.amountCents));
  const minimum = values.reduce((result, value) => value < result ? value : result, values[0]);
  const maximum = values.reduce((result, value) => value > result ? value : result, values[0]);
  const span = maximum - minimum || 1n;
  const left = 120, right = 690, top = 30, bottom = 210;
  const coords = points.map((point, index) => {
    const x = left + (right - left) * index / Math.max(1, points.length - 1);
    const ratio = Number(((maximum - BigInt(point.amountCents)) * 10_000n) / span) / 10_000;
    return { x, y: top + (bottom - top) * ratio };
  });
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 720 270");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", presentation.account.label + "的現金餘額變化；只顯示已記錄的金額，不代表投資回報或全部財物。");
  svg.classList.add("ns-cash-history-chart");
  for (let index = 0; index <= 3; index += 1) {
    const y = top + (bottom - top) * index / 3;
    const line = document.createElementNS(ns, "line");
    line.setAttribute("x1", String(left));
    line.setAttribute("x2", String(right));
    line.setAttribute("y1", String(y));
    line.setAttribute("y2", String(y));
    line.classList.add("ns-cash-history-chart__grid");
    svg.append(line);
  }
  for (const [value, y, label] of [[maximum, top + 4, "最高"], [minimum, bottom, "最低"]]) {
    const text = document.createElementNS(ns, "text");
    text.setAttribute("x", "110");
    text.setAttribute("y", String(y));
    text.setAttribute("text-anchor", "end");
    text.classList.add("ns-cash-history-chart__axis-label");
    text.textContent = label + " " + moneyFromCents(value.toString());
    svg.append(text);
  }
  const line = document.createElementNS(ns, "polyline");
  line.setAttribute("points", coords.map(({ x, y }) => x.toFixed(1) + "," + y.toFixed(1)).join(" "));
  line.classList.add("ns-cash-history-chart__line");
  svg.append(line);
  const labelStride = Math.max(1, Math.ceil((points.length - 1) / 6));
  for (let index = 0; index < points.length; index += 1) {
    const point = points[index];
    const { x, y } = coords[index];
    const marker = document.createElementNS(ns, "circle");
    marker.setAttribute("cx", x.toFixed(1));
    marker.setAttribute("cy", y.toFixed(1));
    marker.setAttribute("r", "4");
    marker.classList.add("ns-cash-history-chart__point");
    const title = document.createElementNS(ns, "title");
    title.textContent = point.asOfDate + " · " + moneyFromCents(point.amountCents) + " · " + (point.certainty === "estimate" ? "估算" : "已確認");
    marker.append(title);
    svg.append(marker);
    if (index % labelStride === 0 || index === points.length - 1) {
      const date = document.createElementNS(ns, "text");
      date.setAttribute("x", x.toFixed(1));
      date.setAttribute("y", "244");
      date.setAttribute("text-anchor", "middle");
      date.classList.add("ns-cash-history-chart__date");
      date.textContent = point.asOfDate.slice(5);
      svg.append(date);
    }
  }

  const wrapper = element("section", "ns-evidence-visualization");
  const figure = document.createElement("figure");
  figure.className = "ns-evidence-figure";
  const caption = document.createElement("figcaption");
  caption.append(
    element("strong", "ns-evidence-figure__title", presentation.account.label + "現金餘額走勢"),
    element("span", "ns-evidence-figure__meta", "港元 · 有日期的記錄")
  );
  figure.append(caption, svg);
  wrapper.append(figure);

  const tableWrap = element("div", "ns-table-wrap ns-evidence-table-wrap");
  const table = element("table", "ns-data-table ns-evidence-table");
  table.setAttribute("aria-label", presentation.account.label + "現金餘額記錄");
  const head = document.createElement("thead");
  const heading = document.createElement("tr");
  for (const label of ["日期", "餘額 · 港元", "估算或已確認", "記錄方式", "資料從哪裏來"]) {
    const cell = element("th", "", label);
    cell.scope = "col";
    heading.append(cell);
  }
  head.append(heading);
  const body = document.createElement("tbody");
  const kinds = { reported: "新記錄", unchanged: "和上次相同", correction: "更正記錄" };
  for (const point of points) {
    const row = document.createElement("tr");
    const date = element("th", "", point.asOfDate);
    date.scope = "row";
    row.append(date, element("td", "", moneyFromCents(point.amountCents)), element("td", "", point.certainty === "estimate" ? "估算" : "已確認"), element("td", "", kinds[point.observationKind] || "已記錄"), element("td", "", point.sourceLabel || "沒有記錄來源"));
    body.append(row);
  }
  table.append(head, body);
  tableWrap.append(table);
  wrapper.append(collapsibleEvidenceTable(element, tableWrap, "查看日期記錄"));
  wrapper.append(element("p", "ns-evidence-provenance", "只顯示同一戶口已記錄的餘額；不計算利息、投資回報或全部財物。"));
  return wrapper;
}
