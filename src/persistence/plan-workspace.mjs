import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createLocalStore } from "./local-store.mjs";
import { createConversationStore } from "./conversation-store.mjs";
import { createPlanMemoryStore } from "./memory-store.mjs";

const INDEX_SCHEMA = "northstar-plan-workspace-1";
const DEFAULT_PLAN_ID = "plan-local-default";

function validPlanId(value) {
  return value === DEFAULT_PLAN_ID || (typeof value === "string" && /^plan-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(value));
}

function normalizeName(value) {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/gu, " ");
  if (!name || name.length > 80 || /[\u0000-\u001f\u007f]/u.test(name)) return null;
  return name;
}

function validTimestamp(value) {
  return typeof value === "string" && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
}

function validateIndex(index) {
  if (!index || typeof index !== "object" || Array.isArray(index) ||
      Object.keys(index).sort().join(",") !== "activePlanId,plans,schemaVersion" ||
      index.schemaVersion !== INDEX_SCHEMA || !Array.isArray(index.plans) || index.plans.length === 0) {
    throw new Error("本機計劃列表無法安全讀取，現有資料未被改動。");
  }
  const ids = new Set();
  const names = new Set();
  for (const plan of index.plans) {
    if (!plan || typeof plan !== "object" || Array.isArray(plan) ||
        Object.keys(plan).sort().join(",") !== "createdAt,displayName,planId" ||
        !validPlanId(plan.planId) || ids.has(plan.planId) ||
        normalizeName(plan.displayName) !== plan.displayName || !validTimestamp(plan.createdAt)) {
      throw new Error("本機計劃列表項目無法安全讀取，現有資料未被改動。");
    }
    const nameKey = plan.displayName.toLocaleLowerCase("zh-HK");
    if (names.has(nameKey)) throw new Error("本機計劃列表包含重覆名稱，現有資料未被改動。");
    ids.add(plan.planId);
    names.add(nameKey);
  }
  if (!ids.has(DEFAULT_PLAN_ID) || !ids.has(index.activePlanId)) {
    throw new Error("本機計劃列表的目前選擇無法安全讀取，現有資料未被改動。");
  }
}

export async function createPlanWorkspace(directory) {
  const rootDirectory = path.resolve(directory);
  await mkdir(rootDirectory, { recursive: true });
  const indexPath = path.join(rootDirectory, "northstar-plans.json");
  const stores = new Map();
  const conversationStores = new Map();
  const memoryStores = new Map();

  async function directoryFor(planId) {
    return planId === DEFAULT_PLAN_ID ? rootDirectory : path.join(rootDirectory, "plans", planId);
  }

  async function persistIndex(nextIndex) {
    const temporaryPath = indexPath + ".tmp-" + process.pid + "-" + randomUUID();
    await writeFile(temporaryPath, JSON.stringify(nextIndex, null, 2) + "\n", { encoding: "utf8", mode: 0o600, flag: "wx" });
    try {
      await rename(temporaryPath, indexPath);
    } catch (error) {
      await unlink(temporaryPath).catch(() => undefined);
      throw error;
    }
  }

  async function openInitialReview(planStore, conversationStore, planId) {
    const conversationId = conversationStore.getActiveConversationId();
    const request = { planId, kind: "initial_planning", conversationId };
    const payloadHash = createHash("sha256").update(JSON.stringify(request)).digest("hex");
    return planStore.startReviewSession({
      kind: "initial_planning",
      focus: null,
      conversationId,
      idempotencyKey: "system:initial-planning:" + planId,
      payloadHash
    });
  }

  let index;
  try {
    index = JSON.parse(await readFile(indexPath, "utf8"));
    validateIndex(index);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const initialStore = await createLocalStore(rootDirectory, { planId: DEFAULT_PLAN_ID });
    const initialSnapshot = await initialStore.getSnapshot();
    index = {
      schemaVersion: INDEX_SCHEMA,
      activePlanId: DEFAULT_PLAN_ID,
      plans: [{ planId: DEFAULT_PLAN_ID, displayName: "我的計劃", createdAt: initialSnapshot.plan.createdAt }]
    };
    await persistIndex(index);
    stores.set(DEFAULT_PLAN_ID, initialStore);
  }

  for (const plan of index.plans) {
    if (stores.has(plan.planId)) continue;
    const planDirectory = await directoryFor(plan.planId);
    const dataPath = path.join(planDirectory, "northstar-v4.json");
    try {
      await access(dataPath);
    } catch (error) {
      if (error.code === "ENOENT") throw new Error("計劃資料檔缺失，已停止啟動以避免建立空白資料覆蓋原計劃。");
      throw error;
    }
    stores.set(plan.planId, await createLocalStore(planDirectory, { planId: plan.planId }));
    conversationStores.set(plan.planId, await createConversationStore(planDirectory, plan.planId));
    memoryStores.set(plan.planId, await createPlanMemoryStore(planDirectory, plan.planId));
  }

  if (!conversationStores.has(DEFAULT_PLAN_ID)) {
    conversationStores.set(DEFAULT_PLAN_ID, await createConversationStore(rootDirectory, DEFAULT_PLAN_ID));
  }
  if (!memoryStores.has(DEFAULT_PLAN_ID)) {
    memoryStores.set(DEFAULT_PLAN_ID, await createPlanMemoryStore(rootDirectory, DEFAULT_PLAN_ID));
  }

  for (const entry of index.plans) {
    const planStore = stores.get(entry.planId);
    const conversationStore = conversationStores.get(entry.planId);
    const snapshot = await planStore.getSnapshot();
    if (snapshot.plan.revisionNumber === 0 && snapshot.planning.goals.length === 0 && snapshot.planning.reviewSessions.length === 0) {
      await openInitialReview(planStore, conversationStore, entry.planId);
    }
  }

  let activePlanId = index.activePlanId;
  let activeStore = stores.get(activePlanId);
  if (!activeStore) throw new Error("目前計劃資料未能載入，現有資料未被改動。");

  async function listPlans() {
    const plans = [];
    for (const entry of index.plans) {
      const snapshot = await stores.get(entry.planId).getSnapshot();
      const conversationStore = conversationStores.get(entry.planId);
      const conversationList = await conversationStore.list();
      const lastConversationUpdate = conversationList.conversations.map((conversation) => conversation.updatedAt).sort().at(-1);
      const conversationMessageCount = conversationList.conversations.reduce((count, conversation) => count + conversation.messageCount, 0);
      const memories = await memoryStores.get(entry.planId).list();
      const lastMemoryUpdate = memories.map((item) => item.updatedAt).sort().at(-1);
      const planning = snapshot.planning;
      const updatedAt = [entry.createdAt,
        ...snapshot.revisions.map((revision) => revision.createdAt),
        ...snapshot.actualObservations.map((observation) => observation.recordedAt),
        ...snapshot.scenarios.map((scenario) => scenario.createdAt),
        ...snapshot.analyses.map((evidence) => evidence.generatedAt),
        ...planning.receipts.map((receipt) => receipt.committedAt),
        lastConversationUpdate,
        lastMemoryUpdate
      ].filter(Boolean).sort().at(-1);
      plans.push({
        planId: entry.planId,
        displayName: entry.displayName,
        createdAt: entry.createdAt,
        updatedAt,
        revisionNumber: snapshot.plan.revisionNumber,
        factCount: Object.keys(snapshot.facts).length,
        memberCount: snapshot.members.length,
        scenarioCount: snapshot.scenarios.length,
        actualObservationCount: snapshot.actualObservations.length,
        goalCount: planning.goals.length,
        reviewSessionCount: planning.reviewSessions.length,
        financialItemCount: planning.financialItems.length,
        projectionRunCount: planning.projectionRuns.length,
        conversationCount: conversationList.conversations.length,
        conversationMessageCount,
        conversationUpdatedAt: lastConversationUpdate ?? null,
        memoryCount: memories.length,
        memoryUpdatedAt: lastMemoryUpdate ?? null,
        isActive: entry.planId === activePlanId
      });
    }
    return { activePlanId, plans };
  }

  let mutationQueue = Promise.resolve();
  function serializeMutation(change) {
    const operation = mutationQueue.then(change);
    mutationQueue = operation.catch(() => undefined);
    return operation;
  }

  async function createPlan(displayName) {
    return serializeMutation(async () => {
      const name = normalizeName(displayName);
      if (!name) throw new TypeError("計劃名稱須為 1 至 80 個字元，並且不能包含控制字元。");
      if (index.plans.some((plan) => plan.displayName.toLocaleLowerCase("zh-HK") === name.toLocaleLowerCase("zh-HK"))) {
        throw new TypeError("已有同名計劃，請改用另一個名稱。");
      }
      const planId = "plan-" + randomUUID();
      const planDirectory = await directoryFor(planId);
      const planStore = await createLocalStore(planDirectory, { planId });
      const conversationStore = await createConversationStore(planDirectory, planId);
      const memoryStore = await createPlanMemoryStore(planDirectory, planId);
      await openInitialReview(planStore, conversationStore, planId);
      const snapshot = await planStore.getSnapshot();
      const entry = { planId, displayName: name, createdAt: snapshot.plan.createdAt };
      const nextIndex = { ...index, plans: [...index.plans, entry] };
      await persistIndex(nextIndex);
      stores.set(planId, planStore);
      conversationStores.set(planId, conversationStore);
      memoryStores.set(planId, memoryStore);
      index = nextIndex;
      return (await listPlans()).plans.find((plan) => plan.planId === planId);
    });
  }

  async function activatePlan(planId) {
    return serializeMutation(async () => {
      if (!index.plans.some((plan) => plan.planId === planId)) return false;
      if (planId !== activePlanId) {
        const nextIndex = { ...index, activePlanId: planId };
        await persistIndex(nextIndex);
        index = nextIndex;
        activePlanId = planId;
        activeStore = stores.get(planId);
      }
      return true;
    });
  }

  const store = new Proxy(Object.create(null), {
    get(_target, property) {
      if (property === "filePath") return activeStore.filePath;
      if (property === "getActivePlanId") return () => activePlanId;
      const value = activeStore[property];
      return typeof value === "function" ? value.bind(activeStore) : value;
    }
  });

  return {
    store,
    listPlans,
    createPlan,
    activatePlan,
    hasPlan: (planId) => index.plans.some((plan) => plan.planId === planId),
    async getConversationMessages() {
      return conversationStores.get(activePlanId).getMessages();
    },
    async listConversations() {
      return conversationStores.get(activePlanId).list();
    },
    async listConversationIds() {
      return conversationStores.get(activePlanId).listIds();
    },
    getActiveConversationId() {
      return conversationStores.get(activePlanId).getActiveConversationId();
    },
    async createConversation(title = "新對話") {
      return conversationStores.get(activePlanId).create(title);
    },
    async activateConversation(conversationId) {
      return conversationStores.get(activePlanId).activate(conversationId);
    },
    async renameConversation(conversationId, title) {
      return conversationStores.get(activePlanId).rename(conversationId, title);
    },
    async archiveConversation(conversationId) {
      return conversationStores.get(activePlanId).archive(conversationId);
    },
    async restoreConversation(conversationId) {
      return conversationStores.get(activePlanId).restore(conversationId);
    },
    async deleteConversation(conversationId) {
      return conversationStores.get(activePlanId).delete(conversationId);
    },
    async getConversationModelHistory({ limit = 24 } = {}) {
      return conversationStores.get(activePlanId).getModelHistory({ limit });
    },
    async startConversationTurn(userText) {
      return conversationStores.get(activePlanId).startTurn(userText);
    },
    async appendConversationAssistant(content, options = {}) {
      return conversationStores.get(activePlanId).appendAssistant(content, options);
    },
    async getPlanMemory() {
      return memoryStores.get(activePlanId).list();
    },
    async addPlanMemory(item) {
      if (item?.sourceConversationId) {
        const conversations = await conversationStores.get(activePlanId).list();
        if (!conversations.conversations.some((conversation) => conversation.conversationId === item.sourceConversationId)) {
          throw new TypeError("記憶來源不屬於目前計劃。");
        }
      }
      return memoryStores.get(activePlanId).add(item);
    },
    async updatePlanMemory(memoryId, item) {
      return memoryStores.get(activePlanId).update(memoryId, item);
    },
    async removePlanMemory(memoryId) {
      return memoryStores.get(activePlanId).remove(memoryId);
    },
    getActivePlanId: () => activePlanId,
    getActivePlanName: () => index.plans.find((plan) => plan.planId === activePlanId)?.displayName ?? ""
  };
}
