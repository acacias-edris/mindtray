export const DEFAULT_ROLLOVER_HOUR = 4;
const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const SHORT_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export type DayPhase = "Morning" | "Afternoon" | "Evening" | "Night";

export interface NightOwlHeader {
  logicalDate: string;
  weekday: string;
  phase: DayPhase;
  phaseLabel: string;
  eyebrow: string;
  remainingLabel: string;
  subtext: string;
  isDeadZone: boolean;
  rolloverHour: number;
  msRemaining: number;
}

export interface DeadZoneDisambiguation {
  isDeadZone: boolean;
  dateLabel: string;
  relativeLabel: string;
  primaryLabel: string;
  resolvedDate: Date;
  dayOffset: number;
  toggleLabel: string;
}

function clampRolloverHour(rolloverHour: number): number {
  if (!Number.isFinite(rolloverHour)) return DEFAULT_ROLLOVER_HOUR;
  const rounded = Math.floor(rolloverHour);
  if (rounded < 0) return 0;
  if (rounded > 12) return 12;
  return rounded;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatIsoDateLocal(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function getLogicalDate(
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_ROLLOVER_HOUR,
): string {
  const safeRollover = clampRolloverHour(rolloverHour);
  const shifted = new Date(now.getTime() - safeRollover * MS_PER_HOUR);
  return formatIsoDateLocal(shifted);
}

export function parseLogicalDate(logicalDate: string): Date {
  const [yearStr, monthStr, dayStr] = logicalDate.split("-");
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

export function addDaysToLogicalDate(logicalDate: string, days: number): string {
  const d = parseLogicalDate(logicalDate);
  d.setDate(d.getDate() + days);
  return formatIsoDateLocal(d);
}

export function getNextRollover(
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_ROLLOVER_HOUR,
): Date {
  const safeRollover = clampRolloverHour(rolloverHour);
  const next = new Date(now.getTime());
  next.setHours(safeRollover, 0, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setDate(next.getDate() + 1);
  }
  return next;
}

export function getRolloverMsRemaining(
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_ROLLOVER_HOUR,
): number {
  return Math.max(0, getNextRollover(now, rolloverHour).getTime() - now.getTime());
}

export function formatRemainingLabel(msRemaining: number): string {
  const totalMinutes = Math.max(1, Math.ceil(msRemaining / MS_PER_MINUTE));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0) return `${minutes}m left`;
  if (minutes === 0) return `${hours}h left`;
  return `${hours}h ${minutes}m left`;
}

function getPhaseInfo(
  localHour: number,
  rolloverHour: number,
): { phase: DayPhase; eyebrow: string; subtext: string; isDeadZone: boolean } {
  const isDeadZone = localHour < rolloverHour;

  if (isDeadZone) {
    return {
      phase: "Night",
      eyebrow: "Night Owl Window",
      subtext: `Day rolls over at ${pad2(rolloverHour)}:00 — keep only what matters tonight`,
      isDeadZone: true,
    };
  }

  if (localHour < 12) {
    return {
      phase: "Morning",
      eyebrow: "Morning Window",
      subtext: "Calm start — choose up to 3 things that matter today",
      isDeadZone: false,
    };
  }

  if (localHour < 17) {
    return {
      phase: "Afternoon",
      eyebrow: "Afternoon Window",
      subtext: "Steady pace — park extra ideas off-tray for tomorrow",
      isDeadZone: false,
    };
  }

  if (localHour < 21) {
    return {
      phase: "Evening",
      eyebrow: "Evening Window",
      subtext: "Quiet wind-down window — keep only what matters tonight",
      isDeadZone: false,
    };
  }

  return {
    phase: "Night",
    eyebrow: "Late Night Window",
    subtext: `Still today until ${pad2(rolloverHour)}:00 — wrap up gently`,
    isDeadZone: false,
  };
}

export function getNightOwlHeader(
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_ROLLOVER_HOUR,
): NightOwlHeader {
  const safeRollover = clampRolloverHour(rolloverHour);
  const logicalDate = getLogicalDate(now, safeRollover);
  const logicalDay = parseLogicalDate(logicalDate);
  const weekday = WEEKDAYS[logicalDay.getDay()];
  const { phase, eyebrow, subtext, isDeadZone } = getPhaseInfo(
    now.getHours(),
    safeRollover,
  );
  const msRemaining = getRolloverMsRemaining(now, safeRollover);
  const remainingLabel = formatRemainingLabel(msRemaining);

  return {
    logicalDate,
    weekday,
    phase,
    phaseLabel: `${weekday} ${phase}`,
    eyebrow,
    remainingLabel,
    subtext,
    isDeadZone,
    rolloverHour: safeRollover,
    msRemaining,
  };
}

function formatTime12h(date: Date): string {
  const hours24 = date.getHours();
  const minutes = date.getMinutes();
  const suffix = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${pad2(minutes)} ${suffix}`;
}

export function formatRelativeHours(diffMs: number): string {
  const absHours = Math.abs(diffMs) / MS_PER_HOUR;
  const roundedHalf = Math.round(absHours * 2) / 2;
  const value = Number.isInteger(roundedHalf)
    ? String(roundedHalf)
    : roundedHalf.toFixed(1);
  const unit = roundedHalf === 1 ? "hr" : "hrs";

  if (diffMs >= 0) {
    if (absHours < 1) {
      const mins = Math.max(1, Math.round(diffMs / MS_PER_MINUTE));
      return `in ${mins}m`;
    }
    return `in ${value} ${unit}`;
  }
  return `${value} ${unit} ago`;
}

export function formatDeadZoneDisambiguation(
  targetDate: Date,
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_ROLLOVER_HOUR,
  dayOffset: number = 0,
): DeadZoneDisambiguation {
  const safeRollover = clampRolloverHour(rolloverHour);
  const isDeadZone = now.getHours() < safeRollover;
  const normalizedOffset = dayOffset === 0 ? 0 : 1;

  const resolvedDate = new Date(targetDate.getTime());
  if (normalizedOffset !== 0) {
    resolvedDate.setDate(resolvedDate.getDate() + normalizedOffset);
  }

  const dateLabel = `${SHORT_WEEKDAYS[resolvedDate.getDay()]}, ${formatTime12h(resolvedDate)}`;
  const relativeLabel = formatRelativeHours(resolvedDate.getTime() - now.getTime());

  const altDate = new Date(targetDate.getTime());
  if (normalizedOffset === 0) {
    altDate.setDate(altDate.getDate() + 1);
  }
  const altWeekday = SHORT_WEEKDAYS[altDate.getDay()];
  const toggleLabel =
    normalizedOffset === 0 ? `Next day (${altWeekday})` : `Back to ${altWeekday}`;

  return {
    isDeadZone,
    dateLabel,
    relativeLabel,
    primaryLabel: `${dateLabel} (${relativeLabel})`,
    resolvedDate,
    dayOffset: normalizedOffset,
    toggleLabel,
  };
}
