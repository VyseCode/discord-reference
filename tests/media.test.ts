import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { signMediaToken } from '../server/routes/media';

test('LiveKit tokens are signed and scoped to the requested room and permission', () => {
  const token = signMediaToken({
    key: 'key', secret: 'secret', userId: 'a'.repeat(24), name: 'Alice',
    channelId: 'b'.repeat(24), canPublish: false, identity: 'alice:session', now: 1000,
  });
  const [header, payload, signature] = token.split('.');
  assert.equal(signature, createHmac('sha256', 'secret').update(header + '.' + payload).digest('base64url'));
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  assert.equal(claims.iss, 'key');
  assert.equal(claims.sub, 'alice:session');
  assert.equal(claims.exp, 1090);
  assert.equal(claims.video.room, 'channel-' + 'b'.repeat(24));
  assert.equal(claims.video.canPublish, false);
  assert.equal(claims.video.canSubscribe, true);
  assert.equal(JSON.parse(claims.metadata).userId, 'a'.repeat(24));
});
