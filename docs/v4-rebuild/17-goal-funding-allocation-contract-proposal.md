# Goal 資金安排資料合約提案

- 狀態：proposal，等待產品負責人確認；不是 canonical domain contract，也沒有 runtime 實作。
- 範圍：描述用戶打算如何把已保存的財務來源安排到一個或多個 Goal，供之後的情境比較與 Projection 固定引用。
- 目的：填補 [16-financial-planning-platform-capability-gap.md](16-financial-planning-platform-capability-gap.md) 第 12、16 項缺口；不批准任何資本彙總、可行性或投資建議。

## 1. 用語

| 用語 | 提案含義 | 不表示 |
| --- | --- | --- |
| Funding source（資金來源） | 用戶選取的一筆已保存 FinancialItem 及其明確餘額 Observation 或收支 Fact | 資產已可用、歸屬已確認、來源完整或金額新鮮 |
| Funding assignment（資金安排） | 用戶明確安排來源中的某個金額／頻率，在某期間供某個 Goal 規劃使用 | 已轉帳、已預留、實際進度或平台判定可負擔 |
| Goal Funding Plan | 一組有名稱、可版本化、由用戶確認的跨 Goal 資金安排 | Current 財務事實或銀行／投資指令 |
| Alternative plan | 同一比較群組中另一組用戶確認或保留的安排版本 | 已由平台選出最佳方案 |

所有安排都是明確的規劃輸入。不得由 Goal 的 priority、description、生活階段、資產分類或 LLM 建議自動建立。

## 2. 建議資料形狀

以下是討論用的形狀；欄位名稱及生命週期未經批准。

```text
GoalFundingPlan {
  fundingPlanId, planId, label, createdAt, currentRevisionId, status
}

GoalFundingPlanRevision {
  fundingPlanRevisionId, fundingPlanId, revisionNumber, previousRevisionId?,
  basePlanRevisionId, goalRevisionRefs[], sourceRefs[], assignments[],
  comparisonGroupId?, createdAt, confirmedAt
}

FundingSourceRef {
  financialItemId, financialItemRevisionId,
  balanceObservationId? | currentFlowFactId?
}

FundingAssignment {
  assignmentId, goalId, goalRevisionId, sourceRef,
  amountMinor, currency, cadence, startPeriod, endPeriod,
  certainty, sourceConversationIds[]
}
```

`cadence` 候選值為 `one_time | weekly | monthly | quarterly | yearly`；一次性資產提取須有一個明確生效月份，週期性安排須有明確頻率。日期精度、開首／結束是否包含當月，以及多次或區間式提款的表示方法仍待確認。

## 3. 建議來源與 Goal 連結規則

- 每個 assignment 固定一個用戶確認的 `GoalRevision`，不只連結可變動的 Goal 身份。
- 資產來源須連結該 PlanRevision 內的 FinancialItemRevision 和一筆合資格 BalanceObservation；收入來源須連結同一 FinancialItemRevision 和一筆 `current_flow_amount` Fact。
- `basePlanRevisionId` 固定本次安排所查看的財務資料快照。每個 source ref 必須同時屬於該快照；若舊版快照不可還原，不能猜測來源當時狀態。
- 一個 Goal 可有多筆來源安排；一個來源亦可被多個 Goal 引用，以保留用戶明確的共享意圖。共享來源只提示「同一來源出現在多個目標」；沒有獲批准政策前不計算共享後是否足夠或超額。
- 不由 owner／payer 推導資金可分配權。該來源的 owner／payer 可以未知；assignment 代表用戶的規劃意向，不是權屬證明。
- 金額以正整數最小貨幣單位字串保存。不同幣別各自保存；沒有獲批准匯率和日期口徑時不換算、不加總、不比較購買力。
- assignment 金額可以是用戶明確的估算或假設，但須保留 `certainty`，不可升格為 FinancialFact、BalanceObservation 或 Current cashflow。

## 4. 建議生命週期

1. 顧問先確認用戶正想安排哪個 Goal，並讀取相關 GoalRevision、資料來源和資料日期。
2. 資料來源或必要細節未知時，只問會改變本次安排的一組問題；跳過／拒答保持未知。
3. `funding_plans.prepare` 產生 session-only 候選。Canvas 顯示每個 Goal、來源記錄、來源日期、安排金額／頻率／期間、certainty，以及共享來源提醒。
4. 用戶核對後，`funding_plans.confirm` 追加不可變的 GoalFundingPlanRevision。模型不呼叫確認寫入。
5. 後續修改追加 revision；不得更改舊的已確認方案。來源資料、GoalRevision 或 PlanRevision 改變時，舊方案保留原引用並標示參照版本；平台不靜默重綁。
6. `funding_plans.list`／`get_history` 可依固定排序和游標回讀；同一比較群組可保存多個 Alternative plan。
7. ProjectionRun 可選固定一個已確認的 GoalFundingPlanRevision；若引用的政策仍待審，run 只能保存輸入及限制，不得產生資本／可行性數值。

## 5. 建議驗證不變量

- Plan、Goal、GoalRevision、FinancialItem、FinancialItemRevision、Fact、Observation 和 PlanRevision 均須屬於同一 Plan。
- 每個 Goal 及來源身份在一個方案版本內只能固定一個版本；引用需存在於指定 PlanRevision 的快照。
- `balanceObservationId` 與 `currentFlowFactId` 只能擇一；kind 必須與所引用的來源資料一致。
- `amountMinor` 必須為正整數字串；currency 必須明確；估算／假設的 certainty 保持原值。
- 多 Goal 共享來源是合法輸入，檢查和輸出只指出重複引用。沒有批准計算政策前，不檢查來源餘額與安排金額的總和，不報可分配餘額、超額或 Goal 可行性。
- `startPeriod`／`endPeriod` 必須明確且順序有效；精確的時間／月份邊界語義須由產品決定後才加入 JSON Schema 和計算引擎。
- 方案 revision 保存後不可覆寫；刪除／封存、替代來源和 Plan restore 的語義需與現有 append-only 金融記錄保持一致。

## 6. Synthetic example

用戶確認以「定期存款」的 2026-10-31 餘額作為來源，在 2027-01 一次安排 HKD 100,000 給「置業首期」；同時確認每月從「薪金」Fact 安排 HKD 5,000 給「進修」。若用戶也把同一存款連到另一 Goal，系統只呈現它被多個 Goal 引用，暫不判斷金額是否足夠。以上金額只作 synthetic fixture，沒有分配建議或資本計算。

## 7. 尚待確認的產品決策

1. `GoalFundingPlan` 是正式持續安排，還是每個 alternative 都只是一個比較 scenario？是否需要一個用戶選定的「目前採用方案」狀態？
2. 一次性來源可否拆成多個日期／多筆提取？週期性收入如何表達停止、金額改變和非固定收入？
3. Future／外部來源（例如預計贈與、售樓收入）是否可留在方案作明確假設，還是 v1 必須先建立 FinancialItem／Fact？
4. 用戶取消／重新安排時，要保留原 assignment 並追加 revision，還是支援 assignment-level status？
5. `comparisonGroupId` 是否可重用現有 Scenario／Comparison，或應維持獨立 GoalFundingPlan 群組？
6. 確認後的 assignment 是否只表示意向，還是產品要明確標示為「已採用規劃假設」？

### 7.1 建議基線（供產品負責人確認；尚未批准）

為了令一次目標討論可以保存、比較和日後回訪，建議採用以下 v1 語義。這些建議不會改變 canonical schema、store、tools 或計算行為；需在確認後才落地。

1. 一個 `GoalFundingPlan` 表示一組持續有效、可追加 revision 的用戶資金安排。修改同一安排追加 revision；不同替代方案各自是一個 `GoalFundingPlan`，並可用 `comparisonGroupId` 歸組。每個比較組最多一個由用戶明確標記為目前規劃假設的方案。這個標記只表示討論時採用哪一組假設，不表示資金已預留、轉帳或證明可用。
2. v1 資金來源只引用已保存的 FinancialItem、其固定版本，以及同一 PlanRevision 中的 BalanceObservation 或 `current_flow_amount` Fact。預期贈與、未來售樓收入等尚未保存的來源不放進 FundingSourceRef；若未來要支援，另以清楚標為假設的 scenario input 表達。
3. 一次性安排須由用戶提供明確月份和金額；週期性安排須提供一個固定金額、頻率、開始月份及可選結束月份。金額或頻率改變時，以新 assignment 或新 plan revision 保存；v1 不把多段資料內插成變化曲線，也不推算月份邊界。
4. 用戶取消或重排時，以新 revision 保存其後安排；保留舊 revision 作歷史，不新增 assignment-level 狀態欄位。未採用的方案保持可回看，不會自動成為 current。
5. `comparisonGroupId` 在 v1 屬於 GoalFundingPlan 的比較分組，不重用目前只支援窄月度租金／育兒欄位的 Scenario／Comparison；日後通用 scenario engine 可再明確合併或提供 adapter。
6. `confirm` 只表示用戶確認保存這組規劃輸入。採用某方案作為目前討論基線，需另有明確用戶動作；兩者都不觸發財務交易或權威可行性判斷。

在「目前採用方案」究竟是整個 Plan 唯一一個，還是每個比較組各有一個之前，建議先採用 **每個 comparison group 最多一個**。這不會阻止用戶在不同焦點下保存互不相關的方案；若產品要改成整個 Plan 唯一採用方案，需在資料契約確認時一併決定。

## 8. 審批與落地次序

1. 先確認第 7 節的 entity、來源類別、期間、scenario／採用語義。
2. 更新 04 canonical domain contract 和 Draft 2020-12 schema；為本機 store／backup 設計向前相容 migration。
3. 加入 prepare／confirm／list／history 的 capability、typed tool contract、cursor、idempotency、Plan 範圍檢查和資料 receipt。
4. 增加 deterministic tests，覆蓋共享來源、版本固定、來源已 supersede、unknown／declined、跨 Plan ID、幣別混用、過期草稿、衝突和 backup／restore。
5. 只有在獨立財務 reviewer 批准具體算法、資本定義和 golden cases 後，才把 funding plans 接入具權威數值的 ProjectionRun 或多目標可行性分析。

在第 1 步確認前，不新增 store 欄位、資料遷移、正式工具或計算行為。
