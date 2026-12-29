import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';

const uri = process.env.MONGODB_TEST_URI;
test('Mongo integration: guild membership, invites and channel permissions', { skip: !uri }, async () => {
  const name = 'discord_test_' + randomUUID().replaceAll('-', '');
  const match = uri!.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^?]*)?(\?.*)?$/);
  assert.ok(match);
  process.env.MONGODB_URI = match[1] + '/' + name + (match[2] || '');
  const [{ handle }, { User }, { signToken }, { HttpError }, { connectDB }] = await Promise.all([
    import('../server/routes/guilds'), import('../models'), import('../server/auth'),
    import('../server/http'), import('../server/db'),
  ]);
  const call = (path: string[], method: string, userId: string, body?: object) =>
    handle(new Request('http://localhost/api/' + path.join('/'), {
      method, headers: { cookie: 'session=' + signToken(userId), 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }), path);
  const denied = (e: unknown) => e instanceof HttpError && [403, 404].includes(e.status);
  try {
    await connectDB();
    const owner = await User.create({ username: 'owner', email: 'owner@example.test', passwordHash: 'test' });
    const member = await User.create({ username: 'member', email: 'member@example.test', passwordHash: 'test' });
    const ownerId = String(owner._id), memberId = String(member._id);
    const created = await (await call(['guilds'], 'POST', ownerId, { name: 'Test' }))!.json();
    const guildId = String(created.guild._id);
    const channelId = String(created.channels.find((c: any) => c.type === 'text')._id);
    const roleId = String(created.roles[0]._id);
    await assert.rejects(call(['guilds', guildId], 'GET', memberId), denied);
    const invite = await (await call(['guilds', guildId, 'invites'], 'POST', ownerId, { maxUses: 1 }))!.json();
    await call(['guilds', 'join'], 'POST', memberId, { code: invite.code });
    const detail = await (await call(['guilds', guildId], 'GET', memberId))!.json();
    assert.ok(detail.channels.some((c: any) => String(c._id) === channelId));
    await call(['guilds', guildId, 'channels', channelId], 'PATCH', ownerId, {
      permissionOverwrites: [{ type: 'role', id: roleId, deny: ['view_channel'], allow: [] }],
    });
    const restricted = await (await call(['guilds', guildId], 'GET', memberId))!.json();
    assert.equal(restricted.channels.some((c: any) => String(c._id) === channelId), false);
    await call(['guilds', guildId, 'members', memberId], 'DELETE', ownerId);
    await assert.rejects(call(['guilds', guildId], 'GET', memberId), denied);
    await assert.rejects(call(['guilds', 'join'], 'POST', memberId, { code: invite.code }), denied);
  } finally {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
