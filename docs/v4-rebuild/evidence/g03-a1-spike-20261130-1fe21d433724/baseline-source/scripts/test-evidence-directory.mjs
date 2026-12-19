import { mkdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export async function createTestEvidenceDirectory({ projectRoot, suite, parentDirectory = process.env.NORTHSTAR_TEST_EVIDENCE_DIRECTORY } = {}) {
  if (!projectRoot || !suite || !/^[a-z0-9-]+$/u.test(suite)) throw new Error("A project root and safe evidence suite name are required.");
  const base = parentDirectory
    ? path.resolve(parentDirectory)
    : path.join(projectRoot, "docs", "v4-rebuild", "evidence", "test-runs");
  const runId = new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID();
  const directory = path.join(base, `${suite}-${runId}`);
  await mkdir(base, { recursive: true });
  await mkdir(directory);
  return { directory, runId };
}
