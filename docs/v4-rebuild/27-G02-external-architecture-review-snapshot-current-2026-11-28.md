# North Star V4 — G02 External Architecture Review Snapshot

**用途：** 自包含交接給外部 Architecture Reviewer；讀者不需要 Repository 或之前的 Codex 對話。  
**Snapshot：** 2026-11-28 18:33（Asia/Hong_Kong）。  
**Goal ID：** G02 — Coverage Reconciliation。  
**行政狀態：** G02 原執行已停止，等待 Architecture Review。  
**技術狀態：** **PARTIALLY VERIFIED**。目前工作樹另含 G02-R1 修正草稿，但完整 Backend、Live 及 Browser gates 未完成；不得視為 G02 或 G02-R1 COMPLETE。  
**本報告範圍：** 以目前 Repository 為 snapshot，分開標示 G02 原始執行、G02-R1 工作樹修正、歷史 G01 實測及本次離線測試。未開始 G03。

## 評審摘要

G02 要把模型提出的財務項目，逐筆對到來源訊息 span、工具提交、工具結果、receipt、record ID、revision 及 Store readback。它只在 Shadow Mode 觀察，不寫 Store，也不應改顧問的正常回覆。`Store` 是財務資料唯一真實來源；LLM 提出語意和操作，平台負責資料驗證、版本、冪等和持久化。

G02 原始快照已有 tracing、reconciliation、synthetic manifest 和 14 個 Offline tests，但仍有按數量配對、語意欄位不足、receipt/revision 關聯弱、manifest 漏算多筆 record 的問題。其後目前工作樹加入 G02-R1 修正：移除 ordinal fallback、比較可用語意欄位、以 per-run HMAC proof 綁定 item/source/receipt/record/version、要求 Tool Result Record ID 集合和逐項連結完全相符、檢查 Store receipt 和 revision membership、評估所有 Record IDs，並把沒有獨立 Ground Truth 的 production Source Coverage 標示為 unavailable。

本次觀察到的 R1 Offline 定向套件為 **20 passed / 0 failed**；整體 `npm test` 為 **337 passed / 0 failed**；`npm run typecheck` 檢查 110 個 JavaScript modules 通過。R1 修改後**沒有**重跑 `npm run verify`。先前 G02 執行紀錄中的 `npm run verify` 在 Backend/E2E 前因 loopback `EACCES` 退出。當前 `portless list` 沒有 North Star route；對 `northstar-v4.localhost:1377` 的 HTTP request 回報主機無法識別。因此沒有 G02 Live Replay 或 Browser refresh/edit/delete/reopen evidence。

最終結論仍為 **PARTIALLY VERIFIED**。R1 的 Offline 能力有較強反例證據，但尚未由實際 API / disk Store reload / Canvas 確認，也未做模型 Live replay。R1 工作樹內容尚未 commit、尚未外部審查，不應宣稱其完成或部署。

## 證據標記及判讀規則

- **[歷史 G01]**：G01 Live JSON、G01 report 內記錄的 Browser/Store 結果；不是 G02 結果。
- **[G02 歷史實測]**：G02 原始 snapshot 內的 14 tests、331-test regression 與 `npm run verify` 阻擋紀錄。
- **[本次 Offline 實測]**：目前工作樹於 2026-11-28 執行的 R1 focused tests、`npm test`、`npm run typecheck`。
- **[Synthetic]**：stub model、手工組合的 run events、receipt 和記憶體 Store snapshot；不可當成模型、正式 Store、磁碟 reload 或 Canvas 實測。
- **[Source inspection]**：從目前檔案讀取的程式行為，不代表部署已載入該程式。
- **[推論]**：由 trace 或 source 推導，明確保留非直接觀察的限制。
- **[NOT VERIFIED]**：沒有足夠 evidence。

## 1. 目標、範圍、Commit 和 Working Tree

### G02 目標與限制

逐一判斷已被觀察到的 intake item 是 `saved`、`pending`、`rejected` 或 `unexplained`，並保留來源 span、模型提議／工具提交、工具回執、record ID、revision、Store reread 的追溯鏈。相同記錄筆數不是逐筆成功證明；工具拒絕、模糊配對、無 receipt 或無 durable readback 不可報成 `saved`。

G02 的主要合成範圍是多人收入、共同幣別、年度預算、未整理的月度支出、pending→budget、重送、改口、部分拒絕、轉話題、Canvas edit/delete 和版本衝突。Shadow reconciliation 不改 Store、不改正常工具執行與顧問回覆。沿用 `gpt-6.1-terra/low` 及每回合最多 10 個工具步驟；不新增 Agent、DB、財務工具、計算功能、例行確認或財務資料分類信心等級。

### Git Snapshot

| 項目 | 證據／值 |
|---|---|
| G02 起始 Commit / baseline HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7` |
| 目前 HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7`；與起始相同，沒有新 commit |
| Branch | `main` |
| G02 baseline manifest | `docs/v4-rebuild/g02-baseline-2026-11-28.json`；2026-11-28 15:35:26 +08:00；記錄 98 個 dirty entries；manifest 不記錄自身 hash |
| 本次 R1 執行後、寫入本報告前 | 104 entries：71 modified、33 untracked、0 deleted |
| 加入本報告後 | 預期 105 entries：71 modified、34 untracked、0 deleted；報告自身未追蹤 |
| 相對 G02 baseline hash | 4 個既有 path hash 改變；0 個 baseline path 消失；6 個 path 在 baseline 後新增（包括 baseline manifest 本身）；本報告再新增 1 個 path |

工作目錄早已有大量 G01／產品工作 dirty edits。未使用 reset、clean、整檔還原、commit 或 push。Baseline 只存 status/hash manifest，沒有存完整舊檔副本；共享 dirty 檔案不能從 hash 重建逐行 pre-G02 內容。因此下表只標示路徑與可辨認的 G02 / R1 功能，不將整個檔案都歸為 G02。

### 相對 baseline 的主要 path 差異

| Path | Baseline 後實際情況 | 功能歸屬界線 |
|---|---|---|
| `src/advisor/runtime.mjs` | baseline 前已 dirty，baseline 後 SHA-256 改變 | 含 G01 tracing 和其他 dirty edits；G02/R1 部分增加 proposal/submission item links，帶 per-run key 建 receipt links，且把 key 從 platform capability context 移除 |
| `src/server.mjs` | baseline 前已 dirty，baseline 後 SHA-256 改變 | 含既有變更；G02/R1 部分在 run 後讀 conversation 和 Store snapshot，產生 reconciliation event；每次 run 建 ephemeral proof key |
| `scripts/run-live-intake-case.mjs` | baseline 前已有 G01 runner，baseline 後 hash 改變 | 定義 `G02-MIX-01` 與 run 後 manifest evaluation；不是全檔新寫 |
| `docs/v4-rebuild/24-G01-snapshot-execution-report-2026-11-28.md` | baseline 後 hash 改變 | 歷史報告增補；不是產品程式碼 |
| `src/advisor/intake-coverage-reconciliation.mjs` | baseline 後新增 | G02 shadow reconciliation module；目前 hash `a766cba73e0f38e2f1caed221b32dafdff1dccc0526a285b6198aadab365701d` |
| `test/intake-coverage-reconciliation.test.mjs` | baseline 後新增 | G02/R1 Offline suite；目前 20 tests；hash `037f8fb2743a9175521a07073144b068a525a2f7d485f2d84432485c7547a37e` |
| `test/fixtures/g02-heldout-intake-manifest.json` | baseline 後新增 | 模型外的 synthetic held-out ground truth；hash `075c1d148da6baebd45d30941c9ca042eeab566c1c6f85d96a744eacf8dc8d93` |
| `docs/v4-rebuild/25-external-architecture-review-snapshot-2026-11-28.md` | baseline 後新增 | 前一份評審 brief |
| `docs/v4-rebuild/26-G02-snapshot-execution-report-2026-11-28.md` | baseline 後新增 | G02 首份 snapshot；本報告更新目前工作樹狀態，但保留其歷史結果 |
| `docs/v4-rebuild/g02-baseline-2026-11-28.json` | baseline manifest 自身未包含 | G02 pre-edit status/hash 基線 |

本次執行確認的其他 SHA-256：`src/advisor/runtime.mjs` `553681d56d5b2f715c9734d69a7b87856145baeeac6b85636dcdcfc5688c2f45`；`src/server.mjs` `7f74d24ee5992e76a7e7d9eb5c503a1d36f6555cd8056693aa2d499e6f166e17`。這些共用檔案包含 baseline 前及其他功能修改，hash 只識別 snapshot，不能代表 G02-only diff。

## 2. 目前架構及資料流

```mermaid
flowchart LR
  User[使用者] --> Canvas[public UI：對話 + Canvas]
  Canvas -->|HTTP /api| Server[src/server.mjs<br/>session、consent、background run]
  Server --> Conversation[src/persistence/conversation-store.mjs<br/>message IDs / transcript]
  Server --> Runtime[src/advisor/runtime.mjs<br/>LLM adapter、工具迴圈]
  Runtime --> Model[ChatGPT plan / local model adapter]
  Runtime --> Directory[src/platform/tool-directory.mjs<br/>allowlist + schemas]
  Directory --> Capabilities[src/platform/capabilities.mjs<br/>驗證與平台操作]
  Capabilities --> Domain[src/domain<br/>財務資料契約與 deterministic calculations]
  Capabilities --> Store[src/persistence/local-store.mjs<br/>records + receipts + revisions]
  Store --> Disk[(本機計劃檔案)]
  Conversation --> Disk
  Runtime --> G01[G01 Trace<br/>intake-observability.mjs]
  G01 --> Registry[src/advisor/run-registry.mjs<br/>短期 run event stream]
  Runtime -. proposal / submission / receipt links .-> G02[G02 Reconciliation<br/>intake-coverage-reconciliation.mjs]
  Server -. run 後唯讀 Store snapshot .-> G02
  G02 -. intake_coverage_reconciled .-> Registry
  Registry -->|run events| Canvas
  Capabilities -->|result / receipt / revision| Runtime
  Runtime -->|advisor response| Canvas
  Runner[scripts/run-live-intake-case.mjs] -->|API /合成輸入| Server
  Runner -. manifest 僅 run 後送 evaluator .-> G02
```

**責任邊界：** Runtime 呼叫模型並執行平台允許的 typed tools。模型 tool arguments 是可觀察的提議；平台能力驗證並寫 Store。Store 負責 record、receipt 和 revision；Canvas 顯示資料。G01 記錄 runtime evidence。G02 只讀 events/snapshot 並加 diagnostic event，不作 Store mutation。Manifest evaluator 是 run 後 synthetic evaluator，不可送入 model context。Store readback、磁碟 reload、Canvas DOM 是三種不同 evidence，不能互相代替。

現有 run registry 是 process 內短期事件流，不是永久審計資料庫；原 G02 報告引用的限制是單一 server process 同時一個 active run，保留 32 runs 約 5 分鐘。Tool loop 上限仍為 10 步。此處描述是 source/document evidence，未在本次服務實測。

## 3. 程式變更、Before / After 及決策

| 模組 / function | Before（G02 原始問題） | 目前工作樹 After（R1 source inspection + Offline evidence） | 架構影響 / 限制 |
|---|---|---|---|
| `locateSourceSpan` (`intake-coverage-reconciliation.mjs:65`) | 沒有精確的 user-message span link | 唯一精確 excerpt 會記 message ID、offset 和 hash span ID；不存在或多處相同則 missing/ambiguous | 不保存完整原文於一般 trace；paraphrase 仍無法靠 substring 驗證 |
| `describeIntakeToolItems` (`:405`) | G01 摘要未對每筆提出項目給穩定 ID | 依 tool-call ID + item index 建 item ID，附 item kind/source span/可用語意摘要 | 只代表模型提交的 arguments，不代表模型內在理解清單 |
| `candidateProjection` / `rowMatchesCandidate` (`:170` / `:260`) | 可能只按 field/category 配對，沒有足夠金額、人物、幣別或週期檢查 | 比對候選實際提供且適用的欄位；值未知時不假設相等；月度預算先用結果列可見的類別、金額、幣別、月份匹配，持久 proof 再查 Store 中候選已知欄位 | 未提供的結果欄位不會作為當下 row match 條件；最終 Store readback 仍須含 proof 欄位。語意歧義 fail closed |
| `linkIntakeItemsToReceipts` (`:328`) | 語意匹配失敗且候選數=結果列數時按 ordinal 對應 | 移除 count-equal ordinal fallback；只有唯一的一對一語意 row 才建立 record link；使用 HMAC proof 綁 item/call/capability/record/receipt/revision/source span/semantic digest | 不再把數量相同當逐筆證明。HMAC key 是 ephemeral per-run，不進 model request，不傳給 capability；目前只在同一 server run 生命期內核驗 |
| Tool result Record IDs (`toolRecordIdsMatchLinks`, `:629`) | item mapping 未核對整組 tool-result ID | 比較該 capability 的所有 result Record IDs 與 item links 的唯一 ID 集合；有漏、有多或不相等時不認證 | 同一筆錯配不能靠 record count 過關；summary 必須確實包含該類 record IDs |
| Receipt / revision (`receiptForRecord`, `revisionRelationship`, `:547`) | receipt 存在或 revision 存在便可能當成成功 | 核對 receipt type、entity ID、command、linked receipt ID；operation revision 必須含 record；另找唯一 origin revision，其 command/record membership 符合 receipt，且時間距離不超過 5 秒 | fail closed；5 秒作為 origin linking 的時間條件仍是易受 timestamp 精度/快速連續寫入影響的限制，無 live Store 證據 |
| `reconcileIntakeCoverage` (`:674`) | statuses 可能由 ID/count 存在推斷 | `saved` 需 item proof、Result ID set、Store row semantic digest、typed receipt 和 revision membership/origin、來源 span 全部通過；pending/rejected/unexplained 分開 | `actuals.record_observation` 的 Store contract 無正式 plan receipt/revision，因此不能被標成此強定義下的 `saved`；目前會保持 unexplained |
| `combineIntakeCoverageReconciliations` (`:873`) | pending expense 與稍後正式 budget lineage 不完整 | 需 capture ID、resolved record IDs 和 later budget durable evidence 相符才合併 lifecycle | synthetic pending→budget 已測；沒有 live API replay |
| `evaluateIntakeCoverageManifest` (`:951`) | 可能只檢查首個 record，漏掉無 itemId extra item，且錯用 observed items 作分母 | 檢查每一個 record ID；找不到任一 durable row 不算 match；無 itemId observed item 會列 unexpected；無 expected manifest 時各 coverage 標 unavailable | 有獨立 manifest 時才可計 source / semantic completeness；正式環境沒有 Ground Truth 時不能自行估分 |
| `runtime.mjs`（`createFrameworkModel:1318`, `makeAgentTools:1637`） | G01 trace 缺 proposal / submission item linkage | 發 `model_tool_proposed`、`tool_call_submitted`，success/error/dedup 結果附 per-item receipt links；proof key 從 `catalog.execute` context 移除 | 不改 10-step cap、工具 schema 或正常 reply；source text 用於 server-side span matching，沒有作為額外 context 傳模型 |
| `server.mjs` (`publishCoverageReconciliation:1853`) | 無 run 後統一對帳 | 建 per-run key；完成或 failure 後讀 run events/Store snapshot，發 `intake_coverage_reconciled` / unavailable diagnostic | read-only shadow hook。feature off 時不發 G02 traces；目前仍讀取 conversation messages 才建立 run context，off 路徑仍有 read-only overhead |
| Feature flag `intakeCoverageEnabled` (`:48`) | 無獨立可停用的 G02 shadow gate | `NORTHSTAR_INTAKE_RECONCILIATION=off` 或 `NORTHSTAR_INTAKE_TRACE=off` 關閉 coverage tracing | Offline test 及 shadow on/off synthetic A/B 通過；未做真服務或真 Store A/B |
| `test/intake-coverage-reconciliation.test.mjs` | 無 G02 coverage suite | 20 個 Offline tests，列於第 7/8 節 | 模型、Store、Receipt 多為人工 fixture；非 backend/browser test |
| `test/fixtures/g02-heldout-intake-manifest.json` | 無外置 held-out source/semantic ground truth | 外置本人＋伴侶收入 expected items，由 evaluator 在 test/run 後使用 | test 斷言不進 model context；MIX-01 case manifest 仍與 case 定義同一 runner 檔，結構隔離較弱 |

模型設定仍由 `src/advisor/chatgpt-plan.mjs:15-16` 設為 `gpt-6.1-terra` / `low`。R1 沒改模型或 reasoning effort。未新增資料庫、schema migration、LLM call、Agent 或財務運算功能。

## 4. 逐筆對帳：合成成功例

**證據類型：** [本次 Offline 實測／Synthetic] focused test `saved requires linked tool receipt, Store readback, revision and source span`。所有識別碼與 Store snapshot 都是 test fixture，不是 Live 計劃。

| Stage | 合成 evidence | 判定 |
|---|---|---|
| 原文 | message `message-mixed-1`: `本人每月收入 HKD 66,000；太太每月收入 HKD 40,000。` | 使用者訊息本身是 source fixture |
| 原文 span | `本人每月收入 HKD 66,000`，`{start:0,end:17}` | 唯一命中；精確 start/end 綁 message ID |
| Model-observable item | item `call-fact-1:item:0`，field `as_is_monthly_income_self`、HKD、monthly | 一般 summary 不帶 raw amount 或全文 sourceExcerpt；證明是 test 的 tool argument，不是 model 私下認知 |
| Tool Call / Submission | capability `financial_facts.prepare_batch`，call ID `call-fact-1`，同 item ID | proposal 與 submission 一對一 |
| Tool Result | `financial-fact-batch-save`; grouped Record ID `factId:[fact-1]`; data version `rev-0 → rev-1` | Result IDs 集合與 item links 相同 |
| Receipt | `receipt-1`; `entityType=financial_fact`, `entityId=fact-1`, command `confirm-financial-fact-batch` | Store receipt 精確連 record ID；synthetic committedAt 與 revision timestamp 一致 |
| Store reread | `planning.financialFacts` 有 `fact-1`；value `66000`、unit `currency_amount`、currency HKD、cadence monthly | HMAC semantic readback match；Store snapshot 由 fixture 直接給 evaluator，不是磁碟 reload |
| Revision | `rev-1` 包含 `financialFactIds:[fact-1]`；receipt origin command/時間相符 | `revisionMatched=true` |
| Reconciliation | `status=saved`, savedCount=1, uniqueSavedRecordCount=1 | focused Offline PASS |
| Canvas | 沒有 Browser DOM 或畫面觀察 | **NOT VERIFIED**；不可把 Store snapshot 說成 Canvas 成功 |

這是完整的 **synthetic code-path 成功案例**，但不是完整產品端到端成功：沒有 Live model、HTTP server write、真 LocalStore reload、Canvas 顯示或使用者操作證據。

## 5. 錯配／遺漏／部分失敗 synthetic evidence

### 5.1 筆數相同但金額／人物錯配

`same-count amount or owner mismatches never receive an ordinal record link` 建一個候選 item 與一個 result row（數量都為 1）：候選值 `66000`、result row `66001`；另一反例候選 owner `partner`、result row owner `self`，同為相同收入欄位與來源。兩個 case 都沒有 semantic unique match，輸出 `recordIds=[]` / link 非 matched。這直接測試並否定 count-equal ordinal fallback。

### 5.2 Result ID / receipt / revision 不一致

| 反例 | fixture 改動 | 觀察結果 |
|---|---|---|
| Tool result ID 錯 | item proof 指 `fact-1`，summary result IDs 改成 `fact-other` | 不認證 item link；`unexplained`，`resultRecordIdsMatched=false` |
| Receipt 對到另一 record | Store receipt ID 存在，但 entityId 改成 `fact-other` | `receiptMatched=false`，不能因 receipt 本身存在就 `saved` |
| Revision 存在但不含該 record | `rev-1.financialFactIds=[fact-other]` | `revisionMatched=false`; `operation_revision_does_not_contain_record` |
| Store row 缺失 | Receipt 和 result ID 在，但 `fact-1` 不在 Store snapshot | `unexplained`／`linked_record_not_found_in_store_readback` |
| Store receipt 缺失 | record 和 result ID 存在，但沒有匹配 receipt | `unexplained`／`store_receipt_not_uniquely_linked_to_record` |

### 5.3 其他 negative / lifecycle cases

- 同類別兩筆交通預算 HKD 1,000 / HKD 2,000，result rows 故意反序；按金額/幣別/月份唯一匹配至不同 record ID，沒有按 ordinal 配對。[Synthetic PASS]
- 多個 Record IDs 的 manifest case 把第二個 ID 改成 Store 不存在的 ID；expected item 不會因第一個 record 存在而被判 pass。[Synthetic PASS]
- manifest 中 actual item 移除 itemId 後，expected 不會匹配；item 會在 `unexpectedActualItems` 以 `itemId:null` 列出。[Synthetic PASS]
- Canvas edit 模擬把 Store readback value 由 66000 改成 67000，semantic digest 不符，結果 `unexplained`。這是 in-memory fixture mutation，不是 UI 操作。[Synthetic PASS]
- stale revision conflict fixture 回傳 `resultStatus=conflict`，item 為 `rejected`，不會冒稱寫入。[Synthetic PASS]
- 無 receipt、Store row、revision 或 source span 都不會 `saved`；來源缺失會回報 `source_excerpt_not_found`。
- partial result、runtime failure 和 rejected result 分開表示；部分已保存時 overall=`partial`，其他全部缺 evidence 時不宣稱 saved。
- pending monthly expense `capture-household` 透過稍後 budget record `budget-household` 和 resolvedRecordIds 合併 lifecycle。這是兩次 synthetic run，沒有真 Store call。

## 6. INT-17、G02-MIX-01 Live 狀態與歷史 G01 evidence

| Scenario | 狀態 | 可用證據／限制 |
|---|---|---|
| G02 更新版 INT-17 | **NOT RUN** | 無 G02 run ID、model output、Receipt、Store reload、token usage 或 latency |
| G02-MIX-01 | **NOT RUN** | `scripts/run-live-intake-case.mjs:231` 有 case 定義、`:248` 有 coverage manifest；沒有 Live run 或正式資料結果 |
| G02 目前 provider calls | **0** | 本次 R1 只跑 Offline tests / typecheck；沒有 Live Replay |
| G01 舊 INT-17 | **歷史 PASS machine checks，不是 G02** | `g01-live-int17-2026-11-28.json`：Terra/low、2 runtime runs、6 model-call-started/completed、7 usage events、4 tool calls（run termination count 2+2）、45,165 ms run elapsed 合計。Data integration/reply regex assertions PASS；semantic quality `NOT_SCORED_BY_REGEX_ASSERTIONS`。4 facts 被記錄；budget row artifacts 的 Record IDs 為 null，不能證明逐筆 budget receipt link |
| G01 INT-18 | **歷史 PASS machine checks，不是 G02 Browser gate** | `g01-live-int18-2026-11-28.json`：Terra/low、2 runs、6 model calls、7 usage events、4 tool calls、38,348 ms elapsed 合計；3 facts、2 budget rows。舊 G01 report 記錄 Chrome refresh 後資料仍顯示；這不是 G02/R1 的 Browser 驗收 |

G01 trace 兩案例的 usage events 合計 14，input tokens **855,325**、output tokens **2,165**。它們不是 G02 使用量。Trace 沒有明確 numeric-repair event；7 usage events 對 6 runtime model calls 的額外 event 不能可靠歸因為 numeric repair。Provider HTTP attempt count、repair attempt count、剩餘 quota、成本均 **unavailable**。G02/R1 使用量為 0 Live provider call、0 Live token、0 Live latency、0 G02 quota evidence。

## 7. Offline、Regression、Backend、Browser 測試

| 類別 / 執行時間 | 實際命令 | 結果 | 解讀 |
|---|---|---|---|
| R1 focused Offline | `node --test test/intake-coverage-reconciliation.test.mjs` | **20 passed / 0 failed / 0 skipped** | Synthetic module tests；不是服務、Store 或 Browser |
| JavaScript syntax | `node --check src/advisor/intake-coverage-reconciliation.mjs`; `node --check src/advisor/runtime.mjs`; `node --check src/server.mjs`; `node --check test/intake-coverage-reconciliation.test.mjs` | exit 0 | 語法檢查；沒有做 API 行為驗證 |
| Offline regression | `npm test` | **337 passed / 0 failed / 0 skipped**；stdout 顯示 `1..332` nested test plan，summary totals 337 | 本次目前 dirty worktree；實際 log tail 有 pass/fail totals，完整輸出當時寫至使用者 Temp 的 `northstar-g02r1-npm-test.log`，不是 Repository artifact |
| Source check | `npm run typecheck` | **PASS；110 JavaScript modules**，沒有配置 static TypeScript checker | syntax/module source check，不等同型別證明 |
| Full verify after R1 | `npm run verify` | **NOT RUN after current R1 changes** | 不可沿用舊 gate pass/fail 當現版本結果 |
| G02 earlier full pipeline | 歷史 G02 執行的 `npm run verify` | **exit 1**：`npm run test:e2e` 連 `127.0.0.1:1457` 收到 `connect EACCES`；後續 actuals/consent/provider/build gates 未執行 | 是環境阻擋，但 full verify 不算 pass；此結果早於目前 R1 edits |
| Current local route check | `portless list`; `Invoke-WebRequest http://northstar-v4.localhost:1377/` | Portless 只列 `edu-rpg-s16-visual-review.localhost:1355`；HTTP 回 `無法識別這台主機` | 沒有可用 North Star route；未啟動/停止任何服務 |
| Current Backend acceptance | 無 post-R1 `npm run test:e2e` 或 HTTP CRUD run | **NOT VERIFIED** | Loopback EACCES 環境問題仍待有授權且可用的測試 route 驗證；不可判為產品 PASS |
| Current Browser acceptance | 沒有 Browser automation 或 UI screenshot | **NOT RUN / NOT VERIFIED** | 沒有 refresh/edit/delete/reopen evidence |
| G02 Live | 無 post-R1 Live replay command | **NOT RUN** | no updated INT-17 或 MIX-01 |

本次沒有因測試而改動財務 Store。沒有為 Live/quota 失敗重試；本次沒有發生 Live quota call。

## 8. 重送、改口、轉題、Canvas、版本衝突

| 行為 | 實測 / fixture | 判定及邊界 |
|---|---|---|
| 重送冪等 | duplicate tool replay 指向同一 `fact-current`; `already_completed` | Offline: 2 observed items、1 unique saved Record ID；manifest 把 replay 識別為 duplicate lifecycle。不是 provider/API replay |
| 改口 / 更正 | 66000 `fact-original` 為 superseded；67000 `fact-revised` 為 saved；receipt + revision snapshot | Offline fixture 確認新舊版本 lineage；不是 Browser 編輯 |
| 轉話題 | 無 intake run event | `no_intake_items_observed`；不把沒有工具呼叫當成理解成功 |
| 部分拒絕 | 一項成功、一項 `invalid` | `partial` / 1 saved / 1 rejected |
| pending→budget | capture ID 後續 resolvedRecordIds 包含 budget ID；record receipt、revision、Store semantic digest 匹配 | synthetic lifecycle 合併；正式 platform flow NOT VERIFIED |
| Canvas edit | in-memory Store value edit | digest mismatch → unexplained；未操作 UI |
| Canvas delete | in-memory Store row status `removed` | 只證明原始寫入有歷史 receipt；回報 Store record status removed。不能視作 UI delete evidence或目前仍存在 |
| Browser refresh / edit / delete / reopen | 沒有 G02/R1 browser session | **NOT VERIFIED** |
| revision 不存在／membership 錯 | revision snapshot 遺漏 record 或包含另一 ID | Offline fail closed；不是實際 concurrent stale-write |
| stale revision conflict | synthetic capability result `conflict` | Offline rejected；沒有對正式 Store 發生競態寫入 |

## 9. Semantic Completeness 與 Execution Completeness

### Semantic / Source Completeness

Runtime 只能觀察模型實際送出的 tool arguments：`modelRecognitionScope="model_tool_call_arguments_only"`。平台沒有模型在 call 前對原文的獨立、完整候選清單，也不應把 hidden chain-of-thought 當 Ground Truth。因此在 Production 沒有獨立 expected items 時，**Source/Semantic Coverage = unavailable**。沒有 tool proposal 不等同模型已完整理解，也不等同模型理解錯誤。

只有獨立合成 manifest/human-coded Ground Truth，才可以算 source span recall 或 semantic completeness。manifest 需與模型 context/routing 隔離；目前外置 held-out fixture 測了 run 後評估，MIX-01 manifest 仍與 case definition 同在 runner 檔案，需保留這個隔離風險。不要以 reconciliation 已觀察項目作完整分母。

### Execution / Durable Completeness

對已提議/提交 items，可核對工具是否執行、結果成功或拒絕、result Record ID 集合、receipt entity/type/command、revision membership/origin、Store readback semantic proof。這只能證明 observation boundary 內項目的執行狀態，不代表原文所有可能財務項目都被提取。

目前 production reconciliation 的 `source` 指標在沒有 manifest 時明確為 unavailable；submission、execution、durable 指標使用模型已提出/已提交 items 作分母。這些是 tool pipeline coverage，不是完整財務語意 coverage。Canvas 顯示及 refresh 另需 Browser test。

## 10. Runtime / Provider Calls、Numeric Repair、Usage、Latency

| 指標 | G02/R1 最新狀態 | 可比較歷史值及限制 |
|---|---|---|
| Runtime model calls | **0 Live**；synthetic unit tests 有 mock calls | G01 INT-17/18 trace 各 6 completed calls |
| Provider API calls / attempts | G02/R1 **0 known live calls** | G01 trace 有 6 runtime call completions/case；API attempt ID/transport retry count unavailable |
| Numeric repair | G02/R1 未觸發／未觀察 | G01 artifacts 無明確 repair event；usage event 有 7 對 6 call，不能確定是 repair |
| Tool calls | G02/R1 Offline synthetic only | G01 trace `run_terminated` 合計每 case 4 calls |
| Tokens | G02/R1 **0 Live tokens / unavailable model usage** | G01 合計 855,325 input / 2,165 output over 14 usage events |
| Latency | G02/R1 Live latency **unavailable** | G01 INT-17 45,165 ms；INT-18 38,348 ms，是兩個 runs 的 elapsed sum |
| Model | 設定 `gpt-6.1-terra`, `low`；沒有本次 Live invocation | G01 traces 亦顯示 `chatgpt-plan` + Terra/low |
| Quota / cost | G02/R1 quota consumption **unavailable；無本次 Live call evidence** | G01 未記成本/quota balance；不能由無錯誤推論剩餘 quota |

## 11. Privacy、Shadow Mode 與 Feature Flag

### 已驗證

- Default item diagnostics 只保留 field/category/amount type/length、source message ID/span、tool/item IDs；raw sourceExcerpt、財務原文及原始數字不放入普通 reconciliation summary。Full detail 僅由明確 synthetic trace 模式授權 synthetic provider。**[Source inspection + Offline tests]**
- Per-run HMAC proof 綁定項目 ID、tool call、capability、record ID、receipt ID、revision、source span 和 semantic digest；key 在 server process 產生，從 capability context 移除。Runtime test 確認 model request 不含 key、message ID 或 source message object。**[Offline]**
- `NORTHSTAR_INTAKE_RECONCILIATION=off` 測試確認 G02-specific traces 消失；一般 run context trace 仍在。**[Offline]**
- 新增 shadow on/off synthetic A/B：兩邊 model call 數、fake catalog write payload、advisor final response 相同；on 有 proposal coverage event，off 沒有。**[Offline synthetic only]**
- Reconciliation helper 只讀 events/snapshot；server 在 run 完成後取 Store snapshot，未呼叫 financial capability 寫資料。**[Source inspection]**

### 未驗證 / 風險

- 尚未對完整 server event stream、錯誤路徑、run registry 序列化做自動化敏感值掃描；Privacy 狀態仍 **PARTIALLY VERIFIED**。
- Shadow on/off 沒有對實際 API + LocalStore 做 live A/B；synthetic catalog 不等於 Store side-effect 等價證明。
- Feature off 仍可能先讀取 conversation messages 建立 runtime context；讀取是 read-only，但有額外資料存取/效能成本。
- HMAC key 不持久化；即時同一 process 可驗，若 event 要跨 process 後驗證就無法重建 proof。當前 design 需明示這個期限邊界。
- `INTAKE_COVERAGE_SCHEMA_VERSION` 仍為 `northstar-intake-coverage@1.0.0`。若 R1 fields 需要外部 consumers 長期依賴，需決定是否升版及兼容策略。

## 12. Definition of Done、未驗證、風險與 Rollback

| DoD | 狀態 | 證據／缺口 |
|---|---|---|
| G02 Shadow 不寫 Store、不改正常 advisor response | **PARTIALLY VERIFIED** | helper source read-only；shadow on/off synthetic A/B 一致；沒有 live API/Store A/B |
| 逐項 source→proposal→submission→receipt→record→version→Store | **PASS synthetic / NOT VERIFIED live** | success fixture 完整；沒有磁碟 reload/Canvas |
| 不再 count/ordinal fallback | **PASS Offline source/test** | 相同數量但錯 amount/owner 反例未 linked |
| 主體、分類/field、amount、currency、cadence/period/purpose 等適用欄位核對 | **PARTIALLY VERIFIED** | synthetic amount/owner/category/currency/month反例；不同 domain type live normalization 未驗 |
| Receipt→Store row→revision relationship | **PASS synthetic / NOT VERIFIED live** | receipt entity mismatch、revision membership mismatch、missing row/revision tests；5 秒 origin condition 仍需真 Store timestamp 驗證 |
| batch/pending→budget/correction/duplicate lineage | **PASS synthetic / NOT VERIFIED live** | focused fixtures通過；無真 API multi-turn replay |
| manifest 檢查所有 record IDs、missing itemId 不漏列 | **PASS Offline** | multi-record missing row和itemId null fixtures |
| Production Semantic/Source Coverage 在無 GT 時 unavailable | **PASS Offline/source** | reconcile source status unavailable；獨立 manifest 評估 synthetic GT |
| 分 Source/Submission/Execution/Durable | **PARTIALLY VERIFIED** | 指標可產生且 Offline 檢查；未有 production dashboard、Browser display 或獨立 human semantic score |
| 重送、改口、轉題 | **PASS synthetic** | duplicate/correction/topic-only tests；真實 Live 情境 NOT VERIFIED |
| Canvas edit/delete/refresh/reopen | **NOT VERIFIED** | 只有 in-memory mutation；目前 route 不可達 |
| stale revision collision | **PARTIALLY VERIFIED synthetic rejection only** | conflict fixture；沒有兩個實際寫入 race |
| Privacy / no raw values in normal trace/model metadata | **PARTIALLY VERIFIED** | unit assertions與source inspection；完整 serialized scan / live provider log 未做 |
| Shadow off 對財務 writes/reply 無副作用 | **PARTIALLY VERIFIED synthetic** | fake Store writes/reply A/B；real Store/API 未驗 |
| Full `npm run verify` after R1 | **NOT RUN** | R1 改後未 rerun；歷史 G02 verify 有 EACCES failure |
| Updated INT-17 + G02-MIX-01 Live | **NOT RUN** | 0 G02 live provider runs |
| Browser/backend full test | **NOT RUN / NOT VERIFIED** | no North Star route; no HTTP CRUD/Browser operation |
| Rollback rehearsal | **NOT VERIFIED** | feature-off unit test only；no code rollback |

### 技術債／根因不確定性

1. Production 無 Ground Truth：semantic omissions 無法從 runtime trace 本身識別，只有 held-out/human coding 才可評量。
2. Store 沒有 formal receipt/revision 的 actual observation 類型，嚴格 `saved` 定義會讓它保持 unexplained；不可為了讓測試變綠而假裝有 lineage。
3. Receipt origin 用 command、membership 和 5 秒 timestamp window 推斷唯一來源；是否夠穩固要以 LocalStore 實際 timestamp precision 和 rapid consecutive writes 驗證。
4. 資料類型欄位是否適用會依 capability 變化；未提供候選語意欄位時刻意不當成相等。結果 row 不暴露的欄位只可由 Store proof 後續確認。
5. R1 修改尚未跑全套 backend/e2e，更未 Live/Browser。Typecheck 和 337 tests 不能替代這些 gates。
6. `npm run verify` 舊 EACCES 是環境症狀；根因究竟 Portless route/Windows loopback policy/runner 啟動流程，對目前 R1 尚未重新驗證。

### Rollback 與兼容

- **即時停用 shadow：** `NORTHSTAR_INTAKE_RECONCILIATION=off`；若要停用整個 intake trace，`NORTHSTAR_INTAKE_TRACE=off`。Offline flag tests 通過。
- **程式回退：** 沒有 commit 可 cherry-pick/reset。要回退應對 baseline 做精確 hunk-level revert，移除 reconciliation module、server/runtime hook、runner coverage evaluation 和其測試/fixture；不要整檔還原共享 dirty files。沒有演練。
- **資料兼容：** G02/R1 無財務 Store schema migration、不新增 DB、不寫財務資料，因此沒有資料轉換或 reverse migration。Run event schema additive；跨版本 consumers 兼容尚未驗證。Local plan reopen 與 historical event re-read 在 R1 未驗收。

## 13. 下一步建議（不開始 G03）

先讓 Architecture Reviewer 審核本報告中的 fail-closed R1 source changes和 20 個 targeted tests。若 reviewer 接受方向，下一個工作應為 **完成 G02-R1 驗收**，不是 G03：

1. 在授權且可用的 Portless route 執行 `npm run verify`，保存完整 stdout/stderr；若遇 EACCES，確認是環境或產品問題，不繞過限制。
2. Full backend gate 通過後，在 synthetic plan 實測 HTTP Store reload，再 Browser refresh/edit/delete/reopen；比對每次 operation 的 receipt, Record ID, revision 和 Canvas state。
3. 在有 route、模型授權及 quota 時最多各一次更新 INT-17、G02-MIX-01 replay；quota failure 不重試。逐項評價 semantics、tool chain、reply 和 Store outcome。
4. 驗證 Shadow on/off 對真 LocalStore 和 advisor response 無副作用，掃描完整 event serialization 的 raw/secret leakage。
5. 若上述 gates 全過，更新 Snapshot/ADRs/schema versioning；再由產品 owner/Architecture Reviewer 決定是否定義 G03。

**依賴：** 正常 Portless/DNS 路由、完整 Backend gate、synthetic test plan、模型連線及配額、可保存 provider usage/latency trace、可觀察 Canvas Browser。  
**G02-R1 驗收標準：** 零 ordinal fallback；錯配/缺證據全部 fail closed；每個 `saved` 都有 item→receipt→record→version→durable readback proof；獨立 Source vs Execution coverage 分開；full regression、Browser/Live 有證據或明確 PARTIALLY VERIFIED；Privacy/off A/B 不影響正常資料或顧問回覆。

本報告不開始 G03，不執行部署、寫入外部帳戶、commit 或 push；等 Architecture Review。

## 14. 主要 Source、Function、Test、Artifact 與 Commit Reference

| Reference | 審閱用途 |
|---|---|
| Commit `8047f2f016800dc1f62c06da82411a93e94ca6b7` | G02 baseline/current HEAD；目前所有工作樹變更未 commit |
| `docs/v4-rebuild/g02-baseline-2026-11-28.json` | pre-edit status/hash manifest（98 entries），沒有完整舊檔副本 |
| `docs/v4-rebuild/26-G02-snapshot-execution-report-2026-11-28.md` | 原 G02 snapshot 與歷史 G02 gate 記錄；本報告提供目前工作樹更新 |
| `src/advisor/intake-coverage-reconciliation.mjs:48-1100` | source span、candidate projection、row matching、HMAC link、receipt/revision check、coverage reconciliation、lifecycle combine、manifest evaluation |
| `src/advisor/runtime.mjs:1318-1775` | model proposal/submission + tool result link；`MAX_TOOL_STEPS=10` 在 `:37` |
| `src/server.mjs:1851-1924` | per-run proof key、post-run read-only reconciliation, completion/failure events |
| `src/advisor/intake-observability.mjs:107-148` | sanitized Tool Result summary 的 Record ID/field/category key extraction |
| `src/advisor/chatgpt-plan.mjs:15-16,648-670` | modelId Terra, reasoning low 及 provider request options |
| `scripts/run-live-intake-case.mjs:231-250,488-493,570-572` | G02-MIX-01 definition、post-run manifest evaluation；沒有 G02 Live artifact |
| `test/intake-coverage-reconciliation.test.mjs:91-610` | 20 focused Offline tests：source、saved/pending/rejected、manifest、mismatch、lineage、Canvas snapshot、flag on/off |
| `test/fixtures/g02-heldout-intake-manifest.json` | 獨立 expected income source items；test evaluator 使用 |
| `docs/v4-rebuild/g01-live-int17-2026-11-28.json` | G01 歷史 INT-17 trace；非 G02 replay |
| `docs/v4-rebuild/g01-live-int18-2026-11-28.json` | G01 歷史 INT-18 trace；非 G02 Browser evidence |
| `package.json` | `npm test`, `npm run typecheck`, `npm run verify` gate definitions |

---

## 最終判定

G02 行政上已停止並交外部評審；**技術狀態 PARTIALLY VERIFIED**。最新 R1 Offline reconciliation suite 20/20、整體 Offline regression 337/337、110-module typecheck 均通過，但 full `npm run verify` 未在 R1 source 更新後執行。Live replay、Backend HTTP acceptance、Browser Canvas refresh/edit/delete/reopen、真 LocalStore reload 均無當前 G02 evidence。G01 的 Live traces只能作歷史參照。外部評審前不開始 G03。
