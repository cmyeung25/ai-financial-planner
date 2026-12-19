import test from "node:test";
import assert from "node:assert/strict";
import { advisorAnswer, interviewMemory } from "../src/platform/advisor-answer.mjs";
import { qualitativeAdvice } from "../src/platform/advisor-expression.mjs";
import { executionMessages } from "../src/advisor/execution-messages.mjs";

const record = {recordId:"r", status:"saved", recordKind:"actual", categoryId:"transport",
  amountMinor:"69000", month:"2026-11", flowType:"expense", currency:"HKD"};
const snapshot = {plan:{activeRevisionId:"v"},planning:{monthlyCashflowRecords:[record],
  receipts:[{entityId:"r",receiptId:"receipt"}], financialFacts:[]}};
const result = {executionPlanCompleted:true,planModelCalls:2,planAdvice:"retirement",
  toolResults:[{dataVersion:"v",status:"ok",capabilityId:"cashflow.record_monthly_actual",
    result:{status:"saved",records:[record]}}]};
const outcome = {complete:true,readbackVerified:true,items:[{recordId:"r",receiptId:"receipt"}]};
const ask="退休後每月必要開支，你初步會包括邊幾類？";
const analysis="先將退休後每月開支分成必要同可延後兩類，咁樣可以先睇到儲備要頂幾耐。";
function render(fields={},options={}) {
  return advisorAnswer({snapshot,outcome,responseV2:true,result:{...result,
    final:{text:JSON.stringify({order:[],analysis,next:"retirement",ask,why:"方便估算退休後的生活費",...fields})}},...options});
}

test("V2 preserves validated Cantonese and recognizes the gap on reopening",()=>{
  const reply=render();
  assert.match(reply.text,/交通 HKD 690/);
  assert.ok(reply.text.includes(analysis));
  assert.ok(reply.text.includes("方便估算退休後的生活費，"+ask));
  assert.doesNotMatch(reply.text,/預算是預先/);
  const history=[{role:"assistant",content:reply.text}];
  assert.ok(interviewMemory(history).asked.includes("retirement"));
  assert.doesNotMatch(render({}, {history}).text,/？/);
  assert.doesNotMatch(render({}, {deferred:["retirement"]}).text,/？/);
});
test("V2 discards independent unsupported claims and never repeats model money",()=>{
  const reply=render({analysis:"已保存七筆。"+analysis+"先看退休收入，收入足夠。",ask:"已存 HKD 990？",why:"已完成"});
  assert.ok(reply.text.includes(analysis));
  assert.doesNotMatch(reply.text,/七筆|收入足夠|990|已完成/);
  for(const unsafe of ["先看退休收入，已經入帳。","先看退休收入，已保存。","先看退休收入，儲備不足。",
    "可以先用退休收入 HKD 900。","先將退休收入改為零。","先看退休收入，支出未偏離計劃。","先查看退休交通費。"])
    assert.equal(qualitativeAdvice(unsafe,"retirement",new Set()),null);
});
test("V2 requires Store revision, receipt, verified readback and completed provider",()=>{
  assert.equal(render({}, {snapshot:{...snapshot,plan:{activeRevisionId:"new"}}}),null);
  assert.equal(render({}, {snapshot:{...snapshot,planning:{...snapshot.planning,receipts:[]}}}),null);
  assert.equal(render({}, {outcome:{...outcome,readbackVerified:false}}),null);
  assert.equal(render({}, {result:{...result,providerIncomplete:true,final:{text:"已保存"}}}),null);
});
test("reply topic may discard a stale suggestion without changing verified records",()=>{
  const reply=render({topic:"none",next:"none",analysis:""});
  assert.doesNotMatch(reply.text,/退休/);
  assert.match(reply.text,/交通 HKD 690/);
  assert.deepEqual(reply.recordIds,["r"]);
  assert.deepEqual(reply.receiptIds,["receipt"]);
});
test("V2 leaves execution and interruption prompts intact and reduces advisory instructions",async()=>{
  for(const [phase,planInterrupted] of [["execution_plan",false],["advisor_evidence",true],["advisor_evidence",false]]){
    const messages=responseV2=>executionMessages({phase,planInterrupted,responseV2,planAdvice:"retirement",text:"案例",toolResults:[]});
    const [a,b]=await Promise.all([messages(false),messages(true)]);
    assert.deepEqual(a.slice(1),b.slice(1));
    if(phase==="execution_plan" || planInterrupted) assert.deepEqual(a,b);
    else assert.ok(Buffer.byteLength(b[0].content)<Buffer.byteLength(a[0].content));
  }
});
