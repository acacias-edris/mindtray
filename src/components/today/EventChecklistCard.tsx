import { useState } from "react";
import { CalendarClock, MapPin } from "lucide-react";
import { motion } from "motion/react";
import { matchStashLocation } from "../../lib/calendarIcs";
import { fastSpatial } from "../../lib/motion";
import { formatDeadZoneDisambiguation } from "../../lib/nightOwl";
import type { CalendarEvent, StashItem } from "../../types/domain";
import { CompletionPill, CompletionProgressBar } from "../ui/CompletionMeter";

interface EventChecklistCardProps {
  event: CalendarEvent;
  now: Date;
  nowMs?: number;
  rolloverHour?: number;
  stashItems?: StashItem[];
  onToggleItem: (itemId: string) => void;
  onOpenStash?: (stashItemId?: string) => void;
}

export function EventChecklistCard({
  event,
  now,
  nowMs,
  rolloverHour = 4,
  stashItems = [],
  onToggleItem,
  onOpenStash,
}: EventChecklistCardProps) {
  const [dayOffset, setDayOffset] = useState(0);
  const referenceNow = nowMs !== undefined ? new Date(nowMs) : now;
  const checkedCount = event.checklist.filter((item) => item.checked).length;
  const totalCount = event.checklist.length;
  const disambiguation = formatDeadZoneDisambiguation(
    new Date(event.startAt),
    referenceNow,
    rolloverHour,
    dayOffset,
  );

  return (
    <section
      aria-label="Upcoming event prep"
      className="rounded-[24px] bg-[var(--surface-card)] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 shrink-0 w-9 h-9 rounded-full bg-[var(--status-amber-soft)] text-[var(--status-amber)] grid place-items-center">
            <CalendarClock className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] sm:text-[16px] font-semibold text-[var(--text-primary)] leading-[1.35]">
              {event.title}
            </h3>
            <p className="mt-0.5 text-[12px] font-medium text-[var(--text-secondary)]">
              <span className="tabular-nums font-semibold text-[var(--status-amber-text)]">
                {disambiguation.primaryLabel}
              </span>
              {event.location ? ` at ${event.location}` : ""}
            </p>
            {disambiguation.isDeadZone && (
              <button
                type="button"
                onClick={() => setDayOffset((prev) => (prev === 0 ? 1 : 0))}
                className="mt-1.5 min-h-[44px] px-3 py-1.5 rounded-full bg-[var(--status-amber-soft)] text-[11px] font-semibold text-[var(--status-amber-text)] cursor-pointer tabular-nums"
              >
                {disambiguation.toggleLabel}
              </button>
            )}
          </div>
        </div>

        <CompletionPill
          completed={checkedCount}
          total={totalCount}
          ariaLabel={`${checkedCount} of ${totalCount} ready`}
        />
      </div>

      <div className="mt-3.5">
        <CompletionProgressBar completed={checkedCount} total={totalCount} />
      </div>

      <ul className="mt-3 flex flex-col gap-1">
        {event.checklist.map((item) => {
          const liveMatch =
            stashItems.length > 0
              ? matchStashLocation(item.label, stashItems)
              : null;
          const resolvedLocation =
            liveMatch?.stashLocation ?? item.stashLocation;
          const resolvedStashId = liveMatch?.stashItemId ?? item.stashItemId;

          return (
            <li
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-[14px] hover:bg-[var(--surface-container-low)] transition-colors pr-1.5"
            >
              <motion.button
                type="button"
                role="checkbox"
                aria-checked={item.checked}
                onClick={() => onToggleItem(item.id)}
                whileTap={{ scale: 0.985 }}
                transition={fastSpatial}
                className="min-w-0 flex-1 min-h-[44px] px-2.5 py-2 rounded-[14px] flex items-center gap-3 text-left cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className={`shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
                    item.checked
                      ? "bg-[var(--status-sage)] border-[var(--status-sage)]"
                      : "border-[var(--text-secondary)]"
                  }`}
                >
                  {item.checked && (
                    <svg
                      viewBox="0 0 16 16"
                      className="w-3 h-3 text-[var(--accent-on-primary)]"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                    </svg>
                  )}
                </span>

                <span
                  className={`text-[14px] font-medium truncate ${
                    item.checked
                      ? "line-through text-[var(--text-secondary)]"
                      : "text-[var(--text-primary)]"
                  }`}
                >
                  {item.label}
                </span>
              </motion.button>

              {resolvedLocation &&
                (onOpenStash ? (
                  <button
                    type="button"
                    onClick={() => onOpenStash(resolvedStashId)}
                    aria-label={`Locate ${item.label} at ${resolvedLocation}`}
                    className="shrink-0 max-w-[175px] min-h-[44px] inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[var(--surface-container)] hover:bg-[var(--accent-terracotta-soft)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--accent-terracotta-text)] transition-colors cursor-pointer"
                  >
                    <MapPin className="w-3 h-3 shrink-0 text-[var(--accent-terracotta-text)]" />
                    <span className="truncate">{resolvedLocation}</span>
                  </button>
                ) : (
                  <span className="shrink-0 max-w-[175px] inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-container-low)] text-[11px] font-semibold text-[var(--text-secondary)]">
                    <MapPin className="w-3 h-3 shrink-0 text-[var(--accent-terracotta-text)]" />
                    <span className="truncate">{resolvedLocation}</span>
                  </span>
                ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
