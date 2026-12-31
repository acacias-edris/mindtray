# TASK_STATE.md — Project MindTray Externalized State

> Keep milestone progress and blockers HERE — never rely on `/swarm` coordinator chat memory.
> Status markers: `[todo]`, `[in-progress]`, `[review]`, `[blocked]`, `[merged]`.

## Active Snapshot
- **Current Milestone:** M5 — `vite-plugin-pwa`, 1:45 AM Hinglish Demo Mode, JSON/MD Export & Pre-Launch QA
- **Last Completed Commit:** `5fd5e2e` — `feat(m2): local indexeddb vault, locked contracts, night owl clock, and swipe triage`
- **Active Antigravity Desktop Account:** `Acc1` | **Last `/usage` Reading:** `100% remaining`
- **Next Recommended Account:** `Acc1` (switch to `Acc2` when `/usage` < 25%, or before M3 Micro-`/swarm` if < 45%)

## Milestone Backlog & Dependencies
- [x] **M0:** Setup, Live Docs (`DOC_REFERENCE.md`), Control Files & `DESIGN_SYSTEM.md` `[merged]`
- [ ] **M1:** Visual North Star (Floating Pill + Side FAB + Grouped Cards + Flagship Today Screen) `[review]`
- [ ] **M2:** IndexedDB Vault, Locked `src/types/*`, Night Owl Clock, Swipe Triage & Pin Anchor — *Blocked by: M1* `[review]`
- [ ] **M3:** Micro-`/swarm` (Hinglish Voice Router + Shared Airlock, Memory/Stash/Reverse Tracker + `.ics` Calendar, Tests) — *Blocked by: M2* `[review]`
- [ ] **M4:** Cloudflare SQLite Durable Object E2EE Shared Household Rooms + Stateless `.ics` Proxy — *Blocked by: M3* `[review]`
- [ ] **M5:** `vite-plugin-pwa`, 1:45 AM Hinglish Demo Mode, JSON/MD Export & Pre-Launch QA — *Blocked by: M4* `[review]`
- [ ] **M6:** Capacitor 8 Android Shell (`CalendarContract`, Haptics, Ongoing Notification Pin) — *Blocked by: M5* `[todo]`

## Known Issues / Open Visual QA Defects
- None. All Loop 1 and Design Review P0/P1 visual QA defects resolved and verified.
- Note: System `/usr/bin/node` is `v18.19.1`; run Vite/Vitest with Node `v24.22.3` at `/home/acacia/.gemini/antigravity/scratch/node24/bin` on `PATH`.
- Non-blocking warnings from M5 gate: `oxlint` reports 16 warnings (0 errors; `react(only-export-components)` and `react(set-state-in-effect)`), Vitest has non-fatal motion stderr warnings in `tests/milestone1.test.tsx`, and Vite build notes `dist/assets/index-IAmlG38v.js` is `591.56 kB` (`gzip: 177.31 kB`, > 500 kB chunk warning).

## Handoff Notes for Next Session
- M5 `vite-plugin-pwa`, 1:45 AM Hinglish Demo Mode, JSON/MD Export & Pre-Launch QA verified `[review]`:
  - **Deliverables:** `vite.config.ts` (`VitePWA` `generateSW`, `autoUpdate`, manifest + icons under `public/manifest-icons/`, `navigateFallbackDenylist: [/^\/api\//]`, Workbox `NetworkOnly` for same-origin and cross-origin `/api/*`), `src/lib/pwa.ts` (SW registration, online/offline status, dynamic Daylight/Night Owl `theme-color`), `src/lib/exportVault.ts` (local schema-v1 JSON + Markdown vault export with room-secret redaction by default and opt-in room secrets for JSON), `src/components/ui/SettingsTray.tsx` (export/settings UI), `src/mocks/demoSeed.ts` + `src/components/today/DemoBanner.tsx` (simulated `1:45 AM · Monday Night` Hinglish demo mode), Pages→Worker routing updates in `src/lib/roomSync.ts` (`VITE_API_BASE_URL` → `wss://`/`ws://`), `workers/src/index.ts`, `workers/src/icsProxy.ts`, `.env.example`, `index.html`, `src/App.tsx`, `src/components/today/TodayScreen.tsx`, `src/vite-env.d.ts`, plus `tests/demoMode.test.ts` and `tests/exportVault.test.ts`.
  - **Verification Gate (Node `v24.22.3`):** `typecheck` exit `0` (app + `workers/tsconfig.json`, 0 errors); `lint` exit `0` (`oxlint`, 0 errors, 16 warnings across 51 files); `test` exit `0` (Vitest v5.1.2, **8/8 files, 65/65 tests**, 10.01s); `build` exit `0` (Vite v8.4.4, PWA v2.0.0 `generateSW`, 2727 modules, 894ms, precache 16 entries / `725.50 KiB`); PWA artifacts verified (`dist/sw.js` with `NavigationRoute` `/api/` denylist + `NetworkOnly` routes for same-origin and cross-origin `/api/`; `dist/manifest.webmanifest` `0.54 kB` with name `"MindTray"`, `standalone`, `192x192`, `512x512`, and maskable `512x512` icons).
  - Prior M4 deliverables remain intact (`src/lib/cryptoRoom.ts`, `src/lib/hlc.ts`, `src/lib/qrCode.ts`, `workers/src/HouseholdRoomDO.ts`, `workers/src/roomProtocol.ts`, `SharedRoomScreen.tsx`, `MemberClaimModal.tsx`). Ready for final review / M6 kickoff.
