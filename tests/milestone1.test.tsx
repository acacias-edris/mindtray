import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import App from "../src/App";
import { clearVault, seedDemoData } from "../src/lib/db";
import { getLogicalDate } from "../src/lib/nightOwl";

beforeEach(async () => {
  await clearVault();
  await seedDemoData(getLogicalDate());
});

afterEach(async () => {
  cleanup();
  await clearVault();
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
      screen.getByRole("dialog", { name: "Voice Capture Preview" }),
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

  it("toggles data-theme between daylight and night-owl", () => {
    render(<App />);

    expect(document.documentElement.getAttribute("data-theme")).toBe("daylight");

    const toggleButton = screen.getByRole("button", {
      name: /Switch to Night Owl theme/i,
    });
    fireEvent.click(toggleButton);
    expect(document.documentElement.getAttribute("data-theme")).toBe("night-owl");

    const toggleBackButton = screen.getByRole("button", {
      name: /Switch to Daylight Paper theme/i,
    });
    fireEvent.click(toggleBackButton);
    expect(document.documentElement.getAttribute("data-theme")).toBe("daylight");
  });
});
