# Genesis UI-SHELL tracker (gen/ui, 3 Dec 2026)

Brief: docs/genesis/coord-lovable.md sections 1, 2, 4 to 8 (coordinator branch), and the GENESIS UI CHANGE rules.
Baseline: main 45eafa76. Status words: built (in code on gen/ui), tested (local gates and screenshots against a
local dev server with every database request answered locally), not yet on main, not published.

| # | Requirement | Acceptance | Status | Evidence |
|---|---|---|---|---|
| 1 | Theme: gradient, glass, type scale, 8px rhythm, AA contrast, shared components restyled through tokens | Every page inherits the look with no per-page edit; body text 4.5:1 at the darkest and lightest point | built, tested | src/styles.css (contrast computed: ice 16.2:1 to 6.1:1, muted #C3D6EE 12.3:1 to 4.6:1, primary button text 9.1:1); ui/button, card, input, select, textarea, dialog, sheet, tabs, switch, badge; async-state.tsx, settings-primitives.tsx; screenshots |
| 2 | Navigation: Home, Applications, Inbox, Interviews, Profile, Settings; bottom bar on phones, side rail on desktop; Questions out of the bar; owner administration under Settings | Six items at 375px with no overflow; /advanced owner only; header status rule kept | built, tested | app-shell.tsx PRIMARY_NAV; advanced.tsx beforeLoad; settings.tsx Administration (owner only); screenshots mobile-*.png, desktop-*.png (no horizontal overflow measured) |
| 3 | Applications, Interviews, Profile pages; Settings in sections incl. Connected Intelligence | Attempts never counted; every member control from the old Settings and Advanced pages in one section | built, tested | applications.tsx + lib/appstatus.ts (appstatus.test.ts, 5 tests); interviews.tsx; profile.tsx; settings.tsx + SettingsSection |
| 4 | Signature and Beta pill + sheet + Report a problem | Exact texts; on login, welcome, introduction, footer, About | built, tested | lib/brand.ts + brand.test.ts (4 tests); brand.tsx; report-problem.tsx PLACEHOLDER ("Coming soon") until PANEL replaces it |
| 5 | About / Under the hood; post-onboarding introduction | Eleven cards, measured facts only, no Advanced DM Bot multiplier; 8 swipeable cards, skippable, reduced-motion safe; replay from Settings, About | built, tested | routes/about.tsx; product-intro.tsx (contract: open, onClose, onStart; never marks seen, never presses START) |
| 6 | Login and welcome screens | New theme and signature | built, tested | routes/index.tsx; _authenticated/route.tsx (approved-welcome and access-check screens) |
| 7 | Quality gates | tsc, vitest, vite build, uiwiring 0 dangling, unit.mjs | passed locally | see hand-back |
