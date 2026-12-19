# North Star V4 — project instructions

## Required development-testing workflow

- For any North Star V4 test planning, test execution, replay, verification, or evaluation task, follow `.agents/skills/northstar-dev-testing/SKILL.md`.
- The product owner's dedicated Live-test decision is a narrow exception to the computer's general Portless workflow: the isolated North Star Live-test service binds directly to `127.0.0.1:4298`, with no Portless proxy. The test skill defines its data isolation and preflight requirements. Do not use `127.0.0.1:1377` as the direct app URL; `1377` is the project's Portless front door when that workflow is running.
- All other local web services continue to follow the computer's Portless workflow.

## Product intent and confirmed decisions

- This is a greenfield rebuild. The product owner confirmed there is no old household data to migrate or import. V4's own future backup and restore are separate concerns.
- Build the complete local product first. Do not introduce login, cloud sync, D1, an outbox, or cloud migration machinery unless the product owner explicitly changes scope.
- The AI should act like a financial advisor: users express intent in ordinary language; the AI clarifies only what is needed and selects platform capabilities. The platform owns financial data, tool contracts and authorization, UI, and financial calculations; the agent harness owns model orchestration.
- The Canvas is a shared advisor workspace, like an advisor's carried iPad. This is a UX metaphor, not a requirement to build for iPad hardware.
- Use North Star V3 as V4's visual reference: navy, cool blue-gray, white surfaces, mint-teal primary actions and violet scenario comparison. V4's docs/v4-rebuild/09-design-system.md and public/design-tokens.css are the implementation source of truth. Do not mechanically port V3's layout, code, data model, calculations, or persistence.
- Support conversation and structured input together. Generate contextual multi-field forms when useful; show users what information was understood, recorded, or still needs confirmation.
- Financial outputs must come from deterministic, explainable, versioned domain logic. Never ask the LLM to invent or calculate authoritative financial results.
- Use synthetic data in development artifacts. Do not put real household amounts, identity details, credentials, or tokens in source control, prompts, logs, screenshots, or fixtures.

## Source-of-truth order

1. Explicit product-owner decisions and current user instructions.
2. Executable contracts and observed runtime behavior once they exist.
3. `docs/v4-rebuild/00-project-start-handoff.md` for the current project state, then the relevant contract in `docs/v4-rebuild/01` through `07`.
4. `docs/v4-rebuild/08-consistency-and-experience-review.md` is review evidence, not a product or architecture authority.
5. Recommendations in planning documents are proposals until validated and recorded as decisions.

If documents conflict, record the drift and follow the higher-ranked source; do not silently revive the old product architecture or treat a proposal as an approved decision.

## Development workflow

- Start by reading the project start handoff and the relevant product, architecture, UX, domain, tool, story, and quality documents. Inspect the actual repository and its Git scope before editing.
- Implement in narrow end-to-end slices. First validate the agent/model adapter, tool loop, one platform capability, deterministic financial evidence, local persistence, and Canvas using synthetic data. Record consequential technology choices in a project-local ADR after the evidence exists.
- Preserve clear boundaries between harness orchestration, platform capabilities, deterministic finance logic, persistence, and UI.
- Reuse docs/v4-rebuild/09-design-system.md, public/design-tokens.css, and the .ns-* primitives in public/design-library.css for new UI. Extend the system deliberately instead of creating a parallel palette or component vocabulary.
- Unknown information stays unknown. Do not infer identity, dates, household completeness, or financial values from ambiguous conversation.
- Use the acceptance criteria in the planning documents as evidence requirements. Never claim a capability or release gate is complete without observed evidence.
- Do not provision external services, deploy, publish, spend money, commit, push, or mutate external accounts without explicit authorization for that specific action and target.


