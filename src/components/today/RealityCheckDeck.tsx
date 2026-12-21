import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowLeft, ArrowRight, Check, Minimize2, Timer } from "lucide-react";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from "motion/react";
import type { Task } from "../../types/domain";
import { defaultSpatial, fastSpatial } from "../../lib/motion";
import { ExpressiveButton } from "../ui/ExpressiveButton";

interface RealityCheckDeckProps {
  tasks: Task[];
  onKeepInTop3: (task: Task) => void;
  onMoveToTomorrow: (task: Task) => void;
  onSaveMicroStart: (task: Task, microStart: string) => void;
  onDone: () => void;
}

const SWIPE_X_OFFSET = 85;
const SWIPE_X_VELOCITY = 420;
const SWIPE_Y_OFFSET = 70;
const SWIPE_Y_VELOCITY = 380;

export function RealityCheckDeck({
  tasks,
  onKeepInTop3,
  onMoveToTomorrow,
  onSaveMicroStart,
  onDone,
}: RealityCheckDeckProps) {
  const [microStartOpen, setMicroStartOpen] = useState(false);
  const [microStartDraft, setMicroStartDraft] = useState("");
  const [exitDirection, setExitDirection] = useState<"left" | "right">("right");

  const activeTask = tasks[0] ?? null;

  useEffect(() => {
    setMicroStartOpen(false);
    setMicroStartDraft(activeTask?.microStart ?? "");
  }, [activeTask?.id, activeTask?.microStart]);

  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useTransform(x, [-180, 0, 180], [-8, 0, 8]);
  const keepOpacity = useTransform(x, [20, 100], [0, 1]);
  const tomorrowOpacity = useTransform(x, [-100, -20], [1, 0]);
  const shrinkOpacity = useTransform(y, [20, 85], [0, 1]);

  const handleKeep = (task: Task) => {
    setExitDirection("right");
    x.set(0);
    y.set(0);
    onKeepInTop3(task);
  };

  const handleTomorrow = (task: Task) => {
    setExitDirection("left");
    x.set(0);
    y.set(0);
    onMoveToTomorrow(task);
  };

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo,
  ) => {
    if (!activeTask) return;

    if (info.offset.x > SWIPE_X_OFFSET || info.velocity.x > SWIPE_X_VELOCITY) {
      handleKeep(activeTask);
      return;
    }
    if (info.offset.x < -SWIPE_X_OFFSET || info.velocity.x < -SWIPE_X_VELOCITY) {
      handleTomorrow(activeTask);
      return;
    }
    if (info.offset.y > SWIPE_Y_OFFSET || info.velocity.y > SWIPE_Y_VELOCITY) {
      setMicroStartOpen(true);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!activeTask || microStartOpen) return;

    if (event.key === "ArrowRight") {
      event.preventDefault();
      handleKeep(activeTask);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      handleTomorrow(activeTask);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setMicroStartOpen(true);
    }
  };

  const handleMicroStartSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!activeTask) return;
    const trimmed = microStartDraft.trim();
    if (!trimmed) return;
    onSaveMicroStart(activeTask, trimmed);
    setMicroStartOpen(false);
  };

  if (!activeTask) {
    return (
      <div className="rounded-[24px] bg-[var(--surface-container-low)] p-6 text-center">
        <span className="mx-auto w-11 h-11 rounded-full bg-[var(--status-sage-soft)] text-[var(--status-sage)] grid place-items-center">
          <Check className="w-5 h-5" />
        </span>
        <p className="mt-3 text-[15px] font-semibold text-[var(--text-primary)]">
          Reality Check complete
        </p>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
          Every parked task has been calmly sorted for tonight or tomorrow.
        </p>
        <div className="mt-4">
          <ExpressiveButton variant="primary" size="sm" onClick={onDone}>
            Back to Today
          </ExpressiveButton>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--text-secondary)]">
        <span className="tabular-nums">{tasks.length} left to triage</span>
        <span>Swipe, tap, or use arrow keys</span>
      </div>

      {/* Swipe Card Stack */}
      <div className="relative min-h-[210px] select-none">
        {tasks.slice(1, 3).reverse().map((task, idx, arr) => {
          const depth = arr.length - idx;
          return (
            <div
              key={task.id}
              aria-hidden="true"
              className="absolute inset-x-0 top-0 rounded-[24px] bg-[var(--surface-container)] p-5 pointer-events-none"
              style={{
                transform: `translateY(${depth * 8}px) scale(${1 - depth * 0.04})`,
                opacity: 1 - depth * 0.25,
                minHeight: "184px",
              }}
            />
          );
        })}

        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={activeTask.id}
            tabIndex={0}
            role="group"
            aria-label={`Triage card: ${activeTask.title}`}
            onKeyDown={handleKeyDown}
            drag={microStartOpen ? false : true}
            dragSnapToOrigin
            dragElastic={0.45}
            onDragEnd={handleDragEnd}
            style={{ x, y, rotate }}
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{
              opacity: 0,
              x: exitDirection === "right" ? 260 : -260,
              rotate: exitDirection === "right" ? 10 : -10,
              scale: 0.94,
            }}
            transition={defaultSpatial}
            whileDrag={{ cursor: "grabbing", scale: 1.02 }}
            className="relative z-10 rounded-[24px] bg-[var(--surface-card)] p-5 shadow-[var(--shadow-card)] cursor-grab touch-none focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
          >
            {/* Dynamic Swipe Feedback Pills */}
            <motion.span
              aria-hidden="true"
              style={{ opacity: keepOpacity }}
              className="pointer-events-none absolute top-3 right-3 px-2.5 py-1 rounded-full bg-[var(--status-sage-soft)] text-[var(--status-sage)] text-[11px] font-bold uppercase tracking-[0.05em]"
            >
              Keep in Top 3
            </motion.span>
            <motion.span
              aria-hidden="true"
              style={{ opacity: tomorrowOpacity }}
              className="pointer-events-none absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[var(--status-amber-soft)] text-[var(--status-amber-text)] text-[11px] font-bold uppercase tracking-[0.05em]"
            >
              Tomorrow
            </motion.span>
            <motion.span
              aria-hidden="true"
              style={{ opacity: shrinkOpacity }}
              className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] text-[11px] font-bold uppercase tracking-[0.05em] whitespace-nowrap"
            >
              2-Min Micro-Start
            </motion.span>

            <button
              type="button"
              onClick={() => setMicroStartOpen((prev) => !prev)}
              aria-expanded={microStartOpen}
              className="w-full text-left cursor-pointer rounded-[16px] min-h-[96px] flex flex-col justify-between"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-[18px] font-bold leading-[1.3] text-[var(--text-primary)]">
                  {activeTask.title}
                </h3>
                {activeTask.estimate && (
                  <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-[var(--surface-container-low)] text-[12px] font-semibold text-[var(--text-secondary)] tabular-nums">
                    {activeTask.estimate}
                  </span>
                )}
              </div>

              <div className="mt-3 space-y-2">
                {activeTask.context && (
                  <p className="text-[13px] font-medium text-[var(--text-secondary)]">
                    {activeTask.context}
                  </p>
                )}

                {activeTask.microStart && (
                  <p className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--accent-terracotta-soft)] text-[12px] font-semibold text-[var(--accent-terracotta-text)]">
                    <Timer className="w-3.5 h-3.5 shrink-0" />
                    <span>2m start: {activeTask.microStart}</span>
                  </p>
                )}
              </div>
            </button>

            <AnimatePresence initial={false}>
              {microStartOpen && (
                <motion.form
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={fastSpatial}
                  onSubmit={handleMicroStartSubmit}
                  className="mt-3 pt-3 border-t border-[var(--border-subtle)] space-y-2.5"
                >
                  <label
                    htmlFor={`micro-start-${activeTask.id}`}
                    className="block text-[12px] font-bold uppercase tracking-[0.05em] text-[var(--accent-terracotta-text)]"
                  >
                    Shrink to a 2-Min Micro-Start
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id={`micro-start-${activeTask.id}`}
                      type="text"
                      value={microStartDraft}
                      onChange={(e) => setMicroStartDraft(e.target.value)}
                      placeholder="e.g. Open the policy PDF only"
                      className="min-w-0 flex-1 min-h-[44px] rounded-[14px] bg-[var(--surface-container-low)] px-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)]"
                    />
                    <ExpressiveButton
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={!microStartDraft.trim()}
                    >
                      Save
                    </ExpressiveButton>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Accessible Button Fallbacks */}
      <div className="grid grid-cols-3 gap-2">
        <ExpressiveButton
          variant="tonal"
          size="sm"
          onClick={() => handleTomorrow(activeTask)}
          className="px-2 justify-center"
          aria-label={`Move "${activeTask.title}" to tomorrow`}
        >
          <ArrowLeft className="w-4 h-4 shrink-0" />
          <span className="truncate">Tomorrow</span>
        </ExpressiveButton>

        <ExpressiveButton
          variant="tonal"
          size="sm"
          onClick={() => setMicroStartOpen((prev) => !prev)}
          className="px-2 justify-center"
          aria-label={`Shrink "${activeTask.title}" to 2-minute micro-start`}
          aria-pressed={microStartOpen}
        >
          <Minimize2 className="w-4 h-4 shrink-0" />
          <span className="truncate">2-Min</span>
        </ExpressiveButton>

        <ExpressiveButton
          variant="primary"
          size="sm"
          onClick={() => handleKeep(activeTask)}
          className="px-2 justify-center"
          aria-label={`Keep "${activeTask.title}" in Top 3`}
        >
          <span className="truncate">Top 3</span>
          <ArrowRight className="w-4 h-4 shrink-0" />
        </ExpressiveButton>
      </div>
    </div>
  );
}
