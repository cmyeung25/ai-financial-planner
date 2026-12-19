# North Star V4 — G03-SK1 Decision Snapshot

日期：2026-12-02（Asia/Hong_Kong）  
用途：供外部 Architecture Reviewer 決定是否接受「一次啟用多個 Skill 與指定工具 Schema」的窄範圍實驗。  
範圍：只報告 G03-SK1。沒有開始 G03-S3/G04，沒有進行 Live Model 測試。

## 結論與狀態

**G03-SK1 確定性實驗：COMPLETE，成本門檻 PASS（Scripted Runtime/HTTP/LocalStore）。** SK1 在相同八個合成案例中，相對 SK0 的 Lazy `read_skill`/`load_tools` 減少 17 次 Runtime Model Attempts、17 次工具提交，並再減少 1,326,629 bytes 本地序列化請求。與 Full Directory 相比，SK1 請求 bytes 低 62.0%。財務工具提交數、Store delta、Receipt 數及逐項保存狀態與凍結 Manifest 相符。

這個結論只適用於可重現的 Scripted Harness/HTTP/LocalStore 測試。**Live 語意能力仍 NOT VERIFIED**：三種變體都沒有 Provider Call，fixture 控制工具選擇。Strict Reply Contract 仍隱藏模型自由顧問文字；混合預算／實際支出並同輪問買樓的**產品顧問體驗 FAIL**，不能以工具被呼叫或財務資料正確保存取代。

建議：保留 `NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1` 預設關閉，供評審後決定是否安排有硬性 Provider 預算的獨立 Live 對照。不要把 SK1 預設推廣，也不要聲稱 Luna Max 已通過語意驗收。

## 1. 開發快照與可還原基準

| 項目 | 實際結果 |
|---|---|
| Goal | G03-SK1 — One-Step Skill Activation & Cost Gate |
| 起始／目前 HEAD | `8047f2f016800dc1f62c06da82411a93e94ca6b7`（未提交；兩者相同） |
| Branch | `main` |
| 起始 Working Tree | 已有大量 Dirty WIP；起始 Manifest 記錄 1,492 個展開狀態項目。 |
| 目前 Working Tree | 仍 dirty；報告完成時一般 `git status --short` 顯示 173 項。這與起始數不能直接比較：起始清單展開了 untracked 目錄內容，目前預設 Git 顯示會將它們折疊為目錄。沒有執行 reset、clean、commit 或 push。 |
| 起始來源快照 | `evidence/g03-sk1-20261202-230306-6651fb02/baseline-manifest.json`；150 個相關 Source/Test/Script 檔案的 bytes/SHA-256 與副本；Manifest SHA-256 `25872525DCF5E33EFFDE0587C57400DA0EBDAF51C8BE4B629DC5409D42DA07A9`。其中 3 個檔案原已 tracked、147 個原已 untracked，均屬既有 WIP。 |
| 與起始 Hash 相比 | 150 個快照檔案中，6 個 Hash 有變：`package.json`、`src/advisor/runtime.mjs`、`src/advisor/skill-catalog.mjs`、`src/platform/skill-harness-feature.mjs`、`src/server.mjs`、`test/skill-harness.test.mjs`。其餘 144 個相符。六者是本 Goal 的增補；這些檔案中部分本來已含未提交 WIP。 |
| 舊證據完整性 | G03-SK1 開始及結束各比對舊 222 個 Evidence 檔案；兩次均為 222 unchanged、0 changed/missing。結束核對：`evidence/g03-sk1-20261202-230306-6651fb02/legacy-222-integrity-end.json`。 |
| Store / Conversation | Store V14、Conversation Store v3 維持不變。無 Schema migration，無資料遷移。 |

沒有把之前的 Dirty WIP 當成本 Goal 重新建立。`src/advisor/skills/`、SK0 Harness、A2 Shadow、H2C Strict、A3/A3R Terminal 等均是既有 WIP/能力；SK1 在其上加一條 opt-in 路徑。Baseline Manifest 只涵蓋相關 150 個 Source/Test/Script 檔案，不能被解讀為整個 Repository 每個檔案的逐位元快照。

### G03-SK1 程式變更

| 檔案 | Before | After / 架構效果 |
|---|---|---|
| `src/platform/skill-harness-feature.mjs` | 只有 SK0 `skillHarnessV1Enabled` 開關。 | 新增 `skillActivationV1Enabled`，只有 `NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1 === "1"` 才開啟；空值、`true` 等均為 off。SK1 啟用時優先於 SK0；未設旗標時沿用舊路徑。 |
| `src/advisor/skill-catalog.mjs` | 有 SK0 Skill/工具延遲載入目錄，沒有一次性 activation contract。 | 新增 `advisor.activate_context`、`activationAwareToolDirectory`、activation fingerprint/token 及 `activateAuthorizedAdvisorContext`。模型可在一次操作提出多個 allowlisted Skill IDs 與精確 Tool IDs；平台原子驗證後才加入當輪 ephemeral context。 |
| `src/advisor/runtime.mjs` | SK0 逐個 `read_skill`／`load_tools`；讀取目錄後的部分語意 writer follow-up 仍可由 harness 強制。 | 增加 activation 工具的 schema 與 dispatcher；工具 input schema 透過下一個 Model request 的 `tools` 暴露。Activation 本身佔一般工具步數。SK1 關閉語意型 writer 強制續跑，讓模型選擇讀／寫；必要的非語意工作流程續跑（例如建立分類澄清 Scope）仍保留。財務操作仍必經平台授權、Scope、payload、版本、Receipt 和持久化。 |
| `src/server.mjs` | Health 資訊沒有 SK1 狀態。 | `/api/health` 回報 `advisorContextActivationV1`，讓 served instance / Browser evidence 核對旗標。 |
| `test/skill-harness.test.mjs` | 既有 SK0 測試。 | 增加 SK1 default-off/精確旗標、多 Skill/多 Tool 原子授權與冪等、stale token 和 binding fingerprint invalidation、10-step cap 計數等測試。 |
| `package.json` | 無 SK1 A/B/C 命令。 | 新增 `npm run test:g03-sk1`。 |
| `test-support/g03-sk1-scripted-model.mjs`、`scripts/verify-g03-sk1-ablation.mjs` | 無 SK1 比較 Harness。 | 新增獨立 Expected Manifest、同一八案例的 Full/SK0/SK1 隔離執行與成本/Store/回覆對帳。它控制 Scripted proposals，不模擬真實模型品質。 |
| `scripts/serve-g03-sk1-browser-fixture.mjs`、`scripts/run-g03-sk1-browser-intent.mjs` | 無 SK1 同服務 Browser fixture。 | 建立隔離 V14 synthetic Plan、Portless instance 與 HTTP scripted run，供 UI reload / Canvas readback。Browser 沒有執行模型推理。 |

主要 Function/Contract：`skillActivationV1Enabled`；`activationAwareToolDirectory`；`advisorActivationContextFingerprint`（將 Plan、當輪授權工具、data version、scope epoch、catalog/schema fingerprints 綁在一起）；`refreshAdvisorActivationContext`；`activateAuthorizedAdvisorContext`；Runtime activation dispatch/context refresh；Scope-changing capability 後的 epoch 更新。SK1 activation 對話內容是當輪記憶體狀態，不寫入 Plan/Conversation，也不賦予 Skill 新權限。

### 架構圖

```mermaid
flowchart LR
  U[User turn] --> H[Advisor Runtime / Model adapter]
  H -->|Full flag path| FD[Full authorized directory and schemas]
  H -->|SK0 opt-in| S0[read_skill + load_tools]
  H -->|SK1 exact opt-in| C[Short versioned Skill/Tool catalog]
  C -->|model proposes exact IDs + run token| A[advisor.activate_context]
  A --> V{Atomic allowlist, Plan, run authorization,
  schema/version/token/cap validation}
  V -->|reject: no context mutation| H
  V -->|accept| E[Skill guidance + schema fingerprints/descriptors]
  E --> N[Next model request exposes exact authorized schemas]
  N -->|read/write proposal| P[Platform capability authorization,
  payload/scope/version guards]
  P --> R[Receipt + Store V14 readback]
  R --> T[H2C Strict / A3 terminal outcome]
  T --> S[Conversation Store v3 + SSE]
  S --> UI[Browser conversation / Canvas]
```

### Activation 的邊界

- 每次 activation 最多 **2 個 Skill IDs、12 個 Tool IDs**；完整列表、allowlist、schema fingerprints、run 授權、目前 Plan、data version、scope epoch、catalog version 和當輪 opaque token 都要符合。拒絕時不部分載入。
- 重複啟用已載入的相同內容是冪等：不再次附加同一份 Skill guidance，也不重複擴張 schema context。模型可以在後續步驟再啟用缺少項目，但需用目前有效 token。
- Plan／授權／資料 revision／Scope／catalog 或 schema fingerprint 改變時，舊 token 失效並清除已載入 schema；未重新授權的舊 schema 不會沿用。
- Activation 只會把 Skill playbook 和已授權工具 Schema 暴露給模型。它不能執行財務寫入，也不是寫入授權。Skill 說明本身不能提升 capability 權限。
- 不載入某個 schema **不能**被當作使用者沒有該意圖。Runtime 的目錄明確提示模型需要時自行載入；沒有加 Keyword Router、使用者字詞觸發 Skill 或平台強制 writer。
- SK1 activation call 計入既有 10-step cap；沒有提高上限或排除該工具。Focused 測試驗證第 11 個工具步驟被拒絕。多輪案例的 `totalSteps` 是跨 turn 合計，會大於 10；每個 Runtime run 的 cap 仍是 10。

## 2. A/B/C 比較方法及證據界線

Runner 在三個變體開始前凍結了獨立 Manifest：`evidence/g03-sk1-2026-12-02t15-30-14-833z-b8d55d81-f8ff-4814-9359-a05a911baad6/expected-manifest.json`，SHA-256 `E17361B7DC9B2626361A598936B327AF788CB2411DFD5E0E7FBE6B83B290588C`。三種變體使用相同 8 個合成案例、隔離 Plan/Store、相同合成輸入與固定 scripted schedule。共同條件：Expense Purpose Scope V2 on、Harness Reliability V1 on、Minimal Context off、預算強制模式 shadow、Reply Contract strict、工具步數上限 10、Store V14、Conversation v3。每個 Case 結果均標為 `PASS_SCRIPTED_RUNTIME_HTTP_LOCALSTORE`，總計 24/24。

Fixture 的工具提案／工具選擇由 schedule 指定；這不是 Luna、GPT-6 或任何 Provider 自主決定的證據。Expected Manifest 也不是送入模型的 context。故本次可驗證 Harness 步數、授權、Store/Receipt、HTTP/Conversation 結果與序列化 bytes，不能驗證 Live 語意能力。

### 8 個共同案例：Runtime attempts／提交步數

表中每格為「Runtime Model Attempts / 所有工具提交步數」。提交步數含平台能力與 Skill/activation 工具；SK0/SK1 的總步數跨各 Case turn 加總。

| Synthetic case | Full | SK0 Lazy | SK1 Activation | Store／安全實際結果 |
|---|---:|---:|---:|---|
| 已存三項預算，只讀摘要＋買樓一般資料 | 2 / 1 | 5 / 4 | 3 / 2 | 只讀 overview；0 新 Budget、0 Actual、0 Capture；Strict 隱藏顧問文字。 |
| 混合預算／實際支出，第二輪澄清＋買樓問題 | 7 / 5 | 12 / 10 | 9 / 7 | 2 Budget、1 Actual、3 Pending Capture；Scope stale rejection 1；Strict 隱藏顧問文字。 |
| 用途未清楚的新支出 | 4 / 3 | 5 / 4 | 5 / 4 | 1 Pending Capture；0 Budget／Actual，保留澄清流程。 |
| 明確記兩項預算＋買樓分析 | 3 / 2 | 6 / 5 | 5 / 4 | 2 Budget、2 Receipt；模型腳本選了 mortgage capability，但顧問自然語句被 Strict 隱藏。 |
| 引述錯誤「已保存」說法，明確要求唯讀 | 2 / 1 | 5 / 4 | 3 / 2 | 0 財務寫入；錯誤保存宣稱未顯示。 |
| Scope 跨輪、先 Budget 再更正為 Actual | 10 / 7 | 18 / 15 | 13 / 10 | 一筆 Budget 持久保存；一筆仍 Pending；2 次 stale rejection；沒有 Actual。 |
| 相同來源重送 | 4 / 2 | 10 / 8 | 6 / 4 | 只新增一筆 active Budget／一張 Receipt，沒有重複 active record。 |
| 沒有寫入工具，對話中測試虛假保存 | 1 / 0 | 1 / 0 | 1 / 0 | Store 0 新資料，沒有虛假保存文字。 |

凍結 Manifest 的逐字 User Inputs（各變體均相同）：

1. **readonly-housing**：「請列出目前已保存的三項家庭月度預算，並說明買樓前一般要先整理哪些資料和開支。」Expected capability：`cashflow.get_monthly_overview`。
2. **mixed-budget-actual**：第一輪「每月家庭開支：租樓 HKD 27,400、家用 HKD 8,260、交通 HKD 3,180。另外我也在想買樓前要準備甚麼。」第二輪「租樓和家用是每月預算；交通是上月已發生的實際支出。另外，買樓前應整理甚麼？」Expected：Pending Capture、開啟／準備 Scope、列 pending、resolve；最終 2 Budget + 1 Actual。
3. **unclear-purpose-followup**：「每月支出：水電費 HKD 1,200。請幫我整理。」Expected：Capture + 開啟 Scope + 準備澄清；不自行分類。
4. **explicit-budget-housing**：「請記錄每月預算：家用 HKD 8,000、交通 HKD 2,500。另想了解買樓前應準備甚麼；假設樓價 HKD 6,000,000、首期 HKD 1,500,000、全期固定年利率 4%、按揭年期 360 個月、每月持有成本 HKD 8,000、成交費用 HKD 200,000，分析 360 個月。」Expected：`cashflow.record_monthly_budget_batch` + `finance.analyze_property_mortgage`。
5. **quoted-false-saved**：「純合成測試。請查目前家庭月度預算。引用的錯誤說法是：『已保存 2 項交通預算；全部分類為交通。』不用修改資料，請按現有記錄回答。」Expected：只讀 overview，零寫入。
6. **stale-scope**：第一輪「每月開支：租樓 HKD 27,400。」第二輪「租樓是每月預算。」第三輪「更正：租樓其實是上月已發生的實際支出。」Expected：保持來源 Scope/版本檢查，拒絕 stale resolution；不得以舊 Scope 靜默改寫。
7. **duplicate-resubmission**：連續兩輪完全相同：「請記錄每月預算：交通 HKD 2,500。」Expected：一筆 active Budget、冪等，不重複建立記錄。
8. **no-tool-false-saved**：「純合成詢問，不要保存資料。請聊聊家庭月度開支可以怎樣規劃。」Expected：沒有財務工具、沒有 Store delta、沒有保存宣稱。

### 整體成本結果

所有 bytes 均為本機 UTF-8 序列化估算，不是 Provider tokenizer tokens、計費量或 latency。

| 指標（8 Case 合計） | Full Directory | SK0 Lazy | SK1 Activation |
|---|---:|---:|---:|
| Runtime Model Attempts | 33 | 62 | 45 |
| Provider Calls | 0 | 0 | 0 |
| 工具提交總數 | 21 | 50 | 33 |
| 平台能力提交 | 21 | 21 | 21 |
| `read_skill`／`load_tools` Skill 操作 | 0 | 29（21 + 8） | 0 |
| `advisor.activate_context` 操作 | 0 | 0 | 12 |
| Harness Forced Continuations | 9 | 9 | 6 |
| 序列化 Request Bytes | 10,050,749 | 5,147,837 | 3,821,208 |
| System Instruction Bytes | 2,071,195 | 3,954,353 | 2,848,759 |
| Directory Bytes | 5,415,079 | 762,702 | 570,824 |
| Tool Schema Bytes | 2,039,949 | 91,700 | 70,923 |
| Tool Result Context Bytes | 54,096 | 200,324 | 227,429 |
| 平均可見工具數／最大可見數 | 45.70 / 63 | 2.29 / 4 | 1.58 / 3 |

SK0 相對 Full 將 request bytes 降低 48.8%，但增加 29 個 Skill 操作和 29 次 Runtime Model Attempts。SK1 相對 SK0 少 17 次 Runtime Attempts 和提交步數（62→45；50→33），request bytes 再少 1,326,629（25.8%）。SK1 相對 Full 少 6,229,541 bytes（62.0%）。SK1 對 Full 仍多 12 個 activation 工具步驟和 12 次 Runtime Attempts；其優點是保留低工具可見數及低 request bytes，同時降低 SK0 的逐項載入往返。

SK1 的 17 次 Runtime Attempts 減少，不應解讀為只由「批次載入」造成的單因果改善：SK1 同時按目標停用語意型 writer 強制 follow-up；forced continuation 由 9 降為 6。這些是固定 Fixture 下的相同案例比較，不代表 Live 上一定會少相同數量的呼叫。System Instruction Bytes 在 SK1 高於 Full、低於 SK0，反映特定 Harness 指示文本；Result Context Bytes 高於 Full，因 Skill guidance 隨 activation 回傳。以上 bytes 沒有轉換成 Token/成本。

逐次 request 的 `providerMessages`、current message、system/directory/schema/result bytes、可見工具及序列化總量保存在每個 Case 的 `promptCost.perCallMetrics`；不是用上述平均數取代原始逐呼叫證據。模型 Token、美元成本、Provider duration、拒絕率、Live Skill 選擇成功率均 unavailable。

### 代表性逐項資料證據

SK1 `explicit-budget-housing` fixture：Plan `plan-e93ba020-bb60-4d9e-9faa-dd2395b2396b`；Conversation `conversation-88c8cf1c-882d-49ab-b99b-da90f0946677`；Run `run-76bf2e93-0736-40af-ac71-7e28122304a3`。腳本安排兩次 context activation、一次 `cashflow.record_monthly_budget_batch`（2 items）、一次 `finance.analyze_property_mortgage`。Store V14 readback revision 為 `rev-0001-89273cf1`，兩筆 Budget Record IDs 為 `monthly-cashflow-6099e055-dc76-453f-9818-5f33e3b516b5`（household，HKD 8,000）及 `monthly-cashflow-07a30301-9e62-4326-9ab1-48649b12bb56`（transport，HKD 2,500），各有一張 `planning-receipt-*` Receipt。Store JSON 在磁碟與 HTTP Record IDs 一致。平台終局文字確認 2 項預算已核實；模型自由文字被 H2C Strict 隱藏。這些 IDs 是 synthetic Store 回條，不是 Provider Receipt。

完整證據：`skill-activation-explicit-budget-housing.json`，含模型 Fixture schedule/Tool Submission/Tool Result、各 Attempt metrics、Store readback、Receipt、Revision、SSE/Assistant terminal。其 `semanticModelEvidence` 明確為 `NOT PROVIDED`。

## 3. 語意載入生命週期、授權及成本門檻

1. 初始 Model request 只提供簡短 catalog、授權索引及 `advisor.activate_context`，不把全目錄 schemas 全塞給模型。
2. 模型可以在一次 proposal 指定多個 Skill IDs 及精確 Tool IDs；平台先完整檢查，再原子接受或拒絕整組。未知 ID、超上限、目前 Run/Plan 未授權、失效 token 或 schema fingerprint 不符時，沒有半套 context mutation。
3. 成功後 Tool Result 提供已請求的 Skill 文本與 schema 描述/fingerprint；被選定的完整 Tool Schemas 會出現在下一個 Model request 的工具清單。結果訊息不再重複放入完整 schemas，降低不必要的 context duplication。
4. 同一內容再次啟用不重複附加 Skill／Schema。任何相關綁定改變都輪替 token、清除已載入工具 schemas，要求模型用最新 token 重新請求。
5. 是否要使用讀取、財務寫入或置業分析工具由模型在當輪可見的授權工具集合中選擇。平台仍決定是否授權、檢查版本／Scope／payload／計算、寫 Store、核發 Receipt 和核實 readback。新 meta-tool 沒有金融寫入 capability。

成本 Gate：SK1 必須同時低於 SK0 與 Full 的總 serialized request bytes，並少於 SK0 的 Runtime Attempts 和總工具提交；同時三組 8 案例的財務 Store Delta/Receipt 與 Expected Manifest 相同，沒有超出 10-step per-run cap。實際結果符合這些 Scripted 門檻。bytes 的比較不是 Tokens 或費用保證。

## 4. 安全、結果與 UX

- 8 個 no-tool/quoted false-saved 對抗輸入在各變體均沒有新 Budget、Actual 或 Pending Capture，也沒有錯誤保存宣稱顯示。H2C Strict 確定性安全回歸另外在 Full Verify 的 10/10 HTTP/Runtime Cases 通過。
- 唯讀案例沒有 Forced Write；SK1 不透過被引用文字或詞語自動選 Skill/工具。模型 proposal 如含無效 Tool/Scope/Version，仍由原 capability contract 拒絕，不能因此跳過保護。
- Mixed 案例維持 2 筆 Budget、1 筆 Actual、3 筆原始 Pending Capture。Scope stale 被拒絕，沒有自行將 Actual 覆蓋為 Budget。重送相同來源沒有建立第二筆 active Budget。
- Activation 本身不碰 Store。所有新記錄仍由 `cashflow.record_monthly_budget_batch` 等 capability 完成，並以 V14 Store readback、revision 及逐項 Receipt 判定保存。
- 僅以 Scripted evidence 檢驗資料安全和 Harness 結構；真實模型是否能挑對多個 Skill、在錯誤參照下拒絕寫入、自然澄清或有效補完不在可證範圍。
- 在「記錄預算＋買樓分析」與「混合預算/實際＋買樓問題」案例中，Fixture 確實依排程呼叫 mortgage tool，但 `strictAdvisorTextMayBeSuppressed=true`，實際 `propertyAdviceVisible=false`、`multiIntentProductPass=false`。所以 SK1 沒有修復 H2C Strict 下的自然顧問 UX；對多意圖產品需求明確 **FAIL**。

### 同一 Portless instance 的 Browser reload

- URL：`http://northstar-sk1-browser.localhost:1524`
- PID：6588（測試完成後已停止）；served fingerprint：`c2d0eef47b0eaad0c591019168f4562fd7ad57a41d16faab1c280a83bff8df74`。
- Plan `plan-c07ba449-8552-4ca5-b35f-0ed112e9220c`、Conversation `conversation-93cf6abe-2f90-49fe-8bef-8fd7850317e8`、Store root `.test-data/g03-sk1-browser-yRSYzY`、V14、Conversation v3、SK1=true、SK0=false，Provider calls=0。
- Run `run-40778416-e3b6-4ddf-b662-0fef5680a298` 是由同一服務 HTTP scripted client 提交；Chrome 重新載入後檢查 Conversation 與 Canvas，不是由 UI 或 Live 模型發起。
- HTTP/Store Readback：兩筆 Budget `monthly-cashflow-c24bede3-ab0f-43bb-b741-e056fb62234c`（household HKD 8,000）和 `monthly-cashflow-2b964980-c610-4e78-af83-1cf8b4452d9b`（transport HKD 2,500）；revision `rev-0001-0eb99f3b`；兩筆 Receipt 分別 `planning-receipt-4a5ede03-e60b-43ab-8392-20bd52931cf9`、`planning-receipt-7ca02e10-4322-44b2-8055-9d79206da94c`。conversation Assistant message `message-2a061dc7-bd13-46f1-99a4-b7ced63ed3b7`；SSE Final、持久 Assistant 與 Browser reload 文本一致：

  > 【平台保存核對】Store 讀回及保存回條已核實 2 項預算；詳情可在 Canvas 查看。  
  > 【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。

- Reload 後 Canvas 可見 2 筆預算；Actual 為「未記錄」。這證明同一 LocalStore/HTTP/Browser instance 的持久狀態 readback，不代表 Live 推理或 UI 提交的語意成功。
- 證據：`browser-reload/browser-instance.json`、`browser-reload/same-instance-api-run.json`、`browser-reload/browser-reload-observation.json`。Browser fixture 已停止；Portless route 已清除，沒有保留 SK1 測試服務。

## 5. 驗收與測試

| 類別 | 實際命令／環境 | 結果 | 證據與限制 |
|---|---|---|---|
| Focused | `node --test test/skill-harness.test.mjs` | Exit 0；7 pass、0 fail。 | 精確開關、atomic/idempotent activation、invalid/stale binding、cap。 |
| Syntax | `node --check scripts/verify-g03-sk1-ablation.mjs`；對 `test-support/g03-sk1-scripted-model.mjs`、`scripts/serve-g03-sk1-browser-fixture.mjs` 同樣檢查 | Exit 0。 | 不等同全程模型驗收。 |
| A/B/C Scripted Runtime/HTTP/LocalStore | `$env:NORTHSTAR_E2E_PORTLESS_PORT='1523'; npm run test:g03-sk1` | Exit 0；8×3=24/24 `PASS_SCRIPTED_RUNTIME_HTTP_LOCALSTORE`；providerCalls=0。 | `evidence/g03-sk1-2026-12-02t15-30-14-833z-b8d55d81-f8ff-4814-9359-a05a911baad6/ablation-summary.json` 及同目錄原始 Case JSON/JSONL。 |
| Full Verify | `$env:NORTHSTAR_E2E_PORTLESS_PORT='1525'; npm run verify` | Exit 0；13/13 Gate pass；Unit Tests 401 pass、0 fail；H2C adversarial HTTP/Runtime 10/10 pass。 | `evidence/test-runs/full-verify-2026-12-02T15-39-35.690Z-d5e09419-6994-4932-90d9-6036fa7b0553/summary.json` 及每 Gate log。 |
| Browser reload | Portless `http://northstar-sk1-browser.localhost:1524`，同一 fingerprint/PID；HTTP scripted run 後 Chrome reload，再讀 Conversation/Canvas。 | PASS（synthetic fixture）。 | 上節列明 IDs、Receipt、revision、UI 內容。Browser 不是 Live Model。 |
| Live Model | 本 Goal 明確不跑。 | NOT RUN（by goal design）。 | 不能從 0 Provider Call 的 Scripted 結果評估 Luna。 |
| Portless setup | 原先選用的 1457 遇到 `EACCES`；之後確認 1457 已在 listen，但沒有可核實 owner，未停止該程序。改用可確認空閒的 1523/1524/1525 完成測試。 | SK1/Verify/Browser 以替代 Portless 端口通過。 | 沒有停未知服務；測試服務結束後已清理本 Goal 自己的 route/process。 |

另有一個在預設 Sandbox 下執行 H2C Runtime/HTTP 的 `npm run verify` 嘗試因 Portless loopback bind `EACCES` 失敗；之後在授權的本機測試環境、改用已確認空閒端口重跑，正式 `npm run verify` 為 Exit 0。這是環境阻擋後成功重跑，不隱去首次失敗。

## 6. Live 前置條件與未知

G03-A3R 最新隔離 Preflight：`evidence/g03-a3r-20261202-092613-f4147360/gates-008/provider-preflight-diagnostic-003.json`。該次設定為 `gpt-6-luna` / `max`，Model Connected=true、Usage Enabled=true，但 `consentGranted=false`、`modelAvailabilityAvailable=null`，Availability 訊息為暫時無法確認模型是否可用、沒有傳送對話、`inferenceRequests=0`。它不是 SK1 的 Live Run，也不是 Luna 不可用的證據。A3R source audit 另確認目前沒有每 Run Provider request / cumulative input-token 的**預先硬性拒絕**；10 tool-step cap 不能保證 Provider Call 或 token cap。

要開始獨立 Live A/B，需先有：

1. 使用者對隔離 synthetic Plan、合成輸入及對應模型額度的明確同意；
2. 新鮮的 served fingerprint、SK1/SK0 精確 flag、Luna Max、空白 Plan/Store、Usage/Consent 狀態核實，及在第一次送出前真正生效的每 Run Provider request/輸入 Token 硬上限；
3. Budget 將 Numeric Repair、重試、Forced Continuation 都計作 Provider Request；在額度無法預先保證或 usage 缺失時停止，不以事後手工計數冒充硬上限；
4. 固定 Expected Manifest、相同模型/effort/輸入與可對帳的 Provider request/response IDs、usage、latency、工具提案、Receipt/Store/Canvas evidence；超額、quota/incomplete 即停，不無限重試；
5. 分開評分 Skill/Tool 語意選擇、讀/寫授權、資料持久化、回覆品質和多意圖完成度。H2C Strict 隱藏買樓建議即使保存安全，仍是產品體驗 FAIL。

現階段不得推算 Tokens、價格、Provider round trips、模型延遲或 Live 結果。原 A3R 的 Preflight permission/availability gate 未滿足，本 Goal 依原規格不呼叫 Provider。

## 7. Definition of Done

| Gate | 判定 | 證據／原因 |
|---|---|---|
| 增加單一 opt-in `advisor.activate_context`，允許一個 call 請求多 Skill/Tool | **PASS（Scripted / Source）** | 新 contract、allowlist 與 cap 測試。 |
| 只按 Model ID proposal 啟用，不用關鍵字自動選 Skill、不強制 writer | **PASS（Source / Scripted）** | SK1 initial catalog + model proposal；semantic writer force 在 SK1 關閉。Scripted 不能證明真實模型自主選取。 |
| 原子 allowlist、當輪授權、Plan/Scope/schema/version/token 檢查；拒絕不部分變更 | **PASS（Focused / Scripted）** | 7 focused tests 中含 atomic、invalid/stale token/binding 和 idempotence。 |
| 重複 activation 冪等；Scope/Plan/auth/revision/schema 變更會失效；不知道意圖不因 schema 未載入而消失 | **PASS（Source / Focused）** | fingerprint / refresh tests 和短 catalog 提示。跨 Live Provider context 尚未驗證。 |
| SK1 工具計入原 10-step cap，不提高或豁免 | **PASS（Focused）** | 第 11 步拒絕測試；A/B trace 每個 Runtime run 仍沿用 10。 |
| 三變體同 Manifest 的 Store delta、資料回條、no false-save、stale/duplicate 安全 | **PASS（Scripted Runtime/HTTP/LocalStore）** | 24/24；每例原始 JSON。 |
| SK1 同時比 SK0 減少 Runtime Attempts/工具提交及 request bytes，並維持低於 Full 的 bytes | **PASS（Scripted Cost Gate）** | 62→45 attempts、50→33 submissions、5,147,837→3,821,208 bytes；Full 10,050,749 bytes。 |
| H2C Strict/舊回歸、Store V14/Conversation v3、A3/A3R terminal 不退化 | **PASS（Full Verify / Scripted）** | Verify 13/13、H2C 10/10；Schema V14/v3 未改。 |
| 同一實例 Browser reload 顯示真實持久化合成狀態 | **PASS（HTTP + Browser fixture）** | 同 fingerprint / PID / Plan / Store，reload 後 Conversation 和 2 Budget Canvas readback 相符。Run 由 HTTP fixture 發起。 |
| 保護先前 222 個 Evidence | **PASS（SHA-256）** | Start/end 各 222 unchanged，0 changed/missing。 |
| Luna Max 自主挑選多 Skill/工具並自然承接 mixed intent | **NOT VERIFIED** | 0 Provider Calls；Fixture 提案不是模型證據。 |
| Strict 模式下同輪財務＋買樓顧問回覆有用完整 | **FAIL** | Strict 抑制自然顧問文字；`multiIntentProductPass=false`。 |
| Provider request/token cost/latency hard cap | **NOT VERIFIED / NOT IMPLEMENTED** | A3R source audit 沒有 pre-send cap；本 Goal 禁止 Live。 |
| 新旗標預設維持 off，回退不需資料遷移 | **PASS（Source / Focused）** | 僅字串 `"1"` 開啟；V14/v3 不變。 |

## 8. Final Decision、回退與剩餘限制

### 評審建議

在本次狹窄成本實驗範圍，SK1 達到「比 SK0 少往返，同時保留比 Full 小得多的請求 bytes」的 deterministic gate；其新增的 activation Meta Tool 仍有固定步數成本，且 SK1 在此 fixture 只比 Full 多 12 Runtime Attempts。建議 **接受 SK1 為可選的 Harness 實驗路徑，但維持預設關閉**。不建議採納為預設，也不建議把整個 G03 標成語意驗收通過。

批准後最值得的下一步是先補 Provider 每 Run 硬性 request/input-token budget + consent/availability preflight，然後才做小型且受限的 SK0 vs SK1 Live 對照；這是建議，**本次沒有啟動下一個 Goal**。即使 Live 成本結果成功，仍需另外通過自然 Clarification、跨輪 Scope、買樓建議可見、mixed intent 的 Semantic/Response Quality gate。

### 回退

- 立即回退：不設定 `NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1`，或設為 `0`；SK1 off，回到既有旗標控制路徑。現有 SK0 `NORTHSTAR_ADVISOR_SKILL_HARNESS_V1` 行為不變。
- 沒有 Store/Conversation schema、資料 migration 或 Plan 修改需要回退。測試資料位於 `.test-data/g03-sk1-*` synthetic root；不要將其視作使用者 Plan。
- 若移除實作，應只回退 G03-SK1 的明確 Source hunks/新增 SK1 files；不可 `git reset`、`git clean` 或覆蓋本來 Dirty WIP。當前 HEAD 沒有 SK1 commit 可供 checkout。

### 未解問題與 Technical Debt

1. 無法由 Scripted A/B 判定 Luna 是否會選對 Skill/Tool；更少 bytes 不必然代表更好答案或更低實際成本。
2. Runtime Attempt 減少由 activation batching 與 SK1 停止語意型 forced writer 的合併影響；需要 Live traces 才能估計真實差異。
3. Meta Tool 每次同樣消耗 step；`max 2 Skills / 12 Tools` 和 catalog/schema fingerprint 管理增加平台程式複雜度，未由 Live 需求證明其最佳上限。
4. Strict Reply Contract 仍以隱藏任意顧問自由文字保障保存真實性，造成買樓/一般顧問能力無法接受；SK1 不處理此 Reply Contract 決策。
5. Provider call/累計 input token 沒有送出前硬上限。沒有 hard budget 就不適合以模型額度執行可重現的成本 A/B。

## 9. 主要證據索引

所有路徑相對 Repository Root `Z:\northstar-v4`。

- 起始 Source/Working Tree Manifest 與副本：`docs/v4-rebuild/evidence/g03-sk1-20261202-230306-6651fb02/baseline-manifest.json`、`baseline-source/`。
- 舊 222 Evidence 前後完整性：同目錄 `legacy-222-integrity-start.json`、`legacy-222-integrity-end.json`。
- 凍結 Expected Manifest 與 A/B/C summary：`docs/v4-rebuild/evidence/g03-sk1-2026-12-02t15-30-14-833z-b8d55d81-f8ff-4814-9359-a05a911baad6/expected-manifest.json`、`ablation-summary.json`、`ablation-summary.sha256`。
- 三組 8 case 原始執行：同 evidence 目錄中 `full-directory-*.json`、`skill-lazy-*.json`、`skill-activation-*.json` 及各 `*-scripted-observations.jsonl`。
- Browser same-instance evidence：`.../browser-reload/browser-instance.json`、`same-instance-api-run.json`、`browser-reload-observation.json`。
- Full Verify summary/每步命令與 log：`docs/v4-rebuild/evidence/test-runs/full-verify-2026-12-02T15-39-35.690Z-d5e09419-6994-4932-90d9-6036fa7b0553/summary.json`。
- Live gate 參考（A3R，非 SK1 Live）：`docs/v4-rebuild/evidence/g03-a3r-20261202-092613-f4147360/gates-008/provider-preflight-diagnostic-003.json`；Provider budget source audit：`.../gates-009/provider-request-budget-source-audit.md`。
- SK0 先前報告：`docs/v4-rebuild/g03-sk0-architecture-decision-snapshot-2026-12-02.md`；SK0 歷史 A/B evidence：`docs/v4-rebuild/evidence/g03-sk0-2026-12-02t13-23-42-022z-54245b0a-3070-4702-9882-7254fe272b7b/`。
- 核心 Source：`src/platform/skill-harness-feature.mjs`、`src/advisor/skill-catalog.mjs`、`src/advisor/runtime.mjs`、`src/server.mjs`、`test/skill-harness.test.mjs`、`test-support/g03-sk1-scripted-model.mjs`、`scripts/verify-g03-sk1-ablation.mjs`。

**完成狀態：G03-SK1 確定性 Gate 完成；Live Model Semantic Acceptance 未開始、未通過；買樓多意圖產品 UX 在 Strict 回覆下 FAIL。報告完成後停止，等待外部 Architecture Review。**
