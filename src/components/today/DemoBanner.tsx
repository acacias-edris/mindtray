import { useState } from "react";
import { Clock, Mic, RotateCcw, Sparkles, X } from "lucide-react";
import { motion } from "motion/react";
import { defaultSpatial, fastEffects, fastSpatial } from "../../lib/motion";

export interface DemoBannerProps {
  demoModeActive: boolean;
  onStartDemo: () => void;
  onExitDemo: () => void;
  onRunVoiceUtterance?: () => void;
  onDismiss?: () => void;
  dismissed?: boolean;
  isBusy?: boolean;
  className?: string;
}

const FOCUS_RING_CLASS =
  "focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2";

export function DemoBanner({
  demoModeActive,
  onStartDemo,
  onExitDemo,
  onRunVoiceUtterance,
  onDismiss,
  dismissed,
  isBusy = false,
  className = "",
}: DemoBannerProps) {
  const [internalDismissed, setInternalDismissed] = useState(false);
  const isDismissed = !demoModeActive && (dismissed ?? internalDismissed);

  const handleDismiss = () => {
    if (dismissed === undefined) {
      setInternalDismissed(true);
    }
    onDismiss?.();
  };

  if (isDismissed) {
    return null;
  }

  if (demoModeActive) {
    return (
      <motion.section
        key="demo-banner-active"
        aria-label="Active demo mode"
        initial={{ opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={defaultSpatial}
        className={`rounded-[24px] bg-[var(--surface-container-low)] px-4 py-3 flex flex-col gap-2.5 ${className}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="shrink-0 w-9 h-9 rounded-full bg-[var(--status-amber-soft)] text-[var(--status-amber-text)] grid place-items-center"
          >
            <Clock className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-[var(--text-primary)] leading-[1.35] tabular-nums">
              Demo Clock: 1:45 AM · Monday Night
            </p>
            <p className="text-[12px] text-[var(--status-amber-text)] font-medium leading-[1.35]">
              Sample data active — exit anytime to return to a blank vault.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            type="button"
            disabled={isBusy || !onRunVoiceUtterance}
            onClick={onRunVoiceUtterance}
            whileTap={
              isBusy || !onRunVoiceUtterance ? undefined : { scale: 0.96 }
            }
            transition={fastSpatial}
            className={`min-h-[44px] px-4 rounded-full bg-[var(--surface-container)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[13px] font-semibold tracking-[-0.01em] inline-flex items-center justify-center gap-1.5 cursor-pointer select-none disabled:opacity-60 disabled:cursor-not-allowed ${FOCUS_RING_CLASS}`}
          >
            <Mic className="w-4 h-4 shrink-0" />
            <span>Run 1:45 AM Voice Utterance</span>
          </motion.button>

          <motion.button
            type="button"
            disabled={isBusy}
            onClick={onExitDemo}
            whileTap={isBusy ? undefined : { scale: 0.96 }}
            transition={fastSpatial}
            className={`min-h-[44px] px-4 rounded-full bg-[var(--surface-card)] text-[var(--text-primary)] hover:bg-[var(--surface-container)] text-[13px] font-semibold tracking-[-0.01em] inline-flex items-center justify-center gap-1.5 cursor-pointer select-none disabled:opacity-60 disabled:cursor-not-allowed ${FOCUS_RING_CLASS}`}
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0 text-[var(--text-secondary)]" />
            <span>Exit & Reset</span>
          </motion.button>
        </div>
      </motion.section>
    );
  }

  return (
    <motion.section
      key="demo-banner-invite"
      aria-label="Try 1:45 AM demo"
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={defaultSpatial}
      className={`rounded-[24px] bg-[var(--surface-container-low)] px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${className}`}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <span
          aria-hidden="true"
          className="shrink-0 w-9 h-9 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] grid place-items-center"
        >
          <Sparkles className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-[var(--text-primary)] leading-[1.35]">
            60-second 1:45 AM walkthrough
          </p>
          <p className="mt-0.5 text-[12px] text-[var(--status-amber-text)] leading-[1.4]">
            Preview Night Owl mode, linked stash, and Hinglish voice routing.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 shrink-0">
        <motion.button
          type="button"
          disabled={isBusy}
          onClick={onStartDemo}
          whileTap={isBusy ? undefined : { scale: 0.96 }}
          transition={fastSpatial}
          className={`min-h-[44px] px-4 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] text-[13px] font-semibold tracking-[-0.01em] inline-flex items-center justify-center gap-1.5 cursor-pointer select-none disabled:opacity-60 disabled:cursor-not-allowed ${FOCUS_RING_CLASS}`}
        >
          <span>Try 1:45 AM Demo</span>
        </motion.button>

        <motion.button
          type="button"
          aria-label="Dismiss demo banner"
          onClick={handleDismiss}
          whileTap={{ scale: 0.94 }}
          transition={fastEffects}
          className={`shrink-0 min-w-[44px] min-h-[44px] w-11 h-11 rounded-full text-[var(--text-secondary)] hover:bg-[var(--surface-container)] hover:text-[var(--text-primary)] transition-colors grid place-items-center cursor-pointer ${FOCUS_RING_CLASS}`}
        >
          <X className="w-4 h-4" />
        </motion.button>
      </div>
    </motion.section>
  );
}

export default DemoBanner;
