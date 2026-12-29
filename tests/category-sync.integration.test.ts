import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { HttpError } from '../server/http';

const uri = process.env.MONGODB_TEST_URI;

test('Category ACLs remain consistent across edits, moves, sync, deletion and views', { skip: !uri }, async () => {
  const match = uri!.match(/^(mongodb(?:\+srv)?):\/\//); // validate scheme before using the test URI
  assert.ok(match);
  const parts = uri!.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^?]*)?(\?.*)?$/);
  assert.ok(parts);
  const name = 'discord_test_' + randomUUID().replaceAll('-', '');
  process.env.MONGODB_URI = parts[1] + '/' + name + (parts[2] || '');
  // Never send test revalidation traffic to a developer's realtime process.
  process.env.REALTIME_INTERNAL_URL = 'http://127.0.0.1:1';
  const [{ handle: guilds, requireChannelAccess }, { handle: bootstrap }, { handle: search },
    { User, Guild, Role, Channel, Message }, { signToken }, { connectDB }] = await Promise.all([
    import('../server/routes/guilds'), import('../server/routes/bootstrap'), import('../server/routes/search'),
    import('../models'), import('../server/auth'), import('../server/db'),
  ]);
  const request = (path: string[], method: string, userId: string, body?: object, query = '') =>
    new Request('http://localhost/api/' + path.join('/') + query, {
      method, headers: { cookie: 'session=' + signToken(userId), 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const call = (path: string[], method: string, userId: string, body?: object) =>
    guilds(request(path, method, userId, body), path);
  const denied = (error: unknown) => error instanceof HttpError && [403, 404].includes(error.status);
  try {
    await connectDB();
    const [owner, reader, manager, staff] = await User.insertMany(
      ['owner', 'reader', 'manager', 'staff'].map(username => ({
        username, email: username + '@example.test', passwordHash: 'unused',
      })),
    );
    const [ownerId, readerId, managerId, staffId] = [owner, reader, manager, staff].map(u => String(u._id));
    const created = await (await call(['guilds'], 'POST', ownerId, { name: 'Categories' }))!.json();
    const guildId = String(created.guild._id);
    const everyone = String(created.roles[0]._id);
    await Guild.updateOne({ _id: guildId }, { $addToSet: { memberIds: { $each: [readerId, managerId, staffId] } } });
    const managerRole = await Role.create({
      guildId, name: 'Manager', position: 1, memberIds: [managerId],
      permissions: ['view_channel', 'read_history', 'manage_channels'],
    });
    const staffRole = await Role.create({
      guildId, name: 'Staff', position: 2, memberIds: [staffId], permissions: ['view_channel', 'read_history'],
    });
    const base = ['guilds', guildId, 'channels'];
    const createChannel = async (body: object) =>
      (await (await call(base, 'POST', ownerId, body))!.json());
    const patch = (channelId: string, body: object, actor = ownerId) =>
      call([...base, channelId], 'PATCH', actor, body);
    const privateCategory = await createChannel({ type: 'category', name: 'Private' });
    const publicCategory = await createChannel({ type: 'category', name: 'Public' });
    const privateId = String(privateCategory._id), publicId = String(publicCategory._id);
    const privateAcl = [
      { type: 'role', id: everyone, deny: ['view_channel'], allow: [] },
      { type: 'role', id: String(managerRole._id), deny: [], allow: ['view_channel'] },
      { type: 'role', id: String(staffRole._id), deny: [], allow: ['view_channel'] },
    ];
    await patch(privateId, { permissionOverwrites: privateAcl });
    const child = await createChannel({ type: 'text', name: 'secret', parentId: privateId });
    const childId = String(child._id);

    const visible = async (userId: string) => {
      const path = ['bootstrap'];
      const response = await bootstrap(request(path, 'GET', userId), path);
      assert.ok(response);
      return (await response.json()).channels.map((c: any) => String(c._id)) as string[];
    };
    assert.equal((await visible(readerId)).includes(childId), false);
    assert.equal((await visible(staffId)).includes(childId), true);
    await assert.rejects(requireChannelAccess(childId, readerId), denied);
    await requireChannelAccess(childId, staffId);
    await Message.create({ channelId: childId, authorId: ownerId, content: 'secretquasar' });
    await Message.init();
    const searchPath = ['search'];
    const find = async (userId: string) => (await search(request(searchPath, 'GET', userId, undefined,
      '?q=secretquasar&channelId=' + childId), searchPath))!.json();
    assert.equal((await find(readerId)).messages.length, 0);
    assert.equal((await find(staffId)).messages.length, 1);

    // Manage Channels does not authorize rewriting a private channel's ACL.
    await patch(childId, { name: 'renamed' }, managerId);
    await assert.rejects(patch(childId, { permissionOverwrites: [] }, managerId), denied);
    await assert.rejects(patch(childId, { permissionsSynced: false }, managerId), denied);

    // Removing an existing deny can grant a permission just as surely as
    // adding an allow. A role manager cannot remove denies for rights they lack.
    await Role.updateOne({ _id: managerRole._id }, { $addToSet: { permissions: 'manage_roles' } });
    const guardedAcl = privateAcl.map((entry, i) => i === 0
      ? { ...entry, deny: [...entry.deny, 'manage_messages'] } : entry);
    await patch(privateId, { permissionOverwrites: guardedAcl });
    await assert.rejects(patch(privateId, { permissionOverwrites: [] }, managerId), denied);
    await assert.rejects(patch(childId, { permissionOverwrites: [] }, managerId), denied);

    await patch(childId, { permissionsSynced: false, permissionOverwrites: [] });
    await requireChannelAccess(childId, readerId);
    await patch(childId, { permissionsSynced: true });
    await assert.rejects(requireChannelAccess(childId, readerId), denied);
    await patch(childId, { parentId: publicId });
    await requireChannelAccess(childId, readerId);
    await patch(childId, { parentId: privateId });
    await assert.rejects(requireChannelAccess(childId, readerId), denied);

    // Deleting a category keeps children and freezes their effective ACL.
    await call([...base, privateId], 'DELETE', ownerId);
    const after: any = await Channel.findById(childId).lean();
    assert.ok(after);
    assert.ok(!after.parentId);
    assert.equal(after.permissionsSynced, false);
    await assert.rejects(requireChannelAccess(childId, readerId), denied);
    await requireChannelAccess(childId, staffId);
    assert.equal((await visible(readerId)).includes(childId), false);
    assert.equal((await find(readerId)).messages.length, 0);
  } finally {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
