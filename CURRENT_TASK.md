# CURRENT_TASK.md — Milestone 5 Pre-Launch Final Visual QA Polish

## Execution Metadata
- **Platform:** Google Antigravity Desktop App
- **Model & Effort Tier:** `Gemini Helium` (`/effort Medium`)
- **Execution Mode:** `/goal`
- **Locked Contracts (READ-ONLY):** `src/types/*`, `src/lib/motion.ts`

## P0 Fixes
- [x] **P0-1 (`src/App.tsx`, `src/mocks/demoSeed.ts`, `src/lib/nightOwl.ts`, `src/components/today/TodayScreen.tsx`, `src/components/today/EventChecklistCard.tsx`):** Thread a single `effectiveNow = demoActive ? new Date(DEMO_CLOCK_ISO) : liveNow` from `App.tsx` into `TodayScreen` header logical clock (`Monday Night · 2h 15m left`), Top 3 `logicalDate` task filtering (fixing `0/0` empty Top 3 on demo load), and `EventChecklistCard` relative countdown (`nowMs={effectiveNow.getTime()}`). Anchor `Doctor Visit` in `demoSeed.ts` to `DEMO_CLOCK_ISO + 9.5h` so it displays `(in 9.5 hrs)` instead of `(223.5 hrs ago)`.
- [x] **P0-2 (`src/App.tsx`, `src/components/ui/FloatingTray.tsx`, `src/components/ui/SettingsTray.tsx`, `src/components/ui/FloatingNavDock.tsx`):** Hide/inert `FloatingNavDock` (`opacity-0 pointer-events-none`) whenever `SettingsTray` is open and deepen `FloatingTray` scrim (`rgba(23,20,18,0.52)` daylight / `rgba(0,0,0,0.72)` night-owl). Restructure `FloatingTray` as `max-h-[calc(100dvh-48px)] flex flex-col overflow-hidden` with a fixed header and an inner `flex-1 min-h-0 overflow-y-auto overscroll-contain` body + bottom scroll fade so native scrollbars never clip rounded sheet edges and `Export JSON`, `Export Markdown`, and `Reset to Blank Vault` are immediately reachable.
- [x] **P0-3 (`src/components/today/DemoBanner.tsx`, `src/components/ui/SettingsTray.tsx`):** Change `DemoBanner` subtitle to `text-[var(--status-amber-text)]` to pass 4.5:1 WCAG AA in Daylight; disable `Fetch .ics` when `!icsUrl.trim()` using `disabled:bg-[var(--surface-container)] disabled:text-[var(--text-secondary)] disabled:opacity-100`.
- [x] **P0-4 (`src/mocks/demoSeed.ts`, `src/lib/roomSync.ts`, `src/components/lists/SharedRoomScreen.tsx`):** Hydrate demo Shared Room entries directly into the local snapshot without pushing 14 stale mutations into the offline HLC queue (show `Demo Room · Local` while demo is active). Convert `Adding as You` into a `min-h-[44px] px-3 rounded-full bg-[var(--surface-container-low)] inline-flex items-center gap-1.5` button.
- [x] **P0-5 (`src/components/ui/FloatingNavDock.tsx`, `src/components/today/TodayScreen.tsx`, `src/components/lists/SharedRoomScreen.tsx`, `src/components/memory/MemoryScreen.tsx`):** Expand `FloatingNavDock` bottom scrim to `h-[112px] z-30 pointer-events-none bg-[linear-gradient(to_top,var(--surface-canvas)_54%,color-mix(in_srgb,var(--surface-canvas)_82%,transparent)_78%,transparent_100%)]` and verify `pb-[calc(128px+env(safe-area-inset-bottom))]` across all 3 views so zero cards or row icons peek between the nav capsule and Mic FAB.

## P1 Fixes
- [x] **P1-1 (`src/components/ui/SettingsTray.tsx`, `src/components/today/DemoBanner.tsx`, `src/components/today/SingleTaskAnchor.tsx`, `src/components/today/EventChecklistCard.tsx`, `src/components/today/TodayScreen.tsx`):** Flatten `SettingsTray` inner bordered cards into clean sections separated by `border-b border-[var(--border-subtle)]` hairline dividers (compact 1-row `min-h-[48px]` `.ics` drop strip). Remove Night Owl perimeter `border` strokes on tonal cards and buttons (`DemoBanner`, `Exit & Reset`, `Unpin`, PiP, `Import .ics`, `+ Add`, stash badge) in favor of pure M3 tonal surface elevation.
- [x] **P1-2 (`src/App.tsx`, `src/components/lists/SharedRoomScreen.tsx`, `src/components/memory/MemoryScreen.tsx`):** Wire the `w-11 h-11` Settings gear button (`onOpenSettings`) into the top-right header utility cluster of `SharedRoomScreen` and `MemoryScreen` matching `TodayScreen`.
- [x] **P1-3 (`src/components/memory/MemoryScreen.tsx`, `src/components/today/TodayScreen.tsx`):** Shorten truncated placeholders to `Search keys, charger, docs` (`MemoryScreen`) and `Quick event (Flight, Doctor…)` (`TodayScreen`) with `min-w-0 flex-1 text-sm`.
- [x] **P1-4 (`src/components/lists/SharedRoomScreen.tsx`):** Set `grid w-full grid-cols-2 sm:inline-flex sm:w-auto` on the `Groceries` / `Wish Board` segmented track; eliminate the orphaned mobile `+ Switch / Join` wrap; align the `Claimed · Priya` dot color with the `P` member avatar (or remove the redundant dot); place quantity pills consistently on the metadata line beneath each item title.
- [x] **P1-5 (`src/mocks/demoSeed.ts`, `src/components/today/SingleTaskAnchor.tsx`, `src/components/memory/MemoryScreen.tsx`):** Rename `"Refill RO filter log"` -> `"Replace RO filter"`; shorten `MemoryScreen` heading to `"Trackers & Home Stash"`; format `SingleTaskAnchor` timer as `PAUSED · 14m 00s` (`tabular-nums`, clean `·` separator, single tight space between `14m` and `00s`).

---

### Prioritized fixes(AWS QUICK RESULTS)

**P0 — "Upcoming Prep" shows a doctor visit 223.5 hours in the *past*.**
Desktop Today, right rail: "Doctor Visit · Tue, 11:15 AM **(223.5 hrs ago)**" sits under a section literally labeled "UPCOMING PREP." That's ~9.3 days in the past rendered as an upcoming item. This isn't a visual nit, it's the core "working memory you can trust" premise breaking in the first card a user reads. Fix the relative-time logic (upcoming items must compute forward from now, not from a stale `addedAt`) before this ships with real calendars.

**P0 — Demote the debug CTA so it stops winning the hierarchy.**
"Run 1:45 AM Voice Utterance" is styled identically to the app's primary action token. Either gate the whole "Demo Clock" block behind a dev-only flag, or restyle it as a low-emphasis outline/text chip (`--surface-container-low` + `--text-secondary`), reserving solid terracotta fill for one real primary action per screen.

**P0 — Fix the nav-dock bleed-through on Lists.**
On the Lists screen, scrolling content is visibly rendering *behind* the floating pill — a card's top edge and a clipped icon fragment peek out just above/right of "Lists," breaking the "detached dock hovering above content" illusion the spec calls for. Needs a solid opaque backdrop + enough bottom scroll padding (`dock height + 16px + safe-area`) so list items never paint under it.

**P1 — Focus Anchor's secondary icon button fails the touch-target floor.**
Measured directly on the Renew Car Insurance card: the icon-only button next to "Unpin" is **~43×39px**, under the spec's explicit "every interactive tap target ≥44×44" floor. It's also squeezed with near-zero gap from "Unpin," inviting mis-taps on mobile one-thumb use. Pad to 44×44 minimum and add ≥8px gap.

**P1 — Placeholder text in "Quick event" input is hard-clipped, no ellipsis.**
Desktop Today: `"Quick event (e.g. Flight, Doctor, Dentis` — the word is sheared off mid-letter, not truncated with `…`. Apply `text-overflow: ellipsis; white-space: nowrap` or shorten the example string; this is the kind of thing a pre-launch pass exists to catch.

**P1 — "0/0" + "All Top 3 must-dos wrapped up for tonight" is a contradictory empty state.**
If the user never picked any must-dos, the counter shows `0/0`, but the copy reads like a completion celebration (sage checkmark, "wrapped up"), which should only fire on `N/N` with N>0. Per the spec's own mandated Empty state rules, `0/0` needs its own calm "nothing picked yet — pull 3 from your 5 parked items" copy, distinct from the completed-state copy.
