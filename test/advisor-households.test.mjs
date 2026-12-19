import test from "node:test";
import assert from "node:assert/strict";
import { interviewState, advisorGaps, advisorAnswer, parseAdvisorPlan } from "../src/platform/advisor-answer.mjs";

const income = { factId:"i", fieldId:"as_is_monthly_income_self", status:"saved", unit:"currency_amount", currency:"HKD", value:"21900" };
const cash = { factId:"c", fieldId:"as_is_cash_on_hand", status:"saved", unit:"currency_amount", currency:"HKD", value:"83700" };
function sample(financialFacts, extra = {}) {
  const planning = { financialFacts, receipts:financialFacts.map(f => ({entityId:f.factId, receiptId:"receipt-"+f.factId})), ...extra };
  const snapshot = { plan:{activeRevisionId:"v1"}, planning };
  const tool = { capabilityId:"financial_facts.list", status:"ok", dataVersion:"v1", result:{facts:structuredClone(financialFacts)} };
  function reply(next, explain=[], history=[], lead=false) {
    return advisorAnswer({snapshot, history, result:{toolResults:[tool],final:{text:JSON.stringify({order:["facts"],next,explain,lead})}}});
  }
  return {planning, reply, tool};
}
// Scripted final plans. The case text describes intent, not a model invocation.
test("自僱接單，每月收入約 HKD 21900，點樣預淡季？", () => {
  const {reply} = sample([income]);
  const answer = reply("lowMonth",["variable"],[],true);
  assert.match(answer.text,/淡旺季.*每月收入 HKD 21,900.*扣除營運成本/s);
  assert.doesNotMatch(answer.text,/月薪|已保存/);
  assert.deepEqual(answer.receiptIds,["receipt-i"]);
});
test("有按揭，月入 HKD 21900，想安排供樓", () => {
  const {planning,reply} = sample([income],{financialItems:[{currentRevisionId:"m1"}],
    financialItemRevisions:[{financialItemRevisionId:"m1",kind:"liability",category:"mortgage",status:"active"}]});
  assert.equal(advisorGaps(planning)[0],"mortgage");
  assert.match(reply("mortgage",["housing"]).text,/只計一次.*供樓要預留/s);
  planning.financialItems[0].currentRevisionId="m2";
  assert.doesNotMatch(reply("mortgage",["housing"]).text,/供樓/);
});
test("港元收入，美元現金，點樣整理？", () => {
  const {reply,tool} = sample([income,{...cash,currency:"USD"}]);
  const answer = reply("currency",["currencies"]);
  assert.match(answer.text,/HKD 21,900.*USD 83,700.*分開看.*哪種貨幣/s);
  assert.doesNotMatch(answer.text,/105,600/);
  tool.result.facts[1].currency="HKD";
  assert.equal(reply("currency"),null);
});
test("已退休，手頭現金 HKD 83700，如何安排生活費？", () => {
  const {reply} = sample([cash]);
  const answer = reply("retirement",["drawdown","liquidity"]);
  assert.match(answer.text,/83,700.*退休生活.*指定用途.*必要開支要優先/s);
  assert.doesNotMatch(answer.text,/月薪|足夠/);
  assert.equal(answer.text.match(/？/g).length,1);
});
test("已記錄家用、住屋和收入、現金，不重問開支或上一條問題", () => {
  const {reply,planning} = sample([income,cash],{monthlyCashflowRecords:["household","housing"].map(categoryId =>
    ({status:"saved",categoryId,recordKind:"budget",currency:"HKD",month:"2026-12",flowType:"expense"}))});
  const first = reply("expenses",["currencies","timing"]);
  assert.match(first.text,/貸款/);
  assert.doesNotMatch(first.text,/固定開支|換匯|預算/);
  const history = [{role:"assistant",content:first.text}];
  assert.match(reply("debts",[],history).text,/突發/);
  assert.doesNotMatch(reply("none").text,/？/);
  planning.monthlyCashflowRecords.forEach(r=>r.status="superseded");
  assert.ok(advisorGaps(planning).includes("expenses"));
});
test("拒絕在顧問說明夾入保存聲明",()=>{
  for(const extra of [{explain:["已保存"]},{lead:"已保存"},{text:"已保存"}])
    assert.equal(parseAdvisorPlan(JSON.stringify({order:["facts"],next:"none",...extra})),null);
});
test("mortgage payment requires an active mortgage even if requested by model",()=>{
  const {planning,reply}=sample([{...income,fieldId:"as_is_monthly_income_household"}]);
  assert.ok(!advisorGaps(planning).includes("mortgagePayment"));
  assert.doesNotMatch(reply("mortgagePayment",["housing"]).text,/按揭|供樓|只計一次/);
  planning.financialItems=[{currentRevisionId:"loan"}];
  planning.financialItemRevisions=[{financialItemRevisionId:"loan",kind:"liability",category:"mortgage",status:"active"}];
  const before=structuredClone(planning);
  const first=reply("mortgage",["housing"]);
  assert.deepEqual(first.questionDecision,{requested:"mortgage",eligibleAtRender:advisorGaps(planning),rendered:"mortgage"});
  assert.match(first.text,/供樓/);
  assert.match(first.text,/只計一次/);
  for(const choice of ["currency","expenses","none"])
    assert.doesNotMatch(reply(choice).text,/還按揭/);
  assert.deepEqual(planning,before);
  const history=[{role:"assistant",content:first.text}];
  const decision=reply("mortgagePayment",[],history).questionDecision;
  assert.equal(decision.requested,"mortgagePayment");
  assert.equal(decision.rendered,"expenses");
  assert.doesNotMatch(JSON.stringify(decision),/HKD|21900|按揭/);
  assert.doesNotMatch(reply("mortgagePayment",[],history).text,/還按揭/);
  planning.financialItems=[{currentRevisionId:"loan"}];
  planning.financialItemRevisions=[{financialItemRevisionId:"loan",kind:"liability",category:"mortgage",status:"active"}];
  assert.ok(!advisorGaps(planning,history).includes("mortgage"));
  planning.monthlyCashflowRecords=[{status:"saved",categoryId:"housing",flowType:"expense"}];
  assert.ok(!advisorGaps(planning).some(k=>k.startsWith("mortgage")));
});
test("repeated explanations are omitted while verified amounts and new advice remain",()=>{
  const {reply}=sample([income,{...cash,currency:"USD"}]);
  const first=reply("currency",["currencies"]);
  const second=reply("reserve",["currencies","liquidity"],[{role:"assistant",content:first.text},{role:"user",content:"日常用港元"}]);
  assert.doesNotMatch(second.text,/不同幣別|哪種貨幣/);
  assert.match(second.text,/HKD 21,900.*USD 83,700.*指定用途.*突發/s);
});

test("an intervening answer does not reset recent explanation memory",()=>{
  const {reply}=sample([income,{...cash,currency:"USD"}]);
  const first=reply("currency",["currencies"]);
  const history=[{role:"assistant",content:first.text},{role:"user",content:"日常用港元"},
    {role:"assistant",content:"想先睇邊方面？"},{role:"user",content:"儲備"}];
  const later=reply("reserve",["currencies","liquidity"],history);
  assert.doesNotMatch(later.text,/不同幣別|哪種貨幣/);
  assert.match(later.text,/HKD 21,900.*USD 83,700.*指定用途/s);
});

test("a single-call follow-up respects an unanswered or deferred cash topic",()=>{
  const {planning}=sample([income]);
  const result={executionPlanCompleted:true,planModelCalls:1,planAdvice:"none",
    final:{text:JSON.stringify({order:[],next:"reserve"})},
    toolResults:[{capabilityId:"financial_facts.prepare_batch",dataVersion:"v1",status:"ok",
      result:{status:"ok",facts:[income],receipts:planning.receipts}}]};
  const render=opts=>advisorAnswer({result,snapshot:{plan:{activeRevisionId:"v1"},planning},...opts}).questionDecision.rendered;
  assert.equal(render({}),"reserve");
  assert.equal(render({deferred:["cash"]}),"none");
  assert.equal(render({history:[{role:"assistant",content:"目前有多少現金或存款可以隨時動用？"}]}),"none");
});

test("asked, answered, deferred and historical conflicts stay distinct across a seasonal disclosure",()=>{
  const history=[{role:"assistant",content:"每月通常有多少收入可用作家庭開支？",expenseConflict:true,deferredGaps:["cash"]}];
  const planning={financialFacts:[{...income,fieldId:"as_is_low_season_monthly_income_self"}]};
  const memory=interviewState(planning,history);
  assert.deepEqual(memory.asked,["incomeFlow"]);
  assert.deepEqual(memory.answered,["lowMonth"]);
  assert.deepEqual(memory.deferred,["cash","reserve"]);
  assert.equal(memory.recentExpenseConflicts,1);
  assert.ok(advisorGaps(planning,history).includes("normalMonth"));
  planning.financialFacts.push(income);
  assert.ok(!advisorGaps(planning,history).includes("normalMonth"));
  assert.ok(interviewState(planning,history).answered.includes("normalMonth"));
});

test("conditional advice requires matching evidence, no figures, no hidden assertions, no repeat",()=>{
  const lean={...income,fieldId:"as_is_low_season_monthly_income_self",cadence:"monthly"};
  const render=(guide,f=lean,history=[])=>{
    const {planning,tool}=sample([f]);
    return advisorAnswer({history,snapshot:{plan:{activeRevisionId:"v1"},planning},
      result:{executionPlanCompleted:true,planAdvice:"seasonal",toolResults:[tool],
      final:{text:JSON.stringify({order:["facts"],guide,explain:["timing"],steps:["buffer"],next:"debts",
        ask:"每月還款額大約幾多？",why:"想了解淡季的現金流"})}}});
  };
  const good="如果淡季收入不足以支付必要開支，可以先檢視可延後的開支，再估算每月要動用多少儲備。";
  const reply=render(good);
  assert.equal(reply.authoredGuide,"conditional");
  assert.ok(reply.text.includes(good));
  assert.match(reply.text,/想了解淡季的現金流，每月還款額大約幾多？/);
  assert.doesNotMatch(reply.text,/預算是預先/);
  assert.equal(render(good,income).authoredGuide,undefined);
  assert.equal(render(good,lean,[{role:"assistant",content:reply.text}]).authoredGuide,undefined);
  assert.equal(render("若旺季有結餘，不妨撥出部分結餘作為淡季儲備。").authoredGuide,"conditional");
  for(const bad of [good.slice(2),good+"已保存。",good.replace("必要開支","HKD 800"),good.replace("先檢視","已記錄"),good.replace("淡季","退休後固定")]){
    assert.equal(render(bad).authoredGuide,undefined);
    assert.ok(!render(bad).text.includes(bad));
  }
});

test("model analysis is bounded by intent, topic evidence and verified receipts",()=>{
  const {planning,tool}=sample([{...income,fieldId:"as_is_low_season_monthly_income_self",cadence:"monthly"}]);
  const render=(analysis,intent="seasonal",p=planning)=>advisorAnswer({snapshot:{plan:{activeRevisionId:"v1"},planning:p},
    result:{executionPlanCompleted:true,planAdvice:intent,toolResults:[tool],final:{text:JSON.stringify({order:["facts"],next:"none",analysis})}}});
  const original="先比較淡季收入和每月固定開支。若收入不足，可以把可延後的支出分開，再估算需要多少儲備。";
  assert.equal(render(original).authoredGuide,"analysis");
  assert.equal(render(original).analysisDisposition,"displayed");
  assert.equal(render(undefined).analysisDisposition,"missing_or_invalid_field");
  assert.equal(render(original+"已保存。").analysisDisposition,"outside_contract");
  assert.equal(render(original+"已保存。").text.includes("已保存"),false);
  assert.ok(render(original).text.includes(original));
  assert.equal(render(original,"retirement").authoredGuide,undefined);
  assert.equal(render(original,"seasonal",{...planning,receipts:[]}),null);
  for(const unsafe of ["已保存。","先記錄現金。","可以預留三萬元。","先檢視交通費。","先預留HKD 300。","可以先比較收入，現金不足。","可以先整理收入。\n已更新。"]){
    const reply=render(original+unsafe);
    assert.equal(reply.authoredGuide,undefined);
    assert.ok(!reply.text.includes(unsafe));
  }
});
