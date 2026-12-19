import { readFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

export const ADVISOR_SKILL_CATALOG_VERSION = "1.0.0";
export const ADVISOR_SKILL_TOOL_IDS = Object.freeze(["advisor.read_skill", "advisor.load_tools"]);
export const ADVISOR_CONTEXT_ACTIVATION_TOOL_ID = "advisor.activate_context";
export const ADVISOR_CONTEXT_ACTIVATION_TOOL_IDS = Object.freeze([ADVISOR_CONTEXT_ACTIVATION_TOOL_ID]);
export const MAX_ACTIVATED_SKILLS = 2;
export const MAX_ACTIVATED_TOOLS = 12;

const ADVISOR_SKILLS = Object.freeze([
  Object.freeze({
    id: "household-cashflow",
    name: "家庭現金流",
    description: "整理家庭收入、每月預算、實際開支及相關追問。",
    version: "1.0.0",
    availableWhen: "相應 Skill harness opt-in 已啟用；模型可按需要載入 playbook。",
    path: new URL("./skills/household-cashflow/SKILL.md", import.meta.url)
  }),
  Object.freeze({
    id: "property-planning",
    name: "置業規劃",
    description: "回應買樓、持有成本、按揭情境及所需資料。",
    version: "1.0.0",
    availableWhen: "相應 Skill harness opt-in 已啟用；模型可按需要載入 playbook。",
    path: new URL("./skills/property-planning/SKILL.md", import.meta.url)
  })
]);

export function advisorSkillCatalog() {
  return ADVISOR_SKILLS.map(({ id, name, description, version, availableWhen }) =>
    ({ id, name, description, version, availableWhen }));
}

export function advisorSkillById(skillId) {
  return ADVISOR_SKILLS.find((skill) => skill.id === skillId) ?? null;
}

export async function readAdvisorSkill(skillId) {
  const skill = advisorSkillById(skillId);
  if (!skill) return { type: "advisor-skill-read", status: "not_found", skillId: null };
  const filePath = fileURLToPath(skill.path);
  const content = await readFile(filePath, "utf8");
  const bytes = Buffer.byteLength(content, "utf8");
  if (bytes > 12_000) throw new Error("Advisor playbook exceeds its bounded size.");
  return {
    type: "advisor-skill-read",
    status: "loaded",
    skill: { id: skill.id, name: skill.name, version: skill.version },
    content,
    contentBytes: bytes,
    persistent: false
  };
}

export function skillAwareToolDirectory(catalog, authorizedToolIds) {
  const authorized = new Set(authorizedToolIds);
  const capabilityIndex = catalog.listTools()
    .filter((entry) => authorized.has(entry.id))
    .map((entry) => ({
      id: entry.id,
      access: entry.access,
      confirmation: entry.confirmation,
      purpose: String(entry.purpose ?? entry.description ?? "").slice(0, 180)
    }));
  return [
    {
      kind: "advisor-skill-catalog",
      version: ADVISOR_SKILL_CATALOG_VERSION,
      selection: "model_decides",
      skills: advisorSkillCatalog()
    },
    {
      kind: "authorized-platform-capability-index",
      note: "Index entries are available to request but their schemas are initially unloaded. An unloaded schema is not evidence that the user's intent is absent. Load only exact IDs in this authorized index.",
      capabilities: capabilityIndex
    }
  ];
}

export function activationAwareToolDirectory(catalog, authorizedToolIds, contextToken) {
  return [
    ...skillAwareToolDirectory(catalog, authorizedToolIds),
    {
      kind: "advisor-context-activation",
      catalogVersion: ADVISOR_SKILL_CATALOG_VERSION,
      contextToken,
      note: "Choose any relevant skills and exact authorized tool IDs together. A missing schema is not evidence that the intent is absent. This token is run-local; re-activate after the platform reports a changed plan, revision, scope or authorization context."
    }
  ];
}

function validUniqueIds(values, maximum) {
  return Array.isArray(values) && values.length <= maximum &&
    values.every((value) => typeof value === "string" && value.trim().length > 0) &&
    new Set(values).size === values.length;
}

export function advisorToolSchemaFingerprint(inputSchema) {
  return createHash("sha256").update(JSON.stringify(inputSchema ?? null)).digest("hex");
}

export function advisorActivationContextFingerprint({
  planId,
  authorizedToolIds,
  dataVersion,
  scopeEpoch,
  catalogVersion = ADVISOR_SKILL_CATALOG_VERSION,
  schemaFingerprints = {}
}) {
  const canonical = {
    planId: typeof planId === "string" ? planId : null,
    authorizedToolIds: [...authorizedToolIds].sort(),
    dataVersion: typeof dataVersion === "string" ? dataVersion : null,
    scopeEpoch: Number.isInteger(scopeEpoch) ? scopeEpoch : 0,
    catalogVersion,
    schemaFingerprints: Object.fromEntries(Object.entries(schemaFingerprints).sort(([a], [b]) => a.localeCompare(b)))
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

export function rotateAdvisorActivationContext(state, reason = "context_changed") {
  if (!state || !(state.loadedToolIds instanceof Set)) return null;
  state.loadedToolIds.clear();
  state.contextToken = "activation-context-" + randomUUID();
  state.contextGeneration = (state.contextGeneration ?? 0) + 1;
  state.lastInvalidationReason = reason;
  return state.contextToken;
}

export function refreshAdvisorActivationContext(state, bindingFingerprint) {
  if (!state || typeof bindingFingerprint !== "string" || !bindingFingerprint) return false;
  if (state.bindingFingerprint === bindingFingerprint) return false;
  state.bindingFingerprint = bindingFingerprint;
  rotateAdvisorActivationContext(state, "binding_changed");
  return true;
}

export async function activateAuthorizedAdvisorContext(input, {
  catalog,
  authorizedToolIds,
  loadedToolIds,
  loadedSkillVersions,
  availableSchemaIds,
  expectedContextToken,
  maxSkills = MAX_ACTIVATED_SKILLS,
  maxTools = MAX_ACTIVATED_TOOLS
}) {
  const reject = (reason, extra = {}) => ({
    type: "advisor-context-activation",
    status: "rejected",
    reason,
    activatedSkillIds: [],
    enabledToolIds: [],
    persistent: false,
    ...extra
  });
  if (!input || typeof input !== "object" ||
      !validUniqueIds(input.skillIds, maxSkills) || !validUniqueIds(input.toolIds, maxTools) ||
      input.skillIds.length + input.toolIds.length === 0) {
    return reject("invalid_or_empty_activation_request");
  }
  if (input.catalogVersion !== ADVISOR_SKILL_CATALOG_VERSION) {
    return reject("catalog_version_mismatch", { expectedCatalogVersion: ADVISOR_SKILL_CATALOG_VERSION });
  }
  if (typeof expectedContextToken !== "string" || !expectedContextToken ||
      input.contextToken !== expectedContextToken) {
    return reject("stale_activation_context");
  }

  const skills = input.skillIds.map((id) => advisorSkillById(id));
  if (skills.some((skill) => !skill)) return reject("skill_not_allowlisted");
  const authorized = new Set(authorizedToolIds);
  const requestedUnauthorized = input.toolIds.filter((id) => !authorized.has(id));
  if (requestedUnauthorized.length) {
    return reject("tool_not_authorized_for_this_run", { rejectedToolIds: requestedUnauthorized });
  }
  const directory = new Map(catalog.listTools().map((entry) => [entry.id, entry]));
  const invalidSchemas = input.toolIds.filter((id) => !availableSchemaIds.has(id) ||
    !directory.get(id)?.inputSchema || !directory.get(id)?.description);
  if (invalidSchemas.length) {
    return reject("tool_schema_unavailable_or_version_invalid", { rejectedToolIds: invalidSchemas });
  }

  const alreadyActiveSkillIds = input.skillIds.filter((id) =>
    loadedSkillVersions.get(id) === advisorSkillById(id).version);
  const skillsToRead = skills.filter((skill) => !alreadyActiveSkillIds.includes(skill.id));
  let loadedSkills;
  try {
    loadedSkills = await Promise.all(skillsToRead.map((skill) => readAdvisorSkill(skill.id)));
  } catch (error) {
    return reject("skill_read_failed", { errorName: error?.name ?? "Error" });
  }
  if (loadedSkills.some((result) => result.status !== "loaded" ||
      result.skill.version !== advisorSkillById(result.skill.id)?.version)) {
    return reject("skill_version_mismatch");
  }

  const alreadyEnabledToolIds = input.toolIds.filter((id) => loadedToolIds.has(id));
  const enabledToolIds = input.toolIds.filter((id) => !loadedToolIds.has(id));
  const toolSchemas = input.toolIds.map((id) => ({
    id,
    description: directory.get(id).description,
    access: directory.get(id).access,
    confirmation: directory.get(id).confirmation,
    schemaFingerprint: advisorToolSchemaFingerprint(directory.get(id).inputSchema),
    availableOnNextModelCall: true
  }));

  // Mutate the run-local activation state only after every requested ID and file has validated.
  for (const result of loadedSkills) loadedSkillVersions.set(result.skill.id, result.skill.version);
  for (const id of enabledToolIds) loadedToolIds.add(id);
  return {
    type: "advisor-context-activation",
    status: "activated",
    catalogVersion: ADVISOR_SKILL_CATALOG_VERSION,
    contextToken: expectedContextToken,
    activatedSkillIds: loadedSkills.map((result) => result.skill.id),
    alreadyActiveSkillIds,
    skillGuidance: loadedSkills.map((result) => ({
      id: result.skill.id,
      name: result.skill.name,
      version: result.skill.version,
      content: result.content,
      contentBytes: result.contentBytes
    })),
    enabledToolIds,
    alreadyEnabledToolIds,
    toolSchemas,
    persistent: false
  };
}

export function enableAuthorizedToolSchemas(toolIds, { authorizedToolIds, loadedToolIds, maxTools = 12 }) {
  if (!Array.isArray(toolIds) || toolIds.length < 1 || toolIds.length > maxTools ||
      toolIds.some((id) => typeof id !== "string" || !id.trim())) {
    return { type: "advisor-tool-load", status: "rejected", enabledToolIds: [], reason: "invalid_tool_list" };
  }
  const unique = [...new Set(toolIds)];
  if (unique.length !== toolIds.length) {
    return { type: "advisor-tool-load", status: "rejected", enabledToolIds: [], reason: "duplicate_tool_id" };
  }
  const authorized = new Set(authorizedToolIds);
  const rejected = unique.filter((id) => !authorized.has(id));
  if (rejected.length) {
    return { type: "advisor-tool-load", status: "rejected", enabledToolIds: [], rejectedToolIds: rejected,
      reason: "tool_not_authorized_for_this_run" };
  }
  const alreadyLoadedToolIds = unique.filter((id) => loadedToolIds.has(id));
  const enabledToolIds = unique.filter((id) => !loadedToolIds.has(id));
  for (const id of enabledToolIds) loadedToolIds.add(id);
  return { type: "advisor-tool-load", status: "loaded", enabledToolIds, alreadyLoadedToolIds,
    availableOnNextModelCall: true, persistent: false };
}
