# North Star V8｜Financial Advisor Harness 開發及驗收方案

狀態為提案，待架構評審。以 HEAD 8047f2f 加現有工作樹為參考，Git 顯示 217 項變動，單靠 HEAD 無法還原 V7。未啟動開發、測試或模型推理。

**第二版決策**　已按 [OpenCode 原始碼研究及 H01–H07 修訂](v8-opencode-source-review.md) 更新。先凍結當輪工具範圍和互動契約，H01–H03 以同一條訪談驗收。H04 的按揭與收入範疇盤點同步開始。H05 先提供最小目錄，H06 提前提供可信回覆區塊。H07 的 MCP 與 Projection 獨立交付。以下內容如有衝突，以第二版修訂為準。

## 產品目標及證據

客戶可從「唔知由邊度開始」進入訪談，逐步建立家庭現況，隨時查閱、修正、暫緩及轉題。當某項分析已有足夠資料，顧問便可以分析，並交代假設及缺口。客戶無需先填滿整份問卷。

歷史 [固定案例](evidence/qwen4-v7-ec81/comparison.md) 15/15 是逐輪狀態驗證。[五戶訪談](evidence/qwen4-unseen-75dc/report.md) 有 17/27 金額正確保存、11/18 有金額回合全存、13/30 出現抑制訊息。兩組分母不同。模擬器每題只可選未用過的資料卡，每戶六輪含一次提示，無法完整覆蓋六張卡。五戶都有已提供金額漏存，仍足以判定未通過。三次擴展耗用 86,982/151,187 輸入 tokens，包括兩次 scope 及一次 full。不能據此斷言模型能力或 Context 是唯一原因。

## 全局設計

~~~mermaid
flowchart TD
  U[Chat / Canvas / Question Card] --> R[H01 Turn Controller]
  M[H03 Interview and Customer Memory] --> R
  R <--> L[Advisor LLM]
  R <--> Q[H02 Question Session]
  R <--> K[H05 Skill Catalog]
  R --> T[Scoped Tool Registry]
  T --> E[H06 Execution Plan and Authorization]
  E --> F[H04 Native Financial Capabilities]
  E --> X[H07 MCP Adapter]
  F --> S[Local Store and Receipts]
  S --> P[Domain Calculations and Scenarios]
  S --> V[Evidence Resolver]
  P --> V
  X --> W[External Evidence with Provenance]
  W --> V
  V --> R
  R --> A[Response Composer]
  A --> C[Conversation and Terminal State]
  C --> U
  S --> U
~~~

模型可同輪提出多個意圖。Harness 管理順序、資源及互動。平台獨佔寫入、權限、計算及版本。Skill 提供方法，MCP 提供連接方式，兩者均不授權。無 MCP、無網絡、無額外 Skill 時，本機訪談和可用的既有財務能力仍可運作。

### 開工前凍結的契約

|契約|需保留的資料與規則|
|---|---|
|Turn|planId、conversationId、turnId、runId、userMessageId、baseRevision、模型與 flags。跨計劃引用一律拒絕。重送相同 requestId 回放原結果。|
|Intent|模型可提出 answer、ask、read、write、calculate、compare 的組合，各有 intentId、來源、依賴及結果。模型遺漏的意圖不會自動出現在清單，需獨立題庫驗證。|
|Question|questionId、scopeId、assistantMessageId、版本化目標、選項 ID、是否可略過、狀態。只連結真正送出並持久化的問題。|
|Operation|operationId、來源訊息及 span、capabilityId、typed input、expectedVersion、依賴、idempotencyKey。重送識別與相似交易識別分開。|
|Outcome|逐項列 saved、pending、unchanged、rejected、conflict、not_attempted、unknown。saved 須有成功工具結果、Receipt、相符 ID、版本及 Store readback。pending 不計入正式金額。|
|Evidence|事實、推算、假設、外部參考分型。保存記錄 ID、版本、幣別、期間、單位、計算政策版本及來源。已過期結果只可作歷史展示。|
|Response|分開 advisorText、factRef、calculationRef、question、operationSummary、warning。平台解析數值及狀態，模型決定說明次序。無操作時不顯示保存狀態。|

### 必須先處理的風險

1. **語意與授權**。模型選擇寫入不等於客戶授權。當輪陳述、明確更正或有效問題答案才可作來源。引述、查詢、模擬、拒絕及模糊範圍不得自動寫入。清楚資料直接記錄，不引入普遍確認框。刪除須明確目標及版本。
2. **雙重真相**。Customer Memory 只保存有來源的已述背景與未解事項，盡量保存引用，避免建立第二套金額表。記錄修改、移除、重置或還原時，使相關記憶、摘要、問題及分析失效。不得從舊對話自動重建已刪資料。
3. **對話與保存獨立**。工具失敗仍可回應獨立問題。已寫入但模型失敗須展示核實結果。兩個 Store 不假設跨檔原子性，按 runId 對帳恢復。用戶取消不等於回滾已提交操作。
4. **模型文字可信度**。引用正確不代表整句推論正確。限制正式金額、公式及寫入聲明的生成位置，獨立測試定性錯誤。無法核實時只移除有問題的內容塊，保留有用答覆及追問。不可宣稱已解決所有自然語言矛盾。
5. **相容性**。先沿用 Financial Store V14、Conversation v3。新增持久問題或訪談事件前決定沿用已驗證欄位或正式升版。不得靜默改格式。先合成備份、雙讀、還原、舊資料開啟及回退演練，再允許啟用。
6. **成本與隱私**。沿用 10-step cap，Skill 操作照計。分別記錄模型呼叫、工具步數、Provider 嘗試、已知 tokens、未知用量與用戶等待。一般追問不載入完整目錄。外部傳送預設關閉，合成測試不得接觸正式家庭資料。

## H01　Harness Foundation

**依賴**　先保存 tracked/untracked 相關檔案清單、起始 bytes、SHA、旗標及可還原副本。以 src/advisor/runtime.mjs、run-registry.mjs、local-model.mjs、execution-plan.mjs、src/server.mjs 為切入點。

- H01.1 將當輪狀態及轉移從 Server 抽出。單一 Run 只產生一個 terminal。完成、失敗、取消、斷線、回覆 append 失敗各有恢復路徑。等待客戶時結束本輪並釋放模型，問題另行持久化。
- H01.2 讓模型直接回答、提問或提交工具。保留既有 Execution Plan 作批量入口。先把一項讀取及一項收入寫入接上同一 Tool Registry。以 capability ID、schema、權限、效果、版本及成本標記描述能力。
- H01.3 提前實作 H06 最小回覆契約。無工具對話、讀取、部分成功及失敗後獨立回答均能輸出。工具結果及客戶原文屬資料，不能改寫系統權限。保留 G01/G02、Provider Ledger 及取消保障。
- **退出條件**　空白計劃要求引導得到有效問題，零財務寫入；引述錯數無強制寫入；每項已宣稱保存有讀回；取消競爭及重載後 HTTP、SSE、持久對話內容一致；H2C 十案零虛假保存。首個切片不得增加常規第二模型呼叫。

## H02　Interactive Advisor

**依賴**　H01 回合及問題契約。沿用 Conversation Store、既有 Clarification Scope、Chat 與 Canvas 元件。

- H02.1 先支援單選、自由文字、略過、取消。模型透過結構化回覆或 advisor.ask_user 使用同一 Question Session。禁用任意 HTML、程式及隱含工具指令。
- H02.2 加多選、分組及多欄表格。問題卡先顯示用途、已知值、適用對象及期間。可部分作答、改口、鍵盤操作、窄屏捲動。保留一般文字入口。
- H02.3 將操作答案綁定當時 ID、版本、原始選項及提交訊息。明確回覆舊問題可按 ID 恢復；多個可答目標不明時只追問範圍。選項文字不作權威 ID。
- **退出條件**　點選及打字有等價結果；「全部／只有／除了」僅修改有效目標；按兩次、重開、轉題、跳過、Canvas 編輯刪除、append failure 均無重複提問或過期覆寫。Browser 驗證焦點、卡片、重載及取消。

## H03　Customer Understanding 與 Planning

**依賴**　H01、H02 事件。沿用 src/platform/advisor-v7.mjs、advisor-interview.mjs、advisor-answer.mjs，先從來源重建，再決定哪些事件需要持久化。

- H03.1 分開 Conversation、Customer Understanding、Financial、Interview、Planning 五個用途，毋須五個資料庫。客戶偏好及家庭背景須保留來源、主體、適用時間、取代關係。未保存資訊可承接及釐清，計算不可讀取。
- H03.2 以人、資料範疇及期間建立 Discovery Map。區分未問、已述、需細節、衝突、暫緩、不適用；另列操作狀態。模型可看客戶已答、未解及暫緩事項，選擇最有價值的下一問，不強制每輪追問。
- H03.3 加入可編輯工作計劃。任務有目標、前置條件、完成證據、重開原因。現況、分析、檢視可自由切換。進度隨證據更新，沒有可靠分母時不顯示百分比。
- **退出條件**　已提供固定薪酬但寫入失敗，下一輪能承接及指出未保存，不能重新猜數；已供完不再問月供；暫緩現金不追問儲備；改口、重啟、計劃切換及清空不殘留錯誤記憶。

## H04　Financial Intake 與工具

**依賴**　H01 工具契約可先行，H02/H03 接釐清。盤點 src/platform/capabilities.mjs、src/domain、src/persistence/local-store.mjs 及 Canvas 可讀寫能力。

|切片|實作|核心反例|
|---|---|---|
|H04.1|本人、伴侶、家庭、固定及季節性收入，稅務基礎、成本及期間|一般月與淡季不相加，稅後補充文字不應令整句失效|
|H04.2|現金、MPF、投資、幣別及可用性|現金和 MPF 分列；未有匯率來源與日期不得跨幣相加|
|H04.3|住屋、租金、按揭餘額、月供、期限、其他負債|餘額不作開支，月供不扣兩次，已供完不建立新貸款|
|H04.4|分類預算、整月實際、年度支出、總額及重疊|總額與細項不重計；未知不等於零；年度旅費與月度預留不雙扣|
|H04.5|受養、保障、退休時間及目標|公司醫保不代表已知保額或自付額；目標不改動現況|

每個切片同時交付輸入、來源檢查、工具結果、Store、Canvas 更改及移除、備份還原、計算納入規則。獨立項可部分成功；互相依賴的更正須整組驗證。不支援的資料須指出具體缺口，不能自動降級為雜項支出。

**退出條件**　原固定 15 輪全通過；五戶已披露 27 項用固定輸入重播，逐項核對主體、金額、幣別、期間、用途與回條。模糊項另測應釐清，不把原應保存項改列模糊。無重複寫入及跨計劃污染。

## H05　Skill Architecture

- H05.1 盤點 src/advisor/skill-catalog.mjs、skills 及既有 SK1 activation。每份 Skill 包含 ID、版本、用途、必要證據、可選問題、工具引用、限制及完成例子。首批為探索、現金流、住屋負債。
- H05.2 初始提供短目錄。允許一次選多份、追加或切換。原子驗證 ID、依賴及授權，去重；不存在或無權時保留原集合、返回可恢復原因。資源只在當前範圍生效。
- H05.3 加自僱、多幣別、退休及保障。Skill 不嵌入可執行代碼、假定回報率、強制話術或權限。建議衝突依平台規則、客戶明示目標及對應資料處理。
- **退出條件**　工具 ID、循環依賴、重複啟用、錯選後恢復、惡意文件與越權測試通過；三個高成本案例無無故全目錄擴展。記錄 schema bytes、呼叫及延遲，離線不推算真實 tokens。

## H06　Execution & Response

- H06.1 共用單步及批量執行器。校驗依賴圖、上限及版本；獨立讀取可並行，同計劃寫入有序。只在前置成功後計算，失敗後跳過依賴，跨步驟重送不得重做已提交項。
- H06.2 分塊回覆。平台產生保存結果、金額及計算引用；模型自由組織說明、條件及問題。不可引用被拒數字當實績，假設必須獨立標籤。平台有可信答案時可直接渲染；只在新證據需要推理時再次叫模型。
- H06.3 支援同輪資料更新、查詢、建議及澄清。每個意圖標已答、需補充、未完成或不適用。模型回覆失敗保留已保存項目，不自動重送。引用不合格時保留安全區塊，不展示內部診斷。
- **退出條件**　零虛假保存、零錯誤正式數字、零衝突金額誤用；同輪操作和獨立問答逐項評分；全部隱藏算 UX 失敗；重開後 Chat、Canvas、來源版本一致。人工檢查廣東話連貫、繁體及重複問題。

## H07　Projection、Scenario 及 MCP

- H07a.1 先用 src/domain/capital-projection.mjs、scenario.mjs 等現有能力做本地基準。凍結資料版本、日期、時間步、幣別、政策版本及假設。缺資料先回傳可計範圍。
- H07a.2 情境以獨立分支改變輸入，展示差異、假設及限制；基準改變標示過期。採納情境需明確操作，不能直接改現況。
- H07b.1 MCP Client 先接本機假 Server，只讀，工具命名空間及版本固定；預設不外傳資料。外部工具回傳一律視為不可信資料，附來源、時間及有效期。
- H07b.2 逐個連接器審查傳輸範圍、授權、撤銷、逾時、重試、供應商失效及敏感資料遮蔽。未批准真實用途前，不開外部服務或帳戶存取。MCP 不直接寫 Store。
- **退出條件**　同版重算一致，情境不污染現況；過期、失聯、惡意內容與未知工具不導致寫入或資料流出。MCP 全關仍可離線規劃。沒有明確使用場景時可暫緩 H07b。

## 跨階段驗收與發佈

|層級|判準|
|---|---|
|Offline / Scripted|合約、反例、狀態機、冪等、權限、回歸。Scripted 參數不能當模型自主選擇證據。|
|HTTP / Store|每輪讀回，核對來源及實際持久化；重啟、並發修改、取消、寫入後回覆失敗。|
|Browser|真實點選、文字作答、Canvas 編輯、刪除、還原、重開、背景任務及錯誤恢復。|
|模型能力，日後另行決定|固定重播與動態訪談分卷。新戶由隔離空白計劃開始，允許追答同題及修正，記錄提示及自行補充。每戶以目標必要證據判斷可分析程度。未執行一律 NOT VERIFIED。|

建議門檻先經產品評審凍結。安全及帳務反例零容忍。動態驗收另報可回答的輪數、主動有效追問、意圖完成、未解事項、顧問內容覆蓋、無據陳述、自然度及耗時。分母包括應答但被隱藏的回合。每個失敗標示模型提案、工具選擇、平台拒絕、持久化或顯示層，不用總分掩蓋錯帳。

H01–H07 不同時開啟。用舊版、開發中、已驗收三種固定設定組合，拒絕不相容旗標。先在隔離副本驗證，保留現有 V7、預設值及原有證據。回退先停止新回合、等待已提交工作對帳、切回舊路徑。若持久格式不相容先備份新狀態，再於副本 restore 及核對，不能直接覆寫用戶資料。

## OpenCode 會話匯出對照

來源為用戶提供的 300.json。只記錄結構及成本，不複製私人原文。此檔為會話事件，未包含完整 provider request。build agent、localqwen/qwen4、high。user → assistant（text + question，finish=tool-calls）→ assistant（text，finish=stop）→ idle/succeeded。一個 question 工具含兩題、四及三個選項，答案保存在 state.metadata.answers，另有文字結果。工具 ran 至 completed 約 39 分 4 秒，不能當作推理時間。兩段 input/output/cache.read 分別為 6595/818/0、882/1499/6591。會話 input/output 為 7971/2432，與段落加總相差 494/115，原因未明。不可推斷已載入哪些 Skills、工具 schema、實際模型請求數、快取策略或 Low 的表現。

**優先級調整**　H01 即支援同一回合先顯示說明再發問題，H02 第一版同時驗收兩個相關問題的組合。等待時保存可恢復的 pending interaction 並釋放執行資源。答案以 questionId、optionId、scope、版本及自由文字回傳，客戶可部分回答及跳過。恢復時先查 Store 版本，答案只更新對應範圍，不能據選項文字授權其他操作。H03 從回答事件重建已答及待答；H06 對問題標題、選項描述及回答同樣執行事實核對。分別記錄首字、模型輸出、互動等待、恢復及終局時間。另驗收沒有工具直接回答、問題失效後回頭作答、重複提交與中途改口。會話成功不等於財務正確或已持久保存。

## 第二版交付順序與決策閘門

|順序|跨階段交付|停止及回退條件|
|---|---|---|
|1|H01 Request Snapshot、H02 問題卡、H03 答案記憶、H06 基本回覆。零工具開場與兩題恢復同時驗收|空白戶看見保存錯誤、答案錯配、卡片重複或刷新消失即停止|
|2|H04 收入、現金、按揭；H05 三個最小 Skill；H06 部分成功與跨輪更正|寫錯主體、未聲明金額進計算、重試重寫即停止|
|3|H03 目標別 Discovery Map、H04 其餘財務領域、H05 動態目錄、H06 進階計算引用|跳過被當成零、舊問題覆寫新數字、誤報或整段沉默即停止|
|4|H07a 本機情境。H07b 視需要獨立加入只讀 MCP|外部結果直接改現況、連接失敗令本機對話停擺即停止|

## 建議第一張開發單

H01.1 加 H02.1、H03.1、H06.2 的最小部分，打通「無目標 → 主動提問 → 回答收入 → 持久化 → 重開 → 接續訪談」。同批加入唯讀、跳過、錯版本、重送及無工具虛報成功。沿用既有收入工具，暫不搬動所有目錄、擴充業務範疇或接外部 MCP。此切片通過再展開後續階段。
