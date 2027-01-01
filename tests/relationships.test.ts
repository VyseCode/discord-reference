import test from 'node:test';
import assert from 'node:assert/strict';
import { getFriendshipStatus, getRelationship } from '../lib/relationships';
import type { Bootstrap, Relationship } from '../lib/types';

const relation = (userId: string, recipientId: string, type: Relationship['type']): Relationship =>
  ({ _id: userId + '-' + recipientId, userId, recipientId, type });
const base = (): Bootstrap => ({
  user: { _id: 'me', username: 'me' }, guilds: [], channels: [], dms: [],
  friends: [], incoming: [], outgoing: [], blocked: [],
});

test('friendship is recognized in either direction without populated user profiles', () => {
  const boot = base();
  boot.friends = [relation('them', 'me', 'friend')];
  assert.equal(getFriendshipStatus(boot, 'them'), 'friend');
  boot.friends = [relation('me', 'them', 'friend')];
  assert.equal(getFriendshipStatus(boot, 'them'), 'friend');
});

test('pending request direction follows the sender and recipient', () => {
  const boot = base();
  boot.incoming = [relation('them', 'me', 'pending')];
  boot.outgoing = [relation('me', 'other', 'pending')];
  assert.equal(getFriendshipStatus(boot, 'them'), 'incoming');
  assert.equal(getFriendshipStatus(boot, 'other'), 'outgoing');
  boot.incoming = [relation('me', 'them', 'pending')];
  assert.equal(getFriendshipStatus(boot, 'them'), 'outgoing');
});

test('self, missing data, unrelated rows and blocked precedence', () => {
  const boot = base();
  boot.friends = [relation('other', 'them', 'friend'), relation('me', 'them', 'friend')];
  boot.blocked = [relation('me', 'them', 'blocked')];
  assert.equal(getFriendshipStatus(boot, 'me'), 'self');
  assert.equal(getFriendshipStatus(boot, 'them'), 'blocked');
  assert.equal(getFriendshipStatus(boot, 'other'), 'none');
  assert.equal(getFriendshipStatus(null, 'them'), 'none');
  assert.equal(getFriendshipStatus(boot, undefined), 'none');
  assert.equal(getRelationship(boot, 'me'), undefined);
});
