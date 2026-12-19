import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { buildMonthlyCashflowOverview } from "../src/domain/monthly-cashflow-planning.mjs";

const temporaryRoot = path.join(os.tmpdir(), "northstar-v4-monthly-cashflow-intake-");
process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 = "1";

function makeCatalog(store, conversationId) {
  return createCapabilityCatalog({
    store,
    getCandidate: () => null,
    setCandidate: () => {},
    getScenarioCandidate: () => null,
    getActualCandidate: () => null,
    setActualCandidate: () => {},
    getActiveConversationId: () => conversationId,
    listConversationIds: async () => [conversationId]
  });
}

function context(runId, currentUserText, history = []) {
  return { planId: "plan-local-default", runId, currentUserText, history };
}

test("monthly budget intake saves named rows separately, revises one row, and removes it from current data", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "named-budget-rows-"));
  const conversationId = "conversation-synthetic-monthly-budget-intake";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "每月分類預算：本人開支 HKD 10,000，太太個人開支 HKD 8,000，家用 HKD 12,000，BB 日常 HKD 5,000，工人姐姐人工 HKD 5,100，租樓 HKD 19,500。";
    const entries = [
      { flowType: "expense", categoryId: "other", customLabel: "本人開支", amount: "10000", sourceExcerpt: "本人開支 HKD 10,000" },
      { flowType: "expense", categoryId: "other", customLabel: "太太個人開支", amount: "8000", sourceExcerpt: "太太個人開支 HKD 8,000" },
      { flowType: "expense", categoryId: "household", customLabel: null, amount: "12000", sourceExcerpt: "家用 HKD 12,000" },
      { flowType: "expense", categoryId: "childcare", customLabel: null, amount: "5000", sourceExcerpt: "BB 日常 HKD 5,000" },
      { flowType: "expense", categoryId: "other", customLabel: "工人姐姐人工", amount: "5100", sourceExcerpt: "工人姐姐人工 HKD 5,100" },
      { flowType: "expense", categoryId: "housing", customLabel: null, amount: "19500", sourceExcerpt: "租樓 HKD 19,500" }
    ];
    const saved = await catalog.execute("cashflow.record_monthly_budget_batch", { entries }, context("monthly-budget-intake-save", source));
    assert.equal(saved.result.type, "monthly-cashflow-save");
    assert.equal(saved.result.status, "saved");
    assert.equal(saved.result.savedCount, 6);

    let snapshot = await store.getSnapshot();
    let active = snapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.equal(active.length, 6);
    assert.deepEqual(new Set(active.map((record) => record.customLabel).filter(Boolean)),
      new Set(["本人開支", "太太個人開支", "工人姐姐人工"]));
    assert.ok(active.every((record) => record.recordKind === "budget" && record.flowType === "expense" && record.currency === "HKD"));
    const month = saved.result.records[0].month;
    let overview = buildMonthlyCashflowOverview(snapshot.planning.monthlyCashflowRecords, month, snapshot.plan.activeRevisionId);
    assert.deepEqual(new Set(overview.rows.filter((row) => row.budget).map((row) => row.label)),
      new Set(["本人開支", "太太個人開支", "家用及家庭開支", "育兒及照顧", "工人姐姐人工", "住屋"]));

    const correctedSource = "更正：本人開支每月預算 HKD 11,000。";
    const corrected = await catalog.execute("cashflow.record_monthly_budget_batch", {
      entries: [{ flowType: "expense", categoryId: "other", customLabel: "本人開支", amount: "11000", sourceExcerpt: "本人開支每月預算 HKD 11,000" }]
    }, context("monthly-budget-intake-correction", correctedSource));
    assert.equal(corrected.result.status, "saved");
    snapshot = await store.getSnapshot();
    active = snapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.equal(active.length, 6, "a correction replaces only its matching named row");
    const correctedRecord = active.find((record) => record.customLabel === "本人開支");
    assert.equal(correctedRecord.amountMinor, "1100000");
    assert.ok(snapshot.planning.monthlyCashflowRecords.some((record) => record.status === "superseded" && record.customLabel === "本人開支"));

    const removal = await store.removeMonthlyCashflowRecord({
      recordId: correctedRecord.recordId,
      expectedRevisionId: snapshot.plan.activeRevisionId,
      sourceRef: conversationId,
      idempotencyKey: "monthly-cashflow-remove:synthetic-user-action",
      payloadHash: "monthly-cashflow-remove-payload"
    });
    assert.equal(removal.status, "ok");
    snapshot = await store.getSnapshot();
    active = snapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.equal(active.length, 5);
    assert.ok(snapshot.planning.monthlyCashflowRecords.some((record) => record.status === "removed" && record.customLabel === "本人開支"));
    overview = buildMonthlyCashflowOverview(snapshot.planning.monthlyCashflowRecords, month, snapshot.plan.activeRevisionId);
    assert.equal(overview.rows.some((row) => row.label === "本人開支" && row.budget), false);
    const reopened = await createLocalStore(directory);
    assert.equal((await reopened.getSnapshot()).planning.monthlyCashflowRecords.filter((record) => record.status === "saved").length, 5,
      "the removal remains applied after reopening the local store");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("a whole-message currency applies through a pending-purpose scope", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "pending-shared-currency-"));
  const conversationId = "conversation-synthetic-shared-currency";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "每月家庭開支：家用 9,000，交通 1,500。全部是港元。";
    const sourceMessage = { messageId: "message-shared-currency-source", role: "user", content: source };
    const captured = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "家用", sourceExcerpt: "家用 9,000" },
      { label: "交通", sourceExcerpt: "交通 1,500" }
    ] }, { ...context("shared-currency-capture", source), messageId: sourceMessage.messageId });
    assert.deepEqual(captured.result.captures.map((item) => item.currency), ["HKD", "HKD"]);
    const answer = "以上每月開支是預算金額。";
    const opened = await catalog.execute("cashflow.open_expense_purpose_scope", {
      captureIds: captured.result.captures.map((item) => item.captureId)
    }, { ...context("shared-currency-open", source), messageId: sourceMessage.messageId });
    const assistantQuestion = { messageId: "message-shared-currency-question", role: "assistant", content: "這些每月開支是預算還是實際？" };
    await catalog.execute("cashflow.prepare_expense_purpose_followup", { scopeId: opened.result.scopeId,
      questionText: assistantQuestion.content }, { ...context("shared-currency-prepare", source), messageId: sourceMessage.messageId,
      intakeCoverageSourceMessages: [sourceMessage] });
    await store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: sourceMessage.messageId,
      conversationId, questionMessageId: assistantQuestion.messageId, scopeIds: [opened.result.scopeId] });
    const answerMessage = { messageId: "message-shared-currency-answer", role: "user", content: answer };
    const saved = await catalog.execute("cashflow.resolve_expense_purpose_scope", {
      scopeId: opened.result.scopeId,
      items: captured.result.captures.map((item) => ({ captureId: item.captureId, purpose: "budget",
        categoryId: item.label === "家用" ? "household" : "transport", currencyExcerpt: null }))
    }, { ...context("shared-currency-resolve", answer), messageId: answerMessage.messageId,
      intakeCoverageSourceMessages: [sourceMessage, assistantQuestion, answerMessage] });
    assert.equal(saved.result.savedCount, 2);
    assert.ok((await store.getSnapshot()).planning.monthlyCashflowRecords.every((item) => item.currency === "HKD"));
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("a conflicting currency declaration is not applied to other pending expenses", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "pending-conflicting-currency-"));
  const conversationId = "conversation-synthetic-conflicting-currency";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "每月家庭開支：家用 USD 9,000，交通 1,500。全部是港元。";
    const captured = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "家用", sourceExcerpt: "家用 USD 9,000" },
      { label: "交通", sourceExcerpt: "交通 1,500" }
    ] }, context("conflicting-currency-capture", source));
    assert.deepEqual(captured.result.captures.map((item) => item.currency), ["USD", null]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("unclear monthly expenses resolve through a message-linked purpose scope", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "pending-expenses-to-budget-"));
  const conversationId = "conversation-synthetic-pending-expenses";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "每月家庭開支：本人個人開支 HKD 10,000；太太個人開支 HKD 8,000；家用 HKD 12,000；BB 日常 HKD 5,000；工人姐姐人工 HKD 5,100；租樓 HKD 19,500。另外每年家庭旅遊預算 150,000。";
    const captures = [
      { label: "本人個人開支", sourceExcerpt: "本人個人開支 HKD 10,000" },
      { label: "太太個人開支", sourceExcerpt: "太太個人開支 HKD 8,000" },
      { label: "家用", sourceExcerpt: "家用 HKD 12,000" },
      { label: "BB 日常", sourceExcerpt: "BB 日常 HKD 5,000" },
      { label: "工人姐姐人工", sourceExcerpt: "工人姐姐人工 HKD 5,100" },
      { label: "租樓", sourceExcerpt: "租樓 HKD 19,500" }
    ];
    const openingMessage = { messageId: "message-pending-expense-source", role: "user", content: source };
    const captured = await catalog.execute("cashflow.capture_pending_expenses", { items: captures }, {
      ...context("pending-expense-capture", source), messageId: openingMessage.messageId,
      intakeCoverageSourceMessages: [openingMessage]
    });
    assert.equal(captured.result.type, "pending-monthly-cashflow-captures");
    assert.equal(captured.result.savedCount, 6);
    assert.equal(captured.result.excludedFromCalculations, true);

    let snapshot = await store.getSnapshot();
    assert.equal(snapshot.planning.monthlyCashflowRecords.length, 0, "pending expenses are not typed records or calculation inputs");
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.filter((row) => row.status === "pending").length, 6);
    assert.deepEqual(snapshot.planning.pendingMonthlyCashflowCaptures.filter((row) => row.status === "pending").map((row) => row.amountMinor),
      ["1000000", "800000", "1200000", "500000", "510000", "1950000"]);
    let overview = buildMonthlyCashflowOverview(snapshot.planning.monthlyCashflowRecords, "2026-11", snapshot.plan.activeRevisionId);
    assert.equal(overview.budgetCategoryCount, 0);

    const followUp = "以上全部都是預算。";
    const pendingList = await catalog.execute("cashflow.list_pending_expenses", {}, context("pending-expense-list", followUp));
    assert.equal(pendingList.result.count, 6);
    const opened = await catalog.execute("cashflow.open_expense_purpose_scope", {
      captureIds: pendingList.result.captures.map((row) => row.captureId)
    }, { ...context("pending-expense-open-scope", source), messageId: openingMessage.messageId });
    const assistantQuestion = { messageId: "message-pending-expense-question", role: "assistant",
      content: "你列出的每月開支是打算設定的預算，還是已發生的實際開支？" };
    await catalog.execute("cashflow.prepare_expense_purpose_followup", { scopeId: opened.result.scopeId,
      questionText: assistantQuestion.content }, { ...context("pending-expense-prepare-question", source), messageId: openingMessage.messageId,
      intakeCoverageSourceMessages: [openingMessage] });
    await store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: openingMessage.messageId,
      conversationId, questionMessageId: assistantQuestion.messageId, scopeIds: [opened.result.scopeId] });
    const history = [openingMessage, assistantQuestion, { messageId: "message-pending-expense-answer", role: "user", content: followUp }];
    const saved = await catalog.execute("cashflow.resolve_expense_purpose_scope", {
      scopeId: opened.result.scopeId,
      items: pendingList.result.captures.map((row) => ({ captureId: row.captureId, purpose: "budget",
        categoryId: row.label === "家用" ? "household" : row.label === "BB 日常" ? "childcare" : row.label === "租樓" ? "housing" : "other",
        currencyExcerpt: null }))
    }, { ...context("pending-expense-budget-resolution", followUp), messageId: "message-pending-expense-answer",
      intakeCoverageSourceMessages: history });
    assert.equal(saved.result.status, "ok");
    assert.equal(saved.result.savedCount, 6);

    snapshot = await store.getSnapshot();
    const active = snapshot.planning.monthlyCashflowRecords.filter((row) => row.status === "saved");
    assert.equal(active.length, 6);
    assert.ok(active.every((row) => row.recordKind === "budget" && row.flowType === "expense" && row.currency === "HKD"));
    const resolved = snapshot.planning.pendingMonthlyCashflowCaptures;
    assert.equal(resolved.filter((row) => row.status === "pending").length, 0);
    assert.ok(resolved.every((row) => row.status === "resolved" && row.resolvedRecordIds.length === 1));
    const resolvedMonth = active[0]?.month;
    assert.ok(resolvedMonth, "the saved records expose their effective month for the overview assertion");
    overview = buildMonthlyCashflowOverview(snapshot.planning.monthlyCashflowRecords, resolvedMonth, snapshot.plan.activeRevisionId);
    assert.equal(overview.budgetCategoryCount, 6);
    assert.equal(overview.rows.some((row) => row.label === "工人姐姐人工"), true);
    assert.equal(overview.rows.some((row) => row.label === "本人個人開支"), true);
    const reopened = await createLocalStore(directory);
    assert.equal((await reopened.getSnapshot()).planning.pendingMonthlyCashflowCaptures.filter((row) => row.status === "pending").length, 0,
      "resolved captures remain resolved after reopening the store");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("pending expense rows can be edited or removed without creating cashflow records", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "pending-expense-edit-remove-"));
  const conversationId = "conversation-synthetic-pending-edit-remove";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "每月開支：交通 HKD 1,200；家用 HKD 8,000。";
    const captured = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "交通", sourceExcerpt: "交通 HKD 1,200" },
      { label: "家用", sourceExcerpt: "家用 HKD 8,000" }
    ] }, context("pending-expense-edit-remove", source));
    const [toEdit, toRemove] = (await store.getSnapshot()).planning.pendingMonthlyCashflowCaptures;
    assert.equal((await store.updatePendingMonthlyCashflowCapture({
      captureId: toEdit.captureId, expectedVersion: toEdit.version, label: "交通和的士", amountMinor: "130000", currency: "HKD"
    })).status, "ok");
    assert.equal((await store.removePendingMonthlyCashflowCapture({ captureId: toRemove.captureId, expectedVersion: toRemove.version })).status, "ok");
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.find((row) => row.captureId === toEdit.captureId).label, "交通和的士");
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.find((row) => row.captureId === toEdit.captureId).sourceType, "canvas_edit");
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.find((row) => row.captureId === toRemove.captureId).status, "removed");
    assert.equal(snapshot.planning.monthlyCashflowRecords.length, 0);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("monthly budget intake rejects missing currency, unclear budget purpose, and paraphrased excerpts", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "monthly-budget-validation-"));
  const conversationId = "conversation-synthetic-monthly-budget-validation";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    await assert.rejects(catalog.execute("cashflow.record_monthly_budget_batch", {
      entries: [{ flowType: "expense", categoryId: "housing", customLabel: null, amount: "10000", sourceExcerpt: "租樓 10,000" }]
    }, context("monthly-budget-no-currency", "每月預算租樓 10,000。")),
    (error) => error.status === "needs_user_input");
    await assert.rejects(catalog.execute("cashflow.record_monthly_budget_batch", {
      sharedCurrencyExcerpt: "投資 HKD 5,000",
      entries: [{ flowType: "expense", categoryId: "household", customLabel: null, amount: "12000", sourceExcerpt: "家用 12,000" }]
    }, context("monthly-budget-unrelated-currency", "每月預算家用 12,000；另有投資 HKD 5,000。")),
    (error) => error.status === "needs_user_input", "an unrelated currency in the same message must not be applied to the budget");
    await assert.rejects(catalog.execute("cashflow.record_monthly_budget_batch", {
      entries: [{ flowType: "expense", categoryId: "housing", customLabel: null, amount: "10000", sourceExcerpt: "租樓 HKD 10,000" }]
    }, context("monthly-budget-kind-unclear", "我每月租樓開支 HKD 10,000。")),
    (error) => error.status === "needs_user_input");
    await assert.rejects(catalog.execute("cashflow.record_monthly_budget_batch", {
      entries: [{ flowType: "expense", categoryId: "housing", customLabel: null, amount: "10000", sourceExcerpt: "每月租樓 HKD 10,000" }]
    }, context("monthly-budget-non-exact-excerpt", "每月預算租樓 HKD 10,000。")),
    (error) => error.status === "invalid" && /連續原文/u.test(error.message));
    assert.equal((await store.getSnapshot()).planning.monthlyCashflowRecords.length, 0);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("monthly budgets normalize a mistaken category only from each exact source excerpt", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "monthly-budget-category-normalization-"));
  const conversationId = "conversation-synthetic-monthly-budget-category-normalization";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "每月分類預算：租樓 HKD 10,000；本人每月個人開支預算 HKD 8,000。";
    const saved = await catalog.execute("cashflow.record_monthly_budget_batch", { entries: [
      { flowType: "expense", categoryId: "household", customLabel: null, amount: "10000", sourceExcerpt: "租樓 HKD 10,000" },
      { flowType: "expense", categoryId: "daily_essentials", customLabel: null, amount: "8000", sourceExcerpt: "本人每月個人開支預算 HKD 8,000" }
    ] }, context("monthly-budget-category-normalization", source));
    assert.equal(saved.result.status, "saved");
    assert.equal(saved.result.savedCount, 2);
    const records = (await store.getSnapshot()).planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    const rent = records.find((record) => record.amountMinor === "1000000");
    const personal = records.find((record) => record.amountMinor === "800000");
    assert.equal(rent.categoryId, "housing");
    assert.equal(rent.customLabel, null);
    assert.equal(personal.categoryId, "other");
    assert.equal(personal.customLabel, "本人個人開支");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("monthly repayment budgets map to debt repayment, not a generic expense", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "monthly-budget-debt-repayment-"));
  const conversationId = "conversation-synthetic-monthly-budget-debt-repayment";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "目前貸款尚欠 HKD 500,000；每月預算還款 HKD 8,000。";
    const saved = await catalog.execute("cashflow.record_monthly_budget_batch", {
      entries: [{ flowType: "expense", categoryId: "other", customLabel: "還款", amount: "8000", sourceExcerpt: "每月預算還款 HKD 8,000" }]
    }, context("monthly-budget-debt-repayment", source));
    assert.equal(saved.result.status, "saved");
    assert.equal(saved.result.savedCount, 1);
    const records = (await store.getSnapshot()).planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.equal(records.length, 1);
    assert.equal(records[0].categoryId, "debt_repayment");
    assert.equal(records[0].amountMinor, "800000");
    assert.equal(records[0].recordKind, "budget");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("a currency explicitly shared by all monthly budget lines applies to each exact amount excerpt", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "monthly-budget-shared-currency-"));
  const conversationId = "conversation-synthetic-monthly-budget-shared-currency";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "請把以下金額記錄為每月預算（均為 HKD）：家用 9,000、BB 日常 3,500、租樓 16,000。這些是預算，不是實際開支。";
    const saved = await catalog.execute("cashflow.record_monthly_budget_batch", {
      entries: [
        { flowType: "expense", categoryId: "household", customLabel: null, amount: "9000", sourceExcerpt: "家用 9,000" },
        { flowType: "expense", categoryId: "childcare", customLabel: null, amount: "3500", sourceExcerpt: "BB 日常 3,500" },
        { flowType: "expense", categoryId: "housing", customLabel: null, amount: "16000", sourceExcerpt: "租樓 16,000" }
      ]
    }, context("monthly-budget-shared-currency", source));

    assert.equal(saved.result.status, "saved");
    assert.equal(saved.result.savedCount, 3);
    const records = (await store.getSnapshot()).planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.equal(records.length, 3);
    assert.ok(records.every((record) => record.recordKind === "budget" && record.currency === "HKD"));
    assert.deepEqual(new Set(records.map((record) => [record.categoryId, record.amountMinor].join(":"))),
      new Set(["household:900000", "childcare:350000", "housing:1600000"]));

    const explicitExcerptSource = "每月預算所有項目都用 HKD：交通 1,500。";
    const second = await catalog.execute("cashflow.record_monthly_budget_batch", {
      sharedCurrencyExcerpt: "所有項目都用 HKD",
      entries: [{ flowType: "expense", categoryId: "transport", customLabel: null, amount: "1500", sourceExcerpt: "交通 1,500" }]
    }, context("monthly-budget-shared-currency-explicit-excerpt", explicitExcerptSource));
    assert.equal(second.result.status, "saved");
    assert.equal(second.result.savedCount, 1);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("mixed monthly budgets keep each personal and caregiver line under its original label", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "monthly-budget-custom-labels-"));
  const conversationId = "conversation-synthetic-monthly-budget-custom-labels";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "我每月薪金 HKD 48,000，伴侶每月薪金 HKD 32,000，手頭現金 HKD 1,200,000。以下每月預算均為 HKD：本人個人開支 6,000、伴侶個人開支 5,000、家用 9,000、BB 日常 3,500、照顧者薪酬 4,500、租樓 16,000。另外每年預留 72,000 作家庭旅遊預算。";
    const saved = await catalog.execute("cashflow.record_monthly_budget_batch", {
      entries: [
        { flowType: "expense", categoryId: "other", customLabel: "本人個人開支", amount: "6000", sourceExcerpt: "本人個人開支 6,000" },
        { flowType: "expense", categoryId: "other", customLabel: "伴侶個人開支", amount: "5000", sourceExcerpt: "伴侶個人開支 5,000" },
        { flowType: "expense", categoryId: "household", customLabel: null, amount: "9000", sourceExcerpt: "家用 9,000" },
        { flowType: "expense", categoryId: "childcare", customLabel: null, amount: "3500", sourceExcerpt: "BB 日常 3,500" },
        { flowType: "expense", categoryId: "other", customLabel: "照顧者薪酬", amount: "4500", sourceExcerpt: "照顧者薪酬 4,500" },
        { flowType: "expense", categoryId: "housing", customLabel: null, amount: "16000", sourceExcerpt: "租樓 16,000" }
      ]
    }, context("monthly-budget-custom-labels", source));

    assert.equal(saved.result.status, "saved");
    assert.equal(saved.result.savedCount, 6);
    const records = (await store.getSnapshot()).planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.equal(records.length, 6);
    assert.ok(records.every((record) => record.recordKind === "budget" && record.flowType === "expense" && record.currency === "HKD"));
    assert.deepEqual(new Set(records.map((record) => record.customLabel).filter(Boolean)),
      new Set(["本人個人開支", "伴侶個人開支", "照顧者薪酬"]));
    const month = saved.result.records[0].month;
    const overview = buildMonthlyCashflowOverview(records, month, saved.result.revisionId ?? null);
    assert.equal(overview.budgetCategoryCount, 6);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("a direct currency clarification binds to prior monthly budget lines without repeating amounts", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "monthly-budget-currency-follow-up-"));
  const conversationId = "conversation-synthetic-monthly-budget-currency-follow-up";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const originalMessage = "每月預算：家用 12,000，交通 1,500。";
    const followUp = "是，全部都是港幣；以上每月預算都是港幣。";
    const history = [
      { role: "user", content: originalMessage },
      { role: "assistant", content: "你列出的每月預算都是港幣嗎？" }
    ];
    const saved = await catalog.execute("cashflow.record_monthly_budget_batch", {
      currencyClarificationExcerpt: "全部都是港幣",
      entries: [
        { flowType: "expense", categoryId: "household", customLabel: null, amount: "12000", sourceExcerpt: "家用 12,000" },
        { flowType: "expense", categoryId: "transport", customLabel: null, amount: "1500", sourceExcerpt: "交通 1,500" }
      ]
    }, context("monthly-budget-currency-follow-up", followUp, history));

    assert.equal(saved.result.status, "saved");
    assert.equal(saved.result.savedCount, 2);
    const records = (await store.getSnapshot()).planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.deepEqual(records.map((record) => [record.categoryId, record.amountMinor, record.currency]).sort(),
      [["household", "1200000", "HKD"], ["transport", "150000", "HKD"]]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("currency clarification is rejected when the prior assistant did not ask about budget currency", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "monthly-budget-unbound-currency-"));
  const conversationId = "conversation-synthetic-monthly-budget-unbound-currency";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const originalMessage = "每月預算：家用 12,000。";
    const followUp = "全部都是港幣；以上每月預算都是港幣。";
    await assert.rejects(catalog.execute("cashflow.record_monthly_budget_batch", {
      currencyClarificationExcerpt: "全部都是港幣",
      entries: [{ flowType: "expense", categoryId: "household", customLabel: null, amount: "12000", sourceExcerpt: "家用 12,000" }]
    }, context("monthly-budget-unbound-currency", followUp, [
      { role: "user", content: originalMessage },
      { role: "assistant", content: "你想先了解每月收支嗎？" }
    ])), (error) => error.status === "needs_user_input");
    assert.equal((await store.getSnapshot()).planning.monthlyCashflowRecords.length, 0);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});
