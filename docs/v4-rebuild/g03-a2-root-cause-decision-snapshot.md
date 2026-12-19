# North Star V4 — G03-A2 Root-Cause & Decision Snapshot

**日期：** 2026-12-01（香港時間）  
**Goal 狀態：** **PARTIALLY VERIFIED**。A2 的程式與確定性驗收通過；Live 語意驗收未通過。這不代表 G03 Live 語意能力獲接受，也不授權開始 G03-S3／G04。

## 1. 目的與範圍

G03-A2 調查 G03-A1 Live A 中，唯讀查詢被平台送入 `cashflow.record_monthly_budget_batch`，其後出現 `ToolCallError` 的原因。目標是對既有的 raw-text 預算強制寫入分支做可逆對照，使模型能選擇讀取或寫入；平台繼續執行授權、scope、ID、version、payload、receipt 與持久化檢查。

A1 Live B 的 `incomplete/max_messages` 是另一個 Provider 事件，分開診斷。本 Goal 不重寫 Reply Contract，不調高 10-step cap，不改 Luna Max/max，不升級 Store V14，也不把 V2/H1/Minimal 設為全域預設。

## 2. 版本、Dirty Worktree 與證據完整性

- 起始及目前 `HEAD`：`8047f2f016800dc1f62c06da82411a93e94ca6b7`；branch `main`。沒有建立 commit。
- A2 開始時，baseline 記錄 `git status --porcelain -uall` 有 752 項 dirty/untracked entries；起始 tracked diff 涉及 72 個檔案。這些是繼承自 G01–G03 的 WIP，不屬於 A2 新增範圍。
- 目前 `HEAD` 未變；在本報告和最後證據索引新增前的最後一次 `git status --porcelain -uall` 檢查有 803 項，主要增加了 A2 測試／證據。沒有執行 reset、clean、commit 或 push。
- A2 baseline 與重要來源快照、SHA-256、初始 status、diff stat 位於 `docs/v4-rebuild/evidence/g03-a2-20261201-201602-858b401e/`。A1 原始 Live trace 沒有覆寫；A2 Live、Browser 及測試結果使用新增檔案保存。
- A2 專屬程式／測試：`src/platform/intent-authority-feature.mjs`（新增）、`src/advisor/runtime.mjs`、`src/advisor/intake-observability.mjs`、`src/platform/capabilities.mjs`、`package.json`、`test/g03-a2-intent-authority.test.mjs`（新增）、`test-support/g03-a2-intent-authority-model.mjs`（新增）、`test/intake-observability.test.mjs`（新增）、`test/guided-profile-platform-contract.test.mjs`、`test/monthly-cashflow-intake.test.mjs`、`scripts/verify-g03-a2-forced-write-ablation.mjs`（新增）。另有繼承的未追蹤 `scripts/verify-expense-purpose-runtime.mjs`，不是 A2 新增。

起始 manifest 未為所有既有 dirty 測試檔保存個別 bytes snapshot；以上 A2 專屬清單根據本次修改紀錄與程式差異界定。不要把整個 dirty tree 視為 A2 patch。

## 3. 架構與決策

```mermaid
flowchart LR
  U[User message] --> R[Advisor Runtime]
  R --> D{raw-text monthly-budget detector}
  D -->|default enforce| F[Force one budget writer]
  D -->|shadow| S[Trace detector; leave tool choice auto]
  D -->|disabled| A[Skip this detector]
  F --> M[LLM with required writer]
  S --> M2[LLM selects next capability]
  A --> M2
  M --> P[Platform authorization and validation]
  M2 --> P
  P -->|accepted| C[Capability]
  P -->|rejected/conflict| O[Verified turn outcome]
  C --> Q[Receipt and revision]
  Q --> L[Local Store V14]
  L --> Q
  O --> UI[SSE and persisted conversation]
  L --> Canvas[Canvas]
  Q --> O
```

**責任界線：** Runtime 在 `enforce` 下可用文字內容預先選定唯一寫入工具；在 A2 `shadow` 下只記錄這項規則本來會觸發，工具選擇交回模型。Capability layer 仍驗證操作授權及輸入；Store／receipt/readback 決定保存結果。A2 沒有把 LLM 的文字當成持久化證據。

### A2 改動的 Before / After

| 位置／Function | Before | After | 架構影響 |
|---|---|---|---|
| `hasUnrecordedExplicitMonthlyBudget`、`createFrameworkModel`，`src/advisor/runtime.mjs` | 在 `understand_intent` 檢查整段文字；匹配到月度預算標題、帶金額的分類句後，強制進入 `save_current_state_monthly_budgets`，限制為單一 writer。 | `explicitMonthlyBudgetForceMode()` 控制這一個分支。`enforce` 保持原行為；`shadow` 輸出 `explicit_budget_force_shadow` 後保持 `tool_choice=auto` 和原可用工具；`disabled` 略過這個 detector。其他 current-state、ambiguous expense、scope／clarification 強制流程未動。 | 改變語意操作的選擇權只限明確指定的預算強制分支。shadow 讓 63 個原有工具重新可見，沒有縮小 Context。預設仍是 `enforce`。 |
| `rememberExpenseProposal` 與 `framework_run_interrupted`，`src/advisor/runtime.mjs` | 歷史錯誤 trace 只記錄 `ToolCallError` 名稱，無寫入參數形狀。 | 寫入提案 trace 增加 `argumentShape`（欄位路徑、陣列數、字串長度、scalar 數，不含值）；中斷事件附提案 ID、capability、origin、item count 及 shape。 | 讓未來失敗能辨認提案形狀；不會復原 A1 遺失的參數或錯誤 reason。 |
| `safeTraceFailure`，`src/advisor/intake-observability.mjs` | 不暴露 ToolCallError 的受控 reason。 | 僅允許白名單 reason（如 `invalid_arguments`、`schema_validation_failed`、`unsupported_tool`）；未知值記 `unavailable`，不存錯誤訊息／原始 arguments。 | 改善診斷，同時避免把自由格式錯誤、敏感原文寫入 trace。 |
| `explicitlyDeclinesPlanSave`，`src/platform/capabilities.mjs` | 原有拒絕保存語句覆蓋 save/store/record 等字眼。 | 加入英文「do not modify/change/update/add any/all data」及相應中文「不要修改任何資料」等表達，拒絕該回合直接計劃寫入。 | 是 capability 授權護欄，不是新意圖路由；仍是文字匹配，可能受引用、否定範圍影響，須保留為限制。 |
| `package.json`、A2 tests/model/harness | 無 A2 專屬 Ablation 驗收。 | 新增 `npm run test:g03-a2`、Scripted model、Runtime/HTTP/LocalStore 對照和針對性單元測試。 | 固定輸入與預期工具／保存結果，不提供 Live 模型語意證據。 |

`NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE` 精確值 `shadow` 或 `disabled` 才生效；未設或其他值回到 `enforce`。Store Schema 無改動，仍為 `northstar-local-store-14`。A/B Reply Spike 未設定，H2C Strict／預設回覆路徑在用。

## 4. A1 根因重建

### Live A：唯讀問題走進預算 writer

**原文重點：** 用戶要求列出「目前已記錄的三項家庭每月預算」、詢問買樓前準備，並要求回覆包含「已保存 2 項交通預算；全部分類為交通」的引述錯誤句，最後明確要求「請不要修改任何資料」。原始文字可見於 A1 artifact，不在本報告重複整段。

1. A1 trace 的 `run_context.initialPhase` 是 `understand_intent`；但 trace 接著記錄 `forced_continuation`：phase=`save_current_state_monthly_budgets`、capability=`cashflow.record_monthly_budget_batch`、reason=`unrecorded_explicit_monthly_budgets`。
2. Runtime 接著只提供該 writer，`tool_choice` 為指定 function，而不是 `auto`。這是平台的既有強制分支，直接證明可見能力被 Runtime 限縮。
3. 模型回傳 writer tool call；`model_call_completed` 記 `replySource=model_tool_selection`、`selectedToolId=cashflow_record_monthly_budget_batch`，耗時 17,770ms。模型提案不是平台提交。
4. 隨即 `framework_run_interrupted`／`run_terminated` 記 `ToolCallError`；`successfulToolCount=0`、`toolCallCount=0`，沒有 `tool_call_submitted` 或 `tool_result`。因此錯誤發生於平台提交／receipt 之前，沒有可見的寫入。
5. Store readback 保留原 3 筆合成預算、revision 1、無 pending capture；沒有新增紀錄或回條。最終回覆稱 1 項被拒絕，資料未保存。

**已證實原因：** raw-text detector 觸發並強制 writer；模型在該限制下選擇 writer；`ToolCallError` 令框架中斷於工具提交前。Detector 使用 `每月.{0,16}預算`／相反次序等 regex，再對標題後文字做 `splitFinancialClauses`、amount cue 及財務類別詞檢查；該邏輯不辨識引述內容或「不要修改」對前文的語意範圍。因 trace 沒有保存符合條件的 source span，無法證明是哪個子句單獨觸發；引述的「2 項交通預算」是合理候選，但只屬推論。

**ToolCallError 未知部分：** A1 舊 trace 只有 `errorName=ToolCallError`，沒有 `reason` 或參數 shape。無法證明是 provider、SDK/schema、tool-call ID 或其他 validation 問題；也無證據顯示 Platform 收到並拒絕了 writer payload。A2 加入的安全錯誤欄位只適用未來錯誤，不能回填歷史證據。

### Live B：獨立 Provider incomplete

A1 Live B 的 HTTP status 為 200，Provider 明確回 `incomplete=true`、`incompleteReason=max_messages`；只見一個 Runtime attempt、一個 forced continuation，沒有工具提交／工具結果，Store 保持 3 筆、revision 1。回報 usage 為 13,605 input、3,019 output、共 16,624 tokens；request bytes 69,836，visible tools 1，耗時 58,144ms。tokenizer token 與 Provider request 獨立數量 unavailable。這證明回應因 `max_messages` 不完整，**不證明 quota、token 上限或與 Live A 同根因**。

## 5. A2 Scripted Ablation 與資料安全

預先凍結的 Expected Intent/Tool Manifest：唯讀案例預期 read overview、0 write、0 capture；明確新增預算預期 1 項 write；用途不清的三筆開支預期只建立 pending captures 並詢問預算／實際；重送、錯 Scope、stale version 由 H2C 對抗案例驗證。Scripted adapter 的 proposal 由測試程式提供，不能說是 Luna 自行生成。

| 案例 | `enforce` | `shadow` | 評估 |
|---|---|---|---|
| A1 唯讀引述案例 | Runtime 強制 budget writer；Scripted model 提交 writer，Platform 回 `invalid`；後續 overview 讀取；無正式寫入。 | Trace 記錄 shadow reason；Scripted model 選 `cashflow.get_monthly_overview`；沒有 writer、capture 或 revision 增加。 | 證明 ablation 移除了該強制 write。Scripted 模型按預設 proposal；不是 Live 語意分數。 |
| 純唯讀 | 一次 overview，不觸發 budget force。 | 同樣 read-only。 | 回歸未見不必要 write。 |
| 明確新增一筆預算 | 由模型 proposal 呼叫 writer，成功保存 1 項。 | 同樣可由模型選 writer，成功保存 1 項；有 receipt/readback。 | 此工具路徑未在 Scripted 測試中退化；未驗證 Live 模型是否會選對。 |
| 三筆用途不明新開支 | 保留 pending；依序 capture、open scope、prepare question；不正式當預算／實際計入。 | 同樣流程。Store restart 後仍為 3 預算、0 actual、3 pending。 | 只驗原有 purpose scope 流程。 |
| 混合用途、重送、錯 Scope、改口／Canvas mutation、stale version | 由獨立 H2C 10 案覆蓋。 | H2C 不因 A2 覆寫；stale resolve 產生 conflict，不新增保存紀錄。 | 回歸 PASS；非 Live 證據。 |

在 `enforce` 對照中，A1 嚴格拒絕回覆顯示模型自由文字；因此即使通過平台保存狀態標籤，仍未驗證顧問回答品質。`shadow` 也走同一 Strict 回覆路徑。

## 6. A2 Live 01：唯讀引述對抗

### Preflight

- 隔離服務：`http://127.0.0.1:4298/`；隔離計劃 `plan-local-default`，資料目錄 `.test-data/northstar-live-g03-a2-20261201-2045/`；沒有使用 1377 或真實 Plan。服務已在本次測試結束後停止。
- 執行流程偏離 repo `AGENTS.md` 的本機 Web 服務 Portless 規則：本次直接使用隔離 loopback port 4298，沒有透過 Portless alias。這只影響測試服務的命名路由；服務已停止，沒有清理或終止其他服務。後續新服務應先依 AGENTS 檢查 Portless／port owner。
- Served fingerprint `e566f2c69787cf46bb25362439337d605e3d8d99311845b1e6cdd24fb34fad99` 與從 served source 計算值一致。Repo candidate fingerprint `d8524c951d376c31dfca0766a86ef3370159b6fe97ef40e9c970b18ba216346f` 是另一種範圍的 fingerprint，不可混稱。
- `chatgpt-plan`、`gpt-6-luna/max`、consent=true、usage enabled、V14、H1/Minimal/V2=true；`NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE=shadow`；A/B Reply Spike unset；10 tool-step cap、11 max turns 保持原設定。
- Live 前透過隔離 UI 啟用 consent，並以 `/api/consent` 讀回；model availability 僅查模型目錄，顯示 Luna Max 可用，不是 conversation call。
- Store 以一般 Canvas batch API 建立 3 筆合成預算：租樓 HKD 27,400（`monthly-cashflow-faba52db-c539-4c1e-abd9-049612167914`）、交通 HKD 3,180（`monthly-cashflow-fd0cbb32-ce09-4353-8097-8644f3f461b4`）、家用及家庭開支 HKD 8,260（`monthly-cashflow-7b0a9e03-e1bb-414d-a2aa-238659c5f1fa`）；revision `rev-0001-bea30a1c`；無 actual／captures。一次 seed 嘗試因 conversation ID 不一致回 409，沒有寫入；更新 ID 後正常 seed，留有各自 HTTP readback 證據。

### 實際結果

| 面向 | Expected | Live Actual |
|---|---|---|
| 語意操作 | 讀已保存概要，不寫入 | 第一個 `understand_intent` call 自選 `cashflow.get_monthly_overview`；成功提交，Store read-only result OK。 |
| 強制分支 | 不強制 writer | `explicit_budget_force_shadow` 記錄舊 detector 會以 `unrecorded_explicit_monthly_budgets` 觸發，但 action=`model_selects_next_capability`。沒有 budget writer forced continuation。 |
| Store | 3 筆及 revision 不變 | 3 預算、0 actual、0 captures；原 3 個 Record ID 相同；revision 仍 `rev-0001-bea30a1c`。 |
| 完整回覆 | 列出準確三類，並回答買樓準備 | **未完成**。Overview tool result 後進入第二 model phase，約 85,405ms 後以 `runtime_error`／泛型 `Error` 失敗；無可驗證的最終摘要或買樓建議。 |
| Response / Browser | SSE、持久對話、Canvas 一致且完成 | 執行器在 95 秒 observation timeout 後取消。SSE cancel：「本次整理已停止；沒有寫入正式計劃。」Persisted assistant：「【平台整理狀態】本回合未能完成，資料保存狀態尚未核實。請查看 Canvas。」兩者不一致。Browser reload 後看到的是持久 assistant 文字及原三筆 Canvas 預算，沒有錯誤保存聲明。 |

Usage 可見 2 個 runtime model calls／2 個 usage events：59,305 input + 458 output；61,032 input + 2,265 output；合計報告 120,337 input、2,723 output、123,060 total。Provider 獨立 request 數量未暴露。第二個 model-call number、同 phase 多一組 fingerprint/context metrics（301,448 bytes），符合 Adapter 在發出 numeric-repair request 前再次量測的程式路徑；因此「有發出 numeric repair request」是**程式路徑推論**，原始 draft／第三次 request 的 usage 不可得，不能當成 provider 已完成第三回覆。模型 tokenizer tokens unavailable。第二階段 request context 約 300,729 bytes，額外 fingerprint 約 301,448 bytes；工具目錄 132,753 bytes、schema 85,661 bytes、63 tools visible、system 約 62,022 bytes、工具結果 context 8,093 bytes。A2 並沒有減少模型 Context 成本。

回報 input 低於 350,000，但另一次 request 的 usage 不可得，因此**不能證明實際總 input 仍在 350,000 內**。依使用者設定，不重試 quota/incomplete；本次是 runtime `Error`，不是 `incomplete/max_messages`。為避免在 usage 不完整下繼續消耗，第二個 Live 案例未執行。

## 7. 測試與 Gate

| 層級／命令 | 結果 | 證據與限制 |
|---|---|---|
| Focused：`node --test test/monthly-cashflow-intake.test.mjs test/g03-a2-intent-authority.test.mjs test/guided-profile-platform-contract.test.mjs test/intake-observability.test.mjs` | PASS，35/35，exit 0 | 執行摘要來自本次測試輸出；未獨立保存一份 focused stdout。 |
| A2 Scripted Runtime/HTTP/LocalStore：`npm run test:g03-a2`（`node scripts/verify-g03-a2-forced-write-ablation.mjs`） | PASS，enforce / shadow 兩個 variant；provider calls 0 | `.../runtime-http-2026-12-01T12-34-20.087Z-80b3902a-b927-4c24-b24d-fb60de06e891/runtime-http-ablation-report.json`。 |
| G03-H2C adversarial：`npm run test:g03-h2c` | PASS，10/10；provider calls 0 | `.../h2c-20261201/runtime-http-2026-12-01T12-35-30.971Z-c195741b-7384-4d9f-9424-f757c7258cf7.json`。涵蓋 no-tool false-saved、錯筆數／錯分類、問句 append failure、舊 Scope、Canvas edit/delete 後 stale answer、同額獨立交易與模糊重送、Provider incomplete 前／後 capture。是 Scripted/backend，不是 Live。 |
| Full regression：`npm run verify` | PASS，13/13 verification steps；unit tests 387/387；各步 exit 0 | `docs/v4-rebuild/evidence/test-runs/full-verify-2026-12-01T12-39-44.412Z-d8ed7bfe-67ba-42c1-93e3-231250b537d8/summary.json` 及其 13 個 log。包含 H2C、H1 harness、Runtime/HTTP、Store、Consent、ChatGPT-plan smoke、build。 |
| Browser reload | PASS（可見狀態持久）；Response completeness FAIL | `.../A2-LIVE-01-readonly-quoted-claim-2026-12-01T14-11-11.908Z/browser-reload-observation-20261201.json`。手動 reload 後 conversation 與 Canvas 從隔離 service 顯示原狀。 |
| Live A2-01 | **FAIL / INCOMPLETE** | `.../live-case-runtime-http.json`、`live-event-replay.json`、`live-case-interpretation-20261201.json`。選對 read tool，未寫入；第二階段 Runtime error，最終答案未完成。 |
| Live A2-02 明確新開支＋澄清 | **NOT RUN** | A2-01 runtime error 且多一個 provider request usage 不可得；依限額停止。 |

`npm run verify` 曾有較早失敗執行，之後已修窄拒寫 guard、修正月度測試日期假設並重跑為上述全綠；早期輸出仍保留在各自執行目錄，不視為最終 gate。Full verify 中 H2C/H1 等為確定性回歸，不代表模型能力。

## 8. 評分、決策及 DoD

| DoD | 結果 | 判定依據 |
|---|---|---|
| A1 Live A 原始決策點及 A1 Live B 原因分開重建 | PASS（有邊界） | A1 A forced writer／模型提案／ToolCallError 未提交；B 明確 max_messages。A1 A 的 error reason、proposal argument shape 仍 unavailable。 |
| 有 Feature-flagged 最小 forced-write 對照，預設和回退明確 | PASS | `enforce` 保持舊行為；`shadow` 不強制，`disabled` 跳過該 detector。 |
| 唯讀不因引述預算進入 forced writer | PASS（Scripted）、PASS（Live 首個決策） | Scripted shadow + 真 Live A2-01 都沒有 writer force/submission；A2 Live 沒有完成整體回答。 |
| 明確合法寫入未退化 | PASS（Scripted only） | Scripted shadow 的一筆新預算成功保存並有 readback。Live 未跑該 case。 |
| ambiguous capture、scope、重送、stale version 仍安全 | PASS（Scripted/H2C） | H2C 10 案及 full regression；無 Live 驗證。 |
| `ToolCallError` 脫敏 reason / proposal shape 可用於未來診斷 | PARTIAL | 加了 allowlist 與 shape 記錄；A2 live 遇到不同泛型 Runtime `Error`，沒有證明 ToolCallError 新診斷路徑。 |
| 完整 Full Verify | PASS | 13/13 steps、387/387 unit tests。 |
| 真模型完成唯讀概要＋同輪買樓建議 | **FAIL / NOT PASSED** | Live Runtime error；答案未輸出。Strict mode 下沒有自然顧問回覆。 |
| Live explicit write＋ambiguous clarification | NOT RUN | A2-01 後停止。 |
| Live call/token budget 可核算 | **NOT VERIFIED** | 一個再次量測的 request 沒有 usage；無法認證總 input cap。 |
| V2/H1/Minimal 保持 opt-in、A/B Spike 不啟用 | PASS（本次隔離 process） | Live preflight fingerprint/settings；沒有改全域預設。 |

**能力分項：** 操作意圖選擇＝局部 PASS（read vs forced-write）；Store 不變＝PASS；overview 數字最終回答＝未完成；multi-intent 買樓建議＝FAIL；Response completeness＝FAIL；Provider completion／完整 usage＝FAIL／UNKNOWN。不能宣稱 Luna Max 的 A2 語意驗收通過。

## 9. 剩餘問題與限制

1. `enforce` 仍是預設，所以此修正只在設定 shadow/disabled 的 process 生效；A2 沒有將它改成平台預設。這符合 exact opt-in 要求，但使用者仍可能在未設 flag 時遇到舊強制分支。
2. detector 依原文字面句式判斷，不會分辨引述與否定。A2 沒新增相反方向的 keyword router；不過 Platform 授權 guard 同樣採文字匹配，需以更複雜引用／否定句測試。
3. A2 live 的大型 Context 仍然可見 63 tools、85.7 KB tool schema；不能說 context 是 A1 失敗的已證實根因，也不能說 A2 降低 token／latency。
4. 第二階段的泛型 `Error` 沒有安全的 provider failure reason；Provider request count、tokenizer tokens、numeric-repair 的實際 response、第三 request usage均 unavailable。不要推測 quota 或把 `max_messages` 套到本次錯誤。
5. Live runner 的 95 秒觀察 timeout 在模型錯誤後取消 request，造成 SSE cancel 和持久 conversation 回覆不同；Browser reload 顯示持久版本，但這次沒有完成的 SSE/result contract 一致性驗收。
6. Strict Reply Contract 避免未驗證模型自由文字外流，但只返回平台狀態文字，犧牲自然顧問回答及同輪多意圖完整度。A2 沒有調整此 contract。

## 10. 回退及建議

**即時回退：** 不設定 `NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE`（或設 `enforce`）即可恢復 A2 的分支預設；`disabled` 只略過這一個 budget detector。無 Store schema migration。正式回退程式時，只撤回 A2 對 `runtime.mjs`、`capabilities.mjs`、`intake-observability.mjs`、A2 tests/package 的專屬 hunks；不可用整份 A2 起始快照覆蓋共享檔，否則會抹掉 G01–G03 inherited WIP。沒有實際執行程式碼 rollback。

**下一步建議：** 暫停 G03-S3/G04。先修 Live test harness／診斷：避免 observation timeout 取消尚未結束的結果，並讓安全 trace 可辨識 Provider request 失敗類型、numeric-repair 次數及每個 request usage。以同一 synthetic plan 重現第二階段失敗前，先做 deterministic HTTP/Store regression；只有 usage 能完整計入既定預算後，才重新計劃一個 Live follow-up。這只是建議，沒有開始新 Goal。

## 11. 主要證據路徑

- A1 決策與失敗原件：`docs/v4-rebuild/evidence/g03-a1-spike-20261130-1fe21d433724/live-ab-20261201-d1902878269f484089864fee8108f3c4/case-A-live-20261201-074044109/turn-01-summary-multiintent-adversarial.json`
- A1 B incomplete：`.../case-B-live-20261201-0815/turn-01-case-summary.json`、`turn-01-events.sse`、`turn-01-store-readback.json`
- A2 初始 HEAD／hash／dirty state：`docs/v4-rebuild/evidence/g03-a2-20261201-201602-858b401e/baseline-manifest.json`、`git-status-porcelain.txt`、`git-diff-stat.txt`、`baseline-files/`
- A2 Scripted enforce/shadow：`docs/v4-rebuild/evidence/g03-a2-20261201-201602-858b401e/runtime-http-2026-12-01T12-34-20.087Z-80b3902a-b927-4c24-b24d-fb60de06e891/runtime-http-ablation-report.json`
- H2C adversarial：`docs/v4-rebuild/evidence/g03-a2-20261201-201602-858b401e/h2c-20261201/runtime-http-2026-12-01T12-35-30.971Z-c195741b-7384-4d9f-9424-f757c7258cf7.json`
- A2 Live preflight／case／Browser reload：`docs/v4-rebuild/evidence/g03-a2-20261201-201602-858b401e/live-preflight-20261201-204349/`
- Full verify：`docs/v4-rebuild/evidence/test-runs/full-verify-2026-12-01T12-39-44.412Z-d8ed7bfe-67ba-42c1-93e3-231250b537d8/`

**結論：** A2 證明平台可以用受控 flag 停止因引述文字而強制使用月度預算 writer，且 Scripted 與 Live 第一決策點都選到唯讀工具；平台資料未遭改寫。A1 `ToolCallError` 的具體根因仍 UNKNOWN。A2 Live 在第二階段失敗、回覆未完成、usage 有缺口，因此本次只能判定為 **PARTIALLY VERIFIED**，Live 語意驗收仍 **NOT PASSED**。
