# Execution Plan V1 ｜擴展財務訪談與修正退休追問

2026-12-15。承接 [三組 Live 對照](evidence/astra-trio-20261215-b8d7/report.md)。本次僅作本機測試，沒有外發財務對話。保留原有 opt-in，沒有替換預設模型或修改正式計劃。

## 設計決定

- 模型提出一份有序計劃，第一步最多一個寫入批次。此次新增 financial_facts.prepare_batch 與 cashflow.record_monthly_budget_batch，保留上月實際、事實查閱、月度收支及覆蓋查閱。每項能力最多一次，沿用十步上限。跨類寫入、待整理用途、需舊對話或自訂標籤的任務，提示模型先選 advisor_expand_tools。模型若已經選錯或被拒寫，平台不會自動重播。
- 模型只選收入或現金欄位、開支類別和原文。平台從原文取得幣別、金額及單位，保留淡季收入與一般月入的單位差異。寫入前核對當前對話、來源、起始版本，寫入後核對收據，回覆再由 Store 核對。未提供幣別、原文不完整、遺漏其他帶數字的分句等情況可被拒絕。這是保守的來源檢查，不能證明每種說法都能正確理解。
- 退休必要生活費和單項開支分開判斷。模型選擇 retirement 時，單筆交通費不再令平台換成收入問題。保留近期問過的問題去重。若已有整體月支出，仍可能隱藏退休追問，整體月支出未必等於退休必要生活費。顧問仍經 Strict 驗證。
- 第一輪只提供操作選擇及文件查詢指引。完整顧問回答格式和最新缺口留待第二輪，避免重複發送。

## 可重現證據

|量測|舊版 Execution Plan|本版|
|---|---:|---:|
|12 輪腳本直接走計劃|5|11|
|由腳本選擇展開 Full|7|1|
|同一三步案例的模擬請求數|2|2|
|首輪工具 JSON bytes|1,970|3,355|
|兩次請求合計 bytes|6,522|7,475|

對照 [原版測試](execution-plan-v1-stages-1-3.md) 和 [新版 HTTP 證據](evidence/actual-http-20dfed7f-45ee-4121-ad47-d09f70433626.json)。這是腳本指定操作能否執行的覆蓋範圍，並非真實模型的命中率。新版為擴展欄位及驗證付出額外 953 bytes。同一測試 Full 為 319,790 bytes。模擬 gpt-6.3-astra / low Adapter，實際 Token、延遲、模型理解及整段會話成本未驗證。

1. `node --test test/execution-plan.test.mjs test/advisor-interview.test.mjs test/chatgpt-plan.test.mjs` 聚焦測試 31 通過，退出 0。最後新增的預算拒寫斷言由完整回歸覆蓋。驗證本人、伴侶收入和現金的獨立金額與 Receipt、重送、過期版本、引用拒寫、退休追問及不重問。
2. `$env:NORTHSTAR_TEST_EXECUTION_PLAN='1'; $env:NORTHSTAR_E2E_PORTLESS_PORT='15479'; node test-support/actual-advisor-http.mjs` 退出 0，12/12。真 HTTP、LocalStore 和 SSE，模型為腳本。11 輪各兩次模型決策。第 3 輪保留展開後無工具卻虛報保存的反例，沒有新增資料。第 8–9 輪交通預算由 HKD 1,450 更正為 HKD 1,550，只保留一筆有效交通預算。第 12 輪平台計算家用與交通預算相差 HKD 3,250。

首輪實際顯示片段「可以先看看退休後有哪些固定收入，再對照每月必要開支。」「方便檢視退休後的生活費，退休後每月必要開支大概有幾多？」這證明指定問句可通過平台，尚未證明 Astra 會自行提出。

3. `npm.cmd run verify` 退出 0，[完整回歸 13/13 通過](evidence/test-runs/full-verify-2026-12-15T03-56-10.842Z-8c77d5e8-f77c-4600-8258-f4fca6804482/summary.json)，[單元測試與請求大小](evidence/test-runs/full-verify-2026-12-15T03-56-10.842Z-8c77d5e8-f77c-4600-8258-f4fca6804482/2-unit-tests.log) 455 通過、0 失敗、0 跳過。原路徑 H2C 10/10，跨輪 Scope 10/10。沒有另跑 Browser 視覺驗收。

## 程式與回退

主要改動在 src/advisor/execution-plan.mjs、src/advisor/chatgpt-plan.mjs、src/platform/capabilities.mjs、src/platform/advisor-answer.mjs。測試位於 test/execution-plan.test.mjs、test/advisor-interview.test.mjs 及 test-support/actual-advisor-http.mjs。移除 NORTHSTAR_EXECUTION_PLAN_V1 並重啟可回原工具路徑。共用退休缺口修正仍會保留。Store V14、Conversation v3 無需轉換。下一步可另行授權使用同一合成情境及新家庭做 Live 對照，重點核實選擇計劃、漏項、回退成本、退休追問與重送。
