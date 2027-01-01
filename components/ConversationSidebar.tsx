'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Channel, User } from '../lib/types';
import { dmPath, homePath, utilityPath } from '../lib/navigation';
import styles from './ConversationSidebar.module.css';
import { Avatar } from './Avatar';
import UserBadge from './UserBadge';

type Props = {
  user: User; dms: Channel[]; activeId: string | null; activePage?: string;
  onSelect: (id: string) => void; onNavigate: (page: string) => void;
  onNewDM: () => void; onSettings: () => void;
  onVoiceToggle: (kind: string) => void; muted: boolean; deafened: boolean;
  voiceDock?: ReactNode;
};

const paths: Record<string, React.ReactNode> = {
  friends: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/></>,
  nitro: <><path d="M3 7h11a6 6 0 0 1 0 12H9L5 15l4 1h4a3 3 0 0 0 0-6H7z"/><path d="m2 11 5 1"/></>,
  shop: <><path d="M3 9l2-6h14l2 6M4 10v11h16V10M2 9a3 3 0 0 0 5 2 3 3 0 0 0 5 0 3 3 0 0 0 5 0 3 3 0 0 0 5-2"/><path d="M9 21v-7h6v7"/></>,
  quests: <><path d="m12 2 2 3 3-.5 1.5 3 3 1-.5 3 1 2-3 2-.5 3-3 .5L12 22l-3-3-3-.5-.5-3L2 13l1-3-.5-2 3-1L7 4.5l3 .5z"/><path d="m8 12 3 3 5-6"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  mic: <><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></>,
  headphones: <><path d="M3 14v-3a9 9 0 0 1 18 0v3"/><rect x="3" y="13" width="5" height="8" rx="2"/><rect x="16" y="13" width="5" height="8" rx="2"/></>,
  chevron: <path d="m7 10 5 5 5-5"/>,
  settings: <><path d="m9 3 .7 2.1a8 8 0 0 1 4.6 0L15 3l3 1.7-.6 2.2a8 8 0 0 1 2.3 4l2.3.5v3.2l-2.3.5a8 8 0 0 1-2.3 4l.6 2.2-3 1.7-.7-2.1a8 8 0 0 1-4.6 0L9 23l-3-1.7.6-2.2a8 8 0 0 1-2.3-4L2 14.6v-3.2l2.3-.5a8 8 0 0 1 2.3-4L6 4.7z" transform="translate(0 -1) scale(1 .94)"/><circle cx="12" cy="12" r="3"/></>,
};
function Icon({ name, slash = false }: {name: string; slash?: boolean}) {
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}{slash && <path d="M2 2l20 20" strokeWidth="2.5"/>}</svg>;
}
export default function ConversationSidebar({user,dms,activeId,activePage,onSelect,onNavigate,onNewDM,onSettings,onVoiceToggle,muted,deafened,voiceDock}: Props) {
  const [expanded, setExpanded] = useState(true);
  const nav = [['friends','Friends'],['nitro','Nitro'],['shop','Shop'],['quests','Quests']] as const;
  return <aside className={styles.sidebar}>
    <div className={styles.scroll}>
      <button className={styles.find} onClick={onNewDM}>Find or start a conversation</button>
      <div className={styles.nav}>
        {nav.map(([key,label]) => <Link key={key} className={styles.navItem + (activePage === key ? ' ' + styles.selected : '')}
          href={key === 'friends' ? homePath() : utilityPath(key)} prefetch={false}
          aria-current={activePage === key ? 'page' : undefined}
          onNavigate={event => { event.preventDefault(); onNavigate(key); }}>
          <Icon name={key}/><span>{label}</span>{key === 'quests' && <small>NEW</small>}
        </Link>)}
      </div>
      <div className={styles.dmHeading}>
        <button className={styles.expand} onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>Direct Messages</button>
        <button className={styles.add} aria-label="New direct message" title="New direct message" onClick={onNewDM}><Icon name="plus"/></button>
      </div>
      {expanded && <div className={styles.dms}>{dms.map(dm => {
        const other = dm.recipients?.find(r => r._id !== user._id);
        const label = dm.type === 'group' ? dm.name : other?.displayName || other?.username || dm.name || 'Direct message';
        return <Link key={dm._id} href={dmPath(dm._id)} prefetch={false}
          className={styles.dm + (activeId === dm._id ? ' '+styles.selected : '')}
          aria-current={activeId === dm._id ? 'page' : undefined}
          onNavigate={event => { event.preventDefault(); onSelect(dm._id); }}>
          <Avatar size={32} status user={other || { _id:dm._id, username:label, status:'offline' }} />
          <span className={styles.dmInfo}><span className={styles.dmName}>{label}</span>
            {other?.activity?.type === 'voice' && <small className={styles.voiceActivity}>In voice · {other.activity.channelName} · {other.activity.guildName}</small>}</span>
          <UserBadge user={other}/>
        </Link>;
      })}</div>}
    </div>
    {voiceDock}
    <div className={styles.userPanel}>
      <button className={styles.identity} title="Edit profile" onClick={onSettings}><Avatar user={user} size={32} status/><span className={styles.userText}><strong>{user.displayName || user.username}</strong><small>{user.customStatus || user.status || 'online'}</small></span></button>
      <div className={styles.controls}>
        <button className={muted ? styles.off : ''} title={muted ? 'Unmute' : 'Mute'} aria-label={muted ? 'Unmute' : 'Mute'} onClick={() => onVoiceToggle('mute')}><Icon name="mic" slash={muted}/></button>
        <button className={styles.chevron} title="Voice settings" aria-label="Voice settings" onClick={onSettings}><Icon name="chevron"/></button>
        <button className={deafened ? styles.off : ''} title={deafened ? 'Undeafen' : 'Deafen'} aria-label={deafened ? 'Undeafen' : 'Deafen'} onClick={() => onVoiceToggle('deafen')}><Icon name="headphones" slash={deafened}/></button>
        <button className={styles.chevron} title="Audio settings" aria-label="Audio settings" onClick={onSettings}><Icon name="chevron"/></button>
        <button title="User settings" aria-label="User settings" onClick={onSettings}><Icon name="settings"/></button>
      </div>
    </div>
  </aside>;
}
