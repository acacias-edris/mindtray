# CURRENT_TASK.md — Milestone 6: Capacitor 8 Progressive Android Shell

## Execution Metadata
- **Assigned Platform:** Google Antigravity Desktop App
- **Model & Effort Tier:** `Gemini Helium` (`/effort High`)
- **Execution Mode:** `/goal`
- **Pre-Flight Checks:** Fresh Agent thread (512K cap); Static-Prefix Read Order verified; M5 committed & deployed
- **Locked Contracts (READ-ONLY):** `src/types/*`, `src/styles/tokens.css`, `src/lib/motion.ts`

## Objective
Add native Android capabilities (functional haptics, offline `CalendarContract.Instances` read-only sync, and Ongoing Notification Single-Task Pin) inside Capacitor 8 while keeping the Web PWA (`https://project-mindtray.pages.dev`) 100% functional and unbroken.

## Deliverables
1. **Capacitor 8 Config & Edge-to-Edge Hygiene (`capacitor.config.ts`):**
   - Configure `appId: "com.mindtray.app"`, `appName: "Project MindTray"`, `webDir: "dist"`, and `server.androidScheme: "https"`.
   - Do NOT use deprecated Capacitor 7 `android.adjustMarginsForEdgeToEdge` (rely on CSS `env(safe-area-inset-*)` in `src/styles/globals.css`).
2. **Worker WebView Origin Allowlist (`workers/src/index.ts`, `workers/src/HouseholdRoomDO.ts`):**
   - Ensure CORS headers and WebSocket origin checks allow Capacitor Android's default origin (`https://localhost` and `capacitor://localhost`) alongside `https://project-mindtray.pages.dev` so E2EE Shared Rooms work seamlessly inside the Android APK.
3. **Functional Haptics (`src/lib/haptics.ts`):**
   - Call `@capacitor/haptics` when `Capacitor.isNativePlatform()` is true:
     - `ImpactStyle.Light` on task check-off / Reverse Tracker "Just Did It"
     - Double `ImpactStyle.Medium` pulse when crossing the amber Shared Airlock
     - `Haptics.selectionChanged()` on swipe triage / undo / tab switch
   - Gracefully fall back to `navigator.vibrate` / silent no-op on desktop and Web PWA.
4. **Native Kotlin Plugin (`android/app/src/main/java/com/mindtray/app/MindTrayNativePlugin.kt` + `MainActivity.java`/`MainActivity.kt` + `AndroidManifest.xml`):**
   - Register `MindTrayNative` plugin cleanly in `MainActivity` (`registerPlugin(MindTrayNativePlugin::class.java)`).
   - Declare `READ_CALENDAR` and `POST_NOTIFICATIONS` permissions in `AndroidManifest.xml` (do NOT request Play-restricted `USE_EXACT_ALARM`).
   - `getUpcomingEvents({ days: 14 })`: check/request `READ_CALENDAR` runtime permission, query `CalendarContract.Instances` for `[now, now + days]`, filter declined events (`SELF_ATTENDEE_STATUS == ATTENDEE_STATUS_DECLINED`) and free all-day holidays (`AVAILABILITY == AVAILABILITY_FREE`), and return JSON matching `src/types/domain.ts`.
   - `pinOngoingTask({ taskId, title, subtitle })` and `clearOngoingTask()`: check/request `POST_NOTIFICATIONS` on Android 13+, create a low-noise notification channel, post a `NotificationCompat` ongoing notification (`setOngoing(true)`) with `"Done"` and `"Snooze 15m"` `PendingIntent` actions backed by a `BroadcastReceiver` emitting a plugin event back to JS (`taskNotificationAction`), and gracefully handle Android 14+ user swipe-dismissal so re-pinning never gets stuck.
5. **Progressive Bridge & UI Wiring (`src/lib/nativeBridge.ts`, `src/components/today/SingleTaskAnchor.tsx`, `src/components/today/TodayScreen.tsx`, `src/components/voice/SharedAirlockCard.tsx`, `tests/nativeBridge.test.ts`):**
   - On Android native, automatically offer 1-tap **"Sync Phone Calendars"** via `CalendarContract` (alongside `.ics`) and mirror `SingleTaskAnchor` into the Android Ongoing Notification (listening for `"Done"` / `"Snooze 15m"` actions).
   - On Web PWA, retain `.ics` import + Document Picture-in-Picture with zero native runtime crashes.
   - Add Vitest unit tests in `tests/nativeBridge.test.ts` mocking Capacitor native vs. web environments.

## Deterministic Definition of Done
- [x] `npm run typecheck && npm run lint && npm test && npm run build` exits 0
- [x] `npx cap sync android` exits 0
- [ ] Physical Android USB build (`npx cap run android`) installs and passes smoke tests (haptics, CalendarContract read, Ongoing Notification Done action, live E2EE Shared Room sync)

