# ADR 0005: Session-only financial analysis from a budget form

- Date: 2026-10-18 (Hong Kong)
- Status: accepted for the local vertical slice
- Authority: explicit local-first and deterministic-finance decisions in `AGENTS.md`, P03/E3-US03 in `docs/v4-rebuild/01`–`07`, and current user approval for one nullable owner and payer per item
- Review evidence: `docs/v4-rebuild/08-consistency-and-experience-review.md` informed inspection only and adds no product decisions
- Related: ADR 0004 selects the model harness and local implementation stack; this ADR decides one intake lifecycle on that stack

## Context

The approved budget form already supported validating an unpersisted candidate for a later save. It did not support the E3-US03 field state `只供本次分析`. Reusing `intake.validate_candidate` would create candidate state and a session draft, which is not the same lifecycle as a throwaway analysis. Reusing `finance.project_monthly_cashflow` would read saved facts and persist evidence. The review therefore identified a gap between the approved story and the executable product contract.

The user confirmed each financial item can name one owner and one payer independently; both may remain unknown. This path must preserve those values for evidence while leaving aggregate calculations unchanged.

## Decision

1. Add `finance.analyze_session_form`, a typed platform capability that accepts only `family-budget-v2`, requires a trusted explicit Canvas action, validates through the existing approved field and participant rules, constructs ephemeral facts, and calls the pure versioned `projectMonthlyCashflow` function.
2. Expose it through `POST /api/forms/analyze-session`, invoked only by the Canvas `只供本次分析` button. The server binds the plan, run ID, explicit-action flag, and trusted source metadata. The model does not receive or calculate financial output for this action.
3. Return per-field provided / unknown / not-provided status, source, validation and session-only destination, plus deterministic evidence with `revisionId: null`. Keep missing required values missing; do not emit a numeric balance when coverage is insufficient.
4. Do not create a candidate, resumable form draft, persistent fact, analysis record, revision, receipt, or backup data. Let the user return to edit the form, or leave the temporary result.
5. Keep the existing candidate → explicit confirmation → revision/receipt → saved analysis path for users who choose to save. Session-only analysis is a separate action and cannot be silently converted into a save.

## Evidence

- `test/capabilities.test.mjs` verifies explicit-action enforcement, rejection of unapproved fields, a stable deterministic input hash, expected synthetic current/new-rent balances, no store writes, no session draft, and insufficient coverage with no numeric result.
- `scripts/verify-demo.mjs` source and built E2E exercise the API with synthetic values, assert per-field lifecycle states and deterministic balances, and verify the saved revision, analysis count, receipt and pre-existing session-draft summary remain unchanged.
- The current synthetic example calculates HK$19,000/month using the proposed rent and HK$24,000/month using current rent. These figures are outputs of `hk-monthly-cashflow-demo-0.1.0`, not finance-approved advice.
- Invalid money, unknown participants and unapproved field IDs remain rejected by the shared form validator. A missing required field or explicit unknown leads to `coverage: insufficient` and no `valueCents`.

## Trade-offs and boundaries

- The user click calls a local platform capability directly instead of starting a model run. This avoids an unnecessary model round-trip and keeps calculation, validation and evidence under platform control; the AI harness remains responsible for natural-language intent and selecting/presenting the approved form.
- A single route currently knows the budget form ID. More forms need their own approved schema and explicit capability rules; do not generalize this into arbitrary form-to-formula execution.
- The result is visible only in the current Canvas/browser state and is intentionally not recoverable after the user ends the card or reloads. Saved local plan records are unaffected.
- The calculation policy remains pending qualified finance review. This path establishes lifecycle and determinism, not financial suitability.
- Synthetic tests prove the platform/API contract but do not prove live model quality, full product-owner task acceptance, keyboard operation, screen-reader behavior, or WCAG compliance.

## Revisit when

- A second analysis-only form requires an approved generalized contract.
- Users need temporary result recovery within a service session, or an explicit export/retention decision.
- Finance review changes the cashflow formula or owner/payer semantics.
- A live model-driven run must call this capability as part of its tool cycle; then evaluate consent scope and whether the model should see only a bounded result summary.
