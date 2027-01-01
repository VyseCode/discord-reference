import { Channel, Guild, ReadState, Relationship, Role, User } from '../../models';
import { connectDB } from '../db';
import { requireUser, json } from '../http';

// Profiles sent to other members must never contain credentials or email addresses.
function publicProfile(user: any) {
  if (!user) return undefined;
  const { _id, username, displayName, avatar, banner, status, customStatus, bio, createdAt } = user;
  return { _id: String(_id), username, displayName, avatar, banner, status: status === 'invisible' ? 'offline' : status, customStatus, bio, createdAt,
    rewardBadge: user.settings?.rewards?.equippedBadge, rewardBanner: user.settings?.rewards?.equippedBanner };
}

function ownProfile(user: any) {
  return { ...publicProfile(user), status: user.status, email: user.email, settings: user.settings };
}

function id(value: any): string {
  return String(value?._id ?? value);
}


// Evaluate channel visibility using the same precedence as requireChannelAccess.
// Load roles once per bootstrap rather than issuing queries for each channel.
function canViewChannel(channel: any, guild: any, roles: any[], userId: string): boolean {
  if (id(guild.ownerId) === userId) return true;
  const everyone = roles.find(role => role.name === '@everyone' || id(role._id) === id(guild.defaultRoleId));
  const assigned = roles.filter(role => (role.memberIds ?? []).some((member: any) => id(member) === userId));
  const permissions = new Set<string>();
  for (const role of new Set([...(everyone ? [everyone] : []), ...assigned])) {
    for (const permission of role.permissions ?? []) permissions.add(permission);
  }
  if (permissions.has('administrator')) return true;
  const overrides: any[] = channel.permissionOverwrites ?? [];
  const apply = (rule: any) => {
    for (const permission of rule.deny ?? []) permissions.delete(permission);
    for (const permission of rule.allow ?? []) permissions.add(permission);
  };
  const global = overrides.find(rule => everyone && id(rule.id) === id(everyone._id));
  if (global) apply(global);
  const roleRules = overrides.filter(rule => assigned.some(role => id(rule.id) === id(role._id))
    && (!everyone || id(rule.id) !== id(everyone._id)));
  for (const rule of roleRules) for (const permission of rule.deny ?? []) permissions.delete(permission);
  for (const rule of roleRules) for (const permission of rule.allow ?? []) permissions.add(permission);
  for (const rule of overrides.filter(rule => id(rule.id) === userId)) apply(rule);
  return permissions.has('view_channel');
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path.length !== 1 || path[0] !== 'bootstrap' || request.method !== 'GET') return null;
  const user = await requireUser(request);
  const userId = id(user);

  const [guilds, relationships, dms, readStates] = await Promise.all([
    Guild.find({ $or: [{ ownerId: userId }, { memberIds: userId }] }).sort({ createdAt: 1 }).lean(),
    Relationship.find({ $or: [{ userId }, { recipientId: userId }] }).lean(),
    Channel.find({ type: { $in: ['dm', 'group'] }, recipientIds: userId }).sort({ updatedAt: -1 }).lean(),
    ReadState.find({ userId }).select('channelId lastReadMessageId').lean(),
  ]);

  const guildIds = guilds.map((guild: any) => guild._id);
  const [allChannels, roles] = await Promise.all([
    Channel.find({ guildId: { $in: guildIds } }).sort({ position: 1, createdAt: 1 }).lean(),
    Role.find({ guildId: { $in: guildIds } }).select('guildId name permissions memberIds').lean(),
  ]);
  const guildById = new Map<string, any>(guilds.map((guild: any) => [id(guild), guild]));
  const rolesByGuild = new Map<string, any[]>();
  for (const role of roles as any[]) {
    const guildId = id(role.guildId);
    const list = rolesByGuild.get(guildId) ?? [];
    list.push(role);
    rolesByGuild.set(guildId, list);
  }
  const channels = (allChannels as any[]).filter(channel => {
    const guildId = id(channel.guildId);
    const guild = guildById.get(guildId);
    return guild && canViewChannel(channel, guild, rolesByGuild.get(guildId) ?? [], userId);
  });

  const profileIds = new Set<string>();
  for (const relation of relationships as any[]) {
    const otherId = id(relation.userId) === userId ? id(relation.recipientId) : id(relation.userId);
    if (otherId !== userId) profileIds.add(otherId);
  }
  for (const dm of dms as any[]) {
    for (const recipient of dm.recipientIds ?? []) if (id(recipient) !== userId) profileIds.add(id(recipient));
  }
  const profiles = await User.find({ _id: { $in: [...profileIds] } })
    .select('username displayName avatar banner status customStatus bio createdAt settings.rewards.equippedBadge settings.rewards.equippedBanner').lean();
  const byId = new Map<string, ReturnType<typeof publicProfile>>(
    profiles.map((profile: any) => [id(profile), publicProfile(profile)]),
  );

  const friends: any[] = [], incoming: any[] = [], outgoing: any[] = [], blocked: any[] = [];
  for (const relation of relationships as any[]) {
    const isOutgoing = id(relation.userId) === userId;
    const otherId = isOutgoing ? id(relation.recipientId) : id(relation.userId);
    const entry = {
      _id: id(relation), userId: id(relation.userId), recipientId: id(relation.recipientId),
      type: relation.type, user: byId.get(otherId),
    };
    if (relation.type === 'friend') friends.push(entry);
    else if (relation.type === 'pending') (isOutgoing ? outgoing : incoming).push(entry);
    else if (relation.type === 'blocked' && isOutgoing) blocked.push(entry);
  }

  const visibleChannelIds = new Set([...channels, ...dms].map((channel: any) => id(channel)));
  return json({
    user: ownProfile(user),
    guilds,
    channels,
    dms: (dms as any[]).map(dm => ({
      ...dm,
      recipients: (dm.recipientIds ?? []).map((recipient: any) => byId.get(id(recipient))).filter(Boolean),
    })),
    friends, incoming, outgoing, blocked,
    readStates: (readStates as any[]).filter(state => visibleChannelIds.has(id(state.channelId))).map(state => ({
      channelId: id(state.channelId),
      lastReadMessageId: state.lastReadMessageId ? id(state.lastReadMessageId) : undefined,
    })),
  });
}
