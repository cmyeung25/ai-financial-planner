import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { CapabilityError, createCapabilityCatalog } from "../src/platform/capabilities.mjs";

const temporaryRoot = path.join(process.cwd(), ".test-data");

test("member planning inclusion is explicit, revisioned, and separate from household completeness and finance facts", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "member-inclusion-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store, getCandidate: () => null, getScenarioCandidate: () => null });
    const sourceExcerpt = "請記錄子女關係：我個BB而家大約三個月大";
    const context = { planId: "plan-local-default", runId: "synthetic-member-turn", currentUserText: sourceExcerpt };
    const added = await catalog.execute("household.save_member_from_conversation", { sourceExcerpt }, context);
    assert.equal(added.result.status, "saved");
    const memberId = added.result.member.personId;

    await assert.rejects(catalog.execute("household.prepare_member_inclusion", {
      personId: memberId,
      planningInclusion: "included"
    }, { ...context, runId: "missing-explicit-action" }),
    (error) => error instanceof CapabilityError && error.status === "invalid");

    const prepared = await catalog.execute("household.prepare_member_inclusion", {
      personId: memberId,
      planningInclusion: "included"
    }, { ...context, runId: "prepare-inclusion", explicitUserAction: true });
    const candidate = prepared.result.candidate;
    assert.equal(candidate.currentPlanningInclusion, "unknown");
    assert.equal(candidate.planningInclusion, "included");
    const beforeConfirm = await store.getSnapshot();
    assert.equal(beforeConfirm.plan.revisionNumber, 1, "preview does not write a plan revision");
    assert.equal(beforeConfirm.members[0].planningInclusion, "unknown");

    await assert.rejects(catalog.execute("household.commit_member_inclusion", {
      candidateId: candidate.candidateId,
      confirmationToken: candidate.confirmationToken
    }, context), (error) => error instanceof CapabilityError && error.status === "needs_confirmation");
    await assert.rejects(catalog.execute("household.commit_member_inclusion", {
      candidateId: candidate.candidateId,
      confirmationToken: "wrong-token"
    }, { ...context, userConfirmed: true }),
    (error) => error instanceof CapabilityError && error.status === "invalid");

    const committed = await catalog.execute("household.commit_member_inclusion", {
      candidateId: candidate.candidateId,
      confirmationToken: candidate.confirmationToken
    }, { ...context, runId: "confirm-inclusion", userConfirmed: true });
    assert.equal(committed.result.member.planningInclusion, "included");
    assert.equal(committed.result.receipt.revisionNumber, 2);
    assert.deepEqual(committed.result.receipt.changedFields[0], {
      fieldId: "household_member_inclusion",
      personId: memberId,
      memberOrdinal: 1,
      relationship: "child",
      previousStatus: "unknown",
      status: "included",
      sourceLabel: "你在共享 Canvas 明確選擇"
    });
    const afterCommit = await store.getSnapshot();
    assert.equal(afterCommit.plan.scopeStatus, "unknown", "member inclusion does not confirm family completeness");
    assert.deepEqual(afterCommit.facts, {}, "member inclusion does not allocate financial facts");
    assert.equal(afterCommit.revisions[1].command, "set-household-member-inclusion");
    const replay = await catalog.execute("household.commit_member_inclusion", {
      candidateId: candidate.candidateId,
      confirmationToken: candidate.confirmationToken
    }, { ...context, runId: "replay-inclusion", userConfirmed: true });
    assert.equal(replay.result.replayed, true);
    assert.equal(replay.result.receipt.receiptId, committed.result.receipt.receiptId);

    const stale = await catalog.execute("household.prepare_member_inclusion", {
      personId: memberId,
      planningInclusion: "excluded"
    }, { ...context, runId: "prepare-stale-exclusion", explicitUserAction: true });
    await catalog.execute("plan.confirm_scope", {
      scopeStatus: "partial",
      confirmationLabel: "只整理目前明確列出的部分範圍"
    }, { ...context, runId: "scope-updated-separately", userConfirmed: true });
    await assert.rejects(catalog.execute("household.commit_member_inclusion", {
      candidateId: stale.result.candidate.candidateId,
      confirmationToken: stale.result.candidate.confirmationToken
    }, { ...context, runId: "stale-confirm", userConfirmed: true }),
    (error) => error instanceof CapabilityError && error.status === "conflict");
    await catalog.execute("household.discard_member_inclusion", {
      candidateId: stale.result.candidate.candidateId
    }, { ...context, runId: "discard-stale", explicitUserAction: true });

    const reopened = await createLocalStore(directory);
    const reopenedSnapshot = await reopened.getSnapshot();
    assert.equal(reopenedSnapshot.members[0].planningInclusion, "included");
    assert.equal(reopenedSnapshot.plan.scopeStatus, "partial");
    assert.equal(reopenedSnapshot.revisions.length, 3);
    const persisted = JSON.parse(await readFile(path.join(directory, "northstar-v4.json"), "utf8"));
    assert.equal(persisted.revisions[1].members[0].planningInclusion, "included");
    assert.equal(persisted.revisions[0].members[0].planningInclusion, "unknown");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});
