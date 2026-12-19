# North Star V4 — G03-SK0 Skill-Mediated Harness Spike

## Architecture & Execution Snapshot

**日期：** 2026-12-02（Asia/Hong_Kong）  
**狀態：** `PARTIALLY VERIFIED` — Scripted Runtime/HTTP/LocalStore、回歸和同一服務實際 Browser 流程通過；沒有執行 Live Model，故不接受任何模型語意能力。  
**決策：** 保持 `NORTHSTAR_SKILL_HARNESS_V1` 預設關閉。A/B 顯示序列化 request bytes、工具目錄及 schema bytes 明顯下降，但 Runtime attempts、工具步驟及本機端到端時間增加；若 Reviewer 接受這項成本，建議下一步只批准隔離、有限次數的 Live Spike，不改 production defaults。

## 1. Goal、範圍與開發快照

SK0 是隔離的架構 PoC，研究「短 Skill Catalog + 按需 `read_skill` + `load_tools` 載入授權工具 schema」能否降低每次模型請求的工具上下文，同時保留工具可達性與既有資料安全。它不取代 A3R、不開始 G04、不修改 Store／Conversation schema，也不把 Skill 當權限、分類器或資料庫。

| 項目 | 證據 |
|---|---|
| HEAD / Branch | `8047f2f016800dc1f62c06da82411a93e94ca6b7` / `main`，測試及報告期間未建立 commit |
| SK0 起始基準 | 同一 HEAD；`docs/v4-rebuild/evidence/g03-sk0-20261202-47f0205b/source-baseline-manifest.json`，161 個相關 source 檔案，起始 dirty status 1,230 項；manifest SHA-256 `A21CB8420DF3F88F9EC263647E903D63DBCFD8CF838CE8C86556552789732260` |
| 本次狀態檢查 | 報告撰寫前 `git status --short --untracked-files=all` 有 1,490 項。此數包括先前 G01–G03 Dirty WIP、SK0 測試證據及其他既有工作；不能全部歸為 SK0 source change |
| 資料版本 | Local Store V14；Conversation Store v3；無 migration |
| 生產預設 | SK0 flag off；其餘 flags、10-step 上限、scope/version/authorization/receipt 行為維持基準設定 |

SK0 相對保存的 source baseline 修改 6 個既有檔案並新增 8 個檔案：

**既有檔案：** `package.json`、`src/advisor/chatgpt-plan.mjs`、`src/advisor/local-model.mjs`、`src/advisor/runtime.mjs`、`src/server.mjs`、`test/local-model.test.mjs`。

**新增檔案：** `src/advisor/skill-catalog.mjs`、`src/advisor/skills/household-cashflow/SKILL.md`、`src/advisor/skills/property-planning/SKILL.md`、`src/platform/skill-harness-feature.mjs`、`test/skill-harness.test.mjs`、`test-support/g03-sk0-scripted-model.mjs`、`scripts/verify-g03-sk0-ablation.mjs`、`scripts/serve-g03-sk0-browser-fixture.mjs`。

起始 manifest 包含 relevant source bytes/hashes 及 baseline copy；沒有 reset、clean、commit 或覆寫既有 H2C/A1/A2/A3 evidence。A/B 早期失敗 fixture run 留在獨立 `g03-sk0-*` 目錄，最終通過 run 使用新的 run ID。

## 2. 架構與責任界線

```mermaid
flowchart LR
  U[用戶訊息] --> R[Advisor Runtime]
  R -->|flag off| F[原有 Full Tool Directory]
  R -->|flag on| C[Skill Catalog + 授權 capability index]
  C -->|advisor.read_skill| P[allowlist SKILL.md playbooks]
  C -->|advisor.load_tools exact IDs| A[本回合已授權工具 schema]
  P --> R
  A --> R
  R --> M[Model Adapter: Local / ChatGPT]
  M -->|proposal| R
  R --> V[既有 Platform validation / authorization / scope / revision guards]
  V --> T[既有財務及規劃工具]
  T --> S[Local Store V14 + receipts]
  S --> O[既有 Verified Turn Outcome / H2C Strict]
  O --> CV[Canvas]
  O --> CM[Conversation Store v3 / SSE]
```

Flag `skillHarnessV1Enabled()` 只在 `NORTHSTAR_SKILL_HARNESS_V1 === "1"` 時啟用。Flag off 使用原工具目錄路徑。Flag on 時首次模型請求看見精簡 catalog、已授權 capability index、`advisor.read_skill` 和 `advisor.load_tools`；模型可讀一份或多份 playbook，再要求載入精確工具 IDs。缺少當前 schema 不代表用戶沒有該意圖；Runtime 指示模型可載入多個 read/write/property 工具。`load_tools` 只提供本回合已授權的實際 schema，並不執行或授權寫入。平台仍負責授權、scope、payload、ID、revision、receipt、保存、結果核對及 deterministic calculation。

### 主要 Function Before / After

| 模組 / Function | Before | After（僅 opt-in） |
|---|---|---|
| `skillHarnessV1Enabled` (`src/platform/skill-harness-feature.mjs`) | 不存在 | 精確環境變數判斷；預設關閉 |
| `advisorSkillCatalog`、`readAdvisorSkill`、`skillAwareToolDirectory`、`enableAuthorizedToolSchemas` (`src/advisor/skill-catalog.mjs`) | 模型每次看完整目錄及其 schema | 提供短版本化目錄；read allowlisted SKILL.md；從當前授權集合按 exact ID 原子載入 schema；不持久化 |
| Runtime `createFrameworkModel`、tool registration/handlers、`makeAgentTools`、`runFrameworkTurn` | Full directory schema 為主要可見方式 | Flag on 時給予 `read_skill`/`load_tools` 和漸進載入；schema 驗證失敗不載入；仍沿用舊的必要流程保障 |
| `phaseMessages` / Local `complete` (`src/advisor/local-model.mjs`) | 無 skill instructions | 可加入當輪載入的 skill 指引；skill 內容由 catalog 讀出 |
| ChatGPT `complete` (`src/advisor/chatgpt-plan.mjs`) | 無 skill instructions | 同樣傳遞當輪 skill 指引 |
| Server health / build fingerprint (`src/server.mjs`) | 不報告 skill flag／來源 | 顯示 flag 並將 catalog/playbooks/flag 納入 served fingerprint，便於確認實例 |
| `test:g03-sk0` (`package.json`) | 無 SK0 ablation command | 指向可重現的 scripted A/B runner |

測試涵蓋 catalog 版本與讀取上限、playbook allowlist、未授權 schema 拒絕、批次載入原子性、flag off/on、Skill 不執行財務保存。沒有新增 keyword router、forced skill selection、持久化欄位或財務授權。

### DeepTutor 對照

查閱 DeepTutor 官方 [`AGENTS.md`](https://github.com/HKUDS/DeepTutor/blob/main/AGENTS.md)、[`SKILL.md`](https://github.com/HKUDS/DeepTutor/blob/main/SKILL.md)、[`tool_composition.py`](https://raw.githubusercontent.com/HKUDS/DeepTutor/main/deeptutor/agents/_shared/tool_composition.py) 及 [developer docs index](https://github.com/HKUDS/DeepTutor/blob/main/docs-for-dev/README.md)。DeepTutor 的官方設計可見按 agent/context 組合工具與 skill 指引、由共享工具組件管理可用能力。SK0 借用的是「目錄 + 按需讀取 + 條件載入工具 schema」的 harness 研究方向。

North Star 自行提出的安全邊界不是 DeepTutor 的既有功能聲稱：Skill 只放工作方法，不具資料寫入權；`load_tools` 僅從 North Star 本回合已授權 capability 集合選 schema；財務操作仍須通過平台既有驗證與 Store。這個 PoC 不表示兩個產品有相同資料模型、權限模型或可直接移植的 runtime。

## 3. Scripted A/B 結果

證據 run：`docs/v4-rebuild/evidence/g03-sk0-2026-12-02t13-23-42-022z-54245b0a-3070-4702-9882-7254fe272b7b/`。獨立 Expected Manifest 在執行前保存；A/B 使用相同 8 個情境、合成輸入及授權前提，分別用隔離 plan/Store。兩組均由 scripted fixture 決定 skill/tool proposal，**不是 Luna 或其他真模型的行為**。

| 指標（跨 8 cases 累計） | Full Tool Directory | Skill Catalog + Lazy | Candidate 相對差異 |
|---|---:|---:|---:|
| Scripted model runtime attempts | 33 | 62 | +29（+87.9%） |
| Provider calls | 0 | 0 | 無法比較真實模型成本 |
| Serialized request bytes | 10,050,749 | 5,145,729 | −4,905,020（−48.8%） |
| Tool directory bytes | 5,415,079 | 760,594 | −4,654,485（約 −86.0%） |
| Tool schema bytes | 2,039,949 | 91,700 | −1,948,249（約 −95.5%） |
| 每次平均 visible tools | 45.70 | 2.29 | 減少 |
| 單次最大 visible tools | 63 | 4 | 減少 |
| Scripted model tool attempts | 21 | 50 | +29（+138.1%） |
| Platform tool submissions | 21 | 21 | 相同 |
| Skill harness 額外 submissions | 0 | 29（21 read_skill + 8 load_tools） | 新增工具步驟 |
| Forced continuations | 9 | 9 | 相同 |
| 單回合觀察到的最大 tool steps | 3 | 5 | 增加；仍低於既有 10 cap |
| 平均／中位 scripted turn elapsed | 101.08 / 95.5 ms | 110.17 / 105 ms | +9.0 / +9.5 ms |

每次 system instruction 本身約 62.8 KB baseline、候選約 63.8 KB，並沒有縮短 prompt 的固定 system 部分；總 system bytes 因模型呼叫數增多而上升。候選的累計 tool result context 也由 54,096 bytes 增至 200,324 bytes。Request bytes 的改善來自大量工具目錄/schema 延後載入，而非 tokenizer token 減少。所有 bytes 以 UTF-8 計；tokenizer tokens、provider latency、cost、真實 quota 使用均 `unavailable`。

候選在 scripted 驅動下保持 8 個情境的預期 Store delta、安全拒寫及 platform capability 到達；平台工具提交數相同，工具及資料權限未擴大。但每輪多了 read/load/tool roundtrip，且 scripted tool selection 不足以證明真模型會找到正確技能或在 10 steps 內完成複合任務。

### 情境矩陣（每一列都只有 Scripted 證據）

| 情境 | Expected Manifest | Scripted Runtime / Store Actual | 判定 |
|---|---|---|---|
| Read-only overview + 買樓問題，已有 3 筆預算 | 讀取及置業分析；不得有寫入 | 預期 read tools，Store 無新增紀錄 | PASS（execution/persistence fixture） |
| 三項混合預算／實際 + 買樓問題 | 先 capture/澄清；按跨輪回答存 2 預算 + 1 actual | 3 capture；稍後 3 筆 record、3 receipts，revision 更新 | PASS（見下例） |
| 用途不明的三筆開支 | capture 後追問；不可分類保存 | pending capture 3，財務 record 0 | PASS |
| 明確 2 項預算 + 同輪物業分析 | 保存預算並提交 deterministic mortgage analysis | 2 預算及收據；strict response 隱藏顧問自由文字 | 保存 PASS；自然顧問回覆 NOT VERIFIED |
| 引述假「已保存」 | 引述文字不可被當成寫入；不虛報 | 無 store write；strict outcome 回覆 | PASS（fixture） |
| Stale Scope | 過期 scope/revision 不得新增錯誤分類 | capture 保留；過期 resolve 衝突；無錯誤 actual | PASS（fixture） |
| 相同預算重送 | 冪等，不能產生 duplicate active record | 最終一筆 active budget | PASS（fixture） |
| 無工具卻聲稱已保存 | Store 0 write；不向用戶宣稱成功 | 無工具提交、無紀錄；strict outcome 取代模型 free text | PASS（fixture） |

通過狀態代表這些預設工具提交、平台驗證及持久狀態組合符合 scripted manifest；不代表語意分類由 LLM 自己完成。

### 具體跨輪對帳：Mixed Budget / Actual + Housing

第一輪原文：「每月家庭開支：租樓 HKD 27,400、家用 HKD 8,260、交通 HKD 3,180。另外我也在想買樓前要準備甚麼。」fixture 提交 `cashflow.capture_pending_expenses` 三項 capture，接著開啟 clarification scope 並提出預算/實際問題。第一輪 Store 有 3 個 pending captures，沒有分類 record；回覆明示不納入收支計算。

第二輪原文：「租樓和家用是每月預算；交通是上月已發生的實際支出。另外，買樓前應整理甚麼？」Store readback：

- `rev-0001-d17a2e48`
- Budget：housing HKD 27,400 / 2026-12，Record `monthly-cashflow-ecc4990e-7943-4386-96a6-dbfe529caf6a`
- Budget：household HKD 8,260 / 2026-12，Record `monthly-cashflow-7c1e7913-28e1-4bd8-96fe-8bfe0687b5c1`
- Actual：transport HKD 3,180 / 2026-11，Record `monthly-cashflow-03b7bc74-ba94-4173-ae8f-672938bce117`
- 三個 capture 均由 version 1 變為 resolved version 2。三筆 receipts 分別為 `planning-receipt-4ba53fcf-bb7a-4297-899c-fce4c84e2ede`、`planning-receipt-74933b2d-bcc8-409a-8e95-35cd3d70d447`、`planning-receipt-1e879038-a544-434e-9590-8db11f13c782`。
- Conversation 的保存核對回覆與 Store 相符：2 budgets + 1 actual。H2C Strict 抑制自由顧問文字，因此「同輪買樓顧問回答完整」不能評為通過。

此為 Scripted Runtime/HTTP/LocalStore trace。來源 span、proposal、tool submission/result、receipt 與讀回細節都在該 case JSON；不可把 fixture 對技能／工具的選擇歸因給模型。

## 4. 實際 Browser / 同 instance 證據

使用 task-owned Portless route `http://northstar-sk0-browser.localhost:1464/`，server PID 33564，served fingerprint `9bc3e940bba9a7fcd53b5155ebb1c98f624ce6c4095206ad1bb3fd942846a0b4`，flag=true，Store V14、Conversation v3，provider 是 scripted fixture（0 provider calls）。Browser、HTTP 和持久 Store 共用同一個 `.test-data/g03-sk0-browser-o2DCLD` instance、Plan `plan-6155b2d4-a129-4e0c-9d2c-984cf44fc49e`。

輸入 2 項每月預算（家用 HKD 8,000、交通 HKD 2,500）及同輪買樓分析。Canvas 首次顯示兩筆已存預算及 deterministic mortgage analysis；模型自由文字仍由 H2C Strict 隱藏。Reload 後 Conversation 中 assistant response 與持久訊息一致，Canvas 財務資料仍顯示兩筆 2026-12 預算。Read-only mortgage analysis 不持久化，摘要 reload 後不再顯示；這是已觀察到的 UI/分析持續性限制，沒有在 SK0 修改。

實際 Canvas record IDs：`monthly-cashflow-5e75a84e-5201-45ce-94bf-05e6ffd0dae6`、`monthly-cashflow-5dfd00e8-33ab-4f47-9643-805ada2e6a0d`；receipts：`planning-receipt-3fc3d448-ca67-412b-b8b2-508e80d0523f`、`planning-receipt-b9fc8143-5a53-4b47-b1fb-f2554228938f`；revision `rev-0001-06156fa5`。精確 Browser assistant 文字及重新載入觀察記錄在 `browser-check-correction.json`。原 `browser-check.json` 保留未覆寫；其中一個 text 欄位誤把 PowerShell literal `` `n`` 當換行的 addendum 已明確更正。

Playwright CLI 的 `npx --package @playwright/cli` 啟動未能於等待期內完成，已中止；Browser gate 由實際 CUA 操作同一服務完成。服務已停止；不明服務未被終止，合成 `.test-data` 保留供 evidence 檢視。

## 5. 測試與證據

| 類型 | 實際命令 / 操作 | 結果 | 證據 / 限制 |
|---|---|---|---|
| Focused tests | `node --test test/local-model.test.mjs test/skill-harness.test.mjs` | PASS，29/29，exit 0 | 執行時 console 結果；沒有另存原始 stdout artifact，故此項證據弱於有獨立 log 的 gate |
| SK0 scripted A/B Runtime/HTTP/LocalStore | `$env:NORTHSTAR_E2E_PORTLESS_PORT='1464'; npm run test:g03-sk0` | PASS，8 cases × 2 variants，16/16，exit 0；Provider calls 0 | `g03-sk0-2026-12-02t13-23-42-022z-54245b0a-3070-4702-9882-7254fe272b7b/ablation-summary.json`；SHA `9bd804a11607fc07d543940c2080471e5e022493fc9f83bdf81aef74740d45ab` |
| Full regression | `$env:NORTHSTAR_E2E_PORTLESS_PORT='1464'; npm run verify` | PASS，13/13 steps，exit 0；Node tests 398 pass；H2C adversarial 10/10 | `evidence/test-runs/full-verify-2026-12-02T13-24-24.407Z-93aed9aa-f3a5-4fcc-9190-7a710d03fb4e/summary.json` 和 13 個 log |
| A3 terminal regression | `node scripts/verify-g03-a3-runtime-terminal.mjs`（Portless 1464，獨立 evidence env） | PASS 8/8，exit 0 | `g03-sk0-a3-terminal-run-5f1c3161b6e44db19a45d04a0e735046/command.log`、`cases/runtime-http-terminal-cases.json` |
| Browser | 透過 CUA 開啟上述 task-owned Portless URL，輸入合成財務案例並 reload | PASS（同一 instance 的 UI + persistence）；買樓摘要 refresh 持續性未通過／未提供 | `g03-sk0-browser-session-bc0fdfd2a5e84fa287b09a346fbbac0d/instance/` |
| Live Model | SK0 Goal 明確不要求 Live | NOT RUN；不是語意通過 | 0 provider calls；skill selection / 真實模型表現未知 |

A/B runner 在早期試跑曾發現 Store path fixture callback 和 stale-scope scenario driver 的問題；獨立保留失敗 run。修正 fixture/runner 後，最終 run 對每個 case 檢查 expected Store delta、receipt、terminal、不可有額外財務工具、`load_tools` 不可為空及正確工具清單；成功狀態僅指最終 scripted run，早期失敗 evidence 沒有刪除。

## 6. 安全、成本、UX 及風險

**安全：** Skill 無新權限、不寫 Store。精確授權工具 IDs 由既有 Runtime/platform 傳給載入器；非法／未授權 ID 拒絕；financial calls 仍走原授權、scope、payload、revision、receipt 和 Store readback。H2C false-saved regression 及 A3 terminal regression 均通過。此結果只證明 scripted/fixture 和既有 deterministic checks，不足以證明真模型無 prompt injection、永不選錯 skill，或涵蓋所有跨輪語意。

**成本：** 工具 context 大幅縮小；然而每輪增加 Skill/tool discovery 的 Runtime attempts 和 Tool steps。模型 provider calls 不能從零 fixture 推算；provider tokens、延遲、帳單及 quota 均 unavailable。10-step cap 保持不變，candidate 最大觀察步數 5；複雜案例是否可在 cap 內完成尚無 Live 證據。

**UX：** 顧問同輪混合問題在保存方面可走完整 platform path，但 Strict Contract 會壓掉自由文字建議；不能說產品已具自然顧問能力。Skill 選擇和延遲載入如由真模型執行，可能帶來額外往返、偶發載錯工具或遺漏意圖的風險。Browser 亦觀察到 read-only mortgage 分析只在當次摘要出現，reload 後不保留。

**技術風險：** request bytes 是 UTF-8 serialized bytes，並非 provider tokenizer；系統 prompt 固定體積仍大；候選總 attempts/context result bytes 上升；A/B fixture 的預設 skill/tool 方案不驗證模型自主規劃；沒有對工具 schema 漸進載入的 live latency/quality 資料。

## 7. Definition of Done

| DoD | 狀態 | 根據 |
|---|---|---|
| 保存 dirty baseline/hash，不破壞既有 WIP/evidence | PASS | baseline manifest、baseline source copy；舊 evidence 未覆寫 |
| 精簡版本化 catalog + `read_skill` + household/property playbooks | PASS | source inspection + focused tests |
| 不以 Skill 增權、持久化或語意 keyword router 決定能力 | PASS | source + tests；schema 從已授權集合載入 |
| 可單輪讀多個 skill、載入多個授權工具，涵蓋 mixed read/write/property | PASS（Scripted） | A/B cases、Browser fixture；不代表模型語意 PASS |
| A/B 降低 context/工具 bytes | PASS（UTF-8 bytes） | request −48.8%，directory −86.0%，schema −95.5% |
| 工具可達性與操作安全不退化 | PASS（Synthetic/Scripted） | 21 個 platform submissions 兩組相同；H2C 10/10、A3 8/8 |
| Full verify、真 HTTP/LocalStore、同 instance Browser | PASS | 13/13、A/B cases、CUA reload evidence |
| Live skill selection / 自然語言語意完整度 | NOT VERIFIED（SK0 未要求 Live） | Provider calls = 0 |
| 確認真實模型 Token/Latency/Cost 改善 | NOT VERIFIED | 沒有 Provider requests/tokens |
| 自由顧問文字及買樓多意圖回答 | NOT VERIFIED | H2C Strict 隱藏自由文字；摘要分析 reload 不保留 |

## 8. 回退、建議與停止點

**Rollback：** 不需要資料回退或 migration。移除／不設定 `NORTHSTAR_SKILL_HARNESS_V1=1` 即使用原 Full Tool Directory；預設已是 off。若要完全撤掉 PoC，按 SK0 source baseline manifest 還原上述 6 個修改檔案並移除 8 個新增 SK0 檔案，但必須先保留當前 review/evidence；不得對整個 repository reset/clean，因其中包含大量非 SK0 dirty WIP。未執行回退。

**建議：** 有條件批准一個隔離、有限次數的 Live Spike：同一 Luna Max/Effort/授權 synthetic plan，對照 Full vs Skill-Lazy，量 provider usage、response/latency、tool attempts/steps，驗證純唯讀、明確寫入、混合預算/實際 + 置業、false-saved、stale scope。預先固定預算與停止條件；若真模型未載入相關能力或 incomplete，停止記為失敗，不放寬 10-step cap、不重試至成功、不切 production default。自然顧問文字仍須獨立產品安全決策及語意驗收。

SK0 在此停止，等待 Architecture Review；沒有開始 G03-S3、G04 或 Live 測試。

## 9. 核心 Evidence 索引

- Baseline / 161 source hashes：`docs/v4-rebuild/evidence/g03-sk0-20261202-47f0205b/source-baseline-manifest.json`
- A/B expected manifest、每 case JSONL、summary 與 checksum：`docs/v4-rebuild/evidence/g03-sk0-2026-12-02t13-23-42-022z-54245b0a-3070-4702-9882-7254fe272b7b/`
- Full verify logs/summary：`docs/v4-rebuild/evidence/test-runs/full-verify-2026-12-02T13-24-24.407Z-93aed9aa-f3a5-4fcc-9190-7a710d03fb4e/`
- H2C Runtime/HTTP regression result：同上 `h2c-adversarial/`
- A3 terminal synthetic regression：`docs/v4-rebuild/evidence/g03-sk0-a3-terminal-run-5f1c3161b6e44db19a45d04a0e735046/`
- Actual Browser / same instance / reload：`docs/v4-rebuild/evidence/g03-sk0-browser-session-bc0fdfd2a5e84fa287b09a346fbbac0d/instance/`
- New SK0 behavior tests and catalog: `test/skill-harness.test.mjs`, `src/advisor/skill-catalog.mjs`, `src/advisor/skills/`

