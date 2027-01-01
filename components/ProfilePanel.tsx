'use client';

import React, { useState } from 'react';
import { UserPlus, MoreHorizontal, X, Copy, Ban, MessageCircle, UserRound } from 'lucide-react';
import type { Guild, User } from '../lib/types';
import { Avatar } from './Avatar';
import UserBadge from './UserBadge';
import { rewardItem } from '../lib/rewards';
import styles from './ProfilePanel.module.css';

export default function ProfilePanel({ user, onClose, onAction, mutualGuilds = [] }: {
  user: User;
  onClose: () => void;
  onAction: (action: string) => void;
  mutualGuilds?: Guild[];
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const joined = user.createdAt ? new Date(user.createdAt) : null;
  const joinedLabel = joined && !Number.isNaN(joined.getTime())
    ? joined.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : null;
  const action = (name: string) => { setMenuOpen(false); onAction(name); };
  const copyId = async () => {
    try {
      await navigator.clipboard.writeText(user._id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch { onAction('copy-id'); }
    setMenuOpen(false);
  };
  return (
    <aside className={styles.panel} aria-label="User profile" onKeyDown={e => { if (e.key === 'Escape') { if (menuOpen) setMenuOpen(false); else onClose(); } }}>
      <div className={styles.banner} style={{background: rewardItem(user.rewardBanner)?.gradient || (user.banner ? `center / cover url("${user.banner.replace(/["\\]/g, '')}")` : undefined)}}>
        <div className={styles.actions}>
          <button className={styles.circle} title="Add friend" aria-label="Add friend" onClick={() => action('add-friend')}><UserPlus size={17} fill="currentColor" /></button>
          <button className={styles.circle} title="More profile actions" aria-label="More profile actions" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><MoreHorizontal size={20} /></button>
          {menuOpen && <div className={styles.menu}>
            <button onClick={() => action('message')}><MessageCircle size={15} /> Message</button>
            <button onClick={() => action('full-profile')}><UserRound size={15} /> View profile</button>
            <button onClick={copyId}><Copy size={15} /> Copy user ID</button>
            <button className={styles.danger} onClick={() => action('block')}><Ban size={15} /> Block</button>
            <button onClick={() => { setMenuOpen(false); onClose(); }}><X size={15} /> Close panel</button>
          </div>}
        </div>
      </div>
      <div className={styles.avatarWrap}><Avatar user={user} size={80} status /></div>
      <div className={styles.details}>
        <h2>{user.displayName || user.username} <UserBadge user={user}/></h2>
        <div className={styles.username}>{user.username}</div>
        {user.customStatus && <div className={styles.customStatus}>{user.customStatus}</div>}
        {user.bio && <section className={styles.section}><h3>About Me</h3><p>{user.bio}</p></section>}
        {mutualGuilds.length > 0 && <button className={styles.mutual} onClick={() => action('mutual-guilds')}>
          <span className={styles.guildIcon}>{mutualGuilds[0].icon ? <img src={mutualGuilds[0].icon} alt="" /> : mutualGuilds[0].name.slice(0, 1).toUpperCase()}</span>
          {mutualGuilds.length} Mutual Server{mutualGuilds.length === 1 ? '' : 's'}
        </button>}
        {joinedLabel && <section className={styles.section}><h3>Member Since</h3><p>{joinedLabel}</p></section>}
      </div>
      <div className={styles.footer}>
        {copied && <span className={styles.copied}>User ID copied</span>}
        <button className={styles.full} onClick={() => action('full-profile')}>View Full Profile</button>
      </div>
    </aside>
  );
}
