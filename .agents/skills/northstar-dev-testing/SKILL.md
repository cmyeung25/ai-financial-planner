---
name: northstar-dev-testing
description: Plan and run North Star V4 development verification, including isolated direct-loopback Live model tests when LLM behavior needs acceptance.
metadata:
  short-description: Test North Star V4 safely
---

# North Star V4 development testing

Use this skill whenever the user asks to plan, run, replay, verify, or score North Star V4 tests. The repository's `AGENTS.md` makes this the required test workflow. A code-change request alone does not authorize running tests; run them when requested or when the active acceptance goal requires them.

## Before testing

1. Read `AGENTS.md`, `docs/v4-rebuild/00-project-start-handoff.md`, and the relevant contracts in `docs/v4-rebuild/01`–`07`; inspect current source and the exact Git/working-tree scope. Preserve pre-existing dirty work. Never use `git reset`, `git clean`, or broad deletion to prepare a test.
2. Use synthetic names and financial values only. Never send real household data, credentials, tokens, or private transcripts to fixtures, prompts, logs, screenshots, or committed artifacts.
3. Match the gate to the change: focused unit/contract tests for narrow logic; `npm run verify` for broad regressions; HTTP/LocalStore and Browser for their respective behavior. Keep Scripted/Synthetic, Backend, Browser, and Live evidence separate.
4. If a change affects LLM understanding, tool selection, multi-turn behavior, or user-visible model replies and the acceptance goal requires model evidence, include a real Live gate. Do not silently replace it with scripted tests. If a preflight blocks, report `BLOCKED` or `NOT RUN`, not PASS.

## Direct Live-test service

Use one dedicated, non-Portless loopback service:

- **Direct URL:** `http://127.0.0.1:4298/`
- **Bind address:** `127.0.0.1`
- **Port:** `4298`
- **Do not use:** `127.0.0.1:1377` as a direct app URL. In this project, `1377` is the Portless proxy entry point; it is not the North Star backend port.
- **No Portless:** launch `node src/server.mjs` directly from the repository root, set `PORT=4298`, and unset `PORTLESS_URL`. Do not create a Portless alias for this dedicated test service.

Before binding the port, inspect `portless list` and check the `4298` listener in PortKiller. If PortKiller is unavailable, inspect the owning PID and command line with Windows process tools. If the owner cannot be identified, mark the run `BLOCKED_PORT_CONFLICT`; do not kill it, choose a different port silently, or start a second service.

Use a dedicated synthetic `NORTHSTAR_DATA_DIR` under `.test-data` for the Live-test service. Keep this separate from the user's active plan store. To avoid reauthorizing OpenAI for every isolated test service, set `NORTHSTAR_CHATGPT_CREDENTIAL_DIR` to the existing local ChatGPT credential directory used by the authorized North Star service. Resolve it from the configured launch `dataDirectory` unless an explicit credential-directory setting exists. Reuse the protected directory in place; never copy, print, export, or log its DPAPI files or tokens. If the credential directory is unavailable or cannot be decrypted by the current Windows user, stop and report the precise preflight blocker.

Set `NORTHSTAR_ADVISOR_PROVIDER=chatgpt-plan` and only the feature flags required by the test goal. Start the app on the fixed port with no Portless environment. Keep Live runs sequential; the current service supports one active run. Do not fall back to another model or endpoint.

PowerShell launch pattern (run from the repository root after verifying the port is free):

```powershell
$workspaceRoot = (Get-Location).Path
$launchConfig = Get-Content -LiteralPath '.portless-state/launch-config.json' -Raw | ConvertFrom-Json
$credentialDirectoryInput = if ($env:NORTHSTAR_CHATGPT_CREDENTIAL_DIR) {
  $env:NORTHSTAR_CHATGPT_CREDENTIAL_DIR
} elseif ($launchConfig.dataDirectory) {
  $launchConfig.dataDirectory
} else {
  throw 'No existing ChatGPT credential directory is configured; do not guess one.'
}
$credentialDirectory = if ([System.IO.Path]::IsPathRooted($credentialDirectoryInput)) {
  [System.IO.Path]::GetFullPath($credentialDirectoryInput)
} else {
  [System.IO.Path]::GetFullPath((Join-Path $workspaceRoot $credentialDirectoryInput))
}
$runId = Get-Date -Format 'yyyyMMdd-HHmmss'
$runDataDirectory = Join-Path $workspaceRoot ".test-data/northstar-live-$runId"
New-Item -ItemType Directory -Path $runDataDirectory -Force | Out-Null
$env:PORT = '4298'
$env:NORTHSTAR_ADVISOR_PROVIDER = 'chatgpt-plan'
$env:NORTHSTAR_DATA_DIR = $runDataDirectory
$env:NORTHSTAR_CHATGPT_CREDENTIAL_DIR = $credentialDirectory
Remove-Item Env:NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2,Env:NORTHSTAR_HARNESS_RELIABILITY_V1,Env:NORTHSTAR_HARNESS_MINIMAL_CONTEXT -ErrorAction SilentlyContinue
# Set the exact flags required by this test goal here; never inherit them silently.
Remove-Item Env:PORTLESS_URL -ErrorAction SilentlyContinue
if ($env:NODE_OPTIONS -notmatch '(^|\s)--use-system-ca(\s|$)') {
  $env:NODE_OPTIONS = (($env:NODE_OPTIONS + ' --use-system-ca').Trim())
}
node src/server.mjs
```

This starts the test service in the foreground. Keep it on the same run while performing that run's cases, then stop it with Ctrl+C. Each new source candidate gets a new isolated data directory and a fresh service process; the credential directory remains stable. Do not start if port 4298 is occupied.

## Live preflight — required before every provider request

Request the local app page, extract its session token in memory, and use authenticated read-only local APIs. Never put the token in output or artifacts. Verify and record:

- `GET /api/health`: `status`, `servedFingerprint`, provider mode, V1/Minimal flags and database marker.
- `GET /api/state`: schema/revision and the isolated plan state needed to verify the expected baseline.
- `GET /api/chatgpt/session`: connection status, usage scope, selected model and reasoning effort.
- `GET /api/consent`: consent is enabled for this running process.
- `GET /api/toolkits`: the exact tools required by the goal are visible; V2 tools must match the expected flag state.
- `GET /api/runs/active`: no existing active run.
- The dedicated test store contains only the expected synthetic baseline; verify plan/conversation IDs and counts for saved records, pending captures, open scopes, and messages. Do not switch to or mutate the user's active plan.
- `servedFingerprint` is present and captured alongside the current HEAD, dirty diff summary, candidate fingerprint (`node scripts/candidate-fingerprint.mjs`), model/effort, schema and exact feature-flag vector. Do not claim a fingerprint comparison unless the algorithms and values were actually compared.
- Record the test protocol version with `Get-FileHash .agents/skills/northstar-dev-testing/SKILL.md -Algorithm SHA256`; the repository candidate fingerprint does not include `.agents/` files.

The OAuth account connection and North Star's consent to transmit conversation data are separate. OAuth credentials are protected locally and can survive a restart when the same credential directory and Windows user are reused. Conversation-transmission consent is currently process-local and resets after service restart; enable it in the app for that process. Do not change it to persistent consent as part of test setup.

For this owner's explicitly authorized synthetic Live runs, handle the browser sync without asking the owner to refresh manually. After checking the task-owned 4298 PID, build, isolated store, connected account and flags, if a fresh process reports consent=false, open the dedicated http://127.0.0.1:4298/ page once in the same browser profile in a separate tab (preserve existing drafts). Let initializeAdvisorConsent apply that profile's preference. The UI defaults to on for missing preferences, so this step requires explicit authorization for the current Live run independently of UI state. Re-read /api/consent and verify the same PID before proceeding. Never toggle the setting, force a consent POST, or reapply after revocation. If the preference is off, the profile is unavailable, or consent remains false, stop and tell the owner. Do not apply to production, other ports or unapproved runs.

If the credential file is genuinely missing or the authorized session has expired/revoked, connect through the Settings UI at the fixed direct URL once and complete the callback on `127.0.0.1:4298`. The resulting protected credential must remain in the stable credential directory. Do not repeat OAuth as a generic retry for route, consent, model availability, or incomplete-response failures.

If any required route, build identity, model, consent, usage scope, flag, or isolation state is unknown or incorrect, do not send a prompt. Save a machine-readable preflight artifact with `BLOCKED` and the exact reason.

## Live execution and scoring

- Use a frozen Expected Manifest created before the model call and excluded from model context. Use synthetic prompts only.
- Keep the test bounded: default to one case at a time, no more than 8 runtime model attempts for a case and 350,000 aggregate input tokens per acceptance run unless the goal specifies a lower cap. Preserve the runtime's existing per-turn step, timeout, and cancellation limits.
- On Provider `incomplete`, transport failure, or runtime interruption, stop that case. Do not auto-resend the same prompt or call the outcome PASS. Capture sanitized status, provider request/response IDs when available, incomplete reason, Runtime Calls, Provider Requests, token usage, latency, tool submissions/results, Receipts, Record IDs/versions, Store reload, and the final persisted/user-visible reply.
- Score Semantic, Execution, Persistence, Response Truthfulness, Multi-intent Completion, and Cost/Latency separately. `saved` requires the applicable verified platform result and Store readback; model prose or matching record counts alone is insufficient.
- Distinguish `BLOCKED` (preflight not satisfied), `NOT RUN` (no provider request), `LIVE_PROVIDER_INCOMPLETE` (request sent but provider/runtime did not complete), `LIVE_SEMANTIC_FAIL` (completed response with wrong understanding), `LIVE_EXECUTION_FAIL`, and `PASS` (all declared case criteria met).
- Keep only sanitized evidence in `docs/v4-rebuild/evidence/`. Report exact commands, exit codes, model/effort, run IDs, request counts, usage/latency availability, artifacts, and remaining unknowns. Do not claim Production Semantic Completeness without independent Ground Truth.

## After testing

Re-read the dedicated store and conversation after refresh/reopen when persistence or UI is in scope. Stop only a test service started for this task after confirming its process identity. Preserve the isolated synthetic data and evidence unless the user explicitly asks for cleanup. Report which gates were Live, Scripted, Backend, Browser, blocked, or not run.
