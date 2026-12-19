import test from "node:test";
import assert from "node:assert/strict";
import { harnessMinimalContextEnabled, harnessReliabilityV1Enabled } from "../src/platform/harness-reliability-feature.mjs";
import { measurePromptContext } from "../src/advisor/local-model.mjs";

test("G03-H1 harness flags require exact opt-in and default off", () => {
  assert.equal(harnessReliabilityV1Enabled({}), false);
  assert.equal(harnessReliabilityV1Enabled({ NORTHSTAR_HARNESS_RELIABILITY_V1: "true" }), false);
  assert.equal(harnessReliabilityV1Enabled({ NORTHSTAR_HARNESS_RELIABILITY_V1: "1" }), true);
  assert.equal(harnessMinimalContextEnabled({}), false);
  assert.equal(harnessMinimalContextEnabled({ NORTHSTAR_HARNESS_MINIMAL_CONTEXT: "1" }), true);
});

test("prompt metrics report bounded component sizes without retaining prompt text", () => {
  const metrics = measurePromptContext({
    messages: [
      { role: "system", content: "safe system instruction" },
      { role: "user", content: "prior synthetic user turn" },
      { role: "assistant", content: "prior synthetic assistant turn" },
      { role: "user", content: "current synthetic request" },
      { role: "system", content: "Results from tools already used in this turn: [{\"type\":\"safe\"}]" }
    ],
    tools: [{ type: "function", function: { name: "synthetic_tool", parameters: { type: "object" } } }],
    toolDirectory: [{ id: "synthetic_tool", availableInThisRun: true }],
    requestBody: { model: "synthetic", messages: [], tools: [] }
  });
  assert.equal(metrics.unit, "utf8_bytes");
  assert.equal(metrics.providerTokenizerTokens, "unavailable");
  assert.equal(metrics.historyMessages, 2);
  assert.ok(metrics.historyBytes > 0);
  assert.ok(metrics.currentMessageBytes > 0);
  assert.ok(metrics.toolResultContextBytes > 0);
  assert.equal(metrics.directoryEntryCount, 1);
  assert.equal(metrics.visibleToolCount, 1);
  assert.ok(metrics.serializedRequestBytes > 0);
  assert.equal(JSON.stringify(metrics).includes("current synthetic request"), false);
});
