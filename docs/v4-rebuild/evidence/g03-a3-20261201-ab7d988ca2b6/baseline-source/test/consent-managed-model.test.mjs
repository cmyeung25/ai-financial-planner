import test from "node:test";
import assert from "node:assert/strict";
import { createConsentManagedModel } from "../src/advisor/consent-managed-model.mjs";

test("local model requires session consent and withdrawal aborts an active inference", async () => {
  let calls = 0;
  const model = createConsentManagedModel({
    providerMode: "local-openai-compatible",
    async complete({ signal }) {
      calls += 1;
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
    }
  });

  assert.equal(model.consentRequired, true);
  assert.equal(model.consentGranted, false);
  await assert.rejects(model.complete({ phase: "understand_intent" }), /明確同意/u);
  assert.equal(calls, 0, "the model must not be called before consent");

  model.setConsent(true);
  const pending = model.complete({ phase: "understand_intent" });
  await new Promise((resolve) => setImmediate(resolve));
  model.setConsent(false);
  await assert.rejects(pending, /同意已撤回/u);
  assert.equal(model.consentGranted, false);

  model.setConsent(true);
  assert.equal(model.consentGranted, true, "consent can be granted again for the current session");
});

test("synthetic advisor requires no model-transmission consent", async () => {
  const model = createConsentManagedModel({
    providerMode: "synthetic-local-fixture",
    async complete() { return { type: "final", message: "離線回覆" }; }
  });

  assert.equal(model.consentRequired, false);
  assert.equal(model.consentGranted, false);
  assert.deepEqual(await model.complete({ phase: "understand_intent" }), { type: "final", message: "離線回覆" });
});

test("a late model response is ignored after withdrawal even if the adapter ignores abort", async () => {
  let resolveResponse;
  const model = createConsentManagedModel({
    providerMode: "local-openai-compatible",
    async complete() {
      return new Promise((resolve) => { resolveResponse = resolve; });
    }
  });

  model.setConsent(true);
  const pending = model.complete({ phase: "understand_intent" });
  await new Promise((resolve) => setImmediate(resolve));
  model.setConsent(false);
  resolveResponse({ type: "tool_call", name: "canvas.present_intake_form", arguments: {} });
  await assert.rejects(pending, /已忽略尚未完成/u);
});
