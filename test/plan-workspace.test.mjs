import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createPlanWorkspace } from "../src/persistence/plan-workspace.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const temporaryRoot = path.join(rootDirectory, ".test-data");

test("local operation index survives reopen, stays outside history, and follows plan and conversation deletion", async t=>{
  await mkdir(temporaryRoot,{recursive:true});
  const directory=await mkdtemp(path.join(temporaryRoot,"audit-roundtrip-"));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  let w=await createPlanWorkspace(directory);
  const plan=w.getActivePlanId(),name=w.getActivePlanName(),conversation=w.getActiveConversationId();
  const user=await w.startConversationTurn("交通 HKD 690");
  const answer=await w.appendConversationAssistant("合成核對回覆",{turnId:user.turnId,contextIncluded:true,terminalStatus:"completed"});
  const audit={messageId:user.messageId,revisionBefore:null,revisionAfter:null,entries:[],
    observations:[{start:3,end:10,status:"unmatched",amountMinor:"69000"}],sourceExcerpt:"交通 HKD 690"};
  const append=()=>w.recordConversationAudit(plan,conversation,answer.message.messageId,audit);
  const row=await append();
  assert.deepEqual(await append(),row);
  await assert.rejects(w.recordConversationAudit(plan,conversation,answer.message.messageId,{...audit,observations:[]}));
  await assert.rejects(w.recordConversationAudit(plan,conversation,answer.message.messageId,{...audit,messageId:answer.message.messageId}));
  const file=path.join(directory,"northstar-advisor-audits",conversation+".json");
  const original=await readFile(file,"utf8");
  assert.doesNotMatch(original,/交通|HKD|sourceExcerpt|amountMinor|合成核對/);
  w=await createPlanWorkspace(directory);
  assert.deepEqual((await w.getConversationWithAudits()).operationAudits,[row]);
  assert.doesNotMatch(JSON.stringify(await w.getConversationModelHistory()),/observations|unmatched/);
  const other=await w.createPlan("隔離對照計劃");
  await w.activatePlan(other.planId);
  await assert.rejects(append());
  assert.equal((await w.getConversationWithAudits()).operationAudits,undefined);
  await w.activatePlan(plan);
  await writeFile(file,"invalid");
  assert.equal((await w.getConversationWithAudits()).auditUnavailable,true);
  assert.equal((await w.getConversationMessages()).at(-1).content,"合成核對回覆");
  await writeFile(file,original);
  await w.deleteConversation(conversation);
  await assert.rejects(readFile(file),{code:"ENOENT"});
  const next=await w.startConversationTurn("第二段合成對話");
  const reply=await w.appendConversationAssistant("第二段回覆",{turnId:next.turnId,terminalStatus:"completed"});
  await w.recordConversationAudit(plan,w.getActiveConversationId(),reply.message.messageId,
    {...audit,messageId:next.messageId,observations:[]});
  await w.resetPlan(plan,name);
  await assert.rejects(readFile(path.join(directory,"northstar-advisor-audits",next.conversationId+".json")),{code:"ENOENT"});
});

test("reset clears the active plan and preserves its identity and other plans", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "plan-reset-"));
  try {
    const workspace = await createPlanWorkspace(directory);
    const originalPlanId = workspace.getActivePlanId();
    const originalName = workspace.getActivePlanName();
    const originalConversationId = workspace.getActiveConversationId();
    const first = await workspace.startConversationTurn("合成測試對話");
    assert.notEqual(first.messageId, first.turnId);
    assert.equal((await workspace.getConversationMessages()).find((message) => message.turnId === first.turnId).messageId, first.messageId);
    await workspace.appendConversationAssistant("合成回覆", { turnId: first.turnId, contextIncluded: true });
    await workspace.addPlanMemory({ kind: "preference", content: "合成測試記憶" });
    const saved = await workspace.store.commitBudget({
      candidateId: "synthetic-reset-budget", payloadHash: "a".repeat(64),
      expectedRevisionId: null,
      values: [{ fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" }]
    });
    assert.equal(saved.status, "ok");
    const other = await workspace.createPlan("合成保留計劃");
    await workspace.activatePlan(other.planId);
    const second = await workspace.startConversationTurn("另一計劃的合成對話");
    await workspace.appendConversationAssistant("另一計劃的合成回覆", { turnId: second.turnId, contextIncluded: true });
    await workspace.activatePlan(originalPlanId);
    await assert.rejects(workspace.resetPlan(originalPlanId, "錯誤名稱"), /不相符/u);
    assert.equal((await workspace.getConversationModelHistory()).length, 2);
    await workspace.resetPlan(originalPlanId, originalName);
    const reopened = await createPlanWorkspace(directory);
    assert.equal(reopened.getActivePlanId(), originalPlanId);
    assert.equal(reopened.getActivePlanName(), originalName);
    assert.notEqual(reopened.getActiveConversationId(), originalConversationId);
    assert.equal((await reopened.getConversationModelHistory()).length, 0);
    assert.deepEqual(await reopened.getPlanMemory(), []);
    assert.equal((await reopened.store.getSnapshot()).facts.monthly_income, undefined);
    await reopened.activatePlan(other.planId);
    assert.equal((await reopened.getConversationModelHistory())[0].content, "另一計劃的合成對話");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("plans isolate financial data, conversations, and shared plan memory across restart", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "plan-workspace-isolation-"));
  try {
    const workspace = await createPlanWorkspace(directory);
    const defaultPlanId = workspace.getActivePlanId();
    const initialConversationId = workspace.getActiveConversationId();
    const firstTurn = await workspace.startConversationTurn("我希望之後討論搬屋的選擇。");
    await workspace.appendConversationAssistant("收到，我會保留這次討論。", {
      turnId: firstTurn.turnId, contextIncluded: true
    });
    const preference = await workspace.addPlanMemory({
      kind: "preference", content: "做比較時先說明每個方案的限制。", sourceConversationId: initialConversationId
    });
    const initialHistory = await workspace.getConversationModelHistory();
    assert.deepEqual(initialHistory.map(({ role }) => role), ["user", "assistant"]);

    const saved = await workspace.store.commitBudget({
      candidateId: "synthetic-plan-isolation-budget",
      payloadHash: "a".repeat(64),
      expectedRevisionId: null,
      values: [{ fieldId: "monthly_income", amountCents: "8000000", certainty: "estimate" }]
    });
    assert.equal(saved.status, "ok");

    const secondConversation = await workspace.createConversation("退休方向");
    assert.equal((await workspace.getConversationModelHistory()).length, 0,
      "a new conversation does not inherit another transcript");
    const temporaryContext = await workspace.addPlanMemory({ kind: "context", content: "暫存測試用的生活背景。" });
    const updatedPreference = await workspace.updatePlanMemory(preference.memoryId, {
      kind: "preference", content: "做比較時先解釋假設和限制。"
    });
    assert.equal(updatedPreference.content, "做比較時先解釋假設和限制。");
    await workspace.removePlanMemory(temporaryContext.memoryId);
    await workspace.addPlanMemory({ kind: "context", content: "目前優先照顧日常現金安排。" });
    assert.equal((await workspace.getPlanMemory()).length, 2,
      "confirmed Plan Memory is shared across conversations in this Plan");
    await workspace.activateConversation(initialConversationId);
    assert.equal((await workspace.getConversationModelHistory()).length, 2);
    await workspace.renameConversation(secondConversation.conversationId, "退休生活探索");

    const newPlan = await workspace.createPlan("合成計劃 B");
    assert.equal(newPlan.revisionNumber, 0);
    assert.equal(newPlan.goalCount, 0);
    assert.equal(newPlan.reviewSessionCount, 1, "a new Plan starts with one initial review");
    assert.equal(newPlan.conversationCount, 1);
    assert.equal(newPlan.memoryCount, 0);

    assert.equal(await workspace.activatePlan(newPlan.planId), true);
    assert.equal(workspace.getActivePlanId(), newPlan.planId);
    assert.equal((await workspace.store.getSnapshot()).facts.monthly_income, undefined,
      "a new Plan starts without the prior Plan's financial facts");
    assert.equal((await workspace.listConversations()).conversations.length, 1);
    assert.equal((await workspace.getPlanMemory()).length, 0);
    await assert.rejects(workspace.addPlanMemory({
      kind: "context", content: "不應跨計劃連結對話。", sourceConversationId: initialConversationId
    }), /記憶來源不屬於目前計劃/u);

    const reopened = await createPlanWorkspace(directory);
    assert.equal(reopened.getActivePlanId(), newPlan.planId);
    assert.equal((await reopened.store.getSnapshot()).plan.revisionNumber, 0);
    assert.equal((await reopened.listConversations()).conversations.length, 1);
    assert.equal((await reopened.getPlanMemory()).length, 0);
    assert.equal(await reopened.activatePlan(defaultPlanId), true);
    assert.equal((await reopened.store.getSnapshot()).facts.monthly_income.amountCents, "8000000");
    assert.deepEqual((await reopened.getPlanMemory()).map(({ kind, content }) => [kind, content]), [
      ["preference", "做比較時先解釋假設和限制。"],
      ["context", "目前優先照顧日常現金安排。"]
    ]);
    assert.equal((await reopened.listConversations()).conversations.length, 2);
    assert.equal((await reopened.listConversations()).conversations.find((item) => item.conversationId === secondConversation.conversationId).title,
      "退休生活探索");

    const backup = await reopened.store.createBackup();
    assert.equal(Object.hasOwn(backup.payload, "conversations"), false);
    assert.equal(Object.hasOwn(backup.payload, "memory"), false);
    const planFiles = await readFile(path.join(directory, "northstar-plans.json"), "utf8");
    assert.ok(planFiles.includes(newPlan.planId));
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("terminal assistant status and message ID survive a conversation-store restart", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "terminal-conversation-restart-"));
  try {
    const workspace = await createPlanWorkspace(directory);
    const turn = await workspace.startConversationTurn("合成測試：讀取後遇到 Provider incomplete");
    const final = await workspace.appendConversationAssistant("合成狀態：未完整完成，保存狀態未能核實。", {
      turnId: turn.turnId, contextIncluded: true, terminalStatus: "incomplete"
    });
    assert.match(final.message.messageId, /^message-/u);
    const reopened = await createPlanWorkspace(directory);
    const readback = (await reopened.getConversationMessages()).find((message) => message.turnId === turn.turnId && message.role === "assistant");
    assert.equal(readback.messageId, final.message.messageId);
    assert.equal(readback.content, final.message.content);
    assert.equal(readback.terminalStatus, "incomplete");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("conversation schema v2 migrates messages with an unknown legacy terminal status", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "terminal-conversation-v2-migration-"));
  try {
    const workspace = await createPlanWorkspace(directory);
    const firstTurn = await workspace.startConversationTurn("合成舊對話回合");
    await workspace.appendConversationAssistant("舊版回覆。", { turnId: firstTurn.turnId, contextIncluded: true });
    const collectionPath = path.join(directory, "northstar-conversations.json");
    const collection = JSON.parse(await readFile(collectionPath, "utf8"));
    collection.schemaVersion = "northstar-plan-conversations-2";
    for (const conversation of collection.conversations) {
      for (const message of conversation.messages) delete message.terminalStatus;
    }
    await writeFile(collectionPath, JSON.stringify(collection, null, 2) + "\n", "utf8");
    const reopened = await createPlanWorkspace(directory);
    const migrated = JSON.parse(await readFile(collectionPath, "utf8"));
    assert.equal(migrated.schemaVersion, "northstar-plan-conversations-3");
    assert.ok(migrated.conversations.flatMap((conversation) => conversation.messages).every((message) => message.terminalStatus === null));
    const secondTurn = await reopened.startConversationTurn("合成新版回合");
    await reopened.appendConversationAssistant("完成。", { turnId: secondTurn.turnId, contextIncluded: true, terminalStatus: "completed" });
    assert.equal((await reopened.getConversationMessages()).find((message) => message.turnId === secondTurn.turnId && message.role === "assistant").terminalStatus,
      "completed");
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});

test("the legacy single-conversation file migrates without being deleted", async () => {
  await mkdir(temporaryRoot, { recursive: true });
  const directory = await mkdtemp(path.join(temporaryRoot, "legacy-conversation-migration-"));
  const timestamp = "2026-11-19T00:00:00.000Z";
  const legacy = {
    schemaVersion: "northstar-plan-conversation-1",
    planId: "plan-local-default",
    updatedAt: timestamp,
    messages: [
      { messageId: "message-00000000-0000-4000-8000-000000000001", turnId: "conversation-turn-00000000-0000-4000-8000-000000000001", role: "user", content: "我想重新檢視家庭財務安排。", createdAt: timestamp, contextIncluded: true },
      { messageId: "message-00000000-0000-4000-8000-000000000002", turnId: "conversation-turn-00000000-0000-4000-8000-000000000001", role: "assistant", content: "可以先由你最關心的事情開始。", createdAt: timestamp, contextIncluded: true }
    ]
  };
  try {
    await writeFile(path.join(directory, "northstar-conversation.json"), JSON.stringify(legacy, null, 2) + "\n", "utf8");
    const workspace = await createPlanWorkspace(directory);
    const conversations = await workspace.listConversations();
    assert.equal(conversations.conversations.length, 1);
    assert.equal((await workspace.getConversationMessages()).length, 2);
    assert.deepEqual((await workspace.getConversationModelHistory()).map(({ content }) => content), legacy.messages.map(({ content }) => content));
    const snapshot = await workspace.store.getSnapshot();
    assert.equal(snapshot.planning.reviewSessions[0].conversationIds[0], workspace.getActiveConversationId());
    assert.deepEqual(JSON.parse(await readFile(path.join(directory, "northstar-conversation.json"), "utf8")), legacy,
      "migration retains the source file");
    assert.ok(await readFile(path.join(directory, "northstar-conversations.json"), "utf8"));
  } finally {
    const resolvedRoot = path.resolve(temporaryRoot) + path.sep;
    const resolvedDirectory = path.resolve(directory);
    if (resolvedDirectory.startsWith(resolvedRoot)) await rm(resolvedDirectory, { recursive: true, force: true });
  }
});
