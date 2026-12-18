# CURRENT_TASK.md — Milestone 1 Visual QA Polish (Loop 1)

## P0 Fixes
- [x] **P0-1 (`TodayScreen.tsx`, `FloatingNavDock.tsx`):** Add `pb-[calc(116px+env(safe-area-inset-bottom))]` to the main scroll wrapper and add a fixed `z-30 pointer-events-none` linear bottom fade scrim (`bg-[linear-gradient(to_top,var(--surface-canvas)_55%,transparent)] h-28`) behind `FloatingNavDock` (`z-40`).
- [x] **P0-2 (`FloatingTray.tsx`, `FloatingNavDock.tsx`):** Move `FloatingTray` scrim + sheet to `z-50` and hide/inert `FloatingNavDock` while a tray is open so the terracotta Mic FAB and nav pill never bleed out behind tray corners.
- [x] **P0-3 (`tokens.css`, `FloatingNavDock.tsx`, `TodayScreen.tsx`, `EventChecklistCard.tsx`):** Add `--accent-terracotta-text` (`#9E3E1C` daylight / `#FFB092` night-owl) and `--status-amber-text` (`#8F510A` daylight / `#F5BA6B` night-owl) in `tokens.css` and apply to `11px–12px` active tab, eyebrow, and countdown labels to clear 4.5:1 WCAG AA.
- [x] **P0-4 (`FloatingTray.tsx`, `App.tsx`):** Style the `Shared Airlock` preview row with `--status-amber-soft` fill, subtle amber border, and `--status-amber` / `--status-amber-text` icon and label.
- [x] **P0-5 (`FloatingNavDock.tsx`, `EventChecklistCard.tsx`, `TodayScreen.tsx`):** Lock nav capsule to `h-[56px] p-1` with `h-full` tab buttons matching the `56px` Mic FAB height; enforce `min-h-[44px]` on all checklist row buttons, theme toggle, and QA state controls.

## P1 Fixes
- [x] **P1-1 (`FloatingTray.tsx`):** Set `items-start` on tray header and `self-start shrink-0 w-11 h-11 rounded-full grid place-items-center` on the `×` close button.
- [x] **P1-2 (`TodayScreen.tsx`):** Move the `STATE` QA preview switcher out of the hero fold into a discreet footer bar below content (or collapsible header QA chip).
- [x] **P1-3 (`GroupedCard.tsx`, `FloatingTray.tsx`):** Enforce `gap-[3px]` in `GroupedCard.tsx`, remove per-card drop shadows, and render the 3 `FloatingTray` preview rows as a `GroupedCard` stack with `whitespace-nowrap` badges and truncated route text.
- [x] **P1-4 (`GroupedCard.tsx`, `SingleTaskAnchor.tsx`, `EventChecklistCard.tsx`, `TodayScreen.tsx`):** Remove perimeter borders from elevated Night Owl cards (rely on tonal surface tokens) and fill the off-tray strip with `--surface-container`.
- [x] **P1-5 (`TodayScreen.tsx`):** Fix mobile wrapping on the off-tray strip (`"5 parked off&#8209;tray"` + `whitespace-nowrap shrink-0` on `Triage 5 more →`).
- [x] **P1-6 (`TodayScreen.tsx`, `SingleTaskAnchor.tsx`, `index.html`):** Fix `2h left` spacing with `[word-spacing:0.06em]`, make `14m` lowercase (`normal-case`) inside `SingleTaskAnchor.tsx`, and replace the default Vite favicon in `index.html` with an inline terracotta SVG icon.

# CURRENT_TASK.md — MindTray Design Review Fixes

Source: Principal Product Designer critique of Desktop (1440×900) / Mobile (390×844) screenshots vs. DESIGN_SYSTEM.md (Daylight Paper + Night Owl themes).

## P0 — Fix First

- [x] **P0-1 — Grouped-card corner morph is missing.** Stacked Top-3 cards currently all use the same ~20px radius on all four corners with ~14px gaps. Implement per-position radii (first card: `24/24/6/6`, middle: `6/6/6/6`, last: `6/6/24/24`) and shrink gaps to the spec's `3px` so the stack reads as one grouped tray, not three separate cards.
- [x] **P0-2 — Dev scaffolding is shipping as UI.** The `STATE: Default / Loading / Empty / Error` switcher is live in the main screen, and the Voice Capture Preview modal says "live routing arrives in Milestone 3." Strip both out of the user-facing build (gate the state switcher behind a dev-only flag/Storybook; remove roadmap language from copy).
- [x] **P0-3 — Desktop layout doesn't honor the centered 960px frame.** Content hugs the left ~35% of the 1440px canvas, leaving a ~40%-of-viewport dead void on the right/bottom with the floating dock orphaned in empty space. Center the `max-w-[960px]` two-column frame (or fill it with real content) per spec.

## P1 — Fix Next

- [x] **P1-4 — Mobile dock has no safe-area clearance.** The floating nav sits flush to the viewport's bottom edge instead of the spec's `16px + env(safe-area-inset-bottom)`. Add the margin so it won't overlap the home-indicator gesture zone on a real device.
- [x] **P1-5 — "AI-generated" tells undercut the anti-slop brief.** The ✨ sparkle icon on "Triage 5 more" is the most recognizable generic AI/magic glyph in UI today; swap it for a neutral inbox/tray icon. Also de-template the copy — nearly every line (header, subtitle, every card, every nav label) uses the identical "X · Y · Z" middle-dot chain, which reads as templated LLM output rather than a designed voice.
- [x] **P1-6 — Completion-ratio treatment is inconsistent.** "Top 3 Must-Dos" shows a bare "0/3 done" text label while "Upcoming Prep" shows the same concept as a colored pill + progress bar. Pick one idiom and use it everywhere completion is displayed.
