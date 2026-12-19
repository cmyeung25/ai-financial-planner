# G01 — Intake Observability 完成報告

日期：2026-11-28  
基準 commit：`8047f2f016800dc1f62c06da82411a93e94ca6b7`  
結果：**PARTIALLY VERIFIED**（本地回歸及 INT-18 Canvas 刷新已驗證；INT-17 的原始工具回執缺少月度預算 Record ID，且該案例未做瀏覽器刷新驗收）

## 交給外部評審的架構圖

完整 Mermaid 請求／資料流程圖和主要程式檔案樹列於[顧問架構評審交接](22-advisor-review-brief-2026-11-28.md#程式庫檔案架構圖)。該圖已加入本次 trace 模組及合成驗收器，並以現有程式碼為準，可直接連同本報告交給較高級模型重檢。

## 基準及範圍

- 按要求閱讀文件 20、21、`scripts/run-live-intake-case.mjs`，並追蹤 server、advisor/runtime、ChatGPT plan adapter、本機 adapter、run registry、tool directory、capabilities、local store、conversation store 及 `public/app.js`。
- 基準 commit 是上述 hash。開始 G01 前工作樹已包含大量其他未提交產品、UI、文件和驗收工作。本次沒有清理、重置或覆蓋那些改動；報告只列出 G01 實際處理的範圍。
- 本機產品仍採 `node:http`、原生 HTML/CSS/JavaScript、同程序 typed capabilities、按計劃保存的版本化 JSON。沒有換模型、reasoning effort、存儲架構或主要執行框架；方案模型仍是 GPT-6.1 Terra low。
- 所有驗收逐字稿及財務數字均為合成資料。未記錄隱藏推理或憑證。

## 責任與既有行為

| 區域 | 現有責任及 G01 的觀察 |
|---|---|
| LLM / runtime | 理解當輪及歷史語境、提出工具操作與回覆。runtime 選擇階段及上下文，維持 10 個工具步驟上限，處理既有的指定續接及結果回送。部分回覆可來自平台模板，因此不可只按最終文字把結果歸因於模型。 |
| Tool directory / capabilities | 公布可用工具及 schema，驗證欄位、來源摘錄、計劃範圍、幣別、週期、用途和寫入規則；回傳成功或明確拒絕。 |
| Domain / local store | 財務資料和版本是唯一持久化事實來源；支出用途、預算／實際、金額和版本按 domain 規則保存。分析與財務計算仍由確定性程式負責。 |
| Conversation / Canvas | 對話逐字稿與計劃財務資料分開保存。提及資料、工具回執、Store 重讀、Canvas 刷新是不同層次的證據。 |

特別追查並保留的現行語意決策／特例：`normalizeMessage` 依階段整理或限制模型回覆；`resolve_cash_currency` 在已有單一未填幣別現金和用戶直接回答幣別時續接更新；`financial_facts.set_expense_total_purpose` 會比對原追問、回答文字、既有總額及來源，避免把不相關答案套用到記錄。了解現況的完整性清單會以逐字稿對照已保存 facts；未捕捉月支出會先保留為待整理項目。這些是目前行為和維護風險的證據，本次沒有增刪領域特例。

## 實作內容

### Trace 及診斷

新增 `src/advisor/intake-observability.mjs`，採版本化 schema `northstar-intake-trace@1.0.0`。Trace 包含可取得的 Run/Plan/Conversation/Message ID、程式／prompt contract 版本與指紋、模型和 reasoning effort、context 來源及訊息數、model call 與工具步數、步數上限、強制續接原因、工具參數形狀、工具狀態／拒絕原因、Record/Receipt ID、每次工具呼叫前後 revision、工具耗時、用量、回覆來源及終止原因。資料來源或用量不可得時標示 `unavailable`；錯誤只記安全的類別、狀態碼和 provider request ID，不收原始錯誤文字。

預設 trace 只記欄位結構、字串長度、ID、狀態與版本，不記來源句子、金額或隱藏推理。原始上下文和工具內容僅能在明確要求的 `full-synthetic` 模式，且模型 provider 必須是 synthetic 才可輸出。新增 `NORTHSTAR_INTAKE_TRACE=off` 可獨立關閉診斷 trace；一般工具、存檔和對話事件不依賴診斷事件。

Trace 的結果差異以 Record ID、欄位／分類 ID、筆數、版本和結果狀態表示。財務值是否正確由驗收器獨立比對預期及 Store 重讀值；一般 live trace 不含原始金額。

診斷器只按可支持的證據分類，可同時列出多個原因；沒有足夠證據時為 `UNKNOWN`。涵蓋 context 缺失、獨立預期下的語意不符、未選工具、參數不符、平台拒寫、持久化差異、重複寫入、版本衝突、步數耗盡、配額／provider 錯誤、回覆不符及 Canvas 不符。配額狀況不會被評成語意失敗。

### 驗收器與測試案例

擴充 `scripts/run-live-intake-case.mjs`：可輸出機讀 JSON，分開核對原文逐字稿、模型 context、工具提交、接受回執、Store 重開讀回、回覆斷言、ID／版本、缺漏／多出／重複資料、診斷、耗時及用量。新增 INT-18 合成混合案例。新增 trace 隱私、診斷類別和回執測試；拒寫會同時留下失敗原因及帶狀態的 `tool_result`，多筆寫入逐項串接 revision。

G01 相關修改檔案：

- 新增：`src/advisor/intake-observability.mjs`、`test/intake-observability.test.mjs`、`scripts/run-live-intake-case.mjs`、兩份合成 replay JSON、`docs/v4-rebuild/22-advisor-review-brief-2026-11-28.md`。
- Trace／run／資料回執整合：`src/advisor/runtime.mjs`、`src/advisor/run-registry.mjs`、`src/advisor/chatgpt-plan.mjs`、`src/advisor/local-model.mjs`、`src/advisor/consent-managed-model.mjs`、`src/server.mjs`、`src/persistence/conversation-store.mjs`、`src/platform/capabilities.mjs`。
- 回歸測試：`test/runtime.test.mjs` 及 `test/run-registry.test.mjs`。

## 驗收證據

### 離線／合成回歸

最後一次完整驗證命令：`npm run verify`，在允許本機 Portless loopback 的執行環境完成，exit 0：

- TypeScript／JavaScript module syntax 檢查：108 個檔案通過。
- `npm test`：317 passed、0 failed。
- Demo、對話 facts、Actuals、model consent、ChatGPT plan provider wiring 驗收：全部通過。
- built package 建置、built demo 及 built conversation facts 驗收：通過。
- 最後新增的 trace-off 開關和 runtime trace revision／拒絕回執定向測試：在完整驗證前通過。

首次在受限沙盒執行時，本機 Portless 連線遭 `EACCES`；在允許 loopback 的相同專案驗證流程重跑成功。這是環境網絡限制，不是斷言錯誤。

診斷測試用合成 evidence fixtures 確認多因及 UNKNOWN；這代表診斷映射正確，不等同已對每種真實儲存故障逐一注入故障。Quota 分類透過 fixture 驗證，沒有為測試刻意耗盡方案用量。

### 兩次完整 live replay

每案一個合成計劃、兩個用戶回合；模型均為 GPT-6.1 Terra low，每案 6 次模型呼叫、4 次工具呼叫，任一回合最多 2/10 工具步驟，沒有工具拒絕。原文與 context message 長度一致，回覆斷言通過，沒新增意外財務記錄。

| 案例 | 預期／實際及版本 | 成本與回覆 | 狀態／限制 |
|---|---|---|---|
| INT-17 | 4 筆 facts（本人收入、伴侶收入、現金、年度旅遊預算）及 6 筆待整理月支出，答「全部是港元」後先保存已知資料，再答「預算」後將六筆轉成預算。實際 4/4 facts、6/6 budgets，原 facts ID 保留，revision 1 → 2，無多餘 facts。 | 兩輪耗時合計 45.165 秒；用量 418,159 input / 1,318 output tokens。回覆斷言：預算／實際追問通過。 | 後端 PASS。**Receipt 對帳 PARTIAL**：當時的 budget tool receipt trace 未含六筆月度預算 Record ID；Store 重讀找到六筆，但不能由原始回執證明六筆 ID 一一匹配。此缺口於 INT-18 前修復；INT-17 未做 Canvas 刷新。 |
| INT-18 | 混合本人月入、現金、年度旅遊預算，以及兩筆月支出；第一輪保留支出待整理，第二輪「以上是預算」轉成家用和交通分類。實際 3/3 facts、2/2 budgets；receipt 的 5 個 ID 與重新讀取的 5 個 ID 完全一致，revision 1 → 2，無多餘 facts。 | 兩輪耗時合計 38.348 秒；用量 437,166 input / 847 output tokens。兩項回覆斷言通過：保留混合資料並詢問用途、沿用原金額。 | Backend PASS；再以 Chrome UI 打開 Canvas、整頁刷新並重新選「財務資料」：2 筆分類預算、3 筆財務 facts 及對話逐字稿均仍可見，Canvas refresh PASS。 |

兩案的回覆來源有模型與平台模板；評分欄把資料整合、機器可判定的回覆斷言及語意品質分開。資料整合 PASS、回覆斷言 PASS；語意品質標示 `NOT_SCORED_BY_REGEX_ASSERTIONS`，不宣稱已完成盲評或主觀品質評分。

完整機讀 Trace、來源／回執／重讀證據：[`g01-live-int17-2026-11-28.json`](g01-live-int17-2026-11-28.json)、[`g01-live-int18-2026-11-28.json`](g01-live-int18-2026-11-28.json)。最多兩次 live replay 已用完，不會再重試配額或增加 live 呼叫。

## 驗收清單

| 要求 | 結果 | 證據／限制 |
|---|---|---|
| 基準、責任邊界及既有例外盤點 | PASS | 本報告與架構評審交接圖。 |
| Trace 關聯 ID、模型／prompt、context、呼叫、工具、版本、回覆和結束原因 | PASS（程式＋離線） | runtime 事件及新增 revision／拒寫測試；最終 revision 串接修正未再做 live replay。 |
| 預設遮蔽、合成 full trace 門檻、可停用 | PASS（程式＋單元） | 隱私和 off-switch 測試。 |
| 多因、語意證據、配額分離、無證據 UNKNOWN | PASS（合成診斷 fixtures） | 未對每種 platform/store/provider 故障做實際故障注入。 |
| 驗收器分開原文、提交、回執、保存、重開、回覆及資料／語意分數 | PASS（腳本及 INT-18） | INT-17 早期 budget receipt 缺 ID，已標 PARTIAL。 |
| 合成及既有回歸、構建 | PASS | `npm run verify`，315 tests。 |
| Live 模型驗收 | PASS（2 案） | INT-17、INT-18；兩案均有完整 Trace；最多 replay 限額已達。 |
| Canvas 真實瀏覽器刷新 | PASS（INT-18） | Chrome UI 刷新與重選 Canvas 的可見資料檢查；INT-17 未驗。 |
| 財務資料與計算引擎全面正確 | NOT IN G01 SCOPE | 此 G01 驗證 intake 整合；不是完整計算引擎或理財建議驗收。 |

## 偏離、風險及回退

1. INT-17 的 Trace 來自修復月度預算 Record ID trace 之前的 replay。Store 重讀證明數量及分類金額；沒有一對一回執 ID，因此保留 PARTIAL。INT-18 已覆蓋修正後的 ID 對帳。
2. 最終版本新增的工具前後 revision 串接、拒絕回執，以及 trace-off 開關只有完整離線回歸證據；為遵守兩次 live replay 上限，沒有對兩個既有案例重播。
3. Browser refresh 只在 INT-18 執行。INT-17 的 Canvas 更新未被瀏覽器獨立確認。
4. 目前 trace 是執行 evidence，不能單獨證明模型語意完整；受控盲評、模型對照及更大 P0 矩陣另行安排。
5. 回退只需移除/還原本報告「實作內容」中的 trace hooks、`intake-observability.mjs`、測試和驗收腳本擴充；不回退既有財務工具、修正、UI 或其他未提交工作。臨時停用 trace 可在啟動環境設 `NORTHSTAR_INTAKE_TRACE=off` 並重啟服務；恢復時移除或改回該設定。

## G02 建議（本次不開始）

由外部評審先確認架構與責任分配；之後以獨立的小階段補完 trace revision 的 live 證據、INT-17 Canvas 刷新，以及多案例盲評。再決定是否做逐字稿項目到 receipt 的完整性對照，並測試部分寫入失敗、重送、版本衝突與改口。G01 停止於此，等待評審。
