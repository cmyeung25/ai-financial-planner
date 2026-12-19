# ADR — Advisor Autonomy V7，保留為本機候選

採用 Execution Plan。啟用條件為 local-openai-compatible、NORTHSTAR_EXECUTION_PLAN_V1=1、NORTHSTAR_ADVISOR_AUTONOMY_V5=1、NORTHSTAR_ADVISOR_AUTONOMY_V7=1，驗收沿用 V3，V6 關閉。關閉 V7 並重啟即可回復原設定，無需資料遷移。

- src/advisor/execution-plan.mjs 將可唯一配對的多項事實映射至當輪原文，模型選欄位 ID，沿用原驗證。不唯一時用一般契約。src/advisor/runtime.mjs 記錄拒絕類型，暫緩需模型附當輪片段，未證明引用即有暫緩語意。
- src/server.mjs 讀取有對應回條的已存項目，src/platform/advisor-v7.mjs 與 src/advisor/execution-messages.mjs 分離兩階段。只保留必要的提問與主題記憶，非完整顧問歷史。顧問端遮蔽阿拉伯數值，平台展示金額及操作結果。中文數詞未完全遮蔽。src/platform/advisor-autonomy.mjs 路由至 V7，src/advisor/local-model.mjs 不再走 V6 文字包裝。以完整解釋與問句個別檢查，仍有句子裁剪、簡繁混用與無據推論風險。
- node --test test/advisor-v?.test.mjs 通過 13 項。npm.cmd run verify 通過 13/13 步。詳見 [完整回歸](evidence/test-runs/full-verify-2026-12-18T23-18-41.165Z-1513df11-622d-4517-992f-49edd4de704b)及 [15 輪逐字對照](evidence/qwen4-v7-ec81/comparison.md)。同一組案例重複開發驗證，未證明陌生家庭泛化。維持 opt-in。
