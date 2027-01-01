'use client';
import { Sparkles } from 'lucide-react';
import { rewardItem } from '../lib/rewards';
import type { User } from '../lib/types';
import styles from './UserBadge.module.css';
export default function UserBadge({ user }: { user?: User | null }) {
  if (!user) return null;
  const reward = rewardItem(user.rewardBadge);
  return <>
    {user.tag && <span className={styles.tag} title={user.tag}><span aria-hidden="true">◉</span>{user.tag}</span>}
    {reward?.slot === 'badge' && <span className={styles.reward} style={{color: reward.color}} title={reward.name} aria-label={reward.name}><Sparkles size={15} fill="currentColor"/></span>}
  </>;
}
