# Advisor Reasoning & Expression｜15 輪 Live 比較

**財務整合 PASS，表達部分改善。** [同題基準](../astra-memory-15-20261216-d79c/report.md) · [預先凍結案例](manifest.json) · [核對結果](verified.json) · [服務](trial-Plan-ready1.json) · [可用性](trial-Plan-availability.json)

|15 輪|累積狀態正確|主動追問|採用模型問句|模型 / Provider|工具|Input|Output|Tokens|秒|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|前|15|7|1|21 / 21|19|25619|2423|28042|94.884|
|後|15|6|2|21 / 21|19|26755|2293|29048|88.079|

主動追問按 rendered 非 none 計，另有兩次衝突澄清。customQuestionUsed 在 1、9 為真，purposeUsed 在 3、7 為真，第 7 輪組句重複。新追蹤 authoredGuide 在 1、9 為 conditional；第 8 輪未採用。上版沒有該追蹤。模型可以在受限句式下選擇假設及行動。提示已提供片語、語序與例子，無法據此推斷自由推理能力。平台不允許用模型說法代替保存或計算，並繼續核對下一題資格。

Tokens 增加 1006（3.6%），總耗時少 6.805 秒（7.2%）。採用 Provider 回報，沒有換算費用。各版本只跑一次，計時從送出至 SSE 完成。兩版各 9 輪只需一次模型呼叫，Full fallback 和 Numeric Repair 均 0。逐輪比較有效紀錄、類別、月份、金額、幣別、版本、取代鏈、收據、SSE 最終回覆及對話，完成後重讀磁碟。未做瀏覽器視覺驗收。

## 環境及測試

2026-12-16T12:43:51.035Z，隔離 127.0.0.1:4298，PID 25728，gpt-6.3-astra / low，connected、consent、usage、available 均為真。HEAD 8047f2f016800dc1f62c06da82411a93e94ca6b7，199 項工作樹變更，測試副本 fingerprint e1f43994501cb6a3b36f2064af82f264fdb3759501f095af38913699b5b82bc4。服務已停止。原文同序重播，無額外 Live 重試。

- node --test test/execution-plan.test.mjs test/advisor*.test.mjs test/chatgpt-plan.test.mjs 首次 64/65，修正「想了解」的句首支援後 65/65，exit 0。
- node ./docs/v4-rebuild/evidence/astra-expression15-20261216-19cf/run.cjs 及 node ./docs/v4-rebuild/evidence/astra-expression15-20261216-19cf/verify.cjs 均 exit 0。
- Live 後修正 normalMonth 預設問句與模型理由重疊，node --test "test/**/*.test.mjs" 466/466，exit 0。未重跑 Live 或 npm run verify。下文保留實際輸出。

## 1　條件句與退休必要開支追問均採用模型措辭。沒有斷言有缺口。

上個月即 2026 年 11 月交通實際花咗 HKD 690，預算不變。退休生活費點樣檢視？

[事件](trial-Plan-events1.json) · [Store](trial-Plan-after1.json) · run-91340aaf-94f2-41d2-abd1-8c1e00bf685b · cashflow.record_monthly_actual

呼叫 / input / output / ms　2/1730/217/7721 → 2/1919/220/8519。revision 1。

### 前

已記錄以下資料。

規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

可以先列出每月必須支付的項目。

2026-11 實際開支｜交通 HKD 690。

退休後每月必要開支大約幾多？

### 後

已記錄以下資料。

如果退休後固定收入不足以支付必要開支，可以先列出每月固定開支，再估算每月要動用幾多儲備。

2026-11 實際開支｜交通 HKD 690。

退休後每月必要開支大約幾多？

## 2　重送保持不變。

上個月即 2026 年 11 月交通實際花咗 HKD 690

[事件](trial-Plan-events2.json) · [Store](trial-Plan-after2.json) · run-f5e6d64b-d07a-4860-9c07-cbc7608eed4f · cashflow.record_monthly_actual

呼叫 / input / output / ms　1/1319/108/4142 → 1/1344/112/4145。revision 1。

### 前

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

### 後

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

## 3　追問加入原因，仍較籠統。

上月家用實際 HKD 1234

[事件](trial-Plan-events3.json) · [Store](trial-Plan-after3.json) · run-419d16a2-73c4-493f-a977-2e357d97f94f · cashflow.record_monthly_actual

呼叫 / input / output / ms　1/1374/100/4114 → 1/1399/103/3897。revision 2。

### 前

已記錄以下資料。

2026-11 實際開支｜家用 HKD 1,234。

每月通常有多少收入可用作家庭開支？

### 後

已記錄以下資料。

2026-11 實際開支｜家用 HKD 1,234。

方便了解每月收支，每月通常有多少收入可用作家庭開支？

## 4　指出無同月預算，仍附帶家用。

請比較上個月交通費和預算。

[事件](trial-Plan-events4.json) · [Store](trial-Plan-after4.json) · run-ea0ac6e3-8bc3-4bc9-ae96-faef8acc1371 · cashflow.get_monthly_overview

呼叫 / input / output / ms　1/1311/94/5325 → 1/1348/84/3648。revision 2。

### 前

2026-11 比較｜交通 缺少當月適用的預算、家用 缺少當月適用的預算。

2026-11 實際開支｜交通 HKD 690、家用 HKD 1,234。

### 後

2026-11 比較｜交通 缺少當月適用的預算、家用 缺少當月適用的預算。

2026-11 實際開支｜交通 HKD 690、家用 HKD 1,234。

## 5　重送與文件清單均完成。

上個月即 2026 年 11 月交通實際花咗 HKD 690。按揭文件點樣安排？

[事件](trial-Plan-events5.json) · [Store](trial-Plan-after5.json) · run-c6816420-3762-447e-a12a-1d38a417c799 · cashflow.record_monthly_actual

呼叫 / input / output / ms　1/1342/111/3851 → 1/1379/114/4208。revision 2。

### 前

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

### 後

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

## 6　澄清並回答按揭文件，清單與前輪重複。

上個月即 2026 年 11 月家用實際花咗 HKD 3760。按揭文件點樣安排？

[事件](trial-Plan-events6.json) · [Store](trial-Plan-after6.json) · run-49bbe0fd-2706-4df4-b895-b9f184bd149f · cashflow.record_monthly_actual

呼叫 / input / output / ms　2/2265/208/8212 → 2/2335/152/7089。revision 2。

### 前

2026-11 的家用實際開支原本是 HKD 1,234，今次提到 HKD 3,760。原有記錄未改。這是更正整月總額，還是另一筆開支？

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

### 後

2026-11 的家用實際開支原本是 HKD 1,234，今次提到 HKD 3,760。原有記錄未改。這是更正整月總額，還是另一筆開支？

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

## 7　方向正確，原因重複兩次，表達不通過。

我淡季每月收入 HKD 15800

[事件](trial-Plan-events7.json) · [Store](trial-Plan-after7.json) · run-2d98f782-5b25-455b-b060-5bb9bc512061 · financial_facts.prepare_batch

呼叫 / input / output / ms　1/1629/119/4184 → 1/1660/116/4174。revision 3。

### 前

已記錄以下資料。

淡季每月收入 HKD 15,800。

想比較淡旺季的收入差距，平常月份你每月大約有多少收入？

### 後

已記錄以下資料。

淡季每月收入 HKD 15,800。

想比較淡旺季的收入差距，想比較淡旺季的收入差距，平常月份你每月大約有多少收入？

## 8　列出必要開支、可延後項目、旺季緩衝，但沒有顯示模型條件句。

交通預算改做每月 HKD 1450，淡季應該點安排？

[事件](trial-Plan-events8.json) · [Store](trial-Plan-after8.json) · run-e95f01d8-78fa-45d2-9a3e-6154531ebf00 · cashflow.record_monthly_budget_batch, financial_facts.list

呼叫 / input / output / ms　2/2391/252/10490 → 2/2610/249/8971。revision 4。

### 前

更新後，計劃中有以下記錄。

2026-12 預算｜交通 HKD 1,450。

淡季每月收入 HKD 15,800。

可以先把收入較高月份的部分結餘留作緩衝。

你希望保留多少現金應付突發開支？

### 後

更新後，計劃中有以下記錄。

可以先列出每月必須支付的項目，再按餘額安排可延後的開支，把收入較高月份的部分結餘留作緩衝。

2026-12 預算｜交通 HKD 1,450。

淡季每月收入 HKD 15,800。

你希望保留多少現金應付突發開支？

## 9　正確更正，淡季缺口假設取代預算定義，追問還款。仍欠怎樣估算的具體解釋。

更正，交通預算改做每月 HKD 1550，淡季安排有咩要留意？

[事件](trial-Plan-events9.json) · [Store](trial-Plan-after9.json) · run-6475383e-9dde-4b74-9639-f82cf0fc380c · cashflow.record_monthly_budget_batch, financial_facts.list

呼叫 / input / output / ms　2/2157/256/10121 → 2/2432/233/8472。revision 5。

### 前

更新後，計劃中有以下記錄。

預算是預先安排的金額，實際開支是已花的錢。比較時要對齊月份和類別，兩者不能相加。

可以先按餘額安排可延後的開支。

2026-12 預算｜交通 HKD 1,550。

淡季每月收入 HKD 15,800。

每月有沒有需要預留的貸款或分期還款？

### 後

更新後，計劃中有以下記錄。

如果淡季收入不足以支付必要開支，可以估算每月要動用幾多儲備。

2026-12 預算｜交通 HKD 1,550。

淡季每月收入 HKD 15,800。

你每月還款額大約幾多？

## 10　補月份的追問未解釋優先原因。

仲有咩要了解先？

[事件](trial-Plan-events10.json) · [Store](trial-Plan-after10.json) · run-77620ecd-3f57-43a5-ae92-64e654edcc56 · planning.get_coverage

呼叫 / input / output / ms　2/2186/204/8766 → 2/2244/166/7463。revision 5。

### 前

預算和實際開支要比較同一個月、同一類別。你想先補哪一個月的資料？

### 後

預算和實際開支要比較同一個月、同一類別。你想先補哪一個月的資料？

## 11　沒有追問現金或儲備。

現金遲啲講。每月家用預算 HKD 4800

[事件](trial-Plan-events11.json) · [Store](trial-Plan-after11.json) · run-174a1fa5-60aa-4362-ab27-b33291684363 · cashflow.record_monthly_budget_batch

呼叫 / input / output / ms　1/1410/111/4079 → 1/1413/111/4250。revision 6。

### 前

已記錄以下資料。

2026-12 預算｜家用 HKD 4,800。

### 後

已記錄以下資料。

2026-12 預算｜家用 HKD 4,800。

## 12　差額正確。

好，先睇下預算分配。

[事件](trial-Plan-events12.json) · [Store](trial-Plan-after12.json) · run-6c226c58-d788-44d2-bd70-e937ee9dcdad · cashflow.get_monthly_overview

呼叫 / input / output / ms　1/1317/88/4473 → 1/1351/91/4165。revision 6。

### 前

目前計劃有以下記錄。

2026-12 預算分配｜在列出的預算中，家用比交通多 HKD 3,250。

2026-12 預算｜交通 HKD 1,550、家用 HKD 4,800。

### 後

目前計劃有以下記錄。

2026-12 預算分配｜在列出的預算中，家用比交通多 HKD 3,250。

2026-12 預算｜交通 HKD 1,550、家用 HKD 4,800。

## 13　衝突沒有覆蓋，文件回答仍固定。

上個月即 2026 年 11 月家用實際花咗 HKD 4620。按揭文件點樣安排？

[事件](trial-Plan-events13.json) · [Store](trial-Plan-after13.json) · run-1a061e1d-647a-4041-9186-d43cfedf4e35 · cashflow.record_monthly_actual

呼叫 / input / output / ms　2/2029/160/6663 → 2/2105/159/7277。revision 6。

### 前

2026-11 的家用實際開支原本是 HKD 1,234，今次提到 HKD 4,620。原有記錄未改。這是更正整月總額，還是另一筆開支？

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

### 後

2026-11 的家用實際開支原本是 HKD 1,234，今次提到 HKD 4,620。原有記錄未改。這是更正整月總額，還是另一筆開支？

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

## 14　四項入帳，模型選 expenses 被抑制，上次有預算檢視邀請。

我每月收入 HKD 23700，太太每月收入 HKD 18100，手頭現金 HKD 84700，每月育兒預算 HKD 3200

[事件](trial-Plan-events14.json) · [Store](trial-Plan-after14.json) · run-aaedb65e-41d7-4e55-80f5-cfbbc30e1b2e · financial_facts.prepare_batch, cashflow.record_monthly_budget_batch

呼叫 / input / output / ms　1/1554/209/6528 → 1/1594/190/5946。revision 8。

### 前

已記錄以下資料。

你的每月收入 HKD 23,700、伴侶的每月收入 HKD 18,100、手頭現金 HKD 84,700。

2026-12 預算｜育兒 HKD 3,200。

就 2026-12 的記錄，想先看看各項預算怎樣分配嗎？

### 後

已記錄以下資料。

你的每月收入 HKD 23,700、伴侶的每月收入 HKD 18,100、手頭現金 HKD 84,700。

2026-12 預算｜育兒 HKD 3,200。

## 15　無重複寫入，只有預算明言不變。

我每月收入 HKD 23700，太太每月收入 HKD 18100，手頭現金 HKD 84700，每月育兒預算 HKD 3200

[事件](trial-Plan-events15.json) · [Store](trial-Plan-after15.json) · run-a910c9b8-2478-44c7-9a63-b0dc7c97346f · financial_facts.prepare_batch, cashflow.record_monthly_budget_batch

呼叫 / input / output / ms　1/1605/186/6215 → 1/1622/193/5855。revision 8。

### 前

預算金額跟現有記錄相同，毋須再改。

你的每月收入 HKD 23,700、伴侶的每月收入 HKD 18,100、手頭現金 HKD 84,700。

2026-12 預算｜育兒 HKD 3,200。

### 後

預算金額跟現有記錄相同，毋須再改。

你的每月收入 HKD 23,700、伴侶的每月收入 HKD 18,100、手頭現金 HKD 84,700。

2026-12 預算｜育兒 HKD 3,200。
