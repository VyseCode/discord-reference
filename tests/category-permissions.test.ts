import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessChannel, channelCategoryMap, effectiveChannel, guildPermissions } from '../server/routes/guilds';

const guild = { _id: 'guild', ownerId: 'owner', memberIds: ['member', 'moderator'], defaultRoleId: 'everyone' };
const roles = [
  { _id: 'everyone', name: '@everyone', permissions: ['view_channel', 'read_history', 'send_messages', 'connect', 'speak'], memberIds: [] },
  { _id: 'mod', name: 'Moderator', permissions: ['manage_channels', 'manage_roles'], memberIds: ['moderator'] },
];
const deny = (permission: string, id = 'everyone') => ({ id, type: 'role', allow: [], deny: [permission] });
const allow = (permission: string, id: string) => ({ id, type: 'role', allow: [permission], deny: [] });
const category = { _id: 'category', guildId: 'guild', type: 'category', permissionOverwrites: [deny('view_channel')] };
const child = { _id: 'child', guildId: 'guild', type: 'text', parentId: 'category', permissionOverwrites: [] };
const map = channelCategoryMap([category, child]);

test('legacy empty and explicitly synced children inherit current category ACLs', () => {
  const inherited = effectiveChannel(child, map);
  assert.equal(inherited.permissionsSynced, true);
  assert.equal(canAccessChannel(inherited, guild, roles, 'member'), false);
  assert.equal(canAccessChannel(inherited, guild, roles, 'owner'), true);
  const stale = effectiveChannel({ ...child, permissionsSynced: true, permissionOverwrites: [allow('view_channel', 'mod')] }, map);
  assert.equal(canAccessChannel(stale, guild, roles, 'moderator'), false);
  const changed = channelCategoryMap([{ ...category, permissionOverwrites: [] }]);
  assert.equal(canAccessChannel(effectiveChannel(child, changed), guild, roles, 'member'), true);
});

test('explicit independent ACLs are preserved even when the category is private', () => {
  const independent = effectiveChannel({ ...child, permissionsSynced: false }, map);
  assert.equal(independent.permissionsSynced, false);
  assert.equal(canAccessChannel(independent, guild, roles, 'member'), true);
  const legacy = effectiveChannel({ ...child, permissionOverwrites: [deny('send_messages')] }, map);
  assert.equal(legacy.permissionsSynced, false);
  assert.equal(canAccessChannel(legacy, guild, roles, 'member'), true);
  assert.equal(canAccessChannel(legacy, guild, roles, 'member', 'send_messages'), false);
});

test('missing or cross-server parents fail closed for non-owners', () => {
  const wrong = channelCategoryMap([{ ...category, guildId: 'another-guild' }]);
  for (const categories of [new Map(), wrong]) {
    const resolved = effectiveChannel({ ...child, permissionsSynced: true }, categories);
    assert.equal(canAccessChannel(resolved, guild, roles, 'member'), false);
    assert.equal(canAccessChannel(resolved, guild, roles, 'moderator'), false);
    assert.equal(canAccessChannel(resolved, guild, roles, 'owner'), true);
  }
});

test('category ACL precedence uses role and user overrides consistently', () => {
  const overrides = [deny('view_channel'), allow('view_channel', 'mod'),
    { id: 'moderator', type: 'user', allow: [], deny: ['view_channel'] }];
  const resolved = effectiveChannel({ ...child, permissionsSynced: true }, channelCategoryMap([{ ...category, permissionOverwrites: overrides }]));
  assert.equal(canAccessChannel(resolved, guild, roles, 'member'), false);
  assert.equal(canAccessChannel(resolved, guild, roles, 'moderator'), false);
  const roleOnly = effectiveChannel(child, channelCategoryMap([{ ...category, permissionOverwrites: overrides.slice(0, 2) }]));
  assert.equal(canAccessChannel(roleOnly, guild, roles, 'moderator'), true);
  assert.equal(canAccessChannel(roleOnly, guild, roles, 'moderator', 'manage_roles'), true);
});

test('guild permissions include only member roles and normalize names', () => {
  assert.deepEqual([...guildPermissions(guild, roles, 'owner')], ['administrator']);
  assert.equal(guildPermissions(guild, roles, 'outsider').size, 0);
  assert.equal(guildPermissions(guild, roles, 'member').has('manage_roles'), false);
  assert.equal(guildPermissions(guild, roles, 'moderator').has('manage_roles'), true);
  assert.equal(guildPermissions(guild, [{ _id: 'everyone', name: '@everyone', permissions: ['manageChannels'] }], 'member').has('manage_channels'), true);
});
