# TASK_STATE.md — Project MindTray Externalized State

> Keep milestone progress and blockers HERE — never rely on `/swarm` coordinator chat memory.
> Status markers: `[todo]`, `[in-progress]`, `[review]`, `[blocked]`, `[merged]`.

## Active Snapshot
- **Current Milestone:** M1 — Visual North Star (Tokens + Primitives + Flagship Today Screen)
- **Last Completed Commit:** `196a794` — `chore: phase 0 setup, design system lock, and control files`
- **Active Antigravity Desktop Account:** `Acc1` | **Last `/usage` Reading:** `100% remaining`
- **Next Recommended Account:** `Acc1` (switch to `Acc2` when `/usage` < 25%, or before M3 Micro-`/swarm` if < 45%)

## Milestone Backlog & Dependencies
- [x] **M0:** Setup, Live Docs (`DOC_REFERENCE.md`), Control Files & `DESIGN_SYSTEM.md` `[merged]`
- [ ] **M1:** Visual North Star (Floating Pill + Side FAB + Grouped Cards + Flagship Today Screen) — *Blocked by: Node.js `v18.19.1` runtime (`rolldown` / `vitest` require Node `>=22.12.0`)* `[blocked]`
- [ ] **M2:** IndexedDB Vault, Locked `src/types/*`, Night Owl Clock, Swipe Triage & Pin Anchor — *Blocked by: M1* `[todo]`
- [ ] **M3:** Micro-`/swarm` (Hinglish Voice Router + Shared Airlock, Memory/Stash/Reverse Tracker + `.ics` Calendar, Tests) — *Blocked by: M2* `[todo]`
- [ ] **M4:** Cloudflare SQLite Durable Object E2EE Shared Household Rooms + Stateless `.ics` Proxy — *Blocked by: M3* `[todo]`
- [ ] **M5:** `vite-plugin-pwa`, 1:45 AM Hinglish Demo Mode, JSON/MD Export & Pre-Launch QA — *Blocked by: M4* `[todo]`
- [ ] **M6:** Capacitor 8 Android Shell (`CalendarContract`, Haptics, Ongoing Notification Pin) — *Blocked by: M5* `[todo]`

## Known Issues / Open Visual QA Defects
- **Runtime Blocker:** `/usr/bin/node` is `v18.19.1`. `npm run typecheck` and `npm run lint` pass (exit 0), but `npm test` (`vitest@5.1.2`) and `npm run build` (`vite@8.4.4`) fail at startup in `node_modules/rolldown/dist/shared/logger-o5lJnNN9.mjs` (`SyntaxError: The requested module 'node:util' does not provide an export named 'styleText'`). Upgrade Node.js to `>=22.12.0` and re-run `npm run typecheck && npm run lint && npm test && npm run build` before moving M1 to `[review]`.

## Handoff Notes for Next Session
- M1 code and tests (`tests/milestone1.test.tsx`) are implemented; upgrade Node.js to `>=22.12.0`, run the full verification gate + Screenshot Visual QA (`1440×900` and `390×844`), then mark M1 `[review]` / `[merged]` and start M2.
