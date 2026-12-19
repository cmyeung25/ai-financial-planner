import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const MEMORY_SCHEMA = "northstar-plan-memory-1";
const MEMORY_FILE = "northstar-memory.json";
const MEMORY_ID_PATTERN = /^memory-[0-9a-f-]{36}$/u;
const CONVERSATION_ID_PATTERN = /^conversation-[0-9a-f-]{36}$/u;
const MAX_MEMORY_ITEMS = 20;

function validIso(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}

function cleanText(value, maximumLength) {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s+/gu, " ");
  if (!text || text.length > maximumLength || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) return null;
  return text;
}

function validateMemory(memory, planId) {
  if (!memory || typeof memory !== "object" || Array.isArray(memory) ||
      Object.keys(memory).sort().join(",") !== "items,planId,schemaVersion,updatedAt" ||
      memory.schemaVersion !== MEMORY_SCHEMA || memory.planId !== planId ||
      !Array.isArray(memory.items) || memory.items.length > MAX_MEMORY_ITEMS || !validIso(memory.updatedAt)) {
    throw new Error("本機計劃記憶無法安全讀取；現有資料未被改動。");
  }
  const ids = new Set();
  for (const item of memory.items) {
    if (!item || typeof item !== "object" || Array.isArray(item) ||
        Object.keys(item).sort().join(",") !== "confirmedAt,content,createdAt,kind,memoryId,sourceConversationId,updatedAt" ||
        typeof item.memoryId !== "string" || !MEMORY_ID_PATTERN.test(item.memoryId) || ids.has(item.memoryId) ||
        !["preference", "context"].includes(item.kind) || !cleanText(item.content, 800) ||
        !validIso(item.confirmedAt) || !validIso(item.createdAt) || !validIso(item.updatedAt) ||
        (item.sourceConversationId !== null && (typeof item.sourceConversationId !== "string" || !CONVERSATION_ID_PATTERN.test(item.sourceConversationId)))) {
      throw new Error("本機計劃記憶項目無法安全讀取；現有資料未被改動。");
    }
    ids.add(item.memoryId);
  }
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

export async function createPlanMemoryStore(directory, planId) {
  const rootDirectory = path.resolve(directory);
  await mkdir(rootDirectory, { recursive: true });
  const filePath = path.join(rootDirectory, MEMORY_FILE);
  let memory;
  try {
    memory = JSON.parse(await readFile(filePath, "utf8"));
    validateMemory(memory, planId);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    memory = {
      schemaVersion: MEMORY_SCHEMA,
      planId,
      updatedAt: new Date(0).toISOString(),
      items: []
    };
    await atomicWrite(filePath, memory);
  }

  let writeQueue = Promise.resolve();
  function enqueueMutation(change) {
    const operation = writeQueue.then(async () => {
      const nextMemory = structuredClone(memory);
      const result = await change(nextMemory);
      if (result?.persist === false) return result.value;
      nextMemory.updatedAt = new Date().toISOString();
      validateMemory(nextMemory, planId);
      await atomicWrite(filePath, nextMemory);
      memory = nextMemory;
      return result?.value;
    });
    writeQueue = operation.catch(() => undefined);
    return operation;
  }

  return {
    filePath,
    async list() {
      await writeQueue;
      return structuredClone(memory.items);
    },
    async add({ kind, content, sourceConversationId = null } = {}) {
      const normalizedContent = cleanText(content, 800);
      if (!["preference", "context"].includes(kind) || !normalizedContent ||
          (sourceConversationId !== null && (typeof sourceConversationId !== "string" || !CONVERSATION_ID_PATTERN.test(sourceConversationId)))) {
        throw new TypeError("記憶類別或內容格式不正確。");
      }
      return enqueueMutation((next) => {
        if (next.items.length >= MAX_MEMORY_ITEMS) throw new TypeError("目前已達 20 項計劃記憶上限；請修改或刪除不再需要的內容。");
        const now = new Date().toISOString();
        const item = {
          memoryId: "memory-" + randomUUID(),
          kind,
          content: normalizedContent,
          sourceConversationId,
          createdAt: now,
          updatedAt: now,
          confirmedAt: now
        };
        next.items.push(item);
        return { value: structuredClone(item) };
      });
    },
    async update(memoryId, { kind, content } = {}) {
      const normalizedContent = cleanText(content, 800);
      if (!MEMORY_ID_PATTERN.test(String(memoryId)) || !["preference", "context"].includes(kind) || !normalizedContent) {
        throw new TypeError("記憶類別或內容格式不正確。");
      }
      return enqueueMutation((next) => {
        const item = next.items.find((entry) => entry.memoryId === memoryId);
        if (!item) throw new TypeError("找不到這項計劃記憶。");
        item.kind = kind;
        item.content = normalizedContent;
        item.updatedAt = new Date().toISOString();
        item.confirmedAt = item.updatedAt;
        return { value: structuredClone(item) };
      });
    },
    async remove(memoryId) {
      if (!MEMORY_ID_PATTERN.test(String(memoryId))) throw new TypeError("記憶識別資料無效。");
      return enqueueMutation((next) => {
        const index = next.items.findIndex((entry) => entry.memoryId === memoryId);
        if (index < 0) throw new TypeError("找不到這項計劃記憶。");
        next.items.splice(index, 1);
        return { value: true };
      });
    }
  };
}
