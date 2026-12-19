import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createAdvisorRuntime} from "../src/advisor/runtime.mjs";
import {applyExecutionPlanDefaults,completionFromPlan,executionPlanEnabled,planContract,compactEvidence} from "../src/advisor/execution-plan.mjs";
import {createLocalStore} from "../src/persistence/local-store.mjs";
import {createCapabilityCatalog} from "../src/platform/capabilities.mjs";
import {advisorAnswer,interviewMemory} from "../src/platform/advisor-answer.mjs";
import {auditAdvisorOperations} from "../src/platform/advisor-operation-audit.mjs";
import {previousCalendarMonth} from "../src/domain/monthly-cashflow-planning.mjs";

const settings={NORTHSTAR_EXECUTION_PLAN_V1:"1",NORTHSTAR_HARNESS_MINIMAL_CONTEXT:"1",
  NORTHSTAR_HARNESS_RELIABILITY_V1:"1",NORTHSTAR_COMPACT_ADVISOR:"1",NORTHSTAR_ADVISOR_ANSWER:"1",
  NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2:"1",NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE:"shadow",
  NORTHSTAR_G03_A1_REPLY_CONTRACT:"strict",NORTHSTAR_SKILL_HARNESS_V1:"0",NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1:"0"};
const month=previousCalendarMonth(new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Hong_Kong",year:"numeric",month:"2-digit"}).format(new Date()));
const text="上月交通實際 HKD 690";
const write={tool:"cashflow.record_monthly_actual",input:{month,sourceExcerpt:text,categoryId:"transport"}};
const read={tool:"financial_facts.list",input:{}};
const review={tool:"cashflow.get_monthly_overview",input:{month}};
const submit=steps=>({type:"tool_call",name:"advisor_execute_plan",arguments:{steps}});

test("scope expansion hides unrelated writes even if the model requests one",async t=>{
  Object.assign(process.env,settings);
  const dir=await mkdtemp(path.join(tmpdir(),"ns-scope-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await createLocalStore(dir),conversationId="conversation-compact-scope";
  const catalog=createCapabilityCatalog({store,getActiveConversationId:()=>conversationId});
  const calls=[];
  const runtime=createAdvisorRuntime({catalog,model:{providerMode:"synthetic-scripted-test",async complete({tools}){
    calls.push(tools.map(t=>t.function.name));
    if(calls.length===1)return {type:"tool_call",name:"advisor_expand_tools",arguments:{reason:"scope"}};
    return {type:"tool_call",name:write.tool,arguments:write.input};
  }}});
  const result=await runtime.startIntent(text,{planId:"plan-local-default",dataVersionBefore:null,history:[],
    messageId:"message-scope",conversationId,currentUserText:text});
  assert.equal(calls.length,2);
  assert.ok(calls[1].length<=7 && calls[1].includes("cashflow_resolve_expense_purpose_scope"));
  assert.ok(!calls[1].includes("cashflow_record_monthly_actual"));
  assert.equal(result.toolResults.length,0);
  assert.equal((await store.getSnapshot()).plan.revisionNumber,0);
});

test("two batches preflight together, then a concurrent edit blocks the second write and preserves the first",async t=>{
  Object.assign(process.env,settings);
  const dir=await mkdtemp(path.join(tmpdir(),"ns-two-batches-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await createLocalStore(dir),conversationId="conversation-batches",planId="plan-local-default";
  const base=createCapabilityCatalog({store,getActiveConversationId:()=>conversationId});
  const before=await store.getSnapshot();
  const batch={tool:"financial_facts.prepare_batch",input:{facts:[{fieldId:"as_is_monthly_income_self",sourceExcerpt:"我每月收入 HKD 23400"}]}};
  const budget={tool:"cashflow.record_monthly_budget_batch",input:{entries:[{sourceExcerpt:"每月交通預算 HKD 710",categoryId:"transport"}]}};
  const s="我每月收入 HKD 23400，每月交通預算 HKD 710";
  const context={planId,conversationId,messageId:"message-mixed",currentUserText:s,dataVersionBefore:null,history:[]};
  let calls=0;
  const catalog={...base,async execute(id,args,ctx){
    if(id===budget.tool){
      assert.equal(ctx.planStartRevision,(await store.getSnapshot()).plan.activeRevisionId);
      await base.execute(write.tool,write.input,{...context,currentUserText:text,runId:"run-concurrent",messageId:"message-other"});
    }
    return base.execute(id,args,ctx);
  }};
  const runtime=createAdvisorRuntime({catalog,model:{providerMode:"synthetic-scripted-test",async complete({phase,tools,planInterrupted}){
    if(phase==="execution_plan")return submit([batch,budget,read]);
    assert.deepEqual(tools,[]);
    assert.equal(planInterrupted,true);
    calls++;
    return {type:"final",message:"收入及所有預算已經全部保存。"};
  }}});
  budget.input.entries[0].categoryId="household";
  await runtime.startIntent(s,context);
  assert.equal((await store.getSnapshot()).plan.revisionNumber,0);
  budget.input.entries[0].categoryId="transport";
  const result=await runtime.startIntent(s,context);
  assert.equal(calls,1);
  assert.deepEqual(result.toolResults.map(t=>t.status),["ok","conflict"]);
  const snapshot=await store.getSnapshot();
  assert.equal(snapshot.planning.monthlyCashflowRecords.length,1);
  assert.equal(snapshot.planning.monthlyCashflowRecords[0].recordKind,"actual");
  assert.equal(snapshot.planning.financialFacts[0].value,"23400");
  const audit=auditAdvisorOperations({text:s,messageId:context.messageId,before,snapshot,result});
  const response=advisorAnswer({snapshot,result,audit});
  assert.match(response.text,/已記錄你的每月收入.*預算未能保存/);
  assert.doesNotMatch(response.text,/全部保存/);
  snapshot.planning.receipts=[];
  assert.equal(advisorAnswer({snapshot,result,audit}),null);
});

test("compact income and cash declarations bind exact clauses, use receipts and reject missing amounts or stale batches",async t=>{
  Object.assign(process.env,settings);
  const dir=await mkdtemp(path.join(tmpdir(),"ns-plan-facts-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await createLocalStore(dir),conversationId="conversation-plan-facts";
  const catalog=createCapabilityCatalog({store,getActiveConversationId:()=>conversationId,getCandidate:()=>null,
    getScenarioCandidate:()=>null,getActualCandidate:()=>null,listConversationIds:async()=>[conversationId]});
  const items=[{fieldId:"as_is_monthly_income_self",sourceExcerpt:"我每月收入 HKD 23700"},
    {fieldId:"as_is_monthly_income_partner",sourceExcerpt:"太太每月收入 HKD 18100"},
    {fieldId:"as_is_cash_on_hand",sourceExcerpt:"手頭現金 HKD 84700"}];
  const batch={tool:"financial_facts.prepare_batch",input:{facts:items}};
  const budget={tool:"cashflow.record_monthly_budget_batch",input:{entries:[{sourceExcerpt:"每月交通預算 HKD 710",categoryId:"transport"}]}};
  const contract=planContract([batch.tool,budget.tool,write.tool],10);
  assert.equal(contract.parse(submit([batch,budget])).length,2);
  assert.equal(contract.parse(submit([budget,batch])),null);
  assert.equal(contract.parse(submit([budget,write])),null);
  assert.equal(contract.parse(submit([{...batch,input:{facts:[{...items[0],sourceExcerpt:"我每月開支 HKD 23700"}]}}])),null);
  let n=0;
  const run=(s,step=batch,dataVersionBefore=null)=>{
    n++;
    return createAdvisorRuntime({catalog,model:{providerMode:"synthetic-scripted-test",async complete({phase}){
      return phase==="execution_plan"?submit([step,read]):{type:"final",message:'{"order":["facts"],"next":"none"}'};
    }}}).startIntent(s,{conversationId,currentUserText:s,dataVersionBefore,planId:"plan-local-default",
      messageId:"message-"+n,runId:"run-"+n,history:[]});
  };
  const message=items.map(f=>f.sourceExcerpt).join("，");
  for(const s of ["不要保存，"+message,message+"，每月租金 HKD 7600","假設，"+message,"只係引用「"+message+"」"]){
    assert.notEqual((await run(s)).toolResults[0]?.status,"ok");
    assert.equal((await store.getSnapshot()).planning.financialFacts.length,0);
  }
  for(const s of ["上月，每月交通預算 HKD 710","不要記錄，每月交通預算 HKD 710","每月交通預算 HKD 710，家用 HKD 1300"]){
    assert.notEqual((await run(s,budget)).toolResults[0]?.status,"ok");
    assert.equal((await store.getSnapshot()).planning.monthlyCashflowRecords.length,0);
  }
  const result=await run(message);
  assert.equal(result.planModelCalls,2,JSON.stringify(result.toolResults));
  const saved=await store.getSnapshot();
  assert.deepEqual(saved.planning.financialFacts.map(f=>[f.fieldId,f.value,f.currency]),items.map((f,i)=>[f.fieldId,["23700","18100","84700"][i],"HKD"]));
  for(const f of saved.planning.financialFacts) assert.ok(saved.planning.receipts.some(r=>r.entityId===f.factId));
  for(const [s,step] of [[message,batch],[budget.input.entries[0].sourceExcerpt,budget]]){
    assert.equal((await run(s,step)).toolResults[0].result.status,"conflict");
  }
  const repeat=await run(message,batch,saved.plan.activeRevisionId);
  assert.equal(repeat.planModelCalls,2);
  assert.equal(repeat.toolResults[0].result.unchangedFacts.length,3);
  const replay=await store.getSnapshot();
  assert.equal(replay.plan.activeRevisionId,saved.plan.activeRevisionId);
  assert.equal(replay.planning.financialFacts.length,3);
  const clause="交通預算改做每月 HKD 1550";
  const correction="更正，"+clause;
  const revise={tool:budget.tool,input:{entries:[{categoryId:"transport",sourceExcerpt:correction}]}};
  const messageWithQuestion=correction+"，淡季安排有咩要留意？";
  assert.equal(contract.parse(submit([revise]),messageWithQuestion)[0].arguments.entries[0].sourceExcerpt,clause);
  const correct=async (s,version)=>createAdvisorRuntime({catalog,model:{providerMode:"synthetic-scripted-test",
    async complete({phase}){return phase==="execution_plan"?submit([revise]):{type:"final",message:'{"order":["budget"],"next":"none"}'};}
  }}).startIntent(s,{conversationId,currentUserText:s,dataVersionBefore:version,planId:"plan-local-default",
    messageId:"message-"+(++n),runId:"run-"+n,history:[]});
  const priorBudget=await run(budget.input.entries[0].sourceExcerpt,budget,saved.plan.activeRevisionId);
  assert.equal(priorBudget.toolResults[0].status,"ok");
  const version=(await store.getSnapshot()).plan.activeRevisionId;
  for (const invalid of [correction+"？",correction+"，不要記錄",correction+"，另有 HKD 700","引用「"+correction+"」"])
    assert.notEqual((await correct(invalid,version)).toolResults[0]?.status,"ok");
  assert.equal((await correct(messageWithQuestion,version)).toolResults[0].status,"ok");
  assert.deepEqual((await store.getSnapshot()).planning.monthlyCashflowRecords.filter(r=>r.status==="saved").map(r=>r.amountMinor),["155000"]);
  const follow={next:"debts",ask:"每月還款大約幾多？",why:"方便了解每月收支"};
  const queue={sent:1,steps:[{name:batch.tool,arguments:{facts:result.toolResults[0].result.facts}}],afterSave:follow,advice:"none"};
  const finish=(r)=>completionFromPlan(queue,r.toolResults.slice(0,1));
  assert.equal(JSON.parse(finish(repeat)).next,"none");
  const render=(plan,options={})=>advisorAnswer({snapshot:saved,result:{...result,executionPlanCompleted:true,
    final:{text:JSON.stringify(plan)},toolResults:result.toolResults.slice(0,1)},...options});
  const proposed=JSON.parse(finish(result));
  assert.equal(proposed.next,"debts");
  const answer=render(proposed);
  assert.match(answer.text,/每月還款大約幾多？/);
  assert.doesNotMatch(render(proposed,{history:[{role:"assistant",content:answer.text}]}).text,/？/);
  assert.doesNotMatch(render(proposed,{deferred:["debts"]}).text,/？/);
  assert.doesNotMatch(render({...proposed,next:"cash"}).text,/？/);
  assert.doesNotMatch(render({...proposed,ask:"已保存五筆？"}).text,/五筆/);
  assert.equal(render(proposed,{snapshot:{...saved,planning:{...saved.planning,receipts:[]}}}),null);
});

test("execution plan opt in, strict allowlist and full prevalidation",()=>{
  assert.ok(executionPlanEnabled(settings));
  for(const [key,value] of Object.entries({NORTHSTAR_EXECUTION_PLAN_V1:"true",NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1:"1",
    NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE:"enforce",NORTHSTAR_HARNESS_MINIMAL_CONTEXT:"0"}))
    assert.equal(executionPlanEnabled({...settings,[key]:value}),false);
  const authorized=[write.tool,read.tool,review.tool];
  const contract=planContract(authorized,3);
  for(const steps of [[],[read,write],[write,write],[write,{...read,input:{sql:"x"}}],[write,{...review,input:{month:"bad"}}],
    [write,{tool:"plan.delete",input:{}}]]) assert.equal(contract.parse(submit(steps)),null);
  assert.equal(planContract(authorized,1).parse(submit([write,read])),null);
  assert.equal(planContract([read.tool],3).parse(submit([write])),null);
  assert.equal(contract.parse({name:"advisor_expand_tools",arguments:{}}),"expand");
  assert.equal(contract.parse({name:"advisor_expand_tools",arguments:{steps:[write]}}),null);
});

test("compact evidence omits private source, marks truncation and retains currency units",()=>{
  const facts=Array.from({length:13},()=>({fieldId:"as_is_cash_on_hand",value:"78900",unit:"minor_currency_unit",
    currency:"HKD",sourceExcerpt:"private",factId:"hidden"}));
  const input=[{name:"financial_facts_list",value:{status:"ok",result:{facts,factCount:13}}}];
  const [out]=compactEvidence(input);
  assert.equal(out.value.result.facts.length,12);
  assert.equal(out.value.result.truncated,true);
  assert.equal(out.value.result.facts[0].unit,"minor_currency_unit");
  assert.doesNotMatch(JSON.stringify(out),/private|hidden/);
  assert.equal(facts.length,13);
});

test("runtime stops before invalid tail, quoted write, stale revision, failed read and second write",async t=>{
  Object.assign(process.env,settings);
  const dir=await mkdtemp(path.join(tmpdir(),"ns-plan-spike-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await createLocalStore(dir);
  const conversationId="conversation-synthetic";
  const catalog=createCapabilityCatalog({store,getActiveConversationId:()=>conversationId,getCandidate:()=>null,
    getScenarioCandidate:()=>null,getActualCandidate:()=>null,listConversationIds:async()=>[conversationId]});
  let n=0;
  async function run(currentUserText,proposal,version=null,fail=false){
    n++;
    const runtime=createAdvisorRuntime({catalog:fail?{...catalog,async execute(id,...args){
      if(id===read.tool) return {status:"invalid",result:{type:"capability-error",status:"invalid"}};
      return catalog.execute(id,...args);
    }}:catalog,model:{providerMode:"synthetic-scripted-test",async complete({phase}){
      assert.ok(["execution_plan","advisor_evidence"].includes(phase));
      return proposal;
    }}});
    return runtime.startIntent(currentUserText,{conversationId,currentUserText,dataVersionBefore:version,
      planId:"plan-local-default",messageId:"message-"+n,runId:"run-"+n,history:[]});
  }
  assert.equal((await run(text,submit([write,{...read,input:{unexpected:true}}]))).toolResults.length,0);
  assert.equal((await run(text,{type:"tool_call",name:write.tool,arguments:write.input})).toolResults.length,0);
  for(const [message,version] of [["只係引用「"+text+"」，唔好記錄",null],[text,"rev-stale"]]){
    const out=await run(message,submit([write,read]),version);
    assert.equal(out.toolResults.length,1);
    assert.notEqual(out.toolResults[0].status,"ok");
    assert.equal((await store.getSnapshot()).planning.monthlyCashflowRecords.length,0);
  }
  const partial=await run(text,submit([write,read,review]),null,true);
  assert.deepEqual(partial.toolResults.map(r=>r.capabilityId),[write.tool,read.tool]);
  const snapshot=await store.getSnapshot();
  assert.equal(snapshot.planning.monthlyCashflowRecords.length,1);
  assert.equal(partial.toolResults[0].result.receipts[0].entityId,snapshot.planning.monthlyCashflowRecords[0].recordId);
  const proposal=submit([write]);
  proposal.arguments.receiptOnly=true;
  const replay=await run(text,proposal,snapshot.plan.activeRevisionId);
  assert.equal(replay.planModelCalls,1);
  assert.equal(replay.executionPlanCompleted,true);
  const {buildVerifiedExpenseTurnOutcome}=await import("../src/platform/verified-turn-outcome.mjs");
  const verify=getRevision=>buildVerifiedExpenseTurnOutcome({toolResults:replay.toolResults,snapshot,
    planId:snapshot.plan.planId,conversationId,getRevision});
  const outcome=await verify(id=>store.getRevision(id));
  assert.equal(outcome.status,"unchanged",JSON.stringify(outcome));
  assert.equal(outcome.counts.unchanged,1);
  assert.equal(outcome.items[0].receiptId,partial.toolResults[0].result.receipts[0].receiptId);
  assert.equal((await verify(()=>null)).status,"unresolved");
  const blocked=await run(text,submit([read]),snapshot.plan.activeRevisionId);
  assert.deepEqual(blocked.toolResults.map(r=>r.capabilityId),[read.tool]);
  assert.equal((await store.getSnapshot()).plan.activeRevisionId,snapshot.plan.activeRevisionId);
});

test("ChatGPT default preserves explicit harness choices",()=>{
  const env={NORTHSTAR_ADVISOR_PROVIDER:"chatgpt-plan"};
  for(const extra of [{NORTHSTAR_EXECUTION_PLAN_V1:"0"},{NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1:"1"},{NORTHSTAR_ADVISOR_PROVIDER:"local"}]){
    const profile={...env,...extra};
    applyExecutionPlanDefaults(profile);
    assert.deepEqual(profile,{...env,...extra});
  }
  applyExecutionPlanDefaults(env);
  assert.ok(executionPlanEnabled(env));
});
test("single-call comparison requires successful matching month, tool and complete queue",()=>{
  const q={steps:[{name:review.tool,arguments:review.input}],sent:1,advice:"variance"};
  const r={capabilityId:review.tool,status:"ok",dataVersion:"v",result:{type:"monthly-cashflow-overview",month}};
  assert.deepEqual(JSON.parse(completionFromPlan(q,[r])),{order:["variance"],next:"none"});
  for(const extra of [{sent:0},{interrupted:true},{advice:"seasonal"}])assert.equal(completionFromPlan({...q,...extra},[r]),null);
  for(const extra of [{status:"conflict"},{capabilityId:read.tool},{result:{...r.result,month:"2001-01"}}])
    assert.equal(completionFromPlan(q,[{...r,...extra}]),null);
});
test("interview memory is bounded and excludes raw data and user imitations",()=>{
  const line={role:"assistant",content:"HKD 98999 列出每月必須支付的項目。每月有沒有需要預留的貸款或分期還款？"};
  assert.deepEqual(interviewMemory([{...line,deferredGaps:["cash","private"]}]).deferred,["cash"]);
  assert.deepEqual(interviewMemory([line]),{asked:["debts"],covered:["essentials"]});
  assert.deepEqual(interviewMemory([{...line,role:"user"}]),{asked:[],covered:[]});
  assert.deepEqual(interviewMemory([line,...Array(12).fill({...line,content:""})]),{asked:[],covered:[]});
});

for(const colloquial of [false,true])test("unmarked income and cash persist without an invented currency, trailing income "+colloquial,async t=>{
  Object.assign(process.env,settings);
  const dir=await mkdtemp(path.join(tmpdir(),"ns-plan-facts-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const store=await createLocalStore(dir),conversationId="conversation-plan-facts";
  const catalog=createCapabilityCatalog({store,getActiveConversationId:()=>conversationId,getCandidate:()=>null,
    getScenarioCandidate:()=>null,getActualCandidate:()=>null,listConversationIds:async()=>[conversationId]});
  const items=[{fieldId:"as_is_monthly_income_self",sourceExcerpt:"我本人每月收入 42,500"},
    {fieldId:"as_is_monthly_income_partner",sourceExcerpt:"太太每月收入 31,200"},
    {fieldId:"as_is_cash_on_hand",sourceExcerpt:"而家手頭上有 1,130,000 現金"}];
  const batch={tool:"financial_facts.prepare_batch",input:{facts:items}};
  const budget={tool:"cashflow.record_monthly_budget_batch",input:{entries:[{sourceExcerpt:"每月交通預算 HKD 710",categoryId:"transport"}]}};
  const contract=planContract([batch.tool,budget.tool,write.tool],10);
  assert.equal(contract.parse(submit([batch,budget])).length,2);
  assert.equal(contract.parse(submit([budget,batch])),null);
  assert.equal(contract.parse(submit([budget,write])),null);
  assert.equal(contract.parse(submit([{...batch,input:{facts:[{...items[0],sourceExcerpt:"我每月開支 HKD 23700"}]}}])),null);
  let n=0;
  const run=(s,step=batch,dataVersionBefore=null)=>{
    n++;
    return createAdvisorRuntime({catalog,model:{providerMode:"synthetic-scripted-test",async complete({phase}){
      return phase==="execution_plan"?submit([step,read]):{type:"final",message:'{"order":["facts"],"next":"none"}'};
    }}}).startIntent(s,{conversationId,currentUserText:s,dataVersionBefore,planId:"plan-local-default",
      messageId:"message-"+n,runId:"run-"+n,history:[]});
  };
  if(colloquial){
    items[0].sourceExcerpt="每月我有4.25萬收入";
    items[1].sourceExcerpt="我太太有3.12萬收入";
    items[2].sourceExcerpt="而家我有113萬現金";
    for(const prefix of ["每年我有4.25萬收入，","每月我有4.25萬收入。","每月交通預算，",""]){
      assert.equal(contract.parse(submit([batch]),prefix+items[1].sourceExcerpt),null);
    }
  }
  const message=colloquial ? items[2].sourceExcerpt+"\n"+items[0].sourceExcerpt+", "+items[1].sourceExcerpt : items.map(f=>f.sourceExcerpt).join("。")+"。";

  const before=await store.getSnapshot();
  const result=await run(message);
  const snapshot=await store.getSnapshot();
  assert.deepEqual(snapshot.planning.financialFacts.map(f=>[f.fieldId,f.value,f.currency]),items.map((f,i)=>[f.fieldId,["42500","31200","1130000"][i],null]),JSON.stringify(result.toolResults).slice(0,240));
  const audit=auditAdvisorOperations({text:message,messageId:"message-1",before,snapshot,result});
  const reply=advisorAnswer({result,snapshot,audit});
  assert.match(reply.text,/42,500.*31,200.*1,130,000/);
  assert.match(reply.text,/甚麼貨幣/);
  assert.deepEqual(audit.observations.map(o=>o.status),Array(3).fill("amount-correlated"));
  assert.doesNotMatch(reply.text,/HKD/);
  await run(message,batch,snapshot.plan.activeRevisionId);
  assert.equal((await store.getSnapshot()).plan.activeRevisionId,snapshot.plan.activeRevisionId);
  const messages=[{role:"user",turnId:"t1",contextIncluded:true,content:message,createdAt:"2020-01-01T00:00:00Z"},
    {role:"assistant",turnId:"t1",contextIncluded:true,terminalStatus:"completed",content:reply.text,createdAt:new Date().toISOString()}];
  const proposal={type:"tool_call",name:"advisor_apply_currency",arguments:{currency:"HKD"}};
  for(const text of ["港幣？","唔好更新港幣","現金港幣，其他美元"])
    assert.equal(planContract([batch.tool],10,text,messages).parse(proposal),null);
  assert.equal(planContract([batch.tool],10,"港幣",messages).parse({...proposal,arguments:{currency:"USD"}}),null);
  const update=await createAdvisorRuntime({catalog,model:{providerMode:"synthetic-scripted-test",async complete(){return proposal;}}})
    .startIntent("港幣",{planId:"plan-local-default",conversationId,runId:"run-currency",messageId:"msg-currency",
      currentUserText:"港幣",history:messages,intakeCoverageSourceMessages:messages,dataVersionBefore:snapshot.plan.activeRevisionId});
  const after=await store.getSnapshot();
  assert.deepEqual(after.planning.financialFacts.filter(f=>f.status==="saved").map(f=>f.currency),["HKD","HKD","HKD"],JSON.stringify(update.toolResults).slice(0,380));
  assert.match(advisorAnswer({result:update,snapshot:after})?.text,/HKD 42,500.*HKD 31,200.*HKD 1,130,000/);
});
