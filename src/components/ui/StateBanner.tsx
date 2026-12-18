import { AlertCircle, Sparkles } from "lucide-react";
import { ExpressiveButton } from "./ExpressiveButton";

export type ViewStateMode = "default" | "loading" | "empty" | "error";

interface StateBannerProps {
  mode: Exclude<ViewStateMode, "default">;
  emptyTitle?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  errorTitle?: string;
  errorMessage?: string;
  onRetry?: () => void;
}

export function StateBanner({
  mode,
  emptyTitle = "Nothing queued for tonight — enjoy the quiet.",
  emptyActionLabel = "Load sample tonight",
  onEmptyAction,
  errorTitle = "Could not load your MindTray snapshot",
  errorMessage = "Your local tray is safe. Tap retry to refresh this view.",
  onRetry,
}: StateBannerProps) {
  if (mode === "loading") {
    return (
      <div
        role="status"
        aria-label="Loading MindTray"
        className="space-y-4"
      >
        <div className="rounded-[24px] bg-[var(--surface-container-low)] p-4 border border-[var(--border-subtle)] space-y-2.5">
          <div className="h-3.5 w-28 rounded-full tonal-skeleton" />
          <div className="h-5 w-3/4 rounded-full tonal-skeleton" />
        </div>

        <div className="flex flex-col gap-[3px]">
          <div className="h-16 rounded-t-[24px] rounded-b-[6px] tonal-skeleton" />
          <div className="h-16 rounded-[6px] tonal-skeleton" />
          <div className="h-16 rounded-t-[6px] rounded-b-[24px] tonal-skeleton" />
        </div>
      </div>
    );
  }

  if (mode === "empty") {
    return (
      <div
        role="status"
        className="rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-subtle)] p-6 text-center shadow-[var(--shadow-card)]"
      >
        <div className="mx-auto mb-3 w-11 h-11 rounded-full bg-[var(--status-sage-soft)] text-[var(--status-sage)] flex items-center justify-center">
          <Sparkles className="w-5 h-5" />
        </div>
        <p className="text-[15px] font-semibold text-[var(--text-primary)]">
          {emptyTitle}
        </p>
        {onEmptyAction && (
          <div className="mt-4">
            <ExpressiveButton
              variant="tonal"
              size="sm"
              onClick={onEmptyAction}
            >
              {emptyActionLabel}
            </ExpressiveButton>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      role="alert"
      className="rounded-[24px] bg-[var(--status-clay-soft)] border border-[var(--border-subtle)] p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex-shrink-0 text-[var(--status-clay)]">
          <AlertCircle className="w-5 h-5" />
        </span>
        <div>
          <p className="text-[14px] font-semibold text-[var(--text-primary)]">
            {errorTitle}
          </p>
          <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
            {errorMessage}
          </p>
        </div>
      </div>

      {onRetry && (
        <ExpressiveButton
          variant="surface"
          size="sm"
          onClick={onRetry}
          className="self-start sm:self-center flex-shrink-0"
        >
          Retry
        </ExpressiveButton>
      )}
    </div>
  );
}
