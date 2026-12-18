import { useEffect, useState } from "react";
import { Archive, ListChecks, Mic, ShieldAlert } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import { TodayScreen, type AppTheme } from "./components/today/TodayScreen";
import { ExpressiveButton } from "./components/ui/ExpressiveButton";
import {
  FloatingNavDock,
  type NavTab,
} from "./components/ui/FloatingNavDock";
import { FloatingTray } from "./components/ui/FloatingTray";
import { GroupedCard, GroupedCardList } from "./components/ui/GroupedCard";
import { slowSpatial } from "./lib/motion";
import { DEMO_VOICE_SNIPPETS } from "./mocks/demoSeed";

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("today");
  const [theme, setTheme] = useState<AppTheme>("daylight");
  const [isVoiceTrayOpen, setIsVoiceTrayOpen] = useState(false);
  const [isTriageTrayOpen, setIsTriageTrayOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === "daylight" ? "night-owl" : "daylight"));
  };

  const isAnyTrayOpen = isVoiceTrayOpen || isTriageTrayOpen;

  return (
    <MotionConfig reducedMotion="user">
      <div className="w-full min-h-dvh bg-[var(--surface-canvas)] text-[var(--text-primary)] transition-colors">
        <main className="w-full">
          {activeTab === "today" && (
            <TodayScreen
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onTrayOpenChange={setIsTriageTrayOpen}
            />
          )}

          {activeTab === "lists" && (
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={slowSpatial}
              aria-label="Lists preview"
              className="mx-auto w-full max-w-[460px] px-4 pt-8 pb-[calc(116px+env(safe-area-inset-bottom))]"
            >
              <div className="rounded-[24px] bg-[var(--surface-card)] p-6">
                <span className="inline-flex w-10 h-10 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] items-center justify-center">
                  <ListChecks className="w-5 h-5" />
                </span>
                <h1 className="mt-3 text-[22px] font-bold tracking-[-0.02em]">
                  Lists & Shared Rooms
                </h1>
                <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
                  Household groceries, shared errands, and calm room trays stay neatly grouped here.
                </p>
                <div className="mt-4">
                  <ExpressiveButton
                    variant="tonal"
                    size="sm"
                    onClick={() => setActiveTab("today")}
                  >
                    Back to Today
                  </ExpressiveButton>
                </div>
              </div>
            </motion.section>
          )}

          {activeTab === "memory" && (
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={slowSpatial}
              aria-label="Memory preview"
              className="mx-auto w-full max-w-[460px] px-4 pt-8 pb-[calc(116px+env(safe-area-inset-bottom))]"
            >
              <div className="rounded-[24px] bg-[var(--surface-card)] p-6">
                <span className="inline-flex w-10 h-10 rounded-full bg-[var(--status-amber-soft)] text-[var(--status-amber-text)] items-center justify-center">
                  <Archive className="w-5 h-5" />
                </span>
                <h1 className="mt-3 text-[22px] font-bold tracking-[-0.02em]">
                  Home Stash & Reverse Trackers
                </h1>
                <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
                  Where spare items live and how many days ago you last changed the AC filter.
                </p>
                <div className="mt-4">
                  <ExpressiveButton
                    variant="tonal"
                    size="sm"
                    onClick={() => setActiveTab("today")}
                  >
                    Back to Today
                  </ExpressiveButton>
                </div>
              </div>
            </motion.section>
          )}
        </main>

        <FloatingNavDock
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onVoicePress={() => setIsVoiceTrayOpen((prev) => !prev)}
          isVoiceActive={isVoiceTrayOpen}
          hidden={isAnyTrayOpen}
        />

        {/* Voice Capture Preview Tray */}
        <FloatingTray
          open={isVoiceTrayOpen}
          onClose={() => setIsVoiceTrayOpen(false)}
          title="Voice Capture Preview"
          subtitle="Speak naturally in English or Hinglish — personal notes route directly, shared items pause in an Airlock."
        >
          <GroupedCardList ariaLabel="Voice routing examples">
            {DEMO_VOICE_SNIPPETS.map((snippet, index) => {
              const isAirlock = snippet.tag === "Shared Airlock";
              return (
                <GroupedCard
                  key={snippet.id}
                  isFirst={index === 0}
                  isLast={index === DEMO_VOICE_SNIPPETS.length - 1}
                  className={`px-4 py-3 ${
                    isAirlock
                      ? "!bg-[var(--status-amber-soft)] border border-[var(--status-amber-border)]"
                      : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[12px] font-semibold whitespace-nowrap shrink-0 ${
                        isAirlock
                          ? "text-[var(--status-amber-text)]"
                          : "text-[var(--accent-terracotta-text)]"
                      }`}
                    >
                      {isAirlock ? (
                        <ShieldAlert className="w-3.5 h-3.5 text-[var(--status-amber)] shrink-0" />
                      ) : (
                        <Mic className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{snippet.tag}</span>
                    </span>
                    <span
                      className={`min-w-0 truncate text-[11px] font-semibold ${
                        isAirlock
                          ? "text-[var(--status-amber-text)]"
                          : "text-[var(--text-secondary)]"
                      }`}
                    >
                      → {snippet.routedTo}
                    </span>
                  </div>
                  <p className="mt-1 text-[14px] font-medium text-[var(--text-primary)]">
                    “{snippet.transcript}”
                  </p>
                </GroupedCard>
              );
            })}
          </GroupedCardList>

          <div className="mt-4 flex justify-end">
            <ExpressiveButton
              variant="primary"
              size="sm"
              onClick={() => setIsVoiceTrayOpen(false)}
            >
              Done
            </ExpressiveButton>
          </div>
        </FloatingTray>
      </div>
    </MotionConfig>
  );
}

export default App;
