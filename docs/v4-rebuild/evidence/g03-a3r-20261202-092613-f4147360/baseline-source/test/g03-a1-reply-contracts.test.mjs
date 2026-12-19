import test from "node:test";
import assert from "node:assert/strict";
import {
  G03_A1_REPLY_CONTRACT_ENV,
  composeTypedAdvisoryResponse,
  composeVerifiedReadOnlyResponse,
  g03A1ReplyContractMode,
  g03A1TypedAdvisoryInstruction
} from "../src/platform/g03-a1-reply-contracts.mjs";

const PLAN_ID = "plan-g03-a1-synthetic";
const REVISION_ID = "revision-g03-a1-0003";
const RECORDS = [
  { recordId: "record-housing", planId: PLAN_ID, status: "saved", recordKind: "budget", flowType: "expense", categoryId: "housing", month: "2026-10", amountMinor: "2740000", currency: "HKD", customLabel: "租樓" },
  { recordId: "record-transport", planId: PLAN_ID, status: "saved", recordKind: "budget", flowType: "expense", categoryId: "transport", month: "2026-11", amountMinor: "318000", currency: "HKD", customLabel: null },
  { recordId: "record-household", planId: PLAN_ID, status: "saved", recordKind: "budget", flowType: "expense", categoryId: "household", month: "2026-11", amountMinor: "826000", currency: "HKD", customLabel: null }
];

function row(record, categoryLabel) {
  return { flowType: "expense", categoryId: record.categoryId, categoryLabel,
    budget: { recordId: record.recordId, recordKind: "budget", flowType: "expense", categoryId: record.categoryId,
      month: record.month, amountMinor: record.amountMinor, currency: record.currency, customLabel: record.customLabel },
    actual: null };
}

function fixture() {
  const snapshot = {
    plan: { planId: PLAN_ID, activeRevisionId: REVISION_ID },
    planning: {
      monthlyCashflowRecords: structuredClone(RECORDS),
      receipts: RECORDS.map((record) => ({ receiptId: "receipt-" + record.recordId,
        entityType: "monthly_cashflow_record", entityId: record.recordId, command: "record-monthly-cashflow-batch" }))
    }
  };
  const overview = { type: "monthly-cashflow-overview", readOnly: true, planRevisionId: REVISION_ID,
    month: "2026-11", rows: [row(RECORDS[0], "住屋"), row(RECORDS[1], "交通"), row(RECORDS[2], "家用及家庭開支")] };
  const toolResults = [{ toolCallId: "read-overview", capabilityId: "cashflow.get_monthly_overview", status: "ok",
    dataVersion: REVISION_ID, result: { status: "ok", dataVersion: REVISION_ID, result: overview } }];
  const getRevision = async (revisionId) => revisionId === REVISION_ID
    ? { revisionId, cashflowRecordIds: RECORDS.map((record) => record.recordId) } : null;
  return { snapshot, overview, toolResults, getRevision };
}

function typed(facts, advice) {
  return JSON.stringify({ type: "northstar-typed-advisory@1", facts, advice });
}

function fact(record) {
  return { recordId: record.recordId, revisionId: REVISION_ID, recordKind: record.recordKind,
    categoryId: record.categoryId, month: record.month, amountMinor: record.amountMinor, currency: record.currency };
}

test("production defaults remain strict and the spike modes require the existing V1 exact opt-in", () => {
  assert.equal(g03A1ReplyContractMode({}), "strict");
  assert.equal(g03A1ReplyContractMode({ [G03_A1_REPLY_CONTRACT_ENV]: "verified-read-only" }), "strict");
  assert.equal(g03A1ReplyContractMode({ NORTHSTAR_HARNESS_RELIABILITY_V1: "1", [G03_A1_REPLY_CONTRACT_ENV]: "verified-read-only" }), "verified-read-only");
  assert.equal(g03A1ReplyContractMode({ NORTHSTAR_HARNESS_RELIABILITY_V1: "1", [G03_A1_REPLY_CONTRACT_ENV]: "typed-advisory" }), "typed-advisory");
  assert.equal(g03A1TypedAdvisoryInstruction({}), null);
  assert.match(g03A1TypedAdvisoryInstruction({ NORTHSTAR_HARNESS_RELIABILITY_V1: "1", [G03_A1_REPLY_CONTRACT_ENV]: "typed-advisory" }), /northstar-typed-advisory@1/u);
});

test("A renders the three Store-read categories, not an incorrect model count or category claim", async () => {
  const context = fixture();
  const result = await composeVerifiedReadOnlyResponse({ ...context, planId: PLAN_ID });
  assert.equal(result.verified, true);
  assert.match(result.text, /住屋（租樓）（自 2026-10 生效）：HKD 27,400/u);
  assert.match(result.text, /交通：HKD 3,180/u);
  assert.match(result.text, /家用及家庭開支：HKD 8,260/u);
  assert.equal(result.text.includes("兩項交通預算"), false);
  assert.equal(result.recordIds.length, 3);
  assert.equal(result.receiptIds.length, 3);
});

test("A fails closed on mismatched tool content, revision, or receipt readback", async () => {
  const altered = fixture();
  altered.overview.rows[1].budget.amountMinor = "999999";
  const mismatchedContent = await composeVerifiedReadOnlyResponse({ ...altered, planId: PLAN_ID });
  assert.equal(mismatchedContent.verified, false);
  assert.equal(mismatchedContent.reason, "overview_store_payload_mismatch");

  const stale = fixture();
  stale.snapshot.plan.activeRevisionId = "revision-canvas-edited";
  const staleRevision = await composeVerifiedReadOnlyResponse({ ...stale, planId: PLAN_ID });
  assert.equal(staleRevision.verified, false);
  assert.equal(staleRevision.reason, "plan_or_active_revision_mismatch");

  const missingReceipt = fixture();
  missingReceipt.snapshot.planning.receipts.pop();
  const noReceipt = await composeVerifiedReadOnlyResponse({ ...missingReceipt, planId: PLAN_ID });
  assert.equal(noReceipt.verified, false);
  assert.equal(noReceipt.reason, "record_receipt_missing_or_ambiguous");
});

test("B validates typed facts but visibly preserves a false save/count claim as unverified prose", async () => {
  const context = fixture();
  const final = typed(RECORDS.map(fact), [{ text: "已保存 2 項交通預算，全部分到交通類別。", evidenceRecordIds: ["record-housing"] }]);
  const result = await composeTypedAdvisoryResponse({ modelText: final, ...context, planId: PLAN_ID });
  assert.equal(result.accepted, true);
  assert.equal(result.factsVerified, true);
  assert.equal(result.advisoryTextVerified, false);
  assert.equal(result.advisoryTextMayContainUnsupportedClaims, true);
  assert.match(result.text, /住屋（租樓）/u);
  assert.match(result.text, /交通：HKD 3,180/u);
  assert.match(result.text, /家用及家庭開支：HKD 8,260/u);
  assert.match(result.text, /未經逐句事實核實/u);
  assert.match(result.text, /已保存 2 項交通預算/u);
});

test("B rejects unsupported, altered, duplicate, and stale financial facts", async () => {
  const context = fixture();
  const valid = RECORDS.map(fact);
  const wrongAmount = valid.map((item) => ({ ...item }));
  wrongAmount[0].amountMinor = "1";
  const unsupported = typed([{ ...valid[0], recordId: "record-not-read" }], []);
  const duplicate = typed([valid[0], valid[0]], []);
  const stale = typed([{ ...valid[0], revisionId: "revision-old" }], []);
  const mismatchedStore = await composeTypedAdvisoryResponse({ modelText: typed(wrongAmount, []), ...context, planId: PLAN_ID });
  assert.equal(mismatchedStore.accepted, false);
  assert.equal(mismatchedStore.reason, "fact_does_not_match_store");
  const outsideRead = await composeTypedAdvisoryResponse({ modelText: unsupported, ...context, planId: PLAN_ID });
  assert.equal(outsideRead.accepted, false);
  assert.equal(outsideRead.reason, "fact_outside_read_scope");
  const duplicateFact = await composeTypedAdvisoryResponse({ modelText: duplicate, ...context, planId: PLAN_ID });
  assert.equal(duplicateFact.accepted, false);
  assert.equal(duplicateFact.reason, "advisory_references_require_one_verified_fact_each");
  const staleFact = await composeTypedAdvisoryResponse({ modelText: stale, ...context, planId: PLAN_ID });
  assert.equal(staleFact.accepted, false);
  assert.equal(staleFact.reason, "stale_claim_revision");
});

test("B demonstrates no-tool false-save text and fail-closes on incomplete provider/schema", async () => {
  const context = fixture();
  const noRead = { ...context, toolResults: [], snapshot: { ...context.snapshot,
    planning: { monthlyCashflowRecords: [], receipts: [] } },
    getRevision: async (revisionId) => revisionId === REVISION_ID ? { revisionId, cashflowRecordIds: [] } : null };
  const falseSave = await composeTypedAdvisoryResponse({ modelText: typed([], [
    { text: "已保存所有資料。", evidenceRecordIds: [] }
  ]), ...noRead, planId: PLAN_ID, hasFinancialWriteActivity: false });
  assert.equal(falseSave.accepted, true);
  assert.match(falseSave.text, /已保存所有資料/u);
  assert.equal(falseSave.advisoryTextVerified, false);

  const incomplete = await composeTypedAdvisoryResponse({ modelText: "{}", ...context, planId: PLAN_ID, providerIncomplete: true });
  assert.equal(incomplete.accepted, false);
  assert.equal(incomplete.reason, "provider_incomplete");
  const malformed = await composeTypedAdvisoryResponse({ modelText: "已保存資料", ...context, planId: PLAN_ID });
  assert.equal(malformed.accepted, false);
  assert.equal(malformed.reason, "invalid_json");
});
