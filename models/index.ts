import mongoose, { Schema, type Model } from 'mongoose';

const objectId = Schema.Types.ObjectId;
const ref = (name: string, required = false) => ({ type: objectId, ref: name, required });
const refs = (name: string) => [{ type: objectId, ref: name }];
const timestamps = { timestamps: true, minimize: false } as const;

// Export reusable models so Next.js development reloads do not recompile schemas.
type DocumentShape = Record<string, any>;
function model(name: string, schema: Schema): Model<DocumentShape> {
  return (mongoose.models[name] ?? mongoose.model(name, schema)) as unknown as Model<DocumentShape>;
}

const userSchema = new Schema({
  username: { type: String, required: true, lowercase: true, trim: true, minlength: 2, maxlength: 32 },
  email: { type: String, required: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  passwordChangedAt: { type: Date, default: null },
  displayName: { type: String, default: '', maxlength: 80 },
  avatar: { type: String, default: '' },
  banner: { type: String, default: '' },
  status: { type: String, enum: ['online', 'idle', 'dnd', 'invisible', 'offline'], default: 'online' },
  customStatus: { type: String, default: '', maxlength: 128 },
  bio: { type: String, default: '', maxlength: 500 },
  settings: { type: Schema.Types.Mixed, default: () => ({}) },
}, timestamps);
userSchema.index({ username: 1 }, { unique: true });
userSchema.index({ email: 1 }, { unique: true });

const guildSchema = new Schema({
  name: { type: String, required: true, maxlength: 100 },
  description: { type: String, default: '', maxlength: 500 },
  isPublic: { type: Boolean, default: false },
  icon: { type: String, default: '' },
  banner: { type: String, default: '' },
  ownerId: ref('User', true),
  memberIds: refs('User'),
  roleIds: refs('Role'),
  defaultRoleId: ref('Role'),
}, timestamps);
guildSchema.index({ memberIds: 1 });
guildSchema.index({ ownerId: 1 });

const overwriteSchema = new Schema({
  id: { type: objectId, required: true },
  type: { type: String, enum: ['role', 'user'], required: true },
  allow: { type: [String], default: [] },
  deny: { type: [String], default: [] },
}, { _id: false });
const channelSchema = new Schema({
  guildId: { ...ref('Guild'), default: null },
  parentId: { ...ref('Channel'), default: null },
  name: { type: String, default: '', maxlength: 100 },
  type: { type: String, enum: ['text', 'voice', 'dm', 'group', 'category', 'announcement', 'forum'], required: true },
  topic: { type: String, default: '', maxlength: 1024 },
  position: { type: Number, default: 0 },
  recipientIds: refs('User'),
  permissionOverwrites: { type: [overwriteSchema], default: [] },
  // Undefined preserves legacy channels until their effective category state
  // is resolved. Explicit false keeps a channel independent of its category.
  permissionsSynced: { type: Boolean, default: undefined },
}, timestamps);
channelSchema.index({ guildId: 1, position: 1 });
channelSchema.index({ recipientIds: 1, updatedAt: -1 });

const attachmentSchema = new Schema({
  url: { type: String, required: true },
  name: { type: String, default: '' },
  contentType: { type: String, default: '' },
  size: { type: Number, default: 0 },
}, { _id: false });
const messageSchema = new Schema({
  channelId: ref('Channel', true),
  authorId: ref('User', true),
  content: { type: String, default: '', maxlength: 4000 },
  attachments: { type: [attachmentSchema], default: [] },
  replyToId: { ...ref('Message'), default: null },
  editedAt: { type: Date, default: null },
  pinned: { type: Boolean, default: false },
}, timestamps);
messageSchema.index({ channelId: 1, createdAt: -1, _id: -1 });
messageSchema.index({ content: 'text' });
messageSchema.index({ authorId: 1 });
messageSchema.index({ channelId: 1, replyToId: 1, _id: -1 });
messageSchema.index({ replyToId: 1 });

const relationshipSchema = new Schema({
  userId: ref('User', true),
  recipientId: ref('User', true),
  type: { type: String, enum: ['pending', 'friend', 'blocked'], required: true },
}, timestamps);
relationshipSchema.index({ userId: 1, recipientId: 1 }, { unique: true });
relationshipSchema.index({ recipientId: 1, type: 1 });

const roleSchema = new Schema({
  guildId: ref('Guild', true),
  name: { type: String, required: true, maxlength: 100 },
  color: { type: String, default: '#99aab5' },
  permissions: { type: [String], default: [] },
  position: { type: Number, default: 0 },
  memberIds: refs('User'),
}, timestamps);
roleSchema.index({ guildId: 1, position: 1 });

const inviteSchema = new Schema({
  code: { type: String, required: true },
  guildId: ref('Guild', true),
  creatorId: ref('User', true),
  expiresAt: { type: Date, default: null },
  maxUses: { type: Number, default: 0 },
  uses: { type: Number, default: 0 },
}, timestamps);
inviteSchema.index({ code: 1 }, { unique: true });
inviteSchema.index({ guildId: 1 });

const reactionSchema = new Schema({
  messageId: ref('Message', true),
  userId: ref('User', true),
  emoji: { type: String, required: true, maxlength: 128 },
}, timestamps);
reactionSchema.index({ messageId: 1, userId: 1, emoji: 1 }, { unique: true });

const readStateSchema = new Schema({
  userId: ref('User', true),
  channelId: ref('Channel', true),
  lastReadMessageId: ref('Message'),
  mentionCount: { type: Number, default: 0 },
}, timestamps);
readStateSchema.index({ userId: 1, channelId: 1 }, { unique: true });

const voiceStateSchema = new Schema({
  userId: ref('User', true),
  channelId: ref('Channel', true),
  guildId: ref('Guild'),
  muted: { type: Boolean, default: false },
  deafened: { type: Boolean, default: false },
  video: { type: Boolean, default: false },
  screenSharing: { type: Boolean, default: false },
}, timestamps);
voiceStateSchema.index({ userId: 1 }, { unique: true });
voiceStateSchema.index({ channelId: 1 });

const sessionSchema = new Schema({
  userId: ref('User', true),
  tokenHash: { type: String, required: true },
  expiresAt: { type: Date, required: true },
}, timestamps);
sessionSchema.index({ tokenHash: 1 }, { unique: true });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const notificationSchema = new Schema({
  userId: ref('User', true),
  channelId: ref('Channel'),
  messageId: ref('Message'),
  type: { type: String, default: 'message' },
  read: { type: Boolean, default: false },
}, timestamps);
notificationSchema.index({ userId: 1, createdAt: -1 });

export const User = model('User', userSchema);
export const Guild = model('Guild', guildSchema);
export const Channel = model('Channel', channelSchema);
export const Message = model('Message', messageSchema);
export const Relationship = model('Relationship', relationshipSchema);
export const Role = model('Role', roleSchema);
export const Invite = model('Invite', inviteSchema);
export const Reaction = model('Reaction', reactionSchema);
export const ReadState = model('ReadState', readStateSchema);
export const VoiceState = model('VoiceState', voiceStateSchema);
export const Session = model('Session', sessionSchema);
export const Notification = model('Notification', notificationSchema);
