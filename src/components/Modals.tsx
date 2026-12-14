"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "./api";
import { Avatar } from "./Avatar";
import type { Category, Channel, Invite, Member, PublicUser, Role, Server } from "./types";

export function ModalShell({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`discord-pop w-full ${wide ? "max-w-2xl" : "max-w-md"} max-h-[90vh] overflow-y-auto rounded-lg bg-[#313338] shadow-2xl`}
      >
        <div className="flex items-center justify-between px-6 pt-5 pb-2">
          <h2 className="text-lg font-bold text-white">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 text-[#b5bac1] hover:text-white"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <div className="px-6 pb-6">{children}</div>
      </div>
    </div>
  );
}

const inputCls =
  "w-full rounded bg-[#1e1f22] px-3 py-2.5 text-[#dbdee1] outline-none focus:ring-2 focus:ring-[#00a8fc]/60";
const labelCls =
  "mb-1.5 block text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase";
const primaryBtn =
  "rounded bg-[#5865F2] px-4 py-2 text-sm font-medium text-white hover:bg-[#4752c4] disabled:opacity-60";
const ghostBtn = "rounded px-4 py-2 text-sm text-[#dbdee1] hover:underline";

export function CreateServerModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (server: Server) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [iconColor, setIconColor] = useState("#5865F2");
  const [discoverable, setDiscoverable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ server: Server }>("/api/servers", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), description: description.trim(), iconColor, discoverable }),
      });
      onCreated(result.server);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Create Your Server" onClose={onClose}>
      <p className="text-sm text-[#b5bac1]">
        Your server is where you and your friends hang out. Make yours and start talking.
      </p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
        <div>
          <label className={labelCls} htmlFor="server-name">Server Name *</label>
          <input id="server-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={100} placeholder="e.g. Nova Devs" autoFocus />
        </div>
        <div>
          <label className={labelCls} htmlFor="server-desc">Description</label>
          <input id="server-desc" className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="What is this server about?" />
        </div>
        <div>
          <span className={labelCls}>Icon Color</span>
          <div className="flex flex-wrap gap-2">
            {["#5865F2", "#EB459E", "#57F287", "#FEE75C", "#ED4245", "#9B59B6", "#E67E22", "#1ABC9C"].map((c) => (
              <button key={c} type="button" className={`h-9 w-9 rounded-full ${iconColor === c ? "ring-2 ring-white ring-offset-2 ring-offset-[#313338]" : ""}`} style={{ backgroundColor: c }} onClick={() => setIconColor(c)} aria-label={`Icon color ${c}`} />
            ))}
          </div>
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-[#dbdee1]">
          <input type="checkbox" checked={discoverable} onChange={(e) => setDiscoverable(e.target.checked)} className="h-4 w-4 accent-[#5865F2]" />
          Make discoverable in the public server directory
        </label>
        {error ? <p role="alert" className="text-sm text-[#f23f43]">{error}</p> : null}
        <div className="flex items-center justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryBtn}>{busy ? "Creating…" : "Create"}</button>
        </div>
      </form>
    </ModalShell>
  );
}

export function JoinServerModal({
  onClose,
  onJoined,
}: {
  onClose: () => void;
  onJoined: (server: Server) => void;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{ server: Server } | null>(null);

  async function lookup() {
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      const result = await api<{ server: Server }>(`/api/invites?code=${encodeURIComponent(code.trim())}`);
      setPreview(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not find that invite.");
    } finally {
      setBusy(false);
    }
  }

  async function join() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ server: Server }>("/api/invites?action=join", {
        method: "POST",
        body: JSON.stringify({ code: code.trim() }),
      });
      onJoined(result.server);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Join a Server" onClose={onClose}>
      <p className="text-sm text-[#b5bac1]">
        Enter an invite code below to join an existing server.
      </p>
      <div className="mt-4 flex flex-col gap-3">
        <div>
          <label className={labelCls} htmlFor="join-code">Invite Link / Code</label>
          <input id="join-code" className={inputCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. a1b2c3d4" autoFocus />
        </div>
        {preview ? (
          <div className="flex items-center gap-3 rounded-lg bg-[#1e1f22] p-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-full text-white" style={{ backgroundColor: preview.server.iconColor }}>
              {preview.server.name.slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold text-white">{preview.server.name}</p>
              <p className="truncate text-xs text-[#b5bac1]">{preview.server.memberCount} members</p>
            </div>
          </div>
        ) : null}
        {error ? <p role="alert" className="text-sm text-[#f23f43]">{error}</p> : null}
        <div className="flex items-center justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
          {!preview ? (
            <button type="button" disabled={busy || code.trim().length < 4} className={primaryBtn} onClick={() => void lookup()}>
              {busy ? "Checking…" : "Preview"}
            </button>
          ) : (
            <button type="button" disabled={busy} className={primaryBtn} onClick={() => void join()}>
              {busy ? "Joining…" : "Join Server"}
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}

export function CreateChannelModal({
  serverId,
  categoryId,
  categories,
  editing,
  onClose,
  onSaved,
}: {
  serverId: string;
  categoryId: string | null;
  categories: Category[];
  editing?: Channel | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [type, setType] = useState<Channel["type"]>(editing?.type ?? "text");
  const [topic, setTopic] = useState(editing?.topic ?? "");
  const [catId, setCatId] = useState<string>(editing?.categoryId ?? categoryId ?? "");
  const [nsfw, setNsfw] = useState(editing?.nsfw ?? false);
  const [slowmode, setSlowmode] = useState(String(editing?.slowmodeSeconds ?? 0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (editing) {
        await api(`/api/channels?id=${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            name: name.trim(),
            topic: topic.trim(),
            categoryId: catId || null,
            nsfw,
            slowmodeSeconds: Number(slowmode) || 0,
          }),
        });
      } else {
        await api("/api/channels", {
          method: "POST",
          body: JSON.stringify({
            serverId,
            categoryId: catId || null,
            type,
            name: name.trim(),
            topic: topic.trim(),
            nsfw,
            slowmodeSeconds: Number(slowmode) || 0,
          }),
        });
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save channel.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title={editing ? "Edit Channel" : "Create Channel"} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        {!editing ? (
          <div>
            <span className={labelCls}>Channel Type</span>
            <div className="flex flex-col gap-1.5">
              {(
                [
                  ["text", "#", "Text", "Send messages, images, GIFs, emoji, opinions, and puns"],
                  ["voice", "🔊", "Voice", "Hang out together with voice, video, and screen share"],
                  ["announcement", "📢", "Announcement", "Showcase and publish updates for your members"],
                  ["forum", "💬", "Forum", "A place for discussion with posts and threads"],
                ] as const
              ).map(([value, icon, label, hint]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setType(value)}
                  className={`flex items-center gap-3 rounded-md px-3 py-2 text-left ${type === value ? "bg-[#404249]" : "bg-[#2b2d31] hover:bg-[#35373c]"}`}
                  aria-pressed={type === value}
                >
                  <span className="text-lg text-[#b5bac1]">{icon}</span>
                  <span>
                    <span className="block text-sm font-medium text-white">{label}</span>
                    <span className="block text-xs text-[#949ba4]">{hint}</span>
                  </span>
                  <span className={`ml-auto h-4 w-4 rounded-full border-2 ${type === value ? "border-[#5865F2] bg-[#5865F2]" : "border-[#949ba4]"}`} />
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <div>
          <label className={labelCls} htmlFor="channel-name">Channel Name *</label>
          <input id="channel-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} placeholder={type === "voice" ? "e.g. Lounge" : "e.g. general"} autoFocus />
        </div>
        <div>
          <label className={labelCls} htmlFor="channel-topic">Topic</label>
          <input id="channel-topic" className={inputCls} value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={1024} placeholder="What is this channel about?" />
        </div>
        <div>
          <label className={labelCls} htmlFor="channel-cat">Category</label>
          <select id="channel-cat" className={inputCls} value={catId} onChange={(e) => setCatId(e.target.value)}>
            <option value="">No category</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[#dbdee1]">
            <input type="checkbox" checked={nsfw} onChange={(e) => setNsfw(e.target.checked)} className="h-4 w-4 accent-[#5865F2]" />
            Age-restricted (NSFW)
          </label>
          <div className="flex items-center gap-2">
            <label className="text-sm text-[#b5bac1]" htmlFor="channel-slow">Slowmode (sec)</label>
            <input id="channel-slow" type="number" min={0} max={21600} className="w-24 rounded bg-[#1e1f22] px-2 py-1.5 text-[#dbdee1] outline-none" value={slowmode} onChange={(e) => setSlowmode(e.target.value)} />
          </div>
        </div>
        {error ? <p role="alert" className="text-sm text-[#f23f43]">{error}</p> : null}
        <div className="flex items-center justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryBtn}>{busy ? "Saving…" : editing ? "Save Changes" : "Create Channel"}</button>
        </div>
      </form>
    </ModalShell>
  );
}

export function CreateCategoryModal({
  serverId,
  onClose,
  onSaved,
}: {
  serverId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/channels?kind=category", {
        method: "POST",
        body: JSON.stringify({ serverId, name: name.trim() }),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create category.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Create Category" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div>
          <label className={labelCls} htmlFor="category-name">Category Name *</label>
          <input id="category-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} placeholder="e.g. Community" autoFocus />
        </div>
        {error ? <p role="alert" className="text-sm text-[#f23f43]">{error}</p> : null}
        <div className="flex items-center justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryBtn}>{busy ? "Creating…" : "Create Category"}</button>
        </div>
      </form>
    </ModalShell>
  );
}

export function InviteModal({
  server,
  invites,
  onClose,
  onChanged,
}: {
  server: Server;
  invites: Invite[];
  onClose: () => void;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  async function createInvite() {
    setBusy(true);
    setError("");
    try {
      await api("/api/invites", {
        method: "POST",
        body: JSON.stringify({ serverId: server.id, maxUses: 0, expiresInDays: 7 }),
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create invite.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setError("");
    try {
      await api(`/api/invites?id=${id}`, { method: "DELETE" });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke invite.");
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      window.setTimeout(() => setCopied(""), 1600);
    } catch {
      setCopied("");
    }
  }

  return (
    <ModalShell title={`Invite friends to ${server.name}`} onClose={onClose}>
      <p className="text-sm text-[#b5bac1]">
        Share an invite code so others can join this server. Codes expire after 7 days by default.
      </p>
      <div className="mt-4 flex flex-col gap-2">
        {invites.length === 0 ? (
          <p className="rounded bg-[#1e1f22] px-3 py-3 text-sm text-[#949ba4]">No active invites yet.</p>
        ) : (
          invites.map((invite) => (
            <div key={invite.id} className="flex items-center gap-2 rounded bg-[#1e1f22] px-3 py-2">
              <code className="flex-1 truncate font-mono text-sm text-white">{invite.code}</code>
              <span className="text-xs text-[#949ba4]">
                {invite.uses} use{invite.uses === 1 ? "" : "s"}
                {invite.maxUses > 0 ? ` / ${invite.maxUses}` : ""}
              </span>
              <button type="button" className="rounded bg-[#5865F2] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#4752c4]" onClick={() => void copyCode(invite.code)}>
                {copied === invite.code ? "Copied!" : "Copy"}
              </button>
              <button type="button" className="rounded px-2 py-1 text-xs text-[#f23f43] hover:bg-[#35373c]" onClick={() => void revoke(invite.id)} aria-label={`Revoke invite ${invite.code}`}>
                ✕
              </button>
            </div>
          ))
        )}
      </div>
      {error ? <p role="alert" className="mt-3 text-sm text-[#f23f43]">{error}</p> : null}
      <div className="mt-5 flex items-center justify-end gap-2">
        <button type="button" className={ghostBtn} onClick={onClose}>Close</button>
        <button type="button" disabled={busy} className={primaryBtn} onClick={() => void createInvite()}>
          {busy ? "Creating…" : "Create Invite"}
        </button>
      </div>
    </ModalShell>
  );
}

export function ServerSettingsModal({
  server,
  roles,
  members,
  currentUser,
  isOwner,
  onClose,
  onChanged,
}: {
  server: Server;
  roles: Role[];
  members: Member[];
  currentUser: PublicUser;
  isOwner: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [tab, setTab] = useState<"overview" | "roles" | "members">("overview");
  const [name, setName] = useState(server.name);
  const [description, setDescription] = useState(server.description);
  const [iconColor, setIconColor] = useState(server.iconColor);
  const [discoverable, setDiscoverable] = useState(server.discoverable);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleColor, setNewRoleColor] = useState("#EB459E");

  async function saveOverview() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/servers?id=${server.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: name.trim(), description: description.trim(), iconColor, discoverable }),
      });
      onChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save settings.");
    } finally {
      setBusy(false);
    }
  }

  async function createRole() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/servers/${server.id}/roles`, {
        method: "POST",
        body: JSON.stringify({ serverId: server.id, name: newRoleName.trim(), color: newRoleColor, permissions: [] }),
      });
      setNewRoleName("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create role.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteRole(roleId: string) {
    setError("");
    try {
      await api(`/api/servers/${server.id}/roles?roleId=${roleId}`, { method: "DELETE" });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete role.");
    }
  }

  async function toggleRolePermission(role: Role, permission: string) {
    const has = role.permissions.includes(permission);
    const next = has ? role.permissions.filter((p) => p !== permission) : [...role.permissions, permission];
    setError("");
    try {
      await api(`/api/servers/${server.id}/roles?roleId=${role.id}`, {
        method: "PATCH",
        body: JSON.stringify({ permissions: next }),
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update role.");
    }
  }

  async function toggleMemberRole(member: Member, roleId: string) {
    const has = member.roleIds.includes(roleId);
    const next = has ? member.roleIds.filter((r) => r !== roleId) : [...member.roleIds, roleId];
    setError("");
    try {
      await api(`/api/servers/${server.id}/members?memberId=${member.id}`, {
        method: "PATCH",
        body: JSON.stringify({ roleIds: next }),
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update member.");
    }
  }

  async function kickMember(memberId: string) {
    setError("");
    try {
      await api(`/api/servers/${server.id}/members?memberId=${memberId}`, { method: "DELETE" });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove member.");
    }
  }

  const ALL_PERMS = ["ADMINISTRATOR", "MANAGE_SERVER", "MANAGE_CHANNELS", "MANAGE_ROLES", "MANAGE_MESSAGES", "KICK_MEMBERS", "BAN_MEMBERS", "VIEW_CHANNEL", "SEND_MESSAGES", "CONNECT", "MENTION_EVERYONE"];

  return (
    <ModalShell title="Server Settings" onClose={onClose} wide>
      <div className="mb-4 flex gap-1 border-b border-[#3f4147]">
        {(
          [
            ["overview", "Overview"],
            ["roles", "Roles"],
            ["members", "Members"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`px-3 py-2 text-sm font-medium ${tab === value ? "border-b-2 border-[#5865F2] text-white" : "text-[#b5bac1] hover:text-white"}`}
            aria-pressed={tab === value}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "overview" ? (
        <div className="flex flex-col gap-4">
          <div>
            <label className={labelCls} htmlFor="settings-name">Server Name</label>
            <input id="settings-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </div>
          <div>
            <label className={labelCls} htmlFor="settings-desc">Description</label>
            <input id="settings-desc" className={inputCls} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} />
          </div>
          <div>
            <span className={labelCls}>Icon Color</span>
            <div className="flex flex-wrap gap-2">
              {["#5865F2", "#EB459E", "#57F287", "#FEE75C", "#ED4245", "#9B59B6", "#E67E22", "#1ABC9C"].map((c) => (
                <button key={c} type="button" className={`h-9 w-9 rounded-full ${iconColor === c ? "ring-2 ring-white ring-offset-2 ring-offset-[#313338]" : ""}`} style={{ backgroundColor: c }} onClick={() => setIconColor(c)} aria-label={`Icon color ${c}`} />
              ))}
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[#dbdee1]">
            <input type="checkbox" checked={discoverable} onChange={(e) => setDiscoverable(e.target.checked)} className="h-4 w-4 accent-[#5865F2]" />
            Discoverable in the public directory
          </label>
          <div className="flex items-center justify-end gap-2">
            <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
            <button type="button" disabled={busy} className={primaryBtn} onClick={() => void saveOverview()}>{busy ? "Saving…" : "Save Changes"}</button>
          </div>
        </div>
      ) : null}

      {tab === "roles" ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1">
              <label className={labelCls} htmlFor="new-role">New Role Name</label>
              <input id="new-role" className={inputCls} value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} maxLength={100} placeholder="e.g. Moderator" />
            </div>
            <input type="color" value={newRoleColor} onChange={(e) => setNewRoleColor(e.target.value)} className="h-10 w-12 cursor-pointer rounded bg-[#1e1f22] p-1" aria-label="Role color" />
            <button type="button" disabled={busy || !newRoleName.trim()} className={primaryBtn} onClick={() => void createRole()}>Create Role</button>
          </div>
          <div className="flex flex-col gap-3">
            {roles.sort((a, b) => b.position - a.position).map((role) => (
              <div key={role.id} className="rounded-lg bg-[#1e1f22] p-3">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: role.color }} />
                  <span className="font-semibold text-white">{role.name}</span>
                  <span className="text-xs text-[#949ba4]">{role.permissions.length} permissions</span>
                  {role.name !== "@everyone" ? (
                    <button type="button" className="ml-auto rounded px-2 py-1 text-xs text-[#f23f43] hover:bg-[#35373c]" onClick={() => void deleteRole(role.id)}>Delete</button>
                  ) : null}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {ALL_PERMS.map((perm) => {
                    const on = role.permissions.includes(perm);
                    return (
                      <button
                        key={perm}
                        type="button"
                        onClick={() => void toggleRolePermission(role, perm)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${on ? "bg-[#5865F2] text-white" : "bg-[#2b2d31] text-[#949ba4] hover:text-white"}`}
                        aria-pressed={on}
                      >
                        {perm}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tab === "members" ? (
        <div className="flex flex-col gap-2">
          {members.map((member) => {
            const user = member.user;
            if (!user) return null;
            const display = member.nickname || user.displayName || user.username;
            return (
              <div key={member.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-[#1e1f22] px-3 py-2">
                <Avatar name={display} color={user.avatarColor} size={36} status={user.status} showStatus />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-white">{display}</p>
                  <p className="truncate text-xs text-[#949ba4]">{user.username}#{user.discriminator}</p>
                </div>
                <div className="flex flex-wrap gap-1">
                  {roles.filter((r) => r.name !== "@everyone").map((role) => {
                    const on = member.roleIds.includes(role.id);
                    return (
                      <button
                        key={role.id}
                        type="button"
                        onClick={() => void toggleMemberRole(member, role.id)}
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${on ? "text-white" : "bg-[#2b2d31] text-[#949ba4] hover:text-white"}`}
                        style={on ? { backgroundColor: role.color } : undefined}
                        aria-pressed={on}
                      >
                        {role.name}
                      </button>
                    );
                  })}
                </div>
                {isOwner && member.userId !== currentUser.id ? (
                  <button type="button" className="rounded px-2 py-1 text-xs text-[#f23f43] hover:bg-[#35373c]" onClick={() => void kickMember(member.id)}>Kick</button>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {error ? <p role="alert" className="mt-3 text-sm text-[#f23f43]">{error}</p> : null}
    </ModalShell>
  );
}

export function MemberProfileModal({
  member,
  roles,
  serverName,
  isOwner,
  currentUserId,
  onClose,
  onDM,
  onChanged,
}: {
  member: Member;
  roles: Role[];
  serverName: string;
  isOwner: boolean;
  currentUserId: string;
  onClose: () => void;
  onDM: (userId: string) => void;
  onChanged: () => void;
}) {
  const user = member.user;
  const [nickname, setNickname] = useState(member.nickname);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (!user) return null;
  const display = member.nickname || user.displayName || user.username;
  const memberRoles = roles.filter((r) => member.roleIds.includes(r.id)).sort((a, b) => b.position - a.position);
  const isSelf = member.userId === currentUserId;

  async function saveNickname() {
    setBusy(true);
    setError("");
    try {
      await api(`/api/servers/${member.serverId}/members?memberId=${member.id}`, {
        method: "PATCH",
        body: JSON.stringify({ nickname: nickname.trim() }),
      });
      onChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save nickname.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Member Profile" onClose={onClose}>
      <div className="overflow-hidden rounded-lg bg-[#1e1f22]">
        <div className="h-16" style={{ backgroundColor: user.avatarColor }} />
        <div className="px-4 pb-4">
          <div className="-mt-10 mb-2">
            <Avatar name={display} color={user.avatarColor} size={72} status={user.status} showStatus />
          </div>
          <p className="text-xl font-bold text-white">{display}</p>
          <p className="text-sm text-[#b5bac1]">{user.username}#{user.discriminator}</p>
          {user.customStatus ? <p className="mt-1 text-sm text-[#dbdee1]">{user.customStatus}</p> : null}
          {user.bio ? (
            <div className="mt-3">
              <p className="text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase">About Me</p>
              <p className="mt-1 text-sm whitespace-pre-wrap text-[#dbdee1]">{user.bio}</p>
            </div>
          ) : null}
          <div className="mt-3">
            <p className="text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase">Member Since</p>
            <p className="mt-1 text-sm text-[#dbdee1]">
              {member.joinedAt ? new Date(member.joinedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "—"}
            </p>
            <p className="mt-0.5 text-xs text-[#949ba4]">in {serverName}</p>
          </div>
          {memberRoles.length > 0 ? (
            <div className="mt-3">
              <p className="text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase">Roles</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {memberRoles.map((role) => (
                  <span key={role.id} className="flex items-center gap-1.5 rounded bg-[#2b2d31] px-2 py-1 text-xs font-medium text-white">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: role.color }} />
                    {role.name}
                  </span>
                ))}
              </div>
            </div>
          ) : null}
          {isSelf || isOwner ? (
            <div className="mt-4">
              <label className={labelCls} htmlFor="member-nick">Nickname</label>
              <div className="flex gap-2">
                <input id="member-nick" className={inputCls} value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={32} placeholder={user.displayName} />
                <button type="button" disabled={busy} className={primaryBtn} onClick={() => void saveNickname()}>Save</button>
              </div>
            </div>
          ) : null}
          {error ? <p role="alert" className="mt-2 text-sm text-[#f23f43]">{error}</p> : null}
          {!isSelf ? (
            <button
              type="button"
              className="mt-4 w-full rounded bg-[#5865F2] py-2 text-sm font-medium text-white hover:bg-[#4752c4]"
              onClick={() => onDM(member.userId)}
            >
              Message @{display}
            </button>
          ) : null}
        </div>
      </div>
    </ModalShell>
  );
}

export function CreateThreadModal({
  parent,
  initialName,
  onClose,
  onCreated,
}: {
  parent: Channel;
  initialName?: string;
  onClose: () => void;
  onCreated: (thread: Channel) => void;
}) {
  const [name, setName] = useState(initialName ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ thread: Channel }>("/api/threads", {
        method: "POST",
        body: JSON.stringify({ channelId: parent.id, name: name.trim() }),
      });
      onCreated(result.thread);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create thread.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ModalShell title="Create Thread" onClose={onClose}>
      <p className="text-sm text-[#b5bac1]">
        Start a focused side-conversation in{" "}
        <span className="font-semibold text-white">#{parent.name}</span>. Anyone who can view
        this channel can post in the thread.
      </p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-4">
        <div>
          <label className={labelCls} htmlFor="thread-name">Thread Name *</label>
          <input
            id="thread-name"
            className={inputCls}
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={100}
            placeholder="e.g. Deploy checklist"
            autoFocus
          />
        </div>
        {error ? <p role="alert" className="text-sm text-[#f23f43]">{error}</p> : null}
        <div className="flex items-center justify-end gap-2">
          <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
          <button type="submit" disabled={busy || !name.trim()} className={primaryBtn}>
            {busy ? "Creating…" : "Create Thread"}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

export function ConfirmModal({
  title,
  body,
  confirmLabel,
  danger = false,
  onClose,
  onConfirm,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <ModalShell title={title} onClose={onClose}>
      <p className="text-sm text-[#dbdee1]">{body}</p>
      <div className="mt-5 flex items-center justify-end gap-2">
        <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
        <button
          type="button"
          disabled={busy}
          className={`rounded px-4 py-2 text-sm font-medium text-white disabled:opacity-60 ${danger ? "bg-[#d83a3e] hover:bg-[#a12829]" : "bg-[#5865F2] hover:bg-[#4752c4]"}`}
          onClick={() => {
            setBusy(true);
            onConfirm();
          }}
        >
          {busy ? "Working…" : confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}
