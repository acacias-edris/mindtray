import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CornerDownLeft,
  History,
  ListChecks,
  Mic,
  MicOff,
  RotateCcw,
} from "lucide-react";
import { AnimatePresence, motion, useMotionValue, useSpring } from "motion/react";
import { ExpressiveButton } from "../ui/ExpressiveButton";
import { FloatingTray } from "../ui/FloatingTray";
import { StateBanner, type ViewStateMode } from "../ui/StateBanner";
import { SharedAirlockCard } from "./SharedAirlockCard";
import { defaultSpatial, fastEffects, fastSpatial } from "../../lib/motion";
import {
  DEFAULT_ROLLOVER_HOUR,
  formatDeadZoneDisambiguation,
} from "../../lib/nightOwl";
import {
  parseVoiceTranscript,
  routeToVoiceTarget,
  type ParsedVoiceAction,
  type VoiceRoute,
} from "../../lib/voiceParser";
import type { AirlockStatus } from "../../types/voice";

export interface SharedDispatchFeedback {
  status: "synced" | "queued" | "error";
  roomName?: string;
}

export interface VoiceCaptureTrayProps {
  open: boolean;
  onClose: () => void;
  now?: Date;
  rolloverHour?: number;
  initialTranscript?: string;
  viewState?: ViewStateMode;
  onCommitPersonalAction?: (action: ParsedVoiceAction) => void;
  onConfirmSharedAction?: (
    action: ParsedVoiceAction,
  ) => void | Promise<SharedDispatchFeedback | void>;
  onDismissSharedAction?: (action: ParsedVoiceAction) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly length: number;
  readonly isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  readonly error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionCtor;
  webkitSpeechRecognition?: SpeechRecognitionCtor;
}

const ROUTE_PILLS: ReadonlyArray<{
  route: VoiceRoute;
  label: string;
  Icon: typeof CheckCircle2;
}> = [
  { route: "TASK", label: "Task", Icon: CheckCircle2 },
  { route: "SHARED_LIST", label: "List", Icon: ListChecks },
  { route: "STASH", label: "Stash", Icon: Archive },
  { route: "REVERSE_LOG", label: "Last Done", Icon: History },
];

/**
 * 8-lobe M3 Expressive scalloped "cookie" silhouette path (100x100 viewBox).
 * Animated strictly via GPU-composited transform (scale + rotate).
 */
const EIGHT_LOBE_COOKIE_PATH = (() => {
  const cx = 50;
  const cy = 50;
  const lobes = 8;
  const steps = 64;
  const baseRadius = 40;
  const lobeAmp = 6.5;
  const points: string[] = [];

  for (let i = 0; i < steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    const r = baseRadius + lobeAmp * Math.cos(lobes * theta);
    const x = cx + r * Math.cos(theta);
    const y = cy + r * Math.sin(theta);
    points.push(`${i === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  points.push("Z");
  return points.join(" ");
})();

const DEMO_FALLBACK_TRANSCRIPT =
  "Remind me tomorrow at 11 AM to renew car insurance, I kept the spare key in the blue study box, and add 5 kg atta, actually 10 kg atta, to home groceries";

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as WindowWithSpeech;
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function getRouteBadgeMeta(route: VoiceRoute): {
  label: string;
  bgClass: string;
  textClass: string;
} {
  if (route === "SHARED_LIST") {
    return {
      label: "Shared Airlock",
      bgClass: "bg-[var(--status-amber-soft)] border border-[var(--status-amber-border)]",
      textClass: "text-[var(--status-amber-text)]",
    };
  }
  if (route === "STASH") {
    return {
      label: "Home Stash",
      bgClass: "bg-[var(--surface-container)]",
      textClass: "text-[var(--text-primary)]",
    };
  }
  if (route === "REVERSE_LOG") {
    return {
      label: "Last Done",
      bgClass: "bg-[var(--status-sage-soft)]",
      textClass: "text-[var(--status-sage)]",
    };
  }
  return {
    label: "Personal Task",
    bgClass: "bg-[var(--accent-terracotta-soft)]",
    textClass: "text-[var(--accent-terracotta-text)]",
  };
}

export function VoiceCaptureTray({
  open,
  onClose,
  now,
  rolloverHour = DEFAULT_ROLLOVER_HOUR,
  initialTranscript = "",
  viewState = "default",
  onCommitPersonalAction,
  onConfirmSharedAction,
  onDismissSharedAction,
}: VoiceCaptureTrayProps) {
  const [transcript, setTranscript] = useState(initialTranscript);
  const [actions, setActions] = useState<ParsedVoiceAction[]>([]);
  const [parseMs, setParseMs] = useState<number | null>(null);
  const [airlockStatuses, setAirlockStatuses] = useState<
    Record<string, AirlockStatus>
  >({});
  const [airlockDispatch, setAirlockDispatch] = useState<
    Record<string, SharedDispatchFeedback>
  >({});
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [flippedIds, setFlippedIds] = useState<Record<string, boolean>>({});
  const [parsedNow, setParsedNow] = useState<Date | null>(now ?? null);
  const [isListening, setIsListening] = useState(false);
  const [isRawExpanded, setIsRawExpanded] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isUsingFallbackPulse, setIsUsingFallbackPulse] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  const cookieScaleRaw = useMotionValue(1);
  const cookieScale = useSpring(cookieScaleRaw, fastSpatial);
  const cookieRotateRaw = useMotionValue(0);
  const cookieRotate = useSpring(cookieRotateRaw, defaultSpatial);

  const speechSupported = useMemo(() => getSpeechRecognitionCtor() !== null, []);

  const cleanupHardware = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.onresult = null;
      recognitionRef.current.onerror = null;
      recognitionRef.current.onend = null;
      try {
        recognitionRef.current.stop();
      } catch (err) {
        if (err instanceof Error && err.name !== "InvalidStateError") {
          console.warn("Voice recognition teardown warning:", err.message);
        }
      }
      recognitionRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close();
      audioContextRef.current = null;
    }
    cookieScaleRaw.set(1);
    cookieRotateRaw.set(0);
  }, [cookieRotateRaw, cookieScaleRaw]);

  const stopAudioMeter = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close();
      audioContextRef.current = null;
    }
    cookieScaleRaw.set(1);
    cookieRotateRaw.set(0);
    setIsUsingFallbackPulse(false);
  }, [cookieRotateRaw, cookieScaleRaw]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.onresult = null;
      recognitionRef.current.onerror = null;
      recognitionRef.current.onend = null;
      try {
        recognitionRef.current.stop();
      } catch (err) {
        if (err instanceof Error && err.name !== "InvalidStateError") {
          setErrorMessage(err.message);
        }
      }
      recognitionRef.current = null;
    }
    stopAudioMeter();
    setIsListening(false);
  }, [stopAudioMeter]);

  const buildInitialAirlockMap = (parsedActions: ParsedVoiceAction[]) => {
    const nextAirlock: Record<string, AirlockStatus> = {};
    for (const action of parsedActions) {
      if (action.route === "SHARED_LIST") {
        nextAirlock[action.id] = "PENDING_CONFIRM";
      }
    }
    return nextAirlock;
  };

  const runParse = useCallback(
    (input: string) => {
      const cleaned = input.trim();
      if (!cleaned) {
        setActions([]);
        setParseMs(null);
        setParsedNow(null);
        setAirlockStatuses({});
        setSavedIds({});
        setFlippedIds({});
        return;
      }

      const timestamp = now ?? new Date();
      const result = parseVoiceTranscript(cleaned, timestamp, rolloverHour);
      setActions(result.actions);
      setParseMs(result.parseMs);
      setParsedNow(timestamp);
      setErrorMessage(null);
      setSavedIds({});
      setFlippedIds({});
      setAirlockStatuses(buildInitialAirlockMap(result.actions));
    },
    [now, rolloverHour],
  );

  // Sync initialTranscript when tray opens with prefilled text.
  useEffect(() => {
    const trimmed = initialTranscript.trim();
    if (!open || !trimmed) return;
    const frame = requestAnimationFrame(() => {
      setTranscript(trimmed);
      runParse(trimmed);
    });
    return () => cancelAnimationFrame(frame);
  }, [open, initialTranscript, runParse]);

  // Tear down external mic/recognition hardware when tray closes or unmounts.
  useEffect(() => {
    if (!open) {
      cleanupHardware();
    }
    return () => {
      cleanupHardware();
    };
  }, [open, cleanupHardware]);

  const startAudioMeter = useCallback(async () => {
    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof AudioContext === "undefined"
    ) {
      setIsUsingFallbackPulse(true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const context = new AudioContext();
      audioContextRef.current = context;

      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      setIsUsingFallbackPulse(false);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          sum += data[i];
        }
        const avg = data.length > 0 ? sum / data.length / 255 : 0;
        cookieScaleRaw.set(1 + avg * 0.24);
        cookieRotateRaw.set(avg * 16);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      // Mic permission denied or unavailable — fall back smoothly to CSS/motion pulse.
      setIsUsingFallbackPulse(true);
    }
  }, [cookieRotateRaw, cookieScaleRaw]);

  const handleToggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
      if (transcript.trim()) {
        runParse(transcript);
      }
      return;
    }

    setErrorMessage(null);
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setErrorMessage(
        "Voice recognition is unavailable in this browser. Type or paste your note below to route it instantly.",
      );
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = "en-IN";
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event) => {
        let combined = "";
        for (let i = 0; i < event.results.length; i += 1) {
          combined += event.results[i][0].transcript;
        }
        const trimmed = combined.trim();
        setTranscript(trimmed);
        runParse(trimmed);
      };

      recognition.onerror = (event) => {
        setErrorMessage(
          `Mic error (${event.error}). You can keep typing in the scratchpad below.`,
        );
        stopListening();
      };

      recognition.onend = () => {
        stopAudioMeter();
        setIsListening(false);
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
      void startAudioMeter();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "Could not start voice capture. Use the typed scratchpad below.",
      );
      setIsListening(false);
    }
  }, [isListening, runParse, startAudioMeter, stopAudioMeter, stopListening, transcript]);

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    runParse(transcript);
  };

  const handleReroute = (actionId: string, nextRoute: VoiceRoute) => {
    setActions((prev) =>
      prev.map((item) => {
        if (item.id !== actionId) return item;
        const isShared = nextRoute === "SHARED_LIST";
        return {
          ...item,
          route: nextRoute,
          target: routeToVoiceTarget(nextRoute),
          airlockRequired: isShared ? true : undefined,
          room: isShared ? (item.room ?? "Home Groceries") : item.room,
        };
      }),
    );

    setAirlockStatuses((prev) => {
      const updated = { ...prev };
      if (nextRoute === "SHARED_LIST") {
        // Hard invariant: re-routing into a shared list ALWAYS re-locks in PENDING_CONFIRM.
        updated[actionId] = "PENDING_CONFIRM";
      } else {
        delete updated[actionId];
      }
      return updated;
    });

    setSavedIds((prev) => {
      const updated = { ...prev };
      delete updated[actionId];
      return updated;
    });
  };

  const handleToggleDeadZoneDate = (actionId: string) => {
    setFlippedIds((prev) => ({
      ...prev,
      [actionId]: !prev[actionId],
    }));
  };

  const handleConfirmShared = (action: ParsedVoiceAction) => {
    setAirlockStatuses((prev) => ({ ...prev, [action.id]: "APPROVED" }));
    const maybePromise = onConfirmSharedAction?.(action);
    if (maybePromise && typeof (maybePromise as Promise<unknown>).then === "function") {
      void (maybePromise as Promise<SharedDispatchFeedback | void>).then(
        (feedback) => {
          if (feedback) {
            setAirlockDispatch((prev) => ({ ...prev, [action.id]: feedback }));
          }
        },
        () => {
          setAirlockDispatch((prev) => ({
            ...prev,
            [action.id]: { status: "error" },
          }));
        },
      );
    }
  };

  const handleDismissShared = (action: ParsedVoiceAction) => {
    setAirlockStatuses((prev) => ({ ...prev, [action.id]: "DISMISSED" }));
    onDismissSharedAction?.(action);
  };

  const handleSavePersonal = (action: ParsedVoiceAction) => {
    const isFlipped = Boolean(flippedIds[action.id]);
    const finalAction: ParsedVoiceAction =
      isFlipped && action.altDueIso
        ? {
            ...action,
            dueIso: action.altDueIso,
            altDueIso: action.dueIso,
          }
        : action;
    setSavedIds((prev) => ({ ...prev, [action.id]: true }));
    onCommitPersonalAction?.(finalAction);
  };

  const handleReset = () => {
    stopListening();
    setTranscript("");
    setActions([]);
    setParseMs(null);
    setAirlockStatuses({});
    setAirlockDispatch({});
    setSavedIds({});
    setFlippedIds({});
    setErrorMessage(null);
    setIsRawExpanded(false);
  };

  const renderReroutePills = (action: ParsedVoiceAction) => (
    <div
      role="group"
      aria-label={`Re-route ${action.title}`}
      className="flex flex-wrap items-center gap-1.5"
    >
      {ROUTE_PILLS.map(({ route, label, Icon }) => {
        const isActive = action.route === route;
        const isSharedPill = route === "SHARED_LIST";
        return (
          <motion.button
            key={route}
            type="button"
            onClick={() => handleReroute(action.id, route)}
            aria-pressed={isActive}
            whileTap={{ scale: 0.95 }}
            transition={fastSpatial}
            className={`min-h-[44px] px-3 py-1.5 rounded-full inline-flex items-center gap-1.5 text-[12px] font-semibold transition-colors cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2 ${
              isActive
                ? isSharedPill
                  ? "bg-[var(--status-amber)] text-[var(--accent-on-primary)]"
                  : "bg-[var(--accent-terracotta)] text-[var(--accent-on-primary)]"
                : "bg-[var(--surface-container-low)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{label}</span>
          </motion.button>
        );
      })}
    </div>
  );

  const effectiveNow = now ?? parsedNow;

  return (
    <FloatingTray
      open={open}
      onClose={onClose}
      title="Voice Capture"
      subtitle="English or Hinglish — personal notes save locally, shared list items pause in the Airlock."
    >
      <div className="space-y-3.5">
        {/* Loading / External Error States */}
        {viewState === "loading" && <StateBanner mode="loading" />}

        {viewState === "error" && (
          <StateBanner
            mode="error"
            errorTitle="Voice router paused"
            errorMessage={
              errorMessage ??
              "Could not initialize capture. Retry or type directly in the scratchpad."
            }
            onRetry={() => {
              setErrorMessage(null);
              if (transcript.trim()) runParse(transcript);
            }}
          />
        )}

        {viewState !== "loading" && (
          <>
            {/* Voice Mic: solid squircle idle → rotating audio-reactive 8-lobe scalloped cookie while recording */}
            <div className="flex flex-col items-center justify-center py-3">
              <div className="relative w-24 h-24 grid place-items-center">
                {isListening && (
                  <motion.div
                    aria-hidden="true"
                    style={{ scale: cookieScale, rotate: cookieRotate }}
                    animate={
                      isUsingFallbackPulse
                        ? { scale: [1, 1.12, 1], rotate: [0, 12, 0] }
                        : { opacity: 1 }
                    }
                    transition={
                      isUsingFallbackPulse
                        ? { duration: 1.4, repeat: Infinity, ease: "easeInOut" }
                        : fastSpatial
                    }
                    className="absolute inset-0 will-change-transform"
                  >
                    <svg
                      viewBox="0 0 100 100"
                      className="w-full h-full overflow-visible"
                      aria-hidden="true"
                    >
                      <path
                        d={EIGHT_LOBE_COOKIE_PATH}
                        fill="var(--accent-terracotta)"
                      />
                    </svg>
                  </motion.div>
                )}

                <motion.button
                  type="button"
                  onClick={handleToggleListening}
                  aria-label={isListening ? "Stop voice listening" : "Start voice listening"}
                  aria-pressed={isListening}
                  whileTap={{ scale: 0.92 }}
                  transition={fastSpatial}
                  className={`relative z-10 w-16 h-16 bg-[var(--accent-terracotta)] text-[var(--accent-on-primary)] grid place-items-center cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2 ${
                    isListening
                      ? "rounded-full"
                      : "rounded-[22px] shadow-[var(--shadow-card)]"
                  }`}
                >
                  {isListening ? (
                    <MicOff className="w-6 h-6" aria-hidden="true" />
                  ) : (
                    <Mic className="w-6 h-6" aria-hidden="true" />
                  )}
                </motion.button>
              </div>

              <p className="mt-2 text-[13px] font-semibold text-[var(--text-primary)]">
                {isListening
                  ? "Listening — tap to stop and route"
                  : speechSupported
                    ? "Tap mic to speak, or type below"
                    : "Mic unavailable — typed scratchpad ready"}
              </p>

              {parseMs !== null && (
                <p className="mt-0.5 text-[11px] font-semibold text-[var(--text-secondary)] tabular-nums">
                  Routed in {parseMs < 0.1 ? "<0.1" : parseMs.toFixed(1)} ms ·{" "}
                  {actions.length} {actions.length === 1 ? "action" : "actions"}
                </p>
              )}
            </div>

            {/* Inline error banner (soft clay) */}
            {errorMessage && viewState !== "error" && (
              <StateBanner
                mode="error"
                errorTitle="Voice capture notice"
                errorMessage={errorMessage}
                onRetry={() => setErrorMessage(null)}
              />
            )}

            {/* Instant typed-scratchpad fallback */}
            <form onSubmit={handleFormSubmit} className="space-y-2.5">
              <label
                htmlFor="mindtray-voice-scratchpad"
                className="block text-[12px] font-bold uppercase tracking-[0.06em] text-[var(--text-secondary)]"
              >
                Typed Scratchpad
              </label>
              <textarea
                id="mindtray-voice-scratchpad"
                value={transcript}
                onChange={(event) => {
                  setTranscript(event.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                rows={2}
                placeholder="e.g. Buy milk, eggs, and dhaniya — or I just cleaned the AC filter today"
                className="w-full min-h-[68px] rounded-[20px] bg-[var(--surface-card)] border border-[var(--border-subtle)] px-4 py-2.5 text-[14px] leading-[1.45] text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] resize-none focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
              />
              <div className="flex flex-wrap items-center gap-2">
                <ExpressiveButton
                  type="submit"
                  variant="primary"
                  size="sm"
                  disabled={!transcript.trim()}
                  className="flex-1 min-w-[140px]"
                >
                  <CornerDownLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Route Note</span>
                </ExpressiveButton>

                <ExpressiveButton
                  type="button"
                  variant="tonal"
                  size="sm"
                  onClick={() => {
                    setTranscript(DEMO_FALLBACK_TRANSCRIPT);
                    runParse(DEMO_FALLBACK_TRANSCRIPT);
                  }}
                >
                  Try 1:45 AM sample
                </ExpressiveButton>

                {transcript && (
                  <ExpressiveButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    ariaLabel="Clear transcript"
                    onClick={handleReset}
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
                  </ExpressiveButton>
                )}
              </div>
            </form>

            {/* Collapsed "Original voice note" raw transcript toggle */}
            {transcript.trim().length > 0 && (
              <div className="rounded-[18px] bg-[var(--surface-container-low)] border border-[var(--border-subtle)] overflow-hidden">
                <button
                  type="button"
                  aria-expanded={isRawExpanded}
                  onClick={() => setIsRawExpanded((prev) => !prev)}
                  className="w-full min-h-[44px] px-4 py-2 flex items-center justify-between gap-2 text-[12px] font-semibold text-[var(--text-secondary)] cursor-pointer hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-[-2px]"
                >
                  <span>Original voice note</span>
                  {isRawExpanded ? (
                    <ChevronUp className="w-4 h-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                  )}
                </button>
                <AnimatePresence initial={false}>
                  {isRawExpanded && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={fastEffects}
                      className="overflow-hidden"
                    >
                      <p className="px-4 pb-3 text-[13px] leading-[1.45] text-[var(--text-primary)]">
                        “{transcript.trim()}”
                      </p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Calm 1-line helper hint when nothing parsed yet (no nested card or duplicate CTA) */}
            {actions.length === 0 && (viewState === "empty" || viewState === "default") && (
              <p className="px-1 text-center text-[13px] font-medium text-[var(--text-secondary)]">
                Speak or type a note above to route tasks, stash spots, and shared groceries.
              </p>
            )}

            {/* Routed actions with 35ms M3 Expressive card cascade */}
            {actions.length > 0 && (
              <section aria-label="Routed voice actions" className="space-y-3">
                <AnimatePresence initial={false}>
                  {actions.map((action, index) => {
                    const cascadeDelay = index * 0.035;

                    if (action.route === "SHARED_LIST") {
                      return (
                        <motion.div
                          key={action.id}
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ ...defaultSpatial, delay: cascadeDelay }}
                        >
                          <SharedAirlockCard
                            action={action}
                            status={airlockStatuses[action.id] ?? "PENDING_CONFIRM"}
                            dispatchStatus={airlockDispatch[action.id]?.status}
                            dispatchedRoomName={airlockDispatch[action.id]?.roomName}
                            onConfirm={handleConfirmShared}
                            onDismiss={handleDismissShared}
                            footerSlot={renderReroutePills(action)}
                          />
                        </motion.div>
                      );
                    }

                    const badge = getRouteBadgeMeta(action.route);
                    const isSaved = Boolean(savedIds[action.id]);
                    const isFlipped = Boolean(flippedIds[action.id]);
                    const hasDeadZoneFlip =
                      action.route === "TASK" &&
                      Boolean(action.isDeadZoneAmbiguous) &&
                      Boolean(action.dueIso) &&
                      Boolean(action.altDueIso);

                    const activeDateIso =
                      isFlipped && action.altDueIso
                        ? action.altDueIso
                        : action.dueIso;

                    const disambiguation =
                      hasDeadZoneFlip && action.dueIso && effectiveNow
                        ? formatDeadZoneDisambiguation(
                            new Date(action.dueIso),
                            effectiveNow,
                            rolloverHour,
                            isFlipped ? 1 : 0,
                          )
                        : null;

                    return (
                      <motion.article
                        key={action.id}
                        layout
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        transition={{ ...defaultSpatial, delay: cascadeDelay }}
                        className="rounded-[20px] bg-[var(--surface-card)] border border-[var(--border-subtle)] p-4 space-y-2.5 shadow-[var(--shadow-card)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ${badge.bgClass} ${badge.textClass}`}
                          >
                            {badge.label}
                          </span>
                          {action.room && (
                            <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                              {action.room}
                            </span>
                          )}
                          {!action.room && action.timeHint && !disambiguation && (
                            <span className="text-[12px] font-semibold text-[var(--text-secondary)] tabular-nums">
                              {action.timeHint}
                            </span>
                          )}
                        </div>

                        <div>
                          <p className="text-[15px] font-semibold leading-[1.35] text-[var(--text-primary)]">
                            {action.title}
                          </p>
                          {action.route === "STASH" && action.location && (
                            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
                              Stored in <span className="font-semibold text-[var(--text-primary)]">{action.location}</span>
                            </p>
                          )}
                          {action.route === "REVERSE_LOG" && (
                            <p className="mt-0.5 text-[13px] text-[var(--status-sage)] font-medium">
                              Logs completion date as {action.logicalDate ?? "today"}
                            </p>
                          )}
                        </div>

                        {/* DST-safe dead-zone 1-tap date flip pill */}
                        {disambiguation && activeDateIso && (
                          <div className="flex flex-wrap items-center gap-2 rounded-[14px] bg-[var(--status-amber-soft)] border border-[var(--status-amber-border)] px-3 py-2">
                            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--status-amber-text)] tabular-nums">
                              <CalendarClock className="w-4 h-4 shrink-0" aria-hidden="true" />
                              <span>{disambiguation.primaryLabel}</span>
                            </span>
                            <motion.button
                              type="button"
                              onClick={() => handleToggleDeadZoneDate(action.id)}
                              whileTap={{ scale: 0.96 }}
                              transition={fastSpatial}
                              className="min-h-[44px] ml-auto px-3 py-1 rounded-full bg-[var(--surface-card)] border border-[var(--status-amber-border)] text-[12px] font-bold text-[var(--status-amber-text)] cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-[var(--accent-terracotta)] focus-visible:outline-offset-2"
                            >
                              {disambiguation.toggleLabel}
                            </motion.button>
                          </div>
                        )}

                        {/* 1-tap re-route pills */}
                        <div className="pt-1 border-t border-[var(--border-subtle)] flex flex-col gap-2">
                          {renderReroutePills(action)}

                          {onCommitPersonalAction && (
                            <div className="flex justify-end">
                              <ExpressiveButton
                                type="button"
                                variant={isSaved ? "surface" : "tonal"}
                                size="sm"
                                disabled={isSaved}
                                onClick={() => handleSavePersonal(action)}
                              >
                                {isSaved ? "Saved locally" : `Save to ${badge.label}`}
                              </ExpressiveButton>
                            </div>
                          )}
                        </div>
                      </motion.article>
                    );
                  })}
                </AnimatePresence>
              </section>
            )}
          </>
        )}
      </div>
    </FloatingTray>
  );
}
