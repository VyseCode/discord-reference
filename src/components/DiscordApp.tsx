"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import { AuthScreen } from "./AuthScreen";
import { Avatar } from "./Avatar";
import { ChannelSidebar } from "./ChannelSidebar";
import { DiscoverView } from "./DiscoverView";
import { HomeView } from "./HomeView";
import { MemberList } from "./MemberList";
import { MessageInput } from "./MessageInput";
import { MessageList } from "./MessageList";
import {
  ConfirmModal,
  CreateCategoryModal,
  CreateChannelModal,
  CreateServerModal,
  CreateThreadModal,
  InviteModal,
  JoinServerModal,
  MemberProfileModal,
  ServerSettingsModal,
} from "./Modals";
import { ServerRail } from "./ServerRail";
import { UserPanel } from "./UserPanel";
import type {
  Channel,
  Member,
  Message,
  PublicUser,
  SearchResult,
  Server,
  ServerBootstrap,
  VoiceSession,
} from "./types";

type View = "home" | "server" | "discover";
type ModalState =
  | { kind: "create-server" }
  | { kind: "join-server" }
  | { kind: "create-channel"; categoryId: string | null }
  | { kind: "edit-channel"; channel: Channel }
  | { kind: "create-category" }
  | { kind: "invite" }
  | { kind: "settings" }
  | { kind: "member"; member: Member }
  | { kind: "delete-channel"; channel: Channel }
  | { kind: "delete-server" }
  | { kind: "leave-server" }
  | { kind: "create-thread"; parent: Channel; initialName?: string }
  | null;

export default function DiscordApp() {
  const [user, setUser] = useState<PublicUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [servers, setServers] = useState<Server[]>([]);
  const [view, setView] = useState<View>("home");
  const [activeServerId, setActiveServerId] = useState<string | null>(null);
  const [bootstrap, setBootstrap] = useState<ServerBootstrap | null>(null);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchBusy, setSearchBusy] = useState(false);
  const [voiceSessions, setVoiceSessions] = useState<VoiceSession[]>([]);
  const [showMembers, setShowMembers] = useState(true);
  const pollRef = useRef<number | null>(null);

  const showToast = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast(""), 3200);
  }, []);

  const loadServers = useCallback(async () => {
    try {
      const result = await api<{ servers: Server[] }>("/api/servers");
      setServers(result.servers);
      return result.servers;
    } catch {
      return [];
    }
  }, []);

  const loadBootstrap = useCallback(async (serverId: string) => {
    const data = await api<ServerBootstrap>(`/api/servers/${serverId}`);
    setBootstrap(data);
    setVoiceSessions(data.voiceSessions);
    return data;
  }, []);

  const loadMessages = useCallback(async (channelId: string) => {
    const result = await api<{ messages: Message[] }>(
      `/api/messages?channelId=${channelId}&limit=50`,
    );
    setMessages(result.messages);
    return result.messages;
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        const result = await api<{ user: PublicUser | null }>("/api/auth/me");
        if (cancelled) return;
        setUser(result.user);
        if (result.user) {
          const list = await loadServers();
          if (!cancelled && list.length > 0) {
            // Stay on Home like Discord; servers are one click away.
          }
        }
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setAuthChecked(true);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [loadServers]);

  useEffect(() => {
    if (!activeChannelId || view !== "server") return;
    let cancelled = false;
    const channelId = activeChannelId;
    const timer = window.setTimeout(() => {
      if (!cancelled) void loadMessages(channelId).catch(() => undefined);
    }, 0);
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = window.setInterval(() => {
      if (!cancelled) void loadMessages(channelId).catch(() => undefined);
    }, 4000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [activeChannelId, view, loadMessages]);

  useEffect(() => {
    if (!activeServerId || view !== "server") return;
    const timer = window.setInterval(() => {
      void loadBootstrap(activeServerId).catch(() => undefined);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [activeServerId, view, loadBootstrap]);

  const activeChannel = useMemo(
    () => bootstrap?.channels.find((c) => c.id === activeChannelId) ?? null,
    [bootstrap, activeChannelId],
  );

  const myVoiceSession = useMemo(
    () => (user ? voiceSessions.find((v) => v.userId === user.id) ?? null : null),
    [voiceSessions, user],
  );

  async function openServer(serverId: string) {
    setError("");
    try {
      const data = await loadBootstrap(serverId);
      setActiveServerId(serverId);
      setView("server");
      const firstText =
        data.channels.find(
          (c) => !c.parentThreadId && (c.type === "text" || c.type === "announcement"),
        ) ??
        data.channels.find((c) => !c.parentThreadId) ??
        data.channels[0];
      if (firstText && firstText.type !== "voice") {
        setActiveChannelId(firstText.id);
        setReplyTo(null);
      } else {
        setActiveChannelId(null);
        setMessages([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open server.");
    }
  }

  async function refreshBootstrap() {
    if (!activeServerId) return;
    try {
      await loadBootstrap(activeServerId);
    } catch {
      // Keep current UI on transient errors.
    }
  }

  async function handleLogout() {
    try {
      await api("/api/auth/logout", { method: "POST", body: "{}" });
    } catch {
      // Clear local state regardless.
    }
    setUser(null);
    setServers([]);
    setBootstrap(null);
    setActiveServerId(null);
    setActiveChannelId(null);
    setMessages([]);
    setView("home");
  }

  async function joinVoice(channel: Channel) {
    setError("");
    try {
      await api("/api/voice?action=join", {
        method: "POST",
        body: JSON.stringify({ channelId: channel.id }),
      });
      showToast(`Joined ${channel.name}`);
      await refreshBootstrap();
      const result = await api<{ sessions: VoiceSession[] }>("/api/voice");
      setVoiceSessions(result.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join voice.");
    }
  }

  async function leaveVoice(channelId: string) {
    setError("");
    try {
      await api(`/api/voice?action=leave&channelId=${channelId}`, {
        method: "POST",
        body: "{}",
      });
      showToast("Left voice channel");
      await refreshBootstrap();
      const result = await api<{ sessions: VoiceSession[] }>("/api/voice");
      setVoiceSessions(result.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not leave voice.");
    }
  }

  async function toggleVoiceFlag(field: "muted" | "deafened" | "videoOn") {
    if (!myVoiceSession) return;
    setError("");
    try {
      const next = !myVoiceSession[field];
      await api("/api/voice", {
        method: "PATCH",
        body: JSON.stringify({ [field]: next }),
      });
      await refreshBootstrap();
      const result = await api<{ sessions: VoiceSession[] }>("/api/voice");
      setVoiceSessions(result.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update voice.");
    }
  }

  async function runSearch() {
    const term = searchQuery.trim();
    if (!term) {
      setSearchResults([]);
      return;
    }
    setSearchBusy(true);
    setSearchOpen(true);
    try {
      const result = await api<{ results: SearchResult[] }>(
        `/api/search?q=${encodeURIComponent(term)}&limit=30`,
      );
      setSearchResults(result.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setSearchBusy(false);
    }
  }

  async function openSearchResult(result: SearchResult) {
    setSearchOpen(false);
    setSearchQuery("");
    if (result.serverId) {
      await openServer(result.serverId);
      setActiveChannelId(result.channelId);
    } else {
      setView("home");
      showToast("Open that DM from Home → Direct Messages.");
    }
  }

  async function archiveThread(thread: Channel, archived: boolean) {
    setError("");
    try {
      await api(`/api/threads?id=${thread.id}`, {
        method: "PATCH",
        body: JSON.stringify({ archived }),
      });
      showToast(archived ? `Thread "${thread.name}" archived` : `Thread "${thread.name}" unarchived`);
      await refreshBootstrap();
      if (archived && activeChannelId === thread.id) {
        setActiveChannelId(thread.parentThreadId);
        setMessages([]);
        setReplyTo(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not archive thread.");
    }
  }

  async function openDMFromMember(userId: string) {
    setModal(null);
    setView("home");
    try {
      const dm = await api<{ dm: { id: string } }>("/api/dm", {
        method: "POST",
        body: JSON.stringify({ userId }),
      });
      showToast(`DM opened (${dm.dm.id.slice(0, 6)}…). Use Home → Direct Messages to continue.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open DM.");
    }
  }

  if (!authChecked) {
    return (
      <div className="flex h-full items-center justify-center bg-[#313338] text-[#b5bac1]">
        Loading Discord…
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthed={async (authed) => {
          setUser(authed);
          await loadServers();
          setView("home");
        }}
      />
    );
  }

  const server = bootstrap?.server ?? servers.find((s) => s.id === activeServerId) ?? null;

  return (
    <div className="flex h-full overflow-hidden bg-[#313338]">
      <ServerRail
        servers={servers}
        activeServerId={activeServerId}
        view={view}
        onSelectServer={(id) => void openServer(id)}
        onHome={() => {
          setView("home");
          setSearchOpen(false);
        }}
        onDiscover={() => {
          setView("discover");
          setSearchOpen(false);
        }}
        onCreate={() => setModal({ kind: "create-server" })}
        onJoin={() => setModal({ kind: "join-server" })}
      />

      {view === "discover" ? (
        <DiscoverView
          onJoined={async (joined) => {
            await loadServers();
            showToast(`Welcome to ${joined.name}!`);
            await openServer(joined.id);
          }}
        />
      ) : view === "home" ? (
        <div className="flex min-w-0 flex-1">
          <div className="flex w-60 shrink-0 flex-col bg-[#2b2d31]">
            <div className="flex h-12 items-center border-b border-[#1e1f22] px-4">
              <span className="font-semibold text-white">Friends</span>
            </div>
            <div className="discord-scroll flex-1 overflow-y-auto px-2 py-3">
              <p className="px-2 pb-1 text-[11px] font-bold tracking-wide text-[#949ba4] uppercase">
                Direct Messages
              </p>
              <p className="px-2 text-sm text-[#949ba4]">
                Pick a friend on the right, or search for someone to message.
              </p>
            </div>
            <UserPanel user={user} onUserUpdated={setUser} onLogout={() => void handleLogout()} />
          </div>
          <HomeView
            currentUser={user}
            onOpenDM={() => undefined}
            onUserUpdated={setUser}
          />
        </div>
      ) : server && bootstrap ? (
        <div className="flex min-w-0 flex-1">
          <div className="flex shrink-0 flex-col">
            <ChannelSidebar
              server={server}
              categories={bootstrap.categories}
              channels={bootstrap.channels}
              roles={bootstrap.roles}
              members={bootstrap.members}
              voiceSessions={voiceSessions}
              activeChannelId={activeChannelId}
              currentUser={user}
              isOwner={bootstrap.isOwner}
              onSelectChannel={(channel) => {
                setActiveChannelId(channel.id);
                setReplyTo(null);
                setMessages([]);
              }}
              onCreateChannel={(categoryId) =>
                setModal({ kind: "create-channel", categoryId })
              }
              onCreateCategory={() => setModal({ kind: "create-category" })}
              onEditChannel={(channel) => setModal({ kind: "edit-channel", channel })}
              onDeleteChannel={(channel) => setModal({ kind: "delete-channel", channel })}
              onJoinVoice={(channel) => void joinVoice(channel)}
              onLeaveVoice={(channelId) => void leaveVoice(channelId)}
              onServerSettings={() => setModal({ kind: "settings" })}
              onLeaveServer={() => setModal({ kind: "leave-server" })}
              onDeleteServer={() => setModal({ kind: "delete-server" })}
              onInvite={() => setModal({ kind: "invite" })}
              onCreateThread={(parent) => setModal({ kind: "create-thread", parent })}
              onArchiveThread={(thread, archived) => void archiveThread(thread, archived)}
            />
            <UserPanel user={user} onUserUpdated={setUser} onLogout={() => void handleLogout()} />
          </div>

          <div className="flex min-w-0 flex-1 flex-col bg-[#313338]">
            <header className="flex h-12 shrink-0 items-center gap-2 border-b border-[#232428] px-4">
              {activeChannel ? (
                <>
                  <span className="text-xl text-[#80848e]" aria-hidden="true">
                    {activeChannel.type === "voice" ? "🔊" : "#"}
                  </span>
                  <span className="font-semibold text-white">{activeChannel.name}</span>
                  {activeChannel.topic ? (
                    <>
                      <span className="h-6 w-px bg-[#3f4147]" aria-hidden="true" />
                      <span className="min-w-0 flex-1 truncate text-sm text-[#b5bac1]">
                        {activeChannel.topic}
                      </span>
                    </>
                  ) : (
                    <span className="flex-1" />
                  )}
                </>
              ) : (
                <span className="font-semibold text-white">{server.name}</span>
              )}
              <div className="relative ml-auto flex shrink-0 items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSearch();
                  }}
                  className="flex items-center gap-1 rounded bg-[#1e1f22] px-2 py-1"
                >
                  <input
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onFocus={() => setSearchOpen(true)}
                    placeholder="Search"
                    aria-label="Search messages"
                    className="w-28 bg-transparent text-sm text-[#dbdee1] outline-none placeholder:text-[#949ba4] sm:w-36"
                  />
                  <button type="submit" aria-label="Search" className="text-[#949ba4] hover:text-white">
                    🔍
                  </button>
                </form>
                <button
                  type="button"
                  className={`rounded px-1.5 py-1 text-sm ${showMembers ? "text-white" : "text-[#b5bac1] hover:text-white"}`}
                  onClick={() => setShowMembers((v) => !v)}
                  aria-pressed={showMembers}
                  title="Toggle member list"
                >
                  👥
                </button>
                {searchOpen ? (
                  <div className="discord-pop absolute top-10 right-0 z-40 w-[min(420px,90vw)] rounded-lg bg-[#111214] p-2 shadow-2xl">
                    <p className="px-2 py-1 text-[11px] font-bold tracking-wide text-[#949ba4] uppercase">
                      {searchBusy ? "Searching…" : `${searchResults.length} result${searchResults.length === 1 ? "" : "s"}`}
                    </p>
                    {searchResults.length === 0 && !searchBusy ? (
                      <p className="px-2 py-3 text-sm text-[#949ba4]">
                        {searchQuery.trim() ? "No messages matched." : "Type to search your servers and DMs."}
                      </p>
                    ) : (
                      <div className="discord-scroll max-h-80 overflow-y-auto">
                        {searchResults.map((result) => (
                          <button
                            key={result.id}
                            type="button"
                            className="flex w-full items-start gap-2 rounded px-2 py-2 text-left hover:bg-[#2b2d31]"
                            onClick={() => void openSearchResult(result)}
                          >
                            <Avatar name={result.author?.displayName ?? "?"} color={result.author?.avatarColor ?? "#5865F2"} size={32} />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm text-[#dbdee1]">
                                <span className="font-medium text-white">#{result.channelName}</span>{" "}
                                {result.content}
                              </span>
                              <span className="block truncate text-xs text-[#949ba4]">
                                {result.author?.displayName ?? "Unknown"} • {new Date(result.createdAt).toLocaleString()}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      className="mt-1 w-full rounded px-2 py-1.5 text-right text-xs text-[#949ba4] hover:text-white"
                      onClick={() => setSearchOpen(false)}
                    >
                      Close
                    </button>
                  </div>
                ) : null}
              </div>
            </header>

            {error ? (
              <p role="alert" className="shrink-0 bg-[#f23f43]/15 px-4 py-2 text-sm text-[#fda4a5]">
                {error}{" "}
                <button type="button" className="underline" onClick={() => setError("")}>Dismiss</button>
              </p>
            ) : null}

            {activeChannel?.parentThreadId && activeChannel.archivedAt ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#2b2d31] text-3xl">🧵</div>
                <h2 className="text-xl font-bold text-white">{activeChannel.name}</h2>
                <p className="max-w-md text-sm text-[#b5bac1]">
                  This thread is archived. Its messages stay searchable, but no new messages can be sent until it is unarchived.
                </p>
                <button
                  type="button"
                  className="rounded bg-[#5865F2] px-4 py-2 text-sm font-medium text-white hover:bg-[#4752c4]"
                  onClick={() => void archiveThread(activeChannel, false)}
                >
                  Unarchive Thread
                </button>
              </div>
            ) : activeChannel?.type === "voice" ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6">
                <div className="flex h-24 w-24 items-center justify-center rounded-full bg-[#2b2d31] text-4xl">🔊</div>
                <h2 className="text-xl font-bold text-white">{activeChannel.name}</h2>
                <p className="max-w-md text-center text-sm text-[#b5bac1]">
                  Voice is simulated presence in this local reference — join to show you&rsquo;re here, mute/deafen, and toggle camera state. No audio is transmitted.
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {myVoiceSession?.channelId === activeChannel.id ? (
                    <>
                      <button type="button" className="rounded bg-[#2b2d31] px-4 py-2 text-sm font-medium text-white hover:bg-[#35373c]" onClick={() => void toggleVoiceFlag("muted")}>
                        {myVoiceSession.muted ? "🔇 Unmute" : "🎙 Mute"}
                      </button>
                      <button type="button" className="rounded bg-[#2b2d31] px-4 py-2 text-sm font-medium text-white hover:bg-[#35373c]" onClick={() => void toggleVoiceFlag("deafened")}>
                        {myVoiceSession.deafened ? "🎧 Undeafen" : "🎧 Deafen"}
                      </button>
                      <button type="button" className="rounded bg-[#2b2d31] px-4 py-2 text-sm font-medium text-white hover:bg-[#35373c]" onClick={() => void toggleVoiceFlag("videoOn")}>
                        {myVoiceSession.videoOn ? "📹 Camera On" : "📹 Camera Off"}
                      </button>
                      <button type="button" className="rounded bg-[#d83a3e] px-4 py-2 text-sm font-medium text-white hover:bg-[#a12829]" onClick={() => void leaveVoice(activeChannel.id)}>
                        Disconnect
                      </button>
                    </>
                  ) : (
                    <button type="button" className="rounded bg-[#248046] px-5 py-2.5 font-medium text-white hover:bg-[#1a6334]" onClick={() => void joinVoice(activeChannel)}>
                      Join Voice
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap justify-center gap-3">
                  {voiceSessions
                    .filter((v) => v.channelId === activeChannel.id)
                    .map((session) => {
                      const member = bootstrap.members.find((m) => m.userId === session.userId);
                      const name = member?.nickname || member?.user?.displayName || "Unknown";
                      return (
                        <div key={session.id} className="flex flex-col items-center gap-1">
                          <Avatar name={name} color={member?.user?.avatarColor ?? "#5865F2"} size={64} status={member?.user?.status} showStatus />
                          <span className="max-w-24 truncate text-xs text-[#dbdee1]">{name}</span>
                          <span className="text-[10px] text-[#949ba4]">
                            {session.muted ? "Muted" : "Live"}{session.videoOn ? " • Camera" : ""}
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>
            ) : activeChannel ? (
              <>
                <MessageList
                  messages={messages}
                  currentUserId={user.id}
                  onChanged={() => void loadMessages(activeChannel.id).catch(() => undefined)}
                  onReply={setReplyTo}
                  onCreateThread={(message) => {
                    if (!activeChannel.parentThreadId) {
                      setModal({
                        kind: "create-thread",
                        parent: activeChannel,
                        initialName: message.content.trim().slice(0, 60),
                      });
                    }
                  }}
                  channelName={activeChannel.name}
                />
                <MessageInput
                  channelId={activeChannel.id}
                  channelName={activeChannel.name}
                  replyTo={replyTo}
                  onCancelReply={() => setReplyTo(null)}
                  onSent={() => void loadMessages(activeChannel.id).catch(() => undefined)}
                />
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-[#949ba4]">
                Select a text channel to start chatting.
              </div>
            )}
          </div>

          {showMembers ? (
            <MemberList
              members={bootstrap.members}
              roles={bootstrap.roles}
              ownerId={server.ownerId}
              onSelectMember={(member) => setModal({ kind: "member", member })}
            />
          ) : null}
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center bg-[#313338] p-6 text-center">
          <div>
            <p className="text-[#b5bac1]">No servers yet. Create one with + or join with an invite.</p>
            <button type="button" className="mt-3 rounded bg-[#5865F2] px-4 py-2 text-sm font-medium text-white hover:bg-[#4752c4]" onClick={() => setModal({ kind: "create-server" })}>
              Create a Server
            </button>
          </div>
        </div>
      )}

      {toast ? (
        <div role="status" className="discord-pop fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-md bg-[#111214] px-4 py-2.5 text-sm text-white shadow-2xl">
          ✓ {toast}
        </div>
      ) : null}

      {modal?.kind === "create-server" ? (
        <CreateServerModal
          onClose={() => setModal(null)}
          onCreated={async (created) => {
            setModal(null);
            await loadServers();
            showToast(`Server ${created.name} created!`);
            await openServer(created.id);
          }}
        />
      ) : null}
      {modal?.kind === "join-server" ? (
        <JoinServerModal
          onClose={() => setModal(null)}
          onJoined={async (joined) => {
            setModal(null);
            await loadServers();
            showToast(`Welcome to ${joined.name}!`);
            await openServer(joined.id);
          }}
        />
      ) : null}
      {modal?.kind === "create-channel" && server ? (
        <CreateChannelModal
          serverId={server.id}
          categoryId={modal.categoryId}
          categories={bootstrap?.categories ?? []}
          onClose={() => setModal(null)}
          onSaved={async () => {
            setModal(null);
            await refreshBootstrap();
            showToast("Channel created");
          }}
        />
      ) : null}
      {modal?.kind === "edit-channel" && server ? (
        <CreateChannelModal
          serverId={server.id}
          categoryId={modal.channel.categoryId}
          categories={bootstrap?.categories ?? []}
          editing={modal.channel}
          onClose={() => setModal(null)}
          onSaved={async () => {
            setModal(null);
            await refreshBootstrap();
            showToast("Channel updated");
          }}
        />
      ) : null}
      {modal?.kind === "create-thread" ? (
        <CreateThreadModal
          parent={modal.parent}
          initialName={modal.initialName}
          onClose={() => setModal(null)}
          onCreated={async (thread) => {
            setModal(null);
            await refreshBootstrap();
            setActiveChannelId(thread.id);
            setMessages([]);
            setReplyTo(null);
            showToast(`Thread "${thread.name}" created`);
          }}
        />
      ) : null}
      {modal?.kind === "create-category" && server ? (
        <CreateCategoryModal
          serverId={server.id}
          onClose={() => setModal(null)}
          onSaved={async () => {
            setModal(null);
            await refreshBootstrap();
            showToast("Category created");
          }}
        />
      ) : null}
      {modal?.kind === "invite" && server ? (
        <InviteModal
          server={server}
          invites={bootstrap?.invites ?? []}
          onClose={() => setModal(null)}
          onChanged={() => void refreshBootstrap()}
        />
      ) : null}
      {modal?.kind === "settings" && server ? (
        <ServerSettingsModal
          server={server}
          roles={bootstrap?.roles ?? []}
          members={bootstrap?.members ?? []}
          currentUser={user}
          isOwner={bootstrap?.isOwner ?? false}
          onClose={() => setModal(null)}
          onChanged={async () => {
            await loadServers();
            await refreshBootstrap();
          }}
        />
      ) : null}
      {modal?.kind === "member" && server ? (
        <MemberProfileModal
          member={modal.member}
          roles={bootstrap?.roles ?? []}
          serverName={server.name}
          isOwner={bootstrap?.isOwner ?? false}
          currentUserId={user.id}
          onClose={() => setModal(null)}
          onDM={(userId) => void openDMFromMember(userId)}
          onChanged={() => void refreshBootstrap()}
        />
      ) : null}
      {modal?.kind === "delete-channel" ? (
        <ConfirmModal
          title={`Delete #${modal.channel.name}?`}
          body="This will permanently delete this channel and all of its messages. This action cannot be undone."
          confirmLabel="Delete Channel"
          danger
          onClose={() => setModal(null)}
          onConfirm={async () => {
            try {
              await api(`/api/channels?id=${modal.channel.id}`, { method: "DELETE" });
              setModal(null);
              if (activeChannelId === modal.channel.id) {
                setActiveChannelId(null);
                setMessages([]);
              }
              await refreshBootstrap();
              showToast("Channel deleted");
            } catch (err) {
              setError(err instanceof Error ? err.message : "Could not delete channel.");
              setModal(null);
            }
          }}
        />
      ) : null}
      {modal?.kind === "delete-server" && server ? (
        <ConfirmModal
          title={`Delete ${server.name}?`}
          body="This will permanently delete this server, all channels, roles, invites, and messages. This action cannot be undone."
          confirmLabel="Delete Server"
          danger
          onClose={() => setModal(null)}
          onConfirm={async () => {
            try {
              await api(`/api/servers?id=${server.id}`, { method: "DELETE" });
              setModal(null);
              setBootstrap(null);
              setActiveServerId(null);
              setActiveChannelId(null);
              setMessages([]);
              setView("home");
              await loadServers();
              showToast("Server deleted");
            } catch (err) {
              setError(err instanceof Error ? err.message : "Could not delete server.");
              setModal(null);
            }
          }}
        />
      ) : null}
      {modal?.kind === "leave-server" && server ? (
        <ConfirmModal
          title={`Leave ${server.name}?`}
          body="You will lose access to this server's channels and messages. You can rejoin later with a new invite."
          confirmLabel="Leave Server"
          danger
          onClose={() => setModal(null)}
          onConfirm={async () => {
            try {
              await api(`/api/servers/${server.id}/leave`, { method: "POST", body: "{}" });
              setModal(null);
              setBootstrap(null);
              setActiveServerId(null);
              setActiveChannelId(null);
              setMessages([]);
              setView("home");
              await loadServers();
              showToast("You left the server");
            } catch (err) {
              setError(err instanceof Error ? err.message : "Could not leave server.");
              setModal(null);
            }
          }}
        />
      ) : null}
    </div>
  );
}
