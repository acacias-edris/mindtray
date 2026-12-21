export type VoiceTarget =
  | "personal_task"
  | "home_stash"
  | "reverse_tracker"
  | "shared_room"
  | "calendar_event";

export type AirlockStatus = "PENDING_CONFIRM" | "APPROVED" | "DISMISSED";

export interface ParsedAction {
  id: string;
  transcript: string;
  target: VoiceTarget;
  title: string;
  confidence: number;
  logicalDate?: string;
  timeHint?: string;
  roomHint?: string;
  locationHint?: string;
  rawTokens?: string[];
}

export interface AirlockItem {
  id: string;
  status: AirlockStatus;
  action: ParsedAction;
  roomId: string;
  roomName: string;
  createdAt: number;
  resolvedAt?: number;
}
