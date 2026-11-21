# ADR 0009: Optional ChatGPT plan usage for the Windows local demo

- Date: 2026-10-18 (Hong Kong)
- Status: accepted for an opt-in Windows demo; the product owner's OAuth succeeded, while live model-catalog and inference behavior remain unverified
- Authority: the product owner's explicit choice to connect ChatGPT plan usage with `gpt-6-luna` at high reasoning effort; the local-first boundaries in `AGENTS.md`; and the existing contracts in `docs/v4-rebuild/00`–`07` and `09`
- Supersedes: ADR 0004's statement that no hosted model route is configured. It does not change the default offline synthetic advisor or the platform/harness ownership boundary.

## Context

The product owner asked to exercise the advisor with ChatGPT plan usage and chose Luna at high reasoning effort. Codex CLI's existing authorization runs its own agent/tool loop and cannot safely stand in for a single model call inside North Star's harness. Sign in with ChatGPT offers a documented public OAuth flow for eligible local/open-source apps. North Star must still own every approved tool, authorization check, financial calculation, confirmation, local write and Canvas event; the Agents SDK Runner remains in charge of the model/tool cycle.

The connection needs separate user decisions: authorize this app to use ChatGPT plan usage, then explicitly agree in North Star before any conversation or required recent context is sent to OpenAI. No North Star account is created. Only structured plan data and ChatGPT credential material are persisted locally, in separate files; transcript and incomplete drafts remain in memory.

## Decision

1. Keep the offline synthetic advisor as the default. Add an explicit `NORTHSTAR_ADVISOR_PROVIDER=chatgpt-plan` route for Windows local demo sessions.
2. Use the documented Sign in with ChatGPT dynamic public-client registration and PKCE loopback callback at `127.0.0.1`. Validate OAuth state, ID-token signature, issuer, issued-client audience, nonce and stable subject. Require the `chatgpt.tokens.use.direct` scope. The issued client ID and stable host ID are local registration metadata; OAuth access, refresh and ID tokens are encrypted for the current Windows user with DPAPI.
3. Keep ChatGPT transmission opt-in per service process. A successful account authorization does not itself authorize prompt transmission. The server blocks model work until the user separately agrees in the UI; withdrawal aborts active inference and clears transient conversation/source context.
4. Before every new account/model-cache window, check the account's visible model catalog. Use only `gpt-6-luna` with `reasoning.effort=high`; if the account does not list that exact model or the request is rejected, stop and explain that no fallback occurred.
5. Send only the existing harness phase messages and current phase's allowlisted typed functions to `POST /v1/responses`; set `store=false`, `stream=true`, `parallel_tool_calls=false`, reject redirects, enforce response/time limits, and accept success only after `response.completed`. The adapter proposes at most one function call. The Agents SDK Runner controls the subsequent platform tool cycle; the adapter never executes tools.
6. Keep structured plan records and deterministic financial logic in the local platform. Model-suggested values still go through the existing source checks, Zod/platform validation and explicit confirmation rules. The model cannot supply authoritative chart series or financial results.
7. Local disconnect removes the protected credential and registration files and withdraws process consent. It does not send an external token-revocation request; users can manage app access in ChatGPT settings.

## Evidence

- Synthetic OAuth tests cover a dynamic registration callback, PKCE code exchange, issued client-ID retention, ID-token verifier seam, required scope, protected-file contents, disconnect cleanup and refusal to report connected when protected credential persistence fails.
- Synthetic inference tests cover explicit consent, exact Luna/high request settings, no stored Responses state, typed one-function proposal, model-catalog gating before prompt transmission, and refusal to fall back when Luna is not listed.
- A synthetic Responses stream is also routed through the actual Agents SDK `Runner`: its first model call selects the approved dynamic form, the real typed function executes in the injected platform catalog, the Runner calls the adapter again for a short natural-language reply, then a second run selects the typed comparison chart and returns its supplied evidence event. This verifies adapter-to-harness wiring and function/result sequencing; the finance evidence itself remains covered by the deterministic capability tests.
- The synthetic server integration test confirms the provider starts disconnected, blocks runs before authorization/consent, opens only the local PKCE route, and exposes the transfer disclosure. It uses a fake provider and never makes an OpenAI request.
- Current OpenAI developer guidance confirms this flow uses the selected account's `GET /v1/models` catalog and `POST /v1/responses`, with `store=false`, `stream=true`, and completion required before success. The adapter follows those endpoints and request flags. Its model-catalog failure handling now distinguishes network failure, expired connection, denied access, rate limiting, provider unavailability, invalid response, and model absence without returning provider response text; synthetic tests cover these categories. See [Models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference) and [Errors and recovery](https://developers.openai.com/siwc/token-sharing-open-source/errors-and-recovery).
- After the product owner tried sign-in on 2026-10-18, the callback returned `status=failed`. The running build discarded every callback error and retained no safe diagnostic, so the original failure stage cannot be reconstructed. The owner did not submit a prompt. The callback now maps known failures to a fixed safe code, shows a localized next step in both the callback page and the original North Star window, and writes only that code to stderr; OAuth query data, provider bodies and credentials are not logged.
- The synthetic callback integration submits an invalid state and verifies a 303 result with `reason=state_mismatch`, no OAuth code in the result URL, and a still-disconnected session exposing the safe failure code. This does not identify the reason for the owner's earlier attempt.
- On 2026-10-19, two fresh callbacks returned only the safe `network` category during token exchange. A separate read-only Node request to `auth.openai.com` OIDC metadata failed with `UNABLE_TO_VERIFY_LEAF_SIGNATURE` when system roots were disabled and returned HTTP 200 with the documented `NODE_OPTIONS=--use-system-ca`; strict TLS stayed enabled. This is consistent with the callback failures, but the token exchange itself has not yet been repeated with the corrected trust store. The local service now starts with that option.
- The popup-based handoff did not expose a visible auth tab in the IAB. The connect action now navigates the same tab through ChatGPT and returns to the local result page. A browser check opened `https://auth.openai.com/choose-an-account`; credentials were not entered, and the owner sign-in is left for the product owner. No prompt was sent.
- The native local DPAPI helper passed a synthetic protect/unprotect round-trip; inspected ciphertext did not contain the input token. This does not replace independent security review.
- A multi-fact regression test exposed and fixed a separate source-excerpt bug: when one clear sentence contained several comma-separated monthly facts, each item now retains a clause-level source while household/monthly scope checks use the full sentence.
- The first complete verification pass caught an accidental `connection: null` addition to the offline advisor's consent response; the server now preserves the offline response and returns connection details only for model routes. The existing loopback contract also remains intact.
- The product owner completed a live OAuth callback successfully. One synthetic financial prompt then failed with no platform tool or local save; the UI kept its draft. The subsequent prompt-free model-catalog check could not confirm availability, and the earlier build hid the precise network/HTTP category. The updated build has safer category-specific feedback, but it has not yet been exercised against this account. Live `gpt-6-luna` availability, successful inference, latency, Cantonese tool selection and natural advisor tone remain unverified.
- Synthetic Responses failure cases now cover non-2xx provider responses, streamed `response.failed`, network failure, and the error crossing the Agents SDK Runner. UI diagnostics use a fixed localized category plus sanitized HTTP status, an allowlisted provider code and bounded `req_...` request ID; provider response messages/bodies are discarded. No prompt is echoed in diagnostics.
- A synthetic harness case saves one source-bound fact locally, then makes the follow-up advisor reply fail. The typed run event carries only save status, receipt/revision IDs and field IDs/statuses; the Canvas refreshes local state and retains a resumable form draft rather than reporting that nothing was saved. This handles partial completion; it does not turn a provider failure into a successful conversation.

## Trade-offs and deferred alternatives

- Codex CLI authorization is not reused because its independent orchestration loop would undermine North Star's harness ownership and platform capability boundary.
- Direct implementation of the public flow was chosen after the attempted `npm view @siwc/local` lookup returned 404. The app uses `jose` for OIDC/JWKS verification instead of depending on an unverified helper package.
- The adapter is Windows-only because this demo stores credentials with Windows DPAPI. A cross-platform OS keychain package remains open until a second supported desktop platform is requested.
- There is no API-key route, model fallback, North Star login, cloud sync, D1 or outbox. The existing optional loopback OpenAI-compatible model route also remains available for local-server experiments.
- The app requests `openid profile email` with the plan-usage scopes to follow the documented sign-in flow; North Star does not use the email as an app identity or display it. Revisit scopes and account presentation if the product no longer needs OIDC identity validation.

## Remaining validation

- With the already-authorized account, refresh the local demo and run the prompt-free model-catalog check in Settings. If the exact model is available, separately grant this service process's conversation consent and exercise direct fact saving, an optional dynamic form, typed chart selection, deterministic chart evidence, explicit persistence, reload and disconnect. If the catalog check reports a failure, use its safe category to diagnose without sending a prompt.
- If the model is not listed, the live test must stop before sending the prompt; do not silently select another model or effort.
- Review the sign-in branding and current provider terms; complete independent privacy/security and finance reviews. Evaluate actual Cantonese advisor quality and accessibility with the product owner.

## References

- [OpenAI Sign in with ChatGPT: registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
- [OpenAI Sign in with ChatGPT: models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
