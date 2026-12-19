import test from "node:test";
import assert from "node:assert/strict";
import { advisorAnswer, parseAdvisorPlan } from "../src/platform/advisor-answer.mjs";
import { buildMonthlyCashflowOverview } from "../src/domain/monthly-cashflow-planning.mjs";

test("mixed expense and housing advice preserves the verified update and safe authored clauses",()=>{
  const plan={order:["actual","funds","income"],next:"none",guide:"不妨先列出首期和買樓雜費，再檢視交通費。"};
  const render=guide=>advisorAnswer({snapshot,result:{...result,final:{text:JSON.stringify({...plan,guide})}}}).text;
  const reply=render(plan.guide);
  assert.ok(reply.includes(plan.guide));
  assert.match(reply,/1,850.*首期資金來源.*糧單/s);
  for(const unsafe of ["已保存全部。","先列出首期，已保存全部。","可以先整理每月收入。","檢視手頭現金。","預留HKD 690。","先列出首期。\n已保存。","整理首期\u200b。"]){
    const text=render(unsafe);
    assert.ok(!text.includes(unsafe));
    assert.match(text,/1,850.*首期資金來源/s);
  }
});

test("pending clarification appears exactly once after mixed general guidance",()=>{
  const question="交通費是預算還是實際？";
  const reply=advisorAnswer({snapshot:{plan:{},planning:{pendingMonthlyCashflowCaptures:[{captureId:"p",status:"pending"}]}},
    questions:[question],outcome:{status:"pending-captured",readbackVerified:true,items:[{captureId:"p",status:"pending-captured"}]},
    result:{toolResults:[{status:"ok",result:{}}],final:{text:'{"order":["funds"],"next":"debts"}'}}});
  assert.match(reply.text,/未計入收支.*首期資金來源.*交通費是預算還是實際？$/s);
  assert.equal(reply.text.split("？").length,2);
});

const snapshot = { plan: { activeRevisionId: "v" }, planning: {
  monthlyCashflowRecords: [{ recordId: "r", status: "saved", recordKind: "budget", month: "2026-12",
    amountMinor: "185000", currency: "HKD", flowType: "expense", categoryId: "transport" }],
  receipts: [{ entityId: "r", receiptId: "receipt" }]
} };
const result = { final: { text: "已保存一百筆" }, toolResults: [{ capabilityId: "cashflow.record_monthly_budget_batch",
  dataVersion: "v", status: "ok", result: { status: "unchanged", unchangedCount: 1, unchangedIds: ["r"], month: "2026-12" } }] };
test("unchanged uses receipted current amount without model claims", () => {
  const reply = advisorAnswer({ result, snapshot });
  assert.match(reply.text, /1,850/);
  assert.doesNotMatch(reply.text, /已保存/);
  assert.equal(advisorAnswer({ result, snapshot: { ...snapshot, plan: { activeRevisionId: "new" } } }), null);
  assert.equal(advisorAnswer({ result, snapshot: { ...snapshot, planning: { ...snapshot.planning, receipts: [] } } }), null);
  assert.equal(advisorAnswer({ result: { ...result, providerIncomplete: true }, snapshot }), null);
});
test("no tool reply admits only typed document guidance without arbitrary claims", () => {
  const reply = text => advisorAnswer({ result: { final: { text }, toolResults: [] }, snapshot });
  assert.equal(reply("已經記錄"), null);
  assert.equal(parseAdvisorPlan('{"order":["facts"],"next":"none","text":"已保存"}'), null);
  assert.equal(reply('{"order":["facts"],"next":"none"}'), null);
  assert.match(reply('{"order":["income"],"next":"none"}').text, /糧單/);
});

test("advisor compares an effective budget using platform arithmetic, not a supplied difference",()=>{
  const budget={...snapshot.planning.monthlyCashflowRecords[0],month:"2026-10"};
  const actual={...budget,recordId:"a",month:"2026-11",recordKind:"actual",amountMinor:"181055"};
  const planning={monthlyCashflowRecords:[budget,actual],receipts:[...snapshot.planning.receipts,{entityId:"a",receiptId:"actual"}]};
  function render(month="2026-11",tamper=false){
    const overview=buildMonthlyCashflowOverview(planning.monthlyCashflowRecords,month,"v");
    const transport=overview.rows.find(r=>r.categoryId==="transport");
    transport.varianceMinor="999999";
    if(tamper) transport.actual.month="2026-10";
    return advisorAnswer({snapshot:{plan:snapshot.plan,planning},result:{
      final:{text:JSON.stringify({order:["variance","actual","budget"],next:"none"})},
      toolResults:[{capabilityId:"cashflow.get_monthly_overview",dataVersion:"v",status:"ok",result:overview}]
    }});
  }
  const reply=render();
  assert.match(reply.text,/^2026-11 比較｜交通 比預算少花 HKD 39.45/);
  assert.deepEqual(reply.comparisons[0].recordIds,["r","a"]);
  assert.equal(reply.comparisons[0].varianceMinor,"-3945");
  assert.equal(render("2026-11",true),null);
  assert.match(render("2026-10").text,/尚未有同月實際金額/);
  actual.currency="USD";
  assert.match(render().text,/幣別不同，未計算差額/);
  actual.currency="HKD";
  actual.amountMinor="185000";
  assert.match(render().text,/與預算相同/);
  actual.amountMinor="190000";
  assert.match(render().text,/多花 HKD 50/);
  planning.receipts.pop();
  assert.equal(render(),null);
});
