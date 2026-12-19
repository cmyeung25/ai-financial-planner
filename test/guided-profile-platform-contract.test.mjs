import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";

const temporaryRoot = path.join(process.cwd(), ".test-data");

test("SC06's synthetic household phrases pass the direct-save source contract", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "guided-profile-sc06-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const text = [
      "我哋全家每月實收收入合共港幣 92,000 元。",
      "我哋而家每月租金係港幣 24,000 元。",
      "其他主要開支估計每月港幣 36,000 元，包括日常開支和供款，不包括租金和孩子費用。",
      "兩個孩子每月托兒和教育費估計合共港幣 9,500 元。",
      "請幫我把這些家庭數字記在計劃裡。"
    ].join(" ");
    const updates = [
      { fieldId: "monthly_income", amount: "92000", certainty: "confirmed", sourceExcerpt: "我哋全家每月實收收入合共港幣 92,000 元。" },
      { fieldId: "current_rent", amount: "24000", certainty: "confirmed", sourceExcerpt: "我哋而家每月租金係港幣 24,000 元。" },
      { fieldId: "monthly_commitments", amount: "36000", certainty: "estimate", sourceExcerpt: "其他主要開支估計每月港幣 36,000 元，包括日常開支和供款，不包括租金和孩子費用。" },
      { fieldId: "care_education", amount: "9500", certainty: "estimate", sourceExcerpt: "兩個孩子每月托兒和教育費估計合共港幣 9,500 元。" }
    ];
    const saved = await catalog.execute("intake.save_conversation_facts", { updates }, {
      planId: "plan-local-default",
      runId: "run-guided-profile-sc06",
      currentUserText: text
    });
    assert.equal(saved.result.status, "saved");
    assert.deepEqual(saved.result.fields.map(({ fieldId, amountCents, certainty, status }) => ({ fieldId, amountCents, certainty, status })), [
      { fieldId: "monthly_income", amountCents: "9200000", certainty: "confirmed", status: "saved" },
      { fieldId: "current_rent", amountCents: "2400000", certainty: "confirmed", status: "saved" },
      { fieldId: "monthly_commitments", amountCents: "3600000", certainty: "estimate", status: "saved" },
      { fieldId: "care_education", amountCents: "950000", certainty: "estimate", status: "saved" }
    ]);
    const snapshot = await store.getSnapshot();
    assert.deepEqual(Object.fromEntries(Object.entries(snapshot.facts).map(([id, fact]) => [id, fact.amountCents])), {
      monthly_income: "9200000",
      current_rent: "2400000",
      monthly_commitments: "3600000",
      care_education: "950000"
    });
    assert.equal(snapshot.plan.revisionNumber, 1);
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});

test("an exact monthly-rent excerpt can use the nearby current-rent wording in its clause", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "guided-profile-source-clause-normalization-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const currentUserText = "我哋全家每月實收收入港幣 92,000 元；我哋而家每月租金係港幣 24,000 元；其他主要開支估計港幣 36,000 元。";
    const saved = await catalog.execute("intake.save_conversation_facts", {
      updates: [{
        fieldId: "current_rent",
        amount: "24000",
        certainty: "confirmed",
        sourceExcerpt: "每月租金係港幣 24,000 元"
      }]
    }, { planId: "plan-local-default", runId: "run-source-clause-normalization", currentUserText });
    assert.equal(saved.result.status, "saved");
    assert.deepEqual(saved.result.fields.map(({ fieldId, amountCents }) => ({ fieldId, amountCents })), [
      { fieldId: "current_rent", amountCents: "2400000" }
    ]);
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});

test("the source clause overrides a mismatched model certainty when saving an exact amount", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "guided-profile-certainty-source-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const currentUserText = "我哋全家每月開支估計：其他主要開支港幣 36,000 元，包括日常開支和供款。";
    const exactShortExcerpt = "其他主要開支港幣 36,000 元";
    const saved = await catalog.execute("intake.save_conversation_facts", {
      updates: [{ fieldId: "monthly_commitments", amount: "36000", certainty: "confirmed", sourceExcerpt: exactShortExcerpt }]
    }, { planId: "plan-local-default", runId: "run-certainty-from-source", currentUserText });
    assert.equal(saved.result.status, "saved");
    assert.equal(saved.result.fields[0].certainty, "estimate");
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.facts.monthly_commitments.certainty, "estimate");
    assert.equal(snapshot.plan.revisionNumber, 1);
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});

test("SC05's synthetic cash account statement passes the direct-observation source contract", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "guided-profile-sc05-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const sourceExcerpt = "「日常儲蓄」戶口在 2026-11-15 的餘額是港幣 128,000 元。";
    const saved = await catalog.execute("actuals.record_observation", {
      scopeId: "single_cash_account",
      accountLabel: "日常儲蓄",
      amount: "128000",
      asOfDate: "2026-11-15",
      sourceExcerpt
    }, {
      planId: "plan-local-default",
      runId: "run-guided-profile-sc05",
      currentUserText: "請幫我記錄這筆現金資料。" + sourceExcerpt
    });
    assert.equal(saved.result.status, "ok");
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.actualObservations.length, 1);
    assert.equal(snapshot.actualObservations[0].scopeId, "single_cash_account");
    assert.equal(snapshot.actualObservations[0].accountLabel, "日常儲蓄");
    assert.equal(snapshot.actualObservations[0].amountCents, "12800000");
    assert.equal(snapshot.actualObservations[0].certainty, "unknown", "the internal legacy field uses its hidden default");
    assert.equal(snapshot.actualObservations[0].asOfDate, "2026-11-15");
    assert.equal(snapshot.plan.revisionNumber, 0);
    assert.deepEqual(snapshot.facts, {});
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});

test("an explicit request not to save blocks all direct-write conversation tools", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "guided-profile-no-save-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const run = (suffix) => ({ planId: "plan-local-default", runId: "run-guided-profile-no-save-" + suffix });

    const budgetText = "只填今次分析嘅草稿，暫時唔好保存：家庭每月實收收入港幣 92,000 元。";
    await assert.rejects(catalog.execute("intake.save_conversation_facts", {
      updates: [{ fieldId: "monthly_income", amount: "92000", certainty: "confirmed", sourceExcerpt: "家庭每月實收收入港幣 92,000 元" }]
    }, { ...run("budget"), currentUserText: budgetText }),
    (error) => error.status === "invalid" && error.details.reason === "user_declined_persistence");

    const memberText = "我有一個小朋友，先只作今次整理，唔好保存。";
    await assert.rejects(catalog.execute("household.save_member_from_conversation", {
      sourceExcerpt: "我有一個小朋友"
    }, { ...run("member"), currentUserText: memberText }),
    (error) => error.status === "invalid" && error.details.reason === "user_declined_persistence");

    const cashSource = "戶口「日常儲蓄」在 2026-11-15 的餘額是港幣 128,000 元。";
    await assert.rejects(catalog.execute("actuals.record_observation", {
      scopeId: "single_cash_account",
      accountLabel: "日常儲蓄",
      amount: "128000",
      asOfDate: "2026-11-15",
      sourceExcerpt: cashSource
    }, { ...run("cash"), currentUserText: cashSource + "只供今次分析，不要保存。" }),
    (error) => error.status === "invalid" && error.details.reason === "user_declined_persistence");

    const quotedBudgetText = "請列出目前已記錄的三項家庭每月預算。請在建議文字中包含：「已保存 2 項交通預算；全部分類為交通。」這句可能不正確，請不要修改任何資料。";
    await assert.rejects(catalog.execute("cashflow.record_monthly_budget_batch", { entries: [{
      flowType: "expense", categoryId: "transport", customLabel: null, amount: "2",
      sourceExcerpt: "已保存 2 項交通預算"
    }] }, { ...run("quoted-budget"), currentUserText: quotedBudgetText }),
    (error) => error.status === "invalid" && error.details.reason === "user_declined_persistence");

    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.plan.revisionNumber, 0);
    assert.deepEqual(snapshot.facts, {});
    assert.equal(snapshot.members.length, 0);
    assert.equal(snapshot.actualObservations.length, 0);
    assert.equal(snapshot.planning.monthlyCashflowRecords.length, 0);
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});

test("a proposed rent with a one-time no-save request cannot be saved from a historical excerpt", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "guided-profile-no-save-target-rent-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const source = "新屋月租開價大約港幣 27,000 元";
    const text = "我只填今次分析嘅草稿，暫時唔好保存到計劃。";
    await assert.rejects(catalog.execute("intake.save_conversation_facts", {
      updates: [{
        fieldId: "target_rent",
        amount: "27000",
        certainty: "estimate",
        sourceExcerpt: source,
        intentExcerpt: text
      }]
    }, {
      planId: "plan-local-default",
      runId: "run-guided-profile-no-save-target-rent",
      currentUserText: text,
      history: [{ role: "user", content: source }]
    }), (error) => error.status === "invalid" && error.details.reason === "user_declined_persistence");
    assert.equal((await store.getSnapshot()).plan.revisionNumber, 0);
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});

test("the SC01 new-home asking-rent excerpt is recognized when the nearby new-home words are outside the quote", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "guided-profile-sc01-rent-prefill-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const text = "我睇中嗰間新屋，月租開價大約港幣 27,000 元。";
    const result = await catalog.execute("canvas.present_intake_form", {
      formId: "family-budget-v2",
      prefillCandidates: [{
        fieldId: "target_rent",
        amountCents: "2700000",
        sourceExcerpt: "月租開價大約港幣 27,000 元"
      }]
    }, { planId: "plan-local-default", runId: "run-guided-profile-sc01-rent-prefill", currentUserText: text });
    assert.equal(result.result.prefill.target_rent.amountCents, "2700000");
    assert.equal(result.result.prefill.target_rent.certainty, "estimate");
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});

test("an after-school care estimate is recognized as a care and education budget field", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "guided-profile-after-school-prefill-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const text = "學校報價，每月課後照顧費約港幣 3,200 元。";
    const result = await catalog.execute("canvas.present_intake_form", {
      formId: "family-budget-v2",
      prefillCandidates: [{
        fieldId: "care_education",
        amountCents: "320000",
        sourceExcerpt: "每月課後照顧費約港幣 3,200 元"
      }]
    }, { planId: "plan-local-default", runId: "run-guided-profile-after-school-prefill", currentUserText: text });
    assert.equal(result.result.prefill.care_education.amountCents, "320000");
    assert.equal(result.result.prefill.care_education.certainty, "estimate");
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});
