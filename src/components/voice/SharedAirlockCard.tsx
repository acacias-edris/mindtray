import { useState, type ReactNode } from "react";
import { Check, ShieldAlert, X } from "lucide-react";
import { motion } from "motion/react";
import { hapticAirlockConfirm, hapticSelection } from "../../lib/haptics";
import { defaultSpatial, fastSpatial } from "../../lib/motion";
import type { ParsedVoiceAction } from "../../lib/voiceParser";
import type { AirlockStatus } from "../../types/voice";

export interface SharedAirlockCardProps {
  action: ParsedVoiceAction;
  status?: AirlockStatus;
  dispatchStatus?: "synced" | "queued" | "error";
  dispatchedRoomName?: string;
  onConfirm?: (action: ParsedVoiceAction) => void;
  onDismiss?: (action: ParsedVoiceAction) => void;
  footerSlot?: ReactNode;
  className?: string;
}

export function SharedAirlockCard({
  action,
  status: controlledStatus,
  dispatchStatus,
  dispatchedRoomName,
  onConfirm,
  onDismiss,
  footerSlot,
  className = "",
}: SharedAirlockCardProps) {
  const [internalStatus, setInternalStatus] =
    useState<AirlockStatus>("PENDING_CONFIRM");

  const status = controlledStatus ?? internalStatus;
  const isPending = status === "PENDING_CONFIRM";
  const isApproved = status === "APPROVED";
  const isDismissed = status === "DISMISSED";

  const roomLabel = action.room ?? action.roomHint ?? "Home Groceries";
  const itemLabel = action.item ?? action.title;

  const handleConfirm = () => {
    if (!isPending) return;
    void hapticAirlockConfirm();
    if (controlledStatus === undefined) {
      setInternalStatus("APPROVED");
    }
    onConfirm?.(action);
  };

  const handleDismiss = () => {
    if (!isPending) return;
    void hapticSelection();
    if (controlledStatus === undefined) {
      setInternalStatus("DISMISSED");
    }
    onDismiss?.(action);
  };

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={defaultSpatial}
      aria-label={`Shared Airlock for ${itemLabel}`}
      data-airlock-status={status}
      className={`rounded-[20px] p-4 border transition-colors ${
        isApproved
          ? "bg-[var(--status-sage-soft)] border-[var(--border-subtle)]"
          : isDismissed
            ? "bg-[var(--surface-container-low)] border-[var(--border-subtle)] opacity-75"
            : "bg-[var(--status-amber-soft)] border-[var(--status-amber-border)]"
      } ${className}`}
    >
      {/* Header badge */}
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 text-[12px] font-bold tracking-[0.02em] ${
            isApproved
              ? "text-[var(--status-sage)]"
              : isDismissed
                ? "text-[var(--text-secondary)]"
                : "text-[var(--status-amber-text)]"
          }`}
        >
          {isApproved ? (
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldAlert
              className={`w-4 h-4 shrink-0 ${
                isDismissed
                  ? "text-[var(--text-secondary)]"
                  : "text-[var(--status-amber)]"
              }`}
              aria-hidden="true"
            />
          )}
          <span>
            {isApproved
              ? "Posted to Household List"
              : isDismissed
                ? "Dismissed — not shared"
                : "Shared Airlock · Held before posting"}
          </span>
        </span>

        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            isApproved
              ? "bg-[var(--surface-card)] text-[var(--status-sage)]"
              : isDismissed
                ? "bg-[var(--surface-container)] text-[var(--text-secondary)]"
                : "bg-[var(--surface-card)] text-[var(--status-amber-text)] border border-[var(--status-amber-border)]"
          }`}
        >
          {status === "PENDING_CONFIRM"
            ? "PENDING_CONFIRM"
            : status === "APPROVED"
              ? "APPROVED"
              : "DISMISSED"}
        </span>
      </div>

      {/* Item, Quantity, Room summary */}
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1.5">
        <div className="flex flex-wrap items-baseline gap-2 min-w-0">
          {action.quantity && (
            <span className="inline-flex items-center rounded-full bg-[var(--surface-card)] px-2.5 py-0.5 text-[13px] font-bold text-[var(--status-amber-text)] border border-[var(--status-amber-border)] tabular-nums">
              {action.quantity}
            </span>
          )}
          <p className="text-[16px] font-semibold leading-[1.35] text-[var(--text-primary)]">
            {itemLabel}
          </p>
        </div>

        <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
          → {roomLabel}
        </span>
      </div>

      {isPending && (
        <p className="mt-1.5 text-[12px] leading-[1.4] text-[var(--status-amber-text)]">
          Voice never auto-publishes to shared rooms. Confirm to share with your household.
        </p>
      )}

      {isApproved && dispatchStatus && (
        <p
          role="status"
          className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
            dispatchStatus === "synced"
              ? "bg-[var(--surface-card)] text-[var(--status-sage)]"
              : dispatchStatus === "error"
                ? "bg-[var(--status-clay-soft)] text-[var(--text-primary)]"
                : "bg-[var(--status-amber-soft)] text-[var(--status-amber-text)] border border-[var(--status-amber-border)]"
          }`}
        >
          {dispatchStatus === "synced"
            ? `Encrypted & sent${dispatchedRoomName ? ` to ${dispatchedRoomName}` : ""}`
            : dispatchStatus === "error"
              ? "Saved locally — could not encrypt for room"
              : `Encrypted & queued offline${dispatchedRoomName ? ` for ${dispatchedRoomName}` : ""}`}
        </p>
      )}

      {/* Explicit confirm / dismiss actions */}
      {isPending && (
        <div className="mt-3.5 flex flex-wrap items-center gap-2">
          <motion.button
            type="button"
            onClick={handleConfirm}
            whileTap={{ scale: 0.96 }}
            transition={fastSpatial}
            className="min-h-[44px] flex-1 min-w-[180px] px-4 py-2 rounded-full bg-[var(--status-amber)] text-[var(--accent-on-primary)] text-[13px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer select-none"
          >
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Post to Household List</span>
          </motion.button>

          <motion.button
            type="button"
            onClick={handleDismiss}
            whileTap={{ scale: 0.96 }}
            transition={fastSpatial}
            className="min-h-[44px] px-4 py-2 rounded-full bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--status-amber-border)] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer select-none"
          >
            <X className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Dismiss</span>
          </motion.button>
        </div>
      )}

      {footerSlot && <div className="mt-3 pt-2.5 border-t border-[var(--border-subtle)]">{footerSlot}</div>}
    </motion.article>
  );
}
