/** Best-effort invalidation across all sessions of both participants. */
export async function publishSocialUpdate(userIds: string[]) {
  const secret = process.env.REALTIME_INTERNAL_SECRET || process.env.AUTH_SECRET || process.env.JWT_SECRET ||
    (process.env.NODE_ENV === 'production' ? '' : 'discord-clone-development-only-secret');
  if (!secret) return;
  const base = process.env.REALTIME_INTERNAL_URL || process.env.NEXT_PUBLIC_SOCKET_URL || 'http://localhost:3001';
  try {
    await fetch(base.replace(/\/$/, '') + '/internal/social', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
      body: JSON.stringify({ userIds: [...new Set(userIds)] }),
      signal: AbortSignal.timeout(1200),
      cache: 'no-store',
    });
  } catch {
    // The next bootstrap still loads the persisted relationship state.
  }
}
