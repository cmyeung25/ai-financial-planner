import test from "node:test";
import assert from "node:assert/strict";
import {
  buildContextTrace,
  diagnoseIntakeRun,
  intakeTraceEnabled,
  normalizeModelUsage,
  safeTraceFailure,
  summarizeToolArguments,
  summarizeToolResult
} from "../src/advisor/intake-observability.mjs";
import { createTestRuntime } from "./helpers/runtime-with-test-catalog.mjs";

test("default trace summaries omit financial values and source text", () => {
  const sourceText = "合成測試月薪 99,999 HKD";
  const context = buildContextTrace({ text: sourceText, history: [{ role: "user", content: "合成舊資料" }] });
  const args = summarizeToolArguments({ fieldId: "income", value: "99999", sourceExcerpt: sourceText });
  const result = summarizeToolResult({ result: { type: "financial-fact-save", status: "saved", financialFacts: [
    { factId: "financial-fact-synthetic", fieldId: "income", amountCents: "9999900" }
  ] } });
  const encoded = JSON.stringify({ context, args, result });
  assert.equal(encoded.includes(sourceText), false);
  assert.equal(encoded.includes("99999"), false);
  assert.equal(args.stringLengths.sourceExcerpt, sourceText.length);
  assert.deepEqual(result.recordIds.factId, ["financial-fact-synthetic"]);
  assert.deepEqual(result.fieldIds, ["income"]);
});

test("diagnostic trace has an independent process-level off switch", () => {
  assert.equal(intakeTraceEnabled({}), true);
  assert.equal(intakeTraceEnabled({ NORTHSTAR_INTAKE_TRACE: "off" }), false);
  assert.equal(intakeTraceEnabled({ NORTHSTAR_INTAKE_TRACE: "on" }), true);
});

test("provider incomplete trace retains only allowlisted reason and response ID", () => {
  assert.deepEqual(safeTraceFailure({ chatGPTRunDiagnostic: {
    code: "incomplete",
    status: 200,
    requestId: "req_synthetic123",
    incompleteReason: "max_output_tokens",
    providerResponseId: "resp_synthetic123"
  } }), {
    category: "incomplete",
    httpStatus: 200,
    providerCode: null,
    requestId: "req_synthetic123",
    incompleteReason: "max_output_tokens",
    providerResponseId: "resp_synthetic123"
  });
  assert.deepEqual(safeTraceFailure({ chatGPTRunDiagnostic: {
    code: "incomplete",
    status: 200,
    incompleteReason: "SENSITIVE_REASON",
    providerResponseId: "SENSITIVE_RESPONSE_ID"
  } }), {
    category: "incomplete",
    httpStatus: 200,
    providerCode: null,
    requestId: null
  });
});

test("tool-call failures retain only an allowlisted reason code, never an error message", () => {
  const error = Object.assign(new Error("private source and financial amount"), {
    name: "ToolCallError", code: "schema_validation_failed"
  });
  assert.deepEqual(safeTraceFailure(error), {
    category: "tool_call_error", errorType: "ToolCallError", reason: "schema_validation_failed"
  });
  assert.deepEqual(safeTraceFailure(Object.assign(new Error("private details"), {
    name: "ToolCallError", code: "private details"
  })), { category: "tool_call_error", errorType: "ToolCallError", reason: "unavailable" });
});

test("the process-level trace off switch removes diagnostic events without stopping the run", async () => {
  const prior = process.env.NORTHSTAR_INTAKE_TRACE;
  process.env.NORTHSTAR_INTAKE_TRACE = "off";
  try {
    const runtime = createTestRuntime({
      model: { providerMode: "synthetic-trace-toggle-test", async complete() { return { type: "final", message: "合成回覆" }; } },
      catalog: { async execute() { throw new Error("unused synthetic capability"); } }
    });
    const result = await runtime.startIntent("合成輸入", { planId: "plan-synthetic", currentUserText: "合成輸入", history: [] });
    assert.equal(result.final.text, "合成回覆");
    assert.equal(result.events.some((event) => event.type === "diagnostic-trace"), false);
  } finally {
    if (prior === undefined) delete process.env.NORTHSTAR_INTAKE_TRACE;
    else process.env.NORTHSTAR_INTAKE_TRACE = prior;
  }
});

test("full raw context is present only when explicit synthetic trace mode is enabled", () => {
  const context = buildContextTrace({ text: "合成輸入", history: [], syntheticTrace: true });
  assert.equal(context.syntheticContent.currentMessage, "合成輸入");
});

test("the runtime gates full context traces to explicitly enabled synthetic providers", async () => {
  for (const [providerMode, expectRaw] of [["synthetic-test", true], ["local-openai-compatible", false]]) {
    const runtime = createTestRuntime({
      model: { providerMode, async complete() { return { type: "final", message: "合成回覆" }; } },
      catalog: { async execute() { throw new Error("unused synthetic capability"); } }
    });
    const events = [];
    await runtime.startIntent("合成家庭財務輸入", {
      planId: "plan-synthetic", messageId: "message-synthetic", currentUserText: "合成家庭財務輸入",
      diagnosticTraceMode: "full-synthetic", onEvent: (event) => events.push(event)
    });
    const contextTrace = events.find((event) => event.event === "run_context");
    assert.equal(Boolean(contextTrace.context.syntheticContent), expectRaw);
  }
});

test("model usage is reported as unavailable instead of invented", () => {
  assert.deepEqual(normalizeModelUsage(undefined, "synthetic-test"), {
    status: "unavailable", providerMode: "synthetic-test"
  });
  assert.deepEqual(normalizeModelUsage({ prompt_tokens: 8, completion_tokens: 3 }, "synthetic-test"), {
    status: "available", providerMode: "synthetic-test", inputTokens: 8, outputTokens: 3, totalTokens: null
  });
});

test("trace receipts include persisted cashflow record and staging capture IDs", () => {
  const result = summarizeToolResult({ result: { type: "monthly-cashflow-save", status: "saved", records: [
    { recordId: "monthly-cashflow-synthetic", categoryId: "housing" }
  ] } });
  const captureResult = summarizeToolResult({ result: { type: "pending-monthly-cashflow-captures", status: "saved", captures: [
    { captureId: "pending-capture-synthetic", status: "pending" }
  ] } });
  assert.deepEqual(result.recordIds.recordId, ["monthly-cashflow-synthetic"]);
  assert.deepEqual(captureResult.recordIds.captureId, ["pending-capture-synthetic"]);
});

test("diagnostics allow multiple evidence-backed causes and keep unsupported attribution UNKNOWN", () => {
  const findings = diagnoseIntakeRun({
    writeRejected: true,
    versionConflict: true,
    replyMatches: false,
    acceptedRecordIds: ["fact-a"],
    reloadedRecordIds: [],
    expectedRecordCount: 1,
    actualRecordCount: 2
  });
  assert.deepEqual(findings.map(({ category }) => category), [
    "write_rejected", "version_conflict", "persistence_mismatch", "duplicate_write", "reply_mismatch"
  ]);
  assert.deepEqual(diagnoseIntakeRun({}), [{ category: "UNKNOWN", supportedBy: [] }]);
  assert.deepEqual(diagnoseIntakeRun({
    semanticMismatch: true,
    expectedInterpretation: { fieldId: "income", value: "50000" }
  }), [{ category: "UNKNOWN", supportedBy: [] }], "semantic diagnosis requires independent expected and observed interpretations");
});

test("simulated trace faults map only to evidence-backed diagnostic categories", () => {
  const fixtures = [
    [{ currentMessageIncluded: false }, "context_missing"],
    [{ toolSelected: false, expectedToolSelectionAvailable: true }, "tool_not_selected"],
    [{ parametersMismatch: true, fullSyntheticArgumentsAvailable: true }, "tool_parameter_mismatch"],
    [{ writeRejected: true }, "write_rejected"],
    [{ acceptedRecordIds: ["record-a"], reloadedRecordIds: [] }, "persistence_mismatch"],
    [{ expectedRecordCount: 1, actualRecordCount: 2 }, "duplicate_write"],
    [{ versionConflict: true }, "version_conflict"],
    [{ stepLimitReached: true }, "step_limit_exhausted"],
    [{ providerFailure: true }, "provider_error"],
    [{ replyMatches: false }, "reply_mismatch"],
    [{ canvasMatches: false }, "canvas_mismatch"],
    [{ semanticMismatch: true, expectedInterpretation: { fieldId: "income", value: "50000" }, actualInterpretation: { fieldId: "cash", value: "50000" } }, "semantic_mismatch"]
  ];
  for (const [evidence, expected] of fixtures) {
    assert.equal(diagnoseIntakeRun(evidence)[0].category, expected);
  }
  assert.deepEqual(diagnoseIntakeRun({ parametersMismatch: true, fullSyntheticArgumentsAvailable: false }), [
    { category: "UNKNOWN", supportedBy: [] }
  ]);
});

test("quota failure is distinguished from quality failure", () => {
  assert.deepEqual(diagnoseIntakeRun({ providerFailure: "quota" }), [
    { category: "provider_quota", supportedBy: ["trace.provider_failure.category=quota"] }
  ]);
});
