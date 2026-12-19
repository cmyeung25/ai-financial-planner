# North Star V4 — G01 Snapshot & Execution Report

**報告日期：** 2026-11-28（Asia/Hong_Kong）  
**Goal ID：** G01 — Intake Observability  
**完成狀態：** **PARTIALLY VERIFIED**  
**起始 Commit：** `8047f2f016800dc1f62c06da82411a93e94ca6b7`  
**目前 Commit：** `8047f2f016800dc1f62c06da82411a93e94ca6b7`（與起始相同；本次沒有 commit）  
**本次報告 Snapshot 時間：** 2026-11-28 16:29:53（Asia/Hong_Kong）。  
**目前工作樹：** `git status --porcelain=v1 -uall` 有 102 個項目（71 個 tracked modifications、31 個 untracked entries）。工作樹在 G01 開始時已 dirty，現在仍包含大量未提交的程式、UI、文件、schema 及測試變更。當前另外有部分 G02 對帳工作樹改動，未完成完整回歸、Live 或 Browser 驗收；詳見第 2.1 節。下文只把有證據可歸屬的變更列作 G01，不能由同一個 HEAD 推斷工作樹內所有變更都屬於 G01。

**Snapshot 限制：** G01 開始前沒有保存完整的工作樹 hash manifest 或可重現的檔案級基線。起始 commit 可確認，但無法只靠目前 Git 狀態證明每一項未提交 diff 是 G01 新增。稍後建立的 `g02-baseline-2026-11-28.json` 是 G01 後的基線，不可當成 G01 起始快照。這份報告因此將 G01 執行報告、source 現況和保存的 trace 作為證據，對無法精確歸屬的改動明確保留限制。

## 證據標記

- **[本次實測]**：G01 兩個保存的 live replay JSON、最終 `npm run verify` 執行結果，或實際 Chrome Canvas 刷新紀錄。
- **[離線合成]**：自動測試以 synthetic model／stub capability 或人工故障 evidence 驗證；不代表真實 provider 或 Store 故障。
- **[歷史]**：文件 20、21 保存的較早案例結果；不把它與本次 G01 replay 混為一談。
- **[推論]**：從 source 及執行紀錄得出的架構解讀，不是額外測試結果。
- **[未驗證]**：目前沒有足夠執行證據。

---

## 1. Goal、目標與範圍

**原目標：** 建立可觀察、可驗證的財務資料整合基礎，令顧問執行失敗可按證據定位。保留原有本機架構、模型、reasoning effort、計劃及 ID、歷史版本、續接規則、回覆模板和 10 步工具上限。財務 Store 是唯一真實來源；對話提及、工具成功、保存和 Canvas 顯示要分開驗證。預設 trace 遮蔽，完整內容只限明確啟用的合成測試；不得記錄憑證或隱藏推理。

**G01 範圍：** 盤點目前 source 與既有特例；沿用 runtime event 建立最少化 trace；以獨立 evidence 診斷多因故障；擴充合成驗收器；做 Offline、Backend、最多兩次 Live Replay 及 Browser Canvas 驗證；記錄未完成驗收和 G02 候選。

**不在 G01 範圍：** 完整財務推算或建議驗收、全面 P0 多次盲評、第二模型判讀、長期遙測平台、資料庫／Ledger／Agent framework 替換、重寫 intake 語意、清除既有程式特例。

**狀態判斷：** 程式、回歸及兩次 live replay 已完成；INT-18 的 receipt-to-store ID 對帳與 Canvas 刷新通過。INT-17 的原始 budget tool receipt 不含六筆預算 Record ID，且沒有該案 Browser refresh；最終逐次 revision trace 修正亦只由離線回歸驗證，沒有再做 live replay。因此依原始完成準則維持 **PARTIALLY VERIFIED**，不宣稱 COMPLETE。

## 2. Commit 與工作樹狀態

起始及目前 `HEAD` 均為 `8047f2f016800dc1f62c06da82411a93e94ca6b7`。G01 工作沒有建立 commit。G01 最初的 Snapshot 僅更新報告；截至本次刷新，工作樹已有 G02 對帳功能的部分程式及測試改動。這些 G02 改動不能算作 G01 完成證據，也未完成 G02 驗收。G01 開始前已存在大量未提交變更，現在 `git status --short` 仍見 `public/`、`src/domain/`、`src/persistence/`、多個測試及文件等修改，以及多個未追蹤檔案。故：

1. 不能用 `HEAD` diff 表示 G01 的完整變更集合。
2. 本報告的 G01 變更清單是依 G01 執行記錄及相關 source 整理，不是對整個 dirty worktree 的歸屬聲明。
3. 沒有執行 reset、清理、commit 或 push。

### 2.1 本次工作樹 Snapshot 與 G02 未完成改動

本次 Snapshot 的 `HEAD` 仍是上述 commit，沒有 commit 新增；目前 dirty worktree 有 **102 項**。與 `docs/v4-rebuild/g02-baseline-2026-11-28.json` 所保存的 G02 前基線比較，共有 8 個路徑在基線後新增或改變：

| 路徑 | Snapshot 差異 | 狀態與歸屬 |
|---|---|---|
| `src/advisor/runtime.mjs` | 基線後修改 | 以既有 run events 記錄模型提出的工具參數摘要及 item/Tool Call ID 關聯；只看得到實際工具參數，不代表模型內部完整辨識清單。不是 G01 完成證據。 |
| `src/server.mjs` | 基線後修改 | 將 source messages 只傳給診斷路徑；run 成功、失敗或取消時重讀 Store 並發佈對帳事件。未完成 Live/Browser 驗收。 |
| `scripts/run-live-intake-case.mjs` | 基線後修改 | 加入 `G02-MIX-01`、run 結果合併及獨立 manifest evaluator；manifest 應在模型回合後評估，該案例尚未 Live replay。 |
| `src/advisor/intake-coverage-reconciliation.mjs` | 新增 | G02 shadow 對帳模組草稿；尚未經完整 G02 驗收。 |
| `test/intake-coverage-reconciliation.test.mjs` | 新增 | G02 定向測試；不是完整 regression 結果。 |
| `test/fixtures/g02-heldout-intake-manifest.json` | 新增 | 獨立留出測試 fixture；只供 offline 對帳測試，沒有送入模型。 |
| `docs/v4-rebuild/24-G01-snapshot-execution-report-2026-11-28.md` | 報告路徑在 G02 基線後建立；本次刷新 | 本檔案，G01 執行證據與 G02 工作樹狀態分開陳述。 |
| `docs/v4-rebuild/g02-baseline-2026-11-28.json` | G02 基線 manifest | 記錄基線狀態與 SHA-256；此 manifest 不含自身 hash。 |

其中 `runtime.mjs`、`server.mjs` 及 live 驗收器在 G02 前已是未提交檔案；表內只表示它們相對 G02 基線又有變化，不能把整個檔案的既有 diff 都歸為 G02。當前已觀察的窄範圍檢查是：G02 對帳／runtime/run-registry 定向測試 52/52 通過；加入留出 fixture 後，對帳模組定向測試 14/14 通過；相關四個 `.mjs` 執行 `node --check` 通過。**未執行 G02 完整 `npm run verify`、G02 Live Replay、Browser refresh/edit/delete 或 Canvas 重開驗證。** 因此 G02 是未完成工作樹狀態，不能作為架構已驗收的依據；本報告其餘 G01 數據均引用其保存的 G01 執行紀錄。

目前 G02 只到部分程式與定向 Offline 測試，尚未完成該 Goal 的驗收條件。應先由外部評審查看本報告；評審回覆前 G02 暫停，也不啟動 G03。

## 3. 最新實際架構

### 3.1 架構及資料責任

```mermaid
flowchart LR
  User[用戶] --> UI[public/index.html<br/>public/app.js<br/>Canvas 與對話]
  UI -->|HTTP API /api/runs| Server[src/server.mjs<br/>node:http、授權、run 派送]
  Server --> Compression[src/http/response-compression.mjs<br/>HTTP 回應編碼]
  Server --> Workspace[src/persistence/plan-workspace.mjs<br/>計劃及 store 組裝]
  Server --> Conversation[src/persistence/conversation-store.mjs<br/>逐字稿與 Message ID]
  Server --> Runtime[src/advisor/runtime.mjs<br/>Agents SDK Agent/Runner]
  Server --> ModelRoute[按設定建立模型 adapter]
  Runtime <-->|model request/response| ModelRoute
  ModelRoute --> Consent[src/advisor/consent-managed-model.mjs<br/>provider 同意控制]
  Consent --> ChatGPT[src/advisor/chatgpt-plan.mjs<br/>GPT-6.1 Terra low]
  Consent --> Local[src/advisor/local-model.mjs<br/>明確設定的本機模型]
  ModelRoute --> Synthetic[src/advisor/runtime.mjs<br/>離線 synthetic fixture]
  Runtime --> Contract[src/advisor/planning-advisor-contract.mjs<br/>顧問指引／phase]
  Runtime --> Directory[src/platform/tool-directory.mjs<br/>工具 schema / allowlist]
  Runtime --> Catalog[src/platform/capabilities.mjs<br/>平台驗證與執行]
  Catalog --> Domain[src/domain/<br/>資料語義與確定性計算]
  Catalog --> Store[src/persistence/local-store.mjs<br/>財務 facts、cashflow、revision]
  Workspace --> Store
  Workspace --> Memory[src/persistence/memory-store.mjs<br/>明確計劃記憶]
  Store --> Files[(本機計劃 JSON)]
  Conversation --> Files
  Memory --> Files
  Runtime --> Trace[src/advisor/intake-observability.mjs<br/>遮蔽 trace / evidence 診斷]
  Runtime --> Registry[src/advisor/run-registry.mjs<br/>run 狀態 / runtime events]
  Trace --> Registry
  Server -->|G02 WIP：trace + Store reread| Coverage[src/advisor/intake-coverage-reconciliation.mjs<br/>shadow 對帳；未完整驗收]
  Coverage --> Registry
  Registry -->|GET /api/runs/:id/events| UI
  Runtime -->|typed tool 結果 / 回覆| UI
  Evaluator[scripts/run-live-intake-case.mjs<br/>合成 replay / JSON 驗收器] --> Store
  Evaluator --> Registry
  Evaluator -.->|G02 manifest；fixture 不進模型 context| Coverage
```

**架構解讀：** LLM 只經由受限制的 typed tools 提出平台操作；LLM 不直接讀寫計劃檔。平台負責驗證、授權、版本、冪等、保存、確定性財務計算和回執；本機 Store 是財務資料真實來源。對話逐字稿和模型 context 是分開的資料流。Canvas 透過 HTTP API 顯示計劃狀態。G01 trace 經現有 `run-registry` 派送。現在的 G02 WIP 亦沿同一事件流，以 Store 重讀完成 shadow 對帳；它不是財務資料模型或第二套 Store，但尚未完成驗收。

目前 `run-registry` 預設 `maxRuns=32`、每個 server process 最多一個 active run、保留 5 分鐘；這是目前程式的執行限制，不是模型服務的全域限制。**[未驗證]** 是否應調整為每計劃／對話併發，屬另一項架構評審，不在 G01 變更內。

### 3.2 主要檔案結構

```text
northstar-v4/
├─ src/
│  ├─ server.mjs                         node:http API、provider 路由、授權及 run 派送
│  ├─ http/response-compression.mjs      HTTP 回應壓縮 helper（現行 source 有使用）
│  ├─ advisor/
│  │  ├─ runtime.mjs                     Agent/Runner、context、工具迴圈、reply source
│  │  ├─ intake-observability.mjs        trace schema、遮蔽摘要、usage、evidence 診斷
│  │  ├─ intake-coverage-reconciliation.mjs G02 WIP：來源項目／工具／回執／Store shadow 對帳
│  │  ├─ planning-advisor-contract.mjs   顧問行為、phase、工具指引
│  │  ├─ chatgpt-plan.mjs                ChatGPT 方案 provider adapter
│  │  ├─ local-model.mjs                 本機 adapter、normalizeMessage
│  │  ├─ consent-managed-model.mjs       模型使用同意包裝
│  │  └─ run-registry.mjs                run 狀態、事件及終止摘要
│  ├─ platform/
│  │  ├─ tool-directory.mjs              模型可見工具、schema、allowlist
│  │  ├─ capabilities.mjs                欄位／來源／範圍驗證與平台操作
│  │  ├─ intake-schema.mjs               結構化輸入 schema
│  │  └─ toolkit-directory.mjs            工具包索引
│  ├─ domain/
│  │  ├─ money.mjs                       金額解析及單位
│  │  ├─ planning-records.mjs             計劃資料 schema／驗證
│  │  ├─ monthly-cashflow-planning.mjs    月度分類預算／實際規則
│  │  ├─ cashflow.mjs                     確定性現金流計算
│  │  └─ capital-projection.mjs           資本投影邏輯
│  └─ persistence/
│     ├─ plan-workspace.mjs               各計劃 workspace 組裝
│     ├─ local-store.mjs                  本機資料、revision、receipt
│     ├─ conversation-store.mjs            對話逐字稿、message ID
│     └─ memory-store.mjs                  計劃明確記憶
├─ public/                                原生 HTML/CSS/JS 對話與 Canvas
├─ scripts/
│  ├─ run-live-intake-case.mjs             G01 INT-17/18；G02-MIX-01 與 manifest evaluator 為未驗收 WIP
│  ├─ typecheck.mjs                        108 個 JS module syntax/source checks
│  ├─ verify-demo.mjs                      backend/e2e synthetic checks
│  ├─ verify-conversation-facts.mjs         對話 facts flow checks
│  ├─ verify-actuals.mjs                   Actual flow checks
│  └─ verify-model-consent.mjs              model consent checks
├─ test/
│  ├─ intake-coverage-reconciliation.test.mjs  G02 WIP：對帳／失敗狀態／留出 fixture tests
│  └─ fixtures/g02-heldout-intake-manifest.json 獨立合成留出 manifest，不注入模型 context
└─ docs/v4-rebuild/                        產品、架構、驗收及 execution evidence
```

實際執行使用 Node 22、`node:http`、原生前端、Agents SDK、同程序 capability catalog、按計劃保存的版本化 JSON。沒有 React、Fastify、SQLite、獨立 MCP server、Ledger 或雲端資料庫。**注意：**目前工作樹另有多項未提交 UI/domain/persistence/HTTP 改動及第 2.1 節列出的 G02 WIP；上列是架構切面，不把其全部變更歸因 G01。live acceptance harness 是同一路徑的一個檔案，表內重複列出是為標清 G02 未驗證改動。

## 4. 重要程式變更、Before / After 與架構影響

| 程式位置 | Before | After（G01） | 原因／架構影響 |
|---|---|---|---|
| `src/advisor/intake-observability.mjs`（新增） | 沒有一致的 Intake trace schema、遮蔽結果摘要或 evidence 診斷函式。 | 新增 `northstar-intake-trace@1.0.0`、`buildContextTrace`、`summarizeToolArguments`、`summarizeToolResult`、`normalizeModelUsage`、`safeTraceFailure`、`diagnoseIntakeRun`。 | 將故障分類與對話決策分開；未知資料仍 UNKNOWN；不用第二個 LLM 認定根因。 |
| `src/advisor/runtime.mjs`：`createFrameworkModel`、`makeAgentTools`、`recordDiagnosticTrace` | 原有工具／模型事件不足以串起 context、模型呼叫、強制續接、結果 ID、版本和回覆來源；某些 typed rejection 只有 fail 狀態，沒有可對帳的 `tool_result`。工具前 revision 取自固定 run context。 | 追蹤模型 call、phase、工具步數／10 上限、強制續接原因、參數 shape、結果／拒絕、Record IDs、revision before/after、耗時、reply source、terminal counts。Typed `CapabilityError` 另記安全 failure 及失敗 result；多次工具 call 將前一結果版本傳到下一步，無法取得的拒絕後版本為 null。 | 讓部分成功、拒寫、續接、模板回覆和未完成狀態可辨；只增觀測事件，不改財務工具執行順序或模型規則。最終 revision chaining 是 live 後才補，只有 Offline test 證據。 |
| `src/advisor/runtime.mjs`：trace 關閉 | 沒有單獨的 trace off switch。 | `NORTHSTAR_INTAKE_TRACE=off` 停止 `diagnostic-trace` 事件而保留 run／回覆功能。 | 可單獨停用觀測，不須關閉 Advisor 或 Store。已由實際 runtime 單元測試驗證。 |
| `chatgpt-plan.mjs`、`local-model.mjs`、`consent-managed-model.mjs` | provider call metadata、prompt fingerprint 及 token usage 對 runtime 的可見度不一致或不完整。 | 將可得 model id、effort、prompt/context fingerprint、usage、provider error metadata 和回覆來源交回 runtime trace；不可得 usage 用 unavailable。 | 維持既有 adapters；增加證據輸出，不替換 provider 或改 reasoning effort。 |
| `src/server.mjs`、`run-registry.mjs` | run event 難以連回訊息／計劃來源，terminal event 沒有彙總呼叫、續接和結束原因。 | 傳入 source fingerprint、Message ID 及模型設定；run 終止時依已有 trace event 計算 model/tool/forced-continuation counts。 | Trace 留在既有 run event 流；Registry 預設上限仍一個 active run。 |
| `conversation-store.mjs` | `startTurn` 的回傳沒有向呼叫端提供此次保存 message 的實際 ID。 | 回傳 `messageId`，供 server/run trace 連結真正持久化訊息。 | 改內部回傳 metadata；沒有更改逐字稿欄位 schema。 |
| `platform/capabilities.mjs` 月度 cashflow save result | 保存成功的結果沒有逐筆暴露月度預算 `recordId`，驗收器只能看數量或後讀 Store。 | capability 結果回傳剛保存的 `recordId`、分類及標籤，用於 receipt-to-reload 對帳。 | 改工具回執，不是月度記錄的持久化 schema；這修復使 INT-18 能逐 ID 比較。 |
| `scripts/run-live-intake-case.mjs` | 既有測試案例和結果驗收不能完整分開原文、工具提交／回執、Store reload、回覆及 Canvas；缺少新的混合例。 | 加入 INT-18，支援 JSON report、run/message/model/context、缺漏／多餘／重複 facts、分類預算、回執／重讀 IDs、revision、回覆 assertion、usage/time、診斷及 browser evidence 欄。 | 將驗收由「助手說已記錄」改成跨層證據對照；不新增 production 財務功能。 |
| 測試檔 | 缺少 trace privacy/diagnosis/revision chaining/refusal receipt 等覆蓋。 | 新增 `test/intake-observability.test.mjs`；擴充 `test/runtime.test.mjs`、`test/run-registry.test.mjs`。 | 覆蓋最少化資料、synthetic full trace gate、off switch、拒寫回執、跨工具 revision、UNKNOWN、多因及去重等。 |

**G01 直接相關檔案：** `src/advisor/intake-observability.mjs`、`src/advisor/runtime.mjs`、`src/advisor/chatgpt-plan.mjs`、`src/advisor/local-model.mjs`、`src/advisor/consent-managed-model.mjs`、`src/advisor/run-registry.mjs`、`src/server.mjs`、`src/persistence/conversation-store.mjs`、`src/platform/capabilities.mjs`、`scripts/run-live-intake-case.mjs`、`test/intake-observability.test.mjs`、`test/runtime.test.mjs`、`test/run-registry.test.mjs`。

## 5. 技術決策、替代方案及偏離

### 已採用

1. **沿用現有 `run-registry` event stream。** 不把 trace 放進財務 Store，不增加資料庫或長期遙測服務。
2. **trace 遮蔽為預設。** 儲存欄位路徑／數量、字串長度、狀態、IDs 和 revision；原始內容必須同時明確開啟 `full-synthetic` 且 provider 是 synthetic。回覆／工具錯誤不記自由文字錯誤內容。
3. **以獨立 evidence 診斷。** 可多因；沒有獨立預期與觀察證據不指控模型語意錯誤，輸出 `UNKNOWN`。
4. **保留 GPT-6.1 Terra low 和當前工具 loop。** 10 步限制沒有提高；沒有引入第二 LLM。Live 用量／配額失敗不當作品質通過或失敗。
5. **資料正確性由報告 evaluator 對 Store readback。** 模型文字不是保存證據；Canvas 刷新是再一層證據。

### 替代路線（未採用）

- 獨立 trace database／Ledger：會增加新的資料面、遷移及資料保留決策，違反 G01 的本機架構限制。
- 第二 LLM 當診斷器或 reviewer：可能重複相同語意錯誤、增加延遲及方案配額，且難以作為獨立根因證據；G01 要求 diagnostics 按 evidence，而非建立新對話分支。
- 只用固定 regex／模板判斷所有 intake 成敗：不足以識別所有自然語言；驗收器保留窄斷言，但不把它當通用理解機制。

### 偏離／限制

- INT-17 首次 G01 live replay 時月度 budget 工具回執尚未包含 Record IDs；在 INT-18 前修復 capability output。未重跑 INT-17，避免超過最多兩次 live replay 限制。
- 同一修復階段後加入逐呼叫 revision chaining 及拒絕 `tool_result` trace；兩案 live Trace 早於這項最後 runtime 修改，故其跨工具 revision before/after 只供歷史執行觀察，不能作最後版 live 證據。
- 完整 LLM 回覆品質沒有盲評；INT-17/18 JSON 的 reply checks 是 machine assertions，評語欄明示 `NOT_SCORED_BY_REGEX_ASSERTIONS`。
- G01 的 diagnosis tests 多以故障 evidence fixtures 驗分類，不代表對真正 Provider quota 或每類 Store corruption 都做過故障注入。

## 6. 實際測試命令及結果

| 類別 | 實際命令／操作 | 結果 | 分類及限制 |
|---|---|---|---|
| Offline 定向 | `node --test test/intake-observability.test.mjs test/runtime.test.mjs` | 41 passed，0 failed。 | 包括 trace 遮蔽、synthetic raw gate、off switch、診斷 fixtures、拒寫回執、partial save、混合收入／預算、重複呼叫和版本傳遞。 |
| 完整 unit/integration | `npm test`（由 `npm run verify` 呼叫） | 317 passed，0 failed。 | Node test suite；測試中含 synthetic backend/model/capability。 |
| Module/typecheck script | `npm run typecheck`（由 `npm run verify` 呼叫） | 108 個 JS module/source checks 通過。 | `scripts/typecheck.mjs` 明確表示**沒有配置 static TypeScript checker**；不可把它說成 TypeScript 靜態型別驗證。 |
| Backend / E2E | `npm run test:e2e` | `verify-demo.mjs`、`verify-conversation-facts.mjs` 通過。 | 本機 synthetic HTTP/backend flows；非 live 模型回覆盲評。 |
| Actual / consent / provider | `npm run test:actuals`、`npm run test:consent`、`npm run test:chatgpt-plan` | 全部通過。 | actual observation、consent gate 及 ChatGPT provider wiring/synthetic route。 |
| Build | `npm run test:built`（build + built demo/conversation checks） | 通過；build 檢查 108 個 module 並生成 runnable package。 | 不代表獨立部署或 migration test。 |
| 最終完整整合 | `npm run verify` | **exit 0**；317 tests passed、0 failed；E2E、Actuals、consent、provider、build 及 built checks 均通過。 | 最終執行在可連本機 Portless proxy 的環境。 |
| 受限環境首次驗證 | `npm run verify` | **exit 1**：`connect EACCES 127.0.0.1:1457`。 | Portless loopback 被 sandbox 擋住；不是 assertion failure。在允許 loopback 後以相同命令重跑通過。 |
| Live backend | `node scripts/run-live-intake-case.mjs --authorized-live-model --case=INT-17 --start-run=2026112801 --count=1 --full-synthetic-trace --report=docs/v4-rebuild/g01-live-int17-2026-11-28.json`；`node scripts/run-live-intake-case.mjs --authorized-live-model --case=INT-18 --start-run=2026112802 --count=1 --full-synthetic-trace --report=docs/v4-rebuild/g01-live-int18-2026-11-28.json` | 兩案各 1 個 synthetic plan、2 個對話回合；兩案 evaluator PASS。 | 受既有授權使用 ChatGPT 方案；總計 2 次完整 replay，已達 G01 上限。不再重播。兩份 JSON 保存逐 run Trace；完整 shell stdout/stderr 未另存。 |
| Browser Canvas | Chrome UI 開啟 INT-18 計劃，選「財務資料」、整頁刷新，再選「財務資料」。 | **PASS**：3 筆 facts、2 筆預算及逐字稿仍可見。 | INT-17 未做 browser refresh；本次沒有保存 screenshot，JSON 保存可見檢查結果。 |

**測試數字校正：** `23-G01-intake-observability-report-2026-11-28.md` 在驗收表一列仍寫 315，但同一文件測試段落與最終 `npm run verify` terminal output 是 317。這份 Snapshot 採用最終完整命令的 **317 passed / 0 failed**，並保留此文件 drift 註記，不把舊數字當第二次測試結果。

## 7. 成功與失敗合成案例證據

### 7.1 成功 Live：INT-18（本次 G01 新混合案例）

**合成輸入：**「本人每月收入 HKD 48,000，手頭現金 HKD 300,000；每月家用 HKD 8,000、交通 HKD 1,500；每年家庭旅遊預算 HKD 24,000。」後續回答：「家用和交通都是每月預算。」

**識別與 Trace：** Plan `plan-53dcae5e-c1db-4099-b464-3c2fa84d8cec`；Conversation `conversation-bb255405-3148-454b-9fbf-c3facdb2fb50`；Runs `run-0b6771f9-0bb2-4748-824b-c664daf8908c`、`run-bfbf8f6b-f491-4ad4-a319-a83e753f6262`。兩則原始 Message 均 `exactOriginalTextMatch=true` 且 `contextIncluded=true`。Model `chatgpt-plan / gpt-6.1-terra / low`。共 6 model calls、4 tool calls、1 forced continuation；步數最高 2/10，0 capability errors。工具順序：

```text
Turn 1: financial_facts.prepare_batch -> cashflow.capture_pending_expenses
Turn 2: cashflow.list_pending_expenses -> cashflow.record_monthly_budget_batch
```

**Tool receipt / revision：** facts batch 回執有 3 Fact IDs，accepted revision `rev-0001-ac3b29b9`；支出 capture 產生 2 個 capture IDs。第二輪 monthly budget receipt 有 2 個 Record IDs，版本 `rev-0001-ac3b29b9` → `rev-0002-9216d76a`。報告中 receipt 與 reloaded 的 5 個 ID 完全一致：

```text
Facts:
financial-fact-5385883e-68ce-4622-b77d-48f20b8b412b
financial-fact-05690fa8-8f4e-4ae0-9a49-1f9988d453a1
financial-fact-edd17dbd-2a75-4ee2-9ceb-00c41a281e50
Monthly budget records:
monthly-cashflow-427c7874-4cff-4776-86c9-df09f349779a
monthly-cashflow-283c852f-9b36-4618-9d7d-bb8175e2ced9
```

**Store 重讀：** revision 2；3/3 facts（本人收入 48,000 HKD、現金 300,000 HKD、年度旅遊預算 24,000 HKD）；2/2 monthly budgets（家用 8,000 HKD、交通 1,500 HKD）；unexpected facts 0。reloaded IDs 與 receipt IDs 一樣。Browser 刷新後上述 5 筆及逐字稿均可見。

**回覆證據：** 第一回合：「已記錄你的每月收入、手頭現金及每年家庭旅遊預算，日後可以修改。家用和交通開支已暫時記下，仍未列作預算或實際開支，也不會納入計算。請問家用和交通的每月金額，是預算還是實際開支？」第二回合：「你列出的月度分類預算已記錄在計劃中：家用 8,000 HKD、交通 1,500 HKD；各項仍分開保留，可在資料區修改或移除。下一步可以整理其他家庭資產或負債，例如物業、投資或貸款。」第一輪回覆來源為 model、第二輪為 `platform_template`；machine reply assertions 兩項 PASS，語意盲評 **未做**。

**耗時／用量：** Run 1 20.185 秒，Run 2 18.163 秒，合計 38.348 秒；6 個已開始／完成 model calls。trace 有 7 個 usage event，合計 437,166 input / 847 output tokens；usage event 與 call 數並非一對一，無法可靠分配到每個 call。方案美元成本／額度換算 **unavailable**。沒有 quota error。

### 7.2 成功 Live 但 receipt 對帳部分：INT-17

**合成輸入：**收入本人 52,000、太太 34,000、現金 980,000；每月本人使費 8,000、太太 7,000、家用 10,500、BB 日常 4,200、工人 5,200、租樓 17,500；年度旅遊 76,000；全部港元。第二回合回答以上月支出是預算。

**識別與 Trace：** Plan `plan-ff003b94-e730-4ab8-a74a-5f6dcaa26444`；Conversation `conversation-bdc55106-1166-4cda-a989-a170e9a5177b`；Runs `run-966ed1fa-ef36-4833-af13-d216e62aa1e1`、`run-fe49605e-b908-41af-9427-16904de7d696`。兩則原文 exact match 且 context included。Model `gpt-6.1-terra / low`；6 model calls、4 tool calls、**3 forced continuation events**（第一輪 2、第二輪 1），最高 2/10 步，0 capability errors。工具順序：facts batch + pending expense captures；次回合 list pending expenses + record monthly budget batch。Trace 的兩個 `run_terminated` 計數為 2 及 1；此處以保存 JSON 為準。原稿曾誤寫 4，4 是 INT-17 與 INT-18 合計值。

**保存和 readback：** 4/4 facts 均保存且唯一，6/6 budget rows 均重讀；revision 1 → 2，沒有 unexpected fact。Facts 的 readback IDs：

```text
financial-fact-edec526a-12be-4df4-987d-ce1da2ef5a8b
financial-fact-bb5648cf-d1e2-4b11-ac92-c2853a57e41c
financial-fact-4573dcf6-0ff2-47be-afcb-a407f8437087
financial-fact-975baf90-eb37-4bd5-b48c-c309e58d8bca
```

Store 重讀的 6 個預算 Record IDs 是 `monthly-cashflow-c520538d-523f-4e2f-9acd-642aacec002c`、`monthly-cashflow-7190a213-22e2-4816-8dd2-09911c298635`、`monthly-cashflow-c7ba0d7f-4968-421d-891d-834e263e2e5c`、`monthly-cashflow-9c2e23b1-ab4b-4a0a-8928-b759f5444669`、`monthly-cashflow-b7880f33-5ca2-48e7-8974-1ab7e357722b`、`monthly-cashflow-902c5640-4aa6-4bd6-97d7-cee007ab0a57`。

**回執限制：** 首輪 facts 工具回執有四個 fact IDs 及四個 planning receipt IDs。第二輪 budget `tool_result` 只回報 `resultType=monthly-cashflow-save`、status=saved、revision 2，沒有六筆 budget Record IDs；所以 `acceptedRecordIds` 與 `reloadedRecordIds` 只能對帳 facts，而不能證明 budget receipt-to-store IDs 一一一致。JSON 明確標 `receiptReconciliation.status=PARTIAL`。INT-18 前修復此回執問題，但沒有重跑 INT-17。此案未做 Canvas browser refresh。

**回覆證據：** 首輪表示四項財務 facts 和六項支出已分開記錄，支出未納入計算，詢問「預算還是平常實際開支」；次輪列出六項預算金額並引導下一步資產／負債整理。回覆斷言 PASS；不是盲評。Run 1 26.276 秒、Run 2 18.889 秒，合計 45.165 秒；6 model calls、4 tool calls；7 usage events 合計 418,159 input / 1,318 output tokens；計價 unavailable，未遇 quota error。

### 7.3 失敗 Offline 合成案例：平台拒絕收入寫入

**證據類型：** `test/runtime.test.mjs` 的 `typed platform validation failures return to the model for a clear follow-up`。此測試使用 synthetic model 及 mock catalog，不是 live LLM，也沒有實際 Store write/readback。

**輸入／提交：** 用戶合成文字「請記下我的月薪港幣 72,000 元。」模型提交 `financial_facts.prepare_batch`，欄位為 `as_is_monthly_income_self`、72,000 HKD monthly；stub capability 拋出 `CapabilityError(status=invalid)`，理由為平台無法從該句確定家庭月實收收入。

**可重建 Trace：**

```text
tool_call_submitted: financial_facts.prepare_batch (argument shape recorded)
tool_failed: capability_rejection, status=invalid
tool_result: resultType=capability-error, resultStatus=invalid,
             recordIds=[], dataVersionAfter=unavailable/null
reply_source: model
run_terminated: completed after model follow-up
```

**Tool receipt／持久狀態：** tool result 是拒絕，沒有 Receipt ID 或 Record ID；`result.conversationFactSave=null`。Mock catalog 在存檔前直接拋錯，因此本 fixture 未呼叫真實 Store；持久狀態 readback = **NOT EXERCISED**，不是聲稱經真 Store 證明資料不存在。

**回覆：**「這句只說了個人月薪，我需要先確認是不是家庭每月實收收入。」測試確認模型收到平台拒絕、該 write tool 從後續工具清單移除，並以聚焦問題收尾。這證明 runtime 將 reject 和 reply 串起，未證明 provider 實際出錯模式。

另有**歷史 live 失敗**：文件 21 記錄 INT-17 Run 8203 在預算澄清後只讀取待整理清單，六筆沒有轉成預算；其後加入特定續接邏輯並在後續重播成功。該歷史文件未提供可附的原始 Trace、逐筆工具 receipt IDs、完整 reply 文本，因此只作歷史 failure evidence，不把缺失資料補寫成事實。

### 7.4 診斷失敗映射 fixtures

`test/intake-observability.test.mjs` 測試用人工構造的 evidence 驗證 UNKNOWN、多因、quota 與下列 fault category：`context_missing`、`tool_not_selected`、`tool_parameter_mismatch`、`write_rejected`、`persistence_mismatch`、`duplicate_write`、`version_conflict`、`step_limit_exhausted`、`provider_error`、`provider_quota`、`reply_mismatch`、`canvas_mismatch`、`semantic_mismatch`。語意錯誤只有在同時提供獨立 expected/actual interpretation 時才分類；其他情況輸出 UNKNOWN。這是診斷函式合成 fixture，並非每種故障都在 live service 做故障注入。

## 8. Definition of Done 逐項狀態

| 原始 G01 完成條件 | 狀態 | 根據／缺口 |
|---|---|---|
| 相關 regression tests 通過，與環境／既有錯誤區分 | **PASS** | 最終 `npm run verify`: 317 passed、0 failed。第一次 loopback EACCES 是執行環境阻擋，允許 loopback 後通過。 |
| 全程可追蹤 Run/Plan/Message、model/prompt/context、tool、receipt、version、reply、termination、usage/time | **PARTIALLY VERIFIED** | 最終 source + Offline tests；兩次 live traces 在最後 revision-chaining 修正前執行，INT-17 budget receipt ID 缺失。 |
| 模擬故障能按證據定位，無證據為 UNKNOWN，可多因 | **PASS（合成 fixtures）** | 診斷 fixture 測試通過；每種真實 provider/store 故障注入未完成。 |
| 可區分部分成功、工具回覆來源及模板／模型回覆 | **PASS（現有案例）** | Trace 有 reply source；INT-18 兩個回合分別 model / platform_template；INT-17 partial receipt 有標記。 |
| 保存後 reopen/reload 的資料、ID、revision 正確 | **PASS（INT-18）；PARTIAL（INT-17 receipt）** | INT-18 5/5 ID 與 revision 1→2 對上；INT-17 facts 對上，但 6 個 budget IDs 缺原始 receipt。 |
| Canvas 實際 Browser refresh | **PASS（INT-18）；NOT VERIFIED（INT-17）** | INT-18 reload 後 3 facts、2 budgets、transcript 可見；INT-17 未做。 |
| 原有模型及 reasoning effort 不變 | **PASS** | 實測均 `gpt-6.1-terra / low`；adapter config `MODEL_ID`／`REASONING_EFFORT` 保留。 |
| 不新增對話特例或改變金融行為 | **PASS（G01 diff scope）** | G01 instrumentation 增加觀測／回執 ID，未加入新的語意分支；目前 dirty worktree 有非 G01 變更，不能整體歸屬。 |
| 可獨立停用／回退 | **PASS（off switch）；NOT VERIFIED（完整 code rollback）** | `NORTHSTAR_INTAKE_TRACE=off` runtime test 確認 run 繼續但 trace events 消失；未執行整體程式回退。 |
| 無資料遺失、敏感資料外洩或未授權架構替換 | **PASS（受測範圍）** | 僅合成案例；遮蔽測試通過；沒有 schema migration/DB/架構替換。不能推論未測的任意環境。 |
| 配額 failure 不當品質 pass/fail | **PASS（分類邏輯）；NOT VERIFIED（本次 live quota）** | quota fixture 分類為 provider_quota；本次兩個 live replay 均成功，沒有 quota failure。 |

## 9. 特例、固定回覆、債務、未確認根因與風險

### 現有特例與模板（本次保留）

- `normalizeMessage`（`local-model.mjs`）依階段處理模型輸出／工具格式；部分 phase 的答覆會由平台安全 fallback／template 收束。
- `resolve_cash_currency`：對單一已存現金項目作窄範圍幣別澄清續接。
- `financial_facts.set_expense_total_purpose`：只在既有每月開支總額、上一輪聚焦問題、來源文字和用途一致時更新用途；原金額與歷史版本保留。
- Current-state checklist 對照明確提及的 facts/budgets/pending expenses，必要時強制續接或一次修補漏項。
- run 最多一個 active run per server process；tool loop 上限 10；同一 run 重複的完全相同工具輸入會使用原結果。
- `run-registry` 是短期 bounded runtime record；機讀 JSON 才是本次保存的驗收 artifact，不能把短期 event retention 當永久監控方案。

### 主要技術債與風險

1. **來源項目完整度**：evaluator 可核對 fixture 的 Expected/Actual，但一般生產 run 沒有保存一套完整、獨立的 utterance item ledger。漏掉的租金未必會出現在錯誤工具呼叫中。不要用第二模型推論成「已解決」。
2. **Usage 對齊**：每 case 6 `model_call_started`，trace 內 7 usage events。總 usage 可加總，但 event-to-call mapping 與每次 call 精確 token 數 unavailable；實際方案成本亦 unavailable。
3. **INT-17 receipt**：月度預算保存數量與讀回正確，但初版 receipt 缺六筆 Record ID，無法證明一對一對帳；未重新 replay。
4. **Live 數量有限**：只有兩個案例各一次，沒有跨 run repeatability 或 Luna/Terra controlled comparison。
5. **語意評分有限**：機器斷言非盲評；不能證明自然程度、未來引導品質或多種客戶問法泛化。
6. **版本追蹤末端修正未 live**：逐工具 revision chaining 及 typed rejection result trace 已通過 Offline，但沒有新 live 證據。
7. **真實 quota/provider failure**：G01 兩個 live run 未出現 quota error。歷史文件 21 有 INT-03/07 quota 限制，但那是歷史執行，不是本次測試。
8. **Browser scope**：只在 INT-18 對當前 Canvas 刷新；沒有 INT-17、不同視窗寬度或跨重啟 backup/restore 的 Browser 驗收。
9. **Worktree attribution**：大量既有未提交變更與 G01 一起存在，未以 commit/worktree 隔離；需由外部 reviewer 審閱時以 source refs 和本報告清單界定 G01 範圍。
10. **舊報告數字漂移**：23 號文件驗收表為 315、最終執行是 317；本文件以 terminal 執行結果為準，後續文件需採單一 run artifact 來源。

## 10. 模型、呼叫、用量及耗時

| 項目 | 本次實測 | 未知／解讀界線 |
|---|---|---|
| Provider/model/effort | `chatgpt-plan` / `gpt-6.1-terra` / `low`（INT-17、18 相同） | 其他 provider 未作對照。 |
| 完整 live replay | 2 案、每案兩個用戶回合 | 已達原目標最多 2 次限制；沒有追加或 quota retry。 |
| Model calls | 6/case，合計 12；Run Registry 每 run 3 | model usage events 7/case，與 calls 非一對一；單次 attribution unavailable。 |
| Provider Responses API 成功回應 | trace 各有 7 個 `effective_prompt_fingerprint` 及 7 個 `model_usage` 事件；兩案共 14 個完成且有 usage 的 response。 | 外層 runtime 記 6 次 `model.complete`/case。**推論：** `chatgpt-plan.mjs` 有一條在「無 tool call 且回覆含 unsupported numeric claim」時，於同一 `complete` 追加 numeric-repair request 的分支；兩案第 3 個外層 call 各有兩組 fingerprint/usage，符合這條路徑。Trace 沒有獨立記錄 HTTP request start/failure，故所有網絡嘗試總數及未完成請求數 unavailable。不能把外層 call 數當成 provider request 數。 |
| Tool calls | 4/case，合計 8 | 每 run 2；各回合最多 2/10 步。 |
| Forced continuation | INT-17 共 3；INT-18 共 1；合計 4 | 這是 runtime trace event，不代表模型自行多次請求。 |
| Server run elapsed | INT-17 45.165s；INT-18 38.348s；合計 83.513s | 非用戶端完整 wall clock，也不含手動 Browser 驗證時間。 |
| Model usage events 加總 | INT-17 418,159 input / 1,318 output；INT-18 437,166 input / 847 output；合計 855,325 input / 2,165 output tokens | 依 trace 的 7 usage events/case 加總；event-to-call mapping unavailable。 |
| Provider quota/cost | 兩個 live run 未記錄 quota failure | 方案扣額、貨幣成本、額度消耗比例 unavailable。 |
| Goal tracker elapsed | 5,854 秒，約 1 小時 38 分（跨 G01 工作期間） | 不是 server execution latency，也不能從中推出模型成本。 |

## 11. 資料兼容性與回退

- **資料模型：** G01 沒有新增財務 Store schema、遷移、Ledger 或回填。Budget `recordId` 增加在 capability result；Message ID 是既有逐字稿資料 ID，現在由 conversation store 傳回給 run metadata。Trace schema 是 runtime event schema，非財務 record。
- **G02 WIP 資料兼容性：**目前部分對帳程式只讀取既有 run event 和 Store snapshot，經 run event 發佈診斷，不新增財務 Store entity 或 migration。離線測試覆蓋 synthetic readback；尚未以本機 service 重開或 Browser 驗證其部署／重載相容性，不能宣稱完整兼容驗收。
- **測試兼容：** 全套 build/e2e/backup-restore 相關驗證通過；INT-18 使用新的合成計劃存檔、reload，再以 Browser 刷新確認顯示。這不是所有歷史備份版本的完整兼容矩陣。
- **回退方式：** 可在服務啟動環境設定 `NORTHSTAR_INTAKE_TRACE=off` 並重啟，已由測試證明 run 繼續且 trace events 關閉。要移除程式時，只還原 G01 trace hooks、`intake-observability.mjs`、相關 trace-only adapter/run metadata、capability result ID exposure、驗收器擴充及 G01 tests；保留既有財務功能與其他 dirty worktree 改動。**完整 code rollback 沒有實際演練。**
- **G02 WIP 停用／回退：**`NORTHSTAR_INTAKE_RECONCILIATION=off` 或既有 `NORTHSTAR_INTAKE_TRACE=off` 可停掉 shadow trace；當前對帳模組測試驗證 off switch，不代表服務重啟已實測。完整刪除 G02 改動尚未演練；由於 `runtime.mjs`、`server.mjs` 和 replay script 也含原有 dirty changes，不可整檔回退，須按 G02 baseline 的差異逐項移除並重跑 regression。未修改財務 Store，所以沒有 G02 財務資料回填或逆向 migration。

## 12. 下一個 Goal 狀態與建議驗收

**G02 — Intake Item-to-Receipt Coverage Reconciliation** 是 G01 時提出的下一階段建議。之後工作樹已出現部分 G02 模組、trace hook、測試及 `G02-MIX-01` fixture；這些僅是未完成實作，沒有完整 regression、Live、Browser 或 Canvas 證據。依本次評審交接要求，G02 暫停於未驗證狀態；是否恢復及如何處理，交由外部評審決定。本報告不啟動 G03。

**原因：** G01 能看到目前送出的工具、回執及重讀狀態；但現在仍難證明客戶原文裡每個收入／支出／資產項目都有一個明確去向。INT-17 過去漏掉收支和回執 ID 的問題顯示「模型沒有提交」與「平台未保存」必須逐項拆開。先釐清這個缺口，比新增第二 LLM 或新資料架構成本低。

**依賴：** 外部架構評審先接受 G01 邊界；沿用 G01 trace、現有 fixture manifest、capability receipt 和 Store reload。不要引入新 Ledger、production conversation branch 或第二個模型作裁判。

**建議驗收標準：**

1. 以一個雙回合 synthetic mixed case 的獨立 fixture manifest 列出原文 spans 與預期項目；不把 manifest 寫成財務 Store 新 entity。
2. 逐項比較原文→模型提交→平台接受／拒絕→Store reload→Canvas visible。每個預期項目只可為 saved、pending/unknown、rejected 或 unexplained；缺失不可靜默 pass。
3. 注入一項拒寫及部分成功；另覆蓋重送冪等、一次修正和轉話題。舊 facts IDs、預算／實際及 unknown 欄位要保留正確。
4. 回覆只聲稱 receipt + reload 能證明的資料；答覆不重問已保存的數字，並追問一個真正阻礙下一步的缺項。
5. Offline backend 所有 exact ID/value/category/version assertions 通過；同一個新合成案例經 Browser reload；明確標語意品質未盲評或由獨立評審評分。
6. 若有配額和授權，最多兩次 live replay；記錄每 call latency/use，quota failure 不重試、不算品質結果。模型與 effort 保持固定以免混淆因果。

## 13. 供評審的 Source、Function、Test 及 Commit Reference

**Commit reference：** 起始與目前 `HEAD` 均為 `8047f2f016800dc1f62c06da82411a93e94ca6b7`；G01 尚未 commit。因工作樹有 G01 及其後的未提交修改，以下以檔案和 function／event 名稱定位，不以容易漂移的行號界定變更歸屬。

| 題目 | 主要參考 |
|---|---|
| HTTP/provider/context/Message ID | `src/server.mjs`：`resolveConversationTurnId`、intent route、source fingerprint 與 run metadata；`src/http/response-compression.mjs`：HTTP response compression。 |
| Trace schema、masking、diagnosis | `src/advisor/intake-observability.mjs`：`diagnoseIntakeRun`、`summarizeToolArguments`、`summarizeToolResult`、`safeTraceFailure`、`buildContextTrace`；`NORTHSTAR_INTAKE_TRACE` off switch。 |
| Agent/tool/runtime trace | `src/advisor/runtime.mjs`：`recordDiagnosticTrace`、`createFrameworkModel`、`makeAgentTools`、`model_call_started`、`tool_call_submitted`、`tool_result`、`tool_step_limit_exceeded`、`run_context`、reply source。 |
| Model settings and adapter | `src/advisor/chatgpt-plan.mjs`：`MODEL_ID=gpt-6.1-terra`、`REASONING_EFFORT=low`、provider metadata；`src/advisor/local-model.mjs`：`normalizeMessageCore`、`normalizeMessage`。 |
| Run terminal summary | `src/advisor/run-registry.mjs`：active run bound, retention defaults, event replay and `run_terminated` counts. |
| Tools and financial semantics | `src/platform/tool-directory.mjs`：`financial_facts.set_expense_total_purpose` schema；`src/platform/capabilities.mjs`：typed input validation and `cashflow.record_monthly_budget_batch` write receipt; `src/domain/monthly-cashflow-planning.mjs`：budget/actual rules. |
| Current data/version persistence | `src/persistence/local-store.mjs`：plan revision/receipt persistence; `src/persistence/conversation-store.mjs`：conversation turn, persisted Message IDs. |
| G01 live acceptance harness | `scripts/run-live-intake-case.mjs`：`INT-17`、`INT-18`、receipt/reload ID reconciliation and JSON report output. |
| G01 trace and diagnosis tests | `test/intake-observability.test.mjs`：trace privacy, off switch, UNKNOWN/multi-cause, injected failure categories and quota classification. |
| Runtime success/failure tests | `test/runtime.test.mjs`、`test/run-registry.test.mjs`：partial save, mixed intake, typed rejection, budget correction, idempotency, cancellation and event replay. |
| Test contract and commands | `package.json` scripts; `scripts/typecheck.mjs`：108 JavaScript module syntax/source checks; no static TypeScript checker is configured. |
| Historical findings | `docs/v4-rebuild/20-understanding-stage-acceptance-plan.md` cases; `docs/v4-rebuild/21-ai-native-intake-evaluation.md` earlier INT-03/04/07/17 runs, quota failures, corrections and scoring limits. |
| Saved G01 execution evidence | `docs/v4-rebuild/g01-live-int17-2026-11-28.json` and `g01-live-int18-2026-11-28.json` (synthetic data). |
| G02 WIP only; not G01 evidence | `src/advisor/intake-coverage-reconciliation.mjs` (`reconcileIntakeCoverage`, `evaluateIntakeCoverageManifest`); current G02 additions in `src/server.mjs`, `src/advisor/runtime.mjs`, `scripts/run-live-intake-case.mjs`; `test/intake-coverage-reconciliation.test.mjs`; held-out fixture `test/fixtures/g02-heldout-intake-manifest.json`. No G02 live/browser acceptance is recorded. |

### 評審結論建議

G01 已把主要執行鏈的 trace、回執對帳及 evidence-based 診斷做成現有架構內的小幅增量，未改模型或金融計算。最有力的端到端證據是 INT-18 的 5/5 Record ID 對帳、revision 1→2 和 Canvas 刷新。主要未解風險是生產 run 沒有逐一解釋來源中每筆資料的完整度、INT-17 初版 receipt 缺 ID、revision trace 最終修改未 live、usage event 無法逐 call 對齊，以及回覆品質仍未盲評。外部評審亦應審視第 2.1 節列出的 G02 WIP 架構邊界、隱私影響及尚未有的 Live/Canvas 證據，決定是否恢復或退回該未完成工作；在評審前不啟動 G03。

**本報告的完成判定只評估 G01。** 後續出現的 G02 工作樹改動已在第 2.1 節披露，但不改寫 G01 的歷史測試結果，也不代表 G02 已通過驗收。等候外部評審；不自行開始 G03。
