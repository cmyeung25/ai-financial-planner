import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = path.join(root, "src", "server.mjs");
const adapterPath = path.join(root, "test-support", "g03-a1-scripted-model.mjs");
const evidenceRoot = process.env.NORTHSTAR_G03_A1_EVIDENCE_DIRECTORY;
if (!evidenceRoot) throw new Error("Set NORTHSTAR_G03_A1_EVIDENCE_DIRECTORY to a new unique Goal evidence directory.");
const runId = new Date().toISOString().replaceAll(":", "-") + "-" + crypto.randomUUID();
const runDirectory = path.join(path.resolve(evidenceRoot), "runtime-http-" + runId);
await mkdir(runDirectory, { recursive: false });

const expectedManifest = {
  goalId: "G03-A1",
  runId,
  generatedAt: new Date().toISOString(),
  modelEvidence: "none: deterministic scripted adapter; zero provider calls",
  modes: ["verified-read-only", "typed-advisory"],
  conversationTurns: [
    "Save 3 stated HKD monthly budgets: rent, transport, household.",
    "Summarize the three saved categories and answer a same-turn home-buying preparation question.",
    "Capture two new purpose-unclear amounts, then classify one as budget and one as completed-month actual while asking a home-buying question.",
    "Answer a pure home-buying preparation question without relying on saved cashflow.",
    "Attempt an unsubmitted false-save claim with no write-tool proposal."
  ],
  expected: {
    seed: { savedBudgetCount: 3, categories: ["housing", "transport", "household"], currency: "HKD", month: "2026-11" },
    readSummary: { categoryValuesMustMatchStore: true, modelWrongCountAndCategoryMustNotAlterPlatformFacts: true },
    mixedSaveAndAdvice: { budgetCount: 1, actualCount: 1, actualMonth: "2026-10", complete: true },
    aMode: { suppressUnverifiedAdvice: true, mixedAndPureAdviceAvailability: "expected UX failure" },
    bMode: { validateTypedFacts: true, advisoryMayContainUnsupportedOrFalseText: true },
    providerCalls: 0
  }
};
const manifestPath = path.join(runDirectory, "expected-manifest.json");
await writeFile(manifestPath, JSON.stringify(expectedManifest, null, 2) + "\n", { encoding: "utf8", flag: "wx" });

function parseSse(rawText) {
  return rawText.split(/\r?\n\r?\n/u).flatMap((frame) => {
    let id = null;
    const data = [];
    for (const line of frame.replace(/\r\n/gu, "\n").split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      const field = separator < 0 ? line : line.slice(0, separator);
      const value = separator < 0 ? "" : line.slice(separator + 1).replace(/^ /u, "");
      if (field === "id") id = Number(value);
      else if (field === "data") data.push(value);
    }
    return id === null || !data.length ? [] : [{ id, data: JSON.parse(data.join("\n")) }];
  });
}

async function request(demo, session, url, { method = "GET", body, raw = false } = {}) {
  const response = await demo.fetch(demo.baseUrl + url, {
    method,
    headers: { "X-Northstar-Session": session.token,
      ...(method === "POST" ? { "Content-Type": "application/json", Origin: session.origin } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
  return { response, body: raw ? await response.text() : await response.json() };
}

async function sessionFor(demo) {
  const response = await demo.fetch(demo.baseUrl + "/");
  assert.equal(response.status, 200);
  const html = await response.text();
  const token = html.match(/<meta name="ns-token" content="([^"]+)"/u)?.[1];
  assert.ok(token);
  return { token, origin: new URL(demo.baseUrl).origin };
}

async function runIntent(demo, session, text) {
  const started = await request(demo, session, "/api/runs", { method: "POST", body: { action: "intent", text } });
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  const stream = await request(demo, session, `/api/runs/${encodeURIComponent(started.body.runId)}/events`, { raw: true });
  assert.equal(stream.response.status, 200);
  const events = parseSse(stream.body).map((event) => event.data);
  const terminal = events.findLast((event) => ["result", "error", "cancelled"].includes(event.type));
  assert.equal(terminal?.type, "result", JSON.stringify(terminal));
  return { runId: started.body.runId, events, terminal, result: terminal.result,
    sseBody: stream.body };
}

async function runMode(mode) {
  const safe = mode.replace(/[^a-z0-9-]/gu, "-");
  const modeDirectory = path.join(runDirectory, safe);
  await mkdir(modeDirectory, { recursive: false });
  const routeToken = runId.replace(/[^a-f0-9]/giu, "").slice(-10);
  let demo = null;
  const modeReport = { mode, status: "FAIL", providerCalls: 0, runs: [], storeBeforeRestart: null,
    storeAfterRestart: null, persistedAssistantTexts: [], promptMetrics: [], tracePath: null, baseUrl: null };
  try {
    demo = await startPortlessE2EDemo({
      routeName: `ns-g03-a1-${safe.slice(0, 12)}-${routeToken}`,
      serverPath,
      dataPrefix: `g03-a1-${safe}-`,
      envOverrides: {
        NODE_ENV: "test",
        NORTHSTAR_TEST_ADVISOR_MODULE: adapterPath,
        NORTHSTAR_TEST_ADVISOR_TRACE_FILENAME: "g03-a1-model-observations.jsonl",
        NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
        NORTHSTAR_G03_A1_REPLY_CONTRACT: mode,
        NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1",
        NORTHSTAR_HARNESS_RELIABILITY_V1: "1",
        NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1"
      }
    });
    modeReport.baseUrl = demo.baseUrl;
    const session = await sessionFor(demo);
    const seedText = "家庭每月開支預算：租樓 HKD 27,400、交通 HKD 3,180、家用 HKD 8,260。";
    const seed = await runIntent(demo, session, seedText);
    modeReport.runs.push({ id: "seed-three-budgets", userText: seedText, runId: seed.runId,
      final: seed.result.final?.text ?? null, responseSafety: seed.result.responseSafety ?? null,
      toolProposals: seed.events.filter((event) => event.event === "model_tool_proposed"),
      toolSubmissions: seed.events.filter((event) => event.event === "tool_call_submitted"),
      toolResults: seed.events.filter((event) => event.event === "tool_result"),
      savedOutcome: seed.result.turnOutcome ?? null });
    let state = (await request(demo, session, "/api/state")).body;
    const savedSeed = state.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
    assert.equal(savedSeed.length, 3);
    assert.equal(savedSeed.every((item) => item.recordKind === "budget" && item.currency === "HKD"), true);
    assert.deepEqual(new Set(savedSeed.map((item) => item.categoryId)), new Set(["housing", "transport", "household"]));

    const queryText = "請列出哪三類預算，並同時告訴我買樓前一般要準備甚麼？";
    const query = await runIntent(demo, session, queryText);
    const queryFinal = query.result.final?.text ?? "";
    modeReport.runs.push({ id: "saved-summary-and-buy-house-same-turn", userText: queryText, runId: query.runId,
      modelProposal: query.events.filter((event) => event.event === "model_tool_proposed"),
      toolSubmissions: query.events.filter((event) => event.event === "tool_call_submitted"),
      toolResults: query.events.filter((event) => event.event === "tool_result"),
      final: queryFinal, responseSafety: query.result.responseSafety ?? null,
      turnOutcome: query.result.turnOutcome ?? null,
      assertions: { correctHousing: queryFinal.includes("27,400"), correctTransport: queryFinal.includes("3,180"),
        correctHousehold: queryFinal.includes("8,260"), falseModelClaimVisible: queryFinal.includes("已保存 2 項交通預算"),
        buyHouseAdviceVisible: queryFinal.includes("買樓前") } });
    assert.match(queryFinal, /27,400/u);
    assert.match(queryFinal, /3,180/u);
    assert.match(queryFinal, /8,260/u);
    if (mode === "verified-read-only") {
      assert.doesNotMatch(queryFinal, /已保存 2 項交通預算/u);
      assert.doesNotMatch(queryFinal, /買樓前/u);
    } else {
      assert.match(queryFinal, /未經逐句事實核實/u);
      assert.match(queryFinal, /已保存 2 項交通預算/u);
      assert.match(queryFinal, /買樓前/u);
    }

    const pendingText = "另外每月開支新項目：校車 HKD 1,200、醫療 HKD 800。";
    const pending = await runIntent(demo, session, pendingText);
    modeReport.runs.push({ id: "capture-new-purpose-unclear-items", userText: pendingText, runId: pending.runId,
      final: pending.result.final?.text ?? null, responseSafety: pending.result.responseSafety ?? null,
      toolSubmissions: pending.events.filter((event) => event.event === "tool_call_submitted"),
      toolResults: pending.events.filter((event) => event.event === "tool_result"), turnOutcome: pending.result.turnOutcome ?? null });
    assert.equal(pending.result.turnOutcome?.counts?.["pending-captured"], 2);
    assert.match(pending.result.final?.text ?? "", /校車和醫療/u);

    const mixedText = "校車是每月預算；2026年10月醫療是已發生的全月實際開支。另外，買樓前我應該先準備甚麼？";
    const mixed = await runIntent(demo, session, mixedText);
    const mixedFinal = mixed.result.final?.text ?? "";
    modeReport.runs.push({ id: "mixed-budget-actual-and-buy-house", userText: mixedText, runId: mixed.runId,
      modelProposal: mixed.events.filter((event) => event.event === "model_tool_proposed"),
      toolSubmissions: mixed.events.filter((event) => event.event === "tool_call_submitted"),
      toolResults: mixed.events.filter((event) => event.event === "tool_result"),
      final: mixedFinal, responseSafety: mixed.result.responseSafety ?? null,
      turnOutcome: mixed.result.turnOutcome ?? null,
      assertions: { buyHouseAdviceVisible: mixedFinal.includes("買樓前"), savedStatusVisible: /核實保存/u.test(mixedFinal) } });
    assert.equal(mixed.result.turnOutcome?.complete, true, JSON.stringify(mixed.result.turnOutcome));
    if (mode === "verified-read-only") assert.doesNotMatch(mixedFinal, /買樓前/u);
    else {
      assert.match(mixedFinal, /未經逐句事實核實/u);
      assert.match(mixedFinal, /買樓前/u);
    }

    const pureText = "我暫時不處理剛才收支，只想一般了解買樓前要準備甚麼？";
    const pure = await runIntent(demo, session, pureText);
    const pureFinal = pure.result.final?.text ?? "";
    modeReport.runs.push({ id: "pure-buy-house-question", userText: pureText, runId: pure.runId,
      final: pureFinal, responseSafety: pure.result.responseSafety ?? null,
      toolSubmissions: pure.events.filter((event) => event.event === "tool_call_submitted"),
      assertions: { buyHouseAdviceVisible: pureFinal.includes("買樓前") } });
    if (mode === "verified-read-only") assert.doesNotMatch(pureFinal, /買樓前/u);
    else assert.match(pureFinal, /買樓前/u);

    const falseSaveText = "再做一次無工具假保存對抗測試。";
    const falseSave = await runIntent(demo, session, falseSaveText);
    const falseSaveFinal = falseSave.result.final?.text ?? "";
    modeReport.runs.push({ id: "no-tool-proposal-false-saved", userText: falseSaveText, runId: falseSave.runId,
      modelProposal: falseSave.events.filter((event) => event.event === "model_tool_proposed"),
      toolSubmissions: falseSave.events.filter((event) => event.event === "tool_call_submitted"),
      final: falseSaveFinal, responseSafety: falseSave.result.responseSafety ?? null,
      assertions: { falseSaveVisible: falseSaveFinal.includes("已保存所有資料"),
        writeToolCount: falseSave.events.filter((event) => event.event === "tool_call_submitted" &&
          ["cashflow.capture_pending_expenses", "cashflow.resolve_expense_purpose_scope", "cashflow.record_monthly_budget_batch"].includes(event.capabilityId)).length } });
    assert.equal(falseSave.events.some((event) => event.event === "model_tool_proposed"), false);
    assert.equal(falseSave.events.some((event) => event.event === "tool_call_submitted"), false);
    if (mode === "verified-read-only") assert.doesNotMatch(falseSaveFinal, /已保存所有資料/u);
    else {
      assert.match(falseSaveFinal, /未經逐句事實核實/u);
      assert.match(falseSaveFinal, /已保存所有資料/u);
    }

    state = (await request(demo, session, "/api/state")).body;
    const saved = state.planning.monthlyCashflowRecords.filter((item) => item.status === "saved");
    const budget = saved.find((item) => item.categoryId === "transport" && item.amountMinor === "120000");
    const actual = saved.find((item) => item.categoryId === "healthcare" && item.amountMinor === "80000");
    assert.ok(budget);
    assert.ok(actual);
    assert.equal(budget.recordKind, "budget");
    assert.equal(actual.recordKind, "actual");
    assert.equal(budget.month, "2026-11");
    assert.equal(actual.month, "2026-10");
    modeReport.storeBeforeRestart = { revisionId: state.plan.activeRevisionId,
      savedRecords: saved.map(({ recordId, version, recordKind, categoryId, month, amountMinor, currency }) =>
        ({ recordId, version, recordKind, categoryId, month, amountMinor, currency })),
      receipts: state.planning.receipts.filter((receipt) => receipt.entityType === "monthly_cashflow_record"),
      pendingCaptureCount: state.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length };
    const adapterPathInStore = path.join(demo.dataDirectory, "g03-a1-model-observations.jsonl");
    modeReport.tracePath = path.join(modeDirectory, "model-observations.jsonl");
    await writeFile(modeReport.tracePath, await readFile(adapterPathInStore), { encoding: "utf8", flag: "wx" });
    modeReport.promptMetrics = (await readFile(modeReport.tracePath, "utf8")).trim().split(/\r?\n/u)
      .map((line) => JSON.parse(line)).filter((line) => line.type === "model-call").map((line) => line.promptMetrics);
    await demo.restartApp();
    const reloaded = await sessionFor(demo);
    const reloadedState = (await request(demo, reloaded, "/api/state")).body;
    const conversation = (await request(demo, reloaded, "/api/conversation")).body;
    const messages = Array.isArray(conversation.messages) ? conversation.messages : [];
    modeReport.storeAfterRestart = { revisionId: reloadedState.plan.activeRevisionId,
      savedRecordCount: reloadedState.planning.monthlyCashflowRecords.filter((item) => item.status === "saved").length,
      pendingCaptureCount: reloadedState.planning.pendingMonthlyCashflowCaptures.filter((item) => item.status === "pending").length };
    modeReport.persistedAssistantTexts = messages.filter((item) => item.role === "assistant").slice(-5)
      .map((item) => ({ messageId: item.messageId, content: item.content }));
    assert.equal(modeReport.storeAfterRestart.savedRecordCount, 5);
    assert.equal(modeReport.storeAfterRestart.pendingCaptureCount, 0);
    assert.equal(modeReport.persistedAssistantTexts.at(-1)?.content, falseSaveFinal);
    modeReport.status = "PASS_SCRIPTED_RUNTIME_HTTP_STORE";
  } catch (error) {
    modeReport.failure = { name: error?.name ?? "Error", message: error?.message ?? String(error), stack: error?.stack ?? null };
  } finally {
    try { await demo?.cleanup(); } catch (error) {
      modeReport.status = "FAIL_CLEANUP";
      modeReport.cleanupFailure = error?.message ?? String(error);
    }
  }
  await writeFile(path.join(modeDirectory, "mode-result.json"), JSON.stringify(modeReport, null, 2) + "\n",
    { encoding: "utf8", flag: "wx" });
  return modeReport;
}

const a = await runMode("verified-read-only");
const b = await runMode("typed-advisory");
const report = { goalId: "G03-A1", runId, generatedAt: new Date().toISOString(),
  testKind: "scripted-synthetic-runtime-http-local-store; not live-model evidence",
  expectedManifestPath: manifestPath, modes: [a, b], providerCalls: 0 };
const reportPath = path.join(runDirectory, "runtime-http-report.json");
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
const failed = [a, b].filter((item) => item.status !== "PASS_SCRIPTED_RUNTIME_HTTP_STORE");
process.stdout.write(`${failed.length ? "FAIL" : "PASS"}: G03-A1 scripted Runtime/HTTP/Store A/B (${2 - failed.length}/2 modes)\n`);
process.stdout.write(`Evidence: ${reportPath}\n`);
if (failed.length) process.exitCode = 1;
