import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearVault,
  deleteTask,
  getAllCalendarEvents,
  getAllReverseTrackers,
  getAllStashItems,
  getAllTasks,
  getSettings,
  getTask,
  getTasksByLogicalDate,
  getTasksByTriageStatus,
  putTask,
  seedDemoData,
  setPinnedTask,
  toggleTaskCompleted,
  updateTaskTriage,
} from "../src/lib/db";
import type { Task } from "../src/types/domain";

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "t-1",
    title: "Renew car insurance",
    context: "Before midnight cutoff",
    estimate: "10m",
    completed: false,
    pinned: false,
    triageStatus: "inbox",
    logicalDate: "2026-12-21",
    sortOrder: 0,
    createdAt: 1_000,
    updatedAt: 1_000,
    ...overrides,
  };
}

describe("Local IndexedDB Vault (db.ts)", () => {
  beforeEach(async () => {
    await clearVault();
  });

  afterEach(async () => {
    await clearVault();
  });

  it("starts completely empty on fresh launch (zero mock leaks)", async () => {
    const [tasks, trackers, stash, events, settings] = await Promise.all([
      getAllTasks(),
      getAllReverseTrackers(),
      getAllStashItems(),
      getAllCalendarEvents(),
      getSettings(),
    ]);

    expect(tasks).toEqual([]);
    expect(trackers).toEqual([]);
    expect(stash).toEqual([]);
    expect(events).toEqual([]);
    expect(settings.pinnedTaskId).toBeNull();
    expect(settings.demoModeEnabled).toBe(false);
    expect(settings.rolloverHour).toBe(4);
  });

  it("supports task CRUD, index queries, triage transitions, and micro-start updates", async () => {
    const task = makeTask();
    await putTask(task);

    expect(await getTask("t-1")).toMatchObject({
      title: "Renew car insurance",
      triageStatus: "inbox",
    });

    expect(await getTasksByTriageStatus("inbox")).toHaveLength(1);
    expect(await getTasksByLogicalDate("2026-12-21")).toHaveLength(1);

    // Move to Top 3 and save a 2-min micro-start
    const promoted = await updateTaskTriage("t-1", {
      triageStatus: "top3",
      microStart: "Open the policy PDF only",
      now: 2_000,
    });
    expect(promoted?.triageStatus).toBe("top3");
    expect(promoted?.microStart).toBe("Open the policy PDF only");
    expect(await getTasksByTriageStatus("top3")).toHaveLength(1);

    // Toggle completed
    const completed = await toggleTaskCompleted("t-1", 3_000);
    expect(completed?.completed).toBe(true);
    expect(completed?.completedAt).toBe(3_000);

    // Move to Tomorrow
    const deferred = await updateTaskTriage("t-1", {
      triageStatus: "tomorrow",
      logicalDate: "2026-12-22",
      completed: false,
      now: 4_000,
    });
    expect(deferred?.triageStatus).toBe("tomorrow");
    expect(deferred?.logicalDate).toBe("2026-12-22");
    expect(deferred?.completedAt).toBeUndefined();

    // Delete
    await deleteTask("t-1");
    expect(await getTask("t-1")).toBeUndefined();
    expect(await getAllTasks()).toHaveLength(0);
  });

  it("atomically pins and unpins a single focus task", async () => {
    await putTask(makeTask({ id: "t-a", title: "Task A" }));
    await putTask(makeTask({ id: "t-b", title: "Task B" }));

    const s1 = await setPinnedTask("t-a", 5_000);
    expect(s1.pinnedTaskId).toBe("t-a");
    expect(s1.timerRunning).toBe(true);
    expect((await getTask("t-a"))?.pinned).toBe(true);
    expect((await getTask("t-b"))?.pinned).toBe(false);

    const s2 = await setPinnedTask("t-b", 6_000);
    expect(s2.pinnedTaskId).toBe("t-b");
    expect((await getTask("t-a"))?.pinned).toBe(false);
    expect((await getTask("t-b"))?.pinned).toBe(true);

    const s3 = await setPinnedTask(null, 7_000);
    expect(s3.pinnedTaskId).toBeNull();
    expect(s3.timerRunning).toBe(false);
    expect((await getTask("t-b"))?.pinned).toBe(false);
  });

  it("populates all stores only when seedDemoData is explicitly called", async () => {
    await seedDemoData("2026-12-21", 10_000);

    const [tasks, trackers, stash, events, settings] = await Promise.all([
      getAllTasks(),
      getAllReverseTrackers(),
      getAllStashItems(),
      getAllCalendarEvents(),
      getSettings(),
    ]);

    expect(tasks.length).toBeGreaterThanOrEqual(8);
    expect(tasks.filter((t) => t.triageStatus === "top3")).toHaveLength(3);
    expect(tasks.filter((t) => t.triageStatus === "inbox")).toHaveLength(5);
    expect(trackers.length).toBeGreaterThan(0);
    expect(stash.length).toBeGreaterThan(0);
    expect(events).toHaveLength(1);
    expect(settings.demoModeEnabled).toBe(true);
    expect(settings.pinnedTaskId).toBe("task-insurance");
  });
});
