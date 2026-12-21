import type { ReactNode } from "react";
import { motion } from "motion/react";
import { fastSpatial } from "../../lib/motion";

export type ExpressiveButtonVariant = "primary" | "tonal" | "surface" | "ghost";
export type ExpressiveButtonSize = "sm" | "md";

interface ExpressiveButtonProps {
  children: ReactNode;
  onClick?: () => void;
  variant?: ExpressiveButtonVariant;
  size?: ExpressiveButtonSize;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  ariaPressed?: boolean;
}

const VARIANT_CLASSES: Record<ExpressiveButtonVariant, string> = {
  primary:
    "bg-[var(--accent-terracotta)] text-[var(--accent-on-primary)] shadow-[var(--shadow-card)] disabled:bg-[var(--surface-container)] disabled:text-[var(--text-secondary)] disabled:shadow-none disabled:opacity-100",
  tonal:
    "bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] disabled:bg-[var(--surface-container)] disabled:text-[var(--text-secondary)] disabled:opacity-100",
  surface:
    "bg-[var(--surface-container)] text-[var(--text-primary)] border border-[var(--border-subtle)]",
  ghost:
    "bg-transparent text-[var(--text-secondary)] hover:bg-[var(--surface-container-low)] hover:text-[var(--text-primary)]",
};

const SIZE_CLASSES: Record<ExpressiveButtonSize, string> = {
  sm: "min-h-[44px] px-4 py-2 text-[13px]",
  md: "min-h-[48px] px-5 py-2.5 text-[14px]",
};

export function ExpressiveButton({
  children,
  onClick,
  variant = "primary",
  size = "md",
  type = "button",
  disabled = false,
  className = "",
  ariaLabel,
  ariaPressed,
}: ExpressiveButtonProps) {
  return (
    <motion.button
      type={type}
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-pressed={ariaPressed}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={fastSpatial}
      className={`inline-flex items-center justify-center gap-2 rounded-full font-semibold tracking-[-0.01em] transition-colors cursor-pointer select-none disabled:opacity-50 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
    >
      {children}
    </motion.button>
  );
}
