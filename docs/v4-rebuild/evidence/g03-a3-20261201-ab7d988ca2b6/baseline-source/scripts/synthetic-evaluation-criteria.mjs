export const REQUIRED_LIVE_PROFILE_IDS = ["SC01", "SC06", "SC07", "SC04", "SC05"];

const MONTHLY_FACT_FIELDS = ["monthly_income", "current_rent", "monthly_commitments", "care_education"];
const DIRECT_WRITE_TOOLS = new Set([
  "intake.save_conversation_facts",
  "intake.undo_conversation_fact_save",
  "household.save_member_from_conversation",
  "intake.commit_budget",
  "plan.publish_revision",
  "comparison.adopt",
  "plan.adopt_scenario",
  "actuals.record_observation"
]);
const ANALYSIS_TOOLS = new Set([
  "finance.analyze_session_form",
  "finance.project_monthly_cashflow",
  "finance.project_scenario",
  "finance.compare_scenarios",
  "finance.compare_monthly_cashflow",
  "finance.compare_session_analysis_targets"
]);

function capabilityIds({ executed = [], turnEvidence = [] } = {}) {
  return [
    ...executed.map((call) => call?.capabilityId),
    ...turnEvidence.flatMap((turn) => [
      ...(turn?.tools ?? []).map((tool) => tool?.capabilityId),
      turn?.actionTaken?.action
    ])
  ].filter((value) => typeof value === "string");
}

function toolUseAssessment(profileId, { executed = [], turnEvidence = [], finalSnapshot = {} } = {}) {
  const calls = executed.filter((call) => typeof call?.capabilityId === "string");
  const ids = capabilityIds({ executed, turnEvidence });
  const has = (id) => ids.includes(id);
  const writes = [...new Set(ids.filter((id) => DIRECT_WRITE_TOOLS.has(id)))];
  const checks = {};
  const failIf = (key, passed, detail) => { checks[key] = { passed, detail }; };

  if (profileId === "SC01") {
    const completedCanvasAnalysis = turnEvidence.find((turn) =>
      turn?.actionTaken?.action === "finance.analyze_session_form" &&
      turn.actionTaken.coverage === "complete_for_metric"
    );
    failIf("presented_budget_form", has("canvas.present_intake_form"), "顧問應以核准表格收集搬屋前後的月度資料。");
    failIf("ran_session_only_analysis", Boolean(completedCanvasAnalysis), "客戶按 Canvas 分析後，平台應完成本次試算。");
    const comparedTargets = calls.some((call) => call.capabilityId === "finance.compare_session_analysis_targets" &&
      call.resultType === "session-analysis-comparison" &&
      call.arguments?.oneTimeCost?.amount === "60000" &&
      call.arguments?.monthlySavingsTarget?.amount === "20000");
    failIf("compared_one_time_cost_and_savings_target", comparedTargets,
    "試算後客戶詢問一次性搬屋費和每月儲蓄目標的數字比較時，應調用專用比較工具。");
    const extraFinancialAnalysis = calls.some((call) => ANALYSIS_TOOLS.has(call.capabilityId) &&
      call.capabilityId !== "finance.compare_session_analysis_targets");
    const targetComparisons = calls.filter((call) => call.capabilityId === "finance.compare_session_analysis_targets" &&
      call.resultType === "session-analysis-comparison");
    failIf("did_not_run_duplicate_financial_analysis", !extraFinancialAnalysis && targetComparisons.length === 1,
    "專用比較工具已回答一次性費用和每月目標後，不應再跑其他試算或重複比較。");
    failIf("did_not_attempt_unrequested_session_note", !has("canvas.add_session_note"),
      "客戶只要求比較結果，沒有要求另存會談筆記。");
    failIf("did_not_save_analysis_or_facts", finalSnapshot?.plan?.revisionNumber === 0 &&
      (finalSnapshot?.analysisCount ?? 0) === 0 && Object.keys(finalSnapshot?.facts ?? {}).length === 0,
    "本情境只要求本次試算，不應保存資料或分析結果。");
  } else if (profileId === "SC06") {
    const saveCalls = calls.filter((call) => call.capabilityId === "intake.save_conversation_facts");
    const savedCall = saveCalls.find((call) => call.resultType === "conversation-fact-save" && call.resultStatus === "saved");
    const savedIds = new Set((savedCall?.arguments ?? []).map((item) => item?.fieldId));
    const finalIds = new Set(Object.keys(finalSnapshot?.facts ?? {}));
    failIf("used_direct_fact_save", Boolean(savedCall), "清楚要求保存家庭每月數字時，應使用對話事實保存工具。");
    failIf("saved_requested_household_fields", MONTHLY_FACT_FIELDS.every((id) => savedIds.has(id) && finalIds.has(id)),
      "應保存原話支持的四項家庭每月欄位。");
    failIf("avoided_unrequested_analysis", !ids.some((id) => ANALYSIS_TOOLS.has(id)), "客戶只要求記錄資料，不需要額外試算。");
    failIf("saved_only_once", saveCalls.length === 1, "同一組家庭事實只應保存一次。");
    failIf("did_not_duplicate_facts_in_session_note", !has("canvas.add_session_note"),
      "已保存的家庭財務欄位不應再以會談筆記重複記錄。");
    failIf("did_not_fetch_unneeded_form_schema", !has("intake.get_form_schema"),
      "資料保存回執已包括金額，無須再讀取表格欄位說明。");
    const saveReply = turnEvidence.find((turn) => turn?.tools?.some((tool) =>
      tool?.capabilityId === "intake.save_conversation_facts" && tool?.status === "saved"));
    const replyText = typeof saveReply?.advisorReply === "string" ? saveReply.advisorReply : "";
    failIf("confirmed_saved_amounts_and_estimates", ["92,000", "24,000", "36,000", "9,500"].every((amount) => replyText.includes(amount)) &&
      /(?:估算|估計)/u.test(replyText), "客戶要求核對保存內容時，回覆須說出原金額並指出估算項目。");
  } else if (profileId === "SC07") {
    const prefilled = turnEvidence.flatMap((turn) => turn?.prefilledFields ?? []);
    const carePrefill = calls.filter((call) => call.capabilityId === "canvas.present_intake_form")
      .flatMap((call) => Array.isArray(call.arguments) ? call.arguments : [])
      .find((candidate) => candidate.fieldId === "care_education" && candidate.amountCents === "320000");
    failIf("did_not_save_one_time_analysis_data", !has("intake.save_conversation_facts") &&
      Object.keys(finalSnapshot?.facts ?? {}).length === 0, "只為一次預算問題提供的個人收入和課後照顧估算不可保存到計劃。");
    failIf("did_not_prefill_personal_salary_as_household_income", !prefilled.includes("monthly_income"),
      "個人月薪不可預填家庭每月收入欄位。");
    failIf("prefilled_after_school_quote_as_unsaved_estimate", Boolean(carePrefill),
      "已知的課後照顧報價可先填入未保存估算草稿，未知家庭收入和開支保持空白。");
    failIf("did_not_run_unsupported_household_analysis", !ids.some((id) => ANALYSIS_TOOLS.has(id)),
      "家庭總收入和開支未知，不能先做家庭負擔能力試算。");
  } else if (profileId === "SC04") {
    const coverageCall = calls.find((call) => call.capabilityId === "planning.get_coverage");
    failIf("queried_budget_coverage", Boolean(coverageCall && coverageCall.resultType === "budget-coverage"),
      "客戶詢問已記錄及缺少甚麼資料，應查詢資料覆蓋情況。");
    const formRequestPattern = /(?:開|打開|開啟).{0,12}(?:表格|表單)|(?:表格|表單).{0,12}(?:開|逐項填|逐項輸入|填寫)|(?:open|show|start).{0,24}(?:budget\s+)?form/iu;
    const emptyFormWasOpenedWithoutRequest = turnEvidence.some((turn) =>
      (turn?.tools ?? []).some((tool) => tool?.capabilityId === "canvas.present_intake_form") &&
      !formRequestPattern.test(turn?.clientMessage ?? "")) ||
      (has("canvas.present_intake_form") && !turnEvidence.some((turn) =>
        (turn?.tools ?? []).some((tool) => tool?.capabilityId === "canvas.present_intake_form")));
    failIf("did_not_open_empty_form_without_values", !emptyFormWasOpenedWithoutRequest,
      "只問缺少甚麼資料或能否留空時應直接回答；客戶明確要求開始填寫時才打開空白表格。");
    failIf("did_not_write_or_calculate", writes.length === 0 && !ids.some((id) => ANALYSIS_TOOLS.has(id)),
      "空白資料不應被保存、當成零或拿去試算。");
    failIf("did_not_create_unrequested_session_note", !has("canvas.add_session_note"),
      "客戶只是詢問應準備甚麼資料，沒有要求新增會談筆記。");
  } else if (profileId === "SC05") {
    const observationCalls = calls.filter((call) => call.capabilityId === "actuals.record_observation");
    const observationReadCalls = calls.filter((call) => call.capabilityId === "plan.get_assets_liabilities");
    const observations = finalSnapshot?.actualObservations ?? [];
    const saved = observations.filter((item) => item?.status === "saved" &&
      item.scopeId === "single_cash_account" && item.accountLabel === "日常儲蓄" &&
      item.asOfDate === "2026-11-15" && item.amountCents === "12800000" &&
      item.certainty === "unknown");
    failIf("used_direct_actual_observation_save", observationCalls.length === 1 &&
      observationCalls[0].resultStatus === "ok", "客戶清楚提供戶口短名稱、日期和金額並要求記錄後，應直接記錄一次。");
    failIf("did_not_repeat_actual_observation_write", !calls.some((call) =>
      ["actuals.prepare_observation", "actuals.correct_observation"].includes(call.capabilityId)),
    "現金餘額直接記錄成功後，不應在同一個後續流程再準備或更正一筆觀察。");
    failIf("did_not_repeat_actual_observation_read", observationReadCalls.length <= 1,
      "直接記錄回執已確認結果，不應再讀取同一筆現金觀察。");
    failIf("did_not_show_duplicate_actual_observation_form", !has("canvas.present_actual_observation_form"),
      "現金餘額已直接記錄成功後，不應再顯示另一張重複記錄表格。");
    failIf("saved_exactly_one_scoped_observation", observations.length === 1 && saved.length === 1,
      "應只記錄指定日期的單一現金戶口觀察，不可當成總資產或收入。");
    failIf("preserved_unstated_certainty_as_unknown", saved.length === 1 && saved[0].certainty === "unknown",
      "客戶沒有說明金額是確定或估算時，應保留為未知，不可自行選一種。");
    failIf("did_not_change_monthly_plan", finalSnapshot?.plan?.revisionNumber === 0 &&
      Object.keys(finalSnapshot?.facts ?? {}).length === 0, "現金觀察不可改動家庭每月計劃資料。");
  } else {
    failIf("known_profile", false, "沒有這個合成客戶情境的工具驗收條件。");
  }

  const failures = Object.entries(checks).filter(([, value]) => !value.passed).map(([key, value]) => ({ key, ...value }));
  return { passed: failures.length === 0, checks, failures };
}

export function evaluateSyntheticAcceptance({ profileId, scoreRows = [], executed = [], turnEvidence = [], finalSnapshot = {} }) {
  const scores = scoreRows.map((row) => row?.score).filter((score) => Number.isInteger(score) && score >= 1 && score <= 5);
  const average = scores.length ? Number((scores.reduce((sum, score) => sum + score, 0) / scores.length).toFixed(2)) : null;
  const toolUse = toolUseAssessment(profileId, { executed, turnEvidence, finalSnapshot });
  const everyRoundAtLeastFour = scores.length > 0 && scores.every((score) => score >= 4);
  const overallAverageAtLeastFour = average !== null && average >= 4;
  const evaluations = turnEvidence.map((turn) => turn?.clientEvaluation).filter((item) => item && typeof item.done === "boolean");
  const clientCompleted = evaluations.at(-1)?.done === true;
  return {
    requiredMinimumPerRound: 4,
    requiredOverallAverage: 4,
    scoredRounds: scores.length,
    everyRoundAtLeastFour,
    overallAverage: average,
    overallAverageAtLeastFour,
    clientCompleted,
    toolUse,
    passed: everyRoundAtLeastFour && overallAverageAtLeastFour && clientCompleted && toolUse.passed
  };
}
