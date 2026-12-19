import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptedScenario = process.env.NORTHSTAR_G03_S2_BROWSER_SCENARIO ?? "all-budget";
if (!["all-budget", "stale-after-canvas-edit", "stale-after-canvas-delete", "source-capture-diagnostic"].includes(scriptedScenario)) {
  throw new Error("Unsupported G03-S2 Browser fixture scenario.");
}
const demo = await startPortlessE2EDemo({
  routeName: "northstar-v4-g03-s2-browser",
  serverPath: path.join(rootDirectory, "src", "server.mjs"),
  dataPrefix: "g03-s2-browser-",
  envOverrides: {
    NODE_ENV: "test",
    NORTHSTAR_TEST_ADVISOR_MODULE: path.join(rootDirectory, "test-support", "scripted-expense-purpose-model.mjs"),
    NORTHSTAR_TEST_ADVISOR_SCENARIO: scriptedScenario,
    NORTHSTAR_TEST_FULL_SYNTHETIC_TRACE: "1",
    NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2: "1"
  }
});

process.stdout.write("READY " + demo.baseUrl + "\n");
process.stdout.write("ISOLATED_DATA " + demo.dataDirectory + "\n");
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  try {
    await demo.cleanup();
    process.stdout.write("CLEANUP PASS\n");
    process.exitCode = 0;
  } catch (error) {
    process.stderr.write("CLEANUP FAIL " + error.message + "\n");
    process.exitCode = 1;
  }
}
process.once("SIGINT", () => { void shutdown().then(() => process.exit()); });
process.once("SIGTERM", () => { void shutdown().then(() => process.exit()); });
await new Promise(() => {});
