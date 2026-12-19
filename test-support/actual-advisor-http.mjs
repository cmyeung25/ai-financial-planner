import assert from "node:assert/strict";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {readFile,writeFile} from "node:fs/promises";
import {startPortlessE2EDemo} from "./portless-e2e.mjs";
import {previousCalendarMonth} from "../src/domain/monthly-cashflow-planning.mjs";

const month=previousCalendarMonth(new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Hong_Kong",year:"numeric",month:"2-digit"}).format(new Date()));
const statement="上個月即 "+month.replace("-"," 年 ")+" 月交通實際花咗 HKD 690";
const tool="cashflow.record_monthly_actual";
const comparison="請比較上個月交通費和預算。";
const secondStatement=statement.replace("交通","家用").replace("690","3760");
const seasonal="我淡季每月收入 HKD 15800";
const update="交通預算改做每月 HKD 1450";
const correction="更正，交通預算改做每月 HKD 1550";
const discover="仲有咩要了解先？";
const addBudget="現金遲啲講。每月家用預算 HKD 4800";
const accept="好，先睇下預算分配。";
const lean="as_is_low_season_monthly_income_self";
const planned=process.env.NORTHSTAR_TEST_EXECUTION_PLAN==="1";
const different=secondStatement.replace("3760","4620");
const mixed="我每月收入 HKD 23700，太太每月收入 HKD 18100，手頭現金 HKD 84700，每月育兒預算 HKD 3200";
export function createScriptedAdvisorModel(){
  return {providerMode:"synthetic-scripted-test",modelId:"actual-audit-fixture",
    async complete({tools,text,toolResults,history,phase,planInterrupted}){
      if(phase==="execution_plan"){
        assert.equal(tools.length,2);
        assert.ok(Buffer.byteLength(JSON.stringify(tools))<10000);
        const steps=[];
        if(text.startsWith(different)) steps.push({tool,input:{month,categoryId:"household",sourceExcerpt:different}},
          {tool:"cashflow.get_monthly_overview",input:{month}});
        else if(text===mixed){
          const clauses=text.split("，");
          steps.push({tool:"financial_facts.prepare_batch",input:{facts:[
            "as_is_monthly_income_self","as_is_monthly_income_partner","as_is_cash_on_hand"
          ].map((fieldId,i)=>({fieldId,sourceExcerpt:clauses[i]}))}},
          {tool:"cashflow.record_monthly_budget_batch",input:{entries:[{categoryId:"childcare",sourceExcerpt:clauses[3]}]}});
        }
        else if(text.startsWith(statement)) {
          steps.push({tool,input:{month,categoryId:"transport",sourceExcerpt:statement}});
          if(text.includes("退休") || text===statement) steps.push({tool:"financial_facts.list",input:{}},
            {tool:"cashflow.get_monthly_overview",input:{month}});
        } else if(text===comparison) steps.push({tool:"cashflow.get_monthly_overview",input:{month}});
        else if(text===discover) steps.push({tool:"planning.get_coverage",input:{}});
        else if(text.startsWith(secondStatement)) steps.push({tool,input:{month,categoryId:"household",sourceExcerpt:secondStatement}});
        else if(text===seasonal) steps.push({tool:"financial_facts.prepare_batch",input:{facts:[{fieldId:lean,sourceExcerpt:text}]}});
        else if(text===addBudget || text.startsWith(update) || text.startsWith(correction)){
          const sourceExcerpt=text===addBudget?"每月家用預算 HKD 4800":text.split("，淡季")[0].replace(/^更正，/u,"");
          steps.push({tool:"cashflow.record_monthly_budget_batch",input:{entries:[{categoryId:text===addBudget?"household":"transport",sourceExcerpt}]}});
          if(text!==addBudget) steps.push({tool:"financial_facts.list",input:{fieldId:lean}});
        }
        else if(text===accept) steps.push({tool:"cashflow.get_monthly_overview",input:{
          month:history.filter(m=>m.role==="assistant").at(-1).content.match(/就 (\d{4}-\d{2}) 的記錄/)[1]}});
        else return {type:"tool_call",name:"advisor_expand_tools",arguments:{}};
        return {type:"tool_call",name:"advisor_execute_plan",arguments:{steps,
          advice:text.includes("按揭")?"mortgageDocuments":text.includes("退休")?"retirement":"none"}};
      }
      if(phase==="advisor_evidence"){
        assert.deepEqual(tools,[]);
        assert.ok(history.length<=4);
        assert.doesNotMatch(JSON.stringify(toolResults),/recordId|receiptId|sourceExcerpt/);
        if(text.startsWith(different)){
          assert.ok(planInterrupted);
          assert.equal(toolResults.length,1);
          assert.equal(toolResults[0].value.status,"conflict");
          return {type:"final",message:"已成功儲存所有新金額。"};
        }
        if(text===mixed)return {type:"final",message:JSON.stringify({order:["facts","budget"],next:"reserve",
          why:"想同你睇清楚應急儲備",ask:"你想留起嘅應急錢大概幾多蚊？"})};
        if(text.includes("退休")){
          assert.equal(toolResults.length,3);
          return {type:"final",message:JSON.stringify({order:["actual","variance"],steps:["pension"],
            next:"retirement",why:"方便檢視退休後的生活費",ask:"退休後每月必要開支大概有幾多？"})};
        }
      }
      if(text===discover) return !toolResults?.length ?
        {type:"tool_call",name:"planning.get_coverage",arguments:{}} :
        {type:"final",message:JSON.stringify({order:[],next:"cash",why:"方便安排淡季的生活費",ask:"手頭現金大約有幾多錢？"})};
      if(text===addBudget) return !toolResults?.length ?
        {type:"tool_call",name:"cashflow.record_monthly_budget_batch",arguments:{entries:[
          {flowType:"expense",categoryId:"household",customLabel:null,sourceExcerpt:"每月家用預算 HKD 4800"}]}} :
        {type:"final",message:JSON.stringify({order:["budget"],next:"reviewBudget"})};
      if(text===accept){
        const offered=history.filter(m=>m.role==="assistant").at(-1)?.content.match(/就 (\d{4}-\d{2}) 的記錄/);
        assert.ok(offered);
        return !toolResults?.length ? {type:"tool_call",name:"cashflow.get_monthly_overview",arguments:{month:offered[1]}} :
          {type:"final",message:JSON.stringify({order:["budget","allocation"],next:"none",steps:["essentials","flexible"]})};
      }
      if(text===seasonal) return !toolResults?.length ?
        {type:"tool_call",name:"financial_facts.prepare_batch",arguments:{facts:[{
          fieldId:lean,subjectId:null,financialItemId:null,value:"1580000",unit:"minor_currency_unit",currency:"HKD",
          cadence:"monthly",temporalBasis:"current-state",validFrom:null,validTo:null,ownerId:null,payerId:null,sourceExcerpt:seasonal
        }]}} : {type:"final",message:JSON.stringify({order:["facts"],next:"none"})};
      if(text.startsWith(update)||text.startsWith(correction)){
        if(!toolResults?.length) return {type:"tool_call",name:"cashflow.record_monthly_budget_batch",
          arguments:{entries:[{flowType:"expense",categoryId:"transport",customLabel:null,sourceExcerpt:text.split("，淡季")[0]}]}};
        if(toolResults.length===1) return {type:"tool_call",name:"financial_facts.list",arguments:{fieldId:lean}};
        return {type:"final",message:JSON.stringify({order:["budget","facts"],steps:["baseline","essentials","buffer"],next:"none"})};
      }
      if(text.startsWith(secondStatement)) return !toolResults?.length ?
        {type:"tool_call",name:tool,arguments:{month,categoryId:"household",sourceExcerpt:secondStatement}} :
        {type:"final",message:JSON.stringify({order:["actual","funds"],guide:"先列出首期及買樓雜費，再檢視家用。",next:"none"})};
      if(text===comparison) return !toolResults?.length ?
        {type:"tool_call",name:"cashflow.get_monthly_overview",arguments:{month}} :
        {type:"final",message:JSON.stringify({order:["variance","actual"],next:"none"})};
      if(!toolResults?.length && text.startsWith(statement)){
        assert.ok(tools.some(t=>t.function.name==="cashflow_record_monthly_actual"));
        return {type:"tool_call",name:tool,arguments:{month,categoryId:"transport",sourceExcerpt:statement}};
      }
      return {type:"final",message:text.startsWith(statement)?
        JSON.stringify({order:text.includes("按揭")?["actual","income","funds"]:["actual"],steps:["compareMonth"],
          ...(text.includes("按揭")?{guide:"可以先整理入息證明，再列出首期和買樓雜費。"}:{}),next:"none"}):"已保存全部資料"};
    }};
}

const here=fileURLToPath(import.meta.url);
if(path.resolve(process.argv[1])===here){
  const demo=await startPortlessE2EDemo({routeName:"ns-actual-audit",serverPath:path.resolve("src/server.mjs"),
    dataPrefix:"ns-actual-audit-",envOverrides:{NODE_ENV:"test",NORTHSTAR_TEST_ADVISOR_MODULE:here,
      NORTHSTAR_EXECUTION_PLAN_V1:planned?"1":"0",NORTHSTAR_COMPACT_ADVISOR:"1",
      NORTHSTAR_TEST_EXECUTION_PLAN:planned?"1":"0",
      NORTHSTAR_ADVISOR_ANSWER:"1",NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2:"1",NORTHSTAR_HARNESS_RELIABILITY_V1:"1",
      NORTHSTAR_HARNESS_MINIMAL_CONTEXT:"1",NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE:"shadow",NORTHSTAR_G03_A1_REPLY_CONTRACT:"strict"}});
  try {
    const html=await (await demo.fetch(demo.baseUrl+"/")).text();
    const headers={"X-Northstar-Session":html.match(/name="ns-token" content="([^"]+)"/u)[1]};
    const load=async name=>JSON.parse(await readFile(path.join(demo.dataDirectory,name+".json"),"utf8"));
    const rows=[];
    for(const text of [statement+"，預算不變。退休生活費點樣檢視？",statement,"上月家用實際 HKD 1234",comparison,
      statement+"。按揭文件點樣安排？",secondStatement+"。按揭文件點樣安排？",seasonal,update+"，淡季應該點安排？",
      correction+"，淡季安排有咩要留意？",discover,addBudget,accept,...(planned?[different+"。按揭文件點樣安排？",mixed,mixed]:[])]){
      const start=await demo.fetch(demo.baseUrl+"/api/runs",{method:"POST",headers:{...headers,Origin:demo.baseUrl,
        "Content-Type":"application/json"},body:JSON.stringify({action:"intent",text})});
      assert.equal(start.status,202);
      const {runId}=await start.json();
      const raw=await (await demo.fetch(demo.baseUrl+"/api/runs/"+runId+"/events",{headers})).text();
      const final=raw.split(/\r?\n/).filter(l=>l.startsWith("data:")).map(l=>JSON.parse(l.slice(5))).at(-1);
      assert.equal(final.terminalStatus,"completed",JSON.stringify(final.result?.toolResults?.map(t=>[t.capabilityId,t.status])));
      const {operationAudit,assistantText,assistantMessageId,turnOutcome}=final.result;
      if(planned && rows.length!==2) assert.equal(final.result.planModelCalls,2,text+" "+assistantText);
      const message=(await load("northstar-conversations")).conversations[0].messages.at(-1);
      assert.equal(assistantMessageId,message.messageId);
      assert.equal(assistantText,message.content);
      assert.equal(final.result.final.text,message.content);
      const history=await (await demo.fetch(demo.baseUrl+"/api/conversation",{headers})).json();
      if(text!==discover){
        assert.ok(final.result.auditRecord);
        assert.deepEqual(history.operationAudits.at(-1),final.result.auditRecord);
        assert.equal(history.operationAudits.length,rows.length+1-(rows.length>=10?1:0));
        assert.equal(final.result.auditRecord.assistantMessageId,assistantMessageId);
      }
      assert.doesNotMatch(JSON.stringify(history.operationAudits),/amountMinor|varianceMinor|sourceExcerpt|HKD/);
      const {planning,plan}=await load("northstar-v4");
      assert.equal(planning.monthlyCashflowRecords.filter(r=>r.status==="saved").length,rows.length<5?1:rows.length>=13?5:rows.length>=10?4:rows.length>=7?3:2);
      const [r]=planning.monthlyCashflowRecords;
      assert.deepEqual([r.month,r.recordKind,r.amountMinor,r.categoryId],[month,"actual","69000","transport"]);
      if(text.startsWith(different)){
        assert.equal(turnOutcome.status,"conflict");
        assert.equal(plan.activeRevisionId,rows.at(-1).revision);
        assert.match(assistantText,/3,760.*4,620.*更正.*按揭.*糧單/s);
        assert.doesNotMatch(assistantText,/已成功儲存|自由文字|Store/);
        assert.equal(final.result.toolResults.length,1);
      }else if(text===mixed){
        assert.equal(planning.financialFacts.filter(f=>f.status==="saved").length,4);
        assert.match(assistantText,/23,700.*18,100.*84,700.*3,200/s);
        if(rows.length===13){
          assert.equal(operationAudit.entries.length,4);
          assert.equal(new Set(operationAudit.entries.map(e=>e.revisionId)).size,2);
          assert.match(assistantText,/想同你睇清楚應急儲備，你想留起嘅應急錢大概幾多蚊？/);
        }else{
          assert.equal(plan.activeRevisionId,rows.at(-1).revision);
          assert.doesNotMatch(assistantText,/？|已記錄以下/);
        }
      }else if(text===discover){
        assert.equal(plan.activeRevisionId,rows.at(-1).revision);
        assert.equal(assistantText,"方便安排淡季的生活費，手頭現金大約有幾多錢？");
      }else if(text===addBudget){
        assert.match(assistantText,/家用 HKD 4,800.*預算怎樣分配/s);
        assert.doesNotMatch(assistantText,/手頭現金/);
        assert.equal(final.result.responseSafety.reviewEvidence.recordIds.length,2);
        assert.equal(final.result.responseSafety.reviewEvidence.revisionId,plan.activeRevisionId);
      }else if(text===accept){
        assert.equal(plan.activeRevisionId,rows.at(-1).revision);
        assert.match(assistantText,/交通 HKD 1,550/);
        assert.match(assistantText,/家用 HKD 4,800/);
        assert.match(assistantText,/家用比交通多 HKD 3,250/);
        assert.equal(final.result.auditRecord.allocations[0].recordIds.length,2);
        assert.doesNotMatch(JSON.stringify(final.result.auditRecord),/325000|differenceMinor/);
        assert.doesNotMatch(assistantText,/？|已記錄以下/);
        assert.deepEqual(final.result.toolResults.map(t=>t.capabilityId),["cashflow.get_monthly_overview"]);
      }else if(rows.length>=6){
        assert.equal(final.result.responseSafety.questionDecision.requested,"none");
        assert.equal(final.result.responseSafety.questionDecision.rendered,"none");
        assert.ok(!final.result.responseSafety.questionDecision.eligibleAtRender.includes("lowMonth"));
        const facts=planning.financialFacts.filter(f=>f.status==="saved");
        assert.equal(facts.length,1,assistantText);
        assert.deepEqual([facts[0].fieldId,facts[0].unit,facts[0].value],[lean,"minor_currency_unit","1580000"]);
        assert.match(assistantText,/淡季每月收入 HKD 15,800/);
        assert.equal(operationAudit.entries.length,1);
        assert.equal(operationAudit.entries[0].status,"saved");
        if(text===seasonal) assert.equal(operationAudit.entries[0].id,facts[0].factId);
        else {
          assert.equal(rows[6].operationAudit.entries[0].id,facts[0].factId);
          assert.deepEqual(final.result.toolResults.map(t=>t.capabilityId),["cashflow.record_monthly_budget_batch","financial_facts.list"]);
          const budgets=planning.monthlyCashflowRecords.filter(r=>r.status==="saved" && r.recordKind==="budget");
          assert.equal(budgets.length,1);
          assert.equal(operationAudit.entries[0].id,budgets[0].recordId);
          assert.equal(budgets[0].categoryId,"transport");
          if(text.startsWith(correction)){
            assert.equal(budgets[0].amountMinor,"155000");
            assert.notEqual(budgets[0].recordId,rows[7].operationAudit.entries[0].id);
            assert.notEqual(plan.activeRevisionId,rows[7].revision);
          assert.match(assistantText,/更新後.*交通 HKD 1,550.*淡季每月收入/s);
          assert.doesNotMatch(assistantText,/結餘留作緩衝/);
            assert.doesNotMatch(assistantText,/1,450/);
          }else assert.match(assistantText,/更新後.*交通 HKD 1,450.*淡季每月收入.*緩衝/s);
        }
      }else if(!rows.length){
        assert.equal(turnOutcome.status,"classified-saved");
        assert.equal(operationAudit.entries[0].id,r.recordId);
        assert.equal(operationAudit.entries[0].receiptId,planning.receipts.find(x=>x.entityId===r.recordId).receiptId);
        if(planned){
          assert.equal(final.result.planModelCalls,2);
          assert.deepEqual(final.result.toolResults.map(t=>t.capabilityId),[tool,"financial_facts.list","cashflow.get_monthly_overview"]);
          assert.match(assistantText,/實際開支.*690.*缺少當月適用的預算.*退休後.*方便檢視退休後的生活費，退休後每月必要開支大概有幾多？/s);
        }else assert.match(assistantText,/實際開支.*690.*同月預算/s);
      } else if(text.startsWith(secondStatement)){
        const saved=planning.monthlyCashflowRecords[1];
        assert.notEqual(plan.activeRevisionId,rows[0].revision);
        assert.equal(turnOutcome.status,"classified-saved");
        assert.equal(operationAudit.entries[0].id,saved.recordId);
        assert.deepEqual([saved.month,saved.recordKind,saved.amountMinor,saved.categoryId],[month,"actual","376000","household"]);
        assert.match(assistantText,/已記錄.*家用 HKD 3,760.*先列出首期及買樓雜費，再檢視家用。.*首期資金來源/s);
      } else {
        assert.equal(plan.activeRevisionId,rows[0].revision);
        if(rows.length===1) {
          assert.match(assistantText,/實際開支跟現有記錄相同/);
          assert.doesNotMatch(assistantText,/已有相同金額/);
        }
        else if(text.includes("按揭")){
          assert.match(assistantText,/實際開支跟現有記錄相同.*690.*先整理入息證明.*糧單.*首期資金來源/s);
        } else if (text===comparison) {
          assert.match(assistantText,/缺少當月適用的預算.*交通 HKD 690/s);
          assert.equal(operationAudit.comparisons[0].varianceMinor,null);
          assert.deepEqual(operationAudit.comparisons[0].recordIds,[r.recordId]);
        } else {
          assert.match(assistantText,/未能對應/);
          assert.match(assistantText,/財務資料/);
          assert.doesNotMatch(assistantText,/已保存全部資料|Store|自由文字/);
        }
      }
      rows.push({runId,text,assistantText,assistantMessageId,operationAudit,revision:plan.activeRevisionId,
        planned,planModelCalls:final.result.planModelCalls,tools:final.result.toolResults.map(t=>t.capabilityId),
        responseSafety:final.result.responseSafety});
    }
    const file="docs/v4-rebuild/evidence/actual-http-"+crypto.randomUUID()+".json";
    await writeFile(file,JSON.stringify({providerCalls:0,kind:"scripted-http",rows},null,2),{flag:"wx"});
    console.log("PASS",rows.length,file);
    if (process.env.NORTHSTAR_AUDIT_BROWSER_REVIEW === "1") {
      console.log("Browser preview",demo.baseUrl);
      const stop=path.join(demo.dataDirectory,"review-complete");
      console.log("Review end marker",stop);
      for(let tick=0; tick<240; tick++){
        if(await readFile(stop,"utf8").then(()=>true,()=>false)) break;
        await new Promise(resolve=>setTimeout(resolve,1000));
      }
    }
  } finally {await demo.cleanup();}
}
