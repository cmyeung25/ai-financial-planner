# North Star V4 — G03-L0 External Architecture & Readiness Review

**日期：** 2026-12-03（Asia/Hong_Kong）  
**工作性質：** 唯讀證據整理；本次沒有修改程式、執行測試、呼叫 Live Provider 或開始下一個 Goal。  
**評審結論：** Provider request/count/bytes pre-send guard 在已測 ChatGPT Plan adapter 路徑中有證據支持；Input Token Hard Cap 未保證；最新隔離 preflight 的 Live readiness 為 BLOCKED。現在的 Consent／Availability 狀態無法由已停止的測試服務重新確認。

> 證據分類：**歷史實測**是既有 L0 artifacts 記錄的實際執行；**Source Inspection**是本次唯讀檢查目前 Repository；**合成測試**使用 Scripted Model 或 mock fetch；**未驗證**不作成功推論。本次沒有 Live Provider Request。

## 1. Development Snapshot

| 欄位 | 觀察值 |
|---|---|
| Goal | G03-L0 — Provider Pre-send Budget & Live Readiness |
| 狀態 | 本次報告工作為唯讀；L0 implementation/offline/local acceptance 歷史上完成。Live readiness BLOCKED |
| HEAD / Branch | `8047f2f016800dc1f62c06da82411a93e94ca6b7` / `main` |
| 起始 HEAD | 同上；沒有新增 commit、push 或 reset |
| Worktree（報告建立前） | 180 個 `git status --short` 項目；72 個 tracked files，累計 diff `+10,447/-2,228`。這些包含 G01–G03 既有 WIP，不能全算成 L0 |
| L0 起始工作樹 | 72 個 tracked files，`+9,998/-2,218`，另有 untracked WIP；起始 artifact 在下方索引 |
| Store / Conversation | Store V14；Conversation Store v3；L0 沒有 Schema Migration |
| 預設模型與上限 | `gpt-6-luna` / `max`；Runtime tool-step cap 仍為 10 |
| 目前服務 | 唯讀檢查時間 `2026-12-03 02:57 UTC`（香港時間 10:57）；`portless list` 只有無關的 `edu-rpg-s16-visual-review.localhost:1355 → localhost:4590` alias；檢查 1377、15457、15458、4297 未見 listener。未對任何服務呼叫模型或 availability API |

工作樹數字是整體 checkpoint；本 Goal 只改動下列 budget 相關檔案／hunks。`src/advisor/intake-observability.mjs` 在 L0 開始前已是 untracked WIP。新報告檔本身是在上述 180 項觀察之後新增，屬文件，不是程式變更。

### L0 來源差異與 Hash

Baseline 與目前 Hash/bytes 取自 `evidence/g03-l0-final-audit-20261203-102202-0340ca17/source-delta-hashes.json`。`—` 表示該檔在 L0 baseline 不存在；`preexisting WIP` 代表該檔本來已 untracked。

| 檔案 | 分類 | Baseline SHA-256 | 目前 SHA-256 | bytes |
|---|---|---|---|---:|
| `src/advisor/provider-request-budget.mjs` | L0 新增 | — | `C026ED839632F3D3FECF1E4E9C5CBC493E539C901504F8E046AA30A6744B9182` | 14,669 |
| `src/advisor/chatgpt-plan.mjs` | L0 修改 hunks | `9FB298F43A78FB0BFB7E0F4B51D58537DB2C090F6A201BE0823885B7143A675B` | `B29B837ED7403076C9CD3966056BDAF19300FF2B6026C1E0124A4E115D8475A6` | 50,783 |
| `src/advisor/intake-observability.mjs` | 修改既有 untracked WIP | `9B6FB34668FD86719496928AF7510C43AD959B7EAF28A06B0C13BFD712A62D71` | `3C3207F626064E9E84A144ED14E6DB348FDD4B3042A3DD196A441365DA512CFE` | 11,047 |
| `src/advisor/run-registry.mjs` | L0 修改 hunks | `6ED2D0C4479909C1CE40582F2184803E387F9F135F7CDD2F6F171A43C2DA86B6` | `24C85CAE67201879745FB3FA7B912ED944C7395792E519E6996AF3B6E1C386AD` | 14,110 |
| `src/advisor/runtime.mjs` | L0 修改 hunks | `3BDCDAFBD029BD8CDCCD358C50DCE36CAA57BA2B66ECC6EB16C579011A4D7841` | `9D1CD2FDA5DE2A0677277778E2C5B4B955A24DB2FC0C70736B8F4095F307D6E0` | 149,673 |
| `src/server.mjs` | L0 修改 hunks | `FB8C9E804E56220A7C04AA5BD820F55A6AD0570D3FB24B7EDD74AACAABF6F4A4` | `DB78A07031C3F4366735D1078D56709794BA53D0E511795033FA16E2F4E5B7F4` | 152,141 |
| `scripts/verify-g03-l0-provider-budget-http.mjs` | L0 新增 | — | `FBFA4EEACDA235F97F20C41ADEE8602A328A9CD55B972B1CF4AC187194FEEAB3` | 13,456 |
| `test-support/g03-l0-provider-budget-model.mjs` | L0 新增 Scripted fixture | — | `8268DFBECBE7DF047D1776CBDAB428DEB59FF169B04D06F4994A17E727DFC849` | 4,571 |
| `test/provider-request-budget.test.mjs` | L0 新增 | — | `881829E0C30FF4FE561175AB25858E45103686D5B07CFB79352F94FB02E962A5` | 7,416 |
| `test/chatgpt-plan.test.mjs` | L0 測試增修 | `CEB01BCB5800BF51D6307D98F59FD1CD225E616DC692E187592F05FE16E318A3` | `1E5419E8E12967FBB8753E3BEEAD64273B4DB69B2E125938B0A8D10A4BAA45BF` | 55,167 |
| `test/run-registry.test.mjs` | L0 測試增修 | `313B34FFBF8FB6F0547F01EC24AA3AB971F2DED1549589371F45992314611A6B` | `C37FF40F6774B339E9187BD64B72DCE6D7661026497A90F385486159A77A1779` | 12,709 |
| `test/runtime.test.mjs` | L0 測試增修 | `E88F51C51400B5664E23EF6FA372B24FF18E5BBA90EB5349EB9E2F78BC156AD0` | `12E0F5667BE01CB75CCE7535300C71E31F9233541D7188A67ABB5B5751C13E11` | 74,567 |

### Before / After 與責任

| Function / 模組 | Before | After |
|---|---|---|
| `createProviderRequestBudgetLedger`（新） | 沒有 per-Run provider request ledger | 同步預留 request slot/bytes；追蹤 adapter attempt、reservation、fetch dispatch、response、usage、closed/unknown 狀態 |
| ChatGPT Plan adapter 的 `sendResponsesRequest` | 不會在每個 Responses fetch 前統一檢查整個 request body 的 Run budget | JSON body 序列化後計算 UTF-8 bytes，先 `reserve`；再檢查 abort/ledger 並標記 dispatch，之後才呼叫 `fetch`。Numeric repair 走同一入口 |
| `createRunRegistry` | 管理 Run/event/cancel/terminal，未持有此 request ledger | 每 Run 建立獨立 ledger，交給 runtime/adapter；Run terminal 或 abort 時關閉 |
| `createFrameworkModel` / `runFrameworkTurn` | SDK wrapper 可能將 budget rejection 變成一般模型錯誤，落入一般恢復路徑 | 保留 typed `provider_budget_exceeded` 並向上傳遞，避免語意重試或把 pre-send 拒絕誤標成 Provider incomplete |
| Server `startBackgroundRun` 終局組裝 | 一般模型錯誤回覆路徑 | 對 budget boundary 明確說明沒有再送請求，並以 Store receipt/readback 列出已保存成果；SSE 與持久 Assistant 使用相同終局文字 |
| `safeTraceFailure` / intake trace | 無專屬 budget rejection label | 增加 bounded、安全的 `provider_budget_exceeded` 診斷類別；不記完整 prompt/憑證/reasoning |

沒有新增財務寫入權限、意圖 keyword router、模型呼叫、Schema migration 或 Strict Reply Contract 改動。Skill activation 沒有獨立於原有 `MAX_TOOL_STEPS = 10`：Source 中 meta tool 與 platform tool 都經共同 `steps > maxToolSteps` 檢查。因此 `advisor.activate_context` 也計入既有 10-step cap。

### Feature Flags 與資料相容

L0 記錄的隔離 Preflight flags：`expensePurposeScopeV2=false`、`harnessReliabilityV1=false`、`harnessMinimalContext=false`、`explicitMonthlyBudgetForceMode=shadow`、`skillHarnessV1=false`、`advisorContextActivationV1=false`、`replyContract=strict`。Budget limits 是 Runtime config，非新的 user-facing feature flag。Store V14 / Conversation v3 保持不變，不需資料轉換。回退需按 L0 baseline manifest 逐檔/逐 hunk 還原，保留 G01–G03 其他 WIP；不可 `git reset`、`git clean` 或整檔覆蓋大型 dirty 檔案。

### 歷史 Evidence Integrity

L0 最終檢查於 `2026-12-03T02:06:19.956Z` 比對歷史 manifest：222 checked、222 unchanged、0 changed/missing。SK0/SK1/A3R 的歷史產物以只讀方式重用；本次 regression/L0 產物使用各自新的 timestamp/run-id evidence 目錄。此結論只覆蓋該 222-file manifest 及明列的 artifacts；沒有對 manifest 以外每個歷史檔案另作全域 hash。

## 2. Provider Budget Architecture

```mermaid
flowchart LR
  U[User / Browser] --> S[Server API + SSE]
  S --> RR[Run Registry<br/>per-Run ledger]
  RR --> RT[Advisor Runtime / Agents SDK<br/>10 tool-step cap]
  RT --> A[ChatGPT Plan adapter]
  A --> SER[Serialize complete Responses JSON]
  SER --> L[Request Ledger<br/>atomic reserve + byte/count caps]
  L -->|allowed| F[fetch Responses endpoint]
  L -->|denied before fetch| E[typed provider_budget_exceeded]
  F --> P[Provider response / usage]
  P --> A --> RT
  RT --> CAP[Allowlisted Platform Capabilities]
  CAP --> FS[Local Store V14<br/>Receipts / Revisions]
  FS --> S
  E --> S
  S --> CS[Conversation Store v3<br/>persisted final Assistant]
  CS --> U
  S -->|same terminal response| U
```

### Request lifecycle

1. 每次 Runtime model call 可能產生零個或一個以上的 Adapter attempts。Adapter attempt 先取得 `adapterAttemptId`，標記 phase、是否 repair，再建立完整 Responses body。Runtime Call 不等於 HTTP request。
2. Adapter 對即將傳送的完整 request JSON 做 `JSON.stringify`，以 UTF-8 `Buffer.byteLength` 計算實際序列化 bytes。完整內容包含 system/instructions、messages、tool schemas、tool results、numeric repair instructions 及其他 JSON 欄位。
3. 在 network `fetch` 前同步呼叫 Run-local ledger `reserve`。同步更新 request slot、單次 bytes、累積 bytes；Node 同一 process 內的同步執行區段令並發 reserve 不會同時超額。Reserve 失敗則 typed error 回傳，`fetch` 不執行。
4. 成功 reserve 後，在 `fetch` 之前再檢查 signal/ledger 是否已關閉，然後 `markFetchInvoked`。若取消發生在預留後、dispatch 前，採保守拒絕且不退款已佔 slot。若已 dispatch 後才 timeout/cancel，無法證明 Provider 未收到請求，slot 不退款。
5. Provider response 可提供 status、request ID、response ID、usage。只把從真實 Provider response/header 擷取並驗證的 `x-request-id` / `response.id` 稱為 Provider ID。`runId`、`modelCallId`、`adapterAttemptId`、`reservationId`、本機 `provider-request-UUID` 都是 North Star 本機關聯 ID；不等於 Provider receipt。測試中的 `req_synthetic_l0_budget`、mock response IDs 也不是 Provider 證據。
6. 完整 response 的 token usage 必須可解析且欄位足夠才可對帳。Completed reply 若 usage unavailable，可用此 response 形成當前回覆，但 ledger 關閉，下一個 request 被阻止。沒有 response、timeout 或 usage outcome unknown 時，已 dispatch 的 slot 保留並關閉後續傳送。不得因 HTTP timeout 退款。
7. Numeric repair 是額外 Responses request，但仍由 `sendResponsesRequest` 計數、預留、套用相同 bytes/request limits。任何 retry 只有重新走同一 adapter send path 才受同一 Run ledger 約束；已有證據證明 no-response/unknown 後 retry 不再 dispatch。沒有證據支持 Provider SDK 內部在 fetch 以下自動重試的完整盤點，所以不聲稱涵蓋所有隱藏網路重試層。
8. Budget boundary 經 Runtime 保持 typed error，Server 不把它偽裝成模型語意錯誤或 Provider incomplete。Server 讀回已提交工具的 Store state：成功保存可繼續保留，將明確 budget 停止與已驗證保存項目一起持久化並送到 SSE。

Ledger 位於 process memory，scope 是一個 Runtime Run。它不是跨多伺服器的 distributed lock，也不在服務重啟後恢復中斷的 active Run。OAuth/refresh 與 model catalog requests 不屬於此 Responses inference ledger 範圍。

## 3. Token Cap 真實性

| 問題 | 證據支持的答案 |
|---|---|
| 發送前如何計 input tokens？ | 沒有經驗證相容於 Provider tokenizer 的 token counter。當前計算的是完整序列化 JSON 的 UTF-8 bytes |
| 是否覆蓋 system/messages/tool schema/results/repair？ | Request bytes 覆蓋完整序列化 Responses JSON，包含以上組件；bytes 不是逐項 tokenization |
| 是否證明 bytes 與 Provider usage 相容？ | 否。沒有 tokenizer 等價性或 conservative token upper-bound 證明 |
| 能否宣稱 Guaranteed Input Token Hard Cap？ | **不能** |
| 現有硬限制是甚麼？ | 每 Run 最多 24 個 Responses requests；每 request 2,097,152 bytes；累積 8,388,608 bytes。這是 request/byte hard cap，不是 token cap |
| Provider response / usage unknown 後？ | 已送出的 slot 不退還；unknown outcome 關閉 Run ledger，阻擋下一個 Responses request |

因此 Input Token Hard Cap 判為 **NOT VERIFIED / NOT IMPLEMENTED**。不可把 bytes、Runtime attempts 或 scripted usage 欄位換算成真實 Provider tokens、費用或延遲。

## 4. Failure Injection 與資料保存安全

原始 focused 命令：

```text
node --test test/provider-request-budget.test.mjs test/chatgpt-plan.test.mjs test/run-registry.test.mjs test/runtime.test.mjs
```

歷史結果 Exit 0，73 passed、0 failed、0 skipped。此 aggregate focused command 包含下表列出的 adapter/ledger assertions；除保存後 budget rejection 外，這些情境多數是單元／Adapter 層，並沒有各自跑完整 Server + Store + SSE + Browser。

| 注入案例 | Expected | 實際證據 / HTTP fetch | Store / Receipt / Revision / SSE / Terminal |
|---|---|---|---|
| 正常 request | reserve 成功才 fetch，usage 對帳 | Adapter/mock tests；Integrated write fixture 首 request 285,182 bytes，1 fetch / 1 mocked response | Integrated write 案例另列；正常單元 case 不涉及財務寫入 |
| 第 N+1 continuation 超額 | 拒絕前不得多一次 fetch | 測試明確驗證 N+1 normal continuation pre-fetch rejection；HTTP cap=1 的寫入案 fetch count 停在 1 | 單元 case 無 Store/SSE；整合案例有 receipt/readback/SSE |
| Numeric repair 超額 | Repair 需要新 slot；滿額時不得送出 | Adapter test：首 request 保留 slot，repair 第二次 request 被拒；第二次 fetch 不發生 | adapter-only，無 Store/SSE/terminal 整合證據 |
| retry 超額 / 無 Provider response | 已 dispatch 不退 slot，unknown 阻止 retry | Adapter test `a request with no provider response...`：第一次 fetch 可發生，後續 retry 不 dispatch；未得到 provider response | 無財務 Store/SSE；unknown 關 ledger |
| 同 Run 並發競爭 | reserve 數不得超過 cap | Ledger test：同步 atomic reserve；N+1 無 reservation | ledger-only；沒有 fetch、Store、SSE |
| Provider response 的 usage unknown | 不憑猜測補值；禁止下一 request | 測試：當前 completed response 可用於當前 reply，但 ledger closed；下一次 fetch 被阻止 | Adapter/ledger 層；無整合 Store/SSE case |
| cancel 後遲到 request | terminal/abort close 後不能再 dispatch | Run Registry/ledger test 驗證 closed ledger reject；已派送請求不能因 cancel 證明未達 Provider | 未為 L0 建立獨立真 Provider late-response 情境；沒有 Store/SSE 新證據 |
| 資料保存成功，下一次 request 被 Budget Guard 擋 | 保存不回滾；終局明確標 budget stop + 已保存數 | 合成 Runtime/HTTP/LocalStore；1 fetch，第二 adapter attempt fetch 0 | **PASS**：一筆記錄 durable readback、receipt、revision；SSE=持久 Assistant，terminal count 1，persistence verified |

### 關鍵 integrated case：Saved then budget-rejected

Case 原文：`請保存每月預算：家用 HKD 1,000。` 工具 proposal 由 `test-support/g03-l0-provider-budget-model.mjs` 提供，不是 Luna 自主生成。測試預設 per-run `maxRequests=1`、每次及累積 request bytes=2 MiB。

| 欄位 | 實測值 |
|---|---|
| Runtime / Adapter | Runtime attempt 1 通過；adapter attempt 1 reserve slot；Runtime attempt 2 / adapter attempt 2 在 `request_limit` 被拒 |
| HTTP mock | 第一次 body 285,182 bytes，`fetch` 1 次，mock response 1；第二次待送 body 274,183 bytes，但 pre-send 被擋，fetch count 維持 1 |
| 財務工具 / Record | `cashflow.record_monthly_budget_batch`；Record `monthly-cashflow-c070b9a9-9528-42e4-a0a0-67a202eb4102`；HKD 1,000、家用預算、2026-12 |
| Receipt / Revision | `planning-receipt-46627972-d335-43e2-b027-41d5152133de`；`rev-0001-66ebc854` |
| Store readback | `durableReadback=true`，record/receipt/revision 一致 |
| SSE / persisted Assistant | 同為 terminal `failed`，`persistenceStatus=verified`，單一終局；文字明說 Provider request 被上限阻擋，且 Store 已核實 1 項預算 |
| 回覆原文 | `【Provider 傳送上限】本回合已到達安全傳送上限，沒有再送出 Provider 請求。\n\n【平台保存核對】Store 讀回及保存回條已核實 1 項預算；詳情可在 Canvas 查看。` |

這證明在該合成整合 path 中，成功保存不會被 Budget Guard 誤報為未保存。Terminal status 是失敗，因本輪後續模型回合未能繼續；finance persistence 本身 verified。Browser 同一 named route refresh 後恢復對話並在 Canvas 顯示 HK$1,000 預算，見下方回歸表。

## 5. Live Preflight 與目前可用性

### 最新已保存的 preflight（歷史即時觀察）

Artifact timestamp：`2026-12-03T02:09:14.528Z`（香港時間 10:09:14），route `http://ns-g03-l0-readiness-503e0ae7.localhost:15457/`。當時 Portless child PID 31120、server PID 28772、served fingerprint `b04d7aa759d44202ba2c322c14626da3c93f181e8380e77114510fabd039de59`。隔離 store `.test-data/g03-l0-readiness-503e0ae7-epfbmy`、plan `plan-local-default`、revision 0；0 financial facts、0 cashflow records、0 pending captures、Conversation v3 0 messages。

| 欄位 | 當時 preflight 實測 |
|---|---|
| Provider mode / Model / Effort | ChatGPT Plan / `gpt-6-luna` / `max` |
| Timezone / as-of date | `Asia/Hong_Kong` / `2026-12-03` |
| Budget | 24 requests / 2 MiB each / 8 MiB cumulative；token cap `not_guaranteed` |
| Consent | required=true，granted=false |
| Connection / usage | connected=false，usageEnabled=false |
| Model availability | HTTP 409，`available=null`；需要先連接 ChatGPT；沒有呼叫 Provider |
| Inference / catalog request | 0 / 0 |
| 當時判定 | `BLOCKED_CONSENT_FALSE`；token cap 亦未保證 |

這是 12 月 3 日的 timestamped snapshot，**不是目前 Consent 狀態**。本次唯讀檢查時該隔離 service 已不在 Portless routes，且以上檢查 ports 沒有 listener；沒有呼叫服務或 Provider API 來重查，因此現在的 Consent、connection、usage、availability、budget environment **NOT VERIFIED**。不能使用 12 月 2 日舊 `Consent=false` 推斷本次，也不能將 12 月 3 日 historical false 當成現在仍 false。因本次要求禁止 Live call，沒有發送 inference。

### 同 instance Browser evidence

較後的合成 HTTP 案例於 route `http://ns-l0-budget-0e8e0f515b.localhost:15458/` 執行；Run `run-ef5d67b7-1a47-4730-a544-5c8366b0fcea`，Record `monthly-cashflow-54ca69ba-2df5-47c9-a0a6-c64096968a6c`，Receipt `planning-receipt-bf9c1c41-8f15-4eb7-a91c-029289551123`，Revision `rev-0001-e827beb3`。Browser refresh 後對話及 Assistant budget message 恢復，Canvas 顯示 HK$1,000 家庭預算。Portless runner PID 42872；application child PID 未另行擷取。這一個 Browser case 也是 synthetic fetch fixture、0 Provider inference calls；頁面有 offline-demo connection banner，不可當成 Live acceptance。

## 6. Regression、成本及功能影響

| Gate | 原始命令 | 結果 | 性質 / Evidence |
|---|---|---|---|
| Focused | `node --test test/provider-request-budget.test.mjs test/chatgpt-plan.test.mjs test/run-registry.test.mjs test/runtime.test.mjs` | Exit 0；73 pass / 0 fail / 0 skip | Unit/adapter；`evidence/g03-l0-focused-after-budget-boundary-20261203-095233-b29d9bd1/` |
| Full Verify | `NORTHSTAR_E2E_PORTLESS_PORT=15457 npm run verify` | Exit 0；13/13 verify steps；unit 417 pass / 0 fail / 0 skip；包含 H2C 10-case | `evidence/test-runs/full-verify-2026-12-03T01-59-36.695Z-d363f694-6e63-4b23-bb94-6e7a44108768/`；streamed evidence 於 `evidence/g03-l0-full-verify-streamed-20261203-095936-c73af151/` |
| HTTP / LocalStore | `node scripts/verify-g03-l0-provider-budget-http.mjs` | Exit 0；1 integrated synthetic save-then-budget-stop case PASS | `evidence/g03-l0-budget-http-final-20261203-095516-0938c342/` |
| HTTP + 同 instance Browser reload | 設定 `NORTHSTAR_E2E_PORTLESS_PORT=15458`、evidence directory、hold 120000ms 後執行同 script | Exit 0；mock fetch 1；Browser refresh 對話及 Canvas readback PASS | `evidence/g03-l0-budget-browser-same-instance-20261203-105300/`；child PID 未記錄 |
| G03-A2 forced-write shadow/enforce | `node scripts/verify-g03-a2-forced-write-ablation.mjs` | Exit 0；2 scripted HTTP/LocalStore variants PASS | `evidence/g03-l0-legacy-regressions-20261203-100342-703b0347/a2.console.log` |
| G03-A3 terminal | `node scripts/verify-g03-a3-runtime-terminal.mjs` | Exit 0；8/8 PASS | 同 regression 目錄下 `a3/` |
| G03-A3R terminal | `node scripts/verify-g03-a3r-terminal-cases.mjs` | Exit 0；3/3 PASS | 同 regression 目錄下 `a3r/a3r-terminal-cases.json` |
| G03-SK1 A/B/C | `npm run test:g03-sk1` | Exit 0；8 cases × 3 variants = 24 scripted cells PASS；Provider calls 0 | `evidence/g03-sk1-2026-12-03t02-04-49-389z-e1dbc15a-a61f-4f5a-b4f2-09fac34c7909/ablation-summary.json` |
| Historical evidence integrity | 執行已保存 verifier；原始 command line 未留存 | Exit 0 / summary PASS；222/222 unchanged，0 changed/missing | `evidence/g03-l0-legacy-222-final-20261203-100619-256a1816/legacy-222-integrity-g03-l0.json` |
| Browser preflight | Computer Use 開啟隔離 route 並 refresh | 觀察型 PASS：空白 plan；tool visibility NOT VERIFIED | `evidence/g03-l0-preflight-browser-20261203-100854-21ded2a7/` |
| Live Provider | 沒有呼叫 | **NOT RUN** | 沒有本次 Live evidence；不能評 Luna 行為 |

較早一次 Full Verify partial run 曾中止，不能算 PASS；最終完整 13/13 為後續成功執行。這份唯讀工作沒有重跑任何 command。

### SK1 A/B/C Context/Tool 數據（Scripted，不是 Provider Usage）

| Variant | Runtime attempts | 完整序列化 request bytes | Directory bytes | Schema bytes | Platform tool submissions | Provider calls |
|---|---:|---:|---:|---:|---:|---:|
| Full directory | 33 | 10,050,749 | 5,415,079 | 2,039,949 | 21 | 0 |
| SK0 lazy skill | 62 | 5,147,837 | 762,702 | 91,700 | 21 | 0 |
| SK1 one-step activation | 45 | 3,821,208 | 570,824 | 70,923 | 21 | 0 |

在這 8 個 scripted inputs 中，SK1 相對 SK0 少 17 Runtime attempts、少 17 tool submissions、少 1,326,629 serialized bytes；SK1 相對 full directory 少 6,229,541 bytes。這是 fixture 下的 request serialization/attempt 數，不能當 Luna 的 token、Latency、cost 或語意表現。Skill activation 佔既有 10-step cap；不是額外新增第 11 步。

沒有證據顯示 L0 增加額外模型呼叫或改動 tool authorization。Budget guard 會在原流程某個下一個模型 request 遇到上限時拒絕；這會限制本回合可繼續的模型 turn，對使用者形成部分完成的 UX。SK1 會增加一個 activation model/tool turn 的需求，相同 cap 下可能更早用掉預算；但目前無 Provider usage/latency，不能量化實際費用或 UX regression。

## 7. Final Review Decision

| 審查問題 | 判定 | 結論 |
|---|---|---|
| 1. Provider request hard cap 是否發送前執行？ | **PASS，限已驗證 adapter path** | Per-Run slot 在 `fetch` 前預留；超額 fetch count 不增。不是全產品所有 OAuth/catalog 網路流量的總 cap |
| 2. Numeric Repair / Retry 是否全受限？ | **PASS with boundary** | Numeric repair 走同一 adapter gate；已驗證未知 response 後 retry 被阻。沒有證明其他未經此 adapter 的隱藏 HTTP retry 層 |
| 3. Input Token Hard Cap | **FAIL / NOT GUARANTEED** | 沒有相容 tokenizer / 保守上界。只有 requests 與 exact serialized bytes hard caps；Provider usage 為回應後對帳 |
| 4. 新增 Provider cost 或 UX regression？ | **NOT VERIFIED** | 沒有 Provider calls，真實 cost/latency 不可用。安全地在 budget boundary 停止可能讓回合部分完成；保存後仍會明示已保存效果 |
| 5. Consent / Availability 是否滿足？ | **NOT VERIFIED（目前） / 歷史 preflight BLOCKED** | 12/03 02:09Z snapshot consent=false、connection=false、availability=null；本次 service 已不在 route，未重新查 Consent/Availability |
| 6. Full vs SK1 Live A/B 可否安全開始？ | **BLOCKED** | 本次未獲授權呼叫且禁止 Live；目前有效 consent/availability 未驗證，input token hard cap 未保證 |
| 7. 如何設公平 per-turn 預算？ | **設計建議，未驗證** | 同一 case 對 Full/SK1 使用相同 request/byte/token budget；先從兩者所需 Provider request 數的最大值加明確 repair/headroom，不採固定兩 request cap；Activation request 必須被共同 budget 預留，而不能對 SK1 單獨扣除。Token budget 只有在相容 tokenizer/可信上界後才可作硬門檻；否則明示僅 request/byte guard，不宣稱 token hard cap |
| 8. G03 Semantic / Advisor UX 還欠甚麼？ | **NOT VERIFIED** | 真實 Luna 對意圖、Skill selection、read/write、mixed budget/actual、跨輪澄清、自然買樓建議及 H2C Strict 下回覆完整度均未測。沒有 Live Semantic Acceptance |

### Live A/B budget 建議與限制

公平比較應先用相同合成 manifest 計出 Full 與 SK1 每個 case 各自必需的 inference request 數，再令兩個 variant 共用至少 `max(Full, SK1)` 的 request allowance，另把 numeric repair/必要 continuation 的 headroom 同樣給兩邊；逐案而非以全體平均設額。不要先硬設 2 次而令 SK1 因 activation 先天失敗。Bytes cap 同樣兩邊相等，測試以每回合累積 exact request bytes 守門。

目前沒有真實 usage，不能提出可保證的固定 token 數或成本預算。優先做 tokenizer/Provider usage 相容性可行性證明；若產品在明確接受 token cap 未保證風險下仍授權極小型 Live pilot，也必須限定 synthetic empty plan、共用 request/byte cap、最多案例與停止條件，並清楚標成 non-guaranteed token boundary。當前 review 禁止 Live，因此沒有執行此建議。

### DoD

| Definition of Done | 判定 |
|---|---|
| 每個 Responses request 在 fetch 前有 atomic per-Run reservation | **PASS（測試覆蓋的 Adapter path）** |
| 單 request 與 Run 累積 serialized JSON byte cap | **PASS** |
| Normal continuation、numeric repair、已測 retry 共享同一 ledger | **PASS（已測 path）** |
| Timeout/cancel/unknown 不退款；unknown 後停止 subsequent request | **PASS（adapter/ledger）** |
| 並發 reserve、per-Run isolation | **PASS（process-local）**；跨 process coordination 未實作 |
| 已保存財務資料遇後續 budget rejection 仍正確呈現 | **PASS（synthetic HTTP/LocalStore/SSE/persisted/Browser）** |
| Full Verify、H2C、A2、A3、A3R、SK1 scripted regression | **PASS（均非 Live 語意驗收）** |
| 222 歷史 evidence integrity | **PASS，manifest 覆蓋範圍內** |
| Guaranteed input token hard cap | **FAIL / NOT GUARANTEED** |
| 最新有效 Consent、connected usage、model availability | **NOT VERIFIED** |
| Live Full/SK1 A/B 與 Luna semantic/advisor UX | **NOT RUN / BLOCKED** |

## 8. 風險、Rollback、下一步與 Evidence Index

### 主要限制與風險

- 沒有 Provider-compatible tokenizer，request/bytes cap 不能保證 input token ceiling。
- Ledger 是 in-memory/process-local，非 distributed quota；active Run 不跨程序復原。
- Dispatch 後 timeout/cancel 或 Provider response/usage unknown 時只能保守消耗 slot 並停止後續 request，可能令回覆不完整。
- OAuth、refresh、catalog 等不屬 Responses inference ledger，因此不能宣稱所有 OpenAI network request 都受同一 cap。
- Latest Live Consent/Availability 未檢；歷史 Preflight 不能代表現況。
- Browser tool visibility 的 preflight artifact 讀取錯 property，該項 NOT VERIFIED；同 instance 的保存/Canvas reload synthetic case 有另一份證據。
- Strict Response 仍限制自然顧問文字；L0 沒有處理 advisor UX 或 semantic acceptance。

### Rollback

沒有 Store/Conversation migration。需要回退時，依 `evidence/g03-l0-20261203-004141-1fd1317d/baseline-manifest.json` 與 baseline source copy，逐檔/逐 hunk 還原 L0 新增 ledger、adapter gate、Run 注入、Runtime typed boundary、Server response 組裝及對應測試。保留其他 Goal WIP，先比對 hash；本次沒有執行 rollback。

### 下一個最有價值的工作建議（僅供評審，不啟動）

建議先定義一個狹窄的 `G03-L1 Token Accounting Feasibility & Live Readiness`：

1. 證明 tokenizer 與實際 Responses payload encoding 的相容性，或作出「不可保證 hard input token cap」的明確產品決策。
2. 經使用者流程在新隔離 service 驗證當下 consent/connection/usage/model availability，確認 served fingerprint、plan/store 同一 instance；不自動授權。
3. 再制定 Full/SK1 共用 request/byte/token budget 與 stop rule，包含 activation/repair headroom。
4. 通過 readiness gate 後才另行授權最多兩個合成 Live A/B cases，分開評分 Semantic、Execution、Persistence、Response Quality 和 Cost；不得以 request bytes 代表 token。

### Evidence Index

- L0 起始 baseline manifest / source copy：`docs/v4-rebuild/evidence/g03-l0-20261203-004141-1fd1317d/baseline-manifest.json` 與 `baseline-source/`
- L0 最終 source hash：`docs/v4-rebuild/evidence/g03-l0-final-audit-20261203-102202-0340ca17/source-delta-hashes.json`
- Provider request budget module / adapter / runtime / server：`src/advisor/provider-request-budget.mjs`、`src/advisor/chatgpt-plan.mjs`、`src/advisor/run-registry.mjs`、`src/advisor/runtime.mjs`、`src/server.mjs`
- Focused tests：`test/provider-request-budget.test.mjs`、`test/chatgpt-plan.test.mjs`、`test/run-registry.test.mjs`、`test/runtime.test.mjs`
- Save-then-budget-reject integrated case：`docs/v4-rebuild/evidence/g03-l0-budget-http-final-20261203-095516-0938c342/`
- Same-instance Browser reload supplement：`docs/v4-rebuild/evidence/g03-l0-budget-browser-same-instance-20261203-105300/browser-reload-supplement.json`
- Historical read-only Provider preflight：`docs/v4-rebuild/evidence/g03-l0-preflight-browser-20261203-100854-21ded2a7/preflight.json`
- Full verify：`docs/v4-rebuild/evidence/test-runs/full-verify-2026-12-03T01-59-36.695Z-d363f694-6e63-4b23-bb94-6e7a44108768/`
- G03 legacy regression commands/evidence：`docs/v4-rebuild/evidence/g03-l0-legacy-regressions-20261203-100342-703b0347/`
- SK1 A/B/C summary：`docs/v4-rebuild/evidence/g03-sk1-2026-12-03t02-04-49-389z-e1dbc15a-a61f-4f5a-b4f2-09fac34c7909/ablation-summary.json`
- 222 historical evidence integrity：`docs/v4-rebuild/evidence/g03-l0-legacy-222-final-20261203-100619-256a1816/legacy-222-integrity-g03-l0.json`
- 完整先前 L0 execution report：`docs/v4-rebuild/G03-L0-provider-pre-send-budget-snapshot-2026-12-03.md`

## 總結

現有架構已用可核對的 pre-send request reservation 限制 ChatGPT Plan adapter 中的 Responses request 次數和完整序列化 bytes；Repair 及已測 Retry 同樣使用此路徑。保存成功後遇下一次 budget rejection 的整合案例能在 SSE、持久對話與 Canvas 保留正確保存事實。

然而，這不等於 Input Token Hard Cap，也不等於 Live cost cap；沒有 Provider-compatible tokenizer，真實 Luna 語意/顧問能力沒有本次驗收。歷史 preflight 明確 BLOCKED；現在 Consent/Availability 又未能重新讀取。故 Full vs SK1 Live A/B **目前不能宣稱已安全就緒，狀態 BLOCKED**。G03 Semantic/Advisor UX 仍需獨立 Live acceptance。此報告完成後停止，等待外部 Architecture Review。
