import { randomBytes } from "node:crypto";
import { Guild, Channel, Role, Invite, Message, ReadState, VoiceState, Reaction, Notification } from "../../models";
import { connectDB } from "../db";
import { json, fail, requireUser } from "../http";

const idPattern = /^[a-f\d]{24}$/i;
const basePermissions = ["view_channel", "send_messages", "connect", "speak", "read_history", "add_reactions", "create_invites"];
const permissionNames = new Set([...basePermissions, "administrator", "manage_channels", "manage_roles", "manage_guild", "manage_messages", "kick_members", "ban_members", "mention_everyone", "mute_members", "deafen_members", "move_members", "moderate_members", "view_audit_log"]);
const channelTypes = new Set(["text", "voice", "category", "announcement", "forum"]);
const same = (a: unknown, b: unknown) => String(a) === String(b);
const contains = (list: unknown[] | undefined, id: unknown) => (list || []).some(x => same(x, id));
function validId(id: string) { if (!idPattern.test(id)) fail("Invalid ID", 400); }
function nameValue(value: unknown, max = 100) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) fail("Invalid name", 400);
  return (value as string).trim();
}
async function body(request: Request): Promise<Record<string, any>> {
  try { const raw = await request.text(); if (!raw.trim()) return {}; const data = JSON.parse(raw); if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(); return data; }
  catch { return fail("Invalid JSON body", 400) as never; }
}
async function guildForMember(guildId: string, userId: string) {
  validId(guildId);
  const guild: any = await Guild.findById(guildId);
  if (!guild) return fail("Server not found", 404) as never;
  if (!same(guild.ownerId, userId) && !contains(guild.memberIds, userId)) return fail("You are not a server member", 403) as never;
  return guild;
}
export async function permissionsFor(guild: any, userId: string): Promise<Set<string>> {
  if (same(guild.ownerId, userId)) return new Set(["administrator"]);
  const roles: any[] = await Role.find({ guildId: guild._id }).lean();
  const permissions = new Set<string>();
  for (const role of roles) {
    if (role.name === "@everyone" || same(role._id, guild.defaultRoleId) || contains(role.memberIds, userId)) {
      for (const permission of role.permissions || []) permissions.add(normalizePermission(permission));
    }
  }
  return permissions;
}
export async function requirePermission(guild: any, userId: string, permission: string) {
  const permissions = await permissionsFor(guild, userId);
  if (!permissions.has("administrator") && !permissions.has(permission)) fail("Missing permission: " + permission, 403);
  return permissions;
}
const normalizePermission = (permission: string) => permission.replace(/[A-Z]/g, c => "_" + c.toLowerCase());
/** Pure permission evaluation for bulk channel queries. */
export function canAccessChannel(channel: any, guild: any, roles: any[], userId: string, permission = "view_channel"): boolean {
  permission = normalizePermission(permission);
  if (!channel.guildId) return contains(channel.recipientIds, userId);
  if (!guild || (!same(guild.ownerId, userId) && !contains(guild.memberIds, userId))) return false;
  if (same(guild.ownerId, userId)) return true;
  const permissions = new Set<string>();
  const everyone = roles.find(r => r.name === "@everyone" || same(r._id, guild.defaultRoleId));
  const assigned = roles.filter(r => contains(r.memberIds, userId));
  for (const role of roles) {
    if (role === everyone || assigned.includes(role)) for (const p of role.permissions || []) permissions.add(normalizePermission(p));
  }
  if (permissions.has("administrator")) return true;
  const overrides: any[] = Array.isArray(channel.permissionOverwrites) ? channel.permissionOverwrites : [];
  const apply = (rule: any) => {
    for (const p of rule.deny || []) permissions.delete(normalizePermission(p));
    for (const p of rule.allow || []) permissions.add(normalizePermission(p));
  };
  const global = overrides.find(o => o.type !== "user" && everyone && same(o.id, everyone._id));
  if (global) apply(global);
  const roleRules = overrides.filter(o => o.type !== "user" && assigned.some(r => same(o.id, r._id)) && (!everyone || !same(o.id, everyone._id)));
  for (const r of roleRules) for (const p of r.deny || []) permissions.delete(normalizePermission(p));
  for (const r of roleRules) for (const p of r.allow || []) permissions.add(normalizePermission(p));
  for (const r of overrides.filter(o => o.type !== "role" && same(o.id, userId))) apply(r);
  return permissions.has("view_channel") && permissions.has(permission);
}
/** Load the channel ACL once for fan-out to many connected users. */
export async function loadChannelAccessSnapshot(channelId: string) {
  await connectDB();
  validId(channelId);
  const channel: any = await Channel.findById(channelId).lean();
  if (!channel) return (_userId: string, _permission = "view_channel") => false;
  if (!channel.guildId) return (userId: string, permission = "view_channel") => canAccessChannel(channel, null, [], userId, permission);
  const [guild, roles] = await Promise.all([
    Guild.findById(channel.guildId).lean(),
    Role.find({ guildId: channel.guildId }).lean()
  ]);
  return (userId: string, permission = "view_channel") => canAccessChannel(channel, guild, roles, userId, permission);
}
/** Shared authorization for channel operations. DM access is limited to recipients. */
export async function requireChannelAccess(channelId: string, userId: string, permission = "view_channel"): Promise<any> {
  await connectDB();
  validId(channelId);
  const channel: any = await Channel.findById(channelId);
  if (!channel) return fail("Channel not found", 404) as never;
  const [guild, roles] = channel.guildId ? await Promise.all([
    Guild.findById(channel.guildId).lean(),
    Role.find({ guildId: channel.guildId }).lean()
  ]) : [null, []];
  if (!canAccessChannel(channel, guild, roles, userId, permission)) return fail("Channel access denied", 403) as never;
  if (channel.guildId && normalizePermission(permission) !== "view_channel" && normalizePermission(permission) !== "read_history") {
    const { isGuildTimedOut } = await import("./moderation");
    if (await isGuildTimedOut(String(channel.guildId), userId)) return fail("You are timed out", 403) as never;
  }
  return channel;
}
export async function revalidateGuild(guildId: string, channelId?: string) {
  const secret = process.env.REALTIME_INTERNAL_SECRET || process.env.AUTH_SECRET || process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : 'discord-clone-development-only-secret');
  if (!secret) return;
  try {
    await fetch((process.env.REALTIME_INTERNAL_URL || "http://localhost:3001") + "/internal/revalidate", {
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + secret },
      body: JSON.stringify({ guildId, ...(channelId ? { channelId } : {}) }), signal: AbortSignal.timeout(10000)
    });
  } catch { /* Realtime may be offline during local development. */ }
}
function checkedPermissions(value: unknown, actor: Set<string>) {
  if (!Array.isArray(value) || value.some(p => typeof p !== "string" || !permissionNames.has(p))) return fail("Invalid permissions", 400) as never;
  if (!actor.has("administrator") && value.some(p => !actor.has(p))) return fail("Cannot grant permissions you do not have", 403) as never;
  return [...new Set(value as string[])];
}
export async function highestRole(guild: any, userId: string) {
  if (same(guild.ownerId, userId)) return Infinity;
  const roles: any[] = await Role.find({ guildId: guild._id, memberIds: userId }).lean();
  return Math.max(0, ...roles.map(r => Number(r.position) || 0));
}
async function manageableRole(guild: any, roleId: string, userId: string) {
  validId(roleId);
  const role: any = await Role.findOne({ _id: roleId, guildId: guild._id });
  if (!role) return fail("Role not found", 404) as never;
  if (!same(guild.ownerId, userId) && (Number(role.position) || 0) >= await highestRole(guild, userId)) return fail("Role is above your highest role", 403) as never;
  return role;
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== "guilds") return null;
  await connectDB();
  const user: any = await requireUser(request);
  const userId = String(user._id);
  const method = request.method;
  if (path[1] === "discover" && path.length === 2 && method === "GET") {
    const guilds: any[] = await Guild.find({ isPublic: true }).select("name icon description ownerId memberIds").sort({ name: 1 }).limit(100).lean();
    return json({ guilds: guilds.map(g => ({ _id: g._id, name: g.name, icon: g.icon, description: g.description, memberCount: g.memberIds?.length || 0, joined: same(g.ownerId, userId) || contains(g.memberIds, userId) })) });
  }
  if (path.length === 3 && path[2] === "join" && method === "POST") {
    validId(path[1]);
    const publicGuild: any = await Guild.findOne({ _id: path[1], isPublic: true });
    if (!publicGuild) return fail("Public server not found", 404) as never;
    const { isGuildBanned } = await import("./moderation");
    if (await isGuildBanned(path[1], userId)) return fail("You are banned from this server", 403) as never;
    const updated = await Guild.findOneAndUpdate({ _id: path[1], isPublic: true }, { $addToSet: { memberIds: userId } }, { returnDocument: 'after' });
    if (!updated) return fail("Public server not found", 404) as never;
    return json(updated);
  }
  if (path.length === 1) {
    if (method === "GET") {
      const guilds = await Guild.find({ $or: [{ ownerId: userId }, { memberIds: userId }] }).sort({ createdAt: 1 }).lean();
      return json(guilds);
    }
    if (method === "POST") {
      const data = await body(request);
      const name = nameValue(data.name, 100);
      const guild: any = await Guild.create({ name, icon: typeof data.icon === "string" ? data.icon.slice(0, 2048) : "", ownerId: userId, memberIds: [userId], roleIds: [], description: "" });
      try {
        const role: any = await Role.create({ guildId: guild._id, name: "@everyone", color: "#99aab5", permissions: basePermissions, position: 0, memberIds: [] });
        const channels = await Channel.create([
          { guildId: guild._id, name: "general", type: "text", position: 0, topic: "" },
          { guildId: guild._id, name: "General", type: "voice", position: 1, topic: "" }
        ]);
        guild.roleIds = [role._id];
        guild.defaultRoleId = role._id;
        await guild.save();
        return json({ guild, channels, roles: [role] }, 201);
      } catch (error) {
        await Promise.allSettled([Guild.deleteOne({ _id: guild._id }), Role.deleteMany({ guildId: guild._id }), Channel.deleteMany({ guildId: guild._id })]);
        throw error;
      }
    }
    return null;
  }
  if (path[1] === "join" && path.length === 2 && method === "POST") {
    const data = await body(request);
    const code = typeof data.code === "string" ? data.code.trim().split("/").pop() : "";
    if (!code || code.length > 100) return fail("Invalid invite", 400) as never;
    const invite: any = await Invite.findOne({ code });
    if (!invite || (invite.expiresAt && new Date(invite.expiresAt).getTime() <= Date.now())) return fail("Invite expired or invalid", 404) as never;
    const { isGuildBanned } = await import("./moderation");
    if (await isGuildBanned(String(invite.guildId), userId)) return fail("You are banned from this server", 403) as never;
    const guild: any = await Guild.findById(invite.guildId);
    if (!guild) return fail("Server not found", 404) as never;
    if (contains(guild.memberIds, userId) || same(guild.ownerId, userId)) return json(guild);
    const reserved: any = await Invite.findOneAndUpdate(
      { _id: invite._id, $and: [
        { $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
        { $expr: { $or: [{ $lte: [{ $ifNull: ["$maxUses", 0] }, 0] }, { $lt: [{ $ifNull: ["$uses", 0] }, "$maxUses"] }] } }
      ] }, { $inc: { uses: 1 } }, { returnDocument: 'after' }
    );
    if (!reserved) return fail("Invite expired or exhausted", 404) as never;
    let updated: any;
    try {
      updated = await Guild.findOneAndUpdate(
        { _id: guild._id, memberIds: { $ne: userId }, ownerId: { $ne: userId } },
        { $addToSet: { memberIds: userId } }, { returnDocument: 'after' }
      );
    } catch (error) { await Invite.updateOne({ _id: invite._id }, { $inc: { uses: -1 } }); throw error; }
    if (!updated) {
      await Invite.updateOne({ _id: invite._id }, { $inc: { uses: -1 } });
      const current: any = await Guild.findById(guild._id);
      if (!current) return fail("Server not found", 404) as never;
      return json(current);
    }
    return json(updated);
  }
  const guildId = path[1];
  const guild: any = await guildForMember(guildId, userId);
  if (path.length === 2) {
    if (method === "GET") {
      const [channels, roles] = await Promise.all([
        Channel.find({ guildId }).sort({ position: 1, _id: 1 }).lean(),
        Role.find({ guildId }).sort({ position: -1 }).lean()
      ]);
      const visible = channels.filter((c: any) => canAccessChannel(c, guild, roles, userId));
      return json({ guild, channels: visible, roles });
    }
    if (method === "PATCH") {
      await requirePermission(guild, userId, "manage_guild");
      const data = await body(request);
      if ("name" in data) guild.name = nameValue(data.name);
      if ("description" in data && typeof data.description === "string") guild.description = data.description.slice(0, 500);
      if ("icon" in data && typeof data.icon === "string") guild.icon = data.icon.slice(0, 2048);
      if (typeof data.isPublic === "boolean") guild.isPublic = data.isPublic;
      await guild.save();
      return json(guild);
    }
    if (method === "DELETE") {
      if (!same(guild.ownerId, userId)) return fail("Only the owner can delete this server", 403) as never;
      const channels: any[] = await Channel.find({ guildId }).select("_id type").lean();
      const ids = channels.map(c => c._id);
      const messages: any[] = await Message.find({ channelId: { $in: ids } }).select("_id").lean();
      await Promise.all([
        Reaction.deleteMany({ messageId: { $in: messages.map(m => m._id) } }), Notification.deleteMany({ channelId: { $in: ids } }),
        Message.deleteMany({ channelId: { $in: ids } }), ReadState.deleteMany({ channelId: { $in: ids } }),
        VoiceState.deleteMany({ channelId: { $in: ids } }), Role.deleteMany({ guildId }),
        Invite.deleteMany({ guildId }), Channel.deleteMany({ guildId }), Guild.deleteOne({ _id: guildId })
      ]);
      const voiceChannels = channels.filter(c => c.type === "voice");
      for (let i = 0; i < voiceChannels.length; i += 8) {
        await Promise.all(voiceChannels.slice(i, i + 8).map(c => revalidateGuild(guildId, String(c._id))));
      }
      await revalidateGuild(guildId);
      return json({ ok: true });
    }
  }
  if (path[2] === "leave" && path.length === 3 && method === "POST") {
    if (same(guild.ownerId, userId)) return fail("Transfer ownership before leaving", 400) as never;
    await Promise.all([Guild.updateOne({ _id: guildId }, { $pull: { memberIds: userId } }), Role.updateMany({ guildId }, { $pull: { memberIds: userId } })]);
    await revalidateGuild(guildId);
    return json({ ok: true });
  }
  if (path[2] === "transfer" && path.length === 3 && method === "POST") {
    if (!same(guild.ownerId, userId)) return fail("Only the owner can transfer ownership", 403) as never;
    const data = await body(request);
    if (!contains(guild.memberIds, data.userId)) return fail("Target is not a member", 400) as never;
    guild.ownerId = data.userId;
    await guild.save();
    await revalidateGuild(guildId);
    return json(guild);
  }
  if (path[2] === "members" && path.length === 4 && method === "DELETE") {
    await requirePermission(guild, userId, "kick_members");
    const target = path[3]; validId(target);
    if (same(target, guild.ownerId) || same(target, userId)) return fail("Cannot remove this member", 403) as never;
    if (await highestRole(guild, target) >= await highestRole(guild, userId)) return fail("Member has an equal or higher role", 403) as never;
    await Promise.all([Guild.updateOne({ _id: guildId }, { $pull: { memberIds: target } }), Role.updateMany({ guildId }, { $pull: { memberIds: target } })]);
    await revalidateGuild(guildId);
    return json({ ok: true });
  }
  if (path[2] === "channels") {
    if (path.length === 3 && method === "GET") {
      const channels: any[] = await Channel.find({ guildId }).sort({ position: 1, _id: 1 }).lean();
      const roles: any[] = await Role.find({ guildId }).lean();
      return json(channels.filter(c => canAccessChannel(c, guild, roles, userId)));
    }
    if (path.length === 3 && method === "POST") {
      await requirePermission(guild, userId, "manage_channels");
      const data = await body(request);
      const type = typeof data.type === "string" ? data.type : "text";
      if (!channelTypes.has(type)) return fail("Invalid channel type", 400) as never;
      if (data.parentId) {
        if (type === "category") return fail("Categories cannot be nested", 400) as never;
        validId(data.parentId);
        if (!await Channel.exists({ _id: data.parentId, guildId, type: "category" })) return fail("Invalid category", 400) as never;
      }
      const count = await Channel.countDocuments({ guildId });
      const channel = await Channel.create({ guildId, name: nameValue(data.name), type, topic: typeof data.topic === "string" ? data.topic.slice(0, 1024) : "", position: count, ...(data.parentId ? { parentId: data.parentId } : {}) });
      if (type === "voice") await revalidateGuild(guildId);
      return json(channel, 201);
    }
    if (path.length === 4) {
      validId(path[3]);
      const channel: any = await Channel.findOne({ _id: path[3], guildId });
      if (!channel) return fail("Channel not found", 404) as never;
      if (method === "PATCH" || method === "DELETE") await requireChannelAccess(String(channel._id), userId, "manage_channels");
      if (method === "PATCH") {
        const data = await body(request);
        if ("name" in data) channel.name = nameValue(data.name);
        if ("topic" in data && typeof data.topic === "string") channel.topic = data.topic.slice(0, 1024);
        if (Number.isInteger(data.position) && data.position >= 0) channel.position = data.position;
        if ("parentId" in data) {
          if (data.parentId) {
            if (channel.type === "category") return fail("Categories cannot be nested", 400) as never;
            validId(data.parentId);
            if (same(data.parentId, channel._id) || !await Channel.exists({ _id: data.parentId, guildId, type: "category" })) return fail("Invalid category", 400) as never;
          }
          channel.parentId = data.parentId || null;
        }
        if ("permissionOverwrites" in data) {
          const actor = await permissionsFor(guild, userId);
          if (!Array.isArray(data.permissionOverwrites)) return fail("Invalid permission overrides", 400) as never;
          channel.permissionOverwrites = data.permissionOverwrites.map((o: any) => {
            if (!o || typeof o.id !== "string" || !idPattern.test(o.id)) return fail("Invalid overwrite target", 400) as never;
            return { id: o.id, type: o.type === "user" ? "user" : "role", allow: checkedPermissions(o.allow || [], actor), deny: checkedPermissions(o.deny || [], actor) };
          });
        }
        await channel.save(); await revalidateGuild(guildId); return json(channel);
      }
      if (method === "DELETE") {
        const messages: any[] = await Message.find({ channelId: channel._id }).select("_id").lean();
        await Promise.all([Reaction.deleteMany({ messageId: { $in: messages.map(m => m._id) } }), Notification.deleteMany({ channelId: channel._id }), Message.deleteMany({ channelId: channel._id }), ReadState.deleteMany({ channelId: channel._id }), VoiceState.deleteMany({ channelId: channel._id }), Channel.updateMany({ guildId, parentId: channel._id }, { $unset: { parentId: 1 } }), Channel.deleteOne({ _id: channel._id })]);
        await revalidateGuild(guildId, String(channel._id));
        return json({ ok: true });
      }
    }
  }
  if (path[2] === "roles") {
    if (path.length === 3 && method === "GET") return json(await Role.find({ guildId }).sort({ position: -1 }).lean());
    const actor = await requirePermission(guild, userId, "manage_roles");
    if (path.length === 3 && method === "POST") {
      const data = await body(request);
      const name = nameValue(data.name, 100);
      if (name.toLowerCase() === "@everyone") return fail("The default role name is reserved", 400) as never;
      const max: any = await Role.findOne({ guildId }).sort({ position: -1 }).lean();
      const highest = await highestRole(guild, userId);
      const position = Number.isFinite(highest) ? highest : (Number(max?.position) || 0) + 1;
      if (position < 1) return fail("Cannot create a role above your highest role", 403) as never;
      const permissions = checkedPermissions(data.permissions || [], actor);
      // Insert immediately below the actor's highest role.
      if (Number.isFinite(highest)) await Role.updateMany({ guildId, position: { $gte: position } }, { $inc: { position: 1 } });
      const role = await Role.create({ guildId, name, color: typeof data.color === "string" && /^#[\da-f]{6}$/i.test(data.color) ? data.color : "#99aab5", permissions, position, memberIds: [] });
      await Guild.updateOne({ _id: guildId }, { $addToSet: { roleIds: role._id } });
      return json(role, 201);
    }
    if (path.length >= 4) {
      const role: any = await manageableRole(guild, path[3], userId);
      if (path.length === 4 && method === "PATCH") {
        const data = await body(request);
        if ("name" in data && role.name !== "@everyone") {
          const name = nameValue(data.name);
          if (name.toLowerCase() === "@everyone") return fail("The default role name is reserved", 400) as never;
          role.name = name;
        }
        if (typeof data.color === "string" && /^#[\da-f]{6}$/i.test(data.color)) role.color = data.color;
        if ("permissions" in data) role.permissions = checkedPermissions(data.permissions, actor);
        await role.save(); await revalidateGuild(guildId); return json(role);
      }
      if (path.length === 4 && method === "DELETE") {
        if (role.name === "@everyone" || same(role._id, guild.defaultRoleId)) return fail("Cannot delete the default role", 400) as never;
        await Promise.all([Role.deleteOne({ _id: role._id }), Guild.updateOne({ _id: guildId }, { $pull: { roleIds: role._id } })]);
        await revalidateGuild(guildId);
        return json({ ok: true });
      }
      if (path.length === 6 && path[4] === "members" && (method === "PUT" || method === "DELETE")) {
        const target = path[5]; validId(target);
        if (!contains(guild.memberIds, target)) return fail("Member not found", 404) as never;
        if (!actor.has("administrator") && (role.permissions || []).some((p: string) => !actor.has(p))) return fail("Cannot assign permissions you do not have", 403) as never;
        await Role.updateOne({ _id: role._id }, method === "PUT" ? { $addToSet: { memberIds: target } } : { $pull: { memberIds: target } });
        await revalidateGuild(guildId);
        return json({ ok: true });
      }
    }
  }
  if (path[2] === "invites" && path.length === 3 && method === "POST") {
    await requirePermission(guild, userId, "create_invites");
    const data = await body(request);
    const maxAge = Number.isFinite(data.maxAge) ? Math.max(0, Math.min(604800, Math.floor(data.maxAge))) : 86400;
    const maxUses = Number.isFinite(data.maxUses) ? Math.max(0, Math.min(1000, Math.floor(data.maxUses))) : 0;
    const invite = await Invite.create({ code: randomBytes(9).toString("base64url"), guildId, creatorId: userId, expiresAt: maxAge ? new Date(Date.now() + maxAge * 1000) : null, maxUses, uses: 0 });
    return json(invite, 201);
  }
  return null;
}
