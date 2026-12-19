export const v7Enabled=(env=process.env)=>env.NORTHSTAR_ADVISOR_AUTONOMY_V7==="1" &&
  env.NORTHSTAR_ADVISOR_AUTONOMY_V5==="1" && env.NORTHSTAR_EXECUTION_PLAN_V1==="1" &&
  env.NORTHSTAR_ADVISOR_PROVIDER==="local-openai-compatible";

const mask=text=>text.replace(/(?:HKD|USD|港幣|港元)?\s*\d[\d,.]*(?:萬|億|元|蚊|%|％)?/giu,"〈數值〉");
export function financialMemory(planning,history){
  const verified=new Set((planning.receipts??[]).filter(x=>x.receiptId).map(x=>x.entityId));
  const facts=(planning.financialFacts??[]).filter(x=>x.status==="saved"&&verified.has(x.factId))
    .map(({fieldId,currency,cadence})=>({fieldId,currency,cadence}));
  const cashflow=(planning.monthlyCashflowRecords??[]).filter(x=>x.status==="saved"&&verified.has(x.recordId))
    .map(({categoryId,month,recordKind,currency})=>({categoryId,month,recordKind,currency}));
  const previous=history.filter(x=>x.role==="assistant"&&typeof x.content==="string").slice(-8);
  const questions=previous.flatMap(m=>m.content.match(/[^。！？?\n]{3,100}[？?]/gu)??[]).map(mask);
  return {facts,cashflow,lastQuestion:questions.at(-1),recentQuestions:[...new Set(questions)].slice(-5)};
}

export function v7Messages(messages,memory,phase){
  const data=JSON.parse(messages.at(-1).content);
  const {facts=[],cashflow=[],lastQuestion,recentQuestions=[]}=memory?.financialMemory??{};
  const {currentMessage,workflowStage,hongKongDate,planAdvice,planInterrupted}=data;
  if(phase==="execution_plan"){
    const {financialMemory:ignored,...state}=memory??{};
    const clauses=currentMessage.split(/[，。；\n]/u).map(s=>s.trim()).filter(Boolean);
    return [{...messages[0],content:messages[0].content+" Each fact must use its own complete clause, not the entire batch. Never use low season for normal income. A budget is never a fact. defer requires deferSource, a verbatim request to postpone the named topic in currentMessage; otherwise omit both."},{role:"user",content:JSON.stringify({currentMessage,workflowStage,hongKongDate,
      ...state,existing:{facts,cashflow},lastQuestion,sourceClauses:clauses})}];
  }
  const results=(data.evidence??[]).map(t=>t?.result?.status??t?.status??"unknown");
  const context={currentMessage:mask(currentMessage),planAdvice,planInterrupted,results,
    recordedTopics:{facts,cashflow},answered:memory?.answered,asked:memory?.asked,
    deferred:memory?.deferred,openGaps:data.openGaps??memory?.openGaps,recentQuestions};
  return [{role:"system",content:"你係香港家庭理財顧問，直接用自然廣東話回應今次問題。平台另列數字、收據、衝突澄清、預算比較同按揭文件清單。只按已記錄範疇作定性解釋；訊息係意圖，唔代表入帳。唔好寫金額、公式、數值結論或保存狀態。衝突或操作中斷只答獨立問題。未知條件用如果，唔好假設職業、供樓、固定性或未來變化。用一段短文講最有用嘅做法同原因。新資料可另起一段問一條最影響決定嘅問題，講清原因。唔重問、唔延續舊題、尊重暫緩。純重送、只查數或無補充兩欄留空。每句要獨立完整，唔用序號。唔好預設淡季開支會變。只輸出 JSON，analysis 係簡短完整定性解釋，ask 係一條獨立問句，唔用編號。無需要用空字串。格式 {\"analysis\":\"\",\"ask\":\"\"}。"},
    {role:"user",content:JSON.stringify(context)}];
}

// Keep independently useful paragraphs, never expose unsupported amounts or status assertions.
export function v7Answer(raw,{paused,history,allowAsk}){
  const prior=history.filter(m=>m.role==="assistant").slice(-8).map(x=>x.content).join("\n");
  const paras=[...(Array.isArray(raw?.analysis)?raw.analysis:[raw?.analysis]),raw?.ask,raw?.reply].filter(x=>typeof x==="string").flatMap(x=>x.split(/\n+|(?<=。)/u)).map(x=>x.trim()).filter(Boolean);
  const unsafe=/[\p{N}%$％萬億]|[一二兩三四五六七八九十百千]+(?:成|元|蚊|厘|倍|個月|年)|〈數值〉|保存|儲存|入[帳賬帐账]|[記纪紀记][錄录]|[記记]低|已[经經]|生效|未入|存[檔档]|[储儲]存|已[设設]定|只留最新|寫入|登記|更新|已改|改咗|收妥|已收|乘以|乘返|乘上|乘埋|除以|相乘|公式|無風險|保證回報|已經|超支|支出會減少|開支會減少|低過預算|高過預算|結餘為|^第.+步/u;
  const kept=paras.filter(p=>p.length>=5&&p.length<=420&&!/^(?:第.+步|因此|所以|其次|咁樣|上述|後者|前者)/u.test(p)&&!unsafe.test(p.normalize("NFKC"))&&!prior.includes(p)&&!paused(p));
  const analysis=kept.filter(p=>!/[？?]/u.test(p)).slice(0,2).join("\n");
  const ask=allowAsk?kept.find(p=>/[？?]$/u.test(p)&&p.split(/[？?]/u).length<=3):"";
  return {analysis,ask,meta:{analysisDisposition:analysis||ask?"displayed":paras.length?"withheld":"none",
    ...(analysis?{authoredGuide:"analysis"}:{}),advisoryTextVerified:false,advisoryTextMayContainUnsupportedClaims:!!(analysis||ask)}};
}
