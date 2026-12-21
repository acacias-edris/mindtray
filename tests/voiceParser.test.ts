import { describe, expect, it } from "vitest";
import { parseVoiceTranscript } from "../src/lib/voiceParser";

// Tuesday, Dec 22, 2026 at 01:45 AM local time (Monday logical night, dead zone under 04:00 rollover)
const DEAD_ZONE_NOW = new Date(2026, 11, 22, 1, 45, 0, 0);
// Tuesday, Dec 22, 2026 at 10:00 AM local time (normal daytime)
const DAYTIME_NOW = new Date(2026, 11, 22, 10, 0, 0, 0);

describe("parseVoiceTranscript", () => {
  it("parses the exact 1:45 AM Hinglish demo utterance into 3 accurate actions", () => {
    const transcript =
      "Remind me tomorrow at 11 AM to renew car insurance, I kept the spare key in the blue study box, and add 5 kg atta—actually 10 kg atta—to home groceries";

    const result = parseVoiceTranscript(transcript, DEAD_ZONE_NOW, 4);

    expect(result.rawTranscript).toBe(transcript);
    expect(result.actions).toHaveLength(3);

    const [taskAction, stashAction, listAction] = result.actions;

    expect(taskAction.route).toBe("TASK");
    expect(taskAction.target).toBe("personal_task");
    expect(taskAction.title).toMatch(/renew car insurance/i);
    expect(taskAction.isDeadZoneAmbiguous).toBe(true);
    expect(taskAction.dueIso).toBeDefined();
    expect(taskAction.altDueIso).toBeDefined();
    const dueMs = new Date(taskAction.dueIso!).getTime();
    const altDueMs = new Date(taskAction.altDueIso!).getTime();
    expect(dueMs).toBeGreaterThan(DEAD_ZONE_NOW.getTime());
    expect(altDueMs).toBeGreaterThan(dueMs);
    expect(Math.round((altDueMs - dueMs) / 3_600_000)).toBe(24);
    expect(new Date(dueMs).getHours()).toBe(11);
    expect(new Date(dueMs).getDate()).toBe(22);
    expect(new Date(altDueMs).getDate()).toBe(23);

    expect(stashAction.route).toBe("STASH");
    expect(stashAction.target).toBe("home_stash");
    expect(stashAction.item).toMatch(/spare key/i);
    expect(stashAction.location).toMatch(/blue study box/i);
    expect(stashAction.room).toBe("Study");

    expect(listAction.route).toBe("SHARED_LIST");
    expect(listAction.target).toBe("shared_room");
    expect(listAction.quantity).toBe("10 kg");
    expect(listAction.item).toBe("Atta");
    expect(listAction.airlockRequired).toBe(true);
  });

  it("handles comma-separated repair without em-dashes", () => {
    const result = parseVoiceTranscript(
      "add 5 kg atta, actually 10 kg atta, to home groceries",
      DEAD_ZONE_NOW,
      4,
    );

    expect(result.actions).toHaveLength(1);
    const [action] = result.actions;
    expect(action.route).toBe("SHARED_LIST");
    expect(action.quantity).toBe("10 kg");
    expect(action.item).toBe("Atta");
    expect(action.airlockRequired).toBe(true);
    expect(action.room).toBe("Home Groceries");
  });

  it("preserves item noun on quantity-only repair without em-dashes", () => {
    const result = parseVoiceTranscript(
      "add 2 kg atta actually 5 kg to home groceries",
      DEAD_ZONE_NOW,
      4,
    );

    expect(result.actions).toHaveLength(1);
    const [action] = result.actions;
    expect(action.route).toBe("SHARED_LIST");
    expect(action.quantity).toBe("5 kg");
    expect(action.item).toBe("Atta");
    expect(action.airlockRequired).toBe(true);
  });

  it("splits multi-item grocery comma lists and aliases Hinglish nouns", () => {
    const result = parseVoiceTranscript(
      "Buy milk, eggs, and dhaniya",
      DAYTIME_NOW,
      4,
    );

    expect(result.actions).toHaveLength(3);
    expect(result.actions.every((a) => a.route === "SHARED_LIST")).toBe(true);
    expect(result.actions.every((a) => a.airlockRequired === true)).toBe(true);
    expect(result.actions.map((a) => a.item)).toEqual([
      "Milk",
      "Eggs",
      "Coriander (Dhaniya)",
    ]);
  });

  it("detects explicit REVERSE_LOG utterances", () => {
    const result = parseVoiceTranscript(
      "I just cleaned the AC filter today",
      DAYTIME_NOW,
      4,
    );

    expect(result.actions).toHaveLength(1);
    const [action] = result.actions;
    expect(action.route).toBe("REVERSE_LOG");
    expect(action.target).toBe("reverse_tracker");
    expect(action.title).toMatch(/cleaned/i);
    expect(action.title).toMatch(/AC filter/i);
    expect(action.timeHint).toBe("Today");
  });

  it("applies word-level Hinglish aliasing cleanly without double-wrapping", () => {
    const result = parseVoiceTranscript("buy fresh dhaniya", DAYTIME_NOW, 4);

    expect(result.actions).toHaveLength(1);
    expect(result.actions[0].route).toBe("SHARED_LIST");
    expect(result.actions[0].item).toBe("Fresh Coriander (Dhaniya)");
    expect(result.actions[0].airlockRequired).toBe(true);

    const aloo = parseVoiceTranscript("add 500 g aloo to pantry", DAYTIME_NOW, 4);
    expect(aloo.actions).toHaveLength(1);
    expect(aloo.actions[0].quantity).toBe("500 g");
    expect(aloo.actions[0].item).toBe("Potato (Aloo)");
  });

  it("routes timed non-grocery purchases to TASK while preserving due time", () => {
    const result = parseVoiceTranscript(
      "buy concert tickets tomorrow at 5pm",
      DAYTIME_NOW,
      4,
    );

    expect(result.actions).toHaveLength(1);
    const [action] = result.actions;
    expect(action.route).toBe("TASK");
    expect(action.target).toBe("personal_task");
    expect(action.airlockRequired).toBeUndefined();
    expect(action.dueIso).toBeDefined();

    const due = new Date(action.dueIso!);
    expect(due.getDate()).toBe(23);
    expect(due.getHours()).toBe(17);
    expect(due.getMinutes()).toBe(0);
  });

  it("prevents past-time scheduling at 01:45 AM for upcoming 2:30 AM reminders", () => {
    const result = parseVoiceTranscript(
      "Remind me at 2:30 AM to check laundry",
      DEAD_ZONE_NOW,
      4,
    );

    expect(result.actions).toHaveLength(1);
    const [action] = result.actions;
    expect(action.route).toBe("TASK");
    expect(action.title).toMatch(/check laundry/i);
    expect(action.dueIso).toBeDefined();

    const due = new Date(action.dueIso!);
    expect(due.getTime()).toBeGreaterThan(DEAD_ZONE_NOW.getTime());
    expect(due.getFullYear()).toBe(2026);
    expect(due.getMonth()).toBe(11);
    expect(due.getDate()).toBe(22);
    expect(due.getHours()).toBe(2);
    expect(due.getMinutes()).toBe(30);
    expect(action.isDeadZoneAmbiguous).toBe(true);
    expect(action.altDueIso).toBeDefined();
  });

  it("parses deterministically under fast performance budget", () => {
    const utterance =
      "Remind me tomorrow at 11 AM to renew car insurance, I kept the spare key in the blue study box, and add 5 kg atta—actually 10 kg atta—to home groceries";

    // Cold JIT bound
    const cold = parseVoiceTranscript(utterance, DEAD_ZONE_NOW, 4);
    expect(cold.parseMs).toBeLessThan(50);

    // Warm deterministic check (average over 20 runs)
    let totalMs = 0;
    for (let i = 0; i < 20; i += 1) {
      totalMs += parseVoiceTranscript(utterance, DEAD_ZONE_NOW, 4).parseMs;
    }
    expect(totalMs / 20).toBeLessThan(5);
  });

  it("returns empty actions for blank transcripts", () => {
    const result = parseVoiceTranscript("   ", DEAD_ZONE_NOW, 4);
    expect(result.rawTranscript).toBe("");
    expect(result.actions).toEqual([]);
  });
});
