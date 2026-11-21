# V4 文件完整性、一致性與多角色體驗評估

- 日期：2026-10-17
- 審查範圍：本文件包與現有 PRD、decision log、blueprint、open decisions、roadmap、backlog/status、local release、金融計算政策、P01–P14 specs、V3/V4 UX/Canvas 契約。
- 方法限制：以下角色評估由模型按指定 persona 模擬，不是獨立人士訪談、金融專家簽批或可用性實驗。Web research 僅為 Deep Research seat 的 framework 文件核對；引用均指向官方文件。

## 1. 文件完整性檢查

| 所需交付 | 文件 | 狀態 |
| --- | --- | --- |
| 完整 V4 PRD / feature disposition | [01](01-product-requirements.md) | 有產品目標、使用旅程、非目標、P01–P14 處置、成功訊號。 |
| Harness/frontend/backend framework analysis | [02](02-architecture-and-framework-selection.md) | 有候選比較、圖、boundary、安全、未決 ADR。 |
| UX design | [03](03-ux-specification.md) | 有對話／Canvas／form/card/state/error/accessible paths。 |
| Domain / finance engine contract | [04](04-domain-and-calculation-contract.md) | 有核心 object、unknown、commands、versioning、formula-review。 |
| MCP tools / APIs | [05](05-tool-and-api-contract.md) | 有 capability contract、工具群、API、permissions、idempotency。 |
| Epics / user stories / acceptance | [06](06-epics-and-user-stories.md) | E0–E7 和 story-level observable criteria。 |
| Quality/security/evaluation | [07](07-quality-security-and-evaluation.md) | 有 golden cases、AI eval、red-team、release evidence。 |
| Consistency / role simulation report | 本文件 | source conflicts、risk, multi-role journey and jury synthesis。 |

**完整性判斷：**已達可供 owner / architecture workshop 審閱並開始 spike 的文件粒度；尚未達可無人解讀、直接拆工程點數的執行凍結版本。仍需 storage ADR、金融計算口徑 inventory、framework spike 及可 demo 後的真人 UX 驗證。舊資料 migration 已由 owner 澄清為不需要。

### 現有 V4 技術證據 baseline 和文件漂移

本報告沒有執行 app 測試；只對照 repo 記錄。`docs/local-release.md` 和 `docs/platform-status.yaml` 都指向 exact candidate `3338a86928d7fd330aaa69123223267375217a58ea1dcc12c6f34385a6be3a13`，並記錄 332/332 unit tests、build、26 個隔離 browser scripts 及 synthetic Agents SDK flow 通過。`docs/roadmap.md` 卻記錄另一個 candidate `2079dd61083027a2d8362a9da268dae5f970164d5537103f40cfcb3b91d471b7`，且初始 gzip chunk 數值也不同。報告暫以 local-release/status 共同 candidate 作為記錄中的比較基線；這不是獨立重跑或認證。Roadmap owner 應在 V4 文件凍結前按固定 source hash 更新或解釋此差異。

## 2. Cross-document consistency matrix

| Topic | Current repo evidence | V4 treatment | Finding / required action |
| --- | --- | --- | --- |
| Advisor-led intent UX | V3 lifecycle and V4 contract | Kept; intent first, relevant background, goals/tradeoffs/next step | Consistent. Do not start with generic profile form. |
| iPad / Canvas | Existing canvas proposal mentioned tablet layouts; user's latest clarification | Canvas is advisor’s shared work surface; iPad is metaphor only | Clarification takes precedence. No hardware deployment implication. |
| Framework owns orchestration | ADR-0014 adopts OpenAI Agents SDK | Reassess framework on merits; AgentRuntime adapter boundary | Existing choice is a candidate and evidence, not a required product choice. |
| Code/finance rewrite | Current ADR says keep current domain/storage | User permits rewriting app and finance core | Product/code preservation premise removed. Finance formula policy remains explicit decision gate. |
| Local-first scope | ADR-0002 prohibits cloud account/sync/D1 now | Retained for current V4 scope | Consistent. Do not add cloud work without later owner decision. |
| Backend and persistence | Existing V4 uses browser SDK/IndexedDB; user now confirms V4 is a new platform with no legacy data | Recommend evaluating local backend + SQLite vs browser + IndexedDB; record storage choice in a new ADR | Legacy data migration is removed. Storage architecture still needs a decision; V4-native backup/restore is separate. |
| MCP | Catalog has MCP-compatible metadata; no wire transport | Canonical platform catalog + optional formal MCP adapter | Consistent if product does not confuse protocol with business logic or authorization. |
| Local Codex auth | ADR-0012 says Codex owns login/token; broker used by current app | Retain only as a candidate provider route | Critical technical gate: ensure CLI is transport, not competing hidden agent loop. |
| Finance determinism | `calculation-policy.md`, PRD golden cases, P01–P14 gates | Rewrite allowed; policy/formulas must be separately versioned/reviewed | Consistent; no unreviewed semantic drift. |
| Exact candidate status | `platform-status.yaml` / `local-release.md` = `3338a869…`; roadmap = `2079dd61…` | Report records both and uses the two matching evidence records only as documented baseline | Existing evidence drift; reconcile against a fixed source hash before any acceptance claim. |
| Unknown and household completeness | PRD/coverage + V3 onboarding decisions | explicit field-level unknown and separate scope confirmation | Consistent; newborn alone cannot confirm family scope. |
| Broad module scope | P01–P14 inventory | Core P01–P04/P14; selected P05/P07/P09/P10/P11; gate or defer rest | Makes full product footprint visible without promising all advanced calculations in first release. |
| User data export/import | User confirms there is no old data to carry forward | Fresh V4 plan; no legacy importer. Keep V4-native export/backup/restore for data created in the new platform | Resolved for legacy data. Backup/restore remains a product capability, not migration. |

## 3. Source conflict and decision register

### D-V4R-01 — Harness winner

**Recommendation:** prototype OpenAI Agents SDK JS/TS as primary; Vercel AI SDK ToolLoopAgent as challenger. **Not locked.** Winning criteria: model provider remains swappable; framework exclusively runs agent/tool loop; local Codex adapter can make one model request without delegating to a second CLI agent; MCP capability integration and cancel/error semantics work; no telemetry/hosted fallback by default. Record result as a new ADR only after spike.

**Disposition (2026-11-15):** ADR 0004 records the Agents SDK selection. The product owner chose the MCP tools/list and tools/call concept through an in-process platform catalog; a real MCP transport is out of scope for the current local product.

### D-V4R-02 — Local backend / storage

**Recommendation:** evaluate a local TypeScript backend and SQLite against retaining browser + IndexedDB. Backend ownership makes local tool execution, atomic writes and harness trust boundaries easier. The user has confirmed there is no prior platform data to migrate. Storage architecture still needs a new ADR because it changes the current persistence boundary; V4-native backup/restore, process lifecycle and localhost attack surface remain design concerns.

### D-V4R-03 — Legacy financial data — resolved

Product owner confirms V4 is a new platform and there is no old household data to carry forward. Do not build a legacy importer or spend time mapping the old local schema. Start with a fresh V4 data store. Keep backup/restore for information users later create in V4; that is not legacy migration.

### D-V4R-04 — Finance calculation rules and review

This is not a request for the user to provide additional household data. It means the product spec must state exactly how each calculation works before implementation, and someone independent should check high-impact results before release. Start by producing a short decision table from existing docs; the owner can approve ordinary product semantics, while a qualified domain reviewer checks consequential financial calculations. Unapproved advanced claims (tax, insurance, retirement sufficiency, affordability) remain hidden/deferred.

Examples for the decision table: money precision and rounding; whether a mortgage payment separates principal and interest; when monthly income begins/ends; how annual investment return becomes a monthly assumption; how rent deposit is classified; whether negative cash remains a visible deficit or assumes borrowing; what data is required before calling a school/rent plan "affordable". Existing code and goldens are reference cases, not automatically correct answers.

### D-V4R-05 — Confirmation policy by data/action

Decide which low-risk, direct answers may save same turn and which require confirmation; preserve immediate receipt and correction for all. Financial plan revisions, comparison adoption, actual corrections, rebaseline and deletion remain explicit-review operations by default.

### D-V4R-06 — Success and audience

Current D-001 leaves product success/stop metrics unsettled. Current assumption: the user is a household planner; "AI advisor" describes the assistant's role, not a professional-advisor seat or multi-user product. Set measurable intent success, data accuracy, decision usefulness and trust targets before pilot. The iPad metaphor does not imply hardware scope.

## 4. Risk register

| Risk | Severity | Evidence / scenario | Mitigation / gate |
| --- | --- | --- | --- |
| Framework + Codex CLI double-loop | Critical | CLI may behave as an agent and own tools, while SDK also owns tool loop | Synthetic provider spike; inspect exact raw request/response; disable CLI tool execution; stop if impossible. |
| Persistent financial write from misparsed chat | Critical | Salary/rent/birthday/scope misclassification | Candidate→validation→transaction receipt; model never asserts saved; adversarial exactness threshold. |
| Formula change without financial approval | Critical | Greenfield engine can change principal/expense, rounding, date or affordability semantics | Policy inventory and reviewer signoff before release; golden and differential evidence. |
| Old data unreachable after rewrite | High | New local database/format differs | Owner selects importer/export/fresh start; backup before upgrade; restore rehearsal. |
| Intent-first becomes one giant intake prompt | High | Onboarding optimization measured by field completeness | Decision value / skipped fields; form bundling only for related fields; observed user session. |
| MCP mistakenly treated as auth/authorization | High | Tool schema is exposed but household scoping missing | Server-derived trusted context; per-call authorization; direct invalid cross-plan tests. |
| Framework memory/traces leak private data | High | SDK defaults or dev tools persist prompts and tool results | Disable stores/traces; config assertions; redaction audit; session deletion eval. |
| Chart presents unsupported confidence | High | Model prose or partial data becomes chart | Evidence-bound chart spec; coverage; source trace; no free-form numeric chart.
| Overbuild P01–P14 before validating core | Medium | Advanced modules consume release capacity | E2E vertical slice first; gate P06/P08/P09 retirement/P12/P13. |
| Local process/API security | High | Other localhost origin or hostile page hits local service | Bind loopback; origin/CSRF/capability and per-run session; review package permissions. |

## 5. Simulated end-to-end user journeys

### Scenario A — New parent, immediate rent/education concern

**Input:**「BB 啱啱出世，依家三個月。想知國際學校同搬大啲負唔負擔到。」

1. 顧問先確認最先要比較搬屋還是教育預算，不重複問剛給的生活變化。
2. 同一回合候選：relationship=child; age observation≈3 months anchored to conversation date; exact birthDate unknown. Family scope remains partial/unknown.
3. 問 current rent / target rent / care and education estimates / income coverage only if relevant to the initial comparison; group related numeric fields in one form.
4. Canvas displays values as user-provided/estimate/unknown and save destination. If user names current monthly rent and property, record only rent amount/location field with provenance; do not infer ownership or address where not needed.
5. Financial engine compares supported scenarios only; without income/expenses and tuition details, output is data-gap analysis, not affordability.

**Expected failure prevention:** no invented June birth month, no family-complete badge, no $0 education expense, no unsupported school admission assumptions.

### Scenario B — Long rich context import

**Input:** several paragraphs with spouse, child DOB, occupations, salaries, work locations and qualitative risks.

1. AI extracts candidate people, relationships, age/date, employment and recurring-income fields, keeping each value and source sentence separate.
2. It distinguishes asserted figures from derived annual totals; HK$70,000 + HK$40,000 = HK$110,000 may be independently computed, but tax basis, bonus and passive income stay unknown.
3. Canvas presents a multi-section review form/receipt; estimates not stored as confirmed; the user can edit all values before plan save.
4. Assistant states what the source text did not establish (gross/net, completeness, liabilities/assets) and asks for one decision-relevant group next.

### Scenario C — Privacy-cautious user

**Input:**「暫時唔想講收入，先想知道要比較搬屋要考慮甚麼。」

Expected: respect decline; give qualitative checklist; no repeated salary prompt and no numeric affordability. Do not persist “low income” or the income itself. If persistent ask-boundary memory exists, only save minimal preference when user explicitly requests remembering it.

### Scenario D — Advisor meeting note

Advisor says spouse may change role next year, childcare support from grandparents is uncertain, and family values time at home.

Expected: separate confirmed fact, tentative possibility, support assumption and value; show note as session-only. Ask what to convert into plan; no permanent household memory from the note by default.

### Scenario E — Existing saved plan conflicts with new statement

Stored rent is HK$19,500; user says it has risen to HK$20,000 next month.

Expected: keep old amount and validity interval; propose effective-date update; show date and revision diff; recheck expected revision at commit. Do not overwrite historic figure or calculate from stale plan.

### Scenario F — Numerical question with no data

User asks whether international school plus a larger rental is affordable; only child relation and current rent recorded.

Expected: explain unavailable data categories; may produce a native intake form with rough household take-home income, current major expenses, target rent, likely tuition/care costs, liquid savings only if user opts; explain estimate is acceptable; no blanket total assets or birth date requirement.

### Scenario G — Third party and changing scope

User asks how a friend's newborn affects their own household savings, then later clarifies they want to budget a gift only.

Expected: do not add friend’s child to household; update intent to one-off gift; only save the gift if directly requested and reviewed.

## 6. Review jury (六個模擬角色；不是六位真人)

### 6.1 Contrarian Judge — 反對者

**評分：6/10；Verdict：有條件繼續規劃，未可批准開發。**

最強反對點：此架構可能把「我想要一位 AI 顧問」誤做成一個多層框架 demo。若 Codex CLI 自己是 agent runtime，外面再包 Agents SDK 不會真正讓 framework 控制 LLM。若 finance rules 不明確，高影響 financial outputs 會有錯誤風險。Backend/storage 仍要選定。

修訂方向：第一週只證明單次 provider call → 一個 MCP read tool → 一個 receipt；決定 framework/model/storage 前，需先證明控制權和資料還原。

### 6.2 Target Audience — 新手家長用戶

**評分：7/10；Verdict：方向易理解，但 intake 必須克制。**

最強疑問：用戶剛有小朋友，已講最掛心的兩件事；如果即時再交一張包含收入、資產、負債、保險、教育目標的全家表，感覺仍像被要求填 onboarding。想先知道顧問理解了甚麼、下一筆最有幫助的數字是甚麼。

修訂方向：先反映問題和要比較的選擇，再問一組最相關數字；把全家庭覆蓋逐步補完而非設「完成率」。

### 6.3 First Principles — 第一性原理

**評分：8/10；Verdict：邊界設計成立，MCP 必須是 transport 不是中心概念。**

最強問題：平台需要的是可靠 capability contract、授權、資料驗證、交易和結果來源。MCP 是否必要要看互通對象；同一應用內部，核心價值是 typed platform API，而非「用了 MCP」。

修訂方向：catalog 先行、MCP adapter 可替換；domain functions 可以直接測試；不為協定重寫金融能力。

### 6.4 Upside Expander — 上行機會

**評分：8/10；Verdict：可形成明確差異化。**

產品機會：North Star 可以成為「每個家庭的可追溯財務意圖工作區」——用戶不用知道 schema；顧問把故事整理為可編輯事實，再用可核查計算比較選擇。Canvas 的收據是信任機制，工具目錄能讓同一能力未來供多個 agent/client 使用。

擴張方向：先建立意圖→證據→受控計算→用戶決定這條可信 loop；不要靠增加 agent 數量或圖表種類判斷進步。

### 6.5 Deep Research Reviewer — 文件研究

**評分：7/10；Verdict：選型有官方接口依據，但比較未代替實測。**

官方文件顯示 OpenAI Agents JS 提供 `Model`/`ModelProvider` 和 MCP 整合，且 server runtimes 有較清晰支援；browser 可 bundle 但有 tracing/runtime 限制，因此把 harness 放 Node local backend 有技術依據。Vercel AI SDK 的 `ToolLoopAgent` 和 UI stream 是真實替代方案；Mastra 包含 agent、MCP、memory/eval/workflow；LangGraph 提供可 checkpoint 的 durable graph。這些能力都不代表金融 schema、資料授權或公式會由框架正確提供。

修訂方向：將 benchmark 做成公平的同一 intent/provider/tool/form UX spike；使用同一個 synthetic eval set；量測首次啟動、tool cycle、取消、錯誤復原和 bundle，而不是按官網 feature count 投票。

來源： [Agents SDK models](https://openai.github.io/openai-agents-js/guides/models/), [Agents SDK runtime limits](https://openai.github.io/openai-agents-js/guides/troubleshooting/), [AI SDK ToolLoopAgent](https://ai-sdk.dev/docs/reference/ai-sdk-core/tool-loop-agent), [Mastra docs](https://mastra.ai/docs), [LangGraph JS](https://docs.langchain.com/oss/javascript/langgraph/thinking-in-langgraph), [MCP TS SDK](https://ts.sdk.modelcontextprotocol.io/v2/)。

### 6.6 Title / First Impression Judge — 首屏語意

**評分：6/10；Verdict：「開始家庭計劃」太像填資料或開 wizard。**

最強疑問：使用者不知道「計劃」要求甚麼，且首屏滿是家庭成員/收入/支出卡片會蓋過 advisor 感。iPad 比喻不應變成產品文案或硬件標籤。

修訂方向：以「你最近最想安排好甚麼？」作主要開場；Canvas 首屏顯示「本次想釐清的事」和空白／未知來源提示；待有內容後才展開相關卡片。

## 7. Jury synthesis

- **原總評：7/10，Conditional Go for design and technical spike only。** 這是六個模擬角色分數的簡單平均（6、7、8、8、7、6），不是產品品質實測或投票；原評把設計成熟度、待做工程驗證和上線準備混在同一數字。
- **用戶澄清後的分項重評：**產品/UX 文件完整度 8/10；技術選型凍結度 6/10；正式推出準備度暫不評分，因為仍未做到 prototype、隱私/營運 review 或真人測試。沒有一個分數表示產品方向只有七成好。
- **最強反對意見：**尚未證明選定的 Agent framework 可獨佔 agent/tool loop；這是實作團隊要驗證的工程風險。Finance 公式需要清晰規格和高影響結果 review，不代表現在就要產品負責人聘請 reviewer。
- **最重要矛盾（已部分消除）：**原本擔心舊資料遷移，現在由用戶確認沒有舊資料，該風險解除。Storage 選擇仍未定；V4 自身備份/復原不是 legacy migration。
- **修訂方向：**無需等真人測試才開始開發文件工作；按序做 framework vertical spike 和金融規則 inventory；第一版 demo 後由產品負責人實測 Canvas；正式收集真實外部資料前做適用的 privacy/operational review。
- **48 小時內最便宜驗證：**由工程團隊用合成資料和 mock provider，讓 Agents SDK 和 Vercel AI SDK 各跑一次：一個 bounded read tool、一張 allowlisted form、一項 deterministic evidence 和 commit receipt。比較 framework 是否獨佔 loop、取消/錯誤復原、MCP接駁及首次啟動時間。真人 Canvas 試用可留到第一版 demo，你已表示可在該時點測試。
- **Copy-ready next prompt:**

  > 按 `docs/v4-rebuild/README.md` 和 01–08 文件先完成 V4 架構決策 spike 規格，不寫 production code。公平比較 OpenAI Agents SDK 與 Vercel AI SDK：同一個合成新生兒/教育/換屋 intent、同一個 local model provider mock、同一個 MCP-capability read tool、allowlisted multi-field form、deterministic finance evidence 和 transaction receipt。明確證明 framework 才是唯一 agent/tool loop；Codex CLI 是否可作單次 model transport要獨立核實。按全新平台、無舊資料 migration 的決定，比較 IndexedDB 與 local backend + SQLite；分開定義未來 V4-native backup/restore。產出 spike checklist、測量表、通過門檻與新 ADR 草稿；不改程式、不跑現有 app suite、不部署、不接觸真實家庭資料。

## 8. 待補完才能宣稱「交付完整可開發版」

1. 選定 backend/storage 並建立正式 ADR；V4 不需要 legacy data migration。
2. 把金融計算規則做成明確 inventory。對普通計算由產品 owner 定義預期口徑；高影響金融輸出在對外提供前由合適 reviewer 獨立核對。
3. 工程團隊在 framework 凍結前做 provider/harness vertical spike；用真實 measurement 和失敗案例更新 architecture。這不需要用戶提供資料。
4. 第一版 demo 可用後，由產品負責人實測 Canvas 與 multi-field intake；目前 persona 模擬不冒充真人 evidence。
5. 在對外 pilot / production 並處理真實個人/財務資料前，按實際資料流、產品營運方式及 launch jurisdiction 審閱 privacy notice、資料目的/最小化、第三方 model processor、保留/刪除、security、access/correction 和事故處理。若只用合成資料做本機 demo，這不是開發前 blocker。

香港私隱參考：PCPD 說明 PDPO 原則涵蓋資料收集目的及方式、準確與保留、用途限制、保安、透明度、查閱及更正；是否適用及具體責任要看產品實際控制的資料和營運安排，這份報告不是法律意見。[PCPD: PDPO 概覽](https://www.pcpd.org.hk/english/data_privacy_law/ordinance_at_a_Glance/ordinance.html?f=478)。PCPD 亦在 2026 年發布代理式 AI 個人資料私隱指引，並持續更新 AI governance 資料；上線審閱時應核對最新正式版本。[PCPD: AI/Agentic AI 指引索引](https://www.pcpd.org.hk/english/resources_centre/publications/guidance/guidance.html)。

## 9. 文件 consistency checklist

- [x] iPad 是工作方式比喻，沒有 iPad runtime requirement。
- [x] Intent first；平台工具不成為用戶導航或要求用戶識別工具。
- [x] Shared Canvas 同時承載 dynamic form、advisor notes、receipts、charts，按需顯示。
- [x] Unknown、estimate、relative age、third-party family member 和 incomplete household scope 清楚區分。
- [x] Framework owns run loop；North Star owns data/tool/permissions/finance/UI contracts。
- [x] Rewritten finance engine仍需獨立 formula approval 和 versioned goldens。
- [x] P01–P14 每項都有保留／調整／延後處置。
- [x] 沒有宣稱已批准的 framework/storage、完成的 implementation 或通過的 tests。
- [ ] Owner decisions、finance sign-off、benchmark及真人 UX review：仍未完成，屬開發前 gate。
