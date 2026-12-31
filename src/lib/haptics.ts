import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";

const DOUBLE_PULSE_DELAY_MS = 75;

function tryWebVibrate(pattern: number | number[]): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore vibration blocks when browser gesture policies disallow it.
  }
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Light tactile tick for task check-offs and Reverse Tracker "Just Did It".
 */
export async function hapticLight(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Haptics.impact({ style: ImpactStyle.Light });
    } catch {
      // Gracefully ignore missing vibrator hardware or native bridge errors.
    }
    return;
  }
  tryWebVibrate(10);
}

/**
 * Alias for task check-off and Reverse Tracker confirmation ticks.
 */
export const hapticCheckOff = hapticLight;

/**
 * Double Medium pulse when deliberately crossing the amber Shared Airlock.
 */
export async function hapticAirlockConfirm(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Haptics.impact({ style: ImpactStyle.Medium });
      await waitMs(DOUBLE_PULSE_DELAY_MS);
      await Haptics.impact({ style: ImpactStyle.Medium });
    } catch {
      // Gracefully ignore missing vibrator hardware or native bridge errors.
    }
    return;
  }
  tryWebVibrate([18, 55, 18]);
}

/**
 * Subtle selection tick for swipe triage, undo, pin toggles, and tab switches.
 */
export async function hapticSelection(): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Haptics.selectionChanged();
    } catch {
      // Gracefully ignore missing vibrator hardware or native bridge errors.
    }
    return;
  }
  tryWebVibrate(6);
}
