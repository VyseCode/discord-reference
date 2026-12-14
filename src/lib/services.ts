import { randomBytes } from "node:crypto";
import { Types } from "mongoose";
import { connectDB } from "@/lib/db";
import { ApiError } from "@/lib/api";
import {
  Category,
  Channel,
  DM,
  Friend,
  Invite,
  Member,
  Message,
  Role,
  Server,
  User,
  VoiceSession,
} from "@/lib/models";
import {
  ADMIN_ROLE_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  getMemberPermissions,
  hasPermission,
  type Permission,
} from "@/lib/permissions";
import { escapeRegex, oid, serialize, serializeMany } from "@/lib/serialize";
import { serializePoll } from "@/lib/polls";

export function requireObjectId(value: string | null, label = "record"): string {
  if (!value || !Types.ObjectId.isValid(value)) {
    throw new ApiError(`A valid ${label} id is required.`, 400);
  }
  return value;
}

export async function requireMembership(serverId: string, userId: string) {
  const member = await Member.findOne({
    serverId: oid(serverId),
    userId: oid(userId),
  });
  if (!member) throw new ApiError("You are not a member of this server.", 403);
  return member;
}

export async function requirePermission(
  serverId: string,
  userId: string,
  permission: Permission,
) {
  const server = await Server.findById(serverId).lean();
  if (!server) throw new ApiError("Server not found.", 404);
  if (server.ownerId.toString() === userId) return;
  const { permissions } = await getMemberPermissions(serverId, userId);
  if (!hasPermission(permissions, permission)) {
    throw new ApiError(`You need the ${permission} permission to do that.`, 403);
  }
}

export async function canAccessChannel(channelId: string, userId: string): Promise<boolean> {
  const channel = await Channel.findById(channelId).lean();
  if (!channel) return false;
  if (!channel.serverId) {
    const dm = await DM.findOne({
      _id: channelId,
      participantIds: oid(userId),
    }).lean();
    return Boolean(dm);
  }
  const member = await Member.exists({
    serverId: channel.serverId,
    userId: oid(userId),
  });
  return Boolean(member);
}

export async function requireChannelAccess(channelId: string, userId: string) {
  const channel = await Channel.findById(channelId);
  if (!channel) throw new ApiError("Channel not found.", 404);
  if (channel.serverId) {
    await requireMembership(channel.serverId.toString(), userId);
  } else {
    const dm = await DM.findOne({ _id: oid(channelId), participantIds: oid(userId) });
    if (!dm) throw new ApiError("You are not part of this conversation.", 403);
  }
  return channel;
}

function makeSeedKey(kind: string): string {
  return `local-${kind}-${randomBytes(8).toString("hex")}`;
}

function makeInviteCode(): string {
  return randomBytes(4).toString("hex");
}

async function createDefaultRoles(serverId: Types.ObjectId, ownerId: Types.ObjectId) {
  const admin = await Role.create({
    seedKey: makeSeedKey("role-admin"),
    serverId,
    name: "Admin",
    color: "#E67E22",
    permissions: ADMIN_ROLE_PERMISSIONS,
    position: 2,
    hoist: true,
    mentionable: true,
  });
  const everyone = await Role.create({
    seedKey: makeSeedKey("role-everyone"),
    serverId,
    name: "@everyone",
    color: "#99AAB5",
    permissions: DEFAULT_ROLE_PERMISSIONS,
    position: 0,
    hoist: false,
    mentionable: false,
  });
  void ownerId;
  return { admin, everyone };
}

async function createDefaultChannels(serverId: Types.ObjectId) {
  const category = await Category.create({
    seedKey: makeSeedKey("category"),
    serverId,
    name: "Text Channels",
    position: 0,
  });
  const voiceCategory = await Category.create({
    seedKey: makeSeedKey("category-voice"),
    serverId,
    name: "Voice Channels",
    position: 1,
  });
  await Channel.create([
    {
      seedKey: makeSeedKey("channel-general"),
      serverId,
      categoryId: category._id,
      type: "text",
      name: "general",
      topic: "General discussion",
      position: 0,
    },
    {
      seedKey: makeSeedKey("channel-announcements"),
      serverId,
      categoryId: category._id,
      type: "announcement",
      name: "announcements",
      topic: "Server announcements",
      position: 1,
    },
    {
      seedKey: makeSeedKey("channel-lounge"),
      serverId,
      categoryId: voiceCategory._id,
      type: "voice",
      name: "Lounge",
      topic: "",
      position: 0,
    },
  ]);
}

export async function createServerForUser(
  userId: string,
  input: { name: string; description: string; iconColor: string; discoverable: boolean },
) {
  await connectDB();
  const server = await Server.create({
    seedKey: makeSeedKey("server"),
    name: input.name,
    description: input.description,
    iconColor: input.iconColor,
    ownerId: oid(userId),
    discoverable: input.discoverable,
    memberCount: 1,
  });
  const { admin } = await createDefaultRoles(server._id, oid(userId));
  await Member.create({
    seedKey: makeSeedKey("member"),
    serverId: server._id,
    userId: oid(userId),
    nickname: "",
    roleIds: [admin._id],
    joinedAt: new Date(),
  });
  await createDefaultChannels(server._id);
  return server;
}

export async function joinServerByInvite(userId: string, code: string) {
  await connectDB();
  const invite = await Invite.findOne({ code: code.trim().toLowerCase() });
  if (!invite) throw new ApiError("That invite is invalid or has expired.", 404);
  if (invite.expiresAt && invite.expiresAt < new Date()) {
    throw new ApiError("That invite has expired.", 410);
  }
  if (invite.maxUses > 0 && invite.uses >= invite.maxUses) {
    throw new ApiError("That invite has reached its maximum uses.", 410);
  }
  const server = await Server.findById(invite.serverId);
  if (!server) throw new ApiError("Server not found.", 404);

  const existing = await Member.findOne({ serverId: server._id, userId: oid(userId) });
  if (existing) return { server, alreadyMember: true };

  await Member.create({
    seedKey: makeSeedKey("member"),
    serverId: server._id,
    userId: oid(userId),
    nickname: "",
    roleIds: [],
    joinedAt: new Date(),
  });
  invite.uses += 1;
  await invite.save();
  server.memberCount += 1;
  await server.save();
  return { server, alreadyMember: false };
}

export async function leaveServer(serverId: string, userId: string) {
  await connectDB();
  const server = await Server.findById(serverId);
  if (!server) throw new ApiError("Server not found.", 404);
  if (server.ownerId.toString() === userId) {
    throw new ApiError("The server owner cannot leave. Transfer ownership or delete the server.", 400);
  }
  const deleted = await Member.findOneAndDelete({
    serverId: oid(serverId),
    userId: oid(userId),
  });
  if (!deleted) throw new ApiError("You are not a member of this server.", 404);
  server.memberCount = Math.max(0, server.memberCount - 1);
  await server.save();
  return { left: true };
}

export async function deleteServerCascade(serverId: string) {
  const channels = await Channel.find({ serverId: oid(serverId) }).select("_id").lean();
  const channelIds = channels.map((c) => c._id);
  await Promise.all([
    Message.deleteMany({ serverId: oid(serverId) }),
    ...(channelIds.length ? [Message.deleteMany({ channelId: { $in: channelIds } })] : []),
    VoiceSession.deleteMany({ channelId: { $in: channelIds } }),
    Channel.deleteMany({ serverId: oid(serverId) }),
    Category.deleteMany({ serverId: oid(serverId) }),
    Member.deleteMany({ serverId: oid(serverId) }),
    Role.deleteMany({ serverId: oid(serverId) }),
    Invite.deleteMany({ serverId: oid(serverId) }),
    Server.findByIdAndDelete(serverId),
  ]);
}

const THREAD_PARENT_TYPES = ["text", "announcement", "forum"] as const;

/**
 * Create a thread (a Channel with parentThreadId set) under a parent
 * text/announcement/forum channel. The caller must be a server member who
 * can view the parent; posting auto-joins participants (see messages POST).
 */
export async function createThread(
  parentChannelId: string,
  userId: string,
  name: string,
) {
  await connectDB();
  const parent = await Channel.findById(parentChannelId);
  if (!parent) throw new ApiError("Parent channel not found.", 404);
  if (!parent.serverId) {
    throw new ApiError("Threads can only be created in server channels.", 400);
  }
  if (parent.parentThreadId) {
    throw new ApiError("Threads cannot be nested inside other threads.", 400);
  }
  if (!(THREAD_PARENT_TYPES as readonly string[]).includes(parent.type)) {
    throw new ApiError("Threads can only be created in text, announcement, or forum channels.", 400);
  }
  await requireMembership(parent.serverId.toString(), userId);
  const { permissions } = await getMemberPermissions(parent.serverId.toString(), userId);
  if (!hasPermission(permissions, "VIEW_CHANNEL")) {
    throw new ApiError("You do not have permission to view the parent channel.", 403);
  }
  const thread = await Channel.create({
    seedKey: makeSeedKey("thread"),
    serverId: parent.serverId,
    categoryId: parent.categoryId ?? null,
    type: "text",
    name: name.trim(),
    topic: "",
    position: 0,
    nsfw: parent.nsfw,
    slowmodeSeconds: 0,
    parentThreadId: parent._id,
    archivedAt: null,
    createdById: oid(userId),
    participantIds: [oid(userId)],
    lastActivityAt: new Date(),
  });
  return thread;
}

/**
 * Archive/unarchive a thread. Allowed for the thread creator, the server
 * owner, or members with MANAGE_MESSAGES.
 */
export async function setThreadArchived(threadId: string, userId: string, archived: boolean) {
  await connectDB();
  const thread = await Channel.findById(threadId);
  if (!thread) throw new ApiError("Thread not found.", 404);
  if (!thread.parentThreadId) throw new ApiError("That channel is not a thread.", 400);
  if (!thread.serverId) throw new ApiError("Thread not found.", 404);
  await requireMembership(thread.serverId.toString(), userId);
  const server = await Server.findById(thread.serverId).lean();
  const isOwner = server?.ownerId.toString() === userId;
  const isCreator = thread.createdById?.toString() === userId;
  let canModerate = false;
  if (!isOwner && !isCreator) {
    const { permissions } = await getMemberPermissions(thread.serverId.toString(), userId);
    canModerate = hasPermission(permissions, "MANAGE_MESSAGES");
  }
  if (!isOwner && !isCreator && !canModerate) {
    throw new ApiError("Only the thread creator or members with MANAGE_MESSAGES can archive this thread.", 403);
  }
  thread.archivedAt = archived ? new Date() : null;
  await thread.save();
  return thread;
}

export async function getServerBootstrap(serverId: string, userId: string) {
  await connectDB();
  const server = await Server.findById(serverId).lean();
  if (!server) throw new ApiError("Server not found.", 404);
  const member = await Member.findOne({
    serverId: oid(serverId),
    userId: oid(userId),
  }).lean();
  if (!member) throw new ApiError("You are not a member of this server.", 403);

  const [categories, channels, roles, members, invites] = await Promise.all([
    Category.find({ serverId: oid(serverId) }).sort({ position: 1 }).lean(),
    Channel.find({ serverId: oid(serverId) }).sort({ position: 1 }).lean(),
    Role.find({ serverId: oid(serverId) }).sort({ position: -1 }).lean(),
    Member.find({ serverId: oid(serverId) }).lean(),
    Invite.find({ serverId: oid(serverId) }).sort({ createdAt: -1 }).lean(),
  ]);

  // Thread activity: last message time per thread channel, used by the
  // sidebar to show "active … ago" and to sort threads under their parent.
  const threadIds = channels.filter((c) => c.parentThreadId).map((c) => c._id);
  const threadActivity = new Map<string, Date>();
  if (threadIds.length) {
    const latest = await Message.aggregate<{ _id: Types.ObjectId; lastAt: Date }>([
      { $match: { channelId: { $in: threadIds } } },
      { $group: { _id: "$channelId", lastAt: { $max: "$createdAt" } } },
    ]);
    for (const row of latest) threadActivity.set(row._id.toString(), row.lastAt);
  }
  const channelsWithActivity = channels.map((c) => {
    const base = serialize(c as never);
    if (!c.parentThreadId) return base;
    const createdAt = (c as unknown as { createdAt?: Date }).createdAt;
    const activity = threadActivity.get(c._id.toString()) ?? c.lastActivityAt ?? createdAt;
    return {
      ...base,
      lastActivityAt: activity ? new Date(activity).toISOString() : null,
    };
  });

  const userIds = [...new Set(members.map((m) => m.userId.toString()))];
  const users = await User.find({ _id: { $in: userIds } })
    .select("username discriminator displayName avatarColor bio status customStatus lastSeenAt")
    .lean();
  const userById = new Map(users.map((u) => [u._id.toString(), u]));

  const voiceSessions = await VoiceSession.find({
    channelId: { $in: channels.filter((c) => c.type === "voice").map((c) => c._id) },
  }).lean();

  return {
    server: serialize(server as never),
    categories: serializeMany(categories as never),
    channels: channelsWithActivity,
    roles: serializeMany(roles as never),
    members: members.map((m) => ({
      ...serialize(m as never),
      user: userById.get(m.userId.toString())
        ? {
            id: m.userId.toString(),
            username: userById.get(m.userId.toString())!.username,
            discriminator: userById.get(m.userId.toString())!.discriminator,
            displayName: userById.get(m.userId.toString())!.displayName,
            avatarColor: userById.get(m.userId.toString())!.avatarColor,
            bio: userById.get(m.userId.toString())!.bio,
            status: userById.get(m.userId.toString())!.status,
            customStatus: userById.get(m.userId.toString())!.customStatus,
          }
        : null,
    })),
    invites: serializeMany(invites as never),
    voiceSessions: serializeMany(voiceSessions as never),
    myMemberId: member._id.toString(),
    isOwner: server.ownerId.toString() === userId,
  };
}

export async function listUserServers(userId: string) {
  await connectDB();
  const memberships = await Member.find({ userId: oid(userId) }).select("serverId").lean();
  const serverIds = memberships.map((m) => m.serverId);
  const servers = await Server.find({ _id: { $in: serverIds } }).sort({ name: 1 }).lean();
  return serializeMany(servers as never);
}

export async function getChannelMessages(
  channelId: string,
  userId: string,
  opts: { limit?: number; before?: string | null },
) {
  await connectDB();
  const channel = await requireChannelAccess(channelId, userId);
  // Archived threads are read-only: history stays searchable/readable, but
  // the UI hides the composer (enforced again on POST).
  const archived = Boolean(channel.parentThreadId && channel.archivedAt);
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 100);
  const filter: Record<string, unknown> = { channelId: oid(channelId) };
  if (opts.before && Types.ObjectId.isValid(opts.before)) {
    filter._id = { $lt: oid(opts.before) };
  }
  const messages = await Message.find(filter)
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();
  messages.reverse();

  const authorIds = [...new Set(messages.map((m) => m.authorId.toString()))];
  const authors = await User.find({ _id: { $in: authorIds } })
    .select("username discriminator displayName avatarColor status")
    .lean();
  const authorById = new Map(authors.map((a) => [a._id.toString(), a]));

  const replyIds = messages
    .map((m) => m.replyToId?.toString())
    .filter((v): v is string => Boolean(v));
  const replies = replyIds.length
    ? await Message.find({ _id: { $in: replyIds } })
        .select("content authorId channelId")
        .lean()
    : [];
  const replyById = new Map(replies.map((r) => [r._id.toString(), r]));

  return messages.map((m) => {
    const author = authorById.get(m.authorId.toString());
    const reply = m.replyToId ? replyById.get(m.replyToId.toString()) : undefined;
    const replyAuthor = reply ? authorById.get(reply.authorId.toString()) : undefined;
    const serialized = serialize(m as never);
    return {
      ...serialized,
      poll: m.poll ? serializePoll(m.poll, userId) : null,
      threadArchived: archived,
      author: author
        ? {
            id: author._id.toString(),
            username: author.username,
            discriminator: author.discriminator,
            displayName: author.displayName,
            avatarColor: author.avatarColor,
            status: author.status,
          }
        : null,
      replyPreview: reply
        ? {
            id: reply._id.toString(),
            content: reply.content,
            authorName: replyAuthor?.displayName ?? replyAuthor?.username ?? "Unknown",
          }
        : null,
    };
  });
}

export async function searchMessages(userId: string, query: string, limit = 30) {
  await connectDB();
  const term = query.trim().slice(0, 120);
  if (!term) return [];
  const memberships = await Member.find({ userId: oid(userId) }).select("serverId").lean();
  const serverIds = memberships.map((m) => m.serverId);
  const dms = await DM.find({ participantIds: oid(userId) }).select("_id").lean();
  const dmChannelIds = dms.map((d) => d._id);
  const regex = new RegExp(escapeRegex(term), "i");
  const messages = await Message.find({
    content: regex,
    $or: [{ serverId: { $in: serverIds } }, { channelId: { $in: dmChannelIds } }],
  })
    .sort({ createdAt: -1 })
    .limit(Math.min(limit, 50))
    .lean();

  const authorIds = [...new Set(messages.map((m) => m.authorId.toString()))];
  const authors = await User.find({ _id: { $in: authorIds } })
    .select("username displayName avatarColor")
    .lean();
  const authorById = new Map(authors.map((a) => [a._id.toString(), a]));
  const channelIds = [...new Set(messages.map((m) => m.channelId.toString()))];
  const channels = await Channel.find({ _id: { $in: channelIds } })
    .select("name serverId")
    .lean();
  const channelById = new Map(channels.map((c) => [c._id.toString(), c]));

  return messages.map((m) => ({
    ...serialize(m as never),
    author: authorById.get(m.authorId.toString())
      ? {
          id: m.authorId.toString(),
          username: authorById.get(m.authorId.toString())!.username,
          displayName: authorById.get(m.authorId.toString())!.displayName,
          avatarColor: authorById.get(m.authorId.toString())!.avatarColor,
        }
      : null,
    channelName: channelById.get(m.channelId.toString())?.name ?? "unknown",
    channelId: m.channelId.toString(),
    serverId: m.serverId?.toString() ?? null,
  }));
}

export async function getOrCreateDM(userId: string, otherUserId: string) {
  await connectDB();
  if (userId === otherUserId) throw new ApiError("You cannot DM yourself.", 400);
  const other = await User.findById(otherUserId).lean();
  if (!other) throw new ApiError("User not found.", 404);

  const existing = await DM.findOne({
    participantIds: { $all: [oid(userId), oid(otherUserId)] },
    $expr: { $eq: [{ $size: "$participantIds" }, 2] },
  });
  if (existing) return existing;

  const dm = await DM.create({
    seedKey: makeSeedKey("dm"),
    participantIds: [oid(userId), oid(otherUserId)],
    lastMessageAt: null,
  });
  // DM messages live in a pseudo-channel whose _id mirrors the DM id so
  // Message.channelId can reference it directly.
  await Channel.findOneAndUpdate(
    { _id: dm._id },
    {
      $setOnInsert: {
        _id: dm._id,
        seedKey: `dm-channel-${dm._id.toString()}`,
        serverId: null,
        categoryId: null,
        type: "text",
        name: "Direct Message",
        topic: "",
        position: 0,
        nsfw: false,
        slowmodeSeconds: 0,
        parentThreadId: null,
      },
    },
    { upsert: true },
  );
  return dm;
}

export async function listUserDMs(userId: string) {
  await connectDB();
  const dms = await DM.find({ participantIds: oid(userId) })
    .sort({ lastMessageAt: -1, updatedAt: -1 })
    .lean();
  const otherIds = dms.flatMap((d) =>
    d.participantIds.map((p) => p.toString()).filter((id) => id !== userId),
  );
  const users = otherIds.length
    ? await User.find({ _id: { $in: otherIds } })
        .select("username discriminator displayName avatarColor status customStatus")
        .lean()
    : [];
  const userById = new Map(users.map((u) => [u._id.toString(), u]));
  return dms.map((d) => {
    const otherId = d.participantIds.map((p) => p.toString()).find((id) => id !== userId);
    const other = otherId ? userById.get(otherId) : undefined;
    return {
      ...serialize(d as never),
      otherUser: other
        ? {
            id: other._id.toString(),
            username: other.username,
            discriminator: other.discriminator,
            displayName: other.displayName,
            avatarColor: other.avatarColor,
            status: other.status,
            customStatus: other.customStatus,
          }
        : null,
    };
  });
}

export async function listFriends(userId: string) {
  await connectDB();
  const rows = await Friend.find({
    $or: [{ userId: oid(userId) }, { friendId: oid(userId) }],
  }).lean();
  const otherIds = rows.map((r) =>
    r.userId.toString() === userId ? r.friendId.toString() : r.userId.toString(),
  );
  const users = otherIds.length
    ? await User.find({ _id: { $in: otherIds } })
        .select("username discriminator displayName avatarColor bio status customStatus")
        .lean()
    : [];
  const userById = new Map(users.map((u) => [u._id.toString(), u]));
  return rows.map((r) => {
    const otherId = r.userId.toString() === userId ? r.friendId.toString() : r.userId.toString();
    const other = userById.get(otherId);
    return {
      ...serialize(r as never),
      otherUser: other
        ? {
            id: other._id.toString(),
            username: other.username,
            discriminator: other.discriminator,
            displayName: other.displayName,
            avatarColor: other.avatarColor,
            bio: other.bio,
            status: other.status,
            customStatus: other.customStatus,
          }
        : null,
      direction: r.requestedBy.toString() === userId ? "outgoing" : "incoming",
    };
  });
}

export { makeInviteCode, makeSeedKey };
