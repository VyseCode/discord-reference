import { Guild, Message, Relationship, User } from '../../models';
import { REWARD_ITEMS, REWARD_QUESTS, rewardItem, type RewardAccount, type RewardsResponse } from '../../lib/rewards';
import { fail, json, readJson, requireUser } from '../http';

function accountFrom(user: any): RewardAccount {
  const data = user?.settings?.rewards || {};
  return {
    balance: typeof data.balance === 'number' ? data.balance : 0,
    claims: Array.isArray(data.claims) ? data.claims : [],
    owned: Array.isArray(data.owned) ? data.owned : [],
    equippedBadge: typeof data.equippedBadge === 'string' ? data.equippedBadge : null,
    equippedBanner: typeof data.equippedBanner === 'string' ? data.equippedBanner : null,
  };
}

async function progressFor(userId: string) {
  const [messages, friend, server] = await Promise.all([
    Message.countDocuments({ authorId: userId }).limit(50),
    Relationship.exists({ type: 'friend', $or: [{ userId }, { recipientId: userId }] }),
    Guild.exists({ ownerId: userId }),
  ]);
  return { messages, friends: friend ? 1 : 0, servers: server ? 1 : 0 };
}

function responseFor(user: any, progress: Awaited<ReturnType<typeof progressFor>>): RewardsResponse {
  const account = accountFrom(user);
  return {
    account,
    quests: REWARD_QUESTS.map(q => ({ ...q, progress: Math.min(progress[q.metric], q.goal), claimed: account.claims.includes(q.id) })),
    items: REWARD_ITEMS,
  };
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== 'rewards' || path.length > 2) return null;
  const action = path[1];
  const method = request.method.toUpperCase();
  if ((!action && method !== 'GET') || (action && !(
    (['claim', 'buy'].includes(action) && method === 'POST') || (action === 'equip' && method === 'PATCH')
  ))) return null;

  const user = await requireUser(request);
  const userId = String(user._id);
  if (!action) return json(responseFor(user, await progressFor(userId)));
  const body = await readJson(request);

  if (action === 'claim') {
    const quest = REWARD_QUESTS.find(q => q.id === body.questId);
    if (!quest) fail('Quest not found', 404);
    const progress = await progressFor(userId);
    const account = accountFrom(user);
    if (account.claims.includes(quest.id)) return json(responseFor(user, progress));
    if (progress[quest.metric] < quest.goal) fail('Complete this quest before claiming it', 409);
    // The claim, credit increment, and deduplication happen in one atomic user update.
    const updated = await User.findOneAndUpdate(
      { _id: userId, 'settings.rewards.claims': { $ne: quest.id } },
      { $inc: { 'settings.rewards.balance': quest.credits }, $addToSet: { 'settings.rewards.claims': quest.id } },
      { returnDocument: 'after' }
    );
    const result = updated || await User.findById(userId);
    if (!result) fail('User not found', 404);
    return json(responseFor(result, progress));
  }

  if (action === 'buy') {
    const item = rewardItem(typeof body.itemId === 'string' ? body.itemId : '');
    if (!item || item.includedOnly) fail('Item not available for purchase', 404);
    // Ownership and balance are checked together to prevent double spending.
    const owned = item.id === 'community-plus' ? [item.id, 'plus-badge'] : [item.id];
    const updated = await User.findOneAndUpdate(
      { _id: userId, 'settings.rewards.balance': { $gte: item.price }, 'settings.rewards.owned': { $ne: item.id } },
      { $inc: { 'settings.rewards.balance': -item.price }, $addToSet: { 'settings.rewards.owned': { $each: owned } } },
      { returnDocument: 'after' }
    );
    const result = updated || await User.findById(userId);
    if (!result) fail('User not found', 404);
    if (!updated && !accountFrom(result).owned.includes(item.id)) fail('Not enough credits', 409);
    return json(responseFor(result, await progressFor(userId)));
  }

  if (!['badge', 'banner'].includes(body.slot)) fail('Invalid equipment slot');
  if (body.itemId !== null && typeof body.itemId !== 'string') fail('Invalid item');
  const item = body.itemId === null ? null : rewardItem(body.itemId);
  if (body.itemId !== null && (!item || item.slot !== body.slot)) fail('Invalid item');
  const field = body.slot === 'badge' ? 'settings.rewards.equippedBadge' : 'settings.rewards.equippedBanner';
  const filter: Record<string, unknown> = { _id: userId };
  if (item) filter['settings.rewards.owned'] = item.id;
  const updated = await User.findOneAndUpdate(filter, { $set: { [field]: item?.id || null } }, { returnDocument: 'after' });
  if (!updated) fail('You do not own this item', 403);
  return json(responseFor(updated, await progressFor(userId)));
}
