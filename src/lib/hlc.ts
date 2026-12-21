/**
 * Fixed-width zero-padded Hybrid Logical Clock (HLC), bidirectional server
 * clock calibration, per-field LWW merge helper, and offline IndexedDB mutation
 * queue with transparent `CLOCK_SKEW_ERROR` re-stamping + re-encryption retry.
 *
 * Canonical string format:
 * `<13_digit_wall_ms>:<4_hex_counter>:<8_char_node_id>`
 * Example: `1766328000000:0000:a1b2c3d4`
 */

import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { HlcTimestamp } from "../types/sync";
import {
  encryptRoomField,
  type EncryptedFieldEnvelope,
  type RoomEntryKind,
  type RoomFieldName,
} from "./cryptoRoom";

export const HLC_FORMAT_PATTERN = /^(\d{13}):([0-9a-f]{4}):([0-9a-z]{8})$/;
export const MAX_FUTURE_SKEW_MS = 60_000;
export const MAX_CLOCK_SKEW_RETRIES = 3;

export interface ParsedHlc {
  wallMs: number;
  counter: number;
  nodeId: string;
}

export interface RoomPatchWire {
  entry_id: string;
  kind: RoomEntryKind;
  field_name: RoomFieldName;
  ciphertext: string;
  iv: string;
  field_hlc: string;
}

export interface RoomEncryptedEntry {
  entry_id: string;
  kind: RoomEntryKind;
  enc_title?: string | null;
  enc_title_iv?: string | null;
  enc_title_hlc?: string | null;
  enc_meta?: string | null;
  enc_meta_iv?: string | null;
  enc_meta_hlc?: string | null;
  enc_state?: string | null;
  enc_state_iv?: string | null;
  enc_state_hlc?: string | null;
  enc_deleted?: string | null;
  enc_deleted_iv?: string | null;
  enc_deleted_hlc?: string | null;
  seq?: number;
  updated_at_ms?: number;
}

export interface QueuedMutation {
  id: string;
  roomId: string;
  entryId: string;
  kind: RoomEntryKind;
  fieldName: RoomFieldName;
  plaintext: string;
  fieldHlc: string;
  retryCount: number;
  createdAt: number;
}

export interface SavedRoomRecord {
  roomId: string;
  name: string;
  seed: string;
  adminToken?: string;
  hasPin: boolean;
  lastSeq: number;
  gcHorizonSeq: number;
  createdAt: number;
  joinedAt: number;
}

export interface LocalMemberProfile {
  id: string;
  displayName: string;
  avatarColorToken: AvatarColorToken;
  updatedAt: number;
}

export type AvatarColorToken =
  | "terracotta"
  | "sage"
  | "amber"
  | "clay"
  | "espresso";

export function normalizeNodeId(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^0-9a-z]/g, "");
  if (cleaned.length >= 8) return cleaned.slice(0, 8);
  return cleaned.padStart(8, "0");
}

export function generateNodeId(): string {
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    const bytes = new Uint8Array(4);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, "0");
}

export function formatHlc(wallMs: number, counter: number, nodeId: string): string {
  const safeWall = Math.max(0, Math.min(9_999_999_999_999, Math.floor(wallMs)));
  const safeCounter = Math.max(0, Math.min(0xffff, Math.floor(counter)));
  const wallStr = String(safeWall).padStart(13, "0");
  const counterStr = safeCounter.toString(16).padStart(4, "0");
  const nodeStr = normalizeNodeId(nodeId);
  return `${wallStr}:${counterStr}:${nodeStr}`;
}

export function isValidHlc(hlc: string): boolean {
  return HLC_FORMAT_PATTERN.test(hlc);
}

export function parseHlc(hlc: string): ParsedHlc {
  const match = HLC_FORMAT_PATTERN.exec(hlc);
  if (!match) {
    throw new Error(`Invalid fixed-width HLC format: "${hlc}"`);
  }
  return {
    wallMs: Number(match[1]),
    counter: parseInt(match[2], 16),
    nodeId: match[3],
  };
}

/**
 * Total-order lexicographical comparison for fixed-width zero-padded HLCs.
 */
export function compareHlc(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function toSyncHlcTimestamp(hlc: string): HlcTimestamp {
  const parsed = parseHlc(hlc);
  return {
    wallTime: parsed.wallMs,
    counter: parsed.counter,
    nodeId: parsed.nodeId,
  };
}

export function fromSyncHlcTimestamp(ts: HlcTimestamp): string {
  return formatHlc(ts.wallTime, ts.counter, ts.nodeId);
}

export class HlcClock {
  private lastWallMs: number;
  private lastCounter: number;
  private clockOffsetMs: number;
  private readonly nodeId: string;
  private readonly nowFn: () => number;

  constructor(options?: {
    nodeId?: string;
    initialHlc?: string;
    initialOffsetMs?: number;
    nowFn?: () => number;
  }) {
    this.nodeId = normalizeNodeId(options?.nodeId ?? generateNodeId());
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.clockOffsetMs = options?.initialOffsetMs ?? 0;

    if (options?.initialHlc && isValidHlc(options.initialHlc)) {
      const parsed = parseHlc(options.initialHlc);
      this.lastWallMs = parsed.wallMs;
      this.lastCounter = parsed.counter;
    } else {
      this.lastWallMs = 0;
      this.lastCounter = 0;
    }
  }

  getNodeId(): string {
    return this.nodeId;
  }

  getClockOffsetMs(): number {
    return this.clockOffsetMs;
  }

  calibratedNowMs(): number {
    return Math.max(0, Math.floor(this.nowFn() + this.clockOffsetMs));
  }

  currentHlc(): string {
    return formatHlc(this.lastWallMs, this.lastCounter, this.nodeId);
  }

  /**
   * Advances the HLC for a local write event.
   */
  tick(): string {
    const physicalMs = this.calibratedNowMs();
    if (physicalMs > this.lastWallMs) {
      this.lastWallMs = physicalMs;
      this.lastCounter = 0;
    } else {
      this.lastCounter += 1;
      if (this.lastCounter > 0xffff) {
        this.lastWallMs += 1;
        this.lastCounter = 0;
      }
    }
    return formatHlc(this.lastWallMs, this.lastCounter, this.nodeId);
  }

  /**
   * Merges a remote HLC into the local clock (standard Kulkarni HLC receive).
   * Prevents lagging past clocks from issuing timestamps that silently revert
   * newer edits from household partners.
   */
  receive(remoteHlc: string): string {
    const remote = parseHlc(remoteHlc);
    const physicalMs = this.calibratedNowMs();
    const nextWallMs = Math.max(physicalMs, this.lastWallMs, remote.wallMs);

    let nextCounter = 0;
    if (nextWallMs === this.lastWallMs && nextWallMs === remote.wallMs) {
      nextCounter = Math.max(this.lastCounter, remote.counter) + 1;
    } else if (nextWallMs === this.lastWallMs) {
      nextCounter = this.lastCounter + 1;
    } else if (nextWallMs === remote.wallMs) {
      nextCounter = remote.counter + 1;
    } else {
      nextCounter = 0;
    }

    if (nextCounter > 0xffff) {
      this.lastWallMs = nextWallMs + 1;
      this.lastCounter = 0;
    } else {
      this.lastWallMs = nextWallMs;
      this.lastCounter = nextCounter;
    }

    return formatHlc(this.lastWallMs, this.lastCounter, this.nodeId);
  }

  /**
   * Calibrates local `clockOffsetMs` from `SYNC_OK.server_now_ms`.
   * If a remote HLC is also supplied (or snapshot HLCs are fed via `receive`),
   * the local clock immediately advances past it.
   */
  calibrateFromServer(serverNowMs: number, remoteHlcHint?: string): number {
    this.clockOffsetMs = Math.floor(serverNowMs - this.nowFn());
    if (remoteHlcHint && isValidHlc(remoteHlcHint)) {
      this.receive(remoteHlcHint);
    } else if (serverNowMs > this.lastWallMs) {
      this.lastWallMs = Math.floor(serverNowMs);
      this.lastCounter = 0;
    }
    return this.clockOffsetMs;
  }

  /**
   * Explicit recalibration path used ONLY when the server rejects a mutation
   * with `CLOCK_SKEW_ERROR` (future-skewed device clock > server + 60s).
   * Pulls `lastWallMs` back to calibrated server time (or max known valid
   * remote HLC) so re-stamped mutations pass server validation cleanly.
   */
  recalibrateAfterClockSkew(
    serverNowMs: number,
    maxValidRemoteHlc?: string,
  ): number {
    const safeServerMs = Math.floor(serverNowMs);
    this.clockOffsetMs = Math.floor(safeServerMs - this.nowFn());

    if (maxValidRemoteHlc && isValidHlc(maxValidRemoteHlc)) {
      const remote = parseHlc(maxValidRemoteHlc);
      if (remote.wallMs >= safeServerMs) {
        this.lastWallMs = remote.wallMs;
        this.lastCounter = remote.counter;
      } else {
        this.lastWallMs = safeServerMs;
        this.lastCounter = 0;
      }
    } else {
      this.lastWallMs = safeServerMs;
      this.lastCounter = 0;
    }

    return this.clockOffsetMs;
  }
}

type FieldColumnMap = {
  enc_title: { value: "enc_title"; iv: "enc_title_iv"; hlc: "enc_title_hlc" };
  enc_meta: { value: "enc_meta"; iv: "enc_meta_iv"; hlc: "enc_meta_hlc" };
  enc_state: { value: "enc_state"; iv: "enc_state_iv"; hlc: "enc_state_hlc" };
  enc_deleted: {
    value: "enc_deleted";
    iv: "enc_deleted_iv";
    hlc: "enc_deleted_hlc";
  };
};

export const FIELD_COLUMNS: FieldColumnMap = {
  enc_title: {
    value: "enc_title",
    iv: "enc_title_iv",
    hlc: "enc_title_hlc",
  },
  enc_meta: {
    value: "enc_meta",
    iv: "enc_meta_iv",
    hlc: "enc_meta_hlc",
  },
  enc_state: {
    value: "enc_state",
    iv: "enc_state_iv",
    hlc: "enc_state_hlc",
  },
  enc_deleted: {
    value: "enc_deleted",
    iv: "enc_deleted_iv",
    hlc: "enc_deleted_hlc",
  },
};

export interface LwwMergeResult<T> {
  value: T;
  hlc: string;
  applied: boolean;
}

/**
 * Pure per-field Last-Write-Wins merge helper.
 */
export function mergeFieldValue<T>(
  currentValue: T | undefined,
  currentHlc: string | null | undefined,
  incomingValue: T,
  incomingHlc: string,
): LwwMergeResult<T> {
  if (!currentHlc || currentValue === undefined) {
    return { value: incomingValue, hlc: incomingHlc, applied: true };
  }
  if (compareHlc(incomingHlc, currentHlc) > 0) {
    return { value: incomingValue, hlc: incomingHlc, applied: true };
  }
  return { value: currentValue, hlc: currentHlc, applied: false };
}

/**
 * Applies an incoming encrypted field patch onto an encrypted room entry using
 * strict per-field HLC LWW merging (never clobbering unrelated fields).
 */
export function applyEncryptedPatchToEntry(
  existing: RoomEncryptedEntry | undefined,
  patch: RoomPatchWire,
): { entry: RoomEncryptedEntry; applied: boolean } {
  const cols = FIELD_COLUMNS[patch.field_name];
  if (!existing) {
    const entry: RoomEncryptedEntry = {
      entry_id: patch.entry_id,
      kind: patch.kind,
      [cols.value]: patch.ciphertext,
      [cols.iv]: patch.iv,
      [cols.hlc]: patch.field_hlc,
    };
    return { entry, applied: true };
  }

  // Prevent kind-swap overwrites across patches targeting the same entry_id.
  if (existing.kind !== patch.kind) {
    return { entry: existing, applied: false };
  }

  const currentHlc = existing[cols.hlc] ?? null;
  if (currentHlc && compareHlc(patch.field_hlc, currentHlc) <= 0) {
    return { entry: existing, applied: false };
  }

  return {
    entry: {
      ...existing,
      [cols.value]: patch.ciphertext,
      [cols.iv]: patch.iv,
      [cols.hlc]: patch.field_hlc,
    },
    applied: true,
  };
}

/**
 * Re-stamps and re-encrypts a queued mutation with a fresh HLC, fresh 96-bit IV,
 * and fresh kind-bound AAD. Used both for initial dispatch and transparent
 * retry after `CLOCK_SKEW_ERROR`.
 */
export async function encryptQueuedMutation(
  encKey: CryptoKey,
  mutation: QueuedMutation,
  overrideHlc?: string,
): Promise<{ patch: RoomPatchWire; envelope: EncryptedFieldEnvelope }> {
  const fieldHlc = overrideHlc ?? mutation.fieldHlc;
  const envelope = await encryptRoomField(
    encKey,
    {
      roomId: mutation.roomId,
      entryId: mutation.entryId,
      kind: mutation.kind,
      fieldName: mutation.fieldName,
      fieldHlc,
    },
    mutation.plaintext,
  );
  return {
    envelope,
    patch: {
      entry_id: mutation.entryId,
      kind: mutation.kind,
      field_name: mutation.fieldName,
      ciphertext: envelope.ciphertext,
      iv: envelope.iv,
      field_hlc: fieldHlc,
    },
  };
}

export interface ClockSkewRetryResult {
  sentPatches: RoomPatchWire[];
  attempts: number;
  offsetMs: number;
  remainingQueue: QueuedMutation[];
}

export interface SendPatchesOutcome {
  ok: boolean;
  clockSkewServerNowMs?: number;
  maxValidRemoteHlc?: string;
}

/**
 * Flushes queued mutations by encrypting each field with fresh kind-bound AAD.
 * If the server responds with `CLOCK_SKEW_ERROR`, transparently recalibrates
 * the HLC clock, re-stamps + re-encrypts every queued mutation with fresh AAD,
 * and retries up to `MAX_CLOCK_SKEW_RETRIES` times.
 */
export async function flushMutationsWithClockSkewRetry(params: {
  mutations: QueuedMutation[];
  encKey: CryptoKey;
  clock: HlcClock;
  sendPatches: (patches: RoomPatchWire[]) => Promise<SendPatchesOutcome>;
  maxRetries?: number;
}): Promise<ClockSkewRetryResult> {
  const { mutations, encKey, clock, sendPatches } = params;
  const maxRetries = params.maxRetries ?? MAX_CLOCK_SKEW_RETRIES;

  let workingQueue = mutations.map((m) => ({ ...m }));
  let attempts = 0;

  if (workingQueue.length === 0) {
    return {
      sentPatches: [],
      attempts: 0,
      offsetMs: clock.getClockOffsetMs(),
      remainingQueue: [],
    };
  }

  while (attempts <= maxRetries) {
    attempts += 1;
    const encryptedBatch = await Promise.all(
      workingQueue.map((item) => encryptQueuedMutation(encKey, item)),
    );
    const patches = encryptedBatch.map((b) => b.patch);
    const outcome = await sendPatches(patches);

    if (outcome.ok) {
      return {
        sentPatches: patches,
        attempts,
        offsetMs: clock.getClockOffsetMs(),
        remainingQueue: [],
      };
    }

    if (outcome.clockSkewServerNowMs === undefined || attempts > maxRetries) {
      return {
        sentPatches: patches,
        attempts,
        offsetMs: clock.getClockOffsetMs(),
        remainingQueue: workingQueue,
      };
    }

    // Recalibrate to server time and re-stamp every pending mutation with a fresh HLC.
    clock.recalibrateAfterClockSkew(
      outcome.clockSkewServerNowMs,
      outcome.maxValidRemoteHlc,
    );
    workingQueue = workingQueue.map((item) => ({
      ...item,
      fieldHlc: clock.tick(),
      retryCount: item.retryCount + 1,
    }));
  }

  return {
    sentPatches: [],
    attempts,
    offsetMs: clock.getClockOffsetMs(),
    remainingQueue: workingQueue,
  };
}

// =============================================================================
// Dedicated IndexedDB Vault for Shared Rooms & Offline Mutation Queue
// =============================================================================

export const ROOMS_DB_NAME = "mindtray-rooms";
export const ROOMS_DB_VERSION = 1;

interface RoomsDbSchema extends DBSchema {
  rooms: {
    key: string;
    value: SavedRoomRecord;
  };
  roomEntries: {
    key: string; // `${roomId}:${entry_id}`
    value: RoomEncryptedEntry & { key: string; roomId: string };
    indexes: {
      "by-roomId": string;
    };
  };
  mutationQueue: {
    key: string;
    value: QueuedMutation;
    indexes: {
      "by-roomId": string;
    };
  };
  memberProfile: {
    key: string;
    value: LocalMemberProfile;
  };
  meta: {
    key: string;
    value: { id: string; value: string };
  };
}

let roomsDbPromise: Promise<IDBPDatabase<RoomsDbSchema>> | null = null;

export function getRoomsDb(): Promise<IDBPDatabase<RoomsDbSchema>> {
  if (!roomsDbPromise) {
    roomsDbPromise = openDB<RoomsDbSchema>(ROOMS_DB_NAME, ROOMS_DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("rooms")) {
          db.createObjectStore("rooms", { keyPath: "roomId" });
        }
        if (!db.objectStoreNames.contains("roomEntries")) {
          const store = db.createObjectStore("roomEntries", { keyPath: "key" });
          store.createIndex("by-roomId", "roomId");
        }
        if (!db.objectStoreNames.contains("mutationQueue")) {
          const queueStore = db.createObjectStore("mutationQueue", {
            keyPath: "id",
          });
          queueStore.createIndex("by-roomId", "roomId");
        }
        if (!db.objectStoreNames.contains("memberProfile")) {
          db.createObjectStore("memberProfile", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("meta")) {
          db.createObjectStore("meta", { keyPath: "id" });
        }
      },
    });
  }
  return roomsDbPromise;
}

export async function resetRoomsDbConnection(): Promise<void> {
  if (roomsDbPromise) {
    const db = await roomsDbPromise;
    db.close();
    roomsDbPromise = null;
  }
}

export async function getAllSavedRooms(): Promise<SavedRoomRecord[]> {
  const db = await getRoomsDb();
  const rooms = await db.getAll("rooms");
  return rooms.sort((a, b) => b.joinedAt - a.joinedAt);
}

export async function getSavedRoom(
  roomId: string,
): Promise<SavedRoomRecord | undefined> {
  const db = await getRoomsDb();
  return db.get("rooms", roomId);
}

export async function putSavedRoom(
  room: SavedRoomRecord,
): Promise<SavedRoomRecord> {
  const db = await getRoomsDb();
  await db.put("rooms", room);
  return room;
}

export async function getActiveRoomId(): Promise<string | null> {
  const db = await getRoomsDb();
  const row = await db.get("meta", "activeRoomId");
  return row?.value ?? null;
}

export async function setActiveRoomId(roomId: string | null): Promise<void> {
  const db = await getRoomsDb();
  if (roomId === null) {
    await db.delete("meta", "activeRoomId");
  } else {
    await db.put("meta", { id: "activeRoomId", value: roomId });
  }
}

export async function getOrCreateDeviceNodeId(): Promise<string> {
  const db = await getRoomsDb();
  const existing = await db.get("meta", "nodeId");
  if (existing?.value) return existing.value;
  const created = generateNodeId();
  await db.put("meta", { id: "nodeId", value: created });
  return created;
}

export async function getLocalMemberProfile(): Promise<LocalMemberProfile | null> {
  const db = await getRoomsDb();
  return (await db.get("memberProfile", "default")) ?? null;
}

export async function saveLocalMemberProfile(
  profile: Omit<LocalMemberProfile, "id" | "updatedAt"> & { id?: string },
): Promise<LocalMemberProfile> {
  const db = await getRoomsDb();
  const record: LocalMemberProfile = {
    id: "default",
    displayName: profile.displayName.trim(),
    avatarColorToken: profile.avatarColorToken,
    updatedAt: Date.now(),
  };
  await db.put("memberProfile", record);
  return record;
}

export async function getRoomEncryptedEntries(
  roomId: string,
): Promise<RoomEncryptedEntry[]> {
  const db = await getRoomsDb();
  const rows = await db.getAllFromIndex("roomEntries", "by-roomId", roomId);
  return rows.map((row) => {
    const { key: _key, roomId: _roomId, ...entry } = row;
    return entry;
  });
}

export async function putRoomEncryptedEntry(
  roomId: string,
  entry: RoomEncryptedEntry,
): Promise<void> {
  const db = await getRoomsDb();
  await db.put("roomEntries", {
    ...entry,
    key: `${roomId}:${entry.entry_id}`,
    roomId,
  });
}

export async function replaceRoomEncryptedEntries(
  roomId: string,
  entries: RoomEncryptedEntry[],
): Promise<void> {
  const db = await getRoomsDb();
  const tx = db.transaction("roomEntries", "readwrite");
  const existing = await tx.store.index("by-roomId").getAll(roomId);
  for (const row of existing) {
    await tx.store.delete(row.key);
  }
  for (const entry of entries) {
    await tx.store.put({
      ...entry,
      key: `${roomId}:${entry.entry_id}`,
      roomId,
    });
  }
  await tx.done;
}

export async function enqueueMutation(
  mutation: QueuedMutation,
): Promise<QueuedMutation> {
  const db = await getRoomsDb();
  await db.put("mutationQueue", mutation);
  return mutation;
}

export async function getQueuedMutations(
  roomId: string,
): Promise<QueuedMutation[]> {
  const db = await getRoomsDb();
  const items = await db.getAllFromIndex("mutationQueue", "by-roomId", roomId);
  return items.sort(
    (a, b) => compareHlc(a.fieldHlc, b.fieldHlc) || a.createdAt - b.createdAt,
  );
}

export async function removeQueuedMutations(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await getRoomsDb();
  const tx = db.transaction("mutationQueue", "readwrite");
  for (const id of ids) {
    await tx.store.delete(id);
  }
  await tx.done;
}

export async function replaceQueuedMutations(
  mutations: QueuedMutation[],
): Promise<void> {
  if (mutations.length === 0) return;
  const db = await getRoomsDb();
  const tx = db.transaction("mutationQueue", "readwrite");
  for (const m of mutations) {
    await tx.store.put(m);
  }
  await tx.done;
}

export async function clearRoomsDb(): Promise<void> {
  const db = await getRoomsDb();
  const tx = db.transaction(
    ["rooms", "roomEntries", "mutationQueue", "memberProfile", "meta"],
    "readwrite",
  );
  await Promise.all([
    tx.objectStore("rooms").clear(),
    tx.objectStore("roomEntries").clear(),
    tx.objectStore("mutationQueue").clear(),
    tx.objectStore("memberProfile").clear(),
    tx.objectStore("meta").clear(),
  ]);
  await tx.done;
}
