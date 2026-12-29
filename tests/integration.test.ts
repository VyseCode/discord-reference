import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { HttpError } from '../server/http';

// This test creates and removes only a uniquely named, dedicated database.
// Set MONGODB_TEST_URI to opt in. Never reuse a production database.
const uri = process.env.MONGODB_TEST_URI;
test('Mongo integration: membership gates channel history and writes', { skip: !uri }, async () => {
  const [{ handle: auth }, { handle: bootstrap }, { handle: guilds }, { handle: messages }, { handle: social }] = await Promise.all([
    import('../server/routes/auth'), import('../server/routes/bootstrap'),
    import('../server/routes/guilds'), import('../server/routes/messages'), import('../server/routes/social'),
  ]);
  const name = 'discord_test_' + randomUUID().replaceAll('-', '');
  const match = uri!.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^?]*)?(\?.*)?$/);
  assert.ok(match, 'MONGODB_TEST_URI must be a valid MongoDB URI');
  process.env.MONGODB_URI = match[1] + '/' + name + (match[2] || '');
  const request = (path: string, method: string, body?: object, cookie?: string) => new Request('http://localhost/api/' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const register = async (username: string) => {
    const response = await auth(request('auth/register', 'POST', {
      username, email: username + '@example.test', password: 'test-password-123',
    }), ['auth', 'register']);
    assert.ok(response);
    assert.equal(response.status, 201);
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const { user } = await response.json();
    return { cookie, user };
  };
  try {
    const owner = await register('owner');
    const outsider = await register('outsider');
    const created = await guilds(request('guilds', 'POST', { name: 'Test Guild' }, owner.cookie), ['guilds']);
    assert.ok(created);
    assert.equal(created.status, 201);
    const data = await created.json();
    const guild = data.guild ?? data;
    const initial = await bootstrap(request('bootstrap', 'GET', undefined, owner.cookie), ['bootstrap']);
    assert.ok(initial);
    const state = await initial.json();
    const channel = state.channels.find((item: any) => String(item.guildId) === String(guild._id) && item.type === 'text');
    assert.ok(channel, 'creating a guild should provision a text channel');
    const path = ['channels', String(channel._id), 'messages'];
    const sent = await messages(request(path.join('/'), 'POST', { content: 'Hello world' }, owner.cookie), path);
    assert.ok(sent);
    assert.equal(sent.status, 201);
    const history = await messages(request(path.join('/'), 'GET', undefined, owner.cookie), path);
    assert.ok(history);
    assert.equal((await history.json()).messages[0].content, 'Hello world');
    const denied = (error: unknown) => error instanceof HttpError && [403, 404].includes(error.status);
    await assert.rejects(messages(request(path.join('/'), 'GET', undefined, outsider.cookie), path), denied);
    await assert.rejects(messages(request(path.join('/'), 'POST', { content: 'intrusion' }, outsider.cookie), path), denied);
    const messageId = (await sent.json()).message._id;
    const editPath = ['messages', messageId];
    const edited = await messages(request(editPath.join('/'), 'PATCH', { content: 'Edited' }, owner.cookie), editPath);
    assert.equal((await edited!.json()).message.content, 'Edited');
    await assert.rejects(messages(request(editPath.join('/'), 'PATCH', { content: 'Intrusion' }, outsider.cookie), editPath), denied);
    const reactionPath = ['messages', messageId, 'reactions'];
    const reacted = await messages(request(reactionPath.join('/'), 'POST', { emoji: '👍' }, owner.cookie), reactionPath);
    assert.equal((await reacted!.json()).message.reactions[0].count, 1);
    const unreacted = await messages(request(reactionPath.join('/'), 'POST', { emoji: '👍' }, owner.cookie), reactionPath);
    assert.deepEqual((await unreacted!.json()).message.reactions, []);

    const socialCall = (path: string[], method: string, body: object, cookie: string) =>
      social(request(path.join('/'), method, body, cookie), path);
    await assert.rejects(socialCall(['social', 'dms'], 'POST', { userIds: [outsider.user._id] }, owner.cookie), denied);
    const friendRequest = await socialCall(['social', 'requests'], 'POST', { username: 'outsider' }, owner.cookie);
    assert.equal(friendRequest!.status, 201);
    const relationshipId = (await friendRequest!.json()).relationship._id;
    await assert.rejects(socialCall(['social', 'relationships', relationshipId], 'PATCH', { action: 'accept' }, owner.cookie), denied);
    await socialCall(['social', 'relationships', relationshipId], 'PATCH', { action: 'accept' }, outsider.cookie);
    const dmResponse = await socialCall(['social', 'dms'], 'POST', { userIds: [outsider.user._id] }, owner.cookie);
    const dm = (await dmResponse!.json()).channel;
    const dmPath = ['channels', dm._id, 'messages'];
    const dmSent = await messages(request(dmPath.join('/'), 'POST', { content: 'Private' }, owner.cookie), dmPath);
    assert.equal(dmSent!.status, 201);
    await socialCall(['social', 'blocks'], 'POST', { userId: outsider.user._id }, owner.cookie);
    await assert.rejects(messages(request(dmPath.join('/'), 'POST', { content: 'Blocked' }, outsider.cookie), dmPath), denied);

  } finally {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name && name.startsWith('discord_test_')) {
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect();
  }
});
