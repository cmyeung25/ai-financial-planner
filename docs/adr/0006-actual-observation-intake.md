# ADR 0006：自然語言 Actual 表格與本機戶口短名稱

- 日期：2026-10-18
- 狀態：本機切片採用；P05 全範圍仍有限
- 相關契約：[P05 product requirements](../v4-rebuild/01-product-requirements.md)、[Domain contract](../v4-rebuild/04-domain-and-calculation-contract.md)、[tool/API contract](../v4-rebuild/05-tool-and-api-contract.md)

## 背景

Current slice 的 Actual 表格只從 Canvas 底部工作列開啟，而且 `single_cash_account` 只表示單一現金帳戶範圍，無法在多筆 observations 中辨認哪筆屬於哪個現金帳戶。P05/E5-US03 要求用戶可選觀察日期、分開保存部分帳戶／估算餘額並保留更正 provenance。將 Actual 或不同資產加總會改變財務語義，因此需要獨立政策；呈現一張核准表格和保存用戶提供的單筆值不需要金融公式。

## 決定

1. 顧問 harness 可以在用戶明確要求記錄現金帳戶餘額或手頭現金觀察時選用 `canvas.present_actual_observation_form`。Platform catalog 只接受空 input，回傳固定 `actual-cash-observation-v1` schema；模型不能自訂表格、預填日期／金額或保存資料。明確意圖政策攔截含糊請求和第三者戶口請求。
2. Canvas 表格收集單一日期、HKD 餘額、confirmed/estimate 狀態，以及固定 cash scope。新 `single_cash_account` observation 要有用戶提供、最多 80 字的本機短名稱；名稱禁止控制字元，UI 指示不要輸入帳號／卡號。`cash_on_hand` 的名稱保持 null。短名稱用於時間線辨識和更正鏈，並不建立正式帳戶主檔或帳戶 ID。
3. Observation 仍須經 API preview、用戶確認及 typed `actuals.record_observation` 保存。更正必須保留原 observation 的 scope 和短名稱；原 v5 或更早記錄沒有短名稱時遷移為 null，不推斷或生成名稱。
4. schema 升至 `northstar-local-store-6`；store 與 backup 均支援 v1–v5 至 v6 的本機遷移。Actual observations 仍不修改 Current revision、不進入計劃現金流、不彙總資產、不產生 net worth 或回報計算。

## 取捨與限制

- 短名稱讓用戶辨識分開記錄的現金戶口，但它不是帳戶身份識別、共享權屬或存取控制。
- 新建觀察一次一筆，可在任意時點保存部分資料；尚未加入多資產清單、匯率轉換、投資／物業估值、總額、流動性分析或 Actual-vintage comparison。
- 用戶短名稱留在本機 store/backup 和 Canvas；固定表格 tool result 只定義欄位，不攜帶用戶已輸入的名稱或金額給模型。
- 日期、餘額和資料狀態不會從對話推斷；本 slice 的自然語言入口只挑選表格，使用者仍須在 Canvas 輸入、核對和確認。

## 驗證

- Synthetic Agents SDK tool cycle 選中 fixed Actual form，返回到模型作 grounded final response； ambiguous/third-party intent 不建立 observation form。
- `scripts/verify-actuals.mjs` 用獨立 loopback synthetic server 驗證自然語言事件、固定 schema、空戶口名稱拒絕、兩個標籤各自保存、scope／跨戶口修正拒絕、append-only 更正、防止過期分支及 v6 備份還原；它與大型 E2E 分開執行，避免額外 API 請求碰到既有每分鐘 90 次限流。
- 2026-10-18 CUA 瀏覽器走查驗證 source UI：顧問意圖開啟共用 Canvas、日期／餘額／本機短名稱欄位可見、確認前候選顯示已理解資料、用戶確認後顯示本機保存回條；重新載入後在歷史中仍可看到同筆觀察。走查先發現 UI 建立了短名稱欄位但未把它加入 form DOM，API 測試未能發現；修正 DOM 後重走完整流程。這證明本次 source UI 路徑，不代表完整視覺、鍵盤或 screen-reader 驗收。
- v5 store 和 backup migration test 證明歷史短名稱保持 null。
- 本地金融政策仍不允許 aggregation 或 net-worth outputs；finance review status remains pending。
