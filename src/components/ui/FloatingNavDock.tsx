import { Archive, ListChecks, Mic, Sun } from "lucide-react";
import { motion } from "motion/react";
import { fastSpatial } from "../../lib/motion";

export type NavTab = "today" | "lists" | "memory";

interface NavItem {
  id: NavTab;
  label: string;
  Icon: typeof Sun;
}

const NAV_ITEMS: NavItem[] = [
  { id: "today", label: "Today", Icon: Sun },
  { id: "lists", label: "Lists", Icon: ListChecks },
  { id: "memory", label: "Memory", Icon: Archive },
];

interface FloatingNavDockProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onVoicePress: () => void;
  isVoiceActive?: boolean;
}

export function FloatingNavDock({
  activeTab,
  onSelectTab,
  onVoicePress,
  isVoiceActive = false,
}: FloatingNavDockProps) {
  return (
    <>
      {/* Lightweight linear fade scrim for 120fps WebView scrolling */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 h-28"
        style={{ background: "var(--scrim-bottom)" }}
      />

      <div
        className="pointer-events-none fixed inset-x-0 z-40 flex justify-center px-4"
        style={{
          bottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
        }}
      >
        <div className="pointer-events-auto flex items-center gap-3 w-full max-w-[420px] justify-center">
          {/* Left / Main M3 Expressive Floating Pill */}
          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-1 rounded-full bg-[var(--surface-container-high)] border border-[var(--border-subtle)] shadow-[var(--shadow-dock)] p-1.5"
          >
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const isActive = activeTab === id;
              return (
                <motion.button
                  key={id}
                  type="button"
                  onClick={() => onSelectTab(id)}
                  aria-current={isActive ? "page" : undefined}
                  whileTap={{ scale: 0.96 }}
                  transition={fastSpatial}
                  className="relative flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-full cursor-pointer select-none"
                >
                  {isActive && (
                    <motion.span
                      layoutId="nav-active-pill"
                      transition={fastSpatial}
                      className="absolute inset-0 rounded-full bg-[var(--accent-terracotta-soft)]"
                    />
                  )}
                  <Icon
                    className={`relative z-10 w-[18px] h-[18px] transition-colors ${
                      isActive
                        ? "text-[var(--accent-terracotta)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  />
                  <span
                    className={`relative z-10 text-[12px] font-semibold tracking-[-0.01em] transition-colors ${
                      isActive
                        ? "text-[var(--accent-terracotta)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  >
                    {label}
                  </span>
                </motion.button>
              );
            })}
          </nav>

          {/* Right Detached Terracotta Hero Voice Mic FAB */}
          <motion.button
            type="button"
            onClick={onVoicePress}
            aria-label="Capture by voice"
            aria-pressed={isVoiceActive}
            animate={{
              borderRadius: isVoiceActive ? 28 : 20,
              scale: isVoiceActive ? 1.04 : 1,
            }}
            whileTap={{ scale: 0.93, borderRadius: 28 }}
            transition={fastSpatial}
            className="relative flex-shrink-0 w-14 h-14 bg-[var(--accent-terracotta)] text-[var(--accent-on-primary)] shadow-[var(--shadow-dock)] flex items-center justify-center cursor-pointer"
          >
            {isVoiceActive && (
              <motion.svg
                aria-hidden="true"
                viewBox="0 0 64 64"
                initial={{ opacity: 0, rotate: -15, scale: 0.88 }}
                animate={{ opacity: 1, rotate: 0, scale: 1.08 }}
                transition={fastSpatial}
                className="absolute inset-0 w-full h-full text-[var(--accent-terracotta)] pointer-events-none"
              >
                <path
                  fill="currentColor"
                  d="M32 2c3.8 0 6.4 3.2 9.9 4.2 3.6 1 7.6-.5 10.3 2.2 2.7 2.7 1.2 6.7 2.2 10.3C55.4 22.2 58.6 24.8 58.6 28.6s-3.2 6.4-4.2 9.9c-1 3.6.5 7.6-2.2 10.3-2.7 2.7-6.7 1.2-10.3 2.2-3.5 1-6.1 4.2-9.9 4.2s-6.4-3.2-9.9-4.2c-3.6-1-7.6.5-10.3-2.2-2.7-2.7-1.2-6.7-2.2-10.3C8.6 35 5.4 32.4 5.4 28.6s3.2-6.4 4.2-9.9c1-3.6-.5-7.6 2.2-10.3 2.7-2.7 6.7-1.2 10.3-2.2C25.6 5.2 28.2 2 32 2Z"
                />
              </motion.svg>
            )}
            <Mic className="relative z-10 w-6 h-6" />
          </motion.button>
        </div>
      </div>
    </>
  );
}
