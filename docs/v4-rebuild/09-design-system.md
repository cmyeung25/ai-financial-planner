# North Star V4 Design System

- Version: 0.3
- Updated: 2026-10-17 (Hong Kong)
- Status: Framework-agnostic CSS tokens and native HTML/CSS component primitives exist in the working local UI. Current automated production-conformance checks fail five UI integration requirements (design-system version label, Settings/composer consent placement, responsive typography, compact spacing tokens, and semantic palette usage); treat those requirements as unverified until the UI phase resolves them. The token/component files and currently demonstrated form, receipt, chart, history, and operation surfaces are implementation evidence, not conformance sign-off.
- Preview: Start the local app and open /design-library.html.

## Visual foundation

Use North Star V3 as V4's visual reference. Carry forward its deep navy chrome, cool blue-gray app background, white work surfaces, slate text, mint-teal primary action, teal links, violet scenario comparison, and established status colors. Keep V3's sans-serif type hierarchy, financial-number legibility, compact controls, and restrained card treatment.

Use the V3 visual language in V4's intent-led advisor conversation, contextual multi-field forms, information receipts, and shared Canvas. The generated V3-reference board shows a possible composition; it is not a product specification. The executable source of truth is the V4 tokens and components in this directory.

This is a visual reference only. Do not mechanically port V3's page layout, navigation, application code, data model, calculations, persistence, or product behavior. V4 keeps its own advisor-and-Canvas experience and greenfield domain contracts.

## V3 reference sources

- North-star-2/prototype/styles.css: original palette and scenario/status colors.
- North-star-2/src/styles.css and North-star-2/prototype/ai-native/styles.css: workbench colors, component density, and typography.
- North-star-2/docs/designs/ai-native/north-star-v3-ux.md: advisor conversation and shared Canvas interaction context.

These files are provenance for the visual direction, not V4 implementation dependencies.

## Files

- public/design-tokens.css: canonical CSS custom properties.
- public/design-library.css: reusable .ns-* component primitives and design-library page styles.
- public/styles.css: local demo composition layer for layout and page-specific accents; it consumes canonical V4 tokens and does not define a second theme palette.
- public/design-library.html: visual reference for tokens and components.
- docs/v4-rebuild/assets/design-direction-v3-reference-v0.1.png: generated V3-inspired visual direction; inspiration only, not UI copy or product specification.
- docs/v4-rebuild/assets/design-direction-v0.1.png: earlier warm-paper exploration, superseded as the active direction and retained for provenance.

## Token groups

| Group | Prefix | Examples | Use |
| --- | --- | --- | --- |
| Primitive palette | --ns-color-* | --ns-color-navy-950, --ns-color-mint-500, --ns-color-purple-700 | V3 brand palette and neutrals; text colors have an AA-readable range. |
| Semantic color | --ns-surface-*, --ns-text-*, --ns-border-*, --ns-action-*, --ns-status-* | --ns-surface-canvas, --ns-text-inverse-muted, --ns-status-unknown-text | Components consume purpose rather than raw hex; decorative accents also mix from palette tokens. |
| Scenario colors | --ns-scenario-* | --ns-scenario-a, --ns-scenario-b | Keep plan-comparison series distinguishable in text, chart and table. |
| Typography | --ns-font-*, --ns-text-*, --ns-leading-* | --ns-font-body, --ns-font-numeric, --ns-text-2xs, --ns-text-display, --ns-leading-relaxed | Sans-serif hierarchy, rem-based dense labels, responsive headings, readable amounts and content. |
| Spacing | --ns-space-* | --ns-space-100 (8px), --ns-space-125 (10px), --ns-space-150 (12px), --ns-space-300 (24px) | Shared 4px scale plus 2px optical steps; common compact spacing in production layout uses these tokens. |
| Shape/elevation | --ns-radius-*, --ns-shadow-* | --ns-radius-lg, --ns-shadow-card | Compact V3-style cards, fields and overlays. |
| Interaction/layout | --ns-control-*, --ns-motion-*, --ns-z-*, --ns-content-max | 44px control height, reduced motion | Keyboard/touch operation and responsive layout. |

## Core V3 palette

| Role | Token | Value |
| --- | --- | --- |
| Primary navy | --ns-color-navy-950 | #0B1B3A |
| Secondary navy | --ns-color-navy-900 | #102A46 |
| App background | --ns-color-app | #F4F7FA |
| Raised surface | --ns-color-white | #FFFFFF |
| Primary text | --ns-color-ink-950 | #0F172A |
| Primary action | --ns-color-mint-500 | #23D5AB |
| Action/link text | --ns-color-teal-700 | #087A63 |
| Scenario B | --ns-color-purple-700 | #7C3AED |
| Information | --ns-color-info-500 | #0EA5E9 |
| Caution | --ns-color-warning-600 | #D97706 |
| Error | --ns-color-danger-600 | #DC2626 |
| Success | --ns-color-success-700 | #16845E |

## Component families

All classes use .ns-*, native HTML, and no framework dependency.

- Actions: .ns-button variants --primary, --secondary, --quiet, --danger, --suggestion.
- Canvas surfaces: .ns-card variants --canvas, --receipt, --insight; header and body slots.
- Intake: .ns-form-grid, .ns-field, .ns-input, .ns-select, .ns-textarea, .ns-check, help/error text.
- Knowledge state: .ns-badge variants --saved, --confirmed, --estimate, --pending, --unknown, --error.
- Receipts/feedback: .ns-receipt-row, .ns-alert variants --info, --pending, --error.
- Advisor flow: .ns-stepper, .ns-step with aria-current=step or data-state=complete.
- Analysis: .ns-metric, .ns-bar-chart, .ns-empty-state with coverage and limitation copy; scenario B uses V3 violet.

## Product rules

1. Unknown, estimate, pending, confirmed, and saved are separate states. Unknown is neutral and never presented as zero.
2. A receipt identifies source and save status. “Understood” and “saved” must not share a status treatment.
3. Dynamic forms render only allowlisted fields and native controls. Models may select an approved form; they may not provide arbitrary HTML, CSS, JavaScript, validation, or write destinations.
4. Charts include metric, unit/currency, period, scenario label, data coverage and limitations. Provide a text/data-table equivalent; never rely on color alone.
5. Keep controls keyboard-operable, visibly focused, labeled, and usable with reduced motion. Announce Canvas updates accessibly.
6. Use natural Hong Kong Traditional Chinese and label amounts explicitly as HKD/HK$.
7. Semantic text and status foreground/background token pairs used by components meet at least 4.5:1 contrast. `test/design-system.test.mjs` checks the maintained pair list; this is a token regression guard, not a complete WCAG review of every rendered state, contrast on gradients, focus indicators, or non-text graphics.

## Adoption

Load tokens and component primitives before the app composition stylesheet. New views should use .ns-* primitives and semantic tokens. When the frontend framework is selected, preserve token names and component behavior; framework wrappers may be added without changing the domain/tool contracts. Extend a component only when its behavior is truly shared.

The V3 reference does not select V4's application framework, backend, data model, financial policy, or UI information architecture.
