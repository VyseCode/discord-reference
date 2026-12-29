'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Compass, Crown, Coins, Award, Palette, Pin, Search, ShoppingBag, Sparkles, Trophy, X, ArrowRight, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { Channel, Guild, Message } from '../lib/types';
import type { RewardItem, RewardsResponse } from '../lib/rewards';
import styles from './UtilityViews.module.css';

type Props = {
  page: string;
  channel: Channel | null;
  onClose: () => void;
  onSelectChannel: (id: string, messageId?: string) => void;
  onRefresh: () => Promise<void>;
};

type Notification = { _id: string; channelId: string; messageId?: string; type: string; read: boolean; createdAt: string };
type Preferences = { level: 'all' | 'mentions' | 'none'; desktop: boolean; sound: boolean; mobilePush: boolean };
type DirectoryGuild = Guild & { memberCount?: number; description?: string; joined?: boolean };

const titles: Record<string, { title: string; description: string; icon: typeof Bell }> = {
  discover: { title: 'Discover Servers', description: 'Find a community to call home.', icon: Compass },
  pins: { title: 'Pinned Messages', description: 'Messages pinned in this conversation.', icon: Pin },
  notifications: { title: 'Notifications', description: 'Keep up with activity across your communities.', icon: Bell },
  nitro: { title: 'Community Plus', description: 'Unlock a permanent virtual membership with earned credits.', icon: Crown },
  shop: { title: 'Shop', description: 'Spend earned credits on profile cosmetics.', icon: ShoppingBag },
  quests: { title: 'Quests', description: 'Complete community activities to earn credits.', icon: Trophy },
};

export default function UtilityViews({ page, channel, onClose, onSelectChannel, onRefresh }: Props) {
  const key = page.toLowerCase();
  const meta = titles[key] || titles.discover;
  const Icon = meta.icon;
  const [messages, setMessages] = useState<Message[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [guilds, setGuilds] = useState<DirectoryGuild[]>([]);
  const [preferences, setPreferences] = useState<Preferences | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [query, setQuery] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      if (key === 'pins' && channel) {
        const data = await api<{ messages: Message[] }>('/channels/' + encodeURIComponent(channel._id) + '/pins');
        setMessages(data.messages || []);
      } else if (key === 'notifications') {
        const [data, prefs] = await Promise.all([
          api<{ notifications: Notification[]; hasMore: boolean }>('/notifications'),
          api<{ preferences: Preferences }>('/notification-preferences'),
        ]);
        setNotifications(data.notifications || []);
        setHasMore(data.hasMore);
        setPreferences(prefs.preferences);
      } else if (key === 'discover') {
        const data = await api<{ guilds: DirectoryGuild[] }>('/guilds/discover');
        setGuilds(data.guilds || []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load this view.');
    } finally {
      setLoading(false);
    }
  }, [key, channel?._id]);

  useEffect(() => {
    setMessages([]);
    setNotifications([]);
    setGuilds([]);
    setQuery('');
    setNotice('');
    void load();
  }, [load]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Something went wrong.'); }
    finally { setBusy(false); }
  }

  const join = (invite: string) => perform(async () => {
    const cleaned = invite.trim().replace(/\/+$/, '').split('/').pop()?.split('?')[0];
    if (!cleaned) throw new Error('Enter an invite code.');
    await api('/guilds/join', { method: 'POST', body: JSON.stringify({ code: cleaned }) });
    await onRefresh();
    setCode('');
    setNotice('Joined the server.');
    await load();
  });

  const filtered = guilds.filter(g => (g.name + ' ' + (g.description || '')).toLowerCase().includes(query.toLowerCase()));

  return (
    <section className={styles.view} aria-label={meta.title}>
      <div className={styles.inner}>
        <header className={styles.header}>
          <div className={styles.headingIcon}><Icon size={25} /></div>
          <div><h1>{meta.title}</h1><p>{meta.description}</p></div>
          <button className={styles.close} onClick={onClose} aria-label="Close view"><X size={20} /></button>
        </header>
        {error && <div role="alert" className={styles.error}>{error} <button onClick={() => void load()}>Retry</button></div>}
        {notice && <div role="status" className={styles.notice}>{notice}</div>}
        {loading && <p className={styles.muted}>Loading…</p>}
        {key === 'discover' && <>
          <label className={styles.search}><Search size={18}/><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search public servers" /></label>
          <div className={styles.cards}>
            {filtered.map(g => <article key={g._id} className={styles.card}>
              <div className={styles.guildBanner}>{g.icon ? <img src={g.icon} alt="" /> : <span>{g.name.slice(0, 2).toUpperCase()}</span>}</div>
              <div className={styles.cardBody}><h3>{g.name}</h3><p>{g.description || 'Community server'}</p><small>{g.memberCount ?? g.memberIds?.length ?? 0} members</small>
                <button className={styles.joinGuild} disabled={busy || g.joined} onClick={() => void perform(async () => {
                  await api('/guilds/' + encodeURIComponent(g._id) + '/join', { method: 'POST' });
                  await onRefresh();
                  setNotice('Joined ' + g.name + '.');
                  await load();
                })}>{g.joined ? 'Joined' : 'Join server'}</button>
              </div>
            </article>)}
          </div>
          {!loading && !error && !filtered.length && <div className={styles.empty}><Compass size={30}/><h3>No servers found</h3><p>Try another search or join with an invite below.</p></div>}
          <form className={styles.join} onSubmit={e => { e.preventDefault(); void join(code); }}>
            <label htmlFor="utility-invite">Have an invite?</label>
            <div><input id="utility-invite" value={code} onChange={e => setCode(e.target.value)} placeholder="Invite link or code" required/><button disabled={busy}>Join server <ArrowRight size={16}/></button></div>
          </form>
        </>}
        {key === 'pins' && !loading && (messages.length ? <div className={styles.stack}>{messages.map(m =>
          <article className={styles.item} key={m._id}>
            <div className={styles.itemHead}><strong>{m.author?.displayName || m.author?.username || 'Member'}</strong><time>{new Date(m.createdAt).toLocaleString()}</time></div>
            <p className={styles.message}>{m.content || 'Attachment'}</p>
            <button className={styles.subtle} onClick={() => channel && onSelectChannel(channel._id, m._id)}>Open conversation <ArrowRight size={14}/></button>
          </article>
        )}</div> : <div className={styles.empty}><Pin size={30}/><h3>No pinned messages</h3><p>Pin a message to keep it handy here.</p></div>)}
        {key === 'notifications' && <>
          {preferences && <details className={styles.preferences}>
            <summary>Notification preferences</summary>
            <label className={styles.prefRow}>Notify me
              <select disabled={busy} value={preferences.level} onChange={e => {
                const level = e.target.value;
                void perform(async () => {
                  const result = await api<{ preferences: Preferences }>('/notification-preferences', { method: 'PATCH', body: JSON.stringify({ level }) });
                  setPreferences(result.preferences);
                });
              }}>
                <option value="all">All activity</option><option value="mentions">Mentions only</option><option value="none">Nothing</option>
              </select>
            </label>
            {(['desktop', 'sound', 'mobilePush'] as const).map(pref => <label className={styles.prefRow} key={pref}>
              {{ desktop: 'Desktop notifications', sound: 'Notification sounds', mobilePush: 'Mobile push' }[pref]}
              <input type="checkbox" checked={preferences[pref]} disabled={busy} onChange={e => {
                const value = e.target.checked;
                void perform(async () => {
                  const result = await api<{ preferences: Preferences }>('/notification-preferences', { method: 'PATCH', body: JSON.stringify({ [pref]: value }) });
                  setPreferences(result.preferences);
                });
              }}/>
            </label>)}
          </details>}
          <div className={styles.actions}><button disabled={busy || !notifications.some(n => !n.read)} onClick={() => void perform(async () => {
            await api('/notifications/read-all', { method: 'POST' });
            await load();
          })}><CheckCheck size={16}/> Mark all as read</button></div>
          {!loading && (notifications.length ? <div className={styles.stack}>{notifications.map(n =>
            <article key={n._id} className={styles.item + (n.read ? '' : ' ' + styles.unread)}>
              <div className={styles.itemHead}><strong>{n.type === 'mention' ? 'You were mentioned' : 'New activity'}</strong><time>{new Date(n.createdAt).toLocaleString()}</time></div>
              <div className={styles.actions}>
                <button onClick={() => void perform(async () => {
                  if (!n.read) await api('/notifications/' + n._id, { method: 'PATCH' });
                  onSelectChannel(n.channelId, n.messageId);
                })}>Open channel <ArrowRight size={14}/></button>
                <button disabled={busy} aria-label="Dismiss notification" onClick={() => void perform(async () => {
                  await api('/notifications/' + n._id, { method: 'DELETE' }); await load();
                })}><Trash2 size={15}/></button>
              </div>
            </article>
          )}</div> : <div className={styles.empty}><Bell size={30}/><h3>All caught up</h3><p>New activity will appear here.</p></div>)}
          {hasMore && notifications.length > 0 && <div className={styles.actions}><button disabled={busy} onClick={() => void perform(async () => {
            const result = await api<{ notifications: Notification[]; hasMore: boolean }>('/notifications?before=' + encodeURIComponent(notifications[notifications.length - 1]._id));
            setNotifications(previous => [...previous, ...result.notifications]);
            setHasMore(result.hasMore);
          })}>Load older notifications</button></div>}
        </>}
        {['nitro', 'shop', 'quests'].includes(key) && <RewardsContent page={key} onRefresh={onRefresh}/>}
      </div>
    </section>
  );
}


function RewardsContent({ page, onRefresh }: { page: string; onRefresh: () => Promise<void> }) {
  const [data, setData] = useState<RewardsResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const load = useCallback(async () => {
    try {
      setError('');
      setData(await api<RewardsResponse>('/rewards'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load rewards.');
    }
  }, []);
  useEffect(() => { void load(); }, [load, page]);

  async function action(path: string, body: Record<string, unknown>, message: string, method = 'POST') {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api<RewardsResponse>('/rewards/' + path, { method, body: JSON.stringify(body) });
      setData(result);
      setNotice(message);
      if (path === 'equip') await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update rewards.');
    } finally { setBusy(false); }
  }

  function itemAction(item: RewardItem) {
    if (!data) return;
    const owned = data.account.owned.includes(item.id);
    if (!owned) {
      if (!item.includedOnly) void action('buy', { itemId: item.id }, 'Purchase complete.');
      return;
    }
    if (item.slot === 'membership') return;
    const equipped = item.slot === 'badge' ? data.account.equippedBadge : data.account.equippedBanner;
    void action('equip', { slot: item.slot, itemId: equipped === item.id ? null : item.id },
      equipped === item.id ? 'Item removed from your profile.' : 'Item equipped on your profile.', 'PATCH');
  }

  if (!data) return <div>{error ? <div className={styles.error} role="alert">{error} <button onClick={() => void load()}>Retry</button></div> : <p className={styles.muted}>Loading rewards…</p>}</div>;
  const items = data.items.filter(item => page === 'nitro' ? item.slot === 'membership' || item.id === 'plus-badge' : item.slot !== 'membership');
  return <div>
    <div className={styles.balance}><Coins size={20}/><strong>{data.account.balance} credits</strong><span>Earned through quests</span></div>
    {error && <div className={styles.error} role="alert">{error}</div>}
    {notice && <div className={styles.notice} role="status">{notice}</div>}
    {page === 'quests' ? <div className={styles.stack}>{data.quests.map(quest => {
      const complete = quest.progress >= quest.goal;
      return <article className={styles.item} key={quest.id}>
        <div className={styles.itemHead}><strong>{quest.name}</strong><span className={styles.creditTag}>+{quest.credits} credits</span></div>
        <p className={styles.muted}>{quest.description}</p>
        <div className={styles.progress}><div style={{ width: Math.min(100, quest.progress / quest.goal * 100) + '%' }}/></div>
        <div className={styles.questFoot}><small>{quest.progress} / {quest.goal}</small>
          <button className={styles.subtle} disabled={busy || !complete || quest.claimed} onClick={() => void action('claim', { questId: quest.id }, 'Credits added to your balance.')}>
            {quest.claimed ? 'Claimed' : complete ? 'Claim credits' : 'In progress'}
          </button>
        </div>
      </article>;
    })}</div> : <div className={styles.cards}>{items.map(item => {
      const owned = data.account.owned.includes(item.id);
      const equipped = item.slot === 'badge' ? data.account.equippedBadge === item.id : item.slot === 'banner' && data.account.equippedBanner === item.id;
      const Preview = item.slot === 'banner' ? Palette : item.slot === 'membership' ? Crown : Award;
      const disabled = busy || (!owned && (item.includedOnly || data.account.balance < item.price)) || (owned && item.slot === 'membership');
      return <article className={styles.card} key={item.id}>
        <div className={styles.rewardPreview} style={{ background: item.gradient || '#303044', color: item.color || '#fff' }}><Preview size={35}/></div>
        <div className={styles.cardBody}><h3>{item.name}</h3><p>{item.description}</p>
          <small>{item.includedOnly ? 'Membership exclusive' : item.price + ' credits'}</small>
          <button className={styles.joinGuild} disabled={disabled} onClick={() => itemAction(item)}>
            {owned ? item.slot === 'membership' ? 'Active membership' : equipped ? 'Unequip' : 'Equip' : item.includedOnly ? 'Included with Plus' : 'Purchase'}
          </button>
        </div>
      </article>;
    })}</div>}
    <p className={styles.rewardNote}>Credits have no cash value. Purchases use only credits earned in this workspace.</p>
  </div>;
}
