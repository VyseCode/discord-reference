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
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  void roles;

  const memberByUserId = new Map(members.map((m) => [m.userId, m]));
  const myVoice = voiceSessions.find((v) => v.userId === currentUser.id);

  const uncategorized = channels.filter((c) => !c.categoryId);
  const grouped = categories
    .map((cat) => ({
      category: cat,
      channels: channels
        .filter((c) => c.categoryId === cat.id)
        .sort((a, b) => a.position - b.position),
    }))
    .sort((a, b) => a.category.position - b.category.position);

  function renderChannel(channel: Channel) {
    const isVoice = channel.type === "voice";
    const inVoice = voiceSessions.filter((v) => v.channelId === channel.id);
    const active = activeChannelId === channel.id;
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
          {isOwner && !isVoice ? (
            <span className="hidden shrink-0 items-center gap-0.5 group-hover:flex">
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
            </span>
          ) : null}
        </div>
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
            {uncategorized.sort((a, b) => a.position - b.position).map(renderChannel)}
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
                  {catChannels.map(renderChannel)}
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
