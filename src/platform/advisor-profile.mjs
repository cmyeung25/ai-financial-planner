// A projection, never a second source of balances. Presence does not imply completeness.
export function householdProfile(planning) {
  const facts=(planning.financialFacts??[]).filter(f=>f.status==="saved" && f.value!=null);
  const flows=(planning.monthlyCashflowRecords??[]).filter(r=>r.status==="saved");
  const active=new Set((planning.financialItems??[]).map(i=>i.currentRevisionId).filter(Boolean));
  const items=(planning.financialItemRevisions??[]).filter(i=>active.has(i.financialItemRevisionId)&&i.status==="active");
  const field=id=>facts.some(f=>f.fieldId===id);
  const has=kind=>items.some(i=>i.kind===kind);
  const expense=flows.filter(r=>r.flowType==="expense");
  const pending=planning.pendingMonthlyCashflowCaptures?.some(c=>c.status==="pending");
  const topics=[
    ["income","收入",facts.some(f=>f.fieldId.startsWith("as_is_monthly_income_"))||field("as_is_low_season_monthly_income_self")||flows.some(r=>r.flowType==="income"),has("income")],
    ["expenses","每月開支",field("as_is_monthly_expenses_total")||expense.length>0,has("expense")],
    ["budget","支出預算",expense.some(r=>r.recordKind==="budget")],
    ["actual","實際支出",expense.some(r=>r.recordKind==="actual")],
    ["cash","手頭現金",field("as_is_cash_on_hand"),items.some(i=>i.kind==="asset"&&i.category==="cash")],
    ["assets","其他資產",false,items.some(i=>i.kind==="asset"&&i.category!=="cash")],
    ["debts","負債",false,has("liability")]
  ].map(([id,label,known,item])=>({id,label,status:known?"recorded":item?"listed":"unknown"}));
  return {topics,pending:!!pending,seasonal:field("as_is_low_season_monthly_income_self"),
    mortgage:items.some(i=>i.kind==="liability"&&i.category==="mortgage"),
    multiCurrency:new Set([...facts,...flows,...items].map(r=>r.currency).filter(Boolean)).size>1};
}

const names={cash:"手頭現金",reserve:"應急儲備",expenses:"每月開支",incomeFlow:"收入",debts:"貸款與還款",
  mortgage:"按揭供款",retirement:"退休生活費",normalMonth:"平常月份收入",lowMonth:"淡季收入",currency:"日常幣別",compare:"預算比較"};
const pauseLine=k=>names[k]+"可以稍後再談。";
export function recalledPauses(content) {
  const lines=content.split("\n");
  return Object.keys(names).filter(k=>lines.includes(pauseLine(k)));
}
export function pauseNotice(keys,prior) {
  return keys.filter(k=>Object.hasOwn(names,k)&&!prior.includes(k)).map(pauseLine).join("\n");
}

export function relevantGaps(planning,gaps,topic) {
  const profile=householdProfile(planning);
  const eligible=gaps.filter(k=>{
    if(k==="mortgage") return profile.mortgage;
    if(k==="lowMonth") return !topic || topic==="seasonal";
    if(k==="retirement") return !topic || topic==="retirement";
    if(k==="reserve") return profile.topics.some(t=>t.id==="cash"&&t.status==="recorded");
    return true;
  });
  const priority=[profile.seasonal&&"normalMonth",profile.multiCurrency&&"currency",profile.mortgage&&"mortgage",
    topic==="seasonal"&&"lowMonth",topic==="retirement"&&"retirement","incomeFlow","expenses","cash","debts"];
  return [...new Set([...priority.filter(k=>eligible.includes(k)),...eligible])];
}

// Treat each suggestion separately. No model text is used for financial results.
const unsafe=/[^\p{Script=Han}，、嘅]|[零〇壹貳參肆伍陸柒捌玖拾佰仟萬億三四五六七八九十百千]|兩(?!類)|一(?!起)|已|未|沒有|冇|咗|記低|紀錄|存檔|儲存|登記|成功|失敗|確認|夠用|相同|相等|符合|低於|高於|多於|少於|無需|毋須|為零|為負|安全|穩健|入庫|收妥|存[入咗好低]|寫入|記錄|保存|入[賬帳]|更新|改為|確定|保證|達標|足夠|不足|超出|超支|偏離|結餘為|等於|必定|一定|買入|賣出|建議投資/u;
export function suggestions(raw,previous) {
  const lines=(Array.isArray(raw)?raw:[raw]).filter(v=>typeof v==="string").slice(0,3)
    .flatMap(s=>s.normalize("NFKC").replaceAll(",","，").split("。")).map(s=>s.trim())
    .filter(s=>s.length>=8&&s.length<=96&&!unsafe.test(s)&&!previous.includes(s)&&
      /^(?:可以先|不妨|試下|試試|先把|先將|先看|先睇|如果[^，]+，可以)/u.test(s)&&
      /收入|開支|支出|生活費|現金|儲備|還款|供款|預算|幣別|匯率|房貸|按揭|退休|家用|資金/u.test(s));
  return [...new Set(lines)].slice(0,2).map(s=>s+"。").join("");
}
