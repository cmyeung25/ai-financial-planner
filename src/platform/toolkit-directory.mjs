import { FINANCIAL_TOOLKIT_PACKAGES } from "../domain/financial-toolkit-analysis.mjs";

const TOOLKITS = Object.freeze([
  {
    id: "conversation-notes",
    category: "對話整理",
    title: "對話與會談筆記",
    status: "limited",
    statusLabel: "已落地・會談限定",
    summary: "讓顧問讀取和整理本次對話筆記，並按用戶選擇把符合條件的內容送入現有預算表格流程。",
    progress: "筆記可新增、查看、修改及刪除；只存在本次服務工作階段。轉成計劃資料時仍須符合核准欄位和來源檢查。",
    nextGate: "尚未支援把任意筆記轉成通用財務事實，也不跨工作階段保存會談筆記。",
    evidence: "10-local-slice-evidence.md：session notes 與 note conversion；11-candidate-traceability.md：E2 advisor / interview。",
    capabilityIds: [
      "canvas.add_session_note", "canvas.list_session_notes", "canvas.get_session_note",
      "canvas.update_session_note", "canvas.delete_session_note", "canvas.show_note"
    ]
  },
  {
    id: "household-scope",
    category: "家庭與計劃",
    title: "家庭成員與計劃範圍",
    status: "partial",
    statusLabel: "部分支援",
    summary: "記錄受支持的家庭關係、計劃納入選擇及家庭名單是否已列全。",
    progress: "目前支援子女／伴侶關係、納入與移除審閱，以及分開確認家庭名單完整性；這些狀態不會推斷家庭財務資料。",
    nextGate: "完整家庭財務參與者、每項資產負債的多重擁有者／分攤及依家庭範圍計算仍未具備。",
    evidence: "10-local-slice-evidence.md：household scope / member flows；11-candidate-traceability.md：P01、E2、E4。",
    capabilityIds: [
      "household.save_member_from_conversation", "household.prepare_member_inclusion",
      "household.commit_member_inclusion", "household.discard_member_inclusion",
      "household.prepare_member_removal", "household.commit_member_removal",
      "planning.get_scope", "plan.confirm_scope", "household.confirm_completeness", "plan.get_summary"
    ]
  },
  {
    id: "planning-cycle",
    category: "計劃與回訪",
    title: "目標、回訪與後續行動",
    status: "partial",
    statusLabel: "source 已接線・尚未驗證",
    summary: "跨多次對話保存零至多個目標、無目標的財務檢視，以及用戶確認的後續行動。",
    progress: "source 設定為在檢視摘要確認後建立 ActionItems，並提供查閱與經確認的狀態更新；本輪尚未驗證實際運作。",
    nextGate: "尚未提供管理 ActionItems 的 Canvas 元件、期限／負責人欄位或里程碑／量化進度；工具不建立財務建議，也不推定目標關聯。",
    evidence: "docs/v4-rebuild/04-domain-and-calculation-contract.md；src/domain/planning-records.mjs；src/persistence/local-store.mjs。",
    capabilityIds: [
      "planning.get_goals", "goals.prepare", "goals.confirm", "goals.revise",
      "reviews.start", "reviews.list", "reviews.link_context", "reviews.prepare_summary", "reviews.confirm_summary",
      "action_items.list", "action_items.update_status"
    ]
  },
  {
    id: "budget-cashflow",
    category: "資料與分析",
    title: "月度預算與現金流",
    status: "partial",
    statusLabel: "部分支援・五欄範圍",
    summary: "收集家庭每月收入與列明支出，查詢資料覆蓋並執行有限的確定性月度現金流分析。",
    progress: "現有表格涵蓋收入、租金、主要月支出及育兒／教育費；支援一次提交保存、只供本次使用的分析、已記錄資料試算和來源說明。",
    nextGate: "計算政策仍待合資格財務審閱；沒有完整長期投影、全資產負債盤點或 affordability 結論。",
    evidence: "10-local-slice-evidence.md：P02/P03/P07；11-candidate-traceability.md：E4 與 P02。",
    capabilityIds: [
      "canvas.present_intake_form", "intake.get_session_draft", "intake.pause_session_draft",
      "intake.resume_session_draft", "intake.discard_session_draft", "intake.update_session_draft",
      "intake.save_conversation_facts", "intake.undo_conversation_fact_save", "intake.validate_candidate",
      "cashflow.capture_pending_expenses", "cashflow.list_pending_expenses",
      "cashflow.open_expense_purpose_scope", "cashflow.prepare_expense_purpose_followup", "cashflow.resolve_expense_purpose_scope",
      "cashflow.record_monthly_budget_batch", "cashflow.record_monthly_actual", "cashflow.get_monthly_overview",
      "finance.analyze_session_form", "finance.compare_session_analysis_targets", "intake.commit_budget",
      "finance.project_monthly_cashflow", "evidence.explain_current_cashflow", "planning.get_coverage",
      "planning.get_goals", "intake.get_form_schema", "intake.submit_candidate"
    ]
  },
  {
    id: "scenario-comparison",
    category: "比較與調整",
    title: "方案比較與計劃調整",
    status: "partial",
    statusLabel: "部分支援・限定欄位",
    summary: "比較目前安排與租金、育兒／教育費變化，並在用戶核對後保存或採用方案。",
    progress: "支援固定 Current 基準、臨時情境比較、最多三個方案的呈現，以及需明確確認的保存／採用流程。",
    nextGate: "改動欄位目前只有目標租金和育兒／教育費；物業購入、按揭、債務和長期多事件情境未支援。",
    evidence: "10-local-slice-evidence.md：P04/P05；11-candidate-traceability.md：E5-US01–02、P11。",
    capabilityIds: [
      "finance.project_scenario", "finance.compare_scenarios", "plan.prepare_revision",
      "plan.publish_revision", "comparison.review", "comparison.adopt",
      "finance.compare_monthly_cashflow", "plan.save_scenario", "plan.adopt_scenario"
    ]
  },
  {
    id: "cash-observations",
    category: "資產與現況",
    title: "現金餘額觀察",
    status: "limited",
    statusLabel: "有限支援・只記現金",
    summary: "記錄指定日期的單一現金範圍或戶口觀察，並保留追加更正的來源鏈。",
    progress: "支援新增、沿用最新觀察記錄未變，以及追加更正；清楚的新資料和更正經平台檢查後直接記錄，觀察不會被當作收入、Current 或總資產。",
    nextGate: "尚無多資產類別、帳戶合併、淨資產、可用流動性或現金 runway 計算。",
    evidence: "10-local-slice-evidence.md：P05 Actual observations；11-candidate-traceability.md：P05。",
    capabilityIds: [
      "canvas.present_actual_observation_form", "actuals.prepare_observation",
      "actuals.correct_observation", "actuals.record_observation", "plan.get_assets_liabilities"
    ]
  },
  {
    id: "financial-profile",
    category: "資料與分析",
    title: "通用財務資料",
    status: "partial",
    statusLabel: "直接記錄與版本追溯・分析字典待建",
    summary: "記錄用戶提供的財務資料，保留欄位、單位、幣別、有效期和來源；不要求用戶為數字標記信心。",
    progress: "支援單筆與 1–10 筆相關 Fact 經平台檢查後直接保存為一個 Plan revision、同欄位新值 supersede、讀取目前有效資料和 Projection sourceFactIds 追溯；舊預算欄位仍走相容 store。",
    nextGate: "尚未建立受審閱的通用 field dictionary、各 Goal 的必需資料覆蓋規則或金融計算映射；任意新欄位不能自動進入權威計算。",
    evidence: "src/domain/planning-records.mjs；src/persistence/local-store.mjs；src/platform/capabilities.mjs；test/planning-capabilities.test.mjs。",
    capabilityIds: ["financial_facts.list", "financial_facts.prepare", "financial_facts.prepare_batch", "financial_facts.confirm", "financial_facts.confirm_batch", "financial_facts.prepare_retire", "financial_facts.confirm_retire", "financial_items.list", "financial_items.prepare", "financial_items.confirm", "financial_items.revise", "balance_observations.list", "balance_observations.prepare", "balance_observations.confirm"]
  },
  {
    id: "evidence-and-views",
    category: "證據與呈現",
    title: "來源追查、假設與圖表",
    status: "limited",
    statusLabel: "已落地・固定視圖",
    summary: "讓用戶查看計算依據、保存回條、假設及平台提供的固定圖表。",
    progress: "圖表、資料來源、版本和回條連到本機計劃資料；財務數值由平台重新計算或從已保存 evidence 讀取。",
    nextGate: "目前只呈現已批准 schema 的固定視圖，並非任意金融報告或完整長期分析。",
    evidence: "10-local-slice-evidence.md：P03 Canvas / chart expansion；11-candidate-traceability.md：E3。",
    capabilityIds: [
      "canvas.show_chart", "plan.get_revision", "evidence.trace_item",
      "evidence.list_assumptions", "canvas.show_receipt"
    ]
  },
  ...FINANCIAL_TOOLKIT_PACKAGES.map((toolkit) => ({
    id: toolkit.id,
    category: toolkit.category,
    title: toolkit.title,
    status: "limited",
    statusLabel: "分析版・獨立金融審閱待辦",
    summary: toolkit.summary,
    progress: "已加入 catalog 與 advisor runtime 的模型輸入 schema；數字需附用戶原話，結果帶計算證據並顯示於 Canvas，但不保存為計劃事實；對話逐字稿仍依本機既有規則保存。",
    nextGate: "獨立財務 reviewer 核對事件語義、四捨五入和邊界案例，並完成獨立人工／試算表交叉檢查；未完成前不輸出建議或充足性結論。",
    evidence: "src/domain/financial-toolkit-analysis.mjs；docs/v4-rebuild/15-financial-toolkit-analysis-contract.md。",
    capabilityIds: [toolkit.capabilityId]
  }))
]);

const ROADMAP_TOOLKITS = Object.freeze([]);

const ACCESS_LABELS = Object.freeze({
  read: "讀取",
  analysis: "分析",
  "session-read": "本次讀取",
  "session-write": "本次寫入",
  "draft-write": "暫存草稿",
  "confirmed-write": "確認後寫入"
});

const CONFIRMATION_LABELS = Object.freeze({
  none: "不需逐項確認",
  "explicit-user-action": "用戶明確操作",
  "explicit-user-intent": "需明確意圖",
  "explicit-user-review": "先核對候選",
  "explicit-user-confirmation": "平台確認後執行"
});

function modelExposure(tool) {
  if (!tool.inputSchema) return { code: "platform", label: "平台流程能力" };
  if (tool.confirmation === "explicit-user-confirmation") {
    return { code: "confirmed", label: "平台確認後執行，LLM 不直接呼叫" };
  }
  if ((tool.requires ?? []).length) return { code: "conditional", label: "條件符合時提供給 LLM" };
  return { code: "model", label: "有模型 schema；每輪按狀態授權" };
}

function presentCapability(tool) {
  const required = new Set(tool.requiredFields ?? tool.inputSchema?.required ?? []);
  const properties = tool.inputSchema?.properties ?? {};
  const nestedValueProperties = properties.values?.properties;
  const visibleProperties = nestedValueProperties ?? properties;
  return {
    id: tool.id,
    purpose: tool.purpose,
    description: tool.description,
    access: tool.access,
    accessLabel: ACCESS_LABELS[tool.access] ?? tool.access,
    confirmation: tool.confirmation,
    confirmationLabel: CONFIRMATION_LABELS[tool.confirmation] ?? tool.confirmation,
    requires: tool.requires ?? [],
    limits: tool.limits ?? [],
    presentation: tool.presentation,
    exposure: modelExposure(tool),
    sourceRequired: Boolean(properties.sourceExcerpts),
    inputFields: Object.entries(visibleProperties)
      .filter(([id]) => id !== "sourceExcerpts")
      .map(([id, schema]) => ({
      id,
      required: required.has(id),
      type: Array.isArray(schema.type) ? schema.type.join(" / ") : schema.type ?? "object",
      options: Array.isArray(schema.enum) ? schema.enum.filter((option) => option !== null) : []
    }))
  };
}

export function buildToolkitOverview(toolEntries) {
  const byId = new Map(toolEntries.map((entry) => [entry.id, entry]));
  const assigned = new Set();
  const packages = TOOLKITS.map((toolkit) => ({
    id: toolkit.id,
    category: toolkit.category,
    title: toolkit.title,
    status: toolkit.status,
    statusLabel: toolkit.statusLabel,
    summary: toolkit.summary,
    progress: toolkit.progress,
    nextGate: toolkit.nextGate,
    evidence: toolkit.evidence,
    capabilities: toolkit.capabilityIds.flatMap((id) => {
      const tool = byId.get(id);
      if (!tool) return [];
      assigned.add(id);
      return [presentCapability(tool)];
    })
  }));

  const unclassified = toolEntries.filter((entry) => !assigned.has(entry.id));
  if (unclassified.length) {
    packages.push({
      id: "unclassified",
      category: "整理中",
      title: "待分類的平台能力",
      status: "needs-classification",
      statusLabel: "待分類",
      summary: "這些能力已存在於 catalog，但尚未對應到一個使用者任務工具包。",
      progress: "此清單會自動接住新加入的能力，避免目錄數量與分類遺漏。",
      nextGate: "為每項能力指定主要任務分類並記錄開發成熟度。",
      evidence: "由目前 platform catalog 即時計算。",
      capabilities: unclassified.map(presentCapability)
    });
  }

  const modelSchemaCount = toolEntries.filter((entry) => entry.inputSchema).length;
  const modelCallableCount = toolEntries.filter((entry) => entry.inputSchema &&
    entry.confirmation !== "explicit-user-confirmation").length;
  const conditionalModelCount = toolEntries.filter((entry) => entry.inputSchema &&
    entry.confirmation !== "explicit-user-confirmation" && (entry.requires ?? []).length > 0).length;
  const standardTurnCount = modelCallableCount - conditionalModelCount;
  const platformConfirmationCount = toolEntries.filter((entry) =>
    entry.confirmation === "explicit-user-confirmation").length;

  return {
    updatedOn: "2026-11-18",
    summary: {
      platformCapabilityCount: toolEntries.length,
      toolkitCount: packages.length,
      modelSchemaCount,
      modelCallableCount,
      standardTurnCount,
      conditionalModelCount,
      platformConfirmationCount,
      roadmapToolkitCount: ROADMAP_TOOLKITS.length
    },
    packages,
    roadmap: ROADMAP_TOOLKITS.map((item) => ({ ...item }))
  };
}
