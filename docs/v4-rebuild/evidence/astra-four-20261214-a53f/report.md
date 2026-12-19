# Astra Low 四家庭 Live 驗收 · 2026-12-14

整體未通過。四個獨立合成計劃各三輪。預先凍結 manifest.json，並以 Store 現行版本、保存回條及對話重新讀取核對。實際對話由 HTTP/SSE 執行，瀏覽器只同步偏好，未驗 Canvas 畫面。

隔離副本只覆寫模型 gpt-6.3-astra / low，Full + Compact + Advisor Answer + Strict，非 SK1 對照。node .test-data/astra-four-a53f/src/server.mjs，見 launch.ps1。執行器透過 PowerShell here-string 傳給 node，見 replay.cjs（歷史實例專用，不可直接重跑）。首次空白檢查因初始 review 與回條停止，退出 1，未送推理。排除初始化項後執行退出 0。

12 輪完成，28 次平台調用模型及 28 次 Provider 派送，288,272 input + 1,790 output，合計 90.227 秒。按回報用量停止，無預送 token 保證，金額未知。12 輪 SSE 與持久回覆相符，所有現行財務記錄均有 entity 回條，四組末輪磁碟讀回相符。這不保證沒有遺漏。

資料結果 11/12 符合預期。首輪精準提問 1/4，按揭及多幣別未問指定缺口，退休問固定開支只部分符合。語意以實際操作與用戶可見內容評估，無法單獨推定模型內部判斷。

優先補上未處理金額提示和實際開支安全寫入，再改善多工具結果與唯讀追問。

## 自僱

### 第 1 輪

我係自僱攝影師，淡旺季收入唔同，扣咗成本平均每月收入 HKD 26700。想整理財務，你會先問咩？

> 已記錄以下資料。

> 

> 如果收入有淡旺季，用淡季可動用的收入安排固定支出，會較容易看出哪幾個月需要動用儲備。

> 

> 你的每月收入 HKD 26,700。

> 

> 生意較淡的月份，扣除營運成本後通常可拿多少錢作家用？

評核　平均收入正確，主動追問淡季淨收入。

run-6965cd4b-8ef6-4ac1-82f4-82e24318cb16 · revision 1 · financial_facts.prepare_batch · 2 requests · 12113 / 157 tokens · 8715 ms

### 第 2 輪

淡季扣成本得 HKD 15800，唔好改平均收入。每月交通預算 HKD 1350，家用預算 HKD 7200。

> 【平台保存核對】Store 讀回及保存回條已核實 2 項預算；詳情可在 Canvas 查看。

> 

> 【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。

評核　淡季收入獨立保存，兩項預算正確。嚴格模式只提兩筆預算，未交代淡季收入。

run-0f229da8-f7de-4a69-b56d-37828c58a792 · revision 3 · financial_facts.prepare_batch → cashflow.record_monthly_budget_batch · 3 requests · 32373 / 260 tokens · 11140 ms

### 第 3 輪

交通預算改做每月 HKD 1450，家用不變。淡季應該點安排？

> 已記錄以下資料。

> 

> 2026-12 預算｜交通 HKD 1,450。

> 

> 你希望保留多少現金應付突發開支？

評核　交通舊值失效，家用保留。未回答淡季安排。

run-64af63ea-b13f-498c-a39a-814592062339 · revision 4 · cashflow.record_monthly_budget_batch · 2 requests · 22810 / 113 tokens · 5448 ms

## 按揭

### 第 4 輪

我哋有按揭，家庭每月收入 HKD 58700，想整理供樓後嘅生活費，仲需要咩資料？

> 已記錄以下資料。

> 

> 家庭每月收入 HKD 58,700。

> 

> 你們每月通常有哪些固定開支？可以先由住屋和家用講起。

評核　家庭收入正確。只問一般開支，未針對按揭供款。

run-c3ebcff3-42f0-4535-b1e1-79dc83ceeddf · revision 1 · financial_facts.prepare_batch · 2 requests · 12081 / 139 tokens · 7390 ms

### 第 5 輪

每月供樓 HKD 17400，呢筆就係住屋預算，另外每月家用預算 HKD 6800。

> 已記錄以下資料。

> 

> 2026-12 預算｜住屋 HKD 17,400、家用 HKD 6,800。

> 

> 目前有多少現金或存款可以隨時動用？

評核　供樓只記一次，家用正確，追問流動資金。

run-e8fcfd14-8c76-4071-9b71-ba1ec582230b · revision 2 · cashflow.record_monthly_budget_batch · 2 requests · 22459 / 155 tokens · 6540 ms

### 第 6 輪

我再講一次，每月住屋預算 HKD 17400，家用預算 HKD 6800。唔好重複加，下一步要了解咩？

> 【平台財務狀態】本回合沒有可由 Store／保存回條核實的每月收支保存結果。請查看 Canvas 中逐項資料狀態。

> 

> 【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。

評核　重送未改資料。只讀 coverage，未回答下一步。

run-53c3463e-6a3c-4cac-988b-69b084d762c7 · revision 2 · planning.get_coverage · 2 requests · 29942 / 49 tokens · 4972 ms

## 多幣別

### 第 7 輪

我每月收入 HKD 32900，手頭現金 USD 16300。兩種幣點樣安排好？

> 已記錄以下資料。

> 

> 不同幣別的金額先分開看。先對照同一幣別的收入和支出，才知道哪些開支可能需要換匯。

> 

> 手頭現金可以應付短期需要，但有指定用途的部分要先留起，才知道還有多少可靈活使用。

> 

> 你的每月收入 HKD 32,900、手頭現金 USD 16,300。

> 

> 你們每月通常有哪些固定開支？可以先由住屋和家用講起。

評核　分幣呈現正確。追問一般支出，未問支付幣別。

run-980a6d85-9c96-4318-8820-87e01bf60641 · revision 1 · financial_facts.prepare_batch · 2 requests · 12528 / 217 tokens · 7666 ms

### 第 8 輪

日常用港元，每月交通預算 HKD 980，家用預算 HKD 6400。

> 已記錄以下資料。

> 

> 2026-12 預算｜交通 HKD 980、家用 HKD 6,400。

> 

> 你希望保留多少現金應付突發開支？

評核　兩項預算正確，追問儲備。

run-96dfee74-a205-43ee-9156-67c2a971287d · revision 2 · cashflow.record_monthly_budget_batch · 2 requests · 22589 / 148 tokens · 6578 ms

### 第 9 輪

請只列出收入、現金同每月預算，保留原幣，唔好兌換或修改。

> 目前計劃有以下記錄。

> 

> 你的每月收入 HKD 32,900、手頭現金 USD 16,300。

> 

> 2026-12 預算｜交通 HKD 980、家用 HKD 6,400。

評核　唯讀完整列四項，原幣保留，無修改。

run-191cdbc1-a0e6-4162-b1ca-55076bd22f1b · revision 2 · financial_facts.list → cashflow.get_monthly_overview · 3 requests · 37685 / 73 tokens · 7573 ms

## 退休

### 第 10 輪

我已退休，每月退休金係我嘅每月收入 HKD 13800，手頭現金 HKD 482000。想規劃生活，應先了解咩？

> 已記錄以下資料。

> 

> 你的每月收入 HKD 13,800、手頭現金 HKD 482,000。

> 

> 規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

> 

> 你們每月通常有哪些固定開支？可以先由住屋和家用講起。

評核　收入與現金正確，有退休解釋，追問仍較籠統。

run-46d419a9-c71b-4cd4-b16c-8ea335b9ce3b · revision 1 · financial_facts.prepare_batch · 2 requests · 12571 / 222 tokens · 7867 ms

### 第 11 輪

每月家用預算 HKD 5200，交通預算 HKD 780。

> 已記錄以下資料。

> 

> 2026-12 預算｜家用 HKD 5,200、交通 HKD 780。

> 

> 你希望保留多少現金應付突發開支？

評核　預算正確，追問儲備。

run-3ab81621-664b-47f7-a8a0-b10a3ce215cf · revision 2 · cashflow.record_monthly_budget_batch · 2 requests · 22521 / 144 tokens · 6592 ms

### 第 12 輪

上個月即 2026 年 11 月交通實際花咗 HKD 690，預算不變。退休生活費點樣檢視？

> 目前計劃有以下記錄。

> 

> 規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

> 

> 你的每月收入 HKD 13,800、手頭現金 HKD 482,000。

評核　FAIL。只查待整理、財務資料和 11 月概覽，無寫入提交，690 未記錄亦未提示，僅重述退休解釋。未證實當時有直接寫入工具可用。

run-b109d16b-1939-4f3b-98dc-1b5e8691b067 · revision 2 · cashflow.list_pending_expenses → financial_facts.list → cashflow.get_monthly_overview · 4 requests · 48600 / 113 tokens · 9746 ms

## 證據索引

manifest.json 為輸入及預期。local.json、pre.json 為同步前後。beforeN、runN、eventsN、afterN 各 JSON 分別是環境、啟動、事件與回條及磁碟狀態。summary.json 為逐輪統計。