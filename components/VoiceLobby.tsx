'use client';

import { Volume2, Headphones } from 'lucide-react';
import type { User } from '../lib/types';
import { Avatar } from './Avatar';
import styles from './VoiceLobby.module.css';

export default function VoiceLobby({ name, users, onJoin }: { name: string; users: User[]; onJoin: () => void }) {
  return <section className={styles.lobby} aria-label="Voice channel">
    <div className={styles.content}>
      <span className={styles.icon}><Volume2 size={32}/></span>
      <h1>{name}</h1>
      <p>Join the voice channel to talk, turn on your camera, or share your screen.</p>
      {!!users.length && <div className={styles.people} aria-label="Connected participants">
        {users.map(user => <span key={user._id} title={user.displayName || user.username}><Avatar user={user} size={34}/></span>)}
        <small>{users.length} connected</small>
      </div>}
      <button onClick={onJoin}><Headphones size={18}/> Join Voice</button>
    </div>
  </section>;
}
