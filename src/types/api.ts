import { z } from "zod";

export const ProblemDetailsSchema = z.object({
  type: z.string().optional(),
  title: z.string().optional(),
  status: z.number().optional(),
  detail: z.string().optional(),
  instance: z.string().optional(),
  traceId: z.string().optional(),
  code: z.string().optional(),
  message: z.string().optional(),
});

export type ProblemDetails = z.infer<typeof ProblemDetailsSchema>;

export const AuthTokensSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().optional().default(900),
  familyId: z.string().nullable().optional(),
});

export type AuthTokens = z.infer<typeof AuthTokensSchema>;

export const OtpSendResponseSchema = z.object({
  success: z.boolean(),
  message: z.string(),
  devOtp: z.string().nullable().optional(),
  resendAfterSeconds: z.number().nullable().optional(),
});

export type OtpSendResponse = z.infer<typeof OtpSendResponseSchema>;

export const OtpVerifyResponseSchema = z.object({
  success: z.boolean(),
  message: z.string(),
  accessToken: z.string().nullable().optional(),
  refreshToken: z.string().nullable().optional(),
  expiresIn: z.number().nullable().optional(),
  isNewUser: z.boolean().nullable().optional(),
  devOtp: z.string().nullable().optional(),
  /** Two-step verification is on: no tokens yet, send the PIN with pinToken. */
  pinRequired: z.boolean().nullable().optional(),
  pinToken: z.string().nullable().optional(),
});

export type OtpVerifyResponse = z.infer<typeof OtpVerifyResponseSchema>;

export const VerificationStartResponseSchema = z.object({
  sessionId: z.string(),
  selectedMethod: z.string().optional(),
  method: z.string().optional(),
  expiresInSeconds: z.number().optional(),
  message: z.string().optional(),
  autoCompleted: z.boolean().optional(),
  tokens: AuthTokensSchema.nullable().optional(),
});

export const QrGenerateResponseSchema = z.object({
  qrToken: z.string(),
  qrCodeBase64: z.string().optional().default(""),
  expiresAt: z.string().optional(),
  status: z.string().optional(),
});

export type QrGenerateResponse = z.infer<typeof QrGenerateResponseSchema>;

export const QrStatusResponseSchema = z.object({
  status: z.enum(["pending", "scanned", "approved", "expired"]).catch("pending"),
  accessToken: z.string().nullable().optional(),
  refreshToken: z.string().nullable().optional(),
  expiresIn: z.number().nullable().optional(),
  userId: z.string().nullable().optional(),
});

export type QrStatusResponse = z.infer<typeof QrStatusResponseSchema>;

export const UserProfileSchema = z.object({
  userId: z.string(),
  displayName: z.string().default("IndooChat User"),
  about: z.string().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
  avatarThumbnailUrl: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  preferredLang: z.string().nullable().optional(),
  lastSeenAt: z.string().nullable().optional(),
  isOnline: z.boolean().nullable().optional(),
  lastSeenPrivacy: z.string().optional().default("EVERYONE"),
  onlinePrivacy: z.string().optional().default("EVERYONE"),
  aboutPrivacy: z.string().optional().default("EVERYONE"),
  profilePhotoPrivacy: z.string().optional().default("EVERYONE"),
  readReceiptsEnabled: z.boolean().optional().default(true),
  isProfileComplete: z.boolean().optional().default(false),
  createdAt: z.string().nullable().optional(),
  updatedAt: z.string().nullable().optional(),
});

export type UserProfile = z.infer<typeof UserProfileSchema>;

export const ConversationMemberSchema = z.object({
  userId: z.string(),
  displayName: z.string().default(""),
  avatarThumbnailUrl: z.string().nullable().optional(),
  isActive: z.boolean().default(true),
  joinedAt: z.string().nullable().optional(),
  leftAt: z.string().nullable().optional(),
  unreadCount: z.number().default(0),
  lastReadMessageId: z.string().nullable().optional(),
  isMuted: z.boolean().default(false),
  mutedUntil: z.string().nullable().optional(),
  isArchived: z.boolean().default(false),
  isPinned: z.boolean().default(false),
  pinnedAt: z.string().nullable().optional(),
  customWallpaperUrl: z.string().nullable().optional(),
  disappearingMessagesTtl: z.number().nullable().optional(),
  // The other person of a 1:1 chat deleted their account.
  isDeleted: z.boolean().default(false),
});

export type ConversationMember = z.infer<typeof ConversationMemberSchema>;

export const ConversationDtoSchema = z.object({
  id: z.string(),
  type: z.string().default("DIRECT"),
  name: z.string().nullable().optional(),
  // /conversations sends the group name as "title".
  title: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  iconUrl: z.string().nullable().optional(),
  createdAt: z.string().nullable().optional(),
  lastMessageAt: z.string().nullable().optional(),
  lastMessagePreview: z.string().nullable().optional(),
  lastMessageSenderId: z.string().nullable().optional(),
  participantIds: z.array(z.string()).optional(),
  members: z.array(ConversationMemberSchema).default([]),
  disappearingMessagesTtl: z.number().nullable().optional(),
});

export type ConversationDto = z.infer<typeof ConversationDtoSchema>;

export const ConversationListResponseSchema = z.object({
  conversations: z.array(ConversationDtoSchema).default([]),
  nextCursor: z.string().nullable().optional(),
  hasMore: z.boolean().default(false),
});

export const RawMessageSchema = z.object({
  id: z.string().optional(),
  messageId: z.string().optional(),
  conversationId: z.string().optional(),
  conversation_id: z.string().optional(),
  senderId: z.string().optional(),
  sender_id: z.string().optional(),
  ciphertext: z.string().default(""),
  messageType: z.number().optional(),
  message_type: z.number().optional(),
  mediaKey: z.string().nullable().optional(),
  media_key: z.string().nullable().optional(),
  mediaId: z.string().nullable().optional(),
  media_id: z.string().nullable().optional(),
  clientMessageId: z.string().optional(),
  client_message_id: z.string().optional(),
  replyToMessageId: z.string().nullable().optional(),
  reply_to_message_id: z.string().nullable().optional(),
  status: z.number().optional().default(0),
  bucket: z.number().optional().default(0),
  createdAt: z.union([z.number(), z.string()]).optional(),
  created_at: z.union([z.number(), z.string()]).optional(),
  disappearing_at: z.number().nullable().optional(),
  editedAt: z.string().nullable().optional(),
  isDeleted: z.boolean().optional(),
  senderLang: z.string().nullable().optional(),
});

export type RawMessage = z.infer<typeof RawMessageSchema>;

export const TranslationResponseSchema = z.object({
  originalText: z.string(),
  translatedText: z.string(),
  fromLang: z.string(),
  toLang: z.string(),
  provider: z.string(),
  requestId: z.string().nullable().optional(),
});

export type TranslationResponse = z.infer<typeof TranslationResponseSchema>;

export const LanguageOptionSchema = z.object({
  code: z.string(),
  name: z.string(),
  nativeName: z.string().optional(),
});

export type LanguageOption = z.infer<typeof LanguageOptionSchema>;

export const MediaUploadUrlResponseSchema = z.object({
  uploadUrl: z.string(),
  mediaId: z.string().optional(),
  key: z.string().optional(),
  r2Key: z.string().optional(),
  publicUrl: z.string().optional(),
  expiresInSeconds: z.number().optional(),
});

export const MediaDirectUploadResponseSchema = z.object({
  mediaId: z.string().optional(),
  id: z.string().optional(),
  key: z.string().optional(),
  r2Key: z.string().optional(),
  url: z.string().optional(),
  downloadUrl: z.string().optional(),
  mimeType: z.string().optional(),
});

export const GroupSchema = z.object({
  id: z.string(),
  conversationId: z.string().nullable().optional(),
  name: z.string(),
  description: z.string().nullable().optional(),
  iconUrl: z.string().nullable().optional(),
  avatarThumbnailUrl: z.string().nullable().optional(),
  ownerId: z.string().optional(),
  onlyAdminsCanSend: z.boolean().optional(),
  onlyAdminsCanEditInfo: z.boolean().optional(),
  disappearingMessagesTtl: z.number().nullable().optional(),
  createdAt: z.string().optional(),
  inviteLinkToken: z.string().nullable().optional(),
  inviteLinkEnabled: z.boolean().optional(),
  memberCount: z.number().optional(),
});

export type Group = z.infer<typeof GroupSchema>;

export const ChannelSchema = z.object({
  channelId: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  iconUrl: z.string().nullable().optional(),
  followerCount: z.number().default(0),
  isFollowing: z.boolean().optional(),
  isAdmin: z.boolean().optional(),
});

export type Channel = z.infer<typeof ChannelSchema>;

export const ChannelUpdateSchema = z.object({
  id: z.string(),
  text: z.string().nullable().optional(),
  mediaUrl: z.string().nullable().optional(),
  mediaType: z.string().nullable().optional(),
  postedAt: z.string(),
  viewCount: z.number().default(0),
});

export type ChannelUpdate = z.infer<typeof ChannelUpdateSchema>;

export const LinkedDeviceSchema = z.object({
  deviceId: z.string(),
  deviceName: z.string().default("Web Browser"),
  platform: z.string().default("web"),
  lastActive: z.string().nullable().optional(),
  isCurrentDevice: z.boolean().optional().default(false),
  linkedAt: z.string().nullable().optional(),
  ipAddress: z.string().nullable().optional(),
});

export type LinkedDevice = z.infer<typeof LinkedDeviceSchema>;

export const PrivacySettingsSchema = z
  .object({
    lastSeenVisibility: z.string().optional().default("everyone"),
    onlineStatusVisibility: z.string().optional().default("everyone"),
    profilePhotoVisibility: z.string().optional().default("everyone"),
    aboutVisibility: z.string().optional().default("everyone"),
    readReceiptsEnabled: z.boolean().optional().default(true),
    groupAddPolicy: z.string().optional().default("everyone"),
    statusVisibility: z.string().optional().default("contacts"),
    lastSeenExceptUserIds: z.array(z.string()).optional(),
    profilePhotoExceptUserIds: z.array(z.string()).optional(),
    aboutExceptUserIds: z.array(z.string()).optional(),
    statusExceptUserIds: z.array(z.string()).optional(),
    statusSelectedUserIds: z.array(z.string()).optional(),
  })
  .passthrough();

export type PrivacySettings = z.infer<typeof PrivacySettingsSchema>;

export const CallInitiateResponseSchema = z.object({
  callId: z.string(),
  authToken: z.string().optional().default(""),
  dyteMeetingId: z.string().optional().default(""),
});

export const CallHistoryItemSchema = z.object({
  id: z.string().optional(),
  callId: z.string().optional(),
  callerId: z.string().optional(),
  calleeId: z.string().nullable().optional(),
  otherUserId: z.string().optional(),
  otherUserName: z.string().optional(),
  otherUserAvatarUrl: z.string().nullable().optional(),
  direction: z.string().optional(),
  callType: z.string().default("VOICE"),
  status: z.string().default("ENDED"),
  startedAt: z.string().nullable().optional(),
  endedAt: z.string().nullable().optional(),
  durationSecs: z.number().nullable().optional(),
  durationSeconds: z.number().nullable().optional(),
});

export type CallHistoryItem = z.infer<typeof CallHistoryItemSchema>;

export const BackupInitiateResponseSchema = z.object({
  backupId: z.string(),
  estimatedMessages: z.number().optional().default(0),
});

export const BackupStatusResponseSchema = z.object({
  backupId: z.string(),
  status: z.string(),
  processedMessages: z.number().default(0),
  totalMessages: z.number().default(0),
  progressPercent: z.number().default(0),
});

export type BackupStatusResponse = z.infer<typeof BackupStatusResponseSchema>;

export const StatusDtoSchema = z.object({
  id: z.string(),
  userId: z.string(),
  mediaUrl: z.string().nullable().optional(),
  mediaType: z.string().nullable().optional(),
  textContent: z.string().nullable().optional(),
  backgroundColor: z.string().nullable().optional(),
  expiresAt: z.string(),
  viewCount: z.number().default(0),
  privacy: z.enum(["CONTACTS", "SELECTED", "EXCEPT"]).catch("CONTACTS"),
  selectedViewerIds: z.array(z.string()).default([]),
  exceptViewerIds: z.array(z.string()).default([]),
  createdAt: z.string(),
});

export type StatusDto = z.infer<typeof StatusDtoSchema>;

export const StatusFeedUserSchema = z.object({
  userId: z.string(),
  displayName: z.string().default("Contact"),
  avatarThumbnailUrl: z.string().nullable().optional(),
  statuses: z.array(StatusDtoSchema).default([]),
});

export type StatusFeedUser = z.infer<typeof StatusFeedUserSchema>;

export const StatusFeedResponseSchema = z.object({
  users: z.array(StatusFeedUserSchema).default([]),
});

export const StatusViewerSchema = z.object({
  userId: z.string(),
  displayName: z.string().default("User"),
  avatarThumbnailUrl: z.string().nullable().optional(),
  viewedAt: z.string(),
});

export const StatusViewersResponseSchema = z.object({
  viewerCount: z.number().default(0),
  viewers: z.array(StatusViewerSchema).default([]),
  readReceiptsEnabled: z.boolean().optional().default(true),
});

export type StatusViewersResponse = z.infer<typeof StatusViewersResponseSchema>;

export const NotificationPreferencesSchema = z.object({
  globalEnabled: z.boolean().default(true),
  messagePreview: z.boolean().default(true),
  sound: z.boolean().default(true),
  vibration: z.boolean().default(true),
});

export type NotificationPreferences = z.infer<typeof NotificationPreferencesSchema>;

export const PollOptionResultSchema = z.object({
  id: z.string(),
  text: z.string(),
  voteCount: z.number().default(0),
  percentage: z.number().default(0),
  voters: z
    .array(
      z.object({
        userId: z.string(),
        displayName: z.string().nullable().optional(),
        avatarUrl: z.string().nullable().optional(),
      })
    )
    .nullable()
    .optional(),
});

export const PollResultsSchema = z.object({
  question: z.string().default(""),
  totalVotes: z.number().default(0),
  options: z.array(PollOptionResultSchema).default([]),
  myVote: z.array(z.string()).default([]),
  isClosed: z.boolean().default(false),
});

export type PollResults = z.infer<typeof PollResultsSchema>;

export const GroupMemberSchema = z.object({
  userId: z.string(),
  displayName: z.string().optional(),
  avatarUrl: z.string().nullable().optional(),
  avatarThumbnailUrl: z.string().nullable().optional(),
  role: z.string().default("MEMBER"),
  joinedAt: z.string().nullable().optional(),
});

export type GroupMember = z.infer<typeof GroupMemberSchema>;

export const BlockedUserSchema = z.object({
  userId: z.string(),
  displayName: z.string().optional(),
  phone: z.string().nullable().optional(),
  avatarThumbnailUrl: z.string().nullable().optional(),
  blockedAt: z.string().nullable().optional(),
});

export type BlockedUser = z.infer<typeof BlockedUserSchema>;

