import mongoose, { Schema, type Model } from 'mongoose';
import { Guild, Role, User } from '../../models';
import { connectDB } from '../db';
import { fail, json, readJson, requireUser } from '../http';

// A separate record preserves bans after membership has been removed.
const moderationSchema = new Schema({
  guildId: { type: Schema.Types.ObjectId, required: true },
  userId: { type: Schema.Types.ObjectId, required: true },
  banned: { type: Boolean, default: false },
  banReason: { type: String, default: '' },
  timeoutUntil: { type: Date, default: null },
}, { timestamps: true });
moderationSchema.index({ guildId: 1, userId: 1 }, { unique: true });
moderationSchema.index({ guildId: 1, banned: 1 });

const auditSchema = new Schema({
  guildId: { type: Schema.Types.ObjectId, required: true },
  actorId: { type: Schema.Types.ObjectId, required: true },
  targetId: { type: Schema.Types.ObjectId, required: true },
  action: { type: String, required: true },
  reason: { type: String, default: '' },
  until: { type: Date, default: null },
}, { timestamps: true });
auditSchema.index({ guildId: 1, _id: -1 });
const Moderation = (mongoose.models.GuildModeration as Model<Record<string, any>> | undefined) ??
  mongoose.model<Record<string, any>>('GuildModeration', moderationSchema);
const Audit = (mongoose.models.GuildAudit as Model<Record<string, any>> | undefined) ??
  mongoose.model<Record<string, any>>('GuildAudit', auditSchema);

const validId = (id: string) => mongoose.isValidObjectId(id);
export async function isGuildBanned(guildId: string, userId: string) {
  if (!validId(guildId) || !validId(userId)) return false;
  await connectDB();
  return !!(await Moderation.exists({ guildId, userId, banned: true }));
}
export async function isGuildTimedOut(guildId: string, userId: string) {
  if (!validId(guildId) || !validId(userId)) return false;
  await connectDB();
  return !!(await Moderation.exists({ guildId, userId, timeoutUntil: { $gt: new Date() } }));
}

async function permissions(guild: any, userId: string) {
  if (String(guild.ownerId) === userId) return { owner: true, admin: true, permissions: new Set<string>(), position: Infinity };
  if (!guild.memberIds.some((id: unknown) => String(id) === userId)) return null;
  const roles = await Role.find({
    guildId: guild._id,
    $or: [{ memberIds: userId }, { _id: guild.defaultRoleId }, { name: '@everyone' }],
  }).select('permissions position name').lean();
  const permissions = new Set<string>(roles.flatMap((role: any) => role.permissions ?? []));
  return {
    owner: false,
    admin: permissions.has('administrator'),
    permissions,
    position: Math.max(0, ...roles.filter((role: any) => role.name !== '@everyone' && String(role._id) !== String(guild.defaultRoleId)).map((role: any) => Number(role.position) || 0)),
  };
}

async function authorize(guildId: string, actorId: string, permission: string) {
  if (!validId(guildId)) fail('Guild not found', 404);
  const guild = await Guild.findById(guildId).lean();
  if (!guild) fail('Guild not found', 404);
  const actor = await permissions(guild, actorId);
  if (!actor || (!actor.admin && !actor.permissions.has(permission))) fail('Insufficient permissions', 403);
  return { guild, actor };
}

async function targetAllowed(guild: any, actor: NonNullable<Awaited<ReturnType<typeof permissions>>>, actorId: string, targetId: string) {
  if (!validId(targetId)) fail('User not found', 404);
  if (targetId === actorId || targetId === String(guild.ownerId)) fail('Cannot moderate this user', 403);
  if (!(await User.exists({ _id: targetId }))) fail('User not found', 404);
  const target = await permissions(guild, targetId);
  if (target && !actor.owner && (target.admin || target.position >= actor.position)) {
    fail('Cannot moderate a member with an equal or higher role', 403);
  }
  return target;
}

async function audit(guildId: string, actorId: string, targetId: string, action: string, reason: string, until?: Date | null) {
  await Audit.create({ guildId, actorId, targetId, action, reason, until: until ?? null });
}

/**
 * GET /guilds/:id/moderation/audit?before=<id>&limit=50
 * GET /guilds/:id/moderation/bans
 * PUT /guilds/:id/moderation/bans/:userId {reason?}
 * DELETE /guilds/:id/moderation/bans/:userId
 * POST /guilds/:id/members/:userId/timeout {durationSeconds,reason?}
 * DELETE /guilds/:id/members/:userId/timeout
 */
export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== 'guilds' || !path[1]) return null;
  const isAudit = path[2] === 'moderation' && path[3] === 'audit' && path.length === 4 && request.method === 'GET';
  const isBans = path[2] === 'moderation' && path[3] === 'bans';
  const isTimeout = path[2] === 'members' && path[4] === 'timeout' && path.length === 5;
  if (!isAudit && !isBans && !isTimeout) return null;
  const user = await requireUser(request);
  await connectDB();
  const guildId = path[1];
  const actorId = String(user._id);
  if (isAudit) {
    await authorize(guildId, actorId, 'view_audit_log');
    const params = new URL(request.url).searchParams;
    const before = params.get('before');
    if (before && !validId(before)) fail('Invalid cursor');
    const limit = Math.min(100, Math.max(1, Number(params.get('limit')) || 50));
    const entries = await Audit.find({ guildId, ...(before ? { _id: { $lt: before } } : {}) })
      .sort({ _id: -1 }).limit(limit).lean();
    return json({ entries });
  }
  if (isBans && path.length === 4 && request.method === 'GET') {
    await authorize(guildId, actorId, 'ban_members');
    const bans = await Moderation.find({ guildId, banned: true }).limit(1000).lean();
    return json({ bans });
  }
  if (isBans && path.length === 5 && ['PUT', 'DELETE'].includes(request.method)) {
    const { guild, actor } = await authorize(guildId, actorId, 'ban_members');
    const targetId = path[4];
    await targetAllowed(guild, actor, actorId, targetId);
    if (request.method === 'DELETE') {
      await Moderation.updateOne({ guildId, userId: targetId }, { $set: { banned: false, banReason: '' } });
      const { revalidateGuild } = await import('./guilds');
      await revalidateGuild(guildId);
      await audit(guildId, actorId, targetId, 'unban', '');
      return json({ ok: true });
    }
    const body = await readJson(request);
    const reason = typeof body.reason === 'string' ? body.reason.slice(0, 512) : '';
    await Moderation.updateOne({ guildId, userId: targetId }, {
      $set: { banned: true, banReason: reason, timeoutUntil: null },
    }, { upsert: true });
    await Promise.all([
      Guild.updateOne({ _id: guildId }, { $pull: { memberIds: targetId } }),
      Role.updateMany({ guildId }, { $pull: { memberIds: targetId } }),
    ]);
    const { revalidateGuild } = await import('./guilds');
    await revalidateGuild(guildId);
    await audit(guildId, actorId, targetId, 'ban', reason);
    return json({ ok: true });
  }
  if (isTimeout && ['POST', 'DELETE'].includes(request.method)) {
    const { guild, actor } = await authorize(guildId, actorId, 'moderate_members');
    const targetId = path[3];
    const target = await targetAllowed(guild, actor, actorId, targetId);
    if (!target) fail('Member not found', 404);
    if (request.method === 'DELETE') {
      await Moderation.updateOne({ guildId, userId: targetId }, { $set: { timeoutUntil: null } });
      const { revalidateGuild } = await import('./guilds');
      await revalidateGuild(guildId);
      await audit(guildId, actorId, targetId, 'timeout_remove', '');
      return json({ ok: true });
    }
    const body = await readJson(request);
    const seconds = Number(body.durationSeconds);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 28 * 86400) fail('Duration must be between 1 second and 28 days');
    const reason = typeof body.reason === 'string' ? body.reason.slice(0, 512) : '';
    const until = new Date(Date.now() + seconds * 1000);
    await Moderation.updateOne({ guildId, userId: targetId }, { $set: { timeoutUntil: until } }, { upsert: true });
    const { revalidateGuild } = await import('./guilds');
    await revalidateGuild(guildId);
    await audit(guildId, actorId, targetId, 'timeout', reason, until);
    return json({ ok: true, until });
  }
  return null;
}
