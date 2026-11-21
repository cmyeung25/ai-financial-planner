# North Star V4 Epics、User Stories 與驗收條件

本表是建議 backlog seed；正式開始後由 Development Chief 建立 task IDs、owner、估算和 repo 狀態。依賴 finance decisions / data policy 的故事必須先有批准文件。P0/P1 是建議優先級，不是交付承諾。

## Epic E0 — V4 決策與資料安全基線（P0）

### E0-US01：確認技術／資料決策

**作為**產品負責人，**我想**在實作前確認 Agent framework、model route、storage 和工具呼叫邊界，**以便**不把技術假設當產品批准。

驗收：

- 選項、優缺點、限制、垂直 spike 結果記入 ADR。
- 若採 SQLite/local backend，明確決定 storage contract 和 V4-native backup/restore；用戶已確認沒有舊資料需要匯入。
- Codex CLI route 能證明模型工具 loop 全由 framework 控制；否則停止該選項，無 silent hosted fallback。

### E0-US02：批准 data / finance contract

驗收：每個 V4 core object、unknown semantics、financial formula、precision/date policy 都有明確 owner decision 和範例。普通計算由產品 owner 定義預期結果並以案例核對；會影響可負擔能力、退休、稅務、保險或借貸選擇的高影響計算，由合適專業 reviewer 獨立檢查，或先延後該輸出。這不要求產品 owner 現在提供個人財務資料。

### E0-US03：framework/provider 技術 spike

**作為**架構負責人，**我想**用最小可執行切片驗證 framework、模型 route 和平台工具目錄，**以便**確認 agent/tool loop 真由 framework 控制。

驗收：以合成 context 分別跑候選 harness；單次 model response 可提出一個 tool call、framework 執行一個 bounded read capability、把 typed result 交回同一 run；provider/CLI 不可暗中另跑工具 loop；cancel、timeout、broker offline、tool error 和 retry 有明確狀態；記錄 cold start、first response、依賴/初始 bundle、取消延遲及失敗案例。此為工程團隊工作，不需用戶提供背景資料。

## Epic E1 — Agent harness 與本機 runtime（P0）

### E1-US01：一個 intent run

**作為**用戶，**我想**以一句話開始規劃，**以便**不必理解平台工具。

驗收：framework 接管一次多輪模型/tool/result cycle；同一 run 有 context、AbortSignal、bounded steps、timeout 和 final event；UI 自己沒有 model/tool loop。

### E1-US02：經平台工具目錄執行（採用 MCP tools 概念）

驗收：只可使用 North Star catalog 內工具；model/tool outputs schema-validated；provider、tools、sessions、prompts 可設定版本；模型無任意 shell/SQL/HTML 權限。

### E1-US03：取消、重試、離線

驗收：用戶取消後未完成 run 停止；已提交資料有 receipt，未提交資料沒有成功訊息；model/CLI offline 時清楚提示且不轉其他 provider。

### E1-US04：run event 到 Canvas

驗收：開始、工具進行中、form、receipt、analysis、final/error/cancelled events 次序一致；斷線後以 run ID 恢復可安全狀態。產品負責人已明確要求保存 per-plan transcript 並在重開時載入；run event replay 仍只限目前服務程序。

## Epic E2 — 意圖導向顧問與逐步訪談（P0）

### E2-US01：理解為何現在開始

驗收：新 Plan 由 `initial_planning` ReviewSession 開始；顧問先用一個開放問題了解用戶想弄清楚甚麼，並可提供「談一個具體目標」、「了解目前財務狀況」或「未知道從哪裏開始」等入口。按用戶選擇才逐步收集會影響該問題的資料，不先出全欄 profile 表，不要求先保存 Goal。若用戶未有方向，可依其自述 life stage、明確生活事件、確認偏好或已有 Goal 提出少量探索題目；不得由年齡、家庭組合或資產推定人生階段／需要。一次性全面財務檢視屬於 ReviewSession focus；持續追蹤／改善財務狀況只有經用戶確認才另存為 Goal。資料要求或計算政策未審批時，只呈現資料盤點及限制，不宣稱完整財務健康評估。

### E2-US02：相關背景一次收集一組

驗收：當一決定需要多個相關欄位時，顧問可在一回合呈現 allowlisted multi-field form；欄位可 partial/估算/未知/拒答，提交後能自由更正。

### E2-US03：準確的同回合 facts

驗收：若用戶回答「BB 啱啱出世，依家三個月」，平台可只提出/記錄有證據的 child relationship 和相對年齡 observation；不推測姓名、日期、家庭完整性。第三者孩子不進用戶家庭。

### E2-US04：多輪使用者旅程

驗收：跨至少 8 輪保持用戶更正、估算與未確認狀態，不再問已確認欄位、不把暫時 skip 當拒答偏好；家庭範圍仍未知直到明確確認。

### E2-US05：下一步由用戶選擇

驗收：結果後可選補資料、查看來源、比較、儲存、稍後再談；不強制完成 wizard，不把 journey progress 當記憶保存。

## Epic E3 — Canvas shared work surface（P0）

### E3-US01：意圖所需卡片動態顯示

驗收：Canvas 只顯示目前相關 focus/form/note/receipt/insight/next-step cards；新 card 不清除對話上下文，可更新、收合和鍵盤定位。

### E3-US02：advisor note 和資料候選區分

驗收：散文筆記預設 session-only；轉成 Fact candidate 時逐欄確認；取消、修改或刪除 note 不改 plan。

### E3-US03：資料收據

驗收：每欄 receipt 展示「聽到／顧問理解／待確認／已驗證／已保存／只供本次分析」及 destination；成功狀態只在 storage commit 後顯示。

### E3-US04：native chart / source navigation

驗收：圖表只取 typed evidence；提供文字摘要、期間、coverage、calc version 和 trace-to-source；模型不可輸出 arbitrary chart code。

## Epic E4 — 本機家庭計劃與金融引擎（P0/P1 分批）

### E4-US01：管理 household facts 和 scope

驗收：relationship、person identity、planning scope 和 completeness 分開；不要求姓名／生日；計劃範圍可 partial。每項財務資料可明確各選最多一位 owner 和 payer，預設 unknown，與成員納入／家庭完整性分開；未經 finance review 不影響彙總數值。

### E4-US02：建／改 Current revision

驗收：draft 和 published immutable revision 分開；預覽說明新增/更改；expected revision 過期時拒絕；成功後產生 receipt。

### E4-US03：純函式 projection

驗收：canonical events、period values、coverage、input hash 和 policy ID 完整；同一 input/version 結果完全一致，可逐事件對帳。

### E4-US04：收入支出／租屋／學校／借貸 templates

驗收：每種 template 有明確欄位、effective dates、currency、frequency、event semantics、validation 和 golden case；本金、轉帳、按金不被誤算為開支。

### E4-US05：財務結果不足時不補結論

驗收：缺收入、expense coverage、asset liquidity 或 education assumptions 時，UI 列明該缺項阻礙甚麼計算；不以空欄當零、不下 affordability judgement。

## Epic E5 — What-if、Actual 和審閱（P1 / finance gates）

### E5-US01：固定 A / typed B comparison

驗收：B 僅含 typed changes；A/Current 不變；相同欄位/期間衝突拒絕；A 更新只可預覽同步，不自動改歷史比較。

### E5-US02：採用比較

驗收：展示 base revision、change list、結果差異和被保留/刪除項；用戶明確確認後以原子交易建立新 Current revision。

### E5-US03：Actual observation

驗收：使用者可自選日期保存部分帳戶/估算餘額；空白非零；更正保留 provenance；不得回寫 forecast/current。

### E5-US04：Forecast-vintage comparison / rebaseline

驗收：只有在 D-011/012/金融 reviewer 批准範圍、日期可比和版本留存後才開發；沒有舊 vintage 時顯示缺失，不用新引擎重建舊 forecast。

## Epic E6 — 備份、復原、隱私（P0）

### E6-US01：可讀 local backup

驗收：完整結構化資料加 manifest/schema version 可匯出；檔內不含 transcript、token、prompt、model trace。

### E6-US02：restore preview

驗收：validate-before-write、衝突摘要、取消無副作用、明確確認、atomic commit、失敗恢復原資料。

### E6-US03：session/data separation

驗收：重開 app 會恢復目前 plan 的本機 transcript；未授權 session notes 不恢復。只有明確標記可用作近期上下文的已完成對話回合，並在當前 consent 有效時才可傳給模型；財務 facts/plan 仍只按允許欄位出現在 context。用戶可封存／還原對話；永久刪除需確認、移除本機標題與逐字稿，但保留 Goal、財務資料、Memory 和 ReviewSession／ActionItem 記錄，並保留無內容的 ID tombstone 供來源引用。

### E6-US04：全新平台起步

驗收：V4 建立空白、具 schema version 的新資料庫；不掃描、不複製、不自動匯入舊版 North Star 資料。V4 使用者從建立新計劃開始。此故事不免除 E6-US01–03 的 V4 備份、復原和 session/privacy 規則。

## Epic E7 — 品質與正式驗收（P0）

### E7-US01：固定 candidate gate

驗收：固定 source hash 上完整執行 repo 真正命令 `typecheck`, `test`, `build`, `test:e2e`，提供合成 household contexts，沒有真實家庭數據。

### E7-US02：獨立 finance / zh-HK / accessibility review

驗收：reviewer evidence 和已修問題逐項記錄；無法獨立核實的 persona simulation 不冒充用戶測試。

### E7-US03：release candidate traceability

驗收：PRD feature IDs → story → code/tests → fixed candidate → defect/review evidence 可追溯；未通過 gate 顯示 blocked/not accepted，不標 done。

### E7-US04：第一版 demo 真人任務測試

**作為**產品負責人，**我想**在第一版 demo 能操作後親自走查 Canvas 和多欄表單，**以便**確認顧問理解、欄位修改和保存收據是否一目了然。

驗收：以合成資料完成「說出一項意圖 → 看見顧問理解 → 填/略過相關欄位 → 更正一項 → 確認哪些已保存」；記錄困惑點和逐項修正。這項測試在可 demo 後執行，不阻擋目前規格完成或技術 spike。

### E7-US05：全功能完成後的個人例子整體測試

**作為**產品負責人，**我想**在所有已批准、仍在範圍內的規劃功能完成並通過工程驗證後，用自己的例子走完完整流程，**以便**檢查功能之間是否能連貫配合。

驗收：PRD、story 和 traceability 清單內所有 approved/in-scope 功能均已實作並有工程驗證；明確標記 deferred 的項目不阻擋，除非重新批准納入。先完成合成資料端到端驗證，再由產品負責人自行在本機產品中輸入個人例子。個人資料不得寫入 source、fixtures、一般 logs 或 screenshots；如會傳送到任何 model/provider，測試當時必須另有清楚的傳送同意。結果記錄使用不含個人金額或身份資料的摘要。

## 建議開發次序

1. E0 決策和核心 data/finance contract；
2. E1 最小 local provider + MCP read tool spike；
3. E2/E3 intent → multi-field form → receipt → deterministic chart 的垂直切片；
4. E4 重新實作最小家庭計劃和 finance templates；
5. E6 backup/restore 在正式資料累積前完成；
6. E5 增加比較、Actual 和後續金融能力；
7. E7 固定候選驗收，不以工程綠燈代替產品接受；個人例子整體測試排在所有 approved/in-scope 功能完成和合成端到端驗證之後。
