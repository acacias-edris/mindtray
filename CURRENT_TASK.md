# CURRENT_TASK.md — Milestone 4 Visual QA Polish (Loop 1)

## Execution Metadata
- **Platform:** Google Antigravity Desktop App
- **Model & Effort Tier:** `Gemini Helium` (`/effort Medium`)
- **Execution Mode:** `/goal`
- **Locked Contracts (READ-ONLY):** `src/types/*`, `src/lib/motion.ts`

## P0 Fixes
- [x] **P0-1 (`src/components/lists/SharedRoomScreen.tsx`, `src/components/ui/FloatingNavDock.tsx`):** Add `pb-[calc(128px+env(safe-area-inset-bottom))]` to the scroll wrapper; collapse the mobile `END-TO-END PRIVACY` block into a compact 1-row disclosure bar (`E2EE · 0 queued · 0s drift ▾`) so `FloatingNavDock` never overlaps resting copy or telemetry; confirm `FloatingNavDock` scrim uses `h-24 bg-[linear-gradient(to_top,var(--surface-canvas)_40%,transparent)]`.
- [x] **P0-2 (`src/components/lists/SharedRoomScreen.tsx`):** Make `Keep Screen Awake` clearly reflect Wake Lock state (`aria-pressed`, `--status-sage-soft` + `--status-sage-text` + `"Screen Awake · On"` when active, neutral when off, explicit unsupported label when unavailable). Make the item state trigger (`Open → Claimed → Done`) unmistakably interactive (`min-h-[44px] px-3.5 rounded-full`) with distinct semantic fills (`Open`: neutral + `"Claim"`, `Claimed`: `--status-amber-soft`/`--status-amber-text`, `Done`: `--status-sage-soft`/`--status-sage-text`) and distinct `aria-label`s from the Done checkbox.
- [x] **P0-3 (`src/components/lists/SharedRoomScreen.tsx`):** Enforce `>= 44px × 44px` tap targets on `Adding as You` (`min-h-[44px] px-3 rounded-full`), Edit and Delete row buttons (`w-11 h-11 shrink-0 grid place-items-center rounded-full`), `Recently Cleared`, `+ Switch / Join`, and the `Open/Claimed/Done` chip.
- [x] **P0-4 (`src/styles/tokens.css`, `src/components/lists/SharedRoomScreen.tsx`):** Add `--status-sage-text: #275A3C` (Daylight) and `--status-sage-text: #95D4AD` (Night Owl) in `tokens.css` and apply it to `E2EE Live` and all `Done` badges over `--status-sage-soft` to pass 4.5:1 WCAG AA.
- [x] **P0-5 (`src/mocks/demoSeed.ts`, `src/components/lists/SharedRoomScreen.tsx`):** Seed 3 realistic household grocery items covering `Open`, `Claimed`, and `Done` states (for `GroupedCard` `24px`/`6px`/`3px` stacking) plus 1 `Wish Board` item so Loop 2 screenshots verify grouped corners, states, `MemberClaimModal`, and QR Share sheet.

## P1 Fixes
- [x] **P1-1 (`src/components/lists/SharedRoomScreen.tsx`):** Remove Night Owl perimeter `border` outlines on inputs, segmented track, `Keep Screen Awake`, and status pills; use pure M3 tonal surface elevation (`--surface-card` -> `--surface-container-low` inputs -> `--surface-container` chips) with `focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]`.
- [x] **P1-2 (`src/components/lists/SharedRoomScreen.tsx`):** Replace the `Sparkles` icon on `Wish Board` with `Gift` or `Heart` from `lucide-react`; shorten the hero subtitle to 1 concise line and eliminate duplicate `#` fragment prose on mobile.
- [x] **P1-3 (`src/components/lists/SharedRoomScreen.tsx`):** Fix the orphaned `+ Switch / Join` wrap on `1440×900` and unify secondary toolbar triggers (`Recently Cleared`, `Switch / Join`) with consistent tonal pill styling so desktop sits cleanly on 1 row.
- [x] **P1-4 (`src/components/lists/SharedRoomScreen.tsx`):** Apply `tabular-nums` to all numeric badges/telemetry (`Groceries`, `Wish Board`, `Recently Cleared`, `Queued mutations`, `Clock calibration`) and add a `12px` uppercase `ROOM STATUS` section label above the desktop right-rail card.

## Definition of Done
- [x] `npm run typecheck && npm run lint && npm test && npm run build` exits 0
- [ ] Re-capture `m4-desktop-lists.png`, `m4-mobile-lists.png`, `m4-mobile-lists-nightowl.png`, and `m4-mobile-qr-claim.png` (showing 3 stacked items + open QR Share / Member Claim sheet)

Both files reviewed line-by-line against the specific threats you named. One earlier finding needs to be **retracted** now that I can see the validation code, and SSRF analysis surfaces one real P0. Here's the update to `CURRENT_TASK.md` — treat this as replacing the "BLOCKED" section from the last pass; everything else from before still stands.```markdown
## RETRACTED — P1-2 ("AAD delimiter collision") does not hold up

`roomProtocol.ts`'s `validateIncomingPatch` confirms `kind` and `field_name` are checked against closed `Set`s of exactly 2/4 literal values (colon-free), and `field_hlc` is checked against the full-match `HLC_WIRE_PATTERN`. `entry_id` is the only field without a charset check (just a 1–128 length bound). I originally flagged this as a possible delimiter-collision in the joined AAD string — but both sides of the protocol build the AAD from **already-separated structured fields** (`buildFieldAadString({ roomId, entryId, kind, fieldName, fieldHlc })`), never by concatenating then re-splitting on `:`. Since a genuinely-encrypted ciphertext can only ever have been produced with `kind`/`fieldName`/`fieldHlc` drawn from their real closed/format-locked sets, there's no pair of distinct tuples that collide to the same AAD bytes without entry_id alone compensating for two fields at once — which one free-text field can't do. There's no live exploit here. Downgrading to a hardening note:

**P2-5 — `entry_id` has no charset restriction (hardening only, not exploitable today)**
`workers/src/roomProtocol.ts`, `validateIncomingPatch()`: accepts any string 1–128 chars. It's used only as a parameterized SQL value (`?` placeholders throughout `HouseholdRoomDO.ts` — confirmed no injection) and as an opaque AAD component, never re-parsed. No exploit found, but add `/^[A-Za-z0-9_-]{1,128}$/` anyway as defense-in-depth against any future code path that might concatenate/re-split it.

**Confirmed clean (item 2, fully closed):**
- `compareFixedHlc` (server) and `compareHlc` (client) are byte-identical lexicographic logic — no cross-side merge-order divergence.
- `validateFutureClock`: strict `>` against `serverNowMs + 60_000`, parses via the same `HLC_WIRE_PATTERN` the client uses to format — no 60s bypass.
- `shouldSendFullSnapshot`: at the exact `lastSeq === gcHorizonSeq` boundary it takes the "delta" path, but delta reads come from live `room_entries` (always current per-field state), never the pruned `room_delta_log` — so the boundary choice can't cause tombstone resurrection. No bug.
- `computePinLockoutDurationMs` + `evaluatePinAttempt`: 5 free attempts, then 30s/60s/120s/… capped at 15min, correctly does *not* re-increment while already locked. Logic itself is sound — the only real defect is the **concurrency race in `HouseholdRoomDO.handleAuth` (P0-1, already reported)** that lets this correct sequential logic be bypassed by parallel connections. No new finding needed here beyond P0-1.

---

## P0-2 — `/api/ics-proxy` validates the hostname string, never the IP it actually connects to (DNS-rebinding-class SSRF gap)
**File:** `workers/src/icsProxy.ts`, `validateIcsProxyUrl()` + `isBlockedIp()`

`isBlockedIp(host)` only fires its IPv4/IPv6 blocklist logic when `parseIpv4Octets`/`expandIpv6Hextets` successfully parse `host` **as a literal IP address**. For the overwhelming normal case — a real hostname like `calendar.attacker.com` — neither function recognizes it as an IP, `isBlockedIp` returns `false`, and the only hostname-level checks that run are the static `BLOCKED_HOSTNAMES` set and the `.local`/`.internal`/`.arpa`/`.localhost` suffix checks. **Nothing here resolves DNS and checks the resulting address.** The subsequent `fetchImpl(currentUrl.toString(), { redirect: "manual", ... })` call lets the runtime's own DNS resolution decide the real destination at a separate point in time from validation — the textbook precondition for DNS rebinding. An attacker who controls DNS for any plain-looking domain can point it at `169.254.169.254`, `127.0.0.1`, or another internal/sensitive address, and `validateIcsProxyUrl` will approve the request because it never looked at an IP at all. The same gap applies to the (otherwise correctly re-validated) redirect-following loop: `Location:` headers are re-checked with the identical string-only `validateIcsProxyUrl`, so a redirect to another attacker-controlled hostname has the same blind spot — only a redirect to a **raw IP literal** like `https://127.0.0.1/x.ics` is actually caught.

Everything else in this file *is* solid and I'm not going to pad the list with false praise, just state it: IPv4 decimal/hex/octal/shorthand parsing, the `::ffff:`-mapped-IPv4 and other IPv6 special-range checks, `redirect: "manual"` instead of auto-follow, the streaming byte-cap (`TransformStream` that actually aborts past `MAX_ICS_BYTES`, not just trusting `Content-Length`), and the hardcoded zero-logging — all correctly implemented and verified against the specific bypasses you asked about. The one gap that matters is the missing resolve-then-validate step, and it's the one that defeats the stated invariant for ordinary hostnames.

**Fix:** resolve the hostname to its actual address(es) before connecting and validate every one of them with `isBlockedIp` — e.g., a DoH lookup (`https://cloudflare-dns.com/dns-query?name=...&type=A` and `type=AAAA`) done inside `validateIcsProxyUrl` (or a new `resolveAndValidate` step called right before each `fetchImpl`), rejecting if any resolved address is blocked. To fully close the TOCTOU window between that check and the actual `fetch()`, connect directly to the validated IP with the `Host` header set to the original hostname rather than letting `fetchImpl` re-resolve the hostname itself; if the Workers runtime doesn't give you that control, at minimum re-run the resolve+check immediately before each hop (including each redirect hop) to shrink the window, and say explicitly in the code comment that full DNS-rebinding closure depends on Cloudflare's own edge network boundaries, not just this function.

---

## P1-5 — The SSRF-prone endpoint has no caller authentication and wide-open CORS
**File:** `workers/src/index.ts` (route dispatch, confirmed earlier) + `workers/src/icsProxy.ts`, `ICS_CORS_HEADERS`

`/api/ics-proxy` is dispatched before any room/WebSocket auth check, and `ICS_CORS_HEADERS` sets `"Access-Control-Allow-Origin": "*"`. Combined with P0-2, this isn't just a household member's risk — it's an anonymous-internet-reachable fetch-as-a-service with no rate limit, usable as an open relay/scanner against arbitrary HTTPS hosts (bounded only by the IP blocklist) and billed entirely to this Worker's account.

**Fix:** require some minimal caller context (bind to a known room's `authToken`, or at least a per-IP token-bucket via a Durable Object/KV) and scope CORS to the app's real origin instead of `*`.

---

## P2-3 — Redirect chain has no overall time budget
**File:** `workers/src/icsProxy.ts`, `handleIcsProxyRequest()` — `AbortSignal.timeout(ICS_FETCH_TIMEOUT_MS)` is constructed fresh inside each loop iteration. With `MAX_ICS_REDIRECTS = 3`, a worst-case chain of 4 slow upstream hosts can consume ~40s of Worker wall-time per request instead of a flat 10s budget. Fix: share one deadline (single `AbortController`, or a remaining-time calculation per hop) across the whole loop.

## P2-4 — Missing `Content-Type` silently skips the iCalendar MIME check
**File:** `workers/src/icsProxy.ts` — `if (contentType && !contentType.includes(...))` short-circuits to "allowed" when the upstream sends no `Content-Type` at all. Low impact (the outbound `Response` hardcodes `text/calendar` regardless of what upstream sent, so no content-sniffing risk reaches the end client), but it means the "must look like an .ics feed" invariant doesn't actually apply to such upstreams. Fix: treat an absent header as failing the check, not passing it.
```

Items 2, 3, and 4 are now fully closed out against real code. Net standing P0/P1 list after this pass: **P0-1** (PIN lockout race, `HouseholdRoomDO.ts`), **P0-2** (DNS-rebinding SSRF gap, `icsProxy.ts`), **P1-1** (clock-skew batch drop), **P1-3** (silent AAD-failure masking), **P1-4** (unbounded patch batch), **P1-5** (unauthenticated open proxy + wildcard CORS) — plus the P2s for hygiene.
