'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, Ellipsis, Headphones, MessageCircle, Search, UserRoundPlus, UsersRound, X } from 'lucide-react';
import type { Relationship, User } from '../lib/types';
import { Avatar } from './Avatar';
import { api } from '../lib/api';
import styles from './FriendsView.module.css';

type Tab = 'online' | 'all' | 'pending' | 'blocked' | 'add';
type Props = {
  friends: Relationship[];
  incoming: Relationship[];
  outgoing: Relationship[];
  blocked: Relationship[];
  onRefresh: () => Promise<void>;
  onDM: (user: User) => Promise<void>;
  onJoinVoice?: (user: User) => void;
};

async function socialRequest(path: string, method: string, body?: unknown) {
  return api('/social' + path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

export function FriendsView({ friends, incoming, outgoing, blocked, onRefresh, onDM, onJoinVoice }: Props) {
  const [tab, setTab] = useState<Tab>('online');
  const [query, setQuery] = useState('');
  const [username, setUsername] = useState('');
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; action: 'remove' | 'block' | 'reject'; name: string } | null>(null);
  const pendingCount = incoming.length + outgoing.length;
  const rows = useMemo(() => {
    const list = tab === 'online'
      ? friends.filter(r => r.user?.status && r.user.status !== 'offline').map(r => ({ r, kind: 'friend' as const }))
      : tab === 'all' ? friends.map(r => ({ r, kind: 'friend' as const }))
      : tab === 'pending' ? [...incoming.map(r => ({ r, kind: 'incoming' as const })), ...outgoing.map(r => ({ r, kind: 'outgoing' as const }))]
      : tab === 'blocked' ? blocked.map(r => ({ r, kind: 'blocked' as const })) : [];
    const q = query.trim().toLowerCase();
    return list.filter(({ r }) => r.user && (!q || (r.user.username + ' ' + (r.user.displayName || '')).toLowerCase().includes(q)))
      .sort((a, b) => (a.r.user?.displayName || a.r.user?.username || '').localeCompare(b.r.user?.displayName || b.r.user?.username || ''));
  }, [tab, friends, incoming, outgoing, blocked, query]);

  function selectTab(next: Tab) {
    setTab(next); setQuery(''); setNotice(null); setMenu(null); setConfirm(null);
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setNotice(null); setMenu(null);
    try { await action(); }
    catch (error) { setNotice({ text: error instanceof Error ? error.message : 'Something went wrong.', error: true }); }
    finally { setBusy(false); }
  }
  async function relationshipAction(id: string, action: string) {
    if (action === 'remove') await socialRequest('/relationships/' + id, 'DELETE');
    else await socialRequest('/relationships/' + id, 'PATCH', { action });
    await onRefresh();
  }
  function sendRequest(event: React.FormEvent) {
    event.preventDefault();
    const name = username.trim();
    if (!name) return;
    void run(async () => {
      await socialRequest('/requests', 'POST', { username: name });
      setUsername('');
      setNotice({ text: 'Friend request sent to ' + name + '.' });
      await onRefresh();
    });
  }

  return (
    <section className={styles.view} aria-label="Friends">
      <header className={styles.header}>
        <div className={styles.heading}><UsersRound size={23} fill="currentColor" strokeWidth={1.7} /><strong>Friends</strong></div>
        <span className={styles.divider} />
        <nav className={styles.tabs} aria-label="Friends tabs">
          {(['online', 'all', 'pending', 'blocked', 'add'] as Tab[]).map(t => (
            <button key={t} type="button" className={`${styles.tab} ${tab === t ? styles.selected : ''} ${t === 'add' ? styles.add : ''}`}
              onClick={() => selectTab(t)} aria-pressed={tab === t}>
              {t === 'add' ? 'Add Friend' : t[0].toUpperCase() + t.slice(1)}
              {t === 'pending' && pendingCount > 0 && <span className={styles.badge}>{pendingCount}</span>}
            </button>
          ))}
        </nav>
      </header>
      <div className={styles.body}>
        {notice && <div role="status" className={notice.error ? styles.error : styles.success}>{notice.text}</div>}
        {tab === 'add' ? (
          <div className={styles.addForm}>
            <h2>Add Friend</h2>
            <p>You can add friends with their username.</p>
            <form onSubmit={sendRequest}>
              <input value={username} onChange={e => setUsername(e.target.value)} placeholder="You can enter a username" aria-label="Username" maxLength={64} />
              <button disabled={busy || !username.trim()}>Send Friend Request</button>
            </form>
          </div>
        ) : (
          <>
            <div className={styles.search}><Search size={17} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search friends" aria-label="Search friends" /></div>
            <h2 className={styles.subheading}>
              {tab === 'online' ? 'Online' : tab === 'all' ? 'All Friends' : tab === 'pending' ? 'Pending' : 'Blocked'} — {rows.length}
            </h2>
            <div className={styles.rows}>
              {rows.map(({ r, kind }) => {
                const user = r.user!;
                const name = user.displayName || user.username;
                return (
                  <div className={styles.row} key={r._id}>
                    <div className={styles.person}>
                      <Avatar user={user} size={40} status />
                      <div className={styles.names}><strong>{name}</strong><span>{kind === 'incoming' ? 'Incoming Friend Request' : kind === 'outgoing' ? 'Outgoing Friend Request' : kind === 'blocked' ? 'Blocked' : user.customStatus || ({ online: 'Online', idle: 'Idle', dnd: 'Do Not Disturb', offline: 'Offline', invisible: 'Offline' }[user.status || 'offline'])}</span>
                        {kind === 'friend' && user.activity?.type === 'voice' && <span className={styles.voiceActivity} title={`In voice in ${user.activity.channelName} · ${user.activity.guildName}`}>♬ In {user.activity.channelName} · {user.activity.guildName}</span>}</div>
                    </div>
                    <div className={styles.actions}>
                      {kind === 'friend' && <button className={styles.icon} title="Send Message" aria-label={'Message ' + name} disabled={busy} onClick={() => void run(async () => { await onDM(user); })}><MessageCircle size={20} fill="currentColor" /></button>}
                      {kind === 'friend' && user.activity?.type === 'voice' && onJoinVoice && <button className={styles.icon} title={`Join ${name} in ${user.activity.channelName}`} aria-label={`Join ${name} in voice`} disabled={busy} onClick={() => onJoinVoice(user)}><Headphones size={19}/></button>}
                      {kind === 'incoming' && <>
                        <button className={styles.icon} title="Accept" aria-label={'Accept ' + name} disabled={busy} onClick={() => void run(() => relationshipAction(r._id, 'accept'))}><Check size={20} /></button>
                        <button className={styles.icon} title="Reject" aria-label={'Reject ' + name} disabled={busy} onClick={() => void run(() => relationshipAction(r._id, 'reject'))}><X size={20} /></button>
                      </>}
                      {kind === 'blocked' ? <button className={styles.textButton} disabled={busy} onClick={() => void run(() => relationshipAction(r._id, 'unblock'))}>Unblock</button> :
                        <div className={styles.menuWrap}>
                          <button className={styles.icon} title="More" aria-label={'More actions for ' + name} aria-expanded={menu === r._id} onClick={() => setMenu(menu === r._id ? null : r._id)}><Ellipsis size={21} /></button>
                          {menu === r._id && <div className={styles.menu}>
                            {kind === 'friend' && <button onClick={() => { setMenu(null); setConfirm({ id: r._id, action: 'block', name }); }}>Block</button>}
                            <button onClick={() => { setMenu(null); setConfirm({ id: r._id, action: kind === 'incoming' ? 'reject' : 'remove', name }); }}>{kind === 'friend' ? 'Remove Friend' : kind === 'incoming' ? 'Reject Request' : 'Cancel Request'}</button>
                            <button onClick={() => setMenu(null)}>Close</button>
                          </div>}
                        </div>}
                    </div>
                  </div>
                );
              })}
              {rows.length === 0 && <div className={styles.empty}>
                <div className={styles.emptyIcon}>{tab === 'pending' ? <UserRoundPlus size={38} /> : <UsersRound size={38} />}</div>
                <strong>{query ? 'No matching friends found.' : tab === 'online' ? 'No one is around to play with Wumpus.' : tab === 'pending' ? 'There are no pending friend requests.' : tab === 'blocked' ? 'You haven’t blocked anyone.' : 'You don’t have any friends yet.'}</strong>
                {!query && tab !== 'blocked' && <button onClick={() => selectTab('add')}>Add Friend <ChevronDown size={14} /></button>}
              </div>}
            </div>
          </>
        )}
      </div>
      {confirm && <div className={styles.backdrop} onClick={() => setConfirm(null)}>
        <div className={styles.dialog} role="dialog" aria-modal="true" aria-label="Confirm action" onClick={e => e.stopPropagation()}>
          <h2>{confirm.action === 'block' ? 'Block' : confirm.action === 'reject' ? 'Reject request from' : 'Remove'} {confirm.name}?</h2>
          <p>{confirm.action === 'block' ? 'This will block this user and remove them from your friends.' : 'This will remove the relationship or request.'}</p>
          <div><button onClick={() => setConfirm(null)}>Cancel</button><button className={styles.danger} disabled={busy} onClick={() => {
            const current = confirm; setConfirm(null);
            void run(() => relationshipAction(current.id, current.action));
          }}>Confirm</button></div>
        </div>
      </div>}
    </section>
  );
}
export default FriendsView;
