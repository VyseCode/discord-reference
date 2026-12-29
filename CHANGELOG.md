# Changelog

## 0.8.0

- Load current friend voice activity on connect and keep it visible across workspace refreshes.
- Refresh voice rosters on reconnect and when returning to the server tab. Show confirmed local participants while a roster loads.
- Add a watch command for the local realtime service.

## 0.7.0

- Show mutual server friends when they are in a voice channel.
- Refresh voice activity when friendships change and clear it on leave.
- Add join-voice actions from Friends, DM lists and profiles.
- Keep activity private from non-friends and friends without access to that channel.

## 0.6.0

- Show live voice-channel participants to authorized members before they join.
- Group uncategorized text and voice channels in the sidebar while preserving custom categories.
- Improve category placement, ordering, permission synchronization and live sidebar updates.
- Add regression coverage for category access and multi-viewer voice rosters.

## 0.5.0

- Add a full-size voice stage with live participant tiles and speaking indicators.
- Add camera and screen-share views, pin/focus, fullscreen, and a separate browser window.
- Show authorized voice participants in channel sidebars and keep a reconnectable voice dock.
- Preserve separate camera and screen tracks in mesh and LiveKit calls.

## 0.4.0

- Add shareable routes for direct messages, servers, channels, forum posts, messages, and utility pages.
- Restore views on refresh and browser back/forward, including return-to links after sign-in.
- Keep settings, pinned messages, notifications and search available as contextual overlays.
- Add message permalinks with historical-message loading and focused highlighting.

## 0.3.0

- Show friend, pending, blocked and self actions according to the current relationship in DM headers and profiles.
- Sync friendship changes across sessions and enforce request privacy and duplicate prevention.
- Respect blocks in shared group messages and search, and improve channel creation and settings controls.

## 0.2.0

- Add a responsive Cordspace welcome screen for signed-out visitors.
- Route visitors to sign-in or registration from the welcome screen.
- Open the MongoDB-backed workspace after authentication. The browser-local demo no longer opens automatically.

## 0.1.0

- Introduce the Discord-style workspace with servers, channels, direct messages and friends.
- Add authentication, roles, moderation, search, uploads and realtime messaging.
- Support voice, video and screen sharing with optional LiveKit SFU integration.
- Include community rewards, local demo data, Docker Compose and automated tests.
