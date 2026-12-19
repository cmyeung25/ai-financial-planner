import test from "node:test";
import assert from "node:assert/strict";
import {financialMemory,v7Messages,v7Answer} from "../src/platform/advisor-v7.mjs";
const financial=financialMemory({receipts:[{entityId:"f",receiptId:"r"}],financialFacts:[{factId:"f",fieldId:"income",status:"saved"},{factId:"missing",status:"saved",fieldId:"unknown"}]},[{role:"assistant",content:"舊建議。現金 HKD 9200？"}]);
const memory={financialMemory:financial,deferred:["cash"]};
const messages=[{role:"system",content:"plan"},{role:"assistant",content:"舊建議"},{role:"user",content:JSON.stringify({currentMessage:"HKD 4400。文件呢？",evidence:[{result:{status:"conflict",amount:5500}}]})}];
test("execution keeps source and receipt-linked topics without previous advice",()=>{
 const s=JSON.stringify(v7Messages(messages,memory,"execution_plan"));
 assert.match(s,/4400/);assert.match(s,/income/);assert.doesNotMatch(s,/9200|舊建議|unknown|5500/);
});
test("advice isolates conflict amounts and preserves question and pause",()=>{
 const s=JSON.stringify(v7Messages(messages,memory,"advisor_evidence"));
 assert.doesNotMatch(s,/4400|9200|5500/); for(const x of ["conflict","cash","文件呢","現金"])assert.ok(s.includes(x));
});
test("claims cannot erase an independent question or bypass pause",()=>{
 const a=v7Answer({reply:"已保存 HKD 4500。\n現金有幾多？\n家用有冇包育兒？"},{history:[],paused:x=>x.includes("現金"),allowAsk:true});
 assert.equal(a.analysis,"");assert.equal(a.ask,"家用有冇包育兒？");
});
import {planContract} from "../src/advisor/execution-plan.mjs";
test("V7 fact references select only requested verified spans, never another turn",()=>{
 const env={NORTHSTAR_ADVISOR_AUTONOMY_V7:"1",NORTHSTAR_ADVISOR_AUTONOMY_V5:"1",NORTHSTAR_EXECUTION_PLAN_V1:"1",NORTHSTAR_ADVISOR_PROVIDER:"local-openai-compatible"};
 const old={...process.env};
 try{
  Object.assign(process.env,env);
  const text="我每月收入 HKD 32400，太太每月收入 HKD 20800，手頭現金 HKD 71200";
  const tool="financial_facts.prepare_batch",contract=planContract([tool],10,text);
  const submit=(facts,msg=text)=>contract.parse({name:"advisor_execute_plan",arguments:{steps:[{tool,input:{facts}}]}},msg);
  const partner="as_is_monthly_income_partner";
  assert.deepEqual(submit([partner])[0].arguments.facts.map(x=>x.sourceExcerpt),["太太每月收入 HKD 20800"]);
  assert.equal(submit([partner,partner]),null);
  assert.equal(submit(["as_is_monthly_income_household"]),null);
  assert.equal(submit([partner],text+"。"),null);
 }finally{for(const k of Object.keys(env))if(old[k]==null)delete process.env[k];else process.env[k]=old[k];}
});
test("V7 blocks contradictory simplified and traditional save status, keeps an independent question",()=>{
 const a=v7Answer({analysis:"已经有实际记录。未代表已经入帐。未入賬。確認之前未生效。",ask:"家用有冇包括交通？"},{history:[],allowAsk:true,paused:()=>false});
 assert.equal(a.analysis,"");
 assert.equal(a.ask,"家用有冇包括交通？");
});
