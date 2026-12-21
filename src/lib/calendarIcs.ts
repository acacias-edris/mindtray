import type { EventChecklistItem, StashItem } from "../types/domain";

export interface ParsedIcsEvent {
  uid: string;
  title: string;
  startAt: number;
  endAt?: number;
  isAllDay: boolean;
  location?: string;
  description?: string;
  transp?: string;
  partstat?: string;
}

export interface ParseIcsOptions {
  includeDeclined?: boolean;
  includeTransparent?: boolean;
}

export interface StashLocationMatch {
  stashItemId: string;
  stashLocation: string;
}

export interface GoogleCalendarTemplateInput {
  title: string;
  startAt: number;
  endAt?: number;
  location?: string;
  details?: string;
}

const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  ["charger", "adapter", "adaptor", "cable", "power", "usb", "type-c", "brick"],
  ["glasses", "spectacles", "specs", "eyeglasses", "chashma"],
  ["keys", "key", "chabi", "keychain"],
  ["passport", "documents", "document", "docs", "visa", "id", "card"],
  ["medicine", "medicines", "meds", "pills", "dawai", "prescription"],
  ["wallet", "purse", "batua"],
  ["umbrella", "chhata"],
];

const STOP_WORDS = new Set([
  "and",
  "the",
  "for",
  "with",
  "from",
  "your",
  "card",
  "list",
  "check",
  "proof",
  "current",
  "spare",
  "previous",
]);

function unescapeIcsText(value: string): string {
  return value
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function splitIcsProperty(rawLine: string): {
  name: string;
  params: Record<string, string>;
  value: string;
} | null {
  let inQuotes = false;
  let colonIndex = -1;

  for (let i = 0; i < rawLine.length; i += 1) {
    const ch = rawLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ":" && !inQuotes) {
      colonIndex = i;
      break;
    }
  }

  if (colonIndex === -1) return null;

  const left = rawLine.slice(0, colonIndex);
  const value = rawLine.slice(colonIndex + 1);

  const segments: string[] = [];
  let current = "";
  let segmentQuotes = false;

  for (let i = 0; i < left.length; i += 1) {
    const ch = left[i];
    if (ch === '"') {
      segmentQuotes = !segmentQuotes;
      current += ch;
    } else if (ch === ";" && !segmentQuotes) {
      segments.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  segments.push(current);

  const name = (segments[0] ?? "").trim().toUpperCase();
  if (!name) return null;

  const params: Record<string, string> = {};
  for (let i = 1; i < segments.length; i += 1) {
    const seg = segments[i];
    const eqIdx = seg.indexOf("=");
    if (eqIdx === -1) continue;
    const key = seg.slice(0, eqIdx).trim().toUpperCase();
    const rawParamVal = seg.slice(eqIdx + 1).trim();
    params[key] = rawParamVal.replace(/^"|"$/g, "");
  }

  return { name, params, value };
}

function parseIcsDate(
  rawValue: string,
  params: Record<string, string>,
): { timestamp: number; isAllDay: boolean } | null {
  const value = rawValue.trim();
  if (!value) return null;

  const isExplicitDate = (params.VALUE ?? "").toUpperCase() === "DATE";
  const dateOnlyMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(value);
  if (isExplicitDate && dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    return {
      timestamp: new Date(year, month - 1, day, 0, 0, 0, 0).getTime(),
      isAllDay: true,
    };
  }
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    return {
      timestamp: new Date(year, month - 1, day, 0, 0, 0, 0).getTime(),
      isAllDay: true,
    };
  }

  const utcMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?Z$/i.exec(
    value,
  );
  if (utcMatch) {
    const year = Number(utcMatch[1]);
    const month = Number(utcMatch[2]);
    const day = Number(utcMatch[3]);
    const hours = Number(utcMatch[4]);
    const minutes = Number(utcMatch[5]);
    const seconds = Number(utcMatch[6] ?? "0");
    return {
      timestamp: Date.UTC(year, month - 1, day, hours, minutes, seconds),
      isAllDay: false,
    };
  }

  const localMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?$/i.exec(
    value,
  );
  if (localMatch) {
    const year = Number(localMatch[1]);
    const month = Number(localMatch[2]);
    const day = Number(localMatch[3]);
    const hours = Number(localMatch[4]);
    const minutes = Number(localMatch[5]);
    const seconds = Number(localMatch[6] ?? "0");
    return {
      timestamp: new Date(
        year,
        month - 1,
        day,
        hours,
        minutes,
        seconds,
        0,
      ).getTime(),
      isAllDay: false,
    };
  }

  return null;
}

/**
 * Pure client-side RFC 5545 .ics parser.
 * Handles line unfolding, UTC/local/all-day dates, and filters out declined
 * (`PARTSTAT=DECLINED`) and free transparent (`TRANSP:TRANSPARENT`) events by default.
 */
export function parseIcsEvents(
  icsText: string,
  options: ParseIcsOptions = {},
): ParsedIcsEvent[] {
  const { includeDeclined = false, includeTransparent = false } = options;
  if (!icsText || !icsText.trim()) return [];

  // RFC 5545 §3.1: unfold CRLF/LF followed by a single space or horizontal tab.
  const unfolded = icsText.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  const events: ParsedIcsEvent[] = [];
  let inEvent = false;
  let uid = "";
  let title = "";
  let startAt: number | null = null;
  let endAt: number | undefined;
  let isAllDay = false;
  let location: string | undefined;
  let description: string | undefined;
  let transp: string | undefined;
  let partstat: string | undefined;

  const resetEvent = () => {
    uid = "";
    title = "";
    startAt = null;
    endAt = undefined;
    isAllDay = false;
    location = undefined;
    description = undefined;
    transp = undefined;
    partstat = undefined;
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const upper = trimmed.toUpperCase();
    if (upper === "BEGIN:VEVENT") {
      inEvent = true;
      resetEvent();
      continue;
    }

    if (upper === "END:VEVENT") {
      if (inEvent && startAt !== null && Number.isFinite(startAt)) {
        const isDeclined = partstat?.toUpperCase() === "DECLINED";
        const isTransparent = transp?.toUpperCase() === "TRANSPARENT";

        if (
          (includeDeclined || !isDeclined) &&
          (includeTransparent || !isTransparent)
        ) {
          const cleanTitle = title || "Untitled event";
          const fallbackUid = `event-${startAt}-${cleanTitle
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")}`;

          events.push({
            uid: uid || fallbackUid,
            title: cleanTitle,
            startAt,
            endAt,
            isAllDay,
            location,
            description,
            transp,
            partstat,
          });
        }
      }
      inEvent = false;
      resetEvent();
      continue;
    }

    if (!inEvent) continue;

    const prop = splitIcsProperty(rawLine);
    if (!prop) continue;

    switch (prop.name) {
      case "UID":
        uid = unescapeIcsText(prop.value.trim());
        break;
      case "SUMMARY":
        title = unescapeIcsText(prop.value.trim());
        break;
      case "DTSTART": {
        const parsed = parseIcsDate(prop.value, prop.params);
        if (parsed) {
          startAt = parsed.timestamp;
          isAllDay = parsed.isAllDay;
        }
        break;
      }
      case "DTEND": {
        const parsed = parseIcsDate(prop.value, prop.params);
        if (parsed) {
          endAt = parsed.timestamp;
        }
        break;
      }
      case "LOCATION":
        location = unescapeIcsText(prop.value.trim()) || undefined;
        break;
      case "DESCRIPTION":
        description = unescapeIcsText(prop.value.trim()) || undefined;
        break;
      case "TRANSP":
        transp = prop.value.trim().toUpperCase() || undefined;
        break;
      case "ATTENDEE": {
        const attendeePartstat = prop.params.PARTSTAT?.trim().toUpperCase();
        if (attendeePartstat === "DECLINED") {
          partstat = "DECLINED";
        } else if (attendeePartstat && !partstat) {
          partstat = attendeePartstat;
        }
        break;
      }
      case "PARTSTAT": {
        const directPartstat = prop.value.trim().toUpperCase();
        if (directPartstat === "DECLINED") {
          partstat = "DECLINED";
        } else if (directPartstat && !partstat) {
          partstat = directPartstat;
        }
        break;
      }
      default:
        break;
    }
  }

  return events.sort((a, b) => a.startAt - b.startAt);
}

export function formatStashLocation(
  item: Pick<StashItem, "location" | "zone">,
): string {
  const loc = item.location.trim();
  const zone = item.zone?.trim();
  if (!zone) return loc;
  if (loc.includes("→") || loc.toLowerCase().startsWith(zone.toLowerCase())) {
    return loc;
  }
  return `${zone} → ${loc}`;
}

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9\s-]/g, " ").replace(/\s+/g, " ").trim();
}

function tokenize(value: string): string[] {
  return normalizeText(value)
    .split(" ")
    .filter((token) => token.length >= 2);
}

export function expandSynonymTerms(term: string): Set<string> {
  const normalized = normalizeText(term);
  const terms = new Set<string>();
  if (!normalized) return terms;
  terms.add(normalized);

  for (const group of SYNONYM_GROUPS) {
    if (group.includes(normalized)) {
      for (const word of group) {
        terms.add(word);
      }
    }
  }

  return terms;
}

/**
 * Matches a checklist item label (e.g. "Insurance Card", "Passport", "Charger")
 * to a Home Stash item using exact name, substring, synonym, and tag scoring.
 */
export function matchStashLocation(
  label: string,
  stashItems: StashItem[],
): StashLocationMatch | null {
  const normalizedLabel = normalizeText(label);
  if (!normalizedLabel || stashItems.length === 0) return null;

  const labelTokens = tokenize(label);
  const significantTokens = labelTokens.filter((t) => !STOP_WORDS.has(t));
  const searchTokens = significantTokens.length > 0 ? significantTokens : labelTokens;

  let bestScore = 0;
  let bestItem: StashItem | null = null;

  for (const item of stashItems) {
    const normalizedName = normalizeText(item.name);
    const nameTokens = tokenize(item.name);
    const normalizedTags = (item.tags ?? [])
      .filter((tag) => !tag.toLowerCase().startsWith("lent-to:"))
      .map((tag) => normalizeText(tag));

    let score = 0;

    if (normalizedName === normalizedLabel) {
      score = 100;
    } else if (
      normalizedName.includes(normalizedLabel) ||
      (normalizedName.length >= 3 && normalizedLabel.includes(normalizedName))
    ) {
      score = 80;
    } else {
      for (const token of searchTokens) {
        if (nameTokens.includes(token)) {
          score = Math.max(score, 60);
          continue;
        }

        const synonyms = expandSynonymTerms(token);
        for (const syn of synonyms) {
          if (nameTokens.includes(syn) || normalizedName.includes(syn)) {
            score = Math.max(score, 50);
          }
        }

        for (const tag of normalizedTags) {
          if (tag === token) {
            score = Math.max(score, 40);
          } else if (synonyms.has(tag)) {
            score = Math.max(score, 30);
          }
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  if (!bestItem || bestScore === 0) return null;

  return {
    stashItemId: bestItem.id,
    stashLocation: formatStashLocation(bestItem),
  };
}

const PREP_TEMPLATES: readonly {
  keywords: readonly string[];
  items: readonly string[];
}[] = [
  {
    keywords: ["flight", "airport", "boarding"],
    items: [
      "Passport",
      "Boarding pass",
      "Charger & power bank",
      "Headphones",
      "Spare house keys",
    ],
  },
  {
    keywords: ["dentist", "dental"],
    items: [
      "Insurance Card",
      "Previous dental records",
      "Water bottle",
      "Lip balm",
    ],
  },
  {
    keywords: ["doctor", "clinic", "hospital", "checkup"],
    items: [
      "Insurance Card",
      "Previous blood report",
      "Prescriptions folder",
      "Current medicines list",
    ],
  },
  {
    keywords: ["trip", "travel", "vacation", "train", "weekend away"],
    items: [
      "Passport",
      "Charger & adapters",
      "Spare house keys",
      "Toiletries pouch",
      "Essential medicines",
    ],
  },
  {
    keywords: ["rent", "lease", "landlord", "flat"],
    items: [
      "Rent transfer proof",
      "Electricity meter reading",
      "Rental agreement documents",
      "Spare house keys",
    ],
  },
];

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Generates 1-tap micro-checklist prep suggestions based on event title keywords
 * and automatically enriches items with matching Home Stash location badges.
 */
export function suggestPrepChecklist(
  title: string,
  stashItems: StashItem[] = [],
): EventChecklistItem[] {
  const normalizedTitle = normalizeText(title);
  if (!normalizedTitle) return [];

  const matchedLabels: string[] = [];
  const seen = new Set<string>();

  for (const template of PREP_TEMPLATES) {
    const matches = template.keywords.some((kw) =>
      normalizedTitle.includes(kw),
    );
    if (!matches) continue;

    for (const label of template.items) {
      const key = normalizeText(label);
      if (seen.has(key)) continue;
      seen.add(key);
      matchedLabels.push(label);
    }
  }

  return matchedLabels.map((label, index) => {
    const stashMatch = matchStashLocation(label, stashItems);
    return {
      id: `prep-${slugify(label) || index}`,
      label,
      checked: false,
      stashItemId: stashMatch?.stashItemId,
      stashLocation: stashMatch?.stashLocation,
    };
  });
}

function toGoogleUtcStamp(ms: number): string {
  const iso = new Date(ms).toISOString();
  return iso.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/**
 * Builds a zero-OAuth Google Calendar TEMPLATE deep link for exporting tasks or events.
 */
export function buildGoogleCalendarTemplateUrl(
  event: GoogleCalendarTemplateInput,
): string {
  const endMs =
    event.endAt !== undefined && event.endAt > event.startAt
      ? event.endAt
      : event.startAt + 3_600_000;

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${toGoogleUtcStamp(event.startAt)}/${toGoogleUtcStamp(endMs)}`,
  });

  if (event.location) {
    params.set("location", event.location);
  }
  if (event.details) {
    params.set("details", event.details);
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
