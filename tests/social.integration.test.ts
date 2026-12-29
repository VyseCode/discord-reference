import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { HttpError } from '../server/http';

const uri = process.env.MONGODB_TEST_URI;
test('Social lifecycle: concurrent requests, friendship, privacy, blocks and existing DMs', { skip: !uri }, async () => {
  const match = uri!.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^?]*)?(\?.*)?$/);
  assert.ok(match, 'MONGODB_TEST_URI must be a valid MongoDB URI');
  const name = 'discord_test_' + randomUUID().replaceAll('-', '');
  process.env.MONGODB_URI = match[1] + '/' + name + (match[2] || '');
  const [{ handle: social }, { handle: settings }, { handle: messages }, { signToken }, { User, Guild }] = await Promise.all([
    import('../server/routes/social'), import('../server/routes/settings'), import('../server/routes/messages'),
    import('../server/auth'), import('../models'),
  ]);
  const request = (path: string[], method: string, cookie: string, body?: object) =>
    new Request('http://localhost/api/' + path.join('/'), {
      method, headers: { cookie, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const denied = (status: number) => (err: unknown) => err instanceof HttpError && err.status === status;
  try {
    const { connectDB } = await import('../server/db');
    await connectDB();
    // The test exercises authenticated handlers directly, so password hashes are unused.
    const users = await User.insertMany(['alice', 'bob', 'carol', 'dave'].map(username => ({
      username, email: username + '@example.test', passwordHash: 'unused', displayName: username,
    })));
    const [alice, bob, carol, dave] = users.map(user => ({
      id: String(user._id), cookie: 'session=' + signToken(String(user._id)),
    }));
    const call = (path: string[], method: string, actor: typeof alice, body?: object) =>
      social(request(path, method, actor.cookie, body), path);
    const preferences = (actor: typeof alice, body: object) =>
      settings(request(['settings', 'preferences'], 'PATCH', actor.cookie, body), ['settings', 'preferences']);
    const state = async (actor: typeof alice) => {
      const response = await call(['social'], 'GET', actor);
      assert.ok(response);
      return response.json();
    };

    await preferences(bob, { allowFriendRequests: false });
    await assert.rejects(call(['social', 'requests'], 'POST', alice, { userId: bob.id }), denied(403));
    await assert.rejects(call(['social', 'requests'], 'POST', alice, { username: 'bob' }), denied(403));
    await preferences(bob, { allowFriendRequests: true });

    const race = await Promise.allSettled([
      call(['social', 'requests'], 'POST', alice, { userId: bob.id }),
      call(['social', 'requests'], 'POST', bob, { userId: alice.id }),
    ]);
    const wins = race.filter((r): r is PromiseFulfilledResult<Response | null> => r.status === 'fulfilled');
    const losses = race.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    assert.equal(wins.length, 1, 'opposite requests must produce one relationship');
    assert.equal(losses.length, 1);
    assert.ok(denied(409)(losses[0].reason));
    assert.equal(wins[0].value?.status, 201);
    const relation = (await wins[0].value!.json()).relationship;
    const sender = String(relation.userId) === alice.id ? alice : bob;
    const recipient = sender === alice ? bob : alice;
    const relPath = ['social', 'relationships', String(relation._id)];
    assert.equal((await state(sender)).outgoing.length, 1);
    assert.equal((await state(recipient)).incoming.length, 1);
    await assert.rejects(call(relPath, 'PATCH', sender, { action: 'accept' }), denied(403));
    await assert.rejects(call(relPath, 'DELETE', recipient), denied(403));
    await call(relPath, 'PATCH', recipient, { action: 'accept' });
    assert.equal((await state(alice)).friends[0].user._id, bob.id);
    assert.equal((await state(bob)).friends[0].user._id, alice.id);
    await assert.rejects(call(['social', 'requests'], 'POST', alice, { userId: bob.id }), denied(409));

    const created = await call(['social', 'dms'], 'POST', alice, { userIds: [bob.id] });
    const dm = (await created!.json()).channel;
    const msgPath = ['channels', String(dm._id), 'messages'];
    const messageCall = (method: string, actor: typeof alice, body?: object) =>
      messages(request(msgPath, method, actor.cookie, body), msgPath);
    assert.equal((await messageCall('POST', alice, { content: 'hello' }))?.status, 201);
    await call(relPath, 'DELETE', alice);
    assert.equal((await state(alice)).friends.length, 0);
    assert.equal((await state(bob)).friends.length, 0);
    const reopened = await call(['social', 'dms'], 'POST', bob, { userIds: [alice.id] });
    assert.equal((await reopened!.json()).channel._id, dm._id, 'existing DM is reused after unfriend');
    assert.equal((await (await messageCall('GET', bob))!.json()).messages[0].content, 'hello');
    assert.equal((await messageCall('POST', bob, { content: 'reply after unfriend' }))?.status, 201);

    await call(['social', 'blocks'], 'POST', alice, { userId: bob.id });
    const blocked = (await state(alice)).blocked;
    assert.equal(blocked.length, 1);
    await assert.rejects(messageCall('POST', bob, { content: 'blocked' }), denied(403));
    await assert.rejects(call(['social', 'dms'], 'POST', bob, { userIds: [alice.id] }), denied(403));
    await assert.rejects(call(['social', 'requests'], 'POST', bob, { userId: alice.id }), denied(403));
    await assert.rejects(call(['social', 'relationships', blocked[0]._id], 'PATCH', bob, { action: 'unblock' }), denied(403));
    await call(['social', 'relationships', blocked[0]._id], 'PATCH', alice, { action: 'unblock' });
    assert.equal((await state(alice)).blocked.length, 0);

    await Guild.create({ name: 'Shared server', ownerId: carol.id, memberIds: [carol.id, dave.id] });
    await preferences(dave, { allowDirectMessages: false });
    await assert.rejects(call(['social', 'dms'], 'POST', carol, { userIds: [dave.id] }), denied(403));
    await preferences(dave, { allowDirectMessages: true });
    assert.equal((await call(['social', 'dms'], 'POST', carol, { userIds: [dave.id] }))?.status, 201);
  } finally {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name && name.startsWith('discord_test_')) {
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect();
  }
});
