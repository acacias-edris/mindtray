export interface HlcTimestamp {
  wallTime: number;
  counter: number;
  nodeId: string;
}

export type RoomMemberRole = "owner" | "member";

export interface RoomMember {
  id: string;
  displayName: string;
  role: RoomMemberRole;
  deviceId: string;
  joinedAt: number;
  lastSeenAt: number;
}

export type SyncEntityType = "task" | "stash" | "tracker" | "list_item";

export interface EncryptedFieldPatch {
  entityType: SyncEntityType;
  entityId: string;
  field: string;
  ciphertext: string;
  iv: string;
  hlc: HlcTimestamp;
  authorId: string;
}

export interface RoomDeltaFrame {
  version: 1;
  roomId: string;
  senderId: string;
  sentAt: number;
  patches: EncryptedFieldPatch[];
}
