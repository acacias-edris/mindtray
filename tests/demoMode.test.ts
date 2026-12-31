import { createElement } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoBanner } from "../src/components/today/DemoBanner";
import {
  isReferenceTracker,
  sortReverseTrackers,
} from "../src/components/memory/ReverseTrackerRow";
import {
  clearVault,
  getAllAirlockItems,
  getAllCalendarEvents,
  getAllReverseTrackers,
  getAllStashItems,
  getAllTasks,
  getSettings,
  seedDemoData,
} from "../src/lib/db";
import {
  clearRoomsDb,
  getActiveRoomId,
  getAllSavedRooms,
  getQueuedMutations,
  getRoomEncryptedEntries,
} from "../src/lib/hlc";
import { DEFAULT_ROLLOVER_HOUR, getNightOwlHeader } from "../src/lib/nightOwl";
import {
  DEMO_HINGLISH_VOICE_UTTERANCE,
  DEMO_LOGICAL_CLOCK,
  DEMO_SHARED_ROOM_ITEMS,
  DEMO_SIMULATED_NOW_ISO,
  buildDemoVaultSeed,
  getDemoSimulatedNow,
  seedDemoSharedRoom,
} from "../src/mocks/demoSeed";

describe("60-Second 1:45 AM Hinglish Demo Mode", () => {
  beforeEach(async () => {
    await clearVault();
    await clearRoomsDb();
  });

  afterEach(async () => {
    cleanup();
    await clearVault();
    await clearRoomsDb();
  });

  it("produces the expected Monday Night Night Owl logical header at simulated 1:45 AM", () => {
    const simulatedNow = getDemoSimulatedNow();
    const parsedIso = new Date(DEMO_SIMULATED_NOW_ISO);

    expect(simulatedNow.getDay()).toBe(2); // Tuesday local
    expect(simulatedNow.getHours()).toBe(1);
    expect(simulatedNow.getMinutes()).toBe(45);
    expect(parsedIso.getTime()).toBe(simulatedNow.getTime());

    const header = getNightOwlHeader(simulatedNow, DEFAULT_ROLLOVER_HOUR);
    expect(header.logicalDate).toBe("2026-12-21");
    expect(header.weekday).toBe("Monday");
    expect(header.phase).toBe("Night");
    expect(header.phaseLabel).toBe("Monday Night");
    expect(header.isDeadZone).toBe(true);
    expect(header.rolloverHour).toBe(4);
    expect(header.remainingLabel).toBe("2h 15m left");
    expect(DEMO_LOGICAL_CLOCK.phaseLabel).toBe("Monday Night");
    expect(DEMO_LOGICAL_CLOCK.remainingLabel).toBe("2h left");
  });

  it("exposes the canonical Hinglish voice utterance with mid-sentence self-correction", () => {
    expect(DEMO_HINGLISH_VOICE_UTTERANCE).toBe(
      "Remind me tomorrow at 11 AM to renew car insurance, I kept the spare key in the blue study box, and add 5 kg atta—actually 10 kg atta—to home groceries",
    );
  });

  it("populates tasks, trackers (incl. Reference tracker), stash, Doctor Visit checklist, and shared room demo items", async () => {
    const simulatedNow = getDemoSimulatedNow();
    const header = getNightOwlHeader(simulatedNow, DEFAULT_ROLLOVER_HOUR);
    const seed = buildDemoVaultSeed(header.logicalDate, simulatedNow.getTime());

    // Sanity check direct seed builder
    expect(seed.pinnedTaskId).toBe("task-insurance");
    expect(seed.tasks.some((t) => t.title === "Renew car insurance" && t.pinned)).toBe(true);

    // Activate demo vault in IndexedDB
    await seedDemoData(header.logicalDate, simulatedNow.getTime());

    const [tasks, trackers, stash, events, settings] = await Promise.all([
      getAllTasks(),
      getAllReverseTrackers(),
      getAllStashItems(),
      getAllCalendarEvents(),
      getSettings(),
    ]);

    // Today tasks (3 top3 + 5 inbox, pinned Renew car insurance)
    const top3 = tasks.filter((t) => t.triageStatus === "top3");
    const inbox = tasks.filter((t) => t.triageStatus === "inbox");
    expect(top3).toHaveLength(3);
    expect(inbox).toHaveLength(5);
    expect(tasks.find((t) => t.id === "task-insurance")?.pinned).toBe(true);
    expect(tasks.every((t) => t.isDemo)).toBe(true);
    expect(settings.demoModeEnabled).toBe(true);
    expect(settings.pinnedTaskId).toBe("task-insurance");

    // Reverse Trackers: Clean AC filter, Replace RO filter, + Reference Passport Renewal
    expect(trackers.some((t) => t.title === "Clean AC filter")).toBe(true);
    expect(trackers.some((t) => /Replace RO filter/i.test(t.title))).toBe(true);

    const passportTracker = trackers.find((t) => t.title === "Passport Renewal");
    expect(passportTracker).toBeDefined();
    expect(passportTracker?.cadenceDays).toBeUndefined();
    expect(passportTracker?.isDemo).toBe(true);
    expect(isReferenceTracker(passportTracker!)).toBe(true);

    const sortedTrackers = sortReverseTrackers(trackers, simulatedNow.getTime());
    expect(sortedTrackers.active.length).toBeGreaterThanOrEqual(2);
    expect(sortedTrackers.reference.map((t) => t.title)).toContain("Passport Renewal");

    // Home Stash items
    const insuranceStash = stash.find((s) => s.name === "Insurance Card");
    expect(insuranceStash).toMatchObject({
      id: "stash-insurance-card",
      location: "Bedroom → Top Drawer",
      zone: "Bedroom",
      isDemo: true,
    });
    expect(stash.some((s) => s.name === "Spare house keys")).toBe(true);

    // Doctor Visit linked checklist
    const doctorEvent = events.find((e) => e.title === "Doctor Visit");
    expect(doctorEvent).toBeDefined();
    const insurancePrep = doctorEvent?.checklist.find(
      (item) => item.label === "Insurance Card",
    );
    expect(insurancePrep).toMatchObject({
      stashItemId: "stash-insurance-card",
      stashLocation: "Bedroom → Top Drawer",
    });

    // Shared Room demo items (3 Groceries: Open, Claimed, Done + 1 Wish Board)
    expect(DEMO_SHARED_ROOM_ITEMS).toHaveLength(4);
    const seededRoom = await seedDemoSharedRoom({
      createFreshRoom: true,
      roomName: "Home Groceries (Demo)",
      now: simulatedNow.getTime(),
    });
    expect(seededRoom.addedCount).toBe(4);
    expect(seededRoom.items).toHaveLength(4);
    // P0-4: Demo shared room items hydrate locally with zero stale offline HLC mutations queued
    expect(await getQueuedMutations(seededRoom.room.roomId)).toHaveLength(0);

    const groceries = seededRoom.items.filter((item) => item.kind === "check_item");
    const wishes = seededRoom.items.filter((item) => item.kind === "wish_request");
    expect(groceries).toHaveLength(3);
    expect(groceries.find((g) => g.state === "open")?.title).toBe("5 kg Atta");
    expect(groceries.find((g) => g.state === "claimed")).toMatchObject({
      title: "Amul Butter",
      claimedByName: "Priya",
    });
    expect(groceries.find((g) => g.state === "done")).toMatchObject({
      title: "Filter Coffee Powder",
      claimedByName: "Rohan",
    });
    expect(wishes).toHaveLength(1);
    expect(wishes[0].title).toBe("Cast iron dosa tawa");

    // Idempotent when called a second time on the same active room
    const secondRun = await seedDemoSharedRoom({
      now: simulatedNow.getTime(),
    });
    expect(secondRun.addedCount).toBe(0);
    expect(secondRun.items).toHaveLength(4);
  });

  it("restores a completely blank IndexedDB vault on reset (zero leftover demo items)", async () => {
    const simulatedNow = getDemoSimulatedNow();
    const header = getNightOwlHeader(simulatedNow, DEFAULT_ROLLOVER_HOUR);

    await seedDemoData(header.logicalDate, simulatedNow.getTime());
    const { room } = await seedDemoSharedRoom({
      createFreshRoom: true,
      now: simulatedNow.getTime(),
    });

    expect((await getAllTasks()).length).toBeGreaterThan(0);
    expect((await getRoomEncryptedEntries(room.roomId)).length).toBe(4);

    // Exit & Reset clears both local vault and encrypted rooms store
    await Promise.all([clearVault(), clearRoomsDb()]);

    const [
      tasks,
      trackers,
      stash,
      events,
      airlock,
      settings,
      rooms,
      activeRoomId,
      roomEntries,
      queuedMutations,
    ] = await Promise.all([
      getAllTasks(),
      getAllReverseTrackers(),
      getAllStashItems(),
      getAllCalendarEvents(),
      getAllAirlockItems(),
      getSettings(),
      getAllSavedRooms(),
      getActiveRoomId(),
      getRoomEncryptedEntries(room.roomId),
      getQueuedMutations(room.roomId),
    ]);

    expect(tasks).toEqual([]);
    expect(trackers).toEqual([]);
    expect(stash).toEqual([]);
    expect(events).toEqual([]);
    expect(airlock).toEqual([]);
    expect(settings.demoModeEnabled).toBe(false);
    expect(settings.pinnedTaskId).toBeNull();
    expect(rooms).toEqual([]);
    expect(activeRoomId).toBeNull();
    expect(roomEntries).toEqual([]);
    expect(queuedMutations).toEqual([]);
  });

  it("renders DemoBanner invite state with CTA and dismiss button", async () => {
    const onStartDemo = vi.fn();
    const onExitDemo = vi.fn();
    const onDismiss = vi.fn();

    render(
      createElement(DemoBanner, {
        demoModeActive: false,
        onStartDemo,
        onExitDemo,
        onDismiss,
      }),
    );

    const cta = screen.getByRole("button", { name: "Try 1:45 AM Demo" });
    fireEvent.click(cta);
    expect(onStartDemo).toHaveBeenCalledTimes(1);

    const dismissButton = screen.getByRole("button", {
      name: "Dismiss demo banner",
    });
    fireEvent.click(dismissButton);
    expect(onDismiss).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Try 1:45 AM Demo" }),
      ).not.toBeInTheDocument();
    });
  });

  it("renders DemoBanner active clock state with voice shortcut and Exit & Reset", () => {
    const onStartDemo = vi.fn();
    const onExitDemo = vi.fn();
    const onRunVoiceUtterance = vi.fn();

    render(
      createElement(DemoBanner, {
        demoModeActive: true,
        onStartDemo,
        onExitDemo,
        onRunVoiceUtterance,
      }),
    );

    expect(
      screen.getByText("Demo Clock: 1:45 AM · Monday Night"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Run 1:45 AM Voice Utterance" }),
    );
    expect(onRunVoiceUtterance).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Exit & Reset" }));
    expect(onExitDemo).toHaveBeenCalledTimes(1);
  });
});
