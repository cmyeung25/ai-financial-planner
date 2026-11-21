# 六個金融分析工具包：候選計算契約

- 日期：2026-11-18（香港）
- 狀態：已加入本機 catalog/domain 與 advisor runtime 的 analysis-only candidate；typecheck/build 通過，仍未完成本次 runtime 行為驗收，也未經獨立財務 reviewer 核准。
- 範圍來源：產品負責人要求逐一完成 `/toolkits` roadmap 中的六包。產品要求允許實作；本文件不將該授權解讀成金融審批。
- 實作：`src/domain/financial-toolkit-analysis.mjs`、`src/platform/capabilities.mjs`、`src/platform/tool-directory.mjs`、`src/platform/toolkit-directory.mjs`、`src/advisor/runtime.mjs`、`src/advisor/local-model.mjs`、`public/app.js`。

## 共通執行契約

- 每包提供一項明確命名的模型 capability。平台執行前檢查每個已提供數值是否有精確用戶原話摘錄，且摘錄中的 HKD 金額、百分比或期間與欄位值相符；第三者財務來源拒絕使用。未知欄位保持缺項。
- 支援首版幣別為 HKD。輸入金額轉成仙整數；百分比轉成 basis points；時長以整數月表示，原句若用年按 12 個月換算。利率以每月 `年率 / 12` 轉換，月度利息按仙四捨五入（half away from zero）。
- 結果包含輸入 hash、計算政策版本、原話來源、coverage 和限制。計算器只讀 typed input，不讀時鐘、storage、網絡或 LLM。
- capability 為 analysis-only。本次輸入／結果不保存為 plan fact、revision、scenario 或計劃備份；它們會隨本輪對話逐字稿依平台既有本機 transcript policy 保留。這不是「不留任何記錄」。目前也沒有六包的長期資料 intake form。
- `calcPolicyId`: `user-assumption-finance-scenarios-0.2.0`；`calcPolicyReviewStatus`: `pending-independent-finance-review`。程式中實作的算式是候選語義，不代表金融業慣例、產品條款或經 reviewer 批核的政策。
- 不產生 affordability、按揭批核、退休充足性、投資適合性、保險保障足夠與否、投資／產品推薦或預測保證。缺失來源、法定費用、稅務、MPF、物業升幅、未列債務與外部價格均不補值。

## 六包範圍與候選公式

| 工具包 | Catalog capability | 候選計算與邊界 |
| --- | --- | --- |
| 置業與按揭 | `finance.analyze_property_mortgage` | 由樓價減首期求貸款本金；固定年率按年率／12 得月率。供款額以整數仙二分搜尋，求可在指定期數內清還本金的最小固定月供；每月分列供款、本金、利息和餘額。比較期內列明每月持有成本、首期、成交費和用戶提供租金；本金與利息分列。只接受用戶明確標示全期固定／不變的利率，最長 360 個月；不估法定交易費、不推斷批核或負擔能力。 |
| 債務與還款規劃 | `finance.compare_debt_repayment` | 最多五筆結欠，月初按各自固定年率／12 計息、仙精度 rounding，再付用戶列明的最低還款，餘款按年率由高至低（avalanche）或結欠由低至高（snowball）分配。每次最多模擬 600 個月；負最低還款不足以覆蓋利息時保留實際餘額，不改付款或加新貸款。 |
| 投資資金流與配置 | `finance.project_investment_cashflow` | 最多五項投資，以用戶列明現值、月淨供款（可正可負）、年回報假設及期間逐月複利；先計月回報再計當月資金流。配置比例只用已完整輸入項目的現值作分母；提款令餘額跌至零時停止該項目，不推定借款或出售其他資產。 |
| 里程碑與退休 | `finance.project_retirement_milestone` | 退休前用現值、月供款和固定年回報逐月投影；退休支出扣除其他月收入後，按指定退休期和退休回報假設計算等額月提款的現值，再與投影值列差額。金額維持名義值，月供款於當月利息後加入；不含通脹、MPF、稅、未列收入或充足性結論。 |
| 保險、年金與逆按揭 | `finance.compare_financial_product_quotes` | 最多三份由用戶輸入的報價；按明列期間加總每月保費／付款、一次性成本、每月年金／提款和一次性收款，保障額獨立列示。缺任一期間／價格時只顯示已列欄位，不以保障額抵銷保費，不推論產品資格、保證或等價回報。 |
| 購買力與壓力測試 | `finance.run_purchasing_power_stress_test` | 將年通脹、年收入變動及年支出變動按年率／12 逐月複利，計指定期間後的名義月收支差額；再除以累積通脹因子列出以目前購買力計的差額。這是用戶輸入的情境，不代表宏觀預測或承受能力測試。 |

## 需要 reviewer 簽認的項目

1. 利率年化與月化、每期事件順序、rounding、月供的整數仙搜尋和最後一期處理。
2. 債務最低還款是否在利息入帳後支付；avalanche／snowball 同率排序及不足額處理。
3. 投資資金流入帳時點、資產耗盡停止點、配置分母的表述方式。
4. 退休提款的期初／期末時點、目標日資產價值與支出名義口徑。
5. 報價比較中「期間總額」可否顯示，以及不同產品欄位並列時的解讀風險。
6. 購買力實質值的通脹因子、收入／支出 shock 期間及負假設邊界。
7. 為各包建立人工核算 golden cases，並由獨立試算表或第二實作 cross-check；完成 source／built tool-routing 與 UI evidence review。

### 合成候選 reference vectors（未批准）

`test/financial-toolkit-candidate-goldens.test.mjs` 固定了六個合成輸入向量及預期輸出，用作工程回歸檢查和 reviewer 起點；這些案例不是 normative goldens，也不是 finance approval。輸入金額均為 HKD cents：

| 工具包 | 合成輸入摘要 | 固定輸出核對點 |
| --- | --- | --- |
| 按揭 | 本金 1,000,000；年率 1,200 bps；12 個月 | 月供 88,849；第一期利息 10,000；末期供款 88,847；總利息 66,186；餘額歸零。 |
| 債務 | 結欠 10,000；年率 1,200 bps；最低還款 2,000；無額外還款 | 每期利息 100、81、62、42、23、3；第 6 期清還；總利息 311。 |
| 投資資金流 | 現值 10,000；每月供款 1,000；年回報假設 1,200 bps；12 個月 | 按每月回報後加入供款的候選順序，期末值 23,950。 |
| 退休里程碑 | 目標日資產 1,000,000；距目標日 12 個月、年回報 1,200 bps；退休支出每月 100,000、退休回報 0 bps、期間 12 個月 | 目標日資產 1,126,825；列明提款期所需起始資金 1,200,000；在此假設下第 12 個月短缺 73,175。 |
| 產品報價 | 月保費 10,000、供款期 12 個月、一次性成本 100、列明保障額 1,000,000 | 期間保費 120,000；連一次性成本 120,100；保障額獨立呈現，不抵銷成本。 |
| 購買力情境 | 月收入 1,000,000；月支出 500,000；年通脹假設 1,200 bps；12 個月；收入／支出變動 0 | 期末名義月支出 563,413；折回現時購買力 500,000；名義與實質月結餘分開核對。 |

每個 reference vector 的數值都標示在工具政策 `pending-independent-finance-review` 下。`test-support/financial-toolkit-reference.mjs` 以 Number arithmetic 寫成有限範圍的第二套 reference implementation，並逐項與目前 BigInt domain implementation 和固定 vectors 比較；它只涵蓋這六個小型合成案例，不是完整獨立計算器或合資格 reviewer sign-off。Reviewer 仍須獨立重算、修正或拒絕每項事件順序、rounding 和輸出表述。

## 外部政策參考

- [HKMA Mortgages](https://www.hkma.gov.hk/eng/smart-consumers/mortgages/)（頁面修訂日期 2026-02-05）：提醒借款人留意貸款條款所列利息計法、供款安排和費用；利率可能變動，最終批出金額亦可能不同。該頁列出的香港物業按揭最長年期為 30 年。本工具據此將按揭期間上限設為 360 個月，但不計算銀行批核、DSR 或特定銀行產品。
- [IFEC calculator assumptions and disclaimer](https://www.ifec.org.hk/web/en/tools/calculator-widget/assumptions-and-disclaimers.page)：其計算器對投資、退休與信用卡還款使用明列的月度複利、支出、付款和最低還款假設，並提示結果不替代專業理財意見。本工具沒有套用 IFEC 專屬公式或最低還款規則；六包的候選假設仍需逐項 reviewer 批核。

## 成熟度記錄

工具目錄標記「分析版・獨立金融審閱待辦」。更新後的 runtime schema 及固定解說階段已接入；`npm run typecheck`（74 個 source modules）及 `npm run build` 通過。最近一次針對性工具測試結果記錄在前次工程狀態；本次 0.2.0 計算調整和 runtime schema 整合後沒有重跑測試。`test/tool-contract-propagation.test.mjs` 的歷史結果為 23/30 項通過，其餘七項是對話文案預期與目前「已記錄／資料區」等字眼不一致，與六包計算器無關。尚未完成獨立財務 reviewer 核准、人工 golden cases／第二實作交叉檢查、built/runtime 工具路由驗收，以及本次 CSS 更新後的瀏覽器驗收；Portless 清單在前次工作時沒有 North Star 服務路由可供檢查。這些不是完成證據；任何具體數值仍須標為候選情境結果，不能稱作已驗收或已批准的金融政策。
