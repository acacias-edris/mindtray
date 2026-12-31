import type {
  CalendarEvent,
  ReverseTracker,
  StashItem,
  Task,
} from "../types/domain";
import {
  getLocalMemberProfile,
  type LocalMemberProfile,
  type SavedRoomRecord,
} from "../lib/hlc";
import {
  RoomSyncSession,
  createLocalRoom,
  ensureActiveRoom,
  type DecryptedRoomItem,
} from "../lib/roomSync";

export const DEMO_SIMULATED_NOW_ISO = "2026-12-22T01:45:00";

export function getDemoSimulatedNow(): Date {
  return new Date(2026, 11, 22, 1, 45, 0, 0);
}

export const DEMO_HINGLISH_VOICE_UTTERANCE =
  "Remind me tomorrow at 11 AM to renew car insurance, I kept the spare key in the blue study box, and add 5 kg atta—actually 10 kg atta—to home groceries";

export interface DemoTask {
  id: string;
  title: string;
  context: string;
  estimate: string;
  completed: boolean;
  pinned?: boolean;
}

export interface DemoPrepItem {
  id: string;
  label: string;
  checked: boolean;
  stashLocation?: string;
}

export interface DemoEventPrep {
  id: string;
  title: string;
  timeLabel: string;
  countdownLabel: string;
  items: DemoPrepItem[];
}

export interface DemoPinnedTask {
  id: string;
  title: string;
  elapsedMinutes: number;
  note: string;
}

export interface DemoVoiceSnippet {
  id: string;
  transcript: string;
  routedTo: string;
  tag: "Personal" | "Home Stash" | "Shared Airlock";
}

export const DEMO_LOGICAL_CLOCK = {
  phaseLabel: "Monday Night",
  remainingLabel: "2h left",
  subtext: "Quiet wind-down window — keep only what matters tonight",
} as const;

export const DEMO_PINNED_TASK: DemoPinnedTask = {
  id: "task-insurance",
  title: "Renew car insurance",
  elapsedMinutes: 14,
  note: "Policy PDF is in Downloads, ready for no-claim bonus check",
};

export const DEMO_MUST_DO_TASKS: DemoTask[] = [
  {
    id: "task-insurance",
    title: "Renew car insurance",
    context: "Before midnight cutoff",
    estimate: "10m",
    completed: false,
    pinned: true,
  },
  {
    id: "task-atta",
    title: "Order 5 kg Atta & dal",
    context: "Kitchen pantry restock",
    estimate: "4m",
    completed: false,
  },
  {
    id: "task-ac-filter",
    title: "Clean AC filter",
    context: "Bedroom unit rinse & air-dry",
    estimate: "8m",
    completed: false,
  },
];

export const DEMO_TRIAGE_BACKLOG: DemoTask[] = [
  {
    id: "triage-1",
    title: "Call plumber for kitchen tap",
    context: "Morning slot before 10 AM",
    estimate: "5m",
    completed: false,
  },
  {
    id: "triage-2",
    title: "Pay electricity bill",
    context: "Auto-pay backup check",
    estimate: "3m",
    completed: false,
  },
  {
    id: "triage-3",
    title: "Drop dry cleaning",
    context: "On the way to clinic",
    estimate: "10m",
    completed: false,
  },
  {
    id: "triage-4",
    title: "Replace RO filter",
    context: "Last logged 38 days ago",
    estimate: "2m",
    completed: false,
  },
  {
    id: "triage-5",
    title: "Sort medicine drawer",
    context: "Check paracetamol stock",
    estimate: "6m",
    completed: false,
  },
];

export const DEMO_EVENT_PREP: DemoEventPrep = {
  id: "event-doctor",
  title: "Doctor Visit",
  timeLabel: "Tue 11:00 AM at Indiranagar Clinic",
  countdownLabel: "in 9.5 hrs",
  items: [
    {
      id: "prep-report",
      label: "Previous blood report",
      checked: true,
    },
    {
      id: "prep-folder",
      label: "Prescriptions folder",
      checked: true,
    },
    {
      id: "prep-insurance",
      label: "Insurance Card",
      checked: false,
      stashLocation: "Bedroom → Top Drawer",
    },
  ],
};

export interface DemoSharedRoomItem {
  kind: "check_item" | "wish_request";
  title: string;
  qtyNote?: string;
  linkUrl?: string;
  state: "open" | "claimed" | "done";
  claimedByName?: string;
  claimedByColor?: "terracotta" | "sage" | "amber" | "clay" | "espresso";
}

export const DEMO_SHARED_ROOM_ITEMS: readonly DemoSharedRoomItem[] = [
  {
    kind: "check_item",
    title: "5 kg Atta",
    qtyNote: "Chakki fresh",
    state: "open",
  },
  {
    kind: "check_item",
    title: "Amul Butter",
    qtyNote: "500 g",
    state: "claimed",
    claimedByName: "Priya",
    claimedByColor: "sage",
  },
  {
    kind: "check_item",
    title: "Filter Coffee Powder",
    qtyNote: "250 g",
    state: "done",
    claimedByName: "Rohan",
    claimedByColor: "terracotta",
  },
  {
    kind: "wish_request",
    title: "Cast iron dosa tawa",
    qtyNote: "12 inch, pre-seasoned",
    linkUrl: "https://example.com/cast-iron-tawa",
    state: "open",
  },
];

export const DEMO_VOICE_SNIPPETS: DemoVoiceSnippet[] = [
  {
    id: "voice-1",
    transcript: "Kal subah 8 baje milk lena hai",
    routedTo: "Today, Morning Prep",
    tag: "Personal",
  },
  {
    id: "voice-2",
    transcript: "Spare house keys hallway bowl mein rakhi hain",
    routedTo: "Home Stash, Entryway",
    tag: "Home Stash",
  },
  {
    id: "voice-3",
    transcript: "Ghar ke liye 5 kg Atta aur dishwash gel add karo",
    routedTo: "Household Groceries (Shared)",
    tag: "Shared Airlock",
  },
];

function parseEstimateMinutes(estimate?: string): number | undefined {
  if (!estimate) return undefined;
  const match = /^(\d+)/.exec(estimate);
  return match ? Number(match[1]) : undefined;
}

export interface DemoVaultSeed {
  tasks: Task[];
  reverseTrackers: ReverseTracker[];
  stashItems: StashItem[];
  calendarEvents: CalendarEvent[];
  pinnedTaskId: string;
}

export function buildDemoVaultSeed(
  logicalDate: string,
  now: number = Date.now(),
): DemoVaultSeed {
  const mustDoTasks: Task[] = DEMO_MUST_DO_TASKS.map((t, index) => ({
    id: t.id,
    title: t.title,
    context: t.context,
    estimate: t.estimate,
    estimateMinutes: parseEstimateMinutes(t.estimate),
    completed: t.completed,
    pinned: Boolean(t.pinned),
    triageStatus: "top3",
    logicalDate,
    sortOrder: index,
    createdAt: now - (index + 1) * 60_000,
    updatedAt: now,
    isDemo: true,
  }));

  const inboxTasks: Task[] = DEMO_TRIAGE_BACKLOG.map((t, index) => ({
    id: t.id,
    title: t.title,
    context: t.context,
    estimate: t.estimate,
    estimateMinutes: parseEstimateMinutes(t.estimate),
    completed: t.completed,
    pinned: false,
    triageStatus: "inbox",
    logicalDate,
    sortOrder: 100 + index,
    createdAt: now - (index + 10) * 60_000,
    updatedAt: now,
    isDemo: true,
  }));

  const stashItems: StashItem[] = [
    {
      id: "stash-insurance-card",
      name: "Insurance Card",
      location: "Bedroom → Top Drawer",
      zone: "Bedroom",
      tags: ["documents", "health"],
      updatedAt: now,
      isDemo: true,
    },
    {
      id: "stash-spare-keys",
      name: "Spare house keys",
      location: "Hallway → Ceramic Bowl",
      zone: "Entryway",
      tags: ["keys"],
      updatedAt: now,
      isDemo: true,
    },
  ];

  const reverseTrackers: ReverseTracker[] = [
    {
      id: "tracker-ro-filter",
      title: "Replace RO filter",
      category: "Home Maintenance",
      lastDoneAt: now - 38 * 86_400_000,
      cadenceDays: 90,
      createdAt: now - 38 * 86_400_000,
      updatedAt: now,
      isDemo: true,
    },
    {
      id: "tracker-ac-filter",
      title: "Clean AC filter",
      category: "Home Maintenance",
      lastDoneAt: now - 21 * 86_400_000,
      cadenceDays: 30,
      createdAt: now - 21 * 86_400_000,
      updatedAt: now,
      isDemo: true,
    },
    {
      id: "tracker-passport-renewal",
      title: "Passport Renewal",
      category: "Reference",
      lastDoneAt: now - 420 * 86_400_000,
      note: "Blue folder — Bedroom → Top Drawer",
      createdAt: now - 420 * 86_400_000,
      updatedAt: now,
      isDemo: true,
    },
  ];

  const demoAnchorMs = getDemoSimulatedNow().getTime();
  const baseNowMs = Number.isFinite(now) ? now : demoAnchorMs;
  // Always anchor Doctor Visit +9.5h ahead of the active seed clock (1:45 AM demo -> Tue 11:15 AM, in 9.5 hrs).
  const doctorStartMs = baseNowMs + 9.5 * 3_600_000;
  const calendarEvents: CalendarEvent[] = [
    {
      id: DEMO_EVENT_PREP.id,
      title: DEMO_EVENT_PREP.title,
      startAt: doctorStartMs,
      location: "Indiranagar Clinic",
      source: "manual",
      checklist: DEMO_EVENT_PREP.items.map((item) => ({
        id: item.id,
        label: item.label,
        checked: item.checked,
        stashLocation: item.stashLocation,
        stashItemId: item.id === "prep-insurance" ? "stash-insurance-card" : undefined,
      })),
      createdAt: baseNowMs,
      updatedAt: baseNowMs,
      isDemo: true,
    },
  ];

  return {
    tasks: [...mustDoTasks, ...inboxTasks],
    reverseTrackers,
    stashItems,
    calendarEvents,
    pinnedTaskId: DEMO_PINNED_TASK.id,
  };
}

export interface SeedDemoSharedRoomOptions {
  room?: SavedRoomRecord;
  roomName?: string;
  createFreshRoom?: boolean;
  member?: LocalMemberProfile;
  now?: number;
}

export interface SeedDemoSharedRoomResult {
  room: SavedRoomRecord;
  items: DecryptedRoomItem[];
  addedCount: number;
}

/**
 * Populates a local E2EE shared household room with `DEMO_SHARED_ROOM_ITEMS`
 * (3 Groceries: Open, Claimed, Done + 1 Wish Board item).
 * Safe to call repeatedly — skips items whose title and kind already exist.
 * NEVER call automatically on fresh launch — only from explicit demo mode or tests.
 */
export async function seedDemoSharedRoom(
  options: SeedDemoSharedRoomOptions = {},
): Promise<SeedDemoSharedRoomResult> {
  const room =
    options.room ??
    (options.createFreshRoom
      ? await createLocalRoom({ name: options.roomName ?? "Home Groceries" })
      : await ensureActiveRoom());

  const existingProfile = options.member ?? (await getLocalMemberProfile());
  const now = options.now ?? Date.now();
  const baseMember: LocalMemberProfile = existingProfile ?? {
    id: "default",
    displayName: "You",
    avatarColorToken: "terracotta",
    updatedAt: now,
  };

  const session = new RoomSyncSession(room);
  try {
    const existingItems = await session.init();
    const existingKeys = new Set(
      existingItems
        .filter((item) => !item.deleted)
        .map((item) => `${item.kind}:${item.title.trim().toLowerCase()}`),
    );

    let addedCount = 0;

    for (const sample of DEMO_SHARED_ROOM_ITEMS) {
      const dedupeKey = `${sample.kind}:${sample.title.trim().toLowerCase()}`;
      if (existingKeys.has(dedupeKey)) continue;

      const actorName = sample.claimedByName ?? baseMember.displayName;
      const actorMember: LocalMemberProfile = sample.claimedByName
        ? {
            id: `demo-member-${actorName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
            displayName: actorName,
            avatarColorToken: sample.claimedByColor ?? "sage",
            updatedAt: now,
          }
        : baseMember;

      await session.hydrateDemoItemLocalOnly({
        kind: sample.kind,
        title: sample.title,
        qtyNote: sample.qtyNote,
        linkUrl: sample.linkUrl,
        state: sample.state,
        member: baseMember,
        claimedMember: sample.state !== "open" ? actorMember : undefined,
        now,
      });
      existingKeys.add(dedupeKey);
      addedCount += 1;
    }

    const items = await session.getItems();
    return { room, items, addedCount };
  } finally {
    session.destroy();
  }
}
