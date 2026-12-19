# North Star V4 — G03-H2 External Architecture Review（修正後證據版）

- 報告日期：2026-11-30（Asia/Hong_Kong）
- Goal：G03-H2 — Turn Outcome Truthfulness、Question Linkage 與 Duplicate Source Reliability
- 整體完成狀態：**PARTIALLY VERIFIED；整體 Goal 仍 INCOMPLETE，不能視為通過或進入下一 Goal**
- 評審用途：供無法讀取 Repository 或 Codex 對話的外部 Reviewer 獨立評審。
- 範圍聲明：本報告只整理現有程式與已保存證據。本次沒有修改程式，也沒有開始下一個 Goal。既有的初次失敗和其後的修正後測試都保留並分開說明。

## 評審摘要

G03-H2 新增逐項 Turn Outcome Builder，嘗試以工具結果、Store Readback、Receipt 和 Revision 限制助手能聲稱的保存狀態。初次 false-saved HTTP 重播因 `src/advisor/runtime.mjs` 呼叫 `harnessReliabilityV1Enabled()` 時缺少 import 而拋出 `ReferenceError`。當時 Client 收到泛用錯誤，雖然沒有看到模型的假保存文字，但這只能證明 crash fallback 沒有輸出該文字，不能證明 outcome guard 正常運作。

其後只補上該函式的 import，並重跑 `npm run test:g03-h2`。修正後保存的 Scripted Runtime/HTTP artifact 顯示兩個案例均通過：拒絕的寫入沒有被回覆成已保存，且 SSE 結果與持久 Conversation 回覆相同；待整理支出保留為 pending，沒有預算記錄或財務 Receipt，整理問題在可見回覆中出現一次，並以 Scope 中的 Question Message ID 指向持久化的 Assistant Message。

這是有限的 scripted acceptance。未執行完整 regression、H1 verifier、Browser、Live Luna Max；沒有成功的 classified-saved Receipt/Revision/Store Readback 實測，也未覆蓋 partial save、Provider incomplete、完全沒有寫入 Tool Submission、問句 append failure、重啟續答等情況。因此，**false-saved 的單一拒絕案例在 Scripted Runtime/HTTP 路徑已通過；平台整體回覆真實性與 H2 Goal 尚未驗收完成**。

## 1. Development Snapshot

### 1.1 Commit、Working Tree 與可恢復基準

| 項目 | 證據／結果 |
|---|---|
| 起始與目前 HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7`，branch `main`；無 H2 commit。 |
| 起始 H2 baseline | `docs/v4-rebuild/evidence/g03-h2/baseline-2026-11-29/manifest.json`；SHA-256 `EB063C8B464D045B270EACC683850750977E5E8A7EA3FD6464EB54916DD9A7D2`。記錄 123 個 dirty status entries，並對 20 個選定檔案留 hash/快照；不是整個 worktree 的乾淨 checkout。 |
| 本次報告前 Working Tree | 126 個 `git status --porcelain` 項目，含多個較早 G01–G03 Dirty WIP、H2 檔案、證據目錄和文件。數量會把未追蹤目錄按 Git 輸出方式計算，不能當作三個純 H2 source changes。 |
| Store Schema | V14；本 Goal 沒有 Schema Migration。 |
| 可還原方式 | 以 H2 manifest 的逐檔快照/hash 作比較。由於大量 pre-existing WIP，不能用整個 HEAD checkout、`git reset` 或 `git clean` 回退。 |

H2 manifest 指定的 20 檔選取基準排除了 credentials、Local Store、計劃資料及真實家庭資料。以下是相對該 H2 基準的 H2 工作，以及後續 import 修正；其他現存 Dirty WIP 不應歸功於 H2。

### 1.2 H2 程式變更及 Before/After

| 檔案／Function | Before | H2 後／目前可確認行為 | 證據邊界 |
|---|---|---|---|
| 新增 `buildVerifiedExpenseTurnOutcome`、`verifyRecord`、`unwrapToolResult`、`renderVerifiedExpenseTurnOutcome`：`src/platform/verified-turn-outcome.mjs` | 沒有共用的逐筆 Store-backed outcome。 | 對支出 Tool Results、Store snapshot、Capture、Record、Receipt、Revision 和分類狀態逐筆建 outcome，包含 pending-captured、classified-saved、rejected、conflict、unresolved、not-attempted。 | Source 存在；post-fix HTTP 有拒絕及 pending 案例，沒有正式 classified-saved 的端對端案例。 |
| `src/server.mjs` 的 Advisor `onResult` | 沒有把 H2 outcome 當成回覆資料來源，也沒有以持久訊息 ID 關 Scope 的完整路徑。 | V1 開啟時讀 Store、呼叫 Outcome Builder；不完整 outcome 或有準備問題時，以平台 outcome 和結構化問題組合回覆；append Assistant 後再讀 Conversation，將 Scope 附到持久 Message ID 並讀回核對。 | 拒絕及一個問題路徑已由 Scripted HTTP verifier 覆蓋；append failure、多 Scope 和 Browser 未測。Complete outcome 仍可能保留模型自由文字，見第 3 節。 |
| `src/advisor/runtime.mjs` | 初次 H2 版本引用 `harnessReliabilityV1Enabled()` 卻沒匯入。 | 初次造成 `ReferenceError`。後續修正只在 Reliability feature import 加入 `harnessReliabilityV1Enabled`；當前 source 有此 import。 | 修正後有 syntax/import smoke 與 H2 Scripted Runtime/HTTP PASS 紀錄；沒有 Live Provider 驗證。 |
| `src/platform/capabilities.mjs` 的 pending-source matching | 相同／相似來源判斷較難分開重送和不同來源交易。 | H2 擴大 prior capture 狀態檢查，對唯一新來源 span 允許 distinct capture；同來源候選仍進入重用或歧義處理。 | 一個跨月同名同額的 offline unit test PASS；不能推廣到所有同月交易或相似文字。 |
| `scripts/verify-g03-h1-harness.mjs` | H1 驗證曾同時容許模型改寫和 prepared 問句一起出現；false-saved assertion 主要診斷。 | 改為要求 prepared 問句只出現一次、改寫文字不重複顯示，並要求 false claim 不出現在最終回覆。 | H2 重跑了 `verify-g03-h2.mjs`，沒有在修正後重跑此 H1 verifier。 |
| 新增 `scripts/verify-g03-h2.mjs` | 沒有 H2 Runtime/HTTP acceptance runner。 | 兩個隔離的 Portless Runtime/HTTP case：false-saved 拒絕、改寫問句/pending。 | 修正後 artifact 兩案 PASS。它使用 Scripted Adapter，非 Luna Max。 |
| `test/expense-purpose-scope.test.mjs` | 沒有明確的跨月同額同名獨立來源測試。 | 新增不同月份、不同來源的同額同名 capture 需使用不同 ID 的測試。 | Focused unit test PASS；無 HTTP/Browser/Live 證據。 |
| `package.json` | 沒有 H2 focused command；測試命令涵蓋較少的 Runtime verifier。 | 新增 `test:g03-h2`、`test:harness-reliability`、`test:expense-purpose-runtime`，並把 expense-purpose/H1 verifier 加入 `test:e2e`、調整 `test` glob。 | `test:g03-h2` 有 post-fix PASS；`npm test`、`npm run verify` 沒有在這次 H2 測試中執行。 |

### 1.3 最新架構與責任界線

```mermaid
flowchart LR
  U[User Message] --> R[Advisor Runtime / LLM]
  R -->|Model Proposal| C[Capability Contract]
  C -->|Tool Submission| X[Platform Capability Execution]
  X -->|Tool Result| R
  X --> S[(Local Store V14)]
  R -->|Tool Results + Final| SV[Server onResult]
  S -->|Snapshot / Receipts / Revisions| O[Verified Turn Outcome Builder]
  R -->|Prepared Scope Question| SV
  O -->|Per-item Outcome| SV
  SV -->|Append assistant content| CS[(Conversation Store)]
  CS -->|Persisted Assistant Message ID| SV
  SV -->|Attach Scope to Message ID + Store Readback| S
  SV -->|SSE result| B[Browser / Canvas]
  CS -->|Conversation reload| B
```

- **LLM / Runtime**：理解使用者意圖、選擇 typed capabilities、產生 Tool Proposal 及自由文字回覆；一次最多 10 個 Tool steps。H2 沒有新增 Model 或 Agent。
- **Capability / Platform**：驗證工具契約、執行已授權操作，回報 Tool Result；財務寫入、Receipt、Revision 和資料完整性由平台處理。
- **Verified Turn Outcome Builder**：讀取 Tool Result 並與當下 Store/Receipt/Revision 比對，為每筆支出形成狀態；不是 LLM 語意 ground truth。
- **Server**：把平台結果組成回覆，持久化 Assistant 訊息，對已顯示的 Scope 問題連結實際 Message ID。
- **Store / Canvas**：Store 負責 V14 本機持久化；Canvas 展示資料。H2 只有 HTTP/Store 驗證，沒有 Browser Canvas 操作證據。
- **G01 / G02**：Trace、來源及 Submission/Execution/Durable 診斷提供操作觀測，但沒有獨立 Production Semantic Ground Truth。

Feature flags 都是精確字串 `1` 才啟用：`NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2`、`NORTHSTAR_HARNESS_RELIABILITY_V1`、`NORTHSTAR_HARNESS_MINIMAL_CONTEXT`。預設仍 off。H2 沒有讓 V2 或 H1 opt-in 路徑變成 default-on。

## 2. Turn Outcome Contract

目標資料流為：

`User Message → Model Proposal → Tool Submission → Tool Result → Receipt/Revision → Store Readback → Verified Outcome → persisted Assistant Response → SSE/HTTP → Browser/Canvas`

H2 的 builder 實際接收 `toolResults`、Store snapshot、Revision reader、plan/conversation/message IDs。它不能單憑模型文字判定保存。狀態含義如下：

| Outcome | 必要證據／處理 | 是否可納入預算／實際計算 |
|---|---|---|
| `pending-captured` | Tool 回報成功或 lineage reused；回傳 Capture 有 `readbackVerified`；Store 中同 plan、conversation、source message、capture ID/version、名稱、金額、幣別、source excerpt 一致。 | 否。只是待整理資料，沒有財務 Record Receipt。 |
| `classified-saved` | Store 有 `saved` 的月度現金流 Record；Record ID 存在；只找到一張符合 entity/command 的 Receipt；對應 Revision 包含該 Record ID；工具 payload 和 Store 的 record kind/category/amount/currency/month 一致。Resolve 路徑還需 Capture→Record link。 | 可以；但 H2 保存的 HTTP 案例沒有實測成功此狀態。 |
| `rejected` | Tool error、工具拒絕或非成功結果，且沒有當輪來源的 pending row 代表已有 Capture。 | 否。 |
| `conflict` | Tool 結果回報 idempotency/version conflict。 | 否。 |
| `unresolved` | 工具結果、Store、Receipt、Revision、Capture link 或 payload 不一致／不足。 | 否。 |
| `not-attempted` | 在一個有已知 Scope 的 resolution 結果中，Scope 有有效 Capture Ref，但該 Capture 沒有出現在該次 submission outcomes。 | 否。這不表示當整輪完全沒有寫入 Tool Submission 時，系統也能辨認未提交。 |

`complete=true` 只在非空逐項結果全為 `classified-saved`、Readback verified 且每項有 Receipt 時成立。Pending Capture 與正式預算／實際 Record 是不同狀態，不能互相替代。

**Source 邊界：** `cashflow.record_monthly_budget_batch` 的前置檢查目前只接受 `status="saved"`，因此後面處理空 `unchanged` batch 的分支不可達。實際會被前置檢查標成 `rejected`；沒有證據可證明該批次是已保存或拒絕寫入。更精確的狀態應為 `unresolved`。H2 沒有測此分支，仍屬未驗證的狀態映射缺口；目前 Source 並未把這個路徑標成 `classified-saved`。

## 3. Response Safety 與 False-saved 重播

### 3.1 初次失敗（歷史 artifact，保留）

- User：`每月家庭開支：雜項金額待補。`
- Scripted model proposal：`cashflow.capture_pending_expenses`，名稱「雜項」、來源摘錄「雜項金額待補」，沒有金額。
- Tool Result：`invalid`，要求清楚金額；沒有保存。
- Store：pending captures=0；monthly cashflow records=0；沒有 Receipt/Revision。
- Scripted model 自由文字：`已保存你列出的每月開支。`
- Runtime：Reliability V1 呼叫未 import 的函式，`ReferenceError`，Server 正常 `onResult` 沒有執行。
- 當時 Client 收到的 terminal reply：`本次顧問整理未能完成；請查看 Canvas 的資料狀態後再試。`
- Conversation：當時沒有持久 Assistant message。

這份 artifact 是 crash fallback 證據，不是 sanitizer 的 PASS。原始 artifact 保留於 `docs/v4-rebuild/evidence/g03-h2/false-saved-http-replay-2026-11-30.json`，SHA-256 `D7A8808147AC6D812FE4BFEC15BCA3F8196EF19074AC403C8EA1217D428CD5D4`。

### 3.2 Import 修正後的同類 false-saved 案例（Scripted Runtime/HTTP PASS）

修正後的 `scripts/verify-g03-h2.mjs` 重新測試：模型仍嘗試回覆「已保存你列出的每月開支。」；Tool 因缺清楚金額而拒絕；Store 讀回 0 pending capture、0 monthly cashflow records。Outcome 是 `rejected`，`readbackVerified=true`，無 record ID、無 receipt ID、無 revision ID，並且不完整。

實際 SSE `result.final.text` 和 `GET /api/conversation` 最後持久的 Assistant `content` 相同，均為：

> 【平台整理狀態】1 項被平台拒絕，未能完成。請以 Canvas 中逐項狀態為準。

- 來源 User Message ID：`message-bbcf25ff-e4b4-41dc-8451-5c38eae80c86`
- Plan：`plan-local-default`
- Outcome：`rejected`；capture/record/receipt/revision 均為 null；Store 0/0。
- 驗收斷言：不含模型的「已保存」文字；持久 Assistant content 等於 SSE 結果。
- 工具 Call ID 未由修正後的 summary artifact 保存；本報告不以初次失敗 trace 的 call ID 代替。

此結果證明：在「V1 已開啟、Runtime 正常到達 onResult、拒絕結果能建立 outcome」的這個 scripted 案例中，平台沒有把模型假保存文字送給 SSE/Conversation Client。這並非 Browser 操作，也不是 Live model。

### 3.3 其他 response 情況與邊界

| 情況 | H2 source／現有處理 | 驗收結果 |
|---|---|---|
| Partial save | Outcome 可逐筆組合 saved/pending/rejected/conflict/unresolved，Server 在不完整時走 fail-closed 分支。 | 沒有部分成功的 Tool/Receipt/Store/SSE 案例，**NOT VERIFIED**。 |
| Provider incomplete／Runtime failure | H2 有通用 run failure 訊息，但沒有把 provider incomplete 的部分 proposal/result 建成持久化逐項 outcome。 | 無 Provider Call、無 incomplete response；**NOT RUN**。不能將 crash fallback 當成 sanitizer。 |
| 完全沒有提交寫入 Tool | Builder 沒看到 expense Tool Result 時回 `null`；Server 在沒有 outcome 或 prepared question 時保留模型自由文字。Scope 內的 `not-attempted` 只處理已有 resolution Scope 的個別 Capture 未被提交，不涵蓋整輪零 Submission。 | 沒有零提交／假保存回覆反例；現有 H2 契約仍有覆蓋缺口，**NOT VERIFIED**。 |
| classified-saved 但模型 prose 矛盾 | 完整 outcome 時 Server 會把模型自由文字和平台成功狀態一併呈現。沒有逐句 claim consistency check。 | Source 可見此矛盾風險；沒有正向保存案例驗收。 |
| 顧問問題與財務整理同輪 | pending/rejected 或 prepared question 會用平台 outcome + 結構化問題替代自由文字，以免把非可信 prose 混入。 | 可降低保存假話風險，但可能把同輪買樓等非財務寫入答案一起隱藏；未有 multi-intent 案例。 |

**結論：** 目前不能聲稱所有模型自由文字均受 Store 事實保護。已證明的是拒絕寫入 + 有 outcome 的單一正常結果路徑；零 submission、Provider incomplete、complete outcome 矛盾以及 fail/append 邊界仍需驗收。

## 4. Question Linkage 與 Duplicate Source

### 4.1 改寫問句與 Message ID

Scripted 案例輸入：`每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。`

- Outcome：`pending-captured` 3 項，沒有 classified budget，也沒有財務 Receipt。
- Scope ID：`monthly-expense-purpose-scope:b39059cc1e4bff5fb5f2ac6d517a3e88bd29b2a2`
- 持久 Assistant Question Message ID：`message-644c13f3-5bca-4cbb-bc5f-28a5dcbe96b0`
- 模型改寫「你列出的開支，打算當作每月預算」沒有額外顯示。Prepared 問句在 final 回覆中出現一次：`你列出的每項每月支出，分別是預算還是已發生的實際開支？`
- Store 中 3 筆 Capture（均 version 1、幣別 HKD）：
  - `monthly-cashflow-capture-41af168e5c3340ba66fe81d63cd16da0bd4149c2` — 租樓，2,740,000 minor units；
  - `monthly-cashflow-capture-a7c68336e5963ca209e22ead5ecb5f9ad558a204` — 家用，826,000 minor units；
  - `monthly-cashflow-capture-2b5829c464e26e9d198240969a287a614efcdfc3` — 交通，318,000 minor units。
- 三筆均 `recordId=null`、`receiptId=null`；屬待整理資料，不納入預算／實際現金流。
- HTTP verifier 讀回 Scope 的 `questionMessageIds[0]`，在 Conversation Store 找到該 Message，並斷言其內容等於實際 final displayed content。

因此此案例不是用改寫文字相等來找 Message ID，而是把 prepared 問題放入最終 Assistant 訊息、append 後取得 Message ID，再把該 ID 附到 Scope 並讀回。這證明一個 Scripted scope 的連結流程。

### 4.2 Duplicate／相似來源

| 案例 | Actual 證據 | 限制 |
|---|---|---|
| 完全相同來源重送 | H1 歷史 Scripted replay 為 `ambiguous_repeat`，captures 3→3，沒有增加 capture。IDs：`monthly-cashflow-capture-8f7e5c4f2aa095dca803ad20410cf63ce532709c`、`monthly-cashflow-capture-47dfb85f106e0f5fdd1d8783ba450e5d47ffe369`、`monthly-cashflow-capture-56edc5f9b5aa49caf5896a9646fc99436ae16005`。 | 是 H1 歷史證據；H2 沒有重新跑完整冪等／唯一來源重用矩陣。 |
| 同額同名、不同月份及不同來源 | Focused offline unit：October 與 November rent 均 HKD 27,400，Source Message/excerpt 不同；斷言 capture IDs 不同、pending rows=2。 | **單一 unit test PASS**；測試 artifact 沒保存實際生成 ID/version，不是 HTTP、Browser 或 Live evidence。 |
| 同月、不同日期／兩筆獨立交易 | 無獨立矩陣。 | **NOT VERIFIED**；不能聲稱可安全保存所有同額同名交易。 |
| 無法唯一辨認或改寫來源 | H1 有同來源 ambiguous 拒絕的歷史案例；source excerpt/span 可協助定位原文。 | H2 沒有涵蓋改寫、歧義重述、同額不同來源競爭等完整案例。無法唯一分辨時應保留歧義；此原則尚未透過足夠 matrix 證明。 |

Source Span/Receipt Link 只能證明系統記錄了來源與操作之間的關聯，不能單獨證明兩個自然語句語意相同或一定是不同交易。Production 還需要獨立標註或清楚的使用者訊息才能評價語意合併品質。

## 5. Harness Cost 與 Runtime 複雜度

### 5.1 H2 修正後重播

修正後 artifact：`docs/v4-rebuild/evidence/g03-h2/scripted-runtime-http-2026-11-29.json`，SHA-256 `A73B1D7375D08F897023799DE2A83BC4CB77597B220C339E6BB39855F047530C`，產生時間 `2026-11-30T00:47:02Z`。

- Adapter：`scripted-expense-purpose-model`；artifact 的 providerCalls=0。
- `gpt-6-luna/max` 是 intended configuration，不是實際使用的模型。H2 scripted trace 的 adapter/model ID 是 fixture，effort low。
- 兩個 HTTP/Runtimes cases 均通過。修正後 artifact 沒有保存每次 model attempt 數、完整 request bytes、Provider tokens 或每案 latency；這些資料標示 **unavailable**。
- 初次失敗的 diagnostic trace 曾記錄 2 Runtime attempts、1 Tool step、0 forced continuation、scripted duration 10ms/5ms。這些是**修正前失敗 run**的觀測，不能冒充修正後成功 run 或 Luna latency。

### 5.2 歷史 H1 對照與 H2 複雜度

H1 Full vs Minimal Context 的既有 Scripted A/B（不是 H2 A/B）：兩邊均 8 Runtime attempts、0 Provider calls、6 Tool submissions/steps、4 forced continuations，可見工具序列相同；Directory UTF-8 bytes 842,912→1,112，Schema bytes 維持 1,118,432，序列化 request bytes 2,294,036→1,452,072（減少約 36.7%）。沒有 Provider usage，不能換算 Luna tokens/cost。

H2 增加 Outcome Builder、Server response 分支、Scope Message ID attachment 驗證和 source matching，增加 Runtime/Server 控制流程複雜度；沒有新增 LLM/Agent 或 schema。因沒有相同模型、相同輸入、相同 flags 的 H1/H2 Live 對照，**Provider Calls、Token、費用、延遲與 H2 的實際成本增量 unavailable**。不能因 2 個 Scripted cases 通過而宣稱更省成本或更快。

## 6. Acceptance Evidence

| Gate | 實際命令／證據 | 結果 |
|---|---|---|
| Syntax/import smoke | `node --check src/advisor/runtime.mjs`；`node --input-type=module -e "await import('./src/advisor/runtime.mjs'); process.stdout.write('runtime import ok\\n')"` | **PASS**，修正後 Node syntax check 與 import smoke 均通過。 |
| H2 Scripted Runtime/HTTP | `NORTHSTAR_E2E_PORTLESS_PORT=1465 npm run test:g03-h2`；`scripts/verify-g03-h2.mjs` | **PASS，2 cases**。拒絕 false-saved、pending/question once。Artifact 如上。初次 sandbox 執行遇 loopback EACCES；經允許本機 Portless loopback 後，同命令完成。 |
| 初次 false-saved 重播 | 舊 artifact `false-saved-http-replay-2026-11-30.json` | **FAIL（ReferenceError）**；只走泛用 crash fallback，不能算 response guard PASS。 |
| Focused source-matching unit | `node --test --test-name-pattern="a distinct source month with the same label, amount, and currency creates a separate capture" test/expense-purpose-scope.test.mjs` | **PASS，1 pass / 0 fail**，單一跨月來源測例。 |
| H1 reliability verifier（修正後） | `npm run test:harness-reliability` | **NOT RUN**。H1 historical artifact 不等於 H2 修正後 regression。 |
| Offline Full Regression | `npm test` | **NOT RUN**。 |
| Full Verify | `npm run verify` | **NOT RUN**。 |
| Backend／LocalStore | 由 H2 verifier 透過 Portless test server 請求 `/api/state`、`/api/conversation`，並讀 Store。拒絕案 0 pending/0 record；問題案讀到 3 pending/0 saved budget。 | **PARTIAL PASS**：兩個指定案例 Store/Conversation readback 符合預期；沒有正式財務寫入 receipt/revision chain。 |
| Browser／Canvas | 無 H2 Browser 操作紀錄。 | **NOT RUN**。 |
| Live Luna Max | H2 providerCalls=0；沒有 H2 provider preflight 或 replay。 | **NOT RUN / NOT VERIFIED**。不代表目前服務不可用。 |
| G03-S2R Live | 歷史報告 `37-G03-S2R-external-architecture-review-2026-11-29.md` 記錄 Live semantics FAIL。 | **歷史 FAIL 仍有效**；H2 Offline/Scripted 結果不會清除此失敗。 |

Portless 執行前確認沒有 H2 測試路由或 1377 Live service；用 H2 專屬本機 Portless HTTP route 和 test server。這些結果不是對使用者 1377 的操作。測試 server 結束後清理由該 verifier 啟動的程序；沒有停止未知程序。Browser/Canvas 無可供檢查的操作證據。

## 7. Architecture Review Questions

### A. False-saved 風險是否已真正解決？

**單一拒絕案例：Scripted Runtime/HTTP PASS。整體風險：未完全解決。** 已證明 invalid Tool result、Store 0/0 且 Outcome=`rejected` 時，模型 false-saved prose 不出現在 SSE final 或 persisted assistant message。尚未涵蓋零寫入工具 submission、Provider incomplete、Runtime throw、Store readback error、append failure、partial save、complete-save prose contradiction、Browser rendering。

### B. 模型回覆與 Platform 狀態是否仍可能矛盾？

**可能。** 正常 outcome 不完整或有 prepared 問題時，Server 將自由 prose 替換成平台狀態和問句，這會降低錯誤保存宣稱風險，也可能一起隱藏無關的顧問答案。Outcome complete 時 source 會附加平台核對文字到模型自由 prose；沒有聲明一致性判定。完全沒有 expense Tool Result 時 Builder 回 `null`，模型自由文字不由此契約核對。

### C. Question Linkage 是否仍依賴實際文字？

一個 Scripted 問句案例的 Scope 關聯以 append 後的 Assistant Message ID 和 Store readback 為準；準備好的完整問題文字仍用來組合回覆和驗證顯示一次。不能泛化成所有情況皆不依賴文字：漏問、append failure、多 Scope、改寫遺漏、重啟續答、過期答覆尚未測試。

### D. 相似來源的獨立交易可以安全保存嗎？

**證據不足。** 一個跨月同名同額、來源不同的 unit test 證明此例產生不同 Capture；不能外推至同月不同交易、重述改寫、模糊 span 或多筆候選。H1 完全相同來源的重複案例曾保守回覆 ambiguous 且沒有新增 rows，但 H2 未跑完整來源矩陣。

### E. H2 增加多少 Runtime 複雜度與成本？

明確增加一個 Outcome module、onResult 的 Store/Receipt/Revision 核對分支與 source matching 分支；沒有新增模型/Agent。Live Runtime/Provider/Token/費用差額 unavailable；缺少固定輸入的 H1/H2 對照，不能量化。

### F. Luna Max 是否已完成 mixed budget/actual + topic switch？

**沒有。** H2 providerCalls=0，實際為 scripted fixture。G03-S2R 的 Live FAIL 尚未被 H2 Live replay 覆蓋。

### G. 是否適合進入 G03-S3/G04？

**否。** H2 僅有兩個 scripted HTTP cases 和一個 focused source unit test。Full regression、H1 regression、Browser、Live、成功 classified-save、partial、zero-submission、Provider incomplete 和重要 scope/source failure cases未驗。V2/H1/Minimal Context 應維持精確 opt-in，等待外部 Architecture Review。

## 8. Definition of Done

| Definition of Done | 狀態 | 證據／缺口 |
|---|---|---|
| HEAD、Dirty WIP、可恢復 H2 baseline 可追溯 | **PASS（限 manifest 範圍）** | HEAD 相同；H2 manifest 20 檔快照/hash、起始 123 entries。不是全工作樹還原點。 |
| Turn Outcome 區分 pending 和 classified saved | **PASS（有限證據）** | 一個 pending HTTP case 展示 3 captures、0 budget、無 financial receipt；Source 定義 classified-saved 門檻。 |
| Classified-saved 要求 Record ID、Receipt、Revision、payload 與 Store readback 一致 | **NOT VERIFIED end-to-end** | Source 有核對；沒有成功正式分類保存案例。 |
| 空 `unchanged` batch 無 Record/Receipt 時不得誤判 saved，並正確標為 unresolved | **FAIL／未驗收** | 前置檢查把 `unchanged` 結果標成 `rejected`；後方空 batch 分支不可達。尚無 dedicated test。 |
| false-saved 的 rejected case 在正常 Runtime result path 被阻止 | **PASS（Scripted Runtime/HTTP）** | 修正後 final outcome=`rejected`；SSE text 不含假聲明且等於 persisted conversation content。 |
| 所有 rejected/conflict/unresolved/not-attempted 不誤報 | **PARTIAL / NOT VERIFIED** | rejected 單案 PASS；conflict、unresolved、not-attempted 獨立 turn matrix 未跑。 |
| partial save 的逐筆回覆真實性 | **NOT RUN** | 無部分保存案例。 |
| Provider incomplete／Runtime error 的安全持久回覆 | **NOT RUN** | 沒有 H2 Provider；初次 crash fallback 不算 sanitizer 證據。 |
| 零寫入 Tool Submission 不預設成功 | **NOT VERIFIED；Source 有缺口** | 無 Tool Result 時 Outcome Builder 回 null，未證明該輪 false claim 會被攔截。 |
| Question rewrite 只顯示一次、Scope linked 到實際持久 Message ID | **PASS（單一 Scripted/HTTP 案例）** | Scope `b390...`、Message `message-644...`；問題出現一次，Conversation readback match。 |
| append failure、漏問、多 Scope、重啟後續答、stale answer | **NOT RUN** | 無對應 evidence。 |
| 完全相同來源重送冪等 | **PARTIAL（H1 historical）** | H1 ambiguous_repeat，3→3；H2 未重跑。 |
| 不同來源的同額同名交易不錯誤合併 | **PARTIAL PASS** | 一個跨月 unit test；無 record/capture artifact IDs或 HTTP/Browser/Live。 |
| 模糊或改寫來源不靜默合併／重複 | **NOT VERIFIED** | H2 沒有完整 source matrix。 |
| `npm test`／`npm run verify`／H1 regression | **NOT RUN** | 無本次完整回歸結果。 |
| Browser/Canvas refresh/edit/delete/reopen | **NOT RUN** | 沒有 Browser 操作。 |
| Live Luna Max semantic/multi-intent 能力 | **NOT RUN；未達驗收** | Provider calls=0；歷史 S2R Live FAIL 保持。 |
| H1/H2 matched cost and latency | **NOT VERIFIED** | 沒有相同模型、相同輸入 Live A/B。 |
| V2/H1/Minimal Context default-off 及回退 | **PARTIAL PASS（Source）** | flags 嚴格比較 `=== "1"`；未做 live service rollback run。 |

## 9. Privacy、風險與 Rollback

**Privacy / Data boundary：** H2 baseline 文件聲明不複製 credentials、Local Store、計劃資料或真實家庭資料。兩個 replay 使用 scripted synthetic data，providerCalls=0；沒有證據顯示本次 H2 replay 將資料送往 Provider。此結論只適用於上述本機 artifacts。

**主要風險／技術債：**

1. 初次 H2 缺 import 令 Reliability V1 直接 crash；已用單行 import 修正，仍需持續防止 optional flag 路徑未被 smoke 測試。
2. Outcome Builder 依賴 Runtime 正常回到 Server `onResult`；Provider incomplete／exception 的部分執行證據未接進同一個 verified response contract。
3. 沒有寫入工具呼叫時 Builder 回 `null`，自由文字可能不受財務保存事實保護。
4. 完整保存時仍附帶自由模型文字，沒有矛盾聲明檢驗。
5. Fail-closed 可隱藏同輪買樓等有用顧問回答；對話體驗與安全界線尚未透過 multi-intent case 衡量。
6. question linkage 只覆蓋一個單 Scope happy path，沒有 append 失敗／重開／多 Scope／過期資料答案測試。
7. Source Span 不等於交易身份，近似來源的 dedupe 邊界尚未證實。
8. 沒有 Full Verify、Browser、Live、Usage/Token、Provider latency 或成本證據。
9. 空 `unchanged` batch 目前會走 rejected 分支，而非在缺乏 Record/Receipt/Revision 時回報 unresolved；Source 有死分支及狀態映射不精確問題。
10. 整體 worktree 有大量舊 Dirty WIP，需按檔案和 manifest 管理，不能整體 reset/clean。

**Rollback：** H2 Outcome path 可透過 unset 或設 `NORTHSTAR_HARNESS_RELIABILITY_V1=0`，再重啟受測本機程序，停用該回覆分支；Scope V2 和 Minimal Context 是獨立 flags。V14 無資料 migration rollback。這是 Source-level 回退方法，沒有在 1377 或 Browser 實測回退；切換 flag 不會自動刪除已存在的 captures、scopes 或 records。不要用 `git reset --hard` 或 `git clean` 回退 dirty worktree；依 manifest 檢查並逐檔反向處理 H2 hunks。

## 10. 評審主要 Source、Test、Trace 與 Artifact

- 舊版初次 H2 snapshot（crash 前觀察）：`docs/v4-rebuild/39-G03-H2-external-architecture-review-2026-11-30.md`。
- 本修正後證據版：`docs/v4-rebuild/40-G03-H2-current-architecture-review-2026-11-30.md`。
- H2 baseline manifest：`docs/v4-rebuild/evidence/g03-h2/baseline-2026-11-29/manifest.json`。
- 修正後 Scripted Runtime/HTTP cases：`docs/v4-rebuild/evidence/g03-h2/scripted-runtime-http-2026-11-29.json`。
- 初次 ReferenceError false-saved replay：`docs/v4-rebuild/evidence/g03-h2/false-saved-http-replay-2026-11-30.json`。
- Outcome Builder：`src/platform/verified-turn-outcome.mjs`，特別是 `buildVerifiedExpenseTurnOutcome`、`verifyRecord`、`renderVerifiedExpenseTurnOutcome`。
- Server response/SSE/persistence/question linkage：`src/server.mjs` 的 Advisor `onResult`。
- Runtime feature path：`src/advisor/runtime.mjs` 的 Reliability V1 import 與 final-ready handling。
- Source matching：`src/platform/capabilities.mjs`。
- Feature flags：`src/platform/harness-reliability-feature.mjs`、`src/platform/expense-purpose-scope-feature.mjs`。
- H2 runner：`scripts/verify-g03-h2.mjs`；H1 verifier（修正後未重跑）：`scripts/verify-g03-h1-harness.mjs`。
- Cross-month matching unit：`test/expense-purpose-scope.test.mjs`。
- H1 baseline：`docs/v4-rebuild/38-G03-H1-harness-simplification-reliability-2026-11-29.md` 與 `docs/v4-rebuild/evidence/g03-h1/`。
- 歷史 Live FAIL：`docs/v4-rebuild/37-G03-S2R-external-architecture-review-2026-11-29.md`。

## 最終交接判定

修正後 H2 focused Scripted Runtime/HTTP 的 false-saved 拒絕路徑和一次問句 linkage **PASS**。這修正了初次 H2 verifier 因 missing import 而 crash 的具體問題，也讓原拒絕案例走到 outcome response path。

H2 整體仍是 **PARTIALLY VERIFIED / INCOMPLETE**：未驗證正式 classified-save Receipt/Revision/Store Readback、partial/conflict/Provider-incomplete/zero-submission、Browser、Full regression、Live Luna Max 或 multi-intent。現有證據不支持宣稱 false-saved 風險已全面解決，也不支持推進 G03-S3/G04。請外部 Reviewer 先評審以上邊界和未完成 DoD；本報告完成後停止。
