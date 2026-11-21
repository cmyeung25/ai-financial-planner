import { snapshotMonthlyCashflowRecordIds } from "./monthly-cashflow-planning.mjs";

/**
 * Returns the current financial record references that belong in a PlanRevision.
 * This is a version snapshot only; it does not total values or assess completeness.
 */
export function snapshotFinancialRecords({ financialItems = [], financialItemRevisions = [], balanceObservations = [], monthlyCashflowRecords = [], includeClosedItems = true }) {
  const revisionById = new Map(financialItemRevisions.map((revision) => [revision.financialItemRevisionId, revision]));
  const currentRevisionByItemId = new Map(financialItems.map((item) => [item.financialItemId, revisionById.get(item.currentRevisionId) ?? null]));
  const financialItemRevisionRefs = financialItems.flatMap((item) => {
    const revision = currentRevisionByItemId.get(item.financialItemId);
    return revision && (includeClosedItems || revision.status === "active")
      ? [{ financialItemId: item.financialItemId, financialItemRevisionId: revision.financialItemRevisionId }]
      : [];
  }).sort((left, right) => left.financialItemId.localeCompare(right.financialItemId));

  const supersededObservationIds = new Set(balanceObservations.map((item) => item.supersedesObservationId).filter(Boolean));
  const latestObservationByItem = new Map();
  for (const observation of balanceObservations) {
    if (supersededObservationIds.has(observation.observationId)) continue;
    const previous = latestObservationByItem.get(observation.financialItemId);
    if (!previous || observation.asOfDate > previous.asOfDate ||
        (observation.asOfDate === previous.asOfDate && observation.recordedAt > previous.recordedAt) ||
        (observation.asOfDate === previous.asOfDate && observation.recordedAt === previous.recordedAt && observation.observationId > previous.observationId)) {
      latestObservationByItem.set(observation.financialItemId, observation);
    }
  }
  const activeRevisionRefs = new Map(financialItemRevisionRefs.map((ref) => [ref.financialItemId, ref.financialItemRevisionId]));
  const balanceObservationIds = [...latestObservationByItem.values()].flatMap((observation) => {
    const currentRevisionId = activeRevisionRefs.get(observation.financialItemId);
    const currentRevision = currentRevisionByItemId.get(observation.financialItemId);
    const observedRevision = revisionById.get(observation.financialItemRevisionId);
    const eligible = Boolean(currentRevisionId && currentRevision && currentRevision.status === "active" && observedRevision &&
      ["asset", "liability"].includes(currentRevision.kind) && observedRevision.kind === currentRevision.kind &&
      observedRevision.category === currentRevision.category &&
      (currentRevision.currency === null || currentRevision.currency === observation.currency));
    return eligible ? [observation.observationId] : [];
  }).sort();

  return {
    financialItemRevisionRefs,
    balanceObservationIds,
    cashflowRecordIds: snapshotMonthlyCashflowRecordIds(monthlyCashflowRecords)
  };
}

