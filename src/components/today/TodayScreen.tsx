import { useState } from "react";
import { ArrowRight, Moon, Sparkles, Sun } from "lucide-react";
import { motion } from "motion/react";
import { fastEffects, slowSpatial } from "../../lib/motion";
import {
  DEMO_EVENT_PREP,
  DEMO_LOGICAL_CLOCK,
  DEMO_MUST_DO_TASKS,
  DEMO_PINNED_TASK,
  DEMO_TRIAGE_BACKLOG,
  type DemoEventPrep,
  type DemoTask,
} from "../../mocks/demoSeed";
import { ExpressiveButton } from "../ui/ExpressiveButton";
import { FloatingTray } from "../ui/FloatingTray";
import { GroupedCardList, GroupedTaskRow } from "../ui/GroupedCard";
import { StateBanner, type ViewStateMode } from "../ui/StateBanner";
import { EventChecklistCard } from "./EventChecklistCard";
import { SingleTaskAnchor } from "./SingleTaskAnchor";

export type AppTheme = "daylight" | "night-owl";

interface TodayScreenProps {
  theme: AppTheme;
  onToggleTheme: () => void;
}

const QA_MODES: { id: ViewStateMode; label: string }[] = [
  { id: "default", label: "Default" },
  { id: "loading", label: "Loading" },
  { id: "empty", label: "Empty" },
  { id: "error", label: "Error" },
];

export function TodayScreen({ theme, onToggleTheme }: TodayScreenProps) {
  const [tasks, setTasks] = useState<DemoTask[]>(DEMO_MUST_DO_TASKS);
  const [eventPrep, setEventPrep] = useState<DemoEventPrep>(DEMO_EVENT_PREP);
  const [viewMode, setViewMode] = useState<ViewStateMode>("default");
  const [isTriageOpen, setIsTriageOpen] = useState(false);

  const showQaSwitcher =
    import.meta.env.DEV ||
    (typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("qa"));

  const activeTasks = tasks.filter((task) => !task.completed);
  const completedTasks = tasks.filter((task) => task.completed);

  const toggleTask = (taskId: string) => {
    setTasks((prev) =>
      prev.map((task) =>
        task.id === taskId ? { ...task, completed: !task.completed } : task,
      ),
    );
  };

  const togglePrepItem = (itemId: string) => {
    setEventPrep((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === itemId ? { ...item, checked: !item.checked } : item,
      ),
    }));
  };

  const resetDemoTasks = () => {
    setTasks(DEMO_MUST_DO_TASKS);
    setViewMode("default");
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={slowSpatial}
      className="mx-auto w-full max-w-[460px] lg:max-w-[960px] px-4 sm:px-6 pt-5 pb-36"
    >
      {/* Hero Logical Clock & Theme Toggle */}
      <header className="flex items-start justify-between gap-4 mb-6">
        <div>
          <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--accent-terracotta)]">
            MindTray · Night Window
          </p>
          <h1 className="mt-1 text-[26px] sm:text-[28px] font-bold tracking-[-0.025em] leading-[1.15] text-[var(--text-primary)] tabular-nums">
            {DEMO_LOGICAL_CLOCK.phaseLabel} · {DEMO_LOGICAL_CLOCK.remainingLabel}
          </h1>
          <p className="mt-1 text-[13px] font-medium text-[var(--text-secondary)]">
            {DEMO_LOGICAL_CLOCK.subtext}
          </p>
        </div>

        <motion.button
          type="button"
          onClick={onToggleTheme}
          aria-label={
            theme === "daylight"
              ? "Switch to Night Owl theme"
              : "Switch to Daylight Paper theme"
          }
          aria-pressed={theme === "night-owl"}
          whileTap={{ scale: 0.94 }}
          transition={fastEffects}
          className="flex-shrink-0 min-h-[44px] px-3.5 rounded-full bg-[var(--surface-container-high)] border border-[var(--border-subtle)] shadow-[var(--shadow-card)] flex items-center gap-2 text-[12px] font-semibold text-[var(--text-primary)] cursor-pointer"
        >
          {theme === "daylight" ? (
            <>
              <Moon className="w-4 h-4 text-[var(--accent-terracotta)]" />
              <span className="hidden sm:inline">Night Owl</span>
            </>
          ) : (
            <>
              <Sun className="w-4 h-4 text-[var(--status-amber)]" />
              <span className="hidden sm:inline">Daylight</span>
            </>
          )}
        </motion.button>
      </header>

      {/* Subtle Dev / QA State Switcher */}
      {showQaSwitcher && (
        <div
          role="group"
          aria-label="Preview view state"
          className="mb-5 inline-flex flex-wrap items-center gap-1 rounded-full bg-[var(--surface-container-low)] border border-[var(--border-subtle)] p-1"
        >
          <span className="px-2.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
            State
          </span>
          {QA_MODES.map((mode) => {
            const selected = viewMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => setViewMode(mode.id)}
                aria-pressed={selected}
                className={`min-h-[36px] px-3 rounded-full text-[12px] font-semibold transition-colors cursor-pointer ${
                  selected
                    ? "bg-[var(--surface-container-high)] text-[var(--text-primary)] shadow-[var(--shadow-card)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {mode.label}
              </button>
            );
          })}
        </div>
      )}

      {viewMode !== "default" ? (
        <StateBanner
          mode={viewMode}
          onEmptyAction={resetDemoTasks}
          onRetry={() => setViewMode("default")}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] gap-6 lg:gap-8 items-start">
          {/* Left Column: Top 3 Must-Dos & Reality Check Triage */}
          <div className="space-y-4">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                Top 3 Must-Dos
              </h2>
              <span className="text-[12px] font-semibold text-[var(--text-secondary)] tabular-nums">
                {completedTasks.length}/{tasks.length} done
              </span>
            </div>

            {activeTasks.length > 0 ? (
              <GroupedCardList ariaLabel="Active must-do tasks">
                {activeTasks.map((task, index) => (
                  <GroupedTaskRow
                    key={task.id}
                    title={task.title}
                    subtitle={task.context}
                    trailing={task.estimate}
                    completed={false}
                    isFirst={index === 0}
                    isLast={index === activeTasks.length - 1}
                    onToggle={() => toggleTask(task.id)}
                  />
                ))}
              </GroupedCardList>
            ) : (
              <StateBanner
                mode="empty"
                emptyTitle="All 3 must-dos wrapped up for tonight."
                emptyActionLabel="Reset sample tasks"
                onEmptyAction={resetDemoTasks}
              />
            )}

            {completedTasks.length > 0 && (
              <div className="pt-2 space-y-2">
                <p className="px-1 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--status-sage)]">
                  Checked off tonight
                </p>
                <GroupedCardList ariaLabel="Completed tasks">
                  {completedTasks.map((task, index) => (
                    <GroupedTaskRow
                      key={task.id}
                      title={task.title}
                      subtitle="Tap to move back to active"
                      trailing={task.estimate}
                      completed
                      isFirst={index === 0}
                      isLast={index === completedTasks.length - 1}
                      onToggle={() => toggleTask(task.id)}
                    />
                  ))}
                </GroupedCardList>
              </div>
            )}

            {/* Reality Check Triage Trigger */}
            <div className="pt-1 flex items-center justify-between rounded-[20px] bg-[var(--surface-container-low)] border border-[var(--border-subtle)] px-4 py-2.5">
              <div className="flex items-center gap-2.5">
                <Sparkles className="w-4 h-4 text-[var(--accent-terracotta)]" />
                <span className="text-[13px] font-medium text-[var(--text-secondary)]">
                  {DEMO_TRIAGE_BACKLOG.length} quieter items parked off-tray
                </span>
              </div>
              <ExpressiveButton
                variant="ghost"
                size="sm"
                onClick={() => setIsTriageOpen(true)}
                className="text-[var(--accent-terracotta)]"
              >
                <span>Triage {DEMO_TRIAGE_BACKLOG.length} more</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </ExpressiveButton>
            </div>
          </div>

          {/* Right Column (Desktop Rail): Pin Anchor + Upcoming Event Prep */}
          <div className="space-y-4">
            <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
              Focus Anchor
            </h2>
            <SingleTaskAnchor task={DEMO_PINNED_TASK} />

            <div className="pt-2 space-y-3">
              <h2 className="px-1 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                Upcoming Prep
              </h2>
              <EventChecklistCard
                event={eventPrep}
                onToggleItem={togglePrepItem}
              />
            </div>
          </div>
        </div>
      )}

      {/* Reality Check Triage Preview Tray */}
      <FloatingTray
        open={isTriageOpen}
        onClose={() => setIsTriageOpen(false)}
        title="Reality Check Triage"
        subtitle="Parked outside tonight's Top 3 so your evening stays calm."
      >
        <GroupedCardList ariaLabel="Parked backlog tasks">
          {DEMO_TRIAGE_BACKLOG.map((item, index) => (
            <div
              key={item.id}
              style={{
                borderTopLeftRadius: index === 0 ? 24 : 6,
                borderTopRightRadius: index === 0 ? 24 : 6,
                borderBottomLeftRadius:
                  index === DEMO_TRIAGE_BACKLOG.length - 1 ? 24 : 6,
                borderBottomRightRadius:
                  index === DEMO_TRIAGE_BACKLOG.length - 1 ? 24 : 6,
              }}
              className="bg-[var(--surface-card)] border border-[var(--border-subtle)] px-4 py-3 flex items-center justify-between gap-3"
            >
              <div>
                <p className="text-[14px] font-semibold text-[var(--text-primary)]">
                  {item.title}
                </p>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {item.context}
                </p>
              </div>
              <span className="text-[12px] font-semibold text-[var(--text-secondary)] tabular-nums">
                {item.estimate}
              </span>
            </div>
          ))}
        </GroupedCardList>

        <div className="mt-4 flex justify-end">
          <ExpressiveButton
            variant="tonal"
            size="sm"
            onClick={() => setIsTriageOpen(false)}
          >
            Keep them parked for tomorrow
          </ExpressiveButton>
        </div>
      </FloatingTray>
    </motion.div>
  );
}
