'use client';

import { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { voicePreferences, type VoicePeer } from '../lib/useVoice';
import styles from './VoiceAudio.module.css';

/** Audio stays mounted when the stage is minimized or moved to a window. */
export default function VoiceAudio({ peers, deafened }: { peers: VoicePeer[]; deafened: boolean }) {
  const elements = useRef(new Map<string, HTMLAudioElement>());
  const blockedIds = useRef(new Set<string>());
  const [blocked, setBlocked] = useState(false);

  function report(id: string, value: boolean) {
    if (value) blockedIds.current.add(id);
    else blockedIds.current.delete(id);
    setBlocked(blockedIds.current.size > 0);
  }
  function enable() {
    for (const [id, element] of elements.current) {
      if (!element.srcObject) continue;
      // Call play during the click gesture, before yielding to the browser.
      void element.play().then(() => report(id, false)).catch(() => report(id, true));
    }
  }
  useEffect(() => {
    const publish = () => window.dispatchEvent(new CustomEvent('cordspace:voice-audio-blocked', { detail: blocked ? 1 : 0 }));
    publish();
    window.addEventListener('cordspace:query-voice-audio', publish);
    return () => window.removeEventListener('cordspace:query-voice-audio', publish);
  }, [blocked]);
  useEffect(() => {
    window.addEventListener('cordspace:enable-voice-audio', enable);
    return () => window.removeEventListener('cordspace:enable-voice-audio', enable);
  });
  return <>
    {peers.map(peer => <PeerAudio key={peer.socketId} peerId={peer.socketId} stream={peer.stream} muted={deafened}
      register={(id, element) => { if (element) elements.current.set(id, element); else elements.current.delete(id); }}
      report={report}/>)}
    {blocked && !deafened && <button className={styles.enable} type="button" onClick={enable}><Volume2 size={16}/> Enable voice audio</button>}
  </>;
}

type AudioCallbacks = {
  register: (id: string, element: HTMLAudioElement | null) => void;
  report: (id: string, blocked: boolean) => void;
};

function PeerAudio({ peerId, stream, muted, register, report }: AudioCallbacks & {
  peerId: string; stream?: MediaStream; muted: boolean;
}) {
  const [tracks, setTracks] = useState<MediaStreamTrack[]>([]);
  // Some browsers do not dispatch addtrack for a script's addTrack() call.
  // The voice hook also publishes a new peer snapshot when tracks change.
  const trackSignature = stream?.getAudioTracks().map(track => track.id).join(':') || '';
  useEffect(() => {
    if (!stream) { setTracks([]); return; }
    const listeners = new Set<MediaStreamTrack>();
    const sync = () => {
      const next = stream.getAudioTracks().filter(track => track.readyState === 'live');
      for (const track of listeners) {
        if (!next.includes(track)) { track.removeEventListener('ended', sync); listeners.delete(track); }
      }
      for (const track of next) {
        if (!listeners.has(track)) { listeners.add(track); track.addEventListener('ended', sync); }
      }
      setTracks(old => old.length === next.length && old.every((track, i) => track === next[i]) ? old : next);
    };
    stream.addEventListener('addtrack', sync);
    stream.addEventListener('removetrack', sync);
    sync();
    return () => {
      stream.removeEventListener('addtrack', sync);
      stream.removeEventListener('removetrack', sync);
      for (const track of listeners) track.removeEventListener('ended', sync);
    };
  }, [stream, trackSignature]);
  // Separate elements preserve both microphone and screen-share audio.
  return <>{tracks.map(track => <TrackAudio key={track.id} id={peerId + '/' + track.id}
    track={track} muted={muted} register={register} report={report}/>)}</>;
}

function TrackAudio({ id, track, muted, register, report }: AudioCallbacks & {
  id: string; track: MediaStreamTrack; muted: boolean;
}) {
  const ref = useRef<HTMLAudioElement>(null);
  const callbacks = useRef({ register, report });
  callbacks.current = { register, report };
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    callbacks.current.register(id, element);
    element.srcObject = new MediaStream([track]);
    return () => {
      element.srcObject = null;
      callbacks.current.register(id, null);
      callbacks.current.report(id, false);
    };
  }, [id, track]);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let live = true;
    if (muted) callbacks.current.report(id, false);
    else void element.play().then(() => { if (live) callbacks.current.report(id, false); })
      .catch(() => { if (live) callbacks.current.report(id, true); });
    return () => { live = false; };
  }, [id, track, muted]);
  useEffect(() => {
    const apply = () => {
      const element = ref.current;
      if (!element) return;
      const prefs = voicePreferences();
      element.volume = Math.max(0, Math.min(1, Number(prefs.outputVolume ?? 100) / 100));
      const sink = element as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void>; sinkId?: string };
      const id = prefs.outputDeviceId || 'default';
      if (sink.setSinkId && sink.sinkId !== id) void sink.setSinkId(id).catch(() => {});
    };
    apply();
    window.addEventListener('storage', apply);
    return () => window.removeEventListener('storage', apply);
  });
  return <audio ref={ref} autoPlay muted={muted} className={styles.audio} aria-hidden="true"/>;
}
