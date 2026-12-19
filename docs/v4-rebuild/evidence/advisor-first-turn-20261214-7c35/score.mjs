// Read-only evidence evaluation. No model calls. Human review of visible prose still required.
import fs from "node:fs";
import path from "node:path";
const expected=JSON.parse(fs.readFileSync(new URL("expected.json",import.meta.url)));
const dir=process.argv[2]??expected.source;
const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name+".json")));
const report=[];
for(const [index,c] of expected.cases.entries()){
  const i=process.argv[2]?index+1:c.baselineTurn;
  const {planning:p,msg,z,ledger}=read("after"+i);
  const events=read("events"+i),terminal=events.at(-1),r=terminal.result;
  const facts=p.financialFacts.filter(f=>f.status==="saved");
  const question=r.responseSafety?.questionDecision;
  const entries=r.operationAudit?.entries??[];
  const source=r.operationAudit?.observations??[];
  const match=c.records.every(([field,amount,currency,cadence])=>facts.some(f=>
    f.fieldId===field && f.currency===currency && f.cadence===cadence &&
    (f.unit==="currency_amount" && f.value===amount ||
     f.unit==="minor_currency_unit" && f.value===amount+"00")));
  const integrity=facts.length===c.records.length && match &&
    !p.pendingMonthlyCashflowCaptures.length && !p.monthlyCashflowRecords.length &&
    entries.length===facts.length && source.length===facts.length &&
    facts.every(f=>source.some(s=>s.entityId===f.factId && s.status==="amount-correlated") &&
      entries.some(e=>e.id===f.factId && e.status==="saved" && e.revisionId===r.responseSafety.revisionId &&
        p.receipts.some(t=>t.entityId===f.factId && t.receiptId===e.receiptId && t.receiptId)));
  const same=msg.length===2 && msg[0].content===c.message &&
    msg[1].content===r.final.text && msg[1].messageId===r.assistantMessageId;
  report.push({i,integrity,same,terminal:terminal.terminalStatus,
    modelSelection:question?c.accepted.includes(question.requested):"UNKNOWN",
    renderedKey:question?c.accepted.includes(question.rendered):"UNKNOWN",
    visibleQuestionCount:(msg.at(-1).content.match(/[？?]/g)??[]).length,
    expectedQuestion:c.question,visibleReply:msg.at(-1).content,
    requests:ledger.dispatchInvocations,input:z.input,output:z.output,ms:z.ms});
}
console.log(JSON.stringify(report,null,2));
