# ADR 0004: Agent harness and local vertical-slice stack

- Date: 2026-10-18 (Hong Kong)
- Status: accepted for the runnable local slice; clean dependency installation and a live model endpoint remain unverified
- Authority: product decisions in `AGENTS.md`, user-approved first-slice scope, and the contracts in `docs/v4-rebuild/00`–`07` and `09`
- Review evidence: `docs/v4-rebuild/08` informed inspection only and does not add product decisions
- Supersedes: the harness selection in ADR 0002; it does not supersede ADR 0002's local-first data, capability, finance, or persistence boundaries

## Context

The requested first slice must let an advisor harness orchestrate a model and typed platform capability while North Star retains authority over data, confirmation, access, deterministic financial logic, persistence, and Canvas UI. Framework and provider choices were candidates until exercised in a synthetic vertical slice. The product owner separately confirmed one optional owner and one optional payer per financial item; both remain unknown unless explicitly selected and neither affects totals.

## Decision

1. **Harness:** use OpenAI Agents SDK `@openai/agents` 0.20.0 with Zod 4.6.7 in the local advisor runtime. `Runner` owns the model → approved function tool → model cycle. Each run receives only the capability set for that stage; Zod validates framework tool arguments; a mapping layer resolves framework function names to canonical North Star capability IDs. The platform catalog executes the capability and the harness returns its typed result to the model. It cannot perform a confirmed write before the separate user confirmation action. The analysis stage exposes only deterministic finance projection, whose result comes from versioned domain code.
2. **Runner limits and telemetry:** bound each run to one model-selected capability execution, disable SDK tracing globally and on the Runner, and pass the caller's cancellation signal through. The local model adapter rejects another tool request after the one allowed result. Capability errors are propagated to the platform event path and do not produce a successful receipt or financial result. The adapter currently uses non-streaming model responses; Canvas progress remains on the app's existing SSE run events.
3. **Local model route:** keep the optional OpenAI-compatible Chat Completions adapter restricted to explicit-consent, no-credential loopback HTTP, with redirects rejected, bounded response/time limits, abort support, and no hosted fallback. The offline synthetic advisor remains the default. No live local model/provider was available, so adapter compatibility with a specific model server and model quality are not claimed.
4. **Platform/runtime:** retain the current Node.js 22 `node:http` loopback server and native HTML/CSS/JavaScript shared Canvas. Typed capabilities stay in the in-process platform catalog; no MCP transport is added because the slice has no second consumer. This is a narrow working-slice choice, not a comparative decision against Fastify, React, or other UI/backend stacks.
5. **Persistence:** retain the single-process, schema-versioned local JSON store with serialized writes, temporary-file/rename commit, immutable revisions, receipts, and local backup/restore. The slice has synthetic persistence and pre-rename fault evidence, but does not establish power-loss, disk-full, multi-process, or OS crash durability. SQLite/IndexedDB remains open if the local operating model or recovery requirements change.
6. **Scope:** remain greenfield and local-first. No old household data import, login, cloud sync, D1, outbox, or hosted model fallback is introduced. Unknown identity, date, household scope, and amount fields remain unknown.

## Candidate evidence

The same in-memory typed capability cycle was executed with Agents SDK `ScriptedModel`/`Runner` and Vercel AI SDK `ToolLoopAgent`/`MockLanguageModelV3`. Both made two model calls, executed exactly one synthetic typed capability, returned its result to the next model call, and produced the expected final response. These mocks establish harness control-flow behavior only; they do not measure live-model quality or provider latency.

| Probe | OpenAI Agents SDK | Vercel AI SDK |
| --- | --- | --- |
| Synthetic model → tool → model | Passed; 2 model calls, 1 capability | Passed; 2 model calls, 1 capability |
| Capability throws | With the production adapter's explicit error propagation, the run fails and emits no success result | Error result is returned into the next model turn by the SDK's default path; application must prevent a model-authored success claim |
| Already-cancelled signal | Runner makes 0 model calls | Adapter is entered once and observes the abort |
| One warm in-memory sample | 18.2 ms | 11.6 ms |
| Installed candidate dependency tree | 25 packages, about 66.5 MB unpacked | 16 packages, about 26.3 MB unpacked |

The timing is one warm synthetic sample and is not a performance benchmark. The dependency figures are installed unpacked dependency-tree sizes in the ignored `.test-data/harness-spike/` scratch area, not shipped browser bundle size. Vercel's sample was faster and smaller; Agents SDK's Runner cancellation boundary and its model/tool lifecycle fit the required harness ownership better for this slice. Agents SDK also brings materially more dependencies, including packages not used by this runtime, so the decision is limited to the evidence and current scope.

The production integration is covered by `test/framework-runtime.test.mjs`, `test/local-model.test.mjs`, `scripts/verify-model-consent.mjs`, and source/built synthetic E2E. A consent-protected loopback mock provider drives the Agents SDK through form selection, a Canvas form event, typed validation, an unpersisted candidate, explicit confirmation, a local revision/receipt, deterministic finance capability selection, and the final analysis event. It then asks a natural-language source question: the harness selects `evidence.explain_current_cashflow`, the platform recalculates the active revision and emits an `analysis-explanation` event, and Canvas displays source facts. The follow-up provider request is asserted not to contain evidence amounts or source labels; the read creates no revision or analysis record. The user can also ask what information is missing: the harness selects `planning.get_budget_coverage`, the platform reads status for the approved five-field form and the Canvas shows `provided`, `explicitly_unknown`, or `not_provided` with a path back to the form. This capability returns no financial amounts, does not infer household scope, and creates no revision or analysis record. Its follow-up provider request is asserted not to include stored amounts. The test asserts the model sees only the current phase's allowlisted tools and cannot calculate the result; the 19,000 HKD monthly result is asserted from the platform evidence. These are synthetic end-to-end results, not a real model endpoint.

## Installation and verification limitations

The framework spike dependencies were available in the local npm cache/tree. A root dependency install then failed because the configured npm registry lookup returned `ENOTFOUND`; TLS verification was not disabled. The root `package-lock.json` was created from the installed package metadata, and `npm ls --all --depth=0` resolves the declared direct dependencies in this workspace. The full verification/build passed with that installed dependency tree, but a clean `npm ci` was not verified. A clean checkout/install should be confirmed when registry access is available before treating package reproducibility as closed.

The sandbox initially blocked local HTTP loopback in a test run. The complete synthetic verification was rerun with permission limited to loopback test processes on `127.0.0.1`; it did not access an external service. The adapter separately rejects redirects to prevent loopback requests being redirected off-device. During the coverage-card change, the first unit run also caught fixed pixel spacing outside the repository's design tokens; the styles were converted to the existing spacing tokens before the passing full run. No feature-specific visual browser walkthrough has been completed for that new card yet.

## Rejected or deferred alternatives

- **Vercel AI SDK:** retained as a measured alternative, not selected. It passed the happy-path mock and had a smaller tree, but its tested pre-cancel path entered the adapter and its default tool-error path returned the failure result to the next model turn; an application guard would need to own those boundaries.
- **Repo-native custom tool loop:** superseded for the advisor model/tool orchestration. North Star still owns the capability catalog, validation, authorization and finance tools; it no longer owns a second model/tool loop.
- **MCP transport:** deferred. No external or second platform consumer exists in this slice; the in-process typed catalog remains canonical and can gain an adapter later.
- **React/Vite, Fastify, SQLite/IndexedDB:** deferred. The current vertical slice works with the existing UI, server and store, and no comparative evidence justified a rewrite.
- **Hosted model/provider:** outside scope and not configured.

## Remaining gates

- Verify clean `npm ci` against the lockfile once registry access is available.
- Exercise a real user-configured loopback model server and assess tool selection, Cantonese clarification quality, cancellation under an in-flight request, and latency; no live model claim is made here.
- Obtain qualified finance review of `hk-monthly-cashflow-demo-0.1.0`, its event/date/rounding policy, and any future use of owner/payer attribution. Current amounts intentionally ignore attribution.
- Complete product-owner task acceptance and independent privacy/security, Chinese-language, screen-reader, and WCAG review.
- Revisit local storage only with evidence for crash recovery, disk-full handling, or multiple concurrent processes.
