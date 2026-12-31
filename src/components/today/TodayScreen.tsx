import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  CalendarPlus,
  Inbox,
  Moon,
  Pin,
  Plus,
  RefreshCw,
  Settings,
  Sun,
  Upload,
} from "lucide-react";
import { motion } from "motion/react";
import { parseIcsEvents, suggestPrepChecklist } from "../../lib/calendarIcs";
import {
  clearVault,
  getAllCalendarEvents,
  getAllStashItems,
  getAllTasks,
  getSettings,
  putCalendarEvent,
  putTask,
  saveSettings,
  seedDemoData,
  setPinnedTask,
  toggleEventChecklistItem,
  toggleTaskCompleted,
  updateTaskTriage,
} from "../../lib/db";
import { clearRoomsDb } from "../../lib/hlc";
import { hapticCheckOff, hapticSelection } from "../../lib/haptics";
import { fastEffects, slowSpatial } from "../../lib/motion";
import {
  addTaskNotificationActionListener,
  clearNativeOngoingTask,
  getNativeUpcomingEvents,
  isNativeAndroid,
  pinNativeOngoingTask,
} from "../../lib/nativeBridge";
import {
  addDaysToLogicalDate,
  DEFAULT_ROLLOVER_HOUR,
  getNightOwlHeader,
} from "../../lib/nightOwl";
import type {
  AppTheme,
  CalendarEvent,
  StashItem,
  Task,
  UserSettings,
} from "../../types/domain";
import { CompletionPill, CompletionProgressBar } from "../ui/CompletionMeter";
import { ExpressiveButton } from "../ui/ExpressiveButton";
import { FloatingTray } from "../ui/FloatingTray";
import { GroupedCardList, GroupedTaskRow } from "../ui/GroupedCard";
import { StateBanner, type ViewStateMode } from "../ui/StateBanner";
import { DemoBanner } from "./DemoBanner";
import { EventChecklistCard } from "./EventChecklistCard";
import { RealityCheckDeck } from "./RealityCheckDeck";
import { SingleTaskAnchor } from "./SingleTaskAnchor";

export type { AppTheme };

interface TodayScreenProps {
  theme: AppTheme;
  onToggleTheme: () => void;
  onTrayOpenChange?: (open: boolean) => void;
  vaultVersion?: number;
  onOpenMemory?: () => void;
  onOpenSettings?: () => void;
  demoModeActive?: boolean;
  simulatedNow?: Date | null;
  onStartDemo?: () => void;
  onExitDemo?: () => void;
  onRunDemoVoiceUtterance?: () => void;
  demoBannerDismissed?: boolean;
  onDismissDemoBanner?: () => void;
  isDemoBusy?: boolean;
}

const QA_MODES: { id: ViewStateMode; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "loading", label: "Loading" },
  { id: "empty", label: "Empty" },
  { id: "error", label: "Error" },
];

export function TodayScreen({
  theme,
  onToggleTheme,
  onTrayOpenChange,
  vaultVersion = 0,
  onOpenMemory,
  onOpenSettings,
  demoModeActive,
  simulatedNow = null,
  onStartDemo,
  onExitDemo,
  onRunDemoVoiceUtterance,
  demoBannerDismissed,
  onDismissDemoBanner,
  isDemoBusy = false,
}: TodayScreenProps) {
  const [liveNow, setLiveNow] = useState(() => new Date());
  const now = simulatedNow ?? liveNow;
  const [tasks, setTasks] = useState<Task[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [stashItems, setStashItems] = useState<StashItem[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [viewModeOverride, setViewModeOverride] = useState<ViewStateMode | null>(
    null,
  );
  const [isTriageOpen, setIsTriageOpen] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [quickEventTitle, setQuickEventTitle] = useState("");
  const [isDragOverIcs, setIsDragOverIcs] = useState(false);
  const [icsStatus, setIcsStatus] = useState<string | null>(null);
  const [icsError, setIcsError] = useState<string | null>(null);
  const [isSyncingNativeCal, setIsSyncingNativeCal] = useState(false);
  const [snoozeNotice, setSnoozeNotice] = useState<string | null>(null);
  const icsInputRef = useRef<HTMLInputElement | null>(null);
  const snoozeTimerRef = useRef<number | null>(null);
  const nativeAndroid = isNativeAndroid();

  const showQaSwitcher = import.meta.env.DEV;
  const rolloverHour = settings?.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;

  const header = useMemo(
    () => getNightOwlHeader(now, rolloverHour),
    [now, rolloverHour],
  );

  useEffect(() => {
    if (simulatedNow) return;
    const interval = window.setInterval(() => {
      setLiveNow(new Date());
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [simulatedNow]);

  const loadVault = useCallback(async () => {
    try {
      setErrorMessage(null);
      const [loadedTasks, loadedEvents, loadedStash, loadedSettings] =
        await Promise.all([
          getAllTasks(),
          getAllCalendarEvents(),
          getAllStashItems(),
          getSettings(),
        ]);
      setTasks(loadedTasks);
      setEvents(loadedEvents);
      setStashItems(loadedStash);
      setSettings(loadedSettings);
    } catch {
      setErrorMessage("Could not open your local MindTray vault.");
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVault();
  }, [loadVault, vaultVersion]);

  const setTriageOpen = (open: boolean) => {
    setIsTriageOpen(open);
    onTrayOpenChange?.(open);
  };

  const top3Tasks = useMemo(
    () =>
      tasks.filter(
        (t) => t.triageStatus === "top3" && t.logicalDate === header.logicalDate,
      ),
    [tasks, header.logicalDate],
  );
  const activeTop3Tasks = top3Tasks.filter((t) => !t.completed);
  const completedTop3Tasks = top3Tasks.filter((t) => t.completed);
  const inboxTasks = useMemo(
    () => tasks.filter((t) => t.triageStatus === "inbox" && !t.completed),
    [tasks],
  );
  const tomorrowTasks = useMemo(
    () => tasks.filter((t) => t.triageStatus === "tomorrow" && !t.completed),
    [tasks],
  );
  const pinnedTask = useMemo(() => {
    const pinnedId = settings?.pinnedTaskId;
    if (!pinnedId) return null;
    return tasks.find((t) => t.id === pinnedId && !t.completed) ?? null;
  }, [tasks, settings]);

  const nextEvent = useMemo(() => {
    if (events.length === 0) return null;
    const nowMs = now.getTime();
    return events.find((ev) => ev.startAt >= nowMs - 3_600_000) ?? null;
  }, [events, now]);

  const isVaultEmpty =
    !isLoading && !errorMessage && tasks.length === 0 && events.length === 0;

  const effectiveViewMode: ViewStateMode =
    viewModeOverride ??
    (isLoading
      ? "loading"
      : errorMessage
        ? "error"
        : isVaultEmpty
          ? "empty"
          : "default");

  const effectiveDemoActive =
    demoModeActive ?? Boolean(settings?.demoModeEnabled);
  const showDemoBanner =
    effectiveViewMode !== "loading" &&
    (effectiveDemoActive || effectiveViewMode === "empty");

  const handleSeedDemo = async () => {
    if (onStartDemo) {
      setViewModeOverride(null);
      onStartDemo();
      return;
    }
    setIsLoading(true);
    setViewModeOverride(null);
    await seedDemoData(header.logicalDate, now.getTime());
    await loadVault();
  };

  const handleExitDemoAction = async () => {
    if (onExitDemo) {
      setViewModeOverride(null);
      onExitDemo();
      return;
    }
    setIsLoading(true);
    setViewModeOverride(null);
    await Promise.all([clearVault(), clearRoomsDb()]);
    await loadVault();
  };

  const handleAddTask = async (event: FormEvent) => {
    event.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;
    const timestamp = Date.now();
    const triageStatus = activeTop3Tasks.length < 3 ? "top3" : "inbox";
    const task: Task = {
      id: `task-${timestamp}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      completed: false,
      pinned: false,
      triageStatus,
      logicalDate: header.logicalDate,
      sortOrder: tasks.length,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putTask(task);
    setNewTaskTitle("");
    setTasks((prev) => [...prev, task]);
  };

  const handleToggleTask = async (taskId: string) => {
    void hapticCheckOff();
    const updated = await toggleTaskCompleted(taskId);
    if (!updated) return;
    setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
    if (updated.completed && settings?.pinnedTaskId === taskId) {
      void clearNativeOngoingTask();
      const nextSettings = await setPinnedTask(null);
      setSettings(nextSettings);
    }
  };

  const handlePinTask = async (taskId: string) => {
    void hapticSelection();
    const nextId = settings?.pinnedTaskId === taskId ? null : taskId;
    if (nextId === null) {
      void clearNativeOngoingTask();
    }
    const nextSettings = await setPinnedTask(nextId);
    setSettings(nextSettings);
    setTasks((prev) =>
      prev.map((t) => ({ ...t, pinned: nextId !== null && t.id === nextId })),
    );
  };

  const handleToggleTimer = async (
    nextRunning: boolean,
    elapsedSeconds: number,
  ) => {
    if (nextRunning) {
      setSnoozeNotice(null);
      if (snoozeTimerRef.current !== null) {
        window.clearTimeout(snoozeTimerRef.current);
        snoozeTimerRef.current = null;
      }
    }
    const timestamp = Date.now();
    const nextSettings = await saveSettings({
      timerRunning: nextRunning,
      timerStartedAt: nextRunning ? timestamp : null,
      timerAccumulatedSeconds: elapsedSeconds,
      updatedAt: timestamp,
    });
    setSettings(nextSettings);
  };

  const handleUnpin = async () => {
    setSnoozeNotice(null);
    if (snoozeTimerRef.current !== null) {
      window.clearTimeout(snoozeTimerRef.current);
      snoozeTimerRef.current = null;
    }
    void clearNativeOngoingTask();
    const nextSettings = await setPinnedTask(null);
    setSettings(nextSettings);
    setTasks((prev) => prev.map((t) => ({ ...t, pinned: false })));
  };

  const handleCompletePinned = async (taskId: string) => {
    setSnoozeNotice(null);
    if (snoozeTimerRef.current !== null) {
      window.clearTimeout(snoozeTimerRef.current);
      snoozeTimerRef.current = null;
    }
    void clearNativeOngoingTask();
    const updated = await toggleTaskCompleted(taskId);
    if (updated) {
      setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
    }
    const nextSettings = await setPinnedTask(null);
    setSettings(nextSettings);
  };

  // Listen for Android Ongoing Notification "Done", "Snooze 15m", and swipe-dismiss events.
  const latestPinnedRef = useRef<{
    task: Task | null;
    settings: UserSettings | null;
  }>({ task: null, settings: null });
  latestPinnedRef.current = { task: pinnedTask, settings };

  useEffect(() => {
    if (!nativeAndroid) return;
    let active = true;
    let removeFn: (() => Promise<void>) | null = null;

    void addTaskNotificationActionListener((event) => {
      if (!active) return;

      if (event.action === "done") {
        void hapticCheckOff();
        void (async () => {
          setSnoozeNotice(null);
          const updated = await toggleTaskCompleted(event.taskId);
          if (updated) {
            setTasks((prev) =>
              prev.map((t) => (t.id === event.taskId ? updated : t)),
            );
          }
          const nextSettings = await setPinnedTask(null);
          setSettings(nextSettings);
        })();
        return;
      }

      if (event.action === "snooze_15m") {
        const currentSettings = latestPinnedRef.current.settings;
        const nowMs = Date.now();
        const elapsed =
          currentSettings?.timerRunning && currentSettings.timerStartedAt
            ? Math.max(
                0,
                Math.floor(
                  currentSettings.timerAccumulatedSeconds +
                    (nowMs - currentSettings.timerStartedAt) / 1000,
                ),
              )
            : currentSettings?.timerAccumulatedSeconds ?? 0;

        void saveSettings({
          timerRunning: false,
          timerStartedAt: null,
          timerAccumulatedSeconds: elapsed,
          updatedAt: nowMs,
        }).then((next) => setSettings(next));

        const minutes = event.snoozeMinutes ?? 15;
        setSnoozeNotice(
          `Snoozed for ${minutes}m — tap Resume or Re-pin anytime.`,
        );

        if (snoozeTimerRef.current !== null) {
          window.clearTimeout(snoozeTimerRef.current);
        }
        snoozeTimerRef.current = window.setTimeout(() => {
          snoozeTimerRef.current = null;
          setSnoozeNotice(null);
          const pinned = latestPinnedRef.current.task;
          if (pinned && pinned.id === event.taskId) {
            void pinNativeOngoingTask({
              taskId: pinned.id,
              title: pinned.title,
              subtitle: pinned.microStart
                ? `2m start: ${pinned.microStart}`
                : "Paused · Focus Anchor",
            });
          }
        }, minutes * 60_000);
        return;
      }

      if (event.action === "dismissed") {
        setSnoozeNotice(null);
      }
    }).then((handle) => {
      if (!active) {
        void handle.remove();
        return;
      }
      removeFn = handle.remove;
    });

    return () => {
      active = false;
      if (snoozeTimerRef.current !== null) {
        window.clearTimeout(snoozeTimerRef.current);
        snoozeTimerRef.current = null;
      }
      if (removeFn) {
        void removeFn();
      }
    };
  }, [nativeAndroid]);

  const handleKeepInTop3 = async (task: Task) => {
    void hapticSelection();
    const updated = await updateTaskTriage(task.id, {
      triageStatus: "top3",
      logicalDate: header.logicalDate,
    });
    if (!updated) return;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
  };

  const handleMoveToTomorrow = async (task: Task) => {
    void hapticSelection();
    const updated = await updateTaskTriage(task.id, {
      triageStatus: "tomorrow",
      logicalDate: addDaysToLogicalDate(header.logicalDate, 1),
    });
    if (!updated) return;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
  };

  const handleSaveMicroStart = async (task: Task, microStart: string) => {
    const updated = await updateTaskTriage(task.id, { microStart });
    if (!updated) return;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
  };

  const handleTogglePrepItem = async (eventId: string, itemId: string) => {
    const updated = await toggleEventChecklistItem(eventId, itemId);
    if (!updated) return;
    setEvents((prev) => prev.map((ev) => (ev.id === eventId ? updated : ev)));
  };

  const importIcsText = async (icsText: string) => {
    try {
      setIcsError(null);
      setIcsStatus(null);
      const parsed = parseIcsEvents(icsText);
      if (parsed.length === 0) {
        setIcsError("No active events found in that .ics file.");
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

      const refreshed = await getAllCalendarEvents();
      setEvents(refreshed);
      setIcsStatus(
        `Imported ${imported.length} ${imported.length === 1 ? "event" : "events"} with prep checklists.`,
      );
    } catch {
      setIcsError("Could not read that .ics file. Try exporting a fresh calendar file.");
    }
  };

  const handleIcsFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    await importIcsText(text);
  };

  const handleIcsInputChange = (event: ChangeEvent<HTMLInputElement>) => {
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

  const handleQuickAddEvent = async (event: FormEvent) => {
    event.preventDefault();
    const title = quickEventTitle.trim();
    if (!title) return;
    const timestamp = Date.now();
    const startAt = timestamp + 3 * 3_600_000;
    const newEvent: CalendarEvent = {
      id: `event-${timestamp}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      startAt,
      source: "manual",
      checklist: suggestPrepChecklist(title, stashItems),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putCalendarEvent(newEvent);
    setQuickEventTitle("");
    setIcsError(null);
    setIcsStatus(`Added “${title}” with prep checklist.`);
    const refreshed = await getAllCalendarEvents();
    setEvents(refreshed);
  };

  const handleSyncNativeCalendars = async () => {
    if (isSyncingNativeCal) return;
    setIsSyncingNativeCal(true);
    setIcsError(null);
    setIcsStatus(null);
    try {
      const result = await getNativeUpcomingEvents(14);
      if (!result.available) {
        setIcsError("Phone calendar sync is available in the Android app.");
        return;
      }
      if (result.reason) {
        setIcsError(result.reason);
        return;
      }
      if (result.events.length === 0) {
        setIcsStatus("No upcoming phone calendar events found in the next 14 days.");
        return;
      }
      for (const ev of result.events) {
        const enriched: CalendarEvent = {
          ...ev,
          source: "native",
          checklist:
            ev.checklist.length > 0
              ? ev.checklist
              : suggestPrepChecklist(ev.title, stashItems),
        };
        await putCalendarEvent(enriched);
      }
      const refreshed = await getAllCalendarEvents();
      setEvents(refreshed);
      setIcsStatus(
        `Synced ${result.events.length} phone ${result.events.length === 1 ? "event" : "events"} with prep checklists.`,
      );
    } catch {
      setIcsError("Could not sync phone calendars. Check calendar permission in Settings.");
    } finally {
      setIsSyncingNativeCal(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={slowSpatial}
      className="mx-auto w-full max-w-[460px] lg:max-w-[960px] px-4 sm:px-6 pt-5 pb-[calc(128px+env(safe-area-inset-bottom))]"
    >
      {/* Hero Logical Clock & Theme Toggle */}
      <header className="flex items-start justify-between gap-4 mb-6">
        <div className="min-w-0">
          <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--accent-terracotta-text)]">
            {header.eyebrow}
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <h1 className="text-[26px] sm:text-[28px] font-bold tracking-[-0.025em] leading-[1.15] text-[var(--text-primary)]">
              {header.phaseLabel}
            </h1>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--surface-container)] text-[13px] font-semibold text-[var(--text-secondary)] tabular-nums [word-spacing:0.06em]">
              {header.remainingLabel}
            </span>
          </div>
          <p className="mt-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
            {header.subtext}
          </p>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          <motion.button
            type="button"
            onClick={onToggleTheme}
            aria-label={
              theme === "daylight"
                ? "Switch to Night Owl theme"
                : "Switch to Daylight Paper theme"
            }
            aria-pressed={theme === "night-owl"}
            whileTap={{ scale: 0.94 }}
            transition={fastEffects}
            className="shrink-0 min-h-[44px] px-3.5 rounded-full bg-[var(--surface-container-high)] flex items-center gap-2 text-[12px] font-semibold text-[var(--text-primary)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
          >
            {theme === "daylight" ? (
              <>
                <Moon className="w-4 h-4 text-[var(--accent-terracotta-text)]" />
                <span className="hidden sm:inline">Night Owl</span>
              </>
            ) : (
              <>
                <Sun className="w-4 h-4 text-[var(--status-amber-text)]" />
                <span className="hidden sm:inline">Daylight</span>
              </>
            )}
          </motion.button>

          {onOpenSettings && (
            <motion.button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Settings"
              whileTap={{ scale: 0.94 }}
              transition={fastEffects}
              className="shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[var(--surface-container-high)] hover:bg-[var(--surface-container)] grid place-items-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </motion.button>
          )}
        </div>
      </header>

      {showDemoBanner && (
        <DemoBanner
          demoModeActive={effectiveDemoActive}
          onStartDemo={() => void handleSeedDemo()}
          onExitDemo={() => void handleExitDemoAction()}
          onRunVoiceUtterance={onRunDemoVoiceUtterance}
          dismissed={demoBannerDismissed}
          onDismiss={onDismissDemoBanner}
          isBusy={isDemoBusy}
          className="mb-5"
        />
      )}

      {effectiveViewMode === "loading" && <StateBanner mode="loading" />}

      {effectiveViewMode === "error" && (
        <StateBanner
          mode="error"
          errorMessage={errorMessage ?? undefined}
          onRetry={() => {
            setViewModeOverride(null);
            setIsLoading(true);
            void loadVault();
          }}
        />
      )}

      {effectiveViewMode === "empty" && (
        <div className="space-y-4">
          <StateBanner
            mode="empty"
            emptyTitle="Your local tray is quiet and clear."
            emptyActionLabel="Seed Demo Data"
            onEmptyAction={() => void handleSeedDemo()}
          />
          <form
            onSubmit={(e) => void handleAddTask(e)}
            className="flex items-center gap-2 rounded-[20px] bg-[var(--surface-card)] p-2"
          >
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Add one thing for tonight..."
              aria-label="New task title"
              className="min-w-0 flex-1 min-h-[44px] bg-transparent px-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] rounded-[12px]"
            />
            <ExpressiveButton
              type="submit"
              variant="primary"
              size="sm"
              disabled={!newTaskTitle.trim()}
            >
              <Plus className="w-4 h-4" />
              <span>Add</span>
            </ExpressiveButton>
          </form>
        </div>
      )}

      {effectiveViewMode === "default" && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] gap-6 lg:gap-8 items-start">
          {/* Left Column: Top 3 Must-Dos & Reality Check Triage */}
          <div className="space-y-4">
            <div className="space-y-2 px-1">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                  Top 3 Must-Dos
                </h2>
                <CompletionPill
                  completed={completedTop3Tasks.length}
                  total={top3Tasks.length}
                  ariaLabel={`${completedTop3Tasks.length} of ${top3Tasks.length} done`}
                />
              </div>
              <CompletionProgressBar
                completed={completedTop3Tasks.length}
                total={top3Tasks.length}
              />
            </div>

            {activeTop3Tasks.length > 0 ? (
              <GroupedCardList ariaLabel="Active must-do tasks">
                {activeTop3Tasks.map((task, index) => {
                  const isPinned = settings?.pinnedTaskId === task.id;
                  return (
                    <GroupedTaskRow
                      key={task.id}
                      title={task.title}
                      subtitle={
                        task.microStart
                          ? `2m start: ${task.microStart}`
                          : task.context
                      }
                      trailing={task.estimate}
                      completed={false}
                      isFirst={index === 0}
                      isLast={index === activeTop3Tasks.length - 1}
                      onToggle={() => void handleToggleTask(task.id)}
                      action={
                        <button
                          type="button"
                          onClick={() => void handlePinTask(task.id)}
                          aria-label={
                            isPinned
                              ? `Unpin ${task.title}`
                              : `Pin ${task.title} to focus anchor`
                          }
                          aria-pressed={isPinned}
                          className={`w-11 h-11 rounded-full grid place-items-center cursor-pointer transition-colors ${
                            isPinned
                              ? "bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)]"
                              : "text-[var(--text-secondary)] hover:bg-[var(--surface-container-low)]"
                          }`}
                        >
                          <Pin className="w-4 h-4" />
                        </button>
                      }
                    />
                  );
                })}
              </GroupedCardList>
            ) : (
              <StateBanner
                mode="empty"
                emptyTitle={
                  top3Tasks.length === 0
                    ? inboxTasks.length > 0
                      ? `Nothing picked yet — pull up to 3 from your ${inboxTasks.length} parked items.`
                      : "Nothing picked yet — add one task to focus tonight."
                    : "All Top 3 must-dos wrapped up for tonight."
                }
                emptyActionLabel={
                  inboxTasks.length > 0 ? "Open Triage Deck" : "Seed Demo Data"
                }
                onEmptyAction={() =>
                  inboxTasks.length > 0
                    ? setTriageOpen(true)
                    : void handleSeedDemo()
                }
              />
            )}

            {completedTop3Tasks.length > 0 && (
              <div className="pt-2 space-y-2">
                <p className="px-1 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--status-sage-text)]">
                  Checked off tonight
                </p>
                <GroupedCardList ariaLabel="Completed tasks">
                  {completedTop3Tasks.map((task, index) => (
                    <GroupedTaskRow
                      key={task.id}
                      title={task.title}
                      subtitle="Tap to move back to active"
                      trailing={task.estimate}
                      completed
                      isFirst={index === 0}
                      isLast={index === completedTop3Tasks.length - 1}
                      onToggle={() => void handleToggleTask(task.id)}
                    />
                  ))}
                </GroupedCardList>
              </div>
            )}

            {/* Reality Check Triage Trigger */}
            <div className="pt-1 flex items-center justify-between gap-2 rounded-[20px] bg-[var(--surface-container)] px-4 py-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <Inbox className="w-4 h-4 shrink-0 text-[var(--accent-terracotta-text)]" />
                <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                  {inboxTasks.length} parked off&#8209;tray
                  {tomorrowTasks.length > 0 ? ` (${tomorrowTasks.length} tomorrow)` : ""}
                </span>
              </div>
              <ExpressiveButton
                variant="ghost"
                size="sm"
                onClick={() => setTriageOpen(true)}
                disabled={inboxTasks.length === 0}
                className="text-[var(--accent-terracotta-text)] whitespace-nowrap shrink-0"
              >
                <span>
                  {inboxTasks.length > 0
                    ? `Triage ${inboxTasks.length} more`
                    : "All triaged"}
                </span>
                {inboxTasks.length > 0 && <ArrowRight className="w-3.5 h-3.5" />}
              </ExpressiveButton>
            </div>
          </div>

          {/* Right Column (Desktop Rail): Pin Anchor + Upcoming Event Prep + .ics Import */}
          <div className="space-y-4">
            <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
              Focus Anchor
            </h2>
            <SingleTaskAnchor
              task={pinnedTask}
              timerRunning={settings?.timerRunning ?? false}
              timerStartedAt={settings?.timerStartedAt ?? null}
              timerAccumulatedSeconds={settings?.timerAccumulatedSeconds ?? 0}
              onToggleTimer={(running, elapsed) =>
                void handleToggleTimer(running, elapsed)
              }
              onComplete={(id) => void handleCompletePinned(id)}
              onUnpin={() => void handleUnpin()}
            />

            {snoozeNotice && pinnedTask && (
              <p
                role="status"
                className="px-3 py-2 rounded-[14px] bg-[var(--status-amber-soft)] text-[var(--status-amber-text)] text-[12px] font-semibold"
              >
                {snoozeNotice}
              </p>
            )}

            <div className="pt-2 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <h2 className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                  Upcoming Prep
                </h2>
                <div className="flex items-center gap-2">
                  {nativeAndroid && (
                    <button
                      type="button"
                      onClick={() => void handleSyncNativeCalendars()}
                      disabled={isSyncingNativeCal}
                      className="min-h-[44px] px-3 rounded-full bg-[var(--accent-terracotta-soft)] text-[12px] font-semibold text-[var(--accent-terracotta-text)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 shrink-0 ${isSyncingNativeCal ? "animate-spin" : ""}`}
                        aria-hidden="true"
                      />
                      <span>
                        {isSyncingNativeCal
                          ? "Syncing…"
                          : "Sync Phone Calendars"}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => icsInputRef.current?.click()}
                    className="min-h-[44px] px-3 rounded-full bg-[var(--surface-container-low)] hover:bg-[var(--surface-container)] text-[12px] font-semibold text-[var(--accent-terracotta-text)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span>Import .ics</span>
                  </button>
                </div>
                <input
                  ref={icsInputRef}
                  type="file"
                  accept=".ics,text/calendar"
                  onChange={handleIcsInputChange}
                  className="sr-only"
                  aria-label="Import calendar .ics file"
                />
              </div>

              {nextEvent && (
                <EventChecklistCard
                  event={nextEvent}
                  now={now}
                  nowMs={now.getTime()}
                  rolloverHour={rolloverHour}
                  stashItems={stashItems}
                  onToggleItem={(itemId) =>
                    void handleTogglePrepItem(nextEvent.id, itemId)
                  }
                  onOpenStash={onOpenMemory ? () => onOpenMemory() : undefined}
                />
              )}

              {/* .ics Drop Zone + Quick Event Import */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOverIcs(true);
                }}
                onDragLeave={() => setIsDragOverIcs(false)}
                onDrop={handleIcsDrop}
                className={`rounded-[20px] p-3 space-y-2 transition-colors ${
                  isDragOverIcs
                    ? "bg-[var(--accent-terracotta-soft)] ring-2 ring-[var(--accent-terracotta)]"
                    : "bg-[var(--surface-container-low)]"
                }`}
              >
                <form
                  onSubmit={(e) => void handleQuickAddEvent(e)}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={quickEventTitle}
                    onChange={(e) => setQuickEventTitle(e.target.value)}
                    placeholder="Quick event (Flight, Doctor…)"
                    aria-label="Quick event title"
                    className="min-w-0 flex-1 min-h-[44px] px-3 rounded-[14px] bg-[var(--surface-card)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
                  />
                  <ExpressiveButton
                    type="submit"
                    variant="tonal"
                    size="sm"
                    disabled={!quickEventTitle.trim()}
                    aria-label="Add quick event"
                  >
                    <CalendarPlus className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">Add</span>
                  </ExpressiveButton>
                </form>

                <p className="px-1 text-[11px] font-medium text-[var(--text-secondary)]">
                  Drop an .ics file here or add an event to auto-suggest prep checklists linked to your Home Stash.
                </p>

                {icsStatus && (
                  <p
                    role="status"
                    className="px-1 text-[12px] font-semibold text-[var(--status-sage)]"
                  >
                    {icsStatus}
                  </p>
                )}
                {icsError && (
                  <p
                    role="alert"
                    className="px-1 text-[12px] font-semibold text-[var(--status-clay)]"
                  >
                    {icsError}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Discreet Dev-Only QA State Switcher Footer */}
      {showQaSwitcher && (
        <footer className="mt-10 pt-4 border-t border-[var(--border-subtle)] flex justify-center">
          <div
            role="group"
            aria-label="Preview view state"
            className="inline-flex flex-wrap items-center gap-1 rounded-full bg-[var(--surface-container-low)] p-1"
          >
            <span className="px-2.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
              QA State
            </span>
            {QA_MODES.map((mode) => {
              const selected = effectiveViewMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() =>
                    setViewModeOverride(mode.id === "default" ? null : mode.id)
                  }
                  aria-pressed={selected}
                  className={`min-h-[44px] px-3 rounded-full text-[12px] font-semibold transition-colors cursor-pointer ${
                    selected
                      ? "bg-[var(--surface-container-high)] text-[var(--text-primary)] shadow-[var(--shadow-card)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </footer>
      )}

      {/* Reality Check Swipe Triage Tray */}
      <FloatingTray
        open={isTriageOpen}
        onClose={() => setTriageOpen(false)}
        title="Reality Check Triage"
        subtitle="Swipe right for Top 3, left for Tomorrow, or tap to shrink into a 2-minute micro-start."
      >
        <RealityCheckDeck
          tasks={inboxTasks}
          onKeepInTop3={(task) => void handleKeepInTop3(task)}
          onMoveToTomorrow={(task) => void handleMoveToTomorrow(task)}
          onSaveMicroStart={(task, microStart) =>
            void handleSaveMicroStart(task, microStart)
          }
          onDone={() => setTriageOpen(false)}
        />
      </FloatingTray>
    </motion.div>
  );
}
