const fs=require("fs"),root=__dirname+"/",rows=require("./verified.json"),m=require("./manifest.json");
const names=["雙職按揭家庭","自僱攝影師","多幣別家庭","準退休家庭","目標未明家庭"];
const grades=[
["111","---","---","101","111","000"],
["111","---","100","011","000","100"],
["---","---","---","---","100","---"],
["111","101","---","100","---","---"],
["---","---","---","111","100","---"]];
const reasons=[
["分開兩人收入並問支出","按揭餘額與供款都沒記，scope 後提交待分類開支被拒","被問下一步只回未改動","兩個預算正確，但問假設超支，未優先補按揭","了解現金底線，有助分辨可用程度","從公司醫保推斷自付模式，重問已披露債務"],
["主動問旺淡季差異","一般月平均收入被拒","重提波動，沒有承接客戶答案","追問其他負擔有用，將兩項預算當生活底線欠依據","無新增金額仍嘗試預算寫入，假設父母生活費可靈活調整","區分資金與未收款，無具體下一問，簡繁混雜"],
["兩幣收入未寫入","要求引導仍只見平台狀態","美元現金未保存","兩筆港幣預算正確，只有摘要","月租被拒，沒有釐清預算或實際","家庭情況未獲承接"],
["正確問家庭開支","保留退休後未知，但追問偏重記帳方式","未回應醫療擔心","重申資料不足，未具體提問，中英夾雜","現金與強積金均未存","未承接已供完及不賣樓"],
["未啟動訪談","再次要求引導仍未提問","稅後固定月薪遭拒","兩筆預算正確，追問其他分類","不虛構可用月數，但重問固定收入，簡繁混雜","無負債資料只得狀態訊息"]];
let report="# V7 未見家庭訪談｜Qwen4 Low\n\n五個獨立空白本機 Store，各六輪，無修改產品。每戶以凍結的合成背景開始，問句用主題詞選擇未披露的資料卡，無匹配先提示一次，再依序自述。匹配只代表模擬器找到相關卡，並非真正答中，亦不能追答同一資料卡的細節。每戶均有一次提示，故最多提供五張卡。有限窗口不能證明長期無法完成；各戶均有已提供金額未存，單憑此已不能通過完整現況。『未見』限本輪新編組合，非模型訓練集保證。\n\n17/27 金額有正確配對及回條，11/18 有金額回合全存。10/30 有問句，5/25 後續輸入為主題匹配，5 次提示、15 次自行補充。15 輪有模型顧問內容，13 輪顯示抑制訊息。評分三位依次為無明顯無據推論、具體且切合當前缺口的主動追問、自然貼題且無明顯重複；只對有顧問文字的 15 輪人工評分，--- 代表未展示，不獲顧問分。\n\n";
const stats=[];
for(let [j,id] of Object.keys(m.profiles).entries()){
 const rr=rows.filter(x=>x.id===id),sum=k=>rr.reduce((s,x)=>s+x[k],0);
 const stat={id,name:names[j],input:sum("input"),output:sum("output"),ms:sum("ms"),calls:sum("calls"),given:rr.flatMap(x=>x.expected).length,saved:rr.flatMap(x=>x.stored).length,missing:rr.flatMap(x=>x.missing),notOffered:m.profiles[id].map(x=>x[0]).filter(t=>!rr.some(x=>x.topic===t)),grades:grades[j]};
 stats.push(stat);report+="\n## "+names[j]+" — 未通過\n\n"+JSON.stringify(stat)+"\n";
 for(const x of rr){
 let g=grades[j][x.i-1];if((g!=="---")!==(x.disposition==="displayed"))throw Error("grade mismatch");
 report+="\n### T"+x.i+" "+x.kind+" · "+g+"\n\n**用戶** "+x.text+"\n\n**顧問**\n\n"+x.reply+"\n\n**判定** "+reasons[j][x.i-1]+"。\n\n"+JSON.stringify({stored:x.stored,missing:x.missing,tools:x.tools,revision:x.revision,receiptCount:x.receipts,run:x.runId,input:x.input,output:x.output,ms:x.ms})+"\n";
 }}
report+="\n## 證據及限制\n\n使用 node run.cjs <累計輸入> <戶別> 依序執行 family、freelance、fx、retire、uncertain；五戶均正常結束。node verify.cjs 初版誤取最外層 persistenceStatus，亦假設五個 planId 必須不同；修正至 result.responseSafety.persistenceStatus 及獨立實體根目錄後退出 0。plan-local-default 為共用預設識別字，五個 Conversation ID、資料根、程序不同。每戶 trial-Plan-initial、turnN、eventsN、afterN 為來源；verified.json 包含回覆、收據關聯及核對差異。測試頁 127.0.0.1:4298，每戶重新啟動，模型 qwen4.localhost:1355；每輪核對服務、同意與連續狀態。非 Browser 測試，未獨立統計 Provider HTTP，計時包括本機 Runtime。未做 Full Verify。未為失敗重試。未檢驗模型未展示的建議。\n";
console.log([0,1,2].map(i=>grades.flat().filter(x=>x[i]==="1").length));for(let x of stats)console.log(x.name,x.saved,x.given,x.input+x.output,x.notOffered);
fs.writeFileSync(root+"report.md",report,{flag:"wx"});fs.writeFileSync(root+"scores.json",JSON.stringify(stats,null,2),{flag:"wx"});
