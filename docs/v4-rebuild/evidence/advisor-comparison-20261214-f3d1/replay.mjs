import fs from 'node:fs';import {advisorAnswer} from '../../../../src/platform/advisor-answer.mjs';import {auditAdvisorOperations,auditNotice} from '../../../../src/platform/advisor-operation-audit.mjs';
const e='docs/v4-rebuild/evidence/astra-four-20261214-a53f/',read=n=>JSON.parse(fs.readFileSync(e+n+'.json')),cases=read('manifest').cases;
const rows=[];for(let i=1;i<=12;i++){
const result=read('events'+i).at(-1).result,b=read('after'+i),prev=i%3===1?{planning:{receipts:[]},msg:[]}:read('after'+(i-1)),args={result,snapshot:{planning:b.planning,plan:{activeRevisionId:result.toolResults.at(-1).dataVersion}},before:{planning:prev.planning,plan:{activeRevisionId:read("events"+i).find(x=>x.event==="run_context").dataVersionBefore}},history:prev.msg,outcome:result.turnOutcome,text:cases[Math.floor((i-1)/3)][(i-1)%3][0],messageId:b.msg.at(-2).messageId};
const audit=auditAdvisorOperations(args);result.final.text=JSON.stringify({order:['facts','budget'],next:i===6?'reserve':'none',steps:i===2?['baseline','essentials','buffer']:[]});
const reply=advisorAnswer({...args,audit});rows.push({i,scripted:result.final.text,audit,notice:auditNotice(audit),reply:reply?.text??'fallback'})}
fs.writeFileSync('docs/v4-rebuild/evidence/advisor-comparison-20261214-f3d1/offline.json',JSON.stringify(rows,null,2),{flag:'wx'})
