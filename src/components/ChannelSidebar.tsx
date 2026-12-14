"use client";

import { useState } from "react";
import { Avatar } from "./Avatar";
import type { Category, Channel, Member, PublicUser, Role, Server, VoiceSession } from "./types";

export function ChannelSidebar({
  server,
  categories,
  channels,
  roles,
  members,
  voiceSessions,
  activeChannelId,
  currentUser,
  isOwner,
  onSelectChannel,
  onCreateChannel,
  onCreateCategory,
  onEditChannel,
  onDeleteChannel,
  onJoinVoice,
  onLeaveVoice,
  onServerSettings,
  onLeaveServer,
  onDeleteServer,
  onInvite,
  onCreateThread,
  onArchiveThread,
}: {
  server: Server;
  categories: Category[];
  channels: Channel[];
  roles: Role[];
  members: Member[];
  voiceSessions: VoiceSession[];
  activeChannelId: string | null;
  currentUser: PublicUser;
  isOwner: boolean;
  onSelectChannel: (channel: Channel) => void;
  onCreateChannel: (categoryId: string | null) => void;
  onCreateCategory: () => void;
  onEditChannel: (channel: Channel) => void;
  onDeleteChannel: (channel: Channel) => void;
  onJoinVoice: (channel: Channel) => void;
  onLeaveVoice: (channelId: string) => void;
  onServerSettings: () => void;
  onLeaveServer: () => void;
  onDeleteServer: () => void;
  onInvite: () => void;
  onCreateThread: (parent: Channel) => void;
  onArchiveThread: (thread: Channel, archived: boolean) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [now] = useState(() => Date.now());
  void roles;

  const memberByUserId = new Map(members.map((m) => [m.userId, m]));
  const myVoice = voiceSessions.find((v) => v.userId === currentUser.id);

  // Threads are nested under their parent channel and never rendered as
  // top-level rows. Archived threads are hidden from the sidebar (they stay
  // searchable and reachable via search results).
  const threadsByParent = new Map<string, Channel[]>();
  for (const ch of channels) {
    if (!ch.parentThreadId || ch.archivedAt) continue;
    const list = threadsByParent.get(ch.parentThreadId) ?? [];
    list.push(ch);
    threadsByParent.set(ch.parentThreadId, list);
  }
  for (const list of threadsByParent.values()) {
    list.sort((a, b) => {
      const at = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
      const bt = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
      return bt - at;
    });
  }

  const uncategorized = channels.filter((c) => !c.categoryId && !c.parentThreadId);
  const grouped = categories
    .map((cat) => ({
      category: cat,
      channels: channels
        .filter((c) => c.categoryId === cat.id && !c.parentThreadId)
        .sort((a, b) => a.position - b.position),
    }))
    .sort((a, b) => a.category.position - b.category.position);

  function activityLabel(iso: string | null | undefined, now: number): string {
    if (!iso) return "";
    const diffMs = now - new Date(iso).getTime();
    if (diffMs < 60_000) return "active now";
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 60) return `active ${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `active ${hours}h ago`;
    return `active ${Math.floor(hours / 24)}d ago`;
  }

  function renderThread(thread: Channel, now: number) {
    const active = activeChannelId === thread.id;
    const canArchive =
      isOwner ||
      thread.createdById === currentUser.id ||
      roles.some(
        (r) =>
          r.permissions.includes("ADMINISTRATOR") || r.permissions.includes("MANAGE_MESSAGES"),
      );
    return (
      <div
        key={thread.id}
        className={`group flex items-center gap-1.5 rounded px-2 py-0.5 text-sm ${
          active
            ? "bg-[#404249] text-white"
            : "text-[#949ba4] hover:bg-[#35373c] hover:text-[#dbdee1]"
        }`}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          onClick={() => onSelectChannel(thread)}
          aria-label={`Open thread ${thread.name}`}
        >
          <span className="shrink-0 text-xs leading-none" aria-hidden="true">
            🧵
          </span>
          <span className="truncate">{thread.name}</span>
          <span className="shrink-0 text-[10px] text-[#6d6f78]">
            {activityLabel(thread.lastActivityAt, now)}
          </span>
        </button>
        {canArchive ? (
          <button
            type="button"
            className="hidden shrink-0 rounded px-1 text-xs text-[#b5bac1] group-hover:block hover:text-white"
            onClick={() => onArchiveThread(thread, true)}
            aria-label={`Archive thread ${thread.name}`}
            title="Archive thread"
          >
            📥
          </button>
        ) : null}
      </div>
    );
  }

  function renderChannel(channel: Channel, now: number) {
    const isVoice = channel.type === "voice";
    const inVoice = voiceSessions.filter((v) => v.channelId === channel.id);
    const active = activeChannelId === channel.id;
    const childThreads = threadsByParent.get(channel.id) ?? [];
    const canThread = channel.type === "text" || channel.type === "announcement" || channel.type === "forum";
    return (
      <div key={channel.id}>
        <div
          className={`group flex items-center gap-1.5 rounded px-2 py-1 text-[15px] ${
            active
              ? "bg-[#404249] text-white"
              : "text-[#949ba4] hover:bg-[#35373c] hover:text-[#dbdee1]"
          }`}
        >
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
            onClick={() => {
              if (isVoice) {
                if (myVoice?.channelId === channel.id) onLeaveVoice(channel.id);
                else onJoinVoice(channel);
              } else {
                onSelectChannel(channel);
              }
            }}
            aria-label={isVoice ? `Join voice channel ${channel.name}` : `Open ${channel.name}`}
          >
            <span className="shrink-0 text-lg leading-none" aria-hidden="true">
              {isVoice ? "🔊" : channel.type === "announcement" ? "📢" : "#"}
            </span>
            <span className="truncate">{channel.name}</span>
            {channel.nsfw ? (
              <span className="shrink-0 rounded bg-[#f23f43] px-1 text-[9px] font-bold text-white">
                NSFW
              </span>
            ) : null}
          </button>
          {!isVoice ? (
            <span className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
              {canThread ? (
                <button
                  type="button"
                  className="rounded px-1 text-xs text-[#b5bac1] hover:text-white"
                  onClick={() => onCreateThread(channel)}
                  aria-label={`Create thread in ${channel.name}`}
                  title="Create thread"
                >
                  🧵
                </button>
              ) : null}
              {isOwner ? (
                <>
                  <button
                    type="button"
                    className="rounded px-1 text-xs text-[#b5bac1] hover:text-white"
                    onClick={() => onEditChannel(channel)}
                    aria-label={`Edit ${channel.name}`}
                    title="Edit channel"
                  >
                    ✎
                  </button>
                  <button
                    type="button"
                    className="rounded px-1 text-xs text-[#f23f43] hover:text-white"
                    onClick={() => onDeleteChannel(channel)}
                    aria-label={`Delete ${channel.name}`}
                    title="Delete channel"
                  >
                    🗑
                  </button>
                </>
              ) : null}
            </span>
          ) : null}
        </div>
        {childThreads.length > 0 ? (
          <div className="mt-0.5 ml-4 flex flex-col gap-0.5 border-l border-[#3f4147] pl-2">
            {childThreads.map((t) => renderThread(t, now))}
          </div>
        ) : null}
        {isVoice && inVoice.length > 0 ? (
          <div className="mt-0.5 ml-7 flex flex-col gap-0.5 pb-1">
            {inVoice.map((session) => {
              const member = memberByUserId.get(session.userId);
              const user = member?.user;
              const name = member?.nickname || user?.displayName || user?.username || "Unknown";
              return (
                <div
                  key={session.id}
                  className="flex items-center gap-2 rounded px-1 py-0.5 text-sm text-[#b5bac1]"
                >
                  <Avatar name={name} color={user?.avatarColor ?? "#5865F2"} size={24} />
                  <span className="truncate">{name}</span>
                  {session.muted ? <span title="Muted">🔇</span> : null}
                  {session.deafened ? <span title="Deafened">🎧</span> : null}
                  {session.videoOn ? <span title="Camera on">📹</span> : null}
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex w-60 shrink-0 flex-col bg-[#2b2d31]">
      <div className="relative">
        <button
          type="button"
          className="flex h-12 w-full items-center justify-between border-b border-[#1e1f22] px-4 text-[15px] font-semibold text-white shadow-sm hover:bg-[#35373c]"
          onClick={() => setMenuOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
        >
          <span className="truncate">{server.name}</span>
          <span className="text-xs text-[#b5bac1]">{menuOpen ? "✕" : "⌄"}</span>
        </button>
        {menuOpen ? (
          <div
            role="menu"
            className="discord-pop absolute top-13 right-2 left-2 z-30 rounded-md bg-[#111214] p-1.5 shadow-xl"
          >
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm text-[#b5bac1] hover:bg-[#5865F2] hover:text-white"
              onClick={() => {
                setMenuOpen(false);
                onInvite();
              }}
            >
              Invite People <span>👤+</span>
            </button>
            {isOwner ? (
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm text-[#b5bac1] hover:bg-[#5865F2] hover:text-white"
                onClick={() => {
                  setMenuOpen(false);
                  onServerSettings();
                }}
              >
                Server Settings <span>⚙</span>
              </button>
            ) : null}
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm text-[#b5bac1] hover:bg-[#5865F2] hover:text-white"
              onClick={() => {
                setMenuOpen(false);
                onCreateChannel(null);
              }}
            >
              Create Channel <span>#</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm text-[#b5bac1] hover:bg-[#5865F2] hover:text-white"
              onClick={() => {
                setMenuOpen(false);
                onCreateCategory();
              }}
            >
              Create Category <span>▤</span>
            </button>
            <div className="my-1 h-px bg-[#2e3035]" />
            {isOwner ? (
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm text-[#f23f43] hover:bg-[#f23f43] hover:text-white"
                onClick={() => {
                  setMenuOpen(false);
                  onDeleteServer();
                }}
              >
                Delete Server <span>🗑</span>
              </button>
            ) : (
              <button
                type="button"
                role="menuitem"
                className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm text-[#f23f43] hover:bg-[#f23f43] hover:text-white"
                onClick={() => {
                  setMenuOpen(false);
                  onLeaveServer();
                }}
              >
                Leave Server <span>🚪</span>
              </button>
            )}
          </div>
        ) : null}
      </div>

      <div className="discord-scroll flex-1 overflow-y-auto px-2 pt-3 pb-2">
        {uncategorized.length > 0 ? (
          <div className="mb-2 flex flex-col gap-0.5">
            {uncategorized
              .sort((a, b) => a.position - b.position)
              .map((c) => renderChannel(c, now))}
          </div>
        ) : null}
        {grouped.map(({ category, channels: catChannels }) => {
          const isCollapsed = Boolean(collapsed[category.id]);
          return (
            <div key={category.id} className="mb-3">
              <div className="group flex items-center gap-0.5 px-0.5 pt-1 pb-0.5">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-0.5 text-left"
                  onClick={() =>
                    setCollapsed((c) => ({ ...c, [category.id]: !c[category.id] }))
                  }
                  aria-expanded={!isCollapsed}
                >
                  <span className="text-[10px] text-[#949ba4]">
                    {isCollapsed ? "›" : "⌄"}
                  </span>
                  <span className="truncate text-[11px] font-bold tracking-wide text-[#949ba4] uppercase group-hover:text-[#dbdee1]">
                    {category.name}
                  </span>
                </button>
                {isOwner ? (
                  <button
                    type="button"
                    className="rounded px-1 text-sm text-[#949ba4] hover:text-white"
                    onClick={() => onCreateChannel(category.id)}
                    aria-label={`Create channel in ${category.name}`}
                    title="Create channel"
                  >
                    +
                  </button>
                ) : null}
              </div>
              {!isCollapsed ? (
                <div className="flex flex-col gap-0.5">
                  {catChannels.map((c) => renderChannel(c, now))}
                </div>
              ) : null}
            </div>
          );
        })}
        {isOwner ? (
          <button
            type="button"
            className="mt-1 w-full rounded px-2 py-1 text-left text-sm text-[#949ba4] hover:bg-[#35373c] hover:text-white"
            onClick={onCreateCategory}
          >
            + Create Category
          </button>
        ) : null}
      </div>

      {myVoice ? (
        <div className="border-b border-[#1e1f22] bg-[#232428] px-3 py-2">
          <p className="text-xs font-bold text-[#23a55a]">Voice Connected</p>
          <p className="truncate text-xs text-[#b5bac1]">
            {channels.find((c) => c.id === myVoice.channelId)?.name ?? "Voice"} / {server.name}
          </p>
        </div>
      ) : null}
    </div>
  );
}
