import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { CapabilityError, createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { MODEL_TOOLS } from "../src/platform/tool-directory.mjs";
import { createAdvisorRuntime } from "../src/advisor/runtime.mjs";

const temporaryRoot = path.join(process.cwd(), ".test-data");
const REQUIRED_TOOLS = MODEL_TOOLS.map((item) => item.function.name);

test("all current model tools are listed with schemas, contracts, and runtime discovery", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "candidate-tool-directory-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = createCapabilityCatalog({ store });
    const tools = catalog.listTools();
    const byId = new Map(tools.map((item) => [item.id, item]));
    const modelNames = new Set(MODEL_TOOLS.map((item) => item.function.name));
    for (const id of REQUIRED_TOOLS) {
      const tool = byId.get(id);
      assert.ok(tool, id + " is in the platform directory");
      assert.ok(tool.inputSchema, id + " has a typed input contract");
      assert.ok(tool.purpose && tool.description && tool.access && tool.confirmation && tool.presentation, id + " has discovery metadata");
      assert.ok(modelNames.has(id), id + " has a provider-compatible function definition");
    }
    assert.equal(byId.get("intake.submit_candidate").inputSchema, null,
      "the browser form submission handler is not a duplicate model-facing form write");

    let discovered = null;
    const runtime = createAdvisorRuntime({
      catalog,
      model: {
        providerMode: "synthetic-contract-check",
        async complete(request) {
          discovered = request;
          return { type: "final", message: "我已整理目前可以查看的資料。" };
        }
      }
    });
    await runtime.startIntent("請查看目前資料", { planId: "plan-local-default", runId: "run-synthetic-directory" });
    assert.ok(discovered.tools.some((item) => item.function.name === "planning_get_scope"));
    assert.ok(discovered.tools.some((item) => item.function.name === "finance_compare_scenarios"));
    assert.equal(discovered.toolDirectory.find((item) => item.id === "plan.publish_revision").availableInThisRun, false,
      "publishing a revision is kept out of the model's conversational tool set");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("candidate tools read current data, prepare drafts, and require confirmation before writes", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "candidate-tool-execution-"));
  try {
    const store = await createLocalStore(directory);
    const candidates = new Map();
    const actualCandidates = new Map();
    const catalog = createCapabilityCatalog({
      store,
      getCandidate: (id) => candidates.get(id) ?? null,
      setCandidate: (candidate) => candidates.set(candidate.candidateId, candidate),
      getActualCandidate: (id) => actualCandidates.get(id) ?? null,
      setActualCandidate: (candidate) => actualCandidates.set(candidate.candidateId, candidate)
    });
    const base = { planId: "plan-local-default", runId: "run-synthetic-tools" };

    const initialScope = await catalog.execute("planning.get_scope", {}, base);
    assert.equal(initialScope.result.status, "unknown");
    assert.equal(initialScope.result.householdCompleteness, "unknown");
    const goals = await catalog.execute("planning.get_goals", {}, base);
    assert.equal(goals.result.goalDiscoveryState, "not_discussed");
    assert.deepEqual(goals.result.goals, []);
    const assets = await catalog.execute("plan.get_assets_liabilities", {}, base);
    assert.equal(assets.result.assetCoverage, "not_collected");
    assert.equal(assets.result.liabilityCoverage, "not_collected");
    assert.equal(assets.result.totals, null);
    const explanation = await catalog.execute("evidence.explain_current_cashflow", {}, base);
    assert.equal(explanation.result.type, "analysis-explanation");
    assert.equal(explanation.result.status, "unavailable");
    const assumptions = await catalog.execute("evidence.list_assumptions", {}, base);
    assert.equal(assumptions.result.reviewStatus, "pending-finance-review");
    const schema = await catalog.execute("intake.get_form_schema", { formId: "family-budget-v2" }, base);
    assert.deepEqual(schema.result.form.fields.map((field) => field.fieldId), ["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"]);
    const form = await catalog.execute("canvas.present_intake_form", {
      formId: "family-budget-v2", prefillCandidates: []
    }, { ...base, currentUserText: "請打開家庭預算表" });
    assert.equal(form.result.form.formId, "family-budget-v2");

    const values = {
      monthly_income: { amount: "80000", certainty: "confirmed", effectiveMonth: "2026-10" },
      current_rent: { amount: "20000", certainty: "confirmed", effectiveMonth: "2026-10" },
      target_rent: { amount: "25000", certainty: "estimate", effectiveMonth: "2026-10" },
      monthly_commitments: { amount: "24000", certainty: "estimate", effectiveMonth: "2026-10" },
      care_education: { amount: "12000", certainty: "confirmed", effectiveMonth: "2026-10" }
    };
    const submitted = await catalog.execute("intake.submit_candidate", { formId: "family-budget-v2", values }, base);
    assert.equal(submitted.result.candidate.fields.length, 5);
    assert.equal((await store.getSnapshot()).plan.revisionNumber, 0, "candidate submission does not write a revision");
    const revisionCandidate = await catalog.execute("plan.prepare_revision", { formId: "family-budget-v2", values }, {
      ...base, runId: "run-synthetic-prepare-revision"
    });
    const candidate = revisionCandidate.result.candidate;
    await assert.rejects(catalog.execute("plan.publish_revision", {
      candidateId: candidate.candidateId, confirmationToken: candidate.confirmationToken
    }, { ...base, expectedRevisionId: null, userConfirmed: false }),
    (error) => error instanceof CapabilityError && error.status === "needs_confirmation");
    const published = await catalog.execute("plan.publish_revision", {
      candidateId: candidate.candidateId, confirmationToken: candidate.confirmationToken
    }, { ...base, expectedRevisionId: null, userConfirmed: true, idempotencyKey: "synthetic-publish-revision" });
    assert.equal(published.result.receipt.revisionNumber, 1);

    const activeSummary = await catalog.execute("plan.get_summary", {}, { ...base, runId: "run-synthetic-summary" });
    assert.equal(activeSummary.result.revisionNumber, 1);
    const revision = await catalog.execute("plan.get_revision", {}, { ...base, runId: "run-synthetic-revision" });
    assert.equal(revision.result.revision.revisionId, published.result.receipt.revisionId);
    const receipt = await catalog.execute("canvas.show_receipt", { receiptId: published.result.receipt.receiptId }, {
      ...base, runId: "run-synthetic-show-receipt", explicitUserAction: true
    });
    assert.equal(receipt.result.receipt.status, "saved");

    const projected = await catalog.execute("finance.project_monthly_cashflow", {}, { ...base, runId: "run-synthetic-cashflows" });
    assert.equal(projected.result.evidence.coverage, "complete_for_metric");
    const trace = await catalog.execute("evidence.trace_item", { itemId: projected.result.evidence.sourceFactIds[0] }, {
      ...base, runId: "run-synthetic-trace"
    });
    assert.equal(trace.result.type, "evidence-trace");
    assert.ok(Object.hasOwn(values, trace.result.item.fieldId));
    const metric = await catalog.execute("evidence.explain_current_cashflow", {}, {
      ...base, runId: "run-synthetic-metric"
    });
    assert.equal(metric.result.evidence.valueCents, "1900000");
    const scenario = await catalog.execute("finance.project_scenario", { changes: [
      { fieldId: "target_rent", amount: "30000", certainty: "estimate", effectiveMonth: "2026-10" }
    ] }, { ...base, runId: "run-synthetic-scenario", explicitUserAction: true });
    assert.equal(scenario.result.evidence.coverage, "complete_for_metric");
    const sourceBoundScenario = await catalog.execute("finance.project_scenario", { changes: [
      { fieldId: "target_rent", amount: "27000", certainty: "estimate", sourceExcerpt: "預計新租金 HK$27,000" }
    ] }, { ...base, runId: "run-synthetic-source-bound-scenario", currentUserText: "我想比較預計新租金 HK$27,000" });
    assert.equal(sourceBoundScenario.result.evidence.changes[0].amountCents, "2700000");
    await assert.rejects(catalog.execute("finance.project_scenario", { changes: [
      { fieldId: "target_rent", amount: "29000", certainty: "estimate", sourceExcerpt: "預計新租金 HK$27,000" }
    ] }, { ...base, runId: "run-synthetic-invented-scenario", currentUserText: "我想比較預計新租金 HK$27,000" }),
    (error) => error instanceof CapabilityError && error.status === "invalid");
    const scenarios = await catalog.execute("finance.compare_scenarios", { scenarios: [
      { label: "合成方案 A", changes: [{ fieldId: "target_rent", amount: "27000", certainty: "estimate" }] },
      { label: "合成方案 B", changes: [{ fieldId: "care_education", amount: "14000", certainty: "estimate" }] }
    ] }, { ...base, runId: "run-synthetic-compare-scenarios", explicitUserAction: true });
    assert.equal(scenarios.result.comparisons.length, 2);
    assert.equal(scenarios.result.persisted, false);

    const savedScenario = await store.saveScenario({
      scenario: { scenarioId: "scenario-synthetic-review", label: "合成方案 A", baseRevisionId: published.result.receipt.revisionId,
        changes: scenario.result.evidence.changes, evidence: scenario.result.evidence, createdAt: new Date().toISOString() },
      idempotencyKey: "scenario-synthetic-review", payloadHash: "synthetic-review-hash"
    });
    assert.equal(savedScenario.status, "ok");
    const reviewed = await catalog.execute("comparison.review", { scenarioId: "scenario-synthetic-review" }, {
      ...base, runId: "run-synthetic-review"
    });
    assert.equal(reviewed.result.scenarios[0].label, "合成方案 A");
    await assert.rejects(catalog.execute("comparison.adopt", { scenarioId: "scenario-synthetic-review" }, {
      ...base, runId: "run-synthetic-adopt-denied", expectedRevisionId: published.result.receipt.revisionId, userConfirmed: false
    }), (error) => error instanceof CapabilityError && error.status === "needs_confirmation");
    const adopted = await catalog.execute("comparison.adopt", { scenarioId: "scenario-synthetic-review" }, {
      ...base, runId: "run-synthetic-adopt", expectedRevisionId: published.result.receipt.revisionId,
      userConfirmed: true, idempotencyKey: "synthetic-adopt-scenario"
    });
    assert.equal(adopted.result.receipt.command, "adopt-scenario");

    const firstActual = await catalog.execute("actuals.prepare_observation", {
      scopeId: "single_cash_account", accountLabel: "Synthetic daily", asOfDate: "2026-10-15", amount: "5000", certainty: "estimate"
    }, { ...base, runId: "run-synthetic-actual-prepare", explicitUserAction: true });
    assert.equal(firstActual.result.status, "validated_pending_confirmation");
    assert.equal((await store.getSnapshot()).actualObservations.length, 0, "preparing an observation does not save it");
    const { amountCents: _firstCents, observationKind: _firstKind, ...firstObservation } = firstActual.result.observation;
    const originalSaved = await catalog.execute("actuals.record_observation", firstObservation, {
      ...base, runId: "run-synthetic-actual-save", userConfirmed: true, idempotencyKey: firstActual.result.candidateId
    });
    const correction = await catalog.execute("actuals.correct_observation", {
      observationId: originalSaved.result.observation.observationId, scopeId: "single_cash_account", accountLabel: "Synthetic daily",
      asOfDate: "2026-10-15", amount: "5200", certainty: "confirmed"
    }, { ...base, runId: "run-synthetic-actual-correction", explicitUserAction: true });
    assert.equal(correction.result.observation.observationKind, "correction");
    assert.equal(correction.result.observation.supersedesObservationId, originalSaved.result.observation.observationId);
    const { amountCents: _correctedCents, observationKind: _correctedKind, ...correctedObservation } = correction.result.observation;
    const corrected = await catalog.execute("actuals.record_observation", correctedObservation, {
      ...base, runId: "run-synthetic-actual-correction-save", userConfirmed: true, idempotencyKey: correction.result.candidateId
    });
    assert.equal(corrected.result.observation.amountCents, "520000");
    await assert.rejects(catalog.execute("actuals.correct_observation", {
      observationId: originalSaved.result.observation.observationId, scopeId: "single_cash_account", accountLabel: "Synthetic daily",
      asOfDate: "2026-10-16", amount: "5300", certainty: "confirmed"
    }, { ...base, runId: "run-synthetic-stale-actual-correction", explicitUserAction: true }),
    (error) => error instanceof CapabilityError && error.status === "conflict");
    const coverage = await catalog.execute("planning.get_coverage", {}, { ...base, runId: "run-synthetic-full-coverage" });
    assert.equal(coverage.result.actualCashObservations.count, 2);

    const createdNote = await catalog.execute("canvas.add_session_note", {
      noteText: "記錄合成筆記",
      intentExcerpt: "請幫我記低"
    }, {
      ...base, runId: "run-synthetic-note", currentUserText: "請幫我記低：記錄合成筆記"
    });
    const shownNote = await catalog.execute("canvas.show_note", { noteId: createdNote.result.note.noteId }, {
      ...base, runId: "run-synthetic-show-note", explicitUserAction: true
    });
    assert.equal(shownNote.result.note.text, "記錄合成筆記");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
