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
  subtext: "Quiet wind-down window · Keep only what matters tonight",
} as const;

export const DEMO_PINNED_TASK: DemoPinnedTask = {
  id: "task-insurance",
  title: "Renew car insurance",
  elapsedMinutes: 14,
  note: "Policy PDF is in Downloads · No-claim bonus check",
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
    context: "Kitchen pantry · Quick delivery",
    estimate: "4m",
    completed: false,
  },
  {
    id: "task-ac-filter",
    title: "Clean AC filter",
    context: "Bedroom unit · Rinse & air-dry",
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
    title: "Refill RO filter log",
    context: "Reverse tracker · 38 days ago",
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
  title: "Doctor Visit · Tue 11:00 AM",
  timeLabel: "Dr. Rao · Indiranagar Clinic",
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

export const DEMO_VOICE_SNIPPETS: DemoVoiceSnippet[] = [
  {
    id: "voice-1",
    transcript: "Kal subah 8 baje milk lena hai",
    routedTo: "Today · Morning Prep",
    tag: "Personal",
  },
  {
    id: "voice-2",
    transcript: "Spare house keys hallway bowl mein rakhi hain",
    routedTo: "Home Stash · Entryway",
    tag: "Home Stash",
  },
  {
    id: "voice-3",
    transcript: "Ghar ke liye 5 kg Atta aur dishwash gel add karo",
    routedTo: "Household Groceries (Needs Airlock)",
    tag: "Shared Airlock",
  },
];
