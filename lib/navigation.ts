/** Canonical in-app paths. IDs are MongoDB ObjectId strings, never user-provided URLs. */
export type UtilityPage = 'shop' | 'quests' | 'nitro' | 'discover' | 'notifications';
export type AppRoute =
  | { kind: 'root' }
  | { kind: 'home' }
  | { kind: 'auth'; mode: 'login' | 'register' }
  | { kind: 'dm'; channelId: string; messageId?: string }
  | { kind: 'guild'; guildId: string; channelId?: string; messageId?: string }
  | { kind: 'utility'; page: UtilityPage }
  | { kind: 'unknown'; pathname: string };

const idPattern = /^[a-f\d]{24}$/i;
const utilityPaths: Record<UtilityPage, string> = {
  shop: '/shop',
  quests: '/quest-home',
  nitro: '/nitro',
  discover: '/discover',
  notifications: '/notifications',
};

function id(value: string): string {
  if (!idPattern.test(value)) throw new Error('Invalid navigation ID');
  return value.toLowerCase();
}

export function homePath(): string {
  return '/channels/@me';
}

export function authPath(mode: 'login' | 'register'): string {
  return '/' + mode;
}

export function dmPath(channelId: string, messageId?: string): string {
  const base = homePath() + '/' + id(channelId);
  return messageId ? base + '/' + id(messageId) : base;
}

export function guildPath(guildId: string, channelId?: string, messageId?: string): string {
  if (messageId && !channelId) throw new Error('A message link requires a channel');
  const base = '/channels/' + id(guildId);
  return base + (channelId ? '/' + id(channelId) : '') + (messageId ? '/' + id(messageId) : '');
}

export function utilityPath(page: UtilityPage): string {
  return utilityPaths[page];
}

export function messagePath(guildId: string | null | undefined, channelId: string, messageId: string): string {
  return guildId ? guildPath(guildId, channelId, messageId) : dmPath(channelId, messageId);
}

/** Parse a pathname, not a full URL. Malformed encodings and extra segments are unknown. */
export function parseNavigation(pathname: string): AppRoute {
  const unknown: AppRoute = { kind: 'unknown', pathname };
  if (pathname === '/') return { kind: 'root' };
  if (!pathname.startsWith('/') || pathname.startsWith('//') || /[?#]/.test(pathname)) return unknown;
  // Accept a single trailing slash without accepting empty interior segments.
  const raw = pathname.replace(/\/$/, '').slice(1).split('/');
  if (raw.some(segment => !segment)) return unknown;
  let parts: string[];
  try { parts = raw.map(segment => decodeURIComponent(segment)); } catch { return unknown; }
  if (parts.some(segment => /[\/\\]/.test(segment))) return unknown;
  if (parts.length === 1) {
    if (parts[0] === 'login' || parts[0] === 'register') return { kind: 'auth', mode: parts[0] };
    const entry = (Object.entries(utilityPaths) as [UtilityPage, string][])
      .find(([, path]) => path === '/' + parts[0]);
    return entry ? { kind: 'utility', page: entry[0] } : unknown;
  }
  if (parts[0] !== 'channels') return unknown;
  const [, scope, channel, message] = parts;
  if (scope === '@me') {
    if (parts.length === 2) return { kind: 'home' };
    if (parts.length < 3 || parts.length > 4 || !idPattern.test(channel) || (message && !idPattern.test(message))) return unknown;
    return { kind: 'dm', channelId: id(channel), ...(message ? { messageId: id(message) } : {}) };
  }
  if (!idPattern.test(scope) || parts.length > 4 || (channel && !idPattern.test(channel)) ||
      (message && !idPattern.test(message))) return unknown;
  return { kind: 'guild', guildId: id(scope), ...(channel ? { channelId: id(channel) } : {}),
    ...(message ? { messageId: id(message) } : {}) };
}

export function navigationPath(route: AppRoute): string {
  switch (route.kind) {
    case 'root': return '/';
    case 'home': return homePath();
    case 'auth': return authPath(route.mode);
    case 'dm': return dmPath(route.channelId, route.messageId);
    case 'guild': return guildPath(route.guildId, route.channelId, route.messageId);
    case 'utility': return utilityPath(route.page);
    // Unknown paths are never used as navigation targets.
    case 'unknown': return '/';
  }
}

/** Accept only local, protected destinations after authentication. */
export function safeNavigationReturn(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[?#\\\\]/.test(value)) return null;
  const route = parseNavigation(value);
  return ['home', 'dm', 'guild', 'utility'].includes(route.kind) ? value : null;
}
