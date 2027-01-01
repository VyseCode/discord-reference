import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { io, type Socket } from 'socket.io-client';
import { User, Guild, Channel, Role, Relationship } from '../models';
import { signToken } from '../server/auth';

const uri = process.env.REALTIME_TEST_MONGODB_URI;
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No port');
  await new Promise<void>(resolve => server.close(() => resolve()));
  return address.port;
}
function event(socket: Socket, name: string) {
  return new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => { socket.off(name, listener); reject(new Error('Timeout: ' + name)); }, 5000);
    const listener = (value: unknown) => { clearTimeout(timer); resolve(value); };
    socket.once(name, listener);
  });
}
function rosterEvent(socket: Socket, channelId: string, matches: (peers: any[]) => boolean) {
  return new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => { socket.off('voice:roster', listener); reject(new Error('Timeout: matching voice roster')); }, 5000);
    const listener = (value: any) => {
      if (value.channelId !== channelId || !matches(value.peers)) return;
      clearTimeout(timer); socket.off('voice:roster', listener); resolve(value);
    };
    socket.on('voice:roster', listener);
  });
}
function ack(socket: Socket, name: string, data: unknown): Promise<any> {
  return new Promise((resolve, reject) => {
    socket.timeout(5000).emit(name, data, (error: Error | null, result: unknown) => error ? reject(error) : resolve(result));
  });
}

test('voice roster respects guild and channel access and tracks live membership', { skip: !uri, timeout: 30000 }, async () => {
  const match = uri!.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^?]*)?(\?.*)?$/);
  assert.ok(match);
  const database = 'cordspace_voice_test_' + randomBytes(8).toString('hex');
  const dbUri = match[1] + '/' + database + (match[2] || '');
  const port = await freePort(), url = 'http://127.0.0.1:' + port;
  const secret = randomBytes(32).toString('hex');
  const oldSecret = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = secret;
  const child = spawn(process.execPath, ['--import', 'tsx', 'server/realtime.ts'], {
    env: { ...process.env, MONGODB_URI: dbUri, AUTH_SECRET: secret, REALTIME_INTERNAL_SECRET: secret,
      REALTIME_PORT: String(port), REALTIME_ALLOWED_ORIGINS: 'http://localhost:3000', REDIS_URL: '', LIVEKIT_URL: '', LIVEKIT_INTERNAL_URL: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  child.stderr?.on('data', chunk => { logs += chunk; });
  const sockets: Socket[] = [];
  try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error('Server exited: ' + logs);
      try { if ((await fetch(url + '/health')).ok) { ready = true; break; } } catch { /* starting */ }
      await sleep(100);
    }
    assert.ok(ready, 'server ready');
    await mongoose.connect(dbUri);
    const [owner, member, observer, outsider] = await User.insertMany(['owner', 'member', 'observer', 'outsider'].map(username => ({
      username, email: username + '@example.test', passwordHash: 'secret-hash',
    })));
    const guild: any = await Guild.create({ name: 'Voice test', ownerId: owner._id, memberIds: [owner._id, member._id, observer._id] });
    const role: any = await Role.create({ guildId: guild._id, name: '@everyone', permissions: ['view_channel', 'connect', 'speak'] });
    await Guild.updateOne({ _id: guild._id }, { defaultRoleId: role._id });
    const general: any = await Channel.create({ guildId: guild._id, type: 'voice', name: 'General' });
    const privateCategory: any = await Channel.create({ guildId: guild._id, type: 'category', name: 'Private category',
      permissionOverwrites: [member, observer].map(user => ({ id: user._id, type: 'user', deny: ['view_channel'], allow: [] })) });
    const privateChannel: any = await Channel.create({ guildId: guild._id, type: 'voice', name: 'Private',
      parentId: privateCategory._id, permissionsSynced: true });
    for (const user of [owner, member, observer, outsider]) {
      const socket = io(url, { autoConnect: false, forceNew: true, transports: ['websocket'],
        extraHeaders: { Cookie: 'session=' + signToken(String(user._id)) } });
      sockets.push(socket);
      const connected = event(socket, 'connect');
      socket.connect(); await connected;
    }
    const guildId = String(guild._id), generalId = String(general._id), privateId = String(privateChannel._id);
    const ownerWatch = await ack(sockets[0], 'voice:watch', { guildId });
    const memberWatch = await ack(sockets[1], 'voice:watch', { guildId });
    assert.equal(ownerWatch.ok, true);
    assert.deepEqual(Object.keys(ownerWatch.channels).sort(), [generalId, privateId].sort());
    assert.equal(memberWatch.ok, true);
    assert.deepEqual(Object.keys(memberWatch.channels), [generalId]);
    assert.equal((await ack(sockets[3], 'voice:watch', { guildId })).ok, false);
    let privateLeak = false;
    const onRoster = (v: any) => { if (v.channelId === privateId) privateLeak = true; };
    sockets[1].on('voice:roster', onRoster);
    // Friendship does not disclose voice activity in a private channel.
    await Relationship.create({ userId: owner._id, recipientId: observer._id, type: 'friend' });
    const privateUpdate = event(sockets[0], 'voice:roster');
    assert.equal((await ack(sockets[0], 'voice:join', { channelId: privateId })).ok, true);
    const priv = await privateUpdate;
    assert.equal(priv.channelId, privateId);
    assert.equal(priv.peers[0].user.username, 'owner');
    assert.equal(priv.peers[0].user.email, undefined);
    assert.equal(priv.peers[0].user.passwordHash, undefined);
    await sleep(150);
    assert.equal(privateLeak, false);
    assert.deepEqual(await ack(sockets[2], 'voice:activity', {}), { ok: true, activities: {} });
    await Relationship.deleteOne({ userId: owner._id, recipientId: observer._id, type: 'friend' });
    sockets[1].off('voice:roster', onRoster);
    const nonFriendActivity = event(sockets[1], 'presence:update');
    const joined = event(sockets[1], 'voice:roster');
    assert.equal((await ack(sockets[0], 'voice:join', { channelId: generalId })).ok, true);
    const update = await joined;
    assert.equal(update.channelId, generalId);
    assert.equal(update.peers[0].userId, String(owner._id));
    const hiddenActivity = await nonFriendActivity;
    assert.equal(hiddenActivity.activity, null, 'shared server members who are not friends do not receive voice activity');
    await Relationship.create({ userId: owner._id, recipientId: observer._id, type: 'friend' });
    const friendActivity = event(sockets[2], 'presence:update');
    const social = await fetch(url + '/internal/social', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
      body: JSON.stringify({ userIds: [String(owner._id), String(observer._id)] }),
    });
    assert.equal(social.status, 200);
    const visibleActivity = await friendActivity;
    assert.equal(visibleActivity.activity?.type, 'voice');
    assert.equal(visibleActivity.activity?.guildId, guildId);
    assert.equal(visibleActivity.activity?.channelId, generalId);
    assert.equal(visibleActivity.activity?.channelName, general.name);
    const state = event(sockets[1], 'voice:roster');
    sockets[0].emit('voice:state', { muted: true });
    assert.equal((await state).peers[0].muted, true);
    const initial = await ack(sockets[1], 'voice:watch', { guildId });
    assert.equal(initial.channels[generalId][0].muted, true);
    // An observer who has not joined voice sees people already connected.
    // Subsequent joins and leaves reach both observers without joining voice.
    const lateWatch = await ack(sockets[2], 'voice:watch', { guildId });
    assert.equal(lateWatch.channels[generalId][0].userId, String(owner._id));
    const bothMember = rosterEvent(sockets[1], generalId, peers => peers.length === 2);
    const bothObserver = rosterEvent(sockets[2], generalId, peers => peers.length === 2);
    assert.equal((await ack(sockets[1], 'voice:join', { channelId: generalId })).ok, true);
    assert.equal((await bothMember).peers.length, 2);
    assert.deepEqual(new Set((await bothObserver).peers.map((p: any) => p.userId)), new Set([String(owner._id), String(member._id)]));
    const memberLeft = rosterEvent(sockets[2], generalId, peers => peers.length === 1 && peers[0].userId === String(owner._id));
    sockets[1].emit('voice:leave');
    await memberLeft;
    // A fresh socket must receive the existing roster without a join event.
    sockets[2].disconnect();
    const reconnected = event(sockets[2], 'connect');
    sockets[2].connect(); await reconnected;
    const snapshot = await ack(sockets[2], 'voice:activity', {});
    assert.deepEqual(snapshot, { ok: true, activities: { [String(owner._id)]: visibleActivity.activity } });
    assert.deepEqual(await ack(sockets[1], 'voice:activity', {}), { ok: true, activities: {} });
    const reconnectWatch = await ack(sockets[2], 'voice:watch', { guildId });
    assert.equal(reconnectWatch.channels[generalId][0].userId, String(owner._id));
    const left = event(sockets[1], 'voice:roster');
    const activityCleared = event(sockets[2], 'presence:update');
    sockets[0].emit('voice:leave');
    assert.deepEqual((await left).peers, []);
    assert.equal((await activityCleared).activity, null, 'friends receive activity removal when the voice session ends');
    await Channel.updateOne({ _id: generalId }, {
      permissionOverwrites: [{ id: member._id, type: 'user', deny: ['view_channel'], allow: [] }],
    });
    const reset = event(sockets[1], 'voice:roster-reset');
    const firstChannelsChanged = event(sockets[1], 'guild:channels-updated');
    const response = await fetch(url + '/internal/revalidate', { method: 'POST',
      headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' }, body: JSON.stringify({ guildId }) });
    assert.equal(response.status, 200);
    assert.deepEqual((await reset).channels, {});
    assert.deepEqual(await firstChannelsChanged, { guildId });
    // Category permission changes propagate to synced voice-channel rosters.
    const categoryReset = event(sockets[1], 'voice:roster-reset');
    const memberChannelsChanged = event(sockets[1], 'guild:channels-updated');
    const observerChannelsChanged = event(sockets[2], 'guild:channels-updated');
    let outsiderNotified = false;
    sockets[3].on('guild:channels-updated', () => { outsiderNotified = true; });
    await Channel.updateOne({ _id: privateCategory._id }, { permissionOverwrites: [] });
    await fetch(url + '/internal/revalidate', { method: 'POST',
      headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' }, body: JSON.stringify({ guildId }) });
    assert.deepEqual(Object.keys((await categoryReset).channels), [privateId]);
    assert.deepEqual(await memberChannelsChanged, { guildId });
    assert.deepEqual(await observerChannelsChanged, { guildId });
    assert.equal(outsiderNotified, false);
    const ended = event(sockets[1], 'voice:watch-ended');
    let revokedNotified = false;
    sockets[1].on('guild:channels-updated', () => { revokedNotified = true; });
    await Guild.updateOne({ _id: guildId }, { $pull: { memberIds: member._id } });
    await fetch(url + '/internal/revalidate', { method: 'POST',
      headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' }, body: JSON.stringify({ guildId }) });
    assert.equal((await ended).guildId, guildId);
    await sleep(150);
    assert.equal(revokedNotified, false);
  } catch (error) {
    throw new Error(String(error) + '\nRealtime logs: ' + logs);
  } finally {
    for (const socket of sockets) socket.disconnect();
    child.kill('SIGTERM');
    if (child.exitCode === null) await Promise.race([once(child, 'exit'), sleep(2000)]);
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === database) {
      await mongoose.connection.dropDatabase(); await mongoose.disconnect();
    }
    if (oldSecret === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = oldSecret;
  }
});
