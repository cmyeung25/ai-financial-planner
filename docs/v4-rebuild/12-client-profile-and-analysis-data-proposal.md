# North Star V4 顧問訪談資料矩陣與客戶 Profile 提案

- 版本：0.1
- 狀態：工作提案，待產品負責人確認；需要財務專業審閱的分析仍須逐項批准。
- 範圍：整理可能的財務分析需要甚麼客戶背景資料，以及平台如何保存每項資料的來源、時效、確定程度和狀態。此 Profile 是分析 intake／snapshot 提案，不是完整 Plan aggregate。
- 不代表：已實作完整 onboarding、已批准任何新計算政策，或要求每位用戶填完所有欄位。
- 輔助檔案：[Profile JSON Schema](schemas/client-profile.schema.json)、[合成 Profile 範例](examples/client-profile.synthetic.json)。

## 1. 設計原則

平台應先辨識用戶想作的決定，再選用相應的訪談藍圖。訪談藍圖由平台定義目的、必需資料、可選資料、資料不足時的追問和分析門檻；LLM 負責用自然語言帶領對話、辨認答案候選及解釋為何需要該資料。平台驗證 field ID、型別、來源、時間口徑和權限。財務數字由版本化的 domain 計算產生。

一致性應落在相同分析使用同一套欄位定義和資料充足標準。每次逐字問相同問題並非目標：已知答案可以重用；只問對當前決定有影響的缺項；用戶可估算、標未知、拒答或暫時略過。

財務策劃亦包括協助客戶逐步說清楚自己的財務全貌：收入、支出、資產、負債、保障、家庭責任、目標及取捨。這應是跨會談持續整理的工作，不應變成首次對話的一張必填清單，也不應因客戶尚未提供全面資料而停止所有有用的對話。顧問先了解當前問題，再按對方願意提供及當前分析所需逐步核對；資料不足時清楚說明可分析範圍和限制。

月度現金流以預算作為規劃基線，再於每月盤點時按同一分類記錄實際。預算與實際是不同資料種類：預算按指定生效月份延續；實際只記錄已結束月份的整月合計，不將月中累積與整月預算直接比較。分類表格可逐次補充，不要求一次填完；金額可以是估算或明確未知，空白不視為零。收入／開支的逐筆交易、完整財務 profile、長期 cashflow projection 和財務政策仍需各自的資料／審批契約。

不應將以下狀態混為一談：

| 狀態 | 意思 |
| --- | --- |
| 未詢問／未提供 | 尚未收到回答；不建立值 |
| 未知 | 用戶表示目前不知道，或資料目前不可得 |
| 不想提供 | 用戶明確拒絕該項；不應反覆追問 |
| 不適用 | 該欄不適用於用戶當前情況 |
| 估算 | 用戶提供大概值，保留估算確定度 |
| 假設 | 用於明確標示的方案，不是目前事實 |
| 已確認 | 用戶核對的事實；仍需保留來源和有效期 |

空白不等於零。資料完整度只對某一指定分析有意義，不代表整個家庭財務完整。

## 2. 分析類型與背景資料矩陣

「最低資料」是可設計訪談 gate 的候選清單，不是本文件批准的金融公式。高影響結論在財務政策及 golden cases 審批前，不應開放。

| 分析類型 | 要回答的用戶決定 | 可能的最低背景資料 | 依情況追問／方案資料 | V4 現況 |
| --- | --- | --- | --- | --- |
| 月度收支概覽 | 列出的收入與開支在指定月份如何對照？ | 用戶選定的分類預算基線、實際月份和範圍；未列分類仍未知 | 目前租金、育兒／教育費；按需拆分主要開支 | 新分類月度預算／實際 source flow 已加入；現有五欄 intake 仍是另一個有限單月分析入口。分類差額只作算術對照，財務政策及互動驗收仍待審。 |
| 搬屋租金比較 | 新租金對已列出的月度收支有何變化？ | 每月實收收入、目前租金、方案租金、其他主要月支出、育兒／教育月支出 | 搬遷生效月份、按金、搬遷費及新方案其他已知支出；這些不在現有五欄計算內 | 部分支援。現有候選方案只涵蓋月租與育兒／教育支出；購樓、按揭、按金及交易費不支援。 |
| 育兒／教育預算情境 | 不同照顧或教育安排對每月支出有何影響？ | 每月收入及支出基線、目前／方案育兒教育月支出 | 明確家庭關係或年齡觀察、開始月份、托兒／學校選項；不可由年齡猜生日或入學日期 | 只支援合併的每月 care_education 金額及相關租金情境；沒有學校費用週期模型。 |
| 置業與按揭情境 | 某個物業選項是否符合指定現金流假設？ | 經審批後才定義；候選資料包括成交價、首期、貸款額、年期、利率和時間口徑 | 交易費、按揭相關費用、持有成本、現有租住／債務及收入覆蓋 | 未實作購買、按揭、利息、稅費或借貸計算。不可由租金情境外推。 |
| 債務還款規劃 | 不同還款安排如何影響現金流和債務餘額？ | 各債務餘額、利率、最低供款、剩餘期限及有效日期 | 利率類型、費用、提前還款條款、優先次序 | 未有債務明細或還款模型；目前 monthly_commitments 只可收合計主要開支，不能支援債務策略。 |
| 現金儲備／流動性 | 在指定支出和事件下有多少可用現金、可維持多久？ | 帶日期的現金餘額、可動用範圍、相符期間的必要支出 | 受限制資金、一次性支出、明確收入中斷假設 | 只能按用戶明確要求記一筆現金觀察；不加總、不計算現金 runway。 |
| 資產負債／淨資產 | 指定日期和範圍內，列出的資產及負債合計為何？ | 各項餘額、估值日、貨幣、範圍、owner／payer、負債關聯和受限制狀態 | 流動性、抵押／質押、共有權等需先有明確政策 | 未有廣泛資產／負債 inventory 或淨資產計算。單一 Actual 現金觀察不可當成總資產。 |
| 轉工／停薪／育嬰假情境 | 收入變化期間，指定支出安排如何改變？ | 現況收入及支出、變動後金額、起始和結束日期 | 補償、假期收入、一次性款項、用戶指定的方案持續期 | 未有收入變動情境模板；現有月收入 fact 不等同可模擬職涯轉變。 |
| 投資供款／提取現金流 | 指定供款或提取安排如何影響預算？ | 既有供款／提取及有效月份，適用時包括明確列出的資產觀察 | 回報／通脹等只可作明確假設，並須獨立審批 | 延後；沒有投資資產、配置、回報或提款模型。 |
| 退休／長期目標 | 指定目標和假設下的長期資金路徑為何？ | 目標時間、支出、收入來源、資產、供款與期限 | 通脹、回報、稅務、退休金和提款假設 | 未實作退休可行性或 FIRE 日期；需獨立資料契約及專業審閱。 |
| 保險保障盤點 | 目前保單和家庭責任有哪些已知缺口？ | 受保對象、保障類型／金額、保費、期限、責任範圍 | 等候期、除外責任、保單條款和理賠條件 | 未實作；不能由資產或開支數字推出保障建議。 |
| 用戶目標與取捨 | 用戶最重視甚麼、可接受甚麼變化？ | 用戶明確說出的決定、優先次序或時間方向 | 可選替代方案及靈活程度 | Focus／筆記可作當次會談理解；完整結構化目標及跨 session 保存仍需另定契約。 |

以上是分析需要的候選地圖，不是一般家庭必須提供的欄位清單。平台應先確認分析種類，然後只開啟該種類的訪談藍圖。此文件的 embedded `goals[]` 代表本次分析中的目標訊號／候選，不是跨回訪保存的 canonical Goal；正式 Goal、revision 和 goalDiscoveryState 一律依 [domain contract](04-domain-and-calculation-contract.md) 處理。

## 3. 建議的共用資料字典

現有 intake 使用的五個 field ID 保持原樣：monthly_income、current_rent、target_rent、monthly_commitments、care_education。其他 ID 是本提案的未批准候選；未經產品與 domain 審閱，不應視為現有工具契約。

| 分組 | 候選 field ID | 型別／單位 | 何時詢問 |
| --- | --- | --- | --- |
| 意圖 | planning.decision_type、planning.priority、planning.time_horizon | enum／用戶文字／日期或相對期間 | 每次分析先從用戶意圖理解；只在答案影響後續路徑時追問。 |
| 家庭範圍 | household.scope_status、household.completeness_status、household.member_relation、household.member_age_observation | enum／關係／年齡觀察 | 僅當決定需要知道參與範圍或責任對象時；完整度須明確確認。 |
| 收入 | monthly_income、income.gross_monthly、income.other_source、income.valid_period | HKD 金額／來源類別／期間 | 現況現金流可用實收月收入；稅前收入或收入來源只在分析需要且契約已批准時收集。 |
| 住屋 | current_rent、target_rent、housing.deposit、housing.purchase_price、housing.mortgage_balance、housing.interest_rate、housing.term | HKD 金額／比例／月份或年期 | 租金比較只問相關租金；購樓／按揭欄位要等相應計算政策和表格獲批。 |
| 支出 | monthly_commitments、care_education、expense.category、expense.frequency、expense.valid_period | HKD 金額／分類／頻率／期間 | 目前只收合計主要月支出與合併育兒教育金額；拆項依賴分析模板。 |
| 債務 | liability.balance、liability.rate、liability.minimum_payment、liability.maturity | HKD 金額／比例／月份 | 債務專項分析需要；不能把 aggregate commitments 當作債務 ledger。 |
| 現金與資產 | actual.cash_balance、asset.balance、asset.valuation_date、asset.liquidity、asset.encumbrance | HKD 金額／日期／流動性狀態 | 現金觀察必須有用戶指定日期和範圍；其他資產需另有資料及計算政策。 |
| 投資 | investment.balance、investment.contribution、investment.withdrawal、investment.return_assumption | 金額／期間／用戶假設 | 只在相關投資現金流分析獲批後收集；不能當作投資建議輸入並直接推定回報。 |
| 保險 | insurance.coverage_type、insurance.coverage_amount、insurance.premium、insurance.end_date | enum／HKD／日期 | 只在保險盤點契約獲批後收集。 |
| 目標 | goal.description、goal.priority、goal.target_amount、goal.target_date | 用戶核對文字／排序／HKD／日期 | 目標由用戶提出；日期與金額未提供時保持未知。 |
| 偏好／假設 | preference.tradeoff、assumption.inflation、assumption.return、assumption.scenario_period | 用戶明述／比例／期間 | 偏好需由用戶回答；假設須標記來源、確定度及適用情境，不能當成事實。 |

### 每項資料共同 metadata

| Metadata | 用途 | 規則 |
| --- | --- | --- |
| fieldId、factId、subjectId | 說明是哪個欄位、哪筆資料及對象 | fieldId 由平台字典核准；subjectId 綁定本機家庭成員或 self，不由模型傳入身份。 |
| valueState、value | 表示已知值、未知、拒答或不適用 | 只有 known 可帶 value；未知、拒答、不適用不補零。 |
| type、unit、currency、period | 保留欄位型別、單位、幣別及有效期間 | HKD 初版金額用整數仙；頻率及月份不可只靠欄位標籤猜。 |
| certainty | confirmed、estimate、assumption、unknown 或 declined | 估算和假設不能升格成已確認事實。 |
| source.kind、source.sourceRef | 追溯使用者陳述、紀錄、文件或系統推導 | 保存 opaque reference，不把完整對話 transcript 或文件原文複製到 profile。 |
| collectionStatus | heard、needs_clarification、candidate、validated、saved、superseded、rejected | 「模型理解」和「平台保存」是不同狀態。只有 transaction 成功後才能顯示 saved。 |
| validFrom、validTo、observedAt | 區分現況有效期與實際觀察日期 | 相對日期不推算成確切日期；Actual observation 不代表整段期間的變化。 |
| ownerId、payerId | 財務資料歸屬追蹤 | 各最多一個值；未知保留 null；現有計算不按歸屬分攤。 |
| dataClass、persistenceScope | 隱私分類及只供本次／本機計劃的保存界線 | 分類名稱及 retention policy 仍需 privacy review；session-only 資料不得匯入持久 profile。 |
| schemaVersion、collectionProtocolVersion、calcPolicyId | 重現 schema、訪談規則及計算政策版本 | 計算結果綁定實際政策版本；未有批准政策不得填入假版本。 |

## 4. 建議的訪談藍圖執行規則

1. 從用戶當前的決定開始，不先收集完整資產負債資料。
2. 平台以 analysis ID 取得該分析的必需 field IDs、可選 field IDs、問題組及計算 readiness 規則。
3. 平台讀取該分析允許的現有資料摘要，只回傳有關欄位和狀態；不要把整份 profile 無條件放進模型 context。
4. 缺少可由用戶回答的必要欄位時，選擇最少且互相關聯的一組問題；說明用途，支援部分回答、估算、未知、拒答及略過。
5. LLM 提出候選值及來源 reference；平台驗證型別、單位、原句／資料來源、幣別、有效期間和衝突。
6. 確認符合當前欄位寫入政策後，平台保存並提供 receipt；方案值仍按 candidate / preview / confirm 路徑處理。
7. readiness gate 只允許在必需資料具備、來源狀態可接受、期間一致及 calcPolicy 已批准時呼叫分析。
8. 分析輸出必須列出 coverage、未知項目、假設、期間、政策版本和來源；資料不足時列出最值得補充的欄位，不輸出貌似精確的數字結論。

## 5. Profile Schema 與合成資料

Schema 檔是 profile metadata envelope 的提案，可表示會談中候選、已核對及已保存的 fact。它不代表所有 field IDs 都已核准，也不取代各 field 的 domain validation。`goals[]` 及其中的 `status` 只描述 profile snapshot／分析 intake，不建立或更新 canonical Goal。專用資料字典仍需為每個 fieldId 定義型別、單位、有效期間、敏感度、收集理由及可用分析。

合成 profile 範例以假資料示範：估算月收入、目前租金、承諾開支、一項未知育兒教育費和一個未確認方案租金。分析 readiness 因資料未知及 finance policy 尚未批准而顯示 blocked。它不應被拿來作真實家庭示例或金融 golden case。

## 6. 待確認事項

- 第一版準備支援哪些 analysis IDs；目前候選 profile 不等於批准的 roadmap。
- 每種分析由誰批准 required fields、資料期間、unknown/estimate 的使用規則和輸出限制。
- 哪些欄位可直接保存、哪些必須 preview/confirm、哪些只供當次分析。
- 完整 profile 的本機持久化及 Canvas 展示範圍；同意、session context、saved facts 和 backup 必須清楚分開。
- 金融資料的 data classification、retention、刪除和資料匯出語義。
- 每個高影響分析的 qualified reviewer、人工交叉核算案例和獨立 golden dataset。

