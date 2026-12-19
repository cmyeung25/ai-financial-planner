import assert from "node:assert/strict";
import test from "node:test";
import { createAdvisorRuntime } from "../src/advisor/runtime.mjs";
import {
  ADVISOR_CONTEXT_ACTIVATION_TOOL_ID,
  ADVISOR_SKILL_TOOL_IDS,
  ADVISOR_SKILL_CATALOG_VERSION,
  activateAuthorizedAdvisorContext,
  advisorActivationContextFingerprint,
  advisorSkillCatalog,
  enableAuthorizedToolSchemas,
  refreshAdvisorActivationContext,
  readAdvisorSkill
} from "../src/advisor/skill-catalog.mjs";
import { skillActivationV1Enabled, skillHarnessV1Enabled } from "../src/platform/skill-harness-feature.mjs";

const withSkillFlag = async (value, callback) => {
  const previous = process.env.NORTHSTAR_SKILL_HARNESS_V1;
  if (value === null) delete process.env.NORTHSTAR_SKILL_HARNESS_V1;
  else process.env.NORTHSTAR_SKILL_HARNESS_V1 = value;
  try { return await callback(); }
  finally {
    if (previous === undefined) delete process.env.NORTHSTAR_SKILL_HARNESS_V1;
    else process.env.NORTHSTAR_SKILL_HARNESS_V1 = previous;
  }
};

test("SK0 is exact opt-in and exposes a small versioned catalog with readable playbooks", async () => {
  assert.equal(skillHarnessV1Enabled({}), false);
  assert.equal(skillHarnessV1Enabled({ NORTHSTAR_SKILL_HARNESS_V1: "true" }), false);
  assert.equal(skillHarnessV1Enabled({ NORTHSTAR_SKILL_HARNESS_V1: "1" }), true);
  const catalog = advisorSkillCatalog();
  assert.deepEqual(catalog.map(({ id }) => id), ["household-cashflow", "property-planning"]);
  assert.ok(catalog.every((item) => item.version && item.description && item.availableWhen));
  const cashflow = await readAdvisorSkill("household-cashflow");
  const property = await readAdvisorSkill("property-planning");
  assert.equal(cashflow.status, "loaded");
  assert.match(cashflow.content, /成功準則/u);
  assert.match(property.content, /不自行計算權威供款/u);
  assert.equal(cashflow.persistent, false);
  assert.equal((await readAdvisorSkill("../../package.json")).status, "not_found");
});

test("tool loading is additive, bounded, atomic, and restricted to the turn's authorized IDs", () => {
  const loadedToolIds = new Set();
  const result = enableAuthorizedToolSchemas(["cashflow.get_monthly_overview"], {
    authorizedToolIds: ["cashflow.get_monthly_overview"], loadedToolIds
  });
  assert.equal(result.status, "loaded");
  assert.deepEqual([...loadedToolIds], ["cashflow.get_monthly_overview"]);
  const rejected = enableAuthorizedToolSchemas(["cashflow.get_monthly_overview", "plan.publish_revision"], {
    authorizedToolIds: ["cashflow.get_monthly_overview"], loadedToolIds
  });
  assert.equal(rejected.status, "rejected");
  assert.deepEqual(rejected.enabledToolIds, []);
  assert.deepEqual([...loadedToolIds], ["cashflow.get_monthly_overview"], "invalid mixed requests do not partially load");
  assert.equal(ADVISOR_SKILL_TOOL_IDS.length, 2);
});

test("opt-in runtime reads a skill, lazily exposes an authorized schema, and executes no skill persistence", async () => {
  await withSkillFlag("1", async () => {
    const observed = [];
    const executed = [];
    let call = 0;
    const model = {
      providerMode: "synthetic-skill-contract",
      async complete(request) {
        call += 1;
        observed.push({
          call,
          tools: request.tools.map((tool) => tool.function.name),
          directory: request.toolDirectory,
          priorResults: request.toolResults
        });
        if (call === 1) {
          assert.deepEqual(request.tools.map((tool) => tool.function.name).sort(), ["advisor_load_tools", "advisor_read_skill"]);
          return { type: "tool_call", name: "advisor.read_skill", arguments: { skillId: "household-cashflow" } };
        }
        if (call === 2) {
          assert.ok(request.toolResults.some((item) => item.name === "advisor_read_skill" &&
            item.value?.result?.content?.includes("家庭現金流工作方法")));
          return { type: "tool_call", name: "advisor.load_tools", arguments: { toolIds: ["planning.get_coverage"] } };
        }
        if (call === 3) {
          assert.ok(request.tools.some((tool) => tool.function.name === "planning_get_coverage"));
          return { type: "tool_call", name: "planning.get_coverage", arguments: {} };
        }
        assert.equal(call, 4);
        return { type: "final", message: "已讀取已授權的財務資料。" };
      }
    };
    const catalog = {
      listTools() {
        return [{ id: "planning.get_coverage", description: "Read-only plan coverage.", purpose: "Read registered coverage.",
          access: "read", confirmation: "none", inputSchema: { type: "object" } }];
      },
      async execute(id, input) {
        executed.push(id);
        assert.deepEqual(input, {});
        return { status: "ok", result: { type: "budget-coverage", status: "ok", readOnly: true } };
      }
    };
    const runtime = createAdvisorRuntime({ model, catalog });
    const result = await runtime.startIntent("請查看目前家庭收支的資料範圍。", {
      runId: "run-sk0-contract", planId: "plan-sk0-contract", history: [], onEvent() {}
    });
    assert.equal(result.final.text, "已讀取已授權的財務資料。");
    assert.deepEqual(executed, ["planning.get_coverage"]);
    assert.equal(result.toolResults.length, 3);
    assert.deepEqual(result.toolResults.map((item) => item.capabilityId), [
      "advisor.read_skill", "advisor.load_tools", "planning.get_coverage"
    ]);
    assert.equal(observed[0].directory[0].kind, "advisor-skill-catalog");
    assert.deepEqual(observed[0].tools.sort(), ["advisor_load_tools", "advisor_read_skill"]);
    assert.equal(observed[1].tools.includes("planning_get_coverage"), false);
    assert.equal(observed[2].tools.includes("planning_get_coverage"), true);
    assert.ok(observed[0].directory[1].capabilities.some((item) => item.id === "planning.get_coverage"));
  });
});

test("unauthorized tool schemas cannot be loaded and leave no write capability", async () => {
  await withSkillFlag("1", async () => {
    const calls = [];
    const model = {
      providerMode: "synthetic-skill-contract",
      async complete(request) {
        calls.push(request);
        if (calls.length === 1) return { type: "tool_call", name: "advisor.load_tools",
          arguments: { toolIds: ["plan.publish_revision"] } };
        assert.equal(request.toolResults.at(-1)?.value?.result?.status, "rejected");
        return { type: "final", message: "未有執行資料修改。" };
      }
    };
    let executeCount = 0;
    const catalog = {
      listTools: () => [{ id: "planning.get_coverage", description: "Read coverage", purpose: "Read coverage",
        access: "read", confirmation: "none", inputSchema: { type: "object" } }],
      async execute() { executeCount += 1; throw new Error("must not execute"); }
    };
    const result = await createAdvisorRuntime({ model, catalog }).startIntent("請查看收支資料覆蓋。", {
      runId: "run-sk0-denied", planId: "plan-sk0-denied", history: []
    });
    assert.equal(executeCount, 0);
    assert.equal(result.toolResults[0].result.status, "rejected");
    assert.equal(calls[1].tools.some((tool) => tool.function.name === "planning_get_coverage"), false);
  });
});

test("SK1 activation is a separate exact opt-in and atomically activates multiple skills and authorized schemas", async () => {
  assert.equal(skillActivationV1Enabled({}), false);
  assert.equal(skillActivationV1Enabled({ NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1: "true" }), false);
  assert.equal(skillActivationV1Enabled({ NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1: "1" }), true);
  assert.equal(skillHarnessV1Enabled({ NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1: "1" }), false);

  const catalog = { listTools: () => [
    { id: "cashflow.get_monthly_overview", description: "Read overview", access: "read", confirmation: "none", inputSchema: { type: "object", properties: {} } },
    { id: "finance.analyze_property_mortgage", description: "Analyze property", access: "read", confirmation: "none", inputSchema: { type: "object", properties: {} } },
    { id: "plan.publish_revision", description: "Write revision", access: "write", confirmation: "explicit-user-confirmation", inputSchema: { type: "object", properties: {} } }
  ] };
  const authorizedToolIds = ["cashflow.get_monthly_overview", "finance.analyze_property_mortgage"];
  const loadedToolIds = new Set();
  const loadedSkillVersions = new Map();
  const input = { skillIds: ["household-cashflow", "property-planning"], toolIds: authorizedToolIds,
    catalogVersion: ADVISOR_SKILL_CATALOG_VERSION, contextToken: "context-1" };
  const activate = (request) => activateAuthorizedAdvisorContext(request, {
    catalog, authorizedToolIds, loadedToolIds, loadedSkillVersions,
    availableSchemaIds: new Set(authorizedToolIds), expectedContextToken: "context-1"
  });
  const activated = await activate(input);
  assert.equal(activated.status, "activated");
  assert.deepEqual(activated.activatedSkillIds, ["household-cashflow", "property-planning"]);
  assert.deepEqual(activated.enabledToolIds, authorizedToolIds);
  assert.equal(activated.toolSchemas.length, 2);
  assert.equal(activated.skillGuidance.length, 2);
  assert.equal(activated.persistent, false);

  const repeated = await activate(input);
  assert.equal(repeated.status, "activated");
  assert.deepEqual(repeated.activatedSkillIds, []);
  assert.deepEqual(repeated.alreadyActiveSkillIds, input.skillIds);
  assert.deepEqual(repeated.enabledToolIds, []);
  assert.deepEqual(repeated.alreadyEnabledToolIds, input.toolIds);
  assert.deepEqual(repeated.skillGuidance, [], "same-turn replay must not expand guidance context twice");

  const beforeInvalid = [...loadedToolIds];
  const mixedUnauthorized = await activate({ ...input, contextToken: "context-1", toolIds: [
    "cashflow.get_monthly_overview", "plan.publish_revision"
  ] });
  assert.equal(mixedUnauthorized.status, "rejected");
  assert.equal(mixedUnauthorized.reason, "tool_not_authorized_for_this_run");
  assert.deepEqual([...loadedToolIds], beforeInvalid, "mixed valid/invalid requests remain atomic");
  assert.equal((await activate({ ...input, contextToken: "stale-context" })).reason, "stale_activation_context");
});

test("SK1 context binding invalidates loaded schemas on plan, authorization, scope, data, or schema changes", () => {
  const base = { planId: "plan-1", authorizedToolIds: ["cashflow.get_monthly_overview"],
    dataVersion: "revision-1", scopeEpoch: 0, catalogVersion: ADVISOR_SKILL_CATALOG_VERSION,
    schemaFingerprints: { "cashflow.get_monthly_overview": "schema-a" } };
  const state = { loadedToolIds: new Set(["cashflow.get_monthly_overview"]), contextToken: "context-1", contextGeneration: 0,
    bindingFingerprint: advisorActivationContextFingerprint(base) };
  const changed = [
    { ...base, planId: "plan-2" }, { ...base, authorizedToolIds: [...base.authorizedToolIds, "finance.analyze_property_mortgage"] },
    { ...base, dataVersion: "revision-2" }, { ...base, scopeEpoch: 1 },
    { ...base, schemaFingerprints: { ...base.schemaFingerprints, "cashflow.get_monthly_overview": "schema-b" } }
  ];
  for (const binding of changed) {
    state.loadedToolIds.add("cashflow.get_monthly_overview");
    const oldToken = state.contextToken;
    assert.equal(refreshAdvisorActivationContext(state, advisorActivationContextFingerprint(binding)), true);
    assert.notEqual(state.contextToken, oldToken);
    assert.deepEqual([...state.loadedToolIds], []);
  }
  assert.equal(ADVISOR_CONTEXT_ACTIVATION_TOOL_ID, "advisor.activate_context");
});

test("SK1 activation and financial tool submissions share the existing maxToolSteps cap", async () => {
  const previousActivation = process.env.NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1;
  const previousLazy = process.env.NORTHSTAR_SKILL_HARNESS_V1;
  process.env.NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1 = "1";
  delete process.env.NORTHSTAR_SKILL_HARNESS_V1;
  try {
    const calls = [];
    const runtimeEvents = [];
    let capabilityExecutions = 0;
    const catalog = {
      listTools: () => [{ id: "cashflow.get_monthly_overview", description: "Read overview", purpose: "Read overview",
        access: "read", confirmation: "none", inputSchema: { type: "object" } }],
      async execute() { capabilityExecutions += 1; return { status: "ok", result: { type: "monthly-cashflow-overview" } }; }
    };
    const model = { providerMode: "synthetic-skill-activation", async complete(request) {
      calls.push(request);
      if (calls.length <= 10) {
        if (calls.length === 1) assert.deepEqual(request.tools.map((tool) => tool.function.name), ["advisor_activate_context"]);
        const descriptor = request.toolDirectory.find((item) => item.kind === "advisor-context-activation");
        return { type: "tool_call", name: "advisor.activate_context", arguments: {
          skillIds: ["household-cashflow"], toolIds: ["cashflow.get_monthly_overview"],
          catalogVersion: descriptor.catalogVersion, contextToken: descriptor.contextToken
        } };
      }
      assert.ok(request.tools.some((tool) => tool.function.name === "cashflow_get_monthly_overview"));
      return { type: "tool_call", name: "cashflow.get_monthly_overview", arguments: {} };
    } };
    const runtime = createAdvisorRuntime({ model, catalog });
    await assert.rejects(runtime.startIntent("請查看目前家庭收支概覽。", {
      runId: "run-sk1-cap", planId: "plan-sk1-cap", history: [], onEvent: (event) => runtimeEvents.push(event)
    }), /步驟太多/u);
    assert.equal(capabilityExecutions, 0, "ten activation tool operations consume the existing cap; the finance tool cannot execute on step 11");
    assert.equal(calls.length, 11);
    assert.equal(runtimeEvents.filter((event) => event.type === "diagnostic-trace" && event.event === "tool_call_submitted" &&
      event.capabilityId === ADVISOR_CONTEXT_ACTIVATION_TOOL_ID).length, 10);
    assert.ok(runtimeEvents.some((event) => event.type === "diagnostic-trace" && event.event === "tool_step_limit_exceeded"));
  } finally {
    if (previousActivation === undefined) delete process.env.NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1;
    else process.env.NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1 = previousActivation;
    if (previousLazy === undefined) delete process.env.NORTHSTAR_SKILL_HARNESS_V1;
    else process.env.NORTHSTAR_SKILL_HARNESS_V1 = previousLazy;
  }
});
