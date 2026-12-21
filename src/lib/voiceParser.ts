import {
  DEFAULT_ROLLOVER_HOUR,
  addDaysToLogicalDate,
  formatDeadZoneDisambiguation,
  getLogicalDate,
  parseLogicalDate,
} from "./nightOwl";
import type { ParsedAction, VoiceTarget } from "../types/voice";

export type VoiceRoute = "TASK" | "STASH" | "SHARED_LIST" | "REVERSE_LOG";

export interface ParsedVoiceAction extends ParsedAction {
  route: VoiceRoute;
  dueIso?: string;
  altDueIso?: string;
  isDeadZoneAmbiguous?: boolean;
  quantity?: string;
  item?: string;
  airlockRequired?: boolean;
  location?: string;
  room?: string;
}

export interface VoiceParseResult {
  rawTranscript: string;
  actions: ParsedVoiceAction[];
  parseMs: number;
}

export const ROUTE_TARGET_MAP: Record<VoiceRoute, VoiceTarget> = {
  TASK: "personal_task",
  STASH: "home_stash",
  SHARED_LIST: "shared_room",
  REVERSE_LOG: "reverse_tracker",
};

export function routeToVoiceTarget(route: VoiceRoute): VoiceTarget {
  return ROUTE_TARGET_MAP[route];
}

const UNIT_PATTERN =
  "(?:kgs?|kilos?|gms?|grams?|gr|g|ltrs?|litres?|liters?|l|ml|packets?|packs?|pkts?|dozen|dz|bundles?|bunches?|bunch|bottles?|bags?|boxes?|box|pieces?|pcs?|pc|tins?|jars?|cans?)";

const REPAIR_MARKER_RE =
  /[\s,—–-]+(?:actually|wait\s+no|no\s+wait|matlab|nahi|make\s+it|instead)\b[\s,—–-]*/i;

const QTY_PREFIX_RE = new RegExp(
  `^(\\d+(?:\\.\\d+)?\\s*${UNIT_PATTERN}|half\\s+(?:a\\s+)?${UNIT_PATTERN}|\\d+(?:\\.\\d+)?)\\b\\s*(.*)$`,
  "i",
);

const QTY_ONLY_RE = new RegExp(
  `^(?:\\d+(?:\\.\\d+)?\\s*${UNIT_PATTERN}|half\\s+(?:a\\s+)?${UNIT_PATTERN}|\\d+(?:\\.\\d+)?)$`,
  "i",
);

const LIST_DEST_TAIL_RE =
  /\s*(?:,\s*)?\b(?:to|on|onto|in|into|for)\s+(?:the\s+|our\s+|my\s+)?((?:home|house|household|shared|family|kitchen|pantry|grocery|groceries|market|shopping)(?:\s+(?:groceries|grocery|list|room|pantry|supplies|items|errands))?|(?:[a-z]+\s+){0,2}(?:list|groceries|grocery|pantry|room))\s*$/i;

const KNOWN_ROOMS = [
  "living room",
  "dining room",
  "study room",
  "study",
  "kitchen",
  "bedroom",
  "bathroom",
  "balcony",
  "garage",
  "hallway",
  "hall",
  "office",
  "closet",
  "wardrobe",
  "entryway",
  "pantry",
  "utility",
  "terrace",
  "drawer",
] as const;

const HINGLISH_ALIAS_MAP: Readonly<Record<string, string>> = {
  "fresh dhaniya": "Fresh Coriander (Dhaniya)",
  dhaniya: "Coriander (Dhaniya)",
  atta: "Atta",
  aata: "Atta",
  doodh: "Milk (Doodh)",
  chini: "Sugar (Chini)",
  cheeni: "Sugar (Chini)",
  chawal: "Rice (Chawal)",
  aloo: "Potato (Aloo)",
  pyaz: "Onion (Pyaz)",
};

const HINGLISH_ALIAS_RE =
  /\b(fresh\s+dhaniya|dhaniya|atta|aata|doodh|chini|cheeni|chawal|aloo|pyaz)\b/gi;

const NON_GROCERY_PURCHASE_RE =
  /\b(?:tickets?|flights?|hotels?|subscriptions?|insurance|gift\s+cards?|domains?|courses?|pass(?:es)?|bills?|rent|policy|appointment|booking|bookings|medicine|prescription|vaccine|laptop|phone|charger|adapter)\b/i;

const REVERSE_LOG_VERB_LIST =
  "cleaned|changed|washed|replaced|finished|watered|descaled|serviced|mopped|wiped|sanitized|refilled|vacuumed|cleared|emptied|dusted|oiled|defrosted|trimmed|fixed|repaired|paid";

const REVERSE_LOG_PREFIX_RE = new RegExp(
  `^(?:log\\s+that\\s+)?(?:i\\s+)?(?:just\\s+)?(?:${REVERSE_LOG_VERB_LIST})\\b`,
  "i",
);

const REVERSE_LOG_DONE_RE =
  /^(?:just\s+|i\s+)?(?:done\s+with|finished\s+with|completed)\b/i;

const STASH_RE =
  /^(?:(?:i\s+)?(?:just\s+)?(?:kept|put|stored|left|stashed|tucked|placed|hid)|save\s+location(?:\s+for)?)\s+(?:the\s+|my\s+|our\s+|a\s+|an\s+)?(.+?)\s+(?:in|inside|on|under|behind|at|near|into)\s+(?:the\s+|my\s+|our\s+|a\s+|an\s+)?(.+)$/i;

const STASH_COPULA_RE =
  /^(?:the\s+|my\s+|our\s+)?(.+?)\s+(?:is|are)\s+(?:kept|stored|left|tucked|hidden)\s+(?:in|inside|on|under|behind|at|near)\s+(?:the\s+|my\s+|our\s+)?(.+)$/i;

const GROCERY_VERB_RE =
  /^(?:please\s+)?(?:add|put|buy|get|pick\s+up|grab|order|we\s+need|need\s+to\s+buy|need\s+more|stock\s+up\s+on|out\s+of)\b\s*/i;

const TASK_VERB_RE =
  /^(?:please\s+)?(?:remind\s+me(?:\s+to)?|remind(?:\s+me)?|don['’]t\s+forget(?:\s+to)?|remember\s+to|need\s+to|have\s+to|gotta|must|schedule|call|email|text|message|ping|pay|renew|submit|book|send|follow\s+up(?:\s+with|\s+on)?|check|prepare|review|draft|write|complete|finish)\b/i;

const TIME_HINT_RE =
  /\b(?:tomorrow|tmrw|tonight|today|this\s+(?:morning|afternoon|evening)|next\s+(?:week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|on\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in\s+\d+\s*(?:mins?|minutes?|hrs?|hours?)|at\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?))\b/i;

const CLAUSE_TRIGGER_SOURCE =
  "(?:remind\\s+me|remind|don['’]t\\s+forget|remember\\s+to|i\\s+(?:just\\s+)?(?:kept|put|stored|left|stashed|cleaned|changed|washed|replaced|finished|watered|descaled|serviced|mopped|wiped|sanitized|refilled|paid)|just\\s+(?:cleaned|changed|washed|replaced|finished|watered|descaled|serviced|mopped|wiped|sanitized|refilled)|(?:cleaned|changed|washed|replaced|finished)\\s+(?:the|my|our)|add\\s+(?:\\d|some|fresh|a\\b|[a-z]+\\s+(?:to|kg|g|l|ml|pack|bottle|bunch))|buy\\s+|pick\\s+up\\s+|grab\\s+|we\\s+need\\s+|schedule\\s+|call\\s+|email\\s+|pay\\s+|renew\\s+|submit\\s+|book\\s+)";

const CLAUSE_SPLIT_RE = new RegExp(
  `(?:,\\s*(?:and\\s+)?|\\s+and\\s+)(?=${CLAUSE_TRIGGER_SOURCE})`,
  "i",
);

const SENTENCE_SPLIT_RE = /(?<!\d)\.(?!\d)(?!\s*(?:m\.|m\b))|[;!?]+/i;

const WEEKDAY_NAMES: Readonly<Record<string, number>> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function titleCaseWord(word: string): string {
  if (!word) return word;
  if (/^[A-Z]{2,}$/.test(word)) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

function capitalizeFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function normalizeUnit(rawQty: string): string {
  return rawQty
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\bkgs?\b|\bkilos?\b/i, "kg")
    .replace(/\bgms?\b|\bgrams?\b|\bgr\b/i, "g")
    .replace(/\bltrs?\b|\blitres?\b|\bliters?\b/i, "L")
    .replace(/\bl\b/i, "L")
    .replace(/\bml\b/i, "ml")
    .replace(/\bpkts?\b/i, "pack")
    .replace(/\bdz\b/i, "dozen");
}

function applyHinglishAliases(raw: string): string {
  return raw
    .trim()
    .replace(HINGLISH_ALIAS_RE, (match) => {
      const normalizedKey = match.toLowerCase().replace(/\s+/g, " ");
      return HINGLISH_ALIAS_MAP[normalizedKey] ?? match;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function formatItemDisplay(rawItem: string): string {
  const cleaned = rawItem
    .trim()
    .replace(/^(?:the|some|a|an|more|of)\s+/i, "")
    .replace(/[,.;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "";

  const aliased = applyHinglishAliases(cleaned);
  // Preserve parenthetical Hinglish alias casing verbatim; otherwise capitalize first word/phrase cleanly.
  if (aliased.includes("(")) {
    return capitalizeFirst(aliased);
  }
  return aliased
    .split(" ")
    .map((word, index) => (index === 0 ? titleCaseWord(word) : word.toLowerCase()))
    .join(" ");
}

function extractQuantityAndItem(raw: string): { quantity?: string; item: string } {
  const cleaned = raw
    .trim()
    .replace(/^(?:the|some|more|of)\s+/i, "")
    .replace(/[,.;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const match = QTY_PREFIX_RE.exec(cleaned);
  if (match) {
    const qty = normalizeUnit(match[1]);
    const rest = match[2].replace(/^of\s+/i, "").trim();
    if (rest) {
      return {
        quantity: qty,
        item: formatItemDisplay(rest),
      };
    }
    return {
      quantity: qty,
      item: "",
    };
  }

  return {
    item: formatItemDisplay(cleaned),
  };
}

function findRepairSupersededStart(before: string): number {
  // Prefer boundary after the last comma, em-dash, semicolon, or clause verb right before the repaired span.
  const verbBoundaryRe =
    /(?:^|[,;—–]|\band\s+)\s*(?:please\s+)?(?:add|put|buy|get|pick\s+up|grab|order|we\s+need|need\s+to\s+buy|need|stock\s+up\s+on)\s+/gi;
  let lastVerbEnd = -1;
  let match: RegExpExecArray | null = verbBoundaryRe.exec(before);
  while (match !== null) {
    lastVerbEnd = match.index + match[0].length;
    match = verbBoundaryRe.exec(before);
  }

  // Also check last comma / em-dash before the repair marker (e.g. "buy milk, eggs, actually brown eggs")
  const commaDashIdx = Math.max(
    before.lastIndexOf(","),
    before.lastIndexOf("—"),
    before.lastIndexOf("–"),
  );

  if (lastVerbEnd !== -1 && lastVerbEnd >= commaDashIdx) {
    return lastVerbEnd;
  }
  if (commaDashIdx !== -1) {
    return commaDashIdx + 1;
  }
  return 0;
}

function findRepairReplacementEnd(after: string): { end: number; tailSeparator: string } {
  // Stop at closing em-dash/en-dash, next comma/and, or trailing list destination preposition.
  const patterns: ReadonlyArray<{ re: RegExp; useSpace: boolean }> = [
    { re: /\s*[—–]\s*/, useSpace: true },
    { re: /\s*,\s*(?=(?:to|on|onto|in|into|for)\s+)/i, useSpace: true },
    { re: /\s*,\s*(?=and\b)/i, useSpace: false },
    {
      re: /\s+(?=(?:to|on|onto|in|into|for)\s+(?:the\s+|our\s+|my\s+)?(?:home|house|household|shared|family|kitchen|pantry|grocery|groceries|market|shopping|[a-z]+\s+(?:list|groceries|room))\b)/i,
      useSpace: true,
    },
    { re: /\s*,\s*(?=[a-z])/i, useSpace: false },
  ];

  let bestEnd = after.length;
  let tailSeparator = "";

  for (const { re, useSpace } of patterns) {
    const match = re.exec(after);
    if (match && match.index < bestEnd) {
      bestEnd = match.index;
      tailSeparator = useSpace ? " " : "";
    }
  }

  return { end: bestEnd, tailSeparator };
}

function mergeRepairSpan(supersededRaw: string, replacementRaw: string): string {
  const superseded = supersededRaw.trim().replace(/^[,—–\s]+|[,—–\s]+$/g, "");
  const replacement = replacementRaw.trim().replace(/^[,—–\s]+|[,—–\s]+$/g, "");

  if (!replacement) return superseded;
  if (!superseded) return replacement;

  // Quantity-only repair (e.g. "2 kg atta" actually "5 kg") preserves the superseded item noun.
  if (QTY_ONLY_RE.test(replacement)) {
    const prevQtyMatch = QTY_PREFIX_RE.exec(superseded);
    const preservedNoun = prevQtyMatch ? prevQtyMatch[2].trim() : superseded;
    if (preservedNoun) {
      return `${replacement} ${preservedNoun}`.trim();
    }
    return replacement;
  }

  // If replacement has no quantity but superseded had a quantity, preserve quantity only when
  // replacement isn't clearly replacing the entire item phrase with a count.
  const prevQtyMatch = QTY_PREFIX_RE.exec(superseded);
  const nextQtyMatch = QTY_PREFIX_RE.exec(replacement);
  if (prevQtyMatch && !nextQtyMatch && prevQtyMatch[1]) {
    // Only keep previous quantity when replacing a noun directly (e.g. "5 kg atta actually whole wheat atta").
    const prevNoun = prevQtyMatch[2].trim().toLowerCase();
    if (prevNoun && replacement.toLowerCase().includes(prevNoun)) {
      return `${prevQtyMatch[1]} ${replacement}`.trim();
    }
  }

  return replacement;
}

function applyRepairBacktracking(input: string): string {
  let text = input.trim();

  for (let pass = 0; pass < 5; pass += 1) {
    const markerMatch = REPAIR_MARKER_RE.exec(text);
    if (!markerMatch) break;

    const before = text.slice(0, markerMatch.index);
    const after = text.slice(markerMatch.index + markerMatch[0].length);

    const spanStart = findRepairSupersededStart(before);
    const prefix = before.slice(0, spanStart);
    const superseded = before.slice(spanStart);

    const { end: spanEnd, tailSeparator } = findRepairReplacementEnd(after);
    const replacement = after.slice(0, spanEnd);
    let suffix = after.slice(spanEnd);

    // Normalize leading em-dash / comma right before a destination preposition like ", to home groceries".
    suffix = suffix
      .replace(/^\s*[—–]+\s*/, "")
      .replace(/^\s*,\s*(?=(?:to|on|onto|in|into|for)\s+)/i, "");

    const merged = mergeRepairSpan(superseded, replacement);
    text = `${prefix}${merged}${suffix ? `${tailSeparator}${suffix}` : ""}`
      .replace(/\s+/g, " ")
      .trim();
  }

  return text.replace(/[—–]/g, " ").replace(/\s+/g, " ").trim();
}

function splitIntoClauses(transcript: string): string[] {
  const repaired = applyRepairBacktracking(transcript);
  if (!repaired) return [];

  const sentences = repaired
    .split(SENTENCE_SPLIT_RE)
    .map((part) => part.trim())
    .filter(Boolean);

  const clauses: string[] = [];
  for (const sentence of sentences) {
    const subParts = sentence
      .split(CLAUSE_SPLIT_RE)
      .map((part) => part.trim().replace(/^[,;:\s]+|[,;:\s]+$/g, ""))
      .filter(Boolean);
    clauses.push(...subParts);
  }

  return clauses;
}

function parseClockTime(text: string): { hour: number; minute: number; matched: string } | null {
  const match = /\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i.exec(text);
  if (!match) return null;

  const rawHour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  if (rawHour < 1 || rawHour > 12 || minute < 0 || minute > 59) return null;

  const isPm = match[3].toLowerCase().startsWith("p");
  const hour24 = isPm
    ? rawHour === 12
      ? 12
      : rawHour + 12
    : rawHour === 12
      ? 0
      : rawHour;

  return { hour: hour24, minute, matched: match[0] };
}

interface ResolvedTimeInfo {
  dueIso?: string;
  altDueIso?: string;
  isDeadZoneAmbiguous?: boolean;
  timeHint?: string;
  logicalDate: string;
}

function formatClockLabel(hour24: number, minute: number): string {
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const minPart = minute === 0 ? "" : `:${String(minute).padStart(2, "0")}`;
  return `${hour12}${minPart} ${suffix}`;
}

function resolveTaskTime(
  clause: string,
  now: Date,
  rolloverHour: number,
): ResolvedTimeInfo {
  const logicalToday = getLogicalDate(now, rolloverHour);
  const isDeadZone = now.getHours() < rolloverHour;
  const lower = clause.toLowerCase();

  // Relative durations ("in 2 hours", "in 30 minutes") are always unambiguous and strictly future.
  const relMatch = /\bin\s+(\d+)\s*(mins?|minutes?|hrs?|hours?)\b/i.exec(clause);
  if (relMatch) {
    const amount = Number(relMatch[1]);
    const isHours = relMatch[2].toLowerCase().startsWith("h");
    const target = new Date(
      now.getTime() + amount * (isHours ? 3_600_000 : 60_000),
    );
    return {
      dueIso: target.toISOString(),
      isDeadZoneAmbiguous: false,
      timeHint: relMatch[0].trim(),
      logicalDate: getLogicalDate(target, rolloverHour),
    };
  }

  const clock = parseClockTime(clause);
  const hasTomorrow = /\b(?:tomorrow|tmrw)\b/i.test(lower);
  const hasToday = /\btoday\b/i.test(lower);
  const hasTonight = /\btonight\b/i.test(lower);
  const hasThisMorning = /\bthis\s+morning\b/i.test(lower);
  const hasThisAfternoon = /\bthis\s+afternoon\b/i.test(lower);
  const hasThisEvening = /\bthis\s+evening\b/i.test(lower);

  const weekdayMatch =
    /\b(?:on|next)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i.exec(
      lower,
    );

  // If no time keyword or clock time is present, leave dueIso unset.
  if (
    !clock &&
    !hasTomorrow &&
    !hasToday &&
    !hasTonight &&
    !hasThisMorning &&
    !hasThisAfternoon &&
    !hasThisEvening &&
    !weekdayMatch
  ) {
    return { logicalDate: logicalToday };
  }

  const hour = clock
    ? clock.hour
    : hasTonight
      ? 21
      : hasThisEvening
        ? 18
        : hasThisAfternoon
          ? 14
          : 9;
  const minute = clock ? clock.minute : 0;

  let baseDate: Date;
  let dayLabel = "";
  let ambiguous = false;

  if (hasTomorrow) {
    // Use Night Owl logical date so at 01:45 AM (Mon logical night), "tomorrow" resolves first to Tue (logical tomorrow).
    const logicalTomorrow = addDaysToLogicalDate(logicalToday, 1);
    baseDate = parseLogicalDate(logicalTomorrow);
    baseDate.setHours(hour, minute, 0, 0);
    dayLabel = "Tomorrow";
    ambiguous = isDeadZone;
  } else if (weekdayMatch) {
    const desiredDay = WEEKDAY_NAMES[weekdayMatch[1].toLowerCase()];
    baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
    let delta = (desiredDay - baseDate.getDay() + 7) % 7;
    if (delta === 0) delta = 7;
    baseDate.setDate(baseDate.getDate() + delta);
    dayLabel = capitalizeFirst(weekdayMatch[1]);
  } else if (hasToday || hasTonight || hasThisMorning || hasThisAfternoon || hasThisEvening) {
    baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
    dayLabel = hasTonight
      ? "Tonight"
      : hasThisMorning
        ? "This morning"
        : hasThisAfternoon
          ? "This afternoon"
          : hasThisEvening
            ? "This evening"
            : "Today";
    ambiguous = isDeadZone;
  } else {
    // Bare clock time like "at 2:30 AM" or "at 11 AM".
    baseDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute, 0, 0);
    ambiguous = isDeadZone;
  }

  // DST-safe past-time prevention: never schedule in the past.
  if (baseDate.getTime() <= now.getTime()) {
    baseDate.setDate(baseDate.getDate() + 1);
  }

  const primary = formatDeadZoneDisambiguation(baseDate, now, rolloverHour, 0);
  const alt = formatDeadZoneDisambiguation(baseDate, now, rolloverHour, 1);
  const clockLabel = formatClockLabel(baseDate.getHours(), baseDate.getMinutes());
  const timeHint = dayLabel ? `${dayLabel} at ${clockLabel}` : `At ${clockLabel}`;

  return {
    dueIso: primary.resolvedDate.toISOString(),
    altDueIso: ambiguous ? alt.resolvedDate.toISOString() : undefined,
    isDeadZoneAmbiguous: ambiguous ? true : undefined,
    timeHint,
    logicalDate: getLogicalDate(primary.resolvedDate, rolloverHour),
  };
}

function inferRoom(location: string): string | undefined {
  const lower = location.toLowerCase();
  for (const room of KNOWN_ROOMS) {
    if (lower.includes(room)) {
      if (room === "study room") return "Study";
      if (room === "drawer") return undefined;
      return room
        .split(" ")
        .map((w) => titleCaseWord(w))
        .join(" ");
    }
  }
  return undefined;
}

function formatRoomName(rawDest: string): string {
  const cleaned = rawDest
    .trim()
    .replace(/^(?:the|our|my)\s+/i, "")
    .replace(/[,.;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return "Home Groceries";
  return cleaned
    .split(" ")
    .map((word) => titleCaseWord(word))
    .join(" ");
}

function extractTaskTitle(clause: string): string {
  let title = clause.trim();

  // Handle "Remind me tomorrow at 11 AM to renew car insurance"
  const remindToMatch =
    /^remind\s+me\s+(?:.+?)\s+to\s+(.+)$/i.exec(title) ??
    /^don['’]t\s+forget\s+to\s+(.+)$/i.exec(title) ??
    /^remember\s+to\s+(.+)$/i.exec(title);

  if (remindToMatch) {
    title = remindToMatch[1].trim();
  } else {
    title = title.replace(/^remind\s+me\s+(?:to\s+)?/i, "");
    title = title.replace(/\s*\b(?:tomorrow|tmrw|tonight|today|this\s+(?:morning|afternoon|evening))\b/gi, " ");
    title = title.replace(/\s*\bat\s+\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?\b/gi, " ");
    title = title.replace(/\s*\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b/gi, " ");
    title = title.replace(/\s*\bin\s+\d+\s*(?:mins?|minutes?|hrs?|hours?)\b/gi, " ");
  }

  title = title.replace(/[,.;:]+$/g, "").replace(/\s+/g, " ").trim();
  return capitalizeFirst(title || clause.trim());
}

function makeActionId(index: number, route: VoiceRoute, title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return `voice-${index + 1}-${route.toLowerCase()}-${slug || "item"}`;
}

function extractReverseLog(
  clause: string,
  index: number,
  now: Date,
  rolloverHour: number,
): ParsedVoiceAction {
  const cleaned = clause
    .trim()
    .replace(/^(?:log\s+that\s+)?(?:i\s+)?(?:just\s+)?/i, "")
    .replace(/\s*\b(?:today|just\s+now|this\s+morning|tonight|earlier)\b\s*$/i, "")
    .replace(/[,.;:]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();

  const verbObjMatch = new RegExp(
    `^(${REVERSE_LOG_VERB_LIST})\\s+(?:the\\s+|my\\s+|our\\s+|a\\s+|an\\s+)?(.+)$`,
    "i",
  ).exec(cleaned);

  const verb = verbObjMatch ? capitalizeFirst(verbObjMatch[1]) : "";
  const rawItem = verbObjMatch
    ? verbObjMatch[2].trim()
    : cleaned.replace(/^(?:done\s+with|finished\s+with|completed)\s+(?:the\s+|my\s+)?/i, "");

  const item = applyHinglishAliases(rawItem).trim();
  const title = verb ? `${verb} ${item}` : capitalizeFirst(cleaned);
  const logicalDate = getLogicalDate(now, rolloverHour);

  return {
    id: makeActionId(index, "REVERSE_LOG", title),
    transcript: clause,
    route: "REVERSE_LOG",
    target: routeToVoiceTarget("REVERSE_LOG"),
    title,
    item: capitalizeFirst(item),
    confidence: 0.94,
    logicalDate,
    timeHint: /\btoday\b/i.test(clause) ? "Today" : "Just now",
    rawTokens: clause.split(/\s+/).filter(Boolean),
  };
}

function extractStash(
  clause: string,
  index: number,
  now: Date,
  rolloverHour: number,
): ParsedVoiceAction | null {
  const match = STASH_RE.exec(clause) ?? STASH_COPULA_RE.exec(clause);
  if (!match) return null;

  const rawItem = match[1].trim().replace(/[,.;:]+$/g, "");
  const rawLocation = match[2].trim().replace(/[,.;:]+$/g, "");
  if (!rawItem || !rawLocation) return null;

  const item = capitalizeFirst(applyHinglishAliases(rawItem));
  const room = inferRoom(rawLocation);

  return {
    id: makeActionId(index, "STASH", item),
    transcript: clause,
    route: "STASH",
    target: routeToVoiceTarget("STASH"),
    title: item,
    item,
    location: rawLocation,
    locationHint: rawLocation,
    room,
    roomHint: room,
    confidence: 0.93,
    logicalDate: getLogicalDate(now, rolloverHour),
    rawTokens: clause.split(/\s+/).filter(Boolean),
  };
}

function splitGroceryItems(body: string): string[] {
  const trimmed = body.trim().replace(/^[,;:\s]+|[,;:\s]+$/g, "");
  if (!trimmed) return [];

  if (!trimmed.includes(",") && !/\band\b/i.test(trimmed)) {
    return [trimmed];
  }

  return trimmed
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+/i)
    .map((part) => part.trim().replace(/^and\s+/i, "").replace(/[,.;:]+$/g, "").trim())
    .filter(Boolean);
}

function extractSharedListActions(
  clause: string,
  startIndex: number,
  now: Date,
  rolloverHour: number,
): ParsedVoiceAction[] {
  const withoutVerb = clause.replace(GROCERY_VERB_RE, "").trim();
  const destMatch = LIST_DEST_TAIL_RE.exec(withoutVerb);

  const room = destMatch ? formatRoomName(destMatch[1]) : "Home Groceries";
  const body = destMatch
    ? withoutVerb.slice(0, destMatch.index).trim()
    : withoutVerb;

  const parts = splitGroceryItems(body);
  const logicalDate = getLogicalDate(now, rolloverHour);

  return parts.map((part, offset) => {
    const { quantity, item } = extractQuantityAndItem(part);
    const displayItem = item || formatItemDisplay(part);
    const title = quantity ? `${quantity} ${displayItem}` : displayItem;

    return {
      id: makeActionId(startIndex + offset, "SHARED_LIST", title),
      transcript: clause,
      route: "SHARED_LIST",
      target: routeToVoiceTarget("SHARED_LIST"),
      title,
      quantity,
      item: displayItem,
      room,
      roomHint: room,
      airlockRequired: true,
      confidence: 0.95,
      logicalDate,
      rawTokens: part.split(/\s+/).filter(Boolean),
    };
  });
}

function extractTask(
  clause: string,
  index: number,
  now: Date,
  rolloverHour: number,
): ParsedVoiceAction {
  const timeInfo = resolveTaskTime(clause, now, rolloverHour);
  const title = extractTaskTitle(clause);

  const action: ParsedVoiceAction = {
    id: makeActionId(index, "TASK", title),
    transcript: clause,
    route: "TASK",
    target: routeToVoiceTarget("TASK"),
    title,
    confidence: 0.92,
    logicalDate: timeInfo.logicalDate,
    rawTokens: clause.split(/\s+/).filter(Boolean),
  };

  if (timeInfo.dueIso) action.dueIso = timeInfo.dueIso;
  if (timeInfo.altDueIso) action.altDueIso = timeInfo.altDueIso;
  if (timeInfo.isDeadZoneAmbiguous) {
    action.isDeadZoneAmbiguous = timeInfo.isDeadZoneAmbiguous;
  }
  if (timeInfo.timeHint) action.timeHint = timeInfo.timeHint;

  return action;
}

function classifyClause(
  clause: string,
  startIndex: number,
  now: Date,
  rolloverHour: number,
): ParsedVoiceAction[] {
  // 1. Explicit REVERSE_LOG takes top priority ("I just cleaned the AC filter today").
  if (REVERSE_LOG_PREFIX_RE.test(clause) || REVERSE_LOG_DONE_RE.test(clause)) {
    return [extractReverseLog(clause, startIndex, now, rolloverHour)];
  }

  // 2. Physical STASH location note ("I kept the spare key in the blue study box").
  const stashAction = extractStash(clause, startIndex, now, rolloverHour);
  if (stashAction) {
    return [stashAction];
  }

  // 3. Timed purchases ("buy concert tickets tomorrow at 5pm") & non-grocery purchases route to TASK.
  const hasTimeHint = TIME_HINT_RE.test(clause);
  const isNonGroceryPurchase = NON_GROCERY_PURCHASE_RE.test(clause);
  if (GROCERY_VERB_RE.test(clause) && (hasTimeHint || isNonGroceryPurchase)) {
    return [extractTask(clause, startIndex, now, rolloverHour)];
  }

  // 4. Shared household list items ALWAYS require the Shared Airlock.
  if (GROCERY_VERB_RE.test(clause) || LIST_DEST_TAIL_RE.test(clause)) {
    const listActions = extractSharedListActions(clause, startIndex, now, rolloverHour);
    if (listActions.length > 0) {
      return listActions;
    }
  }

  // 5. Explicit task triggers or fallback personal task.
  if (TASK_VERB_RE.test(clause) || hasTimeHint) {
    return [extractTask(clause, startIndex, now, rolloverHour)];
  }

  return [extractTask(clause, startIndex, now, rolloverHour)];
}

export function parseVoiceTranscript(
  transcript: string,
  now: Date = new Date(),
  rolloverHour: number = DEFAULT_ROLLOVER_HOUR,
): VoiceParseResult {
  const start = nowMs();
  const rawTranscript = transcript.trim();

  if (!rawTranscript) {
    return {
      rawTranscript: "",
      actions: [],
      parseMs: Math.max(0, nowMs() - start),
    };
  }

  const clauses = splitIntoClauses(rawTranscript);
  const actions: ParsedVoiceAction[] = [];

  for (const clause of clauses) {
    const parsed = classifyClause(clause, actions.length, now, rolloverHour);
    actions.push(...parsed);
  }

  return {
    rawTranscript,
    actions,
    parseMs: Math.max(0, nowMs() - start),
  };
}
