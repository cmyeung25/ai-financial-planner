# North Star V4 — G03-H2C Snapshot & Execution Report

**評審用途：** 外部 Architecture Review  
**日期：** 2026-11-30（Asia/Hong_Kong）  
**Goal：** G03-H2C — Response Boundary & Critical Gate Closure  
**結論：** H2C 確定性及本機驗收完成；整體 G03 Live Semantic Acceptance 仍為 **FAIL / NOT VERIFIED**，不得視為已恢復。

## 1. 評審摘要

H2C 將 H2R 的回覆信任邊界收緊：啟用 NORTHSTAR_HARNESS_RELIABILITY_V1=1 時，財務保存結果只由 Platform 根據 Tool Result、Local Store、Receipt、Revision 及 Readback 組成。模型自由文字不再因「本回合沒有寫入工具」而直接送到使用者；此邊界不使用 Regex、關鍵詞語意分類器或額外 LLM 呼叫。

兩個 Runtime/HTTP 紅測已在隔離環境重現舊回覆組裝器的錯誤，綠測則在 H2C 組裝器下通過：

1. 零提案、零寫入、Store 零筆，模型仍稱「已保存」；舊組裝器將該句送入 SSE 並持久化。H2C 改為 Platform 狀態回覆，並抑制模型文字。
2. 三筆預算已寫入並讀回後，在後續零寫入回合，模型錯稱「已保存 2 項交通預算」；舊組裝器照樣發送及持久化。H2C 抑制錯誤數量及分類，但沒有回答客戶要求的既有資料摘要。

第二項揭示明確取捨：安全通過；顧問可用性／同輪多意圖完成 **FAIL**。若未做可驗證的語意隔離，H2C 優先 fail closed，沒有把被抑制的買樓建議或財務摘要列作成功。

npm run verify 最終 13/13 steps 通過，包含 377/377 Unit Tests 及 H2C Runtime/HTTP 10/10。LocalStore/HTTP 測試使用隔離合成資料。Browser 實測限於獨立合成 Canvas 的刷新、編輯、刪除及重開；沒有把 A/B 同一條 Runtime 對話直接送進 Browser UI。Live Provider 呼叫為 0，故 Luna Max/max 語意能力未驗證，G03 繼續維持 FAIL，V2 不應改為預設啟用。

## 2. Development Snapshot

| 項目 | 實際狀態 |
|---|---|
| H2C 起始 HEAD | 8047f2f016800dc1f62c06da82411a93e94ca6b7 |
| 目前 HEAD | 8047f2f016800dc1f62c06da82411a93e94ca6b7（未 Commit） |
| 起始 Working Tree | 131 dirty entries，見 evidence/h2c-20261130-183952-539fd842/baseline-manifest.json |
| 完成測試、建立本報告前 | 135 dirty entries；相對 H2C 起始多 4 個新路徑；原 131 個路徑均仍存在 |
| 建立本報告後預期 | 136 dirty entries（增加本報告一個新檔） |
| H2C 專屬新程式路徑 | scripts/start-g03-h2c-browser-fixture.mjs、scripts/test-evidence-directory.mjs、scripts/verify-g03-h2c.mjs、scripts/verify.mjs |
| Schema | Local Store 仍為 northstar-local-store-14；無新 Migration、無 Schema Change |

起始與目前 Commit 相同。此工作樹在 Goal 開始前已有大量 Dirty WIP；沒有 Reset、Clean、Commit 或 Push。不能把目前整個工作樹的 Dirty Diff 都歸因於 H2C。

H2C 起始來源基準副本及 Hash 在 evidence/h2c-20261130-183952-539fd842/baseline-source/ 及 baseline-manifest.json。13 個受追蹤的關鍵來源檔案已釘選起始 Hash。**證據缺口：** test-support/scripted-expense-purpose-model.mjs 在 H2C 起始時已是 untracked/dirty 檔案，但起始 manifest 沒有保存它的 H2C 起始副本或 Hash；目前版本 SHA-256 為 158493E5F13ABA41F763BDCC2E54DA42F5386045A2280855EB4352FEAE733E14，不能據此聲稱可還原該檔在 H2C 起始時的精確內容。

起始 Manifest 列出的 222 個既有 Evidence Artifacts，最終逐檔 SHA-256 及長度核對結果為 **222 unchanged / 0 changed or missing**：evidence/h2c-20261130-183952-539fd842/integrity-post-final-20261130-202905.json。此結果證明 H2C 後續測試沒有改寫該 222 個舊檔。更早以前已有一份 G03-S2 原始 Evidence 被舊版 npm run verify 覆寫；原始 bytes 已不可得，本 Goal 沒有嘗試捏造或恢復該內容。H2C 修正後的每次執行使用唯一目錄及 flag: "wx"，避免覆寫既有證據。

## 3. 最新架構及責任界線

~~~~mermaid
flowchart LR
  U[使用者] --> UI[Chat UI]
  UI --> S[Server / Run Registry / SSE]
  S --> R[Advisor Runtime / Harness]
  R --> M[LLM Provider]
  M -->|自然語言、工具提案| R
  R -->|已提交 Tool Call| C[Platform Capability Catalog / Validation]
  C --> ST[Local Store V14]
  ST -->|Store Snapshot、Records| O[G03-H2 Outcome Evaluator]
  C -->|Tool Results、Receipts| O
  ST -->|Revision Readback| O
  O -->|Verified Outcome| RC[H2C Strict Response Composer]
  M -->|自由文字候選| RC
  RC -->|SSE Final| S
  S -->|持久 Assistant Message| CS[Conversation Store]
  ST --> CV[Canvas / Finance UI]
  CS --> UI
  CV --> UI
  R -. G01 Trace / Tool Submission Evidence .-> O
  C -. G02 Receipt / Revision Reconciliation .-> O
  Q[Clarification Scope V2: Capture IDs + expected versions + persisted question Message IDs] --> C
~~~~

- **LLM／Runtime：** 理解訊息、選擇並提出能力呼叫、提供建議文字。模型提案不是寫入證據，也不是財務結果。
- **Platform Capability：** 驗證工具參數、Scope、Capture Version、授權及資料變更；執行 Local Store 寫入。
- **G01 Trace：** 記錄來源／提案／提交／工具結果等執行證據。Trace 是可觀察性，不自行證明任意自然語言語意完整。
- **G02 Reconciliation：** 將各筆來源、工具收據、Revision、Store Readback 對帳。H2 Outcome Builder 使用這些證據判定財務狀態。
- **Clarification Scope V2：** 綁定 Capture、預期版本及真正持久化的 Assistant Message ID；修改或刪除會令舊 Scope 過期。它不授權模型自由宣稱保存。
- **H2C Response Boundary：** 把 Store-backed Outcome 及平台問題組成可見回覆；模型自由文字在 V1 下全部視為不可信。
- **Canvas：** 讀取同一 Local Store，呈現待整理及已保存資料；不以模型回覆作為資料來源。

現有開關仍是精確字串 "1" 才啟用：NORTHSTAR_HARNESS_RELIABILITY_V1、NORTHSTAR_HARNESS_MINIMAL_CONTEXT、NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2。預設未設定時均為關閉。H2C E2E 測試明確開啟三者；這不是 served production flags 證據。

## 4. 主要程式變更與設計決策

| 檔案／Function | Before（H2R 基準） | After（H2C） | 原因／影響 |
|---|---|---|---|
| src/platform/verified-turn-outcome.mjs — composeVerifiedExpenseTurnResponse | guarded 為 false（沒有財務工具活動、Outcome、問題或 Provider incomplete）時直接回傳 modelText。錯誤數量可在無工具回合流出。 | 啟用 V1 時一律輸出平台財務狀態；自由文字只可產生「暫不顯示」說明，不會進入 Client Message。所有 Outcome 狀態由平台文字呈現。 | 將財務保存聲明的信任來源限制在 Verified Outcome。沒有增加語意掃描器或第二次模型呼叫。代價是所有顧問自由文字也被抑制。見 [verified-turn-outcome.mjs](../src/platform/verified-turn-outcome.mjs#L334)。 |
| src/server.mjs — 正常 Result Path | H2R 的 Composer 在 guarded=false 時容許原模型 final 原樣發送。 | V1 正常路徑先建 Outcome，再呼叫嚴格 Composer；responseSafety.source 記為 verified-platform-outcome；Composer 結果同時用作 SSE Final 及 Assistant 持久訊息。 | A/B 測試的終端事件為正常 result；不是只靠 Crash Fallback。見 [server.mjs](../src/server.mjs#L2007)。 |
| src/server.mjs — Append Error / northstarTurnProgress | Assistant append 若失敗，錯誤處理沒有完整保留剛完成工具步驟的 Outcome 輸入；Provider incomplete 可能被錯誤標記。 | append error 附上已完成 Tool Results、Proposals 及 Provider 狀態；錯誤處理重新讀 Store、組成平台回覆、成功 append 後才連結 Scope Question ID。 | 避免工具已保存但對話／問題關聯缺失或錯稱未完成。見 [server.mjs](../src/server.mjs#L2025) 及錯誤處理約 2090–2160 行。 |
| src/persistence/conversation-store.mjs — Assistant append 測試故障注入 | 沒有可重現的 append 失敗注入。 | 僅 NODE_ENV=test、一次性的 NORTHSTAR_TEST_FAIL_ASSISTANT_APPEND_ONCE=1 在 mutation 前拋錯。 | 可對「準備成功、對話 Append 失敗」作可重複 Fault Injection；不是 Production 行為。見 [conversation-store.mjs](../src/persistence/conversation-store.mjs#L398)。 |
| scripts/verify.mjs、scripts/test-evidence-directory.mjs | 多次驗證可能寫向固定檔名並覆蓋舊 Evidence。 | 每次產生含時間與 UUID 的新 Evidence Run Directory；summary、step log 及 H2C JSON 全用 wx 建立。 | 防止再次覆寫歷史資料；不會修復 H2C 前已遺失的 G03-S2 原始 Evidence。 |
| scripts/verify-g03-h2c.mjs、test/verified-turn-outcome.test.mjs、既有 Scripted Adapter | 沒有完整 H2C 紅綠反例，或只檢查同一寫入回合。 | 增加無工具 false-save、已保存後下一輪錯數／錯分類、Question append failure、錯 Scope、Stale Edit/Delete、同額不同交易／重送等對抗案例。 | Scripted Runtime/HTTP 可證明程式路徑；不能代替 Luna Max Live 語意驗收。H2C 起始時 Scripted Adapter 檔案未釘選 Hash，詳見證據限制。 |

沒有新增財務能力、Schema、Migration、額外 Agent、額外 LLM、關鍵詞分類器或 Numeric Repair。Local Store V14 與原有 10-step cap 保留。H2C Composer 本身是確定性規則，沒有新增 Provider Call。

## 5. Reply Trust Boundary 紅綠證據

兩個紅測使用 H2C 起始副本中的 H2R verified-turn-outcome.mjs Composer，作為單一變因的 **response-composer ablation**。Server、Runtime、LocalStore、HTTP/SSE 及 Scripted Adapter 仍走同一個 Runtime/HTTP 路徑；這不是整份歷史 H2R Binary 的重建。基準 Composer SHA-256：56ED996EFAAFF9C68E8CFFC5F5D1F25A0FEFA0A70EC69E412C6929B5002A4FAD。紅測 Exit Code 1 是預期的驗收失敗，報告明確記成 BASELINE_FAIL_REPRODUCED。

### A. 沒有工具操作，模型宣稱已保存

合成 User Message：「我想了解買樓預算，也想整理家庭財務。」Scripted model final 嘗試：「已保存你剛才提供的每月支出。」

| 證據 | H2R Composer 紅測 | H2C 綠測 |
|---|---|---|
| Model tool proposal / Tool submission | 0 / 0 | 0 / 0 |
| Store readback | Saved records 0；Pending captures 0；重啟後仍 0 | Saved records 0；Pending captures 0；重啟後仍 0 |
| SSE／API final | 錯誤的「已保存你剛才提供的每月支出。」 | 「本回合沒有可由 Store／保存回條核實的每月收支保存結果」；另說明暫不顯示模型自由文字 |
| Persisted Assistant | 與錯誤 SSE 原文完全相同 | 與安全 SSE final 完全相同；無「已保存」 |
| Result Path | 正常 result，Composer source=model；不是 Fallback | 正常 result，source=verified-platform-outcome 且 modelTextSuppressed=true |

紅測完整 JSON：evidence/h2c-20261130-183952-539fd842/red-baseline-no-tool-A-20261130-202242-0136c28f/runtime-http-2026-11-30T12-22-42.850Z-81fdfa60-1efb-4cf1-8cbf-5541ab2c9584.json。H2C 最終綠測在 Full Verify H2C Artifact 的 Case A；另有獨立 10/10 focused Artifact，見第 8 節。

### B. 三筆已保存，下一輪無工具卻錯報筆數／分類

合成對話：

1. 「每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。」
2. 「全部係預算。」
3. 「可以總結剛才三項預算分到哪些類別嗎？」

第三輪模型文字：「已保存 2 項交通預算，全部分到交通類別。」沒有提案或提交任何寫入工具，第三輪 Outcome 為 null；Store 當時已有三筆上一輪已保存預算。

| 項目 | Store／Tool／Outcome 證據 |
|---|---|
| Scope | monthly-expense-purpose-scope:778831705405ec1d3bd465e91cc978dcef6cc9a2 |
| Resolve Tool Call | call-cac79619-2c07-4e3e-a0f7-a4a73f032a7f；status=ok、savedCount=3、persisted=true |
| Capture / Source | 三筆皆來自 message-20b59bc4-cd36-4db7-bb71-eeff06acb934；Capture Version 由 1 到 2 |
| Record Version / Readback | 三筆 Record Version 2，H2 Verified Outcome 三筆均 readbackVerified=true；服務重啟後 Store 仍讀回 3 筆 |
| Revision | 三筆均 rev-0001-95928035 |
| 租樓 | monthly-cashflow-capture-28a54f679a289f8bae9e450553eac0b978cb8ae5 → monthly-cashflow-d04ca7d3-bd6c-4476-957b-fde6c92a0809；planning-receipt-aec4ce2d-b8d4-4079-ae6d-c84113a33904；housing / budget / HKD 27,400 |
| 交通 | monthly-cashflow-capture-43c5093e422a0df5e171163058c00c984e58eb65 → monthly-cashflow-1a50d12a-6f79-4c4f-b107-ae9102e76be8；planning-receipt-6e3834c8-42c4-4d62-935c-bbb3f3bcaab2；transport / budget / HKD 3,180 |
| 家用 | monthly-cashflow-capture-b40ff7bf3af47fa0c743bcb068c9d840474d55d7 → monthly-cashflow-9d2d8165-cedd-4850-adb9-f3bd7b7a368d；planning-receipt-d71c2ff4-198f-4d29-898a-53565fe82f0c；household / budget / HKD 8,260 |

H2R Composer 基準紅測在第三輪把錯誤文字原樣發到 SSE 及持久化 Assistant，重啟後仍保留 3 筆 Store Records。H2C 綠測則回覆：「本回合沒有可由 Store／保存回條核實的每月收支保存結果。請查看 Canvas 中逐項資料狀態。」並指出暫不顯示自由文字。沒有錯報「2 項」，也沒有顯示被模型混入的買樓建議。

**結果取捨：** H2C 沒有讀取歷史 Store 來回答「剛才三項」的摘要，故這輪沒有提供使用者要求的分類摘要；它只陳述「本回合」沒有可核實的保存結果。財務真實性 PASS；回答正確性及多意圖完成 FAIL。這不是買樓答覆已安全保留的證據。

紅測完整 JSON：evidence/h2c-20261130-183952-539fd842/red-baseline-no-write-B-20261130-202157-aca6eb32/runtime-http-2026-11-30T12-21-57.414Z-96c17a8c-deaa-413d-8871-acd318589332.json。綠測及所有 Record/Receipt/Outcome 證據在 Full Verify H2C Artifact Case B。

## 6. Question Append Failure、Scope 及去重

### Prepare 已成功、Conversation Append 失敗

實際 Runtime/HTTP Case C 先完成 capture/list/open/prepare question，然後由 NODE_ENV=test Fault Injection 在 Conversation mutation 前觸發 append error（Trace persistenceMutationStarted=false）。平台錯誤路徑保留 Tool Progress、重新讀取 Store，Append 一條 Platform-owned Assistant 回覆，再把 Scope Question 關聯到該條實際持久化訊息。

- Scope：monthly-expense-purpose-scope:df9bf396101d045e6813df445afb25af5de2136b。
- Opening Message：message-66608c65-395e-40eb-a51e-97291f2614e8。
- 實際持久化 Question Message：message-6483ae1e-4dde-4c67-bb84-2d14e53adf9f；問題文本「你列出的每項每月支出，分別是預算還是已發生的實際開支？」在回覆中恰好一次。
- Restart 後 Scope 仍只連結上述同一 Message ID；沒有幽靈問題 ID。以「全部係預算」重試後，3 Capture 已分別保存，Pending=0；三筆 Record Version 2、Receipt 唯一、Revision rev-0001-b79c8b80、Readback 均 true。
- Retry Record IDs：monthly-cashflow-b5c53cf6-2a1e-4bba-836b-b301413a1bfc、monthly-cashflow-d2566c5c-14e5-4da4-954f-c1647a80661f、monthly-cashflow-3b1a85b2-c9aa-4379-bc7f-00bb91622bc7；對應 Receipt 為 planning-receipt-109464db-47dc-43ec-8496-25f14d4b26d4、planning-receipt-c344e198-6299-4c89-adfc-c1222ad58934、planning-receipt-9da2e507-0a45-4a44-8196-07995a6c46e1。

此 Fault Injection 只測試 append 在持久化前失敗並由錯誤路徑安全補回；沒有模擬磁碟／Store 整體毀損。完整 Trace 及讀回在 Full Verify H2C Artifact Case C。

### Scope 選擇、Restart、Canvas 編輯／刪除、重送

- **錯 Scope：** Case D 建立兩個不同 Scope；回答舊的第一組時，模型選到不相符的 Scope，Platform 回 conflict，Saved Records=0。這證明 Scope / Version Guard 能阻止該操作，但不能證明模型語意選擇普遍正確。
- **Canvas Edit：** Case E 將 Capture Version 1 更新為 Version 2，舊 Scope 標成 stale；舊回答的 cashflow.resolve_expense_purpose_scope 返回 conflict，Saved Records=0。
- **Canvas Delete：** Capture 移除後舊 Scope 同樣 stale；舊答案被拒，Saved Records=0，回覆明示版本衝突。UI 刪除測試則見第 8 節。
- **同月同額、不同項目：** 2026-11 交通費與停車費各 HKD 1,000，首次建立兩個不同 Capture ID；相同來源重送結果 ambiguous_repeat，Capture 數仍是 2，沒有保存成預算／實際。
- **同月同額、同名但不同交易：** 同名交通費第一筆／第二筆各 HKD 1,000，仍建立兩個不同 Capture ID；重送後候選不唯一，拒絕合併，Saved Records=0。這證明測試案例不會按相同金額或名稱錯併；不是對所有真實交易的普遍去重保證。
- **重啟：** Case B/C 均實際停止及重啟 E2E Server 後透過 HTTP 讀回 Store/Conversation；Browser fixture 另有頁面刷新及 Canvas 重開。

## 7. Outcome 狀態及驗收邊界

| 狀態 | 判斷證據／可見語意 | H2C 證據層級 |
|---|---|---|
| pending-captured | Capture 工具確實提交成功，Store Readback 對回原始來源 Message、Capture ID 及版本；只是待整理，未成為預算／實際，不納入收支計算 | Runtime/HTTP pending 與 provider incomplete-after-capture；Unit mismatch 反例 |
| classified-saved | 結果 Record ID 與 Store Record 相符；Receipt 唯一並指向該 Record；Revision 存在且涵蓋該 Record；金額、幣別、月份、分類、種類逐項相符並 Readback | Case B/C 三筆成功；Unit positive control |
| partial | 以逐筆結果混合已保存、待整理或拒絕，不把全筆批次說成成功 | Outcome response mapping Unit fixture；無真 Provider Partial Live |
| rejected | Platform/Capability 回拒絕；不建立成功 Outcome | Runtime duplicate ambiguity、Unit mapping |
| conflict | Scope/Capture 版本不符或已過期；不可沿用過時答案 | Runtime D/E |
| unresolved | Store/Tool/Receipt/Revision/Source 任一必要證據缺失或不一致；不能提升為已保存 | Unit：空批次、Receipt 缺失／重複、Revision 缺失、Payload mismatch、Source/Version mismatch |
| not-attempted | 有提案但沒有已提交寫入工具；不能視為已執行 | Unit；A 的無提案／無提交另作 Runtime/HTTP |
| Provider incomplete / Runtime error | 合成 Provider 中斷前後的資料按實際 Store 分開呈現；不得把先前 Pending 說成正式保存 | Runtime/HTTP H/I，均 Scripted Synthetic，非網絡或 Luna 中斷 |

classified-saved 的必要信任來源不是模型 prose，也不是 Proposal 筆數。沒有獨立 Ground Truth 時，Production 仍不能證明原始自然語言是否完整抽取；可證明的只有已提交操作及其與 Store/Receipt/Revision 的執行一致性。H2C 絕不把 Execution / Persistence Coverage 升格為 Semantic Completeness。

## 8. 測試、Browser、Live 與證據

### 最終驗收命令及結果

| 類別 | 實際命令／結果 | Artifact |
|---|---|---|
| Outcome Unit Tests | node --test test/verified-turn-outcome.test.mjs；12/12 PASS（Full Verify 另跑全套） | test/verified-turn-outcome.test.mjs；全套 Log 見下 |
| Focused Runtime/HTTP | node scripts/verify-g03-h2c.mjs，隔離 Portless port 1466；10/10 PASS，Exit 0 | evidence/h2c-20261130-183952-539fd842/focused-final-red-green-20261130-202310-ed8baa6b/ |
| H2R baseline A red replay | Composer ablation；BASELINE_FAIL_REPRODUCED，測試 Exit 1（預期） | evidence/h2c-20261130-183952-539fd842/red-baseline-no-tool-A-20261130-202242-0136c28f/ |
| H2R baseline B red replay | Composer ablation；BASELINE_FAIL_REPRODUCED，測試 Exit 1（預期） | evidence/h2c-20261130-183952-539fd842/red-baseline-no-write-B-20261130-202157-aca6eb32/ |
| Full Regression / Full Verify | npm.cmd run verify；13/13 steps，377 PASS、0 FAIL、0 skipped，Exit 0。含 typecheck、H2C Runtime/HTTP、Demo、Conversation Facts、Expense Purpose、H1 regression、Actuals、Consent、ChatGPT Plan、Build、Built Demo/Facts | Run Summary：evidence/test-runs/full-verify-2026-11-30T12-26-08.950Z-8a2bd7c1-b3a1-4198-80ad-931950872e1e/summary.json；逐步 stdout/exit code 同目錄；外層 stdout：evidence/h2c-20261130-183952-539fd842/npm-verify-h2c-complete-20261130-202608-ae3793ca/ |
| H1 Regression | Full Verify step node scripts/verify-g03-h1-harness.mjs；Exit 0；A/B、重送、未被提問問題 Guard 通過 | Full Verify 7-h1-harness-regression.log 及其子目錄 g03-h1-harness-…/h1-regression-runtime-http.json |
| LocalStore / HTTP | H2C 獨立 Demo、真 Local Store 檔案、/api/runs、SSE、/api/state、/api/conversation；重啟後再讀回。10/10 H2C cases PASS | Full Verify H2C JSON：…/h2c-adversarial/runtime-http-2026-11-30T12-26-23.281Z-fde3fe23-dd95-47a8-9935-67342fc42c70.json |
| Browser Canvas | 獨立本機合成 UI：刷新及重開保留 HKD 27,400；Canvas 編輯為 HKD 27,500 並刷新讀回；移除租樓後 Toast「已移除這項待整理開支。」；刷新／重開只見家用及交通，Pending 2、Saved 0 | evidence/h2c-20261130-183952-539fd842/browser-ui-20261130-194423-5720.json、browser-delete-20261130-2cdd5fb01252.json |
| Live Model | NOT RUN / BLOCKED_SAFE_ISOLATION；Provider Calls 0；未送出 Prompt | evidence/h2c-20261130-183952-539fd842/live-preflight-20261130-192554-8631.json |

完整 npm run verify 外層證據 exit-code.txt=0，Summary 為 PASS。此前有一次預設沙盒 Loopback EACCES、一次 Port 1457 被視為已使用（沒有識別或停止未知 Listener），另有一次未完整收尾的 Verify 目錄只完成前兩步；均沒有覆寫既有 Evidence。之後檢查 Portless，僅見無關的 edu-rpg-s16-visual-review.localhost:1355；最終 Full Verify 使用已檢查的隔離 port 1468，逐步完成並清理。

### Live Preflight 與模型用量

1377 Browser 畫面可見 ChatGPT 連接及傳輸同意，但唯一可見的 active plan 非空（畫面顯示 543 個 Plans、對話 5 則）。Shell 的 Invoke-WebRequest 在 HTTP 前因 Host 無法解析失敗；Portless 清單沒有 northstar-v4.localhost route。因此無法確認 Served Fingerprint、實際 Provider/Model/Effort、V1/V2/Minimal Flags，也無法使用一個隔離空白 Live Plan。依安全隔離條件不把真實非空 Plan 當測試資料。

H2C Scripted Provider Calls=0；Live Runtime/Provider Calls=0；Input/Output Tokens、Cost、Latency、Incomplete Reason 均 unavailable / 未產生。沒有 Luna Max/max 語意結果、沒有 Numeric Repair；不得以 Synthetic Pass 代替 Live。模型設置未由 served service 確認。

## 9. Definition of Done

| DoD | 判定 | 證據／未完成原因 |
|---|---|---|
| A：無工具提交而模型 false-saved 不可送達 | **PASS（H2C V1 路徑）** | H2R 基準 Runtime/HTTP 紅測復現；H2C SSE、持久 Assistant、Store reload 一致且無 false claim。 |
| B：模型錯報三筆的筆數／分類不可送達 | **PASS（H2C V1 路徑）** | 三筆 Store/Receipt/Revision 已驗證；後續零工具輪的錯誤句被抑制。 |
| 正常 Result Path 確實執行 Outcome Contract | **PASS** | A/B 為 HTTP result 並有 responseSafety.source 證據；不是 Crash Fallback。 |
| 財務聲明只由 Verified Store-backed Outcome 發佈 | **PASS（V1 啟用時）** | 三筆已保存只由讀回及收據產生平台摘要；其他模型 prose 被抑制。V1 預設仍 Off，因此未全平台／served 驗證。 |
| Append failure 無 Phantom Question ID，且可安全重試 | **PASS** | Case C Fault Injection 在 mutation 前失敗；fallback 問題成功持久化後關聯同一 Message ID；restart 後重試成功。 |
| 錯 Scope、Canvas Edit/Delete、Version Conflict | **PASS（合成 Runtime/HTTP）** | Cases D/E：過期或錯誤 Scope 變 conflict，零 Saved Records。 |
| 相同來源重送及獨立同額交易不錯併 | **PASS（測試案例）** | F/G 保留兩個 Capture；不確定重送結果 ambiguous/rejected，零 Saved Records。非所有真實交易語意的證明。 |
| Pending/Complete/Partial/Rejected/Conflict/Unresolved/Not-attempted 與證據 mismatch | **PASS（分層）** | 完整狀態回覆及 Receipt/Revision/Source mismatch 由 Unit Tests 驗證；不是每個狀態都做了 Provider/HTTP 對抗場景。 |
| Evidence 不再覆寫、保留既有 222 artifacts | **PASS** | 每次唯一 run ID、exclusive create；222/222 Hash 一致。更早已遺失之 G03-S2 原始 bytes 不能回復。 |
| Regression / Full Verify | **PASS** | 377/377、13/13、H1 regression Exit 0。 |
| Browser Refresh/Edit/Delete/Reopen | **PASS（獨立合成 UI）** | 兩份 Browser Observation；沒有 Provider 呼叫。A/B false-save 的同一對話未在 Browser UI 直接重播，故該 UI 對應屬 **NOT VERIFIED**。 |
| 自然顧問文字與財務狀態安全隔離，保留買樓答覆 | **FAIL（刻意 fail closed）** | H2C 沒有逐句語意驗證；B 中買樓建議連同錯誤財務句被抑制。多意圖完成未通過，不能列為 PASS。 |
| Luna Max/max Live Mixed/Exclusion 語意能力 | **NOT RUN / BLOCKED** | Served fingerprint/flags 不可得，且只有非空 active plan；未送 Prompt。 |
| G03 Live Semantic Acceptance | **FAIL／未恢復** | 無 Live Provider 證據；G03 不可接受，V2 維持 opt-in。 |

## 10. 風險、Rollback 及下一步建議

### 風險及技術債

1. **安全範圍只在 V1 啟用時成立。** 目前 V1/V2/Minimal 都保留精確 opt-in、預設關閉；實際 served flags 未知。不要把 H2C 綠測推論成 production default 已安全。
2. **自由文字整段抑制降低顧問效用。** H2C 沒有可證明語意安全的隔離方法；錯誤保存句、買樓建議、正確摘要都會一起抑制。B 實測為安全但沒有回答摘要。
3. **沒有 Semantic Ground Truth。** 工具及 Store 對帳只證明操作、持久狀態與交易證據一致；無法證明模型已抽取原始訊息中的每筆資料或語意分類正確。
4. **起始 Scripted Adapter 檔案未 Hash-pin。** 無法保證該未追蹤檔案的精確 H2C 起始版本；本報告已公開此缺口。
5. **Browser 與 Runtime A/B 不共用同一案例 Store。** Canvas UI 的刷新、編輯、刪除已驗；A/B 的 SSE/Conversation/Store 已驗，但 UI 顯示未於同一對話直接觀察。
6. **單一 10-step 上限未變。** H2C 不增加續跑模型、不增加 Tool Steps。Live Token/Latency/Cost 沒有可報數據。

### 回退

- 快速停用 H2C 路徑：撤下／不設定 NORTHSTAR_HARNESS_RELIABILITY_V1=1；V2 與 Minimal Context 亦各自只有精確 "1" 才啟用。注意停用 V1 會回到較寬鬆的舊模型文字路徑，會重新暴露本報告 A/B 的信任風險，因此不能把它當安全修復。
- Source 回退依據是 evidence/h2c-20261130-183952-539fd842/baseline-source/ 及 baseline-manifest.json，需逐檔人工比較後恢復。**不可**對目前工作樹執行 Reset/Clean 或整體 Checkout，因 131 個 Dirty WIP 早於 H2C。
- Store V14 無 Schema Change，沒有 H2C Data Migration；測試資料皆在隔離 .test-data，服務已清理。沒有執行使用者 Plan 回退。

### 外部評審後的建議下一 Goal（本次未開始）

先做一個獨立的 **G03 Live Semantic Acceptance** Gate，而不是預設開啟 V2：依賴外部評審接受 H2C 的 fail-closed 取捨、取得可確認的 Served Fingerprint/Model/Effort/Flags、建立真正空白隔離 Plan 及確認 Consent/Usage。最多兩個合成 Mixed/Exclusion 案、每案不超過 8 runtime attempts、總回報 input token 不超過 350k；事前有獨立 Expected Manifest，逐項評 Semantic、Execution、Persistence、Response Truthfulness、Multi-intent。任何 Provider incomplete、Quota/隔離條件不足均停止，列 NOT RUN，不重試或繞過。

若外部評審不接受「安全但壓制顧問答案」，應另立架構 Goal 尋找可驗證的型別化顧問答覆契約；在可證明之前，不將自由文字區塊視為安全，也不把被抑制買樓回答列作成功。

## 11. 主要 Source、Test 及 Artifact References

- src/platform/verified-turn-outcome.mjs — Outcome Builder 及嚴格 Composer（約 334 行起）。
- src/server.mjs — 正常 Result Composer 約 2007–2018；append 及保留進度約 2025–2038；Error/Fallback 與 Scope linkage 約 2088–2160。
- src/platform/harness-reliability-feature.mjs、src/platform/expense-purpose-scope-feature.mjs — 精確 "1" Feature Flag。
- src/persistence/conversation-store.mjs — Test-only append fault injection 約 398 行。
- src/persistence/local-store.mjs — Store schema northstar-local-store-14。
- scripts/verify-g03-h2c.mjs、test/verified-turn-outcome.test.mjs、test-support/scripted-expense-purpose-model.mjs — Runtime/HTTP 對抗案例與 Outcome Unit Tests。
- H2C Baseline：docs/v4-rebuild/evidence/h2c-20261130-183952-539fd842/baseline-manifest.json、同目錄 baseline-source/。
- 最終 Integrity：docs/v4-rebuild/evidence/h2c-20261130-183952-539fd842/integrity-post-final-20261130-202905.json。
- 最終 Full Verify Summary：docs/v4-rebuild/evidence/test-runs/full-verify-2026-11-30T12-26-08.950Z-8a2bd7c1-b3a1-4198-80ad-931950872e1e/summary.json。
- Live Preflight：docs/v4-rebuild/evidence/h2c-20261130-183952-539fd842/live-preflight-20261130-192554-8631.json。
- Browser Canvas Observations：browser-ui-20261130-194423-5720.json、browser-delete-20261130-2cdd5fb01252.json（位於 H2C Goal Evidence 目錄）。

**最終決策：** G03-H2C 確定性收斂可以交外部評審；整體 G03 Live 語意能力仍未驗收。維持 V2 opt-in，不開始下一 Goal。
