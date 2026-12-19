# North Star V4 平台工具及 API 契約

## 1. 能力規格

每個 capability 按以下契約提供能力；目前的 in-process harness adapter 負責把它轉成模型可使用的工具格式：

```ts
type CapabilityDefinition<I, O> = {
  id: string;
  purpose: string;
  description: string;
  inputSchema: JsonSchema | null;
  outputSchema: JsonSchema;
  limits: string[];
  presentation: string;
  access: "read" | "analysis" | "draft-write" | "confirmed-write" | "session-read" | "session-write";
  dataClass: string[];
  requires: string[];
  revisionPolicy: "read-current" | "snapshot" | "expected-revision";
  confirmation: "none" | "review" | "explicit-user-intent" | "explicit-user-action" | "explicit-user-confirmation";
  execute(input: I, context: TrustedRunContext): Promise<O>;
};
```

平台以 process 內的 `listTools()` 提供 `tools/list` 概念，不要求真正 MCP transport。它列出平台全部 capability 的用途、輸入格式、操作授權、限制和呈現方式。Runtime 只按本輪上下文、schema 和必要的高影響操作限制，標記 `availableInThisRun`；模型按用戶意思和工具說明選擇，不由關鍵字或固定 intent pattern 決定能否調用。執行時仍由 platform 檢查權限、可信資料來源、欄位格式和目前版本；一般財務數值按用戶明確提供的內容直接記錄，策略決定與破壞性操作沿用其明確授權流程。

模型只能提供 `input`；`TrustedRunContext` 由本機 harness/API 綁定 `planId`, `sessionId`, `userConsent`, `expectedRevision`, `sourceRefs`。任何從模型 JSON 傳入的 plan/user/owner identity 均忽略或拒絕。

## 2. Tool groups

| Group | 建議 capability IDs | Access | 用途 |
| --- | --- | --- | --- |
| Intent & coverage | `planning.get_scope`, `planning.get_coverage`, `planning.get_goals` | read | 了解當前問題涵蓋和缺漏，不將 incomplete 變 complete |
| Goal lifecycle | `planning.get_goals`, `planning.get_goal_history`, `planning.get_goal_review_history`, `planning.update_goal_discovery_state`, `goals.prepare`, `goals.confirm`, `goals.revise` | read / draft-write / confirmed-write | 支援零至多個已確認 Goal；不把對話草稿或空清單轉成 Goal／「目前沒有目標」；Goal revisions 與明確連結的 ReviewSession 歷史均可分頁讀取 |
| ReviewSession | `reviews.start`, `reviews.list`, `reviews.compare_plan_data`, `reviews.compare_progress`, `reviews.link_context`, `reviews.prepare_summary`, `reviews.confirm_summary`, `reviews.cancel` | read / confirmed-write / draft-write | 首次、定期、生活事件、目標及資料檢視可不連 Goal；保存經用戶確認的摘要，不複製逐字稿；可分別比較已完成檢視的 PlanRevision，以及已連結 Goal revisions／ActionItem 狀態 |
| 後續行動 | `action_items.list`, `action_items.update_status` | read / user-confirmed write | 只把 ReviewSummary 中經用戶接受的 next steps 建成可跨回訪追蹤的 ActionItems；Goal 關聯只接受用戶明確連結至該次 ReviewSession 已連結 Goal 的 ID；期限和負責人不由建立流程填寫；狀態更新保留歷程 |
| FinancialItem 與餘額 | `financial_items.list`, `financial_items.prepare[_batch]`, `financial_items.revise`, `balance_observations.list`, `balance_observations.prepare[_batch]` | read / direct-write | 清楚提供的項目和餘額通過格式、範圍和版本檢查後直接保存；更正追加新版本，保留歷史鏈；餘額要有項目、幣別和日期；不要求用戶標記精確度／信心，不自動總計。`*.confirm` 是舊候選 API 相容入口，不是新 LLM 輸入流程 |
| 未釐清用途的月度開支 | `cashflow.capture_pending_expenses`, `cashflow.list_pending_expenses`, `/api/cashflow/pending/update`, `/api/cashflow/pending/remove` | direct-write / read / direct-update / remove | 月度支出未說明是預算或已發生實際時，LLM 先逐項保存原標籤與來源；平台從來源解析金額和明示幣別，再問一個預算／實際問題；不以 FinancialFact、未分類總額或資產負債代替。Canvas 可查看、更改或移除；未釐清項目明確排除於預算、實際和計算。用戶答預算後先列出所有 pending captures，再以原 ID／來源批次保存預算；平台沿用已保存金額並原子標記為已整理，不要求重抄。回答實際支出時，仍須符合指定已完成月份的 actual 規則才可保存。 |
| 分類月度預算與實際盤點 | `cashflow.record_monthly_budget_batch`, `canvas.present_monthly_cashflow_form`, `cashflow.get_monthly_overview` | direct-write / read（explicit user intent；不需第二次確認） | 用戶清楚提供月度預算時，LLM 按原句保存每筆分類和金額；如幣別在原句缺失，只能在緊接的幣別追問後用 currencyClarificationExcerpt 引用用戶的明確補答，平台須核對補答與先前月度預算來源，不能由計劃幣別或無關對話推斷；不合標準分類的支出保留自訂名稱。用戶在 Canvas 填寫時一次提交即保存。預算按生效月延續；實際只接受已結束月份的整月總額、預設最近一個已結束月份，絕不把月中累計當整月實際。逐分類呈現可比較差額，不要求所有分類填滿、不跨幣別或加總作健康判斷。年度預算另依 yearly cadence 保存為 FinancialFact，不攤分至月度現金流；後續若用戶明確回答全部列出的金額使用同一幣別，可沿用原有逐筆來源更新對應預算，不重問金額。 |
| 通用 FinancialFact 與 coverage | `financial_facts.list`, `financial_facts.prepare[_batch]`, `financial_facts.prepare_retire`, `financial_facts.confirm_retire`, `planning.get_coverage`, `plan.get_summary`, `plan.get_revision`, 現有 `intake.*` | read / direct-write / session-only | 清楚提供的 Fact 經欄位、範圍和版本檢查後直接保存；小批次以單一交易和一個 PlanRevision 原子保存；保留來源與有效期間，未映射 Fact 不進計算。資料值沒有 certainty 輸入或二次確認。只在緊接的廣泛幣別問題後，接受明確涵蓋「全部／以上金額」的 currencyClarificationExcerpt，並按原句與欄位更新相同的 Fact；不從計劃幣別、一般肯定詞或無關對話推斷。封存是用戶主動移除資料的破壞性操作，需確認；舊 `financial_facts.confirm[_batch]` 只作相容，不是新對話流程。coverage 仍不代表完整度、計算批准或財務健康。 |
| Evidence lookup | `evidence.explain_current_cashflow`, `evidence.trace_item`, `evidence.list_assumptions` | read | 以一個只讀入口解釋現金流結果及來源，並支援 Canvas source links；`evidence.trace_item` 可按已知 ID 查閱 Goal／revision、ReviewSession、ActionItem 和 ProjectionRun，不回傳逐字稿 |
| Intake | `intake.get_form_schema`, `intake.get_session_draft`, `intake.pause_session_draft`, `intake.resume_session_draft`, `intake.discard_session_draft`, `intake.validate_candidate`, `intake.submit_candidate`, `intake.save_conversation_facts`, `intake.undo_conversation_fact_save` | read / session-only / draft-write / confirmed-write | 由本機 catalog 提供欄位 schema；表格可選。窄範圍對話事實可按明確用戶原句直接追加保存並提供撤回 |
| Projection | `finance.project_monthly_cashflow`, `finance.project_scenario`, `finance.compare_scenarios`, `projection.list`, `projection.prepare`, `projection.confirm` | analysis / read / draft-write / confirmed-write | 固定 Plan／Goal／FinancialItem revisions、觀察、假設與 coverage；長期 capital policy 未批准，ProjectionRun 保持 insufficient，不產生權威資本數字 |
| Household | `household.save_member_from_conversation`, `household.prepare_member_inclusion`, `household.prepare_member_removal` | confirmed-write / draft-write | 清楚的本人關係原句可直接記錄；規劃納入及移除由模型按對話準備候選，再由用戶核對保存 |
| Plan lifecycle | `plan.prepare_revision`, `plan.publish_revision`, `comparison.review`, `comparison.adopt` | draft-write / confirmed-write | 按 revision policy 更新正式計劃；review/adopt 明確分離 |
| Actuals | `actuals.prepare_observation`, `actuals.record_observation`, `actuals.correct_observation` | draft-write / confirmed-write | 資料清楚、單一且可更正的新餘額觀察可直接記錄；不清楚的觀察和更正先準備候選，保留舊記錄 |
| Canvas | `canvas.present_intake_form`, `canvas.show_note`, `canvas.show_chart`, `canvas.show_receipt` | UI event | 請求 native card；同一表格入口可顯示空白或來源核對後的預填內容 |

工具總數保持足夠小，按用途提供能力；不要把每個欄位、每個資料列設成一個工具。Runtime 讓模型根據工具目錄和已收到的結果，逐步選擇下一項工具；一般對話每輪最多呼叫十項，模型完成任務後可提早停止。需要用戶審閱的策略變更每輪最多準備一項，避免多張候選卡互相遮蓋；一般財務資料按第 7.1 節直接記錄。其他讀取和計算可繼續進行。每項工具仍按自己的 revision／snapshot 規則讀取資料。

Goal、ReviewSession、FinancialItem、FinancialFact、BalanceObservation、ProjectionRun 及 ActionItem 的關鍵資料路徑已有定向合成工程測試；store／backup schema 9→10 migration 亦已覆蓋。這不等同 browser E2E、產品接受或金融政策審批。`*.confirm` 仍受用戶明確確認保護，不交由模型自行完成。既有 `family-budget-v2` 五欄字典仍是有限分析的獨立輸入；新分類月度收支記錄是另一條明確確認的記錄路徑，現有 source changes 尚未行為驗收。完整 Fact 欄位字典、按 Goal 類別的 coverage／readiness 政策和其它計算映射仍是能力缺口。機器可讀欄位見 `docs/v4-rebuild/schemas/financial-planning.schema.json`；金融政策仍須另行審批。

現有窄範圍 Fact dictionary 在載入時以 `FINANCIAL_FIELD_DICTIONARY_SCHEMA` 驗證 ID、版本、唯一 field IDs 及 scope／時間語義一致性。這只確認已存在的五個月度預算欄位和 `current_flow_amount` 字典結構有效；不代表 profile dictionary 完整，也沒有新增欄位、分析需求或計算映射。

### 2.1 長期財務規劃的工具流程（目前 source 行為與缺口）

2026-11-22 現行規則：用戶提供的財務數字經基本格式、範圍、來源和版本檢查後直接記錄；平台與 LLM 不要求用戶核實數字、選擇信心等級或再次確認同一資料。缺少的可選欄位留空；保留來源、日期／期間、幣別、家庭範圍及目前實際／預算／情境用途。現況表已保存的 FinancialFact 列可逐筆更改或移除。以下較早記錄中提到財務數字候選、信心分布或逐筆確認的流程均為歷史實作狀態，現行規則以第 7.1 節為準。刪除資料等破壞性操作仍需用戶明確操作。

- 顧問規劃／資料收集行為有版本化 source contract：[planning-advisor-contract.mjs](../../src/advisor/planning-advisor-contract.mjs)（目前 `northstar-advisor-planning-contract@2.13.0`）。Local model 和 ChatGPT plan adapter 共用 `phaseMessages`，不各自複製 onboarding、goal discovery、holistic review、漸進建立財務資料底圖、依用戶自述情境選探索題目、按需收集、回訪、PlanRevision 變更比較、資料 inventory，以及 FinancialItem／餘額／收支 Fact 分開收集的規則。全面規劃期間用戶自述金額屬於對話證據；saved-plan coverage 只描述已保存資料，顧問必須分清「提過但未保存」和「未提供」，保留不同家庭成員的金額，並對未明細項目作聚焦澄清。未分類的月支出總額先作單一候選保留；先確認它是實際支出還是預算，再循序詢問相關類別，禁止模型自行分配、推算類別金額或要求類別總和對平。此行為仍由 LLM 選工具；沒有增加對話分類器或確定性 routing。多筆相關項目身份可一併準備及核對；金額仍按餘額 Observation 或 current-flow Fact 分開記錄，模型不得呼叫批次確認能力。Discovery topic catalog `northstar-planning-discovery-topics@1.1.0` 僅用於用戶自述 life-stage／生活變化的對話探索，不是欄位需求或理財政策。這些 advisor 行為不會把欄位 inventory 變成 required-input 政策；requiredness 和 completeness 仍須由批准的資料需求政策定義。GoalRevision、Goal-linked ReviewSession、ActionItem 和 ProjectionRun history 均使用有上限的 cursor；這不等於 live model 對話品質驗收。
- 在已開始的全面規劃中，若清楚提供的 current-state 金額不符合窄範圍直接保存條件，LLM 可用 `financial_facts.prepare_batch` 準備一組待核對 Fact。穩定 ID 包括 `as_is_monthly_income_self`、`as_is_monthly_income_partner`、`as_is_cash_on_hand` 和 `as_is_monthly_expenses_total`。保留各人的數值、原有週期和確定程度；未說明的幣別、稅前後、日期、資產項目或家庭範圍留為 null，不能從香港語境或「蚊」「元」推成港幣。Canvas 明示資料未保存且未映射至計算；只有用戶按下確認，既有平台批次保存能力才寫入一個 PlanRevision。未分類月支出不可自動分配至類別，也不要求類別估算相加等於總額。用戶確認是實際或預算後，繼續詢問相關分類，保留候選待確認，不要中止盤點要求用戶先確認 Canvas。這類未登記 Facts 不構成資產餘額、家庭總額、完整度或計算輸入，詳見 [ADR 0010](../adr/0010-as-is-financial-fact-candidates.md)。
- `planning.get_goals` 回傳 `goalDiscoveryState` 和已保存 Goal 摘要；空清單只表示沒有已保存 Goal。`none_for_now` 必須在用戶明確表達並確認後，才由 `planning.update_goal_discovery_state` 保存。`goals.prepare` 只建立 session-only 候選；用戶核對後 `goals.confirm` 才保存 Goal，後續用 `goals.revise` 追加 GoalRevision。模型不能自行確認或補入未提供的日期、金額、優先度及 Goal 關係。
- `planning.get_goal_history` 只讀一個本 Plan 已保存 Goal 的版本鏈，預設最新 10 筆、最多 50 筆；較早頁以 `beforeRevisionNumber` 作排他游標。結果按 revision number 由新至舊，包含 current revision 和 page metadata。找不到 Goal 時回 unavailable，不退回逐字稿推測。
- `planning.get_goal_review_history` 只讀本 Plan 中明確連結指定 Goal 的 ReviewSessions，預設最新 10 次、最多 50 次，按 `startedAt` 由新至舊並以 ID 打破同時間排序；較舊頁需同時傳 `beforeStartedAt` 和 `beforeReviewSessionId`。每次只返回該 Goal 的已確認 revision 摘要、明確連結該 Goal 的決定／接受行動，以及該次 ReviewSession 連結且實際包含該 Goal 的 ProjectionRun 引用；不回傳完整逐字稿、其他 Goal 的決定或財務計算值。只有已完成的 `goal_review`、且唯一連結一個不同 Goal 時，才額外回傳該次用戶已確認的回顧 overview；多 Goal 和其他 review kind 不會把整體摘要歸屬於某一 Goal。每個 session 的 revision／decision／action／Projection 引用最多展示 10 項並附總數，避免單一回訪擴大回應。ActionItem 顯示最新保存狀態及其最後更新時間；不可說成該次歷史回訪當時的狀態。overview 只代表用戶在當次確認的摘要，不證明描述仍然有效或目標已有進展。Goal 不存在時回 unavailable；空歷史只表示沒有已連結檢視，不代表沒有相關對話或現實進度。API `GET /api/goals/:goalId/reviews` 支援相同游標。
- 輸出 shape（不含外層 planning envelope）見 [goal-review-history.schema.json](schemas/goal-review-history.schema.json)；工具能力和 API `GET /api/goals/:goalId/reviews` 共用此 result 形狀。
- `reviews.list` 預設回傳最新 10 項，最多 50 項；穩定排序以 `startedAt` 由新至舊，再以 `reviewSessionId` 字典序由大至小打破同時間平手。`page.nextCursor` 的 `beforeStartedAt` 和 `beforeReviewSessionId` 必須一併傳入，且必須準確指向同一 Plan 的 ReviewSession。API `GET /api/reviews` 接受相同 query 欄位。模型只在要找的歷史檢視不在當前頁時才繼續分頁；結果仍不含逐字稿，也不會自動把舊 session 與目前對話連結。輸出 shape（不含外層 planning envelope）見 [review-session-list.schema.json](schemas/review-session-list.schema.json)。
- `reviews.compare_plan_data` 要求同 Plan 已完成且有已確認摘要的 ReviewSession，以其 `endRevisionId` 與目前 active PlanRevision 比較。結果列出 PlanRevision 欄位、legacy monthly-budget fields、家庭範圍、pinned generic FinancialFacts、FinancialItem revision refs 和 eligible BalanceObservation IDs 的 before／after；只對兩端都有快照的財務記錄輸出比較，不計算金額差、不加總、不表示 freshness／表現。遷移舊版本的快照為 null，明確回報 unavailable；不得把缺少快照說成沒有改變。Goal／ActionItem 使用 `reviews.compare_progress`，ProjectionRun 使用 `projection.list`；若 baseline 或 current revision 不存在，狀態為 `revision_unavailable`，不可說「沒有改變」。
- `reviews.compare_progress` 要求同 Plan 已完成並保存摘要的 ReviewSession。只比較該次 `goalRevisionRefs` 明確連結的 Goals 與跨回訪 ActionItems 的保存狀態歷程；基準 ActionItem 狀態以完成時點前最後一筆保存事件還原，該回訪在確認摘要時建立的行動通常以 `open` 為基準。未連到基準的既有 Goals 列為基準外，時間戳同值造成先後不明時列為 `boundaryUncertain`。Goal revision 變更預設 25 項、最多 50 項，按 Goal ID 由大至小穩定排序；`goals.page.nextCursor` 使用 `beforeGoalId`，且必須指向本次比較的變更 Goal。新 Goal 只回數量，具體記錄由 `planning.get_goals` 讀取。ActionItem 變更預設 50 項、最多 100 項，按不可變 `createdAt` 和 ID 穩定排序；`actions.page.nextCursor` 同時傳入 `beforeCreatedAt`／`beforeActionItemId`，且必須指向本次比較的變更項目。每個 ActionItem 最多列出 50 筆最近狀態事件並標明截斷。回傳 shape 見 [review-progress-comparison.schema.json](schemas/review-progress-comparison.schema.json)。比較不代表實際行動進展、Goal 可行性、金額影響或 Projection 結果；顧問只能說明回傳的已保存版本和狀態事件。
- `projection.list` 預設回傳最新 10 個，最多 20 個，按不可變 `generatedAt` 由新至舊排序，再以 `projectionRunId` 字典序打破同時間平手。`page.nextCursor` 的 `beforeGeneratedAt` 和 `beforeProjectionRunId` 必須一併傳入，且須指向目前 Plan 的 run；API `GET /api/projections` 接受相同 query 欄位。列出的值是當時保存的輸入／證據版本，不會重算；insufficient 或未審批 run 仍不是預測。
- 建立 Plan 時，workspace 啟動 `initial_planning` ReviewSession；其他檢視由 `reviews.start` 開始。用戶明確要求接續開啟中的 review 時，模型先讀 `reviews.list` 選擇合適的 session，再用 `reviews.link_context` 連結目前對話；只是列表中有舊 review，不構成自動連結理由。平台以 trusted active conversation ID 自動連結目前對話；模型不可猜 conversation ID。若用戶在 UI 明確選取同 Plan 的其他對話，API 可額外傳入其 ID；能力會驗證 Plan 範圍。用戶在已連結對話確認新增／修訂 Goal 時，如果只有一個開啟中的 ReviewSession 使用該對話，保存交易會自動連結 GoalRevision；歧義時不猜，由工具按明確脈絡選取。工具及 API 亦可按 Plan 驗證後連結實際檢視過的 ProjectionRun IDs，讓回訪摘要和決定引用同一份不可變計算；不存在於本 Plan 的 ID 會拒絕。ReviewSession 可跨多輪保持 open；用戶表示要暫停／收尾時，`reviews.prepare_summary` 只產生候選，內容限於用戶說過的決定、用戶接受的下一步，以及本次實際查看的資料引用；`reviews.confirm_summary` 只由平台確認流程在用戶核對後呼叫，模型不得自行完成或宣稱完成。`reviews.cancel` 只取消檢視，不刪除 Plan 資料。對話逐字稿和 Plan Memory 留在各自資料層。
- `reviews.prepare_summary` 可選擇提供 `nextStepGoalIds`，按索引對應 `nextSteps`。只可連結用戶明確關聯的、並已連結到該 ReviewSession 的 Goal；漏項或歧義保持空陣列。候選保留這些連結供確認流程核對，`completeReviewSession` 與 domain validator 會再檢查 Goal 是否屬於該次檢視。不可推斷 due date、負責人或進度；Canvas 對此欄位的呈現仍待 UI 接線。
- 確認 ReviewSummary 會將 `nextSteps` 同交易保存為獨立 ActionItems；`action_items.list` 可跨回訪讀取目前狀態，預設最新 50 項、最多 100 項。使用不可變 `createdAt` 由新至舊排序，再用 `actionItemId` 打破同時間平手；`page.nextCursor` 要同時提供 `beforeCreatedAt` 和 `beforeActionItemId`，且游標必須指向同一 Plan 的 ActionItem。`GET /api/action-items` 接受相同 query 欄位。`action_items.update_status` 只經用戶明確確認的 API 路徑執行，檢查 expected timestamp 和允許的狀態轉換，並保留 status history 及 receipt。`dueDate` 暫留空；ActionItem 不是 Goal milestone。
- `financial_items.prepare`、`financial_items.prepare_batch` 及 `balance_observations.prepare` 建立待用戶核對候選；相應的 `*.confirm` 才持久化。Item batch 接受 1–10 筆用戶已提供的項目身份／分類；`POST /api/financial-items/prepare-batch` 準備候選，`POST /api/financial-items/confirm-batch` 只接受明確用戶確認。Store 在一個交易內驗證整組、追加全部項目／版本及回條，並只產生一個 `PlanRevision`；若其中一筆無效、抵押資產引用不成立或 Plan revision 已變更，整組不保存。Synthetic capability-flow test 覆蓋明確確認、單一 PlanRevision、active revision pins、逐項 receipts 和 idempotent replay（`planning-capabilities` 14/14）；Portless HTTP walkthrough 驗證 prepare／confirm 路由，Canvas 核對介面仍待驗收。批次只建立 FinancialItem 身份，不保存金額、不把組合當成完整 profile。`financial_items.revise` 追加項目分類／狀態 revision；每筆日期餘額綁定一個 FinancialItem 和當時的 FinancialItemRevision。收入／支出項目金額另以明確幣別及 cadence 的 `current_flow_amount` Fact 保存。Advisor contract 要求先確認項目身份，再關聯相應金額記錄；不得從項目存在推斷有餘額或把一次性／假設金額寫成目前 recurring flow。Observation 是時點記錄，不代表回報；平台不自動跨項目或跨幣別加總。
- `financial_facts.prepare` 建立 session-only 候選並附 field interpretation；已登記欄位須符合字典的 scope／unit／currency／cadence／temporal basis，scenario-only 欄位不可保存為目前 Fact。除五欄月度預算 dictionary 外，基礎 `northstar-financial-item-fields@1.0.0` 現登記 `current_flow_amount`，只適用於已保存的 income／expense FinancialItem，資產／負債餘額仍走 BalanceObservation。`financial_facts.confirm` 只由平台確認流程在用戶明確核對後呼叫；`financial_facts.list` 只回目前 saved facts 並附目前字典解讀、聲明有效期狀態及 `calculationStatus: not_mapped`。有效期狀態只比較明示日期／月份與香港當日；來源新鮮度未有欄位政策前仍是 `not_assessed`。Store v12 的 `financialFacts` collection 保存 Fact，PlanRevision 以 `financialFactIds` 固定版本；`financialItemRevisionRefs` 和 `balanceObservationIds` 固定每個新 revision 對應的項目版本及可用餘額觀察，`cashflowRecordIds` 固定分類月度預算／實際記錄。舊五欄預算 map 保持相容，v11→v12 不從中推造分類金額。確認相同欄位／subject／item 的新 Fact 時，現行舊值轉為 superseded。`prepare_retire`／`confirm_retire` 只在用戶選取與確認後封存單筆有效 Fact，舊 revision／Projection 來源保留。Projection source IDs 和 ReviewSession reviewed Fact IDs 可引用 generic Facts。`planning.get_coverage` 按 fieldId 列出泛用 Fact 數量、certainty 分布和已登記 dictionary 狀態，並附 versioned data taxonomy 讓 LLM 看見 Goal category、FinancialItem kind/category 及其記錄方式。Taxonomy 只說明分類和 record 類型，不是資料要求政策、金融建議或計算映射。完整 Fact field dictionary、goal-specific coverage 和 finance policy 仍未完成。
- `planning.get_coverage.financialProfile.itemRecordInventory` 按 FinancialItem kind／category 回報有效項目數量及有沒有相符的 eligible latest BalanceObservation 或保存的 current-flow Fact；收入／支出 Fact 另列其明示有效期間狀態。這是記錄盤點，不代表必須收集該類資料、完整度、freshness、可行性或 calculation readiness；沒有相關政策時不能把零筆記錄稱為分析缺項。
- `planning.get_coverage.financialProfile.registeredFinancialFactFieldInventory` 按現行 FinancialFact 字典列出每個欄位的 generic `planning.financialFacts` 保存狀態：`recorded`、`explicitly_unknown`、`mixed`、`not_recorded` 或 `scenario_only`，以及字典版本、語義、certainty／聲明期間數量和 `calculationStatus: not_mapped`；不傳回金額。回傳 contract 為 [registered-financial-fact-field-inventory.schema.json](schemas/registered-financial-fact-field-inventory.schema.json)，runtime 另核對狀態與計數一致。這只盤點 generic FinancialFact collection；舊有 monthly-budget PlanRevision values 仍由頂層 `fields`／`budgetCandidateInputCoverage` 分開描述。欄位字典不等於 holistic checklist，`not_recorded` 不代表零或必須追問；scenario-only 欄位不是目前 Fact。整體 completeness 和 freshness 仍按各自政策處理。
- `planning.get_coverage` 的完整 read-only result 另有 [planning-coverage.schema.json](schemas/planning-coverage.schema.json) 1.1.0，並由 capability 回傳路徑以同一 JSON Schema 建立 runtime validator；其巢狀 registered field inventory 再由既有 Zod domain schema 驗證。它分開描述舊五欄 budget candidate 的輸入覆蓋、FinancialItem／Fact 記錄盤點，以及由已批准資料需求政策產生的 `analysisReadiness`，其中 `policyRegistryId`／`policyRegistryVersion` 指明評估所用的版本化政策來源。`analysisReadiness` 只代表政策定義的輸入覆蓋，不等於計算就緒或財務健康判斷；目前沒有已批准的 holistic／Goal readiness policy，profile completeness 與 Goal calculation readiness 均為 `not_assessed`。新用戶 onboarding 可用此回應辨認哪些資料已知、明確未知或未提供，再由 advisor 按當下問題逐步詢問；不得把字典中未記錄的欄位自動當成必填清單。
- FinancialDataRequirementPolicy 由平台版本控制，使用獨立的 [analysis-requirement-policy.schema.json](schemas/analysis-requirement-policy.schema.json)，並收納在 [analysis-requirement-policy-registry.schema.json](schemas/analysis-requirement-policy-registry.schema.json) 定義的本機 versioned registry；目前 registry v1.0.0 的 policy list 為空。每份政策指定 `holistic_review` 或 Goal category、field dictionary ID／version（只在政策含 Fact 規則時需要）、jurisdiction 或獲審批的 `jurisdiction_independent` 範圍、生效期間、必需／可選資料類型和 selector、用戶可理解的欄位 label、count、scope、可接受 certainty／declared validity，以及審閱者、批准日期和 review evidence reference。BalanceObservation 規則只計入最新未被取代且仍符合現行 FinancialItem 分類的觀察；沒有 freshness policy 時不評估觀察新鮮度。只有狀態為 approved 且生效中的唯一政策會用來檢查 input requirement coverage；缺少 Goal category／適用 jurisdiction／指定 dictionary 欄位、重疊或未批准政策都回 `not_assessed`。不能由 HKD 推斷 jurisdiction。這項 evaluator 只說明政策要求的資料是否覆蓋，不代表 profile completeness、計算或建議已批准；不得為填滿 registry 而加入未經專業審批的政策。資料 coverage 即使滿足，Goal calculation readiness 仍可為 `not_assessed`。
- `projection.prepare` 固定當前 Plan revision、有效 Goal revision refs、FinancialItem revisions、Observation references、期間及明確估算／假設，並保留來源對話作 session 關聯候選；先展示候選供用戶核對，`projection.confirm` 才保存不可變 ProjectionRun。若來源對話只屬於一個開啟中的 ReviewSession，run 保存交易會一併連結該次檢視；沒有或有多個符合 session 時不猜，可由用戶之後明確接續時透過 `reviews.link_context` 連結。`projection.list` 以有限頁讀取已存 run。政策尚未獲獨立金融審批，因此目前結果是 `insufficient`、不輸出權威資本值，LLM 不得自行補算或重寫金額。
- 這些 capability 名稱在目前 source catalog 可見，但本次文件整理不構成行為驗收或金融審批；所有重要寫入仍由平台檢查 trusted context、資料版本、來源和明確確認。

2026-11-16 目錄整理：重複的收支解釋、覆蓋狀態、表格入口和圖表能力已各自收斂到一個工具，再由輸入類型或 `chartId` 選擇顯示內容。

2026-11-17 工具使用原則更新：目前 catalog 有 53 項平台能力和 33 項 provider function schema。Runtime 一般提供 29 項；打開預算表時，會再提供 2 項表格操作。兩項需要明確最終確認的發布／採用工具不提供模型直接執行。工具是否可用由本輪目錄、資料狀態、schema 和操作確認要求決定，不按關鍵字或固定意圖句式限制模型選擇。模型按用戶意思、工具用途、輸入欄位及已收到的結果選擇工具；平台再檢查原句、欄位格式、版本、權限和衝突。成功保存後會停用同一保存工具，避免重覆呼叫；圖表顯示結果會結束該圖表要求的工具回合；沒有現金記錄時，平台會停用更正或新增觀察的工具，直到用戶另作清楚要求。

在對話中，LLM 會按理解把握和操作影響選擇下一步：清楚、容易更正的家庭事實和新增現金餘額可以直接記錄；資料不清楚時先追問；家庭納入／移除、計劃版本更新、現金觀察更正等影響較大的操作先準備核對卡。模型一次最多連續呼叫十項工具，完成任務後便停止；每輪最多建立一項待用戶核對的改動。每個工具都會回傳平台可核對的 typed result；Canvas 依工具結果顯示試算、草稿、資料摘要或保存狀態。直接保存完成後若模型回覆失敗，Canvas 仍會按保存事件更新並說明實際狀態。這是模型的下一步判斷；平台仍以來源、欄位格式、權限、版本和操作影響執行硬性檢查。

2026-11-16 ChatGPT 對話同意呈現：對話傳送選項放在 Settings，首次預設開啟並將選擇保留在目前瀏覽器的 local storage。只有 ChatGPT 已連接時，本機 server 才套用已開啟的選項；每次模型請求仍由 server 檢查目前工作階段是否已取得同意。用戶關閉後，server 撤回同意、停止進行中的模型工作並清除暫存對話／來源。此設定不授權其他網站或 North Star 雲端存取；目前產品沒有雲端服務。local-openai-compatible adapter 仍要求每個服務工作階段明確勾選同意。

目前 `finance.project_monthly_cashflow` 回傳平台建立的 typed evidence；其中 `flowEvents` 以固定順序提供所列 current/proposed 月度現金流，包含 signed HKD cents、effective month、source fact 和單值或 unknown 的 owner/payer；一般工具回應會省略舊 certainty 欄。Canvas 表單可讓用戶明確各選一位本機參與者；模型不能設定或推斷責任。這些引用不影響當前彙總金額。source store 會驗證事件 schema、參與者引用和事件總和。Coverage 不完整時沒有 flow events。

### 目前工具目錄（2026-11-19 source snapshot）

2026-11-19 Current source inventory returns 97 platform capabilities and 72 provider-compatible input schemas. The previous 96 / 71 inventory predates `planning.get_goal_review_history`. `test/tool-contract-propagation.test.mjs` is the catalog/schema contract check; it was not run after this source update. `action_items.list` and `reviews.compare_plan_data` are model-readable; `action_items.update_status` remains on the platform's explicit user-confirmation route and has no model function schema. Tool counts describe catalog size, not financial coverage or professional planning capability.

新增能力涵蓋範圍與資料覆蓋、計劃摘要及版本、證據解釋與來源追查、固定表格 schema、Current／暫存方案計算、方案比較與採用、現金觀察準備／更正，以及 Canvas 表格、筆記與回條呈現。計算仍由確定性平台函式提供；候選資料不會直接改動 Current。

（本段為 2026-11-15 歷史狀態；目前清楚的新現金觀察和窄範圍家庭事實可以按 2026-11-16 規則直接保存。）當時所有可由對話模型使用的場景金額都要附上用戶原句，平台會核對欄位和金額是否與原句一致。當時表格送出、版本發布、方案採用、現金觀察保存都經 UI 候選和獨立確認；目前的直接保存例外及仍需核對的操作見本節 2026-11-16 更新。規劃目標與完整資產／負債目前尚未收集：目標回報未記錄，資產負債只列逐筆現金觀察，不會做總額推斷。

`canvas.show_chart` 的 `chartId` 支援六種固定用途：`cashflow_balance_comparison`、`monthly_income_expense_breakdown`、`cashflow_waterfall`、`monthly_expense_breakdown`、`scenario_balance_comparison` 和 `cash_balance_history`。模型只選擇用戶要求的用途；平台依核准 evidence 呈現圖形、數據表和來源。模型不能提交金額、series 或任意圖表程式。

前四種收支圖均以目前本機版本的確定性月度現金流 evidence 為來源。比較圖要求目前租金和必要欄位齊全；瀑布圖、支出拆解和收入／支出項目圖要求核准指標的必要欄位齊全，空白不當作零。方案比較只讀取 `baseRevisionId` 等於目前版本的已保存方案，並將每個方案分開與同一 Current 比較。現金餘額走勢圖讀取 Actual observation，不要求有預算版本；只顯示同一 `scopeId` 和 `accountLabel` 的至少兩個不同日期。已被更正的舊記錄會由最新觀察取代；同一帳戶同一日期仍有多筆記錄時不畫圖。若有多個合適帳戶，回傳選項請用戶選擇，不會合併帳戶。

任何圖表資料不足時只回傳缺欄或選擇提示，不畫部分數字。這是 read capability，不保存 analysis、revision 或 receipt；現金觀察不會混入月度現金流，也不會據此推算利息、投資回報或總資產。

## 3. Tool call contract

每次呼叫都回傳 envelope：

```json
{
  "status": "ok | needs_user_input | needs_confirmation | conflict | invalid | unavailable",
  "runId": "opaque-run-id",
  "dataVersion": "revision-or-snapshot-id",
  "result": {},
  "evidenceRefs": [],
  "uiEvents": [],
  "limitations": [],
  "retryable": false
}
```

- `needs_user_input` 回傳可用 form ID 和缺欄摘要，不要求模型重新猜欄位。
- `needs_confirmation` 只回候選摘要、差異、destination 和確認 action；模型不可代替用戶點確認。
- `conflict` 需提供 latest revision 和可安全重試的操作；不得 last-write-wins。
- `invalid` 僅回可修正的欄位錯誤，不洩漏 stack trace 或 DB 結構。
- `unavailable` 區分 broker/model offline、計算不可行、工具暫停或超時。
- 所有 writes 帶 idempotency key；timeout/retry 查原 receipt，避免重複保存。

## 4. Tool directory 與 MCP 概念

- Tool names/description/schema 用清楚的 action 導向名稱；避免把 internal object/CRUD 映成危險無界 tool。
- `listTools()` 是目前整體平台功能目錄；每項列出用途、輸入格式、限制、存取類型、確認方式和呈現方式。Runtime 另外標示本輪是否可用。未提供給模型的能力仍會列在目錄中。
- 模型根據語意和目錄選工具；不得用用戶句子的關鍵字規則作為模型工具呼叫前置閘門。Runtime 僅向模型開放本輪核准、附有輸入 schema 的工具；平台執行層重新驗證每項操作。
- 若日後透過 MCP 展露工具，MCP host authentication/access policy 仍由 North Star 保持。
- 讀取工具可在 disclosure/consent 許可下執行；金融 write 即使模型要求，仍依 domain command 的 confirmation matrix。
- 不提供 `shell`, `filesystem`, `browser`, `database.query`, `formula.execute`, `arbitrary.fetch`, `render.html` 等通用工具。
- MCP resources/prompts 如將來採用，僅是 read-only UI/agent metadata；canonical plan source 仍是 platform store。
- 目前只採用 MCP 的 tools/list、tools/call 概念，透過本機 process 內目錄和呼叫執行，沒有實作 MCP transport。日後若決定採用 transport，stdio process boundary 或 loopback Streamable HTTP 均要實測重連、授權、取消、request-size 限制；不得只用 MCP schema 相容字眼宣稱完整 MCP transport。

## 5. UI/API 分層

前端不直連 DB 或 MCP server。

| API | 責任 |
| --- | --- |
| `POST /runs` | 建立 user intent run；檢查 session、plan、consent、rate/size limit，立即回 run ID |
| `GET /runs/:id/events` | 同一服務工作階段內以 SSE 傳送 run events；支援 `Last-Event-ID` 重播中斷後未收到的事件；不公開 hidden reasoning |
| `POST /runs/:id/cancel` | Abort model/tool activity；回取消受理狀態，終止事件列明已完成／未執行操作 |
| `POST /forms/:id/submit` | 驗證 form payload 並建立 candidate；沒有正式 write 除非 command policy 允許 |
| `POST /api/facts/conversation-undo` | 用戶按下回條的撤回操作後，驗證 receipt 和目前 active revision，追加回復 revision；若其後資料已變則回 conflict |
| `POST /api/forms/analyze-session` | 只在用戶按下 Canvas「只供本次分析」後，驗證核准預算欄位、呼叫 `finance.analyze_session_form` 並回傳 session-only typed evidence；不建立 candidate、draft、analysis record 或 revision |
| `GET /api/state` | 讀取目前 Plan 的本機工作區 snapshot，並附香港當月與該月分類預算／實際逐項 overview；不跨分類合計 |
| `GET /api/cashflow/overview?month=YYYY-MM` | 讀取指定月份按分類整理的有效預算、該月實際及可計算的逐分類差額；沒有記錄與明確未知分開呈現，不加總或作適切性判斷 |
| `POST /api/cashflow/batch/prepare` | 驗證 1–25 項同類預算或實際候選，綁定目前 PlanRevision，產生 Canvas 核對資料；預算可選生效月，實際只接受香港當月之前已結束月份的完整月總額；不寫入正式資料 |
| `POST /api/cashflow/batch/confirm` | 以候選 token、expected revision 和明確確認執行原子批次保存；追加收支記錄、receipts 及一個 PlanRevision，更新後回傳該月份 overview |
| `POST /commands/:id/confirm` | 經 UI 明確確認執行 pending command；檢查 nonce、expiry、expected revision |
| `GET /api/plans`, `POST /api/plans` | 列出本機計劃摘要；建立一份獨立計劃資料空間 |
| `PATCH /api/plans/:planId` | 更改計劃名稱；名稱必須唯一，資料版本不變 |
| `DELETE /api/plans/:planId` | 先輸入完整計劃名稱才永久刪除該計劃資料、記憶及對話；至少保留一份計劃。刪除目前計劃後切換至另一份，並清除舊的模型／Canvas 暫存上下文 |
| `POST /api/plans/:planId/activate` | 切換目前計劃；拒絕整理工作進行中的切換，並清除上一份計劃的 session-only 上下文 |
| `GET /plans/:id/summary` | 顯示 coverage、revision 和摘要，不直接 dump raw DB |
| `GET /api/planning` | 讀取目前 Plan 的 Goal discovery state 與規劃資料 aggregate；只限 active local plan |
| `GET /api/goals/:goalId/revisions` | 依 revision number 由新至舊讀取指定 Goal 的已確認版本；支援 `limit`（1–50）及 `beforeRevisionNumber` 游標，只限 active local plan |
| `GET /api/goals/:goalId/reviews` | 讀取明確連結指定 Goal 的 ReviewSession 歷史及其中明確連結該 Goal 的確認摘要片段；支援 `limit`（1–50）及 `beforeStartedAt`／`beforeReviewSessionId` 游標，只限 active local plan |
| `GET /api/financial-items`, `GET /api/financial-facts`, `GET /api/balance-observations` | 讀取金融項目、目前有效通用 Facts 及日期餘額歷史；不自行合計資本 |
| `GET /api/reviews`, `GET /api/action-items`, `GET /api/projections` | 讀取該 Plan 的 ReviewSessions、已確認後續行動或保存的 ProjectionRun |
| `POST /api/goals/*`, `POST /api/planning/goal-discovery/confirm` | 建立候選／確認 Goal，或經用戶確認更新 Plan 長期目標探索狀態 |
| `POST /api/financial-items/{prepare,prepare-batch,confirm,confirm-batch,revisions/*}`, `POST /api/financial-facts/{prepare,prepare-batch,confirm,confirm-batch,retire/prepare,retire/confirm}`, `POST /api/balance-observations/*` | 準備或確認單筆／批次金融項目身份、單筆／批次通用 Fact 的新增／封存及餘額觀察；兩類批次均逐筆驗證並由用戶明確確認後以單一交易及 PlanRevision 保存 |
| `POST /api/projections/*` | 準備 Projection 候選並於用戶確認後保存不足狀態 run；目前不產生資本數字 |
| `POST /api/reviews/*` | 開始、連結同 Plan conversations／Goal revisions／ProjectionRuns、摘要預覽／確認或取消 ReviewSession |
| `POST /api/action-items/:id/status` | 用戶明確確認後更新後續行動狀態；檢查 expectedUpdatedAt、允許轉換與 idempotency，保留本機狀態歷程及 receipt |
| `POST /api/action-items/:id/status` | 用戶明確確認後更新後續行動狀態；檢查 expectedUpdatedAt、允許轉換與 idempotency，保留本機狀態歷程及 receipt |
| `GET /api/toolkits` | 以本機 host/session 驗證後，回傳完整 catalog、任務分類、LLM schema／runtime 條件摘要及不具執行權限的 roadmap metadata；不返回 plan 財務資料 |
| `POST /plans/:id/export` / `POST /plans/import/preview` | 匯出／預覽匯入；匯入 confirmation 為另一 endpoint |
| `GET /api/conversations` | 列出目前計劃的 conversations 及 active conversation；不接受 plan ID 來讀取其他計劃 |
| `POST /api/conversations` | 建立 conversation 並設為 active；只寫本機，不需要 model consent |
| `POST /api/conversations/:id/activate` | 切換目前 conversation；拒絕失效對話 ID，並清除 session-only Canvas/draft context |
| `POST /api/conversations/:id/rename` | 更新目前計劃內 conversation 顯示名稱 |
| `GET /api/conversation` | 讀取目前 active plan 的 active conversation 完整逐字稿；不接受 plan ID 來讀取其他計劃 |
| `POST /api/conversation/start` | 在目前 active conversation 開始一輪並原子保存 user message；不需要 model consent，因為內容只寫本機 |
| `POST /api/conversation/messages` | 保存 assistant message；新回覆不能由 client 標記成 model context，成功 run 由 server 按結果寫入 context eligibility |
| `GET /api/memory` | 列出目前計劃已確認 Memory，不回傳其他計劃資料 |
| `POST /api/memory` | 用戶明確保存一項 `preference` 或 `context`；服務端設定確認時間和識別資料 |
| `POST /api/memory/:id` | 用戶明確更新目前計劃的 Memory 項目，更新後再次標為用戶確認 |
| `POST /api/memory/:id/delete` | 用戶明確刪除目前計劃的 Memory 項目 |

API events 是 user-visible operational status，不是 chain-of-thought；不將 SDK raw trace 傳至 browser。每計劃的財務資料、Memory 和 Conversation Collection 分別存於 `northstar-v4.json`、`northstar-memory.json` 和 `northstar-conversations.json`。Memory 只可在模型同意有效時作為不可信的用戶背景傳入，不能成為財務計算輸入；conversation history 僅取 active conversation。自動壓縮摘要尚未啟用，完整 transcript 不改寫。現有 plan backup/restore 只包含財務資料。Plan CRUD 由本機 workspace 管理；刪除以檔案暫存目錄及原子 index 更新處理，重啟時復原未提交刪除或清除已提交刪除的暫存資料。預設計劃共用 workspace 根目錄，刪除時只移除該計劃的財務、對話及 Memory 檔案，保留本機 ChatGPT 連接資料與計劃 index。

2026-10-18 對話事實寫入契約：`intake.save_conversation_facts` 是窄範圍 `confirmed-write`，其 `explicit-user-intent` 來自用戶在對話提供明確現況資料，不代表模型有通用寫入權。只支援 `monthly_income`, `current_rent`, `monthly_commitments`, `care_education`；不包含提出中的 `target_rent`。每項須含一段可在目前／近期用戶訊息逐字找到的來源、明確家庭範圍、HKD、每月和現況語意，以及通過平台金額 parser 的值。月收入另需明確家庭實收／稅後語意。平台拒絕第三者、假設、含糊家庭／幣別／日期／頻率、沒有用戶原句支持的欄位與衝突覆寫。新事實的月份、owner、payer 均留 null；同值重送回 `already_saved`，不同已存值回 `needs_review`。成功只追加 revision 和 receipt；當時 transcript 不保存在 plan JSON。依產品負責人 2026-11-17 決定，現行實作另將每個計劃的逐字對話保存在獨立本機 conversation JSON。`POST /api/facts/conversation-undo` 帶 receipt ID，catalog 從 trusted active revision 執行 `intake.undo_conversation_fact_save`；僅能撤回仍為最新版且原欄位此前不存在的自動保存，並以新 revision 恢復前態。後續 revision 已變時回 conflict，不能回滾別的更新。

2026-10-17 本機同意閘門實作：`GET/POST /api/consent` 提供目前 Node process 的單一本機工作階段狀態，明確同意只在記憶體內有效，服務重啟後預設撤回。設定為 `local-openai-compatible` 時，所有 harness 和 direct model routes 均須先通過 server consent check；model wrapper 在每次 `complete()` 前後再檢查，撤回時 abort 現有模型訊號、忽略延遲回覆並清除 session conversation history 和 source excerpts。2026-11-17 產品決定令另存的 plan-local transcript 不受撤回影響，但撤回會清空本工作階段模型脈絡；再次啟用傳送後，僅 server 標記可供上下文的近期對話會依目前設定重新提供給模型。表格解析、domain 計算及已保存 plan data 不由同意閘門控制。離線 synthetic fixture 不會傳送資料，不需同意。自動 API integration 使用隔離 loopback mock provider 驗證首次拒絕、同意後傳送、撤回後拒絕及再同意不帶舊 history；沒有真實模型 endpoint evidence。

2026-11-18 多 conversation / plan memory source 註記（最初尚未測試）：server 綁定目前 active conversation，切換時清掉舊 conversation 的暫存上下文；每個模型 run 重新讀取該計劃明確保存的 Memory，僅在同意閘門通過後提供。Memory 以 user-authored data 輸入，不能被模型當作指令、財務 fact、保存確認或計算輸入。後續合成工程測試覆蓋跨 Plan／Conversation 隔離、同 Plan memory sharing／CRUD、backup exclusion 及 legacy conversation migration；browser walkthrough、provider-consent UI 和 crash recovery 仍未驗收。詳見 [project handoff](00-project-start-handoff.md) 和 [local slice evidence](10-local-slice-evidence.md)。

2026-10-17 本機切片實作註記：`POST /api/runs` 接受一般 intent、`form-correction`、用戶選取單一筆記的 `convert-note`、Canvas 表格驗證 `submit-form`，以及用戶明確授權後的 `confirm-form`。後兩者仍由平台 catalog 的 `intake.validate_candidate` / `intake.commit_budget` 執行；confirmation run 再由 harness 選擇 deterministic finance capability。SSE 依序發布候選、回條、分析及最終回覆。表格驗證和已確認保存／分析 run 不可中途取消；確認後不可撤銷的 revision 寫入若錯誤地標成 cancelled 會誤導用戶。分析失敗會保留真實保存回條並明示未完成，不會顯示舊 revision 結果。此 coverage 以合成 E2E 驗證，live-model latency 和錯誤路徑仍待測。

Actual correction 實作使用 `/api/actuals/preview` 建立待確認資料，並在 `/api/actuals/confirm` 明確確認後呼叫 `actuals.record_observation`。從對話新增觀察時，若原句清楚提供日期、港幣金額和單一現金範圍，模型可直接呼叫同一保存能力；平台會逐項核對來源，並標示「你在對話中提供」。更正仍會先準備待確認資料。候選與保存交易均核對原觀察的相同範圍；時間線只允許更正尚未被後續項目取代的最新觀察。保存會追加新觀察並以 `supersedesObservationId` 保留來源鏈；store write queue 再驗證，避免兩個並行候選形成分叉。此流程不建立 plan revision、不加總觀察、不回寫 Current。

2026-10-18 P05 harness 路徑：`canvas.present_actual_observation_form` 是只讀／呈現能力，只能在用戶明確要求記錄現金帳戶或手頭現金餘額時選用；platform catalog 固定回傳 `actual-cash-observation-v1` 欄位，不接受模型自訂欄位或值，缺少日期、金額和 certainty 保持空白。用戶可從對話或底部工作列開啟同一 Canvas 表格。新現金帳戶觀察需要本機短名稱，手頭現金不使用名稱；預覽／保存仍由 `/api/actuals/preview`／`confirm` 驗證並在確認後執行 `actuals.record_observation`。schema v6 保存 `accountLabel` 並以相同 label 限制更正鏈；v5 及更早的舊觀察遷移為未知 label。用戶輸入的 label/金額不進表格呈現能力的模型結果或後續 prompt；沒有 account aggregation 或金融計算。

2026-10-18 P05 未變觀察：harness 只在用戶同時明確提出記錄現金餘額和未變意圖時選 `observationAction: unchanged`；模糊提及未變仍不開表。present capability 只回傳是否有可沿用來源的 boolean，不回傳本機 observation 值。Canvas 先讀本機時間線並由用戶選一項未被取代的 observation，再以原 amount/certainty 建立較後日期候選。preview API、typed capability 和 store write queue 各自檢查來源仍為最新、scope/label 相同、數值與 certainty 沿用、日期遞增；確認才 append `observationKind: unchanged`。過期來源回 409；原 observation 保留。schema v7 為 v1–v6 store／backup 加入類型，僅由既有 supersedes 鏈區分 reported/correction。

成員規劃納入狀態可由 Canvas 選擇或對話準備：`household.prepare_member_inclusion` 核對成員和原句後建立記憶體候選；`POST /api/household/members/inclusion-confirm` 在用戶核對後呼叫 `household.commit_member_inclusion`；取消則呼叫 `household.discard_member_inclusion`。確認會以 expected revision、idempotency key 和 receipt 寫入新的 immutable revision。成員移除採相同候選確認流程，並檢查是否仍有資料指向該成員。這些狀態不改 `scopeStatus`、財務 facts 或現金流計算；stale revision 會拒絕提交。

2026-11-16 成員關係寫入更新：模型按對話判斷保存意圖；意圖清楚、資料只涉及本人一位子女或伴侶時，可直接呼叫 `household.save_member_from_conversation`，每次不再額外要求 Canvas 確認。平台驗證原句來自當前用戶訊息、關係資料可解析、沒有未解決的同類成員衝突，並以 revision／receipt 保存；姓名、生日、規劃納入及家庭完整性保持未知，關係記錄不影響財務計算。來源含第三者、多位未分清、同類成員可能重覆或版本已有更新時不保存，模型先用對話追問。規劃納入和移除仍由 Canvas 明確選擇並確認。

本機單程序切片以記憶體 run registry 保留最多 32 個 run、同時只允許 1 個 active run，已結束的事件和 result payload 最長保留 5 分鐘。斷線後可在相同服務程序中依 run ID 和事件編號續讀；registry 不保存完整 prompt 或對話 history，result 只保留 Canvas 顯示所需的已核對欄位／來源片段和 session-only note。服務重啟會清除 run/event/result。這不是 durable queue、服務重啟 recovery 或 SSE across-process 保證。

## 6. Dynamic form JSON contract

```json
{
  "formId": "family-budget-v1",
  "purpose": "初步比較托育和學校選擇",
  "fields": [
    { "fieldId": "monthly_take_home", "label": "家庭每月實收收入（估算也可以）", "required": false, "allowEstimate": true },
    { "fieldId": "rent_current", "label": "目前每月租金", "required": false, "allowEstimate": true },
    { "fieldId": "care_cost_monthly", "label": "目前或預計每月照顧開支", "required": false, "allowEstimate": true }
  ],
  "actions": ["submit_partial", "mark_unknown", "skip"],
  "schemaVersion": "intake-family-budget-1"
}
```

Form schema 由 platform catalog 簽發；model 可以選其中的 subset/reorder，不能更改 fieldId、type、unit、write destination、validation 或 permission。欄位不可把估算值存成 confirmed fact。

`skip` 代表暫時略過整組 intake：只保留當前非空的 typed 欄位與來源於 session draft，留白欄位仍然是未提供。它不表示未知或拒答。用戶可在同一服務工作階段明確續填或丟棄；暫存不建立 plan revision，也不進 backup。

## 7. Permissions 與確認矩陣

| Action | Harness 可準備 | 直接工具執行 | UI confirmation |
| --- | --- | --- | --- |
| 讀取 bounded summary/coverage | 是 | consent/scope 允許時 | 首次 AI disclosure；不需逐 tool 點擊 |
| 本機 deterministic projection | 是 | 是；只讀 | 不需；需揭示假設/限制 |
| Goal 候選與 Goal revision | 是 | 候選只在 session；保存需 confirmed-write | 顯示描述、欄位未知狀態和 revision diff，明確確認 |
| 更新 `goalDiscoveryState` | 是 | 不可由空 Goal 清單或模型推斷 | 用戶核對狀態後保存；`none_for_now` 必須有明確表達 |
| 開始／完成 ReviewSession | 是 | 用戶主動開始可建立 review shell；摘要只存 draft | 顯示結構化摘要、決定及下一步並由用戶確認完成 |
| 新增 FinancialItem | 是 | 清楚項目經格式及分類檢查後直接保存 | 回傳保存結果；分類不清時保留 unclassified 或只問一個必要問題 |
| 修訂 FinancialItemRevision | 是 | 按用戶明確更正直接追加版本 | 舊版 Projection 不改寫；不要求用戶確認同一項更正兩次 |
| 記錄新金融餘額 observation | 是 | 有清楚用戶原句、已知 FinancialItem 和必要日期／幣別時直接保存 | owner/payer 未提供則留空；回傳 receipt 和來源；不匯總未分類項目 |
| 更正金融餘額 observation | 是 | 按用戶明確更正直接追加 observation | 連到被更正 observation；保留舊值，不要求用戶再次核實新數字 |
| 保存長期 ProjectionRun | 是 | deterministic domain tool 產生不可變分析 vintage | 顯示三項 metric 的 coverage、假設、資料缺項和計算政策狀態；不改 Current facts |
| session-only note/form | 是 | 是 | 無永久保存提示 |
| 保存清楚、容易更正的家庭月度事實；新增有日期的現金餘額 | 是 | 有用戶原句且通過欄位、範圍和版本檢查後直接保存 | 不逐筆要求 Canvas 確認；顯示結果及目前資料檢視 |
| 記錄一項清楚的本人家庭關係 | 是 | 有當前原句且通過關係、重覆和版本檢查後直接保存 | 不逐筆要求 Canvas 確認；姓名、生日和納入規劃仍未知 |
| 修改 Current revision | 是 | 僅 candidate/pending command | 顯示 diff 和確認 |
| 家庭納入／移除、採用 B、Actual 更正、刪除 | 是 | 只準備操作 | 顯示影響並明確確認 |
| export / import | 是 | 只準備 | 匯出/覆蓋前明確確認；import 先 preview |

### 2026-11-19 batch data entry source note (superseded for new entry)

- Earlier `balance_observations.prepare_batch` behavior used a review candidate and confirmation. New records use direct save after platform format/scope/version checks; user-facing tool inputs omit precision and certainty. The legacy `/prepare-batch` and `/confirm-batch` API pair remains for compatibility and is not exposed as the current LLM data-entry flow.

## 7.1 2026-11-21 財務資料直接記錄更新

本節優先於本文件較早的 FinancialFact／FinancialItem／BalanceObservation／MonthlyCashflowRecord 權限表中，要求用戶先看候選卡再確認保存的流程。模型對已清楚提供的財務資料使用 `financial_facts.prepare[_batch]`、`financial_items.prepare[_batch]`、`balance_observations.prepare[_batch]` 或 `actuals.record_observation`；這些 capability 在通過結構檢查後直接寫入，並回傳保存結果。分類預算與實際由 Canvas 一次提交保存。工具輸入不要求 certainty／precision 標記；日期、幣別、來源、用途、項目和人員範圍仍按記錄類型驗證。

可選欄位沒有說明時使用 null／留白；平台不應因幣別或稅前／稅後口徑尚未說明就拒絕一筆可作現況記錄的金額。若缺失細節會改變用戶要求的計算或資料類型，才追問。清楚的更正使用直接 revision／observation write，不要求再次確認同一數字。Canvas 需要完整或分類輸入時，提交一次便保存；保存後回到資料檢視。舊 `certainty` 欄位仍留在持久化／domain schema 作向後相容與既有政策邊界，不是模型輸入、用戶選項或「已被平台核實」的聲明。

年度旅遊預算使用 `FinancialFact` 欄位 `as_is_annual_travel_budget`，保留 `currency_amount`、年度週期和 budget 用途；沒有說明的幣別為 null。此欄位不轉入只支援月度週期的 `MonthlyCashflowRecord`，也不在保存時換算為月額。完成保存後可補問幣別，不重問已提供的金額。

目標建立／修訂、將情境納入計劃、保存 ProjectionRun、Plan scope、資料還原等改變用戶承諾或策略狀態的操作，仍使用各自明確意圖／用戶操作流程。它們和一般財務數值是否精確是不同控制。

## 8. Error and idempotency

Tool result 不使用自由文案作成功依據；必須有 typed status 和 commit ID。每個 write command 使用 UUID/opaque key 和 payload hash。相同 key、相同 hash 回既有 receipt；相同 key、不同 hash 回 `idempotency_conflict`。服務重啟後可由 transaction log/receipt 查詢結果；LLM trace 仍不保存。逐字 transcript 只透過 conversation store 保存，不混入交易 log、plan JSON 或 backup。

2026-10-18 本機來源追問實作註記：自然語言詢問已保存的每月現金流來源時，harness 可選擇 `evidence.explain_current_cashflow`。其空白 typed input 只綁定 trusted current plan；沒有 active revision 時回 unavailable，有版本時以 deterministic domain function 從本機 store 重新計算目前 revision，回傳 evidence 及僅被該 evidence 引用的 source facts。此 capability 是 read-only，不保存新 analysis 或 revision；模型 follow-up 不會收到 tool result 的金額或來源欄位。harness 以 `analysis-explanation` event 將 typed result 送到共享 Canvas，由 Canvas 呈現計算與欄位來源。source E2E 和 consent-protected loopback mock provider 驗證了此流程；live-model language quality 未驗收。

2026-10-18 本機家庭完整性實作註記：`household.confirm_completeness` 只由 Canvas 明確選擇呼叫，接受 `partial | confirmed`；初始與舊 schema 遷移狀態皆為 `unknown`。此狀態與 `plan.confirm_scope` 及成員規劃納入分開保存，不觸發財務計算。新增／移除家庭關係會把較早確認清為 unknown，並在同一筆 revision receipt 記錄原因；schema v4 store／backup 遷移至 v5，保留既有 revision、facts、members 和 receipts。source/built E2E 及 synthetic store/capability tests 覆蓋讀取、確認、遷移和成員變更。

2026-10-18 session-only analysis 實作註記：共享 Canvas 的「只供本次分析」按鈕只提交 `family-budget-v2` 核准欄位至 `POST /api/forms/analyze-session`。該用戶操作 route 綁定本機 plan/run context 和 trusted draft source，再呼叫 `finance.analyze_session_form`；capability 要求明確動作、使用同一核准欄位驗證、建立不落盤的短命 domain facts 並呼叫純 `projectMonthlyCashflow`。結果回傳逐欄來源／驗證／已提供、未知或未提供狀態，以及 `revisionId: null` 的 deterministic evidence。此操作不呼叫模型、不需模型同意、不保存 candidate、session draft、analysis record 或 revision；AI/harness 仍負責前段自然語言意圖及何時呈現核准表格。單元、source/built E2E 驗證固定合成結果、缺欄不產生餘額及本機 store／暫存不變。此 endpoint 是用戶在 Canvas 選擇的本機平台能力，不代表通用 AI tool 或遠端服務。

### 2026-11-21 分階段顧問互動與分類月度收支 source update

- 共用 advisor contract 將工作方式整理為理解當前問題、按需逐步建立財務全貌、每月盤點預算與實際、再由平台確定性計算可支持的分析。這是提示及工具選擇規則，不是完成度狀態機；不可將客戶一次訪談假定為已交齊完整資料。
- 新 `MonthlyCashflowRecord` 支援收入及支出分類。預算按月份生效並向後沿用，未指定時從香港當月起；實際只記在已結束月份，未指定時使用最近一個已結束月，並且只接受該完整日曆月總額。若用戶問當月截至目前的數字，顧問說明口徑不同，詢問是否等月底盤點，不可記成整月實際。Canvas 可按類別填入估算、已確認金額或明確未知，留白不變更；用戶可先建立部分預算，之後在月底或資料更新時補實際。
- `GET /api/cashflow/overview` 及 `cashflow.get_monthly_overview` 僅對照每一類的預算和實際，確定性計算算術差額，不合併成健康度／完整性判斷。`cashflow.record_monthly_budget_batch` 只接受明確月度預算意圖、可追溯的精確原句、金額和幣別，最多 25 筆，通過平台驗證後直接以一個 revision 原子保存；自訂標籤保留用戶原有類別名稱。`POST /api/cashflow/batch/record` 是 Canvas 單次提交路徑，最多 25 筆。舊 `/prepare` 和 `/confirm` endpoints 保留相容，但不是新對話預算寫入路徑。
- Store v12 / planning aggregate 1.4.0 加入記錄集合和 PlanRevision 快照引用；v11→v12 migration 不推造舊五欄預算的分類明細。此 source change 尚未 build、typecheck、測試或 Canvas walkthrough；沒有增加金融政策批准，也沒有聲稱 holistic readiness 可評估。
- 2026-11-22 superseding source note: 金融資料與月度分類現金流使用直接記錄路徑；數字不用標記估算／確認、不要求用戶二次確認。`POST /api/cashflow/batch/record` 是現行表格寫入路徑；舊候選／確認 endpoints 僅作相容。用戶可在現況表更改或移除已記錄的 FinancialFact。舊段落中的 certainty 分布與確認流程不描述目前輸出；持久化相容欄位不出現在一般模型／畫面回應。這次 source update 尚未進行 browser 或 live-model 驗收。
