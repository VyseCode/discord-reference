import { Types } from "mongoose";
import { Message, Notification, ReadState, User } from "../../models";
import { connectDB } from "../db";
import { fail, json, readJson, requireUser } from "../http";
import { requireChannelAccess } from "./guilds";

const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-f\d]{24}$/i.test(id);

const defaultPreferences = {
  level: "mentions",
  desktop: false,
  sound: true,
  mobilePush: true,
};

function preferences(settings: any) {
  return { ...defaultPreferences, ...(settings?.notificationPreferences || {}) };
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  const method = request.method;
  const channelRead = path.length === 3 && path[0] === "channels" && path[2] === "read";
  const states = path.length === 1 && path[0] === "read-states";
  const notifications = path[0] === "notifications" && path.length <= 2;
  const prefs = path.length === 1 && path[0] === "notification-preferences";
  if (!channelRead && !states && !notifications && !prefs) return null;

  await connectDB();
  const user = await requireUser(request);
  const userId = String(user._id);

  if (channelRead) {
    const channelId = path[1];
    if (!validId(channelId)) fail("Invalid channel ID");
    await requireChannelAccess(channelId, userId);
    if (method === "GET") {
      const state = await ReadState.findOne({ userId, channelId }).lean();
      return json({ state });
    }
    if (method !== "POST" && method !== "PATCH") return json({ error: "Method not allowed" }, 405);
    const raw = await request.text();
    const body = raw.trim() ? await readJson(new Request(request.url, { method: 'POST', body: raw })) : {};
    const requestedId = body.lastReadMessageId;
    if (requestedId != null && !validId(requestedId)) fail("Invalid message ID");
    const message = requestedId
      ? await Message.findOne({ _id: requestedId, channelId }).select("_id createdAt").lean<{ _id: Types.ObjectId; createdAt: Date } | null>()
      : await Message.findOne({ channelId }).sort({ createdAt: -1, _id: -1 }).select("_id createdAt").lean<{ _id: Types.ObjectId; createdAt: Date } | null>();
    if (requestedId && !message) fail("Message not found", 404);
    // ObjectId cursors advance atomically even when acknowledgements arrive out of order.
    const update: Record<string, unknown> = { $set: { mentionCount: 0 } };
    if (message) update.$max = { lastReadMessageId: message._id };
    const state = await ReadState.findOneAndUpdate(
      { userId, channelId },
      update,
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    ).lean<{ lastReadMessageId?: Types.ObjectId } | null>();
    if (state?.lastReadMessageId) {
      await Notification.updateMany(
        { userId, channelId, read: false, messageId: { $lte: state.lastReadMessageId } },
        { $set: { read: true } }
      );
    }
    return json({ state });
  }

  if (states) {
    if (method !== "GET") return json({ error: "Method not allowed" }, 405);
    const readStates = await ReadState.find({ userId }).lean();
    return json({ readStates });
  }

  if (prefs) {
    if (method === "GET") return json({ preferences: preferences(user.settings) });
    if (method !== "PATCH") return json({ error: "Method not allowed" }, 405);
    const body = await readJson(request);
    const updates: Record<string, unknown> = {};
    if (body.level !== undefined) {
      if (!["all", "mentions", "none"].includes(body.level)) fail("Invalid notification level");
      updates["settings.notificationPreferences.level"] = body.level;
    }
    for (const key of ["desktop", "sound", "mobilePush"]) {
      if (body[key] !== undefined) {
        if (typeof body[key] !== "boolean") fail("Invalid notification preference");
        updates["settings.notificationPreferences." + key] = body[key];
      }
    }
    const updated = await User.findByIdAndUpdate(userId, { $set: updates }, { returnDocument: 'after' }).lean<{ settings?: Record<string, unknown> } | null>();
    return json({ preferences: preferences(updated?.settings) });
  }

  if (path.length === 1 && method === "GET") {
    const url = new URL(request.url);
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get("limit")) || 50));
    const before = url.searchParams.get("before");
    if (before && !validId(before)) fail("Invalid cursor");
    const filter: Record<string, any> = { userId };
    if (before) filter._id = { $lt: new Types.ObjectId(before) };
    if (url.searchParams.get("unread") === "true") filter.read = false;
    const items = await Notification.find(filter).sort({ _id: -1 }).limit(limit + 1).lean();
    return json({ notifications: items.slice(0, limit), hasMore: items.length > limit });
  }
  if (path.length === 2 && path[1] === "read-all" && method === "POST") {
    await Notification.updateMany({ userId, read: false }, { $set: { read: true } });
    await ReadState.updateMany({ userId }, { $set: { mentionCount: 0 } });
    return json({ ok: true });
  }
  if (path.length === 2 && (method === "PATCH" || method === "DELETE")) {
    if (!validId(path[1])) fail("Invalid notification ID");
    const result = method === "DELETE"
      ? await Notification.deleteOne({ _id: path[1], userId })
      : await Notification.findOneAndUpdate({ _id: path[1], userId }, { $set: { read: true } }, { returnDocument: 'after' }).lean();
    if (!result || ("deletedCount" in result && !result.deletedCount)) fail("Notification not found", 404);
    return json({ ok: true });
  }
  return json({ error: "Method not allowed" }, 405);
}
