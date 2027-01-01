import { createHmac } from 'node:crypto';

function liveKitAdmin(channelId: string) {
  if (!process.env.LIVEKIT_URL) return null;
  if (!/^[a-f\d]{24}$/i.test(channelId)) throw new Error('Invalid channel ID');
  const url = process.env.LIVEKIT_INTERNAL_URL || process.env.LIVEKIT_URL;
  const key = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!url || !key || !secret) return null;
  const base = new URL(url.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:'));
  const room = 'channel-' + channelId;
  const now = Math.floor(Date.now() / 1000);
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url');
  const content = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({
    iss: key, sub: 'cordspace-admin', nbf: now - 5, exp: now + 60,
    video: { roomAdmin: true, room },
  });
  const token = content + '.' + createHmac('sha256', secret).update(content).digest('base64url');
  const call = async (method: string, body: object) => {
    const response = await fetch(new URL('/twirp/livekit.RoomService/' + method, base), {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
    if (response.status === 404 && method === 'ListParticipants') return {};
    if (!response.ok) throw new Error('LiveKit ' + method + ' failed (' + response.status + ')');
    return response.json() as Promise<any>;
  };
  const list = async (): Promise<{ identity?: string; permission?: { canPublish?: boolean } }[]> => {
    const result = await call('ListParticipants', { room });
    return result.participants || [];
  };
  return { room, call, list };
}

/** List signed user identities even when their Socket.IO connection is absent. */
export async function listLiveKitUsers(channelId: string): Promise<string[]> {
  const admin = liveKitAdmin(channelId);
  if (!admin) return [];
  const participants = await admin.list();
  return [...new Set(participants.map(p => p.identity?.split(':')[0])
    .filter((id): id is string => !!id && /^[a-f\d]{24}$/i.test(id)))];
}

/** Read current publish grants so listen-only users can remain connected. */
export async function listLiveKitParticipants(channelId: string): Promise<{ userId: string; canPublish: boolean }[]> {
  const admin = liveKitAdmin(channelId);
  if (!admin) return [];
  const participants = await admin.list();
  const users = new Map<string, boolean>();
  for (const participant of participants) {
    const userId = participant.identity?.split(':')[0];
    if (!userId || !/^[a-f\d]{24}$/i.test(userId)) continue;
    const canPublish = participant.permission ? participant.permission.canPublish === true : true;
    users.set(userId, (users.get(userId) || false) || canPublish);
  }
  return [...users].map(([userId, canPublish]) => ({ userId, canPublish }));
}

/** Revoke every LiveKit session for a user in a channel, including other tabs. */
export async function revokeLiveKitUser(channelId: string, userId: string) {
  if (!/^[a-f\d]{24}$/i.test(userId)) throw new Error('Invalid user ID');
  const admin = liveKitAdmin(channelId);
  if (!admin) return;
  const participants = await admin.list();
  await Promise.all(participants.filter(p => p.identity?.startsWith(userId + ':'))
    .map(p => admin.call('RemoveParticipant', { room: admin.room, identity: p.identity })));
}
