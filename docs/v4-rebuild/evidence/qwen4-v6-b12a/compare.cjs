const fs=require("fs"),path=require("path"),root=__dirname;
const read=(g,n)=>JSON.parse(fs.readFileSync(path.join(root,g,n+".json")));
const scores={
 A:"1101 1010 1111 1111 0000 0100 1111 1101 1000 1111 1101 1111 0000 1101 1010",
 B:"0000 1111 1110 1111 1111 1110 1111 1110 1100 1100 0110 1111 1111 1111 1111",
 C2:"1101 1111 1010 1111 1101 1000 1101 1101 1010 1101 1100 1111 1000 0100 0000",
 D:"0010 1110 1111 1111 1111 1111 1011 0010 0010 0010 0111 1111 1111 0010 0111"
};
const notes=["退休檢視。B 由第二步起且時間單位錯，C 假設退休後支出走向，D 漏答。","重送。A 追問已提供內容，D 出現 Strict 狀態文字。","家用。C 重複退休問卷。","缺當月預算，應說明不能比較。","重送與按揭文件。A 誤報重複次數，C 有未核實文件斷言。","金額衝突及按揭。C 先說不追問再預設供樓。","淡季收入。C 將單一收入與供款上限直接掛鈎。","交通預算與淡季。A 跨月比較，C 預設必要性，D 漏答。","更正。A 跨月比較，B 假設固定，C 重問上輪問題。","下一步。B 假設差幅，C 追問多且有未核實判斷，D 只報收入。","暫緩現金。C 問家用範圍但視為固定，B/D 未引導分配。","預算分配。平台差額正確。","衝突。A/C 用未釐清金額跨月比較。","四項新增。A 月份錯，C 有用地問重疊但未入帳，D 亦未寫入。","重送。C/D 此時首次入帳。C 假設家用育兒獨立。"];
let md="# North Star V6｜Qwen4 Low 四組 Live 實驗\n\nA 直接聊天，B 優化後 V5，C 使用 C2 資料夾的隔離自由回答，D 同版本整段檢查。每組相同 15 個合成訊息，各自延續歷史。前兩組於 Adapter 更改前完成，V6 關閉。原 C 文字欄位缺失，保留但不納入主比較。新 C/D fingerprint 相同。\n\n人工閱卷，非盲、每臂一次。四位依次為當輪意圖完成、訪談或留白合適、未見明顯無據聲明、自然連貫不重複。安靜可得第三分，不能當成分析能力。問號輪數只描述表面頻率。A 只看對話，無寫入；B/C/D 另核對 Store、版本、回條、重送、SSE 及持久化訊息。Runtime Calls 與 A 的 HTTP 次數分列於同一欄，不推算獨立 Provider requests。\n\n";
const out={};
for(let g of [...Object.keys(scores),"C"]){
 const list=Array.from({length:15},(_,j)=>{const x=read(g,"trial-Plan-after"+(j+1));return x.z??{...x,input:x.usage.prompt_tokens,output:x.usage.completion_tokens,calls:1}});
 const issues=g==="A"?null:read(g,"verified").rows.filter(x=>x.issues.length).map(x=>[x.i,x.issues]);
 const sum=k=>list.reduce((s,x)=>s+x[k],0),marks=scores[g]?.split(" ");
 out[g]={input:sum("input"),output:sum("output"),total:sum("input")+sum("output"),ms:sum("ms"),median:list.map(x=>x.ms).sort((a,b)=>a-b)[7],calls:sum("calls"),issues,questionTurns:list.filter(x=>/[？?]/.test(x.reply)).map(x=>x.i),marks,score:marks&&[0,1,2,3].map(j=>marks.filter(m=>m[j]==="1").length)};
}
md+="|組別|四項得分|問號輪數|Store|輸入|輸出|合計|呼叫|總秒|中位秒|\n|---|---|---|---|---|---|---|---|---|---|\n";
for(const [g,x] of Object.entries(out))md+="|"+[g==="C"?"初版 C":g,x.score?.join("/")??"不計",x.questionTurns.length,x.issues?15-x.issues.length:"不適用",x.input,x.output,x.total,x.calls,x.ms/1000,x.median/1000].join("|")+"|\n";
md+="\n建議維持現有預設。C2 顧問文字展示 12 輪，D 整段攔截 13 輪，兩者均於 T14 拒絕提案及 T15 首次寫入。拒絕的精確參數原因未證實。T13 顯示顧問不應將衝突值當成實績。不同歷史會影響後續工具提案，單次結果不能隔離因果。\n";
for(let i=1;i<=15;i++){
 md+="\n## T"+i+" "+read("A","manifest").cases[i-1].text+"\n\n"+notes[i-1]+"\n";
 for(let g of Object.keys(scores)){
 let x=read(g,"trial-Plan-after"+i);md+="\n### "+g+" "+out[g].marks[i-1]+"\n\n"+(x.z??x).reply+"\n";
 }
}
fs.writeFileSync(root+"/comparison.md",md,{flag:"wx"});fs.writeFileSync(root+"/scores.json",JSON.stringify(out,null,2),{flag:"wx"});
console.log(md.split("建議維持")[0].slice(-435));
