import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { HttpError } from "../server/http";

const uri = process.env.MONGODB_TEST_URI;
test("Messages: stable cursors, replies, pins and owned uploads", { skip: !uri }, async () => {
  const name = "discord_test_" + randomUUID().replaceAll("-", "");
  const match = uri!.match(/^(mongodb(?:\+srv)?:\/\/[^/]+)(?:\/[^?]*)?(\?.*)?$/);
  assert.ok(match);
  process.env.MONGODB_URI = match[1] + "/" + name + (match[2] || "");
  const [{ handle: auth }, { handle: guilds }, { handle: messages }, { handle: uploads }] = await Promise.all([
    import("../server/routes/auth"), import("../server/routes/guilds"),
    import("../server/routes/messages"), import("../server/routes/uploads"),
  ]);
  const request = (path: string, method: string, body?: unknown, cookie?: string) =>
    new Request("http://localhost/api/" + path, {
      method,
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  try {
    const registration = await auth(request("auth/register", "POST", {
      username: "tester", email: "tester@example.test", password: "test-password-123",
    }), ["auth", "register"]);
    assert.equal(registration?.status, 201);
    const cookie = registration!.headers.get("set-cookie")!.split(";")[0];
    const creation = await guilds(request("guilds", "POST", { name: "Messages" }, cookie), ["guilds"]);
    const { channels } = await creation!.json();
    const channelId = channels.find((c: any) => c.type === "text")._id;
    const path = ["channels", channelId, "messages"];
    const call = (method: string, body?: unknown, query = "") =>
      messages(request(path.join("/") + query, method, body, cookie), path);

    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      const response = await call("POST", { content: "Message " + i, ...(i ? { replyToId: ids[i - 1] } : {}) });
      assert.equal(response?.status, 201);
      ids.push((await response!.json()).message._id);
    }
    const page = await (await call("GET", undefined, "?limit=2"))!.json();
    assert.equal(page.hasMore, true);
    assert.deepEqual(page.messages.map((m: any) => m._id), ids.slice(2));
    assert.equal(page.messages[0].replyTo._id, ids[1]);
    assert.equal(page.messages[0].replyTo.author.username, "tester");
    const previous = await (await call("GET", undefined, "?limit=2&before=" + ids[2]))!.json();
    assert.equal(previous.hasMore, false);
    assert.deepEqual(previous.messages.map((m: any) => m._id), ids.slice(0, 2));

    const pinPath = ["messages", ids[0], "pin"];
    const pinned = await messages(request(pinPath.join("/"), "POST", {}, cookie), pinPath);
    assert.equal((await pinned!.json()).message.pinned, true);
    const pinsPath = ["channels", channelId, "pins"];
    const pins = await messages(request(pinsPath.join("/"), "GET", undefined, cookie), pinsPath);
    assert.equal((await pins!.json()).messages[0]._id, ids[0]);

    const form = new FormData();
    form.append("channelId", channelId);
    form.append("file", new Blob(["hello"], { type: "text/plain" }), "hello.txt");
    const uploaded = await uploads(new Request("http://localhost/api/uploads", {
      method: "POST", headers: { cookie }, body: form,
    }), ["uploads"]);
    assert.equal(uploaded?.status, 201);
    const file = await uploaded!.json();
    const attached = await call("POST", { content: "", attachments: [{ url: file.url, name: file.filename }] });
    assert.equal(attached?.status, 201);
    assert.equal((await attached!.json()).message.attachments[0].name, "hello.txt");
    await assert.rejects(call("POST", { attachments: [{ url: "/api/uploads/000000000000000000000001" }] }),
      (error: unknown) => error instanceof HttpError && error.status === 403);
  } finally {
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === name) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
