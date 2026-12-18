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
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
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
            className="fixed inset-0 bg-[var(--scrim-tray)]"
          />

          <motion.section
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={{ opacity: 0, y: 28, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.97 }}
            transition={defaultSpatial}
            className="relative z-10 w-full max-w-[460px] rounded-[28px] bg-[var(--surface-container-high)] border border-[var(--border-subtle)] shadow-[var(--shadow-dock)] p-5"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--border-subtle)]" />

            <div className="flex items-start justify-between gap-3">
              <div>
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
                className="w-11 h-11 rounded-full bg-[var(--surface-container-low)] text-[var(--text-secondary)] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </motion.button>
            </div>

            <div className="mt-4">{children}</div>
          </motion.section>
        </div>
      )}
    </AnimatePresence>
  );
}
