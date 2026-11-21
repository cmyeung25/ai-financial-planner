import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { compareSessionAnalysisTargets } from "../src/domain/session-analysis-comparison.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createAdvisorRuntime } from "../src/advisor/runtime.mjs";
import { normalizeMessage } from "../src/advisor/local-model.mjs";

const temporaryRoot = path.join(process.cwd(), ".test-data");

test("session-analysis target comparison deterministically returns the savings margin and one-time cost equivalent", () => {
  const result = compareSessionAnalysisTargets({
    monthlyBalanceCents: "2100000",
    oneTimeCostCents: "6000000",
    monthlySavingsTargetCents: "2000000"
  });

  assert.equal(result.type, "session-analysis-comparison");
  assert.equal(result.calculationPolicyId, "session-analysis-comparison-v1");
  assert.equal(result.monthlySavingsDifferenceCents, "100000");
  assert.equal(result.monthlySavingsTargetStatus, "above");
  assert.equal(result.equivalentMonths, "2.9");
  assert.equal(result.persisted, false);
});

test("session-analysis comparison does not report positive months when the monthly balance is zero or negative", () => {
  assert.equal(compareSessionAnalysisTargets({
    monthlyBalanceCents: "0",
    oneTimeCostCents: "6000000"
  }).equivalentMonths, null);
  const negative = compareSessionAnalysisTargets({
    monthlyBalanceCents: "-500000",
    oneTimeCostCents: "6000000",
    monthlySavingsTargetCents: "2000000"
  });
  assert.equal(negative.equivalentMonths, null);
  assert.equal(negative.monthlySavingsDifferenceCents, "-2500000");
  assert.equal(negative.monthlySavingsTargetStatus, "below");
});

test("session comparison replies use the typed margins, label the ratio, and say the result was not saved", () => {
  const response = normalizeMessage({ content: "我已計算。" }, "explain_session_analysis_comparison", {
    toolResult: { result: {
      type: "session-analysis-comparison",
      persisted: false,
      monthlyBalanceCents: "2100000",
      oneTimeCostCents: "6000000",
      equivalentMonths: "2.9",
      monthlySavingsTargetCents: "2000000",
      monthlySavingsDifferenceCents: "100000",
      monthlySavingsTargetStatus: "above"
    } }
  });
  assert.match(response.message, /約相當於 2\.9 個月/u);
  assert.match(response.message, /比每月儲蓄目標多 HK\$1,000/u);
  assert.match(response.message, /不代表你有足夠可用現金/u);
  assert.match(response.message, /沒有記錄到計劃/u);
});

test("the comparison capability checks exact user sources and leaves the plan unchanged", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "session-analysis-comparison-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const currentUserText = "一次性搬屋費我估計約港幣 60,000 元；這筆不是每月開支。";
    const savingsGoalText = "我每月至少留港幣 20,000 元作儲蓄同緊急預備。";
    const saved = await catalog.execute("finance.compare_session_analysis_targets", {
      oneTimeCost: { amount: "60000", sourceExcerpt: "一次性搬屋費我估計約港幣 60,000 元" },
      monthlySavingsTarget: { amount: "20000", sourceExcerpt: "我每月至少留港幣 20,000 元作儲蓄同緊急預備" }
    }, {
      planId: "plan-local-default",
      runId: "run-session-analysis-comparison",
      currentUserText,
      history: [{ role: "user", content: savingsGoalText }],
      recentSessionAnalysis: {
        type: "session-only-financial-analysis",
        persisted: false,
        evidence: {
          coverage: "complete_for_metric",
          current: { valueCents: "3000000" },
          proposed: { valueCents: "2100000" }
        }
      }
    });
    assert.equal(saved.result.equivalentMonths, "2.9");
    assert.equal(saved.result.monthlySavingsDifferenceCents, "100000");
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.plan.revisionNumber, 0);
    assert.deepEqual(snapshot.facts, {});

    await assert.rejects(catalog.execute("finance.compare_session_analysis_targets", {
      oneTimeCost: { amount: "60000", sourceExcerpt: "一次性搬屋費港幣 60,000 元" },
      monthlySavingsTarget: null
    }, {
      planId: "plan-local-default",
      runId: "run-session-analysis-comparison-invalid-source",
      currentUserText,
      recentSessionAnalysis: {
        type: "session-only-financial-analysis",
        persisted: false,
        evidence: { coverage: "complete_for_metric", proposed: { valueCents: "2100000" } }
      }
    }), /原句中核對/u);
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});

test("the LLM receives the session comparison tool only after a complete temporary analysis exists", async () => {
  const catalog = createCapabilityCatalog({ store: {} });
  let selected = false;
  catalog.execute = async (name, input) => {
    selected = name === "finance.compare_session_analysis_targets";
    assert.deepEqual(input, { oneTimeCost: null, monthlySavingsTarget: { amount: "20000", sourceExcerpt: "每月至少留港幣 20,000 元作儲蓄" } });
    return { status: "ok", result: { type: "session-analysis-comparison", monthlyBalanceCents: "2100000" } };
  };
  const model = {
    providerMode: "comparison-tool-availability-test",
    async complete({ phase, text, tools, toolResult }) {
      if (phase === "understand_intent") {
        const available = tools.some((tool) => tool.function.name === "finance_compare_session_analysis_targets");
        assert.equal(available, text === "比較目標。");
        if (!available) return { type: "final", message: "目前沒有可用的本次試算結果。" };
        return {
          type: "tool_call",
          name: "finance.compare_session_analysis_targets",
          arguments: { oneTimeCost: null, monthlySavingsTarget: { amount: "20000", sourceExcerpt: "每月至少留港幣 20,000 元作儲蓄" } }
        };
      }
      assert.equal(phase, "explain_session_analysis_comparison");
      assert.equal(toolResult.result.type, "session-analysis-comparison");
      return { type: "final", message: "已按平台比較結果回答。" };
    }
  };
  const runtime = createAdvisorRuntime({ model, catalog });
  const analysis = {
    type: "session-only-financial-analysis",
    persisted: false,
    evidence: { coverage: "complete_for_metric", proposed: { valueCents: "2100000" } }
  };

  const unavailable = await runtime.startIntent("每月至少留港幣 20,000 元作儲蓄。", {
    planId: "plan-local-default", currentUserText: "每月至少留港幣 20,000 元作儲蓄。", history: []
  });
  assert.equal(unavailable.toolResults.length, 0);
  assert.equal(selected, false);

  await runtime.startIntent("比較目標。", {
    planId: "plan-local-default",
    currentUserText: "比較目標。",
    history: [{ role: "user", content: "每月至少留港幣 20,000 元作儲蓄" }],
    recentSessionAnalysis: analysis
  });
  assert.equal(selected, true);
});
