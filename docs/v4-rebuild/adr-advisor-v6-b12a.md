# ADR — Advisor Autonomy V6，維持實驗狀態

本機 Qwen4 Low。沿用 Execution Plan、原有寫入驗證及平台摘要。V6 在 advisor_evidence 階段讓模型撰寫整段顧問文字，由 local-model Adapter 編碼。V5 及 Execution Plan 必須同時啟用；NORTHSTAR_ADVISOR_AUTONOMY_V6=guarded 使用文字規則整段檢查，free 只供本機隔離合成測試。未設定即回復原有路徑。沒有 Schema 變更或切換正式預設。

不採用兩個候選作預設。free 可能覆述未採納的金額並自行計算，guarded 的詞彙及數字規則連編號亦會攔截，且不能證明語意真實。保留測試結果供下一步評審。優先診斷多項提案被拒及衝突值進入回答，考慮將已接受的證據與操作歷史分開，單獨驗證。

[逐輪完整結果](evidence/qwen4-v6-b12a/comparison.md)｜[數據](evidence/qwen4-v6-b12a/scores.json)

從 repo root 執行 node --test test/advisor-v5.test.mjs test/advisor-v6.test.mjs，8/8。Live 在 docs/v4-rebuild/evidence/qwen4-v6-b12a 下順序以 node 執行各資料夾 run.cjs 加累計輸入參數，A、B、初版 C、D、修正版 C2。平台組另執行同資料夾 verify.cjs。退出碼 0 只代表執行完畢，issues 仍須逐項評分。每輪一份 trial-Plan-afterN.json，平台另有 eventsN、verified.json。compare.cjs 彙總。不可在相同目錄重跑。npm.cmd run verify 退出 0，13/13 步，497 單元測試。[回歸證據](evidence/test-runs/full-verify-2026-12-18T18-35-38.232Z-7d7e4c2a-c0ed-4f87-ba6b-c88b8c0f5db3)。未做 Browser 驗收。
