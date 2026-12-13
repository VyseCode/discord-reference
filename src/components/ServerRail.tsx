"use client";

import { initials } from "./api";
import type { Server } from "./types";

export function ServerRail({
  servers,
  activeServerId,
  view,
  onSelectServer,
  onHome,
  onDiscover,
  onCreate,
  onJoin,
}: {
  servers: Server[];
  activeServerId: string | null;
  view: "home" | "server" | "discover";
  onSelectServer: (id: string) => void;
  onHome: () => void;
  onDiscover: () => void;
  onCreate: () => void;
  onJoin: () => void;
}) {
  const railBtn =
    "group relative flex h-12 w-12 items-center justify-center transition-all duration-150";
  return (
    <nav
      aria-label="Servers"
      className="discord-scroll flex w-[72px] shrink-0 flex-col items-center gap-2 overflow-y-auto bg-[#1e1f22] py-3"
    >
      <div className={railBtn}>
        {view === "home" ? (
          <span className="absolute left-[-12px] h-10 w-1 rounded-r-full bg-white" />
        ) : null}
        <button
          type="button"
          onClick={onHome}
          aria-label="Direct Messages"
          title="Direct Messages"
          className={`flex h-12 w-12 items-center justify-center text-xl transition-all ${
            view === "home"
              ? "rounded-2xl bg-[#5865F2] text-white"
              : "rounded-full bg-[#313338] text-[#dbdee1] hover:rounded-2xl hover:bg-[#5865F2] hover:text-white"
          }`}
        >
          💬
        </button>
      </div>

      <div className="h-0.5 w-8 rounded-full bg-[#35363c]" aria-hidden="true" />

      {servers.map((server) => {
        const active = view === "server" && activeServerId === server.id;
        return (
          <div key={server.id} className={railBtn}>
            {active ? (
              <span className="absolute left-[-12px] h-10 w-1 rounded-r-full bg-white" />
            ) : (
              <span className="absolute left-[-12px] h-2 w-1 rounded-r-full bg-white opacity-0 transition-all group-hover:h-5 group-hover:opacity-100" />
            )}
            <button
              type="button"
              onClick={() => onSelectServer(server.id)}
              aria-label={server.name}
              title={server.name}
              className={`flex h-12 w-12 items-center justify-center text-base font-medium text-white transition-all ${
                active ? "rounded-2xl" : "rounded-full hover:rounded-2xl"
              }`}
              style={{ backgroundColor: server.iconColor || "#5865F2" }}
            >
              {initials(server.name)}
            </button>
          </div>
        );
      })}

      <div className={railBtn}>
        <button
          type="button"
          onClick={onCreate}
          aria-label="Add a Server"
          title="Add a Server"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-[#313338] text-2xl text-[#23a55a] transition-all hover:rounded-2xl hover:bg-[#23a55a] hover:text-white"
        >
          +
        </button>
      </div>
      <div className={railBtn}>
        <button
          type="button"
          onClick={onJoin}
          aria-label="Join a Server"
          title="Join a Server"
          className="flex h-12 w-12 items-center justify-center rounded-full bg-[#313338] text-xl text-[#23a55a] transition-all hover:rounded-2xl hover:bg-[#23a55a] hover:text-white"
        >
          🧭
        </button>
      </div>
      <div className={railBtn}>
        <button
          type="button"
          onClick={onDiscover}
          aria-label="Discover"
          title="Discover public servers"
          className={`flex h-12 w-12 items-center justify-center rounded-full text-xl transition-all ${
            view === "discover"
              ? "rounded-2xl bg-[#23a55a] text-white"
              : "bg-[#313338] text-[#23a55a] hover:rounded-2xl hover:bg-[#23a55a] hover:text-white"
          }`}
        >
          🌐
        </button>
      </div>
    </nav>
  );
}
