import { REWARD_ITEMS, REWARD_QUESTS, rewardItem, type RewardAccount, type RewardsResponse } from './rewards';
import type { Bootstrap, Message } from './types';

type State = { boot: Bootstrap; messages: Record<string, Message[]>; directory: Bootstrap['user'][] };

// The demo operates on browser-local state. The production API independently verifies all actions.
export function demoRewardsRequest(state: State, action: string | undefined, method: string, body: any): RewardsResponse {
  const me = state.boot.user;
  const settings = me.settings ||= {};
  const account: RewardAccount = (settings.rewards as RewardAccount | undefined) || {
    balance: 0, claims: [], owned: [], equippedBadge: null, equippedBanner: null,
  };
  const messages = Object.values(state.messages).flat().filter(m => m.authorId === me._id).length;
  const friends = state.boot.friends.length ? 1 : 0;
  const servers = state.boot.guilds.some(g => g.ownerId === me._id) ? 1 : 0;
  const progress = { messages, friends, servers };
  if (action === 'claim' && method === 'POST') {
    const quest = REWARD_QUESTS.find(q => q.id === body.questId);
    if (!quest) throw new Error('Quest not found');
    if (!account.claims.includes(quest.id)) {
      if (progress[quest.metric] < quest.goal) throw new Error('Complete this quest before claiming it');
      account.claims.push(quest.id);
      account.balance += quest.credits;
    }
  } else if (action === 'buy' && method === 'POST') {
    const item = rewardItem(body.itemId);
    if (!item || item.includedOnly) throw new Error('Item not available for purchase');
    if (!account.owned.includes(item.id)) {
      if (account.balance < item.price) throw new Error('Not enough credits');
      account.balance -= item.price;
      account.owned.push(item.id);
      if (item.id === 'community-plus') account.owned.push('plus-badge');
    }
  } else if (action === 'equip' && method === 'PATCH') {
    if (!['badge', 'banner'].includes(body.slot)) throw new Error('Invalid equipment slot');
    const item = body.itemId === null ? null : rewardItem(body.itemId);
    if (body.itemId !== null && (!item || item.slot !== body.slot || !account.owned.includes(item.id))) throw new Error('You do not own this item');
    if (body.slot === 'badge') account.equippedBadge = item?.id || null;
    else account.equippedBanner = item?.id || null;
    Object.assign(me, { rewardBadge: account.equippedBadge, rewardBanner: account.equippedBanner });
    const directoryUser = state.directory.find(u => u._id === me._id);
    if (directoryUser) Object.assign(directoryUser, { rewardBadge: account.equippedBadge, rewardBanner: account.equippedBanner });
  } else if (action || method !== 'GET') throw new Error('Action unavailable');
  settings.rewards = account;
  return {
    account,
    quests: REWARD_QUESTS.map(q => ({ ...q, progress: Math.min(progress[q.metric], q.goal), claimed: account.claims.includes(q.id) })),
    items: REWARD_ITEMS,
  };
}
