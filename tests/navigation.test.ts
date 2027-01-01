import test from 'node:test';
import assert from 'node:assert/strict';
import { authPath, dmPath, guildPath, homePath, messagePath, navigationPath, parseNavigation, safeNavigationReturn, utilityPath } from '../lib/navigation';

const guild = '0123456789abcdef01234567';
const channel = '1123456789abcdef01234567';
const message = '2123456789abcdef01234567';

test('routes round-trip for home, DMs, guilds and message links', () => {
  assert.equal(homePath(), '/channels/@me');
  assert.deepEqual(parseNavigation('/'), { kind: 'root' });
  assert.deepEqual(parseNavigation(homePath()), { kind: 'home' });
  assert.deepEqual(parseNavigation(dmPath(channel)), { kind: 'dm', channelId: channel });
  assert.deepEqual(parseNavigation(messagePath(null, channel, message)), { kind: 'dm', channelId: channel, messageId: message });
  assert.deepEqual(parseNavigation(guildPath(guild)), { kind: 'guild', guildId: guild });
  const route = { kind: 'guild' as const, guildId: guild, channelId: channel, messageId: message };
  assert.deepEqual(parseNavigation(navigationPath(route)), route);
  assert.equal(messagePath(guild, channel, message), guildPath(guild, channel, message));
});

test('utility routes have stable canonical URLs', () => {
  const pages = ['shop', 'quests', 'nitro', 'discover', 'notifications'] as const;
  assert.equal(utilityPath('quests'), '/quest-home');
  for (const page of pages) assert.deepEqual(parseNavigation(utilityPath(page)), { kind: 'utility', page });
});

test('authentication paths round-trip', () => {
  for (const mode of ['login', 'register'] as const) {
    assert.equal(navigationPath({ kind: 'auth', mode }), authPath(mode));
    assert.deepEqual(parseNavigation(authPath(mode)), { kind: 'auth', mode });
  }
});

test('rejects malformed, ambiguous, unsafe and non-app paths', () => {
  for (const path of ['', '//evil.example', '/channels', '/channels//x', '/channels/@me/not-an-id',
    '/channels/@me/%2Fbad', '/channels/%zz', '/channels/@me/../', '/shop/extra', '/shop?x=1',
    '/channels/' + guild + '/' + channel + '/' + message + '/extra', '/settings']) {
    assert.equal(parseNavigation(path).kind, 'unknown', path);
  }
  assert.equal(navigationPath({ kind: 'unknown', pathname: '//evil.example' }), '/');
  assert.throws(() => dmPath('../bad'));
  assert.throws(() => guildPath(guild, undefined, message));
});

test('accepts encoded @me, uppercase IDs and a trailing slash', () => {
  assert.deepEqual(parseNavigation('/channels/%40me/' + channel.toUpperCase() + '/'), { kind: 'dm', channelId: channel });
});

test('authentication return targets stay within protected app routes', () => {
  for (const path of [homePath(), dmPath(channel, message), guildPath(guild, channel), '/shop']) {
    assert.equal(safeNavigationReturn(path), path);
  }
  for (const path of [null, '/', '/login', '/register', '//evil.example', 'https://evil.example',
    '/channels/%2F%2Fevil', '/shop?redirect=evil', '/shop#fragment', '/\\evil.example']) {
    assert.equal(safeNavigationReturn(path), null);
  }
});
