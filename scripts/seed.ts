/**
 * Idempotent local demo data. Run with `npm run seed` after setting MONGODB_URI.
 * Existing records are never overwritten. The stable IDs identify only this demo.
 * Demo login: alexii_demo@example.test / DemoDiscord!2026
 */
import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { connectDB } from '../server/db';
import { User, Guild, Channel, Message, Relationship, Role, Reaction, ReadState, Invite } from '../models';

const namespace = 'discord-clone-demo-v1';
const id = (key: string) => new mongoose.Types.ObjectId(createHash('sha256').update(namespace + ':' + key).digest('hex').slice(0, 24));
const now = Date.now();
const minutesAgo = (minutes: number) => new Date(now - minutes * 60_000);
const daysAgo = (days: number) => new Date(now - days * 86_400_000);

const palettes = [
  ['#102440','#4777a9','#d3e6ff'], ['#522741','#c76f90','#ffe1de'],
  ['#112e29','#2d8962','#b8ef9b'], ['#261f55','#8052cd','#efbfff'],
  ['#39221a','#db7634','#ffe298'], ['#0e344a','#2d9ab4','#b2f2e4'],
  ['#292c3a','#697284','#f4e9cd'], ['#412037','#a34168','#ffafaf'],
];
const svgUrl = (body: string) => 'data:image/svg+xml;base64,' + Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' + body + '</svg>'
).toString('base64');

function avatar(n: number, controller = false): string {
  if (controller) return svgUrl('<rect width="100" height="100" fill="#39a763"/><path d="M30 32 Q37 27 44 31 L46 36 Q50 35 54 36 L56 31 Q63 27 70 32 Q82 43 82 63 Q74 72 65 69 L60 62 Q50 66 40 62 L35 69 Q26 72 18 63 Q18 43 30 32Z" fill="white"/><ellipse cx="39" cy="51" rx="5" ry="6" fill="#39a763"/><ellipse cx="61" cy="51" rx="5" ry="6" fill="#39a763"/>');
  const [dark, mid, light] = palettes[n % palettes.length];
  let stars = '';
  for (let j = 0; j < 20; j++) {
    const x = (n * 19 + j * 37 + 7) % 100;
    const y = (n * 13 + j * 23 + 11) % 73;
    stars += '<circle cx="' + x + '" cy="' + y + '" r="' + (j % 3 === 0 ? 1.4 : 0.65) + '" fill="' + light + '" opacity=".8"/>';
  }
  const peak = 21 + (n * 11 % 35);
  return svgUrl('<defs><linearGradient id="g" x2=".9" y2="1"><stop stop-color="' + dark + '"/><stop offset=".6" stop-color="' + mid + '"/><stop offset="1" stop-color="' + dark + '"/></linearGradient></defs><rect width="100" height="100" fill="url(#g)"/>' +
    '<circle cx="' + (25 + n * 7 % 55) + '" cy="27" r="15" fill="' + light + '" opacity=".72"/>' + stars +
    '<path d="M0 72 L' + peak + ' 39 L53 68 L74 43 L100 69 V100 H0Z" fill="' + mid + '"/>' +
    '<path d="M0 83 Q21 56 45 77 T100 65 V100 H0Z" fill="' + dark + '"/>' +
    '<path d="M0 91 Q28 70 52 87 T100 78" stroke="' + light + '" stroke-width="2" fill="none" opacity=".6"/>');
}
function icon(n: number, letter: string): string {
  const [dark, mid, light] = palettes[(n + 3) % palettes.length];
  return svgUrl('<rect width="100" height="100" rx="25" fill="' + dark + '"/><path d="M0 77 L100 12 V100 H0Z" fill="' + mid + '"/><path d="M10 80 L90 28" stroke="' + light + '" opacity=".45" stroke-width="3"/><text x="50" y="66" text-anchor="middle" font-family="Arial,sans-serif" font-weight="bold" font-size="48" fill="' + light + '">' + letter + '</text>');
}

const names = ['X Æ A-Xii', 'Gargie', '! Ash', 'Tiffany', 'mysticalmermaid', 'Rex', 'Alyssa', 'yona', 'Z', 'Riahh.', 'NetherX', 'Technosteven', 'technoman', 'littlemissbell', 'Tempest', 'Ada Wong', 'Anya.11', 'ninii / Archi', 'saruma', 'StarrLord', 'Lord Voldemort', 'Nova', 'Kairo', 'Orbit'];
const usernames = ['alexii_demo', 'gargie0868', 'ash_demo', 'tiffany_demo', 'mermaid_demo', 'rex_demo', 'alyssa_demo', 'yona_demo', 'z_demo', 'riahh_demo', 'netherx_demo', 'technosteven_demo', 'technoman_demo', 'littlemissbell_demo', 'tempest_demo', 'adawong_demo', 'anya_demo', 'ninii_demo', 'saruma_demo', 'starrlord_demo', 'voldemort_demo', 'nova_demo', 'kairo_demo', 'orbit_demo'];
const guildNames = ['Keystone', 'Arcane Circle', 'Foundry', 'Studio North', 'Nightfall', 'Aurora', 'Black Lantern', 'Nova Labs', 'Lunar Lounge', 'Pixel Workshop', 'Vertex', 'The Observatory'];
const conversation = [
  [1, 'No, I didnt.'],
  [0, 'oh then you might need to give a bit of more focused sessions I guess'],
  [0, 'so have you started the syllabus already or not yet'],
  [1, "I have i am done with 1,2 and central tendencies. I’m just having a hard time navigating as to what should be done next and allocating my time with it as I also have other subjects to do rn"],
  [0, 'after these you might be next be moving to measure of dispersion and moments I guess'],
  [0, 'have you found what you already studied a revision kind or more like you need to give some effort to it?'],
  [1, 'Yess, umm i need to give more effort to it.'],
  [0, 'were you good in it during 10th?'],
  [1, 'Btw, thank you soo much, for the help you, i really appreciate it!!!!!'],
  [0, 'also ur syllabus have few practicals listed do those have anything to do with exams'],
  [0, 'yeah alright'],
  [1, 'Umm noo, its one of the sole reason why i am in arts.'],
  [1, 'They dont'],
  [0, 'just go and practice might be good till exam then'],
  [1, 'Yepp'],
  [0, 'okay good luck'],
  [1, 'Thankss!!'],
] as const;

async function insertOnce(model: mongoose.Model<any>, docs: Record<string, unknown>[]) {
  if (!docs.length) return;
  await model.bulkWrite(docs.map(doc => ({
    updateOne: {
      filter: { _id: doc._id },
      update: { $setOnInsert: doc },
      upsert: true,
      timestamps: false,
    },
  })), { ordered: true });
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required. Load .env.local or export it before seeding.');
  await connectDB();
  const passwordHash = await bcrypt.hash('DemoDiscord!2026', 12);
  const users = names.map((name, i) => ({
    _id: id('user:' + i), username: usernames[i], email: usernames[i] + '@example.test',
    passwordHash, displayName: name, avatar: avatar(i, i === 1),
    status: i === 0 ? 'idle' : i % 7 === 0 ? 'dnd' : i % 6 === 0 ? 'invisible' : 'online',
    bio: '',
    createdAt: daysAgo(100 - i * 2), updatedAt: minutesAgo(i),
  }));
  // Detect collisions before inserting anything into a database with existing accounts.
  for (const user of users) {
    const found = await User.findOne({ $or: [{ _id: user._id }, { username: user.username }, { email: user.email }] }).select('username email').lean() as { _id: mongoose.Types.ObjectId; username: string; email: string } | null;
    if (found && (String(found._id) !== String(user._id) || found.email !== user.email || found.username !== user.username)) {
      throw new Error('Existing account conflicts with demo account ' + user.username + '. No data was changed.');
    }
  }
  await insertOnce(User, users);
  const guilds = guildNames.map((name, i) => ({
    _id: id('guild:' + i), name, icon: icon(i, name[0]), ownerId: id('user:0'),
    description: 'A community for ' + name + '.', memberIds: (i === 0 ? users.slice(0, 8) : [users[0], ...users.slice(2, 9 + i % 8)]).map(u => u._id),
    roleIds: [id('role:' + i + ':everyone'), id('role:' + i + ':mod')],
    defaultRoleId: id('role:' + i + ':everyone'), createdAt: daysAgo(80 - i), updatedAt: minutesAgo(20 + i),
  }));
  await insertOnce(Guild, guilds);
  const roles = guilds.flatMap((g, i) => [
    { _id: id('role:' + i + ':everyone'), guildId: g._id, name: '@everyone', color: '#99aab5', permissions: ['view_channel','send_messages','read_history','connect','speak','add_reactions'], position: 0, memberIds: [], createdAt: daysAgo(80-i), updatedAt: daysAgo(80-i) },
    { _id: id('role:' + i + ':mod'), guildId: g._id, name: 'Moderator', color: '#53a4e5', permissions: ['manage_messages','kick_members','create_invites'], position: 1, memberIds: [id(i === 0 ? 'user:1' : 'user:2')], createdAt: daysAgo(80-i), updatedAt: daysAgo(80-i) },
  ]);
  await insertOnce(Role, roles);
  const guildChannels = guilds.flatMap((g, i) => ['general','introductions','announcements','off-topic','projects','General voice','Study room'].map((name, j) => ({
    _id: id('guild-channel:' + i + ':' + j), guildId: g._id, name,
    type: j >= 5 ? 'voice' : j === 2 ? 'announcement' : 'text',
    position: j, topic: j === 0 ? 'Welcome to ' + g.name : '',
    createdAt: daysAgo(70-i), updatedAt: daysAgo(70-i),
  })));
  const dms = users.slice(1, 22).map((u, i) => ({
    _id: id('dm:' + i), name: u.displayName, type: 'dm', guildId: null,
    recipientIds: [id('user:0'), u._id], createdAt: daysAgo(30 + i),
    updatedAt: minutesAgo(i === 0 ? 1 : i * 73 + 20),
  }));
  await insertOnce(Channel, [...guildChannels, ...dms]);
  const relationships = users.slice(1, 19).map((u, i) => ({
    _id: id('relationship:' + i), userId: id('user:0'), recipientId: u._id,
    type: 'friend', createdAt: daysAgo(20+i), updatedAt: daysAgo(20+i),
  }));
  await insertOnce(Relationship, relationships);
  const messages: Record<string, unknown>[] = [];
  conversation.forEach(([author, content], i) => {
    messages.push({ _id: id('conversation:' + i), channelId: dms[0]._id, authorId: users[author]._id, content,
      ...(i === 6 ? { replyToId: id('conversation:4') } : {}),
      createdAt: minutesAgo(34 - i * 2), updatedAt: minutesAgo(34 - i * 2) });
  });
  const dmLines = ['Hey! How’s it going?', 'Pretty good, thanks for asking!', 'Sounds good ✨'];
  dms.slice(1).forEach((dm, i) => dmLines.forEach((content, j) => {
    const time = minutesAgo((i + 1) * 73 + 25 - j * 2);
    messages.push({ _id: id('dm-message:' + i + ':' + j), channelId: dm._id, authorId: users[j === 1 ? 0 : i + 2]._id, content, createdAt: time, updatedAt: time });
  }));
  guilds.forEach((g, i) => {
    ['Welcome everyone! Glad you’re here.', 'What are you working on today?', 'I’ll share an update soon.'].forEach((content, j) => {
      const time = minutesAgo(120 - j * 12 + i);
      messages.push({ _id: id('guild-message:' + i + ':' + j), channelId: id('guild-channel:' + i + ':0'), authorId: users[i > 0 && j === 1 ? 3 : j]._id, content, createdAt: time, updatedAt: time });
    });
  });
  await insertOnce(Message, messages);
  await insertOnce(Reaction, [{ _id: id('reaction:0'), messageId: id('conversation:15'), userId: id('user:1'), emoji: '👍', createdAt: minutesAgo(3), updatedAt: minutesAgo(3) }]);
  await insertOnce(ReadState, dms.map((dm, i) => ({
    _id: id('read:' + i), userId: id('user:0'), channelId: dm._id,
    lastReadMessageId: i === 0 ? id('conversation:16') : id('dm-message:' + (i-1) + ':2'),
    createdAt: minutesAgo(1), updatedAt: minutesAgo(1),
  })));
  await insertOnce(Invite, [{ _id: id('invite:0'), code: 'demokeystone', guildId: guilds[0]._id, creatorId: users[0]._id, createdAt: daysAgo(1), updatedAt: daysAgo(1) }]);
  console.log('Demo data ready. Login with alexii_demo@example.test / DemoDiscord!2026');
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => mongoose.disconnect());
