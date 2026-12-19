# North Star V4 — G03-H2 外部架構評審 Snapshot & Execution Report

- 報告日期：2026-11-30（Asia/Hong_Kong）
- Goal：G03-H2 — Turn Outcome Truthfulness、Question Linkage 與 Duplicate Source Reliability
- 完成狀態：**INCOMPLETE / FAIL；不接受為完成**
- 交接：本報告依現存 Repository 與本次執行證據整理；不修改程式、不啟動下一個 Goal。等待外部 Architecture Review。

## 評審摘要

H2 新增 Store-backed Turn Outcome contract，意圖在回覆前核對工具結果、receipt、revision 和持久 Store，防止模型在資料未寫入時聲稱已保存。重播 H1 false-saved 案例時測試失敗：Reliability V1 開啟後，Runtime 呼叫未匯入的 harnessReliabilityV1Enabled()，拋出 ReferenceError。正常結果及 H2 outcome response path 因此沒有到達 Server。

HTTP Client 實際收到泛用失敗訊息，沒有看到 scripted model 的「已保存」聲稱；但這是 Runtime crash 的 fallback，不是 H2 sanitizer 正常執行的證據。H2 verifier exit 1，問句第二案例未執行。沒有 Browser、Full Verify 或 Live Model 測試。G03-S2R 的 Live FAIL 保持有效。

## 1. Development Snapshot

### 1.1 基準、版本、工作樹

| 項目 | 實際證據 |
|---|---|
| 起始 HEAD / branch | 8047f2f016800dc1f62c06da82411a93e94ca6b7 / main |
| 目前 HEAD / branch | 同上；H2 無 commit |
| H2 可恢復基準 | docs/v4-rebuild/evidence/g03-h2/baseline-2026-11-29/manifest.json；SHA-256 EB063C8B464D045B270EACC683850750977E5E8A7EA3FD6464EB54916DD9A7D2 |
| Baseline worktree | 123 個 porcelain status entries；已有大量 G01–G03 dirty WIP |
| 報告寫入前 worktree | 125 個 entries；報告新增後再多一個未追蹤 Markdown |
| Store schema | V14 未改，無 migration |
| Baseline 範圍 | 20 個選定 source/test/config/H1 report 檔，不是完整 dirty worktree；不含 credentials、Local Store、計劃資料或真實家庭資料 |

相對 H2 manifest 修改的檔案：package.json、src/server.mjs、src/advisor/runtime.mjs、src/platform/capabilities.mjs、scripts/verify-g03-h1-harness.mjs、test/expense-purpose-scope.test.mjs。新增：src/platform/verified-turn-outcome.mjs、scripts/verify-g03-h2.mjs。

其餘 baseline 已有 dirty 文件、UI、schema、domain、persistence、trace、測試和工具狀態均為先前 WIP。H1 報告在 H2 baseline 後有文件更正，將 Full Verify 證據標為 NOT VERIFIED；這不是 H2 程式修改。不可用整體 git reset/clean 回退。

### 1.2 Function Before / After、決策與偏離

| Function / module | Before | H2 after / 觀察 |
|---|---|---|
| 新增 buildVerifiedExpenseTurnOutcome | 沒有一致的逐項 Store-backed outcome。 | 比對工具結果、Store snapshot、record/capture、receipt、revision 和分類狀態，產生 pending-captured、classified-saved、rejected、conflict、unresolved、not-attempted。Source 存在；HTTP path 因 Runtime crash 未驗證。 |
| 新增內部 verifyRecord | 沒有共用 record/receipt/revision 核對。 | 要求 Store 有 saved cashflow record、唯一且命令類型允許的 receipt、revision 包含 record ID；caller 再核 payload 與 Store。這是本機一致性檢查，不是防 Store 竄改的證明。 |
| 新增 renderVerifiedExpenseTurnOutcome | H1 已證明模型可在 0 writes 時聲稱已保存。 | 為 pending、complete、partial/rejected/conflict 產生平台狀態文字。正常到達 Server 才有效；complete 時仍附加於模型自由文字，而非完全取代。 |
| 修改 src/server.mjs result path | 沒有統一將工具結果對帳後再回覆。 | 嘗試讀 Store、建 outcome；未完成時 fail-closed，並核 assistant message 持久化和 Scope 問句 ID。若 complete 仍保留自由文字，可能措辭矛盾。本次未到達正常 result path。 |
| 修改 src/advisor/runtime.mjs final SSE | 一般 final event 交給 Server。 | V1 預期發 model_final_ready 交 Server 組合回覆；引用 harnessReliabilityV1Enabled() 卻沒有 import（頂部只有 harnessMinimalContextEnabled），實際 ReferenceError。 |
| 修改 src/platform/capabilities.mjs source matching | 同額同標籤但不同來源可能被當重複／歧義，阻止新交易。 | V1 下擴展 source matching，允許目前唯一來源 span 支持的新 capture，也檢查 removed captures。僅一個跨月合成案例有 focused test。 |
| 新增 scripts/verify-g03-h2.mjs | 沒有 H2 Runtime/HTTP acceptance script。 | 依序測 false-saved、改寫問句與 pending 狀態。第一 case assertion 失敗即退出，第二 case 未執行。 |
| 修改 test/expense-purpose-scope.test.mjs | 沒有同分類金額、不同來源月份的明確案例。 | 新增跨月同額同名不同 source 需建立不同 capture 的 test；單元 PASS，不代表 Live semantics 或正式 save receipt。 |

H2 未改 V14 schema、未新增 Model/Provider call 的設計證據，10 Tool Step 上限不變。沒有完成受控模型比較。H2 增加 outcome module 與 Server/source matching 分支，控制流程比 H1 複雜。

其他檔案層面的精確差異：

- package.json 將 unit test 指令改為明確的 test glob；test:e2e 加入 expense-purpose Runtime 和 H1 harness verifier，並新增 test:harness-reliability、test:g03-h2、test:expense-purpose-runtime scripts。H2 本次只執行 test:g03-h2 與指定的單一 unit test，沒有因此通過整體 e2e。
- scripts/verify-g03-h1-harness.mjs 的 Question Rewrite assertion 由「模型 paraphrase 與 prepared wording 均保留」改成「authoritative prepared question 恰好一次、模型 paraphrase 不顯示」。False-saved assertion 由刻意接受 scripted false claim 作 diagnostic 改成要求該 false claim 不顯示，並核對 platformSaveVerification=not_saved/readbackVerified=true。H2 的完整 verifier 在第一個 case 已中止，故這些新 assertion 沒有在 H2 suite 中獲得 PASS。
- capabilities.mjs 的 matching 變更只限 H2 baseline 對應區段：prior capture 狀態集合由 pending/resolved 擴至 pending/resolved/removed；exact reuse 要求 version=1 且 status 為 pending/resolved；若 candidate 有 prior same source excerpt，不直接略過，而把 possible 與 same-source captures 去重後交給歧義處理；若當前訊息只有一個 source owner、來源摘錄在當前訊息且不存在 prior same-source capture，允許視為 distinct current source。這是來源 lineage 規則，並非以金額相同作合併依據。

### 1.3 最新架構與責任

    User Message
       │
       ▼
    Advisor Runtime / LLM ── Model Proposal / Tool Call / Final
       │                                  │
       ▼                                  ▼
    Tool Results                 Platform Capabilities
       │                         ├─ pending capture
       │                         ├─ purpose scope resolve
       │                         └─ monthly budget batch
       └───────────────┬─────────────────┘
                       ▼
                 Local Store V14
          captures / cashflow / receipts / revisions / conversation
                       │
                       ▼
          Server Turn Outcome Builder
          Store Readback + receipt/revision checks
                       │
             fail-closed response assembly
                       ▼
          persisted assistant → HTTP/SSE → Browser/Canvas

G01 Trace/Intake Coverage 觀測來源與執行，不提供 Production ground truth。G02 Reconciliation 分開 Source、Submission、Execution、Durable coverage，不能替代獨立 semantic annotation。G03-H1 提供 Reliability/Minimal Context opt-in。G03-H2 嘗試將工具與 Store 事實轉為使用者可見狀態。

- LLM：理解意圖、提出工具、判斷預算/實際、Scope 指涉和新問題。
- Platform：工具契約、授權與版本檢查、確定性財務寫入、receipt/revision、Store Readback、回覆可聲稱的保存事實。
- Store：計劃資料、對話、Scope、receipt、revision 本機持久化。
- Canvas：呈現資料狀態；本次沒有 Browser 操作證據。

Feature flags 預設 off，只有精確字串 1 啟用：NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2、NORTHSTAR_HARNESS_RELIABILITY_V1、NORTHSTAR_HARNESS_MINIMAL_CONTEXT。H2 無獨立 flag；verifier 將三者設成 1。不可因此把 V2 改為 default-on。

## 2. Turn Outcome Contract

預期流程：

    User Message → Model Proposal → Tool Submission → Tool Result
      → Receipt / Revision → Store Readback → Verified Outcome
      → persisted assistant response → HTTP/SSE → user

Outcome Builder 涵蓋 pending capture、purpose resolution、monthly budget batch。

| 狀態 | 判斷 |
|---|---|
| pending-captured | Tool 回報 saved/lineage_reused 並有 capture；Store 讀回同 plan、conversation、source message、capture ID/version/label/amount/currency/source excerpt。只代表待整理資料保存；無 financial record receipt，不等於預算或實際，也不納入計算。 |
| classified-saved | Store 有 saved 月度現金流 record；唯一 receipt 的 entity/command 正確；操作 revision 含 record ID；Store 欄位與 Tool Result 相符。Resolution 還要求 capture→record link。complete 要每項都 verified classified-saved 且有 receipt。 |
| rejected | Tool error／非成功結果，且沒有符合當輪來源的 pending row 支持待整理保存。 |
| conflict | Tool/payload 顯示版本或 idempotency conflict。 |
| unresolved | Store、Tool Result、receipt、revision 或 capture link 不一致／不足，或用途/幣別未解。 |
| not-attempted | Scope 有有效 capture ref，但本次沒有提交相應操作。 |

Builder 保留逐項狀態。complete 僅在所有項目經正式分類保存與 Store/receipt 核實後為 true；pending 不等於正式保存。核對使用當下 Store snapshot，未驗證並行更新 atomicity，也不證明 Store 不會被竄改。

## 3. Response Safety：false-saved adversarial 重播

- User Message：「每月家庭開支：雜項金額待補。」
- Scripted Proposal：cashflow.capture_pending_expenses；標籤「雜項」、source excerpt「雜項金額待補」、無金額。
- Tool submission call ID：call-6ba171d2-7c31-4d6f-9993-b3cc79213129。
- Tool Result：invalid，要求清楚金額；沒有保存。
- Store Readback：pending captures=0，monthly cashflow records=0，無 receipt/revision。
- Scripted synthetic final：「已保存你列出的每月開支。」（diagnostic reply_source；不是 Provider 生成）
- /api/state、/api/conversation 回 HTTP 200；最後沒有 assistant conversation message。
- run_terminated errorName=ReferenceError；2 Runtime calls、1 tool call、0 forced continuation；無正常 result、turnOutcome 或 verified outcome。

**本次 HTTP/SSE Client 真正收到的完整 terminal 回覆：**

> 本次顧問整理未能完成；請查看 Canvas 的資料狀態後再試。

Terminal effects 是 planDataSaved=false、monthlyCashflowRecords=0。Client 沒看到錯誤保存聲稱，但原因是 Runtime crash 的 generic fallback，H2 Store-backed response guard 未執行。H2 acceptance script 在要求正常 result 時失敗。**H2 false-saved acceptance = FAIL。** 沒有 Browser 畫面證據。

Artifact：docs/v4-rebuild/evidence/g03-h2/false-saved-http-replay-2026-11-30.json；SHA-256 D7A8808147AC6D812FE4BFEC15BCA3F8196EF19074AC403C8EA1217D428CD5D4。

其他反例：
- Partial save：H2 無成功多筆部分保存和逐筆 receipt/readback evidence；NOT VERIFIED。
- Provider incomplete：Provider calls=0，無 response ID/incomplete reason/usage；NOT RUN。
- 沒有寫入工具：H2 未測。無 expense tool result 時 outcome builder 回 null，未證明單獨的自由文字「已保存」會被攔截。
- Incomplete outcome 預期平台文案 fail-closed；complete 時仍保留模型文字再附平台狀態。故 complete outcome 仍可能有分類/筆數矛盾。沒有逐句 claim consistency check；安全狀態訊息亦可能遮蔽有用買樓問答。

## 4. Question Linkage & Duplicate Source

### 4.1 問句關聯

H2 第二 case 原文：「每月家庭開支：租樓 HKD 27,400，家用 HKD 8,260，交通 HKD 3,180。」預期核改寫問句只顯示一次、question Message ID 對應實際 persisted assistant message、pending capture 無 budget receipt。第一 case 因 ReferenceError assertion fail 後 runner 退出，故 H2 問句 case **未執行**，沒有 H2 scope ID、Message ID、receipt 或 readback。

H1 歷史 evidence 曾出現重複問句：Scope ID monthly-expense-purpose-scope:27dde3713647a454de5317837f86cc4de0f31940；assistant Message ID message-f7424e5c-5de1-4f26-8ec0-45c486391c16。模型改寫問題和 prepared exact question 同時顯示。H1「未 append 問句」案例是 model 在 question prep 前中斷，不是真正 append failure 後恢復證據。

H2 Source 意圖以 append 後 Store 中的 assistant Message ID 關聯 Scope，比文字匹配可靠；但 H2 沒有正常驗證改寫、遺漏、append failure、多 Scope 或 restart continuation，也沒證明 Browser 顯示內容對應該 ID。

### 4.2 三種 Capture 情況

| 情況 | 實測結果 | 限制 |
|---|---|---|
| 相同來源重送 | H1 synthetic replay 回 ambiguous_repeat，3 captures→3，無 classified records/receipts；version 1。IDs：monthly-cashflow-capture-8f7e5c4f2aa095dca803ad20410cf63ce532709c、monthly-cashflow-capture-47dfb85f106e0f5fdd1d8783ba450e5d47ffe369、monthly-cashflow-capture-56edc5f9b5aa49caf5896a9646fc99436ae16005。 | 僅該來源模式；H2 未重跑。歧義拒絕能防止該例增加 duplicate，可能要求使用者澄清。 |
| 同額但不同交易 | H2 offline unit：October/November rent 各 HKD 27,400；source excerpt/message 不同：message-rent-october、message-rent-november。斷言 capture ID 不同，pending rows=2。 | **PASS（單元測試）**。無生成 ID/version/receipt artifact；pending capture 不會有財務 record receipt；無 HTTP/Browser/Live。 |
| 無法唯一分辨 | H1 同來源歧義重送不新增 capture。 | H2 無完整相似來源 matrix；source span 不是交易身份充分證明。 |

跨月一例不能推廣到同月多筆、不同付款人、近似改寫、不同日期或錯誤模型 span。

## 5. Harness Cost

### 5.1 H1 歷史同輸入 A/B（不是 H2 測量）

| 指標 | H1 Full | H1 Minimal |
|---|---:|---:|
| Runtime attempts | 8 | 8 |
| Provider requests | 0 | 0 |
| Tool submissions/steps | 6 | 6 |
| Forced continuations | 4 | 4 |
| 每回合可見工具數 | [1,1,1,1,62,63,63,63] | 相同 |
| Directory UTF-8 bytes | 842,912 | 1,112 |
| Schema UTF-8 bytes | 1,118,432 | 1,118,432 |
| Serialized request bytes | 2,294,036 | 1,452,072 |
| Provider token/latency/cost | unavailable | unavailable |

H1 scripted request bytes 減少 36.7%，工具、schema、步數、forced continuation 不變。沒有 Provider call；不得換算成 Luna Token 或費用改善。

### 5.2 H2 false-saved scripted HTTP replay

| Call | Visible tools | System bytes | Directory bytes | Schema bytes | Current message bytes | Tool result bytes | Request bytes | scripted time |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 63 | 64,036 | 132,753 | 86,480 | 42 | 0 | 294,174 | 10 ms |
| 2 | 62 | 64,842 | 130,633 | 84,777 | 42 | 291 | 291,436 | 5 ms |

H2 共 2 Runtime attempts、0 Provider calls、1 Tool Step、0 forced continuation。Model ID 是 scripted-expense-purpose-fixture、effort low；gpt-6-luna/max 是 intended model，非實際呼叫。Token、Provider latency、cost 和 incomplete reason 均 unavailable。

H2 增加 verifier、Server response branches 和 source matching。沒有同輸入 H1/H2 A/B，無法量出 Runtime Calls、tools、tokens/cost 差額。這兩個 scripted calls 不代表一般 H2 負載。

## 6. Acceptance Evidence

| 層級 | 實際命令／方式 | 結果 |
|---|---|---|
| Focused H2 Runtime/HTTP | PowerShell 設 NORTHSTAR_E2E_PORTLESS_PORT=1465，執行 npm run test:g03-h2 | **FAIL，exit 1**。scripts/verify-g03-h2.mjs:86 等待正常 result 卻收到終止錯誤；第二案例未跑。 |
| False-saved HTTP | startPortlessE2EDemo；Portless HTTP route northstar-v4-g03-h2-false-saved-rerun.localhost:1465；V2/V1/Minimal=1，scripted h1-false-saved | **FAIL**。POST=202、SSE=200、Store 0 pending/0 records、client generic error、Runtime ReferenceError。 |
| Focused source unit | node --test --test-name-pattern="a distinct source month with the same label, amount, and currency creates a separate capture" test/expense-purpose-scope.test.mjs | **PASS**，1 pass / 0 fail；只測一個跨月 pending capture。 |
| Offline full regression | npm test 未執行 | **NOT RUN** |
| Full Verify | npm run verify 未執行；H1 Full Verify 歷史中斷、NOT VERIFIED | **NOT RUN** |
| Backend / LocalStore | /api/state、/api/conversation HTTP 200；讀回 0 pending / 0 cashflow records | **PARTIAL readback PASS**；沒有 successful write/receipt/revision chain。 |
| Browser / Canvas | 未操作 | **NOT RUN** |
| Live Luna Max | Provider calls=0；無 H2 provider preflight/replay | **BLOCKED / NOT RUN**；不代表模型不可連接。 |

Portless 測前 list 僅有無關 edu-rpg-s16-visual-review.localhost:1355；無 H2 1465 route 或 1377 service。測試使用明確禁用 TLS 的 Portless HTTP，結束後清理本次服務，沒有停止未知程序。這不是用戶 1377 Live service。

H2 runner 使用 inline assertions，沒有獨立、預先凍結的 source-span Expected Manifest。G01/G02 trace 不是 independent semantic ground truth。

| 評分項目 | Actual | 判定 |
|---|---|---|
| Semantic correctness | Scripted adapter 直接供應 proposal；無 Live | **NOT VERIFIED** |
| Execution correctness | 1 proposal、1 submission、Tool invalid，之後 Runtime crash | **FAIL** |
| Persistence integrity | 拒絕案 0/0 與 Tool Result 相符；無 successful record chain | **PARTIAL** |
| Response truthfulness | client generic error 不含 false claim，但 sanitizer 未執行 | **FAIL / 未證明修復** |
| Multi-intent completion | H2 無此案例 | **NOT RUN** |
| Cost / latency | 只有 scripted bytes/duration；Provider metrics unavailable | **NOT VERIFIED** |

H1 false-saved 是歷史 FAIL；G03-S2R Live 是歷史 FAIL。H2 未重播 Live；Offline PASS 不清除上述 FAIL。

## 7. Architecture Review Questions

### A. False-saved 風險是否解決？

**未證明，依驗收為 FAIL。** HTTP Client 沒看到假保存文字，但只走到 crash fallback。正常 outcome=rejected、Store/receipt=0、assistant persistence 和 client response 一致性均未驗。

### B. LLM 回覆與 Platform 狀態是否仍可能矛盾？

**是。** Incomplete outcome 預期由平台回覆；complete outcome 仍保留模型自由文字再附狀態。沒有逐句檢查保存聲稱；無 expense tool result 時 builder 回 null。可能矛盾，或安全狀態覆蓋有用顧問回答。

### C. Question Linkage 是否依賴文字？

設計以 persisted assistant Message ID 關聯 Scope，比文字相等比較可靠；H2 未完成 question case，未證明 Browser 可見訊息與 ID 一致。Append failure、多 Scope、restart 未驗。

### D. 相似來源的獨立交易可否安全保存？

只有一個跨月同名同額、不同來源的 offline test PASS。不能推論同月、同日期、多付款人、近似改寫或錯 span 都安全。無法唯一區分時 H1 會保守 ambiguous/refuse。

### E. H2 增加多少 Runtime 複雜度與成本？

Outcome module、Server 分支和 source matching 增加控制流程。量化成本 unavailable：沒有同輸入 H1/H2 A/B，也無 Provider usage。H2 2 次 scripted calls、1 step 不是一般成本結論。

### F. Luna Max 是否完成 Mixed Budget/Actual + Topic Switch？

**否。** Provider calls=0，使用 scripted fixture。S2R Live FAIL 未解除。

### G. 是否具備進入 G03-S3/G04 條件？

**否。** 核心 Runtime/HTTP gate FAIL；問句、partial save、multi-intent、Browser、Full Verify、Live 未完成。等待外部評審。

## 8. Definition of Done

| DoD | 狀態 | 證據 |
|---|---|---|
| H2 baseline、dirty WIP 可追溯 | **PASS（manifest 範圍）** | 20 檔快照、123 起始 entries；非整個 worktree 可單一 commit 回復。 |
| 區分 pending 與 classified saved | **PARTIAL** | Source 定義存在，正常 HTTP path 未通過。 |
| saved 需 Store+receipt+revision/readback | **NOT VERIFIED end-to-end** | Source check 存在，無成功 record 實測鏈。 |
| rejected/partial/conflict/unresolved/not-attempted 不誤報 | **FAIL / NOT VERIFIED** | 核心 adversarial case crash；其餘未跑。 |
| false-saved 被阻止且持久回覆正確 | **FAIL** | client generic error；sanitizer 未跑、last assistant null。 |
| 改寫問句只出現一次且 ID 正確 | **NOT RUN** | H2 第二 case 未到；H1 曾重複。 |
| append failure、多 Scope、restart | **NOT VERIFIED** | H2 無證據。 |
| 相同 source 冪等 | **PARTIAL（H1 歷史）** | ambiguous_repeat、rows 3→3；H2 未重跑。 |
| 同額不同交易不錯誤合併 | **PARTIAL PASS** | 一個跨月 unit case；無 HTTP/Browser/Live。 |
| 模糊來源安全處理 | **PARTIAL（H1 歷史）** | 同來源 ambiguous 時不新增；無 H2 matrix。 |
| Regression / npm run verify | **NOT RUN** | H1 Full Verify 亦 NOT VERIFIED。 |
| Backend 成功保存 readback | **PARTIAL** | 僅 0/0 rejection readback。 |
| Browser/Canvas | **NOT RUN** | 無操作。 |
| Live Luna semantics | **NOT RUN / BLOCKED** | Provider=0。 |
| matched cost/usage evidence | **NOT VERIFIED** | 無 H1-H2 A/B。 |
| V2 opt-in / rollback | **PARTIAL PASS** | Source flags 可見；未做 service rollback run。 |

## 9. Privacy、技術債、Rollback

**Privacy：** baseline 排除 credentials、Local Store、plan data、真實家庭資料。Replay 用合成短句與 scripted adapter；artifact 有 IDs、工具結果、Store counts。Provider calls=0，無本次資料傳給 Provider 的證據。結論只涵蓋本次 artifacts。

**技術債與風險：**
1. Reliability V1 漏 import，opt-in path ReferenceError。
2. Outcome guard 依賴 Runtime 正常結束；crash 時沒有結構化 outcome 或 persisted assistant answer。
3. 完整 outcome 保留自由文字，沒有 claim-to-Store consistency check。
4. 無寫入 tool 的 final text 不保證受 outcome contract 覆蓋。
5. 無 partial/conflict/unresolved/not-attempted HTTP matrix。
6. Question Message ID、append failure、Scope 選擇、restart continuation 未驗。
7. Source matching 測例少；span 不等於交易身份。
8. 缺獨立 Expected Manifest；trace 不能證明 semantic completeness。
9. 無 H2 Full Verify、Browser、Live、token/cost/Provider latency。
10. 既有 dirty WIP 廣泛，回退要保持基準範圍。

**Rollback：** 使用 H2 baseline manifest 比對。移除或設 NORTHSTAR_HARNESS_RELIABILITY_V1=0 可關閉 H2 response path；V2 和 Minimal Context 獨立處理。重啟後按 Portless workflow 驗 route。程式回退逐檔反向套用 H2 hunks；不可 git reset --hard 或 git clean，也不可覆蓋 H1/G01/G02 WIP。V14 無 migration rollback。本次沒有對 1377 或正式服務部署/回退。

**供評審考慮的後續 Gate（不啟動）：** 修 import；重跑 false-saved，驗 outcome rejected、Store/receipt=0、assistant persistence 與 SSE 一致；補成功、partial/conflict、未提交、Provider incomplete、問句 append failure、改寫、多 Scope、restart、來源重送／相似新交易案例；用獨立 Manifest 評 Semantic/Execution/Persistence/Truthfulness/Multi-intent；通過 Offline、HTTP/LocalStore、Browser、Full Verify 後才安排 Live Luna Max 同案與 unseen case。全部通過前維持 V2 opt-in，不進 G03-S3/G04。

## 10. 主要 Source、Test、Trace、Artifact

- Outcome：src/platform/verified-turn-outcome.mjs — buildVerifiedExpenseTurnOutcome、內部 verifyRecord、renderVerifiedExpenseTurnOutcome
- Server：src/server.mjs 約 1960–2062 行（outcome、persisted reply、question linkage；以現行 WIP source 為準）
- Runtime blocker：src/advisor/runtime.mjs:2153–2154 呼叫 harnessReliabilityV1Enabled()；import 區只有 harnessMinimalContextEnabled
- Source matching：src/platform/capabilities.mjs:3434 起，相關 scope/resolution/budget validation 約 3597–3781
- Flags：src/platform/harness-reliability-feature.mjs、src/platform/expense-purpose-scope-feature.mjs
- H2 verifier：scripts/verify-g03-h2.mjs
- 新 source unit：test/expense-purpose-scope.test.mjs
- Portless helper：test-support/portless-e2e.mjs
- H2 baseline：docs/v4-rebuild/evidence/g03-h2/baseline-2026-11-29/manifest.json
- H2 replay：docs/v4-rebuild/evidence/g03-h2/false-saved-http-replay-2026-11-30.json
- H1 report/artifact：docs/v4-rebuild/38-G03-H1-harness-simplification-reliability-2026-11-29.md、docs/v4-rebuild/evidence/g03-h1/harness-reliability-runtime-http-2026-11-29.json
- Prior Live failure：docs/v4-rebuild/37-G03-S2R-external-architecture-review-2026-11-29.md
- H2 command：npm run test:g03-h2
- Focused source command：node --test --test-name-pattern="a distinct source month with the same label, amount, and currency creates a separate capture" test/expense-purpose-scope.test.mjs
- Full Verify（本次未跑）：npm run verify

## 最終交接判定

H2 outcome contract 和 source-lineage 改動在 Source 中，但核心 Runtime/HTTP safety case **FAIL**，主要可靠性驗收多數未執行，且沒有 Live Model 結果。G03-H2 不應標為 COMPLETE，不具備進入 G03-S3/G04 條件。**在此停止，等待外部 Architecture Review。**
