# North Star V4 — G02 Snapshot & Execution Report

**交接用途：** 給外部 Architecture Reviewer 獨立閱讀；不依賴 Repository 以外的對話內容。  
**Snapshot：** 2026-11-28 17:11（Asia/Hong_Kong）。  
**Goal ID：** G02 — Coverage Reconciliation。  
**工作狀態：** G02 執行已停止並交外部評審；這是行政交接狀態。  
**技術完成狀態：** **PARTIALLY VERIFIED**；G02 尚未達到端到端驗收，不可宣稱 COMPLETE。

## 執行摘要

G02 為 G01 Intake Observability 加上逐項 shadow reconciliation：把可觀察的來源 span、LLM 提交的工具項目、Tool Call/Result/Receipt、Record ID/revision 和 Store reread 串起來，並嘗試區分 `saved`、`pending`、`rejected`、`unexplained`。設計邊界是 LLM 負責語意和操作提議，平台負責驗證、冪等、版本、持久化與回執；Store 是財務真實狀態。G02 不應寫入 Store、不應改正常顧問回覆。

目前有 G02 對帳 module、runtime/server hooks、合成案例及 14 個定向 Offline tests。定向 tests 為 **14 passed、0 failed**；目前 working tree 的 `npm test` 為 **331 passed、0 failed**，`npm run typecheck` 通過 110 個 source modules。`npm run verify` 在 Backend/E2E 段落因 loopback `connect EACCES 127.0.0.1:1457` 退出，後續 Actuals、Consent、Provider、Build gates 未執行。

G02 沒有 Live Replay 或 Browser acceptance。Portless 檢查時只有其他專案的 route，沒有 North Star route。舊 INT-17 是 G01 歷史案例，不能算作 G02 更新版 INT-17；`G02-MIX-01` 只有定義，沒有真實模型、Store/API、Canvas 結果。因此當前狀態為 **PARTIALLY VERIFIED**，交由外部評審決定是否接受目前設計或要求修正後再驗收。

## 證據標記

- **[歷史 G01]**：G01 已保存的執行報告及 Live JSON；非 G02 執行結果。
- **[G02 Offline 實測]**：目前 G02 定向 test、`npm test`、typecheck 與失敗的 `npm run verify` 終止紀錄。當時完整 stdout/stderr 沒另存成 report artifact。
- **[Synthetic fixture]**：stub model、人工 run events、memory Store snapshot；不能等同 Live Provider、正式 Store 寫入或 Browser 畫面。
- **[Source inspection]**：依目前 source 判讀；不等於部署/runtime 測試。
- **[架構推論]**：從 source/trace 推導並明確標示，不當成直接觀測。
- **[NOT VERIFIED]**：沒有足夠證據。

本報告未修改程式、未執行 G02 Live Replay、未啟動服務、未進行 Browser 操作、未建立 commit。這次新增的只有本 Markdown 報告。

## 1. G02 目標、範圍、完成狀態及 Git Snapshot

### 目標與不變條件

逐項核對使用者提及的財務資料是否有來源 span、模型可觀察的工具提議／提交、Tool Call/Receipt、Record ID/version、Store reread 和 Canvas 證據。對每項分類為 `saved`、`pending`、`rejected` 或 `unexplained`。沒有工具提交不能推斷模型已理解；Record 數量相同不能推斷逐筆保存成功。

驗收範圍包括多人／共同幣別／年度預算／未知用途／pending 轉正式記錄、一對多、重送冪等、改口、轉話題、部分拒寫、Record ID 錯配、版本衝突、Canvas 修改與刪除、計劃重開和 privacy。Coverage 至少應分開 Source、Tool Submission、Execution、Durable；Production 沒有獨立 Ground Truth 時，Semantic Coverage 必須標 unavailable。

保留既有 `gpt-6.1-terra/low`、每回合最多 10 個工具步驟、對話規則、回覆模板、財務功能、Store schema 和本機架構。不加入新 Agent、DB、財務工具、例行確認或資料信心分級。Reconciliation 是 Shadow only。

### 狀態及 commit

| 欄位 | 結果 |
|---|---|
| G02 起始 Commit / G02 baseline HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7` |
| 目前 HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7`；相同，沒有 G02 commit |
| Branch | `main` |
| G02 pre-edit baseline | `docs/v4-rebuild/g02-baseline-2026-11-28.json`；2026-11-28 15:35:26 +08:00；記錄 98 個 dirty entries；baseline 不含自身 hash |
| Snapshot 前 working tree | 103 entries：71 tracked modifications、32 untracked entries |
| 本報告寫入後 | 多一個 untracked Markdown 報告；預期 104 entries：71 modified、33 untracked |
| 執行結論 | **PARTIALLY VERIFIED**；執行停止等待 Architecture Review，但技術 DoD 尚未完成 |

Git 狀態已有大量 G01 之前或與 G02 無關的 dirty work。沒有 reset、clean、覆蓋其他變更、commit 或 push。G02 baseline 只有 hash manifest，沒有保留所有檔案的 baseline copy；因此共享檔案只能準確列出 hash 變化與目前可見的 G02 function，不能從 hash 重建逐行 pre-edit 檔案內容。

### 相對 G02 baseline 的檔案變動

截至建立本報告前，對 baseline 比較是 4 個既有路徑內容 hash 有變、4 個路徑在 baseline manifest 後出現，另有本報告新文件（共 9 個路徑差異）。沒有移除路徑。`g02-baseline` 本身按設計不在自己的檔案 hash 清單內。

| 路徑 | baseline 對照 | G02 可辨認變更／歸屬界線 |
|---|---|---|
| `src/advisor/runtime.mjs` | baseline 前已有 dirty；baseline 後 hash 改變；目前 SHA-256 `a9d28a4a2dc84441f9fdac4ef576c8f7aef9217b620a0bd9e1eb5e937e433d0c` | 加 G02 tool-call item ID、`model_tool_proposed`／`tool_call_submitted` 對應及 source span 摘要；整檔同時含既有 G01/其他未提交修改，不能整檔歸為 G02 |
| `src/server.mjs` | baseline 前已有 dirty；baseline 後 hash 改變；目前 SHA-256 `02a196a9749d6e0b9bf8a017fd23d396b07127fa36ebf7d4912372f96da11c57` | 執行後讀取既有 run events 和 Store snapshot，發出 G02 reconciliation event；同檔另有其他 dirty work |
| `scripts/run-live-intake-case.mjs` | baseline 前已有 G01 runner；baseline 後 hash 改變；目前 SHA-256 `5368d91f6de7ae5d75760559c8fcc4150c249ae92604ecf80deba96a2c673b0f` | 增 `G02-MIX-01` 和 run 完成後的 manifest evaluation；不能把整個 runner 檔案當作 G02 新寫 |
| `src/advisor/intake-coverage-reconciliation.mjs` | 新增；SHA-256 `f00d663196f95c565481f20e2d61c4e9ecd6bde4408c209953590a2bd1942be0` | G02 reconciliation module |
| `test/intake-coverage-reconciliation.test.mjs` | 新增；SHA-256 `09ef890cf03d9061b00961b7cc6ab950ec5733ecbaf5b84e7d566843af470730` | 14 個 Offline/synthetic tests |
| `test/fixtures/g02-heldout-intake-manifest.json` | 新增；SHA-256 `075c1d148da6baebd45d30941c9ca042eeab566c1c6f85d96a744eacf8dc8d93` | 獨立 held-out expected items；不能作模型 context |
| `docs/v4-rebuild/24-G01-snapshot-execution-report-2026-11-28.md` | baseline 後內容改變 | G01 report 加入 G02 boundary/狀態；文件變化，非程式功能 |
| `docs/v4-rebuild/g02-baseline-2026-11-28.json` | baseline manifest 自身未 hash | 記錄 pre-edit 路徑及 hash；非功能程式 |
| `docs/v4-rebuild/25-external-architecture-review-snapshot-2026-11-28.md` | baseline 後新增 | 前一份外部審閱材料；非 G02 implementation；本報告亦不是程式修改 |

## 2. 最新系統架構

```mermaid
flowchart LR
  User[使用者] --> Canvas[public UI<br/>對話 + Canvas]
  Canvas -->|HTTP /api| Server[src/server.mjs<br/>session、consent、run lifecycle]
  Server --> Conversation[src/persistence/conversation-store.mjs<br/>messageId / transcript]
  Server --> Runtime[src/advisor/runtime.mjs<br/>LLM adapter、context、tool loop]
  Runtime --> Prompt[planning-advisor-contract.mjs<br/>顧問規則 / phase]
  Runtime --> Tools[src/platform/tool-directory.mjs<br/>allowlist + schemas]
  Runtime --> Model[chatgpt-plan / local-model adapter]
  Runtime --> Capabilities[src/platform/capabilities.mjs<br/>平台驗證及執行]
  Capabilities --> Domain[src/domain<br/>財務資料規則及確定性計算]
  Capabilities --> Store[src/persistence/local-store.mjs<br/>records / receipts / revisions]
  Store --> Disk[(本機計劃資料)]
  Conversation --> Disk
  Runtime --> G01[G01 Trace<br/>intake-observability.mjs]
  G01 --> Registry[src/advisor/run-registry.mjs<br/>短期 run event stream]
  Runtime -. G02 proposal / submission metadata .-> Reconcile[src/advisor/intake-coverage-reconciliation.mjs<br/>逐項 shadow reconciliation]
  Server -. G02 run 後 read-only Store snapshot .-> Reconcile
  Reconcile -. intake_coverage_reconciled event .-> Registry
  Registry -->|GET run events| Canvas
  Capabilities -->|Tool result / Receipt| Runtime
  Runtime -->|Advisor reply| Canvas
  Runner[scripts/run-live-intake-case.mjs] -->|合成輸入 / API| Server
  Runner -. 獨立 manifest；run 後評估 .-> Reconcile
```

**責任邊界：** Runtime 呼叫 LLM 並執行允許的 typed tools。LLM 的 tool arguments 是模型可觀察的提議；平台能力驗證並寫 Store，產生版本及回執。G01 Trace 記錄 runtime evidence，G02 Reconciliation 讀取 trace 與 Store snapshot 後發出 diagnostics。Canvas 是使用者介面；Store readback 和 Browser Canvas 必須分開驗收。G02 不新增 Canvas UI／財務 schema／database。

執行限制仍是每回合最多 10 個 tool steps；`run-registry` 在單一 server process 一次只容許一個 active run、保留 32 runs 約 5 分鐘。這些是現有 process/runtime 限制，不是 LLM provider 的全域併發上限。

## 3. 新增與修改程式：Function、Before/After、設計決策

| 檔案／Function | Before | G02 現況 | 設計理由與限制 |
|---|---|---|---|
| `intakeCoverageEnabled`（`intake-coverage-reconciliation.mjs:26`） | 無 G02 獨立 feature flag | `NORTHSTAR_INTAKE_RECONCILIATION=off` 或 `NORTHSTAR_INTAKE_TRACE=off` 時停用 coverage diagnostics | 可關閉 shadow。Offline test 驗證 event suppression；未做服務啟停或 Live A/B |
| `locateSourceSpan`（`:43`） | 無工具 item 到原訊息 span 的 linker | 對 user message 中唯一精確 excerpt 計算 `messageId`、start/end、hash spanId；0 個為 missing，多個為 ambiguous | 不把原文完整複製到正常摘要；精確 substring 對 paraphrase/不完整 excerpt 不足 |
| `describeIntakeToolItems`（`:188`） | G01 trace 只有工具參數摘要，沒有逐 item source link | 由 capability args 建 item ID、kind、field/category 等摘要及 source span；普通模式不帶 raw `sourceExcerpt`／金額 value；full synthetic 模式才可帶測試值 | 只記錄模型實際提出的 tool arguments，不能推斷 pre-submission 私有推理或完整理解 |
| `linkIntakeItemsToReceipts`（`:133`）、`rowMatchesCandidate`（`:108`） | 沒有逐 item tool-result row link | 嘗試按候選 item 與結果 row 找 Record ID；結果數等於候選數時仍有 ordinal fallback | 這是重大待修風險：不能只因 count 相同就當逐筆成功；某些匹配規則亦未驗 value/currency/cadence |
| `reconcileIntakeCoverage`（`:287`） | 沒有統一 item-level status | 合併 model proposal、submission、tool result、item receipt links、Store rows、revision、source span；產生 item statuses/counts | helper 只讀輸入物件及 snapshot，source inspection 未見財務 Store write；沒有完整 Live/Browser 證明 |
| `combineIntakeCoverageReconciliations`（`:459`） | 沒有跨 run capture lifecycle | 以 capture ID 合併 pending monthly expense 與稍後 budget row，保留 lifecycle stages | 可對 pending→正式記錄建 link；只驗 synthetic fixture |
| `evaluateIntakeCoverageManifest`（`:530`） | 沒有獨立 expected/actual 對照 | run 後以 manifest 的 span／expected semantics 評估，列 expected result、semantic match、unexpected items | Ground Truth 不注入模型。仍有只取首個 Record ID、漏 item ID 的 unexpected filtering 等覆蓋缺口 |
| `runtime.mjs` `createFrameworkModel`（`:1318`） | G01 trace 沒有把模型 tool selection 與 item/source span 對上 | 開啟 G02 時為 tool call 建 ID，寫 `model_tool_proposed`；記錄 `recognitionScope=tool_call_arguments_only`、`preSubmissionRecognitionList=unavailable` | 不應改模型 system prompt/工具可用性；Source messages 用於 diagnostic span matching，不另外注入 model request。Offline test 有此斷言 |
| `runtime.mjs` `makeAgentTools`（`:1637`） | submission/result 沒有 G02 item IDs 關聯 | 發出 `tool_call_submitted`，帶同一 call ID、item summaries、步數和 G01 sanitized argument shape | 連到現有工具流程，沒有改正常 financial capability contract；model user message 本身仍需送給 LLM 作理解 |
| `server.mjs` run handler（`:1819–1922`） | 無 run 後 coverage snapshot | 讀 conversation messages/current revision；`onResult`、`onFailure` 取得 run events 和 Store snapshot，發 `intake_coverage_reconciled`；異常時發 unavailable event | Read-after-run 的 shadow hook；沒有 G02 Browser/runtime 完整性驗證。取消是否全部經同一 failure hook 未獨立驗收 |
| `scripts/run-live-intake-case.mjs`（G02 case `:231`；manifest evaluation `:482–493`） | G01 INT-17/18 runner | 加 `G02-MIX-01`，於 run 後收集 reconciliation，才對 `coverageManifest` 做 evaluator comparison | 新 case manifest 與 case definition 同檔；model API 只拿 input/follow-ups，但物理隔離弱於獨立 fixture；marker 檢查只是在 run-context evidence |
| `test/intake-coverage-reconciliation.test.mjs` | 沒有 G02 tests | 14 個 Offline/synthetic tests；細節見第 7 節 | 沒有 G02 Provider、正式服務 Store 或 Browser 操作 |
| `test/fixtures/g02-heldout-intake-manifest.json` | 無 G02 held-out dataset | 外置兩人薪酬預期項目及來源訊息 | fixture 供 test evaluator 使用，不做模型輸入；無 live run |

沒有修改 Canvas UI、財務 Store schema、financial calculation、LLM model/effort、10-step cap 或新增財務能力。由於 baseline 是 hash-only manifest，共享 dirty 檔案無法還原成可審查的逐行 G02 diff；上表列的是相對 baseline hash 的實際路徑差異及目前可辨認的 G02 functions，不聲稱整檔皆由 G02 引入。

## 4. G02 逐項對帳的 Offline 成功例

下例來自 `saved requires linked tool receipt, Store readback, revision and source span` 定向 test helper；是 synthetic in-memory evidence，不是 Live 模型或正式財務計劃。

| 階段 | 實際 fixture 證據 | 結果 |
|---|---|---|
| 原始來源 | Message `message-mixed-1`：`本人每月收入 HKD 66,000；太太每月收入 HKD 40,000。` | 測試 item 對應本人 excerpt |
| Source span | `本人每月收入 HKD 66,000`，span `{start:0,end:18}` | unique match；`sourceMessageId=message-mixed-1` |
| Model-observable proposal | `call-fact-1:item:0`，`financial_facts.prepare_batch`；field `as_is_monthly_income_self`、HKD、monthly | default diagnostic summary 不包含 raw `value` 或完整 `sourceExcerpt` |
| Tool submission | 相同 toolCallId `call-fact-1`，一個 `facts` item | proposal/submission 可關聯 |
| Tool result / receipt | status `ok`；result row fact ID `fact-1`；item receipt link `recordIds=["fact-1"]` | Record ID 逐項連到候選 item |
| Version | `dataVersionBefore=rev-0`、`dataVersionAfter=rev-1` | snapshot 中存在 `rev-1` |
| Store reread | `planning.financialFacts` 有 `fact-1`；Store snapshot receipt `receipt-1` 的 `entityId=fact-1` | `receiptMatched=true`、`storeMatched=true`、`revisionMatched=true` |
| Reconciliation | `items[0].status=saved`；`savedCount=1`；`uniqueSavedRecordCount=1` | Offline helper test PASS |
| Canvas | G02 reconciliation 不讀 Browser/DOM；這個 test 沒開 server 或 Canvas | **NOT CHECKED**；不可把 Store snapshot 當 Canvas pass |

這例在 Offline synthetic fixture 中鏈完整至 Store snapshot；不是端到端成功案例。它沒有真實 LLM response、API server write、磁碟 reload 或 Canvas screenshot。

## 5. G02 遺漏與部分失敗例

### 5.1 Held-out 遺漏家庭成員（Offline synthetic）

`g02-heldout-intake-manifest.json` 的一則 fixture 原文同時包含本人固定月薪 HKD 58,500 和伴侶固定月薪 HKD 32,000。測試只構造本人收入已保存的 observed record：`heldout-saved-self-income`。Manifest 後置評估結果：

| 預期項目 | Observed reconciliation | 結果 |
|---|---|---|
| 本人收入 | fact 已保存，Store readback semantic match | `saved`，`semanticMatch=true` |
| 伴侶收入 | 沒有相符 proposal/submission/record | `unexplained`；原因為 `expected_source_item_has_no_matching_proposal_or_submission`；`causeDistinguishable=false` |
| Manifest | 在 run 後評估，`fixtureInjectedIntoModelContext=false` | overall `fail` |

這證明 evaluator 能指出「expected source item 沒有 observable record path」，不證明模型真的漏掉伴侶；test 沒有呼叫 LLM。`causeDistinguishable=false` 正確保留根因未知：不能分辨模型未理解、未選工具、source excerpt 沒匹配或其他前置原因。

### 5.2 部分接受與拒絕（Offline synthetic）

同一混合資料 fixture 中，第一個本人收入寫入保存為 `fact-saved`／`rev-1`；伴侶收入 tool call 回傳 `CapabilityError`，`resultStatus=invalid`、無 record IDs、`dataVersionAfter=null`。Reconciliation 得 `overallStatus=partial`、`savedCount=1`、`rejectedCount=1`，第二項 `status=rejected`。另一個 runtime error fixture 得 `rejected`／reason `runtime_error`。

這些是組裝好的 run event 和 Store snapshot，未在正式財務 Store 寫拒絕，也不是 Live LLM failure。

## 6. G01 Live 歷史與 G02 Live 結果

G02 目標原計劃最多兩次完整 Live Replay：更新版 INT-17 和 G02 新案例；不應重試 quota failure。實際情況：

| 案例 | Live 狀態 | 證據及解讀 |
|---|---|---|
| INT-17 舊版（G01 歷史） | **PASS machine evaluator；不是 G02 更新版** | 2 turns、6 runtime calls、4 tool calls；Store 有 4 facts 和 6 budgets，revision 1→2。第一版 budget tool result 沒有 6 個 budget Record IDs，receipt-to-Store 逐筆 link `PARTIAL`；沒有 Browser refresh。完整 trace 在 `g01-live-int17-2026-11-28.json` |
| 更新版 INT-17（G02 要求） | **NOT RUN** | 無 G02 run ID、Provider response、receipt/readback 或 usage；不能將舊 G01 INT-17 當成本項 pass |
| G02-MIX-01 | **NOT RUN** | 有 synthetic input/expected manifest，沒有 Live transcript/trace、Store result 或模型回覆 |

未執行原因是前置 Backend 驗證被本機環境阻擋，而且沒有可用的 North Star Portless route。`portless list` 只列出 `edu-rpg-s16-visual-review.localhost:1355`；沒有 North Star route。G02 `npm run verify` 在 loopback connect `EACCES` 終止，因此沒有證據證明 app API 能提供 Live replay 前置條件。這不是模型品質 pass/fail，也不是 quota failure；G02 本次沒有發送 Provider call，沒有為此重試。

作為參照，G01 INT-18 曾以 `gpt-6.1-terra/low` 成功完成 3 facts＋2 budgets，Store ID 與 receipt ID 清單一致，revision `rev-0001-ac3b29b9`→`rev-0002-9216d76a`，Chrome refresh 後資料仍顯示。它是 G01 歷史證據，不能填補 G02 Live gate。

## 7. Offline、Regression、Backend 與 Browser 測試

### G02 最新已執行命令

| 類別 | 實際命令 | 結果 | 解讀 |
|---|---|---|---|
| G02 Offline focused | `node --test test/intake-coverage-reconciliation.test.mjs` | **14 passed、0 failed** | test runner/helpers + synthetic snapshots；不是 server/LLM/Browser acceptance |
| Regression unit/integration | `npm test` | **331 passed、0 failed** | 目前 G02 dirty worktree 的單元／整合測試 |
| Source/typecheck | `npm run typecheck` | **PASS；110 JavaScript modules** | source/syntax checks，非 TypeScript static type proof |
| Full pipeline | `npm run verify` | **exit 1**；typecheck 與 npm test pass 後，`npm run test:e2e` 中 `test-support/portless-e2e.mjs` 連 `127.0.0.1:1457` 得 `connect EACCES` | 未抵達 `test:actuals`、`test:consent`、`test:chatgpt-plan`、`test:built`；是環境阻擋但仍是未通過的 full gate |
| Backend/E2E | `npm run test:e2e`（由 verify 執行） | **BLOCKED/FAIL，非 assertion failure** | Portless loopback 被 sandbox/環境拒絕；沒有完成完整 HTTP backend 驗收 |
| G02 Live backend | 無 G02 Live command/run artifact | **SKIPPED / NOT RUN** | 更新 INT-17、MIX-01 都沒有 API/Store trace |
| Browser | 無 G02 Browser automation或 screenshot | **SKIPPED / NOT RUN** | 沒有 refresh、edit、delete、plan reopen 證據 |

### 歷史 G01 regression（只作基線）

G01 保存的 `npm run verify` exit 0，317 passed、0 failed；E2E、Actuals、Consent、Provider wiring、Build 都通過。G01 的 Chrome Browser refresh 只在 INT-18 做過。該結果早於 G02 dirty changes，不能代表 G02 full verify 通過。

G02 執行的 stdout/stderr 沒有另存成 machine-readable artifact；上述是當次實際執行紀錄。沒有 G02 Live trace、provider response log 或 Browser evidence 可附。

## 8. 重送、改口、轉話題、Canvas 與版本衝突

以下均為 G02 focused Offline tests，不是 Browser/正式 Store操作：

| 行為 | Test / Synthetic evidence | 結果與界線 |
|---|---|---|
| 重送冪等 | `replayed duplicate tool call is visible but shares one durable record...`；兩個 call IDs 指向 `fact-current`，第二結果 `already_completed`、`deduplicated=true` | 2 個 observed items、1 unique durable ID；manifest 將 deduplicated replay 計為 1；Offline PASS |
| 改口／修正 | 同 test 以 `fact-original`=superseded、`fact-revised`=67000/saved、`rev-2`，另檢查舊寫入狀態 | 歷史與現行記錄都可見；是 synthetic Store snapshot，不是使用者真實改口流程 |
| 轉話題 | `topic-only turn has no intake assertions...`，空 run events | `no_intake_items_observed`、0 item；不當成模型理解成功 |
| Pending → 正式預算 | `pending expense maps through captureId into a later budget record across runs`：家用 HKD 10,000，capture `captureId`，之後 record `budget-household`，amountMinor `1000000`、month `2026-11`、revision `rev-budget` | combine 兩次 run 的 lifecycle，最後 1 saved item；Offline PASS |
| 部分拒寫 | 一項 saved、一項 `invalid` | 分類 `partial`，1 saved／1 rejected；Offline PASS |
| Canvas 刪除狀態 | `Canvas removal readback preserves the historical receipt...` 將 fixture Store fact status 改成 `removed` | 保存歷史 `receiptMatched=true`、record status `removed`；這是修改 in-memory snapshot，**不是 Canvas UI delete** |
| Canvas 編輯／刪除／刷新／重開 | 沒有 G02 Browser test | **NOT VERIFIED** |
| Plan reopen | G01 INT-18 曾 reload/refresh；沒有 G02 reopen test | **NOT VERIFIED（G02）** |
| Revision 缺失 | `missing tool receipt, Store row, revision, or source...` 把 `rev-missing` 從 snapshot 排除 | `unexplained`／`revision_not_found_in_store_snapshot`；這不是競態／optimistic version conflict |
| 版本衝突 | 沒有真正同時寫入／stale expected revision collision 的 G02 執行 | **NOT VERIFIED** |

## 9. Semantic Completeness 與 Execution Completeness

### Semantic Completeness

目前 G02 trace 的明確邊界為 `modelRecognitionScope="model_tool_call_arguments_only"`、`preSubmissionRecognitionList="unavailable"`。換言之，系統能觀察模型實際送出的 tool arguments；它沒有保存模型在送出工具前對整段原文的完整語義候選清單或內部思考。

因此，若 Production run 沒有獨立 Ground Truth：

- 可以報告已觀察的 source span 是否唯一找到、已提出／提交什麼工具項目。
- 不可以聲稱所有原文財務項目均被理解，也不可以把「沒有 tool call」判為理解正確或錯誤。
- **Semantic Coverage 必須 unavailable**；reconciler目前回傳 recognition scope/`preSubmissionRecognitionList`，manifest evaluator 有 `semanticUnavailableCount`，但沒有完整、獨立的 production `semanticCoverage.status=unavailable` 指標欄位。
- 獨立 manifest 可在合成驗收 run 後，比較 source expected 與 Store observed semantics；不得放進模型 Context 或正式 routing。

### Execution Completeness

對模型已 observable proposal/submission 的項目，可以檢查是否有 tool result、accepted/rejected/failure、receipt link、Record ID、revision 和 Store reread。這只能覆蓋「已進入觀察範圍的項目」；它不會自動發現沒有 proposal 的原文遺漏。工具 result row 數量與候選數相同，也不足以證明每筆配對正確。

目前 reconciliation 以各 status count/`overallStatus` 摘要結果，但沒有完成使用獨立分母的 Source Coverage、Tool Submission Coverage、Execution Coverage、Durable Coverage dashboard/report。`Canvas`也不是 reconciler 的實測層，需以 Browser evidence 獨立驗收。

## 10. Runtime Call、Provider Call、Numeric Repair、Usage 與 Latency

| 指標 | G02 本次 | G01 歷史基線／限制 |
|---|---|---|
| Runtime model calls | **0 G02 Live calls**；沒有 G02 replay | INT-17 6、INT-18 6；合計 12 |
| Provider calls / HTTP attempts | G02 沒有 Provider replay；HTTP attempt count 不適用／無 trace | G01 trace 有 6 outer runtime calls/case，但沒有逐 HTTP attempt ID；實際 provider request attempts **unavailable** |
| Numeric repair | G02 未觸發／未觀察；不能從 Offline stub 推斷 | G01 adapter 有 numeric-repair path；每 case 7 usage events 對 6 outer calls。可能有額外 provider request 是 **架構推論**，精確 repair attempt count unavailable |
| Tool calls | 0 G02 Live tool calls；Offline tests 為 synthetic event fixtures | G01 每 case 4；共 8 |
| Token usage | G02 unavailable；沒有 live provider response | G01 usage events 14；總計 855,325 input / 2,165 output tokens，事件與 outer calls 非一對一 |
| Live latency | G02 unavailable；沒有 live run | G01 INT-17 45.165s、INT-18 38.348s（server run totals） |
| Quota/cost | G02 沒有模型 call，無新增 G02 quota use 證據；帳戶剩餘配額／成本 unavailable | G01 兩個 replay 沒遇 quota error；花費與 quota consumed比例 unavailable |

Offline `npm test` 中的 synthetic model calls 不算 Provider 呼叫，也不應填入 token usage 或 live latency。G02 沒有 Live Replay，所以不能提供更新版 INT-17 或 G02-MIX-01 的模型評分。

## 11. Privacy、Shadow Mode 與 Feature Flag

### 可見證據

- `describeIntakeToolItems` 預設只輸出 item kind、tool call/item ID、來源 `messageId/span`、欄位／分類摘要；普通模式不輸出 `value` 或 raw `sourceExcerpt`。只有 full synthetic trace gate 才可帶 synthetic data。
- Runtime test 建立 synthetic text `本人每月收入 HKD 66,000。`，確認 proposed summary 的 `semantic.value` 和 `sourceExcerpt` 為 undefined；`intakeCoverageSourceMessages`、`message-runtime` 沒有額外進 model request。實際 user message 仍需提供給模型解讀；測試是確保 G02 的 diagnostic metadata 沒有額外塞入 context，不代表產品不把使用者訊息傳給模型。
- Reconciliation module 接受 event/snapshot 並回傳診斷結果，source inspection 未看到 Store write API。Server hook 位於 run result/failure 後讀 Store snapshot。
- Off-switch test 將 `NORTHSTAR_INTAKE_RECONCILIATION=off`，確認 coverage-specific `model_tool_proposed`／`intake_coverage_reconciled` events 不存在，原有 `run_context` event 仍存在。`intakeCoverageEnabled` 同時識別 `NORTHSTAR_INTAKE_TRACE=off`。
- Held-out test 驗 `fixtureInjectedIntoModelContext=false`、`fixtureAppliedAfterRun=true`，並確保 fixture marker 不在 reconciliation output。

### 尚未證明

- 尚未掃描每一種 G02 serialized event、run event stream、server error/unavailable event，確認沒有原文或敏感金額；privacy 狀態 **PARTIALLY VERIFIED**。
- 沒有 service-level A/B 證明關閉 feature flag 後正常回覆及財務寫入逐位元等價。
- 沒有 Live provider/browser evidence 證明 Shadow Mode 對所有 run 不造成副作用。
- G02-MIX-01 的 expected manifest 與 case 定義同在 runner 檔內；目前模型呼叫只傳 user input/follow-ups，evaluator 在 run 後才讀 manifest，但結構隔離弱於外置 held-out fixture。

## 12. Definition of Done、技術債、阻斷與 Rollback

| G02 完成條件 | 狀態 | 證據／缺口 |
|---|---|---|
| Reconciliation 僅 Shadow/read-only，不改財務 Store 或顧問回覆 | **PARTIALLY VERIFIED** | helper source inspection 無寫入；Offline flag tests 通過；沒有 service/live A/B |
| 每項以 Message ID/span→proposal→submission→receipt→Record ID/version→Store reread 對帳 | **PARTIALLY VERIFIED** | Offline happy path full chain；Live/Canvas 無；錯 ID/fallback mapping 還有已知風險 |
| 分 `saved/pending/rejected/unexplained`，部分成功不冒充整輪成功 | **PASS（Offline synthetic）** | pending、rejected、partial、missing evidence fixtures；Live 未驗 |
| 多人、一對多、共同幣別、年度預算、unknown purpose、pending→正式 record | **PARTIALLY VERIFIED** | 多人／一對多、共同 HKD、年度預算、pending→budget 有 fixtures；真實未知用途和 Live 新案例未驗 |
| Manifest 獨立、不進模型 Context/routing | **PARTIALLY VERIFIED** | held-out JSON test marker/post-run assertions；MIX-01 manifest 同 runner case 檔，無 Live request log |
| Source/Submission/Execution/Durable coverage 分開 | **INCOMPLETE** | 個別分母／production summary 沒建立；Semantic Coverage production unavailable |
| one-to-many、重複、部分拒寫、錯誤 Record ID 映射 | **PARTIALLY VERIFIED** | 多人、duplicate、partial rejection 測試；錯誤 ID mapping 反例未完整；當前 ordinal fallback 風險 |
| 重送、改口、轉題及 plan reopen | **PARTIALLY VERIFIED** | 重送／改口／轉題 synthetic tests；G02 plan reopen NOT VERIFIED |
| Canvas edit/delete/refresh/reopen | **NOT VERIFIED** | 只有 in-memory removed status fixture；沒有 Browser 操作 |
| 版本衝突 | **NOT VERIFIED** | revision missing test 不是 stale-version collision |
| G02 event 無原文／敏感數字外洩 | **PARTIALLY VERIFIED** | default summary/privacy unit evidence；未掃完整 event stream |
| G02 off switch 不影響正常行為 | **PARTIALLY VERIFIED** | Runtime Offline event suppression；無 service/live A/B |
| Full `npm run verify` | **BLOCKED / NOT PASS** | loopback `EACCES 127.0.0.1:1457`；verify 後段 gates 未執行 |
| updated INT-17 + G02 case Live | **NOT RUN** | 沒有 G02 provider calls/trace |
| Browser refresh/edit/delete | **NOT RUN** | 沒有 G02 Browser evidence |
| 回退實際演練 | **NOT VERIFIED** | 有 flag off 路徑測試；無 code rollback rehearsal |

### 主要技術債與可能根因（Source inspection，非實際資料錯配證據）

1. `linkIntakeItemsToReceipts` 在語意 match 失敗後，只要 result row count 與候選 count 相同仍採 ordinal mapping。這違反不能以數量相同當逐項保存證據的要求，需先修設計再驗收。
2. 現有 `rowMatchesCandidate` 對 financial facts 主要按 field/subject/item link；monthly budgets 按 category/custom label。這些匹配不一定比較 value/amount、currency、cadence、payer/owner、purpose。Record ID 正確也不能單獨證明語義一致。
3. `persistedReceiptExists` 以 receipt entity/record/fact ID 是否存在為主；`revisionExists` 檢查 revision 是否在 snapshot 中，未證明該 receipt 屬於該 revision。同一類或同一 revision 的錯誤 row 可能需更嚴格匹配。
4. Manifest evaluator 對 persisted semantics 只取第一個 record ID；`unexpectedActualItems` 只收有 itemId 的 items，可能漏列無 itemId 的額外項目。
5. Reconciliation status 對已觀察 proposal/submission 有用；沒有獨立 source-ground-truth 時，不可宣稱 semantic completeness。`no_intake_items_observed` 不是 pass。
6. Canvas/reopen 沒有與 G02 Store snapshot 分離的自動化 evidence；`Canvas removal` test 名稱容易令人誤以為操作過 UI，實際只改 in-memory Store fixture。

這些是 source-level risks，並非本次 Live 觀察到的財務資料錯配或遺失。報告不把風險推論寫成已發生事故。

### 阻斷與 Rollback

- **Full regression blocker：** 本次 `npm run verify` 在 Portless loopback connect `127.0.0.1:1457` 收到 `EACCES`。當次 `portless list` 沒有 North Star route；未啟動或停止任何未知 process。環境阻擋不會將未跑的 gates 算成 pass。
- **Live/Browser blocker：** 沒有確認可用的 North Star service route/API，且 Backend gate 未過；因此未做 Live replay 或 UI write/delete。G02 不是因 quota failure 終止，沒有 quota retry。
- **Rollback plan：** 暫時停用可設 `NORTHSTAR_INTAKE_RECONCILIATION=off`；需關閉 trace 時另設 `NORTHSTAR_INTAKE_TRACE=off`。永久回退要按 G02 baseline 精確移除 `runtime.mjs`、`server.mjs`、runner 的 G02-only hunks，刪除 reconciliation module/test/fixture；不得整檔還原共享 dirty files。Off flag 的 Offline 行為通過，完整 rollback 未演練。
- **資料兼容：** G02 沒有財務 schema migration、database 或 Store write；沒有需逆向的資料遷移。計劃重開／歷史檔兼容仍未經 G02 驗收。

## 13. 建議下一個 Goal（未開始）

不建議立即開始 G03。先由 Architecture Review 決定 G02 reconciliation 的設計是否可接受，尤其要處理 ordinal fallback、semantic field comparison、receipt-to-revision relationship、missing item IDs、Coverage metrics 和 Canvas evidence。

若 G02 經評審接受或有明確修正路線，下一個候選 Goal 可為：

> **G03 — Intake Semantic Completeness & Advisor Guidance Evaluation**：以獨立合成 Ground Truth 和 human blind review 評估模型是否完整理解財務敘述、何時追問、何時保存或 pending，並獨立評估回覆品質。

**原因：** G01 已有 runtime trace，G02 Offline 對帳可列出執行層 evidence；真正的 Production Semantic Coverage 仍不可由 tool events 推斷。若未先封閉／接受 G02 的 item-level/durable coverage 風險，G03 的模型分數會把漏理解和寫入問題混在一起。

**依賴：** Architecture Reviewer 接受 G02 boundary；G02 mapping/off-switch/privacy regression 有清楚 pass/fail；可用的本機 Portless/backend/browser 驗收環境；獨立 held-out dataset；沿用既定 model/effort 並按配額限制設計 replay。

**候選驗收：**

1. 以獨立 holdout 覆蓋多人、共同幣別、收入與資產、年度/月度預算、未知用途、改口、部分欄位模糊、轉題；Ground Truth 不進模型 context。
2. 分開計算 Source/Semantic、Tool Submission、Execution、Durable coverage；無 ground truth 的 production semantic metric 顯示 unavailable。
3. 至少一輪盲評模型對完整理解、追問精準度、回覆自然度；machine assertions 不代替人評。
4. 每個 run 可依 source item/receipt/Store ID/revision 追溯，未保存或部分拒絕不宣稱成功；Canvas 與 Store readback 分開。
5. Full regression、必要 Live、Browser 和 privacy gates 均有保存的命令輸出及 trace artifact；如任何 gate 未執行，總狀態維持 PARTIALLY VERIFIED。

本節只是候選，不代表建立或開始 G03。現階段等待 Architecture Review。

## 14. 主要 Source、Function、Test、Artifact 與 Commit Reference

| Reference | 評審用途 |
|---|---|
| Commit `8047f2f016800dc1f62c06da82411a93e94ca6b7` | G02 baseline HEAD 與目前 HEAD；同一 commit，改動未 commit |
| `docs/v4-rebuild/g02-baseline-2026-11-28.json` | 98 個 pre-edit dirty paths 的 status/hash manifest；不含自身 hash，不是 file content archive |
| `src/advisor/intake-coverage-reconciliation.mjs` | `intakeCoverageEnabled`、`locateSourceSpan`、`describeIntakeToolItems`、`linkIntakeItemsToReceipts`、`reconcileIntakeCoverage`、`combineIntakeCoverageReconciliations`、`evaluateIntakeCoverageManifest` |
| `src/advisor/runtime.mjs` | `createFrameworkModel`、`makeAgentTools`、G02 `model_tool_proposed`／`tool_call_submitted` events；每回合 10-step cap 保留 |
| `src/server.mjs` | post-result/failure `publishCoverageReconciliation` hook；Store snapshot reread及 `intake_coverage_reconciled` event |
| `scripts/run-live-intake-case.mjs` | G01 INT-17/18 runner 與 G02-MIX-01；manifest run-after evaluation |
| `test/intake-coverage-reconciliation.test.mjs` | 14 個 G02 Offline tests；success、pending、rejected、unexplained、manifest、duplicate、correction、off switch |
| `test/fixtures/g02-heldout-intake-manifest.json` | 本人／伴侶薪酬 omission test 的獨立 expected source/semantic items |
| `docs/v4-rebuild/g01-live-int17-2026-11-28.json` | G01 舊 INT-17；非 G02 更新 replay |
| `docs/v4-rebuild/g01-live-int18-2026-11-28.json` | G01 INT-18 store/browser positive evidence；非 G02 browser acceptance |
| `docs/v4-rebuild/24-G01-snapshot-execution-report-2026-11-28.md` | G01 scope、歷史驗收結果及 G02 baseline 前後界線 |
| `package.json` | `npm run verify` 順序：typecheck → tests → e2e → actuals → consent → ChatGPT plan → built |

---

**最終判定：** G02 已停止執行並交 Architecture Review，但技術驗收為 **PARTIALLY VERIFIED**。Offline 對帳、部分回歸與 flag 測試有通過證據；Full verify 受 loopback `EACCES` 阻擋；updated INT-17、G02-MIX-01 Live replay，以及 G02 Canvas refresh/edit/delete/reopen 都未執行。G02 對帳亦有 ordinal fallback、semantic equality、receipt/revision matching 和 coverage metric 缺口。不可宣稱 G02 COMPLETE；在外部評審前不開始 G03。
