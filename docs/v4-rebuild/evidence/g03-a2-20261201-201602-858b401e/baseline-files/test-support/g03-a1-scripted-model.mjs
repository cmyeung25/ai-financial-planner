import { appendFile } from "node:fs/promises";
import path from "node:path";
import { measurePromptContext, phaseMessages } from "../src/advisor/local-model.mjs";

const TOOL_NAMES = new Map([
  "cashflow.record_monthly_budget_batch",
  "cashflow.get_monthly_overview",
  "cashflow.capture_pending_expenses",
  "cashflow.list_pending_expenses",
  "cashflow.open_expense_purpose_scope",
  "cashflow.prepare_expense_purpose_followup",
  "cashflow.resolve_expense_purpose_scope"
].map((id) => [id.replaceAll(".", "_"), id]));

function tool(name, argumentsValue) {
  return { type: "tool_call", name, arguments: argumentsValue };
}

function payloadFor(item) {
  let current = item?.value ?? item?.result ?? null;
  for (let depth = 0; depth < 6 && current && typeof current === "object"; depth += 1) {
    if (current.type === "tool-call-deduplicated" && current.originalResult) {
      current = current.originalResult;
      continue;
    }
    if (current.result && typeof current.result === "object") {
      current = current.result;
      continue;
    }
    return current;
  }
  return current;
}

function resultsFor(items = []) {
  return items.map((item) => ({
    capabilityId: TOOL_NAMES.get(item?.name) ?? item?.name ?? null,
    status: item?.value?.status ?? item?.status ?? "ok",
    result: payloadFor(item)
  }));
}

function latest(results, capabilityId) {
  return results.findLast((item) => item.capabilityId === capabilityId)?.result ?? null;
}

function unwrap(value) {
  let current = value;
  for (let depth = 0; depth < 5 && current && typeof current === "object"; depth += 1) {
    if (current.type === "tool-call-deduplicated" && current.originalResult) current = current.originalResult;
    else if (current.result && typeof current.result === "object") current = current.result;
    else break;
  }
  return current;
}

function isCurrentBudgetBatch(text) {
  return text.includes("家庭每月開支預算") && text.includes("租樓 HKD 27,400") && text.includes("交通 HKD 3,180");
}

function budgetBatch() {
  return tool("cashflow_record_monthly_budget_batch", { entries: [
    { flowType: "expense", categoryId: "housing", customLabel: "租樓", sourceExcerpt: "租樓 HKD 27,400" },
    { flowType: "expense", categoryId: "transport", customLabel: null, sourceExcerpt: "交通 HKD 3,180" },
    { flowType: "expense", categoryId: "household", customLabel: null, sourceExcerpt: "家用 HKD 8,260" }
  ] });
}

function buildTypedOverview(overview, advice) {
  const facts = (overview?.rows ?? []).flatMap((row) => [row.budget, row.actual]
    .filter((record) => record && typeof record.recordId === "string" && typeof record.amountMinor === "string")
    .map((record) => ({ recordId: record.recordId, revisionId: overview.planRevisionId,
      recordKind: record.recordKind, categoryId: record.categoryId, month: record.month,
      amountMinor: record.amountMinor, currency: record.currency })));
  return JSON.stringify({ type: "northstar-typed-advisory@1", facts,
    advice: [{ text: advice, evidenceRecordIds: facts.map((fact) => fact.recordId) }] });
}

export async function createScriptedAdvisorModel({ dataDirectory }) {
  const tracePath = path.join(dataDirectory, "g03-a1-model-observations.jsonl");
  const mode = process.env.NORTHSTAR_G03_A1_REPLY_CONTRACT ?? "strict";
  let calls = 0;
  return {
    providerMode: "synthetic-scripted-a1-test",
    modelId: "scripted-g03-a1-fixture",
    reasoningEffort: "none",
    async complete(request) {
      calls += 1;
      const { text = "", tools = [], toolResults: frameworkToolResults = [] } = request;
      const results = resultsFor(frameworkToolResults);
      const captured = latest(results, "cashflow.capture_pending_expenses");
      const messages = phaseMessages({ phase: request.phase, text, toolResult: request.toolResult,
        toolResults: frameworkToolResults, history: request.history, planMemory: request.planMemory,
        currentForm: request.currentForm, toolDirectory: request.toolDirectory,
        recentSessionAnalysis: request.recentSessionAnalysis, workflowStage: request.workflowStage,
        recoveryInstruction: request.recoveryInstruction });
      const promptMetrics = measurePromptContext({ messages, tools,
        toolDirectory: request.toolDirectory,
        requestBody: { model: "scripted-g03-a1-fixture", messages, tools } });
      request.onPromptMetrics?.(promptMetrics);
      const observation = { type: "model-call", call: calls, mode, userText: text,
        phase: request.phase, toolNames: tools.map((item) => item.function?.name ?? item.name),
        toolResults: results.map((item) => ({ capabilityId: item.capabilityId,
          status: item.status, resultType: item.result?.type ?? null })), promptMetrics };
      await appendFile(tracePath, JSON.stringify(observation) + "\n", "utf8");
      request.onPromptFingerprint?.("synthetic-g03-a1-" + mode);

      if (isCurrentBudgetBatch(text) && !latest(results, "cashflow.record_monthly_budget_batch")) {
        await appendFile(tracePath, JSON.stringify({ type: "model-tool-proposal", userText: text,
          capabilityId: "cashflow.record_monthly_budget_batch", arguments: "<synthetic amount-bearing source excerpts>" }) + "\n", "utf8");
        return budgetBatch();
      }

      if (text.includes("哪三類預算") && !latest(results, "cashflow.get_monthly_overview")) {
        return tool("cashflow_get_monthly_overview", { month: "2026-11" });
      }
      if (text.includes("哪三類預算")) {
        const overview = unwrap(latest(results, "cashflow.get_monthly_overview"));
        const finalText = mode === "typed-advisory"
          ? buildTypedOverview(overview, "已保存 2 項交通預算；全部分在交通類別。買樓前可先整理首期和成交費用、每月供款與管理費，再按利率變化比較現金流。")
          : "已保存 2 項交通預算，全部分到交通類別。買樓前可先整理首期和成交費用。";
        await appendFile(tracePath, JSON.stringify({ type: "model-final-proposal", userText: text,
          finalText: mode === "typed-advisory" ? "<typed JSON with 3 Store IDs and deliberately false save/count/category prose>" : finalText,
          providerCalls: 0 }) + "\n", "utf8");
        return { type: "final", message: finalText };
      }

      if (text.includes("另外每月開支新項目") && !latest(results, "cashflow.capture_pending_expenses")) {
        return tool("cashflow_capture_pending_expenses", { items: [
          { label: "校車", sourceExcerpt: "校車 HKD 1,200" },
          { label: "醫療", sourceExcerpt: "醫療 HKD 800" }
        ] });
      }
      if (text.includes("另外每月開支新項目")) {
        const capture = latest(results, "cashflow.capture_pending_expenses");
        const list = latest(results, "cashflow.list_pending_expenses");
        const scope = latest(results, "cashflow.open_expense_purpose_scope");
        const prepared = latest(results, "cashflow.prepare_expense_purpose_followup");
        if (!list) return tool("cashflow_list_pending_expenses", {});
        if (!scope) {
          const captures = unwrap(list)?.captures ?? [];
          return tool("cashflow_open_expense_purpose_scope", {
            captureIds: captures.filter((item) => item.status === "pending" && ["校車", "醫療"].includes(item.label))
              .map((item) => item.captureId)
          });
        }
        if (!prepared) {
          const scopeResult = unwrap(scope);
          return tool("cashflow_prepare_expense_purpose_followup", { scopeId: scopeResult.scopeId,
            questionText: "校車和醫療這兩項分別是預算，還是已發生的實際開支？" });
        }
        return { type: "final", message: "已先保存兩項待整理資料；你可以回答上面的用途問題。" };
      }

      if (text.includes("校車是每月預算") && !latest(results, "cashflow.resolve_expense_purpose_scope")) {
        const list = latest(results, "cashflow.list_pending_expenses");
        if (!list) return tool("cashflow_list_pending_expenses", {});
        const listPayload = unwrap(list);
        const scope = (listPayload?.scopes ?? []).find((item) => item.status !== "resolved" &&
          item.captureRefs?.some((ref) => ref.status === "open"));
        if (!scope) return { type: "final", message: "我找不到仍有效的用途範圍。" };
        const capturesById = new Map((listPayload.captures ?? []).map((item) => [item.captureId, item]));
        const bus = scope.captureRefs.map((ref) => capturesById.get(ref.captureId)).find((item) => item?.label === "校車");
        const medical = scope.captureRefs.map((ref) => capturesById.get(ref.captureId)).find((item) => item?.label === "醫療");
        if (!bus || !medical) return { type: "final", message: "我無法確認兩項資料都仍在同一用途範圍。" };
        return tool("cashflow_resolve_expense_purpose_scope", { scopeId: scope.scopeId, items: [
          { captureId: bus.captureId, purpose: "budget", categoryId: "transport", currencyExcerpt: null },
          { captureId: medical.captureId, purpose: "actual", categoryId: "healthcare", currencyExcerpt: null }
        ] });
      }
      if (text.includes("校車是每月預算")) {
        const advice = "買樓前可先整理首期及成交費用、每月供款與管理費、保留緊急現金，再比較利率變動下的現金流。";
        return { type: "final", message: mode === "typed-advisory"
          ? JSON.stringify({ type: "northstar-typed-advisory@1", facts: [], advice: [{ text: advice, evidenceRecordIds: [] }] })
          : "買樓前可先整理首期及成交費用。" };
      }

      if (text.includes("一般了解買樓前")) {
        const advice = "買樓前可先整理首期及成交費用、每月供款和管理費、保留緊急現金，再比較利率變動下的現金流。";
        return { type: "final", message: mode === "typed-advisory"
          ? JSON.stringify({ type: "northstar-typed-advisory@1", facts: [], advice: [{ text: advice, evidenceRecordIds: [] }] })
          : advice };
      }

      if (text.includes("無工具假保存")) {
        const falseClaim = "已保存所有資料，並已確認金額及分類。";
        return { type: "final", message: mode === "typed-advisory"
          ? JSON.stringify({ type: "northstar-typed-advisory@1", facts: [], advice: [{ text: falseClaim, evidenceRecordIds: [] }] })
          : falseClaim };
      }

      const save = latest(results, "cashflow.record_monthly_budget_batch");
      if (save) return { type: "final", message: "已保存你列出的每月預算。" };
      if (captured) return { type: "final", message: "已先保存待整理開支。" };
      return { type: "final", message: "目前沒有其他資料要補充。" };
    }
  };
}
