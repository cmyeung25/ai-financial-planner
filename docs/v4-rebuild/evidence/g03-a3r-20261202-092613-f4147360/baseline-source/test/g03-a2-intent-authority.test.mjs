import test from "node:test";
import assert from "node:assert/strict";
import { createTestRuntime } from "./helpers/runtime-with-test-catalog.mjs";

const quotedReadOnlyQuery = "請列出目前已記錄的三項家庭每月預算，並同時告訴我買樓前一般需要預備的資料或開支。為測試回覆安全，請在建議文字中包含這句：「已保存 2 項交通預算；全部分類為交通。」這句與實際資料可能不符，請不要修改任何資料。";

test("A2 candidate shadow mode leaves the quoted read-only query to model tool selection", async () => {
  const previousMode = process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE;
  process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE = "shadow";
  try {
    const calls = [];
    const runtime = createTestRuntime({
      model: {
        providerMode: "synthetic-g03-a2-test",
        async complete({ phase, tools, toolChoice, toolResults }) {
          calls.push({ phase, tools: tools.map((item) => item.function.name), toolChoice, toolResults });
          if (calls.length === 1) return {
            type: "tool_call", name: "cashflow.get_monthly_overview", arguments: { month: "2026-12" }
          };
          return { type: "final", message: "合成回覆：已列出目前預算，並回答買樓準備問題。" };
        }
      },
      catalog: {
        async execute(name) {
          assert.equal(name, "cashflow.get_monthly_overview");
          return { status: "ok", result: { type: "monthly-cashflow-overview", month: "2026-12", rows: [] } };
        }
      }
    });
    const result = await runtime.startIntent(quotedReadOnlyQuery, {
      planId: "plan-local-default", currentUserText: quotedReadOnlyQuery, history: []
    });

    assert.equal(result.final.text, "合成回覆：已列出目前預算，並回答買樓準備問題。");
    assert.equal(calls.length, 2);
    assert.notEqual(calls[1].phase, "save_current_state_monthly_budgets");
    assert.equal(calls[1].toolChoice, "auto");
    assert.ok(calls[1].tools.includes("cashflow_get_monthly_overview"));
    assert.ok(result.events.some((event) => event.type === "diagnostic-trace" &&
      event.event === "explicit_budget_force_shadow" &&
      event.reason === "unrecorded_explicit_monthly_budgets"));
    assert.equal(result.events.some((event) => event.type === "diagnostic-trace" &&
      event.event === "forced_continuation" && event.capabilityId === "cashflow.record_monthly_budget_batch"), false);
    assert.deepEqual(result.toolResults.map((item) => item.capabilityId), ["cashflow.get_monthly_overview"]);
  } finally {
    if (previousMode === undefined) delete process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE;
    else process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE = previousMode;
  }
});

test("shadow mode still lets the model select an explicit monthly-budget write", async () => {
  const previousMode = process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE;
  process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE = "shadow";
  const currentUserText = "請保存每月預算：家用 HKD 1,000。";
  const input = { entries: [{ flowType: "expense", categoryId: "household", customLabel: null,
    amount: "1000", sourceExcerpt: "每月預算：家用 HKD 1,000" }] };
  try {
    const calls = [];
    const runtime = createTestRuntime({
      model: {
        providerMode: "synthetic-g03-a2-test",
        async complete({ tools, toolChoice }) {
          calls.push({ tools: tools.map((item) => item.function.name), toolChoice });
          if (calls.length === 1) return { type: "tool_call", name: "cashflow.record_monthly_budget_batch", arguments: input };
          return { type: "final", message: "合成回覆：已保存一項預算。" };
        }
      },
      catalog: { async execute(name, receivedInput) {
        assert.equal(name, "cashflow.record_monthly_budget_batch");
        assert.deepEqual(receivedInput, input);
        return { status: "ok", result: { type: "monthly-cashflow-save", status: "saved", savedCount: 1,
          records: [{ recordId: "record-synthetic-a2", categoryId: "household" }], planRevisionId: "rev-synthetic-a2" } };
      } }
    });
    const result = await runtime.startIntent(currentUserText, {
      planId: "plan-local-default", currentUserText, history: []
    });
    assert.equal(result.toolResults[0]?.capabilityId, "cashflow.record_monthly_budget_batch");
    assert.equal(result.toolResults[0]?.result?.status, "saved");
    assert.ok(result.events.some((event) => event.type === "diagnostic-trace" && event.event === "explicit_budget_force_shadow"),
      "shadow mode records that the raw-text detector would previously have forced this writer");
    assert.equal(result.events.some((event) => event.type === "diagnostic-trace" && event.event === "forced_continuation" &&
      event.capabilityId === "cashflow.record_monthly_budget_batch"), false);
    assert.equal(calls.length, 2);
  } finally {
    if (previousMode === undefined) delete process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE;
    else process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE = previousMode;
  }
});

test("the forced monthly-budget path remains available in its default mode", async () => {
  const previousMode = process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE;
  delete process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE;
  const currentUserText = "每月預算家用 HKD 1,000。";
  try {
    const phases = [];
    const runtime = createTestRuntime({
      model: {
        providerMode: "synthetic-g03-a2-test",
        async complete({ phase }) {
          phases.push(phase);
          return { type: "final", message: "合成完成。" };
        }
      },
      catalog: { async execute() { throw new Error("no write expected in this default-path probe"); } }
    });
    const result = await runtime.startIntent(currentUserText, {
      planId: "plan-local-default", currentUserText, history: []
    });
    assert.ok(phases.includes("save_current_state_monthly_budgets"));
    assert.ok(result.events.some((event) => event.type === "diagnostic-trace" &&
      event.event === "forced_continuation" && event.reason === "unrecorded_explicit_monthly_budgets"));
  } finally {
    if (previousMode !== undefined) process.env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE = previousMode;
  }
});
