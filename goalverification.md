請根據目前 Repository、G01 原始目標及實際執行紀錄，製作供外部架構評審使用的完整 Snapshot & Execution Report。

報告必須自包含，假設評審者無法讀取 Repository 及之前的 Codex 對話。

包括：

1. Goal ID、目標、範圍、起始及目前 Commit。
2. 完成狀態：COMPLETE / PARTIALLY VERIFIED / INCOMPLETE / BLOCKED。
3. 最新實際架構、Mermaid 圖及主要檔案結構。
4. 所有重要程式變更、Before/After、原因及架構影響。
5. 技術決策、替代方案及偏離原目標的修改。
6. 實際測試命令、通過及失敗數量，區分 Offline、Live、Backend、Browser 測試。
7. 成功及失敗的合成案例，附 Trace、Tool Receipt、持久狀態及回覆證據。
8. 逐項 Definition of Done，標記 PASS / FAIL / NOT VERIFIED。
9. 現有特例、固定回覆、技術債、未確認根因及剩餘風險。
10. 模型設定、實際呼叫次數、配額及耗時；未知數據標記 unavailable。
11. 資料兼容性、回退方法及驗證結果。
12. 下一個建議 Goal、原因、依賴及驗收標準。
13. 供評審使用的主要 Source、Function、Test 及 Commit Reference。

明確區分歷史證據、本次實測、推論及未驗證事項。不得降低原有驗收標準或捏造結果。

使用繁體中文，保留英文技術名稱。保存報告至現有 docs/v4-rebuild/，並在對話輸出完整報告。

不要修改程式，不要自行開始下一個 Goal，等待外部評審。