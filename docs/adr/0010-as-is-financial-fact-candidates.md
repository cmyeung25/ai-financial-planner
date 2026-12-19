# ADR 0010: Capture as-is financial figures as reviewable facts

- Date: 2026-11-21 (Hong Kong)
- Status: superseded for current-state financial data entry by the direct-save and no-confidence-classification decision dated 2026-11-21; retained as history
- Authority: the product owner's direction to begin comprehensive planning by understanding the current financial position and to treat data collection as part of financial analysis; the product contract's requirement to show what was understood, recorded, or still needs confirmation
- Supersedes: this earlier candidate-and-confirmation approach is superseded by the current direct-save contract in `docs/v4-rebuild/04-domain-and-calculation-contract.md` §10 and `docs/v4-rebuild/05-tool-and-api-contract.md` §7.1.

> Historical decision: the steps below describe the candidate workflow that was considered and implemented before the product owner chose direct recording. They do not describe the current product behavior.

## Context

The original conversation-fact capability directly saved only a small set of unambiguous HKD monthly budget values. Separate personal incomes, cash amounts without a currency, and amounts with missing scope or date did not fit that schema. When the advisor then read saved-plan coverage, it could only report those values as absent from the store. A reply adapter also allowed that saved-only coverage to replace the candidate-aware answer, making figures already stated in the conversation sound as if they had never been provided.

Comprehensive current-state planning should keep the figures the user volunteered available for review while preserving every unstated detail as unknown. It must keep source claims separate from approved calculation inputs and from dated asset/liability balances.

## Decision

1. Preserve the existing `intake.save_conversation_facts` rules for the narrow monthly-budget fields.
2. During an agreed current-state review, when the user volunteers a small related group of exact amounts that do not meet that narrow contract, the advisor may call `financial_facts.prepare_batch`. Use stable IDs `as_is_monthly_income_self`, `as_is_monthly_income_partner`, `as_is_cash_on_hand`, and `as_is_monthly_expenses_total` only when they match the user's words. Preserve each amount and any stated cadence/certainty. Leave unstated currency, tax basis, date, owner, account or household scope null; never aggregate, convert, or infer them.
3. Keep an unlabeled monthly expense total as one unclassified candidate. Ask whether it describes current/typical actual spending or a planned budget before collecting a category breakdown. Then ask gradually about only relevant categories (for example housing, daily essentials, transport, household, childcare/education, travel). Do not allocate the total, invent category amounts, or require category amounts to reconcile to the total. Estimates and unknown/blank categories are valid. Do not infer HKD from the Hong Kong locale or generic words such as 元/蚊; keep currency null until the user names it. Once the user clarifies actual versus budget, continue intake by asking the category question; the candidate may remain pending while the user supplies more detail.
4. Keep candidates session-only. Canvas must display the values separately, state which details are unknown, and explain that the candidate is not saved or calculation-ready. Only the user-facing confirmation route may persist the batch. The advisor cannot call a confirmation capability.
5. Keep these unregistered facts out of deterministic analysis and projection inputs. A generic cash amount without an explicit item, currency and date is not a BalanceObservation, a total-assets figure or an account balance.
6. When the same turn also returns saved-plan coverage, preserve the candidate-aware response. Coverage describes saved records only; it cannot rewrite recent conversation evidence as "not provided". If the model reply is empty or makes unsupported numeric claims, use a candidate-aware safe fallback.

## Consequences

- Users do not need to repeat an amount merely because its currency, tax basis, owner or date was omitted. They can correct or supplement the Canvas candidate before confirming it.
- Confirmation adds friction before persistence, and until confirmation the data remains unavailable to later analysis. The UI must make this status obvious.
- Additional data dictionaries, account/asset mapping, currency conversion, freshness checks and household completeness still require explicit reviewed policies. Candidate presence is not financial completeness or readiness.

## Evidence

- A focused three-turn live `gpt-6-luna` replay used the synthetic wording `每月開支是 30,000 蚊。` followed by `這是目前平均的實際開支。`. The model prepared an unclassified monthly expense candidate with `currency: null`, asked actual spending versus budget, and after the clarification asked for approximate amounts in relevant categories such as housing, daily essentials, transport, household, childcare/education. It allowed unknown categories to be skipped and did not require category amounts to sum to 30,000. The candidate remained pending; the isolated Plan stayed at revision 0 with zero saved FinancialFacts.
- A separate expanded replay occasionally exhausted the harness tool-step limit while the model repeated review tools; that run made no Plan writes. The focused expense replay completed successfully. Temporary Plan stores were removed by the replay script.
- Targeted advisor, runtime, conversation-fact and planning-capability suites pass, including a regression case that places both a coverage response and a candidate in the same tool history.
- The candidate Canvas renderer and confirmation request are implemented and `public/app.js` passes `node --check`. A synthetic Portless page returned HTTP 200. Browser automation could not confirm the candidate card visually or exercise the click path, so that acceptance gate remains open.

## Deferred

- Registering these as-is fields as calculation inputs.
- Automatically treating a cash amount as a dated cash-account observation or as household assets.
- A required-field list or holistic financial-completeness score.
- Automatic persistence of these generic facts without user confirmation.
