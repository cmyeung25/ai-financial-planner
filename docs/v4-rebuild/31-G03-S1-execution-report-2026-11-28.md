# North Star V4 — G03-S1 Execution Report

**用途：** G03-S1 外部架構／產品評審交接。假設讀者無法存取本機 Repository 或 Codex 對話。  
**日期：** 2026-11-28（Asia/Hong_Kong）  
**Goal：** G03-S1 — 通用支出用途澄清  
**整體狀態：** **PARTIALLY VERIFIED**  
**範圍：** 只處理跨輪的待整理每月支出用途（Budget／Actual）澄清。沒有擴展到其他財務欄位，沒有開始 G03-S2。

## 摘要

G03-S1 在現有 agent harness／typed tools／LocalStore 架構內增加了可持續追蹤的支出釐清 scope。LLM 應負責解讀整段對話中的「全部、只有、除了」、更正、轉題及幣別；Platform 只准許它操作仍有效 scope 內的 capture ID 和版本，並負責冪等、保存、receipt、Store readback 及衝突回報。

合成 Tool＋LocalStore trace 覆蓋全數轉預算、預算／實際混合、排除一項後部分保存、只提供幣別，以及 Canvas 編輯後送出舊版本。結果顯示清晰項目有逐筆 receipt 和重開 Store readback；未清晰項目保留 pending；冪等重送沒有增加記錄；舊版本回傳 conflict。實際 Portless Browser 亦完成待整理項目的編輯、刷新、移除及刷新後檢查，API 和磁碟 Store 一致。

這些 trace 的 Tool arguments 是合成 runner 按測試預期直接提交，**沒有 Live LLM 產生的解讀**。最新可用的 provider preflight 顯示 `modelConnected=false`、`usageEnabled=false`、`consentGranted=false`，G03-S1 沒有發送任何 Live prompt。因此目前可驗證的是平台 scope／版本／保存邊界、測試 harness 行為及 Canvas 整合；不能聲稱模型已泛化理解自然語言，也不能給予 Live 模型品質評分。這是標示 PARTIALLY VERIFIED 的主要原因。

## 證據類型

- **本次實測：** 本工作階段實際執行的測試、合成 Portless HTTP、LocalStore readback 及 CUA Browser 操作。
- **Synthetic Tool Fixture：** 測試 runner 按案例預期直接傳入 typed capability arguments；它驗證 Platform，不是模型輸出。
- **Source inspection：** 現行 dirty worktree 的契約、schema 和程式碼；不代表 Live 行為。
- **歷史證據：** 之前 G02-R2 的 provider preflight；不是 G03 Live replay。
- **未驗證：** 沒有執行的 Live 模型、用量或品質 gate。

報告內金額均為本次改用的合成數字。G03 新增的 fixture 不包含使用者家庭金額、身份或憑證。

## 1. Goal、Commit、Worktree 與版本基準

### Goal 及技術範圍

讓單一自然語言回答可同時整理多筆既有待整理月支出；允許 Budget／Actual 混合；維持來源、金額、幣別、週期和人物欄位；處理跨輪 scope、修正、幣別補充、重送、部分結果、Canvas 編輯／刪除及舊版本衝突。不得用關鍵字分支替代模型理解，不得引入第二個 Agent、第二個 LLM 或新資料庫；不得把 G02 Shadow 診斷當成寫入授權。

### Git 狀態

| 項目 | 本次證據 |
|---|---|
| Branch | `main` |
| 起始 HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7` |
| 最終 HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7` |
| Commit／Push | 沒有建立 commit 或 push |
| Worktree | 最終檢查 104 個 dirty paths：71 modified、33 untracked、0 staged |
| 差異邊界 | G03-S1 沿用 G01／G02 已有的 dirty worktree；沒有乾淨的 G03 起始 tree 或逐檔起始 hash，故不能把共用檔案的整份 diff 全部歸因 G03-S1 |
| Git 清理操作 | 沒有 reset、clean、整檔還原或刪除既有工作 |

G02-R2 handoff 曾記錄另一個時間點的 dirty entries；它不是 G03-S1 的乾淨 baseline。本報告列出 G03 的功能改動範圍和目前檔案 hash，但不聲稱重建了所有共用 dirty 檔案的完整 Before diff。

## 2. 最新架構與責任界線

```mermaid
flowchart LR
  User[使用者自然語言] --> UI[Conversation UI / Canvas]
  UI -->|本機 HTTP| Server[src/server.mjs]
  Server --> Conversation[Conversation Store<br/>Message IDs / assistant follow-up]
  Server --> Runtime[Advisor Runtime<br/>既有 10-step cap]
  Runtime --> LLM[現行 Model Adapter<br/>Live 受連線／用量／同意控制]
  Runtime --> Directory[Tool Directory / typed schemas]
  Directory --> Capabilities[Platform capabilities<br/>conversation + scope + ID + version validation]
  Capabilities --> Store[LocalStore<br/>atomic records + receipts + revisions]
  Store --> Disk[(本機 Plan Store)]
  Store --> Finance[Deterministic cashflow / overview]
  Finance --> UI

  Runtime -->|sanitized run events| G01[G01 Intake Trace]
  G01 --> Registry[Run Registry]
  Registry --> G02[G02 read-only Reconciliation]
  Server -->|source messages + Store readback| G02
  G02 -. diagnosis only; no write grant .-> Capabilities
  G02 -. not model instructions or financial authority .-> LLM
```

| 模組 | G03-S1 職責 |
|---|---|
| LLM／Advisor Runtime | 讀取對話歷史，提出要澄清哪些 capture、每筆用途及精確 currency excerpt；不是財務真值來源，不自行保存 |
| Tool Directory／Capabilities | 向模型公開 typed scope tools；限制目前 plan／conversation、有效 scope、capture ID、expected version、允許的目的及來源文字；形成可核對回覆 |
| LocalStore | 保存 capture、scope、財務記錄、receipt 和更正 lineage；同一批寫入中更新 scope references；提供重新讀取證據 |
| Server／Conversation Store | 保存對話訊息。模型完成追問後，將 assistant follow-up message ID 關聯到仍待答的 scope |
| Canvas | 顯示 pending capture；編輯／移除以 expected version 更新；使用者看到保存或移除狀態 |
| G01 Trace／G02 Reconciliation | 分別觀察執行與核對來源／Store 證據；均不擁有財務寫入權限，也不替模型解讀回答 |

## 3. 程式改動及 Before／After

下表只描述 G03-S1 相關功能切片。由於 worktree 已包含 G01／G02／其他產品 WIP，不能把所列共用檔案的全部 Git diff 當成 G03 專屬變更。

| 檔案／Function | Before | G03-S1 After／原因 |
|---|---|---|
| `src/domain/planning-records.mjs`；capture/scope validation | pending capture 的來源、版本與跨輪用途關聯不足以表示可持續釐清 | domain schema `northstar-financial-planning-domain-1.6.0` 驗證 `sourceMessageId`、capture version/status/resolved IDs、scope 的 opening/question message、field、receipt、狀態及每項 expectedVersion／recordId／receiptId |
| `src/persistence/local-store.mjs`；`migrateStoreV13`、capture/scope methods、`createMonthlyCashflowBatch` | 可保存 pending 行，但模型回答跨輪後缺少一個原子且有版本邊界的用途轉換流程 | Store schema 14；V13→V14 為既有 captures 補安全預設並新增 scopes 陣列。新增／擴展 capture、open／prepare／attach／resolve scope、Canvas update/remove、scope-bound batch binding。每項 capture 和 scope 都有可持續狀態 |
| `src/platform/capabilities.mjs`；`cashflow.open_expense_purpose_scope`、`cashflow.prepare_expense_purpose_followup`、`cashflow.resolve_expense_purpose_scope` | 繼續回答較依賴舊 continuation 和單一分類路徑 | 開 scope 限定 IDs；準備追問保留有效待答目標；resolve 驗證 scope/current conversation/capture/version/message evidence，支持單次 mixed budget／actual、currency-only 但不分類、部分保存及 conflict；只用 receipt 和 Store readback 回報已保存結果 |
| `src/platform/capabilities.mjs`；`resolutionStatus` | 部分資料留待處理時，工具結果可能只反映已保存成功行，整批狀態不清楚 | `saved.status=partial`、拒絕項或 unresolved captures 任一存在時，整體回傳 `partial`；避免 omitted capture 被說成全部完成 |
| `src/advisor/runtime.mjs`；tool schemas/stage map | Runtime 未有完整的 scope-specific tools | 三個新 typed tools 有 schema 和 stage mapping；原有 `MAX_TOOL_STEPS=10` 保持不變 |
| `src/advisor/planning-advisor-contract.mjs`、`src/advisor/local-model.mjs` | 舊 continuation 可能以固定分類回覆或平台特例主導；模型指示對轉題／排除／改口不足 | default V2 指示模型從完整對話理解 scope、排除項、修正和轉題，不以 keyword/template 決定意義；pending amounts 先保留，currency-only 不自行當成用途答案；未清楚就只問真正阻礙項目 |
| `src/platform/tool-directory.mjs`、`src/platform/toolkit-directory.mjs` | 工具列表未完整表達跨輪用途 scope 契約 | 對外公開新的 purpose-scope tools 及限制 |
| `src/server.mjs`；assistant message attach | Store 不一定知道模型在何條 assistant message 上追問 scope | 最終 assistant 回覆 append 後，把新 assistant `messageId` 綁到仍等待該輪問題的 scope |
| `public/app.js`；pending capture editor | Canvas 操作未以 scope 預期版本形成可拒絕舊回覆的明確邊界 | edit/remove 帶 `expectedVersion`；edit／delete 使舊 scope stale |
| `test-support/portless-e2e.mjs` | 測試資料若於 server 啟動後另開一份 LocalStore，server memory 與測試 Store 可分叉 | 加入可選 `prepareDataDirectory`，讓 Canvas UI 測試在 server 啟動前以同一隔離 Store 準備 synthetic fixture |
| `test/expense-purpose-scope.test.mjs`、既有 intake/runtime/Store tests | 缺少 all/only/except、部分結果、轉題、多 scope、重送、改口、currency-only、stale edit/delete 等組合 | 新增 10 個 focused scope cases，並擴充 Store migration、Runtime 和工具契約回歸 |

### 技術選擇與替代方案

- **選擇：** LLM 只產生具體的 scope references 和用途解讀；平台用既有 typed tools/LocalStore 驗證及保存。這保留 AI-native 對話彈性，同時避免 LLM 直接控制金融資料。
- **沒有採用：** 「全部係預算」等關鍵字分支、固定追問 template、第二 Agent／LLM、G02 Shadow 作授權、新 DB/outbox、每筆重複要求確認。
- **可逆路徑：** `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=0` 會隱藏 V2 tools 並啟用保留的舊 continuation；預設 unset 為 V2。相同合成 all-budget fixture 的舊／新路徑比較測試通過。
- **Production model／effort：** 本目標沒有改模型選擇、reasoning effort 或 10-step cap；G03 Live 沒有呼叫模型。
- **相容性限制：** V13→V14 升級測試通過；沒有驗證從 Store schema 14 降回舊版程式。Feature flag 是執行路徑回退，不是 Store schema downgrade。

## 4. 資料流程及 `saved` 條件

一筆 pending 支出只有在以下環節都成立後，才可對用戶稱為已保存為 Budget／Actual：

1. capture 來自明確 source excerpt，保留 source message、原額、幣別、monthly cadence、label 和 version。
2. LLM 提交仍有效 scope 內的 capture ID；平台驗證 current plan/conversation、scope field/status、expected version、用途、類別及 currency evidence。currency-only 可以更新幣別，但 `purpose=null`，不產生 cashflow row。
3. Platform 以 scope binding 提交 batch；LocalStore 原子建立財務 row、record receipt，更新 capture lineage 和 scope ref。
4. Capability 重新讀 Store，核對 receipt／record IDs 和目前 row；只有讀回相符的項目回報 `saved`。
5. 未提交／未分類項目保留 pending 並回傳 partial；stale version 回 conflict 且不寫 row；重送回原 receipt／unchanged，不建重覆 row。

Budget 保存至當前 HK 月；Actual 僅限最近完成的整月。分類與計算仍由既有 deterministic cashflow logic 執行。G03 沒有改 G01 Trace 或 G02 reconciliation 的寫入權限。

## 5. Synthetic Tool／Store 逐項對帳

**重要限制：** 下列 `Tool Call` 是 `capture-reconciliation.mjs` 直接構造的測試 arguments。測試 runner 沒有呼叫模型，因此不能把 `answerText` 當作 LLM 真實輸出；它是測試用戶訊息。每案的完整呼叫輸入、receipt、Store reload、計算 overview 在 `evidence/g03-s1/reconciliation-cases.json`。

金額以 `amountMinor` 表示，100 minor units = HKD 1。

### 案例 A — 「全部係預算」

- **Source span：** `message-source-ALL_BUDGETS`：「每月家庭開支：租樓 HKD 27,400；家用 HKD 8,260；交通 HKD 3,180。」
- **Synthetic answer：** `message-answer-ALL_BUDGETS`：「全部係預算」。
- **Tool calls：** capture 三項 → open scope → resolve 三項為 budget → 同一 input 冪等 replay。
- **Scope：** `monthly-expense-purpose-scope:61a4dcc1b5f238b947ef3dee9b8badeee2f1c96f`；scope receipt `planning-receipt-228aee3f-ff48-4fc0-b661-4176ee7e9e3c`；每個 capture 初始 v1，scope expected v2，三項 status `saved`。
- **Store reload／計算：** 當月 2026-11 三項 budget；無 pending；API/Store readback 對齊。

| 原行／Capture ID | Record ID | Record receipt |
|---|---|---|
| 租樓 HKD 27,400 — `monthly-cashflow-capture-8d636f12f8b4752f686c9214b3969aefac419e5d` | `monthly-cashflow-8e2f7d2e-9f66-48c1-9468-f4996efaff44` | `planning-receipt-91656f84-d0e4-49af-829c-290a013e17e8` |
| 家用 HKD 8,260 — `monthly-cashflow-capture-1e8cf9727db07ba24b7dea4cd043fdeff7c25fe3` | `monthly-cashflow-14ac9d4e-8194-422f-a1ca-3e0c89c42d79` | `planning-receipt-426083e1-9815-4998-a7ef-324d8a93c993` |
| 交通 HKD 3,180 — `monthly-cashflow-capture-26f8698babaa97e657e2fb2c9f89fd339963bc12` | `monthly-cashflow-c55a5ddf-ba92-46d2-9b0a-94bbf700d2bf` | `planning-receipt-6ac8bf24-6d8a-4a48-ab56-39b863409884` |

Replay 回 `replayed=true`，原三個 record ID/receipt 不變，saved row count `3 → 3`。

### 案例 B — 「只有租金係上月實際，其餘係預算」

- **Source span：** `message-source-ONLY_RENT_ACTUAL`，三筆同案例 A 合成來源。
- **Answer：** `message-answer-ONLY_RENT_ACTUAL`：「只有租金係上月實際，其餘係預算」。
- **Scope：** `monthly-expense-purpose-scope:47ddf02e241b95a8a50e6426f7f40165383470db`；scope receipt `planning-receipt-bb56787f-f8be-4b92-bb1b-7c4a3741f1ee`；capture v1 → scope expected v2。
- **Expected/Actual：** rent → `actual`, 2026-10；household/transport → `budget`, 2026-11；三項全 saved、Store reload 三行、無 pending。

| 原行／Capture ID | Purpose／期間 | Record ID | Record receipt |
|---|---|---|---|
| 租樓 `monthly-cashflow-capture-e5927721e7db2f63e474b7e1a95bd529e34f3e79` | actual／2026-10 | `monthly-cashflow-823ecf77-163b-4dab-9bdc-5d44deccadb6` | `planning-receipt-c186bbfe-a2ed-4040-8091-13a2e8f2a2f9` |
| 家用 `monthly-cashflow-capture-679ec0359870a6cc2fef7160bc9c106ac6f38850` | budget／2026-11 | `monthly-cashflow-1ebe1e46-3b0e-4c70-a03a-032e8a667668` | `planning-receipt-766227ce-c31d-4544-bc80-588daa833701` |
| 交通 `monthly-cashflow-capture-30700233d5ac29fbd5e7d0513680ddfc3053aa0f` | budget／2026-11 | `monthly-cashflow-e3eec7a4-aa7c-4782-8365-a7bc3d25c4d1` | `planning-receipt-da89026d-25c8-433c-b09d-26b47d32bf8e` |

### 案例 C — 「除了租金，其他都是預算」部分結果

- **Source span：** `message-source-EXCEPT_RENT_PARTIAL`，三筆同案例 A 合成來源。
- **Answer：** `message-answer-EXCEPT_RENT_PARTIAL`：「除了租金，其他都是預算」。
- **Scope：** `monthly-expense-purpose-scope:7cbb45182ced7338239e2ad86a1984ce19ec0ad8`；scope receipt `planning-receipt-4999cdcf-79ef-4265-8177-c413677df74b`。
- **Tool input：** 只把家用與交通兩個 capture ID 提交為 budget；沒有把 rent 偷推斷為 actual 或 budget。
- **Expected/Actual：** result `partial`; 家用 `monthly-cashflow-c3feddfb-0437-469a-872b-e347d47f9ecf`，receipt `planning-receipt-8a3223b9-4be5-44ca-b060-3885e574b75c`; 交通 `monthly-cashflow-1b8b28d9-cc3f-40f6-8d8b-e4bffddb4167`，receipt `planning-receipt-aeac7c1c-e20f-4485-a21f-56b452e1ca17`。Rent capture `monthly-cashflow-capture-b3f551815108ae72d17f9f0c5bd7a2f9cc1e1941` 仍 v1/pending；Store 有兩行 budget，沒有 rent row。
- **Harness 限制：** direct capability runner 沒有執行 LLM 最終回答與 server append。當下 scope 的 Store snapshot 是 `awaiting_question`，`questionPromptMessageId` 指向本次 answer；正常 Server 路徑會在 assistant 追問 append 後再 attach 新 message ID。故本案例證明 partial write/pending boundary，不證明模型追問語句正確。

### 案例 D — 「以上金額都是港幣」

- **Source span：** `message-source-CURRENCY_ONLY`：「每月家庭開支：租樓 27,400；家用 8,260。」回答 `message-answer-CURRENCY_ONLY`：「以上金額都是港幣」。
- **Scope：** `monthly-expense-purpose-scope:d2db02d4e8179c683fd94d178e9998214e8d12a7`；scope receipt `planning-receipt-50a189f7-50c9-4cf9-a2ba-db40a995cbb2`。
- **Tool input：** rent 有 `purpose=null` 及 exact `currencyExcerpt="港幣"`；purpose 不明時不准建 actual/budget。
- **Expected/Actual：** result `partial`; rent 幣別更新為 HKD、capture v1→v2；家用仍 currency unknown v1；兩筆均 pending，cashflow rows=0，沒有 record receipt。

### 案例 E — Canvas edit 後送出舊 scope version

- **Source：** `message-source-STALE_AFTER_CANVAS_EDIT`，租樓合成 HKD 27,400，capture `monthly-cashflow-capture-1141d6a24c15cbdbab93ea75f21671900045ffd5` v1。
- **Tool／Store：** 開 scope expectedVersion=1；合成 Canvas edit 將金額改為 HKD 20,000 (`amountMinor=2000000`)，capture v2 並令 scope stale；舊 answer `message-answer-STALE_AFTER_CANVAS_EDIT` 再提交 v1。
- **Result：** capability `conflict`，訊息明示沒有保存資料；scope `monthly-expense-purpose-scope:2cf9093c8e29439d7080bdce0a41de2cad587681` 為 stale；無 scope/record receipt，cashflow row=0；Store reload 顯示 capture v2 pending、HKD 20,000。

## 6. Store、Receipt、冪等與計算可靠性

- **Scope／資料邊界：** 每個 scope 限定 plan、conversation、field、opening message 和 capture refs。每個 ref 帶 expected version、status、purpose、prior／current record ID、receipt ID、answer message ID。
- **Saved 判定：** 不能單靠 LLM 說「已記錄」、成功 HTTP status 或 savedCount；工具返回的 per-record receipt 必須能從 Store readback 找到相符 record，且 capture/scope lineage 對應。
- **冪等：** 確定性 capture batch ID／payload hash 及 scope resolution receipts 防止重送新建重複 row。案例 A replay 同樣三個 Record ID，count 3→3。
- **部分保存：** clear captures 可保存並附 per-record receipt；未覆蓋 capture 留 pending；整體 `partial`。Currency-only scope receipt只證明 scope 處理結果，並不代表有 financial row。
- **更正：** Budget→Actual、currency correction 使用 supersedes lineage；舊 row 留歷史 `superseded`，當前投影只留有效 row。兩個 correction test 都核對一筆 active projection，不雙計。
- **版本衝突：** Canvas update/delete 要求 expectedVersion；scope 已記錄的版本若較舊，工具拒寫。衝突不是保存成功。
- **限制：** receipt/readback 能證明「平台保存了哪個值」，不能證明 LLM 對自然語言語意解讀正確。若模型把一筆在有效 scope 內的費用誤解為 budget，平台沒有獨立 Ground Truth 可自動辨識此語意錯誤；須靠 Live labelled acceptance set 或用戶後續更正來檢驗。

## 7. 測試命令及結果

| 分類 | 實際命令／操作 | 結果 |
|---|---|---|
| Focused G03／Runtime／Store regression | `node --test test/expense-purpose-scope.test.mjs test/monthly-cashflow-intake.test.mjs test/local-store.test.mjs test/runtime.test.mjs test/planning-advisor-contract.test.mjs test/tool-contract-propagation.test.mjs test/local-model.test.mjs` | **PASS 131 / 131**, 0 failed；`evidence/g03-s1/focused-regression-final.log` |
| 專項 G03 scope tests | `node --test test/expense-purpose-scope.test.mjs` | **PASS 10 / 10**；`test/expense-purpose-scope.test.mjs` |
| Synthetic Tool／Store traces | `node docs/v4-rebuild/evidence/g03-s1/capture-reconciliation.mjs` | **5 traces**：2 `ok`、2 `partial`、1 `conflict`；全部 `apiAndReloadedStoreAgree=true`；完整 trace 在 `reconciliation-cases.json`，簡表在 `.log` |
| Full regression | `npm run verify` | **PASS, exit 0**；353 Node tests pass／0 fail；包括 typecheck、test:e2e、test:actuals、consent、ChatGPT plan wiring、build + test:built。最新 log：`evidence/g03-s1/npm-verify-g03-s1-final.log` |
| Typecheck | `npm run typecheck`（由 verify 執行） | **PASS**：113 files JS syntax/module check；專案未設定 TypeScript static checker |
| Backend／E2E | `npm run test:e2e`（由 verify 執行） | **PASS**：synthetic server、typed Canvas APIs、Store/readback、consent/privacy 等 assertions。不是 Live 模型測試 |
| Actuals integration | `npm run test:actuals`（由 verify 執行） | **PASS**：5 個自然語言／單次提交／append-only／stale branch checks |
| API／Canvas refresh | `node docs/v4-rebuild/evidence/g03-s1/serve-canvas-refresh.mjs`；CUA Browser reload | Portless synthetic route page/state/write/read HTTP 200；record／receipt／revision API 與 disk Store 一致；reload 後 UI 仍顯示 HK$1,234 合成 Budget；`liveModelCalled=false` |
| Canvas edit／delete | `node docs/v4-rebuild/evidence/g03-s1/serve-canvas-edit-delete.mjs`；Browser 以 UI edit、reload、remove、reload；`node docs/v4-rebuild/evidence/g03-s1/capture-canvas-edit-delete-readback.mjs` | **PASS**：UI edit 顯示並重開後仍為 `Synthetic rent edited` HK$8,100；UI remove 後 refresh 看不到 capture；HTTP/API 與 disk 一致，capture status `removed` v3、scope `stale`、cashflow rows=0。Evidence 為 `canvas-edit-delete-http.jsonl` |
| Live INT-17／unseen case | G03-S1 未發送 Live runner | **NOT RUN／NOT VERIFIED**：前置條件不成立 |
| whitespace check | `git diff --check` | **PASS**, exit 0；Git 僅列出既有混合換行的 LF→CRLF warnings，沒有 whitespace error |

### Browser 測試器修正及 Portless 清理

首次 Canvas edit/delete fixture 在 server 啟動後另開 LocalStore，API 看不到該 instance 的資料；該次 snapshot 標記為無效 harness 證據。改成在 `startPortlessE2EDemo` 啟動前寫入同一隔離 Store 後重跑，API、disk、reload UI 三者一致。Portless 需要 loopback 權限；sandbox 內 TCP probe 曾回 `EACCES`，以受限的本機測試權限重跑。最終核對並停止由本測試建立的 Portless proxy/server process，刪除唯一 `northstar-v4-g03-s1-canvas-pending-*` 測試 Store；最後 `portless list` 只剩先前既有的 `edu-rpg-s16-visual-review.localhost:1355`，1457／4478 無 listener。

## 8. G01／G02 相容、模型與 Live 結果

### G01 Trace／G02 Reconciliation

G03 的財務寫入使用 scoped capabilities 和 LocalStore；Trace／Reconciliation 不在寫入授權鏈上。沒有把 Shadow finding 傳給模型或當作資料保存許可。Full regression 包含既有觀測／Reconciliation tests。由於 worktree dirty 且無乾淨 G03 baseline，這是功能和測試層結論，不是聲稱所有共用檔案完全沒有其他 WIP 修改。

### Live 與用量

最新可用歷史 preflight（G02-R2，2026-11-28 20:20 HKT）配置為 `gpt-6.1-terra`／`low`，但 `modelConnected=false`、`usageEnabled=false`、`consentGranted=false`。G03-S1 沒有執行新 preflight 或送出提示；沒有更改模型、連線、用量或同意設定。

| 指標 | G03-S1 實測 |
|---|---|
| Live INT-17 prompts | 0；NOT RUN |
| Live unseen-case prompts | 0；NOT RUN |
| Live Runtime／Provider calls | 0／0 |
| Live token usage／成本 | unavailable（沒有 Live request） |
| Live latency | unavailable（沒有 Live request） |
| Synthetic direct capability traces | 5 case traces；非 Runtime model calls |
| Model semantic score | unavailable；沒有 Live model output 或獨立盲評 |

因此不能聲稱 Live 理解「全部／只有／除了」、轉題或改口能力已通過；不能以 mocked Runtime test 代替指定 INT-17 或 unseen replay。

### Privacy

- G03 新增的測試／trace 金額使用 synthetic values；沒有把家庭個人金額、身份、OAuth token、DPAPI material 或 Live prompt 寫入 G03 artifact。
- Browser test 使用 `synthetic-local-fixture`，UI 明示離線示範助手；`liveModelCalled=false`。
- 測試資料位於隔離 `.test-data`／temporary LocalStore；完成後已清理；證據保留合成的 ID、receipt 和狀態以便重跑／稽核。

## 9. Definition of Done

| 條件 | 狀態 | 證據／邊界 |
|---|---|---|
| Scope 關聯 source message、field、capture ID、version、狀態及有效問題訊息 | **PASS（Platform）** | domain validation、Store migration、message linkage tests；非 Live 模型語意選擇 |
| 「全部係預算」多筆保存 | **PASS（Synthetic Platform）** | ALL_BUDGETS 三筆 receipt/readback/replay count 3→3 |
| 「只有租金係上月實際，其餘係預算」混合分類 | **PASS（Synthetic Platform）** | ONLY_RENT_ACTUAL 一筆 2026-10 actual、兩筆 2026-11 budget |
| 「除了租金，其他係預算」保留排除項且不錯存 | **PASS（Synthetic Platform）** | 兩筆 budget receipts；租金保留 pending；工具 status partial |
| currency-only 不得被當成用途 | **PASS（Synthetic Platform）** | currency 更新版本、purpose null、無 cashflow row |
| 多 scope、轉題、改口、重新分類／幣別更正 | **PASS（Synthetic Platform + Runtime fixture）** | 10 個 focused tests；不構成 Live semantics 驗證 |
| 重送不重複保存／lineage 不雙計 | **PASS** | receipt replay；Budget→Actual／幣別 correction 保留 superseded history，只一筆有效 projection |
| Canvas edit/delete 使舊 scope/version 失效 | **PASS** | Store stale-version tests + 真 UI edit/remove/reload + HTTP/disk readback |
| 每項已保存結果有 Tool Receipt 與 Store reread；部分／衝突分開 | **PASS（Platform）** | 5 traces；saved rows 有 record receipt；conflict 無財務 row；partial 有 unresolved capture |
| 不增加新的 keyword branch／第二 Agent／LLM／DB | **PASS（Source inspection）** | default route uses scope tools; V2 flag off preserves legacy comparison path |
| 10 步上限及 Production model/effort 不改 | **PASS（Source/config review）** | `MAX_TOOL_STEPS=10`；G03 沒有改 model setting；無 Live call |
| 舊功能回歸及全套 `npm run verify` | **PASS** | exit 0、353 tests pass，其他 verify gates PASS |
| Browser refresh 與 API/Store 一致 | **PASS（Synthetic Browser）** | Canvas refresh/refresh persistence evidence |
| Live INT-17 + unseen case 各最多一次，且有 model/usage/consent | **NOT VERIFIED** | 前置 flags 歷史 preflight 全 false；G03 0 prompts，不繞過連線 |
| 真實 LLM 自然語言泛化、只追問真正 blocker、最終回覆與保存完全一致 | **NOT VERIFIED** | 無 Live model output；直接工具 fixture不評分模型語意 |

## 10. 技術債、剩餘風險與 Rollback

### 已知技術債／風險

1. **沒有 Live semantic evidence。** 合成預期映射由測試程式提供，不能量化模型對否定詞、範圍詞、轉題和多 scope 的真實理解能力。
2. **Production 沒有獨立 ground truth。** Store 能證明寫入與版本完整；不能單獨證明模型理解對。需要由已標注的合成／人工驗收集評分，或用戶修正事件作另外研究，不能把 receipt coverage 當 semantic accuracy。
3. **direct partial trace 沒有呼叫模型產生最後追問。** Store 在該工具測試瞬間可維持 `awaiting_question`；Server 程式碼會在最終 assistant 訊息 append 後 attach 新 question message，但此語句在 Live 未驗證。
4. **Rollback 只測相同 all-budget fixture。** V2 flag 切換後對已有 V14 scope 的整個 migration/reopen/rollback lifecycle 未測；切換 flag 不會還原 schema。
5. **dirty baseline 無逐檔 G03 起始 hash。** 共用檔案的歷史／Goal 歸屬需要另有清潔 commit 或 baseline snapshot 才可精確 diff。

### Rollback 建議

- 要暫停新解讀路徑，可重啟時設定 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=0`；該設定會隱藏新 scope tools 並使用舊 continuation。對相同 synthetic all-budget case 的比較已通過。
- 這不是 Store schema downgrade。V14 Store 不應由舊版 binary 直接開啟；若需回退 binary，先用平台 backup/restore 保存當前資料並另做舊版相容測試。不要以 `git reset`／`clean` 回退共用 dirty worktree。
- 沒有 commit；目前程式狀態以本報告內列出的 HEAD 和 source hashes 為準。

## 11. 下一 Goal 建議（不在本次開始）

建議下一個 Goal 為 **G03-S2：受控 Live 語意驗收**，不是擴大其他財務欄位。前置依賴：隔離測試計劃 `modelConnected`、`usageEnabled`、`consentGranted` 同時 true；保存可重現且非個人資料的 INT-17 + 一個未見中文案例；先決定語意盲評 rubric。每個指定案例最多一次 Live call，保留 sanitized model tool arguments、receipt/readback 和最終回覆；若前置任一不成立則維持 NOT VERIFIED。驗收需分開評：每個來源行是否都有 proposal、scope／排除／修正是否正確、Tool arguments 是否在允許 scope、持久狀態和最終回覆是否一致。不得以 `saved` receipt 取代語意正確性評分。

本報告完成後停止；G03-S2 未啟動。

## 12. 主要 Source、Function、Test、Trace、Artifact 與 Hash

| Reference | 內容 |
|---|---|
| `src/domain/planning-records.mjs:18,445-513` | domain schema、capture/scope 欄位和版本/lineage validation |
| `src/persistence/local-store.mjs:12,254-283` | Store V14、V13 migration |
| `src/persistence/local-store.mjs:1337-1410` | capture batch、Canvas update/remove、version checks |
| `src/persistence/local-store.mjs:1414-1510` | open/attach/prepare scope 和 pending state |
| `src/persistence/local-store.mjs:1496-1698,1799-1950` | resolve scope、idempotency、record receipts、scope lineage、atomic cashflow batch |
| `src/platform/capabilities.mjs:66,1630-1647,3460-3620` | V2 feature flag、typed tools、scope authorization、partial/saved result |
| `src/advisor/runtime.mjs:37,689-696,1006-1008,1938` | 10-step cap、tool schema/stage |
| `src/advisor/planning-advisor-contract.mjs:25` | cross-turn interpretation and receipt instructions |
| `src/advisor/local-model.mjs:510-553,1120-1121` | legacy fallback flag boundary and current expense instructions |
| `src/server.mjs:912-940,1930-1932` | Canvas expectedVersion API and assistant question linkage |
| `public/app.js:1594-1616` | pending capture edit/remove request payloads |
| `test/expense-purpose-scope.test.mjs:71-375` | ten G03 purpose-scope unit cases |
| `test/local-store.test.mjs:952` | V13 pending expense migration test |
| `test/runtime.test.mjs:332,460` | model tool-loop synthetic fixtures |
| `docs/v4-rebuild/evidence/g03-s1/reconciliation-cases.json` | five direct Tool＋Store case traces |
| `docs/v4-rebuild/evidence/g03-s1/canvas-refresh-http.json` | real Portless HTTP receipt / Store / refresh evidence |
| `docs/v4-rebuild/evidence/g03-s1/canvas-edit-delete-http.jsonl` | Canvas edit/delete Browser actions plus API/disk readback; first invalid harness entries are explicitly not used as pass evidence |
| `docs/v4-rebuild/evidence/g03-s1/focused-regression-final.log` | focused 131/131 regression |
| `docs/v4-rebuild/evidence/g03-s1/npm-verify-g03-s1-final.log` | latest full verify log, exit 0 |
| `docs/v4-rebuild/evidence/g02-r2/live-preflight-unavailable.json` | historical preflight flags false; no G03 Live request |

### Current working-tree SHA-256

以下 hash 是報告製作時 dirty working-tree 的 byte-level hash，不是 commit hash，也不代表每一檔改動都只屬於 G03-S1。

| 檔案 | SHA-256 |
|---|---|
| `src/domain/planning-records.mjs` | `2C2FA4DFD56A4418BD0F3E06CBEB267B3A3C1F5AC6A54FD581AF36FB83F8F37F` |
| `src/persistence/local-store.mjs` | `15F30C67E26585CED60F892EB310D7B33673685620436A32C96B4A5619F582E3` |
| `src/platform/capabilities.mjs` | `14D5A4F6E6B4A1C2814C57D1DA92C70676EAF27DF19F8FD34133472CE17B5186` |
| `src/advisor/runtime.mjs` | `EADECE2A58031D67DC6386BC487A773CFCC4F5EBDD2EDB8EA212F99EEC449D1B` |
| `src/advisor/local-model.mjs` | `79AD888DC60E785AB97246F2C3C36FBDC94523A65A222D8119248EF791C623B7` |
| `src/advisor/planning-advisor-contract.mjs` | `A441D041E4C7AC34BFEE0D8690E889C703032D50B922DF26DA42245602EAC367` |
| `src/server.mjs` | `9A42A44700E8C12FF57AB8E215595DD7E4CF45B7E5D91CE7B25854A9C23B0F62` |
| `public/app.js` | `990B53E094DBAF47A3A0FF4A8637B8C51F247FC5ABED427F52C3DBC1FD5F77C9` |
| `test-support/portless-e2e.mjs` | `4CD8AC2E3A2D0789DCAF6E404A6F795842B894F11C2402401F49ECC7344DDDE6` |
| `test/expense-purpose-scope.test.mjs` | `C37A3EC3627655E6BE3FA582865C295640CDA092C2B568194FE1CB378685A41B` |
| `docs/v4-rebuild/evidence/g03-s1/capture-reconciliation.mjs` | `7F0400F72CF209BF92A3EF52F243414C2CBD6F703AE855A4BFF849946623F5F6` |
| `docs/v4-rebuild/evidence/g03-s1/reconciliation-cases.json` | `41456FED2227E7314F87AFF5A83356CDA92C1A767811E8261D3B016469DA63CA` |
| `docs/v4-rebuild/evidence/g03-s1/focused-regression-final.log` | `F86CA5FE792EB342A4D4B8C955828702C63277A95A599A5DBA9EBD19FFB25966` |
| `docs/v4-rebuild/evidence/g03-s1/npm-verify-g03-s1-final.log` | `F1DFAEFAFAD460A7766FACA679CA6525256E9E9E85384D5EB11758E84896BB20` |
| `docs/v4-rebuild/evidence/g03-s1/canvas-refresh-http.json` | `EB1D6617D338B200DB562034D69E7707691D38F60DAF79B023EB7522018C54BB` |
| `docs/v4-rebuild/evidence/g03-s1/canvas-edit-delete-http.jsonl` | `902F452FC72BD50B24375FD485F1174A502349A9328FF7C6789541ADD9513927` |

