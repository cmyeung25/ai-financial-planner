function moneyFromCents(cents) {
  if (typeof cents !== "string" || !/^-?\d+$/u.test(cents)) return null;
  const value = BigInt(cents);
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const dollars = (absolute / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/gu, ",");
  const fraction = absolute % 100n;
  return (negative ? "-" : "") + "HK$" + dollars + (fraction === 0n ? "" : "." + String(fraction).padStart(2, "0").replace(/0$/u, ""));
}

function visibleObservation(item) {
  return {
    scopeId: item.scopeId ?? null,
    accountLabel: item.accountLabel ?? null,
    asOfDate: item.asOfDate ?? null,
    amount: moneyFromCents(item.amountCents),
    certainty: item.certainty ?? null,
    observationKind: item.observationKind ?? null,
    supersedesObservationId: item.supersedesObservationId ?? null
  };
}

function visibleAmount(value) {
  if (typeof value?.amountCents === "string") return moneyFromCents(value.amountCents);
  if (typeof value?.amount !== "string") return null;
  const normalized = value.amount.replace(/,/gu, "");
  const match = normalized.match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/u);
  if (!match) return null;
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
  return moneyFromCents((match[1] === "-" ? -cents : cents).toString());
}

export function summarizeVisibleToolResult(item) {
  const result = item?.result ?? {};
  const summary = {
    capabilityId: item?.capabilityId ?? null,
    type: result.type ?? null,
    status: result.status ?? null,
    fieldIds: result.fields?.map((field) => field.fieldId) ?? [],
    fieldStatuses: result.fields?.map((field) => ({
      fieldId: field.fieldId,
      label: field.label ?? null,
      status: field.status ?? null
    })) ?? [],
    coverage: result.evidence?.coverage ?? null,
    platformMessage: result.type === "capability-error" ? result.message ?? null : null
  };

  if (result.type === "actual-observation-form") {
    summary.observationAction = result.observationAction ?? "record";
    summary.formFields = result.form?.fields?.map((field) => field.fieldId ?? field.id).filter(Boolean) ?? [];
  }
  if (result.type === "conversation-fact-save") {
    summary.savedFields = (result.fields ?? []).map((field) => ({
      fieldId: field.fieldId,
      label: field.label ?? null,
      status: field.status ?? null,
      amount: moneyFromCents(field.amountCents),
      certainty: field.certainty ?? null
    }));
  }
  if (result.type === "session-analysis-comparison") {
    summary.sessionAnalysisComparison = {
      monthlyBalance: moneyFromCents(result.monthlyBalanceCents),
      oneTimeCost: moneyFromCents(result.oneTimeCostCents),
      monthlySavingsTarget: moneyFromCents(result.monthlySavingsTargetCents),
      monthlySavingsDifference: moneyFromCents(result.monthlySavingsDifferenceCents),
      monthsEquivalent: result.equivalentMonths ?? null,
      persisted: result.persisted ?? false,
      limitations: result.limitations ?? []
    };
  }
  if (result.observation) summary.observation = visibleObservation(result.observation);
  if (Array.isArray(result.assets)) summary.visibleCashObservations = result.assets.map(visibleObservation);
  if (result.type === "budget-coverage") summary.actualCashObservations = result.actualCashObservations ?? null;
  if (result.type === "revision-summary") {
    summary.revisionFields = (result.revision?.fields ?? []).map((field) => ({
      fieldId: field.fieldId,
      status: field.status,
      amount: moneyFromCents(field.amountCents),
      certainty: field.certainty ?? null,
      sourceLabel: field.sourceLabel ?? null
    }));
  }
  if (result.note) summary.note = { noteId: result.note.noteId ?? null, text: result.note.text ?? "" };
  if (Array.isArray(result.notes)) summary.notes = result.notes.map((note) => ({ noteId: note.noteId ?? null, text: note.text ?? "" }));
  if (result.type === "analysis-explanation" && result.status === "available") {
    summary.analysis = {
      type: result.type,
      coverage: result.evidence?.coverage ?? null,
      currentMonthlyBalance: moneyFromCents(result.evidence?.current?.valueCents),
      proposedMonthlyBalance: moneyFromCents(result.evidence?.proposed?.valueCents ?? result.evidence?.valueCents),
      persisted: true
    };
  }
  return summary;
}

export function syntheticCanvasSummary({
  budgetFormVisible = false,
  actualObservationFormVisible = false,
  prefill = {},
  analysis = null,
  currentFormValues = null,
  actualObservations = [],
  sessionNotes = [],
  analysisComparison = null
} = {}) {
  return {
    budgetFormVisible,
    actualObservationFormVisible,
    prefilledBudgetFields: Object.keys(prefill ?? {}),
    visiblePrefilledBudgetValues: Object.entries(prefill ?? {}).map(([fieldId, value]) => ({
      fieldId,
      amount: visibleAmount(value),
      certainty: value?.certainty ?? null
    })),
    budgetDraftFieldStates: Object.entries(currentFormValues ?? {}).map(([fieldId, value]) => ({
      fieldId,
      status: value?.status === "unknown" ? "unknown" : "provided",
      amount: visibleAmount(value),
      certainty: value?.certainty ?? null
    })),
    visibleCashObservations: actualObservations.map(visibleObservation),
    visibleSessionNotes: sessionNotes.map((note) => ({ noteId: note.noteId ?? null, text: note.text ?? "" })),
    analysis: analysis ? {
      type: analysis.type,
      coverage: analysis.evidence?.coverage ?? null,
      missingFields: analysis.evidence?.missingFields?.map((field) => field.label) ?? [],
      proposedMonthlyBalance: moneyFromCents(analysis.evidence?.proposed?.valueCents ?? analysis.evidence?.valueCents),
      currentMonthlyBalance: moneyFromCents(analysis.evidence?.current?.valueCents),
      rentChange: moneyFromCents(analysis.evidence?.rentChangeCents),
      persisted: analysis.persisted ?? null,
      limitations: analysis.evidence?.limitations ?? []
    } : null,
    sessionAnalysisComparison: analysisComparison ? {
      monthlyBalance: moneyFromCents(analysisComparison.monthlyBalanceCents),
      oneTimeCost: moneyFromCents(analysisComparison.oneTimeCostCents),
      monthlySavingsTarget: moneyFromCents(analysisComparison.monthlySavingsTargetCents),
      monthlySavingsDifference: moneyFromCents(analysisComparison.monthlySavingsDifferenceCents),
      monthsEquivalent: analysisComparison.equivalentMonths ?? null,
      persisted: analysisComparison.persisted ?? false,
      limitations: analysisComparison.limitations ?? []
    } : null
  };
}
