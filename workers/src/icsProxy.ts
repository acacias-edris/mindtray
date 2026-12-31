/**
 * Stateless, zero-log HTTPS `.ics` CORS Proxy with strict SSRF protection.
 *
 * Security Invariants:
 * - Allows ONLY `https:` URLs ending in `.ics` (no `http:`, `file:`, `data:`, etc.).
 * - Blocks private, loopback, link-local, CGNAT, cloud-metadata, and reserved
 *   IPv4/IPv6 addresses (including hex, octal, decimal, shorthand, and
 *   IPv4-mapped IPv6 encodings).
 * - Manually follows up to 3 redirects, re-validating every `Location` target
 *   through the exact same SSRF gate before fetching.
 * - Zero logging: NEVER logs URLs, headers, errors, or response bodies.
 */

import { timingSafeEqualStrings } from "./roomProtocol";

export const MAX_ICS_REDIRECTS = 3;
export const MAX_ICS_BYTES = 5 * 1024 * 1024; // 5 MiB safety cap
export const ICS_FETCH_TIMEOUT_MS = 10_000;

export const PROD_ALLOWED_ORIGINS = new Set([
  "https://project-mindtray.pages.dev",
]);

export const PAGES_PREVIEW_ORIGIN_PATTERN =
  /^https:\/\/[a-z0-9-]+\.project-mindtray\.pages\.dev$/;

export const CAPACITOR_ALLOWED_ORIGINS = new Set([
  "https://localhost",
  "capacitor://localhost",
]);

export const DEV_ALLOWED_ORIGINS = new Set([
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
]);

export function isAllowedMindTrayOrigin(
  requestOrigin: string | null,
  allowedOrigin?: string,
): boolean {
  if (!requestOrigin) return false;
  if (allowedOrigin && requestOrigin === allowedOrigin) return true;
  if (PROD_ALLOWED_ORIGINS.has(requestOrigin)) return true;
  if (PAGES_PREVIEW_ORIGIN_PATTERN.test(requestOrigin)) return true;
  if (CAPACITOR_ALLOWED_ORIGINS.has(requestOrigin)) return true;
  if (DEV_ALLOWED_ORIGINS.has(requestOrigin)) return true;
  return false;
}

export interface IcsProxyOptions {
  fetchImpl?: typeof fetch;
  allowedOrigin?: string;
  proxyToken?: string;
  /**
   * Optional DNS resolver override (returns resolved IP strings).
   * Production defaults to Cloudflare DoH (`A` + `AAAA`).
   */
  dnsResolver?: (hostname: string, signal: AbortSignal) => Promise<string[]>;
}

export function buildIcsCorsHeaders(
  requestOrigin: string | null,
  allowedOrigin?: string,
): Record<string, string> {
  let matchedOrigin: string | null = null;
  if (requestOrigin) {
    if (isAllowedMindTrayOrigin(requestOrigin, allowedOrigin)) {
      matchedOrigin = requestOrigin;
    }
  } else if (allowedOrigin) {
    matchedOrigin = allowedOrigin;
  }

  return {
    ...(matchedOrigin ? { "Access-Control-Allow-Origin": matchedOrigin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-MindTray-Proxy-Token",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
}

export const ICS_CORS_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, X-MindTray-Proxy-Token",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
  "instance-data.ec2.internal",
]);

function parseIpv4Octets(rawHost: string): number[] | null {
  const host = rawHost.toLowerCase().trim();

  // Single integer decimal or hex IPv4 (e.g. 2130706433 or 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/.test(host)) {
    const value = host.startsWith("0x") ? parseInt(host, 16) : Number(host);
    if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
      return null;
    }
    return [
      (value >>> 24) & 0xff,
      (value >>> 16) & 0xff,
      (value >>> 8) & 0xff,
      value & 0xff,
    ];
  }

  // Dotted IPv4 (including shorthand 127.1 and octal/hex octets)
  const parts = host.split(".");
  if (parts.length < 2 || parts.length > 4) return null;

  const nums: number[] = [];
  for (const part of parts) {
    if (!part) return null;
    let val: number;
    if (/^0x[0-9a-f]+$/.test(part)) {
      val = parseInt(part, 16);
    } else if (/^0[0-7]+$/.test(part) && part.length > 1) {
      val = parseInt(part, 8);
    } else if (/^\d+$/.test(part)) {
      val = Number(part);
    } else {
      return null;
    }
    if (!Number.isInteger(val) || val < 0) return null;
    nums.push(val);
  }

  // Expand shorthand IPv4 (a.b => a.0.0.b, a.b.c => a.b.0.c)
  if (nums.length === 2) {
    if (nums[0] > 255 || nums[1] > 0xffffff) return null;
    return [
      nums[0],
      (nums[1] >>> 16) & 0xff,
      (nums[1] >>> 8) & 0xff,
      nums[1] & 0xff,
    ];
  }
  if (nums.length === 3) {
    if (nums[0] > 255 || nums[1] > 255 || nums[2] > 0xffff) return null;
    return [nums[0], nums[1], (nums[2] >>> 8) & 0xff, nums[2] & 0xff];
  }
  if (nums.some((n) => n > 255)) return null;
  return nums;
}

export function isBlockedIpv4(octets: number[]): boolean {
  const [a, b, c] = octets;
  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24 IETF protocol
  if (a === 192 && b === 0 && c === 2) return true; // 192.0.2.0/24 TEST-NET-1
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24 TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24 TEST-NET-3
  if (a >= 224) return true; // Multicast & reserved & broadcast
  return false;
}

function expandIpv6Hextets(rawIpv6: string): number[] | null {
  const withoutZone = rawIpv6.split("%")[0].toLowerCase();
  if (!withoutZone) return null;

  // Handle trailing dotted IPv4 inside IPv6 (e.g. ::ffff:127.0.0.1)
  let ipv6Text = withoutZone;
  const lastColon = ipv6Text.lastIndexOf(":");
  if (lastColon !== -1 && ipv6Text.slice(lastColon + 1).includes(".")) {
    const v4Octets = parseIpv4Octets(ipv6Text.slice(lastColon + 1));
    if (!v4Octets) return null;
    const h1 = ((v4Octets[0] << 8) | v4Octets[1]).toString(16);
    const h2 = ((v4Octets[2] << 8) | v4Octets[3]).toString(16);
    ipv6Text = `${ipv6Text.slice(0, lastColon + 1)}${h1}:${h2}`;
  }

  const halves = ipv6Text.split("::");
  if (halves.length > 2) return null;

  const parsePart = (part: string): number[] | null => {
    if (!part) return [];
    const tokens = part.split(":");
    const out: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) return null;
      out.push(parseInt(token, 16));
    }
    return out;
  };

  const left = parsePart(halves[0]);
  if (!left) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parsePart(halves[1]);
  if (!right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

export function isBlockedIp(rawHostname: string): boolean {
  const stripped = rawHostname.trim().replace(/^\[|\]$/g, "").toLowerCase();

  // Check IPv6 literal
  if (stripped.includes(":")) {
    const h = expandIpv6Hextets(stripped);
    if (!h) return true; // Fail closed on malformed IPv6

    const isAllZeroPrefix =
      h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0;

    // :: (unspecified) and ::1 (loopback)
    if (isAllZeroPrefix && h[5] === 0 && h[6] === 0 && (h[7] === 0 || h[7] === 1)) {
      return true;
    }

    // ::ffff:0:0/96 (IPv4-mapped IPv6) — check embedded IPv4
    if (isAllZeroPrefix && h[5] === 0xffff) {
      const octets = [
        (h[6] >>> 8) & 0xff,
        h[6] & 0xff,
        (h[7] >>> 8) & 0xff,
        h[7] & 0xff,
      ];
      return isBlockedIpv4(octets);
    }

    // 64:ff9b::/96 NAT64 well-known prefix
    if (
      h[0] === 0x0064 &&
      h[1] === 0xff9b &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      h[5] === 0
    ) {
      return true;
    }

    // 100::/64 discard-only
    if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) {
      return true;
    }

    // 2001:db8::/32 documentation
    if (h[0] === 0x2001 && h[1] === 0x0db8) {
      return true;
    }

    // fc00::/7 Unique Local Address (private)
    if ((h[0] & 0xfe00) === 0xfc00) {
      return true;
    }

    // fe80::/10 link-local & fec0::/10 deprecated site-local
    if ((h[0] & 0xffc0) === 0xfe80 || (h[0] & 0xffc0) === 0xfec0) {
      return true;
    }

    // ff00::/8 multicast
    if ((h[0] & 0xff00) === 0xff00) {
      return true;
    }

    return false;
  }

  // Check IPv4 (including decimal, hex, octal, shorthand)
  const v4 = parseIpv4Octets(stripped);
  if (v4) {
    return isBlockedIpv4(v4);
  }

  return false;
}

export interface IcsUrlValidationResult {
  ok: boolean;
  url?: URL;
  reason?: string;
}

/**
 * Validates that a candidate `.ics` proxy URL is safe to fetch server-side.
 */
export function validateIcsProxyUrl(rawUrl: string): IcsUrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, reason: "Missing or overly long calendar URL." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "Invalid URL format." };
  }

  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "Only HTTPS calendar URLs are allowed." };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: "Embedded credentials are not permitted." };
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) {
    return { ok: false, reason: "Missing hostname." };
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".arpa") ||
    !host.includes(".")
  ) {
    return { ok: false, reason: "Destination host is blocked." };
  }

  if (isBlockedIp(host)) {
    return { ok: false, reason: "Private or reserved IP addresses are blocked." };
  }

  if (!/\.ics$/i.test(parsed.pathname)) {
    return { ok: false, reason: "URL path must end with .ics." };
  }

  return { ok: true, url: parsed };
}

function isLiteralIpHostname(rawHostname: string): boolean {
  const stripped = rawHostname.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (stripped.includes(":")) return true;
  return parseIpv4Octets(stripped) !== null;
}

interface DohAnswer {
  type?: number;
  data?: string;
}

interface DohResponse {
  Answer?: DohAnswer[];
}

/**
 * Resolves A and AAAA records via Cloudflare DoH (JSON) with zero logging.
 * Note: Workers `fetch()` does not expose raw socket IP pinning, so full
 * DNS-rebinding TOCTOU closure relies on Cloudflare's edge network boundaries
 * in addition to this immediate pre-hop resolve-and-validate gate (P0-2).
 */
export async function resolveHostnameViaDoh(
  hostname: string,
  signal: AbortSignal,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<string[]> {
  const ips: string[] = [];
  for (const recordType of ["A", "AAAA"] as const) {
    const dohUrl = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=${recordType}`;
    const res = await fetchImpl(dohUrl, {
      method: "GET",
      headers: { Accept: "application/dns-json" },
      signal,
    });
    if (!res.ok) continue;
    const body = (await res.json()) as DohResponse;
    for (const answer of body.Answer ?? []) {
      if ((answer.type === 1 || answer.type === 28) && typeof answer.data === "string") {
        ips.push(answer.data.trim());
      }
    }
  }
  return ips;
}

function jsonError(
  status: number,
  error: string,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function extractCallerToken(request: Request): string | null {
  const auth = request.headers.get("Authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    const bearer = auth.slice(7).trim();
    if (bearer) return bearer;
  }
  const custom = request.headers.get("X-MindTray-Proxy-Token")?.trim();
  return custom || null;
}

/**
 * Handles `GET` / `OPTIONS` `/api/ics-proxy?url=...` statelessly with zero logging.
 */
export async function handleIcsProxyRequest(
  request: Request,
  fetchImplOrOptions: typeof fetch | IcsProxyOptions = globalThis.fetch,
): Promise<Response> {
  const options: IcsProxyOptions =
    typeof fetchImplOrOptions === "function"
      ? { fetchImpl: fetchImplOrOptions }
      : fetchImplOrOptions;
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const requestOrigin = request.headers.get("Origin");
  const corsHeaders = buildIcsCorsHeaders(requestOrigin, options.allowedOrigin);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== "GET") {
    return jsonError(405, "Method not allowed.", corsHeaders);
  }

  // P1-5: Enforce caller origin boundary when Origin is present and token gate when configured.
  if (
    requestOrigin &&
    !corsHeaders["Access-Control-Allow-Origin"]
  ) {
    return jsonError(403, "Origin is not permitted for calendar proxy.", corsHeaders);
  }

  if (options.proxyToken) {
    const callerToken = extractCallerToken(request);
    if (!callerToken || !timingSafeEqualStrings(callerToken, options.proxyToken)) {
      return jsonError(401, "Proxy authentication required.", corsHeaders);
    }
  }

  const reqUrl = new URL(request.url);
  const targetParam = reqUrl.searchParams.get("url");
  if (!targetParam) {
    return jsonError(400, "Missing url query parameter.", corsHeaders);
  }

  let currentValidation = validateIcsProxyUrl(targetParam);
  if (!currentValidation.ok || !currentValidation.url) {
    return jsonError(403, currentValidation.reason ?? "Blocked calendar URL.", corsHeaders);
  }

  let currentUrl = currentValidation.url;
  // P2-3: Single shared deadline across the entire redirect chain.
  const deadlineAt = Date.now() + ICS_FETCH_TIMEOUT_MS;

  for (let hop = 0; hop <= MAX_ICS_REDIRECTS; hop += 1) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
      return jsonError(504, "Calendar fetch timed out.", corsHeaders);
    }

    const hopSignal = AbortSignal.timeout(remainingMs);

    // P0-2: Resolve hostname to IP(s) and verify every address against SSRF blocklist.
    const host = currentUrl.hostname.toLowerCase().replace(/\.$/, "");
    if (!isLiteralIpHostname(host)) {
      let resolvedIps: string[];
      try {
        resolvedIps = options.dnsResolver
          ? await options.dnsResolver(host, hopSignal)
          : await resolveHostnameViaDoh(host, hopSignal, fetchImpl);
      } catch {
        return jsonError(502, "Could not resolve calendar host.", corsHeaders);
      }

      if (resolvedIps.length === 0) {
        return jsonError(502, "Calendar host resolved to no addresses.", corsHeaders);
      }

      for (const ip of resolvedIps) {
        if (isBlockedIp(ip)) {
          return jsonError(403, "Resolved calendar address is blocked.", corsHeaders);
        }
      }
    }

    const remainingBeforeFetch = deadlineAt - Date.now();
    if (remainingBeforeFetch <= 0) {
      return jsonError(504, "Calendar fetch timed out.", corsHeaders);
    }

    let upstream: Response;
    try {
      upstream = await fetchImpl(currentUrl.toString(), {
        method: "GET",
        redirect: "manual",
        headers: {
          Accept: "text/calendar, text/plain;q=0.9",
        },
        signal: AbortSignal.timeout(remainingBeforeFetch),
      });
    } catch {
      return jsonError(502, "Upstream calendar could not be reached.", corsHeaders);
    }

    // Re-validate redirect Location against SSRF policy before following.
    if (
      upstream.status >= 300 &&
      upstream.status < 400 &&
      upstream.status !== 304
    ) {
      if (hop >= MAX_ICS_REDIRECTS) {
        return jsonError(502, "Too many redirects from calendar host.", corsHeaders);
      }
      const location = upstream.headers.get("Location");
      if (!location) {
        return jsonError(502, "Invalid redirect from calendar host.", corsHeaders);
      }
      let nextUrlStr: string;
      try {
        nextUrlStr = new URL(location, currentUrl).toString();
      } catch {
        return jsonError(403, "Invalid redirect destination.", corsHeaders);
      }
      currentValidation = validateIcsProxyUrl(nextUrlStr);
      if (!currentValidation.ok || !currentValidation.url) {
        return jsonError(403, "Redirect target is blocked.", corsHeaders);
      }
      currentUrl = currentValidation.url;
      continue;
    }

    if (!upstream.ok) {
      return jsonError(502, "Upstream calendar returned an error.", corsHeaders);
    }

    const declaredLength = upstream.headers.get("Content-Length");
    if (declaredLength) {
      const parsedLen = Number(declaredLength);
      if (Number.isFinite(parsedLen) && parsedLen > MAX_ICS_BYTES) {
        return jsonError(413, "Calendar feed exceeds maximum size limit.", corsHeaders);
      }
    }

    // P2-4: Missing Content-Type must fail the iCalendar MIME check rather than skip.
    const contentType = (upstream.headers.get("Content-Type") ?? "").trim().toLowerCase();
    if (
      !contentType ||
      (!contentType.includes("text/calendar") &&
        !contentType.includes("text/plain") &&
        !contentType.includes("application/octet-stream"))
    ) {
      return jsonError(415, "Upstream response is not an iCalendar feed.", corsHeaders);
    }

    if (!upstream.body) {
      return jsonError(502, "Upstream calendar returned an empty body.", corsHeaders);
    }

    // Stream with a strict byte cap so memory stays flat on Workers Free Plan.
    let bytesSeen = 0;
    const limiter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytesSeen += chunk.byteLength;
        if (bytesSeen > MAX_ICS_BYTES) {
          controller.error(new Error("ICS feed too large"));
          return;
        }
        controller.enqueue(chunk);
      },
    });

    const responseBody = upstream.body.pipeThrough(limiter);
    return new Response(responseBody, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "text/calendar; charset=utf-8",
      },
    });
  }

  return jsonError(502, "Could not fetch calendar feed.", corsHeaders);
}
