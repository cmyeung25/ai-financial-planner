import { suggestions, relevantGaps, pauseNotice, recalledPauses } from "./advisor-profile.mjs";
import { autonomyEnabled, autonomousAnswer } from "./advisor-autonomy.mjs";
import { advisorExplanation, qualitativeAdvice } from "./advisor-expression.mjs";
import { buildMonthlyCashflowOverview, budgetAllocation, MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS } from "../domain/monthly-cashflow-planning.mjs";
import { alreadyAsked, authoredQuestion, interviewText, reviewOptions } from "./advisor-interview.mjs";

const labels = new Map([
  ["as_is_monthly_income_self", "你的每月收入"],
  ["as_is_monthly_income_partner", "伴侶的每月收入"],
  ["as_is_monthly_income_household", "家庭每月收入"],
  ["as_is_low_season_monthly_income_self", "淡季每月收入"],
  ["as_is_cash_on_hand", "手頭現金"]
]);
const categories = new Map([...MONTHLY_CASHFLOW_CATEGORY_DEFINITIONS.expense.map(c => [c.id,c.label]),
  ["transport", "交通"], ["housing", "住屋"], ["household", "家用"],
  ["childcare", "育兒"], ["travel", "旅遊"], ["daily_essentials", "日常必需品"]]);
const prompts = new Map([
  ["reviewBudget","想先看看各項預算怎樣分配嗎？"],
  ["reviewVariance","想先比較有齊預算和實際開支的項目嗎？"],
  ["expenses", "你們每月通常有哪些固定開支？可以先由住屋和家用講起。"],
  ["normalMonth", "想比較淡旺季的收入差距，平常月份你每月大約有多少收入？"],
  ["incomeFlow", "每月通常有多少收入可用作家庭開支？"],
  ["debts", "每月有沒有需要預留的貸款或分期還款？"],
  ["mortgage", "每月供樓要預留多少錢？"],
  ["mortgagePayment", "每月要預留多少錢還按揭？沒有供款的話可以略過。"],
  ["lowMonth", "生意較淡的月份，扣除營運成本後通常可拿多少錢作家用？"],
  ["retirement", "退休後，每月有哪些必要開支要優先支付？"],
  ["currency", "日常開支主要用哪種貨幣支付？"],
  ["cash", "目前有多少現金或存款可以隨時動用？"],
  ["reserve", "你希望保留多少現金應付突發開支？"],
  ["compare", "預算和實際開支要比較同一個月、同一類別。你想先補哪一個月的資料？"],
  ["none", ""]
]);
const explanations = new Map([
  ["variable", "如果收入有淡旺季，用淡季可動用的收入安排固定支出，會較容易看出哪幾個月需要動用儲備。"],
  ["housing", "供樓會佔用每月現金流。整理住屋預算時，記得把已包括的供款只計一次。"],
  ["currencies", "不同幣別的金額先分開看。先對照同一幣別的收入和支出，才知道哪些開支可能需要換匯。"],
  ["drawdown", "規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。"],
  ["timing", "預算是預先安排的金額，實際開支是已花的錢。比較時要對齊月份和類別，兩者不能相加。"],
  ["liquidity", "手頭現金可以應付短期需要，但有指定用途的部分要先留起，才知道還有多少可靈活使用。"]
]);

// Only gap keys go to the model. Household circumstances are selected from conversation by the model.
// Rebuild from the current conversation. No amounts, raw quotes or cross-plan cache.
export function interviewMemory(history = []) {
  const prior = history.filter(m=>m.role==="assistant" && typeof m.content==="string").slice(-12);
  const asked = [...prompts].filter(([key,line])=>key!=="none" && alreadyAsked(key,line,prior)).map(([key])=>key);
  const covered = [...explanations,...Object.entries(actions).map(([k,[line]])=>[k,line])]
    .filter(([,line])=>prior.some(m=>m.content.includes(line))).map(([key])=>key);
  const deferred = [...new Set(prior.flatMap(m=>[...(m.deferredGaps??[]),...recalledPauses(m.content)]).filter(k=>k!=="none" && prompts.has(k)))];
  return {asked,covered,...(deferred.length ? {deferred} : {})};
}

export function interviewState(planning,history=[]) {
  const {asked,covered,deferred=[]}=interviewMemory(history);
  const facts=new Set((planning.financialFacts??[]).filter(f=>f.status==="saved").map(f=>f.fieldId));
  const answered=Object.entries({normalMonth:"as_is_monthly_income_self",lowMonth:"as_is_low_season_monthly_income_self",
    cash:"as_is_cash_on_hand",incomeFlow:"as_is_monthly_income_household",expenses:"as_is_monthly_expenses_total"})
    .filter(([,field])=>facts.has(field)).map(([key])=>key);
  const paused=pausedTopics(deferred);
  const unresolved=asked.filter(k=>!answered.includes(k)&&!paused.has(k));
  const conflicts=history.filter(m=>m.role==="assistant").slice(-12).filter(m=>m.expenseConflict).length;
  return {asked:unresolved,covered,...(answered.length?{answered}:{}),...(paused.size?{deferred:[...paused]}:{}),
    ...(conflicts?{recentExpenseConflicts:conflicts}:{})};
}

function pausedTopics(keys) {
  const paused = new Set(keys);
  if(paused.has("cash")) paused.add("reserve");
  if(paused.has("incomeFlow")) {paused.add("normalMonth");paused.add("lowMonth");}
  return paused;
}

export function advisorGaps(planning, history = [], reviews = reviewOptions(planning)) {
  const facts = (planning.financialFacts ?? []).filter(f => f.status === "saved");
  const flows = (planning.monthlyCashflowRecords ?? []).filter(r => r.status === "saved");
  const active = new Set((planning.financialItems ?? []).map(i => i.currentRevisionId));
  const items = (planning.financialItemRevisions ?? []).filter(i => active.has(i.financialItemRevisionId) && i.status === "active");
  const has = category => items.some(i => i.category === category) || flows.some(r => r.categoryId === category);
  const expense = flows.some(r => r.flowType === "expense") || facts.some(f => f.fieldId === "as_is_monthly_expenses_total") ||
    items.some(i => i.kind === "expense") || planning.pendingMonthlyCashflowCaptures?.some(c => c.status === "pending");
  const income = flows.some(r => r.flowType === "income") || facts.some(f => f.fieldId.startsWith("as_is_monthly_income_")) || items.some(i => i.kind === "income");
  const multi = new Set([...facts, ...flows, ...items].map(r => r.currency).filter(Boolean)).size > 1;
  const prior = history.filter(m => m.role === "assistant").slice(-12);
  const seasonal=facts.some(f=>f.fieldId==="as_is_low_season_monthly_income_self");
  const gaps = [
    ...reviews.map(r=>r.key),
    multi && !flows.some(r => r.flowType === "expense") && "currency",
    has("mortgage") && !has("debt_repayment") && !has("housing") && "mortgage",
    seasonal && !facts.some(f=>f.fieldId==="as_is_monthly_income_self") && "normalMonth",
    !income && !seasonal && "incomeFlow", !expense && "expenses",
    !facts.some(f => f.fieldId === "as_is_cash_on_hand") && !has("cash") && "cash",
    !items.some(i => i.kind === "liability") && !has("debt_repayment") && "debts",
    "reserve", income && !facts.some(f => f.fieldId === "as_is_low_season_monthly_income_self") && "lowMonth",
    // Individual expenses do not establish a household's essential retirement costs.
    !facts.some(f=>f.fieldId==="as_is_monthly_expenses_total" && f.value!=null) && "retirement",
    !reviews.some(r=>r.key==="reviewVariance") && flows.some(r => r.recordKind === "budget" && !flows.some(a => a.recordKind === "actual" &&
      a.month === r.month && a.categoryId === r.categoryId && a.currency === r.currency && a.customLabel === r.customLabel)) && "compare"
  ];
  const asked = key => alreadyAsked(key,prompts.get(key),prior);
  return gaps.filter(key => key && !asked(key) &&
    !(["mortgage","mortgagePayment"].includes(key) && (asked("mortgage") || asked("mortgagePayment"))) &&
    !(key === "retirement" && asked("expenses")) && !(key === "expenses" && asked("retirement")));
}
// Only the model can select a situational question. An unavailable choice may
// fall back to a general gap but cannot imply retirement or a mortgage.
function selectGap(requested, gaps) {
  if (!requested || requested === "none") return null;
  if (gaps.includes(requested)) return requested;
  if (requested === "reviewBudget" || requested === "reviewVariance") return null;
  return gaps.find(k => !["reviewBudget","reviewVariance","mortgagePayment","lowMonth","retirement","compare"].includes(k));
}
function followUp(plan, next, reviews, revisionId, receipts) {
  const review = reviews.find(r=>r.key===next);
  const question = interviewText(plan,next,prompts.get(next));
  if (!review) return {question};
  const recordIds=review.records.map(r=>r.recordId);
  const receiptIds=recordIds.map(id=>receipts.find(r=>r.entityId===id && r.receiptId).receiptId);
  return {question:"就 "+review.month+" 的記錄，"+question,
    reviewEvidence:{key:next,month:review.month,revisionId,recordIds,receiptIds}};
}
// Record only validated vocabulary. Render-time eligibility can differ from
// the options seen before a tool changed the plan.
function questionDecision(plan, gaps, next) {
  return { ...(plan?.defer?.length ? {deferred:plan.defer} : {}), requested: plan?.next ?? null, eligibleAtRender: gaps,
    ...(plan && (plan.ask!==undefined || plan.why!==undefined) ? {
      customQuestionUsed:plan.next===next && !!authoredQuestion(next,plan.ask,plan.responseV2),
      purposeUsed:plan.next===next && typeof plan.why==="string" && !!plan.why &&
        interviewText(plan,next,prompts.get(next))?.startsWith(plan.why.replace(/。$/u,"")+"，")===true
    } : {}),
    rendered: next ?? "none" };
}
const documents = new Map([
  ["identity", "先備好申請人的身分證明和住址證明。"],
  ["income", "收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。"],
  ["funds", "把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。"],
  ["property", "若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。"]
]);

// Imperative clauses only. No user text, amounts, or assertions about completed operations.
const actions = {
  baseline: ["以淡季可用收入為起點", "variable"],
  essentials: ["列出每月必須支付的項目", "timing"],
  buffer: ["把收入較高月份的部分結餘留作緩衝", "variable"],
  flexible: ["再按餘額安排可延後的開支", "timing"],
  pension: ["把固定退休收入與必要開支逐項對照", "drawdown"],
  draw: ["有缺口才考慮分月動用儲備", "liquidity"],
  compareMonth: ["用已結束月份的實際支出檢視同月預算", "timing"],
  split: ["按付款幣別分開整理日常開支", "currencies"],
  mortgage: ["把供款與其他住屋支出分列", "housing"]
};

// Parse full clauses, not a blacklist. The model controls the actual wording, but
// the only representable speech acts are suggestions, never transaction reports.
const topics = new Map([
  ["收入","income"],["每月收入","income"],["淡季收入","lean"],["退休收入","drawdown"],
  ["手頭現金","liquidity"],["應急儲備","liquidity"],["日常開支","timing"],["必要開支","timing"],
  ["固定開支","timing"],["可延後的開支","timing"],["住屋開支","timing"],["按揭供款","housing"],
  ["交通費","transport"],["家用","household"],["同月預算","budget"],["實際開支","actual"],
  ["首期","property"],["買樓雜費","property"],["入息證明","property"],["貸款結單","property"]
]);
// Validate a complete hypothetical, including the response to the condition.
// The model chooses the comparison, trade-off and wording. No user figures or past-tense claims.
export function conditionalAdvice(text, evidence, intent) {
  if (typeof text!=="string" || text.length>100 || !text.endsWith("。")) return null;
  const parts=text.slice(0,-1).split("，");
  if(parts.length<2 || parts.length>3 || new Set(parts).size!==parts.length) return null;
  const lean=intent==="seasonal" && evidence.has("lean");
  const retirement=intent==="retirement" && evidence.has("drawdown");
  if(!lean && !retirement) return null;
  const condition=parts.shift();
  const income=lean ? "(?:淡季(?:每月|嘅|的)?(?:收入|入息))" : "(?:退休後?(?:每月|嘅|的)?(?:固定|穩定)?收入)";
  const essential="(?:每月)?(?:必要開支|基本生活費|固定開支|必要支出|基本開支)";
  const shortfall=new RegExp("^(?:如果|假如|若|萬一)"+income+"(?:不足以支付|未能覆蓋|不足以應付|低於|不夠支付|唔夠應付|少過|不夠應付|未能應付)"+essential+"$","u").test(condition);
  const surplus=lean && /^(?:若|如果|假如)旺季(?:收入|入息)?(?:有結餘|有盈餘|有剩餘)$/u.test(condition);
  if(!shortfall && !surplus) return null;
  const seen=new Set();
  for(const part of parts){
    const action=part.replace(/^(?:你可以|可以|建議你|不妨)?(?:先|再|然後)?/u,"");
    const choice=surplus ?
      /^(?:預留|撥出|留起)部分(?:結餘|收入|盈餘)(?:作為|作|做)(?:淡季)?(?:緩衝|儲備)$/u.test(action) ? "buffer" : null :
      /^(?:檢視|列出|分開|整理|找出)(?:哪些|邊啲)?(?:可以|可|能)?(?:延後|推遲|暫緩)(?:的|嘅)?(?:開支|支出|項目)$/u.test(action) ? "flexible" :
      /^(?:列出|整理|預留|優先支付)(?:每月)?(?:必要開支|固定開支|基本生活費|必要支出)$/u.test(action) ? "essentials" :
      /^(?:估算|檢視|評估|看看)(?:每月)?(?:需要|要)?(?:動用|預留)(?:多少|幾多)(?:儲備|現金)(?:來填補缺口|填補差額)?$/u.test(action) ? "buffer" : null;
    if(!choice || seen.has(choice)) return null;
    seen.add(choice);
  }
  return text;
}

function guidance(text,evidence) {
  if(typeof text!=="string" || text.length>100 || !text.endsWith("。")) return null;
  const clauses=text.slice(0,-1).split("，");
  if(clauses.length>3 || new Set(clauses).size!==clauses.length) return null;
  for(const clause of clauses) {
    const match=clause.match(/^(?:你可以|可以|建議你|不妨)?(?:先|再|然後|另外)?(?:按月份|按幣別|逐項|分開)?(整理|列出|檢視|預留|比較|對照)([\p{Script=Han}]+)$/u);
    if(!match) return null;
    const subjects=match[2].split(/[和與及]/u);
    if(subjects.length>2 || new Set(subjects).size!==subjects.length ||
      (["比較","對照"].includes(match[1]) && subjects.length!==2) ||
      subjects.some(s=>!topics.has(s) || !evidence.has(topics.get(s)))) return null;
    if(match[1]==="預留" && subjects.some(s=>!["手頭現金","應急儲備","首期","買樓雜費","必要開支","家用","交通費","按揭供款"].includes(s))) return null;
  }
  return text;
}

function documentGuide(plan) {
  const sections=plan?.order.filter(k=>documents.has(k)) ?? [];
  return sections.length ? ["申請按揭前，可以整理以下文件。",...sections.map(k=>documents.get(k))].join("\n") : "";
}

export function parseAdvisorPlan(text, responseV2=false) {
  let plan;
  try { plan = JSON.parse(text); } catch { return null; }
  let topic;
  if (responseV2 && plan && ["retirement","seasonal","none"].includes(plan.topic)) {
    topic=plan.topic;
    delete plan.topic;
  }
  if (!plan || Object.keys(plan).some(k => !["order","next","explain","lead","steps","guide","ask","why","defer","alternatives","analysis"].includes(k)) ||
      [plan.defer,plan.alternatives].some(keys=>keys!==undefined &&
        (!Array.isArray(keys) || keys.length>4 || keys.some(key=>!prompts.has(key) || key==="none"))) ||
      (plan.guide !== undefined && (typeof plan.guide !== "string" || plan.guide.length>100)) ||
      (plan.steps !== undefined && (!Array.isArray(plan.steps) || plan.steps.length > 3 ||
        !plan.steps.every(k => typeof k === "string" && Object.hasOwn(actions,k)) || new Set(plan.steps).size !== plan.steps.length)) ||
      !prompts.has(plan.next) || (plan.lead !== undefined && typeof plan.lead !== "boolean") ||
      (plan.explain !== undefined && (!Array.isArray(plan.explain) || plan.explain.length > 2 ||
        !plan.explain.every(k => explanations.has(k)) || new Set(plan.explain).size !== plan.explain.length)) ||
      !Array.isArray(plan.order) || plan.order.length > 7 ||
      !plan.order.every(key => documents.has(key) || ["facts", "budget", "actual", "variance","allocation"].includes(key)) ||
      new Set(plan.order).size !== plan.order.length) return null;
  if(typeof plan.analysis!=="string" || plan.analysis.length>160) delete plan.analysis;
  if(plan.guide !== undefined && !guidance(plan.guide,new Set(topics.values())) &&
      !conditionalAdvice(plan.guide,new Set(["lean"]),"seasonal") &&
      !conditionalAdvice(plan.guide,new Set(["drawdown"]),"retirement")) delete plan.guide;
  if (topic) plan.topic=topic;
  return plan;
}

function money(value, minor = false, currency = "HKD") {
  const cents = minor ? BigInt(value) : BigInt(value.split(".")[0]) * 100n + BigInt((value.split(".")[1] ?? "").padEnd(2, "0"));
  return currency + " " + (cents / 100n).toLocaleString("en-US") + (cents % 100n ? "." + String(cents % 100n).padStart(2, "0") : "");
}

// The model controls order and follow-up. Only current, tool-observed rows can supply amounts.
function interruptionAnswer(result,snapshot,audit,plan,outcome) {
  const tools=result.toolResults;
  const last=tools.at(-1);
  if(last?.result?.type!=="capability-error" || last.status==="ok") return null;
  const guide=documentGuide(plan);
  const current=snapshot.plan.activeRevisionId;
  const {receipts,monthlyCashflowRecords,financialFacts}=snapshot.planning;
  const conflict=last.result.actualConflict;
  if(tools.length===1 && last.capabilityId==="cashflow.record_monthly_actual" && last.status==="conflict" &&
      outcome?.status==="conflict" && conflict?.revisionId===current && current && audit?.revisionBefore===current){
    const row=monthlyCashflowRecords.find(r=>r.recordId===conflict.recordId && r.status==="saved");
    const matches=receipts.filter(r=>r.entityId===conflict.recordId && r.receiptId);
    if(!row || matches.length!==1 || row.recordKind!=="actual" || row.flowType!=="expense" ||
        row.month!==conflict.month || row.categoryId!==conflict.categoryId || !categories.has(row.categoryId) ||
        row.currency!=="HKD" || row.customLabel!==null || row.amountMinor===conflict.amountMinor ||
        ![row.amountMinor,conflict.amountMinor].every(v=>typeof v==="string" && /^\d+$/.test(v))) return null;
    const text=row.month+" 的"+categories.get(row.categoryId)+"實際開支原本是 "+money(row.amountMinor,true,"HKD")+
      "，今次提到 "+money(conflict.amountMinor,true,"HKD")+"。原有記錄未改。這是更正整月總額，還是另一筆開支？";
    return {source:"advisor-actual-conflict",modelTextSuppressed:true,verified:true,revisionId:current,
      recordIds:[row.recordId],receiptIds:[matches[0].receiptId],text:[text,guide].filter(Boolean).join("\n\n")};
  }
  if(tools.length!==2 || tools[0].capabilityId!=="financial_facts.prepare_batch" ||
      last.capabilityId!=="cashflow.record_monthly_budget_batch" || tools[0].status!=="ok") return null;
  const confirmed=[];
  for(const ref of tools[0].result.facts??[]){
    const row=financialFacts.find(f=>f.factId===ref.factId && f.status==="saved");
    const proof=audit?.entries.find(e=>e.id===ref.factId && e.status==="saved" && e.revisionId===tools[0].dataVersion);
    if(!row || !proof || row.fieldId!==ref.fieldId || !labels.has(row.fieldId) || row.value!==ref.value ||
      row.currency!==ref.currency || row.unit!==ref.unit ||
      !receipts.some(r=>r.entityId===row.factId && r.receiptId===proof.receiptId)) return null;
    confirmed.push(labels.get(row.fieldId));
  }
  if(!confirmed.length) return null;
  return {source:"advisor-partial-batch",modelTextSuppressed:true,verified:true,revisionId:current,
    text:["已記錄"+confirmed.join("、")+"。本輪預算未能保存。請先查看目前的預算，再告訴我想更改哪一項。",guide].filter(Boolean).join("\n\n")};
}

// A narrative is never evidence for a write. Failed plans may supply general
// explanations, but the operation summary must come from the audited turn.
export function independentAdvice({result,history=[],planning,operationText,paused=[],allowAsk=true}){
  if(result.providerIncomplete || !(result.adviceOnly || result.planInterrupted))return null;
  const raw=parseNarrative(result.final?.text);
  const docs=raw?.topic==="mortgageDocuments" || result.planAdvice==="mortgageDocuments";
  const gaps=advisorGaps(planning,history);
  const {analysis,ask,meta}=autonomousAnswer({raw,gaps,paused:pausedTopics(paused),history,allowAsk:allowAsk&&!docs});
  const guide=docs && !operationText?.includes("申請按揭前")?documentGuide({order:[...documents.keys()]}):null;
  const text=[operationText,guide,analysis,ask].filter(Boolean).join("\n\n");
  return text?{text,...meta,modelTextSuppressed:true,source:"advisor-independent",verified:false}:null;
}

function parseNarrative(text){
  if(typeof text!=="string")return;
  try{
    const raw=JSON.parse(text.trim().replace(/^```(?:json)?|```$/gu,""));
    if(raw && typeof raw==="object" && !Array.isArray(raw))return raw;
  }catch { /* Never relay unstructured model output. */ }
}

export function advisorAnswer({ result, snapshot, questions = [], outcome, history = [], audit, deferred = [],
  responseV4=autonomyEnabled(),responseV3=process.env.NORTHSTAR_ADVISOR_RESPONSE_V3==="1",responseV2=process.env.NORTHSTAR_ADVISOR_RESPONSE_V2==="1" }) {
  const tools = result.toolResults ?? [];
  const v5=process.env.NORTHSTAR_ADVISOR_AUTONOMY_V5==="1";
  const v4=(responseV4||v5) && result.executionPlanCompleted && !result.planInterrupted;
  const v3=(v4||responseV3) && result.executionPlanCompleted && !result.planInterrupted;
  const expanded = (responseV2||v3) && result.executionPlanCompleted && !result.planInterrupted;
  let plan = parseAdvisorPlan(result.final.text,expanded);
  let prose,authored;
  if(v3) {
    const raw=parseNarrative(result.final.text);
    if(raw && typeof raw==="object" && !Array.isArray(raw)){
      if(v4) authored=raw;
      prose=raw.analysis;
      const keys=arr=>Array.isArray(arr)?arr.filter(k=>prompts.has(k)&&k!=="none").slice(0,4):[];
      const clean={order:[],next:prompts.has(raw.next)?raw.next:"none",alternatives:keys(raw.alternatives),
        defer:[...new Set([...keys(result.planDeferred),...keys(v4?undefined:raw.defer)])].slice(0,4)};
      for(const k of ["ask","why","topic","order","explain","steps","guide","lead"]){
        if(raw[k]!==undefined && parseAdvisorPlan(JSON.stringify({...clean,[k]:raw[k]}),true)) clean[k]=raw[k];
      }
      plan=parseAdvisorPlan(JSON.stringify(clean),true);
    }
  }
  if(v4) plan={order:v5&&authored?.topic==="mortgageDocuments"?[...documents.keys()]:[],next:"none",defer:plan?.defer??[]};
  if (expanded && plan) plan.responseV2=true;
  if (expanded && ["allocation","variance"].includes(result.planAdvice) &&
      tools.some(t=>t.capabilityId==="cashflow.get_monthly_overview")) {
    plan={...plan, next:"none", order:[result.planAdvice]};
  }
  if((result.executionPlanCompleted || result.planInterrupted) && result.planAdvice==="mortgageDocuments" && !documentGuide(plan)){
    plan={...plan,order:[...(plan?.order??[]),...documents.keys()]};
  }
  if(result.planInterrupted && !result.providerIncomplete && !questions.length)
    return interruptionAnswer(result,snapshot,audit,plan,outcome);
  if (result.providerIncomplete || tools.some(t => t.status !== "ok")) return null;
  if (!tools.length) {
    if (result.proposedToolCalls?.length || !plan?.order.length || !plan.order.every(k => documents.has(k))) return null;
    return { text: [documentGuide(plan),guidance(plan.guide,new Set(["property"]))].filter(Boolean).join("\n\n"),
      source: "advisor-document-guide", modelTextSuppressed: true };
  }
  const { planning, plan: current } = snapshot;
  const revisionId = current.activeRevisionId;
  const ids = new Map(), blocks = new Map(), displayed = new Set();
  const comparisons = [], compared = new Set();
  const allocations = [];
  const currencies = new Set(), evidence = new Set(), missingCurrency=new Set();
  const add = (key, line) => blocks.set(key, [...(blocks.get(key) ?? []), line]);
  const verify = id => {
    const matching = planning.receipts.filter(x => x.entityId === id);
    const receipt = matching[0];
    if (matching.length !== 1 || !receipt?.receiptId) return false;
    ids.set(id, receipt.receiptId);
    return true;
  };
  const last = tools.at(-1);
  const update = result.executionPlanCompleted ?
    tools.find(t=>["cashflow.record_monthly_actual","cashflow.record_monthly_budget_batch"].includes(t.capabilityId))??last : last;
  const unchanged = update.result.status === "unchanged" && ["cashflow.record_monthly_budget_batch","cashflow.record_monthly_actual"].includes(update.capabilityId);
  const unchangedKind = update.capabilityId === "cashflow.record_monthly_actual" ? "actual" : "budget";
  if (questions.length && outcome?.status === "pending-captured" && outcome.readbackVerified &&
      questions.length === 1 && outcome.items.every(x => x.status === "pending-captured" &&
        planning.pendingMonthlyCashflowCaptures.some(c => c.captureId === x.captureId && c.status === "pending"))) {
    return { text: ["開支已放入待整理清單，暫時未計入收支。",documentGuide(plan),questions[0]].filter(Boolean).join("\n\n"),
      source: "advisor-pending", modelTextSuppressed: true };
  }
  if (questions.length || (outcome?.items?.length && !outcome.complete && !unchanged)) return null;
  let saved = false;
  for (const t of tools) {
    const row = t.result;
    if (t.capabilityId === "cashflow.list_pending_expenses") continue;
    const earlierWrite = t.capabilityId === "financial_facts.prepare_batch" && t !== last &&
      last.dataVersion === revisionId && row.planRevisionId === t.dataVersion && row.facts?.length &&
      row.facts.every(f => audit?.entries.some(e => e.id === f.factId && e.status === "saved" &&
        e.revisionId === t.dataVersion && e.capabilityId === t.capabilityId));
    if (!revisionId || (t.dataVersion !== revisionId && !earlierWrite)) return null;
    if (t.capabilityId === "planning.get_coverage" && row.readOnly && row.revisionId === revisionId) continue;
    if (["financial_facts.list", "financial_facts.prepare_batch"].includes(t.capabilityId)) {
      const write = t.capabilityId === "financial_facts.prepare_batch";
      const existing = write && result.executionPlanCompleted ? row.unchangedFacts ?? [] : [];
      if (write && (row.status !== "ok" || ((row.replayed || row.unchangedFacts?.length) && !existing.length))) return null;
      for (const fact of [...(row.facts ?? []),...existing]) {
        const f = planning.financialFacts.find(x => x.factId === fact.factId && x.status === "saved");
        if (!write && ["expired","not_yet_valid"].includes(fact.declaredValidityPeriod?.status)) return null;
        if (f?.fieldId === "as_is_low_season_monthly_income_self") {
          if ((f.cadence && f.cadence !== "monthly") ||
              planning.financialFacts.filter(x => x.status === "saved" && x.fieldId === f.fieldId).length !== 1) return null;
          evidence.add("lean");
        }
        const minor = f?.unit === "minor_currency_unit";
        if (!f || !labels.has(f.fieldId) || f.fieldId !== fact.fieldId || f.value !== fact.value ||
            f.unit !== fact.unit || typeof f.value !== "string" ||
            (minor ? !/^\d+$/.test(f.value) || f.currency === "JPY" : f.unit !== "currency_amount") ||
            !(f.currency===null && !minor && result.executionPlanCompleted) && !["HKD","USD","CAD","AUD","GBP","EUR","CNY","SGD","JPY"].includes(f.currency) || fact.currency !== f.currency || !/^\d+(\.\d{1,2})?$/.test(f.value) ||
            !verify(f.factId) || (write && !existing.includes(fact) && !row.receipts?.some(x => x.entityId === f.factId && ids.get(f.factId) === x.receiptId))) return null;
        if(f.currency===null) missingCurrency.add(labels.get(f.fieldId)); else currencies.add(f.currency);
        evidence.add(f.fieldId === "as_is_cash_on_hand" ? "liquidity" : "variable");
        if(f.fieldId.includes("income")) evidence.add("income");
        if (!displayed.has(f.factId)) add("facts", labels.get(f.fieldId) + " " + (f.currency===null ? money(f.value,false,"").trim()+"（幣別未提供）" : money(f.value, minor, f.currency)));
        displayed.add(f.factId);
      }
      saved ||= write && !row.replayed && row.facts?.length > 0;
      continue;
    }
    const read = t.capabilityId === "cashflow.get_monthly_overview";
    if (!read && !["cashflow.record_monthly_actual", "cashflow.record_monthly_budget_batch", "cashflow.resolve_expense_purpose_scope"].includes(t.capabilityId)) return null;
    if (!read && !unchanged && (!outcome?.complete || !outcome.readbackVerified)) return null;
    const replay = unchanged && t === update;
    if (replay && outcome && (outcome.status !== "unchanged" || !outcome.readbackVerified)) return null;
    if (unchanged && !read && (!replay || !row.unchangedIds?.length || row.unchangedIds.length !== row.unchangedCount)) return null;
    const wantsComparison = plan?.order.includes("variance") || plan?.steps?.includes("compareMonth");
    if (read && (row.planRevisionId !== revisionId || !/^\d{4}-(?:0[1-9]|1[0-2])$/u.test(row.month))) return null;
    const refs = read ? row.rows.flatMap(x => [x.budget, x.actual]).filter(Boolean) :
      unchanged ? row.unchangedIds.map(recordId => ({ recordId })) : row.records;
    for (const ref of refs ?? []) {
      const f = planning.monthlyCashflowRecords.find(x => x.recordId === ref.recordId && x.status === "saved");
      if (!f || !["HKD","USD","CAD","AUD","GBP","EUR","CNY","SGD","JPY"].includes(f.currency) ||
          f.flowType !== "expense" || !categories.has(f.categoryId) || !/^\d+$/u.test(f.amountMinor) ||
          (read && (ref.recordKind !== f.recordKind || ref.month !== f.month || ref.categoryId !== f.categoryId ||
            ref.currency !== f.currency || ref.flowType !== f.flowType || (ref.customLabel ?? null) !== (f.customLabel ?? null))) ||
          !verify(f.recordId) || (!replay && f.amountMinor !== ref.amountMinor) ||
          (replay && (f.recordKind !== unchangedKind || row.month !== f.month))) return null;
      if (!read && !unchanged && !outcome.items.some(x => x.recordId === f.recordId && x.receiptId === ids.get(f.recordId))) return null;
      const label = f.categoryId === "housing" && ["租金","供樓"].includes(f.customLabel) ? f.customLabel : categories.get(f.categoryId);
      const key = f.recordKind + ":" + (read ? row.month : f.month);
      currencies.add(f.currency);
      evidence.add("timing");
      if(["transport","household","childcare"].includes(f.categoryId)) evidence.add(f.categoryId);
      if(f.categoryId==="housing" && ["供樓","按揭供款"].includes(f.customLabel)) evidence.add("housing");
      evidence.add(f.recordKind);
      const line = label + " " + money(f.amountMinor, true, f.currency);
      const displayId = key + ":" + f.recordId;
      if (!displayed.has(displayId)) add(key, line);
      displayed.add(displayId);
    }
    if(read && plan?.order.includes("allocation") && !allocations.some(a=>a.month===row.month)){
      const allocation=budgetAllocation(buildMonthlyCashflowOverview(planning.monthlyCashflowRecords,row.month,revisionId));
      if(allocation && allocation.recordIds.every(id=>ids.has(id) && refs.some(r=>r.recordId===id))){
        const first=categories.get(allocation.first),second=categories.get(allocation.second);
        const difference=allocation.differenceMinor==="0" ? first+"和"+second+"的預算相同" :
          first+"比"+second+"多 "+money(allocation.differenceMinor,true,allocation.currency);
        add("allocation:"+row.month,"在列出的預算中，"+difference);
        allocations.push(allocation);
      } else add("allocation:"+row.month,"目前未能用同一幣別比較不同類別的預算");
    }
    if (read && wantsComparison && !compared.has(row.month)) {
      compared.add(row.month);
      const overview = buildMonthlyCashflowOverview(planning.monthlyCashflowRecords,row.month,revisionId);
      const observed = new Set(refs.map(r=>r.recordId));
      for (const item of overview.rows) {
        if (item.flowType !== "expense" || !item.budget && !item.actual) continue;
        const records = [item.budget,item.actual].filter(Boolean);
        if (!records.every(r => observed.has(r.recordId) && ids.has(r.recordId))) return null;
        const category = categories.get(item.categoryId);
        if (!category) return null;
        const description = item.varianceMinor === null ? (!item.budget ? "缺少當月適用的預算" :
          !item.actual ? "尚未有同月實際金額" : "幣別不同，未計算差額") :
          item.varianceStatus === "on_budget" ? "實際開支與預算相同" :
          (item.varianceStatus === "above_budget" ? "比預算多花 " : "比預算少花 ") + money(item.varianceMinor.replace(/^-/u,""),true,item.actual.currency);
        add("variance:"+row.month,category+" "+description);
        comparisons.push({month:row.month,version:overview.version,recordIds:records.map(r=>r.recordId),
          status:item.varianceStatus,varianceMinor:item.varianceMinor});
      }
    }
    saved ||= !read && !unchanged;
  }
  const reviews = reviewOptions(planning);
  const paused = pausedTopics([...deferred,...(v3?interviewMemory(history).deferred??[]:[]),...(plan?.defer??[])]);
  // Avoid following an unanswered liquidity question with another cash prompt on a simple save.
  if (result.executionPlanCompleted && result.planModelCalls === 1 && result.planAdvice==="none" &&
      !planning.financialFacts?.some(f=>f.status==="saved" && f.fieldId==="as_is_cash_on_hand") &&
      interviewMemory(history).asked.includes("cash")) paused.add("reserve");
  const available=advisorGaps(planning,history,reviews).filter(key=>!paused.has(key));
  const gaps=v3?relevantGaps(planning,available,result.planAdvice??"none"):available;
  const notice=v3?pauseNotice(plan?.defer??[],interviewMemory(history).deferred??[]):"";
  // Only re-rank model-nominated alternatives when the primary is unavailable.
  // Explicit silence is never overridden by the platform.
  const chooseNext=()=>{
    if(!plan || plan.next==="none") return null;
    if(!result.executionPlanCompleted) return selectGap(plan.next,gaps);
    if(plan.next==="incomeFlow" && gaps.includes("normalMonth") && evidence.has("lean")) return "normalMonth";
    const nominated=[plan.next,...(plan.alternatives??[])].find(k=>gaps.includes(k));
    if(nominated) return nominated;
    // If the save itself filled a requested gap, continue only a discovery interview.
    if(v3 && result.planAdvice==="discovery" && !paused.has(plan.next))
      return gaps.find(k=>["normalMonth","currency","mortgage","expenses","incomeFlow","cash","debts"].includes(k))??null;
    return null;
  };
  if (!ids.size) {
    if (tools.length !== 1 || last.capabilityId !== "planning.get_coverage" || !plan) return null;
    if(v4){
      const {analysis,ask,meta}=autonomousAnswer({raw:authored,gaps,paused,history});
      const text=[documentGuide(plan),analysis,notice,ask].filter(Boolean).join("\n\n");
      return text?{text,...meta,source:"advisor-coverage-question",modelTextSuppressed:true}:null;
    }
    const next = chooseNext();
    const {question,reviewEvidence}=followUp(plan,next,reviews,revisionId,planning.receipts);
    const text=[documentGuide(plan),notice,question].filter(Boolean).join("\n\n");
    return text ? {text,source:"advisor-coverage-question",modelTextSuppressed:true,
      reviewEvidence,questionDecision:questionDecision(plan,gaps,next)} : null;
  }
  const order = [...new Set([...(plan?.order ?? []), "facts", "budget", "actual", "variance"])];
  const lines = order.flatMap(kind => [...blocks].filter(([key]) => key.split(":")[0] === kind)
    .map(([key, values]) => (kind === "facts" ? "" : key.split(":")[1] + (kind === "budget" ? " 預算｜" : kind==="variance" ? " 比較｜" : kind==="allocation" ? " 預算分配｜" : " 實際開支｜")) + values.join("、") + "。"));
  const includesRead = tools.some(t=>["financial_facts.list","cashflow.get_monthly_overview"].includes(t.capabilityId));
  const intro = unchanged ? (saved?"已更新財務資料。":"")+(unchangedKind === "actual" ? "實際開支" : "預算金額") + "跟現有記錄相同，毋須再改。" :
    saved ? (includesRead ? "更新後，計劃中有以下記錄。" : "已記錄以下資料。") :
    comparisons.length ? "" : "目前計劃有以下記錄。";
  if (currencies.size > 1) evidence.add("currencies");
  if (result.executionPlanCompleted && evidence.has("timing") && plan?.explain?.includes("drawdown")) evidence.add("drawdown");
  if (evidence.has("variable") || evidence.has("liquidity")) evidence.add("drawdown");
  if (gaps.includes("mortgage")) evidence.add("housing");
  if (documentGuide(plan)) evidence.add("property");
  const next = !saved && tools.some(t=>t.capabilityId==="financial_facts.prepare_batch" || t.result.status==="unchanged") ? null : chooseNext();
  if(missingCurrency.size) {
    const ask=saved && !paused.has("currency") ? [...missingCurrency].join("、")+"的幣別未提供，請問用的是甚麼貨幣？" : null;
    return {text:[intro,...lines,documentGuide(plan),notice,ask].filter(Boolean).join("\n\n"),source:"advisor-verified-records",modelTextSuppressed:true,verified:true,recordIds:[...ids.keys()],receiptIds:[...ids.values()],revisionId,comparisons,allocations};
  }
  if(v4){
    const quiet=(!saved && !v5 && tools.some(t=>t.capabilityId==="financial_facts.prepare_batch"||t.result?.status==="unchanged")) ||
      (!v5 && ["allocation","variance","mortgageDocuments"].includes(result.planAdvice));
    const {analysis,ask,meta}=autonomousAnswer({raw:quiet?null:authored,gaps,paused,history});
    return {text:[intro,...lines,documentGuide(plan),analysis,notice,ask].filter(Boolean).join("\n\n"),
      ...meta,source:"advisor-verified-records",modelTextSuppressed:true,verified:true,recordIds:[...ids.keys()],
      receiptIds:[...ids.values()],revisionId,comparisons,allocations};
  }
  const previous = history.filter(m => m.role === "assistant").slice(-3).map(m=>m.content).join("\n");
  const intent=result.executionPlanCompleted ? (v3 ? result.planAdvice : plan?.topic ?? result.planAdvice) : null;
  // A previous verified declaration can support qualitative advice, never a new save claim.
  if (expanded && intent==="seasonal" && !evidence.has("lean")) {
    const lean = (planning.financialFacts ?? []).filter(f=>f.status==="saved" &&
      f.fieldId==="as_is_low_season_monthly_income_self");
    const fact=lean[0];
    if (lean.length===1 && fact.factId && fact.cadence==="monthly" && fact.temporalBasis==="current-state" &&
        !fact.validFrom && !fact.validTo && fact.currency && fact.unit==="minor_currency_unit" &&
        /^\d+$/u.test(fact.value) && planning.receipts.filter(r=>r.entityId===fact.factId &&
          r.entityType==="financial_fact" && r.receiptId).length===1) evidence.add("lean");
  }
  const repeatedAnalysis=!!plan?.analysis && previous.includes(plan.analysis);
  const analysis=v3 ? (unchanged || ["allocation","variance"].includes(result.planAdvice) ? null : suggestions(prose,previous)) : repeatedAnalysis ? null : expanded
    ? qualitativeAdvice(plan?.analysis,intent,evidence,previous)
    : advisorExplanation(plan?.analysis,intent,evidence);
  const analysisDisposition=analysis?"displayed":v3&&prose?"outside_contract":!plan ? "invalid_plan" : !plan.analysis ? "missing_or_invalid_field" :
    repeatedAnalysis ? "repeated" : analysis ? "displayed" : "outside_contract";
  const conditional=analysis || (previous.includes(plan?.guide) ? null : conditionalAdvice(plan?.guide,evidence,intent));
  const insights = (plan?.explain ?? []).filter(k => evidence.has(k) &&
    !(expanded && k==="timing" && ["retirement","seasonal"].includes(intent)) &&
    !(intent==="seasonal" && k==="timing") && !conditional).map(k => explanations.get(k))
    .filter(line => !previous.includes(line));
  const steps = (expanded && analysis ? [] : plan?.steps ?? []).flatMap(k => {
    if (result.executionPlanCompleted && (previous.includes(actions[k][0]) ||
        (k==="pension" && insights.includes(explanations.get("drawdown"))) ||
        (k==="baseline" && insights.includes(explanations.get("variable"))))) return [];
    if (k === "pension" && evidence.has("timing") && !evidence.has("drawdown") &&
        result.executionPlanCompleted) return ["看看退休後有哪些固定收入，再對照每月必要開支"];
    return evidence.has(actions[k][1]) && !(k==="compareMonth" && comparisons.length) ? [actions[k][0]] : [];
  });
  const guide=conditional ?? guidance(plan?.guide,evidence);
  if(intent==="seasonal" && evidence.has("lean") &&
      !guide && !steps.length && !insights.length){
    const line="淡季可以先把固定開支和可延後的項目分開，再看哪些支出需要用儲備補上。";
    if(!previous.includes(line)) insights.push(line);
  }
  if(!conditional && intent==="retirement" && !plan?.steps?.includes("pension") &&
      !insights.includes(explanations.get("drawdown")) && !previous.includes(explanations.get("drawdown")))
    insights.push(explanations.get("drawdown"));
  const suggestion=guide || (steps.length ? "可以先" + steps.map((step,i)=>i ? step : step.replace(/^再按/u,"按")).join("，") + "。" : null);
  if (suggestion && !previous.includes(suggestion)) insights.push(suggestion);
  if (documentGuide(plan)) insights.push(documentGuide(plan));
  const body = plan?.lead ? [...insights, ...lines] : [...lines, ...insights];
  const {question,reviewEvidence}=followUp(plan,next,reviews,revisionId,planning.receipts);
  return { text: [intro, ...body, notice, question].filter(Boolean).join("\n\n"),reviewEvidence,
    ...(v3&&analysis?{advisoryTextVerified:false,advisoryTextMayContainUnsupportedClaims:true}:{}),
    ...(v3||["seasonal","retirement"].includes(intent) ? {analysisDisposition} : {}),
    ...(guide && insights.includes(guide) ? {authoredGuide:analysis?"analysis":conditional?"conditional":"action"} : {}),
    source: "advisor-verified-records", modelTextSuppressed: true, verified: true,
    questionDecision: questionDecision(plan,gaps,next),
    recordIds: [...ids.keys()], receiptIds: [...ids.values()], revisionId, comparisons,allocations };
}
