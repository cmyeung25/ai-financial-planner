import { buildMonthlyCashflowOverview, budgetAllocation } from "../domain/monthly-cashflow-planning.mjs";

// Closed grammar for model-authored questions. Each subject has one answer
// type. No numbers, assertions, record labels or user-supplied names.
const amount = "(?:大約|大概|通常|平均|大致|每月)?(?:有|要|需要|要預留|可以用|係|是|想預留|打算預留|要還|要供)?(?:大約|大概)?(?:多少|幾多)(?:錢|元|蚊)?";
const list = "(?:有|包括)?(?:哪些|邊啲)(?:項目|開支)?";
const mortgage = ["每月按揭供款|每月供樓|每月房貸供款",amount];
const questions = new Map([
  ["mortgage",mortgage],["mortgagePayment",mortgage],
  ["normalMonth",["一般月份的每月收入|一般月份每月收入|一般月份收入|平常月份嘅收入|平常月份的收入|平常月份收入|平時每月收入|平時每月嘅收入|平常月份每月收入|正常月份每月收入|一般月份的收入|一般月份嘅收入|平常每月收入",amount]],
  ["incomeFlow",["家庭每月收入|每月可用收入|每月家庭收入|每月可用作家用的收入|一般月份可用作家用嘅收入|平時每月可用收入",amount]],
  ["cash",["可以隨時動用的現金|可動用的存款|手頭現金|隨時用到嘅現金",amount]],
  ["reserve",["應急儲備|應急錢|應急金|想留起嘅應急錢|想預留的應急金|打算預留的應急金",amount]],
  ["debts",["每月還款|每月貸款還款|每月還款額|每月貸款還款額|每月貸款供款|每月分期還款",amount]],
  ["expenses",["每月固定開支|每月必付開支|每月固定支出|每月必要支出|每月必要開支|每月基本生活費",amount+"|"+list]],
  ["retirement",["退休後每月必要開支|退休後每月生活費|退休後每月基本開支|退休後每月必要支出|退休後每月基本生活費|退休後每月必須支付的開支|退休後每個月嘅基本生活費|退休後每月一定要畀嘅開支",amount+"|"+list]],
  ["lowMonth",["淡季扣除成本後每月可用收入|淡季扣咗成本後每月可用收入",amount]],
  ["currency",["日常開支|日常使費|平時買嘢","(?:通常|主要)?(?:用|使用)(?:哪種|邊種)(?:貨幣|幣別)(?:付款|支付)?"]]
].map(([key,[subject,end]])=>[key,new RegExp("^(?:想了解一下，|想問下，|想問一下，|想問問，|請問|請問，)?(?:你們|你哋|你)?(?:的|嘅)?(?:"+subject+")(?:"+end+")？$","u")]));

const purposes = new Map([
  ["每月收支",["incomeFlow","expenses","debts","mortgage","mortgagePayment","reviewBudget"]],
  ["供樓後的生活費",["mortgage","mortgagePayment","expenses"]],
  ["淡季的生活費",["lowMonth","expenses","cash","reserve","incomeFlow"]],
  ["淡季同平時嘅收入",["normalMonth","lowMonth","incomeFlow"]],
  ["淡旺季的收入差距",["normalMonth","lowMonth"]],
  ["淡季的現金流",["normalMonth","expenses","debts","cash","reserve"]],
  ["每月的還款負擔",["debts"]],
  ["退休後嘅基本生活費",["retirement","incomeFlow","cash","reserve"]],
  ["退休後的生活費",["retirement","incomeFlow","cash","reserve"]],
  ["不同幣別的支出",["currency"]],
  ["應急儲備",["cash","reserve","expenses","retirement","lowMonth"]],
  ["預算與實際開支的差額",["compare","reviewVariance"]],
  ["每月預算的分配",["expenses","reviewBudget"]]
]);

// Keep the topic anchored to the eligible gap, including on history replay.
const openQuestions = new Map([
  ["retirement", /^(?:你)?(?:預計|估計|覺得)?退休後(?:，)?(?:你)?(?:每月|每個月)?(?:的|嘅)?(?:基本生活費|必要開支|必要支出|生活費|必須支付的開支)(?:，)?(?:你)?(?:初步|預計|大概|大約|主要)?(?:會|想|需要|要)?(?:包括|有|預留|優先支付|支付|係|是)?(?:哪些|哪幾類|邊幾類|邊啲|幾多|多少)(?:項目|開支|錢|類別)?？$/u],
  ["normalMonth", /^(?:你)?(?:平時|平常月份|一般月份|正常月份)(?:，)?(?:你)?(?:每月|每個月)?(?:嘅|的)?(?:收入|入息)(?:，)?(?:大概|大約|通常)?(?:有|係|是)?(?:幾多|多少)(?:錢)?？$/u],
  ["expenses", /^(?:你)?(?:每月|每個月)(?:嘅|的)?(?:必要開支|固定支出|基本生活費)(?:，)?(?:主要|大約)?(?:包括|有|係|是)?(?:哪些|哪幾類|邊幾類|邊啲|幾多|多少)(?:項目|開支|錢)?？$/u]
]);

// Anchored to a single gap so an assistant question can be recognised on reopen.
const conversational=new Map([
  ["cash","隨時可以動用嘅現金|手頭可動用嘅現金|可以即時動用的存款"],
  ["expenses","每月固定開支|每個月一定要畀嘅開支|每月必要開支|每月生活費"],
  ["incomeFlow","每月可以用作家用嘅收入|每月家庭收入|每月可支配收入"],
  ["mortgage","每月供樓開支|每月按揭供款"],
  ["reserve","想留起嘅應急金|應急儲備"],
  ["debts","每月需要還嘅貸款|每月還款額"]
].map(([key,subject])=>[key,new RegExp("^(?:想問下，|想了解一下，)?(?:你哋|你們|你)?(?:屋企|家庭)?(?:嘅|的)?(?:"+subject+")(?:，)?(?:你|你哋)?(?:通常|大概|預計|大約|平均)?(?:會|要|有|係|是|想|需要)?(?:預留|預|用|還|供)?(?:幾多|多少)(?:錢|蚊|元)?？$","u")]));

export function authoredQuestion(key, text, expanded=false) {
  return typeof text === "string" && text.length <= 48 && text.endsWith("？") &&
    (questions.get(key)?.test(text) || (expanded && (openQuestions.get(key)?.test(text)||conversational.get(key)?.test(text)))) ? text : null;
}

export function interviewText(plan, key, fallback) {
  if (!key || plan?.next !== key) return fallback;
  const question = authoredQuestion(key, plan.ask, plan.responseV2) ?? fallback;
  if (plan.responseV2 && typeof plan.why==="string" && plan.why.length<=36) {
    const goal=plan.why.replace(/。$/u,"");
    const topic=goal.match(/^(?:方便|想|為咗|為了)(?:先)?(?:了解|比較|安排|估算|評估|掌握|睇清楚|對照|檢視)(?:你)?(退休後|淡季)(?:每月)?(?:的|嘅)?(?:生活費|必要開支|收入差距|現金流|資金缺口|儲備需要|收支)$/u);
    if (topic && (topic[1]==="退休後" ? key==="retirement" : ["normalMonth","lowMonth"].includes(key))) return goal+"，"+question;
  }
  const purpose = typeof plan.why === "string" && plan.why.length <= 36 &&
    plan.why.match(/^(?:為了|方便|想先|想|想幫你|為咗|想同你)(?:整理|比較|了解|安排|檢視|對照|睇清楚)([\p{Script=Han}]+)$/u);
  if (!purpose || !purposes.get(purpose[1])?.includes(key)) return question;
  // A fallback may already have its own purpose. Preserve its question only.
  const body = key==="normalMonth" && question===fallback ? question.split("，").at(-1) : question;
  return plan.why+"，"+body;
}

export function alreadyAsked(key, fallback, prior) {
  return prior.some(({content}) => typeof content === "string" &&
    (content.includes(fallback) || content.split(/[。！\n]/u).some(line =>
      authoredQuestion(key,line,true) || authoredQuestion(key,line.split("，").at(-1),true) ||
      authoredQuestion(key,line.split("，").slice(1).join("，"),true))));
}

// A review invitation is not a financial result. Only offer a review that
// the existing monthly engine can support from current receipted records.
export function reviewOptions(planning) {
  const records = planning.monthlyCashflowRecords ?? [];
  if (planning.pendingMonthlyCashflowCaptures?.some(c=>c.status==="pending")) return [];
  const receipts = new Map();
  for(const r of planning.receipts ?? []) if(r.receiptId) receipts.set(r.entityId,(receipts.get(r.entityId)??0)+1);
  const usable = r => r && receipts.get(r.recordId)===1 && r.currency && /^\d+$/.test(r.amountMinor);
  const months = [...new Set(records.filter(r=>r.status==="saved" && r.flowType==="expense" &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)).map(r=>r.month))].sort().reverse();
  const options = new Map();
  for(const month of months) {
    const overview=buildMonthlyCashflowOverview(records,month);
    const rows=overview.rows.filter(r=>r.flowType==="expense");
    const matches=rows.filter(r=>r.varianceMinor!==null && usable(r.budget) && usable(r.actual));
    if(matches.length && !options.has("reviewVariance")) options.set("reviewVariance",{
      month,records:matches.flatMap(r=>[r.budget,r.actual])});
    if(!options.has("reviewBudget")){
      const budgets=rows.map(r=>r.budget).filter(Boolean);
      if(budgetAllocation(overview) && budgets.every(usable)) options.set("reviewBudget",{month,records:budgets});
    }
    if(options.size===2) break;
  }
  return [...options].map(([key,value])=>({key,...value}));
}
