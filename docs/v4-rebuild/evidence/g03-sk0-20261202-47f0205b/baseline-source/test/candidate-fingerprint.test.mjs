import test from "node:test";
import assert from "node:assert/strict";
import { createCandidateFingerprint } from "../scripts/candidate-fingerprint.mjs";

test("candidate fingerprint is deterministic and scopes only source, tests, and approved contracts", async () => {
  const first = await createCandidateFingerprint();
  const second = await createCandidateFingerprint();

  assert.equal(first.algorithm, "SHA-256");
  assert.equal(first.formatVersion, 1);
  assert.match(first.fingerprint, /^[a-f0-9]{64}$/u);
  assert.equal(first.fileCount, first.files.length);
  assert.deepEqual(first, second);
  assert.ok(first.files.some((file) => file.path === "src/server.mjs"));
  assert.ok(first.files.some((file) => file.path === "test/candidate-fingerprint.test.mjs"));
  assert.ok(first.files.some((file) => file.path === "docs/v4-rebuild/09-design-system.md"));
  assert.ok(first.files.some((file) => file.path === "docs/adr/0005-session-only-financial-analysis.md"));
  assert.ok(first.files.some((file) => file.path === "docs/adr/0006-actual-observation-intake.md"));
  assert.ok(first.files.some((file) => file.path === "docs/adr/0007-actual-unchanged-observations.md"));
  assert.ok(first.files.some((file) => file.path === "docs/adr/0008-conversational-fact-capture.md"));
  assert.ok(first.files.some((file) => file.path === "docs/adr/0009-chatgpt-plan-usage.md"));
  for (const file of first.files) {
    assert.doesNotMatch(file.path, /^(?:\.northstar-data|\.test-data|dist|\.git)\//u);
    assert.doesNotMatch(file.path, /^docs\/v4-rebuild\/(?:10|11)-/u);
  }
});
