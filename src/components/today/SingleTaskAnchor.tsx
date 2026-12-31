import { useEffect, useRef, useState } from "react";
import NumberFlow from "@number-flow/react";
import {
  Check,
  Pause,
  PictureInPicture2,
  Pin,
  PinOff,
  Play,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { hapticCheckOff, hapticSelection } from "../../lib/haptics";
import { fastSpatial, slowSpatial } from "../../lib/motion";
import {
  clearNativeOngoingTask,
  isNativeAndroid,
  pinNativeOngoingTask,
} from "../../lib/nativeBridge";
import type { Task } from "../../types/domain";

interface DocumentPictureInPictureAPI {
  requestWindow: (options?: {
    width?: number;
    height?: number;
  }) => Promise<Window>;
}

function getDocumentPiP(): DocumentPictureInPictureAPI | null {
  if (typeof window === "undefined") return null;
  const candidate = (
    window as Window & { documentPictureInPicture?: DocumentPictureInPictureAPI }
  ).documentPictureInPicture;
  return candidate && typeof candidate.requestWindow === "function"
    ? candidate
    : null;
}

interface SingleTaskAnchorProps {
  task: Task | null;
  timerRunning: boolean;
  timerStartedAt: number | null;
  timerAccumulatedSeconds: number;
  onToggleTimer: (nextRunning: boolean, elapsedSeconds: number) => void;
  onComplete: (taskId: string) => void;
  onUnpin: () => void;
}

function computeElapsedSeconds(
  running: boolean,
  startedAt: number | null,
  accumulated: number,
  nowMs: number,
): number {
  if (!running || startedAt === null) return Math.max(0, Math.floor(accumulated));
  return Math.max(
    0,
    Math.floor(accumulated + (nowMs - startedAt) / 1000),
  );
}

export function SingleTaskAnchor({
  task,
  timerRunning,
  timerStartedAt,
  timerAccumulatedSeconds,
  onToggleTimer,
  onComplete,
  onUnpin,
}: SingleTaskAnchorProps) {
  const [expanded, setExpanded] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(() =>
    computeElapsedSeconds(
      timerRunning,
      timerStartedAt,
      timerAccumulatedSeconds,
      Date.now(),
    ),
  );
  const [inAppPillOpen, setInAppPillOpen] = useState(false);
  const [pipOpen, setPipOpen] = useState(false);
  const pipWindowRef = useRef<Window | null>(null);
  const pipTimerElRef = useRef<HTMLElement | null>(null);
  const pipToggleBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setElapsedSeconds(
      computeElapsedSeconds(
        timerRunning,
        timerStartedAt,
        timerAccumulatedSeconds,
        Date.now(),
      ),
    );
  }, [task?.id, timerRunning, timerStartedAt, timerAccumulatedSeconds]);

  useEffect(() => {
    if (!task || !timerRunning) return;
    const id = window.setInterval(() => {
      setElapsedSeconds(
        computeElapsedSeconds(
          timerRunning,
          timerStartedAt,
          timerAccumulatedSeconds,
          Date.now(),
        ),
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [task, timerRunning, timerStartedAt, timerAccumulatedSeconds]);

  useEffect(() => {
    return () => {
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        pipWindowRef.current.close();
      }
      pipWindowRef.current = null;
    };
  }, []);

  const pinnedTaskId = task?.id;
  const pinnedTaskTitle = task?.title;
  const pinnedTaskMicroStart = task?.microStart;
  const pinnedTaskEstimate = task?.estimate;

  // Mirror pinned task into the Android Ongoing Notification when running natively.
  useEffect(() => {
    if (!isNativeAndroid() || !pinnedTaskId || !pinnedTaskTitle) return;
    const subtitleParts = [
      timerRunning ? "Working" : "Paused",
      pinnedTaskMicroStart
        ? `2m start: ${pinnedTaskMicroStart}`
        : pinnedTaskEstimate,
    ].filter(Boolean);
    void pinNativeOngoingTask({
      taskId: pinnedTaskId,
      title: pinnedTaskTitle,
      subtitle: subtitleParts.join(" · "),
    });
  }, [
    pinnedTaskId,
    pinnedTaskTitle,
    pinnedTaskMicroStart,
    pinnedTaskEstimate,
    timerRunning,
  ]);

  const minutes = Math.floor(elapsedSeconds / 60);
  const seconds = elapsedSeconds % 60;
  const formattedTime = `${minutes}m ${String(seconds).padStart(2, "0")}s`;

  useEffect(() => {
    if (pipTimerElRef.current) {
      pipTimerElRef.current.textContent = `${timerRunning ? "Working" : "Paused"} · ${formattedTime}`;
    }
    if (pipToggleBtnRef.current) {
      pipToggleBtnRef.current.textContent = timerRunning ? "Pause" : "Resume";
    }
  }, [formattedTime, timerRunning]);

  const closePip = () => {
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      pipWindowRef.current.close();
    }
    pipWindowRef.current = null;
    pipTimerElRef.current = null;
    pipToggleBtnRef.current = null;
    setPipOpen(false);
  };

  const handleTogglePiP = async () => {
    if (!task) return;

    if (pipOpen) {
      closePip();
      return;
    }
    if (inAppPillOpen) {
      setInAppPillOpen(false);
      return;
    }

    const docPip = getDocumentPiP();
    if (!docPip) {
      setInAppPillOpen(true);
      return;
    }

    try {
      const pipWin = await docPip.requestWindow({ width: 320, height: 112 });
      pipWindowRef.current = pipWin;
      const doc = pipWin.document;
      doc.body.style.margin = "0";
      doc.body.style.padding = "12px";
      doc.body.style.fontFamily = "Plus Jakarta Sans, system-ui, sans-serif";
      doc.body.style.background =
        document.documentElement.getAttribute("data-theme") === "night-owl"
          ? "#231f1b"
          : "#fffdf9";
      doc.body.style.color =
        document.documentElement.getAttribute("data-theme") === "night-owl"
          ? "#f4ece4"
          : "#241e1a";

      const container = doc.createElement("div");
      container.style.display = "flex";
      container.style.alignItems = "center";
      container.style.justifyContent = "space-between";
      container.style.gap = "12px";

      const textWrap = doc.createElement("div");
      textWrap.style.minWidth = "0";

      const timerEl = doc.createElement("div");
      timerEl.style.fontSize = "11px";
      timerEl.style.fontWeight = "700";
      timerEl.style.textTransform = "uppercase";
      timerEl.style.letterSpacing = "0.05em";
      timerEl.style.fontVariantNumeric = "tabular-nums";
      timerEl.textContent = `${timerRunning ? "Working" : "Paused"} · ${formattedTime}`;
      pipTimerElRef.current = timerEl;

      const titleEl = doc.createElement("div");
      titleEl.style.fontSize = "14px";
      titleEl.style.fontWeight = "600";
      titleEl.style.whiteSpace = "nowrap";
      titleEl.style.overflow = "hidden";
      titleEl.style.textOverflow = "ellipsis";
      titleEl.textContent = task.title;

      textWrap.append(timerEl, titleEl);

      const controls = doc.createElement("div");
      controls.style.display = "flex";
      controls.style.gap = "6px";

      const toggleBtn = doc.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.textContent = timerRunning ? "Pause" : "Resume";
      toggleBtn.style.padding = "8px 10px";
      toggleBtn.style.borderRadius = "9999px";
      toggleBtn.style.border = "0";
      toggleBtn.style.cursor = "pointer";
      toggleBtn.onclick = () => onToggleTimer(!timerRunning, elapsedSeconds);
      pipToggleBtnRef.current = toggleBtn;

      const doneBtn = doc.createElement("button");
      doneBtn.type = "button";
      doneBtn.textContent = "Done";
      doneBtn.style.padding = "8px 10px";
      doneBtn.style.borderRadius = "9999px";
      doneBtn.style.border = "0";
      doneBtn.style.background = "#c85a32";
      doneBtn.style.color = "#fffdf9";
      doneBtn.style.cursor = "pointer";
      doneBtn.onclick = () => {
        onComplete(task.id);
        closePip();
      };

      controls.append(toggleBtn, doneBtn);
      container.append(textWrap, controls);
      doc.body.append(container);

      pipWin.addEventListener("pagehide", () => {
        pipWindowRef.current = null;
        pipTimerElRef.current = null;
        pipToggleBtnRef.current = null;
        setPipOpen(false);
      });

      setPipOpen(true);
    } catch {
      setInAppPillOpen(true);
    }
  };

  if (!task) {
    return (
      <section
        aria-label="Pinned focus task"
        className="rounded-[24px] bg-[var(--surface-container)] p-4 flex items-center gap-3"
      >
        <span className="shrink-0 w-9 h-9 rounded-full bg-[var(--surface-container-high)] text-[var(--text-secondary)] grid place-items-center">
          <Pin className="w-4 h-4" />
        </span>
        <p className="text-[13px] font-medium text-[var(--text-secondary)]">
          No focus task pinned. Tap the pin icon on any Top 3 task to keep one quiet anchor here.
        </p>
      </section>
    );
  }

  return (
    <>
      <motion.section
        aria-label="Pinned focus task"
        layout
        transition={slowSpatial}
        className="rounded-[24px] bg-[var(--surface-container-high)] p-4"
      >
        <div className="flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="min-h-[44px] min-w-0 flex-1 flex items-center gap-3 text-left cursor-pointer rounded-[16px]"
          >
            <span className="shrink-0 w-9 h-9 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] grid place-items-center">
              <Pin className="w-4 h-4" />
            </span>

            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full ${
                    timerRunning
                      ? "bg-[var(--status-sage)]"
                      : "bg-[var(--status-amber)]"
                  }`}
                />
                <span
                  className="tabular-nums inline-flex items-center gap-1.5"
                  aria-label={`${timerRunning ? "Working" : "Paused"} ${formattedTime}`}
                >
                  <span>{timerRunning ? "WORKING" : "PAUSED"}</span>
                  <span aria-hidden="true">·</span>
                  <span className="normal-case tracking-normal font-semibold text-[var(--text-primary)] inline-flex items-center gap-1">
                    <NumberFlow value={minutes} suffix="m" />
                    <NumberFlow
                      value={seconds}
                      format={{ minimumIntegerDigits: 2 }}
                      suffix="s"
                    />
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
            onClick={() => {
              void hapticSelection();
              onToggleTimer(!timerRunning, elapsedSeconds);
            }}
            aria-label={timerRunning ? "Pause focus timer" : "Resume focus timer"}
            whileTap={{ scale: 0.94 }}
            transition={fastSpatial}
            className="shrink-0 w-11 h-11 rounded-full bg-[var(--surface-container-low)] text-[var(--text-primary)] grid place-items-center cursor-pointer"
          >
            {timerRunning ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4" />
            )}
          </motion.button>
        </div>

        {/* 1-tap actions: Complete, Unpin, Pop-out Pill */}
        <div className="mt-3 pt-3 border-t border-[var(--border-subtle)] flex items-center gap-2">
          <motion.button
            type="button"
            onClick={() => {
              void hapticCheckOff();
              void clearNativeOngoingTask();
              closePip();
              setInAppPillOpen(false);
              onComplete(task.id);
            }}
            whileTap={{ scale: 0.95 }}
            transition={fastSpatial}
            className="min-h-[44px] flex-1 px-3 rounded-full bg-[var(--status-sage-soft)] text-[var(--status-sage-text)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5 shrink-0" />
            <span>Complete</span>
          </motion.button>

          <motion.button
            type="button"
            onClick={() => {
              void hapticSelection();
              void clearNativeOngoingTask();
              closePip();
              setInAppPillOpen(false);
              onUnpin();
            }}
            whileTap={{ scale: 0.95 }}
            transition={fastSpatial}
            aria-label="Unpin focus task"
            className="min-h-[44px] px-3 rounded-full bg-[var(--surface-container-low)] text-[var(--text-secondary)] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <PinOff className="w-3.5 h-3.5 shrink-0" />
            <span>Unpin</span>
          </motion.button>

          <motion.button
            type="button"
            onClick={handleTogglePiP}
            whileTap={{ scale: 0.95 }}
            transition={fastSpatial}
            aria-label={
              pipOpen || inAppPillOpen
                ? "Close floating focus pill"
                : "Pop out floating focus pill"
            }
            aria-pressed={pipOpen || inAppPillOpen}
            className="min-h-[44px] min-w-[44px] w-11 h-11 shrink-0 rounded-full bg-[var(--surface-container-low)] text-[var(--text-primary)] grid place-items-center cursor-pointer"
          >
            <PictureInPicture2 className="w-4 h-4" />
          </motion.button>
        </div>

        {expanded && (task.context || task.microStart) && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={slowSpatial}
            className="mt-2.5 pt-2.5 border-t border-[var(--border-subtle)] text-[13px] text-[var(--text-secondary)] space-y-1"
          >
            {task.microStart && (
              <p className="font-semibold text-[var(--accent-terracotta-text)]">
                2-min start: {task.microStart}
              </p>
            )}
            {task.context && <p>{task.context}</p>}
          </motion.div>
        )}
      </motion.section>

      {/* Graceful in-app floating pill fallback when Document PiP is unavailable */}
      <AnimatePresence>
        {inAppPillOpen && (
          <motion.div
            role="status"
            aria-label="Floating focus pill"
            initial={{ opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -16, scale: 0.96 }}
            transition={fastSpatial}
            className="fixed top-4 right-4 z-40 max-w-[300px] rounded-full bg-[var(--surface-container-high)] shadow-[var(--shadow-dock)] pl-3.5 pr-1.5 py-1.5 flex items-center gap-2.5"
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                timerRunning
                  ? "bg-[var(--status-sage)]"
                  : "bg-[var(--status-amber)]"
              }`}
              aria-hidden="true"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12px] font-semibold text-[var(--text-primary)]">
                {task.title}
              </span>
              <span className="block text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums">
                {formattedTime}
              </span>
            </span>
            <button
              type="button"
              onClick={() => onToggleTimer(!timerRunning, elapsedSeconds)}
              aria-label={timerRunning ? "Pause floating timer" : "Resume floating timer"}
              className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[var(--surface-container-low)] text-[var(--text-primary)] grid place-items-center cursor-pointer"
            >
              {timerRunning ? (
                <Pause className="w-3.5 h-3.5" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setInAppPillOpen(false)}
              aria-label="Close floating focus pill"
              className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[var(--surface-container-low)] text-[var(--text-secondary)] grid place-items-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
