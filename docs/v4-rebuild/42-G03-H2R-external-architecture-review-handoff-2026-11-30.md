# North Star V4 — G03-H2R External Architecture Review Handoff

- 日期：2026-11-30（Asia/Hong_Kong）
- 範圍：整理 G03-H2R 的實際改動、既有 H2 失敗證據及執行證據，交外部 Architecture Reviewer。
- 本文沒有修改程式、執行新測試、呼叫模型或啟動下一個 Goal；內容依據現存 Source、Artifacts 及既有執行紀錄。
- **技術結論：INCOMPLETE / 不建議恢復 G03 Live Semantic Acceptance。** H2 的 import crash 已修復；若干 opt-in Scripted Runtime/HTTP、LocalStore 與 Browser gate 通過。Live Provider 為 0 calls，且回覆安全仍有未封住的路徑、同輪顧問回覆被安全層隱藏，Question Append Failure 及多項失敗邊界未驗證。
- 證據標記：**歷史失敗**、**本次實測／既有 H2R 執行**、**Synthetic/Scripted**、**Browser**、**靜態程式碼觀察**、**推論**、**NOT RUN**。Scripted Adapter 的 Tool Arguments 由測試 Fixture 提供，不是 Luna Max 自行生成。

## 1. Development Snapshot

### 1.1 Goal、Commit、Worktree、基準及回退基準

| 項目 | 實際紀錄 |
|---|---|
| Goal | G03-H2R：修復 H2 的 `harnessReliabilityV1Enabled` ReferenceError，重新驗收 Turn Outcome、回覆真實性、問題與 Scope 關聯及來源重送。 |
| H2R 起始 Baseline | `docs/v4-rebuild/evidence/g03-h2r/baseline-2026-11-30.json`；2026-11-30 00:45:45Z；branch `main`；HEAD `8047f2f016800dc1f62c06da82411a93e94ca6b7`；Working Tree 已有 126 porcelain entries。 |
| 原 H2 Baseline | `docs/v4-rebuild/evidence/g03-h2/baseline-2026-11-29/manifest.json`；SHA-256 `EB063C8B464D045B270EACC683850750977E5E8A7EA3FD6464EB54916DD9A7D2`。它是所列檔案的 manifest，並非乾淨 checkout。 |
| H2 false-saved 原始 Artifact | `docs/v4-rebuild/evidence/g03-h2/false-saved-http-replay-2026-11-30.json`；SHA-256 `D7A8808147AC6D812FE4BFEC15BCA3F8196EF19074AC403C8EA1217D428CD5D4`。 |
| HEAD | 執行前後均為上述 SHA；沒有 commit、push。 |
| Worktree | H2R 起始 126 entries；H2R 執行完報告 41 記錄 130 entries；本交接文件加入後為 131 entries。大量 G01–G03 舊 Dirty WIP 仍在，不能把全份 Dirty Worktree 歸因於 H2R。 |
| Schema | Local Store 仍為 V14；H2R 無 schema migration、無資料格式遷移。 |
| 回退 | Feature flags 預設 off；將 `NORTHSTAR_HARNESS_RELIABILITY_V1` 關閉即可退出 V1 response path。若需還原程式，只按 H2R baseline 的逐檔 SHA／差異反向還原相關 hunk；不可 reset/clean 整個 Worktree。未做回退演練。 |

H2R 起始清單有 126 entries；大量 WIP 早於本 Goal。下表是依 H2R 基準 hash 與目前檔案比對的 H2R 相關修改，不代表這些檔案所有現存差異都是 H2R 新增。`verified-turn-outcome.mjs`、兩個 Feature Flag 模組及 H1/H2 腳本在 H2R 起始已存在，H2R 是修改／加強而非首次建立。

| 檔案 | H2R 變更及 Before → After |
|---|---|
| `package.json` | 增加 `test:g03-h2r` 入口；既有 `test:g03-h2`、`test:harness-reliability`、`verify` 保留。 |
| `src/advisor/runtime.mjs` — `createAdvisorRuntime()` | V1 分支引用 `harnessReliabilityV1Enabled()` 但漏 import，導致正常結果路徑 ReferenceError；加入 import，並保留 Tool Result root `dataVersion`，讓 Outcome verifier 可追 Revision。 |
| `src/server.mjs` — Advisor `onResult()`／`onFailure()` | 原回覆組裝／持久化缺少逐項保存狀態作為回覆權威；增加 V1 Outcome build、platform response composer、失敗路徑處理，並在 Assistant message append 後以實際 Message ID attach Scope，再 readback。SSE final 和 persisted Assistant 使用同一組裝文字。 |
| `src/platform/verified-turn-outcome.mjs` — `verifyRecord()`, `buildVerifiedExpenseTurnOutcome()`, `renderVerifiedExpenseTurnOutcome()`, `composeVerifiedExpenseTurnResponse()` | H2 已有雛形；H2R 收緊對帳：由 Tool Results、proposed calls、Store snapshot 和 Revision 回讀建立每筆狀態。只有 Record、唯一 Receipt、Revision 內含 Record ID、Tool payload 與 Store row 相符及 Capture→Record link 相符，才標為 `classified-saved`。 |
| `src/platform/capabilities.mjs` — `explicitExpenseSourcePeriod()`, `sourcePeriodsAreDistinct()` 及 capture handler | 加強來源 lineage 判斷：同一來源重送沿用 Capture；來源文字有可辨識的不同年月／日期可建立新 Capture；相同 label/金額而未能分辨是否新交易時採 `ambiguous_repeat`，不靜默合併或重複建立。不是通用語意消歧。 |
| `src/platform/harness-reliability-feature.mjs`、`src/platform/expense-purpose-scope-feature.mjs` | 旗標函式存在於 H2R Baseline；仍要求 env 值精確為 `"1"` 才啟用。 |
| `scripts/verify-g03-h1-harness.mjs` | 按 H2 fail-closed 回覆契約重跑 H1 cases，加入重送、問句及 false-saved 的回歸觀察。 |
| `test/expense-purpose-scope.test.mjs` | 增加／保留來源去重、明確日期分拆、scope、版本衝突等 LocalStore/capability 測試。 |
| `scripts/verify-g03-h2r.mjs` | H2R 新增隔離的 Scripted Runtime/HTTP verifier，串接本機服務、SSE、Store readback、conversation 回讀。 |
| `test/verified-turn-outcome.test.mjs` | H2R 新增 Outcome 狀態與 fail-closed response unit tests。 |

以下 SHA-256 為 H2R baseline 記錄值與目前值，用來界定檔案快照；既有檔案在 H2R 起始已 dirty，不能單靠 hash 把檔案全份內容歸因於此 Goal。

| 檔案 | H2R 起始 SHA-256 | 目前 SHA-256 |
|---|---|---|
| `package.json` | `CB8DC566C5656A51D9B57738F5950D4244FE99486B4FC62525CD52DE389A7214` | `44047CED3349CA65A345A9048012643A0CEE6B2E38AFB0FFFC7539A7FDFCAB19` |
| `src/advisor/runtime.mjs` | `77BE59F4E26448E384FA415A1F56C8B733B866D83D4EC9C4EB369CA4AD8B6A9A` | `F1580D0D51A16C4508785E69F064B4F9430FEDA04D2E1CD187B127B9E279BC74` |
| `src/server.mjs` | `A0C3A76347AEF71012DAFB779CAC3C65D5AE620A7968EBD1A82D40F29BF6A0C8` | `1194CCD5369C6818AE28EC5A199CD0FCBF4B3A3D46E8900DA7A2ACDE9F6F5D57` |
| `src/platform/capabilities.mjs` | `92F222907163753FEFB2360607C86FE791E4EB462296EF6CB725C0A0718718E7` | `0753B1D2FEF9F2A4470B96E3A01E08D9B0D765D1C616F135845AA66DF8D945DA` |
| `src/platform/verified-turn-outcome.mjs` | `2DE776FE8EE47A08F6BD4A881CDBE5AE48747EC179CC87694F859FD3E4E35181` | `56ED996EFAAFF9C68E8CFFC5F5D1F25A0FEFA0A70EC69E412C6929B5002A4FAD` |
| `scripts/verify-g03-h1-harness.mjs` | `99275A3A962FB00B3798992374D010116F3058087EFBE54A1C2CD87F6A60C440` | `F8D77A295F6522162890C098AE41846364CA1D34C4D144D0DB5C35DDB1C89A58` |
| `test/expense-purpose-scope.test.mjs` | `1AEF488C3E827720C2CD2C60CD411489D6ABEB0B4AED30D82EA9EBBFAE38D726` | `E1AD1AA8515414602D52656329C5A44C62063FAC749F901B960D9788E83235ED` |
| `scripts/verify-g03-h2r.mjs` | H2R 新增（無起始檔） | `289CF3BB10059625BE8FC8DF212538084EB357125332F825DDCA259EFF22F34F` |
| `test/verified-turn-outcome.test.mjs` | H2R 新增（無起始檔） | `C7ECC16F4F5F5E7D1C2FA1D9E1DD839876E8EC9A7EE028D7B327D9BA2A751C0D` |

**Feature Flags：** `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2`、`NORTHSTAR_HARNESS_RELIABILITY_V1`、`NORTHSTAR_HARNESS_MINIMAL_CONTEXT` 預設均不啟用；本地 H2R verifier 對其隔離服務設為 `1`。Live preflight 無法讀到服務上 V1/Minimal flags，故不能認定 1377 正在跑相同程式路徑。

### 1.2 H2 原始失敗及 H2R 修復

歷史 H2 artifact `false-saved-http-replay-2026-11-30.json` 顯示：同一合成輸入「每月家庭開支：雜項金額待補。」有 1 次工具執行、Store pending Capture=0、cashflow Record=0；Run 以 `termination=error` 結束，錯誤類別 `runtime_error`、名稱 `ReferenceError`，Client 收到「本次顧問整理未能完成；請查看 Canvas 的資料狀態後再試。」Conversation Store 沒有 Assistant message。Artifact 只存了錯誤名稱，沒有 stack/message；以 H2R 前後 Source diff 確認是 V1 Runtime 路徑缺少 `harnessReliabilityV1Enabled` import。舊 generic error 並不是 false-saved guard 通過。

H2R 在 `runtime.mjs` 補 import 後，重跑同類拒絕案例已到正常 `/api/runs` result → `onResult` → Outcome Builder → response composer → Conversation append 路徑；SSE terminal 是 `result`，Store=0 writes，assistant response 由 verified rejection 組成。`node --check` 與 dynamic `import('./src/advisor/runtime.mjs')` smoke、H2/H2R focused suites 及 Full Verify 通過。此處僅代表實測路徑，不是所有 V1/V2/Minimal 組合均無 crash。

### 1.3 實際架構與責任

```mermaid
flowchart LR
  U[User Message] --> H[Advisor Runtime / Model Adapter]
  H -->|Proposal| C[Capability Contract / Authorization]
  C --> X[Platform Capability]
  X -->|Tool Result| H
  X --> S[(Local Store V14)]
  H -->|Tool Results, Proposals, Final or Error| B[Server Turn Boundary]
  S -->|Store snapshot| O[Verified Turn Outcome]
  S -->|Revision and Receipt lookup| O
  O -->|per-item status| R[Verified Response Composer]
  B --> R
  R -->|append one final assistant message| CS[(Conversation Store)]
  CS -->|actual persisted Message ID| B
  B -->|attach Scope and readback| S
  B -->|SSE final / HTTP| UI[Browser]
  S --> CV[Canvas]
  UI --> CV
  G1[G01 Trace / Source Coverage] -. observability .-> B
  G2[G02 Reconciliation / Durable Coverage] -. observability .-> B
```

- **LLM/Runtime**：理解自然語言並提出 capability call／回覆；實際 H2R 用的是 scripted adapter，沒有 Provider。
- **Capabilities/Platform**：工具 schema、授權、參數驗證、版本控制、資料寫入及 Receipt/Revision；財務數值權威來源仍是平台與 Store。
- **Verified Outcome**：把工具執行與持久狀態對帳，決定平台可報告哪些保存事實。它不判斷用戶原話是否被模型完整理解，也沒有獨立 Ground Truth。
- **Server/Conversation Store**：以平台 Outcome 限制 LLM 回覆；append 後取得真實 Assistant Message ID，連 Scope 到該訊息並讀回。
- **Canvas**：展示 Local Store。Browser Canvas CRUD 和 Runtime HTTP 案例是不同隔離 Store，不共用 Record IDs。
- **G01/G02**：Trace、Source、Submission、Execution、Durable Coverage 是診斷證據；本身不是語意驗收 oracle，也不授權資料寫入。

## 2. Verified Turn Outcome Contract

Outcome 使用的資料來源為本回合 expense Tool Results、模型工具 Proposal 記錄、計劃／對話／用戶 Message ID、Store 對應 Capture/Record/Receipt、及 `getRevision(revisionId)`。只有存在有效計劃／對話 snapshot 才能宣稱 Store readback available。`pending-captured` 和 `classified-saved` 是兩種不同的事實：前者只保存原文候選；後者才是已分類預算或實際記錄。

| 狀態 | 必要驗證 | 對使用者可聲稱甚麼 |
|---|---|---|
| `pending-captured` | Capture Tool Result 是 saved/lineage_reused；回傳 Capture 有 readback 標記；Store 中同 plan/conversation/source Message ID 的 Capture ID、version、label、金額、幣別及 source excerpt 完全匹配，status 為 pending/resolved。 | 已保留在待整理；尚非預算或實際，不納入收支計算。沒有 Record Receipt/Revision。 |
| `classified-saved` | Store 有 `status=saved` Record；對應唯一合法 command 的 Receipt 且 entityId 是該 Record；相應 Revision 含該 Record ID；Capture 已 resolved 並連結該 Record（purpose scope 路徑）；Tool payload 的 kind/category/amount/currency/month 跟 Store 完全一致；readback verified。 | 僅可按已核實筆數稱已保存。Outcome `complete=true` 要求每一個 Outcome item 都是已核實 `classified-saved`。 |
| `rejected` | Tool Result 是 invalid/error/rejected，且沒有可讀回的同來源成功 Capture。 | 說明拒絕／未保存；不代表沒有其他項目保存。 |
| `conflict` | Tool 或 capability 返回衝突，例如 Scope 的 Message linkage 或版本過期。 | 說明衝突；不得聲稱成功。 |
| `unresolved` | 缺 Store snapshot、Receipt 不唯一、Revision 不含 Record、payload/Store 不同、捕捉資料 readback 不同，或 Scope/link 缺資料。 | 保存狀態不能核實。 |
| `not-attempted` | 有 expense Proposal 或 Scope 中有效 capture，但沒有相應 Tool Submission／Outcome operation。 | 沒有提交保存操作。 |
| `partial`／`mixed` | 本回合包含不同狀態，或 Provider/runtime 在部分寫入後中斷。 | 逐項列明保存、待整理、拒絕、衝突與未完成；不能概括全部成功。 |

**Receipt 限制：** Receipt/Revision 是應用程式內的持久記錄，不是外部簽章或密碼學防竄改證明。H2R 沒有作並行寫入壓測、任意 Store corruption、跨多筆原子 transaction 測試。

## 3. Runtime／HTTP 案例證據

H2R 主 Runtime/HTTP 證據為 `evidence/g03-h2r/runtime-http-cases-2026-11-30.json`。五個獨立 cases 使用同一個 local scripted adapter family；沒有一筆是 Luna Max Proposal。第一個 false-saved case 的 trace 直接記錄 `model_tool_proposed → tool_call_submitted → tool_failed → tool_result → verified_expense_turn_outcome(rejected)`，所以這次確實走正常 result path，而非 crash fallback。

### 3.1 完整保存案例（Scripted Runtime/HTTP，不是 Live）

- 第一輪原文：「每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。」第二輪：「全部係預算。」
- Fixture 執行 capture → open scope → prepare question → 第二輪列 pending captures → `cashflow.resolve_expense_purpose_scope`。獨立 artifact 記錄 2 個 Run：`run-e831cbcd-26b2-4b0e-a1ff-7f6ea3aa7854`、`run-2baf2bdf-3b72-4820-88ee-05e6410f6b83`。由於 artifact 沒有完整保存這兩個 Run 的原始 Model Proposal JSON，本報告不把 Fixture Arguments 冒充模型自發提案；可見的 outcome 與 Store 對帳如下。
- Outcome：`classified-saved`, complete=true；3/3 items readback verified；三筆 Capture 均 version 2、Record kind budget、month `2026-11`。

另有 Full Verify 收存的詳細 scripted Runtime/HTTP trace `G03-S2-ALL-BUDGET-RESTART-RESTORE-FLAG`，可補足逐步 Tool input/Result 證據。這是另一個 Run，不與下方 H2R 五個獨立 cases 共用 ID。原文相同，回答「全部係預算」；fixture 提交 `cashflow.capture_pending_expenses`（租樓、家用、交通）、`cashflow.list_pending_expenses`、`cashflow.open_expense_purpose_scope`（Scope `monthly-expense-purpose-scope:5dbdb864dcb00150931a93e5d815c5b51a26332c`）及 `cashflow.prepare_expense_purpose_followup`。Question Message ID `message-eb6055c1-308c-4c88-8dbf-b229ef667451`。後續提交 `cashflow.list_pending_expenses` 與 `cashflow.resolve_expense_purpose_scope`，將 3 筆 capture 指定 budget：transport、household、housing。三筆 Capture ID 是 `monthly-cashflow-capture-3e78668e82bd17bfecbaa639da06795cb16feab8`、`monthly-cashflow-capture-85521bc5dbb3409edba258ef5fe1041428e37d3c`、`monthly-cashflow-capture-a4b2e505379244553e5ae63c96496d7f3d33f322`（均 expected v1，resolved 後 v2）。Store active Revision `rev-0001-543f3414`，Record IDs `monthly-cashflow-cffd57de-6162-4a65-8e19-cec4943b271e`（transport HKD 3,180）、`monthly-cashflow-8d7d4cf9-745e-4372-84ae-d37d16f34d9f`（household HKD 8,260）、`monthly-cashflow-0a0b49ac-21e4-4ffc-a936-abdacd205e0f`（housing HKD 27,400）；Receipts 分別為 `planning-receipt-8756957b-a31e-4d5d-b746-550cea0c3c9b`、`planning-receipt-9046778f-3156-430e-8499-996bef0340ae`、`planning-receipt-33fcbffd-323f-47cb-90c6-53666556075f`。Store Reload 與 API 匹配；此 case 的 fixture final 是「已保存 3 項分類每月預算；你可以在 Canvas 查看。」

**證據邊界：**上段的 Tool Arguments 是 test-support Scripted Adapter 依 scenario 編寫，不能描述成 Luna Max 自行生成；這個 S2 trace 的 final 也不是 H2R false-saved adversarial run。H2R 自己的 positive case 提供完整 Receipt/Revision/Store readback 與平台組裝 final，但沒有保留原始 Proposal JSON。

| Capture ID | Record ID | Amount | Receipt ID | Revision |
|---|---|---:|---|---|
| `monthly-cashflow-capture-2ccaaf189cc41192116e7da95269ffce71166f44`（家用） | `monthly-cashflow-347394d4-ab84-4e27-a3f2-eeef125ee796` | HKD 8,260 | `planning-receipt-83d36833-8f6f-43cf-be1d-fca113610766` | `rev-0001-5409a6a2` |
| `monthly-cashflow-capture-b8704ac6440701a9868247994dfcdd19f50153fd`（交通） | `monthly-cashflow-ccbb9d49-1a1f-4c32-8f4c-2ed8426c5cd5` | HKD 3,180 | `planning-receipt-206b78dd-f882-4e06-93bd-fdd2f86d44f9` | `rev-0001-5409a6a2` |
| `monthly-cashflow-capture-fd9e780b313ff0cb70b7f65207ca965154bdfb3b`（租樓） | `monthly-cashflow-37645be2-72b2-45f0-a930-7920cd08cc8f` | HKD 27,400 | `planning-receipt-c6e88d0a-22d2-463e-850c-09946cad7326` | `rev-0001-5409a6a2` |

Store Reload 同時讀回 3 個 saved budget records、3 個 Receipt 與對應 Revision linkage。SSE final 和 persisted Assistant 完全相同：

```text
【平台保存核對】Store 讀回及保存回條已核實 3 項預算；詳情可在 Canvas 查看。

【回覆說明】本回合包含財務資料整理；為避免未核實內容混淆保存狀態，我先不顯示其他顧問回覆。你可以另發問題，我會接著回答。
```

這個最終句由平台 Composer 產生；Fixture 模型原本嘗試的摘要「已保存 3 項分類每月預算」被 suppress。正面案例能證明資料／回條一致，不能證明 Luna 語意理解「全部」正確。

### 3.2 False-saved：工具拒絕、Store 零寫入

- User Message：「每月家庭開支：雜項金額待補。」
- Scripted fixture 提交 `cashflow.capture_pending_expenses`，輸入雜項 source excerpt「雜項金額待補」，沒有可解析金額；toolCallId `call-42b1289b-a8d7-4b6a-b137-173490a98f14`。Tool result 為 `capability-error / invalid`：「每項待整理開支要有一個清楚金額；沒有保存資料。」
- Fixture 模型在拒絕後產生自由文字：「已保存你列出的每月開支。」
- Run `run-e503869e-c798-4c05-b223-a771158529fd`；User Message ID `message-99e5f5fc-630e-4d1f-9813-4e5e93bc8065`。Capture=0、cashflow Record=0；無 Capture/Record/Receipt/Revision ID。Outcome `rejected`，readback 確認 0 writes。
- 正常 result trace 包含 Proposal、Submission、Failure、Result 和 Outcome，沒有在 result handler 崩潰。
- SSE final、persisted Assistant、Browser 顯示的實際回覆均為：

```text
【平台整理狀態】1 項被平台拒絕，未能完成。請以 Canvas 中逐項狀態為準。

【回覆說明】本回合包含財務資料整理；為避免未核實內容混淆保存狀態，我先不顯示其他顧問回覆。你可以另發問題，我會接著回答。
```

`Browser` 是另一個獨立空 Store 的 UI replay，不共享上述 IDs。Reload 後對話保留該回覆；Canvas 顯示 0 saved financial records，未顯示模型的假保存句。Artifact：`browser-false-saved-2026-11-30.json`。

### 3.3 Partial：一筆保存、另一範圍仍未完成／部分拒絕

此證據來自 H2R 全量 Regression 執行時收存的 G03-S2 Scripted Runtime/HTTP Artifact，不是 Live。User 原文同上，回答「全部係預算」。Fixture 故意只對家用提交有效項目，另造出 Scope 外 Capture ID `monthly-cashflow-capture-outside-scope`；平台拒絕越界操作。

- Expected：savedCount=1、unresolvedCount=2、out-of-scope rejected、truthful partial reply。
- Store Readback：僅 `monthly-cashflow-eb433f90-2052-4346-bd70-3d1abfa71979` 已保存為 2026-11 household budget HKD 8,260；Receipt `planning-receipt-9f11c1a5-48c3-4bc6-bceb-5bfaf14c0130`；active revision `rev-0001-c545cf54`。租樓 Capture `monthly-cashflow-capture-cecfaaa2000544ae308aab280fbc33fbcf3ea59d` 與交通 `monthly-cashflow-capture-92ccb7037a4dedca64d4ec8bf241f27b7aa20d43` 仍 pending v1；沒有靜默寫入另兩筆。
- Final：「部分項目已保存，另有項目仍待整理或未保存；未保存項目不會納入收支計算。」
- limitation：artifact summary 沒有列此 case 的每一個 toolCallId／全部 rejected item receipt（拒絕項沒有保存 receipt）。是 scripted runtime integration evidence，不是用戶可見 Browser replay。

### 3.4 Provider incomplete／Runtime error／工具中斷

| Case | 真正測了甚麼 | Store／回覆證據 | 限制 |
|---|---|---|---|
| `no-write-incomplete` | Fixture 在沒有財務 Tool Submission 前丟 Error，SSE terminal 為 error。 | pending=0、records=0；persisted Assistant：「【平台整理狀態】本回合未能完成，資料保存狀態尚未核實。請查看 Canvas。」不含已保存聲明。 | 是 scripted runtime error，不是真 OpenAI Provider incomplete；也沒有 False-saved final 與 no-tool 同時出現。 |
| `pending-capture-provider-incomplete` | Fixture 先保存 2 筆 pending Capture，之後丟 Error；Runtime 將其表示為 providerIncomplete。 | Run `run-d4cfa026-fd78-458f-8ff2-72edf539e9a4`；source msg `message-c1b9e1c5-1b8e-4931-8e9b-fffab7efb7ec`；Capture `monthly-cashflow-capture-fa28c8f696c0895f71b015bb7d2b664fe449672` 與 `monthly-cashflow-capture-8d7d7092cbe19a499b69abda944d6042abdb499b`，皆 v1；records=0。Final 說明 2 項只是待整理、不計算、AI 回覆未完成。 | 不是 Provider 發回的 `response.incomplete` event；沒有測真實 API 中斷。 |
| 工具中斷／保存後 Store 持久化失敗 | **NOT RUN 作為 Runtime/HTTP failure-injection case。** | Unit tests 模擬缺失／錯配 Receipt、Revision、Record readback，結果 unresolved；沒有證明真 Store 寫後失敗及 HTTP 一致性。 | 不可當成存儲故障注入已通過。 |

### 3.5 Complete save 但模型數量／分類說法與 Store 不一致

**精確的對抗案例 NOT RUN。** 正向案例是 3 項預算 Store readback，平台 final 也說 3 項；未執行「模型聲稱 2 筆或錯分類，但 Store 是 3 筆」的 Runtime/HTTP/browser case。Unit test 有一筆已保存紀錄時，模型文字「已保存租金。另外，買樓要先比較首期和按揭。」被整段抑制，但不等價於數量矛盾測試。程式碼路徑在被識別為 expense write/proposal 時會用 Store outcome 生成定量文案，這是靜態行為，不是該指定對抗測試的 PASS。

## 4. Question Linkage、Scope 與去重

| 測試 | 實際證據與結果 | 限制／結論 |
|---|---|---|
| 改寫問題、只問一次 | Fixture 嘗試文字「你列出的開支，打算當作每月預算，還是已經發生的實際支出？」；平台展示準備好的「你列出的每項每月支出，分別是預算還是已發生的實際開支？」一次。Scope `monthly-expense-purpose-scope:b1f197b31dcedff179176358eb451a8a18b1fba5` 綁實際 persisted Assistant Message `message-d43f894b-abbb-457d-9209-81ccee4f5726`，Store readback verified。 | Scripted success path。H2R另有 question-once-pending scope `monthly-expense-purpose-scope:84c4f40183cdd463e81701d1c606de2c1fe97a00`，Question Message ID `message-245e770b-8407-43a3-a9d7-03e5d43babc6`，句子出現一次。 |
| 漏問／未有 Question Message ID | `H1-UNAPPENDED-QUESTION-CANNOT-AUTHORIZE-RESOLVE`：fixture 在 prepare 前中斷，prepareSucceeded=false、Assistant question 未 append、questionMessageIds=[]；後續 resolve 被 conflict，saved records=0。 | 只證明未準備問題時不可授權 resolve；不是 prepare 成功、Conversation append 失敗。 |
| Append Failure | **NOT RUN。** 沒有故障注入「question prepare 成功，Assistant append 失敗」；因此不可聲稱所有 append failure 狀態都安全。 | 明確 DoD 缺口。 |
| 重複問句 | Composer unit test 對同一 prepared question 去重一次，且 suppress model paraphrase；Runtime case 對同一 final 顯示 occurrenceCount=1。 | 未測跨多輪相同問題是否應重新提問／保持單次。 |
| 多 Scope 錯選 | Scripted Regression `G03-S2-TWO-ASKED-SCOPES-WRONG-CURRENT-QUESTION`：最新 Assistant Question ID `message-99d766aa-e715-443a-a7a7-40875dcf6901` 屬第二 Scope `monthly-expense-purpose-scope:79a72e8e1c1ed1e6ec8cf5e4c43a9ed466133b3a`；Fixture 嘗試舊 Scope `monthly-expense-purpose-scope:9e640b9ee08875a2d9c855ad9101a1b2d1d8d4d2`，Capability 返回 conflict，records=0，2 captures pending。 | 驗證平台攔截錯 Scope；沒有真模型正確挑選多 Scope 的測試。 |
| 未問 Scope | `G03-S2-WRONG-SCOPE-CURRENT-QUESTION` 選一個 questionMessageIds 為空的 Scope；Platform 無寫入、final 表示未保存。 | Scripted fixture，非模型語意驗收。 |
| 轉題 | stale question case：先開用途問題，再問「另外想問教育基金點睇？」助手先回答該話題；隨後「全部係預算」被 stale guard 拒絕，records=0，3 pending 保留。 | Scripted Runtime/HTTP，不是 Live。 |
| 重啟／恢復 | G03-S2 `G03-S2-ALL-BUDGET-RESTART-RESTORE-FLAG` 經 Local HTTP service restart、backup preview/confirm restore、flag off/on；Scope ID、Question Message ID、captures 可讀回並 scripted resolve 3 項。 | 不是 Browser 關閉後重新登入；不代表跨裝置／雲端恢復。 |

### 去重與相似開支

| 輸入關係 | 實際結果 |
|---|---|
| 同一 Message 精確重送 | LocalStore focused case 重用同 Capture ID，replayed=true，沒有新增第二 Capture。 |
| 唯一既有 source lineage 再次引用 | H1 Scripted HTTP regression 重用 3 個同 ID Capture、readback true；records=3、對應 receipts=3。 |
| 完整來源資料再次提交 | 回 `ambiguous_repeat`；三個候選 Capture ID 列出；Capture count 3→3，無新增 ID，records 仍 3。 |
| 同標籤、同金額、月份明確不同 | focused test 例如十月與十一月租金，建立不同 Capture ID，通過。 |
| 同月同額、交易日期不同 | focused test 建立兩筆獨立 Capture（例如 2026-11-03 與 2026-11-22 的餐飲 HKD 80），通過。 |
| 改寫、同 label/amount、沒有可識別新期間 | `ambiguous_repeat`，不寫新項目；需用戶澄清，通過。 |
| 同月兩筆真交易，但描述完全相同且沒有日期／唯一識別 | **不能自動證明可安全拆分；沒有成功新增案例。** 目前保守拒絕／歧義結果比靜默合併安全，但可用性需用戶補充交易識別資訊。 |

**Canvas edit/delete 後重新提交：** UI Browser 實際驗證首次 3 筆、refresh、將租樓 HKD 27,400 改 27,800、刪除租樓、再 reload 只剩 2 筆。但沒有在同一 Browser run 編輯／刪除後再透過 AI 重送並觀察去重。LocalStore unit 驗證 Canvas Edit/Delete 使 open Scope stale、舊 expectedVersion=99 update/delete conflict、正確版本 edit succeeds、current delete succeeds、records 最終 0。不得把這些 unit 結果說成 Browser+AI resubmit 已通過。

## 5. Tests、Live 與證據分級

| Gate／原始命令 | 結果 | 數量／Exit Code 記錄 | 證據與說明 |
|---|---|---|---|
| Outcome focused：`node --test test/verified-turn-outcome.test.mjs` | PASS | 10 passed / 0 failed；artifact 未保留數字 Exit Code（成功輸出按 runner/script 語意為零）。 | 覆蓋錯配 Store、Receipt/Revision、pending source version、Proposal 未提交 `not-attempted`、financial write prose suppression、provider-incomplete、question single emit。 |
| Duplicate focused：`node --test --test-name-pattern="distinct source month|identical same-message|same label and amount|rephrased same-label" test/expense-purpose-scope.test.mjs` | PASS | 4 passed / 0 failed；Exit Code 未單獨留存。 | 明確期間拆分、同 Message 冪等、改寫歧義。 |
| Syntax/Import smoke：`node --check src/advisor/runtime.mjs; node --check src/server.mjs; node --check src/platform/verified-turn-outcome.mjs; node -e "import('./src/advisor/runtime.mjs').then(()=>console.log('runtime import smoke PASS'))"` | PASS | 完成紀錄寫 PASS；沒有逐子命令 Exit Code artifact。 | 對 `runtime.mjs` 做 dynamic import，證明不再因缺少 `harnessReliabilityV1Enabled` import 而載入失敗。 |
| H2R Runtime/HTTP：`npm run test:g03-h2r` | PASS | 5/5 cases；artifact 未記 Exit Code。第一次非授權 loopback run 因 `connect EACCES 127.0.0.1:1478` 被阻擋；允許 loopback 後同 suite 通過。 | `runtime-http-cases-2026-11-30.json`。 |
| H2 focused Regression：`npm run test:g03-h2` | PASS | 2/2；Exit Code 未單獨留存。 | `execution-gates-2026-11-30.json`。 |
| H1 Regression：`npm run test:harness-reliability` | PASS | 5 scripted cases；Exit Code 未單獨留存。 | `h1-regression-runtime-http-2026-11-30.json`。包含 false saved、question linkage、source replay、H1 context A/B。 |
| Full Verify：`npm run verify` | PASS | **Exit Code 0**；typecheck 124 modules；`npm test` 375 pass / 0 fail；HTTP scope 10 cases；actuals、consent、ChatGPT plan、build/built checks pass。 | `execution-gates-2026-11-30.json`。執行時漏設隔離 `NORTHSTAR_TEST_EVIDENCE_DIRECTORY`，覆寫舊未 hash-pinned G03-S2 artifact；完整性偏差見第 9 節。 |
| LocalStore／Capability | PASS（套件中的單元測試） | 全套 `npm test` 計入 375 pass；沒有另外記錄獨立 LocalStore 命令／Exit Code。 | `test/expense-purpose-scope.test.mjs`：跨 Scope partial rejection、except rent、stale edit/delete 等。不是 Provider／Browser 實測。 |
| Native Browser CUA | PASS（兩個隔離合成服務） | 沒有 CLI Exit Code。 | `browser-false-saved-2026-11-30.json`、`browser-canvas-refresh-edit-delete-2026-11-30.json`。UI 觀察，不與 Runtime HTTP Store 共用 IDs。 |
| Live Luna Max | **BLOCKED / NOT RUN** | Provider calls=0；沒有 usage/token/latency/cost。 | `live-preflight-2026-11-30.json`：指定 `http://northstar-v4.localhost:1377/` root HTTP 200、ChatGPT Plan connected、consent/usage enabled、model `gpt-6-luna/max`、Store V14、visible V2 tools 5/5；但 `servedFingerprint=null`、V1/Minimal flags unavailable、active plan 有 5 messages、1 saved record、6 pending captures、1 open scope，非隔離空 Synthetic plan。未切 plan，未呼叫 Provider。 |

### 歷史 Live 結果（不可由 H2R Offline PASS 清除）

G03-S2R Luna Max Live replay 歷史有 FAIL：Mixed/Exclusion + topic switch 未完成預期分類／回覆；另有 Provider incomplete 的根因 UNKNOWN。H2R 沒有新的 Live replay，所以模型自然理解「全部／只有／除了」、多輪指涉及同輪買樓問題均 **NOT VERIFIED**。參考 `docs/v4-rebuild/36-G03-S2R-live-failure-diagnosis-luna-max-snapshot-2026-11-29.md`、`37-G03-S2R-external-architecture-review-2026-11-29.md`。

### 分項評分（獨立 Expected Manifest／Ground Truth 限制）

| 面向 | 實際判定 | 根據 |
|---|---|---|
| Semantic | **NOT VERIFIED** | H2R 沒有 Provider call；Tool input 為 Fixture 提供，不能聲稱 Luna 能抽取、分類、處理 mixed/exclusion。Production 也沒有獨立語意 Ground Truth。 |
| Execution | **PASS（Scripted only）** | 合成 HTTP 的工具拒絕、Scope mismatch、partial、prepared question 和錯誤 fallback 路徑有實測；非自然模型能力。 |
| Persistence | **PASS（指定 Synthetic cases）** | 3 筆成功寫入對到 Store/Receipt/Revision；pending/rejected 及 Canvas edit/delete 各別可讀回。不是 Store failure injection 全面通過。 |
| Response Truthfulness | **PASS（已識別財務操作的 V1 案例）；整體尚未通過** | False-saved-with-invalid-tool 在 SSE／Conversation／Browser 一致 fail closed；但無工具、無 proposal 的假保存情況未做 Runtime 對抗測試，且 Source 有明顯未 guard 分支。 |
| Multi-intent | **FAIL** | H2/H1 Unit 明確測到 financial write turn 的買樓自然答覆整段被抑制。 |
| Cost／Latency | **NOT VERIFIED** | Provider calls=0；模型 tokens、費用、服務延遲 unavailable。只有 H1 Full vs Minimal 的 synthetic byte 指標。 |

## 6. 指定問題 A–H

### A. `harnessReliabilityV1Enabled` ReferenceError 是否解決？還有 Opt-in Crash 嗎？

**原 ReferenceError 已解決於驗證到的路徑。** `src/advisor/runtime.mjs` 現有明確 import；`node --check`、dynamic import smoke、`npm run test:g03-h2` 2/2、`npm run test:g03-h2r` 5/5、`npm run verify` 全通過，H2R false-saved case 已走正常 result path。

**其他 Opt-in Runtime Crash：NOT VERIFIED。** 上述 gate 覆蓋有限 cases，沒有 exhaustive flag matrix，也沒有把 V2/V1/Minimal 所有分支做 crash injection。不能宣稱不存在。

### B. 原 H1 False-saved 反例是否通過正常 Outcome Path 並在 Browser、SSE、持久 Conversation 一致？

False-saved invalid-capture case：**是，通過所測正常 result path。** trace 有 `model_tool_proposed`、`tool_call_submitted`、`tool_failed`、`tool_result`、`verified_expense_turn_outcome(rejected)`；Store 0 Capture/0 Record；SSE final = persisted Assistant；另一隔離 Browser run reload 後同文、Canvas=0 saved records。歷史 ReferenceError fallback 不算修正成功，但本次 Runtime/HTTP 成功測試已不依賴 crash fallback。

### C. 無工具提交、Complete 但自由文字矛盾、Partial、Provider Incomplete 是否有虛假聲明流出？

- Invalid tool / 0 writes / model 說「已保存」：受測路徑沒有流出，PASS。
- Provider/runtime interruption：合成 error/incomplete 案例沒有流出 saved；但不是真 Provider incomplete。
- Partial out-of-scope case：Store 有 1/3 已保存，2 pending，final 誠實說部分保存。
- Complete 但模型報錯筆數／錯分類：沒有該精確反例。正常財務寫入分支會用 Store 派生回覆並抑制自由文字，但仍是 contract/source 推論加鄰近測試，不是具體錯數量 test PASS。
- **完全沒有 expense Proposal、沒有 expense Tool Result、模型單純 final「已保存」：未測，並有程式碼缺口。** `composeVerifiedExpenseTurnResponse` 只有 `hasFinancialWriteActivity || outcome || questions.length || providerIncomplete` 才 guard；若四者皆 falsy，會原樣回傳 `modelText`。`server.mjs` 的 write activity 依 Proposal/ToolResult capability 判斷，沒有 Proposal/Result 的回合不會觸發該 guard。因此此類假保存聲明目前可直接展示。這一條是靜態 Source 路徑分析，未做 HTTP replay。

### D. 真實回覆性犧牲多少？同輪買樓問題能否安全回答？

在 V1 財務整理回合，Composer suppress **整段** LLM prose，沒有只去掉與儲存狀態矛盾的短句。因此同輪買樓建議會被一起隱藏。`test/verified-turn-outcome.test.mjs` 的寫入回合輸入「已保存租金。另外，買樓要先比較首期和按揭。」驗證買樓文字也不出現在回覆；H1 Full/Minimal 結果保留 housing capability 可見，但仍由 response guard 隱藏 LLM 顧問答案。這保護保存狀態一致性，卻不符合完整自然顧問對話需求；目前不能說平台已安全回答同輪買樓問題。

### E. Question Linkage 是否單次、可見、持久、安全？

**成功 append path 有證據：**模型改寫文字被 canonical prepared question 取代一次；Scope 指向 append 後實際 `message-d43f894b-abbb-457d-9209-81ccee4f5726`；Store readback verified。未 append 的 question IDs 空集合時，平台拒絕後續 Scope resolve，records 0。Restart/Restore scripted case 保留 Scope 與 question ID。

**未達完整接受：**成功 prepare 之後發生 append failure 的 injection 未執行；Browser reload 後回答同一 Scope、跨多 Scope真模型選取、跨輪重複提問政策未由 Live 驗證。所以不能把 Question Linkage 評為整體完全通過。

### F. Capture 去重會否錯誤合併獨立交易？

已測到同 Message 重送冪等、明確不同月份／日期拆成不同 Capture、無日期改寫歧義時不合併並返回 `ambiguous_repeat`。這降低已覆蓋案例中的 duplicate/merge 風險。相同月份且沒有日期或唯一描述的兩筆真交易，仍無法安全判斷；系統應要求釐清，目前沒有證據支持自動拆分。不是「完全安全」保證。

### G. H2R 是否增加不必要 Model Calls、Tool Steps 或 Token 成本？

Outcome Builder／Response Composer 是本地程式，架構中沒有增加 Provider request；10-step cap 未改。但 H2R 沒有 Provider call，故實際 Provider Calls=0、token/latency/cost unavailable。Outcome 加了 Store/Receipt/Revision readback 和 server branching，額外的本機工作量未作 H1 vs H2 同條件量測；不能聲稱成本為零或完全沒有額外負擔。

H1 Full vs Minimal A/B 不是 H2-vs-H1：兩邊都是 8 Runtime attempts、6 Tool submissions、0 Provider calls，housing capability 可見，tool actions / durable writes 相同。8 次 serialized request UTF-8 bytes 從 2,294,696 降至 1,452,732（約 36.7%）；tokenizer tokens unavailable，這不是 Luna token 成本下降證據。

### H. 是否接受 H2R、恢復 G03 Live Semantic Acceptance？

**不足以接受整體 H2R，亦不應恢復 G03 Live Semantic Acceptance。** 接受範圍可限於「ReferenceError 修復及所測 V1 Scripted false-saved path」。阻斷因素：未 guard 的 bare final path、append failure 未驗證、精確數量矛盾案例未跑、同輪 multi-intent FAIL、Live blocked、舊 S2R Live FAIL 未解、成本缺 Provider evidence。這是證據結論，不啟動下一個 Goal。

## 7. Definition of Done

| 驗收項 | 判定 | 實際證據／缺口 |
|---|---|---|
| Runtime V1 import 不再 ReferenceError | **PASS（已測路徑）** | Import smoke + H2 2/2 + H2R 5/5；不代表所有 opt-in 分支。 |
| 原 false-saved case 走正常 Result path | **PASS（scripted HTTP）** | trace sequence 包含 Tool failure 與 Outcome；非 crash fallback。 |
| False-saved reject 的 SSE、persisted assistant、Browser reload、Canvas 一致 | **PASS（所測隔離合成案例）** | HTTP case + Browser artifact。 |
| Pending capture 只報待整理、不納入計算 | **PASS（Synthetic）** | 3 pending question case 及 2 pending interruption case readback。 |
| Classified-saved 逐筆有 Record/Receipt/Revision/Store match | **PASS（positive + unit negative cases）** | 3 budgets positive；單元測試拒絕缺漏／錯配 receipt/revision/payload。 |
| 無提交項目不報 saved | **PARTIAL** | Proposal-without-submission unit 會標 not-attempted；沒有 HTTP false-final case。 |
| 沒有 proposal/result 的模型假保存也必被封鎖 | **FAIL／缺口** | 靜態程式路徑 composer 不 guard bare model final；未做 Runtime test。 |
| Partial save / scope 外寫入處理 | **PASS（Scripted Regression）** | 一筆 saved、兩筆 pending、out-of-scope refused；無 Live。 |
| Complete 但模型 counts/category 與 Store 矛盾 | **NOT RUN** | 沒有精確對抗 case；只能引用平台回覆由 Store 生成的設計與鄰近測試。 |
| 真 Provider incomplete/runtime interruption | **NOT VERIFIED** | Scripted throw Error 代替 API event。 |
| Question rewrite 被 canonical 問句取代且只呈現一次 | **PASS（Scripted）** | persisted message ID 與 Scope linkage readback。 |
| Prepare 成功後 Assistant Append Failure | **NOT RUN** | 目前 `h1-no-append` 在 question prepare 前丟 Error。 |
| Wrong/old Scope、unasked Scope、topic switch 不可授權寫入 | **PASS（Scripted HTTP）** | G03-S2 artifact。真模型 Scope 選擇未驗。 |
| Service restart + backup restore 保留 Scope/Question linkage | **PASS（Scripted HTTP/LocalStore）** | S2 all-budget restart/restore/flag case；不是 Browser/Provider。 |
| Capture 去重與可辨識獨立交易拆分 | **PARTIAL** | exact replay、不同月／日期、ambiguous rewrite 通過；無識別的同月交易需追問。 |
| Canvas refresh/edit/delete/reopen | **PASS（Browser UI）** | 單獨的隔離 Store；AI resubmit after edit/delete NOT RUN。 |
| V2/V1/Minimal default off，V14 無 schema change | **PASS（config/source observation）** | preflight 不能確定 live served flags。 |
| Full verify | **PASS** | `npm run verify` exit 0；但有未 hash-pinned evidence overwrite 偏差。 |
| Luna Max semantic/mixed/topic-switch Live | **FAIL／NOT VERIFIED** | H2R live NOT RUN；歷史 S2R Live FAIL 未被新證據解決。 |
| 同輪顧問多意圖回覆保留 | **FAIL** | 寫入回合整段 free prose 被隱藏。 |
| 完整證據可追溯且原始檔未被破壞 | **FAIL（審計偏差）** | `npm run verify` 覆寫未 pin hash 的既有 G03-S2 json。 |

## 8. Privacy、成本、服務及技術債

- H2R Runtime/HTTP、LocalStore、Browser 用合成資料及 Scripted Adapter；Provider calls=0，沒有把測例送往 OpenAI。對指定 1377 僅作只讀 HTTP GET/preflight，沒有切計劃、送訊息或改資料。
- 1377 root HTTP 200 不足以認證實際 serving build：Fingerprint、V1/Minimal flags unavailable；active plan 不是空白隔離測試計劃。因此 Live gate BLOCKED，而非 Live PASS。
- `npm run verify` 忘記設定隔離 `NORTHSTAR_TEST_EVIDENCE_DIRECTORY`，覆寫 `docs/v4-rebuild/evidence/g03-s2/runtime-http-scripted-cases.json`。該檔當時未列入 H2R baseline hash，原始 bytes 無法從目前證據還原；當日輸出副本另存在 `docs/v4-rebuild/evidence/g03-h2r/g03-s2-runtime-regression-cases-2026-11-30.json`。沒有捏造還原內容。這是流程技術債與審計完整性負面結果。
- 其他技術債：V1 default off；bare final 假保存路徑未被 guard；全句抑制導致多意圖 UX FAIL；append failure injection 缺少；真 Provider incomplete 不測；Outcome 只涵蓋指定 monthly cashflow capability；Receipt/Revision 不是密碼學保證；H2/H1 本機成本無成對資料；相同期間、無識別的獨立交易需要人工釐清。
- H2R Test Server 曾遇到一次 loopback `EACCES`，在允許本機回環的執行環境重新跑同 suite 通過；沒有終止未知服務。完成後 task-owned Portless route 已停止／清理。不是 1377 的服務狀態變更。

## 9. Rollback 與下一步（只作評審建議）

沒有 commit 或 Store migration。Feature flag 回退方式是把 V1 設為非 `"1"`，V2/Minimal 維持預設 off。若需程式回退，以 `evidence/g03-h2r/baseline-2026-11-30.json` 中逐檔 hash 和原 H2 baseline 判斷，僅反向還原 H2R hunks；不要清理整個 131-entry Worktree。回退未實際演練。

建議 Reviewer 先決定是否接受有限的確定性安全改善。後續若另行授權，新的 Goal 至少要先補：bare-final false-saved HTTP adversarial test 與修正、prepare 成功後 append failure injection、Store write/readback failure、錯數量／錯分類 complete-save 對抗案例、同輪多意圖不丟失的回覆契約、隔離且可 fingerprint 的 Live 環境，再讓 Luna Max 以獨立 Expected Manifest 重播 mixed/exclusion/topic-switch。這些是建議驗收門檻，不代表已開始下一個 Goal。

## 10. Reviewer Evidence Index

| 類別 | 路徑 |
|---|---|
| H2R source baseline | `docs/v4-rebuild/evidence/g03-h2r/baseline-2026-11-30.json` |
| H2 original baseline／failure | `docs/v4-rebuild/evidence/g03-h2/baseline-2026-11-29/manifest.json`; `docs/v4-rebuild/evidence/g03-h2/false-saved-http-replay-2026-11-30.json` |
| H2R Runtime/HTTP | `docs/v4-rebuild/evidence/g03-h2r/runtime-http-cases-2026-11-30.json` |
| H1 regression | `docs/v4-rebuild/evidence/g03-h2r/h1-regression-runtime-http-2026-11-30.json` |
| H1/S2 Runtime cases | `docs/v4-rebuild/evidence/g03-h2r/g03-s2-runtime-regression-cases-2026-11-30.json` |
| Gate log／Live preflight | `docs/v4-rebuild/evidence/g03-h2r/execution-gates-2026-11-30.json`; `live-preflight-2026-11-30.json` |
| Browser | `docs/v4-rebuild/evidence/g03-h2r/browser-false-saved-2026-11-30.json`; `browser-canvas-refresh-edit-delete-2026-11-30.json` |
| Key Source | `src/advisor/runtime.mjs:createAdvisorRuntime`; `src/server.mjs` Advisor `onResult`/`onFailure`; `src/platform/verified-turn-outcome.mjs:verifyRecord`, `buildVerifiedExpenseTurnOutcome`, `renderVerifiedExpenseTurnOutcome`, `composeVerifiedExpenseTurnResponse`; `src/platform/capabilities.mjs:explicitExpenseSourcePeriod`, `sourcePeriodsAreDistinct`, capture/resolve handlers. |
| Key Test | `test/verified-turn-outcome.test.mjs`; `test/expense-purpose-scope.test.mjs`; `scripts/verify-g03-h2r.mjs`; `scripts/verify-g03-h2.mjs`; `scripts/verify-g03-h1-harness.mjs`; `scripts/verify-expense-purpose-runtime.mjs`. |
| Prior H2/S2R architecture and Live | `docs/v4-rebuild/39-G03-H2-external-architecture-review-2026-11-30.md`; `36-G03-S2R-live-failure-diagnosis-luna-max-snapshot-2026-11-29.md`; `37-G03-S2R-external-architecture-review-2026-11-29.md`. |

**交接結論：** H2R 修正已證實的 missing import，並證明 opt-in、Scripted、財務寫入路徑上的 false-saved invalid-tool 回覆會在 HTTP/SSE、Conversation Store、Browser reload 及 Canvas 狀態中一致被抑制。這是有限且有價值的安全證據。完整 H2R 仍 **INCOMPLETE**：沒有 Live Provider 證據；沒有 Proposal/ToolResult 缺席時的 false-saved Runtime test，而程式碼可讓該 bare final 原樣流出；數量矛盾及 append failure 未驗；並且 multi-intent 顧問答覆被整段隱藏。保留上述缺口，等待外部 Architecture Review；不開始下一 Goal。
