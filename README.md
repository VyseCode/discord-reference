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

For Node development, use Node 22.9 or newer and a running MongoDB instance.

```sh
npm ci
cp .env.example .env.local
# Set unique secrets and your MongoDB connection in .env.local.
npm run seed
npm run realtime:dev
```

Run `npm run dev` in another terminal. The realtime development command restarts Socket.IO when its code changes. Stop any older `npm run realtime` process before switching to watch mode. After switching release branches or editing `.env.local`, restart both processes and reload open tabs. Redis is optional for a single realtime process. Remove `REDIS_URL` from the local environment file if Redis is unavailable.

## Features

- Registration, login, profile settings, presence, themes and device preferences
- Servers, categories, text, announcement, forum and voice channels
- Roles, channel permissions, invites, discovery, moderation, bans and audit history
- Direct and group messages, friend requests, blocking, replies, editing, reactions, pins, search and uploads
- Real-time message delivery, typing, read state, notifications and DM call invitations
- Voice, camera and screen sharing using WebRTC, with optional LiveKit SFU support
- Full-size voice stage, participant roster, focused tiles, fullscreen and browser popout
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

## Channel organization

The server sidebar groups uncategorized text, announcement and forum channels under **Text Channels**, and voice channels under **Voice Channels**. Custom categories retain their own mixed channel lists. Use the category menu or plus button to create and organize channels, and channel settings to move them or adjust their order.

Synced channels use their category's permission overrides. Custom permissions remain independent. Existing uncategorized records are unchanged. Older child channels without explicit overrides inherit their category permissions, so review private categories after upgrading.

Voice participants are shown under their channel to members who can view that channel, including people who have not joined voice. The list updates as people join or leave.

See [Discord's category guide](https://support.discord.com/hc/en-us/articles/115001580171-Channel-Categories-101) and [voice-channel guide](https://support.discord.com/hc/en-us/articles/19583625604887-Voice-Channels-FAQs) for the interaction patterns used as reference.

## Voice stage

Select a voice channel and choose **Join Voice** if you opened its URL directly. The stage shows connected participants and their camera or screen-share tiles. Use **Pin to focus** for a larger tile, **Fullscreen** to fill the browser display, or **Pop out voice stage** for a separate window. Minimize the stage to browse other channels while staying connected, then reopen it from the voice dock.

The sidebar mute and deafen controls carry into the next connection. Unmute and undeafen to begin sending microphone audio.

Microphone, camera and screen capture require browser permission and a secure context (HTTPS or localhost). Screen audio availability depends on the browser and the source selected in its capture dialog. Browser pop-up and autoplay policies can require an additional user action. Keep the main Cordspace tab open while using a popped-out stage because it owns the voice connection. For production media scaling, configure LiveKit and TURN as described in the deployment guide.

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
