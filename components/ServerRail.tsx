"use client";

import type { Guild } from "../lib/types";
import Link from "next/link";
import { guildPath, homePath, utilityPath } from "../lib/navigation";
import styles from "./ServerRail.module.css";

type Props = {
  guilds: Guild[];
  activeGuildId: string | null;
  onSelect: (id: string | null) => void;
  onAdd: () => void;
  onDiscover: () => void;
  unreadCounts?: Record<string, number>;
};

export function HomeMark() {
  return (
    <svg viewBox="0 0 24 24" width="27" height="27" aria-hidden="true" fill="currentColor">
      <path d="M19.7 4.9a18 18 0 0 0-4.5-1.4l-.6 1.2a16.5 16.5 0 0 0-5.2 0l-.6-1.2a18 18 0 0 0-4.5 1.4C1.4 9.1.6 13.2 1 17.2a18 18 0 0 0 5.5 2.8l1.1-1.8a11.6 11.6 0 0 1-1.7-.8l.4-.3a13.6 13.6 0 0 0 11.4 0l.4.3a11.6 11.6 0 0 1-1.7.8l1.1 1.8a18 18 0 0 0 5.5-2.8c.5-4.7-.8-8.8-3.3-12.3ZM8.5 14.8c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm7 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"/>
    </svg>
  );
}

function Compass() {
  return <svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm3.9 5.9-2 5.9-5.8 2.3 2-5.9 5.8-2.3ZM12 11.2a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6Z" fillRule="evenodd"/></svg>;
}

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words.slice(0, 3).map(w => w[0]).join("") : (words[0] || "?").slice(0, 3)).toUpperCase();
}

export default function ServerRail({ guilds, activeGuildId, onSelect, onAdd, onDiscover, unreadCounts }: Props) {
  return (
    <nav className={styles.rail} aria-label="Servers">
      <div className={styles.scroll}>
        <div className={styles.item}>
          <span className={`${styles.marker} ${activeGuildId === null ? styles.activeMarker : ""}`} />
          <Link href={homePath()} prefetch={false} className={`${styles.icon} ${styles.home} ${activeGuildId === null ? styles.selected : ""}`} onNavigate={event => { event.preventDefault(); onSelect(null); }} aria-label="Direct Messages" aria-current={activeGuildId === null ? "page" : undefined} title="Direct Messages"><HomeMark /></Link>
        </div>
        <div className={styles.divider} />
        {guilds.map(guild => (
          <div className={styles.item} key={guild._id}>
            <span className={`${styles.marker} ${activeGuildId === guild._id ? styles.activeMarker : unreadCounts?.[guild._id] ? styles.unreadMarker : ""}`} />
            <Link href={guildPath(guild._id)} prefetch={false} className={`${styles.icon} ${activeGuildId === guild._id ? styles.selected : ""}`} onNavigate={event => { event.preventDefault(); onSelect(guild._id); }} aria-label={guild.name} aria-current={activeGuildId === guild._id ? "page" : undefined} title={guild.name}>
              {guild.icon ? <img src={guild.icon} alt="" /> : <span>{initials(guild.name)}</span>}
            </Link>
            {!!unreadCounts?.[guild._id] && <span className={styles.badge} aria-label={`${unreadCounts[guild._id]} unread messages`}>{unreadCounts[guild._id] > 99 ? "99+" : unreadCounts[guild._id]}</span>}
          </div>
        ))}
        {guilds.length > 0 && <div className={styles.divider} />}
        <div className={styles.item}><button type="button" className={`${styles.icon} ${styles.action}`} onClick={onAdd} aria-label="Add a Server" title="Add a Server"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></button></div>
        <div className={styles.item}><Link href={utilityPath("discover")} prefetch={false} className={`${styles.icon} ${styles.action}`} onNavigate={event => { event.preventDefault(); onDiscover(); }} aria-label="Discover Servers" title="Discover Servers"><Compass /></Link></div>
      </div>
    </nav>
  );
}
