import type { ReactNode } from "react";
import { motion } from "motion/react";
import { defaultSpatial, fastSpatial } from "../../lib/motion";

const OUTER_RADIUS = 24;
const INNER_RADIUS = 6;

interface GroupedCardListProps {
  children: ReactNode;
  className?: string;
  ariaLabel?: string;
}

export function GroupedCardList({
  children,
  className = "",
  ariaLabel,
}: GroupedCardListProps) {
  return (
    <div
      role="list"
      aria-label={ariaLabel}
      className={`flex flex-col gap-[3px] ${className}`}
    >
      {children}
    </div>
  );
}

interface GroupedCardProps {
  children: ReactNode;
  isFirst: boolean;
  isLast: boolean;
  completed?: boolean;
  className?: string;
  testId?: string;
}

export function GroupedCard({
  children,
  isFirst,
  isLast,
  completed = false,
  className = "",
  testId,
}: GroupedCardProps) {
  const topRadius = isFirst ? OUTER_RADIUS : INNER_RADIUS;
  const bottomRadius = isLast ? OUTER_RADIUS : INNER_RADIUS;

  return (
    <motion.div
      role="listitem"
      layout
      data-testid={testId}
      data-first={String(isFirst)}
      data-last={String(isLast)}
      data-top-radius={topRadius}
      data-bottom-radius={bottomRadius}
      data-completed={String(completed)}
      initial={{
        borderTopLeftRadius: topRadius,
        borderTopRightRadius: topRadius,
        borderBottomLeftRadius: bottomRadius,
        borderBottomRightRadius: bottomRadius,
      }}
      animate={{
        borderTopLeftRadius: topRadius,
        borderTopRightRadius: topRadius,
        borderBottomLeftRadius: bottomRadius,
        borderBottomRightRadius: bottomRadius,
      }}
      transition={defaultSpatial}
      className={`transition-colors ${
        completed
          ? "bg-[var(--surface-container-low)]"
          : "bg-[var(--surface-card)]"
      } ${className}`}
    >
      {children}
    </motion.div>
  );
}

interface GroupedTaskRowProps {
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  completed: boolean;
  isFirst: boolean;
  isLast: boolean;
  onToggle: () => void;
  badge?: ReactNode;
  action?: ReactNode;
}

export function GroupedTaskRow({
  title,
  subtitle,
  trailing,
  completed,
  isFirst,
  isLast,
  onToggle,
  badge,
  action,
}: GroupedTaskRowProps) {
  return (
    <GroupedCard
      isFirst={isFirst}
      isLast={isLast}
      completed={completed}
      className={action ? "flex items-center pr-2" : ""}
    >
      <motion.button
        type="button"
        role="checkbox"
        aria-checked={completed}
        onClick={onToggle}
        whileTap={{ scale: 0.985 }}
        transition={fastSpatial}
        className="min-w-0 flex-1 min-h-[56px] px-4 py-3.5 flex items-center gap-3.5 text-left cursor-pointer rounded-[inherit]"
      >
        <motion.span
          aria-hidden="true"
          animate={{
            backgroundColor: completed
              ? "var(--status-sage)"
              : "transparent",
            borderColor: completed
              ? "var(--status-sage)"
              : "var(--text-secondary)",
            scale: completed ? 1 : 0.96,
          }}
          transition={fastSpatial}
          className="shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center"
        >
          {completed && (
            <svg
              viewBox="0 0 16 16"
              className="w-3.5 h-3.5 text-[var(--accent-on-primary)]"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
            </svg>
          )}
        </motion.span>

        <span className="min-w-0 flex-1">
          <span
            className={`block text-[15px] sm:text-[16px] font-semibold leading-[1.35] transition-colors ${
              completed
                ? "line-through text-[var(--text-secondary)]"
                : "text-[var(--text-primary)]"
            }`}
          >
            {title}
          </span>
          {(subtitle || badge) && (
            <span className="mt-0.5 flex flex-wrap items-center gap-2 text-[12px] font-medium text-[var(--text-secondary)]">
              {subtitle && <span>{subtitle}</span>}
              {badge}
            </span>
          )}
        </span>

        {trailing && (
          <span className="shrink-0 text-[12px] font-semibold text-[var(--text-secondary)] tabular-nums">
            {trailing}
          </span>
        )}
      </motion.button>
      {action && <div className="shrink-0 flex items-center">{action}</div>}
    </GroupedCard>
  );
}
