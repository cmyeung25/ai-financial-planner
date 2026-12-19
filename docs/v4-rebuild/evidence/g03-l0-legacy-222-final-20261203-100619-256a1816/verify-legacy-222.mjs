import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const evidenceDirectory = path.dirname(fileURLToPath(import.meta.url));
const rootDirectory = path.resolve(evidenceDirectory, "../../../../");
const legacyDirectory = path.join(rootDirectory, "docs", "v4-rebuild", "evidence", "g03-sk1-20261202-230306-6651fb02");
const start = JSON.parse(await readFile(path.join(legacyDirectory, "legacy-222-integrity-start.json"), "utf8"));
const previousEnd = JSON.parse(await readFile(path.join(legacyDirectory, "legacy-222-integrity-end.json"), "utf8"));
const results = [];
for (const baseline of start.results) {
  const fullPath = path.resolve(rootDirectory, baseline.path.replace(/[\\/]/gu, path.sep));
  try {
    const bytes = await readFile(fullPath);
    const actual = createHash("sha256").update(bytes).digest("hex").toUpperCase();
    results.push({ path: baseline.path, expected: baseline.actual ?? baseline.expected, actual,
      exists: true, unchanged: actual === (baseline.actual ?? baseline.expected) });
  } catch {
    results.push({ path: baseline.path, expected: baseline.actual ?? baseline.expected,
      actual: null, exists: false, unchanged: false });
  }
}
const unchanged = results.filter((item) => item.unchanged).length;
const report = { schemaVersion: "northstar-g03-l0-legacy-222-integrity@1.0.0",
  checkedAt: new Date().toISOString(), baselineArtifact: path.join(legacyDirectory, "legacy-222-integrity-start.json"),
  previousEndArtifact: path.join(legacyDirectory, "legacy-222-integrity-end.json"),
  previousEndSummary: { checked: previousEnd.checked, unchanged: previousEnd.unchanged,
    changedOrMissing: previousEnd.changedOrMissing },
  checked: results.length, unchanged, changedOrMissing: results.length - unchanged, results };
const outputPath = path.join(evidenceDirectory, "legacy-222-integrity-g03-l0.json");
await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
process.stdout.write(JSON.stringify({ status: report.changedOrMissing === 0 ? "PASS" : "FAIL",
  checked: report.checked, unchanged: report.unchanged, changedOrMissing: report.changedOrMissing,
  outputPath }, null, 2) + "\n");
if (report.changedOrMissing !== 0) process.exitCode = 1;
