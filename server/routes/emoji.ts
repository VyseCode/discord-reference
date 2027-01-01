import mongoose, { Schema } from "mongoose";
import { Guild, Role } from "../../models";
import { connectDB } from "../db";
import { fail, json, readJson, requireUser } from "../http";

const MAX_IMAGE_BYTES = 256 * 1024;
const MAX_BODY_BYTES = 360 * 1024;
const MAX_EMOJI = 50;
const validId = (id: string) => /^[a-f\d]{24}$/i.test(id);

const emojiSchema = new Schema({
  guildId: { type: Schema.Types.ObjectId, ref: "Guild", required: true },
  creatorId: { type: Schema.Types.ObjectId, ref: "User", required: true },
  name: { type: String, required: true, minlength: 2, maxlength: 32 },
  data: { type: String, required: true, maxlength: MAX_BODY_BYTES },
  animated: { type: Boolean, default: false },
}, { timestamps: true });
emojiSchema.index({ guildId: 1, name: 1 }, { unique: true });
const Emoji = mongoose.models.GuildEmoji ?? mongoose.model("GuildEmoji", emojiSchema);

async function readLimitedJson(request: Request): Promise<Record<string, any>> {
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) fail("Emoji is too large", 413);
  if (!request.body) fail("Missing body");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        await reader.cancel();
        fail("Emoji is too large", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return readJson(new Request("http://localhost", {
    method: "POST",
    body: Buffer.concat(chunks),
    headers: { "content-type": "application/json" },
  }));
}

function checkImage(value: unknown): { data: string; animated: boolean } {
  if (typeof value !== "string") fail("An image data URI is required");
  const match = /^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) fail("Expected a PNG, JPEG, GIF or WebP data URI", 415);
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) fail("Emoji must be at most 256 KB", 413);
  if (bytes.toString("base64") !== match[2]) fail("Invalid image encoding");
  const type = match[1];
  const png = bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const gif = bytes.length >= 6 && ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6));
  const webp = bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!(type === "image/png" && png || type === "image/jpeg" && jpeg || type === "image/gif" && gif || type === "image/webp" && webp)) {
    fail("Image signature does not match its type", 415);
  }
  return { data: value, animated: gif || (webp && bytes.includes(Buffer.from("ANIM"))) };
}

async function authorize(guildId: string, userId: string, manage: boolean) {
  if (!validId(guildId)) fail("Invalid server ID");
  const guild = await Guild.findById(guildId).select("ownerId memberIds defaultRoleId")
    .lean<{ ownerId: mongoose.Types.ObjectId; memberIds: mongoose.Types.ObjectId[]; defaultRoleId?: mongoose.Types.ObjectId } | null>();
  if (!guild) fail("Server not found", 404);
  const owner = String(guild.ownerId) === userId;
  if (!owner && !guild.memberIds.some((id: unknown) => String(id) === userId)) fail("Server access denied", 403);
  if (!manage || owner) return;
  const roles = await Role.find({
    guildId,
    $or: [{ memberIds: userId }, ...(guild.defaultRoleId ? [{ _id: guild.defaultRoleId }] : [])],
  }).select("permissions").lean();
  if (!roles.some((role: any) => role.permissions.some((p: string) =>
    ["administrator", "manage_guild", "manage_emojis", "manage_emojis_and_stickers"].includes(p)))) {
    fail("Missing permission to manage emoji", 403);
  }
}

// GET/POST /guilds/:guildId/emoji, DELETE /guilds/:guildId/emoji/:emojiId.
// POST accepts { name, data: "data:image/png;base64,..." } (maximum 256 KB).
export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== "guilds" || path[2] !== "emoji" || (path.length !== 3 && path.length !== 4)) return null;
  if (request.method !== "GET" && request.headers.get("sec-fetch-site") === "cross-site") fail("Forbidden", 403);
  await connectDB();
  const user = await requireUser(request);
  await authorize(path[1], String(user._id), request.method !== "GET");
  if (path.length === 3 && request.method === "GET") {
    const emoji = await Emoji.find({ guildId: path[1] }).sort({ name: 1 }).limit(MAX_EMOJI).lean();
    return json({ emoji });
  }
  if (path.length === 3 && request.method === "POST") {
    const body = await readLimitedJson(request);
    if (typeof body.name !== "string" || !/^[a-zA-Z0-9_]{2,32}$/.test(body.name)) {
      fail("Emoji name must contain 2–32 letters, numbers or underscores");
    }
    const image = checkImage(body.data);
    if (await Emoji.countDocuments({ guildId: path[1] }) >= MAX_EMOJI) fail("Server emoji limit reached", 409);
    try {
      const emoji = await Emoji.create({ guildId: path[1], creatorId: user._id, name: body.name, ...image });
      return json({ emoji }, 201);
    } catch (error: any) {
      if (error?.code === 11000) fail("An emoji with that name already exists", 409);
      throw error;
    }
  }
  if (path.length === 4 && request.method === "DELETE") {
    if (!validId(path[3])) fail("Invalid emoji ID");
    const result = await Emoji.deleteOne({ _id: path[3], guildId: path[1] });
    if (!result.deletedCount) fail("Emoji not found", 404);
    return json({ ok: true });
  }
  return json({ error: "Method not allowed" }, 405);
}
