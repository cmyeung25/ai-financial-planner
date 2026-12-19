# North Star V4 本機垂直切片：驗收證據與缺口

2026-11-21 as-is capture follow-up — synthetic live replay and targeted checks: The advisor contract now directs the LLM to prepare a grouped FinancialFact candidate whenever a clear current-state amount does not fit the narrow direct-save route. Canvas renders separate values, labels unknown currency/tax/date metadata, and requires the user's confirmation before persistence. Candidate facts use unregistered as-is IDs and are excluded from deterministic calculations.

- An authorized three-turn `gpt-6-luna` replay used only the synthetic transcript: two separate monthly incomes (`52,000`, `36,000`) and cash (`2,400,000`). The model called `financial_facts.prepare_batch` and returned one pending fact per turn. On the broad-review turn, it retained all prior values in the reply and no longer replaced the candidate-aware response with the saved-only coverage checklist. The isolated plan stayed at revision 0 with zero saved FinancialFacts; the replay did not confirm or persist the candidates.
- The targeted advisor/runtime/capability suites passed 67/67 after the changes, including a regression test for candidate priority over budget coverage. `node --check` passed for the changed advisor, platform, UI and replay modules. `npm run typecheck` and `npm run build` both passed across 102 JavaScript modules. The live replay script cleans its temporary store on completion.
- A separate synthetic UI server was launched through the unique Portless URL `http://northstar-v4-canvas-review.localhost:1382/` using a fresh empty data directory; `portless list` showed the owned route and HTTP returned 200. Browser automation stopped after Chrome navigation because the helper could not determine the current URL with sufficient confidence. Therefore the UI source is syntax-checked and the route is reachable, but the actual candidate-card layout and click-to-confirm interaction still need visual browser acceptance. TLS was disabled for the temporary local route; its app, proxy and synthetic store were stopped and removed.
- No real household figures were used. This evidence does not approve holistic completeness, calculation mappings, a financial policy, or qualified finance review.

Earlier 2026-11-21 as-is intake note (historical state, superseded by the live replay above): advisor contract 2.8.0, shared model prompt and `intake.save_conversation_facts` had been updated to distinguish conversation evidence from saved coverage. At that point authorization and live model evidence were still unavailable; a later authorization and replay are recorded above.

2026-11-21 分階段財務規劃與分類月度收支更新：source 加入顧問理解／逐步整理／按月盤點／確定性分析的互動指引，分類預算及實際記錄、PlanRevision 快照引用、唯讀分類差額和明確確認的 Canvas 批次保存。對話中清楚提供的分類金額可按精確原句預填，不能核對就不預填，且不會因預填而寫入資料。Store v11 → v12 migration 不拆解舊五欄收支。此更新只屬 source/documentation，尚未 typecheck、build、測試、HTTP/Canvas walkthrough、live-model 或 finance review；此前所有證據不覆蓋這批改動。

2026-11-21 as-is-first 規劃入口更新：首頁開場白明確說明全面規劃先了解目前財務狀況，首個快捷入口改為逐步整理現況；目標規劃 prompt 和 advisor contract 要求在個人化分析前先了解相關 as-is 資料，並區分實際開支與預算安排。產品／UX／驗收文件已同步。此為 source/documentation 更新，尚未 typecheck、build、測試、瀏覽器驗收、live-model 或 finance review；此前證據不覆蓋這批改動。

2026-11-17 多計劃工作區更新：產品負責人要求為未來合成示範保留多個獨立計劃。已加入本機計劃索引、每計劃 JSON store、建立／列表／切換頁及舊分頁 scope check。修改過的 JS/MJS 檔案通過 `node --check` 語法核對；尚未執行測試、browser walkthrough、backup/restore exercise 或 crash recovery check。以下既有證據不覆蓋這項更新，不能據此宣稱多計劃功能通過驗收。

2026-11-17 對話紀錄保存更新：按產品負責人明確要求，目前 source 為每個計劃另存完整可見聊天逐字紀錄，重新打開計劃時載入。成功且允許的近期回合可在目前同意條件下重建模型上下文；未完成／失敗回合和 session-note 回合只顯示於本機紀錄，不提供為模型上下文。現有計劃備份不包含 transcript。這只是 source 實作，尚未測試、browser walkthrough 或納入以下證據；下方歷史測試不驗證此功能。

- 日期：2026-11-15（香港）
- 狀態：2026-11-16 late-turn 工具與平台結果呈現更新已完成 JavaScript 語法和目錄／schema／執行路徑靜態核對；尚未完成這批更新的行為驗收。ChatGPT plan-usage adapter 有合成 OAuth/Responses 證據但未完成 live account 驗收；產品、finance、privacy 和 accessibility 人工 gate 尚未全數通過
- 權威順序：本文件不改寫 `AGENTS.md` 或 `00–07` 決策；`08` 只作審查證據。技術決定記於 [ADR 0002](../adr/0002-local-product-slice.md)。

## 2026-11-16 source update — static audit complete, behavior not yet verified

- The current tool directory removes duplicate cashflow, coverage, and blank-form entries. It now exposes one read-only current-cashflow explanation, one combined coverage query, and one intake-form presentation capability. The late-turn source has 53 catalog capabilities, 34 directory schemas, and 32 runtime schemas. The old assistant-phase count is no longer used as a tool gate.
- The advisor may directly save a clear, source-bound household relationship or a new dated cash observation. Household inclusion/removal and actual-observation correction tools can prepare review cards from chat; the user still confirms these changes. The platform checks source excerpts, field formats, scope, revisions, and conflicts.
- The normal tool loop supports up to 10 calls and prepares at most one review candidate per turn. The model chooses tools by meaning and directory details, not keyword rules. User-visible model instructions require simple Hong Kong Traditional Chinese that a 12-year-old can understand.
- Static audit passed: `node --check` for all eight edited JavaScript files; all 53 catalog IDs appear in the platform execution dispatcher or its alias paths; 34 directory schemas map to 32 runtime schemas, with the two platform-only finalizers `plan.publish_revision` and `comparison.adopt` intentionally absent from model schemas; 29 tools are available in a normal turn and 32 when a budget form is open; the only form requirements are the three active-budget-form tools; and no assistant-phase or keyword availability gate remains. No tests, browser walkthrough, `npm run verify`, or live model call was run. This is source-level evidence only; earlier synthetic and built-package evidence below does not behaviorally cover this update.

## 2026-11-16 workspace and ChatGPT consent update — source changes, behavior not yet verified

- Desktop workspace now uses the full viewport width and height for the chat and Canvas, with separate scroll areas, tighter panel spacing, a one-line conversation heading, and shorter privacy copy. Narrow screens keep the stacked layout. This changes the current CSS/UI source after the earlier desktop and mobile browser evidence; those earlier screenshots do not verify the new layout.
- ChatGPT sharing consent is now in Settings, defaults to opt-in, and remembers the setting in browser local storage. The local service applies it only when ChatGPT is connected and enforces active session consent before model requests. Turning the setting off revokes current session consent and clears transient conversation/source context. The local-model adapter still uses its explicit per-session composer checkbox.
- `node --check` passed for the changed JavaScript modules. No browser walkthrough, responsive screenshot, automated test, `npm run verify`, or live model call was run for this update.

## 本次實際交付

- 自然語言規劃意圖由合成 fixture 或明確設定的 loopback 模型 adapter 送入 repo 內 harness。模型可建議一項核准 function tool；server catalog 驗證欄位、輸入及權限，domain logic 不由模型計算。
- Canvas 顯示核准的五欄月度表格。精確原句可以預填；欄位可直接輸入、估算、標示未知及提供年月。用戶亦可在表格開啟時以對話更正；更正保留未觸及欄位，且待確認前留在記憶體。
- Intake form 可由用戶明確暫時略過並在目前 service process 續填。平台以 typed session capability 驗證後只把非空欄位及可匹配來源保留在記憶體；空白欄位不變成未知或拒答，不寫 plan/backup，確認保存後清除，服務重啟清除。
- 2026-11-15 historical household flow (superseded 2026-11-16): the offline fixture selected a Canvas candidate only after a keyword-based record request, then waited for confirmation before saving. The current source lets the advisor decide whether save intent is clear and directly saves one source-bound relation when safe. Member inclusion and removal are now selectable from chat and still require the user to review the Canvas candidate.
- 表格提交後形成短期候選，每欄列出值／未知、狀態、來源與目的地。只有明確確認後建立不可變 plan revision 和保存 receipt。
- 保存結果後提供非強制的下一步選擇：更正／補充資料、比較另一安排、查看來源或稍後再談；按鈕只路由到已存在的 platform UI action，暫停不寫入新資料。
- `projectMonthlyCashflow` 以整數仙計算所列項目。輸入缺值／未知或不同生效月份時無數值結果；evidence 帶有 input hash、source fact IDs、policy ID、coverage 和 limitations。
- 月度現金流及 A/B evidence 以本機 `.ns-bar-chart` 呈現；附原生資料表、policy／period／generated time、coverage 說明及跳至逐項 source fact 的連結。非完整 coverage 不畫數值圖表，並顯示缺項。
- 工作列及明確自然語言意圖都可開啟固定 Actual 表格；可按日期保存單一現金帳戶或手頭現金觀察及 append-only 更正鏈。新現金帳戶有最多 80 字的本機短名稱供辨認；Actual 不會加總，亦不改 Current。工作列另有可編輯 Current、固定 A 的 A/B scenario 預覽、scenario 保存與採用、部分／已確認計劃範圍、revision 時間線，以及 backup export / restore preview。
- 明確要求「記低／做筆記」時，harness 可呼叫 `canvas.add_session_note`；platform catalog 驗證這是明確筆記意圖，且內容為本次用戶原句片段。Canvas 可列出、編輯和刪除 note。筆記只在目前 Node process 記憶體內，不進本機計劃或 backup，也不加入普通後續 model history；編輯／刪除不改 plan。
- 用戶可明確選取單一筆記並按「整理成計劃資料」。此 run 只向 harness 提供被選筆記，history 為空，且只容許 `canvas.present_intake_form`。本機合成顧問可把符合現有五欄 alias 的月度金額整理為待核對來源；platform catalog 逐欄要求原句、欄位 alias 及金額一致。新值開啟原有表格候選流程；有現存草稿時保留已填欄位。提交只建立 session candidate，明確確認前沒有 revision 或 saved receipt。無可解析金額時保留筆記且不建立候選。這只覆蓋目前五欄，不是通用 note-to-Fact extraction。
- `public/design-tokens.css` 與 `public/design-library.css` 為正式頁面及動態 controls 載入；`design-library.html` 展示同一元件族。
- backup restore 驗證 digest 和 schema/revision chain，要求 preview 後明確確認；stale preview 被拒絕，restore receipt 可重播。restore 後清空 in-memory conversation 和 pending candidates。

## PRD feature status

| PRD | 切片狀態 | 限制／gate |
| --- | --- | --- |
| P01 家庭範圍／財務參與者 | 第一版允許範圍已實作；其他身份／分攤能力未批准 | 可保存明確 child/partner 關係與可選年齡 observation，分開確認 planning inclusion 和 household completeness；已記錄成員可明確移除。每項財務資料各有最多一個 owner 和 payer，兩者預設 unknown；被 fact 引用的成員須先清除／更換引用才可移除。姓名／生日非必要、不收集；多重／共享 allocation 和任意關係編輯不屬已批准範圍。家庭完整性不從成員數推斷。 |
| P02 Current Plan／月度 projection | 部分 | 五個核准月度預算欄位與 immutable revisions 已有 typed、排序、來源連結及合計校驗的 current/proposed signed cashflow events；使用 HKD cents 和單一有效月份。尚無有效期分段與長期 projection templates；目前公式／事件語義仍是待 finance review 的單月候選政策。 |
| P03 Canvas／時間線／分析 | 已交付核心垂直流程；進階分析部分 | Shared Canvas 支援多欄表格、逐欄 lifecycle receipt、session-only deterministic analysis、保存後 evidence chart/table/source navigation、A/B 和 revision timeline。Session note 可編輯／刪除，明確選取後只可轉成目前五欄預算 candidate。尚無多指標時間序列圖，也未做任意物件 schema 的通用 note-to-Fact 轉換；新增圖表依賴批准的 projection data/policy。 |
| P04 A/B 比較 | 已實作現行核准資料模板的流程 | 固定 A、typed B 變更、預覽、明確保存和採用 revision 已有 E2E；目前只涵蓋租金及育兒／教育月額，輸出政策仍待合資格 reviewer 核對。 |
| P05 Actual 資產觀察 | 有限 | 可保存多筆帶日期的單一 cash account 或 cash on hand 觀察；更正以新觀察連回舊項，原記錄保留。沒有帳戶命名、多資產類別、資產加總或 forecast-vintage 比較。 |
| P06 Actual-vintage forecast | 延後 | 沒有 forecast-vintage policy 或歷史合同比較。 |
| P07 首頁指標／洞察 | 有限 | 所列項目的 deterministic 月度餘額及核准預算欄位覆蓋狀態；不是完整家庭指標或決策建議。 |
| P08 未來更新／rebaseline | 延後 | 不會改寫歷史或重建舊 forecast。 |
| P09 里程碑／退休 | 延後 | 無年齡、出生日期、FIRE 或退休適足性計算。 |
| P10 投資資金流／配置 | 延後 | 無投資配置、回報、提款或資產可用性模型。 |
| P11 物業／借貸 | 部分／延後 | 租住月額可作 what-if；無買樓、按揭、利息、按金或稅費計算。 |
| P12 保險／年金／逆按揭 | 延後 | 尚無產品專屬資料契約、來源證據及合資格財務審閱；不會推測保額、保費或年金結果。 |
| P13 購買力／壓力測試 | 延後 | 尚無獲批的名義／實質口徑、通脹／回報假設和情境比較政策。 |
| P14 本機保存／備份／復原 | 已交付單程序 V4 本機切片 | schema-versioned local store、完整性檢查、V4 backup、restore preview/confirmation、原子寫入及 transcript 排除已由合成測試覆蓋；corrupt digest 和截斷版本鏈均拒絕且不改變現有 store。沒有舊資料 migration。OS crash/power-loss、disk-full 和跨程序 concurrency recovery 仍待驗。 |

## 可重跑證據

2026-10-17 執行 `npm run verify`，source 與 built package 全數通過：

- `typecheck`：Node parser/module syntax check 通過，共 33 個 JS/module 檔案。Repo 沒有 TypeScript compiler；這項命令不代表 TS 靜態型別分析。
- `test`：42 項 Node built-in checks，涵蓋 session note 明確讀取權限、note conversion 時 history 隔離和 tool allowlist、session form draft pause/resume/discard 權限及空白／未知語義、local adapter 核准工具邊界、模糊家庭變化的工具攔截和明確子女關係記錄 intent、Canvas 確認／取消、成員規劃納入的明確選擇／版本／冪等重播／stale revision、對話原句不落盤、實際觀察 append-only 更正和 store reopen、schema 2 store/backup 遷移、corrupt／truncated backup 拒絕後 store 保持可讀、候選 fingerprint 穩定性，以及正式 UI typography／spacing／palette token 契約。合成 finance cases 使用 HKD 80,000 income、20,000 current rent、25,000 target rent、24,000 commitments 和 12,000 care/education；預期所列項目新租金餘額 HKD 19,000、current rent 口徑 HKD 24,000。這是工程回歸例，不是 reviewer-approved policy golden。
- `test:e2e`：source local server 通過 session note 明確意圖新增、列出、編輯、刪除、選取轉成待核對表格 candidate，確認候選未保存；亦以八輪合成訪談更正資料、暫時略過、取回草稿、回答原先留白欄位，並驗證未知狀態、估算、既有欄位、計劃 revision 和家庭範圍維持正確。家庭成員 E2E 驗證明確預覽、錯誤 token 拒絕、確認回條及 discard，並核對 confirmation 後 scope、facts 與 deterministic 金額不變。pause 後直接核對隔離 JSON store 與 native backup 都沒有 session draft 金額。其他測試包括 intent/form/validation/confirmation/save/evidence/A-B/scope/actuals/backup/restore/privacy/origin/conflict assertions。含 transcript 欄位的 payload 即使重算正確 digest 仍遭 schema 拒絕。
- `test:built`：產生資料隔離的 runnable `dist/` 並對打包版再跑同一 E2E。
- Browser walkthrough：以當前版本實際操作明確 session note 輸入及更新，確認 Canvas 顯示「本次工作階段」標示和編輯／刪除 controls；再在 budget form 開啟時記錄第二項筆記，確認表格仍留在 DOM 並可繼續。HTTP E2E 驗證刪除及保存邊界。早期 intake/save/analysis 流程也經瀏覽器操作：sample intent、欄位預填、合成數字、確認、HKD 19,000 deterministic analysis；A/B 以 30,000 新租金和 15,000 育兒／教育開支預覽為 11,000（相對 A -8,000），採用後成為 revision 2。亦檢查圖表 data table、source links 和下一步。視覺 QA 曾發現共用 `.ns-data-table` 的 740px 最小寬度造成圖表橫向捲動；專用 evidence table 已解除該寬度，重查後完整顯示。另修正 post-adoption stale-analysis bug。
- 不讀取、不修改 `.northstar-data/`；自動 E2E 使用 `.test-data/` 獨立資料夾。`dist/`、`.test-data/` 和 `.northstar-data/` 均忽略於 Git。

## 尚未驗收或決定

- 實際 local model endpoint 未提供；mock contract 通過不等於 live AI 正常。正式 Agent framework/provider 尚未由多候選 benchmark 決選。
- 本機 JSON store 的 backup/restore 路徑有 E2E，缺少硬斷電、寫入中斷、磁碟滿、跨程序並行和多視窗衝突 fault injection。
- finance reviewer 尚未核對 rounding、effective period policy、coverage 語義或 cases。所有展示結果均標記待審，不作 affordability、借貸、投資或退休結論。
- 尚無真人產品負責人走查、合資格財務審閱、privacy/security review、screen reader / WCAG 2.2 AA review；Codex 瀏覽器操作只算工程走查。
- 技術 adapter 只處理 loopback local model，尚未有 MCP transport 或 provider-compatible versions 管理。
- 一般意圖、Canvas 表格更正和用戶選取筆記轉換現共用 SSE progress/result/error/cancelled、Last-Event-ID 同程序重播、有限客戶端重連及 server-side cancel。保存、分析和使用者明確設定資料的動作仍由獨立 typed platform API 執行；尚未以 live slow local model 做 UI cancellation latency measurement。

## 2026-10-17 follow-up：note candidate 與 Canvas viewport

- 手動 Chrome walkthrough 使用隔離 `.test-data/owner-smoke/` 和合成 note「家庭每月實收收入大約 HK$80,000；每月其他主要開支大約 HK$24,000」：新增 note → 明確按「整理成計劃資料」→ 在 Canvas 同時看到待核對表格與原 note → 填入其餘合成示例 → 查看逐欄 candidate source → 確認保存 → 顯示 revision 1、回條、來源資料表及 deterministic 新租金餘額 HK$19,000 → reload 後仍見已保存計劃及本次 process 內的 session note。確認前 plan revision 維持 0；表格和 note source 都明示尚未保存／待確認。
- 增加年度收入邊界：`家庭收入每年 HK$960,000` 不會被重標成每月收入；該 note 留在工作階段，不產生表格候選或 plan revision。
- 首次桌面視覺檢查發現已保存卡片會把 document 撐高至 3,114px，且分享工作面不在內部捲動；只加父層固定高度又會把 Canvas cards flex-shrink 至約 5px。已把桌面工作區限制在 viewport 內，令每張 Canvas card 保留自然高度並在 Canvas 內捲動。修正後以 Chrome 1536×674 檢查：document 為 1536×674、沒有水平溢出、兩個工作面高度約 436px、Canvas content 獨立捲動；390×844 responsive viewport 下兩面板縱向排列且沒有水平溢出。確認沒有瀏覽器 console error。
- 隔離 workspace 的手動保存建立了合成 plan revision 1；資料只位於 `.test-data/owner-smoke/`。live local model endpoint 仍未提供，這次 browser walkthrough 使用合成顧問 fixture，不驗證真實模型品質。

## 2026-10-17 follow-up：八輪訪談與 session draft pause/resume

- 新增 `intake.get_session_draft`, `intake.pause_session_draft`, `intake.resume_session_draft`, `intake.discard_session_draft` typed capabilities 及同源 local API。自動頁面載入只讀摘要；只有點「繼續填寫」後才回傳欄位值和來源。丟棄須經二次明確 UI 動作。
- 合成旅程跨八輪更新同一個 Canvas draft：記錄估算收入、照顧／教育開支和其他主要開支，修正租金，再明確標示收入未知；暫停後留白的目前租金仍未提供，重新續填後才以新原句加入。逐輪 assertion 確認未觸碰欄位保留；pause/resume 期間 plan revision 維持 0、scope 維持 unknown。
- `npm test`：22 項通過；`npm run test:e2e` 與 `npm run test:built` 都通過八輪、pause/resume、估算／未知與確認保存前無持久化 assertions。此 fixture 證明 platform/harness contract 與資料流，不代表 live model 能力或真實 AI 訪談品質。
- 草稿只存在 Node process 記憶體，按服務重啟清除；不新增資料庫欄位、backup format 或 V4 migration。Browser QA 已核對「暫時略過」「繼續填寫」「丟棄」；丟棄前需第二次確認，原 plan revision 和回條保留。

## 2026-10-17 follow-up：store reopen regression 與 pause/resume Canvas QA

- 首次重啟既有 `.test-data/owner-smoke/` 時，完整性檢查拒絕了一項由會談筆記轉成的合成 Fact。store validator 原先沒有接受 `session-note:<noteId>` source ref 和固定 note-derived source label；加入這兩個明確白名單項目後，`test/local-store.test.mjs` 建立 note-derived candidate，commit 後以新的 store instance 重新開啟同一目錄，並核對 Fact 來源、revision 及 receipt。
- 同一個隔離目錄再次啟動成功。瀏覽器 reload 後顯示已保存 revision 1、兩個 note-derived source labels、receipt 和 deterministic HK$19,000 projection，證明該筆合成資料可在 process restart 後讀取。
- Chrome 實際操作「核對或更正資料」→「暫時略過並保留這份未保存表格」→「繼續填寫」→再次暫停→「丟棄草稿」→「確認丟棄草稿」。Canvas 呈現 5 項暫存欄位、空白／未知語義與 process-only 限制；確認後草稿卡移除，已保存 revision 1 仍在。八輪 source/built E2E 另驗證選擇性空白欄位續填時不改成拒答或 0。
- 服務 restart 後舊 browser session token 已失效，畫面回報「本機工作階段已失效」；reload 取得新的 session 後恢復正常。這沒有影響已保存資料或 plan revision；session draft 與登入頁面 session 都不跨 Node process。

## 2026-10-17 follow-up：子女關係候選與 schema v3 遷移

- 一般家庭生活變化先問最想處理的方向，未選定焦點時不開預算表或成員候選。用戶明確要求記錄自己的子女關係後才可經 `household.present_member_candidate` 建立候選；platform 以本輪原句逐字比對，再有限解析明述年齡。第三者、沒有關係主詞、多個關係／年齡或不合界線的值不產生候選。模型只能提出候選，不能呼叫確認保存能力。
- Canvas 先顯示原句、關係、年齡觀察、姓名／生日未提供、納入財務規劃未知和「不參與財務計算」。用戶確認後，typed capability 以 expected revision、idempotency 和 receipt 儲存結構化關係；來源原句只在記憶體候選中，不在 JSON store。取消候選不會保存或改變 scope。
- 為保存成員記錄而把 store schema 從 v2 升至 v3：每個 revision 新增 `members` 陣列，舊 v2 revisions 遷移為空陣列；v2 backup 經 digest 和 schema 驗證後可 preview／restore 並正規化為 v3。測試也確認結構錯誤的 v2 backup 會被拒絕。沒有舊家庭資料 import；這是 V4 自身 store/backup 的版本演進。
- `npm run verify`：26 個單元檢查、source E2E、built package E2E 全數通過。E2E 驗證候選未確認前 revision 不變、關係記錄不新增／更改財務 facts 或既有分析數值、計劃範圍仍未知、確認重播回傳原 receipt，以及原句不進持久化 JSON。
- Chrome 手動走查使用既有合成 `.test-data/owner-smoke/`：服務啟動成功讀取 v2 資料並遷移；既有 revision 1、五項合成預算、收據與 HK$19,000 deterministic analysis 仍可見。輸入「我個BB而家大約三個月大，想先整理家庭安排」後，Canvas 先顯示未保存候選；按「確認並保存關係記錄」後顯示 revision 2、成員關係收據及原來 HK$19,000 分析。停止並重啟 Node service、reload 瀏覽器後，revision 2、關係記錄與分析仍顯示；JSON 核對 schema v3、1 筆 active member，且不含該輪原句。範圍及納入狀態仍未知。手動試用 server 在 `http://127.0.0.1:4176/`，只綁 loopback，資料只在 `.test-data/owner-smoke/`。
- 驗證中的兩項舊斷言已修正：模型 adapter 工具數目從 4 增至 5 後，測試現在分別核對候選工具存在、確認工具不可見；E2E 改為比較家庭關係保存前後的財務 facts 和 evidence，避免錯誤假設既有完整合成預算必須變為 insufficient。修正後 source/built E2E 通過。

## 2026-10-17 follow-up：正式 Canvas 元件採用

- 正式 Canvas 流程列改用設計庫 `.ns-stepper`、`.ns-step` 和 `.ns-step__number`，以原生有序清單表達三個步驟；active step 使用 `aria-current="step"`，完成狀態使用 `data-state="complete"`。Canvas 深色表頭的專用樣式只調整元件對比和尺寸，仍由正式設計元件提供結構與狀態。
- 步驟卡狀態改用共用 `.ns-badge` saved/pending 變體，移除重複的 `status-chip` 元件樣式。Intake native table、HKD fields、receipt rows、evidence charts 和 next-step card 繼續沿用既有 `.ns-*` 原語；`styles.css` 保留頁面組合與佈局樣式。
- 重載既有合成工作區的 Chrome 頁面，accessibility tree 現在將工作流程辨識為清單和 3 個項目；桌面版共享 Canvas 的已保存計劃、收據、圖表、來源連結和下一步仍可見。這是工程走查，不是 screen-reader 或 WCAG sign-off。
- `npm run verify` 在只對隔離 synthetic E2E 開放 loopback 後全數通過：23 個 JavaScript/module source 語法檢查、27 項 `npm test`、source E2E、built package build/typecheck 和 built E2E。第一次未提權執行時，source E2E 的 loopback `fetch` 被 sandbox 拒絕；完整命令只在 loopback 權限允許後重跑成功。

## 2026-10-17 follow-up：local store atomic-write fault injection

- `createLocalStore` 增加程式內可選的 rename 前測試 hook；沒有對外 HTTP 開關，正式 server 沒有傳入。`persist` 在暫存檔寫完但 rename 失敗時會清理暫存檔，保留原檔和記憶體狀態，讓佇列能處理後續交易。
- 新的合成故障測試在保存交易中、atomic rename 前丟出錯誤，核對原 snapshot 和檔案 bytes 沒有改變、沒有留下 `.tmp-*`，同一 store 後續寫入成功，且新 store instance 可重開該版本。
- `npm run verify`：27 項 Node tests、source E2E 及 built-package E2E 全數通過。這驗證可恢復的 pre-rename operation failure，不等於斷電、磁碟滿、OS crash durability 或跨程序寫入已獲簽認。

## 2026-10-17 follow-up：目前計劃移除子女關係記錄

- 已保存的關係列在共享 Canvas 提供「從目前計劃移除」；操作先建立 15 分鐘有效的記憶體候選。Canvas 顯示子女序號、年齡觀察、未提供的姓名／生日、未知的財務納入狀態與影響範圍，並要求「確認從目前計劃移除」或「保留記錄」。
- 確認由 typed `household.commit_member_removal` 執行，平台以 expected active revision 和 idempotency key 建立 `remove-household-member` 新 revision。新 revision 只移除 active members 項目；不改 financial facts、plan scope 或 calculation policy。回條列出原觀察並標明歷史版本保留；重試回傳同一 receipt。丟棄候選不寫入新 revision。
- `test/household.test.mjs` 驗證預覽不改 revision、缺少確認和錯誤 token 被拒絕、成功移除後當前 members 為空且上一 revision 仍有記錄、facts 和未知範圍不變、重開後 revision chain 仍有效、receipt 可冪等重播，以及丟棄後不能提交。
- source 與 built E2E 另驗證 API preview 未保存、錯誤 token 拒絕、確認建立新 revision、財務 evidence 值不變、歷史 revision 仍保留關係記錄、當前 revision 沒有該記錄；backup/restore 回復最新狀態時仍保留較早 revision。
- Chrome walkthrough 使用隔離的 4177 synthetic demo：由空白 V4 store 輸入明述子女年齡，確認前保持未保存；Canvas 確認後出現 REV 01 和「從目前計劃移除」控制。打開移除預覽可見姓名／生日未提供、納入狀態未知及歷史保留說明；二次確認後出現 REV 02 removal receipt、資料不足的 deterministic analysis，且時間線顯示 REV 01 保留記錄、REV 02 從 Current 移除。reload 後仍見 removal receipt；當前資料列沒有 active member。工程走查不代表真人產品測試或 accessibility sign-off。

## 2026-10-17 follow-up：revision 時間線的逐項來源資料

- 時間線每個 financial receipt 欄位現在以獨立列呈現標準欄名、保存值／未知狀態、估算或確認狀態、使用者可讀來源標籤、生效月份及本機 Current 目的地。計劃範圍和 household relation 另顯示各自 destination 及 age observation；移除 receipt 明確保留「歷史版本保留」。
- 來源細節直接來自 immutable revision 的真實保存回條；不另外保存對話 transcript。每次只顯示該 revision 實際變動欄位，未變欄位仍在目前有效資料區呈現。
- source E2E 斷言五個合成預算欄位的 receipt 均有 source label 和 `2026-10` effective month；Chrome walk-through 在提交合成表格後開啟時間線，逐列確認五個變更的來源與月份可見。此為工程驗收，非 screen-reader / WCAG sign-off。

## 2026-10-17 follow-up：本機 run events、重播和取消

- 一般規劃意圖、Canvas 表格對話更正和用戶選取的 session note conversion 都先經 `POST /api/runs` 取得 server-generated run ID；harness 執行期間由 `GET /api/runs/:id/events` 以同源 SSE 傳送 started、user-facing progress、platform tool status、form/note/member candidate 和 terminal result/error/cancelled。只有簡短操作狀態與顧問對用戶的回答會作為事件公開，不傳 hidden reasoning 或 SDK trace。
- UI 以 `Last-Event-ID` 自動接回最多 5 次並延遲重試；事件序號可避免重覆處理。session token、loopback host、run ID 和事件編號都在 server 驗證，未授權讀取及跳到未出現的事件會被拒絕。頁面取消按鈕呼叫 `POST /api/runs/:id/cancel`，由本機 AbortSignal 停止模型／工具流程；取消／失敗回條會列出保留的 session-only note 和清除的未確認成員候選，並確認沒有寫入正式計劃。
- Run registry 僅在單一 Node process 記憶體保存最多 32 個 run、同時最多 1 個 active run，終止後最長 5 分鐘回放。它不保存完整 prompt/history、不寫入 JSON store 或 backup；結果 payload 只暫留 Canvas 要顯示的已核對欄位來源片段和 session-only note。服務重啟後不能恢復舊 run，亦沒有跨程序／多用戶傳輸保證。
- `test/run-registry.test.mjs` 驗證事件排序、從指定 event ID 重播、listener 斷開後 run 繼續、取消 signal、late result 不發布、已完成操作摘要、active run 上限和 retention expiration。source E2E 驗證 202 建立合約、一般意圖／表格更正／筆記轉換的 SSE terminal result、Last-Event-ID replay、缺少 session 和 future event ID 被拒絕、已完成 run 不會報告已取消；保存與分析仍走各自 typed platform API。
- `npm run typecheck` 檢查 25 個 JavaScript/module 檔；`npm test` 31 項全通過；source 與 built E2E 均通過。這尚未驗收真實 slow-model cancellation latency、頁面 reload 後接回或服務重啟恢復；form submit candidate、明確確認保存及保存後分析仍是獨立 typed request/response API，E1-US04 的 receipt／analysis run-event 次序尚未覆蓋。
- Chrome 1536×674 在乾淨合成 store 實際執行「搬屋與教育開支怎樣一起安排？」：對話顯示理解摘要；Canvas 顯示未保存五欄、只由原句預填的新租金 HK$25,000、來源片段及其餘空白欄位。沒有保存。重新載入後 Canvas 回到空白計劃；此瀏覽器走查沒有驗證 live slow-model 網路中斷或取消延遲。
- 新增三種 run action 後，再以 Chrome 在獨立空白 demo 進行合成走查：先自然語言建立五欄表格，再用對話把其他開支改為 HK$26,000，Canvas 原有新租金和來源保留；新增 session-only 筆記並明確選取轉換後，收入 HK$80,000、育兒／教育 HK$12,000 依筆記原句預填，其他草稿欄位亦保留。兩輪更正和轉換均仍為待核對草稿，沒有確認或保存。走查後重啟本機 demo 清除 process-only 草稿／筆記，空白計劃和乾淨 Canvas 留作實測起點。

## 本機手動實測

從 repo 根目錄執行 `npm start`。為保護已存在的本機資料，可在首次使用前指定空白 synthetic data path：

```powershell
$env:NORTHSTAR_DATA_DIR = ".test-data\owner-smoke"
npm start
```

使用者任務：描述搬屋／教育安排 → 在 Canvas 核對五個月額欄位 → 對話或直接編輯一項 → 查看候選每欄來源／狀態 → 確認並保存 → 核對 revision 收據和公式／限制 → 開啟版本時間線／A-B/備份工具。所有手動實測數字應使用頁面「填入合成示例」或其他明確虛構資料。

輸入「我個BB而家大約三個月大，想先整理家庭安排」會先看到聚焦追問；答「我想先處理托兒和住屋預算」後才出現相關表格。若要檢查 Canvas 關係候選，另輸入「請記錄子女關係：我個BB而家大約三個月大」；確認前不會保存，確認後只保存關係及年齡觀察，不會補姓名、生日、家庭範圍或納入狀態，也不會改變現金流計算。請只在合成資料目錄實測。

保存關係後，可按成員卡上的「納入目前計劃」或「暫不納入」，檢視目前和待保存狀態，再按「確認並保存」。回條與時間線應標示成員選擇；家庭範圍、金額 facts 和分析值應保持不變。按「保留目前狀態」會丟棄候選，不增加 revision。

在已保存子女關係的合成工作區，可按記錄旁的「從目前計劃移除」；預覽頁會解釋只移除目前計劃項目，並保留舊版本。選擇「保留記錄」不改版本；選擇「確認從目前計劃移除」會新增版本，可在時間線及本機 backup 內看到舊版本仍保留原記錄。

本次測試工作階段也留有可直接開啟的乾淨 demo：`http://127.0.0.1:4177/`，資料位於忽略追蹤的 `.test-data/northstar-v4-owner-demo-clean-20261017/`。它載入預設本機合成顧問 fixture，計劃尚未開始，資料只包含新的空白 V4 store。原先 4175 測試頁仍保留，使用合成欄位資料，不含對話原文。

## 2026-10-17 follow-up：Canvas 提交、確認與分析共用 run events

- 新增 `/api/runs` 的 `submit-form` 與 `confirm-form` actions。前者以 typed `intake.validate_candidate` 解析、驗證 Canvas 表格，只產生 session-only 候選並發布 `form-candidate` event；後者在使用者明確點擊確認後，透過 `intake.commit_budget` 保存，再由 `AdvisorRuntime` 選擇並呼叫 `finance.project_monthly_cashflow`。SSE 按序發布 receipt、analysis evidence 和 final 回覆；保存／計算仍由 platform catalog 和 domain logic 控制。
- 傳統 typed form routes 保留作相容性和 API tests；正式 Canvas 表格提交及確認 UI 已改走 run lifecycle。錯誤欄位細節會由 terminal error event 傳回 Canvas，確認後的 run 若分析失敗仍回傳真實保存回條及明確 error，不會把已寫入 revision 說成未保存。
- 表格驗證 run 和確認後 commit+analysis run 均不可取消，cancel endpoint 對 active 這兩種操作回 409。理由是候選驗證時間短，而確認後 revision commit 不可撤銷；在 commit 後如果允許通用 cancel，會容易把已保存副作用與取消狀態混淆。暫時代價是確認後需等到保存／分析結果。
- 加入 registry 單元檢查：non-cancellable run 的 cancel 不會觸發 AbortSignal；typed field error 會保留在終端事件。source/built E2E 驗證候選事件、candidate revision 未變、回條→analysis→final 順序、新 revision evidence、invalid fieldErrors、非取消契約及重覆確認的冪等回條。
- `public/index.html` 載入順序為 `design-tokens.css` → `design-library.css` → `styles.css`。為落實 09 的正式設計系統採用，主傳送、表格提交、候選確認、返回修改、資料狀態、表單錯誤摘要都使用 `.ns-button`、`.ns-badge`、`.ns-alert` 對應原語，頁面樣式只保留佈局／合成 demo 特例，並移除未使用的舊色彩 alias 和重覆 primary/quiet button component rules。實際 AX walkthrough 曾發現元件庫 `display` 規則令閒置頁面的原生 `hidden` 取消按鈕仍被公開；設計庫現在對 `[hidden]` 明確維持 `display: none`，Chrome reload 後該按鈕已從 idle accessibility tree 消失。
- 實際 Chrome walkthrough 使用隔離合成 store：由示例提示開始，自然語言只預填原句明述的新租金 HK$25,000；五欄填入合成例 HK$80,000 income、HK$20,000 current rent、HK$25,000 target rent、HK$24,000 commitments、HK$12,000 care/education；Canvas 顯示逐欄候選來源，確認後顯示 REV 01 回條、CURRENT deterministic HK$19,000 月度餘額、HK$24,000 current-rent 餘額、原始欄位表和計算限制。此走查實際跨過 browser UI 的新 SSE submit/confirm 路徑；所用數字均為虛構。
- 完整 `npm run verify`：Node syntax/module check 25 個 JS source，32 項 built-in unit tests，source synthetic E2E、build、built-package E2E 全數通過。一般 sandbox 第一次跑 E2E 因 loopback fetch 被擋而回 `TypeError: fetch failed`；明確只允許測試程序對隔離的 `127.0.0.1` loopback 後完整命令通過。此為 sandbox 權限失敗記錄，非測試成功。
- 仍待觀察：live local model quality/latency、post-confirmation model failure in browser UI、人工產品走查、qualified finance review、privacy/security review，以及 WCAG/screen-reader sign-off。上述驗收僅支持 local synthetic slice，不代表 PRD 所有 P01–P14 或正式 release gate 完成。

## 2026-10-17 follow-up：Actual 更正預覽與不可分叉歷史

- Canvas 時間線只為尚未被後續更正取代的 observation 提供「以新觀察更正」。表單帶入原日期、範圍、金額及估算狀態；範圍鎖定為原 observation，日期與金額可核對後修正。確認卡展示前一 observation 的值、來源標籤和記錄時間，以及待保存的新值。
- `/api/actuals/preview` 和 confirmed-write capability 都拒絕異範圍、更正鏈中已被取代的來源；同時待確認的舊 candidate 在確認時會再檢查。Local store 的序列化 write queue 再檢查來源與更正鏈，確保同一舊觀察不會被分叉成兩項更正。成功只追加新 actual observation 並保存 `supersedesObservationId`，原觀察不變；沒有新增 Current revision、計算加總或改動 forecast。
- 新增 `test/actuals.test.mjs`：保存原 observation 和更正、同一 key 重播回傳同一 ID、異範圍來源拒絕、舊來源分叉拒絕、store reopen 保留兩項資料，且 Current revision 仍為 0。`scripts/verify-demo.mjs` source/built E2E 另檢查錯誤範圍、候選未保存、確認後原值保留、新值連回舊 ID、舊 candidate 不能再提交，以及 Current revision 不變；backup/restore 驗證也包含兩項 observation。
- 本輪 `npm run verify` 通過：26 個 JavaScript/module 檔語法檢查、33 項 Node tests、source E2E、build、built E2E。E2E 為 HTTP/API 操作；因桌面 Computer Use helper 的 Chrome 控制授權在此工作階段逾時，本輪沒有完成新的瀏覽器視覺走查，也沒有因此執行 UI 操作。產品負責人實測、視覺／讀屏和 WCAG 審查仍待完成。

## 2026-10-17 follow-up：明確成員規劃納入與完整合成 demo

- 延續 Domain contract 中 `Person.isInPlanningScope?` 的區分，成員在新記錄中仍由 `unknown` 開始；只有在成員卡選「納入目前計劃」或「暫不納入」後，Canvas 才建立 memory candidate。預覽展示目前值、待存值和影響；確認才呼叫 confirmed-write capability，建立新 immutable revision 和 receipt。`expectedRevisionId` 防 stale write，candidate ID 作 idempotency key；取消候選不新增版本。
- 延續的 `members[].planningInclusion` 欄位只把 enum 擴成 `unknown | included | excluded`，沿用 schema v3，既有 store/backup 不需新 key 或 migration。收據驗證比對前後 member revision、來源標籤、scope 和 facts；金融計算不讀取成員納入狀態。
- `test/member-inclusion.test.mjs` 驗證明確 action/confirmation、版本與 receipt、冪等 replay、stale revision conflict、store reopen，以及 scope/facts 獨立不變。首次測試錯把 API 的 revision summary 當作完整成員 snapshot（API 只公開 memberCount）；依資料邊界改以隔離測試 store 檢查 immutable revision payload。
- `scripts/verify-demo.mjs` 擴充 source/built E2E：restore 後新增合成成員、preview 不保存、錯誤 token 拒絕、明確確認新納入狀態、檢查 scope/facts/deterministic value 不變，並驗證 discard 無 revision。`npm run verify` 完整通過：27 個 JS/module syntax checks、34 項 Node tests、source E2E、build 與 built-package E2E。
- In-app browser 1280×720 walkthrough 實際完成自然語言意圖、由原句預填新租金、五欄 synthetic budget 表、Canvas 驗證候選、明確確認及 REV 03 收據；CURRENT analysis 顯示 deterministic 所列項目新租金餘額 HK$19,000、目前租金口徑 HK$24,000，附來源表和限制。另完成關係候選與納入狀態 UI 確認，Canvas 顯示 REV 01 關係、REV 02 納入、家庭 scope 仍未知。
- 這次 UI store 只在忽略追蹤的 `.test-data/member-inclusion-review-20261017/`；資料全為示例。沒有讀寫 `.northstar-data/`。畫面標示預設為 synthetic fixture，沒有連接 live model；政策仍待合資格 finance review。此次 walkthrough 不等同 product owner usability、privacy/security、screen reader 或 WCAG sign-off。
- `npm run test:e2e` 在一般 sandbox 先因 loopback fetch 遭拒而失敗；只對隔離合成 E2E 允許 loopback 後，該測試及完整 `npm run verify` 通過。Node HTTP 服務維持只綁 `127.0.0.1`；工作階段 demo 可由 README 的 `http://127.0.0.1:4188/` 試用。

## 2026-10-17 follow-up：新家庭變化先選規劃焦點

- Synthetic advisor 對「我個BB而家大約三個月大，想先整理家庭安排」先詢問最想處理的方向；沒有立即建立 household member candidate 或打開預算表。回答「我想先處理托兒和住屋預算」後，才開啟相關五欄表格。Source/built E2E 讀取確認前後的 store snapshot，revision、scope 和 members 都沒有因追問或選擇焦點而改變。
- 家庭關係只在用戶明確要求記錄並清楚指明自己的子女時提出待確認候選；harness 會攔截過早的表格／成員工具建議，catalog 也會獨立拒絕沒有明確記錄意圖的候選請求。候選仍需 Canvas confirmation。第三者與無明確關係主詞不產生候選。直接關係記錄使用「請記錄子女關係：我個BB而家大約三個月大」合成句。
- Local model adapter 的 system prompt 現要求新家庭變化先聚焦，也限縮候選只用在明確記錄請求。Mock adapter test 檢查了提示詞，但沒有 live local model endpoint；語義遵循與回覆品質仍未驗證。
- 初次完整驗證在一條較後的 E2E 附加流程失敗：該 fixture 重用了「整理家庭安排」作為明確記錄關係請求。改成明確記錄句後，`npm run verify` 通過：27 個 JS/module syntax checks、34 項 Node tests、source E2E、build 及 built-package E2E。此 E2E 需只對隔離測試程序開放 loopback `127.0.0.1`。

## 2026-10-17 follow-up：窄視窗 Canvas 及最新完整驗證

- 桌面寬度不足以並排呈現對話與寬表格時，工作區現在改為上下排列。Chrome/in-app browser 866×668 走查：先輸入合成家庭變化得到焦點問題；回答尚未決定時沒有開表格；選擇托兒和住屋預算後，Canvas 顯示五欄表格。主要送出控制在對話面板可見；表格 `scrollWidth` 與可視寬度均為 758px，沒有橫向溢出。
- 同一頁以 Tab 實際走查焦點順序：對話輸入 → 傳送按鈕 → Canvas 表格 → 五列欄位／資料狀態／未知選項／日期控制 → 略過與核對按鈕 → 工作列控制 → 頁首連結，再循環回到對話；未見鍵盤焦點陷阱。原生月份日期欄會逐一暴露月／年子控制。這只證明該條路徑的鍵盤可達性；完整鍵盤、讀屏和 WCAG 2.2 AA review 仍待做。
- 失敗與修正：先前 866px 寬度仍採兩欄，令表格橫向溢出；把窄桌面斷點改為單欄並微調頂部留白後，表格可視寬度與容器相同。此視覺檢查不代表鍵盤、讀屏或 WCAG 2.2 AA 驗收。
- 隱私文案依顧問模式切換：合成模式說明不會傳送對話或表格；loopback 模型模式說明一般回合最多攜帶最近 12 則對話、表格更正會帶目前草稿摘要、筆記整理只帶所選筆記和本次指示，並明示沒有雲端 fallback。Chrome reload 確認預設模式文案可見；單元測試驗證兩種模式的內容。尚未對 live local model endpoint 進行實際傳送測試。
- 短版資料範圍提示已放在輸入框和送出按鈕之間，初次送出前可見。首次 866×668 走查發現新增提示把按鈕推到視窗下緣；縮短窄桌面訊息區和示例區留白後，第二次檢查確認短版提示與完整送出按鈕同時可見。
- 該階段執行的 `npm run verify` 通過：36 個 JavaScript/module 語法檢查、44 項 Node built-in tests、source E2E、local-model consent API integration、build 及 built-package E2E。E2E 在一般 sandbox 曾因 loopback `fetch` 權限被擋；只對隔離測試程序允許連接 `127.0.0.1` 後完整命令通過。
- 該階段的 E7-US01/E7-US03 候選證據：`npm run candidate:fingerprint` 在該次完整驗收前後都輸出 SHA-256 `2db1b0ef80e854493519003865db1d757c5810be15593f3f790d1f8841185613`（55 個輸入檔），`npm run verify` 通過於該 fingerprint；目前 candidate fingerprint 和 PRD→story→code/test→gate 對照見 `docs/v4-rebuild/11-candidate-traceability.md`。Node.js 22.17.1、npm 11.7.0、package 0.2.0、JSON schema v3；沒有 Git commit，fingerprint 不是 VCS commit。
- Typography、spacing 與 palette token 收斂：正式 CSS 不再直接指定字級、Georgia 字體、hex/rgb 色彩或純黑白文字色值，常用 8–48px 緊湊版面間距改用 V4 spacing tokens；`test/design-system.test.mjs` 會檢查載入順序、字體、色彩與這組常用間距不退回硬編碼。此次維持原有間距尺寸。
- 完整驗收後重新載入 `http://127.0.0.1:4190/`；空白工作區、資料流提示、對話輸入、送出按鈕和共用 Canvas 顯示正常。沒有提交候選或寫入新計劃資料。
- 本次手動畫面停在空白預算表候選；未提交表格、未新增 plan revision，也沒有讀取或修改 `.northstar-data/`。實測 demo 使用獨立 `.test-data/northstar-focus-demo-20261017/`。
- Synthetic fixture 依靠有限關鍵字規則辨認這組示例意圖，涵蓋規格案例而非自由語義理解。可用的本機模型 adapter 收到同一順序約束，但尚無模型品質和延遲證據；這項取捨保留在本機可離線實測，不宣稱 AI 顧問能力已廣泛驗收。

## 2026-10-17 follow-up：本機模型明確同意與撤回

- 本機模型模式的輸入區現在要求每個 Node process 內明確勾選同意，並在控制旁列明一般回合最多 12 則近期對話、表格更正的草稿摘要、單一所選筆記範圍、loopback 目的地和無雲端 fallback。預設 synthetic mode 不傳送資料，因此不顯示同意 checkbox。
- API integration 使用隔離的 loopback mock provider：未同意時 `/api/runs` 回 403，provider 收到 0 個請求；同意後 provider 收到當輪文字；撤回後一般 run、直接表格更正、筆記轉換和舊式保存／分析路由均回 403；再次同意後新一輪不包含撤回前的對話 history。單元測試確認撤回 aborts in-flight model signal、會忽略即使 adapter 無視 abort 才抵達的舊回覆，synthetic mode 仍可離線工作。Consent 存於記憶體，restart 後重新要求同意。
- 首次在一般 sandbox 跑 `npm run test:consent` 受限於 `connect EACCES 127.0.0.1`；在只允許本機 loopback 的批准執行中重跑成功。這個測試沒有呼叫外部 provider，也沒有使用真實家庭資料。Live-model behavior 和 privacy/security review 仍未驗收。
- 最新完整 `npm run verify` 通過：36 個 JavaScript/module syntax checks、45/45 Node tests、source E2E、local-model consent API integration、build 和 built-package E2E。`npm run candidate:fingerprint` 在 verify 前後都為 SHA-256 `89035a4458481fbc10395509b1c2794e5eabf0f01122ae89b0b26bec51546051`，共 58 個輸入檔。

## 2026-10-17 follow-up：語意文字對比回歸檢查

- 對語意色 token 的主要文字／底色配對新增計算對比測試，包含正文層級、反白文字、主次動作，以及各狀態標籤；門檻是正常文字 4.5:1。首次測試暴露 `--ns-text-faint` 在白色工作面僅 2.56:1，以及 `--ns-text-muted` 在 app 背景略低於門檻。將淡色文字從 `#94A3B8` 改為 `#6C7681`，並把 muted 語意色調至較深的既有藍灰 token。前者來源標籤仍較 muted 次要，但維持可讀對比。
- 首輪 `npm test -- --test-name-pattern=design-system` 顯示 npm 不支援該旗標並忽略過濾；完整 Node test suite 執行後為 45/46，失敗精確指出 muted-on-app 配對。修正後 `npm test` 通過 46/46。這是 token 級自動檢查，不覆蓋 gradients、所有狀態下的組合、非文字圖形、鍵盤焦點或屏幕閱讀器，所以不等同 WCAG 2.2 AA 審批。

## 2026-10-17 follow-up：對帳式月度現金流事件

- 目前租金與新租金方案改由固定順序的 typed event rows 解釋：正收入、負支出、HKD signed cents、生效月份、來源 fact、certainty 和來源標籤；current/proposed 總和必須與對應 deterministic evidence 完全相等。當必要欄位未知或月份不一致時不建立部分事件序列，也不產生數值總和。owner/payer 欄位留 `null`，限制文字說明未分配，不推斷成員責任或 household completeness。
- Canvas 由同一 evidence 呈現兩組逐項事件及各自餘額；不再依 UI 自行推算符號／公式。store 在載入時驗證 event shape、來源對照、序列順序與總和，防止不一致 evidence；不改 schema v3，舊 evidence 沒有事件欄位仍可讀。`test/domain.test.mjs` 檢查順序／總和／輸入順序不變性；`test/local-store.test.mjs` 檢查保存、舊 evidence 相容和金額竄改後 fail closed；source/built E2E 檢查來源鍵和總和。
- 此功能只覆蓋單月四個收支欄位，不是 canonical 多期間 projection、資產／負債 event stream 或已批准的金融政策。完整 `npm run verify` 通過：36 個 JavaScript/module syntax checks、47/47 Node tests、source E2E、local-model consent loopback mock integration、build 和 built-package E2E。Fingerprint 前後一致為 SHA-256 `8a866bb66c32a3907643fcf44259aa4ec2f4c8350c4f9f48f659f0fc06e7fef6`（58 files）；只使用隔離合成資料與 `127.0.0.1` loopback mock，未使用真實模型或家庭資料。

## 2026-10-17 follow-up：阻止本機模型 redirect 外送

- Model adapter code review 發現 `fetch` 的預設 redirect 行為會跟隨已設定 loopback 服務的 HTTP redirect；這可能把已同意傳送的 prompt 轉到另一個主機。沒有觀察到真實外送或呼叫外部服務。現在 adapter 設定 `redirect: "error"`，並以清楚錯誤停止，保留 no-fallback 行為。
- 新增本機 integration test：一個合成 loopback provider 回 HTTP 307 到第二個 `127.0.0.1` test server；第一端點只收到原 request，redirect 目標收到 0 個 requests／body。`test/local-model.test.mjs` 共 6 項通過。這不測 live model 的品質，也不改變每次服務啟動後須重新同意的流程。
- 最新 `npm run verify` 通過：36 個 JavaScript/module syntax checks、48/48 Node tests、source E2E、consent API mock integration、build、built-package E2E；fingerprint 前後一致為 SHA-256 `0ba5541eb50ee7ad2bab1cc17e5bd3a4d8ab332d5bf0e3a2dc2bca09290f4899`（58 files）。UI demo process 使用 `.test-data/northstar-v4-owner-demo-20261017/`，只保存隔離合成資料，於 `127.0.0.1:4192` 提供測試。

## 2026-10-18 follow-up：伴侶資料、owner/payer 與可試用切片

- 按最新產品負責人決定，每項財務資料最多明確指定一位 owner 和一位 payer。Canvas 選擇可為本人或已記錄成員；新記錄預設兩者未知。型別欄位、保存回條、revision facts 和 deterministic cashflow events 保留這些引用；計算加總忽略它們，未實作共享分攤或個人份額。被已保存 fact 引用的成員不能直接移除，需先清除或更換引用。
- P01 關係候選擴展至明確要求記錄的本人伴侶；未清楚要求時不建立記錄，第三方關係拒絕，Canvas 確認後只保存明確的關係觀察，不推斷姓名、生日、納入狀態或家庭完整性。Store schema 從 V4-local v3 升到 v4；v3 facts／backup 遷移新增 `ownerId: null`、`payerId: null`，保留 revisions、成員及舊回條。這是 V4 本機 store 的內部演進，不是舊家庭資料遷移。
- 首次 full verify 在一般 sandbox 的 redirect integration 測試因本機 loopback 連線被拒而失敗（51/52）；允許測試程序連到隔離 `127.0.0.1` 後，該 redirect test 通過。第一次完整 elevated verify 又發現 E2E 步驟錯把「目標租金由 30,000 改為 25,000」與「新增 owner/payer」的結果變化混在一起；把 E2E 改成先保存未知歸屬的同額 25,000，再只加入歸屬作對照，source/built E2E 均通過，兩組 deterministic 結果一致為 1,900,000 HKD cents。這是驗收 fixture 的基準錯誤，不是公式變更。
- Harness/model path evidence is intentionally split: `test/runtime.test.mjs` uses injected mock model responses to exercise the allowlisted model → typed tool → result back to model loop; `test/local-model.test.mjs` checks the loopback adapter wire contract and redirect rejection; consent integration uses only a loopback mock. Source/built end-to-end currently uses the offline synthetic advisor. No real model service was available, so live model language quality, tool-selection quality and latency are still unverified.
- 最終 `npm run verify` 通過：36 個 JavaScript syntax/module checks、52/52 Node tests、source E2E、loopback consent API integration、build、built-package E2E。Redirect 測試和 source/built HTTP E2E 都只操作隔離合成 fixture；沒有真實模型或外部 provider。`npm run candidate:fingerprint` 在整套 verify 前後一致為 SHA-256 `1bf5b60da534444670a7819f42443630433eead41785a2adfa5ddd457e362bf1`（58 files）。
- 可供產品負責人實測的 service 使用 `http://127.0.0.1:4193/` 和新建空 store `.test-data/northstar-v4-partner-attribution-demo-20261018/`；離線 synthetic advisor 預設，不會使用即時模型。這次新 owner/payer UI 尚未做人工瀏覽器視覺走查；owner usability、qualified finance review、live model quality/latency、獨立 privacy/security 及 WCAG/screen-reader sign-off 仍未驗收。E2E/API 證據不代表這些 gate 通過。

## 2026-10-18 follow-up：Agent harness 比較與最終驗收

- 同一個 synthetic model→typed capability→model 流程以 OpenAI Agents SDK 的 `ScriptedModel`/`Runner` 和 Vercel AI SDK 的 `MockLanguageModelV3`/`ToolLoopAgent` 執行；兩者都完成兩次 model call 及一次能力呼叫。另以合成工具錯誤和已取消 signal 比較邊界。Agents Runner 在預先取消時沒有呼叫 model；Vercel adapter 會進入一次並觀察 abort。production adapter 明確將 capability failure 當失敗回報，不發布成功回條或分析。單次暖啟動時間和安裝樹大小只作方向性資訊，詳見 ADR 0004，不是效能結論。
- 採用 `@openai/agents@0.20.0` 與 `zod@4.6.7`，由 Runner 控制模型／工具循環；本機 Node adapter 使用同一 harness。loopback mock provider 現在在同一服務流程內完成 intent→表格工具→Canvas form event→typed validation→未保存 candidate→用戶確認→本機 revision/receipt→deterministic finance tool→analysis event；測試核對各階段只有白名單能力可用，HK$19,000 由平台 evidence 產生。沒有 live local model/provider，故未宣稱即時模型能力或品質驗收。MCP transport、framework streaming 及外部 provider 仍未決定；目前 harness adapter 不支援 token streaming，Canvas 只顯示應用層 SSE 進度。
- `npm run verify` 最終通過：37 個 JavaScript syntax/module checks、56/56 Node built-in tests、source synthetic E2E、loopback consent API integration、build 和 built-package E2E。涵蓋該使用者確認的「每項各一人」owner/payer：分開保存、每角色最多一人、初始未知且不改變 HK$19,000 synthetic analysis。這是工程證據，不是 finance policy approval。
- 同一次驗收前後的 SHA-256 candidate fingerprint 均為 `8774fd8bea2ae8ce82d88ad65ea0abb719fd9e131e9a5229fea7c6bfe6700c98`，61 個輸入檔；輸入包括 package lock、Agents SDK full-loop integration 和 ADR 0004。它不是 Git commit；workspace 沒有 Git repository。
- 失敗案例：從 root 對 npm registry 取回 dependencies 時 DNS lookup 回報 `ENOTFOUND`。沒有停用 TLS 驗證；利用 `.test-data/harness-spike/` 已安裝的 candidate package metadata 建立 root lockfile，並在目前 dependency tree 驗收。`npm ls --all --depth=0`、完整 tests/build 通過，但乾淨 `npm ci` 未驗證，須待 registry 可連線後補做。
- 一般 sandbox 曾拒絕 loopback HTTP E2E；最終完整驗收只對 synthetic test processes 開啟 `127.0.0.1` loopback 後通過，沒有呼叫外部服務。live model、乾淨安裝、owner 的人工 task acceptance、合資格 finance review、獨立 privacy/security、完整 WCAG／讀屏仍未驗收。
- 可供人工試用的服務設定於 `127.0.0.1:4194`，空白資料目錄為 `.test-data/northstar-v4-agent-demo-20261018/`，預設離線 synthetic advisor。建議先輸入「我想搬屋並比較租金，每月……」或選「搬屋與教育開支怎樣一起安排？」，再於 Canvas 核對合成示例；owner/payer 每欄都可各自保留未知或選一名已記錄成員。試用說明見 root README。

## 2026-10-18 follow-up：自然語言現金流來源說明

- 按用戶確認，每項財務資料的 owner 和 payer 各自最多一人；兩個角色可獨立保持未知。source explanation 只列已保存 facts 及其明確歸屬，不會推斷缺失的 owner/payer，也不把歸屬加入總額。
- 新增 typed read capability `evidence.explain_current_cashflow`。harness 對「這個每月餘額是怎樣計出來的？」選擇此能力後，platform 從目前 active revision 重新執行 deterministic cashflow domain logic，回傳 evidence 和被引用 source facts。沒有版本時明確回 unavailable。讀取不建立新 analysis、revision 或 receipt。
- 合成 source E2E 確認 5 個相關來源欄位及 1,900,000 HKD cents 證據可到達 Canvas event，active revision、保存分析數量不變。Agents SDK consent integration 使用 loopback mock provider 走過自然語言 tool call；並檢查 follow-up provider request 不包含 evidence 金額或來源標籤。結果和來源留在本機 Canvas。這是工具流程和資料邊界證據，沒有真實模型 endpoint 或 Cantonese quality evidence。
- `npm test` 新增 framework capability routing coverage；`test:consent` 新增完整 read-only source explanation/data-not-forwarded assertions；source/built E2E 驗證同一能力。最終 fingerprint 和完整 `npm run verify` 結果列於 `11-candidate-traceability.md`。
- 首次隔離瀏覽器走查發現 UI ES module `/advisor-disclosure.mjs` 缺少 MIME mapping，頁面外殼可見但互動程式未初始化；這是 source/built API E2E 原本未覆蓋的 runtime failure。`src/server.mjs` 現將 `.mjs` 以 `text/javascript` 提供，`scripts/verify-demo.mjs` 對 source 與 built server 都驗證 module status/MIME，修正後完整 `npm run verify` 再次通過；Chromium network events 也確認 `/app.js`、三個 imports 及 `/api/state`、`/api/consent` 請求成功。
- 修正後以獨立 `.test-data/northstar-v4-ui-qa-20261018/` 進行 1280×720 瀏覽器 walkthrough：點合成搬屋情境後 Canvas 開啟五欄表格，原句只預填 HK$25,000 新租金；填入 HK$80,000 收入、HK$20,000 目前租金、HK$24,000 其他開支和 HK$12,000 育兒教育估算後核對，確認前未保存。確認後出現 REV 01 本機 receipt、所列項目 deterministic HK$19,000 每月餘額、逐項 current/proposed 對帳；再於對話問「這個每月餘額是怎樣計出來的？」後 Canvas 顯示只讀計算來源卡和五項欄位來源。每項 owner/payer 留在未知且不影響餘額；對話及示例數字全為合成資料。產品負責人自己的任務可用性驗收及 finance policy approval 仍未通過。
- 未改變待審政策：現金流候選公式仍需 qualified finance review；這項功能只解釋目前已支持的單月列項結果，不構成建議、負擔能力或完整 household cashflow 結論。

## 2026-10-18 follow-up：自然語言資料覆蓋查詢

- 新增唯讀 typed capability `planning.get_budget_coverage`，欄位清單直接取自核准 `family-budget-v2` schema。harness 對「我還差哪些資料？」及「仲有咩資料未提供？」等意圖選取此能力；平台回傳欄位已提供、明確未知或尚未提供狀態、確認程度、有效月份、來源和是否為現金流分析必要欄位。沒有保存版本時所有欄位維持尚未提供，計劃範圍仍明確顯示未知。
- Canvas 以清單逐欄呈現狀態，另提供「開啟預算表格」回到既有輸入能力。欄位狀態不推論家庭完整性；能力輸出不含金額，不呼叫財務計算、不建立分析、回條或 revision。模型 follow-up 只收到固定、無金額的 Canvas 引導文字。
- 合成 E2E 驗證空白本機版本和已保存版本：空白時五欄均為尚未提供，保存後五欄均由目前 active revision 標示已提供；兩次查詢都保持 revision 和 analysis 數目不變。單元測試另覆蓋估算、明確未知、尚未提供及不回傳金額。loopback mock model consent flow 檢查工具選擇及 follow-up payload 不含已保存金額。
- `npm test` 通過 59/59；完整 `npm run verify` 通過，包括 37 個 JS syntax/module checks、source E2E、本機模型同意與 mock provider、build、built-package E2E。首次執行時新增 CSS 的固定間距被設計系統測試拒絕，已改為 spacing tokens；一般 sandbox 亦阻擋 loopback mock，最終完整驗證在只允許合成測試程序使用 `127.0.0.1` 後通過。
- 這些是合成工程證據，未證明 live model 的粵語意圖選擇品質。Canvas 新卡仍需產品負責人實際 task walkthrough、視覺及讀屏檢查；P07 仍非完整首頁洞察。

## 2026-10-18 follow-up：逐欄資料收據狀態

- 依 E3-US03 補足 Canvas 表格確認卡和本機保存回條。確認前，每欄呈現來源描述、顧問理解的標準化值／未知與 certainty、生效月份、核准欄位格式驗證結果、待用戶確認狀態和本機保存目的地；確認後，每欄回條呈現來源描述、理解值、本機格式／版本檢查及實際提交的 Current revision。owner/payer 仍各自未知或一人，僅顯示為追溯欄位。
- 原始對話仍只在 session 中；保存回條使用可讀來源描述，不記錄原句。這個 intake path 只支援明確確認後保存，沒有 session-only financial analysis path；因此不會標示某金額「只供本次分析」。session-only advisor note 仍有自己清楚的工作階段狀態，不能當作已保存資料。
- `scripts/verify-demo.mjs` 對 source 和 built service 所提供的 Canvas JavaScript asset 檢查每階段狀態標籤；現有 E2E 同時驗證 format validation、顯式確認、commit receipt 和 deterministic analysis。這是 bundle／API 工程證據，不等同瀏覽器實際渲染、鍵盤或讀屏驗收。嘗試以桌面 in-app browser 連到 `127.0.0.1:4194` 時得到 `ERR_CONNECTION_TIMED_OUT`，因此沒有把本次新狀態文案列為視覺走查通過。
- handoff 中較早的自建 harness 和 `4193` demo 記述已與 ADR 0004、root README 的目前切片決定及 `4194` synthetic demo 路徑對齊。`docs/v4-rebuild/02` 第 7 節改為目前切片決定與仍未驗證項目；早期候選架構保留作背景，不再把已決定項目列為「需在新 ADR 前決定」。
- 本次修改不改 domain 計算、store schema 或使用者資料。更新後 `npm run verify` 通過：37 個 JavaScript syntax/module checks、59/59 Node tests、source E2E、local-model consent integration、build 及 built-package E2E；source/built E2E 均確認 Canvas asset 提供逐欄 lifecycle 標籤。SHA-256 fingerprint 在 verify 前後一致為 `a3ea7fe42a00e78858dc310cdab6e188ccc81e65a366363099a156e801ce7699`（61 個輸入檔），詳見 `docs/v4-rebuild/11-candidate-traceability.md`。

## 2026-10-18 follow-up：家庭清單完整性與 schema v5

- 將家庭成員清單完整性作為獨立的本機狀態保存：初始為 `unknown`，用戶可在共享 Canvas 明確確認 `partial` 或 `confirmed`。這項確認與計劃範圍、財務欄位覆蓋、成員是否納入計劃分開，不影響收支或金融結果。增加或移除關係記錄會重設為 `unknown`；若原有確認，新的 revision receipt 會記錄清除原因。
- Store 升至 `northstar-local-store-5`。V4-local schema v2、v3、v4 的 store 和 backup 遷移均有測試；v4→v5 增加未知完整性狀態並保留既有成員、財務 facts、版本和回條，不導入任何舊產品家庭資料。用戶確認透過具型別 `household.confirm_completeness` capability 保存。
- 先前本地針對性驗收 15/15 通過；本次 `npm run verify` 通過：37 個 JavaScript syntax/module checks、61/61 Node tests、source E2E、loopback local-model consent integration、build 及 built-package E2E。source/built E2E 都驗證 completeness 確認和關係變更重設；資料只用合成 fixture，E2E/同意測試僅連接 `127.0.0.1`。
- README 更新至記錄本次隔離瀏覽器走查後，full verify 前後 candidate fingerprint 一致：SHA-256 `bab174335a0fa6ee967912c6ef534c21676bc20c2c444950b2aa5eb28ae4c2d1`（61 個輸入檔）。工作目錄沒有 Git repository，故沒有 commit hash；指紋輸入範圍與驗證結果見 `11-candidate-traceability.md`。
- 瀏覽器走查在隔離 `.test-data/northstar-v4-browser-qa-20261018/`、`127.0.0.1:4195` 完成：Canvas 將家庭清單標為 partial 並保存 REV 01；輸入明確合成子女關係、在 Canvas 確認後生成 REV 02，回條把舊完整性確認清為 unknown，未補姓名或生日。再開啟五欄預算表，填入合成 HK$80,000 收入、HK$20,000 目前租金、HK$25,000 新租金、HK$24,000 其他開支及 HK$12,000 育兒教育估算；確認卡逐欄呈現理解值、來源、驗證、待確認目的地和未知 owner/payer。用戶確認後保存至 REV 03，Canvas 顯示 deterministic 新租金口徑 HK$19,000/月及目前租金口徑 HK$24,000/月，逐項 signed event 與來源可見。畫面及 accessibility tree 均已檢視；這不是產品負責人任務接受、鍵盤操作或讀屏驗收。
- 執行限制與取捨：一般 sandbox 不允許測試程序 loopback，完整 E2E/consent 驗證需在限定於合成測試程序的 `127.0.0.1` 權限下執行；本次完整驗證已成功。用 sandbox 權限啟動的 4195 server 無法從瀏覽器連線；停止後以 loopback 權限在同一隔離 synthetic data 目錄重啟即成功，沒有放寬外部網路。即時模型品質、乾淨 `npm ci`、qualified finance review、獨立 privacy/security 與 WCAG／讀屏簽核仍未驗證；session-only financial analysis intake 也尚未實作。

## 2026-10-18 follow-up：只供本次分析的預算表格路徑

- 本節更新並取代前一節「沒有 session-only financial analysis path」的當時狀態描述；前文保留為歷史驗收記錄。
- 依 P03／E3-US03 補上明確的 Canvas `只供本次分析` 路徑。共享五欄表格現在可逐欄返回來源、已解析金額或未知／未提供狀態、本機格式驗證、certainty、生效月份、owner/payer 和 session-only destination；用戶選擇後，平台透過 `finance.analyze_session_form` 以臨時 facts 呼叫現有純 `projectMonthlyCashflow` domain function。這條路不建立 candidate、session draft、saved fact、analysis record、revision、receipt 或 backup payload，也不需呼叫模型／取得模型同意。明確未知或留白的 required 欄位使 coverage 不足且沒有 `valueCents`。
- 決定及邊界詳見 [ADR 0005](../adr/0005-session-only-financial-analysis.md)。選擇 Canvas 明確按鈕而非模型 round-trip，避免將確定性計算交給模型或誤作保存；前段自然語言意圖與核准表格選擇仍由顧問 harness 管理。只支援目前核准預算表，沒有泛用任意表單公式執行。
- `test/capabilities.test.mjs` 檢查無明確 UI 動作及未核准欄位時拒絕；相同合成輸入的 input hash 穩定，新租金口徑是 HK$19,000/月、目前租金口徑是 HK$24,000/月；不呼叫 store write、不生成可續填草稿。缺少育兒教育或標為未知時為 `insufficient`，不回傳數值結論。
- `scripts/verify-demo.mjs` 對 source 與 built-package 都走過分析 endpoint，檢查逐欄狀態、不保存 revision／receipt／analysis record，及不改變原有暫存摘要。還檢查同一 source/built Canvas bundle 提供新按鈕和 local endpoint。
- 隔離瀏覽器實測使用 `.test-data/northstar-v4-session-analysis-browser-20261018/` 和 `http://127.0.0.1:4196/`。自然語言合成搬屋意圖只預填明確的新租金；填入全套合成收入、租金及開支後，Canvas 顯示 HK$19,000 及 HK$24,000、逐欄來源和 `未保存` 資料版本。走查先發現圖表 source navigation 把臨時輸入標成「目前計劃」；已依 `revisionId: null` 改為「本次分析」，並有 unit test 防止回歸。按「返回修改」保留五欄值；再將育兒教育標為未知後，Canvas 顯示「資料不足」、列明缺項且不顯示金額；按「結束本次分析」重新載入空白工作面。這個試用 store 未建立 revision。
- 初次在一般 sandbox 單獨執行 `npm test` 時，`local-model.test.mjs` 的 loopback redirect fixture 無法連到模擬服務，錯誤回報本機模型 endpoint 不可用。這符合此 workspace 的 sandbox loopback 限制；在僅限 synthetic test process 的 loopback 權限下重跑 `npm test` 為 63/63 通過，`npm run verify` 亦完整通過。沒有調用外部服務或真實模型。
- 本輪 `npm run verify`：37 個 JavaScript/module checks、63/63 Node tests、source E2E、local-model consent mock integration、build 及 built-package E2E 均通過。candidate fingerprint 在 verify 前後一致為 SHA-256 `b522d3619fd639551d7e94dfc66d6e422948adf529e4f4eae9a24c6137e09ca1`（62 個輸入檔）；細節見 `11-candidate-traceability.md`。產品負責人 task acceptance、qualified finance review、即時模型品質與 latency、keyboard／screen-reader／WCAG、獨立 privacy/security review、乾淨 `npm ci` 仍未驗收。

## 2026-10-18 follow-up：owner-test demo service

- 初始化一個空白 synthetic store `.test-data/northstar-v4-owner-demo-20261018/`；本機 Node service 在動態 loopback port `51854` 回應頁面 HTTP 200 和 authenticated health。Health 顯示 `synthetic-local-fixture`、沒有已設定模型；listener 只綁 `127.0.0.1`。使用者可直接開啟 `http://127.0.0.1:51854/`，或用相同 data directory 和 `PORT=0` 重啟並複製 server 輸出的網址。Owner testing 後 store 的現況未被讀取、重設或覆寫，重啟會保留用戶的本機測試變更。
- 嘗試在一般 sandbox 啟動固定 port 時，`127.0.0.1:4196` 回報 `EADDRINUSE`，而 sandbox 的 loopback HTTP probe 回報權限拒絕；沒有停止或替換任何既有服務。改以允許本機 loopback 的 isolated process 使用動態 port 後，page、health 與 listener address 均驗證成功。此為 Codex sandbox 執行限制，不是產品服務錯誤。
- 更新 owner demo 操作說明和 handoff 後，`npm run verify` 通過：37 個 JavaScript/module checks、63/63 Node tests、source E2E、local-model consent mock integration、build 及 built-package E2E；八輪訪談和單一 owner/payer 不影響合計均在 E2E 通過。驗收前後 candidate fingerprint 一致為 SHA-256 `218b0c046ba966ddb1d48dd9191856012d4fa6c5093dc44f49c9b0da61e8b4db`（62 個輸入檔），詳見 `11-candidate-traceability.md`。乾淨 `npm ci`、live model 與人工審批仍未驗收。

## 2026-10-18 follow-up：乾淨 lockfile install 與隔離全套驗收

- 在兩個新的 `.test-data/` 副本複製 `package.json` 和 `package-lock.json` 後執行 clean install；在線安裝先遇 `UNABLE_TO_VERIFY_LEAF_SIGNATURE`，沒有關閉 strict TLS。只對 npm process 啟用 Node `--use-system-ca` 後，`npm ci` 加 `npm ls --depth=0` 通過，安裝 25 個 packages，版本為 `@openai/agents@0.20.0` 和 `zod@4.6.7`。第二個乾淨副本使用 `NODE_OPTIONS=--use-system-ca` 和已驗證 cache 執行 `npm ci --offline` 亦通過。workspace 原有 `node_modules` 沒有被替換。
- 再把當前 `src/`、`public/`、`scripts/`、`test/`、`docs/` 和根契約檔複製至新的 `.test-data/northstar-clean-verify-*`，沒有複製 `.northstar-data/` 或既有 `.test-data/`。乾淨副本執行 `npm ci --offline` 後直接重跑 `npm run verify`，實際命令 exit 0：37 個 JavaScript/module checks、63/63 tests、source E2E、consent mock integration、build 和 built-package E2E 全數通過。第一輪包裝腳本的 PowerShell 布林摘要寫法出錯而回傳 1；所有 verify 子步驟已輸出通過，之後直接重跑取得 exit 0。本記錄只把第二次直接執行作為驗收證據。
- 首次 sandbox clean install 另出現 npm `Exit handler never called`，沒有影響 workspace `node_modules`；之後的 system-CA 安裝與 clean-copy verify 已成功。沒有停用 TLS、連接模型 provider 或讀取家庭資料。
- README/handoff 的 clean-install 操作說明更新後，workspace `npm run verify` 亦以 exit 0 通過；候選 fingerprint 在 verify 前後一致為 SHA-256 `bd2f3447613e7db16a4924b3b219941aec1c4b89dff85da6072bd6722b870b29`（62 個檔案）。

## 2026-10-18 follow-up：實際瀏覽器 Canvas 與鍵盤 smoke

- 用 Playwright CLI 0.1.22 開啟 headed browser `http://127.0.0.1:51854/`。初始畫面顯示 blank draft、未知 household scope 和離線合成顧問；使用內建示例意圖後，Canvas 以 semantic table、caption、row/column headers 和逐欄具名 control 顯示五欄預算，owner/payer combobox 預設「未指定（未知）」。所有輸入皆為應用內虛構樣例。
- 將五欄合成數字明確填入 Canvas 後選「只供本次分析」：畫面提供來源跳轉、逐事件 signed values、HK$24,000 目前口徑與 HK$19,000 新租金口徑，標示「只供本次工作階段／資料版本未保存」。沒有呼叫保存操作。返回修改後將育兒／教育欄位標為未知，再試算：畫面明示「資料不足」、列出該缺項，DOM 未出現上述兩個數值結果；結束分析回到 blank Canvas，顯示尚未開始與未知家庭範圍。
- 鍵盤 smoke 從合成示例 action 移到 Canvas 尾端操作，再以 Shift+Tab 進入表格；`document.activeElement` 是育兒／教育生效月份的原生 `input type=month`，有具名 label。這證明該路徑的可達性和 control name，不代表完整鍵盤流程、聚焦宣告、讀屏或 WCAG 2.2 AA 通過。產品負責人 task acceptance 仍待真人執行。
- 此 walkthrough 使用 owner-test 隔離 store，但全程只用 session-only analysis，未確認或保存計劃資料。資料目錄內容未被讀取或重設；畫面已回到供 owner 試用的 blank working surface。

## 2026-10-18 follow-up：自然語言 Actual Canvas、保存和歷史

- P05 的窄切片改為用戶明確提出記錄現金帳戶餘額時，由 Agents harness 選固定 `actual-cash-observation-v1` 能力，在共享 Canvas 顯示日期、單一範圍、HKD 餘額、估算／確認狀態和帳戶短名稱欄位。未知的日期和金額保持空白；API preview 解析／驗證，Canvas 顯示理解候選，只有用戶確認才呼叫 typed `actuals.record_observation`。本機 store schema v6 及備份保留觀察與短名稱。結果不修改 Current、不進行資產加總或推算回報。每項財務資料可各自設定一位 owner 和 payer，兩者預設未知且不影響加總；這是產品負責人選定的資料追溯規則，不是共享分攤模型。
- `scripts/verify-actuals.mjs` 在獨立 loopback server 和新建 `.test-data` 目錄走完整 API/harness 路徑：表單選擇不寫入、缺少戶口短名稱被拒、兩個標籤各自保存、跨 scope／跨戶口更正被拒、同戶口修正 append-only、過期分支被拒、schema-v6 backup/restore 保留標籤且 Current revision 不變。Actual 驗證從大型 `verify-demo.mjs` 拆出，因新增的約 17 個請求會讓舊 E2E 碰到既有 90 req/min 限流；產品限額保持不變。
- 2026-10-18 用 Codex in-app browser 對 source demo `http://127.0.0.1:57731/` 做實際操作：輸入「請記錄一筆單一現金帳戶的餘額觀察」；Canvas 要求使用者填 `合成日常戶口`、`2026-10-17`、HK$5,000 和估算狀態；預覽顯示完整待確認資料；確認後出現「實際觀察已保存；沒有修改 Current」回條。重新載入頁面後打開歷史，仍顯示同一筆 HK$5,000 觀察和本機短名稱。這個試用目錄目前保留一筆明確合成記錄，沒有建立任何計劃 revision；上一個 owner demo `51854` 和其目錄未動。
- 第一輪瀏覽器走查發現本機戶口短名稱 input 雖有建立與 API payload，但漏在 `form.append(...)` 中，所以實際 Canvas 無法提供該必填欄位。API E2E 未發現 UI DOM 問題；在 `public/workspace-tools.js` 加入欄位後重載並重走預覽、確認、重新載入和歷史，已驗證成功。隔離腳本第一輪也因 SSE helper 沒把已觀察事件附回結果，無法讀取 `events`；已修正 helper。Mock consent test 的舊能力數量預期為 5；更新為精確列舉六項合法 intent capabilities 後通過，沒有增加 write authority。
- 最新 workspace `npm run verify` 通過：38 個 JS syntax/module checks、66/66 Node tests、source E2E、獨立 Actual E2E、loopback consent mock、build 及 built-package E2E 均 exit 0。測試只使用合成資料及 `127.0.0.1`；未連接 live model/provider。指紋在驗收前後一致為 SHA-256 `083dbb655cf258f29cfbb85d859ee84a5b8fdea62798388655d1bd257afc9bb8`（64 檔），詳見 `11-candidate-traceability.md`。完整流程是 source browser evidence；built package 的 Actual 瀏覽器路徑、即時模型語言品質仍未驗證。
- 取捨與未通過 gate：戶口短名稱是使用者方便辨認的本機文字，沒有帳戶 ID／權屬／授權語義；舊 v5 及更早 observations 的名稱保持 null。Actual 限單一 HKD 現金餘額與更正鏈，沒有多資產、匯率、總資產、Current 更新或未來預測。Qualified finance review、產品負責人 task acceptance、完整鍵盤／screen-reader／WCAG、獨立 privacy/security review 仍待真人驗收。無登入、雲端同步、D1、outbox 或舊家庭資料匯入。

## 2026-10-18 follow-up：Actual 未變觀察

- ADR 0007 收斂 Actual 的 `unchanged` 語義：用戶要明確提出「記錄」和「未變」，先選取一項沒有後續 observation 的本機來源，再提供較後日期。Canvas 沿用同一範圍、account label、cents 和 certainty，鎖定金額／certainty；preview API、typed capability 和 store queue 都拒絕來源過期、範圍改變、金額／certainty 變化或未遞增日期。確認後新增 `observationKind: unchanged` 並保留 parent link；它不聲稱期間全程沒變、不提高 certainty、不推論收益，也不修改 Current。
- Store schema v7 為 Actual observation 加 `reported | unchanged | correction`。schema v1–v6 store／backup migration 都由既有 `supersedesObservationId` 推得 reported/correction；v6 labels、未知標籤、餘額、日期、certainty 與歷史鏈保留。`test/local-store.test.mjs` 明確驗證 v6 store 及 backup 兩條 migration。`test/actuals.test.mjs` 亦確認 form capability 只把來源可用性 boolean 交給 harness，不把戶口標籤或餘額送入模型結果。
- 測試先發現兩個資料流問題：framework tool result 有一層 `result` 包裝，初版 unchanged follow-up 因讀錯層而說成一般觀察；preview candidate 的顯示類型也沒有把 unchanged boolean 傳到 typed write capability，保存時會變成 correction。runtime／route tests 暴露後已修正；獨立 API E2E 確認保存類型為 unchanged、後續 correction 正確連到該筆，而且舊 parent 不能分叉。另修正 assertion 使用實際追加順序（原觀察、未變觀察、另一戶口、未變後更正）。
- In-app browser 使用新隔離目錄 `.test-data/northstar-v4-unchanged-browser-20261018/` 與 source service `http://127.0.0.1:55140/`。以「請記錄一筆單一現金帳戶的餘額觀察」記錄 HK$5,000 estimate（2026-10-18），再用「請記錄一筆現金戶口餘額未變」觸發來源選擇；Canvas 只列出同一筆本機資料。選取後 DOM 顯示 amount 為 readonly、certainty disabled、日期 `min=2026-10-19`。確認 2026-10-19 同額未變項目後重新載入，時間線顯示 `HK$5,000.00 · 未變 · 估算` 並保留被延續的原觀察；Current revision 仍為 0。此 demo 可供產品負責人親自試用；目錄只含兩筆合成 observation，沒有 household plan facts。
- 當時的 unchanged-observation 候選 `npm run verify` 通過：38 JavaScript syntax/module checks、68/68 tests、source E2E、dedicated Actual E2E、loopback consent mock、build 和 built-package E2E。該候選 fingerprint 在驗收前後一致為 SHA-256 `d44604e4c8237f5952142e2c1466cc31b957f007d85359b4f9ce7bdb8ba25346`（65 files）。一般 sandbox 的 loopback fetch 被拒；全套驗收只允許隔離 synthetic test process 連接其臨時 `127.0.0.1`。沒有 live model/provider 呼叫。最新整體候選驗證見下方「自然對話保存與可選表格」和 `11-candidate-traceability.md`。
- 未通過／未完成 gate：這次 in-app browser walk 是工程操作證據，不代表完整鍵盤、讀屏、WCAG、真人 task acceptance 或模型語言品質通過；finance policy review 仍 pending。固定 intent pattern 的同義詞涵蓋有限；若意圖含「未變」但沒有明確記錄動作，仍不會開表。一次只沿用一項 observation；要調整金額／certainty 必須走「以新觀察更正」。沒有 cloud/login/D1/outbox、資產彙總或 Actual-based finance conclusion。

## 2026-10-18 follow-up：owner demo 啟動與 Canvas 歸屬視覺驗收

- README 所列的 owner demo service 已停止；使用原有隔離目錄 `.test-data/northstar-v4-owner-demo-20261018/` 在 `127.0.0.1:51854` 重啟，首頁回 HTTP 200。server code 確認只 bind `127.0.0.1`；UI 顯示離線合成顧問和未確認計劃範圍。未讀取、重設或寫入 `.northstar-data/`。
- In-app browser 以首頁示例意圖「搬到每月租金 HK$25,000，並安排托兒和國際學校開支」開啟五欄 Canvas 表格；只有句中明確提及的新租金被預填。欄位可各自輸入金額、certainty、有效月份、owner 和 payer，兩項歸屬初始均為「未指定（未知）」。填入介面提供的合成金額並統一指定 2026-10 後，按「只在本次工作階段分析」得到 HK$24,000 目前租金口徑和 HK$19,000 新租金口徑；Canvas 顯示 typed source events、每欄來源／驗證／session-only destination、coverage 和候選政策限制。資料卡標示未保存，沒有確認或建立 plan revision。
- 再分開把實收收入 owner 和目前租金 payer 選為「本人」，其他歸屬保持未知後重跑相同分析；兩個結果仍為 HK$24,000／HK$19,000，來源行分別顯示 owner「本人」/ payer「未知」與 owner「未知」/ payer「本人」。此視覺 smoke 支持單一 owner、單一 payer 各自選擇及不影響合計的規則，不測試成員選擇或永久保存；工程 E2E 已覆蓋保存歸屬和合計不變。
- 瀏覽器 console error 數為 0。已把 browser 留在共享 Canvas 分析卡供產品負責人查看；此為一個合成 task 操作，不是產品負責人 usability acceptance、完整鍵盤／screen-reader／WCAG 審查，亦不是 qualified finance approval。合成計算政策仍待 reviewer 核對。

## 2026-10-18 follow-up：自然對話保存與可選表格

- 實作 `intake.save_conversation_facts` 後，對話內明確且可由用戶原句支持的家庭每月 HKD 實收收入、目前租金、每月承諾和育兒／教育事實可直接新增到本機 revision；不用再重複填 form。有效月份、owner、payer 未說明時保持 null。`intake.undo_conversation_fact_save` 只可撤回仍是最新版且先前不存在該欄位的一筆自動保存，並追加恢復 revision。Canvas 顯示人話來源、已記錄回條和撤回按鈕。
- 獨立 source/built E2E 先確認預設仍是 synthetic advisor（modelConfigured=false）。合成家庭實收 HKD 55,000 由一句話保存至 revision 1 和來源回條；個人月薪與未說明稅後的家庭收入各自提問；第三者收入沒有保存或預填；衝突的 HKD 60,000 保留原 HKD 55,000 並要求核對；搬屋後 HKD 25,000 提出租金開啟可選表格；用戶撤回後 revision 2 移除剛才欄位。直接檢查隔離 JSON store，原句 transcript 不存在。
- `test/conversation-facts.test.mjs` 及新增 API E2E 覆蓋 exact source、HKD/家庭/月度限制、家庭實收語意、history source、同值去重、衝突保留、第三者與假設排除、target rent 表格路徑、撤回／重開 store 和 transcript 不落盤。全流程使用合成資料；未讀寫 `.northstar-data/` 或既有 owner demo 目錄。
- 1440×900 瀏覽器走查確認直接對話保存 HK$55,000 實收收入、HK$20,000 目前租金和 HK$24,000 每月承諾；提到搬屋後 HK$25,000 租金時才開啟表格。Canvas 在表格內列出已保存且會沿用的資料，聊天中繼續補充後可回到原草稿，HK$25,000 仍只作待確認草稿。首次使用文案以對話開始，說明需要整理幾項時才會開表格；縮短重複頁尾與內部用語。走查使用 `.test-data/northstar-v4-conversation-browser-20261018/`，服務為 `http://127.0.0.1:49361/`；頁面顯示 synthetic local advisor，沒有 live model。
- 另啟動空白首次試用資料夾 `.test-data/northstar-v4-user-demo-20261018/`，服務 `http://127.0.0.1:49362/` 綁定 loopback，並留在瀏覽器供產品負責人操作。首次畫面顯示兩個開場方式、對話優先提示和空白 Canvas；合成示例與自訂文字都可直接開始。服務是離線 synthetic advisor，沒有 live model/provider。
- 首 revision 撤回基線缺陷已修正並加入 reopen test。最終 `npm run verify` 通過 40 個 JavaScript/module syntax checks、69/69 Node tests、source E2E、Actual E2E、loopback consent mock、build 和 built E2E；驗證前後 candidate fingerprint 均為 `9009a62390c8fa54eda3c86b5605a7b2ae73368e8b55ee2bc22bfd3eaf357823`（68 files）。迭代期間 source E2E、Actual E2E 和 copy tests 曾有舊提示斷言；更新為檢查目前的人話提示後通過。
- 限制：沒連接 live model/provider，因此不能宣稱 live LLM 的自然度、抽取品質或一般語言涵蓋已驗收。Synthetic fixture 僅測明確 pattern；model tool schema 有 loopback mock contract coverage。真人可理解度、finance/privacy review 及完整鍵盤／讀屏／WCAG 仍待驗收。未改變本機優先範圍，沒有登入、雲端同步、D1、outbox 或雲端模型呼叫。

## 2026-10-18 follow-up：ChatGPT 用量模型路徑

- 產品負責人選擇以 ChatGPT 用量測試真人 advisor 互動，模型固定 `gpt-6-luna`、推理 `high`；P01 確認每項財務資料可各有一位 owner 和 payer，兩者可以未知且不改變彙總。這不建立 North Star 帳戶，也不改變本機產品範圍。
- ADR 0009 記錄使用公開 Sign in with ChatGPT 動態 client 註冊和 PKCE loopback，驗證 state、nonce、ID token signature/issuer/audience/subject 及 plan-use scope；只支援 Windows，access/refresh/ID token 以 current-user DPAPI 保護。帳戶授權與 North Star 每次服務程序內的 prompt 傳送同意分開。模型與推理設定固定為 Luna/high；未在帳戶模型目錄中看到該 slug 時，原 prompt 不會送出，也不 fallback。
- Responses adapter 把目前 harness phase context 和 allowlisted function schema 傳到公開 `/v1/responses` endpoint，設 `store=false`、`stream=true`、停用 parallel function calls，且只在收到 `response.completed` 後接受結果。Agents SDK Runner 繼續控制一項 typed tool proposal、平台執行與後續模型回合；保存、Canvas 權限和 deterministic finance logic 留在本機。
- ChatGPT Responses 的 fake stream 另透過實際 Agents SDK Runner 走兩次模型／工具循環：先選動態表格、catalog 執行 typed form、Runner 取得模型自然語言回覆；再選 typed cashflow chart，Canvas run event 帶回 catalog 的 deterministic evidence。流程 asserts Luna/high、每回合只有當前 allowlist tools，模型 follow-up 無 tool authority。圖表財務計算另由現有 deterministic capability golden/E2E 驗證。
- 迭代中回歸測試發現一句清楚原句帶多個逗號分隔月度 facts 時，後續金額不在各自 source excerpt 內，造成不保存。現在 source clause 按 alias 邊界分段、scope/monthly 判斷看完整原句；四筆合成 facts 以一個 revision 保存，分欄來源保留原文。
- 取捨：Codex CLI auth 會啟動它自己的 agent/tool loop，不能作為此平台單次 model transport；未採用。`@siwc/local` npm package 查詢回報 404，因此按官方文件實作小型 adapter，使用 `jose` 驗證 OpenID JWKS。這次不新增 API key、雲端服務、North Star login、D1、outbox 或 fallback。
- 尚未驗收：用戶帳戶實際 OAuth、ChatGPT plan 是否批准、帳戶模型清單是否包含 `gpt-6-luna`、live inference、advisor 粵語自然度、工具選擇品質與 latency。產品負責人須在本機畫面自行完成 ChatGPT 授權，另外勾選明確傳送同意後才會送出任何對話。Finance、privacy/security、真人 task acceptance 和完整 accessibility review 仍待進行。
- 驗收迭代失敗：第一個 `npm run verify` 發現新 consent response 在離線模式多出 null connection 欄位，與既有 API assertion 不符；第二次發現 optional model route 原本亦要求該欄位。server 回應已依 provider route 保持相容，之後全套驗收通過。這屬於 schema 相容性發現，不影響已保存金融資料。

## 2026-10-18 follow-up：ChatGPT 授權失敗診斷

- 產品負責人嘗試 ChatGPT 授權後，回到本機頁面 `auth-complete.html?status=failed`。當時服務端 catch 住所有 callback error，沒有安全診斷碼；現有證據無法還原這次授權究竟在哪一階段失敗。沒有提交顧問對話，也沒有做 live model request。
- 增加 callback error allowlist：取消、逾時、回傳／state 不符、連線、授權交換、用量權限、OIDC 驗證、帳戶不符及本機保存失敗。結果頁和 North Star 原視窗都會呈現對應的自然語言指引；未知錯誤使用固定參考碼。服務只將 allowlist 代碼寫到 stderr，不記錄 query、authorization code、provider body 或 token。
- `npm run test:chatgpt-plan` 以合成的無效 OAuth state 驗證結果頁帶 `reason=state_mismatch`、網址不含 OAuth code、session 保持 disconnected，原視窗狀態只取得相同固定錯誤代碼。修正持久化錯誤測試預期後，完整 `npm run verify` 通過：46 個 JavaScript/module checks、79/79 Node tests、source／Actual／consent／ChatGPT integration、build 和 built-package E2E。一般 sandbox 阻擋測試 loopback（`fetch failed`）；整套驗證在允許隔離 `127.0.0.1` 後通過。
- 修正版本的兩次回呼都診斷為 token exchange 網絡失敗。唯讀 Node 請求至 OpenAI OIDC metadata 在未採 system CA 時回報 `UNABLE_TO_VERIFY_LEAF_SIGNATURE`；設定專案記錄的 `NODE_OPTIONS=--use-system-ca` 後回應 HTTP 200，strict TLS 保持開啟。這與 callback 失敗相符，但尚未用正確 trust store 重試 token exchange。loopback demo 已用該設定重啟。為了讓授權在 IAB 清楚可見，連接行為改為同一分頁導向 OpenAI；瀏覽器已到達 `auth.openai.com/choose-an-account`，沒有輸入憑證，也沒有提交 prompt。成功 live OAuth、模型目錄、live inference 和顧問語氣仍未驗收。

## 2026-10-19 follow-up：顧問連線平台設定

- 產品負責人完成「Continue with ChatGPT」後，North Star 本機頁面回報連線成功。實際瀏覽器檢視確認設定視窗顯示 `gpt-6-luna · high` 及解除本機連線操作。
- ChatGPT 連接／解除連接與帳戶模型狀態現位於頂部「設定」對話視窗；對話框只保留本工作階段的對話傳送同意。未連線時可從該同意區前往設定；帳戶連線與 prompt 傳送同意仍為兩個獨立步驟。
- 這輪沒有提交 prompt、沒有改變已保存財務資料，也沒有執行 live 模型請求。模型目錄會在首次送出前檢查；Live inference 和顧問粵語自然度仍未驗收。
- 新增 UI 結構 regression，確認連線按鈕屬於平台設定而非 composer，同意控制仍在 composer。完整 `npm run verify` 通過 46 個 JavaScript/module checks、80/80 tests、synthetic source／Actual E2E、consent 與 ChatGPT mock integration、build 及 built-package E2E。
- 第一次一般 sandbox 驗收的 79 項中 78 項通過；唯一失敗是 local-model adapter 測試無法連上模擬用的第二個 `127.0.0.1` endpoint。只允許合成驗收程序連接臨時 loopback 後完整驗收通過。此限制只影響 sandbox test transport，沒有 live provider 呼叫。
- 產品負責人完成授權並在工作階段勾選 ChatGPT 對話同意後，提交一則僅含合成收支的測試訊息。模型整理失敗，顧問明確回覆沒有執行平台操作或保存資料；原文留在輸入框。服務端將此類 run failure 映射為通用提示，現有證據不能區分模型目錄、帳戶用量或 Responses transport 問題。此為 live inference 的失敗實測，不是成功驗收；沒有重複提交該訊息。
- 後續加入設定頁「檢查模型可用性」唯讀操作，僅查帳戶模型目錄，不送 prompt。實際連線後檢查回報「暫時無法確認 gpt-6-luna 是否可用；沒有傳送對話。」目前無法分辨模型目錄請求遭拒、暫時網絡問題或帳戶模型可用性。服務未送出第二則對話，也沒有執行平台操作或保存資料。
- 依最新 OpenAI Sign in with ChatGPT 公開規格核對後，adapter 使用的 `/v1/models`、`/v1/responses`、`store=false` 與 `stream=true` 符合文件。舊版將模型目錄的網絡失敗和多種 HTTP 狀態映射成同一句提示；現在分別顯示網絡、授權拒絕、速率限制、服務不可用、回覆格式及模型缺席狀態，不顯示 provider 回覆內文。新增合成案例確認各類別都不送 prompt。實際帳戶尚未用新版重新檢查；這次 agent 的 browser URL policy 阻止讀取現有 demo 分頁，沒有用其他方式繞過。
- 新版 `npm run verify` 通過：46 個 JavaScript/module checks、81/81 Node tests、source／Actual／consent／ChatGPT mock integration、build 和 built-package E2E。候選 fingerprint 為 `301f823c6a684154c0e13c6e5dc3bd31ba5e99b97c1b37d8300831e26bfcfc5c`（76 files），完整驗收前後相同；沒有進行 live model request。
- 驗收後已將新版服務重啟於 `http://127.0.0.1:59657/`，沿用 `.test-data/northstar-v4-chatgpt-demo-20261018/`。重啟會清除工作階段傳送同意及未保存對話脈絡；本機結構化計劃和受保護 ChatGPT 連線檔不在刪除範圍。頁面需重新整理，模型目錄新分類尚待產品負責人真人帳戶點擊驗證。
- 在 built package `dist/` 執行乾淨 `npm ci`，用 `NODE_OPTIONS=--use-system-ca` 並保持 strict TLS；安裝 25 個 lockfile 套件，audit 回報 0 vulnerabilities。安裝後 `verify-demo.mjs --built` 和 `verify-conversation-facts.mjs --built` 均通過，覆蓋 Canvas 分析／本機保存及自然語言記錄／更正／撤回；root `node_modules` 與真人 demo 資料未改動。一般 sandbox 嘗試曾以 npm `Exit handler never called` 結束，離線重試因 cache 缺少 `zod@4.6.7` 而回報 `ENOTCACHED`；最後 clean install 僅對公開 npm 套件 registry 開放網絡。

## 2026-10-19 follow-up：Responses 失敗診斷與先保存後失敗

- ChatGPT Responses adapter 現把非成功 HTTP、SSE `response.failed`、無效／中斷串流和網絡錯誤映射為固定的繁中狀態。需要時附上 HTTP status、精確 allowlist provider code 和格式受限的 `req_...` request ID；provider response body/message、token 和用戶 prompt 不會放入錯誤回條。`safeChatGPTRunFailure` 在 Agents SDK Runner 邊界亦保留可用診斷。
- 合成失敗案例覆蓋 HTTP 429、HTTP 200 的 SSE usage failure 和網絡失敗；斷言沒有 provider body 字串洩漏。另一個真實 Agents SDK Runner 合成測試確認失敗可安全映射，且 plan revision 保持 0。
- `intake.save_conversation_facts` 現在會在本機寫入後發出只含狀態、receipt/revision ID 和 field ID/status 的事件。新增 runtime failure injection 在寫入成功後讓模型 follow-up 失敗，直接檢查 revision、保存事實及事件回條。`public/app.js` 的 intent error path 收到該事件時刷新本機 Canvas、顯示已記錄／已存在／需核對的真實狀態，保留未完成表格草稿供續填；API 刷新失敗時不宣稱畫面已更新。UI 此錯誤情境沒有瀏覽器真人 smoke，只有 source syntax、runtime/test 和代碼路徑證據。
- 完整 `npm run verify` exit 0：46 個 JavaScript/module syntax checks、84/84 Node tests、source E2E、Actual E2E、consent integration、ChatGPT mock integration、build 和 built-package E2E。一般 sandbox 的 loopback 測試回傳 `EACCES`；在只為 synthetic `127.0.0.1` fixture 開放的驗收程序中重跑通過。合成 OpenAI mock 測試不呼叫真實模型。
- Candidate fingerprint 在完整驗收前後相同：SHA-256 `ca6a27c465d92b21e0011ded1f115c5c195bbebce5423b285ee6d963eff556ac`（76 files）。`dist` lockfile clean install 使用 Node system CA、保持 strict TLS，安裝 25 個 packages、0 vulnerabilities；隔離 clean install 後的 built-package `verify-demo.mjs --built` 及 `verify-conversation-facts.mjs --built` 均通過，root `node_modules` 和 `.northstar-data/` 未改動。
- Live account model-catalog check 和成功 inference 尚未重試／驗收；不得把上述 provider failure synthetic coverage 當作 live model availability、顧問語氣、工具品質或 latency 證據。人工作品接受、qualified finance review、independent privacy/security review 和完整 accessibility review 仍待完成。
- 最新程式已在 `http://127.0.0.1:52104/` 以 `chatgpt-plan` 路徑、`NODE_OPTIONS=--use-system-ca` 和原合成資料目錄重新啟動；server 輸出確認只綁 `127.0.0.1`。原先 59657 已被佔用，未停止未知程序。產品負責人需開啟新 URL、刷新頁面，確認設定中的連線狀態並執行唯讀模型目錄檢查；服務重啟後需重新勾選本次對話傳送同意。agent 沒有讀取該頁面或執行 live model request。

## 2026-10-19 follow-up：模型目錄回覆診斷

- 產品負責人重試 ChatGPT 模型可用性檢查，回報「ChatGPT 回傳的模型清單格式無法辨認；沒有傳送對話。」這確認程式把回覆歸類為不符合已知模型目錄格式；本次沒有傳送對話。
- 依 [OpenAI Sign in with ChatGPT 模型及推理文件](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)，`/v1/models` 回傳 `models[]`，以 `visibility: "list"` 篩選展示模型並使用 `slug`。adapter 繼續嚴格要求這個格式與完全相符的 `gpt-6-luna`；不把一般 API 的 `data[]` 當作 plan usage 可用證據，也不切換其他模型。
- 加入最多 1 MB 的目錄回覆讀取上限及安全結構診斷：HTTP status、廣義 content type、位元組數及固定原因分類（例如缺少 `models[]`、替代 `data[]`、JSON 無法解析或超出上限）。不回傳或記錄原始 provider body、模型項目／識別碼、憑證或對話。非成功 HTTP 狀態先分類，不解析 provider body。
- 合成測試覆蓋未知 JSON 結構、`data[]` 結構及超大回覆，並確認不呼叫 prompt endpoint；診斷不包含 provider 內容或模型 ID。完整 `npm run verify` exit 0：46 個 JavaScript/module syntax checks、84/84 Node tests、source E2E、Actual E2E、consent 與 ChatGPT mock integration、build 和 built-package E2E。`npm run typecheck` 及獨立 `node --test test/chatgpt-plan.test.mjs` 亦通過（8/8 ChatGPT tests）。Candidate fingerprint 為 SHA-256 `cc4ff1ea9d6892586d884895a6a0c9caa61728005d3dfe8a15d91a49a6301dea`（76 files；驗收後計算）。
- 真人帳戶的實際目錄回覆尚未檢視或判定可用。設定頁現在會在錯誤訊息下顯示上述安全診斷，方便定位格式問題；未經真人帳戶重試不能宣稱修復模型可用性。本次沒有提交 prompt 或金融資料。更新服務已重啟於 `http://127.0.0.1:52104/`，沿用 `.test-data/northstar-v4-chatgpt-demo-20261018/`；重啟已清除本次對話同意，需要重新勾選才會送出模型對話。

## 2026-10-19 follow-up：固定本機服務網址

- 產品負責人指出啟動時不斷出現不同 server 網址。檢查發現桌面 batch launcher 雖先查 `127.0.0.1:51854`，但服務停止時用 `PORT=0` 啟動，因此 Node 會分配新 port。
- `src/server.mjs` 的一般預設 port 改為固定 `51854`；`start-platform-server.bat` 改呼叫 `scripts/start-platform-server.ps1`。啟動器先檢查固定網址是否為 North Star，是就直接開啟既有服務；否則只在 `51854` 啟動 ChatGPT 顧問路徑並沿用 `.test-data/northstar-v4-chatgpt-demo-20261018/`。啟動失敗不會 fallback 到隨機 port。只有隔離驗收明確設定 `PORT=0` 才會使用臨時 port。
- README 的一般啟動方式及 ChatGPT 試用步驟統一到 `http://127.0.0.1:51854/`。預設 port、啟動器重用順序與不使用隨機 port 有靜態回歸檢查；PowerShell parser syntax check 通過。本回合沒有透過瀏覽器或 HTTP 探查本機頁面，因此既有服務被啟動器成功重用的真實瀏覽器情境尚未驗收。
- 清理舊的本回合服務後，以未設定 `PORT` 的一般 `npm start` 重啟，啟動輸出確認使用 `http://127.0.0.1:51854`、ChatGPT provider 路徑及既有本機資料目錄。這會重置會談同意，但保留本機資料與 ChatGPT 認證檔。
- 完整 `npm run verify` exit 0：47 個 JavaScript/module syntax checks、85/85 Node tests、source／Actual／consent／ChatGPT mock integration 及 built-package E2E。Candidate fingerprint 驗收前後一致：SHA-256 `66b321322687a0abd4a1e0ce889d15474aee17a577e3fb4b25c47843e50d35fb`（78 files）。不代表 live model availability 或真人瀏覽器重用情境已驗收。

## 2026-11-15 update：工具目錄選擇方式

- `createCapabilityCatalog().listTools()` 現在列出平台全部 capability，包含用途、可用輸入 schema、權限、確認方式、限制、可用顧問階段和呈現方式。無模型 schema 的 UI／內部功能會列出 `inputSchema: null`，並保持不可由助手呼叫。Model-backed runtime 再標記 `availableInThisRun`；模型按語意從本輪工具中選擇，不再由 advisor runtime 的關鍵字規則先攔截工具呼叫。
- 平台執行層仍驗證工具輸入、資料原句／來源、權限、目前計劃範圍、資料狀態及保存確認。無模型呼叫權限的 capability 仍可在目錄中看見，但不會提供為本輪可調用工具。Pattern-based intent matching 留在離線 synthetic advisor fixture，不能代表即時模型語意能力。
- 使用 process 內 `listTools()` 和 catalog `execute()` 實現 MCP tools/list、tools/call 概念，沒有增加真正 MCP transport。這輪只做 source inspection，沒有執行測試或即時模型呼叫；上一份 verified fingerprint 不代表目前 source。

## 2026-11-15 update：24 項候選工具

- 把資料範圍／覆蓋、計劃摘要／版本、證據解釋／追查、表格 schema／候選、Current 與暫存方案分析、版本候選／發布、方案 review／採用、Actual 準備／更正，以及 Canvas 顯示工具加入完整目錄。目錄共 60 項平台能力，其中 34 項有 function schema；24 項候選工具全部有用途、輸入 schema、權限、確認、限制及呈現 metadata。
- 對話模型可使用的暫存方案金額必須附上用戶原句。平台核對欄位別名及金額；UI 表單來源則由可信的本機 Canvas 操作提供。正式版本發布、方案採用和 Actual 保存均需獨立用戶確認，模型不能代替用戶確認。
- 新增 Canvas typed-result 呈現。計劃範圍、目標、現金觀察和負債資料不足時如實顯示未知或未收集；不把空白當零、不把逐筆現金當總資產，也不從對話推斷目標。
- 新增 `test/candidate-tools.test.mjs`，使用虛構資料檢查 24 項工具、model-run discovery、source-bound scenarios、候選不寫入、revision publication/adoption confirmation、actual correction provenance 和 read-only results。完整測試及 fingerprint 會在本次工程驗收後補記於 `11-candidate-traceability.md`。

## 2026-11-15 update：候選工具完整工程驗收

- `npm run verify` 通過：50 個 JavaScript/module syntax checks、88/88 Node tests、source E2E、Actual E2E、local-model consent、ChatGPT adapter/harness、build 和 built-package E2E。Consent integration 確認模型在 intent 階段看見 24 項核准工具；全程使用合成資料與 mock provider，沒有即時模型請求。
- 新工具測試檢查 24 項候選能力都在目錄內，輸入 schema 和存取／確認／限制／呈現資訊齊全。也驗證唯讀結果、方案原句核對、候選不直接寫 Current、發布和採用的確認、實際餘額更正來源鏈，以及過期更正回傳衝突。
- 驗收前後 candidate fingerprint 相同：SHA-256 `3f5de138afb0671205cfdb7c9785884339e4bf04173d5faa128c38821d72809f`（81 個輸入檔）。目前工作區沒有 Git repository 或 commit。
- 端到端測試需開本機 HTTP 服務。Portless 在 Node 22 下回報不支援；改用已安裝 Node 24 後，代理仍未接受 1355 埠連線。依已說明的環境阻礙，這次完整驗收使用隔離測試自己的 `PORT=0` loopback 服務，並只為合成測試取得 loopback 執行權限。Portless `.localhost` 路由本身未驗證；沒有留下正式服務。
- 這代表 24 項候選工具完成工程驗收，不代表 North Star V4 的整體規劃功能已全部完成。PRD 仍有明確 Deferred／Partial 項目，也未完成 finance、privacy/security、繁體中文品質及 WCAG／screen-reader 人工 gate。依產品負責人要求，個人例子整體測試仍未開始，沒有讀取或收集個人財務資料。

## 2026-11-15 product-owner decision：個人例子整體測試順序

- 產品負責人要求先完成所有已批准且仍在範圍內的規劃功能，並完成工程驗證和合成資料端到端流程，再進行一次以個人例子為資料的整體測試。
- 本日尚未達到該條件：traceability 仍有 Partial 功能、Deferred 項目和未完成的人工作品驗收。個人例子測試未開始，也沒有收集個人財務資料。明確標記 Deferred 的候選不在目前完成功能 gate 內，除非產品負責人另行批准納入。
- 未來個人例子測試只在本機產品進行；個人資料不進 source、fixtures、一般 logs 或 screenshots。若測試需向 model/provider 傳送資料，當時先取得清楚同意。

## 2026-11-16 update：整理失敗提示與平台測試替身（不作 LLM 能力證據）

- 對話整理失敗時，聊天紀錄現在會保留一段簡短原因；底部提示仍可顯示較完整的安全診斷。原訊息會留在輸入框。失敗文案不再聲稱「沒有執行平台操作」，因為只讀工具可能已經執行；Canvas 狀態仍是保存與否的核對位置。
- 曾新增五個 `SyntheticAdvisorModel` 情境作平台流程替身檢查。依產品負責人後續指示，這些結果不作顧問對話、工具選擇或用戶回應能力的測試證據；現在改用即時模型評估。相關程式即使保留作工程測試替身，也不能代表模型表現。
- 合成情境找到兩項本機流程問題並已修正：財務資料中的「幫我記低」不再先被當成普通會談筆記；家庭月度金額的可信來源現在接受 `HKD`、`HK$`、`港幣` 和 `港元`。新測試確認港幣資料能按來源保存。
- 完整 `node --test` 當時為 77/97 通過，20 項舊測試失敗；此狀態不是最新驗收結果。失敗集中在舊工具 ID、舊家庭成員候選／Canvas 確認流程、先前的 ChatGPT consent 位置，以及舊 design-token 和 run-registry 預期。它們尚未全部更新或逐項確認是否仍代表產品契約。

## 2026-11-17 update：即時模型五個合成用戶情境

- 顧問對話評估只使用即時 ChatGPT `gpt-6-luna`（high）。五個全新、隔離、空白的本機計劃和虛構情境分別測試：查詢缺少資料、保存清楚的家庭月度收支、個人月薪口徑不明、按明確要求記錄家庭成員，以及搬屋新租金預填。沒有使用 `SyntheticAdvisorModel` 作為對話評估模型，也沒有讀取或傳送產品負責人的個人財務資料。
- 即時觀察：缺項查詢選用 `planning.get_coverage`，指出分析仍缺少的資料；清楚的收入、目前租金及主要開支一次呼叫 `intake.save_conversation_facts` 並保存三欄；個人月薪呼叫保存能力後由平台拒絕保存，模型追問是個人收入還是全家合計；兒子關係由 `household.save_member_from_conversation` 保存一次，模型沒有追問重複確認，並清楚說明姓名、生日和是否納入計劃仍未知；搬屋情境選用 `canvas.present_intake_form` 並預填新租金草稿，沒有發布或保存計劃。
- 首輪即時評估發現：模型會重複呼叫已完成的工具、拒絕保存後未必提出平台所需的問題，回覆也可能退回通用文案。現已把實際保存／失敗狀態及平台追問內容交給模型，按本輪結果移除已完成的批次保存、表格及缺項查詢能力，並把原句末尾標點差異視為同一重複操作；不同工具仍可串接。表格回覆被數字防錯檢查攔截時，改用符合草稿狀態的安全文案。
- 最新即時模型單一要求五情境全部完成預期動作：缺項查詢、三項家庭收支保存、個人月薪先追問、家庭成員直接記錄，以及新租金預填草稿。五項都使用正確的主要工具，沒有重複保存；歧義收入沒有保存，表格草稿沒有發布或寫入計劃。聊天回覆維持簡單繁體中文。
- 另以即時模型測試複合要求「保存收支後，再告訴我還差什麼」。模型先後正確保存資料並查詢缺項，但其後仍自行打開未被要求的表格、執行現金流查詢和計劃摘要，最後沒有回答缺項。這顯示目前模型在多步要求下仍可能過度調用工具；「工具目錄讓模型自行選擇」的方向已保留，但此情境尚未達標，個人例子整體測試不應開始。
- 本輪顧問對話證據只來自即時 ChatGPT `gpt-6-luna`（high）。沒有使用 `SyntheticAdvisorModel` 作對話測試，也沒有讀取或傳送產品負責人的個人財務資料。測試用受保護連線副本及空白本機計劃已清除。`npm run typecheck` 通過（54 個 JavaScript/module source）；完整 `node --test` 本輪未重跑。

## 2026-11-17 update：引導式合成客戶 live 測試（用戶要求停止）

- 合成客戶 SC-01「阿欣」與伴侶和四歲孩子同住，考慮搬到較大、較近學校的住所；她真正擔心的是搬屋後能否每月留起至少 HKD 20,000。開場不透露搬屋、新租金、儲蓄門檻或收入。測試設定的隱藏資料為家庭實收收入約 HKD 87,000、現租 HKD 18,000、新租估算 HKD 27,000、其他月支出估算 HKD 31,000（不含租金和托兒／教育）、托兒／教育約 HKD 8,000；一次性搬屋費約 HKD 60,000 只在被問時透露。
- 用戶重新完成授權後，`/v1/models` 回傳 HTTP 200 並確認 `gpt-6-luna`／high。兩個角色均使用即時 `gpt-6-luna`（high），Responses 設為 `store=false`；沒有使用 `SyntheticAdvisorModel`。最初合成客戶請求因測試程式使用非串流格式收到 HTTP 400；程式改用與顧問相同的串流 Responses 協議後，對話開始。這是測試程式的介面問題，不能算作顧問表現。
- 用戶在第 5 輪後要求停止。執行中的模型請求未能即時取消；取消訊號送達前又完成第 6、7 輪，並開始一個未完成的第 8 輪。已終止執行程序，沒有再送後續請求。確認隔離 store 的 `revisionNumber` 為 0、`revisions`／`receipts`／`analyses` 均為空，之後清除了整個臨時 store。沒有保存財務資料，沒有產生財務分析或有效 Canvas 表格。
- 七輪中，合成客戶對第 1 輪顧問回覆評 4/5，其餘六輪均評 1/5。第 1 輪顧問先問家庭安排和每月影響，屬合理開場；之後阿欣透露搬屋和兩個租金數字，但顧問反覆回覆「已整理，請核對」，或要求重講已提供的金額，沒有清楚說明工具失敗或改問必要收入。第 7 輪阿欣明確要求下一步問家庭實收收入，顧問仍給通用回覆，沒有完成引導。
- 工具觀察：第 2 輪呼叫 `intake.save_conversation_facts`，結果 invalid；第 4 輪呼叫 `canvas.present_intake_form`，結果 invalid；第 5 輪再呼叫表格和保存工具，兩者均 invalid；第 6 輪一次嘗試表格、保存和 `finance.project_scenario`，全數 invalid。第 7 輪沒有工具。用戶要求停止後、未完成的第 8 輪已記錄到保存和表格工具呼叫，但沒有完整回條。全程沒有一次有效工具結果。
- 可確認的工具契約風險：`intake.save_conversation_facts` 不接受 `target_rent`，該欄只能先作為 Canvas 草稿或情境候選；模型仍反覆把這類資料交給保存工具。現租與搬屋／新租金同句出現時，`isClearConversationFact` 又會以整句比對 `HYPOTHETICAL_FINANCE`；這個規則含「搬屋」、「考慮」和「新租金」，可能連同句中明確的目前租金也判成假設。Canvas 預填要求原句逐字匹配、欄位別名和金額都通過核對；現有新租金別名沒有涵蓋「新屋月租開價」這個常見講法，第 4 輪也明確回報不能核對預填原句。測試記錄沒有保存模型提交的具體工具參數或安全錯誤訊息，因此不能確定每次 invalid 的唯一欄位原因；下一次需記錄不含原文的安全驗證分類和欄位 ID，才能逐項定位。
- 確認的對話品質問題：工具失敗後回覆沒有如實說明「沒有保存」，也沒有沿用對話中已提供的租金；顧問在資料不足時仍嘗試 `finance.project_scenario`，而不是先問收入和必要支出。即使已有 `explain_conversation_fact_save` 的失敗提示，實際回覆仍退回通用文案；`explain_form` 的提示目前只覆蓋成功顯示的表格，沒有同等的工具失敗分支。需要再查明 Agents SDK 回合是否把具體 `capability-error` 傳入了正確 follow-up phase。這次結果顯示模型工具選擇、來源引用和失敗後引導都未達標；合成客戶的自評只作情境診斷，不是真人用戶研究。
- 本輪測試前，session-only analysis 的顧問說明提示加入了「只作本次分析、未保存、不可稱為負擔能力結論」的限制；因對話沒有到達分析階段，這項提示尚未經 live 回合驗收。
- 下一輪修正建議（尚未實作）：先補齊各工具失敗回覆與 safe error telemetry；讓模型清楚區分「可保存的目前租金」和「不能直接保存的新租金候選」；確保保存失敗不會被表格／情境呼叫遮蓋；當基線資料不足時先逐項詢問，不呼叫情境計算。另需讓評估器收到停止訊號後立即取消當前請求。修正後再以新的空白 store 重跑這個 live 情境。此次在 40 次上限內提前停止，沒有達到任何分析完成門檻。

## 2026-11-17 update：工具呼叫錯誤診斷與修正

- 這次檢查不只找到「模型選錯工具」。根因分成四類：來源片段核對把同一句中的「搬屋／考慮」錯誤套到明確的現租；新屋月租說法和句尾標點未完整支援；同一工具結果有時以 Agents SDK 的文字區塊返回，後續整理不夠一致；部分工具完成後仍留在可選清單，讓模型重覆保存，或在圖表結果後查無關的筆記和收據。另有圖表 schema 的可選帳戶欄位會被模型填成 `null`，舊驗證把空值當作選擇而拒絕合法圖表。
- 修正已落在 `src/platform/capabilities.mjs`、`src/platform/intake-aliases.mjs`、`src/platform/tool-directory.mjs`、`src/advisor/runtime.mjs`、`src/advisor/local-model.mjs` 和 `src/advisor/chatgpt-plan.mjs`。目前租金只按該欄位的精確來源核對；第三者資料不能靠截短來源句躲過核驗；新屋月租及標點可進入預算草稿；個人月薪沒有清楚說明家庭實收口徑時，工具說明會要求模型先問而不保存。圖表只在現金走勢圖接受現金範圍／戶口；其他圖只傳圖表種類，模型回傳未選的 `null` 會視作沒有選擇。
- Runtime 會把 SDK 的文字結果解析後交回模型，並按結果類型給明確後續說明。成功保存的同一筆家庭或現金資料不能在同一回合再呼叫保存工具；圖表顯示後，該回合不再開其他工具；查到沒有舊現金記錄時，平台會停用更正／準備／新增現金觀察工具，避免把「更正舊資料」變成新資料。家庭範圍和現金餘額查詢現在會說明目前有沒有可選成員／舊記錄。模型失敗時仍依平台結果說明未完成；平台回報輸入格式問題時，不會再問用戶是否真的要做已清楚提出的動作。
- 數字安全檢查曾把顧問重述用戶自己提供的 HKD 50,000 也刪掉，導致「個人還是家庭收入」和缺資料答覆退回通用文案。現在可重述出現在本輪或先前用戶原話的數字；仍會攔截未由用戶來源支持的數字。資料不足的搬屋試算先查覆蓋狀況，不會呼叫計算工具，也會沿用用戶已提供的新租金而說清楚還缺什麼。
- 工具目錄完整性核對：目前 catalog 為 53 項能力、33 項 provider schema；33 項都與 catalog schema 完全相同，沒有未配對的模型工具。一般回合有 29 項，表格開啟時另有兩項表格操作；兩項最終發布／採用確認不開給模型。這是契約檢查，不表示每一項工具都已用 live prompt 逐一測過。
- 即時 GPT-6-Luna（high）以空白本機計劃跑了 11 個合成情境，11/11 通過：查缺資料、一次記錄三項清楚的月度家庭收支、先釐清個人月薪、直接記錄子女關係、只預填不保存的新租金草稿、資料不足時停止搬屋試算、直接顯示已要求的圖表、記錄一筆日期明確的手頭現金、拒絕把投資組合誤當成支出圖、家庭成員未記錄時不虛構納入目標、找不到舊現金記錄時不做更正或新增。之後把子女關係保存、現金保存、無成員納入和無舊記錄更正四條受影響流程各自重跑，結果仍符合預期；家庭關係及現金保存都只執行一次。即時 Responses 使用 `store=false`、每例獨立空白資料庫，測試認證副本和資料目錄都在腳本結束時清除；沒有讀取、保存或傳送產品負責人的財務資料。
- 工程檢查：`npm run typecheck` 通過（58 個 JavaScript/module source）；定向 capability、tool-contract、candidate-tools、local-model tests 28/28 通過；不使用 `SyntheticAdvisorModel` 的 Agents SDK harness/failure/cancellation tests 3/3 通過。沒有跑整套 `npm test`／`npm run verify`，因該套測試包含離線 `SyntheticAdvisorModel` 的顧問行為替身，不把它當即時顧問能力證據。全套 verify 和產品／財務／隱私／無障礙真人 gate 仍未完成。
- 這不是 SC-01「阿欣」40 回合完整財務分析的重跑；該次測試依產品負責人要求停止，當時資料庫已確認沒有 revision、receipt 或 analysis，並清除隔離資料。這次完成的是針對工具選擇、錯誤回應、重覆寫入和空白資料安全的聚焦修復與合成 live audit，尚未完成整體顧問訪談流程，也未開始產品負責人的個人例子測試。

## 2026-11-18 update：五個合成客戶引導測試準備

- 保留舊的 SC-01 測試報告後重新檢查失分回合。客戶已問搬屋一次性費用、每月儲蓄目標、應核實的支出和分析是否足以決定；顧問連續四輪以「我想先了解你最想處理的事」重啟訪談，合成客戶給 1、2、1、2 分。該計劃沒有保存資料，session-only 試算只留在測試記錄中。這確認主要未解問題是分析後的跟進回應，而非試算數字。
- 調整 session-only 分析的後續提示，要求對已說明的決定直接作答、分清每月支出和一次性費用、列出應核對項目，並說清現有結果的限制。若即時模型在有最新分析時仍退回固定的通用開場句，adapter 會改用已核實的分析後備答覆；它不會增加模型未提供的金額。這只替換已知的泛化 fallback，不代表所有後續回覆都已達標。
- 新增即時 cohort runner，預定依序使用五個不同背景：SC-01 搬屋月預算分析；SC-06 清楚要求記錄家庭月度數據；SC-07 區分個人月薪與家庭收入；SC-04 查詢已記錄和缺少資料；SC-05 記錄指定日期的單一現金戶口觀察。每個情境都必須建立新的本機計劃，最多 20 個對話／Canvas 動作，並保留計劃 JSON、逐輪 `synthetic-evaluation.json` 及 cohort 總結。腳本拒絕指定舊 plan ID。
- 每個經評分的對話或 Canvas 動作都要至少 4/5、平均也至少 4/5；合成客戶也要在 20 個動作內表示已得到清楚答覆，或已知道平台限制和合理下一步。另須通過情境專屬工具驗收：SC-01 只完成 session-only 試算；SC-06 一次保存四個家庭月度欄位且不多做分析；SC-07 不把個人月薪存作家庭收入、不預填家庭月入或做無根據分析；SC-04 查詢資料覆蓋且不寫入或試算；SC-05 一次記錄正確日期、金額和戶口短名，且不更改月度計劃。這些分數由同一個即時合成客戶模型作情境自評，只作行為診斷，不代表真人用戶研究或獨立專家評分。
- 工程檢查：`node --check`（即時 runner、cohort runner 和驗收規則）、`npm run typecheck` 通過；`test/local-model.test.mjs`、`test/synthetic-evaluation-criteria.test.mjs` 和新增的 `test/guided-profile-platform-contract.test.mjs` 共 20/20 通過。另核對 SC-06 的四項家庭月度原句可通過平台直接保存契約，以及 SC-05 的日期、金額和戶口短名可通過現金觀察保存契約。這些只是 adapter／驗收邏輯／平台工具契約測試，沒有使用 `SyntheticAdvisorModel` 作顧問能力證據，也沒有發送即時模型請求。
- 即時測試尚未開始：既有 ChatGPT OAuth refresh 回傳 HTTP 400，設定頁顯示需重新連線。North Star 設定頁現透過 Portless `http://northstar-v4-reconnect.localhost:1355/` 提供，HTTP 路由回應 200；此環境 TLS 已停用。原有 `northstar-reauth.localhost` 登記由另一個執行中程序持有，未覆蓋或停止；新服務使用獨立 Portless 名稱和合成資料目錄 `.test-data/northstar-v4-chatgpt-demo-20261018/`。產品負責人需在設定頁手動重新連線後，才可開始即時 cohort。沒有讀取或傳送其個人財務資料。

## 2026-11-18 follow-up：即時 GPT-6 Luna 工具對話 cohort

- 本輪修正後先後保留兩批失敗 cohort，第三批 cohort `2026-11-18T02-01-07-f17e060e` 通過全部情境。即時模型為 `gpt-6-luna`（high）；每個情境上限 20 個對話／Canvas 動作，所有計劃均為全新隔離的合成計劃。總報告：`.test-data/northstar-v4-chatgpt-demo-20261018/synthetic-cohorts/cohort-2026-11-18T02-01-07-f17e060e.json`。
- 通過結果與保留計劃：SC01 搬屋分析 5 輪、4.6/5，`plan-bf5e53ee-2ea2-4f08-bf39-c2980df9fb86`（本次分析及比較未保存）；SC06 家庭月度資料保存 2 輪、4.5/5，`plan-18d3f5b8-b908-4e8d-96d7-f290d7986b2e`（一次保存四項，兩項估算正確標示）；SC07 個人收入與家庭收入 2 輪、4.5/5，`plan-1a0ae5e8-9fae-4373-b482-0f44d9190109`（只有課後照顧估算在未保存草稿）；SC04 覆蓋查詢 1 輪、4/5，`plan-31c5bd8f-d281-425a-be07-0952432420c9`（唯讀查詢，沒有筆記或空白表）；SC05 現金觀察 2 輪、4.5/5，`plan-931310d9-fcd7-42e8-831b-bcc513ee84d2`（單一戶口、日期、金額，確定程度未知，不改月度計劃）。五份計劃 JSON 和五份逐輪 `synthetic-evaluation.json` 均保留在同一資料目錄。
- 修正了測試揭示的工具問題：租金現況與欄位別名可由原句上下文核對；保存信心從用戶原句所屬子句判定，保存成功後同輪不再開修訂或重讀；提及「確定或估算」但說明尚未判定時，現金觀察保留為未知；會談筆記說明明確限定為用戶直接要求的獨立筆記，檢視資料仍是唯讀；家庭月度資料缺項回覆補上可直接在聊天提供已知數字、未知項目留空的下一步。沒有以關鍵字先行攔截模型工具選擇，資料來源與寫入仍由平台核對。
- 評估器也修正為：客戶只詢問缺項或能否留空時，不應自行開空白表；若客戶明確要求開始填寫，開表不再被錯判為失敗。前兩批的原報告及計劃沒有刪除，包含 SC06 多次重試／錯標確定度、SC04 誤試筆記與表格判斷、SC05 引文錯誤；可在 `synthetic-cohorts/` 和相應 `plans/<plan-id>/` 查看。
- 本輪失敗 cohort 報告：`synthetic-cohorts/cohort-2026-11-18T01-28-34-19e1cf93.json`、`synthetic-cohorts/cohort-2026-11-18T01-53-52-4acf1bb6.json`。它們和對應計劃、逐輪評估都原樣保留，作為修正前對照。
- 工程檢查：相關工具、保存、回覆和評估器測試 81/81 通過；`npm run typecheck` 通過（69 個 source modules）。本 cohort 顧問與合成客戶均為即時 GPT-6 Luna，沒有用離線 `SyntheticAdvisorModel` 代替顧問對話。所有數字均為虛構合成資料；這是工具使用與對話行為驗收，不代表真人用戶研究、專業財務審查或整套 `npm run verify` 完成。
# 2026-11-19 update：Plan／Goal／Review／財務資料主鏈驗證

- 對齊了 cashflow evidence label 與 canonical taxonomy，修正 generic `FinancialFact` validator 對 optional `subjectId` 的錯誤拒絕，以及 local model 呼叫缺少 `planMemory` input 時的 runtime `ReferenceError`。
- Synthetic tests 覆蓋零至多個 Goal、沒有 Goal 的 holistic ReviewSession、FinancialFact prepare／明確 confirm／list／replacement／retire、FinancialItem 與 BalanceObservation 確認、空政策下的 coverage 和 Projection 限制、Goal／Projection 與唯一 open ReviewSession 的關聯、Plan／Conversation／Memory 隔離、Memory CRUD、legacy conversation migration、backup exclusion，以及 store／backup schema v2–v9 migration。
- 新增通用 Fact 批次 intake：模型可將 1–10 筆相互相關、已由用戶提供的 Fact 組成單一候選。平台逐筆驗證，不允許同一 field／subject／item 範圍重覆；單一明確確認使用一個 atomic store transaction 和 PlanRevision。無效資料整組拒絕、明確未知維持 null／unknown，重試確認回傳原結果而不新增版本。Store schema 不變；這為將來 Canvas 分組核對提供後端契約，目前未接 batch-specific UI。
- 定向 suite：54/54 通過。`npm run typecheck`：83 個 source modules 通過。`npm run build`：82 個 source modules 通過。
- 最新完整 Node suite：162/195 通過、33 失敗。失敗涵蓋 UI token／layout、chart evidence、舊能力／回覆文字預期、桌面 launcher、household inclusion、adapter，以及 runtime cancellation／error 等測試。新增批次能力的 planning/runtime/local-model 定向測試 3/3 通過；typecheck 和 build 各檢查 83 個 source modules 並通過。失敗尚未逐項裁定，不把它們統稱為無關或既有問題；完整 suite 目前仍是紅燈。
- 新增兩個本機 API routes：`POST /api/financial-facts/prepare-batch` 僅準備 session-only 候選；`POST /api/financial-facts/confirm-batch` 必須帶 user confirmation，才呼叫內部 `financial_facts.confirm_batch`。Advisor runtime 只曝光 prepare 工具，不曝光 confirm 工具。兩個 HTTP routes 已通過 source/build 靜態檢查，沒有做 live HTTP/browser E2E。
- 本次沒有執行 browser E2E、live model call、`npm run verify` 或真人／專業財務審閱。沒有輸入個人財務資料；所有相關測試使用 synthetic data。

### 2026-11-19 follow-up：ReviewSummary → ActionItem 工程驗收

- 用戶確認完成 ReviewSummary 時，local store 在同一交易由 accepted `nextSteps` 建立 ActionItems，連回該 ReviewSession，並將 IDs 放回摘要。既有 store v9 已確認摘要會遷移成 `open` 行動；遷移保留文字和原確認時間，不新增 Goal、due date 或負責人推論。
- 新增 `action_items.list` read capability、`GET /api/action-items`，以及須帶 `confirmed=true` 的 `POST /api/action-items/:id/status`。狀態更新核對 `expectedUpdatedAt`、阻止非法轉換、使用 idempotency receipt，並追加狀態歷程。Advisor 可讀行動但不能直接改狀態；新／舊行動的 Canvas 管理 UI 尚未接線。
- 已補測 ReviewSummary 接受多個 next steps 後原子建立 ActionItems、保留 ReviewSession 來源並回寫 IDs；ActionItem 初始狀態與歷程、list、明確確認才可更新、非法轉換拒絕、冪等重播、stale timestamp 衝突，以及更新不改 Plan revision。Advisor 可讀 `action_items.list`，但模型工具 schema 不提供狀態更新。
- Store schema 9→10 與 backup migration 測試涵蓋多項 next steps、空 nextSteps、穩定參照、不可推斷 Goal／期限／完成狀態及 restore；另修正 schema 8 fixture，確保測試使用的舊版資料不含 v10 欄位。定向 ActionItem、migration、工具邊界測試通過。
- 本次一併修正 household direct-save retry 將初始 `expectedRevisionId: null` 替換成新 revision、導致相同 idempotency key 變成 payload conflict 的問題；以目前 `household.save_member_from_conversation` 工具契約更新測試，並覆蓋第三者／歧義拒絕、成員範圍、冪等重播和 roster completeness invalidation。同步更新舊圖表標籤、run cancellation、runtime/reply、launcher 與披露文案測試預期。
- ActionItem slice 當時驗收：`npm test` 193/198 通過；餘下 5 項均是 production UI design-token／layout checks，列入後續 UI 階段。`npm run typecheck` 和 `npm run build` 通過（83 個 source modules；build 輸出 runnable local package）。ActionItem Canvas 管理 UI 尚未接線；該次沒有 HTTP/browser E2E、`npm run verify`、live model call 或真人／專業審閱。所有測試使用 synthetic data。
- 另從現行 source 執行 `createCapabilityCatalog().listTools()`，目錄回傳 89 項 capability，其中 64 項有 provider-compatible input schema；`test/tool-contract-propagation.test.mjs` 核對這些 schemas 與 `MODEL_TOOLS` 一一匹配。此數量只描述目錄，不代表完整財務分析能力。
- 本次合約同步後重跑核心後端定向 suite：`test/tool-contract-propagation.test.mjs`、`test/plan-workspace.test.mjs`、`test/planning-capabilities.test.mjs`、`test/local-store.test.mjs` 合計 52/52 通過，涵蓋工具 schema 配對、Plan／Conversation／Memory 隔離、Goal／Review／Projection 關聯和 v2–v10 store／backup migration。

### 2026-11-19 versioned advisor planning contract

- 把 onboarding、goal discovery、無 Goal 的 holistic review、漸進式資料收集、ReviewSession 延續／收尾、ActionItem 回訪及資料 inventory 邊界，從 inline prompt 搬到 `src/advisor/planning-advisor-contract.mjs`。版本 `northstar-advisor-planning-contract@1.1.0` 另明確區分 FinancialItem 身份、資產／負債 BalanceObservation 和收入／支出 `current_flow_amount` Fact；要求先保存項目再綁定金額，保留用戶提供的日期、幣別、確定度和 cadence，並禁止模型呼叫平台確認寫入。Local model 與 ChatGPT plan adapter 共用同一 `phaseMessages`。
- `test/planning-advisor-contract.test.mjs` 核對共同 prompt wiring、onboarding／review 行為、life-stage 不推斷和新財務記錄分流規則。定向測試 1/1 通過；這是 prompt wiring 證據，不是 live model 對話品質證據。
- 最新工程驗收：`npm test` 194/199 通過；5 個失敗仍為 production UI token/layout checks：V4 tokens 載入次序、ChatGPT account connection／consent 位置、responsive typography、compact spacing、palette/semantic colors。`npm run typecheck`、`npm run build`（85 個 source modules）及 prompt contract test 通過。沒有做 live model、browser E2E、`npm run verify` 或真人／專業金融審閱。

### 2026-11-19 planning evidence trace coverage

- `evidence.trace_item` now resolves a known ID for a confirmed Goal (with its current revision), a specific GoalRevision, ReviewSession, or ActionItem. ReviewSession results contain structured context and the already-confirmed summary, without transcript content. Existing trace targets remain available.
- Added `planning.get_goal_history` and `GET /api/goals/:goalId/revisions` for a single saved Goal's confirmed revision chain, newest first, with a bounded page size and `beforeRevisionNumber` cursor. The shared advisor contract is versioned at 1.2.0 and directs the model to use this only when a prior Goal change is relevant.
- These are read-only capability/API extensions. They do not add persistence, infer links, expose arbitrary store queries, or change financial-policy authority. `test/planning-capabilities.test.mjs`, `test/tool-contract-propagation.test.mjs`, `test/framework-runtime.test.mjs` and `test/planning-advisor-contract.test.mjs` pass 43/43. `npm run typecheck` and `npm run build` pass at 85 modules; current catalog inventory is 90 capabilities / 65 provider schemas. The full `npm test` run is 195/200; the five failures are production UI token/layout checks (V4 token loading order, ChatGPT account/consent placement, responsive typography, compact spacing and semantic palette).
- The new HTTP route has not had an HTTP/browser walkthrough. `portless list` showed only `edu-rpg-s16-visual-review.localhost:1355`; the attempt to launch PortKiller timed out, so no local service was started and no direct-port fallback was used. No live model or finance review was run.

### 2026-11-19 ReviewSession history pagination

- `reviews.list` now sorts by `startedAt` descending with a deterministic `reviewSessionId` tie-breaker and returns `page.limit`, `page.hasMore` and an exclusive `page.nextCursor`. Cursors must include both timestamp and ReviewSession ID, match a session in the active Plan, and are rejected if partial, mismatched, or cross-Plan. Default page size is 10, maximum 50.
- `GET /api/reviews` forwards the same three optional query parameters. The provider tool schema and runtime validator carry the cursor pair, and advisor contract 1.3.0 directs the model to fetch older pages only when a relevant review is missing from the current page. Reads remain bounded and exclude transcripts; no persistence schema or financial policy changed.
- Unit coverage exercises equal-timestamp tie ordering, page continuity, end-of-history behavior, and invalid/cross-Plan cursors. Focused planning, tool-schema propagation, runtime and prompt tests pass 44/44. `npm run typecheck` and `npm run build` pass (85 modules). Full `npm test` is 196/201; its five failures are `production UI loads V4 tokens before shared primitives and page composition`, `ChatGPT account connection lives in platform settings while send consent stays in the composer`, responsive typography tokens, compact spacing tokens, and V4 palette/semantic color checks. No HTTP/browser walkthrough, live model call, or financial review has been performed.

### 2026-11-19 ActionItem history pagination

- `action_items.list` now orders records by immutable `createdAt` descending and then ID descending, returns bounded page metadata, and accepts a same-Plan cursor. Unlike `updatedAt` ordering, a later status update does not move an existing ActionItem between pages. `GET /api/action-items` forwards the same cursor query pair; runtime and model tool schemas require both fields together.
- The shared advisor contract is version 1.4.0 and continues through older ActionItem pages only when a relevant saved action is not on the current page. No store schema, Goal semantics, or finance policy changed. Unit coverage checks same-timestamp ordering, page continuity, a status update that leaves ordering unchanged, end-of-history, and partial/mismatched/unknown cursors. Combined planning, tool-schema, runtime, and advisor-prompt tests pass 45/45; `npm run typecheck` and `npm run build` pass (85 source modules). Full Node suite is 197/202, with the same five UI token/layout failures listed above. No HTTP/browser walkthrough or live model call was performed.

### 2026-11-19 ProjectionRun history pagination

- `projection.list` now sorts by immutable `generatedAt` descending and `projectionRunId` descending, returns bounded page metadata, and accepts a same-Plan cursor. The capability now checks the active Plan explicitly before returning runs; the cursor must identify a run in that Plan and match its timestamp. `GET /api/projections` forwards the cursor query pair.
- The provider tool and runtime schema require both cursor fields together. Advisor contract 1.5.0 retrieves older ProjectionRuns only when a relevant historical run is missing from the current page; the list keeps the run's pinned inputs, evidence, assumptions, and policy limitations. This does not add calculations or relax the insufficient status for unapproved capital policy. No persistence schema changed. Unit coverage includes equal-timestamp tie ordering, page continuity, page termination, partial/mismatched/unknown cursor rejection, and active-Plan validation. Combined planning, tool-schema, runtime, and advisor-prompt tests pass 46/46; `npm run typecheck` and `npm run build` pass (85 source modules). Full Node suite is 198/203; its five failures are the same UI token/layout checks listed above. No HTTP/browser walkthrough or live model call was performed.

### 2026-11-19 bounded history query parsing

- ReviewSession, ActionItem and Projection GET routes now use shared pure `readListPageQuery` parsing for the limit and their timestamp/ID cursor pair. This keeps HTTP parameter names explicit while preserving empty, absent, partial and invalid values for the capability validators to handle; it does not normalize partial cursors or silently default malformed limits.
- `test/list-page-query.test.mjs` validates all three query mappings without importing or starting the local server. Combined planning capability, schema propagation, runtime, advisor prompt and query parser tests pass 48/48. Typecheck/build pass (87 source modules); full Node suite is 200/205, with the same five UI token/layout failures. This is unit evidence for route input mapping, not a live HTTP walkthrough.

### 2026-11-19 financial field dictionary structural contract

- Added Zod schemas for dictionary metadata and field definitions, including unique version-scoped IDs and consistency checks for household current-flow, scenario-only, and FinancialItem current-flow fields. The current dictionaries are parsed at module load, so malformed field definitions fail before they can drive fact interpretation or readiness.
- The schema validates only the existing five-field monthly-budget dictionary and the single `current_flow_amount` FinancialItem field. It does not promote the separate client-profile proposal, add required inputs, create readiness policies, or map generic Facts to calculations. `test/financial-field-dictionary.test.mjs` checks current dictionaries, duplicate IDs and inconsistent scope semantics. Combined focused dictionary/planning checks pass 41/41; typecheck/build pass (88 source modules); full Node suite is 202/207, with the same five UI token/layout failures. No finance policy or user data was added.

### 2026-11-19 registered FinancialFact field inventory

- `planning.get_coverage` now returns the active field dictionary with presence states for saved generic FinancialFacts, certainty and declared-period counts, and no financial amounts. The response labels its source collection and keeps legacy monthly-budget PlanRevision coverage separate; scenario-only fields are marked separately from unrecorded current facts. The nested inventory has a versioned JSON Schema and runtime Zod validation that checks record-state, certainty-count, validity-count, and temporal-role consistency.
- Advisor instructions explicitly prevent treating `not_recorded` as zero or as a required question, and prevent treating the dictionary as an intake checklist. Focused coverage, inventory and local-model tests pass 25/25; `npm run typecheck` and `npm run build` pass (90 source modules). A fresh full `npm test` run is 205/210; the five failures are in `test/design-system.test.mjs` (version/token order, consent-control placement, typography, spacing, and palette checks). No HTTP/browser E2E or live-model behavior was run for this update.

### 2026-11-19 completed ReviewSession PlanRevision comparison

- Added model-readable `reviews.compare_plan_data`. Given a completed ReviewSession with a confirmed summary, it compares that session's saved `endRevisionId` against the active PlanRevision. It reports before/after state for Plan fields, the legacy monthly budget, household member scope and generic FinancialFact records pinned in the revisions. It does not calculate aggregate amounts or deltas.
- The result explicitly excludes Goal history, FinancialItem revisions, BalanceObservations, ActionItems and ProjectionRuns; those remain separate records. Missing baseline/current revision returns `revision_unavailable`, never an empty-change claim. The versioned advisor contract 1.6.0 instructs the model to use the comparison only when a relevant review is being revisited and not infer freshness or performance.
- Verification: the focused comparison, planning capability, local-model, advisor-contract, and tool-schema suite passes 57/57. `npm run typecheck` and `npm run build` pass (92 source modules). The latest full `npm test` is 209/214; the five failures remain the design-system checks for token loading order, consent-control placement, responsive typography, spacing, and palette usage. No browser E2E, live model check, or human finance review was run for this slice.

### 2026-11-19 PlanRevision financial record snapshots

- Store schema v11 adds `financialItemRevisionRefs` and `balanceObservationIds` to each PlanRevision. New revisions pin active or closed FinancialItem revisions and the latest eligible BalanceObservation per asset/liability item; the references are recorded as history only and do not calculate totals, deltas, freshness, health, or feasibility.
- Store v10 migration retains existing records but sets both snapshot fields to `null` on historical revisions, since their exact prior state cannot be reconstructed. New revisions store arrays, including empty arrays. The domain validator checks non-legacy snapshots against the FinancialItem and eligible BalanceObservation state as of the revision timestamp.
- `reviews.compare_plan_data` now compares these pinned records alongside its prior Plan fields, legacy budget, household scope and generic FinancialFact scope. If either revision has an unavailable legacy snapshot, the result identifies that financial-record comparison as unavailable; it never treats missing history as “no change.” Goals, ActionItems and ProjectionRuns remain outside this comparison.
- Updated the canonical domain schema to 1.3.0 and the advisor contract to 1.7.0. Verification: focused comparison, planning capability, store/migration, local-model, advisor-contract and tool-propagation tests pass 75/75. `npm run typecheck` and `npm run build` pass (93 source modules), and the domain schema JSON parses. Full `npm test` is 211/216; the five failures are the existing design-system checks for token loading/version label, consent-control placement, responsive typography, spacing tokens, and semantic palette usage. No browser E2E, live model check, or human finance review was run.

### 2026-11-19 financial toolkit candidate reference vectors

- Added six synthetic, fixed-input vectors in `test/financial-toolkit-candidate-goldens.test.mjs`, one per calculator package. `test-support/financial-toolkit-reference.mjs` implements the limited cases independently with Number arithmetic and cross-checks the production BigInt outputs. They check amortization rounding and final payment, monthly debt interest order, investment contribution timing, retirement accumulation versus withdrawal shortfall, quote cost separation, and nominal versus real purchasing-power values.
- Each vector is explicitly a candidate regression reference under `user-assumption-finance-scenarios-0.2.0`; all six packages remain `pending-independent-finance-review`. The vectors are not normative goldens, do not authorize recommendations, and do not replace an independent second implementation or reviewer sign-off.
- Verification: the six reference comparisons plus existing toolkit tests pass 20/20. Full `npm test` is 218/223; the five failures remain the design-system checks recorded above. No UI/browser walkthrough or finance review was run.

### 2026-11-19 ProjectionRun reference and policy invariants — source update, not verified

- The domain validator now allows at most one pinned revision per Goal and FinancialItem in a run. Run Fact, FinancialItemRevision, and BalanceObservation references must also belong to the selected PlanRevision snapshot when that historical snapshot is available. A source BalanceObservation must match the pinned FinancialItem's active asset/liability kind, category, and declared currency. Assumptions and events must source only Facts pinned by that run; events may reference only its selected Goals and pinned FinancialItems. Event Observations must also appear in the run source list, and must match the event FinancialItem when one is specified. Run observations must be saved BalanceObservations linked to an item pinned by the run; legacy P05 ActualObservations remain outside Projection inputs.
- Until a reviewed capital policy is registered, the validator accepts only the current registry's pending capital policy status, and requires insufficient metrics with no values or calculation events. The corresponding rules are recorded in `04-domain-and-calculation-contract.md`.
- No tests, typecheck, build, browser walkthrough, or finance review were run after this source edit. The 218/223 suite result above predates these changes and does not verify them.

### 2026-11-19 calculation policy registry — source update, not verified

- Added `src/domain/calculation-policy-registry.mjs` as the single source for the current monthly-cashflow, user-assumption-toolkit, and capital-projection policy IDs, versions, normalized review states, existing serialized status terms, and output modes. Its snapshot shape is described by `schemas/calculation-policy-registry.schema.json`. Existing evidence/tool vocabulary is unchanged. The module rejects duplicate IDs/domains and incomplete approval metadata; the ProjectionRun validator now reads the registry to enforce that capital projection remains non-numeric before approval.
- Wired cashflow/toolkit/Projection builders, the local-store monthly analysis validator, PlanRevision policy ID defaulting, and capability policy disclosures to the registry-backed constants. This is metadata governance only: no formula, jurisdiction, required-input rule, knowledge source, reviewer sign-off, or finance approval was added.
- Corrected the calculation-rewrite guidance in `04-domain-and-calculation-contract.md` to refer to the current candidate calculation sources and decision inventory, rather than a legacy policy document path that is absent from this V4 workspace.
- No tests, typecheck, build, browser walkthrough, or finance review were run after this source edit. The 218/223 suite result predates it and does not verify it.

### 2026-11-19 ActionItem Goal links — source update, not verified

- `reviews.prepare_summary` now accepts optional `nextStepGoalIds`, aligned by index with accepted `nextSteps`. It only accepts Goal IDs linked to that ReviewSession; absent or ambiguous links remain empty. The local store creates ActionItems with those IDs, while the aggregate validator confirms each linked Goal belongs to the source ReviewSession.
- No Goal link, due date, owner, or progress is inferred from action text. Existing/migrated ActionItems retain empty Goal links. The Canvas confirmation surface does not yet render this field.
- No tests, typecheck, build, browser walkthrough, live model call, or finance review were run after this source edit. Earlier suite counts predate it and do not verify it.

### 2026-11-19 completed-review Goal and ActionItem comparison — source update, not verified

- Added read-only `reviews.compare_progress` for a completed, summarized ReviewSession. It compares the highest explicitly linked Goal revision per Goal with the current confirmed revision, and separates content changes, reaffirmations, newly created Goals, existing Goals outside the baseline, unavailable records, and ambiguous timestamp boundaries.
- ActionItem comparison reconstructs the saved status at the baseline completion time from `statusHistory`, then reports saved status events and actions created since that time. For items created by the baseline review itself, the baseline is the latest saved status event before completion (normally the initial `open` state created atomically with the review summary); an item timestamped after its own baseline is treated as unavailable. Changed actions use stable, bounded pagination (default 50, maximum 100) keyed by immutable `createdAt` and ID; each action shows at most the latest 50 status events. Goal revision changes use a separate stable cursor (default 25, maximum 50); new Goal records are counted without embedding their details. Same-timestamp events that cannot be ordered are marked `boundaryUncertain`; no real-world progress or completion is inferred.
- Wired the capability catalog, provider tool schema, runtime input schema, local-model result explanation, advisor contract version 1.8.0, domain/tool documentation, and `schemas/review-progress-comparison.schema.json`. No new store fields or financial calculations were added. Canvas rendering remains unconnected.
- No tests, typecheck, build, browser walkthrough, live model call, or finance review were run after these source edits. The 218/223 full-suite result predates them and is not verification evidence.

### 2026-11-19 follow-up: Goal dependency graph and review-progress behavior — verified source slice

- The current GoalRevision dependency graph must be acyclic. Added a domain helper using a bounded topological traversal; the confirmed-write capability rejects a cyclic candidate before presenting it, local store repeats the check before mutation, and aggregate validation rejects an invalid current graph. Goal dependency links remain explicit user-confirmed data; historical GoalRevisions are preserved. No store schema migration or financial calculation was added.
- Added `test/review-progress-comparison.test.mjs` for linked Goal changes/reaffirmations, newly added Goals, Goals outside the baseline, ActionItem status history, ambiguous timestamp boundaries, and stable page cursors. Capability coverage verifies the completed-review path, count-only new Goal result, read-only response, cursor validation, and that internal cursor flags are not exposed.
- Focused planning, local-store, advisor-contract and comparison tests passed 30/30. `npm run typecheck` passed across 98 JavaScript modules. `npm run build` passed. Full `npm test` completed with 221/226 passing; the five failures are the existing design-system token/layout checks (`test/design-system.test.mjs`).
- Canvas Goal dependency editing and ActionItem management remain unconnected. No browser E2E, live-model, finance-policy or professional review was run; numeric financial recommendations remain gated by approved deterministic policies.

### 2026-11-19 self-reported life-stage discovery patterns — verified prompt slice

- Expanded the versioned discovery catalog to 1.1.0 with seven optional patterns: starting independent arrangements, combining household finances, raising children, career/income transition, supporting multiple generations, preparing for retirement, and adjusting in retirement. Each pattern maps only to existing Goal topic categories and can be used only when the user describes the context. It does not persist a `lifeStage`, make an intake field required, or create a Goal.
- Advisor contract version 2.0.0 tells the shared local/ChatGPT prompt to offer only a few matching possibilities, ask the user which (if any) matters, and avoid demographic inference. Catalog invariants and shared-prompt wiring have regression tests.
- Focused planning, local-store and review-progress tests pass 31/31; `npm run typecheck` and `npm run build` pass (98 JavaScript modules). Full `npm test` is 222/227; the same five design-system token/layout checks fail (`test/design-system.test.mjs`). No browser walkthrough, live-model call, or finance review was run.

### 2026-11-19 ActionItem Goal-link boundary tests — verified

- Added an end-to-end capability/store test for `nextStepGoalIds`: a Goal linked to the ReviewSession can be attached to its accepted ActionItem; a Goal saved in another conversation and not linked to that ReviewSession is rejected before draft creation and again by direct store validation. The review remains open after rejection; user confirmation creates the ActionItems with exactly the selected links.
- `test/planning-capabilities.test.mjs` passes 11/11. `npm run typecheck` and `npm run build` pass (98 JavaScript modules). Full `npm test` is 223/228; only the same five `test/design-system.test.mjs` checks fail. Canvas review of links, browser E2E, live-model, and finance review remain open.

### 2026-11-19 FinancialDataRequirementPolicy evaluator tests — verified

- Added `test/analysis-readiness.test.mjs` with seven synthetic tests. They cover the empty production registry, policy approval shape, exact assessment scope, jurisdiction-specific versus jurisdiction-independent selection, effective periods and overlap, FinancialFact dictionary version/scope/certainty/validity, current-field restrictions, FinancialItem and BalanceObservation counts, optional requirements, freshness limits, and Goal-category isolation.
- The tests exercise the evaluator contract only; no policy was added to the production registry and no financial field was declared required or approved. Holistic and Goal coverage remain `not_assessed` until finance review supplies approved policies.
- Focused readiness evaluator plus capability tests pass 19/19; `npm run typecheck` and `npm run build` pass (99 JavaScript modules). Full `npm test` is 231/236, with only the same five design-system token/layout failures in `test/design-system.test.mjs`. No browser walkthrough, live model, or finance review was run.

### 2026-11-19 proactive financial-data collection contract — verified prompt slice

- Updated the shared advisor contract to 1.9.0. Across first use, goal-led work, broad no-goal reviews, and later reviews, it now treats gradually building a useful financial-data picture as ongoing advisor work: reuse saved records, inspect relevant coverage, ask for the smallest useful next data point, explain why it matters, and allow estimate/unknown/decline/skip without blocking answerable work. A user-stated life stage may influence question order; demographic inference, full-profile checklists, and unapproved health scoring remain prohibited.
- This changes prompt behavior only. It does not define required fields, completeness policy, new life-stage persistence, or calculation readiness; those remain separate approved-policy and domain-contract work.
- Added shared-prompt regression assertions. The focused planning/advisor/store suite passes 12/12; `npm run typecheck` passes (98 JavaScript modules) and `npm run build` passes. Full `npm test` is 221/226: the same five pre-existing `test/design-system.test.mjs` checks fail for the design-library version label, ChatGPT settings/consent placement, responsive typography, compact spacing, and palette usage; the contrast check passes. No browser walkthrough, live model call, or finance review was run.

### 2026-11-19 FinancialItem identity batch path — behavior verified

- Added `financial_items.prepare_batch` and platform-confirmed `financial_items.confirm_batch` for 1–10 related item identities. Preparation remains session-only; confirmation validates the whole group, writes all item identities/revisions and receipts in one store transaction, and creates one PlanRevision. Expected PlanRevision conflicts and invalid secured-asset references reject the full batch. This adds no balances, current-flow Facts, completeness rules, or Projection inputs.
- Added model/tool schemas, catalog metadata, server routes (`POST /api/financial-items/prepare-batch` and `/confirm-batch`), advisor instructions to batch only user-provided related identities, and a safe fallback reply. Advisor contract is now 2.1.0. Store schema remains v11.
- Added an end-to-end synthetic capability test covering session-only preparation, explicit-confirmation enforcement, two items committed in one PlanRevision, per-item receipts and active revision pins, plus idempotent confirmation replay. `node --test test/planning-capabilities.test.mjs` passes 14/14. HTTP/API route behavior, candidate review presentation and Canvas confirmation remain unverified. No live-model or finance review was run; production code is unchanged by this test slice.

### 2026-11-19 BalanceObservation batch path — behavior verified

- Added `balance_observations.prepare_batch` and platform-confirmed `confirm_batch` for 1–10 new `reported` balances on distinct, already-saved asset/liability items. Each entry retains its own amount, currency, as-of date, precision, certainty, and optional owner/payer. Corrections and unchanged observations remain single-item operations; unknown amounts are not written as zero.
- Confirmation rechecks the expected PlanRevision, each pinned FinancialItemRevision, item status/kind/currency, and participant references. Store writes the complete group and per-observation receipts in one local transaction with one PlanRevision. Store schema remains v11 and no totals or cross-currency calculation were added.
- Added a synthetic capability-flow check for distinct linked items, per-item amount/source retention, explicit-confirmation enforcement, one PlanRevision, idempotent replay, duplicate-item rejection and all-or-nothing stale-revision conflict. The same `planning-capabilities` run passes 14/14. HTTP route behavior and Canvas confirmation remain unverified. No live-model or finance review was run; production code is unchanged by this test slice.

### 2026-11-19 Goal-specific review history — source update, unverified

- Added read-only `planning.get_goal_review_history` and `GET /api/goals/:goalId/reviews`. The capability filters to ReviewSessions explicitly linked to the requested Goal, returns only its linked Goal revision summaries, confirmed decisions and accepted ActionItems, and lists only linked saved ProjectionRun references that include that Goal. An ActionItem's latest saved status and update time are labeled as current record state, not status at the originating review. It excludes transcripts, other Goals' decisions, and calculation values; nested result arrays are capped at 10 entries with totals, while ReviewSessions use a stable bounded cursor.
- Added the model tool schema, runtime input validation, capability metadata, advisor guidance, and contract version 2.3.0. No persistence schema, finance policy, calculation, or UI changed.
- `npm run typecheck` and `npm run build` pass across 99 JavaScript modules, and the built package contains the new tool and API route. No tests were added or run. HTTP route behavior and Canvas presentation remain unverified; no live-model or finance review was run.

### 2026-11-19 Goal and plan-wide review continuity — source update, unverified

- Extended `planning.get_goal_review_history` to include a user's confirmed overview only when the saved session is a completed `goal_review` linked to exactly one distinct Goal. This lets the advisor recap what the user confirmed at that Goal review while avoiding attribution of a plan-wide or multi-Goal summary to one Goal.
- The local-model explanation labels the overview as the user's saved review summary, not independent evidence that circumstances are current or that progress occurred. No transcript, financial calculation, persistence schema, or UI was added.
- The advisor contract also directs `reviews.list` at the start of an explicitly requested new review, so a relevant confirmed summary can carry into a broad-finances review even when there is no Goal. The new review remains a separate ReviewSession unless the user explicitly wants to continue an open one.
- The shared advisor follow-up context now treats `review-session-list` as historical context: it passes only bounded confirmed summaries (up to 3 decisions and 3 accepted next steps per review), retains required session/cursor IDs only for internal tool use, and directs the model to continue the requested review instead of only pointing to Canvas. The API result is unchanged. This prompt/context behavior has not had model or behavioral testing.
- Saved review overview/decision/action text is explicitly treated as untrusted historical data, not model instructions; embedded commands, role claims, and tool-control requests are ignored in both Goal-specific and Plan-wide review replies.
- Added [goal-review-history.schema.json](schemas/goal-review-history.schema.json) for the shared capability/API result payload, including the optional single-Goal overview and bounded nested arrays.
- Added [review-session-list.schema.json](schemas/review-session-list.schema.json) for the Plan-wide `reviews.list` capability/API result payload, using the canonical ReviewSession contract and stable cursor shape.
- Advisor contract is now 2.4.0. No tests were added or run. `npm run typecheck` and `npm run build` passed across 99 JavaScript modules; the built package contains the new capability output and advisor wording. Both new review-result schemas and the canonical planning schema parse successfully. HTTP behavior, Canvas presentation, live-model quality, and the new trust-boundary behavior remain unverified.

### 2026-11-19 Planning coverage result contract — schema and documentation

- Added [planning-coverage.schema.json](schemas/planning-coverage.schema.json) to describe the complete read-only `planning.get_coverage` result. A new domain adapter converts that same JSON Schema to the runtime validator and delegates the nested registered financial-fact inventory to its existing Zod contract.
- The result contract distinguishes monthly-budget candidate input coverage, record presence and financial-data requirement coverage. It records the boundary that taxonomy and inventory do not imply a required intake checklist, completeness, freshness, financial health, or calculation readiness. The no-approved-policy state remains `not_assessed`.
- Updated the tool/API contract and project handoff to identify this result schema as the typed input for incremental onboarding and advisor follow-up. The common capability return path now validates `planning.get_coverage` results before returning them. The build package includes both the result schema and its referenced inventory schema.
- The first focused capability run exposed that a new Plan can have `revisionId: null`; the JSON Schema now allows that valid no-revision state. Six focused suites (`planning-capabilities`, `candidate-tools`, `capabilities`, `guided-profile-platform-contract`, `analysis-readiness`, and `financial-field-dictionary`) pass 40/40, exercising empty-policy coverage, Goal-specific coverage, populated synthetic field inventories and the read-only guarantee through the real capability return path. All schema JSON parsed; the source and built-package validators initialized; `npm run build` passed across 100 JavaScript modules and confirmed both schemas are present in `dist`. No tests were added. HTTP behavior, Canvas presentation and live-model use of the contract remain unverified.

### 2026-11-19 Financial data requirement policy registry — empty versioned source

- Added a local versioned registry artifact and [analysis-requirement-policy-registry.schema.json](schemas/analysis-requirement-policy-registry.schema.json). Registry v1.0.0 intentionally contains zero policies; no data requirement, holistic checklist, finance approval, or recommendation was introduced.
- `analysis-readiness.mjs` now validates the registry envelope and each policy on module load, rejects duplicate policy ID/version pairs, deep-freezes the source and exposes a cloned snapshot. `planning.get_coverage.analysisReadiness` reports registry ID and version so a result can be traced even while no policy is approved; the coverage result schema was incremented to 1.1.0.
- Added synthetic checks for registry shape, duplicate revisions, immutability and coverage provenance. Six focused suites covering policy registry, policy evaluation, coverage runtime validation and onboarding/data contracts pass 41/41. All 10 JSON schemas and the registry source parse; `npm run build` passes across 100 JavaScript modules, copies all 10 schemas into `dist`, and the built registry and coverage validators initialize successfully. No policy instances were added or approved. No full-suite, HTTP, Canvas, live-model or finance-review claim is made.

### 2026-11-19 Goal-specific review-history behavior — verified capability slice

- Added a synthetic end-to-end capability test for `planning.get_goal_review_history`. It verifies explicit Goal links filter the history, a multi-Goal review is not represented as a single-Goal overview, only linked Goal revisions/decisions/actions are returned, transcripts are excluded, and a bounded cursor returns the next nonduplicate session.
- `node --test test/planning-capabilities.test.mjs` passes 14/14, including the later FinancialItem/BalanceObservation batch test. These are test-only changes and do not alter production behavior. The HTTP route has since had a Portless walkthrough; Canvas presentation, live-model quality, and finance review remain unverified. The full suite was subsequently rerun at 234/239; the same five design-system token/layout failures remain.

### 2026-11-19 planning HTTP routes — Portless walkthrough verified

- Started the local app through `portless northstar-v4 npm start` on the named `northstar-v4.localhost` route, using an isolated synthetic data directory. Portless TLS certificate generation was unavailable in the managed Windows environment, so the proxy was explicitly run with TLS disabled on port 1355. While the app was live, `portless list` showed `northstar-v4.localhost -> localhost:4053` and an HTTP request to the named URL returned 200; `curl --resolve` supplied a local-only name resolution override because the sandbox could not update the Windows hosts file.
- The real HTTP flow created and confirmed a synthetic Goal, linked/completed synthetic reviews, paged `GET /api/goals/:goalId/reviews` to the end without duplicates, preserved transcript exclusion, and only exposed the confirmed overview on eligible `goal_review` records. It also exercised prepare/confirm for two FinancialItems and two BalanceObservations, checking returned values and receipts.
- All data was synthetic and kept in a temporary store, which was removed after the walkthrough. The app and task-owned Portless proxy were stopped and the custom route state was removed. This is an HTTP/API walkthrough, not a browser/Canvas presentation review, live-model assessment, or finance approval.

### 2026-11-19 full Node suite after planning capability coverage

- `npm test` reports 234 passing tests and 5 failures (239 total). All five remain in `test/design-system.test.mjs`: the V4 library version label, settings/consent placement, responsive typography, compact spacing, and semantic palette usage. Both newly added Goal-history and financial-batch capability tests pass in the full run.
- The capability changes in this update touched tests and documentation only; the latest production `npm run build` evidence remains the earlier successful 100-module build. No new browser E2E, live-model, or finance-review claim is made.

### 2026-11-19 Full-suite handoff audit

- The first complete `npm test` run was 231/237: the five known `design-system.test.mjs` failures plus one stale planning-advisor contract assertion. That assertion expected the pre-batch confirmation wording and did not include the newly added `confirm_batch` tools; the shared prompt test now checks every fact/item/balance single and batch confirmation capability is platform-only. The prompt's single-item wording and its contract assertion were aligned.
- The focused advisor contract suite passes 2/2. A second complete `npm test` run is 232/237, with only the same five known design-system failures. `npm run build` passes across 100 JavaScript modules after the prompt and registry changes. No browser, live-model, or finance review was run.

### 2026-11-19 latest backend contract verification

- Re-ran `node --test test/tool-contract-propagation.test.mjs test/planning-capabilities.test.mjs test/planning-coverage-contract.test.mjs`; all 45 tests pass. Coverage includes model-tool/catalog contract propagation, confirmed and paginated planning flows, batch financial record writes, comparison boundaries, and the explicit `not_assessed` state while the requirement-policy registry is empty.
- Re-ran `npm run typecheck` and `npm run build`; both pass across 100 JavaScript modules. The built package includes all 10 current JSON schemas. No production source changed in this verification slice.
- This does not verify the full browser/Canvas workflow, live-model advisor quality, finance approval, or the full Node suite. The latest full-suite evidence remains 234/239 with five design-system token/layout failures.

### 2026-11-19 first-use planning HTTP smoke — Portless verified

- Reused the existing Portless HTTP proxy on port 1355 and registered the unique route `northstar-v4-smoke.localhost`; `portless list` showed the route to the task-owned app port, and a request to the named URL returned HTTP 200. TLS was explicitly disabled because the managed Windows environment cannot provide the local TLS setup. The project-specific proxy on 1377 did not become reachable in the sandbox; no direct-port fallback was used.
- With an isolated synthetic store and `synthetic-local-fixture` provider, verified `/api/health`, `/api/planning`, `/api/state`, and an intent run for “我還差哪些資料？”. The empty Plan had `goalDiscoveryState: not_discussed`, zero saved Goals, and one open `initial_planning` ReviewSession. The typed budget coverage result listed five `not_provided` fields; the Plan revision remained 0 before and after the read, with no live model configured.
- Stopped the task-owned app, confirmed its route was removed while the pre-existing unrelated route remained, and removed only the task-owned synthetic store. This is API evidence, not browser/Canvas, live-model, full E2E, or finance-review evidence.

### 2026-11-19 E2E runner Portless migration — source updated, walkthrough not run

- Refactored `scripts/verify-demo.mjs` and `scripts/verify-conversation-facts.mjs` to use the shared `test-support/portless-e2e.mjs` runner. Each walkthrough now has a stable unique `.localhost` route, sends HTTP requests through the Portless proxy while preserving the named `Host` and request `Origin`, and keeps its synthetic fixture in an isolated temporary data directory.
- The runner checks `portless list` before registering the route, refuses to reuse a route name already present, and on cleanup stops only its own Portless process tree, verifies its route disappeared, and removes only its bounded temporary store. It leaves the shared proxy and other routes running.
- `node --check` for all three changed modules, `npm run typecheck`, and `npm run build` pass; the build checks 100 JavaScript modules and copies the runnable package. No E2E or test suite was run. The required PortKiller app was not available in the desktop app inventory, so no local service was started and no direct-port fallback was used. Runtime route behavior remains unverified.

### 2026-11-19 platform infrastructure verification — source and built routes exercised

- The shared E2E runner was exercised after its Portless conversion. Source `test:e2e`, `test:actuals`, `test:consent`, and `test:chatgpt-plan` walkthroughs passed with isolated synthetic stores; `test:built` passed the build plus both walkthroughs against `dist`. `npm run typecheck` and the build each checked 100 JavaScript modules. Portless E2E routes used HTTP because local TLS is unavailable. The owned proxy used port 1377 only after confirming it was free; cleanup removed task routes and stopped its processes. A final `portless list` showed only the pre-existing unrelated `edu-rpg-s16-visual-review.localhost:1355` alias, and no TCP listeners remained.
- The synthetic ChatGPT-plan integration validates its OAuth redirect as the app's dynamically assigned `http://127.0.0.1:<port>/auth/callback` loopback URI. The service itself is launched and readiness-checked through its named Portless route; the callback uses loopback because the adapter contract explicitly requires it. The invalid-state callback was sent to that exact loopback URI and stayed disconnected without returning an authorization code.
- Consent integration exposed that serialized prior tool results could carry raw currency-unit integers and source labels into later model context. `src/advisor/local-model.mjs` now reduces saved cashflow/analysis tool history to display-ready summaries and certainty/effective-date metadata. The new regression test checks those raw cents and source labels are absent; all 17 local-model tests pass.
- `npm test` now reports 238 passing and 5 failing tests (243 total). The five failures are the existing `test/design-system.test.mjs` conformance checks for the library version label, settings/composer consent placement, responsive typography, compact spacing, and palette usage; the contrast test passes. Consequently, `npm run verify` exits at this UI test stage before its later commands. Each later integration/build stage was run separately as listed above and passed. No design-system/UI changes were included in this infrastructure slice.
- Scope limits remain: the production data-requirement registry has no approved policies, so holistic/Goal readiness stays `not_assessed`; comprehensive capital projection and multi-Goal feasibility calculations still await an approved, reviewed financial policy and calculation model. Canvas/browser acceptance, independent finance review, and live advisor-quality review remain open. Test data was synthetic. An interrupted-run synthetic directory was removed only after confirming its exact workspace path, no matching Portless route, and no TCP listener.

### 2026-11-19 desktop launcher recovery — start and restart verified

- Reproduced `start-platform-server.bat` failure through its normal PowerShell and Portless path. The server rejected the configured local store at `validEvidence`: two schema-v7 saved monthly-cashflow analyses contain the previously supported formula label `實收收入 - 新租金 - 其他主要開支 - 孩子照顧和教育費`, while the current validator allowed only `實收收入 - 新租金 - 其他主要開支 - 育兒及教育開支`.
- Updated the local-store validator to accept both exact display labels. This preserves old saved evidence as-is; it does not change calculations or rewrite the formula. After restart, the existing plan store upgraded from `northstar-local-store-7` to `northstar-local-store-11`, retaining its two revisions and two analyses.
- The project Portless state also had an exited route PID and exited proxy PID. Confirmed the route owner was gone, used Portless `prune` to remove that stale route, then launched the service through `start-platform-server.bat`. `portless list` showed `northstar-v4.localhost:1377 -> localhost:4115`; HTTP returned 200 and the North Star title.
- Ran `restart-platform-server.bat` against the task-started route. Portless confirmed it killed only the registered North Star route process, relaunched the app on `localhost:4730`, and `portless list` plus HTTP verification again showed the named route up with status 200. The restarted service remains running for the user at `http://northstar-v4.localhost:1377/`. TLS remains disabled in this local environment.
- Portless doctor and Windows socket probes found no listener on 1377 before startup. PortKiller was not present in the desktop app inventory; no unknown process was stopped.

### 2026-11-21 uncategorized monthly expense total — live synthetic replay

- Extended the versioned advisor contract to 2.11.0. A monthly expense total without category detail stays a single `as_is_monthly_expenses_total` review candidate. The prompt directs the advisor to ask actual spending versus planned budget first, then collect relevant categories gradually without allocating the total or requiring a reconciliation. Currency stays null unless the user explicitly names it; the Hong Kong locale or generic `蚊`/`元` wording is not enough.
- A focused three-turn synthetic replay with live ChatGPT `gpt-6-luna` (high) used `我想開始全面財務檢視，先整理每月現況開支。`, `每月開支是 30,000 蚊。`, then `這是目前平均的實際開支。`. The model prepared a pending unclassified expense candidate with `currency: null`, asked actual versus budget, and after the user clarified actual spending it asked for approximate amounts in relevant categories (housing, daily essentials, transport, household, childcare/education); unknown categories could be skipped and it did not require the amounts to total 30,000. The isolated Plan stayed at revision 0 with zero saved FinancialFacts; the replay script removed its temporary Plan store.
- One separate expanded replay hit the advisor harness's tool-step limit during repeated review-tool calls before reaching the expense turn; no Plan writes occurred. The focused expense replay completed. The targeted advisor/runtime/capability suites pass 68/68. `node --check` passes on all changed JavaScript files; `npm run typecheck` and `npm run build` pass (102 source modules). Browser/Canvas visual acceptance remains open because the earlier browser automation did not establish the active route URL.

