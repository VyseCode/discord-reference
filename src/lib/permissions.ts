import { Types } from "mongoose";
import { Member, Role } from "@/lib/models";

export const PERMISSIONS = [
  "ADMINISTRATOR",
  "MANAGE_SERVER",
  "MANAGE_CHANNELS",
  "MANAGE_ROLES",
  "MANAGE_MESSAGES",
  "KICK_MEMBERS",
  "BAN_MEMBERS",
  "VIEW_CHANNEL",
  "SEND_MESSAGES",
  "CONNECT",
  "MENTION_EVERYONE",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const DEFAULT_ROLE_PERMISSIONS: string[] = [
  "VIEW_CHANNEL",
  "SEND_MESSAGES",
  "CONNECT",
];

export const ADMIN_ROLE_PERMISSIONS: string[] = [
  "ADMINISTRATOR",
  "MANAGE_SERVER",
  "MANAGE_CHANNELS",
  "MANAGE_ROLES",
  "MANAGE_MESSAGES",
  "KICK_MEMBERS",
  "BAN_MEMBERS",
  "VIEW_CHANNEL",
  "SEND_MESSAGES",
  "CONNECT",
  "MENTION_EVERYONE",
];

export function hasPermission(
  permissions: string[],
  permission: Permission,
): boolean {
  return (
    permissions.includes("ADMINISTRATOR") || permissions.includes(permission)
  );
}

export async function getMemberPermissions(
  serverId: string,
  userId: string,
): Promise<{ member: InstanceType<typeof Member> | null; permissions: string[]; isOwner: boolean }> {
  const member = await Member.findOne({
    serverId: new Types.ObjectId(serverId),
    userId: new Types.ObjectId(userId),
  });
  if (!member) return { member: null, permissions: [], isOwner: false };

  const roles = member.roleIds.length
    ? await Role.find({ _id: { $in: member.roleIds } }).lean()
    : [];
  const permissions = new Set<string>(DEFAULT_ROLE_PERMISSIONS);
  for (const role of roles) {
    for (const permission of role.permissions) permissions.add(permission);
  }
  return {
    member,
    permissions: [...permissions],
    isOwner: false,
  };
}

export async function memberHasPermission(
  serverId: string,
  userId: string,
  permission: Permission,
): Promise<boolean> {
  const { permissions } = await getMemberPermissions(serverId, userId);
  return hasPermission(permissions, permission);
}
