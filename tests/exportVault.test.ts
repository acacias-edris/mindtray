import { createElement } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearVault,
  getAllCalendarEvents,
  getAllTasks,
  getSettings,
  putStashItem,
  putTask,
  saveSettings,
} from "../src/lib/db";
import {
  buildJsonVaultExport,
  buildMarkdownVaultExport,
  resolveIcsProxyEndpoint,
  triggerLocalDownload,
  VAULT_EXPORT_SCHEMA_VERSION,
  type VaultExportSnapshot,
} from "../src/lib/exportVault";
import { SettingsTray } from "../src/components/ui/SettingsTray";

function makeSampleSnapshot(
  overrides: Partial<VaultExportSnapshot> = {},
): VaultExportSnapshot {
  return {
    exportedAt: "2026-12-21T16:59:06.000Z",
    tasks: [
      {
        id: "task-1",
        title: "Renew car insurance",
        context: "Check policy PDF",
        estimate: "10m",
        completed: false,
        pinned: true,
        triageStatus: "top3",
        microStart: "Open insurer login page",
        logicalDate: "2026-12-21",
        sortOrder: 0,
        createdAt: 1_766_300_000_000,
        updatedAt: 1_766_300_100_000,
      },
      {
        id: "task-2",
        title: "Reply to landlord about lease",
        context: "Link https://mindtray.app/r/home-1#roomKey=TOP_SECRET_999",
        completed: true,
        triageStatus: "inbox",
        logicalDate: "2026-12-21",
        sortOrder: 1,
        createdAt: 1_766_300_000_000,
        updatedAt: 1_766_300_200_000,
        completedAt: 1_766_300_200_000,
      },
    ],
    reverseTrackers: [
      {
        id: "tracker-1",
        title: "Clean AC filter",
        category: "Home",
        lastDoneAt: Date.UTC(2026, 10, 14),
        cadenceDays: 30,
        note: "Used mild soap",
        createdAt: 1_766_000_000_000,
        updatedAt: 1_766_000_000_000,
      },
    ],
    stashItems: [
      {
        id: "stash-1",
        name: "Passport",
        zone: "Bedroom",
        location: "Top steel drawer",
        tags: ["docs", "travel"],
        note: "Blue zip pouch | spare photos",
        updatedAt: 1_766_100_000_000,
      },
    ],
    calendarEvents: [
      {
        id: "ev-1",
        title: "Morning flight to Bengaluru",
        startAt: Date.UTC(2026, 11, 22, 4, 30),
        endAt: Date.UTC(2026, 11, 22, 6, 45),
        location: "Terminal 2",
        source: "ics",
        externalId: "flight-uid-1",
        checklist: [
          {
            id: "chk-1",
            label: "Passport",
            checked: true,
            stashItemId: "stash-1",
            stashLocation: "Bedroom → Top steel drawer",
          },
          {
            id: "chk-2",
            label: "Charger & power bank",
            checked: false,
          },
        ],
        createdAt: 1_766_200_000_000,
        updatedAt: 1_766_200_000_000,
      },
    ],
    settings: {
      id: "default",
      theme: "night-owl",
      rolloverHour: 4,
      pinnedTaskId: "task-1",
      demoModeEnabled: false,
      timerRunning: false,
      timerStartedAt: null,
      timerAccumulatedSeconds: 300,
      updatedAt: 1_766_300_300_000,
    },
    roomSecrets: [
      {
        roomId: "home-groceries-1",
        name: "Home Groceries",
        seed: "SUPER_SECRET_ROOM_SEED_XYZ",
        roomKey: "SUPER_SECRET_ROOM_KEY_ABC",
        adminToken: "SUPER_SECRET_ADMIN_TOKEN",
        shareUrl: "https://mindtray.app/r/home-groceries-1#SUPER_SECRET_ROOM_SEED_XYZ",
      },
    ],
    ...overrides,
  };
}

describe("Data Export & SettingsTray (exportVault)", () => {
  beforeEach(async () => {
    await clearVault();
  });

  afterEach(async () => {
    cleanup();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await clearVault();
  });

  it("exports valid JSON with schemaVersion, ISO timestamp, full vault records, and zero leaked #roomKey secrets by default", () => {
    const snapshot = makeSampleSnapshot();
    const rawJson = buildJsonVaultExport(snapshot);
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;

    expect(parsed.schemaVersion).toBe(VAULT_EXPORT_SCHEMA_VERSION);
    expect(parsed.exportedAt).toBe("2026-12-21T16:59:06.000Z");
    expect(Number.isNaN(Date.parse(String(parsed.exportedAt)))).toBe(false);

    expect(parsed.tasks).toHaveLength(2);
    expect(parsed.reverseTrackers).toHaveLength(1);
    expect(parsed.stashItems).toHaveLength(1);
    expect(parsed.calendarEvents).toHaveLength(1);
    expect(parsed.settings).toMatchObject({
      id: "default",
      theme: "night-owl",
      rolloverHour: 4,
      pinnedTaskId: "task-1",
    });

    // Zero leaked room secrets or #roomKey URL fragments by default
    expect("roomSecrets" in parsed).toBe(false);
    expect(rawJson).not.toContain("SUPER_SECRET_ROOM_SEED_XYZ");
    expect(rawJson).not.toContain("SUPER_SECRET_ROOM_KEY_ABC");
    expect(rawJson).not.toContain("SUPER_SECRET_ADMIN_TOKEN");
    expect(rawJson).not.toContain("#roomKey");
    expect(rawJson).not.toContain("TOP_SECRET_999");
  });

  it("includes roomSecrets only when optInIncludeRoomSecrets is explicitly true", () => {
    const snapshot = makeSampleSnapshot();
    const optedInJson = buildJsonVaultExport(snapshot, {
      optInIncludeRoomSecrets: true,
    });
    const parsed = JSON.parse(optedInJson) as {
      roomSecrets?: { roomId: string; seed: string }[];
    };

    expect(parsed.roomSecrets).toHaveLength(1);
    expect(parsed.roomSecrets?.[0]?.seed).toBe("SUPER_SECRET_ROOM_SEED_XYZ");

    const explicitFalseJson = buildJsonVaultExport(
      { ...snapshot, optInIncludeRoomSecrets: true },
      { optInIncludeRoomSecrets: false },
    );
    expect(explicitFalseJson).not.toContain("SUPER_SECRET_ROOM_SEED_XYZ");
    expect(explicitFalseJson).not.toContain("roomSecrets");
  });

  it("formats clean Markdown grouped into Today Tasks, Reverse Trackers, Home Stash, and Calendar Checklists", () => {
    const snapshot = makeSampleSnapshot();
    const markdown = buildMarkdownVaultExport(snapshot);

    expect(markdown).toContain("# MindTray Personal Vault Export");
    expect(markdown).toContain("## Today Tasks");
    expect(markdown).toContain("## Reverse Trackers");
    expect(markdown).toContain("## Home Stash");
    expect(markdown).toContain("## Calendar Checklists");

    // Table rows and domain values
    expect(markdown).toContain("Renew car insurance");
    expect(markdown).toContain("Clean AC filter");
    expect(markdown).toContain("Every 30d");
    expect(markdown).toContain("Passport");
    expect(markdown).toContain("Top steel drawer");
    // Pipe inside note must be escaped so Markdown tables stay aligned
    expect(markdown).toContain("Blue zip pouch \\| spare photos");
    expect(markdown).toContain("### Morning flight to Bengaluru");
    expect(markdown).toContain("Bedroom → Top steel drawer");
    expect(markdown).toContain("Checklist Progress:** 1/2");

    // Never leaks room secrets into Markdown either
    expect(markdown).not.toContain("SUPER_SECRET_ROOM_SEED_XYZ");
    expect(markdown).not.toContain("#roomKey");
    expect(markdown).not.toContain("TOP_SECRET_999");
  });

  it("triggers strictly local Blob downloads and revokes object URL cleanly", () => {
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mindtray-local-test");
    const revokeObjectUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    triggerLocalDownload(
      "mindtray-vault-2026-12-21.json",
      '{"ok":true}',
      "application/json",
    );

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    expect(createObjectUrlSpy.mock.calls[0]?.[0]).toBeInstanceOf(Blob);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith("blob:mindtray-local-test");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("resolves .ics proxy endpoint with VITE_API_BASE_URL or same-origin fallback", () => {
    const feedUrl = "https://calendar.google.com/calendar/ical/abc%40group/basic.ics";

    vi.stubEnv("VITE_API_BASE_URL", "");
    expect(resolveIcsProxyEndpoint(feedUrl)).toBe(
      `/api/ics-proxy?url=${encodeURIComponent(feedUrl)}`,
    );

    vi.stubEnv("VITE_API_BASE_URL", "https://api.mindtray.example/");
    expect(resolveIcsProxyEndpoint(feedUrl)).toBe(
      `https://api.mindtray.example/api/ics-proxy?url=${encodeURIComponent(feedUrl)}`,
    );
  });

  it("persists Night Owl rollover hour via saveSettings/getSettings", async () => {
    const initial = await getSettings();
    expect(initial.rolloverHour).toBe(4);

    await saveSettings({ rolloverHour: 2 });
    const updated = await getSettings();
    expect(updated.rolloverHour).toBe(2);

    await saveSettings({ rolloverHour: 5 });
    expect((await getSettings()).rolloverHour).toBe(5);
  });

  it("updates rollover hour, imports local .ics file with stash badges, and uses calm inline confirm for reset in SettingsTray", async () => {
    await putTask({
      id: "t-seed",
      title: "Call dentist office",
      completed: false,
      triageStatus: "top3",
      logicalDate: "2026-12-21",
      sortOrder: 0,
      createdAt: 1_000,
      updatedAt: 1_000,
    });
    await putStashItem({
      id: "s-ins",
      name: "Insurance Card",
      zone: "Living Room",
      location: "Sideboard tray",
      updatedAt: 1_000,
    });

    const confirmSpy = vi.spyOn(window, "confirm");
    const onRolloverHourChange = vi.fn();

    render(
      createElement(SettingsTray, {
        open: true,
        onClose: vi.fn(),
        onRolloverHourChange,
      }),
    );

    // Wait for initial snapshot load
    await waitFor(() => {
      expect(screen.getByText("Night Owl Rollover Hour")).toBeInTheDocument();
    });

    // Change Night Owl rollover hour from 04:00 to 03:00
    const threeAmButton = screen.getByRole("button", { name: "03:00" });
    fireEvent.click(threeAmButton);
    await waitFor(async () => {
      expect((await getSettings()).rolloverHour).toBe(3);
    });
    expect(onRolloverHourChange).toHaveBeenCalledWith(3);

    // Import local .ics file with Dentist appointment -> auto-matches Insurance Card stash location
    const sampleIcs = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "BEGIN:VEVENT",
      "UID:dentist-visit-42",
      "SUMMARY:Dentist checkup",
      "DTSTART:20261222T100000Z",
      "DTEND:20261222T110000Z",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");

    const fileInput = screen.getByLabelText("Choose local .ics calendar file");
    const icsFile = {
      name: "dentist.ics",
      type: "text/calendar",
      text: async () => sampleIcs,
    } as unknown as File;

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [icsFile] } });
    });

    await waitFor(async () => {
      const events = await getAllCalendarEvents();
      expect(events).toHaveLength(1);
      expect(events[0]?.title).toBe("Dentist checkup");
      expect(
        events[0]?.checklist.some(
          (item) => item.stashLocation === "Living Room → Sideboard tray",
        ),
      ).toBe(true);
    });

    // Inline reset confirmation: Cancel preserves data, Confirm clears vault without window.confirm()
    fireEvent.click(screen.getByRole("button", { name: "Reset to Blank Vault" }));
    expect(
      await screen.findByRole("alertdialog", {
        name: "Confirm resetting to blank vault",
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await getAllTasks()).toHaveLength(1);

    fireEvent.click(
      await screen.findByRole("button", { name: "Reset to Blank Vault" }),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Confirm Reset" }));

    await waitFor(async () => {
      expect(await getAllTasks()).toHaveLength(0);
      expect(await getAllCalendarEvents()).toHaveLength(0);
    });
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it("fetches .ics subscription URL through resolveIcsProxyEndpoint and shows clear errors", async () => {
    vi.stubEnv("VITE_API_BASE_URL", "https://api.mindtray.example");
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Upstream calendar returned an error." }), {
          status: 502,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          [
            "BEGIN:VCALENDAR",
            "VERSION:2.0",
            "BEGIN:VEVENT",
            "UID:flight-99",
            "SUMMARY:Flight to Delhi",
            "DTSTART:20261224T050000Z",
            "END:VEVENT",
            "END:VCALENDAR",
          ].join("\r\n"),
          {
            status: 200,
            headers: { "Content-Type": "text/calendar" },
          },
        ),
      );

    render(
      createElement(SettingsTray, {
        open: true,
        onClose: vi.fn(),
      }),
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Subscription URL (.ics)")).toBeInTheDocument();
    });

    const input = screen.getByLabelText("Subscription URL (.ics)");
    const feedUrl = "https://calendar.google.com/calendar/ical/team/basic.ics";
    fireEvent.change(input, { target: { value: feedUrl } });
    fireEvent.click(screen.getByRole("button", { name: "Fetch .ics" }));

    await waitFor(() => {
      expect(screen.getByText("Upstream calendar returned an error.")).toBeInTheDocument();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      `https://api.mindtray.example/api/ics-proxy?url=${encodeURIComponent(feedUrl)}`,
      expect.objectContaining({ method: "GET" }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Fetch .ics" }));
    await waitFor(async () => {
      const events = await getAllCalendarEvents();
      expect(events).toHaveLength(1);
      expect(events[0]?.title).toBe("Flight to Delhi");
    });
  });
});
