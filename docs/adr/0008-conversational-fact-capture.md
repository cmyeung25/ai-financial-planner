# ADR 0008：從對話直接記錄明確的每月資料

- 日期：2026-10-18
- 狀態：已採用於本機 demo 切片；live model 和真人產品驗收仍待完成

## 背景

用戶要求自然地描述財務規劃意圖，不應被迫逐欄填表。既有對話可形成候選或填入 session draft，但對清楚已說出的事實仍要求重新輸入，增加了重複工作，也讓多欄位表格看起來像唯一入口。直接保存則會增加錯誤抽取或模型編造來源的風險。

## 決定

1. Harness 可選擇窄範圍 typed capability `intake.save_conversation_facts`，但模型只提供核准欄位、解析值與原句片段；server/catalog 從目前或近期用戶訊息核對片段，並重新檢查確定性金額、HKD、家庭範圍、每月語意及適用欄位。模型沒有通用 store 或檔案寫入權。
2. 首個切片只保存明確的家庭每月 HKD 實收收入、目前租金、每月承諾和育兒／教育開支。提出中的新租金／方案、第三者資料、個人收入但未說明家庭合計、毛收入而無實收語意、含糊幣別／日期／頻率／家庭範圍、無精確用戶來源的數值均不自動寫入。需要時問一個具體問題，或讓表格作為可選的多欄輸入方式。
3. 只追加新事實；相同已存值回 `already_saved`，不同已存值回 `needs_review` 並保留現值。新事實的有效月份、owner 和 payer 未明時存為 null；對話 transcript 不存入 store。Owner/payer 分別只容許一位參與者的產品決定已適用於 Canvas，仍不影響金額彙總。
4. 成功回條提供 `intake.undo_conversation_fact_save` 的用戶動作。撤回只在該保存 revision 仍是 active、且欄位之前不存在時可用；store 追加一筆恢復前態的新 revision。期間有其他更新則拒絕撤回，避免移除新資料。
5. 顧問以日常繁體中文先說明理解或已記錄的項目，不向用戶暴露工具名、destination 或 harness 流程。Canvas 顯示逐欄來源、保存狀態及撤回入口；需要一起收集多項資料時才顯示 dynamic form。

## 證據與失敗案例

- `test/conversation-facts.test.mjs` 覆蓋原句到 typed capability、本機 revision/receipt、同值重送、衝突不覆蓋、提出租金仍走表格、第三者／個人收入拒絕及即時撤回後重開 store。
- `scripts/verify-conversation-facts.mjs` 以獨立合成本機服務走對話、解釋追問、衝突、可選 Canvas 表格、撤回和 transcript 不落盤。用戶輸入的家庭實收 HKD 55,000 被保存一次；個人收入及缺少實收語意的收入只追問；朋友資料沒有保存或表格預填；不同收入不覆蓋；提出中的 HKD 25,000 新租金進入表格；撤回追加 revision。
- 初版撤回測試發現首筆 revision 的 `parentRevisionId` 為 null，原實作未還原「之前沒有該欄位」的初始狀態；store 現在明確使用空 plan baseline 並以 receipt 驗證撤回。
- 第一輪完整驗證另發現隱私文案 assertion 過時，以及一個緊湊版面 spacing 未使用 token；已更新 assertion 和 token。Loopback model mock 在一般 sandbox 無法連線；在僅允許合成測試程序連本機臨時 server 的執行下驗證。

## 取捨與未決事項

- 自動保存的意圖邊界比「先一律草稿、表格確認」更輕，代價是只接受窄且可從原句驗證的現在事實。擴大欄位或允許模糊時間推斷需要另外決策。
- 僅憑同值或不同值比較不處理同月多來源、有效期衝突或家庭成員拆分；現在 unknown 留 null，且遇衝突交回用戶。
- 預設 provider 是 deterministic synthetic fixture，並未連接 live LLM。工具 schema 和 loopback mock 有測試，但不能據此宣稱 live 模型會可靠抽取、避免幻覺或使用自然 advisor 語氣。真人 task acceptance、privacy/security、qualified finance review 和完整 accessibility review 仍待驗收。
- 不新增帳號、雲端同步、D1、outbox、遠端模型設定或持久化 transcript。local model adapter 保持明確 opt-in／同意，不因這項決定改變。

## 考慮但未採用

- **所有對話只建立草稿，必須再填表／按確認**：安全邊界清楚，但要求用戶重複已說過的低歧義資料，違反本次產品要求。
- **通用模型寫入或 last-write-wins**：實作簡單，但會給模型超出需要的權限，並可能讓摘要或錯誤抽取覆蓋正式資料；拒絕。
- **從對話猜日期、家庭組成、金額或 owner/payer**：無法由原句支持，拒絕；保持未知並提問。
