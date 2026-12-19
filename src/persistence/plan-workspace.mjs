import { createHash, randomUUID } from "node:crypto";
import { access, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createLocalStore } from "./local-store.mjs";
import { createConversationStore } from "./conversation-store.mjs";
import { createPlanMemoryStore } from "./memory-store.mjs";
import { AUDIT_DIRECTORY, appendAdvisorAudit, readAdvisorAudits, removeAdvisorAudits } from "./advisor-audit-store.mjs";
import { publicQuestionSession } from "../platform/question-session.mjs";

const INDEX_SCHEMA = "northstar-plan-workspace-1";
const DEFAULT_PLAN_ID = "plan-local-default";
const DEFAULT_PLAN_DATA_FILES = Object.freeze([
  AUDIT_DIRECTORY,
  "northstar-v4.json",
  "northstar-conversations.json",
  "northstar-conversation.json",
  "northstar-memory.json"
]);

export class PlanWorkspaceError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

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
  if (!ids.has(index.activePlanId)) {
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

  function planIdFromDeletionDirectory(name) {
    const match = name.match(/^\.plan-delete-(plan-local-default|plan-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/u);
    return match?.[1] ?? null;
  }

  async function pathExists(filePath) {
    try {
      await access(filePath);
      return true;
    } catch (error) {
      if (error.code === "ENOENT") return false;
      throw error;
    }
  }

  async function recoverStagedPlanDeletions(currentIndex) {
    const plansDirectory = path.join(rootDirectory, "plans");
    for (const parentDirectory of [rootDirectory, plansDirectory]) {
      let entries;
      try {
        entries = await readdir(parentDirectory, { withFileTypes: true });
      } catch (error) {
        if (error.code === "ENOENT") continue;
        throw error;
      }
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const planId = planIdFromDeletionDirectory(entry.name);
        if (!planId) continue;
        const stagedDirectory = path.join(parentDirectory, entry.name);
        const stillIndexed = currentIndex.plans.some((plan) => plan.planId === planId);
        if (!stillIndexed) {
          await rm(stagedDirectory, { recursive: true, force: true });
          continue;
        }
        if (planId === DEFAULT_PLAN_ID) {
          for (const fileName of DEFAULT_PLAN_DATA_FILES) {
            const stagedFile = path.join(stagedDirectory, fileName);
            if (!await pathExists(stagedFile)) continue;
            const destination = path.join(rootDirectory, fileName);
            if (await pathExists(destination)) {
              throw new Error("預設計劃刪除復原時發現同名本機資料；現有資料未被改動。請檢查 " + stagedDirectory);
            }
            await rename(stagedFile, destination);
          }
          await rm(stagedDirectory, { recursive: true, force: true });
          continue;
        }
        const destination = await directoryFor(planId);
        if (await pathExists(destination)) {
          throw new Error("計劃刪除復原時發現同名本機資料；現有資料未被改動。請檢查 " + stagedDirectory);
        }
        await rename(stagedDirectory, destination);
      }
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

  async function settlePlanReset(planId) {
    const directory = await directoryFor(planId);
    const stage = path.join(directory, ".plan-reset");
    if (!await pathExists(stage)) return;
    const committed = await pathExists(path.join(stage, "ready"));
    const sourceDirectory = path.join(stage, committed ? "fresh" : "previous");
    for (const file of DEFAULT_PLAN_DATA_FILES) {
      const source = path.join(sourceDirectory, file);
      if (await pathExists(source)) await rename(source, path.join(directory, file));
    }
    // Keep the commit marker until the previous data is gone. A restart can
    // resume cleanup without ever restoring files from a committed reset.
    await rm(path.join(stage, "previous"), { recursive: true, force: true });
    await rm(stage, { recursive: true, force: true });
  }

  await recoverStagedPlanDeletions(index);
  for (const plan of index.plans) await settlePlanReset(plan.planId);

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

  if (index.plans.some((plan) => plan.planId === DEFAULT_PLAN_ID) && !conversationStores.has(DEFAULT_PLAN_ID)) {
    conversationStores.set(DEFAULT_PLAN_ID, await createConversationStore(rootDirectory, DEFAULT_PLAN_ID));
  }
  if (index.plans.some((plan) => plan.planId === DEFAULT_PLAN_ID) && !memoryStores.has(DEFAULT_PLAN_ID)) {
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

  async function buildPlanList(sourceIndex = index) {
    const plans = [];
    for (const entry of sourceIndex.plans) {
      const planStore = stores.get(entry.planId);
      const planConversationStore = conversationStores.get(entry.planId);
      const planMemoryStore = memoryStores.get(entry.planId);
      if (!planStore || !planConversationStore || !planMemoryStore) {
        throw new Error("計劃資料正忙碌中，請稍後再載入。");
      }
      const snapshot = await planStore.getSnapshot();
      const conversationList = await planConversationStore.list();
      const lastConversationUpdate = conversationList.conversations.map((conversation) => conversation.updatedAt).sort().at(-1);
      const conversationMessageCount = conversationList.conversations.reduce((count, conversation) => count + conversation.messageCount, 0);
      const memories = await planMemoryStore.list();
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
        financialFactCount: planning.financialFacts.length,
        memberCount: snapshot.members.length,
        scenarioCount: snapshot.scenarios.length,
        actualObservationCount: snapshot.actualObservations.length,
        balanceObservationCount: planning.balanceObservations.length,
        monthlyCashflowRecordCount: planning.monthlyCashflowRecords.length,
        goalCount: planning.goals.length,
        reviewSessionCount: planning.reviewSessions.length,
        financialItemCount: planning.financialItems.length,
        projectionRunCount: planning.projectionRuns.length,
        conversationCount: conversationList.conversations.length,
        conversationMessageCount,
        conversationUpdatedAt: lastConversationUpdate ?? null,
        memoryCount: memories.length,
        memoryUpdatedAt: lastMemoryUpdate ?? null,
        isActive: entry.planId === sourceIndex.activePlanId
      });
    }
    return { activePlanId: sourceIndex.activePlanId, plans };
  }

  let mutationQueue = Promise.resolve();
  function serializeMutation(change) {
    const operation = mutationQueue.then(change);
    mutationQueue = operation.catch(() => undefined);
    return operation;
  }

  async function listPlans() {
    return serializeMutation(() => buildPlanList());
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
      return (await buildPlanList(nextIndex)).plans.find((plan) => plan.planId === planId);
    });
  }

  async function renamePlan(planId, displayName) {
    return serializeMutation(async () => {
      if (!validPlanId(planId)) throw new TypeError("計劃識別資料格式不正確。");
      const existing = index.plans.find((plan) => plan.planId === planId);
      if (!existing) throw new PlanWorkspaceError(404, "找不到這個計劃。");
      const name = normalizeName(displayName);
      if (!name) throw new TypeError("計劃名稱須為 1 至 80 個字元，並且不能包含控制字元。");
      if (index.plans.some((plan) => plan.planId !== planId &&
          plan.displayName.toLocaleLowerCase("zh-HK") === name.toLocaleLowerCase("zh-HK"))) {
        throw new TypeError("已有同名計劃，請改用另一個名稱。");
      }
      const nextIndex = {
        ...index,
        plans: index.plans.map((plan) => plan.planId === planId ? { ...plan, displayName: name } : plan)
      };
      await persistIndex(nextIndex);
      index = nextIndex;
      return (await buildPlanList(nextIndex)).plans.find((plan) => plan.planId === planId);
    });
  }

  async function resetPlan(planId, confirmationName) {
    return serializeMutation(async () => {
      const target = index.plans.find((plan) => plan.planId === planId);
      if (!target || planId !== activePlanId) throw new PlanWorkspaceError(409, "目前計劃已切換，請重新載入。");
      if (normalizeName(confirmationName) !== target.displayName) {
        throw new PlanWorkspaceError(409, "輸入的計劃名稱不相符，沒有清除資料。");
      }
      const directory = await directoryFor(planId);
      const stage = path.join(directory, ".plan-reset");
      const fresh = path.join(stage, "fresh");
      const previous = path.join(stage, "previous");
      await mkdir(stage, { mode: 0o700 });
      try {
        await mkdir(previous);
        const freshStore = await createLocalStore(fresh, { planId });
        const freshConversations = await createConversationStore(fresh, planId);
        await createPlanMemoryStore(fresh, planId);
        await openInitialReview(freshStore, freshConversations, planId);
        for (const file of DEFAULT_PLAN_DATA_FILES) {
          const source = path.join(directory, file);
          if (await pathExists(source)) await rename(source, path.join(previous, file));
        }
        await writeFile(path.join(stage, "ready"), "", { flag: "wx" });
      } catch (error) {
        await settlePlanReset(planId);
        throw error;
      }
      await settlePlanReset(planId);
      const planStore = await createLocalStore(directory, { planId });
      const conversationStore = await createConversationStore(directory, planId);
      const memoryStore = await createPlanMemoryStore(directory, planId);
      stores.set(planId, planStore);
      conversationStores.set(planId, conversationStore);
      memoryStores.set(planId, memoryStore);
      activeStore = planStore;
      return { status: "reset", planId };
    });
  }

  async function deletePlan(planId, confirmationName) {
    return serializeMutation(async () => {
      if (!validPlanId(planId)) throw new TypeError("計劃識別資料格式不正確。");
      const target = index.plans.find((plan) => plan.planId === planId);
      if (!target) throw new PlanWorkspaceError(404, "找不到這個計劃。");
      if (normalizeName(confirmationName) !== target.displayName) {
        throw new PlanWorkspaceError(409, "輸入的計劃名稱不相符，沒有刪除資料。");
      }
      if (index.plans.length <= 1) {
        throw new PlanWorkspaceError(409, "至少要保留一份計劃；請先建立另一份，再刪除這份計劃。");
      }

      const planDirectory = await directoryFor(planId);
      const stagingDirectory = path.join(planId === DEFAULT_PLAN_ID ? rootDirectory : path.dirname(planDirectory), ".plan-delete-" + planId);
      if (await pathExists(stagingDirectory)) {
        throw new PlanWorkspaceError(409, "這份計劃的本機檔案正等待清理，請重新啟動工作區後再試。");
      }
      const wasActive = activePlanId === planId;
      const fallback = wasActive
        ? index.plans.find((plan) => plan.planId === DEFAULT_PLAN_ID && plan.planId !== planId) ?? index.plans.find((plan) => plan.planId !== planId)
        : null;
      const nextIndex = {
        ...index,
        activePlanId: wasActive ? fallback.planId : index.activePlanId,
        plans: index.plans.filter((plan) => plan.planId !== planId)
      };

      let movedDefaultFiles = [];
      if (planId === DEFAULT_PLAN_ID) {
        await mkdir(stagingDirectory, { recursive: false, mode: 0o700 });
        try {
          if (!await pathExists(path.join(planDirectory, "northstar-v4.json"))) {
            throw new Error("預設計劃的資料檔不存在；沒有刪除資料。");
          }
          for (const fileName of DEFAULT_PLAN_DATA_FILES) {
            const source = path.join(planDirectory, fileName);
            if (!await pathExists(source)) continue;
            const destination = path.join(stagingDirectory, fileName);
            await rename(source, destination);
            movedDefaultFiles.push({ source, destination });
          }
        } catch (error) {
          for (const moved of movedDefaultFiles.reverse()) await rename(moved.destination, moved.source).catch(() => undefined);
          await rm(stagingDirectory, { recursive: true, force: true }).catch(() => undefined);
          throw error;
        }
      } else {
        await rename(planDirectory, stagingDirectory);
      }

      try {
        await persistIndex(nextIndex);
      } catch (error) {
        if (planId === DEFAULT_PLAN_ID) {
          for (const moved of movedDefaultFiles.reverse()) await rename(moved.destination, moved.source).catch(() => undefined);
          await rm(stagingDirectory, { recursive: true, force: true }).catch(() => undefined);
        } else {
          await rename(stagingDirectory, planDirectory).catch(() => undefined);
        }
        throw error;
      }

      index = nextIndex;
      if (wasActive) {
        activePlanId = fallback.planId;
        activeStore = stores.get(activePlanId);
      }
      stores.delete(planId);
      conversationStores.delete(planId);
      memoryStores.delete(planId);
      let cleanupPending = false;
      try {
        await rm(stagingDirectory, { recursive: true, force: false });
      } catch {
        cleanupPending = true;
      }
      return {
        status: "deleted",
        deletedPlanId: planId,
        deletedPlanName: target.displayName,
        activePlanId,
        cleanupPending
      };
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
    renamePlan,
    deletePlan,
    resetPlan,
    activatePlan,
    hasPlan: (planId) => index.plans.some((plan) => plan.planId === planId),
    async getConversationMessages() {
      return conversationStores.get(activePlanId).getMessages();
    },
    async getConversationWithAudits({ interactiveQuestions = false } = {}) {
      return serializeMutation(async () => {
        const store=conversationStores.get(activePlanId);
        const conversationId=store.getActiveConversationId();
        const rawMessages = await store.getMessages(conversationId);
        const financialRevision = interactiveQuestions ? (await stores.get(activePlanId).getSnapshot()).plan.activeRevisionId : undefined;
        const messages=rawMessages.map(message => {
          if (!message.questionSession) return message;
          const { questionSession, ...rest } = message;
          return interactiveQuestions ? { ...rest, questionSession: publicQuestionSession(questionSession, { messages: rawMessages, financialRevision }) } : rest;
        });
        const response={planId:activePlanId,conversationId,messages};
        try {
          const audits=await readAdvisorAudits(await directoryFor(activePlanId),activePlanId,conversationId,messages);
          if (audits.length) response.operationAudits=audits;
        } catch { response.auditUnavailable=true; }
        return response;
      });
    },
    async recordConversationAudit(planId,conversationId,assistantMessageId,audit) {
      return serializeMutation(async () => {
        if(planId!==activePlanId || conversationId!==conversationStores.get(planId).getActiveConversationId()) {
          throw new Error("Audit scope changed");
        }
        const messages=await conversationStores.get(planId).getMessages(conversationId);
        return appendAdvisorAudit(await directoryFor(planId),planId,conversationId,messages,assistantMessageId,audit);
      });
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
      return serializeMutation(async () => {
        const result=await conversationStores.get(activePlanId).delete(conversationId);
        await removeAdvisorAudits(await directoryFor(activePlanId),conversationId);
        return result;
      });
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
    async respondToQuestions(input) {
      return serializeMutation(async () => {
        if (input?.planId !== activePlanId) throw new Error("Question plan mismatch");
        const financialRevision = (await stores.get(activePlanId).getSnapshot()).plan.activeRevisionId;
        const conversationStore = conversationStores.get(activePlanId);
        const result = await conversationStore.respondToQuestions(input, { financialRevision });
        const messages = await conversationStore.getMessages();
        return { ...result, session: publicQuestionSession(result.session, { messages, financialRevision }) };
      });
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
