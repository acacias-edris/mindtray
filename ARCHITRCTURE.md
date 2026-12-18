

# ARCHITECTURE.md — Project MindTray

## 1. System Overview
- **Goal:** A calm, local-first Personal & Household Working-Memory PWA (progressively enhanced with Capacitor 8 on Android) uniting Night Owl daily tasks, Reality Check triage, Single-Task Pinning, Reverse Trackers, Physical Home Stash, Read-Only Calendar Event Prep Checklists, `<5 ms` Hinglish Voice Routing with a mandatory Shared Airlock, and zero-login E2EE Shared Household Lists.
- **8 GB RAM Fit:** Single Vite + React + TypeScript codebase + lightweight IndexedDB vault + serverless Cloudflare Workers Free Plan SQLite Durable Objects. Zero Docker, zero Android Studio Emulator (CLI Gradle `-Xmx1536m` + physical USB phone in M6).

## 2. Staged Read-Only Google Calendar Sync Strategy
- **V1 (Web PWA — M3/M4):** Read-only `.ics` secret URL subscription via a stateless, zero-logging Cloudflare Worker CORS proxy + `.ics` file drop + 1-tap quick event + zero-OAuth Google Calendar template deep link for exporting tasks out. Local keyword matching auto-suggests prep checklists and bridges item names to **Home Stash** location badges.
- **V1.5 (Capacitor 8 Android — M6):** Native `CalendarContract.Instances` (`READ_CALENDAR`) pulls all device calendars offline with zero OAuth verification.
- **V2 (Public Web Polish):** Add `calendar.events.readonly` Sensitive Scope OAuth once the public domain and client-side privacy policy are live (no CASA audit required).

## 3. Locked Shared Contracts
- `src/styles/tokens.css` & `src/lib/motion.ts` (locked in M1)
- `src/types/domain.ts`, `src/types/voice.ts`, `src/types/sync.ts` (locked in M2 before M3 Micro-`/swarm`)

## 4. Milestone & Execution Mode Map
| Milestone | Objective | Antigravity Desktop App Mode | Locked Contracts | Verification Gate |
| :--- | :--- | :--- | :--- | :--- |
| M0 | Setup, Live Docs, Control Files | Single Agent (`Medium`) | — | Dev server + lint/typecheck |
| M1 | Visual North Star (Primitives + Today Flagship) | Single Agent (`Medium`) | `tokens.css`, `motion.ts` | Build + Desktop/Mobile Visual QA |
| M2 | Local IndexedDB Vault, Night Owl, Triage, Pin | `/goal` (`Medium`) | `src/types/*` | `typecheck && lint && test && build` |
| M3 | Voice Router + Memory + `.ics` Calendar | Micro-`/swarm` (`Medium`, 3 workers + `@verifier`) | M1 + M2 locked | `@verifier` gate + Visual QA |
| M4 | E2EE Shared Rooms (DO SQLite) + `.ics` Proxy | `/goal` (`Medium`) | `src/types/sync.ts` | Two-tab E2EE merge + AWS Quick audit |
| M5 | Offline PWA, 60s Demo & Pre-Launch Polish | `/run-workflow` or `/goal` (`Medium`) | All locked | Final Visual QA + Pages deploy |
| M6 | Capacitor 8 Android Shell + Kotlin Plugins | `/goal` (`Medium`) | Web PWA live | Physical Android USB test |

