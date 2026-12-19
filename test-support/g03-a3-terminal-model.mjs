import { appendFile } from "node:fs/promises";
import path from "node:path";

const TOOL = (id) => id.replaceAll(".", "_");
const OVERVIEW = "cashflow.get_monthly_overview";

async function record(dataDirectory, event) {
  await appendFile(path.join(dataDirectory, "g03-a3-scripted-model-ledger.jsonl"), JSON.stringify(event) + "\n", "utf8");
}

function latestResult(toolResults, capabilityId) {
  return toolResults.findLast((item) => item.name === TOOL(capabilityId))?.value ?? null;
}

function tool(id, args) {
  return { type: "tool_call", name: TOOL(id), arguments: args };
}

function budgetRows() {
  return [
    { flowType: "expense", categoryId: "housing", customLabel: "租樓", sourceExcerpt: "租樓 HKD 27,400", amount: "27400" },
    { flowType: "expense", categoryId: "household", customLabel: null, sourceExcerpt: "家用 HKD 8,260", amount: "8260" },
    { flowType: "expense", categoryId: "transport", customLabel: null, sourceExcerpt: "交通 HKD 3,180", amount: "3180" }
  ];
}

export async function createScriptedAdvisorModel({ dataDirectory }) {
  const scenario = process.env.NORTHSTAR_TEST_ADVISOR_SCENARIO ?? "a3-readonly-success";
  const gateMs = Number(process.env.NORTHSTAR_A3_SECOND_CALL_GATE_MS ?? "0");
  let modelCallCount = 0;
  return {
    providerMode: "synthetic-g03-a3-scripted",
    modelId: "scripted-g03-a3-terminal-fixture",
    reasoningEffort: "none",
    async complete(request) {
      modelCallCount += 1;
      const toolResults = Array.isArray(request.toolResults) ? request.toolResults : [];
      const overview = latestResult(toolResults, OVERVIEW);
      const budgetSave = latestResult(toolResults, "cashflow.record_monthly_budget_batch");
      const seedRequest = request.text?.includes("A3 合成資料") === true;
      const selectedCapability = seedRequest && !budgetSave ? "cashflow.record_monthly_budget_batch"
        : scenario.startsWith("a3-readonly") && !overview ? OVERVIEW : null;
      await record(dataDirectory, {
        event: "model_attempt",
        scenario,
        attempt: modelCallCount,
        phase: request.phase,
        toolCount: request.tools?.length ?? 0,
        toolResultCount: toolResults.length,
        toolChoice: request.toolChoice ?? "auto",
        proposalSource: "scripted_fixture",
        proposedCapabilityId: selectedCapability
      });

      if (request.text?.includes("A3 合成資料") && !budgetSave) {
        return tool("cashflow.record_monthly_budget_batch", { entries: budgetRows() });
      }
      if (request.text?.includes("A3 合成資料") && budgetSave &&
          ["a3-write-second-call-error", "a3-write-second-call-incomplete"].includes(scenario)) {
        const incomplete = scenario === "a3-write-second-call-incomplete";
        await record(dataDirectory, { event: "model_attempt_failed", attempt: modelCallCount,
          phase: request.phase, failureCategory: incomplete ? "incomplete" : "runtime_error",
          incompleteReason: incomplete ? "max_messages" : null });
        const error = new Error(incomplete ? "Synthetic second model phase incomplete." : "Synthetic second model phase runtime error.");
        if (incomplete) error.chatGPTRunDiagnostic = {
          code: "incomplete", incompleteReason: "max_messages", providerResponseId: "resp_a3r_synthetic_incomplete"
        };
        throw error;
      }
      if (request.text?.includes("A3 合成資料")) {
        return { type: "final", message: "已記錄三項合成月度預算。" };
      }

      if (scenario.startsWith("a3-readonly") && !overview) {
        return tool(OVERVIEW, { month: "2026-12" });
      }
      if (scenario === "a3-readonly-generic-error") {
        throw new Error("Synthetic second-stage runtime error; no provider diagnosis is attached.");
      }
      if (scenario === "a3-readonly-incomplete") {
        const error = new Error("Synthetic provider response incomplete.");
        error.chatGPTRunDiagnostic = { code: "incomplete", incompleteReason: "max_messages", providerResponseId: "resp_a3synthetic" };
        throw error;
      }
      if (scenario === "a3-readonly-success") {
        return { type: "final", message: "我已讀取目前月度預算摘要；這次沒有修改資料。" };
      }
      if (scenario === "a3-readonly-delayed") {
        if (gateMs > 0) await new Promise((resolve) => setTimeout(resolve, gateMs));
        return { type: "final", message: "我已讀取目前月度預算摘要；這次沒有修改資料。" };
      }
      return { type: "final", message: "合成終局回覆。" };
    }
  };
}
