import assert from "node:assert/strict";
import test from "node:test";
import { normalizeMessage, phaseMessages } from "../src/advisor/local-model.mjs";

const coverage = {
  type: "budget-coverage",
  fields: [{ fieldId: "monthly_income", label: "家庭每月實收收入", status: "provided" }],
  actualCashObservations: { count: 0, status: "not_recorded" }
};
const revision = {
  type: "revision-summary",
  revision: { fields: [
    { fieldId: "monthly_income", status: "provided", amountCents: "9200000", certainty: "confirmed" },
    { fieldId: "monthly_commitments", status: "provided", amountCents: "3600000", certainty: "estimate" }
  ] }
};
const toolResults = [
  { capabilityId: "planning.get_coverage", result: coverage },
  { capabilityId: "plan.get_revision", result: revision }
];

test("saved-value verification can use a revision result even when coverage was also queried", () => {
  const response = normalizeMessage({
    content: "目前已保存的家庭收入是 HK$92,000，已確認；其他主要開支是 HK$36,000，保留為估算。"
  }, "explain_tool_result", {
    text: "請確認保存金額和估算標記。",
    toolResult: { result: revision },
    toolResults
  });
  assert.equal(response.type, "final");
  assert.match(response.message, /HK\$92,000/u);
  assert.match(response.message, /HK\$36,000/u);
  assert.doesNotMatch(response.message, /尚未提供/u);
});

test("revision fallback states the saved amount and certainty from the platform result", () => {
  const response = normalizeMessage({ content: "" }, "explain_tool_result", {
    text: "核對已保存的金額。",
    toolResult: { result: revision },
    toolResults
  });
  assert.match(response.message, /家庭每月收入（扣稅後）：HK\$92,000：已確認/u);
  assert.match(response.message, /其他主要開支（每月）：HK\$36,000：估算/u);
});

test("advisor prompt tells the model when saved values and estimate markers answer the question", () => {
  const messages = phaseMessages({
    phase: "explain_tool_result",
    text: "請核對金額是否保存為估算。",
    toolResult: { result: revision },
    toolResults: toolResults.map((item) => ({ name: item.capabilityId, value: { status: "ok", result: item.result } }))
  });
  assert.equal(messages.some((item) => item.role === "system" && item.content.includes("HK$92,000")), true);
  assert.equal(messages.some((item) => item.role === "system" && item.content.includes("answer with the exact values and certainty")), true);
});
