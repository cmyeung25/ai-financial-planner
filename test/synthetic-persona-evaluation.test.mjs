import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SyntheticAdvisorModel, createAdvisorRuntime } from "../src/advisor/runtime.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";

const scenarios = [
  {
    name: "asks what information is missing",
    text: "我還差哪些資料？",
    expectedTool: "planning.get_coverage",
    verify(result, snapshot) {
      assert.equal(result.budgetCoverage?.type, "budget-coverage");
      assert.equal(result.budgetCoverage?.counts?.requiredNotProvided, 4);
      assert.equal(snapshot.plan.revisionNumber, 0);
      assert.match(result.final.text, /資料|記錄/u);
    }
  },
  {
    name: "shares a clear synthetic family budget",
    text: "請幫我記低：我哋家庭每月實收收入港幣 72,000 元，目前每月租金港幣 18,000 元，每月其他主要開支港幣 15,000 元。",
    expectedTool: "financial_facts.prepare_batch",
    verify(result, snapshot) {
      assert.equal(result.financialFactSave?.type, "financial-fact-batch-save");
      assert.deepEqual(snapshot.planning.financialFacts.filter((fact) => fact.status === "saved").map((fact) => fact.fieldId).sort(),
        ["current_rent", "monthly_commitments", "monthly_income"]);
      assert.equal(snapshot.plan.revisionNumber, 1);
      assert.match(result.final.text, /記|已/u);
    }
  },
  {
    name: "gives ambiguous personal income",
    text: "請幫我記下我的月薪港幣 72,000 元。",
    expectedTool: null,
    verify(result, snapshot) {
      assert.equal(snapshot.plan.revisionNumber, 0);
      assert.match(result.final.text, /家庭|收入/u);
    }
  },
  {
    name: "asks to record a synthetic child relationship",
    text: "請記錄我有一個兒子。",
    expectedTool: "household.save_member_from_conversation",
    verify(result, snapshot) {
      assert.equal(result.householdMemberSave?.status, "saved");
      assert.equal(snapshot.members.length, 1);
      assert.equal(snapshot.plan.revisionNumber, 1);
    }
  },
  {
    name: "asks to plan a move with a synthetic target rent",
    text: "我想整理搬屋後每月開支，目標每月新租金港幣 25,000 元。",
    expectedTool: "canvas.present_intake_form",
    verify(result, snapshot) {
      assert.equal(result.form?.formId, "family-budget-v2");
      assert.equal(result.prefill?.target_rent?.amountCents, "2500000");
      assert.equal(snapshot.plan.revisionNumber, 0);
      assert.match(result.final.text, /資料|租金|表格/u);
    }
  }
];

test("synthetic persona evaluation covers questions, writes, ambiguity, and missing analysis data", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "northstar-synthetic-personas-"));
  try {
    for (const scenario of scenarios) {
      await t.test(scenario.name, async (subtest) => {
        const directory = path.join(root, String(scenarios.indexOf(scenario)));
        const store = await createLocalStore(directory);
        const catalog = createCapabilityCatalog({
          store,
          getCandidate: () => null,
          getScenarioCandidate: () => null,
          getActualCandidate: () => null
        });
        const runtime = createAdvisorRuntime({ model: new SyntheticAdvisorModel(), catalog });
        const result = await runtime.startIntent(scenario.text, {
          planId: "plan-local-default",
          currentUserText: scenario.text,
          history: []
        });
        const snapshot = await store.getSnapshot();
        const selectedTools = (result.toolResults ?? []).map((item) => item.capabilityId);
        if (scenario.expectedTool) assert.ok(selectedTools.includes(scenario.expectedTool), selectedTools.join(", "));
        else assert.deepEqual(selectedTools, []);
        scenario.verify(result, snapshot);
        subtest.diagnostic(JSON.stringify({
          selectedTools,
          finalReply: result.final.text,
          revisionNumber: snapshot.plan.revisionNumber,
          savedFactIds: Object.keys(snapshot.facts ?? {}),
          memberCount: snapshot.members.length
        }));
      });
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
