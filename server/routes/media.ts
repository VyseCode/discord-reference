import { createHmac, randomUUID } from 'node:crypto';
import { requireUser, readJson, json, fail, HttpError } from '../http';
import { requireChannelAccess } from './guilds';

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** LiveKit accepts standard HS256 access tokens with video grants. */
export function signMediaToken(options: {
  key: string; secret: string; userId: string; name: string; channelId: string; canPublish: boolean;
  identity?: string; now?: number;
}) {
  const now = options.now ?? Math.floor(Date.now() / 1000);
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({
    iss: options.key, sub: options.identity || `${options.userId}:${randomUUID()}`,
    name: options.name, metadata: JSON.stringify({ userId: options.userId }),
    nbf: now - 5, exp: now + 90,
    video: {
      roomJoin: true, room: `channel-${options.channelId}`,
      canPublish: options.canPublish, canSubscribe: true, canPublishData: false,
    },
  });
  const signature = createHmac('sha256', options.secret).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== 'media' || path[1] !== 'token' || path.length !== 2 || request.method !== 'POST') return null;
  const user: any = await requireUser(request);
  const { channelId } = await readJson(request);
  if (typeof channelId !== 'string' || !/^[a-f\d]{24}$/i.test(channelId)) return fail('Invalid channel ID');
  const channel = await requireChannelAccess(channelId, String(user._id), 'connect');
  if (!['voice', 'dm', 'group'].includes(channel.type)) return fail('Not a voice channel', 400);
  let canPublish = true;
  try {
    await requireChannelAccess(channelId, String(user._id), 'speak');
  } catch (error) {
    if (error instanceof HttpError && error.status === 403) canPublish = false;
    else throw error;
  }
  const url = process.env.LIVEKIT_URL;
  const key = process.env.LIVEKIT_API_KEY;
  const secret = process.env.LIVEKIT_API_SECRET;
  if (!url) return json({ mode: 'mesh', canPublish });
  if (!key || !secret) return fail('LiveKit configuration is incomplete', 503);
  try {
    const parsed = new URL(url);
    if (!['ws:', 'wss:', 'http:', 'https:'].includes(parsed.protocol)) throw new Error();
  } catch { return fail('Invalid LiveKit URL', 503); }
  const token = signMediaToken({
    key, secret, userId: String(user._id), name: user.displayName || user.username,
    channelId, canPublish,
  });
  return json({ mode: 'sfu', url, token, canPublish });
}
