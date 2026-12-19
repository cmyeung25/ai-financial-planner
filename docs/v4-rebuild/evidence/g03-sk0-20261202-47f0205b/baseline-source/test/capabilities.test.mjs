import test from "node:test";
import assert from "node:assert/strict";
import { createCapabilityCatalog, CapabilityError } from "../src/platform/capabilities.mjs";

function setup() {
  return createCapabilityCatalog({ store: {}, getCandidate: () => null });
}

test("Actual form capability is fixed, explicit, and leaves date and amount unprovided", async () => {
  const catalog = setup();
  const context = {
    planId: "plan-local-default",
    runId: "run-synthetic-actual-form",
    currentUserText: "請記錄一筆現金戶口餘額觀察"
  };
  const form = await catalog.execute("canvas.present_actual_observation_form", { observationAction: "record" }, context);
  assert.equal(form.status, "ok");
  assert.equal(form.result.type, "actual-observation-form");
  assert.equal(form.result.form.formId, "actual-cash-observation-v1");
  assert.deepEqual(form.result.form.fields.map(({ fieldId }) => fieldId), ["scopeId", "accountLabel", "asOfDate", "amount"]);
  assert.equal(Object.hasOwn(form.result.form, "prefill"), false);
  await assert.rejects(catalog.execute("canvas.present_actual_observation_form", { fields: ["amount"] }, context),
    (error) => error instanceof CapabilityError && error.status === "invalid");
  const explicitlySelected = await catalog.execute("canvas.present_actual_observation_form", { observationAction: "record" }, {
    ...context,
    currentUserText: "我有個銀行戶口"
  });
  assert.equal(explicitlySelected.result.type, "actual-observation-form", "the model selects the tool; platform validation fixes the form shape");
});

test("budget coverage reads the approved fields, preserves unknowns, and never writes", async () => {
  let writes = 0;
  const snapshot = {
    plan: { planId: "plan-local-default", activeRevisionId: "revision-synthetic-1", scopeStatus: "unknown", householdCompleteness: "partial" },
    actualObservations: [],
    members: [],
    planning: {
      financialFacts: [
        { factId: "fact-synthetic-generic-income", fieldId: "monthly_income", status: "saved", value: "8000000", certainty: "estimate", validFrom: null, validTo: null },
        { factId: "fact-synthetic-generic-unknown", fieldId: "current_rent", status: "saved", value: null, certainty: "unknown", validFrom: null, validTo: null },
        { factId: "fact-synthetic-flow-known", fieldId: "current_flow_amount", status: "saved", value: "1900000", certainty: "confirmed", financialItemId: "item-synthetic-1", validFrom: null, validTo: null },
        { factId: "fact-synthetic-flow-unknown", fieldId: "current_flow_amount", status: "saved", value: null, certainty: "unknown", financialItemId: "item-synthetic-2", validFrom: null, validTo: null }
      ], financialItems: [], financialItemRevisions: [], balanceObservations: [],
      goals: [], reviewSessions: [], projectionRuns: []
    },
    facts: {
      monthly_income: {
        factId: "fact-synthetic-income", amountCents: "8000000", certainty: "estimate",
        validFrom: null, sourceLabel: "你在共享 Canvas 表格提供"
      },
      current_rent: {
        factId: "fact-synthetic-rent", amountCents: null, certainty: "unknown",
        validFrom: "2026-10", sourceLabel: "你在共享 Canvas 表格提供"
      }
    }
  };
  const catalog = createCapabilityCatalog({
    store: {
      async getSnapshot() { return structuredClone(snapshot); },
      async commitBudget() { writes += 1; throw new Error("read-only coverage attempted a write"); }
    }
  });
  const coverage = await catalog.execute("planning.get_coverage", {}, {
    planId: "plan-local-default", runId: "synthetic-coverage"
  });
  assert.equal(coverage.status, "ok");
  assert.equal(coverage.result.type, "budget-coverage");
  assert.equal(coverage.result.revisionId, "revision-synthetic-1");
  assert.equal(coverage.result.scopeStatus, "unknown", "field coverage does not infer household scope");
  assert.equal(coverage.result.householdCompleteness, "partial", "household roster completeness is reported independently from financial field coverage");
  assert.deepEqual(coverage.result.fields.map(({ fieldId, status }) => [fieldId, status]), [
    ["monthly_income", "provided"],
    ["current_rent", "explicitly_unknown"],
    ["target_rent", "not_provided"],
    ["monthly_commitments", "not_provided"],
    ["care_education", "not_provided"]
  ]);
  assert.equal(Object.hasOwn(coverage.result.fields[0], "certainty"), false, "coverage does not classify user-provided confidence");
  assert.equal(Object.hasOwn(coverage.result.fields[0], "amountCents"), false, "coverage returns no financial values");
  const registeredFields = coverage.result.financialProfile.registeredFinancialFactFieldInventory;
  assert.equal(registeredFields.schemaVersion, "1.1.0");
  assert.equal(registeredFields.sourceCollection, "planning.financialFacts");
  assert.equal(registeredFields.completenessAssessment, "not_assessed");
  const stateByField = Object.fromEntries(registeredFields.fields.map((field) => [field.fieldId, field]));
  assert.equal(stateByField.monthly_income.dataState, "recorded");
  assert.equal(stateByField.current_rent.dataState, "explicitly_unknown");
  assert.equal(stateByField.monthly_commitments.dataState, "not_recorded");
  assert.equal(stateByField.target_rent.dataState, "scenario_only");
  assert.equal(stateByField.current_flow_amount.dataState, "mixed");
  assert.equal(stateByField.current_flow_amount.savedFactCount, 2);
  assert.equal(stateByField.current_flow_amount.calculationStatus, "not_mapped");
  assert.equal(Object.hasOwn(stateByField.monthly_income, "value"), false, "field inventory exposes presence, not saved amounts");
  assert.deepEqual(coverage.result.counts, {
    provided: 1, explicitlyUnknown: 1, notProvided: 3, requiredNotProvided: 3
  });
  assert.equal(writes, 0);
  await assert.rejects(catalog.execute("planning.get_coverage", { planId: "other-plan" }, {
    planId: "plan-local-default", runId: "synthetic-invalid-coverage"
  }), (error) => error instanceof CapabilityError && error.status === "invalid");
});

test("monthly cashflow returns incomplete evidence without saving an analysis", async () => {
  let analysisWrites = 0;
  const snapshot = {
    plan: { planId: "plan-local-default", activeRevisionId: null },
    facts: {}
  };
  const catalog = createCapabilityCatalog({
    store: {
      async getSnapshot() { return structuredClone(snapshot); },
      async saveAnalysis() { analysisWrites += 1; throw new Error("incomplete evidence must not be saved"); }
    }
  });
  const context = { planId: "plan-local-default", runId: "run-synthetic-incomplete-cashflow" };

  const noRevision = await catalog.execute("finance.project_monthly_cashflow", {}, context);
  assert.equal(noRevision.status, "ok");
  assert.equal(noRevision.result.type, "cashflow-analysis");
  assert.equal(noRevision.result.evidence.coverage, "insufficient");
  assert.equal(noRevision.result.persisted, false);

  snapshot.plan.activeRevisionId = "revision-synthetic-incomplete";
  const incompleteRevision = await catalog.execute("finance.project_monthly_cashflow", {}, {
    ...context, runId: "run-synthetic-incomplete-cashflow-with-revision"
  });
  assert.equal(incompleteRevision.result.evidence.coverage, "insufficient");
  assert.equal(incompleteRevision.result.persisted, false);
  assert.equal(analysisWrites, 0);
});

test("current cashflow explanation reads only an analysis already saved for the active revision", async () => {
  const revisionId = "revision-synthetic-current";
  const savedEvidence = {
    type: "cashflow-evidence",
    evidenceId: "evidence-synthetic-saved",
    revisionId,
    sourceFactIds: ["fact-synthetic-income"],
    coverage: "complete_for_metric"
  };
  const snapshot = {
    plan: { planId: "plan-local-default", activeRevisionId: revisionId },
    facts: {
      monthly_income: {
        factId: "fact-synthetic-income", fieldId: "monthly_income", amountCents: "8000000",
        currency: "HKD", unit: "monthly", sourceLabel: "你在對話中提供", certainty: "confirmed",
        validFrom: null, ownerId: null, payerId: null
      }
    },
    analyses: []
  };
  const catalog = createCapabilityCatalog({
    store: { async getSnapshot() { return structuredClone(snapshot); } }
  });
  const context = { planId: "plan-local-default", runId: "run-synthetic-explain-current" };

  const noSavedAnalysis = await catalog.execute("evidence.explain_current_cashflow", {}, context);
  assert.equal(noSavedAnalysis.result.status, "unavailable");
  assert.match(noSavedAnalysis.result.message, /沒有已保存的現金流試算/u);
  assert.equal(Object.hasOwn(noSavedAnalysis.result, "evidence"), false, "the read tool must not calculate a new result");

  snapshot.analyses.push(savedEvidence);
  const savedAnalysis = await catalog.execute("evidence.explain_current_cashflow", {}, context);
  assert.equal(savedAnalysis.result.status, "available");
  assert.deepEqual(savedAnalysis.result.evidence, savedEvidence);
  assert.deepEqual(savedAnalysis.result.sourceFacts.map((fact) => fact.factId), ["fact-synthetic-income"]);
});

test("Canvas cashflow charts are explicit, deterministic, read-only, and omit incomplete evidence", async () => {
  let writes = 0;
  const snapshot = {
    plan: { planId: "plan-local-default", activeRevisionId: "revision-synthetic-chart" },
    facts: Object.fromEntries([
      ["monthly_income", "8000000"],
      ["current_rent", "2000000"],
      ["target_rent", "2500000"],
      ["monthly_commitments", "2400000"],
      ["care_education", "1200000"]
    ].map(([fieldId, amountCents]) => [fieldId, {
      fieldId,
      factId: "fact-synthetic-" + fieldId,
      amountCents,
      currency: "HKD",
      unit: "monthly",
      certainty: "confirmed",
      validFrom: "2026-10",
      sourceLabel: "synthetic user entry"
    }]))
  };
  const catalog = createCapabilityCatalog({
    store: {
      async getSnapshot() { return structuredClone(snapshot); },
      async saveAnalysis() { writes += 1; throw new Error("chart presentation must not persist analysis"); },
      async commitBudget() { writes += 1; throw new Error("chart presentation must not save facts"); }
    }
  });
  const context = {
    planId: "plan-local-default",
    runId: "run-synthetic-chart-capability",
    currentUserText: "請用圖表拆解每月收入和支出"
  };
  const modelSelectedChart = await catalog.execute("canvas.show_chart", { chartId: "monthly_income_expense_breakdown" }, {
    ...context, currentUserText: "請用圖表看看投資組合"
  });
  assert.equal(modelSelectedChart.result.status, "available", "tool selection is semantic; the platform checks the fixed chart schema and finance evidence");
  const omittedChartScope = await catalog.execute("canvas.show_chart", {
    chartId: "monthly_income_expense_breakdown", scopeId: null, accountLabel: null
  }, { ...context, runId: "run-synthetic-chart-null-options" });
  assert.equal(omittedChartScope.result.status, "available", "provider nulls for unused chart options mean no selection");
  await assert.rejects(catalog.execute("canvas.show_chart", {
    chartId: "monthly_income_expense_breakdown", values: ["model-invented"]
  }, context), (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("canvas.show_chart", {
    chartId: "monthly_income_expense_breakdown", scopeId: "cash_on_hand"
  }, context), (error) => error instanceof CapabilityError && error.status === "invalid",
  "only cash-balance history charts can include a cash scope");

  const shown = await catalog.execute("canvas.show_chart", { chartId: "monthly_income_expense_breakdown" }, context);
  assert.equal(shown.result.status, "available");
  assert.equal(shown.result.type, "chart-presentation");
  assert.equal(shown.result.readOnly, true);
  assert.equal(shown.result.evidence.valueCents, "1900000");
  assert.equal(shown.result.evidence.flowEvents.filter((event) => event.series === "proposed").length, 4);
  assert.equal(writes, 0);

  delete snapshot.facts.current_rent;
  const missingComparison = await catalog.execute("canvas.show_chart", { chartId: "cashflow_balance_comparison" }, {
    ...context,
    runId: "run-synthetic-chart-no-current-rent",
    currentUserText: "請用圖表比較目前和新租金每月餘額"
  });
  assert.equal(missingComparison.result.status, "insufficient");
  assert.deepEqual(missingComparison.result.missingFields.map((field) => field.fieldId), ["current_rent"]);

  delete snapshot.facts.care_education;
  const partial = await catalog.execute("canvas.show_chart", { chartId: "monthly_income_expense_breakdown" }, {
    ...context, runId: "run-synthetic-chart-partial"
  });
  assert.equal(partial.result.status, "insufficient");
  assert.equal(partial.result.evidence.coverage, "insufficient");
  assert.equal(Object.hasOwn(partial.result.evidence, "valueCents"), false);
  assert.equal(writes, 0);
});

test("session-only form analysis validates approved fields and never creates saved or resumable data", async () => {
  let writes = 0;
  const snapshot = {
    plan: { planId: "plan-local-default", activeRevisionId: null, scopeStatus: "unknown" },
    members: []
  };
  const store = {
    async getSnapshot() { return structuredClone(snapshot); },
    async saveAnalysis() { writes += 1; throw new Error("session-only analysis must not persist evidence"); },
    async commitBudget() { writes += 1; throw new Error("session-only analysis must not persist facts"); }
  };
  const catalog = createCapabilityCatalog({ store, getCandidate: () => null });
  const input = {
    formId: "family-budget-v2",
    values: {
      monthly_income: { amount: "80000", certainty: "estimate", effectiveMonth: "2026-10" },
      current_rent: { amount: "20000", certainty: "estimate", effectiveMonth: "2026-10" },
      target_rent: { amount: "25000", certainty: "estimate", effectiveMonth: "2026-10" },
      monthly_commitments: { amount: "24000", certainty: "estimate", effectiveMonth: "2026-10" },
      care_education: { amount: "12000", certainty: "estimate", effectiveMonth: "2026-10" }
    }
  };
  const context = { planId: "plan-local-default", runId: "synthetic-session-analysis", explicitUserAction: true };

  await assert.rejects(catalog.execute("finance.analyze_session_form", input, {
    ...context, explicitUserAction: false
  }), (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("finance.analyze_session_form", {
    ...input, values: { ...input.values, unapproved_account: { amount: "1", certainty: "confirmed" } }
  }, context), (error) => error instanceof CapabilityError && error.status === "invalid");

  const first = await catalog.execute("finance.analyze_session_form", input, context);
  const second = await catalog.execute("finance.analyze_session_form", input, { ...context, runId: "synthetic-session-analysis-repeat" });
  assert.equal(first.status, "ok");
  assert.equal(first.dataVersion, "session-only");
  assert.equal(first.result.type, "session-only-financial-analysis");
  assert.equal(first.result.persisted, false);
  assert.equal(first.result.evidence.coverage, "complete_for_metric");
  assert.equal(first.result.evidence.valueCents, "1900000");
  assert.equal(first.result.evidence.current.valueCents, "2400000");
  assert.equal(first.result.evidence.calcPolicyId, "hk-monthly-cashflow-demo-0.1.0");
  assert.equal(first.result.evidence.inputHash, second.result.evidence.inputHash, "identical user inputs produce a stable deterministic input hash");
  assert.ok(first.result.fields.every((field) => field.destination.includes("不保存至計劃")));
  assert.equal((await catalog.execute("intake.get_session_draft", {}, context)).result.summary, null,
    "analysis-only input does not become a resumable session draft");

  const partial = await catalog.execute("finance.analyze_session_form", {
    formId: "family-budget-v2",
    values: {
      monthly_income: { amount: "80000", certainty: "estimate" },
      target_rent: { amount: "25000", certainty: "estimate" },
      monthly_commitments: { status: "unknown" }
    }
  }, { ...context, runId: "synthetic-session-analysis-partial" });
  assert.equal(partial.result.evidence.coverage, "insufficient");
  assert.equal(Object.hasOwn(partial.result.evidence, "valueCents"), false, "missing inputs do not produce a partial or zero-valued cashflow result");
  assert.equal(partial.result.fields.find((field) => field.fieldId === "monthly_commitments").status, "unknown");
  assert.equal(partial.result.fields.find((field) => field.fieldId === "care_education").status, "not_provided");
  assert.equal(writes, 0);
});

test("intake prefill must map to an exact source phrase for the same approved field", async () => {
  const catalog = setup();
  const context = {
    planId: "plan-local-default",
    runId: "synthetic-run",
    currentUserText: "搬到每月租金 HK$25,000"
  };
  await assert.rejects(catalog.execute("canvas.present_intake_form", {
    formId: "family-budget-v2",
    prefillCandidates: [{ fieldId: "monthly_income", amountCents: "2500000", sourceExcerpt: "搬到每月租金 HK$25,000" }]
  }, context), (error) => error instanceof CapabilityError && error.status === "invalid");

  await assert.rejects(catalog.execute("canvas.present_intake_form", {
    formId: "family-budget-v2",
    prefillCandidates: [],
    html: "<input>"
  }, context), (error) => error instanceof CapabilityError && error.status === "invalid");

  await assert.rejects(catalog.execute("canvas.present_intake_form", {
    formId: "family-budget-v2",
    prefillCandidates: [{ fieldId: "monthly_income", amountCents: "96000000", sourceExcerpt: "家庭收入每年 HK$960,000" }]
  }, { ...context, currentUserText: "家庭收入每年 HK$960,000" }),
  (error) => error instanceof CapabilityError && error.status === "invalid");
});

test("session notes require explicit source text and stay in the capability's ephemeral memory", async () => {
  const catalog = setup();
  const noteText = "synthetic reminder to compare two rent options";
  const context = {
    planId: "plan-local-default",
    runId: "synthetic-note-run",
    currentUserText: "Please note this: " + noteText
  };
  const intentExcerpt = "Please note this";
  await assert.rejects(catalog.execute("canvas.add_session_note", { noteText }, {
    ...context,
    currentUserText: "I may want to remember something later"
  }), (error) => error instanceof CapabilityError && error.status === "invalid");
  await assert.rejects(catalog.execute("canvas.add_session_note", { noteText: "invented text" }, context),
    (error) => error instanceof CapabilityError && error.status === "invalid");
  const questionAboutNotes = "Can you tell me what notes are saved? I may want to remember something later: " + noteText;
  await assert.rejects(catalog.execute("canvas.add_session_note", { noteText, intentExcerpt: "I may want to remember something later" }, {
    ...context,
    currentUserText: questionAboutNotes
  }), (error) => error instanceof CapabilityError && error.status === "invalid",
  "quoting the user's text does not authorize turning a question into a note");

  const created = await catalog.execute("canvas.add_session_note", { noteText, intentExcerpt }, context);
  assert.equal(created.result.note.text, noteText);
  const listed = await catalog.execute("canvas.list_session_notes", {}, {
    planId: "plan-local-default", runId: "synthetic-note-list"
  });
  assert.deepEqual(listed.result.notes.map((note) => note.noteId), [created.result.note.noteId]);
  const explicitlySelected = await catalog.execute("canvas.show_note", { noteId: created.result.note.noteId }, {
    planId: "plan-local-default", runId: "synthetic-note-read"
  });
  assert.equal(explicitlySelected.result.note.text, noteText);
  await assert.rejects(catalog.execute("canvas.get_session_note", { noteId: "note-missing" }, {
    planId: "plan-local-default", runId: "synthetic-note-read", explicitUserAction: true
  }), (error) => error instanceof CapabilityError && error.status === "unavailable");

  await assert.rejects(catalog.execute("canvas.update_session_note", {
    noteId: created.result.note.noteId, text: "edited synthetic note"
  }, { planId: "plan-local-default", runId: "synthetic-note-update" }),
  (error) => error instanceof CapabilityError && error.status === "invalid");
  const updated = await catalog.execute("canvas.update_session_note", {
    noteId: created.result.note.noteId, text: "edited synthetic note"
  }, { planId: "plan-local-default", runId: "synthetic-note-update", explicitUserAction: true });
  assert.equal(updated.result.note.text, "edited synthetic note");

  await assert.rejects(catalog.execute("canvas.delete_session_note", { noteId: created.result.note.noteId }, {
    planId: "plan-local-default", runId: "synthetic-note-delete"
  }), (error) => error instanceof CapabilityError && error.status === "invalid");
  await catalog.execute("canvas.delete_session_note", { noteId: created.result.note.noteId }, {
    planId: "plan-local-default", runId: "synthetic-note-delete", explicitUserAction: true
  });
  const empty = await catalog.execute("canvas.list_session_notes", {}, {
    planId: "plan-local-default", runId: "synthetic-note-list-empty"
  });
  assert.deepEqual(empty.result.notes, []);
});

test("session budget drafts can be paused and resumed without converting blank fields into unknown or plan data", async () => {
  const catalog = setup();
  const baseContext = { planId: "plan-local-default", runId: "synthetic-draft-run" };
  const input = {
    formId: "family-budget-v2",
    values: {
      monthly_income: { amount: "80000", certainty: "estimate", effectiveMonth: "2026-10" },
      monthly_commitments: { status: "unknown" }
    }
  };
  const sourceByField = {
    monthly_income: {
      sourceRef: "session-turn:synthetic-draft-run",
      sourceLabel: "合成對話來源",
      sourceExcerpt: "每月實收收入大約 HK$80,000",
      amountCents: "8000000",
      certainty: "estimate"
    },
    monthly_commitments: {
      sourceRef: "session-turn:synthetic-draft-run",
      sourceLabel: "合成對話來源",
      sourceExcerpt: "每月其他開支暫時未知",
      amountCents: null,
      certainty: "unknown"
    }
  };

  await assert.rejects(catalog.execute("intake.pause_session_draft", input, baseContext),
    (error) => error instanceof CapabilityError && error.status === "invalid");
  const paused = await catalog.execute("intake.pause_session_draft", input, {
    ...baseContext, explicitUserAction: true, sourceByField
  });
  assert.equal(paused.result.summary.status, "paused");
  assert.equal(paused.result.summary.answeredCount, 2);

  const summary = await catalog.execute("intake.get_session_draft", {}, {
    planId: "plan-local-default", runId: "synthetic-draft-summary"
  });
  assert.equal(summary.result.summary.answeredCount, 2);
  assert.equal(JSON.stringify(summary.result).includes("8000000"), false, "automatic summary reads do not expose field values");

  const activeCanvasDraft = await catalog.execute("intake.get_session_draft", {}, {
    planId: "plan-local-default",
    runId: "synthetic-active-canvas-draft",
    currentFormValues: {
      monthly_income: { amount: "80000", certainty: "estimate" },
      target_rent: { amount: "25000", certainty: "estimate" }
    },
    sourceByField: {
      monthly_income: { sourceRef: "turn:1", sourceLabel: "合成對話來源", sourceExcerpt: "家庭收入估算", amountCents: "8000000", certainty: "estimate" },
      target_rent: { sourceRef: "turn:2", sourceLabel: "合成對話來源", sourceExcerpt: "新屋月租估算", amountCents: "2500000", certainty: "estimate" }
    }
  });
  assert.equal(activeCanvasDraft.result.summary.status, "active");
  assert.equal(activeCanvasDraft.result.summary.answeredCount, 2);
  assert.equal(activeCanvasDraft.result.values.monthly_income.amountCents, "8000000");
  assert.equal(activeCanvasDraft.result.values.target_rent.sourceLabel, "合成對話來源");
  assert.deepEqual(activeCanvasDraft.result.savedFieldIds, []);

  await assert.rejects(catalog.execute("intake.resume_session_draft", {}, baseContext),
    (error) => error instanceof CapabilityError && error.status === "invalid");
  const resumed = await catalog.execute("intake.resume_session_draft", {}, {
    ...baseContext, explicitUserAction: true
  });
  assert.deepEqual(resumed.result.values.map((value) => value.fieldId), ["monthly_commitments", "monthly_income"]);
  assert.equal(resumed.result.values[0].certainty, "unknown");
  assert.equal(resumed.result.values[1].amountCents, "8000000");
  assert.equal(resumed.result.values[1].effectiveMonth, "2026-10");
  assert.equal(resumed.result.prefill.monthly_income.sourceExcerpt, sourceByField.monthly_income.sourceExcerpt);
  assert.equal(Object.hasOwn(resumed.result.prefill, "current_rent"), false, "a skipped blank field stays absent rather than unknown or refused");

  await assert.rejects(catalog.execute("intake.discard_session_draft", {}, baseContext),
    (error) => error instanceof CapabilityError && error.status === "invalid");
  await catalog.execute("intake.discard_session_draft", {}, { ...baseContext, explicitUserAction: true });
  const cleared = await catalog.execute("intake.get_session_draft", {}, {
    planId: "plan-local-default", runId: "synthetic-draft-cleared"
  });
  assert.equal(cleared.result.summary, null);
});
