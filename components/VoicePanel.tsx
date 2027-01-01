'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Headphones, HeadphoneOff, Mic, MicOff, MonitorUp, PhoneOff, Video, VideoOff, RotateCw } from 'lucide-react';
import { Avatar } from './Avatar';
import type { User } from '../lib/types';
import { useVoice, voicePreferences } from '../lib/useVoice';
import styles from './VoicePanel.module.css';

type Voice = ReturnType<typeof useVoice>;

function MediaTile({ stream, user, name, showVideo, muted = false, speakingMuted = false, sharing = false }: {
  stream?: MediaStream | null;
  user?: User;
  name: string;
  showVideo: boolean;
  muted?: boolean;
  speakingMuted?: boolean;
  sharing?: boolean;
}) {
  const media = useRef<HTMLVideoElement>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    const element = media.current;
    if (!element || !stream) return;
    element.srcObject = stream;
    const prefs = voicePreferences();
    element.volume = Math.max(0, Math.min(1, Number(prefs.outputVolume ?? 100) / 100));
    const sink = element as HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> };
    if (prefs.outputDeviceId && sink.setSinkId) void sink.setSinkId(prefs.outputDeviceId).catch(() => {});
    void element.play().then(() => setBlocked(false)).catch(() => { if (!muted) setBlocked(true); });
    return () => { element.srcObject = null; };
  }, [stream, muted]);
  return (
    <div className={styles.tile}>
      <video ref={media} autoPlay playsInline muted={muted} className={showVideo ? styles.video : styles.hiddenVideo} />
      {!showVideo && <Avatar user={user || { username: name }} size={72} />}
      <div className={styles.tileLabel}>{speakingMuted && <MicOff size={13} />} {name}{sharing && ' · Screen'}</div>
      {blocked && <button className={styles.enableAudio} onClick={() => {
        void media.current?.play().then(() => setBlocked(false)).catch(() => {});
      }}>Enable audio</button>}
    </div>
  );
}

export default function VoicePanel({ voice, onLeave, users = [], currentUser, channelName }: {
  voice: Voice;
  onLeave: () => void;
  users?: User[];
  currentUser?: User;
  channelName?: string;
}) {
  return (
    <section className={styles.panel} aria-label="Voice call">
      <div className={styles.top}>
        <div>
          <div className={styles.heading}>{channelName || 'Voice call'}</div>
          <div className={styles.status}><span className={voice.connected ? styles.online : styles.offline} />
            {voice.connected ? 'Voice connected' : voice.connecting ? 'Connecting…' : 'Disconnected'}
          </div>
        </div>
        <span className={styles.count}>{voice.connected ? voice.peers.length + 1 : 0} participants</span>
      </div>
      {voice.error && <div role="alert" className={styles.error}>{voice.error}
        {!voice.connected && <button onClick={voice.retry}><RotateCw size={14} /> Retry</button>}
      </div>}
      <div className={styles.grid}>
        <MediaTile user={currentUser} name="You" muted speakingMuted={voice.muted || voice.deafened}
          stream={voice.screenStream || voice.getCameraStream()} showVideo={voice.video || voice.screenSharing} sharing={voice.screenSharing} />
        {voice.peers.map(peer => {
          const user = users.find(u => u._id === peer.userId);
          return <MediaTile key={peer.socketId} user={user} name={user?.displayName || user?.username || 'Participant'}
            stream={peer.stream} muted={voice.deafened} showVideo={!!(peer.video || peer.screenSharing)}
            speakingMuted={peer.muted || peer.deafened} sharing={peer.screenSharing} />;
        })}
      </div>
      <div className={styles.controls}>
        <button disabled={!voice.connected} onClick={voice.toggleMute} title={voice.muted ? 'Unmute microphone' : 'Mute microphone'} aria-label={voice.muted ? 'Unmute microphone' : 'Mute microphone'} className={voice.muted ? styles.active : ''}>
          {voice.muted ? <MicOff size={20} /> : <Mic size={20} />}
        </button>
        <button disabled={!voice.connected} onClick={voice.toggleDeafen} title={voice.deafened ? 'Undeafen' : 'Deafen'} aria-label={voice.deafened ? 'Undeafen' : 'Deafen'} className={voice.deafened ? styles.active : ''}>
          {voice.deafened ? <HeadphoneOff size={20} /> : <Headphones size={20} />}
        </button>
        <button disabled={!voice.connected} onClick={() => void voice.toggleVideo()} title={voice.video ? 'Turn camera off' : 'Turn camera on'} aria-label={voice.video ? 'Turn camera off' : 'Turn camera on'} className={voice.video ? styles.active : ''}>
          {voice.video ? <Video size={20} /> : <VideoOff size={20} />}
        </button>
        <button disabled={!voice.connected} onClick={() => void voice.toggleScreenShare()} title={voice.screenSharing ? 'Stop sharing screen' : 'Share screen'} aria-label={voice.screenSharing ? 'Stop sharing screen' : 'Share screen'} className={voice.screenSharing ? styles.active : ''}>
          <MonitorUp size={20} />
        </button>
        <button className={styles.disconnect} onClick={onLeave} title="Disconnect" aria-label="Disconnect"><PhoneOff size={20} /></button>
      </div>
    </section>
  );
}
