import { Types } from "mongoose";

type DocLike = { toJSON?: () => unknown };

export function serialize(doc: DocLike): Record<string, unknown> {
  const raw =
    doc && typeof doc.toJSON === "function" ? doc.toJSON() : (doc as unknown);
  const value = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  const id = value._id;
  delete value._id;
  delete value.__v;
  value.id = String(id);
  return value;
}

export function serializeMany(docs: DocLike[]): Record<string, unknown>[] {
  return docs.map(serialize);
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function oid(value: string): Types.ObjectId {
  return new Types.ObjectId(value);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function publicUser(user: {
  _id: Types.ObjectId;
  username: string;
  discriminator: string;
  displayName: string;
  avatarColor: string;
  bio: string;
  status: string;
  customStatus: string;
  lastSeenAt: Date | null;
}): Record<string, unknown> {
  return {
    id: user._id.toString(),
    username: user.username,
    discriminator: user.discriminator,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    bio: user.bio,
    status: user.status,
    customStatus: user.customStatus,
    lastSeenAt: user.lastSeenAt,
  };
}
