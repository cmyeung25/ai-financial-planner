# G03-A3R Provider Request Budget Source Audit

Date: 2026-12-02 (Asia/Hong_Kong)
Scope: read-only source inspection. No source edits, tests, Provider inference, or Plan mutation.

## Command

```powershell
rg -n -i "max.?provider.?requests?|provider.?request.?cap|request.?budget|max.?model.?calls?|model.?call.?budget|input.?token.?budget|token.?budget|usage.?budget|requestAttemptCount|providerRequestsObserved" --glob '!docs/v4-rebuild/evidence/**' --glob '!node_modules/**' .
```

The search found only post-hoc accounting (`providerRequestsObserved`, `requestAttemptCount`, and `providerRequestCount`) in the adapter/runtime, plus documentation references. It found no configured per-run Provider request cap, model-call cap, or cumulative input-token budget in the application source.

## Source evidence

| Source | SHA-256 | Relevant behavior |
|---|---|---|
| `src/advisor/chatgpt-plan.mjs` | `5F7D559DD47A69D4539409DCB0798E48741408ADB713BA5E4C569A679D758F4D` | `complete` starts a local `requestAttemptCount` at line 682; each `sendResponsesRequest` increments it at 686, then invokes `fetch` at 719. The non-tool numeric-repair branch may call `sendResponsesRequest` again at 764–765. The count is returned after requests complete at 771. There is no pre-request budget rejection in this path. |
| `src/advisor/chatgpt-plan.mjs` | same | `MAX_MODEL_OUTPUT_TOKENS` is 4096 at line 22 and is used as `max_output_tokens` at line 697. This bounds output, not input tokens. Usage is only delivered by the Provider response callback (around lines 746–750), so it cannot guarantee a cumulative input-token ceiling before sending a later request. |
| `src/advisor/runtime.mjs` | `29C2E61A6AFA51A4C4FD3E64A8D803257357C4A283D9E1AA2940F20A6B96F724` | Runtime defaults `maxToolSteps` at line 2110. It creates framework limits `maxTurns: maxToolSteps + 1` at line 2133. A 10-tool-step limit therefore does not imply at most two model calls or two Provider requests. |

## Decision for the bounded Live gate

The A3R Live case requires at most two Runtime model calls, at most two Provider attempts including numeric repair, and reported cumulative input no greater than 150,000 tokens. The current code instruments attempts and usage but does not enforce these bounds before sending. The existing ten-tool-step limit is a different control. Therefore the current implementation cannot guarantee the authorized request/token budget. This audit supports stopping before any Live prompt; it does not establish that Luna is unavailable, nor does it diagnose the earlier Provider failure.

