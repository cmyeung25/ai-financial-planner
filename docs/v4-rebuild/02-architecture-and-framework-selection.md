# V4 架構與 framework 選型

- 狀態：建議基線，需垂直切片證據和 ADR 才能鎖定。
- 評估焦點：讓 framework 真正負責 agent runtime，同時讓 North Star 控制平台工具、資料、金融規則及 UI。

## 1. 架構邊界

```mermaid
flowchart LR
  U[用戶意圖] --> UI[React Canvas UI]
  UI <--> API[本機應用 API / run events]
  API --> H[Agent framework runtime]
  H --> MP[模型 provider adapter]
  MP --> CLI[Codex CLI / 已批准模型路徑]
  H <--> MCP[MCP tool adapter]
  MCP --> CAT[North Star capability catalog]
  CAT --> DOM[Domain commands + deterministic finance engine]
  DOM --> DB[(本機資料庫)]
  DOM --> OUT[計算結果 / evidence bundle]
  OUT --> H
  H --> CAN[Canvas card events]
  CAN --> UI
```

**使用者角度：**用意圖與顧問工作；**平台角度：**用 domain contract 管理真實資料；**harness 角度：**以 framework 負責 agent run/tool cycle。模型永遠不直接連 DB、不輸出可執行 UI、不自行算財務數字。

## 2. 建議技術基線（尚未鎖定）

| 層 | 建議 | 理由 | 尚待證據 |
| --- | --- | --- | --- |
| Agent harness | OpenAI Agents SDK for JS/TS，包在 North Star `AgentRuntime` adapter 後 | 有正式 `Model`／`ModelProvider` extension seam、Runner/tool cycle、MCP integrations；直接對應 framework 控制 orchestration 的要求。 | 自訂 provider 對 Codex CLI 是否真為單次模型 transport、取消/逾時/重試語義、SDK bundle/runtime、工具批准 UI 和 API 穩定性。 |
| Model route | 只走明確批准的本機 Codex CLI adapter；不啟用預設 hosted provider | 保持本機授權邊界；North Star 不讀取或保存 token。 | Codex CLI 是否能關掉其自身 agent/tool loop，只回傳一次受控模型輸出；若不能，必須重選 provider/SDK route。 |
| Frontend | React + TypeScript + Vite | 任務是豐富的單頁 Canvas；無 SSR 需求。React component model 適合可組合的原生卡片，Vite 提供 SPA build；沿用技術只因適配產品，不是要求保留目前 UI 程式。 | 視覺架構、keyboard/assistive tech、dynamic card/state 資料流的 prototype review。 |
| 本機 backend | Node.js TypeScript local service + Fastify | 把模型 runtime、MCP host、domain command 和資料授權放在可測試的本機邊界；Fastify 的 static JSON Schema request validation/response serialization 適合 typed API。 | 單機啟動/停止、Windows packaging、localhost origin/CSRF、瀏覽器重連和錯誤復原；不得以模型提供的 schema 驗證 API。 |
| Storage | 首選 SQLite；保留 IndexedDB 作低部署複雜度對照 | 單一 local app 的檔案式資料庫適合離線及原子 transaction；同一 local backend 掌控工具、revision checks 和 backup。 | 用戶已確認沒有舊版資料要 migration。SQLite 單一 writer 限制、V4 新資料 backup/restore 和 storage ADR 仍需定案。 |
| Platform tools | North Star domain-owned typed capability catalog，process 內以 `listTools()` / `execute()` 概念提供給 harness | MCP tools/list、tools/call 是能力介面概念，不是資料庫、金融語義或權限來源；工具實作只一份。 | 第一版不實作 MCP transport；日後若有需要，再驗證獨立 adapter。 |
| Finance core | 獨立、純函式 TypeScript package；domain/schema version 化 | 可從 UI、MCP、tests 呼叫同一邏輯；模型不能決定計算。 | 一般產品計算由 owner 定義明確口徑；影響退休、稅務、保險、借貸或 affordability 的高影響輸出由適合 reviewer 核對，或先延後。 |
| API / run updates | 本機 typed HTTP API + SSE（或 WebSocket，benchmark 後選） | UI 要看到 run lifecycle、form、receipt 和 analysis card；可復原斷線。 | event ordering、replay window、取消及存檔語義。 |

本表是切片開始時的候選基線，不代表已批准架構。實測後的選擇由文件末段的現況表及 `docs/adr/0004`、`0009` 覆蓋；目前不採用 Codex CLI 作單次模型傳輸。

### 前端與 backend 選型判斷

推薦 React + Vite 作 UI，不選 Next.js 作為預設，因首發不需要 server rendering、SEO 或公開網頁路由；把 local backend 另立可讓 runtime、tool access、storage 和 UI 狀態各自測試。推薦 Fastify 作 Node service，不是因追求 portability，而是目前平台只需一個受控本機服務；Hono 的多 runtime 可攜性沒有足夠產品價值抵消額外 adapter/compatibility 決策。SQLite 是最合適的本機 backend 候選，但它不是雲端多 writer DB；並行寫入採序列化 command queue 和 revision check。

Fastify request/response schemas 必須是靜態、版本化的 app-owned schemas，不能採納模型或使用者提供的 schema。Fastify 文件提醒 schema validation/serialization 會編譯 schema，將不可信 schema 當 app code 有安全風險；其 output schema 可避免意外回傳多餘欄位。所有 async authorization 和 revision checks 放 route hooks/command service，不在 schema validator 內查資料庫。

### 建議拓撲說明

可用一個桌面瀏覽器開啟的本機 web shell；backend 在同一電腦執行。產品使用者不需要手動指定 iPad 或裝置類別。Agent runtime 在 Node backend；平台 tools 將 MCP 對外給 harness，所有工具落到同一份 domain catalog 和 storage API。外部 MCP 客戶端、雲端服務、同步與 advisor multi-tenant 不是首發要求。

如果堅持純瀏覽器，則 Agents SDK 對 IndexedDB 的權限會較自然，但 browser support / bundle / local CLI auth / MCP process boundary 要另外解決；這是比較基線，不是建議直接複製現有 browser-runner。

## 3. Harness framework 比較

| 選項 | 強項 | North Star 代價／風險 | 適配判斷 |
| --- | --- | --- | --- |
| OpenAI Agents SDK JS/TS | Agent `Runner` 控制多步 tool cycle；自訂 ModelProvider；function tool、MCP、guardrail、人手介入等直接構件。 | OpenAI 生態傾向；provider adapter 及 CLI 路由要自建；browser runtime 較受限；框架本身不會替 North Star 實作 financial policy 或 UI。 | 建議首選，條件是本機 provider spike 成功且可禁止 SDK 預設 hosted route。 |
| Vercel AI SDK | TypeScript provider abstraction、ToolLoopAgent、UI streaming primitives；適合 provider 多樣或 UI stream 優先。 | 更像 AI app/toolkit；需自行定義更完整的 planner contract、session/approval/data lifecycle；Codex CLI adapter 一樣要自建。 | 如果首要需求改成跨 provider / streaming UX，列為 A/B 對照。 |
| Mastra | TypeScript agent/workflow、MCP、memory、eval、studio 等一體能力。 | 內建 memory/store/observability 很多要主動關閉或審核，否則與 session-only 財務資料政策衝突；整體 surface 較大。 | 若產品轉向多 agent、長流程與團隊運維，再重評。 |
| LangGraph JS | 明確 graph state、checkpoint、durable execution、人手中斷／恢復。 | 對目前以短對話、多輪意圖和明確工具呼叫為主的旅程較重；checkpoint 持久化需小心處理真實財務資料。 | 暫不採用；若未來要可恢復長流程／多角色審核才適合。 |
| 自建 loop | 完全可控，依賴少。 | 將重新承擔模型/tool lifecycle、取消、retry、stream、MCP、run events 等框架責任，和用戶要求相反。 | 不採用作 production harness。 |

選擇是工程建議而非已批准決定。官方 SDK 文件指出 Agents SDK 支援 Node.js 22+ 等 server runtimes，browser 可 bundle 但 tracing 預設停用；自訂 provider 有明確接口。Vercel AI SDK 提供 ToolLoopAgent 及 UI stream。Mastra 涵蓋 memory/tool/workflow/eval。LangGraph 以 stateful/durable graph 為核心。React 文件把 UI 定義為可組合的 component；Vite 支援 production asset build；SQLite 官方文件指出它常作 device-local/application-file storage，但只容許一個 writer 同時寫入。來源見本文末。

## 4. Platform capability 與 MCP 契約

`Capability Catalog` 是產品內部權威：stable ID、用戶目的、input/output schema、read/write scope、資料分類、domain validator、revision precondition、confirmation policy、UI card result。平台以 `tools/list` / `tools/call` 的概念提供能力目錄和呼叫流程；這不要求實作 MCP protocol 或 transport，也不得另寫一套語義不同的 tool logic。

- Tools 只提供完成當前 intent 所需的最小能力，不暴露 raw SQL、filesystem、shell、generic CRUD、formula evaluator。
- 所有 financial write 經 command handler，帶 plan ID、expected revision、idempotency key、source/evidence refs。
- 讀取 tool 必須界定期間及範圍，並標記 unknown/partial/stale/estimated。
- Model-backed harness 將平台能力目錄連同用途、輸入格式、限制、權限、確認方式和呈現方式交給模型理解。模型按用戶意思選擇本輪可用工具；不以關鍵字規則先判斷模型能否選工具。平台仍在執行時檢查本輪權限、trusted data source、欄位 schema、目前狀態和保存確認。
- 每項能力在目錄標明可用的 assistant phase；這是平台控制本輪可授權範圍的契約資料，不是根據用戶句子關鍵字攔截工具呼叫。模型收到完整目錄和 `availableInThisRun` 標記，只有已授權且附有輸入 schema 的功能會成為本輪可呼叫工具。
- 工具回傳可供 model 推理的 compact result；Canvas 只接受 typed UI events，不能把 MCP result 當 HTML 渲染。
- 三個用戶可見的財務工作階段由共用 adapter contract 提供 stage-specific instructions。選擇按 `planId + conversationId` 保存在瀏覽器本機偏好，隨每回合傳入 AgentRuntime，並在對話和 Canvas 同步顯示；平台工具結果可把畫面帶到現況整理、分析或月度檢視。工作階段是 intent/context，不寫入財務 Fact、逐字稿或 Plan Memory，也不授予額外工具權限；沒有選擇時依當前 intent 處理。

目前使用 process 內的 `listTools()` 目錄和平台 `execute()` 呼叫，不使用真正 MCP transport。日後若要接 MCP，應由 adapter 投影既有能力契約，不重寫工具邏輯；在 transport 實作和驗證前，不宣稱已完成正式 MCP server。

## 5. Data flow 與信任邊界

1. UI 送 user intent、session ID 和核准的可見 workflow stage 到本機 API；API 綁定本機 plan identity，不能信任 request body 所帶的 owner/scope。
2. AgentRuntime 準備最小 context，並由共用 adapter 加入該 stage 的工作指引；只在 disclosure/consent 條件滿足後呼叫 provider。
3. Framework 決定回覆或 tool invocation；平台按 allowlist/schema 驗證並執行。
4. 讀取／計算結果回到 framework；模型可用其解釋但不能更改數值、來源、coverage 或狀態。
5. Form/receipt/result 以 typed run events 傳 UI。提交表單會建立 typed candidate；正式保存須符合各 command 的確認規則。
6. Backend 原子保存 plan revision 及 receipt；成功事件只在 transaction commit 後發出。
7. 用戶要求每個本機計劃保存多段可獨立切換的完整 transcript。Conversation Collection 放在計劃目錄獨立、版本化的本機 JSON 檔；每次 model history 僅從 active conversation 取得，並受目前 provider consent 控制。schema v2 支援封存／還原及清除標題與逐字稿的永久刪除；刪除後以無內容 tombstone 保留 Conversation ID，避免破壞 ReviewSession 等來源引用。另有獨立的 plan memory JSON：只保存用戶明確輸入／確認的 preference 或 personal context，跨該計劃 conversations 共用，但不是 structured financial fact 或 calculation input；只有 provider consent 有效時才傳入模型，並以 user-authored untrusted context 表達。完整逐字稿不被摘要覆寫；automatic context compression 尚待 UX 評估。現有 plan backup 不包含 transcript 或 memory。

## 6. 安全與 failure design

- 預設關閉 telemetry、tracing、SDK session persistence、hosted tools、provider fallback；合成 eval 可在隔離環境進行。
- 本機 API 綁 loopback，驗 origin、CSRF token/nonce、request size、rate limit 和過期 session；不接受任意 localhost caller。
- local tool server 不接受未授權 MCP client；實際 transport 要有 per-launch capability 或 stdio process boundary。
- Model response 無效、工具 schema 錯誤、超時、CLI broker 離線、資料版本已更新：安全停止並給可理解下一步，不保存半完成寫入。
- financial calculations 可取消但不得回傳未完成／部分 projection 假裝完整；任何並行 read 需 snapshot 一致性或指出資料版本不同。

## 7. 垂直切片決定與仍待驗證項目

`docs/adr/0004-agent-harness-and-local-stack.md` 已記錄目前可運作本機切片的選擇及證據。本節保留早期候選架構作比較背景；ADR 0004 是已實測部分的現行決定來源。

| 項目 | 本機切片目前決定 | 剩餘驗證或重評條件 |
| --- | --- | --- |
| Agent harness | Agents SDK `@openai/agents` 0.20.0；Runner 負責受限模型／typed capability 循環。 | 只有合成模型 harness 證據；live local model 的選擇品質、取消和 latency 未驗證。 |
| Model route | 離線 synthetic advisor 預設；Windows demo 可選 ChatGPT plan usage `gpt-6-luna` / `high`，另保留明確同意的 loopback OpenAI-compatible adapter。 | ChatGPT OAuth/Responses contract 有合成測試；真實帳戶、模型可用性和語言品質仍待產品負責人登入後實測。Codex CLI 不在目前 route。 |
| UI/backend | Node.js `node:http` loopback service 與原生 HTML/CSS/JavaScript shared Canvas。 | 不宣稱勝過 React/Vite 或 Fastify；只有遇到已觀察的產品／維運需求才比較替換。 |
| Storage | schema-versioned financial JSON per plan, separate plan-memory JSON, separate multi-conversation JSON, plus atomic plan index; serialized local writes and temporary-file/rename. Existing single-transcript file migrates into the conversation collection. Conversation schema v2 adds archive/restore and transcript-free deletion tombstones. | New lifecycle source has not been behaviorally or browser verified. Existing backup/restore covers financial data only; SQLite/IndexedDB remain alternatives without evidence to rewrite; OS crash, power loss, disk-full, and multi-process recovery are unproven. |
| Platform tool transport | 同程序 typed capability catalog，透過 `listTools()` / `execute()` 提供 MCP tools/list、tools/call 概念。它仍是 platform capability 的權威契約。 | 真正 MCP transport 不在目前範圍；只有出現第二個 consumer 或隔離邊界需求時才重新評估。 |
| V4-native backup/restore | 已有本機 schema 驗證、預覽、明確確認和回條，沒有舊資料匯入。 | 目前工程切片已驗證功能路徑；OS 級故障下的耐久性仍待證據。 |

Framework spike、失敗案例、取捨、安裝和 runtime 限制詳見 ADR 0004 及 `docs/v4-rebuild/10-local-slice-evidence.md`。這些決定只表示已執行的本機 synthetic slice 可用，不表示完整產品、live model 或 reviewer gate 已驗收。

## 8. 官方技術參考（研究日期：2026-10-17）

- [OpenAI Agents SDK: Models / custom providers](https://openai.github.io/openai-agents-js/guides/models/)：Model、ModelProvider abstraction。
- [OpenAI Agents SDK: supported environments](https://openai.github.io/openai-agents-js/guides/troubleshooting/)：Node server support; browser bundling limits/tracing note。
- [OpenAI Agents SDK: MCP](https://openai.github.io/openai-agents-js/guides/mcp/)：framework 使用 MCP servers。
- [Vercel AI SDK: ToolLoopAgent](https://ai-sdk.dev/docs/reference/ai-sdk-core/tool-loop-agent) 及 [agent UI streams](https://ai-sdk.dev/docs/reference/ai-sdk-core/create-agent-ui-stream)：multi-step tool loop 和 stream events。
- [Mastra: framework overview](https://mastra.ai/docs) 及 [memory](https://mastra.ai/docs/memory/overview)：framework surface 與可配置的持久 memory。
- [LangGraph JS: thinking in LangGraph](https://docs.langchain.com/oss/javascript/langgraph/thinking-in-langgraph)：state/checkpointer/durable human input patterns。
- [MCP TypeScript SDK v2](https://ts.sdk.modelcontextprotocol.io/v2/)：MCP 以 tools/resources/prompts 接駁資料與工具系統。
- [React: Describing the UI](https://react.dev/learn/describing-the-ui)：React component-based UI model。
- [Vite: Building for Production](https://vite.dev/guide/build)：SPA/static asset production build。
- [SQLite: Appropriate Uses](https://www.sqlite.org/whentouse.html)：本機 application storage fit 和 single-writer limitation。
- [Fastify: Validation and Serialization](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/)：JSON Schema request/response handling 與 schema trust/security considerations。
