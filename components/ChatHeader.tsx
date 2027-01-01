'use client';

import { useEffect, useRef, useState } from 'react';
import type { Channel } from '../lib/types';
import type { FriendshipStatus } from '../lib/relationships';
import styles from './ChatHeader.module.css';

type Props = {
  channel: Channel | null;
  title: string;
  onCall: (video: boolean) => void;
  onAction: (action: string) => void;
  onSearch: (query: string) => void;
  relationship: FriendshipStatus;
  currentUserId?: string;
};

const paths: Record<string, React.ReactNode> = {
  phone: <path d="M6.6 2.5 9 6.7a1.5 1.5 0 0 1-.3 1.8l-1.5 1.4a15.3 15.3 0 0 0 5 5l1.4-1.5a1.5 1.5 0 0 1 1.8-.3l4.2 2.4a1.5 1.5 0 0 1 .7 1.7l-.7 2.5a2.1 2.1 0 0 1-2.2 1.5A20 20 0 0 1 2.8 6.6a2.1 2.1 0 0 1 1.5-2.2l.6-1.2a1.5 1.5 0 0 1 1.7-.7Z"/>,
  video: <path d="M3 6.5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3l4-3a.8.8 0 0 1 1.2.7v9.6a.8.8 0 0 1-1.2.7l-4-3v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>,
  pin: <path d="m16.8 2.5 4.7 4.7-2 1.4-1.9.2-3.5 3.5.5 3-1.7 1.7-3.3-3.3-5.7 5.7-.8-.8 5.7-5.7-3.3-3.3 1.7-1.7 3 .5 3.5-3.5.2-1.9z"/>,
  add: <><path d="M9 3a4.4 4.4 0 1 0 0 8.8A4.4 4.4 0 0 0 9 3ZM1.5 20a7.5 7.5 0 0 1 12-6l-1 2.5V20z"/><path d="M18 11v4h4v2h-4v4h-2v-4h-4v-2h4v-4z"/></>,
  check: <><path d="M9 3a4.4 4.4 0 1 0 0 8.8A4.4 4.4 0 0 0 9 3ZM1.5 20a7.5 7.5 0 0 1 12-6l-1 2.5V20z"/><path d="m14 16 3 3 6-7-1.5-1.3L17 16l-1.6-1.5z"/></>,
  clock: <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16Zm-1 2v7l5 3 1-1.7-4-2.4V6z"/>,
  unblock: <path d="M12 2 3 6v6c0 5.4 3.8 8.8 9 10 5.2-1.2 9-4.6 9-10V6zm0 3 6.5 2.7V12c0 4.3-2.8 6.8-6.5 7.8-3.7-1-6.5-3.5-6.5-7.8V7.7zm-1 9-2.5-2.5-1.4 1.4 3.9 4 6.6-7-1.5-1.4z"/>,
  people: <><path d="M9 3a4.4 4.4 0 1 0 0 8.8A4.4 4.4 0 0 0 9 3ZM1.5 20a7.5 7.5 0 0 1 12-6l-1 2.5V20z"/><path d="M17 10a4 4 0 1 0-3.3-6.3A6.1 6.1 0 0 1 15 10a4 4 0 0 0 2 0Zm-2 10v-3.2a5.7 5.7 0 0 1 2.3-4.6A7 7 0 0 1 23 19v1z"/></>,
  profile: <><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4.3a3.6 3.6 0 1 1 0 7.2 3.6 3.6 0 0 1 0-7.2ZM5.7 18a7.4 7.4 0 0 1 12.6 0 8.1 8.1 0 0 1-12.6 0Z"/></>,
  hash: <path d="M9 2h2L9.8 8h5.5l1.2-6h2l-1.2 6H21v2h-4.1l-1.2 5H20v2h-4.7L14 22h-2l1.2-5H7.7l-1.2 5h-2l1.2-5H2v-2h4.1l1.2-5H3V8h4.7zm.3 13h5.5l1.2-5h-5.5z"/>,
  controller: <path d="M7.1 5.5a17 17 0 0 1 3.2-.9l.4.8a13 13 0 0 1 2.6 0l.4-.8a17 17 0 0 1 3.2.9c2.2 3 3.5 6.4 3.8 10.3a14 14 0 0 1-4.4 2.3l-.9-1.5 1.5-.8a11 11 0 0 1-9.8 0l1.5.8-.9 1.5a14 14 0 0 1-4.4-2.3C3.6 11.9 4.9 8.5 7.1 5.5Zm2.2 8.4c.8 0 1.4-.8 1.4-1.7s-.6-1.7-1.4-1.7-1.4.8-1.4 1.7.6 1.7 1.4 1.7Zm5.4 0c.8 0 1.4-.8 1.4-1.7s-.6-1.7-1.4-1.7-1.4.8-1.4 1.7.6 1.7 1.4 1.7Z"/>,
  search: <path d="M10.5 3a7.5 7.5 0 1 0 4.6 13.4l5.5 5.1 1.4-1.5-5.4-5.1A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z"/>,
};

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">{paths[name]}</svg>;
}

export default function ChatHeader({ channel, title, onCall, onAction, onSearch, relationship, currentUserId }: Props) {
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { setQuery(''); }, [channel?._id]);
  const isDM = channel?.type === 'dm' || channel?.type === 'group';
  const isGroup = channel?.type === 'group';
  const recipient = currentUserId
    ? channel?.recipients?.find(u => u._id !== currentUserId)
    : channel?.recipients?.find(u => (u.displayName || u.username) === title);
  const friendAction = relationship === 'none'
    ? { name: 'add', label: 'Add friend', action: 'add-friend' }
    : relationship === 'incoming'
    ? { name: 'check', label: 'Accept friend request', action: 'accept-friend' }
    : relationship === 'blocked'
    ? { name: 'unblock', label: 'Unblock user', action: 'unblock' }
    : null;
  const actions = isDM
    ? [{ name: 'pin', label: 'Pinned messages', action: 'pins' },
        ...(!isGroup && friendAction ? [friendAction] : []),
        ...(!isGroup ? [{ name: 'profile', label: 'User profile', action: 'profile' }] : [])]
    : [{ name: 'pin', label: 'Pinned messages', action: 'pins' }, { name: 'people', label: 'Member list', action: 'members' }];
  return (
    <header className={styles.header}>
      {isGroup ? <span className={styles.heading}><Icon name="people" size={22}/><span>{title}</span></span> :
      <button className={styles.heading} onClick={() => onAction(isDM ? 'profile' : 'channel-info')} title={title}>
        {isDM && recipient?.avatar
          ? <img className={styles.avatar} src={recipient.avatar} alt="" />
          : isDM
            ? <span className={styles.defaultAvatar}><Icon name="controller" size={17} /></span>
            : <Icon name="hash" size={22} />}
        <span>{title}</span>
      </button>}
      <div className={styles.tools}>
        {isDM && relationship !== 'blocked' && <>
          <button className={styles.iconButton} title="Start voice call" aria-label="Start voice call" onClick={() => onCall(false)}><Icon name="phone" /></button>
          <button className={styles.iconButton} title="Start video call" aria-label="Start video call" onClick={() => onCall(true)}><Icon name="video" /></button>
        </>}
        {actions.map(a => <button key={a.action} className={styles.iconButton} title={a.label} aria-label={a.label} onClick={() => onAction(a.action)}><Icon name={a.name} /></button>)}
        {channel?.type === 'dm' && relationship === 'outgoing' &&
          <span className={styles.pending} role="img" title="Friend request sent" aria-label="Friend request sent"><Icon name="clock" /></span>}
        <form className={styles.search} role="search" onSubmit={e => { e.preventDefault(); if (query.trim()) { onSearch(query.trim()); input.current?.blur(); } }}>
          <input ref={input} aria-label="Search messages" placeholder={title ? 'Search ' + title : 'Search'} value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { setQuery(''); input.current?.blur(); } }} />
          <button type="submit" aria-label="Search messages" title="Search"><Icon name="search" size={17} /></button>
        </form>
      </div>
    </header>
  );
}
