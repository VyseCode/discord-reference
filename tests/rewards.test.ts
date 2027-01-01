import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoRewardsRequest } from '../lib/demo-rewards';
import { REWARD_ITEMS, REWARD_QUESTS, rewardItem } from '../lib/rewards';

function fixture(messageCount = 1) {
  const user: any = { _id: 'user', username: 'user', settings: {} };
  const state: any = {
    boot: { user, friends: [{ _id: 'friend' }], guilds: [{ ownerId: 'user' }] },
    messages: { channel: Array.from({ length: messageCount }, () => ({ authorId: 'user' })) },
    directory: [user],
  };
  return { user, call: (action?: string, method = 'GET', body: any = {}) => demoRewardsRequest(state, action, method, body) };
}

test('catalog IDs are unique and quest progress follows persisted activity', () => {
  assert.equal(new Set(REWARD_ITEMS.map(i => i.id)).size, REWARD_ITEMS.length);
  assert.equal(new Set(REWARD_QUESTS.map(q => q.id)).size, REWARD_QUESTS.length);
  assert.equal(rewardItem('missing'), undefined);
  const { call } = fixture();
  const result = call();
  assert.equal(result.quests.find(q => q.id === 'first-message')?.progress, 1);
  assert.equal(result.quests.find(q => q.id === 'ten-messages')?.progress, 1);
  assert.equal(result.quests.find(q => q.id === 'first-friend')?.progress, 1);
  assert.equal(result.quests.find(q => q.id === 'first-server')?.progress, 1);
});

test('claims and purchases are idempotent and cosmetics require ownership', () => {
  const { call, user } = fixture();
  assert.throws(() => call('claim', 'POST', { questId: 'ten-messages' }));
  assert.equal(call('claim', 'POST', { questId: 'first-message' }).account.balance, 50);
  assert.equal(call('claim', 'POST', { questId: 'first-message' }).account.balance, 50);
  assert.equal(call('buy', 'POST', { itemId: 'spark-badge' }).account.balance, 0);
  assert.equal(call('buy', 'POST', { itemId: 'spark-badge' }).account.balance, 0);
  assert.throws(() => call('equip', 'PATCH', { slot: 'banner', itemId: 'sunset-banner' }));
  assert.equal(call('equip', 'PATCH', { slot: 'badge', itemId: 'spark-badge' }).account.equippedBadge, 'spark-badge');
  assert.equal(user.rewardBadge, 'spark-badge');
  assert.equal(call('equip', 'PATCH', { slot: 'badge', itemId: null }).account.equippedBadge, null);
});

test('membership grants its exclusive badge and cannot be purchased twice', () => {
  const { call } = fixture(10);
  for (const questId of ['first-message', 'ten-messages', 'first-friend', 'first-server']) call('claim', 'POST', { questId });
  const purchased = call('buy', 'POST', { itemId: 'community-plus' });
  assert.equal(purchased.account.balance, 50);
  assert.ok(purchased.account.owned.includes('plus-badge'));
  assert.equal(call('buy', 'POST', { itemId: 'community-plus' }).account.balance, 50);
  assert.throws(() => call('buy', 'POST', { itemId: 'plus-badge' }));
});
