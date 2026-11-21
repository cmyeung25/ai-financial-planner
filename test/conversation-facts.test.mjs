import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAdvisorRuntime, SyntheticAdvisorModel } from "../src/advisor/runtime.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporaryRoot = path.join(rootDirectory, ".test-data");

test("one clear sentence with several comma-separated monthly facts saves clause-level sources", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "conversation-multi-facts-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store, getCandidate: () => null, getScenarioCandidate: () => null });
    const runtime = createAdvisorRuntime({ model: new SyntheticAdvisorModel(), catalog });
    const text = "我哋家庭每月實收收入 HKD 80,000，目前每月租金 HKD 20,000，每月其他主要開支 HKD 24,000，每月育兒及教育開支 HKD 12,000。";
    const result = await runtime.startIntent(text, {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000010",
      currentUserText: text,
      history: []
    });

    assert.equal(result.conversationFactSave.status, "saved");
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.plan.revisionNumber, 1);
    assert.deepEqual(Object.fromEntries(Object.entries(snapshot.facts).map(([fieldId, fact]) => [fieldId, fact.amountCents])), {
      monthly_income: "8000000",
      current_rent: "2000000",
      monthly_commitments: "2400000",
      care_education: "1200000"
    });
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("local save receipt is emitted before a failed advisor follow-up", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "conversation-save-followup-failure-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store, getCandidate: () => null, getScenarioCandidate: () => null });
    let calls = 0;
    const model = {
      providerMode: "synthetic-failure-test",
      async complete({ phase, text }) {
        calls += 1;
        if (phase === "understand_intent") {
          return {
            type: "tool_call",
            name: "intake.save_conversation_facts",
            arguments: {
              updates: [{
                fieldId: "monthly_income",
                amount: "55000",
                certainty: "confirmed",
                sourceExcerpt: text
              }]
            }
          };
        }
        throw new Error("SYNTHETIC_FOLLOWUP_FAILURE");
      }
    };
    const runtime = createAdvisorRuntime({ model, catalog });
    const text = "我們家庭每月實收收入為 HKD 55,000";
    const events = [];
    await assert.rejects(runtime.startIntent(text, {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000011",
      currentUserText: text,
      history: [],
      onEvent: (event) => events.push(event)
    }), /SYNTHETIC_FOLLOWUP_FAILURE/u);

    const saved = await store.getSnapshot();
    assert.equal(calls, 2);
    assert.equal(saved.facts.monthly_income.amountCents, "5500000");
    assert.equal(saved.lastReceipt.command, "conversation-fact-auto-save");
    assert.deepEqual(events.find((event) => event.type === "conversation-fact-save"), {
      type: "conversation-fact-save",
      status: "saved",
      receiptId: saved.lastReceipt.receiptId,
      revisionId: saved.lastReceipt.revisionId,
      fields: [{ fieldId: "monthly_income", status: "saved" }]
    });
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("clear facts from conversation save locally, conflicts ask for review, and immediate undo restores the prior plan", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "conversation-facts-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store, getCandidate: () => null, getScenarioCandidate: () => null });
    const runtime = createAdvisorRuntime({ model: new SyntheticAdvisorModel(), catalog });
    const firstText = "我們家庭每月實收收入為 HKD 55,000";
    const first = await runtime.startIntent(firstText, {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000001",
      currentUserText: firstText,
      history: []
    });

    assert.equal(first.conversationFactSave.status, "saved");
  assert.match(first.final.text, /記下/u);
    const saved = await store.getSnapshot();
    assert.equal(saved.plan.revisionNumber, 1);
    assert.equal(saved.facts.monthly_income.amountCents, "5500000");
    assert.equal(saved.facts.monthly_income.sourceLabel, "你在對話中提供");
    assert.equal(saved.facts.monthly_income.ownerId, null);
    assert.equal(saved.facts.monthly_income.payerId, null);
    assert.equal(saved.lastReceipt.command, "conversation-fact-auto-save");

    const conflictText = "更正：我們家庭每月實收收入為 HKD 60,000";
    const conflict = await runtime.startIntent(conflictText, {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000002",
      currentUserText: conflictText,
      history: []
    });
    assert.equal(conflict.conversationFactSave.status, "needs_review");
    assert.match(conflict.final.text, /還未更新/u);
    const afterConflict = await store.getSnapshot();
    assert.equal(afterConflict.plan.revisionNumber, 1);
    assert.equal(afterConflict.facts.monthly_income.amountCents, "5500000");

    const scenarioText = "我哋搬屋預計新租金 HK$25,000";
    const scenario = await runtime.startIntent(scenarioText, {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000003",
      currentUserText: scenarioText,
      history: []
    });
    assert.equal(scenario.conversationFactSave, null);
    assert.equal(scenario.form.formId, "family-budget-v2");
    assert.equal(scenario.prefill.target_rent.amountCents, "2500000");

    const thirdPartyText = "我朋友的家庭每月實收收入為 HKD 60,000";
    const thirdParty = await runtime.startIntent(thirdPartyText, {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000005",
      currentUserText: thirdPartyText,
      history: []
    });
    assert.equal(thirdParty.conversationFactSave, null);
    assert.equal(thirdParty.form, null, "third-party financial information is not prefilled into the current household plan");

    const ambiguousIncomeText = "我的月薪是 HKD 50,000";
    const ambiguousIncome = await runtime.startIntent(ambiguousIncomeText, {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000006",
      currentUserText: ambiguousIncomeText,
      history: []
    });
    assert.equal(ambiguousIncome.conversationFactSave, null);
    assert.equal(ambiguousIncome.form, null);
    assert.match(ambiguousIncome.final.text, /個人收入還是家庭合計/u);

    const undo = await catalog.execute("intake.undo_conversation_fact_save", { receiptId: saved.lastReceipt.receiptId }, {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000004",
      explicitUserAction: true
    });
    assert.equal(undo.result.receipt.command, "undo-conversation-fact-auto-save");
    const afterUndo = await store.getSnapshot();
    assert.equal(afterUndo.plan.revisionNumber, 2);
    assert.equal(Object.hasOwn(afterUndo.facts, "monthly_income"), false);
    assert.equal(afterUndo.lastReceipt.changedFields[0].status, "removed");
    const reopened = await createLocalStore(directory);
    assert.equal((await reopened.getSnapshot()).plan.activeRevisionId, afterUndo.plan.activeRevisionId);

    const historySource = await runtime.startIntent("按剛才的家庭收支資料繼續整理", {
      planId: "plan-local-default",
      runId: "run-00000000-0000-0000-0000-000000000007",
      currentUserText: "按剛才的家庭收支資料繼續整理",
      history: [{ role: "user", content: firstText }]
    });
    assert.equal(historySource.conversationFactSave.status, "saved", "a clear fact already stated in the conversation can be used without repeating it");
    const afterHistory = await createLocalStore(directory);
    assert.equal((await afterHistory.getSnapshot()).facts.monthly_income.amountCents, "5500000");
    const serialized = await readFile(path.join(directory, "northstar-v4.json"), "utf8");
    assert.equal(serialized.includes(firstText), false, "conversation text itself is not persisted");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});
