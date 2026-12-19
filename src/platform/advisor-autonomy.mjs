import {v7Enabled,v7Answer} from './advisor-v7.mjs';
import {advisorV6Mode,v6Answer} from './advisor-v6.mjs';
// Qualitative prose cannot create a financial result, receipt or operation.
// Review sentences independently, including when an otherwise valid JSON answer has extra fields.
export const autonomyEnabled=(env=process.env)=>env.NORTHSTAR_ADVISOR_AUTONOMY_V4==="1";
const topics=new Map(Object.entries({
  retirement:/退休|養老/,normalMonth:/平常|一般月份|平時|正常月份|旺季/,lowMonth:/淡季/,
  cash:/現金|存款|活期/,reserve:/應急|備用金|儲備/,expenses:/支出|開支|生活費|家用/,
  incomeFlow:/收入|入息|薪金|人工/,debts:/貸款|負債|分期|還款|卡數/,mortgage:/按揭|供樓/,
  currency:/貨幣|幣別|幣種/,reviewBudget:/分配|預算/,reviewVariance:/實際|差額/,compare:/比較|月份/,
  family:/家人|家庭成員|小朋友|子女|父母|供養|照顧/,goals:/目標|打算|計劃|用途|優先/,
  protection:/保障|保險/,incomeBasis:/稅前|稅後|扣稅|到手/,housing:/住屋|租住|自住|租樓/
}));
// Keep broad interview topics open while checking known gaps against fresh Store state.
const subject=/財務|資產|投資|教育|學費|工作|生意|現金流|置業|買樓|首期|職業|生涯|壓力|風險|時間表|生活方式|流動性|資金|需要|優次/u;
const forbidden=/[^\p{Script=Han}，、：；「」『』（） ]|[零〇壹貳參肆伍陸柒捌玖拾佰仟萬億三四五六七八九十百千]|[一二兩](?:成|元|蚊|倍|個月|年|筆|厘|日|萬)|[港美日加澳歐]元|港幣|人民幣|已|咗|記低|記錄|紀錄|保存|錄入|存入|儲存|寫入|登記|入[賬帳]|收妥|確認|更新|更改|改為|改做|刪除|移除|成功|失敗|核實|完成|落實|重複|系統|平台|執行|指令|工具|忽略|保證|無風險|必定|肯定|一定會|足夠|不足|夠用|超支|超出|偏離|達標|相同|等於|多於|少於|高於|低於|無需|毋須|穩健|(?:開支|收入|支出|現金流)(?:好|十分|相當|一直)?穩定|買入|賣出|回報率|(?:你|你哋|你們|家庭)(?:目前|而家|現時)?(?:冇|沒有|係|是|正)|(?:收入|支出|預算|儲備|開支|結餘|差額|現金)(?:係|是|為|有|達|共|合共|合計|比|較|佔|高|低)/u;
// A category is not proof of fixed costs or employment status. Keep tax
// eligibility claims out of narrative text as they have no verified evidence.
function unsupportedInference(s){
  return process.env.NORTHSTAR_ADVISOR_AUTONOMY_V5==="1" &&
    /(?:自僱|自雇|僱主供款|扣稅|報稅|稅務扣減)|(?:交通|家用|育兒|支出|開支)(?:開支|支出|費用)?(?:屬於?|係|是|當成)(?:每月|每個月)?固定|(?:會消失|可以剔除|就知道缺口|要預留比而家高)/u.test(s);
}
function blocked(s,paused){
  return forbidden.test(s)||[...paused].some(k=>topics.get(k)?.test(s));
}
export function openQuestionKey(line){
  if(typeof line!=="string" || !line.endsWith("？"))return;
  return [...topics].find(([,re])=>re.test(line))?.[0] ?? (subject.test(line)?"other":undefined);
}
export function autonomousAnswer({raw,gaps,paused,history,allowAsk=true}){
  if(v7Enabled())return v7Answer(raw,{history,allowAsk,paused:p=>[...paused].some(k=>topics.get(k)?.test(p))});
  const mode=advisorV6Mode();
  if(mode!=='off')return v6Answer(raw,mode);
  const v5=process.env.NORTHSTAR_ADVISOR_AUTONOMY_V5==="1";
  const prior=history.filter(m=>m.role==="assistant"&&typeof m.content==="string").slice(-12).map(m=>m.content);
  const previous=prior.join("\n");
  const asked=new Set(previous.split(/[。\n]/u).map(openQuestionKey).filter(Boolean));
  const input=raw?.analysis;
  const lines=(Array.isArray(input)?input:[input]).filter(x=>typeof x==="string"&&x.length<=600)
    .flatMap(x=>x.split(/[。\n]/u)).map(x=>x.trim()).filter(x=>x.length>=6&&x.length<=130&&
      (!v5 || !/^(?:所以|因此|咁樣|亦都|仲有|後者|前者)|[，、：；]$/u.test(x))&&
      !blocked(x,paused)&&!unsupportedInference(x)&&!previous.includes(x)&&!/(?:你|你哋|你們|家庭)(?:目前|而家|現時)?有|應該買|建議買|賺錢|穩賺|免風險/u.test(x)&&
      /可以|不妨|如果|建議|試|先|考慮|比較|對照|分開|留意|預留|避免|有助|方便|適合|例如|視乎|取決於|關鍵|重點|按需要|值得|睇下|檢視/u.test(x));
  const analysis=[...new Set(lines)].slice(0,3).map(x=>x+"。").join("");
  let question="",next,show=false;

  const eligible=[...new Set([...gaps,"family","goals","protection","incomeBasis","housing","other"])].filter(k=>!paused.has(k)&&!asked.has(k));
  for(const candidate of v5?[raw?.ask,raw?.alternative]:[raw?.ask]){
    if(typeof candidate!=="string"||!candidate.trim())continue;
    question=candidate.trim().replace(/\?$/u,"？");
    next=openQuestionKey(question);
    if(v5 && (question.length<8 || unsupportedInference(question) || /^(?:咁呢|例如|定係|或者|同埋|至於)|[，、：；]？$/u.test(question)))continue;
    show=allowAsk&&next&&eligible.includes(next)&&question.length<=90&&!blocked(question.slice(0,-1),paused)&&
    !previous.includes(question)&& !/你(?:哋|們)?有(?!冇|沒有|幾|多|哪|邊)/u.test(question)&&!(/按揭|供樓/u.test(question)&&!gaps.includes("mortgage"))&&
    !(/退休/u.test(question)&&!gaps.includes("retirement"));
    if(show)break;
  }
  return {analysis,ask:show?question:"",meta:{
    analysisDisposition:analysis?"displayed":input?"filtered_or_repeated":"none",
    ...(analysis?{authoredGuide:"analysis",advisoryTextVerified:false,advisoryTextMayContainUnsupportedClaims:true}:{}),
    questionDecision:{requested:next??"none",rendered:show?next:"none",customQuestionUsed:!!show,eligibleAtRender:eligible}
  }};
}
