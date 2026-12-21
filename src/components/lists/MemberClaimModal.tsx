import { useEffect, useState, type FormEvent } from "react";
import { Check, Lock, UserRound } from "lucide-react";
import { motion } from "motion/react";
import { fastSpatial } from "../../lib/motion";
import type { AvatarColorToken, LocalMemberProfile } from "../../lib/hlc";
import { ExpressiveButton } from "../ui/ExpressiveButton";
import { FloatingTray } from "../ui/FloatingTray";

export interface AvatarSwatch {
  token: AvatarColorToken;
  label: string;
  bgClass: string;
  softBgClass: string;
  textClass: string;
}

/**
 * Semantic avatar swatches strictly mapped to `src/styles/tokens.css`.
 * Zero ad-hoc hex colors.
 */
export const AVATAR_SWATCHES: readonly AvatarSwatch[] = [
  {
    token: "terracotta",
    label: "Terracotta",
    bgClass: "bg-[var(--accent-terracotta)]",
    softBgClass: "bg-[var(--accent-terracotta-soft)]",
    textClass: "text-[var(--accent-terracotta-text)]",
  },
  {
    token: "sage",
    label: "Sage",
    bgClass: "bg-[var(--status-sage)]",
    softBgClass: "bg-[var(--status-sage-soft)]",
    textClass: "text-[var(--status-sage)]",
  },
  {
    token: "amber",
    label: "Amber",
    bgClass: "bg-[var(--status-amber)]",
    softBgClass: "bg-[var(--status-amber-soft)]",
    textClass: "text-[var(--status-amber-text)]",
  },
  {
    token: "clay",
    label: "Clay",
    bgClass: "bg-[var(--status-clay)]",
    softBgClass: "bg-[var(--status-clay-soft)]",
    textClass: "text-[var(--status-clay)]",
  },
  {
    token: "espresso",
    label: "Espresso",
    bgClass: "bg-[var(--text-primary)]",
    softBgClass: "bg-[var(--surface-container)]",
    textClass: "text-[var(--text-primary)]",
  },
];

export function getAvatarSwatch(token: AvatarColorToken): AvatarSwatch {
  return (
    AVATAR_SWATCHES.find((s) => s.token === token) ?? AVATAR_SWATCHES[0]
  );
}

export interface MemberClaimModalProps {
  open: boolean;
  mode: "profile" | "pin";
  initialProfile: LocalMemberProfile | null;
  pinError?: string;
  pinRetryAfterMs?: number;
  pinFailedAttempts?: number;
  isPinLocked?: boolean;
  onClose: () => void;
  onSaveProfile: (profile: {
    displayName: string;
    avatarColorToken: AvatarColorToken;
  }) => void;
  onSubmitPin?: (pin: string) => void;
}

export function MemberClaimModal({
  open,
  mode,
  initialProfile,
  pinError,
  pinRetryAfterMs,
  pinFailedAttempts,
  isPinLocked = false,
  onClose,
  onSaveProfile,
  onSubmitPin,
}: MemberClaimModalProps) {
  const [displayName, setDisplayName] = useState(
    initialProfile?.displayName ?? "",
  );
  const [avatarColor, setAvatarColor] = useState<AvatarColorToken>(
    initialProfile?.avatarColorToken ?? "terracotta",
  );
  const [pinInput, setPinInput] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDisplayName(initialProfile?.displayName ?? "");
    setAvatarColor(initialProfile?.avatarColorToken ?? "terracotta");
    setPinInput("");
    setLocalError(null);
  }, [open, initialProfile, mode]);

  const handleProfileSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = displayName.trim();
    if (!cleaned) {
      setLocalError("Pick a short nickname so your household knows who added or claimed items.");
      return;
    }
    setLocalError(null);
    onSaveProfile({
      displayName: cleaned.slice(0, 24),
      avatarColorToken: avatarColor,
    });
    onClose();
  };

  const handlePinSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (isPinLocked) return;
    if (!/^\d{4}$/.test(pinInput)) {
      setLocalError("Enter the 4-digit room PIN.");
      return;
    }
    setLocalError(null);
    onSubmitPin?.(pinInput);
  };

  const retrySeconds =
    pinRetryAfterMs && pinRetryAfterMs > 0
      ? Math.ceil(pinRetryAfterMs / 1000)
      : null;

  if (mode === "pin") {
    return (
      <FloatingTray
        open={open}
        onClose={onClose}
        title="Room PIN Required"
        subtitle="Verified strictly by the server before any encrypted items are released."
      >
        <form onSubmit={handlePinSubmit} className="space-y-4">
          <div className="rounded-[20px] bg-[var(--status-amber-soft)] border border-[var(--status-amber-border)] p-3.5 flex items-start gap-3">
            <Lock
              className="w-5 h-5 shrink-0 text-[var(--status-amber)] mt-0.5"
              aria-hidden="true"
            />
            <div className="text-[13px] leading-[1.45] text-[var(--status-amber-text)]">
              <p className="font-semibold">
                {isPinLocked
                  ? "Room temporarily locked after 5 failed tries"
                  : "Enter the 4-digit PIN to unlock this household room"}
              </p>
              {retrySeconds !== null && (
                <p className="mt-0.5 tabular-nums">
                  Try again in {retrySeconds}s.
                </p>
              )}
              {typeof pinFailedAttempts === "number" &&
                pinFailedAttempts > 0 &&
                !isPinLocked && (
                  <p className="mt-0.5 tabular-nums">
                    Attempt {pinFailedAttempts} of 5 before cooldown.
                  </p>
                )}
            </div>
          </div>

          <div>
            <label
              htmlFor="mindtray-room-pin-input"
              className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
            >
              4-digit PIN
            </label>
            <input
              id="mindtray-room-pin-input"
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoComplete="one-time-code"
              value={pinInput}
              disabled={isPinLocked}
              onChange={(event) => {
                const digits = event.target.value.replace(/\D/g, "").slice(0, 4);
                setPinInput(digits);
                if (localError) setLocalError(null);
              }}
              placeholder="••••"
              className="mt-1.5 w-full min-h-[48px] rounded-[18px] bg-[var(--surface-card)] border border-[var(--border-subtle)] px-4 text-center text-[22px] font-bold tracking-[0.45em] text-[var(--text-primary)] tabular-nums placeholder:text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2 disabled:opacity-50"
            />
          </div>

          {(localError || pinError) && (
            <p
              role="alert"
              className="rounded-[16px] bg-[var(--status-clay-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-primary)]"
            >
              {localError ?? pinError}
            </p>
          )}

          <div className="flex items-center gap-2">
            <ExpressiveButton
              type="submit"
              variant="primary"
              disabled={isPinLocked || pinInput.length !== 4}
              className="flex-1"
            >
              <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Unlock Room</span>
            </ExpressiveButton>
            <ExpressiveButton variant="ghost" onClick={onClose}>
              Cancel
            </ExpressiveButton>
          </div>
        </form>
      </FloatingTray>
    );
  }

  const activeSwatch = getAvatarSwatch(avatarColor);
  const initialLetter = (displayName.trim()[0] ?? "Y").toUpperCase();

  return (
    <FloatingTray
      open={open}
      onClose={onClose}
      title="Who's on this phone?"
      subtitle="Zero login — your nickname and color stay on this device and label your claims."
    >
      <form onSubmit={handleProfileSubmit} className="space-y-4">
        <div className="flex items-center gap-3.5 rounded-[20px] bg-[var(--surface-container-low)] p-3.5">
          <span
            aria-hidden="true"
            className={`w-12 h-12 rounded-full ${activeSwatch.bgClass} text-[var(--accent-on-primary)] grid place-items-center text-[18px] font-bold shrink-0`}
          >
            {displayName.trim() ? (
              initialLetter
            ) : (
              <UserRound className="w-5 h-5" />
            )}
          </span>
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
              {displayName.trim() || "Household Member"}
            </p>
            <p className="text-[12px] font-medium text-[var(--text-secondary)]">
              Shown as “Added by {displayName.trim() || "You"}”
            </p>
          </div>
        </div>

        <div>
          <label
            htmlFor="mindtray-member-nickname"
            className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
          >
            Nickname
          </label>
          <input
            id="mindtray-member-nickname"
            type="text"
            maxLength={24}
            value={displayName}
            onChange={(event) => {
              setDisplayName(event.target.value);
              if (localError) setLocalError(null);
            }}
            placeholder="e.g. Rohan, Priya, Amma"
            className="mt-1.5 w-full min-h-[48px] rounded-[18px] bg-[var(--surface-card)] border border-[var(--border-subtle)] px-4 text-[15px] font-medium text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
          />
        </div>

        <div>
          <span className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
            Color Avatar
          </span>
          <div
            role="radiogroup"
            aria-label="Avatar color"
            className="mt-2 flex flex-wrap items-center gap-2.5"
          >
            {AVATAR_SWATCHES.map((swatch) => {
              const selected = avatarColor === swatch.token;
              return (
                <motion.button
                  key={swatch.token}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={swatch.label}
                  onClick={() => setAvatarColor(swatch.token)}
                  whileTap={{ scale: 0.92 }}
                  transition={fastSpatial}
                  className={`w-11 h-11 rounded-full ${swatch.bgClass} text-[var(--accent-on-primary)] grid place-items-center cursor-pointer transition-shadow ${
                    selected
                      ? "ring-2 ring-offset-2 ring-[var(--text-primary)] ring-offset-[var(--surface-container-high)]"
                      : "opacity-85 hover:opacity-100"
                  }`}
                >
                  {selected && <Check className="w-5 h-5" aria-hidden="true" />}
                </motion.button>
              );
            })}
          </div>
        </div>

        {localError && (
          <p
            role="alert"
            className="rounded-[16px] bg-[var(--status-clay-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--text-primary)]"
          >
            {localError}
          </p>
        )}

        <div className="flex items-center gap-2">
          <ExpressiveButton type="submit" variant="primary" className="flex-1">
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Save Nickname</span>
          </ExpressiveButton>
          <ExpressiveButton variant="ghost" onClick={onClose}>
            Cancel
          </ExpressiveButton>
        </div>
      </form>
    </FloatingTray>
  );
}
