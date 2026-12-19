import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalStore, STORE_SCHEMA } from "../src/persistence/local-store.mjs";
import { projectMonthlyCashflow } from "../src/domain/cashflow.mjs";
import { buildUnapprovedCapitalProjection } from "../src/domain/capital-projection.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporaryRoot = path.join(rootDirectory, ".test-data");

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function backupDigest(value) {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

test("confirmed Goal revisions link atomically to the sole open review containing their source conversation", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-store-goal-review-link-"));
  const conversationId = "conversation-synthetic-goal-review";
  try {
    const store = await createLocalStore(directory);
    const review = await store.startReviewSession({ kind: "initial_planning", conversationId,
      idempotencyKey: "review-goal-link", payloadHash: "a".repeat(64) });
    assert.equal(review.status, "ok");

    const created = await store.createGoal({
      input: { description: "了解置業安排", category: "housing", priority: null, targetPeriod: null, financialTarget: null },
      expectedRevisionId: null, idempotencyKey: "goal-review-create", payloadHash: "b".repeat(64), conversationId
    });
    assert.equal(created.status, "ok");
    let snapshot = await store.getSnapshot();
    assert.deepEqual(snapshot.planning.reviewSessions[0].goalRevisionRefs, [
      { goalId: created.goal.goalId, goalRevisionId: created.goalRevision.goalRevisionId }
    ]);

    const revised = await store.reviseGoal({
      goalId: created.goal.goalId,
      expectedGoalRevisionId: created.goalRevision.goalRevisionId,
      input: { description: "了解置業和首期安排", category: "housing", status: "active", priority: null,
        targetPeriod: null, financialTarget: null, relatedPersonIds: [], dependsOnGoalIds: [] },
      idempotencyKey: "goal-review-revise", payloadHash: "c".repeat(64), conversationId
    });
    assert.equal(revised.status, "ok");
    snapshot = await store.getSnapshot();
    assert.deepEqual(snapshot.planning.reviewSessions[0].goalRevisionRefs, [
      { goalId: created.goal.goalId, goalRevisionId: created.goalRevision.goalRevisionId },
      { goalId: created.goal.goalId, goalRevisionId: revised.goalRevision.goalRevisionId }
    ]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("Goal revisions do not guess when multiple open reviews share the source conversation", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-store-goal-review-ambiguous-"));
  const conversationId = "conversation-synthetic-ambiguous-goal";
  try {
    const store = await createLocalStore(directory);
    for (const [index, kind] of ["initial_planning", "periodic_review"].entries()) {
      const started = await store.startReviewSession({ kind, conversationId,
        idempotencyKey: "ambiguous-review-" + index, payloadHash: String(index).repeat(64) });
      assert.equal(started.status, "ok");
    }
    const created = await store.createGoal({
      input: { description: "了解現況", category: "other", priority: null, targetPeriod: null, financialTarget: null },
      expectedRevisionId: null, idempotencyKey: "ambiguous-goal-create", payloadHash: "d".repeat(64), conversationId
    });
    assert.equal(created.status, "ok");
    const snapshot = await store.getSnapshot();
    assert.deepEqual(snapshot.planning.reviewSessions.map((item) => item.goalRevisionRefs), [[], []]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("saved ProjectionRuns link atomically to one matching review and skip ambiguous reviews", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-store-projection-review-link-"));
  try {
    const store = await createLocalStore(directory);
    const base = await store.commitBudget({ candidateId: "projection-review-base", payloadHash: "e".repeat(64),
      expectedRevisionId: null, values: [{ fieldId: "monthly_income", amountCents: "1", certainty: "confirmed",
        sourceRef: "session-turn:projection-review-base", sourceLabel: "你在對話中提供" }] });
    assert.equal(base.status, "ok");

    const startReview = async (kind, conversationId, idempotencyKey) => {
      const started = await store.startReviewSession({ kind, conversationId, idempotencyKey, payloadHash: idempotencyKey.padEnd(64, "f") });
      assert.equal(started.status, "ok");
      return started.reviewSession;
    };
    const singleReview = await startReview("goal_review", "conversation-synthetic-projection-one", "projection-review-one");
    const ambiguousReviewA = await startReview("initial_planning", "conversation-synthetic-projection-many", "projection-review-many-a");
    const ambiguousReviewB = await startReview("periodic_review", "conversation-synthetic-projection-many", "projection-review-many-b");

    const makeRun = (projectionRunId, inputHash) => buildUnapprovedCapitalProjection({
      request: { variant: "baseline", scenarioId: null, startMonth: "2026-01", endMonth: "2026-02", assumptions: [], assumptionSourceRef: "session-run-synthetic" },
      planId: "plan-local-default", planRevisionId: base.revision.revisionId, currency: "HKD", goalRevisionRefs: [],
      financialItemRevisionRefs: [], sourceFactIds: [], sourceObservationIds: [], inputHash,
      projectionRunId, generatedAt: new Date().toISOString()
    });
    const firstRun = makeRun("projection-run-synthetic-one", "a".repeat(64));
    const firstSaved = await store.saveProjectionRun({ run: firstRun, expectedRevisionId: base.revision.revisionId,
      idempotencyKey: "projection-save-one", payloadHash: firstRun.inputHash,
      sourceConversationId: "conversation-synthetic-projection-one" });
    assert.equal(firstSaved.status, "ok");

    const secondRun = makeRun("projection-run-synthetic-two", "b".repeat(64));
    const secondSaved = await store.saveProjectionRun({ run: secondRun, expectedRevisionId: base.revision.revisionId,
      idempotencyKey: "projection-save-two", payloadHash: secondRun.inputHash,
      sourceConversationId: "conversation-synthetic-projection-many" });
    assert.equal(secondSaved.status, "ok");
    const snapshot = await store.getSnapshot();
    const reviewById = new Map(snapshot.planning.reviewSessions.map((item) => [item.reviewSessionId, item]));
    assert.deepEqual(reviewById.get(singleReview.reviewSessionId).projectionRunIds, [firstRun.projectionRunId]);
    assert.deepEqual(reviewById.get(ambiguousReviewA.reviewSessionId).projectionRunIds, []);
    assert.deepEqual(reviewById.get(ambiguousReviewB.reviewSessionId).projectionRunIds, []);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("note-derived facts remain valid when the local store is reopened", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-store-note-restart-"));
  try {
    const store = await createLocalStore(directory);
    const committed = await store.commitBudget({
      candidateId: "synthetic-note-candidate",
      payloadHash: "a".repeat(64),
      expectedRevisionId: null,
      command: "confirm-budget-intake",
      values: [{
        fieldId: "monthly_income",
        amountCents: "8000000",
        certainty: "estimate",
        sourceRef: "session-note:note-synthetic",
        sourceLabel: "本次會談筆記（你要求整理並在 Canvas 核對）"
      }]
    });

    assert.equal(committed.status, "ok");
    assert.equal(committed.receipt.status, "saved");

    const reopened = await createLocalStore(directory);
    const snapshot = await reopened.getSnapshot();
    assert.equal(snapshot.plan.revisionNumber, 1);
    assert.equal(snapshot.facts.monthly_income.sourceRef, "session-note:note-synthetic");
    assert.equal(snapshot.facts.monthly_income.sourceLabel, "本次會談筆記（你要求整理並在 Canvas 核對）");
    assert.equal(snapshot.lastReceipt.receiptId, committed.receipt.receiptId);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("canonical monthly events persist, accept legacy evidence without events, and reject corrupted arithmetic", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-store-cashflow-events-"));
  try {
    const store = await createLocalStore(directory);
    const saved = await store.commitBudget({
      candidateId: "synthetic-flow-events-candidate",
      payloadHash: "f".repeat(64),
      expectedRevisionId: null,
      values: [
        { fieldId: "monthly_income", amountCents: "8000000", certainty: "confirmed" },
        { fieldId: "current_rent", amountCents: "2000000", certainty: "estimate" },
        { fieldId: "target_rent", amountCents: "2500000", certainty: "estimate" },
        { fieldId: "monthly_commitments", amountCents: "2400000", certainty: "confirmed" },
        { fieldId: "care_education", amountCents: "1200000", certainty: "estimate" }
      ]
    });
    assert.equal(saved.status, "ok");

    const snapshot = await store.getSnapshot();
    const evidence = projectMonthlyCashflow({
      facts: snapshot.facts,
      planId: snapshot.plan.planId,
      revisionId: snapshot.plan.activeRevisionId,
      evidenceId: "synthetic-flow-evidence",
      generatedAt: "2026-10-17T00:00:00.000Z"
    });
    await store.saveAnalysis({ evidence, idempotencyKey: "synthetic-flow-analysis" });
    const reopened = await createLocalStore(directory);
    const reopenedSnapshot = await reopened.getSnapshot();
    assert.equal(reopenedSnapshot.lastAnalysis.flowEvents.length, 8);
    const persisted = JSON.parse(await readFile(store.filePath, "utf8"));
    assert.equal(persisted.analyses[0].flowEvents.length, 8);

    const canonicalEvents = structuredClone(persisted.analyses[0].flowEvents);
    delete persisted.analyses[0].flowEvents;
    await writeFile(store.filePath, JSON.stringify(persisted, null, 2) + "\n", "utf8");
    const legacy = await createLocalStore(directory);
    assert.equal(Object.hasOwn((await legacy.getSnapshot()).lastAnalysis, "flowEvents"), false,
      "previously saved V4 evidence remains readable without schema migration");

    persisted.analyses[0].flowEvents = canonicalEvents;
    persisted.analyses[0].flowEvents.find((event) => event.eventId === "proposed:target_rent").amountCents = "-2499999";
    await writeFile(store.filePath, JSON.stringify(persisted, null, 2) + "\n", "utf8");
    await assert.rejects(createLocalStore(directory), /本機分析證據無法安全讀取/u);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) {
      await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("failed atomic replacement preserves the prior store and allows later writes", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-store-write-fault-"));
  let failBeforeRename = false;
  try {
    const store = await createLocalStore(directory, {
      beforeRename: async () => {
        if (failBeforeRename) {
          failBeforeRename = false;
          throw new Error("synthetic failure before atomic rename");
        }
      }
    });
    const initialSnapshot = await store.getSnapshot();
    const initialFile = await readFile(store.filePath, "utf8");

    failBeforeRename = true;
    await assert.rejects(store.commitBudget({
      candidateId: "synthetic-failed-write",
      payloadHash: "c".repeat(64),
      expectedRevisionId: null,
      values: [{ fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" }]
    }), /synthetic failure before atomic rename/u);

    assert.deepEqual(await store.getSnapshot(), initialSnapshot);
    assert.equal(await readFile(store.filePath, "utf8"), initialFile);
    assert.deepEqual((await readdir(directory)).filter((name) => name.includes(".tmp-")), []);

    const saved = await store.commitBudget({
      candidateId: "synthetic-write-after-fault",
      payloadHash: "d".repeat(64),
      expectedRevisionId: null,
      values: [{ fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" }]
    });
    assert.equal(saved.status, "ok");

    const reopened = await createLocalStore(directory);
    const reopenedSnapshot = await reopened.getSnapshot();
    assert.equal(reopenedSnapshot.plan.revisionNumber, 1);
    assert.equal(reopenedSnapshot.facts.monthly_income.amountCents, "8000000");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("corrupt and truncated backups are rejected without changing the active store", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-store-corrupt-restore-"));
  try {
    const store = await createLocalStore(directory);
    const saved = await store.commitBudget({
      candidateId: "synthetic-before-corrupt-restore",
      payloadHash: "e".repeat(64),
      expectedRevisionId: null,
      values: [{ fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" }]
    });
    assert.equal(saved.status, "ok");

    const before = await store.getSnapshot();
    const beforeFile = await readFile(store.filePath, "utf8");
    const backup = await store.createBackup();

    const corruptBackup = structuredClone(backup);
    corruptBackup.payload.revisions.at(-1).facts.monthly_income.amountCents = "9000000";
    assert.equal(store.previewBackup(corruptBackup).status, "invalid", "a changed payload with the old digest must fail integrity validation");
    assert.equal((await store.restoreBackup({
      backup: corruptBackup,
      expectedRevisionId: before.plan.activeRevisionId,
      idempotencyKey: "synthetic-corrupt-backup"
    })).status, "invalid");

    const truncatedPayload = structuredClone(backup.payload);
    truncatedPayload.revisions.pop();
    const truncatedBackup = { ...backup, payload: truncatedPayload, digest: backupDigest(truncatedPayload) };
    assert.equal(store.previewBackup(truncatedBackup).status, "invalid", "a self-consistent digest cannot make a truncated revision chain valid");
    assert.equal((await store.restoreBackup({
      backup: truncatedBackup,
      expectedRevisionId: before.plan.activeRevisionId,
      idempotencyKey: "synthetic-truncated-backup"
    })).status, "invalid");

    assert.deepEqual(await store.getSnapshot(), before);
    assert.equal(await readFile(store.filePath, "utf8"), beforeFile);
    assert.deepEqual(await (await createLocalStore(directory)).getSnapshot(), before, "the untouched plan must remain readable after rejected restores");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("V4 schema 2 stores and backups migrate without losing existing revisions", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v2-migration-"));
  const restoreDirectory = await mkdtemp(path.join(temporaryRoot, "local-backup-v2-restore-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const saved = await source.commitBudget({
      candidateId: "synthetic-v2-migration-candidate",
      payloadHash: "b".repeat(64),
      expectedRevisionId: null,
      values: [{ fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" }]
    });
    assert.equal(saved.status, "ok");

    const backup = await source.createBackup();
    const v2Payload = structuredClone(backup.payload);
    v2Payload.schemaVersion = "northstar-local-store-2";
    delete v2Payload.planning;
    for (const revision of v2Payload.revisions) delete revision.members;
    await writeFile(source.filePath, JSON.stringify(v2Payload, null, 2) + "\n", "utf8");

    const migratedStore = await createLocalStore(sourceDirectory);
    const migratedSnapshot = await migratedStore.getSnapshot();
    assert.equal(migratedSnapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(migratedSnapshot.plan.revisionNumber, 1);
    assert.equal(migratedSnapshot.facts.monthly_income.amountCents, "8000000");
    assert.deepEqual(migratedSnapshot.members, []);
    const migratedFile = JSON.parse(await readFile(migratedStore.filePath, "utf8"));
    assert.deepEqual(migratedFile.revisions[0].members, []);

    const restoreStore = await createLocalStore(restoreDirectory);
    const legacyBackup = {
      ...backup,
      payload: v2Payload,
      digest: backupDigest(v2Payload)
    };
    assert.equal(restoreStore.previewBackup(legacyBackup).status, "ok");
    const malformedV2Payload = { ...v2Payload, revisions: null };
    const malformedV2Backup = {
      ...legacyBackup,
      payload: malformedV2Payload,
      digest: backupDigest(malformedV2Payload)
    };
    assert.equal(restoreStore.previewBackup(malformedV2Backup).status, "invalid");
    const restored = await restoreStore.restoreBackup({
      backup: legacyBackup,
      expectedRevisionId: null,
      idempotencyKey: "synthetic-restore-v2-backup"
    });
    assert.equal(restored.status, "ok");
    const restoredSnapshot = await restoreStore.getSnapshot();
    assert.equal(restoredSnapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(restoredSnapshot.facts.monthly_income.amountCents, "8000000");
    assert.deepEqual(restoredSnapshot.members, []);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [sourceDirectory, restoreDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("V4 schema 3 stores and backups migrate to the current schema while preserving relationship and legacy inclusion receipts", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v3-migration-"));
  const restoreDirectory = await mkdtemp(path.join(temporaryRoot, "local-backup-v3-restore-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const baseSaved = await source.commitBudget({
      candidateId: "synthetic-v3-base-fact",
      payloadHash: "a".repeat(64),
      expectedRevisionId: null,
      values: [{ fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" }]
    });
    assert.equal(baseSaved.status, "ok");
    const member = {
      personId: "person-synthetic-v3-child",
      relationship: "child",
      planningInclusion: "unknown",
      ageObservation: null,
      sourceRef: "session-turn:synthetic-v3-migration",
      sourceLabel: "本次規劃對話（已在 Canvas 核對）",
      createdAt: "2026-10-17T00:00:00.000Z"
    };
    const added = await source.addHouseholdMember({
      member,
      idempotencyKey: "synthetic-v3-add-child",
      payloadHash: "c".repeat(64),
      expectedRevisionId: baseSaved.revision.revisionId
    });
    assert.equal(added.status, "ok");
    const included = await source.setHouseholdMemberInclusion({
      personId: member.personId,
      planningInclusion: "included",
      idempotencyKey: "synthetic-v3-include-child",
      payloadHash: "d".repeat(64),
      expectedRevisionId: added.revision.revisionId
    });
    assert.equal(included.status, "ok");

    const backup = await source.createBackup();
    const v3Payload = structuredClone(backup.payload);
    v3Payload.schemaVersion = "northstar-local-store-3";
    delete v3Payload.planning;
    for (const revision of v3Payload.revisions) {
      for (const fact of Object.values(revision.facts)) {
        delete fact.ownerId;
        delete fact.payerId;
      }
    }
    for (const receipt of v3Payload.receipts) {
      for (const field of receipt.changedFields) {
        if (field.factId) {
          delete field.ownerId;
          delete field.payerId;
        }
      }
    }
    const legacyInclusion = v3Payload.receipts.find((receipt) =>
      receipt.changedFields.some((field) => field.fieldId === "household_member_inclusion")
    );
    delete legacyInclusion.changedFields[0].relationship;
    await writeFile(source.filePath, JSON.stringify(v3Payload, null, 2) + "\n", "utf8");

    const migratedStore = await createLocalStore(sourceDirectory);
    const migrated = await migratedStore.getSnapshot();
    assert.equal(migrated.schemaVersion, STORE_SCHEMA);
    assert.equal(migrated.members[0].relationship, "child");
    assert.equal(migrated.members[0].planningInclusion, "included");
    assert.equal(migrated.facts.monthly_income.amountCents, "8000000");
    assert.equal(migrated.facts.monthly_income.ownerId, null);
    assert.equal(migrated.facts.monthly_income.payerId, null);
    assert.equal(migrated.lastReceipt.changedFields[0].relationship, undefined,
      "the migration preserves the original v3 receipt shape");

    const restoreStore = await createLocalStore(restoreDirectory);
    const legacyBackup = { ...backup, payload: v3Payload, digest: backupDigest(v3Payload) };
    assert.equal(restoreStore.previewBackup(legacyBackup).status, "ok");
    const restored = await restoreStore.restoreBackup({
      backup: legacyBackup,
      expectedRevisionId: null,
      idempotencyKey: "synthetic-restore-v3-backup"
    });
    assert.equal(restored.status, "ok");
    const restoredSnapshot = await restoreStore.getSnapshot();
    assert.equal(restoredSnapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(restoredSnapshot.members[0].relationship, "child");
    assert.equal(restoredSnapshot.members[0].planningInclusion, "included");
    assert.equal(restoredSnapshot.facts.monthly_income.ownerId, null);
    assert.equal(restoredSnapshot.facts.monthly_income.amountCents, "8000000");
    assert.equal(restoredSnapshot.facts.monthly_income.ownerId, null);
    assert.equal(restoredSnapshot.facts.monthly_income.payerId, null);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [sourceDirectory, restoreDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("V4 schema 4 stores and backups add unknown household completeness without changing existing state", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v4-migration-"));
  const restoreDirectory = await mkdtemp(path.join(temporaryRoot, "local-backup-v4-restore-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const saved = await source.commitBudget({
      candidateId: "synthetic-v4-migration-income",
      payloadHash: "f".repeat(64),
      expectedRevisionId: null,
      values: [{ fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" }]
    });
    const member = {
      personId: "person-synthetic-v4-child",
      relationship: "child",
      planningInclusion: "included",
      ageObservation: null,
      sourceRef: "session-turn:synthetic-v4-migration",
      sourceLabel: "本次規劃對話（已在 Canvas 核對）",
      createdAt: "2026-10-17T00:00:00.000Z"
    };
    const added = await source.addHouseholdMember({
      member,
      idempotencyKey: "synthetic-v4-add-child",
      payloadHash: "e".repeat(64),
      expectedRevisionId: saved.revision.revisionId
    });
    const scoped = await source.confirmScope({
      idempotencyKey: "synthetic-v4-confirm-scope",
      payloadHash: "d".repeat(64),
      expectedRevisionId: added.revision.revisionId,
      scopeStatus: "confirmed",
      confirmationLabel: "已確認目前已包括所有希望納入的計劃成員"
    });
    assert.equal(scoped.status, "ok");

    const backup = await source.createBackup();
    const v4Payload = structuredClone(backup.payload);
    v4Payload.schemaVersion = "northstar-local-store-4";
    delete v4Payload.planning;
    delete v4Payload.plan.householdCompleteness;
    for (const revision of v4Payload.revisions) delete revision.householdCompleteness;
    await writeFile(source.filePath, JSON.stringify(v4Payload, null, 2) + "\n", "utf8");

    const migratedStore = await createLocalStore(sourceDirectory);
    const migrated = await migratedStore.getSnapshot();
    assert.equal(migrated.schemaVersion, STORE_SCHEMA);
    assert.equal(migrated.plan.scopeStatus, "confirmed");
    assert.equal(migrated.plan.householdCompleteness, "unknown", "migration must not infer the household roster is complete from existing members");
    assert.ok(migrated.revisions.every((revision) => revision.householdCompleteness === "unknown"));
    assert.equal(migrated.facts.monthly_income.amountCents, "8000000");
    assert.equal(migrated.members[0].planningInclusion, "included");

    const restoreStore = await createLocalStore(restoreDirectory);
    const legacyBackup = { ...backup, payload: v4Payload, digest: backupDigest(v4Payload) };
    assert.equal(restoreStore.previewBackup(legacyBackup).status, "ok");
    const restored = await restoreStore.restoreBackup({
      backup: legacyBackup,
      expectedRevisionId: null,
      idempotencyKey: "synthetic-restore-v4-backup"
    });
    assert.equal(restored.status, "ok");
    const restoredSnapshot = await restoreStore.getSnapshot();
    assert.equal(restoredSnapshot.plan.householdCompleteness, "unknown");
    assert.equal(restoredSnapshot.plan.scopeStatus, "confirmed");
    assert.equal(restoredSnapshot.members[0].relationship, "child");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [sourceDirectory, restoreDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("schema 5 store and backup migrate old cash observations with an unknown account label", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v5-actual-migration-"));
  const restoreDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v5-actual-restore-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const saved = await source.recordActualObservation({
      idempotencyKey: "synthetic-v5-actual-source",
      observation: {
        type: "cash-balance-observation",
        scopeId: "single_cash_account",
        accountLabel: "Synthetic checking",
        amountCents: "1234500",
        currency: "HKD",
        asOfDate: "2026-10-18",
        certainty: "estimate",
        supersedesObservationId: null,
        source: "user_statement"
      }
    });
    assert.equal(saved.status, "ok");
    const currentBackup = await source.createBackup();
    const v5Payload = structuredClone(currentBackup.payload);
    v5Payload.schemaVersion = "northstar-local-store-5";
    delete v5Payload.planning;
    for (const observation of v5Payload.actualObservations) delete observation.accountLabel;
    await writeFile(source.filePath, JSON.stringify(v5Payload, null, 2) + "\n", "utf8");

    const migrated = await createLocalStore(sourceDirectory);
    const migratedSnapshot = await migrated.getSnapshot();
    assert.equal(migratedSnapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(migratedSnapshot.actualObservations[0].accountLabel, null, "migration keeps an unrecorded label unknown");
    assert.equal(migratedSnapshot.actualObservations[0].observationKind, "reported");

    const restore = await createLocalStore(restoreDirectory);
    const legacyBackup = { ...currentBackup, payload: v5Payload, digest: backupDigest(v5Payload) };
    assert.equal(restore.previewBackup(legacyBackup).status, "ok");
    const restored = await restore.restoreBackup({
      backup: legacyBackup,
      expectedRevisionId: null,
      idempotencyKey: "synthetic-v5-actual-backup-restore"
    });
    assert.equal(restored.status, "ok");
    const restoredSnapshot = await restore.getSnapshot();
    assert.equal(restoredSnapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(restoredSnapshot.actualObservations[0].accountLabel, null);
    assert.equal(restoredSnapshot.actualObservations[0].observationKind, "reported");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [sourceDirectory, restoreDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("schema 6 store and backup migrate actual observation kinds without changing labels or source history", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v6-actual-migration-"));
  const restoreDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v6-actual-restore-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const first = await source.recordActualObservation({
      idempotencyKey: "synthetic-v6-actual-first",
      observation: {
        type: "cash-balance-observation", scopeId: "single_cash_account", accountLabel: "Synthetic reserve",
        amountCents: "220000", currency: "HKD", asOfDate: "2026-10-17", certainty: "estimate",
        supersedesObservationId: null, source: "user_statement"
      }
    });
    const correction = await source.recordActualObservation({
      idempotencyKey: "synthetic-v6-actual-correction",
      observation: {
        type: "cash-balance-observation", scopeId: "single_cash_account", accountLabel: "Synthetic reserve",
        amountCents: "225000", currency: "HKD", asOfDate: "2026-10-17", certainty: "confirmed",
        supersedesObservationId: first.observation.observationId, source: "user_statement"
      }
    });
    const currentBackup = await source.createBackup();
    const v6Payload = structuredClone(currentBackup.payload);
    v6Payload.schemaVersion = "northstar-local-store-6";
    delete v6Payload.planning;
    for (const observation of v6Payload.actualObservations) delete observation.observationKind;
    await writeFile(source.filePath, JSON.stringify(v6Payload, null, 2) + "\n", "utf8");

    const migrated = await createLocalStore(sourceDirectory);
    const migratedSnapshot = await migrated.getSnapshot();
    assert.equal(migratedSnapshot.schemaVersion, STORE_SCHEMA);
    assert.deepEqual(migratedSnapshot.actualObservations.map((item) => item.observationKind), ["reported", "correction"]);
    assert.deepEqual(migratedSnapshot.actualObservations.map((item) => item.accountLabel), ["Synthetic reserve", "Synthetic reserve"]);
    assert.equal(migratedSnapshot.actualObservations[1].supersedesObservationId, correction.observation.supersedesObservationId);

    const restore = await createLocalStore(restoreDirectory);
    const legacyBackup = { ...currentBackup, payload: v6Payload, digest: backupDigest(v6Payload) };
    assert.equal(restore.previewBackup(legacyBackup).status, "ok");
    const restored = await restore.restoreBackup({
      backup: legacyBackup, expectedRevisionId: null, idempotencyKey: "synthetic-v6-actual-backup-restore"
    });
    assert.equal(restored.status, "ok");
    const restoredSnapshot = await restore.getSnapshot();
    assert.deepEqual(restoredSnapshot.actualObservations.map((item) => item.observationKind), ["reported", "correction"]);
    assert.deepEqual(restoredSnapshot.actualObservations.map((item) => item.accountLabel), ["Synthetic reserve", "Synthetic reserve"]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [sourceDirectory, restoreDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(directory, { recursive: true, force: true });
    }
  }
});

test("schema 7 store and backup migrate to the current planning aggregate", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v7-migration-"));
  const restoreDirectory = await mkdtemp(path.join(temporaryRoot, "local-backup-v7-restore-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const currentBackup = await source.createBackup();
    const v7Payload = structuredClone(currentBackup.payload);
    v7Payload.schemaVersion = "northstar-local-store-7";
    delete v7Payload.planning;
    delete v7Payload.plan.goalDiscoveryState;
    delete v7Payload.plan.goalDiscoveryStateUpdatedAt;
    for (const revision of v7Payload.revisions) {
      delete revision.goalDiscoveryState;
      delete revision.financialFactIds;
    }
    await writeFile(source.filePath, JSON.stringify(v7Payload, null, 2) + "\n", "utf8");

    const migrated = await createLocalStore(sourceDirectory);
    const snapshot = await migrated.getSnapshot();
    assert.equal(snapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(snapshot.plan.goalDiscoveryState, "unrecorded");
    assert.equal(snapshot.planning.domainSchemaVersion, "northstar-financial-planning-domain-1.6.0");
    assert.deepEqual(snapshot.planning.financialFacts, []);

    const restore = await createLocalStore(restoreDirectory);
    const legacyBackup = { ...currentBackup, payload: v7Payload, digest: backupDigest(v7Payload) };
    assert.equal(restore.previewBackup(legacyBackup).status, "ok");
    const restored = await restore.restoreBackup({ backup: legacyBackup, expectedRevisionId: null, idempotencyKey: "synthetic-v7-backup-restore" });
    assert.equal(restored.status, "ok");
    assert.equal((await restore.getSnapshot()).schemaVersion, STORE_SCHEMA);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [sourceDirectory, restoreDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("schema 9 store and backup migrate confirmed review next steps into open ActionItems", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v9-action-migration-"));
  const restoreDirectory = await mkdtemp(path.join(temporaryRoot, "local-backup-v9-action-restore-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const finishReview = async ({ id, kind, nextSteps }) => {
      const started = await source.startReviewSession({
        kind,
        conversationId: "conversation-synthetic-" + id,
        idempotencyKey: "start-" + id,
        payloadHash: id.padEnd(64, "a")
      });
      assert.equal(started.status, "ok");
      return source.completeReviewSession({
        reviewSessionId: started.reviewSession.reviewSessionId,
        summaryDraft: {
          overview: "已確認的合成檢視摘要。",
          confirmedDecisions: [],
          nextSteps,
          reviewedFactIds: [],
          reviewedObservationIds: [],
          reviewedAssumptionIds: []
        },
        expectedRevisionId: null,
        idempotencyKey: "complete-" + id,
        payloadHash: (id + "-complete").padEnd(64, "b")
      });
    };

    const withActions = await finishReview({
      id: "review-with-actions",
      kind: "initial_planning",
      nextSteps: ["整理家庭每月支出。", "下次回訪再檢視資料。"]
    });
    const withoutActions = await finishReview({ id: "review-without-actions", kind: "periodic_review", nextSteps: [] });
    assert.equal(withActions.status, "ok");
    assert.equal(withoutActions.status, "ok");

    const currentBackup = await source.createBackup();
    const v9Payload = structuredClone(currentBackup.payload);
    v9Payload.schemaVersion = "northstar-local-store-9";
    v9Payload.planning.domainSchemaVersion = "northstar-financial-planning-domain-1.1.0";
    delete v9Payload.planning.actionItems;
    delete v9Payload.planning.monthlyCashflowRecords;
    delete v9Payload.planning.pendingMonthlyCashflowCaptures;
    delete v9Payload.planning.pendingMonthlyCashflowClarificationScopes;
    for (const review of v9Payload.planning.reviewSessions) {
      if (review.summary) delete review.summary.actionItemIds;
    }
    await writeFile(source.filePath, JSON.stringify(v9Payload, null, 2) + "\n", "utf8");

    const migrated = await createLocalStore(sourceDirectory);
    const snapshot = await migrated.getSnapshot();
    assert.equal(snapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(snapshot.planning.domainSchemaVersion, "northstar-financial-planning-domain-1.6.0");
    assert.equal(snapshot.planning.actionItems.length, 2);
    const migratedReview = snapshot.planning.reviewSessions.find((review) => review.reviewSessionId === withActions.reviewSession.reviewSessionId);
    const emptyReview = snapshot.planning.reviewSessions.find((review) => review.reviewSessionId === withoutActions.reviewSession.reviewSessionId);
    assert.equal(migratedReview.summary.actionItemIds.length, 2);
    assert.deepEqual(emptyReview.summary.actionItemIds, []);
    assert.deepEqual(snapshot.planning.actionItems.map((item) => item.text), ["整理家庭每月支出。", "下次回訪再檢視資料。"]);
    for (const item of snapshot.planning.actionItems) {
      assert.equal(item.reviewSessionId, withActions.reviewSession.reviewSessionId);
      assert.equal(item.goalIds.length, 0);
      assert.equal(item.dueDate, null);
      assert.equal(item.status, "open");
      assert.equal(item.createdAt, migratedReview.summary.confirmedAt);
      assert.deepEqual(item.statusHistory, [{ status: "open", changedAt: item.createdAt }]);
    }
    assert.deepEqual(migratedReview.summary.actionItemIds, snapshot.planning.actionItems.map((item) => item.actionItemId));

    const restore = await createLocalStore(restoreDirectory);
    const legacyBackup = { ...currentBackup, payload: v9Payload, digest: backupDigest(v9Payload) };
    assert.equal(restore.previewBackup(legacyBackup).status, "ok");
    const restored = await restore.restoreBackup({
      backup: legacyBackup,
      expectedRevisionId: null,
      idempotencyKey: "synthetic-v9-action-restore"
    });
    assert.equal(restored.status, "ok");
    const restoredSnapshot = await restore.getSnapshot();
    assert.deepEqual(restoredSnapshot.planning.actionItems, snapshot.planning.actionItems);
    assert.equal(restoredSnapshot.planning.reviewSessions.find((review) => review.reviewSessionId === migratedReview.reviewSessionId)
      .summary.actionItemIds.length, 2);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [sourceDirectory, restoreDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("schema 8 store and backup add generic financial facts and revision references", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v8-migration-"));
  const restoreDirectory = await mkdtemp(path.join(temporaryRoot, "local-backup-v8-restore-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const saved = await source.commitBudget({
      candidateId: "synthetic-v8-migration-income", payloadHash: "8".repeat(64), expectedRevisionId: null,
      values: [{ fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" }]
    });
    assert.equal(saved.status, "ok");
    const currentBackup = await source.createBackup();
    const v8Payload = structuredClone(currentBackup.payload);
    v8Payload.schemaVersion = "northstar-local-store-8";
    v8Payload.planning.domainSchemaVersion = "northstar-financial-planning-domain-1.0.0";
    delete v8Payload.planning.financialFacts;
    delete v8Payload.planning.actionItems;
    delete v8Payload.planning.monthlyCashflowRecords;
    delete v8Payload.planning.pendingMonthlyCashflowCaptures;
    delete v8Payload.planning.pendingMonthlyCashflowClarificationScopes;
    for (const review of v8Payload.planning.reviewSessions) {
      if (review.summary) delete review.summary.actionItemIds;
    }
    for (const revision of v8Payload.revisions) delete revision.financialFactIds;
    await writeFile(source.filePath, JSON.stringify(v8Payload, null, 2) + "\n", "utf8");

    const migrated = await createLocalStore(sourceDirectory);
    const snapshot = await migrated.getSnapshot();
    assert.equal(snapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(snapshot.planning.domainSchemaVersion, "northstar-financial-planning-domain-1.6.0");
    assert.deepEqual(snapshot.planning.financialFacts, []);
    assert.equal(snapshot.facts.monthly_income.amountCents, "8000000");
    assert.deepEqual((await migrated.getActiveRevision()).financialFactIds, []);

    const restore = await createLocalStore(restoreDirectory);
    const legacyBackup = { ...currentBackup, payload: v8Payload, digest: backupDigest(v8Payload) };
    assert.equal(restore.previewBackup(legacyBackup).status, "ok");
    const restored = await restore.restoreBackup({ backup: legacyBackup, expectedRevisionId: null, idempotencyKey: "synthetic-v8-backup-restore" });
    assert.equal(restored.status, "ok");
    assert.deepEqual((await restore.getActiveRevision()).financialFactIds, []);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [sourceDirectory, restoreDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("schema 10 store and backup preserve financial records but mark unreconstructable old PlanRevision snapshots", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v10-snapshot-migration-"));
  const restoreDirectory = await mkdtemp(path.join(temporaryRoot, "local-backup-v10-snapshot-restore-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const item = await source.createFinancialItem({
      input: {
        kind: "asset", category: "cash", label: "Synthetic savings", currency: "HKD",
        liquidityClass: "immediate", investabilityClass: "not_investable", encumbranceStatus: "unencumbered",
        securedByFinancialItemId: null
      },
      expectedRevisionId: null,
      idempotencyKey: "synthetic-v10-snapshot-item",
      payloadHash: "d".repeat(64)
    });
    const revision = await source.getActiveRevision();
    const observation = await source.recordBalanceObservation({
      input: {
        financialItemId: item.financialItem.financialItemId, amountMinor: "1500000", currency: "HKD",
        asOfDate: "2026-11-18", precision: "rounded", certainty: "estimate", ownerId: null, payerId: null,
        observationKind: "reported", supersedesObservationId: null
      },
      expectedRevisionId: revision.revisionId,
      expectedFinancialItemRevisionId: item.financialItemRevision.financialItemRevisionId,
      idempotencyKey: "synthetic-v10-snapshot-balance",
      payloadHash: "e".repeat(64),
      sourceRef: "session-turn:synthetic-v10-snapshot"
    });
    assert.equal(observation.status, "ok");

    const currentBackup = await source.createBackup();
    const v10Payload = structuredClone(currentBackup.payload);
    v10Payload.schemaVersion = "northstar-local-store-10";
    v10Payload.planning.domainSchemaVersion = "northstar-financial-planning-domain-1.2.0";
    delete v10Payload.planning.monthlyCashflowRecords;
    delete v10Payload.planning.pendingMonthlyCashflowCaptures;
    delete v10Payload.planning.pendingMonthlyCashflowClarificationScopes;
    for (const planRevision of v10Payload.revisions) {
      delete planRevision.financialItemRevisionRefs;
      delete planRevision.balanceObservationIds;
    }
    await writeFile(source.filePath, JSON.stringify(v10Payload, null, 2) + "\n", "utf8");

    const migrated = await createLocalStore(sourceDirectory);
    const migratedSnapshot = await migrated.getSnapshot();
    assert.equal(migratedSnapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(migratedSnapshot.planning.domainSchemaVersion, "northstar-financial-planning-domain-1.6.0");
    assert.equal(migratedSnapshot.planning.financialItems.length, 1);
    assert.equal(migratedSnapshot.planning.balanceObservations.length, 1);
    const migratedPersisted = JSON.parse(await readFile(source.filePath, "utf8"));
    assert.ok(migratedPersisted.revisions.every((planRevision) => planRevision.financialItemRevisionRefs === null && planRevision.balanceObservationIds === null));

    const restore = await createLocalStore(restoreDirectory);
    const legacyBackup = { ...currentBackup, payload: v10Payload, digest: backupDigest(v10Payload) };
    assert.equal(restore.previewBackup(legacyBackup).status, "ok");
    assert.equal((await restore.restoreBackup({ backup: legacyBackup, expectedRevisionId: null, idempotencyKey: "synthetic-v10-snapshot-restore" })).status, "ok");
    const restored = await restore.getSnapshot();
    const restoredPersisted = JSON.parse(await readFile(restore.filePath, "utf8"));
    assert.ok(restoredPersisted.revisions.every((planRevision) => planRevision.financialItemRevisionRefs === null && planRevision.balanceObservationIds === null));
    assert.equal(restored.planning.balanceObservations.length, 1);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    for (const directory of [sourceDirectory, restoreDirectory]) {
      const resolvedDirectory = path.resolve(directory);
      if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
    }
  }
});

test("schema 12 stores migrate directly to the current schema", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const sourceDirectory = await mkdtemp(path.join(temporaryRoot, "local-store-v12-migration-"));
  try {
    const source = await createLocalStore(sourceDirectory);
    const currentBackup = await source.createBackup();
    const v12Payload = structuredClone(currentBackup.payload);
    v12Payload.schemaVersion = "northstar-local-store-12";
    v12Payload.planning.domainSchemaVersion = "northstar-financial-planning-domain-1.4.0";
    delete v12Payload.planning.pendingMonthlyCashflowCaptures;
    delete v12Payload.planning.pendingMonthlyCashflowClarificationScopes;
    await writeFile(source.filePath, JSON.stringify(v12Payload, null, 2) + "\n", "utf8");

    const migrated = await createLocalStore(sourceDirectory);
    const snapshot = await migrated.getSnapshot();
    assert.equal(snapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(snapshot.planning.domainSchemaVersion, "northstar-financial-planning-domain-1.6.0");
    assert.deepEqual(snapshot.planning.pendingMonthlyCashflowCaptures, []);
    const persisted = JSON.parse(await readFile(source.filePath, "utf8"));
    assert.equal(persisted.schemaVersion, STORE_SCHEMA);
    assert.equal(persisted.planning.domainSchemaVersion, "northstar-financial-planning-domain-1.6.0");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(sourceDirectory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("schema 13 pending expense captures gain safe versions while migrating to clarification scopes", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-store-v13-expense-scope-migration-"));
  try {
    const source = await createLocalStore(directory);
    const captured = await source.capturePendingMonthlyCashflowBatch({
      captures: [{ label: "Synthetic rent", amountMinor: "1950000", currency: "HKD", sourceExcerpt: "rent HKD 19,500" }],
      planId: "plan-local-default", conversationId: "conversation-v13-synthetic", sourceMessageId: null,
      batchId: "v13-pending-expense", payloadHash: "a".repeat(64)
    });
    assert.equal(captured.status, "ok");
    const currentBackup = await source.createBackup();
    const v13Payload = structuredClone(currentBackup.payload);
    v13Payload.schemaVersion = "northstar-local-store-13";
    v13Payload.planning.domainSchemaVersion = "northstar-financial-planning-domain-1.5.0";
    delete v13Payload.planning.pendingMonthlyCashflowClarificationScopes;
    v13Payload.planning.pendingMonthlyCashflowCaptures = v13Payload.planning.pendingMonthlyCashflowCaptures.map((capture) => {
      const { sourceMessageId, version, ...legacyCapture } = capture;
      return legacyCapture;
    });
    await writeFile(source.filePath, JSON.stringify(v13Payload, null, 2) + "\n", "utf8");

    const migrated = await createLocalStore(directory);
    const snapshot = await migrated.getSnapshot();
    assert.equal(snapshot.schemaVersion, STORE_SCHEMA);
    assert.equal(snapshot.planning.domainSchemaVersion, "northstar-financial-planning-domain-1.6.0");
    assert.deepEqual(snapshot.planning.pendingMonthlyCashflowClarificationScopes, []);
    assert.deepEqual(snapshot.planning.pendingMonthlyCashflowCaptures.map(({ sourceMessageId, version }) => ({ sourceMessageId, version })),
      [{ sourceMessageId: null, version: 1 }]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("PlanRevision pins current FinancialItem and eligible BalanceObservation history", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-plan-revision-financial-snapshot-"));
  try {
    const store = await createLocalStore(directory);
    const item = await store.createFinancialItem({
      input: {
        kind: "asset", category: "cash", label: "Synthetic savings", currency: "HKD",
        liquidityClass: "immediate", investabilityClass: "not_investable", encumbranceStatus: "unencumbered",
        securedByFinancialItemId: null
      },
      expectedRevisionId: null,
      idempotencyKey: "synthetic-plan-snapshot-item",
      payloadHash: "a".repeat(64)
    });
    assert.equal(item.status, "ok");
    const itemRevisionId = item.financialItemRevision.financialItemRevisionId;
    const afterItem = await store.getActiveRevision();
    assert.deepEqual(afterItem.financialItemRevisionRefs, [{
      financialItemId: item.financialItem.financialItemId,
      financialItemRevisionId: itemRevisionId
    }]);
    assert.deepEqual(afterItem.balanceObservationIds, []);

    const observation = await store.recordBalanceObservation({
      input: {
        financialItemId: item.financialItem.financialItemId, amountMinor: "1500000", currency: "HKD",
        asOfDate: "2026-11-18", precision: "rounded", certainty: "estimate", ownerId: null, payerId: null,
        observationKind: "reported", supersedesObservationId: null
      },
      expectedRevisionId: afterItem.revisionId,
      expectedFinancialItemRevisionId: itemRevisionId,
      idempotencyKey: "synthetic-plan-snapshot-balance",
      payloadHash: "b".repeat(64),
      sourceRef: "session-turn:synthetic-plan-snapshot"
    });
    assert.equal(observation.status, "ok");
    const withBalance = await store.getActiveRevision();
    assert.deepEqual(withBalance.financialItemRevisionRefs, afterItem.financialItemRevisionRefs);
    assert.deepEqual(withBalance.balanceObservationIds, [observation.observation.observationId]);

    const closed = await store.reviseFinancialItem({
      financialItemId: item.financialItem.financialItemId,
      expectedFinancialItemRevisionId: itemRevisionId,
      input: {
        kind: "asset", category: "cash", label: "Synthetic savings", currency: "HKD",
        liquidityClass: "immediate", investabilityClass: "not_investable", encumbranceStatus: "unencumbered",
        securedByFinancialItemId: null, status: "closed"
      },
      expectedRevisionId: withBalance.revisionId,
      idempotencyKey: "synthetic-plan-snapshot-close",
      payloadHash: "c".repeat(64)
    });
    assert.equal(closed.status, "ok");
    const afterClose = await store.getActiveRevision();
    assert.equal(afterClose.financialItemRevisionRefs[0].financialItemRevisionId, closed.financialItemRevision.financialItemRevisionId);
    assert.deepEqual(afterClose.balanceObservationIds, [], "closed items do not expose a current eligible balance");
    assert.deepEqual(withBalance.balanceObservationIds, [observation.observation.observationId], "older revisions retain their exact observation refs");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("per-item owner and payer are each one local participant, persist as typed facts, and never change the total", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "local-attribution-"));
  try {
    const store = await createLocalStore(directory);
    const member = {
      personId: "person-synthetic-partner",
      relationship: "partner",
      planningInclusion: "unknown",
      ageObservation: null,
      sourceRef: "session-turn:synthetic-attribution-member",
      sourceLabel: "本次規劃對話（已在 Canvas 核對）",
      createdAt: "2026-10-17T00:00:00.000Z"
    };
    const memberAdded = await store.addHouseholdMember({
      member,
      idempotencyKey: "synthetic-attribution-member",
      payloadHash: "e".repeat(64),
      expectedRevisionId: null
    });
    assert.equal(memberAdded.status, "ok");

    const values = [
      { fieldId: "monthly_income", amountCents: "8000000", certainty: "confirmed", ownerId: "person-self", payerId: null },
      { fieldId: "current_rent", amountCents: "2000000", certainty: "confirmed", ownerId: member.personId, payerId: "person-self" },
      { fieldId: "target_rent", amountCents: "2500000", certainty: "estimate", ownerId: member.personId, payerId: "person-self" },
      { fieldId: "monthly_commitments", amountCents: "2400000", certainty: "confirmed", ownerId: null, payerId: null },
      { fieldId: "care_education", amountCents: "1200000", certainty: "estimate", ownerId: null, payerId: null }
    ];
    const invalidManyPeople = await store.commitBudget({
      candidateId: "synthetic-attribution-many-people",
      payloadHash: "f".repeat(64),
      expectedRevisionId: memberAdded.revision.revisionId,
      values: [{ ...values[0], ownerId: ["person-self", member.personId] }]
    });
    assert.equal(invalidManyPeople.status, "invalid", "a role is a scalar reference, never a shared-person array");

    const saved = await store.commitBudget({
      candidateId: "synthetic-attribution-budget",
      payloadHash: "1".repeat(64),
      expectedRevisionId: memberAdded.revision.revisionId,
      values
    });
    assert.equal(saved.status, "ok");
    assert.equal(saved.receipt.changedFields.find((field) => field.fieldId === "target_rent").ownerId, member.personId);
    assert.equal(saved.receipt.changedFields.find((field) => field.fieldId === "target_rent").payerId, "person-self");

    const evidence = projectMonthlyCashflow({
      facts: (await store.getSnapshot()).facts,
      planId: "plan-local-default",
      revisionId: saved.revision.revisionId,
      evidenceId: "synthetic-attributed-evidence",
      generatedAt: "2026-10-17T00:01:00.000Z"
    });
    assert.equal(evidence.valueCents, "1900000");
    assert.equal(evidence.flowEvents.find((event) => event.series === "proposed" && event.fieldId === "target_rent").ownerId, member.personId);
    await store.saveAnalysis({ evidence, idempotencyKey: "synthetic-attributed-analysis" });

    const after = await store.getSnapshot();
    assert.equal(after.facts.target_rent.ownerId, member.personId);
    assert.equal(after.facts.target_rent.payerId, "person-self");
    assert.equal(after.lastAnalysis.valueCents, "1900000");
    const blockedRemoval = await store.removeHouseholdMember({
      personId: member.personId,
      idempotencyKey: "synthetic-attribution-remove-member",
      payloadHash: "2".repeat(64),
      expectedRevisionId: saved.revision.revisionId
    });
    assert.equal(blockedRemoval.status, "attribution_reference", "a referenced participant cannot be removed leaving a dangling assignment");
    const afterBlockedRemoval = await (await createLocalStore(directory)).getSnapshot();
    assert.equal(afterBlockedRemoval.plan.revisionNumber, 2);
    assert.equal(afterBlockedRemoval.members[0].personId, member.personId);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});
