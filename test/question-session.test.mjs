import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createConversationStore } from "../src/persistence/conversation-store.mjs";

const questions = [
  { prompt: "選擇目標", kind: "single", allowSkip: true, options: [{ label: "收支" }, { label: "置業" }] },
  { prompt: "選擇項目", kind: "multi", allowSkip: false, options: [{ label: "收入" }, { label: "現金" }] },
  { prompt: "補充資料", kind: "text", allowSkip: true, options: [] }
];

async function setup(t) {
  const dir = await mkdtemp(path.join(tmpdir(), "northstar-questions-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = await createConversationStore(dir, "plan-test");
  const started = await store.startTurn("請協助規劃");
  const saved = await store.appendAssistant("可以先了解你的目標。", {
    turnId: started.turnId, contextIncluded: true, terminalStatus: "completed", questionSession: questions
  });
  const session = saved.message.questionSession;
  const input = { planId: "plan-test", conversationId: started.conversationId,
    assistantMessageId: saved.message.messageId, sessionId: session.sessionId, expectedRevision: 1,
    submissionId: "submission-" + randomUUID() };
  return { dir, store, session, input };
}

test("partial answers, replay and reload preserve linked user turns", async t => {
  const { dir, store, session, input } = await setup(t);
  const [single, multi, free] = session.questions;
  const first = { ...input, answers: [{ questionId: single.questionId, optionIds: [single.options[0].optionId] }] };
  const partial = await store.respondToQuestions(first);
  assert.equal(partial.session.status, "partial");
  assert.equal(partial.userText, "選擇目標：收支");
  assert.equal((await store.respondToQuestions(first)).turnId, partial.turnId);
  await assert.rejects(store.respondToQuestions({ ...first, answers: [{ questionId: single.questionId, action: "skip" }] }));
  await assert.rejects(store.respondToQuestions({ ...first, submissionId: "submission-" + randomUUID() }));
  const completed = await store.respondToQuestions({ ...input, expectedRevision: 2, submissionId: "submission-" + randomUUID(),
    answers: [{ questionId: multi.questionId, optionIds: multi.options.map(o => o.optionId) },
      { questionId: free.questionId, text: "只想了解現況" }] });
  assert.equal(completed.session.status, "answered");
  const reopened = await createConversationStore(dir, "plan-test");
  const messages = await reopened.getMessages();
  assert.equal(messages.length, 4);
  assert.equal(messages[1].questionSession.status, "answered");
  assert.equal(messages[2].turnId, partial.turnId);
  assert.equal(messages[3].turnId, completed.turnId);
});

test("scope, skip, cancel and invalid option checks", async t => {
  const { store, session, input } = await setup(t);
  const q = session.questions[0];
  await assert.rejects(store.respondToQuestions({ ...input, planId: "other", action: "cancel" }));
  await assert.rejects(store.respondToQuestions({ ...input, conversationId: "other", action: "cancel" }));
  await assert.rejects(store.respondToQuestions({ ...input, answers: [{ questionId: q.questionId, optionIds: ["bad"] }] }));
  const skipped = await store.respondToQuestions({ ...input, answers: [{ questionId: q.questionId, action: "skip" }] });
  assert.equal(skipped.session.status, "partial");
  const cancelled = await store.respondToQuestions({ ...input, expectedRevision: 2,
    submissionId: "submission-" + randomUUID(), action: "cancel" });
  assert.equal(cancelled.session.status, "cancelled");
  assert.equal(cancelled.turnId, null);
  assert.equal((await store.getMessages()).length, 3);
});

test("failed and invalid assistant appends cannot create phantom questions", async t => {
  const { store } = await setup(t);
  const started = await store.startTurn("再問一次");
  await assert.rejects(store.appendAssistant("未完成", { turnId: started.turnId, terminalStatus: "incomplete", questionSession: questions }));
  await assert.rejects(store.appendAssistant("問題", { turnId: started.turnId, terminalStatus: "completed", questionSession: [] }));
  assert.equal((await store.getMessages()).length, 3);
});

test("financial revision changes reject new answers and public sessions hide submission data", async t => {
  const { store, session, input } = await setup(t);
  const answer = { ...input, answers: [{ questionId: session.questions[0].questionId,
    optionIds: [session.questions[0].options[0].optionId] }] };
  await assert.rejects(store.respondToQuestions(answer, { financialRevision: "rev-new" }), /revision/);
  const saved = await store.respondToQuestions(answer, { financialRevision: null });
  const { publicQuestionSession } = await import("../src/platform/question-session.mjs");
  assert.equal(publicQuestionSession(saved.session).submissions, undefined);
  assert.equal(saved.session.status, "partial");
});

test("cancelled partial sessions cannot resume their unstarted answer", async t => {
  const {store, session, input} = await setup(t);
  const saved = await store.respondToQuestions({...input,answers:[{
    questionId:session.questions[0].questionId, text:"退休"
  }]});
  const closed = await store.respondToQuestions({...input, action:"cancel",
    expectedRevision:saved.session.revision, submissionId:"submission-"+crypto.randomUUID()});
  const {publicQuestionSession} = await import("../src/platform/question-session.mjs");
  assert.equal(publicQuestionSession(closed.session,{messages:await store.getMessages()}).resume,null);
});

test("stale sessions can be cancelled and unstarted answers expose resume only until reply", async t => {
  const { dir, store, session, input } = await setup(t);
  const q = session.questions[0];
  const saved = await store.respondToQuestions({ ...input, answers: [{ questionId: q.questionId, scopeId: q.scopeId,
    optionIds: [q.options[0].optionId] }] }, { financialRevision: null });
  const { publicQuestionSession } = await import("../src/platform/question-session.mjs");
  const reopened = await createConversationStore(dir, "plan-test");
  const messages = await reopened.getMessages();
  const visible = publicQuestionSession(saved.session, { messages, financialRevision: "rev-new" });
  assert.equal(visible.stale, true);
  assert.deepEqual(visible.resume, { userText: saved.userText, turnId: saved.turnId });
  await reopened.appendAssistant("已收到。", { turnId: saved.turnId, contextIncluded: true, terminalStatus: "completed" });
  assert.equal(publicQuestionSession(saved.session, { messages: await reopened.getMessages(), financialRevision: null }).resume, null);
  const cancelled = await reopened.respondToQuestions({ ...input, expectedRevision: 2,
    submissionId: "submission-" + randomUUID(), action: "cancel" }, { financialRevision: "rev-new" });
  assert.equal(cancelled.session.status, "cancelled");
});

test("catalog keys survive persistence and mismatched scope is rejected", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "northstar-questions-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = await createConversationStore(dir, "plan-test");
  const started = await store.startTurn("規劃目標");
  const { message } = await store.appendAssistant("先選目標。", { turnId: started.turnId, terminalStatus: "completed",
    questionSession: [{ topic: "goal", prompt: "目標", kind: "single", allowSkip: true,
      options: [{ optionId: "cashflow", label: "收支" }, { optionId: "housing", label: "住屋" }] }] });
  const q = message.questionSession.questions[0];
  assert.equal(q.topic, "goal");
  assert.equal(q.options[0].optionKey, "cashflow");
  await assert.rejects(store.respondToQuestions({ planId: "plan-test", conversationId: started.conversationId,
    assistantMessageId: message.messageId, sessionId: message.questionSession.sessionId, expectedRevision: 1,
    submissionId: "submission-" + randomUUID(), answers: [{ questionId: q.questionId, scopeId: "wrong",
      optionIds: [q.options[0].optionId] }] }), /scope/);
});
