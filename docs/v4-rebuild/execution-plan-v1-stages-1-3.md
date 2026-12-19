# North Star V4 ｜ Execution Plan V1 階段一至三

2026-12-15 · 架構決策與本機合成驗收 · 候選路徑，預設關閉。開發基於 8047f2f016800dc1f62c06da82411a93e94ca6b7 及現有未提交工作。此 commit 單獨不等於測試版本。

## 決策

保留 Full、SK1。新增獨立選項讓模型一次提出有限、具型別的操作序列。平台沒有執行模型產生的程式、SQL 或自由 API。先以已結束月份實際開支加家庭資料查閱及收支比較驗證可行性。這個範圍可在兩次模型決策之間完成多步工作，仍須逐步授權。未採用自動按用戶文字分類的路由。

~~~mermaid
flowchart TD
  U[用戶當前訊息] --> M[模型選擇計劃、直接回答或展開工具]
  M -->|展開一次| F[原 Full 路徑]
  M -->|計劃| V[權限交集與完整步驟結構驗證]
  V --> R[既有 Runner 逐項呼叫 Capability]
  R --> S[Store V14 / Receipt / Revision]
  S -->|成功並有下一項| R
  S -->|完成| C[精簡證據與最新缺口]
  C --> A[模型組織解釋及追問，沒有工具]
  A --> H[平台核對資料與計算、限制陳述]
  R -->|中斷| H
  H --> T[Conversation v3 / SSE / Canvas]
~~~

### 階段一 ｜ 執行

- src/advisor/execution-plan.mjs 的 planContract 從本輪可見權限建立 advisor_execute_plan 及 advisor_expand_tools。前者最多四個不同能力，受原有十步上限約束。支援 cashflow.record_monthly_actual、financial_facts.list、cashflow.get_monthly_overview、planning.get_coverage。只容許一次寫入且必須在第一步。整份結構先驗證，業務判斷仍在各能力執行時驗證。
- src/advisor/runtime.mjs 的 createFrameworkModel 保留每步 SDK tool call、獨立 ID 和平台檢查。下一步讀取直接由佇列發出，沒有額外模型推論。原有診斷開啟時記錄計劃決策、後續步驟和停止事件。第二次模型決策不開放工具。模型若在起步選擇 expand，會多用一次模型決策，然後交還原 Full 規則及上下文。沒有在部分寫入後自動切換或重播。
- src/platform/capabilities.mjs 對該路徑的實際開支加上對話開始版本檢查，包含空計劃的 null。沿用原始文字、月份、分類、幣別、明確拒寫、重送及寫入時的版本核對。步驟非跨工具交易，已保存項目不因後續失敗而撤銷。此版本未支援任意多筆寫入或跨步運算式。

### 階段二 ｜ Context

src/advisor/chatgpt-plan.mjs 為兩次決策分別建立精簡指令。新路徑只帶最近四則訊息、當前訊息、香港日期、工作階段與必要結果，省略完整工具目錄、長期記憶和先前分析。財務事實保留最近十二項，月度收支只取有資料的首十二列，超出會標記 truncated。識別碼、收據及來源原文留在平台核對，仍須注意當前訊息和近期對話本身包含用戶資料。較早的指涉、偏好及未支援的寫入需由模型及早選擇 Full。歷史裁剪存在漏判風險，未保證 Token 上限。

### 階段三 ｜ 顧問回答

模型可用 order、lead、steps、explain、guide、next、why、ask 組織回應，按當前資料缺口選擇一條問題，或選 none。src/platform/advisor-answer.mjs 及 src/server.mjs 使用實際記錄、Receipt、版本及平台月度計算來呈現。支援退休生活費的下一步，處理相同實際開支重送後再查詢的情況。仍保留 Strict 限制，問題及建議只接受受限語法，無法保證任意自然語言回答。未改資料格式或預設模型。

## 實測

1. node --test test/execution-plan.test.mjs 通過 3 項。涵蓋旗標、未授權操作、無效尾步、步數限制、證據裁剪、引用拒寫、過期版本、首步成功後讀取失敗、顧問階段再次要求工具。中斷案例保留一筆正式記錄和相符收據，沒有繼續月度查詢。
2. node --test --test-name-pattern="execution plan" test/chatgpt-plan.test.mjs 通過 1 項。真實 Adapter 序列化，完全模擬 fetch、登入及回覆，兩邊指定 gpt-6.3-astra / low。同一空白 Store 起點、同一訊息、相同三項操作、同一回答指示。兩邊保存一筆交通實際 HKD 690，核對收據所指記錄。以下為 JSON UTF-8 bytes，包含工具序列化。模擬 Usage 無效，不計作真實用量。

|路徑|各次工具數|每次 tools bytes|各次 request bytes|合計 bytes|
|---|---|---|---|---:|
|Full|64 × 4|67,132 × 4|76,951 / 78,329 / 78,243 / 86,267|319,790|
|Execution Plan|2 / 0|1,970 / 2|4,086 / 2,436|6,522|

單例請求體總量減少約 98.0%，最大單次請求從 86,267 降至 4,086 bytes。包含整套指令及目錄的變化，不能把改善單獨歸因於佇列。無法推斷其他意圖的節省比例。

3. PowerShell 執行 `$env:NORTHSTAR_TEST_EXECUTION_PLAN='1'; $env:NORTHSTAR_E2E_PORTLESS_PORT='15479'; node test-support/actual-advisor-http.mjs`，退出 0。隔離 Portless HTTP、真 LocalStore、模擬模型，12/12 通過。各輪 SSE 最終回覆、持久化 assistant 及重新查詢 Conversation 的核對見 [逐輪證據](evidence/actual-http-b76d92af-9c4b-4d08-a6f4-39ba56dc760e.json)。第 1、2、4、5、10 輪用計劃完成，各兩次模型決策。其餘七輪由腳本指定展開 Full，包括淡季收入、預算更正、分類分配等。腳本也測試無工具卻聲稱已保存的拒絕。這不是模型自主選對路徑的證明。

首輪合成訊息「上個月即 2026 年 11 月交通實際花咗 HKD 690，預算不變。退休生活費點樣檢視？」先記實際，再查事實和月度收支。首輪實際回覆如下。

> 更新後，計劃中有以下記錄。
>
> 2026-11 實際開支｜交通 HKD 690。
>
> 2026-11 比較｜交通 缺少當月適用的預算。
>
> 可以先看看退休後有哪些固定收入，再對照每月必要開支。
>
> 方便檢視退休後的生活費，每月可用收入大概有幾多？

下一輪重送同額，版本不變，顯示「實際開支跟現有記錄相同，毋須再改。」沒有再次追問。

4. `npm.cmd run verify` 退出 0，[13/13 通過](evidence/test-runs/full-verify-2026-12-15T01-46-45.479Z-c26428d6-a615-4c64-b363-c8220990c310/summary.json)。[單元測試及請求體對照](evidence/test-runs/full-verify-2026-12-15T01-46-45.479Z-c26428d6-a615-4c64-b363-c8220990c310/2-unit-tests.log) 共 453 通過、0 失敗、0 跳過，已包含上述四項新增測試。H2C 原有對抗測試 10/10，屬原路徑回歸。另有跨輪澄清、H1、Actuals、Consent、合成連線、建置及建置後驗收。12 輪 HTTP 證據 SHA-256 為 9B15D7A2564F7E87FC4F2F40C55ABA219A07B356DF46B759A340DC6A599DE5CE。

## 啟用及回退

NORTHSTAR_EXECUTION_PLAN_V1、NORTHSTAR_HARNESS_MINIMAL_CONTEXT、NORTHSTAR_HARNESS_RELIABILITY_V1、NORTHSTAR_COMPACT_ADVISOR、NORTHSTAR_ADVISOR_ANSWER、NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 全部精確設為 1。NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE 為 shadow 或 disabled。使用 strict，關閉 NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1 及 NORTHSTAR_SKILL_HARNESS_V1。只適用於有起始版本的 ChatGPT Plan 或腳本一般意圖輪次。健康資訊 executionPlanV1 表示設定符合，個別輪次仍可能走 Full。移除 NORTHSTAR_EXECUTION_PLAN_V1 並重啟即可回退，已寫入記錄保留，不需遷移。

Live、Browser 視覺驗收、真實 Token、費用及延遲均未測。本次沒有啟動第四階段。若日後另行授權，應以相同合成家庭逐輪比較 Full、SK1、Execution Plan，計入展開回退、重試及 Numeric Repair，驗證資料完整性、回答質素及實際總成本後才考慮預設啟用。
