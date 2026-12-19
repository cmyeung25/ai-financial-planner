import { readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoots = ["src", "public", "scripts", "test"].map((item) => path.join(rootDirectory, item));
const files = [];

async function collect(directory) {
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  for (const entry of entries) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) await collect(absolutePath);
    else if (/\.(?:mjs|js)$/u.test(entry.name)) files.push(absolutePath);
  }
}

for (const directory of sourceRoots) await collect(directory);
for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { encoding: "utf8" });
  if (result.status !== 0) {
    process.stderr.write((result.stderr || result.stdout).trim() + "\n");
    process.exitCode = result.status ?? 1;
    process.exit();
  }
}
process.stdout.write("PASS: JavaScript syntax and module sources checked (" + files.length + " files; no static TypeScript checker is configured).\n");
