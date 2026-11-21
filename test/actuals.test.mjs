import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { CapabilityError, createCapabilityCatalog } from "../src/platform/capabilities.mjs";

const temporaryRoot = path.join(process.cwd(), ".test-data");

test("direct cash observation keeps unstated certainty unknown and persists it", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "actual-unknown-certainty-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const sourceExcerpt = "請記錄日常儲蓄戶口，2026-11-15 餘額港幣 128,000 元。";
    const context = {
      planId: "plan-local-default",
      runId: "run-synthetic-unknown-certainty",
      currentUserText: sourceExcerpt,
      idempotencyKey: "synthetic-unknown-certainty"
    };
    const input = {
      scopeId: "single_cash_account",
      accountLabel: "日常儲蓄",
      asOfDate: "2026-11-15",
      amount: "128000",
      certainty: "unknown",
      sourceExcerpt
    };

    await assert.rejects(catalog.execute("actuals.record_observation", {
      ...input, certainty: "confirmed"
    }, context), (error) => error instanceof CapabilityError && error.status === "invalid");

    const saved = await catalog.execute("actuals.record_observation", input, context);
    assert.equal(saved.result.status, "ok");
    assert.equal(saved.result.observation.certainty, "unknown");
    assert.equal(saved.result.observation.amountCents, "12800000");

    const reopened = await createLocalStore(directory);
    const snapshot = await reopened.getSnapshot();
    assert.equal(snapshot.actualObservations.length, 1);
    assert.equal(snapshot.actualObservations[0].certainty, "unknown");
    assert.equal(snapshot.plan.revisionNumber, 0, "a cash observation does not change the monthly plan");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("explicitly unstated certainty stays unknown even when the user mentions confirmed and estimate as choices", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "actual-unknown-choice-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const sourceExcerpt = "「日常儲蓄」呢個戶口，2026-11-15 餘額係港幣 128,000 元。金額狀態我暫時未有講係確定定估算。";
    const saved = await catalog.execute("actuals.record_observation", {
      scopeId: "single_cash_account",
      accountLabel: "日常儲蓄",
      asOfDate: "2026-11-15",
      amount: "128000",
      certainty: "unknown",
      sourceExcerpt
    }, {
      planId: "plan-local-default",
      runId: "run-synthetic-unknown-choice",
      currentUserText: "想記錄" + sourceExcerpt,
      idempotencyKey: "synthetic-unknown-choice"
    });
    assert.equal(saved.result.status, "ok");
    assert.equal(saved.result.observation.certainty, "unknown");
  } finally {
    const root = path.resolve(temporaryRoot) + path.sep;
    const resolved = path.resolve(directory);
    if (resolved.startsWith(root)) await rm(resolved, { recursive: true, force: true });
  }
});

test("actual corrections append provenance, reject stale branches, and leave Current unchanged", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "actual-correction-"));
  try {
    const store = await createLocalStore(directory);
    const original = await store.recordActualObservation({
      idempotencyKey: "synthetic-actual-1",
      observation: {
        type: "cash-balance-observation",
        scopeId: "single_cash_account",
        accountLabel: "Synthetic daily account",
        amountCents: "500000",
        currency: "HKD",
        asOfDate: "2026-10-17",
        certainty: "estimate",
        supersedesObservationId: null,
        source: "user_statement"
      }
    });
    assert.equal(original.status, "ok");
    assert.equal(original.observation.sourceLabel, "你在本機實際觀察表格提供");

    const correctionInput = {
      type: "cash-balance-observation",
      scopeId: "single_cash_account",
      accountLabel: "Synthetic daily account",
      amountCents: "520000",
      currency: "HKD",
      asOfDate: "2026-10-17",
      certainty: "confirmed",
      supersedesObservationId: original.observation.observationId,
      source: "user_statement"
    };
    const correction = await store.recordActualObservation({ idempotencyKey: "synthetic-actual-2", observation: correctionInput });
    assert.equal(correction.status, "ok");
    assert.equal(correction.observation.supersedesObservationId, original.observation.observationId);
    assert.equal(correction.observation.amountCents, "520000");
    assert.equal(correction.observation.accountLabel, "Synthetic daily account");

    const replay = await store.recordActualObservation({ idempotencyKey: "synthetic-actual-2", observation: correctionInput });
    assert.equal(replay.status, "ok");
    assert.equal(replay.replayed, true);
    assert.equal(replay.observation.observationId, correction.observation.observationId);

    const branch = await store.recordActualObservation({
      idempotencyKey: "synthetic-actual-stale-branch",
      observation: { ...correctionInput, amountCents: "510000" }
    });
    assert.equal(branch.status, "conflict");
    const wrongScope = await store.recordActualObservation({
      idempotencyKey: "synthetic-actual-wrong-scope",
      observation: { ...correctionInput, scopeId: "cash_on_hand", accountLabel: null }
    });
    assert.equal(wrongScope.status, "invalid");

    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.plan.revisionNumber, 0);
    assert.equal(snapshot.actualObservations.length, 2);
    assert.equal(snapshot.actualObservations[0].amountCents, "500000", "the original actual remains immutable");
    assert.equal(snapshot.actualObservations[1].supersedesObservationId, snapshot.actualObservations[0].observationId);
    const reopened = await createLocalStore(directory);
    const reopenedSnapshot = await reopened.getSnapshot();
    assert.equal(reopenedSnapshot.actualObservations.length, 2);
    assert.equal(reopenedSnapshot.actualObservations[1].observationId, correction.observation.observationId);
    assert.equal(reopenedSnapshot.plan.activeRevisionId, null, "Actuals do not create or update a Current revision");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("typed Actual capability only records unchanged from its latest source with the same amount and certainty", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "actual-unchanged-capability-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const unchangedIntent = "請記錄一筆現金戶口餘額未變";
    const emptyForm = await catalog.execute("canvas.present_actual_observation_form", { observationAction: "unchanged" }, {
      planId: "plan-local-default", runId: "run-synthetic-empty-unchanged", currentUserText: unchangedIntent
    });
    assert.equal(emptyForm.result.observationAction, "unchanged");
    assert.equal(emptyForm.result.available, false);
    assert.doesNotMatch(JSON.stringify(emptyForm.result), /Synthetic savings|8750/u,
      "form selection reports availability without disclosing local values to the harness");
    const initial = await store.recordActualObservation({
      idempotencyKey: "synthetic-unchanged-source",
      observation: {
        type: "cash-balance-observation", scopeId: "single_cash_account", accountLabel: "Synthetic savings",
        amountCents: "875050", currency: "HKD", asOfDate: "2026-10-17", certainty: "estimate",
        supersedesObservationId: null, source: "user_statement"
      }
    });
    const form = await catalog.execute("canvas.present_actual_observation_form", { observationAction: "unchanged" }, {
      planId: "plan-local-default", runId: "run-synthetic-available-unchanged", currentUserText: unchangedIntent
    });
    assert.equal(form.result.observationAction, "unchanged");
    assert.equal(form.result.available, true);
    assert.doesNotMatch(JSON.stringify(form.result), /Synthetic savings|8750/u,
      "available source values stay in the local Canvas read path");
    const sourceInput = {
      accountLabel: "Synthetic savings", amount: "8750.50", asOfDate: "2026-10-18", certainty: "estimate",
      scopeId: "single_cash_account", supersedesObservationId: initial.observation.observationId, unchanged: true
    };
    const context = { planId: "plan-local-default", runId: "run-synthetic-unchanged", userConfirmed: true, idempotencyKey: "synthetic-unchanged-write" };
    await assert.rejects(catalog.execute("actuals.record_observation", { ...sourceInput, amount: "8751" }, context),
      (error) => error instanceof CapabilityError && error.status === "invalid");
    await assert.rejects(catalog.execute("actuals.record_observation", { ...sourceInput, certainty: "confirmed" }, context),
      (error) => error instanceof CapabilityError && error.status === "invalid");
    await assert.rejects(catalog.execute("actuals.record_observation", { ...sourceInput, asOfDate: "2026-10-17" }, context),
      (error) => error instanceof CapabilityError && error.status === "invalid");

    const saved = await catalog.execute("actuals.record_observation", sourceInput, context);
    assert.equal(saved.result.observation.observationKind, "unchanged");
    assert.equal(saved.result.observation.amountCents, "875050");
    assert.equal(saved.result.observation.certainty, "estimate");
    assert.equal(saved.result.observation.supersedesObservationId, initial.observation.observationId);
    await assert.rejects(catalog.execute("actuals.record_observation", {
      ...sourceInput, asOfDate: "2026-10-19"
    }, { ...context, runId: "run-synthetic-stale-unchanged", idempotencyKey: "synthetic-stale-unchanged" }),
    (error) => error instanceof CapabilityError && error.status === "conflict");
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.actualObservations.length, 2);
    assert.equal(snapshot.actualObservations[1].observationKind, "unchanged");
    assert.equal(snapshot.plan.revisionNumber, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
