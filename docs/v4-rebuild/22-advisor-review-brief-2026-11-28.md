# North Star V4 顧問架構評審交接

截至 2026-11-28。本文可獨立交給外部模型。測試描述只涉及合成案例。下列結果來自已有執行紀錄，本次整理沒有新增重播。

## 要解決的產品問題

用戶可以一口氣用廣東話講家庭現況，例如在同一段說兩人的收入、個人使費、租金、現金和年度旅遊預算。顧問要記住每一項，理解人物、金額、幣別、週期及用途。可以先記錄清楚的部分，對影響下一步的缺項作精準追問。用戶答「全部係預算」應足以繼續，毋須重講六個金額。用戶可在 Canvas 檢視、更正或移除資料，亦可轉話題或先要求分析。產品已決定取消例行核實和信心分級。未知用途仍須保留，因為它會改變計算。

長期用戶流程是了解現況、目標與分析、定期檢視。本輪兩個工程驗收重點是 **資料整合可靠** 及 **顧問能承接資料並引導對話**。通過這兩項仍需另行驗收財務推算及建議。

## 現行架構與決策權

| 層次 | 現時責任 | 影響評審的細節 |
|---|---|---|
| 對話及 Canvas | 自然語言與結構化輸入共用本機計劃，可檢視、編輯及移除資料 | 歷史訊息會保留。對話提過、工具寫入成功、刷新後可見，是三種不同證據 |
| 模型及編排 | ChatGPT 方案路徑設定 GPT-6.1 Terra low。server 按 provider 設定建立 ChatGPT、明確配置的本機 adapter 或 synthetic model。模型理解文字和選工具，runtime 提供階段、上下文、工具步驟上限及指定續接行為 | 部分澄清會強制進入寫入路徑；部分最終答覆由固定文字產生。因此整體結果無法直接歸因於模型能力 |
| 平台工具 | 工具目錄限定可用操作，能力層驗證來源、欄位、範圍、單位、週期和寫入權限，返回執行結果 | 一輪可以部分成功。單筆成功不足以證明整段已處理 |
| 資料及計算 | 本機保存計劃、版本化財務事實、待整理支出及分類預算／實際。財務結果由可解釋、版本化的程式計算 | 現金是某時點的存量；預算是規劃假設；實際是某期間的支出。錯放一項即可令後續現金流失真 |

約束：優先完成本機產品；保留現有計劃與版本歷史；開發及模型驗證使用合成資料。驗收要涵蓋最終持久狀態和用戶畫面。

## 程式庫檔案架構圖

以下是目前實作的主要請求與資料流程。模型只透過 typed tools 操作平台，不直接讀寫計劃檔案；用戶畫面另外透過本機 HTTP API 讀取 Canvas 和計劃狀態。

```mermaid
flowchart LR
  User[用戶] --> UI[public/index.html<br/>public/app.js<br/>Canvas 與對話]
  UI -->|POST /api/runs| Server[src/server.mjs<br/>HTTP API、同意檢查、執行派送]
  Server --> Workspace[src/persistence/plan-workspace.mjs<br/>選擇目前計劃與資料 store]
  Server --> Runtime[src/advisor/runtime.mjs<br/>Agents SDK Agent 與 Runner]
  Runtime --> Trace[src/advisor/intake-observability.mjs<br/>最少化 trace 與診斷]
  Server --> Route[src/server.mjs<br/>按 provider 選擇模型]
  Route --> Consent[src/advisor/consent-managed-model.mjs<br/>同意控制]
  Route --> Plan[src/advisor/chatgpt-plan.mjs<br/>ChatGPT 方案<br/>GPT-6.1 Terra low]
  Route --> LocalModel[src/advisor/local-model.mjs<br/>明確設定的本機 adapter]
  Route --> Synthetic[src/advisor/runtime.mjs<br/>離線合成模型]
  Runtime <-->|模型請求與回應| Consent
  Runtime --> Contract[src/advisor/planning-advisor-contract.mjs<br/>顧問指引與工作階段]
  Runtime --> Tools[src/platform/tool-directory.mjs<br/>模型可見的工具 schema]
  Runtime --> Catalog[src/platform/capabilities.mjs<br/>欄位、來源、權限與寫入驗證]
  Tools --> Runtime
  Catalog --> Domain[src/domain/<br/>資料語義與確定性財務邏輯]
  Catalog --> Store[src/persistence/local-store.mjs<br/>計劃財務資料與版本]
  Workspace --> Store
  Workspace --> Conversations[src/persistence/conversation-store.mjs<br/>逐字稿]
  Workspace --> Memory[src/persistence/memory-store.mjs<br/>計劃記憶]
  Store --> PlanFiles[(本機 JSON 計劃檔)]
  Conversations --> PlanFiles
  Memory --> PlanFiles
  Server --> Registry[src/advisor/run-registry.mjs<br/>執行狀態與事件]
  Runtime -->|工具回執與狀態事件| Registry
  Trace -->|模型、工具、回執與診斷事件| Registry
  Registry -->|GET /api/runs/:id/events| UI
  Evaluator[scripts/run-live-intake-case.mjs<br/>合成驗收與機讀報告] -->|讀取與重開驗證| Store
  Catalog -->|typed 結果| Runtime
  Runtime -->|顧問回覆與工具結果| UI
```

程式庫的主要檔案分工如下。

```text
northstar-v4/
├─ src/
│  ├─ server.mjs                       本機 HTTP 入口、API、授權與 run 派送
│  ├─ advisor/
│  │  ├─ runtime.mjs                   Agent/Runner、tool loop、結果事件
│  │  ├─ local-model.mjs               模型 adapter、提示與回應整理
│  │  ├─ chatgpt-plan.mjs              ChatGPT 方案模型服務與連線
│  │  ├─ consent-managed-model.mjs     每次模型使用的同意控制
│  │  ├─ intake-observability.mjs      最少化 run trace、用量與證據診斷
│  │  ├─ planning-advisor-contract.mjs 顧問規則、工作階段與工具使用指引
│  │  └─ run-registry.mjs              執行狀態、取消及可重播事件
│  ├─ platform/
│  │  ├─ tool-directory.mjs            模型可見工具及輸入 schema
│  │  ├─ capabilities.mjs              平台能力執行、資料驗證及授權
│  │  ├─ intake-schema.mjs              結構化輸入表格 schema
│  │  └─ toolkit-directory.mjs         工具包分類與索引
│  ├─ domain/
│  │  ├─ money.mjs                     金額單位與解析
│  │  ├─ planning-records.mjs          財務記錄 schema 與驗證
│  │  ├─ monthly-cashflow-planning.mjs 分類預算、實際與月份規則
│  │  ├─ cashflow.mjs                  確定性月度現金流計算
│  │  └─ capital-projection.mjs        資本投影規則
│  ├─ persistence/
│  │  ├─ plan-workspace.mjs            計劃切換及各計劃 store 組裝
│  │  ├─ local-store.mjs               財務記錄、修訂及本機保存
│  │  ├─ conversation-store.mjs         分計劃對話逐字稿
│  │  └─ memory-store.mjs               分計劃的明確記憶
│  └─ http/                            HTTP 請求共用處理
├─ public/                             原生 HTML/CSS/JavaScript Canvas
├─ scripts/
│  ├─ run-live-intake-case.mjs         合成逐字稿 live 重播、持久化對帳與機讀報告
│  ├─ verify-demo.mjs                  本機及 built demo 整合驗證
│  └─ verify-actuals.mjs               實際支出路徑驗證
├─ test/
│  ├─ runtime.test.mjs                 編排、工具呼叫與對話回應
│  ├─ intake-observability.test.mjs    trace 隱私、診斷與 ID 回執
│  ├─ conversation-facts.test.mjs      來源、財務事實寫入及更正
│  ├─ monthly-cashflow-intake.test.mjs 預算與現金流資料語義
│  ├─ capabilities.test.mjs            平台工具契約與授權
│  └─ local-store.test.mjs             版本、保存及重開資料
├─ docs/v4-rebuild/                    產品、架構、驗收計劃與測試紀錄
└─ package.json                        Node 22、Agents SDK 及驗證命令
```

執行時使用 `node:http`、原生前端及每計劃版本化 JSON 檔。對話資料、計劃記憶和財務資料分開保存；非預設計劃位於本機資料目錄的 `plans/<plan-id>/`，計劃索引在 `northstar-plans.json`。模型工具目前由同程序的 capability catalog 提供，沒有獨立 MCP server、React、Fastify 或 SQLite。ChatGPT 方案路徑選用 GPT-6.1 Terra low；離線 synthetic model 則供本機測試。這些區別以現行 source、ADR 0004 及架構文件第 7 節為準。

`src/server.mjs` 將 `run-registry` 設為每個 server process 最多一個 active run。這是目前顧問 run 的併發限制，不是由模型提供者作出的限制；需要評估它是否應按計劃、對話或 provider 隔離。

評審時請注意 `02-architecture-and-framework-selection.md` 前段保存了早期 React、Fastify、SQLite 候選比較，後段第 7 節記錄了本機切片的實際決定。勿把早期候選清單當成現行程式架構。`21-ai-native-intake-evaluation.md` 和目前 source 是模型及驗收狀態的較新依據。

對話逐字稿與模型上下文是兩條不同資料流。server 每回合傳入目前訊息、最近最多 12 則模型歷史、計劃記憶和適用的近期分析；完整對話逐字稿由 conversation store 另外保存。評審重複寫入問題時，應沿 `src/server.mjs` 的 history 組裝、`src/advisor/runtime.mjs` 的 tool loop 和資料寫入 idempotency 一起檢查。

## 已觀察到的結果

| 合成重播 | 最新有證據的結果 | 尚欠 |
|---|---|---|
| INT-17，混合收入、同人個人使費、共同幣別及跨輪澄清 | 修正後 5/5。首輪四筆財務事實及六項支出保存；次輪六項轉成預算，四筆原記錄 ID 保留。五次兩輪回覆均獲同一評分者 9/10 | 非盲評；引導下一步較概括；該案例 Canvas 操作未驗收 |
| INT-03，追答現金幣別 | 修正前 1/3，部分回合只讀取記錄。加入續接後 5/5 正確更新原有現金 | 對其他簡短答案的泛化能力 |
| INT-04、INT-07，澄清每月支出總額用途 | 曾出現金額正確、回覆聲稱已釐清、重讀卻沒有用途。修正資料欄位、寫入和驗收器後，INT-04 為 5/5；INT-07 為 3 次通過，另 2 次因模型用量限制未生成答案 | INT-07 補跑兩次；Canvas 實機刷新核對 |
| INT-01、02、05、06、08 | 各有三次通過該案例的資料及基本回覆檢查 | 完整 P0 矩陣、跨案例語意評分及端到端操作 |

現有回覆評分每項 0–2 分：陳述與保存結果一致、追問切中缺項、承接已知資料、下一步有用、語言自然。目標是需追問的 P0 案例五次中至少四次達 8/10。虛報保存、人物或金額串位、錯用預算／實際、捏造幣別或推算結果均直接阻斷驗收。階段一、二仍未整體通過。

## 最值得研究的難題

1. **完整性。** 單筆工具可以驗證「收到的資料是否有效」，但被漏掉的租金根本沒有進入該工具。如何在結束回合前，辨認原文中每項可保存資料的去向，同時避免由兩個模型重複犯同一理解錯誤？
2. **跨輪指涉與重複寫入。** 「係港幣」可以指一筆現金或上一輪所有項目。「全部係預算」應更新既有支出。如何用最少的狀態表達問題所指的記錄、範圍及版本，並在重試、改口、拒答或轉話題時保持一致？
3. **顧問自主性。** 強制續接已修復具體失敗，但每種問法各加分支，維護成本會上升；模板亦掩蓋模型的對話質素。哪些責任可共用一套平台契約，哪些決定交給模型，何時值得用第二次模型檢查？
4. **模型歸因與成本。** 尚無在相同程式版本、工具、提示、案例及步驟預算下比較 Luna 與 Terra 的受控證據。10 步上限曾被懷疑，但部分失敗沒有步驟記錄。可否用最少 live 配額區分理解錯誤、工具選錯、平台拒寫、持久化遺漏及模板失真？
5. **計算及驗收邊界。** 若家庭先報總額再補六項明細，如何表達包含關係，避免重複扣減？預算、實際與不同幣別何時可計入同一推算？現有案例通過不足以證明計算引擎全程正確。

## 建議供評審比較的下一步

先用一個兩輪合成案例比較現行做法和一個小幅改動。候選做法是把原文項目與保存回執逐項對照，每項附原文片段及記錄 ID，或具體待釐清／失敗原因。顧問據此決定下一步及措辭。平台繼續驗證寫入與計算，並保留步數、時間及成本上限。這是待驗證的設計選項，尚未實作成通用機制。

同一案例加入一次重試、一次修正及一次轉話題。核對儲存前後差異、刷新後 Canvas、修改／移除後結果及計算輸入；以未參與實作的評分者盲評回覆。記錄各輪耗時、模型呼叫數和成功率，再決定是否擴展。可離線重播工具及資料層，將 live 配額集中在語意差異。

## 可直接交給評審模型的任務

請以 AI 應用架構師及產品負責人的角度審視上述證據。先指出哪些故障已有根因，哪些仍有多種解釋。比較「延續現有續接規則」、「模型提出逐項理解、平台核對回執」及「按條件啟動第二模型檢查」三條路線的可靠性、延遲、配額、可觀察性和長期維護成本；可提出更簡單的第四條路。請選一個優先方案，列明會令你改選的證據，並交付：

- 一個混合資料兩輪對話的具體例子，逐步展示模型、工具、資料庫和 Canvas 各自看到甚麼，以及部分寫入失敗時用戶收到的回覆。
- 一個可單獨上線和回退的最小改動，清楚交代沿用哪些現有功能、哪些特例可在驗證後移除。
- 分階段的推進次序、每階段完成條件、最低成本的模型對照實驗，以及足以暫停擴展的失敗條件。

## 若評審者能讀取程式庫

從 `docs/v4-rebuild/21-ai-native-intake-evaluation.md` 的最新結果、`20-understanding-stage-acceptance-plan.md` 的案例及 `scripts/run-live-intake-case.mjs` 的實際斷言開始。歷史結果可能已由較新的修正重播取代。再沿 `src/advisor/chatgpt-plan.mjs`、`runtime.mjs`、`local-model.mjs`、`src/platform/tool-directory.mjs`、`src/platform/capabilities.mjs`、`src/persistence/local-store.mjs` 至 `public/app.js` 追蹤一輪。優先檢查 `normalizeMessage`、`resolve_cash_currency` 及 `financial_facts.set_expense_total_purpose`，它們可具體說明現時模型和程式如何共同決定結果。用 `test/runtime.test.mjs`、`test/conversation-facts.test.mjs`、`test/monthly-cashflow-intake.test.mjs` 核對目前的局部保障，再指出它們未覆蓋的跨層情況。
