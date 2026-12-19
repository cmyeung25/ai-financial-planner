# 顧問回答、同輪操作與核對紀錄

2026-12-14 · 四家庭 Live 已完成 · 其後的追問與收入歸屬修改僅完成離線驗收

## 驗收範圍

核對資料在 Strict、V1、Minimal、Advisor Answer 路徑產生。直接記錄實際支出還需 V2。模型可在回答計劃中選擇段落、問題、比較與文件，也可用 guide 組織受限中文建議。平台只接受可完整解析的建議句，最多三個分句，涉及的主題必須符合當輪證據或一般文件指引。數字和操作狀態不由 guide 提供。未知、夾帶保存聲明或未獲證據支持的句子會被捨棄。這仍是有限文法，不能代表開放式語意核實。

## 實際證據

- [追問與歸屬修改後完整回歸](evidence/test-runs/full-verify-2026-12-14T12-22-06.670Z-7c351e13-0455-47f9-905c-39d3d0f554ff/summary.json) `npm.cmd run verify` 退出 0，13/13，444 項單元與 10 個 H2C 對抗案例通過。此結果取代下方早期「未重新執行完整 verify」的狀態。
- [首輪預期](evidence/advisor-first-turn-20261214-7c35/expected.json) 與 [離線評分](evidence/advisor-first-turn-20261214-7c35/score.mjs)。在儲存庫根目錄執行 `node docs/v4-rebuild/evidence/advisor-first-turn-20261214-7c35/score.mjs` 退出 0。舊四組首輪資料與回覆一致，舊模型選項為 UNKNOWN。下次需另行授權，核對 requested 與 rendered，並人工評估可見問題的相關性及顧問說明。首輪結果不能推論多輪去重或追問承接。

- [四家庭 Live 重測](evidence/astra-four-20261214-f6e2/report.md) 已於下列早期測試後完成。後續追問及歸屬檢查尚未再次 Live。12/12 財務符合預期，首輪精準追問 1/4。
- [追問選項離線重播](evidence/gap-scripted-f5d0f049-ba14-40fd-8e30-2d377aaf5cea.json) 使用四個首輪的實際 Store 和工具輸出，另由腳本指定 next。四個問題均能呈現。新 responseSafety.questionDecision 區分模型選項、渲染時可用選項及呈現結果。不能反推舊模型選項。九輪 [HTTP 核對](evidence/actual-http-210a69fd-6697-4a83-a013-3881b858fd32.json) 退出 0。
- [收入歸屬離線核對](evidence/owner-audit-0cf83ec2-af6b-4f90-bd3d-c01a6ba2dd8b.json) 將十二輪舊 Live 的工具及 Store 證據交給新版 auditAdvisorOperations，所有 observations 和 entries 保持一致。另有合成反例，兩筆同額薪金明示本人及伴侶，回條排序相反，修正前未能對應，修正後正確對應。未明示時同額保留歧義。只檢查局部明確標籤，不能涵蓋省略主語或所有聯合收入語意。核對不會改寫或回滾財務資料。最新 node --test test/*.test.mjs 退出 0，444/444。未重新執行完整 verify 或 Browser。

- [最新完整回歸](evidence/test-runs/full-verify-2026-12-14T11-54-18.681Z-5df771d4-8a35-4a1c-b6be-982071489913/summary.json)。元與分修正後執行 `npm.cmd run verify`，退出 0，13/13，441 項單元通過。以下九輪 HTTP 為獨立命令。
- [九輪 HTTP 含改口](evidence/actual-http-2e379dc4-cfce-4592-bc28-c6d66836cda1.json)。沿用六輪命令，退出 0。第九輪改交通預算為 HKD 1,550，核實唯一現行預算、Record ID 及版本改變、淡季收入 ID 不變，SSE 與持久對話一致，回覆不再提舊預算。這是 Scripted Runtime，無 Provider 派送，未作新瀏覽器驗收。

- 跨輪調整後 `node --test test/*.test.mjs` 退出 0，440 通過。其後加上元及分的核對測試，Focused 84 項通過。
- [八輪 HTTP 證據](evidence/actual-http-60c87982-b737-48ce-8ce1-cccd028c82a0.json)。沿用下方六輪命令，退出 0。第七輪模擬模型使用 minor_currency_unit 寫入 1580000，回覆顯示淡季每月收入 HKD 15,800。第八輪先新增交通預算，再用 financial_facts.list 查詢原有淡季收入。原收入 ID 不變，只有預算出現在新增核對清單。新舊版本分別為 rev-0003-464b3adb 與 rev-0004-26208d7b。此處原先沒有交通預算，故不代表覆寫舊預算已驗收。
- 第八輪實際持久回覆為「更新後，計劃中有以下記錄。」「2026-12 預算｜交通 HKD 1,450。」「淡季每月收入 HKD 15,800。」「可以先以淡季可用收入為起點，列出每月必須支付的項目，把收入較高月份的部分結餘留作緩衝。」模型工具與步驟由腳本提供。Provider Calls 為 0，沒有新 Browser 或 Live 證據。
- 已知限制包括 minor_currency_unit 的 JPY 不採用百分之一換算，該類回覆不作核實展示。資料讀取與寫入分開，若模型沒有讀回舊收入，不會自行從對話補上數字。
- [六輪 HTTP 證據](evidence/actual-http-28f24b28-64e8-4492-a025-c51760197f5f.json)。PowerShell 設定 `$env:NORTHSTAR_E2E_PORTLESS_PORT='15479'` 後執行 `node test-support/actual-advisor-http.mjs`，退出 0。模擬模型產生工具參數，真實 Runtime、HTTP、SSE、LocalStore 及持久對話。測試服務透過 Portless 明確關閉 TLS，僅用本機 HTTP。
- 前四輪分別新增交通實際 HKD 690、同額重送、模擬未寫入卻聲稱保存、唯讀比較。第五輪重送兼問按揭文件，版本未變。第六輪新增家用實際 HKD 3,760 兼問按揭文件，版本更新，只有兩筆實際開支。各輪核對 SSE 與持久文字相同，且 /api/conversation 能取回該輪核對紀錄。所有六輪 Provider Calls 為 0。
- [瀏覽器對照資料](evidence/actual-http-183496f7-0091-4a25-8c3d-cf30e8a3e9c1.json)。上述命令另設 `NORTHSTAR_AUDIT_BROWSER_REVIEW=1`，四輪版本退出 0。以瀏覽器開啟 http://ns-actual-audit.localhost:15479/ ，重載前後第一輪均顯示 rev-0001-07e6c3ff 以及同一回條 planning-receipt-7bcbb5bf-6b5d-46dd-b946-a2e8b2fa66d1。第四輪顯示可比較 0 / 1。未在瀏覽器重播後加的兩個混合問題。
- [追溯功能完成後的完整回歸](evidence/test-runs/full-verify-2026-12-14T11-33-57.713Z-28e9171e-a3b1-4a50-b046-bc23824bcc69/summary.json)。`npm.cmd run verify` 退出 0，13/13，當時 437 項單元通過，早於 guide 與混合文件回覆改動。

## 資料與限制

src/persistence/advisor-audit-store.mjs 在助手訊息持久化及讀回後，按計劃和對話保存獨立索引。索引只保留訊息、工具呼叫、實體、回條、版本識別碼、原文位置與狀態，沒有原句、金額或差額。它不會傳入模型，不能授權操作，也不是可防竄改的財務總帳。舊對話無需遷移，不補造歷史證據。刪除對話或清空計劃會移除相應索引。測試覆蓋重開、跨計劃隔離、重複寫入、損壞及刪除。檔案讀寫失敗會提示核對資料不可用，原有回答仍然保留。

待驗收項目包括新 Live 的工具選擇、自然度、回覆完整度、額度、回應時間及更廣泛語意表達。不能用模擬模型通過代替。現有對帳只能找出可觀察的錯配與遺漏，不能證明輸入語意完整。
