import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputDirectory = path.resolve(rootDirectory, "dist");
if (path.dirname(outputDirectory) !== rootDirectory || path.basename(outputDirectory) !== "dist") {
  throw new Error("Build output path is outside the project.");
}

const typecheck = spawnSync(process.execPath, [path.join(rootDirectory, "scripts", "typecheck.mjs")], { cwd: rootDirectory, stdio: "inherit" });
if (typecheck.status !== 0) process.exit(typecheck.status ?? 1);

const sourcePackage = JSON.parse(await readFile(path.join(rootDirectory, "package.json"), "utf8"));
const sourceLock = JSON.parse(await readFile(path.join(rootDirectory, "package-lock.json"), "utf8"));
if (JSON.stringify(sourcePackage.dependencies ?? {}) !== JSON.stringify(sourceLock.packages?.[""]?.dependencies ?? {})) {
  throw new Error("package.json and package-lock.json dependencies do not match.");
}

await rm(outputDirectory, { recursive: true, force: true });
await mkdir(outputDirectory, { recursive: true });
await mkdir(path.join(outputDirectory, "docs", "v4-rebuild"), { recursive: true });
await Promise.all([
  cp(path.join(rootDirectory, "src"), path.join(outputDirectory, "src"), { recursive: true }),
  cp(path.join(rootDirectory, "public"), path.join(outputDirectory, "public"), { recursive: true }),
  cp(path.join(rootDirectory, "docs", "v4-rebuild", "schemas"),
    path.join(outputDirectory, "docs", "v4-rebuild", "schemas"), { recursive: true })
]);
await Promise.all([
  writeFile(path.join(outputDirectory, "package.json"), JSON.stringify({
  name: sourcePackage.name,
  version: sourcePackage.version,
  private: true,
  type: sourcePackage.type,
  engines: sourcePackage.engines,
  scripts: { start: sourcePackage.scripts.start },
  dependencies: sourcePackage.dependencies
  }, null, 2) + "\n", "utf8"),
  cp(path.join(rootDirectory, "package-lock.json"), path.join(outputDirectory, "package-lock.json"))
]);
process.stdout.write("PASS: runnable local package and lockfile written to dist/ (no household data copied).\n");
