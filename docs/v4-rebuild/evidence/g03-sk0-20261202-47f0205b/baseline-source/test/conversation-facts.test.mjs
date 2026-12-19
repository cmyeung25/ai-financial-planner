import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createAdvisorRuntime, SyntheticAdvisorModel } from "../src/advisor/runtime.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporaryRoot = path.join(rootDirectory, ".test-data");

async function withTemporaryStore(prefix, run) {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, prefix));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store, getCandidate: () => null, getScenarioCandidate: () => null });
    await run({ directory, store, catalog });
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
}

function context(text, runId) {
  return {
    planId: "plan-local-default",
    runId,
    currentUserText: text,
    history: []
  };
}

test("one clear sentence saves separate current-state facts with one Plan revision and no transcript copy", async () => {
  await withTemporaryStore("conversation-multi-facts-", async ({ directory, store, catalog }) => {
    const runtime = createAdvisorRuntime({ model: new SyntheticAdvisorModel(), catalog });
    const text = "我哋家庭每月實收收入 HKD 80,000，目前每月租金 HKD 20,000，每月其他主要開支 HKD 24,000，每月育兒及教育開支 HKD 12,000。";
    const result = await runtime.startIntent(text, context(text, "run-00000000-0000-0000-0000-000000000010"));

    assert.equal(result.financialFactSave.type, "financial-fact-batch-save");
    assert.equal(result.financialFactSave.status, "ok");
    assert.match(result.final.text, /記下/u);
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.plan.revisionNumber, 1);
    assert.deepEqual(Object.fromEntries(snapshot.planning.financialFacts.map((fact) => [fact.fieldId, fact.value])), {
      monthly_income: "8000000",
      current_rent: "2000000",
      monthly_commitments: "2400000",
      care_education: "1200000"
    });
    assert.ok(snapshot.planning.financialFacts.every((fact) => fact.status === "saved"));
    assert.ok(snapshot.planning.financialFacts.every((fact) => !Object.hasOwn(fact, "sourceExcerpt")),
      "the verified exact excerpt is not copied into the persistent financial record");
    assert.equal(snapshot.planning.receipts.length, 4);

    const serialized = await readFile(path.join(directory, "northstar-v4.json"), "utf8");
    assert.equal(serialized.includes(text), false, "the full transcript is not persisted with plan data");
    assert.equal((await (await createLocalStore(directory)).getSnapshot()).planning.financialFacts.length, 4);
  });
});

test("a batch preserves each household member's amount and an unclassified cash total without inventing currency", async () => {
  await withTemporaryStore("conversation-as-is-batch-", async ({ store, catalog }) => {
    const text = "本人月薪 HKD 55,000；太太月薪 HKD 40,000；手頭現金 3,000,000。";
    const facts = [
      {
        fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "5500000",
        unit: "minor_currency_unit", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
        validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "本人月薪 HKD 55,000"
      },
      {
        fieldId: "as_is_monthly_income_partner", subjectId: null, financialItemId: null, value: "4000000",
        unit: "minor_currency_unit", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
        validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "太太月薪 HKD 40,000"
      },
      {
        fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null, value: "3000000",
        unit: "currency_amount", currency: null, cadence: null, temporalBasis: "current-state",
        validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "手頭現金 3,000,000"
      }
    ];
    const model = {
      async complete({ phase }) {
        return phase === "save_current_state_financial_facts"
          ? { type: "tool_call", name: "financial_facts.prepare_batch", arguments: { facts } }
          : { type: "final", message: "已記下這些資料；現金幣別仍未提供。" };
      }
    };
    const runtime = createAdvisorRuntime({ model, catalog });
    const result = await runtime.startIntent(text, context(text, "run-00000000-0000-0000-0000-000000000012"));
    assert.equal(result.financialFactSave.status, "ok");

    const saved = (await store.getSnapshot()).planning.financialFacts.filter((fact) => fact.status === "saved");
    assert.deepEqual(Object.fromEntries(saved.map((fact) => [fact.fieldId, fact.value])), {
      as_is_monthly_income_self: "5500000",
      as_is_monthly_income_partner: "4000000",
      as_is_cash_on_hand: "3000000"
    });
    assert.equal(saved.find((fact) => fact.fieldId === "as_is_cash_on_hand").currency, null);
    assert.equal(saved.find((fact) => fact.fieldId === "as_is_cash_on_hand").cadence, null);
    assert.ok(saved.every((fact) => !Object.hasOwn(fact, "sourceExcerpt")));
    const beforeFollowup = await store.getSnapshot();
    const followup = "以上五項都是每月預算。";
    const replay = await catalog.execute("financial_facts.prepare_batch", { facts }, {
      ...context(followup, "run-00000000-0000-0000-0000-000000000013"),
      history: [{ role: "user", content: text }]
    });
    const afterFollowup = await store.getSnapshot();
    assert.deepEqual(replay.result.facts, []);
    assert.equal(replay.result.unchangedFacts.length, 3);
    assert.equal(afterFollowup.plan.activeRevisionId, beforeFollowup.plan.activeRevisionId);
    assert.deepEqual(afterFollowup.planning.financialFacts, beforeFollowup.planning.financialFacts);
  });
});

test("financial fact source validation rejects invented excerpts and derives amounts from exact source", async () => {
  await withTemporaryStore("conversation-source-validation-", async ({ store, catalog }) => {
    const text = "本人月薪 HKD 55,000";
    const base = {
      fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "5500000",
      unit: "minor_currency_unit", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null
    };
    await assert.rejects(catalog.execute("financial_facts.prepare", {
      ...base, sourceExcerpt: "本人月薪 HKD 56,000"
    }, context(text, "run-00000000-0000-0000-0000-000000000013")), /原句中核對/u);
    const correctedFromSource = await catalog.execute("financial_facts.prepare", {
      ...base, value: "5600000", sourceExcerpt: text
    }, context(text, "run-00000000-0000-0000-0000-000000000014"));
    assert.equal(correctedFromSource.result.fact.value, "5500000",
      "the unique exact source amount wins over a mismatched model-proposed number");
    assert.equal((await store.getSnapshot()).planning.financialFacts[0].value, "5500000");
  });
});

test("a clarified monthly expense total purpose persists without changing the amount", async () => {
  await withTemporaryStore("conversation-total-purpose-", async ({ directory, store, catalog }) => {
    const source = "家庭每月開支大約 HKD 44,000。";
    const initial = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_monthly_expenses_total", subjectId: null, financialItemId: null, value: "44000",
      unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: source
    }, context(source, "purpose-first"));
    const answer = "這是每月家庭開支預算總額，不是某一個分類。";
    const followUp = {
      ...context(answer, "purpose-followup"),
      history: [
        { role: "user", content: source },
        { role: "assistant", content: "已記錄每月開支總額（未分類）。這是預算還是實際開支？" }
      ]
    };
    const updated = await catalog.execute("financial_facts.set_expense_total_purpose", {
      purpose: "budget", sourceExcerpt: answer
    }, followUp);
    assert.equal(updated.result.fact.purpose, "budget");
    assert.equal(updated.result.fact.value, initial.result.fact.value);
    const reopened = await createLocalStore(directory);
    const facts = (await reopened.getSnapshot()).planning.financialFacts;
    assert.equal(facts.filter((fact) => fact.status === "saved").length, 1);
    assert.equal(facts.find((fact) => fact.status === "saved").purpose, "budget");
    assert.equal(facts.find((fact) => fact.status === "superseded").factId, initial.result.fact.factId);
    await assert.rejects(catalog.execute("financial_facts.set_expense_total_purpose", {
      purpose: "actual", sourceExcerpt: answer
    }, { ...followUp, runId: "purpose-invalid" }), /未能確定/u);
    const revisedSource = "家庭每月開支大約 HKD 45,000。";
    await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_monthly_expenses_total", subjectId: null, financialItemId: null, value: "45000",
      unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: revisedSource
    }, context(revisedSource, "purpose-amount-correction"));
    const current = (await store.getSnapshot()).planning.financialFacts.filter((fact) => fact.status === "saved");
    assert.equal(current.length, 1);
    assert.equal(current[0].value, "45000");
    assert.equal(current[0].purpose, "budget");
  });
});

test("personal expense amounts do not replace salaries mentioned earlier in the same message", async () => {
  await withTemporaryStore("conversation-income-expense-boundary-", async ({ store, catalog }) => {
    const text = "本人月薪 HKD 52,000；太太月薪 HKD 34,000。每月家庭開支：我本人 HKD 8,000，太太 HKD 7,000。";
    const fact = {
      fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "52000",
      unit: "currency_amount", currency: "HKD", cadence: "monthly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "本人月薪 HKD 52,000"
    };
    const saved = await catalog.execute("financial_facts.prepare", fact, context(text, "run-income-boundary-1"));
    assert.equal(saved.result.fact.value, "52000");
    await assert.rejects(catalog.execute("financial_facts.prepare", {
      ...fact, value: "8000", sourceExcerpt: "我本人 HKD 8,000"
    }, context(text, "run-income-boundary-2")), /原句中核對/u);
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.planning.financialFacts.filter((item) => item.status === "saved")[0].value, "52000");
  });
});

test("financial fact source validation rejects open-ended amounts and parses complete Chinese magnitudes", async () => {
  await withTemporaryStore("conversation-fuzzy-amounts-", async ({ store, catalog }) => {
    const text = "我本人月薪六萬幾，手頭現金差不多一百萬。";
    await assert.rejects(catalog.execute("financial_facts.prepare_batch", { facts: [
      { fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "60000",
        unit: "currency_amount", currency: null, cadence: "monthly", temporalBasis: "current-state",
        validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "我本人月薪六萬幾" },
      { fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null, value: "1",
        unit: "currency_amount", currency: null, cadence: null, temporalBasis: "current-state",
        validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: "手頭現金差不多一百萬" }
    ] }, context(text, "run-00000000-0000-0000-0000-000000000071")), /原句中核對/u);
    assert.equal((await store.getSnapshot()).planning.financialFacts.filter((fact) => fact.status === "saved").length, 0,
      "a vague amount in a batch must not persist as an exact fact");

    const exactText = "本人月薪十二萬。";
    const exact = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "120000",
      unit: "currency_amount", currency: null, cadence: "monthly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: exactText
    }, context(exactText, "run-00000000-0000-0000-0000-000000000072"));
    assert.equal(exact.result.status, "ok");
    assert.equal(exact.result.fact.value, "120000");

    const hundredWanText = "本人月薪一百萬。";
    const hundredWan = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_monthly_income_self", subjectId: null, financialItemId: null, value: "1000000",
      unit: "currency_amount", currency: null, cadence: "monthly", temporalBasis: "current-state",
      validFrom: null, validTo: null, ownerId: null, payerId: null, sourceExcerpt: hundredWanText
    }, context(hundredWanText, "run-00000000-0000-0000-0000-000000000073"));
    assert.equal(hundredWan.result.status, "ok");
    assert.equal(hundredWan.result.fact.value, "1000000");
  });
});

test("annual travel budget preserves its yearly budget meaning and unstated currency", async () => {
  await withTemporaryStore("conversation-annual-budget-", async ({ directory, store, catalog }) => {
    const text = "每年預留72,000作家庭旅遊預算";
    const saved = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_annual_travel_budget",
      subjectId: null,
      financialItemId: null,
      value: "72000",
      unit: "currency_amount",
      currency: null,
      cadence: "yearly",
      certainty: "confirmed",
      temporalBasis: "current-state",
      validFrom: null,
      validTo: null,
      ownerId: null,
      payerId: null,
      sourceExcerpt: text
    }, context(text, "run-00000000-0000-0000-0000-000000000015"));

    assert.equal(saved.result.type, "financial-fact-save");
    assert.equal(saved.result.status, "ok");
    assert.equal(saved.result.fact.fieldId, "as_is_annual_travel_budget");
    assert.equal(saved.result.fact.value, "72000");
    assert.equal(saved.result.fact.currency, null);
    assert.equal(saved.result.fact.cadence, "yearly");
    assert.equal(saved.result.fact.unit, "currency_amount");

    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.plan.revisionNumber, 1);
    assert.equal(snapshot.planning.financialFacts.filter((fact) => fact.status === "saved").length, 1);
    assert.equal((snapshot.planning.monthlyCashflowRecords ?? []).length, 0,
      "a yearly budget does not enter the monthly budget/actual calculator");
    const reloaded = await createLocalStore(directory);
    const reloadedFact = (await reloaded.getSnapshot()).planning.financialFacts.find((fact) => fact.status === "saved");
    assert.equal(reloadedFact.fieldId, "as_is_annual_travel_budget");
    assert.equal(reloadedFact.value, "72000");
    assert.equal(reloadedFact.currency, null);
    assert.equal(reloadedFact.cadence, "yearly");
  });
});

test("an uncategorized monthly amount phrased as ordinary spending saves as a FinancialFact", async () => {
  await withTemporaryStore("conversation-monthly-spending-total-", async ({ store, catalog }) => {
    const text = "我每月大概花 20,000。";
    const saved = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_monthly_expenses_total",
      subjectId: null,
      financialItemId: null,
      value: "20000",
      unit: "currency_amount",
      currency: null,
      cadence: "monthly",
      certainty: "estimate",
      temporalBasis: "current-state",
      validFrom: null,
      validTo: null,
      ownerId: null,
      payerId: null,
      sourceExcerpt: text
    }, context(text, "run-00000000-0000-0000-0000-000000000032"));

    assert.equal(saved.result.type, "financial-fact-save");
    assert.equal(saved.result.status, "ok");
    assert.equal(saved.result.fact.fieldId, "as_is_monthly_expenses_total");
    assert.equal(saved.result.fact.value, "20000");
    assert.equal(saved.result.fact.currency, null);
    assert.equal(saved.result.fact.cadence, "monthly");
    assert.equal((await store.getSnapshot()).planning.financialFacts.filter((fact) => fact.status === "saved").length, 1);
  });
});

test("a repeated amount in a purpose answer updates the saved total's currency without duplication", async () => {
  await withTemporaryStore("conversation-monthly-total-clarify-currency-", async ({ store, catalog }) => {
    const original = "我每月大概花 20,000。";
    const initial = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_monthly_expenses_total", subjectId: null, financialItemId: null, value: "20000",
      unit: "currency_amount", currency: null, cadence: "monthly", certainty: "estimate",
      temporalBasis: "current-state", validFrom: null, validTo: null, ownerId: null, payerId: null,
      sourceExcerpt: original
    }, context(original, "run-00000000-0000-0000-0000-000000000033"));
    assert.equal(initial.result.status, "ok");

    const answer = "20,000 是港幣每月支出預算總額。";
    const updated = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_monthly_expenses_total", subjectId: null, financialItemId: null, value: "20000",
      unit: "currency_amount", currency: "HKD", cadence: "monthly", certainty: "confirmed",
      temporalBasis: "current-state", validFrom: null, validTo: null, ownerId: null, payerId: null,
      sourceExcerpt: answer
    }, {
      ...context(answer, "run-00000000-0000-0000-0000-000000000034"),
      history: [
        { role: "user", content: original },
        { role: "assistant", content: "已記錄：每月開支總額（未分類）：20,000。這筆每月總額是目前／平常的實際開支，還是你打算設定的預算？" }
      ]
    });

    assert.equal(updated.result.status, "ok");
    const saved = (await store.getSnapshot()).planning.financialFacts.filter((fact) => fact.status === "saved");
    assert.equal(saved.length, 1);
    assert.equal(saved[0].fieldId, "as_is_monthly_expenses_total");
    assert.equal(saved[0].value, "20000");
    assert.equal(saved[0].currency, "HKD");
    assert.equal(saved[0].cadence, "monthly");
  });
});

test("a broad currency clarification updates the same annual travel fact from its original source", async () => {
  await withTemporaryStore("conversation-annual-budget-currency-clarification-", async ({ store, catalog }) => {
    const source = "每年預留72,000作家庭旅遊預算";
    const initial = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_annual_travel_budget", subjectId: null, financialItemId: null, value: "72000",
      unit: "currency_amount", currency: null, cadence: "yearly", certainty: "confirmed",
      temporalBasis: "current-state", validFrom: null, validTo: null, ownerId: null, payerId: null,
      sourceExcerpt: source
    }, context(source, "run-00000000-0000-0000-0000-000000000016"));
    assert.equal(initial.result.fact.currency, null);

    const answer = "是，全部都是港幣。";
    const history = [
      { role: "user", content: source },
      { role: "assistant", content: "你列出的所有金額都是港幣嗎？" }
    ];
    const updated = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_annual_travel_budget", subjectId: null, financialItemId: null, value: "72000",
      unit: "currency_amount", currency: "HKD", cadence: "yearly", certainty: "confirmed",
      temporalBasis: "current-state", validFrom: null, validTo: null, ownerId: null, payerId: null,
      sourceExcerpt: source, currencyClarificationExcerpt: "全部都是港幣"
    }, {
      ...context(answer, "run-00000000-0000-0000-0000-000000000017"), history
    });

    assert.equal(updated.result.fact.value, "72000");
    assert.equal(updated.result.fact.currency, "HKD");
    assert.equal(updated.result.fact.cadence, "yearly");
    const records = (await store.getSnapshot()).planning.financialFacts;
    assert.equal(records.filter((fact) => fact.status === "saved").length, 1);
    assert.ok(records.some((fact) => fact.status === "superseded" && fact.currency === null));
  });
});

test("a successful direct save returns its receipt after an advisor follow-up failure", async () => {
  await withTemporaryStore("conversation-save-followup-failure-", async ({ store, catalog }) => {
    let calls = 0;
    const text = "本人每月月薪 HKD 55,000";
    const model = {
      providerMode: "synthetic-failure-test",
      async complete({ phase, recoveryInstruction }) {
        calls += 1;
        if (phase === "save_current_state_financial_facts") {
          return {
            type: "tool_call",
            name: "financial_facts.prepare_batch",
            arguments: {
              facts: [{
                fieldId: "as_is_monthly_income_self",
                subjectId: null,
                financialItemId: null,
                value: "5500000",
                unit: "minor_currency_unit",
                currency: "HKD",
                cadence: "monthly",
                temporalBasis: "current-state",
                validFrom: null,
                validTo: null,
                ownerId: null,
                payerId: null,
                sourceExcerpt: text
              }]
            }
          };
        }
        if (calls === 3) {
          assert.equal(phase, "resume_interrupted_tool_run");
          assert.match(recoveryInstruction, /Do not repeat successful writes/u);
        }
        throw new Error("SYNTHETIC_FOLLOWUP_FAILURE");
      }
    };
    const events = [];
    const runtime = createAdvisorRuntime({ model, catalog });
    const result = await runtime.startIntent(text, {
      ...context(text, "run-00000000-0000-0000-0000-000000000011"),
      onEvent: (event) => events.push(event)
    });

    const saved = await store.getSnapshot();
    assert.equal(calls, 3, "one bounded continuation is attempted before returning the saved receipt");
    assert.match(result.final.text, /本人每月收入：55,000 HKD/u);
    assert.match(result.final.text, /後續整理回覆未完成/u);
    assert.equal(events.at(-1)?.type, "final");
    assert.equal(saved.planning.financialFacts[0].value, "5500000");
    assert.equal(saved.planning.receipts.length, 1);
    assert.deepEqual(events.find((event) => event.type === "financial-fact-save"), {
      type: "financial-fact-save",
      status: "saved",
      receiptIds: [saved.planning.receipts[0].receiptId],
      revisionId: saved.plan.activeRevisionId,
      fields: [{
        factId: saved.planning.financialFacts[0].factId,
        fieldId: "as_is_monthly_income_self"
      }]
    });
  });
});

test("an explicit correction supersedes the old value; third-party and ambiguous income are not saved", async () => {
  await withTemporaryStore("conversation-facts-correction-", async ({ directory, store, catalog }) => {
    const runtime = createAdvisorRuntime({ model: new SyntheticAdvisorModel(), catalog });
    const firstText = "我們家庭每月實收收入為 HKD 55,000";
    const first = await runtime.startIntent(firstText, context(firstText, "run-00000000-0000-0000-0000-000000000001"));
    assert.equal(first.financialFactSave.status, "ok");

    const correctionText = "更正：我們家庭每月實收收入為 HKD 60,000";
    const correction = await runtime.startIntent(correctionText, context(correctionText, "run-00000000-0000-0000-0000-000000000002"));
    assert.equal(correction.financialFactSave.status, "ok");
    const afterCorrection = await store.getSnapshot();
    assert.equal(afterCorrection.plan.revisionNumber, 2);
    assert.equal(afterCorrection.planning.financialFacts.filter((fact) => fact.status === "saved").length, 1);
    assert.equal(afterCorrection.planning.financialFacts.find((fact) => fact.status === "saved").value, "6000000");
    assert.equal(afterCorrection.planning.financialFacts.find((fact) => fact.status === "superseded").value, "5500000");

    const thirdPartyText = "我朋友的家庭每月實收收入為 HKD 60,000";
    const thirdParty = await runtime.startIntent(thirdPartyText, context(thirdPartyText, "run-00000000-0000-0000-0000-000000000005"));
    assert.equal(thirdParty.financialFactSave, null);
    assert.equal((await store.getSnapshot()).plan.revisionNumber, 2);

    const ambiguousText = "我的月薪是 HKD 50,000";
    const ambiguous = await runtime.startIntent(ambiguousText, context(ambiguousText, "run-00000000-0000-0000-0000-000000000006"));
    assert.equal(ambiguous.financialFactSave, null);
    assert.match(ambiguous.final.text, /個人收入還是家庭合計/u);

    const reopened = await createLocalStore(directory);
    const reloaded = await reopened.getSnapshot();
    assert.equal(reloaded.planning.financialFacts.find((fact) => fact.status === "saved").value, "6000000");
  });
});
