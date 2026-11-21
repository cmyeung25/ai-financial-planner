# North Star V4：長期財務規劃與目標管理平台能力缺口提案

- 日期：2026-11-19（香港）
- 狀態：Plan／Goal／ReviewSession／ActionItem／財務資料／Projection 的核心語義與顧問資料收集規則已確認；權威 contract 見 [04-domain-and-calculation-contract.md](04-domain-and-calculation-contract.md) 及 [financial-planning.schema.json](schemas/financial-planning.schema.json)。目前 shared advisor contract 為 2.4.0。`reviews.list` 可讀取跨 Goal 的已確認 ReviewSummary，顧問提示要求在明確開始新回訪時沿用相關歷史；共享 advisor follow-up context 以有界摘要把脈絡送入下一步規劃，讓無 Goal 的全面回訪亦能延續此前內容。新增的 Goal-specific `planning.get_goal_review_history` 在單一 Goal 的已完成 `goal_review` 中安全提供已確認 overview、決定、行動和 Projection references，並有 machine-readable result schema；Goal-history 和 FinancialItem／BalanceObservation batch 的 synthetic capability-flow coverage 合計在 `planning-capabilities` 14/14 通過，Portless HTTP walkthrough 已驗證 history pagination／overview gate 及兩種 batch prepare／confirm route；Canvas 仍未驗證。批次資料路徑驗證明確確認、單一 PlanRevision、逐項回條、重試冪等及 stale revision 整組拒絕；這輪只新增測試。Portless 測試路由明確關閉 TLS，因 managed Windows sandbox 無法生成本機憑證。ActionItem Goal-link 邊界和 FinancialDataRequirementPolicy evaluator 有 synthetic tests；`planning.get_coverage` 整合測試驗證 no-policy 結果不冒稱 readiness。Production readiness policy registry 仍為空。最新完整 Node suite 為 238/243，5 項失敗集中於 `test/design-system.test.mjs` 的 UI design-token／layout 閘門；typecheck、build 及 source／built synthetic Portless walkthrough 已個別通過。`npm run verify` 因 Node suite 失敗而停止。完整產品／瀏覽器驗收仍未完成，任何資本計算政策仍未獲金融審批。本文件的完整專業能力和建置順序仍是 roadmap 提案。
- 目標：支援用戶長期管理家庭財務、追蹤零個或多個目標，並由 LLM 顧問以專業規劃流程協助比較選擇及理解未來資本影響。
- 基礎：用戶在 2026-11-18 會話中確認：目標管理和財富管理是平台核心；用戶可能有不同目標，也可能沒有清晰目標，但仍需要定期停下來檢視生活與財務安排。

## 1. 產品問題重述

North Star 不應只支援「提出一個目標 → 做一次試算」。用戶的財務安排會跨多年、多個生活方向和多次回訪。平台要同時支援兩種自然入口：

1. **有明確目標：**用戶圍繞置業、子女教育、轉工、退休或其他目標，評估資金需要、整體可行性、其他目標的取捨，以及對未來資本走勢的影響。
2. **未有明確目標：**用戶定期回來檢視近況、生活變化、財務資料和不確定處；顧問協助逐步找出值得關注的方向，不要求用戶先定義完整目標。

平台成效不是目標數目、對話長度或工具數量，而是用戶能否逐步形成較準確的財務圖像、理解選項及假設、作出有根據的決定，並在之後回來檢視改變。

## 2. 建議的產品物件模型

| 物件 | 壽命與責任 | 建議規則 |
| --- | --- | --- |
| `Plan` | 長期家庭財務工作區 | 容納同一家庭的資料、零至多個目標、不同檢視和對話。計劃本身不等於一個目標。 |
| `Goal` | 用戶確認的持續關注方向或具體目標 | 0..N；可以只有自然語言方向，也可逐步補充優先次序、時間、金額和可調整程度。用戶可以新增、改寫、暫停或完成。未確認的模型理解不得變成正式目標。 |
| `ReviewSession` | 一次定期檢視、生活變化或目標分析 | 記錄日期、當次焦點、相關目標、檢視的事實／假設、選擇和下一步。定期回顧可以由用戶主動開始；現階段不需先加入通知或強制週期。 |
| `Conversation` | 一段完整逐字稿 | 繼續沿用每份 Plan 多段獨立對話。可連結到一次 ReviewSession 或一個／多個 Goal，但逐字稿仍與財務事實分開。 |
| `FinancialFact` / `PlanRevision` | 經來源核對的財務事實和版本 | 保留來源、有效期、估算／確認狀態、家庭範圍及保存回條；由平台確認後才進正式財務計算。 |
| `PlanMemory` | 跨對話延續的用戶偏好和個人背景 | 由用戶輸入／確認，可編輯和刪除；不當作財務事實或目標，不直接進確定性計算。 |
| `Scenario` / `ProjectionRun` | 一組明確假設下的可重現比較 | 綁定 Goal、Plan revision、計算政策、資料覆蓋和來源；新假設不覆蓋原始事實。 |
| `Decision` / `ActionItem` | ReviewSummary 中用戶確認的決定，以及跨回訪可追蹤的接受行動 | 目前 Decision 留在 ReviewSummary；ActionItem 繫結來源 ReviewSession、狀態歷程和可選欄位。Advisor suggestions 與用戶接受行動分開。 |

建議的關係：一份 Plan 有多個 Goal、ReviewSession、Conversation、FinancialFact revision 和 Scenario；一次 ReviewSession 可參照多段 Conversation、多個 Goal 和一組當次分析。`currentFocus` 屬於當次 session，不自動改變 Plan 的長期方向。

```mermaid
flowchart LR
  P[長期 Plan]
  P --> F[財務事實與版本]
  P --> M[用戶確認的 Memory]
  P --> G[0..N 個 Goals]
  P --> R[多次 Review Sessions]
  P --> C[多段 Conversations]
  R --> C
  R --> G
  G --> S[情境／長期 Projection]
  S --> E[來源、假設與計算 Evidence]
  S --> D[用戶決定與下一步]
  D --> R
```

### 2.1 名詞責任與用戶使用週期

本節把已定義的資料合約翻譯成用戶可以理解的工作方式。欄位、持久化和資料收集硬規則以 [04-domain-and-calculation-contract.md](04-domain-and-calculation-contract.md) 為準；下表的「現有支援／缺口」描述目前平台狀態，不把 roadmap 能力當成已完成產品。

| 名詞 | 在平台中的責任 | 在使用週期中怎樣幫到用戶 | 現有支援／主要缺口 |
| --- | --- | --- | --- |
| `Plan`（計劃） | 跨時間延續的財務工作區／容器；保存同一家庭的財務資料、0..N 個 Goal、多個 ReviewSession 和獨立 Conversation。 | 記住已確認的背景與資料；回訪時毋須由頭開始。Plan 本身不是目標，也不表示資料已齊。 | 多 Plan 隔離、Plan 資料及對話層已有工程支援。Plan 名稱由 workspace index 保存，透過 workspace／server adapter 提供給產品層，不重複存入財務 aggregate；瀏覽器產品走查仍待完成。 |
| `Goal`（目標） | 用戶確認的持續方向或具體結果；可以先是一句描述，再由用戶選擇是否補類別、優先度、時間、金額和關聯；每份 Plan 可有 0..N 個。 | 保留用戶想持續處理的方向，讓不同回訪重新檢視或修訂。只有用戶確認才保存。Goal status 表示 lifecycle，不是完成百分比。 | Goal／GoalRevision 的資料模型、受控儲存和按 ID 分頁讀取歷史已有 source 支援；Goal history capability、Advisor runtime wiring 及 trace 有定向測試。Canvas 建立／編輯和 Goal milestone／量化進度仍未完成。 |
| 財務資料（`FinancialFact`、`FinancialItem`、`BalanceObservation`、`PlanRevision`） | Fact 表達有欄位語義及來源的財務數值；FinancialItem／Revision 表達資產、負債、收入或支出的身份和分類；BalanceObservation 表達某項資產／負債在指定日的金額；PlanRevision 固定一版 Plan 財務狀態。 | 讓 advisor 先沿用已有資料，再查明當前答案真正需要甚麼；分辨已確認、估算、未知、聲明期間和來源。財務資料屬於 Plan，不綁在單一 chat。 | 保存、版本、來源及部分 coverage inventory 有工程支援；完整欄位字典、freshness 政策、holistic／Goal 資料要求和大部分計算映射仍缺少。 |
| `ReviewSession`（本次檢視／回訪） | 一次有起點、當次焦點和結束狀態的規劃工作；可連結零至多個 Goal、對話和 Projection。當次 focus 不會自動變成長期 Goal。 | 首次整理、目標討論、全面財務檢視、生活變化或定期回訪都能有明確脈絡；沒有 Goal 也可進行。 | 開始／完成／取消、對話／Goal／Projection 關聯和已確認摘要已有工程支援。新增的 Goal／ActionItem 跨回訪比較工具尚未驗證；Goal 對比只從明確連結到基準檢視的版本開始，Canvas 管理和 UX 走查仍待完成。 |
| `ProjectionRun`（Projection／投影） | 平台以固定 Plan／Goal／FinancialItem 版本、來源、假設、政策和引擎版本產生的不可變結果；每個 run 可能是 baseline、單一 Goal 或 Goal 組合。 | 在條件清楚時看不同假設下的未來資本路徑，並知道資料缺項和結論限制。Projection 是情境，不是承諾或保證。 | 可保存帶來源／限制的不足狀態 run；目前沒有已批准的長期資本政策，不能宣稱有權威的可行性或健康分析。 |
| Platform capability（平台工具） | LLM 可選用的受控讀取、coverage、候選準備、確認後保存、計算或呈現能力。LLM 負責理解、提問和協調；平台負責授權、驗證、交易、來源和 deterministic calculation。 | 用戶用自然語言和 Canvas 完成規劃，不需要認識或手動管理內部工具。工具只應在能推進本次工作時使用。 | typed capability catalog 和工具邊界已有工程支援。工具數量不等於財務能力；分析工具仍受政策／資料字典缺口限制。 |
| `Conversation`／Plan Memory／Canvas | Conversation 是完整逐字稿；Memory 是用戶確認、可管理的偏好／背景；Canvas 是呈現表單、核對回條和分析 evidence 的共同工作面。 | 對話保持自然，Memory 跨 chat 延續個人脈絡；Canvas 讓用戶核對「理解了甚麼、還缺甚麼、將保存甚麼」。 | Conversation／Memory 分層已有定向測試；Canvas onboarding、ActionItem 管理及完整 Projection 體驗仍待 UI 階段。三者都不是財務資料的額外來源。 |

**產品用語要分清「尚未有 Plan」和「有 Plan 但未有 Goal」。**Plan 是平台的工作區，首次使用時建立空白 Plan 並開一個 `initial_planning` ReviewSession；用戶口語上說「未有計劃」，可能是尚未有明確 Goal／方向，不應直接理解成沒有 Plan。空 Goal 清單亦不代表用戶已表示「暫時沒有目標」；只有用戶明確確認才把 `goalDiscoveryState` 設為 `none_for_now`。

**「檢視財務健康」可有兩種產品語義。**如果用戶想一次了解現況，將它作為本次 ReviewSession 的 focus，毋須先建立 Goal；如果用戶明確想持續追蹤或改善財務狀況，可以由用戶確認把這個方向保存為 Goal。現有 taxonomy 沒有專屬「財務健康」Goal 類別，保存時須遵守既有 `other`／`unclassified` 語義。無論採用哪種方式，都不能在未有批准的 holistic policy、指標定義和足夠資料時聲稱已算出財務健康分數或完整診斷。

| 使用週期／入口 | LLM 與 Canvas 要做甚麼 | 資料／工具支援 | 目前邊界 |
| --- | --- | --- | --- |
| 新 Plan／第一次來 | 使用空白 Plan 和 `initial_planning` session。先問「你想先弄清楚甚麼？」並提供入口：有具體目標、想了解現況、或未知道從哪裏開始。之後只收集會影響所選問題的資料；可估算、跳過或說未知。Canvas 顯示理解內容及待確認欄位，不先攤開全套 profile 問卷。 | Plan／ReviewSession；按需讀取 `planning.get_coverage`，資料候選由相應 fact／item／observation capability 準備，核對後才由平台保存。Goal 可為零。 | 通用資料保存路徑存在，但完整 profile dictionary 和 onboarding 表單不存在；不要求完成資料盤點才開始對話。 |
| 尚未知道方向／覺得迷茫 | 先回應用戶的疑慮，再依用戶自己提到的 life stage、生活事件、已確認偏好或 Goal 提出少量探索題目，問哪個（如有）值得檢視；全面檢視現況也是一個入口。 | 可讀 Plan／Memory／Goals 與資料 coverage；選定方向後才開始相應 ReviewSession 或 Goal 候選。 | life-stage 只作提問線索，沒有標準化欄位或經審批 playbook；不可從年齡、家庭成員或資產推定階段／需要，topic catalog 不會自動產生 Goal。 |
| 確認一個或多個 Goal | 把用戶說法整理為候選，重述並請用戶確認；先保存描述，再按用戶意願逐步補充資料。對本次選定 Goal 評估有影響的資料缺口，只有有批准政策時才計算 Projection。 | `planning.get_goals`、coverage、Goal candidate／revision、財務資料工具及 Projection 能力；Goal 與 ReviewSession 可關聯。 | 多 Goal 能保存，不代表能評估彼此取捨；當前 Goal readiness policy 未配置，長期資本計算仍未有已批准政策。Goal lifecycle 也不是量化進度追蹤。 |
| 無 Goal，但要求全面財務分析 | 把「了解目前財務狀況」作本次 ReviewSession focus；先盤點已有記錄和可回答範圍，再逐步問會改變觀察的資料。若用戶想長期追蹤／改善，另詢問是否要把方向保存為 Goal。 | ReviewSession、`planning.get_coverage`、`plan.get_assets_liabilities` 和用戶確認後的資料更新；一次檢視本身不自動成為 Goal。 | holistic policy registry 目前為空：可展示記錄清單、已知／未知和限制；不可聲稱完整財務健康判斷、健康分數或未批准的量化建議。 |
| 定期回來／生活有變化 | 開新的 `periodic_review`／`life_event` ReviewSession；沿用上次已確認摘要、Goals、ActionItems 和被檢視的 Projection；先問有哪些變化，只更新會影響當次問題的資料，避免重新 onboarding。 | `reviews.list`／start／link、`action_items.list`、coverage、財務資料 revisions／observations、GoalRevision 及 ProjectionRun refs。已確認摘要才記錄決定；用戶接受的下一步才成為 ActionItem。 | 可追蹤 Review 與 ActionItem 狀態，但沒有固定提醒、行動負責人／期限工作流、Goal milestone 或實際進度模型；不能只按記錄年齡推斷資料已失效。 |

**持續收集資料是顧問責任，不是每輪盤問。**每次規劃互動都要評估：現有資料是否足以回答當前問題，缺少／不確定／聲明過期的資料會不會改變答案；先回答用戶，再問最有決策價值的一題（互相關聯時才一起問）。用戶拒答或略過就保留 unknown，不補零、不在同一檢視中反覆追問。`freshnessStatus: not_assessed` 代表平台未有政策判斷資料是否新鮮，不能按資料年齡自行標成過期。

生活階段可用作**探索方向的提示**，尤其適合尚未知道從哪裏開始的用戶。advisor 的 [planning-discovery-topics.mjs](../../src/advisor/planning-discovery-topics.mjs) v1.1.0 以既有 Goal 類別提供話題，並有用戶自述情境的探索分組，例如獨立生活、組織家庭、育兒、職涯轉變、多代照顧、準備退休及退休後調整。LLM 只能在用戶自己提及該情境時提供少量可能題目，供用戶選擇或更正。這些提示不表示需要存在，不是 required intake、財務建議或已審批 playbook，也不會自動成為 Goal。平台仍沒有標準化的 `lifeStage` 欄位或目標模板；不能單憑年齡、家庭成員、資產或人口特徵判定人生階段。用戶確認的背景可放入可管理的 Plan Memory；用戶選擇持續追蹤的方向才保存為 Goal。

### Goal v1 欄位方向

本節原先的候選欄位清單已由 2026-11-18 確認的 domain contract 取代。Canonical Goal 可只有描述，並以 `GoalRevision` 逐步補充類別、狀態、優先程度、目標期間、可選財務目標、家庭成員和依賴關係；「探索中」屬於 Plan 的 `goalDiscoveryState`，不是已保存 Goal 的 lifecycle status。精確欄位和驗證以 [04-domain-and-calculation-contract.md](04-domain-and-calculation-contract.md) 及 [financial-planning.schema.json](schemas/financial-planning.schema.json) 為準。

## 3. 現況與缺口盤點

以下按「支援完整長期財務規劃」的責任切成 **23 個能力元件**。這是目標能力的盤點單位，不是完成百分比，也不表示 23 個前端卡片。2026-11-21 分階段互動及分類月度收支 source 尚待行為驗收；所以不按程式碼路徑數量宣稱完整或重算完成比例。

| # | 能力元件 | 現況 | 缺口／下一個定義 |
| ---: | --- | --- | --- |
| 1 | 多份長期 Plan 隔離 | 已有定向合成測試 | 多 Plan 財務、對話和 Memory 隔離已測；瀏覽器走查、跨程序 crash recovery 和產品接受仍未完成。 |
| 2 | 每份 Plan 多段 Conversation | 已有定向合成測試 | 對話／Plan 隔離、legacy 單一 transcript migration 及重新開啟已有測試；瀏覽器 UI 和實際 provider consent 行為未完成驗收。 |
| 3 | Plan Memory | 已有定向合成測試 | Memory CRUD、同 Plan 跨對話、跨 Plan source 拒絕及 backup exclusion 已測；provider consent UI 和瀏覽器驗收仍未完成。 |
| 4 | ReviewSession／定期回訪 | 部分具備 | 首次 session、無 Goal holistic review、多 Goal、摘要確認、ReviewSession／ActionItem history cursor、ActionItem 建立／讀取／明確確認的狀態 API 有定向工程測試。`reviews.list` 暴露已確認的 ReviewSummary，可供無 Goal 回訪延續計劃脈絡；`reviews.compare_plan_data` 比對 PlanRevision 和已 pin 財務記錄；`reviews.compare_progress` 的 Goal revision／ActionItem 歷程、基準外與時間邊界狀態現有 domain／capability tests。新增 `planning.get_goal_review_history` 對單一明確連結 Goal 提供唯讀分頁歷史，並只在單一 Goal 的已完成 goal review 中回傳 overview；synthetic capability-flow coverage 在 `planning-capabilities` 14/14 通過，Portless HTTP route 已完成合成資料分頁 walkthrough，Canvas 仍未驗證。結果只反映已保存記錄，不代表真實行動進度；Canvas ActionItem Goal-link 呈現及行動管理仍未完成。結構化 onboarding 問題組和固定頻率／提醒亦不在現有支援內。 |
| 5 | 家庭成員、計劃範圍 | 部分具備 | 目前 `household.save_member_from_conversation` 與 planning-inclusion capability 有定向測試，覆蓋明確確認、歧義／第三者拒絕、冪等重試及成員範圍。不是完整家庭 profile 或每人財務圖像。 |
| 6 | 財務事實、來源、有效期 | 已有定向合成測試；新分類收支 source 未驗收 | 現行 Store v12 保存 generic Fact 單筆及批次 prepare／confirm、list／replacement／retire、revision refs 和每版固定的 FinancialItem／BalanceObservation refs；另加入 `MonthlyCashflowRecord` 和 `cashflowRecordIds`，v11→v12 不從舊五欄預算推造分類記錄。既有 v8→v9 Fact、v9→v10 ActionItem、v10→v11 舊版快照 unavailable migration 有歷史測試；新 v11→v12 migration 尚未測試。FinancialFact、FinancialItem identity 和 BalanceObservation 的批次均逐筆驗證，確認時各只產生一個 PlanRevision；`planning-capabilities` 14/14 現已覆蓋其明確確認、回條／revision pins、冪等重試及 stale revision 整組拒絕。現有窄 Fact dictionary 在載入時會結構驗證；Coverage 有五欄預算候選、Fact fieldId／certainty／期間盤點、版本化的 registered-field data-state inventory 和 item record-presence inventory；inventory runtime 會核對狀態與計數一致。Fact 仍是 `calculationStatus: not_mapped`、freshness `not_assessed`。完整 Fact 字典、Goal-specific readiness 和計算映射仍缺少。 |
| 7 | 資產／負債與資本分類 | 有資料模型和定向合成測試 | FinancialItem 分類、BalanceObservation 確認和 coverage inventory 已測；沒有獲批准的總額／跨幣別／資本聚合政策，不能據此報完整淨資產、流動資本或可投資資本。 |
| 8 | Actuals／資產歷史 | 部分具備 | 只有指定日期單一現金範圍的追加觀察和更正；不加總、不供資產負債總額或長期資本走勢使用。 |
| 9 | 結構化多目標登記 | 已有定向合成測試 | Goal 候選、明確確認、revision、zero-to-many 與 discovery state 已測；需要後續 Canvas／UI 接線。 |
| 10 | 目標優先序、取捨和彈性 | 結構關係有基本驗證，分析缺少 | Goal contract 有 priority／dependsOn 等可選欄位，現行 Goal 依賴圖會拒絕循環；排序偏好、目標衝突、延後／調整與組合可行性分析尚未完成。 |
| 11 | 財務資料覆蓋／可行性狀態 | 多類財務記錄 requirement coverage 機制已新增，政策未配置 | 版本化 holistic-review／Goal-category evaluator 可按 FinancialFact、FinancialItem、BalanceObservation 的 selector、count、scope、certainty 和聲明期間評估；7 項 synthetic domain tests 加 capability integration test 覆蓋政策選取、欄位字典版本、unknown／期間／count、地區邊界和 no-policy presentation。`planning.get_coverage` 現有回應由 [planning-coverage.schema.json](schemas/planning-coverage.schema.json) 定型並在 capability 回傳前 runtime 驗證；巢狀 Fact field inventory 使用獨立 Zod 合約。FinancialDataRequirementPolicy 現有 [versioned registry schema](schemas/analysis-requirement-policy-registry.schema.json) 和本機來源，目前 policy list 為空；coverage 帶回 registry ID／版本。Fact selector 綁定精確 dictionary version，BalanceObservation freshness 仍為 `not_assessed`。Production registry 目前沒有已批准政策，因此 holistic 和 Goal coverage 均為 `not_assessed`。這不代表整體 profile completeness、可行性計算或建議 gate；仍需完整資料字典、明確適用 jurisdiction 及經批准的政策。 |
| 12 | 目標資金來源與其他目標連結 | **缺少 runtime；資料契約待決** | 已準備 [Goal 資金安排資料合約提案](17-goal-funding-allocation-contract-proposal.md)，區分用戶的規劃安排與財務事實，並提出固定 Goal／來源版本、跨 Goal 共享來源標示和 Projection 引用。該提案未獲確認，沒有 schema、store、tool 或計算實作；多目標衝突和可行性仍缺少。 |
| 13 | 分類月度預算與實際 | source 已加入；行為待驗收 | 分類預算按生效月向後延續，實際只接受已結束月份的完整月總額，預設最近一個已結束月份；Canvas 批次資料需用戶核對／確認，overview 只計算逐類算術差額。這條記錄路徑與五欄 Current cashflow 候選分開，尚未接入其計算或 completeness readiness；Store v12 migration、server/API、Canvas、LLM 和 finance review 均未驗收。 |
| 14 | A/B 月度情境與圖表 | 部分具備 | 限定欄位的租金／育兒情境、已保存方案，以及六類固定圖表 source 存在；不代表長期資本投影或 goal scenario。 |
| 15 | 長期現金流、淨資產和資本投影 | 不足狀態 run source 已新增；計算缺少 | 可固定輸入並保存不足／政策待審的 ProjectionRun，且按穩定游標讀取歷史版本；沒有 approved policy、完整事件模型或權威資本時間序列。 |
| 16 | Goal feasibility／multi-goal portfolio analysis | **缺少** | 六個 toolkit candidate 是 session-only、獨立輸入的分析；未整合為 Goal 驅動、跨期、可比較的整體規劃模型。 |
| 17 | 自然語言顧問和平台工具流程 | 部分具備 | Model runtime、typed tool catalog、動態表單、對話事實處理和合成 cohort 有工程證據；shared advisor contract 2.4.0 與 discovery catalog 1.1.0 可在用戶迷茫時依用戶自述 life stage／已確認背景提出少量暫定探索題目，並允許無 Goal 的全面檢視；`reviews.list` 和 Goal-specific review history 可讀取不同範圍的跨回訪已確認脈絡。目錄仍是 prompt-only，沒有 live-model 品質驗收，不等同真人專業財務判斷或已審批的 life-stage playbook。 |
| 18 | 經審閱的財務政策／知識層 | **缺少** | 有一個 source-level calculation-policy registry 集中列出目前 policy ID、候選審閱狀態和輸出限制；它不是政策內容或簽核證據。仍未有依司法管轄地、有效日期和目標類別維護的專業知識／規則來源、合資格審閱工作流程和正式簽認。 |
| 19 | Recommendation、Decision、Action plan | 部分具備 | ReviewSummary 保存用戶確認的 Decision；接受的 next steps 會轉成跨回訪 ActionItem。已測試逐項 Goal link 只能引用該 ReviewSession 明確連結的 Goal，並在 capability 和 store 層重複驗證；確認摘要後只把選定連結寫入相應 ActionItem。Canvas 尚未展示連結供用戶核對。仍無獨立 Decision lifecycle、Goal milestone、負責人、期限提醒或把目標方案轉成完整行動計劃的流程。 |
| 20 | 數字來源與計算 Evidence | 部分具備，已有定向測試 | 窄範圍結果有來源與版本 evidence；ProjectionRun 可固定輸入及 limitations。Goal／ActionItem 回訪比較已測試保存版本、狀態歷程及比較邊界，但不提供跨 Goal 因果追蹤或獲批的資本 evidence。 |
| 21 | 目標／資本圖表與多期比較 | 部分具備 | 有六個現金流和單一現金歷史視圖；沒有 Goal milestone、淨資產、未來可用資本、目標組合的時間軸。 |
| 22 | 獨立 Finance review、golden suite | **未完成** | 六個 toolkit 仍是 `pending-independent-finance-review`。新增六個合成候選 reference vectors 和有限範圍的 in-repo 第二套 reference implementation，作工程回歸和 reviewer 起點；它們不是 normative goldens，也不是獨立專業審閱。仍需獨立試算表／合資格 reviewer 逐項 cross-check 和簽認。 |
| 23 | Consent、備份、可及性、advisor quality evaluation | 部分具備 | 本機保存、provider consent、備份和合成模型 cohort 已有局部證據；獨立 privacy/security、完整 WCAG、用戶決策品質與專業建議品質驗證仍未通過。 |

### 現況解讀

- 2026-11-19 current source inventory reads **97 capabilities and 72 provider input schemas** (ActionItem status update remains a platform-only confirmation route); the newest Goal-specific review-history tool source has not yet had the catalog/schema test run. Counts describe directory size, not asset/liability coverage, Goal lifecycle, long-term projection, or finance approval.
- 現有 6 個金融 toolkit calculator 都是明示假設的 analysis-only candidate，不會將輸入保存為 Plan facts；不輸出負擔能力、退休充足性、投資適合性或產品推薦。
- 當前 live model cohort、tool routing 和工程測試證明受限路徑可用，不證明像真人策劃師的專業品質；專業判斷仍需具資格人員審閱、案例校驗及用戶決策驗證。
- 財務知識不是多塞幾篇文字到 LLM context。每項重要結論需有可引用、有效期明確的批准政策、數據充足門檻、確定性計算或明確的定性限制。

## 4. 支援「像真人的財務策劃師」所需的工作循環

```text
回到長期 Plan
  → 選擇定期檢視／新生活事件／目標檢視／查看現況（也可說「未知道」）
  → 顧問了解生活背景、偏好和當前關心，重述並讓用戶修正
  → 選定本次焦點；只有用戶確認才連結或建立 Goal
  → 查閱該分析所需的最新事實、缺項、來源、估算和時間口徑
  → 一起收集最有決策價值的資料；未知、拒答和假設分開處理
  → 由平台批准的 deterministic policy 做現況／單目標／多目標情境分析
  → Canvas 解釋資本走勢、目標影響、取捨、資料缺口和計算依據
  → 用戶選擇、記錄下一步；原始目標和財務事實仍由用戶確認
  → 下次 Review 比較「當時假設、實際更新、進度和新情況」
```

LLM 負責對話、澄清、辨認相關能力、整理候選方向及用簡單語言解釋。平台負責可信資料、專業政策版本、數據 readiness、授權、計算、來源和交易。LLM 不代替金融引擎，不可自行發明回報、通脹、稅項、目標成功率或投資產品結論。

## 5. 建議的能力建置次序

| 順序 | 交付範圍 | 為何先做 | 可觀察驗收 |
| --- | --- | --- | --- |
| 0. 產品與金融決策契約 | 確認 Plan／Goal／ReviewSession 的關係；定義「資本」的展示口徑；選一個低風險 goal vertical slice；決定何時可說資料不足、結果有限或可行性未判定。 | 目前最大的風險是把不同分析口徑塞入一個無清楚語義的「目標」或「資產」欄位。 | PRD、domain schema、計算政策、資料最低集合及 user-visible labels 同步；未批准結論明確列出。 |
| 1. Goal + ReviewSession lifecycle | 支援零至多個 Goal；探索／確認／更新／暫停／完成；本次焦點；ReviewSession 與 Conversations／Goal 的連結；Decision/action stub。 | 先建立跨回訪的規劃脈絡，才能讓一次對話和長期財務計劃接得上。 | 用戶可不選 Goal 進行回顧，也可在 Plan 中保留多個 Goal、選一個本次檢視並找回過往審閱。 |
| 2. 財務 profile 和資本快照 | 按分析需求擴充 income/expense、cash/liquid asset、investment、property、debt、pension 等資料字典；明確分辨淨資產、流動資本、可投資資本及目標資金。 | Goal feasibility 對資料覆蓋和資金可用性高度敏感；單一現金觀察和月支出合計不夠。 | 每筆資料具來源、日期／有效期、certainty、範圍、幣別和更新狀態；只收當前分析需要欄位。 |
| 3. 一個經審批的長期 projection vertical slice | 由 baseline 月現金流擴展至多期 event model；先選一種目標，例如指定日期置業資金需求；產生 current path 與一個 goal scenario 的資本時間序列。 | 這是回答「對未來資本有甚麼影響」的最短完整能力。 | golden cases、第二實作核算、每期可對帳、coverage／假設／policy version／source 可追溯；政策批准前只在受限合成資料展示。 |
| 4. 多目標情境與取捨 | 讓不同 Goal 共用資金／時間條件；比較目標順序、延後、金額調整或方案刪減；輸出短缺和敏感假設，不把一個路徑稱為保證。 | 多 Goal 互相競爭資本，逐個獨立計算會誤導用戶以為可以同時完成。 | 同一 Plan 的 baseline、單 Goal、組合 Goal 使用同一 data vintage 和 policy；顯示彼此影響及失敗／未知原因。 |
| 5. 專業顧問知識與建議邊界 | 建立按領域審閱的規劃 playbooks、來源清單、effective dates、必問／可略過資料、風險訊號、建議表達規則及不得輸出的範圍；使顧問可由目標討論到用戶選擇和行動。 | 真人顧問能力來自方法和專業判斷，不是只會叫 calculator。 | LLM 每項定量聲明綁 evidence；定性專業說明引用批准政策／來源；資料不足時降級或澄清，不裝成專家結論。 |
| 6. 回訪、進度與長期維護 | 用戶主動開始定期檢視；摘要上次確認的 Goal、決定、假設及資料新鮮度；比較實際更新與預期；調整 Goal／行動並保存新 Review。 | 形成跨年決策習慣及避免重複訪談；不要求新增通知服務。 | 重開 Plan 後能回答「上次如何決定、甚麼改變、哪些假設要更新」，且不混淆 forecast 與 actual。 |
| 7. 持續品質與人類審閱 gate | finance reviewer 簽政策、人工 golden suites、第二實作核算、反例測試、advisor cohort、用戶工作坊、隱私／安全／可及性。 | 工程路徑通過不等於專業建議可靠。 | 按 domain policy version 管理簽批；未通過的 capability 在 UI 和 tool directory 中維持候選／受限狀態。 |

## 6. 下一個最有價值的垂直切片

建議先完成「Plan 上的一個持續目標 → 一次回訪 → 一個長期資本情境」垂直切片：

1. 用戶以自然語言談一個目標，LLM 整理描述、時間方向和資金問題，明確請用戶確認或更正。
2. 平台把該目標保存為 Goal revision，與當前 Conversation 及 ReviewSession 關聯；同一 Plan 仍容許其他 Goal 和無目標檢視。
3. 用戶只補充該情境最低必要資料；來源、估算、有效日和未知狀態保留。
4. 一個經金融審閱的 deterministic projection 對照 baseline 和 goal scenario，輸出未來資本時間線和限制。
5. Canvas 讓用戶檢查輸入、假設、來源、缺項，並在需要時修改／保存新的方向或行動。
6. 重開 Plan 後可回到該 Goal 和對話，或開始一般定期檢視；不重複整份 intake。

這個垂直切片比同時把六個 toolkit 變成更多獨立 calculator 更能驗證平台核心：目標如何保存、資本如何跨期計算、不同對話如何延續，以及顧問能否把專業分析轉成用戶看得懂的取捨。

## 7. 要延後或另行批准的範圍

- 不先做市場資料自動同步、銀行連線、每日記帳、雲端同步或提醒服務；目前 local-first 範圍仍足以驗證規劃循環。
- 不在未審批前給予基金／股票選擇、資產配置、再平衡、稅務優化、保險產品推薦、貸款批核或退休充足性保證。
- 不把所有 Profile 欄位變成第一次使用的 intake；依用戶決定按需詢問。
- 不以 catalog tool 數量、更多 charts 或更長 transcript 作為顧問能力指標。
- 不把每個生命方向硬轉成金額或日期；定性目標可先存在，但要標明不能產生量化可行性結論。

## 8. 現有證據與提案界線

- 多 Plan、每計劃多段 Conversation、Plan Memory 的合成工程測試已覆蓋資料隔離、CRUD、legacy migration、backup exclusion 和指定回訪關聯；provider consent UI、browser walkthrough 及產品接受仍未完成。
- `planning.get_goals`、Goal 候選確認／修訂、ReviewSession、FinancialItem、BalanceObservation 和不足狀態 ProjectionRun 已有定向 synthetic tests；source 路徑通過不等於產品接受或完整可行性分析。
- `plan.get_assets_liabilities` 已擴展讀取 saved FinancialItems 和 BalanceObservations，但尚無可批准的總資產／負債／資本數字；不得把列出的記錄當完整資產負債表。
- 通用 FinancialFact 的候選／明確確認／讀取／替代／退役及 v8→v9 migration 已有定向 synthetic tests。`family-budget-v2` 五欄字典和 coverage fieldId 盤點只適用現有月度預算示範，不是完整 field dictionary 或分析準備度。每類 Goal 的資料 readiness、Goal funding、多目標取捨、長期資本計算和獨立金融政策審批仍缺少。Machine-readable domain contract 見 [04-domain-and-calculation-contract.md](04-domain-and-calculation-contract.md) 及其 schema。
- `ActionItem` 現為獨立 domain entity，來自用戶確認的 ReviewSummary next steps，可跨檢視追蹤狀態；store／backup v9→v10 migration、建立／狀態歷程、冪等與權限邊界有定向測試。Canvas 管理 UI、HTTP/browser E2E 仍未驗收。Decision 仍記錄於 ReviewSummary；獨立決定 lifecycle、里程碑、負責人和期限通知仍缺少。
- 本文件的原始模型盤點已由產品負責人就主要資料語義作出選擇；Goal 欄位細節、領域金融政策、runtime/tool implementation 及備份遷移仍須按 04 domain contract 繼續處理。
- 接續設計可參考 ImageGen 草圖：[新計劃空白狀態](assets/plan-interface-new-plan-v0.1.png)、[長期回訪工作區](assets/plan-interface-ongoing-planning-v0.1.png)、[目標與資本情境](assets/plan-interface-goal-planning-v0.1.png)。圖內日期和數值／線條只代表版面示意，不是計算輸出。

### 8.1 2026-11-19 主鏈工程驗證界線

- `Plan` 是持續工作的容器；建立 Plan 不要求先有 Goal。新用戶先建立空 Plan 和 `initial_planning` ReviewSession，再由對話確定本次焦點並按需要收集資料。
- 沒有 Goal 的 Plan 仍可開全面財務檢視。平台可盤點已知與未知資料；在沒有批准的 requirement／calculation policy 時，應保持 readiness `not_assessed`、Projection 為不足狀態，不顯示未有定義的「財務健康分數」。
- Goal 只在用戶確認後保存，可為零至多個。回訪以新的 ReviewSession 延續 Plan；用戶可檢視 Goal、變化、既有 Projection 或未定方向，不需要每次回訪都新增 Goal。
- 財務資料須保持與 Plan Memory、Conversation 分層；來源、確認度、時間、範圍和未知狀態由平台保存。ProjectionRun 必須帶上版本化來源和限制，LLM 不負責權威計算。
- 工具（capabilities）是模型可選用的受控平台動作。LLM 負責理解、訪談和解釋；平台負責資料授權／驗證、保存、來源關聯和 deterministic calculation。工具數量不等同財務規劃能力。
- Latest engineering evidence (2026-11-19): `npm test` 197/202 passed; the 5 remaining failures are production UI design-token/layout checks deferred to the UI phase. `npm run typecheck` and `npm run build` passed (85 source modules). ActionItem cursor pagination, schema 9→10 store/backup migration, current household save/retry, tool access boundary, chart evidence, runtime/reply, disclosure, and advisor planning-prompt wiring tests passed in focused/full coverage. No live model quality check, HTTP/browser walkthrough, `npm run verify`, or human finance review was run in this update.

