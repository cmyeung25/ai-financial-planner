import test from "node:test";
import assert from "node:assert/strict";
import { planContract, interactiveQuestionsEnabled } from "../src/advisor/execution-plan.mjs";
import { composeQuestionInteraction } from "../src/advisor/interactive-questions.mjs";
import { createAdvisorRuntime } from "../src/advisor/runtime.mjs";
import { createLocalStore } from "../src/persistence/local-store.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("question proposals are opt-in, typed and platform composed", () => {
  const previous = process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1;
  try {
    delete process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1;
    assert.equal(interactiveQuestionsEnabled(), false);
    assert.ok(!planContract([], 10).tools.some(t => t.function.name === "advisor_ask_user"));
    process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1 = "1";
    const contract = planContract([], 10);
    assert.ok(contract.tools.some(t => t.function.name === "advisor_ask_user"));
    const result = contract.parse({name:"advisor_ask_user",arguments:{topics:["goal"],reason:"start"}});
    assert.equal(result.interaction.questions[0].kind, "multi");
    assert.ok(result.narrative);
    assert.equal(result.interaction.questions[0].options[0].optionId, "cashflow");
    assert.ok(result.interaction.questions[0].options.some(o => o.optionId === "investment"));
    assert.equal(contract.parse({name:"advisor_ask_user",arguments:{topics:["goal"],reason:"start",html:"<b>"}}), null);
    assert.equal(contract.parse({name:"advisor_ask_user",arguments:{topics:["goal","goal"],reason:"start"}}), null);
    assert.equal(composeQuestionInteraction(["income"], "start"), null);
    assert.equal(planContract([], 0).parse({name:"advisor_ask_user",arguments:{topics:["goal"],reason:"start"}}), null);
  } finally {
    if (previous === undefined) delete process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1;
    else process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1 = previous;
  }
});

test("a plan may group follow-up questions without adding a tool step", () => {
  const previous = process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1;
  try {
    process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1 = "1";
    const contract = planContract(["planning.get_coverage"], 10);
    const steps = contract.parse({name:"advisor_execute_plan",arguments:{
      steps:[{tool:"planning.get_coverage",input:{}}],
      questions:{topics:["income","incomePeriod"],reason:"income"}
    }});
    assert.equal(steps.length, 1);
    assert.equal(steps[0].name, "planning.get_coverage");
    assert.deepEqual(steps.interaction.questions.map(q => q.kind), ["text","single"]);
    assert.ok(steps.narrative);
  } finally {
    if (previous === undefined) delete process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1;
    else process.env.NORTHSTAR_INTERACTIVE_QUESTIONS_V1 = previous;
  }
});

test("Execution Plan delivers a platform question without a second model call or financial write", async t => {
  const env = {
    NORTHSTAR_EXECUTION_PLAN_V1:"1", NORTHSTAR_HARNESS_MINIMAL_CONTEXT:"1",
    NORTHSTAR_HARNESS_RELIABILITY_V1:"1", NORTHSTAR_COMPACT_ADVISOR:"1",
    NORTHSTAR_ADVISOR_ANSWER:"1", NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2:"1",
    NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE:"shadow", NORTHSTAR_G03_A1_REPLY_CONTRACT:"strict",
    NORTHSTAR_SKILL_HARNESS_V1:"0", NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1:"0",
    NORTHSTAR_INTERACTIVE_QUESTIONS_V1:"1"
  };
  const previous = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env, env);
  t.after(() => { for (const [k,v] of Object.entries(previous)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }});
  const dir = await mkdtemp(path.join(tmpdir(), "northstar-question-model-"));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const store = await createLocalStore(dir);
  const conversationId = "conversation-question-model";
  const catalog = createCapabilityCatalog({store,getActiveConversationId:()=>conversationId});
  let calls = 0;
  const runtime = createAdvisorRuntime({catalog,model:{providerMode:"synthetic-scripted-test",
    async complete({phase,tools}) {
      calls++;
      assert.equal(phase, "execution_plan");
      assert.ok(tools.some(t=>t.function.name==="advisor_ask_user"));
      return {type:"tool_call",name:"advisor_ask_user",arguments:{topics:["goal"],reason:"start"}};
    }}});
  const text = "我唔知由邊度開始";
  const result = await runtime.startIntent(text,{planId:"plan-local-default",conversationId,
    messageId:"message-question-model",currentUserText:text,dataVersionBefore:null,history:[]});
  assert.equal(calls,1);
  assert.equal(result.final.interaction.questions[0].kind,"multi");
  assert.ok(result.final.interaction.questions[0].options.some(o=>o.optionId==="investment"));
  assert.match(result.final.text,/目標/);
  assert.equal(result.toolResults.length,0);
  assert.equal((await store.getSnapshot()).plan.revisionNumber,0);
});

test("Execution Plan preserves a verified write and attaches a grouped follow-up", async t => {
  const env = {
    NORTHSTAR_EXECUTION_PLAN_V1:"1", NORTHSTAR_HARNESS_MINIMAL_CONTEXT:"1",
    NORTHSTAR_HARNESS_RELIABILITY_V1:"1", NORTHSTAR_COMPACT_ADVISOR:"1",
    NORTHSTAR_ADVISOR_ANSWER:"1", NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2:"1",
    NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE:"shadow", NORTHSTAR_G03_A1_REPLY_CONTRACT:"strict",
    NORTHSTAR_SKILL_HARNESS_V1:"0", NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1:"0",
    NORTHSTAR_ADVISOR_AUTONOMY_V5:"1",
    NORTHSTAR_INTERACTIVE_QUESTIONS_V1:"1"
  };
  const previous = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]));
  Object.assign(process.env, env);
  t.after(() => { for (const [k,v] of Object.entries(previous)) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }});
  const dir = await mkdtemp(path.join(tmpdir(), "northstar-question-write-"));
  t.after(() => rm(dir, {recursive:true,force:true}));
  const store = await createLocalStore(dir), conversationId = "conversation-question-write";
  const catalog = createCapabilityCatalog({store,getActiveConversationId:()=>conversationId});
  const text = "我每月收入 HKD 23400";
  let calls = 0;
  const runtime = createAdvisorRuntime({catalog,model:{providerMode:"synthetic-scripted-test",
    async complete({phase}) {
      calls++;
      assert.equal(phase, "execution_plan");
      return {type:"tool_call",name:"advisor_execute_plan",arguments:{
        steps:[{tool:"financial_facts.prepare_batch",input:{facts:[
          {fieldId:"as_is_monthly_income_self",sourceExcerpt:text}
        ]}}],
        questions:{topics:["cash"],reason:"cash"}
      }};
    }}});
  const result = await runtime.startIntent(text,{planId:"plan-local-default",conversationId,
    messageId:"message-question-write",currentUserText:text,dataVersionBefore:null,history:[]});
  assert.equal(calls,1);
  assert.equal(result.final.interaction.questions[0].topic,"cash");
  assert.ok(result.final.interaction.narrative);
  assert.equal(result.toolResults[0].status,"ok");
  assert.equal((await store.getSnapshot()).planning.financialFacts.length,1);
});
