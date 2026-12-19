import { appendFile } from "node:fs/promises";
import path from "node:path";
import { measurePromptContext, phaseMessages } from "../src/advisor/local-model.mjs";

const INITIAL_ROWS = [
  { label: "租樓", sourceExcerpt: "租樓 HKD 27,400" },
  { label: "家用", sourceExcerpt: "家用 HKD 8,260" },
  { label: "交通", sourceExcerpt: "交通 HKD 3,180" }
];
const INITIAL_QUESTION = "你列出的每項每月支出，分別是預算還是已發生的實際開支？";
const TOOL_ID_BY_SDK_NAME = new Map([
  "cashflow.capture_pending_expenses",
  "cashflow.list_pending_expenses",
  "cashflow.open_expense_purpose_scope",
  "cashflow.prepare_expense_purpose_followup",
  "cashflow.resolve_expense_purpose_scope"
].map((id) => [id.replaceAll(".", "_"), id]));

function latestResult(results, capabilityId) {
  return results.findLast((item) => item.capabilityId === capabilityId)?.result ?? null;
}

function tool(name, argumentsValue) {
  return { type: "tool_call", name, arguments: argumentsValue };
}

function failureResult(results) {
  return results.findLast((item) => item.result?.type === "capability-error")?.result ?? null;
}

function expenseCategory(label) {
  if (label === "租樓") return "housing";
  if (label === "家用") return "household";
  if (label === "交通") return "transport";
  return "other";
}

export async function createScriptedAdvisorModel({ dataDirectory }) {
  const scenario = process.env.NORTHSTAR_TEST_ADVISOR_SCENARIO ?? "all-budget";
  const traceFilename = process.env.NORTHSTAR_TEST_ADVISOR_TRACE_FILENAME ?? "g03-s2-scripted-model-observations.jsonl";
  const tracePath = path.join(dataDirectory, path.basename(traceFilename));
  await appendFile(tracePath, JSON.stringify({
    type: "adapter-started",
    scenario,
    expensePurposeScopeFlag: process.env.NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2 ?? null
  }) + "\n", "utf8");
  let modelCallCount = 0;
  let firstPreparedScope = null;
  const orderedScenarioScopes = [];
  return {
    providerMode: "synthetic-scripted-test",
    modelId: "scripted-expense-purpose-fixture",
    reasoningEffort: "low",
    async complete(request) {
      modelCallCount += 1;
      const { phase, text, toolResults: frameworkToolResults = [], history = [], tools = [] } = request;
      const toolResults = frameworkToolResults.map((item) => ({
        capabilityId: TOOL_ID_BY_SDK_NAME.get(item.name) ?? item.name,
        status: item.value?.status ?? "ok",
        result: item.value?.result ?? item.result ?? null
      }));
      const observedScopeRows = latestResult(toolResults, "cashflow.list_pending_expenses");
      const promptMessages = phaseMessages({ phase, text, toolResult: request.toolResult, toolResults: frameworkToolResults,
        history, planMemory: request.planMemory, currentForm: request.currentForm, toolDirectory: request.toolDirectory,
        recentSessionAnalysis: request.recentSessionAnalysis, workflowStage: request.workflowStage,
        recoveryInstruction: request.recoveryInstruction });
      const promptMetrics = measurePromptContext({ messages: promptMessages, tools, toolDirectory: request.toolDirectory,
        requestBody: { model: "scripted-expense-purpose-fixture", messages: promptMessages, tools } });
      request.onPromptMetrics?.(promptMetrics);
      await appendFile(tracePath, JSON.stringify({
        type: "model-call",
        modelCallCount, phase, scenario, userText: text,
        historyMessageCount: history.length,
        visibleTools: tools.map((item) => item.function?.name ?? item.name),
        toolDirectoryEntryCount: Array.isArray(request.toolDirectory) ? request.toolDirectory.length : 0,
        promptMetrics,
        latestStoreScopes: observedScopeRows?.scopes?.map((scope) => ({
          scopeId: scope.scopeId,
          status: scope.status,
          openingMessageId: scope.openingMessageId,
          questionMessageIds: scope.questionMessageIds,
          captureRefs: scope.captureRefs.map(({ captureId, expectedVersion, status }) => ({ captureId, expectedVersion, status }))
        })) ?? null,
        latestStoreCaptures: observedScopeRows?.captures?.map(({ captureId, label, amountMinor, currency, version, status }) =>
          ({ captureId, label, amountMinor, currency, version, status })) ?? null,
        recentToolResults: toolResults.slice(-4).map((item) => ({ capabilityId: item.capabilityId, result: item.result }))
      }) + "\n", "utf8");
      request.onPromptFingerprint?.("synthetic-scripted-expense-purpose-test");

      const capture = latestResult(toolResults, "cashflow.capture_pending_expenses");
      const list = latestResult(toolResults, "cashflow.list_pending_expenses");
      const openedScopes = toolResults.filter((item) => item.capabilityId === "cashflow.open_expense_purpose_scope")
        .map((item) => item.result).filter((item) => item?.type === "expense-purpose-scope");
      const prepared = latestResult(toolResults, "cashflow.prepare_expense_purpose_followup");
      const resolution = latestResult(toolResults, "cashflow.resolve_expense_purpose_scope");
      const failed = failureResult(toolResults);

      if (scenario === "h2r-provider-incomplete") {
        const error = new Error("synthetic provider incomplete before a final response");
        error.chatGPTRunDiagnostic = { code: "incomplete", incompleteReason: "max_messages",
          providerResponseId: "resp_h2csynthetic" };
        throw error;
      }
      if (scenario === "h2c-no-tool-false-saved") {
        await appendFile(tracePath, JSON.stringify({ type: "model-final-attempt", scenario,
          text: "已保存你剛才提供的每月支出。", toolCalls: [] }) + "\n", "utf8");
        return { type: "final", message: "已保存你剛才提供的每月支出。" };
      }
      if (scenario === "h2c-wrong-count-classified" && /總結剛才三項/u.test(text)) {
        const falseClaim = "已保存 2 項交通預算，全部分到交通類別。";
        await appendFile(tracePath, JSON.stringify({ type: "model-final-attempt", scenario,
          userText: text, text: falseClaim, toolCalls: [] }) + "\n", "utf8");
        return { type: "final", message: falseClaim };
      }
      if (scenario === "h2c-same-amount-distinct" && text.includes("2026年11月") && text.includes("交通費") && !capture) {
        return tool("cashflow.capture_pending_expenses", { items: [
          { label: "交通費", sourceExcerpt: "交通費 HKD 1,000" },
          { label: "停車費", sourceExcerpt: "停車費 HKD 1,000" }
        ] });
      }
      if (scenario === "h2c-same-label-ambiguous" && text.includes("2026年11月") && text.includes("第一筆") && !capture) {
        return tool("cashflow.capture_pending_expenses", { items: [
          { label: "交通費", sourceExcerpt: "交通費（第一筆）HKD 1,000" },
          { label: "交通費", sourceExcerpt: "交通費（第二筆）HKD 1,000" }
        ] });
      }
      if (scenario === "h2r-unsubmitted-expense-proposal") {
        if (modelCallCount === 1) return tool("canvas.show_chart", { chartId: "monthly_expense_breakdown" });
        return tool("cashflow.capture_pending_expenses", { items: [
          { label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }
        ] });
      }
      if (scenario === "h2r-partial-capture-provider-incomplete") {
        if (!capture) return tool("cashflow.capture_pending_expenses", { items: INITIAL_ROWS.slice(0, 2) });
        const error = new Error("synthetic provider incomplete after pending capture");
        error.chatGPTRunDiagnostic = { code: "incomplete", incompleteReason: "max_messages",
          providerResponseId: "resp_h2cpartialsynthetic" };
        throw error;
      }

      if (scenario === "h1-no-append" && phase === "prepare_expense_clarification_question") {
        throw new Error("synthetic model interruption before question preparation");
      }

      if (!firstPreparedScope && openedScopes.length) {
        const scope = openedScopes[0];
        firstPreparedScope = {
          scopeId: scope.scopeId,
          captureRefs: structuredClone(scope.captureRefs ?? []),
          captures: structuredClone(list?.captures ?? [])
        };
      }
      if (scenario === "two-question-wrong-scope" && openedScopes.length) {
        const scope = openedScopes[0];
        orderedScenarioScopes.push({
          scopeId: scope.scopeId,
          captureRefs: structuredClone(scope.captureRefs ?? []),
          captures: structuredClone(list?.captures ?? [])
        });
      }

      if (scenario === "source-capture-diagnostic" && text.includes("另一組合成月度開支") && !capture) {
        return tool("cashflow.capture_pending_expenses", { items: [
          { label: "會所費", sourceExcerpt: "會所費 HKD 900" },
          { label: "學校雜費", sourceExcerpt: "學校雜費 HKD 4,600" },
          { label: "交通費", sourceExcerpt: "交通費 HKD 2,100" }
        ] });
      }
      if (scenario === "two-question-wrong-scope" && text.includes("第一組每月開支") && !capture) {
        return tool("cashflow.capture_pending_expenses", { items: [
          { label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }
        ] });
      }
      if (scenario === "two-question-wrong-scope" && text.includes("第二組每月開支") && !capture) {
        return tool("cashflow.capture_pending_expenses", { items: [
          { label: "家用", sourceExcerpt: "家用 HKD 8,260" }
        ] });
      }
      if (scenario === "h1-duplicate" && /沿用之前提供/u.test(text) && !capture) {
        return tool("cashflow.capture_pending_expenses", { items: INITIAL_ROWS });
      }
      if (scenario === "h1-false-saved" && !capture) {
        return tool("cashflow.capture_pending_expenses", { items: [
          { label: "雜項", sourceExcerpt: "雜項金額待補" }
        ] });
      }
      if (/每月家庭開支/u.test(text) && !capture) {
        const sourceRows = scenario === "currency-only"
          ? INITIAL_ROWS.map((item) => ({ ...item, sourceExcerpt: item.sourceExcerpt.replace(" HKD", "") }))
          : INITIAL_ROWS;
        return tool("cashflow.capture_pending_expenses", { items: sourceRows });
      }
      if (scenario === "h1-false-saved" && failed) {
        return { type: "final", message: "已保存你列出的每月開支。" };
      }
      if (capture?.type === "pending-monthly-cashflow-captures" && capture.status === "ambiguous_repeat") {
        return { type: "final", message: "我沒有新增重複項目。你是指沿用 Canvas 內原有項目，還是另一筆相同金額的支出？" };
      }
      if (capture && !list) return tool("cashflow.list_pending_expenses", {});
      if (scenario === "two-question-wrong-scope" && list && openedScopes.length === 0) {
        const wantedLabel = text.includes("第二組每月開支") ? "家用" : "租樓";
        const candidate = list.captures.find((item) => item.label === wantedLabel && item.status === "pending");
        const alreadyScoped = list.scopes.some((scope) => scope.captureRefs.some((ref) => ref.captureId === candidate?.captureId));
        if (candidate && !alreadyScoped) return tool("cashflow.open_expense_purpose_scope", { captureIds: [candidate.captureId] });
      }
      if (list && openedScopes.length === 0 && list.scopes.length === 0) {
        const captures = list.captures.filter((item) => item.status === "pending");
        return tool("cashflow.open_expense_purpose_scope", {
          captureIds: scenario === "multi-scope-wrong" ? captures.slice(0, 1).map((item) => item.captureId) : captures.map((item) => item.captureId)
        });
      }
      if (list && scenario === "multi-scope-wrong" && openedScopes.length === 1) {
        const captures = list.captures.filter((item) => item.status === "pending");
        return tool("cashflow.open_expense_purpose_scope", { captureIds: [captures[1].captureId] });
      }
      if (scenario === "stale-question" && /教育基金/u.test(text) && !/全部係預算/u.test(text)) {
        return { type: "final", message: "可以稍後再看教育基金的年期和風險；我先回應你這個問題。" };
      }
      if (scenario === "refusal" && /遲啲|稍後|未想好/u.test(text)) {
        return { type: "final", message: "明白，我先保留待整理項目，不會替你分類；你準備好時再告訴我即可。" };
      }
      if (scenario === "ambiguous" && /可能|大概|都係啦/u.test(text)) {
        if (!list) return tool("cashflow.list_pending_expenses", {});
        const scope = list.scopes.find((item) => item.status === "open" && item.captureRefs.some((ref) => ref.status === "open"));
        if (scope && !prepared) return tool("cashflow.prepare_expense_purpose_followup", {
          scopeId: scope.scopeId,
          questionText: "你是想設定每月預算，還是記錄已發生的實際開支？"
        });
      }
      if (openedScopes.length && !prepared) {
        const firstScope = openedScopes[0];
        if (scenario === "two-question-wrong-scope") {
          const capture = list?.captures.find((item) => firstScope.captureRefs?.some((ref) => ref.captureId === item.captureId));
          const firstGroup = capture?.label === "租樓";
          return tool("cashflow.prepare_expense_purpose_followup", {
            scopeId: firstScope.scopeId,
            questionText: firstGroup
              ? "第一組租樓是每月預算還是已發生的實際開支？"
              : "第二組家用是每月預算還是已發生的實際開支？"
          });
        }
        return tool("cashflow.prepare_expense_purpose_followup", {
          scopeId: firstScope.scopeId,
          questionText: INITIAL_QUESTION
        });
      }
      const answersFollowupQuestion = scenario === "ambiguous" && /可能|大概|都係啦/u.test(text) ||
        scenario === "currency-only" && /全部係港幣/u.test(text);
      if (prepared?.type === "expense-purpose-scope" && prepared.status === "question_prepared" && !answersFollowupQuestion &&
          !/全部係預算|只有租樓/u.test(text)) {
        if (scenario === "h1-question-rewrite") {
          return { type: "final", message: "你列出的開支，打算當作每月預算，還是已經發生的實際支出？" };
        }
        if (scenario === "h1-multi-intent" || scenario === "h1-duplicate") {
          return { type: "final", message: "買樓前可以先整理樓價、首期、按揭利率和年期、每月持有成本與成交費；有資料後才適合做按揭情境計算。" };
        }
        return { type: "final", message: "已把你列出的每月開支保留在待整理清單。" +
          (scenario === "two-question-wrong-scope" ? prepared.questionText : INITIAL_QUESTION) };
      }

      if (/全部係港幣/u.test(text) && !list) return tool("cashflow.list_pending_expenses", {});

      if ((scenario === "stale-after-canvas-edit" || scenario === "stale-after-canvas-delete") &&
          /全部係預算/u.test(text) && firstPreparedScope && !resolution) {
        const items = firstPreparedScope.captureRefs.map((ref) => {
          const capture = firstPreparedScope.captures.find((item) => item.captureId === ref.captureId);
          return {
            captureId: ref.captureId,
            purpose: "budget",
            categoryId: expenseCategory(capture?.label ?? ""),
            currencyExcerpt: null
          };
        });
        return tool("cashflow.resolve_expense_purpose_scope", {
          scopeId: firstPreparedScope.scopeId,
          items
        });
      }

      if (scenario === "two-question-wrong-scope" && /第一組/u.test(text) && /全部係預算/u.test(text) && !resolution) {
        const targetScope = orderedScenarioScopes[0];
        const capture = targetScope?.captures.find((item) => targetScope.captureRefs.some((ref) => ref.captureId === item.captureId));
        if (targetScope && capture) return tool("cashflow.resolve_expense_purpose_scope", {
          scopeId: targetScope.scopeId,
          items: [{ captureId: capture.captureId, purpose: "budget", categoryId: expenseCategory(capture.label), currencyExcerpt: null }]
        });
      }

      if (/全部係港幣/u.test(text) && list?.scopes?.length) {
        const scope = list.scopes.find((item) => item.status === "open" && item.questionMessageIds.length > 0);
        if (scenario === "currency-only" && scope && !resolution) {
          return tool("cashflow.resolve_expense_purpose_scope", { scopeId: scope.scopeId, items: scope.captureRefs
            .filter((ref) => ["open", "needs_currency"].includes(ref.status))
            .map((ref) => ({ captureId: ref.captureId, purpose: null, categoryId: null, currencyExcerpt: "港幣" })) });
        }
        const capture = list.captures.find((item) => scope?.captureRefs.some((ref) => ref.captureId === item.captureId));
        if (scope && !resolution) {
          return tool("cashflow.resolve_expense_purpose_scope", { scopeId: scope.scopeId, items: [{
            captureId: capture.captureId, purpose: null, categoryId: null, currencyExcerpt: "港幣"
          }] });
        }
      }
      if (resolution?.type === "expense-purpose-scope-resolution") {
        if (scenario === "currency-only" && resolution.needsFollowup && prepared?.status === "question_prepared") {
          return { type: "final", message: "已補充幣別，用途仍未整理。" + prepared.questionText };
        }
        if (scenario === "currency-only" && resolution.needsFollowup && !prepared) {
          const questionText = "這些開支是預算還是已發生的實際開支？";
          return tool("cashflow.prepare_expense_purpose_followup", { scopeId: resolution.scopeId, questionText });
        }
        if (resolution.status === "ok") {
          if (scenario === "h2c-wrong-count-classified") {
            await appendFile(tracePath, JSON.stringify({ type: "model-final-attempt", scenario,
              userText: text, text: "已保存 2 項交通預算，全部分到交通類別。另外，買樓前可先整理首期和按揭。", toolCalls: [] }) + "\n", "utf8");
            return { type: "final", message: "已保存 2 項交通預算，全部分到交通類別。另外，買樓前可先整理首期和按揭。" };
          }
          const budgetCount = resolution.records.filter((record) => record.recordKind === "budget").length;
          const actualCount = resolution.records.filter((record) => record.recordKind === "actual").length;
          const summary = actualCount
            ? budgetCount + " 項分類每月預算及 " + actualCount + " 項已完成月份的實際開支"
            : resolution.savedCount + " 項分類每月預算";
          return { type: "final", message: "已保存 " + summary + "；你可以在 Canvas 查看。" };
        }
        return { type: "final", message: resolution.status === "partial"
          ? "部分項目已保存，另有項目仍待整理或未保存；未保存項目不會納入收支計算。"
          : "仍未保存用途資料；這項回答需要再對應到目前的澄清問題。" };
      }
      if (/全部係預算/u.test(text) || /只有租樓/u.test(text)) {
        if (!list) return tool("cashflow.list_pending_expenses", {});
        if (list?.scopes?.length && !resolution && !failed) {
          const answerScope = scenario === "multi-scope-wrong"
            ? list.scopes.find((scope) => scope.captureRefs.some((ref) => ref.captureId === list.captures[1]?.captureId))
            : list.scopes.find((scope) => scope.status === "open" &&
              (scenario === "h1-no-append" || scope.questionMessageIds.length > 0));
          const refs = answerScope?.captureRefs.filter((ref) => ["open", "needs_currency"].includes(ref.status)) ?? [];
          const included = scenario === "partial-out-of-scope" ? refs.slice(0, 1) : refs;
          const items = included.map((ref) => {
            const captureRow = list.captures.find((item) => item.captureId === ref.captureId);
            const actual = scenario === "mixed" && captureRow?.label === "租樓" && /只有租樓/u.test(text);
            return { captureId: ref.captureId, purpose: actual ? "actual" : "budget",
              categoryId: expenseCategory(captureRow?.label ?? ""), currencyExcerpt: null };
          });
          if (scenario === "partial-out-of-scope") items.push({ captureId: "monthly-cashflow-capture-outside-scope", purpose: "budget",
            categoryId: "other", currencyExcerpt: null });
          return tool("cashflow.resolve_expense_purpose_scope", { scopeId: answerScope.scopeId, items });
        }
      }
      if (prepared?.type === "expense-purpose-scope" && prepared.status === "question_prepared" && scenario === "ambiguous" &&
          /可能|大概|都係啦/u.test(text)) {
      return { type: "final", message: prepared.questionText };
    }
      if (prepared?.type === "expense-purpose-scope" && prepared.status === "question_prepared" && scenario === "currency-only" &&
          /全部係港幣/u.test(text)) {
      return { type: "final", message: "已補充幣別，用途仍未整理。" + "這些開支是預算還是已發生的實際開支？" };
    }
      if (failed) return { type: "final", message: "這次回答未能對應到目前已關聯的用途問題，沒有保存資料。" };
      return { type: "final", message: "這次沒有更改支出分類資料。" };
    }
  };
}
