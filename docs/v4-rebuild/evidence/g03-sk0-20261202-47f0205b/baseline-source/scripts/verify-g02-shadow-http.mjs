import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourceText = "我們家庭每月實收收入為 HKD 55,000";
const privateMarker = "G02_SHADOW_HTTP_SYNTHETIC_ONLY";

async function request(fetch, url, options = {}) {
  const response = await fetch(url, options);
  const body = options.text ? await response.text() : await response.json();
  return { response, body };
}

async function post(fetch, baseUrl, route, token, origin, body) {
  return request(fetch, baseUrl + route, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, "X-Northstar-Session": token },
    body: JSON.stringify(body)
  });
}

function parseEvents(rawText) {
  return rawText.split(/\r?\n\r?\n/u).flatMap((frame) => {
    const data = frame.split(/\r?\n/u).find((line) => line.startsWith("data: "));
    if (!data) return [];
    try { return [JSON.parse(data.slice(6))]; } catch { return []; }
  });
}

function normalizedFacts(state) {
  return (state.planning?.financialFacts ?? []).filter((fact) => fact.fieldId === "monthly_income")
    .map(({ fieldId, subjectId, value, unit, currency, cadence, status }) => ({ fieldId, subjectId, value, unit, currency, cadence, status }))
    .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
}

async function runMode(mode) {
  const routeName = `northstar-v4-g02-shadow-${mode}`;
  const demo = await startPortlessE2EDemo({
    routeName,
    serverPath: path.join(rootDirectory, "src", "server.mjs"),
    dataPrefix: `northstar-v4-g02-${mode}-`,
    envOverrides: {
      NORTHSTAR_INTAKE_RECONCILIATION: mode,
      NORTHSTAR_ADVISOR_PROVIDER: "synthetic-local-fixture"
    }
  });
  try {
    const { baseUrl, dataDirectory, fetch: fetchPortless } = demo;
    const page = await request(fetchPortless, baseUrl + "/", { text: true });
    assert.equal(page.response.status, 200);
    const token = page.body.match(/<meta name="ns-token" content="([^"]+)">/u)?.[1];
    assert.ok(token, "local synthetic plan exposes its process-scoped session token");
    const origin = new URL(baseUrl).origin;
    const health = await request(fetchPortless, baseUrl + "/api/health", {
      headers: { "X-Northstar-Session": token }
    });
    assert.equal(health.response.status, 200);
    assert.equal(health.body.providerMode, "synthetic-local-fixture");
    assert.equal(health.body.modelConfigured, false);

    const started = await post(fetchPortless, baseUrl, "/api/runs", token, origin, { action: "intent", text: sourceText });
    assert.equal(started.response.status, 202, JSON.stringify(started.body));
    const stream = await request(fetchPortless, baseUrl + "/api/runs/" + encodeURIComponent(started.body.runId) + "/events", {
      headers: { "X-Northstar-Session": token, "Last-Event-ID": "0", Accept: "text/event-stream" },
      text: true
    });
    assert.equal(stream.response.status, 200);
    const events = parseEvents(stream.body);
    const terminal = events.at(-1);
    assert.equal(terminal?.type, "result", JSON.stringify(events.map((event) => event.type)));
    const reconciliationEvents = events.filter((event) => event.event === "intake_coverage_reconciled");
    if (mode === "off") {
      assert.equal(reconciliationEvents.length, 0, "shadow off suppresses the G02 reconciliation event");
    } else {
      assert.equal(reconciliationEvents.length, 1,
        "shadow on emits one read-only reconciliation event; observed=" + JSON.stringify(events.map((event) => ({ type: event.type, event: event.event }))));
      const serialized = JSON.stringify(reconciliationEvents[0]);
      assert.equal(serialized.includes(sourceText), false, "G02 event must not serialize raw source text");
      assert.equal(serialized.includes("55,000"), false, "G02 event must not serialize the source amount");
      assert.equal(serialized.includes("55000"), false, "G02 event must not serialize a normalized source amount");
      assert.equal(serialized.includes("5500000"), false, "G02 event must not serialize the LocalStore minor-unit amount");
      assert.equal(serialized.includes(privateMarker), false, "fixture marker is not sent into the model or event stream");
      assert.equal(serialized.includes("g02-r1-synthetic-proof-key"), false, "test proof secrets are absent from the serialized event");
      const reconciliation = reconciliationEvents[0].reconciliation;
      assert.equal(reconciliation.overallStatus, "saved", JSON.stringify(reconciliation, null, 2));
      assert.equal(reconciliation.savedCount, 1);
      assert.equal(reconciliation.uniqueSavedRecordCount, 1);
      assert.equal(reconciliation.items[0].status, "saved");
      assert.equal(reconciliation.items[0].persistence.recordIds.length, 1);
      assert.equal(reconciliation.coverage.source.status, "unavailable");
      assert.equal(reconciliation.coverage.semantic.status, "unavailable");
      assert.equal(reconciliation.coverage.submission.ratio, 1);
      assert.equal(reconciliation.coverage.execution.ratio, 1);
      assert.equal(reconciliation.coverage.durable.ratio, 1);
    }

    const stateRead = await request(fetchPortless, baseUrl + "/api/state", {
      headers: { "X-Northstar-Session": token }
    });
    assert.equal(stateRead.response.status, 200);
    assert.equal(stateRead.body.plan.revisionNumber, 1);
    assert.deepEqual(normalizedFacts(stateRead.body), [{
      fieldId: "monthly_income", subjectId: null, value: "5500000", unit: "minor_currency_unit",
      currency: "HKD", cadence: "monthly", status: "saved"
    }]);

    const diskState = JSON.parse(await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8"));
    assert.equal(diskState.plan.activeRevisionId, stateRead.body.plan.activeRevisionId,
      "HTTP readback and reopened LocalStore file point at the same active revision");
    assert.deepEqual(normalizedFacts({ planning: diskState.planning }), normalizedFacts(stateRead.body),
      "HTTP readback and the durable LocalStore file contain the same saved fact");
    assert.equal(diskState.planning.financialFacts.filter((fact) => fact.fieldId === "monthly_income" && fact.status === "saved").length, 1);
    assert.equal(diskState.plan.revisionNumber, 1);

    const g02EventCounts = events.filter((event) => event.event?.startsWith("intake_coverage_")).length;
    const runtimeCalls = events.filter((event) => event.event === "model_call_completed");
    const usageEvents = events.filter((event) => event.event === "model_usage");
    const factId = stateRead.body.planning.financialFacts.find((fact) => fact.fieldId === "monthly_income")?.factId ?? null;
    if (mode === "on") {
      assert.deepEqual(reconciliationEvents[0].reconciliation.items[0].persistence.recordIds, [factId]);
    }
    return {
      mode,
      finalText: terminal.result.final.text,
      normalizedFacts: normalizedFacts(stateRead.body),
      revisionNumber: stateRead.body.plan.revisionNumber,
      activeRevisionId: stateRead.body.plan.activeRevisionId,
      recordId: factId,
      receiptCount: diskState.planning.receipts.filter((receipt) => receipt.entityType === "financial_fact").length,
      eventCount: events.length,
      g02EventCounts,
      runtimeCalls: runtimeCalls.map((event) => ({ durationMs: event.durationMs, responseType: event.responseType, usage: event.usage ?? null })),
      runtimeCallCount: runtimeCalls.length,
      providerCalls: 0,
      numericRepairEventCount: events.filter((event) => /numeric.*repair|repair.*numeric/iu.test(event.event ?? "")).length,
      usageEvents: usageEvents.map((event) => event.usage ?? null),
      providerMode: health.body.providerMode,
      dataDirectory
    };
  } finally {
    await demo.cleanup();
  }
}

const shadowOn = await runMode("on");
const shadowOff = await runMode("off");
assert.equal(shadowOn.finalText, shadowOff.finalText, "the user-facing final response is unchanged with G02 shadow on/off");
assert.deepEqual(shadowOn.normalizedFacts, shadowOff.normalizedFacts, "saved Store semantics are unchanged with G02 shadow on/off");
assert.equal(shadowOn.revisionNumber, shadowOff.revisionNumber);
assert.equal(shadowOn.receiptCount, shadowOff.receiptCount);
assert.equal(shadowOn.g02EventCounts, 1);
assert.equal(shadowOff.g02EventCounts, 0);
assert.equal(shadowOn.providerMode, "synthetic-local-fixture");
assert.equal(shadowOff.providerMode, "synthetic-local-fixture");

process.stdout.write("PASS: real Portless HTTP + isolated LocalStore shadow on/off produced the same final reply, saved fact, revision and receipt count; G02 event is read-only and contains no raw source, amount, fixture marker, or proof secret\n");
process.stdout.write(JSON.stringify({ shadowOn, shadowOff }, null, 2) + "\n");
