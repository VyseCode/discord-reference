import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose, { Types } from 'mongoose';
import { HttpError } from '../server/http';

const uri = process.env.MONGODB_TEST_URI;

test('Message deep links center and page visible messages in stable order', { skip: !uri }, async () => {
  const match = uri!.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^?]*)?(\?.*)?$/);
  assert.ok(match, 'MONGODB_TEST_URI must be a valid MongoDB URI');
  const database = 'discord_test_' + randomUUID().replaceAll('-', '');
  process.env.MONGODB_URI = match[1] + '/' + database + (match[2] || '');

  const [{ connectDB }, { User, Channel, Message, Relationship }, { signToken }, { handle }] = await Promise.all([
    import('../server/db'), import('../models'), import('../server/auth'), import('../server/routes/messages'),
  ]);
  try {
    await connectDB();
    const [viewer, blocked, member, outsider] = await User.insertMany(
      ['viewer', 'blocked', 'member', 'outsider'].map(username => ({
        username, email: username + '@example.test', passwordHash: 'unused',
      })),
    );
    const channel = await Channel.create({ type: 'group', recipientIds: [viewer._id, blocked._id, member._id] });
    const otherChannel = await Channel.create({ type: 'dm', recipientIds: [viewer._id, member._id] });
    await Relationship.create({ userId: viewer._id, recipientId: blocked._id, type: 'blocked' });
    // Equal timestamps exercise the _id tie-breaker, including the hidden row.
    const createdAt = new Date('2025-01-01T00:00:00.000Z');
    const ids = Array.from({ length: 8 }, (_, i) => new Types.ObjectId((i + 1).toString(16).padStart(24, '0')));
    await Message.insertMany(ids.map((id, i) => ({
      _id: id, channelId: channel._id, authorId: i === 2 ? blocked._id : member._id,
      content: 'Message ' + i, createdAt, ...(i === 3 ? { replyToId: ids[2] } : {}),
    })));
    const foreign = await Message.create({ channelId: otherChannel._id, authorId: member._id, content: 'Foreign' });
    const path = ['channels', String(channel._id), 'messages'];
    const get = (query: string, userId = String(viewer._id)) => handle(new Request(
      'http://localhost/api/' + path.join('/') + '?' + query,
      { headers: { cookie: 'session=' + signToken(userId) } },
    ), path);
    const id = (i: number) => String(ids[i]);
    const body = async (query: string) => (await get(query))!.json();
    const isError = (status: number) => (error: unknown) => error instanceof HttpError && error.status === status;

    const center = await body('around=' + id(4) + '&limit=3');
    assert.deepEqual(center.messages.map((m: any) => m._id), [id(3), id(4), id(5)]);
    assert.equal(center.hasMore, true);
    assert.equal(center.hasNewer, true);
    assert.equal(center.messages[0].replyTo, null, 'blocked reply content must stay hidden');

    const first = await body('around=' + id(0) + '&limit=3');
    assert.deepEqual(first.messages.map((m: any) => m._id), [id(0), id(1), id(3)]);
    assert.equal(first.hasMore, false);
    assert.equal(first.hasNewer, true);
    const last = await body('around=' + id(7) + '&limit=3');
    assert.deepEqual(last.messages.map((m: any) => m._id), [id(5), id(6), id(7)]);
    assert.equal(last.hasMore, true);
    assert.equal(last.hasNewer, false);

    const newer = await body('after=' + id(1) + '&limit=3');
    assert.deepEqual(newer.messages.map((m: any) => m._id), [id(3), id(4), id(5)]);
    assert.equal(newer.hasMore, true);
    assert.equal(newer.hasNewer, true);
    const final = await body('after=' + id(5) + '&limit=3');
    assert.deepEqual(final.messages.map((m: any) => m._id), [id(6), id(7)]);
    assert.equal(final.hasNewer, false);
    assert.deepEqual((await body('after=' + id(7))).messages, []);

    await assert.rejects(get('around=' + id(2)), isError(404));
    await assert.rejects(get('after=' + id(2)), isError(404));
    await assert.rejects(get('before=' + id(2)), isError(404));
    await assert.rejects(get('around=' + String(foreign._id)), isError(404));
    await assert.rejects(get('after=' + String(foreign._id)), isError(404));
    await assert.rejects(get('around=' + id(4), String(outsider._id)), isError(403));
    await assert.rejects(get('around=invalid'), isError(400));
    await assert.rejects(get('after=invalid'), isError(400));
    await assert.rejects(get('around=' + id(4) + '&before=' + id(5)), isError(400));
    await assert.rejects(get('around=' + id(4) + '&after=' + id(5)), isError(400));
  } finally {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === database) {
      await mongoose.connection.dropDatabase();
    }
    await mongoose.disconnect();
  }
});
