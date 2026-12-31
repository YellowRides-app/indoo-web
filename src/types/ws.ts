import { z } from "zod";

export const WsMessageCreatedPayloadSchema = z.object({
  type: z.string().optional(),
  messageId: z.string(),
  conversationId: z.string(),
  senderId: z.string(),
  recipientId: z.string().optional(),
  bucket: z.number().default(0),
  ciphertext: z.string(),
  mediaKey: z.string().nullable().optional(),
  messageType: z.number().default(2),
  mediaId: z.string().nullable().optional(),
  clientMessageId: z.string().default(""),
  senderLang: z.string().nullable().optional(),
  recipientPreferredLang: z.string().nullable().optional(),
  timestamp: z.number().nullable().optional(),
  disappearingAt: z.number().nullable().optional(),
});

export const WsOutgoingEnvelopeSchema = z.object({
  type: z.literal("message"),
  payload: z.string(),
});

export const WsTypingEventSchema = z.object({
  type: z.literal("typing"),
  conversationId: z.string(),
  isTyping: z.boolean(),
  userId: z.string().optional(),
});

export const WsMessageStatusFrameSchema = z.object({
  type: z.literal("MESSAGE_STATUS"),
  message_id: z.string().optional(),
  messageId: z.string().optional(),
  conversation_id: z.string().optional(),
  conversationId: z.string().optional(),
  status: z.number(),
  client_message_id: z.string().nullable().optional(),
  disappearingAt: z.number().nullable().optional(),
});

export const WsPresenceUpdateSchema = z.object({
  type: z.literal("presence"),
  userId: z.string(),
  isOnline: z.union([z.boolean(), z.string()]).transform((v) => v === true || v === "true"),
  lastSeen: z.string().nullable().optional(),
});

export const WsMessageReactionAddedSchema = z.object({
  type: z.literal("message.reaction.added"),
  conversationId: z.string(),
  messageId: z.string(),
  userId: z.string(),
  emoji: z.string(),
});

export const WsMessageReactionRemovedSchema = z.object({
  type: z.literal("message.reaction.removed"),
  conversationId: z.string(),
  messageId: z.string(),
  userId: z.string(),
});

export const WsMessageDeletedSchema = z.object({
  type: z.literal("message.deleted"),
  conversationId: z.string(),
  messageId: z.string(),
  deletedForEveryone: z.boolean(),
});

export const WsMessageEditedSchema = z.object({
  type: z.literal("message.edited"),
  conversationId: z.string(),
  messageId: z.string(),
  editedAt: z.string(),
  ciphertext: z.string().optional(),
});

export const WsLocationUpdatedSchema = z.object({
  type: z.literal("location.updated"),
  conversationId: z.string(),
  messageId: z.string(),
  latitude: z.number(),
  longitude: z.number(),
  lastUpdated: z.string(),
});

export const WsLocationStoppedSchema = z.object({
  type: z.literal("location.sharing.stopped"),
  conversationId: z.string(),
  messageId: z.string(),
});

export const WsConversationPinnedSchema = z.object({
  type: z.literal("conversation.pinned"),
  conversationId: z.string(),
  pinned: z.boolean(),
});

export const WsConversationArchivedSchema = z.object({
  type: z.literal("conversation.archived"),
  conversationId: z.string(),
  archived: z.boolean(),
});

export const WsConversationMutedSchema = z.object({
  type: z.literal("conversation.muted"),
  conversationId: z.string(),
  muted: z.boolean(),
});

export const WsChatClearedSchema = z.object({
  type: z.literal("chat.cleared"),
  conversationId: z.string(),
  clearedAt: z.string(),
});

export const WsBackupProgressSchema = z.object({
  type: z.literal("backup.progress"),
  backupId: z.string(),
  processedMessages: z.number(),
  totalMessages: z.number(),
  progressPercent: z.number(),
});

export const WsDeviceUnlinkedSchema = z.object({
  type: z.literal("device.unlinked"),
  deviceId: z.string(),
});

export const WsCallRingingSchema = z.object({
  type: z.literal("call.ringing"),
  callId: z.string(),
  callType: z.string(),
  callerId: z.string(),
  callerName: z.string(),
  callerAvatarUrl: z.string().nullable().optional(),
  authToken: z.string(),
});

export const WsCallStateUpdateSchema = z.object({
  type: z.literal("call.state_update"),
  callId: z.string(),
  status: z.string(),
  endReason: z.string().nullable().optional(),
  answeredAt: z.string().nullable().optional(),
  endedAt: z.string().nullable().optional(),
  durationSecs: z.number().nullable().optional(),
});

export const WsCallIncomingSchema = z.object({
  type: z.literal("CALL_INCOMING"),
  callId: z.string(),
  callerId: z.string(),
  callType: z.string(),
  sdp: z.string(),
});

export const WsCallAnsweredSchema = z.object({
  type: z.literal("CALL_ANSWERED"),
  callId: z.string(),
  sdp: z.string(),
});

export const WsCallIceCandidateSchema = z.object({
  type: z.literal("CALL_ICE_CANDIDATE"),
  callId: z.string(),
  candidate: z.string(),
});

export const WsCallEndedSchema = z.object({
  type: z.literal("CALL_ENDED"),
  callId: z.string(),
  reason: z.string(),
  duration: z.number().nullable().optional(),
});

export const WsSenderKeySchema = z.object({
  type: z.enum(["SENDER_KEY_DISTRIBUTION", "sender_key_distribution"]),
  id: z.string().optional(),
  groupId: z.string().optional(),
  distributorId: z.string().optional(),
  encryptedDistribution: z.string().optional(),
  payload: z.string().optional(),
});

export const WsErrorSchema = z.object({
  type: z.literal("ERROR"),
  code: z.string(),
  message: z.string(),
});

export const WsPollVoteUpdatedSchema = z.object({
  type: z.literal("poll.vote.updated"),
  conversationId: z.string(),
  pollId: z.string(),
  totalVotes: z.number().default(0),
});

export const WsDisappearingChangedSchema = z.object({
  type: z.literal("conversation.disappearing.changed"),
  conversationId: z.string(),
  ttlSeconds: z.number().nullable().optional(),
});

export const WsChannelUpdatePostedSchema = z.object({
  type: z.literal("channel.update.posted"),
  channelId: z.string().optional(),
  conversationId: z.string().optional(),
});

export type WsMessageCreatedPayload = z.infer<typeof WsMessageCreatedPayloadSchema>;
export type WsCallRinging = z.infer<typeof WsCallRingingSchema>;
export type WsCallIncoming = z.infer<typeof WsCallIncomingSchema>;
export type WsCallStateUpdate = z.infer<typeof WsCallStateUpdateSchema>;

