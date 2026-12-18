# AGENTS.md — Project MindTray Engineering Contract

## Project Stack
- **Frontend:** Vite + React 19 + TypeScript (strict mode)
- **Styling & Motion:** Tailwind CSS v4 (`@tailwindcss/vite`) + `src/styles/tokens.css` + `motion` (`motion/react` v15) + `@number-flow/react`
- **Local Vault:** IndexedDB (`idb`) with zero-account first visit and 1-click JSON/Markdown export
- **Sync & Proxy:** Cloudflare Workers Free Plan + SQLite Durable Objects (WebSocket Hibernation) + stateless `.ics` proxy
- **Mobile Shell (M6):** Capacitor 8 (`@capacitor/haptics`, native `CalendarContract`, Ongoing Notification Anchor)
- **Testing & Quality:** Vitest + ESLint + `tsc --noEmit`

## Mandatory Read Order Before Any Edit
1. Read `AGENTS.md` (this file)
2. Read `DESIGN_SYSTEM.md` (mandatory for every UI change)
3. Read `TASK_STATE.md` (current milestone, completed commits, blockers)
4. Read `CURRENT_TASK.md` (exact scope, execution mode, and file-ownership boundaries)
5. Read `DOCS_REFERENCE.md` (verified late-2026 SDK syntax)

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

