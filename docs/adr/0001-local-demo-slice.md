# ADR 0001：本機 demo 切片的 runtime、存放與 harness 選擇

- 日期：2026-10-17（香港）
- 狀態：本機合成 demo 切片已採納；不代表正式產品框架／模型定案
- 產品基線：AGENTS.md、docs/v4-rebuild/00-project-start-handoff.md、docs/v4-rebuild/01–07
- 審查證據：docs/v4-rebuild/08-consistency-and-experience-review.md 只用來核對風險與失敗情境，沒有升格為產品或架構決策
- 後續：本機 advisor run 的 API/SSE 與取消已由 [ADR 0003](0003-local-run-events.md) 決定；本 ADR 中的「尚未鎖定」保留為當時狀態，framework/provider 比較和其他非 harness platform API 維持獨立。

## 背景

工作目錄起初只有規格文件，沒有程式入口、根目錄 README 或 .git。本機環境有 Node.js 22.17.1；Corepack 嘗試讀取 npm registry 時以 ENOTFOUND registry.npmjs.org 失敗，Agents SDK 和 Vercel AI SDK 不在可見 npm cache。沒有找到 Ollama、LM Studio 或安裝中的 local model 命令。Codex CLI 可執行，但要分開驗證它是否能只作單次 model transport。Node 內建 node:sqlite 可載入 DatabaseSync，但 Node 22.17.1 會輸出 ExperimentalWarning。

目標是先讓資料和確認邊界可操作、可重播，再用合成資料取得端到端證據。產品不接真實家庭資料，不啟用雲端、登入或同步。

## 決定

下列決定適用於目前可實測的 demo 切片：

1. **Runtime 與 UI：**用 Node 22 內建 node:http 供應一個原生 HTML/CSS/JavaScript Canvas。選擇理由是工作目錄沒有既有應用或安裝套件，且 npm registry 暫不可達；不用外部 build/runtime dependency 仍可在本機啟動。它是可逆的 demo 實作，並未否定 React/Vite 對較完整產品的適配性。
2. **Harness：**在 North Star AdvisorRuntime adapter 內執行一個有上限的 model/tool/result cycle；透過 platform catalog 只呼叫核准能力。切片注入 SyntheticAdvisorModel 作 fixture provider。它能驗證 harness 到 catalog 的控制流程，但它不是 LLM，也沒有驗證任何第三方 Agent framework。正式框架仍未定案，不能把這個 fixture 宣稱為已完成 AI harness 驗收。
3. **Model route：**此 demo 固定用本機合成 provider，也沒有 silent fallback。沒有 Ollama/LM Studio。Codex CLI 另以一段合成意圖成功回傳結構化分類，但過程出現設定警告及 codex_apps MCP 初始化錯誤，且看不到足夠證據證明 CLI 只作單次 model transport；因此不把它接入 app 或視為已通過的 provider。
4. **平台能力：**以 domain-owned typed capability catalog 作唯一實作來源。這個切片經 in-process function adapter 呼叫，不設 MCP transport；目前只有本機 UI/harness，沒有其他 MCP client 需求。這不宣稱完成正式 MCP server。
5. **本機 storage：**用單一 Node process 管理 schema-versioned JSON store，序列化寫入並以同一資料夾內 temporary-file rename 提交；command 帶 expected revision 和 idempotency key。選擇理由是可零依賴運行，且此切片只驗證單一本機使用者。保留 immutable revision、receipt 和分析 evidence；transcript、未確認候選與原始對話不落盤。這不是完整多程序資料庫或 V4 backup/restore。
6. **Finance core：**使用純輸入／輸出月度現金流函式，HKD 以整數仙及 BigInt 計算。分析要求實收收入、新租金、其他主要開支、育兒／教育開支；目前租金可選。政策 ID 為 hk-monthly-cashflow-demo-0.1.0，明確不含稅項、未列債務、資產、投資、通脹或完整家庭涵蓋判斷。它只支持計算所列項目的餘額，未經獨立審批，不得用作負擔能力、退休、借貸或正式財務建議。

## 證據與取捨

2026-10-17 實際執行 node scripts/verify-demo.mjs，全部通過：

- PASS：本機服務啟動與合成顧問路由。
- PASS：allowlisted form 選擇及用戶原句金額預填。
- PASS：非法金額與未核准欄位在保存前拒絕。
- PASS：候選在用戶確認前只留在記憶體。
- PASS：本機 revision/receipt 保存及重複確認冪等。
- PASS：整數仙 deterministic 現金流結果為 HK$19,000.00。
- PASS：收入標示未知時沒有數值結果，沒有補成 HK$0。
- PASS：對話原文不寫入資料檔，跨來源寫入被拒絕。
- PASS：不支援意圖會要求澄清。

同日用瀏覽器操作合成例子並觀察到 Canvas 表格、待確認欄位、REV 01 保存回條及 HK$19,000.00 分析結果。此為工程操作走查，仍不是產品負責人的獨立真人可用性測試。

另以 Codex CLI 對同一段合成意圖執行單輪 smoke check，收到結構化輸出，包含支持的 HK$25,000 租金及缺少的收入、現租、托兒／教育費用；模型沒有作負擔能力判斷。此結果只證明 CLI 在該次輸入能產生有效回覆，不能證明一個 framework-controlled model call 或工具週期。

合成例子 HK$80,000 - HK$25,000 - HK$24,000 - HK$12,000 得出 HK$19,000；同一輸入的目前租金餘額為 HK$24,000。這是程式重播證據，不是金融 reviewer 的公式簽認或真人 UX 驗收。

官方 OpenAI 文件目前把 Agents SDK 描述為在應用程式內執行、由 SDK runner 管理 agent loop；模型/provider/transport 可獨立選擇。這支持它作後續候選，但本機環境未能安裝或運行 SDK，沒有公平比較 Agents SDK 與 Vercel AI SDK。見 [OpenAI Agents SDK 模型與 provider 指引](https://developers.openai.com/api/docs/guides/agents/models)。

已記錄的失敗與限制：

- 套件管理器不能解析 npm registry，無法安裝或測試 Agents SDK、Vercel AI SDK、Fastify、React/Vite 或 SQLite npm adapter；改用 Node 內建能力建 demo，沒有假裝候選比較已完成。
- Codex CLI 第一次在 sandbox 中因無法打開自己的狀態資料庫而未進入模型呼叫；經自動審查允許後，以合成資料完成一次 CLI smoke check。呼叫曾回報不支援設定及 codex_apps MCP 握手／初始化錯誤。它沒有載入使用者家庭資料，但也沒有提供足夠 trace 排除內建工具循環。
- 第一次瀏覽器載入後，服務因 favicon 缺檔的 ReadStream error 退出；改為安全讀取靜態檔並加入 favicon.svg 後，重跑瀏覽器流程成功。第一次 E2E verifier 把首頁 HTML 當 JSON 解析；修正 verifier 後重跑全套檢查通過。
- Codex sandbox 以 EACCES 阻止對本機 loopback 服務建立連線。demo 服務和 isolated verifier 因而需在本次工作階段以僅限 loopback 的提升權限啟動；沒有開放外部網絡介面。
- Node 內建 SQLite 在目前 runtime 標示 experimental，因此 demo 選擇 JSON file store。JSON store 仍需按單一程序使用；不具備 SQLite query 能力、成熟 schema upgrade、backup/restore、跨程序鎖或 crash-recovery proof。
- SyntheticAdvisorModel 只識別有限的搬屋、租金、教育、育兒和現金流語句。未支援意圖會要求澄清；沒有以 LLM 品質或一般自然語言理解率作宣稱。
- 本機 API 用於單使用者 demo，仍未完成完整 CSRF/session expiry/localhost hostile-origin 安全審查、run cancellation/SSE 重播、backup/restore 或多視窗衝突測試。
- 未在真實瀏覽器真人測試，不把模擬結果算作可用性研究。

## 正式產品仍需決定

以下事項刻意保持候選狀態；本 ADR 不把環境限制偽裝成正式架構取捨：

- Agent framework：安裝可用後，按同一合成 fixture 實測 Agents SDK 與 Vercel AI SDK；模型呼叫須只產生受控輸出，tool cycle 由 framework 控制。
- Model route：用明確允許的 model/provider 做單次 request、tool hand-back、timeout、cancel、offline 和 no-fallback 實測。Codex CLI 只有在能證明不擁有第二個 agent/tool loop 時才可納入；該 CLI smoke check 尚未證明此點，也不代表 demo 已連接 live model。
- Backend/storage：以 JSON demo 做持續性基線；對照 local backend + SQLite 及 IndexedDB。正式決策需包含 V4-native backup/restore 和 crash recovery evidence。
- Framework version、tool contract、MCP transport、API/SSE、候選 session lifecycle 與安全審查尚未鎖定。
- 計算政策需要產品負責人及適合 reviewer 核對 rounding、有效期與案例；P01–P14 各高影響 finance output 未通過審批前不開放。

## 後續驗收

1. 確認可安裝 framework/provider 的環境後，將同一意圖/form/tool/evidence/receipt fixture 分別接上兩個候選 harness；保留取消、timeout、offline 和工具錯誤實測結果。
2. 只在完成上述證據後，新增 ADR 凍結正式 framework、model route、backend/storage 及 transport；不得默認使用 hosted fallback。
3. 由產品負責人親自操作此 demo，記錄意圖、表格、收據、估算／未知狀態上的困惑點。
4. finance reviewer 審閱本切片公式與 golden cases；未批准前，保留本地合成 demo 限定與非建議性文字。
