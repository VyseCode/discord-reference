"use client";

import { useCallback, useEffect, useState } from "react";
import { api, initials } from "./api";
import type { Server } from "./types";

export function DiscoverView({
  onJoined,
}: {
  onJoined: (server: Server) => void;
}) {
  const [servers, setServers] = useState<Server[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const load = useCallback(async (term: string) => {
    setLoading(true);
    try {
      const result = await api<{ servers: Server[] }>(
        `/api/discover${term ? `?q=${encodeURIComponent(term)}` : ""}`,
      );
      setServers(result.servers);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load servers.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(""), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(query.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [query, load]);

  async function join(server: Server) {
    setJoiningId(server.id);
    setError("");
    try {
      const invite = await api<{ invite: { code: string } }>("/api/invites", {
        method: "POST",
        body: JSON.stringify({ serverId: server.id, maxUses: 0, expiresInDays: 7 }),
      });
      const joined = await api<{ server: Server }>("/api/invites?action=join", {
        method: "POST",
        body: JSON.stringify({ code: invite.invite.code }),
      });
      onJoined(joined.server);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not join server.");
    } finally {
      setJoiningId(null);
    }
  }

  return (
    <div className="discord-scroll min-w-0 flex-1 overflow-y-auto bg-[#313338] px-6 py-6">
      <div className="mx-auto max-w-4xl">
        <h1 className="text-2xl font-bold text-white">Find your community on Discord</h1>
        <p className="mt-1 text-sm text-[#b5bac1]">
          From gaming, to music, study groups, and art — there&rsquo;s a place for you.
        </p>
        <div className="mt-4 flex items-center gap-2 rounded-lg bg-[#1e1f22] px-3 py-1.5">
          <span aria-hidden="true">🔍</span>
          <input
            className="min-w-0 flex-1 bg-transparent py-1.5 text-[#dbdee1] outline-none placeholder:text-[#6d6f78]"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Explore public servers"
            aria-label="Search public servers"
          />
        </div>
        {error ? (
          <p role="alert" className="mt-3 text-sm text-[#f23f43]">{error}</p>
        ) : null}
        {loading ? (
          <p className="mt-6 text-sm text-[#949ba4]">Loading servers…</p>
        ) : servers.length === 0 ? (
          <p className="mt-6 text-sm text-[#949ba4]">
            No public servers found. Try a different search, or create your own server with the + button.
          </p>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {servers.map((server) => (
              <article key={server.id} className="overflow-hidden rounded-xl bg-[#2b2d31]">
                <div className="h-20" style={{ backgroundColor: server.iconColor }} />
                <div className="p-4">
                  <div className="-mt-10 mb-2 flex h-14 w-14 items-center justify-center rounded-2xl border-4 border-[#2b2d31] text-lg font-bold text-white" style={{ backgroundColor: server.iconColor }}>
                    {initials(server.name)}
                  </div>
                  <h2 className="truncate font-bold text-white">{server.name}</h2>
                  <p className="mt-1 line-clamp-2 min-h-10 text-sm text-[#b5bac1]">
                    {server.description || "A public community server."}
                  </p>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-xs text-[#949ba4]">
                      <span className="mr-1 inline-block h-2 w-2 rounded-full bg-[#23a55a]" />
                      {server.memberCount} Members
                    </span>
                    <button
                      type="button"
                      disabled={joiningId === server.id}
                      className="rounded bg-[#248046] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#1a6334] disabled:opacity-60"
                      onClick={() => void join(server)}
                    >
                      {joiningId === server.id ? "Joining…" : "Join"}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
