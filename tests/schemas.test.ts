import assert from "node:assert/strict";
import test from "node:test";
import {
  channelCreateSchema,
  inviteJoinSchema,
  loginSchema,
  messageCreateSchema,
  registerSchema,
  serverCreateSchema,
} from "../src/lib/schemas";
import { hasPermission } from "../src/lib/permissions";

const oid = "0123456789abcdef01234567";

test("register requires a valid username and 8+ char password", () => {
  assert.equal(
    registerSchema.safeParse({ username: "nova_dev", email: "nova@demo.test", password: "demo12345" }).success,
    true,
  );
  assert.equal(
    registerSchema.safeParse({ username: "bad name!", email: "nova@demo.test", password: "demo12345" }).success,
    false,
  );
  assert.equal(
    registerSchema.safeParse({ username: "nova_dev", email: "nova@demo.test", password: "short" }).success,
    false,
  );
});

test("login schema accepts email + password", () => {
  assert.equal(loginSchema.safeParse({ email: "nova@demo.test", password: "x" }).success, true);
  assert.equal(loginSchema.safeParse({ email: "not-an-email", password: "x" }).success, false);
});

test("server create defaults icon color and discoverable", () => {
  const parsed = serverCreateSchema.parse({ name: "Nova Devs" });
  assert.equal(parsed.iconColor, "#5865F2");
  assert.equal(parsed.discoverable, false);
  assert.equal(serverCreateSchema.safeParse({ name: "x" }).success, false);
});

test("channel create validates type and slowmode bounds", () => {
  assert.equal(
    channelCreateSchema.safeParse({ serverId: oid, type: "voice", name: "Lounge" }).success,
    true,
  );
  assert.equal(
    channelCreateSchema.safeParse({ serverId: oid, type: "bogus", name: "Lounge" }).success,
    false,
  );
  assert.equal(
    channelCreateSchema.safeParse({ serverId: oid, type: "text", name: "general", slowmodeSeconds: 999999 }).success,
    false,
  );
});

test("message create requires non-empty content within limits", () => {
  assert.equal(messageCreateSchema.safeParse({ channelId: oid, content: "hello" }).success, true);
  assert.equal(messageCreateSchema.safeParse({ channelId: oid, content: "   " }).success, false);
  assert.equal(messageCreateSchema.safeParse({ channelId: oid, content: "x".repeat(4001) }).success, false);
});

test("invite join requires a plausible code", () => {
  assert.equal(inviteJoinSchema.safeParse({ code: "novadev1" }).success, true);
  assert.equal(inviteJoinSchema.safeParse({ code: "ab" }).success, false);
});

test("ADMINISTRATOR implies every permission", () => {
  assert.equal(hasPermission(["ADMINISTRATOR"], "MANAGE_ROLES"), true);
  assert.equal(hasPermission(["VIEW_CHANNEL"], "MANAGE_ROLES"), false);
  assert.equal(hasPermission(["VIEW_CHANNEL", "SEND_MESSAGES"], "SEND_MESSAGES"), true);
});
