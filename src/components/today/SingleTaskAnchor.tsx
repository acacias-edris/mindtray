import { useState } from "react";
import NumberFlow from "@number-flow/react";
import { Pause, Pin, Play } from "lucide-react";
import { motion } from "motion/react";
import { fastSpatial, slowSpatial } from "../../lib/motion";
import type { DemoPinnedTask } from "../../mocks/demoSeed";

interface SingleTaskAnchorProps {
  task: DemoPinnedTask;
}

export function SingleTaskAnchor({ task }: SingleTaskAnchorProps) {
  const [isPaused, setIsPaused] = useState(false);
  const [expanded, setExpanded] = useState(false);

  return (
    <motion.section
      aria-label="Pinned focus task"
      layout
      transition={slowSpatial}
      className="rounded-[24px] bg-[var(--surface-container-high)] p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="min-h-[44px] flex-1 flex items-center gap-3 text-left cursor-pointer rounded-[16px]"
        >
          <span className="shrink-0 w-9 h-9 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] grid place-items-center">
            <Pin className="w-4 h-4" />
          </span>

          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full ${
                  isPaused
                    ? "bg-[var(--status-amber)]"
                    : "bg-[var(--status-sage)]"
                }`}
              />
              <span
                className="tabular-nums inline-flex items-center gap-1.5"
                aria-label={`${isPaused ? "Paused" : "Working"} ${task.elapsedMinutes}m`}
              >
                <span>{isPaused ? "Paused" : "Working"}</span>
                <span className="normal-case tracking-normal font-semibold text-[var(--text-primary)]">
                  <NumberFlow value={task.elapsedMinutes} suffix="m" />
                </span>
              </span>
            </span>
            <span className="block truncate text-[15px] font-semibold text-[var(--text-primary)] leading-[1.35]">
              {task.title}
            </span>
          </span>
        </button>

        <motion.button
          type="button"
          onClick={() => setIsPaused((prev) => !prev)}
          aria-label={isPaused ? "Resume focus timer" : "Pause focus timer"}
          whileTap={{ scale: 0.94 }}
          transition={fastSpatial}
          className="shrink-0 w-11 h-11 rounded-full bg-[var(--surface-container-low)] text-[var(--text-primary)] grid place-items-center cursor-pointer"
        >
          {isPaused ? (
            <Play className="w-4 h-4" />
          ) : (
            <Pause className="w-4 h-4" />
          )}
        </motion.button>
      </div>

      {expanded && (
        <motion.p
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={slowSpatial}
          className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)]"
        >
          {task.note}
        </motion.p>
      )}
    </motion.section>
  );
}
