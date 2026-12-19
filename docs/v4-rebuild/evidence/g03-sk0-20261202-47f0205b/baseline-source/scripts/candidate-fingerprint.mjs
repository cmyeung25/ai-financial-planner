import { createHash } from "node:crypto";
import { readdir, stat, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const includedRoots = [
  "AGENTS.md",
  "README.md",
  "package.json",
  "package-lock.json",
  "src",
  "public",
  "scripts",
  "test",
  ...Array.from({ length: 10 }, (_, index) => `docs/v4-rebuild/${String(index).padStart(2, "0")}-${[
    "project-start-handoff",
    "product-requirements",
    "architecture-and-framework-selection",
    "ux-specification",
    "domain-and-calculation-contract",
    "tool-and-api-contract",
    "epics-and-user-stories",
    "quality-security-and-evaluation",
    "consistency-and-experience-review",
    "design-system"
  ][index]}.md`),
  "docs/adr/0001-local-demo-slice.md",
  "docs/adr/0002-local-product-slice.md",
  "docs/adr/0003-local-run-events.md",
  "docs/adr/0004-agent-harness-and-local-stack.md",
  "docs/adr/0005-session-only-financial-analysis.md",
  "docs/adr/0006-actual-observation-intake.md",
  "docs/adr/0007-actual-unchanged-observations.md",
  "docs/adr/0008-conversational-fact-capture.md",
  "docs/adr/0009-chatgpt-plan-usage.md"
];

const excludedPaths = [
  ".git/",
  ".northstar-data/",
  ".test-data/",
  "dist/",
  "docs/v4-rebuild/10-local-slice-evidence.md",
  "docs/v4-rebuild/11-candidate-traceability.md"
];

function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

async function collectFiles(absolutePath, relativePath, output) {
  const info = await stat(absolutePath);
  if (info.isFile()) {
    output.push({ absolutePath, relativePath });
    return;
  }
  if (!info.isDirectory()) throw new Error(`Unsupported fingerprint input: ${relativePath}`);
  const entries = await readdir(absolutePath, { withFileTypes: true });
  entries.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
  for (const entry of entries) {
    if (entry.isSymbolicLink()) throw new Error(`Symbolic links are not allowed in fingerprint inputs: ${relativePath}/${entry.name}`);
    const childRelative = `${relativePath}/${entry.name}`;
    await collectFiles(path.join(absolutePath, entry.name), childRelative, output);
  }
}

export async function createCandidateFingerprint(rootDirectory = projectRoot) {
  const entries = [];
  for (const relativeRoot of includedRoots) {
    const absolutePath = path.resolve(rootDirectory, relativeRoot);
    await collectFiles(absolutePath, relativeRoot, entries);
  }
  entries.sort((left, right) => left.relativePath < right.relativePath ? -1 : left.relativePath > right.relativePath ? 1 : 0);

  const files = [];
  for (const entry of entries) {
    const contents = await readFile(entry.absolutePath);
    files.push({
      path: entry.relativePath,
      byteLength: contents.byteLength,
      sha256: sha256(contents)
    });
  }

  const manifest = JSON.stringify({ formatVersion: 1, files });
  return {
    algorithm: "SHA-256",
    formatVersion: 1,
    fingerprint: sha256(manifest),
    fileCount: files.length,
    includedRoots,
    excludedPaths,
    files
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const candidate = await createCandidateFingerprint();
  const output = process.argv.includes("--full")
    ? candidate
    : { ...candidate, files: undefined };
  process.stdout.write(JSON.stringify(output, null, 2) + "\n");
}
