import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTestEvidenceDirectory } from "./test-evidence-directory.mjs";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { directory: evidenceDirectory, runId } = await createTestEvidenceDirectory({
  projectRoot, suite: "full-verify"
});
const env = { ...process.env, NORTHSTAR_TEST_EVIDENCE_DIRECTORY: evidenceDirectory };
const h2cEvidenceDirectory = path.join(evidenceDirectory, "h2c-adversarial");
await mkdir(h2cEvidenceDirectory, { recursive: true });
env.NORTHSTAR_H2C_EVIDENCE_DIRECTORY = h2cEvidenceDirectory;
const steps = [
  ["typecheck", ["scripts/typecheck.mjs"]],
  ["unit-tests", ["--test", "test/**/*.test.mjs"]],
  ["h2c-adversarial-runtime-http", ["scripts/verify-g03-h2c.mjs"]],
  ["verify-demo", ["scripts/verify-demo.mjs"]],
  ["conversation-facts", ["scripts/verify-conversation-facts.mjs"]],
  ["expense-purpose-runtime", ["scripts/verify-expense-purpose-runtime.mjs"]],
  ["h1-harness-regression", ["scripts/verify-g03-h1-harness.mjs"]],
  ["actuals", ["scripts/verify-actuals.mjs"]],
  ["consent", ["scripts/verify-model-consent.mjs"]],
  ["chatgpt-plan", ["scripts/verify-chatgpt-plan.mjs"]],
  ["build", ["scripts/build.mjs"]],
  ["built-demo", ["scripts/verify-demo.mjs", "--built"]],
  ["built-conversation-facts", ["scripts/verify-conversation-facts.mjs", "--built"]]
];
const results = [];

for (const [name, args] of steps) {
  const child = spawn(process.execPath, args, { cwd: projectRoot, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => { stdout += chunk; process.stdout.write(chunk); });
  child.stderr.on("data", (chunk) => { stderr += chunk; process.stderr.write(chunk); });
  const exitCode = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
  const logPath = path.join(evidenceDirectory, `${results.length + 1}-${name}.log`);
  await writeFile(logPath, `COMMAND: node ${args.join(" ")}\nEXIT_CODE: ${exitCode}\n\nSTDOUT\n${stdout}\nSTDERR\n${stderr}`, { encoding: "utf8", flag: "wx" });
  results.push({ name, command: `node ${args.join(" ")}`, exitCode, log: logPath });
  process.stdout.write(`[verify] ${name}: exit ${exitCode}\n`);
  if (exitCode !== 0) break;
}

const summary = { runId, evidenceDirectory, startedAt: new Date().toISOString(), results,
  status: results.length === steps.length && results.every((item) => item.exitCode === 0) ? "PASS" : "FAIL" };
await writeFile(path.join(evidenceDirectory, "summary.json"), JSON.stringify(summary, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
process.stdout.write(`[verify] ${summary.status}; ${results.length}/${steps.length} steps; evidence=${evidenceDirectory}\n`);
if (summary.status !== "PASS") process.exitCode = 1;
