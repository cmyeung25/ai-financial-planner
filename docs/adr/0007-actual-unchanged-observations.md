# ADR 0007：以明確來源追加 Actual 未變觀察

- 日期：2026-10-18
- 狀態：已採用於 P05 本機切片；產品負責人操作驗收仍待完成

## 背景

P05 要支援 estimate、unchanged 和 correction。原有本機 Actual 能力可記錄新觀察及追加更正，但「餘額沒有改變」沒有定義可追溯的來源與日期規則。若沿用語意模糊的聊天記憶或讓模型補金額，會把未知資訊變成未經確認的金融資料。

## 決定

1. 只有用戶同時明確要求記錄一筆現金餘額，並表示未變／與上次相同時，harness 才以 `observationAction: unchanged` 選擇固定 P05 Canvas 能力。模糊的「好像沒變」不會開啟寫入表格；第三者資料仍不進入目前計劃。
2. Present capability 只回傳動作類型、固定表格和是否有可沿用來源的 boolean。它不把本機餘額或戶口標籤放進模型結果。Canvas 讀取本機時間線，讓用戶明確挑選一項尚未被更新的 observation。
3. 未變表格從所選 observation 帶入同一範圍／短名稱、金額和 certainty；金額與 certainty 鎖定。用戶選擇較後的觀察日期並預覽。preview API、typed capability 和 store queue 都驗證來源仍是最新、scope／label 相同、amount/certainty 不變及日期嚴格遞增。明確確認後才追加新 observation，並以 `supersedesObservationId` 保留完整來源鏈。
4. Store schema 升至 `northstar-local-store-7`，新增 `observationKind: reported | unchanged | correction`。v1–v6 store／backup migration 保留其他資料及標籤；只按既有 parent link 回填 `reported` 或 `correction`，不把舊觀察改判為 `unchanged`。
5. 未變 observation 表示用戶在該較後日期再次陳述同一餘額與 certainty。它不證明期間沒有波動，不代表外部核實或收益為零，也不進入 Current、月度現金流、資產加總、淨資產或投資回報。

## 驗證證據與曾遇問題

- `test/runtime.test.mjs` 驗證明確未變意圖會保留在 harness event/result，並驗證只有含明確記錄動作時才開 Actual 表格。
- `test/actuals.test.mjs` 驗證 typed capability 拒絕改金額、改 certainty、相同日期和過期來源；成功保存沿用原 cents/certainty 並保持 Current revision 不變。
- `test/local-store.test.mjs` 驗證 v6 store 與 backup 遷移保留標籤與來源鏈，回填類型正確；另覆蓋 v5 的未知標籤遷移。
- `scripts/verify-actuals.mjs` 走過自然語言 harness、preview、explicit confirmation、獨立戶口、未變後再更正、過期分支拒絕及 v7 backup/restore。全套測試與隔離 Canvas browser walk 的最新結果追加在 `docs/v4-rebuild/10-local-slice-evidence.md` 和 `11-candidate-traceability.md`。
- 初版 harness branch 讀了 framework tool wrapper 外層，導致未變意圖收到一般 Actual 說明。runtime test 直接暴露 `result` nesting 差異；修正後 synthetic harness 回傳未變說明及對應事件。
- 日期相同或更早、帶入不同金額／certainty、來源已被後續 observation 更新，均屬刻意拒絕的輸入；前兩者回 400／invalid，競爭寫入回 409／conflict，不產生部分保存。

## 取捨與未決事項

- 用戶需有至少一筆最新 observation；沒有時，Canvas 說明不能猜值並提供先記新觀察的入口。
- 一次只沿用一個 observation，不支援批次延續或多帳戶同步。金額和 certainty 鎖定可避免「未變」與更正混淆；要更改值時仍可選「以新觀察更正」。
- 中文同義詞目前由保守的固定 intent pattern 辨識；即時模型語言品質、真人可理解度、完整鍵盤／讀屏和產品負責人 task acceptance 尚未通過。
- 金融政策與 P05 限定輸出不因這個狀態增加金融推論；完整 finance reviewer、privacy/security 和 WCAG 審批維持 pending。
