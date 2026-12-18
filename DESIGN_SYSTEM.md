

# DESIGN_SYSTEM.md — Project MindTray (Material 3 Expressive)

## 1. Aesthetic Direction
- **Identity:** Calm, tactile "Warm Paper & Terracotta" Life Working-Memory companion — zero corporate SaaS clutter, zero guilt-inducing red overdue counters.
- **Two First-Class Themes:**
  - **Daylight Paper (`[data-theme="daylight"]`):** Warm oatmeal/cream tonal surfaces with earthy terracotta primary CTA and muted sage/amber semantic states.
  - **Night Owl Mode (`[data-theme="night-owl"]`):** Deep warm espresso/charcoal tonal surfaces engineered for 1:45 AM eye comfort (zero pure `#000000` harshness, zero neon bloom).
- **120fps WebView Performance Rule:** Prefer solid warm tonal elevation + lightweight linear bottom fade scrim over heavy `backdrop-filter` glass blurs.

## 2. Semantic Color Tokens (`src/styles/tokens.css`)
| Token | Daylight Paper | Night Owl (1:45 AM) | Usage |
| :--- | :--- | :--- | :--- |
| `--surface-canvas` | `#F8F4EE` | `#171412` | App canvas background |
| `--surface-container-low` | `#F2ECE3` | `#1F1B18` | Subtle grouping strips, pill tracks |
| `--surface-container` | `#EBE3D8` | `#27221E` | Secondary cards, inactive chips |
| `--surface-container-high` | `#FFFDF9` | `#302A25` | Floating nav pill, detached trays, top cards |
| `--surface-card` | `#FFFFFF` | `#231F1B` | Grouped list cards (`24px`/`6px` corners) |
| `--text-primary` | `#241E1A` | `#F4ECE4` | Headings & primary task copy (>= 4.5:1) |
| `--text-secondary` | `#695E55` | `#B5A89C` | Timestamps, metadata, tab labels |
| `--border-subtle` | `rgba(36, 30, 26, 0.08)` | `rgba(244, 236, 228, 0.10)` | Hairline dividers only |
| `--accent-terracotta` | `#C85A32` | `#E37A54` | Hero Voice Mic FAB, active pill indicator, primary CTA |
| `--accent-terracotta-soft` | `#F6E2D8` | `rgba(227, 122, 84, 0.20)` | Sliding active nav pill fill & chip tint |
| `--accent-on-primary` | `#FFFDF9` | `#1C1512` | Text/icon on terracotta fill |
| `--status-sage` | `#3F7D58` | `#74B48C` | Completed tasks, "Just now" tracker flip, Top-3 keep |
| `--status-amber` | `#B86B11` | `#E6A14A` | **Shared Airlock** warning card & dead-zone disambiguation pill |
| `--status-clay` | `#B64234` | `#E57368` | Destructive actions only (never guilt-nagging overdue counts) |

## 3. Typography Scale
- **Display & UI Font:** `Plus Jakarta Sans` (fallback: `system-ui, sans-serif`)
  - Hero Logical Clock (`Monday Night · 2h left`): `24px–28px`, weight `700`, tracking `-0.025em`
  - Section Label (`Top 3 Must-Dos`, `Upcoming Prep`): `12px`, weight `700`, uppercase, tracking `0.06em`
  - Card Title: `15px–16px`, weight `600`, line-height `1.35`
  - Metadata / Nav Label: `11px–12px`, weight `600`
- **Tabular Numerals (Mandatory):** Apply `font-variant-numeric: tabular-nums` to all timers, countdowns (`in 9.5 hrs`), checklist ratios (`3/4`), and Reverse Tracker day counts (`38 days ago`).

## 4. Layout, Navigation & Grouped-Card Geometry
- **Viewport Budget:** Centered mobile-first column (`max-w-[460px]` on mobile, comfortable calm two-column `max-w-[960px]` split on `1440px` desktop where Today sits left and Pin/Calendar Prep rail sits right).
- **Locked Navigation Bar (`FloatingNavDock`):**
  - Detached bottom dock hovering `16px + env(safe-area-inset-bottom)` above screen edge.
  - **Left/Main Capsule:** Warm tonal pill (`--surface-container-high`, `rounded-full`, subtle elevation) with 3 labeled destinations: **Today**, **Lists**, **Memory**. Active tab uses a shared `layoutId="nav-active-pill"` sliding indicator (`--accent-terracotta-soft`) using `Fast Spatial` spring.
  - **Right Detached Hero FAB:** `56px × 56px` `--accent-terracotta` Voice Mic button (`rounded-[20px]` soft squircle idle → morphs to organic scalloped cookie while recording).
- **Android 16 Grouped-Card Corner Morphing:**
  - Stacked list items use `24px` outer corners (first top, last bottom) and `6px` inner corners with a `3px` gap.
  - When an item completes or removes, adjacent corners spring-morph smoothly from `6px` → `24px`.
- **Touch Target Floor:** Every interactive tap target >= `44px × 44px` (`56px` for bottom dock items).

## 5. Locked Motion Tokens (`src/lib/motion.ts` — Converted M3 Expressive Springs)
Use ONLY these mathematically converted `motion/react` springs (`mass: 1`):
- **Fast Spatial** (nav sliding pill, checkboxes, pill-to-squircle press): `{ type: "spring", stiffness: 800, damping: 34 }`
- **Default Spatial** (floating detent trays, Shared Airlock card pop-in, grouped card reflow): `{ type: "spring", stiffness: 380, damping: 31 }`
- **Slow Spatial** (view transitions, Focus Anchor expansion): `{ type: "spring", stiffness: 200, damping: 23 }`
- **Fast Effects** (press tint, opacity, zero overshoot): `{ type: "spring", stiffness: 3800, damping: 123 }`
- **Default Effects** (Night Owl theme transition, tray scrim): `{ type: "spring", stiffness: 1600, damping: 80 }`
- Respect `prefers-reduced-motion` globally via `<MotionConfig reducedMotion="user">`.

## 6. Mandatory Component States
Every screen and card stack MUST implement clean, styled states for:
1. **Default** (domain-realistic content)
2. **Loading** (warm tonal shimmer skeletons — never spinners blocking the whole screen)
3. **Empty** (calm 1-line invitation + direct action button)
4. **Error** (soft clay banner with inline retry — never raw stack traces)
5. **Focus-Visible** (`2px solid var(--accent-terracotta)` with `2px` offset for keyboard navigation)

## 7. Anti-AI-Slop Do / Don't Rules
- **DO:** Use real everyday Indian/global tasks (`Renew car insurance`, `5 kg Atta`, `Clean AC filter`), generous breathing room, `tabular-nums`, and crisp tactile press morphs (`scale: 0.96`).
- **DON'T:** Use purple/cyan gradients, neon dark-mode borders, heavy glassmorphism blur stacks, icon-only mystery navigation, red "47 OVERDUE!" badges, or cramped card-inside-card nesting.

## 8. Starter `src/styles/tokens.css`
```css
:root,
[data-theme="daylight"] {
  --surface-canvas: #f8f4ee;
  --surface-container-low: #f2ece3;
  --surface-container: #ebe3d8;
  --surface-container-high: #fffdf9;
  --surface-card: #ffffff;
  --text-primary: #241e1a;
  --text-secondary: #695e55;
  --border-subtle: rgba(36, 30, 26, 0.08);
  --accent-terracotta: #c85a32;
  --accent-terracotta-soft: #f6e2d8;
  --accent-on-primary: #fffdf9;
  --status-sage: #3f7d58;
  --status-sage-soft: #e3f0e7;
  --status-amber: #b86b11;
  --status-amber-soft: #faecd8;
  --status-clay: #b64234;
  --shadow-dock: 0 10px 28px -8px rgba(36, 30, 26, 0.14), 0 2px 6px rgba(36, 30, 26, 0.06);
  --radius-outer: 24px;
  --radius-inner: 6px;
  --radius-pill: 9999px;
}

[data-theme="night-owl"] {
  --surface-canvas: #171412;
  --surface-container-low: #1f1b18;
  --surface-container: #27221e;
  --surface-container-high: #302a25;
  --surface-card: #231f1b;
  --text-primary: #f4ece4;
  --text-secondary: #b5a89c;
  --border-subtle: rgba(244, 236, 228, 0.1);
  --accent-terracotta: #e37a54;
  --accent-terracotta-soft: rgba(227, 122, 84, 0.22);
  --accent-on-primary: #1c1512;
  --status-sage: #74b48c;
  --status-sage-soft: rgba(116, 180, 140, 0.18);
  --status-amber: #e6a14a;
  --status-amber-soft: rgba(230, 161, 74, 0.2);
  --status-clay: #e57368;
  --shadow-dock: 0 14px 32px -6px rgba(0, 0, 0, 0.55), 0 2px 8px rgba(0, 0, 0, 0.35);
}

