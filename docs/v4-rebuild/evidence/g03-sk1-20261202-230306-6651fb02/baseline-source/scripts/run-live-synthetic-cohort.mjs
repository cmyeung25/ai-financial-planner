import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { REQUIRED_LIVE_PROFILE_IDS } from "./synthetic-evaluation-criteria.mjs";

if (process.env.NORTHSTAR_LIVE_SYNTHETIC_TEST !== "1" && !process.argv.includes("--authorized-live-model")) {
  throw new Error("請先明確設定 NORTHSTAR_LIVE_SYNTHETIC_TEST=1，才會使用即時模型執行合成對話。");
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.test-data/northstar-v4-chatgpt-demo-20261018");
const runnerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), ".live-guided-client-evaluation.mjs");
const cohortId = new Date().toISOString().replace(/[:.]/gu, "-").slice(0, 19) + "-" + randomUUID().slice(0, 8);
const cohortDirectory = path.join(root, "synthetic-cohorts");
await mkdir(cohortDirectory, { recursive: true });
const results = [];

function runProfile(profileId) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [runnerPath, "--profile=" + profileId], {
      cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
      env: { ...process.env, NORTHSTAR_LIVE_SYNTHETIC_TEST: "1" },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let pending = "";
    let summary = null;
    let failure = null;
    const acceptLine = (line) => {
      process.stdout.write(line + "\n");
      if (line.length > 1_000_000) return;
      try {
        const event = JSON.parse(line);
        if (event.event === "evaluation-summary") summary = event;
        if (event.event === "evaluation-failure") failure = event;
      } catch { /* Progress output is best-effort NDJSON. */ }
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      pending += chunk;
      const lines = pending.split(/\r?\n/u);
      pending = lines.pop() ?? "";
      for (const line of lines) if (line) acceptLine(line);
    });
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));
    child.on("error", (error) => resolve({ profileId, summary: null, failure: { message: error.message }, exitCode: 1 }));
    child.on("close", (exitCode) => {
      if (pending.trim()) acceptLine(pending);
      resolve({
        profileId,
        planId: summary?.planId ?? failure?.planId ?? null,
        reportPath: summary?.reportPath ?? null,
        acceptance: summary?.acceptance ?? null,
        averageUsefulnessScore: summary?.averageUsefulnessScore ?? null,
        minimumUsefulnessScore: summary?.minimumUsefulnessScore ?? null,
        actionsUsed: summary?.actionsUsed ?? failure?.actionsUsed ?? null,
        summary: summary ? { event: summary.event, passed: summary.acceptance?.passed ?? false } : null,
        failure: failure?.message ?? (!summary ? "沒有收到完整評估摘要。" : null),
        exitCode
      });
    });
  });
}

for (const profileId of REQUIRED_LIVE_PROFILE_IDS) {
  const result = await runProfile(profileId);
  results.push(result);
  if (!result.summary) break;
}

const cohort = {
  event: "synthetic-cohort-summary",
  cohortId,
  modelRequirement: { modelId: "gpt-6-luna", reasoningEffort: "high", liveOnly: true },
  maximumActionsPerProfile: 20,
  requiredMinimumPerRound: 4,
  requiredOverallAverage: 4,
  requiredProfiles: REQUIRED_LIVE_PROFILE_IDS,
  completedProfiles: results.map((result) => result.profileId),
  passed: results.length === REQUIRED_LIVE_PROFILE_IDS.length && results.every((result) => result.summary?.passed),
  results
};
const reportPath = path.join(cohortDirectory, "cohort-" + cohortId + ".json");
await writeFile(reportPath, JSON.stringify(cohort, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
console.log(JSON.stringify({ ...cohort, reportPath }));
if (!cohort.passed) process.exitCode = 1;
