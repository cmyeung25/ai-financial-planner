import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createQuestionSession, validQuestionSession, applyQuestionSubmission } from "../platform/question-session.mjs";

const CONVERSATION_SCHEMA = "northstar-plan-conversations-3";
const PREVIOUS_CONVERSATION_SCHEMA = "northstar-plan-conversations-2";
const LEGACY_COLLECTION_SCHEMA = "northstar-plan-conversations-1";
const MAX_ACTIVE_CONVERSATIONS = 500;
const MAX_CONVERSATION_RECORDS = 5_500;
const DELETED_CONVERSATION_TITLE = "已刪除的對話";
const CONVERSATION_FILE = "northstar-conversations.json";
const LEGACY_CONVERSATION_FILE = "northstar-conversation.json";
const CONVERSATION_ID_PATTERN = /^conversation-[0-9a-f-]{36}$/u;
const TURN_ID_PATTERN = /^conversation-turn-[0-9a-f-]{36}$/u;
let testAssistantAppendFailureInjected = false;

function validIso(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}

function validContent(value, maximumLength) {
  return typeof value === "string" && value.length > 0 && value.length <= maximumLength && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
}

function conversationTitle(value) {
  if (typeof value !== "string") return null;
  const title = value.trim().replace(/\s+/gu, " ");
  return title && title.length <= 80 && !/[\u0000-\u001f\u007f]/u.test(title) ? title : null;
}

function defaultTitleFor(text) {
  const title = String(text ?? "").replace(/\s+/gu, " ").trim();
  return title ? Array.from(title).slice(0, 32).join("") : "新對話";
}

const TERMINAL_STATUSES = new Set(["completed", "failed", "cancelled", "incomplete"]);

function validateMessages(messages, { hasTerminalStatus = false, planId, conversationId } = {}) {
  if (!Array.isArray(messages)) throw new Error("本機對話紀錄無法安全讀取；現有紀錄未被改動。");
  const ids = new Set();
  const userByTurn = new Map();
  const assistantByTurn = new Set();
  for (const message of messages) {
    const messageKeys = hasTerminalStatus
      ? "content,contextIncluded,createdAt,messageId,role,terminalStatus,turnId"
      : "content,contextIncluded,createdAt,messageId,role,turnId";
    if (!message || typeof message !== "object" || Array.isArray(message) ||
        (Object.keys(message).filter(key => key !== "questionSession").sort().join(",") !== messageKeys) ||
        (Object.hasOwn(message, "questionSession") && (!hasTerminalStatus || message.role !== "assistant" ||
          message.terminalStatus !== "completed" || !validQuestionSession(message.questionSession, {
            planId, conversationId,
            assistantMessageId: message.messageId
          }))) ||
        typeof message.messageId !== "string" || !/^message-[0-9a-f-]{36}$/u.test(message.messageId) || ids.has(message.messageId) ||
        !["user", "assistant"].includes(message.role) || !validContent(message.content, 120_000) || !validIso(message.createdAt) ||
        typeof message.contextIncluded !== "boolean" ||
        (hasTerminalStatus && !(message.terminalStatus === null || TERMINAL_STATUSES.has(message.terminalStatus))) ||
        (hasTerminalStatus && message.terminalStatus !== null && (message.role !== "assistant" || message.turnId === null)) ||
        (message.turnId !== null && (typeof message.turnId !== "string" || !TURN_ID_PATTERN.test(message.turnId))) ||
        (message.contextIncluded && (message.turnId === null || !["user", "assistant"].includes(message.role))) ||
        (message.role === "user" && message.turnId === null)) {
      throw new Error("本機對話紀錄項目無法安全讀取；現有紀錄未被改動。");
    }
    if (message.role === "user") {
      if (userByTurn.has(message.turnId)) throw new Error("本機對話紀錄包含重覆用戶回合；現有紀錄未被改動。");
      userByTurn.set(message.turnId, message);
    }
    if (message.role === "assistant" && message.turnId !== null) {
      const userMessage = userByTurn.get(message.turnId);
      if (!userMessage || userMessage.contextIncluded !== message.contextIncluded) {
        throw new Error("本機對話紀錄回合不完整；現有紀錄未被改動。");
      }
      if (assistantByTurn.has(message.turnId)) throw new Error("本機對話紀錄包含重覆回覆；現有紀錄未被改動。");
      assistantByTurn.add(message.turnId);
    }
    ids.add(message.messageId);
  }
}

function validateConversationCollectionV1(collection, planId) {
  if (!collection || typeof collection !== "object" || Array.isArray(collection) ||
      Object.keys(collection).sort().join(",") !== "activeConversationId,conversations,planId,schemaVersion,updatedAt" ||
      collection.schemaVersion !== LEGACY_COLLECTION_SCHEMA || collection.planId !== planId ||
      !Array.isArray(collection.conversations) || collection.conversations.length === 0 ||
      collection.conversations.length > 500 || !validIso(collection.updatedAt)) {
    throw new Error("本機對話列表無法安全讀取；現有紀錄未被改動。");
  }
  const ids = new Set();
  for (const conversation of collection.conversations) {
    if (!conversation || typeof conversation !== "object" || Array.isArray(conversation) ||
        Object.keys(conversation).sort().join(",") !== "conversationId,createdAt,messages,title,updatedAt" ||
        typeof conversation.conversationId !== "string" || !CONVERSATION_ID_PATTERN.test(conversation.conversationId) || ids.has(conversation.conversationId) ||
        !conversationTitle(conversation.title) || !validIso(conversation.createdAt) || !validIso(conversation.updatedAt)) {
      throw new Error("本機對話資料無法安全讀取；現有紀錄未被改動。");
    }
    validateMessages(conversation.messages);
    ids.add(conversation.conversationId);
  }
  if (!ids.has(collection.activeConversationId)) throw new Error("本機目前對話無法安全讀取；現有紀錄未被改動。");
}

function validateConversationCollectionV2(collection, planId) {
  if (!collection || typeof collection !== "object" || Array.isArray(collection) ||
      Object.keys(collection).sort().join(",") !== "activeConversationId,conversations,planId,schemaVersion,updatedAt" ||
      collection.schemaVersion !== PREVIOUS_CONVERSATION_SCHEMA || collection.planId !== planId ||
      !Array.isArray(collection.conversations) || collection.conversations.length === 0 ||
      collection.conversations.length > MAX_CONVERSATION_RECORDS || !validIso(collection.updatedAt)) {
    throw new Error("本機對話列表無法安全讀取；現有紀錄未被改動。");
  }
  const ids = new Set();
  let activeCount = 0;
  for (const conversation of collection.conversations) {
    if (!conversation || typeof conversation !== "object" || Array.isArray(conversation) ||
        Object.keys(conversation).sort().join(",") !== "archivedAt,conversationId,createdAt,deletedAt,messages,title,updatedAt" ||
        typeof conversation.conversationId !== "string" || !CONVERSATION_ID_PATTERN.test(conversation.conversationId) || ids.has(conversation.conversationId) ||
        !conversationTitle(conversation.title) || !validIso(conversation.createdAt) || !validIso(conversation.updatedAt) ||
        !(conversation.archivedAt === null || validIso(conversation.archivedAt)) ||
        !(conversation.deletedAt === null || validIso(conversation.deletedAt)) ||
        (conversation.archivedAt !== null && conversation.deletedAt !== null)) {
      throw new Error("本機對話資料無法安全讀取；現有紀錄未被改動。");
    }
    validateMessages(conversation.messages);
    if (conversation.deletedAt !== null) {
      if (conversation.title !== DELETED_CONVERSATION_TITLE || conversation.messages.length !== 0 || conversation.archivedAt !== null) {
        throw new Error("已刪除對話的遮蔽資料無法安全讀取；現有紀錄未被改動。");
      }
    } else if (conversation.archivedAt === null) {
      activeCount += 1;
    }
    ids.add(conversation.conversationId);
  }
  if (activeCount > MAX_ACTIVE_CONVERSATIONS) throw new Error("本機有效對話數量超出安全上限；現有紀錄未被改動。");
  const active = collection.conversations.find((item) => item.conversationId === collection.activeConversationId);
  if (!active || active.archivedAt !== null || active.deletedAt !== null) {
    throw new Error("本機目前對話無法安全讀取；現有紀錄未被改動。");
  }
}

function validateConversationCollection(collection, planId) {
  if (!collection || typeof collection !== "object" || Array.isArray(collection) ||
      Object.keys(collection).sort().join(",") !== "activeConversationId,conversations,planId,schemaVersion,updatedAt" ||
      collection.schemaVersion !== CONVERSATION_SCHEMA || collection.planId !== planId ||
      !Array.isArray(collection.conversations) || collection.conversations.length === 0 ||
      collection.conversations.length > MAX_CONVERSATION_RECORDS || !validIso(collection.updatedAt)) {
    throw new Error("本機對話列表無法安全讀取；現有紀錄未被改動。");
  }
  const ids = new Set();
  let activeCount = 0;
  for (const conversation of collection.conversations) {
    if (!conversation || typeof conversation !== "object" || Array.isArray(conversation) ||
        Object.keys(conversation).sort().join(",") !== "archivedAt,conversationId,createdAt,deletedAt,messages,title,updatedAt" ||
        typeof conversation.conversationId !== "string" || !CONVERSATION_ID_PATTERN.test(conversation.conversationId) || ids.has(conversation.conversationId) ||
        !conversationTitle(conversation.title) || !validIso(conversation.createdAt) || !validIso(conversation.updatedAt) ||
        !(conversation.archivedAt === null || validIso(conversation.archivedAt)) ||
        !(conversation.deletedAt === null || validIso(conversation.deletedAt)) ||
        (conversation.archivedAt !== null && conversation.deletedAt !== null)) {
      throw new Error("本機對話資料無法安全讀取；現有紀錄未被改動。");
    }
    validateMessages(conversation.messages, { hasTerminalStatus: true, planId, conversationId: conversation.conversationId });
    if (conversation.deletedAt !== null) {
      if (conversation.title !== DELETED_CONVERSATION_TITLE || conversation.messages.length !== 0 || conversation.archivedAt !== null) {
        throw new Error("已刪除對話的遮蔽資料無法安全讀取；現有紀錄未被改動。");
      }
    } else if (conversation.archivedAt === null) {
      activeCount += 1;
    }
    ids.add(conversation.conversationId);
  }
  if (activeCount > MAX_ACTIVE_CONVERSATIONS) throw new Error("本機有效對話數量超出安全上限；現有紀錄未被改動。");
  const active = collection.conversations.find((item) => item.conversationId === collection.activeConversationId);
  if (!active || active.archivedAt !== null || active.deletedAt !== null) {
    throw new Error("本機目前對話無法安全讀取；現有紀錄未被改動。");
  }
}

function withTerminalStatus(message) {
  return { ...message, terminalStatus: null };
}

function validateLegacyConversation(conversation, planId) {
  if (!conversation || typeof conversation !== "object" || Array.isArray(conversation) ||
      Object.keys(conversation).sort().join(",") !== "messages,planId,schemaVersion,updatedAt" ||
      conversation.schemaVersion !== "northstar-plan-conversation-1" || conversation.planId !== planId || !validIso(conversation.updatedAt)) {
    throw new Error("舊版本機對話紀錄無法安全讀取；現有紀錄未被改動。");
  }
  validateMessages(conversation.messages);
}

function newConversation(title = "新對話", now = new Date().toISOString()) {
  return {
    conversationId: "conversation-" + randomUUID(),
    title,
    createdAt: now,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
    messages: []
  };
}

async function atomicWrite(filePath, value) {
  const temporaryPath = filePath + ".tmp-" + process.pid + "-" + randomUUID();
  await writeFile(temporaryPath, JSON.stringify(value, null, 2) + "\n", {
    encoding: "utf8",
    mode: 0o600,
    flag: "wx"
  });
  try {
    await rename(temporaryPath, filePath);
  } catch (error) {
    await unlink(temporaryPath).catch(() => undefined);
    throw error;
  }
}

export async function createConversationStore(directory, planId) {
  const rootDirectory = path.resolve(directory);
  await mkdir(rootDirectory, { recursive: true });
  const filePath = path.join(rootDirectory, CONVERSATION_FILE);
  let collection;
  try {
    const stored = JSON.parse(await readFile(filePath, "utf8"));
    if (stored?.schemaVersion === LEGACY_COLLECTION_SCHEMA) {
      validateConversationCollectionV1(stored, planId);
      collection = {
        ...stored,
        schemaVersion: CONVERSATION_SCHEMA,
        conversations: stored.conversations.map((conversation) => ({ ...conversation, archivedAt: null, deletedAt: null,
          messages: conversation.messages.map(withTerminalStatus) }))
      };
      validateConversationCollection(collection, planId);
      await atomicWrite(filePath, collection);
    } else if (stored?.schemaVersion === PREVIOUS_CONVERSATION_SCHEMA) {
      validateConversationCollectionV2(stored, planId);
      collection = {
        ...stored,
        schemaVersion: CONVERSATION_SCHEMA,
        conversations: stored.conversations.map((conversation) => ({ ...conversation,
          messages: conversation.messages.map(withTerminalStatus) }))
      };
      validateConversationCollection(collection, planId);
      await atomicWrite(filePath, collection);
    } else {
      validateConversationCollection(stored, planId);
      collection = stored;
    }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const legacyPath = path.join(rootDirectory, LEGACY_CONVERSATION_FILE);
    let legacy = null;
    try {
      legacy = JSON.parse(await readFile(legacyPath, "utf8"));
      validateLegacyConversation(legacy, planId);
    } catch (legacyError) {
      if (legacyError.code !== "ENOENT") throw legacyError;
    }
    const now = new Date().toISOString();
    const firstUserMessage = legacy?.messages.find((message) => message.role === "user");
    const migrated = newConversation(firstUserMessage ? defaultTitleFor(firstUserMessage.content) : "新對話", legacy?.messages[0]?.createdAt ?? now);
    migrated.updatedAt = legacy?.updatedAt ?? now;
    migrated.messages = (legacy?.messages ?? []).map(withTerminalStatus);
    collection = {
      schemaVersion: CONVERSATION_SCHEMA,
      planId,
      activeConversationId: migrated.conversationId,
      updatedAt: now,
      conversations: [migrated]
    };
    validateConversationCollection(collection, planId);
    await atomicWrite(filePath, collection);
  }

  let writeQueue = Promise.resolve();
  function activeConversation(target = collection) {
    return target.conversations.find((item) => item.conversationId === target.activeConversationId);
  }
  function findConversation(conversationId, target = collection) {
    return target.conversations.find((item) => item.conversationId === conversationId);
  }
  function enqueueMutation(change) {
    const operation = writeQueue.then(async () => {
      const nextCollection = structuredClone(collection);
      const result = await change(nextCollection);
      if (result?.persist === false) return result.value;
      nextCollection.updatedAt = new Date().toISOString();
      validateConversationCollection(nextCollection, planId);
      await atomicWrite(filePath, nextCollection);
      collection = nextCollection;
      return result?.value;
    });
    writeQueue = operation.catch(() => undefined);
    return operation;
  }

  return {
    filePath,
    async list() {
      await writeQueue;
      return {
        activeConversationId: collection.activeConversationId,
        conversations: collection.conversations.filter((conversation) => conversation.deletedAt === null).map(({ conversationId, title, createdAt, updatedAt, archivedAt, messages }) => ({
          conversationId,
          title,
          createdAt,
          updatedAt,
          archivedAt,
          messageCount: messages.length
        }))
      };
    },
    async listIds() {
      await writeQueue;
      return collection.conversations.map((conversation) => conversation.conversationId);
    },
    async getMessages(conversationId = collection.activeConversationId) {
      await writeQueue;
      const conversation = findConversation(conversationId);
      if (!conversation || conversation.archivedAt !== null || conversation.deletedAt !== null) throw new TypeError("這段對話目前不可使用。");
      return structuredClone(conversation.messages);
    },
    async getModelHistory({ limit = 24, conversationId = collection.activeConversationId } = {}) {
      await writeQueue;
      const conversation = findConversation(conversationId);
      if (!conversation || conversation.archivedAt !== null || conversation.deletedAt !== null) throw new TypeError("這段對話目前不可使用。");
      const contextMessages = conversation.messages
        .filter((message) => message.contextIncluded)
        .map(({ role, content }) => ({ role, content }));
      return structuredClone(contextMessages.slice(-limit));
    },
    async create(title = "新對話") {
      const normalizedTitle = conversationTitle(title);
      if (!normalizedTitle) throw new TypeError("對話名稱須為 1 至 80 個字元，並且不能包含控制字元。");
      return enqueueMutation((next) => {
        if (next.conversations.length >= MAX_CONVERSATION_RECORDS) throw new TypeError("本機對話紀錄已達安全上限，暫時無法新增對話。");
        if (next.conversations.filter((item) => item.archivedAt === null && item.deletedAt === null).length >= MAX_ACTIVE_CONVERSATIONS) throw new TypeError("目前已達未封存對話數量上限；請先封存或永久刪除一段對話。");
        const conversation = newConversation(normalizedTitle);
        next.conversations.push(conversation);
        next.activeConversationId = conversation.conversationId;
        return { value: { conversationId: conversation.conversationId, title: conversation.title } };
      });
    },
    async activate(conversationId) {
      if (typeof conversationId !== "string" || !CONVERSATION_ID_PATTERN.test(conversationId)) return false;
      return enqueueMutation((next) => {
        const conversation = findConversation(conversationId, next);
        if (!conversation || conversation.archivedAt !== null || conversation.deletedAt !== null) return { persist: false, value: false };
        next.activeConversationId = conversationId;
        return { value: true };
      });
    },
    async rename(conversationId, title) {
      const normalizedTitle = conversationTitle(title);
      if (!normalizedTitle) throw new TypeError("對話名稱須為 1 至 80 個字元，並且不能包含控制字元。");
      return enqueueMutation((next) => {
        const conversation = findConversation(conversationId, next);
        if (!conversation || conversation.deletedAt !== null) throw new TypeError("找不到這段對話。");
        conversation.title = normalizedTitle;
        conversation.updatedAt = new Date().toISOString();
        return { value: { conversationId, title: normalizedTitle } };
      });
    },
    async archive(conversationId) {
      return enqueueMutation((next) => {
        const conversation = findConversation(conversationId, next);
        if (!conversation || conversation.deletedAt !== null) throw new TypeError("找不到這段對話。");
        if (conversation.archivedAt !== null) return { persist: false, value: { status: "archived", activeConversationId: next.activeConversationId } };
        const now = new Date().toISOString();
        if (next.activeConversationId === conversationId) {
          const replacement = next.conversations
            .filter((item) => item.conversationId !== conversationId && item.archivedAt === null && item.deletedAt === null)
            .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0];
          if (replacement) next.activeConversationId = replacement.conversationId;
          else {
            if (next.conversations.length >= MAX_CONVERSATION_RECORDS) throw new TypeError("本機對話紀錄已達安全上限；請先切換到另一段未封存對話。");
            const replacementConversation = newConversation();
            next.conversations.push(replacementConversation);
            next.activeConversationId = replacementConversation.conversationId;
          }
        }
        conversation.archivedAt = now;
        conversation.updatedAt = now;
        return { value: { status: "archived", activeConversationId: next.activeConversationId } };
      });
    },
    async restore(conversationId) {
      return enqueueMutation((next) => {
        const conversation = findConversation(conversationId, next);
        if (!conversation || conversation.deletedAt !== null) throw new TypeError("找不到這段已封存對話。");
        if (conversation.archivedAt === null) return { persist: false, value: { status: "restored", activeConversationId: next.activeConversationId } };
        if (next.conversations.filter((item) => item.archivedAt === null && item.deletedAt === null).length >= MAX_ACTIVE_CONVERSATIONS) {
          throw new TypeError("目前已達未封存對話數量上限；請先封存另一段對話，再還原此對話。");
        }
        conversation.archivedAt = null;
        conversation.updatedAt = new Date().toISOString();
        return { value: { status: "restored", activeConversationId: next.activeConversationId } };
      });
    },
    async delete(conversationId) {
      return enqueueMutation((next) => {
        const conversation = findConversation(conversationId, next);
        if (!conversation || conversation.deletedAt !== null) throw new TypeError("找不到這段對話。");
        const replacement = next.activeConversationId === conversationId
          ? next.conversations
            .filter((item) => item.conversationId !== conversationId && item.archivedAt === null && item.deletedAt === null)
            .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0]
          : null;
        if (next.activeConversationId === conversationId && !replacement && next.conversations.length >= MAX_CONVERSATION_RECORDS) {
          throw new TypeError("本機對話紀錄已達安全上限；請先切換到另一段對話，再刪除此對話。");
        }
        const now = new Date().toISOString();
        conversation.title = DELETED_CONVERSATION_TITLE;
        conversation.updatedAt = now;
        conversation.archivedAt = null;
        conversation.deletedAt = now;
        conversation.messages = [];
        if (next.activeConversationId === conversationId) {
          if (replacement) next.activeConversationId = replacement.conversationId;
          else {
            const replacementConversation = newConversation();
            next.conversations.push(replacementConversation);
            next.activeConversationId = replacementConversation.conversationId;
          }
        }
        return { value: { status: "deleted", activeConversationId: next.activeConversationId } };
      });
    },
    getActiveConversationId() {
      return collection.activeConversationId;
    },
    async startTurn(userText) {
      if (!validContent(userText, 1200) || userText.trim().length < 2) {
        throw new TypeError("對話內容格式不正確。");
      }
      const turnId = "conversation-turn-" + randomUUID();
      let conversationId;
      let messageId;
      await enqueueMutation((next) => {
        const conversation = activeConversation(next);
        if (conversation.archivedAt !== null || conversation.deletedAt !== null) throw new TypeError("目前對話不可使用，請先選擇另一段對話。");
        conversationId = conversation.conversationId;
        const now = new Date().toISOString();
        if (conversation.messages.length === 0 && conversation.title === "新對話") {
          conversation.title = defaultTitleFor(userText);
        }
        messageId = "message-" + randomUUID();
        conversation.messages.push({
          messageId,
          turnId,
          role: "user",
          content: userText,
          createdAt: now,
          contextIncluded: false,
          terminalStatus: null
        });
        conversation.updatedAt = now;
      });
      return { turnId, conversationId, messageId };
    },
    async appendAssistant(content, { turnId = null, contextIncluded = false, terminalStatus = null, questionSession, financialRevision = null } = {}) {
      if (!validContent(content, 120_000) || (turnId !== null && (typeof turnId !== "string" || !TURN_ID_PATTERN.test(turnId))) ||
          typeof contextIncluded !== "boolean" || (contextIncluded && turnId === null) ||
          !(terminalStatus === null || TERMINAL_STATUSES.has(terminalStatus)) || (terminalStatus !== null && turnId === null)) {
        throw new TypeError("對話回覆格式不正確。");
      }
      const failAssistantAppend = process.env.NODE_ENV === "test" &&
        (process.env.NORTHSTAR_TEST_FAIL_ASSISTANT_APPEND_ALWAYS === "1" ||
          process.env.NORTHSTAR_TEST_FAIL_ASSISTANT_APPEND_ONCE === "1" && !testAssistantAppendFailureInjected);
      if (failAssistantAppend) {
        testAssistantAppendFailureInjected = true;
        const error = new Error("Synthetic one-shot Conversation append failure before persistence.");
        error.code = "NORTHSTAR_TEST_ASSISTANT_APPEND_FAILURE";
        throw error;
      }
      return enqueueMutation((next) => {
        const conversation = activeConversation(next);
        if (conversation.archivedAt !== null || conversation.deletedAt !== null) throw new TypeError("目前對話不可使用，請先選擇另一段對話。");
        if (turnId !== null) {
          const userMessage = conversation.messages.find((message) => message.turnId === turnId && message.role === "user");
          if (!userMessage) throw new TypeError("找不到這則對話所屬的計劃。");
          const existing = conversation.messages.find((message) => message.turnId === turnId && message.role === "assistant");
          if (existing) {
            if (existing.content !== content || existing.terminalStatus !== terminalStatus) throw new Error("這則對話已有不同回覆，沒有覆寫紀錄。");
            return { persist: false, value: { message: structuredClone(existing), replayed: true } };
          }
          userMessage.contextIncluded = contextIncluded;
        }
        const now = new Date().toISOString();
        const message = {
          messageId: "message-" + randomUUID(),
          turnId,
          role: "assistant",
          content,
          createdAt: now,
          contextIncluded,
          terminalStatus
        };
        if (questionSession !== undefined) {
          if (terminalStatus !== "completed" || !turnId) throw new TypeError("Invalid question session");
          message.questionSession = createQuestionSession(questionSession, {
            planId, conversationId: conversation.conversationId, assistantMessageId: message.messageId, financialRevision
          });
        }
        conversation.messages.push(message);
        conversation.updatedAt = now;
        return { value: { message: structuredClone(message), replayed: false } };
      });
    },
    async respondToQuestions(input, { financialRevision } = {}) {
      if (!input || input.planId !== planId) throw new Error("Question plan mismatch");
      return enqueueMutation(next => {
        const conversation = activeConversation(next);
        if (conversation.conversationId !== input.conversationId || conversation.archivedAt !== null || conversation.deletedAt !== null)
          throw new Error("Question conversation is stale");
        const message = conversation.messages.find(m => m.messageId === input.assistantMessageId && m.role === "assistant");
        const session = message?.questionSession;
        if (!session || session.sessionId !== input.sessionId) throw new Error("Question session not found");
        if (input.action !== "cancel" && financialRevision !== undefined && session.financialRevision !== financialRevision &&
            !Object.hasOwn(session.submissions, input.submissionId)) throw new Error("Question financial revision changed");
        const result = applyQuestionSubmission(session, input);
        if (!result.replayed && result.turnId) {
          conversation.messages.push({
            messageId: "message-" + randomUUID(), turnId: result.turnId, role: "user", content: result.userText,
            createdAt: new Date().toISOString(), contextIncluded: false, terminalStatus: null
          });
        }
        if (result.replayed) return { persist: false, value: { ...result, session: structuredClone(session) } };
        conversation.updatedAt = new Date().toISOString();
        return { value: { ...result, session: structuredClone(session) } };
      });
    }
  };
}
