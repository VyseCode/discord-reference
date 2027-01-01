"use client";

import { useEffect, useMemo, useState } from "react";
import type { Guild, Role, User } from "../lib/types";
import { api } from "../lib/api";
import Avatar from "./Avatar";
import styles from "./MemberList.module.css";

type Member = User & { roles?: Role[] };
type Page = { members: Member[]; nextCursor: string | null };
type Props = { guild: Guild; onSelect: (user: User) => void };

export default function MemberList({ guild, onSelect }: Props) {
  const [members, setMembers] = useState<Member[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setMembers([]);
    setCursor(null);
    setLoading(true);
    setError("");
    api<Page>(`/guilds/${guild._id}/members`).then(page => {
      if (!active) return;
      setMembers(page.members);
      setCursor(page.nextCursor);
    }).catch(() => {
      if (active) setError("Could not load members.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [guild._id, retry]);

  async function loadMore() {
    if (!cursor || loading) return;
    setLoading(true);
    setError("");
    try {
      const page = await api<Page>(`/guilds/${guild._id}/members?after=${encodeURIComponent(cursor)}`);
      setMembers(current => [...current, ...page.members]);
      setCursor(page.nextCursor);
    } catch {
      setError("Could not load more members.");
    } finally {
      setLoading(false);
    }
  }

  const groups = useMemo(() => {
    const sections = new Map<string, { name: string; position: number; users: Member[] }>();
    for (const member of members) {
      const offline = !member.status || member.status === "offline";
      const role = [...(member.roles || [])].sort((a, b) => (b.position || 0) - (a.position || 0))[0];
      const key = offline ? "offline" : role ? role._id : "online";
      const name = offline ? "Offline" : role ? role.name : "Online";
      const position = offline ? -2 : role ? (role.position || 0) : -1;
      if (!sections.has(key)) sections.set(key, { name, position, users: [] });
      sections.get(key)!.users.push(member);
    }
    return [...sections.values()].sort((a, b) => b.position - a.position)
      .map(section => ({ ...section, users: section.users.sort((a, b) => (a.displayName || a.username).localeCompare(b.displayName || b.username)) }));
  }, [members]);

  return <aside className={styles.panel} aria-label="Server members">
    {groups.map((group, index) => <section className={styles.group} key={`${group.name}-${index}`}>
      <h3>{group.name} — {group.users.length}</h3>
      {group.users.map(member => <button type="button" key={member._id} className={`${styles.member} ${member.status === "offline" ? styles.offline : ""}`} onClick={() => onSelect(member)}>
        <Avatar user={member} size={32} status />
        <span className={styles.name} style={{ color: member.roles?.[0]?.color || undefined }}>{member.displayName || member.username}</span>
      </button>)}
    </section>)}
    {loading && <p className={styles.note}>Loading members…</p>}
    {error && <div className={styles.note}>{error} <button type="button" onClick={() => cursor ? void loadMore() : setRetry(value => value + 1)}>Retry</button></div>}
    {cursor && !loading && <button type="button" className={styles.more} onClick={() => void loadMore()}>Load more members</button>}
  </aside>;
}
