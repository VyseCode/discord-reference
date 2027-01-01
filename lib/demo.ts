import type { Bootstrap, Channel, Guild, Message, Relationship, User } from "./types";
import { demoRewardsRequest } from "./demo-rewards";

// The demo is entirely local to this browser. It never creates a server account.
const KEY = "discord-clone-demo-v1";
type DemoState = {
  boot: Bootstrap;
  messages: Record<string, Message[]>;
  directory: User[];
  invites: Record<string, string>;
  roles: Record<string, any[]>;
  archived?: Record<string, { guild: Guild; channels: Channel[] }>;
  artVersion?: number;
};
const fixedId = (n: number) => n.toString(16).padStart(24, "0");
export const DEMO_CHANNEL_ID = fixedId(117);
const newId = () => {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
};
const svgUrl = (svg: string) => "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
const mark = '<path fill="white" d="M26.7 2.2A26 26 0 0 0 20.3.3l-.8 1.7a24 24 0 0 0-7 0L11.7.3a26 26 0 0 0-6.4 2C1.3 8.2.2 14 .8 19.7a26 26 0 0 0 7.9 4l1.6-2.6-2.4-1.2.6-.5a18.4 18.4 0 0 0 15 0l.6.5-2.4 1.2 1.6 2.6a26 26 0 0 0 7.9-4c.7-6.5-1.2-12.3-4.5-17.5ZM10.8 15.9c-1.5 0-2.7-1.4-2.7-3.1s1.2-3.1 2.7-3.1 2.7 1.4 2.7 3.1-1.2 3.1-2.7 3.1Zm10.4 0c-1.5 0-2.7-1.4-2.7-3.1s1.2-3.1 2.7-3.1 2.7 1.4 2.7 3.1-1.2 3.1-2.7 3.1Z"/>';
function discordAvatar(color: string) {
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="${color}"/><g transform="translate(24 30) scale(1.65)">${mark}</g></svg>`);
}
function artAvatar(seed: number) {
  const palettes = [
    ["#080d22","#172541","#6e88ae","#c7d7f7"], ["#21161a","#45332d","#9f8873","#e6d7b3"],
    ["#201554","#4344c8","#f3bf39","#ffe7a3"], ["#091d2a","#146a81","#f59239","#ffcb59"],
    ["#404346","#78888f","#b2babc","#e1e4e2"], ["#231b35","#60508c","#c798c0","#ecd2e2"],
    ["#182820","#426e50","#9fb9a1","#e1ddac"], ["#402032","#b44d7c","#e8a0b7","#f6c2d4"],
  ];
  const p = palettes[seed % palettes.length];
  let lines = "";
  for (let n = 0; n < 14; n++) {
    const x = (n * 29 + seed * 11) % 105, y = (n * 43 + seed * 7) % 105;
    lines += `<path d="M${x-30} ${y+18} Q${x+5} ${y-22} ${x+38} ${y-8} L${x+6} ${y+30}Z" fill="${p[(n % 3)+1]}" opacity="${.25+(n%4)*.13}"/>`;
  }
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><radialGradient id="g"><stop stop-color="${p[2]}"/><stop offset="1" stop-color="${p[0]}"/></radialGradient><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".11" numOctaves="3" seed="${seed}"/><feColorMatrix type="saturate" values="0"/></filter></defs><rect width="100" height="100" fill="url(#g)"/>${lines}<rect width="100" height="100" filter="url(#n)" opacity=".2" style="mix-blend-mode:screen"/></svg>`);
}
function serverIcon(seed: number) {
  // Each community has its own small illustration, designed to read at 40 px.
  const art = [
    `<rect width="100" height="100" fill="#080b13"/><path d="M24 16v69h11V56l32 29h16L46 49l32-33H62L35 43V16Z" fill="#153e90"/><path d="M25 16v68h7V52l36 31h11L42 48l31-32H61L32 44V16Z" fill="url(#blue)"/>`,
    `<rect width="100" height="100" fill="#080b0a"/><circle cx="50" cy="50" r="39" stroke="#258c48" stroke-width="3" fill="#101914"/><path d="M50 12 42 52 19 78l30-14 32 14-24-26Z" fill="#526a58"/><path d="M50 18v44l-24 14 17-29Zm3 12 5 27 17 17-21-12Z" fill="#83b692"/><path d="M49 17 47 57l4 17 3-16Z" fill="#d5e7dc"/>`,
    `<rect width="100" height="100" fill="#fc601b"/><g fill="white" font-family="Arial,sans-serif" font-weight="900" text-anchor="middle"><text x="49" y="44" font-size="43">fo</text><text x="49" y="80" font-size="39">ss</text></g>`,
    `<rect width="100" height="100" fill="#242527"/><path d="M12 51 29 43l14 10 13-14 14 8 18-12" stroke="#54575b" stroke-width="3" fill="none"/><text x="50" y="62" text-anchor="middle" font-family="Arial" font-size="16" fill="#d9d9dc">pixel</text>`,
    `<rect width="100" height="100" fill="#184be5"/><path d="M12 59c0-17 11-27 25-29 11-19 44-17 51 11l-13 5c-6-18-30-22-38-4-13-1-18 7-19 17Z" fill="#d5e9ff"/><path d="M24 77c4-14 14-21 29-20 11-11 31-10 44 5v20H23Z" fill="#8eb9fa"/><path d="m39 64 12-8 13 10-8 15H41Z" fill="#f4f9ff"/>`,
    `<rect width="100" height="100" fill="url(#sky)"/><circle cx="72" cy="24" r="11" fill="#ffe6a8"/><path d="m0 56 22-24 18 14 18-20 42 37v37H0Z" fill="#526d81"/><path d="m0 72 32-28 24 23 19-19 25 24v28H0Z" fill="#27463d"/><path d="M0 81q32-14 59 1t41-5v23H0Z" fill="#609a93"/><path d="m10 90 57-3 25 5" stroke="#c6d9bc" fill="none" stroke-width="2"/>`,
    `<rect width="100" height="100" fill="#08122d"/><circle cx="60" cy="38" r="25" fill="url(#blue)"/><path d="M0 68 18 52l16 8 20-16 25 22 21-8v42H0Z" fill="#142452"/><path d="M0 82 22 62l26 15 26-13 26 17v19H0Z" fill="#122c73"/><path d="m10 86 27-8 19 7 36-8" stroke="#4185c8" stroke-width="3" fill="none"/>`,
    `<rect width="100" height="100" fill="#743acb"/><g fill="none" stroke="#e5d1ff" stroke-width="7"><ellipse cx="50" cy="50" rx="34" ry="13" transform="rotate(-39 50 50)"/><ellipse cx="50" cy="50" rx="34" ry="13" transform="rotate(45 50 50)"/></g><circle cx="50" cy="50" r="9" fill="#fff"/>`,
    `<rect width="100" height="100" fill="#151617"/><path d="m11 29 28 8 12 11 12-11 27-8-14 28-18 21-8 8-9-8-18-21Z" fill="#e8e9e8"/><path d="m21 41 24 9-6 10Zm58 0-24 9 6 10ZM42 69l8 8 8-8-8 3Z" fill="#292a2d"/>`,
    `<rect width="100" height="100" fill="#0c1118"/><path d="M13 18 41 34l10 23 12-22 25-18-18 34-21 34-19-33Z" fill="#e43d42"/><path d="m16 18 25 12 10 22-10-10Zm70 0L61 32 50 56l14-15Z" fill="#fff"/><path d="m39 56 10 24 12-26-12 13Z" fill="#aab1b5"/>`,
    `<rect width="100" height="100" fill="#111214"/><rect x="13" y="18" width="74" height="64" rx="9" stroke="white" stroke-width="4" fill="none"/><g font-family="Arial,sans-serif" font-weight="bold" fill="white" text-anchor="middle"><text x="50" y="49" font-size="27">LAB</text><text x="50" y="71" font-size="15">CENTRAL</text></g>`,
    `<rect width="100" height="100" fill="#21110d"/><g stroke="#f56c20" stroke-width="4" fill="none"><path d="m50 24 24 14v27L50 79 26 65V38Z"/><path d="m50 34 15 9v16l-15 9-15-9V43Zm0 0v-17m24 21 13-8M74 65l13 8M26 38 13 30m13 35-13 8"/></g><circle cx="50" cy="51" r="7" fill="#f56c20"/>`,
    `<rect width="100" height="100" fill="#76b900"/><path d="M10 48q32-37 77-15v37Q44 89 12 51q32-27 64-12v23Q49 72 26 51q18-17 40-8v13q-17 7-27-5 13-10 24-3" fill="none" stroke="#0c1805" stroke-width="6" stroke-linejoin="round"/>`,
    `<rect width="100" height="100" fill="#071107"/><path d="M8 48q37-39 81-12v31Q47 82 12 51q31-28 66-13v23Q51 70 25 51q20-18 41-7v14q-17 5-27-7 14-11 24-3" fill="none" stroke="#78b900" stroke-width="6" stroke-linejoin="round"/>`,
    `<rect width="100" height="100" fill="#241225"/><path d="m9 24 31 17 11 25 10-24 30-19-17 37-24 25-24-28Z" fill="#c72b56"/><path d="m22 27 23 12 6 12 9-13 20-10-25 32-6 12-6-14Z" fill="#ff5574"/>`,
    `<rect width="100" height="100" fill="#0a1327"/><path d="M18 39 33 22h34l16 17-33 42Z" fill="#2381d4" stroke="#8ed8ff" stroke-width="2"/><path d="m18 39 65 0M33 22l17 59 17-59M33 22l17 17 17-17" stroke="#9cdcff" fill="none" stroke-width="2"/>`,
    `<rect width="100" height="100" fill="url(#pastel)"/><path d="M50 51c-15-28-33-20-33-4s18 23 33 4c15-28 33-24 33-4S65 74 50 51Z" fill="none" stroke="#3344ae" stroke-width="7"/><path d="M50 51c-15-28-33-20-33-4s18 23 33 4c15-28 33-24 33-4S65 74 50 51Z" fill="none" stroke="#ed70c5" stroke-width="3"/>`,
    `<rect width="100" height="100" fill="#eff2f4"/><path d="M15 13h64L50 40 36 28H15Zm70 20v54H23l29-29 15 15h18ZM16 43l21 15-21 22Z" fill="#111923"/><path d="m46 47 33-32v15L55 55Z" fill="#1c2630"/>`,
    `<rect width="100" height="100" fill="#16211e"/><g stroke="#62776d" stroke-width="2" fill="none"><path d="m12 64 38-46 38 46H12Zm12 0 26-33 26 33M50 18v62M12 64l38 16 38-16M24 64l26 16 26-16"/><path d="M35 48h30"/></g>`,
    `<rect width="100" height="100" fill="#131522"/><path d="M15 56q-1-26 17-38M85 56q1-26-17-38" fill="none" stroke="#f39b30" stroke-width="6"/><path d="m19 61 15-11 11 17 5-28 9 25 12-14 14 11" fill="none" stroke="#6e76ed" stroke-width="5"/><path d="M28 78q22 10 44 0" stroke="#e45c84" stroke-width="4" fill="none"/>`
  ];
  const picture = art[seed % art.length];
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="blue" x2="1" y2="1"><stop stop-color="#5ebcff"/><stop offset=".5" stop-color="#1760e3"/><stop offset="1" stop-color="#112d74"/></linearGradient><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#7db5d5"/><stop offset="1" stop-color="#e3b081"/></linearGradient><linearGradient id="pastel" x2="0" y2="1"><stop stop-color="#f4a9d7"/><stop offset=".5" stop-color="#f1dba0"/><stop offset="1" stop-color="#80d2d6"/></linearGradient></defs>${picture}</svg>`);
}
function seed(): DemoState {
  const me: User = { _id: fixedId(1), username: "x.a-xii", displayName: "X Æ A-Xii", tag: "MATH", avatar: artAvatar(0), status: "idle", createdAt: "2026-10-01T12:00:00Z" };
  const names = ["! Ash","Tiffany","mysticalmermaid","! ʀᴇx","Alyssa","yona","Z","ʊ ur horror ʊ","Riahh.","Discord","NetherX","Technosteven","technoman","littlemissbell","Tempest","Ada Wong | Studying","Anya.11","Gargie","ninii / Archi","saruma","StarrLord","Lord Voldemort"];
  const directory: User[] = [me, ...names.map((name, i): User => ({
    _id: fixedId(10+i), username: name === "Gargie" ? "gargie0868" : name.toLowerCase().replace(/[^a-z0-9]/g,"") + (i+1),
    displayName: name, avatar: name === "Gargie" || name === "Discord" ? discordAvatar(name === "Gargie" ? "#3ba55d" : "#5865f2") : artAvatar(i+1),
    status: i === 17 ? "offline" : (i % 4 === 0 ? "idle" : i % 7 === 0 ? "dnd" : "online"),
    createdAt: "2026-10-13T12:00:00Z"
  }))];
  const dms: Channel[] = directory.slice(1).map((u, i) => ({
    _id: fixedId(100+i), name: u.displayName || u.username, type: "dm", recipientIds: [me._id, u._id], recipients: [me,u]
  }));
  const guildNames = ["Kairo","Nightfall","Forum Studio","Pixel Realm","Arcade Hub","Blue Horizon","Sky Network","Aether","Raven Club","Nova Guild","Lab Central","Orbit","NVIDIA Community","Green Room","Valorant Lounge","Diamond Club","Moonlight","Cyber Station","Game Dev","Spectrum","Infinite","Community"];
  const guilds: Guild[] = guildNames.map((name, i) => ({ _id: fixedId(200+i), name, icon: serverIcon(i), ownerId: me._id, memberIds: i === 1 ? [me._id, fixedId(27)] : [me._id] }));
  const channels: Channel[] = guilds.flatMap((g, i) => [
    { _id: fixedId(300+i*3), guildId: g._id, name: "general", type: "text" as const, position: 0 },
    { _id: fixedId(301+i*3), guildId: g._id, name: "introductions", type: "text" as const, position: 1 },
    { _id: fixedId(302+i*3), guildId: g._id, name: "General", type: "voice" as const, position: 2 }
  ]);
  const gargie = directory.find(u => u.displayName === "Gargie")!;
  const dm = dms.find(c => c.recipientIds?.includes(gargie._id))!;
  const lines: [boolean,string,number][] = [
    [false,"so you didn't had mathematics in ur 12th?",0],
    [true,"No, i didnt.",0],
    [false,"oh then you might need to give a bit of more focused sessions I guess",1],
    [false,"so have you started the syllabus already or not yet",1],
    [true,"I have i am done with 1,2 and central tendencies. I'm just having a hard time navigating as to what should be done next and allocating my time with it as i also have other subjects to for rn",3],
    [false,"after these you might be next be moving to measure of dispersion and moments I guess",8],
    [false,"have you found what you already studied a revision kind or more like you need to give some effort to it?",8],
    [true,"Yess, umm i need to give more effort to it.",12],
    [false,"were you good in it during 10th?\\",12],
    [true,"Btw, thank youu soo much, for the help you, i really appreciate it!!!!!",12],
    [false,"also ur syllabus have few practicals listed do those have anything to do with exams",13],
    [false,"yeah alright",13],
    [true,"Umm noo, its one of the sole reason why i am in arts.",13],
    [true,"They dont",13],
    [false,"just go and practice might be good till exam then",14],
    [true,"Yepp",14],
    [false,"okay good luck",14],
    [true,"Thankss!!",14]
  ];
  const replies: Record<number,number> = { 7:5, 11:9, 12:8, 13:10, 14:9 };
  const messages: Message[] = lines.map(([isGargie, content, minute], i) => ({
    _id: fixedId(500+i), channelId: dm._id, authorId: isGargie ? gargie._id : me._id,
    author: isGargie ? gargie : me, content,
    createdAt: new Date(2026,9,15,22,3+minute,i).toISOString(),
    ...(replies[i] !== undefined ? { replyToId: fixedId(500+replies[i]), replyTo: {
      _id: fixedId(500+replies[i]), content: lines[replies[i]][1], author: lines[replies[i]][0] ? gargie : me
    }} : {})
  }));
  const friends: Relationship[] = directory.slice(1).map((u,i) => ({ _id: fixedId(800+i), userId: me._id, recipientId: u._id, type: "friend", user: u }));
  const byChannel: Record<string,Message[]> = { [dm._id]: messages };
  for (const c of channels.filter(c => c.type === "text")) byChannel[c._id] = [{
    _id: newId(), channelId: c._id, authorId: me._id, author: me, content: "Welcome to #" + c.name + "!", createdAt: new Date().toISOString()
  }];
  return { boot: { user: me, guilds, channels, dms, friends, incoming: [], outgoing: [], blocked: [], readStates: [] }, messages: byChannel, directory, invites: {}, roles: {}, artVersion: 2 };
}
function read(): DemoState {
  if (typeof window === "undefined") return seed();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) {
      const state = JSON.parse(raw) as DemoState;
      const tags: Record<string, string> = { [fixedId(1)]: "MATH", [fixedId(10)]: "⟋⟋⟋", [fixedId(13)]: "RacE", [fixedId(15)]: "FNAF", [fixedId(25)]: "WUWA", [fixedId(28)]: "ST!", [fixedId(29)]: "Zira" };
      const tagUser = (user?: User) => { if (user && tags[user._id] && !user.tag) user.tag = tags[user._id]; };
      tagUser(state.boot.user);
      state.directory.forEach(tagUser);
      state.boot.dms.forEach(c => c.recipients?.forEach(tagUser));
      [...state.boot.friends, ...state.boot.incoming, ...state.boot.outgoing, ...state.boot.blocked].forEach(r => tagUser(r.user));
      Object.values(state.messages).flat().forEach(m => { tagUser(m.author); tagUser(m.replyTo?.author); });
      if (!state.artVersion || state.artVersion < 2) {
        for (let i = 0; i < 22; i++) {
          const guild = state.boot.guilds.find(g => g._id === fixedId(200 + i));
          if (!guild) continue;
          // Only replace the original generated artwork, preserving custom icons.
          if (guild.icon?.startsWith("data:image/svg+xml")) guild.icon = serverIcon(i);
          if (i !== 1 && guild.memberIds) guild.memberIds = guild.memberIds.filter(id => id !== fixedId(27));
        }
        state.artVersion = 2;
        write(state);
      }
      return state;
    }
  } catch { /* Recover from invalid local data. */ }
  const state = seed();
  write(state);
  return state;
}
function write(state: DemoState) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { throw new Error("Browser storage is full. Remove some demo messages or attachments."); }
}
export function demoBootstrap(): Bootstrap { return read().boot; }
export function resetDemo() {
  if (typeof window !== "undefined") window.localStorage.removeItem(KEY);
}
function fail(message: string): never { throw new Error(message); }
function bodyOf(options?: RequestInit): any {
  if (typeof options?.body === "string") {
    try { return JSON.parse(options.body); } catch { return fail("Invalid JSON"); }
  }
  return {};
}
export async function demoRequest(path: string, options?: RequestInit): Promise<any> {
  const state = read(), boot = state.boot, me = boot.user;
  const url = new URL(path.replace(/^\/api(?=\/|$)/, ""), "http://demo.local");
  const parts = url.pathname.split("/").filter(Boolean);
  const method = (options?.method || "GET").toUpperCase(), body = bodyOf(options);
  const save = <T>(result: T): T => { write(state); return result; };
  const findUser = (id: string) => state.directory.find(u => u._id === id) || fail("User not found");
  const findChannel = (id: string) => [...boot.channels, ...boot.dms].find(c => c._id === id) || fail("Channel not found");
  const findGuild = (id: string) => boot.guilds.find(g => g._id === id) || fail("Server not found");
  const allMessages = () => Object.values(state.messages).flat();
  if (parts[0] === "rewards") return save(demoRewardsRequest(state, parts[1], method, body));
  if (parts[0] === "uploads" && method === "POST") {
    const form = options?.body;
    if (!(form instanceof FormData)) fail("Choose a file to upload");
    const file = (form as FormData).get("file");
    if (!(file instanceof File)) fail("Choose a file to upload");
    if (file.size > 1024 * 1024) fail("Demo uploads are limited to 1 MB. Sign in for larger files.");
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Could not read file"));
      reader.readAsDataURL(file);
    });
    return { id: newId(), url, filename: file.name, contentType: file.type, size: file.size };
  }
  if (parts[0] === "bootstrap") return boot;
  if (parts[0] === "auth" && parts[1] === "me") return { user: me };
  if (parts[0] === "channels" && parts[2] === "forum") {
    const channel = findChannel(parts[1]);
    const list = state.messages[channel._id] ||= [];
    const topic = (m: Message) => {
      const split = m.content.indexOf("\n");
      const replies = list.filter(r => r.replyToId === m._id);
      return { ...m, title: split < 0 ? m.content : m.content.slice(0, split), body: split < 0 ? "" : m.content.slice(split + 1),
        replyCount: replies.length, lastReplyAt: replies.at(-1)?.createdAt || null };
    };
    const root = parts[3] ? list.find(m => m._id === parts[3] && !m.replyToId) || fail("Post not found") : null;
    if (method === "GET") {
      let rows = list.filter(m => root ? m.replyToId === root._id : !m.replyToId);
      if (!root) rows = rows.slice().reverse();
      const cursor = url.searchParams.get("cursor");
      if (cursor) { const index = rows.findIndex(m => m._id === cursor); if (index >= 0) rows = rows.slice(index + 1); }
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 30));
      const nextCursor = rows.length > limit ? rows[limit - 1]._id : null;
      return root ? { topic: topic(root), replies: rows.slice(0, limit), nextCursor }
        : { topics: rows.slice(0, limit).map(topic), nextCursor };
    }
    if (method === "POST") {
      const text = String(body.body || "").trim();
      if (!text || (!root && !String(body.title || "").trim())) fail("Post text is required");
      const message: Message = { _id: newId(), channelId: channel._id, authorId: me._id, author: me,
        content: root ? text : String(body.title).trim() + "\n" + text, createdAt: new Date().toISOString(),
        ...(root ? { replyToId: root._id } : {}) };
      list.push(message);
      return save(root ? { reply: message } : { topic: topic(message) });
    }
  }
  if (parts[0] === "channels" && parts[2] === "messages") {
    const channel = findChannel(parts[1]), list = state.messages[channel._id] ||= [];
    if (method === "GET") {
      let end = list.length;
      const before = url.searchParams.get("before");
      if (before) {
        const index = list.findIndex(m => m._id === before);
        if (index >= 0) end = index;
        else { const date = new Date(before).getTime(); const n = list.findIndex(m => new Date(m.createdAt).getTime() >= date); if (n >= 0) end = n; }
      }
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 50));
      return { messages: list.slice(Math.max(0, end-limit), end), hasMore: end > limit };
    }
    if (method === "POST") {
      const content = String(body.content || "").trim();
      if (!content && !body.attachments?.length) fail("Message cannot be empty");
      const replyId = body.replyToId || body.replyTo;
      const reply = replyId ? list.find(m => m._id === replyId) : undefined;
      if (replyId && !reply) fail("Reply target not found");
      const message: Message = { _id: newId(), channelId: channel._id, authorId: me._id, author: me, content,
        attachments: body.attachments || [], createdAt: new Date().toISOString(),
        ...(reply ? { replyToId: reply._id, replyTo: { _id: reply._id, content: reply.content, author: reply.author } } : {}) };
      list.push(message);
      return save({ message });
    }
  }
  if (parts[0] === "messages") {
    const message = allMessages().find(m => m._id === parts[1]) || fail("Message not found");
    if (parts[2] === "reactions" && method === "POST") {
      const emoji = String(body.emoji || "").trim() || fail("Emoji required");
      const reactions = message.reactions ||= [];
      const existing = reactions.find(r => r.emoji === emoji);
      if (!existing) reactions.push({ emoji, count: 1, me: true });
      else { existing.me = !existing.me; existing.count += existing.me ? 1 : -1; if (existing.count <= 0) message.reactions = reactions.filter(r => r !== existing); }
      return save({ message });
    }
    if (parts[2] === "pin" && method === "POST") { message.pinned = !message.pinned; return save({ message }); }
    if (message.authorId !== me._id) fail("Only the author can change this message");
    if (method === "PATCH") {
      if (!String(body.content || "").trim() && !message.attachments?.length) fail("Message cannot be empty");
      message.content = String(body.content || "").trim(); message.editedAt = new Date().toISOString();
      return save({ message });
    }
    if (method === "DELETE") {
      state.messages[message.channelId] = (state.messages[message.channelId] || []).filter(m => m._id !== message._id);
      return save({ ok: true });
    }
  }
  if (parts[0] === "social") {
    if (parts.length === 1 && method === "GET") return { friends: boot.friends, incoming: boot.incoming, outgoing: boot.outgoing, blocked: boot.blocked, dms: boot.dms };
    if (parts[1] === "search") {
      const q = (url.searchParams.get("q") || "").toLowerCase();
      return { users: q ? state.directory.filter(u => u._id !== me._id && (u.username + " " + u.displayName).toLowerCase().includes(q)).slice(0,20) : [] };
    }
    if (parts[1] === "requests" && method === "POST") {
      const target = state.directory.find(u => u._id === body.userId || u.username.toLowerCase() === String(body.username || "").toLowerCase()) || fail("User not found");
      if (target._id === me._id) fail("Cannot add yourself");
      if ([...boot.friends, ...boot.incoming, ...boot.outgoing, ...boot.blocked].some(r => r.user?._id === target._id)) fail("Relationship already exists");
      const relationship: Relationship = { _id: newId(), userId: me._id, recipientId: target._id, type: "pending", user: target };
      boot.outgoing.push(relationship); return save({ relationship });
    }
    if (parts[1] === "relationships") {
      const groups = [boot.friends,boot.incoming,boot.outgoing,boot.blocked];
      const relation = groups.flat().find(r => r._id === parts[2]) || fail("Relationship not found");
      const remove = () => groups.forEach(g => { const i = g.findIndex(r => r._id === relation._id); if (i >= 0) g.splice(i,1); });
      if (method === "DELETE" || body.action === "reject" || body.action === "unblock") remove();
      else if (body.action === "accept") { remove(); relation.type = "friend"; boot.friends.push(relation); }
      else if (body.action === "block") { remove(); relation.type = "blocked"; boot.blocked.push(relation); }
      else fail("Unknown action");
      return save({ ok: true });
    }
    if (parts[1] === "blocks" && method === "POST") {
      const target = findUser(body.userId);
      for (const g of [boot.friends,boot.incoming,boot.outgoing]) { const i = g.findIndex(r => r.user?._id === target._id); if (i >= 0) g.splice(i,1); }
      if (!boot.blocked.some(r => r.user?._id === target._id)) boot.blocked.push({ _id: newId(), userId: me._id, recipientId: target._id, type: "blocked", user: target });
      return save({ ok: true });
    }
    if (parts[1] === "dms") {
      if (method === "GET") return { dms: boot.dms };
      const ids: string[] = [...new Set<string>([me._id, ...(body.userIds || [])])];
      if (ids.length < 2) fail("Recipient required");
      const recipients = ids.map(findUser);
      const existing = boot.dms.find(c => c.recipientIds?.length === ids.length && ids.every(id => c.recipientIds?.includes(id)));
      if (existing) return { channel: existing };
      const channel: Channel = { _id: newId(), name: body.name || recipients.slice(1).map(u => u.displayName || u.username).join(", "), type: ids.length === 2 ? "dm" : "group", recipientIds: ids, recipients };
      boot.dms.unshift(channel); return save({ channel });
    }
  }
  if (parts[0] === "guilds") {
    if (parts[1] === "discover" && method === "GET") return { guilds: boot.guilds.map(g => ({ ...g, description: "A community for " + g.name, memberCount: g.memberIds?.length || 1, joined: true })) };
    if (parts.length === 3 && parts[2] === "join" && method === "POST") return findGuild(parts[1]);
    if (parts.length === 1 && method === "GET") return boot.guilds;
    if (parts.length === 1 && method === "POST") {
      const name = String(body.name || "").trim() || fail("Server name required");
      const guild: Guild = { _id: newId(), name, ownerId: me._id, memberIds: [me._id] };
      const channel: Channel = { _id: newId(), guildId: guild._id, name: "general", type: "text", position: 0 };
      const voice: Channel = { _id: newId(), guildId: guild._id, name: "General", type: "voice", position: 1 };
      boot.guilds.push(guild); boot.channels.push(channel, voice); return save({ guild, channels: [channel, voice], roles: [] });
    }
    if (parts[1] === "join" && method === "POST") {
      const id = state.invites[String(body.code || "").split("/").pop() || ""] || fail("Invalid invite");
      const archived = state.archived?.[id];
      if (archived) {
        boot.guilds.push(archived.guild); boot.channels.push(...archived.channels);
        delete state.archived![id]; return save(archived.guild);
      }
      return findGuild(id);
    }
    const guild = findGuild(parts[1]);
    if (parts.length === 2) {
      if (method === "GET") return { guild, channels: boot.channels.filter(c => c.guildId === guild._id), roles: state.roles[guild._id] || [] };
      if (method === "PATCH") { if (body.name) guild.name = String(body.name); if (body.icon !== undefined) guild.icon = body.icon; if (body.description !== undefined) (guild as any).description = body.description; return save(guild); }
      if (method === "DELETE") { boot.guilds = boot.guilds.filter(g => g._id !== guild._id); boot.channels = boot.channels.filter(c => c.guildId !== guild._id); return save({ ok: true }); }
    }
    if (parts[2] === "channels") {
      if (method === "POST") {
        const channel: Channel = { _id: newId(), guildId: guild._id, name: String(body.name || "new-channel"), type: body.type === "voice" ? "voice" : "text", position: boot.channels.filter(c => c.guildId === guild._id).length };
        boot.channels.push(channel); return save(channel);
      }
      const channel = findChannel(parts[3]);
      if (channel.guildId !== guild._id) fail("Channel not found");
      if (method === "PATCH") { if (body.name !== undefined) channel.name = String(body.name); if (body.topic !== undefined) channel.topic = String(body.topic); return save(channel); }
      if (method === "DELETE") { boot.channels = boot.channels.filter(c => c._id !== channel._id); delete state.messages[channel._id]; return save({ ok: true }); }
    }
    if (parts[2] === "invites" && method === "POST") {
      const code = newId().slice(0,8); state.invites[code] = guild._id; return save({ invite: { code, guildId: guild._id } });
    }
    if (parts[2] === "leave" && method === "POST") {
      (state.archived ||= {})[guild._id] = { guild, channels: boot.channels.filter(c => c.guildId === guild._id) };
      boot.guilds = boot.guilds.filter(g => g._id !== guild._id); boot.channels = boot.channels.filter(c => c.guildId !== guild._id); return save({ ok: true });
    }
    if (parts[2] === "members" && method === "GET") return { members: state.directory.filter(u => guild.memberIds?.includes(u._id)) };
    if (parts[2] === "roles") {
      const roles = state.roles[guild._id] ||= [];
      if (method === "GET") return roles;
      if (method === "POST" && parts.length === 3) { const role = { _id: newId(), guildId: guild._id, name: body.name || "Role", color: body.color || "#99aab5", permissions: body.permissions || [] }; roles.push(role); return save(role); }
      const role = roles.find(r => r._id === parts[3]) || fail("Role not found");
      if (parts[4] === "members" && parts[5]) {
        const members: string[] = role.memberIds ||= [];
        if (method === "PUT" && !members.includes(parts[5])) members.push(parts[5]);
        if (method === "DELETE") role.memberIds = members.filter(id => id !== parts[5]);
        return save({ ok: true });
      }
      if (method === "PATCH") { Object.assign(role, body); return save(role); }
      if (method === "DELETE") { state.roles[guild._id] = roles.filter(r => r !== role); return save({ ok: true }); }
    }
  }
  if (parts[0] === "settings") {
    if (method === "GET") return { user: me, preferences: me.settings || {} };
    if (parts[1] === "profile" || parts[1] === "status") {
      for (const key of ["displayName","bio","avatar","customStatus","status","banner"]) if (body[key] !== undefined) (me as any)[key] = body[key];
      state.directory[0] = me;
      return save({ user: me });
    }
    if (parts[1] === "preferences") { me.settings = { ...me.settings, ...(body.preferences || body) }; return save({ user: me, preferences: me.settings }); }
    if (parts[1] === "password") fail("Demo accounts do not have passwords");
  }
  if (parts[0] === "channels" && parts[2] === "read") {
    const states = boot.readStates ||= [];
    let item = states.find(r => r.channelId === parts[1]);
    if (method === "GET") return { state: item || null };
    if (!item) { item = { channelId: parts[1] }; states.push(item); }
    item.lastReadMessageId = body.lastReadMessageId || state.messages[parts[1]]?.at(-1)?._id;
    return save({ state: item });
  }
  if (parts[0] === "read-states") return { readStates: boot.readStates || [] };
  if (parts[0] === "notifications") return method === "GET" ? { notifications: [], hasMore: false } : { ok: true };
  if (parts[0] === "notification-preferences") {
    if (method === "GET") return { preferences: me.settings || {} };
    me.settings = { ...me.settings, ...body }; return save({ preferences: me.settings });
  }
  if (parts[0] === "search") {
    const q = (url.searchParams.get("q") || "").toLowerCase();
    return { messages: q ? allMessages().filter(m => m.content.toLowerCase().includes(q) && (!url.searchParams.get("channelId") || m.channelId === url.searchParams.get("channelId"))) : [], hasMore: false, nextCursor: null };
  }
  return fail("This action is unavailable in the local demo");
}
