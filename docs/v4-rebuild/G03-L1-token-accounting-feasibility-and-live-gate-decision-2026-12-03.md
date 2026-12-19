# North Star V4 — G03-L1 Token Accounting Feasibility & Live Gate Decision

日期：2026-12-03（Asia/Hong_Kong）  
狀態：**PARTIALLY VERIFIED；Live A/B = NO-GO / BLOCKED**  
範圍：G03-L1 可行性研究與驗收閘門。沒有修改程式、沒有送出 Responses inference、沒有更改 Provider consent、沒有開始 G03-S3/G04。

## 決策摘要

L0 確實在每次 ChatGPT Plan `/v1/responses` `fetch` 之前，對每 Run 原子預留請求次數，並以完整序列化 JSON 的 UTF-8 bytes 限制單次及累積傳送量。當前隔離服務回報的實際限制為 **24 次 Responses 請求／Run、單次 2 MiB、累積 8 MiB**。這是 Provider request/bytes guard，**不是 input-token 或費用 hard cap**。`tokenCapStatus` 仍是 `not_guaranteed`，usage 只在 Provider response 後對帳；response/usage 不明時，該 Run 不退 slot 並停止後續 request。

官方 OpenAI 文件現在描述 Responses Input Token Count API，可在送出前計算模型收到的完整輸入，並包含隱藏格式與工具 schema；因此「精確 token gate」在官方 API 層面有候選方案。但 North Star 尚未呼叫此 endpoint，也沒有證明 `gpt-6-luna` + 現有 ChatGPT Plan OAuth scope 可用、回傳結果能與實際 Responses payload 一致，或把 count request 納入同一個硬預算。故**目前產品的 pre-send token cap = NOT GUARANTEED；不以 bytes/token 換算或少量樣本推論**。[OpenAI token counting guide](https://developers.openai.com/api/docs/guides/token-counting)、[Responses input-token count API](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count)

新鮮隔離 Preflight 已確認：Portless route 可用、服務 fingerprint 有記錄、模型連線及 usage scope 為 true、Store 是空白 synthetic V14、SK1 flag 已精確開啟；但 **consent=false**，模型 availability 回 `available:null`，不能確認 Luna 是否可用。沒有發送對話。依 Goal，**不得開始 Live A/B**。

## 1. Development Snapshot 與來源完整性

| 項目 | 實際結果 |
|---|---|
| Goal | G03-L1 — Token Accounting Feasibility & Live Gate Decision |
| HEAD / Branch | 起始及目前 `8047f2f016800dc1f62c06da82411a93e94ca6b7` / `main`；沒有 commit 或 push |
| Working tree 起始 | 181 個 `git status --short` 項目；72 個 tracked 檔案有舊差異，`+10,447/-2,228`。這是既存 G01–G03 WIP，不是 L1 改動 |
| L1 source baseline | 25 個選定 tracked/untracked Source、Test、Config、前置 Snapshot 檔均保存 SHA-256、bytes 和副本；起始 Manifest 記錄 25/25，最終比對 **25 unchanged、0 changed/missing** |
| 最終來源差異 | 沒有修改 Source、Test、package/config 或資料 Schema。新增本次 Snapshot、Preflight、test logs 和摘要 artifacts；測試的 isolated data 在 `.test-data`，沒有清除 |
| 資料格式 | Store V14（`northstar-local-store-14`）；Conversation Store v3（`northstar-plan-conversations-3`）；沒有 migration |
| Legacy Evidence | 依歷史 222-file manifest 重查：**222 unchanged、0 changed/missing**。沒有覆寫 SK0/SK1/A3R/L0/H2C 的既有 evidence |
| Rollback | 無程式可回退。若需移除本次文檔/evidence，逐檔核對後處理本次唯一目錄；不可 reset/clean，也不可刪除舊 L0/SK1 evidence 或共享 `.test-data` |

起始完整 Manifest、副本與終局核對：[`baseline-manifest.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/baseline-manifest.json)、[`source-integrity.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/source-integrity.json)、[`final-git-snapshot.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/final-git-snapshot.json)。歷史檔案驗證：[`legacy-222-integrity.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/legacy-222-integrity.json)。

選定的 25 個 baseline 檔案包括：`AGENTS.md`、North Star 開發測試 skill、`package.json` / lockfile、L0/SK1/A3R Snapshot、`src/advisor/provider-request-budget.mjs`、`chatgpt-plan.mjs`、`run-registry.mjs`、`runtime.mjs`、`consent-managed-model.mjs`、`src/server.mjs`、Harness/Skill feature flags、`test/provider-request-budget.test.mjs`、`test/chatgpt-plan.test.mjs`、`test/run-registry.test.mjs`、`test/runtime.test.mjs`，以及 L0/SK1/A3R regression scripts。逐檔 bytes/SHA 和 tracked/untracked 身分以 Manifest 為準。

## 2. 實際架構與 L0 保證

```mermaid
flowchart LR
  U[使用者 / HTTP Client] --> S[North Star Server]
  S --> RR[Run Registry<br/>maxActiveRuns=1]
  RR -->|每 Run 建立獨立 ledger| R[Advisor Runtime / Agents SDK<br/>10 tool-step cap]
  R -->|normal / tool continuation / repair| A[ChatGPT Plan Adapter]
  A -->|JSON.stringify + UTF-8 bytes| L[Provider Request Budget Ledger]
  L -->|同步 reserve；超額即拒絕| F[fetch /v1/responses]
  F --> A
  A -->|usage / request metadata| L
  R --> C[Allowlisted Platform Capabilities]
  C --> DS[Local Store V14<br/>records / receipts / revision]
  S --> CS[Conversation Store v3]
  DS --> S
  CS --> S
  S -->|SSE + durable assistant| U
```

### L0 request ledger 的確切邊界

| 項目 | 證據狀態 | 結論 |
|---|---|---|
| Default limits | **Confirmed：source + fresh served health** | 每 Run 24 次 Responses request；單次 request JSON 2,097,152 bytes；累積 JSON 8,388,608 bytes。環境變數可降低或提高至程式上限 |
| Request bytes | **Confirmed：source** | `JSON.stringify(requestBody)` 後 `Buffer.byteLength(serializedBody, "utf8")`；含 `instructions`、`input`（包括 messages/tool results）、tools/schema、reasoning/tool choice 等 body 欄位。不是 Provider tokenizer 的計數，也不含 HTTP headers/TLS 或 Provider hidden framing |
| 發送前預留 | **Confirmed：source + synthetic tests** | `reserve()` 同步檢查並扣 slot/bytes，再 `markFetchInvoked()`，之後才呼叫 `/v1/responses` fetch。缺 bytes、超額、已關閉 Run 都 fail closed |
| Repair/continuation | **Confirmed：source + tests** | Numeric Repair 透過同一 `sendResponsesRequest`，另佔一個 slot；Agents SDK tool continuation 再呼叫 model 時仍注入該 Run 的 ledger |
| Unknown/timeout/cancel | **Confirmed：source + tests** | request slot 不退回。傳送後 response/usage 無法觀察時，ledger 關閉為 `usage_or_response_unknown`；同一 Run 不再發 request。完成/取消也關閉 ledger |
| 同進程並發 | **Confirmed：source** | `maxActiveRuns=1`；同步 reserve 在單一 Node event loop 內不可交錯。這不形成跨 Run 或跨進程預算 |
| 多 Run / 多進程 | **Confirmed：source inference** | 每個 Run 新建 ledger。新 Run 重新計數；另開服務/程序亦沒有共享 ledger，故 24 次不是帳戶/工作階段/日期/測試 cohort 上限 |
| Provider API 以外的請求 | **Confirmed：source inspection** | ChatGPT adapter 的 Responses 端點在此為 `/v1/responses`。`/v1/models` availability、OAuth refresh/token、註冊/identity/JWKS 流程不經 Responses ledger；本次 API availability 數量及外部 request IDs 無法確認 |
| SDK/網路底層自動 retry | **Source inspection / UNKNOWN** | adapter 使用直接 `fetchImpl`，無 OpenAI SDK retry loop；可確認的應用層第二次 Responses 是 Numeric Repair，正常工具循環由 Runtime 再呼叫。無封包層證據，不能排除代理/網路環境行為 |
| Cohort 全域限制 | **Confirmed: not implemented** | L0 沒有跨 Run request/bytes/token cohort ledger；不是硬總上限 |
| 實際費用 | **Not available** | request/bytes 不等於成本；沒有本次 Provider inference，也沒有可計價的 Responses usage |

主要 Source：`createProviderRequestBudgetLedger` 的 `beginAdapterAttempt`、`reserve`、`markFetchInvoked`、`markOutcomeUnknown`、`reconcileUsage`、`close`；`createChatGPTPlanService.complete` 內的 `sendResponsesRequest`；`createRunRegistry.create/getProviderRequestBudget`；Runtime `MAX_TOOL_STEPS=10`。SK1 activation 與一般 financial tool 共用同一個 10-step counter，Focused test 有直接驗證。L0 request ledger 不會因 SK1 flag 開啟而增加 Runtime step cap。

## 3. Pre-send token feasibility

### 官方方法與適用範圍

OpenAI 官方 Responses Input Token Count API 以模型、instructions、input、tools、reasoning、tool choice 等輸入參數回傳 `input_tokens`；官方 token guide 說明該 API 會計入完整 Responses 輸入格式、工具/schema 及隱藏格式，並依模型行為計數。這比本地 `tiktoken` 或 UTF-8 bytes 比例更接近可證明的精確 gate。[Token counting guide](https://developers.openai.com/api/docs/guides/token-counting)、[Input Token Count API reference](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count)。Provider 對已完成 response 的 `usage.input_tokens/output_tokens/total_tokens` 則是**事後**用量，不是送出前 gate。[Understanding and counting tokens](https://help.openai.com/en/articles/4936856-understanding-and-counting-tokens)

### 本平台是否已 Guaranteed

**沒有。** 本次沒有安裝 tokenizer、沒有 bytes/token 換算、沒有送 token-count request，也沒有改 adapter。Fresh health 仍回 `tokenCapStatus: not_guaranteed`，ledger snapshot 依據為 `post_response_usage_only`。官方 endpoint 的文件不證明目前 `gpt-6-luna`、ChatGPT Plan OAuth scope 或本機 adapter 一定可呼叫；也不證明 North Star 傳給 count endpoint 的 payload 與下一個實際 Responses request 逐欄相同。

若未來要宣稱 Guaranteed，最低條件為：

1. 取得當前模型/帳戶對 count endpoint 的成功回覆，並明確記錄輸入參數支援；count call 本身不得發 inference。
2. 每一個 Responses request（包括 continuation、numeric repair）先凍結同一 payload，再由同一 payload 派生 count request，避免計數後修改上下文或工具 schema。
3. Count endpoint 本身也加入同一 atomic Run/cohort request 與 bytes ledger；count 失敗、payload 不一致、回覆格式/usage 缺失都 fail closed，不能送 Responses。
4. 將平台 consent/資料傳送說明涵蓋 count request：即使不做模型推論，對話與工具內容仍會送到 Provider 做計數。
5. 合成 failure-injection 驗證 count N+1、unknown count、repair/continuation、併發競爭及保存後預算拒絕；然後才另立 Live Gate。

本次未驗證上述條件，不能宣稱 token hard cap、token/cost 最大曝光或模型 context 預算已鎖住。

## 4. 公平且有界的 Full vs SK1 Live A/B 設計

此為**未執行的建議**，不代表已啟用或可開始。為符合開發測試 skill 的最多 8 Runtime model attempts/case，建議先只測一個相同的合成案例：一輪明確月預算寫入，並問置業規劃（現有 SK1 `explicit-budget-housing` fixture）。它是 Skill selection / write safety spike，不是完整 Advisor UX 驗收；H2C Strict 仍會抑制任意顧問建議文字。

| 預算項目 | Full 與 SK1 相同的建議 cap | 分類 / 實測支撐 |
|---|---:|---|
| Runtime model attempts | ≤8 / Run | test harness 上限；Full fixture 3 次、SK1 fixture 5 次，留下 3 次候選餘量。Runtime attempt 和 Provider request 不相同 |
| Responses requests | ≤8 / Run | 可用現有 L0 env hard enforce。包含 initial、continuation、numeric repair、失敗/部分 response；不按「成功」退 slot |
| Responses 單次 bytes | ≤512 KiB | 現有可硬 enforce；選定 fixture Full 最大單次 336,933 bytes，留約 1.5 倍上限 |
| Responses 累積 bytes | ≤2 MiB / Run | 現有可硬 enforce；Full fixture 985,557 bytes、SK1 446,589 bytes |
| Input-token count requests | ≤8 / Run | **目前沒有實作**；未來必須與 Responses 共用 ledger，不能算作免費或忽略 |
| Count request bytes | ≤512 KiB 單次、≤2 MiB / Run | **建議值，尚未實作/驗證**；送 count API 的 payload 亦要量度 |
| 合計 Provider HTTP requests | ≤16 / Run | 8 count + 8 Responses；要由擴充後 ledger hard enforce，現時不是硬限制 |
| A/B cohort | 1 case、2 Runs（Full 1 + SK1 1）、最多 32 Provider requests、8 MiB 序列化 request bytes | cohort 由 runner 控制；現時沒有 cohort hard cap，必須實作 runner stop gate 後才可稱有界 |
| 重試/停止 | incomplete、unknown、budget rejection 即停；不重送同一案例、不自動重連或補跑 | test runner/manual policy；有利於保持 A/B 可對帳 |
| Token threshold | 尚未指定 | 必須先確認 token-count endpoint 支援及由負責人批准 token/cost 閾值；不得用 bytes 推估 |

Fixture 對公平性的直接數據（8 個案例／variant；均為 Scripted，Provider calls=0）：

| Variant | Runtime attempts | Tool attempts（Skill/Activation + Platform） | 累積序列化 bytes | 最大單案 attempts |
|---|---:|---:|---:|---:|
| Full directory | 33 | 21（0 + 21） | 10,050,749 | 10 |
| SK0 lazy | 62 | 50（29 + 21） | 5,147,837 | 18 |
| SK1 activation | 45 | 33（12 + 21） | 3,821,208 | 13 |

選定 `explicit-budget-housing`：Full 3 attempts / 985,557 bytes / 最大 request 336,933 bytes；SK1 5 / 446,589 / 103,334 bytes。兩者同用 8 attempts、512 KiB、2 MiB，故不會因為 SK1 要一次 activation 就先天撞 cap。這只是 Scripted cost 尺寸，並非 Luna 真實選擇、token 或 latency。`mixed-budget-actual` 的 Scripted SK1 需要 9 attempts（Full 7）；超過目前 Live testing skill 的 8-attempt上限。因此目前不推薦把該較長案例當成第一個有界 Live A/B；即使後來測試另一較短案成功，也不等於 Mixed Budget/Actual + Topic Switch 通過。

預算 Evidence：[`sk1-budget-sizing.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/tests/sk1-budget-sizing.json)、本次 SK1 summary 位於 `evidence/g03-sk1-2026-12-03t10-49-37-481z-012b3172-d3cd-45c6-a24c-80205ab26b35/ablation-summary.json`。上列 bytes 只是在 Scripted request payload 的 UTF-8 size，未換算 Tokens。

## 5. 最新 no-inference Preflight

查核時間 `2026-12-03 18:43:47 HKT`。Preflight 使用唯一 task-owned Portless route；服務後已停止，Portless 顯示沒有 active route，app/proxy ports 沒有 listener。首次錯誤格式的 availability POST 缺少 Origin，先由本機 CSRF guard 以 403 拒絕（response：「本次操作來源未通過驗證。」）；補上正確 Origin 後，local model availability API 回 200，但 payload 是 `available:null`，沒有傳送對話。此 403 是本地請求格式錯誤，不是 Provider 回覆。

| 欄位 | 本次實測 |
|---|---|
| Route / endpoints | `http://northstar-g03-l1-183440.localhost:15459/`；Portless proxy 15459、app 4299；HTTP route 已驗證 |
| Server PID / fingerprint | PID `41252`；served fingerprint `b04d7aa759d44202ba2c322c14626da3c93f181e8380e77114510fabd039de59`。`candidate:fingerprint` 使用另一個演算法，不能拿 hash 不同當 source mismatch 或相同 |
| Provider/model | `chatgpt-plan`; `gpt-6-luna`, reasoning `max` |
| Connection / scope | `connected=true`, `usageEnabled=true`；本機 DPAPI credential file 存在，未讀出、複製或記錄內容 |
| Conversation consent | `required=true`, **`granted=false`**；未改 consent |
| Model availability | **UNKNOWN / BLOCKED**：local API 200，`available:null`，message「暫時無法確認所選模型是否可用；沒有傳送對話。」沒有安全 diagnostic、Provider request/response ID 或 response usage |
| Features | V2=false；Harness Reliability V1=false；Minimal=false；SK0 lazy=false；SK1 Activation V1=true；A2 forced-write mode=`shadow`；Reply Contract=`strict`/H2C Strict |
| Budget / step | Served request cap 24 / 2 MiB / 8 MiB；Runtime `maxToolSteps=10` |
| Store / Plan | `plan-local-default`，isolated `.test-data/northstar-g03-l1-183440`；V14，active revision `null`，revision number 0；Conversation Store v3、ID `conversation-9beadb69-1a88-47e2-9480-9202bc3686c4` |
| Data baseline | monthly cashflow records 0；pending captures 0；open scopes 0；financial facts 0；conversation messages 0；receipt count 1（初始化記錄）；一個 synthetic default plan |
| Tool catalog | 15 toolkit packages、103 catalog capabilities、77 schemas、62 model-callable capabilities；SK1 activation flag 正確。沒有 Live inference，故沒有聲稱模型實際看到/選了哪些 tools |
| Provider inference | **0 Responses inference requests；0 Provider inference tokens/latency** |

Availability 檢查因 adapter 隱藏底層錯誤而未能辨別是哪一步失敗；`connected/usageEnabled=true` 不證明 `gpt-6-luna` 此刻可用。Source 顯示查詢可能先做 OAuth access-token refresh，再 GET `/v1/models`；本機 API 不記錄此次外部 request ids/count，所以外部 catalog/refresh request 數為 **UNKNOWN**。這些不是 inference。Preflight 未記錄 credential 前 hash，故不能證明 access token 是否曾因過期刷新；本機受保護憑證只在原目錄使用，未輸出其內容。Consent=false 與 availability=null 各自已足夠阻止 Live。

機器證據：[`preflight-final.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/preflight-current/preflight-final.json)、[`preflight-followup.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/preflight-current/preflight-followup.json)、[`toolkit-and-plan-summary.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/preflight-current/toolkit-and-plan-summary.json)。`preflight.json` 是最初一次未帶 Origin 的本機查核，不代表最終 availability 狀態。

## 6. Tests 與可追溯結果

所有 provider/model proposals 相關 Runtime/HTTP suites 均為 Scripted 或 Mock；沒有拿它們代替 Live 語意證據。

| Gate / 實際命令 | 結果 | 類型 / Evidence |
|---|---|---|
| `node --test test/provider-request-budget.test.mjs test/chatgpt-plan.test.mjs test/skill-harness.test.mjs test/g03-a2-intent-authority.test.mjs` | **PASS 37/37，exit 0** | Offline unit/contract。包含 N+1、bytes、missing measurement、unknown response、usage stop、repair slot、transport、A2 shadow、SK1 10-step cap；[`focused.log`](evidence/g03-l1-20261203-182733-8d8b3e6a/tests/focused.log) |
| `$env:NORTHSTAR_E2E_PORTLESS_PORT='15460'; npm run verify` | **PASS 13/13 steps，exit 0；unit 417/417** | Full Verify。含 typecheck、H2C 10/10、demo、Conversation Facts、expense-purpose、H1、actuals、consent、adapter、build、built regressions；原始 log [`full-verify.log`](evidence/g03-l1-20261203-182733-8d8b3e6a/tests/full-verify.log)，runner summary 位於 `evidence/test-runs/full-verify-2026-12-03T10-45-53.844Z-1861e07b-564b-4ce7-98cb-f6dc0a21a93c/summary.json` |
| `$env:NORTHSTAR_H2C_EVIDENCE_DIRECTORY=...; $env:NORTHSTAR_E2E_PORTLESS_PORT='15460'; node scripts/verify-g03-h2c.mjs` | **PASS 10/10，exit 0** | Scripted Runtime/HTTP adversarial; [`runtime-http-...json`](evidence/g03-l1-20261203-182733-8d8b3e6a/tests/h2c-standalone/) |
| `$env:NORTHSTAR_E2E_PORTLESS_PORT='15460'; node scripts/verify-g03-sk1-ablation.mjs` | **PASS 24/24 outputs，exit 0；8 cases × Full/SK0/SK1；Provider calls=0** | Scripted Runtime/HTTP/LocalStore；current run `g03-sk1-2026-12-03t10-49-37-481z-012b3172-d3cd-45c6-a24c-80205ab26b35`; [`sk1-abc.log`](evidence/g03-l1-20261203-182733-8d8b3e6a/tests/sk1-abc.log) |
| `$env:NORTHSTAR_G03_A3_EVIDENCE_DIRECTORY=...; $env:NORTHSTAR_E2E_PORTLESS_PORT='15460'; node scripts/verify-g03-a3-runtime-terminal.mjs` | **PASS 8/8，exit 0** | Scripted Runtime/HTTP terminal, Store/reopen consistency; no Provider calls; [`runtime-http-terminal-cases.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/tests/a3-runtime-terminal/runtime-http-terminal-cases.json) |
| `$env:NORTHSTAR_G03_A3R_EVIDENCE_DIRECTORY=...; $env:NORTHSTAR_E2E_PORTLESS_PORT='15460'; node scripts/verify-g03-a3r-terminal-cases.mjs` | **PASS 3/3，exit 0** | Scripted A3R write-then-error/incomplete/double-append-failure; [`a3r-terminal-cases.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/tests/a3r-terminal/a3r-terminal-cases.json) |
| `$env:NORTHSTAR_G03_L0_EVIDENCE_DIRECTORY=...; $env:NORTHSTAR_E2E_PORTLESS_PORT='15460'; node scripts/verify-g03-l0-provider-budget-http.mjs` | **PASS，exit 0；mock Responses fetch=1** | Fresh HTTP/LocalStore/SSE post-save budget rejection; details below; [`case-result.json`](evidence/g03-l1-20261203-182733-8d8b3e6a/tests/provider-budget-post-save/write-then-provider-budget-rejection/case-result.json) |
| Browser visual run | **NOT RUN** | 本 Goal 的 Preflight 用 Portless HTTP/API；A3/A3R 是 scripted HTTP/Store reload，沒有真實 Browser visual QA |
| Live model / token count API | **NOT RUN / NOT CALLED** | Goal 禁止 inference；沒有 Responses Request、token-count call、Live proposal、usage、latency |
| Cohort-stop enforcement test | **NOT RUN / NOT IMPLEMENTED** | 平台沒有 cohort ledger；Future cohort ceiling只屬建議，不是現行 hard cap |

### Budget Guard 寫入後拒絕的具體證據

合成原文：「請保存每月預算：家用 HKD 1,000。」Scripted fixture 提交 `cashflow.record_monthly_budget_batch`，只有 1 個 mock Responses fetch，Store durably 保存：record `monthly-cashflow-16cc6f9e-ae3b-44df-8a02-fb6c7e2ce8e8`、revision `rev-0001-73848a31`、receipt `planning-receipt-c44bfe12-cfa9-4b1c-a52c-af80c1a83a6d`。第二次 Responses request 於 fetch 前遭拒；Store reload 有記錄及回條。SSE 與 persisted Assistant 同文且 `persistenceStatus=verified`：明確說 Provider 傳送已停止，同時已核實保存 1 項預算。Terminal status 是 `failed`，保存核對仍是 verified；不會把已保存資料誤報成未保存。此證據是 **synthetic mock fetch**，不是 Luna 自主寫入。

## 7. Definition of Done

| DoD | 判定 | 證據/限制 |
|---|---|---|
| 記錄 HEAD、dirty tree，保存 source/test/config hash 與可還原副本 | **PASS** | 25/25 source files unchanged，Manifest 如上 |
| 精確說明 L0 request/bytes 的 coverage、pre-send 順序、repair、unknown response | **PASS** | Source inspection、37 focused、post-save HTTP |
| 確認 account/multi-Run/cohort cap 邊界及其他 provider requests | **PARTIALLY VERIFIED** | `/v1/models`、OAuth/token endpoints 在 Responses ledger 外已證實；底層網路代理 retry 及本次外部 catalog request count UNKNOWN |
| 判斷 pre-send token cap 是否 Guaranteed | **PASS：結論為 NOT GUARANTEED** | 官方 count endpoint 有文件，但 app 未接、模型/授權未實測，不能聲稱 hard cap |
| 設計 Full/SK1 相同 per-run request/bytes budget 及 cohort ceiling | **PASS：設計完成；未實作 cohort cap** | 建議 8 Responses + 8 count request / Run，2 Runs、32 provider HTTP request cohort；實際均未啟動 |
| 新鮮 task-owned Portless isolated Preflight | **PARTIAL / BLOCKED** | route、PID、fingerprint、flags、Store、connection/scope 已查；consent false、availability unknown |
| focused、Full Verify、H2C、SK1 A/B/C、A3/A3R regression | **PASS** | 原始 logs/Artifacts 見上表 |
| 將 222 個歷史 evidence hash 保持不變 | **PASS** | 222/222 unchanged |
| 目前可以開始 Live A/B | **FAIL / NO-GO** | consent=false、availability=null、token cap 未實作、cohort cap 未實作；Goal 本身亦禁止 inference |

## 8. 結論與下一個最小 Goal 建議

**G03-L1 決策：NO-GO 執行 Full vs SK1 Live A/B；可接受離線 request/bytes guard regression，不接受任何 token/cost hard-cap 聲稱。** Preflight 的 account 連線和 usage scope 雖為 true，卻不足以代表對話傳送 consent；同時模型 availability 未確認。沒有 user consent，也沒有 Live request，所以沒有 Luna 語意、Token Usage、Provider latency、成本或 Semantic Completeness 證據。

建議下一個最小 Goal（等待架構評審及另行授權）：**G03-L2 — Provider Input Token Count Gate Feasibility/Integration**。先在隔離 synthetic store 及明確批准 count-only Provider call 的前提下，驗證 Luna/ChatGPT Plan 支援、payload parity、count error fail-closed，並把 count+Responses 共用 Run ledger、另加 2-Run cohort runner cap；不做 inference。只有該 Goal 通過、availability 可確認且使用者另行啟用本進程 consent 後，才另立一個受控 Live A/B。若 count endpoint 對此方案不可用，應保留 request/bytes cap 並明確接受 token cap NOT GUARANTEED，不能用字元比例代替。

## 9. Evidence Index

- 本報告：`docs/v4-rebuild/G03-L1-token-accounting-feasibility-and-live-gate-decision-2026-12-03.md`
- L1 全部 baseline、Preflight、test logs、Source integrity、222 integrity：`docs/v4-rebuild/evidence/g03-l1-20261203-182733-8d8b3e6a/`
- L0 原始 budget Snapshot：`docs/v4-rebuild/G03-L0-provider-pre-send-budget-snapshot-2026-12-03.md`
- L0 architecture review / preflight：`docs/v4-rebuild/G03-L0-external-architecture-readiness-review-2026-12-03.md`
- SK1 current decision：`docs/v4-rebuild/g03-sk1-external-architecture-decision-review-current-2026-12-03.md`
- A3R current addendum：`docs/v4-rebuild/g03-a3r-external-architecture-review-2026-12-02-current-tree-addendum.md`
- Main Source/Tests: `src/advisor/provider-request-budget.mjs`; `src/advisor/chatgpt-plan.mjs`; `src/advisor/run-registry.mjs`; `src/advisor/runtime.mjs`; `src/server.mjs`; `test/provider-request-budget.test.mjs`; `test/chatgpt-plan.test.mjs`; `test/skill-harness.test.mjs`; `test/g03-a2-intent-authority.test.mjs`; `scripts/verify-g03-h2c.mjs`; `scripts/verify-g03-sk1-ablation.mjs`; `scripts/verify-g03-a3-runtime-terminal.mjs`; `scripts/verify-g03-a3r-terminal-cases.mjs`; `scripts/verify-g03-l0-provider-budget-http.mjs`.

G03-L1 完成後停止。等待 Architecture Review；沒有開始 G03-S3/G04。