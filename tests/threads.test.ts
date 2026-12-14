import assert from "node:assert/strict";
import test from "node:test";
import { threadArchiveSchema, threadCreateSchema } from "../src/lib/schemas";

const oid = "0123456789abcdef01234567";

test("thread create requires a parent channel id and a name", () => {
  assert.equal(threadCreateSchema.safeParse({ channelId: oid, name: "Deploy checklist" }).success, true);
  assert.equal(threadCreateSchema.safeParse({ channelId: oid, name: "   " }).success, false);
  assert.equal(threadCreateSchema.safeParse({ channelId: "not-an-id", name: "x" }).success, false);
  assert.equal(threadCreateSchema.safeParse({ channelId: oid, name: "x".repeat(101) }).success, false);
  // Strict: unknown keys (e.g. trying to smuggle a serverId) are rejected.
  assert.equal(threadCreateSchema.safeParse({ channelId: oid, name: "x", serverId: oid }).success, false);
});

test("thread archive schema requires an explicit boolean", () => {
  assert.equal(threadArchiveSchema.safeParse({ archived: true }).success, true);
  assert.equal(threadArchiveSchema.safeParse({ archived: false }).success, true);
  assert.equal(threadArchiveSchema.safeParse({}).success, false);
  assert.equal(threadArchiveSchema.safeParse({ archived: "yes" }).success, false);
});
