import { useMemo, useState, type FormEvent } from "react";
import {
  Archive,
  ChevronDown,
  MapPin,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { expandSynonymTerms, formatStashLocation } from "../../lib/calendarIcs";
import { defaultSpatial, fastEffects, fastSpatial, slowSpatial } from "../../lib/motion";
import type { AppTheme, StashItem, Task } from "../../types/domain";
import { ExpressiveButton } from "../ui/ExpressiveButton";
import { GroupedCard, GroupedCardList } from "../ui/GroupedCard";
import { StateBanner, type ViewStateMode } from "../ui/StateBanner";
import {
  CADENCE_PRESETS,
  ReverseTrackerRow,
  sortReverseTrackers,
  type ReverseTrackerLike,
} from "./ReverseTrackerRow";

const LENT_TO_PREFIX = "lent-to:";

export function getLentToPerson(item: Pick<StashItem, "tags">): string | null {
  const tags = item.tags ?? [];
  for (const tag of tags) {
    if (tag.toLowerCase().startsWith(LENT_TO_PREFIX)) {
      const person = tag.slice(LENT_TO_PREFIX.length).trim();
      return person || null;
    }
  }
  return null;
}

export function setLentToTag(
  tags: string[] | undefined,
  person: string | null,
): string[] {
  const filtered = (tags ?? []).filter(
    (tag) => !tag.toLowerCase().startsWith(LENT_TO_PREFIX),
  );
  const trimmed = person?.trim();
  if (trimmed) {
    filtered.push(`${LENT_TO_PREFIX}${trimmed}`);
  }
  return filtered;
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isWithinEditDistanceOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a === b) return true;

  let i = 0;
  let j = 0;
  let edits = 0;

  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
      continue;
    }
    edits += 1;
    if (edits > 1) return false;

    if (a.length > b.length) {
      i += 1;
    } else if (b.length > a.length) {
      j += 1;
    } else {
      i += 1;
      j += 1;
    }
  }

  if (i < a.length || j < b.length) {
    edits += 1;
  }

  return edits <= 1;
}

/**
 * Fast local fuzzy synonym search across Home Stash items.
 * Supports bidirectional synonyms: charger↔adapter, glasses↔spectacles,
 * keys↔chabi, passport↔documents, plus `lent-to:<Person>` matching and
 * 1-edit typo tolerance for tokens of length >= 4.
 */
export function searchStashItems<T extends StashItem>(
  items: T[],
  query: string,
): T[] {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) return items;

  const queryTokens = normalizedQuery.split(" ").filter(Boolean);

  return items.filter((item) => {
    const lentTo = getLentToPerson(item);
    const haystackParts = [
      item.name,
      item.location,
      item.zone ?? "",
      item.note ?? "",
      ...(item.tags ?? []),
      lentTo ? `lent to ${lentTo}` : "",
    ];
    const haystack = normalizeSearchText(haystackParts.join(" "));
    const haystackTokens = haystack.split(" ").filter(Boolean);

    return queryTokens.every((token) => {
      if (haystack.includes(token)) return true;

      const synonyms = expandSynonymTerms(token);
      for (const syn of synonyms) {
        if (haystack.includes(syn)) return true;
        if (
          haystackTokens.some(
            (candidate) =>
              candidate.startsWith(syn) ||
              (syn.length >= 4 &&
                candidate.length >= 4 &&
                isWithinEditDistanceOne(syn, candidate)),
          )
        ) {
          return true;
        }
      }

      if (token.length >= 4) {
        return haystackTokens.some(
          (candidate) =>
            candidate.length >= 4 && isWithinEditDistanceOne(token, candidate),
        );
      }

      return false;
    });
  });
}

function splitRoomAndSpot(item: StashItem): { room: string; spot: string } {
  const formatted = formatStashLocation(item);
  const arrowIdx = formatted.indexOf("→");
  if (arrowIdx !== -1) {
    const room = formatted.slice(0, arrowIdx).trim() || item.zone?.trim() || "Home";
    const spot = formatted.slice(arrowIdx + 1).trim() || formatted;
    return { room, spot };
  }
  return {
    room: item.zone?.trim() || "Home",
    spot: formatted || "General",
  };
}

export interface MemoryScreenProps {
  trackers: ReverseTrackerLike[];
  stashItems: StashItem[];
  completedTasks?: Task[];
  nowMs?: number;
  theme?: AppTheme;
  onToggleTheme?: () => void;
  onOpenSettings?: () => void;
  viewState?: ViewStateMode;
  errorMessage?: string;
  onRetry?: () => void;
  onLogTrackerDone: (trackerId: string, doneAt: number, note?: string) => void;
  onAddTracker?: (input: {
    title: string;
    cadenceDays: number | undefined;
    category?: string;
  }) => void;
  onUpdateTrackerCadence?: (
    trackerId: string,
    cadenceDays: number | undefined,
  ) => void;
  onAddStashItem?: (input: {
    name: string;
    room: string;
    spot: string;
    lentTo?: string;
  }) => void;
  onToggleStashReturned?: (itemId: string) => void;
  onAddStashFromTask?: (
    task: Task,
    room: string,
    spot: string,
    lentTo?: string,
  ) => void;
}

const INPUT_CLASS =
  "w-full min-h-[44px] px-3.5 rounded-[14px] bg-[var(--surface-card)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]";

export function MemoryScreen({
  trackers,
  stashItems,
  completedTasks = [],
  nowMs,
  theme = "daylight",
  onToggleTheme,
  onOpenSettings,
  viewState = "default",
  errorMessage,
  onRetry,
  onLogTrackerDone,
  onAddTracker,
  onUpdateTrackerCadence,
  onAddStashItem,
  onToggleStashReturned,
  onAddStashFromTask,
}: MemoryScreenProps) {
  const [mountNowMs] = useState(() => Date.now());
  const effectiveNowMs = nowMs ?? mountNowMs;
  const [referenceExpanded, setReferenceExpanded] = useState(false);
  const [stashQuery, setStashQuery] = useState("");
  const [lentFilterOnly, setLentFilterOnly] = useState(false);

  const [isAddTrackerOpen, setIsAddTrackerOpen] = useState(false);
  const [newTrackerTitle, setNewTrackerTitle] = useState("");
  const [newTrackerCadence, setNewTrackerCadence] = useState<number | undefined>(
    30,
  );
  const [newTrackerCategory, setNewTrackerCategory] = useState("");

  const [isAddStashOpen, setIsAddStashOpen] = useState(false);
  const [newStashName, setNewStashName] = useState("");
  const [newStashRoom, setNewStashRoom] = useState("");
  const [newStashSpot, setNewStashSpot] = useState("");
  const [newStashLentTo, setNewStashLentTo] = useState("");
  const [bridgedTask, setBridgedTask] = useState<Task | null>(null);

  const sortedTrackers = useMemo(
    () => sortReverseTrackers(trackers, effectiveNowMs),
    [trackers, effectiveNowMs],
  );

  const lentItemsCount = useMemo(
    () => stashItems.filter((item) => getLentToPerson(item) !== null).length,
    [stashItems],
  );

  const filteredStash = useMemo(() => {
    const searched = searchStashItems(stashItems, stashQuery);
    if (!lentFilterOnly) return searched;
    return searched.filter((item) => getLentToPerson(item) !== null);
  }, [stashItems, stashQuery, lentFilterOnly]);

  const groupedStashByRoom = useMemo(() => {
    const map = new Map<string, { item: StashItem; spot: string }[]>();
    for (const item of filteredStash) {
      const { room, spot } = splitRoomAndSpot(item);
      const list = map.get(room) ?? [];
      list.push({ item, spot });
      map.set(room, list);
    }
    return Array.from(map.entries()).sort(([roomA], [roomB]) =>
      roomA.localeCompare(roomB),
    );
  }, [filteredStash]);

  const recentCompletedTasks = useMemo(
    () =>
      completedTasks
        .filter((task) => task.completed)
        .slice()
        .sort((a, b) => (b.completedAt ?? b.updatedAt) - (a.completedAt ?? a.updatedAt))
        .slice(0, 3),
    [completedTasks],
  );

  const handleCreateTracker = (event: FormEvent) => {
    event.preventDefault();
    const title = newTrackerTitle.trim();
    if (!title || !onAddTracker) return;
    onAddTracker({
      title,
      cadenceDays: newTrackerCadence,
      category: newTrackerCategory.trim() || undefined,
    });
    setNewTrackerTitle("");
    setNewTrackerCategory("");
    setNewTrackerCadence(30);
    setIsAddTrackerOpen(false);
  };

  const handleCreateStash = (event: FormEvent) => {
    event.preventDefault();
    const name = newStashName.trim();
    const room = newStashRoom.trim() || "Home";
    const spot = newStashSpot.trim() || "General";
    const lentTo = newStashLentTo.trim() || undefined;
    if (!name) return;

    if (bridgedTask && onAddStashFromTask) {
      onAddStashFromTask(bridgedTask, room, spot, lentTo);
    } else if (onAddStashItem) {
      onAddStashItem({ name, room, spot, lentTo });
    }

    setBridgedTask(null);
    setNewStashName("");
    setNewStashRoom("");
    setNewStashSpot("");
    setNewStashLentTo("");
    setIsAddStashOpen(false);
  };

  const handleBridgeCompletedTask = (task: Task) => {
    setBridgedTask(task);
    setNewStashName(task.title);
    setNewStashRoom("");
    setNewStashSpot("");
    setNewStashLentTo("");
    setIsAddStashOpen(true);
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={slowSpatial}
      aria-label="Memory vault"
      className="mx-auto w-full max-w-[460px] lg:max-w-[960px] px-4 pt-6 pb-[calc(128px+env(safe-area-inset-bottom))]"
    >
      <header className="mb-6 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--accent-terracotta-text)]">
            <Archive className="w-4 h-4 shrink-0" />
            <span>Memory</span>
          </div>
          <h1 className="mt-1.5 text-[24px] sm:text-[28px] font-bold tracking-[-0.025em] leading-[1.15] text-[var(--text-primary)]">
            Trackers & Home Stash
          </h1>
          <p className="mt-1 text-[14px] text-[var(--text-secondary)]">
            When you last handled recurring chores and where spare items live.
          </p>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          {onToggleTheme && (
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
              className="shrink-0 min-h-[44px] min-w-[44px] px-3.5 rounded-full bg-[var(--surface-container-high)] flex items-center justify-center gap-2 text-[12px] font-semibold text-[var(--text-primary)] cursor-pointer"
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
          )}

          {onOpenSettings && (
            <motion.button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Settings"
              whileTap={{ scale: 0.94 }}
              transition={fastEffects}
              className="shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[var(--surface-container-high)] hover:bg-[var(--surface-container)] grid place-items-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </motion.button>
          )}
        </div>
      </header>

      {viewState === "loading" && <StateBanner mode="loading" />}

      {viewState === "error" && (
        <StateBanner
          mode="error"
          errorTitle="Could not load your Memory vault"
          errorMessage={
            errorMessage ??
            "Your local trackers and stash are safe. Tap retry to refresh."
          }
          onRetry={onRetry}
        />
      )}

      {viewState === "empty" && (
        <StateBanner
          mode="empty"
          emptyTitle="Your Memory vault is quiet — add a chore log or spare item spot."
          emptyActionLabel={onAddTracker ? "Add first tracker" : undefined}
          onEmptyAction={
            onAddTracker ? () => setIsAddTrackerOpen(true) : undefined
          }
        />
      )}

      {viewState === "default" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 items-start">
          {/* Reverse Tracker Column */}
          <section aria-label="Reverse trackers" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                  Reverse Trackers
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                  {sortedTrackers.active.length} active ·{" "}
                  {sortedTrackers.reference.length} reference
                </p>
              </div>

              {onAddTracker && (
                <ExpressiveButton
                  variant="surface"
                  size="sm"
                  onClick={() => setIsAddTrackerOpen((prev) => !prev)}
                  ariaLabel="Add reverse tracker"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Add</span>
                </ExpressiveButton>
              )}
            </div>

            <AnimatePresence initial={false}>
              {isAddTrackerOpen && onAddTracker && (
                <motion.form
                  key="add-tracker-form"
                  onSubmit={handleCreateTracker}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={defaultSpatial}
                  className="overflow-hidden"
                >
                  <div className="rounded-[24px] bg-[var(--surface-container-low)] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                        New Reverse Tracker
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsAddTrackerOpen(false)}
                        aria-label="Close new tracker form"
                        className="min-w-[44px] min-h-[44px] -mr-2 rounded-full grid place-items-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <input
                      type="text"
                      required
                      value={newTrackerTitle}
                      onChange={(event) => setNewTrackerTitle(event.target.value)}
                      placeholder="e.g. Clean AC filter"
                      aria-label="Tracker title"
                      className={INPUT_CLASS}
                    />

                    <input
                      type="text"
                      value={newTrackerCategory}
                      onChange={(event) =>
                        setNewTrackerCategory(event.target.value)
                      }
                      placeholder="Category (optional, e.g. Home Maintenance)"
                      aria-label="Tracker category"
                      className={INPUT_CLASS}
                    />

                    <div>
                      <span className="block text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)] mb-1.5">
                        Cadence preset
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {CADENCE_PRESETS.map((preset) => {
                          const active = newTrackerCadence === preset.cadenceDays;
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setNewTrackerCadence(preset.cadenceDays)
                              }
                              className={`min-h-[44px] px-3 rounded-full text-[12px] font-semibold cursor-pointer transition-colors tabular-nums ${
                                active
                                  ? "bg-[var(--accent-terracotta)] text-[var(--accent-on-primary)]"
                                  : "bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <ExpressiveButton
                        variant="ghost"
                        size="sm"
                        onClick={() => setIsAddTrackerOpen(false)}
                      >
                        Cancel
                      </ExpressiveButton>
                      <ExpressiveButton type="submit" variant="primary" size="sm">
                        Save tracker
                      </ExpressiveButton>
                    </div>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>

            {sortedTrackers.active.length === 0 ? (
              <StateBanner
                mode="empty"
                emptyTitle="No active recurring chores yet."
                emptyActionLabel={onAddTracker ? "Add tracker" : undefined}
                onEmptyAction={
                  onAddTracker ? () => setIsAddTrackerOpen(true) : undefined
                }
              />
            ) : (
              <GroupedCardList ariaLabel="Active reverse trackers">
                {sortedTrackers.active.map((tracker, index) => (
                  <ReverseTrackerRow
                    key={tracker.id}
                    tracker={tracker}
                    isFirst={index === 0}
                    isLast={index === sortedTrackers.active.length - 1}
                    nowMs={effectiveNowMs}
                    onLogDone={onLogTrackerDone}
                    onUpdateCadence={onUpdateTrackerCadence}
                  />
                ))}
              </GroupedCardList>
            )}

            {/* Collapsed Reference Logs Footer */}
            {sortedTrackers.reference.length > 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  aria-expanded={referenceExpanded}
                  onClick={() => setReferenceExpanded((prev) => !prev)}
                  className="w-full min-h-[48px] px-4 rounded-[20px] bg-[var(--surface-container-low)] flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[var(--surface-container)] transition-colors"
                >
                  <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text-secondary)]">
                    <span>Reference Logs (∞)</span>
                    <span className="px-2 py-0.5 rounded-full bg-[var(--surface-card)] text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums">
                      {sortedTrackers.reference.length}
                    </span>
                  </span>
                  <motion.span
                    animate={{ rotate: referenceExpanded ? 180 : 0 }}
                    transition={fastSpatial}
                    className="text-[var(--text-secondary)]"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </motion.span>
                </button>

                <AnimatePresence initial={false}>
                  {referenceExpanded && (
                    <motion.div
                      key="reference-logs-content"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={defaultSpatial}
                      className="overflow-hidden pt-2"
                    >
                      <GroupedCardList ariaLabel="Reference logs">
                        {sortedTrackers.reference.map((tracker, index) => (
                          <ReverseTrackerRow
                            key={tracker.id}
                            tracker={tracker}
                            isFirst={index === 0}
                            isLast={index === sortedTrackers.reference.length - 1}
                            nowMs={effectiveNowMs}
                            onLogDone={onLogTrackerDone}
                            onUpdateCadence={onUpdateTrackerCadence}
                          />
                        ))}
                      </GroupedCardList>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </section>

          {/* Home Stash Column */}
          <section aria-label="Home stash" className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                  Home Stash
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--text-secondary)] tabular-nums">
                  {stashItems.length}{" "}
                  {stashItems.length === 1 ? "item" : "items"} · Room → Spot
                </p>
              </div>

              {(onAddStashItem || onAddStashFromTask) && (
                <ExpressiveButton
                  variant="surface"
                  size="sm"
                  onClick={() => {
                    setBridgedTask(null);
                    setIsAddStashOpen((prev) => !prev);
                  }}
                  ariaLabel="Add home stash item"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Add</span>
                </ExpressiveButton>
              )}
            </div>

            {/* Search + Lent To Filter Chip */}
            <div className="flex items-center gap-2">
              <label className="relative min-w-0 flex-1 block">
                <span className="sr-only">Search home stash</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--text-secondary)]" />
                <input
                  type="search"
                  value={stashQuery}
                  onChange={(event) => setStashQuery(event.target.value)}
                  placeholder="Search keys, charger, docs"
                  className={`${INPUT_CLASS} min-w-0 flex-1 text-sm pl-10`}
                />
              </label>

              <motion.button
                type="button"
                aria-pressed={lentFilterOnly}
                onClick={() => setLentFilterOnly((prev) => !prev)}
                whileTap={{ scale: 0.96 }}
                transition={fastSpatial}
                className={`shrink-0 min-h-[44px] px-3.5 rounded-full text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors tabular-nums ${
                  lentFilterOnly
                    ? "bg-[var(--status-amber-soft)] text-[var(--status-amber-text)]"
                    : "bg-[var(--surface-container-low)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <UserRound className="w-3.5 h-3.5 shrink-0" />
                <span>Lent To</span>
                {lentItemsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-[var(--surface-card)] text-[11px] font-semibold text-[var(--text-primary)]">
                    {lentItemsCount}
                  </span>
                )}
              </motion.button>
            </div>

            {/* Completed Task -> Stash Bridge (Single-Row Tonal Strip) */}
            {recentCompletedTasks.length > 0 && onAddStashFromTask && (
              <div className="rounded-[20px] bg-[var(--surface-container-low)] px-3.5 py-2 flex items-center gap-2 overflow-x-auto">
                <span className="shrink-0 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                  Stash
                </span>
                <div className="flex items-center gap-1.5 min-w-0">
                  {recentCompletedTasks.map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => handleBridgeCompletedTask(task)}
                      className="shrink-0 min-h-[44px] px-3 rounded-full bg-[var(--surface-card)] text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--accent-terracotta-soft)] hover:text-[var(--accent-terracotta-text)] transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5 shrink-0 text-[var(--accent-terracotta-text)]" />
                      <span className="truncate max-w-[160px]">{task.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Add Stash Drawer */}
            <AnimatePresence initial={false}>
              {isAddStashOpen && (onAddStashItem || onAddStashFromTask) && (
                <motion.form
                  key="add-stash-form"
                  onSubmit={handleCreateStash}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={defaultSpatial}
                  className="overflow-hidden"
                >
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={fastEffects}
                    className="rounded-[24px] bg-[var(--surface-container-low)] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                        {bridgedTask
                          ? "Stash from completed task"
                          : "Add Home Stash item"}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAddStashOpen(false);
                          setBridgedTask(null);
                        }}
                        aria-label="Close add stash form"
                        className="min-w-[44px] min-h-[44px] -mr-2 rounded-full grid place-items-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <input
                      type="text"
                      required
                      value={newStashName}
                      onChange={(event) => setNewStashName(event.target.value)}
                      placeholder="Item name (e.g. Spare house keys)"
                      aria-label="Item name"
                      className={INPUT_CLASS}
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        required
                        value={newStashRoom}
                        onChange={(event) => setNewStashRoom(event.target.value)}
                        placeholder="Room (e.g. Bedroom)"
                        aria-label="Room"
                        className={INPUT_CLASS}
                      />
                      <input
                        type="text"
                        required
                        value={newStashSpot}
                        onChange={(event) => setNewStashSpot(event.target.value)}
                        placeholder="Spot (e.g. Top Drawer)"
                        aria-label="Spot"
                        className={INPUT_CLASS}
                      />
                    </div>

                    <input
                      type="text"
                      value={newStashLentTo}
                      onChange={(event) => setNewStashLentTo(event.target.value)}
                      placeholder="Lent to person (optional, e.g. Rohan)"
                      aria-label="Lent to person"
                      className={INPUT_CLASS}
                    />

                    <div className="flex justify-end gap-2">
                      <ExpressiveButton
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setIsAddStashOpen(false);
                          setBridgedTask(null);
                        }}
                      >
                        Cancel
                      </ExpressiveButton>
                      <ExpressiveButton type="submit" variant="primary" size="sm">
                        Save spot
                      </ExpressiveButton>
                    </div>
                  </motion.div>
                </motion.form>
              )}
            </AnimatePresence>

            {groupedStashByRoom.length === 0 ? (
              <StateBanner
                mode="empty"
                emptyTitle={
                  stashQuery || lentFilterOnly
                    ? "No stash items match that filter."
                    : "No saved spots yet — remember where the spare keys live."
                }
                emptyActionLabel={
                  stashQuery || lentFilterOnly
                    ? "Clear filter"
                    : onAddStashItem
                      ? "Add first spot"
                      : undefined
                }
                onEmptyAction={
                  stashQuery || lentFilterOnly
                    ? () => {
                        setStashQuery("");
                        setLentFilterOnly(false);
                      }
                    : onAddStashItem
                      ? () => setIsAddStashOpen(true)
                      : undefined
                }
              />
            ) : (
              <div className="space-y-4">
                {groupedStashByRoom.map(([room, entries]) => (
                  <div key={room} className="space-y-1.5">
                    <div className="flex items-center gap-1.5 px-1 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                      <MapPin className="w-3.5 h-3.5 text-[var(--accent-terracotta-text)] shrink-0" />
                      <span>{room}</span>
                      <span className="tabular-nums opacity-75">
                        ({entries.length})
                      </span>
                    </div>

                    <GroupedCardList ariaLabel={`${room} stash items`}>
                      {entries.map(({ item, spot }, index) => {
                        const lentTo = getLentToPerson(item);
                        const displayTags = (item.tags ?? []).filter(
                          (tag) => !tag.toLowerCase().startsWith(LENT_TO_PREFIX),
                        );
                        return (
                          <GroupedCard
                            key={item.id}
                            isFirst={index === 0}
                            isLast={index === entries.length - 1}
                            testId={`stash-item-${item.id}`}
                            className="px-4 py-3.5 flex items-start sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-[15px] font-semibold leading-[1.35] text-[var(--text-primary)]">
                                  {item.name}
                                </h3>
                                {lentTo && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--status-amber-soft)] text-[var(--status-amber-text)] text-[11px] font-semibold">
                                    <UserRound className="w-3 h-3 shrink-0" />
                                    <span>Lent to {lentTo}</span>
                                  </span>
                                )}
                              </div>

                              <p className="mt-0.5 text-[12px] font-medium text-[var(--text-secondary)]">
                                {room} → {spot}
                              </p>

                              {(displayTags.length > 0 || item.note) && (
                                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                  {displayTags.map((tag) => (
                                    <span
                                      key={tag}
                                      className="px-2 py-0.5 rounded-full bg-[var(--surface-container-low)] text-[11px] font-medium text-[var(--text-secondary)]"
                                    >
                                      {tag}
                                    </span>
                                  ))}
                                  {item.note && (
                                    <span className="text-[12px] text-[var(--text-secondary)]">
                                      {item.note}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            {lentTo && onToggleStashReturned && (
                              <motion.button
                                type="button"
                                onClick={() => onToggleStashReturned(item.id)}
                                whileTap={{ scale: 0.96 }}
                                transition={fastSpatial}
                                className="shrink-0 min-h-[44px] px-3 rounded-full bg-[var(--status-sage-soft)] text-[var(--status-sage-text)] text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                              >
                                Returned
                              </motion.button>
                            )}
                          </GroupedCard>
                        );
                      })}
                    </GroupedCardList>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </motion.section>
  );
}
