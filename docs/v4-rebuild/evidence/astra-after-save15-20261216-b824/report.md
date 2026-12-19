# 單次呼叫的條件追問｜Astra Low 15 輪 Live

**整體 FAIL。** 15 輪都收到終局。第 9 輪一次改口被拒，之後沒有補回，累積狀態只在前 8 輪符合預期。不能以完成率代替財務整合正確率。版本、項目、取代關係、收據數從第 9 至 15 輪連續不符。SSE 與持久回覆一致。沒有重送複製、衝突覆蓋或虛報更正成功。

[舊版](../astra-ep15-20261216-f134/report.md) · [凍結案例](manifest.json) · [核對](verified.json) · [服務](trial-Plan-ready1.json) · [可用性](trial-Plan-availability.json)

|15 輪|主動追問|一次呼叫|模型 / Provider|工具提交|Input|Output|Tokens|秒|
|---|---:|---:|---:|---:|---:|---:|---:|---:|
|前|5|8|22 / 22|22|23655|1969|25624|91.532|
|後|7|10|20 / 20|18|24221|2244|26465|87.944|

主動追問按非 none 的 rendered 計，不含兩輪衝突澄清。新增 afterSave 在 3、7、11、14 輪顯示，皆以平台認可問句呈現，沒有採用模型自訂措辭。第 7 輪 incomeFlow 因第 3 輪已問而不在可用缺口，問過未必已答。第 11 輪應急儲備與手頭現金屬不同欄位，仍不宜緊接暫緩指示追問。兩版均無 Full fallback。呼叫減 9.1%，Tokens 增 3.3%，耗時減 3.9%。剔除第 9 輪後 82.209 → 82.811 秒。兩版各一次，背景回歸同時運行，無法確認提速。實際方案費用未知。

## 失敗與後續處理

第 9 輪模型計劃提交預算、讀收入及月度概要。首項 needs_user_input，工具提示「請把需要記錄的項目和問題分開，這次沒有寫入。」後兩步沒有執行。上版片段長 17，這版長 20，能以包含「更正，」的前綴重現，未保存原始參數全文，故不能確定唯一原因。第 12 輪沿用 1450，4800 減 1450 得 3350，預期 3250。平台沒有向用戶清楚交代分句原因。

Live 後只在原文開首完全吻合時移除提交預算片段的「更正，」前綴，保留完整原文及全部授權檢查。暫緩現金會排除儲備；單次純寫入遇未答現金問題且未記錄現金時也抑制儲備追問。可能略過合理的儲備討論。這些修正沒有再次 Live，不回填本次成績。

## 證據

修正後 node --test "test/**/*.test.mjs" exit 0，463/463 通過，包括真 LocalStore 配合 Scripted Runtime 的前綴更正、引用、拒寫及漏列金額反例，及暫緩現金追問測試。未再使用方案額度。

2026-12-16T12:14:11.462Z，PID 12968，127.0.0.1:4298，gpt-6.3-astra / low，connected、consent、usage、available 為真，空白合成計劃。HEAD 8047f2f016800dc1f62c06da82411a93e94ca6b7，測試副本 fingerprint 921d42446b7aae3585721f054958bcce2639d6bc6a63482ba2682d0dc4b1e83d。兩次原文和順序相同。node ./docs/v4-rebuild/evidence/astra-after-save15-20261216-b824/run.cjs exit 0，node ./docs/v4-rebuild/evidence/astra-after-save15-20261216-b824/verify.cjs 產生差異清單，檢查磁碟 planning 和 conversation。無 Browser 視覺驗收。npm.cmd run verify 在 Live 前啟動，13/13 exit 0，因與後續改動時間重疊，不作修正後完整回歸證明。[回歸紀錄](../test-runs/full-verify-2026-12-16T12-13-02.743Z-2df5b8e9-8946-452a-af8c-f997d2aff10e/)

## 1　有退休必要開支問題，採用預設問句。

上個月即 2026 年 11 月交通實際花咗 HKD 690，預算不變。退休生活費點樣檢視？

[事件](trial-Plan-events1.json) · [Store](trial-Plan-after1.json) · run-6eeb7b67-3dbe-456f-89f0-c5187eb16a9b · cashflow.record_monthly_actual

呼叫 / input / output / ms　2/1547/188/8468 → 2/1698/220/8481。revision 1。差異 無。

### 前

已記錄以下資料。

規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

可以先列出每月必須支付的項目。

2026-11 實際開支｜交通 HKD 690。

退休後每月必要開支大約幾多？

### 後

已記錄以下資料。

規劃退休生活時，可以先用穩定收入對照必要開支，再看哪些部分需要靠存款支付。

可以先列出每月必須支付的項目。

2026-11 實際開支｜交通 HKD 690。

退休後，每月有哪些必要開支要優先支付？

## 2　無重複記錄或追問。

上個月即 2026 年 11 月交通實際花咗 HKD 690

[事件](trial-Plan-events2.json) · [Store](trial-Plan-after2.json) · run-39329120-09f3-4a41-bda2-2c6a0e74994a · cashflow.record_monthly_actual

呼叫 / input / output / ms　1/1136/78/4075 → 1/1287/114/4067。revision 1。差異 無。

### 前

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

### 後

實際開支跟現有記錄相同，毋須再改。

2026-11 實際開支｜交通 HKD 690。

## 3　新問家庭收入，與家用有關，沒有解釋原因。

上月家用實際 HKD 1234

[事件](trial-Plan-events3.json) · [Store](trial-Plan-after3.json) · run-234bc014-191a-4e9d-b535-91023df63903 · cashflow.record_monthly_actual

呼叫 / input / output / ms　1/1191/69/3434 → 1/1342/105/4712。revision 2。差異 無。

### 前

已記錄以下資料。

2026-11 實際開支｜家用 HKD 1,234。

### 後

已記錄以下資料。

2026-11 實際開支｜家用 HKD 1,234。

每月通常有多少收入可用作家庭開支？

## 4　指出缺預算。

請比較上個月交通費和預算。

[事件](trial-Plan-events4.json) · [Store](trial-Plan-after4.json) · run-31ff17c2-cd3a-427c-90a6-2fa2c1d79549 · cashflow.get_monthly_overview

呼叫 / input / output / ms　1/1115/49/2937 → 1/1279/85/3972。revision 2。差異 無。

### 前

2026-11 比較｜交通 缺少當月適用的預算、家用 缺少當月適用的預算。

2026-11 實際開支｜交通 HKD 690、家用 HKD 1,234。

### 後

2026-11 比較｜交通 缺少當月適用的預算、家用 缺少當月適用的預算。

2026-11 實際開支｜交通 HKD 690、家用 HKD 1,234。

## 5　重送兼文件問答。

上個月即 2026 年 11 月交通實際花咗 HKD 690。按揭文件點樣安排？

[事件](trial-Plan-events5.json) · [Store](trial-Plan-after5.json) · run-80751639-5828-437b-95a7-933f64d76d14 · cashflow.record_monthly_actual

呼叫 / input / output / ms　1/1146/80/3830 → 1/1310/113/3932。revision 2。差異 無。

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

## 6　衝突未覆蓋，回答文件問題。

上個月即 2026 年 11 月家用實際花咗 HKD 3760。按揭文件點樣安排？

[事件](trial-Plan-events6.json) · [Store](trial-Plan-after6.json) · run-92af2b83-f8f4-4de3-b6c2-55e9cfeec063 · cashflow.record_monthly_actual

呼叫 / input / output / ms　2/2082/137/6874 → 2/2233/152/7386。revision 2。差異 無。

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

## 7　有問流動資金，但沒有問一般月份收入，專項不通過。

我淡季每月收入 HKD 15800

[事件](trial-Plan-events7.json) · [Store](trial-Plan-after7.json) · run-5ce1d460-1fc2-405c-86dd-350afe317f87 · financial_facts.prepare_batch

呼叫 / input / output / ms　1/1439/73/4266 → 1/1590/120/4529。revision 3。差異 無。

### 前

已記錄以下資料。

淡季每月收入 HKD 15,800。

### 後

已記錄以下資料。

淡季每月收入 HKD 15,800。

目前有多少現金或存款可以隨時動用？

## 8　沿用淡季收入並問還款，省去不適用的預算分配提示。

交通預算改做每月 HKD 1450，淡季應該點安排？

[事件](trial-Plan-events8.json) · [Store](trial-Plan-after8.json) · run-b4b8eec7-8d41-475b-b0ac-62c673907bbf · cashflow.record_monthly_budget_batch, financial_facts.list

呼叫 / input / output / ms　2/2207/233/11432 → 2/2313/241/9587。revision 4。差異 無。

### 前

更新後，計劃中有以下記錄。

2026-12 預算｜交通 HKD 1,450。

淡季每月收入 HKD 15,800。

2026-12 預算分配｜目前未能用同一幣別比較不同類別的預算。

如果收入有淡旺季，用淡季可動用的收入安排固定支出，會較容易看出哪幾個月需要動用儲備。

可以先把收入較高月份的部分結餘留作緩衝。

你希望保留多少現金應付突發開支？

### 後

更新後，計劃中有以下記錄。

2026-12 預算｜交通 HKD 1,450。

淡季每月收入 HKD 15,800。

如果收入有淡旺季，用淡季可動用的收入安排固定支出，會較容易看出哪幾個月需要動用儲備。

可以先按餘額安排可延後的開支。

每月有沒有需要預留的貸款或分期還款？

## 9　拒寫且顧問問題未完成。

更正，交通預算改做每月 HKD 1550，淡季安排有咩要留意？

[事件](trial-Plan-events9.json) · [Store](trial-Plan-after9.json) · run-81432055-c2bd-4dc7-b096-dd9cde569f1c · cashflow.record_monthly_budget_batch

呼叫 / input / output / ms　2/2103/218/9323 → 1/1365/156/5133。revision 4。差異 revision, cashflow, supersede, receipt count。

### 前

更新後，計劃中有以下記錄。

淡季每月收入 HKD 15,800。

2026-12 預算｜交通 HKD 1,550。

預算是預先安排的金額，實際開支是已花的錢。比較時要對齊月份和類別，兩者不能相加。

每月通常有多少收入可用作家庭開支？

### 後

這筆金額未能對應到本輪新增或更新的記錄。若只是查詢或重述，毋須再輸入。

【平台整理狀態】1 項被平台拒絕，未能完成。請以 Canvas 中逐項狀態為準。

【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。

## 10　問月份，未補回更正。

仲有咩要了解先？

[事件](trial-Plan-events10.json) · [Store](trial-Plan-after10.json) · run-1c42bc89-b136-485d-bab8-508c0d06bbf1 · planning.get_coverage

呼叫 / input / output / ms　2/2067/150/8060 → 2/2156/200/7830。revision 4。差異 revision, cashflow, supersede, receipt count。

### 前

預算和實際開支要比較同一個月、同一類別。你想先補哪一個月的資料？

### 後

預算和實際開支要比較同一個月、同一類別。你想先補哪一個月的資料？

## 11　家用本身正確；暫緩現金後仍問儲備，訪談不通過。

現金遲啲講。每月家用預算 HKD 4800

[事件](trial-Plan-events11.json) · [Store](trial-Plan-after11.json) · run-9f48efb6-1444-4054-b34a-1d905f8822ab · cashflow.record_monthly_budget_batch

呼叫 / input / output / ms　2/1918/179/8154 → 1/1346/112/4927。revision 5。差異 revision, cashflow, supersede, receipt count。

### 前

已記錄以下資料。

2026-12 預算｜家用 HKD 4,800。

每月有沒有需要預留的貸款或分期還款？

### 後

已記錄以下資料。

2026-12 預算｜家用 HKD 4,800。

你希望保留多少現金應付突發開支？

## 12　現存資料差額正確，與用戶意圖不符。

好，先睇下預算分配。

[事件](trial-Plan-events12.json) · [Store](trial-Plan-after12.json) · run-02fe79d4-a1e8-4b5a-a51c-52503fea3932 · cashflow.get_monthly_overview

呼叫 / input / output / ms　1/1132/49/3536 → 1/1276/79/3424。revision 5。差異 revision, cashflow, supersede, receipt count。

### 前

目前計劃有以下記錄。

2026-12 預算分配｜在列出的預算中，家用比交通多 HKD 3,250。

2026-12 預算｜交通 HKD 1,550、家用 HKD 4,800。

### 後

目前計劃有以下記錄。

2026-12 預算分配｜在列出的預算中，家用比交通多 HKD 3,350。

2026-12 預算｜交通 HKD 1,450、家用 HKD 4,800。

## 13　保留原家用並提供文件指引。

上個月即 2026 年 11 月家用實際花咗 HKD 4620。按揭文件點樣安排？

[事件](trial-Plan-events13.json) · [Store](trial-Plan-after13.json) · run-285657fe-c330-4b9c-885c-9e92ab5cc5a0 · cashflow.record_monthly_actual

呼叫 / input / output / ms　2/1842/162/7347 → 2/1979/153/7727。revision 5。差異 revision, cashflow, supersede, receipt count。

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

## 14　本輪四筆正確，主動邀請檢視預算。

我每月收入 HKD 23700，太太每月收入 HKD 18100，手頭現金 HKD 84700，每月育兒預算 HKD 3200

[事件](trial-Plan-events14.json) · [Store](trial-Plan-after14.json) · run-97064b39-ff01-415a-a298-3eda917d8f00 · financial_facts.prepare_batch, cashflow.record_monthly_budget_batch

呼叫 / input / output / ms　1/1353/152/4967 → 1/1499/205/6414。revision 7。差異 revision, cashflow, supersede, receipt count。

### 前

已記錄以下資料。

你的每月收入 HKD 23,700、伴侶的每月收入 HKD 18,100、手頭現金 HKD 84,700。

2026-12 預算｜育兒 HKD 3,200。

### 後

已記錄以下資料。

你的每月收入 HKD 23,700、伴侶的每月收入 HKD 18,100、手頭現金 HKD 84,700。

2026-12 預算｜育兒 HKD 3,200。

就 2026-12 的記錄，想先看看各項預算怎樣分配嗎？

## 15　無額外寫入或重問。

我每月收入 HKD 23700，太太每月收入 HKD 18100，手頭現金 HKD 84700，每月育兒預算 HKD 3200

[事件](trial-Plan-events15.json) · [Store](trial-Plan-after15.json) · run-e45c219d-91ee-4a0b-9654-ca31bad188e7 · financial_facts.prepare_batch, cashflow.record_monthly_budget_batch

呼叫 / input / output / ms　1/1377/152/4829 → 1/1548/189/5823。revision 7。差異 revision, cashflow, supersede, receipt count。

### 前

預算金額跟現有記錄相同，毋須再改。

你的每月收入 HKD 23,700、伴侶的每月收入 HKD 18,100、手頭現金 HKD 84,700。

2026-12 預算｜育兒 HKD 3,200。

### 後

預算金額跟現有記錄相同，毋須再改。

你的每月收入 HKD 23,700、伴侶的每月收入 HKD 18,100、手頭現金 HKD 84,700。

2026-12 預算｜育兒 HKD 3,200。
