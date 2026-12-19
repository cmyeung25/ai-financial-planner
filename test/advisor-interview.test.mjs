import test from "node:test";
import assert from "node:assert/strict";
import {advisorAnswer,advisorGaps} from "../src/platform/advisor-answer.mjs";
import {interviewText,reviewOptions} from "../src/platform/advisor-interview.mjs";
import {budgetAllocation,buildMonthlyCashflowOverview} from "../src/domain/monthly-cashflow-planning.mjs";

function sample(){
  const planning={monthlyCashflowRecords:[],financialFacts:[],receipts:[]};
  const history=[];
  function add(recordId,categoryId,recordKind,month,amountMinor){
    const row={recordId,categoryId,recordKind,month,amountMinor,flowType:"expense",status:"saved",currency:"HKD"};
    planning.monthlyCashflowRecords.push(row);
    planning.receipts.push({receiptId:"receipt-"+recordId,entityId:recordId});
    return row;
  }
  function reply(plan){
    const snapshot={plan:{activeRevisionId:"v"},planning};
    const result={final:{text:JSON.stringify({order:[],...plan})},toolResults:[{
      capabilityId:"planning.get_coverage",status:"ok",dataVersion:"v",result:{revisionId:"v",readOnly:true}
    }]};
    return advisorAnswer({result,snapshot,history});
  }
  return {planning,history,add,reply};
}

test("one transport actual leaves retirement essentials open, without repeating an answered question",()=>{
  const {add,planning,history,reply}=sample();
  add("r1","transport","actual","2026-11","69000");
  const plan={next:"retirement",ask:"退休後每月必要開支大概有幾多？"};
  assert.ok(advisorGaps(planning).includes("retirement"));
  const answer=reply(plan);
  assert.equal(answer.text,plan.ask);
  history.push({role:"assistant",content:answer.text});
  assert.ok(!advisorGaps(planning,history).includes("retirement"));
});

test("authored follow-up keeps voice, explains purpose, and is remembered after a skip",()=>{
  const {planning,history,reply}=sample();
  planning.financialItems=[{currentRevisionId:"loan"}];
  planning.financialItemRevisions=[{financialItemRevisionId:"loan",kind:"liability",category:"mortgage",status:"active"}];
  const plan={next:"mortgage",why:"方便安排供樓後的生活費",ask:"每月按揭供款大約幾多？"};
  const first=reply(plan);
  assert.equal(first.questionDecision.customQuestionUsed,true);
  assert.equal(first.questionDecision.purposeUsed,true);
  assert.equal(first.text,"方便安排供樓後的生活費，每月按揭供款大約幾多？");
  history.push({role:"assistant",content:first.text},{role:"user",content:"遲啲再講，先睇其他。"});
  assert.ok(!advisorGaps(planning,history).includes(plan.next));
  assert.doesNotMatch(reply(plan).text,/供樓|按揭/);
  const next=reply({next:"expenses",ask:"每月基本生活費大約要幾多錢？",why:"想先了解每月收支"});
  assert.equal(next.text,"想先了解每月收支，每月基本生活費大約要幾多錢？");
  assert.equal(planning.receipts.length,0);
});

test("plan alternatives respect deferral, recent questions, and explicit silence",()=>{
  const {planning}=sample(), history=[{role:"assistant",content:"想同你睇清楚應急儲備，你想留起嘅應急錢大概幾多蚊？"}];
  function ask(next){
    const result={executionPlanCompleted:true,final:{text:JSON.stringify({order:[],next,defer:["cash"],alternatives:["reserve","incomeFlow"]})},
      toolResults:[{capabilityId:"planning.get_coverage",status:"ok",dataVersion:"v",result:{revisionId:"v",readOnly:true}}]};
    return advisorAnswer({result,snapshot:{plan:{activeRevisionId:"v"},planning},history});
  }
  assert.equal(ask("cash").questionDecision.rendered,"incomeFlow");
  assert.equal(ask("none"),null);
});

test("only a single matching question and non-assertive purpose can be displayed",()=>{
  const {reply}=sample();
  for(const ask of ["已保存。每月固定開支有幾多？","每月固定開支有幾多？\n已保存。","每月固定開支有幾多？有存款嗎？",
    "每月固定開支有 HKD 500？","手頭現金大約幾多？",{},["已保存"]]){
    const answer=reply({next:"expenses",ask,why:"已記錄全部開支"});
    assert.equal(answer.questionDecision.customQuestionUsed,false);
    assert.equal(answer.questionDecision.purposeUsed,false);
    assert.equal(answer.text,"你們每月通常有哪些固定開支？可以先由住屋和家用講起。");
  }
  assert.equal(reply({next:"none",ask:"每月固定開支有幾多？"}),null);
  assert.equal(reply({next:"expenses",ask:"每月固定開支有幾多？",why:"方便安排退休後的生活費"}).text,
    "每月固定開支有幾多？");
  assert.equal(reply({next:"retirement",ask:"退休後每月必要開支有哪些？",why:"方便安排退休後的生活費"}).text,
    "方便安排退休後的生活費，退休後每月必要開支有哪些？");
});

test("allocation uses effective budgets, not actuals, and excludes mixed currency or overlapping labels",()=>{
  const {planning,add}=sample();
  add("old","household","budget","2026-04","1000000");
  add("a","household","budget","2026-05","50001");
  const second=add("b","transport","budget","2026-05","49000");
  add("c","housing","budget","2026-05","30000");
  add("d","transport","actual","2026-05","9999999");
  const get=()=>budgetAllocation(buildMonthlyCashflowOverview(planning.monthlyCashflowRecords,"2026-06"));
  assert.equal(get().differenceMinor,"1001");
  assert.deepEqual(get().recordIds,["a","b","c"]);
  second.amountMinor="50001";
  assert.equal(get().differenceMinor,"0");
  second.currency="USD";
  assert.equal(get(),null);
  second.currency="HKD";
  add("e","transport","budget","2026-05","12300").customLabel="巴士";
  assert.equal(get(),null);
});

test("current budget coverage enables a bounded invitation then an effective-month comparison",()=>{
  const {planning,history,add,reply}=sample();
  add("travel","transport","budget","2026-05","12300");
  assert.equal(reply({next:"reviewBudget"}),null);
  const rent=add("rent","housing","budget","2026-06","820000");
  const first=reply({next:"reviewBudget"});
  assert.match(first.text,/2026-06.*預算怎樣分配/);
  assert.deepEqual(first.reviewEvidence.recordIds.sort(),["rent","travel"]);
  assert.equal(first.reviewEvidence.revisionId,"v");
  history.push({role:"assistant",content:first.text});
  assert.equal(reply({next:"reviewBudget"}),null);
  const actual=add("ride","transport","actual","2026-07","0");
  assert.ok(!advisorGaps(planning).includes("compare"));
  const before=structuredClone(planning);
  const result=reply({next:"reviewVariance"});
  assert.match(result.text,/2026-07.*比較/);
  assert.deepEqual(result.reviewEvidence.receiptIds,["receipt-travel","receipt-ride"]);
  assert.deepEqual(before,planning);
  actual.currency="USD";
  assert.equal(reply({next:"reviewVariance"}),null);
  rent.status="superseded";
  assert.deepEqual(reviewOptions(planning),[]);
});

test("missing evidence, unresolved expenses, and unknown amounts never qualify for review",()=>{
  const {planning,add,reply}=sample();
  add("a","transport","budget","2026-05","12300");
  const b=add("b","household","budget","2026-05",null);
  assert.equal(reply({next:"reviewBudget"}),null);
  b.amountMinor="0";
  planning.pendingMonthlyCashflowCaptures=[{status:"pending"}];
  assert.equal(reply({next:"reviewBudget"}),null);
  planning.pendingMonthlyCashflowCaptures=[];
  planning.receipts.pop();
  assert.equal(reply({next:"reviewBudget"}),null);
});

test("normal month question only includes one purpose after a rejected model phrasing",()=>{
  const fallback="想比較淡旺季的收入差距，平常月份你每月大約有多少收入？";
  const plan={next:"normalMonth",why:"想比較淡旺季的收入差距",ask:"已保存收入？"};
  assert.equal(interviewText(plan,plan.next,fallback),fallback);
  assert.equal(interviewText({...plan,why:"方便了解淡季的現金流"},plan.next,fallback),
    "方便了解淡季的現金流，平常月份你每月大約有多少收入？");
  assert.equal(interviewText({...plan,why:"已記錄現金"},plan.next,fallback),fallback);
});
