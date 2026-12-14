export type PublicUser = {
  id: string;
  username: string;
  discriminator: string;
  displayName: string;
  avatarColor: string;
  bio?: string;
  status: "online" | "idle" | "dnd" | "invisible";
  customStatus?: string;
  lastSeenAt?: string | null;
};

export type Server = {
  id: string;
  name: string;
  description: string;
  iconColor: string;
  ownerId: string;
  discoverable: boolean;
  memberCount: number;
  createdAt?: string;
  updatedAt?: string;
};

export type Role = {
  id: string;
  serverId: string;
  name: string;
  color: string;
  permissions: string[];
  position: number;
  hoist: boolean;
  mentionable: boolean;
};

export type Member = {
  id: string;
  serverId: string;
  userId: string;
  nickname: string;
  roleIds: string[];
  joinedAt?: string;
  user: PublicUser | null;
};

export type Category = {
  id: string;
  serverId: string;
  name: string;
  position: number;
};

export type Channel = {
  id: string;
  serverId: string | null;
  categoryId: string | null;
  type: "text" | "voice" | "announcement" | "forum";
  name: string;
  topic: string;
  position: number;
  nsfw: boolean;
  slowmodeSeconds: number;
  parentThreadId: string | null;
  archivedAt?: string | null;
  createdById?: string | null;
  participantIds?: string[];
  lastActivityAt?: string | null;
};

export type Reaction = { emoji: string; userIds: string[] };

export type PollOption = {
  label: string;
  userIds: string[];
  votes: number;
  percent: number;
  votedByMe: boolean;
};

export type Poll = {
  options: PollOption[];
  allowMultiple: boolean;
  endsAt: string;
  endedAt: string | null;
  closed: boolean;
  totalVotes: number;
};

export type MessageAuthor = {
  id: string;
  username: string;
  discriminator?: string;
  displayName: string;
  avatarColor: string;
  status?: string;
};

export type Message = {
  id: string;
  channelId: string;
  serverId: string | null;
  authorId: string;
  content: string;
  replyToId: string | null;
  threadId: string | null;
  editedAt: string | null;
  pinned: boolean;
  reactions: Reaction[];
  poll?: Poll | null;
  createdAt: string;
  updatedAt?: string;
  author: MessageAuthor | null;
  replyPreview?: { id: string; content: string; authorName: string } | null;
  threadArchived?: boolean;
};

export type FriendRow = {
  id: string;
  userId: string;
  friendId: string;
  status: "pending" | "accepted" | "blocked";
  requestedBy: string;
  otherUser: PublicUser | null;
  direction: "incoming" | "outgoing";
};

export type DMRow = {
  id: string;
  participantIds: string[];
  lastMessageAt: string | null;
  otherUser: PublicUser | null;
};

export type Invite = {
  id: string;
  serverId: string;
  code: string;
  createdBy: string;
  uses: number;
  maxUses: number;
  expiresAt: string | null;
  createdAt?: string;
};

export type VoiceSession = {
  id: string;
  channelId: string;
  userId: string;
  muted: boolean;
  deafened: boolean;
  videoOn: boolean;
  joinedAt?: string;
};

export type ServerBootstrap = {
  server: Server;
  categories: Category[];
  channels: Channel[];
  roles: Role[];
  members: Member[];
  invites: Invite[];
  voiceSessions: VoiceSession[];
  myMemberId: string;
  isOwner: boolean;
};

export type SearchResult = Message & {
  channelName: string;
  channelId: string;
  serverId: string | null;
};
