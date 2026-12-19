import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

// Local, non-authoritative index. Never feed this into the model or use it to authorize a write.
export const AUDIT_DIRECTORY = "northstar-advisor-audits";
const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
function id(value, prefix) {
  if (typeof value !== "string" || !new RegExp("^("+prefix+")-"+uuid+"$","u").test(value)) throw new TypeError("Invalid audit identifier");
  return value;
}
function revision(value) {
  if (value !== null && !(typeof value === "string" && /^rev-\d+-[a-f0-9]{8}$/u.test(value))) throw new TypeError("Invalid audit revision");
  return value;
}
function oneOf(value, choices) {
  if (!choices.includes(value)) throw new TypeError("Invalid audit status");
  return value;
}
function filename(directory, conversationId) {
  return path.join(directory,AUDIT_DIRECTORY,id(conversationId,"conversation")+".json");
}
function project(audit, assistant, user) {
  if (!assistant?.turnId || !user || assistant.role !== "assistant" || user.role !== "user" ||
      assistant.turnId !== user.turnId || user.messageId !== audit.messageId) throw new Error("Audit turn mismatch");
  const recordId = value => typeof value==="string" && /^monthly-cashflow-capture-[0-9a-f]{40}$/u.test(value)
    ? value : id(value,"financial-fact|monthly-cashflow");
  const entries = audit.entries.map(e => ({
    id:recordId(e.id), receiptId:id(e.receiptId,"planning-receipt"),
    toolCallId:e.toolCallId == null ? null : id(e.toolCallId,"call"),
    revisionId:revision(e.revisionId),status:oneOf(e.status,["saved","pending","mismatch"])
  }));
  const observations = audit.observations.map(o=>{
    if (!Number.isSafeInteger(o.start) || !Number.isSafeInteger(o.end) || o.start<0 || o.end<=o.start ||
        o.end>user.content.length || (o.entityId && !entries.some(e=>e.id===o.entityId))) throw new Error("Invalid audit span");
    return {start:o.start,end:o.end,status:oneOf(o.status,["amount-correlated","unmatched","existing-value-only","ambiguous","source-conflict"]),
      ...(o.entityId ? {entityId:recordId(o.entityId)} : {})};
  });
  const comparisons = (audit.comparisons ?? []).map(c=>({
    recordIds:c.recordIds.map(recordId),status:oneOf(c.status,["not_comparable","on_budget","above_budget","below_budget"])
  }));
  const allocations=(audit.allocations??[]).map(a=>({
    version:oneOf(a.version,["budget-allocation@1"]),recordIds:a.recordIds.map(value=>id(value,"monthly-cashflow"))
  }));
  return {assistantMessageId:id(assistant.messageId,"message"),messageId:id(user.messageId,"message"),
    ...(allocations.length ? {allocations} : {}),
    revisionBefore:revision(audit.revisionBefore),revisionAfter:revision(audit.revisionAfter),entries,observations,comparisons};
}

export async function readAdvisorAudits(directory,planId,conversationId,messages) {
  let raw;
  try { raw=await readFile(filename(directory,conversationId),"utf8"); }
  catch(error){ if(error.code==="ENOENT") return []; throw error; }
  const data=JSON.parse(raw);
  if(data.version!==1 || data.planId!==planId || data.conversationId!==conversationId) throw new Error("Audit scope mismatch");
  const byId=new Map(messages.map(m=>[m.messageId,m]));
  return data.rows.map(row=>project(row,byId.get(row.assistantMessageId),byId.get(row.messageId)));
}

export async function appendAdvisorAudit(directory,planId,conversationId,messages,assistantMessageId,audit) {
  const entry=project(audit,messages.find(m=>m.messageId===assistantMessageId),messages.find(m=>m.messageId===audit.messageId));
  const rows=await readAdvisorAudits(directory,planId,conversationId,messages);
  const existing=rows.find(row=>row.assistantMessageId===assistantMessageId);
  if(existing){
    if(JSON.stringify(existing)!==JSON.stringify(entry)) throw new Error("Different audit already exists");
    return existing;
  }
  const file=filename(directory,conversationId), temp=file+"."+randomUUID()+".tmp";
  await mkdir(path.dirname(file),{recursive:true,mode:0o700});
  try {
    await writeFile(temp,JSON.stringify({version:1,planId,conversationId,rows:[...rows,entry]}),{flag:"wx",mode:0o600});
    await rename(temp,file);
  } finally { await unlink(temp).catch(()=>{}); }
  const persisted=(await readAdvisorAudits(directory,planId,conversationId,messages)).at(-1);
  if(JSON.stringify(entry)!==JSON.stringify(persisted)) throw new Error("Audit readback mismatch");
  return persisted;
}
export async function removeAdvisorAudits(directory,conversationId) {
  try { await unlink(filename(directory,conversationId)); }
  catch(error){ if(error.code!=="ENOENT") throw error; }
}
