# North Star V4 — G02-R1 External Review Snapshot & Execution Report

**用途：** 自包含交接，供外部 AI Architecture Reviewer 獨立評審；不需 Repository 或過往 Codex 對話。  
**Snapshot：** 2026-11-28 18:54（Asia/Hong_Kong）。  
**Goal ID：** G02-R1 — 修正 G02 Coverage Reconciliation 的逐筆對帳準確性及驗收。  
**行政狀態：** G02-R1 工作已停止，等待外部 Architecture Review。  
**技術完成狀態：** **PARTIALLY VERIFIED**。Offline source/matching 修正和回歸有通過證據；更新後的 Full Backend、Live、Browser gates 未執行，不可宣稱 COMPLETE。  
**G03：** 未開始。  
**範圍限制：** 本次只更新文件；不修改程式，不啟動服務或 Live replay，不做資料寫入、commit 或 push。

## 執行摘要

G02-R1 保留 G02 的架構邊界：LLM 負責語意理解及提出 tool arguments；平台負責驗證、版本、冪等及持久化；Store 是財務資料唯一真實來源。Reconciliation 是 read-only Shadow Mode，不寫 Store、不改正常工具執行或顧問回覆。

R1 工作樹移除了按筆數相等採序號配對的 fallback；只有唯一語意匹配才建立 item-to-result link；以 per-run HMAC proof 綁定 tool call、item、capability、record ID、receipt ID、revision、source span 和 semantic digest；要求 tool-result record-ID 集合與逐項連結一致；讀回 Store 後再驗語意欄位、receipt entity/type/command、operation revision membership 及 origin revision。Manifest 現在逐一檢查 record IDs，無 itemId 的實際項目會列為 unexpected。沒有獨立 Ground Truth 的 Production Source/Semantic Coverage 必須為 unavailable。

本次可核實的 Offline 證據：`node --test test/intake-coverage-reconciliation.test.mjs` **20 passed / 0 failed**；`npm test` **337 passed / 0 failed**；`npm run typecheck` **110 JavaScript modules 通過**。這些不代表 API、真實磁碟 Store、Canvas 或 Live model 通過。R1 修改後沒有執行 `npm run verify`。較早的 G02 verify 曾在 `127.0.0.1:1457` 因 `connect EACCES` 退出；那是 R1 前的結果。

Portless 現況沒有 North Star route；目前只列出 `edu-rpg-s16-visual-review.localhost:1355`。對 `http://northstar-v4.localhost:1377/` 的直接 HTTP request 回報主機無法識別。故不能聲稱 Portless EACCES 已解決；現階段是在 DNS/route 層無法到達 North Star，再加上 R1 後的 Backend gate 未執行。G02-MIX-01、更新版 INT-17、Browser refresh/edit/delete/reopen 均 **NOT RUN**。

## 證據標記

- **[本次 Repository 狀態]**：2026-11-28 18:54 執行的 git/head/hash/Portless/DNS 檢查。
- **[本次 Offline 實測]**：本會話前段已執行的 R1 focused test、`npm test`、`npm run typecheck`；本報告編寫時沒有重跑。
- **[G02 前次執行]**：2026-11-28 G02 original snapshot 中記錄的 14 個 focused tests、331 個 regression tests、舊 `npm run verify` 結果；早於 R1 edits。
- **[Synthetic]**：人工組合的 model arguments/run events/receipt/Store snapshot；不代表 Live model、HTTP handler、LocalStore reload 或 Canvas UI。
- **[歷史 G01]**：`g01-live-int17/18` JSON 與 G01 報告中的 Live/Browser 記錄；不算 G02/R1 gate。
- **[Source inspection]**：現有 working-tree 程式碼檢查，不證明服務正在載入該版本。
- **[推論]**：根據 source 或既有 trace 推導，會明確標示，不能當直接實測。
- **[NOT VERIFIED]**：無足夠實際證據。

## 1. Goal、日期、Commit、Dirty Worktree、R1 範圍

### Goal 與不變條件

目標是令已觀察到的 intake item 只有在 item → tool call → receipt → Store record → revision → durable readback 關係成立時才可標 `saved`。歧義、缺 evidence、語意不匹配或版本關係不明必須 fail closed，標成 `pending`、`rejected` 或 `unexplained`。不可用結果筆數相等當逐筆保存證明。

維持模型設定 `gpt-6.1-terra/low`、每回合 10 個工具步驟、既有 advisor/tool 行為及 Store schema。R1 不新增 Agent、DB、LLM call、自然語言特例、財務工具或財務功能；不改正常顧問回覆，不允許 reconciliation 寫 Store。

### Git baseline / current snapshot

| 欄位 | 實際值 |
|---|---|
| G02-R1 起始 Commit | `8047f2f016800dc1f62c06da82411a93e94ca6b7` |
| G02-R1 目前 Commit | `8047f2f016800dc1f62c06da82411a93e94ca6b7`；沒有新 commit |
| Branch | `main` |
| G02 pre-edit baseline | `docs/v4-rebuild/g02-baseline-2026-11-28.json`，記錄 98 dirty entries；captured `2026-11-28 15:35:26 +08:00` |
| 本次 Snapshot working tree | 106 entries：71 modified、35 untracked、0 deleted；計數使用 `git status --porcelain=v1 -uall`，包含每個 untracked file |
| baseline hash 差異 | 相對 98 個 baseline file entries：4 個既有路徑 hash 改變、0 個 baseline path 消失、8 個新路徑：`src/advisor/intake-coverage-reconciliation.mjs`、`test/intake-coverage-reconciliation.test.mjs`、`test/fixtures/g02-heldout-intake-manifest.json`、`docs/v4-rebuild/g02-baseline-2026-11-28.json`、`docs/v4-rebuild/25-*`、`26-*`、`27-*`、`28-*` |

Working tree 原本已有大量 G01／產品相關 dirty edits。沒有 reset、clean、整檔還原、commit 或 push。Baseline 只含 status/hash，沒有舊版檔案內容，所以不能據此重建共享 dirty 檔案的逐行 Before diff。所有下述 R1 變更只歸屬明確的 code hunks/functions，不將整檔 dirty 變更都歸為 R1。

### G02-R1 專屬可辨認的 working-tree 變更

| Path | R1 變更 | Snapshot SHA-256 / 狀態 |
|---|---|---|
| `src/advisor/intake-coverage-reconciliation.mjs` | Fail-closed candidate matching、receipt/revision proof、manifest all-ID evaluation、coverage fields | `a766cba73e0f38e2f1caed221b32dafdff1dccc0526a285b6198aadab365701d`；untracked |
| `src/advisor/runtime.mjs` | Runtime tool events 上附 per-item links；proof key 不進 model request/capability context | `553681d56d5b2f715c9734d69a7b87856145baeeac6b85636dcdcfc5688c2f45`；tracked dirty file 同時含其他變更 |
| `src/server.mjs` | Run-scoped ephemeral proof key；run 結束/失敗後 read-only reconciliation | `7f74d24ee5992e76a7e7d9eb5c503a1d36f6555cd8056693aa2d499e6f166e17`；tracked dirty file同時含其他變更 |
| `test/intake-coverage-reconciliation.test.mjs` | 20 個 Offline/synthetic tests，涵蓋 mismatch、receipt、revision、manifest、lineage、shadow flag | `037f8fb2743a9175521a07073144b068a525a2f7d485f2d84432485c7547a37e`；untracked |
| `test/fixtures/g02-heldout-intake-manifest.json` | 模型以外的 synthetic expected source/semantic manifest | `075c1d148da6baebd45d30941c9ca042eeab566c1c6f85d96a744eacf8dc8d93`；untracked |
| `scripts/run-live-intake-case.mjs` | G02 case `G02-MIX-01` 和 post-run evaluator 是 G02 既有工作；R1 沒新增 Live 結果 | dirty/untracked；非 R1 Live evidence |

本次 report-only turn 沒有改上述程式檔。R1 的 code hunks 仍未 commit，也未由 Browser 或 Live provider 驗證。

## 2. 最新實際架構與模組責任

```mermaid
flowchart LR
  User[使用者] --> Canvas[public UI：對話 + Canvas]
  Canvas -->|HTTP /api| Server[src/server.mjs<br/>session、consent、background run]
  Server --> Conversation[src/persistence/conversation-store.mjs<br/>message IDs / transcript]
  Server --> Runtime[src/advisor/runtime.mjs<br/>LLM orchestration / tool loop]
  Runtime --> Model[ChatGPT plan / local model adapter]
  Runtime --> ToolDirectory[src/platform/tool-directory.mjs<br/>tool allowlist + schemas]
  ToolDirectory --> Capabilities[src/platform/capabilities.mjs<br/>驗證及平台命令]
  Capabilities --> Domain[src/domain<br/>財務型別與 deterministic calculations]
  Capabilities --> Store[src/persistence/local-store.mjs<br/>records + receipts + revisions]
  Store --> Disk[(本機計劃資料)]
  Conversation --> Disk
  Runtime --> G01[G01 Trace<br/>intake-observability.mjs]
  G01 --> Registry[src/advisor/run-registry.mjs<br/>process 內短期 event stream]
  Runtime -. proposal / submission / signed item links .-> G02[G02 Reconciliation<br/>intake-coverage-reconciliation.mjs]
  Server -. run 後唯讀 Store snapshot .-> G02
  G02 -. intake_coverage_reconciled .-> Registry
  Registry -->|run events| Canvas
  Capabilities -->|Tool Result / Receipt| Runtime
  Runtime -->|advisor response| Canvas
  Runner[scripts/run-live-intake-case.mjs] -->|合成輸入 / API| Server
  Runner -. manifest 僅 run 後提供 evaluator .-> G02
```

### 主要責任

| 模組 | 責任 | R1 邊界 |
|---|---|---|
| `public/` Canvas | 顯示對話、資料卡及畫布操作 | G02/R1 沒有 Browser refresh/edit/delete/reopen 實測 |
| `src/server.mjs` | 本機 API/session/run lifecycle，載入 conversation/Store，發診斷事件 | 執行結束後讀 snapshot；shadow 不寫財務資料 |
| `src/advisor/runtime.mjs` | 模型呼叫、tool selection/schema validation、工具迴圈，保留 10-step cap | 生成 proposal/submission events；不把 proof key/source diagnostic metadata 放入 model request |
| `src/advisor/intake-observability.mjs` | G01 sanitized runtime/model/tool trace | 提供 G02 對帳的觀察資料，不是 Ground Truth |
| `src/advisor/intake-coverage-reconciliation.mjs` | Source span、item↔result link、receipt/revision/readback reconciliation、coverage/manifest | read-only；`saved` fail closed |
| `src/platform/` | allowlist、能力授權、輸入驗證及平台工具執行 | Store 寫入仍由平台能力負責，G02 不增加 tool |
| `src/domain/` | 財務型別、規則、版本化 deterministic calculations | LLM 不計算 authoritative financial output |
| `src/persistence/local-store.mjs` | 唯一持久財務 Store、receipts、revisions | G02-R1 沒有 schema migration 或 Store write |
| `src/advisor/run-registry.mjs` | process 內短期事件流 | 不是永久 audit DB；reopen/replay retention 未由 R1 驗證 |
| `scripts/run-live-intake-case.mjs` | synthetic/live case runner、run 後 manifest evaluation | G02-MIX-01 有定義，沒有 R1 live run |

每回合最多 10 個 tool steps 保留。G02 及 R1 不新增 Agent、DB、Store schema、LLM 呼叫或財務功能。

## 3. 核心修正 Before / After、方法及替代方案

### `linkIntakeItemsToReceipts`

| | Before | R1 working-tree After |
|---|---|---|
| Candidate → result row | 嘗試按語意配對；如果匹配不足但候選筆數等於結果列筆數，仍可能按 ordinal 對應 | 移除 count-equal ordinal fallback；只有候選與 result row 形成唯一一對一語意匹配才給 record ID，歧義則無 link |
| Evidence | Record ID/count 相符容易被當成功 | Link 產生 per-run HMAC proof，綁 `toolCallId`、`itemId`、`capabilityId`、`recordIds`、`receiptIds`、`revisionId`、source message/span、semantic keys/digest |
| Data exposure | 需要避免把原文和金額寫進普通 diagnostics | Proof 是 HMAC digest；普通事件不帶 raw amount/source excerpt；key 不入 model request，也從 platform capability context 移除 |
| 限制 | False positive risk | Tool result row schema 未暴露欄位只能留待 Store readback；per-run key 不持久化，不能跨 process 驗證 |

**替代方案：** 最佳長期方案是在平台能力回執本身寫入 durable `sourceItemId` / operation ID，receipt 直接指向 operation revision，讓 item→receipt→record 關係由平台回傳，不靠語意反推。此方案需要改 tool/store contract/schema，超出 R1「不新增資料庫/財務功能/Schema」限制，故未做。R1 的逐筆語意 match + HMAC + Store readback 是對現有 contract 的 fail-closed 補強，不是永久的 schema-level lineage。

### `rowMatchesCandidate`

R1 改為比較候選實際提供且該 record type 適用的欄位；候選沒有提供的欄位不假定相等。Financial facts 核對實際具備的 field/value/unit/currency/cadence/owner/payer/subject/temporal/purpose 等欄位；balance observations 核對 financial item/amountMinor/currency/date 及已提供的 owner/payer/precision/certainty；monthly budget 以結果列可見的 category/amount/currency/month 唯一定位，再以 Store readback 檢查候選提供的 flow/type/custom label 等欄位。Pending expense 從 source excerpt 解析 amount/currency，模糊或多個值不可被唯一解析即不建立 link。

同類別多筆仍會按有區分力的欄位配對；多人同金額時需由 field/owner/source 等可觀察欄位區分。若多筆候選在所有可用欄位相同，R1 不會憑序號猜誰是誰，而會 unresolved。

**替代方案：** 一律只比 Record ID/count 非語意；已拒絕，因同數量不能排除交換。新增每個 capability 的硬編碼自然語言規則可增加匹配率；已拒絕，會引入 R1 不允許的語意特例，也可能把未知值默認成相等。

### Receipt / Revision Matching

Before：receipt/record/revision 存在就可能被當成關聯。After：檢查 receipt entity type、entity ID、command、item link 中 receipt ID；operation revision 必須含目標 record；並要求唯一 origin revision 的 command/record membership 與 receipt 相符，receipt commit time 與 revision time 在 5 秒內。只有 Store row 讀回所有 semantic proof 欄位並通過 HMAC digest，才可認 `storeMatched`。

**替代方案：** 只要 receipt 或 revision ID 存在就算成功；R1 拒絕。持久 receipt 若能直接存 revision ID / operation ID 會更可靠，但需要改 schema；目前 5 秒時間窗仍是 heuristic，快速連續寫入或時間精度差會 fail closed 或產生歧義，未 Live 驗證。

### Manifest Evaluator

Before：可能只看第一個 Record ID，漏掉缺 itemId 的 unexpected item，且未分開獨立 source 分母。After：檢查所有 record IDs；任何 ID 缺 Store row 都不算 semantic match；無 itemId item 不參與 expected match，並列入 unexpected；無 Ground Truth 的一般 Production Reconciliation 把 Source Coverage 設 `unavailable`。

**未解問題：** manifest evaluator 的 stage coverage 並非完全獨立。它先用 source span 找候選，再以持久 Store semantic match 才選定 `actualIndex`；之後 `source`、`submission`、`execution` coverage 的 numerator 都以已選定結果為基礎。因此 source metric 不純粹代表「有沒有看到 source span」，提交／執行失敗也可能因未選定而一併落在零。應把 expected item 到 proposal/source 的 mapping 與 Store semantic scoring 拆開，否則外部指標會把語意 mismatch 與前置提取/提交缺失混在一起。此為 source inspection 發現，沒有為了修而新增 post-scope 特例。

## 4. 成功 Synthetic Reconciliation 案例

以下全是 test fixtures，不是 Live model/Store。`Store readback` 指傳入 evaluator 的 synthetic snapshot，不是磁碟 reload。

### S1 — 本人月薪完整鏈

| 欄位 | Expected | Actual / 證據 |
|---|---|---|
| Source / Span | 本人月薪 HKD 66,000 應對本人收入欄位 | `message-mixed-1`：`本人每月收入 HKD 66,000；太太每月收入 HKD 40,000。`；span `[0,17)` 唯一 match |
| Tool Call | `financial_facts.prepare_batch` 一個 item | `call-fact-1` / `call-fact-1:item:0` |
| Receipt | 應指向本人收入 record | `receipt-1`, type `financial_fact`, entity `fact-1`, command `confirm-financial-fact-batch` |
| Record ID | 應唯一對應該項收入 | `fact-1`; Tool Result summary 的 `factId:[fact-1]` |
| Revision | operation revision 須包含該 Record | `rev-1`；`financialFactIds` 包含 `fact-1`；synthetic origin timestamp 相符 |
| Store Readback | amount/value/currency/cadence/owner 等已提供欄位完全匹配 | `planning.financialFacts` 有 `fact-1`，value `66000`, unit `currency_amount`, HKD, monthly |
| Expected / Actual | Expected 保存成功；Actual 應為 saved | Actual `linkAuthenticated=true`, `receiptMatched=true`, `revisionMatched=true`, `storeMatched=true` |
| 最終 Status | `saved` | **`saved`**，savedCount=1、uniqueSavedRecordCount=1 |
| Canvas / reload | 應另外驗畫面與重開 | 沒有 Browser/磁碟 reload；**NOT VERIFIED** |

### S2 — Pending 家用轉為月度預算

| Stage / 欄位 | Expected | Actual / 證據 |
|---|---|---|
| Source / Span | 「每月家用 HKD 10,000」記為同一 source item | `message-mixed-2`, span `[0,15)`；兩次 synthetic run 都指向同一 excerpt |
| Capture Tool Call | 先保留未分類項目 | `cashflow.capture_pending_expenses`, call `call-capture`, item `call-capture:item:0` |
| Capture result | Pending，不可當正式預算 | capture ID `capture-household`；Store pending capture 有 label/amountMinor=`1000000`/HKD/status pending；沒有 formal receipt/revision，所以仍為 `pending` |
| Budget Tool Call | 後續將 capture 轉成家用預算 | `cashflow.record_monthly_budget_batch`, call `call-budget`, item `call-budget:item:0`, `captureId=capture-household` |
| Budget Receipt / Record | receipt 唯一指向正式 budget record | `budget-receipt` → `budget-household`, type `monthly_cashflow_record`, command `record-monthly-cashflow-batch` |
| Revision | budget operation revision 包含 record | `rev-budget`, `cashflowRecordIds=[budget-household]`; origin command/time 相符 |
| Store Readback | capture resolved 到這筆 budget；金額/分類/幣別/月份相符 | capture `resolvedRecordIds=[budget-household]`; budget row category household, amountMinor `1000000`, HKD, month `2026-11` |
| Expected / Actual | 兩個 lifecycle stages 合併成一筆 saved budget | `combineIntakeCoverageReconciliations` 要求 resolved IDs 和 later durable links 相符；combined itemCount=1 |
| 最終 Status | 由 pending 轉 saved，保留 lifecycle | **`saved`**；synthetic PASS；沒有真 Store write/API replay |

### S3 — 同類別多筆預算反序配對（mapping success，不是完整 Store save）

| 欄位 | Expected | Actual |
|---|---|---|
| Source / Span | 每月交通 HKD 1,000 與 HKD 2,000 是兩項 | 同一 synthetic user message，兩個唯一 source excerpts |
| Tool Call | 一個 batch、兩個 item | `cashflow.record_monthly_budget_batch`, `call-budget-same-category` |
| Result rows | 刻意以 2,000、1,000 次序返回 | `budget-2000`, `budget-1000`；各自 receipt ID 在 test envelope |
| Record ID mapping | 項目 1,000→budget-1000；2,000→budget-2000 | links 為 `[[budget-1000],[budget-2000]]`，各自 `linkStatus=matched` |
| Revision / Store Readback | 要據實驗證 | 此 mapping-only test 沒有 revision/Store snapshot readback |
| 最終 Status | 只評 mapping，不得宣稱 saved | **兩個 item links matched；end-to-end saved NOT TESTED** |

## 5. 失敗 / 錯配 Synthetic 案例

### F1 — 相同筆數但金額或人物錯配

| 欄位 | Expected | Actual / 證據 |
|---|---|---|
| Source / Span | 本人 HKD 66,000 或伴侶 HKD 40,000 要匹配相同語意 | test candidates 有唯一 source span；一個反例 result value 改成 `66001`，另一反例 owner candidate=`partner`、row=`self` |
| Tool Call | 每個例子 1 candidate、1 result row | 直接呼叫 `linkIntakeItemsToReceipts`; count 在兩側同為 1 |
| Receipt | 若有也不能救語意錯誤 | fixture 給 row receipt，但 candidate 無唯一 semantic row link |
| Record ID | 不可由 ordinal 填補 | Link 的 `recordIds=[]`; `linkStatus` 非 `matched` |
| Revision / Store Readback | 不應視作此 candidate 的 durable proof | 沒有可信的 item→record link；本 direct-link test 不構造為該 item 的 durable Store record |
| Expected / Actual | Expected fail closed；不得 saved | Actual link unavailable、無 record link |
| 最終 Status | full reconcile 要保留為 unresolved | link-stage 實測為 **`unavailable`**；若送入完整 reconciliation，應為 `unexplained`，但該 exact mismatch helper 沒有另跑全套 event fixture，故這個最終分類是預期行為而非該 test 的直接 assertion |

### F2 — Result Record ID 與 item proof 不一致

| 欄位 | Expected | Actual / 證據 |
|---|---|---|
| Source / Span | 本人收入 excerpt 唯一對應 `message-mixed-1 [0,17)` | source span matched |
| Tool Call | `call-fact-1`，`financial_facts.prepare_batch` | item proof/semantic link 說 `fact-1` |
| Receipt | fixture receipt `receipt-1` 指向 `fact-1` | receipt entity/type/command 本身有效 |
| Result Record ID | Tool Result summary 必須與 item links 一致 | result summary 故意改為 `fact-other`，但 item link 仍是 `fact-1` |
| Revision | fixture `rev-1` 含 `fact-1` | revision 存在且含 item proof record；但 result IDs set 不同 |
| Store Readback | fixture 有 `fact-1` 和 `receipt-1` | 存在但不會令錯誤 result ID link 變成正確 |
| Expected / Actual | Expected reject false positive | `resultRecordIdsMatched=false`; link 不 authenticated；reconciler 不採用 record IDs |
| 最終 Status | 不可 saved | **`unexplained`** |

### F3 — Receipt 存在但指到另一 Record

| 欄位 | Expected | Actual / 證據 |
|---|---|---|
| Source / Span | `本人每月收入 HKD 66,000`, message `message-mixed-1` | span matched |
| Tool Call | `financial_facts.prepare_batch`, call `call-fact-1` | result ID `fact-1`，item semantic proof 可通過 |
| Receipt | 必須同時 entity type/ID/command 匹配 | linked `receipt-1` 存在，但 Store receipt 的 `entityId` 被改為 `fact-other` |
| Record ID | `fact-1` | Store snapshot 有 `fact-1` |
| Revision | `rev-1` 包含 `fact-1` | operation revision membership 可通過 |
| Store Readback | row 有，receipt relationship 不成立 | row 存在；receipt 對錯 entity |
| Expected / Actual | Expected不得由 receipt存在性冒充保存 | `receiptMatched=false` |
| 最終 Status | unexplained | **`unexplained`** |

### F4 — Stale revision conflict

| 欄位 | Expected | Actual / 證據 |
|---|---|---|
| Source / Span | 本人收入候選 | `message-mixed-1` source span matched |
| Tool Call | `financial_facts.prepare_batch`, call `call-stale` | platform result synthetic `conflict` |
| Receipt / Record ID | 不應有成功 receipt/ID | none；result recordIds empty |
| Revision | 不得推定 operation revision | `dataVersionBefore=rev-old`, `dataVersionAfter=null`; no operation revision |
| Store Readback | 原 snapshot 無該新寫入 | unchanged base snapshot |
| Expected / Actual | Expected拒絕 stale write | status rejected, unresolved reason `conflict` |
| 最終 Status | rejected，不是 saved | **`rejected`**；這是 synthetic result fixture，沒有實際併發 Store write race |

## 6. Coverage 定義、分母及目前可聲稱的數字

### Production reconciliation 的指標

| 指標 | 目前計算方式 | 分母 | 證據／限制 |
|---|---|---|---|
| Source / Semantic | 沒有獨立 source Ground Truth 時固定 `unavailable`，不將 observed proposals 當完整原文分母 | 無；回報 null numerator/denominator + reason | Production 不可聲稱 semantic completeness |
| Submission | 將 model proposals 以 item ID 對 tool submission；只把唯一對應算 numerator | 所觀察到的 proposal items | 表示模型已提議的項目有多少提交，不表示原文全部被理解 |
| Execution | 對 submissions 查每個 call ID 是否恰有一個 result 或 failure event | submitted items | call-level result 對該 call 的全部 items；不代表所有原文項目有被提出 |
| Durable | 對有成功 tool result 的 items 查 Store match；非 pending item 另須 receipt + revision match；pending capture 可以有 durable capture row 但仍維持 pending status | 有成功 result、非 error 的 observed items | `saved` 還要求 source/link/proof conditions；pending capture 不會當 budget/actual 算入財務計算 |

對 S1 單 item synthetic success，Source=`unavailable`（無獨立 GT），Submission=1/1、Execution=1/1、Durable=1/1。這只反映這個 fixture 中 observed item 的管線，不代表一段自然語言中沒有其他漏項。

### Manifest evaluator 的指標與限制

獨立 manifest 有 `N` 個 expected items 時，以 `N` 為各階段分母。設計意圖為：Source=具有正確 source span 的 expected items；Submission=已匹配並提交；Execution=已匹配且有 result；Durable=已保存且 Store semantic match。

**目前實際實作限制：** evaluator 先找 source span 候選，再要求其全部持久 semantic rows 匹配 expected 才選定 `actualIndex`；之後各 coverage numerator 才由已選定項目計算。故 source/submission/execution 分子會被 Store semantic selection 閘住，未必能區分「source/model proposal 已觀察，但之後語意或持久化失敗」與「較早階段完全沒發生」。這些 manifest stage metrics **目前不是完全獨立的階段 coverage**，不能把欄位名稱當成已完成的 measurement validity。

Held-out fixture 的 two-earner omission synthetic test 中，只有本人收入有 saved row，伴侶項目無 matching proposal/Store link；evaluator overall `fail`，其中第一項 saved、第二項 unexplained，`causeDistinguishable=false`。按目前 evaluator 選取邏輯，預期項目 denominator 為 2；能匹配到完整 source/semantic/store path 的項目為 1，stage metrics 不可解讀為純 source recall。要取得獨立 source recall，必須先獨立記錄 source→proposal linkage，再另算語意和 durable outcome。

### Production Semantic Coverage 能與不能說甚麼

**可以說：** 模型實際送了哪些 tool arguments；哪些 items 被提交；每個 call 有沒有結果/失敗；哪些 result IDs 能唯一連到 Store row、receipt 和 revision；哪些 readback semantic fields 一致；哪項目前 pending/rejected/unexplained。

**不可以說：** 沒出現 tool call 即等於模型完整理解；觀察到 3 個 items 即代表原文只有 3 個；proposal 覆蓋所有使用者意圖；Production semantic recall/precision；使用者完整家庭財務情況已被模型掌握。除非有獨立 expected items 或 human-coded Ground Truth，Source/Semantic Coverage 必須 `unavailable`。

## 7. 所有測試命令及結果

| 分類 | 命令 / 實測 | 結果 | 時間與判讀 |
|---|---|---|---|
| Offline focused | `node --test test/intake-coverage-reconciliation.test.mjs` | **PASS: 20 passed, 0 failed, 0 skipped** | 本會話早前實跑；synthetic module tests |
| Syntax | `node --check src/advisor/intake-coverage-reconciliation.mjs`; `node --check src/advisor/runtime.mjs`; `node --check src/server.mjs`; `node --check test/intake-coverage-reconciliation.test.mjs` | **PASS: exit 0** | 語法檢查而已 |
| Full Regression | `npm test` | **PASS: 337 passed, 0 failed, 0 skipped** | 本會話早前實跑 dirty worktree；stdout 顯示 `1..332` nested plan，final summary totals 337 |
| Type/source check | `npm run typecheck` | **PASS: 110 JavaScript modules** | 腳本說明沒有配置 static TypeScript checker |
| Full pipeline after R1 | `npm run verify` | **NOT RUN** | R1 source updates 後未執行；不能用前次 G02 結果代表目前版本 |
| Earlier G02 Full pipeline | `npm run verify` | **FAIL/BLOCKED：exit 1**，`npm run test:e2e` 在連 `127.0.0.1:1457` 時 `connect EACCES`；Actuals/Consent/Provider/Build gates未執行 | R1 前的舊紀錄；Full verify 不算 pass |
| Backend/E2E after R1 | 無 post-R1 `npm run test:e2e` / HTTP CRUD execution | **NOT RUN**；目前可用 route **BLOCKED** | 不可推論程式功能通過或失敗 |
| Current Portless | `portless list` | 只顯示 `edu-rpg-s16-visual-review.localhost:1355 -> localhost:4590` | North Star route 不在清單 |
| Current host request | `Invoke-WebRequest http://northstar-v4.localhost:1377/` | **FAIL to resolve host**：`無法識別這台主機` | 未抵達 North Star app；不是 app HTTP response |
| Live updated INT-17 | 無 post-R1 Live Replay | **NOT RUN** | 0 Live provider calls |
| Live G02-MIX-01 | 無 post-R1 Live Replay | **NOT RUN** | 有 runner/manifest 定義，沒有 Live artifact |
| Browser refresh/edit/delete/reopen | 沒有 post-R1 Browser session | **NOT RUN** | 無 screenshot/DOM/refresh evidence |

**Portless EACCES 是否已解決？** 目前證據不支持「已解決」。本次在 Windows PowerShell 執行 `portless list` 和 `Invoke-WebRequest http://northstar-v4.localhost:1377/`；清單沒有 North Star route，hostname 回報無法識別。本次沒有抵達 app。R1 前的測試遇到 loopback `EACCES`；目前沒有在可用 Portless/Backend 環境重跑完整 gate，所以無法把舊 EACCES 根因定為純環境、也無法說產品 route 已修好。這是一個當前驗收阻斷，不繞過 DNS/安全限制，也沒有啟動或終止服務。

## 8. G02-MIX-01、更新版 INT-17 與歷史 Live

| Case | 最新狀態 | 實際證據 |
|---|---|---|
| G02-MIX-01 | **NOT RUN** | `scripts/run-live-intake-case.mjs` 內有 case 與 manifest；沒有 model response、run ID、receipt、Store reload 或 Live result |
| 更新版 INT-17 | **NOT RUN** | 沒有 R1 後 provider request/trace；舊 INT-17 是 G01 |
| G02/R1 runtime live calls | **0 observed** | 本次只執行 Offline/Typecheck，沒有 provider replay |
| G01 INT-17 (historic) | **歷史 machine PASS，不是 G02** | `g01-live-int17-2026-11-28.json`：Terra/low；2 runs；6 model call completed/start events；7 usage events；4 tool calls；elapsed 45,165 ms 合計。regex data/reply checks pass，但 `semanticQuality=NOT_SCORED_BY_REGEX_ASSERTIONS`；4 facts 有 IDs，budget artifacts 的 record IDs 為 null，不能證明 budget 逐筆 receipt lineage |
| G01 INT-18 (historic) | **歷史 machine PASS，不是 R1 Browser gate** | `g01-live-int18-2026-11-28.json`：Terra/low；2 runs；6 model calls；7 usage events；4 tool calls；elapsed 38,348 ms；3 facts、2 budget rows。G01 report 記錄 Chrome refresh 後資料仍顯示；沒有 G02/R1 Browser 操作 |

G01 兩案例 trace 合計 14 usage events、855,325 input tokens、2,165 output tokens。沒有顯式 numeric-repair event；7 usage events 對 6 runtime calls 的差異不足以證明是 repair。Provider HTTP retry/attempt IDs、numeric repair requests、cost、quota balance 均 unavailable。G02/R1 的 Live runtime/provider calls、tokens、latency、quota usage 均為 0 observed / unavailable。

## 9. Canvas、重送、修改及版本衝突證據

| 項目 | 本次 G02-R1 證據 | 狀態 |
|---|---|---|
| Browser refresh | 沒有進 Browser；portless hostname 未解析 | **NOT RUN** |
| Canvas edit | test 直接改 in-memory Store snapshot 的 value，HMAC semantic readback mismatch，reconcile unexplained | **Synthetic PASS；UI NOT VERIFIED** |
| Canvas delete | test 將 in-memory record status 改為 `removed`，保留歷史 receipt，表示 operation 當時保存過、目前列狀態 removed | **Synthetic PASS；UI delete NOT VERIFIED** |
| Canvas reopen / plan reopen | 沒有 R1 Browser/server reload | **NOT RUN** |
| Re-submit / duplicate replay | duplicate tool-call fixture 指向同一 fact，第二次 `already_completed`, `deduplicated=true` | **Synthetic PASS**；2 observed items、1 unique record；不是 API/provider resend |
| Correction / changed amount | 66000 `fact-original` superseded；67000 `fact-revised` saved；receipt/revision snapshots linked | **Synthetic PASS**；不是 Canvas edit |
| Stale version conflict | conflict result fixture，不提供 receipt/record ID/operation revision | **Synthetic PASS: rejected**；沒有實際並行 Store race |
| Shadow On/Off | fake catalog/model A/B：final reply、model call count、fake write payload一致；on 有 proposal trace，off 無 | **Synthetic PASS**；真 LocalStore 沒有 A/B |

不可把 in-memory status mutation寫成實際 Canvas 操作或 Store reopen。G02-R1 沒有真實 Canvas Refresh/Edit/Delete/Reopen 證據。

## 10. Privacy、Shadow、Usage/Latency 與技術債

### Privacy / Shadow

- Default reconciliation event 使用 field/category/length/type、source message ID/span、item/tool/record/receipt/revision IDs 及 HMAC digest；不放 raw sourceExcerpt/金額。**[Source inspection + focused tests]**
- Runtime test 確認 model request 不含 proof key、source message object 或 diagnostic message ID；user 的正常當前訊息仍會如常送模型理解。**[Offline]**
- `NORTHSTAR_INTAKE_RECONCILIATION=off` 測試確認 G02 coverage events 被抑制，normal run context event 仍有。**[Offline]**
- On/off synthetic A/B 的 mock writes/reply/model calls 相同。這不是正式財務 Store 的副作用等價測試。
- 沒有掃描完整 production serialized event、provider log、所有 error path 的 secret/raw value；Privacy **PARTIALLY VERIFIED**。
- Off path 仍可能先讀 conversation message 來建 runtime context，雖然是 read-only，仍有存取/成本 overhead。
- Ephemeral HMAC key 不存檔；只適用同一 process run 期間即時驗證，無法跨 process 持久驗證。

### Model / Runtime / Provider usage

| 指標 | G02/R1 最新值 |
|---|---|
| Product model config | `gpt-6.1-terra`, reasoning `low`；Source `src/advisor/chatgpt-plan.mjs:15-16` |
| Tool step limit | 10 per turn；Source `src/advisor/runtime.mjs:37` |
| G02/R1 Live runtime calls | 0 observed |
| G02/R1 provider calls / HTTP attempts | 0 live calls；attempt telemetry not applicable |
| G02/R1 numeric repair | 未觸發／未觀察；不可推算 |
| G02/R1 token usage / latency | 無 Live run；unavailable |
| G02/R1 quota/cost | 無本次 Live 使用證據；剩餘配額/成本 unavailable |
| G01 historical comparison | 6 outer runtime model calls/case、7 usage events/case；2 historical elapsed sums 45,165 ms / 38,348 ms；14 usage events合計 855,325 input / 2,165 output tokens |

### Technical debt / unresolved risk

1. Production 無獨立 Ground Truth，不能量 semantic recall/precision；模型 tool arguments只顯示已提出內容。
2. Manifest stage coverage 受到 Store semantic match 選取閘住，不是真正互相獨立的 Source/Submission/Execution 分層；需要重構 evaluator stage mapping，但此報告不改程式。
3. Receipt-origin 使用 command、record membership、5 秒 timestamp window；沒有 receipt→revision 明確 foreign key。LocalStore timestamp precision、快速連續 batch、同時寫入仍未 live 驗證。
4. `actuals.record_observation` store contract 沒有正式 planning receipt/revision；在嚴格 `saved` 定義下不能宣稱 complete durable lineage，會保持 unexplained。
5. Tool result summary 未必暴露所有 record type semantic 欄位；R1 後續依賴 Store readback。沒有真 Store compatibility evidence。
6. `INTAKE_COVERAGE_SCHEMA_VERSION` 仍是 `northstar-intake-coverage@1.0.0`；若外部 consumers 依賴新增欄位，需決定版本策略。
7. Full regression pass 不能替代 post-R1 `npm run verify`, backend, Browser 或 Live gates。
8. Portless 根因未確認：目前 DNS host 失敗；歷史 EACCES 發生於 loopback 1457；沒有可用 route 下無法確認是 Windows loopback、Portless launcher 或 application server。

## 11. Rollback / 資料兼容

- **即時停用：** 設 `NORTHSTAR_INTAKE_RECONCILIATION=off`；或 `NORTHSTAR_INTAKE_TRACE=off` 停止相關 trace。Offline flag test 通過。
- **程式回退：** 沒有 R1 commit；以 baseline 做精準 hunk-level revert 才可回退。需處理 module、runtime/server hook、test/fixture；不得 reset/clean 或整檔還原共用 dirty files。Rollback 未實演。
- **Store 資料：** G02/R1 沒有 Store schema migration、資料寫入或 DB，故無財務 data migration/rollback。
- **Event compatibility：** 新增診斷欄位/event；跨版本 run registry consumer 和 plan reopen 相容未驗證。
- **Current dirty worktree：** R1 source/test changes未 commit；報告保存到 docs 會再增加一個 untracked file。

## 12. Definition of Done 清單

| DoD | 結果 | 直接 evidence / 未完成原因 |
|---|---|---|
| 無 count-equal ordinal fallback | **PASS Offline** | 相同筆數不同金額/owner 不建立 link；同類別反序兩筆按 amount link |
| 每筆 item link 唯一且歧義 fail closed | **PASS Offline** | HMAC proof + unique semantic matching；錯誤 result ID set 拒絕 |
| 比對適用 owner/subject/field/category/amount/currency/cadence/period/purpose | **PARTIAL** | synthetic 語意反例和 Store readback驗證；多種 domain types 尚未用實際 LocalStore/browser驗證；period source可能沒有明確使用者值 |
| Receipt 必須屬同一 record/command/type | **PASS Synthetic** | receipt entity mismatch → unexplained；無真 Store writes |
| Revision 必須包含該 record，並可連回 origin operation | **PASS Synthetic / PARTIAL live** | operation membership和 origin check有 fixture；5 秒 timestamp heuristic未 live驗證 |
| Record IDs / versions / Store readback完全連結 | **PASS Synthetic / NOT VERIFIED Backend** | successful fact fixture chain；沒有磁碟 reload/HTTP readback |
| Batch/pending→budget/correction/duplicate lineage | **PASS Synthetic** | targeted tests有；正式 multi-turn plan flow未重播 |
| Manifest檢查所有 recordIds | **PASS Offline** | 多 Record ID 第二個不存在則 fail |
| 缺 itemId unexpected item 不漏列 | **PASS Offline** | missing itemId manifest fixture列 unexpected |
| Source/Submission/Execution/Durable coverage明確分開且有效 | **FAIL / PARTIAL** | production reconciliation有四個欄位且 source unavailable；manifest evaluator stage metrics被semantic row selection閘住，不是獨立 stage denominator |
| 無 GT 時 Production semantic coverage unavailable | **PASS Source + Offline** | `reconcileIntakeCoverage.coverage.source`明示 unavailable |
| partial reject / re-submit / correction / topic change | **PASS Synthetic** | focused suite；不是 real provider replay |
| Canvas edit/delete/readback/refresh/reopen | **NOT VERIFIED** | 只有 in-memory mutations；Browser未跑 |
| stale revision race | **NOT VERIFIED** | conflict fixture不是兩個實際並發寫 |
| Shadow off不影響正式 Store / advisor response | **PARTIAL** | synthetic fake catalog A/B相同；真 LocalStore未測 |
| Privacy無原文/金額/Secrets | **PARTIAL** | normal diagnostics/data key assertions；全 event serialization掃描未做 |
| Offline focused tests | **PASS** | 20/20 |
| Full Regression `npm test` | **PASS** | 337/337 |
| `npm run typecheck` | **PASS** | 110 JS modules |
| post-R1 `npm run verify` | **NOT RUN** | 最新 route不可達；沒有 post-R1 full pipeline evidence |
| Backend/E2E post-R1 | **NOT RUN / BLOCKED** | current North Star route無 DNS resolution；歷史EACCES未重新驗證 |
| INT-17 / G02-MIX-01 Live | **NOT RUN** | 0 Live runs |
| Browser acceptance | **NOT RUN** | 無 G02-R1 Browser session |
| R1 rollback rehearsal | **NOT VERIFIED** | 只有 feature flag off test，沒有 revert rehearsal |

## 13. 額外架構問題 A/B/C

### A. 現時在甚麼條件下才會判定一項財務資料為 `saved`？

目前 reconciler 至少要同時成立：

1. Tool proposal/submission 有相同且唯一的 item/call/capability 關係。
2. source excerpt 在唯一 user message 有唯一 span；source 不明或重複不能通過。
3. Candidate 與結果 row 有唯一語意配對；不使用 count/order fallback。
4. 每個 item link 的 HMAC proof 有效，綁定 item、tool call、record IDs、receipt IDs、revision、source span及 semantic digest。
5. Tool Result 對應 record ID 集合與所有逐項 links 完全一致，沒有額外或遺失 ID。
6. Store readback 找到每個 linked record，而且 HMAC semantic projection 中每個已知/適用欄位都存在且相等。
7. Receipt entity type、entity ID、command 和 linked receipt ID 與 record 類型相符。
8. Operation revision 存在且包含該 record；能以 revision command/record membership/commit time唯一連到 receipt origin revision。

任何一項缺失或歧義都不得 `saved`。Pending expense capture 可作 durable pending record，但 status 保持 `pending`，不會當正式預算/實際開支納入計算。Actual observation 因現有 Store contract 沒有正式 planning receipt/revision，無法滿足這個強定義，不能虛報 saved。

### B. 兩筆資料筆數相同但語意不同，如何避免 False Positive？

R1 拿掉「筆數相同就按序號配對」。每個 candidate 只比較有提供且適用的 owner/subject、field/category、amount、currency、cadence/date/period/purpose 等欄位；結果 row 的可見欄位先做唯一匹配，Store readback 再驗 proof fields。對照 F1：候選 66000、result row 66001，或 owner `partner` 與 `self` 錯配時，`recordIds=[]`、link 非 matched；對照 F2：result summary ID=`fact-other`、item proof ID=`fact-1` 時，`resultRecordIdsMatched=false`，reconciler 結果 `unexplained`。

若兩筆資料在所有可觀察語意欄位完全相同，系統不能知道哪筆是哪筆，不可用筆數、順序或隨機 tie-break 判定；要回報 ambiguous/unexplained。長期較佳替代是平台 receipt 直接保存 durable source-item/operation ID 與 revision foreign key；R1 未改 Store contract。

### C. 沒有獨立 Ground Truth 的 Production Run，可以及不可以聲稱甚麼？

**可以：** 描述實際觀察到的 model tool arguments、tool submissions、結果/拒絕、Receipt、Record ID、revision、Store readback；指出哪個已觀察 item matched/saved/pending/rejected/unexplained。

**不可以：** 聲稱所有原文財務資料都被模型理解、原文沒有漏項、當前資料已完整掌握、或 semantic recall/precision 已達標。Production Source/Semantic Coverage 必須 unavailable，因沒有獨立 Ground Truth 分母。No tool call = no observed proposal，不等於模型已完整理解，也不等於模型理解錯。

## 14. 下一個 Goal 建議（不開始 G03）

先等待外部 Reviewer 對 G02-R1 的 fail-closed design 和現有證據作決定。若 Reviewer 要求繼續，下一個候選工作應命名為 **G02-R1 Final Acceptance**，不是 G03：

### 依賴

- 可用的 North Star Portless route/DNS；不得繞過 Windows/Portless安全限制。
- Full backend gate可實際啟動/連線，並保存命令/stdout/stderr。
- 同一 synthetic plan具 refresh/edit/delete/reopen操作及 readback。
- 已授權 provider connection與可用 quota；更新 INT-17與MIX-01最多各一次，quota failure不重試。
- 可保存 model/runtime/provider usage、latency、tool result、receipt、revision、Store reload及Canvas evidence。

### 驗收標準

1. `npm run verify` post-R1 全流程實跑，明確區分環境阻擋與產品 assertion fail。
2. Full backend通過後，在單一 synthetic plan完成 Browser refresh/edit/delete/reopen；每項操作有 Result/Receipt/Record ID/Revision/Store readback/Canvas evidence。
3. 更新 INT-17、G02-MIX-01依限制 replay，明確分 semantic outcome和execution/persistence outcome。
4. 修正/評審 manifest stage metrics，使Source、Submission、Execution、Durable denominator不互相受後期semantic/store gate控制；沒有Ground Truth的Production仍顯示unavailable。
5. Shadow on/off在真 LocalStore對writes/replies無副作用，完整event serialization privacy scan通過。
6. 若任一關鍵gate未跑或缺證據，技術狀態維持 PARTIALLY VERIFIED，不開始 G03。

本報告不開始 G03；等待 Architecture Review。

## 15. 主要 Source / Function / Test / Artifact / Commit References

| Reference | 評審用途 |
|---|---|
| Commit `8047f2f016800dc1f62c06da82411a93e94ca6b7` | 起始/目前 HEAD；全部 working-tree edits未commit |
| `docs/v4-rebuild/g02-baseline-2026-11-28.json` | G02 pre-edit status/hash manifest；98 dirty entries，無完整baseline file contents |
| `src/advisor/intake-coverage-reconciliation.mjs:48-1100` | Feature flag、source spans、candidate projection、row matching、item links/HMAC、receipt/revision、coverage、combine、manifest evaluator |
| `src/advisor/runtime.mjs:1318-1775` | `createFrameworkModel`、`makeAgentTools`、proposal/submission/result event links；10-step cap at `:37` |
| `src/server.mjs:1851-1924` | Per-run proof key和run後read-only reconciliation |
| `src/advisor/intake-observability.mjs:107-148` | Sanitized tool result Record ID/field/category summary |
| `src/advisor/chatgpt-plan.mjs:15-16,648-670` | Terra/low設定和provider request |
| `scripts/run-live-intake-case.mjs:231-250,488-493,570-572` | G02-MIX-01定義與post-run manifest evaluation；無R1 Live結果 |
| `test/intake-coverage-reconciliation.test.mjs:91-610` | 20 Offline tests；success/failure/mapping/lineage/privacy/off |
| `test/fixtures/g02-heldout-intake-manifest.json` | Synthetic held-out expected items |
| `docs/v4-rebuild/g01-live-int17-2026-11-28.json` | 歷史G01 INT-17 trace；非R1 |
| `docs/v4-rebuild/g01-live-int18-2026-11-28.json` | 歷史G01 INT-18 trace；非R1 Browser test |
| `docs/v4-rebuild/27-G02-external-architecture-review-snapshot-current-2026-11-28.md` | 前一份 G02 snapshot；本報告更新 R1 專項對帳與 A/B/C 評審問題 |
| `package.json` | Offline/full verification command definitions |

---

## 最終判定

G02-R1 的行政執行已停止，等待外部 Architecture Review；技術狀態是 **PARTIALLY VERIFIED**，不是 COMPLETE。R1 focused tests 20/20、Full Regression 337/337、110-module typecheck通過。R1後的 `npm run verify` 未執行；Portless清單沒有North Star route，1377 hostname無法解析；Backend/E2E、更新INT-17、G02-MIX-01、Canvas refresh/edit/delete/reopen、真LocalStore reload都沒有R1 evidence。G01 Live/Browser資料只作歷史參考。未開始G03。
