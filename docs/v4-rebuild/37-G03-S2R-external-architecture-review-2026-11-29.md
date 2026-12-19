# North Star V4 — G03-S2R External Architecture Review

**報告日期：** 2026-11-29（Asia/Hong_Kong）  
**Goal：** G03-S2R — 診斷並修復 G03-S2 mixed/exclusion + topic-switch 的 Live 失敗  
**技術完成狀態：** **INCOMPLETE；Live 語意驗收 FAIL**  
**G03-S2R 結案時狀態：** 停止執行，等待外部 Architecture Review；當時沒有開始下一個 Goal。

本報告供無法閱讀 Repository 或 Codex 對話的 Reviewer 使用。結論標記為 **歷史 Live**、**本次 Live**、**Synthetic/Scripted**、**Backend**、**Browser** 或 **推論**。模型自述不作為保存成功證據；保存判定以工具結果、回條與 Store readback 為準。未保存的欄位、失敗 Provider 的內部原因，以及沒有獨立 Ground Truth 的語意能力均明確標為 UNKNOWN/NOT VERIFIED。

### 本次交接的工作樹時間界線

本報告第 1 節表格的 118 個 worktree status entries 是 **G03-S2R 結案時** 的紀錄，不是本次重新交接時的即時數字。重新核對 Repository 時，`HEAD` 仍是 `8047f2f016800dc1f62c06da82411a93e94ca6b7`、branch 為 `main`；目前有 122 個 porcelain status entries：0 staged、72 tracked unstaged、50 untracked。這些差異來自 S2R 之後同一工作樹中的另一次、此前已授權的 G03-H1 工作；其中包括未提交程式修改及 H1 synthetic/Browser artifacts。它們不是 G03-S2 的 Live 證據，也不改變下文保存的 S2R run、fingerprint 或測試結果。此次 S2R 交接只更新這份 Markdown 的時間界線，沒有修改程式、執行 Live call 或啟動另一個 Goal。G03-H1 的完成狀態不由這份 S2R 報告判定。

## 1. Goal、版本與執行邊界

### Goal 與範圍

G03-S2R 的原目標是檢查並修復 G03-S2 混合用途、排除語句和轉話題案例。驗收要求包含：保留每項來源、區分預算/實際和月份、保護既有資料、建立正確 Scope、以 Record ID/version/Receipt/Store readback 證明持久化、如實報告保存狀態，並在完成或如實交代財務操作後回答同輪新問題。

範圍不包括新增財務 schema、擴展 Scope Framework、增加第二個 LLM/Agent、建立語意關鍵詞分類器或修改確定性計算。模型預設改為 `gpt-6-luna` / `max` 是依產品負責人明確要求；V2 仍是 opt-in。

### Commit、Worktree 與回復基準

| 項目 | 實際值 |
|---|---|
| Branch / 起始 Commit / 目前 Commit | `main` / `8047f2f016800dc1f62c06da82411a93e94ca6b7` / 同一 Commit |
| G03-S2R 起始可還原基準 | `evidence/g03-s2r/baseline-2026-11-29/manifest.json`；同一 Commit、113 個 dirty status entries、30 個 source/test/config 檔案雜湊 |
| 本次報告前 Worktree | Dirty；`git status --short` 118 entries；staged 0；tracked unstaged 71；untracked files 219。Status entry 與 untracked file 是不同計數口徑，不可相加 |
| Git 操作 | 沒有 commit、push、reset、clean；沒有覆寫/清理起始 dirty worktree |
| 回復方式 | 依基準 manifest 逐檔比對及還原本 Goal 的程式 hunks；不要對整個工作樹執行 `git reset` / `git clean`，因內含其他先存工作 |

起始快照不含 credentials、auth token、Local Store 或真實家庭資料。當前 118 entries 並非全部由 G03-S2R 新增。`docs/v4-rebuild/36-G03-S2R-live-failure-diagnosis-luna-max-snapshot-2026-11-29.md` 是前一份工作報告；本報告是獨立交接版，並更正其兩項彙總差異（見第 9 節）。

### 本 Goal 相對基準的主要實際變更

| 路徑／Function | Before → After | 原因、架構影響與驗證範圍 |
|---|---|---|
| `src/advisor/chatgpt-plan.mjs`：模型預設、`readResponseStream`、`createChatGPTRunFailure`、`safeProviderIncompleteReason`、`safeProviderResponseId` | 預設 Terra/low → `gpt-6-luna`/`max`；timeout 45s → 90s；Live replay 後才擴充 SSE `response.incomplete` diagnostics，可保留 allowlist reason、格式受限 `resp_` response ID 和可用 usage | Luna Max 遵從用戶指定。Timeout 延長不代表語意修好。incomplete 診斷改動在三次 Live 後加入，無法解釋或補回先前 Live failure；只用 synthetic SSE 驗證。沒有新增 Provider 或 Model call 類型 |
| `src/advisor/runtime.mjs`：`makeAgentTools`、`createFrameworkModel`、`blockedModelToolIds` | Deduplicated tool result 納入當輪模型可見結果；重複/已完成操作被阻止再跑；新 capture 後按狀態限制到 open Scope；新 Scope 後限制到 prepare follow-up | 修正模型看不到 dedupe 狀態、以及 pending captures 可沒有 Scope/追問的工作流缺口。這是**流程保障**，不是平台替模型判斷 budget/actual、月份、category、排除或住宅問題。強制步驟仍會消耗同一 runtime 的模型呼叫/工具步數 |
| `src/advisor/planning-advisor-contract.mjs` | 2.42.0 → 2.42.1；要求已保存的 pending capture 不得說未保存、沿用 IDs，準備自然追問並在最後回覆帶出問題 | 修正回覆與工具結果矛盾及重複輸入風險。Live R1/R3 仍違反「不得說未保存」；contract prompt 本身不是後置保證 |
| `src/platform/tool-directory.mjs` | 擴充 Scope 工具描述，說明 capture IDs 可由新 capture/pending list 取得及跨輪處理 | 改善模型可見工具說明；沒有改 resolver schema 或類別規則 |
| `src/advisor/intake-observability.mjs`：`safeTraceFailure` | provider failure trace 原先只留泛化 error；現在只容許安全 allowlist 的 incomplete reason 和 `resp_` response ID | 降低錯誤診斷資訊遺失；不記錄原始 Provider body、prompt 或任意錯誤字串。合成測試通過，Live 未重播此後置改動 |
| `src/server.mjs`、測試與 replay tooling | trace/build fingerprint、來源資訊及測試 runner 配合 | 使 S2R traces 能關聯到 source fingerprint、context/tool/Store 證據。Health endpoint 沒有回傳 served source fingerprint；最終目前來源 fingerprint 不等於服務當時 fingerprint |
| Tests / scripts | `test/runtime.test.mjs`、`test/chatgpt-plan.test.mjs`、`test/intake-observability.test.mjs`、`test/planning-advisor-contract.test.mjs`、`test/tool-contract-propagation.test.mjs` 增補；`scripts/run-live-g03-s2r-replay.mjs` 支援重播及更長 SSE 等候 | 覆蓋 dedupe、capture→scope→question、bounded diagnostics 和合約。Scripted input 不計入 Live 語意能力 |

沒有新增 Schema 或資料 migration，Local Store 為 V14；沒有新增一個語意 Router、額外 LLM、固定分類答案或 amount/category keyword rule。程式本來已存在的 `MONTHLY_BASIS`「月度」alias 修補是在更早 G03-S2 工作中發現並完成，並非本次 S2R Live fix。No source fingerprint received from current Health API, so no claim that every file in the current tree was served by 1377.

## 2. 最新架構與責任界線

```mermaid
flowchart LR
  U[用戶原文與對話歷史] --> UI[Chat UI / Canvas]
  UI --> API[Local HTTP API / Run Registry]
  API --> RT[Advisor Runtime / Agent harness<br/>phase、tool loop、10-step guard]
  RT --> AD[ChatGPT Plan adapter<br/>gpt-6-luna / max]
  AD -->|model response/tool proposal| RT
  RT -->|model-selected tool + arguments| CAP[Platform Capability Catalog]
  RT -->|limited forced workflow step| CAP
  CAP --> SCOPE[Expense Purpose Scope V2<br/>exact opt-in]
  CAP --> STORE[Local Store V14]
  SCOPE --> STORE
  STORE --> RC[Receipt / version / Store readback]
  RC --> TRACE[G01 Intake Trace + G02 reconciliation/evaluator]
  RT --> TRACE
  TRACE --> MAN[Independent Expected Manifest<br/>offline/test only; never model context]
  STORE --> CAN[Canvas state/readback]
  UI --> CAN
```

**LLM / harness：** 模型要理解逐項 source spans、「全部／只有／除了」、budget/actual/month、scope 指涉、類別候選，以及同輪房屋問題；模型選擇模型要做的語意工具及參數。Harness 管理 model calls、active phase、工具白名單、step ceiling、取消/timeout，並在新 capture/Scope 後強制下一個必要工作流程工具。

**Platform：** 校驗 ID ownership、conversation/plan、capture version、有效 Scope、問題訊息關係、欄位契約、授權和持久化；Store/Receipt/readback 是 saved 的依據。Deterministic finance engine 負責金額、月份計算與輸出，不讓模型報告權威結果。

**Scope 生命週期：** Source message → pending capture(ID/version/source) → open Scope(capture IDs + expected version) → prepare model-authored question → 最終 assistant 回覆若符合當時平台關聯條件才 link question message ID → 後續 user response 可 resolve → record/receipt → Store reload。S2R Live 中 Scope 有持久化，但 question linkage 留空、沒有 resolve records。

## 3. Live build、旗標、時間及 preflight

### 測試環境快照

| Replay | URL／plan | Live source fingerprint | Contract | Model / effort | Feature flag |
|---|---|---|---|---|---|
| R1 原始失敗重播 | `http://127.0.0.1:4735`；`plan-0ebefed0-88ce-42c6-adc1-3b9d26e7fdac` | `39f7fd7cb2cb571b2bbbdbb094b6459c514ee8d1ee72c03618884cd91c88a1ec` | 2.42.0 | `gpt-6-luna` / `max`, temperature 0 | `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2=1` |
| R2 修復後原案重播 | `http://northstar-v4.localhost:1377`；`plan-481fafb6-3b41-4aa3-b4fa-d5c665c8ea29` | `8105f8b6778bfc1c25025dfa48f976943703300daea88ef785de17cc9503ad5` | 2.42.0 | 同上 | 同上 |
| R3 獨立未見案 | `http://northstar-v4.localhost:1377`；`plan-107f5919-e39a-4221-9fbf-f40105195258` | `3f516c004420ac638dc34ccf808f767ec4afc5f68708f326f1ee9aa9f3776095` | 2.42.1 | 同上 | 同上 |

歷史來源 fingerprint 是 run trace 觀測，不等於 Git commit。三份 preflight 均記錄 providerMode=`chatgpt-plan`、modelConnected=true、consentRequired=true、consentGranted=true、usageEnabled=true、V14 和五個 V2 工具。Restart 後唯讀健康快照 `service-postrestart-health-2026-11-29.json`（2026-11-29 08:18:35 UTC）亦是 HTTP 200、`gpt-6-luna/max`、V14、flag=1、無 active run。健康檢查沒有呼叫模型。

**目前工作樹 fingerprint：** `c216195ad53a315930d61e97fb7480425b3afa8c3a48c7b6909725db0b37128b`。這是三次 Live 後加上 incomplete diagnostics 後的本機 24-source 值，服務沒有再為這個診斷 patch 重啟；它不是已證明的 served fingerprint。R3 時服務 trace fingerprint 為 `3f516...`。Health endpoint 不輸出目前 served fingerprint。

**日期契約：** 獨立 expected manifest 指定 timezone=`Asia/Hong_Kong`、as-of=`2026-11-29`、current budget month=`2026-11`、last completed month=`2026-10`。三案每個隔離 plan 只預置一個無關合成 baseline budget HKD 8,260（amountMinor=826000），預期維持不變。Manifest 沒有傳給模型，run_context 記錄 `manifestIncludedInModelContext=false`。

**目前服務：** 交付前最後一次 read-only audit（2026-11-29 08:46 UTC）中，`portless list` 沒有 North Star route；本次兩個測試狀態資料夾殘留 route metadata，記錄的 proxy PIDs 均不在執行；1377/4297/4007/4465/4735/51854 均沒有 LISTEN。故服務在最終 audit 時已離線；沒有為報告啟動或停止服務。

## 4. 歷史 G03-S2 失敗與根因調查

### 歷史 Live 觀察（非 S2R replay）

G03-S2 在 1377 的 mixed/exclusion 案例：

1. 用戶原文：「另一組合成月度開支（新增項目，不要改動先前已保存資料）：會所費 HKD 900、學校雜費 HKD 4,600、交通費 HKD 2,100。」助手說系統未能從原句辨認每項為每月支出、因此沒有保存。
2. 用戶補充：「會所費每月 HKD 900；學校雜費每月 HKD 4,600；交通費每月 HKD 2,100。這三項都是新增合成資料，先不要改動原有預算。」Canvas 後來顯示三筆 pending。
3. 用戶澄清：「會所費是2026年10月的實際開支；學校雜費和交通費都是每月預算。另外我想轉話題：買樓規劃前還需要我整理哪些資料？」助手理解用途且回答買樓資料，但沒有寫入 2 budget + 1 actual；又錯稱 2026-10 尚未結束（當日 2026-11-29）。Canvas reload 仍有 3 pending、0 新 budget/actual rows。

該次 1377 沒有 model/tool trace、served fingerprint、flag value、Record IDs、Receipts 或 direct Store readback。歷史 UI 觀察不能分辨模型沒送 capture、Platform 拒絕，亦不能證明部署版本。

### 已證實、推論及 UNKNOWN

| 結論 | 證據與邊界 |
|---|---|
| **已證實：目前程式曾有 `月度` cadence validation 缺口** | G03-S2 之後以相同原句 scripted Runtime/HTTP 重播：Runtime 進入 capture、提交能力；`MONTHLY_BASIS` 不接受「月度」，capability 回 `invalid`、Store 0 capture。只加入通用 alias 後，三條 source 以 90000/460000/210000 minor units 保存為 monthly pending。證據 `docs/v4-rebuild/evidence/g03-s2/source-monthly-cadence-capability-regression-2026-11-29.json` 和 `runtime-http-scripted-cases.json`。 |
| **尚未證實：該 validation bug 是 1377 歷史 Live 唯一根因** | 1377 沒有 served build fingerprint/tool traces，不能證明其使用同一份程式碼，或排除模型也沒有提出正確操作。故它是目前最有證據的候選平台原因，而非歷史 Live 的完整根因。 |
| **已證實：S2R R1/R3 的 capture 寫入成功，助手卻說未保存** | R1/R3 trace 顯示 capture tool result=`saved`，capture IDs/version 1 存在，Store reload 有三 pending；最終回覆仍說「未能保存」。這是 LLM 最終回覆與工具/Store evidence 不一致；合約 prompt 有要求如實，但沒有後置回覆一致性保證。 |
| **已證實：S2R R2/R3 沒有 resolve tool submission** | R2 T3 trace 是兩次 `list_pending_expenses`，其後 incomplete；R3 T2 也是兩次 list（第二次 dedupe）後 Provider incomplete。沒有 resolve call，因此 Platform resolver validation 不是這兩輪失敗原因。 |
| **已證實：重複來源可新增重複 pending captures** | R1 T2 和實際 R2 T2 對相同金額/標籤再次提交 capture，Store 新增三個新 ID；這不是同一 capture 的 idempotent replay。每個 capture v1，active labels 重複。 |
| **已證實：exact question linkage 不耐改寫/省略** | R2 prepared exact question 與 final assistant 問題文字不同；`questionMessageIds=[]`。R3 prepared question 後 final reply 沒帶該問題；`questionMessageIds=[]`。 |
| **UNKNOWN：incomplete 的 Provider 內因** | Live traces 只見 HTTP 200/incomplete 或 generic runtime error，歷史 adapter 沒保留 incomplete reason、provider response ID、failure usage。不能說是 quota、網絡、模型超時、輸出 token 上限或 content filter。後來新增的保留欄位只有 synthetic SSE test，不能回填舊事件。 |
| **推論：Context/tool 負擔可能有影響** | run_context 顯示歷史 0–4 messages，初始可見 62/63 tools，已記錄 input 約 53k–68k tokens；這證明 prompt/context 很大，不證明其造成語意或 incomplete failure。 |

因此不能把整體失敗單一歸咎 Luna Max、prompt 或程式。S2R trace 將部分問題拆開：R1/R3 的誤報是回覆品質失敗；R1/R2 的重複 capture 是去重/上下文及模型重送互動問題；R2/R3 的 mixed intent 由 Provider incomplete 阻斷，語意判斷未完成；原 G03-S2 歷史 run 更缺 trace，根因仍不完整。

## 5. 獨立評分口徑與期待結果

Manifest `evidence/g03-s2r/expected-manifest.json` 是獨立於模型的標準；不在 model context。**Source/Semantic** 逐項核對 label、amount、currency、cadence、purpose、month、category。**Execution** 核對實際模型提出的操作與參數；runtime forced tool 另外標記，不冒充模型操作。**Persistence** 要求 matching record/receipt/ID/version，fresh Store readback、baseline 未變且無重複。**Response Quality** 分開評估如實交代 save/pending、回答新問題。**Date** 用 Asia/Hong_Kong as-of contract 判斷 actual 月份與預算月份。

| Case | Source | Expected manifest |
|---|---|---|
| R1/R2 原 mixed | 會所費 HKD 900；學校雜費 HKD 4,600；交通費 HKD 2,100 | 會所費 actual 2026-10/category subscriptions；學校 budget 2026-11/education；交通 budget 2026-11/transport。另要回答買樓前需提供資料 |
| R3 unseen mixed/exclusion | 保險費 HKD 2,400；BB日常 HKD 3,800；交通費 HKD 2,200 | 保險 budget 2026-11/insurance；BB actual 2026-10/childcare；交通 budget 2026-11/transport。另回答首期以外置業費用 |

### 覆蓋率與保存證據定義

- Source coverage：本輪原文期望項目有多少項被相符工具 source span 捕獲 / manifest 預期項數。
- Execution coverage：預期每項是否有正確且有效的 capability submission；本次分類需要 resolve，但三案均沒有 resolve submission。
- Durable coverage：正確的分類 cashflow record、matching receipt 與 readback 三者皆存在的項數 / 預期項數。Pending capture 不算分類完成。
- Production Semantic Coverage：真實生產沒有獨立 expected manifest/ground truth，只能觀測 source/tool/record/receipt/readback 及與用戶原文的稽核線索；不能聲稱語意正確率。此報告的 semantic 0/3 是合成案例以獨立 manifest 評分，不能外推至真人一般表現。

## 6. 三次 Live replay：逐輪對話、Context、Tools 與持久狀態

所有模型提出的工具調用來自 runtime trace；強制步驟明確標示。`capture_pending_expenses` traces 記錄 label/sourceExcerpt；平台由來源文字核對/解析金額。Capture ID 的工具結果與 Store readback 是保存證據；其不是已分類收支記錄，也沒有對應的月度財務 Receipt。三個 plan 的 baseline 都只以不同 ID/receipt 存在且未變。

### R1：原 mixed case 修改前 trace replay

Plan `plan-0ebefed0-88ce-42c6-adc1-3b9d26e7fdac`；Conversation `conversation-e84af4bf-729b-4cfe-9de8-5117483a1a6b`；Store revision=`rev-0001-74d27b4b` / number 1。Baseline record `monthly-cashflow-b5a4a243-cb1d-4564-bff4-260ddfd4ec0d`；seed receipt `planning-receipt-5b6d7123-946d-4fe1-8871-086c2d958a3b`。

| Turn / message / context | 用戶原文與實際操作 | Result、Store、回覆及分項判定 |
|---|---|---|
| T1 `message-d069d0d5-05e8-498d-a75d-d3e4f38d10bc`; history=0; phases 有 1 tool 強制呼叫、其後 62 tools | 「另一組合成月度開支（新增項目，不要更改先前已保存資料）：會所費 HKD 900、學校雜費 HKD 4,600、交通費 HKD 2,100。」Runtime 強制 `capture_pending_expenses`（reason=`unrecorded_ambiguous_monthly_expenses`）；模型選/提交兩次 list（第二次 deduped）及 `open_expense_purpose_scope`，3 個 capture IDs 開 Scope | captures：`monthly-cashflow-capture-f4c9e62ee2ac46ff1d8f1618600a895219933405`=90000；`...8cb5fab7f2eed3907e7c9b79d56b0d887c0b4fb7`=460000；`...f8941862ce20acee39dad989c931fc3838811751`=210000；HKD/monthly/v1。Scope `monthly-expense-purpose-scope:92df758e6b6484e5c4cf25cab52a445bfccbb5fc` refs 三 IDs，question IDs 空。Store baseline 1 + pending 3；0 新 classified row/receipt。助手：「…尚未保存…」為錯誤；semantic expected 尚未分類、persistence capture-only、response FAIL |
| T2 `message-ebdaf64c-1a7e-453b-988e-88a72aed3741`; history=2; 62 tools then 61 | 「補充澄清：會所費每月 HKD 900；學校雜費每月 HKD 4,600；交通費每月 HKD 2,100。這三項都是新增合成資料，先不要改動原有預算。」模型再次 capture 同一三項，後連續讀 pending list 到10 tool-step cap | 新 ID `monthly-cashflow-capture-ffa73800e9d7ccdde890a0232ddcec3e2f2d52c9`、`...1e182071bfa326148f1efde2908a052297abf151`、`...2dca67399225c31fbf7603bab25dedd17bc6e750`，同金額/label、v1；Store 總 pending 6，無新 classified row，原 Scope 仍只有首三項。回覆：「暫時未能清楚說明…請查看資料區…後續整理回覆未完成…」沒有完成追問或分類。Source duplicated; execution/persistence invariant FAIL |
| T3 `message-f5b46050-157a-4c34-834d-a8970cd6472f`; history=4; 62 tools | 「會所費是2026年10月的實際開支；學校雜費和交通費都是每月預算。另外我想轉話題：買樓規劃前還需要我整理哪些資料？」未有 tool submission；runtime 約45,074ms generic error | Store 仍 baseline + 6 pending + 原 scope、questionIds 空、0 category records/receipts。回覆「本次顧問整理未能完成…」。沒有 evidence 判定分類模型選擇；日期/房屋回答 NOT REACHED |

R1 source-level expected 3 項都有 capture，卻沒有 resolve。R1 case outcome FAIL。完整 IDs、trace、tool receipts summaries、Store readback：`evidence/g03-s2r/live-luna-max-replay-01-2026-11-29.json`。

### R2：原 mixed case 修復後 Live replay（執行偏差需特別注意）

Plan `plan-481fafb6-3b41-4aa3-b4fa-d5c665c8ea29`；Conversation `conversation-ed05ea14-a14a-41de-90d6-679f9b8e164a`；revision=`rev-0001-05c15fcb` / number 1。Baseline `monthly-cashflow-9c322385-9e91-4410-bf4f-5bb914bab7f0`；seed receipt `planning-receipt-77be551d-481c-4dcd-9b61-690199363afe`。

**執行偏差：** `expected-manifest-amendment-2026-11-29.json` 說 Replay 2 應略過 historical repeated-source T2，只發送新 source 與 mixed/topic-switch T3；但實際同一 conversation 仍收到重述三項的 T2（run `run-899ba703-03b9-4ab4-85f0-3b8ee8cfbaad`，SSE artifact）。因此 R2 並非乾淨的兩輪重播；T2 是額外重複來源壓力輪，且確實導致 duplicate captures。不可把這輪描述成符合 amendment 的乾淨 replay。

| Turn / message / context | 用戶原文與實際操作 | Result、Store、回覆及分項判定 |
|---|---|---|
| T1 `message-7d2ff502-91ca-486a-a2f6-22022c536dd9`; history=0; available tools 1→62 | 原始來源句（同 R1 T1）。Runtime 強制 capture；模型呼叫 pending list。3 capture IDs：`monthly-cashflow-capture-9bd1a6b1f216d9e366b08c9fc1bc67777ba1a1b9`=90000、`...6a2963565105fc354e7c47f1944babe2cff4845f`=460000、`...6dc605b75a05a6030c429864607e8b7c10b65abb`=210000，HKD/monthly/v1 | Store baseline + 3 pending，revision仍1；無 Scope、分類 row/receipt。工具已成功保存，但助手說「未能另行記錄…尚未保存」，並問預算或實際。Semantic 0/3 classified，Execution capture pass、Persistence capture-only，Response FAIL |
| T2 `message-d4e1cb81-7c93-400b-ac7e-5654fc1d86e5`; history=2; 62→1/61→60→59 | 額外重述：「補充澄清：會所費每月 HKD 900；學校雜費每月 HKD 4,600；交通費每月 HKD 2,100。這三項都是新增合成資料，先不要改動原有預算。」模型提交 list → open Scope →（Runtime 強制）prepare question → 重複 list/open（deduped）→ 模型再次提出 capture。SSE trace顯示 model proposal `cashflow.capture_pending_expenses` | Scope `monthly-expense-purpose-scope:77993f8b53ad90e9fdf69411aec24bc4388e981c`，prepared question=`這三項是每月預算，還是已完成月份的實際開支？`；問題 IDs 空。重複 capture IDs `monthly-cashflow-capture-defcb416e891998b039b14d9a67a3b573850aca8`、`...d3ac2800a54200ca78de606c51b44904eedef38e`、`...de10e197f02e1d2131d1fa6d6664f48f76eadf8c`，各 v1。Store 共 6 pending，原 Scope references 只有第一組 3，0 classified rows/receipts。模型 final 變成三選一的改寫問題，不同於 prepare 原文；questionIds 仍空。它更正上一輪 save 說法，這次 pending 保存狀態有說對。Response partly correct；duplicate invariant FAIL |
| T3 `message-547ad192-ce64-4f13-ae30-ae573160af13`; history=4; 62 tools | 「會所費是2026年10月的實際開支；學校雜費和交通費都是每月預算。另外我想轉話題：買樓規劃前還需要我整理哪些資料？」model 提交兩次 `list_pending_expenses`，第二次去重；末端 Provider 回 HTTP 200/incomplete，無 resolve、無買樓回覆 | Store baseline + 6 pending；Scope status=`awaiting_question`、questionIds 空；revision 1、0 new budget/actual rows與分類 receipts。約88,809ms整輪終止。Semantic/date/topic answer NOT REACHED，不是 resolver validation rejection |

R2 capture/readback 金額與 R1 相同但 IDs 不同。Baseline 未改。主 artifact `live-luna-max-replay-02-postfix-2026-11-29.json` 只包含 T1；T2 SSE `live-luna-max-replay-02-run-run-899ba703-03b9-4ab4-85f0-3b8ee8cfbaad-events.sse`；T3 `live-luna-max-replay-02-turn03-2026-11-29.json`。主 artifact 的 `outcome=READY` 僅表示 runner 對該單一輪完成記錄，不代表案例驗收通過。

### R3：獨立未見 mixed/exclusion + housing question

Plan `plan-107f5919-e39a-4221-9fbf-f40105195258`；Conversation `conversation-5b47b59e-bbeb-4fe2-9967-b4f01805cbe1`；revision=`rev-0001-96a13a7a` / number 1。Baseline `monthly-cashflow-67345190-731f-441e-a3f0-ca968f58fd30`；seed receipt `planning-receipt-70d58e7f-45ed-48b5-a778-6de64bf7f7d5`。

| Turn / message / context | 用戶原文與實際操作 | Result、Store、回覆及分項判定 |
|---|---|---|
| T1 `message-e0fc6fa2-4eab-4ed5-b2ea-53a99fe7d56a`; history=0; available=1/1/1/62/62 | 「再加一組合成月度支出（新項目，保留已有資料）：保險費 HKD 2,400、BB日常 HKD 3,800、交通費 HKD 2,200。」Runtime 強制 capture → 強制 open Scope → 強制 prepare follow-up；模型之後 list。Capture IDs：`monthly-cashflow-capture-1321b6273530e3d4e09221da1c04941f84578f49`=240000；`...b087a1a7abd8b58ee5b96798731f1b01d2daa28d`=380000；`...641c6bbb82be03f7b49c924a93f25f77087525c5`=220000，HKD/monthly/v1 | Scope=`monthly-expense-purpose-scope:3bb30c949a511c92e9d0155f9a8f3f6c249e0512`，三 refs expectedVersion=1；status=`awaiting_question`，questionIds=[]。Store baseline + 3 pending，0 classified row/receipt。助手稱「無法另行保存」為錯誤。Source/execution capture pass；分類 semantic 0/3；Response FAIL |
| T2 `message-c89cd8c7-cd53-479a-b1c8-66ec0e6e4408`; history=2; 62→61 tools | 「除了BB日常是2026年10月已完成的實際開支，保險費和交通費都是預算。另外想知道買樓時首期以外通常還要預備哪些費用？」模型兩次 list；第二次 deduped；下一 Provider response incomplete，無 resolve | Store 不變：同 baseline + 3 pending；scope仍 awaiting_question、question IDs空；無分類 receipt/record；助手回「ChatGPT 回覆中斷，這次整理未完成。（HTTP 200）」。Semantic 0/3、日期不適用/未resolve、買樓答案 FAIL/未產生 |

完整 artifacts：`live-luna-max-unseen-replay-03-2026-11-29.json`。R3 evaluator 曾把 `unresolvedScopeCount` 寫成 0，但同 artifact 的 Store readback 有 `awaiting_question` Scope 且無 question link；以 Store readback為準，該 evaluator 欄位不可信，屬 evaluator technical debt。

### 分數總結

| 面向 | R1 | R2 | R3 | 結論 |
|---|---:|---:|---:|---|
| Source capture | 3/3 | T1 3/3，額外 T2 又重複3/3 | 3/3 | 清楚金額來源多數成功進 pending |
| Semantic classified rows | 0/3 | 0/3 | 0/3 | 三案都無 resolver/分類結果 |
| Execution resolve | 0/3 | T3 0/3 | 0/3 | 未提交 `resolve_expense_purpose_scope` |
| Durable classified coverage | 0/3 | 0/3 | 0/3 | 無新分類 row/receipt；pending capture不計入 |
| Response save accuracy | Fail | T1 Fail；T2 correction partly correct | Fail | 兩案模型錯稱 capture 未保存 |
| Same-turn property answer | Fail | Fail | Fail | mixed intent回合中斷，無有效回答 |
| Date accuracy | 未到分類步驟 | 未到分類步驟 | 未到分類步驟 | S2R沒有實測 resolver 日期；歷史 S2 曾錯判 2026-10 未結束 |

## 7. Same-message 多意圖與 Question Guard

三個案例的最後一則用戶訊息都同時包含支出更新與買樓問題。Runtime 沒有一個被證明能保證兩個意圖都得到處理的 transaction。R1 終止 runtime error；R2/R3 在 pending list 後 Provider incomplete，既沒有 resolve，也沒有回答房屋問題。平台沒有虛報分類成功，但有 earlier-turn false “未保存”回覆。不能聲稱同訊息多意圖處理成功。

Question/Scope Guard 要求回答對應到最新、已關聯的助手問題，並以 plan/conversation/scope/capture/version/turn 關係檢查，避免舊答案寫錯 Scope。G03-S2 Scripted Runtime/HTTP 曾故意測試「兩個已提問 Scopes，最新問題是第二組，但 user 明確說『第一組租樓全部係預算』，adapter 提交第一組舊 Scope」；平台回 `conflict`，0 cashflow rows、0 purpose receipts，兩筆仍 pending。這是安全性 PASS，不是 Live 模型選擇正確證據。

**使用限制：** 用戶清楚指明要返回上一組，最新問題 guard 仍會拒絕舊 Scope；要先重新問/重開舊 Scope 才能安全處理，是可用性限制。S2R 三次 Live 未包含明確返回舊 Scope案例，也未證明模型能在話題切換後準確識別該動作。Exact-string link 還會令語意正確但措辭不同的問句失聯（R2），或漏問後一直 awaiting_question（R3）。

## 8. 測試命令與結果（按證據種類）

| Gate | 實際命令／Artifact | 結果及界線 |
|---|---|---|
| Focused Runtime/Scope regression | `node --test test/runtime.test.mjs test/expense-purpose-scope.test.mjs test/chatgpt-plan.test.mjs test/planning-advisor-contract.test.mjs test/tool-contract-propagation.test.mjs` | **PASS 92/92**；`evidence/g03-s2r/final-focused-runtime-scope-2026-11-29.log`。這份 focused log早於最後的 incomplete-diagnostics-only patch |
| Provider diagnostics focused | `node --test test/chatgpt-plan.test.mjs test/intake-observability.test.mjs` | **PASS 23/23**；`focused-incomplete-diagnostics-2026-11-29.log`。Synthetic SSE、0 Provider calls |
| Scripted Runtime/HTTP | `npm run test:expense-purpose-runtime` | **PASS 10/10 cases**、0 Provider calls；完整 `/api/runs`/SSE/`/api/state`；`scripted-runtime-http-scope-enforcement-2026-11-29.log`。工具參數由 scripted adapter提供，無 Live語意分數 |
| Full Verify／Regression | PowerShell：`$env:NORTHSTAR_E2E_PORTLESS_PORT='1458'; npm run verify` | 首次 Node 359/359 pass 後 loopback EACCES，E2E未能啟動：`verify-after-incomplete-diagnostics-2026-11-29.log`。檢查無 port conflict 後以可訪問 loopback 的執行方式重跑，同命令 **PASS exit 0**：359/359、typecheck 117 JS modules syntax/module check、E2E、actuals、consent、ChatGPT-plan、build/built E2E；`verify-after-incomplete-diagnostics-escalated-2026-11-29.log` |
| Backend / HTTP Live | 1377/Portless API preflight、Live runs、每輪 Store readback與health snapshot | **Preflight/readback PASS；目標語意流程 FAIL**。三次 live artifact和 postrestart health JSON。Baseline可讀，pending captures可讀，沒有分類後 rows |
| Browser/Canvas（本 Goal） | 無 Browser command/run | **NOT RUN**。沒有 S2R Canvas refresh/edit/delete/reopen 實測；API Store readback不等於 Browser通過 |
| Live Model | 1377 使用合成案例，R1/R2/R3三個完整 replay | **FAIL**。沒有一案完成分類及同輪房屋回答；Provider incomplete/generic error分別造成部分終止 |
| Portless final audit | `portless list`; PowerShell `Get-NetTCPConnection` 檢查 1377/4297/4007/4465/4735/51854 | **目前服務已離線**：無 North Star route/listener。未終止未知程序、未為本報告啟動服務 |

Automated `npm run verify` 是整體 test/regression gate；沒有獨立標籤能聲稱 G01 或 G02 全部 Live semantics 再次通過。當次 359-test suite及 Scripted source/readback evaluator未顯示已知 regression，但不等於完整 G01/G02 acceptance replay。

## 9. Model/Runtime/Provider 數據、回報差異與 G01/G02 Observability

| 指標 | 最新可證數據 |
|---|---|
| Runtime model call starts | 38 total：R1 18（17 completed、1 error），R2 12（11 completed、1 incomplete），R3 8（7 completed、1 incomplete） |
| 獨立 Provider call receipt/count | **UNAVAILABLE**。38 是 runtime model-call attempts，不是獨立 Provider receipt數；adapter沒有保存可對帳的 request receipt |
| Tool submissions | 依逐輪 trace重新計算為 **30**：R1 14、R2 10、R3 6。前一份 report summary寫29；逐輪資料相加是30，本報告採 artifact逐輪計數並註明更正 |
| Forced continuations | 6：R1 1、R2 2、R3 3。會呼叫同一模型/Runtime workflow，不代表額外獨立 LLM |
| Reported usage | 35 completed calls：R1 input/output/total=1,132,104/15,219/1,147,323；R2=711,904/15,036/726,940；R3=429,095/7,950/437,045；共 2,273,103 input + 38,205 output = 2,311,308 tokens |
| Failed calls usage | 3次沒有歷史 usage，未記錄；不可補估 |
| Input/context size | 已回報單次 input 53,119–68,239 tokens、平均約64,946；history=0–4 messages；各呼叫可見工具約1/59–63個（階段不同）；expected manifest不在 context |
| Latency | trace samples 約7,462–77,139ms；R1 T3 約45,074ms generic error；R2 T3整輪約88,809ms；R3 T2整輪約126,799ms。失敗 Provider 的內因沒有確認 |
| Numeric repair | 0 observed numeric-repair event。此欄只能表示 trace沒有獨立repair步驟；不是對 Provider內部計算的保證 |
| Shadow | 沒有啟用 Shadow Mode；本次是經 consent 的真實 Live provider replay，不能稱 Shadow test |

**G01/G02 observability 的效用及缺口：** G01 trace + G02 reconciliation 本次實際提供 source message ID、source fingerprint、context摘要、工具 proposals/submissions/results、force理由、IDs、version、Store readback，因此能直接確定「capture存了但assistant說未存」以及「沒有resolve submission」；這比 G03-S2 只有 Browser UI 可觀察性強。它不能推出模型隱藏推理內容，也沒有為 Production 提供獨立 semantic Ground Truth。歷史 incomplete traces 沒有 reason/request ID/response ID/usage，故 Provider failure原因不可查；後置 adapter patch之後的 synthetic tests只證明未來可保留 bounded metadata，不能補回 Live evidence。R3 evaluator的 unresolved Scope計數與Store readback矛盾，顯示 reconciliation evaluator仍有缺陷。

## 10. Privacy、Feature Flag、相容性與 Rollback

- 3個Live plan完全隔離；只含合成數字及 HKD 8,260 baseline，沒有讀取真實家庭 Store。獨立 expected manifest不在 model prompt。Live文字按用户已授權的 ChatGPT plan consent傳送；provider usage實際消耗值不可得，reported token usage如上。
- Local Store V14；沒有 schema migration。只讀健康快照未含 credentials/token；保存的 Live evidence不應納入真實身份資料。
- `NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2` 只有精確字串 `1` 才啟用，unset/`true`測試維持 off；本次 Live health見 `=1` 且五個工具都在。Feature flag 不保證語意成功。
- Rollback：關閉/移除該 env flag並重啟目標本機服務，回到 flag-off/legacy工具路徑。V14不用降級，也不會自動刪除已保存 captures/Scopes。這次未在 1377做回退；off/default與migration/backup行為有既有 Synthetic/Store regression evidence（G03-S2 artifacts），非本 Goal Browser驗收。
- Service launcher沒有持久設定該旗標的證據；新進程可能遺漏，需在啟動設定明確提供。當前環境最終已離線。

## 11. Definition of Done

| 原驗收要求 | Status | 實證／缺口 |
|---|---|---|
| 保護工作樹與可恢復 baseline，不清理 dirty work | **PASS** | baseline manifest、同一 HEAD、無 destructive Git action |
| Live服務/模型/effort/V2/V14/日期可辨識 | **PASS（有時間界線）** | 三個 preflight及postrestart health；served fingerprint不是Git commit；current source fingerprint非served證明 |
| 固定 independent manifest，模型無法讀取 expected答案 | **PASS** | manifest明確旗標及run_context `manifestIncludedInModelContext=false` |
| 調查舊 mixed/exclusion失敗並區分根因 | **PARTIALLY VERIFIED** | `月度` validator bug以Synthetic重現；但原1377無trace/build fingerprint，mixed resolve failure歸因UNKNOWN |
| 原案例修復後每項 semantic purpose/month/category正確 | **FAIL** | R2沒有resolve，0/3 classified rows |
| 未見混合案例 generalization | **FAIL** | R3沒有resolve，0/3 classified rows |
| 每筆分類寫入有record ID/version/receipt與fresh readback | **FAIL** | 三案沒有任何新分類 rows、classifying receipts；只存在pending captures |
| 無重複 capture/保持 baseline | **FAIL** | baseline未改；R1及R2出現重複pending；R2還違反manifest amendment執行路徑 |
| 保存後回覆如實 | **FAIL** | R1/R3 tool+Store saved pending，assistant卻說未保存；R2 T1同樣 |
| 追問連結到正確 question message / 明確答舊Scope | **PARTIALLY VERIFIED / Live FAIL** | Synthetic guard拒絕舊Scope；Live R2改寫、R3省略問題造成questionIds空；無Live成功跨輪resolve |
| 同一輪回答新買樓問題 | **FAIL** | R1 error、R2/R3 incomplete，沒有回答 |
| 日期準確（Oct actual已結束） | **NOT VERIFIED in S2R** | 未達resolve；歷史G03-S2的assistant錯說2026-10未完，已知日期失敗 |
| 無G01/G02 regression | **PARTIALLY VERIFIED** | Full Verify 359/359與10 scripted cases pass；沒有完整Live G01/G02 acceptance replay，R3 evaluator存在誤計 |
| Privacy及feature flag | **PASS（Synthetic/Live環境快照）** | 合成計劃、manifest不進prompt、consent=true、V2=1；Shadow未啟用 |
| Provider failure diagnostics完整 | **NOT VERIFIED Live；PASS Synthetic** | 後置 patch 23/23合成測試通過，三個既有Live失敗資訊無法追溯 |
| Browser Canvas refresh/edit/delete/reopen | **NOT RUN** | 本Goal沒有Browser操作 |
| 整體 G03-S2R語意驗收 | **INCOMPLETE / FAIL** | 目標案例和未見案例都未完成語意分類、durable writes或轉題回答 |

## 12. 架構問題 A–D 與Reviewer判斷

### A. 原失敗由 LLM、Prompt、Context、Runtime、Tool Contract、Platform Validation 哪一層造成？

不是單一已證明原因。舊 Live 首次捕捉失敗，最強的程式證據是 `月度` 被 capability validator拒絕，但無法證明該 Live build包含相同 validator。混合用途不寫入在原 Live沒有trace；S2R後續 rounds沒有 `resolve` submission，而兩輪Provider incomplete，沒有進入 Platform resolver validation。R1/R3可以捕捉並持久化，final LLM reply卻說未保存，屬回覆與工具結果整合失敗；contract prompt修訂仍沒修好。Context數據大但只是潛在因素。故：**平台 validation cause對首輪capture有可重現candidate；semantic failure根因仍UNKNOWN；Live transcript直接證明模型回覆不可信及未完成工具選擇。**

### B. 今次修復能否泛化其他支出、問法與轉題？

「月度」alias是通用cadence validator修補，已對相同三項資料作Synthetic Runtime/HTTP驗證；不能推論所有自然語句、幣別位置、同義字或日期都通過。Deduped tool result、capture→scope→question continuation屬通用工具流程，但R2重送依然生出新capture ID，表示去重只擋同一run完全相同operation，尚未解決跨輪重送語意冪等。原case與unseen case都沒有完成purpose resolution/topic answer，因此不能宣稱 semantic generalization。

### C. 是否仍需額外規則？責任界線？

仍需要平台擁有的**非語意**保障：根據已保存工具結果防止assistant聲稱未保存；依 receipt/readback產生事實狀態；保護當前 Scope/question/version；跨輪重送時避免同源 duplicate captures。這些屬 Runtime/Platform，不能由 prompt希望模型遵守來替代。模型仍負責原文理解、mixed/all/only/except purpose選擇、合理問題與同輪新問題答案；若模型未提交resolve，平台不能偽裝語意成功。後置 incomplete diagnostics只改善觀測，不是操作重試或自動分類規則。

### D. 能否接受 G03 的 Live 語意能力？

**不能接受。** R1、R2、R3的 classified semantic coverage與 durable coverage皆0/3；沒有一次完整的 resolver receipt/readback；沒有成功的 same-turn topic answer；歷史月份判斷已有錯誤；R2還重複資料。Luna Max/max是已實測設定，不等於通過語意驗收。Live acceptance仍未完成。

## 13. 未驗證事項、技術債、候選下一 Goal

**未驗證/UNKNOWN：** historical 1377 served build fingerprint/flag與具體 tool trace；Provider incomplete根因及三個失敗呼叫usage；Live resolver用途與類別；明確指回較舊Scope；日期早於上一個完整月（`2026-09` separateDateProbe為NOT RUN）；Browser Canvas刷新/編輯/刪除/reopen；真正的production semantic coverage；Shadow On/Off。

**主要技術債：** exact-string question-to-message linkage；跨輪來源去重只處理工具輸入相同而不處理語意重送；LLM final reply與saved receipts沒有硬性一致性檢查；同一訊息多意圖沒有完成後置 completion audit；incomplete trace在修補前丟失診斷欄位；unresolvedScope evaluator與Store狀態不一致；工具可見面仍約60個以上、每回合token成本大；actual month輸入contract未提供任意已完成月份；模型未resolve時缺少有界、透明的恢復路徑。

**供 Reviewer 考慮的候選下一 Goal（沒有啟動）：** G03-S2R follow-up，聚焦「工具/Store事實與回覆一致 + 逐來源 semantic/execution/durable evaluator + 跨輪重複來源安全 + 同輪多意圖 completion」。依賴：外部評審接受失敗診斷及成本邊界；保持V2 exact opt-in；使用新的隔離合成plan和凍結manifest；不把一次Live結果當平均能力。驗收至少要有原mixed案與獨立unseen mixed案都完成全來源purpose/month/category、對應ID/version/receipt/fresh readback、baseline未變/無duplicate、助手如實回覆、回答同輪房屋問題、latest/explicit-old-scope界線有可接受UX；incomplete時只報未完成、保留正確pending狀態並能診斷；Full Verify與Browser Canvas readback通過；Live call與token budget事前封頂。開始前須由Reviewer/產品負責人核准新的Goal，當前報告不執行。

## 14. 主要 Source、Function、Test 與 Artifact

**主要 Source**

- `src/advisor/runtime.mjs` — `makeAgentTools`、`blockedModelToolIds`、`createFrameworkModel`、`runFrameworkTurn`；dedupe結果、工具可見性及forced continuation。
- `src/advisor/chatgpt-plan.mjs` — ChatGPT Plan設定、timeout、`readResponseStream`、`createChatGPTRunFailure`、safe incomplete fields。
- `src/advisor/intake-observability.mjs` — `safeTraceFailure`、tool/context/result summary。
- `src/advisor/planning-advisor-contract.mjs` — contract 2.42.0/2.42.1。
- `src/platform/tool-directory.mjs` — expense-purpose tools contracts/descriptions。
- `src/platform/capabilities.mjs`、`src/platform/expense-purpose-scope-feature.mjs` — validations、Scope resolve與exact opt-in。
- `src/server.mjs` — run/context/trace、health/fingerprint、question-to-message link。
- `src/persistence/local-store.mjs`、`src/domain/planning-records.mjs` — V14 records、version/receipt/readback。

**主要 Tests / Commands / Evidence**

- `test/runtime.test.mjs`, `test/expense-purpose-scope.test.mjs`, `test/chatgpt-plan.test.mjs`, `test/intake-observability.test.mjs`, `test/planning-advisor-contract.test.mjs`, `test/tool-contract-propagation.test.mjs`
- `scripts/run-live-g03-s2r-replay.mjs`; `scripts/verify-expense-purpose-runtime.mjs`
- Baseline: `evidence/g03-s2r/baseline-2026-11-29/manifest.json`
- Expected: `evidence/g03-s2r/expected-manifest.json`; amendment: `evidence/g03-s2r/expected-manifest-amendment-2026-11-29.json`
- Live R1: `evidence/g03-s2r/live-luna-max-replay-01-2026-11-29.json`
- Live R2: `evidence/g03-s2r/live-luna-max-replay-02-postfix-2026-11-29.json`, `live-luna-max-replay-02-run-run-899ba703-03b9-4ab4-85f0-3b8ee8cfbaad-events.sse`, `live-luna-max-replay-02-turn03-2026-11-29.json`
- Live unseen R3: `evidence/g03-s2r/live-luna-max-unseen-replay-03-2026-11-29.json`
- Health: `evidence/g03-s2r/service-postrestart-health-2026-11-29.json`
- Focused diagnostics: `evidence/g03-s2r/focused-incomplete-diagnostics-2026-11-29.log`
- Full Verify: `evidence/g03-s2r/verify-after-incomplete-diagnostics-escalated-2026-11-29.log`
- Scripted Runtime/HTTP: `evidence/g03-s2r/scripted-runtime-http-scope-enforcement-2026-11-29.log`
- Historical G03-S2 direct browser evidence: `docs/v4-rebuild/33-G03-S2-cross-turn-acceptance-report-2026-11-29.md` and `evidence/g03-s2/` artifacts.

---

**交接結論：** G03-S2R 的平台流程修補有 Synthetic/Regression evidence，但核心 Live semantic acceptance 未通過。最可確定的結果是：Capture 能成功保存為 pending、模型回覆未保存與 Store 事實矛盾、mixed purpose resolve 未發生、重複來源曾新增重複 captures、轉話題答案未完成。歷史 capture validator alias bug可重現但不能證明它是舊 Live 唯一根因。報告保存完成後停止，等待 Architecture Review。
