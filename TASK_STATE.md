# TASK_STATE.md — Project MindTray Externalized State

> Keep milestone progress and blockers HERE — never rely on `/swarm` coordinator chat memory.
> Status markers: `[todo]`, `[in-progress]`, `[review]`, `[blocked]`, `[merged]`.

## Active Snapshot
- **Current Milestone:** M3 — Hinglish Voice Router + Shared Airlock, Memory/Stash/Reverse Tracker & `.ics` Calendar
- **Last Completed Commit:** `5fd5e2e` — `feat(m2): local indexeddb vault, locked contracts, night owl clock, and swipe triage`
- **Active Antigravity Desktop Account:** `Acc1` | **Last `/usage` Reading:** `100% remaining`
- **Next Recommended Account:** `Acc1` (switch to `Acc2` when `/usage` < 25%, or before M3 Micro-`/swarm` if < 45%)

## Milestone Backlog & Dependencies
- [x] **M0:** Setup, Live Docs (`DOC_REFERENCE.md`), Control Files & `DESIGN_SYSTEM.md` `[merged]`
- [ ] **M1:** Visual North Star (Floating Pill + Side FAB + Grouped Cards + Flagship Today Screen) `[review]`
- [ ] **M2:** IndexedDB Vault, Locked `src/types/*`, Night Owl Clock, Swipe Triage & Pin Anchor — *Blocked by: M1* `[review]`
- [ ] **M3:** Micro-`/swarm` (Hinglish Voice Router + Shared Airlock, Memory/Stash/Reverse Tracker + `.ics` Calendar, Tests) — *Blocked by: M2* `[review]`
- [ ] **M4:** Cloudflare SQLite Durable Object E2EE Shared Household Rooms + Stateless `.ics` Proxy — *Blocked by: M3* `[todo]`
- [ ] **M5:** `vite-plugin-pwa`, 1:45 AM Hinglish Demo Mode, JSON/MD Export & Pre-Launch QA — *Blocked by: M4* `[todo]`
- [ ] **M6:** Capacitor 8 Android Shell (`CalendarContract`, Haptics, Ongoing Notification Pin) — *Blocked by: M5* `[todo]`

## Known Issues / Open Visual QA Defects
- None. All Loop 1 and Design Review P0/P1 visual QA defects resolved and verified.
- Note: System `/usr/bin/node` is `v18.19.1`; run Vite/Vitest with Node `v24.22.3` at `/home/acacia/.gemini/antigravity/scratch/node24/bin` on `PATH`.

## Handoff Notes for Next Session
- M3 Micro-`/swarm` deliverables AND live app wiring (`src/App.tsx`, `TodayScreen.tsx`, `EventChecklistCard.tsx`, `MemoryScreen.tsx:556` `effectiveNowMs` fix) are complete and passing `typecheck`, `lint`, `test` (**5/5 files, 33/33 tests**), and `build` under Node `v24.22.3`. Locked contracts (`src/types/*`, `src/styles/tokens.css`, `src/lib/motion.ts`) untouched. Ready for M3 Desktop/Mobile Visual QA and M4 kickoff.
