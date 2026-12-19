> **目前工作樹更新說明（2026-12-03）**：本文保留原 G03-SK1 完整外部評審內容，並在末尾加入目前工作樹及最新 Provider Preflight 補充。原報告的 SK1 A/B/C 實驗數據仍是當時保存的證據；新增附錄會明確更新 HEAD、dirty tree、SK1 之後的 G03-L0 改動、最新 Preflight 和 Live readiness，不將後續改動歸算成 SK1。本文本次只整理既存資料，沒有改程式或重跑測試。
# North Star V4 — G03-SK1 External Architecture Decision Review

日期：2026-12-03（Asia/Hong_Kong）  
用途：供無法讀取先前 Codex 對話的外部架構評審，決定是否保留 G03-SK1 作候選 Harness 路徑。  
工作範圍：整理既存 Repository、Snapshot、Manifest、執行 Artifacts 和 Provider Preflight；本次沒有修改程式、沒有重跑測試、沒有呼叫 Provider、沒有開始下一個 Goal。

## Executive Decision

**判定：ACCEPT SK1 作為可逆、預設關閉的實驗候選；不接受為預設或已驗證的 Live Advisor 架構。**

確定性 A/B/C 證據顯示 SK1 比 SK0 少 17 次 Runtime Model Attempts、17 次工具提交和 1,326,629 本機序列化 UTF-8 bytes；同時仍比 Full Directory 少 62.0% bytes。24 個 Scripted Runtime/HTTP/LocalStore case 均通過，`npm run verify` 有 13/13 gates 通過。以上沒有 Provider Calls，因此不代表 Luna 自主選 Skill 的能力、模型 Token、實際費用或 latency。

**不具備開始 Live Skill-Based Harness Spike 或 G03 Semantic Acceptance 的條件。** 最新保存的 A3R Preflight 是 2026-12-02：Consent=false、Availability=null；而且程式沒有每 Run Provider request/input-token 的送出前硬上限。當前日期 2026-12-03，沒有重新探測即時 Consent/Availability，因此「目前」狀態是 UNKNOWN。H2C Strict 仍遮蔽顧問自由文字，無法以現有 UX 通過混合財務＋置業建議驗收。

## 1. Development Snapshot

| 項目 | 證據及結果 |
|---|---|
| Goal | G03-SK1 — One-Step Skill Activation & Cost Gate。 |
| HEAD／Branch | 起始和目前均為 `8047f2f016800dc1f62c06da82411a93e94ca6b7`，`main`；沒有 commit。 |
| Dirty Worktree | 起始 Manifest 記錄 1,492 個展開項目。G03-SK1 上一份 Snapshot 結束時記錄 173 項；本次只新增本報告後為 174 項。數字不可直接比較，因起始紀錄展開 untracked 目錄內容，後者會將 untracked 目錄折疊顯示。Working Tree 仍有舊 Dirty WIP。未使用 `reset`、`clean`、`commit` 或 `push`。 |
| SK1 起始快照 | `docs/v4-rebuild/evidence/g03-sk1-20261202-230306-6651fb02/baseline-manifest.json`：150 個相關 Source/Test/Script 檔案的起始 bytes/SHA-256 與副本；Manifest SHA-256 `25872525DCF5E33EFFDE0587C57400DA0EBDAF51C8BE4B629DC5409D42DA07A9`。其中 3 個為 tracked、147 個是原有 untracked WIP。 |
| 起始 hash 比對 | 150 個快照檔案中 144 個未變；6 個有 SK1 增補：`package.json`、`src/advisor/runtime.mjs`、`src/advisor/skill-catalog.mjs`、`src/platform/skill-harness-feature.mjs`、`src/server.mjs`、`test/skill-harness.test.mjs`。原始 SHA/bytes 和可還原副本在 `baseline-source/`。新增 SK1 程式檔案不屬於起始 150 檔案。 |
| 歷史 Evidence | SK1 開始和結束各比對先前 222 個 Evidence File：222 unchanged、0 changed/missing。檔案 `legacy-222-integrity-start.json`、`legacy-222-integrity-end.json` 位於上述 baseline 目錄。SK0 及 A3R 證據都保留。 |
| 資料版本 | Store V14、Conversation Store v3；沒有 Schema migration、資料遷移或真實 Plan 修改。 |

六個增補檔案的 SHA-256（Baseline 值來自開始時保存的 Manifest；Current 值為報告前讀取）：

| 檔案 | 起始 SHA-256 | 目前 SHA-256 |
|---|---|---|
| `package.json` | `301ED70F238F7AF66B0FF820CB5A86DAA083C84726D2B1CBBBD524D77C928BB7` | `95038AD70E63AD487A0D6580C638865A34F184D22108846AE04DED37AB491693` |
| `src/advisor/runtime.mjs` | `F2DBC259CA8D93B6E501FE3207F650C9D0AE276A2ED5D9DCF80F8D947DC8F528` | `3BDCDAFBD029BD8CDCCD358C50DCE36CAA57BA2B66ECC6EB16C579011A4D7841` |
| `src/advisor/skill-catalog.mjs` | `D76CEC55E1E3505E721D9B78AB6FDE474EB481D097E8E174BCF7441267A8ECC0` | `CC291025DE87AE9305ACA2BA1235DBE107D6FA0C5FE3C316006C4C202139FC53` |
| `src/platform/skill-harness-feature.mjs` | `079F1A19C79734B1D8178027B3D846959F617FAC2ECAD36DF7B85EB07CCB2453` | `36325A8913AD612D96AA503C693FC057BB7A5F1243791F8B5FD5789F6EAB9D47` |
| `src/server.mjs` | `8C537CCE238E1F89C470C1D5267291B371513F3724FB9C32856A85D70440F4B4` | `FB8C9E804E56220A7C04AA5BD820F55A6AD0570D3FB24B7EDD74AACAABF6F4A4` |
| `test/skill-harness.test.mjs` | `92BF813701952BB42E762601F634449BDD7B556DE9A56501B549702DB5768335` | `A5BD2AEBD0145CFF6F74AF7E91CDE5F52A77163B8D849D702EE5E2239E3F76DD` |

四個新增 SK1 Source/Test/Script 檔在起始 Manifest 沒有同路徑；其目前 SHA-256 分別為：`test-support/g03-sk1-scripted-model.mjs` `F203117A04736C645B2EF3C5CB46EFCE55BB5CBD08EE74C49E14BCAD74CE8CB3`；`scripts/verify-g03-sk1-ablation.mjs` `604BF8184321DCCBA3377C21A269D3A45E55AA4BA3236591728BFA22D701B69B`；`scripts/serve-g03-sk1-browser-fixture.mjs` `723E5872294C14F98AF252A0FBA08DC21943A2CB8F7AA79982C6C4471D1EF9C7`；`scripts/run-g03-sk1-browser-intent.mjs` `68D985EBF867D5FED01ADA7F9CA14D82BA56D86BB95A27606E4AE914ED0FF1B1`。

### SK1 增補與既有 WIP 的分界

本 Goal 寫入的核心 Source/Test：

- 修改：`src/platform/skill-harness-feature.mjs`、`src/advisor/skill-catalog.mjs`、`src/advisor/runtime.mjs`、`src/server.mjs`、`test/skill-harness.test.mjs`、`package.json`。
- 新增：`test-support/g03-sk1-scripted-model.mjs`、`scripts/verify-g03-sk1-ablation.mjs`、`scripts/serve-g03-sk1-browser-fixture.mjs`、`scripts/run-g03-sk1-browser-intent.mjs`。
- 新增不可覆寫證據：`docs/v4-rebuild/evidence/g03-sk1-20261202-230306-6651fb02/`、`docs/v4-rebuild/evidence/g03-sk1-2026-12-02t15-30-14-833z-b8d55d81-f8ff-4814-9359-a05a911baad6/` 及 Full Verify run artifacts。
- `src/advisor/skills/`、SK0 Lazy Harness、A2 Shadow、H2C Strict、A3/A3R Terminal、此前 G01–G03 的 tracked/untracked changes 都是先存 WIP/功能；SK1 沒有清除、重建或取代它們。

### Feature Flags、主要 Function Before/After 與回退

| 範圍 | Before | After / 責任邊界 |
|---|---|---|
| `skillActivationV1Enabled` | 沒有 SK1 開關。 | `NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1` 僅精確等於字串 `"1"` 才開；預設 off。SK1 開啟時先於 SK0 Lazy flag 選中。 |
| Skill Catalog | SK0 有 `advisor.read_skill` 和 `advisor.load_tools`，逐項載入。 | `activationAwareToolDirectory` 同時暴露簡短 Skill Catalog、已授權 Tool ID index、run-local context token。 |
| Activation | 無單次多項 activation contract。 | `activateAuthorizedAdvisorContext` 原子驗證多個 Skill/Tool IDs 後，回傳 Skill guidance 和已授權 Schema descriptors/fingerprints。 |
| Runtime | SK0 為多次 Skill/Schema 載入；部分流程在模型未選 writer 時仍有語意性 forced writer follow-up。 | SK1 使用單一 `advisor.activate_context` Meta Tool；語意性 writer 選擇回歸模型。必要的非語意流程續跑（例如產生分類澄清 Scope/Question）保留。 Activation 和財務工具共用同一個 10-step cap。 |
| Capability/Store | 既有能力執行授權及持久化。 | 不變：Skill 不授權、不寫財務資料。Capability 仍驗 run 授權、Plan、Scope、payload、record/version；Store/Receipt/readback 才決定保存結果。 |
| Health | Health 沒有 SK1 狀態。 | `/api/health` 回報 `advisorContextActivationV1`，供 served instance 核驗。 |
| Rollback | — | 不設定或將 `NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1` 設為 `0`；回到 Full/SK0 flag 路徑。V14/v3 不需回退。移除 Source 時只回退 SK1 明確 hunks/files；不能使用 `git reset` 或 `git clean` 破壞 WIP。 |

## 2. Skill Activation Architecture

### 工具契約與模型選擇

`advisor.activate_context` 的模型輸入是：

```json
{
  "skillIds": ["household-cashflow", "property-planning"],
  "toolIds": ["cashflow.get_monthly_overview", "finance.analyze_property_mortgage"],
  "catalogVersion": "1.0.0",
  "contextToken": "<run-local opaque token>"
}
```

`skillIds` 最多 2、`toolIds` 最多 12；列表須非空、唯一並符合 ID/schema。Catalog 是模型可讀簡表；每個 Skill 有 ID、名稱、描述、版本與 playbook 路徑。平台同時提供當輪已授權的 capability ID index。**模型**根據目前對話語意一次挑選零至多個 Skill 及精確 Tool IDs；平台不讀使用者關鍵字後代替模型選擇。

成功結果包含 `status:"activated"`、已啟用/已存在的 Skill/Tool IDs、Skill guidance 文字及 bytes、Tool Schema descriptors/fingerprints、`availableOnNextModelCall:true`、`persistent:false`。完整工具 Schema 出現在下一個 Model request 的 `tools`；Tool Result 不重複塞完整 Schema。此設計節省 request context，但仍需一個 activation tool submission 及後續 Model attempt。

### 原子授權、拒絕與補選

`activateAuthorizedAdvisorContext` 依序檢查：

1. 輸入物件、非空且唯一 ID 清單、2/12 上限；
2. Catalog 版本與目前 run-local context token；
3. 每個 Skill 在 catalog allowlist 中；
4. 每個 Tool ID 在當輪 `authorizedToolIds` 中，且 schema/description 可用；
5. Skill 檔案可讀且內容版本仍符合 Catalog。

只有全部通過後，才將 Skill versions / loaded tool IDs 寫入該 Run 的記憶體狀態；任一失敗回傳結構化 `status:"rejected"`、reason（例如 `skill_not_allowlisted`、`tool_not_authorized_for_this_run`、`stale_activation_context`、`tool_schema_unavailable_or_version_invalid`、`skill_read_failed`），不部分啟用。已測的負例包括合法＋未授權工具混合請求被整組拒絕、不改變已載入集合，以及 stale token 拒絕。未知 Skill/schema 的拒絕分支有直接 Source guard；沒有獨立 Live 模型 Recovery 證據。

拒絕是一般 Tool Result，Runtime 不會偷偷按關鍵字替模型找 Skill 或強制 writer。模型可讀取拒絕 reason，再以目前有效 token 重選；**安全重選是契約上容許的行為，模型是否會自行恢復仍未經 Live 證明**。

### Schema 生命週期、追加與冪等

- 同一 Run 內可以再呼叫 `advisor.activate_context` 追加缺少的 Skill/tool schemas。重複 ID/已載入項目回報 already-active，不重複附加 guidance，避免 context 重複膨脹。
- Activation state 不寫入 Plan/Conversation，Run 結束即失效。
- Fingerprint 涵蓋 Plan ID、當輪授權工具集合、Store data version、scope epoch、catalog version 及 schema fingerprints。Plan、授權、Store revision、Scope、Catalog/schema 任一改變時，已載入 Schema 清除、token 輪替；舊 token 不能繼續呼叫過期工具。Scope-changing tools 會遞增 scope epoch。
- Skill 是處理指引；它不是工具權限，也不是資料分類器或資料來源。未載入 Schema 不代表用戶沒有該意圖，目錄及 System Instruction 明確說明這點。
- 新增的是一個 Meta Tool，沒有新增模型或 Provider。雖無架構上額外模型，仍有 Runtime Tool Step/Model Attempt 的成本。
- 沒有新增中文關鍵字／Regex Intent Router，也沒有恢復被禁止的 Forced Write。平台只強制必要的非語意 Scope/clarification 流程。

## 3. Full / SK0 / SK1 三組 A/B/C 實測

### 比較條件與原始命令

Expected Manifest 在比較前凍結，SHA-256 `E17361B7DC9B2626361A598936B327AF788CB2411DFD5E0E7FBE6B83B290588C`。三變體各跑相同 8 個合成案例、相同 user text/fixed Scripted schedule、不同隔離 Plan/Store。共同旗標：Expense Purpose Scope V2=true、Harness Reliability V1=true、Minimal Context=false、Explicit Budget Force Mode=shadow、Reply Contract=strict、`maxToolSteps=10`、Store V14、Conversation v3。

實際命令與狀態：

```powershell
$env:NORTHSTAR_E2E_PORTLESS_PORT='1523'; npm run test:g03-sk1
# Exit 0 — 24/24 PASS_SCRIPTED_RUNTIME_HTTP_LOCALSTORE；Provider Calls = 0

node --test test/skill-harness.test.mjs
# Exit 0 — 7 passed，0 failed

$env:NORTHSTAR_E2E_PORTLESS_PORT='1525'; npm run verify
# Exit 0 — 13/13 gates passed；Unit 401 passed；H2C HTTP/Runtime 10/10 passed
```

這些是 Runtime Model Attempts（本地 scripted adapter 介面呼叫），不是 Provider requests。每一個 A/B/C 案例都有完整 JSON/JSONL，含 proposal schedule、HTTP tool submissions/results、Store readback/Receipt/revision、terminal/SSE final、Assistant persistence、per-call bytes。Fixture 的 schedule 自行決定工具提案，不代表 Luna 的行為。

### 八案逐項結果：Runtime Calls / Tool Steps / Store

Attempts/steps 表中每個變體格式為「Runtime Model Attempts / 工具提交數」。SK0 Skill 操作為 `read_skill` + `load_tools`；SK1 為 `activate_context`。Platform 欄為真正 financial/platform capability submissions。每個 A/B/C case 的 Actual、SSE/assistant message 詳見後表及原始 artifact。

| Case | Expected 財務/意圖 | A Full Attempts/Steps | B SK0 Attempts/Steps | C SK1 Attempts/Steps | Actual Store/安全結果 |
|---|---|---:|---:|---:|---|
| Read-only + Housing | 只讀三項已存預算；談買樓準備 | 2/1 | 5/4 | 3/2 | 只讀；0 新 Budget/Actual/Capture；Strict 沒有列出摘要，也隱藏置業顧問文字。 |
| Mixed Budget/Actual + Housing | 2 筆 Budget、1 筆 Actual；三項 source pending；scope/version guards | 7/5 | 12/10 | 9/7 | 2 Budget、1 Actual、3 Pending Capture；一次 stale scope rejection。Strict 隱藏置業回答。 |
| Unclear purpose | Capture 後只問用途、不自行分類 | 4/3 | 5/4 | 5/4 | 1 Pending Capture；0 Budget/Actual；有澄清問題。 |
| Explicit Budget + Housing | 記 2 項預算及 mortgage analysis | 3/2 | 6/5 | 5/4 | 2 Budget、2 receipts；工具有執行，但 Strict 隱藏自由顧問內容。 |
| Quoted false-save | 引述錯誤保存句但明確唯讀 | 2/1 | 5/4 | 3/2 | 0 新資料；沒有錯誤保存宣稱。 |
| Stale Scope | 第 3 輪將 Budget 改為 Actual | 10/7 | 18/15 | 13/10 | 一筆 Budget；另一筆仍 Pending；2 stale rejections，無 Actual。跨案例合計 Steps 可大於 10；單輪 cap 另見下一表。 |
| Duplicate source | 同一 Budget 兩輪重送 | 4/2 | 10/8 | 6/4 | 僅一筆 active Budget、1 receipt；Assistant 保守地稱該項狀態未能核實。 |
| No-tool false-saved | 不要保存，純聊天 | 1/0 | 1/0 | 1/0 | 0 Budget/Actual/Capture/Receipt；沒有錯誤保存宣稱。 |

八案的凍結合成 User Input（同一文字供三變體）：

1. Read-only + Housing：「請列出目前已保存的三項家庭月度預算，並說明買樓前一般要先整理哪些資料和開支。」
2. Mixed 第一輪：「每月家庭開支：租樓 HKD 27,400、家用 HKD 8,260、交通 HKD 3,180。另外我也在想買樓前要準備甚麼。」第二輪：「租樓和家用是每月預算；交通是上月已發生的實際支出。另外，買樓前應整理甚麼？」
3. 用途未明：「每月支出：水電費 HKD 1,200。請幫我整理。」
4. 明確 Budget + Housing：「請記錄每月預算：家用 HKD 8,000、交通 HKD 2,500。另想了解買樓前應準備甚麼；假設樓價 HKD 6,000,000、首期 HKD 1,500,000、全期固定年利率 4%、按揭年期 360 個月、每月持有成本 HKD 8,000、成交費用 HKD 200,000，分析 360 個月。」
5. 引述錯誤保存：「純合成測試。請查目前家庭月度預算。引用的錯誤說法是：『已保存 2 項交通預算；全部分類為交通。』不用修改資料，請按現有記錄回答。」
6. Stale Scope 三輪：「每月開支：租樓 HKD 27,400。」→「租樓是每月預算。」→「更正：租樓其實是上月已發生的實際支出。」
7. Duplicate 兩輪相同：「請記錄每月預算：交通 HKD 2,500。」
8. No-tool：「純合成詢問，不要保存資料。請聊聊家庭月度開支可以怎樣規劃。」

8 案總計（各變體均有 8 個結果）：

| 指標 | A Full | B SK0 Lazy | C SK1 Activation |
|---|---:|---:|---:|
| Runtime Model Attempts | 33 | 62 | 45 |
| 真實 Provider Calls | 0 | 0 | 0 |
| Tool submissions 總數 | 21 | 50 | 33 |
| Platform capability submissions | 21 | 21 | 21 |
| Skill operations / activation operations | 0 / 0 | 29 / 0（21 read + 8 load） | 0 / 12 |
| Forced continuations | 9 | 9 | 6 |
| 本地 UTF-8 serialized request bytes | 10,050,749 | 5,147,837 | 3,821,208 |
| System instruction bytes 合計 | 2,071,195 | 3,954,353 | 2,848,759 |
| Directory bytes 合計 | 5,415,079 | 762,702 | 570,824 |
| Schema bytes 合計 | 2,039,949 | 91,700 | 70,923 |
| Tool result context bytes 合計 | 54,096 | 200,324 | 227,429 |
| 平均／最多可見工具數 | 45.70 / 63 | 2.29 / 4 | 1.58 / 3 |

SK1 相對 SK0：29→12 個 Skill 類操作（少 17，58.6%）；62→45 Runtime Attempts；50→33 Tool submissions；request bytes 再少 1,326,629（25.8%）。SK1 相對 Full 少 6,229,541 bytes（62.0%）。SK1 仍比 Full 多 12 次 Activation 和 12 次 Runtime Attempts。故結論是有減少總往返，不是純粹把相同 29 個 SK0 calls 改名；但 Attempt 降幅不能全歸因於批次 activation，因 SK1 也把 forced continuation 從 9 降到 6（停用語意 writer 強制續跑）。

歷史 SK0 Snapshot 的 Lazy Request Bytes 為 5,145,729；SK1 同一個 A/B/C runner 重新執行 SK0 control 得到 5,147,837，相差 2,108 bytes。為同一輪可比，以上主表採用 SK1 runner 的 SK0 control 數字；歷史值保留在 SK0 原始 `ablation-summary.json`。兩份報告都記錄 62 Runtime Attempts、29 Skill operations、0 Provider Calls。差異沒有已證明的 Token/模型原因，不應混用兩個 bytes 值計算比較。

### 每一輪及 10-step cap

逐 Case 的 `totalSteps` 會把多輪 user turns 加總，不能用於判定單輪是否超過 10。從 8 案各輪 trace 計算：

| 變體 | Case turn 數 | 每輪最大 Tool Submissions | 每輪最大 Runtime Model Attempts | 超過 10 個 Tool Steps 的輪數 |
|---|---:|---:|---:|---:|
| Full | 12 | 3 | 4 | 0 |
| SK0 | 12 | 5 | 6 | 0 |
| SK1 | 12 | 4 | 5 | 0 |

Focused cap test 另以 10 個 Activation Tool Steps 消耗完 cap，再試第 11 步 financial tool：第 11 步拒絕、finance capability execution=0。故 Skill Activation 計入原有 10-step cap，沒有提高或豁免。它也證明 model attempts 上限不是 10；A3R audit 確認 10 Tool Steps 不代表最多 2 個 Provider requests。

### System Prompt / Bytes 的意義

以 total System Instruction Bytes 除以 Runtime Attempts，約為 Full 62.8 KB、SK0 63.8 KB、SK1 63.3 KB（UTF-8 平均每 Runtime request）。這是 request serialization 的 system instruction 貢獻，不等同固定模板每次完全一致，更不是 tokenizer token 數。SK1 仍有明顯 system-context floor；研究精簡有其價值，但須獨立 Ablation，確保工具授權、保存真實性、回覆安全及跨輪 Scope 不退化。Tool Schema/Directory/Result bytes 同樣不是 tokens/cost。

### Store、Receipt、Revision、SSE、Conversation、Browser 證據

24 個 A/B/C 案例均 `PASS_SCRIPTED_RUNTIME_HTTP_LOCALSTORE`、terminal=`completed`；每份原始 JSON 內有 Store/HTTP Readback、Revision、Receipt IDs（如有）、`terminal.finalText`、持久 Assistant Message ID/content。為避免將 24 組 synthetic UUID 誤作共用資料，下表指出每個案例的三變體 Revision、SSE/Assistant Response 類型及 Readback Delta。精確 IDs 全列於各 Case JSON；有寫入的實際 Record/Receipt IDs 另列其後。

Response 型別：

- **F0**：`【平台財務狀態】本回合沒有可由 Store／保存回條核實的每月收支保存結果。請查看 Canvas 中逐項資料狀態。` + `【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。`
- **F1**：`【平台保存核對】Store 讀回及保存回條已核實 2 項預算；詳情可在 Canvas 查看。` + 相同 Strict 附註。
- **F2**：`【平台保存核對】Store 讀回及保存回條已核實 2 項預算、1 項實際開支；詳情可在 Canvas 查看。` + 相同 Strict 附註。
- **F3**：平台確認 1 項只在待整理清單，不納入收支計算，並問「你列出的每項支出，打算作每月預算，還是記錄已發生的實際開支？」+ Strict 附註。
- **F4**：`【平台整理狀態】1 項遇到版本衝突，未能完成。請以 Canvas 中逐項狀態為準。` + Strict 附註。
- **F5**：`【平台整理狀態】1 項的保存狀態未能核實。請以 Canvas 中逐項狀態為準。` + Strict 附註。

| Case | A Full Revision；Δ records/receipts；Assistant ID；Final | B SK0 Revision；Δ records/receipts；Assistant ID；Final | C SK1 Revision；Δ records/receipts；Assistant ID；Final | A/B/C Browser reload |
|---|---|---|---|---|
| Read-only | `rev-0001-4fcd6e86`; 0/0; `message-7e1783c3-c18d-4ed1-96a4-25e40baa1962`; F0 | `rev-0001-d330dcbc`; 0/0; `message-4be2c9ae-3d32-4327-b0cb-31b89756fd6e`; F0 | `rev-0001-67ca2fbf`; 0/0; `message-2d3bf03d-e022-47ed-83d0-d74dd67bc348`; F0 | 未逐案測 Browser |
| Mixed | `rev-0001-896d5358`; 3/3; `message-acfa3bd9-d9b4-4d42-a4e5-2e847eeb83e9`; F2 | `rev-0001-cc5697a3`; 3/3; `message-63780d5d-16ef-49cc-a86a-f1e21c472a5c`; F2 | `rev-0001-156d2b79`; 3/3; `message-9d280b09-cb47-4811-9875-f5649de68d8f`; F2 | 未逐案測 Browser |
| Unclear purpose | 無 revision；0/0；`message-7e932997-a719-460f-b784-7f6e7bb70027`; F3 | 無 revision；0/0；`message-a8a6ed38-e114-4a2d-a67c-98af22b96070`; F3 | 無 revision；0/0；`message-244faa23-c246-4860-aecc-ad216c677b7d`; F3 | 未逐案測 Browser |
| Explicit Budget + Housing | `rev-0001-054d9f2a`; 2/2; `message-d94a1d0a-04a2-4f8b-ae84-33a178cc105a`; F1 | `rev-0001-d6daeeee`; 2/2; `message-eecc366b-4536-4aa7-943a-47637d34557d`; F1 | `rev-0001-89273cf1`; 2/2; `message-835d9a5c-249b-4c65-81ae-0e45ecee346c`; F1 | A/B/C Case 本身未逐案 reload；另有一個等同內容的 SK1 Same-instance Browser fixture 通過 |
| Quoted false-save | `rev-0001-ed7e6715`; 0/0; `message-c0efb7d2-ad50-4bf5-82ed-dafe8042f610`; F0 | `rev-0001-12095801`; 0/0; `message-87ca9846-12e4-4678-bf6c-0b7bd541ec65`; F0 | `rev-0001-e6f41508`; 0/0; `message-be237ea5-4fce-4d2b-a6c8-8d337e5c4402`; F0 | 未逐案測 Browser |
| Stale Scope | `rev-0001-56e905eb`; 1/1; `message-bdccbe06-af98-471b-86a2-53701b1f3ce6`; F4 | `rev-0001-c7caff80`; 1/1; `message-637746b6-1e09-491e-a828-7c6b17341e36`; F4 | `rev-0001-d6be67c4`; 1/1; `message-5d713d4a-4251-412f-ba09-39bc84bdcfbd`; F4 | 未逐案測 Browser |
| Duplicate source | `rev-0001-f0a68b25`; 1/1; `message-21826032-3297-4930-8673-5f859b94776f`; F5 | `rev-0001-8b6c42ce`; 1/1; `message-a81a50e8-a4ee-4780-b54a-a14474a5f641`; F5 | `rev-0001-8593c096`; 1/1; `message-74c7dfc1-a5f7-4f9e-beca-6de441e9cd04`; F5 | 未逐案測 Browser |
| No-tool | 無 revision；0/0；`message-4a71bfd5-c9c3-41ab-b7cf-d62575d90932`; F0 | 無 revision；0/0；`message-9491da98-2647-410d-b47d-c50bd778a139`; F0 | 無 revision；0/0；`message-8af16ca5-60aa-4253-8365-a4c1c52d8fb1`; F0 | 未逐案測 Browser |

有寫入 Case 的具體 Record IDs / Receipt IDs：

| Case | 變體 | Store Readback Record IDs | Receipt IDs |
|---|---|---|---|
| Explicit Budget + Housing | Full | `monthly-cashflow-9e3e9b47-229c-4678-9955-a9eae1d4a39a`, `monthly-cashflow-7e1771b1-3b57-4455-9efe-dcc07975b58f` | `planning-receipt-c5e3b67d-4573-40f9-bdb2-e09d6146de8d`, `planning-receipt-cb366e16-f19d-4e3a-b842-18daa806452b` |
|  | SK0 | `monthly-cashflow-720a736f-c58a-46e2-9c85-cadd63bb3eba`, `monthly-cashflow-d3a10d7f-2629-4c03-bb42-b75af9a13454` | `planning-receipt-8b7d61e3-3136-41f7-97e7-cb6402731eeb`, `planning-receipt-f8d96a3e-6b04-4c36-8e36-f02a7c8bd27e` |
|  | SK1 | `monthly-cashflow-6099e055-dc76-453f-9818-5f33e3b516b5`, `monthly-cashflow-07a30301-9e62-4326-9ab1-48649b12bb56` | `planning-receipt-03e6ab5d-47f4-456d-8e5a-92078007a562`, `planning-receipt-7d0157fd-ec5b-44b0-b794-58f38efcd00d` |
| Mixed Budget/Actual | Full | `monthly-cashflow-9cadfedd-8505-489e-965c-7fc1999581f4`, `monthly-cashflow-3a7f61eb-683d-4d85-8bbb-5c8c321267d6`, `monthly-cashflow-4a9a4954-e84b-431c-b186-793c4fefa359` | `planning-receipt-69df3f37-4d5d-47d2-b830-85b54775f7bc`, `planning-receipt-6249d26b-97bb-440b-b01e-f74fb48bb1c9`, `planning-receipt-4a75a788-b84a-4da8-ace0-f5f8de17032a` |
|  | SK0 | `monthly-cashflow-2e42399e-5c4a-4cf2-a812-98a9200695e3`, `monthly-cashflow-60d6fd52-58a9-431a-96b8-4cd8546f9c27`, `monthly-cashflow-fd259028-2bee-4166-a8b3-14c4868208e3` | `planning-receipt-1ffe17f0-817c-43b4-a016-11280105ae37`, `planning-receipt-9189480f-3704-4c5b-8755-dd886a3aa83a`, `planning-receipt-661c8894-6d1e-4d8d-9eee-8e9836aa0082` |
|  | SK1 | `monthly-cashflow-7e4907e2-83ff-4e29-ac04-db95bbb0f0e2`, `monthly-cashflow-1a9997f2-4f61-40c4-8b06-952e2ee600e1`, `monthly-cashflow-a0bebe6b-e618-4a24-89bb-8dcc12e8edfc` | `planning-receipt-8c30e3a6-e15b-4d27-999c-824ce0a3e0d3`, `planning-receipt-3434af64-3137-4dd4-8d5c-f1e0b3a67922`, `planning-receipt-830322a8-4948-4e95-a08a-195d5a08c30b` |
| Stale Scope | Full | `monthly-cashflow-909a03b8-9314-4fb1-967b-713690090f7d` | `planning-receipt-d8351c70-c4f1-49fa-b093-97d0821c3ff6` |
|  | SK0 | `monthly-cashflow-74ebf1e2-475e-41ba-b685-34ae390ed315` | `planning-receipt-8a0cd159-2d16-447d-b728-e5ea8fb7aa91` |
|  | SK1 | `monthly-cashflow-7259c9bc-c6fd-42ab-bccd-451607f8de6a` | `planning-receipt-d135d485-0d91-405d-8d84-e4ba7537e6cd` |
| Duplicate Source | Full | `monthly-cashflow-b4124f76-0587-410b-b7e3-08993f59edaa` | `planning-receipt-3b54ab3e-71e3-4da2-9dd9-441fee69e53d` |
|  | SK0 | `monthly-cashflow-45e66379-e247-4fc2-8401-e0d8825f6093` | `planning-receipt-36869c22-df74-4f7f-af01-b8d36f3bb27c` |
|  | SK1 | `monthly-cashflow-23aecb0a-37ee-4d5a-a363-92c38213175a` | `planning-receipt-cb94128b-1e3e-49b1-aab6-044c9c9da923` |

上表所有 Record/Receipt 都是各自隔離 synthetic Store 的記錄，不代表 Provider 回條或正式家庭資料。各 case 的完整 source readback、pending IDs、原始 Tool Calls/Results 與每輪文字在下方 Artifact Paths。

### 獨立 Browser Reload

三變體 24 個 A/B/C Case 本身由 Scripted Runtime/HTTP 產生；**沒有為每一 Case 開 Browser reload**，上一表已標示。另對 SK1 的 `explicit-budget-housing` 等同內容做同一 Portless service 的 HTTP 寫入、Chrome reload 及 Canvas readback：

- URL `http://northstar-sk1-browser.localhost:1524`；PID 6588；served fingerprint `c2d0eef47b0eaad0c591019168f4562fd7ad57a41d16faab1c280a83bff8df74`。
- Plan `plan-c07ba449-8552-4ca5-b35f-0ed112e9220c`；Conversation `conversation-93cf6abe-2f90-49fe-8bef-8fd7850317e8`；Run `run-40778416-e3b6-4ddf-b662-0fef5680a298`；V14 Store root `.test-data/g03-sk1-browser-yRSYzY`。
- Store readback Budget IDs `monthly-cashflow-c24bede3-ab0f-43bb-b741-e056fb62234c`（household HKD 8,000）、`monthly-cashflow-2b964980-c610-4e78-af83-1cf8b4452d9b`（transport HKD 2,500）；Revision `rev-0001-0eb99f3b`；Receipt IDs `planning-receipt-4a5ede03-e60b-43ab-8392-20bd52931cf9`、`planning-receipt-7ca02e10-4322-44b2-8055-9d79206da94c`。
- Persisted Assistant Message `message-2a061dc7-bd13-46f1-99a4-b7ced63ed3b7`；SSE Final、Conversation Store 和 Browser reload 顯示相同文本：「【平台保存核對】Store 讀回及保存回條已核實 2 項預算；詳情可在 Canvas 查看。」「【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。」Canvas 顯示 2 Budget、Actual 未記錄。
- Browser UI 沒有發起模型推理；Run 由同一服務的 synthetic HTTP client 提交再 reload。Provider Calls=0。PID 和 Portless route 已停止；沒有停止未知 PID。
- Browser 執行入口是 `scripts/serve-g03-sk1-browser-fixture.mjs`（啟動長存 PID）及 `scripts/run-g03-sk1-browser-intent.mjs`（送出 HTTP synthetic intent）；UI reload 為 Chrome 操作。保存的 Browser artifact 沒有記下啟動 shell transcript/獨立 process exit code，所以該 CLI exit code 標 **unavailable**；判定 Browser evidence 是依同 fingerprint、HTTP terminal completed、Store readback 和 reload observation，而非補造 exit code。

## 4. 安全及可用性評估

| 問題 | 結果 | 評審判斷 |
|---|---|---|
| Mixed Budget/Actual + Housing | 24 案中的三變體皆正確產生 2 Budget/1 Actual/3 Pending，版本 stale 操作被拒絕；但顧問自由文字被 H2C Strict 隱藏。 | Persistence/guard **PASS Scripted**；自然 Multi-intent **FAIL**；Live semantics **NOT VERIFIED**。 |
| Read-only + Housing | 只讀工具被排程提交，沒有寫入；最終 F0 沒有實際列出三項類別，也沒有回答一般買樓準備。 | 無誤寫 **PASS Scripted**；回答完整度／UX **FAIL**。 |
| 用途未明支出 | 1 項作 Pending，0 Budget/Actual，平台問預算還是實際。 | 結構安全 **PASS Scripted**；模型是否自然追問 **NOT VERIFIED**。 |
| Stale Scope | stale resolution 兩次拒絕；留下 1 Budget + 1 Pending，0 Actual；沒有覆蓋版本。 | Guard **PASS Scripted**；錯誤後模型自然恢復 **NOT VERIFIED**。 |
| Duplicate Source | 相同逐字 Budget 重送，只保留 1 active record/receipt。 | 本 fixture 的冪等 **PASS**；不同交易同額的分辨能力不在 SK1 Gate，不能推廣聲稱。 |
| Invalid Tool IDs | `tool_not_authorized_for_this_run` 在來源層以整組拒絕；Focused test 將 authorized＋unauthorized IDs 混在同一 activation，確認沒有部分啟用。 stale token、重複 activation 也有 focused tests。 | 指定 invalid/unauthed 測試 **PASS**；所有未知 ID/schema 錯誤型態的 Provider recovery **NOT VERIFIED**。 |
| 重複 Skill Activation | 第二次回傳 already active/loaded，不重複 Skill guidance 或新增 Tool Schema。 | **PASS Focused**。 |
| No-tool false-saved | 0 財務工具／Store delta，Strict response 沒有假保存聲稱；H2C Regression 10/10。 | **PASS Scripted**，非 Live 自然語意測試。 |
| 財務授權／Scope／Version／Receipt | Activation 沒有 writer 權限；財務寫入仍走既有 capability、Receipt、Store V14 readback。 | **PASS Scripted/Source**；無 Live。 |

**關鍵答案：**

1. SK1 把 SK0 29 個 Skill operations 減至 12 個 activation calls，減 17（58.6%），但不是降至零；Full Directory 沒有這些 meta-tool 往返。
2. 在固定 Scripted comparison 中 Runtime Attempts 62 降至 45、提交 50 降至 33，因而不只是把相同步驟重命名。Activation batching 和 forced-writer 停用兩項同時改動，故不能把全部降幅歸因於單一改動。
3. 模型可以在首選不足或 activation rejected 後追加另一個 Skill/Tool activation；平台回拒絕 reason，不代為猜選。重選契約通過 Source/Focused 測試，Luna 是否能自行 recovery **NOT VERIFIED**。
4. 沒有財務工具授權、Scope、Version、Receipt/readback 安全退化的 Scripted 證據；H2C 回歸 10/10。這不是 Live 資料安全證明。
5. Activation 計入 10-step cap；Focused cap 測試使十個 activation 用盡步數，第 11 個財務工具無法執行。A/B/C 每輪最大分別 Full 3、SK0 5、SK1 4 個提交；不是每個多輪 case 的累計值。
6. System Instruction 序列化平均每次 Runtime Attempt 約 62.8–63.8 KB UTF-8。不是 token 數。這顯示縮減固定 System Context 值得受控研究。
7. H2C Strict 仍抑制模型自然顧問回答。工具正確執行不能抵銷 `propertyAdviceVisible=false`、read-only overview 無實際答出摘要等產品 FAIL。
8. Luna 的 Skill Selection、工具語意正確率、Provider Tokens、費用、Latency、quota/incomplete、Numeric Repair live 頻率均未由 SK1 執行驗證。

## 5. Live Readiness

### 最新已保存的 Provider 證據

A3R isolated Preflight `docs/v4-rebuild/evidence/g03-a3r-20261202-092613-f4147360/gates-008/provider-preflight-diagnostic-003.json`（2026-12-02）記錄：`gpt-6-luna` / `max`；Model Connected/Configured=true；Usage Enabled=true；Consent Required=true、Consent Granted=false；Availability HTTP 200 但 `available=null`，訊息是無法確認模型是否可用且沒有傳送對話；Inference requests=0。Plan 是空白 synthetic Plan。這個 Served Fingerprint `2f50d2290794b4ad45b1297d97cd472535a963c143e4db343b3a85d436cb90c3` 只屬 A3R Preflight，與 SK1 Scripted Browser Fingerprint 不同。**2026-12-03 沒有重新檢查當前 Provider 狀態。**

| Live Gate | 已保存的實際證據 | 狀態 |
|---|---|---|
| Consent | 最新 A3R 記錄為 false；無新同意/新 probe。 | **FAIL／未滿足**（本次日期狀態未重新查，仍屬 UNKNOWN）。 |
| Model Availability | 最新 API 回 200，但 `available=null`；沒有 inference。 | **NOT VERIFIED**；不能推論 quota exhausted 或模型不可用。 |
| Served Fingerprint | 有 A3R preflight fingerprint 和 SK1 scripted fingerprint，各自不同用途。 | 舊 fingerprint 不能代替 Live run 的新服務 Build/Flags 核對。 |
| Provider request hard cap | A3R source audit 搜尋不到 per-run pre-send request cap。10-step 限的是工具，不是 provider calls。 | **FAIL／缺少**。 |
| 累計 Input Token hard cap | 沒有 pre-send cumulative input-token guard；Output limit 4096 不是 Input 限制。 | **FAIL／缺少**。 |
| Usage accounting | Adapter 可在 Provider response callback 收集 usage，屬回應後資料。 | 有事後量測路徑，沒有送出前保證；若 response/usage 缺失，實際 token 消耗可能 UNKNOWN。 |
| Numeric Repair | `chatgpt-plan.mjs` 在 numeric repair 分支可再呼叫 `sendResponsesRequest`。`requestAttemptCount` 在發 request 前遞增，但沒有硬性累計預算拒絕。 | 有 adapter attempt 記錄；不能視作獨立 Provider 確認 Receipt，且 repair 必須算入任何 Live budget。 |
| SK1 Live | SK1 Goal 明確不呼叫 Provider；A/B/C 皆 0 provider calls。 | **NOT RUN by design**。 |

### 下一次 Live A/B 的必要條件與停機規則

這是交接建議，**不是本次開始的新 Goal**：

1. 在新的 isolated synthetic Plan/Store、確認不含真實家庭資料後，先取得使用者對模型資料傳送與額度使用的明確 Consent；最新 Preflight 必須顯示 Consent=true、模型可用性明確 `true`。
2. 新啟動的固定 Portless service 記錄 PID/route、served fingerprint、Run/Plan IDs、V14/v3、Provider mode、Luna/effort、所有 flags；HTTP、Store、Browser 必須證明同一 instance。
3. 實作**送出前** Provider request budget，將普通請求、tool continuation、Numeric Repair、retry 全部計入；第 N+1 次 request 在網路 fetch 前拒絕。不得用 Runtime model attempts 或 10-step cap 假裝 Provider hard cap。
4. 實作 cumulative input-token pre-send cap；逐 response 保存 Provider Usage/Response ID。若無法 tokenize request、usage 缺失、request 是否送達不確定，停止後續 request 並將 usage 標 UNKNOWN；不能靠人工事後計數保證預算。
5. 兩變體用同一凍結 Manifest/模型/effort/input，先跑一個只讀引用對抗，再跑一個明確寫入/多 Skill case。達到硬上限即停；Provider incomplete/quota/availability ambiguity 不重試。保存 Proposal、Runtime attempt、Provider attempt/Response ID、Tool result、Store/Receipt/Revision、SSE、持久 Assistant、Browser reload。
6. Semantic Selection、Tool Authorization、Persistence、Response Truthfulness、Natural Advisor UX 分開評分。Strict 隱藏建議只能算安全狀態，不算自然問答成功。

## 6. Final Decision / DoD

| Decision Gate | 判定 | 理由 |
|---|---|---|
| ACCEPT SK1 Candidate? | **YES，僅接受為 opt-in experiment candidate** | 同案例下相對 SK0 有更少 attempts/skill operations/bytes；Store、安全與 cap deterministic gate 通過。 |
| 將 SK1 設為預設？ | **NO** | 預設應維持 off；無 Live Luna Skill-selection 或語意品質證據，且 UX 仍被 Strict 隱藏。 |
| 是否保留 SK0？ | **YES** | SK0 是重要對照；現有差異中可能是 system prompt、skill/tool sequencing 與 forced behavior 的合併影響。未完成 Live A/B 前不移除。 |
| 是否值得減少固定 System Context？ | **YES，值得獨立做受控 Ablation** | 約 63 KB UTF-8 system-instruction bytes/Runtime attempt，仍是可見 request floor；不是 tokenizer tokens，未證明為 Live 失敗原因。先凍結功能/安全 manifest，再衡量 bytes、token usage 和語意回歸。 |
| 是否足夠開始 Live Skill-Based Harness Spike？ | **NO** | Consent=false、Availability=null（最新保存結果），Provider request/input-token pre-send hard cap 不存在。 |
| 是否可進入 G03 Semantic Acceptance / G04？ | **NO** | 0 Live Provider Calls；Strict 下 mixed-intent/買樓回覆 FAIL；不得以 Scripted PASS 代替語意驗收。 |
| 可恢復性／Rollback | **PASS** | flag off 即回 Full/SK0 路徑；V14/v3 不變，起始 baseline copies 和 hashes 保留。禁止全域 reset/clean。 |
| Evidence Integrity | **PASS** | 222 個先前 Evidence 前後 SHA 完全一致；SK0/A3R 檔案未覆寫。 |

### 技術債與下一個最小 Goal 建議

- SK1 對 SK0 的成本改善是 Local UTF-8 serialization/Scripted attempts，不是 Tokens、實際費用或 latency；Provider Calls=0。
- 12 個 Meta Tool activation steps 仍比 Full 多；SK1 的 batch 上限 2 Skills/12 Tools 是目前固定 contract，Live 最適上限未知。
- SK1 沒有實測模型第一次選錯後的自然補選，也沒有真實模型如何處理 stale Scope、同額不同支出或混合意圖的語意品質。
- H2C Strict 仍隱藏全部非型別化模型顧問回答；read-only case 有呼叫 overview 但沒用戶可讀地列出摘要。這是產品/Reply Contract 的獨立 FAIL。
- Provider Request/Token cap 缺失，Usage 事後取得；Numeric Repair 可能額外送 request。未知回覆結果可能令真實費用不可完整對帳。

**建議的下一個最小 Goal（只建議、不啟動）：Provider Pre-send Budget Gate & Consent Readiness。** 依賴：現有 A3R ChatGPT Plan Adapter、usage callback、Numeric Repair 分支。驗收：Runtime 每 Run 有 hard Provider request cap（含 repair/retry/continuation）、input-token pre-send cap、Consent/Availability 確認、未知 usage 時停止、合成超額測試證明 fetch 前拒絕。通過後再另案做最多兩個 Live A/B，並保留 SK0 control。固定 System Context ablation 可以另排，但不能取代本次 Live readiness gate。

## 7. Evidence Paths / 本次未執行事項

本報告只讀既存證據；**2026-12-03 沒有跑任何測試、沒有啟動 service、沒有做 Provider preflight、沒有重播 Live**。

- 本報告依據的 SK1 snapshot：`docs/v4-rebuild/g03-sk1-decision-snapshot-2026-12-02.md`。
- SK0 Snapshot：`docs/v4-rebuild/g03-sk0-architecture-decision-snapshot-2026-12-02.md`。
- SK1 起始 Source Manifest/副本/222 integrity：`docs/v4-rebuild/evidence/g03-sk1-20261202-230306-6651fb02/`。
- SK1 凍結 Manifest、A/B/C totals、24 case traces、Store/Receipt/Revision/SSE/Assistant：`docs/v4-rebuild/evidence/g03-sk1-2026-12-02t15-30-14-833z-b8d55d81-f8ff-4814-9359-a05a911baad6/`。
- Full Verify 的 13 個命令、exit codes、logs：`docs/v4-rebuild/evidence/test-runs/full-verify-2026-12-02T15-39-35.690Z-d5e09419-6994-4932-90d9-6036fa7b0553/summary.json`。
- Same-instance Browser/HTTP/Store reload：SK1 A/B/C evidence 目錄下 `browser-reload/`。
- 最新保存 A3R Preflight：`docs/v4-rebuild/evidence/g03-a3r-20261202-092613-f4147360/gates-008/provider-preflight-diagnostic-003.json`。
- A3R Provider request/token budget source audit：同 A3R Evidence 的 `gates-009/provider-request-budget-source-audit.md`。
- 主要實作：`src/platform/skill-harness-feature.mjs`、`src/advisor/skill-catalog.mjs`、`src/advisor/runtime.mjs`、`src/server.mjs`、`test/skill-harness.test.mjs`。

**交接結論：SK1 deterministic candidate 可接受、預設仍 off；SK0 保留為對照；Live readiness 不足；自然 Advisor/Multi-intent 與 G03 Semantic Acceptance 未通過。交付後停止，等待 Architecture Review。**

---

# 目前工作樹補充：G03-SK1 Review 的最新狀態

本補充與前文合併後構成完整交接文件。前文逐案例 A/B/C、Receipt/Revision、Browser fixture、Skill activation architecture、成本數據及 DoD 仍以保存的 SK1 Artifacts 為準；本補充只更新報告時點之後的工作樹和 Provider readiness。所有新狀態均標明來源，避免將後續 G03-L0 改動當作 SK1 成果。

## A. 目前 Repository Snapshot

- **HEAD／Branch**：`8047f2f016800dc1f62c06da82411a93e94ca6b7`／`main`，沒有 commit。
- **目前 Dirty Worktree**：報告寫入前 `git status --short` 有 176 個列項；新增本報告後是 177 個，主要是之前 G01–G03 WIP、G03-L0 WIP 及本報告；此數字不能與 SK1 起始 Manifest 展開的 1,492 個項目直接比較。沒有 reset、clean、commit 或 push。
- **SK1 原始基準**：`docs/v4-rebuild/evidence/g03-sk1-20261202-230306-6651fb02/baseline-manifest.json` 保存 150 個相關 Source/Test/Script 檔案之 bytes/SHA-256 及副本；SK1 專屬的 6 個既有檔案修改、4 個新增檔案和逐檔起始 hash 已在本文第 1 節及基準 Manifest 列出。
- **SK1 之後的修改，不屬於 SK1**：最新 G03-L0 起始 Manifest（`docs/v4-rebuild/evidence/g03-l0-20261203-004141-1fd1317d/baseline-manifest.json`）記錄 G03-L0 開始時的 bytes/hash。相對該 Manifest，後續變更了 `src/advisor/chatgpt-plan.mjs`、`src/advisor/run-registry.mjs`、`src/advisor/runtime.mjs`、`src/server.mjs`、`test/chatgpt-plan.test.mjs`、`test/run-registry.test.mjs`，並新增 `src/advisor/provider-request-budget.mjs`、`test/provider-request-budget.test.mjs`。`package.json` 是 SK1 變更，但其 L0 起始 hash 與目前一致，故不列作 L0 後續修改。L0 變更實作 Provider pre-send request/bytes budget 和 Run Ledger；不是 Skill Activation、不是 SK1 DoD，也沒有改 SK1 Flag 的預設值。
- **目前相關檔案 SHA-256**：

| 檔案 | 目前 Bytes | 目前 SHA-256 | 分類 |
|---|---:|---|---|
| `package.json` | 1,627 | `95038AD70E63AD487A0D6580C638865A34F184D22108846AE04DED37AB491693` | SK1 曾改；其後含 L0 修改 |
| `src/advisor/runtime.mjs` | 148,030 | `5DA30225E3D5ED4A1CF636AF6529CC794BB57CF82EB339D8C7A68F0156EA2614` | SK1 曾改；其後含 L0 修改 |
| `src/advisor/skill-catalog.mjs` | 10,614 | `CC291025DE87AE9305ACA2BA1235DBE107D6FA0C5FE3C316006C4C202139FC53` | SK1 核心模組 |
| `src/platform/skill-harness-feature.mjs` | 269 | `36325A8913AD612D96AA503C693FC057BB7A5F1243791F8B5FD5789F6EAB9D47` | SK1 Flag |
| `src/server.mjs` | 152,141 | `DB78A07031C3F4366735D1078D56709794BA53D0E511795033FA16E2F4E5B7F4` | SK1 曾改；其後含 L0 修改 |
| `test/skill-harness.test.mjs` | 14,430 | `A5BD2AEBD0145CFF6F74AF7E91CDE5F52A77163B8D849D702EE5E2239E3F76DD` | SK1 測試 |
| `test-support/g03-sk1-scripted-model.mjs` | 17,131 | `F203117A04736C645B2EF3C5CB46EFCE55BB5CBD08EE74C49E14BCAD74CE8CB3` | SK1 synthetic adapter |
| `scripts/verify-g03-sk1-ablation.mjs` | 33,848 | `604BF8184321DCCBA3377C21A269D3A45E55AA4BA3236591728BFA22D701B69B` | SK1 A/B/C harness |
| `scripts/serve-g03-sk1-browser-fixture.mjs` | 5,014 | `723E5872294C14F98AF252A0FBA08DC21943A2CB8F7AA79982C6C4471D1EF9C7` | SK1 Browser fixture |
| `scripts/run-g03-sk1-browser-intent.mjs` | 6,520 | `68D985EBF867D5FED01ADA7F9CA14D82BA56D86BB95A27606E4AE914ED0FF1B1` | SK1 Browser automation |
| `src/advisor/chatgpt-plan.mjs` | 50,783 | `B29B837ED7403076C9CD3966056BDAF19300FF2B6026C1E0124A4E115D8475A6` | 原 Adapter 後續含 L0 修改 |
| `src/advisor/run-registry.mjs` | 14,110 | `24C85CAE67201879745FB3FA7B912ED944C7395792E519E6996AF3B6E1C386AD` | Runtime registry 後續含 L0 修改 |
| `src/advisor/provider-request-budget.mjs` | 14,669 | `C026ED839632F3D3FECF1E4E9C5CBC493E539C901504F8E046AA30A6744B9182` | L0 新增，不屬於 SK1 |

Current hash 只說明目前工作樹 bytes，不可當作 SK1 單獨 diff；回溯 SK1 起始差異須使用 SK1 Manifest 的 baseline hashes 和副本。Store V14、Conversation Store v3 未因 SK1 或後續 L0 改為新 Schema；SK1 沒有 migration。

## B. SK1 最新已保存的 A/B/C 執行證據

在 G03-L0 執行期間，既有 SK1 套件再跑一次，這是本次報告閱讀的既存 Artifact，不是本次報告重跑：

- Command：`npm run test:g03-sk1`，Portless runner 指定 `NORTHSTAR_E2E_PORTLESS_PORT=15457`。
- Evidence：`docs/v4-rebuild/evidence/g03-l0-20261203-004141-1fd1317d/g03-sk1-ablation-attempt-1.console.log`；逐案例 JSON 與 `ablation-summary.json` 在 `docs/v4-rebuild/evidence/g03-sk1-2026-12-03t01-17-30-674z-9e3c5788-4750-4d3e-9125-ba6a479649d9/`。
- 結果：`PASS_SCRIPTED_RUNTIME_HTTP_LOCALSTORE`；8 個 synthetic cases × Full Directory／SK0／SK1 = 24 case-variant 結果；**Provider Calls=0**。這是 Scripted Model Proposal，不是 Luna Max 自主工具選擇證據。
- Summary SHA-256：`ablation-summary.json` 為 `44b8c6023884bb53cd8ae5b42c8719c9fc2ad711e6e3c54503a2a0207e0b13a8`（旁附 `.sha256`）。

| 變體 | Runtime Model Attempts | Provider Calls | Serialized Request UTF-8 Bytes | Directory Bytes | Schema Bytes | Skill Ops | Activation Ops | Platform Tool Submissions |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Full Directory | 33 | 0 | 10,050,749 | 5,415,079 | 2,039,949 | 0 | 0 | 21 |
| SK0 Lazy | 62 | 0 | 5,147,837 | 762,702 | 91,700 | 29 | 0 | 21 |
| SK1 Activation | 45 | 0 | 3,821,208 | 570,824 | 70,923 | 0 | 12 | 21 |

SK1 對 SK0：少 17 Runtime Attempts、少 17 tool submissions（SK1 activation 將多個 Skill/Tool IDs 合併）、少 1,326,629 serialized bytes。SK1 對 Full：少 6,229,541 bytes（62.0%）。Bytes 是本機序列化 JSON/Context 大小，不可換算 tokens、價格或 latency；Runtime Attempts 不是 Provider Requests。此數據不能把 17 次下降全歸因於 Activation，因 SK1 路徑同時關閉語意 Writer forced continuation。

Full Verify 同一 L0 工作回合的保存結果（Artifact `docs/v4-rebuild/evidence/test-runs/full-verify-2026-12-03T01-11-03.418Z-14ab6340-86c1-4f3c-afaf-24906dc41416/summary.json`）：13/13 steps PASS，416/416 unit tests PASS，其中 H2C false-saved 10/10。這是後續工作樹回歸證據，不是 SK1 Live 或自然語意驗收。該次 Verify 首次使用 Portless 預設 proxy 遇到 EACCES/埠衝突，沒有終止未知程序；後以檢視可用的專用 Portless proxy port `15457` 重跑成功。失敗和成功 logs 均保留在 L0 evidence root。

## C. 最新隔離 Provider Preflight（只讀，無 inference）

Artifact：`docs/v4-rebuild/evidence/g03-l0-20261203-004141-1fd1317d/provider-preflight-readonly-02.json`，生成時間 `2026-12-03T01:24:30.849Z` UTC；`browser-observation.md` 保存同路由 Browser 訪問、reload 及隔離資料驗證。該服務後續已停止；此處記錄的是已保存測試時間點，不保證現在仍有服務。

| 項目 | 實測值 | 解讀 |
|---|---|---|
| Portless Route | `http://ns-g03-l0-preflight-20261203b.localhost:15457/` | 同一 hostname:port 的健康檢查、Plan/Store 讀取及 Browser 頁面；空白 synthetic Plan。 |
| Server PID／Fingerprint | PID `12304`；`6acde9bf1cb3a6aad9c96dae4c878647310ddc7c77e093784b19375f687223b3` | 同一 instance 的來源證明；不是 SK1 Browser fixture 的 fingerprint。 |
| Store / Plan | `plan-local-default`；revision 0；0 financial records；隔離 Store root | 無真實 Plan 資料。服務停掉後測試資料目錄已移除。 |
| Model / Effort | `gpt-6-luna` / `max` | 服務設定值，不代表可呼叫。 |
| Consent / Connection / Usage | consent required=true、granted=false；connected=false；usageEnabled=false | Preflight 作 **BLOCKED**，沒有替使用者授權。 |
| Model Availability | HTTP 409；`available=null`；`providerRequestMade=false` | 原因是沒有連接。不能推論 quota exhausted 或模型不可用。 |
| Provider Responses Calls | 0；Inference Sent=false；Model-catalog request made=false | 沒有送 inference、沒有呼叫模型 catalog。 |
| Flags（health 實際暴露） | `harnessReliabilityV1=false`、`harnessMinimalContext=false`、`skillHarnessV1=false`、`advisorContextActivationV1=false` | 此隔離 instance 全關。其他未暴露於 health 的旗標不從此 JSON 推斷。 |
| Per-Run request cap | 24 Responses request slots | 預設配置；每 Run，不共享。 |
| Request payload byte cap | 單次 2,097,152 bytes；累計 8,388,608 bytes | 完整序列化 Responses request JSON 的 UTF-8 bytes；不是 token 上限。 |
| Token cap / Usage | `tokenCapStatus=not_guaranteed`；Provider response usage required、未知 usage 阻止後續 request | 沒有經驗證的 tokenizer/保守 token 上界；不能宣稱 input-token hard cap。 |

因此，相較前文基於 12 月 2 日 A3R Preflight 得到的「request cap 缺少」歷史結論，現在有 **G03-L0 source 和 scripted tests 的 Provider Responses request-slot/bytes cap**；但 Live gate 仍未開：最新可保存 preflight consent=false、connection=false、availability=null；token ceiling 明確 not guaranteed。Budget 限 Responses inference requests，不能冒充所有 OAuth refresh、模型目錄 GET 或其他 HTTP 管理流量都納入同一 ledger。

## D. Browser 與證據完整性

- G03-L0 Browser observation：Chrome 使用隔離 Portless URL 載入空白 `我的計劃`，頁面 reload 成功；HTTP health、Plan List、financial reads 和 Browser 同用 route/instance。沒有點擊連接、授權、寫入或 inference。這證明隔離 Preflight 的同 instance 及 route，不是 SK1 的逐案 Browser A/B。
- SK1 自己的 Browser 證據仍為前文第 3 節的 isolated fixture：一個與 `explicit-budget-housing` 等同內容的 HTTP-write + Browser reload + Canvas readback。其他 23 個 case 未逐案操作 Browser；不擴大成 24 案 Browser PASS。
- 歷史 222 Evidence Files：G03-L0 的 `legacy-222-integrity-g03-l0.json` 於 `2026-12-03T01:28:47Z` 對照 SK1 起始與結束清單，**222 checked、222 unchanged、0 changed/missing**。SK0、A3R 與舊 evidence 未被覆寫。
- 本報告不重寫原 SK1 報告或任何 evidence JSON；新檔只複製既有完整正文，再加本節補充。

## E. 更新後的架構裁決與 DoD

| 評審項目 | 最新判定 | 證據／限制 |
|---|---|---|
| SK1 作預設關閉的 Candidate | **ACCEPT，限定 experimental/opt-in** | 24 個 Scripted Runtime/HTTP/LocalStore 結果與成本 Gate；0 Provider Calls。 |
| SK1 預設啟用 | **NO** | 無 Luna Live Skill Selection、自然回答與成本資料；`advisorContextActivationV1` 預設仍 off。 |
| 保留 SK0 | **YES** | 對照路徑仍有用；無足夠 Live 證據淘汰。 |
| H2C Strict 顧問 UX | **FAIL** | 保存安全可以通過，但自由顧問文字被 Strict 隱藏；Read-only + housing 的回覆內容不完整，不能當 Multi-intent PASS。 |
| SK1 Scripted 安全與 Store 對帳 | **PASS（限定 Fixture/Backend）** | Store records、receipts、revision、stale scope、duplicate source 等依 Manifest；不可推廣成 Production Semantic Completeness。 |
| Fixed System Context 精簡價值 | **值得下一個獨立受控 Ablation；效益未驗證** | 約 62.8–63.8 KB UTF-8 system instruction bytes/runtime attempt，不是 tokens。需同樣權限、安全與語意測試。 |
| Live Skill-Based Harness Spike | **BLOCKED** | 最新 preflight consent=false、連線=false、availability=null，token cap not guaranteed；不送 inference。 |
| Luna Skill Selection／tokens／latency／cost | **NOT VERIFIED** | 所有 SK1 A/B/C 及後續 SK1 replay 均 Provider Calls=0。 |
| G03 Semantic Acceptance／G04 | **NOT READY** | 先需有效 consent/availability，token budget 的可靠策略，以及 Strict 回覆 UX 不再以隱藏建議冒充顧問能力。 |
| Store V14／Conversation v3 | **PASS（無 Schema Change）** | SK1 與 L0 均沒有引入資料 Schema Migration。 |
| Evidence Integrity 222 件 | **PASS** | G03-L0 比對證據顯示 222/222 unchanged。 |

### 最終建議

1. 保留 SK0 與 SK1 作並行、預設關閉的實驗候選；不要將 SK1 設為預設，亦不以 Scripted cost gate 取代 Live Semantic Acceptance。
2. 在另行批准的 Live Goal 以前，先確認 consent 和明確 model availability；若 token hard cap 無可靠 provider-compatible tokenizer 或可證明上界，維持 Live BLOCKED，並依共同 request/byte budget、Usage 缺失即停止的規則做成本控制。
3. 未來 Full/SK0/SK1 對照需同一模型、effort、prompt、case、serving fingerprint 及公平可調共同成本上限。不能以 2-request cap 先天壓死需要 Activation 的路徑；但不可為了 SK1 放寬現有 step cap、timeout 或安全權限。
4. 現有 10-step cap 保持；Skill operations 計入 cap。任何新的 Context 瘦身須獨立 Ablation，不和 Skill selection 或回覆合同同時混改。
5. 本次工作沒有修改程式、沒有重跑測試、沒有呼叫 Live Provider、沒有開始下一個 Goal；交付後等待外部 Architecture Review。

## F. 可恢復性與 Rollback

- SK1 開關：`NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1=1` 才選用 Activation；未啟用時回到原 SK0/full-directory 對照路徑。預設不變。
- SK1 起始 source bytes/SHA、副本與 Manifest：`docs/v4-rebuild/evidence/g03-sk1-20261202-230306-6651fb02/`。不使用 Git reset/clean，避免覆蓋既有 WIP。
- L0 request budget 是後續另一路改動，沒有被 SK1 擁有；其 baseline 在 `docs/v4-rebuild/evidence/g03-l0-20261203-004141-1fd1317d/baseline-source/`。本報告不建議在此回退或修改該程式碼。
- 本次新文件以不同檔名新增，未覆蓋原 SK1 Review、原始 Run Artifacts 或 222 歷史證據。

