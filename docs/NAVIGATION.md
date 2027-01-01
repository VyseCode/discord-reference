# Navigation

Cordspace keeps the workspace in the root layout so navigation preserves the realtime connection, active voice calls, and application state. The URL identifies the selected view. Browser history updates the view without a full reload.

## Pages

| Path | View |
| --- | --- |
| `/` | Welcome for signed-out visitors, Friends for signed-in visitors |
| `/login`, `/register` | Authentication forms |
| `/channels/@me` | Friends and direct messages |
| `/channels/@me/<channel-id>` | Direct or group message |
| `/channels/<server-id>/<channel-id>` | Server channel |
| `<channel-path>/<message-id>` | Message or forum post, with historical loading and focus |
| `/shop`, `/quest-home`, `/nitro`, `/discover` | Utility pages |
| `/notifications` | Standalone inbox view |

A server-only link resolves to its first available channel. IDs are MongoDB ObjectIds. Access is checked against the signed-in user's bootstrap and the relevant API. Signing in from a protected link returns to that link. Opening a voice channel URL never enables the microphone automatically.

## Contextual panels

Settings, search results, pinned messages, and the inbox button open contextual UI without changing the current route. Channel creation, invites, moderation, and profile cards also remain contextual. A message link or inbox jump navigates to the target conversation and message.

Discord's public guides describe [Friends and pending requests](https://support.discord.com/hc/en-us/articles/217674288-Friends-List-101), [the Shop](https://support.discord.com/hc/en-us/articles/17162747936663-Shop-FAQ), [Quests](https://support.discord.com/hc/en-us/articles/22225719947543-Discord-Quests-FAQ), [pinned messages](https://support.discord.com/hc/en-us/articles/221421867-Pin-Messages-FAQ), [Inbox](https://support.discord.com/hc/en-us/articles/360045027712-Inbox-FAQ), and [message links](https://support.discord.com/hc/en-us/articles/206346498-Where-can-I-find-my-User-Server-Message-ID). The page and overlay choices here follow those public interaction patterns. Cordspace uses its own IDs and implementation.
