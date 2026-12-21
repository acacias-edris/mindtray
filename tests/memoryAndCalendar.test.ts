import { describe, expect, it } from "vitest";
import {
  buildGoogleCalendarTemplateUrl,
  formatStashLocation,
  matchStashLocation,
  parseIcsEvents,
  suggestPrepChecklist,
} from "../src/lib/calendarIcs";
import {
  getLentToPerson,
  searchStashItems,
  setLentToTag,
} from "../src/components/memory/MemoryScreen";
import {
  getDaysSinceLast,
  getTrackerUrgency,
  isReferenceTracker,
  sortReverseTrackers,
  type ReverseTrackerLike,
} from "../src/components/memory/ReverseTrackerRow";
import type { StashItem } from "../src/types/domain";

const MS_PER_DAY = 86_400_000;
const FIXED_NOW = Date.UTC(2026, 11, 21, 12, 0, 0);

function makeTracker(
  overrides: Partial<ReverseTrackerLike> & { id: string; title: string },
): ReverseTrackerLike {
  return {
    lastDoneAt: FIXED_NOW,
    cadenceDays: 30,
    createdAt: FIXED_NOW - 1000 * MS_PER_DAY,
    updatedAt: FIXED_NOW,
    ...overrides,
  };
}

function makeStash(
  overrides: Partial<StashItem> & { id: string; name: string; location: string },
): StashItem {
  return {
    updatedAt: FIXED_NOW,
    ...overrides,
  };
}

describe("Reverse Tracker urgency sorting", () => {
  it("scores never-done active trackers as 9999.0 and sorts them first", () => {
    const neverDone = makeTracker({
      id: "never",
      title: "Inspect smoke detector",
      lastDoneAt: null,
      cadenceDays: 90,
    });
    const overdueBiweekly = makeTracker({
      id: "ac",
      title: "Clean AC filter",
      lastDoneAt: FIXED_NOW - 19 * MS_PER_DAY,
      cadenceDays: 14,
    });
    const underQuarterly = makeTracker({
      id: "water",
      title: "Flush water heater",
      lastDoneAt: FIXED_NOW - 30 * MS_PER_DAY,
      cadenceDays: 90,
    });
    const referenceOld = makeTracker({
      id: "paint",
      title: "Living room repainted",
      lastDoneAt: FIXED_NOW - 900 * MS_PER_DAY,
      cadenceDays: undefined,
    });

    expect(getTrackerUrgency(neverDone, FIXED_NOW)).toBe(9999.0);
    expect(getTrackerUrgency(overdueBiweekly, FIXED_NOW)).toBeCloseTo(19 / 14, 5);
    expect(getTrackerUrgency(underQuarterly, FIXED_NOW)).toBeCloseTo(30 / 90, 5);
    expect(getTrackerUrgency(referenceOld, FIXED_NOW)).toBe(-1);
    expect(isReferenceTracker(referenceOld)).toBe(true);
    expect(isReferenceTracker(neverDone)).toBe(false);

    const { active, reference } = sortReverseTrackers(
      [referenceOld, underQuarterly, overdueBiweekly, neverDone],
      FIXED_NOW,
    );

    expect(active.map((t) => t.id)).toEqual(["never", "ac", "water"]);
    expect(reference.map((t) => t.id)).toEqual(["paint"]);
  });

  it("computes days since last completion cleanly and handles null", () => {
    expect(getDaysSinceLast(null, FIXED_NOW)).toBeNull();
    expect(getDaysSinceLast(FIXED_NOW - 19 * MS_PER_DAY, FIXED_NOW)).toBe(19);
    expect(getDaysSinceLast(FIXED_NOW + 5000, FIXED_NOW)).toBe(0);
  });
});

describe("Home Stash synonym search and Lent To tags", () => {
  const stashFixture: StashItem[] = [
    makeStash({
      id: "s-adapter",
      name: "Type-C Power Adapter",
      zone: "Study",
      location: "Cable Pouch",
      tags: ["laptop", "travel"],
    }),
    makeStash({
      id: "s-specs",
      name: "Spare Spectacles",
      zone: "Bedroom",
      location: "Nightstand",
      tags: ["lent-to:Meera"],
    }),
    makeStash({
      id: "s-glasses",
      name: "Reading Glasses",
      zone: "Living Room",
      location: "Side Table",
    }),
    makeStash({
      id: "s-chabi",
      name: "Terrace Chabi",
      zone: "Hallway",
      location: "Key Hook",
    }),
    makeStash({
      id: "s-keys",
      name: "Spare House Keys",
      zone: "Study",
      location: "Blue Study Box",
    }),
    makeStash({
      id: "s-docs",
      name: "Important Documents & Insurance Folder",
      zone: "Bedroom",
      location: "Top Drawer",
    }),
    makeStash({
      id: "s-passport",
      name: "Passport",
      zone: "Bedroom",
      location: "Top Drawer",
    }),
  ];

  it("matches bidirectional stash synonyms accurately", () => {
    expect(searchStashItems(stashFixture, "charger").map((i) => i.id)).toContain(
      "s-adapter",
    );

    expect(searchStashItems(stashFixture, "glasses").map((i) => i.id)).toEqual(
      expect.arrayContaining(["s-specs", "s-glasses"]),
    );
    expect(
      searchStashItems(stashFixture, "spectacles").map((i) => i.id),
    ).toEqual(expect.arrayContaining(["s-specs", "s-glasses"]));

    expect(searchStashItems(stashFixture, "keys").map((i) => i.id)).toEqual(
      expect.arrayContaining(["s-chabi", "s-keys"]),
    );
    expect(searchStashItems(stashFixture, "chabi").map((i) => i.id)).toEqual(
      expect.arrayContaining(["s-chabi", "s-keys"]),
    );

    expect(searchStashItems(stashFixture, "passport").map((i) => i.id)).toEqual(
      expect.arrayContaining(["s-docs", "s-passport"]),
    );
    expect(
      searchStashItems(stashFixture, "documents").map((i) => i.id),
    ).toEqual(expect.arrayContaining(["s-docs", "s-passport"]));
  });

  it("manages lent-to tags and allows searching by borrower", () => {
    expect(getLentToPerson(stashFixture[1])).toBe("Meera");
    expect(getLentToPerson(stashFixture[0])).toBeNull();
    expect(searchStashItems(stashFixture, "Meera").map((i) => i.id)).toEqual([
      "s-specs",
    ]);

    const updated = setLentToTag(["laptop"], "Rohan");
    expect(updated).toEqual(["laptop", "lent-to:Rohan"]);
    expect(setLentToTag(updated, null)).toEqual(["laptop"]);
  });

  it("formats Room → Spot location labels without duplicating the zone", () => {
    expect(
      formatStashLocation({ zone: "Bedroom", location: "Top Drawer" }),
    ).toBe("Bedroom → Top Drawer");
    expect(
      formatStashLocation({ zone: "Bedroom", location: "Bedroom → Top Drawer" }),
    ).toBe("Bedroom → Top Drawer");
    expect(formatStashLocation({ location: "Blue Study Box" })).toBe(
      "Blue Study Box",
    );
  });
});

describe(".ics VEVENT parsing", () => {
  const sampleIcs = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MindTray//Test//EN",
    "BEGIN:VEVENT",
    "UID:evt-utc-flight",
    "SUMMARY:Flight to Bengaluru (AI-505",
    " Terminal 2)",
    "DTSTART:20261224T043000Z",
    "DTEND:20261224T070000Z",
    "LOCATION:DEL Airport\\, Terminal 3",
    "DESCRIPTION:Bring passport and\\nboarding pass",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:evt-local-dentist",
    "SUMMARY:Dentist Checkup",
    "DTSTART:20261223T103000",
    "DTEND:20261223T113000",
    "LOCATION:Smile Care Clinic",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:evt-all-day-rent",
    "SUMMARY:Pay Rent",
    "DTSTART;VALUE=DATE:20261225",
    "DTEND;VALUE=DATE:20261226",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:evt-declined",
    "SUMMARY:Optional Sync",
    "DTSTART:20261222T090000Z",
    "ATTENDEE;PARTSTAT=DECLINED;CN=Me:mailto:me@example.com",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:evt-transparent",
    "SUMMARY:Work From Home Reminder",
    "DTSTART:20261222T080000Z",
    "TRANSP:TRANSPARENT",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  it("unfolds folded lines, parses UTC/local/all-day dates, and skips declined/transparent events", () => {
    const events = parseIcsEvents(sampleIcs);
    expect(events.map((e) => e.uid)).toEqual([
      "evt-local-dentist",
      "evt-utc-flight",
      "evt-all-day-rent",
    ]);

    const flight = events.find((e) => e.uid === "evt-utc-flight")!;
    expect(flight.title).toBe("Flight to Bengaluru (AI-505Terminal 2)");
    expect(flight.startAt).toBe(Date.UTC(2026, 11, 24, 4, 30, 0));
    expect(flight.endAt).toBe(Date.UTC(2026, 11, 24, 7, 0, 0));
    expect(flight.isAllDay).toBe(false);
    expect(flight.location).toBe("DEL Airport, Terminal 3");
    expect(flight.description).toBe("Bring passport and\nboarding pass");

    const dentist = events.find((e) => e.uid === "evt-local-dentist")!;
    expect(dentist.startAt).toBe(new Date(2026, 11, 23, 10, 30, 0, 0).getTime());
    expect(dentist.isAllDay).toBe(false);

    const rent = events.find((e) => e.uid === "evt-all-day-rent")!;
    expect(rent.startAt).toBe(new Date(2026, 11, 25, 0, 0, 0, 0).getTime());
    expect(rent.isAllDay).toBe(true);
  });

  it("can optionally include declined and transparent events", () => {
    const allEvents = parseIcsEvents(sampleIcs, {
      includeDeclined: true,
      includeTransparent: true,
    });
    expect(allEvents).toHaveLength(5);
    expect(allEvents.map((e) => e.uid)).toEqual(
      expect.arrayContaining(["evt-declined", "evt-transparent"]),
    );
  });
});

describe("Prep-checklist suggestions and Home Stash location matching", () => {
  const stashItems: StashItem[] = [
    makeStash({
      id: "doc-folder",
      name: "Passport",
      zone: "Bedroom",
      location: "Top Drawer",
    }),
    makeStash({
      id: "ins-card",
      name: "Insurance Card",
      zone: "Bedroom",
      location: "Top Drawer",
    }),
    makeStash({
      id: "spare-keys",
      name: "Spare house keys",
      zone: "Study",
      location: "Blue Study Box",
    }),
  ];

  it("matches Insurance Card and Passport to Bedroom → Top Drawer", () => {
    expect(matchStashLocation("Insurance Card", stashItems)).toEqual({
      stashItemId: "ins-card",
      stashLocation: "Bedroom → Top Drawer",
    });
    expect(matchStashLocation("Passport", stashItems)).toEqual({
      stashItemId: "doc-folder",
      stashLocation: "Bedroom → Top Drawer",
    });
  });

  it("suggests prep checklists for flight, doctor, dentist, trip, and rent with stash badges", () => {
    const flightPrep = suggestPrepChecklist("Flight to Mumbai", stashItems);
    const passportItem = flightPrep.find((item) => item.label === "Passport");
    expect(passportItem?.stashLocation).toBe("Bedroom → Top Drawer");
    expect(flightPrep.some((i) => /boarding pass/i.test(i.label))).toBe(true);

    const doctorPrep = suggestPrepChecklist("Annual Doctor Visit", stashItems);
    const doctorInsurance = doctorPrep.find(
      (item) => item.label === "Insurance Card",
    );
    expect(doctorInsurance?.stashLocation).toBe("Bedroom → Top Drawer");
    expect(doctorPrep.some((i) => /prescriptions/i.test(i.label))).toBe(true);

    const dentistPrep = suggestPrepChecklist("Dentist Appointment", stashItems);
    expect(
      dentistPrep.find((item) => item.label === "Insurance Card")?.stashLocation,
    ).toBe("Bedroom → Top Drawer");
    expect(dentistPrep.some((i) => /dental records/i.test(i.label))).toBe(true);

    const tripPrep = suggestPrepChecklist("Goa Weekend Trip", stashItems);
    expect(
      tripPrep.find((item) => item.label === "Passport")?.stashLocation,
    ).toBe("Bedroom → Top Drawer");
    expect(
      tripPrep.find((item) => /house keys/i.test(item.label))?.stashLocation,
    ).toBe("Study → Blue Study Box");

    const rentPrep = suggestPrepChecklist("Monthly Rent Payment", stashItems);
    expect(rentPrep.some((i) => /meter reading/i.test(i.label))).toBe(true);
    expect(rentPrep.some((i) => /agreement/i.test(i.label))).toBe(true);
  });
});

describe("Google Calendar template deep-link builder", () => {
  it("builds a zero-OAuth calendar.google.com TEMPLATE URL with UTC dates and details", () => {
    const startAt = Date.UTC(2026, 11, 22, 5, 30, 0);
    const endAt = Date.UTC(2026, 11, 22, 6, 15, 0);

    const rawUrl = buildGoogleCalendarTemplateUrl({
      title: "Renew car insurance",
      startAt,
      endAt,
      location: "Home desk",
      details: "Policy PDF in Bedroom → Top Drawer",
    });

    const parsed = new URL(rawUrl);
    expect(parsed.origin).toBe("https://calendar.google.com");
    expect(parsed.pathname).toBe("/calendar/render");
    expect(parsed.searchParams.get("action")).toBe("TEMPLATE");
    expect(parsed.searchParams.get("text")).toBe("Renew car insurance");
    expect(parsed.searchParams.get("dates")).toBe(
      "20261222T053000Z/20261222T061500Z",
    );
    expect(parsed.searchParams.get("location")).toBe("Home desk");
    expect(parsed.searchParams.get("details")).toBe(
      "Policy PDF in Bedroom → Top Drawer",
    );
  });

  it("defaults endAt to 1 hour after startAt when omitted", () => {
    const startAt = Date.UTC(2026, 11, 22, 10, 0, 0);
    const parsed = new URL(
      buildGoogleCalendarTemplateUrl({ title: "Quick errand", startAt }),
    );
    expect(parsed.searchParams.get("dates")).toBe(
      "20261222T100000Z/20261222T110000Z",
    );
  });
});
