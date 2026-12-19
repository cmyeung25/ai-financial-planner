import { randomUUID } from "node:crypto";

const kinds = new Set(["single", "multi", "text"]);
const topics = new Set(["goal", "currency", "income", "incomePeriod", "cash"]);
const validKey = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,64}$/u.test(value);
const id = (prefix) => prefix + "-" + randomUUID();
const validId = (value, prefix) => typeof value === "string" && new RegExp("^" + prefix + "-[0-9a-f-]{36}$", "u").test(value);
const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max &&
  !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);

function validQuestions(questions) {
  if (!Array.isArray(questions) || questions.length < 1 || questions.length > 4) return false;
  const ids = new Set();
  return questions.every(q => {
    if (!q || (q.topic !== undefined && !topics.has(q.topic)) || !validId(q.questionId, "question") || !validId(q.scopeId, "scope") || ids.has(q.questionId) || !text(q.prompt, 300) ||
        !kinds.has(q.kind) || typeof q.allowSkip !== "boolean" || !Array.isArray(q.options)) return false;
    ids.add(q.questionId);
    const options = new Set();
    return (q.kind === "text" ? q.options.length === 0 : q.options.length >= 2 && q.options.length <= 12) &&
      q.options.every(o => o && (o.optionKey === undefined || validKey(o.optionKey)) && validId(o.optionId, "option") && !options.has(o.optionId) &&
        options.add(o.optionId) && text(o.label, 150));
  });
}

export function createQuestionSession(questions, { planId, conversationId, assistantMessageId, financialRevision = null }) {
  if (!Array.isArray(questions)) throw new TypeError("Invalid questions");
  const normalized = questions.map(q => ({
    questionId: id("question"), scopeId: id("scope"), ...(topics.has(q.topic) ? { topic: q.topic } : {}),
    prompt: q.prompt, kind: q.kind, allowSkip: q.allowSkip === true,
    options: (q.options ?? []).map(o => ({ optionId: id("option"), label: o.label,
      ...(validKey(o.optionId) ? { optionKey: o.optionId } : {}) }))
  }));
  if (!validQuestions(normalized)) throw new TypeError("Invalid questions");
  return { version: 1, sessionId: id("question-session"), planId, conversationId, assistantMessageId,
    financialRevision, revision: 1, status: "pending", questions: normalized, answers: {}, submissions: {} };
}

export function publicQuestionSession(session, { messages, financialRevision } = {}) {
  if (!session) return undefined;
  const { submissions, ...visible } = session;
  const latest = messages?.at(-1);
  const submission = session.status !== "cancelled" && latest?.role === "user" &&
    Object.values(submissions).find(s => s.turnId === latest.turnId);
  return { ...visible, stale: financialRevision !== undefined && session.financialRevision !== financialRevision,
    resume: submission ? { userText: submission.userText, turnId: submission.turnId } : null };
}

export function validQuestionSession(s, { planId, conversationId, assistantMessageId }) {
  return !!s && s.version === 1 && validId(s.sessionId, "question-session") && s.planId === planId &&
    s.conversationId === conversationId && s.assistantMessageId === assistantMessageId &&
    (s.financialRevision === null || typeof s.financialRevision === "string") &&
    Number.isSafeInteger(s.revision) && s.revision >= 1 && ["pending", "partial", "answered", "cancelled"].includes(s.status) &&
    validQuestions(s.questions) && s.answers !== null && typeof s.answers === "object" && !Array.isArray(s.answers) &&
    s.submissions !== null && typeof s.submissions === "object" && !Array.isArray(s.submissions);
}

// Called only inside the conversation store mutation. The returned text remains ordinary user input.
export function applyQuestionSubmission(session, input) {
  const { expectedRevision, submissionId, answers, action } = input;
  if (typeof submissionId !== "string" || !/^submission-[0-9a-f-]{36}$/u.test(submissionId))
    throw new TypeError("Invalid submission identifier");
  const fingerprint = JSON.stringify({ expectedRevision, answers, action });
  const previous = session.submissions[submissionId];
  if (previous) {
    if (previous.fingerprint !== fingerprint) throw new Error("Question submission conflict");
    return { replayed: true, userText: previous.userText, turnId: previous.turnId };
  }
  if (expectedRevision !== session.revision || !["pending", "partial"].includes(session.status))
    throw new Error("Question session is stale");
  if (action === "cancel") {
    if (answers !== undefined) throw new TypeError("Invalid cancellation");
    session.status = "cancelled";
    session.revision++;
    session.submissions[submissionId] = { fingerprint, userText: null, turnId: null };
    return { replayed: false, userText: null, turnId: null };
  }
  if (action !== undefined || !Array.isArray(answers) || !answers.length || answers.length > session.questions.length)
    throw new TypeError("Invalid answers");
  const used = new Set();
  const entries = answers.map(answer => {
    const q = session.questions.find(q => q.questionId === answer?.questionId);
    if (!q || used.has(q.questionId) || Object.hasOwn(session.answers, q.questionId)) throw new Error("Question answer is stale");
    if (answer.scopeId !== undefined && answer.scopeId !== q.scopeId) throw new Error("Question scope is stale");
    used.add(q.questionId);
    if (answer.action === "skip") {
      if (!q.allowSkip || answer.text !== undefined || answer.optionIds !== undefined) throw new TypeError("Invalid skip");
      return [q, { action: "skip" }, "略過"];
    }
    if (answer.action !== undefined) throw new TypeError("Invalid answer");
    if (answer.text !== undefined) {
      if (answer.optionIds !== undefined || !text(answer.text, 1000)) throw new TypeError("Invalid text");
      return [q, { text: answer.text.trim() }, answer.text.trim()];
    }
    if (q.kind === "text" || !Array.isArray(answer.optionIds) || !answer.optionIds.length ||
        (q.kind === "single" && answer.optionIds.length !== 1) || new Set(answer.optionIds).size !== answer.optionIds.length)
      throw new TypeError("Invalid selection");
    const selected = answer.optionIds.map(optionId => q.options.find(o => o.optionId === optionId));
    if (selected.some(o => !o)) throw new TypeError("Unknown option");
    return [q, { optionIds: [...answer.optionIds] }, selected.map(o => o.label).join("、")];
  });
  for (const [q, value] of entries) session.answers[q.questionId] = value;
  session.status = Object.keys(session.answers).length === session.questions.length ? "answered" : "partial";
  session.revision++;
  const userText = entries.map(([q, , value]) => q.prompt + "：" + value).join("\n");
  if (userText.length > 1200) throw new TypeError("Answer is too long");
  const turnId = "conversation-turn-" + randomUUID();
  session.submissions[submissionId] = { fingerprint, userText, turnId };
  return { replayed: false, userText, turnId };
}
