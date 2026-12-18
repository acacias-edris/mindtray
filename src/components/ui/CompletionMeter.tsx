import NumberFlow from "@number-flow/react";
import { motion } from "motion/react";
import { fastSpatial } from "../../lib/motion";

interface CompletionPillProps {
  completed: number;
  total: number;
  ariaLabel?: string;
}

export function CompletionPill({
  completed,
  total,
  ariaLabel,
}: CompletionPillProps) {
  const isComplete = total > 0 && completed === total;

  return (
    <span
      aria-label={ariaLabel ?? `${completed} of ${total} complete`}
      className={`flex-shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[12px] font-bold tabular-nums transition-colors ${
        isComplete
          ? "bg-[var(--status-sage-soft)] text-[var(--status-sage)]"
          : "bg-[var(--surface-container-low)] text-[var(--text-primary)]"
      }`}
    >
      <NumberFlow value={completed} />
      <span>/{total}</span>
    </span>
  );
}

interface CompletionProgressBarProps {
  completed: number;
  total: number;
}

export function CompletionProgressBar({
  completed,
  total,
}: CompletionProgressBarProps) {
  const percent = total > 0 ? (completed / total) * 100 : 0;

  return (
    <div
      aria-hidden="true"
      className="h-1.5 w-full rounded-full bg-[var(--surface-container-low)] overflow-hidden"
    >
      <motion.div
        className="h-full rounded-full bg-[var(--status-sage)]"
        initial={false}
        animate={{ width: `${percent}%` }}
        transition={fastSpatial}
      />
    </div>
  );
}
