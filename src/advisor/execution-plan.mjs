import {v7Enabled} from '../platform/advisor-v7.mjs';
import { z } from "zod";
import { currencyReplyFacts, planFactFromSource } from "../platform/capabilities.mjs";
import { MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND } from "../domain/monthly-cashflow-planning.mjs";
import { g03A1ReplyContractMode } from "../platform/g03-a1-reply-contracts.mjs";
import { skillActivationV1Enabled, skillHarnessV1Enabled } from "../platform/skill-harness-feature.mjs";
import { composeQuestionInteraction, questionTopics, questionReasons } from "./interactive-questions.mjs";

// Configure only the unconfigured ChatGPT service. Never change an explicit harness profile.
export function applyExecutionPlanDefaults(env) {
  const profile = {EXECUTION_PLAN_V1:"1",HARNESS_MINIMAL_CONTEXT:"1",HARNESS_RELIABILITY_V1:"1",
    COMPACT_ADVISOR:"1",ADVISOR_ANSWER:"1",EXPENSE_PURPOSE_SCOPE_V2:"1",EXPLICIT_BUDGET_FORCE_MODE:"shadow"};
  if (env.NORTHSTAR_ADVISOR_PROVIDER !== "chatgpt-plan" || skillActivationV1Enabled(env) ||
      skillHarnessV1Enabled(env) || g03A1ReplyContractMode(env)!=="strict" ||
      Object.keys(profile).some(k=>env["NORTHSTAR_"+k]!==undefined)) return;
  // Keep autonomy opt-in until live first-write and multi-intent gates both pass.
  if(env.NORTHSTAR_ADVISOR_RESPONSE_V2!=="1") env.NORTHSTAR_ADVISOR_RESPONSE_V3??="1";
  for(const [key,value] of Object.entries(profile)) env["NORTHSTAR_"+key]=value;
}

export function executionPlanEnabled(env = process.env) {
  return ["EXECUTION_PLAN_V1","HARNESS_MINIMAL_CONTEXT","HARNESS_RELIABILITY_V1","COMPACT_ADVISOR",
    "ADVISOR_ANSWER","EXPENSE_PURPOSE_SCOPE_V2"].every(k => env["NORTHSTAR_"+k] === "1") &&
    ["shadow","disabled"].includes(env.NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE) &&
    !skillActivationV1Enabled(env) && !skillHarnessV1Enabled(env) && g03A1ReplyContractMode(env) === "strict";
}

export function interactiveQuestionsEnabled(env = process.env) {
  return env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1 === "1";
}

const actual = "cashflow.record_monthly_actual";
const budget = "cashflow.record_monthly_budget_batch";
const prepare = "financial_facts.prepare_batch";
const writes = new Set([actual,budget,prepare]);
const scopeTools = new Set(["cashflow.capture_pending_expenses","cashflow.list_pending_expenses",
  "cashflow.open_expense_purpose_scope","cashflow.prepare_expense_purpose_followup",
  "cashflow.resolve_expense_purpose_scope","cashflow.get_monthly_overview","planning.get_coverage"]);
export function scopeToolAllowed(id){return scopeTools.has(id);}
const excerpt = z.string().min(1).max(320);
const overview = "cashflow.get_monthly_overview";
const facts = "financial_facts.list";
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const inputs = new Map([
  [budget,z.strictObject({entries:z.array(z.strictObject({
    categoryId:z.enum(MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND.expense),sourceExcerpt:excerpt
  })).min(1).max(25)})],
  [prepare,z.strictObject({facts:z.array(z.strictObject({
    fieldId:z.enum(["as_is_monthly_income_self","as_is_monthly_income_partner","as_is_monthly_income_household",
      "as_is_low_season_monthly_income_self","as_is_cash_on_hand"]),sourceExcerpt:excerpt
  })).min(1).max(5)})],
  [actual,z.strictObject({month,categoryId:z.enum(MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND.expense),sourceExcerpt:z.string().min(1).max(320)})],
  [facts,z.strictObject({fieldId:z.string().min(1).max(160).optional()})],
  [overview,z.strictObject({month})],
  ["planning.get_coverage",z.strictObject({})]
]);
const tool = (name,description,schema) => {
  const { $schema, ...parameters } = z.toJSONSchema(schema);
  return {type:"function",function:{name,description,parameters}};
};

// Only facts -> budgets may share a write phase. Actuals retain their whole-message guard.
export function planContract(authorized, limit, text="", messages=[]) {
  const reply=limit>0 && authorized.includes(prepare) && currencyReplyFacts(text,messages);
  if(reply){
    const schema=z.strictObject({currency:z.literal(reply.facts[0].currency)});
    return {tools:[tool("advisor_apply_currency","Apply the user's explicit currency answer only to the immediately preceding question. Do not repeat amounts.",schema)],
      parse(response){
        if(response.name!=="advisor_apply_currency" || !schema.safeParse(response.arguments).success)return null;
        return [{type:"tool_call",name:prepare,arguments:{facts:reply.facts}}];
      }};
  }
  const v4=process.env.NORTHSTAR_ADVISOR_AUTONOMY_V4==="1" || process.env.NORTHSTAR_ADVISOR_AUTONOMY_V5==="1";
  // Scoped references are optional choices, never generated writes. Retain the
  // general contract when an income clause has no unambiguous subject.
  const options=new Map();
  const clauses=text.split(/[，、；;。！？!\n]|,(?!\d{3}(?:\D|$))/u).map(x=>x.trim()).filter(Boolean);
  if(v7Enabled() && authorized.includes(prepare) && clauses.length>1 && clauses.length<=12){
    for(const sourceExcerpt of clauses){
      const eligible=inputs.get(prepare).shape.facts.element.shape.fieldId.options
        .filter(fieldId=>planFactFromSource({fieldId,sourceExcerpt},text))
        .filter(k=>k!=="as_is_monthly_income_partner" || /太太|老婆|伴侶|丈夫|老公/u.test(sourceExcerpt))
        .filter(k=>k!=="as_is_monthly_income_household" || /家庭|合共|合計/u.test(sourceExcerpt));
      if(eligible.length!==1){
        if(/收入|月薪|月入|現金/u.test(sourceExcerpt)){options.clear();break;}
        continue;
      }
      const fieldId=eligible[0];
      if(options.has(fieldId)){options.clear();break;}
      options.set(fieldId,{fieldId,sourceExcerpt});
    }
  }
  const indexed=options.size>=2;
  const branches = [...inputs].filter(([id]) => authorized.includes(id))
    .map(([id,input]) => z.strictObject({tool:z.literal(id),input:indexed&&id===prepare?
      z.strictObject({facts:z.array(z.enum([...options.keys()])).min(1).max(5)}):input}));
  const expand = z.strictObject({reason:z.enum(["scope","history","unsupported","ambiguous"]).optional()});
  const tools = [tool("advisor_expand_tools","Use reason=scope for pending expenses or their clarification only. Other reasons load the full catalog. Advice including mortgage documents and retirement is already included in execute_plan.",expand)];
  const interactionSchema = z.strictObject({
    topics: z.array(z.enum(questionTopics)).min(1).max(3),
    reason: z.enum(questionReasons)
  });
  const interactive = interactiveQuestionsEnabled();
  if (interactive && limit > 0) tools.unshift(tool("advisor_ask_user",
    "Ask the user a focused question or a small group of related questions. Select only relevant topics and a reason. The platform supplies question wording and options. This does not save financial data.", interactionSchema));
  const schema = branches.length && limit > 0 ? z.strictObject({
    ...(interactive ? {questions:interactionSchema.optional()} : {}),
    ...(v7Enabled()?{deferSource:excerpt.optional()}:{}),
    receiptOnly:z.boolean().optional(),
    defer:z.array(z.enum(["cash","reserve","incomeFlow","expenses","debts","mortgage","lowMonth","normalMonth","retirement","compare","currency"])).max(4).optional(),
    ...(v4?{}:{afterSave:z.strictObject({
      ...(process.env.NORTHSTAR_ADVISOR_RESPONSE_V3==="1"?{analysis:z.string().max(120).optional()}:{}),
      next:z.enum(["normalMonth","incomeFlow","lowMonth","expenses","cash","reserve","debts","mortgage","currency","reviewBudget","reviewVariance","compare","retirement"]),
      ask:z.string().max(48).optional(),why:z.string().max(36).optional()
    }).optional()}),
    advice:z.enum([...(v4?["advisory"]:[]),"retirement","mortgageDocuments","seasonal","discovery","allocation","variance","none"]).optional(),
    steps:z.array(branches.length === 1 ? branches[0] : z.union(branches)).min(1).max(Math.min(limit,branches.length))
  }) : null;
  if (schema) tools.unshift(tool("advisor_execute_plan",
    (indexed?"Select only intended facts by field ID from these current clauses: "+JSON.stringify(Object.fromEntries([...options].map(([k,x])=>[k,x.sourceExcerpt])))+". facts is an array of ID strings, no objects. ":"")+"Save facts then budgets, or one completed-month actual. Reads last. Include advice for simultaneous questions. Each tool once. Copy whole current clauses verbatim.",schema));
  return {tools,parse(response,currentMessage="",reject=()=>null) {
    if (response.name === "advisor_expand_tools" && expand.safeParse(response.arguments).success) return "expand";
    if (interactive && limit > 0 && response.name === "advisor_ask_user") {
      const parsed = interactionSchema.safeParse(response.arguments);
      if (!parsed.success) return reject("question_schema");
      return composeQuestionInteraction(parsed.data.topics, parsed.data.reason) ?? reject("question_topics");
    }
    if (response.name !== "advisor_execute_plan" || !schema) return reject("tool");
    const parsed = schema.safeParse(response.arguments);
    if (!parsed.success) return reject("schema");
    const steps = parsed.data.steps;
    if (new Set(steps.map(s=>s.tool)).size !== steps.length ||
        steps.some((s,i)=>i>0 && writes.has(s.tool) && !(i===1 && s.tool===budget && steps[0].tool===prepare))) return reject("step_order");
    const first=steps[0];
    if(first.tool===prepare){
      if(indexed && text!==currentMessage)return reject("changed_source");
      const fields=first.input.facts.map(f=>planFactFromSource(indexed?options.get(f):f,currentMessage));
      if(fields.some(f=>!f))return reject("source");
      if(new Set(fields.map(f=>f.fieldId)).size!==fields.length)return reject("duplicate_field");
      first.input.facts=fields;
    }
    const budgets=steps.find(s=>s.tool===budget);
    if(budgets) budgets.input.entries=budgets.input.entries.map(e=>{
      // Allow a leading correction marker only on an exact current-turn span.
      // The remaining clause still passes every source, amount and authority check.
      const raw=e.sourceExcerpt;
      const sourceExcerpt=currentMessage.trimStart().startsWith(raw) ? raw.replace(/^更正[，,]\s*/u,"") : raw;
      return {...e,sourceExcerpt,flowType:"expense",customLabel:null};
    });
    const result = steps.map(s=>({type:"tool_call",name:s.tool,arguments:s.input}));
    if (interactive && parsed.data.questions) {
      const q = parsed.data.questions;
      const composed = composeQuestionInteraction(q.topics, q.reason);
      if (!composed) return reject("question_topics");
      Object.defineProperties(result, {
        interaction: {value:composed.interaction},
        narrative: {value:composed.narrative}
      });
    }
    return result;
  }};
}

// Only terminal presentation choices. No model-authored values or extra tool permissions.
export function completionFromPlan(queue, results) {
  if (queue.interrupted || results.length !== queue.steps.length || queue.sent !== results.length ||
      !queueRevisionValid(queue.steps,results)) return null;
  // A verified plan with a platform question can finish without another model request.
  if (queue.interaction && queue.advice === "none")
    return JSON.stringify({order:[],next:"none"});
  const onlyWrites = queue.steps.every(step=>writes.has(step.name));
  const onlyOverview = queue.steps.length === 1 && queue.steps[0].name === overview;
  const v5=process.env.NORTHSTAR_ADVISOR_AUTONOMY_V5==="1";
  if((v5||process.env.NORTHSTAR_ADVISOR_AUTONOMY_V4==="1") && onlyWrites && queue.advice==="none" &&
    results.every(({result:r})=>r.status==="unchanged"||r.replayed))
    return JSON.stringify({order:[],next:"none"});
  if(v5 && !onlyOverview && !(onlyWrites && queue.advice==="none" && queue.receiptOnly)) return null;
  const order = queue.advice === "none" && (queue.receiptOnly || queue.afterSave) && onlyWrites ? [] :
    queue.advice === "mortgageDocuments" && onlyWrites ? ["identity","income","funds","property"] :
    onlyOverview && ["variance","allocation"].includes(queue.advice) ? [queue.advice] : null;
  if (!order) return null;
  // No question on replay. Store, receipts, current gaps and past questions are checked again by advisorAnswer.
  const fresh = results.some(({result:r})=>r.type==="monthly-cashflow-save" ? r.status==="saved" :
    r.type==="financial-fact-batch-save" && !r.replayed && r.facts?.length>0);
  return JSON.stringify({order,...(queue.defer?.length ? {defer:queue.defer} : {}),...(fresh && !order.length && queue.afterSave ? queue.afterSave : {next:"none"})});
}

export function queueRevisionValid(steps,results) {
  const last=results.at(-1);
  if(!last || !canContinuePlan(steps[results.length-1],last)) return false;
  if(results.length===1) return true;
  const previous=results.at(-2).dataVersion;
  if(last.capabilityId===budget && last.result.status==="saved")
    return last.dataVersion!==previous && last.dataVersion===last.result.planRevisionId;
  return last.dataVersion===previous;
}

export function canContinuePlan(step,entry) {
  const r = entry?.result;
  if (!step || entry?.capabilityId !== step.name || entry.status !== "ok" || entry.dataVersion === undefined || !r) return false;
  if(step.name===prepare) return r.type==="financial-fact-batch-save" && r.status==="ok" && entry.dataVersion &&
    r.facts?.length+r.unchangedFacts?.length===step.arguments.facts.length && r.receipts?.length===r.facts.length &&
    step.arguments.facts.every(x=>[...r.facts,...r.unchangedFacts].some(f=>f.factId && x.fieldId===f.fieldId &&
      x.value===f.value && x.currency===f.currency && x.unit===f.unit)) &&
    r.facts.every(f=>f.factId && r.receipts.some(x=>x.receiptId && x.entityId===f.factId));
  if(step.name===budget) return r.type==="monthly-cashflow-save" && r.recordKind==="budget" &&
    (r.status==="unchanged" && r.unchangedIds?.length===step.arguments.entries.length ||
      r.status==="saved" && r.records?.length===step.arguments.entries.length && r.receipts?.length===r.records.length &&
      r.records.every(f=>f.recordId && r.receipts.some(x=>x.receiptId && x.entityId===f.recordId)));
  if (step.name === actual) return r.type === "monthly-cashflow-save" && r.recordKind === "actual" &&
    r.month === step.arguments.month && (r.status === "unchanged" && r.unchangedIds?.length === 1 ||
    r.status === "saved" && r.records?.length === 1 && r.receipts?.length === 1 &&
    r.receipts[0].receiptId && r.receipts[0].entityId === r.records[0].recordId);
  if (step.name === facts) return r.type === "financial-facts-summary";
  if (step.name === overview) return r.type === "monthly-cashflow-overview" && r.month === step.arguments.month;
  return step.name === "planning.get_coverage" && r.type === "budget-coverage";
}

const money = item => item && ({amountMinor:item.amountMinor,currency:item.currency});
export function compactEvidence(results) {
  return results.map(({name,value}) => {
    const r = value.result;
    const result = {type:r.type,status:r.status,month:r.month,recordKind:r.recordKind};
    if(r.actualConflict) result.conflict={category:r.actualConflict.categoryId,month:r.actualConflict.month};
    if (r.records) result.records = r.records.map(x=>({category:x.categoryId,...money(x)}));
    if (r.facts) {
      const all=[...r.facts,...(r.unchangedFacts??[])];
      result.facts = all.slice(-12).map(x=>({field:x.fieldId,currency:x.currency,cadence:x.cadence,
        ...(["currency_amount","minor_currency_unit"].includes(x.unit) && /^\d{1,18}(\.\d{1,2})?$/.test(x.value) ?
          {value:x.value,unit:x.unit} : {})}));
      if(r.unchangedFacts?.length) result.existingFields=r.unchangedFacts.map(f=>f.fieldId);
      result.truncated = (r.factCount??all.length) > result.facts.length;
    }
    if (r.rows) {
      const rows = r.rows.filter(x=>x.budget || x.actual);
      result.rows = rows.slice(0,12).map(x=>({category:x.categoryId,flow:x.flowType,budget:money(x.budget),
        actual:money(x.actual),varianceMinor:x.varianceMinor}));
      result.truncated = rows.length > result.rows.length;
    }
    return {name,value:{status:value.status,result}};
  });
}
