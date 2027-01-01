'use client';

import { useEffect, useRef, useState } from 'react';
import { Shield, X } from 'lucide-react';
import { api } from '../lib/api';
import type { Guild, User } from '../lib/types';
import { Avatar } from './Avatar';
import styles from './ModerationPanel.module.css';

type Ban = { _id: string; userId: string; banReason?: string; updatedAt?: string };
type Entry = { _id: string; actorId: string; targetId: string; action: string; reason?: string; createdAt: string; until?: string };
type Tab = 'members' | 'bans' | 'audit';
type Action = 'timeout' | 'remove-timeout' | 'ban' | 'unban';

export default function ModerationPanel({ guild, onClose, onRefresh }: {
  guild: Guild; onClose: () => void; onRefresh: () => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>('members');
  const [members, setMembers] = useState<User[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [bans, setBans] = useState<Ban[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState('');
  const [action, setAction] = useState<Action>('timeout');
  const [duration, setDuration] = useState('600');
  const [reason, setReason] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const base = '/guilds/' + guild._id;

  useEffect(() => {
    const prior = document.activeElement as HTMLElement | null;
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') closeRef.current();
      if (event.key !== 'Tab') return;
      const items = Array.from(panel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)') || []);
      if (!items.length) return;
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    }
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); prior?.focus(); };
  }, []);

  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    const task = tab === 'members'
      ? api<{ members: User[]; nextCursor: string | null }>(base + '/members?limit=100').then(data => { if (live) { setMembers(data.members); setCursor(data.nextCursor); } })
      : tab === 'bans'
      ? api<{ bans: Ban[] }>(base + '/moderation/bans').then(data => { if (live) setBans(data.bans); })
      : api<{ entries: Entry[] }>(base + '/moderation/audit?limit=50').then(data => { if (live) setEntries(data.entries); });
    task.catch(err => { if (live) setError(err.message || 'Could not load moderation data'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [base, tab, revision]);

  function switchTab(next: Tab) {
    setTab(next); setError(''); setNotice(''); setConfirm(false);
  }

  async function more() {
    setBusy(true); setError('');
    try {
      if (tab === 'members' && cursor) {
        const data = await api<{ members: User[]; nextCursor: string | null }>(base + '/members?limit=100&after=' + encodeURIComponent(cursor));
        setMembers(old => [...old, ...data.members]); setCursor(data.nextCursor);
      } else if (tab === 'audit' && entries.length) {
        const data = await api<{ entries: Entry[] }>(base + '/moderation/audit?limit=50&before=' + entries[entries.length - 1]._id);
        setEntries(old => [...old, ...data.entries]);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not load more'); }
    finally { setBusy(false); }
  }

  function selectTarget(id: string, next: Action = 'timeout') {
    setTarget(id); setAction(next); setConfirm(false); setError(''); setNotice('');
  }

  async function apply() {
    if (!/^[a-f\d]{24}$/i.test(target.trim())) { setError('Enter a valid user ID.'); return; }
    if (!confirm) { setConfirm(true); setError(''); return; }
    setBusy(true); setError(''); setNotice('');
    const id = target.trim();
    try {
      if (action === 'ban') await api(base + '/moderation/bans/' + id, { method: 'PUT', body: JSON.stringify({ reason }) });
      else if (action === 'unban') await api(base + '/moderation/bans/' + id, { method: 'DELETE' });
      else if (action === 'timeout') await api(base + '/members/' + id + '/timeout', { method: 'POST', body: JSON.stringify({ durationSeconds: Number(duration), reason }) });
      else await api(base + '/members/' + id + '/timeout', { method: 'DELETE' });
      setNotice('Moderation action saved.'); setConfirm(false); setTarget(''); setReason('');
      setRevision(n => n + 1);
      await onRefresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not save moderation action'); }
    finally { setBusy(false); }
  }

  const shown = members.filter(member => [member.username, member.displayName, member._id].some(v => v?.toLowerCase().includes(query.toLowerCase())));
  return <div className={styles.backdrop} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.panel} role="dialog" aria-modal="true" aria-label="Server moderation" ref={panel}>
      <header className={styles.header}>
        <div><span className={styles.eyebrow}><Shield size={15} /> {guild.name}</span><h2>Moderation</h2></div>
        <button className={styles.close} onClick={onClose} aria-label="Close moderation"><X size={22} /></button>
      </header>
      <nav className={styles.tabs} aria-label="Moderation sections">
        {(['members', 'bans', 'audit'] as Tab[]).map(item => <button key={item} aria-current={tab === item ? 'page' : undefined} className={tab === item ? styles.active : ''} onClick={() => switchTab(item)}>{item === 'audit' ? 'Audit log' : item[0].toUpperCase() + item.slice(1)}</button>)}
      </nav>
      <section className={styles.body}>
        {error && <div role="alert" className={styles.error}>{error}</div>}
        {notice && <div role="status" className={styles.notice}>{notice}</div>}
        {loading && <p className={styles.muted}>Loading…</p>}
        {tab === 'members' && <>
          <label className={styles.field}>Find a loaded member<input value={query} onChange={e => setQuery(e.target.value)} placeholder="Name or user ID" /></label>
          <div className={styles.list}>
            {shown.map(member => <button className={styles.row} key={member._id} onClick={() => selectTarget(member._id)}>
              <Avatar user={member} size={32} /><span><strong>{member.displayName || member.username}</strong><small>{member.username}</small></span>
            </button>)}
            {!loading && !shown.length && <p className={styles.muted}>No matching loaded members.</p>}
          </div>
          {cursor && <button className={styles.secondary} disabled={busy} onClick={more}>Load more members</button>}
        </>}
        {tab === 'bans' && <>
          {!loading && !bans.length && <p className={styles.muted}>No bans found.</p>}
          <div className={styles.list}>{bans.map(ban => <div className={styles.row} key={ban._id}>
            <span><strong>{ban.userId}</strong><small>{ban.banReason || 'No reason provided'}</small></span>
            <button className={styles.secondary} onClick={() => selectTarget(ban.userId, 'unban')}>Unban</button>
          </div>)}</div>
        </>}
        {tab === 'audit' && <>
          {!loading && !entries.length && <p className={styles.muted}>No audit entries found.</p>}
          <div className={styles.list}>{entries.map(entry => <div className={styles.entry} key={entry._id}>
            <strong>{entry.action.replaceAll('_', ' ')}</strong>
            <small>Actor {entry.actorId} · Target {entry.targetId}</small>
            <small>{new Date(entry.createdAt).toLocaleString()}{entry.reason ? ' · ' + entry.reason : ''}</small>
          </div>)}</div>
          {entries.length >= 50 && <button className={styles.secondary} disabled={busy} onClick={more}>Load older entries</button>}
        </>}
        {tab !== 'audit' && <div className={styles.form}>
          <h3>Member action</h3>
          <label className={styles.field}>User ID<input value={target} onChange={e => { setTarget(e.target.value); setConfirm(false); }} placeholder="Select a member or enter an ID" /></label>
          <label className={styles.field}>Action<select value={action} onChange={e => { setAction(e.target.value as Action); setConfirm(false); }}>
            <option value="timeout">Timeout</option><option value="remove-timeout">Remove timeout</option><option value="ban">Ban</option><option value="unban">Unban</option>
          </select></label>
          {action === 'timeout' && <label className={styles.field}>Duration<select value={duration} onChange={e => { setDuration(e.target.value); setConfirm(false); }}>
            {[['60','1 minute'],['600','10 minutes'],['3600','1 hour'],['86400','1 day'],['604800','1 week'],['2419200','28 days']].map(([value,label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>}
          {(action === 'timeout' || action === 'ban') && <label className={styles.field}>Reason (optional)<input maxLength={512} value={reason} onChange={e => { setReason(e.target.value); setConfirm(false); }} /></label>}
          {confirm && <p className={styles.muted}>Confirm this action for user {target.trim()}.</p>}
          <div className={styles.actions}>
            {confirm && <button className={styles.secondary} onClick={() => setConfirm(false)}>Cancel</button>}
            <button className={action === 'ban' ? styles.danger : styles.primary} disabled={busy || !target.trim()} onClick={apply}>{confirm ? 'Confirm action' : 'Review action'}</button>
          </div>
        </div>}
      </section>
    </div>
  </div>;
}
