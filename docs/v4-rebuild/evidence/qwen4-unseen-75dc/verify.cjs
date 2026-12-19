const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),root=__dirname;
const read=p=>JSON.parse(fs.readFileSync(p+".json","utf8")),profiles=read(root+"/manifest").profiles;
const plans=new Set(),convos=new Set(),rows=[];
for(const id of Object.keys(profiles)){
 const p=root+"/"+id+"/trial-Plan-",before=read(p+"initial"),db=".test-data/qwen-unseen-75dc-"+id+"-Plan/";
 assert.ok(before.empty&&before.consent&&before.h.servedFingerprint===before.fingerprint&&before.h.advisorAutonomyV7&&before.effort==="low"&&before.model==="qwen4");
 plans.add(fs.realpathSync(db));assert.equal(read(db+'northstar-conversations').activeConversationId,before.conversation);convos.add(before.conversation);
 let prior=[],seen=[],last;
 for(let i=1;i<=6;i++){
  const turn=read(p+"turn"+i),x=read(p+"after"+i),{planning:q,z,msg,plan}=x,e=read(p+"events"+i),end=e.at(-1);
  assert.equal(plan.planId,before.plan);
  assert.ok(z.same&&end.result.responseSafety.persistenceStatus==="verified"&&msg.length===i*2&&msg.at(-2).content===turn.text&&msg.at(-1).content===z.reply&&msg.at(-1).messageId===end.result.assistantMessageId);
  assert.equal(z.terminal,"completed");
  const facts=q.financialFacts.filter(r=>r.status==="saved").map(r=>{
   const k=({as_is_monthly_income_self:"self",as_is_monthly_income_partner:"partner",as_is_low_season_monthly_income_self:"lean",as_is_cash_on_hand:"cash"})[r.fieldId]??r.fieldId;
   return [r.factId,[k,r.unit==="minor_currency_unit"?Number(r.value)/100:r.value,r.currency].join(":"),r.cadence,r.unit]});
  const budget=q.monthlyCashflowRecords.filter(r=>r.status==="saved").map(r=>[r.recordId,[r.categoryId,r.amountMinor/100,r.currency].join(":"),r.month,r.recordKind]);
  const all=[...facts,...budget];
  for(const [key] of all)assert.equal(q.receipts.filter(r=>r.entityId===key&&r.receiptId).length,1);
  const added=all.filter(([k])=>!prior.some(([o])=>o===k));
  const stored=added.filter(([,key,c,u])=>turn.expected.includes(key)&&(u==="budget"?c==="2026-12":key.startsWith("cash:")?c===null:c==="monthly")).map(x=>x[1]);
  const missing=turn.expected.filter(x=>!stored.includes(x)),extra=added.filter(x=>!stored.includes(x[1]));
  const tools=end.result.toolResults.map(t=>[t.capabilityId,t.result.status,t.result.message]);
  const unexpected=Object.entries(q).filter(([k,v])=>Array.isArray(v)&&v.length&&!["financialFacts","receipts","reviewSessions","monthlyCashflowRecords"].includes(k)).map(([k,v])=>[k,v.length]);
  const lost=prior.filter(([k])=>!all.some(([o])=>o===k));
  rows.push({id,...turn,...z,stored,missing,extra,lost,unexpected,tools,added,receipts:q.receipts.length,source:end.result.responseSafety?.source,disposition:end.result.responseSafety?.analysisDisposition,route:e.find(a=>a.event==="execution_plan_decision")?.decision});
  prior=all;last=x;
 }
 assert.deepEqual(read(db+"northstar-v4").planning,last.planning);
 assert.deepEqual(read(db+"northstar-conversations").conversations[0].messages,last.msg);
}
assert.equal(plans.size,5);assert.equal(convos.size,5);
for(const x of rows)console.log(x.id,x.i,x.kind,x.stored.join(),x.missing.join(),JSON.stringify([...x.extra,...x.lost,...x.unexpected]),x.tools.map(t=>t[1]).join(),x.disposition);
fs.writeFileSync(root+"/verified.json",JSON.stringify(rows,null,2),{flag:"wx"});
