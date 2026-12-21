import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { SharedRoomScreen } from "./components/lists/SharedRoomScreen";
import { MemoryScreen, setLentToTag } from "./components/memory/MemoryScreen";
import { TodayScreen, type AppTheme } from "./components/today/TodayScreen";
import {
  FloatingNavDock,
  type NavTab,
} from "./components/ui/FloatingNavDock";
import {
  VoiceCaptureTray,
  type SharedDispatchFeedback,
} from "./components/voice/VoiceCaptureTray";
import { parseRoomLocation, type ParsedRoomLink } from "./lib/cryptoRoom";
import {
  deleteReverseTracker,
  deleteStashItem,
  deleteTask,
  getAllReverseTrackers,
  getAllStashItems,
  getAllTasks,
  putAirlockItem,
  putReverseTracker,
  putStashItem,
  putTask,
} from "./lib/db";
import { fastSpatial } from "./lib/motion";
import { getLogicalDate } from "./lib/nightOwl";
import { dispatchAirlockActionToRoom } from "./lib/roomSync";
import type { ParsedVoiceAction } from "./lib/voiceParser";
import type { ReverseTracker, StashItem, Task } from "./types/domain";
import type { AirlockItem } from "./types/voice";

interface UndoEntry {
  id: string;
  label: string;
  revert: () => Promise<void>;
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
  const [isVoiceTrayOpen, setIsVoiceTrayOpen] = useState(false);
  const [isTriageTrayOpen, setIsTriageTrayOpen] = useState(false);
  const [isListsTrayOpen, setIsListsTrayOpen] = useState(false);
  const [vaultVersion, setVaultVersion] = useState(0);

  // Memory screen live IndexedDB state
  const [memoryTrackers, setMemoryTrackers] = useState<ReverseTracker[]>([]);
  const [memoryStash, setMemoryStash] = useState<StashItem[]>([]);
  const [memoryTasks, setMemoryTasks] = useState<Task[]>([]);
  const [memoryLoading, setMemoryLoading] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);

  // Undo toast for voice-committed private actions
  const [undoToast, setUndoToast] = useState<UndoEntry | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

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

  const isAnyTrayOpen = isVoiceTrayOpen || isTriageTrayOpen || isListsTrayOpen;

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
            />
          )}

          {activeTab === "lists" && (
            <SharedRoomScreen
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onTrayOpenChange={setIsListsTrayOpen}
              vaultVersion={vaultVersion}
              initialRoomLink={pendingRoomLink}
              onConsumeInitialRoomLink={() => setPendingRoomLink(null)}
            />
          )}

          {activeTab === "memory" && (
            <MemoryScreen
              trackers={memoryTrackers}
              stashItems={memoryStash}
              completedTasks={memoryTasks.filter((t) => t.completed)}
              theme={theme}
              onToggleTheme={handleToggleTheme}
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
                <button
                  type="button"
                  onClick={() => {
                    const entry = undoToast;
                    if (undoTimerRef.current !== null) {
                      window.clearTimeout(undoTimerRef.current);
                      undoTimerRef.current = null;
                    }
                    setUndoToast(null);
                    void entry.revert();
                  }}
                  className="min-h-[44px] px-3 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] text-[12px] font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Undo</span>
                </button>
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

        <FloatingNavDock
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onVoicePress={() => setIsVoiceTrayOpen((prev) => !prev)}
          isVoiceActive={isVoiceTrayOpen}
          hidden={isAnyTrayOpen}
        />

        <VoiceCaptureTray
          open={isVoiceTrayOpen}
          onClose={() => setIsVoiceTrayOpen(false)}
          onCommitPersonalAction={(action) =>
            void handleCommitPersonalAction(action)
          }
          onConfirmSharedAction={(action) => handleConfirmSharedAction(action)}
          onDismissSharedAction={(action) =>
            void handleDismissSharedAction(action)
          }
        />
      </div>
    </MotionConfig>
  );
}

export default App;
