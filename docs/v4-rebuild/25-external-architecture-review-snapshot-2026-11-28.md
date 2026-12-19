# North Star V4 — 外部架構評審 Snapshot & Execution Report

**報告用途：** 提供外部評審一份可獨立閱讀的產品／架構／執行快照；評審者不需要原始 Repository 或 Codex 對話才能理解範圍、證據和缺口。  
**Snapshot 時間：** 2026-11-28 16:55（Asia/Hong_Kong）。  
**主要 Goal：** G01 — Intake Observability。  
**目前後續工作樹：** G02 — Intake Item-to-Receipt Coverage Reconciliation（部分 WIP，未完成驗收）。  
**整體狀態：** **PARTIALLY VERIFIED**（G01）；G02 **INCOMPLETE**。這不是整個產品的 release sign-off。

## 執行摘要

G01 的目標是令 North Star V4 可追蹤一次財務 intake 從使用者訊息、模型呼叫、工具提交／執行，到本機 Store 及 Canvas 顯示的證據，同時保留現有產品與金融行為。實際改動主要增加 trace、執行回執和合成驗收；Store 仍是財務資料真實來源，沒有新增資料庫或第二個 Agent。

G01 的歷史全套 `npm run verify` 通過（317 tests、0 failed）；GPT-6.1 Terra low 的兩個合成 Live replay 均通過機器驗收。INT-18 的 3 筆 fact、2 筆預算有 receipt-to-Store ID 對帳，且在 Browser refresh 後可見。INT-17 的 4 筆 fact、6 筆預算在 Store 重讀存在，但當時預算工具回執沒有 6 個 Record ID；該案沒有 Browser refresh。語意品質沒有盲評。因這些缺口，G01 正確狀態是 PARTIALLY VERIFIED。

其後開始的 G02 工作樹加入 shadow 對帳模組、runtime/server hooks、獨立 held-out manifest 與 14 個定向 Offline tests。source inspection 顯示對帳 helper 讀 trace 與 Store snapshot、不呼叫財務寫入工具；runtime 對帳事件沿用既有 run event stream。但目前還未完成 G02 完整回歸、Live replay、Browser refresh/edit/delete、Canvas reopen，也未證明所有一對一 ID／版本映射正確。G02-MIX-01 未 Live 執行。故不可把 G02 描述為已驗收或把離線 fixture 當成 Live/Browser 證據。

## 證據標記與範圍

- **[歷史執行證據]**：G01 的已保存 Snapshot／JSON trace／最終驗收記錄；非本報告期間重新執行。
- **[本次 G02 執行紀錄]**：G02 續作時已執行的定向測試、`npm test`、typecheck 及 `npm run verify` 終止結果；當時完整 shell stdout 沒有另存成獨立 artifact。
- **[Source inspection]**：由目前 working tree 的程式碼結構判讀；不等於 runtime 實測。
- **[Offline/Synthetic]**：fixture、stub model 或 mock capability 測試；不是 Live provider 或正式 Store 故障測試。
- **[推論]**：根據記錄推導，會明確標示，不能當成 Provider/API 確定事實。
- **[NOT VERIFIED]**：無足夠執行證據。

本報告以當前 Repository source 和保存的 G01 execution artifacts 為準；不把舊文件的建議、測試計劃或舊數字當成已執行。尤其 `23-G01-intake-observability-report-2026-11-28.md` 是較早摘要，內有 315 tests 的舊數字；最終 G01 全套命令結果及更新 Snapshot 記錄為 317 tests。若文件數字衝突，以本報告列出的保存 G01 執行證據為準。

## 1. Goal、目標、範圍、Commit 與工作樹

### G01 原始目標

建立可觀察、可驗證的財務資料整合基礎，讓顧問執行失敗能按證據定位。需要區分對話提及、模型提出工具、平台接受／拒絕、財務 Store 持久化、版本、回覆來源和 Canvas 顯示。保留本機產品架構、模型和 reasoning effort、計劃及 ID、歷史版本、工具續接規則、回覆模板及每回合最多 10 個工具步驟。預設 trace 遮蔽；不能記憑證或隱藏推理；沒有獨立證據時診斷為 UNKNOWN。

**不屬於 G01：** 重做 intake 語意、改變財務計算／寫入流程、改換模型、加第二 LLM／Agent、換資料庫、建立長期遙測平台，或把本次測試宣稱為整套財務計劃建議驗收。

### G02 當前 WIP 範圍

G02 的工作樹嘗試把逐項來源跨度、模型可觀察的 tool proposal、提交、結果／receipt、Store reread 和 Canvas 狀態逐項對帳；shadow 對帳不應成為寫入決策或改寫正常顧問回覆的邏輯。其原始完成條件包括多筆／多人、一個來源對多筆資料、共享幣別、年度預算、未知用途、pending 轉正式記錄、重送冪等、改口、主題轉換、UI 編輯／刪除、版本衝突、部分成功及計劃重開。

本報告只記錄現況，不修改程式，不啟動新的 Goal，也不執行 G03。

### Git 與未提交範圍

| 欄位 | 證據 |
|---|---|
| G01 起始 Commit | `8047f2f016800dc1f62c06da82411a93e94ca6b7` |
| 目前 HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7`（相同；未建立 commit） |
| Branch | `main` |
| Commit 日期／標題 | 2026-11-21；`Document as-is-first planning entry` |
| G02 pre-edit baseline | 2026-11-28 15:35:26 +08:00；同一 HEAD；manifest 有 98 個既有 dirty entries，不含 manifest 自身 hash |
| 本次報告寫入前工作樹 | 102 entries：71 tracked modifications、31 untracked entries |
| 本報告的影響 | 只新增本 Markdown 報告；未修改程式。按寫入前狀態估計，工作樹變成 103 entries（71 modified、32 untracked）；沒有 reset、clean、commit 或 push |

工作樹在 G01 開始前已 dirty，不能從共同 HEAD 或完整工作樹 diff 將每個變更都歸為 G01。G02 baseline 與當前檔案 hash 的對照顯示 8 條相關路徑在 baseline 後新增／變動：`runtime.mjs`、`server.mjs`、`run-live-intake-case.mjs`、新增對帳 module、定向 test、held-out fixture、G01 snapshot 文件更新及 baseline 自身。既有 `runtime.mjs`、`server.mjs`、runner 文件在 baseline 前已 dirty；表格只代表相對該 hash 的變化，不能把整個檔案差異全歸為 G02。其餘原有 98 個 dirty entries 仍在，未清除或重設。

## 2. 最新實際架構

```mermaid
flowchart LR
  User[使用者] --> UI[public 原生 HTML/CSS/JS<br/>對話與 Canvas]
  UI -->|HTTP /api| Server[src/server.mjs<br/>origin/session/consent/run 派送]
  Server --> Conv[src/persistence/conversation-store.mjs<br/>逐字稿與 Message ID]
  Server --> Runtime[src/advisor/runtime.mjs<br/>Agent/Runner、context、工具迴圈]
  Runtime --> Advisor[src/advisor/planning-advisor-contract.mjs<br/>顧問指引／phase]
  Runtime --> Directory[src/platform/tool-directory.mjs<br/>工具 schema／allowlist]
  Runtime --> Provider[依設定選擇模型 adapter]
  Provider --> Consent[src/advisor/consent-managed-model.mjs]
  Consent --> ChatGPT[src/advisor/chatgpt-plan.mjs<br/>G01 Live: GPT-6.1 Terra / low]
  Consent --> Local[src/advisor/local-model.mjs<br/>明確設定的本機模型]
  Runtime --> Catalog[src/platform/capabilities.mjs<br/>平台驗證及工具執行]
  Catalog --> Domain[src/domain<br/>schema、現金流及確定性計算]
  Catalog --> Store[src/persistence/local-store.mjs<br/>財務 records / revision / receipts]
  Store --> Disk[(本機計劃資料 JSON)]
  Conv --> Disk
  Server --> Workspace[src/persistence/plan-workspace.mjs<br/>組裝 store/workspace]
  Workspace --> Store
  Runtime --> Obs[src/advisor/intake-observability.mjs<br/>G01 遮蔽 trace / 診斷]
  Runtime --> Registry[src/advisor/run-registry.mjs<br/>短期 run 狀態及 events]
  Obs --> Registry
  Runtime -. G02 WIP: proposal/submission .-> Coverage[src/advisor/intake-coverage-reconciliation.mjs<br/>shadow 對帳]
  Server -. G02 WIP: post-run read-only reread .-> Coverage
  Coverage -. 診斷 event .-> Registry
  Registry -->|GET /api/runs/:id/events| UI
  Catalog -->|tool result / receipt| Runtime
  Runtime -->|advisor reply| UI
  Evaluator[scripts/run-live-intake-case.mjs<br/>synthetic runner / evaluator] --> Server
  Evaluator -. G02 held-out manifest<br/>run 完後離線評估 .-> Coverage
```

**資料責任：** LLM 以自然語言理解意圖並提出 typed tool calls；平台負責授權、schema/業務驗證、冪等、版本、持久化、回執及確定性財務運算。本機 Store 是財務資料真實來源；模型回覆、tool success、Store readback、Canvas view 是不同證據。對話紀錄由 conversation store 保存，Message ID 可與 run trace 關聯。G01 trace 使用既有 run event stream；G02 WIP 將同一 trace 與 server 取得的 Store snapshot 作 shadow reconciliation，不應直接改動 Store。

目前 `run-registry` 亦限制每 server process 一個 active run、保留上限 32 runs／5 分鐘；Agent 每回合工具步數上限為 10。這些是當前執行限制，不能推論為 Provider 服務的全域限制。

### 主要檔案結構

```text
src/
  server.mjs                         HTTP API、session、consent、run 派送、G02 reread hook
  advisor/
    runtime.mjs                      Agent/Runner、context、工具步驟、event hooks
    planning-advisor-contract.mjs     顧問指引及工作階段規則
    intake-observability.mjs          G01 trace schema、masking、usage、diagnosis
    intake-coverage-reconciliation.mjs G02 WIP：item-to-receipt/store reconciliation
    run-registry.mjs                  run 狀態、events、終止資料
    chatgpt-plan.mjs                  ChatGPT 方案 adapter
    local-model.mjs                   本機 adapter／回覆 normalize
    consent-managed-model.mjs         provider consent wrapper
  platform/
    tool-directory.mjs                LLM 可用的 typed tools／schema
    capabilities.mjs                  平台操作、驗證與 capability results
  domain/                              財務 schema、現金流分類及確定性計算
  persistence/
    local-store.mjs                    財務 records、receipts、revisions、Store read
    conversation-store.mjs             conversation、turn、message IDs
    plan-workspace.mjs                 按計劃組裝本地 workspace
public/                                Canvas、對話頁和 UI 操作
scripts/run-live-intake-case.mjs       合成案例 runner、Store/API evaluator、G02 manifest 評估
test/intake-coverage-reconciliation.test.mjs  G02 定向 Offline tests
test/fixtures/g02-heldout-intake-manifest.json 獨立合成留出 manifest
docs/v4-rebuild/                       產品合約、驗收計劃與 execution artifacts
```

## 3. 重要程式變更：Before / After / 架構影響

### G01（歷史已執行改動）

| 區域 | Before | After | 架構影響／原因 |
|---|---|---|---|
| `src/advisor/intake-observability.mjs`（新增） | 沒有統一 intake trace schema、遮蔽摘要或診斷介面 | `northstar-intake-trace@1.0.0`、context/tool/result/usage/failure 摘要及 `diagnoseIntakeRun` | 把診斷與對話決策分開；沒有證據時輸出 UNKNOWN，不另 call LLM |
| `runtime.mjs` | context、模型 call、tool、result IDs、revision、reply source 與 terminal 狀態無法完整串起；部分 rejection 沒有 typed result event | 記錄 model call / tool proposal與submission / result、步數、forced continuation、revision、ID、reply source、failure、耗時和結果；10-step cap 保留 | 增加可觀察性；G01 scope 沒改模型、工具順序或財務語義；部分後加 revision chaining 只有 Offline 證據 |
| adapters：`chatgpt-plan.mjs`、`local-model.mjs`、`consent-managed-model.mjs` | provider/model metadata、prompt/context fingerprint、usage 不一致 | 將可得的 model/effort/fingerprint/usage/provider failure metadata 帶回 trace；不足者 unavailable | 不替換 provider 或設定；讓回覆可追溯 |
| `server.mjs`、`run-registry.mjs`、`conversation-store.mjs` | Run 難以連結實際 Message ID／plan；terminal 統計不完整 | 使用實際保存 Message ID、run metadata 和 event totals；registry 保留短期事件 | 沿用本機 event stream，不建長期遙測 DB；conversation schema 未因 Message ID 改變 |
| `platform/capabilities.mjs` monthly budget result | 驗收端只能看 count 或 Store 後讀，無法逐筆對回預算 ID | 回傳剛保存的 budget Record ID、類別和標籤 | 補工具回執資訊，沒有改財務 record schema |
| `scripts/run-live-intake-case.mjs` 與 G01 tests | 無法同時核對原文、模型/tool、receipt、Store reload、reply 和 Browser | INT-17/18 JSON trace、save/readback checks、reply assertions、diagnostic fixtures；新 `intake-observability.test.mjs` 並擴充 runtime/registry tests | 驗收依持久證據，而非助手自述；機器 assertions 不等同語意盲評 |

### G02（目前未完成 WIP）

| 區域 | G02 前基線 | 目前 WIP | 尚未證明 |
|---|---|---|---|
| `runtime.mjs` | G01 runtime events | 為模型可觀察的工具 proposal、tool submission 和 result 建立 call/item 關聯，摘要原文來源跨度；傳入診斷用 source-message metadata | proposal 可否完整代表 source items；沒有提出工具的訊息不能反推模型已理解 |
| `server.mjs` | G01 run lifecycle hooks | run 成功、失敗、取消後讀 Store snapshot，產生 reconciliation event；source messages 用於 diagnostic link | 在真實 server/browser 的開關、故障路徑、重開與私隱驗收 |
| `intake-coverage-reconciliation.mjs`（新增） | 無逐 item reconciliation | 嘗試對 source span、tool arguments/result、receipt、record/revision 和 Store snapshot 作匹配；提供 manifest evaluator | 當前有映射／語義嚴格度缺口，且未有 Canvas/browser 狀態；結果不是經 Live 驗收 |
| `run-live-intake-case.mjs` | G01 runner | 加 G02-MIX-01 和 run 結果合併、manifest post-run 評估 | 案例未 Live replay；MIX-01 manifest 與 case 定義同檔，但執行時只把 input/follow-ups 送入 run，manifest 留作 run 後評估；結構隔離弱於獨立 fixture |
| `test/intake-coverage-reconciliation.test.mjs`、held-out JSON | 無 G02 針對測試 | 14 個 Offline tests；兩人收入、一對多、pending→budget、重送、刪除 readback、off switch 等 fixtures | wrong-ID mapping、完整版本衝突和真實 Canvas 操作未通過完整驗收 |

G02 current source 看起來把 Store reconciliation 放在財務操作之後，對帳 helper 沒有 Store write capability；這是 **Source inspection** 結論。沒有服務端 Live/Browser 對照，不能提升為已經證明不影響所有正常回覆或寫入。

## 4. 技術決策、替代方案與偏離

### 已採用的 G01 決策

1. 沿用 `run-registry` events，不將 diagnostics 混入財務 Store。
2. 預設 trace 遮蔽；自由文字、完整金額等內容只可在明確開啟 full-synthetic 模式且為 synthetic provider 時使用。
3. 依獨立 evidence 做多因診斷；沒有 expected/actual 的獨立語意比較時不判 LLM 語意錯誤。
4. 保留 GPT-6.1 Terra low、現有 adapters、10 步工具上限、顧問規則及財務 Store。
5. 用 Store reread 和可見 Canvas 驗收保存狀態，不以 assistant reply 作為保存證據。

### 未採用方案

- 第二個 LLM 做理解/對帳：不是獨立 Ground Truth，會增加錯判可能、延遲與方案額度。
- 專用資料庫／長期 telemetry／Ledger：超出 G01 的本機架構和資料保留範圍。
- 以紀錄數量相同推斷逐筆成功：無法處理錯誤 ID、重複、部分拒寫或不同語義記錄。
- 固定 regex 判讀所有自然語言：可以做窄型斷言，但不能代替語意 Ground Truth。

### 偏離與限制

- INT-17 第一次 replay 的 budget receipt 沒有六個 record IDs；INT-18 前修復回傳 ID，但遵守最多兩次 Live 的限制，沒有重播 INT-17。
- G01 最後的逐工具 revision chaining／typed rejection trace 修改未經 Live replay，只作 Offline 驗證。
- G01 只有兩種合成 Live 案例、各一次；reply checks 是 machine assertions，沒有盲評，也沒有 Terra/Luna 對照。
- G02 只有 code WIP 和 Offline tests，沒有新的 live/browser execution。
- G01 舊摘要 `23-G01...` 的 315 test 數字早於最終整合回歸；更新 Snapshot／final verify 記為 317。這是文件版本漂移，不代表兩次 run 的結果可互換。

## 5. 實際測試命令及結果

### G01：歷史執行證據

| 測試類別 | 命令／操作 | 結果 | 評估界線 |
|---|---|---|---|
| Offline 定向 | `node --test test/intake-observability.test.mjs test/runtime.test.mjs` | 41 passed、0 failed | Synthetic/stub 測試，不是 provider 故障注入 |
| Unit/integration | `npm test` | 317 passed、0 failed | 最終 G01 全套結果；不是模型盲評 |
| Typecheck / source check | `npm run typecheck` | PASS；108 JS modules | syntax/source checks，非 TypeScript static type analysis |
| Backend/E2E | `npm run test:e2e` | demo 與 conversation facts checks 通過 | 本機 synthetic HTTP/backend flow |
| Actuals / Consent / Provider | `npm run test:actuals`、`npm run test:consent`、`npm run test:chatgpt-plan` | 全部通過 | synthetic provider wiring/consent/actual flow |
| Build | `npm run test:built` | build 與 built checks 通過 | 不等於歷史資料 migration matrix |
| 完整驗收 | `npm run verify` | **exit 0；317 passed、0 failed；其餘 e2e、actuals、consent、provider、build 均通過** | 首次執行的 loopback EACCES 後，在允許本機 Portless 連線的執行環境用相同命令重跑成功 |
| Live provider | INT-17、INT-18 各一次完整 replay | 2/2 evaluator PASS | 兩次已達 G01 上限；無 quota failure；成本不可得 |
| Browser Canvas | Chrome 開啟 INT-18 計劃，刷新頁面，再進入「財務資料」 | INT-18 PASS | INT-17 無 Browser refresh；沒保存 screenshot |

### G02：本次續作的實際記錄

| 測試類別 | 命令 | 結果 | 限制 |
|---|---|---|---|
| 定向 Offline | `node --test test/intake-coverage-reconciliation.test.mjs` | **14 passed、0 failed** | 只證明 fixture 和 helper 路徑；不代表錯誤 ID／所有 Store 版本情況皆已驗收 |
| Unit/integration | `npm test` | **331 passed、0 failed** | 執行於目前 G02 dirty worktree |
| Typecheck/source check | `npm run typecheck` | **PASS；110 source modules** | module syntax/source checks，非靜態型別證明 |
| Full verify | `npm run verify` | **exit 1**；typecheck 和 npm test 已過，於 `npm run test:e2e` 的 `test-support/portless-e2e.mjs` 嘗試連 `127.0.0.1:1457` 時收到 `connect EACCES` | 未進入 verify pipeline 後續 actuals、consent、provider 和 build gates。是環境 loopback 阻擋，沒有觀察到 assertion failure；但本次 G02 full verify 仍是 FAIL/INCOMPLETE，不能算通過 |
| Live backend | 未執行 G02-MIX-01／更新 INT-17 | NOT VERIFIED | 本次沒有 G02 Live evidence；未呼叫模型，也無 usage/quota/latency 可報 |
| Browser | 未執行 G02 refresh/edit/delete/reopen | NOT VERIFIED | Store Offline fixture 不能替代 Browser 結果 |

本節 G02 terminal 結果在當次執行期間可見，但未另存 stdout/stderr artifact。Live/Browser 也沒有可附的 G02 trace。故不能聲稱 G02 完成端到端驗收。

## 6. 合成案例：成功／失敗與證據鏈

### INT-17 — 多人收入、現金、六項月支出與年度旅遊預算（Live，機器驗收 PASS；receipt 部分）

**合成輸入：** 本人每月 HKD 52,000、太太 HKD 34,000、現金 HKD 980,000；月支出本人 8,000、太太 7,000、家用 10,500、BB 日常 4,200、工人 5,200、租樓 17,500；年度旅遊預算 76,000 HKD。第一回合後回答月支出是預算。

**Trace 鏈：** Plan `plan-ff003b94-e730-4ab8-a74a-5f6dcaa26444`；Conversation `conversation-bdc55106-1166-4cda-a989-a170e9a5177b`；Runs `run-966ed1fa-ef36-4833-af13-d216e62aa1e1` 和 `run-fe49605e-b908-41af-9427-16904de7d696`。兩個原始 user messages 的 exact text match 和 context inclusion 都記為 true。模型設定 `chatgpt-plan / gpt-6.1-terra / low`。共 6 runtime model calls、4 tool events、3 forced continuations；單一回合最高 2/10 步。

```text
Turn 1: financial_facts.prepare_batch -> cashflow.capture_pending_expenses
Turn 2: cashflow.list_pending_expenses -> cashflow.record_monthly_budget_batch
```

Facts tool result 有 revision `rev-0001-528a9d85`、4 個 Fact IDs 和 4 planning receipt IDs；Store reread 有 4/4 facts，最終 revision 1→2。其 receipt／fact ID 為：

```text
planning-receipt-7f6e26cc-e7e8-4276-85f4-a4d09a152545 → financial-fact-edec526a-12be-4df4-987d-ce1da2ef5a8b
planning-receipt-6b09f7ec-2d64-4088-b9a2-cd0857c48c3b → financial-fact-bb5648cf-d1e2-4b11-ac92-c2853a57e41c
planning-receipt-d74eb5a9-0f09-4304-8365-fa600e9aa97b → financial-fact-4573dcf6-0ff2-47be-afcb-a407f8437087
planning-receipt-8d82fca7-f084-42d4-b6a1-b09fb9e6940a → financial-fact-975baf90-eb37-4bd5-b48c-c309e58d8bca
```

6 筆預算均在 Store reread 出現，金額、類別、數量與 manifest assertions 相符，無額外 fact。其 6 個 durable Record IDs 為：

```text
monthly-cashflow-c520538d-523f-4e2f-9acd-642aacec002c
monthly-cashflow-7190a213-22e2-4816-8dd2-09911c298635
monthly-cashflow-c7ba0d7f-4968-421d-891d-834e263e2e5c
monthly-cashflow-9c2e23b1-ab4b-4a0a-8928-b759f5444669
monthly-cashflow-b7880f33-5ca2-48e7-8974-1ab7e357722b
monthly-cashflow-902c5640-4aa6-4bd6-97d7-cee007ab0a57
```

**缺口：** pending capture 與 budget `cashflow.record_monthly_budget_batch` tool result 沒有逐項對應的 capture/Record IDs；budget result 只含 `saved` 和 revision `rev-0002-76340128`，沒有以上六個 budget Record IDs，因此 receipt→Store 無法逐項連結；報告標為 `PARTIAL`。INT-18 前已修 capability 回傳 ID，但未重播 INT-17。此案例未做 Browser Canvas refresh。

**回覆：** 第一輪說收入、現金、年度旅遊預算已記錄，六項月支出已暫存且未納入計算，追問「預算還是實際開支」；第二輪列出六項預算並引導整理其他資產負債。機器斷言 PASS；非盲評。兩回合耗時共 45.165 秒；trace 有 7 usage events，合計 418,159 input / 1,318 output tokens。Cost/quota consumption unavailable。

### INT-18 — 混合收入、現金、年度預算、pending 後轉分類預算（Live + Browser PASS）

**合成輸入：** 本人月收入 HKD 48,000、現金 HKD 300,000；每月家用 HKD 8,000、交通 HKD 1,500；年度旅遊預算 HKD 24,000。第二回合說兩筆月支出都是預算。

**Trace／tool result：** Plan `plan-53dcae5e-c1db-4099-b464-3c2fa84d8ce9`；Conversation `conversation-bb255405-3148-454b-9fbf-c3facdb2fb50`；Runs `run-0b6771f9-0bb2-4748-824b-c664daf8908c`、`run-bfbf8f6b-f491-4ad4-a319-a83e753f6262`。模型同為 GPT-6.1 Terra / low。共 6 runtime model calls、4 tools、1 forced continuation；單回合最高 2/10 步、0 capability errors。

```text
Turn 1: financial_facts.prepare_batch -> cashflow.capture_pending_expenses
Turn 2: cashflow.list_pending_expenses -> cashflow.record_monthly_budget_batch
```

Facts tool receipt／Store IDs（revision `rev-0001-ac3b29b9`）：

```text
planning-receipt-be57c3c4-443c-4eb6-93b5-8ebce20c601b → financial-fact-5385883e-68ce-4622-b77d-48f20b8b412b
planning-receipt-9240fc6d-4998-4896-8b26-415d3cfd1228 → financial-fact-05690fa8-8f4e-4ae0-9a49-1f9988d453a1
planning-receipt-44877585-aa39-4127-87e7-95dd6abe318c → financial-fact-edd17dbd-2a75-4ee2-9ceb-00c41a281e50
```

Facts tool result 有 3 個 planning receipt IDs。Pending expense tool 產生 capture IDs `monthly-cashflow-capture-72326b3b5a2062ae07b94e522dfc0d0c438087bb`、`monthly-cashflow-capture-8f78e79ac5d463ccabcf1437976a1f122354e6e9`。後續 budget result 的兩筆 Record IDs：

```text
monthly-cashflow-427c7874-4cff-4776-86c9-df09f349779a
monthly-cashflow-283c852f-9b36-4618-9d7d-bb8175e2ced9
```

Store reread revision `rev-0002-9216d76a`，3/3 facts、2/2 budgets；5 個 durable IDs 與 tool result ID 清單一致，unexpected facts 0。Browser Chrome 刷新後，3 facts、2 budgets 和對話逐字稿仍可見。這是本次 G01 唯一有記錄 Browser refresh 的案例。

**回覆：** 第一輪將兩筆開支暫存，說明未作 budget/actual 計算，並追問用途；第二輪列出家用 8,000 HKD、交通 1,500 HKD，告知可編輯／移除，並引導整理其他資產負債。第二輪來源為 `platform_template`。機器 reply assertions PASS，但沒有語意盲評。兩回合耗時共 38.348 秒；7 usage events 合計 437,166 input / 847 output tokens。Cost/quota consumption unavailable。

### Offline rejection — typed 平台驗證拒絕

`test/runtime.test.mjs` 的 synthetic 案例，使用「請記下我的月薪港幣 72,000 元。」模型提出 `financial_facts.prepare_batch`，mock capability 以 `CapabilityError(status=invalid)` 拒絕，因不能從該句確定家庭月實收收入。Trace 有 tool submission、`tool_failed`、typed `tool_result`（無 Record/Receipt ID、版本 unavailable）及模型 follow-up。回覆詢問需要確認家庭實收收入。

這是 runtime/mocked capability 的失敗證據，**未呼叫正式 Store**；durable readback 是 NOT EXERCISED，不能說成已在真實 Store 證明沒有寫入。

### G02-held-out manifest — Offline omission check，非模型案例

`test/fixtures/g02-heldout-intake-manifest.json` 將一則合成訊息中的本人及伴侶薪酬分成兩項預期 fact，分別標上來源 excerpt、field、value、HKD 和 monthly cadence。它的測試刻意用少一名家庭成員的 observed facts，驗證 evaluator 能找出被漏掉的伴侶收入。該 fixture 作為獨立驗收 ground truth；**沒有送進模型 context，亦沒有實際 LLM 或 Browser 執行**。此測試能證明 evaluator 偵測這個指定 omission，不能證明真實模型會提出兩筆。

### G02-MIX-01 — 已定義、未 Live

runner 內的 synthetic case 涵蓋兩位收入者、現金、年度旅遊預算、六項月支出、共同 HKD、expense pending 後轉六筆月度預算；第一輪 machine assertion 要求保留項目並追問預算／實際用途。金額、類別與回合都已定義；目前沒有完整 Live trace、Store receipt/readback 或 Browser Canvas 證據，故狀態 **NOT VERIFIED**，不是 pass 或 fail。該 case 的 expected manifest 目前與 runner case 定義同檔，但模型執行呼叫只傳入 user input/follow-ups，manifest 在 run 後才交 evaluator；獨立 held-out fixture 則存於另一個 JSON 檔。

## 7. Coverage 數據與 G02 對帳界線

G02 對外報告至少需分開下列分母和 evidence，不可將它們混成單一「coverage」百分比：

| Coverage 維度 | 可證明什麼 | 現況 |
|---|---|---|
| Source Coverage | Ground truth 明列的原文項目／span 是否被 reconciliation 找到 | 只有獨立 fixture 上的 Offline evaluator；一般 production run 沒有獨立 Ground Truth，Semantic Coverage 必須標 unavailable |
| Tool Submission Coverage | 對照項目中有多少可觀察地進入 tool call；proposal 與 submission 分開 | G02 runtime 增 trace hook；無工具提交不代表模型已理解，也不應自動算 semantic miss 或 pass |
| Execution Coverage | 已提交項目被執行、接受／拒絕／失敗／部分成功的比例 | 有 result status 和定向 fixtures；沒有 G02 Live run |
| Durable Coverage | result/receipt 的 ID、語義、revision 是否在 Store reread 一項一項相符 | G01 INT-18 有正例；INT-17 budget receipt 是部分；G02 尚無 Live 對帳 |
| Canvas/UI | Store 現況在 refresh、edit/delete、reopen 後畫面是否一致 | G01 只有 INT-18 refresh；G02 browser 狀態未執行 |
| Semantic Coverage | 對 Ground Truth 的語義正確率 | 無獨立預期時 unavailable；tool 未提交不構成理解證明 |

目前 source inspection 看到的 G02 風險／待驗收點：

1. 對帳輸出尚未把 Source／Submission／Execution／Durable／Canvas／Semantic coverage 清楚拆成獨立有分母的指標；overall status 不應代替它們。
2. 工具 result 到候選項目的 fallback 對應不能僅依筆數或 ordinal 推斷。需要專門驗證錯 Record ID、錯 semantic row、相同筆數但排列錯誤、一對多、重複 ID 和 missing ID；當前定向測試未完整覆蓋這些反例。
3. Store 中找到同類型 Record 不代表保存的是同一候選項目；金額、幣別、週期、人物、用途、來源和 record ID/version 應逐項相符。
4. Receipt revision、result `dataVersionAfter` 和 Store revision 要能連到同一個保存變更；單純 revision 存在不是項目層級的寫入證明。
5. Manifest 的 expected item 應逐項評估；漏 itemId 不得被濾除；一筆工具呼叫多筆結果不能用相同 count 簡化。
6. 一般生產 Run 若無獨立 Ground Truth，應明確回報 semantic coverage unavailable；不得把「沒有待整理項目」或「模型沒有呼叫工具」解讀成語意已完成。
7. Canvas 變更、刪除與歷史 receipt 的關係需要獨立 UI/readback 結果；G02 目前沒有 Browser evidence。

以上是對現有 G02 source/test 的審視和待驗收風險，並非已在 Live 觀察到資料遺失。沒有本次證據支持時，不指稱某個錯誤映射已在生產發生。

## 8. Definition of Done 逐項狀態

| G01 原始完成條件 | 狀態 | 證據／限制 |
|---|---|---|
| Regression 全通過 | **PASS（G01 歷史）** | 最終 `npm run verify` exit 0；317 passed。G02 目前全 verify 因 loopback EACCES 未通過，另行列示 |
| Run/Plan/Message/model/context/tool/receipt/version/reply/termination/usage 可追蹤 | **PARTIALLY VERIFIED** | G01 source 與 Offline tests 完整；Live traces 早於最終 revision chaining，INT-17 budget receipt 缺 ID |
| 合成故障按證據定位，無證據 UNKNOWN，可多因 | **PASS（Offline fixtures）** | 真實 Provider/Store 故障不是每類都注入過 |
| 部分成功及 model/template 回覆來源可區分 | **PASS（兩個案例範圍）** | INT-18 第一輪 model、第二輪 platform template；不代表所有 replies |
| 儲存後 reload 的資料、ID、revision 正確 | **PASS（INT-18）；PARTIAL（INT-17）** | INT-17 6 budget IDs 不在當時 receipt；Store 數量對上但無 ID 一對一證明 |
| Browser refresh | **PASS（INT-18）；NOT VERIFIED（INT-17）** | 無 screenshot artifact；報告記可見結果 |
| 原模型／effort／10-step cap 保留 | **PASS（G01 live）** | 兩案例 `gpt-6.1-terra / low`；max observed 2/10 |
| G01 scope 不改財務流程 | **PASS（G01 diff scope）** | trace/receipt observability；整個 worktree 包含非 G01 dirty changes，不能整體歸屬 |
| 獨立 off switch | **PASS（G01 trace）** | `NORTHSTAR_INTAKE_TRACE=off` 有 runtime unit evidence；完整 code rollback 未演練 |
| 無敏感資料外洩／資料遺失 | **PASS（受測合成範圍）** | 隱私測試過；不能推廣到任意外部設定或未測場景 |
| quota failure 分類而非品質評分 | **PASS（Offline 分類）；NOT VERIFIED（本次 Live quota）** | 本次 G01 Live 無 quota error，未耗盡額度測試 |

| G02 continuation acceptance | 狀態 | 證據／缺口 |
|---|---|---|
| Shadow-only，無財務寫入／無正常回覆副作用 | **PARTIALLY VERIFIED** | source inspection 及 Offline off-switch/runtime tests；未做服務層 Live/browser A/B |
| 獨立 fixture 不進 context/routing | **PARTIALLY VERIFIED** | runtime test 驗證 source metadata 不出現在 model request；held-out test 在 model run 後獨立評估；沒有 G02 Live call |
| 所有 G02 events 不洩漏原文／敏感金額 | **PARTIALLY VERIFIED** | default summary 以欄位、長度、span/ID 等診斷資料為主，測試檢查 source metadata 未進 model request；尚無對所有 G02 event serializer／保存後 event stream 的完整敏感值掃描 |
| Proposal→submission→receipt→record/version→Store item-level mapping | **INCOMPLETE** | 有 14 個 Offline tests；wrong-ID、版本／語義不匹配等反例覆蓋不完整；無 Live trace |
| Source/Submission/Execution/Durable/Semantic 指標分離 | **INCOMPLETE** | 尚未產生完成的分開 coverage report；生產 Semantic Coverage 應 unavailable |
| Pending→正式記錄／多人／共同幣別／年度預算 | **PARTIALLY VERIFIED** | G01 Live 部分覆蓋；G02 Offline fixtures 涵蓋部分路徑；G02-MIX-01 未 Live |
| Idempotent replay、改口、轉題、Canvas edit/delete、version conflict、partial success、reopen | **PARTIALLY VERIFIED** | 有局部 Offline synthetic cases；G02 Browser refresh/edit/delete/reopen 未驗；版本衝突 Live 未驗 |
| G02 off switch 不影響正常 run | **PARTIALLY VERIFIED** | `NORTHSTAR_INTAKE_RECONCILIATION=off`／trace off 在測試層抑制 coverage events；未以服務 Browser/live 驗全流程 |
| 完整 regression | **NOT VERIFIED / BLOCKED BY ENVIRONMENT** | `npm run verify` 卡於 `127.0.0.1:1457` EACCES；後段 gates 未執行 |
| G02 Live + Browser evidence | **NOT VERIFIED** | 本次沒有 G02 Live replay、Canvas refresh/edit/delete/reopen |

## 9. 特例、固定回覆、技術債、未知根因及風險

### 已存在的行為特例（G01 沒有新增）

- `normalizeMessage` 依工作階段處理模型輸出；部分回覆會使用平台安全 fallback/template。
- `resolve_cash_currency` 是窄範圍現有現金項目的幣別澄清續接。
- `financial_facts.set_expense_total_purpose` 只在既有每月總開支、前輪問題及來源語句符合時更新用途。
- Current-state checklist 會檢查明確提到而未入帳的 facts/budgets/pending expenses，必要時續接或修補。
- 每回合工具步數最多 10；registry 每 process 一個 active run；run 的重複完全相同工具輸入可回用結果。

這些是目前 source 可見的現有行為；不是 G01 新增。G02 不應靠新特例讓驗收看似通過。

### 主要技術債與風險

1. **沒有完整獨立的來源 item ledger：** production run 未必能列出所有被使用者說出的財務 item；漏掉一項可能沒有錯誤 tool event 可供對帳。
2. **G02 對帳不能退化成 count matching：** 同筆數可能是錯人物、金額、currency、cadence、purpose、ID 或 revision。
3. **Trace usage 不等於 provider HTTP request：** 每個 G01 case 6 runtime model calls，但 trace 有 7 usage/fingerprint events；外層 adapter 有 numeric-repair 路徑。**推論：** 某次外層 `complete` 可能含額外 provider request。trace 沒有逐 HTTP attempt 開始／失敗 ID，故網絡嘗試數不可精算。
4. **UI 證據有限：** 只有 INT-18 做 Browser refresh，未覆蓋 edit/delete/reopen 和 INT-17。
5. **評分範圍：** machine checks 驗資料和句式條件，不等同顧問專業度或自然語意品質盲評。
6. **配額／成本：** G01 兩次 Live 都成功；provider quota consumption、美元成本 unavailable。G02 沒有 Live run，所以其呼叫數、用量和耗時均 unavailable。
7. **dirty worktree attribution：** 多個 G01 前就 dirty 的檔案被後續修改，沒有 Git commit/worktree 隔離；本報告依 G02 baseline hash 列相對差異，不聲稱整檔歸屬。
8. **G02 服務環境：** `npm run verify` 的 loopback EACCES 是環境執行阻礙；未能完成 E2E / actuals / consent / provider / build gates，所以環境原因不等於測試通過。

## 10. 模型、呼叫次數、配額與耗時

| 指標 | G01 歷史 Live 實測 | G02 現況 |
|---|---|---|
| Provider/model/effort | `chatgpt-plan / gpt-6.1-terra / low` | 沿用設定；G02 無 Live call |
| 完整 replay | 2（INT-17、INT-18 各一次） | 0 |
| Runtime model calls | 6/case；共 12 | unavailable / 未呼叫 |
| Tool calls | 4/case；共 8 | unavailable / 未呼叫 |
| Forced continuation events | INT-17 3；INT-18 1；共 4 | unavailable / 未呼叫 |
| Usage events | 7/case；共 14 | unavailable |
| 合計 usage | 855,325 input / 2,165 output tokens | unavailable |
| Run elapsed time | INT-17 45.165s；INT-18 38.348s；共 83.513s | unavailable |
| Provider HTTP request attempts | **unavailable**；trace 未以 request ID 對齊所有 attempt | unavailable |
| 成本／方案 quota 使用比例 | **unavailable**；兩案沒有 quota failure | unavailable；沒有 G02 provider call |

G01 usage event 和 runtime call 不是一對一。每 case 6 runtime calls、7 usage events。既有 adapter 有 numeric-repair 分支；trace 中重複 prompt/usage event 與其相符是推論，並非 HTTP log 直接證明。不能用 12 runtime calls 宣稱只發出 12 次 Provider request。

## 11. 資料兼容、回退方式與驗證結果

- G01 trace schema 是 run event，不是新的財務 Store record schema；Message ID 來自既有 conversation store；capability 增加回傳 Record ID，不改月度記錄 schema。
- G01/G02 沒新增財務資料庫或財務 schema migration；G02 helper 讀 Store snapshot 並輸出 diagnostics，source inspection 沒看到它寫 Store。
- G01 INT-18 的 synthetic plan 存檔／reload＋Browser refresh 通過；這不是跨所有歷史 backup 版本的兼容矩陣。
- G01 trace off：`NORTHSTAR_INTAKE_TRACE=off` runtime unit test 證明一般 run 可繼續而停掉 trace events。完整程式 rollback 未實際演練。
- G02 off：`NORTHSTAR_INTAKE_RECONCILIATION=off` 或 trace off 的測試抑制 coverage-only events；這是 Offline 行為證據，不是 service restart/browser/live 的回退演練。
- 若要回退，應按 G02 baseline 對 `runtime.mjs`、`server.mjs`、runner 的精確差異移除 G02-only hooks，並移除新增 module/test/fixture；不可整檔還原，因為這些檔案也含其他 dirty/G01 工作。未執行 rollback，不能宣稱回退已驗證。

## 12. 下一個建議 Goal（建議，未啟動）

**候選仍是完成／重評現有 G02 coverage reconciliation，不建議跳到 G03。** G01 已提供足夠觀測基礎，但 INT-17 receipt gap、一般 production 無 Semantic Ground Truth、以及 G02 WIP 的逐項對帳與 Browser 證據仍未閉合。先由外部架構評審決定目前 G02 設計是否可接受；本報告不自行開始它或新 Goal。

若外部評審批准恢復，依賴和驗收標準應至少包括：

1. 明確建立 item-level evidence chain：Message ID/span → proposal → submission → result/receipt → Record ID/version → Store semantic reread → Canvas check；任何缺口標 `pending`、`rejected` 或 `unexplained`，不能降格成成功。
2. Source、Submission、Execution、Durable coverage 分開列分子／分母；沒有獨立 Ground Truth 的生產 Semantic Coverage 顯示 unavailable。
3. Offline synthetic 覆蓋一對多、錯誤 ID、語義欄位不匹配、幣別／週期／人物錯置、版本衝突、重複、部分拒寫、重送冪等、改口、轉題及 pending→budget。
4. 獨立 off switch 的關閉路徑證明不改正常財務寫入與回覆；所有 G02 event 遮蔽原文及敏感金額。
5. 先 `npm run verify` 全通過，再按授權／配額限制執行指定 Live replay，且每個 G02 案例做實際 Browser refresh/edit/delete/reopen；Store reread 與 Browser 驗收分開記錄。
6. 錯誤、部分成功、刪除後歷史 receipt、plan revision 衝突均有可重現證據；不得以合成 Offline 取代 Live/Browser gate。

評審若不同意 G02 目前的輸出與匹配設計，應先要求修正設計再驗收；不要因 14 個定向 tests 通過就放行。

## 13. 評審用主要 Source、Function、Test 與 Commit Reference

### 原始目標及 G01 evidence

| Reference | 用途 |
|---|---|
| Commit `8047f2f016800dc1f62c06da82411a93e94ca6b7` | G01 起始與目前 HEAD；兩者相同，變更尚未 commit |
| `docs/v4-rebuild/23-G01-intake-observability-report-2026-11-28.md` | G01 scope、設計與較早測試摘要；其中 315 test 數字早於 final verify |
| `docs/v4-rebuild/24-G01-snapshot-execution-report-2026-11-28.md` | 更新後 G01 Snapshot、架構、DoD、WIP boundary |
| `docs/v4-rebuild/g01-live-int17-2026-11-28.json` | INT-17 原始合成 Live trace、tools、Store evidence、回覆與機器評分 |
| `docs/v4-rebuild/g01-live-int18-2026-11-28.json` | INT-18 原始合成 Live trace、IDs、Store/Browser結果 |

### G01 source／tests

| Reference | 主要入口／用途 |
|---|---|
| `src/advisor/intake-observability.mjs` | trace schema、`buildContextTrace`、tool/result summary、`diagnoseIntakeRun`、privacy/off switch |
| `src/advisor/runtime.mjs` | `createFrameworkModel`、`makeAgentTools`、`runFrameworkTurn`、tool loop / 10-step cap、trace hooks |
| `src/advisor/run-registry.mjs` | run lifecycle、events、terminal summary、retention |
| `src/advisor/chatgpt-plan.mjs` | ChatGPT plan adapter、model request/usage/numeric-repair route |
| `src/persistence/conversation-store.mjs` | saved conversation turn/message ID |
| `src/platform/capabilities.mjs` | financial fact / monthly budget validation, writes and tool results |
| `src/persistence/local-store.mjs` | local financial records, receipt, revisions, readback |
| `test/intake-observability.test.mjs` | privacy、off、diagnosis、UNKNOWN、多因與 quota classification |
| `test/runtime.test.mjs`、`test/run-registry.test.mjs` | tool failures、partial save、revision chain、replay/event tests |
| `package.json` | `verify` pipeline：typecheck → unit → e2e → actuals → consent → ChatGPT plan → build |

### G02 WIP source／tests

| Reference | 目前用途／狀態 |
|---|---|
| `docs/v4-rebuild/g02-baseline-2026-11-28.json` | pre-edit manifest；98 dirty entries；hashes excluding itself |
| `src/advisor/intake-coverage-reconciliation.mjs` | `locateSourceSpan`、`linkIntakeItemsToReceipts`、`reconcileIntakeCoverage`、`combineIntakeCoverageReconciliations`、`evaluateIntakeCoverageManifest` |
| `src/advisor/runtime.mjs`、`src/server.mjs` | proposal/submission correlation 及 post-run Store reread hooks；兩檔原有 dirty work 保留 |
| `scripts/run-live-intake-case.mjs` | INT-17/18 runner 與 G02-MIX-01／manifest post-run evaluation；G02 案例尚未 Live |
| `test/intake-coverage-reconciliation.test.mjs` | 14 個 G02 Offline tests；不是 G02 full acceptance |
| `test/fixtures/g02-heldout-intake-manifest.json` | 獨立兩人收入 omission fixture；未注入模型 |

---

**結論：** G01 有可核對的程式、回歸及兩次 Live 合成案例證據，但 INT-17 的 receipt-to-Store budget ID 關聯與 Browser 驗收仍不完整，且缺少語意盲評，因此是 PARTIALLY VERIFIED。G02 當前只有部分 WIP 和 Offline 定向測試；全套回歸受到 loopback 權限阻擋，沒有 G02 Live 或 Browser 證據，狀態 INCOMPLETE。請外部評審先審閱；本報告沒有開始 G03。
