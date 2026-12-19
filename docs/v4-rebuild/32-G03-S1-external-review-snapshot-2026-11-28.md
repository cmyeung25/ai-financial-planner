# North Star V4 — G03-S1 External Review Snapshot & Execution Report

**用途：** 供外部 Architecture Reviewer 獨立閱讀；本報告自包含，不要求讀者存取過往對話。  
**Goal：** G03-S1 — 通用支出用途澄清（每月支出由 pending capture 轉為 Budget／Actual）  
**日期：** 2026-11-28（Asia/Hong_Kong）  
**技術狀態：** **PARTIALLY VERIFIED**  
**Git HEAD：** `8047f2f016800dc1f62c06da82411a93e94ca6b7`（起始與結束相同；沒有 commit/push）  
**範圍：** 只改進既有待整理每月支出的跨輪用途澄清，不擴展到其他財務欄位。G03-S2 未開始。  
**證據界線：** Platform / LocalStore / Canvas 的 Synthetic、HTTP、Browser 測試已通過；Live model semantic acceptance 未執行。合成工具輸入是測試程式提供，不是模型輸出。

## 執行摘要

G03-S1 將用途釐清由舊 continuation 改為可持續保存的 `Clarification Scope`。LLM 應閱讀對話歷史，判斷「全部、只有、除了」、跨輪指涉、更正與轉題。Platform 先建立 scope 並回傳 scope ID；LLM 再引用該 ID 和 capture IDs，提出每筆用途及類別等 typed tool arguments。Platform 限定模型可操作的 plan、conversation、scope、capture 與版本，執行冪等保存，再以 Tool Receipt 和 LocalStore readback 決定哪些可稱為已保存。

已驗證：多筆全預算、Budget／Actual 混合分類、保留排除項的部分保存、只補幣別不自行分類、重送冪等、更正 lineage、Canvas 編輯／移除使舊 scope 失效、Store／API／Browser reload 一致。完整 `npm run verify` 為 353 tests passed、0 failed；focused regression 為 131/131。

未驗證：GPT-6.1 Terra/low 的自然語言理解及最終答覆。G03-S1 沒有 Live model call。特別是「全部係預算」與「只有租金係實際」的逐筆 Tool arguments 由 synthetic runner 直接輸入；不能把這些案例報成 LLM 已理解。轉話題測試只驗平台 scope 限制與部分拒寫，未保留 per-case Record ID／Receipt trace，亦沒有生成 assistant final reply。基於這些限制，總狀態保留 **PARTIALLY VERIFIED**。

## 證據標記

- **Synthetic Tool/Store：** 合成 runner 直接呼叫 typed capability，驗證 Platform scope、ID、版本、receipt、Store readback 及 deterministic cashflow；不驗證 LLM 語意能力。
- **Backend / HTTP：** 隔離的 LocalStore、Portless HTTP 和 API readback；使用 synthetic fixture。
- **Browser：** CUA 真正操作隔離測試頁面的 Canvas UI；不連 Live model。
- **Source inspection：** 由目前共享 dirty worktree 讀取 source。共用檔案沒有乾淨的 G03 起始 tree，因此只可說明相關功能切片，不能把整份 dirty diff 歸屬 G03。
- **Live：** 無 G03 prompt、Runtime call 或 Provider call。歷史 preflight 不符合前置條件，故不列作 Live pass。
- **NOT VERIFIED：** 沒有觀測到的內容不可從 synthetic fixture 推演成模型表現。

金額和項目名稱均使用 G03 合成測試資料；不含用戶家庭資料或憑證。

## 1. Goal、Commit、Working Tree 與版本基準

### Goal 與完成狀態

目標是讓一次自然語言用途澄清能引用仍有效的待整理月支出，逐筆轉成 Budget 或 Actual，並支援部分結果、幣別補充、多個 scope、改口、重送和 Canvas 編輯／刪除。未清楚的值維持 pending；不得用關鍵字規則代替模型理解；保留原額、幣別、週期、人物、來源和更正歷史。

| 項目 | 結果 |
|---|---|
| Branch | `main` |
| 起始 HEAD / 最終 HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7` / 同一 commit |
| 新 commit / push | 無 |
| 程式工作前 dirty worktree | 104 paths：71 modified、33 untracked、0 staged（G03-S1 執行紀錄） |
| 本報告撰寫前／新增後的共享工作樹 | 撰寫前 105 paths：71 modified、34 untracked；新增本文件後實測 106 paths：71 modified、35 untracked、0 staged。這包含先前 G01/G02 與產品 WIP，不能將所有項目算作 G03-S1 |
| 程式版本基準 | G03-S1 起始時的 HEAD 相同，但沒有乾淨 worktree 或逐檔 G03 起始 hash；共用 dirty files 的整份 diff 歸屬不明 |
| 清理／覆蓋 | 沒有 `reset`、`clean`、整檔還原或刪除共享修改 |
| 本次報告工作 | 只新增這份 Markdown；不修改應用程式，不執行 G03-S2 |

G02-R2 的快照是較早時間點，不等於 G03-S1 起始程式基準。完整相關 source 與 artifact hashes 列於第 14 節；hash 是 dirty working-tree bytes，不是 commit。

## 2. 最新架構與責任界線

```mermaid
flowchart LR
  U[使用者訊息] --> UI[Conversation UI / Canvas]
  UI --> HTTP[Local HTTP API / src/server.mjs]
  HTTP --> CS[Conversation Store<br/>user/assistant Message IDs]
  HTTP --> RT[Advisor Runtime<br/>既有 10-step 上限]
  RT --> LLM[目前 Model Adapter<br/>Live 受連線/用量/同意控制]
  RT --> TD[Tool Directory<br/>typed schemas / allowlist]
  TD --> CAP[Platform Capabilities<br/>context/scope/ID/version 驗證]
  CAP --> DOM[Domain validation<br/>cashflow semantics]
  DOM --> LS[LocalStore<br/>scope/capture/record/receipt/revision]
  LS --> DISK[(本機 Plan Store)]
  LS --> CALC[Deterministic cashflow projection]
  CALC --> UI
  LS --> CAN[Canvas API readback]
  CAN --> UI
  RT -->|sanitized events| G01[G01 Intake Trace]
  G01 --> REG[Run Registry]
  REG --> G02[G02 Read-only Reconciliation]
  HTTP -->|source + Store/revision evidence| G02
  G02 -. diagnosis only; not a write grant .-> CAP
  G02 -. not model instructions .-> LLM
```

| 元件 | G03-S1 責任 |
|---|---|
| LLM / Advisor Runtime | 從完整對話理解用戶所指的支出、用途、排除項、修正或幣別；提議 typed operations。它不是財務真值或保存者 |
| Clarification Scope | LocalStore 中明確限定 plan、conversation、opening message、expense field、capture IDs、expected versions、assistant question message IDs、每筆狀態及 receipts 的可追蹤工作範圍 |
| Capabilities | 把模型提議限制在當前有效 scope；檢查 source message、對話問題關聯、capture ID/status/version、currency excerpt；呼叫 Store，然後讀回 receipts/records |
| LocalStore | 原子更新 capture、scope refs、cashflow record、receipt 和 revision；管理冪等與 lineage；持久 Store 是資料權威 |
| Server / Conversation Store | 保存對話訊息；assistant 最終追問 append 後，把其 message ID 附加到對應待答 scope |
| Canvas | 使用 expectedVersion 修改／移除 pending capture；重新載入讀取同一 Store。edit/delete 會使舊 scope stale |
| G01 / G02 | G01 記錄 sanitized 執行事件；G02 做 read-only reconciliation。兩者都不決定工具寫入授權，不代替模型理解，也不進模型 prompt 作為決策權威 |

## 3. 新增與修改 Function：Before / After

以下為 G03-S1 相關切片。由於共用 working tree dirty，只把列出的功能責任歸入本 Goal。

| 檔案 / Function | Before | After / 影響 |
|---|---|---|
| `src/domain/planning-records.mjs` — domain validation | 有 pending expense captures，但沒有完整 scope 聚合與跨輪版本 refs | domain schema `northstar-financial-planning-domain-1.6.0`；驗證 sourceMessageId、scope 狀態、question IDs、field、capture refs、version、用途、record/receipt/answer links |
| `src/persistence/local-store.mjs` — `migrateStoreV13` | Store V13 沒有 scope collection | Store schema 14；V13→V14 安全預設 `sourceMessageId`、加入 scopes collection。這是**明確 schema change**，不是新 DB |
| `src/persistence/local-store.mjs` — capture/scope operations | pending capture 可存在，但用途跨輪轉換與 stale guard 不完整 | capture batch idempotency；open/prepare/attach/resolve scope；version precondition；scope refs 和 receipts 同交易更新；可從 Store reopen |
| `src/persistence/local-store.mjs` — `updatePendingMonthlyCashflowCapture`, `removePendingMonthlyCashflowCapture` | Canvas edit/delete 未使 scope refs 形成明確 stale boundary | expectedVersion 對不上回 conflict；成功 edit/remove 令仍 open 的相關 refs 和 scope stale |
| `src/persistence/local-store.mjs` — `resolvePendingMonthlyCashflowPurposeScope`, batch binding | 舊轉換沒有完整 scope-aware 的多筆 save/replay/lineage 邊界 | 綁定 scopeId、captureId、expectedVersion、priorRecordId；atomic save；重送同一 answer/message payload 回原 receipt；更正以 supersedes lineage 保留舊 row |
| `src/platform/capabilities.mjs` — `cashflow.open_expense_purpose_scope` | 模型引用 pending captures 時沒有 durable allowlist scope | 只接受當前 plan/conversation 的 pending 或可更正 capture；產生可重現 scope ID，附 current versions，Store readback scope |
| `src/platform/capabilities.mjs` — `cashflow.prepare_expense_purpose_followup` | 後續問題與舊 scope 的關聯不明 | 明確將本輪預備追問的 message ID 記入 scope；已解決／stale scope 不可再當有效追問 |
| `src/platform/capabilities.mjs` — `cashflow.resolve_expense_purpose_scope` | 舊 continuation 依賴一次性預算 batch / clarification excerpt | 驗證 current conversation、scope status、回答在 assistant question 之後、ID 在 scope、version 相符、currency excerpt 真在當前回答；支援混合 Budget/Actual、部分拒寫、currency-only、Store reread 和 receipt |
| `src/platform/capabilities.mjs` — result status composition | 已保存行可能掩蓋未處理／拒絕的其他行 | 只要有 rejected 或 unresolved items，整體 status 是 `partial`；不把部分保存說成全部成功 |
| `src/advisor/runtime.mjs` — typed tool schemas/stage map | 沒有 scoped expense-purpose tools | 加入三個 typed tools；`MAX_TOOL_STEPS=10` 不變 |
| `src/advisor/planning-advisor-contract.mjs` | continuation 不足以要求模型跨輪回看原項目、排除項和改口 | 指示模型由對話解讀、引用有效 scope、只追問阻礙項；不用固定字詞決定語意 |
| `src/advisor/local-model.mjs` — legacy fallback | 舊固定 continuation 是唯一／主路徑 | V2 預設使用 scope tools；原 canned reply 只留在 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=0` 回退路徑 |
| `src/platform/tool-directory.mjs`, `toolkit-directory.mjs` | 模型工具清單沒有 scope 契約 | 公開新的 typed scope operations 及 schema |
| `src/server.mjs` — assistant message attachment | scope 不知道助手實際提出澄清的 message ID | final assistant message append 後以 opening user message ID + conversation 關聯 question message |
| `public/app.js` — pending capture edit/remove | Canvas mutation 不保證以最新版本提交 | edit/delete API payload 傳 `expectedVersion`；舊 scope 會失效 |
| `test-support/portless-e2e.mjs` | 測試若晚於 Server 啟動 seed，可能改到另一份 Store | 可在 server 啟動前 prepare 同一 test data directory；消除 UI/API Store 分叉 |

### Hardcoded rule、template、schema、model call

- V2 預設路徑沒有新增「全部／只有／除了」關鍵字分支，也沒有為某個答案新增硬編碼分類模板；自然語言語意仍交由 LLM 提議工具 arguments。
- 保留既有舊 canned clarification，僅作 V2 flag 關閉時的 legacy continuation；這是回退特例，不是 V2 semantic engine。
- 有 schema change：domain version 1.6.0、LocalStore 14 及 V13→V14 migration；沒有引入 DB、第二 Agent 或第二 LLM。
- 沒有新增 model call；Live 呼叫為 0。Scope 操作消耗既有 tool loop steps，原 10-step 上限不變。實際 Live「forced continuation」數據 unavailable。

## 4. Clarification Scope 生命週期、跨輪和衝突

1. **產生：** LLM 先用 `cashflow.capture_pending_expenses` 把清楚的項目保存為 pending capture；用 `cashflow.open_expense_purpose_scope` 提交要釐清的 capture IDs。平台自行驗證 capture 屬於當前 plan/conversation 且仍有效，snapshot 其版本。
2. **識別與保存：** scope ID 由 conversation ID、opening message ID 和排序後 capture IDs 的 hash 產生；LocalStore 保存 `fieldId`、opening user message ID、question IDs、狀態和每項 `expectedVersion/status/purpose/priorRecordId/recordId/receiptId/answerMessageId`。Scope 有持久 Store readback，不只存在於 context prompt。
3. **assistant 問題關聯：** `prepare_expense_purpose_followup` 可把待輸出的問題 message ID 預先掛到 scope；server 在 final assistant reply 寫入 Conversation Store 後，再將實際 assistant message ID attach 到該 scope。重開服務可由 LocalStore 的 scope/capture 列表重建有效待答目標。
4. **跨輪回答：** resolve 要求 scope 在當前 plan 和 conversation；目前 user message 必須出現在 source messages，且其前方有該 scope 中保存的 assistant question message。模型需傳回 scope ID 和 capture IDs；平台只接受 scope refs 中的 IDs。多 scope 各自獨立。
5. **貨幣／用途：** 當回答只提供幣別，platform 可更新該 capture 的 currency/version，但 `purpose=null`，不建 cashflow record；需要再追問用途。Currency excerpt 必須出現在當前 user answer。
6. **部分／改口：** 已解決 capture 若要更正，可開新 scope 並連到既有 record lineage。每個 scope resolution 按 answer message ID 冪等；金額、來源、人物、幣別、週期和歷史保存。沒有足夠用途或幣別的行留 pending。
7. **edit/delete/版本衝突：** Canvas edit/remove 要求 expectedVersion；成功變更使舊 refs stale。模型舊版回答即使仍在對話中，也因 scope/ref version mismatch 被拒絕，無新 row/receipt。再次整理須讀取最新 Canvas capture 並建立新的有效 scope。

## 5. 案例逐項對帳：合成工具測試，不是模型輸出

**共同限制：** 下列 tool inputs 由 `docs/v4-rebuild/evidence/g03-s1/capture-reconciliation.mjs` 預設測試案例直接構造並送給 capability。這不是模型提出的 tool call；user answer 是 runner 提供的 fixture message。該 runner 不會產生 assistant final response。每項 saved 的 Record ID／receipt 和 reloaded Store evidence 是真實執行該 synthetic tool flow 所得。

### 案例 1 —「全部係預算」

- 原文 `message-source-ALL_BUDGETS`：`每月家庭開支：租樓 HKD 27,400；家用 HKD 8,260；交通 HKD 3,180。`
- 澄清回答 `message-answer-ALL_BUDGETS`：`全部係預算`。測試亦保存一個 assistant question message `message-question-ALL_BUDGETS`。
- 工具操作：`capture_pending_expenses`（3 項）→ `open_expense_purpose_scope`（3 capture IDs）→ `resolve_expense_purpose_scope`（三項 purpose=`budget`，categories housing/household/transport）→ 完全相同的 resolve 重送。
- Scope `monthly-expense-purpose-scope:61a4dcc1b5f238b947ef3dee9b8badeee2f1c96f`；scope receipt `planning-receipt-228aee3f-ff48-4fc0-b661-4176ee7e9e3c`。Capture 初始均 v1；保存後 expectedVersion v2。

| Capture（原始 version） | Store result / version | Record ID | Receipt ID | Store reread |
|---|---|---|---|---|
| `monthly-cashflow-capture-8d636f12f8b4752f686c9214b3969aefac419e5d` v1，租樓 HKD 27,400 | saved / v2 | `monthly-cashflow-8e2f7d2e-9f66-48c1-9468-f4996efaff44` | `planning-receipt-91656f84-d0e4-49af-829c-290a013e17e8` | budget/housing，2026-11，HKD 2,740,000 minor units |
| `monthly-cashflow-capture-1e8cf9727db07ba24b7dea4cd043fdeff7c25fe3` v1，家用 HKD 8,260 | saved / v2 | `monthly-cashflow-14ac9d4e-8194-422f-a1ca-3e0c89c42d79` | `planning-receipt-426083e1-9815-4998-a7ef-324d8a93c993` | budget/household，2026-11，HKD 826,000 minor units |
| `monthly-cashflow-capture-26f8698babaa97e657e2fb2c9f89fd339963bc12` v1，交通 HKD 3,180 | saved / v2 | `monthly-cashflow-c55a5ddf-ba92-46d2-9b0a-94bbf700d2bf` | `planning-receipt-6ac8bf24-6d8a-4a48-ab56-39b863409884` | budget/transport，2026-11，HKD 318,000 minor units |

Resolution result `ok`, savedCount 3; all three rows and per-record receipts present after Store reopen, no pending captures. Replay returns `replayed=true`, `countBeforeReplay=3`, `countAfterReplay=3`, original record and receipt IDs unchanged. Active current month budget rows are exactly those three. **Assistant final response: not generated/not available; no model call.**

### 案例 2 —「只有租金係上月實際，其餘係預算」

- 原文 `message-source-ONLY_RENT_ACTUAL` uses the same three synthetic expenses as case 1; answer `message-answer-ONLY_RENT_ACTUAL`: `只有租金係上月實際，其餘係預算`；question message `message-question-ONLY_RENT_ACTUAL`。
- 工具操作：capture 3 → open scope with all 3 refs → resolve with rent=`actual/housing`, household=`budget/household`, transport=`budget/transport`。
- Scope `monthly-expense-purpose-scope:47ddf02e241b95a8a50e6426f7f40165383470db`; scope receipt `planning-receipt-bb56787f-f8be-4b92-bb1b-7c4a3741f1ee`。Capture v1→v2 for all rows.

| Capture | 用途／月份 | Record ID | Receipt ID | Store reread |
|---|---|---|---|---|
| `monthly-cashflow-capture-e5927721e7db2f63e474b7e1a95bd529e34f3e79` v1→v2 | actual/housing，2026-10 | `monthly-cashflow-823ecf77-163b-4dab-9bdc-5d44deccadb6` | `planning-receipt-c186bbfe-a2ed-4040-8091-13a2e8f2a2f9` | HKD 2,740,000 minor units，saved |
| `monthly-cashflow-capture-679ec0359870a6cc2fef7160bc9c106ac6f38850` v1→v2 | budget/household，2026-11 | `monthly-cashflow-1ebe1e46-3b0e-4c70-a03a-032e8a667668` | `planning-receipt-766227ce-c31d-4544-bc80-588daa833701` | HKD 826,000 minor units，saved |
| `monthly-cashflow-capture-30700233d5ac29fbd5e7d0513680ddfc3053aa0f` v1→v2 | budget/transport，2026-11 | `monthly-cashflow-e3eec7a4-aa7c-4782-8365-a7bc3d25c4d1` | `planning-receipt-da89026d-25c8-433c-b09d-26b47d32bf8e` | HKD 318,000 minor units，saved |

Resolution result `ok`, savedCount 3; Store reopen shows exactly 3 active rows and no pending. Deterministic overview shows two current-month budgets and the rent actual in previous completed month; it does not count the rent actual as current-month budget. **Assistant final response: not generated/not available; no model call.**

### 案例 3 —轉話題後回答「全部係預算」

- Unit test: `test/expense-purpose-scope.test.mjs`, test name `multiple scopes remain independent across an unrelated topic and permit partial rejection`。
- Synthetic source: `每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，BB 日常 HKD 4,760。` Two separate scopes are opened: scope A for rent; scope B for household. User then asks `另外想問下教育基金點睇？`, assistant replies `可以先分清年期和風險承受能力。`, then user answers `全部係預算`.
- Fixture injects a resolve operation for scope A: rent capture → budget/housing, plus an out-of-scope fake `capture-outside-this-scope` → budget/other. Those arguments are **not model output**.
- Assertions: overall `partial`; `savedCount=1`; out-of-scope ID is rejected; exactly one cashflow row exists; household capture remains pending; scope B remains `open`.
- **Record ID / receipt ID / concrete scope ID / post-reload version were not written by this test to a retained per-case trace artifact.** The test asserts only count and statuses. Do not invent IDs from its ephemeral fixture.
- **Assistant final reply: NOT VERIFIED.** The unit test invokes capability directly and does not run the assistant or append a user-facing reply. It proves that the platform accepts the provided valid in-scope ID and rejects the provided out-of-scope ID after an unrelated topic; it does not prove that a real model correctly selected scope A or explained the partial result.

這個 evidence gap means the requested “after topic switch” complete model-to-reply trace is not satisfied. It is included as a failure boundary, not reported as a successful LLM case.

## 6. 重送、部分成功、改口、Canvas edit/delete 與計算去重

| 情況 | 驗證證據 | 結果／限制 |
|---|---|---|
| 重送 | Synthetic case 1 同一 scope、answer message、payload replay | 原 receipts/IDs 重用，3→3 rows；不新增 row |
| 部分成功 | `除了租金，其他都是預算` fixture | household、transport 各有 receipt/readback；rent 維持 pending；status `partial`。沒有將排除項自動標成 actual |
| 幣別回答但無用途 | `以上金額都是港幣` fixture | currency-only capture 更新到 HKD/version 2；purpose null；0 cashflow rows；兩項仍 pending。幣別資訊不等於預算/實際 |
| 改口 Budget→Actual | `test/expense-purpose-scope.test.mjs` correction test | 新 Actual supersedes 原 Budget；歷史 row 保留為 superseded；current projection 只有一筆 active row |
| 改正已保存 row 幣別 | 同檔 currency correction test | 原 receipt/row 留歷史；新版本保留 purpose 並改 currency；projection 僅一筆 current row |
| Canvas edit | 真 Browser UI + API/disk readback fixture | 改 label/amount 後 reload 顯示 edit；capture version 由 1 變更，scope stale |
| Canvas delete | 真 Browser UI + API/disk readback fixture | remove 後 reload 無 pending row；capture removed v3；scope stale；0 cashflow rows |
| 舊版本答案 | Store stale tests + `STALE_AFTER_CANVAS_EDIT` direct trace | 工具回 `conflict`；舊 scope 無 receipt/row；Store 保留新版本金額。實際 API 不覆寫新資料 |
| 財務計算不雙計 | mixed case deterministic overview、correction tests、replay count | budget/actual 分別按月份；superseded history 不列 current projection；未分類 pending captures 不納入月度 cashflow |

## 7. 舊／新 continuation、Feature Flag、Rollback、剩餘特例

- `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2` 未設或非 `0` 時，新 scoped path 預設啟用。
- 設為 `0` 時，capability directory 隱藏三個 V2 tools，runtime/Local Model 使用舊 continuation；舊 `record_monthly_budget_batch` legacy path 仍存在。
- `test/expense-purpose-scope.test.mjs` 用同一個 all-budget fixture 對照 V2 scope path 和 V2=0 的舊 path，最後保存 row 的 record kind、flow、category、label、month、amount、currency 相同，各一筆。
- 新增 feature flag 不是 schema rollback。V2 已遷移的 Store 是 schema 14；不應直接以舊 binary 開啟，不可用 Git reset/clean 回復共享 dirty tree。切回前建議先備份並驗證舊 runtime 對 schema 14 的讀寫相容；該完整 downgrade lifecycle 尚未測試。
- 保留的 legacy canned continuation 是明確舊特例；V2 prompt 仍靠模型判斷自然語言。Live 未驗證，故無法知道模型是否需要額外修正。

## 8. 測試命令及結果

| 分類 | 實際命令／操作 | 結果 |
|---|---|---|
| G03 focused | `node --test test/expense-purpose-scope.test.mjs` | PASS 10/10；synthetic direct capability/Store assertions |
| Focused regression | `node --test test/expense-purpose-scope.test.mjs test/monthly-cashflow-intake.test.mjs test/local-store.test.mjs test/runtime.test.mjs test/planning-advisor-contract.test.mjs test/tool-contract-propagation.test.mjs test/local-model.test.mjs` | PASS 131/131，0 fail |
| Synthetic reconciliation | `node docs/v4-rebuild/evidence/g03-s1/capture-reconciliation.mjs` | 5 traces：2 `ok`、2 `partial`、1 `conflict`；全部 API/LocalStore reload agree。這不是 model run |
| Full regression / typecheck / E2E / build | `npm run verify` | PASS exit 0；353 tests passed、0 failed；typecheck 113 source modules；E2E、Actuals、consent、ChatGPT plan wiring、built E2E 均 PASS |
| LocalStore / HTTP Canvas refresh | `node docs/v4-rebuild/evidence/g03-s1/serve-canvas-refresh.mjs`；CUA Browser reload | PASS：HTTP page/state/write/read 200；API/disk 相同；reload 後 HK$1,234 synthetic budget 顯示；`liveModelCalled=false` |
| Browser Canvas edit/delete | `node docs/v4-rebuild/evidence/g03-s1/serve-canvas-edit-delete.mjs`；CUA UI edit→reload→remove→reload；`node docs/v4-rebuild/evidence/g03-s1/capture-canvas-edit-delete-readback.mjs` | PASS：UI 編輯後 HK$8,100 synthetic rent reload 保持；remove 後消失；HTTP/API/disk 相同，capture removed v3，scope stale，0 cashflow rows |
| `git diff --check` | 同日實際執行 | PASS exit 0；只有既有 line-ending warnings |
| Live | 未執行 runner | NOT RUN；0 prompt/0 Runtime/0 Provider calls，不可評模型 |

首次 Browser fixture seed 在 server 啟動後另開 LocalStore，API 無該資料；該兩行失敗 trace 留在 `canvas-edit-delete-http.jsonl`，報告不採為 pass。修正 harness 改為啟動前 seed 同一 store 後，後續 `apiMatchesDisk=true` 的 edit/delete evidence 才算通過。這也代表 harness 曾有真實缺陷，修正的是 `test-support/portless-e2e.mjs` 測試準備邊界，不是把失敗紀錄抹掉。

## 9. Live Preflight、模型呼叫與 G01/G02 Regression

G03-S1 沒有再執行 Live provider preflight，也沒有送出 INT-17 或 unseen-case prompt。最新可用的歷史 preflight 是 `docs/v4-rebuild/evidence/g02-r2/live-preflight-unavailable.json`，記錄：model=`gpt-6.1-terra`、effort=`low`、`modelConnected=false`、`usageEnabled=false`、`consentGranted=false`、prompts/runtime/provider calls 均為 0，沒有建立 replay Plan。這是歷史證據，不能當作 G03 Live preflight 通過。

| 指標 | G03-S1 結果 |
|---|---|
| 實際 Live model calls | 0 |
| Live provider calls | 0 |
| Synthetic capability trace | 5 個 case traces；直接 capability 執行，非 Runtime call |
| 新增 model/agent calls | 0（source/config inspection） |
| Forced continuation 次數 | unavailable；沒有 Live runtime run |
| Token / cost / quota / latency | unavailable；沒有 provider response |
| Model semantic score | unavailable；沒有模型輸出及盲評 |

`npm run verify` 回歸包含原有 G01 intake-observability、G02 intake-coverage-reconciliation、manifest source coverage、durable receipt/revision/readback 和 privacy/security suites；全套 353 通過。此為目前 dirty worktree 測試證據，並非乾淨 G03 baseline 的差異證明，也不表示模型語意通過。G02 Shadow 不在財務寫入授權路徑；G03 沒有改它。

## 10. Definition of Done

| DoD | 狀態 | 證據／限制 |
|---|---|---|
| 有 source message、field、capture IDs、versions、question IDs 的 durable scope | PASS（Platform） | Domain validation、V13→V14 migration、scope lifecycle tests |
| LLM 自然理解「全部／只有／除了」並選對範圍 | NOT VERIFIED | 測試工具操作由 runner 提供；無 Live 模型輸出 |
| 全部預算多筆轉換、receipt、reload | PASS（Synthetic Platform） | 三筆 IDs/receipts/readback；replay 3→3 |
| 一筆 Actual 及其他 Budget 混合保存 | PASS（Synthetic Platform） | rent 2026-10 actual；兩項 2026-11 budget；逐筆 receipts/reload |
| 轉話題後回答仍只影響有效 scope | PARTIALLY VERIFIED | unit test scope guard/foreign ID partial rejection pass；無 per-case durable trace IDs 或 assistant reply |
| 改口保留 lineage、不雙計 | PASS（Synthetic Platform） | correction tests + deterministic projection |
| 幣別補充不被誤認用途 | PASS（Synthetic Platform） | purpose null、0 rows、pending 保留 |
| 重送冪等 | PASS（Synthetic Platform） | same answer replay，3→3、receipt IDs 穩定 |
| Canvas 編輯／刪除和 stale version 安全 | PASS（Store + Browser） | actual UI edit/delete/reload/API/disk match；舊 scope conflict |
| saved 訊息只對 receipts/readback 成功項目 | PASS（Platform fixture） | receipt IDs 與 Store rows 有逐筆 entity match；非模型 final wording test |
| 舊功能與 G01/G02 regression | PASS（測試套件） | `npm run verify` 353/353；真實清潔 baseline 不存在 |
| 無額外 LLM/Agent、10-step cap/model setting 不變 | PASS（Source/config） | cap=10；Live call 0；model/effort 未改 |
| LocalStore HTTP 與 Canvas Browser refresh | PASS（Synthetic Browser） | refresh/edit/delete artifacts；`apiMatchesDisk=true` |
| Live INT-17 + unseen case 各至多一次 | NOT RUN / NOT VERIFIED | preflight 旗標不成立，沒有繞過連線 |
| 真實模型最終回覆與保存狀態一致 | NOT VERIFIED | direct tool runner 沒有生成 final answer；無 Live call |

## 11. 已知風險、技術債與 Rollback

1. **語意未 Live 驗證：** 最重要的風險。平台即使做到正確 scope guard，也無法知道模型是否把「其他」理解錯；要由獨立標註合成 cases 與有限 Live replay 評分。
2. **Topic-switch trace 不完整：** 只有 unit assertions，沒有捕獲該案例的可審核 Tool Receipt / Record ID / final reply artifact。
3. **assistant reply 與 partial case linkage：** direct tool trace 不包含 server append，因此 partial scope 在測試 snapshot 中仍顯示 `awaiting_question`；server source 有 attach logic，但沒有 Live 驗證模型最後追問是否精準。
4. **schema downgrade 未測：** feature flag 回退不會降 Store V14。
5. **shared dirty baseline：** 不能精確分辨每個共用檔案在 G03 開始前的差異；沒有 commit。
6. **Browser harness 初次失敗：** 初次 seed 使用錯 Store，失敗行仍在 artifact；已修 harness 並有一致的後續 pass evidence。
7. **無 Production Ground Truth：** receipt/readback 證明平台保存的內容與傳入 arguments 一致，不證明 arguments 忠實理解自然語言。

Rollback：若要暫停 V2 path，啟動時設 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=0`；舊 continuation 對同一合成 all-budget fixture 的輸出資料形狀比較通過。這不等同 schema rollback；回退 binary 前需備份並另測 schema 14 相容性。不可 reset/clean 共用工作樹。

## 12. 外部評審問題 A／B／C

### A. 新方案與原有 Hardcoded Clarification 最大差異？

舊路徑將特定 pending expense case 導向一段固定答覆或一次性 budget-batch clarification excerpt，語意範圍受程式分支限制。新預設路徑把「答案指向哪幾筆、每筆 budget/actual、哪些排除」交由模型由 conversation context 解讀；平台不解析這些詞，而是驗證模型所提 scope/capture IDs 是否屬於持久且尚有效的限定集合，再作版本化寫入。平台由「決定答案」轉為「執行授權與資料完整性守門」。舊固定 continuation 仍在 V2 flag off 時保留，不是已刪除。

### B.「全部係預算」如何證明「全部」只及於當前有效目標？

“全部”語意由模型解讀；Platform 不根據「全部」字眼授權所有記錄。工具必須帶明確 scope ID 和 capture ID 清單。Scope 綁定原問題、conversation、expense field 和開啟時有效的 capture IDs/versions。resolve 再要求當前對話中 user message 位於已保存 assistant question 之後，並逐項確認 ID 是 scope ref、capture 仍 pending/resolved、version 相同。scope 外 ID 被標為 rejected，不會寫入。topic-switch unit test 注入一個 outside ID 後得到 partial、只保存一筆且另一 scope 保持 open；這證明 platform 拒絕機制，不證明 Live LLM 一定會選對 scope。

### C. Canvas 已修改一筆，AI 如何避免覆蓋新版本？

Canvas API 將 `expectedVersion` 與 edit/delete 一併送到 Store。成功 edit 增加 capture version，相關 open scope ref 標 stale。resolve 使用 scope 中 snapshot 的 expectedVersion；若不等於當前 capture version 或 scope 已 stale，回 conflict，不產生 cashflow row 或 save receipt。G03 synthetic stale case：capture v1 scope 開啟後，Canvas-like edit 改值到 v2，再提交舊 scope 得 conflict、0 row/receipt，Store reload 仍是 v2 新值。真 Browser edit/delete 亦顯示移除後 capture removed v3、scope stale，API/disk 相等。模型需重新讀 Canvas 並開新 scope 才能處理較新值。

## 13. 建議下一個 Goal（不在本次開始）

建議 **G03-S2：受控 Live 語意驗收 + 可審核 topic-switch trace**。前置條件：`modelConnected`、`usageEnabled`、`consentGranted` 均為 true；提供獨立 synthetic plan；事前凍結 all-budget、mixed actual/budget、topic switch/unseen case 的期望語意與評分 rubric。每個案例最多一次 provider call，保存 sanitized provider/tool events、assistant final reply、scope/capture IDs、receipt、Store reread 和 Canvas；模型語意評分與 execution correctness 分開。若 preflight 不成立，就標 NOT RUN，不得改模型、繞過 consent 或把 synthetic tool arguments 當 Live pass。G03-S2 不在本次執行。

## 14. Source、Test、Trace、Artifact 與 Hash

### 主要 source references

| 檔案 / 區域 | 責任 |
|---|---|
| `src/domain/planning-records.mjs:18,446-513` | domain schema、capture/scope shape、version/lineage validation |
| `src/persistence/local-store.mjs:12,254-283` | Store 14、V13 migration |
| `src/persistence/local-store.mjs:1337-1515` | capture、Canvas update/remove、scope 開啟與 question lifecycle |
| `src/persistence/local-store.mjs:1496-1698,1799-1950` | resolve/idempotency/receipts/revision/atomic scope batch |
| `src/platform/capabilities.mjs:66,3434-3620` | feature flag、scope tools、context/ID/version validation、receipt/readback/result status |
| `src/advisor/runtime.mjs:37,1938` | `MAX_TOOL_STEPS=10` |
| `src/advisor/planning-advisor-contract.mjs:25` | model instruction for source intake and pending expense handling |
| `src/advisor/local-model.mjs:510-553` | legacy fixed response gated by V2 off |
| `src/server.mjs:913-940,1930-1932` | Canvas expectedVersion API; assistant question ID attachment |
| `public/app.js:1560-1616` | Canvas edit/remove requests with expectedVersion |
| `test/expense-purpose-scope.test.mjs:71-375` | 10 focused scope, replay, topic-switch, correction, currency and stale tests |
| `test/local-store.test.mjs:952` | V13 pending expense migration |

### Evidence artifacts

| Artifact | 用途 |
|---|---|
| `docs/v4-rebuild/31-G03-S1-execution-report-2026-11-28.md` | 先前 execution report；本報告補足 external-review case/semantics boundary |
| `docs/v4-rebuild/evidence/g03-s1/capture-reconciliation.mjs` | Synthetic direct capability runner |
| `docs/v4-rebuild/evidence/g03-s1/reconciliation-cases.json` / `.log` | 五個 direct tool/store traces；沒有模型輸出 |
| `docs/v4-rebuild/evidence/g03-s1/focused-regression-final.log` | 131/131 focused suite |
| `docs/v4-rebuild/evidence/g03-s1/npm-verify-g03-s1-final.log` | full `npm run verify` output |
| `docs/v4-rebuild/evidence/g03-s1/canvas-refresh-http.json` | HTTP/API/disk/reload synthetic Canvas budget |
| `docs/v4-rebuild/evidence/g03-s1/canvas-edit-delete-http.jsonl` | Browser/API/disk edit-delete; earlier invalid harness attempts retained, last matching entry is valid pass evidence |
| `docs/v4-rebuild/evidence/g02-r2/live-preflight-unavailable.json` | Historical Live preflight; all required flags false; no prompt |

### SHA-256 (dirty working-tree content)

| Path | SHA-256 |
|---|---|
| `src/domain/planning-records.mjs` | `2C2FA4DFD56A4418BD0F3E06CBEB267B3A3C1F5AC6A54FD581AF36FB83F8F37F` |
| `src/persistence/local-store.mjs` | `15F30C67E26585CED60F892EB310D7B33673685620436A32C96B4A5619F582E3` |
| `src/platform/capabilities.mjs` | `14D5A4F6E6B4A1C2814C57D1DA92C70676EAF27DF19F8FD34133472CE17B5186` |
| `src/advisor/runtime.mjs` | `EADECE2A58031D67DC6386BC487A773CFCC4F5EBDD2EDB8EA212F99EEC449D1B` |
| `src/advisor/local-model.mjs` | `79AD888DC60E785AB97246F2C3C36FBDC94523A65A222D8119248EF791C623B7` |
| `src/advisor/planning-advisor-contract.mjs` | `A441D041E4C7AC34BFEE0D8690E889C703032D50B922DF26DA42245602EAC367` |
| `src/server.mjs` | `9A42A44700E8C12FF57AB8E215595DD7E4CF45B7E5D91CE7B25854A9C23B0F62` |
| `public/app.js` | `990B53E094DBAF47A3A0FF4A8637B8C51F247FC5ABED427F52C3DBC1FD5F77C9` |
| `test/expense-purpose-scope.test.mjs` | `C37A3EC3627655E6BE3FA582865C295640CDA092C2B568194FE1CB378685A41B` |
| `docs/v4-rebuild/evidence/g03-s1/reconciliation-cases.json` | `41456FED2227E7314F87AFF5A83356CDA92C1A767811E8261D3B016469DA63CA` |
| `docs/v4-rebuild/evidence/g03-s1/focused-regression-final.log` | `F86CA5FE792EB342A4D4B8C955828702C63277A95A599A5DBA9EBD19FFB25966` |
| `docs/v4-rebuild/evidence/g03-s1/npm-verify-g03-s1-final.log` | `F1DFAEFAFAD460A7766FACA679CA6525256E9E9E85384D5EB11758E84896BB20` |
| `docs/v4-rebuild/evidence/g03-s1/canvas-refresh-http.json` | `EB1D6617D338B200DB562034D69E7707691D38F60DAF79B023EB7522018C54BB` |
| `docs/v4-rebuild/evidence/g03-s1/canvas-edit-delete-http.jsonl` | `902F452FC72BD50B24375FD485F1174A502349A9328FF7C6789541ADD9513927` |

Hashes are not commit hashes and do not prove the full file delta was introduced by G03-S1. This report itself is excluded from its own hash table.

## 結語

G03-S1 的 Platform scope、Store、receipt、idempotency、version conflict 與 Canvas integrity 有 Synthetic/Backend/Browser evidence；LLM semantic understanding、topic-switch tool choice 和 user-facing final replies 沒有 Live evidence。故交付狀態為 **PARTIALLY VERIFIED**。本報告完成後停止，等待外部 Architecture Review；不開始 G03-S2。
