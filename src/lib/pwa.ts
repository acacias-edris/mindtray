import { registerSW } from "virtual:pwa-register";

export type MindTrayTheme = "daylight" | "night-owl";

export const THEME_COLOR_HEX: Record<MindTrayTheme, string> = {
  daylight: "#F8F4EE",
  "night-owl": "#171412",
};

export interface PwaStatus {
  isOffline: boolean;
  offlineReady: boolean;
  needRefresh: boolean;
  isRegistered: boolean;
  swScriptUrl: string | null;
  registrationError: string | null;
}

export type PwaStatusListener = (status: Readonly<PwaStatus>) => void;

export interface MindTrayPwaCallbacks {
  onOfflineReady?: () => void;
  onNeedRefresh?: () => void;
  onRegistered?: (
    swScriptUrl: string,
    registration: ServiceWorkerRegistration | undefined,
  ) => void;
  onRegisterError?: (error: unknown) => void;
}

export interface MindTrayPwaController {
  updateServiceWorker: (reloadPage?: boolean) => Promise<void>;
  getStatus: () => Readonly<PwaStatus>;
  subscribe: (listener: PwaStatusListener) => () => void;
}

const listeners = new Set<PwaStatusListener>();

let status: PwaStatus = {
  isOffline: typeof navigator !== "undefined" ? !navigator.onLine : false,
  offlineReady: false,
  needRefresh: false,
  isRegistered: false,
  swScriptUrl: null,
  registrationError: null,
};

let updateServiceWorkerFn: ((reloadPage?: boolean) => Promise<void>) | null =
  null;
let hasBoundNetworkListeners = false;

function notifyListeners(): void {
  for (const listener of listeners) {
    listener(status);
  }
}

function updateStatus(patch: Partial<PwaStatus>): void {
  const next: PwaStatus = { ...status, ...patch };
  const changed =
    next.isOffline !== status.isOffline ||
    next.offlineReady !== status.offlineReady ||
    next.needRefresh !== status.needRefresh ||
    next.isRegistered !== status.isRegistered ||
    next.swScriptUrl !== status.swScriptUrl ||
    next.registrationError !== status.registrationError;

  if (!changed) return;
  status = next;
  notifyListeners();
}

function handleOnline(): void {
  updateStatus({ isOffline: false });
}

function handleOffline(): void {
  updateStatus({ isOffline: true });
}

function ensureNetworkListeners(): void {
  if (hasBoundNetworkListeners || typeof window === "undefined") return;
  window.addEventListener("online", handleOnline);
  window.addEventListener("offline", handleOffline);
  hasBoundNetworkListeners = true;
}

function detachNetworkListenersIfIdle(): void {
  if (
    !hasBoundNetworkListeners ||
    listeners.size > 0 ||
    typeof window === "undefined"
  ) {
    return;
  }
  window.removeEventListener("online", handleOnline);
  window.removeEventListener("offline", handleOffline);
  hasBoundNetworkListeners = false;
}

/**
 * Dynamically updates the document `<meta name="theme-color">` tag
 * to match the active Daylight (`#F8F4EE`) or Night Owl (`#171412`) canvas.
 */
export function syncThemeColorMeta(theme: MindTrayTheme): string {
  const color = THEME_COLOR_HEX[theme];
  if (typeof document === "undefined") {
    return color;
  }

  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    document.head.appendChild(meta);
  }

  meta.setAttribute("content", color);
  return color;
}

/**
 * Returns the current immutable PWA status snapshot (safe for `useSyncExternalStore`).
 */
export function getPwaStatus(): Readonly<PwaStatus> {
  return status;
}

/**
 * Subscribes to offline, offline-ready, update-available, and registration status changes.
 */
export function subscribePwaStatus(listener: PwaStatusListener): () => void {
  ensureNetworkListeners();
  listeners.add(listener);
  if (typeof navigator !== "undefined") {
    updateStatus({ isOffline: !navigator.onLine });
  }

  return () => {
    listeners.delete(listener);
    detachNetworkListenersIfIdle();
  };
}

/**
 * Applies a pending Service Worker update when available.
 */
export async function applyMindTrayPwaUpdate(
  reloadPage = true,
): Promise<void> {
  if (!updateServiceWorkerFn) {
    return;
  }
  await updateServiceWorkerFn(reloadPage);
}

/**
 * Registers the MindTray Service Worker via `virtual:pwa-register` using `onRegisteredSW`
 * (avoiding the deprecated `onRegistered` option in `vite-plugin-pwa` v2).
 */
export function registerMindTrayPwa(
  callbacks?: MindTrayPwaCallbacks,
): MindTrayPwaController {
  ensureNetworkListeners();

  if (typeof window !== "undefined" && "serviceWorker" in navigator) {
    updateServiceWorkerFn = registerSW({
      onOfflineReady() {
        updateStatus({ offlineReady: true });
        callbacks?.onOfflineReady?.();
      },
      onNeedRefresh() {
        updateStatus({ needRefresh: true });
        callbacks?.onNeedRefresh?.();
      },
      onRegisteredSW(swScriptUrl, registration) {
        updateStatus({
          isRegistered: true,
          swScriptUrl,
          registrationError: null,
        });
        callbacks?.onRegistered?.(swScriptUrl, registration);
      },
      onRegisterError(error: unknown) {
        const message =
          error instanceof Error ? error.message : String(error);
        updateStatus({ registrationError: message });
        if (callbacks?.onRegisterError) {
          callbacks.onRegisterError(error);
        } else {
          console.error(
            "[MindTray PWA] Service worker registration failed:",
            error,
          );
        }
      },
    });
  }

  return {
    updateServiceWorker: applyMindTrayPwaUpdate,
    getStatus: getPwaStatus,
    subscribe: subscribePwaStatus,
  };
}
