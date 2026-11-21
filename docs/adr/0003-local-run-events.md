# ADR 0003：本機 intent run events 與取消

- 日期：2026-10-17（香港）
- 狀態：採用於單機 synthetic slice；live-model latency 與 process-restart recovery 未驗收
- 基線：`AGENTS.md`、`docs/v4-rebuild/00`、`05`、`06`、`07`

## 背景

原本 `POST /api/runs` 直到模型／工具循環結束後才回傳 JSON。瀏覽器在期間只有 loading indicator；中斷連線會失去本次回應，且沒有按 run ID 重讀事件或發出 server-side cancellation 的 API。這不符合 E1-US04 及工具/API 合約中的 run ID、event sequencing、cancel 和 resume 要求。

本機 financial advisor 操作可能等待 local model。工作進度、失敗和取消須由 harness 對 UI 可見，並使斷線後能取回當前安全結果；平台仍控制所有工具權限、計劃狀態與寫入確認。

## 決定

1. `POST /api/runs` 建立 server-generated UUID run ID，立即以 202 回覆，並在目前 Node process 背景執行一般意圖、Canvas 草稿更正、用戶選取的 session note conversion、表格候選驗證，以及用戶明確確認後的保存與分析。它們共用相同 lifecycle contract；note conversion 只接收該筆筆記，form correction 只可更新尚未確認的草稿，save 只能執行對應候選的 typed capability。
2. Runtime 接受 optional `onEvent` callback；只公開開始、固定 user-facing progress、catalog-owned tool status、Canvas form/note/member candidate、已驗證 form candidate、保存 receipt、deterministic analysis evidence、final、error、result 和 cancelled。絕不轉送 hidden reasoning、prompt trace 或 SDK raw events。
3. `GET /api/runs/:id/events` 以同源 SSE 傳送具遞增 ID 的事件。client 以 `Last-Event-ID` 重播未收到事件；目前頁面在非 terminal stream 中斷後最多重試五次，無網路與 4xx error 不視為成功。
4. `POST /api/runs/:id/cancel` 以 AbortSignal 停止可取消的模型／工具整理。純表格驗證與已確認保存／分析 run 宣告為不可取消；取消 endpoint 對它們回 409。已確認的不可逆 revision 寫入不會被錯誤標記為 cancelled 或「沒有保存」。分析若在 commit 後失敗，run 仍回傳真實 receipt 和明確分析失敗狀態，不會聲稱資料未保存或重用舊 revision 分析。已完成 run 不可再回報為已取消。
5. Event/result 僅存在記憶體：最多 32 筆、只允許一項 active run，完成後保留最多五分鐘。single active limit 避免共用 `sessionHistory`、`draftSources` 及取消按鈕的並行競爭。event payload 可包含 UI 所需的已核對來源片段或 session note，但不寫到 store、backup 或 log。服務重啟清除 registry。

## 取捨與未選方案

- 採用 Node 原生 HTTP SSE 和短期記憶體 registry，保持現有無依賴 loopback runtime，不新增 database、queue、broker 或第三方套件。
- 不以 fetch request abort 當 server cancellation：那只會關掉瀏覽器連線，無法表達模型工作的取消結果。
- 不將 run history 寫入 JSON store／backup，避免意圖 transcript 成為結構化財務資料；因此無法於服務重啟後恢復，也不聲稱 durable job processing。
- 一次只允許一個 active advisor run。若未來產品需要跨視窗並行、程序 crash recovery、跨程序重播或持續記錄，必須再比較持久化 event store / queue 並取得專門 recovery evidence。
- 保存、分析及明確資料管理由 typed platform capabilities 執行；此 run transport 不替代平台授權或確認邊界。Harness 僅負責確認後的工具順序和模型回覆，金融數字仍由 domain capability 計算。
- 表格驗證與已確認保存／分析不可取消，避免一次明確確認後把不可撤銷的 revision commit 誤報為已取消；代價是等待本機保存及分析完成期間不能中途停止。若未來允許可取消 post-commit model explanation，須把 commit receipt 和後續可取消分析拆成可明確表達已完成副作用的狀態機。

## 驗證與限制

- Unit：registry event IDs 排序與 replay、listener 斷線後執行仍繼續、AbortSignal cancel、cancel 後 late result 不發布、取消／失敗 effect summary、active run cap、retention expiration。
- Source E2E：202 run creation、一般意圖／Canvas 草稿更正／選取筆記轉換／表格候選提交／確認保存與 deterministic analysis 的 SSE lifecycle、Last-Event-ID replay、invalid field errors、receipt → analysis → final 順序、confirm idempotent replay、缺少 session token 和跳過未發生 event ID 的拒絕，以及完成後的 cancel 409；legacy typed routes 保留相容性測試。
- Chrome walkthrough：在隔離 `.test-data/northstar-v4-demo-20261017/` 走合成搬屋 intent，回覆依 event stream 顯示理解摘要，Canvas 出現尚未保存的五欄 form、來源原句新租金和其餘未知欄位；只讀 accessibility tree 驗證頁面，未確認或保存。reload 後工作區回到空白。此為工程走查，不證明 live model latency/cancel、人工 UX 或 accessibility。
- 現有 unit/E2E 不驗證 live slow-model 的實際取消延遲、Chrome 實際網路中斷重連或服務重啟 recovery。Source 和 built synthetic E2E 均通過；詳細命令／範圍列於 `docs/v4-rebuild/10-local-slice-evidence.md`。

## Follow-up decision: validation and confirmation share the run stream

- 日期：2026-10-17（香港）
- 實測後將 Canvas `submit-form` validation 和 `confirm-form` save/analysis 接入既有 run registry。候選只在 session memory；commit 仍呼叫 `intake.commit_budget`，保存後由 harness 發起 `finance.project_monthly_cashflow`，Canvas 只顯示其 typed evidence。SSE 順序包含 receipt、analysis、final。
- 驗證時發現 sandbox 直接執行 `npm run test:e2e` 會拒絕臨時 loopback fetch（`TypeError: fetch failed`）；在只允許合成 E2E 對 `127.0.0.1` 的環境重跑 `npm run verify` 後 source 和 built E2E 全數通過。這是 sandbox 網路限制，不是 app failure；不得把無權限失敗當成通過證據。
- 使用隔離 `.test-data/northstar-v4-demo-20261017/` 的瀏覽器 walkthrough 實際完成自然語言意圖、預填原句明述的新租金、Canvas 合成資料表格驗證、逐欄待確認收據、明確保存、REV 01 回條與本機 deterministic HK$19,000 月度餘額。未知、留白、生效月份和 scope 的語義保持分開。
- 錯誤案例涵蓋 invalid／額外欄位、candidate 未保存、wrong confirmation token、idempotent retry、存檔後分析 evidence 對應新 revision，以及不可取消操作不能回報 cancelled。live local model／slow-model cancellation latency、真人 UX、finance、privacy/security 和 WCAG sign-off 仍待驗。
