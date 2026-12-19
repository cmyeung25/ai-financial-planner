import test from "node:test";
import assert from "node:assert/strict";
import { advisorAnswer, interviewMemory } from "../src/platform/advisor-answer.mjs";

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
  return advisorAnswer({snapshot,outcome,responseV3:true,result:{...result,
    final:{text:JSON.stringify({order:[],analysis,next:"retirement",ask,why:"方便估算退休後的生活費",...fields})}},...options});
}


import { householdProfile, relevantGaps } from "../src/platform/advisor-profile.mjs";
import { applyExecutionPlanDefaults, planContract, completionFromPlan } from "../src/advisor/execution-plan.mjs";
test("V3 separates suggestions from receipt facts and salvages valid fields",()=>{
  const reply=render({analysis:[analysis,"可以先睇現金，已保存。"],extra:"已保存",order:"oops"});
  assert.ok(reply.text.includes(analysis));
  assert.match(reply.text,/交通 HKD 690/);
  assert.ok(reply.text.includes(ask));
  assert.equal(reply.advisoryTextVerified,false);
  assert.doesNotMatch(reply.text,/已保存/);
  assert.equal(render({}, {snapshot:{...snapshot,plan:{activeRevisionId:"new"}}}),null);
  assert.equal(render({}, {snapshot:{...snapshot,planning:{...snapshot.planning,receipts:[]}}}),null);
  assert.equal(render({}, {outcome:{...outcome,readbackVerified:false}}),null);
  for(const bad of ["先看現金，未偏離預算。","可以先睇現金，收入足夠。","可以先看收入，已記低。","可以先用現金 HKD 999。"])
    assert.ok(!render({analysis:bad}).text.includes(bad));
});
test("V3 restores a pause and a conversational question from assistant text only",()=>{
  const question="你哋屋企嘅每月固定開支，大概預幾多錢？";
  const options={snapshot:{...snapshot,planning:{financialFacts:[],receipts:[]}},
    result:{executionPlanCompleted:true,planAdvice:"discovery",planModelCalls:2,
    toolResults:[{capabilityId:"planning.get_coverage",dataVersion:"v",status:"ok",result:{readOnly:true,revisionId:"v"}}],final:{text:JSON.stringify({next:"expenses",ask:question,defer:["cash"]})}},outcome:undefined};
  const reply=render({},options);
  assert.ok(reply.text.includes(question));
  const history=[{role:"assistant",content:reply.text}];
  assert.deepEqual(interviewMemory(history).deferred,["cash"]);
  assert.ok(interviewMemory(history).asked.includes("expenses"));
  assert.equal(render({next:"cash"},{history}).questionDecision.rendered,"none");
  assert.equal(interviewMemory([{role:"user",content:reply.text}]).deferred,undefined);
});
test("profile separates pending, listed, actual and budget and filters inactive assets",()=>{
  const profile=householdProfile({...snapshot.planning,pendingMonthlyCashflowCaptures:[{status:"pending"}],
    financialItems:[{currentRevisionId:"v"}],financialItemRevisions:[{financialItemRevisionId:"v",status:"active",kind:"liability",category:"mortgage"},
      {financialItemRevisionId:"old",status:"active",kind:"asset",category:"investment"}]});
  assert.ok(profile.pending&&profile.mortgage);
  assert.deepEqual(profile.topics.map(t=>t.status),["unknown","recorded","unknown","recorded","unknown","unknown","listed"]);
});
test("V3 ranks household gaps without inventing a mortgage or retirement",()=>{
  const gaps=["retirement","lowMonth","debts","mortgage","cash","expenses","reserve","normalMonth"];
  assert.deepEqual(relevantGaps({},gaps.slice(0,-1),"none"),["expenses","cash","debts"]);
  assert.equal(relevantGaps({financialFacts:[{fieldId:"as_is_low_season_monthly_income_self",status:"saved",value:"1"}]},gaps,"seasonal")[0],"normalMonth");
  assert.equal(relevantGaps({},gaps,"retirement")[0],"retirement");
  assert.equal(relevantGaps({monthlyCashflowRecords:["USD","HKD"].map(currency=>({...record,currency}))},["expenses","currency"],"none")[0],"currency");
});
test("standard profile enables V3 but respects explicit rollback and V2",()=>{
  for(const [fields,want] of [[{},"1"],[{NORTHSTAR_ADVISOR_RESPONSE_V2:"1"},undefined],[{NORTHSTAR_ADVISOR_RESPONSE_V3:"0"},"0"]]){
    const env={NORTHSTAR_ADVISOR_PROVIDER:"chatgpt-plan",...fields};
    applyExecutionPlanDefaults(env);
    assert.equal(env.NORTHSTAR_ADVISOR_RESPONSE_V3,want);
  }
});

test("single-call saves retain an optional suggestion but replay suppresses it",t=>{
  const old=process.env.NORTHSTAR_ADVISOR_RESPONSE_V3;
  t.after(()=>{if(old===undefined)delete process.env.NORTHSTAR_ADVISOR_RESPONSE_V3;else process.env.NORTHSTAR_ADVISOR_RESPONSE_V3=old;});
  process.env.NORTHSTAR_ADVISOR_RESPONSE_V3="1";
  const tool="cashflow.record_monthly_actual";
  const args={steps:[{tool,input:{month:record.month,categoryId:"transport",sourceExcerpt:"上月交通實際 HKD 690"}}],
    afterSave:{analysis:"可以先比較交通開支同預算，方便安排下月生活費。",next:"cash"}};
  const offer=planContract([tool],10);
  const steps=offer.parse({name:"advisor_execute_plan",arguments:args});
  assert.ok(steps);
  const queue={steps,sent:1,advice:"none",afterSave:args.afterSave};
  const complete=status=>JSON.parse(completionFromPlan(queue,[{capabilityId:tool,status:"ok",dataVersion:"v",
    result:{type:"monthly-cashflow-save",status,recordKind:"actual",month:record.month,...(status==="saved"?{records:[record],receipts:snapshot.planning.receipts}:{unchangedIds:["r"]})}}]));
  assert.equal(complete("saved").analysis,args.afterSave.analysis);
  assert.equal(complete("unchanged").analysis,undefined);
});
