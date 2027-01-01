import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessChannel } from '../server/routes/guilds';

const guild = { _id: 'guild', ownerId: 'owner', memberIds: ['member', 'moderator'], defaultRoleId: 'everyone' };
const roles = [
  { _id: 'everyone', name: '@everyone', permissions: ['view_channel', 'send_messages'], memberIds: [] },
  { _id: 'mod', name: 'Moderator', permissions: ['manage_messages'], memberIds: ['moderator'] },
];
const channel = { guildId: 'guild', permissionOverwrites: [] as any[] };

test('guild access requires membership and owner has all permissions', () => {
  assert.equal(canAccessChannel(channel, guild, roles, 'outsider'), false);
  assert.equal(canAccessChannel(channel, guild, roles, 'member', 'send_messages'), true);
  assert.equal(canAccessChannel(channel, guild, roles, 'member', 'manage_messages'), false);
  assert.equal(canAccessChannel(channel, guild, roles, 'moderator', 'manage_messages'), true);
  assert.equal(canAccessChannel(channel, guild, roles, 'owner', 'manage_messages'), true);
});

test('channel overwrites apply everyone, role and user permissions in order', () => {
  const restricted = { ...channel, permissionOverwrites: [
    { id: 'everyone', type: 'role', deny: ['send_messages'] },
    { id: 'mod', type: 'role', allow: ['send_messages'] },
    { id: 'moderator', type: 'user', deny: ['send_messages'] },
  ] };
  assert.equal(canAccessChannel(restricted, guild, roles, 'member', 'send_messages'), false);
  assert.equal(canAccessChannel(restricted, guild, roles, 'moderator', 'send_messages'), false);
  assert.equal(canAccessChannel({ ...restricted, permissionOverwrites: restricted.permissionOverwrites.slice(0, 2) }, guild, roles, 'moderator', 'send_messages'), true);
});

test('DM channels only admit their recipients', () => {
  const dm = { guildId: null, recipientIds: ['one', 'two'] };
  assert.equal(canAccessChannel(dm, null, [], 'one'), true);
  assert.equal(canAccessChannel(dm, null, [], 'outsider'), false);
});
