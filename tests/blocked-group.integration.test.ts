import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { HttpError } from '../server/http';

const uri = process.env.MONGODB_TEST_URI;
test('Group DMs hide blocked authors only from the blocker', { skip: !uri }, async () => {
  const match = uri!.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^?]*)?(\?.*)?$/);
  assert.ok(match);
  const name = 'discord_test_' + randomUUID().replaceAll('-', '');
  process.env.MONGODB_URI = match[1] + '/' + name + (match[2] || '');
  const { connectDB } = await import('../server/db');
  const { User, Channel, Relationship, Notification } = await import('../models');
  const { signToken } = await import('../server/auth');
  const { handle: messages } = await import('../server/routes/messages');
  try {
    await connectDB();
    const users: any[] = await User.insertMany(['alice', 'bob', 'charlie'].map(username => ({
      username, email: username + '@example.test', passwordHash: 'unused',
      ...(username === 'bob' ? { banner: 'https://example.test/banner.png', settings: { privatePreference: true } } : {}),
    })));
    const [alice, bob, charlie] = users.map(u => String(u._id));
    const channel: any = await Channel.create({ type: 'group', guildId: null, recipientIds: [alice, bob, charlie] });
    const id = String(channel._id);
    await Relationship.create({ userId: alice, recipientId: bob, type: 'blocked' });
    const path = ['channels', id, 'messages'];
    const call = (user: string, method: string, body?: unknown, route = path) => messages(
      new Request('http://localhost/api/' + route.join('/'), {
        method, headers: { cookie: 'session=' + signToken(user), 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }), route
    );
    const sent = await call(bob, 'POST', { content: 'private group message' });
    assert.equal(sent?.status, 201);
    const message = (await sent!.json()).message;
    assert.equal((await (await call(alice, 'GET'))!.json()).messages.length, 0);
    const visibleMessage = (await (await call(charlie, 'GET'))!.json()).messages[0];
    assert.equal(visibleMessage._id, message._id);
    assert.equal(visibleMessage.author.banner, 'https://example.test/banner.png');
    assert.equal('settings' in visibleMessage.author, false);
    assert.equal('email' in visibleMessage.author, false);
    assert.equal(await Notification.countDocuments({ userId: alice, messageId: message._id }), 0);
    assert.equal(await Notification.countDocuments({ userId: charlie, messageId: message._id }), 1);
    await assert.rejects(call(alice, 'POST', { content: 'reply', replyTo: message._id }),
      (error: unknown) => error instanceof HttpError && error.status === 404);
    await assert.rejects(call(alice, 'POST', { emoji: '👍' }, ['messages', message._id, 'reactions']),
      (error: unknown) => error instanceof HttpError && error.status === 404);
    const reply = await call(charlie, 'POST', { content: 'visible reply', replyTo: message._id });
    assert.equal(reply?.status, 201);
    const history = (await (await call(alice, 'GET'))!.json()).messages;
    assert.equal(history.length, 1);
    assert.equal(history[0].content, 'visible reply');
    assert.equal(history[0].replyTo, null);
  } finally {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
