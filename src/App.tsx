import { useEffect, useState } from "react";
import { Archive, ListChecks, Mic } from "lucide-react";
import { MotionConfig, motion } from "motion/react";
import { TodayScreen, type AppTheme } from "./components/today/TodayScreen";
import { ExpressiveButton } from "./components/ui/ExpressiveButton";
import {
  FloatingNavDock,
  type NavTab,
} from "./components/ui/FloatingNavDock";
import { FloatingTray } from "./components/ui/FloatingTray";
import { slowSpatial } from "./lib/motion";
import { DEMO_VOICE_SNIPPETS } from "./mocks/demoSeed";

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("today");
  const [theme, setTheme] = useState<AppTheme>("daylight");
  const [isVoiceTrayOpen, setIsVoiceTrayOpen] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === "daylight" ? "night-owl" : "daylight"));
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-dvh bg-[var(--surface-canvas)] text-[var(--text-primary)] transition-colors">
        <main>
          {activeTab === "today" && (
            <TodayScreen theme={theme} onToggleTheme={handleToggleTheme} />
          )}

          {activeTab === "lists" && (
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={slowSpatial}
              aria-label="Lists preview"
              className="mx-auto max-w-[460px] px-4 pt-8 pb-36"
            >
              <div className="rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-subtle)] p-6 shadow-[var(--shadow-card)]">
                <span className="inline-flex w-10 h-10 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta)] items-center justify-center">
                  <ListChecks className="w-5 h-5" />
                </span>
                <h1 className="mt-3 text-[22px] font-bold tracking-[-0.02em]">
                  Lists & Shared Rooms
                </h1>
                <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
                  Household groceries, errands, and encrypted shared trays arrive in Milestones 2–4.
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
              className="mx-auto max-w-[460px] px-4 pt-8 pb-36"
            >
              <div className="rounded-[24px] bg-[var(--surface-card)] border border-[var(--border-subtle)] p-6 shadow-[var(--shadow-card)]">
                <span className="inline-flex w-10 h-10 rounded-full bg-[var(--status-amber-soft)] text-[var(--status-amber)] items-center justify-center">
                  <Archive className="w-5 h-5" />
                </span>
                <h1 className="mt-3 text-[22px] font-bold tracking-[-0.02em]">
                  Memory · Stash & Reverse Tracker
                </h1>
                <p className="mt-1.5 text-[14px] text-[var(--text-secondary)]">
                  Home Stash locations and “How long since I changed the AC filter?” trackers land in Milestone 3.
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
        />

        {/* Dummy Voice Capture Preview Tray */}
        <FloatingTray
          open={isVoiceTrayOpen}
          onClose={() => setIsVoiceTrayOpen(false)}
          title="Voice Capture Preview"
          subtitle="Speak naturally in English or Hinglish — live routing arrives in Milestone 3."
        >
          <div className="space-y-2.5">
            {DEMO_VOICE_SNIPPETS.map((snippet) => (
              <div
                key={snippet.id}
                className="rounded-[18px] bg-[var(--surface-card)] border border-[var(--border-subtle)] px-4 py-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--accent-terracotta)]">
                    <Mic className="w-3.5 h-3.5" />
                    <span>{snippet.tag}</span>
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
                    → {snippet.routedTo}
                  </span>
                </div>
                <p className="mt-1 text-[14px] font-medium text-[var(--text-primary)]">
                  “{snippet.transcript}”
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 flex justify-end">
            <ExpressiveButton
              variant="primary"
              size="sm"
              onClick={() => setIsVoiceTrayOpen(false)}
            >
              Done previewing
            </ExpressiveButton>
          </div>
        </FloatingTray>
      </div>
    </MotionConfig>
  );
}

export default App;
