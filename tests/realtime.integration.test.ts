import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { io, type Socket } from 'socket.io-client';
import { User, Guild, Channel, Role, Relationship } from '../models';
import { signToken } from '../server/auth';

const testMongo = process.env.REALTIME_TEST_MONGODB_URI;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Unable to allocate port');
  await new Promise<void>(resolve => server.close(() => resolve()));
  return address.port;
}

function event(socket: Socket, name: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(name, listener); reject(new Error('Timed out: ' + name)); }, 5000);
    const listener = (value: unknown) => { clearTimeout(timer); resolve(value); };
    socket.once(name, listener);
  });
}

function ack(socket: Socket, name: string, data: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    socket.timeout(5000).emit(name, data, (error: Error | null, value: unknown) => error ? reject(error) : resolve(value));
  });
}

async function waitForServer(url: string, child: ChildProcess) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Realtime server exited before becoming ready');
    try { if ((await fetch(url + '/health')).ok) return; } catch { /* Starting. */ }
    await sleep(100);
  }
  throw new Error('Realtime server did not become ready');
}

// Set REALTIME_TEST_MONGODB_URI to a MongoDB server URI to run this test.
// It creates and drops a uniquely named database and starts its own server.
test('realtime protects channels, delivers messages and negotiates DM calls', { skip: !testMongo, timeout: 30000 }, async () => {
  const match = testMongo!.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^?]*)?(\?.*)?$/);
  if (!match) throw new Error('Invalid REALTIME_TEST_MONGODB_URI');
  const uri = match[1] + '/cordspace_realtime_test_' + randomBytes(8).toString('hex') + (match[2] || '');
  const port = await freePort();
  const url = 'http://127.0.0.1:' + port;
  const secret = randomBytes(32).toString('hex');
  const internal = randomBytes(32).toString('hex');
  const oldSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = secret;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/realtime.ts'], {
    env: { ...process.env, MONGODB_URI: uri, AUTH_SECRET: secret, REALTIME_INTERNAL_SECRET: internal,
      REALTIME_PORT: String(port), REALTIME_ALLOWED_ORIGINS: 'http://localhost:3000', REDIS_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  child.stdout?.on('data', chunk => { logs += chunk; });
  child.stderr?.on('data', chunk => { logs += chunk; });
  const sockets: Socket[] = [];
  try {
    await waitForServer(url, child);
    await mongoose.connect(uri);
    const [alice, bob, outsider] = await User.insertMany(['alice', 'bob', 'outsider'].map(username => ({
      username, email: username + '@example.test', passwordHash: 'test-only'
    })));
    const dm = await Channel.create({ type: 'dm', recipientIds: [alice._id, bob._id] });
    const guild = await Guild.create({ name: 'Private guild', ownerId: alice._id, memberIds: [alice._id, bob._id] });
    const everyone = await Role.create({ guildId: guild._id, name: '@everyone', permissions: ['view_channel', 'connect'] });
    await Guild.updateOne({ _id: guild._id }, { defaultRoleId: everyone._id });
    const privateChannel = await Channel.create({
      guildId: guild._id, type: 'text', name: 'private',
      permissionOverwrites: [{ id: bob._id, type: 'user', deny: ['view_channel'], allow: [] }]
    });
    for (const user of [alice, bob, outsider]) {
      const socket = io(url, { autoConnect: false, forceNew: true, transports: ['websocket'],
        extraHeaders: { Cookie: 'session=' + signToken(String(user._id)) } });
      sockets.push(socket);
      const connected = event(socket, 'connect');
      socket.connect();
      await connected;
    }
    assert.equal((await ack(sockets[0], 'channel:join', { channelId: String(privateChannel._id) })).ok, true);
    assert.equal((await ack(sockets[1], 'channel:join', { channelId: String(privateChannel._id) })).ok, false);
    assert.equal((await ack(sockets[1], 'channel:join', { channelId: String(dm._id) })).ok, true);
    assert.equal((await ack(sockets[2], 'channel:join', { channelId: String(dm._id) })).ok, false);
    // A second recipient session has not joined the DM channel.
    const inboxSession = io(url, { autoConnect: false, forceNew: true, transports: ['websocket'],
      extraHeaders: { Cookie: 'session=' + signToken(String(bob._id)) } });
    sockets.push(inboxSession);
    const inboxConnected = event(inboxSession, 'connect');
    inboxSession.connect();
    await inboxConnected;
    const inbox = event(inboxSession, 'inbox:message');
    const message = event(sockets[1], 'message:new');
    const published = await fetch(url + '/internal/publish', {
      method: 'POST', headers: { authorization: 'Bearer ' + internal, 'content-type': 'application/json' },
      body: JSON.stringify({ channelId: String(dm._id), event: 'message:new', data: { channelId: String(dm._id), authorId: String(alice._id), content: 'hello' } })
    });
    assert.equal(published.status, 200);
    assert.equal((await message).content, 'hello');
    const inboxEvent = await inbox;
    assert.equal(inboxEvent.channelId, String(dm._id));
    assert.equal(inboxEvent.message.content, 'hello');
    // A blocked DM must not deliver a new inbox event to the recipient.
    await Relationship.create({ userId: bob._id, recipientId: alice._id, type: 'blocked' });
    let blockedLeak = false;
    const onBlocked = () => { blockedLeak = true; };
    inboxSession.on('inbox:message', onBlocked);
    sockets[1].on('message:new', onBlocked);
    const blocked = await fetch(url + '/internal/publish', {
      method: 'POST', headers: { authorization: 'Bearer ' + internal, 'content-type': 'application/json' },
      body: JSON.stringify({ channelId: String(dm._id), event: 'message:new',
        data: { channelId: String(dm._id), authorId: String(alice._id), content: 'blocked' } })
    });
    assert.equal(blocked.status, 200);
    await sleep(100);
    inboxSession.off('inbox:message', onBlocked);
    sockets[1].off('message:new', onBlocked);
    assert.equal(blockedLeak, false);
    await Relationship.deleteMany({ userId: bob._id, recipientId: alice._id });
    // Shared groups hide blocked authors and quoted content for the blocker,
    // while remaining usable by other members.
    const group: any = await Channel.create({ type: 'group', recipientIds: [alice._id, bob._id, outsider._id] });
    const groupId = String(group._id);
    await Relationship.create({ userId: alice._id, recipientId: bob._id, type: 'blocked' });
    for (const socket of sockets.slice(0, 3)) assert.equal((await ack(socket, 'channel:join', { channelId: groupId })).ok, true);
    let blockedGroupLeak = false;
    const leakGroup = () => { blockedGroupLeak = true; };
    sockets[0].on('message:new', leakGroup);
    const groupMessage = event(sockets[2], 'message:new');
    const publishGroup = (data: object) => fetch(url + '/internal/publish', {
      method: 'POST', headers: { authorization: 'Bearer ' + internal, 'content-type': 'application/json' },
      body: JSON.stringify({ channelId: groupId, event: 'message:new', data: { channelId: groupId, ...data } })
    });
    assert.equal((await publishGroup({ authorId: String(bob._id), content: 'hidden' })).status, 200);
    assert.equal((await groupMessage).content, 'hidden');
    await sleep(100);
    sockets[0].off('message:new', leakGroup);
    assert.equal(blockedGroupLeak, false);
    const quoteEvent = event(sockets[0], 'message:new');
    const quoteInbox = event(sockets[0], 'inbox:message');
    assert.equal((await publishGroup({ authorId: String(outsider._id), content: 'visible',
      replyTo: { authorId: String(bob._id), content: 'hidden quote' } })).status, 200);
    assert.equal((await quoteEvent).replyTo, null);
    assert.equal((await quoteInbox).message.replyTo, null);
    const socialEvent = event(sockets[0], 'social:update');
    const socialEventOther = event(sockets[1], 'social:update');
    const social = await fetch(url + '/internal/social', {
      method: 'POST', headers: { authorization: 'Bearer ' + internal, 'content-type': 'application/json' },
      body: JSON.stringify({ userIds: [String(alice._id), String(bob._id)] })
    });
    assert.equal(social.status, 200);
    await Promise.all([socialEvent, socialEventOther]);
    await Relationship.deleteMany({ userId: alice._id, recipientId: bob._id, type: 'blocked' });
    // A previously joined socket must not receive messages after access is revoked.
    await Channel.updateOne({ _id: dm._id }, { $pull: { recipientIds: bob._id } });
    let leaked = false;
    const onLeak = () => { leaked = true; };
    sockets[1].on('message:update', onLeak);
    const revoked = await fetch(url + '/internal/publish', {
      method: 'POST', headers: { authorization: 'Bearer ' + internal, 'content-type': 'application/json' },
      body: JSON.stringify({ channelId: String(dm._id), event: 'message:update', data: { content: 'private' } })
    });
    assert.equal(revoked.status, 200);
    await sleep(100);
    sockets[1].off('message:update', onLeak);
    assert.equal(leaked, false);
    await Channel.updateOne({ _id: dm._id }, { $addToSet: { recipientIds: bob._id } });
    const incoming = event(sockets[1], 'call:incoming');
    const ring = await ack(sockets[0], 'call:ring', { channelId: String(dm._id), video: true });
    assert.equal(ring.ok, true);
    assert.equal((await incoming).callId, ring.callId);
    assert.equal((await ack(sockets[2], 'call:accept', { callId: ring.callId })).ok, false);
    const accepted = event(sockets[0], 'call:accepted');
    assert.equal((await ack(sockets[1], 'call:accept', { callId: ring.callId })).ok, true);
    assert.equal((await accepted).calleeId, String(bob._id));
    assert.equal((await ack(sockets[0], 'voice:join', { channelId: String(dm._id) })).ok, true);
    const joined = await ack(sockets[1], 'voice:join', { channelId: String(dm._id) });
    assert.equal(joined.peers[0].socketId, sockets[0].id);
    const signal = event(sockets[0], 'voice:signal');
    sockets[1].emit('voice:signal', { to: sockets[0].id, signal: { description: { type: 'offer' } } });
    assert.equal((await signal).from, sockets[1].id);
  } catch (error) {
    throw new Error(String(error) + '\nRealtime logs:\n' + logs);
  } finally {
    for (const socket of sockets) socket.disconnect();
    child.kill('SIGTERM');
    if (child.exitCode === null) await Promise.race([once(child, 'exit'), sleep(2000)]);
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    if (oldSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = oldSecret;
  }
});
