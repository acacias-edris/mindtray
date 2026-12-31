import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "../src/App";
import { clearVault, getAllTasks, seedDemoData } from "../src/lib/db";
import { clearRoomsDb, getAllSavedRooms } from "../src/lib/hlc";
import { getLogicalDate } from "../src/lib/nightOwl";
import { DEMO_HINGLISH_VOICE_UTTERANCE } from "../src/mocks/demoSeed";

beforeEach(async () => {
  window.sessionStorage.clear();
  await clearVault();
  await clearRoomsDb();
  await seedDemoData(getLogicalDate());
});

afterEach(async () => {
  cleanup();
  window.sessionStorage.clear();
  await clearVault();
  await clearRoomsDb();
  document.documentElement.setAttribute("data-theme", "daylight");
});

describe("Milestone 1: Visual North Star", () => {
  it("renders the 3 labeled nav tabs and hides the dock when Voice Capture tray opens", () => {
    render(<App />);

    const nav = screen.getByRole("navigation", { name: "Primary navigation" });
    expect(within(nav).getByRole("button", { name: "Today" })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Lists" })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Memory" })).toBeInTheDocument();

    const micFab = screen.getByRole("button", { name: "Capture by voice" });
    expect(micFab).toBeInTheDocument();

    fireEvent.click(micFab);
    expect(
      screen.getByRole("dialog", { name: "Voice Capture" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Primary navigation" }),
    ).not.toBeInTheDocument();
  });

  it("updates grouped state and corner-morphing metadata when checking off a task", async () => {
    render(<App />);

    const activeList = await screen.findByRole("list", {
      name: "Active must-do tasks",
    });
    const initialItems = within(activeList).getAllByRole("listitem");
    expect(initialItems).toHaveLength(3);
    expect(initialItems[0]).toHaveAttribute("data-first", "true");
    expect(initialItems[0]).toHaveAttribute("data-top-radius", "24");
    expect(initialItems[0]).toHaveAttribute("data-bottom-radius", "6");
    expect(initialItems[1]).toHaveAttribute("data-top-radius", "6");
    expect(initialItems[1]).toHaveAttribute("data-bottom-radius", "6");
    expect(initialItems[2]).toHaveAttribute("data-top-radius", "6");
    expect(initialItems[2]).toHaveAttribute("data-bottom-radius", "24");

    const firstTaskCheckbox = within(activeList).getByRole("checkbox", {
      name: /Renew car insurance/i,
    });
    fireEvent.click(firstTaskCheckbox);

    await waitFor(() => {
      const updatedActiveItems = within(activeList).getAllByRole("listitem");
      expect(updatedActiveItems).toHaveLength(2);
      expect(updatedActiveItems[0]).toHaveAttribute("data-first", "true");
      expect(updatedActiveItems[0]).toHaveAttribute("data-top-radius", "24");
    });

    const completedList = await screen.findByRole("list", {
      name: "Completed tasks",
    });
    const completedCheckbox = within(completedList).getByRole("checkbox", {
      name: /Renew car insurance/i,
    });
    expect(completedCheckbox).toHaveAttribute("aria-checked", "true");
  });

  it("toggles data-theme between daylight and night-owl and syncs theme-color meta", () => {
    render(<App />);

    expect(document.documentElement.getAttribute("data-theme")).toBe("daylight");
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
    ).toBe("#F8F4EE");

    const toggleButton = screen.getByRole("button", {
      name: /Switch to Night Owl theme/i,
    });
    fireEvent.click(toggleButton);
    expect(document.documentElement.getAttribute("data-theme")).toBe("night-owl");
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
    ).toBe("#171412");

    const toggleBackButton = screen.getByRole("button", {
      name: /Switch to Daylight Paper theme/i,
    });
    fireEvent.click(toggleBackButton);
    expect(document.documentElement.getAttribute("data-theme")).toBe("daylight");
    expect(
      document.querySelector('meta[name="theme-color"]')?.getAttribute("content"),
    ).toBe("#F8F4EE");
  });

  it("opens SettingsTray from header gear button and hides FloatingNavDock", async () => {
    render(<App />);

    const settingsBtn = screen.getByRole("button", { name: "Open Settings" });
    fireEvent.click(settingsBtn);

    expect(
      await screen.findByRole("dialog", { name: "Settings & Vault" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("navigation", { name: "Primary navigation" }),
    ).not.toBeInTheDocument();
  });

  it("wires full 1:45 AM Demo flow from blank vault through voice utterance and clean reset", async () => {
    await clearVault();
    await clearRoomsDb();

    render(<App />);

    const tryDemoBtn = await screen.findByRole("button", {
      name: "Try 1:45 AM Demo",
    });
    fireEvent.click(tryDemoBtn);

    await waitFor(() => {
      expect(document.documentElement.getAttribute("data-theme")).toBe("night-owl");
      expect(
        screen.getByText("Demo Clock: 1:45 AM · Monday Night"),
      ).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { name: "Monday Night" }),
      ).toBeInTheDocument();
    });

    expect((await getAllTasks()).length).toBeGreaterThan(0);
    expect((await getAllSavedRooms()).length).toBe(1);

    fireEvent.click(
      screen.getByRole("button", { name: "Run 1:45 AM Voice Utterance" }),
    );
    const scratchpad = await screen.findByLabelText("Typed Scratchpad");
    await waitFor(() => {
      expect(scratchpad).toHaveValue(DEMO_HINGLISH_VOICE_UTTERANCE);
    });

    fireEvent.click(screen.getByRole("button", { name: "Close Voice Capture" }));
    await waitFor(() => {
      // AnimatePresence marks the exiting dialog inert in jsdom while restoring nav dock immediately
      const dialog = screen.queryByRole("dialog", { name: "Voice Capture" });
      if (dialog) {
        expect(dialog).toHaveAttribute("inert");
      }
      expect(
        screen.getByRole("navigation", { name: "Primary navigation" }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Exit & Reset" }));
    await waitFor(async () => {
      expect(await getAllTasks()).toEqual([]);
      expect(await getAllSavedRooms()).toEqual([]);
      expect(document.documentElement.getAttribute("data-theme")).toBe("daylight");
      expect(
        screen.getByRole("button", { name: "Try 1:45 AM Demo" }),
      ).toBeInTheDocument();
    });
  });
});
