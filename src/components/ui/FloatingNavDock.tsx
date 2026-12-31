import { Archive, ListChecks, Mic, Sun } from "lucide-react";
import { motion } from "motion/react";
import { hapticSelection } from "../../lib/haptics";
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
  hidden?: boolean;
}

export function FloatingNavDock({
  activeTab,
  onSelectTab,
  onVoicePress,
  isVoiceActive = false,
  hidden = false,
}: FloatingNavDockProps) {
  return (
    <div
      aria-hidden={hidden || undefined}
      inert={hidden ? true : undefined}
      className={hidden ? "opacity-0 pointer-events-none" : undefined}
    >
      {/* Lightweight opaque-bottom linear fade scrim so scrolling cards never peek behind dock */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 h-[112px] bg-[linear-gradient(to_top,var(--surface-canvas)_54%,color-mix(in_srgb,var(--surface-canvas)_82%,transparent)_78%,transparent_100%)]"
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
            className="h-[56px] p-1 flex items-center gap-1 rounded-full bg-[var(--surface-container-high)] shadow-[var(--shadow-dock)]"
          >
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const isActive = activeTab === id;
              return (
                <motion.button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (!isActive) void hapticSelection();
                    onSelectTab(id);
                  }}
                  aria-current={isActive ? "page" : undefined}
                  whileTap={{ scale: 0.96 }}
                  transition={fastSpatial}
                  className="relative flex items-center justify-center gap-2 h-full min-h-[44px] px-4 rounded-full cursor-pointer select-none"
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
                        ? "text-[var(--accent-terracotta-text)]"
                        : "text-[var(--text-secondary)]"
                    }`}
                  />
                  <span
                    className={`relative z-10 text-[12px] font-semibold tracking-[-0.01em] transition-colors ${
                      isActive
                        ? "text-[var(--accent-terracotta-text)]"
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
            className="relative shrink-0 w-14 h-14 bg-[var(--accent-terracotta)] text-[var(--accent-on-primary)] shadow-[var(--shadow-dock)] grid place-items-center cursor-pointer"
          >
            <Mic className="relative z-10 w-6 h-6" />
          </motion.button>
        </div>
      </div>
    </div>
  );
}
