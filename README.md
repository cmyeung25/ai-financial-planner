# North Star V4 本機預覽

這是從空白資料開始的本機優先平台切片。用戶可直接在對話提出清楚的每月資料，或按需要用 Canvas 表格一起整理多項；顧問會顯示已理解／已記錄的內容和來源。另有逐欄核對、明確確認、版本回條，以及可追問來源、逐項對帳的確定性現金流分析。

平台把資料、白名單能力、驗證、確認、儲存、金融計算和 UI 留在本機；顧問 harness 負責模型呼叫和有限工具循環。每個計劃分開保存正式財務資料、多段獨立對話的完整逐字稿，以及用戶確認的偏好／個人背景記憶；自動摘要壓縮尚未啟用。程式沒有 North Star 帳戶登入、雲端同步、D1、outbox 或舊家庭資料匯入。

## 啟動及實測

North Star 需要 Node.js 22.13 或更新版本；Portless CLI 需要 Node.js 24 或更新版本。執行 `npm ci` 安裝 lockfile 固定的依賴。包含 ChatGPT 用量 adapter 和 `jose@6.2.12` 的目前候選已在生成的 `dist` 副本完成 clean install，並以該乾淨依賴執行 built-package E2E；根目錄現有 `node_modules` 沒有被替換。此主機的 Node HTTPS 憑證驗證需要 Windows system CA；桌面啟動器會設定 `--use-system-ca`。如 `npm ci` 出現憑證鏈錯誤，可在目前 PowerShell 設定 `$env:NODE_OPTIONS = "--use-system-ca"` 後重試。保持 strict TLS；不要關閉憑證驗證。如已有 `node_modules`，可直接啟動 demo。

Windows 日常使用請雙擊 `start-platform-server.bat`。North Star 透過 Portless 使用固定網址 `http://northstar-v4.localhost:1377/`；後端 port 由 Portless 分配。啟動器會先打開已運行的 North Star，否則才啟動服務。顧問模式和資料目錄會記在已加入 gitignore 的 `.portless-state/launch-config.json` 供重啟沿用；該檔不保存憑證。要重啟服務（例如更新程式後）請雙擊 `restart-platform-server.bat`；它只會接管確認由本專案啟動的 North Star Portless 路由，無法確認擁有者時會停止並提示你手動處理。重啟會清除未保存的工作階段草稿，但保留本機已保存資料。此環境的本機 TLS 憑證服務不可用，所以目前路由使用 HTTP。保持命令視窗開啟以維持服務；按 `Ctrl+C` 停止。

一般使用不要自行設定 `PORT`。Portless 會為後端分配 port，同一個服務網址會保持不變。

如需另一個空白隔離工作區，先在服務視窗按 `Ctrl+C`，再設定一個新的資料目錄並執行桌面啟動器：

```powershell
$env:NORTHSTAR_DATA_DIR = ".test-data\conversation-fact-demo"
start-platform-server.bat
```

網址仍是 `http://northstar-v4.localhost:1377/`；服務停止後，再以同一資料夾重啟即可。

1. 啟動器會在 `http://northstar-v4.localhost:1377/` 使用 `.test-data\northstar-v4-chatgpt-demo-20261018`；若服務已停止，再執行 `start-platform-server.bat` 即可載入同一份本機資料。
2. 開啟固定網址 `http://northstar-v4.localhost:1377/`。
3. 點「合成示例：搬屋與教育開支」，示例文字會先放入輸入框供你修改；按「開始整理」後才會開啟表格。表格只會預填原句明確說出的新租金。也可先選「先看看目前有哪些資料」體驗唯讀資料收據。
4. 在目前試用工作區輸入「我們家庭每月實收收入為 HKD 55,000」。明確的家庭現況資料會直接記下，Canvas 顯示金額、來源和撤回按鈕，毋須再填一次表格。對個人月薪、未說明是否實收、第三者或新租金等不清楚／假設資料，顧問會先問清楚或提供可選表格；不同於已保存金額時不會直接覆蓋。
5. 也可在對話輸入「每月其他主要開支大約 HK$24,000」，再補充是否估算及適用月份；多項資料適合一起整理時可直接編輯表格。
6. 如需先處理其他事情，可按「暫時略過」；Canvas 會保留目前工作階段草稿。重新載入頁面後按「繼續填寫」可取回，留白欄位仍是未提供而非未知或拒答；服務重啟會清除未保存暫存。
7. 點「填入合成示例」，再選「只供本次分析」。Canvas 會逐欄顯示來源、解析值、驗證狀態和目的地，並以 deterministic logic 顯示試算；這個按鈕不保存資料、候選或分析記錄。按「返回修改」可改欄位；按「結束本次分析」會離開這張工作卡。若缺少必要欄位，Canvas 會標示未知／未提供且不顯示餘額。你也可改按「核對資料」進入保存流程：核對卡逐欄顯示來源描述、顧問理解的標準化值、本機欄位驗證、待確認狀態和保存目的地；每項可各選一名擁有人和付款者，未選會保持未知。歸屬只作追溯，不影響合計。然後按「確認並保存」。
8. 保存流程完成後，Canvas 收據逐欄顯示來源描述、顧問理解、本機驗證結果及已保存的 Current 版本。所列項目的 deterministic 月度現金流中，目前租金與新租金兩組 signed events 都可逐項核對並加總回結果。每項事件保留來源、生效月份及 certainty；owner／payer 未記錄時保持未知、不作分攤。保存後可在對話追問「這個每月餘額是怎樣計出來的？」；平台會以只讀能力重新核對目前 revision，Canvas 顯示計算和來源欄位，不改計劃或新增分析記錄。示例政策仍待 finance review，結果不構成負擔能力判斷。
9. 任何時候都可問「我還差哪些資料？」。顧問會呼叫本機唯讀能力，Canvas 逐項標示已提供、明確未知或尚未提供，並保留未知的計劃範圍；按「開啟預算表格」可回到核准欄位補充。這次查詢不讀出金額、不保存資料，也不產生金融計算。
10. 任何時候都可輸入「請幫我記低：先比較兩個合成租金方案」。Canvas 會顯示本次會談筆記；可編輯或刪除。筆記只留在目前服務工作階段，不會進計劃或備份，也不會自動進入下一輪模型 context。若筆記有月度金額，可按「整理成計劃資料」開啟待核對表格；逐欄確認前不會保存。
11. 你也可以在對話輸入「請記錄一筆單一現金帳戶的餘額觀察」。Harness 會選用固定 Actual 表格；日期與餘額不會由含糊對話推斷。底部工作列亦可開啟資料編輯、A/B 方案、實際觀察、revision 時間線及計劃範圍。每筆 Actual 只記錄指定日期的一個 HKD 現金範圍；現金戶口要填一個只存在本機的短名稱（不要填帳號／卡號），手頭現金不需要名稱。可在時間線更正，核對原值後確認新增觀察，舊記錄會保留；Actual 不會加總資產或改寫 Current。A/B 需分別確認保存草稿和採用；採用會建立新 revision。
12. 「本機資料備份與復原」可匯出 JSON 備份，或先預覽、再明確確認復原。
13. 可輸入「我個BB而家大約三個月大，想先整理家庭安排」。顧問會先問你最想安排哪一件事，不會立即開全欄表格或建立家庭記錄。答「我想先處理托兒和住屋預算」後，Canvas 才會提供相關月度表格；未確認前不保存。
14. 若要另行記錄家庭關係，可輸入「請記錄子女關係：我個BB而家大約三個月大」或「請記錄伴侶關係：我個伴侶」。Canvas 會顯示待確認的關係與有原句支持的年齡觀察；確認前不會保存，也不會補姓名、生日或家庭範圍。朋友或其他第三者不會加入你的家庭計劃。
15. 保存後，Canvas 會分開提供「納入目前計劃」及「暫不納入」選擇。先預覽，再明確確認；新版本和回條只記錄該成員的選擇，不會替你確認家庭是否完整、不會分配任何金額，也不會改變現金流結果。
16. 記錄伴侶後，可從底部工作列開啟「資料編輯」，在任一已提供欄位選擇「本人」或已記錄成員作 owner/payer，再核對和保存。每個角色最多一人；未選保持未知；這些歸屬標記供逐項追溯，不影響總額。已被某欄引用的成員需先把該欄改為未知或改選他人，才能從目前計劃移除。
17. 開啟「確認計劃範圍」，在另一區明確選擇「仍有家庭成員未列出」或「已確認目前家庭成員已列全」。這項狀態與哪些成員納入規劃、家庭財務資料是否完整分開保存；新增或移除家庭關係記錄後，它會回到未知並在回條說明原因。

目前 desktop 啟動器固定使用 ChatGPT 用量顧問，不會退回離線示範助手。若 ChatGPT 尚未連線或用戶未同意傳送對話，本次模型操作會停止並顯示相應狀態。啟動器會沿用本機資料目錄和 Portless 網址；重啟後仍須重新給予本次對話傳送同意。

如需另一個空白隔離工作區，先按 `Ctrl+C` 停止目前服務，再設定新的資料夾並用桌面啟動器啟動：

```powershell
$env:NORTHSTAR_DATA_DIR = ".test-data\owner-fresh-demo"
start-platform-server.bat
```

網址仍是 `http://northstar-v4.localhost:1377/`。這會在 `.test-data/` 建立新的空白 V4 store，不會使用預設 `.northstar-data/`，也不會同時啟動第二個 North Star。

顧問整理、表格驗證及確認保存後的分析都會以同一 run ID 顯示操作狀態；若本機連線短暫中斷，頁面會以 run ID 和最後收到的事件編號嘗試接回。可取消的模型整理由「取消本次整理」停止；表格驗證及已確認保存／分析 run 不可中途取消。保存仍只由用戶在 Canvas 確認後觸發 typed platform capability。Run event 僅在目前 Node process 暫留，重啟服務會清除，並不包含在計劃檔或備份中。

只在沒有真實家庭金額的隔離開發資料夾內使用「填入合成示例」。空白欄位不會補零。計劃範圍在用戶明確確認前保持未知。財務計劃 JSON、完整對話逐字稿和計劃 Memory 分開保存；對話不會自動帶入另一段對話，Memory 只保存用戶確認的偏好或個人背景，且不會當作財務事實。備份不包含逐字稿或 Memory；自動摘要壓縮尚未啟用。

## 顧問模式

桌面啟動器只使用即時 ChatGPT 顧問；沒有離線示範助手 fallback。未完成 ChatGPT 連線或對話同意時，服務會阻止模型操作，不會改用示範回覆。合成顧問 fixture 只供工程驗收使用，不由桌面啟動器選用。

每個本機工作階段都要先勾選明確同意，API 才會呼叫模型；取消勾選會中止進行中的推論並清除暫存對話脈絡，同意狀態不跨服務重啟。頁面會在同意控制旁明示資料範圍：一般回合最多帶最近 12 則對話；表格更正另帶目前草稿摘要；筆記整理只帶所選筆記和本次指示。詢問已保存分析來源或資料覆蓋時，金額和來源工具結果留在本機 Canvas，不會跟進傳送給模型。計劃資料仍由 North Star 驗證、確認、儲存及計算；LLM 只負責對話與選擇核准能力。

### 使用 ChatGPT 用量

Windows 本機 demo 可選擇用 ChatGPT 帳戶授權模型用量。這不會建立 North Star 帳戶；完成 ChatGPT 授權後，每次服務啟動仍要在 North Star 另行同意傳送對話。尚未真人實測前，先用合成金額；只有模型目錄列出 `gpt-6-luna` 才會傳送對話，而且固定使用 high reasoning。沒有 Luna 時，服務會停下來，不會改用其他模型。模型請求設為 `store=false`；計劃資料和 deterministic 金融計算仍留本機。詳細資料範圍會在輸入框旁再次顯示。

在 PowerShell 設定試用資料夾和顧問模式，再使用桌面啟動器（它會透過 Portless 管理服務網址）：

```powershell
$env:NODE_OPTIONS = "--use-system-ca"
$env:NORTHSTAR_ADVISOR_PROVIDER = "chatgpt-plan"
$env:NORTHSTAR_DATA_DIR = ".test-data\northstar-v4-chatgpt-demo-20261018"
start-platform-server.bat
```

開啟固定網址 `http://northstar-v4.localhost:1377/`，按頂部「設定」→「Continue with ChatGPT」，在 OpenAI 頁面自行登入並確認權限。返回 North Star 後，先在設定頁按「檢查模型可用性」；這只讀取帳戶模型目錄，不會傳送對話。只有結果確認 `gpt-6-luna · high` 可用時，才回到輸入框勾選本次對話傳送同意並開始測試。可先輸入「我哋家庭每月實收收入 HKD 55,000，目前每月租金 HKD 20,000，每月其他主要開支 HKD 24,000，每月育兒及教育開支 HKD 12,000」，核對 Canvas 的逐欄回條；再說「我想搬屋，試算新租金每月 HKD 25,000」並按需要補資料／填動態表格、預覽及確認。保存後可問「用圖表比較目前和新租金的每月現金流」，查看有來源表格的圖表，再重新載入確認本機版本仍在。測試的每個金額都是合成資料；服務停止後可用同一目錄繼續，或改新目錄建立空白計劃。

此連線只支援 Windows DPAPI，ChatGPT 身分／憑證以加密方式保存在上述資料目錄。解除連線會刪除本機連線檔並撤回本次程序同意；它不會代替 ChatGPT 帳戶設定中的 app 權限管理。本次本機試用已完成真人帳戶 OAuth，但第一則合成對話失敗；沒有執行平台工具或保存資料，原草稿留在輸入框。新版的唯讀模型目錄及 Responses 失敗回條加入網絡、授權拒絕、用量限制、服務不可用、串流失敗等安全分類；能取得時會顯示 HTTP 狀態、核准的 provider 代碼和 request ID，不顯示 provider 回覆內文。若某項對話資料已先保存、但後續模型回覆失敗，Canvas 會按本機保存回條刷新資料並如實顯示狀態，保留未完成的表格草稿。上述錯誤與先保存後失敗案例已通過合成測試；尚未用真人帳戶重新檢查模型目錄或成功推理，所以不能確認 live inference、顧問粵語自然度、工具選擇品質及 latency。

## 本機資料及工具

- 預設結構化資料位置：`.northstar-data/northstar-v4.json`，已加入 `.gitignore`。
- 使用 `NORTHSTAR_DATA_DIR` 可指定另一個本機資料目錄。
- 待確認表格、工作階段對話和模型互動只留在記憶體；重啟會清除。
- 備份包含版本化結構化資料，不含 transcript、session token 或 prompt。
- UI 設計參考可在服務啟動後開啟 `/design-library.html`。

## 工程驗收

```powershell
npm run typecheck
npm test
npm run build
npm run test:e2e
npm run verify
npm run candidate:fingerprint
```

此切片使用 JavaScript，`typecheck` 目前執行 Node 語法／模組解析檢查，沒有宣稱靜態 TypeScript 型別檢查。`npm run build` 輸出帶有 lockfile 的 runnable `dist/`。`npm run verify` 也啟動隔離服務執行 E2E，因此在此 Codex sandbox 內須允許測試程序連接暫時的 `127.0.0.1`；一般本機終端無此特殊需要。測試只用合成資料和 `.test-data/`，不讀寫 `.northstar-data/`。`npm run candidate:fingerprint` 會輸出可重現的 SHA-256 source manifest fingerprint；範圍含程式、測試、README、AGENTS、package lock、00–09 契約及 ADR 0001–0009，排除 `.test-data/`、`.northstar-data/`、`dist/` 和驗收報告本身。這不是 Git commit hash；Git commit identity 請以 repository history 為準。使用 `node scripts/candidate-fingerprint.mjs --full` 可列出每個輸入檔及其 hash。

## 實作狀態

- 已可操作：intent、清楚家庭每月事實的對話直接記錄和即時撤回、自然語言查詢核准資料欄位覆蓋、Canvas 表格更正、選取筆記轉換、表格驗證候選、明確確認保存及保存後分析、由 Canvas 明確啟動且不保存資料的 deterministic session-only 試算；保存流程使用共用 SSE lifecycle／結果事件、Last-Event-ID 重播、同程序斷線重連和適用時明確取消。另有意圖表格、session-only 顧問筆記（原句核對、編輯、刪除）、待確認候選、逐欄來源／理解／本機驗證／待確認／session-only／已保存回條、結果後的非強制下一步、版本時間線、範圍狀態、固定基準 A/B、Current/A-B evidence 圖表及逐欄來源導航、Actual observation 的新增／更正／未變記錄、V4 backup/restore。未變記錄只可從用戶選定的最新觀察沿用金額和資料狀態，並要求較後日期；不改 Current 或彙總。隔離合成瀏覽器走查已檢視自然語言 Actual 表單、預覽、明確保存和重新載入後的本機歷史；家庭清單狀態控制、重設回條、逐欄保存收據及 session-only 試算亦有走查。產品負責人 task acceptance、完整鍵盤與讀屏驗收仍待完成。
- Run recovery 限本機單一 Node process 和目前服務工作階段；不包含 run transcript/history，重啟服務不恢復 pending runs。保存及分析只透過 typed platform capability；確認 run 由 harness 執行保存 capability，再選擇 deterministic analysis capability。
- 預設顧問不是即時 AI。Agent SDK 0.20.0 已經由合成模型／工具切片選入 harness；可選本機模型 adapter 的 live endpoint 尚未驗證，MCP transport 未選定。乾淨隔離副本的 `npm ci` 與 offline install 已通過，registry CA 使用 Node system CA 且保持 strict TLS。
- 家庭成員清單完整性另以 unknown／partial／confirmed 保存；只有 Canvas 明確確認會寫入。成員關係新增或移除會清除舊確認，狀態不影響 plan scope、收支或金融結果。V4-local schema v2–v6 會遷移到 v7，歷史版本與回條保留，舊資料的完整性及舊 Actual 戶口名稱保持 unknown；v6 observations 會按來源鏈補上 reported／correction 類型。
- `hk-monthly-cashflow-demo-0.1.0` 和 A/B 比較是 deterministic 候選政策，仍待合資格 finance reviewer 核對；頁面明示待審，沒有提供負擔能力、退休、稅務、保險、借貸或投資結論。
- 家庭參與者目前支援明述的子女或伴侶關係及可選年齡觀察，並可明確設定單一成員是否納入目前計劃；這與家庭完整性分開記錄。每項財務資料可各自指定最多一名 owner 和 payer，兩者預設未知且不改變彙總金額；沒有共享分攤、姓名／生日、完整關係編輯或完整成員管理。V4-local schema v3 會遷移至 v4 並保留舊版本與回條；這不是 V3 家庭資料匯入。長期 event projection、年齡里程碑、高影響 finance 功能及真人 UX／無障礙驗收尚未完成。

## 決策及驗收記錄

- [專案起始交接](docs/v4-rebuild/00-project-start-handoff.md)
- [本機切片驗收證據與尚未接受的範圍](docs/v4-rebuild/10-local-slice-evidence.md)
- [ADR 0001：初始本機 demo spike](docs/adr/0001-local-demo-slice.md)
- [ADR 0002：本機可實測切片技術與資料決策](docs/adr/0002-local-product-slice.md)
- [ADR 0003：本機 run events 與取消](docs/adr/0003-local-run-events.md)
- [ADR 0004：Agent harness 與本機切片技術](docs/adr/0004-agent-harness-and-local-stack.md)
- [ADR 0005：只供本次分析的預算表格路徑](docs/adr/0005-session-only-financial-analysis.md)
- [ADR 0006：自然語言 Actual 表格與本機戶口短名稱](docs/adr/0006-actual-observation-intake.md)
- [ADR 0007：以明確來源追加 Actual 未變觀察](docs/adr/0007-actual-unchanged-observations.md)

