import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export const ADVISOR_SKILL_CATALOG_VERSION = "1.0.0";
export const ADVISOR_SKILL_TOOL_IDS = Object.freeze(["advisor.read_skill", "advisor.load_tools"]);

const ADVISOR_SKILLS = Object.freeze([
  Object.freeze({
    id: "household-cashflow",
    name: "家庭現金流",
    description: "整理家庭收入、每月預算、實際開支及相關追問。",
    version: "1.0.0",
    availableWhen: "SK0 opt-in 已啟用；模型可按需要讀取 playbook。",
    path: new URL("./skills/household-cashflow/SKILL.md", import.meta.url)
  }),
  Object.freeze({
    id: "property-planning",
    name: "置業規劃",
    description: "回應買樓、持有成本、按揭情境及所需資料。",
    version: "1.0.0",
    availableWhen: "SK0 opt-in 已啟用；模型可按需要讀取 playbook。",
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
