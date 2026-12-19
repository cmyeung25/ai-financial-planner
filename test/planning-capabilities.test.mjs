import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCapabilityCatalog, CapabilityError } from "../src/platform/capabilities.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";

const temporaryRoot = path.join(os.tmpdir(), "northstar-v4-planning-capabilities-");

function makeCatalog(store, conversationId) {
  const candidates = new Map();
  const actualCandidates = new Map();
  return createCapabilityCatalog({
    store,
    getCandidate: (id) => candidates.get(id) ?? null,
    setCandidate: (candidate) => candidates.set(candidate.candidateId, candidate),
    getScenarioCandidate: () => null,
    getActualCandidate: (id) => actualCandidates.get(id) ?? null,
    setActualCandidate: (candidate) => actualCandidates.set(candidate.candidateId, candidate),
    getActiveConversationId: () => conversationId,
    listConversationIds: async () => [conversationId]
  });
}

function context(runId, extra = {}) {
  return { planId: "plan-local-default", runId, ...extra };
}

function hongKongToday() {
  const values = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date()).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

test("coverage reports holistic and Goal readiness as not assessed while no approved policy exists", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "coverage-no-approved-policy-"));
  const conversationId = "conversation-synthetic-coverage-readiness";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const initial = await catalog.execute("planning.get_coverage", {}, context("coverage-empty-policy-registry"));
    assert.equal(initial.result.analysisReadiness.resultAuthority, "data_requirement_coverage_only");
    assert.equal(initial.result.analysisReadiness.policyRegistryId, "northstar-financial-data-requirement-policies");
    assert.equal(initial.result.analysisReadiness.policyRegistryVersion, "1.1.0");
    assert.equal(initial.result.analysisReadiness.holisticReview.status, "not_assessed");
    assert.equal(initial.result.analysisReadiness.holisticReview.reasonCode, "no_approved_profile_readiness_policy");
    assert.equal(initial.result.financialProfile.completenessAssessment.status, "not_assessed");

    const goalDraft = await catalog.execute("goals.prepare", {
      description: "逐步整理退休方向", category: "retirement", priority: null, targetPeriod: null, financialTarget: null
    }, context("coverage-retirement-goal-prepare"));
    await catalog.execute("goals.confirm", { draftId: goalDraft.result.draftId },
      context("coverage-retirement-goal-confirm", { userConfirmed: true }));

    const withGoal = await catalog.execute("planning.get_coverage", {}, context("coverage-goal-policy-unset"));
    assert.equal(withGoal.result.analysisReadiness.holisticReview.status, "not_assessed");
    assert.equal(withGoal.result.analysisReadiness.goals.length, 1);
    assert.equal(withGoal.result.analysisReadiness.goals[0].goalCategory, "retirement");
    assert.equal(withGoal.result.analysisReadiness.goals[0].status, "not_assessed");
    assert.equal(withGoal.result.analysisReadiness.goals[0].reasonCode, "no_approved_goal_readiness_policy");
    assert.deepEqual(withGoal.result.analysisReadiness.goals[0].calculationReadiness,
      { status: "not_assessed", reasonCode: "no_approved_goal_calculation_policy" });
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("Goal review history filters explicit links, limits summaries, and pages without transcripts", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "goal-review-history-capability-"));
  const conversationId = "conversation-synthetic-goal-review-history";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    async function saveGoal(prefix, description, category) {
      const prepared = await catalog.execute("goals.prepare", {
        description, category, priority: null, targetPeriod: null, financialTarget: null
      }, context(`${prefix}-prepare`));
      const saved = await catalog.execute("goals.confirm", { draftId: prepared.result.draftId },
        context(`${prefix}-confirm`, { userConfirmed: true }));
      return saved.result.goalRevision;
    }
    async function completeReview(prefix, kind, goalRevisions) {
      const started = await catalog.execute("reviews.start", {
        kind, focus: `Synthetic review ${prefix}`
      }, context(`${prefix}-start`, { explicitUserAction: true }));
      const reviewSessionId = started.result.reviewSession.reviewSessionId;
      await catalog.execute("reviews.link_context", {
        reviewSessionId,
        goalRevisionRefs: goalRevisions.map(({ goalId, goalRevisionId }) => ({ goalId, goalRevisionId })),
        projectionRunIds: []
      }, context(`${prefix}-link`));
      const goalIds = goalRevisions.map(({ goalId }) => goalId);
      const summary = await catalog.execute("reviews.prepare_summary", {
        reviewSessionId,
        overview: `Synthetic confirmed overview ${prefix}`,
        confirmedDecisions: goalIds.map((goalId) => ({ text: `Decision ${prefix} ${goalId}`, goalIds: [goalId], projectionRunId: null })),
        nextSteps: goalIds.map((goalId) => `Next ${prefix} ${goalId}`),
        nextStepGoalIds: goalIds.map((goalId) => [goalId]),
        reviewedFactIds: [], reviewedObservationIds: [], reviewedAssumptionIds: []
      }, context(`${prefix}-summary-prepare`));
      await catalog.execute("reviews.confirm_summary", { reviewSessionId, draftId: summary.result.draftId },
        context(`${prefix}-summary-confirm`, { userConfirmed: true }));
      return reviewSessionId;
    }

    const housingGoal = await saveGoal("history-housing", "了解住屋安排", "housing");
    const educationGoal = await saveGoal("history-education", "了解教育安排", "education");
    const housingReviewId = await completeReview("history-housing-review", "goal_review", [housingGoal]);
    const multiGoalReviewId = await completeReview("history-plan-review", "periodic_review", [housingGoal, educationGoal]);
    await completeReview("history-education-review", "goal_review", [educationGoal]);

    const fullHistory = await catalog.execute("planning.get_goal_review_history", {
      goalId: housingGoal.goalId
    }, context("history-housing-list"));
    assert.equal(fullHistory.result.type, "goal-review-history");
    assert.equal(fullHistory.result.goal.goalId, housingGoal.goalId);
    assert.equal(fullHistory.result.sessions.length, 2);
    assert.equal(fullHistory.result.transcriptIncluded, false);
    assert.deepEqual(new Set(fullHistory.result.sessions.map(({ reviewSession }) => reviewSession.reviewSessionId)),
      new Set([housingReviewId, multiGoalReviewId]));
    const overviewBySession = Object.fromEntries(fullHistory.result.sessions.map(({ reviewSession, confirmedGoalReviewOverview }) =>
      [reviewSession.reviewSessionId, confirmedGoalReviewOverview]));
    assert.match(overviewBySession[housingReviewId].text, /history-housing-review/u);
    assert.equal(overviewBySession[multiGoalReviewId], null,
      "a multi-Goal review must not be represented as a single-Goal overview");
    for (const session of fullHistory.result.sessions) {
      assert.ok(session.goalRevisions.every((revision) => revision.goalRevisionId === housingGoal.goalRevisionId));
      assert.ok(session.confirmedDecisions.every((decision) => decision.text.includes(housingGoal.goalId)));
      assert.ok(session.acceptedActions.every((action) => action.text.includes(housingGoal.goalId)));
      assert.equal(Object.hasOwn(session, "transcript"), false);
    }

    const firstPage = await catalog.execute("planning.get_goal_review_history", {
      goalId: housingGoal.goalId, limit: 1
    }, context("history-housing-page-one"));
    assert.equal(firstPage.result.sessions.length, 1);
    assert.equal(firstPage.result.page.hasMore, true);
    const nextPage = await catalog.execute("planning.get_goal_review_history", {
      goalId: housingGoal.goalId, limit: 1, ...firstPage.result.page.nextCursor
    }, context("history-housing-page-two"));
    assert.equal(nextPage.result.sessions.length, 1);
    assert.equal(nextPage.result.page.hasMore, false);
    assert.notEqual(nextPage.result.sessions[0].reviewSession.reviewSessionId,
      firstPage.result.sessions[0].reviewSession.reviewSessionId);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("a goal-led review links its goals and saved insufficient projection", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "review-goal-projection-"));
  const conversationId = "conversation-synthetic-planning-lifecycle";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const base = await store.getSnapshot();
    assert.equal(base.plan.goalDiscoveryState, "not_discussed");

    const started = await catalog.execute("reviews.start", {
      kind: "initial_planning", focus: "先了解現況，也探索有沒有值得持續跟進的方向"
    }, context("review-start", { explicitUserAction: true }));
    assert.equal(started.result.reviewSession.status, "open");
    assert.equal(started.result.reviewSession.goalRevisionRefs.length, 0,
      "an initial review can begin before the user has a goal");

    const goalInputs = [
      { description: "考慮置業，但想先了解對長期資本的影響", category: "housing" },
      { description: "希望逐步規劃退休生活", category: "retirement" }
    ];
    const savedGoals = [];
    for (const [index, goal] of goalInputs.entries()) {
      const prepared = await catalog.execute("goals.prepare", {
        ...goal, priority: null, targetPeriod: null, financialTarget: null
      }, context(`goal-prepare-${index}`));
      assert.equal(prepared.result.persisted, false);
      assert.equal((await store.getSnapshot()).planning.goals.length, index,
        "a Goal candidate must stay session-only until confirmation");
      if (index === 0) {
        await assert.rejects(catalog.execute("goals.confirm", { draftId: prepared.result.draftId }, context("goal-confirm-denied")),
          (error) => error instanceof CapabilityError && error.status === "invalid");
      }
      const confirmed = await catalog.execute("goals.confirm", { draftId: prepared.result.draftId },
        context(`goal-confirm-${index}`, { userConfirmed: true }));
      savedGoals.push(confirmed.result.goalRevision);
    }
    const goalState = await catalog.execute("planning.get_goals", {}, context("goals-list"));
    assert.equal(goalState.result.goalDiscoveryState, "goal_led");
    assert.equal(goalState.result.goals.length, 2);

    const itemSave = await catalog.execute("financial_items.prepare", {
      kind: "asset", category: "deposit", label: "Synthetic reserve", currency: "HKD",
      liquidityClass: "immediate", investabilityClass: "unknown", encumbranceStatus: "unencumbered",
      securedByFinancialItemId: null
    }, context("asset-prepare"));
    assert.equal(itemSave.result.type, "financial-item-save");
    const financialItem = itemSave.result.financialItem;

    const observationSave = await catalog.execute("balance_observations.prepare_batch", { observations: [{
      financialItemId: financialItem.financialItemId, amountMinor: "15000000", currency: "HKD",
      asOfDate: "2026-10-31", ownerId: "person-self", payerId: null
    }] }, context("balance-prepare"));
    assert.equal(observationSave.result.type, "balance-observation-batch-save");
    const observation = observationSave.result.observations[0];

    const projectionDraft = await catalog.execute("projection.prepare", {
      variant: "portfolio", startMonth: "2026-10", endMonth: "2026-12",
      goalRevisionRefs: savedGoals.map((goal) => ({ goalId: goal.goalId, goalRevisionId: goal.goalRevisionId })),
      scenarioId: null, assumptions: []
    }, context("projection-prepare"));
    assert.equal(projectionDraft.result.persisted, false);
    assert.equal(projectionDraft.result.candidate.policyReviewStatus, "pending_independent_review");
    const projectionSave = await catalog.execute("projection.confirm", {
      draftId: projectionDraft.result.candidate.draftId,
      confirmationToken: projectionDraft.result.candidate.confirmationToken
    }, context("projection-confirm", { userConfirmed: true }));
    const projection = projectionSave.result.projectionRun;
    assert.equal(projection.variant, "portfolio");
    assert.equal(projection.status, "insufficient");
    assert.ok(projection.metrics.every((metric) => metric.points.every((point) => !Object.hasOwn(point, "valueMinor"))),
      "unapproved capital policy must not emit authoritative numbers");

    const beforeSummary = (await store.getSnapshot()).planning.reviewSessions[0];
    assert.equal(beforeSummary.status, "open");
    assert.equal(beforeSummary.goalRevisionRefs.length, 2);
    assert.deepEqual(beforeSummary.projectionRunIds, [projection.projectionRunId]);

    const summaryDraft = await catalog.execute("reviews.prepare_summary", {
      reviewSessionId: beforeSummary.reviewSessionId,
      overview: "已記錄兩個方向和一項估算餘額；資本投影仍缺少經審批的計算政策。",
      confirmedDecisions: [{
        text: "下一次先補充置業時間和其他資產負債資料。",
        goalIds: savedGoals.map((goal) => goal.goalId), projectionRunId: projection.projectionRunId
      }],
      nextSteps: ["整理仍未收集的資料，再回來檢視兩個方向。", "確認下一次回訪想優先處理的方向。"],
      reviewedFactIds: [], reviewedObservationIds: [observation.observationId], reviewedAssumptionIds: []
    }, context("review-summary-prepare"));
    assert.equal(summaryDraft.result.persisted, false);
    await assert.rejects(catalog.execute("reviews.confirm_summary", {
      reviewSessionId: beforeSummary.reviewSessionId, draftId: summaryDraft.result.draftId
    }, context("review-summary-denied")), (error) => error instanceof CapabilityError && error.status === "invalid");
    const summarySave = await catalog.execute("reviews.confirm_summary", {
      reviewSessionId: beforeSummary.reviewSessionId, draftId: summaryDraft.result.draftId
    }, context("review-summary-confirm", { userConfirmed: true }));
    assert.equal(summarySave.result.reviewSession.status, "completed");
    assert.equal(summarySave.result.reviewSession.summary.reviewedObservationIds[0], observation.observationId);
    assert.equal(summarySave.result.reviewSession.summary.actionItemIds.length, 2);
    const actionList = await catalog.execute("action_items.list", {}, context("action-list"));
    assert.equal(actionList.result.items.length, 2);
    const action = actionList.result.items[0];
    assert.equal(action.status, "open");
    assert.equal(action.reviewSessionId, beforeSummary.reviewSessionId);
    assert.deepEqual(action.goalIds, []);
    assert.equal(action.dueDate, null);
    assert.deepEqual(action.statusHistory, [{ status: "open", changedAt: action.createdAt }]);

    const planRevisionBeforeActionUpdate = (await store.getSnapshot()).plan.activeRevisionId;
    const updateContext = context("action-item-start", { userConfirmed: true });
    await assert.rejects(catalog.execute("action_items.update_status", {
      actionItemId: action.actionItemId, status: "in_progress", expectedUpdatedAt: action.updatedAt
    }, context("action-item-unconfirmed")), (error) => error instanceof CapabilityError && error.status === "invalid");
    const statusSave = await catalog.execute("action_items.update_status", {
      actionItemId: action.actionItemId, status: "in_progress", expectedUpdatedAt: action.updatedAt
    }, updateContext);
    assert.equal(statusSave.result.actionItem.status, "in_progress");
    assert.equal(statusSave.result.actionItem.statusHistory.length, 2);
    assert.equal(statusSave.result.actionItem.statusHistory[1].status, "in_progress");
    const statusReplay = await catalog.execute("action_items.update_status", {
      actionItemId: action.actionItemId, status: "in_progress", expectedUpdatedAt: action.updatedAt
    }, updateContext);
    assert.equal(statusReplay.result.replayed, true);
    await assert.rejects(catalog.execute("action_items.update_status", {
      actionItemId: action.actionItemId, status: "completed", expectedUpdatedAt: action.updatedAt
    }, context("action-item-stale-update", { userConfirmed: true })),
    (error) => error instanceof CapabilityError && error.status === "conflict");
    assert.equal((await store.getSnapshot()).plan.activeRevisionId, planRevisionBeforeActionUpdate,
      "follow-up status changes do not create financial Plan revisions");
    assert.equal((await catalog.execute("reviews.list", {}, context("reviews-list"))).result.sessions[0].status, "completed");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("accepted review actions retain only explicit links to Goals linked in that review", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "review-action-goal-links-"));
  const reviewConversationId = "conversation-synthetic-action-goal-review";
  const otherConversationId = "conversation-synthetic-action-goal-other";
  try {
    const store = await createLocalStore(directory);
    const reviewCatalog = makeCatalog(store, reviewConversationId);
    const otherCatalog = makeCatalog(store, otherConversationId);
    const started = await reviewCatalog.execute("reviews.start", {
      kind: "initial_planning", focus: "整理退休目標和下一步"
    }, context("action-goal-review-start", { explicitUserAction: true }));
    const reviewSessionId = started.result.reviewSession.reviewSessionId;

    const saveGoal = async (catalog, suffix, description) => {
      const prepared = await catalog.execute("goals.prepare", {
        description, category: "retirement", priority: null, targetPeriod: null, financialTarget: null
      }, context("action-goal-prepare-" + suffix));
      const saved = await catalog.execute("goals.confirm", { draftId: prepared.result.draftId },
        context("action-goal-confirm-" + suffix, { userConfirmed: true }));
      return saved.result.goalRevision;
    };
    const linkedGoal = await saveGoal(reviewCatalog, "linked", "逐步規劃退休生活");
    const outsideGoal = await saveGoal(otherCatalog, "outside", "了解另一項退休安排");
    const reviewAfterGoals = (await store.getSnapshot()).planning.reviewSessions.find((item) => item.reviewSessionId === reviewSessionId);
    assert.deepEqual(reviewAfterGoals.goalRevisionRefs.map((ref) => ref.goalId), [linkedGoal.goalId]);

    const draftInput = {
      reviewSessionId,
      overview: "已確認退休方向和下一步。",
      confirmedDecisions: [],
      nextSteps: ["整理退休收入資料。", "下次回訪時檢視已有資料。"],
      nextStepGoalIds: [[linkedGoal.goalId], []],
      reviewedFactIds: [],
      reviewedObservationIds: [],
      reviewedAssumptionIds: []
    };
    await assert.rejects(reviewCatalog.execute("reviews.prepare_summary", {
      ...draftInput, nextStepGoalIds: [[outsideGoal.goalId], []]
    }, context("action-goal-invalid-unlinked")),
    (error) => error instanceof CapabilityError && error.status === "invalid");

    const invalidStoreSave = await store.completeReviewSession({
      reviewSessionId,
      summaryDraft: { ...draftInput, nextStepGoalIds: [[outsideGoal.goalId], []] },
      expectedRevisionId: (await store.getSnapshot()).plan.activeRevisionId,
      idempotencyKey: "action-goal-direct-store-invalid",
      payloadHash: "action-goal-direct-store-invalid".padEnd(64, "x")
    });
    assert.equal(invalidStoreSave.status, "invalid");
    assert.equal((await store.getSnapshot()).planning.reviewSessions.find((item) => item.reviewSessionId === reviewSessionId).status, "open");

    const candidate = await reviewCatalog.execute("reviews.prepare_summary", draftInput, context("action-goal-valid-candidate"));
    assert.equal(candidate.result.persisted, false);
    assert.deepEqual(candidate.result.summary.nextStepGoalIds, [[linkedGoal.goalId], []]);
    const saved = await reviewCatalog.execute("reviews.confirm_summary", {
      reviewSessionId, draftId: candidate.result.draftId
    }, context("action-goal-user-confirmed", { userConfirmed: true }));
    assert.equal(saved.result.reviewSession.status, "completed");
    const actions = await reviewCatalog.execute("action_items.list", {}, context("action-goal-list"));
    const linkedAction = actions.result.items.find((item) => item.text === "整理退休收入資料。");
    const unlinkedAction = actions.result.items.find((item) => item.text === "下次回訪時檢視已有資料。");
    assert.deepEqual(linkedAction?.goalIds, [linkedGoal.goalId]);
    assert.deepEqual(unlinkedAction?.goalIds, []);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("ReviewSession history uses a stable same-plan cursor across equal timestamps", async () => {
  const timestamp = "2026-11-19T08:30:00.000Z";
  const olderTimestamp = "2026-11-18T08:30:00.000Z";
  const snapshot = {
    plan: { planId: "plan-local-default", activeRevisionId: null },
    planning: { reviewSessions: [
      { reviewSessionId: "review-a", startedAt: timestamp, status: "completed" },
      { reviewSessionId: "review-c", startedAt: timestamp, status: "open" },
      { reviewSessionId: "review-b", startedAt: timestamp, status: "completed" },
      { reviewSessionId: "review-older", startedAt: olderTimestamp, status: "completed" }
    ] }
  };
  const store = { async getSnapshot() { return structuredClone(snapshot); } };
  const catalog = createCapabilityCatalog({ store });

  const first = await catalog.execute("reviews.list", { limit: 2 }, context("review-history-page-1"));
  assert.deepEqual(first.result.sessions.map((item) => item.reviewSessionId), ["review-c", "review-b"]);
  assert.deepEqual(first.result.page, {
    limit: 2,
    hasMore: true,
    nextCursor: { beforeStartedAt: timestamp, beforeReviewSessionId: "review-b" }
  });

  const second = await catalog.execute("reviews.list", {
    limit: 2,
    ...first.result.page.nextCursor
  }, context("review-history-page-2"));
  assert.deepEqual(second.result.sessions.map((item) => item.reviewSessionId), ["review-a", "review-older"]);
  assert.deepEqual(second.result.page, { limit: 2, hasMore: false, nextCursor: null });

  await assert.rejects(catalog.execute("reviews.list", {
    beforeStartedAt: timestamp
  }, context("review-history-partial-cursor")),
  (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("reviews.list", {
    beforeStartedAt: olderTimestamp, beforeReviewSessionId: "review-b"
  }, context("review-history-mismatched-cursor")),
  (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("reviews.list", {
    beforeStartedAt: timestamp, beforeReviewSessionId: "review-from-another-plan"
  }, context("review-history-cross-plan-cursor")),
  (error) => error instanceof CapabilityError && error.status === "invalid");
});

test("review comparison uses a completed review's exact end revision and stays read-only", async () => {
  let writes = 0;
  const review = {
    reviewSessionId: "review-synthetic-baseline",
    planId: "plan-local-default",
    kind: "periodic_review",
    status: "completed",
    completedAt: "2026-10-01T12:00:00.000Z",
    endRevisionId: "revision-synthetic-before",
    summary: { overview: "Synthetic reviewed summary" }
  };
  const snapshots = {
    "revision-synthetic-before": {
      revisionId: "revision-synthetic-before", revisionNumber: 1, createdAt: "2026-10-01T11:59:00.000Z",
      scopeStatus: "partial", householdCompleteness: "unknown", goalDiscoveryState: "exploring",
      facts: { monthly_income: { amountCents: "8000000", currency: "HKD", certainty: "estimate", validFrom: null, validTo: null, sourceLabel: "Synthetic" } },
      members: [], financialFactIds: ["fact-synthetic-before"], financialItemRevisionRefs: [], balanceObservationIds: []
    },
    "revision-synthetic-after": {
      revisionId: "revision-synthetic-after", revisionNumber: 2, createdAt: "2026-11-19T12:00:00.000Z",
      scopeStatus: "confirmed", householdCompleteness: "partial", goalDiscoveryState: "goal_led",
      facts: { monthly_income: { amountCents: "9000000", currency: "HKD", certainty: "confirmed", validFrom: null, validTo: null, sourceLabel: "Synthetic" } },
      members: [], financialFactIds: ["fact-synthetic-after"], financialItemRevisionRefs: [], balanceObservationIds: []
    }
  };
  const snapshot = {
    plan: { planId: "plan-local-default", activeRevisionId: "revision-synthetic-after" },
    revisions: Object.values(snapshots),
    planning: {
      reviewSessions: [review, { ...review, reviewSessionId: "review-synthetic-open", status: "open", summary: null }],
      financialFacts: [
        { factId: "fact-synthetic-before", fieldId: "monthly_income", value: "8000000", unit: "minor_currency_unit", currency: "HKD", cadence: "monthly", certainty: "estimate", temporalBasis: "current", validFrom: null, validTo: null, financialItemId: null, subjectId: null, ownerId: null, payerId: null, sourceLabel: "Synthetic" },
        { factId: "fact-synthetic-after", fieldId: "monthly_income", value: "9000000", unit: "minor_currency_unit", currency: "HKD", cadence: "monthly", certainty: "confirmed", temporalBasis: "current", validFrom: null, validTo: null, financialItemId: null, subjectId: null, ownerId: null, payerId: null, sourceLabel: "Synthetic" }
      ],
      financialItemRevisions: [],
      balanceObservations: []
    }
  };
  const store = {
    async getSnapshot() { return structuredClone(snapshot); },
    async getRevision(revisionId) { return structuredClone(snapshots[revisionId] ?? null); },
    async commitBudget() { writes += 1; throw new Error("review comparison must be read-only"); }
  };
  const catalog = makeCatalog(store, "conversation-synthetic-comparison");
  const compared = await catalog.execute("reviews.compare_plan_data", { reviewSessionId: review.reviewSessionId }, context("review-compare"));
  assert.equal(compared.status, "ok");
  assert.equal(compared.result.type, "review-plan-revision-comparison");
  assert.equal(compared.result.baselineReviewSession.reviewSessionId, review.reviewSessionId);
  assert.equal(compared.result.baselineRevision.revisionId, "revision-synthetic-before");
  assert.equal(compared.result.currentRevision.revisionId, "revision-synthetic-after");
  assert.equal(compared.result.financialRecordSnapshotStatus, "available");
  assert.equal(compared.result.legacyBudgetFieldChanges[0].after.amountCents, "9000000");
  assert.equal(compared.result.genericFinancialFacts.changed.length, 1);
  assert.equal(compared.result.readOnly, true);
  assert.equal(writes, 0);
  await assert.rejects(catalog.execute("reviews.compare_plan_data", { reviewSessionId: "review-synthetic-open" }, context("review-compare-open")),
    (error) => error instanceof CapabilityError && error.status === "unavailable");
  await assert.rejects(catalog.execute("reviews.compare_plan_data", { reviewSessionId: "review-not-here" }, context("review-compare-missing")),
    (error) => error instanceof CapabilityError && error.status === "unavailable");
});

test("completed review progress capability compares linked Goal revisions and keeps its cursors internal", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "review-progress-capability-"));
  const conversationId = "conversation-synthetic-review-progress";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const started = await catalog.execute("reviews.start", {
      kind: "initial_planning", focus: "整理儲備目標"
    }, context("review-progress-start", { explicitUserAction: true }));
    const goalDraft = await catalog.execute("goals.prepare", {
      description: "建立應急儲備", category: "emergency_reserve", priority: null,
      targetPeriod: null, financialTarget: null
    }, context("review-progress-goal-draft"));
    const goalSaved = await catalog.execute("goals.confirm", { draftId: goalDraft.result.draftId },
      context("review-progress-goal-confirm", { userConfirmed: true }));

    const summaryDraft = await catalog.execute("reviews.prepare_summary", {
      reviewSessionId: started.result.reviewSession.reviewSessionId,
      overview: "已記下目前想建立儲備的方向。",
      confirmedDecisions: [], nextSteps: [], reviewedFactIds: [], reviewedObservationIds: [], reviewedAssumptionIds: []
    }, context("review-progress-summary-draft"));
    const summarySaved = await catalog.execute("reviews.confirm_summary", {
      reviewSessionId: started.result.reviewSession.reviewSessionId, draftId: summaryDraft.result.draftId
    }, context("review-progress-summary-confirm", { userConfirmed: true }));
    assert.equal(summarySaved.result.reviewSession.status, "completed");

    const baselineGoal = goalSaved.result.goalRevision;
    const revisedGoal = {
      description: "建立六個月生活費的應急儲備", category: baselineGoal.category, status: baselineGoal.status,
      priority: baselineGoal.priority, targetPeriod: baselineGoal.targetPeriod, financialTarget: baselineGoal.financialTarget,
      relatedPersonIds: baselineGoal.relatedPersonIds, dependsOnGoalIds: baselineGoal.dependsOnGoalIds
    };
    const revisionDraft = await catalog.execute("goals.revise", {
      goalId: baselineGoal.goalId, expectedGoalRevisionId: baselineGoal.goalRevisionId, revision: revisedGoal
    }, context("review-progress-goal-revision", { explicitUserAction: true }));
    await catalog.execute("goals.revise", { draftId: revisionDraft.result.draftId },
      context("review-progress-goal-revision-confirm", { userConfirmed: true }));

    const newGoalDraft = await catalog.execute("goals.prepare", {
      description: "規劃進修開支", category: "education", priority: null, targetPeriod: null, financialTarget: null
    }, context("review-progress-new-goal-draft"));
    const newGoal = await catalog.execute("goals.confirm", { draftId: newGoalDraft.result.draftId },
      context("review-progress-new-goal-confirm", { userConfirmed: true }));

    const compared = await catalog.execute("reviews.compare_progress", {
      reviewSessionId: started.result.reviewSession.reviewSessionId
    }, context("review-progress-compare"));
    assert.equal(compared.result.comparisonStatus, "compared");
    assert.equal(compared.result.baselineReviewSession.reviewSessionId, started.result.reviewSession.reviewSessionId);
    assert.equal(compared.result.goals.changedCount, 1);
    assert.equal(compared.result.goals.addedSinceBaselineCount, 1);
    assert.equal(compared.result.goals.changes[0].current.description, revisedGoal.description);
    assert.equal(compared.result.goals.changes.some((item) => item.goalId === newGoal.result.goal.goalId), false,
      "new Goal details stay out of the comparison payload");
    assert.equal(compared.result.actions.totalChanges, 0);
    assert.equal(compared.result.readOnly, true);
    assert.equal(Object.hasOwn(compared.result.goals.page, "cursorValid"), false);
    assert.equal(Object.hasOwn(compared.result.actions.page, "cursorValid"), false);
    await assert.rejects(catalog.execute("reviews.compare_progress", {
      reviewSessionId: started.result.reviewSession.reviewSessionId, beforeGoalId: "goal-not-in-comparison"
    }, context("review-progress-invalid-cursor")), (error) => error instanceof CapabilityError && error.status === "invalid");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("ActionItem history uses immutable creation order and a same-plan cursor", async () => {
  const timestamp = "2026-11-19T08:30:00.000Z";
  const olderTimestamp = "2026-11-18T08:30:00.000Z";
  const snapshot = {
    plan: { planId: "plan-local-default", activeRevisionId: null },
    planning: { actionItems: [
      { actionItemId: "action-a", createdAt: timestamp, updatedAt: "2026-11-19T10:00:00.000Z", status: "completed" },
      { actionItemId: "action-c", createdAt: timestamp, updatedAt: timestamp, status: "open" },
      { actionItemId: "action-b", createdAt: timestamp, updatedAt: timestamp, status: "deferred" },
      { actionItemId: "action-older", createdAt: olderTimestamp, updatedAt: olderTimestamp, status: "open" }
    ] }
  };
  const store = { async getSnapshot() { return structuredClone(snapshot); } };
  const catalog = createCapabilityCatalog({ store });

  const first = await catalog.execute("action_items.list", { limit: 2 }, context("action-history-page-1"));
  assert.deepEqual(first.result.items.map((item) => item.actionItemId), ["action-c", "action-b"],
    "status updates do not reorder the immutable creation-time history");
  assert.equal(first.result.itemCount, 4);
  assert.deepEqual(first.result.page, {
    limit: 2,
    hasMore: true,
    nextCursor: { beforeCreatedAt: timestamp, beforeActionItemId: "action-b" }
  });

  const second = await catalog.execute("action_items.list", {
    limit: 2,
    ...first.result.page.nextCursor
  }, context("action-history-page-2"));
  assert.deepEqual(second.result.items.map((item) => item.actionItemId), ["action-a", "action-older"]);
  assert.deepEqual(second.result.page, { limit: 2, hasMore: false, nextCursor: null });

  await assert.rejects(catalog.execute("action_items.list", {
    beforeCreatedAt: timestamp
  }, context("action-history-partial-cursor")),
  (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("action_items.list", {
    beforeCreatedAt: olderTimestamp, beforeActionItemId: "action-b"
  }, context("action-history-mismatched-cursor")),
  (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("action_items.list", {
    beforeCreatedAt: timestamp, beforeActionItemId: "action-from-another-plan"
  }, context("action-history-cross-plan-cursor")),
  (error) => error instanceof CapabilityError && error.status === "invalid");
});

test("ProjectionRun history is paged, deterministic, and checked against the active Plan", async () => {
  const timestamp = "2026-11-19T08:30:00.000Z";
  const olderTimestamp = "2026-11-18T08:30:00.000Z";
  const snapshot = {
    plan: { planId: "plan-local-default", activeRevisionId: "revision-synthetic-current" },
    planning: { projectionRuns: [
      { projectionRunId: "projection-a", generatedAt: timestamp, status: "insufficient" },
      { projectionRunId: "projection-c", generatedAt: timestamp, status: "insufficient" },
      { projectionRunId: "projection-b", generatedAt: timestamp, status: "insufficient" },
      { projectionRunId: "projection-older", generatedAt: olderTimestamp, status: "insufficient" }
    ] }
  };
  const store = { async getSnapshot() { return structuredClone(snapshot); } };
  const catalog = createCapabilityCatalog({ store });

  const first = await catalog.execute("projection.list", { limit: 2 }, context("projection-history-page-1"));
  assert.deepEqual(first.result.runs.map((run) => run.projectionRunId), ["projection-c", "projection-b"]);
  assert.deepEqual(first.result.page, {
    limit: 2,
    hasMore: true,
    nextCursor: { beforeGeneratedAt: timestamp, beforeProjectionRunId: "projection-b" }
  });

  const second = await catalog.execute("projection.list", {
    limit: 2,
    ...first.result.page.nextCursor
  }, context("projection-history-page-2"));
  assert.deepEqual(second.result.runs.map((run) => run.projectionRunId), ["projection-a", "projection-older"]);
  assert.deepEqual(second.result.page, { limit: 2, hasMore: false, nextCursor: null });

  await assert.rejects(catalog.execute("projection.list", {
    beforeGeneratedAt: timestamp
  }, context("projection-history-partial-cursor")),
  (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("projection.list", {
    beforeGeneratedAt: olderTimestamp, beforeProjectionRunId: "projection-b"
  }, context("projection-history-mismatched-cursor")),
  (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("projection.list", {
    beforeGeneratedAt: timestamp, beforeProjectionRunId: "projection-from-another-plan"
  }, context("projection-history-unknown-cursor")),
  (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("projection.list", {}, context("projection-history-cross-plan", {
    planId: "plan-123e4567-e89b-12d3-a456-426614174000"
  })), (error) => error instanceof CapabilityError && error.status === "invalid");
});

test("Goal history is page-bounded and traces confirmed revisions and review records", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "goal-history-"));
  const conversationId = "conversation-synthetic-goal-history";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const review = await catalog.execute("reviews.start", {
      kind: "goal_review", focus: "回看目標方向的變化"
    }, context("goal-history-review-start", { explicitUserAction: true }));

    const prepared = await catalog.execute("goals.prepare", {
      description: "先建立一個可逐步修訂的目標",
      category: "other", priority: null, targetPeriod: null, financialTarget: null
    }, context("goal-history-create"));
    const created = await catalog.execute("goals.confirm", { draftId: prepared.result.draftId },
      context("goal-history-create-confirm", { userConfirmed: true }));
    let current = created.result.goalRevision;

    for (const description of ["補充已確認的方向", "再調整一次已確認的方向"]) {
      const revision = {
        description, category: current.category, status: current.status, priority: current.priority,
        targetPeriod: current.targetPeriod, financialTarget: current.financialTarget,
        relatedPersonIds: current.relatedPersonIds, dependsOnGoalIds: current.dependsOnGoalIds
      };
      const candidate = await catalog.execute("goals.revise", {
        goalId: current.goalId, expectedGoalRevisionId: current.goalRevisionId, revision
      }, context("goal-history-revise-" + current.revisionNumber, { explicitUserAction: true }));
      const saved = await catalog.execute("goals.revise", { draftId: candidate.result.draftId },
        context("goal-history-revise-confirm-" + current.revisionNumber, { userConfirmed: true }));
      current = saved.result.goalRevision;
    }

    const firstPage = await catalog.execute("planning.get_goal_history", {
      goalId: current.goalId, limit: 2
    }, context("goal-history-page-1"));
    assert.deepEqual(firstPage.result.revisions.map((item) => item.revisionNumber), [3, 2]);
    assert.equal(firstPage.result.goal.currentRevision.goalRevisionId, current.goalRevisionId);
    assert.deepEqual(firstPage.result.page, { limit: 2, hasMore: true, nextBeforeRevisionNumber: 2 });

    const secondPage = await catalog.execute("planning.get_goal_history", {
      goalId: current.goalId, limit: 2, beforeRevisionNumber: firstPage.result.page.nextBeforeRevisionNumber
    }, context("goal-history-page-2"));
    assert.deepEqual(secondPage.result.revisions.map((item) => item.revisionNumber), [1]);
    assert.equal(secondPage.result.page.hasMore, false);
    assert.equal(secondPage.result.page.nextBeforeRevisionNumber, null);

    const goalRevisionTrace = await catalog.execute("evidence.trace_item", {
      itemId: secondPage.result.revisions[0].goalRevisionId
    }, context("goal-history-revision-trace"));
    assert.equal(goalRevisionTrace.result.itemType, "goal-revision");
    assert.equal(goalRevisionTrace.result.item.goalRevisionId, secondPage.result.revisions[0].goalRevisionId);

    const reviewTrace = await catalog.execute("evidence.trace_item", {
      itemId: review.result.reviewSession.reviewSessionId
    }, context("goal-history-review-trace"));
    assert.equal(reviewTrace.result.itemType, "review-session");
    const linkedGoalRevisionIds = reviewTrace.result.item.goalRevisionRefs.map((ref) => ref.goalRevisionId);
    assert.equal(linkedGoalRevisionIds.length, 3, "the review keeps each confirmed revision created within its open session");
    assert.ok(linkedGoalRevisionIds.includes(current.goalRevisionId));
    assert.equal(Object.hasOwn(reviewTrace.result.item, "messages"), false,
      "review traces return structured references, never conversation transcripts");

    await assert.rejects(catalog.execute("planning.get_goal_history", {
      goalId: current.goalId, limit: 51
    }, context("goal-history-invalid-limit")), (error) => error instanceof CapabilityError && error.status === "invalid");
    await assert.rejects(catalog.execute("planning.get_goal_history", {
      goalId: "goal-not-in-this-plan"
    }, context("goal-history-unknown")), (error) => error instanceof CapabilityError && error.status === "unavailable");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("Goal dependencies allow links between goals but reject cycles before saving", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "goal-dependency-cycle-"));
  const conversationId = "conversation-synthetic-goal-dependencies";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    await catalog.execute("reviews.start", { kind: "initial_planning", focus: "整理目標之間的先後" },
      context("goal-dependency-review", { explicitUserAction: true }));

    const savedGoals = [];
    for (const [index, description] of ["先建立儲備", "再安排進修"].entries()) {
      const prepared = await catalog.execute("goals.prepare", {
        description, category: "other", priority: null, targetPeriod: null, financialTarget: null
      }, context("goal-dependency-create-" + index));
      const confirmed = await catalog.execute("goals.confirm", { draftId: prepared.result.draftId },
        context("goal-dependency-confirm-" + index, { userConfirmed: true }));
      savedGoals.push(confirmed.result.goalRevision);
    }

    const [first, second] = savedGoals;
    const firstRevision = {
      description: first.description, category: first.category, status: first.status, priority: first.priority,
      targetPeriod: first.targetPeriod, financialTarget: first.financialTarget, relatedPersonIds: first.relatedPersonIds,
      dependsOnGoalIds: [second.goalId]
    };
    const firstCandidate = await catalog.execute("goals.revise", {
      goalId: first.goalId, expectedGoalRevisionId: first.goalRevisionId, revision: firstRevision
    }, context("goal-dependency-link", { explicitUserAction: true }));
    const firstSaved = await catalog.execute("goals.revise", { draftId: firstCandidate.result.draftId },
      context("goal-dependency-link-confirm", { userConfirmed: true }));
    assert.deepEqual(firstSaved.result.goalRevision.dependsOnGoalIds, [second.goalId]);

    const secondRevision = {
      description: second.description, category: second.category, status: second.status, priority: second.priority,
      targetPeriod: second.targetPeriod, financialTarget: second.financialTarget, relatedPersonIds: second.relatedPersonIds,
      dependsOnGoalIds: [first.goalId]
    };
    await assert.rejects(catalog.execute("goals.revise", {
      goalId: second.goalId, expectedGoalRevisionId: second.goalRevisionId, revision: secondRevision
    }, context("goal-dependency-cycle", { explicitUserAction: true })),
    (error) => error instanceof CapabilityError && error.status === "invalid" && /循環/u.test(error.message));

    const directStoreResult = await store.reviseGoal({
      goalId: second.goalId, expectedGoalRevisionId: second.goalRevisionId, input: secondRevision,
      idempotencyKey: "goal-dependency-cycle-direct-store", payloadHash: "e".repeat(64), conversationId
    });
    assert.equal(directStoreResult.status, "invalid_dependency_cycle", "the persistence boundary rejects the same invalid graph");

    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.planning.goalRevisions.length, 3, "the cyclic candidate must not be persisted");
    assert.deepEqual(snapshot.planning.goalRevisions.find((item) => item.goalRevisionId === snapshot.planning.goals[1].currentRevisionId).dependsOnGoalIds, []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("generic financial facts save directly, supersede prior values, and retain history when retired", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "generic-financial-facts-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, "conversation-synthetic-financial-facts");
    const input = (value) => ({
      fieldId: "annual_bonus_amount", subjectId: null, financialItemId: null, value,
      unit: "minor_currency_unit", currency: "HKD", cadence: "yearly",
      temporalBasis: "user-stated-calendar-year", validFrom: "2026-01", validTo: null,
      ownerId: null, payerId: null
    });

    const firstSaved = await catalog.execute("financial_facts.prepare", input("4800000"), context("fact-save-1"));
    assert.equal(firstSaved.result.type, "financial-fact-save");
    assert.equal(firstSaved.result.fact.status, "saved");
    assert.equal(firstSaved.result.fact.certainty, undefined);
    assert.equal((await store.getSnapshot()).planning.financialFacts.length, 1);

    const secondSaved = await catalog.execute("financial_facts.prepare", input("5200000"), context("fact-save-2"));
    assert.equal(secondSaved.result.type, "financial-fact-save");
    assert.equal(secondSaved.result.fact.status, "saved");
    let snapshot = await store.getSnapshot();
    assert.deepEqual(snapshot.planning.financialFacts.map((fact) => fact.status), ["superseded", "saved"]);
    assert.deepEqual((await store.getActiveRevision()).financialFactIds, [secondSaved.result.fact.factId]);

    const listed = await catalog.execute("financial_facts.list", {}, context("fact-list"));
    assert.equal(listed.result.facts.length, 1);
    assert.equal(listed.result.facts[0].fieldInterpretation.dictionaryStatus, "unregistered");
    assert.equal(listed.result.facts[0].fieldInterpretation.calculationStatus, "not_mapped");
    assert.equal(listed.result.facts[0].freshnessStatus, "not_assessed");

    const retireDraft = await catalog.execute("financial_facts.prepare_retire", {
      factId: secondSaved.result.fact.factId
    }, context("fact-retire-prepare", { explicitUserAction: true }));
    assert.equal(retireDraft.result.persisted, false);
    const retired = await catalog.execute("financial_facts.confirm_retire", {
      draftId: retireDraft.result.candidate.draftId,
      confirmationToken: retireDraft.result.candidate.confirmationToken
    }, context("fact-retire-confirm", { userConfirmed: true }));
    assert.equal(retired.result.financialFact.status, "superseded");
    snapshot = await store.getSnapshot();
    assert.equal(snapshot.planning.financialFacts.length, 2, "retirement keeps historical facts");
    assert.deepEqual((await store.getActiveRevision()).financialFactIds, []);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("a grouped financial fact intake saves together in one atomic Plan revision", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "financial-fact-batch-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, "conversation-synthetic-fact-batch");
    const baseline = await store.getSnapshot();
    const makeFact = (fieldId, value) => ({
      fieldId, subjectId: null, financialItemId: null, value,
      unit: value === null ? "unknown_amount" : "minor_currency_unit", currency: value === null ? null : "HKD", cadence: value === null ? null : "monthly",
      temporalBasis: "user-stated-current-month", validFrom: null, validTo: null, ownerId: null, payerId: null
    });
    const facts = [makeFact("monthly_giving", "250000"), makeFact("irregular_costs", null)];

    await assert.rejects(catalog.execute("financial_facts.prepare_batch", {
      facts: [facts[0], { ...facts[0], value: "300000" }]
    }, context("fact-batch-duplicate")), (error) => error instanceof CapabilityError && error.status === "invalid");
    assert.equal((await store.getSnapshot()).plan.revisionNumber, baseline.plan.revisionNumber,
      "a repeated field scope does not create a candidate or write");

    const prepared = await catalog.execute("financial_facts.prepare_batch", { facts }, context("fact-batch-save"));
    assert.equal(prepared.result.type, "financial-fact-batch-save");
    assert.equal(prepared.result.facts.length, 2);
    assert.equal(prepared.result.facts[1].value, null,
      "unknown remains explicit and is never converted to zero");
    assert.ok(prepared.result.facts.every((fact) => fact.status === "saved"));
    const after = await store.getSnapshot();
    assert.equal(after.plan.revisionNumber, baseline.plan.revisionNumber + 1,
      "the related facts commit with a single Plan revision");
    assert.equal(after.planning.receipts.filter((receipt) => receipt.command === "confirm-financial-fact-batch").length, 2);
    assert.deepEqual((await store.getActiveRevision()).financialFactIds,
      prepared.result.facts.map((fact) => fact.factId).sort());
    const replayed = await catalog.execute("financial_facts.prepare_batch", { facts }, context("fact-batch-save"));
    assert.equal(replayed.result.replayed, true);
    assert.deepEqual(replayed.result.facts.map((fact) => fact.factId), prepared.result.facts.map((fact) => fact.factId));
    assert.equal((await store.getSnapshot()).plan.revisionNumber, after.plan.revisionNumber,
      "a retried confirmation returns the original save without another Plan revision");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("as-is financial facts preserve amounts without guessing an unstated currency", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "as-is-currency-source-"));
  const conversationId = "conversation-synthetic-as-is-currency-source";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const fact = (fieldId, value, currency, sourceExcerpt) => ({
      fieldId, subjectId: null, financialItemId: null, value, unit: "currency_amount", currency,
      cadence: "monthly", certainty: "confirmed", temporalBasis: "current-state", validFrom: null,
      validTo: null, ownerId: null, payerId: null, sourceExcerpt
    });
    const source = "太太每月收入 42,000；本人每月收入 USD 31,000";
    const saved = await catalog.execute("financial_facts.prepare_batch", { facts: [
      fact("as_is_monthly_income_partner", "42000", "HKD", "太太每月收入 42,000"),
      fact("as_is_monthly_income_self", "31000", "USD", "本人每月收入 USD 31,000")
    ] }, context("as-is-currency-source-save", { currentUserText: source }));

    assert.deepEqual(saved.result.facts.map(({ value, currency }) => ({ value, currency })), [
      { value: "42000", currency: null },
      { value: "31000", currency: "USD" }
    ]);
    const persisted = await store.getSnapshot();
    assert.deepEqual(persisted.planning.financialFacts.map(({ value, currency }) => ({ value, currency })), [
      { value: "42000", currency: null },
      { value: "31000", currency: "USD" }
    ]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("as-is facts map explicit Chinese currency names per amount instead of asking or carrying currency across lines", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "as-is-chinese-currency-source-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, "conversation-synthetic-as-is-chinese-currencies");
    const source = "本人每月收入 52,000 美元；太太每月收入港幣 40,000。";
    const fact = (fieldId, value, sourceExcerpt) => ({
      fieldId, subjectId: null, financialItemId: null, value, unit: "currency_amount", currency: null,
      cadence: "monthly", certainty: "confirmed", temporalBasis: "current-state", validFrom: null,
      validTo: null, ownerId: null, payerId: null, sourceExcerpt
    });
    const saved = await catalog.execute("financial_facts.prepare_batch", { facts: [
      fact("as_is_monthly_income_self", "52000", "本人每月收入 52,000 美元"),
      fact("as_is_monthly_income_partner", "40000", "太太每月收入港幣 40,000")
    ] }, context("as-is-chinese-currency-save", { currentUserText: source }));

    assert.equal(saved.result.status, "ok");
    assert.deepEqual(saved.result.facts.map(({ fieldId, value, currency }) => ({ fieldId, value, currency })), [
      { fieldId: "as_is_monthly_income_self", value: "52000", currency: "USD" },
      { fieldId: "as_is_monthly_income_partner", value: "40000", currency: "HKD" }
    ]);
    const persisted = (await store.getSnapshot()).planning.financialFacts;
    assert.deepEqual(persisted.map(({ value, currency }) => ({ value, currency })), [
      { value: "52000", currency: "USD" },
      { value: "40000", currency: "HKD" }
    ]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("a specific currency clarification updates only the fact named by the prior question", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "as-is-specific-currency-clarification-"));
  const conversationId = "conversation-synthetic-specific-currency-clarification";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const originalMessage = "本人每月收入是港幣 52,000，太太每月收入是美元 4,600；另外手頭現金有 380,000。";
    const fact = (fieldId, value, currency, sourceExcerpt, cadence) => ({
      fieldId, subjectId: null, financialItemId: null, value, unit: "currency_amount", currency,
      cadence, certainty: "confirmed", temporalBasis: "current-state", validFrom: null,
      validTo: null, ownerId: null, payerId: null, sourceExcerpt
    });
    await catalog.execute("financial_facts.prepare_batch", { facts: [
      fact("as_is_monthly_income_self", "52000", "HKD", "本人每月收入是港幣 52,000", "monthly"),
      fact("as_is_monthly_income_partner", "4600", "USD", "太太每月收入是美元 4,600", "monthly"),
      fact("as_is_cash_on_hand", "380000", null, "手頭現金有 380,000", null)
    ] }, context("specific-currency-initial-save", { currentUserText: originalMessage }));

    const answer = "只有手頭現金 380000 是港幣；太太收入仍是美元 4600。";
    const clarified = await catalog.execute("financial_facts.prepare_batch", { facts: [
      fact("as_is_monthly_income_self", "52000", "HKD", "本人每月收入是港幣 52,000", "monthly"),
      fact("as_is_monthly_income_partner", "4600", "USD", "太太每月收入是美元 4,600", "monthly")
    ] }, context("specific-currency-cash-answer", {
      currentUserText: answer,
      history: [
        { role: "user", content: originalMessage },
        { role: "assistant", content: "已記錄本人每月收入：52,000 HKD；伴侶每月收入：4,600 USD；現有手頭現金：380,000。現有手頭現金的幣別未提供；這筆金額是港幣嗎？" },
        { role: "user", content: answer }
      ]
    }));

    assert.equal(clarified.result.status, "ok");
    const savedFacts = (await store.getSnapshot()).planning.financialFacts.filter((saved) => saved.status === "saved");
    assert.deepEqual(savedFacts.map(({ fieldId, value, currency }) => ({ fieldId, value, currency })), [
      { fieldId: "as_is_monthly_income_self", value: "52000", currency: "HKD" },
      { fieldId: "as_is_monthly_income_partner", value: "4600", currency: "USD" },
      { fieldId: "as_is_cash_on_hand", value: "380000", currency: "HKD" }
    ]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("a specific currency answer repairs a bad single-fact source from the already saved amount", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "as-is-specific-currency-recovery-"));
  const conversationId = "conversation-synthetic-specific-currency-recovery";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const originalMessage = "本人每月收入是港幣 52,000，太太每月收入是美元 4,600；另外手頭現金有 380,000。";
    const saved = await catalog.execute("financial_facts.prepare_batch", { facts: [
      { fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null, value: "380000", unit: "currency_amount", currency: null,
        cadence: null, certainty: "confirmed", temporalBasis: "current-state", validFrom: null, validTo: null,
        ownerId: null, payerId: null, sourceExcerpt: "手頭現金有 380,000" }
    ] }, context("specific-currency-recovery-initial", { currentUserText: originalMessage }));
    assert.equal(saved.result.status, "ok");

    const answer = "只有手頭現金 380,000 是港幣；太太收入仍是美元 4,600。";
    const clarified = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null,
      value: "380000", unit: "currency_amount", currency: null, cadence: null,
      certainty: "confirmed", temporalBasis: "current-state", validFrom: null, validTo: null,
      ownerId: null, payerId: null, sourceExcerpt: "這不是有效的原文片段",
      currencyClarificationExcerpt: answer
    }, context("specific-currency-recovery-answer", {
      currentUserText: answer,
      history: [
        { role: "user", content: originalMessage },
        { role: "assistant", content: "現有手頭現金的幣別未提供；這筆金額是港幣嗎？" },
        { role: "user", content: answer }
      ]
    }));

    assert.equal(clarified.result.type, "financial-fact-save");
    assert.equal(clarified.result.fact.fieldId, "as_is_cash_on_hand");
    assert.equal(clarified.result.fact.value, "380000");
    assert.equal(clarified.result.fact.currency, "HKD");
    const active = (await store.getSnapshot()).planning.financialFacts.filter((fact) => fact.status === "saved");
    assert.deepEqual(active.map(({ value, currency }) => ({ value, currency })), [{ value: "380000", currency: "HKD" }]);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("single as-is cash fact derives one source-backed amount and clarification currency", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "as-is-single-currency-source-"));
  const conversationId = "conversation-synthetic-as-is-single-currency-source";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const source = "手頭上有約245萬現金。";
    const saved = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null,
      value: "245000000", unit: "currency_amount", currency: "HKD", cadence: null,
      certainty: "confirmed", temporalBasis: "current-state", validFrom: null, validTo: null,
      ownerId: null, payerId: null, sourceExcerpt: "245萬"
    }, context("as-is-single-currency-source-save", { currentUserText: source }));

    assert.equal(saved.result.type, "financial-fact-save");
    assert.equal(saved.result.fact.value, "2450000");
    assert.equal(saved.result.fact.currency, null,
      "the model's locale-based HKD guess must not block the source-backed cash amount");
    const persisted = await store.getSnapshot();
    assert.equal(persisted.planning.financialFacts.length, 1);
    assert.equal(persisted.planning.financialFacts[0].value, "2450000");
    assert.equal(persisted.planning.financialFacts[0].currency, null);

    const clarified = await catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null,
      value: "245000000", unit: "currency_amount", currency: "HKD", cadence: null,
      certainty: "confirmed", temporalBasis: "current-state", validFrom: null, validTo: null,
      ownerId: null, payerId: null, sourceExcerpt: "245萬"
    }, context("as-is-single-currency-source-clarified", {
      currentUserText: "是港幣。",
      history: [
        { role: "user", content: source },
        { role: "assistant", content: "這筆金額是港幣嗎？" }
      ]
    }));
    assert.equal(clarified.result.fact.value, "2450000");
    assert.equal(clarified.result.fact.currency, "HKD",
      "a brief explicit answer to the assistant's currency question updates the fact currency");
    const afterClarification = await store.getSnapshot();
    assert.equal(afterClarification.planning.financialFacts.filter((fact) => fact.status === "saved").length, 1);
    assert.equal(afterClarification.planning.financialFacts.find((fact) => fact.status === "saved").currency, "HKD");

    await assert.rejects(catalog.execute("financial_facts.prepare", {
      fieldId: "as_is_cash_on_hand", subjectId: null, financialItemId: null,
      value: "2450000", unit: "currency_amount", currency: null, cadence: null,
      certainty: "confirmed", temporalBasis: "current-state", validFrom: null, validTo: null,
      ownerId: null, payerId: null, sourceExcerpt: "245萬"
    }, context("as-is-ambiguous-source-rejected", {
      currentUserText: "手頭現金245萬及定期存款400萬"
    })), /原句中核對/u,
    "multiple amounts in an inseparable clause are not guessed or selected by position");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("single balance tools can save distinct items in the same run and replay each item safely", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "single-balance-tools-multi-item-"));
  const conversationId = "conversation-synthetic-single-balance-tools";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const itemSave = await catalog.execute("financial_items.prepare_batch", { items: [
      { kind: "asset", category: "deposit", label: "Synthetic savings", currency: "HKD",
        liquidityClass: "unknown", investabilityClass: "unknown", encumbranceStatus: "unknown", securedByFinancialItemId: null },
      { kind: "liability", category: "loan", label: "Synthetic loan", currency: "HKD",
        liquidityClass: "not_applicable", investabilityClass: "not_applicable", encumbranceStatus: "unknown", securedByFinancialItemId: null }
    ] }, context("single-balance-items"));
    const observations = itemSave.result.financialItems.map((item, index) => ({
      financialItemId: item.financialItemId,
      amountMinor: index === 0 ? "30000000" : "50000000",
      currency: "HKD", asOfDate: hongKongToday(), precision: "rounded", certainty: "estimate",
      ownerId: null, payerId: null, observationKind: "reported", supersedesObservationId: null
    }));

    const first = await catalog.execute("balance_observations.prepare", observations[0], context("same-llm-run"));
    const second = await catalog.execute("balance_observations.prepare", observations[1], context("same-llm-run"));
    const replay = await catalog.execute("balance_observations.prepare", observations[0], context("same-llm-run"));

    assert.equal(first.result.type, "balance-observation-save");
    assert.equal(second.result.type, "balance-observation-save",
      "a second distinct item in the same run must not conflict with the first save");
    assert.equal(replay.result.observation.observationId, first.result.observation.observationId,
      "replaying the same item and payload returns the original observation");
    const saved = await store.getSnapshot();
    assert.equal(saved.planning.balanceObservations.length, 2);
    assert.equal(saved.planning.receipts.filter(({ command }) => command === "record-balance-observation").length, 2);
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("FinancialItem and BalanceObservation batches save directly and commit atomically", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "financial-record-batches-"));
  const conversationId = "conversation-synthetic-financial-record-batches";
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store, conversationId);
    const baseline = await store.getSnapshot();
    const item = (kind, category, label, liquidityClass, investabilityClass, encumbranceStatus) => ({
      kind, category, label, currency: "HKD", liquidityClass, investabilityClass, encumbranceStatus,
      securedByFinancialItemId: null
    });
    const itemInputs = [
      item("asset", "deposit", "Synthetic savings", "immediate", "not_investable", "unencumbered"),
      item("liability", "credit_card", "Synthetic card balance", "not_applicable", "not_applicable", "not_applicable")
    ];

    const itemSaved = await catalog.execute("financial_items.prepare_batch", { items: itemInputs }, context("item-batch-save"));
    assert.equal(itemSaved.result.type, "financial-item-batch-save");
    assert.equal(itemSaved.result.financialItems.length, 2);
    assert.equal(itemSaved.result.financialItemRevisions.length, 2);
    assert.equal(itemSaved.result.receipts.length, 2);
    const afterItems = await store.getSnapshot();
    assert.equal(afterItems.plan.revisionNumber, baseline.plan.revisionNumber + 1,
      "all identities commit in one Plan revision");
    assert.equal(afterItems.planning.financialItems.length, 2);
    assert.deepEqual(new Set((await store.getActiveRevision()).financialItemRevisionRefs.map(({ financialItemRevisionId }) => financialItemRevisionId)),
      new Set(itemSaved.result.financialItemRevisions.map(({ financialItemRevisionId }) => financialItemRevisionId)));
    assert.equal(afterItems.planning.receipts.filter(({ command }) => command === "confirm-financial-item-batch").length, 2);
    const itemReplay = await catalog.execute("financial_items.prepare_batch", { items: itemInputs }, context("item-batch-save"));
    assert.equal(itemReplay.result.replayed, true);
    assert.deepEqual(itemReplay.result.financialItems.map(({ financialItemId }) => financialItemId),
      itemSaved.result.financialItems.map(({ financialItemId }) => financialItemId));
    assert.equal((await store.getSnapshot()).plan.revisionNumber, afterItems.plan.revisionNumber,
      "a retried item batch does not create another Plan revision");

    const makeObservation = (financialItemId, amountMinor) => ({
      financialItemId, amountMinor, currency: "HKD", asOfDate: "2026-10-31", ownerId: "person-self", payerId: null
    });
    const observationInputs = itemSaved.result.financialItems.map((savedItem, index) => makeObservation(savedItem.financialItemId, String(245000 + index * 10000)));
    observationInputs[0].asOfDate = null;
    await assert.rejects(catalog.execute("balance_observations.prepare_batch", {
      observations: [observationInputs[0], observationInputs[0]]
    }, context("observation-batch-duplicate-item")), (error) => error instanceof CapabilityError && error.status === "invalid");
    assert.equal((await store.getSnapshot()).planning.balanceObservations.length, 0,
      "duplicate item scopes reject the entire candidate");

    const observationsSaved = await catalog.execute("balance_observations.prepare_batch", { observations: observationInputs }, context("observation-batch-save"));
    assert.equal(observationsSaved.result.type, "balance-observation-batch-save");
    assert.equal(observationsSaved.result.observations.length, 2);
    assert.equal(observationsSaved.result.receipts.length, 2);
    const afterObservations = await store.getSnapshot();
    assert.equal(afterObservations.plan.revisionNumber, afterItems.plan.revisionNumber + 1,
      "all balances commit in one Plan revision");
    assert.equal(afterObservations.planning.balanceObservations.length, 2);
    assert.ok(observationsSaved.result.observations.every((observation, index) =>
      observation.financialItemId === observationInputs[index].financialItemId &&
      observation.amountMinor === observationInputs[index].amountMinor && observation.sourceRef === conversationId));
    assert.equal(observationsSaved.result.observations[0].asOfDate, hongKongToday(),
      "a null date on a present-tense current balance is stamped with today's Hong Kong date by the platform");
    assert.equal(observationsSaved.result.observations[1].asOfDate, "2026-10-31",
      "an explicitly stated historical balance date is preserved exactly");
    assert.equal(afterObservations.planning.receipts.filter(({ command }) => command === "record-balance-observation-batch").length, 2);
    assert.ok(observationsSaved.result.observations.every((item) => !Object.hasOwn(item, "certainty") && !Object.hasOwn(item, "precision")));
    const replayed = await catalog.execute("balance_observations.prepare_batch", { observations: observationInputs }, context("observation-batch-save"));
    assert.equal(replayed.result.replayed, true);
    assert.deepEqual(replayed.result.observations.map(({ observationId }) => observationId),
      observationsSaved.result.observations.map(({ observationId }) => observationId));
    assert.equal((await store.getSnapshot()).plan.revisionNumber, afterObservations.plan.revisionNumber,
      "a retried batch does not create another Plan revision");

  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});
