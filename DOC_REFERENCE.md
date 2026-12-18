# Stack Reference (`DOCS_REFERENCE.md`) — Verified December 2026

> **Runtime Baseline:** Node.js `>=20.19.0` (required by `vite-plugin-pwa@2.0.0`) · Vite `8.4.4` (Rolldown-native) · `@vitejs/plugin-react@6.3.1` (Oxc-based; Babel removed) · React / React DOM `19.3.1` (pin exact stable version to avoid `19.3.0-canary-*` tags) [[1]](https://www.npmjs.com/package/vite-plugin-pwa), [[2]](https://www.npmjs.com/package/@vitejs/plugin-react), [[3]](https://www.azguards.com/insights/react-19-3-patterns-upgrade-guide), [[4]](https://vite.dev/blog/announcing-vite8), [[5]](https://www.npmjs.com/package/vite?activeTab=versions)

---

## 1. Tailwind CSS v4 + `@tailwindcss/vite` (Vite 8 + React 19)

- **Exact Stable Versions:** `tailwindcss@4.3.5`, `@tailwindcss/vite@4.3.5` [[1]](https://www.npmjs.com/package/@tailwindcss/vite), [[2]](https://www.npmjs.com/package/tailwindcss)
- **Breaking Changes & Deprecated Configs to Avoid:**
  - **No `npx tailwindcss init -p`:** The CLI init command was removed in v4 and throws `could not determine executable to run`.
  - **No PostCSS / JS Config:** Delete `postcss.config.js`, `autoprefixer`, and `tailwind.config.js`. Configure tokens directly in CSS via `@theme`, `@custom-variant`, and `@source` (or load legacy JS config explicitly with `@config`).
  - **No `@tailwind` directives:** `@tailwind base; @tailwind components; @tailwind utilities;` silently compiles to a broken/empty sheet. Replace all three with `@import "tailwindcss";`.
  - **Lightning CSS by default:** Enabled automatically in production (`NODE_ENV=production`). [[1]](https://craxinno.com/blogs/add-tailwind-css-react-vite), [[2]](https://www.npmjs.com/package/@tailwindcss/vite)

### Minimal Verified Init

```ts
// vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
});
```

```css
/* src/index.css */
@import "tailwindcss";

@theme {
  --color-brand: oklch(0.65 0.22 260);
}
```

---

## 2. Motion v15 (`motion/react`) — Springs & `layoutId` in React 19

- **Exact Stable Version:** `motion@15.0.3` (peers: `react` & `react-dom` `^18 || ^19`) [[1]](https://security.snyk.io/package/npm/motion), [[2]](https://better-design.com/blog/framer-motion)
- **Breaking Changes & Deprecated Configs to Avoid:**
  - **Package & Entrypoint:** Uninstall `framer-motion` and install `motion`. Import from `"motion/react"` (or `"motion/react-client"` in RSC, and `"motion/react-animate-view"` for `<AnimateView>`, which strictly requires React `>=19.3`).
  - **Custom Component Wrapping:** `motion(Component)` is deprecated; use `motion.create(Component)`.
  - **v15 Behavior Changes:**
    - Layout and drag engines now load asynchronously on demand (~30% smaller initial bundle).
    - `AnimatePresence` automatically sets the native `inert` attribute on exiting elements.
    - Initial `opacity: 0` mounts as `0.001` for hardware acceleration.
    - SVG CSS properties write directly to inline `style` (overriding external stylesheets), and `pathSpacing` defaults to `1 - pathLength` instead of `1`.
  - **Spring & `layoutId` Additions:** Supports perceptual springs (`visualDuration` + `bounce`) that preserve velocity across `layoutId` swaps, plus `mass: "auto"` to scale spring weight dynamically by element size. [[1]](https://motion.dev/docs/react-motion-component), [[2]](https://motion.dev/docs/react-layout-animations), [[3]](https://motion.dev/changelog), [[4]](https://www.npmjs.com/package/motion), [[5]](https://motion.dev/docs/react-upgrade-guide), [[6]](https://motion.dev/docs/upgrade-guide)

### Minimal Verified Init

```tsx
// src/Tabs.tsx
import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";

const tabs = ["Today", "Stash", "History"] as const;

export function Tabs() {
  const [active, setActive] = useState<(typeof tabs)[number]>("Today");

  return (
    <div className="flex gap-2">
      {tabs.map((tab) => (
        <button key={tab} onClick={() => setActive(tab)} className="relative px-3 py-1.5">
          {active === tab && (
            <motion.span
              layoutId="active-pill"
              className="absolute inset-0 rounded-lg bg-black/10"
              transition={{ type: "spring", visualDuration: 0.35, bounce: 0.2, mass: "auto" }}
            />
          )}
          <span className="relative z-10">{tab}</span>
        </button>
      ))}
      <AnimatePresence>
        {/* Exiting children automatically receive `inert` in v15 */}
      </AnimatePresence>
    </div>
  );
}
```

---

## 3. `vite-plugin-pwa` v2 (Vite 8 + React TypeScript)

- **Exact Stable Versions:** `vite-plugin-pwa@2.0.0`, `workbox-window@7.4.1` (optional asset CLI: `@vite-pwa/assets-generator@2.0.0`) [[1]](https://github.com/vite-pwa/vite-plugin-pwa/releases), [[2]](https://www.npmjs.com/package/vite-plugin-pwa), [[3]](https://progressivewebapps.com/tooling/vite-pwa/)
- **Breaking Changes & Deprecated Configs to Avoid:**
  - **Node Engine Floor:** Requires Node.js `>=20.19.0` (ESM-only alignment with `@vite-pwa/assets-generator@^2.0.0`).
  - **Strict Package Managers (pnpm):** Install `workbox-window` explicitly in `devDependencies` because `virtual:pwa-register/react` resolves it from the app's module graph.
  - **Deprecated Callback:** Avoid `onRegistered(registration)` in `useRegisterSW`; use `onRegisteredSW(swScriptUrl, registration)` instead.
  - **Manifest & Caching Rules:** `theme_color` is no longer strictly required in v2. Assets exceeding `maximumFileSizeToCacheInBytes` (default 2 MiB) fail the production build rather than dropping silently. [[1]](https://github.com/vite-pwa/vite-plugin-pwa), [[2]](https://github.com/vite-pwa/vite-plugin-pwa/releases), [[3]](https://www.npmjs.com/package/vite-plugin-pwa), [[4]](https://github.com/vite-pwa/vite-plugin-pwa/blob/main/docs/frameworks/react.md), [[5]](https://progressivewebapps.com/tooling/vite-pwa/)

### Minimal Verified Init

```ts
// src/vite-env.d.ts
/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/react" />
```

```ts
// vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      manifest: {
        name: "App",
        short_name: "App",
        icons: [{ src: "/pwa-512x512.png", sizes: "512x512", type: "image/png" }],
      },
    }),
  ],
});
```

```tsx
// src/ReloadPrompt.tsx
import { useRegisterSW } from "virtual:pwa-register/react";

export function ReloadPrompt() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(swUrl) {
      console.info("SW registered:", swUrl);
    },
  });

  if (!needRefresh) return null;
  return <button onClick={() => updateServiceWorker(true)}>Update available — Reload</button>;
}
```

---

## 4. Cloudflare Workers Free Plan: SQLite Durable Objects + WebSocket Hibernation

- **Exact Stable CLI Version:** `wrangler@4.175.0` (if bundling Vite + Workers together: `@cloudflare/vite-plugin`) [[1]](https://developers.cloudflare.com/workers/framework-guides/web-apps/react/), [[2]](https://security.snyk.io/package/npm/wrangler)
- **Free Plan Limits & Breaking Config Changes (Dec 2026):**
  - **Free Plan Requirement:** Workers Free plan only supports SQLite-backed Durable Objects (5 GB total storage, 5M row reads/day, 100k row writes/day, 100k requests/day, 13,000 GB-s/day duration). Using KV-backed `new_classes` fails on Free accounts.
  - **`[[migrations]]` vs `[exports]` (Critical 2026 Change):** Cloudflare Durable Object class exports docs introduced declarative `[exports.<ClassName>]` (`type = "durable-object"`, `storage = "sqlite"`) to replace `[[migrations]]`. `exports` and `migrations` are mutually exclusive in a single Worker (and migrating from `migrations` to `exports` is one-way). Existing or explicit `[[migrations]]` setups using `new_sqlite_classes` remain fully supported.
  - **Removed Wrangler v4 Keys:** Do not include `usage_model`, top-level `type`, `node_compat` (use `compatibility_flags = ["nodejs_compat"]`), or `ws.accept()` (standard `accept()` prevents hibernation and bills full wall-clock duration; always use `this.ctx.acceptWebSocket(server)`). [[1]](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/), [[2]](https://developers.cloudflare.com/durable-objects/reference/durable-object-class-migrations-legacy/), [[3]](https://developers.cloudflare.com/containers/guides/migrate-to-durable-object-scheduling-policy/), [[4]](https://developers.cloudflare.com/workers/platform/pricing/), [[5]](https://developers.cloudflare.com/durable-objects/platform/pricing/), [[6]](https://developers.cloudflare.com/durable-objects/release-notes/), [[7]](https://developers.cloudflare.com/changelog/product/durable-objects/), [[8]](https://developers.cloudflare.com/durable-objects/examples/websocket-hibernation-server/), [[9]](https://developers.cloudflare.com/workers/wrangler/migration/update-v3-to-v4/)

### Minimal Verified Init (`wrangler.toml`)

```toml
name = "signaling-worker"
main = "src/index.ts"
compatibility_date = "2026-12-18"

[[durable_objects.bindings]]
name = "ROOM_BROKER"
class_name = "RoomBroker"

# Imperative SQLite migration syntax (Required on Free Plan if not using [exports])
# NOTE: Do NOT mix [[migrations]] with [exports.RoomBroker] in the same Worker.
[[migrations]]
tag = "v1"
new_sqlite_classes = ["RoomBroker"]

# Alternative 2026 declarative syntax for brand-new Workers (omit [[migrations]] if used):
# [exports.RoomBroker]
# type = "durable-object"
# storage = "sqlite"
```

### Minimal Verified Worker (`src/index.ts`)

```ts
import { DurableObject } from "cloudflare:workers";

export interface Env {
  ROOM_BROKER: DurableObjectNamespace<RoomBroker>;
}

export class RoomBroker extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Zero-duration-charge ping/pong while hibernated
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS peers (id TEXT PRIMARY KEY, joined_at INTEGER)"
    );
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Expected WebSocket", { status: 426 });
    }
    const [client, server] = Object.values(new WebSocketPair());
    const peerId = crypto.randomUUID();

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ peerId });
    this.ctx.storage.sql.exec("INSERT INTO peers (id, joined_at) VALUES (?, ?)", peerId, Date.now());

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    const { peerId } = ws.deserializeAttachment() as { peerId: string };
    for (const peer of this.ctx.getWebSockets()) {
      if (peer !== ws) peer.send(JSON.stringify({ from: peerId, data: message }));
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    const { peerId } = (ws.deserializeAttachment() ?? {}) as { peerId?: string };
    if (peerId) this.ctx.storage.sql.exec("DELETE FROM peers WHERE id = ?", peerId);
    ws.close(code, reason);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const id = env.ROOM_BROKER.idFromName(url.searchParams.get("room") ?? "default");
    return env.ROOM_BROKER.get(id).fetch(request);
  },
} satisfies ExportedHandler<Env>;
```

---

## Quick Version & Deprecation Matrix

| Package / Runtime | Verified Stable (Dec 2026) | Deprecated / Breaking Pattern | Current Verified Replacement |
| :--- | :--- | :--- | :--- |
| `react` / `react-dom` | `19.3.1` | Unpinned `@latest` catching canary builds or `forwardRef` boilerplate | Pin exact `"19.3.1"`; pass `ref` directly as a prop |
| `vite` / `@vitejs/plugin-react` | `8.4.4` / `6.3.1` | `@vitejs/plugin-react-oxc` / default Babel pipeline | `@vitejs/plugin-react@6.3.1` (uses Oxc + Rolldown natively) |
| `tailwindcss` + `@tailwindcss/vite` | `4.3.5` | `tailwind.config.js`, `postcss.config.js`, `@tailwind base/utilities` | `@tailwindcss/vite` plugin + `@import "tailwindcss";` + `@theme` |
| `motion` | `15.0.3` | `framer-motion` import, `motion(Comp)` | `import { motion } from "motion/react"`, `motion.create()`, `mass: "auto"` |
| `vite-plugin-pwa` | `2.0.0` | Node `<20.19.0`, `onRegistered` callback | Node `>=20.19.0`, `workbox-window@7.4.1`, `onRegisteredSW` |
| `wrangler` (Durable Objects) | `4.175.0` | `new_classes` (KV on Free plan), `ws.accept()`, `usage_model` | `new_sqlite_classes` (or `[exports.<Class>]` with `storage = "sqlite"`) + `ctx.acceptWebSocket()` |
````[cite: 1]

