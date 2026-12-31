import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, RefreshCw, X } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { SharedRoomScreen } from "./components/lists/SharedRoomScreen";
import { MemoryScreen, setLentToTag } from "./components/memory/MemoryScreen";
import { TodayScreen, type AppTheme } from "./components/today/TodayScreen";
import {
  FloatingNavDock,
  type NavTab,
} from "./components/ui/FloatingNavDock";
import { SettingsTray } from "./components/ui/SettingsTray";
import {
  VoiceCaptureTray,
  type SharedDispatchFeedback,
} from "./components/voice/VoiceCaptureTray";
import { parseRoomLocation, type ParsedRoomLink } from "./lib/cryptoRoom";
import {
  clearVault,
  deleteReverseTracker,
  deleteStashItem,
  deleteTask,
  getAllReverseTrackers,
  getAllStashItems,
  getAllTasks,
  getSettings,
  putAirlockItem,
  putReverseTracker,
  putStashItem,
  putTask,
  saveSettings,
  seedDemoData,
} from "./lib/db";
import { clearRoomsDb } from "./lib/hlc";
import { hapticSelection } from "./lib/haptics";
import { fastSpatial } from "./lib/motion";
import {
  DEFAULT_ROLLOVER_HOUR,
  getLogicalDate,
  getNightOwlHeader,
} from "./lib/nightOwl";
import {
  applyMindTrayPwaUpdate,
  registerMindTrayPwa,
  syncThemeColorMeta,
} from "./lib/pwa";
import { dispatchAirlockActionToRoom } from "./lib/roomSync";
import type { ParsedVoiceAction } from "./lib/voiceParser";
import {
  DEMO_HINGLISH_VOICE_UTTERANCE,
  getDemoSimulatedNow,
  seedDemoSharedRoom,
} from "./mocks/demoSeed";
import type { ReverseTracker, StashItem, Task } from "./types/domain";
import type { AirlockItem } from "./types/voice";

const DEMO_CLOCK_SESSION_KEY = "mindtray-demo-clock";

interface UndoEntry {
  id: string;
  label: string;
  revert?: () => Promise<void>;
}

interface PwaToastState {
  kind: "offline-ready" | "need-refresh";
}

function readDemoClockSessionFlag(): boolean {
  try {
    return (
      typeof window !== "undefined" &&
      window.sessionStorage.getItem(DEMO_CLOCK_SESSION_KEY) === "1"
    );
  } catch (err) {
    console.warn("Unable to read demo clock session state:", err);
    return false;
  }
}

function writeDemoClockSessionFlag(active: boolean): void {
  try {
    if (typeof window === "undefined") return;
    if (active) {
      window.sessionStorage.setItem(DEMO_CLOCK_SESSION_KEY, "1");
    } else {
      window.sessionStorage.removeItem(DEMO_CLOCK_SESSION_KEY);
    }
  } catch (err) {
    console.warn("Unable to persist demo clock session state:", err);
  }
}

export function App() {
  const initialParsedRoom = (() => {
    if (typeof window === "undefined") return null;
    return parseRoomLocation(window.location.pathname, window.location.hash);
  })();

  const [activeTab, setActiveTab] = useState<NavTab>(
    initialParsedRoom ? "lists" : "today",
  );
  const [pendingRoomLink, setPendingRoomLink] = useState<ParsedRoomLink | null>(
    initialParsedRoom,
  );
  const [theme, setTheme] = useState<AppTheme>("daylight");
  const [rolloverHour, setRolloverHour] = useState<number>(DEFAULT_ROLLOVER_HOUR);
  const [isVoiceTrayOpen, setIsVoiceTrayOpen] = useState(false);
  const [voiceInitialTranscript, setVoiceInitialTranscript] = useState("");
  const [isTriageTrayOpen, setIsTriageTrayOpen] = useState(false);
  const [isListsTrayOpen, setIsListsTrayOpen] = useState(false);
  const [isSettingsTrayOpen, setIsSettingsTrayOpen] = useState(false);
  const [vaultVersion, setVaultVersion] = useState(0);

  // Demo mode state (explicit opt-in only)
  const [isDemoActive, setIsDemoActive] = useState(false);
  const [isDemoBusy, setIsDemoBusy] = useState(false);
  const [demoDismissed, setDemoDismissed] = useState(false);
  const [simulatedNow, setSimulatedNow] = useState<Date | null>(null);
  const [liveNow, setLiveNow] = useState<Date>(() => new Date());

  // Single authoritative clock threaded to Today, Upcoming Prep, Memory & Voice (P0-1)
  const effectiveNow = isDemoActive && simulatedNow ? simulatedNow : liveNow;

  useEffect(() => {
    if (isDemoActive) return;
    const interval = window.setInterval(() => {
      setLiveNow(new Date());
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [isDemoActive]);

  // Memory screen live IndexedDB state
  const [memoryTrackers, setMemoryTrackers] = useState<ReverseTracker[]>([]);
  const [memoryStash, setMemoryStash] = useState<StashItem[]>([]);
  const [memoryTasks, setMemoryTasks] = useState<Task[]>([]);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);

  // Undo / status toast for voice-committed private actions & demo errors
  const [undoToast, setUndoToast] = useState<UndoEntry | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Calm PWA status toast (offline-ready / update-ready)
  const [pwaToast, setPwaToast] = useState<PwaToastState | null>(null);
  const pwaTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    syncThemeColorMeta(theme);
  }, [theme]);

  useEffect(() => {
    registerMindTrayPwa({
      onOfflineReady() {
        if (pwaTimerRef.current !== null) {
          window.clearTimeout(pwaTimerRef.current);
        }
        setPwaToast({ kind: "offline-ready" });
        pwaTimerRef.current = window.setTimeout(() => {
          setPwaToast(null);
          pwaTimerRef.current = null;
        }, 5000);
      },
      onNeedRefresh() {
        if (pwaTimerRef.current !== null) {
          window.clearTimeout(pwaTimerRef.current);
          pwaTimerRef.current = null;
        }
        setPwaToast({ kind: "need-refresh" });
      },
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void getSettings()
      .then((loaded) => {
        if (cancelled) return;
        setRolloverHour(loaded.rolloverHour);
        setIsDemoActive(loaded.demoModeEnabled);
        if (loaded.demoModeEnabled && readDemoClockSessionFlag()) {
          setSimulatedNow((prev) => prev ?? getDemoSimulatedNow());
        } else {
          setSimulatedNow(null);
        }
      })
      .catch((err: unknown) => {
        console.warn("Could not read settings in App:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [vaultVersion]);

  // Listen for `/r/:roomId#<seed>` route changes and enforce no-referrer on /r/* routes.
  useEffect(() => {
    const syncRoomRoute = () => {
      const parsed = parseRoomLocation(
        window.location.pathname,
        window.location.hash,
      );
      if (parsed) {
        let meta = document.querySelector<HTMLMetaElement>(
          'meta[name="referrer"]',
        );
        if (!meta) {
          meta = document.createElement("meta");
          meta.setAttribute("name", "referrer");
          document.head.appendChild(meta);
        }
        meta.setAttribute("content", "no-referrer");
        setPendingRoomLink(parsed);
        setActiveTab("lists");
      }
    };
    syncRoomRoute();
    window.addEventListener("popstate", syncRoomRoute);
    window.addEventListener("hashchange", syncRoomRoute);
    return () => {
      window.removeEventListener("popstate", syncRoomRoute);
      window.removeEventListener("hashchange", syncRoomRoute);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      if (pwaTimerRef.current !== null) {
        window.clearTimeout(pwaTimerRef.current);
      }
    };
  }, []);

  const showUndoToast = useCallback((entry: UndoEntry) => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoToast(entry);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 6000);
  }, []);

  const bumpVault = useCallback(() => {
    setVaultVersion((prev) => prev + 1);
  }, []);

  const loadMemoryVault = useCallback(async () => {
    setMemoryLoading(true);
    setMemoryError(null);
    try {
      const [trackers, stash, tasks] = await Promise.all([
        getAllReverseTrackers(),
        getAllStashItems(),
        getAllTasks(),
      ]);
      setMemoryTrackers(trackers);
      setMemoryStash(stash);
      setMemoryTasks(tasks);
    } catch {
      setMemoryError("Could not read Home Stash and Reverse Trackers from your local vault.");
    } finally {
      setMemoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === "memory") {
      void loadMemoryVault();
    }
  }, [activeTab, vaultVersion, loadMemoryVault]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === "daylight" ? "night-owl" : "daylight"));
  };

  const resetAppDemoState = useCallback(() => {
    writeDemoClockSessionFlag(false);
    setSimulatedNow(null);
    setIsDemoActive(false);
    setDemoDismissed(false);
    setRolloverHour(DEFAULT_ROLLOVER_HOUR);
    setTheme("daylight");
    setVoiceInitialTranscript("");
    bumpVault();
  }, [bumpVault]);

  const handleStartDemo = useCallback(async () => {
    if (isDemoBusy) return;
    setIsDemoBusy(true);
    try {
      const simNow = getDemoSimulatedNow();
      const simHeader = getNightOwlHeader(simNow, rolloverHour);
      await seedDemoData(simHeader.logicalDate, simNow.getTime());
      await seedDemoSharedRoom({ now: simNow.getTime() });
      await saveSettings({ theme: "night-owl", demoModeEnabled: true });
      writeDemoClockSessionFlag(true);
      setTheme("night-owl");
      setSimulatedNow(simNow);
      setIsDemoActive(true);
      setDemoDismissed(false);
      bumpVault();
    } catch (err) {
      console.error("Failed to start 1:45 AM demo:", err);
      showUndoToast({
        id: `demo-start-err-${Date.now()}`,
        label: "Could not load demo data. Try again.",
      });
    } finally {
      setIsDemoBusy(false);
    }
  }, [bumpVault, isDemoBusy, rolloverHour, showUndoToast]);

  const handleExitDemo = useCallback(async () => {
    if (isDemoBusy) return;
    setIsDemoBusy(true);
    try {
      await Promise.all([clearVault(), clearRoomsDb()]);
      resetAppDemoState();
    } catch (err) {
      console.error("Failed to exit and reset demo:", err);
      showUndoToast({
        id: `demo-reset-err-${Date.now()}`,
        label: "Could not reset local vault. Try again.",
      });
    } finally {
      setIsDemoBusy(false);
    }
  }, [isDemoBusy, resetAppDemoState, showUndoToast]);

  const handleSettingsResetComplete = useCallback(async () => {
    try {
      await clearRoomsDb();
      resetAppDemoState();
    } catch (err) {
      console.error("Failed to clear shared rooms during reset:", err);
      showUndoToast({
        id: `rooms-reset-err-${Date.now()}`,
        label: "Cleared vault, but could not clear saved shared rooms.",
      });
    }
  }, [resetAppDemoState, showUndoToast]);

  const handleRunDemoVoiceUtterance = useCallback(() => {
    setVoiceInitialTranscript(DEMO_HINGLISH_VOICE_UTTERANCE);
    setIsVoiceTrayOpen(true);
  }, []);

  // --- VoiceCaptureTray IndexedDB commit handlers ---
  const handleCommitPersonalAction = useCallback(
    async (action: ParsedVoiceAction) => {
      const now = Date.now();

      if (action.route === "TASK") {
        const allTasks = await getAllTasks();
        const logicalDate = action.logicalDate ?? getLogicalDate(new Date(now));
        const activeTop3Count = allTasks.filter(
          (t) =>
            t.triageStatus === "top3" &&
            t.logicalDate === logicalDate &&
            !t.completed,
        ).length;
        const taskId = `task-${now}-${Math.random().toString(36).slice(2, 7)}`;
        const task: Task = {
          id: taskId,
          title: action.title,
          context: action.timeHint ? `Due ${action.timeHint}` : undefined,
          completed: false,
          pinned: false,
          triageStatus: activeTop3Count < 3 ? "top3" : "inbox",
          logicalDate,
          sortOrder: allTasks.length,
          createdAt: now,
          updatedAt: now,
        };
        await putTask(task);
        bumpVault();
        showUndoToast({
          id: taskId,
          label: `Saved task: ${task.title}`,
          revert: async () => {
            await deleteTask(taskId);
            bumpVault();
          },
        });
        return;
      }

      if (action.route === "STASH") {
        const stashId = `stash-${now}-${Math.random().toString(36).slice(2, 7)}`;
        const item: StashItem = {
          id: stashId,
          name: action.item ?? action.title,
          location: action.location ?? action.locationHint ?? "General",
          zone: action.room ?? action.roomHint ?? "Home",
          updatedAt: now,
        };
        await putStashItem(item);
        bumpVault();
        showUndoToast({
          id: stashId,
          label: `Saved to Stash: ${item.name}`,
          revert: async () => {
            await deleteStashItem(stashId);
            bumpVault();
          },
        });
        return;
      }

      if (action.route === "REVERSE_LOG") {
        const existingTrackers = await getAllReverseTrackers();
        const normalizedTitle = (action.item ?? action.title).toLowerCase();
        const matched = existingTrackers.find(
          (tr) =>
            tr.title.toLowerCase().includes(normalizedTitle) ||
            normalizedTitle.includes(tr.title.toLowerCase()),
        );

        if (matched) {
          const previous = { ...matched };
          const updated: ReverseTracker = {
            ...matched,
            lastDoneAt: now,
            updatedAt: now,
          };
          await putReverseTracker(updated);
          bumpVault();
          showUndoToast({
            id: matched.id,
            label: `Logged “${matched.title}” as done today`,
            revert: async () => {
              await putReverseTracker(previous);
              bumpVault();
            },
          });
        } else {
          const trackerId = `tracker-${now}-${Math.random().toString(36).slice(2, 7)}`;
          const tracker: ReverseTracker = {
            id: trackerId,
            title: action.title,
            lastDoneAt: now,
            cadenceDays: 30,
            createdAt: now,
            updatedAt: now,
          };
          await putReverseTracker(tracker);
          bumpVault();
          showUndoToast({
            id: trackerId,
            label: `Logged new tracker: ${tracker.title}`,
            revert: async () => {
              await deleteReverseTracker(trackerId);
              bumpVault();
            },
          });
        }
      }
    },
    [bumpVault, showUndoToast],
  );

  const handleConfirmSharedAction = useCallback(
    async (action: ParsedVoiceAction): Promise<SharedDispatchFeedback> => {
      const now = Date.now();
      let dispatchedRoomId = "household-default";
      let dispatchedRoomName = action.roomHint ?? action.room ?? "Home Groceries";
      let feedback: SharedDispatchFeedback = {
        status: "queued",
        roomName: dispatchedRoomName,
      };

      try {
        const result = await dispatchAirlockActionToRoom(action);
        dispatchedRoomId = result.roomId;
        dispatchedRoomName = result.roomName;
        feedback = {
          status: result.status,
          roomName: result.roomName,
        };
      } catch {
        feedback = {
          status: "error",
          roomName: dispatchedRoomName,
        };
      }

      const airlockRecord: AirlockItem = {
        id: `airlock-${now}-${Math.random().toString(36).slice(2, 6)}`,
        status: "APPROVED",
        action,
        roomId: dispatchedRoomId,
        roomName: dispatchedRoomName,
        createdAt: now,
        resolvedAt: now,
      };
      await putAirlockItem(airlockRecord);
      bumpVault();
      return feedback;
    },
    [bumpVault],
  );

  const handleDismissSharedAction = useCallback(
    async (action: ParsedVoiceAction) => {
      const now = Date.now();
      const airlockRecord: AirlockItem = {
        id: `airlock-${now}-${Math.random().toString(36).slice(2, 6)}`,
        status: "DISMISSED",
        action,
        roomId: "household-default",
        roomName: action.roomHint ?? action.room ?? "Home Groceries",
        createdAt: now,
        resolvedAt: now,
      };
      await putAirlockItem(airlockRecord);
      bumpVault();
    },
    [bumpVault],
  );

  // --- MemoryScreen IndexedDB handlers ---
  const handleLogTrackerDone = async (
    trackerId: string,
    doneAt: number,
    note?: string,
  ) => {
    const existing = memoryTrackers.find((t) => t.id === trackerId);
    if (!existing) return;
    const updated: ReverseTracker = {
      ...existing,
      lastDoneAt: doneAt,
      note: note !== undefined ? note : existing.note,
      updatedAt: Date.now(),
    };
    await putReverseTracker(updated);
    setMemoryTrackers((prev) =>
      prev.map((t) => (t.id === trackerId ? updated : t)),
    );
  };

  const handleAddTracker = async (input: {
    title: string;
    cadenceDays: number | undefined;
    category?: string;
  }) => {
    const now = Date.now();
    const tracker: ReverseTracker = {
      id: `tracker-${now}-${Math.random().toString(36).slice(2, 7)}`,
      title: input.title,
      category: input.category,
      lastDoneAt: 0,
      cadenceDays: input.cadenceDays,
      createdAt: now,
      updatedAt: now,
    };
    await putReverseTracker(tracker);
    setMemoryTrackers((prev) => [...prev, tracker]);
  };

  const handleUpdateTrackerCadence = async (
    trackerId: string,
    cadenceDays: number | undefined,
  ) => {
    const existing = memoryTrackers.find((t) => t.id === trackerId);
    if (!existing) return;
    const updated: ReverseTracker = {
      ...existing,
      cadenceDays,
      updatedAt: Date.now(),
    };
    await putReverseTracker(updated);
    setMemoryTrackers((prev) =>
      prev.map((t) => (t.id === trackerId ? updated : t)),
    );
  };

  const handleAddStashItem = async (input: {
    name: string;
    room: string;
    spot: string;
    lentTo?: string;
  }) => {
    const now = Date.now();
    const item: StashItem = {
      id: `stash-${now}-${Math.random().toString(36).slice(2, 7)}`,
      name: input.name,
      zone: input.room,
      location: `${input.room} → ${input.spot}`,
      tags: input.lentTo ? setLentToTag([], input.lentTo) : [],
      updatedAt: now,
    };
    await putStashItem(item);
    setMemoryStash((prev) => [...prev, item]);
    bumpVault();
  };

  const handleToggleStashReturned = async (itemId: string) => {
    const existing = memoryStash.find((s) => s.id === itemId);
    if (!existing) return;
    const updated: StashItem = {
      ...existing,
      tags: setLentToTag(existing.tags, null),
      updatedAt: Date.now(),
    };
    await putStashItem(updated);
    setMemoryStash((prev) =>
      prev.map((s) => (s.id === itemId ? updated : s)),
    );
    bumpVault();
  };

  const handleAddStashFromTask = async (
    task: Task,
    room: string,
    spot: string,
    lentTo?: string,
  ) => {
    await handleAddStashItem({ name: task.title, room, spot, lentTo });
  };

  const isAnyTrayOpen =
    isVoiceTrayOpen ||
    isTriageTrayOpen ||
    isListsTrayOpen ||
    isSettingsTrayOpen;

  return (
    <MotionConfig reducedMotion="user">
      <div className="w-full min-h-dvh bg-[var(--surface-canvas)] text-[var(--text-primary)] transition-colors">
        <main className="w-full">
          {activeTab === "today" && (
            <TodayScreen
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onTrayOpenChange={setIsTriageTrayOpen}
              vaultVersion={vaultVersion}
              onOpenMemory={() => setActiveTab("memory")}
              onOpenSettings={() => setIsSettingsTrayOpen(true)}
              demoModeActive={isDemoActive}
              simulatedNow={isDemoActive && simulatedNow ? effectiveNow : null}
              onStartDemo={() => void handleStartDemo()}
              onExitDemo={() => void handleExitDemo()}
              onRunDemoVoiceUtterance={handleRunDemoVoiceUtterance}
              demoBannerDismissed={demoDismissed}
              onDismissDemoBanner={() => setDemoDismissed(true)}
              isDemoBusy={isDemoBusy}
            />
          )}

          {activeTab === "lists" && (
            <SharedRoomScreen
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onOpenSettings={() => setIsSettingsTrayOpen(true)}
              onTrayOpenChange={setIsListsTrayOpen}
              vaultVersion={vaultVersion}
              demoModeActive={isDemoActive}
              initialRoomLink={pendingRoomLink}
              onConsumeInitialRoomLink={() => setPendingRoomLink(null)}
            />
          )}

          {activeTab === "memory" && (
            <MemoryScreen
              trackers={memoryTrackers}
              stashItems={memoryStash}
              completedTasks={memoryTasks.filter((t) => t.completed)}
              nowMs={effectiveNow.getTime()}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onOpenSettings={() => setIsSettingsTrayOpen(true)}
              viewState={
                memoryLoading
                  ? "loading"
                  : memoryError
                    ? "error"
                    : "default"
              }
              errorMessage={memoryError ?? undefined}
              onRetry={() => void loadMemoryVault()}
              onLogTrackerDone={(id, doneAt, note) =>
                void handleLogTrackerDone(id, doneAt, note)
              }
              onAddTracker={(input) => void handleAddTracker(input)}
              onUpdateTrackerCadence={(id, cadence) =>
                void handleUpdateTrackerCadence(id, cadence)
              }
              onAddStashItem={(input) => void handleAddStashItem(input)}
              onToggleStashReturned={(id) => void handleToggleStashReturned(id)}
              onAddStashFromTask={(task, room, spot, lentTo) =>
                void handleAddStashFromTask(task, room, spot, lentTo)
              }
            />
          )}
        </main>

        {/* Undo Toast for Voice-Committed Private Actions */}
        <AnimatePresence>
          {undoToast && (
            <motion.div
              key={undoToast.id}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={fastSpatial}
              className="fixed left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-32px)] max-w-[428px] rounded-full bg-[var(--surface-container-high)] shadow-[var(--shadow-dock)] pl-4 pr-1.5 py-1.5 flex items-center justify-between gap-2"
              style={{
                bottom: isAnyTrayOpen
                  ? "calc(20px + env(safe-area-inset-bottom, 0px))"
                  : "calc(88px + env(safe-area-inset-bottom, 0px))",
              }}
            >
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--text-primary)]">
                {undoToast.label}
              </span>
              <div className="shrink-0 flex items-center gap-1">
                {undoToast.revert && (
                  <button
                    type="button"
                    onClick={() => {
                      void hapticSelection();
                      const entry = undoToast;
                      if (undoTimerRef.current !== null) {
                        window.clearTimeout(undoTimerRef.current);
                        undoTimerRef.current = null;
                      }
                      setUndoToast(null);
                      if (entry.revert) {
                        void entry.revert();
                      }
                    }}
                    className="min-h-[44px] px-3 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] text-[12px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Undo</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (undoTimerRef.current !== null) {
                      window.clearTimeout(undoTimerRef.current);
                      undoTimerRef.current = null;
                    }
                    setUndoToast(null);
                  }}
                  aria-label="Dismiss notification"
                  className="w-11 h-11 rounded-full text-[var(--text-secondary)] grid place-items-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Calm PWA Offline-Ready / Update Toast */}
        <AnimatePresence>
          {pwaToast && !undoToast && (
            <motion.div
              key={`pwa-${pwaToast.kind}`}
              role="status"
              aria-live="polite"
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={fastSpatial}
              className="fixed left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-32px)] max-w-[428px] rounded-full bg-[var(--surface-container-high)] shadow-[var(--shadow-dock)] pl-4 pr-1.5 py-1.5 flex items-center justify-between gap-2"
              style={{
                bottom: isAnyTrayOpen
                  ? "calc(20px + env(safe-area-inset-bottom, 0px))"
                  : "calc(88px + env(safe-area-inset-bottom, 0px))",
              }}
            >
              <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--text-primary)]">
                {pwaToast.kind === "need-refresh"
                  ? "New version ready"
                  : "Ready to work offline"}
              </span>
              <div className="shrink-0 flex items-center gap-1">
                {pwaToast.kind === "need-refresh" && (
                  <button
                    type="button"
                    onClick={() => {
                      setPwaToast(null);
                      void applyMindTrayPwaUpdate(true);
                    }}
                    className="min-h-[44px] px-3 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] text-[12px] font-bold inline-flex items-center gap-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Update</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (pwaTimerRef.current !== null) {
                      window.clearTimeout(pwaTimerRef.current);
                      pwaTimerRef.current = null;
                    }
                    setPwaToast(null);
                  }}
                  aria-label="Dismiss PWA notice"
                  className="w-11 h-11 rounded-full text-[var(--text-secondary)] grid place-items-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <FloatingNavDock
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onVoicePress={() =>
            setIsVoiceTrayOpen((prev) => {
              if (prev) setVoiceInitialTranscript("");
              return !prev;
            })
          }
          isVoiceActive={isVoiceTrayOpen}
          hidden={isAnyTrayOpen}
        />

        <VoiceCaptureTray
          open={isVoiceTrayOpen}
          onClose={() => {
            setIsVoiceTrayOpen(false);
            setVoiceInitialTranscript("");
          }}
          now={isDemoActive && simulatedNow ? effectiveNow : undefined}
          rolloverHour={rolloverHour}
          initialTranscript={voiceInitialTranscript}
          onCommitPersonalAction={(action) =>
            void handleCommitPersonalAction(action)
          }
          onConfirmSharedAction={(action) => handleConfirmSharedAction(action)}
          onDismissSharedAction={(action) =>
            void handleDismissSharedAction(action)
          }
        />

        <SettingsTray
          open={isSettingsTrayOpen}
          onClose={() => setIsSettingsTrayOpen(false)}
          onVaultChange={bumpVault}
          onRolloverHourChange={(hour) => setRolloverHour(hour)}
          onCalendarImported={() => bumpVault()}
          onResetComplete={() => void handleSettingsResetComplete()}
        />
      </div>
    </MotionConfig>
  );
}

export default App;
