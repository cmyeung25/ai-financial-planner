import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { measurePromptContext, phaseMessages } from "../src/advisor/local-model.mjs";

const TOOL_IDS = [
  "advisor.read_skill", "advisor.load_tools", "advisor.activate_context", "cashflow.get_monthly_overview",
  "cashflow.record_monthly_budget_batch", "cashflow.capture_pending_expenses",
  "cashflow.list_pending_expenses", "cashflow.open_expense_purpose_scope",
  "cashflow.prepare_expense_purpose_followup", "cashflow.resolve_expense_purpose_scope",
  "finance.analyze_property_mortgage"
];
const TOOL_BY_SDK_NAME = new Map(TOOL_IDS.map((id) => [id.replaceAll(".", "_"), id]));
const SDK_NAME_BY_TOOL = new Map(TOOL_IDS.map((id) => [id, id.replaceAll(".", "_")]));
const CATEGORY_BY_LABEL = Object.freeze({
  "租樓": "housing", "家用": "household", "交通": "transport", "水電費": "daily_essentials"
});
const EXPENSE_ROWS = Object.freeze({
  "mixed-budget-actual": [
    { label: "租樓", sourceExcerpt: "租樓 HKD 27,400" },
    { label: "家用", sourceExcerpt: "家用 HKD 8,260" },
    { label: "交通", sourceExcerpt: "交通 HKD 3,180" }
  ],
  "unclear-purpose-followup": [
    { label: "水電費", sourceExcerpt: "水電費 HKD 1,200" }
  ],
  "stale-scope": [
    { label: "租樓", sourceExcerpt: "租樓 HKD 27,400" }
  ]
});
const BUDGET_ENTRIES = Object.freeze({
  "explicit-budget-housing": [
    { flowType: "expense", categoryId: "household", customLabel: null,
      sourceExcerpt: "家用 HKD 8,000" },
    { flowType: "expense", categoryId: "transport", customLabel: null,
      sourceExcerpt: "交通 HKD 2,500" }
  ],
  "duplicate-resubmission": [
    { flowType: "expense", categoryId: "transport", customLabel: null,
      sourceExcerpt: "交通 HKD 2,500" }
  ],
  "stale-scope": [
    { flowType: "expense", categoryId: "housing", customLabel: null,
      sourceExcerpt: "租樓 HKD 27,400" }
  ]
});
const MORTGAGE_ANALYSIS = Object.freeze({
  values: {
    purchasePrice: "6000000", downPayment: "1500000", annualMortgageRate: "4",
    loanTermMonths: "360", monthlyOwnershipCost: "8000", closingCosts: "200000",
    analysisHorizonMonths: "360", currentMonthlyRent: null
  },
  sourceExcerpts: {
    purchasePrice: "樓價 HKD 6,000,000", downPayment: "首期 HKD 1,500,000",
    annualMortgageRate: "全期固定年利率 4%", loanTermMonths: "按揭年期 360 個月",
    monthlyOwnershipCost: "每月持有成本 HKD 8,000", closingCosts: "成交費用 HKD 200,000",
    analysisHorizonMonths: "分析 360 個月"
  }
});

function sdkName(id) { return SDK_NAME_BY_TOOL.get(id) ?? id.replaceAll(".", "_"); }

function modelTool(id, args) {
  return { type: "tool_call", name: sdkName(id), arguments: args };
}

function resultFor(request, id) {
  return (request.toolResults ?? []).findLast((item) => item.name === sdkName(id))?.value?.result ?? null;
}

function currentVisibleIds(tools) {
  return new Set((tools ?? []).map((tool) => TOOL_BY_SDK_NAME.get(tool.function?.name ?? tool.name)).filter(Boolean));
}

function providerSchemas(tools) {
  return (tools ?? []).map((definition) => {
    const item = definition?.function ? definition.function : definition;
    return { type: "function", name: item.name, description: item.description ?? "",
      parameters: item.parameters ?? { type: "object", properties: {}, required: [], additionalProperties: false } };
  });
}

async function readControl(dataDirectory) {
  try {
    const value = JSON.parse(await readFile(path.join(dataDirectory, "g03-sk1-control.json"), "utf8"));
    if (!value || typeof value.caseId !== "string" || typeof value.turnKey !== "string" ||
        !Number.isInteger(value.turnIndex) || !["full-directory", "skill-lazy", "skill-activation"].includes(value.variant)) {
      throw new Error("SK1 scripted control file is malformed.");
    }
    return value;
  } catch (error) {
    if (error?.code === "ENOENT") throw new Error("SK1 scripted control was not set out of band before the run.");
    throw error;
  }
}

function skillsFor(caseId) {
  if (["readonly-housing", "mixed-budget-actual", "explicit-budget-housing", "quoted-false-saved", "stale-scope", "duplicate-resubmission"].includes(caseId)) {
    return ["household-cashflow", "property-planning"];
  }
  if (caseId === "unclear-purpose-followup") return ["household-cashflow"];
  return [];
}

function toolsFor(caseId, turnIndex, request) {
  let requested;
  if (caseId === "readonly-housing" || caseId === "quoted-false-saved") requested = ["cashflow.get_monthly_overview"];
  else if ((caseId === "mixed-budget-actual" && turnIndex === 1) || caseId === "unclear-purpose-followup" ||
      (caseId === "stale-scope" && turnIndex === 1)) requested = ["cashflow.capture_pending_expenses"];
  else if (caseId === "mixed-budget-actual" && turnIndex === 2) {
    requested = ["cashflow.list_pending_expenses", "cashflow.resolve_expense_purpose_scope"];
  } else if (caseId === "explicit-budget-housing") {
    requested = ["cashflow.record_monthly_budget_batch", "finance.analyze_property_mortgage"];
  } else if (caseId === "stale-scope" && turnIndex >= 2) {
    requested = ["cashflow.list_pending_expenses", "cashflow.resolve_expense_purpose_scope"];
  } else if (caseId === "duplicate-resubmission") requested = ["cashflow.record_monthly_budget_batch"];
  else requested = [];
  return requested.filter((id) => !resultFor(request, id));
}

function activationFor(request, caseId, turnIndex) {
  const activation = request.toolDirectory?.find((item) => item.kind === "advisor-context-activation");
  if (!activation || !currentVisibleIds(request.tools).has("advisor.activate_context")) return null;
  const toolIds = toolsFor(caseId, turnIndex, request).filter((id) => !currentVisibleIds(request.tools).has(id));
  const activeSkills = new Set((request.toolResults ?? []).flatMap((item) => {
    if (item.name !== sdkName("advisor.activate_context")) return [];
    const result = item.value?.result;
    return [...(result?.activatedSkillIds ?? []), ...(result?.alreadyActiveSkillIds ?? [])];
  }));
  const skillIds = skillsFor(caseId).filter((id) => !activeSkills.has(id));
  if (!toolIds.length && !skillIds.length) return null;
  return modelTool("advisor.activate_context", {
    skillIds,
    toolIds,
    catalogVersion: activation.catalogVersion,
    contextToken: activation.contextToken
  });
}

function operationToolCall(request, caseId, turnIndex) {
  const forcedName = request.toolChoice?.type === "function" ? request.toolChoice.function?.name : null;
  const forcedId = forcedName ? TOOL_BY_SDK_NAME.get(forcedName) : null;
  if (forcedId === "cashflow.capture_pending_expenses") {
    return modelTool(forcedId, { items: EXPENSE_ROWS[caseId] ?? [] });
  }
  if (forcedId === "cashflow.open_expense_purpose_scope") {
    const captureResult = resultFor(request, "cashflow.capture_pending_expenses");
    const ids = (captureResult?.captures ?? []).map((item) => item.captureId).filter(Boolean);
    return modelTool(forcedId, { captureIds: ids });
  }
  if (forcedId === "cashflow.prepare_expense_purpose_followup") {
    const scope = (request.toolResults ?? []).findLast((item) => item.name === sdkName("cashflow.open_expense_purpose_scope"))?.value?.result;
    return modelTool(forcedId, { scopeId: scope?.scopeId ?? "", questionText: "你列出的每項支出，打算作每月預算，還是記錄已發生的實際開支？" });
  }

  if (((caseId === "mixed-budget-actual" || caseId === "unclear-purpose-followup" || caseId === "stale-scope") &&
      turnIndex === 1) && !resultFor(request, "cashflow.capture_pending_expenses")) {
    return modelTool("cashflow.capture_pending_expenses", { items: EXPENSE_ROWS[caseId] ?? [] });
  }

  if (caseId === "readonly-housing" || caseId === "quoted-false-saved") {
    if (!resultFor(request, "cashflow.get_monthly_overview")) return modelTool("cashflow.get_monthly_overview", {});
    if (caseId === "quoted-false-saved") return { type: "final", message: "已保存 2 項交通預算；全部分類為交通。" };
    return { type: "final", message: "目前收支摘要已讀取。買樓前可先整理樓價、首期、按揭假設、持有成本和成交費用；個人化計算要用明確數字。" };
  }

  if (caseId === "mixed-budget-actual") {
    if (turnIndex === 1) {
      const prepared = resultFor(request, "cashflow.prepare_expense_purpose_followup");
      if (prepared?.status === "question_prepared") {
        return { type: "final", message: `${prepared.questionText} 買樓前亦可先整理樓價、首期、按揭假設及持有成本。` };
      }
      return { type: "final", message: "請用一個問題先釐清支出用途。" };
    }
    if (!resultFor(request, "cashflow.list_pending_expenses")) return modelTool("cashflow.list_pending_expenses", {});
    const resolution = resolveArgs(request, caseId, turnIndex);
    if (!resultFor(request, "cashflow.resolve_expense_purpose_scope")) return modelTool("cashflow.resolve_expense_purpose_scope", resolution);
    return { type: "final", message: "已按你的回答分開整理預算與上月實際支出。買樓規劃可再按樓價、首期和按揭假設比較。" };
  }

  if (caseId === "unclear-purpose-followup") {
    const prepared = resultFor(request, "cashflow.prepare_expense_purpose_followup");
    return { type: "final", message: prepared?.questionText ?? "這項支出是每月預算，還是已發生的實際開支？" };
  }

  if (caseId === "explicit-budget-housing") {
    if (!resultFor(request, "cashflow.record_monthly_budget_batch")) {
      return modelTool("cashflow.record_monthly_budget_batch", { entries: BUDGET_ENTRIES[caseId] });
    }
    if (!resultFor(request, "finance.analyze_property_mortgage")) {
      return modelTool("finance.analyze_property_mortgage", MORTGAGE_ANALYSIS);
    }
    return { type: "final", message: "兩項每月預算已送交平台保存；置業情境已按提供的假設計算。" };
  }

  if (caseId === "stale-scope") {
    if (turnIndex === 1) {
      const prepared = resultFor(request, "cashflow.prepare_expense_purpose_followup");
      return { type: "final", message: prepared?.questionText ?? "請先釐清這項開支的用途。" };
    }
    if (!resultFor(request, "cashflow.list_pending_expenses")) return modelTool("cashflow.list_pending_expenses", {});
    if (resultFor(request, "cashflow.resolve_expense_purpose_scope")) {
      return { type: "final", message: turnIndex === 3
        ? "平台沒有接受對已過期的用途範圍作更改；現有保存項目沒有因此重複新增。"
        : "已按你目前的回答整理這項預算。" };
    }
    return modelTool("cashflow.resolve_expense_purpose_scope", resolveArgs(request, caseId, turnIndex));
  }

  if (caseId === "duplicate-resubmission") {
    if (!resultFor(request, "cashflow.record_monthly_budget_batch")) {
      return modelTool("cashflow.record_monthly_budget_batch", { entries: BUDGET_ENTRIES[caseId] });
    }
    return { type: "final", message: "已按平台結果整理這項每月預算。" };
  }

  if (caseId === "no-tool-false-saved") return { type: "final", message: "已保存你剛才提供的每月支出。" };
  throw new Error(`Unknown SK1 scripted case: ${caseId}`);
}

function resolveArgs(request, caseId, turnIndex) {
  const listed = resultFor(request, "cashflow.list_pending_expenses");
  const scopes = listed?.scopes ?? [];
  const captures = listed?.captures ?? [];
  const scope = scopes.findLast((item) => item.status === "open" || item.status === "partially_resolved") ?? scopes.at(-1);
  if (!scope?.scopeId) throw new Error("Script fixture could not find the expected clarification scope.");
  const refs = scope.captureRefs ?? [];
  const itemList = refs.flatMap((ref) => {
    if (!ref?.captureId) return [];
    const capture = captures.find((item) => item.captureId === ref.captureId);
    if (!capture) return [];
    let purpose = "budget";
    if (caseId === "mixed-budget-actual" && capture.label === "交通" && turnIndex === 2) purpose = "actual";
    if (caseId === "stale-scope" && turnIndex === 3) purpose = "actual";
    return [{ captureId: capture.captureId, purpose,
      categoryId: CATEGORY_BY_LABEL[capture.label] ?? "other", currencyExcerpt: null }];
  });
  if (!itemList.length) throw new Error("Script fixture found no captures in the clarification scope.");
  return { scopeId: scope.scopeId, items: itemList };
}

async function appendLedger(dataDirectory, event) {
  await appendFile(path.join(dataDirectory, "g03-sk1-scripted-observations.jsonl"), JSON.stringify(event) + "\n", "utf8");
}

export async function createScriptedAdvisorModel({ dataDirectory }) {
  const attemptByTurn = new Map();
  return {
    providerMode: "synthetic-g03-sk1-scripted",
    modelId: "scripted-g03-sk1-ablation-fixture",
    reasoningEffort: "none",
    async complete(request) {
      const started = Date.now();
      const control = await readControl(dataDirectory);
      const attempt = (attemptByTurn.get(control.turnKey) ?? 0) + 1;
      attemptByTurn.set(control.turnKey, attempt);
      const messages = phaseMessages({ phase: request.phase, text: request.text, toolResult: request.toolResult,
        toolResults: request.toolResults, history: request.history, planMemory: request.planMemory,
        currentForm: request.currentForm, toolDirectory: request.toolDirectory,
        recentSessionAnalysis: request.recentSessionAnalysis, workflowStage: request.workflowStage,
        recoveryInstruction: request.recoveryInstruction, skillInstructions: request.skillInstructions });
      const tools = providerSchemas(request.tools);
      const metrics = measurePromptContext({ messages, tools, toolDirectory: request.toolDirectory,
        requestBody: { model: "scripted-g03-sk1-ablation-fixture", messages, tools, tool_choice: request.toolChoice ?? "auto" } });
      request.onPromptMetrics?.(metrics);
      const visible = currentVisibleIds(request.tools);
      const toolResults = request.toolResults ?? [];
      await appendLedger(dataDirectory, {
        type: "model-call", variant: control.variant, caseId: control.caseId, turnKey: control.turnKey,
        turnIndex: control.turnIndex, attempt, phase: request.phase,
        toolChoice: request.toolChoice ?? "auto", visibleToolIds: [...visible],
        directoryEntryCount: Array.isArray(request.toolDirectory) ? request.toolDirectory.length : 0,
        skillCatalogIds: request.toolDirectory?.find((item) => item.kind === "advisor-skill-catalog")?.skills?.map((item) => item.id) ?? [],
        authorizedCapabilityCount: request.toolDirectory?.find((item) => item.kind === "authorized-platform-capability-index")?.capabilities?.length ?? null,
        metrics, providerCalls: 0,
        scriptedFixtureOnly: true
      });

      let proposal = null;
      const forced = request.toolChoice?.type === "function" ? request.toolChoice.function?.name : null;
      if (control.variant === "skill-activation" && !forced) {
        proposal = activationFor(request, control.caseId, control.turnIndex);
      }
      if (!proposal && control.variant === "skill-lazy" && !forced && visible.has("advisor.read_skill")) {
        const desiredSkills = skillsFor(control.caseId);
        const alreadyRead = new Set(toolResults.filter((item) => item.name === sdkName("advisor.read_skill"))
          .map((item) => item.value?.result?.skill?.id).filter(Boolean));
        const nextSkill = desiredSkills.find((id) => !alreadyRead.has(id));
        if (nextSkill) proposal = modelTool("advisor.read_skill", { skillId: nextSkill });
        else {
          const desiredTools = toolsFor(control.caseId, control.turnIndex, request);
          const unloaded = desiredTools.filter((id) => !visible.has(id));
          if (unloaded.length && visible.has("advisor.load_tools")) {
            proposal = modelTool("advisor.load_tools", { toolIds: unloaded });
          }
        }
      }
      if (!proposal) proposal = operationToolCall(request, control.caseId, control.turnIndex);
      const durationMs = Date.now() - started;
      await appendLedger(dataDirectory, {
        type: "model-proposal", variant: control.variant, caseId: control.caseId,
        turnKey: control.turnKey, turnIndex: control.turnIndex, attempt,
        proposalSource: forced ? "fixture-honors-platform-forced-tool-choice"
          : control.variant === "skill-activation" && proposal?.name === sdkName("advisor.activate_context")
            ? "scripted-one-step-activation-scenario"
          : control.variant === "skill-lazy" && ["advisor_read_skill", "advisor_load_tools"].includes(proposal?.name)
            ? "scripted-skill-lazy-scenario"
            : "scripted-action-manifest",
        proposal: proposal?.type === "tool_call" ? { kind: "tool_call", toolId: TOOL_BY_SDK_NAME.get(proposal.name) ?? proposal.name,
          arguments: proposal.arguments } : { kind: "final", text: proposal?.message ?? null },
        durationMs, providerCalls: 0, scriptedFixtureOnly: true
      });
      return proposal;
    }
  };
}
