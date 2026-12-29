'use client';

import { AudioLines, Maximize2, PhoneOff } from 'lucide-react';
import styles from './VoiceConnectionDock.module.css';

type Props = {
  channelName: string;
  connected: boolean;
  connecting: boolean;
  onOpen: () => void;
  onLeave: () => void;
};

/** Persistent voice controls in the sidebar, even while browsing another view. */
export default function VoiceConnectionDock({ channelName, connected, connecting, onOpen, onLeave }: Props) {
  const status = connected ? 'Voice Connected' : connecting ? 'Connecting to voice' : 'Voice disconnected';
  return (
    <section className={styles.dock} aria-label="Voice connection">
      <button className={styles.open} onClick={onOpen} title="Open voice view" aria-label={`Open voice view, ${channelName}`}>
        <AudioLines size={19} className={connected ? styles.onlineIcon : styles.offlineIcon} aria-hidden="true" />
        <span className={styles.labels}>
          <strong className={connected ? styles.online : styles.offline}>{status}</strong>
          <small>{channelName || 'Voice channel'}</small>
        </span>
      </button>
      <div className={styles.actions}>
        <button onClick={onOpen} title="Expand voice view" aria-label="Expand voice view"><Maximize2 size={16}/></button>
        <button onClick={onLeave} title="Disconnect voice" aria-label="Disconnect voice" className={styles.leave}><PhoneOff size={17}/></button>
      </div>
    </section>
  );
}
