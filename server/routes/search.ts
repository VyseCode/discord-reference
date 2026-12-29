import { Types } from "mongoose";
import { Channel, Guild, Message, Role } from "../../models";
import { canAccessChannel, channelCategoryMap, effectiveChannel } from "./guilds";
import { publicUser } from "../auth";
import { blockedAuthors } from "../blocked-users";
import { fail, json, requireUser } from "../http";

/** Search only messages in channels the signed-in user can access. */
export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path.length !== 1 || path[0] !== "search" || request.method !== "GET") return null;
  const user = await requireUser(request);
  const params = new URL(request.url).searchParams;
  const q = (params.get("q") || "").trim();
  if (!q || q.length > 200) fail("Search must contain 1–200 characters");
  const limit = Math.min(50, Math.max(1, Number.parseInt(params.get("limit") || "20", 10) || 20));
  const before = params.get("before");
  const channelId = params.get("channelId");
  const guildId = params.get("guildId");
  for (const value of [before, channelId, guildId]) {
    if (value && !Types.ObjectId.isValid(value)) fail("Invalid search filter");
  }
  const guilds: any[] = await Guild.find({ $or: [{ memberIds: user._id }, { ownerId: user._id }] }).lean();
  const guildIds = guilds.map(g => g._id);
  const channelFilter: Record<string, unknown> = {
    $or: [{ guildId: { $in: guildIds } }, { guildId: null, recipientIds: user._id }]
  };
  if (channelId) channelFilter._id = channelId;
  if (guildId) channelFilter.guildId = guildId;
  const [candidates, roles]: [any[], any[]] = await Promise.all([
    Channel.find(channelFilter).lean(),
    Role.find({ guildId: { $in: guildIds } }).lean(),
  ]);
  // A channel-scoped search may not include its parent category in candidates.
  const parentIds = [...new Set(candidates.filter(c => c.parentId).map(c => String(c.parentId)))];
  const parents = parentIds.length ? await Channel.find({ _id: { $in: parentIds }, type: 'category' }).lean() : [];
  const categories = channelCategoryMap([...candidates, ...parents]);
  const guildMap = new Map(guilds.map(g => [String(g._id), g]));
  const roleMap = new Map<string, any[]>();
  for (const role of roles) {
    const key = String(role.guildId);
    const list = roleMap.get(key) || [];
    list.push(role);
    roleMap.set(key, list);
  }
  const channels = candidates.filter(channel => {
    if (!channel.guildId) return canAccessChannel(channel, null, [], String(user._id), "read_history");
    const key = String(channel.guildId);
    const guild = guildMap.get(key);
    return !!guild && canAccessChannel(effectiveChannel(channel, categories), guild, roleMap.get(key) || [], String(user._id), "read_history");
  });
  const channelMap = new Map(channels.map(c => [String(c._id), c]));
  if (!channels.length) return json({ messages: [], hasMore: false, nextCursor: null });
  const filter: Record<string, unknown> = {
    channelId: { $in: channels.map(c => c._id) },
    $text: { $search: q },
  };
  const groups = channels.filter(c => c.type === "group").map(c => c._id);
  if (groups.length) {
    const hidden = await blockedAuthors(String(user._id));
    if (hidden.length) filter.$or = [
      { channelId: { $nin: groups } },
      { channelId: { $in: groups }, authorId: { $nin: hidden } },
    ];
  }
  if (before) filter._id = { $lt: new Types.ObjectId(before) };
  const rows = await Message.find(filter)
    .sort({ _id: -1 })
    .limit(limit + 1)
    .populate({ path: "authorId", select: "username displayName avatar banner status customStatus bio createdAt settings.rewards.equippedBadge settings.rewards.equippedBanner" })
    .lean();
  const hasMore = rows.length > limit;
  const page = rows.slice(0, limit);
  const messages = page.map((row: any) => {
    const author = row.authorId && typeof row.authorId === "object" ? publicUser(row.authorId) : null;
    const channel = channelMap.get(String(row.channelId));
    return {
      _id: String(row._id), channelId: String(row.channelId), authorId: author?._id || String(row.authorId || ""),
      author, content: row.content, attachments: row.attachments || [], createdAt: row.createdAt,
      editedAt: row.editedAt, pinned: row.pinned, replyToId: row.replyToId,
      channelName: channel?.name, guildId: channel?.guildId ? String(channel.guildId) : null,
    };
  });
  return json({ messages, hasMore, nextCursor: hasMore ? String(page[page.length - 1]._id) : null });
}
