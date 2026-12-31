/**
 * Shared Household E2EE Room Client Sync Controller.
 *
 * Bridges:
 * - Pure-seed WebCrypto E2EE (`src/lib/cryptoRoom.ts`)
 * - Fixed-width HLC + offline IndexedDB queue (`src/lib/hlc.ts`)
 * - Cloudflare Worker / SQLite Durable Object WebSocket Hibernation protocol
 *
 * Guarantees:
 * - Zero plaintext ever crosses WebSockets or HTTP.
 * - `#seed` and `authToken` NEVER appear in URL query strings.
 * - Offline-first: every edit writes locally to IndexedDB immediately and
 *   queues for encrypted dispatch when the room socket reconnects.
 * - Transparent `CLOCK_SKEW_ERROR` recalibration, re-stamping, re-encryption
 *   with fresh kind-bound AAD, and retry.
 */

import {
  buildRoomShareUrl,
  decryptRoomJsonField,
  deriveRoomKeys,
  generateAdminToken,
  generateRoomId,
  generateRoomSeed,
  sha256Hex,
  type DerivedRoomKeys,
  type RoomDeletedPayload,
  type RoomEntryKind,
  type RoomFieldName,
  type RoomItemState,
  type RoomMetaPayload,
  type RoomStatePayload,
  type RoomTitlePayload,
} from "./cryptoRoom";
import {
  HlcClock,
  applyEncryptedPatchToEntry,
  compareHlc,
  encryptQueuedMutation,
  enqueueMutation,
  flushMutationsWithClockSkewRetry,
  getActiveRoomId,
  getAllSavedRooms,
  getLocalMemberProfile,
  getOrCreateDeviceNodeId,
  getQueuedMutations,
  getRoomEncryptedEntries,
  getSavedRoom,
  putRoomEncryptedEntry,
  putSavedRoom,
  removeQueuedMutations,
  replaceQueuedMutations,
  replaceRoomEncryptedEntries,
  setActiveRoomId,
  type AvatarColorToken,
  type LocalMemberProfile,
  type QueuedMutation,
  type RoomEncryptedEntry,
  type RoomPatchWire,
  type SavedRoomRecord,
} from "./hlc";
import type { ParsedVoiceAction } from "./voiceParser";

export interface DecryptedRoomItem {
  entryId: string;
  kind: RoomEntryKind;
  title: string;
  titleHlc: string;
  qtyNote?: string;
  linkUrl?: string;
  addedById: string;
  addedByName: string;
  addedByColor: AvatarColorToken;
  metaHlc?: string;
  state: RoomItemState;
  claimedById?: string;
  claimedByName?: string;
  claimedByColor?: AvatarColorToken;
  stateHlc?: string;
  deleted: boolean;
  deletedByName?: string;
  deletedAtMs?: number;
  deletedHlc?: string;
  updatedAtMs: number;
  /** Non-empty when optional field AAD verification failed (P1-3). */
  integrityWarnings?: RoomFieldName[];
}

export type RoomConnectionStatus =
  | "idle"
  | "connecting"
  | "synced"
  | "offline"
  | "pin_required"
  | "pin_locked"
  | "auth_error";

export interface RoomStatusSnapshot {
  connectionStatus: RoomConnectionStatus;
  pendingCount: number;
  errorMessage?: string;
  pinRetryAfterMs?: number;
  pinFailedAttempts?: number;
  hasPin: boolean;
  lastSyncedAtMs?: number;
  clockOffsetMs: number;
}

export interface RoomSyncCallbacks {
  onItemsChanged?: (items: DecryptedRoomItem[]) => void;
  onStatusChanged?: (status: RoomStatusSnapshot) => void;
}

const DEFAULT_MEMBER_COLOR: AvatarColorToken = "terracotta";
const VALID_AVATAR_COLORS = new Set<AvatarColorToken>([
  "terracotta",
  "sage",
  "amber",
  "clay",
  "espresso",
]);

function normalizeAvatarColor(raw: string | undefined): AvatarColorToken {
  if (raw && VALID_AVATAR_COLORS.has(raw as AvatarColorToken)) {
    return raw as AvatarColorToken;
  }
  return DEFAULT_MEMBER_COLOR;
}

export function resolveSyncWebSocketUrl(roomId: string): string {
  const encodedRoom = encodeURIComponent(roomId);
  const apiBase = (
    import.meta.env.VITE_API_BASE_URL as string | undefined
  )?.trim();
  if (apiBase && apiBase.length > 0) {
    const normalizedBase = apiBase.replace(/\/+$/g, "");
    const wsBase = normalizedBase
      .replace(/^https:\/\//i, "wss://")
      .replace(/^http:\/\//i, "ws://");
    return `${wsBase}/api/rooms/${encodedRoom}/ws`;
  }
  const configured = (
    import.meta.env.VITE_SYNC_WORKER_WS_URL ?? import.meta.env.VITE_SYNC_WS_URL
  ) as string | undefined;
  if (configured && configured.trim().length > 0) {
    const base = configured.trim().replace(/\/+$/g, "");
    return `${base}/api/rooms/${encodedRoom}/ws`;
  }
  if (typeof window === "undefined") {
    return `ws://localhost:8787/api/rooms/${encodedRoom}/ws`;
  }
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/api/rooms/${encodedRoom}/ws`;
}

export function getRoomShareLink(room: Pick<SavedRoomRecord, "roomId" | "seed">): string {
  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://mindtray.app";
  return buildRoomShareUrl(origin, room.roomId, room.seed);
}

/**
 * Decrypts an encrypted room entry record field-by-field verifying exact
 * `kind`-bound AAD on every single field.
 */
export async function decryptRoomEntry(
  encKey: CryptoKey,
  roomId: string,
  raw: RoomEncryptedEntry,
): Promise<DecryptedRoomItem | null> {
  if (!raw.enc_title || !raw.enc_title_iv || !raw.enc_title_hlc) {
    return null;
  }

  let titlePayload: RoomTitlePayload;
  try {
    titlePayload = await decryptRoomJsonField<RoomTitlePayload>(
      encKey,
      {
        roomId,
        entryId: raw.entry_id,
        kind: raw.kind,
        fieldName: "enc_title",
        fieldHlc: raw.enc_title_hlc,
      },
      { ciphertext: raw.enc_title, iv: raw.enc_title_iv },
    );
  } catch {
    // Reject tampered / wrong-key / kind-swapped ciphertext silently from display.
    return null;
  }

  const integrityWarnings: RoomFieldName[] = [];

  let metaPayload: RoomMetaPayload = {
    added_by_id: "unknown",
    added_by_name: "Household",
    added_by_color: DEFAULT_MEMBER_COLOR,
  };
  if (raw.enc_meta && raw.enc_meta_iv && raw.enc_meta_hlc) {
    try {
      metaPayload = await decryptRoomJsonField<RoomMetaPayload>(
        encKey,
        {
          roomId,
          entryId: raw.entry_id,
          kind: raw.kind,
          fieldName: "enc_meta",
          fieldHlc: raw.enc_meta_hlc,
        },
        { ciphertext: raw.enc_meta, iv: raw.enc_meta_iv },
      );
    } catch {
      integrityWarnings.push("enc_meta");
    }
  }

  let statePayload: RoomStatePayload = {
    state: "open",
    updated_at_ms: raw.updated_at_ms ?? Date.now(),
  };
  if (raw.enc_state && raw.enc_state_iv && raw.enc_state_hlc) {
    try {
      statePayload = await decryptRoomJsonField<RoomStatePayload>(
        encKey,
        {
          roomId,
          entryId: raw.entry_id,
          kind: raw.kind,
          fieldName: "enc_state",
          fieldHlc: raw.enc_state_hlc,
        },
        { ciphertext: raw.enc_state, iv: raw.enc_state_iv },
      );
    } catch {
      integrityWarnings.push("enc_state");
    }
  }

  let deletedPayload: RoomDeletedPayload = { deleted: false };
  if (raw.enc_deleted && raw.enc_deleted_iv && raw.enc_deleted_hlc) {
    try {
      deletedPayload = await decryptRoomJsonField<RoomDeletedPayload>(
        encKey,
        {
          roomId,
          entryId: raw.entry_id,
          kind: raw.kind,
          fieldName: "enc_deleted",
          fieldHlc: raw.enc_deleted_hlc,
        },
        { ciphertext: raw.enc_deleted, iv: raw.enc_deleted_iv },
      );
    } catch {
      integrityWarnings.push("enc_deleted");
    }
  }

  return {
    entryId: raw.entry_id,
    kind: raw.kind,
    title: titlePayload.title,
    titleHlc: raw.enc_title_hlc,
    qtyNote: metaPayload.qty_note,
    linkUrl: metaPayload.link_url,
    addedById: metaPayload.added_by_id,
    addedByName: metaPayload.added_by_name,
    addedByColor: normalizeAvatarColor(metaPayload.added_by_color),
    metaHlc: raw.enc_meta_hlc ?? undefined,
    state: statePayload.state,
    claimedById: statePayload.claimed_by_id,
    claimedByName: statePayload.claimed_by_name,
    claimedByColor: statePayload.claimed_by_color
      ? normalizeAvatarColor(statePayload.claimed_by_color)
      : undefined,
    stateHlc: raw.enc_state_hlc ?? undefined,
    deleted: Boolean(deletedPayload.deleted),
    deletedByName: deletedPayload.deleted_by_name,
    deletedAtMs: deletedPayload.deleted_at_ms,
    deletedHlc: raw.enc_deleted_hlc ?? undefined,
    updatedAtMs: statePayload.updated_at_ms || raw.updated_at_ms || Date.now(),
    ...(integrityWarnings.length > 0 ? { integrityWarnings } : {}),
  };
}

export async function loadDecryptedRoomItems(
  roomId: string,
  encKey: CryptoKey,
): Promise<DecryptedRoomItem[]> {
  const entries = await getRoomEncryptedEntries(roomId);
  const decrypted: DecryptedRoomItem[] = [];
  for (const entry of entries) {
    const item = await decryptRoomEntry(encKey, roomId, entry);
    if (item) decrypted.push(item);
  }
  return decrypted.sort(
    (a, b) => compareHlc(b.titleHlc, a.titleHlc) || b.updatedAtMs - a.updatedAtMs,
  );
}

function collectEntryHlcs(entry: RoomEncryptedEntry): string[] {
  const out: string[] = [];
  if (entry.enc_title_hlc) out.push(entry.enc_title_hlc);
  if (entry.enc_meta_hlc) out.push(entry.enc_meta_hlc);
  if (entry.enc_state_hlc) out.push(entry.enc_state_hlc);
  if (entry.enc_deleted_hlc) out.push(entry.enc_deleted_hlc);
  return out;
}

function findMaxHlc(entries: RoomEncryptedEntry[]): string | undefined {
  let max: string | undefined;
  for (const entry of entries) {
    for (const hlc of collectEntryHlcs(entry)) {
      if (!max || compareHlc(hlc, max) > 0) max = hlc;
    }
  }
  return max;
}

/**
 * Creates a new zero-login E2EE household room locally (and saves as active).
 * Optional 4-digit PIN is passed only during first WS `AUTH` init and NEVER
 * mixed into HKDF salt.
 */
export async function createLocalRoom(options?: {
  name?: string;
  hasPin?: boolean;
}): Promise<SavedRoomRecord> {
  const now = Date.now();
  const room: SavedRoomRecord = {
    roomId: generateRoomId(),
    name: options?.name?.trim() || "Home Groceries",
    seed: generateRoomSeed(),
    adminToken: generateAdminToken(),
    hasPin: Boolean(options?.hasPin),
    lastSeq: 0,
    gcHorizonSeq: 0,
    createdAt: now,
    joinedAt: now,
  };
  await putSavedRoom(room);
  await setActiveRoomId(room.roomId);
  return room;
}

/**
 * Persists a joined room from `/r/:roomId#<seed>` and sets it active.
 */
export async function saveJoinedRoom(params: {
  roomId: string;
  seed: string;
  name?: string;
}): Promise<SavedRoomRecord> {
  const existing = await getSavedRoom(params.roomId);
  const now = Date.now();
  const record: SavedRoomRecord = existing
    ? { ...existing, seed: params.seed, joinedAt: now }
    : {
        roomId: params.roomId,
        name: params.name?.trim() || "Shared Household",
        seed: params.seed,
        hasPin: false,
        lastSeq: 0,
        gcHorizonSeq: 0,
        createdAt: now,
        joinedAt: now,
      };
  await putSavedRoom(record);
  await setActiveRoomId(record.roomId);
  return record;
}

export async function ensureActiveRoom(): Promise<SavedRoomRecord> {
  const activeId = await getActiveRoomId();
  if (activeId) {
    const found = await getSavedRoom(activeId);
    if (found) return found;
  }
  const all = await getAllSavedRooms();
  if (all.length > 0) {
    await setActiveRoomId(all[0].roomId);
    return all[0];
  }
  return createLocalRoom({ name: "Home Groceries" });
}

interface PendingAckWaiter {
  resolve: (outcome: {
    ok: boolean;
    clockSkewServerNowMs?: number;
  }) => void;
}

export class RoomSyncSession {
  readonly room: SavedRoomRecord;
  private keys: DerivedRoomKeys | null = null;
  private clock: HlcClock | null = null;
  private ws: WebSocket | null = null;
  private callbacks: RoomSyncCallbacks;
  private status: RoomStatusSnapshot;
  private isClosed = false;
  private isFlushing = false;
  private pendingAck: PendingAckWaiter | null = null;
  private lastKnownMaxHlc: string | undefined;
  private currentPin: string | undefined;
  private initPin: string | undefined;
  private reconnectTimer: number | null = null;

  constructor(
    room: SavedRoomRecord,
    callbacks: RoomSyncCallbacks = {},
    options?: { initialPin?: string; initPin?: string },
  ) {
    this.room = { ...room };
    this.callbacks = callbacks;
    this.currentPin = options?.initialPin;
    this.initPin = options?.initPin;
    this.status = {
      connectionStatus: "idle",
      pendingCount: 0,
      hasPin: room.hasPin,
      clockOffsetMs: 0,
    };
  }

  private emitStatus(patch: Partial<RoomStatusSnapshot>): void {
    this.status = {
      ...this.status,
      ...patch,
      clockOffsetMs: this.clock?.getClockOffsetMs() ?? this.status.clockOffsetMs,
    };
    this.callbacks.onStatusChanged?.(this.status);
  }

  async init(): Promise<DecryptedRoomItem[]> {
    const nodeId = await getOrCreateDeviceNodeId();
    this.keys = await deriveRoomKeys(this.room.seed);
    const localEntries = await getRoomEncryptedEntries(this.room.roomId);
    this.lastKnownMaxHlc = findMaxHlc(localEntries);
    this.clock = new HlcClock({
      nodeId,
      initialHlc: this.lastKnownMaxHlc,
    });
    const queue = await getQueuedMutations(this.room.roomId);
    this.emitStatus({ pendingCount: queue.length });
    const items = await loadDecryptedRoomItems(this.room.roomId, this.keys.encKey);
    this.callbacks.onItemsChanged?.(items);
    return items;
  }

  async getItems(): Promise<DecryptedRoomItem[]> {
    if (!this.keys) await this.init();
    return loadDecryptedRoomItems(this.room.roomId, this.keys!.encKey);
  }

  getStatus(): RoomStatusSnapshot {
    return this.status;
  }

  setCallbacks(callbacks: RoomSyncCallbacks): void {
    this.callbacks = callbacks;
  }

  /**
   * Opens WebSocket connection and sends `{ type: "AUTH", authToken, pin?, last_seq }`
   * as the FIRST frame (never in query strings).
   */
  async connect(pinOverride?: string): Promise<void> {
    if (this.isClosed) return;
    if (!this.keys || !this.clock) {
      await this.init();
    }
    if (pinOverride !== undefined) {
      this.currentPin = pinOverride;
    }

    if (typeof WebSocket === "undefined") {
      this.emitStatus({ connectionStatus: "offline" });
      return;
    }

    this.disconnectSocketOnly();
    this.emitStatus({ connectionStatus: "connecting", errorMessage: undefined });

    const wsUrl = resolveSyncWebSocketUrl(this.room.roomId);
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      this.emitStatus({
        connectionStatus: "offline",
        errorMessage: "Working offline — changes are encrypted & queued on this device.",
      });
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      void this.sendAuthFrame(socket);
    };

    socket.onmessage = (event) => {
      if (typeof event.data === "string") {
        void this.handleServerMessage(event.data);
      }
    };

    socket.onerror = () => {
      if (this.pendingAck) {
        const waiter = this.pendingAck;
        this.pendingAck = null;
        waiter.resolve({ ok: false });
      }
      if (
        this.status.connectionStatus === "connecting" ||
        this.status.connectionStatus === "synced"
      ) {
        this.emitStatus({
          connectionStatus: "offline",
          errorMessage: undefined,
        });
      }
    };

    socket.onclose = (event) => {
      if (this.pendingAck) {
        const waiter = this.pendingAck;
        this.pendingAck = null;
        waiter.resolve({ ok: false });
      }
      if (this.ws === socket) {
        this.ws = null;
      }
      if (this.isClosed) return;
      if (event.code === 4001) {
        // Explicit auth / PIN rejection — do NOT spin-reconnect.
        return;
      }
      this.emitStatus({ connectionStatus: "offline" });
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.isClosed || this.reconnectTimer !== null) return;
    if (typeof window === "undefined") return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.isClosed && !this.ws) {
        void this.connect();
      }
    }, 5_000);
  }

  private async sendAuthFrame(socket: WebSocket): Promise<void> {
    if (!this.keys) return;
    const initPayload =
      this.room.adminToken && (this.room.lastSeq === 0 || this.initPin)
        ? {
            admin_token_hash: await sha256Hex(this.room.adminToken),
            ...(this.initPin ? { pin: this.initPin } : {}),
          }
        : undefined;

    const frame = {
      type: "AUTH",
      authToken: this.keys.authToken,
      ...(this.currentPin ? { pin: this.currentPin } : {}),
      last_seq: this.room.lastSeq,
      ...(initPayload ? { init: initPayload } : {}),
    };

    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(frame));
    }
  }

  private async handleServerMessage(rawText: string): Promise<void> {
    if (!this.keys || !this.clock) return;

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = msg.type;

    if (type === "AUTH_ERROR") {
      const code = String(msg.code ?? "AUTH_FAILED");
      const retryAfterMs =
        typeof msg.retry_after_ms === "number" ? msg.retry_after_ms : undefined;
      const failedAttempts =
        typeof msg.failed_attempts === "number" ? msg.failed_attempts : undefined;

      if (code === "PIN_LOCKED") {
        this.emitStatus({
          connectionStatus: "pin_locked",
          pinRetryAfterMs: retryAfterMs,
          pinFailedAttempts: failedAttempts,
          hasPin: true,
          errorMessage: "Too many PIN tries. Please wait before trying again.",
        });
      } else if (code === "PIN_REQUIRED" || code === "PIN_INVALID") {
        this.emitStatus({
          connectionStatus: "pin_required",
          pinRetryAfterMs: retryAfterMs,
          pinFailedAttempts: failedAttempts,
          hasPin: true,
          errorMessage:
            code === "PIN_INVALID"
              ? "That 4-digit PIN did not match."
              : "Enter the 4-digit room PIN to unlock this list.",
        });
      } else {
        this.emitStatus({
          connectionStatus: "auth_error",
          errorMessage: "Room key could not authenticate with the sync server.",
        });
      }
      return;
    }

    if (type === "SYNC_OK") {
      const serverNowMs =
        typeof msg.server_now_ms === "number" ? msg.server_now_ms : Date.now();
      const currentSeq =
        typeof msg.current_seq === "number" ? msg.current_seq : this.room.lastSeq;
      const gcHorizonSeq =
        typeof msg.gc_horizon_seq === "number"
          ? msg.gc_horizon_seq
          : this.room.gcHorizonSeq;
      const hasPin = Boolean(msg.has_pin);
      const mode = msg.mode === "snapshot" ? "snapshot" : "delta";
      const incomingEntries = Array.isArray(msg.entries)
        ? (msg.entries as RoomEncryptedEntry[])
        : [];

      // Security Invariant 5: Calibrate offset from server_now_ms AND receive all remote HLCs.
      const maxRemoteHlc = findMaxHlc(incomingEntries);
      this.clock.calibrateFromServer(serverNowMs, maxRemoteHlc);
      for (const entry of incomingEntries) {
        for (const hlc of collectEntryHlcs(entry)) {
          this.clock.receive(hlc);
        }
      }
      if (maxRemoteHlc) {
        this.lastKnownMaxHlc =
          !this.lastKnownMaxHlc || compareHlc(maxRemoteHlc, this.lastKnownMaxHlc) > 0
            ? maxRemoteHlc
            : this.lastKnownMaxHlc;
      }

      if (mode === "snapshot") {
        // Keep any unsent local-only entries until queue flushes cleanly.
        const queued = await getQueuedMutations(this.room.roomId);
        const queuedEntryIds = new Set(queued.map((q) => q.entryId));
        const localBefore = await getRoomEncryptedEntries(this.room.roomId);
        const remoteMap = new Map(incomingEntries.map((e) => [e.entry_id, e]));
        const merged: RoomEncryptedEntry[] = [...incomingEntries];
        for (const localEntry of localBefore) {
          if (queuedEntryIds.has(localEntry.entry_id) && !remoteMap.has(localEntry.entry_id)) {
            merged.push(localEntry);
          }
        }
        await replaceRoomEncryptedEntries(this.room.roomId, merged);
      } else if (incomingEntries.length > 0) {
        for (const remote of incomingEntries) {
          await putRoomEncryptedEntry(this.room.roomId, remote);
        }
      }

      this.room.lastSeq = currentSeq;
      this.room.gcHorizonSeq = gcHorizonSeq;
      this.room.hasPin = hasPin;
      await putSavedRoom({ ...this.room });

      const decrypted = await loadDecryptedRoomItems(
        this.room.roomId,
        this.keys.encKey,
      );
      this.callbacks.onItemsChanged?.(decrypted);
      this.emitStatus({
        connectionStatus: "synced",
        hasPin,
        lastSyncedAtMs: Date.now(),
        errorMessage: undefined,
      });

      await this.flushQueue();
      return;
    }

    if (type === "DELTA") {
      const serverNowMs =
        typeof msg.server_now_ms === "number" ? msg.server_now_ms : Date.now();
      const seq = typeof msg.seq === "number" ? msg.seq : this.room.lastSeq;
      const patches = Array.isArray(msg.patches)
        ? (msg.patches as RoomPatchWire[])
        : [];

      this.clock.calibrateFromServer(serverNowMs);
      const localEntries = await getRoomEncryptedEntries(this.room.roomId);
      const entryMap = new Map(localEntries.map((e) => [e.entry_id, e]));

      for (const patch of patches) {
        this.clock.receive(patch.field_hlc);
        if (
          !this.lastKnownMaxHlc ||
          compareHlc(patch.field_hlc, this.lastKnownMaxHlc) > 0
        ) {
          this.lastKnownMaxHlc = patch.field_hlc;
        }
        const existing = entryMap.get(patch.entry_id);
        const { entry, applied } = applyEncryptedPatchToEntry(existing, patch);
        if (applied) {
          entryMap.set(patch.entry_id, entry);
          await putRoomEncryptedEntry(this.room.roomId, entry);
        }
      }

      if (seq > this.room.lastSeq) {
        this.room.lastSeq = seq;
        await putSavedRoom({ ...this.room });
      }

      const decrypted = await loadDecryptedRoomItems(
        this.room.roomId,
        this.keys.encKey,
      );
      this.callbacks.onItemsChanged?.(decrypted);
      this.emitStatus({ lastSyncedAtMs: Date.now() });
      return;
    }

    if (type === "PATCH_ACK") {
      const seq = typeof msg.current_seq === "number" ? msg.current_seq : this.room.lastSeq;
      const gcHorizonSeq =
        typeof msg.gc_horizon_seq === "number"
          ? msg.gc_horizon_seq
          : this.room.gcHorizonSeq;
      const serverNowMs =
        typeof msg.server_now_ms === "number" ? msg.server_now_ms : Date.now();
      this.clock.calibrateFromServer(serverNowMs);
      if (seq > this.room.lastSeq) {
        this.room.lastSeq = seq;
      }
      this.room.gcHorizonSeq = gcHorizonSeq;
      await putSavedRoom({ ...this.room });

      if (this.pendingAck) {
        const waiter = this.pendingAck;
        this.pendingAck = null;
        waiter.resolve({ ok: true });
      }
      return;
    }

    if (type === "CLOCK_SKEW_ERROR") {
      const serverNowMs =
        typeof msg.server_now_ms === "number" ? msg.server_now_ms : Date.now();
      if (this.pendingAck) {
        const waiter = this.pendingAck;
        this.pendingAck = null;
        waiter.resolve({ ok: false, clockSkewServerNowMs: serverNowMs });
      }
      return;
    }

    if (type === "ADMIN_OK") {
      const hasPin = Boolean(msg.has_pin);
      this.room.hasPin = hasPin;
      await putSavedRoom({ ...this.room });
      this.emitStatus({ hasPin });
    }
  }

  private async applyLocalMutations(
    mutations: QueuedMutation[],
  ): Promise<DecryptedRoomItem[]> {
    if (!this.keys || !this.clock) await this.init();

    const localEntries = await getRoomEncryptedEntries(this.room.roomId);
    const entryMap = new Map(localEntries.map((e) => [e.entry_id, e]));

    // Encrypt each mutation locally so IndexedDB stores only ciphertext in roomEntries.
    for (const mutation of mutations) {
      await enqueueMutation(mutation);
      const { patch } = await encryptQueuedMutation(this.keys!.encKey, mutation);
      const existing = entryMap.get(patch.entry_id);
      const { entry } = applyEncryptedPatchToEntry(existing, patch);
      entryMap.set(patch.entry_id, entry);
      await putRoomEncryptedEntry(this.room.roomId, entry);
    }

    const queue = await getQueuedMutations(this.room.roomId);
    this.emitStatus({ pendingCount: queue.length });

    const items = await loadDecryptedRoomItems(
      this.room.roomId,
      this.keys!.encKey,
    );
    this.callbacks.onItemsChanged?.(items);

    void this.flushQueue();
    return items;
  }

  async flushQueue(): Promise<boolean> {
    if (this.isFlushing || !this.keys || !this.clock) return false;
    const queue = await getQueuedMutations(this.room.roomId);
    if (queue.length === 0) {
      this.emitStatus({ pendingCount: 0 });
      return true;
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.emitStatus({ pendingCount: queue.length });
      return false;
    }
    if (this.status.connectionStatus !== "synced") {
      return false;
    }

    this.isFlushing = true;
    try {
      const originalIds = queue.map((m) => m.id);
      const result = await flushMutationsWithClockSkewRetry({
        mutations: queue,
        encKey: this.keys.encKey,
        clock: this.clock,
        sendPatches: (patches) =>
          new Promise((resolve) => {
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
              resolve({ ok: false });
              return;
            }
            this.pendingAck = { resolve };
            this.ws.send(JSON.stringify({ type: "PATCH", patches }));
          }),
      });

      if (result.remainingQueue.length === 0) {
        // Re-encrypted patches succeeded; update local encrypted snapshots too.
        const localEntries = await getRoomEncryptedEntries(this.room.roomId);
        const entryMap = new Map(localEntries.map((e) => [e.entry_id, e]));
        for (const patch of result.sentPatches) {
          const { entry, applied } = applyEncryptedPatchToEntry(
            entryMap.get(patch.entry_id),
            patch,
          );
          if (applied) {
            entryMap.set(patch.entry_id, entry);
            await putRoomEncryptedEntry(this.room.roomId, entry);
          }
        }
        await removeQueuedMutations(originalIds);
        this.emitStatus({ pendingCount: 0, lastSyncedAtMs: Date.now() });
        const items = await loadDecryptedRoomItems(
          this.room.roomId,
          this.keys.encKey,
        );
        this.callbacks.onItemsChanged?.(items);
        return true;
      }

      await replaceQueuedMutations(result.remainingQueue);
      this.emitStatus({ pendingCount: result.remainingQueue.length });
      return false;
    } finally {
      this.isFlushing = false;
    }
  }

  async hydrateDemoItemLocalOnly(params: {
    kind: RoomEntryKind;
    title: string;
    qtyNote?: string;
    linkUrl?: string;
    state: RoomItemState;
    member: LocalMemberProfile;
    claimedMember?: LocalMemberProfile;
    now?: number;
  }): Promise<{ entryId: string; items: DecryptedRoomItem[] }> {
    if (!this.keys || !this.clock) await this.init();
    const now = params.now ?? this.clock!.calibratedNowMs();
    const entryId = `demo-${now}-${Math.random().toString(36).slice(2, 8)}`;

    const titlePayload: RoomTitlePayload = { title: params.title.trim() };
    const metaPayload: RoomMetaPayload = {
      ...(params.qtyNote?.trim() ? { qty_note: params.qtyNote.trim() } : {}),
      ...(params.linkUrl?.trim() ? { link_url: params.linkUrl.trim() } : {}),
      added_by_id: params.member.id,
      added_by_name: params.member.displayName,
      added_by_color: params.member.avatarColorToken,
    };
    const actor = params.claimedMember ?? params.member;
    const statePayload: RoomStatePayload = {
      state: params.state,
      ...(params.state !== "open"
        ? {
            claimed_by_id: actor.id,
            claimed_by_name: actor.displayName,
            claimed_by_color: actor.avatarColorToken,
          }
        : {}),
      updated_at_ms: now,
    };

    const mutations: QueuedMutation[] = [
      {
        id: `demo-q-${entryId}-title`,
        roomId: this.room.roomId,
        entryId,
        kind: params.kind,
        fieldName: "enc_title",
        plaintext: JSON.stringify(titlePayload),
        fieldHlc: this.clock!.tick(),
        retryCount: 0,
        createdAt: now,
      },
      {
        id: `demo-q-${entryId}-meta`,
        roomId: this.room.roomId,
        entryId,
        kind: params.kind,
        fieldName: "enc_meta",
        plaintext: JSON.stringify(metaPayload),
        fieldHlc: this.clock!.tick(),
        retryCount: 0,
        createdAt: now,
      },
      {
        id: `demo-q-${entryId}-state`,
        roomId: this.room.roomId,
        entryId,
        kind: params.kind,
        fieldName: "enc_state",
        plaintext: JSON.stringify(statePayload),
        fieldHlc: this.clock!.tick(),
        retryCount: 0,
        createdAt: now,
      },
    ];

    const localEntries = await getRoomEncryptedEntries(this.room.roomId);
    const entryMap = new Map(localEntries.map((e) => [e.entry_id, e]));

    // Write encrypted demo snapshot directly WITHOUT enqueueing offline HLC mutations (P0-4).
    for (const mutation of mutations) {
      const { patch } = await encryptQueuedMutation(this.keys!.encKey, mutation);
      const { entry } = applyEncryptedPatchToEntry(
        entryMap.get(patch.entry_id),
        patch,
      );
      entryMap.set(patch.entry_id, entry);
      await putRoomEncryptedEntry(this.room.roomId, entry);
    }

    const items = await loadDecryptedRoomItems(
      this.room.roomId,
      this.keys!.encKey,
    );
    this.callbacks.onItemsChanged?.(items);
    return { entryId, items };
  }

  async addItem(params: {
    kind: RoomEntryKind;
    title: string;
    qtyNote?: string;
    linkUrl?: string;
    member: LocalMemberProfile;
  }): Promise<{ entryId: string; items: DecryptedRoomItem[] }> {
    if (!this.clock) await this.init();
    const now = this.clock!.calibratedNowMs();
    const entryId = `item-${now}-${Math.random().toString(36).slice(2, 8)}`;

    const titlePayload: RoomTitlePayload = { title: params.title.trim() };
    const metaPayload: RoomMetaPayload = {
      ...(params.qtyNote?.trim() ? { qty_note: params.qtyNote.trim() } : {}),
      ...(params.linkUrl?.trim() ? { link_url: params.linkUrl.trim() } : {}),
      added_by_id: params.member.id,
      added_by_name: params.member.displayName,
      added_by_color: params.member.avatarColorToken,
    };
    const statePayload: RoomStatePayload = {
      state: "open",
      updated_at_ms: now,
    };

    const mutations: QueuedMutation[] = [
      {
        id: `q-${entryId}-title`,
        roomId: this.room.roomId,
        entryId,
        kind: params.kind,
        fieldName: "enc_title",
        plaintext: JSON.stringify(titlePayload),
        fieldHlc: this.clock!.tick(),
        retryCount: 0,
        createdAt: now,
      },
      {
        id: `q-${entryId}-meta`,
        roomId: this.room.roomId,
        entryId,
        kind: params.kind,
        fieldName: "enc_meta",
        plaintext: JSON.stringify(metaPayload),
        fieldHlc: this.clock!.tick(),
        retryCount: 0,
        createdAt: now,
      },
      {
        id: `q-${entryId}-state`,
        roomId: this.room.roomId,
        entryId,
        kind: params.kind,
        fieldName: "enc_state",
        plaintext: JSON.stringify(statePayload),
        fieldHlc: this.clock!.tick(),
        retryCount: 0,
        createdAt: now,
      },
    ];

    const items = await this.applyLocalMutations(mutations);
    return { entryId, items };
  }

  async updateItemMeta(params: {
    item: DecryptedRoomItem;
    qtyNote?: string;
    linkUrl?: string;
  }): Promise<DecryptedRoomItem[]> {
    if (!this.clock) await this.init();
    const now = this.clock!.calibratedNowMs();
    const metaPayload: RoomMetaPayload = {
      ...(params.qtyNote?.trim() ? { qty_note: params.qtyNote.trim() } : {}),
      ...(params.linkUrl?.trim() ? { link_url: params.linkUrl.trim() } : {}),
      added_by_id: params.item.addedById,
      added_by_name: params.item.addedByName,
      added_by_color: params.item.addedByColor,
    };
    return this.applyFieldMutation(
      params.item.entryId,
      params.item.kind,
      "enc_meta",
      JSON.stringify(metaPayload),
      now,
    );
  }

  async updateItemState(params: {
    item: DecryptedRoomItem;
    nextState: RoomItemState;
    member: LocalMemberProfile;
  }): Promise<DecryptedRoomItem[]> {
    if (!this.clock) await this.init();
    const now = this.clock!.calibratedNowMs();
    const statePayload: RoomStatePayload = {
      state: params.nextState,
      ...(params.nextState !== "open"
        ? {
            claimed_by_id: params.member.id,
            claimed_by_name: params.member.displayName,
            claimed_by_color: params.member.avatarColorToken,
          }
        : {}),
      updated_at_ms: now,
    };
    return this.applyFieldMutation(
      params.item.entryId,
      params.item.kind,
      "enc_state",
      JSON.stringify(statePayload),
      now,
    );
  }

  async setItemDeleted(params: {
    item: DecryptedRoomItem;
    deleted: boolean;
    member: LocalMemberProfile;
  }): Promise<DecryptedRoomItem[]> {
    if (!this.clock) await this.init();
    const now = this.clock!.calibratedNowMs();
    const deletedPayload: RoomDeletedPayload = params.deleted
      ? {
          deleted: true,
          deleted_by_id: params.member.id,
          deleted_by_name: params.member.displayName,
          deleted_at_ms: now,
        }
      : { deleted: false };
    return this.applyFieldMutation(
      params.item.entryId,
      params.item.kind,
      "enc_deleted",
      JSON.stringify(deletedPayload),
      now,
    );
  }

  updatePin(newPin: string | null): boolean {
    if (
      !this.ws ||
      this.ws.readyState !== WebSocket.OPEN ||
      !this.room.adminToken
    ) {
      return false;
    }
    this.ws.send(
      JSON.stringify({
        type: "ADMIN_UPDATE_PIN",
        adminToken: this.room.adminToken,
        newPin,
      }),
    );
    return true;
  }

  private async applyFieldMutation(
    entryId: string,
    kind: RoomEntryKind,
    fieldName: RoomFieldName,
    plaintext: string,
    now: number,
  ): Promise<DecryptedRoomItem[]> {
    const fieldHlc = this.clock!.tick();
    const mutation: QueuedMutation = {
      id: `q-${entryId}-${fieldName}-${fieldHlc}`,
      roomId: this.room.roomId,
      entryId,
      kind,
      fieldName,
      plaintext,
      fieldHlc,
      retryCount: 0,
      createdAt: now,
    };
    return this.applyLocalMutations([mutation]);
  }

  private disconnectSocketOnly(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      try {
        sock.close(1000, "Client closing");
      } catch {
        // Ignore already-closed sockets.
      }
    }
  }

  destroy(): void {
    this.isClosed = true;
    this.disconnectSocketOnly();
  }
}

/**
 * Encrypts a `SharedAirlockCard`-approved voice action and dispatches it to the
 * active E2EE household room (or queues cleanly offline in IndexedDB).
 */
export async function dispatchAirlockActionToRoom(
  action: ParsedVoiceAction,
): Promise<{
  roomId: string;
  roomName: string;
  entryId: string;
  status: "synced" | "queued";
}> {
  const room = await ensureActiveRoom();
  const existingProfile = await getLocalMemberProfile();
  const member: LocalMemberProfile = existingProfile ?? {
    id: "default",
    displayName: "You",
    avatarColorToken: "terracotta",
    updatedAt: Date.now(),
  };

  const session = new RoomSyncSession(room);
  await session.init();

  const { entryId } = await session.addItem({
    kind: "check_item",
    title: action.item ?? action.title,
    qtyNote: action.quantity,
    member,
  });

  // Cleanly close temporary dispatch session; live SharedRoomScreen reloads from IndexedDB.
  const status = session.getStatus().connectionStatus === "synced" ? "synced" : "queued";
  session.destroy();

  return {
    roomId: room.roomId,
    roomName: room.name,
    entryId,
    status,
  };
}
