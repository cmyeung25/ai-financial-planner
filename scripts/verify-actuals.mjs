import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const demo = await startPortlessE2EDemo({
  routeName: "northstar-v4-verify-actuals",
  serverPath: path.join(rootDirectory, process.argv.includes("--built") ? "dist" : ".", "src", "server.mjs"),
  dataPrefix: "northstar-v4-actuals-"
});
const { baseUrl } = demo;

async function request(url, options = {}) {
  const response = await demo.fetch(url, options);
  const body = options.rawText ? await response.text() : await response.json();
  return { response, body };
}

async function post(route, token, origin, body) {
  return request(baseUrl + route, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Origin": origin,
      "X-Northstar-Session": token
    },
    body: JSON.stringify(body)
  });
}

function parseSse(rawText) {
  return rawText.split(/\r?\n\r?\n/u).flatMap((frame) => {
    let id = null;
    const data = [];
    for (const line of frame.replace(/\r\n/gu, "\n").split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const separator = line.indexOf(":");
      const field = separator < 0 ? line : line.slice(0, separator);
      let value = separator < 0 ? "" : line.slice(separator + 1);
      if (value.startsWith(" ")) value = value.slice(1);
      if (field === "id") id = Number(value);
      else if (field === "data") data.push(value);
    }
    return id === null || !data.length ? [] : [{ id, data: JSON.parse(data.join("\n")) }];
  });
}

async function runIntent(token, origin, text) {
  const started = await post("/api/runs", token, origin, { action: "intent", text });
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  const stream = await request(baseUrl + "/api/runs/" + encodeURIComponent(started.body.runId) + "/events", {
    headers: { "X-Northstar-Session": token, "Last-Event-ID": "0", "Accept": "text/event-stream" },
    rawText: true
  });
  assert.equal(stream.response.status, 200, stream.body);
  const events = parseSse(stream.body).map((event) => event.data);
  assert.equal(events.at(-1)?.type, "result");
  return { ...events.at(-1).result, events };
}

async function run() {
    const origin = new URL(baseUrl).origin;
    const page = await request(baseUrl + "/", { rawText: true });
    assert.equal(page.response.status, 200);
    const token = page.body.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
    assert.ok(token, "the local page should issue its per-process synthetic test token");
    const authHeaders = { "X-Northstar-Session": token };

    const intent = await runIntent(token, origin, "請記錄一筆單一現金帳戶的餘額觀察");
    assert.equal(intent.actualObservationForm.formId, "actual-cash-observation-v1");
    assert.equal(intent.actualObservationAction, "record");
    assert.ok(intent.events.some((event) => event.type === "actual-observation-form"));
    assert.match(intent.final.text, /指定日期的現金餘額記錄/u);
    const initial = await request(baseUrl + "/api/state", { headers: authHeaders });
    assert.equal(initial.body.plan.revisionNumber, 0, "the selected form does not write a plan revision");
    assert.deepEqual(initial.body.actualObservations, []);

    const missingLabel = await post("/api/actuals/preview", token, origin, {
      amount: "5000", asOfDate: "2026-10-17", certainty: "estimate", scopeId: "single_cash_account"
    });
    assert.equal(missingLabel.response.status, 400, "new cash-account observations need a short local label");
    const firstPreview = await post("/api/actuals/preview", token, origin, {
      accountLabel: "Synthetic daily account",
      amount: "5000", asOfDate: "2026-10-17", certainty: "estimate", scopeId: "single_cash_account"
    });
    assert.equal(firstPreview.response.status, 200, JSON.stringify(firstPreview.body));
    const firstSaved = await post("/api/actuals/confirm", token, origin, {
      candidateId: firstPreview.body.candidateId,
      confirmationToken: firstPreview.body.confirmationToken,
      confirmed: true
    });
    assert.equal(firstSaved.response.status, 200, JSON.stringify(firstSaved.body));
    const firstObservationId = firstSaved.body.observation.observationId;
    assert.equal(firstSaved.body.observation.accountLabel, "Synthetic daily account");
    assert.equal(firstSaved.body.observation.certainty, "estimate");

    const unchangedIntent = await runIntent(token, origin, "請記錄一筆現金戶口餘額未變");
    assert.equal(unchangedIntent.actualObservationAction, "unchanged");
    assert.ok(unchangedIntent.events.some((event) => event.type === "actual-observation-form" && event.observationAction === "unchanged"));
    assert.match(unchangedIntent.final.text, /列出可沿用的一筆記錄/u);

    const invalidUnchangedAmount = await post("/api/actuals/preview", token, origin, {
      accountLabel: "Synthetic daily account", amount: "5001", asOfDate: "2026-10-18", certainty: "estimate",
      scopeId: "single_cash_account", supersedesObservationId: firstObservationId, unchanged: true
    });
    assert.equal(invalidUnchangedAmount.response.status, 400, "unchanged cannot introduce a different amount");
    const invalidUnchangedDate = await post("/api/actuals/preview", token, origin, {
      accountLabel: "Synthetic daily account", amount: "5000", asOfDate: "2026-10-17", certainty: "estimate",
      scopeId: "single_cash_account", supersedesObservationId: firstObservationId, unchanged: true
    });
    assert.equal(invalidUnchangedDate.response.status, 400, "unchanged requires a strictly later observation date");
    const unchangedPreview = await post("/api/actuals/preview", token, origin, {
      accountLabel: "Synthetic daily account", amount: "5000", asOfDate: "2026-10-18", certainty: "estimate",
      scopeId: "single_cash_account", supersedesObservationId: firstObservationId, unchanged: true
    });
    assert.equal(unchangedPreview.response.status, 200, JSON.stringify(unchangedPreview.body));
    assert.equal(unchangedPreview.body.observation.observationKind, "unchanged");
    assert.equal(unchangedPreview.body.supersedesObservation.amountCents, "500000");
    const unchangedSaved = await post("/api/actuals/confirm", token, origin, {
      candidateId: unchangedPreview.body.candidateId,
      confirmationToken: unchangedPreview.body.confirmationToken,
      confirmed: true
    });
    assert.equal(unchangedSaved.response.status, 200, JSON.stringify(unchangedSaved.body));
    const unchangedObservationId = unchangedSaved.body.observation.observationId;
    assert.equal(unchangedSaved.body.observation.observationKind, "unchanged");
    assert.equal(unchangedSaved.body.observation.amountCents, "500000");
    assert.equal(unchangedSaved.body.observation.certainty, "estimate");

    const secondPreview = await post("/api/actuals/preview", token, origin, {
      accountLabel: "Synthetic savings account",
      amount: "8500", asOfDate: "2026-10-17", certainty: "confirmed", scopeId: "single_cash_account"
    });
    assert.equal(secondPreview.response.status, 200, JSON.stringify(secondPreview.body));
    const secondSaved = await post("/api/actuals/confirm", token, origin, {
      candidateId: secondPreview.body.candidateId,
      confirmationToken: secondPreview.body.confirmationToken,
      confirmed: true
    });
    assert.equal(secondSaved.response.status, 200, JSON.stringify(secondSaved.body));
    assert.equal(secondSaved.body.observation.accountLabel, "Synthetic savings account");
    const twoAccounts = await request(baseUrl + "/api/state", { headers: authHeaders });
    assert.deepEqual(twoAccounts.body.actualObservations.map((item) => item.accountLabel), [
      "Synthetic daily account", "Synthetic daily account", "Synthetic savings account"
    ]);
    assert.equal(twoAccounts.body.plan.revisionNumber, 0, "Actual writes do not touch Current");

    const wrongScope = await post("/api/actuals/preview", token, origin, {
      accountLabel: null, amount: "4500", asOfDate: "2026-10-17", certainty: "confirmed",
      scopeId: "cash_on_hand", supersedesObservationId: firstObservationId
    });
    assert.equal(wrongScope.response.status, 400, "correction cannot change scope");
    const wrongAccount = await post("/api/actuals/preview", token, origin, {
      accountLabel: "Synthetic savings account", amount: "4500", asOfDate: "2026-10-17", certainty: "confirmed",
      scopeId: "single_cash_account", supersedesObservationId: firstObservationId
    });
    assert.equal(wrongAccount.response.status, 400, "correction cannot branch into another labeled account");
    const correction = await post("/api/actuals/preview", token, origin, {
      accountLabel: "Synthetic daily account", amount: "5200", asOfDate: "2026-10-19", certainty: "confirmed",
      scopeId: "single_cash_account", supersedesObservationId: unchangedObservationId
    });
    assert.equal(correction.response.status, 200, JSON.stringify(correction.body));
    const racingCorrection = await post("/api/actuals/preview", token, origin, {
      accountLabel: "Synthetic daily account", amount: "5100", asOfDate: "2026-10-19", certainty: "confirmed",
      scopeId: "single_cash_account", supersedesObservationId: unchangedObservationId
    });
    assert.equal(racingCorrection.response.status, 200);
    const savedCorrection = await post("/api/actuals/confirm", token, origin, {
      candidateId: correction.body.candidateId,
      confirmationToken: correction.body.confirmationToken,
      confirmed: true
    });
    assert.equal(savedCorrection.response.status, 200, JSON.stringify(savedCorrection.body));
    const threeObservations = await request(baseUrl + "/api/state", { headers: authHeaders });
    assert.equal(threeObservations.body.actualObservations.length, 4);
    assert.equal(threeObservations.body.actualObservations[0].amountCents, "500000");
    assert.equal(threeObservations.body.actualObservations[1].observationKind, "unchanged");
    assert.equal(threeObservations.body.actualObservations[1].supersedesObservationId, firstObservationId);
    assert.equal(threeObservations.body.actualObservations[2].accountLabel, "Synthetic savings account");
    assert.equal(threeObservations.body.actualObservations[3].supersedesObservationId, unchangedObservationId);
    assert.equal(threeObservations.body.actualObservations[3].observationKind, "correction");
    assert.equal(threeObservations.body.actualObservations[3].accountLabel, "Synthetic daily account");
    assert.equal(threeObservations.body.plan.revisionNumber, 0);
    const staleConfirm = await post("/api/actuals/confirm", token, origin, {
      candidateId: racingCorrection.body.candidateId,
      confirmationToken: racingCorrection.body.confirmationToken,
      confirmed: true
    });
    assert.equal(staleConfirm.response.status, 409, "a concurrent correction cannot branch history");
    const stalePreview = await post("/api/actuals/preview", token, origin, {
      accountLabel: "Synthetic daily account", amount: "5100", asOfDate: "2026-10-19", certainty: "confirmed",
      scopeId: "single_cash_account", supersedesObservationId: firstObservationId
    });
    assert.equal(stalePreview.response.status, 409);

    const backup = await request(baseUrl + "/api/backup", { headers: authHeaders });
    assert.equal(backup.response.status, 200);
    assert.equal(backup.body.payload.schemaVersion, "northstar-local-store-11");
    const restorePreview = await post("/api/backup/preview", token, origin, { backup: backup.body });
    assert.equal(restorePreview.response.status, 200, JSON.stringify(restorePreview.body));
    assert.equal(restorePreview.body.actualObservationCount, 4);
    const restored = await post("/api/backup/confirm", token, origin, {
      candidateId: restorePreview.body.candidateId,
      confirmationToken: restorePreview.body.confirmationToken,
      confirmed: true
    });
    assert.equal(restored.response.status, 200, JSON.stringify(restored.body));
    const afterRestore = await request(baseUrl + "/api/state", { headers: authHeaders });
    assert.deepEqual(afterRestore.body.actualObservations.map((item) => item.accountLabel), [
      "Synthetic daily account", "Synthetic daily account", "Synthetic savings account", "Synthetic daily account"
    ]);
    assert.equal(afterRestore.body.actualObservations[1].observationKind, "unchanged");
    assert.equal(afterRestore.body.plan.revisionNumber, 0);
    process.stdout.write("PASS: explicit natural-language intent selects the typed Actual Canvas form without saving\n");
    process.stdout.write("PASS: separate labeled cash observations persist locally; partial entries remain independent\n");
    process.stdout.write("PASS: unchanged observations preserve source amount/certainty and stale branches are rejected\n");
    process.stdout.write("PASS: scope/account-safe append-only corrections reject stale branches\n");
    process.stdout.write("PASS: backup/restore preserves Actual account labels without touching Current\n");
}

try {
  await run();
} catch (error) {
  process.stderr.write("FAIL: " + error.stack + "\n");
  process.exitCode = 1;
} finally {
  try {
    await demo.cleanup();
  } catch (error) {
    process.stderr.write("CLEANUP FAILED: " + error.message + "\n");
    process.exitCode = 1;
  }
}
