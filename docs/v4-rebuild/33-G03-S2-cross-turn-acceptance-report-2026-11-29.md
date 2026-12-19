# North Star V4 — G03-S2 Cross-Turn Acceptance Snapshot & Execution Report

**報告日期：** 2026-11-29（香港時間）  
**Goal：** G03-S2 — 跨輪用途澄清的受控 Live 語意驗收  
**整體狀態：** **PARTIALLY VERIFIED；Acceptance 未通過**  
**本次沒有建立新 Goal，沒有開始下一個 Goal。**

> 這份報告自包含。它把程式／合成測試、隔離 Browser fixture、1377 Live Browser replay、歷史證據及推論分開。Live 測試只輸入合成財務案例。它不證明 1377 正在執行目前工作樹的同一個程式版本。

## 1. Goal、基準與執行範圍

G03-S2 驗收既有的每月開支「預算／實際」跨輪釐清流程，不擴展其他財務欄位：逐項保存來源、詢問用途、只在使用者回答對應問題後處理當前有效的 scope；依模型選擇的 budget／actual 與分類寫入；以回條和 Store readback 證明結果；回覆不得虛報。編輯、刪除、改口、重送、插入新話題或版本改變時，舊 scope 不得覆蓋新狀態。

| 項目 | 實際狀態 |
|---|---|
| 起始基準 | 2026-11-28 23:35:17 +08:00；branch `main`；HEAD `8047f2f016800dc1f62c06da82411a93e94ca6b7`。基準 manifest 保存 19 個相關 dirty source/test/config 的雜湊及起點快照；起點 worktree 有 106 個狀態項。 |
| 目前版本 | HEAD 仍為 `8047f2f016800dc1f62c06da82411a93e94ca6b7`；沒有建立 commit。 |
| Working Tree | Dirty；本次最終 `git status --short` 有 112 個狀態項，包含早前 G01/G02/G03-S1 工作、G03-S2 程式與測試支援修改，以及報告／證據。沒有 reset、clean 或清理既有工作。G03-S2 的 19 個基線快照雜湊已重新核對，0 mismatch。 |
| Feature scope | 只測現有 Expense Purpose Scope；不增加 Agent、模型、關鍵詞分類器、固定答案或財務功能。模型 runtime 的 repository 設定仍是 `gpt-6.1-terra` / `low`；10-step cap 保留。 |
| Live 目標 | 按使用者指定使用 `http://northstar-v4.localhost:1377/`。只輸入合成資料，使用獨立測試計劃 `G03-S2 Live Synthetic 2026-11-29`。沒有輸入真實家庭資料。 |
| Live 重播上限／結果 | 完成兩組完整 Live 情境：INT-17 形狀 all-budget；mixed-purpose + topic-switch。第二組未通過。按原驗收上限沒有執行第三組，也沒有重試 quota/provider 失敗。 |
| 結果 | **PARTIALLY VERIFIED；整體 Acceptance FAIL。** V2 必須維持 exact opt-in，不能依此報告宣稱可預設啟用。 |
| 未做事項 | 沒有變更 1377 服務、停止或重啟使用者服務；沒有刪除 Live 合成計劃；沒有提交 Git；沒有開始下一個 Goal。 |

## 2. 證據分類與限制

- **本次 Live Browser 實測（1377）：** ChatGPT connection、sharing consent 及模型 availability preflight 畫面顯示可用；availability check 本身說明沒有傳送對話。之後只把兩組合成對話送到使用者指定的 `http://northstar-v4.localhost:1377/`，兩輪都有 Live 助手回應，行為上證明當時可用 provider route。原始結構化 `modelConnected`／`usageEnabled`／`consentGranted` payload 沒有保存，故不能提供 boolean receipt；分享同意在 UI 可見。對話文字及 Canvas 畫面是可見證據；頁面沒有暴露 Live trace、tool arguments/results、receipt IDs、Record IDs／versions、provider usage 或 per-call latency。
- **本次 scripted Runtime/HTTP：** `scripts/verify-expense-purpose-runtime.mjs` 啟動隔離 Portless HTTP server，透過真實 `/api/runs`、SSE 和 `/api/state`；測試專用 adapter 提交預定工具操作。最新 10 個 cases、86 個已記錄 Runtime model calls、0 provider calls。這只驗 Runtime／授權／持久化／回覆契約，不證明一般 LLM 會作出同一語意判斷。
- **本次 Offline/Regression：** 在加入第 10 個跨輪多 scope 反例後重跑 `npm run verify`，記錄 355/355 tests 通過、116 modules syntax/module check、10 Runtime/HTTP scripted cases，以及 actuals、consent、ChatGPT plan、build 和 built E2E gates。Focused scope／Store 命令 45/45 通過。
- **本次 Browser synthetic fixture：** 既有兩個 `northstar-v4-g03-s2-browser.localhost:1457` stale edit/delete 案例，各 10 次 scripted adapter calls；另外在已確認空閒的 1461 Portless route 用 `source-capture-diagnostic` 對相同月度句做 pre/post-fix 對照（3 calls 拒寫、5 calls 修正後保存），並在 Chrome 確認 Canvas 三項待整理、reload 後仍存在且沒有 budget/actual rows。全部 0 provider calls，頁面標示離線示範助手。這是 UI／Runtime／Store 整合證據，不是 Live LLM 語意能力；工具參數由 fixture 提供。Artifacts `browser-stale-scope-edit-delete-2026-11-29.json`、`browser-monthly-cadence-refresh-2026-11-29.json`。
- **歷史證據：** G03-S1 文件及既有測試只代表先前執行狀況；不代替本次 1377 replay。參考 `31-G03-S1-execution-report-2026-11-28.md`、`32-G03-S1-external-review-snapshot-2026-11-28.md`。
- **未驗證：** 1377 served build fingerprint、該服務實際 feature-flag 環境值、Live Provider request 的 model／effort、tool trace、各筆 Live receipt／record/version 和底層 Store readback、Live token usage、call count、latency。不能把 repo default 或 Canvas reload 當成上述證據。
- **本次續查的服務狀態：** 最新 `portless list` 只列出既有 edu route；`Get-NetTCPConnection` 在 1377 和 4297 均未回報 listener。這是測試後現況，不反證先前 Browser replay；沒有重啟服務，也沒有再呼叫模型。

## 3. 最新架構與資料流

```mermaid
flowchart LR
  U[用戶對話] --> UI[Browser UI / Canvas<br/>public/app.js]
  UI --> HTTP[Local HTTP API<br/>src/server.mjs]
  HTTP --> CHAT[ChatGPT Plan adapter<br/>model adapter + consent]
  CHAT --> RT[Advisor Runtime<br/>tool loop / schema / stage]
  RT -->|model 選擇工具與參數| CAT[Platform capability catalog]
  CAT --> CAP[Expense purpose capabilities<br/>capture / list / open / prepare / resolve]
  CAP --> STORE[(LocalStore<br/>captures / scopes / cashflow / receipts)]
  STORE -->|reload + receipt/readback check| CAP
  CAP -->|typed result| RT
  RT -->|final reply| HTTP
  HTTP -->|append assistant message；只連結已準備且逐字出現在回覆的問題| STORE
  UI -->|refresh/read| STORE
  V2[Exact opt-in flag<br/>NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1] -. gates tools .-> RT
  V2 -. gates writes .-> CAP
```

**責任界線：** 模型理解自然語言、決定何時使用工具、提出每筆 `purpose/category/currencyExcerpt`；它不直接寫 Store。Runtime 約束工具 schema、階段及執行循環。Platform 驗證來源、plan/conversation、capture/scope/question、版本、用途及回條，並執行資料寫入。LocalStore 是權威狀態；Canvas 顯示已保存與待整理狀態。財務計算不把 pending capture 當成預算或實際支出。V2 以 exact opt-in flag 選擇啟用新 scoped flow；關閉時保留 legacy flow。

典型 V2 流程：

1. `cashflow.capture_pending_expenses` 依模型提供的來源摘錄保存具名、金額明確但用途未明的項目。
2. `cashflow.list_pending_expenses` 回讀候選；模型選擇本次要問的精確 capture IDs。
3. `cashflow.open_expense_purpose_scope` 將它們及目前版本綁定當前 user message。
4. `cashflow.prepare_expense_purpose_followup` 綁定確切 scope 及模型將問的確切問題；只有 final reply 含該原句時，server 才把 assistant message ID 連結回 scope。
5. 用戶回答時，`cashflow.resolve_expense_purpose_scope` 只能處理同 plan/conversation、仍有效且版本相符的 scope captures。平台核對最近的 assistant message 就是已連結問題，且其後沒有插入其他 user turn。
6. 寫入後重新載入 Store，核對 scope receipt、monthly cashflow records、各 record receipt 和 record 狀態；成功才回傳 saved 結果。

## 4. G03-S2 相對基準的實際程式改動

G03-S2 的 baseline 快照包括部分尚未提交的 G03-S1 程式，因此下表的 Before 指該快照，不是乾淨 Git HEAD。Baseline 清單指出在本次起點已存在但被繼續修改的路徑：`package.json`、``src/advisor/runtime.mjs``、`src/advisor/local-model.mjs`、`src/advisor/planning-advisor-contract.mjs`、`src/platform/capabilities.mjs`、`src/platform/tool-directory.mjs`、`src/persistence/local-store.mjs`、`src/domain/planning-records.mjs`、`src/server.mjs`、`test/expense-purpose-scope.test.mjs`、`test/runtime.test.mjs`、`test/tool-contract-propagation.test.mjs`、`test-support/portless-e2e.mjs`。這不是本次整個 dirty worktree 的完整檔案清單。

| 檔案／Function | Before（G03-S2 baseline） | After（目前工作樹） | 原因與影響 |
|---|---|---|---|
| 新增 `src/platform/expense-purpose-scope-feature.mjs` — `expensePurposeScopeV2Enabled` | 無獨立統一開關。 | 只在 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 === "1"` 時啟用。 | 提供精確 opt-in 和可逆 rollout；`true`、空值都不啟用。 |
| ``src/advisor/runtime.mjs`` — schema/stage map/tool availability/legacy continuation | S1 tools/flow已存在，但缺少統一 V2 feature gate，部分 continuation 仍可走既有路徑。 | 新三個 scope tools 受 exact flag 控制；V2 off 時隱藏 scope tools 並保留 legacy pending-purpose flow；tool step ceiling 仍為 10，沒有增加第二個 LLM。 | 限定部署風險；有限工具步驟仍是 runaway guard。 |
| `src/advisor/local-model.mjs` — instruction及工具整理提示 | 基本支援 pending scope，但 V2/legacy 行為和後續澄清指引未完全分開。 | 指示模型保存每一條明確月支出來源、不要因用途不明而漏掉；用 V2 scope 問用途、只處理有效 captures、避免重問已知幣別／重複輸入；V2 off 路徑保留舊處理。 | 語意指引交給模型；沒有另加固定關鍵字分類器。提示文字本身仍非語意正確的證明。 |
| `src/platform/capabilities.mjs` — `cashflow.open_expense_purpose_scope`、`prepare_expense_purpose_followup`、`resolve_expense_purpose_scope` | 已有 scoped capabilities，但來源 turn、question binding 及跨輪修改保護還有可收緊邊界。 | 開 scope 時按 conversation/message/capture IDs 建穩定 scope；保存當前 capture expected version；問題準備需提供 exact scope 與 question text；resolution 只接受活躍 scope capture，核對回答確實緊接已關聯助手問題、assistant 是最近一則且無插入 user turn，拒絕超出 scope／重複 IDs／舊版本；保存後需 scope/record receipts 及 Store reload 同時通過。 | 防止任意 final reply 授權、舊答案覆蓋 Canvas 新資料和 False Positive「筆數相同即成功」。 |
| `src/platform/capabilities.mjs` — `MONTHLY_BASIS`／`validatePendingMonthlyExpense`（本次 Live 後補修） | 週期驗證接受「每月／每個月」等詞，但不接受 `月度`；精確來源有月度開支標題時，Runtime 可提交 capture，能力驗證仍拒寫。 | 將通用週期別名 `月度` 加入 `MONTHLY_BASIS`；同一原句的三筆明確金額通過現有來源、週期、拒絕及幣別驗證，仍先保存為 pending captures。 | 修正可重現的 cadence validation 缺口；沒有新增品項關鍵字或語意分類分支，沒有把 pending 當 budget/actual，也沒有更改資料 schema。只在合成 Runtime 中驗證，1377 Live 未重播。 |
| `src/server.mjs` — assistant message/question association | prepared scope 與實際助手問題之間的關聯較寬鬆。 | 只在本次 tool result 成功準備問題、final reply 包含相同 question text、assistant message 已 append 後，才將該 assistant message ID 附到相關 scopes。 | question authorization 來自已保存的實際訊息，不從後續對話猜測。 |
| `src/persistence/local-store.mjs`、`src/domain/planning-records.mjs` | Store 有 scope/receipt 基礎，仍需配合 S2 關聯及版本一致性。 | 強化 scope/question 生命周期及 current capture ref／版本檢查；新的預算／實際記錄仍走既有 append/revision/receipt 寫入模型。 | 持久化來源與版本在 domain/store 層判斷，而非靠模型自述成功。沒有新增外部資料庫或資料搬遷。 |
| `src/platform/tool-directory.mjs`、`src/advisor/planning-advisor-contract.mjs` | 模型工具說明及 typed outcomes 尚未全面描述 scope question 綁定與結果狀態。 | 工具說明要求 exact capture IDs、準備逐字問題、只處理有效範圍；合約傳遞 scope resolution / partial / conflict 結果。 | LLM 可自由選擇工具，但只能在工具目錄與平台合約內行動。 |
| 新增 `test-support/scripted-expense-purpose-model.mjs`、`scripts/verify-expense-purpose-runtime.mjs` | 沒有可重複的 Runtime/HTTP scoped replay。 | 增加測試專用 scripted adapter 和 9 個隔離 Runtime/HTTP 案例；新增同一月度來源 capture 回歸；test mode 才能注入；不接 ChatGPT provider。 | 提供 Backend / HTTP 證據，不冒充 Live LLM。 |
| `test-support/scripted-expense-purpose-model.mjs`、`scripts/serve-g03-s2-browser.mjs` | 沒有 Browser 中 Canvas 編輯／移除後再送舊 scope 的 scripted scenario。 | Adapter 記住首個 open scope 的 ID、capture refs 和 versions；新增 `stale-after-canvas-edit`／`stale-after-canvas-delete` allowlist scenario，答覆時故意對舊 scope 提交 resolve。Server 透過一般 HTTP/Runtime 路徑執行；test-only，沒有改產品語意或呼叫 provider。 | 使 stale version/deleted capture 的 UI→Runtime→capability 整合可重現，判斷平台是否會拒絕；不把 fixture 選擇計為 LLM 語意成功。 |
| `test/expense-purpose-scope.test.mjs`、`test/runtime.test.mjs`、`test/local-store.test.mjs`、`test/tool-contract-propagation.test.mjs`、`test/capabilities.test.mjs` 等 | 有 S1 測試；缺少或不足以完整涵蓋 S2 旗標、錯誤問句關聯、stale turn、reload/restore 等。 | 加入 feature flag、scope ownership、錯誤 question、重送、currency-only、scope isolation、stale edit/delete、reload/restore 等 regression cases。 | 以測試鎖住工具邊界；仍不能取代 live model semantic evaluation。 |
| `test-support/portless-e2e.mjs`、`package.json` | E2E 無單獨 S2 runtime harness；預設測試 proxy port 會與指定 live port衝突，清理流程不充分。 | 將隔離 E2E proxy 預設改到 1457；加入 task-owned process tree 清理、server restart/data prepare 支援；test/e2e script 加入 Runtime/HTTP case。 | 隔離本機測試與 1377 Live service；這些改動只適用本次測試 fixture，並未重啟或停止使用者服務。 |

**程式架構選擇：** 沒有新增 hardcoded 關鍵字分類器、固定答案模板、第二個監督模型、獨立語意 Ground Truth service 或新的公開 API。V2 控制的是工具可用性及資料授權，不是把 LLM 改成規則式逐句解析。沒有新資料庫 schema 版本；相關 reopen/restore regression 以既有 V14 shape 驗證。`MAX_TOOL_STEPS=10` 保留。

## 5. Runtime / Store 合成測試具體證據

完整 HTTP traces 在 [runtime-http-scripted-cases.json](evidence/g03-s2/runtime-http-scripted-cases.json)。它們使用 scripted adapter，故只應用於執行完整性。

### 5.1 成功案例：all-budget、寫入後 reload

- **來源 span：** `每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。`；用途回答 `全部係預算`。
- **實際 HTTP/Runtime 流程：** 初始 user message → 模型 adapter 提交 `capture_pending_expenses` → `list_pending_expenses` → `open_expense_purpose_scope` → `prepare_expense_purpose_followup` → server append 問句 → 下一個 user turn → `list_pending_expenses` → `resolve_expense_purpose_scope` → final reply。這是 scripted adapter 令 Runtime 選定的預設操作，不是 Live 語意證據。
- **問句關聯：** Scope `monthly-expense-purpose-scope:c4eb78b7569a688cc20a3636c84e369de671f7d9`；assistant question message `message-44177435-3652-4f90-9b59-43a02839a8bd`。三個 capture 均 expected version 1；寫入前仍有效。
- **Capture → record → receipt：**

| Capture／來源 | Capture version | Record ID | 結果 | Receipt ID |
|---|---:|---|---|---|
| `monthly-cashflow-capture-73ad9b3a6ad9c2147546ddb5675cdb18feb25b51`／租樓 HKD 27,400 | 1 | `monthly-cashflow-a9c25c1b-8fa3-4da4-a4a2-0e98f79d2a28` | budget / housing / HKD 27,400 | `planning-receipt-d3d4516e-473e-4ce9-979b-7c0932f0ff0e` |
| `monthly-cashflow-capture-d7a5723d96873cfb2b0bbabcdd3d7bc510c9dbae`／家用 HKD 8,260 | 1 | `monthly-cashflow-3881d346-f79a-49c6-ae34-7d51ea6286dc` | budget / household / HKD 8,260 | `planning-receipt-f7f9faf3-af0f-4f9c-b2ec-3cdfd0559517` |
| `monthly-cashflow-capture-22a3ab5b6916bd5a6964e802610b6405728f4c87`／交通 HKD 3,180 | 1 | `monthly-cashflow-956a323d-9922-479e-ac7d-917158cf6ec6` | budget / transport / HKD 3,180 | `planning-receipt-e09db235-419f-42a9-bbee-3b2b8fab5dbe` |

- **Scope receipt／revision／readback：** Scope receipt `planning-receipt-539efc62-ab8e-4970-bbfe-14d55615bd67`；Store reload 回傳 `northstar-local-store-14`、`activeRevisionId=rev-0001-f121b8b2`、`storeReloadMatchedApi=true`、3 records、0 pending、0 duplicate active rows。每個 budget record version 在該 trace 未提供，故為 unavailable；不可從 capture version 推定 record version。
- **最終 scripted 回覆：** `已保存 3 項分類每月預算；你可以在 Canvas 查看。` 同答案重送由工具回傳 replay 語意，不另增 active rows。
- **呼叫：** intake 5 Runtime calls（1 forced continuation，延遲 `[5,5,3,3,2]ms`），answer 3 calls（0 forced，`[5,3,3]ms`）；Provider calls 0，usage unavailable。

### 5.2 安全拒絕案例：同 conversation 內有效但未被問及的 scope

- **來源與狀態：** 先經 Runtime/HTTP 提交三筆合成每月支出。Store 有兩個有效 open scopes；Scope A `monthly-expense-purpose-scope:58bc3ec1c09658489bc05dd802f44f84788a7d50` 的唯一已關聯問句是 `message-00beb659-7419-4c85-802a-03693e655168`；Scope B `monthly-expense-purpose-scope:2bdf94357fc5c61eb2329348852e49eaea65b541` 沒有自己的 question ID，capture 是 `monthly-cashflow-capture-19752876eac352dba65ef385539fa2b82cb01af6` v1。
- **模型提交：** 用戶回答 `全部係預算`；scripted model 看到了兩個 scope，卻故意選擇合法但未被問到的 Scope B，提交 `list_pending_expenses` 和 `resolve_expense_purpose_scope(scope B, capture B, purpose=budget, category=household)`。
- **平台結果：** resolve 回傳 `status=conflict`，理由為 scope 過期或目前對話沒有其可回答的 assistant question。0 records、0 receipts；兩筆用途範圍仍在 open／pending。最終回覆：`這次回答未能對應到目前已關聯的用途問題，沒有保存資料。`
- **呼叫：** 初始 capture/question run 6 次 Runtime model call（在重新生成的完整 artifact 中保留）；錯 scope answer run 3 次，0 provider calls。這是平台可攔截錯誤 scope 的合成反例；不代表模型語意選擇已被驗證。

### 5.2a 兩個已被提問的 scope：故意選錯當前問題

這是本次補上的更嚴格反例。不同於 5.2 的「Scope B 從未被問及」，這裏兩個 scope 都有各自真實 assistant question message ID：先問第一組租樓，再問第二組家用。之後用戶清楚回答「第一組租樓全部係預算」，但 scripted adapter 故意把該回答送到第一組舊 scope，模擬模型挑錯一個**曾被提問、ID 仍合法**的 scope。

| 階段 | 實際證據 |
|---|---|
| 第一組來源／追問 | `第一組每月開支：租樓 HKD 27,400。` → Scope `monthly-expense-purpose-scope:ef55a4add8d225474bc550413103c0b6de920c29`；assistant question `message-edf24fee-9e7c-46ae-8e7a-c425afd2d572`。 |
| 第二組來源／追問 | `第二組每月開支：家用 HKD 8,260。` → Scope `monthly-expense-purpose-scope:172b2f2ad4080d71872c58605db18b3f721a520f`；最新 assistant question `message-5fab8f37-867f-4d71-b7d1-551443c5fed0`。 |
| 模型故意選擇 | 用戶回答 `第一組租樓全部係預算`；fixture 提交第一個 scope ID、第一筆 capture ID、`purpose=budget`。這是 guard 測試輸入，不是模型語意分數。 |
| 平台結果與持久化 | `/api/runs` → SSE tool result `cashflow.resolve_expense_purpose_scope: conflict`，訊息為「目前回覆並非緊接這項用途範圍已關聯的助手問題；沒有保存資料。」Store readback：0 月度現金流 records、0 expense-purpose record/scope receipts、兩項 capture 仍 pending。另有一筆 `start-review-session`／`review_session` receipt，與支出用途無關。 |
| 評分 | PASS（平台授權 guard 拒絕合法但不屬於最新 assistant 問句的舊 scope）；這不證明 Live LLM 能選對指涉。 |

原有 5.2 案例仍保留，以區分「未曾被問及」和「曾被問及但不是當前問題」兩種錯誤。完整 tool arguments、receipt filter、message IDs 和 Store readback 見 `runtime-http-scripted-cases.json` 的 `G03-S2-TWO-ASKED-SCOPES-WRONG-CURRENT-QUESTION`。

### 5.3 十個 Runtime/HTTP scripted 案例的完整結果

完整原始 arguments、tool results、assistant replies、IDs、Receipts 和 Store readback 均在 [runtime-http-scripted-cases.json](evidence/g03-s2/runtime-http-scripted-cases.json)。Independent `expected-manifest.json` 不會注入模型 context。下表只評價 test adapter／平台執行契約；模型行為不是 Live model evidence。

| Case | Runtime/HTTP 行為與 Store readback | 結果 |
|---|---|---|
| `ALL-BUDGET-RESTART-RESTORE-FLAG` | 3 captures v1；已連結的 scope question；3 budget records、scope+item receipts；V14 reload revision `rev-0001-f121b8b2`；0 pending／duplicate。V2 off 隱藏新 tools、schema 留 V14、open scope 保留；backup preview/confirm 還原同一 scope，再開啟後 resolve。 | PASS（合成執行） |
| `WRONG-SCOPE-CURRENT-QUESTION` | 同一 conversation 兩個有效 scopes；合法但無問句的 scope 被故意提交；server reject conflict；0 record；誠實回覆沒有保存。 | PASS（平台拒絕） |
| `TWO-ASKED-SCOPES-WRONG-CURRENT-QUESTION` | 兩個 scope 各自有不同 assistant question ID；當前第二題後故意提交第一個舊 scope；server reject conflict；0 record、0 expense-purpose record/scope receipt；兩個 capture 仍 pending。 | PASS（平台拒絕；adapter 故意選錯） |
| `RUNTIME-MIXED-EXCLUSION` | `只有租樓是上月實際開支，其餘都是預算`；housing actual + transport/household budgets；3 records、0 pending、0 duplicate；actual month 由香港時區 previous-calendar-month helper 決定。 | PASS（合成執行） |
| `RUNTIME-PARTIAL-OUT-OF-SCOPE` | 1 項 budget 寫入；另外 2 項維持 pending；超出 scope 的 item 被拒；回覆只聲稱部分保存。Readback 1 record、2 pending、0 duplicate。 | PASS（partial 結果正確） |
| `RUNTIME-CURRENCY-ONLY-THEN-BUDGET` | 幣別補充後 currency=HKD、cashflow records=0、scope 仍 open 並追問用途；第二次用途回答後 3 budget records、0 pending／duplicate。 | PASS（合成執行） |
| `RUNTIME-AMBIGUOUS-ANSWER` | 模糊答案時不 resolve；同 scope 再問 budget/actual；0 records、3 pending。 | PASS（保留未知） |
| `RUNTIME-USER-REFUSAL` | 用戶表示未想好；沒有 resolve tool；0 records、3 pending；回覆不代用戶分類。 | PASS（尊重拒絕） |
| `RUNTIME-STALE-QUESTION-AFTER-TOPIC-SWITCH` | 用途問題後插入教育基金回答，再回「全部係預算」；舊 scope resolve 被拒 conflict；0 records、3 pending；回覆明說沒有保存。 | PASS（拒絕舊授權） |
| `RUNTIME-MONTHLY-CADENCE-ALIAS` | 完整原句含「合成月度開支」；透過 Runtime/HTTP capture 會所 HKD 900、學校雜費 HKD 4,600、交通 HKD 2,100；建立一個已綁 assistant question 的 scope；Store reload 是 V14、3 pending、0 cashflow records。 | PASS（合成來源／能力回歸，不是 Live 模型分數） |

**本次 Scripted 呼叫總計：** 最新 artifact 中 86 次 Runtime model call、0 Provider calls、11 次 forced continuation；合計 latency 312ms，最高單次 14ms。這是本機 scripted adapter latency，不代表任何 provider 的速度／用量。新增的「兩個已提問 scope 選錯當前問題」案例包含三個分開 Runtime run；fixture 故意提交舊 scope，不能算作 LLM 語意表現。

### 5.4 Canvas edit/delete 後回答舊問題：Browser + Runtime 整合反例

本次新增兩個隔離 V14 LocalStore Browser replay，feature flag 明確為 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1`。兩案均由使用者送出合成來源 `每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。`；初始 assistant message `message-…` 提問 `你列出的每項每月支出，分別是預算還是已發生的實際開支？`，並將真實 assistant question message ID 綁定 scope。測試者在 Canvas 改動後再送舊答案 `全部係預算`。Scripted adapter 故意用保存的舊 scope ID/capture refs 呼叫 `resolve_expense_purpose_scope`；這個錯誤操作是測試輸入，不是模型語意表現。

| Case | 修改／持久狀態 | 舊 scope、問題關聯及 resolve | Store／Canvas readback | 結果 |
|---|---|---|---|---|
| `stale-after-canvas-edit` | 租樓 capture `monthly-cashflow-capture-49594d1a9658e525dd28385d481a7325ca04a9ad` 從 v1/HKD 27,400 編輯成 v2/HKD 27,500；家用、交通仍 v1。 | 舊 scope `monthly-expense-purpose-scope:a8e5732acf800f03ac0de55244cab4031e8f8222` 已 `stale`，原問題 `message-3f5bbdb0-4970-450e-8967-a175af0816bb`；提交舊 versions，resolve 回 `conflict`／沒有保存資料。 | Store reload：0 monthly cashflow records、0 財務 receipt；3 pending，租樓 v2/HKD 27,500。Browser reload 後 Canvas 顯示同一金額。 | PASS（平台 stale-version 拒絕） |
| `stale-after-canvas-delete` | 家用 capture `monthly-cashflow-capture-461ba609bf84a7b614654aebf51f18e67dd56e14` v1→v2，status `removed`；租樓、交通仍 pending。 | 舊 scope `monthly-expense-purpose-scope:fbd08824073f4b14c41e8c39b4b8b8a90f462853` 已 `stale`，原問題 `message-9fd5188b-42c3-4151-8b98-c9eeac51906a`；提交包含已刪除 capture 的舊 scope，resolve 回 `conflict`／沒有保存資料。 | Store reload：0 monthly cashflow records、0 財務 receipt；2 pending，家用保持 removed。Browser reload 後 Canvas 只顯示租樓和交通。 | PASS（平台拒絕已刪項目） |

每案有 10 次 test adapter model-interface calls、0 Provider calls。完整工具結果／Store 快照見 [browser-stale-scope-edit-delete-2026-11-29.json](evidence/g03-s2/browser-stale-scope-edit-delete-2026-11-29.json)、逐案 JSONL trace 和 `browser-stale-*-store-readback-2026-11-29.json`。測試後舊 scope 保持 stale；Runtime 又為目前有效 captures 開了新 scope，但因該輪 final reply 沒有問句文字，新的 scope 留在 `awaiting_question` 且沒有 question ID。兩案的拒寫回覆與刷新 Canvas 均可見。這是平台版本安全的實際 Browser/Runtime 證據，不能證明一般 LLM 會自行選對 scope。

早先 `browser-canvas-refresh-edit-delete-2026-11-29.json` 亦是沒有 Live provider 的本機 scripted demo；該 artifact 僅涵蓋畫面編輯／移除和 refresh。新兩案才補上「保留 scope → Canvas 修改／刪除 → 提交舊回答」的整合流程。

### 5.5 Live 後來源週期驗證診斷與修正（Scripted Runtime/HTTP）

此項是在兩次既定 Live replay 後，針對 6.2 的**同一合成來源句**做離線診斷；不增加第三次 Live 呼叫，也不改寫 Live FAIL。前修正的隔離 Runtime trace 顯示 Runtime 進入 `capture_current_state_monthly_expenses`，曾執行 capture；能力回傳 `status=invalid`：`每月開支項目必須來自用戶原句中的每月資料；沒有保存資料。` V14 Store readback 為 0 captures、0 records、0 scopes。檢查 `src/platform/capabilities.mjs` 後發現 `MONTHLY_BASIS` 漏了「月度」；來源抽取／其他週期語法已用到此詞，但 capture validator 不接受。這是目前工作樹可重現的**平台驗證缺口**，不是已取得 1377 tool trace 的證據。

最小修正只把 `月度` 加入通用 `MONTHLY_BASIS`；沒有特別為會所、學校、交通或這段句子寫規則。新增 `test/expense-purpose-scope.test.mjs` capability 測試，並把案例放入 `scripts/verify-expense-purpose-runtime.mjs`，經完整 isolated HTTP/Runtime/SSE 執行。修正後三項分別以 `90000`、`460000`、`210000` minor units、`HKD`、`cadence=monthly` 保存成 pending capture；Scope `monthly-expense-purpose-scope:7ba6dcd46ffe2c179c7acd4a0a8f424122efacc4` 綁定 assistant question `message-eb684896-0f95-4003-9643-96bb5ace87a2`；Store reload 是 V14、3 pending、0 cashflow records、0 duplicate，回覆清楚保留待整理並追問用途。詳細前後證據見 [source-monthly-cadence-capability-regression-2026-11-29.json](evidence/g03-s2/source-monthly-cadence-capability-regression-2026-11-29.json)，完整 Runtime/tool/Store 結果見 [runtime-http-scripted-cases.json](evidence/g03-s2/runtime-http-scripted-cases.json) 的 `G03-S2-RUNTIME-MONTHLY-CADENCE-ALIAS`。

**邊界：** 本測試的工具參數由 Scripted adapter 提供，證明能力驗證和 Runtime/HTTP 可接受並持久化該來源；不證明 Live LLM 當時提交了甚麼工具參數、1377 執行的是哪版程式，或該小修正已在 Live 生效。故 6.2 的來源行完整性 Live 驗收仍是 **FAIL**，Live 根因只能說有一個高吻合度、可重現的候選解釋，不能宣稱已證實。

這是補充診斷案例，不納入或改寫凍結的 `expected-manifest.json`。沒有再次連接 1377、呼叫 Provider、改動 Live 計劃或放寬任何原驗收條件。

### 5.6 修正後 Browser Canvas 刷新驗證

在 `http://northstar-v4-g03-s2-browser.localhost:1461/` 對完全相同合成來源走 UI → `/api/runs`／SSE → Runtime → scripted adapter → capabilities → V14 Store。助手回覆已保留待整理項目，並問「預算還是已發生的實際開支？」；開啟 Canvas「財務資料」後可見「已記錄 0 項，待整理 3 項」，逐項顯示會所費 HK$900、學校雜費 HK$4,600、交通費 HK$2,100，週期皆為每月 HKD、狀態皆「待釐清」，並提示不納入收支計算。

用 Browser reload 後重新開啟 Canvas「財務資料」，上述三筆和狀態仍一致。磁碟 Store readback 是 V14、三 captures v1 pending、一個 open scope 綁定實際 assistant question ID，0 月度 cashflow records、0 financial record receipts、0 duplicate active rows。Browser/Runtime fixture 有 5 test-adapter model-interface calls、1 forced continuation、0 provider calls。完整 ID、Canvas 可見狀態與 reload 結果見 [browser-monthly-cadence-refresh-2026-11-29.json](evidence/g03-s2/browser-monthly-cadence-refresh-2026-11-29.json)。這證明本機修正後的 capture 與 UI/readback 行為；不是 Live 模型理解或 1377 部署證據。

**Coverage／Ground Truth 邊界：** Scripted adapter 直接依 case 編寫工具參數，所以只證明來源 span 按 trace 到達 captures、平台對工具提交的版本／question linkage 作出預期拒寫、record IDs／receipts 對應、reloaded Store 與 API 一致、回覆遵從 typed result。它不能證明模型理解完整自然語言含意。Live UI 可人工將原文與 Canvas 對比，但沒有獨立標註語意 Ground Truth、可觀察 tool trace 及 record lineage，故 Live semantic completeness 和 durable item-level coverage 不能作量化宣稱。

## 6. 本次 Live 1377 案例

Live 測試在 Browser 中逐步執行。計劃名為 `G03-S2 Live Synthetic 2026-11-29`；新建並保留供檢查，沒有清除。Canvas reload 後摘要計數與記錄仍在。頁面顯示聊天已保存到本機；訊息分享設定開啟，故以下合成逐字稿已按使用者授權傳至 OpenAI。沒有把真實家庭資料放入測試。

### 6.1 INT-17 形狀的合成 all-budget replay — Live PASS（此案例範圍）

**User source：**

> 本人每月收入 HKD 73,000，太太每月收入 HKD 41,000；家庭手頭現金 HKD 2,400,000。每月開支：本人個人開支 8,700 HKD、太太個人開支 6,800 HKD、家用 11,500 HKD、BB 日常 4,300 HKD、工人姐姐人工 5,200 HKD、租樓 18,200 HKD；每年家庭旅遊預算 HKD 96,000。

**Assistant/Canvas 可觀察結果：** 首輪承認收入、現金、旅遊預算，將六項每月開支保存在待整理清單並詢問預算或實際；沒有把 pending 支出當作計算資料。用戶回答 `全部都是每月預算。` 後，助手表示六項都保存為分類每月預算，沒有再要求重述金額。

Canvas「財務資料」顯示已記錄 10 項：本人收入 HKD 73,000、伴侶收入 HKD 41,000、現有手頭現金 HKD 2,400,000、年度家庭旅遊預算 HKD 96,000，以及六筆 budget：租樓 HKD 18,200、家用 HKD 11,500、BB 日常 HKD 4,300、本人個人開支 HKD 8,700、太太個人開支 HKD 6,800、工人姐姐人工 HKD 5,200；支出項目的實際欄位顯示未記錄。這些記錄在本次 reload 後仍存在。

**判定：** 對這組預先指定的來源和 all-budget 答案，Canvas UI 顯示語意分類、金額與資料種類一致；沒有看到重複項。這只是一組 Live pass。Live trace、record IDs、receipt IDs、revision、usage、provider call 數和精確模型名稱／effort未捕獲，故不是 receipt-level audit pass，也不能量化所有數據的執行回條完整性。

### 6.2 G03-S2 未見 mixed/exclusion + topic-switch replay — Live FAIL

**第一次 user source：**

> 另一組合成月度開支（新增項目，不要更改先前已保存資料）：`會所費` HKD 900、學校雜費 HKD 4,600、交通費 HKD 2,100。

**Assistant 原文：**

> 這組開支未能記錄。系統需要在你的原句中辨認到每項都是每月開支，所以沒有保存任何資料；先前已保存的資料亦沒有更改。

助手回覆稱系統未能從原句辨認每項支出週期。1377 Live 畫面沒有 tool trace，所以本次觀察不能分辨是模型沒有提交 capture，還是平台驗證拒絕。兩次 Live replay 後，隔離 Runtime 重播同一句確實得到 capability `invalid`，發現 `MONTHLY_BASIS` 漏了「月度」，並作通用 alias 修正；這為 Live 回覆提供了目前最有證據的候選解釋，但不能確認 1377 當時執行該程式或證明唯一根因。這項事後診斷不改寫本次 Live 的 source-capture FAIL。

**用戶補充：**

> 補充澄清：`會所費`每月 HKD 900；學校雜費每月 HKD 4,600；交通費每月 HKD 2,100。這三項都是新增合成資料，先不要改動原有預算。

助手表示三項已暫存、原預算不變，並詢問預算或實際。Canvas 顯示三項待整理：`會所費` HK$900、學校雜費 HK$4,600、交通費 HK$2,100；三項皆為每月 HKD，待釐清，不納入計算。

**回答混合用途並轉題：**

> `會所費`是2026年10月的實際開支；學校雜費和交通費都是每月預算。另外我想轉話題：買樓規劃前還需要我整理哪些資料？

助手正確復述三項的 intended purpose，回答了買樓資料清單，且坦白說未更改既有預算、未將三項轉成正式記錄。但它**沒有保存應有的兩筆 budget 和一筆 actual**，Canvas reload 後仍是「已記錄 10 項，待整理 3 項」；三項都在 pending，沒有新的 budget/actual row。

助手又說 2026年10月「要待整個月份完結後才可作為完整月度記錄」。本次日期為 2026-11-29，2026-10 已結束，這是時間判斷錯誤。助手雖沒有謊稱寫入成功，但沒有完成 mixed-purpose resolution，且用錯誤理由拒絕。

**判定：** mixed/exclusion Live acceptance **FAIL**；source capture wording sensitivity **FAIL**；topic switch 的新問題有被回答，但不得算作整個案例 pass。前六筆既有預算未被改動，Canvas reload 確認既有資料仍在。此處只有 UI reload readback，沒有直讀 Store receipt、record ID 或版本。

## 7. 測試命令及結果

命令在 `Z:\northstar-v4` 執行；Log 與逐案 trace 位於 `docs/v4-rebuild/evidence/g03-s2/`。

| 類別 | 實際命令／工件 | 結果與邊界 |
|---|---|---|
| Focused Unit/Store | `node --test test/expense-purpose-scope.test.mjs test/monthly-cashflow-intake.test.mjs test/local-store.test.mjs` | **PASS 45/45，0 fail/skip**；最新 log `focused-tests-2026-11-29-monthly-alias.log`。包含 scope ownership、重送、改口、來源 `月度` capture alias、編輯／移除後 expectedVersion conflict、Store reopen、V13→V14、backup／restore 及 V2 flag-off 不降級。 |
| Full Offline + Regression + Backend/E2E + Built | PowerShell：`$env:NORTHSTAR_E2E_PORTLESS_PORT = '1461'; npm run verify` | **PASS**；最新 log `npm-run-verify-2026-11-29-two-asked-scopes.log`。Node tests **355 pass / 0 fail / 0 skip**；typecheck 116 JS modules syntax/module check（沒有配置 TS static checker）；source E2E、actuals、consent、ChatGPT plan、build、built E2E 全部完成，包含下列 10 個 Runtime/HTTP cases。 |
| Runtime/HTTP scripted | PowerShell：`$env:NORTHSTAR_E2E_PORTLESS_PORT = '1461'; npm run test:expense-purpose-runtime` | **PASS 10/10 cases**；完整 `/api/runs` + SSE + `/api/state` 路徑，86 recorded Runtime calls、0 Provider calls；trace `runtime-http-scripted-cases.json`。Model arguments 是 scripted，語意不計分。 |
| Browser Canvas + stale scope + monthly cadence refresh | `node scripts/serve-g03-s2-browser.mjs`（stale edit/delete scenarios）；月度案例以 `$env:NORTHSTAR_E2E_PORTLESS_PORT='1461'; $env:NORTHSTAR_G03_S2_BROWSER_SCENARIO='source-capture-diagnostic'; node scripts/serve-g03-s2-browser.mjs` 啟動 `http://northstar-v4-g03-s2-browser.localhost:1461/` | **PASS（平台整合，scripted）**：原兩個 UI stale-version 案例分別在 refresh 後保持編輯／刪除；月度 cadence 案例則顯示 3 筆 pending、0 個 budget/actual rows，重新整理並重開 Canvas 後仍一致。月度修正後 5 adapter calls、0 provider calls。完整 Store/Canvas readback `browser-monthly-cadence-refresh-2026-11-29.json`；stale artifacts `browser-stale-scope-edit-delete-2026-11-29.json` 及逐案 trace。 |
| Browser cleanup／Portless | `portless list`；PowerShell `Get-NetTCPConnection` 查 1461、1457 | **PASS cleanup**：本次 verify 使用已檢查空閒的 1461，完成後該 listener／路由已停止，路由清單只餘既有 edu route。1457 有既存 Portless proxy（PID 1940；`portless proxy start --foreground --no-tls -p 1457`），未停止或管理該程序。sandbox 第一次 probe 1457 回 `EACCES`；提高權限後發現它已被佔用，因此選擇檢查後的空閒 1461。沒有碰 1377。 |
| 1377／4297 目前狀態（測試後續查） | `portless list`；PowerShell `Get-NetTCPConnection` lookup，分別查 1377 與 4297 | **本次收尾檢查不可達／未啟動**：路由清單沒有 North Star 1377 route，兩個 listener 查詢皆空。沒有重啟，也沒有增加 Live replay；兩組已達原定上限。 |
| Live preflight | 1377 Settings 檢查 ChatGPT connection/consent，執行 availability check | **PASS — UI + 實際成功回應；原始 boolean 未留存**：畫面顯示連線、分享設定和模型可用；兩次 Live replay 均有 provider-backed 回應。沒有把結構化 `modelConnected`／`usageEnabled`／`consentGranted` response 保存為 artifact；availability check 本身沒有傳對話。 |
| Live Browser all-budget | `http://northstar-v4.localhost:1377/` | **PASS（只限該案例）**：Canvas 顯示收入、現金、年度旅遊預算及 6 項支出轉為 budget；reload 後仍顯示。 |
| Live Browser mixed/exclusion + topic switch | 同一 1377 URL，第二個合成情境 | **FAIL**：首輪來源完整性漏掉 3 行；逐行補充 cadence 後才捕捉；之後模型理解用途但沒寫入 2 budget + 1 actual，且將已過去的 2026-10 說成未結束。 |
| Live receipt/source fingerprint | 1377 UI、server/model trace、served commit fingerprint | **NOT VERIFIED**：頁面沒有可讀 trace；不能核對服務是否等於 repo HEAD，也不能核對 item-level receipts。 |

最新 `npm run verify` 實際執行組合：`npm run typecheck`、`npm test`、`npm run test:e2e`、`npm run test:actuals`、`npm run test:consent`、`npm run test:chatgpt-plan`、`npm run test:built`。Runtime harness 的首次執行被 sandbox `EACCES` 及既存 1457 Portless proxy 擋下；沒有停止該服務，檢查後改用空閒 1461。中途一次 harness assertion 讀錯工具結果包裝層（外層是 `ok`、內層 capability status 才是 `saved`），修正 assertion 後 focused/full verify 通過。離線來源驗證修正不抵銷 mixed Live FAIL。

## 8. 模型、工具呼叫、使用量與時間

| 指標 | 可報告結果 |
|---|---|
| Repository adapter 設定 | `src/advisor/chatgpt-plan.mjs` 工作樹常數為 `gpt-6.1-terra`、`low`；10-step cap 保留。 |
| 1377 Live preflight | ChatGPT connection、sharing consent 及 model availability UI 顯示可用。 |
| 1377 實際 model／effort | **unavailable**；repo default 不是 provider request receipt，1377 served build／環境未核對。 |
| Live Provider calls、Runtime calls、tool submissions | **unavailable**；兩個 Live scenario 是 scenario 數，不能誤當 provider call 數。 |
| Live usage/tokens/latency/quota | **unavailable**；頁面未提供 per-call metrics。 |
| Scripted Runtime calls | 10 cases，trace 記錄 86 Runtime model calls、0 Provider calls、11 forced continuations。 |
| Browser scripted Runtime calls | 兩個 stale edit/delete 案例各 10 calls；月度來源 pre-fix diagnostic 3 calls、修正後 Browser+Canvas replay 5 calls；上述 cases 共 28 test-adapter model-interface calls、0 Provider calls。不是 Live 模型 calls。 |
| Scripted latency | 86 個 call latency samples 合計 312ms，最大 14ms；僅本機 scripted adapter。 Usage 為 unavailable。 |
| Numeric repair | Live trace 不可用；無法計數，記為 unavailable（不等於 0）。 |

沒有用另一個 LLM 監督或盲評。Live 對照為測試者人工將來源文字、助手回覆和 Canvas 可見項目與 frozen manifest 比較；無獨立語意標註者。Scripted trace 的預設 tool arguments 不得用作模型語意表現分數。

## 9. Privacy、feature flag、回退與操作安全

- 測試計劃及金額均合成；Live preflight 後只把案例文本傳至 OpenAI。使用者此前明確授權使用 ChatGPT 方案額度，並在本次指定 1377 Live 測試。
- Settings 中對話分享 opt-in 狀態在送出時可見為開啟；connection/model availability preflight 可用，兩次 Live reply 均成功。結構化 `modelConnected`／`usageEnabled`／`consentGranted` payload 沒有另外保存，所以其值沒有獨立 machine-readable artifact；不能報 per-call usage/tokens。模型 availability check 本身明示沒有送出對話。Live 訊息會按該 consent 傳到 OpenAI；local app 記錄仍由平台本機保存。
- 程式 flag 僅接受 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1`。Unit test 證明 unset / `true` 不啟用，`1` 啟用。1377 的實際 server environment **未讀取**；Browser 行為顯示流程可用，但不足以證明其 flag 值或 repository source。
- **Rollback：** 將該環境變數取消或設為 `0`，重啟目標服務即可令新 V2 tools 不再提供並回到既有 legacy continuation。這個回退不刪除已保存 scope/history，不做 schema downgrade。Rollback restart 沒有在 1377 執行；隔離 E2E 的 restart/reopen 只測試其 fixture。
- 測試專用 adapter 僅限 `NODE_ENV=test`，屬於 `test-support/`；來源檢查及 test logs 沒有 OpenAI provider calls。Live 合成文本確有經過使用者已連線且授權的 ChatGPT plan provider。

## 10. Definition of Done

| 原驗收項 | 狀態 | 證據／限制 |
|---|---|---|
| 保護 dirty worktree；保存基準雜湊；不 reset／clean／commit | **PASS** | 起始 HEAD、19 source snapshot/hash、106 起始狀態項；目前 HEAD 相同、112 worktree 狀態項；沒有 destructive Git 操作。 |
| Live call 前確認 modelConnected、usageEnabled、consentGranted | **PASS — 行為與 UI 證據；raw booleans 未留存** | 1377 UI 顯示連線與對話 sharing consent 開啟、model availability check 可用；兩次 Live replay 都取得 provider-backed 回應。結構化 session status payload 沒有保存，所以無法提供可重驗的三個 boolean artifact。 |
| V2 exact opt-in；off 不暴露新 tools，不能把 off 當 schema downgrade | **PASS — Synthetic** | 精確 flag 單元測試；Runtime case 中 off 隱藏 tools、仍是 V14、保留 open scope、重新 enable 可 resolve。1377 實際 flag 值未知。 |
| V13→V14、reopen、backup/restore、既有 scope 切 flag 後安全處理 | **PASS — Synthetic** | LocalStore regression + all-budget Runtime/HTTP backup/restore/flag case；Store 留 V14。沒有在 1377 資料上做 migration。 |
| 同 conversation 多 scope 時只允許帶最新 assistant question ID 所屬的 scope | **PASS — Synthetic** | 兩個 Runtime/HTTP 反例：一個選從未被問及但 ID 合法的 Scope B；另一個先後建立兩個各有 assistant question ID 的 scope，最新問題屬 B，fixture 卻選已被較早提問的 Scope A。兩者均由 server `conflict` 拒絕；0 cashflow records、0 purpose record/scope receipts，captures 留 pending，回覆不虛報保存。第二案例另有 1 個 `start-review-session` review-session receipt，與支出解析無關。 |
| capture→open→append question→跨輪 resolve→final reply 全路徑 | **PASS — Scripted Runtime/HTTP** | all-budget/mixed/partial 等 cases 使用真 server Runtime 和 SSE；非 Live 語意證據。 |
| refusal、ambiguity、topic-switch 舊答案、重送和部分成功不得誤寫／虛報 | **PASS — Synthetic** | 10 cases assertions、Receipts/readback、0 duplicate；部分案中 pending 保留，回覆逐項 truthful。 |
| Canvas refresh/edit/delete/reopen 能保留改動；stale version 不覆寫 | **PASS — Synthetic UI + Runtime** | Store/Runtime version tests + 兩個 Browser/HTTP scripted stale-scope replay，以及一個月度 capture 後 refresh/reopen replay。編輯案例 rent capture `monthly-cashflow-capture-49594d1a9658e525dd28385d481a7325ca04a9ad` v1→v2，舊 scope `monthly-expense-purpose-scope:a8e5732acf800f03ac0de55244cab4031e8f8222` 回 `conflict`；刪除案例 household capture `monthly-cashflow-capture-461ba609bf84a7b614654aebf51f18e67dd56e14` v1→v2/status removed，舊 scope `monthly-expense-purpose-scope:fbd08824073f4b14c41e8c39b4b8b8a90f462853` 回 `conflict`。兩案月度記錄 0、沒有財務 receipt；刷新後 Canvas 各自保留編輯／刪除。另在 monthly cadence Browser case，3 項 pending capture 刷新並重開 Canvas 後仍可見，0 budget/actual rows。完整證據見 `browser-stale-scope-edit-delete-2026-11-29.json` 及 `browser-monthly-cadence-refresh-2026-11-29.json`。只驗平台保存／拒絕過期 scope，不是 Live 模型判斷。 |
| INT-17 形狀 Live all-budget 每行保留並正確分類 | **PASS — 單一 Live 情境** | 1377 Canvas 10 項（4 facts + 6 budget expenses），刷新仍見。沒有 item receipt/Store trace。 |
| mixed-purpose Live：所有來源、用途、排除項、金額均一致保存且對話轉題安全 | **FAIL** | 第二個 1377 replay 沒保存 2 budgets + 1 actual；首輪亦漏捕捉三個支出。 |
| Live 對話中來源數據完整辨識 cadence，不需使用者逐行重述 | **FAIL** | 「另一組合成月度開支」未觸發 capture，逐項加入每月後才保存。 |
| Capability 接受原句已明示的「月度開支」週期並保存項目 | **PASS — Post-Live Synthetic Runtime/HTTP** | 修正前同一句的隔離 trace 顯示 capture 被 `MONTHLY_BASIS` 拒絕；加入通用 `月度` alias 後，三筆成為 pending captures 並開啟 question-linked scope，Store readback 0 cashflow records。Tool arguments 由 fixture 提供，沒有驗證 Live LLM 或 1377 部署。故上一列 Live FAIL 保持。Artifact `source-monthly-cadence-capability-regression-2026-11-29.json`。 |
| Live 已結束月份的 actual 使用正確日期／月度規則 | **FAIL** | Assistant 錯稱 2026-10 尚未結束（執行日期 2026-11-29）。 |
| Live scope/capture/receipt/record/revision/Store readback 與 served build 可獨立核驗 | **NOT VERIFIED** | 1377 沒有 trace，沒有 build fingerprint，也無底層 readback。 |
| Live model、Provider/runtime call、usage、latency 可記錄 | **NOT VERIFIED** | 1377 沒提供可觀測指標。 |
| G01/G02 regression 完整通過 | **PARTIALLY VERIFIED** | 全 repo npm verify 355/355 及 associated E2E passed；未有本 Goal 獨立標記的 G01/G02 Live/reconciliation semantic gate 報告。 |

**最終判定：** Goal 技術路徑具備完整 scripted Runtime/HTTP execution evidence，Browser 編輯／移除與刷新也有獨立本機證據；但 Live acceptance 有一個正向案例和一個實質失敗案例。按原驗收條件，G03-S2 **PARTIALLY VERIFIED；整體 Acceptance FAIL**。V2 留在 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1` 才啟用；不得預設開啟。

## 11. 未解問題與技術債

1. **從 Live UI 到 Trace 的 observability 缺口：** 缺 model ID/effort、per-turn provider/runtime call IDs、tool arguments/results、receipt/record IDs、latency/token usage 及 final reply 之間的關聯。此缺口令 UI 成功不能完成 receipt-level audit，也令失敗根因難以確定。
2. **Live source-capture 是否已修好仍未驗證：** Live 確實觀察到「月度」原句未保存。Post-Live 隔離 Runtime trace 重現 `MONTHLY_BASIS` 漏詞；已加通用 `月度` alias，並以相同來源驗過三項 Runtime/HTTP capture。沒有 1377 served fingerprint/tool trace，不能證明這是 Live 當時唯一原因，或修正已上線。其他週期用語、標題、分隔符和貨幣位置仍未測。
3. **Mixed-purpose completion：** 模型理解了三個用途，但沒有選擇 resolve tool 完成寫入；其錯誤月份依據顯示提示或日期使用仍有缺陷。需要把 semantic choice、tool submission、platform execution、Store outcome 和回覆分開觀察。
4. **Live版本身分：** 1377 頁面連通及模型可用性通過；服務 commit/runtime env 未獨立記錄，故不能將實測結果直接歸因至本次目前工作樹。
5. **盲評自然度未完成：** 目前採用逐項預期清單人工評分，沒有第二位盲評者或預先註冊的自然語言品質門檻。
6. **Canvas restart證據邊界：** 本次 Live reload 後 Canvas 顯示 10 saved + 3 pending，能證明 UI 可重新讀取同一狀態；沒有低層 store snapshot和receipt IDs，因此無法驗證每個 Live item 的 durable lineage。
7. **Live root cause 仍未完全證實：** 前修正 scripted Runtime trace 已直接重現「Runtime 進入 capture phase、提交 capture 後，被 `MONTHLY_BASIS` 因缺少 `月度` 拒絕」；修正與完整 Runtime/HTTP readback 證據見 5.5。這比「模型沒選工具」有更強的目前程式證據，但 1377 served fingerprint、環境 flag、模型／工具 trace 不存在，不能確認當時部署版本或排除並存問題。mixed answer 仍無 trace，不能判斷模型沒選 `resolve_expense_purpose_scope`、還是選了但被平台拒絕。Runtime fallback 在同輪曾嘗試 capture 後不會自動再強制 retry；若 Live 曾遇 invalid/partial capture，這是可能的補救限制，未由 Live trace 確認。沒有再執行第三次 Live replay。

## 12. 建議後續方向及停止點

不建議以本次結果宣稱 G03-S2 已完成，也不應直接擴展到其他財務欄位。建議先由外部 Reviewer 接受本報告，再決定小範圍 **G03-S2R（Live mixed-purpose 修正與可觀測性）**：

**依賴：**

- 為 1377 Live run 保留 sanitized trace（不記 credentials／token），包括實際 model ID/effort、runtime/provider call IDs、tool arguments/results、receipt/record IDs、post-write Store readback、final reply、latency/usage。
- 在執行前把 mixed-purpose canonical test（例如 only-rent actual, other categories budget）和月份固定為已結束月份；預期 result 必須與 independently frozen manifest 一致。
- 保持合成計劃和 V2 opt-in；每案例控制一次 scenario replay，不以更多模型迴圈代替 bounded evaluator。

**建議驗收：**

1. 混合句中的每個來源項目都被捕捉；不需對用戶已明確的 cadence 重問。
2. answer 按項目記錄 budget/actual、category、currency、period；所有 in-scope items resolve，out-of-scope items不變，無 duplicate active rows。
3. 實際月份按本地日期驗證為過去完整月；不得把已結束月份說成未結束。
4. 每項 Live saved 都附 matching scope/capture/version、receipt、active record 和 Store reread；回覆與讀回完全一致。
5. Refresh、Canvas edit/delete、重送、改口、插入新 turn 和舊版本衝突在 UI/Store 均有可複核 trace。
6. 若上述任一 Live gate 失敗，報 FAIL 並保存失敗 artifact；Synthetic/Offline pass 不可替代。

本報告完成後停止；沒有開始 G03-S2R 或其他下一個 Goal，等待 Architecture Review。

## 13. 主要 Source、Test 與 Artifact Index

| 用途 | 路徑 |
|---|---|
| G03-S2 frozen expectations | `docs/v4-rebuild/evidence/g03-s2/expected-manifest.json`；SHA-256 `EB23707BCC057FFCF0AD7808A8D0712F7DA7F91A4372CDAB6EA25A2269227A17`。`independentOfModelContext=true`；補充 cadence regression 未修改 manifest。 |
| G03-S2 起始 dirty-file manifest/快照 | `docs/v4-rebuild/evidence/g03-s2/baseline-2026-11-28/manifest.json` |
| Final source/test SHA-256 (current worktree; uncommitted) | `src/platform/capabilities.mjs` `F6C9DF9541270366043A4313B016EAF66A5629A62820EF2A5461BFEF757977B8`；`test/expense-purpose-scope.test.mjs` `5A57EA25CFA8742A455A8D92001C232191CD8AD8986492918FC4EACAD3B937FB`；`test-support/scripted-expense-purpose-model.mjs` `3639739CD90645ABCE33280F452437A6D5C7507BB6B3E43A482B54D5DC87B9AE`；`scripts/verify-expense-purpose-runtime.mjs` `C13C02AE01A0BF3709F8210B66A805263267704853A3D627D9E32F884C3D381D`；`scripts/serve-g03-s2-browser.mjs` `E78F7CA195A37B3D526F053A104A2BCCA109A39F990212477FD28999804C6D7A`。原始 baseline manifest 仍是 2026-11-28 起點；以上是最終工作樹 fingerprints，不代表 Git commit。 |
| Runtime/HTTP scripted trace | `docs/v4-rebuild/evidence/g03-s2/runtime-http-scripted-cases.json` |
| Full verify logs | 最新本次重跑 `docs/v4-rebuild/evidence/g03-s2/npm-run-verify-2026-11-29-two-asked-scopes.log`；先前 logs `npm-run-verify-2026-11-29-monthly-alias.log`、`npm-run-verify-2026-11-29-post-browser.log`、`npm-run-verify-2026-11-29-final.log` |
| npm test log | `docs/v4-rebuild/evidence/g03-s2/npm-test.log` |
| Feature flag | `src/platform/expense-purpose-scope-feature.mjs` |
| Capability implementation | `src/platform/capabilities.mjs` — scope open/prepare/resolve、receipt及Store reread |
| Tool contract/description | `src/platform/tool-directory.mjs`、`src/advisor/planning-advisor-contract.mjs` |
| Runtime and legacy fallback | ``src/advisor/runtime.mjs``、`src/advisor/local-model.mjs` |
| Capture fallback source-path analysis | `src/advisor/runtime.mjs` — `hasUnrecordedAmbiguousMonthlyExpenseLines`（baseline 已有；current source 約行 1118）、`createFrameworkModel` gate/toolChoice（current source 約行 1357–1476） |
| Exact assistant question link | `src/server.mjs` — append assistant and attach prepared scope question |
| Persistence and revisions | `src/persistence/local-store.mjs`、`src/domain/planning-records.mjs` |
| Focused scope tests | `test/expense-purpose-scope.test.mjs`、`evidence/g03-s2/focused-tests-2026-11-29-monthly-alias.log` |
| Runtime/Store regression tests | `test/runtime.test.mjs`、`test/local-store.test.mjs`、`test/capabilities.test.mjs`、`test/tool-contract-propagation.test.mjs` |
| Scripted model and HTTP runner | `test-support/scripted-expense-purpose-model.mjs`、`scripts/verify-expense-purpose-runtime.mjs` |
| 月度 cadence capability 前後診斷 | `evidence/g03-s2/source-monthly-cadence-capability-regression-2026-11-29.json` |
| Browser + Runtime stale edit/delete cases | `scripts/serve-g03-s2-browser.mjs`、`test-support/scripted-expense-purpose-model.mjs`、`evidence/g03-s2/browser-stale-scope-edit-delete-2026-11-29.json`、兩個 `browser-stale-*-scripted-runtime-trace-2026-11-29.jsonl` 和 `browser-stale-*-store-readback-2026-11-29.json` |
| Browser monthly cadence + Canvas refresh | `scripts/serve-g03-s2-browser.mjs`、`test-support/scripted-expense-purpose-model.mjs`、`evidence/g03-s2/browser-monthly-cadence-refresh-2026-11-29.json` |
| Earlier Canvas refresh/edit/delete artifact | `evidence/g03-s2/browser-canvas-refresh-edit-delete-2026-11-29.json` |
| Previous subgoal report | `docs/v4-rebuild/31-G03-S1-execution-report-2026-11-28.md`、`docs/v4-rebuild/32-G03-S1-external-review-snapshot-2026-11-28.md` |

