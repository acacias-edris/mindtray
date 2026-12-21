# CURRENT_TASK.md — Milestone 3 Visual QA Polish (Loop 1)

## Execution Metadata
- **Platform:** Google Antigravity Desktop App
- **Model & Effort Tier:** `Gemini Helium` (`/effort Medium`)
- **Execution Mode:** `/goal`
- **Locked Contracts (READ-ONLY):** `src/types/*`, `src/lib/motion.ts`

## P0 Fixes
- [x] **P0-1 (`src/components/voice/VoiceCaptureTray.tsx`, `src/components/ui/FloatingTray.tsx`):** Remove the nested empty-state card and duplicate `Try 1:45 AM Hinglish note` button (keep one `Try 1:45 AM sample` chip and a 1-line helper hint when empty); compact the mic area (`py-3`) and textarea (`rows={2} min-h-[68px]`); enforce `max-h-[calc(100dvh-64px)] overflow-y-auto overscroll-contain` on `FloatingTray` so routed Task + Stash + amber `SharedAirlockCard` never clip off-screen.
- [x] **P0-2 (`src/components/ui/ExpressiveButton.tsx`, `src/components/voice/VoiceCaptureTray.tsx`, `src/components/memory/MemoryScreen.tsx`, `src/components/memory/ReverseTrackerRow.tsx`):** Style disabled primary buttons with `disabled:bg-[var(--surface-container)] disabled:text-[var(--text-secondary)] disabled:opacity-100` instead of translucent terracotta + white text; switch all `--accent-terracotta-soft` pill text/icons to `var(--accent-terracotta-text)` for >= 4.5:1 WCAG AA contrast.
- [x] **P0-3 (`src/components/voice/VoiceCaptureTray.tsx`):** Render the idle Voice Mic as a solid `w-16 h-16 rounded-[22px] bg-[var(--accent-terracotta)] text-[var(--accent-on-primary)]` squircle; morph into the rotating audio-reactive 8-lobe scalloped cookie only while `isRecording` is `true`.
- [x] **P0-4 (`src/components/ui/FloatingTray.tsx`, `src/components/memory/MemoryScreen.tsx`, `src/components/ui/FloatingNavDock.tsx`):** Deepen `FloatingTray` scrim (`rgba(23,20,18,0.48)` daylight / `rgba(0,0,0,0.68)` night-owl) and lock body scroll while open; enforce `pb-[calc(124px+env(safe-area-inset-bottom))]` on `MemoryScreen`; tighten `FloatingNavDock` scrim to `h-24 bg-[linear-gradient(to_top,var(--surface-canvas)_35%,transparent)]`.
- [x] **P0-5 (`src/components/memory/MemoryScreen.tsx`, `src/components/memory/ReverseTrackerRow.tsx`):** Enforce `min-h-[44px]` on `+ Add`, `Just Did It`, `Lent To`, search input, and completed-task suggestion chips, and `w-11 h-11 shrink-0` on the circular backdate button.

## P1 Fixes
- [x] **P1-1 (`src/components/voice/VoiceCaptureTray.tsx`, `src/components/memory/MemoryScreen.tsx`):** Remove nested beige mic container background and nested empty-state card; replace the sparkles icon on `Route Note` with `CornerDownLeft` or `ArrowUpRight`; remove the green checkmark from empty state; collapse `SAVE COMPLETED TASK TO STASH` into a single-row tonal strip (`rounded-[20px] bg-[var(--surface-container-low)] px-3.5 py-2`).
- [x] **P1-2 (`src/components/memory/ReverseTrackerRow.tsx`):** Replace duplicate `21d / 30d` / `38d / 90d` copy with `Every 30d` / `Every 90d` (`tabular-nums`) and apply `min-w-0 flex-1` + `gap-3 items-center` so mobile metadata never crowds the backdate button.
- [x] **P1-3 (`src/components/memory/MemoryScreen.tsx`):** Shorten Stash search placeholder to `Search charger, chabi, passport` with `min-w-0 flex-1 text-sm` so it never truncates mid-ellipsis on `390px`.
- [x] **P1-4 (`src/components/memory/MemoryScreen.tsx`):** Restyle section `+ Add` triggers to neutral tonal `bg-[var(--surface-container)] text-[var(--text-primary)]` pills so `Just Did It` holds clear terracotta hierarchy.
- [x] **P1-5 (`src/App.tsx`, `src/components/memory/MemoryScreen.tsx`):** Add the Daylight/Night Owl theme toggle button (`min-h-[44px] min-w-[44px]`) to the top-right header of `MemoryScreen` matching `TodayScreen`.

## Definition of Done
- [x] `npm run typecheck && npm run lint && npm test && npm run build` exits 0
- [ ] Re-capture `m3-mobile-memory.png` and `m3-mobile-voice-airlock.png` (WITH `Try 1:45 AM sample` triggered so the live amber `SharedAirlockCard` is visible) plus `m3-mobile-memory-nightowl.png`

