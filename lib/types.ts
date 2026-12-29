export type ID = string;
export type Status = 'online'|'idle'|'dnd'|'offline'|'invisible';
export interface VoiceActivity { type:'voice'; guildId: ID; guildName: string; channelId: ID; channelName: string }
export interface User { _id: ID; username: string; displayName?: string; email?: string; avatar?: string; banner?: string; status?: Status; activity?: VoiceActivity|null; customStatus?: string; bio?: string; tag?: string; rewardBadge?: string; rewardBanner?: string; settings?: Record<string, unknown>; createdAt?: string }
export interface Guild { _id: ID; name: string; icon?: string; description?: string; isPublic?: boolean; permissions?: string[]; ownerId: ID; memberIds?: ID[]; roleIds?: ID[] }
export interface PermissionOverwrite { id: ID; type: 'role'|'user'; allow: string[]; deny: string[] }
export interface Channel { _id: ID; guildId?: ID|null; name: string; type: 'text'|'voice'|'dm'|'group'|'category'|'announcement'|'forum'; parentId?: ID|null; permissionsSynced?: boolean; permissionOverwrites?: PermissionOverwrite[]; canManage?: boolean; canManagePermissions?: boolean; topic?: string; position?: number; recipientIds?: ID[]; recipients?: User[] }
export interface Attachment { id?: string; url: string; name: string; type?: string; size?: number }
export interface Message { _id: ID; channelId: ID; authorId: ID; author?: User; content: string; attachments?: Attachment[]; replyToId?: ID; replyTo?: { _id: ID; content: string; author?: User }; editedAt?: string; pinned?: boolean; createdAt: string; reactions?: {emoji: string; count: number; me: boolean}[] }
export interface Relationship { _id: ID; userId: ID; recipientId: ID; type: 'pending'|'friend'|'blocked'; user?: User }
export interface Bootstrap { user: User; guilds: Guild[]; channels: Channel[]; dms: Channel[]; friends: Relationship[]; incoming: Relationship[]; outgoing: Relationship[]; blocked: Relationship[]; readStates?: {channelId: ID; lastReadMessageId?: ID}[] }
export interface Role { _id: ID; guildId: ID; name: string; color?: string; permissions: string[]; position?: number; memberIds?: ID[] }
