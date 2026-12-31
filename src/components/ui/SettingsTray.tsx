import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  CalendarPlus,
  CheckCircle2,
  Download,
  FileJson,
  FileText,
  Moon,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { parseIcsEvents, suggestPrepChecklist } from "../../lib/calendarIcs";
import {
  clearVault,
  getAllCalendarEvents,
  putCalendarEvent,
  saveSettings,
} from "../../lib/db";
import {
  buildJsonVaultExport,
  buildMarkdownVaultExport,
  buildVaultExportFilename,
  loadVaultExportSnapshot,
  resolveIcsProxyEndpoint,
  triggerLocalDownload,
  type VaultExportSnapshot,
} from "../../lib/exportVault";
import { defaultSpatial, fastSpatial } from "../../lib/motion";
import { DEFAULT_ROLLOVER_HOUR } from "../../lib/nightOwl";
import type { CalendarEvent, StashItem } from "../../types/domain";
import { ExpressiveButton } from "./ExpressiveButton";
import { FloatingTray } from "./FloatingTray";
import { StateBanner } from "./StateBanner";

const ROLLOVER_HOUR_OPTIONS = [0, 1, 2, 3, 4, 5] as const;

export interface SettingsTrayProps {
  open: boolean;
  onClose: () => void;
  onVaultChange?: () => void;
  onRolloverHourChange?: (rolloverHour: number) => void;
  onCalendarImported?: (events: CalendarEvent[]) => void;
  onResetComplete?: () => void;
}

function formatHourLabel(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

async function readProxyErrorMessage(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: unknown };
    if (typeof data.error === "string" && data.error.trim().length > 0) {
      return data.error.trim();
    }
  } catch (parseError) {
    return describeError(
      parseError,
      `Calendar proxy returned HTTP ${response.status}.`,
    );
  }
  return `Calendar proxy returned HTTP ${response.status}.`;
}

function isValidHttpsCalendarUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === "https:";
  } catch (urlError) {
    void urlError;
    return false;
  }
}

export function SettingsTray({
  open,
  onClose,
  onVaultChange,
  onRolloverHourChange,
  onCalendarImported,
  onResetComplete,
}: SettingsTrayProps) {
  const [snapshot, setSnapshot] = useState<VaultExportSnapshot | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Night Owl Rollover Hour state
  const [rolloverHour, setRolloverHour] = useState<number>(DEFAULT_ROLLOVER_HOUR);
  const [isSavingRollover, setIsSavingRollover] = useState(false);
  const [rolloverStatus, setRolloverStatus] = useState<string | null>(null);
  const [rolloverError, setRolloverError] = useState<string | null>(null);

  // Calendar (.ics) subscription + file import state
  const [icsUrl, setIcsUrl] = useState("");
  const [isFetchingIcs, setIsFetchingIcs] = useState(false);
  const [isDragOverIcs, setIsDragOverIcs] = useState(false);
  const [icsStatus, setIcsStatus] = useState<string | null>(null);
  const [icsError, setIcsError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Export state
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  // Reset confirmation state (calm inline confirm — never window.confirm)
  const [isConfirmingReset, setIsConfirmingReset] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [resetStatus, setResetStatus] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);

  const loadSnapshot = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const loaded = await loadVaultExportSnapshot();
      setSnapshot(loaded);
      setRolloverHour(loaded.settings.rolloverHour);
    } catch (error) {
      setLoadError(
        describeError(
          error,
          "Could not read your local MindTray vault settings right now.",
        ),
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadVaultExportSnapshot()
      .then((loaded) => {
        if (cancelled) return;
        setSnapshot(loaded);
        setRolloverHour(loaded.settings.rolloverHour);
        setLoadError(null);
        setIsConfirmingReset(false);
        setRolloverStatus(null);
        setRolloverError(null);
        setIcsStatus(null);
        setIcsError(null);
        setExportStatus(null);
        setExportError(null);
        setResetStatus(null);
        setResetError(null);
        setIsLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          describeError(
            error,
            "Could not read your local MindTray vault settings right now.",
          ),
        );
        setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const totalRecordCount = snapshot
    ? snapshot.tasks.length +
      snapshot.reverseTrackers.length +
      snapshot.stashItems.length +
      snapshot.calendarEvents.length
    : 0;
  const isVaultEmpty = snapshot !== null && totalRecordCount === 0;

  const handleSelectRolloverHour = async (hour: number) => {
    setIsSavingRollover(true);
    setRolloverStatus(null);
    setRolloverError(null);
    try {
      const saved = await saveSettings({ rolloverHour: hour });
      setRolloverHour(saved.rolloverHour);
      setSnapshot((prev) => (prev ? { ...prev, settings: saved } : prev));
      setRolloverStatus(
        `Day now rolls over at ${formatHourLabel(saved.rolloverHour)}.`,
      );
      onRolloverHourChange?.(saved.rolloverHour);
      onVaultChange?.();
    } catch (error) {
      setRolloverError(
        describeError(error, "Could not save Night Owl rollover hour."),
      );
    } finally {
      setIsSavingRollover(false);
    }
  };

  const importIcsText = useCallback(
    async (icsText: string, stashItems: StashItem[]) => {
      const parsed = parseIcsEvents(icsText);
      if (parsed.length === 0) {
        setIcsError(
          "No active events were found in that .ics calendar feed.",
        );
        return;
      }

      const timestamp = Date.now();
      const imported: CalendarEvent[] = [];

      for (const ev of parsed) {
        const checklist = suggestPrepChecklist(ev.title, stashItems);
        const calendarEvent: CalendarEvent = {
          id: `ics-${ev.uid || timestamp}-${Math.random().toString(36).slice(2, 6)}`,
          title: ev.title,
          startAt: ev.startAt,
          endAt: ev.endAt,
          location: ev.location,
          source: "ics",
          externalId: ev.uid,
          checklist,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await putCalendarEvent(calendarEvent);
        imported.push(calendarEvent);
      }

      const allEvents = await getAllCalendarEvents();
      setSnapshot((prev) =>
        prev ? { ...prev, calendarEvents: allEvents } : prev,
      );
      setIcsStatus(
        `Imported ${imported.length} ${imported.length === 1 ? "event" : "events"} with prep checklists.`,
      );
      onCalendarImported?.(imported);
      onVaultChange?.();
    },
    [onCalendarImported, onVaultChange],
  );

  const handleFetchIcsUrl = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = icsUrl.trim();
    setIcsStatus(null);
    setIcsError(null);

    if (!trimmed) {
      setIcsError("Enter an HTTPS .ics calendar subscription URL first.");
      return;
    }

    if (!isValidHttpsCalendarUrl(trimmed)) {
      setIcsError("Use a valid HTTPS .ics calendar subscription URL.");
      return;
    }

    setIsFetchingIcs(true);
    try {
      const endpoint = resolveIcsProxyEndpoint(trimmed);
      const response = await fetch(endpoint, {
        method: "GET",
        headers: { Accept: "text/calendar, text/plain;q=0.9" },
      });

      if (!response.ok) {
        const message = await readProxyErrorMessage(response);
        setIcsError(message);
        return;
      }

      const icsText = await response.text();
      await importIcsText(icsText, snapshot?.stashItems ?? []);
    } catch (error) {
      setIcsError(
        describeError(
          error,
          "Could not reach the calendar proxy. Try dropping a local .ics file instead.",
        ),
      );
    } finally {
      setIsFetchingIcs(false);
    }
  };

  const handleIcsFile = async (file: File | undefined) => {
    if (!file) return;
    setIcsStatus(null);
    setIcsError(null);
    try {
      const text = await file.text();
      await importIcsText(text, snapshot?.stashItems ?? []);
    } catch (error) {
      setIcsError(
        describeError(
          error,
          "Could not read that .ics file. Export a fresh calendar file and try again.",
        ),
      );
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    void handleIcsFile(file);
  };

  const handleIcsDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragOverIcs(false);
    const file = event.dataTransfer.files?.[0];
    void handleIcsFile(file);
  };

  const handleExportJson = async () => {
    setExportStatus(null);
    setExportError(null);
    try {
      const current = await loadVaultExportSnapshot();
      setSnapshot(current);
      const filename = buildVaultExportFilename("json");
      const jsonContent = buildJsonVaultExport(current, {
        optInIncludeRoomSecrets: false,
      });
      triggerLocalDownload(
        filename,
        jsonContent,
        "application/json;charset=utf-8",
      );
      setExportStatus(`Downloaded ${filename} (no room secrets included).`);
    } catch (error) {
      setExportError(
        describeError(error, "Could not export JSON from your local vault."),
      );
    }
  };

  const handleExportMarkdown = async () => {
    setExportStatus(null);
    setExportError(null);
    try {
      const current = await loadVaultExportSnapshot();
      setSnapshot(current);
      const filename = buildVaultExportFilename("md");
      const markdownContent = buildMarkdownVaultExport(current);
      triggerLocalDownload(
        filename,
        markdownContent,
        "text/markdown;charset=utf-8",
      );
      setExportStatus(`Downloaded ${filename}.`);
    } catch (error) {
      setExportError(
        describeError(
          error,
          "Could not export Markdown from your local vault.",
        ),
      );
    }
  };

  const handleConfirmReset = async () => {
    setIsResetting(true);
    setResetError(null);
    setResetStatus(null);
    try {
      await clearVault();
      const fresh = await loadVaultExportSnapshot();
      setSnapshot(fresh);
      setRolloverHour(fresh.settings.rolloverHour);
      setIsConfirmingReset(false);
      setResetStatus("Vault reset to a clean blank state.");
      onRolloverHourChange?.(fresh.settings.rolloverHour);
      onResetComplete?.();
      onVaultChange?.();
    } catch (error) {
      setResetError(
        describeError(error, "Could not reset the local vault right now."),
      );
    } finally {
      setIsResetting(false);
    }
  };

  return (
    <FloatingTray
      open={open}
      onClose={onClose}
      title="Settings & Vault"
      subtitle="Local-first rollover, calendar prep & backup"
    >
      {isLoading && (
        <div
          role="status"
          aria-label="Loading vault settings"
          className="space-y-3"
        >
          <div className="h-24 rounded-[20px] tonal-skeleton" />
          <div className="h-32 rounded-[20px] tonal-skeleton" />
          <div className="h-24 rounded-[20px] tonal-skeleton" />
        </div>
      )}

      {!isLoading && loadError && (
        <StateBanner
          mode="error"
          errorTitle="Could not open vault settings"
          errorMessage={loadError}
          onRetry={() => {
            void loadSnapshot();
          }}
        />
      )}

      {!isLoading && !loadError && (
        <div className="divide-y divide-[var(--border-subtle)]">
          {isVaultEmpty && (
            <div
              role="status"
              className="mb-4 rounded-[18px] bg-[var(--surface-container-low)] p-3.5 flex items-start gap-2.5"
            >
              <CheckCircle2
                aria-hidden="true"
                className="w-4 h-4 mt-0.5 shrink-0 text-[var(--status-sage-text)]"
              />
              <p className="text-[13px] text-[var(--text-secondary)]">
                Your Personal Vault is currently blank. Adjust your rollover
                hour, import an .ics calendar, or export once you add items.
              </p>
            </div>
          )}

          {/* 1. Night Owl Rollover Hour */}
          <section
            aria-labelledby="settings-rollover-heading"
            className="pb-5 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 w-8 h-8 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] grid place-items-center shrink-0">
                <Moon aria-hidden="true" className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3
                  id="settings-rollover-heading"
                  className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
                >
                  Night Owl Rollover Hour
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--text-primary)]">
                  Late-night tasks stay in “today” until{" "}
                  <span className="font-semibold tabular-nums text-[var(--accent-terracotta-text)]">
                    {formatHourLabel(rolloverHour)}
                  </span>
                  .
                </p>
              </div>
            </div>

            <div
              role="group"
              aria-label="Night Owl Rollover Hour"
              className="grid grid-cols-3 gap-2"
            >
              {ROLLOVER_HOUR_OPTIONS.map((hour) => {
                const isActive = rolloverHour === hour;
                return (
                  <motion.button
                    key={hour}
                    type="button"
                    aria-pressed={isActive}
                    disabled={isSavingRollover}
                    onClick={() => {
                      void handleSelectRolloverHour(hour);
                    }}
                    whileTap={isSavingRollover ? undefined : { scale: 0.96 }}
                    transition={fastSpatial}
                    className={`min-h-[44px] px-3 rounded-[14px] text-[14px] font-semibold tabular-nums transition-colors cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)] disabled:opacity-60 disabled:cursor-not-allowed ${
                      isActive
                        ? "bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)]"
                        : "bg-[var(--surface-container-low)] text-[var(--text-primary)] hover:bg-[var(--surface-container)]"
                    }`}
                  >
                    {formatHourLabel(hour)}
                  </motion.button>
                );
              })}
            </div>

            {rolloverStatus && (
              <p
                role="status"
                className="text-[12px] font-medium text-[var(--status-sage-text)] bg-[var(--status-sage-soft)] rounded-[12px] px-3 py-2 flex items-center gap-2"
              >
                <CheckCircle2 aria-hidden="true" className="w-4 h-4 shrink-0" />
                <span>{rolloverStatus}</span>
              </p>
            )}

            {rolloverError && (
              <p
                role="alert"
                className="text-[12px] font-medium text-[var(--text-primary)] bg-[var(--status-clay-soft)] rounded-[12px] px-3 py-2 flex items-center gap-2"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="w-4 h-4 shrink-0 text-[var(--status-clay)]"
                />
                <span>{rolloverError}</span>
              </p>
            )}
          </section>

          {/* 2. Calendar (.ics) Subscription URL & Local File Drop */}
          <section
            aria-labelledby="settings-calendar-heading"
            className="py-5 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 w-8 h-8 rounded-full bg-[var(--status-amber-soft)] text-[var(--status-amber-text)] grid place-items-center shrink-0">
                <CalendarPlus aria-hidden="true" className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3
                  id="settings-calendar-heading"
                  className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
                >
                  Calendar Prep (.ics)
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Fetch a read-only HTTPS .ics link via the zero-log proxy or
                  import a local file.
                </p>
              </div>
            </div>

            <form onSubmit={(event) => void handleFetchIcsUrl(event)} className="space-y-2">
              <label
                htmlFor="settings-ics-url-input"
                className="block text-[12px] font-semibold text-[var(--text-secondary)]"
              >
                Subscription URL (.ics)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="settings-ics-url-input"
                  type="url"
                  value={icsUrl}
                  onChange={(event) => setIcsUrl(event.target.value)}
                  placeholder="https://calendar.example.com/feed.ics"
                  autoComplete="off"
                  spellCheck={false}
                  className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-[14px] bg-[var(--surface-container-low)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
                />
                <ExpressiveButton
                  type="submit"
                  variant="tonal"
                  size="sm"
                  disabled={isFetchingIcs || !icsUrl.trim()}
                  className="shrink-0"
                >
                  {isFetchingIcs ? "Fetching…" : "Fetch .ics"}
                </ExpressiveButton>
              </div>
            </form>

            <div
              onDragOver={(event) => {
                event.preventDefault();
                setIsDragOverIcs(true);
              }}
              onDragLeave={() => setIsDragOverIcs(false)}
              onDrop={handleIcsDrop}
              className={`min-h-[48px] rounded-[16px] px-3.5 py-2 flex items-center justify-between gap-2 transition-colors ${
                isDragOverIcs
                  ? "bg-[var(--accent-terracotta-soft)] ring-2 ring-[var(--accent-terracotta)]"
                  : "bg-[var(--surface-container-low)]"
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Upload
                  aria-hidden="true"
                  className="w-4 h-4 shrink-0 text-[var(--text-secondary)]"
                />
                <p className="text-[13px] text-[var(--text-secondary)] truncate">
                  Drop a local <span className="font-semibold text-[var(--text-primary)]">.ics</span> file
                </p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".ics,text/calendar"
                onChange={handleFileInputChange}
                className="sr-only"
                aria-label="Choose local .ics calendar file"
              />
              <ExpressiveButton
                variant="surface"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="shrink-0 border-0 bg-[var(--surface-card)]"
              >
                Choose .ics file
              </ExpressiveButton>
            </div>

            {isFetchingIcs && (
              <div
                role="status"
                aria-label="Fetching calendar feed"
                className="h-10 rounded-[12px] tonal-skeleton"
              />
            )}

            {icsStatus && (
              <p
                role="status"
                className="text-[12px] font-medium text-[var(--status-sage-text)] bg-[var(--status-sage-soft)] rounded-[12px] px-3 py-2 flex items-center gap-2"
              >
                <CheckCircle2 aria-hidden="true" className="w-4 h-4 shrink-0" />
                <span>{icsStatus}</span>
              </p>
            )}

            {icsError && (
              <p
                role="alert"
                className="text-[12px] font-medium text-[var(--text-primary)] bg-[var(--status-clay-soft)] rounded-[12px] px-3 py-2 flex items-center gap-2"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="w-4 h-4 shrink-0 text-[var(--status-clay)]"
                />
                <span>{icsError}</span>
              </p>
            )}
          </section>

          {/* 3. Data Export */}
          <section
            aria-labelledby="settings-export-heading"
            className="py-5 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 w-8 h-8 rounded-full bg-[var(--status-sage-soft)] text-[var(--status-sage-text)] grid place-items-center shrink-0">
                <Download aria-hidden="true" className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3
                  id="settings-export-heading"
                  className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
                >
                  Data Export
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Download a local backup directly from IndexedDB — zero network
                  calls.
                </p>
              </div>
            </div>

            {snapshot && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-[12px] bg-[var(--surface-container-low)] px-2.5 py-2 text-center">
                  <p className="text-[15px] font-bold tabular-nums text-[var(--text-primary)]">
                    {snapshot.tasks.length}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Tasks
                  </p>
                </div>
                <div className="rounded-[12px] bg-[var(--surface-container-low)] px-2.5 py-2 text-center">
                  <p className="text-[15px] font-bold tabular-nums text-[var(--text-primary)]">
                    {snapshot.reverseTrackers.length}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Trackers
                  </p>
                </div>
                <div className="rounded-[12px] bg-[var(--surface-container-low)] px-2.5 py-2 text-center">
                  <p className="text-[15px] font-bold tabular-nums text-[var(--text-primary)]">
                    {snapshot.stashItems.length}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Stash
                  </p>
                </div>
                <div className="rounded-[12px] bg-[var(--surface-container-low)] px-2.5 py-2 text-center">
                  <p className="text-[15px] font-bold tabular-nums text-[var(--text-primary)]">
                    {snapshot.calendarEvents.length}
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    Events
                  </p>
                </div>
              </div>
            )}

            <p className="text-[12px] text-[var(--text-secondary)] flex items-center gap-1.5">
              <ShieldCheck
                aria-hidden="true"
                className="w-4 h-4 shrink-0 text-[var(--status-sage-text)]"
              />
              <span>Shared room #roomKey secrets are excluded by default.</span>
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <ExpressiveButton
                variant="primary"
                size="sm"
                onClick={() => {
                  void handleExportJson();
                }}
              >
                <FileJson aria-hidden="true" className="w-4 h-4" />
                <span>Export JSON</span>
              </ExpressiveButton>
              <ExpressiveButton
                variant="surface"
                size="sm"
                onClick={() => {
                  void handleExportMarkdown();
                }}
              >
                <FileText aria-hidden="true" className="w-4 h-4" />
                <span>Export Markdown</span>
              </ExpressiveButton>
            </div>

            {exportStatus && (
              <p
                role="status"
                className="text-[12px] font-medium text-[var(--status-sage-text)] bg-[var(--status-sage-soft)] rounded-[12px] px-3 py-2 flex items-center gap-2"
              >
                <CheckCircle2 aria-hidden="true" className="w-4 h-4 shrink-0" />
                <span>{exportStatus}</span>
              </p>
            )}

            {exportError && (
              <p
                role="alert"
                className="text-[12px] font-medium text-[var(--text-primary)] bg-[var(--status-clay-soft)] rounded-[12px] px-3 py-2 flex items-center gap-2"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="w-4 h-4 shrink-0 text-[var(--status-clay)]"
                />
                <span>{exportError}</span>
              </p>
            )}
          </section>

          {/* 4. Reset to Blank Vault (Calm Inline Confirmation) */}
          <section
            aria-labelledby="settings-reset-heading"
            className="pt-5 pb-2 space-y-3"
          >
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 w-8 h-8 rounded-full bg-[var(--surface-container)] text-[var(--text-secondary)] grid place-items-center shrink-0">
                <RotateCcw aria-hidden="true" className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h3
                  id="settings-reset-heading"
                  className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
                >
                  Reset Vault
                </h3>
                <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                  Clear local tasks, trackers, Home Stash, calendar events, and
                  settings on this device. Export first if you want a backup.
                </p>
              </div>
            </div>

            <AnimatePresence initial={false}>
              {!isConfirmingReset ? (
                <motion.div
                  key="reset-trigger"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={defaultSpatial}
                >
                  <ExpressiveButton
                    variant="surface"
                    size="sm"
                    onClick={() => {
                      setResetStatus(null);
                      setResetError(null);
                      setIsConfirmingReset(true);
                    }}
                  >
                    Reset to Blank Vault
                  </ExpressiveButton>
                </motion.div>
              ) : (
                <motion.div
                  key="reset-confirm"
                  role="alertdialog"
                  aria-label="Confirm resetting to blank vault"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={defaultSpatial}
                  className="rounded-[16px] bg-[var(--status-amber-soft)] p-3.5 space-y-3"
                >
                  <p className="text-[13px] font-medium text-[var(--status-amber-text)]">
                    This removes all Personal Vault records stored on this
                    device and cannot be undone.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <motion.button
                      type="button"
                      disabled={isResetting}
                      onClick={() => {
                        void handleConfirmReset();
                      }}
                      whileTap={isResetting ? undefined : { scale: 0.96 }}
                      transition={fastSpatial}
                      className="min-h-[44px] px-4 py-2 rounded-full bg-[var(--status-clay)] text-[var(--accent-on-primary)] text-[13px] font-semibold cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2 disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {isResetting ? "Resetting…" : "Confirm Reset"}
                    </motion.button>
                    <ExpressiveButton
                      variant="surface"
                      size="sm"
                      disabled={isResetting}
                      onClick={() => setIsConfirmingReset(false)}
                    >
                      Cancel
                    </ExpressiveButton>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {resetStatus && (
              <p
                role="status"
                className="text-[12px] font-medium text-[var(--status-sage-text)] bg-[var(--status-sage-soft)] rounded-[12px] px-3 py-2 flex items-center gap-2"
              >
                <CheckCircle2 aria-hidden="true" className="w-4 h-4 shrink-0" />
                <span>{resetStatus}</span>
              </p>
            )}

            {resetError && (
              <p
                role="alert"
                className="text-[12px] font-medium text-[var(--text-primary)] bg-[var(--status-clay-soft)] rounded-[12px] px-3 py-2 flex items-center gap-2"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="w-4 h-4 shrink-0 text-[var(--status-clay)]"
                />
                <span>{resetError}</span>
              </p>
            )}
          </section>
        </div>
      )}
    </FloatingTray>
  );
}
