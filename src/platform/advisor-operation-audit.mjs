import { MONTHLY_CASHFLOW_CATEGORY_SOURCE_TERMS } from "../domain/monthly-cashflow-planning.mjs";

// Independent observation, never authorization. A numeric match cannot establish user intent.
const money = /(?:(HKD|USD|CNY|AUD|CAD|GBP|EUR|JPY|SGD|HK\$|港元|港幣|美元|人民幣)\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(萬|万)?\s*(港元|港幣|美元|人民幣|HKD|USD|CNY|AUD|CAD|GBP|EUR|JPY|SGD|蚊|元)?/giu;
const codes = { "HK$":"HKD", 港元:"HKD", 港幣:"HKD", 美元:"USD", 人民幣:"CNY" };
function cents(value) {
  const [whole, part = ""] = String(value).replaceAll(",", "").split(".");
  return /^\d+$/.test(whole) && /^\d{0,2}$/.test(part) ? BigInt(whole)*100n + BigInt(part.padEnd(2,"0")) : null;
}

// A qualifier must be adjacent to the income label. A joint statement
// or a mention of a relative elsewhere in the sentence is not ownership.
function incomeOwner(context) {
  const label = context.match(/^(?:每月\s*)?(我本人|本人|我|太太|老婆|妻子|丈夫|老公|伴侶|家庭|全家)\s*(?:的|嘅)?\s*(?:每月|平均每月)?(?:收入|月薪|薪金|月入)\s*[為係是約共：: ]*$/u);
  if (!label) return null;
  if (["家庭","全家"].includes(label[1])) return "household";
  return ["本人","我","我本人"].includes(label[1]) ? "self" : "partner";
}
const owners = new Map([
  ["as_is_monthly_income_self","self"], ["as_is_low_season_monthly_income_self","self"],
  ["as_is_monthly_income_partner","partner"], ["as_is_monthly_income_household","household"],
  ["as_is_monthly_income_household_combined","household"]
]);
// Compare only explicit, local, unambiguous qualifiers. Never classify or write a transaction here.
function sourceConstraints(clause) {
  const context = clause.trim();
  const income = /收入|月薪|薪金|退休金|月入/u.test(context);
  const owner = incomeOwner(context);
  const cash = /手頭現金|現金餘額/u.test(context);
  const categories = Object.entries(MONTHLY_CASHFLOW_CATEGORY_SOURCE_TERMS.expense)
    .filter(([,terms])=>terms.some(term=>context.includes(term))).map(([key])=>key);
  const expense = !income && !cash && categories.length === 1 ? categories[0] : null;
  const kind = /實際/u.test(context) === /預算/u.test(context) ? null : context.includes("實際") ? "actual" : "budget";
  const period = context.match(/(\d{4})\s*(?:年|-)\s*(1[0-2]|0?[1-9])(?:\s*月|\b)/u);
  const month = period ? period[1]+"-"+period[2].padStart(2,"0") : null;
  return row => {
    if (row.captureId) return !kind && !income && !cash;
    if (owner && owners.get(row.fieldId) !== owner) return false;
    if (income && !cash && !(row.flowType==="income" || row.fieldId?.includes("income"))) return false;
    if (cash && !income && row.fieldId !== "as_is_cash_on_hand") return false;
    if (expense && (row.flowType !== "expense" || row.categoryId !== expense)) return false;
    if (row.recordId && ((kind && kind !== row.recordKind) || (month && month !== row.month))) return false;
    return true;
  };
}

export function auditAdvisorOperations({text, messageId, before, snapshot, result}) {
  const p = snapshot.planning;
  const prior = new Set(before.planning.receipts.map(r => r.receiptId));
  const rows = [...p.financialFacts, ...p.monthlyCashflowRecords, ...p.pendingMonthlyCashflowCaptures];
  const entries = [];
  for (const t of result.toolResults ?? []) {
    if (t.status !== "ok") continue;
    const data = t.result ?? {};
    for (const ref of [...(data.facts ?? []), ...(data.records ?? []), ...(data.captures ?? [])]) {
      const id = ref.factId ?? ref.recordId ?? ref.captureId;
      if (!id || entries.some(e => e.id === id)) continue;
      const row = rows.find(r => (r.factId ?? r.recordId ?? r.captureId) === id);
      const receipt = p.receipts.find(r => r.entityId === id && r.receiptId && !prior.has(r.receiptId));
      if (!receipt || !row || !["saved","pending"].includes(row.status)) continue;
      const valid = ref.currency === row.currency && (row.factId ?
        ref.fieldId === row.fieldId && ref.value === row.value && ref.unit === row.unit && data.receipts?.some(r => r.receiptId === receipt.receiptId && r.entityId === id) :
        ref.amountMinor === row.amountMinor && (row.captureId ? ref.label === row.label :
          ref.categoryId === row.categoryId && (ref.month ?? data.month) === row.month &&
          (ref.recordKind ?? data.recordKind) === row.recordKind));
      entries.push({id, receiptId:receipt.receiptId, toolCallId:t.toolCallId ?? null, capabilityId:t.capabilityId, revisionId:t.dataVersion,
        status:valid ? row.status : "mismatch", row});
    }
  }
  const spans = [];
  for (const match of text.matchAll(money)) {
    const [,prefix,amount,scale,suffix] = match;
    // A bare number next to a financial label deserves inspection too. This never selects a write.
    const left = text.slice(Math.max(0, match.index - 48),match.index).split(/[，,。；;、\n]/u).at(-1);
    const right = text.slice(match.index+match[0].length);
    const cashAfter=/^\s*現金(?:[，,。；;、\s]|$)/u.test(right);
    const incomeAfter=/^\s*收入(?:[，,。；;、\s]|$)/u.test(right);
    if (!prefix && !suffix && !scale && !cashAfter && !incomeAfter &&
        (!/(?:收入|月薪|薪金|家用|交通|租金|房租|供樓|開支|支出|預算|現金|存款|保費|學費|退休金|實際|花咗)(?:費|金額|總額)?[為係是約共每月改做至：: ]*$/u.test(left) ||
          /^(?:[年月日時歲期筆個%％折]|[-/]\d)/u.test(right))) continue;
    const unit = (prefix ?? suffix ?? "").toUpperCase();
    const currency = codes[unit] ?? (/^[A-Z]{3}$/.test(unit) ? unit : null);
    const minor = cents(amount) * (scale ? 10000n : 1n);
    const sameAmount = row => (!currency || row.currency === currency) &&
      (row.factId ? (row.unit === "currency_amount" ? cents(row.value) === minor :
        row.unit === "minor_currency_unit" && row.currency !== "JPY" && /^\d+$/.test(row.value) && BigInt(row.value) === minor)
        : BigInt(row.amountMinor) === minor);
    const incomeLabel=incomeAfter ? left.trim().replace(/有$/u,"").replace(/^每月我(?=太太|老婆|伴侶|老公|丈夫)/u,"每月").replace(/^我(?=太太|老婆|伴侶|老公|丈夫)/u,"")+"收入" : left;
    const compatible = sourceConstraints(cashAfter ? "手頭現金" : incomeLabel);
    const byAmount = entries.filter(e => e.status !== "mismatch" && sameAmount(e.row));
    const candidates = byAmount.filter(e=>compatible(e.row));
    const existing = rows.some(row => row.status === "saved" && sameAmount(row) && compatible(row) &&
      p.receipts.some(r => prior.has(r.receiptId) && r.entityId === (row.factId ?? row.recordId)));
    spans.push({start:match.index,end:match.index+match[0].trimEnd().length, existing,
      incompatible:byAmount.length>0 && !candidates.length, candidates:candidates.map(e=>e.id)});
  }
  const observations = spans.map(({start,end,candidates,existing,incompatible}) => {
    const unique = candidates.length === 1 && spans.filter(s => s.candidates.includes(candidates[0])).length === 1;
    return {start,end,status:unique ? "amount-correlated" : candidates.length ? "ambiguous" :
      incompatible ? "source-conflict" : existing ? "existing-value-only" : "unmatched",
      ...(unique ? {entityId:candidates[0]} : {})};
  });
  return {messageId, revisionBefore:before.plan.activeRevisionId, revisionAfter:snapshot.plan.activeRevisionId,
    observations, entries:entries.map(({row,...safe})=>safe)};
}

export function auditNotice(audit) {
  if (audit.entries.some(e=>e.status === "mismatch")) return "有操作結果與目前資料不符，請查看財務資料核對。";
  const conflicts = audit.observations.flatMap((o,i)=>o.status==="source-conflict" ? [i+1] : []);
  if (conflicts.length) return "第 " + conflicts.join("、") + " 筆金額與記錄相同，但歸屬、類別、用途或月份可能不符。請在 Canvas 的「財務資料」查看及更正。";
  const gaps = audit.observations.flatMap((o,i)=>o.status === "amount-correlated" ? [] : [i+1]);
  if (!gaps.length) return "";
  if (audit.observations.every(o=>o.status === "existing-value-only")) return "已有相同金額的記錄，本輪未核實有新變動。";
  const subject = audit.observations.length === 1 ? "這筆金額" : "第 " + gaps.join("、") + " 筆金額";
  return subject + "未能對應到本輪新增或更新的記錄。若只是查詢或重述，毋須再輸入。";
}
