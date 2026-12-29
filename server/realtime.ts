/**
 * Run with `npx tsx server/realtime.ts`. Set MONGODB_URI and AUTH_SECRET to
 * the same values as Next.js. Set REALTIME_INTERNAL_SECRET on both services
 * to enable server-side message publication. APP_URL controls allowed origins.
 * REDIS_URL enables the Socket.IO Redis adapter for multiple realtime replicas.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { Server, type Socket } from "socket.io";
import mongoose, { Schema, type Model } from "mongoose";
import { connectDB } from "./db";
import { verifyTokenPayload, publicUser } from "./auth";
import { requireChannelAccess, loadChannelAccessSnapshot, canAccessChannel, effectiveChannel, channelCategoryMap } from "./routes/guilds";
import { isGuildTimedOut } from "./routes/moderation";
import { viewersBlockingAuthor } from "./blocked-users";
import { listLiveKitUsers, listLiveKitParticipants, revokeLiveKitUser } from "./livekit-admin";
import { Channel, Guild, Role, Relationship, User } from "../models";
import type { User as ClientUser, VoiceActivity } from "../lib/types";
import type { VoiceRoster, VoiceRosterMember } from "../lib/voice-roster";

// A unique active ring per DM channel makes accept/cancel atomic across replicas.
const ringSchema = new Schema({
  channelId: { type: Schema.Types.ObjectId, required: true, unique: true },
  callerId: { type: Schema.Types.ObjectId, required: true },
  recipientIds: [{ type: Schema.Types.ObjectId, required: true }],
  video: { type: Boolean, default: false },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
ringSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const CallRing = (mongoose.models.RealtimeCallRing as Model<Record<string, any>> | undefined) ||
  mongoose.model<Record<string, any>>("RealtimeCallRing", ringSchema);

type VoiceFlags = { muted: boolean; deafened: boolean; video: boolean; screenSharing: boolean };
type VoicePeer = VoiceRosterMember;
type SocketData = { userId: string; voiceUser?: ClientUser; voiceChannelId?: string; voiceGuildId?: string; voiceCanSpeak?: boolean; voiceWatchGuildId?: string; joinedGuildId?: string; voiceFlags?: VoiceFlags };
type ClientSocket = Socket<any, any, any, SocketData>;
const idPattern = /^[a-f\d]{24}$/i;
const validId = (id: unknown): id is string => typeof id === "string" && idPattern.test(id);
const channelRoom = (id: string) => `channel:${id}`;
const voiceRoom = (id: string) => `voice:${id}`;
const userRoom = (id: string) => `user:${id}`;
const voiceMembersRoom = (id: string) => `voice-members:${id}`;
const voiceWatchRoom = (id: string) => `voice-watch:${id}`;
const initialFlags = (): VoiceFlags => ({ muted: false, deafened: false, video: false, screenSharing: false });

async function accessChannel(userId: string, channelId: unknown, voiceOnly = false): Promise<any | null> {
  if (!validId(channelId)) return null;
  try {
    const channel = await requireChannelAccess(channelId, userId, voiceOnly ? "connect" : "view_channel");
    if (voiceOnly && !["voice", "dm", "group"].includes(channel.type)) return null;
    if (voiceOnly && channel.guildId && await isGuildTimedOut(String(channel.guildId), userId)) return null;
    return channel;
  } catch { return null; }
}

function peer(socket: { id: string; data: SocketData }): VoicePeer {
  return { socketId: socket.id, userId: socket.data.userId, user: socket.data.voiceUser, ...(socket.data.voiceFlags || initialFlags()) };
}

/** Only public fields needed by voice surfaces are sent over the socket. */
function voiceProfile(user: any): ClientUser {
  return {
    _id: String(user._id), username: user.username,
    displayName: user.displayName || user.username, avatar: user.avatar || "",
    status: user.status === "invisible" ? "offline" : user.status || "online",
  };
}

/** Fetch ACL data once for a guild, then evaluate each channel per viewer. */
async function guildVoiceAccess(guildId: string) {
  const [guild, roles, channels] = await Promise.all([
    Guild.findById(guildId).select("name ownerId memberIds defaultRoleId").lean(),
    Role.find({ guildId }).select("name permissions memberIds").lean(),
    Channel.find({ guildId, type: { $in: ["voice", "category"] } })
      .select("guildId name type parentId permissionsSynced permissionOverwrites").lean(),
  ]);
  if (!guild) return null;
  const g: any = guild;
  const member = (userId: string) => String(g.ownerId) === userId || (g.memberIds || []).some((id: unknown) => String(id) === userId);
  const categories = channelCategoryMap(channels as any[]);
  const visible = (userId: string) => (channels as any[]).filter(c =>
    c.type === "voice" && canAccessChannel(effectiveChannel(c, categories), g, roles, userId));
  return { name: String(g.name), member, visible };
}

function equalSecret(actual: string, expected: string) {
  const a = Buffer.from(actual), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(value));
}

async function readBody(req: IncomingMessage, limit = 256 * 1024): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw new Error("Request too large");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function main() {
  await connectDB();
  await CallRing.createIndexes();
  const production = process.env.NODE_ENV === "production";
  const configuredOrigins = (process.env.REALTIME_ALLOWED_ORIGINS || process.env.SOCKET_CORS_ORIGIN || process.env.APP_URL || "")
    .split(",").map(s => s.trim().replace(/\/$/, "")).filter(Boolean);
  const origins = configuredOrigins.length ? configuredOrigins : production ? [] : ["http://localhost:3000", "http://127.0.0.1:3000"];
  const internalSecret = process.env.REALTIME_INTERNAL_SECRET || process.env.AUTH_SECRET || process.env.JWT_SECRET ||
    (production ? "" : "discord-clone-development-only-secret");
  if (production && (!internalSecret || !origins.length)) {
    throw new Error("Production realtime requires an internal secret and APP_URL or REALTIME_ALLOWED_ORIGINS");
  }

  const http = createServer(async (req, res) => {
    const pathname = (req.url || "").split("?")[0];
    if (req.method === "GET" && pathname === "/health") return send(res, 200, { ok: true });
    if (req.method !== "POST" || !["/internal/publish", "/internal/revalidate", "/internal/presence", "/internal/social"].includes(pathname)) return send(res, 404, { error: "Not found" });
    if (!internalSecret || !equalSecret(req.headers.authorization || "", `Bearer ${internalSecret}`)) {
      return send(res, 401, { error: "Unauthorized" });
    }
    try {
      const body = await readBody(req) as { channelId?: string; guildId?: string; userId?: string; userIds?: string[]; event?: string; data?: unknown };
      if (pathname === "/internal/revalidate") {
        if (!validId(body.guildId)) return send(res, 400, { error: "Invalid guild" });
        await revalidateGuild(body.guildId);
        void invalidateGuildVoiceActivity(body.guildId);
        // The watch room contains only authorized guild viewers after this
        // refresh. Publish once through the adapter, including Redis replicas.
        await refreshGuildVoiceWatches(body.guildId).then(() => {
          io.to(voiceWatchRoom(body.guildId!)).emit("guild:channels-updated", { guildId: body.guildId });
        }).catch(() => {});
        if (process.env.REDIS_URL) io.serverSideEmit("internal:revalidate", body.guildId);
        try {
          if (body.channelId !== undefined) {
            if (!validId(body.channelId)) return send(res, 400, { error: "Invalid channel" });
            await revalidateDeletedLiveKitChannel(body.guildId, body.channelId);
          }
          await revalidateLiveKitGuild(body.guildId);
        } catch (error) {
          console.error("LiveKit permission revalidation failed", error);
          scheduleLiveKitRevalidation(body.guildId, 1, body.channelId);
          return send(res, 503, { error: "Media revalidation pending" });
        }
      } else if (pathname === "/internal/social") {
        if (!Array.isArray(body.userIds) || !body.userIds.length || body.userIds.length > 100 || !body.userIds.every(validId)) {
          return send(res, 400, { error: "Invalid users" });
        }
        const userIds = [...new Set(body.userIds)];
        io.to(userIds.map(userRoom)).emit("social:update", {});
        io.to(userIds.map(userRoom)).emit("voice:activity-changed");
        // A relationship may have just become a friendship while one user is
        // already in voice. Re-announce each profile so the new friend gets
        // the current shared-server voice activity immediately.
        for (let index = 0; index < userIds.length; index += 8) {
          await Promise.all(userIds.slice(index, index + 8).map(userId => announcePresence(userId)));
        }
      } else if (pathname === "/internal/presence") {
        if (!validId(body.userId)) return send(res, 400, { error: "Invalid user" });
        await announcePresence(body.userId);
      } else {
        if (!validId(body.channelId) || !["message:new", "message:update", "message:delete", "message:reaction"].includes(body.event || "")) {
          return send(res, 400, { error: "Invalid event" });
        }
        await deliverMessage(body.channelId, body.event!, body.data);
        // User rooms are cluster-wide. Publish the inbox event only at the
        // ingress node, never in the Redis server-side message handler.
        if (body.event === "message:new") await deliverInboxMessage(body.channelId, body.data);
        if (process.env.REDIS_URL) io.serverSideEmit("internal:message", body.channelId, body.event, body.data);
      }
      return send(res, 200, { ok: true });
    } catch {
      return send(res, 400, { error: "Invalid request" });
    }
  });

  const io = new Server<any, any, any, SocketData>(http, {
    cors: { origin: origins, credentials: true },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, !origin || origins.includes(origin));
    },
    maxHttpBufferSize: 128 * 1024,
  });

  if (process.env.REDIS_URL) {
    const { createClient } = await import("redis");
    const { createAdapter } = await import("@socket.io/redis-adapter");
    const pub = createClient({ url: process.env.REDIS_URL });
    const sub = pub.duplicate();
    await Promise.all([pub.connect(), sub.connect()]);
    io.adapter(createAdapter(pub, sub));
  }

  io.use(async (socket, next) => {
    try {
      const cookie = (socket.handshake.headers.cookie || "").split(";").map(s => s.trim()).find(s => s.startsWith("session="));
      const token = cookie && verifyTokenPayload(cookie.slice(8));
      if (!token) return next(new Error("Unauthorized"));
      const user: any = await User.findById(token.id).select("passwordChangedAt username displayName avatar status").lean();
      if (!user || (user.passwordChangedAt && new Date(user.passwordChangedAt).getTime() > token.issuedAt)) return next(new Error("Unauthorized"));
      socket.data.userId = token.id;
      socket.data.voiceUser = voiceProfile(user);
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });

  // Voice rosters use adapter rooms rather than process-local maps, so the
  // same snapshot includes participants connected to other realtime replicas.
  function visibleRoster(access: NonNullable<Awaited<ReturnType<typeof guildVoiceAccess>>>, userId: string): VoiceRoster {
    const visible = access.visible(userId);
    const result: VoiceRoster = {};
    for (const channel of visible) {
      const channelId = String(channel._id);
      result[channelId] = [];
    }
    // The caller supplies channel-specific members through their socket data.
    return result;
  }
  async function guildRosterSnapshot(guildId: string, userId: string) {
    // Read membership/ACL after the potentially remote adapter request.
    const sockets = await io.in(voiceMembersRoom(guildId)).fetchSockets();
    const access = await guildVoiceAccess(guildId);
    if (!access || !access.member(userId)) return null;
    const result = visibleRoster(access, userId);
    for (const socket of sockets) {
      const channelId = socket.data.voiceChannelId;
      if (channelId && Object.prototype.hasOwnProperty.call(result, channelId)) result[channelId].push(peer(socket));
    }
    return result;
  }
  type RosterWork = { timer?: ReturnType<typeof setTimeout>; running: boolean; dirty: boolean; failures: number };
  const rosterWork = new Map<string, RosterWork>();
  function scheduleVoiceRoster(guildId: string, channelId: string) {
    const key = guildId + ":" + channelId;
    let work = rosterWork.get(key);
    if (!work) {
      work = { running: false, dirty: false, failures: 0 };
      rosterWork.set(key, work);
    }
    work.dirty = true;
    if (work.timer || work.running) return;
    const current = work;
    const run = () => {
      current.timer = undefined;
      current.running = true;
      current.dirty = false;
      void (async () => {
        const [watchers, sockets] = await Promise.all([
          io.in(voiceWatchRoom(guildId)).fetchSockets(),
          io.in(voiceRoom(channelId)).fetchSockets(),
        ]);
        // Recheck ACL after the adapter queries, so a slow adapter cannot
        // deliver against permissions read before a recent revocation.
        const canView = await loadChannelAccessSnapshot(channelId);
        // A join/leave while fetching invalidates this snapshot. Recompute
        // instead of allowing a slower, older fetch to overwrite newer data.
        if (current.dirty) return;
        const peers = sockets.filter(s => s.data.voiceGuildId === guildId).map(peer);
        for (const watcher of watchers) {
          if (watcher.data.voiceWatchGuildId === guildId && canView(watcher.data.userId)) {
            watcher.emit("voice:roster", { guildId, channelId, peers });
          }
        }
        current.failures = 0;
      })().catch(() => {
        current.dirty = true;
        current.failures++;
      }).finally(() => {
        current.running = false;
        if (current.dirty && current.failures <= 3) {
          current.timer = setTimeout(run, current.failures ? Math.min(1000 * 2 ** (current.failures - 1), 10000) : 75);
          current.timer.unref();
        } else rosterWork.delete(key);
      });
    };
    current.timer = setTimeout(run, 75);
    current.timer.unref();
  }
  // Called at the revalidation ingress. A full reset removes channels that
  // were deleted or made private without disclosing their IDs to the viewer.
  async function refreshGuildVoiceWatches(guildId: string) {
    const watchers = await io.in(voiceWatchRoom(guildId)).fetchSockets();
    if (!watchers.length) return;
    const sockets = await io.in(voiceMembersRoom(guildId)).fetchSockets();
    const access = await guildVoiceAccess(guildId);
    for (const watcher of watchers) {
      if (watcher.data.voiceWatchGuildId !== guildId) continue;
      if (!access || !access.member(watcher.data.userId)) {
        await watcher.leave(voiceWatchRoom(guildId));
        watcher.emit("voice:watch-ended", { guildId });
        continue;
      }
      const channels = visibleRoster(access, watcher.data.userId);
      for (const socket of sockets) {
        const channelId = socket.data.voiceChannelId;
        if (channelId && Object.prototype.hasOwnProperty.call(channels, channelId)) channels[channelId].push(peer(socket));
      }
      watcher.emit("voice:roster-reset", { guildId, channels });
    }
  }

  io.on("connection", (socket: ClientSocket) => {
    const userId = socket.data.userId;
    const joinedChannels = new Set<string>();
    let voiceTransition = Promise.resolve();
    let watchTransition = Promise.resolve();
    let lastTyping = 0;
    let signalCount = 0;
    let signalWindow = Date.now();
    void Promise.resolve(socket.join(userRoom(userId))).then(() => announcePresence(userId)).catch(() => {});

    // Serialize voice transitions, including disconnect, so rapid joins cannot
    // leave the socket in multiple voice rooms.
    const voiceTask = (fn: () => Promise<void>) => {
      voiceTransition = voiceTransition.then(fn).catch(() => {});
    };
    const leaveVoice = async () => {
      const old = socket.data.voiceChannelId;
      const guildId = socket.data.voiceGuildId;
      if (!old) return;
      delete socket.data.voiceChannelId;
      delete socket.data.voiceGuildId;
      delete socket.data.voiceCanSpeak;
      delete socket.data.voiceFlags;
      await socket.leave(voiceRoom(old));
      if (guildId) {
        await socket.leave(voiceMembersRoom(guildId));
        scheduleVoiceRoster(guildId, old);
      }
      io.to(voiceRoom(old)).emit("voice:peer-left", { socketId: socket.id, userId });
      void announcePresence(userId);
    };

    socket.on("channel:join", async (input: { channelId?: string }, ack?: (result: unknown) => void) => {
      try {
        const id = input?.channelId;
        const channel = await accessChannel(userId, id);
        if (!validId(id) || !channel) return ack?.({ ok: false, error: "Forbidden" });
        // Each client has a single active text channel.
        for (const previous of joinedChannels) {
          if (previous !== id) { await socket.leave(channelRoom(previous)); joinedChannels.delete(previous); }
        }
        await socket.join(channelRoom(id));
        joinedChannels.add(id);
        socket.data.joinedGuildId = channel.guildId ? String(channel.guildId) : undefined;
        ack?.({ ok: true });
      } catch { ack?.({ ok: false, error: "Unable to join channel" }); }
    });
    socket.on("channel:leave", async (input: { channelId?: string }) => {
      if (!validId(input?.channelId)) return;
      joinedChannels.delete(input.channelId);
      delete socket.data.joinedGuildId;
      await socket.leave(channelRoom(input.channelId));
    });
    socket.on("typing:start", (input: { channelId?: string }) => {
      const id = input?.channelId;
      if (!validId(id) || !joinedChannels.has(id) || !socket.rooms.has(channelRoom(id)) || Date.now() - lastTyping < 1000) return;
      lastTyping = Date.now();
      socket.to(channelRoom(id)).emit("typing:update", { channelId: id, userId });
    });

    let lastActivityRequest = 0;
    let activityRequest: Promise<Record<string, VoiceActivity>> | undefined;
    socket.on("voice:activity", (_input: unknown, ack?: (result: unknown) => void) => {
      if (typeof ack !== "function") return;
      if (!activityRequest && Date.now() - lastActivityRequest < 500) {
        ack({ ok: false, retryAfter: 500 });
        return;
      }
      if (!activityRequest) {
        lastActivityRequest = Date.now();
        activityRequest = friendVoiceActivity(userId).finally(() => { activityRequest = undefined; });
      }
      void activityRequest.then(
        activities => ack({ ok: true, activities }),
        () => ack({ ok: false }),
      );
    });

    socket.on("voice:watch", (input: { guildId?: string }, ack?: (result: unknown) => void) => {
      watchTransition = watchTransition.then(async () => {
        if (!validId(input?.guildId)) return ack?.({ ok: false, error: "Forbidden" });
        const guildId = input.guildId.toLowerCase();
        const access = await guildVoiceAccess(guildId);
        if (!access?.member(userId)) return ack?.({ ok: false, error: "Forbidden" });
        const previous = socket.data.voiceWatchGuildId;
        if (previous && previous !== guildId) await socket.leave(voiceWatchRoom(previous));
        if (!socket.connected) return ack?.({ ok: false, error: "Disconnected" });
        await socket.join(voiceWatchRoom(guildId));
        socket.data.voiceWatchGuildId = guildId;
        // Recheck ACL after joining, so a concurrent permission change cannot
        // leave the watcher subscribed to a stale guild.
        const channels = await guildRosterSnapshot(guildId, userId);
        if (!channels) {
          await socket.leave(voiceWatchRoom(guildId));
          delete socket.data.voiceWatchGuildId;
          return ack?.({ ok: false, error: "Forbidden" });
        }
        ack?.({ ok: true, channels });
      }).catch(() => { ack?.({ ok: false, error: "Unable to load voice roster" }); });
    });
    socket.on("voice:unwatch", (input: { guildId?: string }) => {
      watchTransition = watchTransition.then(async () => {
        const guildId = socket.data.voiceWatchGuildId;
        if (!guildId || (input?.guildId && (!validId(input.guildId) || input.guildId.toLowerCase() !== guildId))) return;
        delete socket.data.voiceWatchGuildId;
        await socket.leave(voiceWatchRoom(guildId));
      }).catch(() => {});
    });

    socket.on("voice:join", (input: { channelId?: string }, ack?: (result: unknown) => void) => {
      voiceTask(async () => {
        const channel = await accessChannel(userId, input?.channelId, true);
        if (!channel) return ack?.({ ok: false, error: "Forbidden" });
        const id = String(channel._id);
        if (socket.data.voiceChannelId === id) {
          const members = await io.in(voiceRoom(id)).fetchSockets();
          return ack?.({ ok: true, peers: members.filter(s => s.id !== socket.id).map(peer) });
        }
        await leaveVoice();
        const canSpeak = await requireChannelAccess(id, userId, "speak").then(() => true, () => false);
        if (!socket.connected) return ack?.({ ok: false, error: "Disconnected" });
        socket.data.voiceChannelId = id;
        socket.data.voiceGuildId = channel.guildId ? String(channel.guildId) : undefined;
        socket.data.voiceCanSpeak = canSpeak;
        socket.data.voiceFlags = initialFlags();
        await socket.join(voiceRoom(id));
        if (socket.data.voiceGuildId) {
          await socket.join(voiceMembersRoom(socket.data.voiceGuildId));
          scheduleVoiceRoster(socket.data.voiceGuildId, id);
        }
        const members = await io.in(voiceRoom(id)).fetchSockets();
        ack?.({ ok: true, peers: members.filter(s => s.id !== socket.id).map(peer) });
        socket.to(voiceRoom(id)).emit("voice:peer-joined", peer(socket));
        void announcePresence(userId);
      });
    });
    socket.on("voice:leave", () => voiceTask(leaveVoice));
    socket.on("voice:state", (input: Partial<VoiceFlags>) => {
      const id = socket.data.voiceChannelId;
      if (!id || !input || !socket.data.voiceFlags) return;
      let changed = false;
      for (const key of ["muted", "deafened", "video", "screenSharing"] as const) {
        if (typeof input[key] === "boolean" && input[key] !== socket.data.voiceFlags[key]) {
          socket.data.voiceFlags[key] = input[key]!;
          changed = true;
        }
      }
      if (!changed) return;
      socket.to(voiceRoom(id)).emit("voice:state", peer(socket));
      if (socket.data.voiceGuildId) scheduleVoiceRoster(socket.data.voiceGuildId, id);
    });
    socket.on("voice:signal", async (input: { to?: string; signal?: unknown }) => {
      try {
        const id = socket.data.voiceChannelId;
        if (!id || !input || typeof input.to !== "string" || input.to.length > 128 ||
            !input.signal || typeof input.signal !== "object") return;
        if (Date.now() - signalWindow > 1000) { signalWindow = Date.now(); signalCount = 0; }
        if (++signalCount > 100) return;
        if (!await accessChannel(userId, id, true)) return;
        const targets = await io.in(input.to).fetchSockets();
        const target = targets.find(s => s.id === input.to && s.data.voiceChannelId === id);
        if (!target || !await accessChannel(target.data.userId, id, true)) return;
        io.to(input.to).emit("voice:signal", { from: socket.id, signal: input.signal });
      } catch { /* transient adapter failure */ }
    });
    let lastRing = 0;
    socket.on("call:ring", async (input: { channelId?: string; video?: boolean }, ack?: (result: unknown) => void) => {
      try {
        if (Date.now() - lastRing < 3000) return ack?.({ ok: false, error: "Please wait before calling again" });
        lastRing = Date.now();
        const channel = await accessChannel(userId, input?.channelId, true);
        if (!channel || channel.guildId || !["dm", "group"].includes(channel.type)) return ack?.({ ok: false, error: "Call unavailable" });
        const channelId = String(channel._id);
        const allRecipients = (channel.recipientIds || []).map(String).filter((id: string) => id !== userId);
        const blocked = await Relationship.find({
          type: "blocked", $or: [
            { userId, recipientId: { $in: allRecipients } },
            { recipientId: userId, userId: { $in: allRecipients } },
          ],
        }).select("userId recipientId").lean() as any[];
        const blockedIds = new Set(blocked.map(r => String(r.userId) === userId ? String(r.recipientId) : String(r.userId)));
        const recipientIds = allRecipients.filter((id: string) => !blockedIds.has(id));
        if (!recipientIds.length || (await io.in(voiceRoom(channelId)).fetchSockets()).length) {
          return ack?.({ ok: false, error: "Call unavailable" });
        }
        await CallRing.deleteOne({ channelId, expiresAt: { $lte: new Date() } });
        const ring: any = await CallRing.create({
          channelId, callerId: userId, recipientIds, video: input?.video === true,
          expiresAt: new Date(Date.now() + 30000),
        });
        const callId = String(ring._id);
        for (const recipient of recipientIds) io.to(userRoom(recipient)).emit("call:incoming", {
          callId, channelId, callerId: userId, video: ring.video,
        });
        const timeout = setTimeout(() => {
          void CallRing.findOneAndDelete({ _id: callId, expiresAt: { $lte: new Date() } })
            .then((expired: any) => {
              if (!expired) return;
              for (const id of [String(expired.callerId), ...expired.recipientIds.map(String)]) {
                io.to(userRoom(id)).emit("call:ended", { callId, reason: "timeout" });
              }
            }).catch(() => {});
        }, 30500);
        timeout.unref();
        ack?.({ ok: true, callId });
      } catch { ack?.({ ok: false, error: "Call unavailable" }); }
    });

    socket.on("call:accept", async (input: { callId?: string }, ack?: (result: unknown) => void) => {
      try {
        if (!validId(input?.callId)) return ack?.({ ok: false, error: "Call unavailable" });
        const ring: any = await CallRing.findOne({ _id: input.callId, recipientIds: userId, expiresAt: { $gt: new Date() } }).lean();
        if (!ring || !await accessChannel(userId, String(ring.channelId), true)) return ack?.({ ok: false, error: "Call unavailable" });
        const accepted: any = await CallRing.findOneAndDelete({ _id: input.callId, recipientIds: userId, expiresAt: { $gt: new Date() } });
        if (!accepted) return ack?.({ ok: false, error: "Call unavailable" });
        const event = { callId: String(accepted._id), channelId: String(accepted.channelId), calleeId: userId };
        io.to(userRoom(String(accepted.callerId))).emit("call:accepted", event);
        io.to(userRoom(userId)).emit("call:accepted", event);
        for (const id of accepted.recipientIds.map(String)) {
          if (id !== userId) io.to(userRoom(id)).emit("call:ended", { callId: event.callId, reason: "answered" });
        }
        ack?.({ ok: true });
      } catch { ack?.({ ok: false, error: "Call unavailable" }); }
    });

    socket.on("call:decline", async (input: { callId?: string }, ack?: (result: unknown) => void) => {
      try {
        if (!validId(input?.callId)) return ack?.({ ok: false, error: "Call unavailable" });
        const ring: any = await CallRing.findOneAndUpdate(
          { _id: input.callId, recipientIds: userId, expiresAt: { $gt: new Date() } },
          { $pull: { recipientIds: userId } }, { returnDocument: 'after' }
        );
        if (!ring) return ack?.({ ok: false, error: "Call unavailable" });
        io.to(userRoom(userId)).emit("call:ended", { callId: input.callId, reason: "declined" });
        if (!ring.recipientIds.length) {
          await CallRing.deleteOne({ _id: ring._id, recipientIds: { $size: 0 } });
          io.to(userRoom(String(ring.callerId))).emit("call:ended", { callId: input.callId, reason: "declined" });
        }
        ack?.({ ok: true });
      } catch { ack?.({ ok: false, error: "Call unavailable" }); }
    });

    socket.on("call:cancel", async (input: { callId?: string }, ack?: (result: unknown) => void) => {
      try {
        if (!validId(input?.callId)) return ack?.({ ok: false, error: "Call unavailable" });
        const ring: any = await CallRing.findOneAndDelete({ _id: input.callId, callerId: userId });
        if (!ring) return ack?.({ ok: false, error: "Call unavailable" });
        for (const id of [String(ring.callerId), ...ring.recipientIds.map(String)]) {
          io.to(userRoom(id)).emit("call:ended", { callId: input.callId, reason: "cancelled" });
        }
        ack?.({ ok: true });
      } catch { ack?.({ ok: false, error: "Call unavailable" }); }
    });
    socket.on("disconnecting", () => voiceTask(leaveVoice));
    socket.on("disconnect", () => { void announcePresence(userId); });
  });

  // A reply can quote an author that the recipient has blocked, even when
  // the reply's own author is visible. Never send that quoted content.
  async function groupReplyRedactions(data: unknown, viewerIds: string[]): Promise<Set<string>> {
    if (!data || typeof data !== "object") return new Set();
    const reply = (data as { replyTo?: { authorId?: unknown; author?: { _id?: unknown } } }).replyTo;
    const authorId = reply?.authorId || reply?.author?._id;
    return validId(authorId) ? viewersBlockingAuthor(authorId, viewerIds) : new Set();
  }
  function redactReply(data: unknown): unknown {
    return data && typeof data === "object" ? { ...data, replyTo: null } : data;
  }

  // Check access again at delivery time. This also protects against missed
  // invalidation notifications when permissions change during a connection.
  async function deliverMessage(channelId: string, event: string, data: unknown) {
    const recipients = [...(io.of("/").adapter.rooms.get(channelRoom(channelId)) || [])]
      .map(id => io.of("/").sockets.get(id)).filter((s): s is ClientSocket => !!s);
    if (!recipients.length) return;
    const canView = await loadChannelAccessSnapshot(channelId);
    // Shared group DMs remain usable by other members. Suppress a blocked
    // author's content only for viewers who blocked that author.
    const authorId = data && typeof data === "object" ? (data as { authorId?: unknown }).authorId : undefined;
    const channel: any = validId(authorId) ? await Channel.findById(channelId).select("type").lean() : null;
    const viewerIds = [...new Set(recipients.map(s => s.data.userId))];
    const hidden = channel?.type === "group" && validId(authorId)
      ? await viewersBlockingAuthor(authorId, viewerIds)
      : new Set<string>();
    if (channel?.type === "dm" && validId(authorId)) {
      const blocked = await Relationship.find({
        type: "blocked", $or: [
          { userId: authorId, recipientId: { $in: viewerIds } },
          { recipientId: authorId, userId: { $in: viewerIds } },
        ],
      }).select("userId recipientId").lean() as any[];
      for (const row of blocked) {
        const other: string = String(row.userId) === authorId ? String(row.recipientId) : String(row.userId);
        if (other !== authorId) hidden.add(other);
      }
    }
    const redact = channel?.type === "group" ? await groupReplyRedactions(data, viewerIds) : new Set<string>();
    for (const socket of recipients) {
      if (!hidden.has(socket.data.userId) && canView(socket.data.userId)) {
        socket.emit(event, redact.has(socket.data.userId) ? redactReply(data) : data);
      }
    }
  }

  async function deliverInboxMessage(channelId: string, data: unknown) {
    if (!data || typeof data !== "object") return;
    const message = data as { channelId?: string; authorId?: string };
    if (!validId(message.authorId) || (message.channelId && String(message.channelId) !== channelId)) return;
    const channel: any = await Channel.findById(channelId).select("type guildId recipientIds").lean();
    if (!channel || channel.guildId || !["dm", "group"].includes(channel.type)) return;
    const members: string[] = [...new Set<string>((channel.recipientIds || []).map(String))];
    if (!members.includes(message.authorId)) return;
    // Direct messages use a mutual block policy. In groups, suppress only
    // the viewers who blocked the author, leaving other members unaffected.
    if (channel.type === "dm" && await Relationship.exists({
      type: "blocked", $or: [
        { userId: message.authorId, recipientId: { $in: members } },
        { recipientId: message.authorId, userId: { $in: members } },
      ],
    })) {
      io.to(userRoom(message.authorId)).emit("inbox:message", { message: data, channelId });
      return;
    }
    const hidden = channel.type === "group" ? await viewersBlockingAuthor(message.authorId, members) : new Set<string>();
    const visible = members.filter(id => !hidden.has(id));
    const redact = channel.type === "group" ? await groupReplyRedactions(data, visible) : new Set<string>();
    const unredacted = visible.filter(id => !redact.has(id));
    if (unredacted.length) io.to(unredacted.map(userRoom)).emit("inbox:message", { message: data, channelId });
    for (const id of redact) io.to(userRoom(id)).emit("inbox:message", { message: redactReply(data), channelId });
  }

  async function revalidateDeletedLiveKitChannel(guildId: string, channelId: string) {
    // Channel deletion removes the database record before the guild sweep.
    // The authenticated caller can supply its ID so the orphaned room closes.
    const channel: any = await Channel.findById(channelId).select("guildId").lean();
    if (channel) {
      if (String(channel.guildId) !== guildId) throw new Error("Channel does not belong to guild");
      return;
    }
    if (!(process.env.LIVEKIT_INTERNAL_URL || process.env.LIVEKIT_URL) ||
        !process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET) return;
    const users = await listLiveKitUsers(channelId);
    await Promise.all(users.map(async userId => {
      await revokeLiveKitUser(channelId, userId);
      io.to(userRoom(userId)).emit("access:revoked", { channelId, reason: "channel_deleted" });
    }));
  }

  async function revalidateLiveKitGuild(guildId: string) {
    if (!(process.env.LIVEKIT_INTERNAL_URL || process.env.LIVEKIT_URL) ||
        !process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET) return;
    // LiveKit participants can outlive a Socket.IO connection. Enumerate
    // media rooms directly, including sessions on other devices.
    const channels = await Channel.find({ guildId, type: "voice" }).select("_id").lean() as any[];
    for (let i = 0; i < channels.length; i += 8) {
      await Promise.all(channels.slice(i, i + 8).map(async channel => {
        const channelId = String(channel._id);
        const [users, canAccess] = await Promise.all([
          listLiveKitParticipants(channelId), loadChannelAccessSnapshot(channelId),
        ]);
        await Promise.all(users.map(async ({ userId, canPublish }) => {
          const allowed = canAccess(userId, "connect") && (!canPublish || canAccess(userId, "speak")) &&
            !await isGuildTimedOut(guildId, userId);
          if (allowed) return;
          await revokeLiveKitUser(channelId, userId);
          io.to(userRoom(userId)).emit("access:revoked", { channelId, reason: "permissions_changed" });
        }));
      }));
    }
  }

  function scheduleLiveKitRevalidation(guildId: string, attempt: number, channelId?: string) {
    if (attempt > 5) return;
    const timer = setTimeout(() => {
      void (async () => {
        if (channelId) await revalidateDeletedLiveKitChannel(guildId, channelId);
        await revalidateLiveKitGuild(guildId);
      })().catch(error => {
        console.error("LiveKit permission revalidation retry failed", error);
        scheduleLiveKitRevalidation(guildId, attempt + 1, channelId);
      });
    }, Math.min(30000, 1000 * 2 ** attempt));
    timer.unref();
  }

  async function revalidateGuild(guildId: string) {
    for (const socket of io.of("/").sockets.values()) {
      const userId = socket.data.userId;
      if (socket.data.joinedGuildId === guildId) {
        const rooms = [...socket.rooms].filter(r => r.startsWith("channel:"));
        for (const room of rooms) {
          const id = room.slice(8);
          if (!await accessChannel(userId, id)) {
            await socket.leave(room);
            delete socket.data.joinedGuildId;
            socket.emit("access:revoked", { channelId: id });
          }
        }
      }
      if (socket.data.voiceGuildId === guildId && socket.data.voiceChannelId) {
        const id = socket.data.voiceChannelId;
        let permitted = !!await accessChannel(userId, id, true);
        if (permitted && socket.data.voiceCanSpeak) {
          try { await requireChannelAccess(id, userId, "speak"); }
          catch { permitted = false; }
        }
        if (!permitted) {
          delete socket.data.voiceChannelId;
          delete socket.data.voiceGuildId;
          delete socket.data.voiceCanSpeak;
          delete socket.data.voiceFlags;
          await socket.leave(voiceRoom(id));
          await socket.leave(voiceMembersRoom(guildId));
          scheduleVoiceRoster(guildId, id);
          io.to(voiceRoom(id)).emit("voice:peer-left", { socketId: socket.id, userId });
          socket.emit("access:revoked", { channelId: id });
          void announcePresence(userId);
        }
      }
    }
  }

  io.on("internal:message", (channelId: string, event: string, data: unknown) => {
    if (validId(channelId) && ["message:new", "message:update", "message:delete", "message:reaction"].includes(event)) {
      void deliverMessage(channelId, event, data).catch(() => {});
    }
  });
  io.on("internal:revalidate", (guildId: string) => {
    if (validId(guildId)) void revalidateGuild(guildId).catch(() => {});
  });

  // Refresh public voice metadata on every replica after a profile update.
  // Socket data is local to its owning process, even with the Redis adapter.
  function updateLocalVoiceProfile(userId: string, user: ClientUser) {
    for (const id of io.of("/").adapter.rooms.get(userRoom(userId)) || []) {
      const socket = io.of("/").sockets.get(id);
      if (!socket) continue;
      socket.data.voiceUser = user;
      const channelId = socket.data.voiceChannelId;
      if (!channelId) continue;
      socket.to(voiceRoom(channelId)).emit("voice:state", peer(socket));
      if (socket.data.voiceGuildId) scheduleVoiceRoster(socket.data.voiceGuildId, channelId);
    }
  }
  io.on("internal:voice-profile", (userId: string, user: ClientUser) => {
    if (validId(userId) && user && user._id === userId) updateLocalVoiceProfile(userId, user);
  });

  type FriendLink = { userId: unknown; recipientId: unknown; type: string };

  async function friendLinks(userIds: string[]): Promise<FriendLink[]> {
    return Relationship.find({
      type: { $in: ["friend", "blocked"] },
      $or: [{ userId: { $in: userIds } }, { recipientId: { $in: userIds } }],
    }).select("userId recipientId type").lean<FriendLink[]>();
  }

  function friendIdsFor(userId: string, relationships: FriendLink[]) {
    const friends = new Set<string>();
    const blocked = new Set<string>();
    for (const relation of relationships) {
      const sender = String(relation.userId), recipient = String(relation.recipientId);
      if (sender !== userId && recipient !== userId) continue;
      const other = sender === userId ? recipient : sender;
      (relation.type === "blocked" ? blocked : friends).add(other);
    }
    for (const other of blocked) friends.delete(other);
    return friends;
  }

  type VoiceRoomSession = { data: SocketData };
  async function voiceActivityAccess(sessions: VoiceRoomSession[]) {
    const guildIds = new Set(sessions.flatMap(({ data }) => data.voiceGuildId ? [data.voiceGuildId] : []));
    return new Map(await Promise.all([...guildIds].map(async guildId => [guildId, await guildVoiceAccess(guildId)] as const)));
  }

  function visibleVoiceActivity(
    subjectId: string,
    viewerId: string,
    sessions: VoiceRoomSession[],
    accessByGuild: Awaited<ReturnType<typeof voiceActivityAccess>>,
  ): VoiceActivity | null {
    for (const { data } of sessions) {
      if (!data.voiceGuildId || !data.voiceChannelId) continue;
      const access = accessByGuild.get(data.voiceGuildId);
      if (!access?.member(subjectId) || !access.member(viewerId)) continue;
      const channel = access.visible(viewerId).find(candidate => String(candidate._id) === data.voiceChannelId);
      if (channel) return {
        type: "voice",
        guildId: data.voiceGuildId,
        guildName: access.name,
        channelId: data.voiceChannelId,
        channelName: String(channel.name),
      };
    }
    return null;
  }

  async function friendVoiceActivity(viewerId: string): Promise<Record<string, VoiceActivity>> {
    // Query the guild's live voice rooms once. Even a long friends list may
    // have no live sessions to resolve, and DM calls never enter these rooms.
    const guilds = await Guild.find({ $or: [{ ownerId: viewerId }, { memberIds: viewerId }] }).select("_id").lean();
    if (!guilds.length) return {};
    const sockets = await io.in(guilds.map(guild => voiceMembersRoom(String(guild._id)))).fetchSockets();
    if (!sockets.length) return {};
    const friends = friendIdsFor(viewerId, await friendLinks([viewerId]));
    const sessionsByUser = new Map<string, VoiceRoomSession[]>();
    for (const socket of sockets) {
      if (!friends.has(socket.data.userId)) continue;
      const existing = sessionsByUser.get(socket.data.userId) || [];
      existing.push(socket);
      sessionsByUser.set(socket.data.userId, existing);
    }
    if (!sessionsByUser.size) return {};
    const [users, accessByGuild] = await Promise.all([
      User.find({ _id: { $in: [...sessionsByUser.keys()] } }).select("status").lean(),
      voiceActivityAccess([...sessionsByUser.values()].flat()),
    ]);
    const activities: Record<string, VoiceActivity> = {};
    for (const user of users) {
      if (user.status === "offline" || user.status === "invisible") continue;
      const subjectId = String(user._id);
      const activity = visibleVoiceActivity(subjectId, viewerId, sessionsByUser.get(subjectId) || [], accessByGuild);
      if (activity) activities[subjectId] = activity;
    }
    return activities;
  }

  async function invalidateGuildVoiceActivity(guildId: string) {
    try {
      const sockets = await io.in(voiceMembersRoom(guildId)).fetchSockets();
      const subjects = [...new Set(sockets.map(socket => socket.data.userId))];
      if (!subjects.length) return;
      const relationships = await friendLinks(subjects);
      // Include friends who just lost access, since they may still be showing
      // the old activity even if they are no longer subscribed to the guild.
      const recipients = new Set<string>();
      for (const subject of subjects) {
        for (const friend of friendIdsFor(subject, relationships)) recipients.add(friend);
      }
      if (recipients.size) io.to([...recipients].map(userRoom)).emit("voice:activity-changed");
    } catch { /* Clients reconcile on their next snapshot. */ }
  }

  async function announcePresence(userId: string) {
    try {
      const [sockets, user, guilds, relationships] = await Promise.all([
        io.in(userRoom(userId)).fetchSockets(),
        User.findById(userId).lean(),
        Guild.find({ $or: [{ memberIds: userId }, { ownerId: userId }] }).select("memberIds ownerId").lean(),
        friendLinks([userId]),
      ]);
      if (!user) return;
      const profile = voiceProfile(user);
      updateLocalVoiceProfile(userId, profile);
      if (process.env.REDIS_URL) io.serverSideEmit("internal:voice-profile", userId, profile);
      const status = sockets.length && !["invisible", "offline"].includes((user as any).status)
        ? (user as any).status || "online" : "offline";
      const safeUser = { ...publicUser(user), status };
      const friendRecipients = friendIdsFor(userId, relationships);
      if (friendRecipients.size) io.to([...friendRecipients].map(userRoom)).emit("voice:activity-changed");
      const activeVoice = sockets.filter(socket => socket.data.voiceChannelId && socket.data.voiceGuildId);
      const accessByGuild = friendRecipients.size && status !== "offline"
        ? await voiceActivityAccess(activeVoice)
        : new Map();
      const recipients = new Set<string>();
      for (const guild of guilds as any[]) {
        for (const member of guild.memberIds || []) recipients.add(String(member));
        if (guild.ownerId) recipients.add(String(guild.ownerId));
      }
      for (const friend of friendRecipients) recipients.add(friend);
      recipients.delete(userId);
      for (const recipient of recipients) io.to(userRoom(recipient)).emit("presence:update", {
        userId, online: status !== "offline", status, user: safeUser,
        activity: status !== "offline" && friendRecipients.has(recipient)
          ? visibleVoiceActivity(userId, recipient, activeVoice, accessByGuild)
          : null,
      });
    } catch { /* presence is best effort */ }
  }

  const port = Number(process.env.REALTIME_PORT || 3001);
  http.listen(port, () => console.log(`Realtime server listening on port ${port}`));
}

main().catch(error => { console.error("Realtime startup failed", error); process.exitCode = 1; });
