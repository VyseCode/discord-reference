import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  signToken, verifyToken, verifyTokenPayload, sessionCookie, tokenFromRequest,
  hashPassword, verifyPassword, publicUser,
} from '../server/auth';

const id = '0123456789abcdef01234567';

test('signed session tokens round-trip and reject tampering', () => {
  const token = signToken(id);
  assert.equal(verifyToken(token), id);
  assert.ok(verifyTokenPayload(token)!.issuedAt <= Date.now());
  const [header, payload, signature] = token.split('.');
  const changed = Buffer.from(JSON.stringify({ sub: 'abcdefabcdefabcdefabcdef' })).toString('base64url');
  assert.equal(verifyToken([header, changed, signature].join('.')), null);
  assert.equal(verifyToken([header, payload, 'invalid'].join('.')), null);
  assert.equal(verifyToken('malformed'), null);
});

test('expired and malformed signed claims are rejected', () => {
  const previous = process.env.AUTH_SECRET;
  process.env.AUTH_SECRET = 'test-only-secret';
  try {
    const header = Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
    const sign = (claims: object) => {
      const data = header + '.' + Buffer.from(JSON.stringify(claims)).toString('base64url');
      return data + '.' + createHmac('sha256', 'test-only-secret').update(data).digest('base64url');
    };
    assert.equal(verifyToken(sign({ sub: id, exp: 1, issuedAt: 1 })), null);
    assert.equal(verifyToken(sign({ sub: 'invalid', exp: 9999999999, issuedAt: 1 })), null);
    assert.equal(verifyToken(sign({ sub: id, exp: 9999999999 })), null);
  } finally {
    if (previous === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = previous;
  }
});

test('session cookie is HttpOnly and cookie parsing ignores unrelated fields', () => {
  const token = signToken(id);
  const cookie = sessionCookie(token);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\//);
  const request = new Request('http://localhost', { headers: { cookie: 'theme=dark; session=' + token + '; other=1' } });
  assert.equal(tokenFromRequest(request), token);
  assert.equal(tokenFromRequest(new Request('http://localhost')), null);
});

test('password hashing verifies the correct password only', async () => {
  const hash = await hashPassword('correct horse battery staple');
  assert.notEqual(hash, 'correct horse battery staple');
  assert.equal(await verifyPassword('correct horse battery staple', hash), true);
  assert.equal(await verifyPassword('wrong password', hash), false);
  assert.equal(await verifyPassword('anything', 'invalid hash'), false);
});

test('public profiles do not expose credentials or email', () => {
  const profile = publicUser({ _id: id, username: 'alex', email: 'private@example.test', passwordHash: 'secret',
    banner: 'https://example.test/banner.png', settings: { privatePreference: true, rewards: { equippedBadge: 'spark-badge' } } });
  assert.equal(profile._id, id);
  assert.equal(profile.displayName, 'alex');
  assert.equal('passwordHash' in profile, false);
  assert.equal('email' in profile, false);
  assert.equal(profile.banner, 'https://example.test/banner.png');
  assert.equal(profile.rewardBadge, 'spark-badge');
  assert.equal('settings' in profile, false);
});
