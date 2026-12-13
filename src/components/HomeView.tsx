"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import { Avatar } from "./Avatar";
import { MessageInput } from "./MessageInput";
import { MessageList } from "./MessageList";
import type { DMRow, FriendRow, Message, PublicUser } from "./types";

type HomeTab = "friends" | "nitro" | "shop";

export function HomeView({
  currentUser,
  onOpenDM,
  onUserUpdated,
}: {
  currentUser: PublicUser;
  onOpenDM: (dmId: string, other: PublicUser) => void;
  onUserUpdated: (user: PublicUser) => void;
}) {
  const [tab, setTab] = useState<HomeTab>("friends");
  const [friends, setFriends] = useState<FriendRow[]>([]);
  const [dms, setDms] = useState<DMRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [addUsername, setAddUsername] = useState("");
  const [addTag, setAddTag] = useState("");
  const [addBusy, setAddBusy] = useState(false);
  const [addMsg, setAddMsg] = useState("");
  const [activeDM, setActiveDM] = useState<DMRow | null>(null);
  const [dmMessages, setDmMessages] = useState<Message[]>([]);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [userSearch, setUserSearch] = useState("");
  const [userResults, setUserResults] = useState<PublicUser[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [friendResult, dmResult] = await Promise.all([
        api<{ friends: FriendRow[] }>("/api/friends"),
        api<{ dms: DMRow[] }>("/api/dm"),
      ]);
      setFriends(friendResult.friends);
      setDms(dmResult.dms);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load friends.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    if (!activeDM) return;
    let cancelled = false;
    async function loadMessages() {
      try {
        const result = await api<{ messages: Message[] }>(
          `/api/messages?channelId=${activeDM!.id}&limit=50`,
        );
        if (!cancelled) setDmMessages(result.messages);
      } catch {
        if (!cancelled) setDmMessages([]);
      }
    }
    void loadMessages();
    const timer = window.setInterval(() => void loadMessages(), 4000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeDM]);

  useEffect(() => {
    const term = userSearch.trim();
    if (term.length < 2) {
      const timer = window.setTimeout(() => setUserResults([]), 0);
      return () => window.clearTimeout(timer);
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const result = await api<{ users: PublicUser[] }>(
          `/api/users?q=${encodeURIComponent(term)}`,
        );
        if (!cancelled) setUserResults(result.users);
      } catch {
        if (!cancelled) setUserResults([]);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userSearch]);

  async function sendFriendRequest(event: FormEvent) {
    event.preventDefault();
    setAddBusy(true);
    setAddMsg("");
    setError("");
    try {
      await api("/api/friends?action=request", {
        method: "POST",
        body: JSON.stringify({
          username: addUsername.trim(),
          discriminator: addTag.trim() || undefined,
        }),
      });
      setAddMsg("Friend request sent!");
      setAddUsername("");
      setAddTag("");
      await load();
    } catch (err) {
      setAddMsg(err instanceof Error ? err.message : "Could not send request.");
    } finally {
      setAddBusy(false);
    }
  }

  async function friendAction(action: string, id: string) {
    setError("");
    try {
      await api(`/api/friends?action=${action}&id=${id}`, { method: "POST", body: "{}" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    }
  }

  async function openDMWith(userId: string) {
    setError("");
    try {
      const result = await api<{ dm: { id: string } }>("/api/dm", {
        method: "POST",
        body: JSON.stringify({ userId }),
      });
      await load();
      const fresh = await api<{ dms: DMRow[] }>("/api/dm");
      const found = fresh.dms.find((d) => d.id === result.dm.id);
      if (found?.otherUser) {
        setActiveDM(found);
        onOpenDM(found.id, found.otherUser);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open DM.");
    }
  }

  const accepted = friends.filter((f) => f.status === "accepted");
  const pendingIncoming = friends.filter((f) => f.status === "pending" && f.direction === "incoming");
  const pendingOutgoing = friends.filter((f) => f.status === "pending" && f.direction === "outgoing");
  const blocked = friends.filter((f) => f.status === "blocked");

  if (activeDM?.otherUser) {
    const other = activeDM.otherUser;
    return (
      <div className="flex min-w-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col bg-[#313338]">
          <header className="flex h-12 shrink-0 items-center gap-2 border-b border-[#232428] px-4">
            <button
              type="button"
              className="rounded px-1 text-[#b5bac1] hover:text-white"
              onClick={() => setActiveDM(null)}
              aria-label="Back to friends"
            >
              ←
            </button>
            <Avatar name={other.displayName} color={other.avatarColor} size={24} status={other.status} showStatus />
            <span className="font-semibold text-white">{other.displayName}</span>
            <span className="text-xs text-[#949ba4]">{other.username}#{other.discriminator}</span>
          </header>
          <MessageList
            messages={dmMessages}
            currentUserId={currentUser.id}
            onChanged={() => {
              void api<{ messages: Message[] }>(`/api/messages?channelId=${activeDM.id}&limit=50`)
                .then((r) => setDmMessages(r.messages))
                .catch(() => undefined);
            }}
            onReply={setReplyTo}
            channelName={other.displayName}
          />
          <MessageInput
            channelId={activeDM.id}
            channelName={other.displayName}
            replyTo={replyTo}
            onCancelReply={() => setReplyTo(null)}
            onSent={() => {
              void api<{ messages: Message[] }>(`/api/messages?channelId=${activeDM.id}&limit=50`)
                .then((r) => setDmMessages(r.messages))
                .catch(() => undefined);
            }}
          />
        </div>
        <aside className="hidden w-80 shrink-0 overflow-y-auto bg-[#2b2d31] p-4 xl:block">
          <div className="overflow-hidden rounded-lg bg-[#1e1f22]">
            <div className="h-14" style={{ backgroundColor: other.avatarColor }} />
            <div className="px-4 pb-4">
              <div className="-mt-8 mb-2">
                <Avatar name={other.displayName} color={other.avatarColor} size={64} status={other.status} showStatus />
              </div>
              <p className="text-lg font-bold text-white">{other.displayName}</p>
              <p className="text-sm text-[#b5bac1]">{other.username}#{other.discriminator}</p>
              {other.bio ? <p className="mt-2 text-sm text-[#dbdee1]">{other.bio}</p> : null}
              {other.customStatus ? <p className="mt-1 text-sm text-[#949ba4]">{other.customStatus}</p> : null}
            </div>
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col bg-[#313338]">
        <header className="flex h-12 shrink-0 flex-wrap items-center gap-2 border-b border-[#232428] px-4">
          <span className="text-lg" aria-hidden="true">👥</span>
          <span className="font-semibold text-white">Friends</span>
          <span className="h-6 w-px bg-[#3f4147]" aria-hidden="true" />
          {(
            [
              ["friends", "Friends"],
              ["nitro", "Nitro"],
              ["shop", "Shop"],
            ] as Array<[HomeTab, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`rounded px-2 py-1 text-sm font-medium ${tab === value ? "bg-[#404249] text-white" : "text-[#b5bac1] hover:bg-[#35373c] hover:text-white"}`}
              aria-pressed={tab === value}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setTab("friends")}
            className="ml-auto rounded bg-[#248046] px-3 py-1 text-sm font-medium text-white hover:bg-[#1a6334]"
          >
            Add Friend
          </button>
        </header>

        <div className="discord-scroll flex-1 overflow-y-auto px-5 py-4">
          {error ? (
            <p role="alert" className="mb-3 text-sm text-[#f23f43]">{error}</p>
          ) : null}

          {tab === "nitro" ? (
            <div className="mx-auto max-w-xl text-center">
              <div className="rounded-2xl bg-gradient-to-br from-[#5865F2] to-[#EB459E] p-8 text-white">
                <h2 className="text-2xl font-bold">Discord Nitro</h2>
                <p className="mt-2 text-sm opacity-90">
                  Custom emoji everywhere, HD video, bigger uploads, and animated avatars — simulated in this local reference.
                </p>
                <p className="mt-4 text-3xl font-bold">$9.99<span className="text-base font-normal">/month</span></p>
                <button type="button" className="mt-4 rounded bg-white px-5 py-2 font-medium text-[#5865F2] hover:bg-[#e3e5e8]" onClick={() => setAddMsg("Nitro is simulated in this local reference — no payment taken.")}>
                  Subscribe (demo)
                </button>
              </div>
              {addMsg ? <p className="mt-3 text-sm text-[#b5bac1]">{addMsg}</p> : null}
            </div>
          ) : null}

          {tab === "shop" ? (
            <div>
              <h2 className="text-lg font-bold text-white">Shop</h2>
              <p className="mt-1 text-sm text-[#b5bac1]">Avatar decorations and profile effects — simulated locally.</p>
              <div className="mt-4 grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
                {[
                  ["✨ Starfall Frame", "Animated avatar frame", "$4.99"],
                  ["🌊 Wave Banner", "Profile banner effect", "$2.99"],
                  ["🔥 Ember Glow", "Nameplate glow", "$3.99"],
                  ["🎧 Lo-fi Pack", "Soundboard pack", "$1.99"],
                ].map(([name, desc, price]) => (
                  <div key={name} className="rounded-lg bg-[#2b2d31] p-4">
                    <p className="font-semibold text-white">{name}</p>
                    <p className="text-sm text-[#949ba4]">{desc}</p>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="font-bold text-white">{price}</span>
                      <button type="button" className="rounded bg-[#5865F2] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#4752c4]" onClick={() => setAddMsg(`${name} is simulated in this local reference.`)}>
                        Buy (demo)
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              {addMsg ? <p className="mt-3 text-sm text-[#b5bac1]">{addMsg}</p> : null}
            </div>
          ) : null}

          {tab === "friends" ? (
            <>
              <form onSubmit={sendFriendRequest} className="max-w-xl">
                <h2 className="text-base font-bold text-white">ADD FRIEND</h2>
                <p className="mt-0.5 text-sm text-[#b5bac1]">You can add friends with their Discord username.</p>
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-[#1e1f22] bg-[#1e1f22] px-3 py-1.5 focus-within:border-[#00a8fc]">
                  <input
                    className="min-w-0 flex-1 bg-transparent py-1.5 text-[#dbdee1] outline-none placeholder:text-[#6d6f78]"
                    value={addUsername}
                    onChange={(e) => setAddUsername(e.target.value)}
                    placeholder="Username"
                    aria-label="Friend username"
                    maxLength={32}
                  />
                  <span className="text-[#949ba4]">#</span>
                  <input
                    className="w-16 bg-transparent py-1.5 text-[#dbdee1] outline-none placeholder:text-[#6d6f78]"
                    value={addTag}
                    onChange={(e) => setAddTag(e.target.value)}
                    placeholder="0000"
                    aria-label="Friend tag (optional)"
                    maxLength={4}
                  />
                  <button type="submit" disabled={addBusy || !addUsername.trim()} className="shrink-0 rounded bg-[#5865F2] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#4752c4] disabled:opacity-50">
                    {addBusy ? "Sending…" : "Send Friend Request"}
                  </button>
                </div>
                {addMsg ? <p className="mt-2 text-sm text-[#23a55a]">{addMsg}</p> : null}
              </form>

              <div className="mt-5 max-w-xl">
                <label className="mb-1.5 block text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase" htmlFor="home-user-search">
                  Find people
                </label>
                <input
                  id="home-user-search"
                  className="w-full rounded bg-[#1e1f22] px-3 py-2 text-[#dbdee1] outline-none focus:ring-2 focus:ring-[#00a8fc]/60"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search by username or display name…"
                />
                {userResults.length > 0 ? (
                  <div className="mt-2 flex flex-col gap-1">
                    {userResults.map((user) => (
                      <div key={user.id} className="flex items-center gap-3 rounded bg-[#2b2d31] px-3 py-2">
                        <Avatar name={user.displayName} color={user.avatarColor} size={36} status={user.status} showStatus />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-white">{user.displayName}</p>
                          <p className="truncate text-xs text-[#949ba4]">{user.username}#{user.discriminator}</p>
                        </div>
                        <button type="button" className="rounded bg-[#5865F2] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#4752c4]" onClick={() => void openDMWith(user.id)}>
                          Message
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              {loading ? (
                <p className="mt-6 text-sm text-[#949ba4]">Loading friends…</p>
              ) : (
                <>
                  <FriendSection title={`Pending — ${pendingIncoming.length}`} empty="No pending incoming requests.">
                    {pendingIncoming.map((f) => (
                      <FriendRowView key={f.id} row={f} actions={
                        <>
                          <button type="button" className="rounded bg-[#248046] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#1a6334]" onClick={() => void friendAction("accept", f.id)}>Accept</button>
                          <button type="button" className="rounded bg-[#2b2d31] px-3 py-1.5 text-xs text-[#dbdee1] hover:bg-[#35373c]" onClick={() => void friendAction("decline", f.id)}>Decline</button>
                        </>
                      } />
                    ))}
                  </FriendSection>

                  <FriendSection title={`All Friends — ${accepted.length}`} empty="Wumpus is waiting on friends. You don't have any yet — add one above!">
                    {accepted.map((f) => (
                      <FriendRowView key={f.id} row={f} actions={
                        <>
                          <button type="button" className="rounded bg-[#5865F2] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#4752c4]" onClick={() => f.otherUser && void openDMWith(f.otherUser.id)}>Message</button>
                          <button type="button" className="rounded bg-[#2b2d31] px-3 py-1.5 text-xs text-[#f23f43] hover:bg-[#35373c]" onClick={() => void friendAction("remove", f.id)}>Remove</button>
                        </>
                      } />
                    ))}
                  </FriendSection>

                  {pendingOutgoing.length > 0 ? (
                    <FriendSection title={`Outgoing — ${pendingOutgoing.length}`} empty="">
                      {pendingOutgoing.map((f) => (
                        <FriendRowView key={f.id} row={f} actions={
                          <button type="button" className="rounded bg-[#2b2d31] px-3 py-1.5 text-xs text-[#dbdee1] hover:bg-[#35373c]" onClick={() => void friendAction("decline", f.id)}>Cancel</button>
                        } />
                      ))}
                    </FriendSection>
                  ) : null}

                  {blocked.length > 0 ? (
                    <FriendSection title={`Blocked — ${blocked.length}`} empty="">
                      {blocked.map((f) => (
                        <FriendRowView key={f.id} row={f} actions={
                          <button type="button" className="rounded bg-[#2b2d31] px-3 py-1.5 text-xs text-[#dbdee1] hover:bg-[#35373c]" onClick={() => void friendAction("remove", f.id)}>Unblock</button>
                        } />
                      ))}
                    </FriendSection>
                  ) : null}
                </>
              )}
            </>
          ) : null}
        </div>
      </div>

      <aside className="hidden w-80 shrink-0 border-l border-[#232428] bg-[#313338] p-4 xl:block">
        <h3 className="text-base font-bold text-white">Direct Messages</h3>
        {dms.length === 0 ? (
          <p className="mt-2 text-sm text-[#949ba4]">No conversations yet. Message a friend to start one.</p>
        ) : (
          <div className="mt-2 flex flex-col gap-1">
            {dms.map((dm) => (
              <button
                key={dm.id}
                type="button"
                className="flex items-center gap-3 rounded px-2 py-2 text-left hover:bg-[#35373c]"
                onClick={() => {
                  setActiveDM(dm);
                  if (dm.otherUser) onOpenDM(dm.id, dm.otherUser);
                }}
              >
                <Avatar name={dm.otherUser?.displayName ?? "?"} color={dm.otherUser?.avatarColor ?? "#5865F2"} size={36} status={dm.otherUser?.status} showStatus />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-white">{dm.otherUser?.displayName ?? "Unknown"}</span>
                  <span className="block truncate text-xs text-[#949ba4]">{dm.otherUser?.username ?? ""}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        <p className="mt-4 text-[11px] leading-relaxed text-[#6d6f78]">
          Signed in as {currentUser.displayName}. Use the server rail to open a community, or discover public servers below.
        </p>
        <button
          type="button"
          className="mt-2 text-xs text-[#00a8fc] hover:underline"
          onClick={() => onUserUpdated(currentUser)}
        >
          Refresh profile
        </button>
      </aside>
    </div>
  );
}

function FriendSection({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: React.ReactNode;
}) {
  const hasChildren = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return (
    <section className="mt-6 max-w-3xl">
      <h3 className="text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase">{title}</h3>
      {hasChildren ? (
        <div className="mt-2 flex flex-col divide-y divide-[#3f4147] border-t border-b border-[#3f4147]">{children}</div>
      ) : (
        <p className="mt-2 text-sm text-[#949ba4]">{empty}</p>
      )}
    </section>
  );
}

function FriendRowView({
  row,
  actions,
}: {
  row: FriendRow;
  actions: React.ReactNode;
}) {
  const user = row.otherUser;
  if (!user) return null;
  return (
    <div className="flex items-center gap-3 py-2.5">
      <Avatar name={user.displayName} color={user.avatarColor} size={40} status={user.status} showStatus />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium text-white">
          {user.displayName}
          <span className="ml-2 text-xs font-normal text-[#949ba4]">{user.username}#{user.discriminator}</span>
        </p>
        <p className="truncate text-xs text-[#b5bac1]">{user.customStatus || user.status}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
    </div>
  );
}
