# P11 置業與按揭工具包提案

- 日期：2026-11-18（香港）
- 狀態：原提案；2026-11-18 產品負責人已要求逐一完成六個 roadmap 工具包。新的 analysis-only candidate 已加入 catalog；獨立金融審批與工程驗收仍未完成。
- 背景：產品負責人提出把買樓支援進一步拓展到平台工具清單。以下原提案記錄新增工具前的建議方案；目前 runtime 狀態由下方更新記錄及第 15 號契約描述。

> **實作狀態更新：**本提案的分階段文字記錄的是新增工具前的建議 gate；目前程式碼採用受限、session-only 的固定利率按揭情境計算。現行欄位、公式、來源驗證及尚未通過的金融審批 gate，以 `15-financial-toolkit-analysis-contract.md` 為準。這項產品範圍決定沒有替代獨立財務 reviewer 簽認。

## 目前邊界

目前核准的 `family-budget-v2` 只收集家庭月收入、目前／目標租金、主要月支出和育兒／教育費；現有月度方案只可改變目標租金及育兒／教育費。它不代表物業或借貸資料模型。

家庭預算 Current 仍沒有物業資料欄位，也不能把買樓資料塞進租金欄位。另有一項獨立 session-only candidate 可按用戶提供資料計算固定利率供款表、列明持有成本並與租金現金流對照；不寫入 Current、也不能據此判斷是否負擔得起。實作狀態見 `15-financial-toolkit-analysis-contract.md`。

## 工具包目標

用戶以自然語言表達「想評估某個置業安排」後，模型可從 catalog 選用一組封閉、有型別的能力；平台負責欄位契約、來源、權限和呈現；所有金額及供款結果由版本化 domain logic 計算。目錄應清楚標示每項能力的用途、需求資料、資料狀態、確認方式、證據類型和限制。

工具應支援租住與置業資料並存，避免把物業等同唯一住房選項。模型不得自行計算供款、交易費、稅項、利率壓力結果或 affordability 結論。

## 候選能力清單

以下名稱是討論用的候選 ID；落實時可依 repo 現行命名慣例調整。每項在其驗收門檻完成前都不得進入可執行 runtime allowlist。

| 候選工具 | 類型 | 責任與輸出 | 執行界線 |
| --- | --- | --- | --- |
| `canvas.present_property_purchase_form` | session-only / form | 呈現平台簽發的置業資料表；欄位只能由批准 schema 決定。 | 不計算、不保存 Current；支援估算、未知、略過和對話更正。用戶明確要求納入長期計劃時，另走審閱／保存流程。 |
| `planning.get_property_coverage` | read | 回報目標分析需要哪些已知、估算或缺失資料，以及每個缺項阻礙的輸出。 | 不把空值當零；不判斷用戶是否適合買樓。 |
| `finance.analyze_mortgage_cashflow` | deterministic analysis | 以明確貸款本金、年期、利率假設、供款開始時間及還款規則，產生本金／利息分列的月供表和剩餘本金 evidence。 | 不送模型計算；固定 `calcPolicyId`、輸入 hash、source facts 和版本。金融政策未簽認前不得啟用。 |
| `finance.compare_housing_options` | deterministic scenario analysis | 對照用戶指定的租住／置業選項，分列月度收支、初始現金需求及已明列的持有成本。 | 只有資料覆蓋足夠時才回傳對應 evidence；不得把有限月度現金流包裝成「負擔得起」或銀行批核預測。 |
| `evidence.explain_housing_analysis` | read | 顯示計算用了哪些已保存事實、臨時假設、版本和缺項。 | 只引用該項 evidence 的來源；不得新增或猜測數字。 |

若實作後發現分析只需一次 session draft，應沿用現有 Canvas draft lifecycle；不要為了工具包建立第二套表格、candidate 或保存交易流程。

## 分階段範圍

### 第一階段：資料與覆蓋狀態

- 先由產品負責人確認首版是否限定香港、以港元計算，以及首版要回答的決定（例如「指定假設下每月現金流如何變化」）。
- 只收集完成該決定所需資料；金額有 currency、scale、certainty、source、effective date/month 和適用範圍。未知保持 unknown。
- 置業與現有租金、債務、其他每月支出分開保存。首期或成交費是一次性資金需求，不可併入月度開支。
- 首期、貸款額及樓價若同時提供，平台驗證其關係並保留來源；不一致時要求釐清，不自動挑一個覆蓋其他值。
- 第一階段只收集、校驗和說明 coverage，不顯示推算的月供或總成本。

### 第二階段：按揭 schedule

需先書面定義並獲審批：年利率及月利率換算、複利／攤還方式、付款時點、供款期數、利率固定或變動假設、費用處理、日期邊界、精度和 rounding。v1 可只支援一個明確固定利率假設；不得默認利率未來不變而不在 evidence 中揭示。

輸出至少分列每期供款本金、利息、總供款和剩餘本金。本金減少是負債變化，不是生活開支；利息與其他費用依批准語義計入現金流。供款計算不得自動推斷資產增值或 equity 的可用流動性。

### 第三階段：持有成本與租買情境

- 用戶提供的管理費、差餉／地租、保險、維修等須按實際欄位分類、注明頻率和來源；未知不可當零。
- 買入初期現金需求、月度 recurring cost、貸款本金、利息及資產／負債變化各自呈現，避免重複扣減。
- 只比較用戶指定的期間和資料；不加入未提供的樓價升幅、投資回報、通脹、出租收入或未來利率路徑。
- 香港印花稅或其他法定費用在來源、適用條件、日期與版本未經核實及審批前，只可由用戶提供金額；工具不可自行套用舊稅率或猜資格。
- 若要回答流動性或整體 affordability，另需批准資產可用性、家庭範圍、現金緩衝和缺資料時的輸出政策；只比較月度結餘不足以回答該問題。

## Domain 與工具邊界

- `canvas.*` 負責呈現固定欄位及草稿 lifecycle，不含金融公式。
- `planning.*` 只回報欄位 coverage 和狀態，不負責補值或下結論。
- 新增的純計算模組建議放在 `src/domain/`，接受完整 typed input，回傳帶 `calcPolicyId`、來源、coverage、limitations 和 deterministic evidence 的結果；不得讀 UI、時間、storage、網絡或模型。
- `src/platform/capabilities.mjs` 只驗證權限／來源／版本並呼叫 domain；catalog 列出的能力必須有實際 handler 和輸入 schema。未實作的候選工具只留在此提案，不放進可執行 catalog。
- `src/advisor/runtime.mjs` 負責依模型選擇授權能力和轉呈 typed 結果，不以買樓關鍵字作能力閘門，不替 domain 計算。
- 建議沿用 session analysis、scenario evidence、Canvas source navigation 和既有明確確認模式；不新增遠端服務、帳戶或雲端同步。

## 正式金融輸出與擴大範圍前的 gates

1. 產品負責人確認首版決策問題、地域／幣別、最低資料集合、租買比較期間及明確不提供的結論。
2. 完成 property／mortgage event semantics 決策表：樓價、首期、貸款提款、每期本金、利息、一次性費用和 recurring ownership costs 的事件分類。
3. 由適合的獨立財務 reviewer 批核利率、攤還、日期、費用、稅項（若納入）、精度、rounding 和負擔能力邊界；法定費用需要可追溯且具有效日期的可靠來源。
4. 建立人工核算 golden cases，並以獨立試算表或第二實作 cross-check；覆蓋零利率、短／長年期、rate changes（若支援）、提前／延後付款、四捨五入及無足夠現金等邊界。
5. domain goldens 通過並完成 source/built E2E、模型工具路由、金額／來源追溯和缺資料驗收後，才擴大正式 tool schema、Canvas intake 或可保存的計劃流程。

## Trade-offs 與暫不包含

- 先做 coverage 和固定假設貸款 schedule，能讓工具清單逐步揭露真實可用能力；若一開始加入自動印花稅及 affordability，會同時引入高變動的法規資料和未獲批的政策。
- 首版不處理銀行預批／批核、利率產品推薦、轉按、margin lending、稅務或法律建議、物業估值／升幅預測、投資回報、出租投資回報、保險、稅務優化或無資料支持的 affordability verdict。
- 原提案撰寫時沒有改動 runtime，也沒有宣稱 P11 finance review 已完成；後續實作狀態另見下節。

## 2026-11-18 實作更新

`finance.analyze_property_mortgage` 已加入本機 catalog，與按揭相關數字逐項綁定用戶原話，結果不保存到 Current。它以固定年利率按年率／12、仙精度月息及整數仙固定供款候選規則生成 amortization schedule；只支援最多 600 個月，未加入法定費用估算、利率變動路徑、樓價預測或 affordability 結論。此能力仍屬 `pending-independent-finance-review`，並未執行此次變更後的測試或 runtime 驗收；review gate 仍有效。
