# North Star V4 — G02-R2 Snapshot & Execution Report

**用途：** 供外部 AI Architecture Reviewer 獨立閱讀的自包含交接；不要求讀取 Codex 對話。  
**Goal ID：** G02-R2 — Coverage Metrics & E2E Acceptance  
**Snapshot：** 2026-11-28 20:55（Asia/Hong_Kong）  
**技術完成狀態：** **PARTIALLY VERIFIED**  
**產品狀態：** G02-R2 的可用 Offline、Regression、Backend、Store、Canvas、Privacy、Shadow A/B gates 已有實測證據。Live INT-17 和 G02-MIX-01 未執行，因隔離服務的 ChatGPT 用量連線未啟用；不可宣稱 Live 通過或 G02 完全驗收。  
**G03：** 未開始；工作停在等待 Architecture Review。  
**範圍：** 沿用 G02-R1 dirty worktree；僅使用合成資料。未更改 financial Store schema、財務寫入路徑、顧問正常回覆、GPT‑6.1 Terra / low、10-step tool cap。沒有 commit 或 push。

## 執行摘要

G02 的資料責任界線維持：LLM 負責解讀一般語言並提出 tool arguments；平台驗證工具輸入、執行 capability、管理版本／冪等及持久化；LocalStore 是財務資料真實來源。G01 Trace 記錄 run 觀察；G02 是 read-only Shadow reconciliation，不寫 Store、不控制 LLM 回覆。

R2 修正了 manifest coverage 的計算方式：每個獨立 expected item 直接分別對照 Source span、Observed Proposal、Tool Submission、Execution result、Durable Store 及 Store semantic readback。所有 stage 使用 manifest expected item 數作相同分母。後期寫入失敗不會把前期已觀察證據抹去；來源存在但沒有 proposal 會明確標示「有來源但未觀察到提議」，並寫明「無法判斷模型是否理解」。數量及順序不再可作逐筆成功證據。

可重現證據顯示：25 個專項 reconciliation tests 通過；全套 npm test 為 342 passed / 0 failed；npm run verify 退出碼 0；真 LocalStore + Portless HTTP 的 Shadow on/off 最終回覆及財務結果一致；Canvas refresh、edit、delete、reopen 後 API 與磁碟 Store readback 一致。兩個指定 Live 案例沒有發送任何 prompt：provider preflight 回報 modelConnected=false、usageEnabled=false。故語意盲評分數、Live token usage、Live latency 均 unavailable。

G02-R1 的既有交接仍可參閱 [28-G02-R1 External Review Snapshot](28-G02-R1-external-review-snapshot-2026-11-28.md)。本報告補上 R2 的 coverage、Backend、Canvas 及 Live preflight 證據，並明確保留未驗證範圍。

## 證據標記與限制

- **本次實測：** 本工作階段實際執行的測試、Portless HTTP、Store readback、CUA Browser 操作及 Live provider preflight。
- **合成測試：** 獨立 manifest、tool event、receipt、revision、Store fixture；不是 Live model 結果。
- **歷史證據：** G02-R1 report／R1 tests；不當作 R2 之後的 Live 或 Browser 結果。
- **Source inspection：** 以 dirty worktree 現行 source 的 function 和契約作描述；不等同執行證據。
- **架構推論：** 按 source / event evidence 推導，明確標示，不作獨立 provenance 聲稱。
- **NOT RUN / unavailable：** 未執行的 gate 或沒有資料可計算的指標，不代表成功。

所有新增示例金額均來自合成測試案例。報告不重錄真實家庭金額、身份資料、OAuth token 或 DPAPI 憑證內容。

## 1. Goal、Commit、Dirty Worktree 與範圍

### Goal

針對 intake item 建立分階段、可解釋的 coverage；並用 adversarial cases 防止「筆數相同」或「結果順序相同」被誤當成 item 已保存。確認 G02 Shadow 和 off 狀態不改正常 Store writes 或顧問最終回覆，並以實際 LocalStore、HTTP 和 Canvas 操作驗證整合。

### Commit 與工作樹

| 項目 | 證據 |
|---|---|
| Branch | main |
| G02-R2 起始 Commit | 8047f2f016800dc1f62c06da82411a93e94ca6b7 |
| Snapshot Commit | 8047f2f016800dc1f62c06da82411a93e94ca6b7；未建立新 commit |
| Working tree | 122 dirty entries：71 modified、51 untracked、0 deleted；包含 G01／產品先存 WIP、G02-R1/R2 程式及證據 |
| R1 Snapshot 對照 | R1 report 記錄 106 entries：71 modified、35 untracked；其後增加 16 個 untracked R2/helper/evidence artifacts |
| Git 動作 | 沒有 reset、clean、整檔還原、commit 或 push |

G02-R1 與 R2 都在同一 HEAD 工作；baseline JSON 只保存狀態和雜湊，沒有乾淨的前版 source tree。因此可以比較 R1 report 中列出的雜湊，但不能由 Git HEAD 重建所有共享 dirty files 的逐行 Before diff。R2 專屬差異只歸屬以下明確功能和測試，不將整個 dirty file diff 算作 R2。

### R1 Snapshot → R2 Snapshot hashes

| 檔案 | R1 Snapshot SHA-256 | R2 Snapshot SHA-256 |
|---|---|---|
| src/advisor/intake-coverage-reconciliation.mjs | a766cba73e0f38e2f1caed221b32dafdff1dccc0526a285b6198aadab365701d | 0913E4286D59A99FF5EFECCE03DEF4FEFC0147FFFE52FCE1E035EA8E941DDA14 |
| src/server.mjs | 7f74d24ee5992e76a7e7d9eb5c503a1d36f6555cd8056693aa2d499e6f166e17 | 60F2FB86FA1FC4543EA4546966372FA679754C21F1EDA19E302EC03451D4DEE7 |
| test/intake-coverage-reconciliation.test.mjs | 037f8fb2743a9175521a07073144b068a525a2f7d485f2d84432485c7547a37e | D401848EE259A3797934E0489D73D6DC7E314EE67941838420C98A2DCB16BC16 |
| scripts/verify-g02-shadow-http.mjs | R2 test harness | 7684BC025B0667CCCC3CBB93192320137D4671BD425C36A37A45360443C9102B |
| scripts/serve-g02-canvas-browser.mjs | R2 Browser helper | 85D411A5D92F6B825B184195992018E4FAB79BB9AA825D3FAFF3F1E7A9B97F4D |

Hashes are current dirty working-tree file hashes, not committed artifacts.

## 2. 最新實際架構

```mermaid
flowchart LR
  User[使用者] --> UI[對話 UI / Canvas]
  UI -->|本機 HTTP API| Server[src/server.mjs]
  Server --> Conversation[Conversation Store]
  Server --> Runtime[Advisor Runtime / 10-step cap]
  Runtime --> Model[ChatGPT plan adapter 或本機／synthetic adapter]
  Runtime --> ToolDirectory[Tool Directory / allowlist]
  ToolDirectory --> Capabilities[Platform capabilities]
  Capabilities --> Domain[Domain validation / deterministic finance logic]
  Domain --> Store[LocalStore / records + receipts + revisions]
  Store --> Disk[(本機 plan data)]

  Runtime -->|sanitized events| G01[G01 intake-observability Trace]
  G01 --> Registry[Run Registry / short-lived run events]
  Registry --> G02[G02 read-only reconciliation]
  Server -->|source messages + Store snapshot + getRevision| G02
  G02 -->|diagnostic coverage event| Registry
  Server -->|/api state read| UI
  Store -->|readback| Server

  G02 -. no financial write .-> Store
  G02 -. not added to model context .-> Model
```

### 模組責任

| 模組 | 職責與邊界 |
|---|---|
| public UI / Canvas | 對話、結構化預算表格、財務資料讀取及修改操作；資料透過 Server API 讀寫 |
| src/server.mjs | session／plan／run lifecycle；run 後讀取 conversation source、Store snapshot 和 operation revisions，再發佈 reconciliation diagnostic |
| src/advisor/runtime.mjs | model orchestration、工具選擇／驗證、tool loop；既有 10-step cap 保留 |
| src/advisor/intake-observability.mjs | G01 sanitized proposal/submission/result/failure trace；不是 Ground Truth |
| src/advisor/intake-coverage-reconciliation.mjs | source span、candidate-to-result mapping、receipt/revision/readback、stage coverage 和 manifest evaluator；read-only |
| src/platform/、src/domain/ | allowlist、能力輸入驗證、domain contract 和 deterministic financial logic；不由 LLM 提供權威計算 |
| src/persistence/local-store.mjs | 本機 Store、records、receipts、revisions；G02 沒有新增 Store schema |
| G01/G02 event | 只作診斷及測試；G02 event 不提供模型回答依據，亦不取代 Store |

## 3. 重要程式變更、Before / After、原因及決策

### R1 inherited：逐筆連結、Receipt / Revision 與 fail-closed

| Function / 決策 | Before | After / 架構影響 |
|---|---|---|
| rowMatchesCandidate（reconciliation module 約第 260 行） | 等筆數或結果順序可能產生 ordinal association，欄位相同數量不保證語意相同 | 僅按 candidate projection 的嚴格 own-field equality 比對；多人同額仍需 source span、owner/field semantics 等逐項一致；歧義不連結 |
| linkIntakeItemsToReceipts（約第 328 行） | 結果筆數能匹配不代表 item→row→receipt 是同一操作 | 需要唯一 item/result link；連結的 Record ID 集合必須等同 tool result IDs；建立 per-run proof |
| HMAC proof | 只看 trace 中存在的 ID 容易被錯誤拼接 | HMAC 綁定 toolCallId、itemId、capability、record IDs、receipt IDs、revision、source message/span、semantic keys/digest；key 為 run-local，不進 model request |
| revisionRelationship（約第 550 行） | 只要 receipt / revision 存在就可能被視為關聯 | receipt entity type/id/command、operation revision membership 和唯一 origin revision 必須吻合；receipt/revision 時間相差最多 5 秒 |
| Store readback | Tool response success 可能被直接當成保存成功 | 對 Store 讀回每個 linked ID 並核對 semantic fields、receipt、revision；證據不全時 fail closed |

HMAC 的作用是偵測同一 run 內診斷 evidence 不一致／遭竄改，並確認這些關聯欄位在 reconciliation 中一致。它不由 Store 獨立簽署，因此**不是獨立 provenance**，也不能抵禦擁有程序記憶體或 key 的同一執行環境被全面操控。5 秒窗是 heuristic：時間精度、快速連續操作或多個同命令 revision 可能造成 unexplained，不應放寬門檻來換取較高通過率。

### R2 delta：Coverage stages 相互獨立

| Function / 檔案 | Before R2 | After R2 / 原因 |
|---|---|---|
| mapExpectedEvidenceToStage（約第 997 行） | expected item 的較早 stage 容易被 Store semantic match／最終 actual item 選擇綁住，遺漏來源和已觀察的中間 evidence 可能被後段失敗掩蓋 | 每個 expected item 分別對照 source span、proposal、submission 和 reconciliation item；按 span、item kind、可識別 alias 唯一配對，不靠筆數或順序 |
| evaluateIntakeCoverageManifest（約第 1062 行） | Stage denominator／分子容易受後續語意或保存結果牽連；來源存在但沒被提議的情況不夠清楚 | 所有 stages denominator 使用同一 independent manifest expected item 數；每個 stage 有自己的 numerator / unavailableCount；後 stage fail 不改寫先前 stage 的 evidence |
| Source-only case | 容易被解讀成「模型理解」或「模型忽略」 | 顯示 source_span_present_but_no_tool_proposal_observed_model_understanding_unknown；只聲稱 source 存在、未觀察到 proposal，不推斷模型內心狀態 |
| durableStore / semanticReadback | durable mismatch 可能令整個項目的 earlier stage coverage 變 0 | 依實際 observed stage 分開回報；Store mismatch 會令 durable / semantic stage 失敗，但 Source、Proposal、Submission、Execution 已證據仍保留 |
| recordsByKind（約第 441 行） | Store snapshot 的 object-shaped legacy facts 可能無法列入 reconciliation | 支援 production LocalStore object-shaped planning facts，避免把 row 存在誤報為沒有 |
| server.mjs publishCoverageReconciliation（約第 1848–1932 行） | public Store summary 不含完整 record membership，無法完成 operation revision membership 檢查 | read-only 呼叫 store.getRevision() 讀取被 tool result 引用的 revision，再同 snapshot 對帳；未改 Store contract/schema |
| test/intake-coverage-reconciliation.test.mjs | R1 有 20 個 offline cases | R2 有 25 個；新增各 stage 獨立性、同額多人、Record ID / Store mismatch、missing itemId、partial results、stale edits / version conflict、pending-to-budget lineage 等檢查 |
| scripts/verify-g02-shadow-http.mjs | 沒有 R2-specific real-HTTP A/B evidence | 用 isolated LocalStore 和 Portless HTTP 比較 Shadow on/off 結果及 serialized G02 event |
| scripts/serve-g02-canvas-browser.mjs 的 sampleStore | 早期只輸出 financial facts；無法對帳 Canvas budget row | 增加 monthlyCashflowRecords、receipt、revision chain、Record ID/status/supersedes 和 API-vs-disk equality；只擴充測試觀察，不改 production schema |

### 替代方案

更可靠的長期 lineage 是平台 write capability 在 durable receipt 中保存 sourceItemId / operation ID，並讓 receipt 直接引用 operation revision。這需要變更 capability/store contract 和資料 schema，超出 G02 read-only 範圍，故沒有做。現有 HMAC + receipt/entity/command + revision membership + 5 秒 heuristic 是對既有資料的驗證層，不能稱為資料庫層 provenance。

actuals.record_observation 欠缺和一般 plan write 相同的完整 receipt + plan revision lineage contract；專項測試明確回報 unsupported_by_store_contract 並保持 unexplained。R2 沒有擅改 Actual Store schema，也沒有將它標成 saved。

## 4. Stage Coverage 的定義、分母及能力邊界

當獨立 manifest 有 N 個 expected items 時，sourceSpan、proposal、submission、execution、durableStore、semanticReadback 六項 coverage 全部以 N 為分母。每項分子獨立配對；一個 item 不可因後一階段成功而回頭填補前一階段缺失。

| Stage | 分子定義 | 能聲稱甚麼 |
|---|---|---|
| Source span | Expected source excerpt 在測試用 source messages 唯一定位 | 原文存在於指定 source；不是模型理解證據 |
| Proposal | 能唯一配對到 observed model_tool_proposed item | trace 中看見該項被提議；不等於保存 |
| Submission | 能唯一配對到 tool_call_submitted item | 平台收到並提交該提議 |
| Execution | 該 submitted item 有唯一 terminal tool result 或 tool failure | capability 有結果或失敗；成功與否另看 result status |
| Durable Store | 該 expected item 有經 reconciliation 認證的 Store record／receipt／revision readback；pending capture 只按其 pending 類型回報 | Store 有可追溯的對應資料；不自動代表財務預算已成立 |
| Semantic readback | Store record 的預期語意欄位逐項等於 manifest expected semantic | 測試期望和持久化欄位相符；不代表模型內在理解 |

Coverage stage 的配對分母不會因無 proposal、tool 拒絕、record mismatch 而變小。例：2-item equal-earner fixture 的 proposal、submission、execution、durableStore、semanticReadback 各為 2/2；Source-present/no-proposal case 為 source 1/1、proposal 0/1、submission 0/1、execution 0/1、durableStore 0/1，不能稱模型理解了該項。Store semantics mismatch case 保留 source/proposal/submission/execution 各 1/1，同時 durableStore 0/1、semanticReadback 0/1。

Production 沒有獨立 source/expected semantic Ground Truth 時，source coverage 和 semantic coverage 必須 unavailable。Production trace 可以說「觀察到哪些模型 proposal、哪些已提交、哪些有 result、哪些 Record ID 有 receipt/revision/readback 對應」；若只拿 observed proposal 作分母，最多量化**已提議項目的執行完整度**。不能聲稱模型捕捉了使用者所有財務資訊、知道沒被提議的內容、已理解每段原文，或資料和現實完全相符。對一段未被提議的 Source，能說的是「trace 未觀察到 proposal，模型理解狀態未知」。

## 5. Synthetic Reconciliation 逐項案例

以下 cases 是 test fixtures，不是 Live model trace。為避免把測試值和真實家庭資料混淆，對照案例不抄錄共享測試 fixture 的原始金額；source spans 以文字角色及 ID 識別。

| Case | Source span / Expected | Tool proposal / submission / result | Receipt / Record / Revision / Store readback | Expected vs Actual / 結果 |
|---|---|---|---|---|
| S1 唯一 item 保存成功 | message-mixed-1 中本人收入 source excerpt 唯一 span；expected financial_fact | proposal + submission 同為 call-fact-1 / financial_facts.prepare_batch；result ok，Record ID 清單包含 fact-1 | receipt-1 指向 financial_fact / fact-1 / confirm-financial-fact-batch；rev-1 membership 有 fact-1；Store facts 讀回 fact-1，semantic keys match | Expected 與 actual field/currency/cadence/value fixture 一致；linkAuthenticated、receiptMatched、revisionMatched、storeMatched 均 true；**saved**。工具測試 fixture 的 raw 數值不在本報告重錄 |
| S2 相同收入、不同家庭成員 | message-equal-earners 同一訊息有本人與伴侶兩個不同 source spans；兩個 expected items 數值相同但 fieldId/角色不同 | call-two-facts；提議兩項及一次 batch submission；tool result 故意以 partner 再 self 的反序回傳 | receipt-0→fact-self；receipt-1→fact-partner；rev-2 membership 同時含兩 ID；Store readback 各自對應 field/owner 語意 | Expected 兩項；Actual IDs 是 fact-self、fact-partner，配對不依賴回傳順序；每 stage 2/2；兩筆 **saved** |
| F1 原文存在但沒有 proposal | Source span 唯一匹配；expected item 存在 | 只有 source；無 model_tool_proposed、無 submission、無 execution result | 無 receipt、Record ID、revision 或 Store row | Source 1/1；proposal/submission/execution/durableStore 0/1；模型理解 unknown；**pending**，不得 saved |
| F2 同筆數但 row amount 語意不一致 | 單一來源與單一 expected item；source span 可唯一找到 | call-wrong-0 proposal/source candidate；tool result 雖有一筆 row，但金額和 candidate 不同 | receipt-wrong-0 指向 wrong-amount；rev-wrong-0；這個 mapping-only 測試沒有可信的 Item→Record link，因此沒有 Store readback link | Expected 1 item；Actual 1 result row，但 strict semantic matching 不成立，linkStatus 非 matched、Record ID list 為空；**not saved**。此案例刻意只驗 item-to-result mapper，不能宣稱整個 Store E2E |
| F3 保存後 Store amount 不符 | manifest source span + expected item matched | call-fact-1 proposal/submission；tool result terminal result，Record ID fact-1 | receipt-1→fact-1；rev-1 含 fact-1；Store readback fixture 被改成不同語意值 | Source/proposal/submission/execution 各 1/1；durableStore 0/1；semanticReadback false、coverage 0/1；**unexplained**，早期 stage 證據保留 |
| F4 Record ID set 錯配 | expected source及 proposal / submission 唯一 | tool result 回報 fact-other，但 item proof/receipt 對應 fact-1；terminal result 仍可觀察 | Store 有 fact-1 和 rev-1 membership；result 指向的 fact-other 無完整 matched durable chain | execution 1/1，durableStore 0/1，semanticReadback unavailable；**unexplained**，禁止以筆數相同判 saved |

其他 adversarial tests 覆蓋：Store row amount/owner mismatch、兩人同額、Record ID 錯配、額外無 itemId 的 actual item、partial success、tampered HMAC、5 秒外 revision、stale revision conflict、duplicate tool-call replay、Canvas remove history、pending capture 後來轉正式 budget。各項均不得靠數量或陣列順序而 false-positive 為 saved。詳見 test/intake-coverage-reconciliation.test.mjs。

## 6. INT-17 / G02-MIX-01 Live 結果與模型評分

### Live replay 執行紀錄

| Case | 完整 Live Replay | LLM response / tool trace | Coverage / semantic blind score |
|---|---|---|---|
| Updated INT-17 | **NOT RUN** | 沒有 prompt、plan、conversation 或 provider response | unavailable |
| G02-MIX-01 | **NOT RUN** | 沒有 prompt、plan、conversation 或 provider response | unavailable |

Preflight 是實際的獨立 Portless route：northstar-v4-g02-live.localhost:1458。root HTTP 200、/api/health status=ok，但 modelConnected=false。/api/chatgpt/session 顯示 modelId=gpt-6.1-terra、reasoningEffort=low、DPAPI supported，但 connected=false、usageEnabled=false。隔離服務中的 consentRequired=true、consentGranted=false。Live runner 要求 chatgpt-plan、modelConnected 和 consentGranted；條件不成立，因此沒有呼叫 replay runner，不建立案例 plan，也沒有送出任何合成 prompt。沒有 Provider quota fail，故沒有重試。

Preflight 的 sanitized evidence 保存在 [live-preflight-unavailable.json](evidence/g02-r2/live-preflight-unavailable.json)。它不含憑證路徑、token 或 plan 財務資料。只複製過加密連線檔到臨時隔離位置以檢查 provider 狀態；檔案內容沒有解密輸出或寫入報告，服務與合成 Store 已停止並清除。沒有使用 northstar-v4.localhost:1377，也沒有讀取現有 plan。

INT-17 及 G02-MIX-01 在 scripts/run-live-intake-case.mjs 有案例規格。G02-MIX-01 的 held-out manifest 預期 10 items（4 個 fact + 6 個 monthly cashflow），source excerpt/manifest 在 run 後才由測試端評估，fixture marker 不應進入模型 context。這是測試定義，沒有本次 Live trace 證明模型真的產生了這些 tool arguments。

## 7. 測試結果：Offline、Regression、Backend、Browser、Live

| 類別 | 實際命令 / 流程 | 結果 | 證據與解讀 |
|---|---|---|---|
| Offline focused | node --test test/intake-coverage-reconciliation.test.mjs | **PASS**：25 passed / 0 failed / 0 skipped；exit 0 | [focused-reconciliation-final.log](evidence/g02-r2/focused-reconciliation-final.log) |
| Full regression | npm test | **PASS**：342 passed / 0 failed / 0 skipped；exit 0 | [npm-test-final.log](evidence/g02-r2/npm-test-final.log) |
| Full verify | npm run verify | **PASS**：exit 0；typecheck 112 files；342 tests；test:e2e、actuals、consent、ChatGPT wiring、build、built smoke 均執行 | [npm-verify-final.log](evidence/g02-r2/npm-verify-final.log) |
| Sandbox verify attempt | npm run verify（預設 sandbox） | **BLOCKED / environment**：connect EACCES 127.0.0.1:1457；並非 assertion failure | [npm-verify-final-sandbox.log](evidence/g02-r2/npm-verify-final-sandbox.log) |
| Earlier verify log | npm run verify | **PASS (historical)**：exit 0、110 modules；早於 112-module final run | evidence/g02-r2/npm-verify-elevated.log |
| Backend/Shadow A/B | node scripts/verify-g02-shadow-http.mjs | **PASS**：真 Portless HTTP + 隔離 LocalStore；Shadow on/off 的 final reply 和 normalized fact 相同；on 有 1 個 G02 event，off 有 0；資料各自持久化 | [shadow-http-ab-final.log](evidence/g02-r2/shadow-http-ab-final.log) |
| Browser/Canvas | 透過 CUA 開啟 http://northstar-v4-g02-canvas.localhost:1457/ 操作真 UI；非 in-memory fixture | **PASS**：save、refresh、edit、delete、refresh/reopen 的 API 與磁碟 readback 相同 | [canvas-browser-state.jsonl](evidence/g02-r2/canvas-browser-state.jsonl) |
| Live provider preflight | 臨時 Portless route + GET /api/health、/api/chatgpt/session、/api/consent | **BLOCKED before replay**：modelConnected=false、usageEnabled=false；0 prompts / 0 runtime calls / 0 provider calls | [live-preflight-unavailable.json](evidence/g02-r2/live-preflight-unavailable.json) |
| Live INT-17 / G02-MIX-01 | 未執行 replay | **NOT RUN** | 未取得可用 provider usage scope；不能當作模型 pass/fail |

npm run verify 的預設 sandbox 執行曾因禁止本機 loopback socket 而 EACCES；在核對並清除本 task 自己的 stale route 後，使用可開本機 Portless socket 的驗收環境重跑成功。未改 Windows DNS，沒有停止其他專案。Canvas / Live E2E 使用 Portless helper 的 PORTLESS_HTTPS=0，故為 local plain HTTP；沒有遠端服務。

Playwright CLI package 不在本機 npm cache，未安裝新工具或依賴。CUA Browser 視覺結果於操作時實際檢視；畫面截圖沒有另存 repository 圖檔，故文件只引用可重讀的 Canvas Store JSONL 作持久證據，截圖檔本身標為未保存。

## 8. Canvas Store 實測：Refresh / Edit / Delete / Reopen

測試使用獨立 synthetic-local-fixture LocalStore 及 test plan，畫面操作透過 CUA；每個狀態都比較 /api/state 與磁碟 northstar-v4.json，evidence 的 apiMatchesDisk=true。

| Revision | 操作 / 實際記錄 | Receipt / Store readback | 結果 |
|---|---|---|---|
| rev-0001-bd515537 | 2026-11 salary income budget record monthly-cashflow-1dad4e68-54b3-490c-b73f-929467c8a918，amountMinor 8123400 HKD；household expense budget monthly-cashflow-75ad1a5b-b8da-4ad7-9317-7ad347eaa7b4，amountMinor 1432100 HKD | 各有 planning receipt；revision cashflowRecordIds 同時包含兩 Record IDs | Canvas 存檔後 refresh/reopen 兩列仍在；API == disk |
| rev-0002-d428f78e | 以「更改預算」將 household row 更新為 amountMinor 1555500；新 ID monthly-cashflow-749f7f1d-f13a-4ec3-bc35-565a6011812a，supersedes 原 household ID | receipt planning-receipt-2eadf60f-88f0-474a-b3db-aa61f18bbd1b；revision 同時引用 salary 和新 expense ID | UI 顯示新值；原 row retained as superseded；API == disk |
| rev-0003-b2d5d4ae | 移除 household 預算；append-only removed record monthly-cashflow-a710ec75-29cd-49e9-9876-5c93f0ac22d9 supersedes 編輯後 record | receipt planning-receipt-066389df-c91a-4774-9320-c1614b4a39ff，command remove-monthly-cashflow-record；revision active IDs 只留 salary | refresh/reopen 後 household 不再 active；歷史 receipt/record 留存；API == disk |

Reload 後畫面只剩 salary budget row。這證明 Canvas CRUD 操作經 Server/Store 持久化；不是 LLM 自己說已保存。測試沒有實際併發的 Browser version-race；stale revision conflict 有 Offline fixture tests，不得描述成並行 UI race 已驗證。

## 9. Runtime Calls、Provider Calls、Numeric Repair、Usage / Latency

| 測試 | Runtime calls | Provider calls | Numeric repair | Usage | Latency |
|---|---:|---:|---:|---|---|
| Backend Shadow on | 2（tool-call response + final response） | 0 | 0 | unavailable（synthetic-local-fixture） | 5 ms + 2 ms observed local call timings |
| Backend Shadow off | 2（tool-call response + final response） | 0 | 0 | unavailable（synthetic-local-fixture） | 17 ms + 3 ms observed local call timings |
| Live preflight | 0 | 0 | 0 | unavailable；沒有 provider request | provider latency unavailable |
| Live INT-17 / G02-MIX-01 | 未執行 | 0 | unavailable | unavailable | unavailable |

以上 2/2ms 和 17/3ms 是 Local synthetic fixture 的 runtime event duration，不是 OpenAI provider latency，不能拿來比較模型速度。Backend shadow on/off event counts 分別為 1 / 0；總 event count 19 / 17。final reply 及 normalized saved fact 相同。因 plan/data store 分開，Record ID 和 revision ID 不必逐字相同；比對已排除 run IDs、時間戳、record IDs 等識別欄位。

## 10. Privacy、Feature Flag、資料兼容性與 Rollback

### Privacy / Shadow

Backend verifier 的明確斷言為：G02 serialized diagnostic event 不包含 raw source text、合成金額、fixture marker 或 proof secret。只持久化必要的來源定位 span / message ID、item/tool/record/receipt/revision identifiers、語意 digest 和 outcome；Proof key 不進 model context。這只證明合成 Backend run 的序列化事件，不代表本次有 Live prompt（本次沒有）。Browser JSONL 有合成 budget 金額和 ID 作 Store/API 對帳 evidence；不含真實家庭資料或 provider credentials。

Feature flag 在 source 以 NORTHSTAR_INTAKE_RECONCILIATION=off 或 NORTHSTAR_INTAKE_TRACE=off 關閉 G02；真 HTTP A/B 證據顯示關閉時 G02 event 從 1 降到 0，正常 user-facing final text 和 normalized Store write 不變。這是 read-only Shadow 的行為，不是關閉 financial tools。

### 資料兼容與回退

- R2 沒有 Store schema migration、資料複製或跨服務寫入；production LocalStore object-shaped facts 由 recordsByKind 讀取。
- Canvas Browser 實測檢查了 API state、磁碟 state、receipt、revision、Record ID 一致性；Store reload 後值可讀。
- 無需用舊資料格式重寫／回填；沒有 full production backup-restore regression 作為 R2 gate。
- 即時功能回退：設定 NORTHSTAR_INTAKE_RECONCILIATION=off（或既有 G01 trace off），停止發送 G02 reconciliation events；不需改 Store records。
- 若要回退 code，需只撤除 R2-specific hunk 並保留共享 dirty WIP；不可對整個 server.mjs 或 test file 做 git checkout/reset。
- No commit means rollback is not a commit revert. Recovery point is current commit + this snapshot’s dirty file hashes and report.

## 11. 逐項 Definition of Done

| DoD | 結果 | 證據 / 未完成原因 |
|---|---|---|
| Stage coverage 使用同一獨立 manifest denominator | **PASS** | focused 25 tests；同額雙人及 source-only tests 明確 assert 分母 |
| Source / Proposal / Submission / Execution / Durable Store 分開觀察 | **PASS** | R2 evaluator stage-specific match + common expected count |
| Source 存在但無 proposal 不推斷模型理解 | **PASS** | 以 pending reason 明確說 understanding unknown |
| amount、owner、Record ID、receipt、revision、Store 語意反例不會誤標 saved | **PASS** | Offline adversarial tests，包含 same-count mismatch、wrong ID、tampered proof |
| Partial success 保留成功和失敗逐項結果 | **PASS** | regression fixtures；overall fail/partial 不以筆數抵銷缺 item |
| HMAC／receipt／revision 一致性檢查可通過既定 fixtures | **PASS**（測試範圍） | offline tests；仍是 run-local consistency，5 秒 origin matching 是 heuristic |
| HMAC 被視為獨立 durable provenance | **NOT ACHIEVED / out of scope** | durable receipt operation ID / sourceItemId 尚未存在，不能作此聲稱 |
| Full regression + typecheck / backend gates | **PASS** | npm run verify exit 0；342 tests + 112 source modules；真 LocalStore HTTP A/B |
| Privacy / Shadow on-off 寫入及正常回覆一致 | **PASS**（synthetic） | shadow-http-ab-final.log |
| Canvas Store refresh/edit/delete/reopen | **PASS** | Browser 真 UI + API/disk JSONL；未保存獨立 screenshot 檔 |
| Updated INT-17 Live Replay | **PARTIALLY VERIFIED** | Provider usage 未連接，0 prompt；結果不可評分 |
| G02-MIX-01 Live Replay | **PARTIALLY VERIFIED** | Provider usage 未連接，0 prompt；結果不可評分 |
| Production semantic/source completeness | **UNAVAILABLE BY DESIGN** | Production 沒有獨立 Ground Truth |
| 不改 model、tool cap、正常 replies、財務 write/schema | **PASS for R2 delta** | R2 source scope、feature-flag A/B 和 regression；不代表清理共享先存 WIP |

### Overall

**PARTIALLY VERIFIED。** Available offline / backend / Store / Canvas checks pass；Live and live-model scoring remain unverified because provider preflight did not meet connected/usage-enabled requirements. 不降低 saved 門檻、不把未執行的 Live 案例算 pass。

## 12. 風險、技術債、阻斷與 Rollback

1. **無獨立 durable provenance：** HMAC 只保護 run-local consistency；Store receipt 未直接記載 sourceItemId / operation ID，5 秒 time heuristic 還在。
2. **Actual observations contract gap：** actuals.record_observation 沒有完整 receipt + plan-revision lineage；目前明確不支援 saved 判定。
3. **Production Ground Truth 缺失：** 無法量度模型遺漏了多少原文財務資訊，或語意是否符合現實。需獨立、非模型產生的 expected labels 才可報 source/semantic completeness。
4. **Live quality 缺驗證：** 未測 Terra low 的 updated INT-17 / G02-MIX-01；模型 tool choices、最終回覆、usage、latency、quota 都 unavailable。
5. **Browser screenshot artifact 未持久化：** CUA 畫面在操作時檢視過，但沒有 repo screenshot file；Store/API JSONL 是可重讀主證據。
6. **Shared dirty worktree：** 本 handoff 核對時共 123 entries（71 modified、52 untracked、0 deleted），無新 commit；其中本次新增的是本報告，既有程式及 G02 證據仍為共享 dirty WIP，無法以單一 commit hash 唯一重現所有 dirty source。
7. **Coverage 是 diagnostic，不是 finance truth：** Manifest evaluator 的語意對帳只有在 held-out expected fixture 真正獨立於模型／Store 的情況才有意義；不可將它當 runtime 財務資料決策引擎。
8. **Rollback：** 先以 NORTHSTAR_INTAKE_RECONCILIATION=off 關閉 Shadow；若移除程式，只撤除 reconciliation 專屬 hunk，保護其他 WIP。

## 13. 下一個 Goal 建議（待外部 Review 後才決定）

**建議 G03：Durable Operation Lineage Contract Feasibility / Architecture Decision。**

原因：R2 已把現有事件用 fail-closed 方法逐筆對帳，但 receipt-to-revision 的 5 秒 heuristic 及 run-local HMAC 仍不是獨立 provenance。G03 應先讓 Architecture Reviewer 決定是否值得將 operation/source item correlation 變成平台 durable contract，並為 actual-observation API 的 lineage gap 定範圍；尚未批准 implementation。

依賴：
- 外部 Architecture Review 接受 R2 coverage boundaries 和 PARTIALLY VERIFIED 狀態；
- 決定是否容許 Store/tool contract schema change；
- 定義會否只做 planning writes，或也包括 Actual observation；
- 用 synthetic independent manifest 和 rollback 方案訂 acceptance tests。

驗收標準建議：
- receipt 直接引用唯一 operationId/sourceItemId 和 committed revision；
- Store readback 能以 record ID + receipt ID + operation ID 一對一重建 lineage，不靠時間窗或順序；
- same-count amount/owner/Record ID mismatch、duplicate replay、correction、partial batch、conflict 均 fail closed；
- migration/compatibility/backup-restore 有明確測試；
- Shadow on/off 不改 user-facing reply 或 financial writes；
- live model case 僅在 provider connected/usage-enabled 時執行，保留 provider response、usage 和 latency evidence；無 Ground Truth 時不宣稱 semantic completeness。
**本報告沒有開始 G03，也沒有修改 Store schema。**

## 14. 外部評審三個架構問題

### A. 甚麼條件才會判定財務資料為 saved？

一般 durable item 必須有唯一 source span、可追到的 model proposal、相同 itemId 的 tool submission、唯一 tool result、tool result Record ID 與 per-item link ID 集合一致、HMAC proof 正確、Store 讀回每個 Record ID 且語意欄位一致、對應 receipt entity/type/ID/command 唯一、operation revision 包含該 record、receipt origin revision 唯一且符合 command/record membership 和 5 秒 heuristic。缺任何一環皆 pending、rejected 或 unexplained；不能因 tool response 字串寫 saved 就算已保存。獨立 manifest 下還要 Store readback 對上 expected semantic。Pending expense capture 可作為已持久的 pending capture，但不是正式 monthly budget，不會借此聲稱 budget saved。actuals.record_observation 因 contract 欠缺，目前不符合完整 saved lineage。

### B. 相同筆數但語意不同，如何避免 False Positive？

逐項 strict semantic projection + source span/kind + stable item/Record IDs；結果排序不參與映射。即使 input 一筆、result 一筆，只要 amount/owner/period/currency/field/category 不同，候選無法連到 row；即使 count 相同、Record ID 錯、receipt 指另一 ID，或 operation revision 不含該 record，durable stage 都不會通過。多人同額時靠各自 source span 及不同 field/owner semantics 分開，不能用相同金額或相同筆數互相代替。

### C. 沒有獨立 Ground Truth 的 Production Run 能／不能聲稱甚麼？

**可以：** 說 trace 觀察到哪些 proposals、哪些已提交、每項 tool 是成功／失敗／無結果、哪些 Record ID 經 Store readback、receipt、revision 和 semantic field 一致，以及目前 saved/pending/rejected/unexplained 的實際診斷狀態。Execution coverage 可對 observed proposals 計算，但只能描述這些 proposal 往後是否執行完整。

**不可以：** 聲稱 source/semantic completeness、所有用戶提供的資料已被理解或保存、未被提議的資料一定遭模型忽略、模型已掌握完整家庭財務，或 Store 數字就是真實世界正確數字。沒有獨立 expected source/semantic annotations，就沒有辦法知道一段原文是否應該產生一筆特定資料；因此 source/semantic coverage 必須 unavailable，而不是 0% 或 100%。

## 15. 主要 Source、Function、Test 與 Commit References

| Reference | 用途 |
|---|---|
| docs/v4-rebuild/28-G02-R1-external-review-snapshot-2026-11-28.md | R1 baseline decision、原始流程、歷史 test 狀態及 R1 專屬 hashes |
| docs/v4-rebuild/g02-baseline-2026-11-28.json | G02 pre-edit working-tree status/hash manifest；不是乾淨 source snapshot |
| src/advisor/intake-coverage-reconciliation.mjs:260 | rowMatchesCandidate strict matching |
| src/advisor/intake-coverage-reconciliation.mjs:328 | linkIntakeItemsToReceipts |
| src/advisor/intake-coverage-reconciliation.mjs:441 | recordsByKind |
| src/advisor/intake-coverage-reconciliation.mjs:550 | revisionRelationship / receipt origin heuristic |
| src/advisor/intake-coverage-reconciliation.mjs:643-668 | observed-item coverage helpers |
| src/advisor/intake-coverage-reconciliation.mjs:997 | mapExpectedEvidenceToStage |
| src/advisor/intake-coverage-reconciliation.mjs:1025 | manifestCoverage |
| src/advisor/intake-coverage-reconciliation.mjs:1036-1048 | semanticReadbackForExpected / durableStoreEvidence |
| src/advisor/intake-coverage-reconciliation.mjs:1062-1229 | evaluateIntakeCoverageManifest and independent per-stage denominator |
| src/server.mjs:1848-1932 | read-only G02 publication; getRevision + Store snapshot |
| src/advisor/runtime.mjs | G01 event production, tool loop, unchanged 10-step cap |
| src/advisor/intake-observability.mjs | sanitized G01 runtime/tool trace |
| scripts/run-live-intake-case.mjs | INT-17/G02-MIX-01 synthetic scenario definitions and replay preflight |
| scripts/verify-g02-shadow-http.mjs | Backend LocalStore + HTTP Shadow A/B |
| scripts/serve-g02-canvas-browser.mjs | synthetic Portless Browser server and Store/disk evidence sampler |
| test/intake-coverage-reconciliation.test.mjs:101-610 | 25 focused offline reconciliation assertions |
| docs/v4-rebuild/evidence/g02-r2/focused-reconciliation-final.log | current targeted suite output |
| docs/v4-rebuild/evidence/g02-r2/npm-test-final.log | 342-test regression output |
| docs/v4-rebuild/evidence/g02-r2/npm-verify-final.log | full verify exit 0, typecheck/E2E/build evidence |
| docs/v4-rebuild/evidence/g02-r2/shadow-http-ab-final.log | real local HTTP / Store shadow on-off evidence |
| docs/v4-rebuild/evidence/g02-r2/canvas-browser-state.jsonl | Canvas API + disk Store readback / revisions / receipts |
| docs/v4-rebuild/evidence/g02-r2/live-preflight-unavailable.json | sanitized Live-provider preflight; no prompt/provider call |
| Commit | 8047f2f016800dc1f62c06da82411a93e94ca6b7; no new commit |

**交接結束：** G02-R2 execution/reporting 停止，等待外部 Architecture Review；未開始 G03。


## 補充核對：Snapshot 時間、Portless logs 與結束建議

**本補充於 2026-11-28 20:55 HKT 實際核對。** 原報告主體保留完整 architecture、case、test、Canvas、Shadow、Privacy、DoD 和 rollback；本節更新目前 route 診斷，並更正 verify log 分類。

### Worktree 計數

報告建立前讀取的 git status 是 122 entries：71 modified、51 untracked、0 deleted。加入本 handoff 檔後，預期為 123 entries：71 modified、52 untracked、0 deleted。新增的是本文件；沒有程式修改。HEAD 仍是 8047f2f016800dc1f62c06da82411a93e94ca6b7。

### 修正 verify log 標籤

上一份 29 報告曾把 npm-verify-elevated.log 描述成 1457 resource conflict；重新讀取實際 artifact 後，該檔內容是 exit 0、110 modules 的歷史 PASS，沒有保存 conflict 錯誤。該列已在本 handoff 改標為歷史 PASS。1457 stale task-owned helper 的碰撞與清理來自本次執行序列記錄；最終且較新的完整 gate 證據是 npm-verify-final.log（112 modules、342 tests、exit 0）。

Sandbox 最新失敗 log npm-verify-final-sandbox.log 原文包含 Portless helper 對 127.0.0.1:1457 probe 的 connect EACCES，exit 1。相同 verify 在可建立本機 socket 的授權 execution environment 通過。這支持「預設 sandbox socket access 阻擋」的解釋，但不代表目前 1377 route 或 Windows DNS 已修好。

### 本次唯讀 route / DNS 結果

報告編寫前執行 portless list，只見 edu-rpg-s16-visual-review.localhost:1355 alias；沒有 northstar-v4 route。Resolve-DnsName northstar-v4.localhost 回報「存取被拒」；System.Net.Dns.GetHostAddresses 回報無法識別主機；Invoke-WebRequest 到 http://northstar-v4.localhost:1377/ 也回報無法識別主機。Local listeners 1377、1457、1458 皆為 0。未修改 DNS、未啟動任何 service。

R2 過程中，隔離 Portless state 的 northstar-v4-g02-canvas.localhost:1457 和 northstar-v4-g02-live.localhost:1458 曾成功路由；Canvas CUA 操作 API/磁碟 readback 相符，Live preflight 根頁 HTTP 200。它們是各自 task-owned isolated routes，完成後已停止與 prune。這些成功不能推導目前 northstar-v4.localhost:1377 可用。

### 最終結束建議

建議行政上結束本次 G02-R2 execution/reporting，技術狀態保留 PARTIALLY VERIFIED；不要把 G02 標成 COMPLETE。外部 reviewer 應決定 INT-17/G02-MIX-01 Live gate 是否必須在 provider usage scope 可用後補跑，或正式豁免。若要求補跑，下一個短目標是 G02 Live Gate closure，仍只用獨立 synthetic plan；成功條件是兩案例各有可核 provider/tool response、usage、latency、完整 receipt/revision/Store readback 和獨立 manifest coverage。reviewer 接受後才考慮 G03 durable lineage architecture decision。

**沒有開始 G03。交接完成，等待 Architecture Review。**
