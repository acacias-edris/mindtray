import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type {
  CalendarEvent,
  ReverseTracker,
  StashItem,
  Task,
  TaskTriageStatus,
  UserSettings,
} from "../types/domain";
import type { AirlockItem } from "../types/voice";
import { buildDemoVaultSeed } from "../mocks/demoSeed";
import { DEFAULT_ROLLOVER_HOUR, getLogicalDate } from "./nightOwl";

export const DB_NAME = "mindtray-vault";
export const DB_VERSION = 1;

export interface MindTrayDBSchema extends DBSchema {
  tasks: {
    key: string;
    value: Task;
    indexes: {
      "by-logicalDate": string;
      "by-triageStatus": TaskTriageStatus;
    };
  };
  reverseTrackers: {
    key: string;
    value: ReverseTracker;
    indexes: {
      "by-lastDoneAt": number;
    };
  };
  stashItems: {
    key: string;
    value: StashItem;
    indexes: {
      "by-zone": string;
    };
  };
  calendarEvents: {
    key: string;
    value: CalendarEvent;
    indexes: {
      "by-startAt": number;
    };
  };
  settings: {
    key: string;
    value: UserSettings;
  };
  airlockItems: {
    key: string;
    value: AirlockItem;
    indexes: {
      "by-status": AirlockItem["status"];
    };
  };
}

let dbPromise: Promise<IDBPDatabase<MindTrayDBSchema>> | null = null;

export function createDefaultSettings(now: number = Date.now()): UserSettings {
  return {
    id: "default",
    theme: "daylight",
    rolloverHour: DEFAULT_ROLLOVER_HOUR,
    pinnedTaskId: null,
    demoModeEnabled: false,
    timerRunning: false,
    timerStartedAt: null,
    timerAccumulatedSeconds: 0,
    updatedAt: now,
  };
}

export function getDb(): Promise<IDBPDatabase<MindTrayDBSchema>> {
  if (!dbPromise) {
    dbPromise = openDB<MindTrayDBSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains("tasks")) {
          const taskStore = db.createObjectStore("tasks", { keyPath: "id" });
          taskStore.createIndex("by-logicalDate", "logicalDate");
          taskStore.createIndex("by-triageStatus", "triageStatus");
        }
        if (!db.objectStoreNames.contains("reverseTrackers")) {
          const trackerStore = db.createObjectStore("reverseTrackers", {
            keyPath: "id",
          });
          trackerStore.createIndex("by-lastDoneAt", "lastDoneAt");
        }
        if (!db.objectStoreNames.contains("stashItems")) {
          const stashStore = db.createObjectStore("stashItems", {
            keyPath: "id",
          });
          stashStore.createIndex("by-zone", "zone");
        }
        if (!db.objectStoreNames.contains("calendarEvents")) {
          const eventStore = db.createObjectStore("calendarEvents", {
            keyPath: "id",
          });
          eventStore.createIndex("by-startAt", "startAt");
        }
        if (!db.objectStoreNames.contains("settings")) {
          db.createObjectStore("settings", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("airlockItems")) {
          const airlockStore = db.createObjectStore("airlockItems", {
            keyPath: "id",
          });
          airlockStore.createIndex("by-status", "status");
        }
      },
    });
  }
  return dbPromise;
}

export async function resetDbConnection(): Promise<void> {
  if (dbPromise) {
    const db = await dbPromise;
    db.close();
    dbPromise = null;
  }
}

export async function getAllTasks(): Promise<Task[]> {
  const db = await getDb();
  const tasks = await db.getAll("tasks");
  return tasks.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
}

export async function getTask(id: string): Promise<Task | undefined> {
  const db = await getDb();
  return db.get("tasks", id);
}

export async function getTasksByLogicalDate(logicalDate: string): Promise<Task[]> {
  const db = await getDb();
  const tasks = await db.getAllFromIndex("tasks", "by-logicalDate", logicalDate);
  return tasks.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
}

export async function getTasksByTriageStatus(
  status: TaskTriageStatus,
): Promise<Task[]> {
  const db = await getDb();
  const tasks = await db.getAllFromIndex("tasks", "by-triageStatus", status);
  return tasks.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
}

export async function putTask(task: Task): Promise<Task> {
  const db = await getDb();
  await db.put("tasks", task);
  return task;
}

export async function deleteTask(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("tasks", id);
}

export interface TaskTriageUpdate {
  triageStatus?: TaskTriageStatus;
  logicalDate?: string;
  microStart?: string;
  context?: string;
  completed?: boolean;
  pinned?: boolean;
  now?: number;
}

export async function updateTaskTriage(
  id: string,
  update: TaskTriageUpdate,
): Promise<Task | undefined> {
  const db = await getDb();
  const existing = await db.get("tasks", id);
  if (!existing) return undefined;

  const timestamp = update.now ?? Date.now();
  const completed = update.completed ?? existing.completed;
  const next: Task = {
    ...existing,
    triageStatus: update.triageStatus ?? existing.triageStatus,
    logicalDate: update.logicalDate ?? existing.logicalDate,
    microStart:
      update.microStart !== undefined ? update.microStart : existing.microStart,
    context: update.context !== undefined ? update.context : existing.context,
    completed,
    completedAt: completed ? (existing.completedAt ?? timestamp) : undefined,
    pinned: update.pinned !== undefined ? update.pinned : existing.pinned,
    updatedAt: timestamp,
  };

  await db.put("tasks", next);
  return next;
}

export async function toggleTaskCompleted(
  id: string,
  now: number = Date.now(),
): Promise<Task | undefined> {
  const existing = await getTask(id);
  if (!existing) return undefined;
  return updateTaskTriage(id, { completed: !existing.completed, now });
}

export async function getSettings(): Promise<UserSettings> {
  const db = await getDb();
  const existing = await db.get("settings", "default");
  return existing ?? createDefaultSettings();
}

export async function saveSettings(
  patch: Partial<Omit<UserSettings, "id">>,
): Promise<UserSettings> {
  const db = await getDb();
  const current = (await db.get("settings", "default")) ?? createDefaultSettings();
  const next: UserSettings = {
    ...current,
    ...patch,
    id: "default",
    updatedAt: patch.updatedAt ?? Date.now(),
  };
  await db.put("settings", next);
  return next;
}

export async function setPinnedTask(
  taskId: string | null,
  now: number = Date.now(),
): Promise<UserSettings> {
  const db = await getDb();
  const tx = db.transaction(["tasks", "settings"], "readwrite");
  const allTasks = await tx.objectStore("tasks").getAll();

  for (const task of allTasks) {
    const shouldPin = taskId !== null && task.id === taskId;
    if (Boolean(task.pinned) !== shouldPin) {
      await tx.objectStore("tasks").put({
        ...task,
        pinned: shouldPin,
        updatedAt: now,
      });
    }
  }

  const currentSettings =
    (await tx.objectStore("settings").get("default")) ?? createDefaultSettings(now);
  const nextSettings: UserSettings = {
    ...currentSettings,
    id: "default",
    pinnedTaskId: taskId,
    timerRunning: taskId !== null && taskId === currentSettings.pinnedTaskId
      ? currentSettings.timerRunning
      : taskId !== null,
    timerStartedAt: taskId !== null ? now : null,
    timerAccumulatedSeconds:
      taskId !== null && taskId === currentSettings.pinnedTaskId
        ? currentSettings.timerAccumulatedSeconds
        : 0,
    updatedAt: now,
  };
  await tx.objectStore("settings").put(nextSettings);
  await tx.done;
  return nextSettings;
}

export async function getAllReverseTrackers(): Promise<ReverseTracker[]> {
  const db = await getDb();
  return db.getAll("reverseTrackers");
}

export async function putReverseTracker(
  tracker: ReverseTracker,
): Promise<ReverseTracker> {
  const db = await getDb();
  await db.put("reverseTrackers", tracker);
  return tracker;
}

export async function deleteReverseTracker(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("reverseTrackers", id);
}

export async function getAllStashItems(): Promise<StashItem[]> {
  const db = await getDb();
  return db.getAll("stashItems");
}

export async function putStashItem(item: StashItem): Promise<StashItem> {
  const db = await getDb();
  await db.put("stashItems", item);
  return item;
}

export async function deleteStashItem(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("stashItems", id);
}

export async function getAllCalendarEvents(): Promise<CalendarEvent[]> {
  const db = await getDb();
  const events = await db.getAll("calendarEvents");
  return events.sort((a, b) => a.startAt - b.startAt);
}

export async function putCalendarEvent(
  event: CalendarEvent,
): Promise<CalendarEvent> {
  const db = await getDb();
  await db.put("calendarEvents", event);
  return event;
}

export async function deleteCalendarEvent(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("calendarEvents", id);
}

export async function toggleEventChecklistItem(
  eventId: string,
  itemId: string,
  now: number = Date.now(),
): Promise<CalendarEvent | undefined> {
  const db = await getDb();
  const existing = await db.get("calendarEvents", eventId);
  if (!existing) return undefined;

  const next: CalendarEvent = {
    ...existing,
    checklist: existing.checklist.map((item) =>
      item.id === itemId ? { ...item, checked: !item.checked } : item,
    ),
    updatedAt: now,
  };
  await db.put("calendarEvents", next);
  return next;
}

export async function getAllAirlockItems(): Promise<AirlockItem[]> {
  const db = await getDb();
  return db.getAll("airlockItems");
}

export async function putAirlockItem(item: AirlockItem): Promise<AirlockItem> {
  const db = await getDb();
  await db.put("airlockItems", item);
  return item;
}

export async function deleteAirlockItem(id: string): Promise<void> {
  const db = await getDb();
  await db.delete("airlockItems", id);
}

export async function clearVault(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(
    [
      "tasks",
      "reverseTrackers",
      "stashItems",
      "calendarEvents",
      "settings",
      "airlockItems",
    ],
    "readwrite",
  );
  await Promise.all([
    tx.objectStore("tasks").clear(),
    tx.objectStore("reverseTrackers").clear(),
    tx.objectStore("stashItems").clear(),
    tx.objectStore("calendarEvents").clear(),
    tx.objectStore("settings").clear(),
    tx.objectStore("airlockItems").clear(),
  ]);
  await tx.done;
}

/**
 * Explicit Demo Seed helper.
 * NEVER call automatically on fresh launch — only from an explicit user action or test.
 */
export async function seedDemoData(
  logicalDate: string = getLogicalDate(),
  now: number = Date.now(),
): Promise<void> {
  const db = await getDb();
  const seed = buildDemoVaultSeed(logicalDate, now);

  const tx = db.transaction(
    ["tasks", "reverseTrackers", "stashItems", "calendarEvents", "settings"],
    "readwrite",
  );

  for (const task of seed.tasks) {
    await tx.objectStore("tasks").put(task);
  }
  for (const tracker of seed.reverseTrackers) {
    await tx.objectStore("reverseTrackers").put(tracker);
  }
  for (const stashItem of seed.stashItems) {
    await tx.objectStore("stashItems").put(stashItem);
  }
  for (const event of seed.calendarEvents) {
    await tx.objectStore("calendarEvents").put(event);
  }

  const currentSettings =
    (await tx.objectStore("settings").get("default")) ?? createDefaultSettings(now);
  await tx.objectStore("settings").put({
    ...currentSettings,
    pinnedTaskId: seed.pinnedTaskId,
    demoModeEnabled: true,
    timerRunning: false,
    timerStartedAt: null,
    timerAccumulatedSeconds: 14 * 60,
    updatedAt: now,
  });

  await tx.done;
}
