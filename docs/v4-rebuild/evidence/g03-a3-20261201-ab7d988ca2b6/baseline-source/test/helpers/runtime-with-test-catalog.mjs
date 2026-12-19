import { createAdvisorRuntime } from "../../src/advisor/runtime.mjs";
import { MODEL_TOOLS } from "../../src/platform/tool-directory.mjs";

const EXPLICIT_CONFIRMATION_TOOLS = new Set(["plan.publish_revision", "comparison.adopt"]);

export function createTestRuntime({ catalog, ...options }) {
  const testCatalog = catalog.listTools ? catalog : {
    ...catalog,
    listTools() {
      return MODEL_TOOLS.map((tool) => ({
        id: tool.function.name,
        purpose: tool.function.description,
        description: tool.function.description,
        inputSchema: structuredClone(tool.function.parameters),
        access: "test",
        confirmation: EXPLICIT_CONFIRMATION_TOOLS.has(tool.function.name) ? "explicit-user-confirmation" : "none",
        limits: [],
        requires: tool.function.name === "intake.update_session_draft" ? ["active-budget-form"] : [],
        presentation: "test"
      }));
    }
  };
  return createAdvisorRuntime({ ...options, catalog: testCatalog });
}
