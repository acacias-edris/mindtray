import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  ExternalLink,
  Gift,
  Link2,
  Lock,
  Moon,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingBasket,
  Sun,
  Trash2,
  UserRound,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import {
  parseRoomShareUrl,
  sanitizeExternalLink,
  type RoomEntryKind,
  type RoomItemState,
} from "../../lib/cryptoRoom";
import {
  getActiveRoomId,
  getAllSavedRooms,
  getLocalMemberProfile,
  saveLocalMemberProfile,
  type AvatarColorToken,
  type LocalMemberProfile,
  type SavedRoomRecord,
} from "../../lib/hlc";
import { fastSpatial, slowSpatial } from "../../lib/motion";
import { encodeQrMatrix } from "../../lib/qrCode";
import { DEMO_SHARED_ROOM_ITEMS } from "../../mocks/demoSeed";
import {
  RoomSyncSession,
  createLocalRoom,
  getRoomShareLink,
  saveJoinedRoom,
  type DecryptedRoomItem,
  type RoomStatusSnapshot,
} from "../../lib/roomSync";
import type { AppTheme } from "../../types/domain";
import { ExpressiveButton } from "../ui/ExpressiveButton";
import { FloatingTray } from "../ui/FloatingTray";
import { GroupedCard, GroupedCardList } from "../ui/GroupedCard";
import { StateBanner, type ViewStateMode } from "../ui/StateBanner";
import { MemberClaimModal, getAvatarSwatch } from "./MemberClaimModal";

interface SharedRoomScreenProps {
  theme: AppTheme;
  onToggleTheme: () => void;
  onOpenSettings?: () => void;
  onTrayOpenChange?: (open: boolean) => void;
  vaultVersion?: number;
  demoModeActive?: boolean;
  initialRoomLink?: { roomId: string; seed: string } | null;
  onConsumeInitialRoomLink?: () => void;
}

interface SoftDeleteUndoToast {
  item: DecryptedRoomItem;
  expiresAt: number;
}

// Native WakeLockSentinel is typed in lib.dom.d.ts; keep runtime guard for older WebViews.

const NEXT_STATE: Record<RoomItemState, RoomItemState> = {
  open: "claimed",
  claimed: "done",
  done: "open",
};

const STATE_LABEL: Record<RoomItemState, string> = {
  open: "Open",
  claimed: "Claimed",
  done: "Done",
};

function ensureNoReferrerMeta(): () => void {
  if (typeof document === "undefined") return () => {};
  const existing = document.querySelector<HTMLMetaElement>(
    'meta[name="referrer"]',
  );
  if (existing) {
    const prev = existing.getAttribute("content");
    existing.setAttribute("content", "no-referrer");
    return () => {
      if (prev === null) {
        existing.remove();
      } else {
        existing.setAttribute("content", prev);
      }
    };
  }
  const meta = document.createElement("meta");
  meta.setAttribute("name", "referrer");
  meta.setAttribute("content", "no-referrer");
  document.head.appendChild(meta);
  return () => {
    meta.remove();
  };
}

function QrSvgCode({ value }: { value: string }) {
  const matrix = useMemo(() => encodeQrMatrix(value), [value]);

  if (!matrix) {
    return (
      <div className="rounded-[18px] bg-[var(--surface-container-low)] p-4 text-center text-[13px] text-[var(--text-secondary)]">
        Share link is ready to copy below.
      </div>
    );
  }

  const quietZone = 4;
  const viewSize = matrix.size + quietZone * 2;

  return (
    <div
      data-theme="daylight"
      className="mx-auto w-[216px] h-[216px] rounded-[20px] bg-[var(--surface-card)] border border-[var(--border-subtle)] p-3 grid place-items-center"
    >
      <svg
        role="img"
        aria-label="QR code for encrypted household room link"
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        className="w-full h-full"
        shapeRendering="crispEdges"
      >
        <rect width={viewSize} height={viewSize} fill="var(--surface-card)" />
        {matrix.modules.map((row, r) =>
          row.map((isDark, c) =>
            isDark ? (
              <rect
                key={`${r}-${c}`}
                x={c + quietZone}
                y={r + quietZone}
                width={1}
                height={1}
                fill="var(--text-primary)"
              />
            ) : null,
          ),
        )}
      </svg>
    </div>
  );
}

export function SharedRoomScreen({
  theme,
  onToggleTheme,
  onOpenSettings,
  onTrayOpenChange,
  vaultVersion = 0,
  demoModeActive = false,
  initialRoomLink = null,
  onConsumeInitialRoomLink,
}: SharedRoomScreenProps) {
  const [rooms, setRooms] = useState<SavedRoomRecord[]>([]);
  const [activeRoom, setActiveRoom] = useState<SavedRoomRecord | null>(null);
  const [memberProfile, setMemberProfile] =
    useState<LocalMemberProfile | null>(null);
  const [items, setItems] = useState<DecryptedRoomItem[]>([]);
  const [syncStatus, setSyncStatus] = useState<RoomStatusSnapshot>({
    connectionStatus: "idle",
    pendingCount: 0,
    hasPin: false,
    clockOffsetMs: 0,
  });

  const [category, setCategory] = useState<RoomEntryKind>("check_item");
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Add item form
  const [newTitle, setNewTitle] = useState("");
  const [newQtyOrNote, setNewQtyOrNote] = useState("");
  const [newLinkUrl, setNewLinkUrl] = useState("");
  const [formNotice, setFormNotice] = useState<string | null>(null);

  // Inline meta edit (independent `enc_meta` HLC write)
  const [editingMetaId, setEditingMetaId] = useState<string | null>(null);
  const [editingQty, setEditingQty] = useState("");
  const [editingLink, setEditingLink] = useState("");

  // Room setup / join form
  const [createRoomName, setCreateRoomName] = useState("Home Groceries");
  const [createRoomPin, setCreateRoomPin] = useState("");
  const [joinLinkInput, setJoinLinkInput] = useState("");
  const [setupError, setSetupError] = useState<string | null>(null);

  // Modals / trays
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isClearedOpen, setIsClearedOpen] = useState(false);
  const [isJoinSheetOpen, setIsJoinSheetOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [adminPinDraft, setAdminPinDraft] = useState("");
  const [adminPinNotice, setAdminPinNotice] = useState<string | null>(null);

  // 30s Undo soft-delete toast
  const [undoToast, setUndoToast] = useState<SoftDeleteUndoToast | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  // Supermarket Keep Screen Awake (navigator.wakeLock)
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [wakeLockNote, setWakeLockNote] = useState<string | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const wakeLockSupported =
    typeof navigator !== "undefined" &&
    "wakeLock" in navigator &&
    typeof navigator.wakeLock?.request === "function";

  // Mobile compact disclosure bar for E2EE / telemetry summary (P0-1)
  const [isMobilePrivacyOpen, setIsMobilePrivacyOpen] = useState(false);

  const sessionRef = useRef<RoomSyncSession | null>(null);

  // Security Invariant 6: Enforce no-referrer meta on /r/* and SharedRoomScreen.
  useEffect(() => {
    return ensureNoReferrerMeta();
  }, []);

  // Report tray open state so FloatingNavDock hides cleanly behind trays.
  useEffect(() => {
    const anyOpen =
      isProfileModalOpen ||
      isPinModalOpen ||
      isShareOpen ||
      isClearedOpen ||
      isJoinSheetOpen;
    onTrayOpenChange?.(anyOpen);
  }, [
    isProfileModalOpen,
    isPinModalOpen,
    isShareOpen,
    isClearedOpen,
    isJoinSheetOpen,
    onTrayOpenChange,
  ]);

  // Clean up wake lock & undo timer on unmount.
  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
      }
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        void wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
      sessionRef.current?.destroy();
      sessionRef.current = null;
    };
  }, []);

  const openSessionForRoom = useCallback(
    async (room: SavedRoomRecord, options?: { initPin?: string }) => {
      sessionRef.current?.destroy();
      const session = new RoomSyncSession(
        room,
        {
          onItemsChanged: (nextItems) => {
            setItems(nextItems);
          },
          onStatusChanged: (nextStatus) => {
            setSyncStatus(nextStatus);
            if (
              nextStatus.connectionStatus === "pin_required" ||
              nextStatus.connectionStatus === "pin_locked"
            ) {
              setIsPinModalOpen(true);
            } else if (nextStatus.connectionStatus === "synced") {
              setIsPinModalOpen(false);
            }
          },
        },
        options,
      );
      sessionRef.current = session;
      const initialItems = await session.init();
      setItems(initialItems);
      setActiveRoom(room);
      if (!demoModeActive) {
        void session.connect();
      }
    },
    [demoModeActive],
  );

  const loadInitialState = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const [profile, allRooms, activeId] = await Promise.all([
        getLocalMemberProfile(),
        getAllSavedRooms(),
        getActiveRoomId(),
      ]);
      setMemberProfile(profile);

      if (initialRoomLink) {
        const joined = await saveJoinedRoom({
          roomId: initialRoomLink.roomId,
          seed: initialRoomLink.seed,
        });
        const refreshed = await getAllSavedRooms();
        setRooms(refreshed);
        await openSessionForRoom(joined);
        onConsumeInitialRoomLink?.();
        return;
      }

      setRooms(allRooms);
      const selected =
        allRooms.find((r) => r.roomId === activeId) ?? allRooms[0] ?? null;
      if (selected) {
        await openSessionForRoom(selected);
      } else {
        setActiveRoom(null);
        setItems([]);
      }
    } catch {
      setLoadError(
        "Could not open your encrypted household room from local storage.",
      );
    } finally {
      setIsLoading(false);
    }
  }, [initialRoomLink, onConsumeInitialRoomLink, openSessionForRoom]);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  // Reload decrypted items when voice airlock dispatches a new encrypted entry.
  useEffect(() => {
    if (vaultVersion === 0 || !sessionRef.current) return;
    void sessionRef.current.getItems().then((nextItems) => {
      setItems(nextItems);
    });
  }, [vaultVersion]);

  const effectiveMember: LocalMemberProfile = useMemo(
    () =>
      memberProfile ?? {
        id: "default",
        displayName: "You",
        avatarColorToken: "terracotta",
        updatedAt: 0,
      },
    [memberProfile],
  );

  const activeItems = useMemo(
    () => items.filter((item) => !item.deleted && item.kind === category),
    [items, category],
  );

  const groceryCount = useMemo(
    () =>
      items.filter((item) => !item.deleted && item.kind === "check_item").length,
    [items],
  );

  const wishCount = useMemo(
    () =>
      items.filter((item) => !item.deleted && item.kind === "wish_request")
        .length,
    [items],
  );

  const recentlyCleared = useMemo(
    () =>
      items
        .filter((item) => item.deleted)
        .sort((a, b) => (b.deletedAtMs ?? 0) - (a.deletedAtMs ?? 0)),
    [items],
  );

  const shareUrl = useMemo(
    () => (activeRoom ? getRoomShareLink(activeRoom) : ""),
    [activeRoom],
  );

  const handleToggleWakeLock = async () => {
    setWakeLockNote(null);
    if (wakeLockActive && wakeLockRef.current) {
      try {
        await wakeLockRef.current.release();
      } catch {
        // Ignore release errors.
      }
      wakeLockRef.current = null;
      setWakeLockActive(false);
      return;
    }

    if (
      typeof navigator === "undefined" ||
      !("wakeLock" in navigator) ||
      typeof navigator.wakeLock?.request !== "function"
    ) {
      setWakeLockActive(false);
      setWakeLockNote(
        "Screen Wake Lock is unavailable in this browser. Keep display timeout high while shopping.",
      );
      return;
    }

    try {
      const sentinel = await navigator.wakeLock.request("screen");
      sentinel.addEventListener("release", () => {
        setWakeLockActive(false);
        wakeLockRef.current = null;
      });
      wakeLockRef.current = sentinel;
      setWakeLockActive(true);
    } catch {
      setWakeLockActive(false);
      setWakeLockNote(
        "Could not keep the screen awake (battery saver or permission blocked it).",
      );
    }
  };

  const handleSaveProfile = async (profile: {
    displayName: string;
    avatarColorToken: AvatarColorToken;
  }) => {
    const saved = await saveLocalMemberProfile(profile);
    setMemberProfile(saved);
  };

  const handleCreateRoom = async (event?: FormEvent) => {
    event?.preventDefault();
    setSetupError(null);
    const pinTrim = createRoomPin.trim();
    if (pinTrim && !/^\d{4}$/.test(pinTrim)) {
      setSetupError("Optional room PIN must be exactly 4 digits.");
      return;
    }

    const room = await createLocalRoom({
      name: createRoomName.trim() || "Home Groceries",
      hasPin: Boolean(pinTrim),
    });
    const allRooms = await getAllSavedRooms();
    setRooms(allRooms);
    setCreateRoomPin("");
    setIsJoinSheetOpen(false);
    await openSessionForRoom(room, pinTrim ? { initPin: pinTrim } : undefined);
    setIsShareOpen(true);
  };

  const handleJoinRoomSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSetupError(null);
    const parsed = parseRoomShareUrl(joinLinkInput);
    if (!parsed) {
      setSetupError(
        "Paste a valid room link containing /r/<roomId>#<secretSeed>.",
      );
      return;
    }
    const room = await saveJoinedRoom({
      roomId: parsed.roomId,
      seed: parsed.seed,
      name: "Shared Household",
    });
    const allRooms = await getAllSavedRooms();
    setRooms(allRooms);
    setJoinLinkInput("");
    setIsJoinSheetOpen(false);
    await openSessionForRoom(room);
  };

  const handleAddItem = async (event: FormEvent) => {
    event.preventDefault();
    setFormNotice(null);
    if (!sessionRef.current) return;
    const cleanedTitle = newTitle.trim();
    if (!cleanedTitle) return;

    let validatedLink: string | undefined;
    if (category === "wish_request" && newLinkUrl.trim()) {
      const safe = sanitizeExternalLink(newLinkUrl);
      if (!safe) {
        setFormNotice("Wish links must start with https:// or http://.");
        return;
      }
      validatedLink = safe;
    }

    await sessionRef.current.addItem({
      kind: category,
      title: cleanedTitle,
      qtyNote: newQtyOrNote.trim() || undefined,
      linkUrl: validatedLink,
      member: effectiveMember,
    });

    setNewTitle("");
    setNewQtyOrNote("");
    setNewLinkUrl("");
  };

  const handleCycleState = async (item: DecryptedRoomItem) => {
    if (!sessionRef.current) return;
    const nextState = NEXT_STATE[item.state];
    await sessionRef.current.updateItemState({
      item,
      nextState,
      member: effectiveMember,
    });
  };

  const handleStartEditMeta = (item: DecryptedRoomItem) => {
    setEditingMetaId(item.entryId);
    setEditingQty(item.qtyNote ?? "");
    setEditingLink(item.linkUrl ?? "");
    setFormNotice(null);
  };

  const handleSaveMeta = async (item: DecryptedRoomItem) => {
    if (!sessionRef.current) return;
    let validatedLink: string | undefined;
    if (item.kind === "wish_request" && editingLink.trim()) {
      const safe = sanitizeExternalLink(editingLink);
      if (!safe) {
        setFormNotice("Wish links must start with https:// or http://.");
        return;
      }
      validatedLink = safe;
    }

    await sessionRef.current.updateItemMeta({
      item,
      qtyNote: editingQty.trim() || undefined,
      linkUrl: validatedLink,
    });
    setEditingMetaId(null);
    setEditingQty("");
    setEditingLink("");
  };

  const handleSoftDelete = async (item: DecryptedRoomItem) => {
    if (!sessionRef.current) return;
    await sessionRef.current.setItemDeleted({
      item,
      deleted: true,
      member: effectiveMember,
    });

    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoToast({
      item,
      expiresAt: Date.now() + 30_000,
    });
    undoTimerRef.current = window.setTimeout(() => {
      setUndoToast(null);
      undoTimerRef.current = null;
    }, 30_000);
  };

  const handleRestoreItem = async (item: DecryptedRoomItem) => {
    if (!sessionRef.current) return;
    await sessionRef.current.setItemDeleted({
      item,
      deleted: false,
      member: effectiveMember,
    });
    if (undoToast?.item.entryId === item.entryId) {
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
        undoTimerRef.current = null;
      }
      setUndoToast(null);
    }
  };

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2_200);
    } catch {
      setCopiedLink(false);
    }
  };

  const handleAdminPinUpdate = (newPin: string | null) => {
    if (!sessionRef.current) return;
    if (newPin !== null && !/^\d{4}$/.test(newPin)) {
      setAdminPinNotice("PIN must be exactly 4 digits.");
      return;
    }
    const sent = sessionRef.current.updatePin(newPin);
    if (sent) {
      setAdminPinDraft("");
      setAdminPinNotice(
        newPin === null
          ? "PIN gate removed — existing items stay encrypted."
          : "PIN updated without re-encrypting any items.",
      );
    } else {
      setAdminPinNotice(
        "Connect to the sync server to rotate the server-side PIN gate.",
      );
    }
  };

  const handleLoadSampleList = async () => {
    if (!sessionRef.current) return;
    for (const sample of DEMO_SHARED_ROOM_ITEMS) {
      await sessionRef.current.hydrateDemoItemLocalOnly({
        kind: sample.kind,
        title: sample.title,
        qtyNote: sample.qtyNote,
        linkUrl: sample.linkUrl,
        state: sample.state,
        member: effectiveMember,
        claimedMember:
          sample.state !== "open" && sample.claimedByName
            ? {
                id: `demo-${sample.claimedByName}`.toLowerCase(),
                displayName: sample.claimedByName,
                avatarColorToken: sample.claimedByColor ?? "sage",
                updatedAt: Date.now(),
              }
            : undefined,
      });
    }
  };

  const viewState: ViewStateMode = isLoading
    ? "loading"
    : loadError
      ? "error"
      : !activeRoom
        ? "empty"
        : "default";

  const avatarSwatch = getAvatarSwatch(effectiveMember.avatarColorToken);
  const avatarInitial = (effectiveMember.displayName[0] ?? "Y").toUpperCase();

  const statusBadge = (() => {
    if (demoModeActive) {
      return {
        label: "Demo Room · Local",
        className:
          "bg-[var(--status-amber-soft)] text-[var(--status-amber-text)]",
        Icon: ShieldCheck,
      };
    }
    if (syncStatus.connectionStatus === "synced") {
      return {
        label:
          syncStatus.pendingCount > 0
            ? `Syncing · ${syncStatus.pendingCount}`
            : "E2EE Live",
        className: "bg-[var(--status-sage-soft)] text-[var(--status-sage-text)]",
        Icon: ShieldCheck,
      };
    }
    if (
      syncStatus.connectionStatus === "pin_required" ||
      syncStatus.connectionStatus === "pin_locked"
    ) {
      return {
        label:
          syncStatus.connectionStatus === "pin_locked"
            ? "PIN Locked"
            : "PIN Required",
        className:
          "bg-[var(--status-amber-soft)] text-[var(--status-amber-text)]",
        Icon: Lock,
      };
    }
    if (syncStatus.connectionStatus === "connecting") {
      return {
        label: "Connecting",
        className: "bg-[var(--surface-container)] text-[var(--text-secondary)]",
        Icon: Wifi,
      };
    }
    return {
      label:
        syncStatus.pendingCount > 0
          ? `Offline · ${syncStatus.pendingCount} queued`
          : "Local Encrypted",
      className:
        "bg-[var(--status-amber-soft)] text-[var(--status-amber-text)]",
      Icon: WifiOff,
    };
  })();

  const clockDriftLabel = `${syncStatus.clockOffsetMs >= 0 ? "+" : ""}${Math.round(
    syncStatus.clockOffsetMs / 1000,
  )}s`;

  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={slowSpatial}
      aria-label="Shared household lists"
      className="mx-auto w-full max-w-[460px] lg:max-w-[960px] px-4 sm:px-6 pt-6 pb-[calc(128px+env(safe-area-inset-bottom))]"
    >
      {/* Top Header */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold tracking-[0.02em] ${statusBadge.className}`}
            >
              <statusBadge.Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="tabular-nums">{statusBadge.label}</span>
            </span>
            {syncStatus.hasPin && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-container)] px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)]">
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>PIN Gate</span>
              </span>
            )}
          </div>
          <h1 className="mt-2 text-[24px] sm:text-[28px] font-bold tracking-[-0.025em] leading-[1.15] text-[var(--text-primary)] truncate">
            {activeRoom ? activeRoom.name : "Shared Lists"}
          </h1>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            Zero-login end-to-end encrypted household list.
          </p>
        </div>

        <div className="shrink-0 flex items-center gap-2">
          <motion.button
            type="button"
            onClick={() => setIsProfileModalOpen(true)}
            whileTap={{ scale: 0.94 }}
            transition={fastSpatial}
            aria-label={`Set member nickname (currently ${effectiveMember.displayName})`}
            className={`w-11 h-11 rounded-full ${avatarSwatch.bgClass} text-[var(--accent-on-primary)] grid place-items-center text-[15px] font-bold cursor-pointer`}
          >
            {memberProfile ? avatarInitial : <UserRound className="w-5 h-5" />}
          </motion.button>

          <motion.button
            type="button"
            onClick={onToggleTheme}
            whileTap={{ scale: 0.94 }}
            transition={fastSpatial}
            aria-label={
              theme === "daylight"
                ? "Switch to Night Owl mode"
                : "Switch to Daylight Paper mode"
            }
            className="w-11 h-11 rounded-full bg-[var(--surface-container-high)] text-[var(--text-primary)] shadow-[var(--shadow-card)] grid place-items-center cursor-pointer"
          >
            {theme === "daylight" ? (
              <Moon className="w-[18px] h-[18px]" aria-hidden="true" />
            ) : (
              <Sun className="w-[18px] h-[18px]" aria-hidden="true" />
            )}
          </motion.button>

          {onOpenSettings && (
            <motion.button
              type="button"
              onClick={onOpenSettings}
              aria-label="Open Settings"
              whileTap={{ scale: 0.94 }}
              transition={fastSpatial}
              className="shrink-0 w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-[var(--surface-container-high)] hover:bg-[var(--surface-container)] grid place-items-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] shadow-[var(--shadow-card)] transition-colors cursor-pointer"
            >
              <Settings className="w-4 h-4" aria-hidden="true" />
            </motion.button>
          )}
        </div>
      </header>

      {/* Loading / Error States */}
      {viewState === "loading" && (
        <div className="mt-6">
          <StateBanner mode="loading" />
        </div>
      )}

      {viewState === "error" && (
        <div className="mt-6">
          <StateBanner
            mode="error"
            errorTitle="Could not open shared room"
            errorMessage={loadError ?? undefined}
            onRetry={() => void loadInitialState()}
          />
        </div>
      )}

      {/* Empty / First-Visit Room Setup */}
      {viewState === "empty" && (
        <div className="mt-6 grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            onSubmit={(e) => void handleCreateRoom(e)}
            className="rounded-[24px] bg-[var(--surface-card)] p-5 space-y-4 shadow-[var(--shadow-card)]"
          >
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] grid place-items-center shrink-0">
                <ShoppingBasket className="w-5 h-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-[17px] font-bold text-[var(--text-primary)]">
                  Start a Household Room
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  No account needed — share one link or QR code.
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="mindtray-create-room-name"
                className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
              >
                Room Name
              </label>
              <input
                id="mindtray-create-room-name"
                type="text"
                maxLength={40}
                value={createRoomName}
                onChange={(e) => setCreateRoomName(e.target.value)}
                placeholder="Home Groceries"
                className="mt-1.5 w-full min-h-[48px] rounded-[18px] bg-[var(--surface-container-low)] px-4 text-[15px] text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
              />
            </div>

            <div>
              <label
                htmlFor="mindtray-create-room-pin"
                className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
              >
                Optional 4-digit PIN gate
              </label>
              <input
                id="mindtray-create-room-pin"
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={createRoomPin}
                onChange={(e) =>
                  setCreateRoomPin(e.target.value.replace(/\D/g, "").slice(0, 4))
                }
                placeholder="Leave blank for instant QR join"
                className="mt-1.5 w-full min-h-[48px] rounded-[18px] bg-[var(--surface-container-low)] px-4 text-[15px] text-[var(--text-primary)] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
              />
              <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                Enforced strictly by the server before releasing ciphertext. Never mixed into encryption keys.
              </p>
            </div>

            {setupError && (
              <p
                role="alert"
                className="rounded-[16px] bg-[var(--status-clay-soft)] px-3.5 py-2 text-[13px] font-medium text-[var(--text-primary)]"
              >
                {setupError}
              </p>
            )}

            <ExpressiveButton type="submit" variant="primary" className="w-full">
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Create Encrypted Room</span>
            </ExpressiveButton>
          </form>

          <form
            onSubmit={(e) => void handleJoinRoomSubmit(e)}
            className="rounded-[24px] bg-[var(--surface-card)] p-5 space-y-4 shadow-[var(--shadow-card)]"
          >
            <div className="flex items-center gap-3">
              <span className="w-11 h-11 rounded-full bg-[var(--status-sage-soft)] text-[var(--status-sage-text)] grid place-items-center shrink-0">
                <QrCode className="w-5 h-5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-[17px] font-bold text-[var(--text-primary)]">
                  Join Existing Room
                </h2>
                <p className="text-[12px] text-[var(--text-secondary)]">
                  Paste an invite link ending in #<span className="font-mono">seed</span>.
                </p>
              </div>
            </div>

            <div>
              <label
                htmlFor="mindtray-join-link"
                className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
              >
                Room Invite Link
              </label>
              <input
                id="mindtray-join-link"
                type="text"
                value={joinLinkInput}
                onChange={(e) => {
                  setJoinLinkInput(e.target.value);
                  if (setupError) setSetupError(null);
                }}
                placeholder="https://.../r/abc123...#secretseed"
                className="mt-1.5 w-full min-h-[48px] rounded-[18px] bg-[var(--surface-container-low)] px-4 text-[14px] text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
              />
            </div>

            <ExpressiveButton type="submit" variant="tonal" className="w-full">
              <Link2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Join Room</span>
            </ExpressiveButton>
          </form>
        </div>
      )}

      {/* Active Shared Room */}
      {viewState === "default" && activeRoom && (
        <div className="mt-5 grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-5 items-start">
          {/* Primary Column: Category Switcher + Quick Add + Grouped Item Stack */}
          <div className="space-y-4 min-w-0">
            {/* Utility action strip — balanced 2-col grid on mobile, single row on desktop (P1-3, P1-4) */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap lg:flex-nowrap items-center gap-2">
              <ExpressiveButton
                variant="tonal"
                size="sm"
                onClick={() => setIsShareOpen(true)}
                className="shrink-0"
              >
                <Share2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Share QR</span>
              </ExpressiveButton>

              <motion.button
                type="button"
                aria-pressed={wakeLockActive}
                onClick={() => void handleToggleWakeLock()}
                whileTap={{ scale: 0.96 }}
                transition={fastSpatial}
                className={`shrink-0 min-h-[44px] px-4 py-2 rounded-full text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer select-none transition-colors ${
                  wakeLockActive
                    ? "bg-[var(--status-sage-soft)] text-[var(--status-sage-text)]"
                    : "bg-[var(--surface-container)] text-[var(--text-primary)]"
                }`}
              >
                <Sun className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {!wakeLockSupported
                    ? "Screen Awake Unavailable"
                    : wakeLockActive
                      ? "Screen Awake · On"
                      : "Keep Screen Awake"}
                </span>
              </motion.button>

              {recentlyCleared.length > 0 && (
                <motion.button
                  type="button"
                  onClick={() => setIsClearedOpen(true)}
                  whileTap={{ scale: 0.96 }}
                  transition={fastSpatial}
                  className="shrink-0 min-h-[44px] px-4 py-2 rounded-full bg-[var(--surface-container)] text-[var(--text-primary)] text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer select-none"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">
                    Recently Cleared ({recentlyCleared.length})
                  </span>
                </motion.button>
              )}

              <motion.button
                type="button"
                onClick={() => setIsJoinSheetOpen(true)}
                whileTap={{ scale: 0.96 }}
                transition={fastSpatial}
                className="shrink-0 min-h-[44px] px-4 py-2 rounded-full bg-[var(--surface-container)] text-[var(--text-primary)] text-[13px] font-semibold inline-flex items-center justify-center gap-2 cursor-pointer select-none"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Switch / Join</span>
              </motion.button>
            </div>

            {wakeLockNote && (
              <p
                role="status"
                className="rounded-[16px] bg-[var(--status-amber-soft)] px-3.5 py-2 text-[12px] font-medium text-[var(--status-amber-text)]"
              >
                {wakeLockNote}
              </p>
            )}

            {/* Category Pills: Groceries (check_item) + Wish Board (wish_request) */}
            <div
              role="tablist"
              aria-label="Room list categories"
              className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto p-1 rounded-full bg-[var(--surface-container-low)] gap-1"
            >
              {(
                [
                  {
                    id: "check_item" as const,
                    label: "Groceries",
                    count: groceryCount,
                    Icon: ShoppingBasket,
                  },
                  {
                    id: "wish_request" as const,
                    label: "Wish Board",
                    count: wishCount,
                    Icon: Gift,
                  },
                ] as const
              ).map(({ id, label, count, Icon }) => {
                const isActive = category === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setCategory(id)}
                    className={`relative min-h-[44px] px-4 rounded-full inline-flex items-center gap-2 text-[13px] font-bold cursor-pointer select-none transition-colors ${
                      isActive
                        ? "text-[var(--accent-terracotta-text)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="lists-category-pill"
                        transition={fastSpatial}
                        className="absolute inset-0 rounded-full bg-[var(--accent-terracotta-soft)]"
                      />
                    )}
                    <Icon className="relative z-10 w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="relative z-10">{label}</span>
                    <span className="relative z-10 text-[11px] tabular-nums opacity-80">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Quick Add Form — pure M3 tonal elevation, zero perimeter borders (P1-1) */}
            <form
              onSubmit={(e) => void handleAddItem(e)}
              className="rounded-[24px] bg-[var(--surface-card)] p-4 space-y-2.5 shadow-[var(--shadow-card)]"
            >
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  aria-label={
                    category === "check_item"
                      ? "Add grocery item"
                      : "Add wish board request"
                  }
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={
                    category === "check_item"
                      ? "Add item (e.g. 5 kg Atta, Amul Butter)"
                      : "Add wish (e.g. Cast iron tawa, Study lamp)"
                  }
                  className="min-w-0 flex-1 min-h-[46px] rounded-[16px] bg-[var(--surface-container-low)] px-3.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
                />
                <input
                  type="text"
                  aria-label={
                    category === "check_item" ? "Quantity or note" : "Short note"
                  }
                  value={newQtyOrNote}
                  onChange={(e) => setNewQtyOrNote(e.target.value)}
                  placeholder={
                    category === "check_item" ? "Qty / note" : "Note (optional)"
                  }
                  className="sm:w-[132px] min-h-[46px] rounded-[16px] bg-[var(--surface-container-low)] px-3.5 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
                />
              </div>

              {category === "wish_request" && (
                <input
                  type="url"
                  aria-label="External product link (optional)"
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                  placeholder="https:// link (optional, opens safely)"
                  className="w-full min-h-[44px] rounded-[16px] bg-[var(--surface-container-low)] px-3.5 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
                />
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setIsProfileModalOpen(true)}
                  className="min-h-[44px] px-3 rounded-full bg-[var(--surface-container-low)] inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  <span>Adding as</span>
                  <span className="font-bold text-[var(--accent-terracotta-text)]">
                    {effectiveMember.displayName}
                  </span>
                </button>
                <ExpressiveButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={!newTitle.trim()}
                >
                  <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Add Encrypted</span>
                </ExpressiveButton>
              </div>

              {formNotice && (
                <p
                  role="alert"
                  className="rounded-[14px] bg-[var(--status-clay-soft)] px-3 py-2 text-[12px] font-medium text-[var(--text-primary)]"
                >
                  {formNotice}
                </p>
              )}
            </form>

            {/* Grouped Card Item List */}
            {activeItems.length === 0 ? (
              <StateBanner
                mode="empty"
                emptyTitle={
                  category === "check_item"
                    ? "Your household grocery list is calm and empty."
                    : "No wish board requests yet — add an idea or link above."
                }
                emptyActionLabel={
                  category === "check_item" && items.length === 0
                    ? "Load sample list"
                    : undefined
                }
                onEmptyAction={
                  category === "check_item" && items.length === 0
                    ? () => void handleLoadSampleList()
                    : undefined
                }
              />
            ) : (
              <GroupedCardList
                ariaLabel={
                  category === "check_item"
                    ? "Household groceries"
                    : "Household wish board"
                }
              >
                {activeItems.map((item, idx) => {
                  const isFirst = idx === 0;
                  const isLast = idx === activeItems.length - 1;
                  const addedSwatch = getAvatarSwatch(item.addedByColor);
                  const safeLink = sanitizeExternalLink(item.linkUrl);
                  const isEditingThis = editingMetaId === item.entryId;

                  const statePillClass =
                    item.state === "done"
                      ? "bg-[var(--status-sage-soft)] text-[var(--status-sage-text)]"
                      : item.state === "claimed"
                        ? "bg-[var(--status-amber-soft)] text-[var(--status-amber-text)]"
                        : "bg-[var(--surface-container)] text-[var(--text-primary)]";

                  const stateChipLabel =
                    item.state === "open"
                      ? "Claim"
                      : item.state === "claimed" && item.claimedByName
                        ? `Claimed · ${item.claimedByName}`
                        : STATE_LABEL[item.state];

                  return (
                    <GroupedCard
                      key={item.entryId}
                      isFirst={isFirst}
                      isLast={isLast}
                      completed={item.state === "done"}
                      testId={`room-item-${item.entryId}`}
                      className="px-4 py-3.5"
                    >
                      <div className="flex items-start gap-3">
                        {/* Leading status toggle (distinct aria-label from state pill chip) */}
                        <motion.button
                          type="button"
                          onClick={() => void handleCycleState(item)}
                          whileTap={{ scale: 0.92 }}
                          transition={fastSpatial}
                          aria-label={`Toggle ${item.title} checkbox (${STATE_LABEL[item.state]} → ${STATE_LABEL[NEXT_STATE[item.state]]})`}
                          className="shrink-0 w-11 h-11 -ml-2 -mt-1 rounded-full grid place-items-center cursor-pointer"
                        >
                          {item.state === "done" ? (
                            <CheckCircle2
                              className="w-6 h-6 text-[var(--status-sage)]"
                              aria-hidden="true"
                            />
                          ) : item.state === "claimed" ? (
                            <span className="w-6 h-6 rounded-full bg-[var(--status-amber)] text-[var(--accent-on-primary)] grid place-items-center text-[11px] font-bold">
                              {(item.claimedByName?.[0] ?? "C").toUpperCase()}
                            </span>
                          ) : (
                            <Circle
                              className="w-6 h-6 text-[var(--text-secondary)]"
                              aria-hidden="true"
                            />
                          )}
                        </motion.button>

                        {/* Item details */}
                        <div className="min-w-0 flex-1">
                          {/* Title line (qty pills live consistently on metadata line below — P1-4) */}
                          <p
                            className={`text-[15px] sm:text-[16px] font-semibold leading-[1.35] ${
                              item.state === "done"
                                ? "line-through text-[var(--text-secondary)]"
                                : "text-[var(--text-primary)]"
                            }`}
                          >
                            {item.title}
                          </p>

                          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                            {item.qtyNote && !isEditingThis && (
                              <span className="inline-flex items-center rounded-full bg-[var(--surface-container)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--text-primary)] tabular-nums">
                                {item.qtyNote}
                              </span>
                            )}

                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <span
                                aria-hidden="true"
                                className={`w-2.5 h-2.5 rounded-full ${addedSwatch.bgClass}`}
                              />
                              <span>Added by {item.addedByName}</span>
                            </span>

                            <motion.button
                              type="button"
                              onClick={() => void handleCycleState(item)}
                              whileTap={{ scale: 0.96 }}
                              transition={fastSpatial}
                              aria-label={`Set ${item.title} state (currently ${STATE_LABEL[item.state]})`}
                              className={`min-h-[44px] px-3.5 rounded-full text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 transition-colors ${statePillClass}`}
                            >
                              <span>{stateChipLabel}</span>
                            </motion.button>

                            {safeLink && !isEditingThis && (
                              <a
                                href={safeLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[44px] px-2 inline-flex items-center gap-1 font-semibold text-[var(--accent-terracotta-text)] underline underline-offset-2"
                              >
                                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Open link</span>
                              </a>
                            )}
                          </div>

                          {item.integrityWarnings && item.integrityWarnings.length > 0 && (
                            <p
                              role="status"
                              className="mt-1.5 rounded-[12px] bg-[var(--status-clay-soft)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)]"
                            >
                              Verification warning on: {item.integrityWarnings.join(", ")}
                            </p>
                          )}

                          {/* Independent enc_meta inline editor */}
                          {isEditingThis && (
                            <div className="mt-2.5 space-y-2 rounded-[16px] bg-[var(--surface-container-low)] p-2.5">
                              <input
                                type="text"
                                aria-label="Edit quantity or note"
                                value={editingQty}
                                onChange={(e) => setEditingQty(e.target.value)}
                                placeholder="Quantity or note"
                                className="w-full min-h-[44px] rounded-[12px] bg-[var(--surface-card)] px-3 text-[13px] text-[var(--text-primary)] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
                              />
                              {item.kind === "wish_request" && (
                                <input
                                  type="url"
                                  aria-label="Edit wish link"
                                  value={editingLink}
                                  onChange={(e) => setEditingLink(e.target.value)}
                                  placeholder="https:// link (optional)"
                                  className="w-full min-h-[44px] rounded-[12px] bg-[var(--surface-card)] px-3 text-[13px] text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
                                />
                              )}
                              <div className="flex items-center gap-2">
                                <ExpressiveButton
                                  size="sm"
                                  variant="primary"
                                  onClick={() => void handleSaveMeta(item)}
                                >
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Save</span>
                                </ExpressiveButton>
                                <ExpressiveButton
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => setEditingMetaId(null)}
                                >
                                  Cancel
                                </ExpressiveButton>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Trailing actions (>=44px tap targets) */}
                        <div className="shrink-0 flex items-center -mr-2 -mt-1">
                          <motion.button
                            type="button"
                            onClick={() => handleStartEditMeta(item)}
                            whileTap={{ scale: 0.92 }}
                            transition={fastSpatial}
                            aria-label={`Edit note for ${item.title}`}
                            className="w-11 h-11 shrink-0 rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] grid place-items-center cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" aria-hidden="true" />
                          </motion.button>
                          <motion.button
                            type="button"
                            onClick={() => void handleSoftDelete(item)}
                            whileTap={{ scale: 0.92 }}
                            transition={fastSpatial}
                            aria-label={`Clear ${item.title}`}
                            className="w-11 h-11 shrink-0 rounded-full text-[var(--text-secondary)] hover:text-[var(--status-clay)] grid place-items-center cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </motion.button>
                        </div>
                      </div>
                    </GroupedCard>
                  );
                })}
              </GroupedCardList>
            )}
          </div>

          {/* Right Calm Rail (Desktop open card + Mobile compact 1-row disclosure bar) */}
          <aside className="space-y-3">
            {/* Desktop Section Label (P1-4) */}
            <h2 className="hidden lg:block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)] px-1">
              Room Status
            </h2>

            {/* Mobile compact 1-row disclosure bar (P0-1) */}
            <div className="lg:hidden rounded-[20px] bg-[var(--surface-card)] shadow-[var(--shadow-card)] overflow-hidden">
              <button
                type="button"
                aria-expanded={isMobilePrivacyOpen}
                onClick={() => setIsMobilePrivacyOpen((prev) => !prev)}
                className="w-full min-h-[44px] px-4 py-2 flex items-center justify-between gap-2 text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <ShieldCheck
                    className="w-4 h-4 shrink-0 text-[var(--status-sage)]"
                    aria-hidden="true"
                  />
                  <span className="truncate tabular-nums">
                    E2EE · {syncStatus.pendingCount} queued · {clockDriftLabel} drift
                  </span>
                </span>
                {isMobilePrivacyOpen ? (
                  <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                )}
              </button>
              <AnimatePresence initial={false}>
                {isMobilePrivacyOpen && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={fastSpatial}
                    className="overflow-hidden"
                  >
                    <div className="px-4 pb-3.5 pt-1 space-y-2 text-[12px] leading-[1.45] text-[var(--text-secondary)]">
                      <p className="text-[var(--text-primary)]">
                        Every title, note, claim, and delete marker is encrypted on your phone with AES-256-GCM before syncing.
                      </p>
                      <div className="flex items-center justify-between tabular-nums">
                        <span>Queued mutations</span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {syncStatus.pendingCount}
                        </span>
                      </div>
                      <div className="flex items-center justify-between tabular-nums">
                        <span>Clock calibration</span>
                        <span className="font-bold text-[var(--text-primary)]">
                          {clockDriftLabel}
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Desktop always-open Room Status card */}
            <div className="hidden lg:block rounded-[24px] bg-[var(--surface-card)] p-5 space-y-3 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                <ShieldCheck
                  className="w-4 h-4 text-[var(--status-sage)]"
                  aria-hidden="true"
                />
                <span>End-to-End Privacy</span>
              </div>
              <p className="text-[13px] leading-[1.5] text-[var(--text-primary)]">
                Every item title, note, claim, and delete marker is encrypted on your phone with AES-256-GCM before syncing.
              </p>
              <p className="text-[12px] leading-[1.45] text-[var(--text-secondary)]">
                The secret seed lives only after <code className="font-mono">#</code> in your invite link — browsers never send fragments to servers.
              </p>
              <div className="pt-2 flex items-center justify-between text-[12px] text-[var(--text-secondary)] tabular-nums border-t border-[var(--border-subtle)]">
                <span>Queued mutations</span>
                <span className="font-bold text-[var(--text-primary)]">
                  {syncStatus.pendingCount}
                </span>
              </div>
              <div className="flex items-center justify-between text-[12px] text-[var(--text-secondary)] tabular-nums">
                <span>Clock calibration</span>
                <span className="font-bold text-[var(--text-primary)]">
                  {clockDriftLabel}
                </span>
              </div>
            </div>

            {rooms.length > 1 && (
              <div className="rounded-[24px] bg-[var(--surface-container-low)] p-4 space-y-2">
                <h2 className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                  Your Rooms
                </h2>
                <div className="flex flex-col gap-1.5">
                  {rooms.map((r) => {
                    const isCurrent = r.roomId === activeRoom.roomId;
                    return (
                      <button
                        key={r.roomId}
                        type="button"
                        onClick={() => void openSessionForRoom(r)}
                        className={`min-h-[44px] w-full rounded-[16px] px-3.5 text-left text-[13px] font-semibold flex items-center justify-between cursor-pointer transition-colors ${
                          isCurrent
                            ? "bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)]"
                            : "bg-[var(--surface-card)] text-[var(--text-primary)]"
                        }`}
                      >
                        <span className="truncate">{r.name}</span>
                        {r.hasPin && (
                          <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* 30s Undo Soft-Delete Toast */}
      <AnimatePresence>
        {undoToast && (
          <motion.div
            key={undoToast.item.entryId}
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={fastSpatial}
            className="fixed left-1/2 -translate-x-1/2 z-[60] w-[calc(100%-32px)] max-w-[428px] rounded-full bg-[var(--surface-container-high)] shadow-[var(--shadow-dock)] pl-4 pr-1.5 py-1.5 flex items-center justify-between gap-2"
            style={{
              bottom: "calc(88px + env(safe-area-inset-bottom, 0px))",
            }}
          >
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--text-primary)]">
              Cleared “{undoToast.item.title}”
            </span>
            <div className="shrink-0 flex items-center gap-1">
              <button
                type="button"
                onClick={() => void handleRestoreItem(undoToast.item)}
                className="min-h-[44px] px-3 rounded-full bg-[var(--accent-terracotta-soft)] text-[var(--accent-terracotta-text)] text-[12px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Undo</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (undoTimerRef.current !== null) {
                    window.clearTimeout(undoTimerRef.current);
                    undoTimerRef.current = null;
                  }
                  setUndoToast(null);
                }}
                aria-label="Dismiss undo notice"
                className="w-11 h-11 rounded-full text-[var(--text-secondary)] grid place-items-center cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Member Nickname / Avatar & Server PIN Modal */}
      <MemberClaimModal
        open={isProfileModalOpen || isPinModalOpen}
        mode={isPinModalOpen ? "pin" : "profile"}
        initialProfile={memberProfile}
        pinError={syncStatus.errorMessage}
        pinRetryAfterMs={syncStatus.pinRetryAfterMs}
        pinFailedAttempts={syncStatus.pinFailedAttempts}
        isPinLocked={syncStatus.connectionStatus === "pin_locked"}
        onClose={() => {
          setIsProfileModalOpen(false);
          setIsPinModalOpen(false);
        }}
        onSaveProfile={(profile) => void handleSaveProfile(profile)}
        onSubmitPin={(pin) => {
          void sessionRef.current?.connect(pin);
        }}
      />

      {/* QR Code & Link Share Sheet */}
      <FloatingTray
        open={isShareOpen}
        onClose={() => setIsShareOpen(false)}
        title="Share Household Room"
        subtitle="Scan from another phone or copy the link — the key stays after #."
      >
        <div className="space-y-4">
          {shareUrl && <QrSvgCode value={shareUrl} />}

          <div className="rounded-[18px] bg-[var(--surface-container-low)] p-3 break-all text-[12px] font-mono text-[var(--text-primary)]">
            {shareUrl}
          </div>

          <ExpressiveButton
            variant="primary"
            className="w-full"
            onClick={() => void handleCopyShareLink()}
          >
            {copiedLink ? (
              <>
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Invite Link Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Copy Private Invite Link</span>
              </>
            )}
          </ExpressiveButton>

          {activeRoom?.adminToken && (
            <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5">
              <p className="text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]">
                Rotate Optional Room PIN (No Re-Encryption)
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={adminPinDraft}
                  onChange={(e) =>
                    setAdminPinDraft(
                      e.target.value.replace(/\D/g, "").slice(0, 4),
                    )
                  }
                  placeholder="New 4-digit PIN"
                  className="flex-1 min-h-[44px] rounded-[14px] bg-[var(--surface-container-low)] px-3 text-[14px] text-[var(--text-primary)] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
                />
                <ExpressiveButton
                  size="sm"
                  variant="tonal"
                  onClick={() => handleAdminPinUpdate(adminPinDraft)}
                >
                  Set PIN
                </ExpressiveButton>
                {syncStatus.hasPin && (
                  <ExpressiveButton
                    size="sm"
                    variant="ghost"
                    onClick={() => handleAdminPinUpdate(null)}
                  >
                    Remove
                  </ExpressiveButton>
                )}
              </div>
              {adminPinNotice && (
                <p className="text-[12px] text-[var(--text-secondary)]">
                  {adminPinNotice}
                </p>
              )}
            </div>
          )}
        </div>
      </FloatingTray>

      {/* Recently Cleared Recovery Drawer */}
      <FloatingTray
        open={isClearedOpen}
        onClose={() => setIsClearedOpen(false)}
        title="Recently Cleared"
        subtitle="Soft-deleted items stay recoverable across household phones."
      >
        {recentlyCleared.length === 0 ? (
          <p className="py-4 text-center text-[13px] text-[var(--text-secondary)]">
            Nothing cleared yet.
          </p>
        ) : (
          <GroupedCardList ariaLabel="Recently cleared items">
            {recentlyCleared.map((item, idx) => (
              <GroupedCard
                key={item.entryId}
                isFirst={idx === 0}
                isLast={idx === recentlyCleared.length - 1}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-[var(--text-primary)] truncate">
                    {item.title}
                  </p>
                  <p className="text-[12px] text-[var(--text-secondary)]">
                    {item.kind === "check_item" ? "Groceries" : "Wish Board"}
                    {item.deletedByName
                      ? ` · Cleared by ${item.deletedByName}`
                      : ""}
                  </p>
                </div>
                <ExpressiveButton
                  size="sm"
                  variant="tonal"
                  onClick={() => void handleRestoreItem(item)}
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Restore</span>
                </ExpressiveButton>
              </GroupedCard>
            ))}
          </GroupedCardList>
        )}
      </FloatingTray>

      {/* Switch / Create / Join Room Sheet */}
      <FloatingTray
        open={isJoinSheetOpen}
        onClose={() => setIsJoinSheetOpen(false)}
        title="Switch or Join Room"
        subtitle="Create a new encrypted room or paste a partner's /r/:roomId#seed link."
      >
        <div className="space-y-4">
          <form onSubmit={(e) => void handleCreateRoom(e)} className="space-y-2.5">
            <label
              htmlFor="mindtray-sheet-create-name"
              className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
            >
              Create New Room
            </label>
            <input
              id="mindtray-sheet-create-name"
              type="text"
              maxLength={40}
              value={createRoomName}
              onChange={(e) => setCreateRoomName(e.target.value)}
              placeholder="e.g. Weekend Trip"
              className="w-full min-h-[46px] rounded-[16px] bg-[var(--surface-container-low)] px-3.5 text-[14px] text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
            />
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={createRoomPin}
              onChange={(e) =>
                setCreateRoomPin(e.target.value.replace(/\D/g, "").slice(0, 4))
              }
              placeholder="Optional 4-digit PIN"
              className="w-full min-h-[46px] rounded-[16px] bg-[var(--surface-container-low)] px-3.5 text-[14px] text-[var(--text-primary)] tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
            />
            <ExpressiveButton type="submit" variant="primary" className="w-full">
              Create Room
            </ExpressiveButton>
          </form>

          <form
            onSubmit={(e) => void handleJoinRoomSubmit(e)}
            className="pt-3 border-t border-[var(--border-subtle)] space-y-2.5"
          >
            <label
              htmlFor="mindtray-sheet-join-link"
              className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
            >
              Join With Link
            </label>
            <input
              id="mindtray-sheet-join-link"
              type="text"
              value={joinLinkInput}
              onChange={(e) => setJoinLinkInput(e.target.value)}
              placeholder="https://.../r/abc123#seed"
              className="w-full min-h-[46px] rounded-[16px] bg-[var(--surface-container-low)] px-3.5 text-[13px] text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-terracotta)]"
            />
            <ExpressiveButton type="submit" variant="tonal" className="w-full">
              Join Room
            </ExpressiveButton>
          </form>

          {setupError && (
            <p
              role="alert"
              className="rounded-[14px] bg-[var(--status-clay-soft)] px-3 py-2 text-[12px] font-medium text-[var(--text-primary)]"
            >
              {setupError}
            </p>
          )}
        </div>
      </FloatingTray>
    </motion.section>
  );
}
