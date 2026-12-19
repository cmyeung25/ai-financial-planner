import test from "node:test";
import assert from "node:assert/strict";
import { advisorAnswer } from "../src/platform/advisor-answer.mjs";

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
  return advisorAnswer({snapshot,outcome,responseV4:true,result:{...result,
    final:{text:JSON.stringify({order:[],analysis,next:"retirement",ask,why:"方便估算退休後的生活費",...fields})}},...options});
}



import {autonomousAnswer} from "../src/platform/advisor-autonomy.mjs";
import {executionMessages} from "../src/advisor/execution-messages.mjs";
import {applyExecutionPlanDefaults} from "../src/advisor/execution-plan.mjs";
test("V4 model leads with qualitative advice and a free-form interview question",()=>{
  const prose="退休生活最值得先分開固定支出同彈性消費，方便比較唔同生活安排。";
  const q="退休後最想保留邊種生活方式？";
  const answer=render({analysis:prose,ask:q});
  assert.match(answer.text,/交通 HKD 690/);
  assert.ok(answer.text.includes(prose)&&answer.text.includes(q));
  assert.equal(answer.advisoryTextVerified,false);
  assert.equal(answer.questionDecision.customQuestionUsed,true);
  assert.deepEqual(answer.receiptIds,["receipt"]);
  const repeated=render({analysis:prose,ask:q},{history:[{role:"assistant",content:answer.text}]});
  assert.ok(!repeated.text.includes(prose)&&!repeated.text.includes(q));
});
test("V4 never uses model prose as proof or repeats an old checklist",()=>{
  const reply=render({analysis:["交通開支穩定，暫時唔係退休規劃嘅關鍵變數。","已保存兩筆支出。","可先比較 HKD 999。","可以先比較退休後的固定開支。"],ask:"已入帳嗎？",order:["funds","identity","income","property"]});
  assert.doesNotMatch(reply.text,/穩定|兩筆|999|已入帳|按揭/);
  assert.match(reply.text,/可以先比較/);
  assert.equal(render({}, {snapshot:{...snapshot,planning:{...snapshot.planning,receipts:[]}}}),null);
  assert.equal(render({}, {snapshot:{...snapshot,plan:{activeRevisionId:"other"}}}),null);
  assert.equal(render({}, {outcome:{...outcome,readbackVerified:false}}),null);
  assert.equal(render({}, {result:{...result,providerIncomplete:true,final:{text:"已保存"}}}),null);
});
test("V4 respects pauses and avoids presupposing a mortgage",()=>{
  const answer=ask=>autonomousAnswer({raw:{ask},gaps:["expenses","cash"],paused:new Set(["cash"]),history:[]}).ask;
  for(const q of ["你每月供樓要幾多？","手頭現金有幾多？","家庭開支係三萬？","你想了解開支？有冇現金？"])assert.equal(answer(q),"");
  for(const q of ["屋企有冇需要照顧嘅家人？","想先為邊個目標留錢？","每月有邊啲固定開支一定要預留？"])assert.equal(answer(q),q);
});
test("V4 requires explicit flag, evidence does not require template selection",async t=>{
  const env={NORTHSTAR_ADVISOR_PROVIDER:"chatgpt-plan"};
  applyExecutionPlanDefaults(env);
  assert.equal(env.NORTHSTAR_ADVISOR_AUTONOMY_V4,undefined);
  const prev=process.env.NORTHSTAR_ADVISOR_AUTONOMY_V4;
  t.after(()=>{if(prev===undefined)delete process.env.NORTHSTAR_ADVISOR_AUTONOMY_V4;else process.env.NORTHSTAR_ADVISOR_AUTONOMY_V4=prev;});
  process.env.NORTHSTAR_ADVISOR_AUTONOMY_V4="1";
  const messages=await executionMessages({phase:"advisor_evidence",text:"點安排？",history:[],toolResults:[]});
  assert.match(messages[0].content,/自行選擇/);
});
