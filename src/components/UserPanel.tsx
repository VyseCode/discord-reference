"use client";

import { useState } from "react";
import { api, statusColor } from "./api";
import { Avatar } from "./Avatar";
import type { PublicUser } from "./types";

const STATUS_OPTIONS: Array<{ value: PublicUser["status"]; label: string; dot: string }> = [
  { value: "online", label: "Online", dot: "#23a55a" },
  { value: "idle", label: "Idle", dot: "#f0b232" },
  { value: "dnd", label: "Do Not Disturb", dot: "#f23f43" },
  { value: "invisible", label: "Invisible", dot: "#80848e" },
];

export function UserPanel({
  user,
  onUserUpdated,
  onLogout,
}: {
  user: PublicUser;
  onUserUpdated: (user: PublicUser) => void;
  onLogout: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio ?? "");
  const [customStatus, setCustomStatus] = useState(user.customStatus ?? "");
  const [avatarColor, setAvatarColor] = useState(user.avatarColor);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function setStatus(status: PublicUser["status"]) {
    setMenuOpen(false);
    try {
      const result = await api<{ user: PublicUser }>("/api/presence", {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      if (result.user) onUserUpdated(result.user);
    } catch {
      // Presence is best-effort; keep the UI responsive.
    }
  }

  async function saveProfile() {
    setBusy(true);
    setError("");
    try {
      const result = await api<{ user: PublicUser }>("/api/users", {
        method: "PATCH",
        body: JSON.stringify({
          displayName: displayName.trim(),
          bio: bio.trim(),
          customStatus: customStatus.trim(),
          avatarColor,
        }),
      });
      onUserUpdated(result.user);
      setSettingsOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="relative flex h-[52px] shrink-0 items-center gap-1 bg-[#232428] px-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left hover:bg-[#35373c]"
          onClick={() => setMenuOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title="Set status"
        >
          <Avatar
            name={user.displayName || user.username}
            color={user.avatarColor}
            size={32}
            status={user.status}
            showStatus
          />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-white">
              {user.displayName || user.username}
            </span>
            <span className="block truncate text-[11px] text-[#b5bac1]">
              {user.customStatus || user.username}
            </span>
          </span>
        </button>
        <button
          type="button"
          className="rounded p-1.5 text-[#b5bac1] hover:bg-[#35373c] hover:text-white"
          onClick={() => {
            setDisplayName(user.displayName);
            setBio(user.bio ?? "");
            setCustomStatus(user.customStatus ?? "");
            setAvatarColor(user.avatarColor);
            setSettingsOpen(true);
          }}
          aria-label="User settings"
          title="User Settings"
        >
          ⚙
        </button>
        <button
          type="button"
          className="rounded p-1.5 text-[#b5bac1] hover:bg-[#35373c] hover:text-white"
          onClick={onLogout}
          aria-label="Log out"
          title="Log Out"
        >
          ⏻
        </button>

        {menuOpen ? (
          <div
            role="menu"
            className="discord-pop absolute bottom-[60px] left-2 z-40 w-60 rounded-md bg-[#111214] p-1.5 shadow-xl"
          >
            <div className="flex items-center gap-3 px-2 py-2">
              <Avatar name={user.displayName || user.username} color={user.avatarColor} size={40} />
              <div className="min-w-0">
                <p className="truncate font-semibold text-white">
                  {user.displayName || user.username}
                </p>
                <p className="truncate text-xs text-[#b5bac1]">
                  {user.username}#{user.discriminator}
                </p>
              </div>
            </div>
            <div className="my-1 h-px bg-[#2e3035]" />
            {STATUS_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                role="menuitemradio"
                aria-checked={user.status === option.value}
                className="flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left text-sm text-[#dbdee1] hover:bg-[#5865F2] hover:text-white"
                onClick={() => void setStatus(option.value)}
              >
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: option.dot }}
                />
                {option.label}
                {user.status === option.value ? (
                  <span className="ml-auto text-xs">✓</span>
                ) : null}
              </button>
            ))}
            <div className="my-1 h-px bg-[#2e3035]" />
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2.5 rounded px-2 py-1.5 text-left text-sm text-[#dbdee1] hover:bg-[#5865F2] hover:text-white"
              onClick={() => {
                setMenuOpen(false);
                setSettingsOpen(true);
              }}
            >
              Edit Profile
            </button>
          </div>
        ) : null}
      </div>

      {settingsOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="discord-pop w-full max-w-md rounded-lg bg-[#313338] p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <h2 className="text-lg font-bold text-white">My Account</h2>
              <button
                type="button"
                className="rounded px-2 text-[#b5bac1] hover:text-white"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
              >
                ✕
              </button>
            </div>
            <div className="mt-4 flex items-center gap-3 rounded-lg bg-[#1e1f22] p-3">
              <Avatar name={displayName || user.username} color={avatarColor} size={56} status={user.status} showStatus />
              <div>
                <p className="font-semibold text-white">{displayName || user.username}</p>
                <p className="text-xs text-[#b5bac1]">
                  {user.username}#{user.discriminator} • {user.status}
                </p>
              </div>
              <span
                className="ml-auto h-3 w-3 rounded-full"
                style={{ backgroundColor: statusColor(user.status) }}
              />
            </div>
            <div className="mt-4 flex flex-col gap-3">
              <div>
                <label className="mb-1 block text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase" htmlFor="profile-display">
                  Display Name
                </label>
                <input
                  id="profile-display"
                  className="w-full rounded bg-[#1e1f22] px-3 py-2 text-[#dbdee1] outline-none focus:ring-2 focus:ring-[#00a8fc]/60"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={32}
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase" htmlFor="profile-status">
                  Custom Status
                </label>
                <input
                  id="profile-status"
                  className="w-full rounded bg-[#1e1f22] px-3 py-2 text-[#dbdee1] outline-none focus:ring-2 focus:ring-[#00a8fc]/60"
                  value={customStatus}
                  onChange={(e) => setCustomStatus(e.target.value)}
                  maxLength={128}
                  placeholder="What are you up to?"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase" htmlFor="profile-bio">
                  About Me
                </label>
                <textarea
                  id="profile-bio"
                  className="w-full rounded bg-[#1e1f22] px-3 py-2 text-[#dbdee1] outline-none focus:ring-2 focus:ring-[#00a8fc]/60"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={190}
                  rows={3}
                />
                <p className="mt-0.5 text-right text-[11px] text-[#949ba4]">{bio.length}/190</p>
              </div>
              <div>
                <span className="mb-1 block text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase">
                  Avatar Color
                </span>
                <div className="flex flex-wrap gap-2">
                  {["#5865F2", "#EB459E", "#57F287", "#FEE75C", "#ED4245", "#9B59B6", "#E67E22", "#1ABC9C", "#3498DB", "#E91E63"].map(
                    (color) => (
                      <button
                        key={color}
                        type="button"
                        className={`h-8 w-8 rounded-full ${avatarColor === color ? "ring-2 ring-white ring-offset-2 ring-offset-[#313338]" : ""}`}
                        style={{ backgroundColor: color }}
                        onClick={() => setAvatarColor(color)}
                        aria-label={`Avatar color ${color}`}
                      />
                    ),
                  )}
                </div>
              </div>
            </div>
            {error ? (
              <p role="alert" className="mt-3 text-sm text-[#f23f43]">
                {error}
              </p>
            ) : null}
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                className="rounded px-4 py-2 text-sm text-[#dbdee1] hover:underline"
                onClick={() => setSettingsOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                className="rounded bg-[#248046] px-4 py-2 text-sm font-medium text-white hover:bg-[#1a6334] disabled:opacity-60"
                onClick={() => void saveProfile()}
              >
                {busy ? "Saving…" : "Save Changes"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
