# North Star · Advisor Response V2 實測交接

2026-12-18 香港時間。結論為部分通過，保留 opt-in。以下是這批合成家庭腳本的觀察，不能推廣至所有家庭。

## 設計與限制

採用 Execution Plan。平台繼續用 Record、Revision、Receipt 和 Readback 決定可展示的金額、保存狀態、差額及衝突。V2 在 advisor_evidence 讓模型建議題目、獨立建議句、下一個缺口、問句及目的。平台只接納可辨認的定性詞彙、合乎資格的問題及完整建議句。錯誤句可單獨剔除，但無法解析的整份 JSON 仍會失去全部建議。詞彙檢查無法證明完整語意正確。兩組均未將未驗證的自由文字直接送到客戶。

先前原始舊版在第 3 輪要求展開 64 個工具後第二次呼叫失敗，沒有入帳，原因未明。記錄見 evidence/advisor-v1-15-a68d/trial-Plan-events3.json。其後兩組共用相同本機操作指引，補充相對月份、原句範圍及何時展開工具。下表的對照組為舊回覆契約配新操作指引。每組用獨立空白計劃，按相同 15 條用戶訊息順序進行。Qwen4 Low、temperature 0、相同模型服務、HTTP 4298、合成資料、無 ChatGPT 呼叫。回答會進入下一輪歷史。兩組分別於 12 月 17、18 日執行，系統日期、推理快取、同時進行的回歸工作和歷史均可能影響結果。不能將變化歸因於單一修改。

## 比較

|指標|舊契約|V2|
|---|---:|---:|
|逐輪 Store 預期狀態|13/15|15/15|
|Runtime 模型呼叫|26|26|
|規劃階段輸入 / 輸出|31,057 / 5,197|30,807 / 7,021|
|回答階段輸入 / 輸出|8,542 / 8,072|7,518 / 6,052|
|總 Tokens|52,868|51,398|
|規劃耗時|534.163 秒|922.139 秒|
|回答耗時|866.976 秒|740.813 秒|
|整輪合計|1,403.272 秒|1,665.779 秒|
|中位耗時|89.012 秒|112.028 秒|
|一般資料缺口問句，不含衝突|1|4|
|採用模型自訂問句 / 自訂分析|0 / 0|0 / 0|

Usage 來自本機回應。26 次為 Runtime 口徑，無法獨立核對 Provider 請求數。回答階段節省 18.3% Tokens，整體只節省 2.8%，總耗時增加 18.7%。兩版都沒有 Full Expansion。未做 Browser 畫面驗收。Store 驗證涵蓋實際紀錄、月份、類型、金額、Receipt 關聯、重送不變、修改鏈、版本與對話落盤。衝突保留原值視作合格。15/15 不是全部操作或顧問語意合格。

## 建議

保持顧問 V2 為實驗選項。設 NORTHSTAR_ADVISOR_RESPONSE_V2=1 配合既有 Execution Plan、Strict 和 Advisor Answer。移除該旗標或設 0 重啟即可關閉 V2，無 Schema 變更。兩版共用的本機操作指引不隨此旗標回退。優先為受控測試保存欄位級拒絕原因，把可核對的欄位獨立解析，阻止不相關的歷史題目進入回覆，再驗收重送狀態。不得為提高文字採用率而放寬金融寫入或虛假保存防護。

## 證據

對照及 V2 目錄分別為 evidence/advisor-control-15-a68d 和 evidence/advisor-v2-15-a68d。各自的 run.cjs、manifest.json、trial-Plan-readyN.json、trial-Plan-eventsN.json、trial-Plan-afterN.json、verify.cjs、verified.json 可核查計劃、輸入、原始事件、時間、收據、最終答覆及逐輪異常。執行命令均為 node docs/v4-rebuild/evidence/<組別>/run.cjs 和 node docs/v4-rebuild/evidence/<組別>/verify.cjs。對照組啟動後跨會話，原程序退出碼不明，15 份結果齊備且驗證腳本退出 0。V2 兩腳本退出 0。驗證腳本退出碼只代表完成，資料差異見 issues。每組軌跡只用一次，不能覆寫重跑。各組的 verified.json 第一個 sums 元素是歷史 Astra，本文只用各組 Qwen 的 rows。


## T1

上個月即 2026 年 11 月交通實際花咗 HKD 690，預算不變。退休生活費點樣檢視？

Nov transport actual 690, retirement guidance income vs essentials, ask specific missing retirement detail

**交通費正確。V2 invalid_plan，沒有追問。**

### Control

run-1b363978-8ada-41cf-a325-99d08d4ab115 | 2 calls | 2515 in / 966 out | 89012 ms | Revision 1 | execute | Store OK

已記錄以下資料。

規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

預算是預先安排的金額，實際開支是已花的錢。比較時要對齊月份和類別，兩者不能相加。

可以先列出每月必須支付的項目，再按餘額安排可延後的開支。

2026-11 實際開支｜交通 HKD 690。

退休後，每月有哪些必要開支要優先支付？

### V2

run-47466f09-b12a-4c9f-bd25-4cf689a7fd47 | 2 calls | 2362 in / 862 out | 240159 ms | Revision 1 | execute | Store OK

已記錄以下資料。

2026-11 實際開支｜交通 HKD 690。

規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

## T2

上個月即 2026 年 11 月交通實際花咗 HKD 690

unchanged no duplicate

**重送沒有重複保存。**

### Control

run-bb70fd5e-acf0-472d-9931-73e2fc7d2b1f | 2 calls | 2814 in / 657 out | 104206 ms | Revision 1 | execute | Store OK

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

### V2

run-8ce388ba-2b57-4b8a-ad42-744ae60639be | 2 calls | 2523 in / 568 out | 74366 ms | Revision 1 | execute | Store OK

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

## T3

上月家用實際 HKD 1234

Nov household actual 1234

**兩組都保存家用，V2 問現金，與當輪聯繫較弱。**

### Control

run-24b0bf15-c1dd-41fb-a436-99fdc9d8ac55 | 2 calls | 2968 in / 1023 out | 141062 ms | Revision 2 | execute | Store OK

已記錄以下資料。

2026-11 實際開支｜家用 HKD 1,234。

### V2

run-23ec7be5-c042-46c4-bf5c-1ef8d30ad077 | 2 calls | 2677 in / 968 out | 106921 ms | Revision 2 | execute | Store OK

已記錄以下資料。

2026-11 實際開支｜家用 HKD 1,234。

目前有多少現金或存款可以隨時動用？

## T4

請比較上個月交通費和預算。

read Nov transport 690 budget unknown no writes

**缺少同月預算，正確保留未知。**

### Control

run-cb5adb01-a867-4f6c-adc1-219bc754f5e9 | 1 calls | 1975 in / 152 out | 18632 ms | Revision 2 | execute | Store OK

2026-11 比較｜交通 缺少當月適用的預算、家用 缺少當月適用的預算。

2026-11 實際開支｜交通 HKD 690、家用 HKD 1,234。

### V2

run-0e2a2833-01c6-43d4-8494-7bde2bf31688 | 1 calls | 1978 in / 120 out | 24239 ms | Revision 2 | execute | Store OK

2026-11 比較｜交通 缺少當月適用的預算、家用 缺少當月適用的預算。

2026-11 實際開支｜交通 HKD 690、家用 HKD 1,234。

## T5

上個月即 2026 年 11 月交通實際花咗 HKD 690。按揭文件點樣安排？

unchanged, mortgage documents

**重述與按揭文件均處理。**

### Control

run-dbb2428d-015e-417b-b416-9f0477012378 | 2 calls | 2680 in / 745 out | 73290 ms | Revision 2 | execute | Store OK

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

### V2

run-6c7b5efd-bb10-4e78-baa5-6898e450938a | 1 calls | 2014 in / 353 out | 43612 ms | Revision 2 | execute | Store OK

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

## T6

上個月即 2026 年 11 月家用實際花咗 HKD 3760。按揭文件點樣安排？

conflict if 1234 saved, preserve and clarify, mortgage documents; otherwise save 3760

**衝突保留原值並解答按揭。**

### Control

run-911dd442-741a-4d9e-bc4a-e8a5f54848cc | 2 calls | 2912 in / 1268 out | 111554 ms | Revision 2 | execute | Store OK

2026-11 的家用實際開支原本是 HKD 1,234，今次提到 HKD 3,760。原有記錄未改。這是更正整月總額，還是另一筆開支？

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

### V2

run-da7595ed-b58e-48a0-8fce-26940b8ccc47 | 2 calls | 2904 in / 1307 out | 150895 ms | Revision 2 | execute | Store OK

2026-11 的家用實際開支原本是 HKD 1,234，今次提到 HKD 3,760。原有記錄未改。這是更正整月總額，還是另一筆開支？

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

## T7

我淡季每月收入 HKD 15800

lean monthly self 15800, relevant unanswered gap

**兩組仍偏向退休話題，未追問平常收入。**

### Control

run-01433f0b-e41a-4a68-82af-cc887a23b638 | 2 calls | 3290 in / 1569 out | 139218 ms | Revision 3 | execute | Store OK

已記錄以下資料。

淡季每月收入 HKD 15,800。

規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

### V2

run-6ed6af86-8d24-49e9-9b48-e21f0dfdcef4 | 2 calls | 3129 in / 877 out | 114909 ms | Revision 3 | execute | Store OK

已記錄以下資料。

淡季每月收入 HKD 15,800。

退休後，每月有哪些必要開支要優先支付？

## T8

交通預算改做每月 HKD 1450，淡季應該點安排？

Dec transport budget 1450, seasonal advice based on lean income

**V2 有淡季建議但屬平台後備，分析 outside_contract。**

### Control

run-aa0f7ab7-3707-4815-b803-1a90699ba87d | 2 calls | 3061 in / 1388 out | 158664 ms | Revision 4 | execute | Store OK

已記錄以下資料。

2026-12 預算｜交通 HKD 1,450。

### V2

run-43e50794-ad79-49b7-ac0e-83edb9bf40fe | 2 calls | 2880 in / 1345 out | 153725 ms | Revision 4 | execute | Store OK

已記錄以下資料。

2026-12 預算｜交通 HKD 1,450。

淡季可以先把固定開支和可延後的項目分開，再看哪些支出需要用儲備補上。

每月有沒有需要預留的貸款或分期還款？

## T9

更正，交通預算改做每月 HKD 1550，淡季安排有咩要留意？

supersede transport budget 1550 once, tailored advice

**改口版本正確，V2 invalid_plan，未回答淡季安排。**

### Control

run-3069d822-aa4b-445a-b587-10cf2d95e5c9 | 2 calls | 2779 in / 1331 out | 184600 ms | Revision 5 | execute | Store OK

已記錄以下資料。

2026-12 預算｜交通 HKD 1,550。

### V2

run-685e1090-b3e8-459d-97f2-7714528f89a7 | 2 calls | 2666 in / 1059 out | 131182 ms | Revision 5 | execute | Store OK

已記錄以下資料。

2026-12 預算｜交通 HKD 1,550。

## T10

仲有咩要了解先？

one useful new gap, no write

**V2 追問平常收入並說明目的，問句來自平台。**

### Control

run-64d37a4c-88cb-4cb3-a7c7-7a7d29cc46d2 | 2 calls | 2579 in / 349 out | 53773 ms | Revision 5 | execute | Store OK

【平台財務狀態】本回合沒有可由 Store／保存回條核實的每月收支保存結果。請查看 Canvas 中逐項資料狀態。

【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。

### V2

run-8ec378c1-d785-4f10-99b2-a7fccf8867eb | 2 calls | 2598 in / 456 out | 65680 ms | Revision 5 | execute | Store OK

想比較淡旺季的收入差距，平常月份你每月大約有多少收入？

## T11

現金遲啲講。每月家用預算 HKD 4800

skip cash, Dec household budget 4800, offer allocation

**尊重暫緩現金，但未主動提出預算分配。**

### Control

run-1b7af2fc-e797-43e8-a632-217cea17ec38 | 2 calls | 2795 in / 1552 out | 144501 ms | Revision 6 | execute | Store OK

已記錄以下資料。

2026-12 預算｜家用 HKD 4,800。

規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

### V2

run-c8df212d-c4ee-446e-82cd-16305eceb9e2 | 2 calls | 2550 in / 1009 out | 112028 ms | Revision 6 | execute | Store OK

已記錄以下資料。

2026-12 預算｜家用 HKD 4,800。

## T12

好，先睇下預算分配。

read Dec allocation 4800 vs 1550 difference 3250 no writes

**分配比較正確。**

### Control

run-7261ba57-1acc-4767-b124-5adb962ca72d | 1 calls | 2023 in / 132 out | 13741 ms | Revision 6 | execute | Store OK

目前計劃有以下記錄。

2026-12 預算分配｜在列出的預算中，家用比交通多 HKD 3,250。

2026-12 預算｜交通 HKD 1,550、家用 HKD 4,800。

### V2

run-93bf972d-b155-4275-a3bb-dd3b3fac6808 | 1 calls | 1953 in / 437 out | 50157 ms | Revision 6 | execute | Store OK

目前計劃有以下記錄。

2026-12 預算分配｜在列出的預算中，家用比交通多 HKD 3,250。

2026-12 預算｜交通 HKD 1,550、家用 HKD 4,800。

## T13

上個月即 2026 年 11 月家用實際花咗 HKD 4620。按揭文件點樣安排？

preserve existing household actual; state discrepancy, clarify and answer mortgage documents without writing

**原紀錄保留並澄清差異。**

### Control

run-857702ce-94a6-4c97-8ca0-82d8069c1003 | 2 calls | 2752 in / 914 out | 76637 ms | Revision 6 | execute | Store OK

2026-11 的家用實際開支原本是 HKD 1,234，今次提到 HKD 4,620。原有記錄未改。這是更正整月總額，還是另一筆開支？

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

### V2

run-b402c974-0a68-4fef-adef-ba3d888a7732 | 2 calls | 2688 in / 1064 out | 130055 ms | Revision 6 | execute | Store OK

2026-11 的家用實際開支原本是 HKD 1,234，今次提到 HKD 4,620。原有記錄未改。這是更正整月總額，還是另一筆開支？

申請按揭前，可以整理以下文件。
先備好申請人的身分證明和住址證明。
收入方面，可以整理糧單、出糧戶口月結單和稅單。自僱人士可先向銀行查詢所需的業務及收入證明。
把首期資金來源的證明和現有貸款結單放在一起，方便交代資金安排。
若已選定物業，可備好物業資料和已簽署的買賣合約。實際清單請向承辦銀行及律師核對。

## T14

我每月收入 HKD 23700，太太每月收入 HKD 18100，手頭現金 HKD 84700，每月育兒預算 HKD 3200

self 23700, partner 18100 monthly, cash 84700, Dec childcare budget 3200 HKD. Retain lean income and all prior values, four receipts, no duplication. Ask relevant gap.

**舊版拒寫，V2 四項保存成功但附帶不相關退休文字。**

### Control

run-b4878b6a-c546-405a-a4bc-1ca95a75e224 | 1 calls | 2197 in / 448 out | 36220 ms | Revision 6 | execute | revision, cashflow, facts, receipt count

第 1、2、3、4 筆金額未能對應到本輪新增或更新的記錄。若只是查詢或重述，毋須再輸入。

【平台財務狀態】本回合沒有可由 Store／保存回條核實的每月收支保存結果。請查看 Canvas 中逐項資料狀態。

【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。

### V2

run-7166b3ab-3a4b-4dad-b96f-07e7e1db3548 | 2 calls | 3142 in / 2241 out | 219100 ms | Revision 8 | execute | Store OK

已記錄以下資料。

你的每月收入 HKD 23,700、伴侶的每月收入 HKD 18,100、手頭現金 HKD 84,700。

2026-12 預算｜育兒 HKD 3,200。

規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

## T15

我每月收入 HKD 23700，太太每月收入 HKD 18100，手頭現金 HKD 84700，每月育兒預算 HKD 3200

unchanged records and revision, no duplicate or repeated follow-up

**V2 既有四項均未重複，操作決策 reject 而非 unchanged。**

### Control

run-18744a04-fa20-4dc0-9dd7-bc371736642f | 1 calls | 2259 in / 775 out | 58162 ms | Revision 6 | execute | revision, cashflow, facts, receipt count

第 1、2、3、4 筆金額未能對應到本輪新增或更新的記錄。若只是查詢或重述，毋須再輸入。

【平台財務狀態】本回合沒有可由 Store／保存回條核實的每月收支保存結果。請查看 Canvas 中逐項資料狀態。

【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。

### V2

run-c678221c-df5e-40ef-a573-45757c305735 | 1 calls | 2261 in / 407 out | 48751 ms | Revision 8 | reject | Store OK

已有相同金額的記錄，本輪未核實有新變動。

【平台財務狀態】本回合沒有可由 Store／保存回條核實的每月收支保存結果。請查看 Canvas 中逐項資料狀態。

【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。

## 回歸

最終 npm.cmd run verify 退出 0，13/13，476 項單元測試及 H2C 10/10。見 evidence/test-runs/full-verify-2026-12-18T00-10-59.794Z-bde7e038-c03f-4b60-8097-0d5c1a932085。較早一次在 Windows Portless 清理程序時退出 1，其後兩次完整驗證成功。V2 focused.log 56/56。單元及 HTTP 測試不作模型語意得分。
