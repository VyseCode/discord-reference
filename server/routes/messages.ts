import { Types } from "mongoose";
import mongoose from "mongoose";
import { Guild, Message, Notification, Reaction, Relationship, User } from "../../models";
import { publicUser } from "../auth";
import { connectDB } from "../db";
import { fail, json, readJson, requireUser } from "../http";
import { publishRealtime } from "../realtime-publish";
import { blockedAuthors, viewersBlockingAuthor } from "../blocked-users";
import { requireChannelAccess } from "./guilds";
import { isGuildTimedOut } from "./moderation";

const validId = (id: string) => /^[a-f\d]{24}$/i.test(id);

function checkId(id: string) {
  if (!validId(id)) fail("Invalid ID", 400);
}

function messageContent(value: unknown): string {
  if (typeof value !== "string") fail("Content must be a string");
  if (value.length > 4000) fail("Message exceeds 4000 characters");
  return value;
}

// Hydrate in batches so a page costs a fixed number of database queries.
async function hydrate(documents: any[], viewerId: string, hiddenAuthors: string[] = []) {
  if (!documents.length) return [];
  const ids = documents.map(m => new Types.ObjectId(String(m._id)));
  const replies: any[] = await Message.find({
    _id: { $in: documents.filter(m => m.replyToId).map(m => m.replyToId) },
    ...(hiddenAuthors.length ? { authorId: { $nin: hiddenAuthors } } : {}),
  }).select("content authorId channelId").lean() as any[];
  const authorIds = [...new Set([...documents, ...replies].map(m => String(m.authorId)))];
  const [authors, reactions] = await Promise.all([
    User.find({ _id: { $in: authorIds } }).select("username displayName avatar banner status bio createdAt settings.rewards.equippedBadge settings.rewards.equippedBanner").lean(),
    Reaction.aggregate([
      { $match: { messageId: { $in: ids } } },
      { $group: {
        _id: { messageId: "$messageId", emoji: "$emoji" },
        count: { $sum: 1 },
        reacted: { $max: { $cond: [{ $eq: ["$userId", new Types.ObjectId(viewerId)] }, 1, 0] } },
      } },
    ]),
  ]);
  const authorMap = new Map(authors.map((a: any) => [String(a._id), publicUser(a)]));
  const replyMap = new Map(replies.map((m: any) => [String(m._id), {
    _id: String(m._id), id: String(m._id), content: m.content,
    authorId: String(m.authorId), author: authorMap.get(String(m.authorId)) || null,
  }]));
  const reactionMap = new Map<string, any[]>();
  for (const r of reactions) {
    const key = String(r._id.messageId);
    const list = reactionMap.get(key) || [];
    list.push({ emoji: r._id.emoji, count: r.count, me: Boolean(r.reacted) });
    reactionMap.set(key, list);
  }
  return documents.map(m => ({
    ...m,
    id: String(m._id),
    channelId: String(m.channelId),
    authorId: String(m.authorId),
    author: authorMap.get(String(m.authorId)) || null,
    attachments: (m.attachments || []).map((a: any) => ({ ...a, type: a.contentType })),
    replyToId: m.replyToId ? String(m.replyToId) : null,
    replyTo: m.replyToId ? replyMap.get(String(m.replyToId)) || null : null,
    reactions: reactionMap.get(String(m._id)) || [],
  }));
}

async function hydrateOne(doc: any, viewerId: string) {
  const raw = typeof doc.toObject === "function" ? doc.toObject() : doc;
  return (await hydrate([raw], viewerId))[0];
}

async function authorizedAttachments(input: unknown, channelId: string, userId: string) {
  if (input == null) return [];
  if (!Array.isArray(input) || input.length > 10) fail("At most 10 attachments are allowed");
  const ids = [...new Set(input.map(item => {
    if (typeof item === "string") return item;
    if (item && typeof item === "object") {
      if (item.id || item._id) return String(item.id || item._id);
      const url = typeof item.url === "string" ? item.url : "";
      return url.startsWith("/api/uploads/") ? url.slice("/api/uploads/".length) : "";
    }
    return "";
  }))];
  if (!ids.length) return [];
  if (ids.some(id => !validId(id))) fail("Invalid attachment ID");
  const files = await mongoose.connection.db!.collection("uploads.files").find({
    _id: { $in: ids.map(id => new Types.ObjectId(id)) },
    "metadata.ownerId": userId,
    "metadata.channelId": channelId,
    "metadata.kind": "attachment",
  }).toArray();
  if (files.length !== ids.length) fail("Attachment is unavailable", 403);
  const byId = new Map(files.map(f => [String(f._id), f]));
  return ids.map(id => {
    const file = byId.get(id)!;
    return {
      url: `/api/uploads/${id}`,
      name: file.filename,
      contentType: file.contentType || file.metadata?.contentType || "application/octet-stream",
      size: file.length,
    };
  });
}

async function notifyRecipients(channel: any, message: any, senderId: string) {
  // Only notify users who can see the channel. Never notify the sender.
  const recipients = new Map<string, string>();
  if (channel.type === "dm" || channel.type === "group") {
    for (const id of channel.recipientIds || []) {
      if (String(id) !== senderId) recipients.set(String(id), "dm");
    }
  }
  const names = [...new Set((message.content.match(/@[a-zA-Z0-9_.]{2,32}/g) || [])
    .map((s: string) => s.slice(1).toLowerCase()))].slice(0, 20);
  if (names.length && channel.guildId) {
    const guild = await Guild.findById(channel.guildId).select("memberIds").lean() as any;
    if (guild?.memberIds?.length) {
      const users = await User.find({ username: { $in: names } })
        .select("_id").collation({ locale: "en", strength: 2 }).lean();
      await Promise.all(users.map(async user => {
        const id = String(user._id);
        if (id === senderId) return;
        try {
          await requireChannelAccess(String(message.channelId), id);
          recipients.set(id, "mention");
        } catch {
          // A mention must never disclose a private channel to a non-member.
        }
      }));
    }
  }
  if (channel.type === "group" && recipients.size) {
    const hidden = await viewersBlockingAuthor(senderId, [...recipients.keys()]);
    for (const id of hidden) recipients.delete(id);
  }
  if (recipients.size) {
    await Notification.insertMany([...recipients].map(([userId, type]) => ({
      userId, channelId: message.channelId, messageId: message._id, type, read: false,
    })), { ordered: false });
  }
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  const listRoute = path.length === 3 && path[0] === "channels" && path[2] === "messages";
  const pinsRoute = path.length === 3 && path[0] === "channels" && path[2] === "pins";
  const messageRoute = path[0] === "messages" && (path.length === 2 ||
    (path.length === 3 && (path[2] === "reactions" || path[2] === "pin")));
  if (!listRoute && !pinsRoute && !messageRoute) return null;
  const method = request.method;
  if (pinsRoute && method !== "GET") return json({ error: "Method not allowed" }, 405);
  if (listRoute && method !== "GET" && method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (messageRoute && path.length === 2 && method !== "PATCH" && method !== "DELETE") return json({ error: "Method not allowed" }, 405);
  if (messageRoute && path.length === 3 && method !== "POST") return json({ error: "Method not allowed" }, 405);

  const user = await requireUser(request);
  const userId = String(user._id);
  await connectDB();

  if (pinsRoute) {
    const channelId = path[1];
    checkId(channelId);
    const channel = await requireChannelAccess(channelId, userId, "read_history");
    const hidden = channel.type === "group" ? await blockedAuthors(userId) : [];
    const rows = await Message.find({ channelId, pinned: true, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) }).sort({ createdAt: -1, _id: -1 }).limit(100).lean();
    return json({ messages: await hydrate(rows, userId, hidden) });
  }

  if (listRoute) {
    const channelId = path[1];
    checkId(channelId);
    const channel = await requireChannelAccess(channelId, userId, method === "POST" ? "send_messages" : "read_history");
    if (method === "GET") {
      const params = new URL(request.url).searchParams;
      const parsedLimit = Number(params.get("limit") || 50);
      const limit = Number.isFinite(parsedLimit) ? Math.max(1, Math.min(100, Math.floor(parsedLimit))) : 50;
      const before = params.get("before");
      if (["before", "after", "around"].filter(key => params.has(key)).length > 1) fail("Use only one message cursor");
      const hidden = channel.type === "group" ? await blockedAuthors(userId) : [];
      const filter: any = { channelId, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) };
      if (params.has("around")) {
        const around = params.get("around") || "";
        checkId(around);
        // A deep link must never reveal the existence of a message in another
        // channel or one hidden from this viewer.
        const anchor: any = await Message.findOne({ ...filter, _id: around }).lean();
        if (!anchor) fail("Message not found", 404);
        const olderFilter = { ...filter, $or: [
          { createdAt: { $lt: anchor.createdAt } },
          { createdAt: anchor.createdAt, _id: { $lt: anchor._id } },
        ] };
        const newerFilter = { ...filter, $or: [
          { createdAt: { $gt: anchor.createdAt } },
          { createdAt: anchor.createdAt, _id: { $gt: anchor._id } },
        ] };
        // Fetch at most limit entries per side. This provides an extra row
        // for the cursor flags and fills the page even near either end.
        const [older, newer] = await Promise.all([
          Message.find(olderFilter).sort({ createdAt: -1, _id: -1 }).limit(limit).lean(),
          Message.find(newerFilter).sort({ createdAt: 1, _id: 1 }).limit(limit).lean(),
        ]);
        let olderCount = Math.min(Math.floor((limit - 1) / 2), older.length);
        let newerCount = Math.min(limit - 1 - Math.floor((limit - 1) / 2), newer.length);
        let spare = limit - 1 - olderCount - newerCount;
        const extraOlder = Math.min(spare, older.length - olderCount);
        olderCount += extraOlder;
        spare -= extraOlder;
        newerCount += Math.min(spare, newer.length - newerCount);
        const rows = [...older.slice(0, olderCount).reverse(), anchor, ...newer.slice(0, newerCount)];
        return json({
          messages: await hydrate(rows, userId, hidden),
          hasMore: older.length > olderCount,
          hasNewer: newer.length > newerCount,
        });
      }
      if (params.has("after")) {
        const after = params.get("after") || "";
        checkId(after);
        const anchor: any = await Message.findOne({ ...filter, _id: after }).select("createdAt").lean();
        if (!anchor) fail("Cursor message not found", 404);
        const rows = await Message.find({ ...filter, $or: [
          { createdAt: { $gt: anchor.createdAt } },
          { createdAt: anchor.createdAt, _id: { $gt: anchor._id } },
        ] }).sort({ createdAt: 1, _id: 1 }).limit(limit + 1).lean();
        return json({
          messages: await hydrate(rows.slice(0, limit), userId, hidden),
          // The cursor itself is visible and precedes this page.
          hasMore: true,
          hasNewer: rows.length > limit,
        });
      }
      if (before) {
        let anchor: any;
        if (validId(before)) {
          anchor = await Message.findOne({ ...filter, _id: before }).select("createdAt").lean();
          if (!anchor) fail("Cursor message not found", 404);
        } else {
          const date = new Date(before);
          if (Number.isNaN(date.getTime())) fail("Invalid cursor");
          filter.createdAt = { $lt: date };
        }
        if (anchor) {
          filter.$or = [
            { createdAt: { $lt: anchor.createdAt } },
            { createdAt: anchor.createdAt, _id: { $lt: anchor._id } },
          ];
        }
      }
      const rows = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit + 1).lean();
      const hasMore = rows.length > limit;
      const messages = await hydrate(rows.slice(0, limit).reverse(), userId, hidden);
      return json({ messages, hasMore });
    }
    if (channel.type === "category") fail("Cannot send messages to a category", 400);
    if (channel.type === "dm" && await Relationship.exists({
      type: "blocked",
      $or: [
        { userId, recipientId: { $in: channel.recipientIds || [] } },
        { recipientId: userId, userId: { $in: channel.recipientIds || [] } },
      ],
    })) fail("Cannot send messages to this user", 403);
    if (channel.guildId && await isGuildTimedOut(String(channel.guildId), userId)) fail("You are timed out", 403);
    const body = await readJson(request);
    const content = messageContent(body.content ?? "");
    const attachments = await authorizedAttachments(body.attachments, channelId, userId);
    if (!content.trim() && !attachments.length) fail("Message cannot be empty");
    const replyToId = body.replyToId || body.replyTo || null;
    if (replyToId) {
      if (typeof replyToId !== "string" || !validId(replyToId)) fail("Invalid reply");
      const hidden = channel.type === "group" ? await blockedAuthors(userId) : [];
      if (!await Message.exists({ _id: replyToId, channelId, ...(hidden.length ? { authorId: { $nin: hidden } } : {}) })) fail("Reply target not found", 404);
    }
    const doc = await Message.create({ channelId, authorId: userId, content, attachments, replyToId });
    const message = await hydrateOne(doc, userId);
    await Promise.allSettled([
      publishRealtime(channelId, "message:new", message),
      notifyRecipients(channel, doc, userId),
    ]);
    return json({ message }, 201);
  }

  const id = path[1];
  checkId(id);
  const doc: any = await Message.findById(id);
  if (!doc) fail("Message not found", 404);
  const channelId = String(doc.channelId);
  const channel = await requireChannelAccess(channelId, userId);
  if (channel.type === "group" && (await blockedAuthors(userId)).includes(String(doc.authorId))) fail("Message not found", 404);

  if (path.length === 3 && path[2] === "reactions") {
    await requireChannelAccess(channelId, userId, "add_reactions");
    if (channel.guildId && await isGuildTimedOut(String(channel.guildId), userId)) fail("You are timed out", 403);
    const body = await readJson(request);
    const emoji = body.emoji;
    if (typeof emoji !== "string" || !emoji.trim() || emoji.length > 64) fail("Invalid emoji");
    const key = { messageId: id, userId, emoji };
    const removed = await Reaction.findOneAndDelete(key);
    if (!removed) {
      try { await Reaction.create(key); }
      catch (error: any) { if (error?.code !== 11000) throw error; }
    }
    const message = await hydrateOne(doc, userId);
    await publishRealtime(channelId, "message:reaction", {
      ...message, reactionActorId: userId, reactionEmoji: emoji, reactionAdded: !removed,
    });
    return json({ message });
  }
  if (path.length === 3 && path[2] === "pin") {
    if (channel.guildId) await requireChannelAccess(channelId, userId, "manage_messages");
    doc.pinned = !doc.pinned;
    await doc.save();
    const message = await hydrateOne(doc, userId);
    await publishRealtime(channelId, "message:update", message);
    return json({ message });
  }
  if (method === "DELETE") {
    if (String(doc.authorId) !== userId) {
      if (!channel.guildId) fail("Only the author can delete this message", 403);
      await requireChannelAccess(channelId, userId, "manage_messages");
    }
    await Promise.all([
      Message.deleteOne({ _id: id }),
      Reaction.deleteMany({ messageId: id }),
      Notification.deleteMany({ messageId: id }),
    ]);
    await publishRealtime(channelId, "message:delete", { messageId: id, channelId });
    return json({ ok: true });
  }
  if (String(doc.authorId) !== userId) fail("Only the author can edit this message", 403);
  await requireChannelAccess(channelId, userId, "send_messages");
  const body = await readJson(request);
  const content = messageContent(body.content);
  if (!content.trim() && !doc.attachments?.length) fail("Message cannot be empty");
  doc.content = content;
  doc.editedAt = new Date();
  await doc.save();
  const message = await hydrateOne(doc, userId);
  await publishRealtime(channelId, "message:update", message);
  return json({ message });
}
