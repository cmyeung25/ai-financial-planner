import test from "node:test";
import assert from "node:assert/strict";
import {auditAdvisorOperations,auditNotice} from "../src/platform/advisor-operation-audit.mjs";
import {advisorAnswer,advisorGaps,parseAdvisorPlan} from "../src/platform/advisor-answer.mjs";

function fixture() {
  const fact = {factId:"i",fieldId:"as_is_low_season_monthly_income_self",unit:"currency_amount",currency:"HKD",value:"15800",status:"saved"};
  const record = {recordId:"r",categoryId:"transport",amountMinor:"135000",currency:"HKD",recordKind:"budget",
    month:"2026-12",flowType:"expense",status:"saved"};
  const receipts = [{receiptId:"a",entityId:"i"},{receiptId:"b",entityId:"r"}];
  const planning = {financialFacts:[fact],monthlyCashflowRecords:[record],pendingMonthlyCashflowCaptures:[],receipts};
  const result = {final:{text:JSON.stringify({order:["facts","budget"],next:"none",steps:["baseline","essentials","buffer"]})},
    toolResults:[{capabilityId:"financial_facts.prepare_batch",status:"ok",dataVersion:"v2",
      result:{planRevisionId:"v2",status:"ok",facts:[{...fact}],receipts:[receipts[0]]}},
    {capabilityId:"cashflow.record_monthly_budget_batch",status:"ok",dataVersion:"v3",
      result:{status:"saved",records:[{...record}]}}]};
  return {text:"淡季 HKD 15,800，交通 HKD 1350",messageId:"m",before:{plan:{activeRevisionId:"v1"},planning:{receipts:[]}},
    snapshot:{plan:{activeRevisionId:"v3"},planning},result,outcome:{complete:true,readbackVerified:true,items:[{recordId:"r",receiptId:"b"}]}};
}
test("links earlier fact and later budget to distinct receipts and renders ordered advice",()=>{
  const f=fixture(),audit=auditAdvisorOperations(f);
  assert.deepEqual(audit.observations.map(x=>x.entityId),["i","r"]);
  assert.equal(auditNotice(audit),"");
  const reply=advisorAnswer({...f,audit});
  assert.match(reply.text,/15,800.*1,350.*淡季.*必須支付.*緩衝/s);
  assert.doesNotMatch(JSON.stringify(audit),/15800|淡季|1350/);
  f.snapshot.planning.financialFacts[0].value="19000";
  assert.equal(advisorAnswer({...f,audit}),null);
  assert.match(auditNotice(auditAdvisorOperations(f)),/不符/);
});
test("budget correction and a separate read of prior seasonal income cannot re-ask or claim a new income write",()=>{
  const f=fixture(), {planning}=f.snapshot;
  planning.financialFacts.push({...planning.financialFacts[0],factId:"avg",fieldId:"as_is_monthly_income_self",value:"26700"});
  assert.ok(!advisorGaps(planning).includes("lowMonth"));
  const read=f.result.toolResults.shift();
  read.capabilityId="financial_facts.list";
  read.dataVersion="v3";
  read.result={readOnly:true,facts:read.result.facts};
  f.result.toolResults.push(read);
  const before=structuredClone(planning);
  const answer=advisorAnswer(f);
  assert.match(answer.text,/更新後.*淡季每月收入 HKD 15,800.*交通 HKD 1,350.*緩衝/s);
  assert.doesNotMatch(answer.text,/扣除營運成本|已記錄以下/);
  assert.deepEqual(answer.receiptIds,["b","a"]);
  assert.deepEqual(planning,before);
  read.dataVersion="v2";
  assert.equal(advisorAnswer(f),null);
  read.dataVersion="v3";
  read.result.facts[0].declaredValidityPeriod={status:"expired"};
  assert.equal(advisorAnswer(f),null);
  delete read.result.facts[0].declaredValidityPeriod;
  planning.financialFacts.push({...planning.financialFacts[0],factId:"ambiguous"});
  assert.equal(advisorAnswer(f),null);
});
test("income major and minor units reconcile identically and a changed unit fails closed",()=>{
  for(const [unit,value] of [["currency_amount","15800.07"],["minor_currency_unit","1580007"]]){
    const f=fixture();
    f.text="淡季收入 HKD 15,800.07，交通 HKD 1350";
    const fact=f.snapshot.planning.financialFacts[0],ref=f.result.toolResults[0].result.facts[0];
    for(const row of [fact,ref]) Object.assign(row,{unit,value});
    const audit=auditAdvisorOperations(f);
    assert.equal(audit.observations[0].entityId,"i");
    assert.match(advisorAnswer({...f,audit}).text,/HKD 15,800\.07/);
    ref.unit=unit==="currency_amount"?"minor_currency_unit":"currency_amount";
    assert.equal(auditAdvisorOperations(f).entries[0].status,"mismatch");
    assert.equal(advisorAnswer({...f,audit}),null);
  }
});
test("read-only monthly overview cannot account for a missing actual",()=>{
  const f=fixture();
  f.text="2026 年 11 月交通實際花咗 HKD 690，預算不變。";
  f.result.toolResults=[{status:"ok",capabilityId:"cashflow.get_monthly_overview",result:{rows:[]}}];
  const audit=auditAdvisorOperations(f);
  assert.deepEqual(audit.observations.map(x=>x.status),["unmatched"]);
  assert.match(auditNotice(audit),/未能對應/);
});
test("previous receipt, currency mismatch, duplicate amount and partial omission are not proof",()=>{
  const f=fixture();
  f.before.planning.receipts.push({receiptId:"a"});
  assert.match(auditNotice(auditAdvisorOperations(f)),/第 1 筆/);
  f.text="USD 1350，HKD 1350，HKD 1350";
  assert.deepEqual(auditAdvisorOperations(f).observations.map(x=>x.status),["unmatched","ambiguous","ambiguous"]);
  assert.equal(parseAdvisorPlan('{"order":[],"next":"none","steps":["已保存"]}'),null);
});
test("read-only coverage can ask a new gap without inventing a write",()=>{
  const f=fixture();
  f.result.toolResults=[{status:"ok",capabilityId:"planning.get_coverage",dataVersion:"v3",result:{readOnly:true,revisionId:"v3"}}];
  f.result.final.text='{"order":[],"next":"reserve"}';
  assert.match(advisorAnswer(f).text,/突發開支/);
});
test("bare financial values are monitored without treating dates and percentages as amounts",()=>{
  const f=fixture();
  f.text="預算2026-11，收入 15800，交通費 1350，家用 7200，支出 20%";
  const audit=auditAdvisorOperations(f);
  assert.deepEqual(audit.observations.map(x=>x.status),["amount-correlated","amount-correlated","unmatched"]);
  assert.match(auditNotice(audit),/第 3 筆/);
});
test("same amount cannot hide a wrong direction, category, month or purpose",()=>{
  for(const text of ["收入 HKD 1350","家用 HKD 1350","交通實際 HKD 1350","2026 年 11 月交通預算 HKD 1350"]){
    const audit=auditAdvisorOperations({...fixture(),text});
    assert.equal(audit.observations[0].status,"source-conflict",text);
    assert.match(auditNotice(audit),/可能不符/);
  }
});
test("equal values with distinct explicit sources are attributable even if tool order differs",()=>{
  const f=fixture();
  f.snapshot.planning.financialFacts[0].value="1350";
  f.result.toolResults[0].result.facts[0].value="1350";
  f.result.toolResults[0].toolCallId="call-f";
  f.text="交通預算 HKD 1350、淡季收入 HKD 1350";
  const audit=auditAdvisorOperations(f);
  assert.deepEqual(audit.observations.map(o=>o.entityId),["r","i"]);
  assert.equal(audit.entries.find(e=>e.id==="i").toolCallId,"call-f");
  assert.equal(auditNotice(audit),"");
  f.text="HKD 1350、HKD 1350";
  assert.ok(auditAdvisorOperations(f).observations.every(o=>o.status==="ambiguous"));
});

test("equal salaries reconcile by explicit owner and independent receipts, never by tool order",()=>{
  const f=fixture(),p=f.snapshot.planning,data=f.result.toolResults[0].result;
  const salary={...p.financialFacts[0],fieldId:"as_is_monthly_income_self"};
  p.financialFacts=[{...salary,fieldId:"as_is_monthly_income_partner",factId:"partner"},salary];
  data.facts=structuredClone(p.financialFacts);
  const receipt={receiptId:"p",entityId:"partner"};
  p.receipts.push(receipt);
  data.receipts.push(receipt);
  f.text="本人每月收入 HKD 15,800，太太月薪 HKD 15,800";
  const before=structuredClone(f);
  const audit=auditAdvisorOperations(f);
  assert.deepEqual(audit.observations.map(o=>o.entityId),["i","partner"]);
  assert.deepEqual(f,before);
  assert.doesNotMatch(JSON.stringify(audit),/本人|太太|15800/);
  f.text="收入 HKD 15800";
  assert.equal(auditAdvisorOperations(f).observations[0].status,"ambiguous");
  p.financialFacts[0].value=data.facts[0].value="17000";
  for(const text of ["太太月薪 HKD 15800","我嘅收入 HKD 17000","家庭每月收入 HKD 15800"]){
    const mismatch=auditAdvisorOperations({...f,text});
    assert.equal(mismatch.observations[0].status,"source-conflict",text);
    assert.match(auditNotice(mismatch),/歸屬/);
  }
});
