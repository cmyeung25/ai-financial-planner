# North Star V4 — G03-L0 Provider Pre-send Budget & Live Readiness

**外部架構評審 Snapshot & Execution Report**  
日期：2026-12-03（Asia/Hong_Kong）  
狀態：**L0 implementation and offline/local acceptance complete; Live readiness BLOCKED**  
本報告只整理 G03-L0 的實際程式及證據；沒有修改以外的新功能、沒有 Live inference、沒有開始 G03-S3/G04。

## 執行摘要

G03-L0 為每個 Runtime Run 加入獨立 Provider request ledger。ChatGPT Plan adapter 在送出每次 Responses API request 前，先對**完整序列化 request JSON**量度 UTF-8 bytes，原子預留 request slot，並在 `fetch` 前檢查單次及本 Run 累積 byte/request 上限。正常模型回合與 numeric-repair request 都經同一個 gate。Provider response 或 token usage 不明時，不再送後續 request。Ledger 同時記錄 adapter attempt、fetch dispatch、可觀察 Provider response、usage reconciliation，避免把 Runtime call 誤算成 Provider request。

完整 Runtime/HTTP/LocalStore 測試曾找出一項問題：資料保存並讀回成功後，下一模型回合被 request budget 在 `fetch` 前拒絕；Agents SDK 把錯誤包裝，Runtime 曾把它當作一般模型中斷。修正後，typed `provider_budget_exceeded` 能穿過 SDK、Runtime、Server 回覆組裝及終局持久化。SSE 與持久化 Assistant 回覆明確說出 Provider 傳送上限，同時列出 Store 已核實保存的資料。此例用全 mock 的 `fetch`，不是 Live Provider 證據。

**Token hard cap 未達成。** 目前沒有經驗證、與 Provider 相容的 tokenizer 或可證明的保守 token 上界。因此平台只能硬性限制 request bytes，並在 response 後核對 Provider usage；若 usage 不明則停止後續 request。Preflight 亦顯示這個全新隔離服務沒有使用者授權的 consent、未連接 ChatGPT，model availability 為 `null`。Live inference 沒有執行，且仍應保持 BLOCKED。

## 1. Development Snapshot 與來源完整性

| 欄位 | 實際值 |
|---|---|
| Goal | G03-L0 — Provider Pre-send Budget & Live Readiness |
| 狀態 | L0 功能及指定離線／本機驗收完成；Live readiness 未通過並維持 BLOCKED |
| 起始與目前 HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7` |
| Branch | `main` |
| Commit | 沒有新增 commit；沒有 push |
| 起始 dirty tree | 72 個 tracked 檔案已修改，`+9,998/-2,218`；另有既存 untracked G01–G03 WIP |
| 最後檢查 dirty tree | 180 個 `git status --short` 項目；72 個 tracked 檔案差異為 `+10,447/-2,228`。這是多個歷史 Goal 的合併工作樹，不可全歸因於 L0 |
| Store / Conversation | Store V14；Conversation Store v3；沒有 schema migration |
| 執行模型設定 | `gpt-6-luna` / `max`；10 runtime tool-step cap 保持不變 |

G03-L0 開始時已保存 source/working-tree manifest 及選定來源檔案副本：[`baseline-manifest.json`](evidence/g03-l0-20261203-004141-1fd1317d/baseline-manifest.json)。起始時間 `2026-12-03T00:41:44.468Z`，HEAD 與目前相同。最後選定檔案 hash 對照在 [`source-delta-hashes.json`](evidence/g03-l0-final-audit-20261203-102202-0340ca17/source-delta-hashes.json)。歷史 Evidence Integrity 檢查 222 個檔案，222 unchanged、0 changed/missing：[`legacy-222-integrity-g03-l0.json`](evidence/g03-l0-legacy-222-final-20261203-100619-256a1816/legacy-222-integrity-g03-l0.json)。沒有 reset、clean 或覆寫舊 evidence。

### 相對 L0 baseline 的選定來源差異

Hash 是 SHA-256；大型既存 WIP 檔案中只有相關預算／錯誤傳遞 hunks 屬於此 Goal，整份檔案差異不應全算作 L0。

| 檔案 | Baseline SHA-256 | 目前 SHA-256 | 分類及主要責任 |
|---|---|---|---|
| `src/advisor/provider-request-budget.mjs` | 新增 | `C026ED839632F3D3FECF1E4E9C5CBC493E539C901504F8E046AA30A6744B9182` | L0 新增 ledger；reserve、dispatch、response、usage、stop 狀態 |
| `src/advisor/chatgpt-plan.mjs` | `9FB298F43A78FB0BFB7E0F4B51D58537DB2C090F6A201BE0823885B7143A675B` | `B29B837ED7403076C9CD3966056BDAF19300FF2B6026C1E0124A4E115D8475A6` | 序列化與送出前預算 gate、repair 計數、usage/response trace |
| `src/advisor/run-registry.mjs` | `6ED2D0C4479909C1CE40582F2184803E387F9F135F7CDD2F6F171A43C2DA86B6` | `24C85CAE67201879745FB3FA7B912ED944C7395792E519E6996AF3B6E1C386AD` | 每 Run 擁有 ledger；run terminal/cancel 關閉 ledger |
| `src/advisor/runtime.mjs` | `3BDCDAFBD029BD8CDCCD358C50DCE36CAA57BA2B66ECC6EB16C579011A4D7841` | `9D1CD2FDA5DE2A0677277778E2C5B4B955A24DB2FC0C70736B8F4095F307D6E0` | Runtime 注入 ledger；辨認並傳遞 budget boundary，不把它當語意失敗重試 |
| `src/server.mjs` | `FB8C9E804E56220A7C04AA5BD820F55A6AD0570D3FB24B7EDD74AACAABF6F4A4` | `DB78A07031C3F4366735D1078D56709794BA53D0E511795033FA16E2F4E5B7F4` | budget limits 注入及清楚、持久且可由 Store outcome 支持的終局回覆 |
| `src/advisor/intake-observability.mjs` | 起始時已是 untracked WIP；`9B6FB34668FD86719496928AF7510C43AD959B7EAF28A06B0C13BFD712A62D71` | `3C3207F626064E9E84A144ED14E6DB348FDD4B3042A3DD196A441365DA512CFE` | 既存 observability 檔案；擴充安全的 budget error 分類，並非新立完整觀測架構 |
| `scripts/verify-g03-l0-provider-budget-http.mjs` | 新增 | `453F060BDE71967A14150B8176175BFC0291574D7A31AD77D1CFE34FCF255A99`（13,899 bytes） | 合成 HTTP/LocalStore 驗證；增加 opt-in 短暫保留服務，供同一 instance Browser reload 驗收。原始 core delta manifest 先生成；本 hash 以 Browser supplement 為準 |
| `test-support/g03-l0-provider-budget-model.mjs` | 新增 | `8268DFBECBE7DF047D1776CBDAB428DEB59FF169B04D06F4994A17E727DFC849` | mock Responses payload/model fixture；不呼叫 Provider |
| `test/provider-request-budget.test.mjs` | 新增 | `881829E0C30FF4FE561175AB25858E45103686D5B07CFB79352F94FB02E962A5` | ledger fail-first 單元測試 |
| `test/chatgpt-plan.test.mjs` | `CEB01BCB5800BF51D6307D98F59FD1CD225E616DC692E187592F05FE16E318A3` | `1E5419E8E12967FBB8753E3BEEAD64273B4DB69B2E125938B0A8D10A4BAA45BF` | adapter request/repair/unknown/size/dispatch 測試 |
| `test/run-registry.test.mjs` | `313B34FFBF8FB6F0547F01EC24AA3AB971F2DED1549589371F45992314611A6B` | `C37FF40F6774B339E9187BD64B72DCE6D7661026497A90F385486159A77A1779` | run isolation、terminal closure 測試 |
| `test/runtime.test.mjs` | `E88F51C51400B5664E23EF6FA372B24FF18E5BBA90EB5349EB9E2F78BC156AD0` | `12E0F5667BE01CB75CCE7535300C71E31F9233541D7188A67ABB5B5751C13E11` | budget boundary 不被錯當 provider incomplete/semantic retry |

沒有改動 package/model 預設、financial tool 權限、Reply Contract、Skill selection、Schema 或資料 migration。當前 fingerprint `c496343f967f1b113c027ed8bda0905b7ee110618e1e71e66813d2ea396781d5`（187 files）與 Preflight served fingerprint `b04d7aa759d44202ba2c322c14626da3c93f181e8380e77114510fabd039de59` 使用不同 fingerprint 機制，**不能宣稱兩者相等或由此證明服務載入候選程式**。Preflight 的 served fingerprint 僅作該服務自身記錄。

## 2. 架構與責任界線

```mermaid
flowchart LR
  C[HTTP Client / Browser] --> S[Server: API + SSE]
  S --> R[Run Registry<br/>one ledger per Run]
  R --> RT[Advisor Runtime / Agents SDK<br/>10 tool-step cap]
  RT --> A[ChatGPT Plan Adapter<br/>serialize full Responses JSON]
  A --> L[Provider Request Budget Ledger<br/>atomic reserve + byte limits]
  L -->|reserved only| F[fetch /responses]
  F --> A
  A --> RT
  RT --> T[Allowlisted Platform Capabilities]
  T --> PS[Local Store V14<br/>receipts + revisions]
  S --> CS[Conversation Store v3<br/>terminal Assistant message]
  PS --> S
  CS --> S
  S -->|same terminal text/status| C
```

模型仍選擇是否提出 read/write tool proposal；Platform capability 層仍負責 allowlist、授權、payload、scope/version、保存及 deterministic finance。新 budget 層只管理一次可能產生 Provider request 的傳送成本，不代替模型的語意選擇，也不新增 financial write authority。Server 依 Store receipt/readback 組成已保存狀態；若後續 Provider request 被拒絕，明確回報 budget boundary 及已核實保存項目。

### 主要 Function Before / After

| Function / 模組 | Before | After | 決策與影響 |
|---|---|---|---|
| `createProviderRequestBudgetLedger`（新） | 無集中、按 Run 統計 Provider request 的 ledger | 建立同步 reserve 的 request slots/byte counters；記錄 adapter attempts、fetch invoke、response 與 usage；unknown outcome 或 terminal 關閉後拒絕下一次 reserve | 每 Run in-memory；只存安全 ID、phase、counts/status/byte/usage metadata，不存 prompt、憑證或 hidden reasoning |
| Adapter 內 `sendResponsesRequest` | 呼叫 fetch 後才觀測 request；numeric repair 可能是額外 request | 完整 body 序列化後先以 `Buffer.byteLength(JSON.stringify(body), 'utf8')` 量度，再 `reserve`；只有成功 reserve 且 ledger 尚 open 才可 `markFetchInvoked` 和呼叫 fetch。Repair 走同一路徑 | 實際限制 HTTP request payload bytes，不能推算 Provider tokenizer 的 token 數 |
| `createRunRegistry` | 管理 runs/events/cancel/terminal | create run 時建立獨立 ledger；供 runtime 取得；terminal/cancel close | 不同 Run 不共用 request counters；ledger 不跨 process/restart 持久化，因 active run 本身為 process-local |
| `createFrameworkModel` / `runFrameworkTurn` | SDK wrapper 可能使 budget rejection 變成 generic model failure，繼而走一般 recovery | 保存 typed `providerBudgetError`，框架完成/錯誤邊界攜帶原錯誤；遇 budget rejection 停止語意 recovery/再送 | 本 Goal 發現及修正的 integration defect；避免把本機未傳送請求誤報成模型 incomplete |
| `startBackgroundRun` / finalization path | 普通 failure/incomplete 回覆流程 | `provider_budget_exceeded` 用專屬 user-facing boundary；Store outcome 仍按 receipt/readback 生成；持久 Assistant、SSE terminal 文字和狀態一致 | 不會把已完成的工具保存回滾；不會宣稱下一輪 Provider request 已送出 |
| `safeTraceFailure` / intake trace | 無專門 budget failure label | 增加 safe `provider_budget_exceeded` 分類及 bounded reason | Trace 不放入整份 request body、access token 或 reasoning；現有其他 intake telemetry 不等於新的 request payload logging |

## 3. Provider Budget Contract

### 計數定義

- **Runtime model call**：Advisor Runtime 呼叫模型介面一次。Runtime call 可在 adapter 送出前被拒絕，因此不等於 Provider request。
- **Adapter request attempt**：ChatGPT Plan adapter 嘗試形成及送出一次 Responses API request，包括 numeric repair；即使未取得 reservation 亦會留下 attempt diagnostic。
- **Reserved Provider request slot**：bytes/limits 通過並原子預留的 slot。同步 reserve 在同一 JavaScript event-loop turn 改 counters；同一 Run 並發呼叫不會超額預留。達上限時 N+1 沒 slot。
- **Fetch dispatch**：成功 reserve 後、緊鄰 `fetch` 前標記。這是「請求曾交給 fetch」的本機證據，不是 Provider receipt。
- **Provider response**：fetch 回傳且讀到 response 的 observation；`x-request-id` / `response.id` 僅在真實 adapter 有 Provider 回傳時才是 Provider 證據。合成測試中的 `req_synthetic_*` / `resp_synthetic_*` 是 fixture 值。
- **Usage**：必須從 response usage 同時取得有效 input/output/total token 欄位才標 known。缺 usage 或結果不明會關閉此 Run ledger，阻止其後 request。

### Limits 與 hard cap 邊界

| 限制 | 預設／測試值 | 是否硬性 | 說明 |
|---|---:|---|---|
| Provider Responses requests / Run | 24；測試注入 1 | 是 | numeric repair、正常回合及經同 adapter 的重試共用 ledger |
| 單一 request JSON | 2,097,152 bytes；HTTP case 2,097,152 | 是 | 完整已序列化 Responses JSON UTF-8 byte count，含 system/instructions、tools、messages、repair 指令及其他 JSON 欄位 |
| Run 累積 request JSON | 8,388,608 bytes；HTTP case 注入 2,097,152 | 是 | 對 exact body bytes 累加 |
| Input token ceiling | 無可驗證的 ceiling | **否 / NOT GUARANTEED** | bytes 不是 tokens；只做 response 後 Provider usage reconciliation |

超限在 `fetch` 前拒絕；已 reserve 的 slot 不退還，尤其 fetch 已派送後 timeout/cancel/unknown response 絕不退還。預取取消或 ledger 關閉與 reserve 競速時也採保守拒絕；已 reserve 但未 dispatch 的 slot 可能仍佔 ledger，是保守過計數而非額外外送。未知 usage 不會用猜測值補算，且阻止下一個 Responses request。每 Run 的 ledger 為記憶體狀態，不支援跨 process 恢復 active Run。

目前 ledger 管的是 **Responses inference**。OAuth、refresh 及 `/v1/models` catalog request 不算入此 inference request cap；不執行 catalog 的 Preflight 中也沒有這些呼叫。這個範圍限制須在未來任何成本預算聲明中保留。

## 4. Fail-first 與核心 HTTP 案例

### Fail-first matrix

| 情境 | 驗收結果 | 證據 |
|---|---|---|
| N+1 一般 request / continuation | 第 N+1 adapter attempt rejected；`fetchCount` 不增加 | `test/chatgpt-plan.test.mjs`：`the per-run provider ledger rejects an N+1 normal continuation before fetch`；HTTP case 將 cap 注入 1 |
| N+1 numeric repair | repair 必須預留獨立 slot；滿額在第二次 fetch 前拒絕 | 同檔 `the numeric-repair request must reserve a second slot...`; mocked response request count維持 1 |
| retry / transport 無 response | 已派送 request slot 不退款；unknown outcome close ledger，retry 無法再 fetch | 同檔 `a request with no provider response...` |
| 同一 Run 的 reserve 競爭 | 同步 reserve 只有 cap 數量可成功 | `test/provider-request-budget.test.mjs`: `provider request slots are atomic...` |
| 多 Run 隔離 | 不同 Run 各自有 slot；沒有跨 Run 共用計數 | `each run owns isolated request slots...` 和 Run Registry 測試 |
| request 太大、累積超限、bytes 缺失 | closed/fail-closed；不 dispatch | `request and cumulative serialized-byte budgets...`; `missing or invalid byte measurement...` |
| usage 缺失或未知 | usage unknown；後續 request 被拒絕 | `an attempted request with unknown response or usage...`; completed response missing usage 同樣禁止後續 |
| cancel / terminal 後 late request | ledger closed，不能新增 fetch | Run Registry/Adapter close tests |

這些 tests 使用 mock fetch 或直接建立 ledger，證明 platform/adapter 的 deterministic gate，不證明 Provider、Luna 語意能力或實際 tokens。

### 同輪寫入後 budget rejection：完整真 HTTP + LocalStore

原文為合成句：`請保存每月預算：家用 HKD 1,000。` 模型輸出由本機 `test-support/g03-l0-provider-budget-model.mjs` fixture 提供；不是 Luna 自主選擇。

1. Runtime attempt 1 → adapter attempt 1，完整 request body **285,182 bytes**，保留 slot 1；mock fetch invocation 1，mock response 1。
2. Fixture 提交 `cashflow.record_monthly_budget_batch`；Platform 接受工具並正式保存 1 項 HKD 1,000 的家庭預算。
3. Store readback：Record `monthly-cashflow-c070b9a9-9528-42e4-a0a0-67a202eb4102`；receipt `planning-receipt-46627972-d335-43e2-b027-41d5152133de`；revision `rev-0001-66ebc854`；`durableReadback=true`。
4. Runtime attempt 2 → adapter attempt 2，被 `request_limit` 拒絕，`fetchInvoked=false`；總 mock fetch 仍是 1，沒有第 2 個 Provider response。
5. Server terminal 是 `error / failed`，但 `persistenceStatus=verified`；只有一個 terminal。SSE final 文字與 Conversation Store v3 中持久化 Assistant 完全一致：

> 【Provider 傳送上限】本回合已到達安全傳送上限，沒有再送出 Provider 請求。  
>  
> 【平台保存核對】Store 讀回及保存回條已核實 1 項預算；詳情可在 Canvas 查看。

本案例證明 budget boundary 不再被冒充成 Provider incomplete，且先前已提交的資料如實回報；它不證明任何自然語言理解品質。

Evidence: [`case-result.json`](evidence/g03-l0-budget-http-final-20261203-095516-0938c342/write-then-provider-budget-rejection/case-result.json), [`execution.json`](evidence/g03-l0-budget-http-final-20261203-095516-0938c342/execution.json), [`exit-code.txt`](evidence/g03-l0-budget-http-final-20261203-095516-0938c342/exit-code.txt)。完整服務測試使用 Portless HTTP route 及隔離 Store；所有 Responses `fetch` 被 mock。

## 5. Live Preflight 與 Browser 同 instance

Preflight 是唯讀、隔離的 Portless service：[`preflight.json`](evidence/g03-l0-preflight-browser-20261203-100854-21ded2a7/preflight.json)。

| 項目 | 觀察值 |
|---|---|
| Route | `http://ns-g03-l0-readiness-503e0ae7.localhost:15457/` |
| Portless child / Node server PID | 31120 / 28772 |
| Served fingerprint | `b04d7aa759d44202ba2c322c14626da3c93f181e8380e77114510fabd039de59` |
| Isolated store | `.test-data/g03-l0-readiness-503e0ae7-epfbmy`；plan `plan-local-default`；revision 0 |
| Data | 0 financial facts、0 cashflow rows、0 pending captures、Conversation v3 0 messages |
| Model / effort / timezone | `gpt-6-luna` / `max` / `Asia/Hong_Kong`；as-of date 2026-12-03 |
| Process flags | V2 false、H1 false、Minimal false、explicit budget force `shadow`、SK1 false、activation false、reply contract `strict` |
| Budget config | 24 requests / 2 MiB per request / 8 MiB cumulative；token cap `not_guaranteed` |
| Consent / connection | consent required=true, granted=false；connected=false；usageEnabled=false |
| Model availability | HTTP 409, `available=null`，因未連接 ChatGPT；沒有呼叫 Provider |
| Inference / catalog requests | 0 / 0 |
| Readiness | `BLOCKED_CONSENT_FALSE`，且 token hard cap 未保證 |

沒有代使用者同意或做連接，也沒有推論「quota 不足」或「模型不可用」。Preflight Browser 經同一 named route 開頁並 refresh；畫面仍是空白合成 Plan，沒有 financial data/message。Supplement: [`preflight-store-browser-supplement.json`](evidence/g03-l0-preflight-browser-20261203-100854-21ded2a7/preflight-store-browser-supplement.json)。瀏覽器 screenshot 只在工具結果中觀察，沒有另存圖檔；頁面工具目錄解析器讀錯 property，因此 `visibleToolkitIds:[]` 不代表沒有工具，具體 tool visibility **NOT VERIFIED**。

另外，HTTP case 在 Portless runner process hold 期間完成；Browser 於 hold 時段使用同一 named route refresh，重新開啟 Canvas「財務資料」。Refresh 後原對話和 Provider budget final 仍出現，Canvas 顯示 1 項「家用及家庭開支」預算 HK$1,000.00，與該次 invocation 的 Run、Record、Receipt、Revision artifacts 相符。E2E helper 的 Portless runner PID 有記錄；應用程式子 PID 未獨立擷取。這是同一 instance 的 persisted-state Browser 驗收，仍使用 synthetic mock fetch：[`browser-reload-supplement.json`](evidence/g03-l0-budget-browser-same-instance-20261203-105300/browser-reload-supplement.json)。

Preflight 尚未使用者授權的 ChatGPT credential。Browser follow-up 曾發現 Portless 15457 已有 proxy listener PID 43616；唯讀程序資訊確認它是 `portless ... proxy start --foreground --no-tls -p 15457`，沒有停止。15457 和 1457 兩次 probe 的初期 sandbox 呼叫為 EACCES；改用已查無 listener 的 Portless 15458 後，HTTP/Store/Browser case 通過。最後 task route 已由測試 helper cleanup；沒有終止未知服務。最後清單只見不相關既存 alias `edu-rpg-s16-visual-review.localhost:1355 -> localhost:4590`。Portless 啟動診斷：[`browser-followup.json`](evidence/g03-l0-browser-followup-20261203-104723/browser-followup.json)；final list：[`portless-list-final.txt`](evidence/g03-l0-final-audit-20261203-102202-0340ca17/portless-list-final.txt)。

## 6. 測試與歷史回歸

| 類別 | 原始命令 | 結果 | 證據 / 限制 |
|---|---|---|---|
| Focused | `node --test test/provider-request-budget.test.mjs test/chatgpt-plan.test.mjs test/run-registry.test.mjs test/runtime.test.mjs` | Exit 0；73 pass、0 fail、0 skip | [`g03-l0-focused-after-budget-boundary-20261203-095233-b29d9bd1/`](evidence/g03-l0-focused-after-budget-boundary-20261203-095233-b29d9bd1/) |
| Full Verify | `NORTHSTAR_E2E_PORTLESS_PORT=15457 npm run verify` | Exit 0；13/13 verify steps；unit summary 417 pass、0 fail、0 skip；H2C 10-case included | [`full-verify-2026-12-03T01-59-36.695Z-d363f694-6e63-4b23-bb94-6e7a44108768/`](evidence/test-runs/full-verify-2026-12-03T01-59-36.695Z-d363f694-6e63-4b23-bb94-6e7a44108768/); streamed record [`g03-l0-full-verify-streamed-20261203-095936-c73af151/`](evidence/g03-l0-full-verify-streamed-20261203-095936-c73af151/) |
| HTTP / LocalStore | `node scripts/verify-g03-l0-provider-budget-http.mjs` | Exit 0；1 end-to-end synthetic case PASS | [`g03-l0-budget-http-final-20261203-095516-0938c342/`](evidence/g03-l0-budget-http-final-20261203-095516-0938c342/) |
| HTTP + same-instance Browser reload | `$env:NORTHSTAR_E2E_PORTLESS_PORT='15458'; $env:NORTHSTAR_G03_L0_EVIDENCE_DIRECTORY='docs/v4-rebuild/evidence/g03-l0-budget-browser-same-instance-20261203-105300'; $env:NORTHSTAR_G03_L0_HOLD_SERVER_FOR_BROWSER_MS='120000'; node scripts/verify-g03-l0-provider-budget-http.mjs` | Exit 0；合成 fetch 1 次；Browser 同路由 refresh 後恢復對話及 Canvas 預算。持久 case evidence 另列 | [`g03-l0-budget-browser-same-instance-20261203-105300/`](evidence/g03-l0-budget-browser-same-instance-20261203-105300/)；application child PID 未另行記錄 |
| G03-A2 shadow/enforce | `node scripts/verify-g03-a2-forced-write-ablation.mjs` | Exit 0；兩個 scripted HTTP/LocalStore variant 都 PASS，重啟後 4 budget records、3 pending captures 保持 | [`a2.console.log`](evidence/g03-l0-legacy-regressions-20261203-100342-703b0347/a2.console.log) |
| G03-A3 terminal | `node scripts/verify-g03-a3-runtime-terminal.mjs` | Exit 0；8/8 PASS | `evidence/g03-l0-legacy-regressions-20261203-100342-703b0347/a3/runtime-http-terminal-cases.json` 及各 `case-*` 子目錄 |
| G03-A3R terminal | `node scripts/verify-g03-a3r-terminal-cases.mjs` | Exit 0；3/3 PASS | [`a3r-terminal-cases.json`](evidence/g03-l0-legacy-regressions-20261203-100342-703b0347/a3r/a3r-terminal-cases.json) |
| G03-SK1 scripted A/B/C | `npm run test:g03-sk1` | Exit 0；8 cases × 3 variants = 24 scripted cells PASS；0 Provider calls | [`ablation-summary.json`](evidence/g03-sk1-2026-12-03t02-04-49-389z-e1dbc15a-a61f-4f5a-b4f2-09fac34c7909/ablation-summary.json) 和 24 個逐例 artifacts |
| Evidence Integrity | raw command line 未保存在 artifact；保存了 `verify-legacy-222.mjs` 與 console 結果 | 222/222 unchanged；0 changed/missing；summary PASS | [`legacy-222-integrity-g03-l0.json`](evidence/g03-l0-legacy-222-final-20261203-100619-256a1816/legacy-222-integrity-g03-l0.json) |
| Browser | Computer Use 開啟 Preflight route 並 refresh；再以同一 synthetic HTTP test route refresh 後開 Canvas 財務資料 | PASS（觀察型）：preflight 空白；保存案例的對話、budget final、HK$1,000 Canvas 預算 refresh 後恢復；無 screenshot artifact | [`preflight-store-browser-supplement.json`](evidence/g03-l0-preflight-browser-20261203-100854-21ded2a7/preflight-store-browser-supplement.json)；[`browser-reload-supplement.json`](evidence/g03-l0-budget-browser-same-instance-20261203-105300/browser-reload-supplement.json)；preflight tool visibility NOT VERIFIED |
| Live Model | 未送出任何 inference | **NOT RUN / BLOCKED** | `consent=false`, `connected=false`, `available=null`，且 token cap `not_guaranteed` |

`npm run verify` 有一次較早的 partial run 在 built-demo 長時間沒有輸出而中止；該次不是 PASS，記錄保留於 `evidence/test-runs/full-verify-2026-12-03T01-56-15.549Z-048011b3-65c1-4f86-9068-1ab0701c3846/`。之後完整 13/13 verify 是最終結果。

### SK1 24-cell 回歸範圍（Scripted，不是 Live 評分）

測試 8 個固定 case：quoted false-saved、read-only + housing、explicit budget + housing、mixed budget/actual、unclear-purpose follow-up、duplicate resubmission、stale scope、no-tool false-saved；每案比較 full directory、lazy skill、one-step activation 三種 scripted variant。總計 24/24 cells PASS。A/B/C 合計數據如下：

| Variant | Runtime attempts | Serialized bytes | Skill operations | Activation operations | Platform tools | Provider calls |
|---|---:|---:|---:|---:|---:|---:|
| A Full directory | 33 | 10,050,749 | 0 | 0 | 21 | 0 |
| B SK0 lazy skill | 62 | 5,147,837 | 29 | 0 | 21 | 0 |
| C SK1 one-step activation | 45 | 3,821,208 | 0 | 12 | 21 | 0 |

SK1 相對 SK0 減少 17 runtime attempts、17 tool submissions、約 1,326,629 serialized bytes（25.8%）；相對 Full Directory 減少約 6,229,541 bytes。這些是合成 adapter 本機 request serialization 數據，不是 token、延遲、費用或 Luna 語意品質。嚴格回覆契約下建議文字仍可能被抑制；不能用這個回歸宣稱完整顧問 UX 通過。

## 7. Usage、Latency、成本與 Privacy

| 數據 | 本次可核實值 |
|---|---|
| 真實 Provider requests / responses | 0 / 0 |
| 真實 token usage / billing / latency | unavailable；沒有 Provider call |
| 合成 HTTP case Runtime calls | 2；第 2 次在 send gate 拒絕 |
| 合成 HTTP case adapter attempts | 2；一個 reservation、一個 pre-send rejection |
| 合成 HTTP case fetch invocations / mock responses | 1 / 1 |
| 合成 HTTP case full JSON size | 第一個 request 285,182 bytes；第二個待送 body 274,183 bytes，但被 request slot cap 擋下 |
| Fixture usage / duration | 61 input、12 output、73 total、10 ms；全部是 fixture 假數據，**不可當作 Luna usage/latency** |
| 額外模型呼叫 | Budget code 不主動呼叫模型；測試的第二個 Runtime call 是既有保存後回覆流程，其 adapter request 被 cap 阻止 |
| Runtime tool steps | 不調整既有 10-step cap；合成保存案例 1 個平台工具提交 |

Ledger trace 只保存 Run/attempt/reservation IDs、phase、repair boolean、byte counts、safe result/status、response ID/request ID（符合格式時）、usage 欄位及時間。它不保存整份 Prompt、credential、token 或 hidden reasoning。證據套件使用合成案例；歷史系統其他 intake observability 的來源摘錄政策不因 L0 改變。不得把 request bytes 換算成 tokens 或金額。

## 8. Definition of Done

| 驗收項 | 判定 | 證據及限制 |
|---|---|---|
| 每個可計入 Responses request 在 fetch 前 reserve 硬性 request slot | PASS（adapter scope） | Normal、continuation、numeric repair 測試；N+1 fetch count 0 |
| 單 request / 累積完整 payload bytes 有硬上限 | PASS | Exact serialized JSON UTF-8 bytes；缺 measurement fail-closed |
| Input token hard cap 若無可信上界，明確標未保證並阻擋 Live | PASS（安全門檻）/ token cap 本身 NOT GUARANTEED | Preflight `not_guaranteed`；不把 bytes 當 token |
| timeout/cancel/unknown response 不退款且 unknown 阻止後續送出 | PASS | Adapter/ledger tests；reserved slot 不退款；unknown close ledger |
| 多 Run / 同 Run 競爭安全隔離 | PASS（process-local） | Atomic reserve 與 per-Run Registry tests；非跨 process distributed lock |
| save 後 budget rejection 可如實呈現 Store 效果 | PASS（synthetic HTTP） | Receipt + revision + durable readback；SSE/持久 Assistant 相同 |
| Budget rejection 不偽裝 Provider incomplete 或 semantic failure | PASS | 新 Runtime regression test 及 HTTP case |
| H2C/A2/A3/A3R/SK1 歷史回歸 | PASS（scripted） | 10、A/B 2 variants、8、3、24 cells；不替代 Live |
| 222 個歷史 evidence hash 不變 | PASS | 222/222 unchanged |
| Read-only preflight 真實反映 consent / availability | PASS with caveat | granted=false、connected=false、availability=null、0 request；工具清單解析 NOT VERIFIED |
| 同一預算 HTTP/Store run 的 Browser refresh / Canvas readback | PASS（觀察型） | 同 route/Portless runner hold、同 Run/Record/Receipt/Revision；SSE/持久回覆和 Canvas 顯示一致；application child PID 未另行記錄；沒有保存 screenshot |
| 真實 Luna Max Live Semantic Acceptance | NOT RUN / BLOCKED | 無 consent、未連接、模型 availability unknown、token cap 未保證 |

## 9. 已保證、未保證、成本與風險

**已保證（在本 adapter/process 範圍及測試條件內）：** 完整 Responses request JSON 的單次與累積 byte cap；按 Run 原子 request-count cap；包含 numeric repair；budget rejection 位於 fetch 前；呼叫後無 response/usage unknown 時不重送；每 Run 隔離；typed budget error 到達 Server 的 Provider boundary；已保存 Store effect 在失敗回覆中保持可核實。

**未保證：** 任何 input token 上限；Provider 計費金額；真實 Luna tool selection、語意、回覆自然度、latency、quota 或 consent/connection 可用性；process restart 後 ledger 續算（active Run 不恢復）；超出 Responses inference 範圍的 OAuth/catalog network 呼叫；Preflight exact tool directory。Live 被擋並非「quota 不足」結論。

主要技術債：若取消發生在 reserve 後、fetch 標記前，slot 會保守保留；in-memory ledger 不支援分散式/跨程序 Run；token hard cap 缺少可信 tokenizer；preflight toolkit ID 解析需在下個 Goal 修正或另行驗證；候選與 served fingerprint 不是同一算法。沒有理由在 L0 提高 10-step cap、timeout 或自動重試。

## 10. 回退與下一步建議

沒有 schema migration，所以沒有資料格式回復需求。Rollback 應使用 G03-L0 起始 evidence 的 `baseline-source/` 副本及 SHA manifest，**逐檔、逐 hunk**還原本 Goal 的 changes，保留所有 G01–G03 既存 dirty WIP；不要 `git reset`、`git clean` 或以整份大檔案 checkout 覆蓋其他 Goal 修改。可回退的主要位置為 provider budget module、adapter send gate、Run Registry injection、Runtime typed boundary、Server budget setup/message path 及相關測試。Rollback 前需再逐項比對 source hashes；本次沒有執行 rollback。

建議下一個最小工作先不做 Live A/B：由外部 Reviewer 接受 L0 後，建立獨立的 **provider-compatible input token upper-bound feasibility gate**（Tokenizer 與實際 Responses JSON/encoding 的相容證據，或明確不可行判定），同時修正 Preflight toolkit response parser。只有 token ceiling 有可信保證、隔離服務顯示有效 consent/connection/model availability、同一 fingerprint/Store/Browser instance 證據齊備後，才規劃最多兩案 Live A/B。A/B 要採共同比例公平、可調的 request/byte cap；SK1 activation 天然可能增加一個 runtime model turn，不可先用不合理的兩 request cap令它失敗。不得把這份報告解讀為允許開始下一個 Goal。

## 11. 主要 Evidence Index

- L0 baseline及來源備份：`docs/v4-rebuild/evidence/g03-l0-20261203-004141-1fd1317d/`
- 最終選定來源 hash、工作樹及 Portless 摘要：`docs/v4-rebuild/evidence/g03-l0-final-audit-20261203-102202-0340ca17/`
- Focused 73 tests：`docs/v4-rebuild/evidence/g03-l0-focused-after-budget-boundary-20261203-095233-b29d9bd1/`
- Full Verify：`docs/v4-rebuild/evidence/test-runs/full-verify-2026-12-03T01-59-36.695Z-d363f694-6e63-4b23-bb94-6e7a44108768/`
- Budget HTTP/LocalStore case：`docs/v4-rebuild/evidence/g03-l0-budget-http-final-20261203-095516-0938c342/`
- Final same-instance Browser reload case：`docs/v4-rebuild/evidence/g03-l0-budget-browser-same-instance-20261203-105300/`
- Portless startup diagnostics：`docs/v4-rebuild/evidence/g03-l0-browser-followup-20261203-104723/`
- A2/A3/A3R/SK1 regressions: `docs/v4-rebuild/evidence/g03-l0-legacy-regressions-20261203-100342-703b0347/`
- SK1 24-cell A/B/C results：`docs/v4-rebuild/evidence/g03-sk1-2026-12-03t02-04-49-389z-e1dbc15a-a61f-4f5a-b4f2-09fac34c7909/`
- Consent/connection/browser preflight：`docs/v4-rebuild/evidence/g03-l0-preflight-browser-20261203-100854-21ded2a7/`
- 222 historical Evidence hash check：`docs/v4-rebuild/evidence/g03-l0-legacy-222-final-20261203-100619-256a1816/`

## 結論

G03-L0 的核心 Provider request / byte guard、錯誤邊界及 Store/SSE/Conversation/Canvas consistency 已由 Focused、Full Verify、mocked HTTP/LocalStore、歷史 Scripted regressions 和同一 test instance 的 Browser reload 支持。**真實模型可用性及 token cap 沒有通過：Live NOT RUN，readiness BLOCKED。** 沒有任何本次證據可用來宣稱 Luna Max 語意能力、真實 token/費用/延遲或 Provider quota。請外部 Reviewer 先評審本快照；本報告不啟動下一 Goal。
