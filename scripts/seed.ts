import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { connectDB } from "@/lib/db";
import {
  Category,
  Channel,
  DM,
  Friend,
  Invite,
  Member,
  Message,
  Role,
  Server,
  User,
  VoiceSession,
} from "@/lib/models";
import { ADMIN_ROLE_PERMISSIONS, DEFAULT_ROLE_PERMISSIONS } from "@/lib/permissions";

const DEMO_PASSWORD = "demo12345";

type SeedUser = {
  seedKey: string;
  username: string;
  discriminator: string;
  displayName: string;
  email: string;
  avatarColor: string;
  bio: string;
  status: "online" | "idle" | "dnd" | "invisible";
  customStatus: string;
};

const seedUsers: SeedUser[] = [
  { seedKey: "user-nova", username: "nova_dev", discriminator: "1001", displayName: "Nova", email: "nova@demo.test", avatarColor: "#5865F2", bio: "Building local-first demos. TypeScript enjoyer.", status: "online", customStatus: "Shipping discord-reference" },
  { seedKey: "user-mira", username: "mira.codes", discriminator: "1002", displayName: "Mira Chen", email: "mira@demo.test", avatarColor: "#EB459E", bio: "Frontend dev. React + design systems.", status: "online", customStatus: "In a meeting" },
  { seedKey: "user-eli", username: "eli_builds", discriminator: "1003", displayName: "Eli Morgan", email: "eli@demo.test", avatarColor: "#57F287", bio: "Backend + infra. MongoDB fan.", status: "idle", customStatus: "" },
  { seedKey: "user-noor", username: "noor_ops", discriminator: "1004", displayName: "Noor Patel", email: "noor@demo.test", avatarColor: "#FEE75C", bio: "Ops lead. Keeping the servers green.", status: "online", customStatus: "On-call" },
  { seedKey: "user-ada", username: "ada_partner", discriminator: "1005", displayName: "Ada Okafor", email: "ada@demo.test", avatarColor: "#ED4245", bio: "Partnerships. Healthcare tech.", status: "dnd", customStatus: "Do not ping" },
  { seedKey: "user-cleo", username: "cleo_mktg", discriminator: "1006", displayName: "Cleo Rivera", email: "cleo@demo.test", avatarColor: "#9B59B6", bio: "Marketing. Storyteller.", status: "online", customStatus: "Launching something" },
  { seedKey: "user-ren", username: "ren_sales", discriminator: "1007", displayName: "Ren Ito", email: "ren@demo.test", avatarColor: "#E67E22", bio: "Account exec. Coffee first.", status: "invisible", customStatus: "" },
  { seedKey: "user-ivy", username: "ivy_revops", discriminator: "1008", displayName: "Ivy Thompson", email: "ivy@demo.test", avatarColor: "#1ABC9C", bio: "RevOps. Dashboards are my love language.", status: "online", customStatus: "" },
];

async function seed() {
  await connectDB();
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  const userIds = new Map<string, mongoose.Types.ObjectId>();
  for (const fixture of seedUsers) {
    const user = await User.findOneAndUpdate(
      { seedKey: fixture.seedKey },
      { $set: { ...fixture, password: passwordHash, lastSeenAt: new Date() } },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    userIds.set(fixture.seedKey, user._id);
  }

  const novaId = userIds.get("user-nova")!;
  const miraId = userIds.get("user-mira")!;
  const eliId = userIds.get("user-eli")!;
  const noorId = userIds.get("user-noor")!;
  const adaId = userIds.get("user-ada")!;
  const cleoId = userIds.get("user-cleo")!;
  const renId = userIds.get("user-ren")!;
  const ivyId = userIds.get("user-ivy")!;

  // --- Server 1: Nova Devs (owned by Nova, discoverable) ---
  const novaDevs = await Server.findOneAndUpdate(
    { seedKey: "server-nova-devs" },
    {
      $set: {
        seedKey: "server-nova-devs",
        name: "Nova Devs",
        description: "A friendly local community for builders shipping Next.js + MongoDB demos.",
        iconColor: "#5865F2",
        ownerId: novaId,
        discoverable: true,
        memberCount: 6,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  const novaAdminRole = await Role.findOneAndUpdate(
    { seedKey: "role-nova-admin" },
    {
      $set: {
        seedKey: "role-nova-admin",
        serverId: novaDevs._id,
        name: "Admin",
        color: "#E67E22",
        permissions: ADMIN_ROLE_PERMISSIONS,
        position: 2,
        hoist: true,
        mentionable: true,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  const novaModRole = await Role.findOneAndUpdate(
    { seedKey: "role-nova-mod" },
    {
      $set: {
        seedKey: "role-nova-mod",
        serverId: novaDevs._id,
        name: "Moderator",
        color: "#EB459E",
        permissions: ["MANAGE_MESSAGES", "KICK_MEMBERS", "VIEW_CHANNEL", "SEND_MESSAGES", "CONNECT"],
        position: 1,
        hoist: true,
        mentionable: true,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  await Role.findOneAndUpdate(
    { seedKey: "role-nova-everyone" },
    {
      $set: {
        seedKey: "role-nova-everyone",
        serverId: novaDevs._id,
        name: "@everyone",
        color: "#99AAB5",
        permissions: DEFAULT_ROLE_PERMISSIONS,
        position: 0,
        hoist: false,
        mentionable: false,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  const novaMembers: Array<{ key: string; userId: mongoose.Types.ObjectId; nickname: string; roles: mongoose.Types.ObjectId[] }> = [
    { key: "member-nova-nova", userId: novaId, nickname: "", roles: [novaAdminRole._id] },
    { key: "member-nova-mira", userId: miraId, nickname: "Mira", roles: [novaModRole._id] },
    { key: "member-nova-eli", userId: eliId, nickname: "", roles: [] },
    { key: "member-nova-noor", userId: noorId, nickname: "Noor", roles: [] },
    { key: "member-nova-cleo", userId: cleoId, nickname: "", roles: [] },
    { key: "member-nova-ivy", userId: ivyId, nickname: "", roles: [] },
  ];
  for (const m of novaMembers) {
    await Member.findOneAndUpdate(
      { seedKey: m.key },
      { $set: { seedKey: m.key, serverId: novaDevs._id, userId: m.userId, nickname: m.nickname, roleIds: m.roles, joinedAt: new Date("2026-11-20T10:00:00Z") } },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
  }

  const catText = await Category.findOneAndUpdate(
    { seedKey: "cat-nova-text" },
    { $set: { seedKey: "cat-nova-text", serverId: novaDevs._id, name: "Text Channels", position: 0 } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  const catVoice = await Category.findOneAndUpdate(
    { seedKey: "cat-nova-voice" },
    { $set: { seedKey: "cat-nova-voice", serverId: novaDevs._id, name: "Voice Channels", position: 1 } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  const novaChannels: Array<Record<string, unknown>> = [
    { seedKey: "channel-nova-general", serverId: novaDevs._id, categoryId: catText._id, type: "text", name: "general", topic: "General discussion for Nova Devs", position: 0, nsfw: false, slowmodeSeconds: 0, parentThreadId: null },
    { seedKey: "channel-nova-announcements", serverId: novaDevs._id, categoryId: catText._id, type: "announcement", name: "announcements", topic: "Official updates", position: 1, nsfw: false, slowmodeSeconds: 0, parentThreadId: null },
    { seedKey: "channel-nova-showcase", serverId: novaDevs._id, categoryId: catText._id, type: "text", name: "showcase", topic: "Show what you shipped", position: 2, nsfw: false, slowmodeSeconds: 0, parentThreadId: null },
    { seedKey: "channel-nova-help", serverId: novaDevs._id, categoryId: catText._id, type: "forum", name: "help-forum", topic: "Ask questions, get unstuck", position: 3, nsfw: false, slowmodeSeconds: 0, parentThreadId: null },
    { seedKey: "channel-nova-lounge", serverId: novaDevs._id, categoryId: catVoice._id, type: "voice", name: "Lounge", topic: "", position: 0, nsfw: false, slowmodeSeconds: 0, parentThreadId: null },
    { seedKey: "channel-nova-pairing", serverId: novaDevs._id, categoryId: catVoice._id, type: "voice", name: "Pairing Room", topic: "", position: 1, nsfw: false, slowmodeSeconds: 0, parentThreadId: null },
  ];
  const novaChannelIds = new Map<string, mongoose.Types.ObjectId>();
  for (const ch of novaChannels) {
    const doc = await Channel.findOneAndUpdate(
      { seedKey: ch.seedKey as string },
      { $set: ch },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
    novaChannelIds.set(ch.seedKey as string, doc._id);
  }

  await Invite.findOneAndUpdate(
    { seedKey: "invite-nova-welcome" },
    {
      $set: {
        seedKey: "invite-nova-welcome",
        serverId: novaDevs._id,
        code: "novadev1",
        createdBy: novaId,
        uses: 3,
        maxUses: 0,
        expiresAt: null,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  // --- Server 2: Design Club (owned by Mira, discoverable) ---
  const designClub = await Server.findOneAndUpdate(
    { seedKey: "server-design-club" },
    {
      $set: {
        seedKey: "server-design-club",
        name: "Design Club",
        description: "Critiques, inspo, and portfolio nights for product designers.",
        iconColor: "#EB459E",
        ownerId: miraId,
        discoverable: true,
        memberCount: 4,
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  const designAdmin = await Role.findOneAndUpdate(
    { seedKey: "role-design-admin" },
    { $set: { seedKey: "role-design-admin", serverId: designClub._id, name: "Admin", color: "#E67E22", permissions: ADMIN_ROLE_PERMISSIONS, position: 2, hoist: true, mentionable: true } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  await Role.findOneAndUpdate(
    { seedKey: "role-design-everyone" },
    { $set: { seedKey: "role-design-everyone", serverId: designClub._id, name: "@everyone", color: "#99AAB5", permissions: DEFAULT_ROLE_PERMISSIONS, position: 0, hoist: false, mentionable: false } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  const designMembers = [
    { key: "member-design-mira", userId: miraId, roles: [designAdmin._id] },
    { key: "member-design-nova", userId: novaId, roles: [] },
    { key: "member-design-cleo", userId: cleoId, roles: [] },
    { key: "member-design-ada", userId: adaId, roles: [] },
  ];
  for (const m of designMembers) {
    await Member.findOneAndUpdate(
      { seedKey: m.key },
      { $set: { seedKey: m.key, serverId: designClub._id, userId: m.userId, nickname: "", roleIds: m.roles, joinedAt: new Date("2026-11-22T10:00:00Z") } },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
  }
  const designCat = await Category.findOneAndUpdate(
    { seedKey: "cat-design-text" },
    { $set: { seedKey: "cat-design-text", serverId: designClub._id, name: "Text Channels", position: 0 } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  const designGeneral = await Channel.findOneAndUpdate(
    { seedKey: "channel-design-general" },
    { $set: { seedKey: "channel-design-general", serverId: designClub._id, categoryId: designCat._id, type: "text", name: "general", topic: "Design chat", position: 0, nsfw: false, slowmodeSeconds: 0, parentThreadId: null } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  await Channel.findOneAndUpdate(
    { seedKey: "channel-design-crit" },
    { $set: { seedKey: "channel-design-crit", serverId: designClub._id, categoryId: designCat._id, type: "text", name: "critiques", topic: "Post work for feedback", position: 1, nsfw: false, slowmodeSeconds: 0, parentThreadId: null } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  await Invite.findOneAndUpdate(
    { seedKey: "invite-design-welcome" },
    { $set: { seedKey: "invite-design-welcome", serverId: designClub._id, code: "designclub", createdBy: miraId, uses: 1, maxUses: 0, expiresAt: null } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  // --- Messages in Nova Devs #general ---
  const generalId = novaChannelIds.get("channel-nova-general")!;
  const showcaseId = novaChannelIds.get("channel-nova-showcase")!;
  const announceId = novaChannelIds.get("channel-nova-announcements")!;

  const seedMessages: Array<Record<string, unknown>> = [
    { seedKey: "msg-nova-1", channelId: generalId, serverId: novaDevs._id, authorId: novaId, content: "Welcome to Nova Devs! This is a local demo server — everything here is fictional and stored in your local MongoDB.", replyToId: null, threadId: null, editedAt: null, pinned: true, reactions: [{ emoji: "👋", userIds: [miraId, eliId] }, { emoji: "🔥", userIds: [noorId] }], createdAt: new Date("2026-12-10T09:00:00Z") },
    { seedKey: "msg-nova-2", channelId: generalId, serverId: novaDevs._id, authorId: miraId, content: "The new sidebar layout is live in the demo. Categories collapse, voice channels show who's inside — very Discord.", replyToId: null, threadId: null, editedAt: null, pinned: false, reactions: [{ emoji: "❤️", userIds: [novaId, cleoId] }], createdAt: new Date("2026-12-10T09:05:00Z") },
    { seedKey: "msg-nova-3", channelId: generalId, serverId: novaDevs._id, authorId: eliId, content: "Polling every 4s keeps chat feeling live without WebSockets. Good enough for a local reference, and the API is shaped for a real gateway later.", replyToId: null, threadId: null, editedAt: null, pinned: false, reactions: [], createdAt: new Date("2026-12-10T09:12:00Z") },
    { seedKey: "msg-nova-4", channelId: generalId, serverId: novaDevs._id, authorId: noorId, content: "Reminder: try the Lounge voice channel — join, mute, toggle camera. It's simulated presence, no audio leaves your machine.", replyToId: null, threadId: null, editedAt: null, pinned: false, reactions: [{ emoji: "🎧", userIds: [ivyId] }], createdAt: new Date("2026-12-10T09:20:00Z") },
    { seedKey: "msg-nova-5", channelId: generalId, serverId: novaDevs._id, authorId: ivyId, content: "Just pinned the welcome message. Hover any message to reply, react, or pin it yourself (mods can pin too).", replyToId: null, threadId: null, editedAt: null, pinned: false, reactions: [], createdAt: new Date("2026-12-10T09:26:00Z") },
    { seedKey: "msg-nova-6", channelId: showcaseId, serverId: novaDevs._id, authorId: cleoId, content: "Shipped the landing page mock today — posting the Figma link in critiques over in Design Club.", replyToId: null, threadId: null, editedAt: null, pinned: false, reactions: [{ emoji: "🎉", userIds: [miraId, novaId, ivyId] }], createdAt: new Date("2026-12-11T14:00:00Z") },
    { seedKey: "msg-nova-7", channelId: announceId, serverId: novaDevs._id, authorId: novaId, content: "📢 Nova Devs is now discoverable! Find us via the compass (Discover) in the left rail. Invite code: novadev1", replyToId: null, threadId: null, editedAt: null, pinned: true, reactions: [{ emoji: "🚀", userIds: [eliId, noorId, miraId] }], createdAt: new Date("2026-12-11T15:00:00Z") },
    { seedKey: "msg-design-1", channelId: designGeneral._id, serverId: designClub._id, authorId: miraId, content: "Welcome to Design Club! Drop your latest work in #critiques — kind, specific feedback only.", replyToId: null, threadId: null, editedAt: null, pinned: true, reactions: [{ emoji: "🎨", userIds: [cleoId, novaId] }], createdAt: new Date("2026-12-09T11:00:00Z") },
  ];
  for (const msg of seedMessages) {
    await Message.findOneAndUpdate(
      { seedKey: msg.seedKey as string },
      { $set: msg },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
  }

  // --- Demo thread under #general (issue #1) ---
  const demoThread = await Channel.findOneAndUpdate(
    { seedKey: "thread-nova-deploy" },
    {
      $set: {
        seedKey: "thread-nova-deploy",
        serverId: novaDevs._id,
        categoryId: catText._id,
        type: "text",
        name: "Deploy checklist",
        topic: "",
        position: 0,
        nsfw: false,
        slowmodeSeconds: 0,
        parentThreadId: generalId,
        archivedAt: null,
        createdById: novaId,
        participantIds: [novaId, miraId, eliId],
        lastActivityAt: new Date("2026-12-12T11:30:00Z"),
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  const threadMessages: Array<Record<string, unknown>> = [
    { seedKey: "msg-thread-1", channelId: demoThread._id, serverId: novaDevs._id, authorId: novaId, content: "Thread for the Friday deploy — checklist lives here so #general stays readable.", replyToId: null, threadId: demoThread._id, editedAt: null, pinned: false, reactions: [], createdAt: new Date("2026-12-12T11:00:00Z") },
    { seedKey: "msg-thread-2", channelId: demoThread._id, serverId: novaDevs._id, authorId: miraId, content: "I'll run the smoke tests once the build lands.", replyToId: null, threadId: demoThread._id, editedAt: null, pinned: false, reactions: [{ emoji: "👍", userIds: [novaId] }], createdAt: new Date("2026-12-12T11:15:00Z") },
    { seedKey: "msg-thread-3", channelId: demoThread._id, serverId: novaDevs._id, authorId: eliId, content: "DB migration is staged locally. Rolling back is one command if smoke fails.", replyToId: null, threadId: demoThread._id, editedAt: null, pinned: false, reactions: [], createdAt: new Date("2026-12-12T11:30:00Z") },
  ];
  for (const msg of threadMessages) {
    await Message.findOneAndUpdate(
      { seedKey: msg.seedKey as string },
      { $set: msg },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
  }

  // --- Demo poll in #general (issue #3) ---
  await Message.findOneAndUpdate(
    { seedKey: "msg-poll-demo" },
    {
      $set: {
        seedKey: "msg-poll-demo",
        channelId: generalId,
        serverId: novaDevs._id,
        authorId: noorId,
        content: "Demo night this week — which slot works best?",
        replyToId: null,
        threadId: null,
        editedAt: null,
        pinned: false,
        reactions: [],
        poll: {
          options: [
            { label: "Friday 6pm", userIds: [miraId, eliId] },
            { label: "Saturday 11am", userIds: [novaId] },
            { label: "Sunday 4pm", userIds: [] },
          ],
          allowMultiple: false,
          endsAt: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
          endedAt: null,
        },
        createdAt: new Date("2026-12-12T12:00:00Z"),
      },
    },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  // --- Friends ---
  const friendRows: Array<Record<string, unknown>> = [
    { seedKey: "friend-nova-mira", userId: novaId, friendId: miraId, status: "accepted", requestedBy: novaId },
    { seedKey: "friend-nova-eli", userId: novaId, friendId: eliId, status: "accepted", requestedBy: eliId },
    { seedKey: "friend-nova-noor", userId: novaId, friendId: noorId, status: "pending", requestedBy: noorId },
    { seedKey: "friend-nova-cleo", userId: novaId, friendId: cleoId, status: "pending", requestedBy: novaId },
    { seedKey: "friend-mira-ada", userId: miraId, friendId: adaId, status: "accepted", requestedBy: miraId },
  ];
  for (const row of friendRows) {
    await Friend.findOneAndUpdate(
      { seedKey: row.seedKey as string },
      { $set: row },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
  }

  // --- DM Nova <-> Mira (channel id mirrors DM id) ---
  let dm = await DM.findOne({ seedKey: "dm-nova-mira" }).lean();
  if (!dm) {
    dm = await DM.create({
      seedKey: "dm-nova-mira",
      participantIds: [novaId, miraId],
      lastMessageAt: new Date("2026-12-12T10:00:00Z"),
    });
  }
  await Channel.findOneAndUpdate(
    { _id: dm._id },
    {
      $setOnInsert: {
        _id: dm._id,
        seedKey: `dm-channel-${dm._id.toString()}`,
        serverId: null,
        categoryId: null,
        type: "text",
        name: "Direct Message",
        topic: "",
        position: 0,
        nsfw: false,
        slowmodeSeconds: 0,
        parentThreadId: null,
      },
    },
    { upsert: true },
  );
  const dmMessages: Array<Record<string, unknown>> = [
    { seedKey: "msg-dm-1", channelId: dm._id, serverId: null, authorId: miraId, content: "Hey! The member list grouping by hoisted roles looks great.", replyToId: null, threadId: null, editedAt: null, pinned: false, reactions: [], createdAt: new Date("2026-12-12T09:58:00Z") },
    { seedKey: "msg-dm-2", channelId: dm._id, serverId: null, authorId: novaId, content: "Thanks! Try editing this message — hover it and hit the pencil.", replyToId: null, threadId: null, editedAt: null, pinned: false, reactions: [{ emoji: "👍", userIds: [miraId] }], createdAt: new Date("2026-12-12T10:00:00Z") },
  ];
  for (const msg of dmMessages) {
    await Message.findOneAndUpdate(
      { seedKey: msg.seedKey as string },
      { $set: msg },
      { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
    );
  }

  // --- Voice presence: Mira + Eli in Lounge ---
  const loungeId = novaChannelIds.get("channel-nova-lounge")!;
  await VoiceSession.findOneAndUpdate(
    { seedKey: "voice-mira-lounge" },
    { $set: { seedKey: "voice-mira-lounge", channelId: loungeId, userId: miraId, muted: false, deafened: false, videoOn: true, joinedAt: new Date() } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );
  await VoiceSession.findOneAndUpdate(
    { seedKey: "voice-eli-lounge" },
    { $set: { seedKey: "voice-eli-lounge", channelId: loungeId, userId: eliId, muted: true, deafened: false, videoOn: false, joinedAt: new Date() } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  );

  void renId;
  void adaId;

  const counts = await Promise.all([
    User.countDocuments(),
    Server.countDocuments(),
    Member.countDocuments(),
    Channel.countDocuments(),
    Message.countDocuments(),
    Friend.countDocuments(),
    DM.countDocuments(),
  ]);
  console.log(
    `Discord demo seed complete (safe upserts): ${counts[0]} users, ${counts[1]} servers, ${counts[2]} members, ${counts[3]} channels, ${counts[4]} messages, ${counts[5]} friendships, ${counts[6]} DMs.`,
  );
  console.log("Demo login: nova@demo.test / demo12345 (all seeded users share this password)");
}

seed()
  .catch((error: unknown) => {
    console.error("Seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
