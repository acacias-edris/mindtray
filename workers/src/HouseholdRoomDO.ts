import { DurableObject } from "cloudflare:workers";
import { isAllowedMindTrayOrigin } from "./icsProxy";
import {
  DELTA_LOG_RETENTION,
  MAX_PATCH_BATCH_SIZE,
  PIN_PATTERN,
  compareFixedHlc,
  evaluatePinAttempt,
  generatePinSalt,
  hasQueryAuthLeak,
  hashRoomPin,
  sha256HexServer,
  shouldSendFullSnapshot,
  timingSafeEqualStrings,
  validateFutureClock,
  validateIncomingPatch,
  type IncomingPatch,
  type RoomEntryRow,
  type RoomMetaState,
  type WireFieldName,
} from "./roomProtocol";

type RoomMetaSqlRow = RoomMetaState & Record<string, SqlStorageValue>;
type RoomEntrySqlRow = RoomEntryRow & Record<string, SqlStorageValue>;

export interface Env {
  HOUSEHOLD_ROOM: DurableObjectNamespace<HouseholdRoomDO>;
  ALLOWED_ORIGIN?: string;
  ICS_PROXY_TOKEN?: string;
}

interface SocketAttachment {
  authenticated: boolean;
  peerId: string;
  joinedAt: number;
}

interface AuthMessage {
  type: "AUTH";
  authToken?: string;
  pin?: string;
  last_seq?: number;
  adminToken?: string;
  init?: {
    admin_token_hash?: string;
    pin?: string;
  };
}

interface PatchMessage {
  type: "PATCH";
  patches?: unknown[];
}

interface AdminUpdatePinMessage {
  type: "ADMIN_UPDATE_PIN";
  adminToken?: string;
  newPin?: string | null;
}

const FIELD_SQL_COLUMNS: Record<
  WireFieldName,
  { value: string; iv: string; hlc: string }
> = {
  enc_title: { value: "enc_title", iv: "enc_title_iv", hlc: "enc_title_hlc" },
  enc_meta: { value: "enc_meta", iv: "enc_meta_iv", hlc: "enc_meta_hlc" },
  enc_state: { value: "enc_state", iv: "enc_state_iv", hlc: "enc_state_hlc" },
  enc_deleted: {
    value: "enc_deleted",
    iv: "enc_deleted_iv",
    hlc: "enc_deleted_hlc",
  },
};

export class HouseholdRoomDO extends DurableObject<Env> {
  // Serializes AUTH/PIN verification per room instance to prevent parallel
  // brute-force races across the async `hashRoomPin` await boundary (P0-1).
  private authQueue: Promise<void> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Zero-duration-charge keepalive ping/pong while hibernated.
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong"),
    );
    this.initSchema();
  }

  private initSchema(): void {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS room_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        auth_token_hash TEXT NOT NULL,
        admin_token_hash TEXT,
        pin_hash TEXT,
        pin_salt TEXT,
        pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
        pin_locked_until_ms INTEGER NOT NULL DEFAULT 0,
        current_seq INTEGER NOT NULL DEFAULT 0,
        gc_horizon_seq INTEGER NOT NULL DEFAULT 0,
        created_at_ms INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS room_entries (
        entry_id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        enc_title TEXT,
        enc_title_iv TEXT,
        enc_title_hlc TEXT,
        enc_meta TEXT,
        enc_meta_iv TEXT,
        enc_meta_hlc TEXT,
        enc_state TEXT,
        enc_state_iv TEXT,
        enc_state_hlc TEXT,
        enc_deleted TEXT,
        enc_deleted_iv TEXT,
        enc_deleted_hlc TEXT,
        seq INTEGER NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_room_entries_seq ON room_entries(seq);

      CREATE TABLE IF NOT EXISTS room_delta_log (
        seq INTEGER PRIMARY KEY,
        entry_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        field_name TEXT NOT NULL,
        ciphertext TEXT NOT NULL,
        iv TEXT NOT NULL,
        field_hlc TEXT NOT NULL,
        updated_at_ms INTEGER NOT NULL
      );
    `);
  }

  private readMeta(): RoomMetaState | null {
    const rows = this.ctx.storage.sql
      .exec<RoomMetaSqlRow>(
        `SELECT
          auth_token_hash,
          admin_token_hash,
          pin_hash,
          pin_salt,
          pin_failed_attempts,
          pin_locked_until_ms,
          current_seq,
          gc_horizon_seq,
          created_at_ms
        FROM room_meta
        WHERE id = 1`,
      )
      .toArray();
    return rows[0] ?? null;
  }

  private readEntries(sinceSeq?: number): RoomEntryRow[] {
    if (sinceSeq === undefined) {
      return this.ctx.storage.sql
        .exec<RoomEntrySqlRow>(
          `SELECT * FROM room_entries ORDER BY seq ASC`,
        )
        .toArray();
    }
    return this.ctx.storage.sql
      .exec<RoomEntrySqlRow>(
        `SELECT * FROM room_entries WHERE seq > ? ORDER BY seq ASC`,
        sinceSeq,
      )
      .toArray();
  }

  async fetch(request: Request): Promise<Response> {
    const requestOrigin = request.headers.get("Origin");
    if (
      requestOrigin &&
      !isAllowedMindTrayOrigin(requestOrigin, this.env.ALLOWED_ORIGIN)
    ) {
      return new Response(
        JSON.stringify({
          error: "Origin is not permitted for room sync.",
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      );
    }

    const url = new URL(request.url);

    // Security Invariant 3: Never read or accept auth tokens in query strings.
    if (hasQueryAuthLeak(url)) {
      return new Response(
        JSON.stringify({
          error: "Auth tokens and PINs must be sent in the first WS AUTH frame, never in query strings.",
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    }

    if ((request.headers.get("Upgrade") ?? "").toLowerCase() !== "websocket") {
      return new Response("Expected WebSocket upgrade", { status: 426 });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const attachment: SocketAttachment = {
      authenticated: false,
      peerId: crypto.randomUUID(),
      joinedAt: Date.now(),
    };

    // Mandatory WebSocket Hibernation API (never call server.accept()).
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(
    ws: WebSocket,
    message: string | ArrayBuffer,
  ): Promise<void> {
    const attachment = (ws.deserializeAttachment() ?? {
      authenticated: false,
      peerId: crypto.randomUUID(),
      joinedAt: Date.now(),
    }) as SocketAttachment;

    if (typeof message !== "string") {
      ws.close(4001, "Expected JSON text frame");
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(message);
    } catch {
      ws.close(4001, "Malformed JSON frame");
      return;
    }

    if (!parsed || typeof parsed !== "object") {
      ws.close(4001, "Invalid frame");
      return;
    }

    const msgType = (parsed as { type?: unknown }).type;

    if (!attachment.authenticated) {
      if (msgType !== "AUTH") {
        ws.close(4001, "AUTH frame required first");
        return;
      }
      await this.handleAuth(ws, attachment, parsed as AuthMessage);
      return;
    }

    if (msgType === "PATCH") {
      this.handlePatch(ws, parsed as PatchMessage);
      return;
    }

    if (msgType === "ADMIN_UPDATE_PIN") {
      await this.handleAdminUpdatePin(ws, parsed as AdminUpdatePinMessage);
      return;
    }

    ws.send(
      JSON.stringify({
        type: "ERROR",
        code: "UNKNOWN_FRAME",
        message: "Unsupported message type.",
      }),
    );
  }

  async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
  ): Promise<void> {
    ws.close(code, reason);
  }

  private async handleAuth(
    ws: WebSocket,
    attachment: SocketAttachment,
    msg: AuthMessage,
  ): Promise<void> {
    const nowMs = Date.now();
    const authToken = msg.authToken;

    if (typeof authToken !== "string" || authToken.length < 32) {
      ws.send(
        JSON.stringify({ type: "AUTH_ERROR", code: "INVALID_AUTH_TOKEN" }),
      );
      ws.close(4001, "Invalid auth token");
      return;
    }

    const incomingAuthHash = await sha256HexServer(authToken);
    let meta = this.readMeta();

    // First client initializes the room (TOFU). No plaintext or seed ever touches server.
    if (!meta) {
      const adminTokenHash =
        typeof msg.init?.admin_token_hash === "string" &&
        /^[0-9a-f]{64}$/.test(msg.init.admin_token_hash)
          ? msg.init.admin_token_hash
          : null;

      let pinHash: string | null = null;
      let pinSalt: string | null = null;
      if (typeof msg.init?.pin === "string" && msg.init.pin.length > 0) {
        if (!PIN_PATTERN.test(msg.init.pin)) {
          ws.send(
            JSON.stringify({ type: "AUTH_ERROR", code: "INVALID_PIN_FORMAT" }),
          );
          ws.close(4001, "Invalid PIN format");
          return;
        }
        pinSalt = generatePinSalt();
        pinHash = await hashRoomPin(msg.init.pin, pinSalt);
      }

      this.ctx.storage.sql.exec(
        `INSERT INTO room_meta (
          id, auth_token_hash, admin_token_hash, pin_hash, pin_salt,
          pin_failed_attempts, pin_locked_until_ms, current_seq, gc_horizon_seq, created_at_ms
        ) VALUES (1, ?, ?, ?, ?, 0, 0, 0, 0, ?)`,
        incomingAuthHash,
        adminTokenHash,
        pinHash,
        pinSalt,
        nowMs,
      );
      meta = this.readMeta();
    }

    if (!meta || !timingSafeEqualStrings(incomingAuthHash, meta.auth_token_hash)) {
      ws.send(
        JSON.stringify({ type: "AUTH_ERROR", code: "INVALID_AUTH_TOKEN" }),
      );
      ws.close(4001, "Authentication failed");
      return;
    }

    // Security Invariant 2: Serialize optional 4-digit PIN verification and
    // 5-try exponential lockout updates per room instance BEFORE releasing any
    // ciphertext, preventing parallel WS AUTH frames from racing the counter.
    if (meta.pin_hash && meta.pin_salt) {
      const pinGateOutcome = await this.runSerializedAuth(async () => {
        const latestMeta = this.readMeta();
        if (!latestMeta || !latestMeta.pin_hash || !latestMeta.pin_salt) {
          return {
            ok: true as const,
            failedAttempts: 0,
            lockedUntilMs: 0,
            retryAfterMs: 0,
          };
        }
        const checkNowMs = Date.now();
        const pinCheck = await evaluatePinAttempt({
          meta: latestMeta,
          candidatePin: msg.pin,
          nowMs: checkNowMs,
        });

        this.ctx.storage.transactionSync(() => {
          this.ctx.storage.sql.exec(
            `UPDATE room_meta
             SET pin_failed_attempts = ?, pin_locked_until_ms = ?
             WHERE id = 1`,
            pinCheck.failedAttempts,
            pinCheck.lockedUntilMs,
          );
        });

        return pinCheck;
      });

      if (!pinGateOutcome.ok) {
        ws.send(
          JSON.stringify({
            type: "AUTH_ERROR",
            code: pinGateOutcome.code,
            failed_attempts: pinGateOutcome.failedAttempts,
            retry_after_ms: pinGateOutcome.retryAfterMs,
          }),
        );
        ws.close(4001, "PIN verification failed");
        return;
      }
    }

    attachment.authenticated = true;
    ws.serializeAttachment(attachment);

    // Security Invariant 5: Return `server_now_ms` & `gc_horizon_seq` in SYNC_OK.
    // Fall back to full snapshot if `last_seq < gc_horizon_seq`.
    const sendSnapshot = shouldSendFullSnapshot(
      msg.last_seq,
      meta.gc_horizon_seq,
    );
    const entries = sendSnapshot
      ? this.readEntries()
      : this.readEntries(msg.last_seq);

    ws.send(
      JSON.stringify({
        type: "SYNC_OK",
        server_now_ms: nowMs,
        current_seq: meta.current_seq,
        gc_horizon_seq: meta.gc_horizon_seq,
        has_pin: Boolean(meta.pin_hash),
        mode: sendSnapshot ? "snapshot" : "delta",
        entries,
      }),
    );
  }

  private runSerializedAuth<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.authQueue.then(fn, fn);
    this.authQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private handlePatch(ws: WebSocket, msg: PatchMessage): void {
    const rawPatches = Array.isArray(msg.patches) ? msg.patches : [];
    if (rawPatches.length > MAX_PATCH_BATCH_SIZE) {
      ws.send(
        JSON.stringify({
          type: "ERROR",
          code: "BATCH_TOO_LARGE",
          max_batch_size: MAX_PATCH_BATCH_SIZE,
        }),
      );
      return;
    }
    const serverNowMs = Date.now();

    const validPatches: IncomingPatch[] = [];
    for (const raw of rawPatches) {
      const validated = validateIncomingPatch(raw);
      if (!validated) continue;

      // Reject future-skewed device clocks (> server + 60s) with CLOCK_SKEW_ERROR.
      const clockCheck = validateFutureClock(validated.field_hlc, serverNowMs);
      if (!clockCheck.ok) {
        ws.send(
          JSON.stringify({
            type: "CLOCK_SKEW_ERROR",
            server_now_ms: serverNowMs,
            rejected: {
              entry_id: validated.entry_id,
              field_name: validated.field_name,
              field_hlc: validated.field_hlc,
            },
          }),
        );
        return;
      }

      validPatches.push(validated);
    }

    if (validPatches.length === 0) {
      const meta = this.readMeta();
      ws.send(
        JSON.stringify({
          type: "PATCH_ACK",
          server_now_ms: serverNowMs,
          current_seq: meta?.current_seq ?? 0,
          gc_horizon_seq: meta?.gc_horizon_seq ?? 0,
          accepted_count: 0,
          skipped_count: rawPatches.length,
        }),
      );
      return;
    }

    // Single synchronous SQLite transaction for atomic per-field HLC merge.
    const txResult = this.ctx.storage.transactionSync(() => {
      const meta = this.readMeta();
      if (!meta) {
        throw new Error("Room metadata missing");
      }

      let currentSeq = meta.current_seq;
      let gcHorizonSeq = meta.gc_horizon_seq;
      const accepted: IncomingPatch[] = [];
      let skippedCount = 0;

      for (const patch of validPatches) {
        const cols = FIELD_SQL_COLUMNS[patch.field_name];
        const existingRows = this.ctx.storage.sql
          .exec<RoomEntrySqlRow>(
            `SELECT * FROM room_entries WHERE entry_id = ?`,
            patch.entry_id,
          )
          .toArray();
        const existing = existingRows[0];

        if (existing) {
          // Reject kind swaps for an existing entry_id (AAD invariant reinforcement).
          if (existing.kind !== patch.kind) {
            skippedCount += 1;
            continue;
          }

          const existingHlc = existing[cols.hlc as keyof RoomEntryRow] as
            | string
            | null;
          if (existingHlc && compareFixedHlc(patch.field_hlc, existingHlc) <= 0) {
            skippedCount += 1;
            continue;
          }

          currentSeq += 1;
          this.ctx.storage.sql.exec(
            `UPDATE room_entries
             SET ${cols.value} = ?, ${cols.iv} = ?, ${cols.hlc} = ?, seq = ?, updated_at_ms = ?
             WHERE entry_id = ?`,
            patch.ciphertext,
            patch.iv,
            patch.field_hlc,
            currentSeq,
            serverNowMs,
            patch.entry_id,
          );
        } else {
          currentSeq += 1;
          this.ctx.storage.sql.exec(
            `INSERT INTO room_entries (entry_id, kind, ${cols.value}, ${cols.iv}, ${cols.hlc}, seq, updated_at_ms)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            patch.entry_id,
            patch.kind,
            patch.ciphertext,
            patch.iv,
            patch.field_hlc,
            currentSeq,
            serverNowMs,
          );
        }

        this.ctx.storage.sql.exec(
          `INSERT INTO room_delta_log (seq, entry_id, kind, field_name, ciphertext, iv, field_hlc, updated_at_ms)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          currentSeq,
          patch.entry_id,
          patch.kind,
          patch.field_name,
          patch.ciphertext,
          patch.iv,
          patch.field_hlc,
          serverNowMs,
        );

        accepted.push(patch);
      }

      // Prune old delta log entries and advance gc_horizon_seq if exceeded.
      if (currentSeq - gcHorizonSeq > DELTA_LOG_RETENTION) {
        const nextHorizon = currentSeq - DELTA_LOG_RETENTION;
        this.ctx.storage.sql.exec(
          `DELETE FROM room_delta_log WHERE seq < ?`,
          nextHorizon,
        );
        gcHorizonSeq = nextHorizon;
      }

      this.ctx.storage.sql.exec(
        `UPDATE room_meta SET current_seq = ?, gc_horizon_seq = ? WHERE id = 1`,
        currentSeq,
        gcHorizonSeq,
      );

      return { currentSeq, gcHorizonSeq, accepted, skippedCount };
    });

    ws.send(
      JSON.stringify({
        type: "PATCH_ACK",
        server_now_ms: serverNowMs,
        current_seq: txResult.currentSeq,
        gc_horizon_seq: txResult.gcHorizonSeq,
        accepted_count: txResult.accepted.length,
        skipped_count: txResult.skippedCount,
      }),
    );

    if (txResult.accepted.length > 0) {
      const broadcastPayload = JSON.stringify({
        type: "DELTA",
        seq: txResult.currentSeq,
        server_now_ms: serverNowMs,
        patches: txResult.accepted,
      });

      for (const peer of this.ctx.getWebSockets()) {
        if (peer === ws) continue;
        const peerAtt = peer.deserializeAttachment() as SocketAttachment | null;
        if (peerAtt?.authenticated) {
          peer.send(broadcastPayload);
        }
      }
    }
  }

  private async handleAdminUpdatePin(
    ws: WebSocket,
    msg: AdminUpdatePinMessage,
  ): Promise<void> {
    const meta = this.readMeta();
    if (!meta || !meta.admin_token_hash) {
      ws.send(
        JSON.stringify({ type: "ADMIN_ERROR", code: "ADMIN_NOT_CONFIGURED" }),
      );
      return;
    }

    if (typeof msg.adminToken !== "string" || msg.adminToken.length < 16) {
      ws.send(JSON.stringify({ type: "ADMIN_ERROR", code: "UNAUTHORIZED" }));
      return;
    }

    const candidateHash = await sha256HexServer(msg.adminToken);
    if (!timingSafeEqualStrings(candidateHash, meta.admin_token_hash)) {
      ws.send(JSON.stringify({ type: "ADMIN_ERROR", code: "UNAUTHORIZED" }));
      return;
    }

    if (msg.newPin === null || msg.newPin === "") {
      this.ctx.storage.sql.exec(
        `UPDATE room_meta
         SET pin_hash = NULL, pin_salt = NULL, pin_failed_attempts = 0, pin_locked_until_ms = 0
         WHERE id = 1`,
      );
      ws.send(JSON.stringify({ type: "ADMIN_OK", has_pin: false }));
      return;
    }

    if (typeof msg.newPin !== "string" || !PIN_PATTERN.test(msg.newPin)) {
      ws.send(
        JSON.stringify({ type: "ADMIN_ERROR", code: "INVALID_PIN_FORMAT" }),
      );
      return;
    }

    const nextSalt = generatePinSalt();
    const nextHash = await hashRoomPin(msg.newPin, nextSalt);
    this.ctx.storage.sql.exec(
      `UPDATE room_meta
       SET pin_hash = ?, pin_salt = ?, pin_failed_attempts = 0, pin_locked_until_ms = 0
       WHERE id = 1`,
      nextHash,
      nextSalt,
    );
    ws.send(JSON.stringify({ type: "ADMIN_OK", has_pin: true }));
  }
}
