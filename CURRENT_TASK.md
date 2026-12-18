# CURRENT_TASK.md — Milestone 1: Visual North Star

## Execution Metadata
- **Assigned Platform:** Google Antigravity Desktop App (`Gemini 4 Hydrogen`, `/effort Medium`)
- **Execution Mode:** Single Agent
- **Locked Contracts Being Created:** `src/styles/tokens.css`, `src/lib/motion.ts`

## Objective
Implement the Material 3 Expressive visual foundation and ONE flagship screen (**Today**) using realistic dummy data in `src/mocks/demoSeed.ts` so every spacing rhythm, spring animation, Daylight Paper / Night Owl theme toggle, and Floating Pill + Detached Side FAB layout can pass Screenshot Visual QA before wiring IndexedDB or sync.

## Concrete Deliverables
1. `src/styles/tokens.css` & `src/lib/motion.ts`: Exact Daylight Paper & Night Owl (`data-theme`) tokens plus mathematically converted M3 Expressive springs (`fastSpatial`, `defaultSpatial`, `slowSpatial`, `fastEffects`, `defaultEffects`).
2. `src/components/ui/FloatingNavDock.tsx`: Detached warm tonal pill (`Today`, `Lists`, `Memory` with always-visible labels and `layoutId="nav-active-pill"` `fastSpatial` sliding indicator) + separate `56px` terracotta Side Voice Mic FAB (pill-to-squircle tap morph; opens a dummy Voice Capture preview tray).
3. `src/components/ui/GroupedCard.tsx`, `ExpressiveButton.tsx`, `FloatingTray.tsx`, `StateBanner.tsx`: Android 16 `24px` outer / `6px` inner corner-morphing card list (dynamic reflow when checking off tasks) + Default, Loading, Empty, Error, and Focus-Visible states.
4. `src/components/today/TodayScreen.tsx` + `SingleTaskAnchor.tsx` + `EventChecklistCard.tsx` + `src/mocks/demoSeed.ts`:
   - Logical clock header (`Monday Night · 2h left`, `tabular-nums`) + instant Daylight/Night Owl toggle + non-intrusive state preview switch (Default / Loading / Empty / Error) for QA testing.
   - Calm **Single-Task Pin Anchor** pill at top (`Working · 14m` with `@number-flow/react`).
   - **Top 3 Must-Dos** grouped card list (interactive check-off with corner morphing + subtle `Triage 5 more` Reality Check trigger opening a visual `FloatingTray` preview).
   - **Upcoming Event Prep** card (`Doctor Visit · Tue 11:00 AM` with `2/3` `@number-flow/react` progress bar and an inline `📍 Bedroom → Top Drawer` Home Stash badge on `Insurance Card`).
   - Lightweight placeholder stubs for `Lists` and `Memory` tabs (so tab-switching spring glide works smoothly, while keeping full build scope strictly on `Today`).
5. Desktop (`1440×900`) clean two-column calm layout (`max-w-[960px]`) and Mobile (`390×844`) 1-thumb layout with zero horizontal overflow and safe bottom clearance above the floating dock.

## Out of Scope (Do NOT Build Yet)
- No IndexedDB writes, no WebCrypto/Durable Object networking, no live Web Speech API or `.ics` fetching.

## Deterministic Definition of Done
- [ ] `npm run typecheck` exits 0
- [ ] `npm run lint` exits 0
- [ ] `npm test` passes 100%
- [ ] `npm run build` exits 0
- [ ] Zero ad-hoc hex colors outside `src/styles/tokens.css`

