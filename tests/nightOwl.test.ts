import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROLLOVER_HOUR,
  addDaysToLogicalDate,
  formatDeadZoneDisambiguation,
  formatRemainingLabel,
  getLogicalDate,
  getNightOwlHeader,
} from "../src/lib/nightOwl";

describe("Night Owl Clock", () => {
  it("treats 1:45 AM Tuesday as Monday logical date under default 04:00 rollover", () => {
    // Tuesday, Dec 22, 2026 at 01:45 AM local time
    const now = new Date(2026, 11, 22, 1, 45, 0, 0);

    expect(getLogicalDate(now, DEFAULT_ROLLOVER_HOUR)).toBe("2026-12-21");

    const header = getNightOwlHeader(now, DEFAULT_ROLLOVER_HOUR);
    expect(header.logicalDate).toBe("2026-12-21");
    expect(header.weekday).toBe("Monday");
    expect(header.phase).toBe("Night");
    expect(header.phaseLabel).toBe("Monday Night");
    expect(header.isDeadZone).toBe(true);
    expect(header.remainingLabel).toBe("2h 15m left");
  });

  it("transitions logical date cleanly across the 03:59 -> 04:00 boundary", () => {
    const beforeRollover = new Date(2026, 11, 22, 3, 59, 0, 0);
    const atRollover = new Date(2026, 11, 22, 4, 0, 0, 0);

    expect(getLogicalDate(beforeRollover, 4)).toBe("2026-12-21");
    expect(getNightOwlHeader(beforeRollover, 4).isDeadZone).toBe(true);

    expect(getLogicalDate(atRollover, 4)).toBe("2026-12-22");
    const morningHeader = getNightOwlHeader(atRollover, 4);
    expect(morningHeader.isDeadZone).toBe(false);
    expect(morningHeader.phaseLabel).toBe("Tuesday Morning");
    expect(morningHeader.remainingLabel).toBe("24h left");
  });

  it("handles month and year boundaries when shifting logical dates", () => {
    const newYearsDeadZone = new Date(2027, 0, 1, 2, 10, 0, 0);
    expect(getLogicalDate(newYearsDeadZone, 4)).toBe("2026-12-31");
    expect(addDaysToLogicalDate("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("formats remaining window labels cleanly", () => {
    expect(formatRemainingLabel(2 * 3_600_000)).toBe("2h left");
    expect(formatRemainingLabel(2.25 * 3_600_000)).toBe("2h 15m left");
    expect(formatRemainingLabel(45 * 60_000)).toBe("45m left");
  });

  it("disambiguates dead-zone times and toggles to the next calendar day", () => {
    const now = new Date(2026, 11, 22, 1, 30, 0, 0); // Tue 1:30 AM
    const target = new Date(2026, 11, 22, 11, 0, 0, 0); // Tue 11:00 AM (+9.5 hrs)

    const sameDay = formatDeadZoneDisambiguation(target, now, 4, 0);
    expect(sameDay.isDeadZone).toBe(true);
    expect(sameDay.primaryLabel).toBe("Tue, 11:00 AM (in 9.5 hrs)");
    expect(sameDay.toggleLabel).toBe("Next day (Wed)");

    const nextDay = formatDeadZoneDisambiguation(target, now, 4, 1);
    expect(nextDay.primaryLabel).toBe("Wed, 11:00 AM (in 33.5 hrs)");
    expect(nextDay.toggleLabel).toBe("Back to Tue");
  });
});
