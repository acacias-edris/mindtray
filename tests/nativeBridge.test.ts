import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CalendarEvent } from "../src/types/domain";

const {
  mockIsNativePlatform,
  mockGetPlatform,
  mockGetUpcomingEvents,
  mockPinOngoingTask,
  mockClearOngoingTask,
  mockAddListener,
  mockImpact,
  mockSelectionChanged,
} = vi.hoisted(() => ({
  mockIsNativePlatform: vi.fn(() => false),
  mockGetPlatform: vi.fn(() => "web"),
  mockGetUpcomingEvents: vi.fn(),
  mockPinOngoingTask: vi.fn(),
  mockClearOngoingTask: vi.fn(),
  mockAddListener: vi.fn(),
  mockImpact: vi.fn(async (_options?: { style: string }) => undefined),
  mockSelectionChanged: vi.fn(async () => undefined),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => mockIsNativePlatform(),
    getPlatform: () => mockGetPlatform(),
  },
  registerPlugin: (name: string) => {
    if (name === "MindTrayNative") {
      return {
        getUpcomingEvents: mockGetUpcomingEvents,
        pinOngoingTask: mockPinOngoingTask,
        clearOngoingTask: mockClearOngoingTask,
        addListener: mockAddListener,
      };
    }
    return {};
  },
}));

vi.mock("@capacitor/haptics", () => ({
  ImpactStyle: {
    Heavy: "HEAVY",
    Medium: "MEDIUM",
    Light: "LIGHT",
  },
  Haptics: {
    impact: (options?: { style: string }) => mockImpact(options),
    selectionChanged: () => mockSelectionChanged(),
  },
}));

import { SharedAirlockCard } from "../src/components/voice/SharedAirlockCard";
import {
  hapticAirlockConfirm,
  hapticCheckOff,
  hapticLight,
  hapticSelection,
} from "../src/lib/haptics";
import {
  addTaskNotificationActionListener,
  clearNativeOngoingTask,
  getNativeUpcomingEvents,
  isNativeAndroid,
  pinNativeOngoingTask,
} from "../src/lib/nativeBridge";

describe("M6 Haptics — Native Capacitor vs Web PWA fallback", () => {
  const originalVibrate = navigator.vibrate;

  beforeEach(() => {
    vi.clearAllMocks();
    mockIsNativePlatform.mockReturnValue(false);
    mockGetPlatform.mockReturnValue("web");
  });

  afterEach(() => {
    cleanup();
    Object.defineProperty(navigator, "vibrate", {
      value: originalVibrate,
      configurable: true,
      writable: true,
    });
  });

  it("falls back to navigator.vibrate on web without invoking Capacitor Haptics", async () => {
    const vibrateSpy = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", {
      value: vibrateSpy,
      configurable: true,
      writable: true,
    });

    await hapticLight();
    await hapticAirlockConfirm();
    await hapticSelection();

    expect(mockImpact).not.toHaveBeenCalled();
    expect(mockSelectionChanged).not.toHaveBeenCalled();
    expect(vibrateSpy).toHaveBeenNthCalledWith(1, 10);
    expect(vibrateSpy).toHaveBeenNthCalledWith(2, [18, 55, 18]);
    expect(vibrateSpy).toHaveBeenNthCalledWith(3, 6);
  });

  it("silently no-ops on desktop web when navigator.vibrate is unavailable", async () => {
    Object.defineProperty(navigator, "vibrate", {
      value: undefined,
      configurable: true,
      writable: true,
    });

    await expect(hapticCheckOff()).resolves.toBeUndefined();
    await expect(hapticAirlockConfirm()).resolves.toBeUndefined();
    await expect(hapticSelection()).resolves.toBeUndefined();
    expect(mockImpact).not.toHaveBeenCalled();
  });

  it("triggers Capacitor Light, double Medium pulse, and selectionChanged on native", async () => {
    mockIsNativePlatform.mockReturnValue(true);
    mockGetPlatform.mockReturnValue("android");

    await hapticCheckOff();
    expect(mockImpact).toHaveBeenCalledTimes(1);
    expect(mockImpact).toHaveBeenLastCalledWith({ style: "LIGHT" });

    mockImpact.mockClear();
    await hapticAirlockConfirm();
    expect(mockImpact).toHaveBeenCalledTimes(2);
    expect(mockImpact).toHaveBeenNthCalledWith(1, { style: "MEDIUM" });
    expect(mockImpact).toHaveBeenNthCalledWith(2, { style: "MEDIUM" });

    await hapticSelection();
    expect(mockSelectionChanged).toHaveBeenCalledTimes(1);
  });
});

describe("M6 Native Bridge — Web Fallback & Mocked Android Plugin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsNativePlatform.mockReturnValue(false);
    mockGetPlatform.mockReturnValue("web");
  });

  afterEach(() => {
    cleanup();
  });

  it("returns safe fallbacks on Web PWA and non-Android platforms", async () => {
    expect(isNativeAndroid()).toBe(false);

    const eventsRes = await getNativeUpcomingEvents(14);
    expect(eventsRes).toEqual({ events: [], available: false, reason: "web" });

    const pinRes = await pinNativeOngoingTask({
      taskId: "t-1",
      title: "Pay electricity bill",
    });
    expect(pinRes).toEqual({ pinned: false, available: false, reason: "web" });

    const clearRes = await clearNativeOngoingTask();
    expect(clearRes).toEqual({ cleared: false, available: false });

    const handle = await addTaskNotificationActionListener(() => undefined);
    await expect(handle.remove()).resolves.toBeUndefined();

    expect(mockGetUpcomingEvents).not.toHaveBeenCalled();
    expect(mockPinOngoingTask).not.toHaveBeenCalled();
    expect(mockClearOngoingTask).not.toHaveBeenCalled();
    expect(mockAddListener).not.toHaveBeenCalled();
  });

  it("calls Android CalendarContract plugin and normalizes CalendarEvent payloads", async () => {
    mockIsNativePlatform.mockReturnValue(true);
    mockGetPlatform.mockReturnValue("android");

    const now = Date.now();
    const nativeEvents: CalendarEvent[] = [
      {
        id: "native-42-1000",
        title: "Doctor Visit",
        startAt: now + 3_600_000,
        endAt: now + 7_200_000,
        location: "City Clinic",
        source: "native",
        externalId: "42",
        checklist: [],
        createdAt: now,
        updatedAt: now,
      },
    ];
    mockGetUpcomingEvents.mockResolvedValueOnce({ events: nativeEvents });

    expect(isNativeAndroid()).toBe(true);
    const res = await getNativeUpcomingEvents(14);
    expect(mockGetUpcomingEvents).toHaveBeenCalledWith({ days: 14 });
    expect(res.available).toBe(true);
    expect(res.events).toHaveLength(1);
    expect(res.events[0]).toMatchObject({
      id: "native-42-1000",
      title: "Doctor Visit",
      source: "native",
      externalId: "42",
      location: "City Clinic",
    });

    // Clamps out-of-range days safely
    mockGetUpcomingEvents.mockResolvedValueOnce({ events: [] });
    await getNativeUpcomingEvents(365);
    expect(mockGetUpcomingEvents).toHaveBeenLastCalledWith({ days: 90 });
  });

  it("handles CalendarContract permission rejection gracefully", async () => {
    mockIsNativePlatform.mockReturnValue(true);
    mockGetPlatform.mockReturnValue("android");
    mockGetUpcomingEvents.mockRejectedValueOnce(
      new Error("READ_CALENDAR permission denied."),
    );

    const res = await getNativeUpcomingEvents(14);
    expect(res).toEqual({
      events: [],
      available: true,
      reason: "READ_CALENDAR permission denied.",
    });
  });

  it("pins, clears, and subscribes to Android Ongoing Notification actions", async () => {
    mockIsNativePlatform.mockReturnValue(true);
    mockGetPlatform.mockReturnValue("android");

    mockPinOngoingTask.mockResolvedValueOnce({
      pinned: true,
      taskId: "task-9",
      notificationId: 4102,
    });
    const pinRes = await pinNativeOngoingTask({
      taskId: "task-9",
      title: "Finish sprint notes",
      subtitle: "Working · 25m",
    });
    expect(mockPinOngoingTask).toHaveBeenCalledWith({
      taskId: "task-9",
      title: "Finish sprint notes",
      subtitle: "Working · 25m",
    });
    expect(pinRes).toEqual({
      pinned: true,
      available: true,
      taskId: "task-9",
      notificationId: 4102,
    });

    const removeMock = vi.fn(async () => undefined);
    const listenerHolder: {
      cb:
        | ((event: {
            action: "done" | "snooze_15m" | "dismissed";
            taskId: string;
            snoozeMinutes?: number;
            timestamp: number;
          }) => void)
        | null;
    } = { cb: null };
    mockAddListener.mockImplementationOnce(async (_name, cb) => {
      listenerHolder.cb = cb;
      return { remove: removeMock };
    });

    const received: string[] = [];
    const handle = await addTaskNotificationActionListener((event) => {
      received.push(`${event.action}:${event.taskId}`);
    });
    expect(mockAddListener).toHaveBeenCalledWith(
      "taskNotificationAction",
      expect.any(Function),
    );
    listenerHolder.cb?.({
      action: "done",
      taskId: "task-9",
      timestamp: Date.now(),
    });
    expect(received).toEqual(["done:task-9"]);
    await handle.remove();
    expect(removeMock).toHaveBeenCalledTimes(1);

    mockClearOngoingTask.mockResolvedValueOnce({ cleared: true });
    const clearRes = await clearNativeOngoingTask();
    expect(clearRes).toEqual({ cleared: true, available: true });
  });

  it("triggers double Medium haptic when confirming SharedAirlockCard on native", async () => {
    mockIsNativePlatform.mockReturnValue(true);
    mockGetPlatform.mockReturnValue("android");

    const onConfirm = vi.fn();
    render(
      createElement(SharedAirlockCard, {
        action: {
          id: "act-airlock-1",
          route: "SHARED_LIST",
          target: "shared_room",
          confidence: 0.95,
          transcript: "ghar ke liye 2 kilo atta add karo",
          title: "Atta",
          item: "Atta",
          quantity: "2 kg",
          roomHint: "Home Groceries",
          airlockRequired: true,
        },
        onConfirm,
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: /post to household list/i }));
    expect(onConfirm).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(mockImpact).toHaveBeenCalledTimes(2);
    });
    expect(mockImpact).toHaveBeenNthCalledWith(1, { style: "MEDIUM" });
    expect(mockImpact).toHaveBeenNthCalledWith(2, { style: "MEDIUM" });
  });
});
