import { connectDB } from "../../server/db";
import { requireUser, fail, json } from "../../server/http";
import { publicUser } from "../auth";
import { Guild, Role, User } from "../../models";

/** Return only public profile fields to members of the same server. */
export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (request.method !== "GET" || path.length !== 3 || path[0] !== "guilds" || path[2] !== "members") return null;
  const user = await requireUser(request);
  const guildId = path[1];
  if (!/^[a-f\d]{24}$/i.test(guildId)) fail("Server not found", 404);
  await connectDB();
  const guild = await Guild.findById(guildId).lean() as unknown as { ownerId: unknown; memberIds?: unknown[] } | null;
  if (!guild) fail("Server not found", 404);
  const memberIds = (guild.memberIds || []).map(String);
  if (String(guild.ownerId) !== String(user._id) && !memberIds.includes(String(user._id))) fail("Server access denied", 403);

  const url = new URL(request.url);
  const requestedLimit = Number(url.searchParams.get("limit") || 100);
  const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(100, Math.floor(requestedLimit))) : 100;
  const after = url.searchParams.get("after");
  if (after && !/^[a-f\d]{24}$/i.test(after)) fail("Invalid cursor");
  const ids = Array.from(new Set([...memberIds, String(guild.ownerId)]));
  const filter: Record<string, unknown> = { _id: { $in: ids, ...(after ? { $gt: after } : {}) } };
  const [users, roles] = await Promise.all([
    User.find(filter).select("username displayName avatar banner status customStatus bio createdAt settings.rewards.equippedBadge settings.rewards.equippedBanner").sort({ _id: 1 }).limit(limit + 1).lean(),
    Role.find({ guildId }).select("name color position memberIds permissions guildId").sort({ position: -1 }).lean()
  ]);
  const hasMore = users.length > limit;
  const page = users.slice(0, limit);
  const members = page.map((member: any) => ({
    ...publicUser(member),
    roles: roles.filter((role: any) => (role.memberIds || []).some((id: unknown) => String(id) === String(member._id)))
      .map((role: any) => ({ _id: role._id, guildId: role.guildId, name: role.name, color: role.color, position: role.position, permissions: role.permissions }))
  }));
  return json({ members, nextCursor: hasMore ? String(page[page.length - 1]._id) : null });
}
