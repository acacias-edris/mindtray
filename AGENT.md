# AGENTS.md — Project MindTray Engineering Contract

## Project Stack
- **Frontend:** Vite + React 19 + TypeScript (strict mode)
- **Styling & Motion:** Tailwind CSS v4 (`@tailwindcss/vite`) + `src/styles/tokens.css` + `motion` (`motion/react` v15) + `@number-flow/react`
- **Local Vault:** IndexedDB (`idb`) with zero-account first visit and 1-click JSON/Markdown export
- **Sync & Proxy:** Cloudflare Workers Free Plan + SQLite Durable Objects (WebSocket Hibernation) + stateless `.ics` proxy
- **Mobile Shell (M6):** Capacitor 8 (`@capacitor/haptics`, native `CalendarContract`, Ongoing Notification Anchor)
- **Testing & Quality:** Vitest + ESLint + `tsc --noEmit`

## Mandatory Static-Prefix Read Order (95% Implicit Cache Hygiene)
### Static Prefix (Read FIRST — Byte-Identical, Never Inject Timestamps)
1. `AGENTS.md`
2. `DESIGN_SYSTEM.md`
3. `ARCHITECTURE.md`
4. `DOCS_REFERENCE.md`

### Mutable Tail (Read LAST — Changes Per Milestone / Turn)
5. `TASK_STATE.md`
6. `CURRENT_TASK.md`
7. Active diffs and `ERROR_LOG.md` (only when debugging)

## Antigravity Model, Effort & 512K Context Rules
- **Primary Builder (`Gemini Helium`, up to 512K context):**
  - `/effort Medium`: Tightly pre-sliced UI, boilerplate, and Visual QA polish.
  - `/effort High` (default): `/goal` end-to-end wiring, shared contract locks, Micro-`/swarm` core workers, and `@verifier`.
  - `/effort Extra High`: Hard multi-file refactors, concurrency/state bugs, and Strike 2 local debugging.
  - **BANNED:** Never use `/effort Low` on unfamiliar codebases (~30% hallucination rate).
- **Explicit Fallback (`Gemini 4 Hydrogen`):** ONLY for large legacy migrations, strict ungrounded finance/tax/compliance math, or legacy CLI loops regressing under Helium — ALWAYS locked to `/effort Medium`.
- **512K Context Hygiene:** Open a fresh Agent thread reading the Static Prefix + `TASK_STATE.md` (or run `/compact`) between milestones.

## Non-Negotiable Coding & UI Rules
1. **Design System Lock:** Never invent ad-hoc hex colors, neon glows, glassmorphism blur stacks, or unapproved radii. Use ONLY semantic tokens from `src/styles/tokens.css` and spring presets from `src/lib/motion.ts`.
2. **Navigation Architecture Lock:** Use the **M3 Expressive Floating Pill** (`Today`, `Lists`, `Memory` — always clearly labeled) paired with the **Detached Side Voice Mic FAB**. Never revert to an icon-only bar or 5-tab bar.
3. **Strict File Ownership (`/swarm` & `/run-workflow`):** If `CURRENT_TASK.md` assigns you a worker role (`@voice`, `@memory`, `@tests`, etc.), edit ONLY files inside your `owns:` scope and NEVER modify `MUST NOT touch:` files.
4. **Contract-First Integrity:** Never alter locked interfaces in `src/types/` or `src/styles/tokens.css` during a parallel run. Flag `[blocked]` on the board if a contract gap exists.
5. **Privacy & Shared Airlock Invariant:** Voice capture MUST NEVER auto-publish to any shared household room without passing through `SharedAirlockCard` (`PENDING_CONFIRM`). `#roomKey` URL fragments MUST NEVER be sent over HTTP or WebSockets.
6. **No Mock Leaks:** Dummy demo fixtures belong strictly inside `src/mocks/demoSeed.ts` (loaded only via explicit demo toggle or tests). Never leave silent `catch {}` or `TODO` stubs in production paths.
7. **Deterministic Verification Gate:** Before marking any task `[review]` or done, run and pass:
   ```bash
   npm run typecheck && npm run lint && npm test && npm run build

