import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const rootDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const builtMode = process.argv.includes("--built");
const serverPath = path.join(rootDirectory, builtMode ? "dist" : ".", "src", "server.mjs");
const demo = await startPortlessE2EDemo({
  routeName: "northstar-v4-verify-demo",
  serverPath,
  dataPrefix: "northstar-v4-verify-"
});
const { dataDirectory, baseUrl } = demo;
const fetchThroughPortless = demo.fetch;

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  return JSON.stringify(value);
}

function backupDigest(value) {
  return createHash("sha256").update(canonicalJson(value)).digest("hex");
}

function formValuesFrom(fields) {
  return Object.fromEntries(fields.map((field) => {
    const effectiveMonth = field.effectiveMonth ? { effectiveMonth: field.effectiveMonth } : {};
    if (field.certainty === "unknown") return [field.fieldId, { status: "unknown", ...effectiveMonth }];
    const cents = BigInt(field.amountCents);
    const amount = (cents / 100n).toString() + "." + (cents % 100n).toString().padStart(2, "0");
    return [field.fieldId, { amount, certainty: field.certainty, ...effectiveMonth }];
  }));
}
async function request(url, options = {}) {
  const response = await fetchThroughPortless(url, options);
  const body = options.rawText ? await response.text() : await response.json();
  return { response, body };
}

async function readSyntheticStore() {
  return JSON.parse(await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8"));
}

function activeSyntheticRevision(snapshot) {
  return snapshot.revisions.find((revision) => revision.revisionId === snapshot.plan.activeRevisionId);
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

function parseSseText(rawText) {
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

async function runOperation(token, origin, payload) {
  const started = await post("/api/runs", token, origin, payload);
  assert.equal(started.response.status, 202, JSON.stringify(started.body));
  assert.match(started.body.runId, /^run-[0-9a-f-]{36}$/u);
  const stream = await request(baseUrl + "/api/runs/" + encodeURIComponent(started.body.runId) + "/events", {
    headers: { "X-Northstar-Session": token, "Last-Event-ID": "0", "Accept": "text/event-stream" },
    rawText: true
  });
  assert.equal(stream.response.status, 200, stream.body);
  assert.match(stream.response.headers.get("content-type") ?? "", /^text\/event-stream/u);
  const events = parseSseText(stream.body);
  assert.ok(events.some((event) => event.data.type === "started"), "run stream starts with an observable event");
  assert.ok(events.some((event) => event.data.type === "thinking-summary"), "run stream contains a user-facing progress summary");
  assert.equal(events.at(-1)?.data.type, "result", JSON.stringify(events.map((event) => event.data)));
  assert.deepEqual(events.map((event) => event.id), [...events.map((event) => event.id)].sort((a, b) => a - b));
  return {
    response: { status: 200 },
    body: {
      ...events.at(-1).data.result,
      runId: started.body.runId,
      cancellable: started.body.cancellable,
      events: events.map((event) => event.data),
      runEventIds: events.map((event) => event.id)
    }
  };
}

async function runIntent(token, origin, text) {
  return runOperation(token, origin, { action: "intent", text });
}

async function run() {
  const pageResponse = await fetchThroughPortless(baseUrl + "/");
  assert.equal(pageResponse.status, 200);
  const pageHtml = await pageResponse.text();
  const advisorModuleResponse = await fetchThroughPortless(baseUrl + "/advisor-disclosure.mjs");
  assert.equal(advisorModuleResponse.status, 200);
  assert.match(advisorModuleResponse.headers.get("content-type") ?? "", /^text\/javascript(?:;|$)/u, "ES modules must be served with a JavaScript MIME type so Canvas interactions initialize in browsers");
  assert.match(await advisorModuleResponse.text(), /advisorDisclosure/u);
  const canvasScriptResponse = await fetchThroughPortless(baseUrl + "/app.js");
  assert.equal(canvasScriptResponse.status, 200);
  assert.match(canvasScriptResponse.headers.get("content-type") ?? "", /^text\/javascript(?:;|$)/u);
  const canvasScript = await canvasScriptResponse.text();
  for (const lifecycleLabel of ["來源：", "已記錄在目前計劃", "你提到：", "等你確認後記錄"]) {
    assert.ok(canvasScript.includes(lifecycleLabel), "Canvas bundle must render concise user-facing field information: " + lifecycleLabel);
  }
  assert.equal(canvasScript.includes("CANVAS CARD"), false, "Canvas cards must not expose internal component labels");
  assert.ok(canvasScript.includes("不保存為計劃資料"), "Canvas bundle must render an explicit session-only analysis path");
  assert.ok(canvasScript.includes("/api/forms/analyze-session"), "Canvas bundle must call the local typed analysis endpoint");
  assert.ok(canvasScript.includes("家庭成員：「"), "Canvas state must show household completeness separately from plan scope");
  const workspaceToolsScript = await (await fetchThroughPortless(baseUrl + "/workspace-tools.js")).text();
  assert.ok(workspaceToolsScript.includes("家庭成員都列出來了嗎？"));
  assert.ok(workspaceToolsScript.includes("已記錄你是否列出所有家庭成員"));
  const tokenMatch = pageHtml.match(/<meta name="ns-token" content="([^"]+)">/u);
  assert.ok(tokenMatch, "page should provide a per-process local session token");
  const token = tokenMatch[1];
  const origin = new URL(baseUrl).origin;
  const authHeaders = { "X-Northstar-Session": token };

  const healthResult = await request(baseUrl + "/api/health", { headers: authHeaders });
  assert.equal(healthResult.body.status, "ok");
  assert.equal(healthResult.body.providerMode, "synthetic-local-fixture");
  assert.equal(healthResult.body.consentRequired, false);
  assert.equal(healthResult.body.consentGranted, false);
  assert.equal(healthResult.body.modelConfigured, false);
  const consentState = await request(baseUrl + "/api/consent", { headers: authHeaders });
  assert.deepEqual(consentState.body, {
    providerMode: "synthetic-local-fixture",
    required: false,
    granted: false
  });
  const formSchema = await request(baseUrl + "/api/forms/budget", { headers: authHeaders });
  assert.equal(formSchema.body.formId, "family-budget-v2");
  assert.match(formSchema.body.fields[0].effectiveMonthHelp, /不清楚從哪個月開始，可留空/u);

  const initialCoverage = await runIntent(token, origin, "我還差哪些資料？");
  assert.equal(initialCoverage.response.status, 200, JSON.stringify(initialCoverage.body));
  assert.equal(initialCoverage.body.budgetCoverage.type, "budget-coverage");
  assert.equal(initialCoverage.body.budgetCoverage.revisionId, null);
  assert.equal(initialCoverage.body.budgetCoverage.scopeStatus, "unknown");
  assert.equal(initialCoverage.body.budgetCoverage.householdCompleteness, "unknown");
  assert.equal(initialCoverage.body.budgetCoverage.fields.length, 5);
  assert.ok(initialCoverage.body.budgetCoverage.fields.every((field) => field.status === "not_provided"));
  assert.ok(initialCoverage.body.events.some((event) => event.type === "budget-coverage"));
  assert.equal((await request(baseUrl + "/api/state", { headers: authHeaders })).body.plan.revisionNumber, 0,
    "read-only coverage does not create a local revision");
  process.stdout.write("PASS: natural-language missing-data request returns typed Canvas coverage without inferring scope or writing data\n");

  const noteText = "synthetic reminder to compare two rent options";
  const noteRun = await runIntent(token, origin, "Please note this: " + noteText);
  assert.equal(noteRun.response.status, 200, JSON.stringify(noteRun.body));
  assert.equal(noteRun.body.sessionNote?.text ?? null, noteText, JSON.stringify(noteRun.body));
  assert.ok(noteRun.body.events.some((event) => event.type === "session-note"));
  const noteList = await request(baseUrl + "/api/session-notes", { headers: authHeaders });
  assert.equal(noteList.body.notes.length, 1);
  assert.equal(noteList.body.notes[0].text, noteText);
  const unmodifiedNoteState = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(JSON.stringify(unmodifiedNoteState.body).includes(noteText), false, "session note must be absent from persisted state");

  const structuredNoteText = "搬屋前先和家人確認通勤時間";
  const structuredNoteRun = await runIntent(token, origin, "Please note this: " + structuredNoteText);
  assert.equal(structuredNoteRun.response.status, 200);
  assert.equal(structuredNoteRun.body.sessionNote?.text ?? null, structuredNoteText, JSON.stringify(structuredNoteRun.body));
  const notesBeforeConversion = await request(baseUrl + "/api/session-notes", { headers: authHeaders });
  const structuredNote = notesBeforeConversion.body.notes.find((note) => note.text === structuredNoteText);
  assert.ok(structuredNote);
  const noteConversion = await runOperation(token, origin, { action: "convert-note", noteId: structuredNote.noteId });
  assert.equal(noteConversion.response.status, 200, JSON.stringify(noteConversion.body));
  assert.ok(noteConversion.body.events.some((event) => event.type === "thinking-summary"));
  assert.equal(noteConversion.body.form, null, "a non-financial reminder does not become a financial form");
  assert.match(noteConversion.body.final.text, /不會新增資料/u);
  const afterNoteConversion = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterNoteConversion.body.plan.revisionNumber, 0, "converting a non-financial note does not write plan data");

  const intakeCandidate = await post("/api/forms/submit", token, origin, {
    formId: "family-budget-v2",
    values: {
      monthly_income: { amount: "80000", certainty: "estimate" },
      monthly_commitments: { amount: "24000", certainty: "estimate" }
    }
  });
  assert.equal(intakeCandidate.response.status, 200, JSON.stringify(intakeCandidate.body));
  assert.equal(intakeCandidate.body.status, "validated_pending_confirmation");
  const afterIntakeCandidate = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterIntakeCandidate.body.plan.revisionNumber, 0, "an unconfirmed Canvas intake candidate stays session-only");
  assert.equal(afterIntakeCandidate.body.lastReceipt, null);

  const annualNoteText = "家庭收入每年 HK$960,000";
  const annualNoteRun = await runIntent(token, origin, "請記低：" + annualNoteText);
  assert.equal(annualNoteRun.response.status, 200);
  const allNotesBeforeAnnualCheck = await request(baseUrl + "/api/session-notes", { headers: authHeaders });
  const annualNote = allNotesBeforeAnnualCheck.body.notes.find((note) => note.text === annualNoteText);
  assert.ok(annualNote);
  const annualConversion = await runOperation(token, origin, { action: "convert-note", noteId: annualNote.noteId });
  assert.equal(annualConversion.response.status, 200);
  assert.equal(annualConversion.body.form, null, "annual income must not be relabeled as monthly income");
  assert.match(annualConversion.body.final.text, /不會新增資料/u);
  const afterAnnualNote = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterAnnualNote.body.plan.revisionNumber, 0);

  const ambiguousNoteIntent = await runIntent(token, origin, "想整理每月租金和現金流");
  assert.ok(ambiguousNoteIntent.body.form, "ordinary planning text should continue to select the budget intake instead of creating a note");
  const stillOneNote = await request(baseUrl + "/api/session-notes", { headers: authHeaders });
  assert.equal(stillOneNote.body.notes.length, 3, "ordinary planning text must not add or delete session notes");

  const intent = "想比較搬到每月租金 HK$25,000，並安排托兒和國際學校開支。";
  const runResult = await runIntent(token, origin, intent);
  assert.equal(runResult.response.status, 200, JSON.stringify(runResult.body));
  assert.equal(runResult.body.form.formId, "family-budget-v2");
  assert.equal(runResult.body.form.fields.length, 5);
  assert.equal(runResult.body.prefill.target_rent.amountCents, "2500000");
  assert.ok(runResult.body.events.some((event) => event.type === "tool-status" && event.status === "completed"));
  const replay = await request(baseUrl + "/api/runs/" + encodeURIComponent(runResult.body.runId) + "/events", {
    headers: { "X-Northstar-Session": token, "Last-Event-ID": String(runResult.body.runEventIds[0]), "Accept": "text/event-stream" },
    rawText: true
  });
  assert.equal(replay.response.status, 200);
  const replayedEvents = parseSseText(replay.body);
  assert.ok(replayedEvents.length > 0 && replayedEvents.every((event) => event.id > runResult.body.runEventIds[0]), "Last-Event-ID replays only events the client has not observed");
  assert.equal(replayedEvents.at(-1)?.data.type, "result", "replayed stream reaches the terminal result");
  const unauthorizedEvents = await request(baseUrl + "/api/runs/" + encodeURIComponent(runResult.body.runId) + "/events", {
    headers: { Accept: "text/event-stream" }
  });
  assert.equal(unauthorizedEvents.response.status, 403, "event replay requires the current local session token");
  const futureEvents = await request(baseUrl + "/api/runs/" + encodeURIComponent(runResult.body.runId) + "/events", {
    headers: { ...authHeaders, "Last-Event-ID": String(Math.max(...runResult.body.runEventIds) + 1) }
  });
  assert.equal(futureEvents.response.status, 400, "clients cannot skip ahead beyond the current run");
  const lateCancel = await post("/api/runs/" + encodeURIComponent(runResult.body.runId) + "/cancel", token, origin, {});
  assert.equal(lateCancel.response.status, 409, "a completed run cannot be reported as cancelled");

  const initialState = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(initialState.body.lastReceipt, null, "unconfirmed data must not be persisted");
  assert.equal(Object.keys(initialState.body.facts).length, 0);

  const correctionText = "每月其他主要開支大約 HK$26,000";
  const correction = await runOperation(token, origin, {
    action: "form-correction",
    formId: "family-budget-v2",
    text: correctionText,
    values: { target_rent: { amount: "25000", certainty: "estimate" } }
  });
  assert.equal(correction.response.status, 200);
  assert.ok(correction.body.formPatch, "a safe correction should update the draft on the Canvas");
  assert.equal(correction.body.formPatch.values.find((item) => item.fieldId === "target_rent").amountCents, "2500000", "untouched fields stay intact");
  assert.equal(correction.body.formPatch.values.find((item) => item.fieldId === "monthly_commitments").amountCents, "2600000");
  assert.equal(correction.body.formPatch.prefill.monthly_commitments.sourceExcerpt, correctionText);
  const afterCorrection = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterCorrection.body.lastReceipt, null, "conversation corrections must stay in the draft until confirmation");

  let interviewDraftValues = formValuesFrom(correction.body.formPatch.values);
  const followUpTurns = [
    { text: "家庭每月實收收入大約 HK$80,000", fieldId: "monthly_income", value: "8000000", certainty: "estimate" },
    { text: "每月育兒及教育開支大約 HK$12,000", fieldId: "care_education", value: "1200000", certainty: "estimate" },
    { text: "預計每月新租金大約 HK$26,000", fieldId: "target_rent", value: "2600000", certainty: "estimate" },
    { text: "每月其他主要開支改為大約 HK$24,000", fieldId: "monthly_commitments", value: "2400000", certainty: "estimate" },
    { text: "家庭每月實收收入暫時未知", fieldId: "monthly_income", value: null, certainty: "unknown" },
    { text: "預計每月新租金改為大約 HK$25,000", fieldId: "target_rent", value: "2500000", certainty: "estimate" }
  ];
  for (const turn of followUpTurns) {
    const update = await post("/api/forms/update", token, origin, {
      formId: "family-budget-v2",
      text: turn.text,
      values: interviewDraftValues
    });
    assert.equal(update.response.status, 200, JSON.stringify(update.body));
    assert.ok(update.body.formPatch, "each clear answer should update the same in-session draft");
    interviewDraftValues = formValuesFrom(update.body.formPatch.values);
    const field = update.body.formPatch.values.find((item) => item.fieldId === turn.fieldId);
    assert.ok(field, "the answered field should remain present in the draft");
    assert.equal(field.amountCents, turn.value);
    assert.equal(field.certainty, turn.certainty);
  }

  const skippedCurrentRent = { ...interviewDraftValues };
  delete skippedCurrentRent.current_rent;
  const pausedDraft = await post("/api/forms/pause", token, origin, {
    formId: "family-budget-v2",
    values: skippedCurrentRent
  });
  assert.equal(pausedDraft.response.status, 200, JSON.stringify(pausedDraft.body));
  assert.equal(pausedDraft.body.summary.status, "paused");
  assert.equal(pausedDraft.body.summary.answeredCount, 4);
  const draftSummary = await request(baseUrl + "/api/session-draft", { headers: authHeaders });
  assert.equal(draftSummary.body.summary.status, "paused");
  const beforeResume = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(beforeResume.body.plan.revisionNumber, 0, "pausing a form must not create a plan revision");
  assert.equal(beforeResume.body.plan.scopeStatus, "unknown", "a paused interview must not infer household completeness");
  assert.equal(Object.keys(beforeResume.body.facts).length, 0);
  const pausedStoreText = await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8");
  assert.equal(pausedStoreText.includes("2500000"), false, "session draft values must not be persisted before confirmation");
  const pausedBackup = await request(baseUrl + "/api/backup", { headers: authHeaders });
  assert.equal(JSON.stringify(pausedBackup.body).includes("2500000"), false, "session draft values must not enter local backups");

  const resumedDraft = await post("/api/forms/resume", token, origin, {});
  assert.equal(resumedDraft.response.status, 200, JSON.stringify(resumedDraft.body));
  assert.equal(resumedDraft.body.values.find((field) => field.fieldId === "monthly_income").certainty, "unknown");
  assert.equal(resumedDraft.body.values.find((field) => field.fieldId === "target_rent").amountCents, "2500000");
  assert.equal(Object.hasOwn(resumedDraft.body.prefill, "current_rent"), false, "the unprovided field stays blank, not unknown or refused");

  interviewDraftValues = formValuesFrom(resumedDraft.body.values);
  const returnedIncome = await post("/api/forms/update", token, origin, {
    formId: "family-budget-v2",
    text: "家庭每月實收收入估算 HK$80,000",
    values: interviewDraftValues
  });
  assert.equal(returnedIncome.response.status, 200, JSON.stringify(returnedIncome.body));
  interviewDraftValues = formValuesFrom(returnedIncome.body.formPatch.values);
  const answeredSkippedField = await post("/api/forms/update", token, origin, {
    formId: "family-budget-v2",
    text: "目前每月租金大約 HK$20,000",
    values: interviewDraftValues
  });
  assert.equal(answeredSkippedField.response.status, 200, JSON.stringify(answeredSkippedField.body));
  const resumedFields = answeredSkippedField.body.formPatch.values;
  assert.equal(resumedFields.find((field) => field.fieldId === "current_rent").amountCents, "2000000");
  assert.equal(resumedFields.find((field) => field.fieldId === "monthly_commitments").amountCents, "2400000", "later corrections preserve answers already collected");
  assert.equal(resumedFields.find((field) => field.fieldId === "care_education").amountCents, "1200000");
  const stillTemporary = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(stillTemporary.body.plan.revisionNumber, 0, "the eight-turn interview and resume remain uncommitted");
  assert.equal(stillTemporary.body.plan.scopeStatus, "unknown");

  const sessionDraftBeforeAnalysis = await request(baseUrl + "/api/session-draft", { headers: authHeaders });
  const sessionOnlyAnalysis = await post("/api/forms/analyze-session", token, origin, {
    formId: "family-budget-v2",
    values: {
      monthly_income: { amount: "80000", certainty: "estimate", effectiveMonth: "2026-10" },
      current_rent: { amount: "20000", certainty: "estimate", effectiveMonth: "2026-10" },
      target_rent: { amount: "25000", certainty: "estimate", effectiveMonth: "2026-10" },
      monthly_commitments: { amount: "24000", certainty: "estimate", effectiveMonth: "2026-10" },
      care_education: { amount: "12000", certainty: "estimate", effectiveMonth: "2026-10" }
    }
  });
  assert.equal(sessionOnlyAnalysis.response.status, 200, JSON.stringify(sessionOnlyAnalysis.body));
  assert.equal(sessionOnlyAnalysis.body.type, "session-only-financial-analysis");
  assert.equal(sessionOnlyAnalysis.body.persisted, false);
  assert.equal(sessionOnlyAnalysis.body.evidence.revisionId, null);
  assert.equal(sessionOnlyAnalysis.body.evidence.valueCents, "1900000");
  assert.equal(sessionOnlyAnalysis.body.evidence.current.valueCents, "2400000");
  assert.ok(sessionOnlyAnalysis.body.fields.every((field) => field.destination.includes("不保存至計劃")));
  const stateAfterSessionOnlyAnalysis = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(stateAfterSessionOnlyAnalysis.body.plan.revisionNumber, 0);
  assert.equal(stateAfterSessionOnlyAnalysis.body.lastReceipt, null);
  assert.equal(stateAfterSessionOnlyAnalysis.body.analysisCount, 0, "session-only evidence is not written to the local store");
  assert.deepEqual((await request(baseUrl + "/api/session-draft", { headers: authHeaders })).body, sessionDraftBeforeAnalysis.body,
    "session-only analysis does not create or change a resumable draft");

  const insufficientSessionAnalysis = await post("/api/forms/analyze-session", token, origin, {
    formId: "family-budget-v2",
    values: {
      monthly_income: { amount: "80000", certainty: "estimate" },
      target_rent: { amount: "25000", certainty: "estimate" },
      monthly_commitments: { status: "unknown" }
    }
  });
  assert.equal(insufficientSessionAnalysis.response.status, 200);
  assert.equal(insufficientSessionAnalysis.body.evidence.coverage, "insufficient");
  assert.equal(Object.hasOwn(insufficientSessionAnalysis.body.evidence, "valueCents"), false,
    "missing and explicitly unknown inputs never become a zero or partial cashflow result");
  assert.deepEqual(insufficientSessionAnalysis.body.fields.filter((field) => field.status !== "provided").map((field) => [field.fieldId, field.status]), [
    ["current_rent", "not_provided"],
    ["monthly_commitments", "unknown"],
    ["care_education", "not_provided"]
  ]);
  assert.equal((await request(baseUrl + "/api/state", { headers: authHeaders })).body.plan.revisionNumber, 0);
  process.stdout.write("PASS: analysis-only Canvas API validates synthetic entries, returns deterministic evidence, and leaves store and draft untouched\n");

  const invalidResult = await post("/api/forms/submit", token, origin, {
    formId: "family-budget-v2",
    values: { monthly_income: { amount: "-1", certainty: "confirmed" } }
  });
  assert.equal(invalidResult.response.status, 400);
  assert.equal(invalidResult.body.status, "invalid");

  const invalidRunStarted = await post("/api/runs", token, origin, {
    action: "submit-form",
    formId: "family-budget-v2",
    values: { monthly_income: { amount: "-1", certainty: "confirmed" } }
  });
  assert.equal(invalidRunStarted.response.status, 202);
  assert.equal(invalidRunStarted.body.cancellable, false);
  const invalidRunEventsResponse = await request(baseUrl + "/api/runs/" + encodeURIComponent(invalidRunStarted.body.runId) + "/events", {
    headers: { "X-Northstar-Session": token, "Last-Event-ID": "0", "Accept": "text/event-stream" },
    rawText: true
  });
  const invalidRunTerminal = parseSseText(invalidRunEventsResponse.body).at(-1)?.data;
  assert.equal(invalidRunTerminal.type, "error");
  assert.ok(invalidRunTerminal.details.fieldErrors.monthly_income, "typed field validation errors remain available to the Canvas form through SSE");

  const extraFieldResult = await post("/api/forms/submit", token, origin, {
    formId: "family-budget-v2",
    values: { unapproved_bank_account: { amount: "1", certainty: "confirmed" } }
  });
  assert.equal(extraFieldResult.response.status, 400);

  const multiPersonAttribution = await post("/api/forms/submit", token, origin, {
    formId: "family-budget-v2",
    values: { monthly_income: { amount: "80000", certainty: "confirmed", ownerId: ["person-self", "person-synthetic-other"] } }
  });
  assert.equal(multiPersonAttribution.response.status, 400, "a single financial item cannot have multiple owners");
  const unknownParticipantAttribution = await post("/api/forms/submit", token, origin, {
    formId: "family-budget-v2",
    values: { monthly_income: { amount: "80000", certainty: "confirmed", ownerId: "person-not-in-this-plan" } }
  });
  assert.equal(unknownParticipantAttribution.response.status, 400, "attribution cannot invent participants outside the current local plan");

  const candidateRun = await runOperation(token, origin, {
    action: "submit-form",
    formId: "family-budget-v2",
    values: {
      monthly_income: { amount: "80000", certainty: "estimate", effectiveMonth: "2026-10", ownerId: "person-self" },
      current_rent: { amount: "20000", certainty: "estimate", effectiveMonth: "2026-10" },
      target_rent: { amount: "25000", certainty: "estimate", effectiveMonth: "2026-10", ownerId: "person-self", payerId: "person-self" },
      monthly_commitments: { amount: "24000", certainty: "estimate", effectiveMonth: "2026-10" },
      care_education: { amount: "12000", certainty: "estimate", effectiveMonth: "2026-10" }
    }
  });
  assert.equal(candidateRun.body.cancellable, false, "short form validation runs cannot be cancelled after submit");
  assert.equal(candidateRun.body.status, "validated_pending_confirmation");
  assert.ok(candidateRun.body.events.some((event) => event.type === "form-candidate"), "validated form candidate is observable in the run event stream");
  const candidate = candidateRun.body.candidate;
  const stillEmpty = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(stillEmpty.body.lastReceipt, null, "validated candidates must stay session-only");

  const confirmationPayload = {
    candidateId: candidate.candidateId,
    confirmationToken: candidate.confirmationToken
  };
  const confirmationRun = await runOperation(token, origin, { action: "confirm-form", ...confirmationPayload });
  const confirmed = { response: confirmationRun.response, body: confirmationRun.body };
  assert.equal(confirmationRun.body.cancellable, false, "confirmed save and analysis run cannot be cancelled after the user authorizes the write");
  assert.equal(confirmed.body.receipt.status, "saved");
  assert.equal(confirmationRun.body.events.filter((event) => ["receipt", "analysis", "final"].includes(event.type)).map((event) => event.type).join(","), "receipt,analysis,final",
    "confirmation run streams receipt, deterministic analysis and final response in order");
  assert.equal(confirmed.body.evidence.revisionId, confirmed.body.receipt.revisionId);
  const historicalFactReceipt = confirmed.body.receipt.changedFields.filter((field) => field.fieldId !== "planning_scope");
  assert.equal(historicalFactReceipt.length, 5);
  assert.ok(historicalFactReceipt.every((field) => typeof field.sourceLabel === "string" && field.sourceLabel.length > 0),
    "every saved fact receipt retains a human-readable source label");
  assert.ok(historicalFactReceipt.every((field) => field.validFrom === "2026-10"),
    "every saved fact receipt retains its effective month");
  process.stdout.write("PASS: saved history receipts preserve per-field source and effective-month metadata\n");
  const clearedDraft = await request(baseUrl + "/api/session-draft", { headers: authHeaders });
  assert.equal(clearedDraft.body.summary, null, "successful confirmation clears the ephemeral draft");
  assert.equal(confirmed.body.revisionNumber, 1);
  assert.equal(confirmed.body.evidence.coverage, "complete_for_metric");
  assert.equal(confirmed.body.evidence.valueCents, "1900000");
  assert.equal(confirmed.body.evidence.current.valueCents, "2400000");
  assert.equal(confirmed.body.evidence.containsEstimates, true);
  assert.equal(confirmed.body.evidence.calcPolicyId, "hk-monthly-cashflow-demo-0.1.0");
  assert.equal(confirmed.body.evidence.calcPolicyReviewStatus, "pending-finance-review");
  assert.equal(confirmed.body.evidence.period.start, "2026-10");
  assert.ok(confirmed.body.evidence.limitations.some((item) => item.includes("計算方法還未經專家檢查")));
  assert.equal(confirmed.body.evidence.flowEvents.length, 8);
  assert.equal(confirmed.body.evidence.flowEvents.filter((event) => event.series === "current").reduce((total, event) => total + BigInt(event.amountCents), 0n).toString(), confirmed.body.evidence.current.valueCents);
  assert.equal(confirmed.body.evidence.flowEvents.filter((event) => event.series === "proposed").reduce((total, event) => total + BigInt(event.amountCents), 0n).toString(), confirmed.body.evidence.valueCents);
  assert.ok(confirmed.body.evidence.flowEvents.every((event) => event.sourceFactId), "typed flow events retain fact provenance");
  assert.equal(confirmed.body.evidence.flowEvents.find((event) => event.series === "proposed" && event.fieldId === "target_rent").ownerId, "person-self");
  assert.equal(confirmed.body.evidence.flowEvents.find((event) => event.series === "proposed" && event.fieldId === "target_rent").payerId, "person-self");
  assert.equal(confirmed.body.evidence.flowEvents.find((event) => event.series === "proposed" && event.fieldId === "care_education").ownerId, null);
  assert.ok(confirmed.body.evidence.limitations.some((item) => item.includes("最多可記一位負責人和一位付款人")));
  process.stdout.write("PASS: canonical events reconcile, carry explicit one-person attribution, and preserve unknown assignments\n");

  const replayed = await runOperation(token, origin, { action: "confirm-form", ...confirmationPayload });
  assert.equal(replayed.response.status, 200);
  assert.equal(replayed.body.replayed, true, "repeat confirmation should return the original receipt");
  assert.equal(replayed.body.receipt.receiptId, confirmed.body.receipt.receiptId);

  const persistedState = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(persistedState.body.plan.revisionNumber, 1);
  assert.equal(Object.keys(persistedState.body.facts).length, 5);
  assert.equal(persistedState.body.analysisCount, 1, "analysis replay should not duplicate evidence");
  assert.equal(persistedState.body.facts.monthly_income.amountCents, "8000000");
  assert.equal(persistedState.body.facts.monthly_income.ownerId, "person-self");
  assert.equal(persistedState.body.facts.target_rent.payerId, "person-self");
  assert.equal(persistedState.body.facts.monthly_income.validFrom, "2026-10");
  const explainedRun = await runIntent(token, origin, "這個每月餘額是怎樣計出來的？");
  assert.equal(explainedRun.body.analysisExplanation.status, "available", "a natural-language source question selects the bounded read-only evidence capability");
  assert.equal(explainedRun.body.analysisExplanation.evidence.revisionId, persistedState.body.plan.activeRevisionId);
  assert.equal(explainedRun.body.analysisExplanation.evidence.valueCents, "1900000", "the read-only explanation uses the deterministic calculation for the active revision");
  assert.equal(explainedRun.body.analysisExplanation.sourceFacts.length, 5, "source explanation returns only facts used by the evidence");
  assert.ok(explainedRun.body.events.some((event) => event.type === "analysis-explanation"), "Canvas receives a typed source-explanation event");
  const afterExplanation = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterExplanation.body.plan.revisionNumber, persistedState.body.plan.revisionNumber, "explaining evidence does not create a plan revision");
  assert.equal(afterExplanation.body.analysisCount, persistedState.body.analysisCount, "explaining evidence does not persist a duplicate analysis");
  const coverageAfterSave = await runIntent(token, origin, "仲有咩資料未提供？");
  assert.equal(coverageAfterSave.response.status, 200, JSON.stringify(coverageAfterSave.body));
  assert.equal(coverageAfterSave.body.budgetCoverage.revisionId, persistedState.body.plan.activeRevisionId);
  assert.equal(coverageAfterSave.body.budgetCoverage.householdCompleteness, "unknown", "saving financial facts cannot assert roster completeness");
  assert.deepEqual(coverageAfterSave.body.budgetCoverage.fields.map((field) => field.status), Array(5).fill("provided"));
  assert.equal(coverageAfterSave.body.budgetCoverage.counts.requiredNotProvided, 0);
  const afterCoverage = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterCoverage.body.plan.revisionNumber, persistedState.body.plan.revisionNumber, "coverage does not change the saved revision");
  assert.equal(afterCoverage.body.analysisCount, persistedState.body.analysisCount, "coverage does not create financial evidence");
  process.stdout.write("PASS: saved synthetic field coverage is read-only and references the active revision\n");
  process.stdout.write("PASS: natural-language source explanation returns active-revision evidence without writing data\n");
  const persistedText = await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8");
  assert.equal(persistedText.includes(intent), false, "conversation transcript must not be written to the data file");
  assert.equal(persistedText.includes(correctionText), false, "correction text must not be written to the data file");
  assert.equal(persistedText.includes(noteText), false, "session note must not be written to the data file");
  assert.ok(persistedText.includes("hk-monthly-cashflow-demo-0.1.0"));

  const backupWithNoNote = await request(baseUrl + "/api/backup", { headers: authHeaders });
  assert.equal(JSON.stringify(backupWithNoNote.body).includes(noteText), false, "session note must be absent from native backup data");
  const revisionBeforeNoteEdits = (await request(baseUrl + "/api/state", { headers: authHeaders })).body.plan.revisionNumber;
  const noteUpdate = await post("/api/session-notes/update", token, origin, {
    noteId: noteList.body.notes[0].noteId,
    text: "edited synthetic reminder"
  });
  assert.equal(noteUpdate.response.status, 200);
  assert.equal(noteUpdate.body.note.text, "edited synthetic reminder");
  const noteDelete = await post("/api/session-notes/delete", token, origin, { noteId: noteList.body.notes[0].noteId });
  assert.equal(noteDelete.response.status, 200);
  const structuredNoteDelete = await post("/api/session-notes/delete", token, origin, { noteId: structuredNote.noteId });
  assert.equal(structuredNoteDelete.response.status, 200);
  const annualNoteDelete = await post("/api/session-notes/delete", token, origin, { noteId: annualNote.noteId });
  assert.equal(annualNoteDelete.response.status, 200);
  const emptyNoteList = await request(baseUrl + "/api/session-notes", { headers: authHeaders });
  assert.deepEqual(emptyNoteList.body.notes, []);
  const revisionAfterNoteEdits = (await request(baseUrl + "/api/state", { headers: authHeaders })).body.plan.revisionNumber;
  assert.equal(revisionAfterNoteEdits, revisionBeforeNoteEdits, "session note edits must not create or change a plan revision");

  const comparison = await post("/api/scenarios/preview", token, origin, {
    label: "合成方案 B",
    changes: [{ fieldId: "target_rent", amount: "30000", certainty: "estimate", effectiveMonth: "2026-10" }]
  });
  assert.equal(comparison.response.status, 200);
  assert.equal(comparison.body.evidence.coverage, "complete_for_metric");
  assert.equal(comparison.body.evidence.baseline.valueCents, "1900000");
  assert.equal(comparison.body.evidence.proposed.valueCents, "1400000");
  assert.equal(comparison.body.evidence.deltaCents, "-500000");
  assert.equal(comparison.body.scenario.status, "pending-confirmation");
  const scenarioSave = await post("/api/scenarios/save", token, origin, {
    candidateId: comparison.body.candidateId,
    confirmationToken: comparison.body.confirmationToken,
    confirmed: true
  });
  assert.equal(scenarioSave.response.status, 200);
  assert.equal(scenarioSave.body.scenario.status, "saved");
  const scenarioAdopt = await post("/api/scenarios/adopt", token, origin, {
    scenarioId: comparison.body.scenario.scenarioId,
    confirmed: true,
    idempotencyKey: "synthetic-adopt-scenario-b"
  });
  assert.equal(scenarioAdopt.response.status, 200);
  assert.equal(scenarioAdopt.body.revisionNumber, 2);
  const afterAdoption = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterAdoption.body.facts.target_rent.amountCents, "3000000");
  assert.equal(afterAdoption.body.lastAnalysis.revisionId, afterAdoption.body.plan.activeRevisionId, "a new current revision must not display stale analysis");
  assert.equal(afterAdoption.body.lastAnalysis.valueCents, "1400000");
  assert.equal(afterAdoption.body.scenarios[0].status, "adopted");
  assert.equal(afterAdoption.body.revisions.length, 2, "A/B adoption creates a new immutable revision");

  const childStatement = "我個BB而家大約三個月大，想先整理家庭安排";
  const focusRun = await runIntent(token, origin, childStatement);
  assert.equal(focusRun.response.status, 200, JSON.stringify(focusRun.body));
  assert.equal(focusRun.body.householdMemberCandidate ?? null, null, "a broad family change should not create a member candidate before the user chooses a focus");
  assert.equal(focusRun.body.form, null, "a broad family change should not open an intake form before the user chooses a focus");
  assert.match(focusRun.body.final.text, /最想先安排哪一件事/u);
  const beforeFocusSelection = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(beforeFocusSelection.body.plan.revisionNumber, 2, "a focus question does not create a plan revision");
  assert.equal(beforeFocusSelection.body.plan.scopeStatus, "unknown");
  assert.deepEqual(beforeFocusSelection.body.members, []);
  const selectedFocus = await runIntent(token, origin, "我想先處理托兒和住屋預算");
  assert.ok(selectedFocus.body.form, "selecting a concrete childcare and housing focus opens the relevant budget form");
  assert.equal(selectedFocus.body.householdMemberCandidate ?? null, null);
  const afterFocusSelection = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterFocusSelection.body.plan.revisionNumber, 2, "choosing a focus opens only a session form and still does not save plan data");
  process.stdout.write("PASS: broad family change asks for focus first, then opens only the selected budget form\n");

  const memberStatement = "請記錄子女關係：我個BB而家大約三個月大";
  const memberRun = await runIntent(token, origin, memberStatement);
  assert.equal(memberRun.response.status, 200, JSON.stringify(memberRun.body));
  assert.equal(memberRun.body.householdMemberCandidate ?? null, null, "a clear first-person relationship is recorded directly instead of creating a separate candidate");
  assert.equal(memberRun.body.form, null);
  assert.ok(memberRun.body.events.some((event) => event.type === "household-member-save" && event.status === "saved"));
  assert.equal(memberRun.body.householdMemberSave.status, "saved");
  assert.equal(memberRun.body.householdMemberSave.member.relationship, "child");
  assert.equal(memberRun.body.householdMemberSave.member.ageObservation.amount, "3");
  assert.equal(memberRun.body.householdMemberSave.member.ageObservation.unit, "months");
  assert.equal(memberRun.body.householdMemberSave.member.ageObservation.precision, "approximate");
  assert.equal(Object.hasOwn(memberRun.body.householdMemberSave.member, "name"), false);
  assert.equal(Object.hasOwn(memberRun.body.householdMemberSave.member, "birthDate"), false);
  const factsBeforeMember = afterFocusSelection.body.facts;
  const financialEvidenceBeforeMember = afterFocusSelection.body.lastAnalysis;
  const memberState = await request(baseUrl + "/api/state", { headers: authHeaders });
  const memberRevisionId = memberState.body.plan.activeRevisionId;
  assert.equal(memberState.body.plan.revisionNumber, 3, "an explicit relationship save creates one structured revision");
  assert.equal(memberState.body.plan.scopeStatus, "unknown", "adding a child does not infer household completeness");
  assert.equal(memberState.body.members.length, 1);
  assert.equal(memberState.body.members[0].planningInclusion, "unknown");
  assert.equal(Object.hasOwn(memberState.body.members[0], "name"), false);
  assert.equal(Object.hasOwn(memberState.body.members[0], "birthDate"), false);
  assert.deepEqual(memberState.body.facts, factsBeforeMember, "a relationship record does not create or change financial facts");
  assert.equal(memberState.body.lastAnalysis.valueCents, financialEvidenceBeforeMember.valueCents,
    "a relationship record leaves the previous deterministic finance amount unchanged");
  assert.equal(memberState.body.analysisCount, afterFocusSelection.body.analysisCount,
    "saving a relationship does not run an extra financial calculation");

  const thirdPartyChild = await runIntent(token, origin, "我朋友個BB而家三個月大，想整理家庭安排");
  assert.equal(thirdPartyChild.response.status, 200);
  assert.equal(thirdPartyChild.body.householdMemberCandidate ?? null, null, "a third-party child must not enter this household plan");
  assert.equal(thirdPartyChild.body.householdMemberSave ?? null, null);
  const ambiguousChild = await runIntent(token, origin, "BB而家大約三個月大，想整理家庭安排");
  assert.equal(ambiguousChild.body.householdMemberCandidate ?? null, null, "an ambiguous relationship must not create a member candidate");
  assert.equal(ambiguousChild.body.householdMemberSave ?? null, null);
  const repeatedMemberSave = await runIntent(token, origin, memberStatement);
  assert.equal(repeatedMemberSave.body.householdMemberSave.status, "needs_review",
    "a repeated relationship without an explicit request to add another person is not saved twice");
  const afterRepeatedMemberSave = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterRepeatedMemberSave.body.plan.revisionNumber, 3, "a repeated relation does not add another revision");
  assert.equal(afterRepeatedMemberSave.body.members.length, 1);
  const memberStoreText = await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8");
  assert.equal(memberStoreText.includes(childStatement), false, "the opening life-change turn is never saved as transcript");
  assert.equal(memberStoreText.includes(memberStatement), false, "only the structured relationship is saved, not its source turn");

  const removalPreview = await post("/api/household/members/removal-preview", token, origin, {
    personId: memberState.body.members[0].personId
  });
  assert.equal(removalPreview.response.status, 200, JSON.stringify(removalPreview.body));
  assert.equal(removalPreview.body.candidate.memberOrdinal, 1);
  const beforeRemoval = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(beforeRemoval.body.plan.revisionNumber, 3, "previewing a removal must not save it");
  assert.equal(beforeRemoval.body.members.length, 1);
  assert.deepEqual(beforeRemoval.body.facts, memberState.body.facts);
  const rejectedRemoval = await post("/api/household/members/removal-confirm", token, origin, {
    candidateId: removalPreview.body.candidate.candidateId,
    confirmationToken: "wrong-token"
  });
  assert.equal(rejectedRemoval.response.status, 400, "a mismatched removal confirmation token is rejected");

  const removalCommit = await post("/api/household/members/removal-confirm", token, origin, {
    candidateId: removalPreview.body.candidate.candidateId,
    confirmationToken: removalPreview.body.candidate.confirmationToken
  });
  assert.equal(removalCommit.response.status, 200, JSON.stringify(removalCommit.body));
  assert.equal(removalCommit.body.receipt.changedFields[0].fieldId, "household_member_removed");
  assert.equal(removalCommit.body.receipt.changedFields[0].memberOrdinal, 1);
  assert.equal(removalCommit.body.revisionNumber, 4);
  assert.equal(removalCommit.body.evidence.valueCents, financialEvidenceBeforeMember.valueCents, "removing a relation observation does not change finance results");
  const removedState = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(removedState.body.plan.scopeStatus, "unknown");
  assert.equal(removedState.body.members.length, 0);
  assert.deepEqual(removedState.body.facts, memberState.body.facts);
  assert.equal(removedState.body.revisions.find((revision) => revision.revisionId === memberRevisionId).memberCount, 1,
    "the historical revision retains the original relationship record");
  assert.equal(removedState.body.revisions.at(-1).memberCount, 0);
  const repeatedRemoval = await post("/api/household/members/removal-confirm", token, origin, {
    candidateId: removalPreview.body.candidate.candidateId,
    confirmationToken: removalPreview.body.candidate.confirmationToken
  });
  const afterRepeatedRemoval = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(repeatedRemoval.body.replayed, true);
  assert.equal(afterRepeatedRemoval.body.plan.revisionNumber, 4, "repeating the confirmed removal returns its original receipt");
  process.stdout.write("PASS: confirmed household member removal, immutable history, and idempotent receipt\n");

  const scopeConfirmation = await post("/api/scope/confirm", token, origin, {
    scopeStatus: "confirmed",
    confirmed: true
  });
  assert.equal(scopeConfirmation.response.status, 200);
  const scopedState = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(scopedState.body.plan.scopeStatus, "confirmed");
  assert.equal(scopedState.body.plan.revisionNumber, 5);
  assert.equal(scopedState.body.lastAnalysis.revisionId, scopedState.body.plan.activeRevisionId);
  const repeatedScopeConfirmation = await post("/api/scope/confirm", token, origin, {
    scopeStatus: "confirmed",
    confirmed: true
  });
  const afterRepeatedScope = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(repeatedScopeConfirmation.response.status, 200);
  assert.equal(afterRepeatedScope.body.plan.revisionNumber, 5, "repeated scope confirmation must not create another revision");

  const backupResponse = await request(baseUrl + "/api/backup", { headers: authHeaders, rawText: true });
  assert.equal(backupResponse.response.status, 200);
  const backup = JSON.parse(backupResponse.body);
  assert.equal(backup.format, "northstar-v4-backup");
  assert.equal(backup.payload.schemaVersion, "northstar-local-store-11");
  assert.equal(backup.payload.transcript, undefined);
  assert.equal(backup.payload.revisions.find((revision) => revision.revisionId === memberRevisionId).members.length, 1,
    "the earlier confirmed relationship remains in backup history");
  assert.equal(backup.payload.revisions.find((revision) => revision.command === "remove-household-member").members.length, 0,
    "the current revision removes the relationship from the active plan");
  const injectedBackup = structuredClone(backup);
  injectedBackup.payload.transcript = "synthetic secret must be rejected";
  injectedBackup.digest = backupDigest(injectedBackup.payload);
  const injectedPreview = await post("/api/backup/preview", token, origin, { backup: injectedBackup });
  assert.equal(injectedPreview.response.status, 400, "even a self-consistent backup with an unsupported transcript field must be rejected");
  const staleRestore = await post("/api/backup/preview", token, origin, { backup });
  assert.equal(staleRestore.response.status, 200, JSON.stringify(staleRestore.body));

  const unclear = await runIntent(token, origin, "我想了解怎樣挑選投資基金。");
  assert.equal(unclear.response.status, 200);
  assert.equal(unclear.body.form, null, "unsupported scope should ask a clarifying question");

  const partialCandidate = await post("/api/forms/submit", token, origin, {
    formId: "family-budget-v2",
    values: {
      monthly_income: { status: "unknown" },
      target_rent: { amount: "25000", certainty: "estimate" }
    }
  });
  assert.equal(partialCandidate.response.status, 200);
  const partialResult = await post("/api/forms/confirm", token, origin, {
    candidateId: partialCandidate.body.candidateId,
    confirmationToken: partialCandidate.body.confirmationToken
  });
  assert.equal(partialResult.response.status, 200);
  assert.equal(partialResult.body.evidence.coverage, "insufficient");
  assert.equal(Object.hasOwn(partialResult.body.evidence, "valueCents"), false, "incomplete inputs must not produce a zero or numeric result");
  assert.ok(partialResult.body.evidence.missingFields.some((field) => field.fieldId === "monthly_income"));
  assert.equal(partialResult.body.revisionNumber, 6);

  const conflictedRestore = await post("/api/backup/confirm", token, origin, {
    candidateId: staleRestore.body.candidateId,
    confirmationToken: staleRestore.body.confirmationToken,
    confirmed: true
  });
  assert.equal(conflictedRestore.response.status, 409, "restore must refuse a stale preview");

  const freshRestore = await post("/api/backup/preview", token, origin, { backup });
  assert.equal(freshRestore.response.status, 200);
  const restored = await post("/api/backup/confirm", token, origin, {
    candidateId: freshRestore.body.candidateId,
    confirmationToken: freshRestore.body.confirmationToken,
    confirmed: true
  });
  assert.equal(restored.response.status, 200);
  const restoreReplay = await post("/api/backup/confirm", token, origin, {
    candidateId: freshRestore.body.candidateId,
    confirmationToken: freshRestore.body.confirmationToken,
    confirmed: true
  });
  assert.equal(restoreReplay.response.status, 200);
  assert.equal(restoreReplay.body.replayed, true, "replaying the same restore candidate returns its original receipt");
  const restoredState = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(restoredState.body.plan.revisionNumber, 5);
  assert.equal(restoredState.body.plan.scopeStatus, "confirmed");
  assert.equal(restoredState.body.actualObservations.length, 0);
  assert.equal(restoredState.body.scenarios.length, 1);
  assert.equal(restoredState.body.restoreReceipts.length, 1);
  assert.equal(restoredState.body.members.length, 0);
  assert.equal(restoredState.body.revisions.find((revision) => revision.revisionId === memberRevisionId).memberCount, 1,
    "backup and restore retain the earlier member revision after its removal from current plan");
  process.stdout.write("PASS: backup/restore retains removed-member revision history\n");

  const inclusionMemberRun = await runIntent(token, origin, memberStatement);
  assert.equal(inclusionMemberRun.response.status, 200);
  assert.equal(inclusionMemberRun.body.householdMemberSave.status, "saved");
  assert.equal(inclusionMemberRun.body.householdMemberSave.member.planningInclusion, "unknown");
  const beforeInclusion = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(beforeInclusion.body.plan.revisionNumber, 6);
  const inclusionPersonId = beforeInclusion.body.members[0].personId;
  const inclusionPreview = await post("/api/household/members/inclusion-preview", token, origin, {
    personId: inclusionPersonId,
    planningInclusion: "included"
  });
  assert.equal(inclusionPreview.response.status, 200, JSON.stringify(inclusionPreview.body));
  assert.equal(inclusionPreview.body.candidate.currentPlanningInclusion, "unknown");
  assert.equal(inclusionPreview.body.candidate.planningInclusion, "included");
  const afterInclusionPreview = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterInclusionPreview.body.plan.revisionNumber, 6, "preview does not save a plan revision");
  assert.equal(afterInclusionPreview.body.members[0].planningInclusion, "unknown");
  assert.equal(afterInclusionPreview.body.plan.scopeStatus, restoredState.body.plan.scopeStatus,
    "member selection does not confirm household completeness");
  assert.deepEqual(afterInclusionPreview.body.facts, restoredState.body.facts,
    "member selection does not allocate or change financial facts");
  const rejectedInclusion = await post("/api/household/members/inclusion-confirm", token, origin, {
    candidateId: inclusionPreview.body.candidate.candidateId,
    confirmationToken: "wrong-token"
  });
  assert.equal(rejectedInclusion.response.status, 400, "a mismatched inclusion confirmation token is rejected");
  const inclusionCommit = await post("/api/household/members/inclusion-confirm", token, origin, {
    candidateId: inclusionPreview.body.candidate.candidateId,
    confirmationToken: inclusionPreview.body.candidate.confirmationToken
  });
  assert.equal(inclusionCommit.response.status, 200, JSON.stringify(inclusionCommit.body));
  assert.deepEqual(inclusionCommit.body.receipt.changedFields[0], {
    fieldId: "household_member_inclusion",
    personId: inclusionPersonId,
    memberOrdinal: 1,
    relationship: "child",
    previousStatus: "unknown",
    status: "included",
    sourceLabel: "你在共享 Canvas 明確選擇"
  });
  assert.equal(inclusionCommit.body.revisionNumber, 7);
  assert.equal(inclusionCommit.body.evidence.valueCents, restoredState.body.lastAnalysis.valueCents,
    "member planning inclusion leaves deterministic finance results unchanged");
  const includedState = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(includedState.body.members[0].planningInclusion, "included");
  assert.equal(includedState.body.plan.scopeStatus, restoredState.body.plan.scopeStatus);
  assert.deepEqual(includedState.body.facts, restoredState.body.facts);
  assert.equal(includedState.body.revisions.at(-1).command, "set-household-member-inclusion");
  const discardedInclusion = await post("/api/household/members/inclusion-preview", token, origin, {
    personId: inclusionPersonId,
    planningInclusion: "excluded"
  });
  assert.equal(discardedInclusion.response.status, 200);
  const discardInclusionResult = await post("/api/household/members/inclusion-discard", token, origin, {
    candidateId: discardedInclusion.body.candidate.candidateId
  });
  assert.equal(discardInclusionResult.response.status, 200);
  assert.equal(discardInclusionResult.body.discarded, true);
  const afterDiscardInclusion = await request(baseUrl + "/api/state", { headers: authHeaders });
  assert.equal(afterDiscardInclusion.body.plan.revisionNumber, 7, "discarding a pending inclusion change does not write a revision");
  assert.equal(afterDiscardInclusion.body.members[0].planningInclusion, "included");
  process.stdout.write("PASS: explicit per-member planning inclusion, confirmation receipt, unchanged finance facts/scope, and discard\n");

  const partnerStatement = "請記錄伴侶關係：我個伴侶";
  const partnerRun = await runIntent(token, origin, partnerStatement);
  assert.equal(partnerRun.response.status, 200, JSON.stringify(partnerRun.body));
  assert.equal(partnerRun.body.form, null);
  assert.equal(partnerRun.body.householdMemberCandidate ?? null, null);
  assert.ok(partnerRun.body.events.some((event) => event.type === "household-member-save" && event.status === "saved"));
  assert.equal(partnerRun.body.householdMemberSave.status, "saved");
  assert.equal(partnerRun.body.householdMemberSave.member.relationship, "partner");
  assert.equal(partnerRun.body.householdMemberSave.member.ageObservation, null);
  assert.equal(partnerRun.body.householdMemberSave.member.planningInclusion, "unknown");
  const partnerStore = await readSyntheticStore();
  const partnerRevision = activeSyntheticRevision(partnerStore);
  assert.equal(partnerStore.plan.scopeStatus, "confirmed", "a relation record does not change the separately confirmed plan scope");
  assert.equal(partnerRevision.members.length, 2);
  assert.equal(partnerRevision.members.find((member) => member.relationship === "partner").planningInclusion, "unknown");
  assert.deepEqual(partnerRevision.facts, afterDiscardInclusion.body.facts);
  assert.equal(partnerStore.analyses.at(-1).valueCents, afterDiscardInclusion.body.lastAnalysis.valueCents,
    "saving a partner relation does not change the previous deterministic finance result");
  assert.equal(partnerStore.analyses.length, afterDiscardInclusion.body.analysisCount,
    "saving a partner relation does not trigger an extra calculation");
  assert.equal((await readFile(path.join(dataDirectory, "northstar-v4.json"), "utf8")).includes(partnerStatement), false,
    "the saved relation is structured data without its source sentence");

  const partnerPersonId = partnerRevision.members.find((member) => member.relationship === "partner").personId;
  const unassignedCandidateRun = await runOperation(token, origin, {
    action: "submit-form",
    formId: "family-budget-v2",
    values: {
      target_rent: { amount: "25000", certainty: "estimate", effectiveMonth: "2026-10" }
    }
  });
  assert.equal(unassignedCandidateRun.body.candidate.fields[0].ownerId, null);
  assert.equal(unassignedCandidateRun.body.candidate.fields[0].payerId, null);
  const unassignedSave = await runOperation(token, origin, {
    action: "confirm-form",
    candidateId: unassignedCandidateRun.body.candidate.candidateId,
    confirmationToken: unassignedCandidateRun.body.candidate.confirmationToken
  });
  assert.equal(unassignedSave.response.status, 200, JSON.stringify(unassignedSave.body));
  assert.equal(unassignedSave.body.evidence.valueCents, "1900000",
    "the synthetic 25000 target rent produces the expected deterministic total with unknown attribution");

  const assignedCandidateRun = await runOperation(token, origin, {
    action: "submit-form",
    formId: "family-budget-v2",
    values: {
      target_rent: { amount: "25000", certainty: "estimate", effectiveMonth: "2026-10", ownerId: partnerPersonId, payerId: "person-self" }
    }
  });
  assert.equal(assignedCandidateRun.body.candidate.fields[0].ownerId, partnerPersonId);
  assert.equal(assignedCandidateRun.body.candidate.fields[0].payerId, "person-self");
  const pendingAssignmentStore = await readSyntheticStore();
  assert.equal(pendingAssignmentStore.plan.revisionNumber, 9, "the ownership choice remains a candidate before confirmation");
  const assignedSave = await runOperation(token, origin, {
    action: "confirm-form",
    candidateId: assignedCandidateRun.body.candidate.candidateId,
    confirmationToken: assignedCandidateRun.body.candidate.confirmationToken
  });
  assert.equal(assignedSave.response.status, 200, JSON.stringify(assignedSave.body));
  assert.equal(assignedSave.body.evidence.valueCents, unassignedSave.body.evidence.valueCents,
    "adding owner and payer attribution to the same financial facts does not change the aggregate result");
  const assignedStore = await readSyntheticStore();
  const assignedRevision = activeSyntheticRevision(assignedStore);
  assert.equal(assignedRevision.facts.target_rent.ownerId, partnerPersonId);
  assert.equal(assignedRevision.facts.target_rent.payerId, "person-self");
  assert.equal(assignedRevision.members.find((member) => member.personId === partnerPersonId).planningInclusion, "unknown",
    "an explicit responsibility assignment does not confirm plan inclusion");
  assert.equal(assignedStore.plan.householdCompleteness, "unknown", "neither recorded relationships nor owner/payer assignments imply a complete roster");
  const assignedPartnerRemoval = await post("/api/household/members/removal-preview", token, origin, { personId: partnerPersonId });
  assert.equal(assignedPartnerRemoval.response.status, 400, "a participant referenced by a financial item cannot be removed leaving a dangling assignment");

  const confirmedCompleteness = await post("/api/household/completeness/confirm", token, origin, {
    householdCompleteness: "confirmed",
    confirmed: true
  });
  assert.equal(confirmedCompleteness.response.status, 200, JSON.stringify(confirmedCompleteness.body));
  assert.equal(confirmedCompleteness.body.receipt.changedFields[0].fieldId, "household_completeness");
  const completeRosterStore = await readSyntheticStore();
  const completeRosterRevision = activeSyntheticRevision(completeRosterStore);
  assert.equal(completeRosterStore.plan.householdCompleteness, "confirmed");
  assert.equal(completeRosterStore.plan.scopeStatus, assignedStore.plan.scopeStatus,
    "household roster completeness is independent from planning scope");
  assert.deepEqual(completeRosterRevision.facts, assignedRevision.facts);
  assert.equal(completeRosterStore.analyses.length, assignedStore.analyses.length,
    "confirming roster completeness does not run or save a financial analysis");
  assert.equal(completeRosterStore.analyses.at(-1).evidenceId, assignedStore.analyses.at(-1).evidenceId);

  const laterMemberStatement = "請記錄另一位子女關係：我另一個BB而家大約四個月大";
  const laterMemberRun = await runIntent(token, origin, laterMemberStatement);
  assert.equal(laterMemberRun.response.status, 200, JSON.stringify(laterMemberRun.body));
  assert.equal(laterMemberRun.body.householdMemberSave.status, "saved");
  const incompleteRosterStore = await readSyntheticStore();
  const incompleteRosterRevision = activeSyntheticRevision(incompleteRosterStore);
  assert.equal(incompleteRosterStore.plan.householdCompleteness, "unknown",
    "adding a family relationship resets the explicit roster-completeness status");
  assert.equal(incompleteRosterStore.plan.scopeStatus, completeRosterStore.plan.scopeStatus);
  assert.deepEqual(incompleteRosterRevision.facts, completeRosterRevision.facts);
  assert.equal(incompleteRosterStore.analyses.at(-1).valueCents, completeRosterStore.analyses.at(-1).valueCents);
  process.stdout.write("PASS: explicit household roster completeness remains separate from plan scope and resets when the member list changes\n");

  process.stdout.write("PASS: partner relation direct save, local receipt, and unchanged finance/scope\n");
  process.stdout.write("PASS: one-person owner/payer selection is confirmed as structured data, stays separate from inclusion, and leaves totals unchanged\n");

  const rejectedOrigin = await request(baseUrl + "/api/runs", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Origin": "http://example.invalid",
      "X-Northstar-Session": token
    },
    body: JSON.stringify({ text: "搬屋和教育安排" })
  });
  assert.equal(rejectedOrigin.response.status, 403, "cross-origin writes should be rejected");

  process.stdout.write("PASS: local startup and synthetic advisor route\n");
  process.stdout.write("PASS: allowlisted form selection and explicit-value prefill\n");
  process.stdout.write("PASS: exact multi-turn correction updates only the draft and preserves other fields\n");
  process.stdout.write("PASS: invalid/extra form fields rejected before persistence\n");
  process.stdout.write("PASS: candidate stays temporary until user confirmation\n");
  process.stdout.write("PASS: atomic local save, revision receipt, and idempotent replay\n");
  process.stdout.write("PASS: integer-cent deterministic cashflow result = HK$19,000.00\n");
  process.stdout.write("PASS: unknown income yields no numeric result, not HK$0\n");
  process.stdout.write("PASS: transcript omitted and cross-origin writes rejected\n");
  process.stdout.write("PASS: unsupported intent requests clarification\n");
  process.stdout.write("PASS: explicit session note selection creates an exact-source candidate, not a saved plan\n");
  process.stdout.write("PASS: eight-turn interview keeps estimates and unknown status; pause/resume preserves blank fields without implying refusal\n");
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
