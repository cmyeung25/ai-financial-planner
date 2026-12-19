import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  combineIntakeCoverageReconciliations,
  createIntakeCoverageProofKey,
  describeIntakeToolItems,
  evaluateIntakeCoverageManifest,
  intakeCoverageEnabled,
  linkIntakeItemsToReceipts,
  locateSourceSpan,
  reconcileIntakeCoverage
} from "../src/advisor/intake-coverage-reconciliation.mjs";
import { createTestRuntime } from "./helpers/runtime-with-test-catalog.mjs";

const sourceMessages = [
  { messageId: "message-mixed-1", role: "user", content: "本人每月收入 HKD 66,000；太太每月收入 HKD 40,000。" },
  { messageId: "message-mixed-2", role: "user", content: "每月家用 HKD 10,000。" }
];
const TEST_PROOF_KEY = Buffer.from("g02-r1-synthetic-proof-key-32-bytes", "utf8");
const COMMIT_TIME = "2026-11-28T08:00:00.000Z";

function factInput({ fieldId = "as_is_monthly_income_self", value = "66000", sourceExcerpt = "本人每月收入 HKD 66,000" } = {}) {
  return {
    fieldId, subjectId: null, financialItemId: null, value, unit: "currency_amount", currency: "HKD",
    cadence: "monthly", temporalBasis: "current-state", validFrom: null, validTo: null,
    ownerId: null, payerId: null, sourceExcerpt
  };
}

function baseSnapshot({ facts = [], cashflow = [], captures = [], receipts = [], revisions = ["rev-0"] } = {}) {
  const revisionRows = revisions.map((revision) => typeof revision === "string" ? {
    revisionId: revision, revisionNumber: 0, command: null, createdAt: COMMIT_TIME,
    financialFactIds: [], financialItemRevisionRefs: [], balanceObservationIds: [], cashflowRecordIds: []
  } : revision);
  return {
    plan: { activeRevisionId: revisionRows.at(-1)?.revisionId ?? null },
    revisions: revisionRows,
    facts: [],
    actualObservations: [],
    receipts: [],
    planning: {
      financialFacts: facts,
      financialItems: [],
      financialItemRevisions: [],
      balanceObservations: [],
      pendingMonthlyCashflowCaptures: captures,
      monthlyCashflowRecords: cashflow,
      receipts
    }
  };
}

function savedFactRun({ callId = "call-fact-1", input = factInput(), factId = "fact-1", revisionId = "rev-1", omitReceipt = false, omitStore = false, source = sourceMessages } = {}) {
  const args = { facts: [input] };
  const proposed = describeIntakeToolItems("financial_facts.prepare_batch", args, { toolCallId: callId, sourceMessages: source });
  const rows = [{ factId, ...input, status: "saved" }];
  const persistedReceipt = { receiptId: "receipt-1", entityType: "financial_fact", entityId: factId,
    command: "confirm-financial-fact-batch", committedAt: COMMIT_TIME };
  const resultEnvelope = { status: "ok", dataVersion: revisionId, result: {
    type: "financial-fact-batch-save", status: "ok", planRevisionId: revisionId, facts: rows, unchangedFacts: [],
    ...(omitReceipt ? {} : { receipts: [persistedReceipt] })
  } };
  const itemReceipts = linkIntakeItemsToReceipts("financial_facts.prepare_batch", args, resultEnvelope, {
    toolCallId: callId, sourceMessages: source, revisionId, proofKey: TEST_PROOF_KEY
  });
  const revision = { revisionId, revisionNumber: 1, command: "confirm-financial-fact-batch", createdAt: COMMIT_TIME,
    financialFactIds: [factId], financialItemRevisionRefs: [], balanceObservationIds: [], cashflowRecordIds: [] };
  const runEvents = [
    { event: "model_tool_proposed", toolCallId: callId, capabilityId: "financial_facts.prepare_batch", items: proposed },
    { event: "tool_call_submitted", toolCallId: callId, capabilityId: "financial_facts.prepare_batch", intakeItems: proposed },
    {
      event: "tool_result", toolCallId: callId, capabilityId: "financial_facts.prepare_batch",
      dataVersionBefore: "rev-0", dataVersionAfter: revisionId,
      result: {
        envelopeStatus: "ok", resultType: "financial-fact-batch-save", resultStatus: "ok", errorKind: null,
      recordIds: { factId: [factId] }, recordCount: 1, fieldIds: [input.fieldId]
      },
      itemReceipts
    }
  ];
  const storeSnapshot = baseSnapshot({
    facts: omitStore ? [] : [rows[0]],
    receipts: omitReceipt ? [] : [persistedReceipt],
    revisions: revisionId === "rev-0" ? ["rev-0"] : ["rev-0", revision]
  });
  return { runId: callId, runEvents, storeSnapshot, sourceMessages: source, proofKey: TEST_PROOF_KEY };
}

test("source spans bind to one user message and reject ambiguous excerpts", () => {
  const matched = locateSourceSpan("本人每月收入 HKD 66,000", sourceMessages);
  assert.equal(matched.status, "matched");
  assert.equal(matched.sourceMessageId, "message-mixed-1");
  assert.deepEqual(matched.span, { start: 0, end: "本人每月收入 HKD 66,000".length });
  assert.equal(locateSourceSpan("每月", [
    { messageId: "m1", role: "user", content: "每月 A；每月 B" }
  ]).status, "ambiguous");
});

test("a proposed item that never reaches a tool is pending and is not reported as saved", () => {
  const args = { facts: [factInput()] };
  const items = describeIntakeToolItems("financial_facts.prepare_batch", args, { toolCallId: "call-proposed", sourceMessages });
  const result = reconcileIntakeCoverage({
    runId: "run-proposed",
    runEvents: [{ event: "model_tool_proposed", toolCallId: "call-proposed", capabilityId: "financial_facts.prepare_batch", items }],
    sourceMessages,
    storeSnapshot: baseSnapshot()
  });
  assert.equal(result.overallStatus, "incomplete");
  assert.equal(result.pendingCount, 1);
  assert.equal(result.items[0].unresolvedReason, "model_proposed_but_tool_call_not_submitted");
  assert.equal(result.items[0].persistence.storeMatched, false);
});

test("saved requires linked tool receipt, Store readback, revision and source span", () => {
  const observed = savedFactRun();
  const result = reconcileIntakeCoverage(observed);
  assert.equal(result.overallStatus, "saved");
  assert.equal(result.savedCount, 1);
  assert.equal(result.uniqueSavedRecordCount, 1);
  assert.equal(result.items[0].source.sourceMessageId, "message-mixed-1");
  assert.deepEqual(result.items[0].persistence.recordIds, ["fact-1"]);
  assert.equal(result.items[0].persistence.receiptMatched, true);
  assert.equal(result.items[0].persistence.storeMatched, true);
  assert.equal(result.items[0].persistence.revisionMatched, true);
});

test("LocalStore snapshot's object-shaped legacy facts do not break planning fact reconciliation", () => {
  const observed = savedFactRun();
  observed.storeSnapshot.facts = { monthly_income: "5500000" };
  const result = reconcileIntakeCoverage(observed);
  assert.equal(result.items[0].status, "saved");
  assert.deepEqual(result.items[0].persistence.recordIds, ["fact-1"]);
});

test("missing tool receipt, Store row, revision, or source is unexplained rather than silently saved", () => {
  const noReceipt = reconcileIntakeCoverage(savedFactRun({ omitReceipt: true }));
  assert.equal(noReceipt.items[0].status, "unexplained");
  assert.equal(noReceipt.items[0].unresolvedReason, "store_receipt_not_uniquely_linked_to_record");

  const noStore = reconcileIntakeCoverage(savedFactRun({ omitStore: true }));
  assert.equal(noStore.items[0].status, "unexplained");
  assert.equal(noStore.items[0].unresolvedReason, "linked_record_not_found_in_store_readback");

  const noRevision = savedFactRun({ revisionId: "rev-missing" });
  noRevision.storeSnapshot.revisions = [{ revisionId: "rev-0" }];
  noRevision.storeSnapshot.plan.activeRevisionId = "rev-0";
  const noRevisionResult = reconcileIntakeCoverage(noRevision);
  assert.equal(noRevisionResult.items[0].status, "unexplained");
  assert.equal(noRevisionResult.items[0].unresolvedReason, "operation_revision_not_found");

  const noSource = reconcileIntakeCoverage(savedFactRun({ source: [] }));
  assert.equal(noSource.items[0].status, "unexplained");
  assert.equal(noSource.items[0].unresolvedReason, "source_excerpt_not_found");
});

test("rejection, execution failure and mixed partial success remain distinct", () => {
  const first = savedFactRun({ callId: "call-saved", factId: "fact-saved", revisionId: "rev-1" });
  const secondInput = factInput({ fieldId: "as_is_monthly_income_partner", value: "40000", sourceExcerpt: "太太每月收入 HKD 40,000" });
  const secondArgs = { facts: [secondInput] };
  const secondItems = describeIntakeToolItems("financial_facts.prepare_batch", secondArgs, { toolCallId: "call-rejected", sourceMessages });
  first.runEvents.push(
    { event: "model_tool_proposed", toolCallId: "call-rejected", capabilityId: "financial_facts.prepare_batch", items: secondItems },
    { event: "tool_call_submitted", toolCallId: "call-rejected", capabilityId: "financial_facts.prepare_batch", intakeItems: secondItems },
    { event: "tool_result", toolCallId: "call-rejected", capabilityId: "financial_facts.prepare_batch", result: { envelopeStatus: "invalid", resultType: "capability-error", resultStatus: "invalid", errorKind: "invalid", recordIds: {}, recordCount: null }, dataVersionBefore: "rev-1", dataVersionAfter: null }
  );
  const partial = reconcileIntakeCoverage(first);
  assert.equal(partial.overallStatus, "partial");
  assert.equal(partial.savedCount, 1);
  assert.equal(partial.rejectedCount, 1);
  assert.equal(partial.items[1].status, "rejected");
  const partialManifest = { manifestId: "partial-two-earners", sourceMessages, expectedItems: [
    { itemId: "expected-self", itemKind: "financial_fact", sourceExcerpt: "本人每月收入 HKD 66,000", semantic: { fieldId: "as_is_monthly_income_self", value: "66000", currency: "HKD", cadence: "monthly" } },
    { itemId: "expected-partner", itemKind: "financial_fact", sourceExcerpt: "太太每月收入 HKD 40,000", semantic: { fieldId: "as_is_monthly_income_partner", value: "40000", currency: "HKD", cadence: "monthly" } }
  ] };
  const partialEvaluation = evaluateIntakeCoverageManifest(partial, partialManifest, { storeSnapshot: first.storeSnapshot });
  assert.deepEqual(partialEvaluation.results.map((item) => item.status), ["saved", "rejected"]);
  assert.deepEqual(partialEvaluation.coverage.sourceSpan, { status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0 });
  assert.deepEqual(partialEvaluation.coverage.proposal, { status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0 });
  assert.deepEqual(partialEvaluation.coverage.submission, { status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0 });
  assert.deepEqual(partialEvaluation.coverage.execution, { status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0 });
  assert.deepEqual(partialEvaluation.coverage.durableStore, { status: "available", numerator: 1, denominator: 2, ratio: 0.5, unavailableCount: 1 });

  const failedItem = describeIntakeToolItems("financial_facts.prepare_batch", { facts: [secondInput] }, { toolCallId: "call-failed", sourceMessages });
  const failed = reconcileIntakeCoverage({
    runEvents: [
      { event: "model_tool_proposed", toolCallId: "call-failed", capabilityId: "financial_facts.prepare_batch", items: failedItem },
      { event: "tool_call_submitted", toolCallId: "call-failed", capabilityId: "financial_facts.prepare_batch", intakeItems: failedItem },
      { event: "tool_failed", toolCallId: "call-failed", capabilityId: "financial_facts.prepare_batch", failure: { category: "runtime_error" } }
    ], sourceMessages, storeSnapshot: baseSnapshot()
  });
  assert.equal(failed.items[0].status, "rejected");
  assert.equal(failed.items[0].unresolvedReason, "runtime_error");
});

test("independent manifest exposes an omitted source item without using later persistence to erase earlier evidence", () => {
  const observed = savedFactRun();
  const reconciliation = reconcileIntakeCoverage(observed);
  const manifest = {
    manifestId: "held-out-finance-mix-01",
    fixtureOnlyMarker: "NOT_FOR_MODEL_CONTEXT_G02_HOLDOUT",
    sourceMessages,
    expectedItems: [
      { itemId: "expect-self", itemKind: "financial_fact", sourceExcerpt: "本人每月收入 HKD 66,000", semantic: { fieldId: "as_is_monthly_income_self", value: "66000", currency: "HKD", cadence: "monthly" } },
      { itemId: "expect-partner", itemKind: "financial_fact", sourceExcerpt: "太太每月收入 HKD 40,000", semantic: { fieldId: "as_is_monthly_income_partner", value: "40000", currency: "HKD", cadence: "monthly" } }
    ]
  };
  const evaluated = evaluateIntakeCoverageManifest(reconciliation, manifest, { storeSnapshot: observed.storeSnapshot });
  assert.equal(evaluated.fixtureInjectedIntoModelContext, false);
  assert.equal(evaluated.results[0].semanticMatch, true);
  assert.equal(evaluated.results[0].semanticEvidenceSource, "store_readback_vs_manifest");
  assert.equal(evaluated.results[1].status, "pending");
  assert.equal(evaluated.results[1].sourceSpan.status, "present");
  assert.equal(evaluated.results[1].proposal.status, "not_observed");
  assert.equal(evaluated.results[1].stage, "source_span_present_but_no_tool_proposal_observed");
  assert.deepEqual(evaluated.coverage.sourceSpan, {
    status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0
  });
  assert.deepEqual(evaluated.coverage.proposal, {
    status: "available", numerator: 1, denominator: 2, ratio: 0.5, unavailableCount: 1
  });
  assert.deepEqual(evaluated.coverage.submission, {
    status: "available", numerator: 1, denominator: 2, ratio: 0.5, unavailableCount: 1
  });
  assert.deepEqual(evaluated.coverage.execution, {
    status: "available", numerator: 1, denominator: 2, ratio: 0.5, unavailableCount: 1
  });
  assert.deepEqual(evaluated.coverage.durableStore, {
    status: "available", numerator: 1, denominator: 2, ratio: 0.5, unavailableCount: 1
  });
  assert.equal(evaluated.results[1].causeDistinguishable, false);
  assert.equal(evaluated.overallStatus, "fail");
  assert.equal(JSON.stringify(reconciliation).includes(manifest.fixtureOnlyMarker), false);
  assert.equal(reconciliation.coverage.source.status, "unavailable",
    "a production trace without independent source ground truth cannot claim semantic completeness");
  assert.equal(reconciliation.coverage.sourceSpan.status, "unavailable");
  assert.equal(reconciliation.coverage.semantic.status, "unavailable",
    "a production trace must not claim semantic coverage without an independent manifest");
});

test("manifest checks every Record ID and treats source items without itemId as unexpected", () => {
  const observed = savedFactRun();
  const manifest = { manifestId: "manifest-single-income", sourceMessages, expectedItems: [{
    itemId: "expected-self", itemKind: "financial_fact", sourceExcerpt: "本人每月收入 HKD 66,000",
    semantic: { fieldId: "as_is_monthly_income_self", value: "66000" }
  }] };
  const complete = reconcileIntakeCoverage(observed);
  const multiRecord = structuredClone(complete);
  multiRecord.items[0].persistence.recordIds.push("missing-second-record");
  const multiRecordResult = evaluateIntakeCoverageManifest(multiRecord, manifest, { storeSnapshot: observed.storeSnapshot });
  assert.equal(multiRecordResult.results[0].status, "unexplained");
  assert.equal(multiRecordResult.overallStatus, "fail");

  const missingItemId = structuredClone(complete);
  missingItemId.items[0].itemId = null;
  const missingIdResult = evaluateIntakeCoverageManifest(missingItemId, manifest, { storeSnapshot: observed.storeSnapshot });
  assert.equal(missingIdResult.results[0].status, "unexplained");
  assert.equal(missingIdResult.unexpectedActualItems.length, 1);
  assert.equal(missingIdResult.unexpectedActualItems[0].itemId, null);
});

test("an extra observed item without itemId stays unexpected beside a valid saved item", () => {
  const observed = savedFactRun();
  const reconciliation = reconcileIntakeCoverage(observed);
  reconciliation.items.push({ ...structuredClone(reconciliation.items[0]), itemId: null, status: "unexplained" });
  const manifest = { manifestId: "manifest-extra-no-item-id", sourceMessages, expectedItems: [{
    itemId: "expected-self", itemKind: "financial_fact", sourceExcerpt: "本人每月收入 HKD 66,000",
    semantic: { fieldId: "as_is_monthly_income_self", value: "66000" }
  }] };
  const evaluation = evaluateIntakeCoverageManifest(reconciliation, manifest, { storeSnapshot: observed.storeSnapshot });
  assert.equal(evaluation.schemaVersion, "northstar-intake-coverage-manifest@1.1.0");
  assert.equal(evaluation.results[0].status, "saved");
  assert.deepEqual(evaluation.unexpectedActualItems.map((item) => item.reason), ["missing_item_id"]);
  assert.equal(evaluation.overallStatus, "fail");
});

test("held-out fixture is evaluated independently and reports a missing household earner", async () => {
  const fixturePath = new URL("./fixtures/g02-heldout-intake-manifest.json", import.meta.url);
  const manifest = JSON.parse(await readFile(fileURLToPath(fixturePath), "utf8"));
  const actual = savedFactRun({
    input: factInput({
      fieldId: "as_is_monthly_income_self",
      value: "58500",
      sourceExcerpt: manifest.expectedItems[0].sourceExcerpt
    }),
    factId: "heldout-saved-self-income",
    source: manifest.sourceMessages
  });
  const reconciliation = reconcileIntakeCoverage(actual);
  const evaluation = evaluateIntakeCoverageManifest(reconciliation, manifest, { storeSnapshot: actual.storeSnapshot });
  assert.equal(evaluation.fixtureInjectedIntoModelContext, false);
  assert.equal(evaluation.fixtureAppliedAfterRun, true);
  assert.equal(evaluation.overallStatus, "fail");
  assert.deepEqual(evaluation.results.map((item) => item.status), ["saved", "pending"]);
  assert.equal(evaluation.results[0].semanticMatch, true);
  assert.equal(evaluation.results[1].causeDistinguishable, false);
  assert.equal(evaluation.coverage.sourceSpan.denominator, 2);
  assert.equal(evaluation.coverage.proposal.denominator, 2);
  assert.equal(evaluation.coverage.submission.denominator, 2);
  assert.equal(evaluation.coverage.execution.denominator, 2);
  assert.equal(evaluation.coverage.durableStore.denominator, 2);
  assert.equal(evaluation.coverage.semanticReadback.denominator, 2);
});

test("two same-income earners map by source span and semantic fields, not equal amounts or result order", () => {
  const messages = [{ messageId: "message-equal-earners", role: "user", content: "本人每月收入 HKD 40,000；太太每月收入 HKD 40,000。" }];
  const inputs = [
    factInput({ value: "40000", sourceExcerpt: "本人每月收入 HKD 40,000" }),
    factInput({ fieldId: "as_is_monthly_income_partner", value: "40000", sourceExcerpt: "太太每月收入 HKD 40,000" })
  ];
  const args = { facts: inputs };
  const callId = "call-two-facts";
  const items = describeIntakeToolItems("financial_facts.prepare_batch", args, { toolCallId: callId, sourceMessages: messages });
  const receiptRows = ["fact-self", "fact-partner"].map((entityId, index) => ({
    receiptId: `receipt-${index}`, entityType: "financial_fact", entityId,
    command: "confirm-financial-fact-batch", committedAt: COMMIT_TIME
  }));
  const resultEnvelope = { status: "ok", dataVersion: "rev-2", result: { type: "financial-fact-batch-save", status: "ok", planRevisionId: "rev-2",
    facts: [{ ...inputs[1], factId: "fact-partner" }, { ...inputs[0], factId: "fact-self" }], receipts: receiptRows } };
  const links = linkIntakeItemsToReceipts("financial_facts.prepare_batch", args, resultEnvelope, {
    toolCallId: callId, sourceMessages: messages, revisionId: "rev-2", proofKey: TEST_PROOF_KEY
  });
  const recordFacts = [
    { ...inputs[0], factId: "fact-self", status: "saved" },
    { ...inputs[1], factId: "fact-partner", status: "saved" }
  ];
  const run = {
    sourceMessages: messages,
    proofKey: TEST_PROOF_KEY,
    storeSnapshot: baseSnapshot({ facts: recordFacts, receipts: receiptRows, revisions: ["rev-0", {
      revisionId: "rev-2", revisionNumber: 2, command: "confirm-financial-fact-batch", createdAt: COMMIT_TIME,
      financialFactIds: recordFacts.map((fact) => fact.factId).sort(), financialItemRevisionRefs: [], balanceObservationIds: [], cashflowRecordIds: []
    }] }),
    runEvents: [
      { event: "model_tool_proposed", toolCallId: callId, capabilityId: "financial_facts.prepare_batch", items },
      { event: "tool_call_submitted", toolCallId: callId, capabilityId: "financial_facts.prepare_batch", intakeItems: items },
      { event: "tool_result", toolCallId: callId, capabilityId: "financial_facts.prepare_batch", result: { envelopeStatus: "ok", resultType: "financial-fact-batch-save", resultStatus: "ok", recordIds: { factId: ["fact-self", "fact-partner"] } }, itemReceipts: links, dataVersionAfter: "rev-2" }
    ]
  };
  const reconciliation = reconcileIntakeCoverage(run);
  assert.equal(reconciliation.savedCount, 2);
  assert.equal(new Set(reconciliation.items.map((item) => item.source.sourceMessageId)).size, 1);
  assert.deepEqual(reconciliation.items.map((item) => item.persistence.recordIds[0]), ["fact-self", "fact-partner"]);
  const manifest = { manifestId: "same-income-two-earners", sourceMessages: messages, expectedItems: [
    { itemId: "expected-self", itemKind: "financial_fact", sourceExcerpt: "本人每月收入 HKD 40,000", semantic: { fieldId: "as_is_monthly_income_self", value: "40000", currency: "HKD", cadence: "monthly" } },
    { itemId: "expected-partner", itemKind: "financial_fact", sourceExcerpt: "太太每月收入 HKD 40,000", semantic: { fieldId: "as_is_monthly_income_partner", value: "40000", currency: "HKD", cadence: "monthly" } }
  ] };
  const evaluation = evaluateIntakeCoverageManifest(reconciliation, manifest, { storeSnapshot: run.storeSnapshot });
  assert.deepEqual(evaluation.results.map((item) => item.status), ["saved", "saved"]);
  assert.deepEqual(evaluation.coverage.proposal, { status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0 });
  assert.deepEqual(evaluation.coverage.submission, { status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0 });
  assert.deepEqual(evaluation.coverage.execution, { status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0 });
  assert.deepEqual(evaluation.coverage.durableStore, { status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0 });
  assert.deepEqual(evaluation.coverage.semanticReadback, { status: "available", numerator: 2, denominator: 2, ratio: 1, unavailableCount: 0 });
});

test("same-count amount or owner mismatches never receive an ordinal record link", () => {
  const cases = [
    {
      input: factInput(),
      row: { ...factInput(), value: "66001", factId: "wrong-amount" }
    },
    {
      input: { ...factInput({ fieldId: "as_is_monthly_income_partner", sourceExcerpt: "太太每月收入 HKD 40,000" }), ownerId: "partner" },
      row: { ...factInput({ fieldId: "as_is_monthly_income_partner", sourceExcerpt: "太太每月收入 HKD 40,000" }), ownerId: "self", factId: "wrong-owner" }
    }
  ];
  for (const [index, { input, row }] of cases.entries()) {
    const links = linkIntakeItemsToReceipts("financial_facts.prepare_batch", { facts: [input] }, {
      status: "ok", dataVersion: `rev-wrong-${index}`, result: {
        type: "financial-fact-batch-save", planRevisionId: `rev-wrong-${index}`, facts: [row],
        receipts: [{ receiptId: `receipt-wrong-${index}`, entityType: "financial_fact", entityId: row.factId,
          command: "confirm-financial-fact-batch", committedAt: COMMIT_TIME }]
      }
    }, { toolCallId: `call-wrong-${index}`, sourceMessages, revisionId: `rev-wrong-${index}`, proofKey: TEST_PROOF_KEY });
    assert.equal(links.length, 1);
    assert.notEqual(links[0].linkStatus, "matched");
    assert.deepEqual(links[0].recordIds, []);
  }
});

test("same-category budget rows map by amount and period semantics, not result order", () => {
  const messages = [{ messageId: "transport-budget", role: "user", content: "每月交通 HKD 1,000；每月交通 HKD 2,000" }];
  const entries = [1000, 2000].map((amount) => ({ flowType: "expense", categoryId: "transport", customLabel: "交通",
    amount: String(amount), sourceExcerpt: `每月交通 HKD ${amount.toLocaleString("en-US")}` }));
  const rows = [2000, 1000].map((amount, index) => ({ recordId: `budget-${amount}`, recordKind: "budget", flowType: "expense",
    categoryId: "transport", customLabel: "交通", label: "交通", amountMinor: String(amount * 100), currency: "HKD", month: "2026-11" }));
  const receipts = rows.map((row, index) => ({ receiptId: `budget-receipt-${index}`, entityType: "monthly_cashflow_record",
    entityId: row.recordId, command: "record-monthly-cashflow-batch", committedAt: COMMIT_TIME }));
  const links = linkIntakeItemsToReceipts("cashflow.record_monthly_budget_batch", { entries }, {
    status: "ok", dataVersion: "rev-budget", result: { type: "monthly-cashflow-save", planRevisionId: "rev-budget", records: rows, receipts }
  }, { toolCallId: "call-budget-same-category", sourceMessages: messages, revisionId: "rev-budget", proofKey: TEST_PROOF_KEY });
  assert.deepEqual(links.map((link) => link.recordIds), [["budget-1000"], ["budget-2000"]]);
  assert.ok(links.every((link) => link.linkStatus === "matched"));
});

test("record ID, Store receipt, and revision membership must all describe the same write", () => {
  const outputIdsChanged = savedFactRun();
  outputIdsChanged.runEvents.find((event) => event.event === "tool_result").result.recordIds.factId = ["fact-other"];
  const outputIdsResult = reconcileIntakeCoverage(outputIdsChanged);
  assert.equal(outputIdsResult.items[0].status, "unexplained");
  assert.equal(outputIdsResult.items[0].persistence.resultRecordIdsMatched, false);

  const wrongReceiptEntity = savedFactRun();
  wrongReceiptEntity.storeSnapshot.planning.receipts[0].entityId = "fact-other";
  const wrongReceiptResult = reconcileIntakeCoverage(wrongReceiptEntity);
  assert.equal(wrongReceiptResult.items[0].status, "unexplained");
  assert.equal(wrongReceiptResult.items[0].persistence.receiptMatched, false);

  const wrongRevisionMembership = savedFactRun();
  wrongRevisionMembership.storeSnapshot.revisions[1].financialFactIds = ["fact-other"];
  const wrongRevisionResult = reconcileIntakeCoverage(wrongRevisionMembership);
  assert.equal(wrongRevisionResult.items[0].status, "unexplained");
  assert.equal(wrongRevisionResult.items[0].persistence.revisionMatched, false);
  assert.equal(wrongRevisionResult.items[0].unresolvedReason, "operation_revision_does_not_contain_record");
});

test("HMAC proof detects run-local evidence tampering and receipt origin stays within the five-second heuristic", () => {
  const tampered = savedFactRun();
  const resultEvent = tampered.runEvents.find((event) => event.event === "tool_result");
  resultEvent.itemReceipts[0].proof = resultEvent.itemReceipts[0].proof.slice(0, -1) + (resultEvent.itemReceipts[0].proof.endsWith("A") ? "B" : "A");
  const tamperedResult = reconcileIntakeCoverage(tampered);
  assert.equal(tamperedResult.items[0].status, "unexplained");
  assert.equal(tamperedResult.items[0].persistence.linkAuthenticated, false);

  const withinWindow = savedFactRun();
  withinWindow.storeSnapshot.revisions[1].createdAt = "2026-11-28T08:00:05.000Z";
  assert.equal(reconcileIntakeCoverage(withinWindow).items[0].persistence.revisionMatched, true);

  const outsideWindow = savedFactRun();
  outsideWindow.storeSnapshot.revisions[1].createdAt = "2026-11-28T08:00:05.001Z";
  const outsideResult = reconcileIntakeCoverage(outsideWindow);
  assert.equal(outsideResult.items[0].status, "unexplained");
  assert.equal(outsideResult.items[0].persistence.revisionMatched, false);
  assert.equal(outsideResult.items[0].unresolvedReason, "receipt_origin_revision_not_uniquely_linked");
});

test("actual observation remains unsupported for saved lineage without receipt and plan revision contract", () => {
  const source = [{ messageId: "actual-source", role: "user", content: "截至2026-11-28，現金戶口 HKD 10,000" }];
  const input = { scopeId: "household", accountLabel: "現金戶口", amount: "10000", currency: "HKD",
    asOfDate: "2026-11-28", observationKind: "balance", sourceExcerpt: source[0].content };
  const args = input;
  const capabilityId = "actuals.record_observation";
  const toolCallId = "call-actual-observation";
  const proposed = describeIntakeToolItems(capabilityId, args, { toolCallId, sourceMessages: source });
  const row = { observationId: "observation-1", scopeId: input.scopeId, accountLabel: input.accountLabel,
    amountCents: "1000000", currency: "HKD", asOfDate: input.asOfDate, observationKind: input.observationKind };
  const envelope = { status: "ok", dataVersion: "rev-current", result: { observation: row } };
  const links = linkIntakeItemsToReceipts(capabilityId, args, envelope, {
    toolCallId, sourceMessages: source, revisionId: "rev-current", proofKey: TEST_PROOF_KEY
  });
  const result = reconcileIntakeCoverage({
    sourceMessages: source, proofKey: TEST_PROOF_KEY,
    storeSnapshot: { ...baseSnapshot(), actualObservations: [row] },
    runEvents: [
      { event: "model_tool_proposed", toolCallId, capabilityId, items: proposed },
      { event: "tool_call_submitted", toolCallId, capabilityId, intakeItems: proposed },
      { event: "tool_result", toolCallId, capabilityId,
        result: { envelopeStatus: "ok", resultType: "actual-observation-save", resultStatus: "saved", recordIds: { observationId: [row.observationId] } },
        itemReceipts: links, dataVersionAfter: "rev-current" }
    ]
  });
  assert.equal(result.items[0].status, "unexplained");
  assert.equal(result.items[0].persistence.storeMatched, true);
  assert.equal(result.items[0].persistence.receiptMatched, false);
  assert.equal(result.items[0].persistence.receiptStatuses[0], "unsupported_by_store_contract");
  assert.equal(result.items[0].persistence.revisionMatched, false);
  assert.equal(result.items[0].unresolvedReason, "store_receipt_not_uniquely_linked_to_record");
});

test("manifest keeps execution evidence when Store semantics or Record IDs fail", () => {
  const manifest = { manifestId: "store-mismatch", sourceMessages, expectedItems: [{
    itemId: "expected-self", itemKind: "financial_fact", sourceExcerpt: "本人每月收入 HKD 66,000",
    semantic: { fieldId: "as_is_monthly_income_self", value: "66000", currency: "HKD", cadence: "monthly" }
  }] };

  const editedStore = savedFactRun();
  editedStore.storeSnapshot.planning.financialFacts[0].value = "67000";
  const editedEvaluation = evaluateIntakeCoverageManifest(
    reconcileIntakeCoverage(editedStore), manifest, { storeSnapshot: editedStore.storeSnapshot });
  assert.equal(editedEvaluation.results[0].status, "unexplained");
  assert.equal(editedEvaluation.results[0].execution.status, "result");
  assert.equal(editedEvaluation.results[0].semanticMatch, false);
  assert.equal(editedEvaluation.coverage.sourceSpan.numerator, 1);
  assert.equal(editedEvaluation.coverage.proposal.numerator, 1);
  assert.equal(editedEvaluation.coverage.submission.numerator, 1);
  assert.equal(editedEvaluation.coverage.execution.numerator, 1);
  assert.equal(editedEvaluation.coverage.durableStore.numerator, 0);
  assert.equal(editedEvaluation.coverage.semanticReadback.numerator, 0);

  const wrongResultIds = savedFactRun();
  wrongResultIds.runEvents.find((event) => event.event === "tool_result").result.recordIds.factId = ["fact-other"];
  const wrongIdEvaluation = evaluateIntakeCoverageManifest(
    reconcileIntakeCoverage(wrongResultIds), manifest, { storeSnapshot: wrongResultIds.storeSnapshot });
  assert.equal(wrongIdEvaluation.results[0].status, "unexplained");
  assert.equal(wrongIdEvaluation.results[0].execution.status, "result");
  assert.equal(wrongIdEvaluation.results[0].durableStore.status, "not_verified");
  assert.equal(wrongIdEvaluation.results[0].semanticMatch, null);
  assert.equal(wrongIdEvaluation.coverage.execution.numerator, 1);
  assert.equal(wrongIdEvaluation.coverage.durableStore.numerator, 0);
});

test("Canvas value edits and stale revision conflicts are not reported as successful writes", () => {
  const edited = savedFactRun();
  edited.storeSnapshot.planning.financialFacts[0].value = "67000";
  const editedResult = reconcileIntakeCoverage(edited);
  assert.equal(editedResult.items[0].status, "unexplained");
  assert.equal(editedResult.items[0].unresolvedReason, "store_semantic_readback_mismatch");

  const input = factInput();
  const items = describeIntakeToolItems("financial_facts.prepare_batch", { facts: [input] }, { toolCallId: "call-stale", sourceMessages });
  const conflict = reconcileIntakeCoverage({ sourceMessages, storeSnapshot: baseSnapshot(), runEvents: [
    { event: "model_tool_proposed", toolCallId: "call-stale", capabilityId: "financial_facts.prepare_batch", items },
    { event: "tool_call_submitted", toolCallId: "call-stale", capabilityId: "financial_facts.prepare_batch", intakeItems: items },
    { event: "tool_result", toolCallId: "call-stale", capabilityId: "financial_facts.prepare_batch",
      result: { envelopeStatus: "conflict", resultType: "capability-error", resultStatus: "conflict", errorKind: "conflict", recordIds: {} },
      dataVersionBefore: "rev-old", dataVersionAfter: null }
  ] });
  assert.equal(conflict.items[0].status, "rejected");
  assert.equal(conflict.items[0].unresolvedReason, "conflict");
});

test("pending expense maps through captureId into a later budget record across runs", () => {
  const captureId = "capture-household";
  const captureExcerpt = "每月家用 HKD 10,000";
  const captureArgs = { items: [{ label: "家用", sourceExcerpt: captureExcerpt }] };
  const captureCall = "call-capture";
  const captureItems = describeIntakeToolItems("cashflow.capture_pending_expenses", captureArgs, { toolCallId: captureCall, sourceMessages });
  const captureEnvelope = { status: "ok", dataVersion: "rev-0", result: { type: "pending-monthly-cashflow-captures", status: "saved", captures: [{
    captureId, label: "家用", amountMinor: "1000000", currency: "HKD", cadence: "monthly", sourceExcerpt: captureExcerpt, status: "pending"
  }] } };
  const captureLinks = linkIntakeItemsToReceipts("cashflow.capture_pending_expenses", captureArgs, captureEnvelope, {
    toolCallId: captureCall, sourceMessages, revisionId: "rev-0", proofKey: TEST_PROOF_KEY
  });
  const pendingRun = reconcileIntakeCoverage({
    runId: "run-capture", sourceMessages, proofKey: TEST_PROOF_KEY, storeSnapshot: baseSnapshot({
      captures: [{ captureId, label: "家用", amountMinor: "1000000", currency: "HKD", cadence: "monthly", sourceExcerpt: captureExcerpt, status: "pending", resolvedRecordIds: [] }]
    }),
    runEvents: [
      { event: "model_tool_proposed", toolCallId: captureCall, capabilityId: "cashflow.capture_pending_expenses", items: captureItems },
      { event: "tool_call_submitted", toolCallId: captureCall, capabilityId: "cashflow.capture_pending_expenses", intakeItems: captureItems },
      { event: "tool_result", toolCallId: captureCall, capabilityId: "cashflow.capture_pending_expenses", result: { envelopeStatus: "ok", resultType: "pending-monthly-cashflow-captures", resultStatus: "saved", recordIds: { captureId: [captureId] } }, itemReceipts: captureLinks, dataVersionAfter: "rev-0" }
    ]
  });
  assert.equal(pendingRun.pendingCount, 1);
  assert.equal(pendingRun.items[0].persistence.storeMatched, true);
  assert.equal(pendingRun.items[0].persistence.receiptMatched, false, "a pending capture has no formal record receipt");

  const budgetCall = "call-budget";
  const budgetArgs = { entries: [{ flowType: "expense", categoryId: "household", customLabel: null, amount: "10000", captureId, sourceExcerpt: captureExcerpt }] };
  const budgetItems = describeIntakeToolItems("cashflow.record_monthly_budget_batch", budgetArgs, { toolCallId: budgetCall, sourceMessages });
  const budgetReceipt = { receiptId: "budget-receipt", entityType: "monthly_cashflow_record", entityId: "budget-household",
    command: "record-monthly-cashflow-batch", committedAt: COMMIT_TIME };
  const budgetEnvelope = { status: "ok", dataVersion: "rev-budget", result: { type: "monthly-cashflow-save", status: "saved", planRevisionId: "rev-budget",
    receipts: [budgetReceipt], records: [{ recordId: "budget-household", categoryId: "household", label: "家用及家庭開支", amountMinor: "1000000", currency: "HKD", month: "2026-11" }] } };
  const budgetLinks = linkIntakeItemsToReceipts("cashflow.record_monthly_budget_batch", budgetArgs, budgetEnvelope, {
    toolCallId: budgetCall, sourceMessages, revisionId: "rev-budget", proofKey: TEST_PROOF_KEY
  });
  const budgetRun = reconcileIntakeCoverage({
    runId: "run-budget", sourceMessages, proofKey: TEST_PROOF_KEY, storeSnapshot: baseSnapshot({
      captures: [{ captureId, label: "家用", amountMinor: "1000000", currency: "HKD", cadence: "monthly", sourceExcerpt: captureExcerpt, status: "resolved", resolvedRecordIds: ["budget-household"] }],
      cashflow: [{ recordId: "budget-household", recordKind: "budget", flowType: "expense", categoryId: "household", customLabel: null, amountMinor: "1000000", currency: "HKD", month: "2026-11", certainty: "estimate", status: "saved" }],
      receipts: [budgetReceipt], revisions: ["rev-0", {
        revisionId: "rev-budget", revisionNumber: 2, command: "record-monthly-cashflow-batch", createdAt: COMMIT_TIME,
        financialFactIds: [], financialItemRevisionRefs: [], balanceObservationIds: [], cashflowRecordIds: ["budget-household"]
      }]
    }),
    runEvents: [
      { event: "model_tool_proposed", toolCallId: budgetCall, capabilityId: "cashflow.record_monthly_budget_batch", items: budgetItems },
      { event: "tool_call_submitted", toolCallId: budgetCall, capabilityId: "cashflow.record_monthly_budget_batch", intakeItems: budgetItems },
      { event: "tool_result", toolCallId: budgetCall, capabilityId: "cashflow.record_monthly_budget_batch", result: { envelopeStatus: "ok", resultType: "monthly-cashflow-save", resultStatus: "saved", recordIds: { recordId: ["budget-household"] } }, itemReceipts: budgetLinks, dataVersionAfter: "rev-budget" }
    ]
  });
  const combined = combineIntakeCoverageReconciliations([pendingRun, budgetRun]);
  assert.equal(combined.itemCount, 1);
  assert.equal(combined.overallStatus, "saved");
  assert.equal(combined.items[0].lifecycleCaptureId, captureId);
  assert.equal(combined.items[0].persistence.pendingCaptureId, captureId);
  assert.deepEqual(combined.items[0].persistence.recordIds, ["budget-household"]);
  assert.equal(combined.items[0].lifecycleStages.length, 2);
});

test("replayed duplicate tool call is visible but shares one durable record, and correction history stays linked", () => {
  const original = savedFactRun({ callId: "call-first", factId: "fact-current", revisionId: "rev-2" });
  const duplicateInput = factInput();
  const duplicateCallId = "call-replay";
  const duplicateItems = describeIntakeToolItems("financial_facts.prepare_batch", { facts: [duplicateInput] }, { toolCallId: duplicateCallId, sourceMessages });
  const originalResultEnvelope = { type: "financial-fact-batch-save", status: "ok", planRevisionId: "rev-2",
    facts: [{ ...duplicateInput, factId: "fact-current", status: "saved" }],
    receipts: [{ receiptId: "receipt-1", entityType: "financial_fact", entityId: "fact-current",
      command: "confirm-financial-fact-batch", committedAt: COMMIT_TIME }]
  };
  const replayLink = linkIntakeItemsToReceipts("financial_facts.prepare_batch", { facts: [duplicateInput] }, {
    status: "already_completed", dataVersion: "rev-2", result: { type: "tool-call-deduplicated", originalResult: { result: originalResultEnvelope } }
  }, { toolCallId: duplicateCallId, sourceMessages, revisionId: "rev-2", proofKey: TEST_PROOF_KEY });
  original.runEvents.push(
    { event: "model_tool_proposed", toolCallId: duplicateCallId, capabilityId: "financial_facts.prepare_batch", items: duplicateItems },
    { event: "tool_call_submitted", toolCallId: duplicateCallId, capabilityId: "financial_facts.prepare_batch", intakeItems: duplicateItems },
    { event: "tool_result", toolCallId: duplicateCallId, capabilityId: "financial_facts.prepare_batch", result: { envelopeStatus: "already_completed", resultType: "tool-call-deduplicated", resultStatus: null, recordIds: { factId: ["fact-current"] } }, itemReceipts: replayLink, dataVersionAfter: "rev-2", deduplicated: true }
  );
  const replayed = reconcileIntakeCoverage(original);
  assert.equal(replayed.items.length, 2);
  assert.equal(replayed.uniqueSavedRecordCount, 1);
  const manifest = { sourceMessages, expectedItems: [{ sourceExcerpt: "本人每月收入 HKD 66,000", itemKind: "financial_fact", semantic: { fieldId: "as_is_monthly_income_self", value: "66000" } }] };
  const replayEvaluation = evaluateIntakeCoverageManifest(replayed, manifest, { storeSnapshot: original.storeSnapshot });
  assert.equal(replayEvaluation.deduplicatedReplayCount, 1);
  assert.equal(replayEvaluation.overallStatus, "pass");

  const correctionSources = [{ messageId: "message-correction", role: "user", content: "本人每月收入 HKD 67,000" }];
  const correctedRun = savedFactRun({ callId: "call-corrected", input: factInput({ value: "67000", sourceExcerpt: "本人每月收入 HKD 67,000" }),
    factId: "fact-revised", revisionId: "rev-2", source: correctionSources });
  const correctedSnapshot = correctedRun.storeSnapshot;
  correctedSnapshot.planning.financialFacts.unshift({ ...factInput({ value: "66000" }), factId: "fact-original", status: "superseded" });
  correctedSnapshot.planning.receipts.unshift({ receiptId: "receipt-original", entityType: "financial_fact", entityId: "fact-original",
    command: "confirm-financial-fact-batch", committedAt: COMMIT_TIME });
  correctedSnapshot.revisions.splice(1, 0, { revisionId: "rev-1", revisionNumber: 1, command: "confirm-financial-fact-batch",
    createdAt: COMMIT_TIME, financialFactIds: ["fact-original"], financialItemRevisionRefs: [], balanceObservationIds: [], cashflowRecordIds: [] });
  const corrected = reconcileIntakeCoverage({ ...correctedRun, storeSnapshot: correctedSnapshot });
  assert.equal(corrected.items[0].status, "saved");
  assert.deepEqual(corrected.items[0].persistence.recordStatuses, ["saved"]);
  assert.equal(correctedSnapshot.planning.financialFacts[0].status, "superseded");

  const oldWrite = savedFactRun({ callId: "call-old-version", factId: "fact-original", revisionId: "rev-1" });
  oldWrite.storeSnapshot = correctedSnapshot;
  const oldToolEvent = oldWrite.runEvents.find((event) => event.event === "tool_result");
  oldToolEvent.itemReceipts = linkIntakeItemsToReceipts("financial_facts.prepare_batch", { facts: [factInput()] }, {
    status: "ok", dataVersion: "rev-1", result: { type: "financial-fact-batch-save", status: "ok", planRevisionId: "rev-1",
      facts: [{ ...factInput(), factId: "fact-original", status: "superseded" }],
      receipts: [{ receiptId: "receipt-original", entityType: "financial_fact", entityId: "fact-original",
        command: "confirm-financial-fact-batch", committedAt: COMMIT_TIME }] }
  }, { toolCallId: "call-old-version", sourceMessages, revisionId: "rev-1", proofKey: TEST_PROOF_KEY });
  const oldVersion = reconcileIntakeCoverage(oldWrite);
  assert.equal(oldVersion.items[0].status, "saved");
  assert.deepEqual(oldVersion.items[0].persistence.recordStatuses, ["superseded"]);
});

test("Canvas removal readback preserves the historical receipt and exposes the removed record state", () => {
  const observed = savedFactRun();
  observed.storeSnapshot.planning.financialFacts[0].status = "removed";
  observed.storeSnapshot.plan.activeRevisionId = "rev-1";
  const result = reconcileIntakeCoverage(observed);
  assert.equal(result.items[0].status, "saved", "the write was durably saved before the later Canvas removal");
  assert.deepEqual(result.items[0].persistence.recordStatuses, ["removed"]);
  assert.equal(result.items[0].persistence.receiptMatched, true);
});

test("topic-only turn has no intake assertions; shadow can be disabled without changing trace requirements", () => {
  const topicChange = reconcileIntakeCoverage({ runEvents: [], sourceMessages, storeSnapshot: baseSnapshot() });
  assert.equal(topicChange.overallStatus, "no_intake_items_observed");
  assert.equal(topicChange.itemCount, 0);
  assert.equal(intakeCoverageEnabled({}), true);
  assert.equal(intakeCoverageEnabled({ NORTHSTAR_INTAKE_RECONCILIATION: "off" }), false);
  assert.equal(intakeCoverageEnabled({ NORTHSTAR_INTAKE_TRACE: "off" }), false);
});

test("runtime links proposal, submission and result IDs while keeping diagnostic source text out of model context", async () => {
  const userText = "本人每月收入 HKD 66,000。";
  const source = [{ messageId: "message-runtime", role: "user", content: userText }];
  const modelRequests = [];
  const runtime = createTestRuntime({
    model: {
      providerMode: "synthetic-reconciliation-test",
      async complete(request) {
        modelRequests.push(request);
        if (modelRequests.length === 1) return {
          type: "tool_call", name: "financial_facts.prepare_batch", arguments: { facts: [factInput({ sourceExcerpt: userText })] }
        };
        return { type: "final", message: "已記錄本人每月收入。" };
      }
    },
    catalog: {
      async execute(name, input, context) {
        assert.equal(name, "financial_facts.prepare_batch");
        return {
          status: "ok", runId: context.runId, dataVersion: "rev-runtime",
          result: { type: "financial-fact-batch-save", status: "ok", facts: [{ ...input.facts[0], factId: "fact-runtime" }] }
        };
      }
    }
  });
  const result = await runtime.startIntent(userText, {
    planId: "synthetic-plan", conversationId: "synthetic-conversation", messageId: "message-runtime",
    currentUserText: userText, history: [], intakeCoverageSourceMessages: source, intakeCoverageProofKey: TEST_PROOF_KEY
  });
  const proposed = result.events.find((event) => event.event === "model_tool_proposed");
  const submitted = result.events.find((event) => event.event === "tool_call_submitted" && event.capabilityId === "financial_facts.prepare_batch");
  const receipt = result.events.find((event) => event.event === "tool_result" && event.capabilityId === "financial_facts.prepare_batch");
  assert.ok(proposed);
  assert.equal(proposed.toolCallId, submitted.toolCallId);
  assert.equal(submitted.toolCallId, receipt.toolCallId);
  assert.equal(proposed.items[0].source.sourceMessageId, "message-runtime");
  assert.equal(proposed.items[0].semantic.value, undefined);
  assert.equal(proposed.items[0].sourceExcerpt, undefined);
  assert.equal(receipt.itemReceipts[0].recordIds[0], "fact-runtime");
  assert.ok(receipt.itemReceipts[0].proof);
  assert.equal(receipt.itemReceipts[0].semanticDigest.includes("66000"), false);
  assert.equal(JSON.stringify(modelRequests[0]).includes("g02-r1-synthetic-proof-key"), false);
  assert.equal(modelRequests[0].intakeCoverageSourceMessages, undefined);
  assert.equal(JSON.stringify(modelRequests[0]).includes("message-runtime"), false);
});

test("the coverage shadow off switch suppresses coverage-specific events", async () => {
  const prior = process.env.NORTHSTAR_INTAKE_RECONCILIATION;
  process.env.NORTHSTAR_INTAKE_RECONCILIATION = "off";
  try {
    const runtime = createTestRuntime({
      model: { providerMode: "synthetic-off-switch-test", async complete() { return { type: "final", message: "收到。" }; } },
      catalog: { async execute() { throw new Error("no tool expected"); } }
    });
    const result = await runtime.startIntent("請整理財務現況。", { planId: "synthetic-plan", history: [] });
    assert.equal(result.events.some((event) => event.event === "model_tool_proposed" || event.event === "intake_coverage_reconciled"), false);
    assert.equal(result.events.some((event) => event.event === "run_context"), true, "pre-existing run diagnostics remain enabled");
  } finally {
    if (prior === undefined) delete process.env.NORTHSTAR_INTAKE_RECONCILIATION;
    else process.env.NORTHSTAR_INTAKE_RECONCILIATION = prior;
  }
});

test("shadow on/off leaves Store writes and advisor replies unchanged", async () => {
  const prior = process.env.NORTHSTAR_INTAKE_RECONCILIATION;
  const source = [{ messageId: "message-shadow", role: "user", content: "本人每月收入 HKD 66,000" }];
  const outcomes = [];
  try {
    for (const mode of ["on", "off"]) {
      process.env.NORTHSTAR_INTAKE_RECONCILIATION = mode;
      const writes = [];
      let modelCalls = 0;
      const runtime = createTestRuntime({
        model: { providerMode: `synthetic-shadow-${mode}`, async complete() {
          modelCalls += 1;
          if (modelCalls === 1) return { type: "tool_call", name: "financial_facts.prepare_batch", arguments: { facts: [factInput()] } };
          return { type: "final", message: "已記錄收入。" };
        } },
        catalog: { async execute(name, input) {
          writes.push({ name, row: structuredClone(input.facts[0]) });
          return { status: "ok", dataVersion: "rev-shadow", result: {
            type: "financial-fact-batch-save", status: "ok", facts: [{ ...input.facts[0], factId: "fact-shadow" }]
          } };
        } }
      });
      const result = await runtime.startIntent("本人每月收入 HKD 66,000", {
        planId: "synthetic-shadow-plan", conversationId: `synthetic-shadow-${mode}`, messageId: "message-shadow",
        currentUserText: "本人每月收入 HKD 66,000", history: [], intakeCoverageSourceMessages: source, intakeCoverageProofKey: TEST_PROOF_KEY
      });
      outcomes.push({ mode, final: result.final.text, writes, modelCalls,
        coverageEvents: result.events.filter((event) => event.event === "model_tool_proposed").length });
    }
  } finally {
    if (prior === undefined) delete process.env.NORTHSTAR_INTAKE_RECONCILIATION;
    else process.env.NORTHSTAR_INTAKE_RECONCILIATION = prior;
  }
  assert.equal(outcomes[0].final, outcomes[1].final);
  assert.deepEqual(outcomes[0].writes, outcomes[1].writes);
  assert.equal(outcomes[0].modelCalls, outcomes[1].modelCalls);
  assert.equal(outcomes[0].coverageEvents, 1);
  assert.equal(outcomes[1].coverageEvents, 0);
});
