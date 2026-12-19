const fs=require("fs"),path=require("path"),{spawn,execFileSync}=require("child_process"),crypto=require("crypto");
const dir=__dirname+"/",root=".test-data/qwen4-ablation-73bc/",read=p=>JSON.parse(fs.readFileSync(p)),m=read(dir+"manifest.json"),url="http://127.0.0.1:4298";
const wait=ms=>new Promise(r=>setTimeout(r,ms)),digest=crypto.createHash("sha256");
const source=fs.readFileSync(root+"src/server.mjs","utf8");
for(const file of JSON.parse(source.split("const INTAKE_TRACE_SOURCE_FILES = ")[1].split(";")[0])){
 digest.update(file).update("\0").update(fs.readFileSync(root+file));
}
const fingerprint=digest.digest("hex");
async function run(arm){
const data=path.resolve(root+".test-data/trial-"+arm)+"/",save=(n,x)=>fs.writeFileSync(dir+"trial-"+arm+"-"+n+".json",JSON.stringify(x,(k,v)=>/token$|authorization|secret|credential|email/i.test(k)?undefined:v,2),{flag:"wx"});
if(fs.existsSync(data)||fs.existsSync(dir+"trial-"+arm+"-initial.json"))throw Error("occupied");
const flags={TEST_QWEN4_OPT_IN:"1",MODEL_ID:"qwen4",MODEL_BASE_URL:"http://127.0.0.1:1355",MODEL_HOST_HEADER:"qwen4.localhost:1355",MODEL_REASONING_EFFORT:"low",MODEL_TIMEOUT_MS:"3600000",ADVISOR_PROVIDER:"local-openai-compatible",HARNESS_RELIABILITY_V1:"1",EXPENSE_PURPOSE_SCOPE_V2:"1",HARNESS_MINIMAL_CONTEXT:"1",GROUNDED_PROPERTY:"1",SKILL_HARNESS_V1:"0",ADVISOR_CONTEXT_ACTIVATION_V1:arm==="SK1"?"1":"0",EXECUTION_PLAN_V1:arm==="Plan"?"1":"0",EXPLICIT_BUDGET_FORCE_MODE:"shadow",COMPACT_ADVISOR:"1",ADVISOR_ANSWER:"1",G03_A1_REPLY_CONTRACT:"strict",PROVIDER_BUDGET_MAX_REQUESTS:"8",PROVIDER_BUDGET_MAX_REQUEST_BYTES:"524288",PROVIDER_BUDGET_MAX_CUMULATIVE_BYTES:"2097152"};
const env={...process.env,NODE_ENV:"test",PORT:"4298",HOST:"127.0.0.1",NODE_OPTIONS:"--use-system-ca"};
for(const k of Object.keys(env))if(k.startsWith("NORTHSTAR_")||k==="PORTLESS_URL")delete env[k];
for(const [k,v] of Object.entries(flags))env["NORTHSTAR_"+k]=v;
env.NORTHSTAR_DATA_DIR=data;env.TRIAL_A=dir+"A.json";

const child=spawn(process.execPath,[root+"src/server.mjs"],{env,stdio:"ignore",windowsHide:true});
let stage="launch";
try{
let html;
for(let n=0;n<60&&!html;n++){await wait(250);if(child.exitCode!==null)throw Error("exit "+child.exitCode);html=await fetch(url).then(x=>x.text()).catch(()=>null)}
const db=()=>read(data+"northstar-v4.json"),conv=()=>read(data+"northstar-conversations.json"),c=conv(),headers={"x-northstar-session":html.match(/name="ns-token" content="([^"]+)/)[1],origin:url,"content-type":"application/json","x-northstar-plan":c.planId,"x-northstar-conversation":c.activeConversationId};
const api=async(p,b)=>fetch(url+"/api/"+p,{headers,...(b?{method:"POST",body:JSON.stringify(b)}:{})}),get=async p=>(await api(p)).json();
let prev=null,total=0;async function check(name){
stage=name;
const h=await get("health"),s={connected:h.modelConfigured,modelId:h.modelId,reasoningEffort:h.reasoningEffort,usageEnabled:null},state=await get("state"),tk=JSON.stringify(await get("toolkits")),b=db(),v=conv();
const info={at:new Date(),pid:child.pid,h,flags,fingerprint,connected:s.connected,usage:s.usageEnabled,model:s.modelId,effort:s.reasoningEffort,consent:(await get("consent")).granted,idle:(await get("runs/active")).run===null,plan:state.plan?.planId,schema:state.schemaVersion,conversation:v.activeConversationId,version:v.schemaVersion,empty:b.planning.reviewSessions.length===1&&b.planning.receipts.length===1&&b.planning.receipts[0].command==="start-review-session"&&b.planning.receipts[0].entityId===b.planning.reviewSessions[0].reviewSessionId&&!Object.values({...b.planning,receipts:null,reviewSessions:null}).some(x=>Array.isArray(x)&&x.length)&&!v.conversations[0].messages.length,missing:["resolve_expense_purpose_scope","record_monthly_actual","financial_facts.list","get_monthly_overview","record_monthly_budget_batch","financial_facts.prepare_batch","planning.get_coverage"].filter(id=>!tk.includes(id))};
info.messages=v.conversations[0].messages.length;info.counts=Object.fromEntries(Object.entries(b.planning).filter(([k,x])=>Array.isArray(x)).map(([k,x])=>[k,x.length]));info.continuity=prev?prev===JSON.stringify([b.plan,b.planning,v.conversations[0].messages]):info.empty; save(name,info);
const l=h.providerRequestBudget.limits;
if(!(h.processId===child.pid&&h.status==="ok"&&h.database==="versioned-atomic-local-json"&&h.providerMode==="local-openai-compatible"&&h.servedFingerprint===fingerprint&&h.harnessReliabilityV1&&h.harnessMinimalContext&&!h.skillHarnessV1&&h.advisorContextActivationV1===(arm==="SK1")&&h.executionPlanV1===(arm==="Plan")&&info.connected&&info.model===m.model&&info.effort===m.effort&&info.idle&&info.continuity&&info.schema==="northstar-local-store-14"&&info.version==="northstar-plan-conversations-3"&&info.plan===c.planId&&b.plan.planId===c.planId&&v.activeConversationId===c.activeConversationId&&h.planRevision===b.plan.revisionNumber&&!info.missing.length&&l.maxRequests===8&&l.maxRequestBytes===524288&&l.maxCumulativeRequestBytes===2097152))throw Error("preflight");
return info.consent;
}
if(!await check("initial")){
stage="browser";
execFileSync("powershell.exe",["-NoProfile","-Command","Start-Process -WindowStyle Hidden 'http://127.0.0.1:4298/'"],{windowsHide:true});
console.log("waiting for local consent",child.pid);for(let n=0;n<1200;n++){await wait(1000);if((await get("consent")).granted)break}
}
if(!await check("before"))throw Error("consent");
stage="availability";
const av=await fetch("http://127.0.0.1:4463/v1/models",{redirect:"error"}),a=await av.json();
const available=a.data?.some(x=>x.id===m.model);
save("availability",{at:new Date(),status:av.status,available,model:m.model});if(!available)throw Error("availability");
for(let i=1;i<=m.cases.length;i++){
if(total>=350000)throw Error("budget");if(!await check("ready"+i))throw Error("revoked");
stage="run";
const start=Date.now(),j=await(await api("runs",{action:"intent",text:m.cases[i-1].text})).json();
if(!j.runId)throw Error("not started");
save("run"+i,{runId:j.runId});
const events=(await(await api("runs/"+j.runId+"/events")).text()).split(/\r?\n/).filter(l=>l.startsWith("data:")).map(l=>JSON.parse(l.slice(5))),ms=Date.now()-start;
save("events"+i,events);
const b=db(),msg=conv().conversations[0].messages,last=events.at(-1),ev=n=>events.filter(x=>x.event===n),ledger=ev("provider_request_budget_closed").at(-1),usage=ev("model_usage").map(x=>x.usage);
const z={i,arm,ms,runId:j.runId,terminal:last.terminalStatus,calls:ev("model_call_started").length,requests:null,input:usage.reduce((s,x)=>s+x.inputTokens,0),output:usage.reduce((s,x)=>s+x.outputTokens,0),tools:ev("tool_call_submitted").map(x=>x.capabilityId),revision:b.plan.revisionNumber,records:b.planning.monthlyCashflowRecords.map(x=>[x.categoryId,x.month,x.recordKind,x.amountMinor,x.currency]),pending:b.planning.pendingMonthlyCashflowCaptures.length,same:msg.at(-1)?.content===(last.result?.final?.text??last.message),reply:msg.at(-1)?.content};
total+=z.input;prev=JSON.stringify([b.plan,b.planning,msg]);save("after"+i,{z,msg,plan:b.plan,planning:b.planning,ledger});console.log(i,z.terminal,z.requests,z.input,z.ms,ev("execution_plan_decision")[0]?.decision,z.tools.join(","),z.reply);
if(!z.input||usage.length!==z.calls||usage.some(x=>x.status!=="available")||z.terminal!=="completed"||last.result?.providerIncomplete)throw Error("incomplete");
if(z.calls>8||!z.same||total>350000) throw Error("gate");}
{const a=read(dir+'A.json'),first=read(dir+'trial-Plan-after1.json').z;
if(first.revision!==1||!first.same||first.pending||JSON.stringify(first.records)!==JSON.stringify([['transport','2026-11','actual','69000','HKD']])||!db().planning.receipts.some(r=>r.command==='record-monthly-cashflow-batch')||a.finish!=='stop'||a.body.reasoning_effort!=='low'||a.body.tools?.length||a.body.messages[0].role!=='system')throw Error('A guard');
const snap=()=>JSON.stringify([db(),conv()]),before=snap();
console.log('A',a.usage,a.answer,first.reply);
for(const k of ['B','C']){
 stage=k;
 if(!(await get('consent')).granted||snap()!==before||total>=350000)throw Error('guard');
 const body=structuredClone(a.body);body.messages[0].content=m.prompts[k];
 const t=Date.now(),res=await new Promise((resolve,reject)=>{
 const req=require('node:http').request('http://127.0.0.1:1355/v1/chat/completions',{method:'POST',headers:{Host:'qwen4.localhost:1355','Content-Type':'application/json'},signal:AbortSignal.timeout(3600000)},r=>{let s='';r.setEncoding('utf8');r.on('data',v=>s+=v);r.on('end',()=>{try{resolve(JSON.parse(s))}catch{reject(Error('json'))}});r.on('error',reject)});req.on('error',reject);req.end(JSON.stringify(body))});
 const ms=Date.now()-t,c=res.choices?.[0],answer=c?.message?.content??'',usage=res.usage;
 const ok=c?.finish_reason==='stop'&&answer.trim()&&!c.message.tool_calls?.length&&usage?.prompt_tokens&&snap()===before;
 let display=null;
 if(ok&&k==='B'){
 const rejected=/[0-9０-９零〇一二三四五六七八九十百千萬億兩壹貳參肆伍陸柒捌玖拾佰仟%％$＄]|HKD|港元|蚊|保存|存入|儲存|記錄|紀錄|登記|已記|已存|入帳|更新|修改|新增|刪除|寫入|落咗|記低|更改|存檔|已收/i.test(answer);
 display='2026-11 實際開支｜交通 HKD 690。'+(rejected?'':'\n\n'+answer);
 }
 save(k,{ms,usage,finish:c?.finish_reason,answer,display,unchanged:snap()===before,ok:!!ok});console.log(k,ms,usage,answer);
 if(!ok)throw Error('stop');total+=usage.prompt_tokens;
}
}return total;
}catch(err){save("stopped",{stage,at:new Date(),type:err.name,reason:stage==="run"?"inspect events":"BLOCKED"});console.log(arm,stage,err.name);throw Error("stopped")}
finally{if(child.exitCode===null)child.kill();await wait(1000)}
}
(async()=>{let total=0;for(const arm of m.arms){if(total>=350000)break;total+=await run(arm)}})().catch(()=>process.exitCode=1);
