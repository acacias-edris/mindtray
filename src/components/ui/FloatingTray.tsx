import { useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { defaultEffects, defaultSpatial, fastSpatial } from "../../lib/motion";

interface FloatingTrayProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
}

export function FloatingTray({
  open,
  onClose,
  title,
  subtitle,
  children,
}: FloatingTrayProps) {
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center px-4"
          style={{
            paddingBottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
          }}
        >
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={defaultEffects}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-[var(--scrim-tray)]"
          />

          <motion.section
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, y: 28, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.97 }}
            transition={defaultSpatial}
            className="relative z-50 w-full max-w-[460px] max-h-[calc(100dvh-48px)] flex flex-col overflow-hidden rounded-[28px] bg-[var(--surface-container-high)] shadow-[var(--shadow-dock)]"
          >
            {/* Fixed sheet handle & header */}
            <div className="shrink-0 px-5 pt-4 pb-3 border-b border-[var(--border-subtle)]">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-subtle)]" />

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[var(--text-primary)]">
                    {title}
                  </h2>
                  {subtitle && (
                    <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                      {subtitle}
                    </p>
                  )}
                </div>

                <motion.button
                  type="button"
                  aria-label={`Close ${title}`}
                  onClick={onClose}
                  whileTap={{ scale: 0.92 }}
                  transition={fastSpatial}
                  className="self-start shrink-0 w-11 h-11 rounded-full bg-[var(--surface-container-low)] text-[var(--text-secondary)] grid place-items-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </motion.button>
              </div>
            </div>

            {/* Inner scroll area so rounded corners never clip native scrollbars */}
            <div className="relative flex-1 min-h-0 flex flex-col">
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 py-4">
                {children}
              </div>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-[linear-gradient(to_top,var(--surface-container-high),transparent)]"
              />
            </div>
          </motion.section>
        </div>
      )}
    </AnimatePresence>
  );
}
