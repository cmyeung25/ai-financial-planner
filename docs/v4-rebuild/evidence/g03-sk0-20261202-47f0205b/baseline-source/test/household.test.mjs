import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { CapabilityError, createCapabilityCatalog } from "../src/platform/capabilities.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporaryRoot = path.join(rootDirectory, ".test-data");

test("a clearly stated child relation saves with age evidence but does not infer household scope", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "household-member-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store, getCandidate: () => null, getScenarioCandidate: () => null });
    const saveFromText = (sourceExcerpt, runId = "synthetic-child-turn") => catalog.execute("household.save_member_from_conversation", {
      sourceExcerpt
    }, { planId: "plan-local-default", runId, currentUserText: sourceExcerpt });

    const thirdParty = await saveFromText("請記錄家庭關係：我朋友個BB而家三個月大", "third-party-child-turn");
    assert.equal(thirdParty.result.status, "needs_review");
    assert.deepEqual((await store.getSnapshot()).members, [], "third-party relationships are not saved as the user's household");
    const ambiguous = await saveFromText("請記錄家庭關係：BB而家大約三個月大", "ambiguous-child-turn");
    assert.equal(ambiguous.result.status, "needs_review");
    assert.deepEqual((await store.getSnapshot()).members, [], "an unclear relationship does not create a member");

    const sourceExcerpt = "請記錄子女關係：我個BB而家大約三個月大";
    const saved = await saveFromText(sourceExcerpt);
    assert.equal(saved.result.status, "saved");
    assert.equal(saved.result.member.relationship, "child");
    assert.deepEqual(saved.result.member.ageObservation, {
      amount: "3", unit: "months", precision: "approximate", asOf: saved.result.member.ageObservation.asOf
    });
    assert.equal(Number.isNaN(Date.parse(saved.result.member.ageObservation.asOf)), false);
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.plan.revisionNumber, 1);
    assert.equal(snapshot.plan.scopeStatus, "unknown");
    assert.equal(snapshot.plan.householdCompleteness, "unknown");
    assert.deepEqual(snapshot.facts, {});
    assert.equal(snapshot.members.length, 1);
    const replay = await saveFromText(sourceExcerpt);
    assert.equal(replay.result.status, "already_saved");
    assert.equal((await store.getSnapshot()).plan.revisionNumber, 1, "replaying the same turn does not duplicate the relation");
    assert.equal((await readFile(store.filePath, "utf8")).includes(sourceExcerpt), false,
      "the saved record keeps an opaque source reference rather than the conversation excerpt");
    await assert.rejects(catalog.execute("household.save_member_from_conversation", {
      sourceExcerpt, name: "invented identity"
    }, { planId: "plan-local-default", runId: "invalid-child-input", currentUserText: sourceExcerpt }),
    (error) => error instanceof CapabilityError && error.status === "invalid");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});
test("explicit first-person partner relation saves without changing finance or plan scope", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "household-partner-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store, getCandidate: () => null, getScenarioCandidate: () => null });
    const sourceExcerpt = "請記錄伴侶關係：我個伴侶";
    const context = {
      planId: "plan-local-default",
      runId: "synthetic-partner-turn",
      currentUserText: sourceExcerpt
    };

    const thirdParty = await catalog.execute("household.save_member_from_conversation", {
      sourceExcerpt: "請記錄家庭關係：我朋友的伴侶"
    }, { ...context, currentUserText: "請記錄家庭關係：我朋友的伴侶" });
    assert.equal(thirdParty.result.status, "needs_review");
    assert.deepEqual((await store.getSnapshot()).members, []);

    const committed = await catalog.execute("household.save_member_from_conversation", { sourceExcerpt }, context);
    assert.equal(committed.result.status, "saved");
    assert.equal(committed.result.member.relationship, "partner");
    assert.equal(committed.result.member.ageObservation, null);
    const after = await store.getSnapshot();
    assert.equal(after.plan.revisionNumber, 1);
    assert.equal(after.plan.scopeStatus, "unknown");
    assert.equal(after.plan.householdCompleteness, "unknown");
    assert.deepEqual(after.facts, {});
    assert.equal(committed.result.member.planningInclusion, "unknown");
    assert.equal(Object.hasOwn(committed.result.member, "name"), false);
    assert.equal(Object.hasOwn(committed.result.member, "birthDate"), false);

    assert.equal(after.plan.scopeStatus, "unknown");
    assert.deepEqual(after.facts, {});
    assert.equal(after.members[0].relationship, "partner");
    assert.equal(after.members[0].ageObservation, null);
    assert.equal((await readFile(store.filePath, "utf8")).includes(sourceExcerpt), false);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("household roster completeness is explicit, independent from plan scope, and reset by relationship changes", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "household-completeness-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store, getCandidate: () => null, getScenarioCandidate: () => null });
    const initial = await store.getSnapshot();
    assert.equal(initial.plan.householdCompleteness, "unknown");
    assert.equal(initial.plan.scopeStatus, "unknown");

    await assert.rejects(catalog.execute("household.confirm_completeness", {
      householdCompleteness: "confirmed"
    }, { planId: "plan-local-default", runId: "synthetic-completeness-unconfirmed" }),
    (error) => error instanceof CapabilityError && error.status === "needs_confirmation");

    const partial = await catalog.execute("household.confirm_completeness", {
      householdCompleteness: "partial"
    }, {
      planId: "plan-local-default",
      runId: "synthetic-completeness-partial",
      explicitUserAction: true,
      userConfirmed: true
    });
    assert.equal(partial.result.receipt.status, "saved");
    assert.deepEqual(partial.result.receipt.changedFields[0], {
      fieldId: "household_completeness",
      certainty: "confirmed",
      status: "partial",
      sourceLabel: "你在 Canvas 確認家庭成員清單狀態"
    });
    assert.equal(partial.result.revision.scopeStatus, "unknown");

    const scope = await catalog.execute("plan.confirm_scope", {
      scopeStatus: "confirmed",
      confirmationLabel: "已確認目前已包括所有希望納入的計劃成員"
    }, {
      planId: "plan-local-default",
      runId: "synthetic-completeness-scope",
      userConfirmed: true
    });
    const scopedSnapshot = await store.getSnapshot();
    assert.equal(scopedSnapshot.plan.scopeStatus, "confirmed");
    assert.equal(scopedSnapshot.plan.householdCompleteness, "partial");
    assert.equal(scope.result.receipt.status, "saved");

    const complete = await catalog.execute("household.confirm_completeness", {
      householdCompleteness: "confirmed"
    }, {
      planId: "plan-local-default",
      runId: "synthetic-completeness-confirmed",
      explicitUserAction: true,
      userConfirmed: true
    });
    assert.equal(complete.result.revision.scopeStatus, "confirmed");
    assert.equal(complete.result.revision.householdCompleteness, "confirmed");
    const beforeMemberChange = await store.getSnapshot();

    const sourceExcerpt = "請記錄子女關係：我個BB而家大約三個月大";
    const memberContext = {
      planId: "plan-local-default",
      runId: "synthetic-completeness-add-member",
      currentUserText: sourceExcerpt
    };
    const member = await catalog.execute("household.save_member_from_conversation", { sourceExcerpt }, memberContext);
    assert.equal(member.result.status, "saved");
    const afterMemberChange = await store.getSnapshot();
    assert.equal(afterMemberChange.plan.scopeStatus, "confirmed");
    assert.equal(afterMemberChange.plan.householdCompleteness, "unknown", "adding a family relationship invalidates the previous roster-completeness confirmation");
    assert.ok(member.result.receipt.changedFields.some((field) => field.fieldId === "household_completeness" && field.status === "unknown"),
      "the member receipt records why the earlier completeness claim was cleared");
    assert.deepEqual(afterMemberChange.facts, beforeMemberChange.facts);

    const reasserted = await catalog.execute("household.confirm_completeness", {
      householdCompleteness: "confirmed"
    }, {
      planId: "plan-local-default",
      runId: "synthetic-completeness-reasserted",
      explicitUserAction: true,
      userConfirmed: true
    });
    const removalContext = { ...memberContext, runId: "synthetic-completeness-remove-member" };
    const removal = await catalog.execute("household.prepare_member_removal", {
      personId: member.result.member.personId
    }, { ...removalContext, explicitUserAction: true });
    const removed = await catalog.execute("household.commit_member_removal", {
      candidateId: removal.result.candidate.candidateId,
      confirmationToken: removal.result.candidate.confirmationToken
    }, { ...removalContext, userConfirmed: true });
    assert.equal(removed.result.revision.scopeStatus, "confirmed");
    assert.equal(removed.result.revision.householdCompleteness, "unknown", "removing a family relationship invalidates the prior roster-completeness confirmation");
    assert.deepEqual(removed.result.revision.facts, {});
    assert.deepEqual(removed.result.receipt.changedFields[1], {
      fieldId: "household_completeness",
      certainty: "unknown",
      status: "unknown",
      sourceLabel: "家庭關係清單有變更，原確認已清除"
    });
    assert.equal(reasserted.result.revision.householdCompleteness, "confirmed");

    const reopened = await createLocalStore(directory);
    const saved = await reopened.getSnapshot();
    assert.equal(saved.plan.scopeStatus, "confirmed");
    assert.equal(saved.plan.householdCompleteness, "unknown");
    assert.equal(saved.members.length, 0);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});
