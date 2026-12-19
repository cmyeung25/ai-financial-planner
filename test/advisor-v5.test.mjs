import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createAdvisorRuntime} from "../src/advisor/runtime.mjs";

import {createLocalStore} from "../src/persistence/local-store.mjs";
import {createCapabilityCatalog} from "../src/platform/capabilities.mjs";
import {independentAdvice} from "../src/platform/advisor-answer.mjs";



const settings={NORTHSTAR_EXECUTION_PLAN_V1:"1",NORTHSTAR_HARNESS_MINIMAL_CONTEXT:"1",
  NORTHSTAR_HARNESS_RELIABILITY_V1:"1",NORTHSTAR_COMPACT_ADVISOR:"1",NORTHSTAR_ADVISOR_ANSWER:"1",
  NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2:"1",NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE:"shadow",
  NORTHSTAR_G03_A1_REPLY_CONTRACT:"strict",NORTHSTAR_SKILL_HARNESS_V1:"0",NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1:"0"};

import {autonomousAnswer} from "../src/platform/advisor-autonomy.mjs";
Object.assign(process.env,settings,{NORTHSTAR_ADVISOR_AUTONOMY_V5:"1"});
const narrative={type:"final",message:JSON.stringify({analysis:"已記錄金額。可以先整理糧單同住址證明。先預留 HKD 999。",topic:"mortgageDocuments"})};
const invalid={type:"tool_call",name:"advisor_execute_plan",arguments:{steps:[{tool:"financial_facts.prepare_batch",input:{}}]}};
for(const [reason,first,second] of [["proposal_rejected",invalid,narrative],["no_submission",{type:"final",message:"已保存"},narrative],["proposal_rejected",invalid,invalid]]){
 test("V5 read-only pass "+reason+" "+second.type,async t=>{
  const d=await mkdtemp(path.join(tmpdir(),"ns-v5-"));
  t.after(()=>rm(d,{recursive:true,force:true}));
  const store=await createLocalStore(d),conversationId="conversation-v5";
  const catalog=createCapabilityCatalog({store,getActiveConversationId:()=>conversationId});
  const before=await store.getSnapshot(),calls=[];
  const runtime=createAdvisorRuntime({catalog,model:{providerMode:"synthetic-scripted-test",async complete({phase,tools}){
    calls.push(phase);
    if(calls.length===1)return first;
    assert.deepEqual(tools,[]);
    return second;
  }}});
  const text="上月交通實際 HKD 690。按揭文件點樣安排？";
  const result=await runtime.startIntent(text,{planId:"plan-local-default",conversationId,messageId:"message-a",runId:"run-a",currentUserText:text,history:[],dataVersionBefore:null});
  assert.deepEqual(calls,["execution_plan","advisor_evidence"]);
  assert.equal(result.adviceOnly,reason);
  assert.equal(result.toolResults.length,0);
  assert.deepEqual((await store.getSnapshot()).planning,before.planning);
  const reply=independentAdvice({result,planning:before.planning,operationText:"沒有改動。"});
  assert.doesNotMatch(reply.text,/已保存|已記錄|999/);
  if(second===narrative)assert.match(reply.text,/按揭/);
  assert.equal(independentAdvice({result:{...result,providerIncomplete:true},planning:before.planning}),null);
 });
}

test("V5 does not infer employment, tax eligibility or fixed expenses from categories",()=>{
  const raw={analysis:["交通屬固定開支，方便比較。建議先了解自僱收入。","報稅時可以扣。","可以先對照淡季同平時嘅必要開支。"]};
  const a=autonomousAnswer({raw,history:[],paused:new Set(),gaps:[]});
  assert.equal(a.analysis,raw.analysis.at(-1));
});
test("V5 chooses at most one safe alternative and drops dependent fragments",()=>{
  const raw={analysis:"所以可以先睇下。可以先分開必要同彈性開支。",ask:"現金通常放喺邊度？",alternative:"家庭有冇需要供養嘅成員？"};
  const args={raw,history:[],paused:new Set(["cash"]),gaps:["cash"]};
  assert.equal(autonomousAnswer(args).analysis,"可以先分開必要同彈性開支。");
  assert.equal(autonomousAnswer(args).ask,raw.alternative);
  assert.equal(autonomousAnswer({...args,paused:new Set()}).ask,raw.ask);
  assert.equal(autonomousAnswer({...args,allowAsk:false}).ask,"");
  raw.alternative="已保存家庭收入，係咪？";
  assert.equal(autonomousAnswer(args).ask,"");
});
