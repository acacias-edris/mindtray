# TASK_STATE.md — Project MindTray Externalized State

> Keep milestone progress and blockers HERE — never rely on `/swarm` coordinator chat memory.
> Status markers: `[todo]`, `[in-progress]`, `[review]`, `[blocked]`, `[merged]`.

## Active Snapshot
- **Current Milestone:** M4 — Cloudflare SQLite Durable Object E2EE Shared Household Rooms + Stateless `.ics` Proxy
- **Last Completed Commit:** `5fd5e2e` — `feat(m2): local indexeddb vault, locked contracts, night owl clock, and swipe triage`
- **Active Antigravity Desktop Account:** `Acc1` | **Last `/usage` Reading:** `100% remaining`
- **Next Recommended Account:** `Acc1` (switch to `Acc2` when `/usage` < 25%, or before M3 Micro-`/swarm` if < 45%)

## Milestone Backlog & Dependencies
- [x] **M0:** Setup, Live Docs (`DOC_REFERENCE.md`), Control Files & `DESIGN_SYSTEM.md` `[merged]`
- [ ] **M1:** Visual North Star (Floating Pill + Side FAB + Grouped Cards + Flagship Today Screen) `[review]`
- [ ] **M2:** IndexedDB Vault, Locked `src/types/*`, Night Owl Clock, Swipe Triage & Pin Anchor — *Blocked by: M1* `[review]`
- [ ] **M3:** Micro-`/swarm` (Hinglish Voice Router + Shared Airlock, Memory/Stash/Reverse Tracker + `.ics` Calendar, Tests) — *Blocked by: M2* `[review]`
- [ ] **M4:** Cloudflare SQLite Durable Object E2EE Shared Household Rooms + Stateless `.ics` Proxy — *Blocked by: M3* `[review]`
- [ ] **M5:** `vite-plugin-pwa`, 1:45 AM Hinglish Demo Mode, JSON/MD Export & Pre-Launch QA — *Blocked by: M4* `[todo]`
- [ ] **M6:** Capacitor 8 Android Shell (`CalendarContract`, Haptics, Ongoing Notification Pin) — *Blocked by: M5* `[todo]`

## Known Issues / Open Visual QA Defects
- None. All Loop 1 and Design Review P0/P1 visual QA defects resolved and verified.
- Note: System `/usr/bin/node` is `v18.19.1`; run Vite/Vitest with Node `v24.22.3` at `/home/acacia/.gemini/antigravity/scratch/node24/bin` on `PATH`.

## Handoff Notes for Next Session
- M4 Zero-Login E2EE Shared Household Rooms + Stateless `.ics` Proxy implemented end-to-end: `src/lib/cryptoRoom.ts`, `src/lib/hlc.ts`, `src/lib/qrCode.ts`, `src/lib/roomSync.ts`, `workers/wrangler.toml`, `workers/tsconfig.json`, `workers/src/roomProtocol.ts`, `workers/src/icsProxy.ts`, `workers/src/HouseholdRoomDO.ts`, `workers/src/index.ts`, `src/components/lists/SharedRoomScreen.tsx`, `src/components/lists/MemberClaimModal.tsx`, `SharedAirlockCard.tsx` + `VoiceCaptureTray.tsx` + `App.tsx` wiring, and `tests/cryptoAndHlc.test.ts`. All checks pass under Node `v24.22.3`: `typecheck` (app + worker), `lint` (0 errors), `test` (**6/6 files, 47/47 tests**), `build`, and `wrangler deploy --dry-run` (`31.45 KiB / gzip: 8.34 KiB`). Locked contracts untouched. Ready for live two-tab `wrangler dev` E2EE check, SSRF audit review, and Desktop/Mobile Visual QA.
