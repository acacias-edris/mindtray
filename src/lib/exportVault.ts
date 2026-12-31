import {
  getAllCalendarEvents,
  getAllReverseTrackers,
  getAllStashItems,
  getAllTasks,
  getSettings,
} from "./db";
import type {
  CalendarEvent,
  ReverseTracker,
  StashItem,
  Task,
  UserSettings,
} from "../types/domain";

export const VAULT_EXPORT_SCHEMA_VERSION = 1 as const;

export interface RoomSecretExportRecord {
  roomId: string;
  name?: string;
  seed?: string;
  roomKey?: string;
  adminToken?: string;
  shareUrl?: string;
  [key: string]: unknown;
}

export interface VaultExportSnapshot {
  tasks: Task[];
  reverseTrackers: ReverseTracker[];
  stashItems: StashItem[];
  calendarEvents: CalendarEvent[];
  settings: UserSettings;
  exportedAt?: string | number | Date;
  roomSecrets?: RoomSecretExportRecord[];
  optInIncludeRoomSecrets?: boolean;
}

export interface JsonVaultExportOptions {
  optInIncludeRoomSecrets?: boolean;
  exportedAt?: string | number | Date;
}

export interface VaultJsonExportPayload {
  schemaVersion: typeof VAULT_EXPORT_SCHEMA_VERSION;
  exportedAt: string;
  tasks: Task[];
  reverseTrackers: ReverseTracker[];
  stashItems: StashItem[];
  calendarEvents: CalendarEvent[];
  settings: UserSettings;
  roomSecrets?: RoomSecretExportRecord[];
}

const SECRET_OBJECT_KEYS = new Set([
  "roomkey",
  "roomseed",
  "seed",
  "admintoken",
  "authtoken",
  "enckey",
  "privatekey",
  "roomsecrets",
]);

function toIsoTimestamp(value?: string | number | Date): string {
  if (value === undefined) return new Date().toISOString();
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString();
  }
  return date.toISOString();
}

function redactRoomSecretFragments(text: string): string {
  return text
    .replace(/#(?:roomkey|roomseed|seed)=[^\s"'&<>]+/gi, "")
    .replace(/#(?:roomkey|roomseed)\b[^\s"'&<>]*/gi, "")
    .replace(/(\/r\/[A-Za-z0-9_-]+)#[^\s"'&<>]+/g, "$1");
}

function sanitizeValueForExport<T>(value: T, includeRoomSecrets: boolean): T {
  if (includeRoomSecrets || value === null || value === undefined) {
    return value;
  }

  if (typeof value === "string") {
    return redactRoomSecretFragments(value) as T;
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValueForExport(item, false)) as T;
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_OBJECT_KEYS.has(key.toLowerCase())) {
        continue;
      }
      out[key] = sanitizeValueForExport(entry, false);
    }
    return out as T;
  }

  return value;
}

/**
 * Loads the Personal Vault stores from local IndexedDB into an export snapshot.
 * Never loads shared room `#roomKey` / seed secrets.
 */
export async function loadVaultExportSnapshot(
  exportedAt?: string | number | Date,
): Promise<VaultExportSnapshot> {
  const [tasks, reverseTrackers, stashItems, calendarEvents, settings] =
    await Promise.all([
      getAllTasks(),
      getAllReverseTrackers(),
      getAllStashItems(),
      getAllCalendarEvents(),
      getSettings(),
    ]);

  return {
    tasks,
    reverseTrackers,
    stashItems,
    calendarEvents,
    settings,
    exportedAt: toIsoTimestamp(exportedAt),
  };
}

/**
 * Builds a structured JSON export of the Personal Vault.
 * `#roomKey` / room seed secrets are strictly excluded unless
 * `optInIncludeRoomSecrets` is explicitly `true`.
 */
export function buildJsonVaultExport(
  snapshot: VaultExportSnapshot,
  options?: JsonVaultExportOptions,
): string {
  const includeRoomSecrets =
    options?.optInIncludeRoomSecrets !== undefined
      ? options.optInIncludeRoomSecrets === true
      : snapshot.optInIncludeRoomSecrets === true;

  const exportedAt = toIsoTimestamp(options?.exportedAt ?? snapshot.exportedAt);

  const payload: VaultJsonExportPayload = {
    schemaVersion: VAULT_EXPORT_SCHEMA_VERSION,
    exportedAt,
    tasks: sanitizeValueForExport(snapshot.tasks, includeRoomSecrets),
    reverseTrackers: sanitizeValueForExport(
      snapshot.reverseTrackers,
      includeRoomSecrets,
    ),
    stashItems: sanitizeValueForExport(snapshot.stashItems, includeRoomSecrets),
    calendarEvents: sanitizeValueForExport(
      snapshot.calendarEvents,
      includeRoomSecrets,
    ),
    settings: sanitizeValueForExport(snapshot.settings, includeRoomSecrets),
  };

  if (includeRoomSecrets && snapshot.roomSecrets !== undefined) {
    payload.roomSecrets = snapshot.roomSecrets;
  }

  return JSON.stringify(payload, null, 2);
}

function escapeMarkdownCell(value: string | undefined | null): string {
  if (!value) return "—";
  const cleaned = redactRoomSecretFragments(value)
    .replace(/\r?\n/g, " ")
    .replace(/\|/g, "\\|")
    .trim();
  return cleaned || "—";
}

function formatDateYmd(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toISOString().slice(0, 10);
}

function formatEventDateTime(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  return new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

function formatRolloverHour(hour: number): string {
  const safe = Number.isFinite(hour) ? Math.max(0, Math.min(23, Math.floor(hour))) : 4;
  return `${String(safe).padStart(2, "0")}:00`;
}

function formatTriageLabel(status: Task["triageStatus"]): string {
  if (status === "top3") return "Top 3";
  if (status === "tomorrow") return "Tomorrow";
  return "Inbox";
}

/**
 * Builds a clean human-readable Markdown export of the Personal Vault grouped into:
 * Today Tasks, Reverse Trackers, Home Stash, and Calendar Checklists.
 * Shared room `#roomKey` / seed secrets are never included.
 */
export function buildMarkdownVaultExport(snapshot: VaultExportSnapshot): string {
  const exportedAt = toIsoTimestamp(snapshot.exportedAt);
  const lines: string[] = [
    "# MindTray Personal Vault Export",
    "",
    `- **Schema Version:** ${VAULT_EXPORT_SCHEMA_VERSION}`,
    `- **Exported At:** ${exportedAt}`,
    `- **Night Owl Rollover:** ${formatRolloverHour(snapshot.settings.rolloverHour)}`,
    `- **Theme:** ${snapshot.settings.theme}`,
    "",
  ];

  // Today Tasks
  lines.push("## Today Tasks", "");
  if (snapshot.tasks.length === 0) {
    lines.push("_No tasks saved yet._", "");
  } else {
    lines.push(
      "| Status | Title | Bucket | Logical Date | Estimate | Context |",
      "| :--- | :--- | :--- | :--- | :--- | :--- |",
    );
    for (const task of snapshot.tasks) {
      const status = task.completed
        ? "[x] Done"
        : task.pinned
          ? "[*] Pinned"
          : "[ ] Open";
      const estimate = task.estimate ?? (task.estimateMinutes ? `${task.estimateMinutes}m` : undefined);
      const contextParts = [task.context, task.microStart ? `Start: ${task.microStart}` : undefined]
        .filter(Boolean)
        .join(" · ");
      lines.push(
        `| ${status} | ${escapeMarkdownCell(task.title)} | ${formatTriageLabel(task.triageStatus)} | ${escapeMarkdownCell(task.logicalDate)} | ${escapeMarkdownCell(estimate)} | ${escapeMarkdownCell(contextParts)} |`,
      );
    }
    lines.push("");
  }

  // Reverse Trackers
  lines.push("## Reverse Trackers", "");
  if (snapshot.reverseTrackers.length === 0) {
    lines.push("_No reverse trackers saved yet._", "");
  } else {
    lines.push(
      "| Item | Category | Last Done | Cadence | Note |",
      "| :--- | :--- | :--- | :--- | :--- |",
    );
    for (const tracker of snapshot.reverseTrackers) {
      const cadence =
        tracker.cadenceDays !== undefined ? `Every ${tracker.cadenceDays}d` : "—";
      lines.push(
        `| ${escapeMarkdownCell(tracker.title)} | ${escapeMarkdownCell(tracker.category)} | ${formatDateYmd(tracker.lastDoneAt)} | ${cadence} | ${escapeMarkdownCell(tracker.note)} |`,
      );
    }
    lines.push("");
  }

  // Home Stash
  lines.push("## Home Stash", "");
  if (snapshot.stashItems.length === 0) {
    lines.push("_No Home Stash items saved yet._", "");
  } else {
    lines.push(
      "| Item | Zone | Location | Tags | Note |",
      "| :--- | :--- | :--- | :--- | :--- |",
    );
    for (const item of snapshot.stashItems) {
      const tags = item.tags && item.tags.length > 0 ? item.tags.join(", ") : undefined;
      lines.push(
        `| ${escapeMarkdownCell(item.name)} | ${escapeMarkdownCell(item.zone)} | ${escapeMarkdownCell(item.location)} | ${escapeMarkdownCell(tags)} | ${escapeMarkdownCell(item.note)} |`,
      );
    }
    lines.push("");
  }

  // Calendar Checklists
  lines.push("## Calendar Checklists", "");
  if (snapshot.calendarEvents.length === 0) {
    lines.push("_No calendar events saved yet._", "");
  } else {
    for (const event of snapshot.calendarEvents) {
      const doneCount = event.checklist.filter((item) => item.checked).length;
      const ratio = `${doneCount}/${event.checklist.length}`;
      lines.push(`### ${escapeMarkdownCell(event.title)}`, "");
      lines.push(
        `- **Start:** ${formatEventDateTime(event.startAt)}`,
        `- **Source:** ${event.source}`,
        `- **Location:** ${escapeMarkdownCell(event.location)}`,
        `- **Checklist Progress:** ${ratio}`,
        "",
      );
      if (event.checklist.length === 0) {
        lines.push("_No prep checklist items yet._", "");
      } else {
        lines.push("| Done | Item | Stash Location |", "| :--- | :--- | :--- |");
        for (const item of event.checklist) {
          lines.push(
            `| ${item.checked ? "[x]" : "[ ]"} | ${escapeMarkdownCell(item.label)} | ${escapeMarkdownCell(item.stashLocation)} |`,
          );
        }
        lines.push("");
      }
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Generates a deterministic date-stamped filename for vault exports.
 */
export function buildVaultExportFilename(
  format: "json" | "md",
  now: Date = new Date(),
): string {
  const dateStamp = now.toISOString().slice(0, 10);
  return `mindtray-vault-${dateStamp}.${format}`;
}

/**
 * Triggers a strictly local file download using Blob + Object URL + anchor click.
 * Makes zero network requests and revokes the object URL cleanly.
 */
export function triggerLocalDownload(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  anchor.style.display = "none";

  try {
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    URL.revokeObjectURL(url);
  }
}

/**
 * Resolves the stateless `.ics` CORS proxy endpoint using optional
 * `import.meta.env.VITE_API_BASE_URL`, falling back to same-origin
 * `/api/ics-proxy?url=...`.
 */
export function resolveIcsProxyEndpoint(icsUrl: string): string {
  const encodedUrl = encodeURIComponent(icsUrl.trim());
  const configuredBase = (
    import.meta.env.VITE_API_BASE_URL as string | undefined
  )
    ?.trim()
    .replace(/\/+$/g, "");

  if (configuredBase) {
    return `${configuredBase}/api/ics-proxy?url=${encodedUrl}`;
  }
  return `/api/ics-proxy?url=${encodedUrl}`;
}
