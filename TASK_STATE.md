# TASK_STATE.md — Project MindTray Externalized State

> Keep milestone progress and blockers HERE — never rely on `/swarm` coordinator chat memory.
> Status markers: `[todo]`, `[in-progress]`, `[review]`, `[blocked]`, `[merged]`.

## Active Snapshot
- **Current Milestone:** M6 — Capacitor 8 Progressive Android Shell (`CalendarContract`, Haptics, Ongoing Notification Pin)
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
- [ ] **M6:** Capacitor 8 Android Shell (`CalendarContract`, Haptics, Ongoing Notification Pin) — *Blocked by: M5* `[review]`

## Known Issues / Open Visual QA Defects
- None. All Loop 1 and Design Review P0/P1 visual QA defects resolved and verified.
- Note: System `/usr/bin/node` is `v18.19.1`; run Vite/Vitest with Node `v24.22.3` at `/home/acacia/.gemini/antigravity/scratch/node24/bin` on `PATH`.
- Non-blocking warnings from M6 gate: `oxlint` reports 17 warnings (0 errors; `react(only-export-components)` and `react(set-state-in-effect)`), Vitest has non-fatal motion stderr warnings in `tests/milestone1.test.tsx`, Vite build notes `dist/assets/index-Bva4tVFN.js` is `607.05 kB` (`gzip: 182.70 kB`, > 500 kB chunk warning), and `npx cap sync android` emits a non-fatal sandbox `ENOENT` mkdir `/home/acacia/.local` telemetry log message after `[info] Sync finished in 0.16s` (exit `0`).
- Physical Android USB smoke test (`npx cap run android`) remains pending on a connected device with Android SDK installed (`/home/acacia/Android/Sdk` is not present in this sandbox).

## Handoff Notes for Next Session
- M6 Capacitor Progressive Android Shell verified `[review]`:
  - **Deliverables:** `capacitor.config.ts` (`appId: "com.mindtray.app"`, `appName: "Project MindTray"`, `webDir: "dist"`, `server.androidScheme: "https"`, no deprecated `adjustMarginsForEdgeToEdge`), `workers/src/icsProxy.ts` + `workers/src/HouseholdRoomDO.ts` (added `https://localhost` and `capacitor://localhost` to `CAPACITOR_ALLOWED_ORIGINS` alongside `https://project-mindtray.pages.dev` and `*.project-mindtray.pages.dev`; zero `console.*` logs in `workers/src/`), `src/lib/haptics.ts` (`@capacitor/haptics` Light check-off, double Medium pulse on Shared Airlock confirm, `selectionChanged` on swipe/undo/pin/tab with safe `navigator.vibrate`/no-op web fallback), `android/app/src/main/java/com/mindtray/app/MindTrayNativePlugin.kt` + `TaskNotificationReceiver.kt` + `MainActivity.java` (`registerPlugin(MindTrayNativePlugin.class)` before `super.onCreate`) + `AndroidManifest.xml` (`READ_CALENDAR`, `POST_NOTIFICATIONS`, no `USE_EXACT_ALARM`) + `res/drawable/ic_stat_mindtray.xml` + `proguard-rules.pro` keep rules, `src/lib/nativeBridge.ts` (web-safe plugin bridge), UI wiring in `SingleTaskAnchor.tsx`, `TodayScreen.tsx`, `SharedAirlockCard.tsx`, `FloatingNavDock.tsx`, `ReverseTrackerRow.tsx`, and `App.tsx`, plus `tests/nativeBridge.test.ts` and Capacitor origin checks in `tests/cryptoAndHlc.test.ts`.
  - **Verification Gate (Node `v24.22.3`):** `typecheck` exit `0` (app + `workers/tsconfig.json`, 0 errors); `lint` exit `0` (`oxlint`, 0 errors, 17 warnings); `test` exit `0` (Vitest v5.1.2, **9/9 files, 73/73 tests**, 11.61s); `build` exit `0` (Vite v8.4.4, PWA v2.0.0 `generateSW`, 2733 modules, 850ms, precache 17 entries / `742.62 KiB`); `npx cap sync android` exit `0` (sync finished in `0.16s`, `@capacitor/haptics@9.0.0`, generated `android/app/src/main/assets/capacitor.config.json`).
  - Note: Installed Capacitor packages in `package.json` are `@capacitor/*@^9.x` (`@capacitor/haptics@9.0.0`) with AGP `9.4.1` (built-in Kotlin compilation).
- M5 `vite-plugin-pwa`, 1:45 AM Hinglish Demo Mode, JSON/MD Export & Pre-Launch QA verified `[review]`:
  - **Deliverables:** `vite.config.ts` (`VitePWA` `generateSW`, `autoUpdate`, manifest + icons under `public/manifest-icons/`, `navigateFallbackDenylist: [/^\/api\//]`, Workbox `NetworkOnly` for same-origin and cross-origin `/api/*`), `src/lib/pwa.ts` (SW registration, online/offline status, dynamic Daylight/Night Owl `theme-color`), `src/lib/exportVault.ts` (local schema-v1 JSON + Markdown vault export with room-secret redaction by default and opt-in room secrets for JSON), `src/components/ui/SettingsTray.tsx` (export/settings UI), `src/mocks/demoSeed.ts` + `src/components/today/DemoBanner.tsx` (simulated `1:45 AM · Monday Night` Hinglish demo mode), Pages→Worker routing updates in `src/lib/roomSync.ts` (`VITE_API_BASE_URL` → `wss://`/`ws://`), `workers/src/index.ts`, `workers/src/icsProxy.ts`, `.env.example`, `index.html`, `src/App.tsx`, `src/components/today/TodayScreen.tsx`, `src/vite-env.d.ts`, plus `tests/demoMode.test.ts` and `tests/exportVault.test.ts`.
  - **Verification Gate (Node `v24.22.3`):** `typecheck` exit `0` (app + `workers/tsconfig.json`, 0 errors); `lint` exit `0` (`oxlint`, 0 errors, 16 warnings across 51 files); `test` exit `0` (Vitest v5.1.2, **8/8 files, 65/65 tests**, 10.01s); `build` exit `0` (Vite v8.4.4, PWA v2.0.0 `generateSW`, 2727 modules, 894ms, precache 16 entries / `725.50 KiB`); PWA artifacts verified (`dist/sw.js` with `NavigationRoute` `/api/` denylist + `NetworkOnly` routes for same-origin and cross-origin `/api/`; `dist/manifest.webmanifest` `0.54 kB` with name `"MindTray"`, `standalone`, `192x192`, `512x512`, and maskable `512x512` icons).
  - Prior M4 deliverables remain intact (`src/lib/cryptoRoom.ts`, `src/lib/hlc.ts`, `src/lib/qrCode.ts`, `workers/src/HouseholdRoomDO.ts`, `workers/src/roomProtocol.ts`, `SharedRoomScreen.tsx`, `MemberClaimModal.tsx`). Ready for final review / M6 kickoff.
