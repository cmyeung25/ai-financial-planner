const fs=require('fs'),a=require('node:assert/strict'),read=p=>JSON.parse(fs.readFileSync(p+'.json')),dir=__dirname+'/',base=dir+'trial-Plan-',root='.test-data/astra-plan12-e4c1/trial-Plan/',manifest=read(dir+'manifest'),rows=[];
let previous;
for(let i=1;i<=12;i++){
const {z,msg,planning:p,plan,ledger}=read(base+'after'+i),ev=read(base+'events'+i),res=ev.at(-1).result,route=ev.find(x=>x.event==='execution_plan_decision').decision;
a.equal(msg.length,2*i);a.equal(msg.at(-2).content,manifest.cases[i-1].text);a.equal(msg.at(-1).content,res.final.text);a.equal(msg.at(-1).messageId,res.assistantMessageId);
a.equal(z.revision,[1,1,2,2,2,2,3,4,5,5,6,6][i-1]);a.equal(z.pending,0);
const expected=[['transport','2026-11','actual','69000','HKD']];
if(i>=3)expected.push(['household','2026-11','actual','123400','HKD']);
if(i>=8)expected.push(['transport','2026-12','budget',i===8?'145000':'155000','HKD']);
if(i>=11)expected.push(['household','2026-12','budget','480000','HKD']);
a.deepEqual(p.monthlyCashflowRecords.filter(x=>x.status==='saved').map(x=>[x.categoryId,x.month,x.recordKind,x.amountMinor,x.currency]),expected);
a.deepEqual(p.financialFacts.map(x=>[x.fieldId,x.value,x.unit,x.currency,x.status]),i>=7?[['as_is_low_season_monthly_income_self','1580000','minor_currency_unit','HKD','saved']]:[]);
if(i>=9){a.equal(p.monthlyCashflowRecords[2].status,'superseded');a.equal(p.monthlyCashflowRecords[3].supersedesRecordId,p.monthlyCashflowRecords[2].recordId)}
a.equal(p.receipts.length,z.revision+1);
for(const x of [...p.monthlyCashflowRecords,...p.financialFacts])a.equal(p.receipts.filter(r=>r.receiptId&&r.entityId===(x.factId??x.recordId)).length,1);
if(previous?.plan.revisionNumber===z.revision)a.deepEqual(p,previous.p);
previous={p,plan,msg};a.equal(ledger.usageUnknownResponses,0);a.equal(z.requests,ev.filter(x=>x.event==='provider_request_started').length);
rows.push({...z,route,selected:res.responseSafety.questionDecision,revisionId:plan.activeRevisionId,topic:res.turnOutcome?.status});
}
a.deepEqual(read(root+'northstar-v4').planning,previous.p);a.deepEqual(read(root+'northstar-conversations').conversations[0].messages,previous.msg);
const sums=['input','output','calls','requests','ms'].map(k=>[k,rows.reduce((s,x)=>s+x[k],0),rows.filter(x=>x.route==='expand').reduce((s,x)=>s+x[k],0)]);
console.log(sums);fs.writeFileSync(dir+'verified.json',JSON.stringify({sums,rows},null,2),{flag:'wx'});
