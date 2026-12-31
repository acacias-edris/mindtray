import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildFieldAadString,
  buildRoomShareUrl,
  decryptRoomField,
  decryptRoomJsonField,
  deriveRoomKeys,
  encryptRoomField,
  encryptRoomJsonField,
  generateAdminToken,
  generateRoomId,
  generateRoomSeed,
  parseRoomLocation,
  parseRoomShareUrl,
  sanitizeExternalLink,
  sha256Hex,
  type RoomMetaPayload,
  type RoomStatePayload,
} from "../src/lib/cryptoRoom";
import {
  HlcClock,
  applyEncryptedPatchToEntry,
  clearRoomsDb,
  compareHlc,
  flushMutationsWithClockSkewRetry,
  formatHlc,
  isValidHlc,
  parseHlc,
  type QueuedMutation,
  type RoomEncryptedEntry,
  type RoomPatchWire,
} from "../src/lib/hlc";
import { encodeQrMatrix } from "../src/lib/qrCode";
import {
  handleIcsProxyRequest,
  isAllowedMindTrayOrigin,
  isBlockedIp,
  validateIcsProxyUrl,
} from "../workers/src/icsProxy";
import { resolveSyncWebSocketUrl } from "../src/lib/roomSync";
import {
  MAX_PATCH_BATCH_SIZE,
  computePinLockoutDurationMs,
  evaluatePinAttempt,
  generatePinSalt,
  hasQueryAuthLeak,
  hashRoomPin,
  shouldSendFullSnapshot,
  timingSafeEqualStrings,
  validateFutureClock,
  validateIncomingPatch,
} from "../workers/src/roomProtocol";

describe("M4 Crypto Engine — Pure Seed HKDF & Kind-Bound AAD", () => {
  it("derives isolated AES-256-GCM encKey and authToken purely from seed", async () => {
    const seedA = generateRoomSeed();
    const seedB = generateRoomSeed();
    expect(seedA).not.toBe(seedB);

    const keysA1 = await deriveRoomKeys(seedA);
    const keysA2 = await deriveRoomKeys(`#${seedA}`);
    const keysB = await deriveRoomKeys(seedB);

    // Deterministic for identical seed (with or without leading `#`)
    expect(keysA1.authToken).toBe(keysA2.authToken);
    expect(keysA1.authTokenHash).toBe(keysA2.authTokenHash);
    // Isolated across different seeds
    expect(keysA1.authToken).not.toBe(keysB.authToken);
    expect(keysA1.encKey.extractable).toBe(false);
    expect(keysA1.encKey.algorithm).toMatchObject({
      name: "AES-GCM",
      length: 256,
    });
    // authToken is NEVER the raw seed
    expect(keysA1.authToken).not.toBe(seedA);
    expect(keysA1.authTokenHash).toBe(await sha256Hex(keysA1.authToken));
  });

  it("rejects seeds shorter than 128 bits", async () => {
    // 8 bytes = 64 bits (valid base64url, too short for 128-bit room seed)
    await expect(deriveRoomKeys("AQIDBAUGBwg")).rejects.toThrow(/128 bits/i);
    // Invalid base64url length (5 chars)
    await expect(deriveRoomKeys("short")).rejects.toThrow(/base64url/i);
  });

  it("uses exact kind-bound AAD and unique 96-bit random IVs per encryption", async () => {
    const seed = generateRoomSeed();
    const { encKey } = await deriveRoomKeys(seed);
    const roomId = generateRoomId();
    const entryId = "item-101";
    const hlc = formatHlc(1766328000000, 0, "node0001");

    const aadParams = {
      roomId,
      entryId,
      kind: "check_item" as const,
      fieldName: "enc_title" as const,
      fieldHlc: hlc,
    };

    expect(buildFieldAadString(aadParams)).toBe(
      `${roomId}:${entryId}:check_item:enc_title:${hlc}`,
    );

    const enc1 = await encryptRoomField(encKey, aadParams, "5 kg Atta");
    const enc2 = await encryptRoomField(encKey, aadParams, "5 kg Atta");

    // Unique 96-bit random IV every single time
    expect(enc1.iv).not.toBe(enc2.iv);
    expect(enc1.ciphertext).not.toBe(enc2.ciphertext);

    // Valid round-trip
    expect(await decryptRoomField(encKey, aadParams, enc1)).toBe("5 kg Atta");
  });

  it("rejects ciphertext tamper, IV tamper, field/hlc/room mismatch, and kind swaps", async () => {
    const { encKey } = await deriveRoomKeys(generateRoomSeed());
    const otherKeys = await deriveRoomKeys(generateRoomSeed());
    const roomId = generateRoomId();
    const hlc = formatHlc(1766328000000, 1, "aaaa1111");

    const baseAad = {
      roomId,
      entryId: "entry-42",
      kind: "check_item" as const,
      fieldName: "enc_title" as const,
      fieldHlc: hlc,
    };

    const envelope = await encryptRoomField(encKey, baseAad, "Amul Butter");

    // 1. Kind-swap attack (`check_item` -> `wish_request`) MUST fail
    await expect(
      decryptRoomField(encKey, { ...baseAad, kind: "wish_request" }, envelope),
    ).rejects.toThrow();

    // 2. Field-name swap (`enc_title` -> `enc_meta`) MUST fail
    await expect(
      decryptRoomField(encKey, { ...baseAad, fieldName: "enc_meta" }, envelope),
    ).rejects.toThrow();

    // 3. HLC tamper MUST fail
    await expect(
      decryptRoomField(
        encKey,
        { ...baseAad, fieldHlc: formatHlc(1766328000001, 0, "aaaa1111") },
        envelope,
      ),
    ).rejects.toThrow();

    // 4. Entry ID swap MUST fail
    await expect(
      decryptRoomField(encKey, { ...baseAad, entryId: "entry-99" }, envelope),
    ).rejects.toThrow();

    // 5. Room ID swap MUST fail
    await expect(
      decryptRoomField(encKey, { ...baseAad, roomId: generateRoomId() }, envelope),
    ).rejects.toThrow();

    // 6. Wrong key MUST fail
    await expect(
      decryptRoomField(otherKeys.encKey, baseAad, envelope),
    ).rejects.toThrow();

    // 7. Ciphertext bit flip MUST fail
    const flippedChar = envelope.ciphertext[0] === "A" ? "B" : "A";
    await expect(
      decryptRoomField(encKey, baseAad, {
        ...envelope,
        ciphertext: `${flippedChar}${envelope.ciphertext.slice(1)}`,
      }),
    ).rejects.toThrow();
  });

  it("keeps room seed strictly in #fragment and generates valid offline QR matrix", () => {
    const roomId = generateRoomId();
    const seed = generateRoomSeed();
    const url = buildRoomShareUrl("https://mindtray.app", roomId, seed);

    expect(url).toBe(`https://mindtray.app/r/${roomId}#${seed}`);
    expect(url.includes("?")).toBe(false);

    const parsed = parseRoomShareUrl(url);
    expect(parsed).toEqual({ roomId, seed });

    // Reject missing fragment / query-string-only seed
    expect(parseRoomLocation(`/r/${roomId}`, "")).toBeNull();
    expect(parseRoomShareUrl(`https://mindtray.app/r/${roomId}?seed=${seed}`)).toBeNull();

    // QR matrix renders cleanly for invite link
    const qr = encodeQrMatrix(url);
    expect(qr).not.toBeNull();
    expect(qr!.size).toBeGreaterThanOrEqual(21);
    expect(qr!.modules.length).toBe(qr!.size);

    // External Wish Board URL sanitizer blocks javascript:/data:
    expect(sanitizeExternalLink("https://example.com/item")).toBe(
      "https://example.com/item",
    );
    expect(sanitizeExternalLink("javascript:alert(1)")).toBeNull();
    expect(sanitizeExternalLink("data:text/html,hi")).toBeNull();
  });
});

describe("M4 HLC Engine — Field-Level Merge & Bidirectional Clock Calibration", () => {
  beforeEach(async () => {
    await clearRoomsDb();
  });

  it("formats fixed-width zero-padded HLCs with exact lexicographical ordering", () => {
    const a = formatHlc(1_000, 0, "nodea001");
    const b = formatHlc(1_000, 1, "nodea001");
    const c = formatHlc(1_000, 15, "nodea001");
    const d = formatHlc(1_000, 16, "nodea001");
    const e = formatHlc(2_000, 0, "00000000");

    expect(a).toBe("0000000001000:0000:nodea001");
    expect(isValidHlc(a)).toBe(true);
    expect(parseHlc(d)).toEqual({ wallMs: 1_000, counter: 16, nodeId: "nodea001" });

    expect(compareHlc(a, b)).toBe(-1);
    expect(compareHlc(b, c)).toBe(-1);
    expect(compareHlc(c, d)).toBe(-1);
    expect(compareHlc(d, e)).toBe(-1);
  });

  it("merges offline supermarket edits to qty_note (enc_meta) and state (enc_state) without clobbering", async () => {
    const { encKey } = await deriveRoomKeys(generateRoomSeed());
    const roomId = generateRoomId();
    const entryId = "grocery-atta";

    const clockA = new HlcClock({ nodeId: "partnera", nowFn: () => 1_766_328_000_000 });
    const clockB = new HlcClock({ nodeId: "partnerb", nowFn: () => 1_766_328_000_000 });

    const titleHlc = clockA.tick();
    const titleEnv = await encryptRoomJsonField(
      encKey,
      { roomId, entryId, kind: "check_item", fieldName: "enc_title", fieldHlc: titleHlc },
      { title: "Atta" },
    );

    // Offline Partner B claims item at t1
    const stateHlc = clockB.tick();
    const statePayload: RoomStatePayload = {
      state: "claimed",
      claimed_by_id: "b",
      claimed_by_name: "Priya",
      claimed_by_color: "sage",
      updated_at_ms: 1_766_328_000_000,
    };
    const stateEnv = await encryptRoomJsonField(
      encKey,
      { roomId, entryId, kind: "check_item", fieldName: "enc_state", fieldHlc: stateHlc },
      statePayload,
    );

    // Offline Partner A edits qty_note at t2 (later!)
    const metaHlc = clockA.tick();
    const metaPayload: RoomMetaPayload = {
      qty_note: "10 kg Aashirvaad",
      added_by_id: "a",
      added_by_name: "Rohan",
      added_by_color: "terracotta",
    };
    const metaEnv = await encryptRoomJsonField(
      encKey,
      { roomId, entryId, kind: "check_item", fieldName: "enc_meta", fieldHlc: metaHlc },
      metaPayload,
    );

    const patches: RoomPatchWire[] = [
      {
        entry_id: entryId,
        kind: "check_item",
        field_name: "enc_title",
        ciphertext: titleEnv.ciphertext,
        iv: titleEnv.iv,
        field_hlc: titleHlc,
      },
      {
        entry_id: entryId,
        kind: "check_item",
        field_name: "enc_meta",
        ciphertext: metaEnv.ciphertext,
        iv: metaEnv.iv,
        field_hlc: metaHlc,
      },
      {
        entry_id: entryId,
        kind: "check_item",
        field_name: "enc_state",
        ciphertext: stateEnv.ciphertext,
        iv: stateEnv.iv,
        field_hlc: stateHlc,
      },
    ];

    // Apply in reverse order too — both fields MUST survive intact!
    let merged: RoomEncryptedEntry | undefined;
    for (const p of [patches[0], patches[1], patches[2]]) {
      merged = applyEncryptedPatchToEntry(merged, p).entry;
    }

    const decryptedMeta = await decryptRoomJsonField<RoomMetaPayload>(
      encKey,
      {
        roomId,
        entryId,
        kind: "check_item",
        fieldName: "enc_meta",
        fieldHlc: merged!.enc_meta_hlc!,
      },
      { ciphertext: merged!.enc_meta!, iv: merged!.enc_meta_iv! },
    );

    const decryptedState = await decryptRoomJsonField<RoomStatePayload>(
      encKey,
      {
        roomId,
        entryId,
        kind: "check_item",
        fieldName: "enc_state",
        fieldHlc: merged!.enc_state_hlc!,
      },
      { ciphertext: merged!.enc_state!, iv: merged!.enc_state_iv! },
    );

    expect(decryptedMeta.qty_note).toBe("10 kg Aashirvaad");
    expect(decryptedState.state).toBe("claimed");
    expect(decryptedState.claimed_by_name).toBe("Priya");

    // Kind-swap patch targeting existing entry MUST be ignored
    const badPatch: RoomPatchWire = {
      ...patches[1],
      kind: "wish_request",
      field_hlc: clockA.tick(),
    };
    const swapAttempt = applyEncryptedPatchToEntry(merged, badPatch);
    expect(swapAttempt.applied).toBe(false);
  });

  it("calibrates a lagging past clock from SYNC_OK.server_now_ms and receive(remoteHlc)", () => {
    const serverNowMs = 1_766_328_000_000;
    const laggingDeviceNow = serverNowMs - 10 * 60_000; // 10 min behind!
    const remotePartnerHlc = formatHlc(serverNowMs + 5_000, 3, "partnerb");

    const clock = new HlcClock({
      nodeId: "lagging1",
      nowFn: () => laggingDeviceNow,
    });

    // Before calibration, a tick would lose silently to partner's HLC.
    expect(compareHlc(clock.tick(), remotePartnerHlc)).toBe(-1);

    // SYNC_OK delivers server_now_ms + remote HLCs -> calibrate immediately.
    const offset = clock.calibrateFromServer(serverNowMs, remotePartnerHlc);
    expect(offset).toBe(10 * 60_000);

    const nextWriteHlc = clock.tick();
    expect(compareHlc(nextWriteHlc, remotePartnerHlc)).toBe(1);
  });

  it("rejects future clock > +60s with CLOCK_SKEW_ERROR, recalibrates, re-encrypts with fresh AAD, and retries", async () => {
    const serverNowMs = 1_766_328_000_000;
    const skewedDeviceNow = serverNowMs + 5 * 60_000; // 5 minutes in the future!
    const { encKey } = await deriveRoomKeys(generateRoomSeed());
    const roomId = generateRoomId();

    const clock = new HlcClock({
      nodeId: "skewed01",
      nowFn: () => skewedDeviceNow,
    });

    const initialHlc = clock.tick();
    expect(validateFutureClock(initialHlc, serverNowMs).ok).toBe(false);

    const queue: QueuedMutation[] = [
      {
        id: "q-1",
        roomId,
        entryId: "item-milk",
        kind: "check_item",
        fieldName: "enc_title",
        plaintext: JSON.stringify({ title: "Full Cream Milk" }),
        fieldHlc: initialHlc,
        retryCount: 0,
        createdAt: skewedDeviceNow,
      },
    ];

    const seenBatches: RoomPatchWire[][] = [];

    const result = await flushMutationsWithClockSkewRetry({
      mutations: queue,
      encKey,
      clock,
      sendPatches: async (patches) => {
        seenBatches.push(patches);
        for (const p of patches) {
          if (!validateFutureClock(p.field_hlc, serverNowMs).ok) {
            return { ok: false, clockSkewServerNowMs: serverNowMs };
          }
        }
        return { ok: true };
      },
    });

    expect(result.attempts).toBe(2);
    expect(result.remainingQueue).toEqual([]);
    expect(result.offsetMs).toBe(-5 * 60_000);

    // Second attempt MUST have a fresh HLC, fresh IV, and valid decryption under the new AAD!
    const firstPatch = seenBatches[0][0];
    const retryPatch = seenBatches[1][0];
    expect(retryPatch.field_hlc).not.toBe(firstPatch.field_hlc);
    expect(retryPatch.iv).not.toBe(firstPatch.iv);
    expect(validateFutureClock(retryPatch.field_hlc, serverNowMs).ok).toBe(true);

    const decrypted = await decryptRoomJsonField<{ title: string }>(
      encKey,
      {
        roomId,
        entryId: retryPatch.entry_id,
        kind: retryPatch.kind,
        fieldName: retryPatch.field_name,
        fieldHlc: retryPatch.field_hlc,
      },
      { ciphertext: retryPatch.ciphertext, iv: retryPatch.iv },
    );
    expect(decrypted.title).toBe("Full Cream Milk");
  });
});

describe("M4 Server Protocol — PIN Lockout, Auth Hygiene & GC Horizon", () => {
  it("blocks query-string auth leaks and enforces 5-try exponential PIN lockout", async () => {
    expect(hasQueryAuthLeak(new URL("https://x.app/api/rooms/abc/ws?authToken=123"))).toBe(true);
    expect(hasQueryAuthLeak(new URL("https://x.app/api/rooms/abc/ws?pin=1234"))).toBe(true);
    expect(hasQueryAuthLeak(new URL("https://x.app/api/rooms/abc/ws"))).toBe(false);

    // admin_token_hash constant-time check
    const adminToken = generateAdminToken();
    const adminHash = await sha256Hex(adminToken);
    expect(timingSafeEqualStrings(adminHash, await sha256Hex(adminToken))).toBe(true);
    expect(timingSafeEqualStrings(adminHash, await sha256Hex("wrong"))).toBe(false);

    const salt = generatePinSalt();
    const pinHash = await hashRoomPin("4829", salt);
    let meta = {
      pin_hash: pinHash,
      pin_salt: salt,
      pin_failed_attempts: 0,
      pin_locked_until_ms: 0,
    };

    const t0 = 1_766_328_000_000;

    // Attempts 1..4 fail with PIN_INVALID (no lockout yet)
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const outcome = await evaluatePinAttempt({
        meta,
        candidatePin: "0000",
        nowMs: t0,
      });
      expect(outcome.ok).toBe(false);
      expect(outcome.code).toBe("PIN_INVALID");
      expect(outcome.failedAttempts).toBe(attempt);
      expect(outcome.retryAfterMs).toBe(0);
      meta = {
        ...meta,
        pin_failed_attempts: outcome.failedAttempts,
        pin_locked_until_ms: outcome.lockedUntilMs,
      };
    }

    // Attempt 5 triggers exponential lockout (30s)
    const fifth = await evaluatePinAttempt({
      meta,
      candidatePin: "0000",
      nowMs: t0,
    });
    expect(fifth.ok).toBe(false);
    expect(fifth.code).toBe("PIN_LOCKED");
    expect(fifth.retryAfterMs).toBe(30_000);
    expect(computePinLockoutDurationMs(6)).toBe(60_000);
    expect(computePinLockoutDurationMs(7)).toBe(120_000);

    meta = {
      ...meta,
      pin_failed_attempts: fifth.failedAttempts,
      pin_locked_until_ms: fifth.lockedUntilMs,
    };

    // Even CORRECT PIN is rejected while locked out (zero ciphertext released)
    const duringLock = await evaluatePinAttempt({
      meta,
      candidatePin: "4829",
      nowMs: t0 + 5_000,
    });
    expect(duringLock.ok).toBe(false);
    expect(duringLock.code).toBe("PIN_LOCKED");

    // Once lockout expires, valid PIN unlocks and resets counter to 0
    const afterLock = await evaluatePinAttempt({
      meta,
      candidatePin: "4829",
      nowMs: t0 + 31_000,
    });
    expect(afterLock.ok).toBe(true);
    expect(afterLock.failedAttempts).toBe(0);
    expect(afterLock.lockedUntilMs).toBe(0);
  });

  it("forces full snapshot resync when last_seq < gc_horizon_seq and enforces patch limits + entry_id charset", () => {
    expect(shouldSendFullSnapshot(undefined, 10)).toBe(true);
    expect(shouldSendFullSnapshot(0, 10)).toBe(true);
    expect(shouldSendFullSnapshot(9, 10)).toBe(true);
    expect(shouldSendFullSnapshot(10, 10)).toBe(false);
    expect(shouldSendFullSnapshot(42, 10)).toBe(false);

    // P1-4 batch cap constant exported
    expect(MAX_PATCH_BATCH_SIZE).toBe(100);

    // P2-5 entry_id charset validation rejects colons/spaces/slashes
    const validHlc = formatHlc(1_766_328_000_000, 0, "node0001");
    expect(
      validateIncomingPatch({
        entry_id: "item:with:colon",
        kind: "check_item",
        field_name: "enc_title",
        ciphertext: "a".repeat(24),
        iv: "b".repeat(16),
        field_hlc: validHlc,
      }),
    ).toBeNull();
    expect(
      validateIncomingPatch({
        entry_id: "item-valid_123",
        kind: "check_item",
        field_name: "enc_title",
        ciphertext: "a".repeat(24),
        iv: "b".repeat(16),
        field_hlc: validHlc,
      }),
    ).not.toBeNull();
  });
});

describe("M4 Stateless .ics Proxy — SSRF Blocking & Zero-Log Hygiene", () => {
  it("allows valid public HTTPS .ics URLs", () => {
    expect(
      validateIcsProxyUrl(
        "https://calendar.google.com/calendar/ical/example/public/basic.ics",
      ).ok,
    ).toBe(true);
    expect(
      validateIcsProxyUrl("https://p01-caldav.icloud.com/published/2/feed.ics").ok,
    ).toBe(true);
  });

  it("blocks non-HTTPS, credentials, non-.ics paths, private/loopback/metadata/mapped IPs", () => {
    const blockedUrls = [
      "http://calendar.google.com/feed.ics",
      "file:///etc/passwd.ics",
      "https://user:pass@calendar.google.com/feed.ics",
      "https://example.com/not-a-calendar",
      "https://localhost/feed.ics",
      "https://foo.localhost/feed.ics",
      "https://printer.local/feed.ics",
      "https://db.internal/feed.ics",
      "https://metadata.google.internal/computeMetadata/v1/feed.ics",
      "https://127.0.0.1/feed.ics",
      "https://127.1/feed.ics",
      "https://0x7f000001/feed.ics",
      "https://2130706433/feed.ics",
      "https://0177.0.0.1/feed.ics",
      "https://10.0.0.5/feed.ics",
      "https://172.16.0.1/feed.ics",
      "https://192.168.1.10/feed.ics",
      "https://169.254.169.254/latest/meta-data/feed.ics",
      "https://100.64.0.1/feed.ics",
      "https://[::1]/feed.ics",
      "https://[fe80::1]/feed.ics",
      "https://[fc00::1]/feed.ics",
      "https://[::ffff:127.0.0.1]/feed.ics",
      "https://[::ffff:169.254.169.254]/feed.ics",
      "https://redis/feed.ics",
    ];

    for (const candidate of blockedUrls) {
      expect(validateIcsProxyUrl(candidate).ok, `Expected blocked: ${candidate}`).toBe(
        false,
      );
    }

    // Confirm public IPv4 is not falsely blocked
    expect(isBlockedIp("8.8.8.8")).toBe(false);
    expect(isBlockedIp("142.250.190.78")).toBe(false);
  });

  it("blocks redirect hops pointing to private/metadata IPs, DNS rebinding, missing MIME, bad origin, and logs zero data", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const publicDns = async () => ["93.184.216.34"];

    const redirectFetch = vi.fn<typeof fetch>(async () => {
      return new Response(null, {
        status: 302,
        headers: {
          Location: "https://169.254.169.254/latest/meta-data/secret.ics",
        },
      });
    });

    const res = await handleIcsProxyRequest(
      new Request(
        "https://sync.example.com/api/ics-proxy?url=https%3A%2F%2Fcalendar.example.com%2Ffeed.ics",
        { headers: { Origin: "http://localhost:5173" } },
      ),
      {
        fetchImpl: redirectFetch,
        allowedOrigin: "https://mindtray.app",
        dnsResolver: publicDns,
      },
    );

    expect(res.status).toBe(403);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
    expect(redirectFetch).toHaveBeenCalledTimes(1);

    // P0-2: DNS rebinding hostname resolving to cloud metadata IP MUST be blocked
    const rebindingFetch = vi.fn<typeof fetch>();
    const rebindRes = await handleIcsProxyRequest(
      new Request(
        "https://sync.example.com/api/ics-proxy?url=https%3A%2F%2Frebinding.attacker.example%2Ffeed.ics",
        { headers: { Origin: "https://mindtray.app" } },
      ),
      {
        fetchImpl: rebindingFetch,
        allowedOrigin: "https://mindtray.app",
        dnsResolver: async () => ["169.254.169.254"],
      },
    );
    expect(rebindRes.status).toBe(403);
    expect(rebindingFetch).not.toHaveBeenCalled();

    // P1-5: Unknown Origin rejected & proxy token enforced when configured
    const badOriginRes = await handleIcsProxyRequest(
      new Request(
        "https://sync.example.com/api/ics-proxy?url=https%3A%2F%2Fcalendar.example.com%2Fbasic.ics",
        { headers: { Origin: "https://evil.example.com" } },
      ),
      {
        fetchImpl: rebindingFetch,
        allowedOrigin: "https://mindtray.app",
        dnsResolver: publicDns,
      },
    );
    expect(badOriginRes.status).toBe(403);

    const noTokenRes = await handleIcsProxyRequest(
      new Request(
        "https://sync.example.com/api/ics-proxy?url=https%3A%2F%2Fcalendar.example.com%2Fbasic.ics",
        { headers: { Origin: "https://mindtray.app" } },
      ),
      {
        fetchImpl: rebindingFetch,
        allowedOrigin: "https://mindtray.app",
        proxyToken: "secret-proxy-token",
        dnsResolver: publicDns,
      },
    );
    expect(noTokenRes.status).toBe(401);

    // P2-4: Missing Content-Type MUST fail with 415
    const noMimeFetch = vi.fn<typeof fetch>(async () => {
      return new Response(new TextEncoder().encode("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n"), {
        status: 200,
      });
    });
    const noMimeRes = await handleIcsProxyRequest(
      new Request(
        "https://sync.example.com/api/ics-proxy?url=https%3A%2F%2Fcalendar.example.com%2Fbasic.ics",
      ),
      { fetchImpl: noMimeFetch, dnsResolver: publicDns },
    );
    expect(noMimeRes.status).toBe(415);

    // Valid HTTPS .ics response streams with scoped CORS headers
    const okFetch = vi.fn<typeof fetch>(async () => {
      return new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n", {
        status: 200,
        headers: { "Content-Type": "text/calendar; charset=utf-8" },
      });
    });

    const okRes = await handleIcsProxyRequest(
      new Request(
        "https://sync.example.com/api/ics-proxy?url=https%3A%2F%2Fcalendar.example.com%2Fbasic.ics",
        {
          headers: {
            Origin: "https://mindtray.app",
            Authorization: "Bearer secret-proxy-token",
          },
        },
      ),
      {
        fetchImpl: okFetch,
        allowedOrigin: "https://mindtray.app",
        proxyToken: "secret-proxy-token",
        dnsResolver: publicDns,
      },
    );

    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("Access-Control-Allow-Origin")).toBe("https://mindtray.app");
    expect(okRes.headers.get("Cache-Control")).toBe("no-store");
    expect(okRes.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(await okRes.text()).toContain("BEGIN:VCALENDAR");
    expect(logSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errSpy).not.toHaveBeenCalled();

    logSpy.mockRestore();
    warnSpy.mockRestore();
    errSpy.mockRestore();
  });

  it("allows deployed Cloudflare Pages production and preview origins while rejecting spoofs", async () => {
    expect(isAllowedMindTrayOrigin("https://project-mindtray.pages.dev")).toBe(true);
    expect(isAllowedMindTrayOrigin("https://pr-42-preview.project-mindtray.pages.dev")).toBe(true);
    expect(isAllowedMindTrayOrigin("https://localhost")).toBe(true);
    expect(isAllowedMindTrayOrigin("capacitor://localhost")).toBe(true);
    expect(isAllowedMindTrayOrigin("http://localhost:5173")).toBe(true);
    expect(isAllowedMindTrayOrigin("http://127.0.0.1:4173")).toBe(true);
    expect(isAllowedMindTrayOrigin("https://custom.mindtray.example", "https://custom.mindtray.example")).toBe(true);

    // Reject spoofed, nested, insecure, or unrelated origins
    expect(isAllowedMindTrayOrigin("http://localhost")).toBe(false);
    expect(isAllowedMindTrayOrigin("https://localhost.evil.com")).toBe(false);
    expect(isAllowedMindTrayOrigin("https://project-mindtray.pages.dev.evil.com")).toBe(false);
    expect(isAllowedMindTrayOrigin("http://pr-42.project-mindtray.pages.dev")).toBe(false);
    expect(isAllowedMindTrayOrigin("https://a.b.project-mindtray.pages.dev")).toBe(false);
    expect(isAllowedMindTrayOrigin("https://evil.example.com")).toBe(false);
    expect(isAllowedMindTrayOrigin(null)).toBe(false);

    // Verify /api/ics-proxy returns scoped ACAO for Pages preview origin
    const publicDns = async () => ["93.184.216.34"];
    const okFetch = vi.fn<typeof fetch>(async () => {
      return new Response("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n", {
        status: 200,
        headers: { "Content-Type": "text/calendar; charset=utf-8" },
      });
    });

    const previewRes = await handleIcsProxyRequest(
      new Request(
        "https://sync.example.com/api/ics-proxy?url=https%3A%2F%2Fcalendar.example.com%2Fbasic.ics",
        { headers: { Origin: "https://abc-123.project-mindtray.pages.dev" } },
      ),
      { fetchImpl: okFetch, dnsResolver: publicDns },
    );
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers.get("Access-Control-Allow-Origin")).toBe(
      "https://abc-123.project-mindtray.pages.dev",
    );

    // Verify /api/ics-proxy returns scoped ACAO for Capacitor Android WebView origins
    for (const capOrigin of ["https://localhost", "capacitor://localhost"]) {
      const capRes = await handleIcsProxyRequest(
        new Request(
          "https://sync.example.com/api/ics-proxy?url=https%3A%2F%2Fcalendar.example.com%2Fbasic.ics",
          { headers: { Origin: capOrigin } },
        ),
        { fetchImpl: okFetch, dnsResolver: publicDns },
      );
      expect(capRes.status).toBe(200);
      expect(capRes.headers.get("Access-Control-Allow-Origin")).toBe(capOrigin);
    }
  });

  it("resolves WebSocket sync URL from VITE_API_BASE_URL, legacy WS env vars, or same-origin fallback", () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://mindtray-sync.example.workers.dev/");
    vi.stubEnv("VITE_SYNC_WORKER_WS_URL", "ws://legacy.example:8787");
    expect(resolveSyncWebSocketUrl("room alpha")).toBe(
      "wss://mindtray-sync.example.workers.dev/api/rooms/room%20alpha/ws",
    );

    vi.stubEnv("VITE_API_BASE_URL", "http://127.0.0.1:8787/");
    expect(resolveSyncWebSocketUrl("home-1")).toBe(
      "ws://127.0.0.1:8787/api/rooms/home-1/ws",
    );

    vi.stubEnv("VITE_API_BASE_URL", "");
    vi.stubEnv("VITE_SYNC_WORKER_WS_URL", "wss://ws-only.example.workers.dev/");
    expect(resolveSyncWebSocketUrl("home-2")).toBe(
      "wss://ws-only.example.workers.dev/api/rooms/home-2/ws",
    );

    vi.stubEnv("VITE_SYNC_WORKER_WS_URL", "");
    vi.stubEnv("VITE_SYNC_WS_URL", "");
    const expectedProtocol =
      window.location.protocol === "https:" ? "wss:" : "ws:";
    expect(resolveSyncWebSocketUrl("home-3")).toBe(
      `${expectedProtocol}//${window.location.host}/api/rooms/home-3/ws`,
    );

    vi.unstubAllEnvs();
  });
});
