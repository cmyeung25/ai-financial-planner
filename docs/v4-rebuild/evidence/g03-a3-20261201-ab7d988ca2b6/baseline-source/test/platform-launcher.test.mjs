import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("desktop launch uses one stable Portless North Star URL and reuses the named route", async () => {
  const [server, launcher, batch] = await Promise.all([
    readFile(path.join(projectRoot, "src/server.mjs"), "utf8"),
    readFile(path.join(projectRoot, "scripts/start-platform-server.ps1"), "utf8"),
    readFile(path.join(projectRoot, "start-platform-server.bat"), "utf8")
  ]);

  assert.match(server, /process\.env\.PORT \?\? "51854"/u);
  assert.match(launcher, /\$env:PORTLESS_STATE_DIR = .*\.portless-state/u);
  assert.match(launcher, /\$env:PORTLESS_PORT = "1377"/u);
  assert.match(launcher, /\$url = "http:\/\/northstar-v4\.localhost:1377\/"/u);
  assert.match(launcher, /existingIsNorthStar[\s\S]*Start-Process \$url[\s\S]*portlessArgs[\s\S]*npm\.cmd.*start/u);
  assert.match(launcher, /\$portlessNode \$portlessCli @portlessArgs/u);
  assert.doesNotMatch(launcher, /\$env:PORT = "0"/u);
  assert.match(batch, /scripts\\start-platform-server\.ps1/u);
});
