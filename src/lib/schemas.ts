import { z } from "zod";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Choose a valid record.");

export const registerSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, "Username must be at least 2 characters")
    .max(32, "Username must be at most 32 characters")
    .regex(/^[a-zA-Z0-9_.]+$/, "Usernames may only contain letters, numbers, underscores, and periods"),
  displayName: z.string().trim().min(1).max(32).optional(),
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters").max(100),
}).strict();

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Enter a valid email"),
  password: z.string().min(1, "Enter your password"),
}).strict();

export const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1).max(32).optional(),
  bio: z.string().trim().max(190).optional(),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a valid color").optional(),
  customStatus: z.string().trim().max(128).optional(),
  status: z.enum(["online", "idle", "dnd", "invisible"]).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Change at least one field.");

export const serverCreateSchema = z.object({
  name: z.string().trim().min(2, "Server name must be at least 2 characters").max(100),
  description: z.string().trim().max(300).default(""),
  iconColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#5865F2"),
  discoverable: z.boolean().default(false),
}).strict();

export const serverUpdateSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(300).optional(),
  iconColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  discoverable: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Change at least one field.");

export const categoryCreateSchema = z.object({
  serverId: objectId,
  name: z.string().trim().min(1).max(100),
}).strict();

export const channelCreateSchema = z.object({
  serverId: objectId,
  categoryId: objectId.nullable().optional(),
  type: z.enum(["text", "voice", "announcement", "forum"]).default("text"),
  name: z.string().trim().min(1).max(100),
  topic: z.string().trim().max(1024).default(""),
  nsfw: z.boolean().default(false),
  slowmodeSeconds: z.coerce.number().int().min(0).max(21600).default(0),
}).strict();

export const channelUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  topic: z.string().trim().max(1024).optional(),
  categoryId: objectId.nullable().optional(),
  position: z.coerce.number().int().min(0).optional(),
  nsfw: z.boolean().optional(),
  slowmodeSeconds: z.coerce.number().int().min(0).max(21600).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Change at least one field.");

export const pollCreateSchema = z.object({
  options: z
    .array(z.string().trim().min(1, "Poll options cannot be empty").max(80))
    .min(2, "A poll needs at least 2 options")
    .max(4, "A poll can have at most 4 options"),
  allowMultiple: z.boolean().default(false),
  durationHours: z.coerce.number().int().min(1).max(168).default(24),
}).strict();

export const messageCreateSchema = z.object({
  channelId: objectId,
  content: z.string().trim().min(1, "Message cannot be empty").max(4000),
  replyToId: objectId.nullable().optional(),
  poll: pollCreateSchema.optional(),
}).strict();

export const pollVoteSchema = z.object({
  optionIndex: z.coerce.number().int().min(0).max(3),
}).strict();

export const messageUpdateSchema = z.object({
  content: z.string().trim().min(1).max(4000),
}).strict();

export const reactionSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
}).strict();

export const roleCreateSchema = z.object({
  serverId: objectId,
  name: z.string().trim().min(1).max(100),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#99AAB5"),
  permissions: z.array(z.string().max(40)).max(20).default([]),
  hoist: z.boolean().default(false),
  mentionable: z.boolean().default(false),
}).strict();

export const roleUpdateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  permissions: z.array(z.string().max(40)).max(20).optional(),
  hoist: z.boolean().optional(),
  mentionable: z.boolean().optional(),
  position: z.coerce.number().int().min(0).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Change at least one field.");

export const memberUpdateSchema = z.object({
  nickname: z.string().trim().max(32).optional(),
  roleIds: z.array(objectId).max(50).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Change at least one field.");

export const inviteCreateSchema = z.object({
  serverId: objectId,
  maxUses: z.coerce.number().int().min(0).max(1000).default(0),
  expiresInDays: z.coerce.number().int().min(0).max(365).default(7),
}).strict();

export const inviteJoinSchema = z.object({
  code: z.string().trim().min(4).max(32),
}).strict();

export const friendRequestSchema = z.object({
  username: z.string().trim().min(2).max(32),
  discriminator: z.string().trim().max(4).optional(),
}).strict();

export const dmCreateSchema = z.object({
  userId: objectId,
}).strict();

export const voiceJoinSchema = z.object({
  channelId: objectId,
}).strict();

export const voiceUpdateSchema = z.object({
  muted: z.boolean().optional(),
  deafened: z.boolean().optional(),
  videoOn: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "Change at least one field.");

export const threadCreateSchema = z.object({
  channelId: objectId,
  name: z.string().trim().min(1).max(100),
}).strict();

export const threadArchiveSchema = z.object({
  archived: z.boolean(),
}).strict();
