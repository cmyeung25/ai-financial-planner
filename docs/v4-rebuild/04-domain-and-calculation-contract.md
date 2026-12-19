# V4 Domain 與金融計算契約

- 狀態：現行 Plan／Goal／ReviewSession／財務資料／Projection 資料契約由本文件及 JSON Schema 定義；2026-11-21 決定用戶提供的財務數據不設通用信心等級。2026-11-22 source update 已從模型輸入、財務資料畫面、coverage 與一般分析回應移除信心標籤；持久化 schema 保留舊 certainty 欄作相容。舊計算政策是輸入證據與 golden reference，不是新公式批准。Runtime 和金融公式仍未因此視為完成。
- 核心要求：可重現、明確 version、domain-only、無 UI/model/database/network side effects。

## 1. Domain package 分層

```text
financial-domain/
  household/       成員關係、規劃範圍及 scope completeness
  facts/           來源、用途、有效期、原始精度及資料缺漏
  plan/            Snapshot、Current revision、series/templates、commands
  projection/      canonical monthly events、balances、coverage
  scenario/        fixed A、typed B changes、comparisons、review/adopt
  actuals/         dated observations、account scope、corrections
  evidence/        numeric claim binding、source links、calculation identity
  validation/      schema/domain/business constraints
```

每個 package 避免 import React、AI framework、HTTP、SQLite/IndexedDB。Persistence adapter 只負責儲存 domain-valid aggregate。Agent-facing tool result 只包裝 domain result，不複寫公式。

## 2. 核心資料物件（domain contract v1；planning aggregate 1.4.0）

### Plan

`Plan { planId, displayName?, currency, createdAt, activeRevisionId, revisionNumber, scopeStatus, householdCompleteness, goalDiscoveryState, goalDiscoveryStateUpdatedAt: timestamp | null, schemaVersion, calcPolicyId }`

- `scopeStatus` 和 `householdCompleteness` 使用 `unknown | partial | confirmed`；確認家庭範圍不代表所有資產／收支完整。
- 用戶可見的 `goalDiscoveryState` 使用 `not_discussed | exploring | none_for_now | goal_led`。新 Plan 預設 `not_discussed`；空 Goal 清單不表示用戶已表明沒有目標；只有明確確認後才可保存 `none_for_now`。確認首個 Goal 時轉為 `goal_led`。完成或放棄所有 Goal 不會自動改變此狀態；用戶可在之後檢視中明確設定 `none_for_now`。技術值 `unrecorded` 只供舊資料遷移，UI 不呈現為用戶選項。
- Domain validation 要求 `goal_led` 至少有一個已保存 Goal；`none_for_now` 不能與 active Goal 並存；`not_discussed` 不得已有保存 Goal；`exploring` 可與既有 Goals 並存。遷移用的 `unrecorded` 只能留在舊 revision 上，首次用戶確認後寫入四個可見狀態之一。
- Goal 探索狀態屬於 Plan 的長期上下文；本次焦點留在 `ReviewSession`，不因一次對話自動改變長期狀態。
- `displayName` 可缺省；貨幣使用 ISO 4217 code。金額以貨幣最小單位的整數字串保存，計算不得使用浮點數累加。
- 現行 financial local store 為 v13，保存 `planId`、`currency`、scope、revision pointer、建立時間及 `goalDiscoveryState`／更新時間。Plan `displayName` 由 `northstar-plan-workspace-1` index 保存，`planWorkspace.listPlans()` 及 `/api/state` adapter 提供給產品層；名稱不複製到財務 aggregate。Store v13 新增 `pendingMonthlyCashflowCaptures`，舊資料遷移時初始化為空集合，不改寫既有預算／實際。新 Plan 的 Goal 狀態時間為建立時間；舊資料因沒有用戶確認時間，遷移狀態仍可為 `unrecorded`／null。Local store aggregate 與 canonical domain `Plan` 是不同層的資料形狀，不應視為欄位完全相同。
- 本機 owner/plan context 由 backend 可信 session 解析，不由模型或 tool argument 指定。

### Goal / GoalRevision

`Goal { goalId, planId, currentRevisionId, createdAt, updatedAt }`

`GoalRevision { goalRevisionId, goalId, revisionNumber, previousGoalRevisionId?, description, category?, status, priority?, targetPeriod?, financialTarget?, relatedPersonIds[], dependsOnGoalIds[], sourceConversationIds[], confirmedAt }`

- 每份 Plan 容許 0..N 個 Goal。`Goal` 只代表用戶確認保存的方向；模型整理中的候選保持 session-only，未確認內容不得成為正式 Goal 或 Projection 輸入。
- `description` 是唯一必填的規劃內容。類別、優先程度、時間、金額、家庭成員和目標依賴可逐步補充；未提供即未知，不自動補零、日期、優先級或關係。
- `category` 初始受控值：`housing | education | retirement | career | caregiving | emergency_reserve | debt_reduction | other | unclassified`，ID 和用戶可理解名稱以 [financial-planning-taxonomy.mjs](../../src/domain/financial-planning-taxonomy.mjs) 為 canonical registry；不能分類時用 `unclassified`，不能由模型自行創造類別。Goal status／priority、Review kind／status 和 Projection metric ID 也由同一 registry 提供，避免 model tool、capability 和 domain validator 各自維護不同選項。
- `status` 為 `active | paused | completed | abandoned`；狀態或內容變更均追加 `GoalRevision`，不得覆寫被舊 Projection 引用的版本。`exploring` 只屬於 `goalDiscoveryState`，不屬於已確認 Goal。
- 首個 Goal 確認、`goalDiscoveryState` 轉成 `goal_led` 及對應 PlanRevision 在同一 transaction 成功提交；Goal 後續改版另追加 GoalRevision。
- `priority` 可為 `essential | important | flexible | unset`，只由用戶確認；`targetPeriod` 保存日期範圍和精確度；`financialTarget` 需要明確 measure、金額及幣別，可選目標日期／頻率／資本指標。不同 Goal 類型的專業計算需求另由批准的領域政策定義。
- `relatedPersonIds`、`dependsOnGoalIds` 只有在用戶明確提供／確認時保存。v1 不支援 Goal 階層，也不推定目標間先後或互斥；用戶確認的依賴關係只表達指定前置方向，當前 Goal 依賴圖必須無循環，避免互相等待的關係被誤當成可排序計劃。
- Projected output 綁定 `goalId + goalRevisionId`，因此 Goal 修改不會改寫舊結果。

### ReviewSession

`ReviewSession { reviewSessionId, planId, kind, status, startedAt, completedAt?, focus?, startRevisionId, endRevisionId?, goalRevisionRefs[], conversationIds[], projectionRunIds[], summary? }`

- `kind` 為 `initial_planning | periodic_review | life_event | goal_review | data_update`；`status` 為 `open | completed | cancelled`。定期檢視由用戶主動開始，不要求固定頻率或通知。
- 一次 ReviewSession 可連結零至多個 Goal 和一段或以上同 Plan 對話。開始時至少連結當前對話並記錄財務 revision；結束時記錄最新 revision。一般對話可以沒有 ReviewSession。
- 用戶在已連結對話中確認新增或修訂 Goal 時，如果該對話只屬於一個開啟中的 ReviewSession，保存交易會一併連結該次 GoalRevision；若沒有或有多個符合的 ReviewSession，維持未連結，需按明確脈絡另行連結。
- 用戶在已連結對話中準備並確認保存 ProjectionRun 時，如果該對話只屬於一個開啟中的 ReviewSession，保存交易會一併連結該 ProjectionRun；沒有或有多個符合 session 時不猜，仍可用 `reviews.link_context` 明確連結已保存 run。
- `focus` 是本次檢視的暫時焦點，不自動改寫 Goal 或 Plan Memory。
- `goalDiscoveryState` 變更須用戶確認並追加 PlanRevision；ReviewSession 記錄開始／結束狀態和起迄財務 revision，讓規劃方向可跨回訪還原。
- `reviews.compare_plan_data` 可用已完成 ReviewSession 的 `endRevisionId` 作明確起點，與目前 active PlanRevision 比較。結果列出 Plan 欄位、legacy budget fields、家庭範圍、pinned generic FinancialFacts，以及由 PlanRevision 固定的 FinancialItem revisions、eligible latest BalanceObservations 和月度分類收支記錄；只提供 before／after 記錄，不計算差額或總額。`reviews.compare_progress` 另比較基準 ReviewSession 明確連結的 Goal revisions，以及其完成時間前後可還原的 ActionItem 狀態歷程；沒有連結至基準檢視的 Goal 列為 `outsideBaseline`，不得把它說成沒有變化。同時間戳無法判定先後時列為 `boundaryUncertain`。ActionItem 變更按 immutable `createdAt`／ID 有界分頁，避免長期回訪產生無界回應；新 Goal 只回報數量，具體資料須另讀 Goal 清單。ProjectionRun 仍使用各自版本／歷史工具。輸出結構見 [review-progress-comparison.schema.json](schemas/review-progress-comparison.schema.json)。Store v12 的新 revisions 即使沒有相應記錄也保存空陣列；遷移的舊 revisions 保存 `null`，代表歷史快照不可還原。任一比較端的財務記錄快照 unavailable 時，該部分不作比較，且沒有其他已知變更不等於「沒有變更」。這些都是記錄比較，不代表資料 freshness、實際行動進度、財務表現、健康度或可行性。
- `summary` 只在用戶核對並確認後保存，包含簡要結論、已確認決定、後續步驟，以及檢視的 Fact、BalanceObservation 和 Projection assumption IDs。結束後的摘要視為檢視證據；更正以後續 ReviewSession 記錄，不改寫已完成檢視。
- ReviewSession 保存對話 ID 及結構化摘要，不複製逐字稿或自由形式的 session note。ReviewSession 可在未連結 Goal 的情況完成。

### ActionItem（後續行動）

`ActionItem { actionItemId, planId, reviewSessionId, text, goalIds[], dueDate?, status, createdAt, updatedAt, completedAt?, statusHistory[] }`

- ActionItem 只由用戶在 Canvas 核對並確認 ReviewSummary 時，從其中的 `nextSteps` 建立。Advisor suggestions 不會成為 ActionItem；沒有接受的下一步時保存空清單。
- `reviews.prepare_summary` 可選擇以 `nextStepGoalIds` 按 `nextSteps` 索引提供目標連結。只有用戶明確把該項已接受行動連到某個 Goal，且該 Goal 已連結至本次 ReviewSession 時，才可保存其 ID；未提供或含糊時保存空陣列。不得從文字推定目標連結、期限、負責人或進度。`dueDate` 目前保持 `null`。
- `status` 為 `open | in_progress | completed | deferred | cancelled`。狀態改動須由用戶確認，使用 `expectedUpdatedAt` 防止覆蓋，並將每次狀態和時間追加至 `statusHistory`。取消後不可重開；已完成可在用戶確認後重開。回訪比較以 `ReviewSession.completedAt` 還原當刻的最新保存狀態；同一時間戳發生的狀態事件無法判定先後，列為 boundary uncertain。
- 確認摘要時同一 transaction 建立 ActionItems 並將 IDs 寫入 ReviewSummary。回訪可查閱行動狀態。ActionItem 不是 Goal milestone、財務資料或 Projection 輸入。
- Store v9 → v10 migration 將過往已確認摘要的 nextSteps 轉成未開始 ActionItems，保留文字、來源 ReviewSession 和原確認時間；不建立期限、Goal 關聯或完成狀態。既有沒有明確目標連結的 ActionItem 繼續保存空 `goalIds`。

### FinancialItem / Fact / BalanceObservation

#### 產品決定：不用通用信心等級描述用戶提供的財務數據（2026-11-21）

- 用戶提供一個財務數字後，平台記錄的是「用戶在某個來源／時間提供的資料」，不是平台已獨立核實的客觀真相。用戶不需要為每個數字選「已確認／估算」，LLM 也不替用戶的可信度打分。
- 保留會影響理解、追溯及計算的語義：來源、適用時間／日期、幣別、範圍，以及資料用途（例如目前實際、計劃預算、情境假設）。情境假設是另一種資料用途，不是較低的信心等級。
- 若原話明確是「約／大概」，在來源中保留這個限定；只有在具體計算確實需要時，才用精度欄位表達其數值精度，不把它包裝成用戶對資料的信心評分。
- 未提供的資料保持未記錄，不造零值或 unknown 財務 Fact。若「不知道／拒答」會影響本輪追問，可留在對話／檢視脈絡，不因此偽造一筆財務數字。`confirmed` 只用在需要用戶明確同意的操作或決定，不作為平台對數字真偽的背書。
- 持久化的舊 `Fact`、`BalanceObservation` 和月度現金流 schema 仍有 `certainty` 欄位，供舊資料相容及內部計算結構使用；新模型輸入、財務資料畫面、coverage 結果和一般保存回條不再要求或輸出這個欄位，也不以它阻擋資料保存或 coverage。未記錄狀態由沒有相應記錄表示；用途、來源、期間和必要的結構欄位各自保留。

`FinancialItem { financialItemId, planId, currentRevisionId, createdAt }`

`FinancialItemRevision { financialItemRevisionId, financialItemId, revisionNumber, previousFinancialItemRevisionId?, kind, category, label, currency?, liquidityClass, investabilityClass, encumbranceStatus, securedByFinancialItemId?, status, confirmedAt }`

`Fact { factId, subjectId?, financialItemId?, fieldId, value, unit, currency?, cadence?, source, sourceRef?, certainty, temporalBasis, validFrom?, validTo?, ownerId?, payerId?, status, reviewedAt? }`

`BalanceObservation { observationId, planId, financialItemId, financialItemRevisionId, amountMinor, currency, asOfDate, recordedAt, precision, certainty, source, sourceRef?, ownerId?, payerId?, observationKind, supersedesObservationId? }`

- `FinancialItem` 提供穩定身份；`FinancialItemRevision` 保存可修正的類別、名稱、幣別、流動性／投資性／抵押分類及狀態。`kind` 為 `asset | liability | income | expense`。每次修改分類或身份描述追加 item revision，舊 revision 不覆寫。
- `category` 必須符合 `kind` 對應的 canonical taxonomy，欄位定義見 [financial-planning-taxonomy.mjs](../../src/domain/financial-planning-taxonomy.mjs)：asset 使用 cash／deposit／investment／property／pension；liability 使用 mortgage／loan／credit_card；income 使用 salary／business／rental／interest／investment／benefit；expense 使用 housing／daily_essentials／transport／household／childcare／education／care／living／travel／debt_repayment／healthcare／subscriptions／insurance／tax。各類另容許 `other` 和 `unclassified`。同一 taxonomy ID 供 domain validation、capability validation、模型工具 schema 和 `planning.get_coverage` 的可讀資料目錄使用；machine-readable domain schema 亦按 kind 限制相容 category。taxonomy 只定義資料識別、用戶可理解名稱和記錄方式，不定義資產適合性、分類推論或計算政策；`label` 最多 80 字，UI 提醒不要輸入帳號／卡號或憑證。未知分類用 `unclassified`，不因含糊文字選擇某一類別。
- 收入／支出規則以連結該項目的有有效期 Fact 表達；資產／負債現況以帶日期的 BalanceObservation 表達。Fact／Observation 的 owner 與 payer 各自最多一人或 unknown，保存當次來源；不把 household membership 自動當作資產歸屬。
- 新建立的 item-specific Fact 必須有 `financialItemId`；只供現況 aggregate 的既有預算事實可為 null，不能由匯總數字推造底層帳戶或收入來源。
- 同一 FinancialItem 可有多次 observation。Observation append-only；`unchanged` 必須連到同一 item／幣別／範圍的最新 observation，使用更後日期且金額與 certainty 相同；`correction` 連到被更正 observation。任何修正都不覆寫舊餘額。舊版只有現金觀察和 account label 時，不自動推定金融項目身份或合併紀錄。
- Observation 同時綁定當日 `financialItemRevisionId`；Projection 綁定實際採用的 item revisions，之後的分類更正不改變舊計算 vintage。
- 資產分類、流動性、可投資性、受限制／抵押狀態均獨立欄位；未確認時保持 `unknown`。現金可用性、投資資產納入範圍及抵押負債的計算處理須經金融政策批准後才可影響資本數字。
- 每筆資產／負債 observation 保存非負餘額；Projection 的事件金額則可帶正負號。金額使用最小貨幣單位整數字串。未提供匯率／批准匯率政策時，不跨幣別合計。
- Fact 延續現有來源、certainty、有效期間及單一 owner／payer 契約；owner/payer 未知時保存 null，Canvas 明確選擇前不得由 LLM 推斷。Fact monetary value 使用精確字串，並以 `cadence` 表示 `one_time | weekly | monthly | quarterly | yearly` 等頻率。非金額值由 `unit` 明確說明，不得把未知解讀成零。
- The product owner selected one owner and one payer per financial item. Each is an optional single participant reference (`Person.personId` or the local actor `person-self`); `null` means unknown. No share arrays are allowed. Owner/payer are for traceability only until an approved policy defines allocation semantics. Removing a participant referenced by a saved fact requires clearing or changing that assignment first.
- `certainty`: `confirmed | estimate | assumption | unknown | declined`; `source`: `user_statement | imported_user_record | document | system_derived`; 持久化 Fact 的 `status` 只為 `saved | superseded`。未確認／拒絕的 fact candidate 只留在 session draft，不進 PlanRevision 或 backup；確認保存時由平台補上 fact ID、來源與保存時間。`sourceRef` stores an opaque provenance reference, never a transcript excerpt.
- 通用 FinancialFact 的新寫入必須經 `financial_facts.prepare` 產生 session-only candidate，並由用戶在 Canvas／API confirmation flow 核對後才由 `financial_facts.confirm` 保存。`declined` 不持久化；若用戶確認目前未知，才保存 `value=null, certainty=unknown`。Fact 需保存 field/unit/temporal basis、currency/cadence、有效期、可選 FinancialItem／Person refs、opaque source reference、reviewedAt 和 createdAt。相同 `fieldId + subjectId + financialItemId` 只保留一個目前有效值；更新會 supersede 舊值，PlanRevision 固定當時有效的 fact IDs。`financial_facts.prepare_retire`／`financial_facts.confirm_retire` 可在用戶明確選取並核對後，把 Fact 從目前有效集合封存；歷史 revision 和 Projection 引用不刪除。家庭成員移除會阻止仍被有效 Fact 的 subject／owner／payer 引用的移除操作。這個通用保存層本身不授權任意欄位投入任何計算；須由已審閱的欄位字典和計算政策明確映射。
- 現行月度預算欄位字典 `northstar-monthly-budget-fields@1.0.0` 在 domain registry 定義，再與 `family-budget-v2` 表格欄位合併：`monthly_income`、`current_rent`、`target_rent`、`monthly_commitments`、`care_education`。它只定義 HKD、每月、資料範圍和當前家庭收支／情境欄位語義；已登記欄位的 generic Fact 寫入須符合其 unit、currency、cadence、temporal basis 和 household scope。`target_rent` 是情境輸入，不能當作目前事實或視為當前租金。這份字典不代表其它財務欄位已登記。
- 分類月度收支另由 `MonthlyCashflowRecord` 表示，不把預算和實際塞進既有五欄 `revision.facts` 或 generic Fact。記錄形狀為 `{ recordId, planId, recordKind, flowType, categoryId, customLabel, month, amountMinor, currency, certainty, source, sourceRef, sourceLabel, status, supersedesRecordId, recordedAt, reviewedAt }`；`recordKind` 為 `budget | actual`，`flowType` 為 `income | expense`，類別由 `monthly-cashflow-planning.mjs` 的固定 taxonomy 提供。收入分類含薪金、業務、租金、投資、福利、其他及尚未分類；支出分類含住屋、日常必需、交通、家用、育兒照顧、教育、旅遊、保險、稅項、債務還款、醫療、訂閱、其他及尚未分類。非標準分類可用 `categoryId: other` 加 `customLabel` 保留獨立項目名稱。
- 預算自所選月份起生效，之後月份沿用最近一次有效預算；更改預算以新記錄 supersede 同一分類的舊記錄。實際值只屬指定月份，不向前或向後延用，且只接受已結束月份的整月合計；月中截至目前累積不當成整月實際。每筆可為 confirmed／estimate／unknown；unknown 保存 null 金額，不等於零；留白代表本次不改動。日常表格以每個收入／支出分類為單位記錄月度合計，不是逐筆交易帳；允許只填相關分類，不要求完整填表。
- `cashflow.get_monthly_overview` 以整數最小貨幣單位逐分類計算 actual − budget，只有雙方金額和幣別都可比時才顯示差額；不作跨幣別合計，不將分類加總成家庭現金流健康度或完整性結論。新 PlanRevision 以 `cashflowRecordIds` 固定當時有效的月度收支記錄。Canvas 手動輸入以單次提交保存；LLM 對清楚表述的月度預算可用 `cashflow.record_monthly_budget_batch` 按來源原句直接批次保存，兩者都以單一交易追加記錄、回條及 PlanRevision。舊五欄資料不會自動拆成新分類記錄。
- 用途尚未釐清的月度開支保存為獨立 `PendingMonthlyCashflowCapture { captureId, planId, conversationId, label, amountMinor, currency?, cadence: monthly, sourceExcerpt, sourceType, status, resolvedRecordIds, createdAt, updatedAt }`。`status` 為 `pending | resolved | removed`；pending capture 是保留用戶原話的待整理資料，不能當作 FinancialFact、MonthlyCashflowRecord 或任何計算輸入。用戶澄清為預算後，預算批次需引用 capture ID 並在同一保存交易中將 capture 標成 resolved；Canvas 編輯和移除只作用於 pending capture。
- 另有 `northstar-financial-item-fields@1.0.0` 的基礎 Fact 字典，現只登記 `current_flow_amount`：以已確認的 FinancialItem ID 指向一項收入或支出，用 Fact 的 currency／cadence 保存目前金額。只接受 `income` 或 `expense` kind 的現行項目；資產／負債餘額仍使用帶日期的 BalanceObservation。此欄位提供保存和語義解讀，不代表資料 freshness 已評估，也沒有任何計算映射。兩份 dictionary 均可被版本化資料需求政策引用；政策 registry 尚未批准任何 instance。
- 現有 P05 `ActualObservation` 仍是窄範圍現金觀察，沒有資產負債彙總能力。新合約不會追溯性地將舊 observation 轉成資產或負債，也不宣稱任何當前 totals 已可用。

### Person / Household link

`Person { personId, relationship?, label?, birthDate?, ageObservation?, isInPlanningScope?, confirmedAt? }`

- `relationship` 可是「子女」等關係，不要求姓名/生日。
- `ageObservation` 可保存「用戶於某時間說大約三個月大」及 `asOf`，不能無證據轉精確生日。
- 同一 plan 是否已列全家庭成員須以單獨 scope confirmation 記錄。

### Aggregate relationships

```mermaid
flowchart LR
  P[Plan] --> PR[PlanRevision: facts + scope + goal discovery state]
  P --> G[0..N Goals]
  G --> GR[GoalRevision]
  P --> FI[FinancialItem]
  FI --> FIR[FinancialItemRevision]
  FI --> BO[dated BalanceObservations]
  P --> RS[ReviewSessions]
  RS --> CV[conversation IDs only]
  RS --> GR
  RS --> RUN[ProjectionRun IDs]
  RUN --> PR
  RUN --> GR
  RUN --> FIR
  RUN --> BO
```

PlanRevision、GoalRevision 和 FinancialItemRevision 分別承載不同變更歷史；ProjectionRun 固定本次實際使用的版本集合。ReviewSession 引用 Plan 內的 conversation IDs，不複製逐字稿。

### 使用週期與顧問資料收集規則

以下規則把 domain 物件翻譯成用戶可理解的工作方式。用戶介面不要求用戶先懂 `Goal`、`ReviewSession` 或 `ProjectionRun` 等內部名稱。

| 用詞 | 平台中的正式意思 | 在用戶流程中的作用 |
| --- | --- | --- |
| 計劃（`Plan`） | 跨時間延續的財務工作區及資料容器 | 新用戶可從空白 Plan 開始；它不是一個目標，也不代表資料完整。口語「未有計劃」須先辨認是沒有 Plan，還是有 Plan 但未有清晰 Goal。 |
| 目標（`Goal`） | 用戶確認保存的持續方向或結果 | 可有 0..N 個。先保存一句方向，再由用戶選擇是否補充類別、優先度、時間、金額或關聯。一次性「了解現況」可以只作 ReviewSession focus；用戶明確想持續追蹤／改善時，才另外保存為 Goal。 |
| 本次檢視（`ReviewSession`） | 一次有起點、焦點和結束狀態的策劃工作 | 可用於首次整理、一般回訪、生活變化、目標檢視、全面現況檢視或資料更新；可連結零至多個 Goal。當次 focus 不會自動改變 Plan 的長期方向。 |
| 財務資料（`FinancialFact`、`FinancialItem`、`BalanceObservation`、`PlanRevision`） | 有來源、時間、確認程度及版本的結構化財務資訊 | Fact 保存特定欄位值；FinancialItem 表示穩定的資產／負債／收入／支出項目身份；BalanceObservation 是指定日期的餘額；PlanRevision 固定一版 Plan 財務狀態。Plan Memory 和 Conversation 不屬於財務 Fact。 |
| 分類預算／實際（`MonthlyCashflowRecord`） | 依月份及收入／支出分類保存計劃值或盤點值 | 可先記常用分類的預算；預算自指定月份向後生效，指定月份盤點實際後逐分類對照。留白是未提供，明確未知也不當作零。此記錄不要求用戶一次填完完整財務資料。 |
| Projection（`ProjectionRun`） | 固定輸入版本、假設、計算政策及引擎版本的一次不可變計算結果 | 比較特定資料和假設下的條件式資本路徑；不是保證。資料或政策不足時，結果須保持 partial／insufficient，不能用零補值。 |
| 工具（platform capability） | LLM 可選用的受控平台動作 | LLM 用工具讀取資料、準備候選或請求計算；平台驗證權限與來源，控制確認、保存、計算和回條。工具是內部能力，不是要求用戶認識的 UI 功能。 |

#### 概念關係與資料重用範圍

```mermaid
flowchart LR
  P[Plan：長期工作區] --> FD[計劃層財務資料]
  P --> G[0..N 個已確認 Goal]
  P --> R[0..N 次 ReviewSession]
  P --> C[多段獨立 Conversation]
  P --> M[Plan Memory：偏好／背景]
  R -->|可連結零至多個| G
  R -->|只引用 ID，不複製逐字稿| C
  R -->|保存當次檢視的結構化引用與摘要| FD
  R --> X[0..N 個 ProjectionRun]
  X -->|固定版本與輸入引用| FD
  X --> G
  T[Platform capabilities] -. LLM 透過受控工具讀取／準備／請求 .-> P
```

- 財務 Fact、FinancialItem、BalanceObservation 屬於 Plan 的財務脈絡，不屬於某段對話。回訪會沿用這些資料，但每次分析仍要檢查來源、有效期、確認程度和當前問題是否相關。
- Goal 是用戶確認的持續方向；ReviewSession 是本次工作。一次檢視可選零個、一個或多個 Goal，所以「全盤了解現況」不需先造一個 Goal。財務資料可供同一 Plan 的多個目標分析引用；ProjectionRun 必須記錄本次實際採用的資料與 Goal revision。
- Conversation 保存逐字稿，Plan Memory 保存用戶確認的偏好／個人背景；兩者都不是財務事實。圖表與 Canvas evidence 只呈現資料或計算結果，不是新資料來源。工具是 LLM 和平台之間的受控接口，也不是用戶要管理的財務物件。
- `FinancialFact.fieldId` 除上述窄範圍預算字典外仍是一般識別字，尚未有完整欄位字典、Goal 專屬資料覆蓋規則或正式計算映射。因此，Fact 能保存不等於平台知道該欄位適用於哪些分析，更不代表可以投入 Projection。
- `planning.get_coverage` 的 `financialProfile.status` 只表示有沒有記錄；`completenessAssessment` 是整體資料完整度，未有已批准的完整 profile 政策前保持 `not_assessed`。版本化的 FinancialDataRequirementPolicy 可分別指定 `holistic_review` 或 Goal category，並由同一 evaluator 檢查 FinancialFact／FinancialItem／BalanceObservation；目前 registry 沒有任何已批准政策，所以 holistic 和 Goal 輸入 coverage 都是 `not_assessed`。Fact 規則固定所依賴的 dictionary ID／version，只有該版本中已登記且不是 scenario-only 的 field 可以滿足規則；FinancialItem 規則按現行 kind/category，BalanceObservation 規則只看該項最新、未被取代且沒有與現行分類衝突的觀察；若現行項目已指定幣別，觀察幣別亦須吻合。Fact 和 Observation requirement 會標示來源 freshness `not_assessed`；觀察日期會保留，但沒有 freshness policy 時不能由「最新」推斷新鮮。Plan 沒有明確 jurisdiction 欄位，不能從 HKD 推斷居住／稅務地區；只有獲批准為 jurisdiction-independent 的資料需求政策可不依賴這項背景，其它司法管轄區政策必須有明確 context。日後的 `required_inputs_satisfied` 只表示某個已批准政策要求的財務資料記錄數量和適用期間條件符合，不代表 Goal 可行、計算已批准或財務健康；計算 readiness 另行評估。泛用 Fact inventory 按 `fieldId` 列出記錄狀態，不提供信心分類數量；沒有登記在任一財務資料字典的欄位標示 `unregistered`。Fact 讀取附目前字典解讀及 `calculationStatus: not_mapped`；即使 fieldId 有字典定義，也不代表已接入計算。另有 `budgetCandidateInputCoverage` 只按五欄位表格標記 required inputs 是否齊備，並列出 calculation policy 的 finance review status；它不代表金融政策已批准或可作建議。
- 保存資料有明確 `validFrom`／`validTo` 時，read tool 只按用戶提供期間與香港當日比較，標示 `within_declared_period`、`expired`、`not_yet_valid` 或 `no_declared_period`。沒有已批准的欄位 freshness policy 時，`freshnessStatus` 維持 `not_assessed`；不能把「仍在聲明期間」說成資料已核實或一定新鮮。

另有兩種常被混淆的上下文：Conversation 是完整逐字稿，按 Plan 分開保存；Plan Memory 是用戶確認的偏好／個人背景，跨同一 Plan 的對話共享，但不是財務 Fact。ReviewSession 只引用對話 ID 和確認後的結構化摘要，不複製逐字稿。已確認的決定保留在摘要；接受的下一步另建立可跨檢視追蹤的 `ActionItem`。v1 未定義獨立 Decision lifecycle、Goal milestone、ActionItem 負責人或期限通知。LLM 取得對話或 Memory 仍受平台現有 provider consent 約束。

Canvas、圖表和分析卡是呈現層，不是額外的財務資料來源。它們應讀取已保存的結構化資料、ProjectionRun 或 evidence，顯示資料日期／coverage／假設／來源；不自行計算權威金額。現有月度收支圖表不等於已具備長期資本圖表。

| 用戶狀態／需求 | LLM 與 Canvas 的工作 | 預期資料記錄 |
| --- | --- | --- |
| 新 Plan／首次使用 | 從空白 Plan 的 `initial_planning` session 開始；先問用戶想弄清楚甚麼，可由 Goal、現況檢視或自由探索開始。只按當前方向逐步收集必要資料；可估算、跳過或標未知，不要求完整 profile。 | Plan、initial ReviewSession；確認後的資料才形成 PlanRevision、FinancialItem 或 BalanceObservation。Goal 可為零。 |
| 尚未知道方向／迷茫 | 先回應用戶，再按用戶自述的 life stage、提到的生活事件、確認偏好或已有 Goal，提出少量可能方向並詢問哪個（如有）值得看。一次性全面財務檢視也是入口；不自動產生 Goal。 | 用戶選定方向後開合適的 ReviewSession；若要持續追蹤，另經用戶確認保存 Goal。現行 life-stage prompts 只供探索，沒有標準化欄位或經審批 playbook。 |
| 有一個或多個清晰目標 | 把用戶說法整理成 Goal 候選，請用戶確認後才保存；針對選中的 Goal 找出影響判斷的資料缺口，解釋目前可分析範圍。多個 Goal 可同時存在，但不得假設它們可以同時完成或彼此有優先次序。 | 已確認 GoalRevision、必要資料更新及 ReviewSession 關聯。符合已批准計算政策時才建立相應 ProjectionRun；Goal 後續調整追加新版本。 |
| 沒有 Goal，但要求全面財務檢視 | 把「了解目前財務狀況」作為本次 ReviewSession focus，而非自動建立 Goal。先檢視 coverage，再按用戶意願收集會改變答案的資料；說清可判斷與未知的部分。若用戶想持續追蹤／改善財務狀況，才詢問是否保存為 Goal。 | 無 Goal 也可完成 ReviewSession。未有批准 holistic policy／健康指標時，只展示資料盤點和限制，不造健康分數或完整診斷；只有對應政策批准後才可產生可解讀 baseline Projection。 |
| 定期回來／遇上生活變化 | 開新的 `periodic_review` 或 `life_event` ReviewSession；回看上次確認摘要、Goal、ActionItem、資料日期和 Projection 假設，先問有甚麼改變，再更新會影響當前問題的資料。舊 ProjectionRun 保留。 | 新 ReviewSession；必要時追加財務資料或 Goal revision；用戶核對確認後保存摘要和接受的下一步。舊版本保留供比較。 |

#### 顧問收集資料的共同準則

- LLM 在每次與規劃有關的互動都應評估：哪些資料尚缺、已過期或仍不確定，會實質改變當前答案。資料收集是持續顧問工作，不代表每輪都要先盤問用戶。
- 先處理用戶當下問題，再提出最少且最有決策價值的下一個問題：優先問會改變結論、分析範圍或下一步選擇的資料；過期資料只在當前決策仍依賴它時更新。只有相互關聯、一次回答較清楚的欄位才放在同一組；其他資料留待之後。用戶要求「全面檢視」時才逐步擴大覆蓋面。
- 新資料候選需顯示平台理解的內容、來源、日期／有效期間、確認程度和未知欄位。用戶確認後才成為正式財務資料；拒答或跳過不補零、不阻止仍可完成的分析，也不在同一檢視中反覆追問已拒答欄位。
- 金融項目的身份／分類與金額記錄分開保存。`FinancialItem` 只建立資產、負債、收入或支出項目的身份和分類；資產／負債餘額須連結已保存的 FinancialItem，以用戶明確提供的日期、幣別、金額和確定度建立 `BalanceObservation`。收入／支出金額須連結已保存的 FinancialItem，使用有明確幣別和頻率的 `current_flow_amount` FinancialFact。一次性支出、未來方案金額或假設不可當作目前 recurring flow。必要資料不清楚時只追問當前有用的欄位；項目與金額候選均須由用戶核對，並由平台確認路徑保存。此語義只規範資料記錄，不代表資料已符合某項分析要求、可加總或已映射至計算。
- 用戶一次提供多筆相互關聯的 FinancialItem 身份時，LLM 可準備 1–10 筆候選供用戶整組核對；每筆仍獨立驗證 kind／category 與分類欄位，候選在確認前只留於服務工作階段。平台在單一本機交易內建立所有 FinancialItem／FinancialItemRevision、回條及一個 PlanRevision；任何項目無效、引用不成立或 Plan revision 已變更，整組不落盤。抵押資產引用只可指向 Plan 內已保存且有效的資產。這個批次不保存餘額或收支金額、不要求建立完整 profile；後續 BalanceObservation／current-flow Fact 仍須按各自契約連結已保存的 FinancialItem 並由用戶核對確認。
- 用戶一次提供多筆不同資產／負債的當前餘額時，LLM 可準備 1–10 筆 `reported` BalanceObservation 候選供整組核對；每筆須連結已保存且有效的 FinancialItem，並保留該項目自己的金額、幣別、as-of date、precision、certainty 和可選 owner／payer。候選只代表新增時點觀察；更正及沿用不變值仍走單筆流程並連結各自最新 Observation。平台在單一交易內再次核對 Plan／FinancialItem revisions、建立全部觀察及回條，並只產生一個 PlanRevision；任何資料或引用無效、版本衝突時整組不落盤。此批次不加總、不跨幣別換算，也不代表資料足以計算資產總額或完整財務狀況；未知／未提供餘額不補零或造 Observation。
- 用戶一次提供多筆相互關聯的 Fact 時，LLM 可把 1–10 筆準備成一組候選；每筆仍獨立驗證欄位、單位、範圍和確定程度。整組由用戶一起核對；確認後在一個本機交易內保存並產生一個 PlanRevision，任何一筆失敗則整組不落盤。此批次能力不代表新 Plan 必須填完固定欄位，也不讓模型自行擴充欄位字典。
- 生活階段與明確生活變化可以幫助 LLM 在用戶迷茫時提出探索方向，但不是平台替用戶決定的目標。現行合約沒有標準化 `lifeStage` 欄位；advisor 使用版本化的對話提示目錄 [planning-discovery-topics.mjs](../../src/advisor/planning-discovery-topics.mjs)（`northstar-planning-discovery-topics@1.1.0`），以既有 Goal category 提供可選的話題例子，並列出用戶自述的生活情境模式，例如開始獨立生活、組織家庭、育兒、轉職、多代照顧、準備退休或退休後調整。LLM 只有在用戶自己提及相關情境時，才可從中選少量話題供用戶選擇或更正。這些是探索提示，不是預測、required intake、專業建議、排序或計算政策，也不會自動保存為 Goal。不可單憑年齡、家庭成員、資產或人口特徵斷定人生階段或預期目標。
- 用戶未提供足以作出結論的資料時，仍要說明已知內容、未知內容及缺口對答案的影響。不得把「完整 profile」當作開始對話或提供任何分析的前置條件。
- `goalDiscoveryState` 是 Plan 的長期狀態；當次焦點放在 ReviewSession。空 Goal 清單只代表沒有已保存 Goal，不代表用戶表示目前沒有目標。
- Goal 的 `status` 表示 active／paused／completed／abandoned lifecycle，不是進度百分比。ActionItem 可追蹤用戶接受的下一步，但 v1 尚未定義 Goal milestone 或量化目標進度；回訪可檢視 Goal 和 Projection 版本，但不得聲稱平台已有完整目標進度追蹤。

### Revision / Snapshot / Comparison / Projection

- `PlanRevision` 不可變，包含 Fact array、家庭成員範圍、goalDiscoveryState、前一版、command summary、作者方式和計算政策版本；Goal 有獨立的 `GoalRevision` 鏈。Projection 必須同時固定兩類版本引用。
- `Snapshot` 是明確日期起點，不代表模型第一天／月或家庭完整資產。
- `Comparison` 綁定固定 A revision、typed B changes、comparison version、狀態及 adopt receipt。
- `ActualObservation` 使用觀察有效日期、建立／更正時間、帳戶或類別範圍、貨幣、precision、估算狀態及 provenance。
- `ProjectionRun` 是不可變計算 vintage，包含 `projectionRunId`、Plan revision、零至多個 Goal revision refs、所有採用的 FinancialItem revision refs、scenario/variant、月度起迄期間、currency、canonical events、各期 balances、三項分開的 metric series、coverage、missing inputs、limitations、source Fact／Observation IDs、assumptions、calculation policy ID/review status、engine version、input hash 和 `generatedAt`。同一個 run 對每個 Goal 和 FinancialItem 各最多固定一個 revision；其 Fact、FinancialItem revision 和 BalanceObservation refs 必須屬於所引用 PlanRevision 的快照（遷移舊 revision 明確標為不可還原時除外）。每個來源 BalanceObservation 必須連結到 run 固定的 active 資產／負債 FinancialItem revision，且 observation 當時的項目 kind／category 須與該 revision 相容。事件或假設只能引用該 run 固定的 Goal、FinancialItem、Fact 和 Observation。事件引用 observation 時，該 observation 必須在 run 的來源清單內；事件指定 FinancialItem 時，其 observation 亦須屬於同一項目。Observation 必須是連結 FinancialItem 的 `BalanceObservation`，舊式 P05 ActualObservation 不可作 Projection 輸入。現時唯一的 capital policy ID 仍是 `pending_independent_review`；政策未登記為獲批以前，domain validator 拒絕 `approved` 狀態、計算事件和任何 metric 金額。分析結果可 partial 或 insufficient，缺值不以 0 代替。
- Metric IDs 固定為 `net_worth | liquid_capital | investable_capital`，各自有 coverage 和時間序列。合約要求分開呈現，不代表其金融定義已批准；淨值、流動性、投資性、抵押資產及負債的納入規則仍須金融 reviewer 逐項簽核。
- 每個 ProjectionRun 表示一個 baseline、單一 Goal 或 Goal 組合方案；Goal 組合中的每個 `goalId` 只能出現一次，不能把同一 Goal 的不同 revision 當成多個目標。多方案透過同一 comparison group／既有 Comparison 引用連結，不覆蓋舊 run。模型不得產生或更改權威計算值。

本機 P05 切片的 `single_cash_account` 觀察帶一個用戶自訂、最多 80 字的 `accountLabel`，只作同一現金範圍內的辨認與更正鏈核對，不是帳戶識別碼；新觀察需要填寫短名稱，禁止控制字元，UI 提醒不要輸入帳號或卡號。`cash_on_hand` 不用戶口標籤。歷史版本沒有短名稱時保留 `null`／未知。用戶填寫的名稱和餘額不會送入模型 prompt；固定 form schema 只含欄位定義，不含用戶值。不同 observation 不會彙總，也不參與 Current、projection 或 net-worth 計算。V4-local schema v6 加此欄；v1–v5 store／backup migration 不補造標籤。這是現行 P05 行為邊界；未來 BalanceObservation 要透過明確 FinancialItem ID 才可納入擴展計算。

V4-local schema v7 以 `observationKind` 標記 `reported`、`unchanged` 或 `correction`。`unchanged` 必須連到同一 scope／label 的最新 observation、使用更後日期，且 cents 與 certainty 完全相同；UI 只帶入用戶所選來源並鎖定金額和 certainty。它表示下一個觀察日仍維持該記錄的數值，不表示期間未曾變動、估值更確定、收益為零或經外部核實。舊鏈按 `supersedesObservationId` 回填為 `reported`／`correction`，不回推 `unchanged`。所有類型均 append-only，範圍外的金額彙總和金融推論不在此切片。

## 3. Unknown / estimate / plan / actual 語義

| 語義 | domain representation | 可計算使用方式 |
| --- | --- | --- |
| Unknown | 無值或 `unknown` status | 不補零；影響 denominator 或決策結論時標示不可計算 |
| User estimate | 有值、precision/range、`estimate` certainty | 可作標明估算的 scenario；不能偽裝正式確認事實 |
| User assumption | 有值及來源，`assumption` | 可用於明確標示的 scenario；存入 Current 前須 review |
| Confirmed fact | 有值、來源、確認及有效期 | 通過 domain validation 後可納入 plan |
| Actual observation | 指定觀察日期及 scope | 只能描述觀察時點；不能推出期間收入、收益或完整 net worth |
| Plan / projection | 未來安排和計算結果 | 只代表指定輸入和政策下 projection，不是承諾／預測保證 |
| Session-only note | session storage，非 financial Fact | 可支援對話，不參加計算，不進永久 memory |

## 4. Domain command 和 lifecycle

建議 commands：`CreatePlan`、`SetGoalDiscoveryState`、`ProposeGoal`、`ConfirmGoal`、`ReviseGoal`、`StartReviewSession`、`ConfirmReviewSummary`（同時產生 ActionItems）、`UpdateActionItemStatus`、`AddFinancialItem`、`ReviseFinancialItem`、`PrepareFinancialFact`、`ConfirmFinancialFact`、`RecordBalanceObservation`、`CorrectBalanceObservation`、`PublishPlanRevision`、`CreateScenario`、`RunProjection`、`ReviewComparison`、`AdoptComparison`、`ExportPlan`、`ImportPlan`。

Command 包含 `expectedRevisionId`、`idempotencyKey`、actor source、source references 和變更摘要。只有成功 transaction 後產生 `SaveReceipt`。對 stale revision、同欄衝突、不可用 schema version 或缺乏資料證據，一律不採 last-write-wins。

## 5. 金融計算契約

### 不可妥協規則

- 純函式輸入與版本化 output；不得讀時鐘、UI、storage、LLM 或網絡。
- 一切 monetary input 有 currency 和 scale；HKD 初版以仙精度/Decimal 中間值、明確 rounding mode；不允許 JS floating-point 隱式累加。
- Projection 只有 deterministic domain logic 可產生；每期每項 metric 連到固定輸入版本和 policy。缺資料、未知 FX 或未批准分類時，按 metric 設為 partial／insufficient，不暗中補值。
- 日期與月度有效期有標準 timezone/date-only semantics；月初起點與月末結果口徑要在政策中明訂。
- 事件使用明確 `cashflow type`、`asset/liability movement`、`owner/scope`、`effective period` 和 source item。
- Projection order deterministic；不同 row order 不會變結果；每個 balance 可由 canonical events 對帳。
- 現金不足顯示缺口，不暗中借款、出售投資、延後開支或調整支出；只在明確輸入時建 loan/sale。
- 投資供款、提取、費用、估值變化分列；本金與開支分開；物業成交、按揭本金及費用不得混計。
- 不自動補稅、MPF、銀行批核、信用額、流動性、通脹、收益或市場價格。
- Simulation 與 Current/Actual/Forecast vintage 隔離；scenario 計算不寫入正式資料。

### Calculation policy registry

`src/domain/calculation-policy-registry.mjs` 是目前各計算政策 ID、政策版本、適用 domain、標準審閱狀態、既有輸出狀態和值輸出模式的單一來源；其 snapshot 形狀由 [calculation-policy-registry.schema.json](schemas/calculation-policy-registry.schema.json) 定義。標準 `reviewState` 使用 `pending_review`／`approved`／`rejected`／`retired` 的政策生命週期；`outputReviewStatus` 暫時保留既有 evidence/tool 格式，避免未做版本遷移就更改已保存資料語義。Registry 是版本與審閱治理目錄，不含公式，也不構成金融審批。現有月度 cashflow 和 assumptions toolkit 只可提供附限制的候選分析；capital projection policy 未獲批前維持 insufficient，禁止計算事件和 metric 金額。FinancialDataRequirementPolicy 只評估資料輸入覆蓋，與 calculation policy 分開。

### 重寫計算核心的規則

允許完全重寫程式，不代表可任意改金融政策。現有候選計算、PRD golden cases、引擎事件邏輯和功能規格需要先整理成明確的 formula/semantic decision inventory。每項分類為：保留、修正建議、廢止建議、未解決；產品 owner 為一般產品語義定預期口徑並批核案例，高影響金融輸出再由適合的獨立 reviewer 檢查，或先延後該功能。不得只因舊程式有實作就視為正確，也不得因重寫而悄悄變更結果。

### 初始計算政策（候選，需審批）

保留以下不確定性與對帳原則供驗證：HKD 以仙精度；每月模型、日期範圍和月末餘額明確；投資年回報轉月回報需採一致數學規則；月供本金和利息分開；租屋按金為資產轉移；存款/供款不是開支；Actual 餘額不是收益。rounding、年化、月度事件排序、負利率／負回報、非月末日期、教育週期、匯率等仍要逐項正式批核後才能成為 V4 的 `calcPolicyId`。

## 6. Finance output / numeric claims

```ts
type NumericEvidence = {
  evidenceId: string;
  metricId: string;
  value?: DecimalString;
  currency?: string;
  unit: string;
  period: { start: string; end: string; basis: "monthly" | "dated-observation" };
  planId: string;
  revisionId?: string;
  scenarioId?: string;
  calcPolicyId: string;
  sourceFactIds: string[];
  coverage: "complete_for_metric" | "partial" | "insufficient";
  limitations: string[];
};
```

模型顯示的金額／百分比須對應 evidence ID；renderer 再以本機數值格式化。模型 prose 未綁 evidence 的數字不作圖表、事實或計算結果。若 `value` 缺失或 coverage insufficient，不顯示 0。

domain evidence 內保留 typed `flowEvents`：每個事件包含 `eventId`、`series`（`current | proposed`）、`fieldId`、`flowType`、有正負號的 HKD 仙整數、月度有效期、source fact、內部相容的 certainty，以及單值或未知的 `ownerId`／`payerId`；一般平台工具回應會省略舊 certainty 欄。current 與 proposed 各事件的和必須與相應 evidence value 相等；歸屬標記不參與加總。必要欄位不足時不回傳部分事件序列。這只把已列明的單月收支表示為可對帳事件，不代表完整 household scope，也不代表 P02 的長期事件投影已完成。事件語義仍屬 `pending-finance-review` 候選政策。

## 7. Versioning、V4 備份／復原、歷史

- 分開 `schemaVersion`、`domainVersion`、`calcPolicyId`、`toolContractVersion`、`agentPromptVersion`、`frameworkVersion`。
- 已保存 projection/vintage 固定其 input hash 和 calculation policy；新引擎不得重算並覆蓋舊結果。
- 用戶已確認 V4 是全新平台，沒有舊版 North Star 家庭資料要匯入；不建立 V3→V4 legacy importer，也不因舊格式限制新 domain schema。
- V4-native full export/restore 仍是必要的使用者資料保護能力：包含可復原的 plan、facts、revisions、Goals／GoalRevisions、FinancialItems／FinancialItemRevisions、BalanceObservations、ReviewSession structured records／confirmed summaries、ActionItems with status history、scenarios 及 ProjectionRun vintages；ReviewSession conversation IDs 可保留作引用。明確不包含 transcript、session-only draft 和 Plan Memory。
- Local store v13 與 canonical domain schema 間有明確 adapter：既有五欄預算 `revision.facts` 保留為 legacy map；每個 local PlanRevision 另存 `financialFactIds` 固定當時的通用 Fact 集合、`financialItemRevisionRefs`／`balanceObservationIds` 固定當時符合條件的資產／負債記錄，以及 `cashflowRecordIds` 固定當時月度分類收支記錄。Plan aggregate 的 `financialFacts`、`monthlyCashflowRecords` 和 `pendingMonthlyCashflowCaptures` collections 是相應記錄來源，並另有用戶確認 ReviewSummary next steps 產生的 ActionItems。需要 canonical PlanRevision 時按其 IDs join；pending captures 不進 PlanRevision 財務計算快照。Store v9 → v10 會為舊已確認摘要補 `actionItemIds` 並遷移其 `nextSteps`；v10 → v11 為無法重建歷史的舊 PlanRevision 設置 null 快照；v11 → v12 為舊資料新增空的分類收支集合和空的歷史快照；v12 → v13 新增空的 pending capture 集合。更早 v7／v8 migration 再串接至 v13。v8 是 V4 本地開發格式升級，不是從舊產品匯入。舊 cash observations 不自動轉成 FinancialItem／BalanceObservation。backup envelope 仍是 v2；preview／restore 會先正規化支援的 store schema，再原子提交，不接受 unknown schema。
- Restore 先於隔離環境驗證，顯示格式版本和衝突，再以原子交易提交；不接受 unknown schema 下 silent partial restore。這是備份復原，不是 legacy migration。

## 8. 必備金融審批清單

1. 獨立 reviewer 批核 HKD decimal/rounding、日期、利率年化、月度排序及邊界值。
2. Salary、recurring income/expense、rent/deposit、education、investment、property/mortgage/loan 每個 template 的事件語義。
3. Snapshot vs actual observation、plan revision、forecast vintage、Actual correction 和 rebaseline 規則。
4. Family ownership/allocation, investable/liquid/encumbered asset semantics 和 household affordability coverage。
5. 儲蓄率、支出率、cash buffer、non-wage coverage、FI/retirement 指標逐項批准或明確標「不提供」。
6. 用人工核算的案例和獨立實作／spreadsheet cross-check 建 golden dataset；比較舊版差異及意圖。

## 9. 機器可讀合約

`docs/v4-rebuild/schemas/financial-planning.schema.json` 使用 JSON Schema Draft 2020-12，定義本文件新增／擴充的 Plan、PlanRevision、Goal／GoalRevision、ReviewSession、FinancialItem／FinancialItemRevision、FinancialFact、BalanceObservation、ProjectionRequest／ProjectionRun、各流程的 draft/confirm inputs 和規劃資料 aggregate 形狀。它描述 domain contract，不代表 runtime、local store migration、tool catalog 或金融政策已實作／批准。Domain validator 另核對 revision 鏈、Plan／Goal／FinancialItem 關聯、kind/category 對應、Observation supersedes 規則、review/conversation refs、Projection 的唯一 Goal／FinancialItem revision refs、固定來源 refs、現行未批准政策不得有事件或金額，以及固定 metric set／月序列／coverage。

## 10. 2026-11-21 財務資料直接記錄更新

本節優先於本文件較早版本中要求財務 Fact、FinancialItem、BalanceObservation、MonthlyCashflowRecord 先建候選、再由用戶核對／確認的記錄流程。清楚的用戶原話經平台做格式、範圍、來源和版本檢查後，直接寫入一筆記錄或一個批次；用戶不需把資料標記為估算／確認，也不需第二次確認。Canvas 結構化輸入以單次提交保存。若用戶說出一個清楚數字但沒有幣別、日期、稅前／稅後、owner 或其他可選細節，保留已說的數值，把缺少的欄位留空；只有資料含義會改變所要求的分析時才追問。

完整或大致數字都可先記為用戶提供的資料。財務資料的用途／期間（現況、預算、實際、情境假設）、來源、單位和 scope 仍須分清；「需要數字才可算」是計算欄位規則，不是用戶核實門檻。用戶描述近似值時保留原話來源，不能由模型自行提升為精確測量。Projection 輸入是否可用仍由欄位字典、期間和獲批准的 deterministic policy 決定；未映射的現況事實不能自行進入計算。

舊資料 schema 仍含 `certainty` 欄及歷史 revision；這是目前內部相容欄位，不代表平台已獨立核實用戶陳述，也不再是新財務紀錄的模型輸入或 Canvas 欄位。資料缺項由缺少欄位表示；空白不是零。用戶要求更正時寫入新 revision／observation 並保留來源歷史；用戶要求移除時不改寫舊 Projection／revision。Goal 建立／修訂、採用情境／Projection 等策略決定仍按各自明確意圖流程處理，與數據信心分類無關。
