import test from "node:test";
import assert from "node:assert/strict";
import { compareReviewProgress } from "../src/domain/review-progress-comparison.mjs";

const baselineAt = "2026-10-01T00:00:00.000Z";
const beforeBaselineAt = "2026-09-30T12:00:00.000Z";
const afterBaselineAt = "2026-10-02T00:00:00.000Z";
const laterAt = "2026-10-03T00:00:00.000Z";

function goalRevision(goalId, revisionNumber, goalRevisionId, description, confirmedAt) {
  return {
    goalId, revisionNumber, goalRevisionId, description, category: "other", status: "active", priority: null,
    targetPeriod: null, financialTarget: null, relatedPersonIds: [], dependsOnGoalIds: [], confirmedAt
  };
}

test("review progress compares linked Goal revisions and saved ActionItem history with bounded cursors", () => {
  const baselineReview = {
    reviewSessionId: "review-baseline",
    status: "completed",
    completedAt: baselineAt,
    goalRevisionRefs: [
      { goalId: "goal-a", goalRevisionId: "goal-a-r1" },
      { goalId: "goal-b", goalRevisionId: "goal-b-r1" }
    ]
  };
  const goalRevisions = [
    goalRevision("goal-a", 1, "goal-a-r1", "Save for a home", beforeBaselineAt),
    goalRevision("goal-a", 2, "goal-a-r2", "Save for a home deposit", afterBaselineAt),
    goalRevision("goal-b", 1, "goal-b-r1", "Review retirement options", beforeBaselineAt),
    goalRevision("goal-b", 2, "goal-b-r2", "Review retirement options", afterBaselineAt),
    goalRevision("goal-c-old", 1, "goal-c-r1", "Existing unlinked goal", beforeBaselineAt),
    goalRevision("goal-d-new", 1, "goal-d-r1", "New goal", afterBaselineAt)
  ];
  const goals = [
    { goalId: "goal-a", currentRevisionId: "goal-a-r2", createdAt: beforeBaselineAt },
    { goalId: "goal-b", currentRevisionId: "goal-b-r2", createdAt: beforeBaselineAt },
    { goalId: "goal-c-old", currentRevisionId: "goal-c-r1", createdAt: beforeBaselineAt },
    { goalId: "goal-d-new", currentRevisionId: "goal-d-r1", createdAt: afterBaselineAt }
  ];
  const actionItems = [
    {
      actionItemId: "action-baseline", reviewSessionId: baselineReview.reviewSessionId, text: "Check the savings plan",
      goalIds: ["goal-a"], createdAt: baselineAt, status: "in_progress",
      statusHistory: [
        { status: "open", changedAt: baselineAt },
        { status: "in_progress", changedAt: afterBaselineAt }
      ]
    },
    {
      actionItemId: "action-existing", reviewSessionId: "review-earlier", text: "Update the paperwork",
      goalIds: [], createdAt: beforeBaselineAt, status: "completed",
      statusHistory: [
        { status: "open", changedAt: beforeBaselineAt },
        { status: "completed", changedAt: laterAt }
      ]
    },
    {
      actionItemId: "action-new", reviewSessionId: "review-later", text: "Collect a new statement",
      goalIds: [], createdAt: laterAt, status: "open",
      statusHistory: [{ status: "open", changedAt: laterAt }]
    },
    {
      actionItemId: "action-boundary", reviewSessionId: "review-earlier", text: "Check the date",
      goalIds: [], createdAt: beforeBaselineAt, status: "deferred",
      statusHistory: [
        { status: "open", changedAt: beforeBaselineAt },
        { status: "deferred", changedAt: baselineAt }
      ]
    }
  ];

  const firstPage = compareReviewProgress({ baselineReview, goals, goalRevisions, actionItems, goalLimit: 1, limit: 1 });
  assert.equal(firstPage.comparisonStatus, "compared");
  assert.equal(firstPage.goals.changedCount, 1);
  assert.equal(firstPage.goals.reaffirmedCount, 1);
  assert.equal(firstPage.goals.addedSinceBaselineCount, 1);
  assert.equal(firstPage.goals.outsideBaselineCount, 1);
  assert.equal(firstPage.goals.totalChanges, 3);
  assert.equal(firstPage.goals.changes.length, 1);
  assert.equal(firstPage.goals.changes[0].changeType, "reaffirmed");
  assert.equal(firstPage.goals.page.hasMore, true);
  assert.deepEqual(firstPage.goals.page.nextCursor, { beforeGoalId: firstPage.goals.changes[0].goalId });

  const secondGoalPage = compareReviewProgress({
    baselineReview, goals, goalRevisions, actionItems, goalLimit: 1,
    beforeGoalId: firstPage.goals.page.nextCursor.beforeGoalId
  });
  assert.equal(secondGoalPage.goals.changes.length, 1);
  assert.equal(secondGoalPage.goals.changes[0].changeType, "changed");

  assert.equal(firstPage.actions.statusChangedCount, 2);
  assert.equal(firstPage.actions.addedSinceBaselineCount, 1);
  assert.equal(firstPage.actions.boundaryUncertainCount, 1);
  assert.equal(firstPage.actions.totalChanges, 3);
  assert.equal(firstPage.actions.changes[0].changeType, "added_since_baseline");
  assert.equal(firstPage.actions.page.hasMore, true);
  assert.deepEqual(firstPage.actions.page.nextCursor, {
    beforeCreatedAt: firstPage.actions.changes[0].createdAt,
    beforeActionItemId: firstPage.actions.changes[0].actionItemId
  });

  const secondActionPage = compareReviewProgress({
    baselineReview, goals, goalRevisions, actionItems, limit: 1,
    beforeCreatedAt: firstPage.actions.page.nextCursor.beforeCreatedAt,
    beforeActionItemId: firstPage.actions.page.nextCursor.beforeActionItemId
  });
  assert.equal(secondActionPage.actions.changes.length, 1);
  assert.equal(secondActionPage.actions.changes[0].changeType, "status_changed");
  assert.equal(secondActionPage.actions.changes[0].statusAtBaseline, "open");
  assert.equal(secondActionPage.readOnly, true);
  assert.equal(Object.hasOwn(secondActionPage, "financialImpact"), false);
});
