/**
 * Pure, runtime-agnostic protocol, auth, PIN lockout, clock-skew, and LWW
 * helpers shared by `HouseholdRoomDO` (Cloudflare Workers) and Vitest tests.
 *
 * Security Invariants enforced here:
 * - No query-string auth parameters ever accepted.
 * - Optional 4-digit PIN gate with 5-try exponential lockout before releasing
 *   any ciphertext.
 * - `admin_token_hash` gate for rotating PINs without re-encrypting rows.
 * - Future clock rejection when `client_wall_ms > serverNowMs + 60_000`.
 * - Fixed-width HLC per-field comparison & `gc_horizon_seq` snapshot fallback.
 */

export const HLC_WIRE_PATTERN = /^(\d{13}):([0-9a-f]{4}):([0-9a-z]{8})$/;
export const ROOM_ID_WIRE_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
export const ENTRY_ID_WIRE_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
export const PIN_PATTERN = /^\d{4}$/;

export const MAX_FUTURE_CLOCK_SKEW_MS = 60_000;
export const MAX_PATCH_BATCH_SIZE = 100;
export const PIN_MAX_FREE_ATTEMPTS = 5;
export const PIN_BASE_LOCKOUT_MS = 30_000;
export const PIN_MAX_LOCKOUT_MS = 15 * 60_000;
export const DELTA_LOG_RETENTION = 500;

export const ALLOWED_KINDS = new Set(["check_item", "wish_request"] as const);
export const ALLOWED_FIELDS = new Set([
  "enc_title",
  "enc_meta",
  "enc_state",
  "enc_deleted",
] as const);

export type WireKind = "check_item" | "wish_request";
export type WireFieldName =
  | "enc_title"
  | "enc_meta"
  | "enc_state"
  | "enc_deleted";

export interface IncomingPatch {
  entry_id: string;
  kind: WireKind;
  field_name: WireFieldName;
  ciphertext: string;
  iv: string;
  field_hlc: string;
}

export interface RoomEntryRow {
  entry_id: string;
  kind: WireKind;
  enc_title: string | null;
  enc_title_iv: string | null;
  enc_title_hlc: string | null;
  enc_meta: string | null;
  enc_meta_iv: string | null;
  enc_meta_hlc: string | null;
  enc_state: string | null;
  enc_state_iv: string | null;
  enc_state_hlc: string | null;
  enc_deleted: string | null;
  enc_deleted_iv: string | null;
  enc_deleted_hlc: string | null;
  seq: number;
  updated_at_ms: number;
}

export interface RoomMetaState {
  auth_token_hash: string;
  admin_token_hash: string | null;
  pin_hash: string | null;
  pin_salt: string | null;
  pin_failed_attempts: number;
  pin_locked_until_ms: number;
  current_seq: number;
  gc_horizon_seq: number;
  created_at_ms: number;
}

const FORBIDDEN_QUERY_AUTH_PARAMS = new Set([
  "auth",
  "authtoken",
  "auth_token",
  "token",
  "pin",
  "key",
  "seed",
  "roomkey",
  "room_key",
  "admintoken",
  "admin_token",
]);

export function hasQueryAuthLeak(url: URL): boolean {
  for (const key of url.searchParams.keys()) {
    if (FORBIDDEN_QUERY_AUTH_PARAMS.has(key.toLowerCase())) {
      return true;
    }
  }
  return false;
}

export function timingSafeEqualStrings(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function sha256HexServer(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const arr = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < arr.byteLength; i += 1) {
    hex += arr[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function generatePinSalt(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let hex = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export async function hashRoomPin(pin: string, salt: string): Promise<string> {
  return sha256HexServer(`mindtray:pin:v1:${salt}:${pin}`);
}

export function extractWallMsFromHlc(hlc: string): number | null {
  const match = HLC_WIRE_PATTERN.exec(hlc);
  if (!match) return null;
  return Number(match[1]);
}

export function compareFixedHlc(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export interface ClockValidationResult {
  ok: boolean;
  clientWallMs?: number;
  serverNowMs: number;
}

export function validateFutureClock(
  fieldHlc: string,
  serverNowMs: number,
  maxSkewMs: number = MAX_FUTURE_CLOCK_SKEW_MS,
): ClockValidationResult {
  const wallMs = extractWallMsFromHlc(fieldHlc);
  if (wallMs === null) {
    return { ok: false, serverNowMs };
  }
  if (wallMs > serverNowMs + maxSkewMs) {
    return { ok: false, clientWallMs: wallMs, serverNowMs };
  }
  return { ok: true, clientWallMs: wallMs, serverNowMs };
}

export function computePinLockoutDurationMs(failedAttempts: number): number {
  if (failedAttempts < PIN_MAX_FREE_ATTEMPTS) return 0;
  const exponent = failedAttempts - PIN_MAX_FREE_ATTEMPTS;
  return Math.min(PIN_BASE_LOCKOUT_MS * 2 ** exponent, PIN_MAX_LOCKOUT_MS);
}

export interface PinVerificationOutcome {
  ok: boolean;
  code?: "PIN_REQUIRED" | "PIN_INVALID" | "PIN_LOCKED";
  failedAttempts: number;
  lockedUntilMs: number;
  retryAfterMs: number;
}

export async function evaluatePinAttempt(params: {
  meta: Pick<
    RoomMetaState,
    "pin_hash" | "pin_salt" | "pin_failed_attempts" | "pin_locked_until_ms"
  >;
  candidatePin: string | undefined;
  nowMs: number;
}): Promise<PinVerificationOutcome> {
  const { meta, candidatePin, nowMs } = params;

  if (!meta.pin_hash || !meta.pin_salt) {
    return {
      ok: true,
      failedAttempts: 0,
      lockedUntilMs: 0,
      retryAfterMs: 0,
    };
  }

  // Enforce active exponential lockout before checking candidate PIN.
  if (meta.pin_locked_until_ms > nowMs) {
    return {
      ok: false,
      code: "PIN_LOCKED",
      failedAttempts: meta.pin_failed_attempts,
      lockedUntilMs: meta.pin_locked_until_ms,
      retryAfterMs: meta.pin_locked_until_ms - nowMs,
    };
  }

  if (typeof candidatePin !== "string" || !PIN_PATTERN.test(candidatePin)) {
    const nextFailed = meta.pin_failed_attempts + 1;
    const lockDuration = computePinLockoutDurationMs(nextFailed);
    const lockedUntilMs = lockDuration > 0 ? nowMs + lockDuration : 0;
    return {
      ok: false,
      code: lockDuration > 0 ? "PIN_LOCKED" : "PIN_REQUIRED",
      failedAttempts: nextFailed,
      lockedUntilMs,
      retryAfterMs: lockDuration,
    };
  }

  const candidateHash = await hashRoomPin(candidatePin, meta.pin_salt);
  if (timingSafeEqualStrings(candidateHash, meta.pin_hash)) {
    return {
      ok: true,
      failedAttempts: 0,
      lockedUntilMs: 0,
      retryAfterMs: 0,
    };
  }

  const nextFailed = meta.pin_failed_attempts + 1;
  const lockDuration = computePinLockoutDurationMs(nextFailed);
  const lockedUntilMs = lockDuration > 0 ? nowMs + lockDuration : 0;

  return {
    ok: false,
    code: lockDuration > 0 ? "PIN_LOCKED" : "PIN_INVALID",
    failedAttempts: nextFailed,
    lockedUntilMs,
    retryAfterMs: lockDuration,
  };
}

export function shouldSendFullSnapshot(
  lastSeq: number | undefined,
  gcHorizonSeq: number,
): boolean {
  if (typeof lastSeq !== "number" || !Number.isFinite(lastSeq) || lastSeq < 0) {
    return true;
  }
  return lastSeq < gcHorizonSeq;
}

export function validateIncomingPatch(raw: unknown): IncomingPatch | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;

  const entryId = obj.entry_id;
  const kind = obj.kind;
  const fieldName = obj.field_name;
  const ciphertext = obj.ciphertext;
  const iv = obj.iv;
  const fieldHlc = obj.field_hlc;

  if (
    typeof entryId !== "string" ||
    !ENTRY_ID_WIRE_PATTERN.test(entryId)
  ) {
    return null;
  }
  if (typeof kind !== "string" || !ALLOWED_KINDS.has(kind as WireKind)) {
    return null;
  }
  if (
    typeof fieldName !== "string" ||
    !ALLOWED_FIELDS.has(fieldName as WireFieldName)
  ) {
    return null;
  }
  if (
    typeof ciphertext !== "string" ||
    ciphertext.length < 16 ||
    ciphertext.length > 32_768
  ) {
    return null;
  }
  if (typeof iv !== "string" || iv.length < 12 || iv.length > 32) {
    return null;
  }
  if (typeof fieldHlc !== "string" || !HLC_WIRE_PATTERN.test(fieldHlc)) {
    return null;
  }

  return {
    entry_id: entryId,
    kind: kind as WireKind,
    field_name: fieldName as WireFieldName,
    ciphertext,
    iv,
    field_hlc: fieldHlc,
  };
}
