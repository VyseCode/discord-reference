'use client';

import React from 'react';
import type { User, Status } from '../lib/types';
import styles from './Avatar.module.css';

export function DiscordMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 24" fill="currentColor" aria-hidden="true">
      <path d="M26.7 2.2A26 26 0 0 0 20.3.3l-.8 1.7a24 24 0 0 0-7 0L11.7.3a26 26 0 0 0-6.4 2C1.3 8.2.2 14 .8 19.7a26 26 0 0 0 7.9 4l1.6-2.6-2.4-1.2.6-.5a18.4 18.4 0 0 0 15 0l.6.5-2.4 1.2 1.6 2.6a26 26 0 0 0 7.9-4c.7-6.5-1.2-12.3-4.5-17.5ZM10.8 15.9c-1.5 0-2.7-1.4-2.7-3.1s1.2-3.1 2.7-3.1 2.7 1.4 2.7 3.1-1.2 3.1-2.7 3.1Zm10.4 0c-1.5 0-2.7-1.4-2.7-3.1s1.2-3.1 2.7-3.1 2.7 1.4 2.7 3.1-1.2 3.1-2.7 3.1Z" />
    </svg>
  );
}

const colors = ['#5865f2', '#3ba55d', '#eb459e', '#e67e22', '#9b59b6', '#1686a0'];

export function Avatar({ user, size = 40, status = false, className = '' }: {
  user?: Partial<User> | null;
  size?: number;
  status?: boolean | Status;
  className?: string;
}) {
  const key = user?._id || user?.username || 'discord';
  const color = colors[Array.from(key).reduce((n, char) => n + char.charCodeAt(0), 0) % colors.length];
  const presence = typeof status === 'string' ? status : user?.status || 'offline';
  return (
    <span className={`${styles.avatar} ${className}`} style={{ width: size, height: size, backgroundColor: color }} aria-label={user?.displayName || user?.username || 'User avatar'}>
      {user?.avatar ? <img src={user.avatar} alt="" className={styles.image} /> : <DiscordMark size={Math.round(size * .62)} />}
      {status && <span className={`${styles.status} ${styles[presence]}`} style={{ width: Math.max(10, Math.round(size * .29)), height: Math.max(10, Math.round(size * .29)), borderWidth: Math.max(2, Math.round(size * .06)) }} title={presence} />}
    </span>
  );
}

export default Avatar;
