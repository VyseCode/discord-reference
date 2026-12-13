# Discord — Community chat reference implementation

A **reference implementation inspired by Discord**. It is an independent learning project built with Next.js 16 (App Router), React 19, Tailwind CSS 4, MongoDB, and Mongoose. It is not affiliated with or endorsed by Discord.

The UI mirrors Discord's desktop layout: server rail → channel sidebar → chat pane → member list, with the user panel (avatar, status, settings) pinned at the bottom-left.

## Features

- **Auth** — register, login, logout, and current-user endpoints. Bcrypt password hashing, signed JWTs in HTTP-only cookies. Usernames with discriminators (`nova_dev#1001`), display names, bios, avatar colors, and custom statuses.
- **Servers** — create/edit/delete servers with icon colors and descriptions; owner-only delete with full cascade (channels, roles, members, invites, messages, voice sessions). Leave-server flow for non-owners.
- **Channels & categories** — collapsible categories; text, voice, announcement, and forum channels with topics, NSFW flags, slowmode (enforced server-side), and positions. Create/edit/delete channels and categories (owner/manager gated).
- **Messaging** — send/edit/delete messages with reply previews, hover action bar (quick reactions, reply, pin, edit, delete), emoji reactions with toggle counts, message pinning (MANAGE_MESSAGES), slowmode enforcement, and day dividers with Discord-style message grouping.
- **Roles & permissions** — `@everyone` + Admin roles auto-created per server; custom roles with colors, hoisting, mentionable flags, and an 11-permission model (`ADMINISTRATOR` implies all). Assign roles to members, rename/nickname members, kick members. Member list groups by hoisted roles.
- **Friends** — add by username (+ optional tag), incoming/outgoing pending requests, accept/decline, remove, and block. Friends home with Online/Pending/All sections, plus Nitro and Shop tabs (simulated).
- **Direct Messages** — 1:1 DM conversations (channel id mirrors DM id), recent-DM list, and a full DM chat view with profile sidebar.
- **Invites** — create/revoke invite codes with max-uses and expiry, invite preview before joining, and join-by-code with member-count tracking.
- **Discover** — public server directory with search, member counts, and one-click join.
- **Voice (simulated presence)** — join/leave voice channels, mute/deafen/camera toggles, live occupant lists in the sidebar and voice view. No audio is transmitted.
- **Presence** — online/idle/do-not-disturb/invisible statuses with colored dots, custom status text, and profile editing (display name, bio, avatar color).
- **Search** — full-text-ish message search across your servers and DMs from the header search box.
- **Member profiles** — click any member for a profile card (bio, member-since, roles, nickname editing, Message button).

## Scalability notes

- One cached Mongoose connection with a bounded connection pool (`maxPoolSize: 10`).
- `.lean()` queries with explicit projections on hot paths; passwords are never selected by default (`select: false`).
- Compound indexes enforce one membership per (server, user), one voice session per (channel, user), and ordered message pagination by `(channelId, createdAt)`.
- Message lists are cursor-paginated (`before` + `limit`, max 100); chat refreshes by polling (4s messages, 8s server bootstrap) — the API shape is ready for a WebSocket gateway without route changes.
- Permission checks run server-side on every mutation (`requirePermission` / `getMemberPermissions`); `ADMINISTRATOR` short-circuits, owners bypass.

## Local setup

Requirements: Node.js 22+, npm, and MongoDB running locally.

```sh
npm ci
cp .env.example .env.local
npm run seed
npm run dev
```

Open [http://127.0.0.1:4000](http://127.0.0.1:4000). The default MongoDB URI is `mongodb://127.0.0.1:27017/discord_ref`. The seed script uses safe upserts keyed by stable fixture identifiers; it can be run repeatedly and never drops a database or collection.

**Demo login:** `nova@demo.test` / `demo12345` (all seeded users share this password). Seeded servers: **Nova Devs** (invite code `novadev1`) and **Design Club** (invite code `designclub`), both discoverable.

To use a different local URI for a seed invocation:

```sh
MONGODB_URI=mongodb://127.0.0.1:27017/discord_ref npm run seed
```

For production-mode local verification, run `npm run build` and `npm start`. The app binds to loopback on port `4000`.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

## API outline

- `POST /api/auth/register|login|logout`, `GET /api/auth/me` — session auth (JWT cookie).
- `GET|POST|PATCH|DELETE /api/servers` — list/create/update/delete servers (`?discover=1` for public directory).
- `GET /api/servers/[id]` — full bootstrap (server, categories, channels, roles, members+users, invites, voice sessions).
- `POST /api/servers/[id]/leave` — leave a server.
- `GET|PATCH|DELETE /api/servers/[id]/members` — member nickname/roles, kick.
- `GET|POST|PATCH|DELETE /api/servers/[id]/roles` — role CRUD with permission validation.
- `GET|POST|PATCH|DELETE /api/channels` — channel/category CRUD (`?kind=category` for categories).
- `GET|POST|PATCH|DELETE|PUT /api/messages` — message CRUD, reactions, and pinning (`?action=react|pin`).
- `GET|POST /api/friends` — friend list and request/accept/decline/block/remove actions.
- `GET|POST /api/dm` — DM list and get-or-create.
- `GET|POST|DELETE /api/invites` — invite preview (`?code=`), create, join (`?action=join`), revoke.
- `GET|POST|PATCH /api/voice` — voice presence join/leave/update.
- `GET /api/search?q=` — message search across memberships + DMs.
- `GET /api/discover?q=` — public server directory.
- `GET|PATCH /api/users`, `POST /api/presence` — user search, profile edits, presence updates.

All people, servers, and messages are fictional demo data. The app does not scrape websites, enrich records, send email, place calls, transmit voice/video, or contact external APIs.
