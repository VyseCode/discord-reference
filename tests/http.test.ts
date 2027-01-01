import test from 'node:test';
import assert from 'node:assert/strict';
import { HttpError, fail, json, readJson, requireUser } from '../server/http';

test('JSON responses are non-cacheable and preserve status and headers', async () => {
  const response = json({ ok: true }, 201, { 'X-Test': 'yes' });
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('x-test'), 'yes');
  assert.deepEqual(await response.json(), { ok: true });
});

test('readJson rejects invalid JSON, arrays and null', async () => {
  const request = (body: string) => new Request('http://localhost', { method: 'POST', body });
  for (const body of ['{', 'null', '[]', '"string"']) {
    await assert.rejects(readJson(request(body)), (error: unknown) => error instanceof HttpError && error.status === 400);
  }
  assert.deepEqual(await readJson(request('{"content":"hello"}')), { content: 'hello' });
});

test('unauthenticated requests fail before touching the database', async () => {
  await assert.rejects(requireUser(new Request('http://localhost')), (error: unknown) => error instanceof HttpError && error.status === 401);
  assert.throws(() => fail('denied', 403), (error: unknown) => error instanceof HttpError && error.status === 403);
});
