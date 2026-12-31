import { HouseholdRoomDO, type Env } from "./HouseholdRoomDO";
import { handleIcsProxyRequest, isAllowedMindTrayOrigin } from "./icsProxy";
import { ROOM_ID_WIRE_PATTERN, hasQueryAuthLeak } from "./roomProtocol";

export { HouseholdRoomDO };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    // Health check (zero secrets, zero logging)
    if (url.pathname === "/api/health") {
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }

    // Stateless, zero-log HTTPS .ics CORS Proxy with strict SSRF protection
    if (url.pathname === "/api/ics-proxy") {
      return handleIcsProxyRequest(request, {
        allowedOrigin: env.ALLOWED_ORIGIN,
        proxyToken: env.ICS_PROXY_TOKEN,
      });
    }

    // WebSocket room routing: /api/rooms/:roomId/ws (or /ws/rooms/:roomId)
    const wsMatch =
      /^\/api\/rooms\/([^/?#]+)\/ws\/?$/.exec(url.pathname) ??
      /^\/ws\/rooms\/([^/?#]+)\/?$/.exec(url.pathname);

    if (wsMatch) {
      const requestOrigin = request.headers.get("Origin");
      if (
        requestOrigin &&
        !isAllowedMindTrayOrigin(requestOrigin, env.ALLOWED_ORIGIN)
      ) {
        return new Response(
          JSON.stringify({
            error: "Origin is not permitted for room sync.",
          }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        );
      }

      if (hasQueryAuthLeak(url)) {
        return new Response(
          JSON.stringify({
            error: "Auth tokens and PINs must never be sent in URL query strings.",
          }),
          { status: 400, headers: { "Content-Type": "application/json" } },
        );
      }

      let roomId: string;
      try {
        roomId = decodeURIComponent(wsMatch[1]);
      } catch {
        return new Response("Invalid room ID", { status: 400 });
      }

      if (!ROOM_ID_WIRE_PATTERN.test(roomId)) {
        return new Response("Invalid room ID", { status: 400 });
      }

      const id = env.HOUSEHOLD_ROOM.idFromName(roomId);
      const stub = env.HOUSEHOLD_ROOM.get(id);
      return stub.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
