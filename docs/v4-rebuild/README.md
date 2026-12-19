# North Star V4 重建文件包

- 日期：2026-10-17（香港）
- 狀態：完整規劃提案，待產品負責人審閱；不是已批准的技術 ADR、開發開始授權或 V4 完成聲明。
- 範圍：從零重新評估 North Star V4 的產品、AI harness、平台資料及金融能力、前端體驗、開發規格與驗收方法。用戶已明確容許重寫現有程式及金融計算實作。
- 核心體驗更正：AI 像財務顧問，理解用戶意圖並挑選平台能力；Canvas 是雙方共用的顧問工作面，類似顧問平時帶在身邊的 iPad。這是互動比喻，不是 iPad 裝置或部署要求。

## 文件地圖

1. [產品需求（PRD）](01-product-requirements.md)：產品原則、旅程、P01–P14 能力範圍、非目標和成功訊號。
2. [架構及 framework 選型](02-architecture-and-framework-selection.md)：Agent harness、前端、後端、本機資料、MCP 和安全邊界的比較及建議。
3. [UX 規格](03-ux-specification.md)：意圖導向顧問對話、Canvas、dynamic form、資訊收據、圖表和狀態。
4. [Domain 與金融計算契約](04-domain-and-calculation-contract.md) 及 [長期財務規劃 JSON Schema](schemas/financial-planning.schema.json)：Plan／Goal／ReviewSession／財務項目／Projection 資料形狀、來源與確定性、投影／比較邊界、金額／時間計算及金融審批 gate。
5. [平台工具及 API 契約](05-tool-and-api-contract.md)：工具目錄、MCP adapter、讀寫權限、確認、版本檢查及錯誤語義。
6. [Epic、user story 與驗收條件](06-epics-and-user-stories.md)：建置順序、故事、依賴及可觀察驗收。
7. [品質、安全與 AI 評估](07-quality-security-and-evaluation.md)：工程 gate、financial golden cases、intent/form/記錄準確度、隱私與可用性。
8. [完整性、一致性與角色模擬報告](08-consistency-and-experience-review.md)：文件審核、衝突決策、風險、角色視角和多輪體驗演練。
9. [Design system](09-design-system.md)：設計方向、semantic tokens、可重用元件、可及性規則及瀏覽器預覽。
10. [顧問訪談資料矩陣與客戶 Profile 提案](12-client-profile-and-analysis-data-proposal.md)：按分析類型整理所需資料、收集 metadata、現有支援範圍和一份合成 Profile JSON Schema。
11. [置業與按揭工具包提案](13-property-purchase-tool-package-proposal.md)：P11 工具清單、分階段資料／計算範圍，以及啟用金融計算前的審批條件；屬提案，未代表已實作或批准。
12. [工具包分類與開發進度目錄](14-toolkit-taxonomy-and-progress.md)：平台目錄的任務分類、狀態標籤、LLM runtime 曝光區分及 roadmap 清單。
13. [長期財務規劃與目標管理平台能力缺口提案](16-financial-planning-platform-capability-gap.md)：以 Plan、Goal、ReviewSession、資本分析和專業顧問能力盤點現況，列出 23 個能力元件與建置次序；屬待確認提案。
14. [Goal 資金安排資料合約提案](17-goal-funding-allocation-contract-proposal.md)：提出跨多個 Goal 指派已保存財務來源的版本化模型、回訪／Projection 引用和計算審批邊界；尚未確認或實作。
15. [UI 與功能驗收計劃](18-ui-and-feature-acceptance-plan.md)：把目前三區工作區、首次使用／未定方向／目標／回訪旅程、LLM 工具、財務證據、隔離、可及性和 release gates 整理成可執行驗收矩陣；狀態及門檻需按文件說明審批，不代表已驗收。
16. [第一階段：了解客戶現況驗收計劃](20-understanding-stage-acceptance-plan.md)：專門驗收多類自然語言財務輸入的金額擷取、類型／週期分類、精準追問、直接保存、Canvas 分組和 live LLM 重複執行；案例只使用合成金額。
17. [第一階段首次驗收執行紀錄](20-understanding-stage-acceptance-run-2026-11-23.md)：記錄首輪工程回歸、Portless E2E 和目前阻塞；不宣稱 live LLM 或完整 Canvas 驗收通過。

## 權威及狀態規則

- 使用 repo `AGENTS.md` 的既有來源層級。用戶本輪確認的產品方向優先；現有 V3/V4 文件是證據與候選設計，不因收入本文件而自動升格。
- 用戶已確認 V4 是全新平台，沒有舊版家庭資料需要搬入，因此不做 V3/現有產品的資料 migration。這不代表將來毋須備份/復原 V4 新資料；兩者是不同問題。
- ADR-0002 的本機優先產品範圍目前仍有效。下文的本機 backend／SQLite 是架構建議；因平台資料層會改寫，正式選型仍應以新 ADR 記錄。若採 SQLite，未來 app 版本的 schema 升級可按實際需要再設計，與舊資料匯入無關。
- 已確認：意圖導向 AI 顧問、AI 按需選用平台功能、Canvas 為共享工作面、對話和結構化輸入並用、金融數字由可重現的本機 domain core 提供。
- 尚未批准：選用哪個 Agent framework、是否加入本機 Node backend、IndexedDB 或 SQLite、是否使用正式 MCP transport、Codex CLI 是否能提供適合 framework 控制的單次模型呼叫。
- 「可重寫」批准的是重新評估與重新設計，不等於已批准資料丟失、schema 變更、外部服務、雲端、部署或遷移。
- 本文件包內的流程、故事及驗收是交接規格；沒有將平台狀態標為 done，也未宣稱執行程式測試。

## 2026-10-18 實作狀態更新

上述內容保留為 2026-10-17 的規劃基線；之後依用戶本輪授權完成合成的本機垂直切片，並把 Agents SDK Harness 選型記在 [ADR 0004](../adr/0004-agent-harness-and-local-stack.md)。其中「尚未批准」清單是起始狀態，不代表目前無決策。現行驗收證據和仍開啟的 gates 見 [本機切片證據](10-local-slice-evidence.md) 與 [候選追溯](11-candidate-traceability.md)。`08-consistency-and-experience-review.md` 仍是審查證據，不是產品決策來源。

## 供決策會議採用的建議

先批核產品／資料／金融契約，再用一個垂直切片驗證 framework + local model adapter + MCP tool + local persistence + Canvas。只在 single-turn provider 路徑、取消／錯誤語義、工具權限和資料持續性都通過後，才凍結 framework 及 storage 選型。其後按本文 Epic 次序實作；金融公式必須先由具資格的獨立審閱者確認，再由工程 golden cases 鎖定。

