import { User, Guild, Channel, Relationship } from "../../models";
import { connectDB } from "../db";
import { fail, json, readJson, requireUser } from "../http";

const publicFields = "username displayName avatar status customStatus bio createdAt settings.rewards.equippedBadge settings.rewards.equippedBanner";
const id = (value: any): string => String(value?._id ?? value);
const validId = (value: unknown): value is string => typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function publicUser(u: any) {
  return { _id: id(u), username: u.username, displayName: u.displayName, avatar: u.avatar,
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
  if (!validId(targetId) || targetId === self) fail("Invalid user");
  const target = await User.findById(targetId).select(publicFields).lean();
  if (!target) fail("User not found", 404);
  return target;
}
function pair(a: string, b: string) {
  return { $or: [{ userId: a, recipientId: b }, { userId: b, recipientId: a }] };
}
async function canMessage(a: string, b: string) {
  const rows: any[] = await Relationship.find(pair(a, b)).lean();
  if (rows.some(r => r.type === "blocked")) return false;
  if (rows.some(r => r.type === "friend")) return true;
  return !!(await Guild.exists({ memberIds: { $all: [a, b] } }));
}
async function blockUser(self: string, target: string) {
  await ensureUser(target, self);
  await Relationship.deleteMany({ ...pair(self, target), type: { $in: ["pending", "friend"] } });
  await Relationship.updateOne({ userId: self, recipientId: target }, { $set: { type: "blocked" } }, { upsert: true });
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
  if (path[1] === "requests" && method === "POST") {
    const body = await readJson(request);
    const username = typeof body.username === "string" ? body.username.trim().slice(0, 64) : "";
    let target: any;
    if (validId(body.userId)) target = await ensureUser(body.userId, self);
    else {
      if (!username) fail("Username required");
      target = await User.findOne({ username: { $regex: "^" + escapeRegex(username) + "$", $options: "i" } }).select(publicFields).lean();
      if (!target) fail("User not found", 404);
    }
    const targetId = id(target);
    if (targetId === self) fail("Cannot add yourself");
    const rows: any[] = await Relationship.find(pair(self, targetId)).lean();
    if (rows.some(r => r.type === "blocked")) fail("Unable to send friend request", 403);
    if (rows.some(r => r.type === "friend")) fail("Already friends", 409);
    if (rows.some(r => r.type === "pending")) fail("Friend request already exists", 409);
    try {
      const relationship = await Relationship.create({ userId: self, recipientId: targetId, type: "pending" });
      return json({ relationship }, 201);
    } catch (error: any) {
      if (error?.code === 11000) fail("Friend request already exists", 409);
      throw error;
    }
  }
  if (path[1] === "blocks" && method === "POST") {
    const body = await readJson(request);
    await blockUser(self, body.userId);
    return json({ ok: true });
  }
  if (path[1] === "relationships" && path[2] && ["PATCH", "DELETE"].includes(method)) {
    if (!validId(path[2])) fail("Invalid relationship");
    const row: any = await Relationship.findById(path[2]).lean();
    if (!row || ![id(row.userId), id(row.recipientId)].includes(self)) fail("Relationship not found", 404);
    const target = id(row.userId) === self ? id(row.recipientId) : id(row.userId);
    if (method === "DELETE") {
      if (row.type === "blocked" && id(row.userId) !== self) fail("Forbidden", 403);
      await Relationship.deleteOne({ _id: row._id });
      return json({ ok: true });
    }
    const { action } = await readJson(request);
    if (action === "accept") {
      if (row.type !== "pending" || id(row.recipientId) !== self) fail("Cannot accept request", 403);
      const blocked = await Relationship.exists({ ...pair(self, target), type: "blocked" });
      if (blocked) fail("Unable to accept request", 403);
      await Relationship.updateOne({ _id: row._id, type: "pending" }, { $set: { type: "friend" } });
    } else if (action === "reject") {
      if (row.type !== "pending" || id(row.recipientId) !== self) fail("Cannot reject request", 403);
      await Relationship.deleteOne({ _id: row._id });
    } else if (action === "block") {
      await blockUser(self, target);
    } else if (action === "unblock") {
      if (row.type !== "blocked" || id(row.userId) !== self) fail("Cannot unblock user", 403);
      await Relationship.deleteOne({ _id: row._id });
    } else fail("Unknown action");
    return json({ ok: true });
  }
  if (path[1] === "dms" && method === "GET") {
    const channels: any[] = await Channel.find({ type: { $in: ["dm", "group"] }, recipientIds: self }).sort({ updatedAt: -1 }).lean();
    return json({ dms: await hydrateChannels(channels) });
  }
  if (path[1] === "dms" && method === "POST") {
    const body = await readJson(request);
    if (!Array.isArray(body.userIds) || body.userIds.length > 9) fail("Provide up to 9 recipients");
    const targets: string[] = [...new Set<string>(body.userIds.filter((x: unknown) => x !== self))];
    if (!targets.length) fail("Recipient required");
    for (const target of targets) {
      await ensureUser(target, self);
      if (!(await canMessage(self, target))) fail("You cannot message this user", 403);
    }
    const members = [self, ...targets];
    const type = members.length === 2 ? "dm" : "group";
    let channel: any = await Channel.findOne({ type, recipientIds: { $all: members, $size: members.length } }).lean();
    if (!channel) {
      channel = await Channel.create({ type, guildId: null, recipientIds: members,
        name: typeof body.name === "string" ? body.name.trim().slice(0, 80) : "" });
    }
    const [hydrated] = await hydrateChannels([channel]);
    return json({ channel: hydrated }, 201);
  }
  return null;
}
