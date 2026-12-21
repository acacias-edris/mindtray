export type AppTheme = "daylight" | "night-owl";

export type TaskTriageStatus = "top3" | "inbox" | "tomorrow";

export type CalendarEventSource = "ics" | "manual" | "native";

export interface Task {
  id: string;
  title: string;
  context?: string;
  estimate?: string;
  estimateMinutes?: number;
  completed: boolean;
  pinned?: boolean;
  triageStatus: TaskTriageStatus;
  microStart?: string;
  logicalDate: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  isDemo?: boolean;
}

export interface ReverseTracker {
  id: string;
  title: string;
  category?: string;
  lastDoneAt: number;
  cadenceDays?: number;
  note?: string;
  createdAt: number;
  updatedAt: number;
  isDemo?: boolean;
}

export interface StashItem {
  id: string;
  name: string;
  location: string;
  zone?: string;
  tags?: string[];
  note?: string;
  updatedAt: number;
  isDemo?: boolean;
}

export interface EventChecklistItem {
  id: string;
  label: string;
  checked: boolean;
  stashItemId?: string;
  stashLocation?: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  startAt: number;
  endAt?: number;
  location?: string;
  source: CalendarEventSource;
  externalId?: string;
  checklist: EventChecklistItem[];
  createdAt: number;
  updatedAt: number;
  isDemo?: boolean;
}

export interface UserSettings {
  id: "default";
  theme: AppTheme;
  rolloverHour: number;
  pinnedTaskId: string | null;
  demoModeEnabled: boolean;
  timerRunning: boolean;
  timerStartedAt: number | null;
  timerAccumulatedSeconds: number;
  updatedAt: number;
}
