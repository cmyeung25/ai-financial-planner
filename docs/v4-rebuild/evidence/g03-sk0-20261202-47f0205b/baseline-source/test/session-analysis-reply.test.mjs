import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMessage } from "../src/advisor/local-model.mjs";

test("a completed session-only analysis clearly separates a visible result from saving it to the plan", () => {
  const response = normalizeMessage({ content: "計算完成。" }, "explain_analysis", {
    toolResult: { result: {
      type: "session-only-financial-analysis",
      persisted: false,
      evidence: {
        coverage: "complete_for_metric",
        current: { valueCents: "3000000" },
        proposed: { valueCents: "2100000" }
      }
    } }
  });

  assert.match(response.message, /這次計算已完成/u);
  assert.match(response.message, /結果已顯示在資料區/u);
  assert.match(response.message, /沒有記錄到計劃/u);
  assert.doesNotMatch(response.message, /沒有保存.*試算結果/u);
});
