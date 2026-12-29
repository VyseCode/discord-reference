import { Types } from "mongoose";
import { Message, User } from "../../models";
import { publicUser } from "../auth";
import { fail, json, readJson, requireUser } from "../http";
import { publishRealtime } from "../realtime-publish";
import { requireChannelAccess } from "./guilds";
import { isGuildTimedOut } from "./moderation";

const validId = (id: string) => /^[a-f\d]{24}$/i.test(id);
function checkId(id: string) { if (!validId(id)) fail("Invalid ID"); }
function pageSize(url: URL) {
  const n = Number(url.searchParams.get("limit") || 30);
  return Number.isFinite(n) ? Math.max(1, Math.min(100, Math.floor(n))) : 30;
}
function splitTopic(content: string) {
  const newline = content.indexOf("\n");
  return newline < 0 ? { title: content, body: "" } : { title: content.slice(0, newline), body: content.slice(newline + 1) };
}
async function hydrate(rows: any[]) {
  const ids = [...new Set(rows.map(row => String(row.authorId)))];
  const authors: any[] = await User.find({ _id: { $in: ids } }).select("username displayName avatar banner status customStatus bio createdAt settings.rewards.equippedBadge settings.rewards.equippedBanner").lean() as any[];
  const users = new Map(authors.map(author => [String(author._id), publicUser(author)]));
  return rows.map(row => ({
    _id: String(row._id), channelId: String(row.channelId), authorId: String(row.authorId),
    author: users.get(String(row.authorId)) || null, content: row.content,
    createdAt: row.createdAt, editedAt: row.editedAt, pinned: !!row.pinned,
    replyToId: row.replyToId ? String(row.replyToId) : null,
  }));
}
async function topicsWithCounts(rows: any[]) {
  const topics = await hydrate(rows);
  if (!topics.length) return topics;
  const counts = await Message.aggregate([
    { $match: { replyToId: { $in: rows.map(row => row._id) } } },
    { $group: { _id: "$replyToId", count: { $sum: 1 }, lastReplyAt: { $max: "$createdAt" } } },
  ]);
  const countMap = new Map(counts.map((c: any) => [String(c._id), c]));
  return topics.map(topic => ({
    ...topic, ...splitTopic(topic.content),
    replyCount: (countMap.get(topic._id) as any)?.count || 0,
    lastReplyAt: (countMap.get(topic._id) as any)?.lastReplyAt || null,
  }));
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== "channels" || path[2] !== "forum" || (path.length !== 3 && path.length !== 4)) return null;
  if (request.method !== "GET" && request.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const user = await requireUser(request);
  const userId = String(user._id);
  const channelId = path[1];
  checkId(channelId);
  const channel = await requireChannelAccess(channelId, userId, request.method === "GET" ? "read_history" : "send_messages");
  if (channel.type !== "forum") fail("This is not a forum channel", 400);
  if (request.method === "POST" && channel.guildId && await isGuildTimedOut(String(channel.guildId), userId)) fail("You are timed out", 403);
  const topicId = path[3];
  if (topicId) checkId(topicId);
  let topic: any;
  if (topicId) {
    topic = await Message.findOne({ _id: topicId, channelId, replyToId: null }).lean();
    if (!topic) fail("Forum post not found", 404);
  }
  if (request.method === "GET") {
    const url = new URL(request.url);
    const limit = pageSize(url);
    const cursor = url.searchParams.get("cursor");
    if (cursor) checkId(cursor);
    const filter: any = topicId ? { channelId, replyToId: topicId } : { channelId, replyToId: null };
    if (cursor) filter._id = topicId ? { $gt: new Types.ObjectId(cursor) } : { $lt: new Types.ObjectId(cursor) };
    const rows = await Message.find(filter).sort({ _id: topicId ? 1 : -1 }).limit(limit + 1).lean() as any[];
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const nextCursor = hasMore ? String(page[page.length - 1]._id) : null;
    if (topicId) {
      const [post] = await topicsWithCounts([topic]);
      return json({ topic: post, replies: await hydrate(page), nextCursor });
    }
    return json({ topics: await topicsWithCounts(page), nextCursor });
  }
  const body = await readJson(request);
  if (topicId) {
    if (typeof body.body !== "string" || !body.body.trim() || body.body.length > 4000) fail("Reply must contain 1–4000 characters");
    const doc: any = await Message.create({ channelId, authorId: userId, content: body.body.trim(), replyToId: topicId });
    const [reply] = await hydrate([doc.toObject()]);
    await publishRealtime(channelId, "message:new", reply);
    return json({ reply }, 201);
  }
  if (typeof body.title !== "string" || !body.title.trim() || body.title.length > 100 || /[\r\n]/.test(body.title)) fail("Title must contain 1–100 characters");
  if (typeof body.body !== "string" || !body.body.trim() || body.body.length > 3899) fail("Post must contain 1–3899 characters");
  const doc: any = await Message.create({
    channelId, authorId: userId, content: body.title.trim() + "\n" + body.body.trim(), replyToId: null,
  });
  const [post] = await topicsWithCounts([doc.toObject()]);
  await publishRealtime(channelId, "message:new", post);
  return json({ topic: post }, 201);
}
