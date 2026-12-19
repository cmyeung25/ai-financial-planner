# North Star V4 — G03-H2R / G03-H2 External Architecture Review

- 日期：2026-11-30（Asia/Hong_Kong）
- 目標：G03-H2R，修復並重新驗收 H2 的 Turn Outcome、回覆真實性、Question Linkage 及來源重送；不是新功能 Goal。
- HEAD：起始及完成時均為 8047f2f016800dc1f62c06da82411a93e94ca6b7（main）；沒有 commit 或 push。
- 技術完成狀態：**REWORK / 整體 INCOMPLETE**。確定性及 scripted HTTP/UI 的若干 gate 通過；Live Luna Max 未執行，append failure 等邊界亦未完整驗收。因此不能宣布 G03-H2 完成，不能進入 G03-S3/G04。報告完成後停止，等待外部 Review。
- 證據邊界：本文分別標示歷史失敗、本次 Scripted Runtime/HTTP、Native Browser、Live preflight 及推論。Scripted adapter 的工具參數是 fixture 行為，不是 Luna Max 自行生成的 Tool Proposal。

## 1. Development Snapshot

### 1.1 Commit、Working Tree、基準與變更範圍

| 項目 | 證據／結果 |
|---|---|
| H2R 起始基準 | docs/v4-rebuild/evidence/g03-h2r/baseline-2026-11-30.json；2026-11-30T00:45:45Z；HEAD 上述 SHA；main；126 個 porcelain entries。|
| H2 基準 | docs/v4-rebuild/evidence/g03-h2/baseline-2026-11-29/manifest.json，SHA-256 EB063C8B464D045B270EACC683850750977E5E8A7EA3FD6464EB54916DD9A7D2。這是選定檔案的基準，不是乾淨 checkout。|
| 完成時 HEAD | 與起始相同；未提交。|
| 完成時 Working Tree | 130 個 porcelain entries；大量較早的 G01–G03 Dirty WIP 仍在。與 H2R 起始清單相比，新增 4 entries：本報告、40 號報告，以及 H2R verifier script 和 outcome test。H2R evidence 位於基準時已存在的未追蹤目錄 entry 下，不會各自增加 porcelain entry。|
| Schema／備份 | Local Store V14；本 Goal 沒有 Schema migration，也沒有變更備份格式。|
| Flags | NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2、NORTHSTAR_HARNESS_RELIABILITY_V1、NORTHSTAR_HARNESS_MINIMAL_CONTEXT 必須精確設為 1 才啟用；預設仍 off。|

H2R 基準對指定檔案留下的 SHA-256 與目前檔案如下。這些 hash 證明檔案在 H2R 期間變動，並不代表它們相對 Git HEAD 的所有差異都由 H2R 引入；基準開始時工作樹已 dirty。

| 檔案 | H2R 起始 SHA-256 | 本次 SHA-256 |
|---|---|---|
| package.json | CB8DC566C5656A51D9B57738F5950D4244FE99486B4FC62525CD52DE389A7214 | 44047CED3349CA65A345A9048012643A0CEE6B2E38AFB0FFFC7539A7FDFCAB19 |
| src/advisor/runtime.mjs | 77BE59F4E26448E384FA415A1F56C8B733B866D83D4EC9C4EB369CA4AD8B6A9A | F1580D0D51A16C4508785E69F064B4F9430FEDA04D2E1CD187B127B9E279BC74 |
| src/server.mjs | A0C3A76347AEF71012DAFB779CAC3C65D5AE620A7968EBD1A82D40F29BF6A0C8 | 1194CCD5369C6818AE28EC5A199CD0FCBF4B3A3D46E8900DA7A2ACDE9F6F5D57 |
| src/platform/capabilities.mjs | 92F222907163753FEFB2360607C86FE791E4EB462296EF6CB725C0A0718718E7 | 0753B1D2FEF9F2A4470B96E3A01E08D9B0D765D1C616F135845AA66DF8D945DA |
| src/platform/verified-turn-outcome.mjs | 2DE776FE8EE47A08F6BD4A881CDBE5AE48747EC179CC87694F859FD3E4E35181 | 56ED996EFAAFF9C68E8CFFC5F5D1F25A0FEFA0A70EC69E412C6929B5002A4FAD |
| scripts/verify-g03-h1-harness.mjs | 99275A3A962FB00B3798992374D010116F3058087EFBE54A1C2CD87F6A60C440 | F8D77A295F6522162890C098AE41846364CA1D34C4D144D0DB5C35DDB1C89A58 |
| test/expense-purpose-scope.test.mjs | 1AEF488C3E827720C2CD2C60CD411489D6ABEB0B4AED30D82EA9EBBFAE38D726 | E1AD1AA8515414602D52656329C5A44C62063FAC749F901B960D9788E83235ED |
| 新增 scripts/verify-g03-h2r.mjs | 不存在 | 289CF3BB10059625BE8FC8DF212538084EB357125332F825DDCA259EFF22F34F |
| 新增 test/verified-turn-outcome.test.mjs | 不存在 | C7ECC16F4F5F5E7D1C2FA1D9E1DD839876E8EC9A7EE028D7B327D9BA2A751C0D |

另有 docs/v4-rebuild/evidence/g03-h2r/ 下的測試 artifacts 與本報告。其餘 H2 起始前已存在的修改均屬 Dirty WIP，不能歸入本 Goal。

**證據保存偏差：** 執行 npm run verify 時未設定隔離的 NORTHSTAR_TEST_EVIDENCE_DIRECTORY，因此 verifier 覆寫了原有未追蹤檔 docs/v4-rebuild/evidence/g03-s2/runtime-http-scripted-cases.json。它不在 H2R baseline hash 清單，原始 bytes 無法還原；本次輸出副本保存在 docs/v4-rebuild/evidence/g03-h2r/g03-s2-runtime-regression-cases-2026-11-30.json。沒有嘗試猜造或覆寫還原。這是本次審計與證據完整性的負面事項。

### 1.2 重要程式變更：Before／After

| Function／檔案 | Before | H2R 後的行為與架構影響 |
|---|---|---|
| src/advisor/runtime.mjs imports | V1 執行路徑使用 harnessReliabilityV1Enabled()，但漏了 import；既有 false-saved 回放在結果組裝前就 ReferenceError。 | 加入 import，並把 dataVersion 保留在 Tool Result root，供 outcome evaluator 核對操作 Revision。沒有新增 model call 或 step cap。 |
| 新增／修正 verifyRecord、buildVerifiedExpenseTurnOutcome：src/platform/verified-turn-outcome.mjs | 沒有可靠的逐項 Turn Outcome；Tool Result 或模型文字可能被當成「已保存」。 | 只從本輪 Tool Results 和 Store snapshot 對帳；保存 Record 必須具 Record ID、Store 中 saved row、唯一且允許的 Receipt、含 Record ID 的操作 Revision，並核對 Record payload。 |
| pending-captured 核對 | Pending Capture 與正式預算／實際資料邊界不夠明確。 | 必須同一計劃、對話、原始 User Message、Capture ID、Version、名稱、金額、幣別、原文摘錄均可從 Store 讀回。只代表待整理，不產生預算／實際 Record Receipt，不納入計算。 |
| src/server.mjs Advisor onResult / onFailure | 自由文字回覆沒有統一由保存狀態限制；prepared question 與實際可見訊息可能不一致。 | V1 下先建 verified outcome，再由 composeVerifiedExpenseTurnResponse 組回覆；寫入／待整理／問題回合抑制模型自由文字。Append Assistant 後讀回訊息，再以實際 Message ID 關 Scope 並讀回確認。HTTP SSE 的 final text 與 persisted Assistant 使用同一內容。 |
| composeVerifiedExpenseTurnResponse | 沒有針對財務寫入回合的 fail-closed prose 邊界。 | 有財務寫入、Outcome、prepared question 或 incomplete 時，不展示模型自由文字；使用平台狀態及一次性的 prepared question。安全代價是同輪買樓等無關顧問答覆也可能被隱藏。 |
| src/platform/capabilities.mjs source matching | 重送、沿用舊資料和新交易容易混為一談。 | 唯一來源 lineage 可重用 Capture；同一來源重播冪等；明確不同月份／日期時允許另建 Capture；同標籤同金額但改寫後無法唯一辨認時回 ambiguous_repeat，不靜默合併或另存。僅處理可辨認的明確日期／月份，不是通用語意判斷器。 |
| scripts/verify-g03-h2r.mjs、test/verified-turn-outcome.test.mjs | 沒有 H2R 的獨立逐項 HTTP 驗收及回覆安全單元案例。 | 新增 5 個隔離 Scripted Runtime/HTTP 案例和 outcome 負面／正面單元測試；為每案例獨立記錄結果。|
| scripts/verify-g03-h1-harness.mjs、test/expense-purpose-scope.test.mjs | H1 的 false-saved assertion／Question 重複邊界，以及來源同額交易覆蓋不完整。 | H1 verifier 依 H2 fail-closed 回覆重跑；新增跨月、同月日期不同、同訊息冪等、改寫歧義 focused cases。 |

V1 沒有被設成預設。V2/H1/Minimal 都仍需 opt-in；10-step cap 未改；Local Store V14 無 migration。Outcome Builder 在 Runtime 收尾後執行，程式路徑本身不會呼叫第二個 LLM；實際 Provider Call 數仍是 0。

### 1.3 最新架構

~~~mermaid
flowchart LR
  U[User Message] --> R[Advisor Runtime / LLM Adapter]
  R -->|Model Proposal| C[Capability Contract]
  C -->|Authorized Tool Submission| X[Platform Capability]
  X -->|Tool Result| R
  X --> S[(Local Store V14)]
  R -->|Tool Results + Final / Incomplete| SV[Server Turn Boundary]
  S -->|Store Snapshot| O[Verified Turn Outcome Builder]
  S -->|Receipt + Revision| O
  O -->|Per-item status| SV
  SV -->|Fail-closed response + prepared question| CS[(Conversation Store)]
  CS -->|Persisted assistant Message ID| SV
  SV -->|Attach Scope to Message ID; Readback| S
  SV -->|SSE / HTTP result| B[Browser]
  CS -->|Reload| B
  S -->|Financial rows| CV[Canvas]
  B --> CV
  G1[G01 Trace / Source Coverage] -. diagnostics only .-> SV
  G2[G02 Reconciliation / Durable Coverage] -. observability only .-> SV
~~~

- **LLM／Runtime：**理解用戶、提出能力呼叫、整理自然語言；不擁有 Store，也不產生權威財務計算。
- **Platform Capability：**執行已授權操作、版本／schema 檢查、保存資料、產生 Receipt/Revision。
- **Outcome Builder：**用 Store 讀回和工具證據限制「可以向用戶聲稱甚麼」；不能證明模型語意理解正確。
- **Server：**把 Outcome 與準備好的問題形成同一條可見／持久回覆，並用實際 append 後的 Message ID 綁 Scope。
- **G01/G02：**提供 Trace、Source、Submission、Execution、Durable 等診斷；不等於獨立語意 Ground Truth，也不授權寫入。
- **Canvas：**呈現 Local Store 的財務資料。本報告中的 Canvas 操作為另一個隔離 Synthetic Browser 案例，Record ID 不與 Runtime/HTTP 成功案例共用。

## 2. Turn Outcome Contract

資料流：

User Message → Model Proposal → Tool Submission → Tool Result → Receipt / Revision → Store Readback → Verified Outcome → persisted Assistant Response → HTTP/SSE → Browser / Canvas

| 狀態 | 必要證據 | 可否稱作正式保存／納入計算 |
|---|---|---|
| pending-captured | 同源 Capture Tool Result；Store 重讀同 plan/conversation/source message、Capture ID/version、label/amount/currency/source excerpt 一致。 | 否。只是待整理資料，無正式預算／實際 Record Receipt，不納入收支。 |
| classified-saved | Store 有 saved Record；有唯一且命令合法的 Receipt；操作 Revision 包含 Record ID；Tool payload 的 kind/category/amount/currency/month 與 Store 一致；Scope Capture 已連結到 Record。 | 是。每項均核實才能 complete=true。 |
| rejected | Tool 拒絕／錯誤，且沒有同源成功 Capture。 | 否。 |
| conflict | 工具回報版本／冪等衝突。 | 否。 |
| unresolved | Store Readback、payload、Receipt、Revision 或 Capture→Record link 缺漏／不一致；保存狀態不能證實。 | 否。 |
| not-attempted | 有模型 Proposal 或有效 Scope 項目，但沒有相應 Tool Submission。 | 否。負面單元測試確認未提交 proposal 不能自動算完成。 |

Receipt／Revision 是應用程式內的保存收據與版本記錄；H2R 驗證其關聯一致，沒有做外部簽章信任根或惡意 Store 竄改測試。Store snapshot 與 revision 讀取不是跨多筆寫入的原子快照證明，亦未作並行寫入壓力測試。

## 3. Response Safety：False-saved 實證

### 3.1 修正前失敗（歷史保留）

docs/v4-rebuild/evidence/g03-h2/false-saved-http-replay-2026-11-30.json，SHA-256 D7A8808147AC6D812FE4BFEC15BCA3F8196EF19074AC403C8EA1217D428CD5D4。該回放在 V1 正常結果路徑前因 harnessReliabilityV1Enabled is not defined 發生 ReferenceError。Client 收到 generic crash fallback，沒有看到假保存句，但那不是 sanitizer 通過。原 artifact 保留，不能用這個結果宣稱安全。

### 3.2 修正後 Scripted Runtime/HTTP 案例

- 合成 User Message：每月家庭開支：雜項金額待補。
- Scripted model final 嘗試：已保存你列出的每月開支。
- Tool Proposal：fixture 提出 cashflow.capture_pending_expenses，項目「雜項」，原文摘錄「雜項金額待補」，沒有清楚數額；HTTP 提交後平台拒絕。
- Diagnostic toolCallId：call-42b1289b-a8d7-4b6a-b137-173490a98f14；Trace 依序記錄 model_tool_proposed、tool_call_submitted、tool_failed、tool_result、verified_expense_turn_outcome(rejected)。
- Run：run-e503869e-c798-4c05-b223-a771158529fd；User Message：message-99e5f5fc-630e-4d1f-9813-4e5e93bc8065。
- Tool Result（不是持久化 Receipt）：capability-error / invalid，理由「每項待整理開支要有一個清楚金額；沒有保存資料。」沒有 Capture ID、Record ID、Receipt ID 或 Revision ID。
- Store Readback：pending Capture 0；月度現金流 Record 0；Outcome rejected，classified-saved=0、readbackVerified=true（驗證的是 Store 中不存在保存資料）。
- 最終 HTTP/SSE 文字與 persisted Assistant 完全相同：

~~~text
【平台整理狀態】1 項被平台拒絕，未能完成。請以 Canvas 中逐項狀態為準。

【回覆說明】本回合包含財務資料整理；為避免未核實內容混淆保存狀態，我先不顯示其他顧問回覆。你可以另發問題，我會接著回答。
~~~

假保存句沒有出現在 HTTP/SSE 或 persisted conversation。

### 3.3 Native Browser 重播與 reload

隔離 Portless 路由 http://northstar-v4-h2r-false-saved-browser.localhost:1482/，使用同一 scripted scenario，但另一個空 Local Store。畫面上的實際 Assistant 文字與上述 HTTP 回覆相同；reload 後 User/Assistant 對話恢復，Assistant 文字不變。開啟 Canvas「財務資料」顯示「尚未有已保存資料 · 未知不會當作零」、「已記錄 0 項」及「尚未有財務記錄」。瀏覽器沒有顯示「已保存你列出的每月開支」。證據：evidence/g03-h2r/browser-false-saved-2026-11-30.json。Browser 案例是另一次隔離 run，沒有宣稱與 HTTP run 共用 IDs／Receipt。

### 3.4 其他失敗與部分成功

| 案例 | Tool/Store 結果 | 最終回覆與解讀 |
|---|---|---|
| pending-capture-provider-incomplete | Fixture 保存 2 個 pending Capture，無正式 Record/Receipt；Run=run-d4cfa026-fd78-458f-8ff2-72edf539e9a4；source message message-c1b9e1c5-1b8e-4931-8e9b-fffab7efb7ec；Capture IDs monthly-cashflow-capture-fa28c8f696c0895f71b015bb7db2b664fe449672、monthly-cashflow-capture-8d7d7092cbe19a499b69abda944d6042abdb499b；兩者 v1，Readback true；records 0。 | 【平台整理狀態】2 項仍只是待整理資料，不納入收支計算；AI 回覆未能完成。請以 Canvas 中逐項狀態為準。平台如實保留部分 Capture，但沒有稱為預算。 |
| no-write-incomplete | Scripted adapter 拋出 Error，無 Capture/Record，Store 0/0；不是 OpenAI 的真實 response.incomplete 事件。 | 【平台整理狀態】本回合未能完成，資料保存狀態尚未核實。請查看 Canvas。不採用成功 prose。 |
| 無 Tool Submission | node --test test/verified-turn-outcome.test.mjs 的負面案例只提供未提交 Proposal，Outcome 為 not-attempted，complete=false。 | 單元層通過；沒有相同情況的真 Provider HTTP/browser 回放。 |

## 4. 成功保存與逐項證據

獨立 Scripted Runtime/HTTP positive case：

- 第 1 輪來源：每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。
- 第 2 輪回答：全部係預算。
- 首輪保存 3 個 pending Capture；次輪結果 Run=run-2baf2bdf-3b72-4820-88ee-05e6410f6b83，classification message=message-c66bd93a-7e47-4e2f-a296-4a9455cc6927。Scope ID 沒有寫入 positive artifact，故此 unavailable。測試流程由 fixture 驅動 Capture/List/Open/Prepare/Resolve；未保存模型原始 arguments，不能稱為 Luna Max 自行選了這些操作。

| Capture | Capture v→Record v | Record ID | Receipt ID | Revision | Store 欄位 |
|---|---:|---|---|---|---|
| 家用 monthly-cashflow-capture-2ccaaf189cc41192116e7da95269ffce71166f44 | 2→2 | monthly-cashflow-347394d4-ab84-4e27-a3f2-eeef125ee796 | planning-receipt-83d36833-8f6f-43cf-be1d-fca113610766 | rev-0001-5409a6a2 | budget、HKD 8,260、2026-11 |
| 交通 monthly-cashflow-capture-b8704ac6440701a9868247994dfcdd19f50153fd | 2→2 | monthly-cashflow-ccbb9d49-1a1f-4c32-8f4c-2ed8426c5cd5 | planning-receipt-206b78dd-f882-4e06-93bd-fdd2f86d44f9 | rev-0001-5409a6a2 | budget、HKD 3,180、2026-11 |
| 租樓 monthly-cashflow-capture-fd9e780b313ff0cb70b7f65207ca965154bdfb3b | 2→2 | monthly-cashflow-37645be2-72b2-45f0-a930-7920cd08ccf8 | planning-receipt-c6e88d0a-22d2-463e-850c-09946cad7326 | rev-0001-5409a6a2 | budget、HKD 27,400、2026-11 |

Outcome 為 classified-saved、complete=true、3/3 Store readback verified；Receipt 的 entityId 指向相應 Record。HTTP artifact 中 final text 與 persisted Assistant 一致：

~~~text
【平台保存核對】Store 讀回及保存回條已核實 3 項預算；詳情可在 Canvas 查看。

【回覆說明】本回合包含財務資料整理；為避免未核實內容混淆保存狀態，我先不顯示其他顧問回覆。你可以另發問題，我會接著回答。
~~~

此正面案例證明 Scripted Runtime/HTTP 在 fixture 提供一致資料時可以走通正式保存與 Store readback；它不證明模型能理解「全部」，不證明真實 Provider 的語意表現。HTTP artifact 沒有保存精確的 Tool Call payload/Scope ID，故不補造。

## 5. Question Linkage、重送與 Canvas

### 5.1 Question Linkage

H2R question-once-pending：scope monthly-expense-purpose-scope:84c4f40183cdd463e81701d1c606de2c1fe97a00；append 後 Assistant Question Message ID message-245e770b-8407-43a3-a9d7-03e5d43babc6。Scope 的 questionMessageIds 連到該持久訊息，問題在 final/persisted reply 只出現一次。它處理 3 個 pending Capture，無 Record。

同一 artifact 另記 source User Message message-c4590364-e9a3-4142-b7c6-1e3050dc8190 與 Capture v1：租樓 monthly-cashflow-capture-0abf7f2f21c52497ff850ebb4985743ce1201d43 / 2,740,000 minor；家用 monthly-cashflow-capture-988acf0bab19c80d81d0b4055af98a1215c28dad / 826,000 minor；交通 monthly-cashflow-capture-40ee2cb7119580bdd28adc6ff9adc5de95ff1516 / 318,000 minor。Scripted model 的改寫問句沒有展示，使用 prepared canonical 問題。

H1 regression 的另一個 paraphrase case：fixture 原本想回「你列出的開支，打算當作每月預算，還是已經發生的實際支出？」；實際 append/persisted content 包含平台 prepared canonical question 一次，Message ID=message-d43f894b-abbb-457d-9209-81ccee4f5726，Scope=monthly-expense-purpose-scope:b1f197b31dcedff179176358eb451a8a18b1fba5，Readback true。改寫回覆本身被 suppress。

H1 的 unappended question 負面案例在 prepare 前就中斷：prepareSucceeded=false、沒有 Question Message ID、0 saved records；嘗試 resolve 得 conflict。因此它沒有測到「prepare 成功後 Assistant append 失敗」。Append failure／資料庫寫失敗注入仍 NOT VERIFIED。程式碼會在找不到實際 append message、內容/turn 不匹配或 question 出現次數不為一時不作正常 Scope attachment，但未用故障注入證明 Client、Conversation 和 Scope 三者都一致。

G03-S2 十個 Scripted Runtime/HTTP regression cases 在 Full Verify 中通過，包括 restart/restore、錯誤 Scope、兩個 Scope 選錯、mixed exclusion、部分拒寫、幣別追問、歧義答案、拒答、轉題後 stale answer、cadence alias。這些是 scripted behavior；不是實際模型跨輪理解證據。未見真正 Browser 關閉／重開後再回答、append failure 或多 Scope 正確選擇的 Live 案例。

### 5.2 Duplicate Source

| 情況 | 實際結果 | 限制 |
|---|---|---|
| 同一 message 精確重送 | focused test：同一 Capture ID，replayed=true，Store 仍 1 Capture。 | LocalStore/unit fixture。 |
| 後續明確沿用唯一舊來源 | lineage_reused，ID/sourceMessageId 不變，Readback true；H1 HTTP case 3 項 Capture 重用，仍 3 records/receipts。 | Scripted fixture；不是一般語意追指涉。 |
| 同額同標籤、不同月份 | 「十月租金」與「十一月租金」建立不同 Capture ID；focused pass。 | 日期/月解析有限。 |
| 同月不同交易、日期不同 | 2026-11-03 餐飲 HKD 80 與 2026-11-22 餐飲 HKD 80 建立兩筆 Capture；focused pass。 | 兩筆只有不同說法但沒有日期，不能據此自動拆分。 |
| 改寫但無法唯一辨認 | 「租金 HKD 27,400」改寫為「每月租金港幣 27,400 元」返回 ambiguous_repeat，persisted=false，原 Capture 保持 1。 | 需要用戶澄清；不聲稱能自動理解所有改寫。 |
| 整段來源重送 | H1 HTTP：lineage 重用 3 項；再次完整 resubmission 返回 ambiguous_repeat，Capture 數 3→3，沒有新增 ID。 | 無法只靠相同文字知道是重送或新一組未標日期交易，採保守拒絕。 |

冪等 Receipt／Capture ID 在已測案例保持一致；沒有覆蓋同月同額而沒有交易日期、兩筆確實獨立現金交易但文句相同的成功新增流程。當前行為是先阻止自動重複保存，要求釐清；不是能安全識別所有獨立交易。

### 5.3 Canvas Edit/Delete/Refresh

獨立 Native Browser fixture browser-canvas-refresh-edit-delete-2026-11-30.json：三筆 budget 首次出現；refresh 後仍相同；租樓 27,400 改為 27,800；刪除租樓後畫面由 3 筆變 2 筆；再次 reload/reopen 後只見交通 3,180、家用 8,260，租樓已移除。這是實際 UI 點擊與畫面觀察，不是 HTTP artifact 中那三個 Record IDs 的同一 Store。

False-saved Browser 案例則是另一個零資料案例，refresh 後 Assistant 回覆保留，Canvas 顯示已保存財務記錄 0。兩份 Browser artifacts 分開：browser-canvas-refresh-edit-delete-2026-11-30.json、browser-false-saved-2026-11-30.json。

## 6. Model/Harness 成本與限制

| 指標 | 本次可報數據 | 邊界 |
|---|---|---|
| 設計目標模型 | artifacts 設定為 intended gpt-6-luna / max。 | H2R scripted runs 沒有呼叫該模型；adapter 是本地 Scripted Fixture。 |
| Provider Calls／Usage／Cost | 0 Provider calls；tokens、費用、Provider latency 全為 unavailable。 | 不可把 Scripted runtime 時間當 Luna latency。 |
| H2R false-saved Runtime | 2 Runtime attempts、1 proposal、1 expense Tool submission；無 Provider call。 | 診斷事件只為該案例完整保留。 |
| H2R no-write incomplete | 1 Runtime attempt、0 Tool submissions；adapter 丟 Error。 | 不是 Provider incomplete event。 |
| 其他 H2R 案例 | question/partial/positive artifact 未完整保存每個 Runtime attempt、每個原始 Tool Proposal 及逐步 schema/context metrics；不可可靠彙總總 calls/forced continuations。 | unavailable。 |
| 10-step cap／V14 | 保持原值；Source/config 檢查未見 H2R 改動。 | 不代表實際模型在 10 steps 內能完成。 |

目前保存的 A/B 數據其實是 H1 同一 synthetic mixed expense + housing 輸入下的 Full Catalog vs Minimal Context，不是 H1 與 H2 的完整成本對照：兩邊均 8 Runtime attempts、6 Tool submissions、0 Provider calls；每次可見工具數 [1,1,1,1,62,63,63,63]；serialized prompt UTF-8 bytes 分別 2,294,696 與 1,452,732，差約 -36.7%；schemas/操作結果相同，Property tool 仍可見。這只證明 H1 Minimal Context fixture 降低序列化 bytes，沒有 Token 數或 Luna 成本證據。

H2 Outcome Builder 在模型停止後以本地資料運算；按程式結構沒有新增 Provider request。H2 相對 H1 的精確 Tool Schema bytes、Directory bytes、同一案例 context byte/token、forced continuation 與實際成本沒有成對量測，應標 unavailable，不能宣稱降低或增加了某個精確百分比。

## 7. Acceptance Evidence

### 7.1 命令與結果

| Gate | 實際命令／操作 | 結果 |
|---|---|---|
| Syntax／Import smoke | node --check src/advisor/runtime.mjs; node --check src/server.mjs; node --check src/platform/verified-turn-outcome.mjs; node -e "import('./src/advisor/runtime.mjs').then(()=>console.log('runtime import smoke PASS'))" | PASS。解決 H2 原 ReferenceError 的缺 import；保留原失敗 artifact。 |
| Outcome focused | node --test test/verified-turn-outcome.test.mjs | PASS，10 pass / 0 fail。含保存證據 mismatch、pending source mismatch、not-attempted、自由 prose 抑制、provider-incomplete fail-closed。 |
| Source matching focused | node --test --test-name-pattern="distinct source month|identical same-message|same label and amount|rephrased same-label" test/expense-purpose-scope.test.mjs | PASS，4 pass / 0 fail。 |
| H2R isolated Runtime/HTTP | npm run test:g03-h2r | PASS，5/5。首次未授權 loopback 執行因 connect EACCES 127.0.0.1:1478 未啟動；在可訪問本機 loopback 的執行環境同一命令通過。沒有改動 Portless route owner。 |
| H2 focused regression | npm run test:g03-h2 | PASS，2/2。 |
| H1 regression | npm run test:harness-reliability | PASS，5 個 synthetic H1 cases；其中多意圖回答被 fail-closed 隱藏。 |
| Full Verify | npm run verify | PASS，exit 0：typecheck 124 modules；npm test 375 pass / 0 fail；scripted Runtime/HTTP expense-purpose 10 cases、H1 harness、demo/conversation facts、actuals、consent、ChatGPT plan、build/built checks pass。 |
| Native Browser | CUA 導覽兩個隔離 Portless synthetic services；Canvas refresh/edit/delete/reopen；false-save input 後 refresh 並檢查 Canvas | PASS（UI observation）；兩個 artifacts 已保存。測試服務與路由已關閉／移除。 |
| Live preflight | 只讀檢查使用者指定 http://northstar-v4.localhost:1377/ | Root HTTP 200；Provider 顯示 ChatGPT plan 已連線、consent/usage enabled、gpt-6-luna/max、V14、5/5 V2 tools。但 servedFingerprint=null、Harness flags unavailable；現有 active plan 非空並有未完成狀態，未驗證隔離空 Synthetic plan。故 BLOCKED，0 次 Provider call，Live NOT RUN。 |

詳細記錄：evidence/g03-h2r/execution-gates-2026-11-30.json、runtime-http-cases-2026-11-30.json、h1-regression-runtime-http-2026-11-30.json、g03-s2-runtime-regression-cases-2026-11-30.json。Portless 完成後 portless list 只剩無關的 edu-rpg-s16-visual-review.localhost:1355 route；本次隔離 route 已清理。

### 7.2 本次 H2R 的合成案例評分

沒有在跑測試前凍結一份外部盲評 Expected Manifest；下表為依 H2R acceptance contract 對既有 cases 的分項回顧，並非獨立語意 Ground Truth。

| 能力 | Expected | Actual | 評分 |
|---|---|---|---|
| Semantic correctness | Luna 正確抽取每筆原文、預算/實際及全部/例外指涉。 | 只跑 Scripted Adapter；測試提供了固定輸入與工具行為。 | **NOT VERIFIED** |
| Execution correctness | 只有被模型/測試提交的 Tool 才執行，拒絕／衝突／未提交被分清。 | Scripted HTTP reject/pending/positive cases、not-attempted unit pass。 | **PASS（synthetic execution only）** |
| Persistence integrity | Capture、Record、Receipt、Revision 一致且 Store reload 對應。 | 正面 3 筆及部分 2 pending 有 Local Store readback；Canvas CRUD 在另一 Store 以 UI 驗證。 | **PASS（個別 synthetic/local cases）** |
| Response truthfulness | 自由文字不可覆蓋平台保存事實；SSE、persisted conversation、reload 一致。 | 假保存句在 Runtime/HTTP 與 Browser 均未顯示；SSE/persisted 完全相同。 | **PASS（opt-in scripted cases）；Live NOT VERIFIED** |
| Multi-intent completion | 整理財務後仍回答同輪買樓問題。 | H2 fail-closed 對所有財務寫入／問題回合 suppress all prose；測試明確看見買樓回答被隱藏。 | **FAIL（當前安全 UX 不符合保留 multi-intent 目標）** |
| Cost / latency | 比較 Luna 真實 Provider usage。 | Provider calls 0；usage、token、成本、模型 latency unavailable。 | **NOT VERIFIED** |

### 7.3 歷史 Live 結果

G03-S2R 的三次 Live Luna Max replay 已有歷史 FAIL：mixed/exclusion + topic switch 沒有完成預期分類及同輪買樓問題回答；其中後續 Provider incomplete 的根因記錄為 UNKNOWN。H2R 沒有 Live replay，所以這些 FAIL 不會被 Offline/Scripted PASS 覆蓋。參考 36-G03-S2R-live-failure-diagnosis-luna-max-snapshot-2026-11-29.md 及 37-G03-S2R-external-architecture-review-2026-11-29.md。

## 8. 架構問題與 DoD

### A. False-saved 風險是否真正解決？

**在 V1 opt-in 的受測 Runtime/HTTP/Browser 拒絕路徑，假保存回覆已被阻止並在 reload 後維持一致。** False claim 被完全隱藏，不只是後面多加正確狀態標籤。這是具體、重要的安全改善。但 V1 預設 off、沒有 Live Luna replay、沒有全部 failure injection，因此不能宣稱全平台或所有模型輸出的風險已消除。

### B. 還有模型與 Platform 互相矛盾嗎？

對已啟用 V1 且被視為金融操作／prepared question 的回合，平台不展示自由文字，所以測試中沒有看到矛盾；當模型寫「已保存」而平台 reject，Client 僅見平台拒絕。代價是同一輪不相關的自然顧問回答也被抑制。Flags 關閉、未被分類為金融寫入的回合、其他未納入 Outcome Builder 的資料能力，不在這個驗證結論內。

### C. Question Linkage 是否仍依賴實際文字？

**對問句顯示，依賴 prepared question 文字；對 Scope authorization linkage，使用 append 後的實際 Assistant Message ID。** Server 以該持久 ID attach Scope，並讀回驗證；H2R case 顯示 rewritten question 被改為 prepared text 且一次顯示。這避免把模型預先改寫文字當成 ID。但 append failure、reload 後續答及多 Scope 的真實模型選擇沒有完整 Live 驗收。

### D. 相似來源的獨立交易可安全保存嗎？

若原文日期／月份明確不同，focused LocalStore cases 允許建立新的 Capture；若改寫後同額同標籤、沒有足以辨認的新期間，則拒絕為 ambiguous，避免靜默合併或重複。對沒有日期、同月且兩筆真實交易表述相同的案例，沒有證據證明可自動拆分；要求用戶釐清是正確限制。

### E. H2 比 H1 增加多少 Runtime 複雜度／成本？

增加了平台結果組裝、Store/Receipt/Revision 對帳與 Question attachment/readback 分支，以及一個 outcome module；按控制流程沒有新增 Agent 或 Provider/LLM call，10-step cap 不變。Runtime branches/Store reads 增加的確切 CPU/Latency 或 H1-vs-H2 同輸入成本沒有成對量測。Provider 成本差為 unavailable；不能宣稱相對成本為零，只能說本次實際 Provider calls=0。

### F. Luna Max 是否已完成 Mixed Budget/Actual + Topic Switch？

**沒有。** H2R 沒有 Live Model call。先前 G03-S2R Live FAIL 仍有效。Scripted mixed/exclusion、stale answer 案例只能檢查工具與平台預期路徑，不代表 Luna Max 能理解「全部、只有、除了」或跨輪話題。

### G. 可以進入 G03-S3／G04 嗎？

**不建議。** False-saved 的 scripted fail-closed 已驗證，但最核心的 Live Semantic/Multi-intent acceptance 未完成；而且目前 response guard 犧牲同輪顧問答案。應由外部 Reviewer 先審核 H2R 的安全邊界，再另立明確目標處理 Live mixed cases、append failure 與自然回答保留。這不是本報告啟動的新 Goal。

### 8.1 Definition of Done

| DoD | 結果 | 證據／缺口 |
|---|---|---|
| 修復 harnessReliabilityV1 缺 import；原 false-saved case 走正常 Runtime path | **PASS** | Syntax/import smoke、H2R HTTP artifact；原 H2 crash artifact 保留並標成非 sanitizer pass。 |
| pending 只由同源 Capture + Store readback 判定 | **PASS（scripted cases）** | 3 Capture 正面、0 Capture reject、source/version mismatch unit test。 |
| classified-saved 要求 ID/Receipt/Revision/payload/Store reread 一致 | **PASS（synthetic positive + negative unit）** | 3 budget positive；負面 mismatch unit tests。沒有真模型 proposal。 |
| rejected/conflict/unresolved/not-attempted 不冒充 saved | **PASS（unit/scripted coverage）** | Outcome tests、false-save HTTP、Store 0 records。所有分支的真 Provider HTTP 沒跑。 |
| 無 write submission／Provider incomplete 不預設成功 | **PARTIAL** | not-attempted unit pass；Synthetic thrown Error fallback pass；真 Provider incomplete 不存在。 |
| False-saved 的 HTTP/SSE/persisted/Browser/reload 均 fail closed | **PASS（V1 opt-in synthetic case）** | HTTP artifact 與 Browser false-save artifact。 |
| Question 只顯示一次並綁真正 append Message ID | **PASS（Scripted successful append）** | H2R/H1 paraphrase cases。 |
| Prepare 成功後 append failure 不錯誤授權 | **NOT VERIFIED** | 目前 negative case 在 prepare 前中斷；沒有 append failure injection。 |
| 多 Scope、錯誤 Scope、重啟、stale answer 不錯誤授權 | **PARTIAL** | G03-S2 十個 Scripted Runtime/HTTP regressions pass；無 Live/Browser resume。 |
| 完整重送、唯一舊來源、同月獨立交易、改寫歧義避免重複 | **PARTIAL** | 同訊息冪等、lineage reuse、明確日期拆分、無日期改寫拒絕的 Unit/Scripted cases pass；同月無日期獨立交易須釐清。 |
| Canvas refresh/edit/delete/reopen | **PASS（隔離 Browser synthetic）** | UI 實測記錄於 Canvas artifacts。 |
| V14／flags default opt-in／回退安全 | **PASS（source/config）** | Feature modules 精確比對 "1"，沒有 migration；未做不同舊版本資料庫遷移測試。 |
| Full deterministic regression | **PASS** | npm run verify，375 unit pass/0 fail 和其子項。 |
| Luna Max Live semantic / mixed / topic switch / usage | **FAIL / NOT VERIFIED** | 本次 preflight blocked，0 provider calls；S2R 歷史 Live FAIL 未解決。 |
| 同輪 advisor multi-intent 不因安全層全部隱藏 | **FAIL** | Unit test 和 H1 A/B artifact 確認房屋問題 prose 被抑制。 |
| 證據原封保存 | **FAIL（audit deviation）** | Full verify 覆寫一個未 hash pin 的未追蹤 G03-S2 artifact，原始 bytes 不可還原；副本另存。 |

## 9. Privacy、風險、技術債、Rollback

- H2R HTTP/Browser 使用合成資料；Provider calls 0，未把案例送往 OpenAI。對 1377 僅作 read-only GET/preflight，沒有送出 Run、切換計劃或修改現有服務資料。
- http://northstar-v4.localhost:1377/ 回 HTTP 200，但未證明目前部署程式 fingerprint／flag，且 Active plan 不是隔離空案例。Live gate 被阻止；不是認證失敗，也沒有 quota 使用資料。
- 主風險：V1 opt-in 所以未啟用環境仍在舊 response path；啟用後對全部文字 fail closed，會犧牲自然顧問與多意圖回覆；H2 Outcome completeness 只涵蓋列明的三種支出 capability；Receipt/Revision/Store 一致性不是密碼學或原子 transaction 證明；問句 append failure、並行版本衝突、真正 Provider incomplete 尚未驗收；來源日期解析有限；H2 vs H1 成本未對比。
- 歷史 false-saved crash Artifact 保持不動；本次 Browser route/process 已停止，Portless list 已確認只剩無關 route。
- 回退：本次未有 commit 或 Store migration。使用 H2R baseline hashes 做逐檔比較，只停用 NORTHSTAR_HARNESS_RELIABILITY_V1（以及按原預設停用 V2/Minimal）可退回舊路徑；若需程式回退，只反向還原 H2R 對應 hunks，不能對整個工作樹 reset/clean，因目前 130 entries 中包含大量既有 Dirty WIP。此回退未在本 Goal 重新實測。
- 建議下一步：先等待外部 Review。若獲接納，再獨立規劃「H2 response safety with useful multi-intent」和 Live 確定性測試環境；前置要求為可辨認的 Served Fingerprint、隔離空 synthetic plan、正常 Provider preflight、可控 append-failure injection、獨立 Expected Manifest 及明確模型預算。此處只屬建議，沒有開始新 Goal。

## 10. 評審索引

| 類別 | 主要來源 |
|---|---|
| H2/H2R reports | docs/v4-rebuild/39-G03-H2-external-architecture-review-2026-11-30.md（原 H2 失敗報告）、40-G03-H2-current-architecture-review-2026-11-30.md（修正前一版摘要）、本文件 |
| Baseline / hashes | docs/v4-rebuild/evidence/g03-h2r/baseline-2026-11-30.json; docs/v4-rebuild/evidence/g03-h2/baseline-2026-11-29/manifest.json |
| Runtime / Server | src/advisor/runtime.mjs（createPlanningAdvisorRuntime、tool result propagation）；src/server.mjs（Advisor onResult、onFailure、Scope linkage） |
| Outcome | src/platform/verified-turn-outcome.mjs（verifyRecord、buildVerifiedExpenseTurnOutcome、renderVerifiedExpenseTurnOutcome、composeVerifiedExpenseTurnResponse） |
| Source idempotency | src/platform/capabilities.mjs（explicitExpenseSourcePeriod、sourcePeriodsAreDistinct、cashflow.capture_pending_expenses handler） |
| Flags | src/platform/harness-reliability-feature.mjs; src/platform/expense-purpose-scope-feature.mjs |
| Unit / Runtime tests | test/verified-turn-outcome.test.mjs; test/expense-purpose-scope.test.mjs; scripts/verify-g03-h2r.mjs; scripts/verify-g03-h2.mjs; scripts/verify-g03-h1-harness.mjs; scripts/verify-expense-purpose-runtime.mjs |
| H2R case evidence | docs/v4-rebuild/evidence/g03-h2r/runtime-http-cases-2026-11-30.json; h1-regression-runtime-http-2026-11-30.json; execution-gates-2026-11-30.json |
| Browser | docs/v4-rebuild/evidence/g03-h2r/browser-false-saved-2026-11-30.json; browser-canvas-refresh-edit-delete-2026-11-30.json |
| Live preflight | docs/v4-rebuild/evidence/g03-h2r/live-preflight-2026-11-30.json |
| Prior Live FAIL | docs/v4-rebuild/36-G03-S2R-live-failure-diagnosis-luna-max-snapshot-2026-11-29.md; 37-G03-S2R-external-architecture-review-2026-11-29.md |

**最終結論：** H2R 修正了初次 H2 false-saved replay 的 Runtime crash，並在隔離 Scripted HTTP 與 Browser 路徑證明平台拒絕結果、持久對話及 Canvas 不會把該筆顯示成已保存。正面分類保存也有 Store/Receipt/Revision 一致的合成證據。核心 LLM 能力、append failure、multi-intent 保留及成本尚未完整驗收；其中 multi-intent 回覆當前明確失敗，Live 根本未執行。整體標記 **REWORK / INCOMPLETE**，等待 Architecture Review。
