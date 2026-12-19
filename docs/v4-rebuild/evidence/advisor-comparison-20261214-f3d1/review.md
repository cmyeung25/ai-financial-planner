# 顧問回答與操作對帳｜2026-12-14

本次為未提交的工作樹，HEAD 8047f2f016800dc1f62c06da82411a93e94ca6b7。候選 SHA-256 為 0338aa60983151cb8a1ddc831b0aa73aa5877a6baafad7f8b8c0689d8d7cb377。未呼叫 Live Provider。

## 權責與驗證

在既有 Strict、V1、Minimal 與 Advisor Answer 路徑，顧問選擇要讀取的月份、解釋順序、建議及下一個問題。新增 variance 區段讓模型決定把差額放在哪裏。平台依當前版本、有效預算、同月實際和回條重建分類比較。數字來自 buildMonthlyCashflowOverview。沒有同月實際或適用預算時，差額留空。幣別不一致時不換算。沒有增加推理步驟。

auditAdvisorOperations 只觀察，不授權寫入。它比對本輪新增回條、工具結果及有效記錄，附上訊息位置、工具呼叫 ID、實體 ID、回條和版本。對明示的方向、分類、預算或實際、年月作相容性檢查。同額仍有多個可能時標示 ambiguous，遇到明顯衝突則提示用戶核對。這項比對無法保證未明示的語意完整，並且在操作之後執行，不會自動撤銷已保存的錯誤。

## 可重查證據

- [HTTP 逐輪記錄](../actual-http-95cc5f1e-0dc9-4add-abae-44a115c8a3b9.json) 由 NORTHSTAR_E2E_PORTLESS_PORT=15479 下的 node test-support/actual-advisor-http.mjs 產生。退出碼 0，4/4。模擬模型經真 HTTP、SSE、Conversation 及 Store。寫入、重送、無提交卻宣稱保存、唯讀比較依序執行。最後一輪只顯示實際 HKD 690，指出缺少預算，沒有改寫版本。
- [離線重播](offline.json) 使用 node docs/v4-rebuild/evidence/advisor-comparison-20261214-f3d1/replay.mjs，退出碼 0。使用原有 12 輪合成 Live 記錄與手動指定的回答選項，沒有重新提交操作。19 個金額位置中，16 個對應本輪操作，2 個是第六輪既有金額，1 個是第十二輪漏記。此重播無法證明 Astra Low 會選用新增工具。重跑前需另選全新輸出位置。
- [回歸摘要](../test-runs/full-verify-2026-12-14T11-23-58.932Z-eab7aca8-b9db-45a5-8212-cc689bee012c/summary.json) 以 npm.cmd run verify 執行。詳細命令與退出碼見摘要和同目錄日誌。

## 尚未驗證

Live 模型自主選擇、新回覆自然度、Token 用量、瀏覽器呈現未驗證。比較只涵蓋工具讀取並可核對的支出。模型可組織受控內容，未開放任意文字作為保存或計算證據。現有 operationAudit 跟隨回合結果，Conversation 保存文字，未增加長期審計資料庫。直接月度實際寫入還要求 V2、已完結月份、可辨識的單一港元分類及原文。相同金額不能證明同一筆交易。
