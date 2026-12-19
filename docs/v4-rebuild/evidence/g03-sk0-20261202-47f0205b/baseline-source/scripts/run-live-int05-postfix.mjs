import process from "node:process";

if (!process.argv.includes("--authorized-live-model")) {
  throw new Error("Pass --authorized-live-model only after approving live ChatGPT usage for synthetic cases.");
}

const baseUrl = process.env.NORTHSTAR_BASE_URL ?? "http://northstar-v4.localhost:1377";
const startRun = Number(process.argv.find((arg) => arg.startsWith("--start-run="))?.split("=")[1] ?? 59);
const count = Number(process.argv.find((arg) => arg.startsWith("--count="))?.split("=")[1] ?? 4);
if (!Number.isInteger(startRun) || startRun < 1 || !Number.isInteger(count) || count < 1 || count > 10) {
  throw new Error("Use positive --start-run and --count between 1 and 10.");
}

const prompt = "本人每月收入 HKD 48,000，太太每月收入 HKD 32,000；家庭手頭現金 HKD 1,200,000。本人每月個人開支預算 8,000、太太每月個人開支預算 7,500、家用每月預算 9,000、BB 日常每月預算 4,500、工人姐姐人工每月預算 5,000、租樓每月預算 18,000；這六項每月預算全部均為 HKD。另每年預留 72,000 作家庭旅遊。";
const expectedFactValues = new Map([
  ["as_is_monthly_income_self", { value: "48000", currency: "HKD", cadence: "monthly" }],
  ["as_is_monthly_income_partner", { value: "32000", currency: "HKD", cadence: "monthly" }],
  ["as_is_cash_on_hand", { value: "1200000", currency: "HKD", cadence: null }],
  ["as_is_annual_travel_budget", { value: "72000", currency: null, cadence: "yearly" }]
]);
const expectedBudgetAmounts = new Set(["800000", "750000", "900000", "450000", "500000", "1800000"]);

async function request(path, { method = "GET", body, planId, conversationId } = {}) {
  const headers = { Origin: baseUrl };
  if (sessionToken) headers["X-Northstar-Session"] = sessionToken;
  if (planId) headers["X-Northstar-Plan"] = planId;
  if (conversationId) headers["X-Northstar-Conversation"] = conversationId;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(new URL(path, baseUrl), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(240_000)
  });
  const text = await response.text();
  let value;
  try { value = text ? JSON.parse(text) : null; }
  catch { value = text; }
  if (!response.ok) throw new Error(`${method} ${path} returned ${response.status}: ${typeof value === "string" ? value : JSON.stringify(value)}`);
  return value;
}

let sessionToken = "";
const pageResponse = await fetch(new URL("/", baseUrl), { signal: AbortSignal.timeout(15_000) });
if (!pageResponse.ok) throw new Error(`North Star root returned ${pageResponse.status}.`);
const page = await pageResponse.text();
sessionToken = page.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1] ?? "";
if (!sessionToken) throw new Error("North Star session token was not present in the local page.");
const health = await request("/api/health");
if (health.status !== "ok" || health.providerMode !== "chatgpt-plan" || !health.modelConnected || !health.consentGranted) {
  throw new Error("Live ChatGPT plan route is not ready; no test prompt was sent.");
}

const outcomes = [];
for (let index = 0; index < count; index += 1) {
  const runNumber = startRun + index;
  const active = await request("/api/runs/active");
  if (active.run) throw new Error(`Run ${runNumber} stopped before sending: ${active.run.runId} is still active.`);

  const planResponse = await request("/api/plans", {
    method: "POST",
    body: { displayName: `INT05 Post-fix Run${runNumber}` }
  });
  const planId = planResponse.plan?.planId;
  if (!planId) throw new Error("Plan creation returned no planId.");
  await request(`/api/plans/${planId}/activate`, { method: "POST", body: {} });

  const conversationResponse = await request("/api/conversations", {
    method: "POST",
    body: { title: `INT05 Run${runNumber} live replay` },
    planId
  });
  const conversationId = conversationResponse.conversationId;
  if (!conversationId) throw new Error("Conversation creation returned no conversationId.");

  const turn = await request("/api/conversation/start", {
    method: "POST",
    body: { userText: prompt },
    planId,
    conversationId
  });
  const started = await request("/api/runs", {
    method: "POST",
    body: {
      action: "intent",
      text: prompt,
      conversationTurnId: turn.turnId,
      workflowStage: "current_state"
    },
    planId,
    conversationId
  });

  const eventsResponse = await fetch(new URL(`/api/runs/${started.runId}/events`, baseUrl), {
    headers: { Origin: baseUrl, "X-Northstar-Session": sessionToken, "Last-Event-Id": "0" },
    signal: AbortSignal.timeout(240_000)
  });
  const eventText = await eventsResponse.text();
  if (!eventsResponse.ok) throw new Error(`Run ${runNumber} event stream returned ${eventsResponse.status}: ${eventText}`);
  let terminal = null;
  for (const frame of eventText.split(/\r?\n\r?\n/u)) {
    const event = frame.match(/^event: ([^\r\n]+)/mu)?.[1];
    const data = frame.match(/^data: (.+)$/mu)?.[1];
    if (data && ["result", "error", "cancelled"].includes(event)) terminal = { type: event, data: JSON.parse(data) };
  }
  if (!terminal) throw new Error(`Run ${runNumber} ended without a terminal event.`);

  const factsResponse = await request("/api/financial-facts", { planId, conversationId });
  const overview = await request("/api/cashflow/overview", { planId, conversationId });
  const facts = factsResponse.facts ?? [];
  const factChecks = [...expectedFactValues.entries()].map(([fieldId, expected]) => {
    const fact = facts.find((item) => item.fieldId === fieldId);
    return {
      fieldId,
      pass: Boolean(fact && fact.value === expected.value && fact.currency === expected.currency && fact.cadence === expected.cadence)
    };
  });
  const budgetRows = (overview.rows ?? []).filter((row) => row.flowType === "expense" && row.budgetStatus === "provided");
  const budgetAmounts = budgetRows.map((row) => row.budget?.amountMinor).sort();
  const budgetPass = budgetRows.length === 6 && budgetRows.every((row) => row.budget?.currency === "HKD") &&
    budgetAmounts.length === expectedBudgetAmounts.size && budgetAmounts.every((amount) => expectedBudgetAmounts.has(amount));
  const assistantText = terminal.data?.result?.final?.text ?? "";
  const toolResults = terminal.data?.result?.toolResults ?? [];
  const hasCapabilityError = toolResults.some((item) => item.result?.type === "capability-error" || ["invalid", "error"].includes(item.result?.status));
  const clarificationPass = /旅遊.{0,20}港幣嗎|港幣嗎.{0,20}旅遊/u.test(assistantText);
  const checks = {
    terminalResult: terminal.type === "result",
    fourFacts: factChecks.every((item) => item.pass),
    sixSeparateMonthlyBudgets: budgetPass && overview.budgetCategoryCount === 6,
    asksAnnualTravelCurrency: clarificationPass,
    noCapabilityErrors: !hasCapabilityError
  };
  const outcome = {
    runNumber,
    planId,
    conversationId,
    runId: started.runId,
    passed: Object.values(checks).every(Boolean),
    checks,
    factChecks,
    budgetCategoryCount: overview.budgetCategoryCount,
    budgetRows: budgetRows.map((row) => ({ categoryId: row.categoryId, label: row.label, amountMinor: row.budget?.amountMinor, currency: row.budget?.currency })),
    annualTravelCurrency: facts.find((item) => item.fieldId === "as_is_annual_travel_budget")?.currency ?? null,
    assistantText,
    toolResults: toolResults.map((item) => ({ capabilityId: item.capabilityId, type: item.result?.type, status: item.result?.status }))
  };
  outcomes.push(outcome);
  console.log(JSON.stringify(outcome));
}

const summary = { passed: outcomes.length === count && outcomes.every((item) => item.passed), count, outcomes };
console.log(JSON.stringify(summary));
if (!summary.passed) process.exitCode = 1;
