import { useEffect, useRef, useState } from "react";
import NumberFlow from "@number-flow/react";
import { Calendar, Check, MessageSquare, RotateCcw } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { hapticCheckOff } from "../../lib/haptics";
import { defaultSpatial, fastEffects, fastSpatial } from "../../lib/motion";
import type { ReverseTracker } from "../../types/domain";
import { GroupedCard } from "../ui/GroupedCard";

const MS_PER_DAY = 86_400_000;
const SAGE_HOLD_MS = 650;
const NUMBER_FLIP_TIMING = { duration: 180, easing: "ease-out" };

export type ReverseTrackerLike = Omit<
  ReverseTracker,
  "lastDoneAt" | "cadenceDays"
> & {
  lastDoneAt: number | null;
  cadenceDays?: number | null;
};

export interface CadencePreset {
  id:
    | "weekly"
    | "biweekly"
    | "monthly"
    | "quarterly"
    | "yearly"
    | "reference";
  label: string;
  shortLabel: string;
  cadenceDays: number | undefined;
}

export const CADENCE_PRESETS: readonly CadencePreset[] = [
  { id: "weekly", label: "Weekly (7d)", shortLabel: "7d", cadenceDays: 7 },
  {
    id: "biweekly",
    label: "Bi-Weekly (14d)",
    shortLabel: "14d",
    cadenceDays: 14,
  },
  { id: "monthly", label: "Monthly (30d)", shortLabel: "30d", cadenceDays: 30 },
  {
    id: "quarterly",
    label: "Quarterly (90d)",
    shortLabel: "90d",
    cadenceDays: 90,
  },
  { id: "yearly", label: "Yearly (365d)", shortLabel: "365d", cadenceDays: 365 },
  {
    id: "reference",
    label: "Reference (∞)",
    shortLabel: "∞",
    cadenceDays: undefined,
  },
];

export function isReferenceTracker(tracker: {
  cadenceDays?: number | null;
}): boolean {
  const cadence = tracker.cadenceDays;
  return cadence == null || !Number.isFinite(cadence) || cadence <= 0;
}

/**
 * Returns urgency ratio for Reverse Tracker sorting:
 * - `-1` for Reference (∞) logs (pinned to collapsed Reference Logs footer).
 * - `9999.0` for never-done active trackers (`lastDoneAt == null || <= 0`).
 * - Otherwise `days_since_last / cadence_days`.
 */
export function getTrackerUrgency(
  tracker: { lastDoneAt: number | null; cadenceDays?: number | null },
  nowMs: number = Date.now(),
): number {
  if (isReferenceTracker(tracker)) {
    return -1;
  }

  if (
    tracker.lastDoneAt == null ||
    !Number.isFinite(tracker.lastDoneAt) ||
    tracker.lastDoneAt <= 0
  ) {
    return 9999.0;
  }

  const daysSinceLast = Math.max(0, (nowMs - tracker.lastDoneAt) / MS_PER_DAY);
  return daysSinceLast / (tracker.cadenceDays as number);
}

export function getDaysSinceLast(
  lastDoneAt: number | null,
  nowMs: number = Date.now(),
): number | null {
  if (lastDoneAt == null || !Number.isFinite(lastDoneAt) || lastDoneAt <= 0) {
    return null;
  }
  return Math.max(0, Math.floor((nowMs - lastDoneAt) / MS_PER_DAY));
}

/**
 * Splits reverse trackers into:
 * - `active`: sorted strictly descending by urgency (`9999.0` never-done first,
 *   then higher `days/cadence` ratio before lower ratios).
 * - `reference`: separated Reference (∞) items for the collapsed footer.
 */
export function sortReverseTrackers<
  T extends { lastDoneAt: number | null; cadenceDays?: number | null },
>(
  trackers: T[],
  nowMs: number = Date.now(),
): { active: T[]; reference: T[] } {
  const activeWithScore: { item: T; score: number }[] = [];
  const reference: T[] = [];

  for (const item of trackers) {
    const score = getTrackerUrgency(item, nowMs);
    if (score < 0) {
      reference.push(item);
    } else {
      activeWithScore.push({ item, score });
    }
  }

  activeWithScore.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aTime = a.item.lastDoneAt ?? 0;
    const bTime = b.item.lastDoneAt ?? 0;
    return aTime - bTime;
  });

  reference.sort((a, b) => {
    const aTime = a.lastDoneAt ?? 0;
    const bTime = b.lastDoneAt ?? 0;
    return bTime - aTime;
  });

  return {
    active: activeWithScore.map((entry) => entry.item),
    reference,
  };
}

function toDateInputValue(ms: number): string {
  const date = new Date(ms);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateInputToLocalNoon(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day, 12, 0, 0, 0);
  return Number.isFinite(parsed.getTime()) ? parsed.getTime() : null;
}

export interface ReverseTrackerRowProps {
  tracker: ReverseTrackerLike;
  isFirst: boolean;
  isLast: boolean;
  nowMs?: number;
  onLogDone: (trackerId: string, doneAt: number, note?: string) => void;
  onUpdateCadence?: (trackerId: string, cadenceDays: number | undefined) => void;
}

export function ReverseTrackerRow({
  tracker,
  isFirst,
  isLast,
  nowMs,
  onLogDone,
  onUpdateCadence,
}: ReverseTrackerRowProps) {
  const [mountNowMs] = useState(() => Date.now());
  const effectiveNowMs = nowMs ?? mountNowMs;
  const [isHoldingSage, setIsHoldingSage] = useState(false);
  const [isPopoverOpen, setIsPopoverOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(tracker.note ?? "");
  const [backdateValue, setBackdateValue] = useState(() =>
    toDateInputValue(effectiveNowMs),
  );
  const holdTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
    };
  }, []);

  const handleTogglePopover = () => {
    setIsPopoverOpen((prev) => {
      const next = !prev;
      if (next) {
        setNoteDraft(tracker.note ?? "");
        setBackdateValue(toDateInputValue(effectiveNowMs));
      }
      return next;
    });
  };

  const reference = isReferenceTracker(tracker);
  const urgency = getTrackerUrgency(tracker, effectiveNowMs);
  const realDays = getDaysSinceLast(tracker.lastDoneAt, effectiveNowMs);
  const displayDays = isHoldingSage ? 0 : realDays;
  const isDueSoon = !reference && !isHoldingSage && urgency >= 0.8 && urgency < 1;
  const isPastCadence = !reference && !isHoldingSage && urgency >= 1;

  const badgeClass = isHoldingSage
    ? "bg-[var(--status-sage-soft)] text-[var(--status-sage)]"
    : isPastCadence
      ? "bg-[var(--status-amber-soft)] text-[var(--status-amber-text)]"
      : isDueSoon
        ? "bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)]"
        : "bg-[var(--surface-container-low)] text-[var(--text-secondary)]";

  const handleJustDidIt = () => {
    if (isHoldingSage) return;
    void hapticCheckOff();
    const resetAt = Date.now();
    const trimmedNote = noteDraft.trim() || undefined;
    setIsPopoverOpen(false);
    setIsHoldingSage(true);

    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      onLogDone(tracker.id, resetAt, trimmedNote);
      setIsHoldingSage(false);
    }, SAGE_HOLD_MS);
  };

  const handleSaveBackdate = () => {
    const parsedMs = parseDateInputToLocalNoon(backdateValue);
    if (parsedMs === null) return;
    const trimmedNote = noteDraft.trim() || undefined;
    setIsPopoverOpen(false);
    setIsHoldingSage(true);

    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null;
      onLogDone(tracker.id, parsedMs, trimmedNote);
      setIsHoldingSage(false);
    }, SAGE_HOLD_MS);
  };

  const todayMax = toDateInputValue(effectiveNowMs);

  return (
    <GroupedCard
      isFirst={isFirst}
      isLast={isLast}
      testId={`reverse-tracker-${tracker.id}`}
      className={`overflow-hidden transition-colors ${
        isHoldingSage ? "!bg-[var(--status-sage-soft)]" : ""
      }`}
    >
      <div className="px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[15px] sm:text-[16px] font-semibold leading-[1.35] text-[var(--text-primary)]">
              {tracker.title}
            </h3>
            {reference && (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--surface-container-low)] text-[11px] font-semibold text-[var(--text-secondary)]">
                Ref ∞
              </span>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12px] font-semibold tabular-nums transition-colors ${badgeClass}`}
            >
              {isHoldingSage ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>Just now</span>
                </>
              ) : displayDays === null ? (
                <span>Never logged</span>
              ) : displayDays === 0 ? (
                <span>Just now</span>
              ) : (
                <span className="inline-flex items-center">
                  <NumberFlow
                    value={displayDays}
                    transformTiming={NUMBER_FLIP_TIMING}
                    spinTiming={NUMBER_FLIP_TIMING}
                  />
                  <span>&nbsp;{displayDays === 1 ? "day ago" : "days ago"}</span>
                </span>
              )}
            </span>

            {!reference && tracker.cadenceDays != null && (
              <span className="text-[12px] font-medium text-[var(--text-secondary)] tabular-nums">
                Every {tracker.cadenceDays}d
              </span>
            )}

            {tracker.category && (
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                {tracker.category}
              </span>
            )}
          </div>

          {tracker.note && !isPopoverOpen && (
            <p className="mt-1.5 text-[12px] font-medium text-[var(--text-secondary)] line-clamp-1">
              {tracker.note}
            </p>
          )}
        </div>

        <div className="shrink-0 flex items-center gap-1.5">
          <motion.button
            type="button"
            onClick={handleTogglePopover}
            aria-expanded={isPopoverOpen}
            aria-label={`Log earlier or add note for ${tracker.title}`}
            whileTap={{ scale: 0.94 }}
            transition={fastSpatial}
            className="w-11 h-11 shrink-0 rounded-full bg-[var(--surface-container-low)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] grid place-items-center cursor-pointer transition-colors"
          >
            <Calendar className="w-4 h-4" />
          </motion.button>

          <motion.button
            type="button"
            onClick={handleJustDidIt}
            disabled={isHoldingSage}
            aria-label={
              isHoldingSage
                ? `${tracker.title} logged just now`
                : `Just did ${tracker.title}`
            }
            whileTap={isHoldingSage ? undefined : { scale: 0.96 }}
            transition={fastSpatial}
            className={`min-h-[44px] px-3.5 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer select-none transition-colors ${
              isHoldingSage
                ? "bg-[var(--status-sage)] text-[var(--accent-on-primary)]"
                : "bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] hover:bg-[var(--accent-terracotta)] hover:text-[var(--accent-on-primary)]"
            }`}
          >
            {isHoldingSage ? (
              <>
                <Check className="w-4 h-4 shrink-0" />
                <span className="whitespace-nowrap">Just now</span>
              </>
            ) : (
              <>
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span className="whitespace-nowrap">Just Did It</span>
              </>
            )}
          </motion.button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {isPopoverOpen && (
          <motion.div
            key="tracker-popover"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={defaultSpatial}
            className="overflow-hidden border-t border-[var(--border-subtle)] bg-[var(--surface-container-low)]"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={fastEffects}
              className="px-4 py-3 space-y-3"
            >
              <label className="block">
                <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                  <MessageSquare className="w-3 h-3" />
                  1-line note (optional)
                </span>
                <input
                  type="text"
                  value={noteDraft}
                  onChange={(event) => setNoteDraft(event.target.value)}
                  placeholder="e.g. Rinsed mesh filter & air-dried"
                  className="mt-1.5 w-full min-h-[44px] px-3 rounded-[14px] bg-[var(--surface-card)] text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)]/70 border border-[var(--border-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
                />
              </label>

              <div className="flex flex-col sm:flex-row sm:items-end gap-2.5">
                <label className="flex-1 block">
                  <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                    <Calendar className="w-3 h-3" />
                    Did this earlier
                  </span>
                  <input
                    type="date"
                    value={backdateValue}
                    max={todayMax}
                    onChange={(event) => setBackdateValue(event.target.value)}
                    className="mt-1.5 w-full min-h-[44px] px-3 rounded-[14px] bg-[var(--surface-card)] text-[14px] text-[var(--text-primary)] tabular-nums border border-[var(--border-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
                  />
                </label>

                <div className="flex items-center gap-2">
                  <motion.button
                    type="button"
                    onClick={handleSaveBackdate}
                    whileTap={{ scale: 0.96 }}
                    transition={fastSpatial}
                    className="min-h-[44px] px-4 rounded-full bg-[var(--accent-terracotta)] text-[var(--accent-on-primary)] text-[13px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Save date
                  </motion.button>
                  <motion.button
                    type="button"
                    onClick={() => setIsPopoverOpen(false)}
                    whileTap={{ scale: 0.96 }}
                    transition={fastSpatial}
                    className="min-h-[44px] px-3 rounded-full bg-[var(--surface-container)] text-[var(--text-secondary)] text-[13px] font-semibold cursor-pointer"
                  >
                    Cancel
                  </motion.button>
                </div>
              </div>

              {onUpdateCadence && (
                <div>
                  <span className="block text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)] mb-1.5">
                    Cadence
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {CADENCE_PRESETS.map((preset) => {
                      const isActive =
                        (preset.cadenceDays === undefined && reference) ||
                        (preset.cadenceDays !== undefined &&
                          tracker.cadenceDays === preset.cadenceDays);
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            onUpdateCadence(tracker.id, preset.cadenceDays)
                          }
                          aria-pressed={isActive}
                          className={`min-h-[44px] px-3 rounded-full text-[12px] font-semibold cursor-pointer transition-colors tabular-nums ${
                            isActive
                              ? "bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)]"
                              : "bg-[var(--surface-card)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </GroupedCard>
  );
}
