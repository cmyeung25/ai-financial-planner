function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function compareId(left, right) {
  return left === right ? 0 : left < right ? -1 : 1;
}

function goalStateView(revision) {
  return {
    description: revision.description,
    category: revision.category,
    status: revision.status,
    priority: revision.priority,
    targetPeriod: revision.targetPeriod,
    financialTarget: revision.financialTarget,
    relatedPersonIds: [...revision.relatedPersonIds].sort(compareId),
    dependsOnGoalIds: [...revision.dependsOnGoalIds].sort(compareId)
  };
}

function goalRevisionView(revision) {
  return {
    goalRevisionId: revision.goalRevisionId,
    revisionNumber: revision.revisionNumber,
    ...goalStateView(revision)
  };
}

function compareGoals(baselineReview, goals, goalRevisions, { limit, beforeGoalId }) {
  const revisionsById = new Map(goalRevisions.map((revision) => [revision.goalRevisionId, revision]));
  const goalsById = new Map(goals.map((goal) => [goal.goalId, goal]));
  const baselineRevisions = new Map();
  const referencedGoalIds = new Set(baselineReview.goalRevisionRefs.map((ref) => ref.goalId));
  let unavailableCount = 0;

  for (const ref of [...baselineReview.goalRevisionRefs].sort((left, right) => compareId(left.goalId, right.goalId) || compareId(left.goalRevisionId, right.goalRevisionId))) {
    const revision = revisionsById.get(ref.goalRevisionId);
    if (!revision || revision.goalId !== ref.goalId || revision.confirmedAt > baselineReview.completedAt) {
      unavailableCount += 1;
      continue;
    }
    const previous = baselineRevisions.get(ref.goalId);
    if (!previous || revision.revisionNumber > previous.revisionNumber) baselineRevisions.set(ref.goalId, revision);
  }

  const changes = [];
  let changedCount = 0;
  let reaffirmedCount = 0;
  let boundaryUncertainCount = 0;
  let unchangedCount = 0;
  for (const [goalId, beforeRevision] of baselineRevisions) {
    const goal = goalsById.get(goalId);
    const afterRevision = goal && revisionsById.get(goal.currentRevisionId);
    if (!goal || !afterRevision || afterRevision.goalId !== goalId) {
      unavailableCount += 1;
      continue;
    }
    const before = goalStateView(beforeRevision);
    const after = goalStateView(afterRevision);
    const entry = { goalId, before: goalRevisionView(beforeRevision), current: goalRevisionView(afterRevision) };
    const sameContent = canonicalJson(before) === canonicalJson(after);
    if (sameContent && afterRevision.goalRevisionId === beforeRevision.goalRevisionId) unchangedCount += 1;
    else if (afterRevision.confirmedAt > baselineReview.completedAt) {
      if (sameContent) {
        reaffirmedCount += 1;
        changes.push({ changeType: "reaffirmed", ...entry });
      } else {
        changedCount += 1;
        changes.push({ changeType: "changed", ...entry });
      }
    } else if (afterRevision.confirmedAt === baselineReview.completedAt) boundaryUncertainCount += 1;
    else unavailableCount += 1;
  }

  let addedSinceBaselineCount = 0;
  let outsideBaselineCount = 0;
  let unlinkedBoundaryCount = 0;
  for (const goal of [...goals].sort((left, right) => compareId(left.goalId, right.goalId))) {
    if (referencedGoalIds.has(goal.goalId)) continue;
    const revision = revisionsById.get(goal.currentRevisionId);
    if (!revision || revision.goalId !== goal.goalId) {
      unavailableCount += 1;
      continue;
    }
    if (goal.createdAt > baselineReview.completedAt) addedSinceBaselineCount += 1;
    else if (goal.createdAt === baselineReview.completedAt) unlinkedBoundaryCount += 1;
    else outsideBaselineCount += 1;
  }
  changes.sort((left, right) => compareId(right.goalId, left.goalId));
  let cursorValid = true;
  let eligible = changes;
  if (beforeGoalId !== undefined) {
    cursorValid = changes.some((item) => item.goalId === beforeGoalId);
    eligible = cursorValid ? changes.filter((item) => compareId(item.goalId, beforeGoalId) < 0) : [];
  }
  const pageItems = eligible.slice(0, limit);
  const hasMore = eligible.length > pageItems.length;
  const lastItem = pageItems.at(-1);

  return {
    baselineStatus: baselineReview.goalRevisionRefs.length === 0
      ? "no_goals_linked"
      : baselineRevisions.size > 0 ? "linked_goals_available" : "goal_revisions_unavailable",
    changes: pageItems,
    totalChanges: changedCount + reaffirmedCount + addedSinceBaselineCount,
    changedCount,
    reaffirmedCount,
    unchangedCount,
    addedSinceBaselineCount,
    outsideBaselineCount,
    boundaryUncertainCount: boundaryUncertainCount + unlinkedBoundaryCount,
    unavailableCount,
    page: {
      limit,
      hasMore,
      nextCursor: hasMore && lastItem ? { beforeGoalId: lastItem.goalId } : null,
      cursorValid
    }
  };
}

const MAX_ACTION_STATUS_EVENTS_PER_ITEM = 50;

function compareActions(baselineReview, actionItems, { limit, beforeCreatedAt, beforeActionItemId }) {
  const changes = [];
  let unchangedCount = 0;
  let boundaryUncertainCount = 0;
  let unavailableCount = 0;
  let statusChangedCount = 0;
  let addedSinceBaselineCount = 0;

  for (const item of [...actionItems].sort((left, right) => compareId(left.actionItemId, right.actionItemId))) {
    if (item.reviewSessionId === baselineReview.reviewSessionId) {
      const creationIndex = item.statusHistory.findIndex((event) => event.changedAt === item.createdAt);
      const creationEvent = item.statusHistory[creationIndex];
      if (creationIndex < 0 || !creationEvent) {
        unavailableCount += 1;
        continue;
      }
      if (item.createdAt > baselineReview.completedAt) {
        unavailableCount += 1;
        continue;
      }
      const laterEvents = item.statusHistory.slice(creationIndex + 1);
      const statusAtBaseline = laterEvents.filter((event) => event.changedAt < baselineReview.completedAt).at(-1)?.status ?? creationEvent.status;
      const statusEventsSinceBaseline = laterEvents.filter((event) => event.changedAt > baselineReview.completedAt);
      const sameBoundaryEvents = laterEvents.filter((event) => event.changedAt === baselineReview.completedAt);
      if (sameBoundaryEvents.length > 0) {
        boundaryUncertainCount += 1;
      } else if (statusEventsSinceBaseline.length > 0) {
        statusChangedCount += 1;
        changes.push({
          changeType: "status_changed",
          actionItemId: item.actionItemId,
          text: item.text,
          goalIds: item.goalIds,
          createdAt: item.createdAt,
          statusAtBaseline,
          status: item.status,
          ...boundedStatusEvents(statusEventsSinceBaseline)
        });
      } else unchangedCount += 1;
      continue;
    }

    if (item.createdAt > baselineReview.completedAt) {
      addedSinceBaselineCount += 1;
      changes.push({
        changeType: "added_since_baseline",
        actionItemId: item.actionItemId,
        text: item.text,
        goalIds: item.goalIds,
        createdAt: item.createdAt,
        status: item.status
      });
      continue;
    }
    if (item.createdAt === baselineReview.completedAt) {
      boundaryUncertainCount += 1;
      continue;
    }

    const sameBoundaryEvents = item.statusHistory.filter((event) => event.changedAt === baselineReview.completedAt);
    if (sameBoundaryEvents.length > 0) {
      boundaryUncertainCount += 1;
      continue;
    }
    const eventsAtBaseline = item.statusHistory.filter((event) => event.changedAt < baselineReview.completedAt);
    const statusAtBaseline = eventsAtBaseline.at(-1)?.status;
    if (!statusAtBaseline) {
      unavailableCount += 1;
      continue;
    }
    const statusEventsSinceBaseline = item.statusHistory.filter((event) => event.changedAt > baselineReview.completedAt);
    if (statusEventsSinceBaseline.length > 0) {
      statusChangedCount += 1;
      changes.push({
        changeType: "status_changed",
        actionItemId: item.actionItemId,
        text: item.text,
        goalIds: item.goalIds,
        createdAt: item.createdAt,
        statusAtBaseline,
        status: item.status,
        ...boundedStatusEvents(statusEventsSinceBaseline)
      });
    } else unchangedCount += 1;
  }

  changes.sort((left, right) => compareId(right.createdAt, left.createdAt) || compareId(right.actionItemId, left.actionItemId));
  let cursorValid = true;
  let eligible = changes;
  if (beforeActionItemId !== undefined) {
    const cursorItem = changes.find((item) => item.actionItemId === beforeActionItemId);
    cursorValid = Boolean(cursorItem && cursorItem.createdAt === beforeCreatedAt);
    eligible = cursorValid ? changes.filter((item) =>
      item.createdAt < beforeCreatedAt || item.createdAt === beforeCreatedAt && compareId(item.actionItemId, beforeActionItemId) < 0
    ) : [];
  }
  const pageItems = eligible.slice(0, limit);
  const hasMore = eligible.length > pageItems.length;
  const lastItem = pageItems.at(-1);

  return {
    baselineStatus: "available",
    changes: pageItems,
    totalChanges: statusChangedCount + addedSinceBaselineCount,
    statusChangedCount,
    addedSinceBaselineCount,
    unchangedCount,
    boundaryUncertainCount,
    unavailableCount,
    page: {
      limit,
      hasMore,
      nextCursor: hasMore && lastItem ? { beforeCreatedAt: lastItem.createdAt, beforeActionItemId: lastItem.actionItemId } : null,
      cursorValid
    }
  };
}

function boundedStatusEvents(events) {
  return {
    statusEventsSinceBaseline: events.slice(-MAX_ACTION_STATUS_EVENTS_PER_ITEM),
    statusEventCount: events.length,
    statusEventsTruncated: events.length > MAX_ACTION_STATUS_EVENTS_PER_ITEM
  };
}

export function compareReviewProgress({
  baselineReview,
  goals = [],
  goalRevisions = [],
  actionItems = [],
  limit = 50,
  goalLimit = 25,
  beforeGoalId,
  beforeCreatedAt,
  beforeActionItemId
}) {
  if (!baselineReview || baselineReview.status !== "completed" || typeof baselineReview.completedAt !== "string" ||
      !Array.isArray(baselineReview.goalRevisionRefs) || !Array.isArray(goals) || !Array.isArray(goalRevisions) || !Array.isArray(actionItems)) {
    return {
      type: "review-progress-comparison",
      comparisonStatus: "baseline_unavailable",
      baselineCompletedAt: baselineReview?.completedAt ?? null,
      goals: null,
      actions: null,
      limitations: ["找不到有效的已完成回訪時間或結構化資料，不能比較目標或行動狀態。"],
      readOnly: true
    };
  }

  const goalsResult = compareGoals(baselineReview, goals, goalRevisions, { limit: goalLimit, beforeGoalId });
  const actions = compareActions(baselineReview, actionItems, { limit, beforeCreatedAt, beforeActionItemId });
  return {
    type: "review-progress-comparison",
    comparisonStatus: "compared",
    baselineCompletedAt: baselineReview.completedAt,
    goals: goalsResult,
    actions,
    limitations: [
      "目標比較只涵蓋基準回訪明確連結的 Goal；沒有連結到基準回訪的既有 Goal 只列數量，不表示它們沒有變化。新 Goal 的具體資料須另由 Goal read tool 讀取。",
      "ActionItem 只比較已保存的狀態歷程；未記錄的狀態不代表已完成，也不代表沒有實際進展。每個行動最多展示 50 筆狀態事件。",
      "同一時間戳的 Goal revision／ActionItem 狀態事件無法確認相對於回訪完成時點的先後，會計入 boundaryUncertain。",
      "這是已保存的規劃記錄比較，不計算財務數值、資本影響、可行性、財務健康或資料新鮮度。"
    ],
    readOnly: true
  };
}
