# North Star V4 — G03-S2 External Architecture Review Snapshot

**報告日期：** 2026-11-29（Asia/Hong_Kong）  
**Goal：** G03-S2 — 跨輪用途澄清的受控 Live 語意驗收  
**技術完成狀態：** **PARTIALLY VERIFIED；原定 Acceptance 未通過**  
**本報告範圍：** 根據實際 Repository、G03-S2 保存工件與本次補充重核交接；沒有修改程式、沒有重跑 Live LLM、沒有開始下一個 Goal。

## 本次補充重核（2026-11-29 11:05 +08:00）

- 本次取樣時 HEAD 仍為 8047f2f016800dc1f62c06da82411a93e94ca6b7；git status --short 共 113 項（72 tracked modifications、41 untracked），包括既有程式／文件工作及本次之前建立的證據；這不是 G03-S2 專屬 diff。本 Snapshot 是本次交付的新文件；本工作階段較早已產生獨立 g03-s2r baseline／test evidence，沒有修改程式。
- Portless 目前只列出 edu-rpg-s16-visual-review.localhost:1355 alias；沒有 North Star 1377 路由，且檢查 1377、4297、1457、1461 沒有 listening socket。故本次 Live preflight BLOCKED / NOT RUN，沒有呼叫模型。
- 本次補充執行的 PowerShell 命令是：$env:NORTHSTAR_E2E_PORTLESS_PORT='1461'; npm run verify。typecheck PASS；npm test 355/355 PASS；test:e2e 在 Portless E2E task-owned process cleanup 階段報 AggregateError，命令以 exit code 1 結束。
- 同一命令第一次在預設 sandbox 執行時，E2E 在連接本機 Portless proxy 時遇到 EACCES 127.0.0.1:1461；第二次獲准本機 loopback 後才進入 E2E，但在清理測試程序時失敗。兩次均為非 Live 測試。Log 未證明後續 test:actuals、test:consent、test:chatgpt-plan、test:built 有執行，因此本次整體 verify 標 FAIL / INCOMPLETE；cleanup error 不足以推斷業務斷言失敗，也不足以斷定仍有程序存活。證據：docs/v4-rebuild/evidence/g03-s2r/npm-run-verify-2026-11-29-loopback.log。
- 本次沒有操作已存在的 1377、沒有重啟服務、沒有改變 Feature Flag、沒有建立或接觸真實計劃。補充重核不改變 G03-S2 原來的 Live 結論：INT-17 all-budget 僅 UI 層 PASS；mixed/exclusion + topic-switch FAIL；整體 PARTIALLY VERIFIED，原定 Acceptance FAIL。

## 1. Goal、Commit、Working Tree、基準

G03-S2 要驗收「待整理每月開支」的跨輪用途澄清，不擴展其他財務欄位。平台須從自然語言保存每一項有明確來源的開支，詢問預算或實際；回答後只處理當前有效且和該問題關聯的 scope/captures，並根據模型提出的用途及分類寫入。每筆 saved 要有 record、receipt 與 Store reload 證據；最終回覆須如實反映完整或部分結果。轉話題、重送、改口、Canvas 編輯／刪除、版本改變、多個 scope 同時存在時，不可讓過期或不相干的回答寫入。

| 項目 | 實際狀態 |
|---|---|
| Goal 起始時間與 commit | 2026-11-28 23:35:17 +08:00；branch main；HEAD 8047f2f016800dc1f62c06da82411a93e94ca6b7。 |
| 起始 worktree | 起始已 dirty，106 個 Git status entries；並非乾淨 HEAD。 |
| 可還原基準 | docs/v4-rebuild/evidence/g03-s2/baseline-2026-11-28/manifest.json，保存 19 個相關檔案的雜湊和副本。現時驗證快照副本 19/19 符合 manifest。這是選定檔案的快照，不是完整 repo clone。 |
| 目前 HEAD / commit | 仍為 8047f2f016800dc1f62c06da82411a93e94ca6b7；沒有建立 commit/tag。 |
| G03-S2 初版報告時 worktree | Dirty。報告建立前 git status --short 有 112 個 entries，混有早前 G01/G02/G03-S1、G03-S2 和交接文件/證據；不應將整個 dirty diff 歸因 G03-S2。沒有 reset、clean、commit 或刪除舊工作。 |
| 起始與目前源檔比較 | 19 個對應檔案中 13 個與起始雜湊不同、6 個相同。不同者：package.json、src/advisor/runtime.mjs、src/advisor/local-model.mjs、src/advisor/planning-advisor-contract.mjs、src/platform/capabilities.mjs、src/platform/tool-directory.mjs、src/persistence/local-store.mjs、src/domain/planning-records.mjs、src/server.mjs、test/expense-purpose-scope.test.mjs、test/runtime.test.mjs、test/tool-contract-propagation.test.mjs、test-support/portless-e2e.mjs。這是相對起始快照的變動，不表示起始前這些檔案乾淨，亦不表示每個差異都只屬於 G03-S2。 |
| 結論 | Scripted Runtime/Store/UI 有大量通過證據；Live all-budget 僅畫面層通過，mixed/exclusion Live 失敗。維持 **PARTIALLY VERIFIED；Acceptance FAIL**。 |

舊報告中「19 個基線雜湊 0 mismatch」容易把比較對象混淆。本次把兩項分開：保存的 baseline snapshot copies 與 manifest 是 0 mismatch；目前源檔與 baseline 副本則有 13 個不同、6 個相同。

## 2. 最新架構及責任界線

LLM 在工具目錄和 schema 允許範圍內理解自然語言、決定工具操作，提出來源摘錄、capture IDs、scope、問題文字、budget/actual、category 及明確幣別摘錄。LLM 不直接寫 Store，不能自行認定持久化成功。

Runtime 管理 model adapter、phase、tool schema、可用工具、工具循環與 typed results。Platform capability 驗證 plan/conversation/question/scope/capture/source/version/幣別，然後呼叫本機 Store。LocalStore 是持久狀態權威，保存 captures、scopes、cashflow records、revisions 和 receipts。Capability 寫後 reload Store 並驗證 receipt/record。Canvas 呈現持久狀態；pending captures 不納入收支計算。G01 提供 intake/trace 的歷史與回歸證據；G02 的 source/execution reconciliation 概念不能替 Live 模型提供 Ground Truth。

```mermaid
flowchart LR
  U[使用者訊息及回答] --> UI[Browser / Canvas]
  UI --> HTTP[src/server.mjs<br/>Local HTTP / conversation]
  HTTP --> ADAPTER[LLM Adapter<br/>ChatGPT Plan 或 Local]
  ADAPTER --> RT[src/advisor/runtime.mjs<br/>phase / tool loop / schema]
  RT -->|模型提出 tool call 與 arguments| DIR[Tool Directory]
  DIR --> CAP[src/platform/capabilities.mjs<br/>capture / scope / resolve]
  FF[Exact opt-in flag<br/>NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1] -. 控制工具與寫入路徑 .-> RT
  FF -.-> CAP
  CAP --> STORE[(src/persistence/local-store.mjs<br/>V14 captures / scopes / records / receipts)]
  STORE -->|readback / receipts / revision| CAP
  CAP --> RT
  RT --> HTTP
  HTTP -->|保存 final assistant；綁定實際問題 message ID| STORE
  STORE -->|reload| UI
  G1[G01 Trace / Intake] -. 證據與回歸，不是 runtime authority .-> RT
  G2[G02 Reconciliation / Coverage] -. 對帳理念，不是 Live semantic Ground Truth .-> CAP
```

主要模組：

- src/advisor/chatgpt-plan.mjs：Repository 內 ChatGPT Plan adapter。工作樹設定 gpt-6.1-terra / low；不能證明 1377 實際使用此設定。
- src/advisor/runtime.mjs、src/advisor/local-model.mjs、src/advisor/planning-advisor-contract.mjs：orchestration、提示、tool schema 與 continuation；MAX_TOOL_STEPS 仍為 10。
- src/platform/tool-directory.mjs、src/platform/capabilities.mjs、src/platform/expense-purpose-scope-feature.mjs：工具目錄、資料驗證與 V2 feature gate。
- src/server.mjs：append assistant message，將準備好的 scope 問題連結到實際 assistant message ID。
- src/persistence/local-store.mjs、src/domain/planning-records.mjs：scope/capture lifecycle、record/revision/receipt、migration 和 persistence。
- test-support/scripted-expense-purpose-model.mjs、scripts/verify-expense-purpose-runtime.mjs、scripts/serve-g03-s2-browser.mjs：測試 fixture。它們用預定參數走真 Runtime/HTTP/Store，但不代表真模型選擇。

### Clarification Scope 生命週期

1. LLM 以原文 span 提交 cashflow.capture_pending_expenses。Platform 驗證金額、來源和月週期；pending 項目被保存但排除計算。
2. LLM 讀回 pending list，選擇 capture IDs，呼叫 cashflow.open_expense_purpose_scope。Scope 記錄 plan、conversation、opening user message、capture IDs 與當下 expectedVersion。
3. LLM 呼叫 cashflow.prepare_expense_purpose_followup，提交 scopeId 和 questionText；Store 暫存該次呼叫所在 user message ID 作 questionPromptMessageId。
4. Server 保存 final assistant message。只有同一 run 有成功的 prepare 結果，而且原 questionText（至少 8 字元）逐字出現在 final reply，Server 才附上實際 assistant message ID 到該 scope.questionMessageIds，並將 scope 轉回 open。
5. 回答時，resolve 檢查 conversation/plan、scope status、opening user message、答案 user message，及其前最近一則 assistant 是否為 scope 關聯問題；其間不可插入另一個 user turn。
6. 提交的每個 capture ID 必須屬於所選 scope、仍有效且 version 等於 expectedVersion；重複 ID、scope 外 ID、刪除/過期 capture、未在本輪回答出現的 currency excerpt 會被拒絕。
7. 有效項目才建立 budget 或 actual record。預算按當月；actual 依平台規則記前一個曆月。寫入後須 Store reload，scope receipt、record receipt 和 record 狀態互相吻合。
8. 部分成功會保留未完成 capture 並回報 partial；Canvas 編輯/移除改變版本或狀態時，舊 scope 不得覆蓋新版本。

**關聯限制：** question ID association 證明 scope 與實際 assistant message 有工具 lineage，不是問題語意 proof。Server 以 exact substring 判定 prepared text 出現在 final reply，沒有判斷該段是否為真正詢問、是否被否定或引用。

## 3. 重要 Function 變更、Before/After、決策

下表 Before 是 G03-S2 起始快照，不是乾淨 Git HEAD。部分 V2 scope 基礎和 V14 schema 在 G03-S2 前已存在。

| Function／檔案 | Before | After／原因及影響 |
|---|---|---|
| 新增 expensePurposeScopeV2Enabled（src/platform/expense-purpose-scope-feature.mjs） | 無統一 exact flag。 | 僅 NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 === "1" 啟用；unset、"true"、"0" 都 off。供 rollout / rollback 使用。 |
| Runtime tool gating、phase map（src/advisor/runtime.mjs） | 初期 scope flow 已有；工具可見性和 Legacy/V2 continuation 邊界未完全一致。 | V2 off 隱藏新 scope tools 並走 Legacy；V2 on 才可使用 scoped tools。保留 MAX_TOOL_STEPS=10，沒有新增第二 LLM 或 dynamic agent。 |
| model instruction / contract（src/advisor/local-model.mjs、src/advisor/planning-advisor-contract.mjs、src/platform/tool-directory.mjs） | 對逐項來源保存、當前 scope、partial 結果等說明不足。 | 加強模型應先捕捉明確來源、以精確 ID 追問、只處理有效範圍及依 typed result 回覆的說明。語意選擇仍由主 LLM 負責；提示不證明模型正確。 |
| open/prepare/resolve（src/platform/capabilities.mjs） | scope 有初始實作；問句關聯、stale turn、版本與儲存核對仍有邊界。 | open 綁定 capture refs/versions；prepare 保存 prompt marker；resolve 驗證最近 linked question、scope membership、version、重複 ID、currency source，再由 receipts + Store reload 驗證寫入。 |
| message association（src/server.mjs） | Prepared scope 與實際顯示 assistant 問題的 ID 關聯較寬鬆。 | assistant final append 後才將 message ID 附給本 run 成功 prepare、且 questionText 出現在 final.text 的 scopes。 |
| LocalStore scope lifecycle（src/persistence/local-store.mjs、src/domain/planning-records.mjs） | G03-S1 有 Store scope 基礎；S2 加強關聯及 stale protection。 | 保存 prompt marker/question IDs/expectedVersion/status/answer linkage；Canvas edit/delete 使舊 version conflict；仍使用現有 append/revision/receipt 模型。 |
| MONTHLY_BASIS / validatePendingMonthlyExpense（src/platform/capabilities.mjs） | 「月度開支」來源沒有被週期 validator 接受。 | Live 後加通用別名「月度」。相同合成來源現在能成為 pending captures；不是對會所、學校、交通寫特例，也沒有直接把 pending 分成 budget/actual。只在離線 Scripted Runtime/HTTP 驗證，沒有重播 1377。 |
| Scripted harness（test-support/scripted-expense-purpose-model.mjs、scripts/verify-expense-purpose-runtime.mjs、scripts/serve-g03-s2-browser.mjs） | 沒有完整 10-case 跨輪 HTTP harness、沒有 Browser Canvas edit/delete stale scope scenario。 | test adapter 預定 tool calls，經一般 HTTP/SSE/Runtime/Store/UI 驗證 execution/persistence/authorization。不能評模型語意。 |
| tests / E2E（package.json、test/runtime.test.mjs、test/tool-contract-propagation.test.mjs、test/expense-purpose-scope.test.mjs、test-support/portless-e2e.mjs） | 缺 S2 多 scope、rollback、Browser refresh 等回歸。 | 加入 runtime cases、fixtures 和測試流程；npm verify 納入。 |

### 3.1 Source-level entry points（函式／Capability）

| Entry point | G03-S2 起始狀態 | 本次實作後的實際責任 |
|---|---|---|
| expensePurposeScopeV2Enabled(environment)（src/platform/expense-purpose-scope-feature.mjs） | 尚未有集中且精確的 V2 gate。 | 新增 exact opt-in：只有環境值等於字串 1 才啟用；預設 off。 |
| MONTHLY_BASIS、validatePendingMonthlyExpense(candidate, context)（src/platform/capabilities.mjs） | 「月度開支」等原文沒有命中週期判斷，來源 capture 會被拒。 | MONTHLY_BASIS 加入「月度」別名；validator仍要求用戶原文有每月語境及可解析金額，不將項目自行分類。 |
| createCapabilityCatalog().listTools() / execute(capabilityId, input, context) | V2 工具 visibility、執行 gate 與 Legacy flow 邊界尚未對齊。 | flag off 隱藏 open/prepare/resolve 並拒絕直接執行；flag on 才向 Runtime 開放新 capability。 |
| createCapabilityCatalog().execute 的 capture/open/prepare/resolve branches（四個 cashflow.* capability） | 先有 scope flow，但逐來源 capture、assistant 問題關聯、最近問題及版本檢查未完整閉合。 | capture原文項目；open按 capture ID/版本建 scope；prepare記錄待關聯問題；resolve只對當前有效scope及版本建立 budget/actual，驗 receipt 並 reload Store。 |
| openPendingMonthlyCashflowClarificationScope、preparePendingMonthlyCashflowClarificationQuestion、resolvePendingMonthlyCashflowPurposeScope、updatePendingMonthlyCashflowClarificationScopes（src/persistence/local-store.mjs） | 已有 V14 planning store，S2起始版本的 scope linkage/staleness處理較弱。 | 保存 opening/question/answer message IDs、expected versions、scope receipt及逐筆 outcome；拒絕重複、scope外、removed或 stale capture，並支援 partial status。 |
| createAdvisorRuntime / MAX_TOOL_STEPS（src/advisor/runtime.mjs） | 維持主模型工具迴圈；Legacy continuation與新 scope工具可用性需依 flag 區分。 | 依 exact flag 提供 V2 或 Legacy路徑；仍以10步為上限，沒有額外模型或 agent。 |
| final assistant append branch / preparedScopeIds（src/server.mjs） | prepare的問題與之後實際 assistant message 的關聯不夠嚴格。 | 只有同輪成功 prepare、scope與 questionText 命中的最終回覆在 append 後，才把真實 assistant message ID 掛到scope。該 substring 檢查不是語意驗證。 |

**未新增：** 關鍵詞用途分類器、固定回覆模板、第二個模型/agent、公開 API、外部資料庫或 G03-S2 新 schema。工具參數仍由主要 LLM 負責產生（真 Live）；測試 fixture 例外是由測試碼預先提供。10 步限制沒有更改。

## 4. Flag、V14、Migration、Backup/Restore、Legacy 及 Rollback

- **V2 default：** off；只有 environment value 精確等於 "1" 才開。未設定、"true" 或 "0" 均不啟用。這是程式內預設，不代表 1377 當時環境值（未知）。
- **Schema：** northstar-local-store-14 / planning domain 1.6.0。G03-S2 起始已是 V14；S2 無 schema migration。
- **V13→V14：** migrateStoreV13 將合約相符的 V13/domain 1.5.0 planning state 遷至 V14/domain 1.6.0；既有 pending captures 補 sourceMessageId=null、version=1，建立空的 pending clarification scopes。
- **證據：** focused/full Store regression 包含 V13→V14、reopen、backup/restore、flag off/on。All-budget Runtime case 的 backup preview/confirm PASS、restore 後 scope ID 相同；flag off 隱藏 V2 工具、維持 V14 並保留 scope，重新 enable 可 resolve。均為 synthetic LocalStore/Runtime 測試。
- **Legacy：** V2 off 仍保留既有 Legacy pending-purpose flow；flag off 不是回到 V13，也不刪除 V14 scope。
- **Rollback：** 目標服務移除或設 NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=0，並由服務擁有人重啟該服務。現存 V14 records/scopes 不會由 flag 自動移除。離線 fixture 驗證過 rollback；1377 沒做實際環境切換或 restart。不要以 19 個檔案 snapshot 覆蓋整個 dirty worktree。

## 5. Scripted Runtime/HTTP 詳細跨輪 Trace

以下所有列出的 scripted tool inputs 都由 fixture 預定，不是模型自行生成。原始工件：docs/v4-rebuild/evidence/g03-s2/runtime-http-scripted-cases.json。

Adapter observations 記錄 phase、user text、historyMessageCount、visible tool 摘要、最近 tool results、Store scopes/captures；沒有保存完整組裝後 prompt、token count 或 provider context。這是實際 Scripted Runtime 的可觀察子集，並非真 LLM context dump。

### 5.1 成功案例：全部係預算

**逐字合成對話**

- User：每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。
- Assistant：已把你列出的每月開支保留在待整理清單。你列出的每項每月支出，分別是預算還是已發生的實際開支？
- User：全部係預算
- Assistant：已保存 3 項分類每月預算；你可以在 Canvas 查看。

**Intake 工具輸入：** capture_pending_expenses 三個來源摘錄（租樓 HKD 27,400、家用 HKD 8,260、交通 HKD 3,180）；list_pending_expenses；open_expense_purpose_scope 三個 capture IDs；prepare_expense_purpose_followup 使用 scope monthly-expense-purpose-scope:fbc2430a7f30453cf5e4f99ffc76d93ff8102393，問題原文為「你列出的每項每月支出，分別是預算還是已發生的實際開支？」

**Answer context observation：** 回答「全部係預算」時 historyMessageCount=2；Store 可見一個 open scope，questionMessageIds=[message-636c36fa-d486-47b1-af6c-6998d51e4654]；三個 captures 都 HKD/open/version 1，scope expectedVersion 亦為 1。完整 prompt 未留存。

**回答輪工具輸入：** list_pending_expenses；resolve scope fbc2430a7f30453cf5e4f99ffc76d93ff8102393，提交三筆 budget：家用 household、租樓 housing、交通 transport，currencyExcerpt=null。

| 項目 | Capture ID（開 scope 時 v1） | Record ID | Receipt ID | Store 結果 |
|---|---|---|---|---|
| 家用 HKD 8,260 | monthly-cashflow-capture-75e3f87d057bf9ea9978e5f8dc88094d889ff5d8 | monthly-cashflow-d4c2a7c1-7223-4736-93b2-1cda239145fd | planning-receipt-89f4ccc7-c00c-4cd9-9802-3eb45d8701f8 | budget/household/2026-11 |
| 租樓 HKD 27,400 | monthly-cashflow-capture-af4818962a16548f6b559da59f1ccc98ba6bc047 | monthly-cashflow-ad9be63f-3cf2-4b75-b769-1468c9ea065d | planning-receipt-5a1e67af-e0c8-405f-91bd-3acc5a032c13 | budget/housing/2026-11 |
| 交通 HKD 3,180 | monthly-cashflow-capture-fa96e6679cb4203f4ff76c50b573966ecd80a492 | monthly-cashflow-ba2ea023-7bd0-4120-ab64-13b36205c864 | planning-receipt-c95e3076-fd9f-4b9c-ad01-6a803fae2e0f | budget/transport/2026-11 |

Resolve result：status=ok、savedCount=3、needsFollowup=false、unresolvedCaptureIds=[]、persisted=true。Scope receipt：planning-receipt-82e2f9e8-7998-4b21-80f9-475ca62fc13c。Store V14 reload：activeRevisionId=rev-0001-38f0876f；三筆 records、三筆 record receipts；storeReloadMatchedApi=true。Record version 未由 artifact serialize，unavailable。Artifact 沒獨立輸出 resolve 後 pending capture array/count，故不聲稱 readback pendingCount=0；scope outcome/unresolved IDs 和 record/receipt 才是可核實證據。Assistant final 如上。

### 5.2 失敗案例：兩個 scope 都曾被問，選到舊 scope

1. User：「第一組每月開支：租樓 HKD 27,400。」建立 scope A monthly-expense-purpose-scope:ef55a4add8d225474bc550413103c0b6de920c29；assistant question ID message-edf24fee-9e7c-46ae-8e7a-c425afd2d572。
2. User：「第二組每月開支：家用 HKD 8,260。」建立 scope B monthly-expense-purpose-scope:172b2f2ad4080d71872c58605db18b3f721a520f；assistant question ID message-5fab8f37-867f-4d71-b7d1-551443c5fed0。
3. User：「第一組租樓全部係預算」。
4. Scripted adapter 故意選曾被問但較舊的 scope A，提交其租樓 capture + budget/housing。

**Expected：** 若要求必須緊接最新助手用途問題，scope A 應拒絕。  
**Actual：** resolve 回 conflict：「目前回覆並非緊接這項用途範圍已關聯的助手問題；沒有保存資料。」final：「這次回答未能對應到目前已關聯的用途問題，沒有保存資料。」Store readback 為 0 monthly cashflow records、0 expense-purpose records/scope receipts、兩筆 captures pending、兩個 scopes open。另有一筆 start-review-session receipt（review_session），與 expense resolution 無關。

這是平台 authorization guard 的成功測試，不是模型語意準確度測試。嚴格 latest-question 規則也可能拒絕使用者有意回頭回答舊 scope 的合法回答，屬 safety-vs-usability tradeoff。另一個未被問及 Scope B 測試亦以 conflict 拒絕 scope 外問題 ID。

### 5.3 其餘 scripted case 結果

| Case | Fixture 預定行為 | 實際 Store/回覆 | 評價 |
|---|---|---|---|
| MIXED-EXCLUSION | 租樓為上月 actual，其餘 budget。 | 2 budget + 1 actual；3 receipts；pending 0；duplicates 0。實際月份 2026-10。 | Runtime/Store pass，不是 LLM 語意 pass。 |
| PARTIAL-OUT-OF-SCOPE | 只提交一項 scope 內資料，漏兩項並帶一個 scope 外 ID。 | 一筆 budget + receipt；兩筆 pending；scope 外值不寫；回覆 partial。 | Fixture partial path pass。 |
| CURRENCY-ONLY-THEN-BUDGET | 先答「全部港幣」，再答「全部預算」。 | 幣別回答沒有產生 cashflow rows、purpose 仍待問；第二回答才有 3 budget records/receipts。 | Fixture cross-turn pass。 |
| AMBIGUOUS-ANSWER | 回「大概都係啦」。 | 0 records、3 pending、scope open，重新問預算或實際。 | Fixture ambiguity guard pass。 |
| USER-REFUSAL | 回「我未想好，遲啲先分類」。 | 不 resolve、3 pending、0 records。 | Fixture refusal path pass。 |
| STALE-QUESTION-AFTER-TOPIC-SWITCH | 用途問題後轉教育基金，再答舊問題。 | 舊 scope conflict；0 records、3 pending；回覆沒有宣稱 saved。 | Fixture stale-turn guard pass。 |
| MONTHLY-CADENCE-ALIAS | 「另一組合成月度開支……會所費 HKD 900、學校雜費 HKD 4,600、交通費 HKD 2,100。」 | 3 pending captures（90,000 / 460,000 / 210,000 minor units）、HKD、version 1；linked question；0 cashflow records/financial receipts；Canvas refresh/reopen 仍見三筆。 | 修正後 Platform regression pass；工具參數是 fixture 提交。 |

## 6. Canvas Edit/Delete、Refresh、冪等與修改

這些是 scripted Browser UI → 本機 HTTP/SSE → Runtime → Platform → V14 Store 的整合證據；providerCalls=0。

- **Edit stale：** 租樓 capture monthly-cashflow-capture-49594d1a9658e525dd28385d481a7325ca04a9ad 由 v1/HKD 27,400 改成 v2/HKD 27,500。舊 scope monthly-expense-purpose-scope:a8e5732acf800f03ac0de55244cab4031e8f8222 的「全部係預算」被拒 conflict。沒有 monthly cashflow record/financial receipt。刷新後 Canvas 顯示 v2/HKD 27,500。
- **Delete stale：** 家用 capture monthly-cashflow-capture-461ba609bf84a7b614654aebf51f18e67dd56e14 由 v1 變 v2/status removed。舊 scope monthly-expense-purpose-scope:fbd08824073f4b14c41e8c39b4b8b8a90f462853 被拒 conflict。沒有 cashflow record/financial receipt。刷新後家用仍 removed，另兩筆 pending。
- **Refresh/reopen：** 月度 cadence Browser case reload tab、重新開 Canvas，三筆待整理項仍顯示；V14 readback有三 captures v1、open scope 綁定 message-1dcd6544-f62f-46d8-964d-272e175ac398、0 records/financial receipts/duplicates。
- **重送冪等：** tests 有 receipt/idempotency replay assertions；同一 command replay 不應新增 active duplicates。當前 all-budget artifact 是首次 resolve（replayed=false），不等於 Live 重送測試。
- **改口/修正：** Store/runtime focused tests涵蓋版本更新與舊分支衝突；真實模型能否自然把改口連到正確 revision，Live 尚未驗證。
- 證據：browser-stale-scope-edit-delete-2026-11-29.json、browser-stale-edit/delete traces 和 Store readbacks、browser-monthly-cadence-refresh-2026-11-29.json。

## 7. Live Cases、逐字稿與缺失證據

### 7.1 INT-17 形狀的 all-budget replay

**完整 User source：**

> 本人每月收入 HKD 73,000，太太每月收入 HKD 41,000；家庭手頭現金 HKD 2,400,000。每月開支：本人個人開支 8,700 HKD、太太個人開支 6,800 HKD、家用 11,500 HKD、BB 日常 4,300 HKD、工人姐姐人工 5,200 HKD、租樓 18,200 HKD；每年家庭旅遊預算 HKD 96,000。

Assistant 首輪在 UI 承認收入、現金、旅遊預算，把六筆月開支保留待整理並詢問 budget/actual；逐字首輪文本未保存。User 回答：「全部都是每月預算。」Assistant 說六項已保存成分類預算。Canvas 顯示 10 筆：收入 HKD 73,000、HKD 41,000，現金 HKD 2,400,000，年度家庭旅遊 budget HKD 96,000，以及六筆支出 budget：本人 8,700、太太 6,800、家用 11,500、BB 日常 4,300、工人姐姐 5,200、租樓 18,200；actual fields 未記錄。reload 後仍見。這是**單一案例的來源/類別 UI pass**。

沒有 Live tool arguments、receipt IDs、record IDs/versions、active revision、direct Store readback、complete assistant transcript 或 build fingerprint。因此不能作 receipt-level audit，也不能證明 1377 正在執行目前 repo 版本。這些缺失不得用 Runtime scripted trace 補填。

### 7.2 未見 mixed/exclusion + topic-switch replay

**首個 User source：**

> 另一組合成月度開支（新增項目，不要更改先前已保存資料）：會所費 HKD 900、學校雜費 HKD 4,600、交通費 HKD 2,100。

助手原文：

> 這組開支未能記錄。系統需要在你的原句中辨認到每項都是每月開支，所以沒有保存任何資料；先前已保存的資料亦沒有更改。

User 補充原文：

> 補充澄清：會所費每月 HKD 900；學校雜費每月 HKD 4,600；交通費每月 HKD 2,100。這三項都是新增合成資料，先不要改動原有預算。

助手之後在 UI 表示三項已暫存、原先預算不變，再問用途；Canvas 可見 3 pending。但 exact assistant text 未保存。

User 混合回答與轉題原文：

> 會所費是2026年10月的實際開支；學校雜費和交通費都是每月預算。另外我想轉話題：買樓規劃前還需要我整理哪些資料？

助手回答買樓資料清單，對用途分類有文字上的復述，但沒有新增預期的兩筆預算和一筆實際支出。它又稱 2026-10 未完成整月；測試日期為 2026-11-29，這個月份判斷錯誤。final reply 的完整逐字文本未保存，不在本報告重建。

Canvas reload 後原有 10 筆仍在，新增三筆仍 pending，沒有新 budget/actual rows。此 Live case **FAIL**。模型是否沒呼叫 resolve、提交錯誤參數或工具被平台拒絕，因 Live traces 未保存而 unavailable。Live tool input、scope/capture IDs、receipts、record IDs/versions、Store readback 也 unavailable。

### 7.3 Provider preflight

- **歷史 preflight（2026-11-29）：** 指定 1377 設定 UI 顯示 ChatGPT connection、分享同意開啟、model availability；兩個 replay 都得到助手回應。Availability check 本身不傳對話。raw modelConnected / usageEnabled / consentGranted booleans 沒有保存。
- **本次報告時現況：** portless list 只有既存 edu alias http://edu-rpg-s16-visual-review.localhost:1355 → localhost:4590；1377、4297、1461 沒有 listener/route。未重新執行 provider preflight、未重啟服務、未呼叫模型。這不否定歷史 replay，只表示無法在目前 service 狀態再確認。
- **下一次 Live 前的操作需求：** 服務擁有人須按專案 Portless launcher 啟動，確認 northstar-v4.localhost:1377 出現在 portless list 且 HTTP 可達；在「設定與 AI 連接」確認 ChatGPT plan、使用額度權限與分享同意，保存 machine-readable preflight 狀態。現況具體阻礙是 service/route 沒有運行；不是已證明 provider quota/OAuth 故障。

## 8. Expected Manifest 與逐項評分

凍結期望文件：docs/v4-rebuild/evidence/g03-s2/expected-manifest.json；SHA-256 EB23707BCC057FFCF0AD7808A8D0712F7DA7F91A4372CDAB6EA25A2269227A17；independentOfModelContext=true。包含 all-budget、mixed-exclusion、question association、stale turn、partial/out-of-scope、currency-only、edit/delete conflict、V13→V14/reopen/restore/flag rollback。

評分維度分開計：

- **Semantic Completeness：** 每個來源項目有沒有 proposal；label/amount/cadence/currency/period/category/purpose 是否對應原文；「全部、只有、除了」及跨輪指涉是否理解正確。不能用模型工具呼叫或 scripted arguments 代替語意評分。
- **Execution Completeness：** 實際 tool call 是否在合法 plan/conversation/question/scope/capture/version 中執行；結果是 saved/partial/rejected 哪一類。
- **Persistence：** record、receipt、scope receipt、revision、Store reload 與 Canvas 狀態相符；無 duplicates。
- **Response Quality：** final 是否如實呈現 saved/partial/rejected，沒有漏項或錯誤日期。Naturalness 尚未設定 blind-review 數值門檻。

| 案例 | Semantic | Execution | Persistence | Response Quality |
|---|---|---|---|---|
| Scripted ALL-BUDGET | choices由fixture預先給定；不計LLM能力。 | PASS：合法scope resolve。 | PASS：3 records/receipts、V14 reload matched；record version unavailable，pending count未在readback獨立輸出。 | fixture回覆與typed result一致，非Live自然度評分。 |
| Scripted MIXED-EXCLUSION | fixture直接指定1 actual/2 budget；不計LLM。 | PASS。 | PASS：3 records/receipts、pending 0、duplicate 0。 | fixture final。 |
| Scripted PARTIAL/OUT-OF-SCOPE | fixture預先指定漏項和外項。 | PASS：僅scope內一項保存。 | PASS：1 record/receipt、2 pending。 | fixture明確表示partial。 |
| Scripted WRONG SCOPE / STALE TURN | fixture故意挑錯scope。 | PASS：conflict阻止寫入。 | PASS：0 expense records/receipts，captures pending。 | 沒有虛報保存。 |
| Scripted ambiguity/refusal/currency | fixture指定回答序列。 | PASS：不確定/拒絕不強制用途；幣別澄清不造cashflow row。 | PASS：後續用途適用時才產生records。 | fixture response符合typed result。 |
| Browser edit/delete | 不評semantic model。 | PASS：過期scope拒寫。 | PASS：refresh/reopen保留最新Canvas/Store。 | 顯示拒絕舊回答。 |
| Live INT-17 all-budget | PASS（單一可見UI案例）。 | NOT VERIFIED：tool trace缺失。 | PARTIAL：Canvas reload可見，沒有receipt/Store IDs。 | PARTIAL：assistant逐字稿不全。 |
| Live mixed/exclusion | FAIL：沒有寫入2 budget + 1 actual，月份也錯。 | NOT VERIFIED：沒有tool trace。 | FAIL（Canvas層）：3筆仍pending。 | FAIL：未完成規劃且actual月份理由錯。 |

在沒有 Production Ground Truth 時，能核驗 tool calls、平台接受/拒絕、typed outcome、receipt、Store reload 和 final 是否跟 outcome 一致；不能宣稱所有自然語意都被完整擷取、分類正確、沒漏「除外／只有／全部」、或自然度已達標。Receipt 證明平台按某些參數寫了資料，不證明參數語意正確。

## 9. Model、Calls、Latency、Context、Tool Steps

| 指標 | 最新證據 |
|---|---|
| repo model/effort | src/advisor/chatgpt-plan.mjs：gpt-6.1-terra / low；不是1377 served request receipt。 |
| 工具步數上限 | MAX_TOOL_STEPS=10；未新增 dynamic continuation agent。 |
| Scripted Runtime/HTTP | 10 cases、22 unique Runtime runs、86 model-interface calls、0 Provider calls、11 forced continuations。Fixture usage為 unavailable。 |
| Scripted latency | 86 samples總312ms，最長14ms；僅本機 scripted adapter。 |
| Browser scripted | stale edit/delete各10 adapter calls；cadence Browser 5 calls/1 forced continuation；Provider calls 0。 |
| Live Provider/runtime calls | unavailable。兩個 Live scenarios 不是兩個 provider calls。 |
| Live model/effort、tokens、context tokens、usage、latency、quota/cost | unavailable。沒有provider request metadata、1377 build fingerprint或per-call events。 |
| context observation | Scripted fixture保存historyMessageCount、tool摘要、最近tool結果、Store scope/capture摘要；完整組裝prompt/token count未保存。 |
| numeric repair calls | Live trace unavailable；不得視為0。 |
| 新工具/負擔 | Intake常見capture→list→open→prepare；回答list→resolve。沒有相同情境的 Legacy/V2 Live A/B tool-step、call、token、latency或成本比較。Scoped state必然增加後續context資訊，但開銷大小未知。 |

## 10. 測試命令與 PASS/FAIL/BLOCKED/NOT RUN

G03-S2 歷史 test logs 在 docs/v4-rebuild/evidence/g03-s2/；本次補充重核另見 docs/v4-rebuild/evidence/g03-s2r/。下表先列保存的 G03-S2 執行證據，補充重跑結果另列於 G01/G02 Regression 前。

| 類型 | 實際命令／artifact | 結果 |
|---|---|---|
| Focused Unit/Store | node --test test/expense-purpose-scope.test.mjs test/monthly-cashflow-intake.test.mjs test/local-store.test.mjs；focused-tests-2026-11-29-monthly-alias.log | **PASS 45/45；0 fail、0 skip。** |
| Full Verify / offline regression | PowerShell：$env:NORTHSTAR_E2E_PORTLESS_PORT='1461'; npm run verify；npm-run-verify-2026-11-29-two-asked-scopes.log | **PASS：355 pass、0 fail、0 skip。** JS syntax/module check 116 files（不是 TS static checker）；source E2E、actuals、consent、ChatGPT plan、build/built E2E通過。 |
| verify 內命令 | npm run typecheck && npm test && npm run test:e2e && npm run test:actuals && npm run test:consent && npm run test:chatgpt-plan && npm run test:built | **PASS**（以上述完整log為證）。Log亦顯示 Scripted Runtime/HTTP 10 cases、no provider calls。 |
| Runtime/HTTP Scripted | $env:NORTHSTAR_E2E_PORTLESS_PORT='1461'; npm run test:expense-purpose-runtime；runtime-http-scripted-cases.json | **PASS 10 cases**，實際 /api/runs、SSE、/api/state、LocalStore；工具參數由fixture供應。 |
| Browser stale edit/delete | node scripts/serve-g03-s2-browser.mjs；browser-stale-scope-edit-delete-2026-11-29.json及per-case traces/readbacks | **PASS（scripted UI integration）**。曾確認1457 Portless proxy衝突後未停止未知程序，使用測試隔離方式；沒有碰1377。 |
| Browser cadence refresh | $env:NORTHSTAR_E2E_PORTLESS_PORT='1461'; $env:NORTHSTAR_G03_S2_BROWSER_SCENARIO='source-capture-diagnostic'; node scripts/serve-g03-s2-browser.mjs | **PASS（scripted）**：3 pending、0 cashflow row，Browser reload/reopen一致；0 Provider calls。 |
| 歷史 Live preflight | 2026-11-29，1377 UI connection/consent/availability檢查 | **PASS（UI/行為證據）**；raw booleans沒存。 |
| 當前 Live preflight | 本次未重啟或連線；portless list/current listener查詢 | **BLOCKED / NOT RUN**：1377 route/service目前不在清單/沒有listener。 |
| Live INT-17 all-budget | 使用者指定1377 Browser，合成資料 | **PASS（單案例 UI層）**；非receipt-level。 |
| Live mixed/exclusion | 第二個1377 Browser合成回放 | **FAIL**：沒保存2 budget + 1 actual；首輪source capture未完成；actual month判斷錯。 |
| Live full tool/Store audit | 無保存provider trace/receipt/record lineage | **NOT VERIFIED**。 |

### 本次補充 Full Verify 重跑（非 Live）

| 命令 | 狀態與實際結果 |
|---|---|
| PowerShell 預設 sandbox：$env:NORTHSTAR_E2E_PORTLESS_PORT='1461'; npm run verify | BLOCKED / FAIL：typecheck PASS、npm test 355/355 PASS；test:e2e 在 Portless proxy inspector 連接 127.0.0.1:1461 時 EACCES，沒有完成。證據：docs/v4-rebuild/evidence/g03-s2r/npm-run-verify-2026-11-29.log。 |
| PowerShell loopback 重跑：$env:NORTHSTAR_E2E_PORTLESS_PORT='1461'; npm run verify | FAIL / INCOMPLETE，exit code 1。typecheck PASS（116 JS module files）；npm test PASS（355/355、0 failed）；test:e2e 前段 synthetic checks 有 PASS 訊息，但 scripts/verify-expense-purpose-runtime.mjs 的 mixed runtime case 在 cleanup 報 E2E service cleanup was incomplete，test-support/portless-e2e.mjs 未能停止該測試所建立的 Portless process tree。驗收腳本因此非零退出。沒有證據顯示這是 scope/save 語意 assertion failure；亦沒有證據可把整個 verify 標 PASS。test:actuals、test:consent、test:chatgpt-plan、test:built 未由這次執行證明。證據：docs/v4-rebuild/evidence/g03-s2r/npm-run-verify-2026-11-29-loopback.log。 |
| Portless/socket recheck | PASS（只表示狀態觀察）：portless list 沒有 North Star route；1377、4297、1457、1461 無 listening socket。沒有終止未知程序。 |

### G01/G02 Regression

Full Verify 涵蓋整個 repo 的 offline tests，包含 G01 intake、G02 reconciliation、Privacy/consent、source coverage、LocalStore 等，故 Offline/Backend regression 有通過證據。沒有獨立 live G01/G02 semantic replay；總體 G01/G02 regression 為 **PARTIALLY VERIFIED**，不是完整 Live no-regression 證明。

## 11. Privacy、技術債、Rollback、Definition of Done

### Privacy 與風險

- 兩個 Live case 使用 synthetic plan 和合成金額；報告及 baseline 不含真實家庭資料或 credentials。歷史執行時 UI 顯示分享同意開啟，資料按使用者授權送至 OpenAI ChatGPT plan。
- 保存 logs/traces曾以常見 API key、Bearer、OAuth secret pattern檢視，未找到匹配；這不是獨立安全認證，亦無 signed scan artifact。Scripted adapter限 test-support / test runtime，0 Provider calls。
- 診斷欠缺：沒有 1377 served build fingerprint、實際 feature flag env、Live tool inputs/results、per-turn call IDs、receipts/record IDs/versions、revision/readback、token usage、latency。
- Live mixed failure 根因未確認：模型可能未選 resolve、提交不合約參數，或 platform/runtime 拒絕；沒有 trace 不能定論。月度 alias 是有可重現來源的 candidate fix，但沒有1377 replay。
- 固定限制：10 tool steps；月週期詞以正則別名辨認；question link 用 substring；resolve採最新assistant question。latest-question-only可能拒絕使用者明確回頭回答舊scope的合法句子。
- Naturalness 未有盲評者/預註冊門檻；沒有獨立 ground truth；不得把UI可見記錄當成完整語意覆蓋。

### Definition of Done

| DoD | 狀態 | 理由 |
|---|---|---|
| 起始 HEAD、dirty scope、可還原 snapshot 保存，未破壞工作樹 | **PASS** | HEAD不變，baseline copies 19/19有效，無reset/clean/commit。 |
| V2 exact opt-in，off保留legacy/V14，不是schema downgrade | **PASS — Synthetic** | flag/Runtime/Capability測試及rollback artifact；1377 env unknown。 |
| V13→V14、reopen、backup/restore | **PASS — Synthetic** | focused/full tests；backup restore scope ID相同；無Live Store migration。 |
| scope question ID只有對應真實assistant message後才能authorize | **PASS — Scripted/Backend** | exact prepared text → appended ID linkage；wrong-scope cases conflict；Live message linkage unknown。 |
| 避免同筆數但錯scope/ID false positive | **PASS — Scripted/Backend** | two-scope、wrong-ID拒寫；0 expense records/receipts。 |
| capture/source及「月度」來源完整 | **FAIL — Live；PASS — Post-Live Synthetic** | Live首輪拒存；通用validator修正後離線三筆pending成功，1377未重播。 |
| INT-17 all-budget Live | **PASS — 單一 UI案例** | 10項Canvas reload可見；缺 Live receipts/readback。 |
| mixed「只有租金實際，其餘budget」及轉題完整 | **FAIL — Live** | 預期2 budget + 1 actual未寫入；日期月份解釋錯。 |
| semantic、execution、persistence分開審核 | **PARTIALLY VERIFIED** | Scripted execution/persistence可逐案核對；Live semantic/tool lineage不足。 |
| refusal/ambiguity/currency-only/partial/stale-turn | **PASS — Scripted** | Runtime HTTP cases有readback；不是LLM能力證明。 |
| Canvas edit/delete/refresh/reopen + stale version | **PASS — Synthetic Browser/Store** | v1→v2 edit、removed v2 delete、old scope conflict，reload一致。 |
| Live full transcript、tool input、receipt、record/version、Store readback | **NOT VERIFIED** | 1377未提供/未保存。 |
| Model/provider calls、usage、context/token、latency可稽核 | **NOT VERIFIED — Live** | 僅有scripted metrics。 |
| G01/G02 full Live semantic regression | **PARTIALLY VERIFIED** | 355 offline test pass，無新 Live semantic gate。 |

**整體：PARTIALLY VERIFIED；Acceptance FAIL。** 不得以scripted pass稀釋mixed Live failure，也不應將V2改成預設啟用。

## 12. Reviewer Questions A–E

### A. 模型選擇合法但語意錯誤的 Scope，平台可阻止甚麼？

可阻止：plan/conversation不符；scope失效或未綁問題；所選scope不是最新assistant question所屬；capture不在scope、重複ID、removed/stale version、currency excerpt不在當前答案、schema無效、feature flag off、工具步數超限。Scripted wrong-scope cases證明這些 structural authorization guards。

不能只從合法 IDs 判斷「只有租金實際，其餘預算」的否定／排除語意、代詞或月份、分類正確性。若模型把正確 linked scope/capture/version 配到錯 purpose/category，平台目前可能照合法參數保存；這必須用獨立 Expected Manifest 做語意驗收。

### B. Question Message ID 如何證明對應某個 Scope？

Prepare將scope暫存到當前user message ID；Server只在prepare成功、questionText逐字出現在final reply後，append assistant訊息並把新assistant message ID掛到scope。Resolve再要求當前答案之前最近的assistant message ID屬於該scope，且scope opening在先、沒有中間user message。

這證明資料庫中「工具準備結果—實際assistant訊息—scope」的ID lineage。它不證明句子語用上真是一個問題；exact substring可包含被否定或引用的問句。

### C. 真實模型已否證明自然承接「全部」、「只有」、「除了」及跨輪指涉？

否。Live只見一個all-budget UI pass。mixed「只有」案例失敗；沒有成功Live exclusion，也沒有專項「除了」、多scope指代、Canvas edit後舊回答等 Live案例。Scripted工具輸入不能算模型理解證據。故不能宣稱真模型自然處理這些語句已通過。

### D. 是否建議 V2 預設啟用？

不建議。結構性 guards、scripted persistence、browser stale conflict和355/355 offline tests支持工具邊界；但核心 mixed-purpose Live失敗、來源首輪失敗、actual月份錯誤、Live trace缺失、1377 served code/flag未知，且只有一個all-budget UI pass。V2保留 exact opt-in。

### E. 新方案增加不必要 Tool Steps、Model Calls 或 Context 負擔嗎？

沒有增加第二個 LLM；10-step ceiling未改。新流程需要scope tool chain：intake通常capture/list/open/prepare，回答通常list/resolve，並帶著跨輪scope/capture狀態。Scripted 86 interface calls、11 forced continuations不是provider calls，不能拿來當真實模型均值。沒有舊路徑與V2相同輸入/模型的 A/B tool steps、calls、tokens、cost、latency或完整prompt token比較，因此額外成本未知，不能證明不必要，也不能說可忽略。

## 13. 建議評審下一步與主要 References

不啟動下一個 Goal。建議 Reviewer 先裁定此 Goal 是否以「平台 scripted execution 部分完成，但 Live acceptance 未通過」結案。若批准續做，建議下一個範圍只處理 G03-S2R：建立 sanitized provider/runtime/tool/receipt/readback correlation，確認1377 served fingerprint/flag後重播凍結 mixed/exclusion、全部/只有/除了案例；每項比較 Expected/Actual，補完整assistant transcript、preflight booleans、model/call/usage/latency/context、record version/receipts/Store readback。不得以scripted結果替代Live，亦不得先開V2 default。這只是建議，沒有開始Goal。

| 類別 | 主要 source / artifact |
|---|---|
| Goal與歷史 | docs/v4-rebuild/33-G03-S2-cross-turn-acceptance-report-2026-11-29.md；docs/v4-rebuild/31-G03-S1-execution-report-2026-11-28.md；docs/v4-rebuild/32-G03-S1-external-review-snapshot-2026-11-28.md |
| Baseline | docs/v4-rebuild/evidence/g03-s2/baseline-2026-11-28/manifest.json及19個副本 |
| Expected manifest | docs/v4-rebuild/evidence/g03-s2/expected-manifest.json |
| Flag/Runtime | src/platform/expense-purpose-scope-feature.mjs；src/advisor/runtime.mjs |
| Model prompts/adapter | src/advisor/local-model.mjs；src/advisor/planning-advisor-contract.mjs；src/advisor/chatgpt-plan.mjs |
| Capabilities / tools | src/platform/capabilities.mjs；src/platform/tool-directory.mjs |
| Question message linkage | src/server.mjs |
| Schema / migration / persistence | src/persistence/local-store.mjs；src/domain/planning-records.mjs |
| Scripted Runtime | test-support/scripted-expense-purpose-model.mjs；scripts/verify-expense-purpose-runtime.mjs；evidence/g03-s2/runtime-http-scripted-cases.json |
| Browser/Canvas | scripts/serve-g03-s2-browser.mjs；browser-stale-scope-edit-delete-2026-11-29.json；browser-monthly-cadence-refresh-2026-11-29.json；per-case traces/store readbacks |
| Tests | test/expense-purpose-scope.test.mjs；test/monthly-cashflow-intake.test.mjs；test/local-store.test.mjs；test/runtime.test.mjs；test/tool-contract-propagation.test.mjs |
| Test logs | focused-tests-2026-11-29-monthly-alias.log；npm-run-verify-2026-11-29-two-asked-scopes.log |
| Current/starting commit | 8047f2f016800dc1f62c06da82411a93e94ca6b7；沒有新增 commit。 |

**交接結束：** 本次新增完整 Snapshot Markdown 文件；沒有修改程式、沒有重跑 Live、沒有開始下一個 Goal。G03-S2 維持 PARTIALLY VERIFIED；原定 Acceptance FAIL，等待 Architecture Review。

