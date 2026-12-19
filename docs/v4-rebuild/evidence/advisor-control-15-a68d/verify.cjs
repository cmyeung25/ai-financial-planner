const fs=require("fs"),read=p=>JSON.parse(fs.readFileSync(p+".json")),dir=__dirname+"/",base=dir+"trial-Plan-",root=".test-data/advisor-control-15-a68d/.test-data/trial-Plan/",m=read(dir+"manifest"),old=read("docs/v4-rebuild/evidence/astra-qualitative15-20261216-4eb6/verified").rows,rows=[],assert=require("node:assert/strict");
let prev;
for(let i=1;i<=m.cases.length;i++){
const {z,msg,planning:p,plan,ledger}=read(base+"after"+i),ev=read(base+"events"+i),res=ev.at(-1).result??{final:{text:ev.at(-1).message},assistantMessageId:ev.at(-1).assistantMessageId,responseSafety:{}},selection=ev.find(x=>x.event==="execution_plan_decision"),issues=z.terminal==="completed"?[]:["failed"];
const check=(name,actual,expected)=>{try{assert.deepEqual(actual,expected)}catch{issues.push(name)}};
if(i<=15)check("same prompt",m.cases[i-1].text,read("docs/v4-rebuild/evidence/astra-qualitative15-20261216-4eb6/manifest").cases[i-1].text);
check("messages",[msg.length,msg.at(-2).content,msg.at(-1).content,msg.at(-1).messageId],[2*i,m.cases[i-1].text,res.final.text,res.assistantMessageId]);
check("revision",z.revision,[1,1,2,2,2,2,3,4,5,5,6,6,6,8,8][i-1]);check("pending",z.pending,0);
const expected=[["transport","2026-11","actual","69000","HKD"]];
if(i>=3)expected.push(["household","2026-11","actual","123400","HKD"]);
if(i>=8)expected.push(["transport","2026-12","budget",i===8?"145000":"155000","HKD"]);
if(i>=11)expected.push(["household","2026-12","budget","480000","HKD"]);
if(i>=14)expected.push(["childcare","2026-12","budget","320000","HKD"]);
check("cashflow",p.monthlyCashflowRecords.filter(x=>x.status==="saved").map(x=>[x.categoryId,x.month,x.recordKind,x.amountMinor,x.currency]).sort(),expected.sort());
const facts=i>=7?[["as_is_low_season_monthly_income_self","1580000","minor_currency_unit","HKD","saved","monthly"]]:[];
if(i>=14)for(const [key,value] of [["monthly_income_self","23700"],["monthly_income_partner","18100"],["cash_on_hand","84700"]])facts.push(["as_is_"+key,value,"currency_amount","HKD","saved",key==="cash_on_hand"?null:"monthly"]);
check("facts",p.financialFacts.map(x=>[x.fieldId,x.value,x.unit,x.currency,x.status,x.cadence]).sort(),facts.sort());
if(i>=9)check("supersede",[p.monthlyCashflowRecords[2]?.status,p.monthlyCashflowRecords[3]?.supersedesRecordId],["superseded",p.monthlyCashflowRecords[2]?.recordId]);
check("receipt count",p.receipts.length,[2,2,3,3,3,3,4,5,6,6,7,7,7,11,11][i-1]);
for(const x of [...p.monthlyCashflowRecords,...p.financialFacts])check("receipt link",p.receipts.filter(r=>r.receiptId&&r.entityId===(x.factId??x.recordId)).length,1);
if([2,4,5,6,10,12,13,15].includes(i))check("unchanged",p,prev.p);
prev={p,plan,msg};check("usage",z.calls,ev.filter(x=>x.event==="model_usage"&&x.usage.status==="available").length);
rows.push({...z,conditional:ev.some(x=>x.event==="execution_plan_conditional_question"),direct:ev.find(x=>x.event==="execution_plan_direct_answer")?.advice,fast:ev.some(x=>x.event==="execution_plan_receipt_only"),issues,route:selection?.expansion??selection?.decision??"direct",guide:res.responseSafety.authoredGuide,selected:res.responseSafety.questionDecision,revisionId:plan.activeRevisionId,topic:res.turnOutcome?.status,source:res.responseSafety.source,repair:ev.filter(x=>x.event==="provider_request_started"&&x.repairAttempt).length,planned:selection?.capabilityIds});
}
assert.deepEqual(read(root+"northstar-v4").planning,prev.p);assert.deepEqual(read(root+"northstar-conversations").conversations[0].messages,prev.msg);
function sum(list){return Object.fromEntries(["input","output","calls","ms"].map(k=>[k,list.reduce((s,x)=>s+x[k],0)]))}
const sums=[old,rows].map(sum);
console.log(sums);for(const x of rows)console.log(x.i,x.route,x.issues,x.source,x.topic,x.selected?.requested,x.selected?.rendered,x.selected?.customQuestionUsed,x.repair);
fs.writeFileSync(dir+"verified.json",JSON.stringify({sums,rows},null,2),{flag:"wx"});
