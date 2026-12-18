import NumberFlow from "@number-flow/react";
import { CalendarClock, MapPin } from "lucide-react";
import { motion } from "motion/react";
import { fastSpatial } from "../../lib/motion";
import type { DemoEventPrep } from "../../mocks/demoSeed";

interface EventChecklistCardProps {
  event: DemoEventPrep;
  onToggleItem: (itemId: string) => void;
}

export function EventChecklistCard({
  event,
  onToggleItem,
}: EventChecklistCardProps) {
  const checkedCount = event.items.filter((item) => item.checked).length;
  const totalCount = event.items.length;
  const progressPercent = totalCount > 0 ? (checkedCount / totalCount) * 100 : 0;

  return (
    <section
      aria-label="Upcoming event prep"
      className="rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <span className="mt-0.5 flex-shrink-0 w-9 h-9 rounded-full bg-[var(--status-amber-soft)] text-[var(--status-amber)] flex items-center justify-center">
            <CalendarClock className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-[15px] sm:text-[16px] font-semibold text-[var(--text-primary)] leading-[1.35]">
              {event.title}
            </h3>
            <p className="mt-0.5 text-[12px] font-medium text-[var(--text-secondary)]">
              {event.timeLabel} ·{" "}
              <span className="tabular-nums font-semibold text-[var(--status-amber)]">
                {event.countdownLabel}
              </span>
            </p>
          </div>
        </div>

        <span
          aria-label={`${checkedCount} of ${totalCount} ready`}
          className="flex-shrink-0 inline-flex items-center px-2.5 py-1 rounded-full bg-[var(--surface-container-low)] text-[12px] font-bold text-[var(--text-primary)] tabular-nums"
        >
          <NumberFlow value={checkedCount} />
          <span>/{totalCount}</span>
        </span>
      </div>

      {/* Progress Track */}
      <div
        aria-hidden="true"
        className="mt-3.5 h-1.5 w-full rounded-full bg-[var(--surface-container-low)] overflow-hidden"
      >
        <motion.div
          className="h-full rounded-full bg-[var(--status-sage)]"
          initial={false}
          animate={{ width: `${progressPercent}%` }}
          transition={fastSpatial}
        />
      </div>

      {/* Prep Items */}
      <ul className="mt-3 flex flex-col gap-1">
        {event.items.map((item) => (
          <li key={item.id}>
            <motion.button
              type="button"
              role="checkbox"
              aria-checked={item.checked}
              onClick={() => onToggleItem(item.id)}
              whileTap={{ scale: 0.985 }}
              transition={fastSpatial}
              className="w-full min-h-[44px] px-2.5 py-2 rounded-[14px] flex items-center gap-3 text-left hover:bg-[var(--surface-container-low)] transition-colors cursor-pointer"
            >
              <span
                aria-hidden="true"
                className={`flex-shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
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

              <span className="min-w-0 flex-1 flex flex-wrap items-center gap-2">
                <span
                  className={`text-[14px] font-medium ${
                    item.checked
                      ? "line-through text-[var(--text-secondary)]"
                      : "text-[var(--text-primary)]"
                  }`}
                >
                  {item.label}
                </span>

                {item.stashLocation && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--surface-container-low)] border border-[var(--border-subtle)] text-[11px] font-semibold text-[var(--text-secondary)]">
                    <MapPin className="w-3 h-3 text-[var(--accent-terracotta)]" />
                    <span>{item.stashLocation}</span>
                  </span>
                )}
              </span>
            </motion.button>
          </li>
        ))}
      </ul>
    </section>
  );
}
