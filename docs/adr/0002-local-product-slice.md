# ADR 0002：本機可實測切片技術與資料決策

- 日期：2026-10-17（香港）
- 狀態：本機產品邊界、typed catalog、Node HTTP 和 JSON persistence 仍作本切片基線；harness 決定已由 ADR 0004 supersede。真實模型品質、乾淨安裝、資料復原與 finance policy gates 仍未驗收。
- 基線：`AGENTS.md`、`docs/v4-rebuild/00`、`01–07` 及 `09`
- `docs/v4-rebuild/08` 只提供審查證據，沒有新增產品或架構決策
- 前置 spike 與環境失敗記錄見 [ADR 0001](0001-local-demo-slice.md)。本文 2026-10-17 技術決選和驗證段落是其時的歷史記錄；2026-10-18 framework 比較和現行選型以 [ADR 0004](0004-agent-harness-and-local-stack.md) 為準。

## 決定

1. **Harness（歷史決定，已被 ADR 0004 取代）：**當時採用 repo 內 `AdvisorRuntime` 自行負責模型和工具循環。ADR 0004 已用相同合成 contract 比較 Agents SDK 與 Vercel AI SDK，現行 harness 決定以其為準。本文其餘平台權限、domain、persistence 與產品邊界仍有效。
2. **Model route：**保留預設合成 fixture，另提供明確 opt-in 的 loopback OpenAI-compatible Chat Completions adapter。adapter 只接受無憑證的 loopback HTTP 並設定 `redirect: "error"`，亦限制單一工具呼叫、response 大小、timeout 和 caller cancellation；失敗不會轉 hosted provider。Unit tests 加 loopback redirect integration 驗證 redirect 被拒，第二個端點收不到 request body；mock response 驗證 wire contract、工具選擇、數字聲稱抑制和 offline/timeout。此環境沒有實際 local model，故 live AI 品質、相容性和延遲尚未驗收。
3. **Platform tools：**以版本化 schema 驅動的 in-process typed capability catalog 作 canonical contract。對話草稿、更正、保存、方案、scope、actual 和分析均由 server-side catalog 驗證。Session note 使用 capability-owned in-memory collection，新增需明確 note intent 和原句來源，編輯／刪除需用戶 action；不呼叫 store，且 note turn 不加入後續 model history。用戶可明確選取單一 note 進行資料整理；該 run 不帶一般對話 history，harness 只能呼叫既有預算表格工具，catalog 以原句、欄位 alias 和金額比對驗證，結果仍是待確認 candidate，儲存只走既有確認交易。另加入 capability-owned session budget draft；用戶明確暫停時，catalog 只保留 schema 驗證後的欄位值和匹配來源於目前 Node process 記憶體，可在同一工作階段續填或明確丟棄，空白欄位不變成 unknown/refused，確認保存後清除草稿。它不進 plan store/backup，服務重啟清除。一般家庭生活變化先問用戶優先方向；只有用戶明確要求記錄第一人稱子女或伴侶關係時，才用獨立候選 capability 顯示於 Canvas。Model 不能呼叫 confirmed-write，platform 逐字核對來源，只有用戶確認後才保存結構化關係／可選年齡觀察，且不推斷身份、生日、納入規劃或家庭完整性。note-to-form 仍只覆蓋目前五欄 schema。第一版沒有其他 MCP consumer，所以現階段不加 MCP transport；未來可在 catalog 外加 adapter。
4. **Backend/runtime：**採用 Node 22 `node:http` loopback service 和原生 HTML/CSS/JavaScript 工作面。它支援單機展示、同源/session token 寫入檢查、rate/body limits 及 server-owned operation scope。採用原因是零 runtime dependencies 和可執行 E2E；沒有 Web server 對外監聽。
5. **Persistence：**採用單一 Node process 的 schema-versioned JSON store，transaction writes 排隊，temporary file 加 rename 提交；Current revision 不可變並以 expected revision、idempotency key 和 receipt 控制更改。V4 native backup 以 canonical SHA-256 digest、schema/revision-chain 驗證、preview 和明確 restore confirmation 保護覆寫。成員候選需要持久化後，將 store schema 升至 v3，revision 增加 `members` 陣列；再由 v3 升至 v4 加入 partner 關係類型及帶關係的 inclusion receipt。V1/v2/v3 V4-local store 和 backup 都會遷移至目前 schema，同時保留舊 revision/facts/receipt。此版本不是多程序資料庫或 crash-recovery sign-off。
6. **金融 domain：**現金流與 A/B 使用純 JavaScript domain functions、HKD 整數仙和版本化 policy ID。缺值、未知或生效月份衝突不產生數字。示範 policy 標示 `pending-finance-review`，不開放高影響結論；這不是正式 finance approval。

## Follow-up decision: explicit child relationship slice

- 保留本機平台邊界，只增加 P01 的窄記錄能力：關係固定為明述的 `child`，可選年齡是帶 precision/as-of 的 observation；目前沒有 person name、birth date、owner、payer 或 financial-plan inclusion schema。`planningInclusion` 固定為 `unknown`，此記錄不進 finance projection。
- 關係資料只在 Canvas 明確確認後寫入新的 immutable revision；候選保留原句只在目前 Node process 記憶體。v2 store/backup 遷移時每個 revision 設 `members: []`，v2 backup 需先通過原 digest，再 preview 和明確 restore。遷移不匯入任何 V3 household data。
- 這是目前可驗收切片的 persistence/contract 決定，不等於完整 P01 schema 或長期產品資料庫選型；SQLite/IndexedDB 與 crash/concurrency recovery 仍需獨立證據。

## Follow-up decision: remove a child relationship from Current

- 移除只由 Canvas explicit action 發起；平台產生限時候選並要求第二次明確確認。模型工具循環不能確認移除。
- 確認會以 `remove-household-member` 建立新 immutable revision，active members 移除該記錄；舊 revision 保留原觀察。facts、scope、finance evidence input 與計算政策不隨此操作變更。Receipt 以 ordinal、age observation 和固定來源標籤記錄已移除觀察，並以 candidate idempotency key 支援重播。
- 選擇版本化移除，因為它提供可追蹤歷史且不改變 inclusion 的 unknown 語義；移除不解讀為「排除於規劃」，不硬刪除或改寫舊 revision。
- Synthetic store/API tests 驗證錯誤 token、未確認不保存、回條重播、重開 revision chain、facts/scope/evidence 不變及 backup/restore 保留歷史。這只涵蓋目前 child record，完整家庭關係管理仍未決。

## Follow-up decision: explicit member planning inclusion

- Date: 2026-10-17 (Hong Kong).
- This supersedes the earlier child-slice choice to keep `planningInclusion` fixed at `unknown`: `unknown` remains the initial value, and an explicit Canvas action may now set `included` or `excluded` for one recorded member. The existing schema v3 field is reused, so no new schema key or migration is introduced.
- The Canvas previews the current and proposed state and its limits. Only `household.commit_member_inclusion`, issued after explicit UI confirmation, creates a new immutable revision and receipt. The capability uses an expected revision and candidate idempotency key; stale revisions fail closed. The advisor model cannot invoke the confirmed write. Discarding a pending choice does not write.
- The state is deliberately separate from `Plan.scopeStatus` and household completeness. It does not assign income, expenses, assets, owners or payers to a member, and the cashflow projection does not consume it. This provides the first explicit P01 planning-scope control without pretending that the household or participant model is complete.
- Evidence: `test/member-inclusion.test.mjs` covers action/confirmation gates, receipt validation, replay, stale conflict, store reopen and unchanged finance facts/scope. Source and built E2E verify preview, invalid confirmation, confirmed revision, unchanged deterministic value and discard. The 1280×720 in-app browser walk verifies the member Canvas card and receipt along with the full synthetic budget-intent → form → confirmation → analysis path.
- Trade-off and limits: each change adds a revision for auditable history; the initial member status still needs an explicit choice. At the time this inclusion slice was first verified, records were child-only. The later partner follow-up extends the allowlist, and the 2026-10-18 owner decision adds one nullable owner and payer reference per financial item. Identity, relationship editing, shared allocation and complete household management remain outside the slice.

## Follow-up decision: partner relationship and V4-local schema migration

- Date: 2026-10-17 (Hong Kong).
- Extend the existing explicit relationship capability to first-person partners (`partner`) alongside children. The platform accepts only an exact excerpt containing a clear first-person relation plus an explicit record request, rejects third-party wording, and requires the same Canvas confirmation before saving. Identity and date of birth remain absent; planning inclusion and household completeness stay independent and unknown until separately confirmed. Relation records remain outside financial calculations.
- Bump the V4-local JSON schema from v3 to v4 because the relation allowlist and inclusion receipt now carry the relationship type, and financial facts now carry nullable owner/payer references. Migrate existing V4 v3 facts by adding `ownerId: null` and `payerId: null`; retain revision history, facts, child records and older inclusion receipts without a relationship field. V1/v2 V4-local migrations continue to normalize directly to the current schema.
- This migration is internal to North Star V4. It is not a North Star V3 household-data import, and there is no legacy household data to migrate. JSON storage remains a reversible local candidate; this evidence does not settle SQLite/IndexedDB, multi-process behavior or crash recovery.
- Evidence: partner route and third-party rejection tests, confirmed local persistence and unchanged finance/scope checks, V3-to-v4 store/backup migration tests, and source/built synthetic E2E. A live local model is still unavailable, so semantic quality and latency remain unverified.

## 2026-10-18 follow-up decision: one owner and one payer per financial item

- Date: 2026-10-18 (Hong Kong), confirmed by the product owner during this implementation.
- Each financial item may reference at most one `ownerId` and one `payerId`. Each is an opaque local participant ID or null; `person-self` represents the local plan user without storing a name. New facts start with both references null. The Canvas form lets the user choose explicitly among the local user and recorded household participants; the model cannot provide or infer these assignments.
- Owner/payer remain separate from household inclusion and household completeness. They travel to canonical cashflow events for provenance, while the current aggregate formula ignores attribution and never calculates personal shares. A participant referenced by a saved item cannot be removed until the assignment is cleared or changed.
- This uses scalar references rather than arrays because shared proportions remain deferred. It does not claim that the participant set is complete or that finance policy has approved per-person allocation. Finance review must define any future attribution-aware outputs before totals or advice may depend on these references.
- Evidence: Canvas selection is carried through a user-confirmed typed form candidate into facts, receipts and events. Synthetic tests prove multi-person arrays are rejected, V3 facts migrate to unknown, dangling participant removal is blocked, and assigned totals remain unchanged.

## 驗證證據

2026-10-17 執行 `npm run verify`：

- JavaScript 語法與模組解析檢查通過（目前沒有靜態 TypeScript checker）。
- Node built-in unit tests 通過，涵蓋 money parsing、golden cashflow、unknown／period conflict、A/B 純函式、typed evidence chart series／負值零軸、model adapter、timeout/offline/no-fallback、多工具及超大 response 拒絕、source/field 交叉驗證和 harness tool allowlist。
- source 與打包後 `dist/` 的 synthetic E2E 均通過：本機啟動、intent→form、對話更正留在草稿、非法欄位拒絕、候選未確認不落盤、idempotent receipt、deterministic 分析、scope／scenario revision、actual observation、明確確認後的關係移除與歷史保留、backup/restore、stale restore 拒絕、transcript 不寫檔和跨來源寫入拒絕。
- session note tests 驗證 explicit source text、platform-owned in-memory CRUD、缺少明確 UI action 時拒絕修改／刪除，以及 note text 不在 plan state、JSON store 或 backup。Browser walkthrough 見證在開啟 budget form 時加 note 仍保留 form。
- Session draft tests and source/built E2E verify explicit pause/resume/discard, field and source preservation, no plan revision on pause, blank-versus-unknown behavior, household scope remaining unknown, and clearing the draft only after confirmed save. An eight-turn synthetic interview changes estimates, records unknown income, resumes with an optional blank rent field, and later accepts that field without treating the earlier blank as refusal.
- 真實瀏覽器以 synthetic values 操作 intent、Canvas 表格、待確認收據、保存與分析、A/B 預覽／保存／採用。走查發現採用方案後曾顯示舊 revision 分析；現在每次 Current revision 更新後重新計算，並隱藏 revision 不相符的舊 evidence。
- 27 個 Node built-in tests 通過；source 和 built package E2E 通過。測試包括以有效重算 digest 攻擊 backup payload，確認額外 transcript 欄位仍遭 schema 拒絕，從 `session-note` 來源保存的 Fact 在新 store instance 重開，v2 store/backup 遷移，以及已確認 member record 重開但原始對話未落盤。另有單元及 source/built E2E 驗證關係移除的確認、歷史保留與冪等回條。
- Browser 在隔離合成資料上確認 v2 store 啟動時遷移至 v3 且保留既有 revision、facts、receipt 及 HK$19,000 分析；新子女候選先待 Canvas 確認，保存後新增 revision 和 receipt，原計算值、financial facts 與 unknown scope 不變。停止並重新啟動 Node service 後，關係記錄仍從本機 store 讀取；JSON 不含該輪原句。
- Browser QA 是工程走查，不等同產品 owner 真人 usability、screen reader 或 WCAG sign-off。

## 失敗案例與處理

- 初次 E2E 以 OS temp directory 作服務資料路徑時，Windows temporary-file rename 被 sandbox `EPERM` 拒絕；改用 repo 下 `.test-data/` 並清除精確生成目錄後通過。
- sandbox 一般模式阻止測試程序連接 loopback；只對隔離 E2E 使用 loopback-scoped elevated execution，資料目錄仍為 `.test-data/`。
- 首輪意圖 parser 對「搬到每月租金」沒有預填，後來加入明確 relocation alias，並把 field-specific source validation 加到 capability catalog。
- E2E 發現意圖 parser 曾把模型判斷的 certainty 一併送入不接受該欄位的 form capability；預填候選改為只帶欄位、金額與原句，由 platform 固定為待核對估算。收緊備份檢查時，測試又指出實際觀察的持久化 shape 與 UI candidate shape 不同；已按 platform 儲存模型檢查正規化記錄。
- 寫入 multi-turn parser 後，前端和 API 原先仍只走單輪 route；已接通，並驗證更正保留其他草稿欄位且未確認不落盤。
- 方案採用後曾重顯舊版數值；已在更新 Current 後重算並新增 regression assertion。
- `npx @playwright/cli` 在 offline npm cache 下回報 `ENOTCACHED`；沒有安裝套件，改用內建 Codex browser 完成合成 UI 走查。
- 首次重啟 `.test-data/owner-smoke` 時，store 拒絕了由會談筆記轉成的已保存 Fact：來源 ref `session-note:<noteId>` 和對應來源標籤未被既有持久化 allowlist 接受。將 validator 限定加入該來源類型與固定標籤，新增 commit→新 `createLocalStore()` reopen regression test；22 tests 及 source/built E2E 通過。之後重啟相同隔離資料夾，瀏覽器實際顯示 revision 1、筆記來源與回條，確認既有合成保存資料可重開。
- 重新啟動本機服務後，舊頁面的 session token 失效，首個按鈕操作收到「本機工作階段已失效」；重新載入頁面取得新 session 後，可正常讀取既有 store 並完成 pause/resume/discard 走查。草稿維持單次 service process 的生命週期。
- 加入 household tool 後，舊 local-model adapter test 固定預期工具數量 4，因而失敗；改為核對 child candidate tool 可見、confirmed-write 工具不可見。首輪 E2E 也假設保存 member 後分析必須是 insufficient，但既有 synthetic plan 已有完整五欄；改為比較保存前後 coverage、計算值和 facts，驗證 member 記錄不改變金融結果。修正後 `npm run verify` 的 source/built E2E 通過。
- 瀏覽器走查發現長分析把 Canvas 外層撐至 3,114px。第一個高度限制嘗試把 flex 卡片壓至約 5px；在 Canvas 內容卡上固定自然高度後，桌面兩欄在 1536×674 內保持 viewport-fit，長卡片可在 Canvas 內捲動；390×844 下維持自然縱向頁流，沒有水平溢出。這是 UI 限制的實際 failure-and-fix 證據，不代表完整 accessibility sign-off。

## 取捨及後續 gate

- JSON store 易於本機攜帶和備份，但只支援一個 Node process；尚未證明斷電、磁碟滿、同步多視窗或 Windows crash-recovery 行為。累積正式個人資料前需重評 SQLite/IndexedDB，加入 fault injection 和 recovery review。
- 自訂 harness 很小，避免另一個內層 tool loop；尚未比較第三方 framework 的 lifecycle、tracing、retry 和 cancellation telemetry。可用的模型環境與套件 registry 恢復後，用同一個合成 contract 重新比較。
- local OpenAI-compatible 的工具 schema 不保證所有模型服務相容；用戶須自行設定並確認其為本機服務。沒有以 mock 結果宣稱 real-model success。
- `hk-monthly-cashflow-demo-0.1.0` 只計算指定收入減租金、主要開支及育兒／教育費，不含完整 event timeline、資產、按揭、一次性事件或家庭覆蓋判斷。需要合資格 reviewer 簽認案例及 rounding/date policy 前，不升級為 normative golden 或建議輸出。
- At this 2026-10-17 review point, member records only supported an explicit child relationship and optional age observation. The 2026-10-18 follow-up separately adds nullable owner/payer references to financial facts. Full identity/relationship modeling, attribution-aware financial outputs, high-impact finance features, personal-data pilots, and external services remain unapproved.

## 本機首版技術決選（垂直切片後）

**採用：**repo-native JavaScript harness、單次回應 loopback 模型 adapter、Node `http` loopback backend、原生 HTML/CSS/JavaScript Canvas，以及單一 Node process 的版本化 JSON store。這是本機單機版的實作決定，不改變 finance policy 的審批狀態。

**決選根據：**實際流程已用 23 個 JavaScript/module 檔、零 runtime dependencies 建置；`npm run typecheck`、27 項 Node tests、source E2E 和 built-package E2E 均通過。source 與 built E2E 覆蓋自然語言路由、核准表格、欄位來源核對、未確認不保存、版本收據、deterministic evidence、備份／還原和多輪草稿。正式 UI 已使用 V4 tokens 及 `.ns-*` primitives，沒有依賴特定 UI framework。Windows sandbox 首次阻擋 source E2E 的 loopback `fetch`；只對隔離 synthetic E2E 開放 loopback 後通過，這是執行權限限制，不是服務流程失敗。

**明確取捨：**目前 harness 清楚擁有 model/tool loop，但沒有第三方 tracing、retries 或 framework lifecycle；adapter 只用 mock 驗證 OpenAI-compatible wire contract，沒有 live local model。Store 有 expected-revision、idempotency、atomic temp-file rename、revision/receipt 驗證、V4 backup digest/preview，以及 rename 前可恢復寫入失敗的 fault-injection test；它只承諾單一 process，尚未通過斷電、磁碟滿、OS crash durability 或跨 process fault-injection。Native JS 命令只解析 23 個來源檔，不是 TypeScript 靜態型別檢查。

**不選其他候選的原因：**React/TypeScript/Vite、Agents SDK、Fastify、SQLite 和 MCP adapter 在目前沒有 npm registry、live local model 或第二個 platform consumer 的環境中，尚無公平比較證據；為本機切片引入它們會增加安裝與 runtime 複雜度而未驗證產品旅程。這些系統不是永久禁止；在 npm registry / 本機 model 可用後，可用相同 synthetic contract 重新 benchmark。若需要多個 Node process 共用資料、跨程序鎖或更強故障復原，應先以 synthetic load/recovery benchmark 比較 SQLite 再轉換；不可用此次 JSON 證據推稱其具備這些能力。

## 2026-10-17 decision evidence refresh

- 擴充的垂直切片把自然語言意圖、動態 Canvas、表格驗證、用戶確認、revision 寫入、typed analysis capability、SSE 回條與 deterministic evidence 走成同一個本機流程。執行 `npm run verify`：25 個 JS source syntax/module checks、32 項 Node unit tests、source E2E、build 和 built-package E2E 通過。這支持維持現有無依賴本機技術基線，不證明外部框架或 storage 候選已被全面比較。
- 失敗案例：未開放 loopback 權限的 sandbox 內 `npm run test:e2e` 會在測試 `fetch` 回 `TypeError: fetch failed`；允許隔離測試程序連接暫時 loopback 後通過。此區分記錄於 `docs/v4-rebuild/10-local-slice-evidence.md`，不能把網路權限失敗歸因於產品 runtime，也不能把它算作通過。
- 設計基礎正式採用 `docs/v4-rebuild/09` 的 token → primitive library → composition load order；Canvas 的動態表單、狀態、操作和收據使用框架無關 `.ns-*` 原語。此證據支持 native UI 適用當前垂直切片，仍須產品 owner 和 accessibility review。
- 決策範圍保持原樣：`AdvisorRuntime` 是目前 single-user slice 的 harness；local OpenAI-compatible adapter 尚無 live endpoint evidence；Node HTTP、revisioned JSON store 只承諾單程序 local use。Finance policy、framework 長期選擇、multi-process/concurrency/recovery 和 production storage 仍需新實測，不提升為正式 release acceptance。

## 2026-10-17 decision evidence refresh: member inclusion and owner demo

- The local technology baseline remains `AdvisorRuntime` + loopback model adapter contract, Node `http`, native Canvas and a single-process revisioned JSON store. This refresh follows a completed synthetic vertical slice, not a framework/provider/storage benchmark: 27 JavaScript/module syntax checks, 34 unit tests, source E2E, build and built-package E2E pass. Live local model evidence is still unavailable; third-party framework and production persistence choices remain candidates.
- The UI walkthrough exercised an ordinary rent/education intent, source-matched Canvas prefill, five-field review, explicit confirmation and receipt followed by deterministic analysis. It also exercised the explicit member inclusion candidate. This confirms the chosen lightweight stack can deliver the current local slice; it does not prove that competing frameworks or databases are inferior.
- A default-sandbox source E2E attempt failed at loopback `fetch` with `TypeError: fetch failed`; the same E2E and full verification passed when only the isolated synthetic test process was allowed to connect to `127.0.0.1`. No external endpoint was used. The owner demo is bound to loopback and stores synthetic data under ignored `.test-data/`.
- The explicit member-inclusion decision above reuses the current schema v3 member field, keeps `unknown` as default, and leaves scope/facts/projection unchanged. This improves P01 coverage without changing the finance policy or technology boundaries.

## 2026-10-17 decision evidence refresh: focus guard and narrow Canvas

- `AdvisorRuntime` now applies a platform-owned intent guard before executing a model-suggested tool. Broad family/life-change text cannot open the budget form or create a household member candidate until the user selects a focus; a member candidate separately requires an explicit first-person record request. This is defense in depth alongside the advisor prompt and capability catalog.
- `npm run verify` passes 33 JavaScript/module syntax checks, 42 Node tests, source E2E, build, and built-package E2E. The source and built E2E assert that the broad-change question and focus selection do not write a plan revision or mutate scope/member records before confirmation. Disclosure, design-system and candidate-fingerprint tests guard model data-flow, UI tokens and reproducible input hashing; a local-store test rejects corrupt or truncated backups without changing the active plan.
- In-app browser walkthrough at 866×668 verified the focus question, an undecided reply without a form, then a childcare/housing form in Canvas. The table measured 758px wide inside a 758px viewport wrapper, with no horizontal overflow; the narrow layout exposes the main conversation action before the Canvas section. This is a narrow viewport engineering check, not WCAG or owner usability acceptance.
- The composer now displays the mode-specific data-flow notice before the send action. At 866×668 the short notice and full send button remain visible together after tightening the conversation spacing. Live local-model transmission remains unverified because no local endpoint is running.
- This refresh strengthens evidence for the current local implementation only. It does not change finance policy, prove live model behavior, or close the broader P01–P14 requirements.

## 2026-10-17 decision evidence refresh: explicit local-model consent

- The existing local-first choice remains unchanged. The local adapter now sits behind a session-scoped consent wrapper, and the server independently rejects AI routes until the user opts in. The UI shows the data-flow disclosure beside an explicit checkbox; consent is memory-only, resets on service restart, and can be withdrawn. Withdrawal aborts in-flight inference and clears temporary conversation/source context. Deterministic form validation, financial calculation and platform writes remain governed by their own contracts.
- Evidence: 45 built-in tests include wrapper tests for no pre-consent call, withdrawal cancellation, late-response rejection and synthetic-mode behavior. A loopback mock-provider API integration verifies no HTTP request before consent, a request after consent, no request after revocation, and no old conversation history after a later re-consented turn. The source and built synthetic demo remains the default. The mock validates consent plumbing only; no real local model endpoint or model quality is verified.
- Trade-off: consent lasts only for the current server process. This keeps the first demo choice simple and avoids storing consent or transcript data; users must opt in again after restarting. A separate session lifecycle or multi-user consent model remains out of scope for this single-process local slice.

## 2026-10-18 supersession note

The recorded local product, platform capability, deterministic finance, data privacy and single-process persistence decisions remain the current narrow-slice implementation baseline. The claim that the repo-native `AdvisorRuntime` owns the model/tool orchestration is historical and superseded: `@openai/agents` 0.20.0 Runner now owns that loop, with the evidence and dependency-install limitation recorded in ADR 0004. The older “zero runtime dependencies” and “third-party frameworks not benchmarked” statements describe their dated snapshots only and are no longer current. No live model endpoint or finance approval is implied.
