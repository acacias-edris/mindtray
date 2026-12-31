import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import type { CalendarEvent } from "../types/domain";

export type TaskNotificationActionType = "done" | "snooze_15m" | "dismissed";

export interface TaskNotificationActionEvent {
  action: TaskNotificationActionType;
  taskId: string;
  snoozeMinutes?: number;
  timestamp: number;
}

export interface PinOngoingTaskInput {
  taskId: string;
  title: string;
  subtitle?: string;
}

export interface GetUpcomingEventsResult {
  events: CalendarEvent[];
  available: boolean;
  reason?: string;
}

export interface PinOngoingTaskResult {
  pinned: boolean;
  available: boolean;
  taskId?: string;
  notificationId?: number;
  reason?: string;
}

export interface ClearOngoingTaskResult {
  cleared: boolean;
  available: boolean;
}

export interface MindTrayNativePlugin {
  getUpcomingEvents(options?: { days?: number }): Promise<{
    events: CalendarEvent[];
  }>;
  pinOngoingTask(options: PinOngoingTaskInput): Promise<{
    pinned: boolean;
    taskId: string;
    notificationId: number;
  }>;
  clearOngoingTask(): Promise<{
    cleared: boolean;
  }>;
  addListener(
    eventName: "taskNotificationAction",
    listenerFunc: (event: TaskNotificationActionEvent) => void,
  ): Promise<PluginListenerHandle>;
}

const MindTrayNative = registerPlugin<MindTrayNativePlugin>("MindTrayNative");

/**
 * True only when running inside the Capacitor Android native shell.
 */
export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

/**
 * Reads upcoming phone calendar instances via Android CalendarContract (read-only).
 * Returns a safe empty result on Web PWA and non-Android platforms.
 */
export async function getNativeUpcomingEvents(
  days = 14,
): Promise<GetUpcomingEventsResult> {
  if (!isNativeAndroid()) {
    return { events: [], available: false, reason: "web" };
  }

  try {
    const clampedDays = Math.max(1, Math.min(90, Math.round(days)));
    const result = await MindTrayNative.getUpcomingEvents({ days: clampedDays });
    const rawEvents = Array.isArray(result?.events) ? result.events : [];
    const normalized: CalendarEvent[] = rawEvents
      .filter(
        (ev): ev is CalendarEvent =>
          Boolean(ev) &&
          typeof ev.id === "string" &&
          typeof ev.title === "string" &&
          typeof ev.startAt === "number" &&
          Number.isFinite(ev.startAt),
      )
      .map((ev) => ({
        ...ev,
        source: "native",
        checklist: Array.isArray(ev.checklist) ? ev.checklist : [],
      }));

    return { events: normalized, available: true };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not read phone calendars.";
    return { events: [], available: true, reason: message };
  }
}

/**
 * Mirrors the pinned SingleTaskAnchor into an Android ongoing notification
 * with "Done" and "Snooze 15m" actions. Safe no-op on Web PWA.
 */
export async function pinNativeOngoingTask(
  input: PinOngoingTaskInput,
): Promise<PinOngoingTaskResult> {
  if (!isNativeAndroid()) {
    return { pinned: false, available: false, reason: "web" };
  }

  try {
    const result = await MindTrayNative.pinOngoingTask({
      taskId: input.taskId,
      title: input.title,
      subtitle: input.subtitle,
    });
    return {
      pinned: Boolean(result?.pinned),
      available: true,
      taskId: result?.taskId ?? input.taskId,
      notificationId: result?.notificationId,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Could not pin focus notification.";
    return { pinned: false, available: true, reason: message };
  }
}

/**
 * Clears the Android ongoing focus notification. Safe no-op on Web PWA.
 */
export async function clearNativeOngoingTask(): Promise<ClearOngoingTaskResult> {
  if (!isNativeAndroid()) {
    return { cleared: false, available: false };
  }

  try {
    const result = await MindTrayNative.clearOngoingTask();
    return { cleared: Boolean(result?.cleared), available: true };
  } catch {
    return { cleared: false, available: true };
  }
}

/**
 * Subscribes to "Done", "Snooze 15m", and Android 14+ swipe-dismiss actions
 * emitted from the ongoing focus notification. Returns a no-op handle on web.
 */
export async function addTaskNotificationActionListener(
  listener: (event: TaskNotificationActionEvent) => void,
): Promise<PluginListenerHandle> {
  if (!isNativeAndroid()) {
    return {
      remove: async () => undefined,
    };
  }

  try {
    return await MindTrayNative.addListener("taskNotificationAction", listener);
  } catch {
    return {
      remove: async () => undefined,
    };
  }
}
