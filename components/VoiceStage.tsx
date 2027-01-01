'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AudioLines, Grid2X2, HeadphoneOff, Headphones, Maximize, Minimize, Mic, MicOff,
  Monitor, MonitorUp, PanelTopClose, PhoneOff, PictureInPicture2, Pin, PinOff,
  RotateCw, Video, VideoOff, Volume2,
} from 'lucide-react';
import { Avatar } from './Avatar';
import type { User } from '../lib/types';
import type { useVoice } from '../lib/useVoice';
import styles from './VoiceStage.module.css';

type Voice = ReturnType<typeof useVoice>;
type Tile = {
  id: string;
  name: string;
  user?: User;
  stream?: MediaStream | null;
  kind: 'person' | 'screen';
  muted?: boolean;
  speaking?: boolean;
  local?: boolean;
  mediaPending?: boolean;
};

function displayName(user?: User) {
  return user?.displayName || user?.username || 'Participant';
}

function VideoSurface({ stream, screen }: { stream: MediaStream; screen: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    void video.play().catch(() => {});
    return () => { video.srcObject = null; };
  }, [stream]);
  return <video ref={ref} className={screen ? styles.screenVideo : styles.cameraVideo} autoPlay playsInline muted />;
}

function StageTile({ tile, pinned, onPin, onFullscreen }: {
  tile: Tile; pinned: boolean; onPin: () => void; onFullscreen: (element: HTMLElement) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const doc = ref.current?.ownerDocument;
    if (!doc) return;
    const update = () => setExpanded(doc.fullscreenElement === ref.current);
    doc.addEventListener('fullscreenchange', update);
    return () => doc.removeEventListener('fullscreenchange', update);
  }, []);
  return <div ref={ref} className={[styles.tile, tile.kind === 'screen' ? styles.screenTile : styles.personTile,
    tile.speaking && !tile.muted ? styles.speaking : ''].join(' ')}>
    {tile.stream && (tile.kind === 'screen' || tile.kind === 'person')
      ? <VideoSurface stream={tile.stream} screen={tile.kind === 'screen'} />
      : tile.kind === 'screen'
        ? <div className={styles.mediaPending}><Monitor size={32}/><span>Connecting screen share…</span></div>
        : <><Avatar user={tile.user || { username: tile.name, _id: tile.id }} size={80} />
            {tile.mediaPending && <span className={styles.pendingCamera}>Connecting camera…</span>}</>}
    <div className={styles.tileLabel}>
      {tile.kind === 'screen' ? <Monitor size={15}/> : tile.muted ? <MicOff size={15}/> : tile.speaking ? <AudioLines size={15}/> : null}
      <span>{tile.name}{tile.kind === 'screen' ? ' · Screen' : ''}</span>
      {tile.local && <small>YOU</small>}
    </div>
    <div className={styles.tileActions}>
      <button type="button" onClick={onPin} aria-label={pinned ? 'Unpin ' + tile.name : 'Pin ' + tile.name + (tile.kind === 'screen' ? ' screen' : '')}
        title={pinned ? 'Unpin from focus' : 'Pin to focus'}>{pinned ? <PinOff size={16}/> : <Pin size={16}/>}</button>
      <button type="button" onClick={() => ref.current && onFullscreen(ref.current)} aria-label={(expanded ? 'Exit fullscreen ' : 'Fullscreen ') + tile.name + (tile.kind === 'screen' ? ' screen' : '')} title={expanded ? 'Exit fullscreen' : 'Fullscreen tile'}>{expanded ? <Minimize size={16}/> : <Maximize size={16}/>}</button>
    </div>
  </div>;
}

/** The stage is a normal flex child of the workspace and can also be popped out. */
export default function VoiceStage({ voice, currentUser, users, channelName, onLeave, onMinimize, visible = true }: {
  voice: Voice; currentUser: User; users: User[]; channelName: string; onLeave: () => void; onMinimize: () => void; visible?: boolean;
}) {
  const stage = useRef<HTMLElement>(null);
  const popupRef = useRef<Window | null>(null);
  const [popup, setPopup] = useState<Window | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [notice, setNotice] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);

  const tiles = useMemo<Tile[]>(() => {
    const result: Tile[] = [];
    result.push({
      id: 'local:person', name: 'You', user: currentUser, kind: 'person', local: true,
      stream: voice.video ? voice.getCameraStream() : null, muted: voice.muted || voice.deafened,
      speaking: voice.speaking, mediaPending: voice.video,
    });
    if (voice.screenSharing) result.push({
      id: 'local:screen', name: 'You', user: currentUser, kind: 'screen', local: true, stream: voice.screenStream,
    });
    for (const peer of voice.peers) {
      const user = users.find(u => u._id === peer.userId);
      const name = displayName(user);
      result.push({
        id: peer.socketId + ':person', name, user, kind: 'person',
        stream: peer.video ? peer.cameraStream : null, muted: peer.muted || peer.deafened, speaking: peer.speaking,
        mediaPending: peer.video,
      });
      if (peer.screenSharing) result.push({
        id: peer.socketId + ':screen', name, user, kind: 'screen', stream: peer.screenStream,
      });
    }
    return result;
  }, [currentUser, users, voice]);
  const selected = tiles.find(tile => tile.id === pinned);

  useEffect(() => {
    if (pinned && !selected) setPinned(null);
  }, [pinned, selected]);
  useEffect(() => {
    const doc = popup?.document || document;
    const update = () => setFullscreen(!!doc.fullscreenElement);
    doc.addEventListener('fullscreenchange', update);
    update();
    return () => doc.removeEventListener('fullscreenchange', update);
  }, [popup]);
  useEffect(() => {
    const blocked = (event: Event) => setAudioBlocked(Boolean((event as CustomEvent<number>).detail));
    window.addEventListener('cordspace:voice-audio-blocked', blocked);
    window.dispatchEvent(new Event('cordspace:query-voice-audio'));
    return () => window.removeEventListener('cordspace:voice-audio-blocked', blocked);
  }, []);
  useEffect(() => () => {
    const win = popupRef.current;
    popupRef.current = null;
    if (win && !win.closed) win.close();
  }, []);
  useEffect(() => {
    const win = popup;
    if (!win) return;
    const closed = () => { popupRef.current = null; setPopup(null); };
    win.addEventListener('beforeunload', closed);
    return () => win.removeEventListener('beforeunload', closed);
  }, [popup]);

  const toggleFullscreen = useCallback(async (element: HTMLElement) => {
    try {
      const doc = element.ownerDocument;
      if (doc.fullscreenElement === element) await doc.exitFullscreen();
      else if (element.requestFullscreen) await element.requestFullscreen();
      else throw new Error('Fullscreen is unavailable in this browser.');
      setNotice('');
    } catch {
      setNotice('Fullscreen is unavailable in this browser or was blocked.');
    }
  }, []);

  function popOut() {
    if (popupRef.current && !popupRef.current.closed) { popupRef.current.focus(); return; }
    const win = window.open('', '_blank', 'popup,width=1280,height=800');
    if (!win) { setNotice('Allow pop-ups to open the voice stage in a separate window.'); return; }
    try {
      const doc = win.document;
      doc.title = channelName + ' · Cordspace Voice';
      doc.documentElement.lang = document.documentElement.lang || 'en';
      for (const [key, value] of Object.entries(document.documentElement.dataset)) {
        if (value !== undefined) doc.documentElement.dataset[key] = value;
      }
      const base = doc.createElement('base');
      base.href = window.location.origin + '/';
      doc.head.appendChild(base);
      document.querySelectorAll('link[rel="stylesheet"], style').forEach(node => {
        const clone = node.cloneNode(true) as HTMLElement;
        if (node instanceof HTMLLinkElement) (clone as HTMLLinkElement).href = node.href;
        doc.head.appendChild(clone);
      });
      doc.body.style.margin = '0';
      doc.body.style.background = '#08090b';
      popupRef.current = win;
      setPopup(win);
      setNotice('');
    } catch {
      win.close();
      setNotice('Could not open the voice stage in a separate window.');
    }
  }
  function dock() {
    const win = popupRef.current;
    popupRef.current = null;
    setPopup(null);
    if (win && !win.closed) win.close();
  }
  function minimize() { dock(); onMinimize(); }
  function leave() { dock(); onLeave(); }

  const content = <section ref={stage} className={styles.stage} aria-label="Voice stage">
    <header className={styles.header}>
      <div className={styles.heading}><span className={styles.channelIcon}><Volume2 size={19}/></span>
        <div><strong>{channelName}</strong><small>{voice.connected ? (voice.peers.length + 1) + ' connected' : voice.connecting ? 'Connecting…' : 'Voice disconnected'}</small></div>
      </div>
      <div className={styles.headerActions}>
        {selected && <button type="button" onClick={() => setPinned(null)} title="Return to grid" aria-label="Return to grid"><Grid2X2 size={18}/></button>}
        {popup
          ? <button type="button" onClick={dock} title="Dock window" aria-label="Dock window"><PanelTopClose size={18}/></button>
          : <button type="button" onClick={popOut} title="Pop out voice stage" aria-label="Pop out voice stage"><PictureInPicture2 size={18}/></button>}
        <button type="button" onClick={() => stage.current && void toggleFullscreen(stage.current)}
          title={fullscreen ? 'Exit fullscreen' : 'Fullscreen stage'} aria-label={fullscreen ? 'Exit fullscreen' : 'Fullscreen stage'}>
          {fullscreen ? <Minimize size={18}/> : <Maximize size={18}/>}</button>
        <button type="button" onClick={minimize} title="Minimize voice stage" aria-label="Minimize voice stage"><PanelTopClose size={18}/></button>
      </div>
    </header>
    {(voice.error || notice) && <div className={styles.notice} role="alert">
      <span>{notice || voice.error}</span>
      {!voice.connected && !notice && <button type="button" onClick={voice.retry}><RotateCw size={14}/> Retry</button>}
      {notice && <button type="button" onClick={() => setNotice('')}>Dismiss</button>}
    </div>}
    {audioBlocked && <div className={styles.notice} role="status">
      <span>Audio playback was blocked by your browser.</span>
      <button type="button" onClick={() => window.dispatchEvent(new Event('cordspace:enable-voice-audio'))}><Volume2 size={15}/> Enable audio</button>
    </div>}
    <div className={styles.canvas}>
      {selected ? <div className={styles.focusLayout}>
        <div className={styles.focusMain}><StageTile tile={selected} pinned onPin={() => setPinned(null)} onFullscreen={el => void toggleFullscreen(el)}/></div>
        {tiles.length > 1 && <div className={styles.thumbnails}>
          {tiles.filter(t => t.id !== selected.id).map(tile => <button key={tile.id} type="button" className={styles.thumbnail}
            onClick={() => setPinned(tile.id)} title={'Focus ' + tile.name}>
            {tile.kind === 'screen' ? <Monitor size={22}/> : <Avatar user={tile.user || { username: tile.name, _id: tile.id }} size={32}/>}
            <span>{tile.name}{tile.kind === 'screen' ? ' · Screen' : ''}</span>
          </button>)}
        </div>}
      </div> : <div className={styles.grid} data-count={Math.min(tiles.length, 5)}>
        {tiles.map(tile => <StageTile key={tile.id} tile={tile} pinned={false}
          onPin={() => setPinned(tile.id)} onFullscreen={el => void toggleFullscreen(el)}/>)}
      </div>}
    </div>
    <footer className={styles.footer}>
      <div className={styles.controlGroup}>
        <button type="button" disabled={!voice.connected} onClick={voice.toggleMute} aria-pressed={voice.muted}
          title={voice.muted ? 'Unmute microphone' : 'Mute microphone'} aria-label={voice.muted ? 'Unmute microphone' : 'Mute microphone'}
          className={voice.muted ? styles.off : ''}>{voice.muted ? <MicOff size={21}/> : <Mic size={21}/>}</button>
        <button type="button" disabled={!voice.connected} onClick={voice.toggleDeafen} aria-pressed={voice.deafened}
          title={voice.deafened ? 'Undeafen' : 'Deafen'} aria-label={voice.deafened ? 'Undeafen' : 'Deafen'}
          className={voice.deafened ? styles.off : ''}>{voice.deafened ? <HeadphoneOff size={21}/> : <Headphones size={21}/>}</button>
      </div>
      <div className={styles.controlGroup}>
        <button type="button" disabled={!voice.connected} onClick={() => void voice.toggleVideo()} aria-pressed={voice.video}
          title={voice.video ? 'Turn camera off' : 'Turn camera on'} aria-label={voice.video ? 'Turn camera off' : 'Turn camera on'}
          className={voice.video ? styles.on : ''}>{voice.video ? <Video size={21}/> : <VideoOff size={21}/>}</button>
        <button type="button" disabled={!voice.connected} onClick={() => void voice.toggleScreenShare()} aria-pressed={voice.screenSharing}
          title={voice.screenSharing ? 'Stop sharing screen' : 'Share screen'} aria-label={voice.screenSharing ? 'Stop sharing screen' : 'Share screen'}
          className={voice.screenSharing ? styles.on : ''}><MonitorUp size={21}/></button>
      </div>
      <button type="button" className={styles.disconnect} onClick={leave} title="Disconnect" aria-label="Disconnect"><PhoneOff size={21}/></button>
    </footer>
  </section>;

  if (!visible && !popup) return null;
  if (popup) return <>
    <div className={styles.dockedPlaceholder}>
      <Monitor size={24}/><strong>Voice stage is in a separate window</strong>
      <button type="button" onClick={() => popupRef.current?.focus()}>Focus window</button>
      <button type="button" onClick={dock}>Dock stage</button>
    </div>
    {createPortal(<div className={styles.popout}>{content}</div>, popup.document.body)}
  </>;
  return content;
}
