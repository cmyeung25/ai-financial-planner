# G03-A3R External Architecture Review — Current Tree Addendum

**日期：** 2026-12-02（Asia/Hong_Kong）  
**用途：** 補充目前 Repository 狀態；不改寫 A3R 執行時的歷史 Snapshot。  
**主要報告：** [g03-a3r-external-architecture-review-2026-12-02.md](./g03-a3r-external-architecture-review-2026-12-02.md)

## 範圍聲明

主要報告保存 G03-A3R 結束時的架構與執行證據。本附註是在後續 G03-SK0 WIP 已開始後，以唯讀方式核對 Repository 得出；本次沒有執行測試、啟動服務、傳送模型請求或更改程式碼。它不能把後續 WIP 的 Source 狀態倒填成 A3R 已驗收，也不更改 A3R 的 Live NOT RUN 結論。

## A3R Snapshot 與目前工作樹

| 項目 | A3R 報告所記錄 | 本次唯讀核對 |
|---|---|---|
| HEAD / Branch | `8047f2f016800dc1f62c06da82411a93e94ca6b7` / `main` | 相同 |
| Dirty entries | 報告生成時 1,229（73 tracked、1,156 untracked） | 1,397（73 tracked、1,324 untracked） |
| A3R source changes | `conversation-store.mjs`、`server.mjs`、A3 terminal fixture、A3R runner，詳見主要報告 | 本次未修改任何程式；未重跑 A3R 或其他測試 |
| A3R Live | NOT RUN | 沒有新增 Live 證據，仍為 NOT RUN |

目前額外的 168 個 untracked entries 屬 A3R 之後的工作樹內容，不能納入 A3R 的測試結果。SK0 開始時保存的 baseline manifest 記錄 HEAD 相同、dirty entries 為 1,230；本次核對可見 SK0 WIP 已令三個既有 dirty 檔案相對該 manifest 改變：

| 檔案 | SK0 開始時 SHA-256 | 本次唯讀 SHA-256 | 說明 |
|---|---|---|---|
| `src/advisor/chatgpt-plan.mjs` | `5F7D559DD47A69D4539409DCB0798E48741408ADB713BA5E4C569A679D758F4D` | `9FB298F43A78FB0BFB7E0F4B51D58537DB2C090F6A201BE0823885B7143A675B` | 後續 SK0 工作樹差異；非 A3R 變更 |
| `src/advisor/local-model.mjs` | `363B06B3E928C489A12E592341E5315D6DB3E544F6CB1F59C90E37876F6355BA` | `43ADFDB64A53DFB43D5DDA7854626E57CD2C4E41B775A6B671C809D80956548B` | 後續 SK0 工作樹差異；非 A3R 變更 |
| `src/advisor/runtime.mjs` | `29C2E61A6AFA51A4C4FD3E64A8D803257357C4A283D9E1AA2940F20A6B96F724` | `F2DBC259CA8D93B6E501FE3207F650C9D0AE276A2ED5D9DCF80F8D947DC8F528` | 後續 SK0 工作樹差異；非 A3R 變更 |

這些 hash 是檔案位元組識別，不代表行為通過。SK0 baseline manifest 位於 `evidence/g03-sk0-20261202-47f0205b/source-baseline-manifest.json`；它及其後續 Source 變更均不屬 A3R acceptance evidence。此工作樹仍是共享 dirty WIP，不能以 `reset`、`clean` 或整檔回退恢復 A3R。

## 對評審結論的影響

1. 主要 A3R 報告中的案例、命令、測試結果、Live preflight 及 `PARTIALLY VERIFIED` 結論，均維持其 A3R 執行時間點的證據範圍。
2. 本附註沒有重跑 222 個歷史 evidence hash；222 unchanged / 0 changed-or-missing 是主要報告引用的 2026-12-01 核查結果，不是本次重新計算。
3. A3R 的 Browser/HTTP/Store synthetic 同 instance 結論仍以主要報告記載的 `gates-006` evidence 為準；本附註沒有重新開 Browser。
4. 目前工作樹上的 SK0 修改未納入 A3R Full Verify、Browser、Live 或 DoD 評分。不得由 A3R 報告推論 SK0 通過。

## 本次操作紀錄

- 唯讀讀取 A3R 主報告、A3R baseline manifest、SK0 baseline manifest 及 Git 狀態。
- 未執行測試、未啟動或停止服務、未建立 Plan、未送出模型請求。
- 未修改任何 Source、測試、Evidence 或 A3R 原報告；只建立本附註供評審辨識時間界線。
