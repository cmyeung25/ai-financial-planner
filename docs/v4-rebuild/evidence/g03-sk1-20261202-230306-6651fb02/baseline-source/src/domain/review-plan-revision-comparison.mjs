function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function budgetFactView(fact) {
  return fact ? {
    status: fact.amountCents === null ? "explicitly_unknown" : "recorded",
    amountCents: fact.amountCents,
    currency: fact.currency,
    certainty: fact.certainty,
    validFrom: fact.validFrom,
    validTo: fact.validTo,
    sourceLabel: fact.sourceLabel
  } : { status: "not_recorded" };
}

function memberView(member) {
  return {
    personId: member.personId,
    relationship: member.relationship,
    planningInclusion: member.planningInclusion,
    ageObservation: member.ageObservation ?? null
  };
}

function financialFactView(fact) {
  return {
    factId: fact.factId,
    fieldId: fact.fieldId,
    value: fact.value,
    unit: fact.unit,
    currency: fact.currency,
    cadence: fact.cadence,
    certainty: fact.certainty,
    temporalBasis: fact.temporalBasis,
    validFrom: fact.validFrom,
    validTo: fact.validTo,
    subjectId: fact.subjectId ?? null,
    financialItemId: fact.financialItemId,
    ownerId: fact.ownerId,
    payerId: fact.payerId,
    sourceLabel: fact.sourceLabel
  };
}

function financialFactScopeKey(fact) {
  return JSON.stringify([fact.fieldId, fact.subjectId ?? null, fact.financialItemId]);
}

function keyedFacts(revision, financialFacts, view) {
  const records = new Map();
  for (const factId of revision.financialFactIds ?? []) {
    const fact = financialFacts.get(factId);
    if (!fact) continue;
    records.set(financialFactScopeKey(fact), view(fact));
  }
  return records;
}

function financialItemRevisionView(ref, revisionsById) {
  const revision = revisionsById.get(ref.financialItemRevisionId);
  if (!revision || revision.financialItemId !== ref.financialItemId) return null;
  return {
    financialItemId: ref.financialItemId,
    financialItemRevisionId: revision.financialItemRevisionId,
    revisionNumber: revision.revisionNumber,
    kind: revision.kind,
    category: revision.category,
    label: revision.label,
    currency: revision.currency,
    liquidityClass: revision.liquidityClass,
    investabilityClass: revision.investabilityClass,
    encumbranceStatus: revision.encumbranceStatus,
    securedByFinancialItemId: revision.securedByFinancialItemId,
    status: revision.status,
    confirmedAt: revision.confirmedAt
  };
}

function balanceObservationView(observation) {
  return {
    observationId: observation.observationId,
    financialItemId: observation.financialItemId,
    financialItemRevisionId: observation.financialItemRevisionId,
    amountMinor: observation.amountMinor,
    currency: observation.currency,
    asOfDate: observation.asOfDate,
    precision: observation.precision,
    certainty: observation.certainty,
    source: observation.source,
    ownerId: observation.ownerId,
    payerId: observation.payerId,
    observationKind: observation.observationKind,
    supersedesObservationId: observation.supersedesObservationId
  };
}

function monthlyCashflowRecordView(record) {
  return {
    recordId: record.recordId,
    recordKind: record.recordKind,
    flowType: record.flowType,
    categoryId: record.categoryId,
    customLabel: record.customLabel ?? null,
    month: record.month,
    amountMinor: record.amountMinor,
    currency: record.currency,
    certainty: record.certainty,
    sourceLabel: record.sourceLabel
  };
}

function monthlyCashflowKey(record) {
  return JSON.stringify([record.recordKind, record.flowType, record.categoryId, record.customLabel ?? null, record.month]);
}

function compareMonthlyCashflowRecords(baselineRevision, currentRevision, monthlyCashflowRecords) {
  const recordsById = new Map(monthlyCashflowRecords.map((record) => [record.recordId, record]));
  const toMap = (revision) => new Map((revision.cashflowRecordIds ?? []).flatMap((id) => {
    const record = recordsById.get(id);
    return record ? [[monthlyCashflowKey(record), monthlyCashflowRecordView(record)]] : [];
  }));
  const baseline = toMap(baselineRevision);
  const current = toMap(currentRevision);
  const keys = [...new Set([...baseline.keys(), ...current.keys()])].sort();
  const result = { added: [], removed: [], changed: [], reaffirmed: [] };
  for (const key of keys) {
    const before = baseline.get(key) ?? null;
    const after = current.get(key) ?? null;
    if (!before) result.added.push(after);
    else if (!after) result.removed.push(before);
    else if (canonicalJson({ ...before, recordId: null }) !== canonicalJson({ ...after, recordId: null })) {
      result.changed.push({ recordKind: after.recordKind, flowType: after.flowType, categoryId: after.categoryId, customLabel: after.customLabel, month: after.month, before, after });
    } else if (before.recordId !== after.recordId) {
      result.reaffirmed.push({ recordKind: after.recordKind, flowType: after.flowType, categoryId: after.categoryId, customLabel: after.customLabel, month: after.month, before, after });
    }
  }
  return result;
}

function compareFinancialItemRevisions(baselineRevision, currentRevision, itemRevisions) {
  const revisionsById = new Map(itemRevisions.map((revision) => [revision.financialItemRevisionId, revision]));
  const baseline = new Map((baselineRevision.financialItemRevisionRefs ?? []).map((ref) => [
    ref.financialItemId, financialItemRevisionView(ref, revisionsById)
  ]));
  const current = new Map((currentRevision.financialItemRevisionRefs ?? []).map((ref) => [
    ref.financialItemId, financialItemRevisionView(ref, revisionsById)
  ]));
  const ids = [...new Set([...baseline.keys(), ...current.keys()])].sort();
  const result = { added: [], removed: [], revised: [], reaffirmed: [] };
  for (const financialItemId of ids) {
    const before = baseline.get(financialItemId) ?? null;
    const after = current.get(financialItemId) ?? null;
    if (!before) result.added.push(after);
    else if (!after) result.removed.push(before);
    else if (canonicalJson({ ...before, financialItemRevisionId: null, revisionNumber: null, confirmedAt: null }) !==
        canonicalJson({ ...after, financialItemRevisionId: null, revisionNumber: null, confirmedAt: null })) {
      result.revised.push({ financialItemId, before, after });
    } else if (before.financialItemRevisionId !== after.financialItemRevisionId) {
      result.reaffirmed.push({ financialItemId, before, after });
    }
  }
  return result;
}

function compareBalanceObservations(baselineRevision, currentRevision, observations) {
  const observationsById = new Map(observations.map((item) => [item.observationId, item]));
  const toMap = (revision) => new Map((revision.balanceObservationIds ?? []).flatMap((id) => {
    const observation = observationsById.get(id);
    return observation ? [[observation.financialItemId, balanceObservationView(observation)]] : [];
  }));
  const baseline = toMap(baselineRevision);
  const current = toMap(currentRevision);
  const financialItemIds = [...new Set([...baseline.keys(), ...current.keys()])].sort();
  const result = { added: [], removed: [], changed: [], reaffirmed: [] };
  for (const financialItemId of financialItemIds) {
    const before = baseline.get(financialItemId) ?? null;
    const after = current.get(financialItemId) ?? null;
    if (!before) result.added.push(after);
    else if (!after) result.removed.push(before);
    else if (canonicalJson({ ...before, observationId: null, observationKind: null, supersedesObservationId: null }) !==
        canonicalJson({ ...after, observationId: null, observationKind: null, supersedesObservationId: null })) {
      result.changed.push({ financialItemId, before, after });
    } else if (before.observationId !== after.observationId) {
      result.reaffirmed.push({ financialItemId, before, after });
    }
  }
  return result;
}

export function comparePlanRevisionData({ baselineRevision, currentRevision, financialFacts = [], financialItemRevisions = [], balanceObservations = [], monthlyCashflowRecords = [] }) {
  if (!baselineRevision || !currentRevision) {
    return {
      type: "review-plan-revision-comparison",
      comparisonStatus: "revision_unavailable",
      comparisonScope: "plan_revision_and_financial_record_snapshots",
      baselineRevisionId: baselineRevision?.revisionId ?? null,
      currentRevisionId: currentRevision?.revisionId ?? null,
      hasChanges: null,
      monthlyCashflowSnapshotStatus: "unavailable_revision",
      monthlyCashflowRecords: null,
      limitations: ["沒有可用的起點或目前 PlanRevision，不能判定版本之間有沒有變更。"]
    };
  }

  const planFieldChanges = ["scopeStatus", "householdCompleteness", "goalDiscoveryState"].flatMap((fieldId) =>
    baselineRevision[fieldId] === currentRevision[fieldId] ? [] : [{
      fieldId,
      before: baselineRevision[fieldId],
      after: currentRevision[fieldId]
    }]);

  const budgetFieldIds = [...new Set([
    ...Object.keys(baselineRevision.facts ?? {}),
    ...Object.keys(currentRevision.facts ?? {})
  ])].sort();
  const legacyBudgetFieldChanges = budgetFieldIds.flatMap((fieldId) => {
    const beforeFact = baselineRevision.facts?.[fieldId] ?? null;
    const afterFact = currentRevision.facts?.[fieldId] ?? null;
    const before = budgetFactView(beforeFact);
    const after = budgetFactView(afterFact);
    return canonicalJson(before) === canonicalJson(after) ? [] : [{ fieldId, before, after }];
  });

  const baselineMembers = new Map((baselineRevision.members ?? []).map((member) => [member.personId, memberView(member)]));
  const currentMembers = new Map((currentRevision.members ?? []).map((member) => [member.personId, memberView(member)]));
  const memberIds = [...new Set([...baselineMembers.keys(), ...currentMembers.keys()])].sort();
  const members = { added: [], removed: [], changed: [] };
  for (const personId of memberIds) {
    const before = baselineMembers.get(personId) ?? null;
    const after = currentMembers.get(personId) ?? null;
    if (!before) members.added.push(after);
    else if (!after) members.removed.push(before);
    else if (canonicalJson(before) !== canonicalJson(after)) members.changed.push({ personId, before, after });
  }

  const factById = new Map(financialFacts.map((fact) => [fact.factId, fact]));
  const baselineFacts = keyedFacts(baselineRevision, factById, financialFactView);
  const currentFacts = keyedFacts(currentRevision, factById, financialFactView);
  const factScopes = [...new Set([...baselineFacts.keys(), ...currentFacts.keys()])].sort();
  const genericFinancialFacts = { added: [], removed: [], changed: [], reaffirmed: [] };
  for (const scopeKey of factScopes) {
    const before = baselineFacts.get(scopeKey) ?? null;
    const after = currentFacts.get(scopeKey) ?? null;
    if (!before) genericFinancialFacts.added.push(after);
    else if (!after) genericFinancialFacts.removed.push(before);
    else if (canonicalJson({ ...before, factId: null }) !== canonicalJson({ ...after, factId: null })) {
      genericFinancialFacts.changed.push({ fieldId: after.fieldId, before, after });
    } else if (before.factId !== after.factId) {
      genericFinancialFacts.reaffirmed.push({ fieldId: after.fieldId, before, after });
    }
  }

  const snapshotStatus = baselineRevision.financialItemRevisionRefs === null || currentRevision.financialItemRevisionRefs === null ||
    baselineRevision.balanceObservationIds === null || currentRevision.balanceObservationIds === null
    ? "unavailable_legacy_snapshot"
    : Array.isArray(baselineRevision.financialItemRevisionRefs) && Array.isArray(currentRevision.financialItemRevisionRefs) &&
        Array.isArray(baselineRevision.balanceObservationIds) && Array.isArray(currentRevision.balanceObservationIds)
      ? "available"
      : "unavailable_incomplete_snapshot";
  const financialItems = snapshotStatus === "available"
    ? compareFinancialItemRevisions(baselineRevision, currentRevision, financialItemRevisions)
    : null;
  const balanceRecords = snapshotStatus === "available"
    ? compareBalanceObservations(baselineRevision, currentRevision, balanceObservations)
    : null;
  const monthlyCashflowSnapshotStatus = Array.isArray(baselineRevision.cashflowRecordIds) && Array.isArray(currentRevision.cashflowRecordIds)
    ? "available"
    : "unavailable_legacy_snapshot";
  const monthlyCashflowRecordsComparison = monthlyCashflowSnapshotStatus === "available"
    ? compareMonthlyCashflowRecords(baselineRevision, currentRevision, monthlyCashflowRecords)
    : null;
  const knownChanges = planFieldChanges.length > 0 || legacyBudgetFieldChanges.length > 0 ||
    Object.values(members).some((items) => items.length > 0) ||
    Object.values(genericFinancialFacts).some((items) => items.length > 0) ||
    (financialItems && Object.values(financialItems).some((items) => items.length > 0)) ||
    (balanceRecords && Object.values(balanceRecords).some((items) => items.length > 0)) ||
    (monthlyCashflowRecordsComparison && Object.values(monthlyCashflowRecordsComparison).some((items) => items.length > 0));
  const hasChanges = knownChanges ? true : snapshotStatus === "available" && monthlyCashflowSnapshotStatus === "available" ? false : null;

  return {
    type: "review-plan-revision-comparison",
    comparisonStatus: "compared",
    comparisonScope: "plan_revision_and_financial_record_snapshots",
    baselineRevision: { revisionId: baselineRevision.revisionId, revisionNumber: baselineRevision.revisionNumber, createdAt: baselineRevision.createdAt },
    currentRevision: { revisionId: currentRevision.revisionId, revisionNumber: currentRevision.revisionNumber, createdAt: currentRevision.createdAt },
    hasChanges,
    planFieldChanges,
    legacyBudgetFieldChanges,
    members,
    genericFinancialFacts,
    financialRecordSnapshotStatus: snapshotStatus,
    financialItems,
    balanceObservations: balanceRecords,
    monthlyCashflowSnapshotStatus,
    monthlyCashflowRecords: monthlyCashflowRecordsComparison,
    limitations: [
      "FinancialItem revisions 和 BalanceObservation 記錄只在兩個 PlanRevision 都有已保存快照時比較；分類預算和實際記錄另按其月份及分類快照比較；舊版本沒有足夠的歷史引用時會標示 unavailable。",
      "Goal revisions、ActionItems 和 ProjectionRuns 不在這項比較內；只有本次焦點相關時才查閱各自歷史。",
      "before／after 是記錄差異，不會推斷資料新鮮度、財務表現、健康度或可行性，也不會計算總額或金額差。"
    ],
    readOnly: true
  };
}
