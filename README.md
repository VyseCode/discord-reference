# Cordspace

A Discord-style community workspace built with Next.js, MongoDB, Socket.IO and WebRTC. The desktop interface follows the supplied reference, including the server rail, DM sidebar, chat, composer and profile panel.

## Start locally

The quickest full-stack setup uses Docker Compose.

```sh
docker compose up --build
```

Open http://localhost:3000. When you are signed out, Cordspace displays its welcome screen. Choose **Sign in** to access an existing account or **Get started** to create one. Your workspace opens after authentication and uses the connected MongoDB instance.

To populate the server with a fictional sample workspace, run

```sh
docker compose exec app npm run seed
```

Sign in with `alexii_demo@example.test` and `DemoDiscord!2026` to explore the seeded workspace. The seed uses stable IDs and preserves existing records. Create separate accounts to test conversations and calls between browsers.

For Node development, use Node 22 or newer and a running MongoDB instance.

```sh
npm ci
cp .env.example .env.local
# Set unique secrets and your MongoDB connection in .env.local.
npm run seed
npm run realtime
```

Run `npm run dev` in another terminal. Redis is optional for a single realtime process. Remove `REDIS_URL` from the local environment file if Redis is unavailable.

## Features

- Registration, login, profile settings, presence, themes and device preferences
- Servers, categories, text, announcement, forum and voice channels
- Roles, channel permissions, invites, discovery, moderation, bans and audit history
- Direct and group messages, friend requests, blocking, replies, editing, reactions, pins, search and uploads
- Real-time message delivery, typing, read state, notifications and DM call invitations
- Voice, camera and screen sharing using WebRTC, with optional LiveKit SFU support
- Community quests, virtual credits, cosmetic purchases and equipped profile rewards

## Navigation

The workspace uses shareable URLs and supports browser back/forward and refresh.

- `/channels/@me` opens Friends.
- `/channels/@me/<dm-id>` opens a direct or group conversation.
- `/channels/<server-id>/<channel-id>` opens a server channel.
- Append `/<message-id>` to jump to a message or forum post.
- `/shop`, `/quest-home`, `/nitro` and `/discover` open utility pages.

Settings, search, pins and the inbox panel open over the current view. The inbox also has a direct `/notifications` route. Links require an account with access to the conversation. A signed-out visitor can sign in and return to the original link.

See [navigation design](docs/NAVIGATION.md) for the route and overlay decisions.

## Scale and deployment

For an SFU locally, run

```sh
LIVEKIT_URL=ws://localhost:7880 docker compose --profile sfu up --build
```

The Compose secrets and HTTP settings are for local development. Configure TLS, strong independent secrets, public URLs, a MongoDB replica set, Redis and LiveKit networking for production. See [deployment guidance](docs/DEPLOYMENT.md) for configuration and operational limits. Mesh calls are used when no SFU URL is configured.

Guild membership is currently stored on guild documents. Very large guilds need a separate membership collection, paginated bootstrap data and load-tested permission caching. GridFS is used for uploads. High-volume deployments should evaluate object storage and a CDN. Capacity has not been benchmarked.

## Verification

```sh
npm run typecheck
npm test
npm run build
```

MongoDB integration tests are opt-in and create isolated temporary databases.

```sh
MONGODB_TEST_URI=mongodb://127.0.0.1:27017/test \
REALTIME_TEST_MONGODB_URI=mongodb://127.0.0.1:27017/test npm test
```

The test suite covers session security, permissions, message pagination, uploads, realtime signaling, media token grants and rewards. See [architecture](ARCHITECTURE.md) for API contracts.
