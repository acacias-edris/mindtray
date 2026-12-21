/**
 * Client-side Zero-Login E2EE Room Crypto Engine.
 *
 * Security Invariants:
 * 1. Pure Seed HKDF (No PIN in Salt): `encKey` (AES-256-GCM) and `authToken`
 *    (opaque server verifier) are derived strictly from `#<base64url_128bit_seed>`
 *    via WebCrypto HKDF-SHA256. The 4-digit PIN is NEVER mixed into HKDF salt.
 * 2. `#roomKey` / seed NEVER crosses HTTP or WebSockets.
 * 3. Kind-Bound AAD: Every encrypted mutable field (`enc_title`, `enc_meta`,
 *    `enc_state`, `enc_deleted`) uses a unique 96-bit random IV and exact AAD:
 *    `${roomId}:${entryId}:${kind}:${fieldName}:${fieldHlc}`.
 */

export type RoomEntryKind = "check_item" | "wish_request";

export type RoomFieldName =
  | "enc_title"
  | "enc_meta"
  | "enc_state"
  | "enc_deleted";

export type RoomItemState = "open" | "claimed" | "done";

export interface RoomTitlePayload {
  title: string;
}

export interface RoomMetaPayload {
  qty_note?: string;
  link_url?: string;
  added_by_id: string;
  added_by_name: string;
  added_by_color: string;
}

export interface RoomStatePayload {
  state: RoomItemState;
  claimed_by_id?: string;
  claimed_by_name?: string;
  claimed_by_color?: string;
  updated_at_ms: number;
}

export interface RoomDeletedPayload {
  deleted: boolean;
  deleted_by_id?: string;
  deleted_by_name?: string;
  deleted_at_ms?: number;
}

export interface DerivedRoomKeys {
  encKey: CryptoKey;
  authToken: string;
  authTokenHash: string;
}

export interface RoomFieldAadParams {
  roomId: string;
  entryId: string;
  kind: RoomEntryKind;
  fieldName: RoomFieldName;
  fieldHlc: string;
}

export interface EncryptedFieldEnvelope {
  ciphertext: string;
  iv: string;
  fieldHlc: string;
}

export interface ParsedRoomLink {
  roomId: string;
  seed: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// Fixed domain-separation salt & info labels.
// INVARIANT: Never mix any user PIN into HKDF salt or info.
const HKDF_SALT = textEncoder.encode("mindtray:room:hkdf:v1");
const HKDF_INFO_ENC_KEY = textEncoder.encode("mindtray:room:aes256gcm-key:v1");
const HKDF_INFO_AUTH_TOKEN = textEncoder.encode("mindtray:room:auth-token:v1");

const IV_BYTE_LENGTH = 12; // 96-bit GCM nonce
const SEED_BYTE_LENGTH = 16; // 128-bit room seed
const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{8,64}$/;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;

function getCrypto(): Crypto {
  if (typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) {
    throw new Error("WebCrypto API is unavailable in this environment.");
  }
  return globalThis.crypto;
}

function toArrayBufferBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  copy.set(bytes);
  return copy;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  if (!input || input.length % 4 === 1 || !BASE64URL_PATTERN.test(input)) {
    throw new Error("Invalid base64url encoding.");
  }
  const padded = input + "=".repeat((4 - (input.length % 4)) % 4);
  const base64 = padded.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export async function sha256Hex(value: string): Promise<string> {
  const crypto = getCrypto();
  const digest = await crypto.subtle.digest(
    "SHA-256",
    toArrayBufferBytes(textEncoder.encode(value)),
  );
  return bytesToHex(new Uint8Array(digest));
}

/**
 * Generates a 128-bit random room seed encoded as base64url (22 chars).
 * Lives strictly in the URL `#fragment` and local client storage.
 */
export function generateRoomSeed(): string {
  const seed = new Uint8Array(new ArrayBuffer(SEED_BYTE_LENGTH));
  getCrypto().getRandomValues(seed);
  return bytesToBase64Url(seed);
}

/**
 * Generates an opaque URL-safe room ID (16 random bytes => 22 base64url chars).
 */
export function generateRoomId(): string {
  const bytes = new Uint8Array(new ArrayBuffer(16));
  getCrypto().getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

/**
 * Generates an admin token for rotating server-side PIN / room gates
 * without re-encrypting any E2EE rows.
 */
export function generateAdminToken(): string {
  const bytes = new Uint8Array(new ArrayBuffer(24));
  getCrypto().getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

/**
 * Derives `encKey` (AES-256-GCM) and `authToken` (opaque verifier) purely from
 * the 128-bit base64url seed via WebCrypto HKDF-SHA256.
 * Never accepts or mixes a PIN.
 */
export async function deriveRoomKeys(
  seedBase64Url: string,
): Promise<DerivedRoomKeys> {
  const normalizedSeed = seedBase64Url.startsWith("#")
    ? seedBase64Url.slice(1)
    : seedBase64Url;
  const seedBytes = base64UrlToBytes(normalizedSeed);
  if (seedBytes.byteLength < SEED_BYTE_LENGTH) {
    throw new Error("Room seed must be at least 128 bits (16 bytes).");
  }

  const crypto = getCrypto();
  const ikm = await crypto.subtle.importKey(
    "raw",
    seedBytes,
    "HKDF",
    false,
    ["deriveKey", "deriveBits"],
  );

  const encKey = await crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBufferBytes(HKDF_SALT),
      info: toArrayBufferBytes(HKDF_INFO_ENC_KEY),
    },
    ikm,
    {
      name: "AES-GCM",
      length: 256,
    },
    false,
    ["encrypt", "decrypt"],
  );

  const authTokenBits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: toArrayBufferBytes(HKDF_SALT),
      info: toArrayBufferBytes(HKDF_INFO_AUTH_TOKEN),
    },
    ikm,
    256,
  );

  const authToken = bytesToBase64Url(new Uint8Array(authTokenBits));
  const authTokenHash = await sha256Hex(authToken);

  return {
    encKey,
    authToken,
    authTokenHash,
  };
}

/**
 * Builds the exact kind-bound AAD string:
 * `${roomId}:${entryId}:${kind}:${fieldName}:${fieldHlc}`
 */
export function buildFieldAadString(params: RoomFieldAadParams): string {
  return `${params.roomId}:${params.entryId}:${params.kind}:${params.fieldName}:${params.fieldHlc}`;
}

export function buildFieldAadBytes(
  params: RoomFieldAadParams,
): Uint8Array<ArrayBuffer> {
  return toArrayBufferBytes(textEncoder.encode(buildFieldAadString(params)));
}

/**
 * Encrypts a single mutable field independently with a unique 96-bit random IV
 * and kind-bound AAD.
 */
export async function encryptRoomField(
  encKey: CryptoKey,
  aadParams: RoomFieldAadParams,
  plaintext: string,
): Promise<EncryptedFieldEnvelope> {
  const crypto = getCrypto();
  const iv = new Uint8Array(new ArrayBuffer(IV_BYTE_LENGTH));
  crypto.getRandomValues(iv);

  const ciphertextBuf = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: buildFieldAadBytes(aadParams),
      tagLength: 128,
    },
    encKey,
    toArrayBufferBytes(textEncoder.encode(plaintext)),
  );

  return {
    ciphertext: bytesToBase64Url(new Uint8Array(ciphertextBuf)),
    iv: bytesToBase64Url(iv),
    fieldHlc: aadParams.fieldHlc,
  };
}

/**
 * Decrypts a single field verifying its exact kind-bound AAD.
 * Throws if ciphertext, IV, key, roomId, entryId, kind, fieldName, or fieldHlc
 * do not match exactly.
 */
export async function decryptRoomField(
  encKey: CryptoKey,
  aadParams: RoomFieldAadParams,
  envelope: Pick<EncryptedFieldEnvelope, "ciphertext" | "iv">,
): Promise<string> {
  const crypto = getCrypto();
  const iv = base64UrlToBytes(envelope.iv);
  if (iv.byteLength !== IV_BYTE_LENGTH) {
    throw new Error("Invalid GCM IV length; expected 96 bits (12 bytes).");
  }
  const ciphertextBytes = base64UrlToBytes(envelope.ciphertext);

  const plaintextBuf = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: buildFieldAadBytes(aadParams),
      tagLength: 128,
    },
    encKey,
    ciphertextBytes,
  );

  return textDecoder.decode(plaintextBuf);
}

export async function encryptRoomJsonField<T>(
  encKey: CryptoKey,
  aadParams: RoomFieldAadParams,
  payload: T,
): Promise<EncryptedFieldEnvelope> {
  return encryptRoomField(encKey, aadParams, JSON.stringify(payload));
}

export async function decryptRoomJsonField<T>(
  encKey: CryptoKey,
  aadParams: RoomFieldAadParams,
  envelope: Pick<EncryptedFieldEnvelope, "ciphertext" | "iv">,
): Promise<T> {
  const json = await decryptRoomField(encKey, aadParams, envelope);
  return JSON.parse(json) as T;
}

/**
 * Builds the zero-login share URL keeping the seed strictly in the `#fragment`.
 * Format: `${origin}/r/${roomId}#${seed}`
 */
export function buildRoomShareUrl(
  origin: string,
  roomId: string,
  seed: string,
): string {
  if (!ROOM_ID_PATTERN.test(roomId)) {
    throw new Error("Invalid room ID format.");
  }
  const cleanSeed = seed.startsWith("#") ? seed.slice(1) : seed;
  if (!BASE64URL_PATTERN.test(cleanSeed)) {
    throw new Error("Invalid room seed format.");
  }
  const normalizedOrigin = origin.replace(/\/+$/g, "");
  return `${normalizedOrigin}/r/${encodeURIComponent(roomId)}#${cleanSeed}`;
}

/**
 * Parses `/r/:roomId#<seed>` from pathname + hash or a full pasted URL.
 * Rejects query-string seeds/tokens — only `#fragment` is accepted.
 */
export function parseRoomLocation(
  pathname: string,
  hash: string,
): ParsedRoomLink | null {
  const match = /^\/r\/([^/?#]+)\/?$/.exec(pathname.trim());
  if (!match) return null;

  let roomId: string;
  try {
    roomId = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  if (!ROOM_ID_PATTERN.test(roomId)) return null;

  const seed = hash.startsWith("#") ? hash.slice(1).trim() : hash.trim();
  if (!seed || !BASE64URL_PATTERN.test(seed)) return null;

  try {
    const bytes = base64UrlToBytes(seed);
    if (bytes.byteLength < SEED_BYTE_LENGTH) return null;
  } catch {
    return null;
  }

  return { roomId, seed };
}

export function parseRoomShareUrl(rawUrl: string): ParsedRoomLink | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith("/r/")) {
    const hashIdx = trimmed.indexOf("#");
    if (hashIdx === -1) return null;
    const pathPart = trimmed.slice(0, hashIdx).split("?")[0];
    const hashPart = trimmed.slice(hashIdx);
    return parseRoomLocation(pathPart, hashPart);
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return parseRoomLocation(url.pathname, url.hash);
  } catch {
    return null;
  }
}

/**
 * Validates external Wish Board URLs strictly (https/http only, no javascript:/data:).
 */
export function sanitizeExternalLink(rawUrl: string | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
