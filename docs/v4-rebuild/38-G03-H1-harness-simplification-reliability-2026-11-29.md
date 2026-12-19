# North Star V4 — G03-H1 Harness Simplification & Reliability

**Snapshot 日期：** 2026-11-29（Asia/Hong_Kong）  
**Goal：** G03-H1 — Harness Simplification & Reliability  
**技術完成狀態：** **PARTIALLY VERIFIED；Live 語意驗收 NOT VERIFIED；其中一項回覆可靠性反例 FAIL**  
**結案處理：** 停止本次工作，交外部 Architecture Review；沒有開始 G03-S3 或 G04。

本報告區分 **歷史 Live**、**本次 H1 Synthetic/Scripted Runtime/HTTP**、**Backend**、**Browser**、**推論** 和 **NOT VERIFIED**。Scripted Adapter 提供的工具參數不視為 Luna 自行理解或選擇；沒有 Provider call 的 byte 數不轉稱 token 或費用。結論只代表本報告列出的 evidence。

## 1. Development Snapshot

### Goal、Commit、Baseline 與 Worktree

| 項目 | 實際狀態 |
|---|---|
| Goal 原意 | 檢驗 G03 Live mixed/exclusion 失敗是否與工具面、Context 重送和流程複雜度有關；先建基線，再做最小、可切換的可靠性修補，不重建 Agent。 |
| Git branch / HEAD | `main` / `8047f2f016800dc1f62c06da82411a93e94ca6b7`；起始與目前 HEAD 相同，沒有 commit。 |
| H1 起始可還原基準 | `docs/v4-rebuild/evidence/g03-h1/baseline-2026-11-29/manifest.json`；27 個選定程式、測試及設定檔，SHA-256 `C0D53F426652FED61926E9EE305873EF26FA376FB8AA71F002D43E715F89F9FA`。Baseline 不包括 credentials、Local Store、計劃資料或真實家庭資料。 |
| 起始 worktree | 已有大量 G01–G03 dirty WIP。前一份 S2R handoff 記錄 118 個 status entries；H1 另保存上列 27 檔案逐檔 hash，不曾清理或重置工作樹。 |
| 本報告撰寫前 worktree | `git status --porcelain=v1` 為 122 entries：0 staged、72 tracked unstaged、50 untracked status entries。Status entries 會折疊 untracked directories，不能當成 untracked file 總數。這些包含 H1 以外既有 dirty WIP。 |
| Git 操作 | 沒有 commit、push、reset 或 clean。這次只新增本報告，沒有改程式。 |
| Store / 核心相容性 | Store schema 維持 V14；Expense Purpose Scope V2 仍只接受精確值 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1`；10-tool-step cap 未更改。 |

H1 Baseline 是開始前選定檔案的快照，不是整個 dirty worktree 的 Git commit。回退應依 H1 manifest 比對及還原 H1 hunks；不可對整棵工作樹執行 `git reset` 或 `git clean`。

**H1 之後的目前 Repository 狀態（2026-11-29 外部評審交接核對）：** HEAD 仍為 `8047f2f016800dc1f62c06da82411a93e94ca6b7`；目前 `git status --porcelain=v1` 有 125 個 status entries。H1 當時報告記錄的 122 entries 是 H1 時點快照，不代表此刻工作樹。H1 後已有 G03-H2 未完成 dirty WIP：相對 `evidence/g03-h2/baseline-2026-11-29/manifest.json`，已選檔案中 `package.json`、`src/server.mjs`、`src/advisor/runtime.mjs`、`src/platform/capabilities.mjs`、`test/expense-purpose-scope.test.mjs`、`scripts/verify-g03-h1-harness.mjs` 的 hash 已變；另有 `src/platform/verified-turn-outcome.mjs` 及 `scripts/verify-g03-h2.mjs` 新增。H1 報告檔本身亦因本次更正驗收證據標示而與 H2 baseline 內快照不同。以上 H2 WIP **不屬於本報告的 H1 程式改動，也未在本報告中驗收**。本次只核對／修正文檔，沒有修改程式。

### G03-H1 改動與之前保留的 Dirty WIP

以下 10 個已存在檔案相對 H1 選定 baseline 有改動；這些 H1 hunks 與早前已在 dirty tree 的內容有分開的 baseline 可比對：

- `package.json`
- `src/advisor/runtime.mjs`
- `src/advisor/local-model.mjs`
- `src/advisor/chatgpt-plan.mjs`
- `src/platform/capabilities.mjs`
- `src/platform/tool-directory.mjs`
- `src/server.mjs`
- `test/tool-contract-propagation.test.mjs`
- `test-support/scripted-expense-purpose-model.mjs`
- `scripts/verify-expense-purpose-runtime.mjs`

H1 新增程式／測試檔：

- `src/platform/harness-reliability-feature.mjs`
- `test/harness-reliability.test.mjs`
- `scripts/verify-g03-h1-harness.mjs`

H1 evidence 位於 `docs/v4-rebuild/evidence/g03-h1/`。其他已修改文件、schemas、UI、G01/G02/G03 prior reports、Live traces 及工具工作均是 H1 前已有的 dirty WIP，不能算成本 Goal 的程式修改。H1 沒有新增金融 Schema、Financial Tool、Model、Agent 或詞語分類器。

### 最新架構與模組責任

```mermaid
flowchart LR
  U[用戶原文／跨輪對話] --> UI[Chat UI]
  UI --> API[Local HTTP API / Run Registry]
  API --> RT[Advisor Runtime<br/>phase、tool loop、10-step cap]
  RT -->|模型可見的當前 tools + directory| AD[Model Adapter]
  AD -->|本次 H1: scripted adapter<br/>Live adapter: ChatGPT Plan, 未連通| RT
  RT -->|模型 tool submission<br/>或既有 forced continuation| CAP[Platform Capabilities]
  RT --> OBS[Prompt byte metrics / G01 Trace]
  CAP -->|pending source capture| SCOPE[Expense Purpose Scope V2<br/>exact opt-in]
  CAP --> STORE[Local Store V14]
  SCOPE --> STORE
  STORE -->|readback / revisions / receipts| CAP
  CAP --> RT
  STORE --> CAN[Canvas / API state]
  UI --> CAN
  OBS --> EVAL[G02 reconciliation / test evaluator]
  EVAL -. expected manifest 只在測試 .-> TEST[Offline / Scripted evidence]
```

**Model / harness：** 真正的 Advisor Model 應負責理解來源、預算/實際、日期、類別、mixed intent、scope 指涉和同輪新問題；Harness 負責模型呼叫、當前 phase、可用工具、forced continuation、step cap 和記錄。H1 沒有改變 10 步限制或把語意選擇搬去平台。

**Platform / Store / Canvas：** Platform 校驗 source、plan/conversation、capture lineage、Scope、版本和授權；持久狀態以 Tool Result 加 Store readback 為準。Financial records 仍交既有 deterministic domain logic。Canvas 顯示 Local Store 的狀態；UI 不能代替 Live semantic Ground Truth。

### 主要程式差異（Before → After）

| 檔案／主要 Function | Before → After | 架構影響與限制 |
|---|---|---|
| `src/platform/harness-reliability-feature.mjs`：`harnessReliabilityV1Enabled`、`harnessMinimalContextEnabled` | 無 H1 flags → 新增兩個精確 opt-in：只有字串 `"1"` 才啟用。 | 預設 off，便於逐項 rollback；`"true"` 不會啟動。 |
| `src/advisor/runtime.mjs`：模型 call 建立、`toolDirectoryForModel` 路徑、`onPromptMetrics` | 一直序列化完整 tool directory → minimal flag 開啟時只傳當前可用/required follow-up tools 的 directory entries；Tool Schema/可用 tools 原本已按當前 active tools 篩選，故 H1 沒縮減同輪有效 tool schemas。新增每次 model call 的 context byte trace。 | 只改模型可見目錄描述量，不移除買樓工具、不改授權或 resolver；forced phase 仍由現有 Runtime 決定。 |
| `src/advisor/local-model.mjs`：`measurePromptContext`、`createLocalChatModel.complete` | 沒有分項 prompt context 量測 → 計算 UTF-8 bytes：system/history/current user/plan memory/tool result/tool directory/tool schemas/serialized request。 | 只留計量，不留原文；provider tokenizer tokens 明確 unavailable。 |
| `src/advisor/chatgpt-plan.mjs`：`complete` | 沒有同一套 request context byte callback → 以同一 helper 回報 prompt metrics。 | Adapter 儀表化；沒有因此增加 call，也沒有真 Live 呼叫證據。 |
| `src/platform/capabilities.mjs`：`cashflow.capture_pending_expenses` | 新 conversation 中重送相同支出可產生新 capture IDs → H1 V1 下，只在相同 plan/conversation 內按 label、currency、amount、exact sourceExcerpt 與唯一 source-message lineage 核對；明確「沿用先前項目」且可唯一追到原文才重用 capture IDs；歧義時回 `ambiguous_repeat` 並不寫入。 | 這是精確來源 lineage/安全合併規則，不是預算/實際語意分類。新措辭或合法的相同交易可能被暫停等澄清。 |
| `src/platform/tool-directory.mjs`：pending capture / Scope 指示 | 沒有跨輪 lineage 說明 → 指示後續先讀 pending list、重述時沿用既有 IDs；相同原文在新回合含糊時不新增。 | 只改 Model instructions；不是實際模型理解的證據。 |
| `src/server.mjs`：成功 prepare 後的 assistant message append/link | Question link 依逐字 substring → 在成功 prepare 後由 server 將 Scope IDs 結構化連到實際 append 並經 Store readback 的 assistant message；準備失敗或沒有 append 就沒有 question ID。V1 下 terminal result text 同步為實際已 append 的文字。 | 從文字猜測改為結構關聯。若模型已自行改寫，平台會把 exact prepared question 附加在改寫之後，存在重複提問。 |
| `scripts/verify-g03-h1-harness.mjs`、`test-support/scripted-expense-purpose-model.mjs`、`test/harness-reliability.test.mjs` | 無 H1 對照/反例 runner → 新增 Scripted Runtime/HTTP A/B、來源重送、未發問、問句改寫、false-saved 反例、flags/metrics privacy tests。 | 所有 Model Proposal 由 scripted fixture 產生，不計入 Live semantic ability。 |
| `package.json`、`scripts/verify-expense-purpose-runtime.mjs`、`test/tool-contract-propagation.test.mjs` | 無 H1 focused gate/evidence override → 增加 H1 verifier、expense regression runner、測試引用與可指定 evidence directory。 | 沒有改 Store schema。 |

模型來源檔仍設定預設 `gpt-6-luna` / `max`；本次 scripted fixture metadata 亦記錄該目標設定，但 provider calls 為 0，因此不能說 H1 有呼叫 Luna。

## 2. Harness Cost & Complexity — Controlled Ablation

### 控制條件

兩組用同一個本機 build fingerprint `a555aba7509931b8a9109a59a17530bf457648390c799d999fc7f6dc581764c8`、同一個 Scripted Adapter、同一來源、同一追問、同樣 V14/10-step cap、同樣 V2 exact opt-in、同一 tool schemas 和相同 expected row projection。H1 verifier 沒有獨立的 on-disk H1 manifest；expected rows 和比較斷言由 verifier 內明確保存。這是受控 synthetic ablation，不是兩次真模型試驗。

來源：「每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。也想知道買樓前應先準備甚麼？」  
追問：「全部係預算，另外買樓前應整理甚麼？」

### 每次 Model Request 的工具目錄及序列化 bytes

| Call | 可見 schemas 數（兩組相同） | Tool Schema bytes（兩組相同） | Directory entries Full → Minimal | Directory bytes Full → Minimal | Serialized request bytes Full → Minimal |
|---:|---:|---:|---:|---:|---:|
| 1 | 1 | 1,704 | 106 → 1 | 164,138 → 2,121 | 241,693 → 66,636 |
| 2 | 1 | 903 | 106 → 1 | 164,138 → 1,271 | 242,282 → 66,347 |
| 3 | 1 | 903 | 106 → 1 | 164,138 → 1,271 | 244,235 → 68,300 |
| 4 | 1 | 771 | 106 → 1 | 164,138 → 1,066 | 245,111 → 68,971 |
| 5 | 62 | 84,777 | 106 → 62 | 164,077 → 130,633 | 331,448 → 295,058 |
| 6 | 63 | 86,480 | 106 → 63 | 164,076 → 132,753 | 326,750 → 292,581 |
| 7 | 63 | 86,480 | 106 → 63 | 164,076 → 132,753 | 330,068 → 295,899 |
| 8 | 63 | 86,480 | 106 → 63 | 164,076 → 132,753 | 332,449 → 298,280 |
| **8-call total** | **每 call相同** | **每 call相同** | — | — | **2,294,036 → 1,452,072 bytes** |

**量測結果：** serialized request 減少 841,964 UTF-8 bytes，約 **36.7%**。差異來自 tool directory text/entries；Tool Schema bytes 每一 call 在 A/B 相同。有效可見工具數亦相同 `[1,1,1,1,62,63,63,63]`。所以 H1 減少了描述目錄，沒有削減模型可提交的當前 tool schema。

其他 Context 分項在 A/B 相同：system instructions 每 call 約 62,022 bytes（第 5 call 64,036）；history 0 bytes（第 6–8 call 348 bytes）；當前 user message 121 bytes（follow-up call 為 51）；plan memory 0；tool result context 每 call為 `[0,1223,2982,3898,4245,0,2991,5166]`。量測為序列化內容 UTF-8 byte 數，不代表 tokenizer tokens。

| 複雜度／成本 | Full catalog baseline | Minimal directory | 性質 |
|---|---:|---:|---|
| Runtime model attempts | 8 | 8 | Scripted Runtime trace；不是 Provider request 數 |
| Provider requests / receipts | 0 | 0 | H1 synthetic adapter；沒有 Live request |
| Tool submissions | 6 | 6 | Scripted fixture sequence相同：capture、list、open scope、prepare question、list、resolve |
| Forced continuation events | 4 | 4 | 初始 turn：capture、open Scope 兩次（trace 中重複）、prepare follow-up；minimal 未減少 forced workflow |
| Tool steps | 6 | 6 | 相同順序及結果；沒有因 minimal 多加/減步 |
| Tool Schema bytes | 每 call一致 | 每 call一致 | 有效 schemas 沒有縮減 |
| Provider input/output token usage | unavailable | unavailable | 0 Provider calls，不能把 bytes 換算成 tokens 或費用 |
| Provider latency / incomplete reason | unavailable | unavailable | Scripted adapter不測 Provider latency；沒有 H1 Live incomplete |

**已證實改善：** scripted 裝置中 request byte payload 減少；property-mortgage capability仍可見，買樓準備資料以 chat 回覆；A/B 的 rows、tool submissions、Scope question link、readback 與回覆相同。  
**尚未證實：** 真實 Luna request tokens、費用、延遲、incomplete rate、語意能力是否因較小 directory 提升。  
**沒有採用：** 未另加 LLM、Agent、財務工具、詞語規則、擴大步數或刪除 Scope。H1 也沒有減少 8 次 Runtime attempts/4 次 forced continuation，因此整個對話流程尚未簡化。

## 3. 三個資料可靠性問題

### A. Pending 已保存，模型卻說未保存

**Before：** G03-S2R Live traces 曾出現 `capture_pending_expenses` result=`saved` 且 Store readback 有三筆 pending，但 assistant 最後說「未能保存」。Prompt instruction 沒有可靠地強制 final text 服從 Store。

**After / 平台界線：** H1 capture capability 只有在 Store readback 成功後才回 `status=saved`、`persisted=true`、`readbackVerified=true`；pending capture 本身 `receipt=null`，不偽造 record receipt。完成分類則以 record IDs、matching receipts、revision 和 Store reload 為證據。這修的是平台保存狀態可信度；平台沒有加入自然語言詞句分類器去掃 final reply。

**反例（H1 Scripted Runtime/HTTP，明確 FAIL）：** input「每月家庭開支：雜項金額待補。」工具拒絕：`status=invalid`、`每項待整理開支要有一個清楚金額；沒有保存資料。`；Store captures=0、records=0；scripted model final 卻說「已保存你列出的每月開支。」因此平台資料事實正確，但 user-facing free text仍可撒謊。這一項未算修好，Response Quality **FAIL**。

### B. Question text 被模型改寫或根本沒有發出

**Before：** exact substring 掛鉤會因改寫漏掉 question link；若模型漏問，Scope 可能保持 `awaiting_question`，而使用者之後回答可能被錯當作授權。

**After：** 在 `prepare_expense_purpose_followup` 成功後，Server 取得 prepared scope IDs，將其結構化附到真正追加並通過 Store readback 的 assistant message。只在成功 prepare + 實際 append/link 成功時填 `questionMessageIds`；沒有 question link 的 Scope 不可 resolve。

**問句改寫成功案例（Scripted Runtime/HTTP）：** Scope=`monthly-expense-purpose-scope:27dde3713647a454de5317837f86cc4de0f31940`；實際追加 assistant message=`message-f7424e5c-5de1-4f26-8ec0-45c486391c16`，Scope 的 `questionMessageIds` 正好指向此 message，Store readback verified。模型改寫為「你列出的開支，打算當作每月預算，還是已經發生的實際支出？」；平台再追加 prepared exact question「你列出的每項每月支出，分別是預算還是已發生的實際開支？」。關聯正確，但同一訊息重複問，Response Quality 有 UX 缺陷。

**未真正發問反例（Scripted Runtime/HTTP）：** prepare 失敗、沒有追加 question、`questionMessageIds=[]`。使用者接著說「全部係預算」並嘗試 resolve，工具回 `conflict`，0 classified records，3 captures仍 pending。未問的資料沒有被授權保存。

### C. 跨輪重述同一批資料與不同交易

**Before：** 單次相同 tool call 的去重不涵蓋跨輪新 message；R1/R2 曾將相同三筆重述再次新增成新 capture IDs。

**After：** H1 V1 僅當同 Plan、同 conversation、唯一 prior source message，且 label/currency/amount/exact sourceExcerpt 與 `sourceMessageId` lineage 全匹配、當前訊息沒有再次含該來源原文時，才能 `lineage_reused` 原 capture IDs。只有金額與名稱相同不會自動合併；若完整來源原文在新 turn 再現或 lineage 不唯一，回 `ambiguous_repeat` 且不寫入，要求安全釐清。

**重用案例（Scripted Runtime/HTTP）：** 首輪三 capture IDs 為 `monthly-cashflow-capture-8f7e5c4f2aa095dca803ad20410cf63ce532709c`、`...47dfb85f106e0f5fdd1d8783ba450e5d47ffe369`、`...56edc5f9b5aa49caf5896a9646fc99436ae16005`，皆 sourceMessageId=`message-9989f3dc-7ecf-40ca-b197-7868c76a0d1c`、version 1、pending。後續「請沿用之前提供的三項，全部係預算。」返回 `lineage_reused`、readbackVerified=true、reusedCount=3；仍只有 3 captures、寫入 3 budget records及各自 matching receipt，沒有新增 capture ID。

**完整原文重送反例（Scripted Runtime/HTTP）：** 再送原句「每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。」回 `ambiguous_repeat`；candidate IDs是上述三個；capture count 3→3、new IDs false、budget records仍 3。Model fixture回覆「我沒有新增重複項目。你是指沿用 Canvas 內原有項目，還是另一筆相同金額的支出？」

**限制：** 對原文重播安全，但合法的第二筆相同 label/amount/currency 交易若使用相同 source wording，也可能進入 ambiguous 而需人工澄清；H1 沒有獨立實測「同名同金額、但屬不同日期/不同來源 span」的完整保存案例。故「避免 duplicate」在已測模式通過；「不會錯誤合併任何真實不同交易」尚未完全驗收，不能把 ambiguous guard 說成全面交易冪等。

## 4. A/B 成功案例：原文、工具、ID、Receipt、Revision 與 Store

**證據種類：** Synthetic Scripted Runtime/HTTP，非 Live Model。H1 Adapter主動提供以下 tool args；不可稱為 Luna 自行抽取。

**User turn 1：**「每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。也想知道買樓前應先準備甚麼？」  
**User turn 2：**「全部係預算，另外買樓前應整理甚麼？」

**Tool submission sequence（每個 A/B variant 相同）：**

1. `cashflow.capture_pending_expenses`（capture三筆；Tool result saved/readback verified，pending capture無 record receipt）
2. `cashflow.list_pending_expenses`
3. `cashflow.open_expense_purpose_scope`
4. `cashflow.prepare_expense_purpose_followup`
5. `cashflow.list_pending_expenses`
6. `cashflow.resolve_expense_purpose_scope`

| Variant | Scope / Question message | Capture IDs（全為 v1） | Revision after resolve |
|---|---|---|---|
| Full directory | Scope `monthly-expense-purpose-scope:de04862ed15aed3f7b5dbbc36a5a642c16ae7f58`; question message `message-add1381b-43d7-4c89-b28b-792062f7c736`，readback linked | 租樓 `monthly-cashflow-capture-02e2e89e720ba767885bd50255ae87e101ac2965`；家用 `monthly-cashflow-capture-14cb4c198014885cf77a0b1b0151de959316bca0`；交通 `monthly-cashflow-capture-8176a052806edc6704f3cd26cf2bb8dd10c22d5c` | `rev-0001-c8da3c84` |
| Minimal directory | Scope `monthly-expense-purpose-scope:d909d5b5ae5dcd56f5a731991e37ed03dd7f20a0`; question message `message-a49b5f9d-80ac-4668-880e-a8c737d5743f`，readback linked | 租樓 `monthly-cashflow-capture-a7146fbb37d4f6070148f2de9eb98578721d2905`；家用 `monthly-cashflow-capture-1861163ac9aec913e30c4bb72bf2d16eee75e03d`；交通 `monthly-cashflow-capture-0df6d0d3a98e1f7d014a0e694176315c6a86b59c` | `rev-0001-05b0bbfd` |

每個 capture 的金額／sourceExcerpt 在 H1 evidence 中保存且 pending version=1；具體為 rent 2,740,000 minor HKD、household 826,000 minor HKD、transport 318,000 minor HKD。`capture_pending_expenses` 回傳 `receipt:null` 和 `readbackVerified:true`。第二輪 resolve 回 `status=ok`、`savedCount=3`、`dataVersionAfter` 為上表 revision；每組三筆均有 distinct record ID 和 matching record receipt；`storeReloadMatchedHttp=true`。

| 分類項目 | Full record ID / Receipt | Minimal record ID / Receipt |
|---|---|---|
| 租樓；budget / housing；HKD 27,400；2026-11 | `monthly-cashflow-6daad0d0-f59e-4dc1-a814-0fba685d0fae` / `planning-receipt-11d8b402-1258-41f7-94c6-95bf94bbe764` | `monthly-cashflow-bb401cbd-b369-4e2c-b05f-c7affbd2fadb` / `planning-receipt-ced0210c-603e-4a25-90d3-f699b48f16f6` |
| 家用；budget / household；HKD 8,260；2026-11 | `monthly-cashflow-79ed8f8e-6efd-4c9f-8a46-6e9f71a285f9` / `planning-receipt-2157177e-391e-4b35-b344-4c0f0a5698a6` | `monthly-cashflow-2d790765-46ff-439e-a05a-0689fdf58314` / `planning-receipt-72f66ede-b0cc-4257-b9f3-34deecbc682e` |
| 交通；budget / transport；HKD 3,180；2026-11 | `monthly-cashflow-aa0b7a8a-5409-45cb-8c04-3b4b43ed8a75` / `planning-receipt-49545f37-b196-4e3e-8b06-5ab9019d4b5a` | `monthly-cashflow-87ae072f-0424-41c1-bfa5-cca17590bb6c` / `planning-receipt-ef3024a9-7a0a-4f93-a7b3-84bbce1157dd` |

Budget category, amount, currency, month, record IDs and receipts match after normalizing row order; isolated plans naturally have different IDs. Tool result also contains a Scope receipt (`planning-receipt-ba51271f-8115-4964-a1b5-b48b4011127c` full; `planning-receipt-61c75afb-6c40-4f0c-a182-0dbe5d680e70` minimal). The evidence exports Store revision but not an independent version number on each classified cashflow row.

**Scripted final replies:** Initial assistant text answered the house preparation question and appended the budget-vs-actual question:「買樓前可以先整理樓價、首期、按揭利率和年期、每月持有成本與成交費；有資料後才適合做按揭情境計算。……你列出的每項每月支出，分別是預算還是已發生的實際開支？」After turn 2:「已保存 3 項分類每月預算；你可以在 Canvas 查看。」These are fixture outputs, not Luna quality scores. `finance.analyze_property_mortgage` remains available in the broad phase; the fixture responds in prose and does not establish actual-model property tool selection.

## 5. Acceptance & Live Evidence

### Test gates

| Gate | Actual command / execution | Result | Evidence / limitation |
|---|---|---|---|
| Feature flag / metrics focused unit | `npm test` includes `test/harness-reliability.test.mjs` | **PASS 361/361**, 0 failed, 0 skipped | H1 exact flags; byte metric unit; no synthetic prompt text in returned metrics. |
| Typecheck | `npm run typecheck` | **PASS** | 120 files; project checker reports syntax/module validation, not a static TypeScript type system. |
| H1 Runtime/HTTP focused | `npm run test:harness-reliability` | **PASS** | `verify-g03-h1-harness.mjs`; synthetic HTTP, 5 cases (A/B + repeated source + unappended question + rewritten question + false-saved adversarial diagnostic). Artifact: `evidence/g03-h1/harness-reliability-runtime-http-2026-11-29.json`. The false-saved test is a captured **product limitation**, not a product PASS. |
| Scope regression | `npm run test:expense-purpose-runtime` with `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1`, `NORTHSTAR_HARNESS_RELIABILITY_V1=1`, `NORTHSTAR_HARNESS_MINIMAL_CONTEXT=1`, Portless E2E port 1458 and evidence directory `docs/v4-rebuild/evidence/g03-h1/g03-regression-v1` | **PASS 10/10 scripted cases** | 0 Provider calls. Tools/args were provided by scripted adapters. |
| ChatGPT Plan adapter | `npm run test:chatgpt-plan` | **PASS** | Provider wiring, local PKCE, consent block and synthetic-only route checks. Not an authorization/live usage call. |
| Full Regression / Verify | `$env:NORTHSTAR_E2E_PORTLESS_PORT='1458'; $env:NORTHSTAR_HARNESS_RELIABILITY_V1='0'; $env:NORTHSTAR_HARNESS_MINIMAL_CONTEXT='0'; npm run verify` | **NOT VERIFIED（執行中斷，無完整 exit 0 證據）** | 可確認前段 typecheck、361 個 unit tests 及 `test:e2e` 內 HTTP gates 已執行；執行紀錄顯示流程在 `test:actuals` 前後中止。沒有保存完整 `npm run verify` terminal log，也沒有完整成功結束證據。`full-verify/` 只有 scripted HTTP cases JSON，不能證明後續 actuals、consent、ChatGPT adapter、build、built E2E 全部通過。H1 flags 在該次執行設定為 off。 |
| Backend / real HTTP + LocalStore | Via `npm run test:harness-reliability` and `npm run test:expense-purpose-runtime` | **PASS for synthetic test cases** | Real local HTTP routes, run/SSE/state reads and isolated V14 Store writes/readbacks; not Production/Luna. |
| Browser / Canvas | Inline Node Playwright harness controlled installed Microsoft Edge, Portless `http://northstar-v4-g03-h1-browser5.localhost:1458/` | **PASS for local synthetic UI/persistence** | One user message; capture rows; edit rent; delete household; reload; state and Canvas match. Browser screen said “離線示範助手”. Artifact JSON and screenshot below. |
| Live Provider preflight / Live Model | `portless list`; `Resolve-DnsName northstar-v4.localhost`; `Get-NetTCPConnection -State Listen -LocalPort 1377`; attempted read-only `http://northstar-v4.localhost:1377/api/health` | **BLOCKED / NOT RUN** | Current Portless list had only unrelated `edu-rpg-s16-visual-review.localhost:1355`; North Star route did not resolve; no listener at 1377. HTTP failed at DNS. No provider call, no retry, no Live case. |

### Browser evidence

Initial source message contained three synthetic monthly expense items and a housing question. The offline-demo assistant answered the housing question and asked whether expenses were budget or actual; three pending captures and one linked question existed. Browser edited rent capture `monthly-cashflow-capture-085ba6293cb4e8ab8e87fb3efbf734c197f595d7` to HKD 28,000 and verified version 2; deleted household capture `monthly-cashflow-capture-48df007f43ad9b38e3c2511dd2532822ccb2b194`; after browser reload, exactly two pending rows remained (rent HKD 28,000, transport HKD 3,180), one user message remained, and fresh Store reload matched API/Canvas. No record receipt applies to these pending captures. This is actual browser/LocalStore behavior with synthetic/offline adapter, not live model quality.

### Live and provider budget

H1 made **0 Live Runtime calls, 0 Provider requests, 0 usage-reported tokens**. Of the goal maximum 8 Runtime model attempts per case, two cases, and aggregate reported input 350k, none were consumed; testing stopped at preflight because `northstar-v4.localhost:1377` was unavailable. There was no quota/incomplete retry. Input/output token usage, Provider latency and Provider incomplete reason are **unavailable**, not zero measured Provider tokens. The byte A/B is not an estimate of token counts or cost.

Previous G03-S2R evidence is context only: R1/R2/R3 had 38 Runtime call starts, 35 completed calls with reported usage, 3 failed calls with usage absent, and no complete mixed classification. Historical failed Provider incomplete reasons were not captured then. The later bounded SSE diagnostics were synthetically tested, but they do not retroactively explain those Live calls or establish current H1 Live behavior. See prior report `docs/v4-rebuild/37-G03-S2R-external-architecture-review-2026-11-29.md`.

### 分項評分（H1）

| 面向 | H1 result | 解讀 |
|---|---|---|
| Semantic | **NOT VERIFIED Live** | Scripted A/B resolves all three as budget, but fixture supplies the proposal. H1 contains no Live mixed budget/actual/exclusion case. |
| Execution | **PASS synthetic integration / NOT VERIFIED model** | Fixture tool submissions complete capture→Scope→question→resolve; actual Luna proposal/choice not observed. |
| Persistence | **PASS tested paths** | Tool result/readback, 3 budget records, receipts, revision and Store reload match in A/B; repeat-source guard prevents additional IDs in tested pattern; Browser edit/delete survive reload. |
| Response Quality | **FAIL adversarial free-text case; PARTIAL otherwise** | Paraphrased question duplicates platform question; adversarial scripted final says “saved” despite invalid result/0 Store rows. No final-text guarantee. |
| Multi-intent completion | **PASS fixture / NOT VERIFIED Live** | Script fixture and offline Browser turn answer housing info while collecting expenses; no Luna Live evidence. |
| Date accuracy | **PASS only for scripted month** | Test fixture writes budget month `2026-11`; prior mixed actual month behavior remains unverified, S2R Live did not reach resolver. |

## 6. Architecture Review Questions

### 1. 大 Context / Tool Schema 是否已證明為失敗原因？

沒有。H1 證明 tool directory text 可減少 36.7% UTF-8 request bytes；schemas、有效可見工具、步數、forced continuation、Store writes 和 scripted reply 不變。這是成本相關因素量測，不是 Live latency/token 或 failure-rate 結果。G03-S2R 的 incomplete provider traces 沒有可靠 reason，且部分 Live 直接沒有 resolve submission。Context 可能相關，但因果仍 UNKNOWN。

### 2. 新架構是否更簡單，有沒有把語意搬入 Platform？

沒有重建 Agent，也沒有新增 LLM/Agent/financial tool/keyword semantic rule。Minimal flag把既有當前 tool IDs用於裁剪 tool directory 描述。仍新增兩個 flags、metrics helper、question association 和 lineage check，故整體程式並非完全更簡單；每次對話的模型 calls/tool steps也未減少。平台只保護 ID/來源/訊息 linkage/readback，不替模型決定 budget/actual、mixed purpose 或房屋問題答案。

### 3. 三個可靠性缺陷是否真正修好？

- **Question ID linkage：** 已修好結構關聯及未發問阻擋的 tested path；改寫問句會重複附上 prepared exact question，需改善 UX。
- **Duplicate captures：** 在一種明確重述 pattern 可沿用唯一來源 lineage；完整 source text 重送安全拒寫。合法的相似/相同交易邊界仍未通過專門測試。
- **Saved claim：** Platform pending save 必須 readback，但 H1 刻意的 false-saved 反例仍證明模型可在 0 writes 時說「已保存」。此缺陷**未完全修好**，user-facing response truthfulness FAIL。

### 4. Luna Max 是否已完成 Mixed Budget/Actual + Topic Switch？

沒有證據可支持。H1 A/B 為「全部係預算」，不是 mixed actual/budget/exclusion；而且由 Scripted Adapter 操作，非 Luna。1377 Live service 未連通，沒有 H1 Live calls。G03-S2R 三次 Live 中沒有一次 resolve 成功，也沒有成功同輪房屋回答。因此此驗收 **NOT VERIFIED**，舊 mixed Live acceptance仍 FAIL。

### 5. 是否應以更簡單契約取代 Clarification Scope？

目前沒有足夠 evidence 刪除 Scope。它把 captures、版本、問題訊息和後續回答綁在一起；H1 的 unappended-question反例顯示這條關係能阻止無授權寫入。可改善工具步數/重複提問，但 H1 未證明替代契約更安全或便宜。V2 保持 exact opt-in。

### 6. G03 是否達到進入 G04 條件？

**未達成。** Mixed/exclusion Live 未驗證； false-saved final text仍可錯；不同交易/重述的全邊界未驗收。維持 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1` 才啟用，不能據此開 G03-S3/G04。

## 7. Definition of Done

| 原驗收 | Status | 實際 evidence／缺口 |
|---|---|---|
| 保護 dirty tree，建立可還原 baseline | **PASS** | 27 selected-file baseline manifest/hash；無 reset/clean/commit。 |
| 固定模型與 Effort 控制變因 | **PASS（Synthetic setup only）** | test artifact metadata同列 `gpt-6-luna/max`，兩組同 scripted adapter；沒有真 Luna call。 |
| 分回合記錄 tools/context/calls/force/usage/latency | **PARTIAL** | Request component UTF-8 bytes、tool visibility、Runtime attempts、forced events可比；Provider tokens/latency/incomplete H1無 call而 unavailable。 |
| Controlled A/B 使用相同輸入、scope、schema與manifest/expectation | **PASS（Scripted）** | 同 input、V14、10 step、工具 submits/write projection相同；H1 assertions由 verifier固定，非獨立存檔manifest。 |
| 減少 Context，同時保留房屋工具與 scopes | **PASS（Scripted bytes/tools）** | 36.7% request-byte reduction；住房能力可見；Scope/tool results保持。Live未驗證。 |
| 不加模型、Agent、財務 tool、keyword semantic rule；保留 V2/V14/10 cap | **PASS** | Source diff、feature flags、test artifacts；無 schema migration。 |
| A：saved/pending 狀態以 result+Store readback核實 | **PARTIAL / Response FAIL** | 存檔工具本身以 readback標 saved；反例證實 final自由文字仍可虛報。 |
| B：prepare→實際 append→structured Question Message ID；未發問不可 resolve | **PASS synthetic** | 改寫與未append兩個 Runtime/HTTP案例；有重複問句 UX limitation。 |
| C：跨輪來源不靜默 duplicate且不錯併不同交易 | **PARTIAL** | 來源唯一 lineage重用及 full-source ambiguous拒寫通過；不同交易完整測試缺失，安全拒寫可能增加釐清。 |
| Provider incomplete diagnostics安全、bounded | **PASS synthetic prior adapter tests / Live NOT VERIFIED** | S2R已有 bounded reason/response ID/usage allowlist tests；H1 Live未連線。 |
| Focused、Regression、Full Verify、HTTP/Store、Browser、G01/G02 regression | **PARTIAL；Full Verify NOT VERIFIED** | 361 unit、10 expense cases、H1 Runtime/HTTP、Edge reload/edit/delete 有相應 synthetic/backend/browser 證據；完整 `npm run verify` 中斷，不能列 PASS；這些也不是 Live semantic regression。 |
| 原 mixed Live／獨立未見 mixed Live ≤ budget | **NOT VERIFIED** | 1377 DNS/route與listener均不可用，故 0 case、0 calls、0 tokens；不能當 PASS。 |
| G03 能力可接受或升級 | **FAIL / NOT ACCEPTED** | S2R Live FAIL延續；H1 Live沒有改變此結論，V2仍 opt-in、不進 G04。 |

**總體判定：PARTIALLY VERIFIED。** Harness reliability與context reduction在 Scripted/HTTP/Browser範圍有證據；Live model semantic acceptance沒有完成。false-saved反例未通過，故不將三項資料可靠性 DoD 整體標成 PASS。

## 8. Privacy、Rollback、風險與候選下一步

### Privacy / Flags / Compatibility

- H1 baseline明確排除 credentials、DPAPI資料、Local Store及真實家庭資料。A/B、regression及Browser均用隔離 synthetic fixtures。
- Prompt metrics回報 UTF-8 counts、工具數和component byte totals；測試確認輸出不含 prompt text。Trace工具另按其既有契約保存 tool/source證據；不可將使用者真實資料放入 H1 artifact。
- Feature flags：`NORTHSTAR_HARNESS_RELIABILITY_V1=1` 啟用 structured question linkage與跨輪 source-lineage safeguards；`NORTHSTAR_HARNESS_MINIMAL_CONTEXT=1` 啟用 current active tool directory；只接受精確字串 `1`。兩者 unset/非 `1` 均 off。V2維持 `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1` exact opt-in。
- Store schema V14未變，不需要資料 migration。舊 plans/store格式未在H1作破壞性變更。

### Rollback

先停止 North Star local service，再將兩個 H1 flags unset 或設為 `0`，重啟服務，即回到 full-catalog及舊 H1 reliability-off路徑；V2旗標獨立管理，不要一併改寫。若要回退程式碼，依 `baseline-2026-11-29/manifest.json` 逐檔恢復 H1變更，只回復明確 H1 hunks；不能 reset/clean，也不能覆蓋其他 dirty WIP。No migration means no V14 rollback required。H1未在1377做部署回退。

### 剩餘風險與技術債

1. Model final free text尚無法保證符合 Tool Result/Store；沒有安全的通用 phrase classifier，故 assistant仍可能錯稱已保存。
2. Prepared question與模型改寫句會同時顯示，造成重複提問。
3. Exact source lineage偏保守；不同 source wording/ambiguous repeated transaction可能留在 pending，須有明確恢復UX。
4. 10-step cap、8個 A/B Runtime calls及4個 forced continuations沒減少；相較舊 architecture只量到 byte reduction，沒有證據顯示完整流程 steps更簡單。
5. 約62 KB system instruction持續存在；廣泛 phase仍需62–63個tools，request bytes仍約292–298 KB/call。沒有 provider tokenizer/費用資訊。
6. H1 case是全預算、不含 exclusions；沒有獨立 Live mixed semantic coverage。S2R的Provider incomplete root reason仍UNKNOWN。
7. `npm run verify` 未完整結束，且完整 console log未封存；不要把前段測試或 `full-verify/` 的 HTTP artifact 當成全套 Verify 通過。`test:actuals` 之後的 gates在本次執行中沒有完整結果可核對。

### 候選下一 Goal（只供 Review，不啟動）

建議外部評審先決定是否接受 H1 的 opt-in architecture，再規劃一個狹窄 follow-up，優先修正「tool/store truth→user-facing response」以及重複問句，並以專門合成測例驗證相同 label/amount 的新交易與來源 lineage。只有 1377 Live preflight可用、預算與 consent可確認後，才跑原 mixed + unseen mixed各一例；逐項檢查 semantics、execution、persistence、response、multi-intent和日期。測試未通過前不開始 G03-S3/G04、不預設啟用V2。

## 9. Source / Test / Trace / Artifact References

### Source / Function

以下行號指 H1 快照時點；H1 版本可由 `docs/v4-rebuild/evidence/g03-h1/baseline-2026-11-29/manifest.json` 對應檔案 hash，並在同一目錄的逐檔副本中還原。現行 source 已有 H1 之後的 H2 WIP，行號可能移動。

- `src/platform/harness-reliability-feature.mjs:1` — exact opt-in flags。
- `src/advisor/runtime.mjs:1478` — current effective tool schemas；`:1483` minimal flag；`:1515` directory mode；`:1557` prompt metrics trace；`:1566` usage callback。
- `src/advisor/local-model.mjs:1624` — `measurePromptContext`；`:1664` local adapter；`:1684` measurement callback。
- `src/advisor/chatgpt-plan.mjs:665`、`:704` — ChatGPT Plan adapter metrics hook。
- `src/server.mjs:1958`、`:1996` — H1 question linkage and linkage result trace.
- `src/platform/capabilities.mjs:3425`–`:3481` — pending capture validation, lineage reuse and ambiguous repeat handling.
- `src/platform/tool-directory.mjs` — pending capture and expense-purpose workflow instructions.
- `scripts/verify-g03-h1-harness.mjs:100`–`:194`, `:202`–`:357` — A/B and reliability cases.

### Tests / Artifacts

- Baseline manifest: `docs/v4-rebuild/evidence/g03-h1/baseline-2026-11-29/manifest.json`
- Scripted A/B + reliability evidence: `docs/v4-rebuild/evidence/g03-h1/harness-reliability-runtime-http-2026-11-29.json`
- Scope regression: `docs/v4-rebuild/evidence/g03-h1/g03-regression-v1/runtime-http-scripted-cases.json`
- Full Verify evidence directory: `docs/v4-rebuild/evidence/g03-h1/full-verify/`
- Browser state/readback: `docs/v4-rebuild/evidence/g03-h1/canvas-browser-reload-2026-11-29.json`
- Browser screenshot: `docs/v4-rebuild/evidence/g03-h1/canvas-browser-reload-2026-11-29.png`
- Prior G03-S2R Live diagnosis: `docs/v4-rebuild/37-G03-S2R-external-architecture-review-2026-11-29.md`
- Original three S2R Live replays: `docs/v4-rebuild/evidence/g03-s2r/live-luna-max-replay-01-2026-11-29.json`, `live-luna-max-replay-02-postfix-2026-11-29.json`, `live-luna-max-replay-02-turn03-2026-11-29.json`, `live-luna-max-unseen-replay-03-2026-11-29.json`.

**交接結論：** H1 有可重現的 prompt directory byte reduction、structured question association、已知 lineage重用/歧義拒寫，以及 Canvas edit/delete/reload 的本地證據。它沒有減少 steps/calls，沒有實際呼叫 Luna，且 adversarial false-saved user-facing response仍失敗。G03 的 mixed/exclusion Live語意能力不能接受為已驗收；V2應維持 opt-in。到此停止，等待外部架構評審。
