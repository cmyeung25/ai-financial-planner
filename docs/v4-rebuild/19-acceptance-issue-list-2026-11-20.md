# North Star V4 驗收問題單

- 日期：2026-11-20（香港）
- 狀態：驗收問題追蹤；後續已修正 UI-003，其他問題仍待處理。
- 對應計劃：[UI 與功能驗收計劃](18-ui-and-feature-acceptance-plan.md)
- 測試資料：本機隔離 synthetic store；沒有使用真人家庭資料或 live model。

## 執行摘要

目前不能簽收 UI／功能驗收：自動化主流程及 build 通過，但完整 `npm test` 有 5 個 design-system subtest 失敗；瀏覽器驗收另重現新 Plan 首次開啟後停在載入狀態。一般 Plan 導覽也展示了平台內部工具目錄。

| 結果 | 執行項目 |
| --- | --- |
| PASS | `npm run typecheck`：100 個 JavaScript/module source 通過語法檢查；目前沒有靜態 TypeScript checker。 |
| FAIL | `npm test`：243 tests，238 pass、5 fail；5 項全在 `test/design-system.test.mjs`，其中對比度檢查通過。 |
| PASS | `npm run test:e2e`：第一次重跑時有一次 `/api/state` 回應中止；之後 plain demo 單獨重跑及完整 E2E chain 均通過。 |
| PASS | `npm run test:actuals`：5 組合成 actuals／修正／backup-restore checks。 |
| PASS | `npm run test:consent`：本機 consent 與 typed Canvas／revision／deterministic analysis 流程。 |
| PASS | `npm run test:chatgpt-plan`：provider wiring、local PKCE、consent block、synthetic-only route checks。沒有連接 live account 或 live model。 |
| PASS | `npm run test:built`：build、built demo E2E 和 conversation-facts E2E。 |
| PARTIAL | 瀏覽器：檢查 600×667 窄視窗和 1440×900 桌面；測試 Plan 清單／建立、首次開啟、空 Goal、財務資料、Projection、回訪／行動及 Canvas 導覽。未完成所有 J01–J10 任務旅程。 |

## 問題單

### UI-001 — 新建 Plan 首次開啟後一直停在載入狀態

- 嚴重度：P1
- 狀態：已重現兩次；未修復。
- 影響：新用戶建立 Plan 後不能立即開始對話或進行財務整理，畫面沒有可操作的復原提示。
- 重現步驟：在乾淨 synthetic store 開啟 `/plans?create=1`；建立一份新 Plan；在清單按「開啟計劃」。
- 實際結果：路由回到 `/`，左側顯示「載入中／正在讀取計劃」，對話仍是 skeleton。兩次測試等待 2.5 秒後仍在載入，Console 沒有可見錯誤。
- 預期結果：開啟新 Plan 後顯示該 Plan、對話和可用的空白狀態。
- 復原觀察：瀏覽器 reload 後新 Plan 可以載入；之後在兩份已存在 Plan 之間切換亦正常。
- 關聯驗收：J01、UI01、G2。

### UI-003 — 用戶訊息泡泡被壓成窄直條

- 嚴重度：P1
- 狀態：已修正（2026-11-20）；尚未執行瀏覽器或自動測試。
- 影響：用戶自己的訊息、日期和文字被限制在約一個 avatar 欄寬內，文字逐字換行，無法正常閱讀；這是核心對話區的明顯版面錯誤。
- 證據：截圖中的用戶訊息呈窄直列；assistant 訊息同時仍使用正常寬度。
- 原因：`public/index.html:13-14` 先載入 `styles.css`、再載入 `workspace.css`；後者的 `.message` 規則與前者 `.user-message` specificity 相同，覆蓋了 user message 欄位順序。`public/app.js:429-440` 把 user `.message-content` 放第一格、avatar 放第二格，因此文字被放進 30px 欄。
- 修正：移除 `public/workspace.css` 重複指定 `.message` grid columns 的規則；共用欄位配置由 `styles.css` 管理，user message 的反向欄位順序由 `.user-message` 保留。
- 同類掃描：修正後未再找到第二個 chat message 欄位順序／avatar 配置衝突。跨檔案 grid-template 掃描仍有 `.workspace` shell 規則差異，與 message 子元素順序無關。
- 預期結果：用戶訊息泡泡應靠右顯示，內容有可讀的寬度，日期與訊息不會逐字換行。
- 關聯驗收：G2、G3；前一輪未覆蓋既有多輪對話的桌面版 user message layout。

### UI-002 — 一般 Plan 頁導覽公開平台內部工具目錄

- 嚴重度：P2
- 狀態：已觀察；未修復。
- 位置：`public/plans.html:27` 的頂部「工具包」連結會開啟 `/toolkits`；該頁標題是「工具包與開發進度」，並標示 `PLATFORM CAPABILITY DIRECTORY`（`public/toolkits.html:35-36`）。
- 影響：一般用戶導覽包含模型能力規格／平台開發目錄，與產品把 tool catalog 視為平台內部能力的資訊架構不一致。
- 預期結果：一般用戶主導覽不要求用戶理解平台內部工具目錄；此入口的受眾和可見範圍需要產品確認。
- 關聯驗收：UI01。

### DS-001 — 設計系統版本標記與自動化合約不一致

- 嚴重度：P2
- 狀態：`npm test` 確認失敗；未修復。
- 測試：`production UI loads V4 tokens before shared primitives and page composition`。
- 證據：`docs/v4-rebuild/09-design-system.md` 宣告版本 `0.3`；`public/design-library.html` 顯示中文「第 4 版樣式 0.3」，但測試要求頁面同時含 `V4 SYSTEM 0.3` 和 `Design system v0.3`，目前找不到這兩個字串。
- 判斷待辦：需由產品／設計 owner 決定這是 showcase 文案缺漏，還是測試對英文標籤的要求已過時；本輪沒有改其中任何一方。

### DS-002 — Composer 缺少由 consent 提示前往 Settings 的入口

- 嚴重度：P2
- 狀態：`npm test` 確認失敗；未修復。
- 測試：`ChatGPT account connection lives in platform settings while send consent stays in the composer`。
- 證據：`public/index.html` 有 composer 的 `model-consent` 控制項（約第 198–203 行），Settings 有 `platform-settings-open`，但沒有 `open-settings-from-consent` 元件；測試要求該入口出現在 composer。
- 影響：用戶在 consent／連接情境中不能從相關提示直接到平台 Settings。

### DS-003 — 正式 UI 仍有未 token 化字體尺寸

- 嚴重度：P2
- 狀態：`npm test` 確認失敗；未修復。
- 測試：`production typography uses the responsive V4 font tokens`。
- 證據例子：`public/styles.css:588` 使用 `font-size: 17px`；`public/design-library.css:121` 使用 `font: 10px ...`。測試禁止 production／component stylesheet 以 px 寫字體尺寸。
- 影響：這些文字不跟隨 V4 responsive font tokens。

### DS-004 — 共用間距仍使用多個硬編碼 px 值

- 嚴重度：P2
- 狀態：`npm test` 確認失敗；未修復。
- 測試：`production layout uses spacing tokens for the shared compact scale`。
- 證據例子：`public/styles.css:67` 的 `column-gap: 8px`，以及第 531、533 行附近的 `gap`／`padding` 使用 12px、16px；其他 responsive 區塊也有 8–48px 的共用間距值。
- 影響：production layout 沒有一致使用已定義的 spacing token scale。

### DS-005 — Production stylesheet 含硬編碼 palette 顏色

- 嚴重度：P2
- 狀態：`npm test` 確認失敗；未修復。
- 測試：`production and library colors use the V4 palette and semantic tokens`。
- 證據：`public/styles.css:687` 的 `.toolkits-hero` 使用硬編碼 `#15395A`；測試禁止 stylesheet 內的 hex、rgb/rgba 和 white/black 顏色值。
- 影響：顏色變更不能只靠 V4 palette／semantic tokens 管理。
- 附註：`semantic text and status colors meet 4.5:1 contrast against their surfaces` 通過；本項是 token 使用一致性失敗，並非本輪發現對比度失敗。

## 非重現觀察（暫不開缺陷）

一輪 plain E2E 在 `GET /api/state` 收到 HTTP 200 後連線中止，收到 64,755／68,087 bytes；之後單獨重跑 plain demo、完整 `npm run test:e2e` 及 `npm run test:built` 都通過。先保留為測試穩定性觀察；若再次出現，應記錄 route、response 大小及 runner log 再開 issue。

## Gate 狀態與未覆蓋範圍

| Gate | 本輪結果 | 尚未完成 |
| --- | --- | --- |
| G0 環境與基線 | PARTIAL | 已使用隔離 synthetic store 和 Portless route；workspace 沒有 `.git` metadata，無法記錄 commit SHA／source revision。Node 22.17.1、npm 11.7.0、package 0.2.0；Portless runner 使用 Node 24.22.0。 |
| G1 合約與平台邊界 | PARTIAL | 238/243 unit tests 通過；完整 suite 仍失敗，故不作 gate 通過聲明。 |
| G2 主旅程 | PARTIAL | API／synthetic E2E 主流程通過；新 Plan 首次開啟有 UI-001。尚未完成所有 goal 建立、多目標、periodic review、scenario 比較的瀏覽器任務旅程。 |
| G3 UI／Canvas | PARTIAL | 窄／寬視窗和空狀態有檢視；UI-001、UI-002 及 DS-002 至 DS-005 未關閉。尚未驗收 populated charts、表格錯誤／復原和所有 Canvas 互動。 |
| G4 LLM／工具品質 | NOT RUN | 僅跑 synthetic local fixture 和 provider wiring；沒有 live model quality eval。 |
| G5 金融證據 | PARTIAL | Actuals／cashflow deterministic checks 有通過；長期資本 Projection policy 尚待專業審批，沒有做可發布的 long-term projection golden case 簽核。 |
| G6 資料生命週期／安全 | PARTIAL | 自動測試覆蓋部分本機保存、來源、idempotency、backup/restore 和 origin 邊界；未完成計劃中全部 failure-injection／跨 Plan UI 驗收。 |
| G7 可及性／用戶價值 | NOT RUN | 未做 WCAG 2.2 AA、keyboard-only、screen reader、axe 或用戶工作坊。 |
| G8 接受／發布決定 | NOT RUN | 工程問題未關閉；沒有產品、金融、隱私或可及性 reviewer sign-off。 |

## 執行環境與清理

- E2E 使用 `northstar-v4-acceptance-ui.localhost:31377`，Portless helper 驗證 HTTP route；因 1377／1378 已有既有 Portless proxy，本輪未停止它們。
- PortKiller 不在桌面 app inventory 或命令列；以唯讀 process lookup 識別既有 listener，並使用已檢查為空閒的 task port 31377。
- 本輪建立的 UI synthetic store、route state 和 Portless listener 已清理；未操作 Chrome 中原有的使用者頁籤。
- `npm run test:built` 產生了本機 `dist/` build output；沒有修改 application source 或 test source。
