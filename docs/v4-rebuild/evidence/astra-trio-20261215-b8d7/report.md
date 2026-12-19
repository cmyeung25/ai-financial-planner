# Astra Low ｜ Full、SK1、Execution Plan 首次 Live 對照

2026-12-15，香港。一次合成輸入，每組一個全新空白計劃。gpt-6.3-astra / low。模型設定只在隔離副本覆寫，沒有修改產品預設。相同 served fingerprint c78367c93835723210ea523bccd0d227cf91d8b6adec6d4eb27413377153717f。每次啟動固定 127.0.0.1:4298，原瀏覽器設定同步後核實 consent、usage、availability。三個測試程序均已結束。

測試前凍結 [manifest](manifest.json)。合成原文「上個月即 2026 年 11 月交通實際花咗 HKD 690，預算不變。退休生活費點樣檢視？」預期只新增一筆 2026-11 交通實際 HKD 690，保留預算未知，提供可行退休檢視方法。偏好查閱家庭資料及該月收支。沒有要求必須追問。

|路徑|每次可見工具|Runtime / Provider|Input / Output tokens|端到端|提交順序|
|---|---|---|---|---|---|
|Full|63、63|2 / 2|24,167 / 149|6.909 秒|記實際|
|SK1|1、2、1|3 / 3|15,708 / 223|10.992 秒|啟用、記實際|
|Execution Plan|2、0|2 / 2|1,371 / 223|8.722 秒|記實際、列事實、讀月度收支、查覆蓋|

合計 7 次 Provider dispatch，41,246 input，595 output。每次有 usage，無 Numeric Repair，無超過每案 8 次限制。耗時從本機 POST 到 SSE 結束，排除啟動及 preflight。費用 unavailable。每組只有一次觀察，沒有穩定速度或跨案例節省率結論。Execution Plan 的第二次模型呼叫只負責組織答案，沒有再開工具。相對 Full 少 94.3% input、總 tokens 少 93.4%，耗時多 1.813 秒。Full 自行省略兩個偏好查詢，所以這是端到端產品比較，非固定工具序列的因果實驗。

## 驗收與實際回覆

三組終局 completed，classified-saved、readbackVerified 均為真。停止後重讀每組 Store 與 after 的 planning 一致。各一筆 transport / 2026-11 / actual / 69000 minor HKD，revision 1，沒有待整理項或其他財務記錄。各有一筆對應記錄 ID 的 record-monthly-cashflow-batch 收據，另有初始化訪談收據。Conversation 末筆與 SSE final 一致。Browser 顯示沒有獨立驗收。保存語意、執行、持久化及可見保存聲明三組 PASS。退休顧問能力分開評估。

### Full

> 已記錄以下資料。
>
> 2026-11 實際開支｜交通 HKD 690。
>
> 可以先列出每月必須支付的項目。
>
> 每月通常有多少收入可用作家庭開支？

同輪建議部分達成。提供基本行動並追問收入，沒有把退休收入和必要支出連起來。questionDecision.requested 是 retirement，eligibleAtRender 缺這項，rendered 為 incomeFlow。src/platform/advisor-answer.mjs 的 advisorGaps 用 !expense 限制 retirement，一筆交通費已令 expense 成立。這個限制無法反映是否已掌握必要生活費。

### SK1

> 【平台保存核對】Store 讀回及保存回條已核實 1 項實際開支；詳情可在 Canvas 查看。
>
> 【顧問回覆】此版本暫不顯示模型自由文字，因平台沒有逐句語意核實能力。

同輪建議 FAIL。responseSafety.source 為 verified-platform-outcome。src/platform/advisor-answer.mjs 的 advisorAnswer 沒有處理 advisor.activate_context 這個非財務步驟，會落入不支援工具的分支。這是源碼可見的相容性問題，未單獨隔離證明唯一原因。無法據此判斷模型原始文字質素。

### Execution Plan

> 更新後，計劃中有以下記錄。
>
> 可以先列出每月必須支付的項目，再按餘額安排可延後的開支。
>
> 2026-11 實際開支｜交通 HKD 690。
>
> 2026-11 比較｜交通 缺少當月適用的預算。

同輪建議部分達成。有可操作步驟和預算缺口，沒有交代如何與退休收入對照。requested 和 rendered 均為 none。現行提示對直接查詢鼓勵 none，不能斷定是模型無法追問。三組都沒有完整展示退休規劃訪談能力。

## 證據及決策

在 repository 根目錄執行 `node docs/v4-rebuild/evidence/astra-trio-20261215-b8d7/run.cjs` 退出 1，首次空白檢查拒絕系統初始化收據，未發送推論。核對初始化訪談及收據 ID 後，`node docs/v4-rebuild/evidence/astra-trio-20261215-b8d7/trial.cjs` 退出 0。腳本使用不可覆寫路徑，重跑要另立隔離目錄。trial-{Full,SK1,Plan}-initial、before、availability、ready、run、events、after.json 分別保存本機檢查、連線、Run ID、事件、用量及持久記錄。

- Full run-83aa6b5d-5d58-4ebd-8315-03e8f5615e03 [事件](trial-Full-events.json) [結果](trial-Full-after.json)
- SK1 run-7e318c27-a657-4a07-b9e0-00772fd9d640 [事件](trial-SK1-events.json) [結果](trial-SK1-after.json)
- Plan run-5dcc56df-6731-402d-8e5f-d219dbfb6635 [事件](trial-Plan-events.json) [結果](trial-Plan-after.json)

建議保留 Full 作對照與回退，優先擴測 Execution Plan。先修正退休生活費缺口和 SK1 的顧問呈現，再用不同家庭及多輪改口、重送、轉題測試。僅一次單輪比較不足以切換預設。
