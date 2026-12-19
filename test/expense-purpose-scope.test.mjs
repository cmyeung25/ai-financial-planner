import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { createAdvisorRuntime } from "../src/advisor/runtime.mjs";
import { createIntakeCoverageProofKey, linkIntakeItemsToReceipts } from "../src/advisor/intake-coverage-reconciliation.mjs";
import { buildVerifiedExpenseTurnOutcome } from "../src/platform/verified-turn-outcome.mjs";
import { advisorAnswer } from "../src/platform/advisor-answer.mjs";
import { auditAdvisorOperations, auditNotice } from "../src/platform/advisor-operation-audit.mjs";
import { buildMonthlyCashflowOverview, previousCalendarMonth } from "../src/domain/monthly-cashflow-planning.mjs";

const temporaryRoot = path.join(os.tmpdir(), "northstar-v4-expense-purpose-scope-");
const conversationId = "conversation-synthetic-purpose-scope";
process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 = "1";

function makeCatalog(store) {
  return createCapabilityCatalog({
    store,
    getCandidate: () => null,
    setCandidate: () => {},
    getScenarioCandidate: () => null,
    getActualCandidate: () => null,
    setActualCandidate: () => {},
    getActiveConversationId: () => conversationId,
    listConversationIds: async () => [conversationId]
  });
}

function context({ runId, text, messageId, messages = [], history = [], toolCallId = runId }) {
  return {
    planId: "plan-local-default", conversationId, runId, toolCallId, messageId,
    currentUserText: text, history, intakeCoverageSourceMessages: messages
  };
}

test("expense-purpose scope V2 requires the exact opt-in flag", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "feature-flag-"));
  const previous = process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2;
  try {
    const catalog = makeCatalog(await createLocalStore(directory));
    delete process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2;
    assert.equal((await catalog.listTools()).some((tool) => tool.id === "cashflow.resolve_expense_purpose_scope"), false);
    process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 = "true";
    assert.equal((await catalog.listTools()).some((tool) => tool.id === "cashflow.resolve_expense_purpose_scope"), false);
    process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 = "1";
    assert.equal((await catalog.listTools()).some((tool) => tool.id === "cashflow.resolve_expense_purpose_scope"), true);
  } finally {
    process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 = previous ?? "1";
    await rm(directory, { recursive: true, force: true });
  }
});

test("direct monthly actual uses the complete original declaration and never overwrites a saved month", async t => {
  const old = process.env.NORTHSTAR_ADVISOR_ANSWER;
  t.after(()=>{if(old===undefined) delete process.env.NORTHSTAR_ADVISOR_ANSWER; else process.env.NORTHSTAR_ADVISOR_ANSWER=old;});
  process.env.NORTHSTAR_ADVISOR_ANSWER="1";
  await mkdir(temporaryRoot,{recursive:true});
  const directory=await mkdtemp(path.join(temporaryRoot,"actual-direct-"));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const store=await createLocalStore(directory), catalog=makeCatalog(store);
  const current=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Hong_Kong",year:"numeric",month:"2-digit"}).format(new Date());
  const month=previousCalendarMonth(current), [yr,mo]=month.split("-");
  const quote="上個月即 "+yr+" 年 "+mo+" 月交通實際花咗 HKD 690";
  let n=0;
  const execute=(text, override={})=>catalog.execute("cashflow.record_monthly_actual",
    {month,categoryId:"transport",sourceExcerpt:quote,...override},context({runId:"run-direct-"+(++n),messageId:"message-"+n,text}));
  const initial=await store.getSnapshot();
  process.env.NORTHSTAR_ADVISOR_ANSWER="true";
  assert.equal(catalog.listTools().some(t=>t.id==="cashflow.record_monthly_actual"),false);
  await assert.rejects(execute(quote),e=>e.status==="unavailable" || /尚未開啟/.test(e.message));
  process.env.NORTHSTAR_ADVISOR_ANSWER="1";
  for(const text of ["假設"+quote, "只供參考「"+quote+"」", quote+"。唔好保存。",quote+"0",quote+"。不要記錄點樣安排？",quote+"。唔好記錄點樣準備？"])
    await assert.rejects(execute(text));
  await assert.rejects(execute(quote,{month:current}));
  await assert.rejects(execute(quote,{categoryId:"housing"}));
  assert.equal((await store.getSnapshot()).plan.activeRevisionId,initial.plan.activeRevisionId);
  const text=quote+"，預算不變。退休生活費點樣檢視？";
  const messageId="message-direct-actual";
  const calls=[];
  const runtime=createAdvisorRuntime({catalog,model:{providerMode:"synthetic",async complete({tools}){
    calls.push(tools.map(t=>t.function.name));
    if(calls.length===1) return {type:"tool_call",name:"cashflow.record_monthly_actual",
      arguments:{month,categoryId:"transport",sourceExcerpt:quote}};
    return {type:"final",message:JSON.stringify({order:["actual"],next:"none",steps:["compareMonth"]})};
  }}});
  const result=await runtime.startIntent(text,context({runId:"run-actual-figure",text,messageId,messages:[{role:"user",content:text,messageId}]}));
  assert.ok(calls[0].includes("cashflow_record_monthly_actual"));
  const done=result.toolResults[0];
  assert.equal(done.status,"ok",JSON.stringify(done));
  const snapshot=await store.getSnapshot();
  const outcome=await buildVerifiedExpenseTurnOutcome({toolResults:result.toolResults,proposedToolCalls:result.proposedToolCalls,
    snapshot,getRevision:id=>store.getRevision(id),planId:snapshot.plan.planId,conversationId,messageId});
  assert.equal(outcome.status,"classified-saved",JSON.stringify(outcome));
  const audit=auditAdvisorOperations({text,messageId,before:initial,snapshot,result});
  assert.equal(auditNotice(audit),"");
  assert.equal(audit.entries[0].receiptId,outcome.items[0].receiptId);
  const proofOptions={toolCallId:"test-actual",sourceMessages:[{messageId,role:"user",content:text}],proofKey:createIntakeCoverageProofKey()};
  const link=categoryId=>linkIntakeItemsToReceipts("cashflow.record_monthly_actual",
    {categoryId,month,sourceExcerpt:quote},done,proofOptions)[0];
  assert.equal(link("transport").linkStatus,"matched");
  assert.equal(link("transport").sourceMessageId,messageId);
  assert.deepEqual(link("transport").receiptIds,[outcome.items[0].receiptId]);
  assert.equal(link("transport").recordIds[0],outcome.items[0].recordId);
  assert.notEqual(link("housing").linkStatus,"matched");
  assert.match(advisorAnswer({result,snapshot,outcome,audit}).text,/實際開支.*690.*同月預算/s);
  assert.equal(done.result.savedCount,1);
  assert.equal((await execute(quote)).result.status,"unchanged");
  const changed=quote.replace("690","699");
  await assert.rejects(execute(changed,{sourceExcerpt:changed}));
  const restored=await (await createLocalStore(directory)).getSnapshot();
  assert.equal(restored.plan.activeRevisionId,done.dataVersion);
  const [r]=restored.planning.monthlyCashflowRecords;
  assert.deepEqual([r.recordKind,r.month,r.categoryId,r.amountMinor],["actual",month,"transport","69000"]);
  assert.ok(restored.planning.receipts.some(x=>x.entityId===r.recordId));
});

test("monthly expense capture accepts the user's monthly cadence wording 月度", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "monthly-cadence-alias-"));
  try {
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store);
    const source = "另一組合成月度開支（新增項目，不要更改先前已保存資料）：會所費 HKD 900、學校雜費 HKD 4,600、交通費 HKD 2,100。";
    const userMessage = { messageId: "message-monthly-cadence-alias", role: "user", content: source };
    const result = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "會所費", sourceExcerpt: "會所費 HKD 900" },
      { label: "學校雜費", sourceExcerpt: "學校雜費 HKD 4,600" },
      { label: "交通費", sourceExcerpt: "交通費 HKD 2,100" }
    ] }, context({ runId: "capture-monthly-cadence-alias", text: source, messageId: userMessage.messageId, messages: [userMessage] }));

    assert.equal(result.result.status, "saved");
    assert.equal(result.result.captures.length, 3);
    assert.deepEqual(result.result.captures.map((capture) => [capture.label, capture.amountMinor, capture.currency]), [
      ["會所費", "90000", "HKD"], ["學校雜費", "460000", "HKD"], ["交通費", "210000", "HKD"]
    ]);
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.status === "pending").length, 3);
    assert.equal(snapshot.planning.monthlyCashflowRecords.length, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a distinct source month with the same label, amount, and currency creates a separate capture", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "same-value-new-source-"));
  const previousReliability = process.env.NORTHSTAR_HARNESS_RELIABILITY_V1;
  try {
    process.env.NORTHSTAR_HARNESS_RELIABILITY_V1 = "1";
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store);
    const firstSource = "每月家庭開支：租樓 HKD 27,400（十月租金）。";
    const firstMessage = { messageId: "message-rent-october", role: "user", content: firstSource };
    const first = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "租樓", sourceExcerpt: "租樓 HKD 27,400（十月租金）" }
    ] }, context({ runId: "capture-rent-october", text: firstSource, messageId: firstMessage.messageId, messages: [firstMessage] }));
    assert.equal(first.result.status, "saved");

    const secondSource = "補充另一月份的月度開支：租樓 HKD 27,400（十一月租金）。";
    const secondMessage = { messageId: "message-rent-november", role: "user", content: secondSource };
    const second = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "租樓", sourceExcerpt: "租樓 HKD 27,400（十一月租金）" }
    ] }, context({ runId: "capture-rent-november", text: secondSource, messageId: secondMessage.messageId,
      messages: [firstMessage, secondMessage] }));

    assert.equal(second.result.status, "saved",
      "same-valued expenses with a distinct source month must remain separate rows");
    assert.notEqual(second.result.captures[0].captureId, first.result.captures[0].captureId);
    assert.equal(second.result.captures[0].sourceMessageId, secondMessage.messageId);
    const snapshot = await store.getSnapshot();
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.status === "pending").length, 2);
  } finally {
    if (previousReliability === undefined) delete process.env.NORTHSTAR_HARNESS_RELIABILITY_V1;
    else process.env.NORTHSTAR_HARNESS_RELIABILITY_V1 = previousReliability;
    await rm(directory, { recursive: true, force: true });
  }
});

test("identical same-message replay is idempotent and a uniquely referenced prior source reuses its capture", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "source-replay-lineage-"));
  const previousReliability = process.env.NORTHSTAR_HARNESS_RELIABILITY_V1;
  try {
    process.env.NORTHSTAR_HARNESS_RELIABILITY_V1 = "1";
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store);
    const originalText = "每月家庭開支：租樓 HKD 27,400。";
    const originalMessage = { messageId: "message-rent-original", role: "user", content: originalText };
    const args = { items: [{ label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }] };
    const originalContext = context({ runId: "rent-original", text: originalText, messageId: originalMessage.messageId,
      messages: [originalMessage] });
    const first = await catalog.execute("cashflow.capture_pending_expenses", args, originalContext);
    const replay = await catalog.execute("cashflow.capture_pending_expenses", args, { ...originalContext, runId: "rent-replay" });
    assert.equal(first.result.status, "saved");
    assert.equal(replay.result.status, "saved");
    assert.equal(replay.result.replayed, true);
    assert.equal(replay.result.captures[0].captureId, first.result.captures[0].captureId);
    assert.equal((await store.getSnapshot()).planning.pendingMonthlyCashflowCaptures.length, 1);

    const followupText = "沿用先前提供的租樓資料，先不用新增。";
    const followup = { messageId: "message-rent-reuse", role: "user", content: followupText };
    const reused = await catalog.execute("cashflow.capture_pending_expenses", args, context({ runId: "rent-reuse",
      text: followupText, messageId: followup.messageId, messages: [originalMessage, followup], history: [originalMessage] }));
    assert.equal(reused.result.status, "lineage_reused");
    assert.equal(reused.result.readbackVerified, true);
    assert.equal(reused.result.captures[0].captureId, first.result.captures[0].captureId);
    assert.equal(reused.result.captures[0].sourceMessageId, originalMessage.messageId);
    assert.equal((await store.getSnapshot()).planning.pendingMonthlyCashflowCaptures.length, 1);
  } finally {
    if (previousReliability === undefined) delete process.env.NORTHSTAR_HARNESS_RELIABILITY_V1;
    else process.env.NORTHSTAR_HARNESS_RELIABILITY_V1 = previousReliability;
    await rm(directory, { recursive: true, force: true });
  }
});

test("same label and amount in the same month only creates a second capture when source dates distinguish transactions", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "same-month-distinct-transactions-"));
  const previousReliability = process.env.NORTHSTAR_HARNESS_RELIABILITY_V1;
  try {
    process.env.NORTHSTAR_HARNESS_RELIABILITY_V1 = "1";
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store);
    const firstText = "每月家庭開支：2026-11-03 餐飲 HKD 80。";
    const firstMessage = { messageId: "message-meal-nov-03", role: "user", content: firstText };
    const first = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "餐飲", sourceExcerpt: "餐飲 HKD 80" }
    ] }, context({ runId: "meal-nov-03", text: firstText, messageId: firstMessage.messageId, messages: [firstMessage] }));
    assert.equal(first.result.status, "saved");

    const secondText = "補充另一筆每月開支：2026-11-22 餐飲 HKD 80。";
    const secondMessage = { messageId: "message-meal-nov-22", role: "user", content: secondText };
    const second = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "餐飲", sourceExcerpt: "餐飲 HKD 80" }
    ] }, context({ runId: "meal-nov-22", text: secondText, messageId: secondMessage.messageId,
      messages: [firstMessage, secondMessage] }));
    assert.equal(second.result.status, "saved");
    assert.notEqual(second.result.captures[0].captureId, first.result.captures[0].captureId);
    assert.equal((await store.getSnapshot()).planning.pendingMonthlyCashflowCaptures.length, 2);
  } finally {
    if (previousReliability === undefined) delete process.env.NORTHSTAR_HARNESS_RELIABILITY_V1;
    else process.env.NORTHSTAR_HARNESS_RELIABILITY_V1 = previousReliability;
    await rm(directory, { recursive: true, force: true });
  }
});

test("a rephrased same-label same-amount source without a distinct period remains ambiguous", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "rewritten-source-ambiguous-"));
  const previousReliability = process.env.NORTHSTAR_HARNESS_RELIABILITY_V1;
  try {
    process.env.NORTHSTAR_HARNESS_RELIABILITY_V1 = "1";
    const store = await createLocalStore(directory);
    const catalog = makeCatalog(store);
    const originalText = "每月家庭開支：租金 HKD 27,400。";
    const originalMessage = { messageId: "message-rent-source-1", role: "user", content: originalText };
    const first = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "租金", sourceExcerpt: "租金 HKD 27,400" }
    ] }, context({ runId: "rent-source-1", text: originalText, messageId: originalMessage.messageId,
      messages: [originalMessage] }));
    assert.equal(first.result.status, "saved");

    const rewrittenText = "補充租金資料：每月租金港幣 27,400 元。";
    const rewrittenMessage = { messageId: "message-rent-source-2", role: "user", content: rewrittenText };
    const rewritten = await catalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "租金", sourceExcerpt: "每月租金港幣 27,400 元" }
    ] }, context({ runId: "rent-source-2", text: rewrittenText, messageId: rewrittenMessage.messageId,
      messages: [originalMessage, rewrittenMessage] }));
    assert.equal(rewritten.result.status, "ambiguous_repeat");
    assert.equal(rewritten.result.persisted, false);
    assert.equal(rewritten.result.repeatedCandidates[0].candidateCaptures[0].captureId, first.result.captures[0].captureId);
    assert.equal((await store.getSnapshot()).planning.pendingMonthlyCashflowCaptures.length, 1);
  } finally {
    if (previousReliability === undefined) delete process.env.NORTHSTAR_HARNESS_RELIABILITY_V1;
    else process.env.NORTHSTAR_HARNESS_RELIABILITY_V1 = previousReliability;
    await rm(directory, { recursive: true, force: true });
  }
});

async function makeCase({ items = [
  { label: "租樓", sourceExcerpt: "租樓 HKD 27,400" },
  { label: "家用", sourceExcerpt: "家用 HKD 8,260" },
  { label: "BB 日常", sourceExcerpt: "BB 日常 HKD 4,760" }
] , scopeCaptureIndexes = null } = {}) {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "case-"));
  const store = await createLocalStore(directory);
  const catalog = makeCatalog(store);
  const source = "每月家庭開支：" + items.map((item) => item.sourceExcerpt).join("，") + "。";
  const firstUser = { messageId: "message-user-expenses", role: "user", content: source };
  const captured = await catalog.execute("cashflow.capture_pending_expenses", { items }, context({
    runId: "capture-expenses", text: source, messageId: firstUser.messageId, messages: [firstUser]
  }));
  assert.equal(captured.result.status, "saved");
  const captureIds = captured.result.captures.map((capture) => capture.captureId);
  const firstScopeCaptureIds = scopeCaptureIndexes
    ? scopeCaptureIndexes.map((index) => captureIds[index])
    : captureIds;
  const opened = await catalog.execute("cashflow.open_expense_purpose_scope", { captureIds: firstScopeCaptureIds }, context({
    runId: "open-scope", text: source, messageId: firstUser.messageId, messages: [firstUser]
  }));
  const scopeId = opened.result.scopeId;
  const firstQuestion = { messageId: "message-assistant-purpose-question", role: "assistant", content: "這些支出是預算還是已發生的實際開支？" };
  await catalog.execute("cashflow.prepare_expense_purpose_followup", { scopeId, questionText: firstQuestion.content }, context({
    runId: "prepare-scope-question", text: source, messageId: firstUser.messageId, messages: [firstUser]
  }));
  await store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: firstUser.messageId, conversationId,
    questionMessageId: firstQuestion.messageId, scopeIds: [scopeId] });
  return { directory, store, catalog, source, items, captureIds, scopeCaptureIds: firstScopeCaptureIds, scopeId, firstUser, firstQuestion,
    messages: [firstUser, firstQuestion] };
}

async function resolve(caseData, { text, messageId = "message-user-answer", items, scopeId = caseData.scopeId, messages = null }) {
  const userMessage = { messageId, role: "user", content: text };
  const sourceMessages = [...(messages ?? caseData.messages), userMessage];
  return caseData.catalog.execute("cashflow.resolve_expense_purpose_scope", { scopeId, items }, context({
    runId: "resolve-" + messageId, toolCallId: "resolve-call-" + messageId, text, messageId, messages: sourceMessages
  }));
}

test("explicit return after topic change, current-month correction and replay preserve one active budget", async () => {
  const c = await makeCase({ items: [{ label: "交通", sourceExcerpt: "交通港幣 1,600" },
    { label: "租金", sourceExcerpt: "租金港幣 16,800" }] });
  try {
    const messages = [...c.messages, { role: "user", messageId: "message-topic", content: "買樓文件？" },
      { role: "assistant", messageId: "message-other", content: "可以先了解收入證明。" }];
    const items = c.captureIds.map((captureId, i) => ({ captureId, purpose: i ? "actual" : "budget",
      categoryId: i ? "housing" : "transport", currencyExcerpt: null }));
    await assert.rejects(resolve(c, { messages, items, text: "答返之前租金，不要保存" }), /只供今次使用/u);
    await assert.rejects(resolve(c, { messages, items, text: "答返之前，全部係預算" }), /並非緊接/u);
    const result = await resolve(c, { messages, items, text: "答返之前嗰兩項開支，只有租金係上個月全月實際，其餘係今個月預算。" });
    assert.equal(result.result.savedCount, 2);
    const apply = runId => c.catalog.execute("cashflow.record_monthly_budget_batch", { entries: [
      { flowType: "expense", categoryId: "transport", customLabel: null, sourceExcerpt: "交通預算係港幣 1,850" }
    ] }, context({ runId, messageId: "message-" + runId, text: "更正，今個月交通預算係港幣 1,850，取代之前嗰個金額。" }));
    assert.equal((await apply("correct")).result.savedCount, 1);
    const before = await c.store.getSnapshot();
    assert.equal((await apply("replay")).result.status, "unchanged");
    const after = await c.store.getSnapshot();
    assert.equal(after.plan.activeRevisionId, before.plan.activeRevisionId);
    const active = after.planning.monthlyCashflowRecords.filter(record => record.status === "saved");
    assert.equal(active.length, 2);
    assert.equal(active.find(record => record.recordKind === "budget").amountMinor, "185000");
    assert.equal(active.find(record => record.recordKind === "actual").amountMinor, "1680000");
  } finally { await rm(c.directory, { recursive: true, force: true }); }
});

test("one clarification resolves every pending line as budget with receipts and no duplicate rows", async () => {
  const testCase = await makeCase();
  try {
    const result = await resolve(testCase, { text: "全部是預算", items: [
      { captureId: testCase.captureIds[0], purpose: "budget", categoryId: "housing", currencyExcerpt: null },
      { captureId: testCase.captureIds[1], purpose: "budget", categoryId: "household", currencyExcerpt: null },
      { captureId: testCase.captureIds[2], purpose: "budget", categoryId: "childcare", currencyExcerpt: null }
    ] });
    assert.equal(result.result.status, "ok");
    assert.equal(result.result.savedCount, 3);
    assert.ok(result.result.scopeReceiptId);
    assert.equal(result.result.recordReceipts.length, 3);
    const snapshot = await testCase.store.getSnapshot();
    const saved = snapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.equal(saved.length, 3);
    assert.ok(saved.every((record) => record.recordKind === "budget"));
    assert.deepEqual(saved.map((record) => record.amountMinor).sort(), ["2740000", "476000", "826000"]);
    assert.ok(saved.every((record) => snapshot.planning.receipts.some((receipt) => receipt.entityId === record.recordId)));
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.filter((capture) => capture.status === "pending").length, 0);
    assert.equal(snapshot.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId === testCase.scopeId).status, "resolved");

    const repeated = await resolve(testCase, { text: "全部是預算", items: [
      { captureId: testCase.captureIds[0], purpose: "budget", categoryId: "housing", currencyExcerpt: null },
      { captureId: testCase.captureIds[1], purpose: "budget", categoryId: "household", currencyExcerpt: null },
      { captureId: testCase.captureIds[2], purpose: "budget", categoryId: "childcare", currencyExcerpt: null }
    ] });
    assert.equal(repeated.result.replayed, true);
    assert.equal((await testCase.store.getSnapshot()).planning.monthlyCashflowRecords.filter((record) => record.status === "saved").length, 3);
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});

test("scope resolution rejects an arbitrary final or an answer displaced by a later user turn", async () => {
  const testCase = await makeCase({ items: [{ label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }] });
  try {
    const items = [{ captureId: testCase.captureIds[0], purpose: "budget", categoryId: "housing", currencyExcerpt: null }];
    await assert.rejects(testCase.catalog.execute("cashflow.resolve_expense_purpose_scope", { scopeId: testCase.scopeId, items }, context({
      runId: "resolve-after-unrelated-final", text: "係預算", messageId: "message-answer-after-final",
      messages: [...testCase.messages, { messageId: "message-arbitrary-final", role: "assistant", content: "好，我記下了。" },
        { messageId: "message-answer-after-final", role: "user", content: "係預算" }]
    })), /並非緊接/u);

    await assert.rejects(testCase.catalog.execute("cashflow.resolve_expense_purpose_scope", { scopeId: testCase.scopeId, items }, context({
      runId: "resolve-after-displaced-turn", text: "係預算", messageId: "message-answer-after-displaced-turn",
      messages: [...testCase.messages, { messageId: "message-unrelated-user-turn", role: "user", content: "另外想問投資" },
        { messageId: "message-answer-after-displaced-turn", role: "user", content: "係預算" }]
    })), /並非緊接/u);
    assert.equal((await testCase.store.getSnapshot()).planning.monthlyCashflowRecords.length, 0);
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});

test("the default purpose scope matches the preserved legacy all-budget continuation on the same fixture", async () => {
  const source = "每月家庭開支：租樓 HKD 27,400。";
  const answerText = "以上全部都是預算";
  const v2 = await makeCase({ items: [{ label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }] });
  const legacyDirectory = await mkdtemp(path.join(temporaryRoot, "legacy-comparison-"));
  const priorFlag = process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2;
  try {
    const v2Result = await resolve(v2, { text: answerText, items: [
      { captureId: v2.captureIds[0], purpose: "budget", categoryId: "housing", currencyExcerpt: null }
    ] });
    assert.equal(v2Result.result.status, "ok");

    process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 = "0";
    const { createCapabilityCatalog: createLegacyCatalog } = await import("../src/platform/capabilities.mjs?legacy-purpose-scope-comparison");
    const legacyStore = await createLocalStore(legacyDirectory);
    const legacyCatalog = createLegacyCatalog({
      store: legacyStore, getCandidate: () => null, setCandidate: () => {}, getScenarioCandidate: () => null,
      getActualCandidate: () => null, setActualCandidate: () => {}, getActiveConversationId: () => "conversation-legacy-comparison",
      listConversationIds: async () => ["conversation-legacy-comparison"]
    });
    const captured = await legacyCatalog.execute("cashflow.capture_pending_expenses", { items: [
      { label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }
    ] }, { planId: "plan-local-default", conversationId: "conversation-legacy-comparison", runId: "legacy-capture",
      currentUserText: source, history: [] });
    const history = [
      { role: "user", content: source },
      { role: "assistant", content: "這項每月開支是預算還是已發生的實際開支？" }
    ];
    const legacyResult = await legacyCatalog.execute("cashflow.record_monthly_budget_batch", {
      purposeClarificationExcerpt: answerText,
      entries: [{ flowType: "expense", categoryId: "housing", customLabel: "租樓", captureId: captured.result.captures[0].captureId,
        sourceExcerpt: "租樓 HKD 27,400" }]
    }, { planId: "plan-local-default", conversationId: "conversation-legacy-comparison", runId: "legacy-resolve",
      currentUserText: answerText, history });
    assert.equal(legacyResult.result.status, "saved");

    const v2Snapshot = await v2.store.getSnapshot();
    const legacySnapshot = await legacyStore.getSnapshot();
    const comparable = (snapshot) => snapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved")
      .map(({ recordKind, flowType, categoryId, customLabel, month, amountMinor, currency }) =>
        ({ recordKind, flowType, categoryId, customLabel, month, amountMinor, currency }));
    assert.deepEqual(comparable(v2Snapshot), comparable(legacySnapshot));
    assert.equal(v2Snapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved").length, 1);
    assert.equal(legacySnapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved").length, 1);
    assert.equal(legacySnapshot.planning.pendingMonthlyCashflowCaptures[0].status, "resolved");
    assert.equal((await legacyCatalog.listTools()).some((tool) => tool.id === "cashflow.resolve_expense_purpose_scope"), false);
  } finally {
    if (priorFlag === undefined) delete process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2;
    else process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 = priorFlag;
    await rm(v2.directory, { recursive: true, force: true });
    await rm(legacyDirectory, { recursive: true, force: true });
  }
});

test("a single answer can split expenses between completed actuals and budgets", async () => {
  const testCase = await makeCase();
  try {
    const result = await resolve(testCase, { text: "只有租金是上月實際開支，其餘都係預算", items: [
      { captureId: testCase.captureIds[0], purpose: "actual", categoryId: "housing", currencyExcerpt: null },
      { captureId: testCase.captureIds[1], purpose: "budget", categoryId: "household", currencyExcerpt: null },
      { captureId: testCase.captureIds[2], purpose: "budget", categoryId: "childcare", currencyExcerpt: null }
    ] });
    assert.equal(result.result.savedCount, 3);
    const snapshot = await testCase.store.getSnapshot();
    const saved = snapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.deepEqual(saved.map((record) => record.recordKind).sort(), ["actual", "budget", "budget"]);
    const currentMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit" }).format(new Date());
    assert.equal(saved.find((record) => record.recordKind === "actual").month, previousCalendarMonth(currentMonth));
    assert.equal(saved.filter((record) => record.recordKind === "budget").length, 2);
    assert.equal(buildMonthlyCashflowOverview(snapshot.planning.monthlyCashflowRecords, previousCalendarMonth(currentMonth)).actualCategoryCount, 1);
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});

test("a currency-only answer updates currency but leaves purpose pending", async () => {
  const testCase = await makeCase({ items: [
    { label: "租樓", sourceExcerpt: "租樓 27,400" },
    { label: "家用", sourceExcerpt: "家用 8,260" }
  ] });
  try {
    const result = await resolve(testCase, { text: "係港幣", items: [
      { captureId: testCase.captureIds[0], purpose: null, categoryId: null, currencyExcerpt: "港幣" }
    ] });
    assert.equal(result.result.status, "partial");
    assert.equal(result.result.savedCount, 0);
    assert.ok(result.result.outcomes.some((item) => item.status === "currency_updated"));
    let snapshot = await testCase.store.getSnapshot();
    assert.equal(snapshot.planning.monthlyCashflowRecords.length, 0);
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.find((capture) => capture.captureId === testCase.captureIds[0]).currency, "HKD");
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.find((capture) => capture.captureId === testCase.captureIds[0]).version, 2);
    assert.equal(snapshot.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId === testCase.scopeId).status, "open");

    const followup = { messageId: "message-assistant-purpose-followup", role: "assistant", content: "明白，這些是預算還是已發生的實際開支？" };
    await testCase.catalog.execute("cashflow.prepare_expense_purpose_followup", { scopeId: testCase.scopeId, questionText: followup.content }, context({
      runId: "prepare-currency-followup", text: "係港幣", messageId: "message-user-answer", messages: [...testCase.messages,
        { messageId: "message-user-answer", role: "user", content: "係港幣" }]
    }));
    await testCase.store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: "message-user-answer", conversationId,
      questionMessageId: followup.messageId, scopeIds: [testCase.scopeId] });
    testCase.messages.push({ messageId: "message-user-answer", role: "user", content: "係港幣" }, followup);
    const saved = await resolve(testCase, { text: "全部是預算，全部港幣", messageId: "message-user-purpose-answer", items: [
      { captureId: testCase.captureIds[0], purpose: "budget", categoryId: "housing", currencyExcerpt: "全部港幣" },
      { captureId: testCase.captureIds[1], purpose: "budget", categoryId: "household", currencyExcerpt: "全部港幣" }
    ] });
    assert.equal(saved.result.savedCount, 2);
    snapshot = await testCase.store.getSnapshot();
    assert.equal(snapshot.planning.monthlyCashflowRecords.length, 2);
    assert.ok(snapshot.planning.monthlyCashflowRecords.every((record) => record.currency === "HKD"));
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});

test("currency changes without a purpose answer never classify or save an expense", async () => {
  const testCase = await makeCase();
  try {
    const result = await resolve(testCase, { text: "這些其實用 USD", items: [
      { captureId: testCase.captureIds[0], purpose: null, categoryId: null, currencyExcerpt: "USD" }
    ] });
    assert.equal(result.result.status, "partial");
    assert.equal(result.result.savedCount, 0);
    assert.equal(result.result.needsFollowup, true);
    const snapshot = await testCase.store.getSnapshot();
    assert.equal(snapshot.planning.monthlyCashflowRecords.length, 0);
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.find((capture) => capture.captureId === testCase.captureIds[0]).currency, "USD");
    const scope = snapshot.planning.pendingMonthlyCashflowClarificationScopes.find((item) => item.scopeId === testCase.scopeId);
    assert.equal(scope.captureRefs.find((ref) => ref.captureId === testCase.captureIds[0]).purpose, null);
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});

test("multiple scopes remain independent across an unrelated topic and permit partial rejection", async () => {
  const testCase = await makeCase({ scopeCaptureIndexes: [0] });
  try {
    const secondOpened = await testCase.catalog.execute("cashflow.open_expense_purpose_scope", { captureIds: [testCase.captureIds[1]] }, context({
      runId: "open-second-scope", text: testCase.source, messageId: testCase.firstUser.messageId, messages: [testCase.firstUser]
    }));
    const secondScopeId = secondOpened.result.scopeId;
    assert.notEqual(secondScopeId, testCase.scopeId);
    const scopesBeforeReturn = (await testCase.store.getSnapshot()).planning.pendingMonthlyCashflowClarificationScopes;
    assert.equal(scopesBeforeReturn.find((scope) => scope.scopeId === secondScopeId).questionMessageIds.length, 0,
      "opening a second scope does not inherit the first scope's prepared assistant question");
    const topicMessages = [...testCase.messages,
      { messageId: "message-topic-change", role: "user", content: "另外想問下教育基金點睇？" },
      { messageId: "message-topic-answer", role: "assistant", content: "可以先分清年期和風險承受能力。" },
      { messageId: "message-return-to-expenses", role: "user", content: "先處理剛才的開支" }];
    const resumedQuestion = { messageId: "message-resumed-expense-question", role: "assistant", content: "剛才未整理的租樓是預算還是實際開支？" };
    await testCase.catalog.execute("cashflow.prepare_expense_purpose_followup", { scopeId: testCase.scopeId, questionText: resumedQuestion.content }, context({
      runId: "prepare-after-topic", text: "先處理剛才的開支", messageId: "message-return-to-expenses", messages: topicMessages
    }));
    await testCase.store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: "message-return-to-expenses", conversationId,
      questionMessageId: resumedQuestion.messageId, scopeIds: [testCase.scopeId] });
    const result = await resolve(testCase, { text: "租樓係預算", messageId: "message-after-topic", messages: [...topicMessages, resumedQuestion], items: [
      { captureId: testCase.captureIds[0], purpose: "budget", categoryId: "housing", currencyExcerpt: null },
      { captureId: "capture-outside-this-scope", purpose: "budget", categoryId: "other", currencyExcerpt: null }
    ] });
    assert.equal(result.result.status, "partial");
    assert.equal(result.result.savedCount, 1);
    assert.ok(result.result.rejected.some((item) => item.captureId === "capture-outside-this-scope"));
    const snapshot = await testCase.store.getSnapshot();
    assert.equal(snapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved").length, 1);
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.find((capture) => capture.captureId === testCase.captureIds[1]).status, "pending");
    assert.equal(snapshot.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId === secondScopeId).status, "open");
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});

test("an 'except rent' answer records only the covered budgets and leaves rent unresolved", async () => {
  const testCase = await makeCase();
  try {
    const result = await resolve(testCase, { text: "除了租金，其他都是預算", items: [
      { captureId: testCase.captureIds[1], purpose: "budget", categoryId: "household", currencyExcerpt: null },
      { captureId: testCase.captureIds[2], purpose: "budget", categoryId: "childcare", currencyExcerpt: null }
    ] });
    assert.equal(result.result.status, "partial");
    assert.equal(result.result.savedCount, 2);
    assert.deepEqual(result.result.unresolvedCaptureIds, [testCase.captureIds[0]]);
    const snapshot = await testCase.store.getSnapshot();
    const active = snapshot.planning.monthlyCashflowRecords.filter((record) => record.status === "saved");
    assert.equal(active.length, 2);
    assert.ok(active.every((record) => record.recordKind === "budget"));
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.find((capture) => capture.captureId === testCase.captureIds[0]).status, "pending");
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});

test("a corrected purpose supersedes its old record without double counting", async () => {
  const testCase = await makeCase({ items: [{ label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }] });
  try {
    await resolve(testCase, { text: "這是預算", items: [
      { captureId: testCase.captureIds[0], purpose: "budget", categoryId: "housing", currencyExcerpt: null }
    ] });
    const correctionUser = { messageId: "message-correction", role: "user", content: "更正，租樓嗰項係上月實際開支，不是預算。" };
    const correctionMessages = [...testCase.messages, { messageId: "message-user-answer", role: "user", content: "這是預算" },
      { messageId: "message-assistant-saved", role: "assistant", content: "已保存為預算。" }, correctionUser];
    const opened = await testCase.catalog.execute("cashflow.open_expense_purpose_scope", { captureIds: [testCase.captureIds[0]] }, context({
      runId: "open-correction", text: correctionUser.content, messageId: correctionUser.messageId, messages: correctionMessages
    }));
    const correctionQuestion = { messageId: "message-correction-question", role: "assistant", content: "更正的租樓項目要改為上月實際開支嗎？" };
    await testCase.catalog.execute("cashflow.prepare_expense_purpose_followup", { scopeId: opened.result.scopeId,
      questionText: correctionQuestion.content }, context({ runId: "prepare-correction", text: correctionUser.content,
      messageId: correctionUser.messageId, messages: correctionMessages }));
    await testCase.store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: correctionUser.messageId,
      conversationId, questionMessageId: correctionQuestion.messageId, scopeIds: [opened.result.scopeId] });
    const correctionAnswer = { messageId: "message-correction-answer", role: "user", content: "是，改成實際" };
    const corrected = await testCase.catalog.execute("cashflow.resolve_expense_purpose_scope", { scopeId: opened.result.scopeId, items: [
      { captureId: testCase.captureIds[0], purpose: "actual", categoryId: "housing", currencyExcerpt: null }
    ] }, context({ runId: "resolve-correction", text: correctionAnswer.content, messageId: correctionAnswer.messageId,
      messages: [...correctionMessages, correctionQuestion, correctionAnswer], toolCallId: "resolve-correction-call" }));
    assert.equal(corrected.result.savedCount, 1);
    const snapshot = await testCase.store.getSnapshot();
    const records = snapshot.planning.monthlyCashflowRecords;
    assert.equal(records.length, 2);
    assert.equal(records.filter((record) => record.status === "saved").length, 1);
    const oldBudget = records.find((record) => record.recordKind === "budget");
    const newActual = records.find((record) => record.recordKind === "actual");
    assert.equal(oldBudget.status, "superseded");
    assert.equal(newActual.status, "saved");
    assert.equal(newActual.supersedesRecordId, oldBudget.recordId);
    assert.equal(newActual.amountMinor, oldBudget.amountMinor);
    assert.equal(newActual.currency, oldBudget.currency);
    assert.equal(snapshot.planning.pendingMonthlyCashflowCaptures.find((capture) => capture.captureId === testCase.captureIds[0]).resolvedRecordIds.length, 2);
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});

test("correcting a saved currency keeps the original record in history and updates one current projection row", async () => {
  const testCase = await makeCase({ items: [{ label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }] });
  try {
    const first = await resolve(testCase, { text: "全部是預算", messageId: "message-initial-budget", items: [
      { captureId: testCase.captureIds[0], purpose: "budget", categoryId: "housing", currencyExcerpt: null }
    ] });
    assert.equal(first.result.status, "ok");
    const correctionMessage = { messageId: "message-currency-correction-request", role: "user", content: "呢項幣別要更正" };
    const opened = await testCase.catalog.execute("cashflow.open_expense_purpose_scope", { captureIds: [testCase.captureIds[0]] }, context({
      runId: "open-currency-correction", text: correctionMessage.content, messageId: correctionMessage.messageId,
      messages: [...testCase.messages, { messageId: "message-initial-budget", role: "user", content: "全部是預算" }, correctionMessage]
    }));
    const correctionQuestion = { messageId: "message-currency-correction-question", role: "assistant", content: "這項開支仍然是預算嗎？幣別要改成甚麼？" };
    await testCase.catalog.execute("cashflow.prepare_expense_purpose_followup", { scopeId: opened.result.scopeId,
      questionText: correctionQuestion.content }, context({ runId: "prepare-currency-correction", text: correctionMessage.content,
      messageId: correctionMessage.messageId, messages: [...testCase.messages, { messageId: "message-initial-budget", role: "user", content: "全部是預算" }, correctionMessage] }));
    await testCase.store.attachPendingMonthlyCashflowClarificationQuestion({ openingMessageId: correctionMessage.messageId,
      conversationId, questionMessageId: correctionQuestion.messageId, scopeIds: [opened.result.scopeId] });
    const answer = await resolve(testCase, { text: "仍是預算，幣別其實是USD", messageId: "message-currency-correction-answer",
      scopeId: opened.result.scopeId,
      items: [{ captureId: testCase.captureIds[0], purpose: "budget", categoryId: "housing", currencyExcerpt: "USD" }],
      messages: [...testCase.messages, { messageId: "message-initial-budget", role: "user", content: "全部是預算" }, correctionMessage,
        correctionQuestion, { messageId: "message-currency-correction-answer", role: "user", content: "仍是預算，幣別其實是USD" }]
    });
    assert.equal(answer.result.status, "ok");
    const snapshot = await testCase.store.getSnapshot();
    const records = snapshot.planning.monthlyCashflowRecords;
    assert.equal(records.length, 2);
    assert.equal(records.filter((record) => record.status === "saved").length, 1);
    assert.equal(records.find((record) => record.status === "saved").currency, "USD");
    assert.equal(records.find((record) => record.status === "superseded").currency, "HKD");
    const overview = buildMonthlyCashflowOverview(snapshot.planning.monthlyCashflowRecords,
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Hong_Kong", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7));
    assert.equal(overview.budgetCategoryCount, 1);
    assert.equal(overview.rows.filter((row) => row.budget).length, 1);
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});

test("Canvas edit and delete stale an open scope and reject stale versions", async () => {
  const testCase = await makeCase({ items: [{ label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }] });
  try {
    const snapshot = await testCase.store.getSnapshot();
    const capture = snapshot.planning.pendingMonthlyCashflowCaptures[0];
    assert.equal((await testCase.store.updatePendingMonthlyCashflowCapture({ captureId: capture.captureId, expectedVersion: 99,
      label: capture.label, amountMinor: capture.amountMinor, currency: capture.currency })).status, "conflict");
    assert.equal((await testCase.store.updatePendingMonthlyCashflowCapture({ captureId: capture.captureId, expectedVersion: capture.version,
      label: "租樓修正", amountMinor: capture.amountMinor, currency: capture.currency })).status, "ok");
    const afterEdit = await testCase.store.getSnapshot();
    assert.equal(afterEdit.planning.pendingMonthlyCashflowClarificationScopes.find((scope) => scope.scopeId === testCase.scopeId).status, "stale");
    assert.equal((await testCase.store.removePendingMonthlyCashflowCapture({ captureId: capture.captureId, expectedVersion: capture.version })).status, "conflict");
    assert.equal((await testCase.store.removePendingMonthlyCashflowCapture({ captureId: capture.captureId, expectedVersion: capture.version + 1 })).status, "ok");
    const afterDelete = await testCase.store.getSnapshot();
    assert.equal(afterDelete.planning.pendingMonthlyCashflowCaptures.find((row) => row.captureId === capture.captureId).status, "removed");
    assert.equal(afterDelete.planning.monthlyCashflowRecords.length, 0);
  } finally {
    await rm(testCase.directory, { recursive: true, force: true });
  }
});
