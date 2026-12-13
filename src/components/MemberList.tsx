"use client";

import { Avatar } from "./Avatar";
import type { Member, Role } from "./types";

export function MemberList({
  members,
  roles,
  ownerId,
  onSelectMember,
}: {
  members: Member[];
  roles: Role[];
  ownerId: string;
  onSelectMember: (member: Member) => void;
}) {
  const roleById = new Map(roles.map((r) => [r.id, r]));

  function topRole(member: Member): Role | undefined {
    return roles
      .filter((r) => member.roleIds.includes(r.id))
      .sort((a, b) => b.position - a.position)[0];
  }

  const hoisted = roles
    .filter((r) => r.hoist)
    .sort((a, b) => b.position - a.position);
  const grouped = new Map<string, Member[]>();
  const ungrouped: Member[] = [];

  for (const member of members) {
    const top = topRole(member);
    if (top && top.hoist) {
      const list = grouped.get(top.id) ?? [];
      list.push(member);
      grouped.set(top.id, list);
    } else {
      ungrouped.push(member);
    }
  }

  function renderMember(member: Member) {
    const user = member.user;
    if (!user) return null;
    const name = member.nickname || user.displayName || user.username;
    const top = topRole(member);
    const isOwner = member.userId === ownerId;
    return (
      <button
        key={member.id}
        type="button"
        onClick={() => onSelectMember(member)}
        className="flex w-full items-center gap-3 rounded px-2 py-1.5 text-left hover:bg-[#35373c]"
      >
        <Avatar
          name={name}
          color={user.avatarColor}
          size={32}
          status={user.status}
          showStatus
        />
        <span className="min-w-0 flex-1">
          <span
            className="block truncate text-[15px] font-medium"
            style={{ color: top?.color ?? "#dbdee1" }}
          >
            {name}
            {isOwner ? <span className="ml-1 text-xs" title="Server Owner">👑</span> : null}
          </span>
          {user.customStatus ? (
            <span className="block truncate text-xs text-[#949ba4]">
              {user.customStatus}
            </span>
          ) : null}
        </span>
      </button>
    );
  }

  return (
    <aside
      aria-label="Member list"
      className="discord-scroll hidden w-60 shrink-0 overflow-y-auto bg-[#2b2d31] px-2 py-4 lg:block"
    >
      {hoisted.map((role) => {
        const list = grouped.get(role.id) ?? [];
        if (list.length === 0) return null;
        return (
          <div key={role.id} className="mb-4">
            <h3
              className="px-2 pb-1 text-[11px] font-bold tracking-wide uppercase"
              style={{ color: role.color }}
            >
              {role.name} — {list.length}
            </h3>
            <div className="flex flex-col">{list.map(renderMember)}</div>
          </div>
        );
      })}
      {ungrouped.length > 0 ? (
        <div className="mb-4">
          <h3 className="px-2 pb-1 text-[11px] font-bold tracking-wide text-[#949ba4] uppercase">
            Online — {ungrouped.length}
          </h3>
          <div className="flex flex-col">{ungrouped.map(renderMember)}</div>
        </div>
      ) : null}
      <p className="px-2 text-[11px] leading-relaxed text-[#6d6f78]">
        Roles shown by highest position. Click a member to view their profile.
      </p>
      <span className="hidden">{[...roleById.keys()].length}</span>
    </aside>
  );
}
