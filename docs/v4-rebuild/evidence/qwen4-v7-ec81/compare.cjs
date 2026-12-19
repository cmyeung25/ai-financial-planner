const fs=require("fs"),path=require("path"),root=__dirname,base=path.join(root,"../qwen4-v6-b12a");
const read=(d,f)=>JSON.parse(fs.readFileSync(path.join(d,f+".json")));
const old=read(base,"scores"),m=read(root,"manifest"),rows=read(root,"verified").rows;
const marks="1001 1111 1111 1111 1111 1110 1110 1111 1100 1111 1110 1101 1111 1011 1111".split(" ");
const notes=["回答退休檢視，籠統假設工作支出消失，問分類未切中退休目標。","重送不改。","提醒單月家用未必代表往後水平。","缺少當月預算，沒有計算假差額。","重送及文件整理兼顧。","正確澄清及列文件，分類說明與清單重疊。","問平常收入，有用但以「另外」起句。","改以條件假設，詢問淡季出行變化。","更正成功，重複交通分類，未有充分理由建議固定預算。","主動問同時到期的其他開支。","尊重暫緩，有分配建議，但簡繁混用、重覆暫緩。","正確差額；未經核實將交通家用分為偏浮動及偏固定。","保留舊數字、澄清衝突並回答文件問題。","首次保存四項，但沒有接續訪談。","重送零變動。"];
const sum=k=>rows.reduce((s,r)=>s+r[k],0);
const v={marks,score:[0,1,2,3].map(i=>marks.filter(x=>x[i]==="1").length),input:sum("input"),output:sum("output"),total:sum("input")+sum("output"),calls:sum("calls"),ms:sum("ms"),median:rows.map(r=>r.ms).sort((a,b)=>a-b)[7],questionTurns:rows.filter(x=>/[?？]/u.test(x.reply)).map(x=>x.i),issues:rows.filter(x=>x.issues.length)};
const all={V5:old.B,V6自由:old.C2,V6檢查:old.D,V7:v};
let md="# Advisor Autonomy V7 — Qwen4 Low 驗收\n\n最終 ec81 對歷史 qwen4-v6-b12a 的 B、C2、D。每組一次、各自延續對話。每輪四位分數依序為意圖完成、訪談或留白合適、沒有明顯無據聲明、自然連貫。人工非盲，沿用歷史分數。第三項包括純回條，並不代表模型推論正確率。問號回合包括平台衝突問題 T6、T13。D 曾攔截 13 輪。\n\n|版本|四分項|財務通過|問號輪次|輸入|輸出|合計|Runtime calls|秒|中位秒|\n|---|---|---|---|---|---|---|---|---|---|\n";
for(const [name,x] of Object.entries(all))md+="|"+[name,x.score.join("/"),15-x.issues.length,x.questionTurns.length,x.input,x.output,x.total,x.calls,x.ms/1000,x.median/1000].join("|")+"|\n";
md+="\n本次迭代（各自全新 Store，不合併）\n\n";
for(const id of ["a519","ca46","d502","ec81"]){const r=read(path.join(root,"../qwen4-v7-"+id),"verified").rows;md+="- "+id+" 通過 "+r.filter(x=>!x.issues.length).length+"/15，"+r.reduce((s,x)=>s+x.input+x.output,0)+" tokens，"+r.reduce((s,x)=>s+x.ms,0)/1000+" 秒。\n"}
md+="\na519 原文或重複欄位拒絕，ca46 確定為來源問題。d502 首次恢復，但 T11 簡體否認保存。ec81 攔截該類字句。V6 歷史未留足夠參數證明同一原因。各 run.cjs 在隔離 4298 跑本機 Qwen4 Low，verify.cjs 核對金額、幣別、月份、類別、回條、版本、SSE 與重讀持久狀態。逐輪 run、events、after 檔案留在各目錄。不是 Browser 驗收；未獨立對帳 Provider HTTP 次數。\n";
for(const r of rows){
 const i=r.i;
 md+="\n## T"+i+" "+m.cases[i-1].text+"\n\n"+notes[i-1]+" rev "+r.revision+"，"+r.input+" + "+r.output+" tokens，"+r.ms+" ms。\n";
 for(const [k,name] of [["B","V5"],["C2","V6自由"],["D","V6檢查"],["","V7"]]){
   if(k&&read(path.join(base,k),"manifest").cases[i-1].text!==m.cases[i-1].text)throw Error("prompt mismatch");
   const z=k?read(path.join(base,k),"trial-Plan-after"+i).z:r;
   md+="\n### "+name+" "+all[name].marks[i-1]+"\n\n"+z.reply+"\n";
 }
}
for(const [f,t] of [["comparison.md",md],["scores.json",JSON.stringify(all,null,2)]])fs.writeFileSync(path.join(root,f),t,{flag:"wx"});
console.log(md.slice(0,795));
