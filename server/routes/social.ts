import { User, Guild, Channel, Relationship } from "../../models";
import { createHash } from "node:crypto";
import { connectDB } from "../db";
import { fail, json, readJson, requireUser } from "../http";
import { publishSocialUpdate } from "../realtime-social";

const publicFields = "username displayName avatar banner status customStatus bio createdAt settings.rewards.equippedBadge settings.rewards.equippedBanner";
const id = (value: any): string => String(value?._id ?? value);
const validId = (value: unknown): value is string => typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function publicUser(u: any) {
  return { _id: id(u), username: u.username, displayName: u.displayName, avatar: u.avatar, banner: u.banner,
    status: u.status === "invisible" ? "offline" : u.status, customStatus: u.customStatus, bio: u.bio, createdAt: u.createdAt,
    rewardBadge: u.settings?.rewards?.equippedBadge, rewardBanner: u.settings?.rewards?.equippedBanner };
}

export async function hydrateChannels(channels: any[]) {
  const ids = [...new Set(channels.flatMap(c => (c.recipientIds ?? []).map(id)))];
  const users: any[] = await User.find({ _id: { $in: ids } }).select(publicFields).lean();
  const byId = new Map(users.map(u => [id(u), publicUser(u)]));
  return channels.map(c => {
    const obj = typeof c.toObject === "function" ? c.toObject() : c;
    const recipientIds = (obj.recipientIds ?? []).map(id);
    return { ...obj, _id: id(obj), guildId: obj.guildId ? id(obj.guildId) : null,
      recipientIds, recipients: recipientIds.map((x: string) => byId.get(x)).filter(Boolean) };
  });
}

export async function loadSocial(userId: string) {
  const [rows, channels]: [any[], any[]] = await Promise.all([
    Relationship.find({ $or: [{ userId }, { recipientId: userId }] }).lean(),
    Channel.find({ type: { $in: ["dm", "group"] }, recipientIds: userId }).sort({ updatedAt: -1 }).lean()
  ]);
  const other = (r: any) => id(r.userId) === userId ? id(r.recipientId) : id(r.userId);
  const users: any[] = await User.find({ _id: { $in: [...new Set(rows.map(other))] } }).select(publicFields).lean();
  const byId = new Map(users.map(u => [id(u), publicUser(u)]));
  const friends: any[] = [], incoming: any[] = [], outgoing: any[] = [], blocked: any[] = [];
  for (const r of rows) {
    const user = byId.get(other(r));
    if (!user) continue;
    const item = { _id: id(r), userId: id(r.userId), recipientId: id(r.recipientId), type: r.type, user };
    if (r.type === "friend") friends.push(item);
    if (r.type === "pending") (id(r.userId) === userId ? outgoing : incoming).push(item);
    if (r.type === "blocked" && id(r.userId) === userId) blocked.push(item);
  }
  return { friends, incoming, outgoing, blocked, dms: await hydrateChannels(channels) };
}

async function ensureUser(targetId: string, self: string) {
  if (!validId(targetId) || targetId.toLowerCase() === self) fail("Invalid user");
  const target = await User.findById(targetId).select(publicFields + " settings.allowFriendRequests settings.allowDirectMessages").lean();
  if (!target) fail("User not found", 404);
  return target;
}
function pair(a: string, b: string) {
  return { $or: [{ userId: a, recipientId: b }, { userId: b, recipientId: a }] };
}
// A stable ID makes simultaneous requests in opposite directions contend on
// MongoDB's built-in unique _id index, including across application replicas.
function requestId(a: string, b: string) {
  return createHash("sha256").update("cordspace:friend:" + [a, b].sort().join(":")).digest("hex").slice(0, 24);
}
async function canMessage(a: string, b: string) {
  const rows: any[] = await Relationship.find(pair(a, b)).lean();
  if (rows.some(r => r.type === "blocked")) return false;
  if (rows.some(r => r.type === "friend")) return true;
  const target: any = await User.findById(b).select("settings.allowDirectMessages").lean();
  if (!target || target.settings?.allowDirectMessages === false) return false;
  return !!(await Guild.exists({ $and: [a, b].map(id => ({ $or: [{ ownerId: id }, { memberIds: id }] })) }));
}
async function blockUser(self: string, target: string) {
  const user = await ensureUser(target, self);
  target = id(user);
  // Write the block first so a concurrent request or accept cannot bypass it.
  try {
    await Relationship.updateOne({ userId: self, recipientId: target }, { $set: { type: "blocked" } }, { upsert: true });
  } catch (error: any) {
    if (error?.code !== 11000) throw error;
    await Relationship.updateOne({ userId: self, recipientId: target }, { $set: { type: "blocked" } });
  }
  await Relationship.deleteMany({ ...pair(self, target), type: { $in: ["pending", "friend"] } });
  await publishSocialUpdate([self, target]);
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== "social") return null;
  await connectDB();
  const me = await requireUser(request);
  const self = id(me);
  const method = request.method;
  if (path.length === 1 && method === "GET") return json(await loadSocial(self));
  if (path[1] === "search" && method === "GET") {
    const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 64);
    if (!q) return json({ users: [] });
    const users: any[] = await User.find({ _id: { $ne: self }, $or: [
      { username: { $regex: escapeRegex(q), $options: "i" } },
      { displayName: { $regex: escapeRegex(q), $options: "i" } }
    ] }).select(publicFields).limit(20).lean();
    return json({ users: users.map(publicUser) });
  }
  if (path.length === 2 && path[1] === "requests" && method === "POST") {
    const body = await readJson(request);
    const username = typeof body.username === "string" ? body.username.trim().slice(0, 64) : "";
    let target: any;
    if (validId(body.userId)) target = await ensureUser(body.userId, self);
    else {
      if (!username) fail("Username required");
      target = await User.findOne({ username: { $regex: "^" + escapeRegex(username) + "$", $options: "i" } }).select(publicFields + " settings.allowFriendRequests").lean();
      if (!target) fail("User not found", 404);
    }
    const targetId = id(target);
    if (targetId === self) fail("Cannot add yourself");
    const rows: any[] = await Relationship.find(pair(self, targetId)).lean();
    if (rows.some(r => r.type === "blocked")) fail("Unable to send friend request", 403);
    if (rows.some(r => r.type === "friend")) fail("Already friends", 409);
    if (rows.some(r => r.type === "pending")) fail("Friend request already exists", 409);
    if (target.settings?.allowFriendRequests === false) fail("This user is not accepting friend requests", 403);
    try {
      const relationship = await Relationship.create({ _id: requestId(self, targetId), userId: self, recipientId: targetId, type: "pending" });
      // A block can have been written after the initial lookup.
      if (await Relationship.exists({ ...pair(self, targetId), type: "blocked" })) {
        await Relationship.deleteOne({ _id: relationship._id, type: "pending" });
        fail("Unable to send friend request", 403);
      }
      await publishSocialUpdate([self, targetId]);
      return json({ relationship }, 201);
    } catch (error: any) {
      if (error?.code === 11000) fail("Friend request already exists", 409);
      throw error;
    }
  }
  if (path.length === 2 && path[1] === "blocks" && method === "POST") {
    const body = await readJson(request);
    await blockUser(self, body.userId);
    return json({ ok: true });
  }
  if (path.length === 3 && path[1] === "relationships" && path[2] && ["PATCH", "DELETE"].includes(method)) {
    if (!validId(path[2])) fail("Invalid relationship");
    const row: any = await Relationship.findById(path[2]).lean();
    if (!row || ![id(row.userId), id(row.recipientId)].includes(self)) fail("Relationship not found", 404);
    const target = id(row.userId) === self ? id(row.recipientId) : id(row.userId);
    if (method === "DELETE") {
      if (row.type !== "friend" && id(row.userId) !== self) fail("Forbidden", 403);
      const deleted = await Relationship.deleteOne({ _id: row._id, type: row.type });
      if (!deleted.deletedCount) fail("Relationship changed", 409);
      await publishSocialUpdate([self, target]);
      return json({ ok: true });
    }
    const { action } = await readJson(request);
    if (action === "accept") {
      if (row.type !== "pending" || id(row.recipientId) !== self) fail("Cannot accept request", 403);
      const blocked = await Relationship.exists({ ...pair(self, target), type: "blocked" });
      if (blocked) fail("Unable to accept request", 403);
      const updated = await Relationship.updateOne({ _id: row._id, type: "pending" }, { $set: { type: "friend" } });
      if (!updated.modifiedCount) fail("Request changed", 409);
      if (await Relationship.exists({ ...pair(self, target), type: "blocked" })) {
        await Relationship.deleteOne({ _id: row._id, type: "friend" });
        fail("Unable to accept request", 403);
      }
    } else if (action === "reject") {
      if (row.type !== "pending" || id(row.recipientId) !== self) fail("Cannot reject request", 403);
      const deleted = await Relationship.deleteOne({ _id: row._id, type: "pending" });
      if (!deleted.deletedCount) fail("Request changed", 409);
    } else if (action === "block") {
      await blockUser(self, target);
    } else if (action === "unblock") {
      if (row.type !== "blocked" || id(row.userId) !== self) fail("Cannot unblock user", 403);
      const deleted = await Relationship.deleteOne({ _id: row._id, type: "blocked" });
      if (!deleted.deletedCount) fail("Relationship changed", 409);
    } else fail("Unknown action");
    if (action !== "block") await publishSocialUpdate([self, target]);
    return json({ ok: true });
  }
  if (path[1] === "dms" && method === "GET") {
    const channels: any[] = await Channel.find({ type: { $in: ["dm", "group"] }, recipientIds: self }).sort({ updatedAt: -1 }).lean();
    return json({ dms: await hydrateChannels(channels) });
  }
  if (path.length === 2 && path[1] === "dms" && method === "POST") {
    const body = await readJson(request);
    if (!Array.isArray(body.userIds) || body.userIds.length > 9) fail("Provide up to 9 recipients");
    if (body.userIds.some((x: unknown) => !validId(x))) fail("Invalid recipient");
    const targets: string[] = [...new Set<string>((body.userIds as string[]).map(x => x.toLowerCase()).filter(x => x !== self))];
    if (!targets.length) fail("Recipient required");
    for (const target of targets) await ensureUser(target, self);
    const members = [self, ...targets];
    const type = members.length === 2 ? "dm" : "group";
    let channel: any = await Channel.findOne({ type, recipientIds: { $all: members, $size: members.length } }).lean();
    // A prior conversation remains open after unfriending. Blocks still
    // prevent reopening a direct conversation.
    if (channel) {
      if (type === "dm" && await Relationship.exists({ ...pair(self, targets[0]), type: "blocked" })) {
        fail("You cannot message this user", 403);
      }
      const [hydrated] = await hydrateChannels([channel]);
      return json({ channel: hydrated });
    }
    for (const target of targets) {
      if (!(await canMessage(self, target))) fail("You cannot message this user", 403);
    }
    if (type === "group" && await Relationship.exists({
      type: "blocked", userId: { $in: members }, recipientId: { $in: members }
    })) fail("You cannot create this group", 403);
    // Concurrent opens of the same conversation should resolve to one channel.
    const channelId = createHash("sha256").update("cordspace:conversation:" + [...members].sort().join(":")).digest("hex").slice(0, 24);
    try {
      channel = await Channel.create({ _id: channelId, type, guildId: null, recipientIds: members,
        name: typeof body.name === "string" ? body.name.trim().slice(0, 80) : "" });
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
      channel = await Channel.findOne({ _id: channelId, type, recipientIds: { $all: members, $size: members.length } }).lean();
      if (!channel) fail("Could not open conversation", 409);
    }
    const [hydrated] = await hydrateChannels([channel]);
    return json({ channel: hydrated }, 201);
  }
  return null;
}
