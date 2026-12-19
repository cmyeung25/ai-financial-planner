# North Star V8｜OpenCode Source Review 與 H01–H07 修訂

本文件是設計決策提案。研究基準為 [anomalyco/opencode 的 dev 快照](https://github.com/anomalyco/opencode/tree/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src)，Commit `c7d6f4507915864fcb1002ee9a0b6abef16e6e4f`。下文連結固定至該版本。North Star 參考 8047f2f 加本機 WIP。未驗證本機安裝的 OpenCode 版本，不能把上游最新實作當成 300.json 當日的精確執行路徑。只讀原始碼與歷史紀錄，沒有執行上游程式、模型或測試。

## 1　由 Session 到一次模型請求

1. [SessionContext](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/session/context.ts#L228-L327) 先結合模型能力、Agent 政策及 Code Mode 設定，取出 registry snapshot。Skill 清單依 policy 建立，MCP 指令依本輪工具產生。多種指令來源可並行讀取，但組合順序固定，共用度較高的放前，專案、日期及環境等較易變的放後。歷史另由 [entriesForRunner](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/session/history.ts#L345-L364) 載入。
2. [baseTranscript / replay](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/session/model-request.ts#L106-L166) 區分系統指令、歷史及當下工具。Agent 自定 system 或依可見工具建立預設 system。這代表給模型的工具清單與指引必須相容。
3. [Request shaping](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/session/model-request.ts#L479-L535) 將描述與 schema 提供給 hook，再從原有定義對回工具身份。未能配對的新增定義被捨棄。[執行入口](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/session/model-request.ts#L657-L670) 傳回當次廣告的 definitions。工具顯示名稱、模型輸入格式及真正執行者有明確邊界。
4. [Compaction](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/session/compaction.ts#L1301-L1468) 包含最近用戶訊息、上下文估算與容量計算，估算會考慮工具名稱、描述、schema、訊息及工具結果。這些估算不能代替 Provider 用量。300.json 第二段 cache.read=6591 與第一段 input=6595 接近，只能說設計上有利重用，不能據此承諾節省比例。

**North Star 決策**　固定層放身份、安全規則、穩定目錄版本。Plan 層只放當前計劃與任務所需的已核實欄位。Turn 層放當前文字、問題答案、可用引用及工具結果。長對話可摘要，但任何寫入要回到原始來源與當前版本；摘要不能成為授權。絕不把整個家庭、其他計劃、原始憑證或隱藏推理放進共用前綴。

## 2　Question 是可完成或取消的工具

[QuestionTool](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/tool/plugin/question.ts#L11-L136) 的輸入是非空問題陣列。工具說明要求先用已有資訊，真有缺口才問。工具經權限檢查，用 Form 收集答案，以 q0、q1 等位置鍵對應欄位，選項 label 作 value，支援多選和自訂輸入。完成後提供 output、模型可讀內容及答案 metadata。[Form](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/form.ts#L171-L227) 只容許 pending 被完成或取消，已結束再操作會遇到 AlreadySettledError。不能從這段程式推論程序重啟後一定恢復。

300.json 顯示同一 assistant 有說明與一個兩題工具，工具完成後回到模型。這足以支持「可見說明＋互動＋繼續」體驗。不能推論每次必須用工具、所有問題需要等待，亦不能推論財務保存成功。

**North Star 決策**　一般開放問題可以直接用文字。客戶要從多個選項揀、答案會改變多個記錄、或必須消除歧義時才用卡。自由輸入與點選共用 Answer Event。模型寫問題及選項，平台分配穩定 ID；不得用顯示字串或選項順序定位財務記錄。沒有預設提交；涉及風險、買入或承擔債務的答案不得預選。

~~~mermaid
sequenceDiagram
  participant U as 客戶
  participant H as Harness
  participant L as Advisor
  participant S as Conversation Store
  participant F as Financial Store
  U->>H: 提供背景及財務資料
  H->>L: 目前目標、可用工具、相關資料
  L->>H: 說明、操作提案及兩題澄清
  H->>F: 只提交已授權及可獨立完成的操作
  F-->>H: 收據、版本及未完成原因
  H->>S: 同一持久訊息保存說明及有效問題範圍
  H-->>U: SSE 顯示，結束本輪，釋放資源
  U->>H: 回答一題，略過另一題
  H->>S: 按 submissionId 檢查重送和問題狀態
  H->>F: 重讀範圍及版本
  H->>L: 新回合承接已答、略過及變更
  L-->>U: 經平台組合下一步
~~~

文字可以先串流草稿，但未完成持久化前不能啟用問題或聲稱保存。等待是 interaction 狀態，原 Run 已終止。若收到答案後程序中斷，重新讀取 submissionId 與操作回條，不能再提交同一操作。

## 3　Skill 的發現、載入和撤銷

[SkillInstructions](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/skill/instructions.ts#L10-L70) 建立可見的名稱與描述清單，並表達新增、移除或替換。這和每輪注入所有正文有明顯差別。[SkillTool](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/tool/plugin/skill.ts#L10-L79) 按一個 ID 找 Skill，經 permission.assert 後取 instructions 與 files，交由 Skill.prepare。內建 Skill 可由 [plugin 註冊](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/plugin/skill.ts#L29-L64)。

**North Star 決策**　保留 SK1 一次啟用多份 Skill 及多工具的能力，這是 North Star 延伸。目錄含 id、version、description、所需資料類型及可選工具 ID。先解析全部 ID、相容性、權限、容量，再原子替換啟用集合。載入失敗保留舊集合，若原因是權限撤銷則先撤銷，不能沿用舊授權。Skill 更新不在已提交操作中途改變計算政策。起步只用專案內審閱過的 Skill，不自動發現用戶其他目錄或下載遠端指令。

## 4　Tool Loading、Code Mode 和 MCP

[Tool.snapshot](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/tool.ts#L620-L706) 會排除 hidden 和 policy 拒絕項，依 Code Mode 是否可用、是否保留 direct 等條件分為直接工具和 Code Mode 目錄。[執行及恢復](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/tool.ts#L730-L805) 仍然圍繞可達集合及實際定義。[ToolRuntime](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/tool/runtime.ts#L49-L104) 分開定義、解碼、執行與結果處理。[MCP Adapter](https://github.com/anomalyco/opencode/blob/c7d6f4507915864fcb1002ee9a0b6abef16e6e4f/packages/core/src/tool/mcp.ts#L26-L121) 以 server 區分名稱並在呼叫前檢查權限。不能把 tool/search.ts 當成按語意搜索財務工具的證據，該檔是檔案搜尋支援。

**North Star 決策**　第一層直接提供 ask_user、讀取現況、activate_context 及受限 execute_plan；純聊天不需呼叫。第二層依明確啟用的範疇提供專用工具。模型可追加範疇；缺工具時回傳缺少的能力 ID 或安全替代，禁止自動擴展全部。採用宣告式 Execution Plan，拒絕跑模型生成的任意 JavaScript。MCP 與 Native 共用註冊表、命名空間與回條規則，但外部讀取不能直接取得本機寫入能力。初版不實作 Code Sandbox。

## 5　七階段修訂與開工檢查表

|階段|責任、交付與現有切入點|必須通過的反例|
|---|---|---|
|H01|從 runtime.mjs、run-registry.mjs、server.mjs 抽出 Turn Controller 與 Request Snapshot。保存 snapshotId、planId、revision、policyVersion、skillVersions、可見工具 ID/schema hash。模型可先回應或同輪提案與提問。|Hook 偽造工具、同名覆蓋、載入後撤權必拒。無目標開場不出現保存警告。|
|H02|conversation-store.mjs 加 Question Session 契約。messageId、interactionId、questionId、optionId、scopeId、expectedVersions、submissionId。先做兩題卡、文字回覆、部分回答、略過、取消及重開。|按兩次不重寫；顯示字改寫仍綁正確 ID；舊卡不覆蓋 Canvas；append 失敗無幽靈問題。|
|H03|由 advisor-v7.mjs、advisor-interview.mjs 重建客戶已述、已答、已保存、暫緩及未解事件。按目標列出仍缺證據，工作計劃只指向證據 ID。|收入工具失敗仍記得客戶已說固定月薪，能提出修復，不可用作正式總額；刪除後不得自動復活。|
|H04|capabilities.mjs 建立主體、期間、幣別、用途及來源引用。先把按揭本金、月供、年期分成同一負債的不同欄位。收入、現金、MPF 可逐項提交。|不把本金當開支；外幣不得默認換算；一筆未支援不能吞掉另一筆獨立合法資料。|
|H05|延用 skill-catalog.mjs 與已有 skills，先列短目錄再載正文；一次啟用探索、收支、物業需要的子集。比較載入前後 schema bytes。|無關 Skill 不進 Context；失效 ID 可更正；重複啟用不重複內容，工具操作照計步數。|
|H06|execution-plan.mjs 和 advisor-answer.mjs 用 evidenceId 解析事實、計算、情境及操作狀態。先支援原子回答區塊，再加跨步驟依賴與衝突恢復。|選項描述同樣不得偷帶錯數；保存失敗仍要答獨立問題；模型回答失敗仍可顯示正確回條。|
|H07|本地 scenario.mjs、capital-projection.mjs 可獨立上線。MCP 先以假服務驗證 schema、來源及截止日期，採用只讀白名單、逾時與斷線降級。|工具結果夾帶指令無法升權；斷開 MCP 不影響本地訪談；情境不可污染正式現況。|

### 第一個端到端交付

用同一條合成故事驗收三條路徑。第一，空白客戶只要求協助，直接發問，不觸發寫入。第二，客戶提供兩筆收入及現金，說明與目標、幣別兩題共存；回答「投資、港幣」後只關聯原本有效記錄，再追問資金用途或使用期限。第三，等待期間 Canvas 改動一筆，重開後選「全部」只能處理有效範圍，清楚指出有變更的項目。另測略過、打字、重送、取消與切換計劃。

先用 Scripted、HTTP/Store、Browser 驗證狀態與體驗，之後獨立決定模型驗收。觀測分開首個可見內容、首條有效問題、等待用戶、恢復開銷、工具耗時、每次 request 的模型與 cache 用量。已述未存及未問未答分開統計。沒有執行的項目維持未驗證。當前只完成研究與規劃。
