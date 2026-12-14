import { model, models, Schema, Types, type Model } from "mongoose";

export type PresenceStatus = "online" | "idle" | "dnd" | "invisible";

export type UserRecord = {
  seedKey: string;
  username: string;
  discriminator: string;
  displayName: string;
  email: string;
  password: string;
  avatarColor: string;
  bio: string;
  status: PresenceStatus;
  customStatus: string;
  lastSeenAt: Date | null;
};

export type ServerRecord = {
  seedKey: string;
  name: string;
  description: string;
  iconColor: string;
  ownerId: Types.ObjectId;
  discoverable: boolean;
  memberCount: number;
};

export type RoleRecord = {
  seedKey: string;
  serverId: Types.ObjectId;
  name: string;
  color: string;
  permissions: string[];
  position: number;
  hoist: boolean;
  mentionable: boolean;
};

export type MemberRecord = {
  seedKey: string;
  serverId: Types.ObjectId;
  userId: Types.ObjectId;
  nickname: string;
  roleIds: Types.ObjectId[];
  joinedAt: Date;
};

export type ChannelRecord = {
  seedKey: string;
  serverId: Types.ObjectId | null;
  categoryId: Types.ObjectId | null;
  type: "text" | "voice" | "announcement" | "forum";
  name: string;
  topic: string;
  position: number;
  nsfw: boolean;
  slowmodeSeconds: number;
  parentThreadId: Types.ObjectId | null;
  // Thread-only fields (null/empty for regular channels). A thread is a
  // Channel with parentThreadId set; these track its lifecycle.
  archivedAt: Date | null;
  createdById: Types.ObjectId | null;
  participantIds: Types.ObjectId[];
  lastActivityAt: Date | null;
};

export type CategoryRecord = {
  seedKey: string;
  serverId: Types.ObjectId;
  name: string;
  position: number;
};

export type PollOptionRecord = {
  label: string;
  userIds: Types.ObjectId[];
};

export type PollRecord = {
  options: PollOptionRecord[];
  allowMultiple: boolean;
  endsAt: Date;
  endedAt: Date | null;
};

export type MessageRecord = {
  seedKey: string;
  channelId: Types.ObjectId;
  serverId: Types.ObjectId | null;
  authorId: Types.ObjectId;
  content: string;
  replyToId: Types.ObjectId | null;
  threadId: Types.ObjectId | null;
  editedAt: Date | null;
  pinned: boolean;
  reactions: Array<{ emoji: string; userIds: Types.ObjectId[] }>;
  poll: PollRecord | null;
};

export type FriendRecord = {
  seedKey: string;
  userId: Types.ObjectId;
  friendId: Types.ObjectId;
  status: "pending" | "accepted" | "blocked";
  requestedBy: Types.ObjectId;
};

export type DMRecord = {
  seedKey: string;
  participantIds: Types.ObjectId[];
  lastMessageAt: Date | null;
};

export type InviteRecord = {
  seedKey: string;
  serverId: Types.ObjectId;
  code: string;
  createdBy: Types.ObjectId;
  uses: number;
  maxUses: number;
  expiresAt: Date | null;
};

export type VoiceSessionRecord = {
  seedKey: string;
  channelId: Types.ObjectId;
  userId: Types.ObjectId;
  muted: boolean;
  deafened: boolean;
  videoOn: boolean;
  joinedAt: Date;
};

const commonOptions = { timestamps: true, versionKey: false as const };

const UserSchema = new Schema<UserRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    username: { type: String, required: true, trim: true, maxlength: 32 },
    discriminator: { type: String, required: true, maxlength: 4 },
    displayName: { type: String, required: true, trim: true, maxlength: 32 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    avatarColor: { type: String, default: "#5865F2" },
    bio: { type: String, default: "", maxlength: 190 },
    status: {
      type: String,
      enum: ["online", "idle", "dnd", "invisible"],
      default: "online",
    },
    customStatus: { type: String, default: "", maxlength: 128 },
    lastSeenAt: { type: Date, default: null },
  },
  commonOptions,
);
UserSchema.index({ username: 1, discriminator: 1 });

const ServerSchema = new Schema<ServerRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, default: "", maxlength: 300 },
    iconColor: { type: String, default: "#5865F2" },
    ownerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    discoverable: { type: Boolean, default: false },
    memberCount: { type: Number, default: 0, min: 0 },
  },
  commonOptions,
);

const RoleSchema = new Schema<RoleRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    serverId: { type: Schema.Types.ObjectId, ref: "Server", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    color: { type: String, default: "#99AAB5" },
    permissions: { type: [String], default: [] },
    position: { type: Number, default: 0 },
    hoist: { type: Boolean, default: false },
    mentionable: { type: Boolean, default: false },
  },
  commonOptions,
);
RoleSchema.index({ serverId: 1, position: -1 });

const MemberSchema = new Schema<MemberRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    serverId: { type: Schema.Types.ObjectId, ref: "Server", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    nickname: { type: String, default: "", maxlength: 32 },
    roleIds: [{ type: Schema.Types.ObjectId, ref: "Role" }],
    joinedAt: { type: Date, default: Date.now },
  },
  commonOptions,
);
MemberSchema.index({ serverId: 1, userId: 1 }, { unique: true });

const CategorySchema = new Schema<CategoryRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    serverId: { type: Schema.Types.ObjectId, ref: "Server", required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    position: { type: Number, default: 0 },
  },
  commonOptions,
);
CategorySchema.index({ serverId: 1, position: 1 });

const ChannelSchema = new Schema<ChannelRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    serverId: { type: Schema.Types.ObjectId, ref: "Server", default: null, index: true },
    categoryId: { type: Schema.Types.ObjectId, ref: "Category", default: null, index: true },
    type: {
      type: String,
      enum: ["text", "voice", "announcement", "forum"],
      default: "text",
    },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    topic: { type: String, default: "", maxlength: 1024 },
    position: { type: Number, default: 0 },
    nsfw: { type: Boolean, default: false },
    slowmodeSeconds: { type: Number, default: 0, min: 0, max: 21600 },
    parentThreadId: { type: Schema.Types.ObjectId, ref: "Channel", default: null, index: true },
    archivedAt: { type: Date, default: null },
    createdById: { type: Schema.Types.ObjectId, ref: "User", default: null },
    participantIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
    lastActivityAt: { type: Date, default: null },
  },
  commonOptions,
);
ChannelSchema.index({ serverId: 1, position: 1 });
ChannelSchema.index({ parentThreadId: 1, archivedAt: 1, lastActivityAt: -1 });

const reactionSchema = new Schema(
  {
    emoji: { type: String, required: true, maxlength: 16 },
    userIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
  },
  { _id: false },
);

const pollOptionSchema = new Schema(
  {
    label: { type: String, required: true, trim: true, maxlength: 80 },
    userIds: [{ type: Schema.Types.ObjectId, ref: "User" }],
  },
  { _id: false },
);

const pollSchema = new Schema(
  {
    options: { type: [pollOptionSchema], default: [] },
    allowMultiple: { type: Boolean, default: false },
    endsAt: { type: Date, required: true },
    endedAt: { type: Date, default: null },
  },
  { _id: false },
);

const MessageSchema = new Schema<MessageRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    channelId: { type: Schema.Types.ObjectId, ref: "Channel", required: true, index: true },
    serverId: { type: Schema.Types.ObjectId, ref: "Server", default: null, index: true },
    authorId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    content: { type: String, required: true, maxlength: 4000 },
    replyToId: { type: Schema.Types.ObjectId, ref: "Message", default: null },
    threadId: { type: Schema.Types.ObjectId, ref: "Channel", default: null, index: true },
    editedAt: { type: Date, default: null },
    pinned: { type: Boolean, default: false },
    reactions: { type: [reactionSchema], default: [] },
    poll: { type: pollSchema, default: null },
  },
  commonOptions,
);
MessageSchema.index({ channelId: 1, createdAt: -1 });
MessageSchema.index({ channelId: 1, pinned: 1 });

const FriendSchema = new Schema<FriendRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    friendId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    status: { type: String, enum: ["pending", "accepted", "blocked"], default: "pending" },
    requestedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  commonOptions,
);
FriendSchema.index({ userId: 1, friendId: 1 }, { unique: true });

const DMSchema = new Schema<DMRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    participantIds: [{ type: Schema.Types.ObjectId, ref: "User", required: true }],
    lastMessageAt: { type: Date, default: null },
  },
  commonOptions,
);
DMSchema.index({ participantIds: 1 });

const InviteSchema = new Schema<InviteRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    serverId: { type: Schema.Types.ObjectId, ref: "Server", required: true, index: true },
    code: { type: String, required: true, unique: true, index: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    uses: { type: Number, default: 0, min: 0 },
    maxUses: { type: Number, default: 0, min: 0 },
    expiresAt: { type: Date, default: null },
  },
  commonOptions,
);

const VoiceSessionSchema = new Schema<VoiceSessionRecord>(
  {
    seedKey: { type: String, required: true, unique: true, index: true },
    channelId: { type: Schema.Types.ObjectId, ref: "Channel", required: true, index: true },
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    muted: { type: Boolean, default: false },
    deafened: { type: Boolean, default: false },
    videoOn: { type: Boolean, default: false },
    joinedAt: { type: Date, default: Date.now },
  },
  commonOptions,
);
VoiceSessionSchema.index({ channelId: 1, userId: 1 }, { unique: true });

export const User: Model<UserRecord> =
  (models.User as Model<UserRecord>) ?? model<UserRecord>("User", UserSchema);
export const Server: Model<ServerRecord> =
  (models.Server as Model<ServerRecord>) ?? model<ServerRecord>("Server", ServerSchema);
export const Role: Model<RoleRecord> =
  (models.Role as Model<RoleRecord>) ?? model<RoleRecord>("Role", RoleSchema);
export const Member: Model<MemberRecord> =
  (models.Member as Model<MemberRecord>) ?? model<MemberRecord>("Member", MemberSchema);
export const Category: Model<CategoryRecord> =
  (models.Category as Model<CategoryRecord>) ?? model<CategoryRecord>("Category", CategorySchema);
export const Channel: Model<ChannelRecord> =
  (models.Channel as Model<ChannelRecord>) ?? model<ChannelRecord>("Channel", ChannelSchema);
export const Message: Model<MessageRecord> =
  (models.Message as Model<MessageRecord>) ?? model<MessageRecord>("Message", MessageSchema);
export const Friend: Model<FriendRecord> =
  (models.Friend as Model<FriendRecord>) ?? model<FriendRecord>("Friend", FriendSchema);
export const DM: Model<DMRecord> =
  (models.DM as Model<DMRecord>) ?? model<DMRecord>("DM", DMSchema);
export const Invite: Model<InviteRecord> =
  (models.Invite as Model<InviteRecord>) ?? model<InviteRecord>("Invite", InviteSchema);
export const VoiceSession: Model<VoiceSessionRecord> =
  (models.VoiceSession as Model<VoiceSessionRecord>) ??
  model<VoiceSessionRecord>("VoiceSession", VoiceSessionSchema);
