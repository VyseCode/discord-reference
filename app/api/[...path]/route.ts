import { HttpError, json } from '../../../server/http';
import { handle as auth } from '../../../server/routes/auth';
import { handle as bootstrap } from '../../../server/routes/bootstrap';
import { handle as guilds } from '../../../server/routes/guilds';
import { handle as members } from '../../../server/routes/members';
import { handle as emoji } from '../../../server/routes/emoji';
import { handle as moderation } from '../../../server/routes/moderation';
import { handle as messages } from '../../../server/routes/messages';
import { handle as social } from '../../../server/routes/social';
import { handle as settings } from '../../../server/routes/settings';
import { handle as readstate } from '../../../server/routes/readstate';
import { handle as search } from '../../../server/routes/search';
import { handle as rewards } from '../../../server/routes/rewards';
import { handle as media } from '../../../server/routes/media';
import { handle as forums } from '../../../server/routes/forums';
import { handle as uploads } from '../../../server/routes/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const handlers = [auth, bootstrap, members, emoji, moderation, guilds, messages, social, settings, readstate, search, forums, media, rewards, uploads];

async function dispatch(request: Request, context: { params: Promise<{ path: string[] }> }) {
  try {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const origin = request.headers.get('origin');
      const site = request.headers.get('sec-fetch-site');
      const expected = new URL(process.env.APP_URL || request.url).origin;
      if (site === 'cross-site' || (origin && origin !== expected)) return json({ error: 'Cross-origin request rejected' }, 403);
    }
    const { path } = await context.params;
    if (path.length === 1 && path[0] === 'health' && request.method === 'GET') return json({ ok: true });
    for (const handler of handlers) {
      const response = await handler(request, path);
      if (response) return response;
    }
    return json({ error: 'Endpoint not found' }, 404);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error('API request failed', error);
    return json({ error: 'An internal error occurred' }, 500);
  }
}
export { dispatch as GET, dispatch as POST, dispatch as PATCH, dispatch as PUT, dispatch as DELETE, dispatch as HEAD };
