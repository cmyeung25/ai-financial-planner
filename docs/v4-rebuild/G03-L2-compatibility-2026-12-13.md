# North Star V4｜G03-L2 Compatibility & Final Live Gate Snapshot

2026-12-13 香港時間。決策工作完成，Count 相容性 BLOCKED，Full vs SK1 Live **NO-GO**。未取得有效傳送同意，模型可用性亦無有效回執。Count endpoint 未呼叫，不能判為不支援。沒有實作整合或更改正式預設。

## 相容性矩陣

| 項目 | 判定及依據 |
|---|---|
| API | [官方 Input Token Count](https://developers.openai.com/api/reference/resources/responses/subresources/input_tokens/methods/count) 定義 POST /v1/responses/input_tokens，結果為 input_tokens。文件層支援，帳戶層 NOT VERIFIED。 |
| 相同輸入 | 對照 src/advisor/chatgpt-plan.mjs 716–735，保留 model、reasoning、instructions、input（訊息、工具輸出及修正內容）、tools、tool_choice、parallel_tool_calls。實際巢狀 schema 和 effort 接受程度未驗。 |
| 差異 | max_output_tokens=4096 不屬 count 接受欄位。stream、store 也應排除。不可整包轉發或刪掉工具來換取成功。沒有實際 usage 對照。 |
| 身份 | 現有 adapter 指向 https://api.openai.com/v1，OAuth 請求 openid profile email offline_access resource.invoke chatgpt.tokens.use.direct，檢查最後一項。API key 文件不能證明 Plan OAuth 對另一 endpoint 有權限。未換 key、改 scope 或讀出秘密。 |
| Luna | src/server.mjs:107 沒傳模型覆寫。adapter:17–18 用 gpt-6-luna/max。session 證明設定。目錄檢查另要求 models[] 中 visibility=list 且 slug 相符，仍無法單獨證明 effort 或 count 權限。 |
| Astra | [官方 GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra) 列出固定 effort low、medium、high、xhigh、max。將用戶的 light 解讀為 low。候選 gpt-6.3-astra/low 尚未載入，Plan 可用性 UNKNOWN。保留 Luna 基準，未以本次 Codex 身份推定應用權限。 |

## 本次隔離查核

08:59:10 HKT 本機 HTTP。依 L2 指定以 Portless 作非推論狀態查核，既有 proxy 提供明文 HTTP，northstar-l2-c793a.localhost:1355 → 4111，Portless PID 5456，health Node PID 22272。專用 Live 服務 127.0.0.1:4298 未啟動。沙箱 DNS 失敗後在服務環境保留 hostname 並將解析指向 loopback。依 server 的 INTAKE_TRACE_SOURCE_FILES 順序重算 SHA-256 與 served 相同，為 b04d7aa759d44202ba2c322c14626da3c93f181e8380e77114510fabd039de59。此指紋只覆蓋指定檔案。已停止專用程序。

隔離根 .test-data/l2-c793a，plan-local-default，Store V14 revision 0，月度記錄、pending、scope 都是空陣列。Conversation v3 conversation-e902f66f-fd52-4d6b-885e-8f9adcde8aaa，訊息 0。health、state、session、consent、toolkits、runs/active 均 200，後者未保留完整內容，不獨立證明無 active run。

V2=1 且目錄有 resolve_expense_purpose_scope，V1=1、Minimal=0、SK0=0、SK1=1，A2=shadow（啟動設定）。H2C 只達設定及 Source 層。server:2086–2166 在 V1 時建立 verified outcome，兩個 A1 opt-in 未設定時由 composeVerifiedExpenseTurnResponse 組裝。L1 的 V1=false 會跳過這段，即使字串顯示 strict 也不足以認證。今次沒有送 turn，Strict 行為 NOT VERIFIED。

connected=true、usageEnabled=true、required=true、granted=false。沒有另行確認有效 count-only 同意。第一次包含 availability 的查核程序 exit 0 卻無輸出或檔案，無法確定是否到達 GET /models 或 OAuth refresh。08:59:10 僅重讀本機狀態，availability UNKNOWN，未重試目錄。外部 metadata 流量、原因、HTTP status、Provider ID 均 UNKNOWN。沒有對外傳送合成對話、工具 schema 或家庭資料。Count 0，Responses inference 0，usage、latency、cost unavailable。

## 預算與下一個可選決策

L0 provider-request-budget.mjs 對每 Run 的 Responses fetch 同步預留最多 24 次、單次 2 MiB、累計 8 MiB JSON UTF-8。修正、續輪及已送失敗都佔額度，未知回覆或 usage 不退額並停止。沒有跨 Run、模型目錄、OAuth 或 count 總閘。input tokens 和成本硬上限 **NOT GUARANTEED**。

唯一有限風險選項須由 Product Owner 另行明確接受上述風險並授權 Live，且重新確認隔離、有效同意、身份、模型 availability 和 strict 設定。先以相同模型及 effort、相同空白副本各做一次 Full 和 SK1，固定一個 explicit-budget-housing 合成案例，預先凍結三筆預算及買樓問題的預期。Astra 若採用須兩組同換且先核實路由。L1 scripted Full 3、SK1 5 attempts，僅供容量規劃。每 Run 設 Responses 8 次、512 KiB/次、2 MiB 累計，另由 runner 控制 8 attempts，activation 與平台工具共用 10 steps。兩 Run 合計政策 16 次 Responses、4 MiB，已回報 input 350k 即停，最後一次可能超出。無 cohort 硬閘。任何拒絕、incomplete、未知用量、中斷或錯寫即停整組，無重試。分評工具選擇、授權、receipt/revision、重讀、回覆及買樓回答，抑制建議不能算通過。

若日後 count 獲驗證，才考慮凍結 body、白名單投影、hash 比對、每次修正或續輪重新計數，兩類請求都預留 Run 和 cohort 次數與 bytes，任何未知或不一致即拒送。未實作。

## 證據及回退

main，HEAD 8047f2f016800dc1f62c06da82411a93e94ca6b7。起始 git status --short -uall 共 2134 項。evidence/g03-l2-20261213-c793a/ 下 baseline.json 保存狀態及 118 tracked、58 untracked 的路徑、bytes、SHA-256，終局重算 176 份均一致。legacy.json 舊 222/222 一致。local-only.json 為本機 API 摘要，decision.json 為判定。歷史參考為同目錄上層 docs/v4-rebuild 的 L0 provider snapshot、L1 decision、SK1 current review、A3R current tree addendum。

無 Source 修改，依 Goal 沒有重跑 focused、npm run verify、H2C、SK1 24、A3/A3R、L0 post-save 或 Browser，全部 NOT RUN，無本次測試退出碼。沒有模型選技、Mixed、Property 或顧問 UX 通過證據。無 schema、權限或正式設定需要回退。停止待評審。
