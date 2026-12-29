'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { Room, LocalAudioTrack, LocalTrackPublication, RemoteParticipant } from 'livekit-client';
import type { VoicePeer } from './useVoice';
import type { User } from './types';

export type SfuConfig = { mode: 'sfu'; url: string; token: string; canPublish: boolean };

type Flags = { muted: boolean; deafened: boolean; video: boolean; screenSharing: boolean };
const initialFlags = (): Flags => ({ muted: false, deafened: false, video: false, screenSharing: false });
function preferences(): { inputDeviceId?: string; inputVolume?: number } {
  try { return JSON.parse(localStorage.getItem('discord-voice-settings') || '{}') || {}; } catch { return {}; }
}
function message(error: unknown) {
  if (error instanceof DOMException && error.name === 'NotAllowedError') return 'Media permission was denied. Check your browser permissions.';
  return error instanceof Error ? error.message : 'Could not connect to voice.';
}
function userId(participant: RemoteParticipant) {
  // Identity is bound to the signed token and cannot be edited by a participant.
  return participant.identity.split(':')[0];
}

export function useSfuVoice({ socket, channelId, config, videoOnJoin, initialMuted = false, initialDeafened = false }: {
  socket: Socket | null; channelId: string | null; config: SfuConfig | null; videoOnJoin: boolean;
  initialMuted?: boolean; initialDeafened?: boolean;
}) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [state, setState] = useState<Flags>(initialFlags);
  const [speaking, setSpeaking] = useState(false);
  const flags = useRef<Flags>(initialFlags());
  const roomRef = useRef<Room | null>(null);
  const camera = useRef<MediaStream | null>(null);
  const screen = useRef<MediaStream | null>(null);
  const joined = useRef(false);
  const customMic = useRef<LocalTrackPublication | null>(null);
  const customTrack = useRef<LocalAudioTrack | null>(null);
  const micResources = useRef<{ raw: MediaStream; context?: AudioContext } | null>(null);
  const micWanted = useRef(false);
  const micQueue = useRef<Promise<void>>(Promise.resolve());
  const captures = useRef<Partial<Record<'camera' | 'screen', MediaStream>>>({});
  const mediaWanted = useRef({ camera: false, screen: false });
  const mediaQueues = useRef({ camera: Promise.resolve(), screen: Promise.resolve() });
  const canPublish = !!config?.canPublish;

  const update = useCallback(() => {
    setState({ ...flags.current });
    if (joined.current) socket?.emit('voice:state', { ...flags.current });
  }, [socket]);

  const setMic = useCallback((enabled: boolean): Promise<void> => {
    micWanted.current = enabled;
    // Stop transmission synchronously even if publishTrack is still awaiting
    // the server. A pending permission prompt must never undo a later mute.
    if (!enabled && customTrack.current) customTrack.current.mediaStreamTrack.enabled = false;
    const room = roomRef.current;
    const work = micQueue.current.catch(() => {}).then(async () => {
      if (!room || roomRef.current !== room) return;
      if (!micWanted.current) {
        if (customMic.current) await customMic.current.mute();
        return;
      }
      if (customMic.current && customTrack.current) {
        await customMic.current.unmute();
        customTrack.current.mediaStreamTrack.enabled = micWanted.current;
        if (!micWanted.current) await customMic.current.mute();
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Voice requires HTTPS or localhost.');
      const prefs = preferences();
      const raw = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: prefs.inputDeviceId && prefs.inputDeviceId !== 'default' ? { exact: prefs.inputDeviceId } : undefined, echoCancellation: true, noiseSuppression: true },
      });
      let context: AudioContext | undefined;
      let track: LocalAudioTrack | undefined;
      try {
        if (roomRef.current !== room || !micWanted.current) { raw.getTracks().forEach(t => t.stop()); return; }
        let mediaTrack = raw.getAudioTracks()[0];
        if (!mediaTrack) throw new Error('No microphone track was found.');
        const volume = Math.max(0, Math.min(100, Number(prefs.inputVolume ?? 100)));
        if (volume !== 100 && typeof AudioContext !== 'undefined') {
          context = new AudioContext();
          const gain = context.createGain();
          gain.gain.value = volume / 100;
          const dest = context.createMediaStreamDestination();
          context.createMediaStreamSource(raw).connect(gain).connect(dest);
          await context.resume();
          mediaTrack = dest.stream.getAudioTracks()[0];
        }
        const { LocalAudioTrack, Track } = await import('livekit-client');
        if (roomRef.current !== room || !micWanted.current) {
          mediaTrack.stop(); raw.getTracks().forEach(t => t.stop());
          if (context) void context.close().catch(() => {});
          return;
        }
        track = new LocalAudioTrack(mediaTrack, undefined, true);
        customTrack.current = track;
        micResources.current = { raw, context };
        const publication = await room.localParticipant.publishTrack(track, { source: Track.Source.Microphone });
        if (roomRef.current !== room) {
          track.stop(); raw.getTracks().forEach(t => t.stop());
          if (context) void context.close().catch(() => {});
          return;
        }
        customMic.current = publication;
        if (!micWanted.current) {
          track.mediaStreamTrack.enabled = false;
          await publication.mute();
        }
      } catch (error) {
        track?.stop(); raw.getTracks().forEach(t => t.stop());
        if (context) void context.close().catch(() => {});
        if (roomRef.current === room) { micResources.current = null; customTrack.current = null; customMic.current = null; }
        throw error;
      }
    });
    micQueue.current = work.catch(() => {});
    return work;
  }, []);

  const setVideoSource = useCallback((source: 'camera' | 'screen', enabled: boolean): Promise<void> => {
    if (!canPublish) return Promise.reject(new Error('You do not have permission to publish media in this channel.'));
    mediaWanted.current[source] = enabled;
    // Stop sending immediately, including while publication is in flight.
    if (!enabled) captures.current[source]?.getTracks().forEach(t => { t.enabled = false; });
    const room = roomRef.current;
    const work = mediaQueues.current[source].catch(() => {}).then(async () => {
      if (!room || roomRef.current !== room) return;
      const participant = room.localParticipant;
      const stop = async (stream: MediaStream) => {
        for (const track of stream.getTracks()) {
          track.onended = null; track.enabled = false;
          try { await participant.unpublishTrack(track, true); } catch { /* Already unpublished. */ }
          track.stop();
        }
        if (captures.current[source] === stream) delete captures.current[source];
      };
      const previous = captures.current[source];
      if (!mediaWanted.current[source]) {
        if (previous) await stop(previous);
        return;
      }
      if (previous) { previous.getTracks().forEach(t => { t.enabled = true; }); return; }
      if (!navigator.mediaDevices) throw new Error('Media sharing requires HTTPS or localhost.');
      const stream = source === 'camera'
        ? await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        : await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      if (roomRef.current !== room || !mediaWanted.current[source]) {
        stream.getTracks().forEach(t => t.stop()); return;
      }
      captures.current[source] = stream;
      try {
        const { Track } = await import('livekit-client');
        for (const track of stream.getTracks()) {
          if (roomRef.current !== room || !mediaWanted.current[source]) { await stop(stream); return; }
          const trackSource = source === 'camera' ? Track.Source.Camera
            : track.kind === 'audio' ? Track.Source.ScreenShareAudio : Track.Source.ScreenShare;
          await participant.publishTrack(track, { source: trackSource });
        }
        if (roomRef.current !== room || !mediaWanted.current[source]) { await stop(stream); return; }
        if (source === 'screen') {
          const videoTrack = stream.getVideoTracks()[0];
          if (videoTrack) videoTrack.onended = () => { void setVideoSource('screen', false).catch(() => {}); };
        }
      } catch (error) { await stop(stream); throw error; }
    });
    mediaQueues.current[source] = work.catch(() => {});
    return work;
  }, [canPublish]);

  useEffect(() => {
    if (!socket || !channelId || !config) return;
    let disposed = false;
    let active = false;
    let generation = 0;
    let usedToken = false;
    const streams = new Map<string, MediaStream>();
    const cameraStreams = new Map<string, MediaStream>();
    const screenStreams = new Map<string, MediaStream>();
    const users = new Map<string, User>();
    const rememberUser = (peer: Partial<VoicePeer>) => {
      if (peer.userId && peer.user?._id === peer.userId) users.set(peer.userId, peer.user);
    };
    const sourceStream = (cache: Map<string, MediaStream>, id: string, track?: MediaStreamTrack) => {
      if (!track) { cache.delete(id); return undefined; }
      let stream = cache.get(id);
      if (!stream || stream.getVideoTracks()[0] !== track) {
        stream = new MediaStream([track]);
        cache.set(id, stream);
      }
      return stream;
    };

    const release = () => {
      active = false;
      if (joined.current) socket.emit('voice:leave');
      joined.current = false;
      micWanted.current = false;
      micQueue.current = Promise.resolve();
      mediaWanted.current = { camera: false, screen: false };
      mediaQueues.current = { camera: Promise.resolve(), screen: Promise.resolve() };
      for (const capture of Object.values(captures.current)) capture?.getTracks().forEach(t => { t.onended = null; t.stop(); });
      captures.current = {};
      if (customTrack.current) customTrack.current.mediaStreamTrack.enabled = false;
      const room = roomRef.current;
      roomRef.current = null;
      if (room) {
        room.removeAllListeners();
        void room.disconnect(true).catch(() => {});
      }
      customTrack.current?.stop();
      customTrack.current = null;
      customMic.current = null;
      micResources.current?.raw.getTracks().forEach(track => track.stop());
      if (micResources.current?.context) void micResources.current.context.close().catch(() => {});
      micResources.current = null;
      camera.current = screen.current = null;
      flags.current = initialFlags();
      streams.clear(); cameraStreams.clear(); screenStreams.clear(); users.clear();
      setState(initialFlags());
      setConnected(false); setConnecting(false); setPeers([]); setSpeaking(false);
      setLocalStream(null); setScreenStream(null);
    };

    const start = async () => {
      if (disposed || active || !socket.connected) return;
      active = true;
      flags.current = { ...initialFlags(), muted: initialMuted || !canPublish, deafened: initialDeafened };
      setState({ ...flags.current });
      const current = ++generation;
      setConnecting(true); setError(null);
      try {
        const { Room, RoomEvent, Track } = await import('livekit-client');
        if (disposed || current !== generation) return;
        // The UI renders MediaStreams directly, so visibility-based SDK
        // subscriptions cannot observe its video elements.
        const room = new Room({ adaptiveStream: false, dynacast: true });
        roomRef.current = room;

        const refreshPeers = () => {
          if (roomRef.current !== room) return;
          setSpeaking(room.localParticipant.isSpeaking);
          const next: VoicePeer[] = [];
          for (const participant of room.remoteParticipants.values()) {
            let stream = streams.get(participant.identity);
            if (!stream) { stream = new MediaStream(); streams.set(participant.identity, stream); }
            const publications = [...participant.trackPublications.values()];
            const audio = publications.filter(p => p.track?.mediaStreamTrack.kind === 'audio').map(p => p.track!.mediaStreamTrack);
            const cameraTrack = publications.find(p => p.source === Track.Source.Camera && p.track && !p.isMuted)?.track?.mediaStreamTrack;
            const screenTrack = publications.find(p => p.source === Track.Source.ScreenShare && p.track && !p.isMuted)?.track?.mediaStreamTrack;
            // Playback must stay audio-only. Video elements render the separate
            // camera and screen tracks without duplicating audio.
            const wanted = audio;
            for (const track of stream.getTracks()) if (!wanted.includes(track)) stream.removeTrack(track);
            for (const track of wanted) if (!stream.getTracks().includes(track)) stream.addTrack(track);
            const id = userId(participant);
            next.push({
              socketId: participant.identity, userId: id, stream,
              cameraStream: sourceStream(cameraStreams, participant.identity, cameraTrack),
              screenStream: sourceStream(screenStreams, participant.identity, screenTrack),
              user: users.get(id),
              speaking: participant.isSpeaking,
              muted: !participant.isMicrophoneEnabled, deafened: false,
              video: participant.isCameraEnabled, screenSharing: participant.isScreenShareEnabled,
            });
          }
          for (const id of streams.keys()) if (!room.remoteParticipants.has(id)) {
            streams.delete(id); cameraStreams.delete(id); screenStreams.delete(id);
          }
          setPeers(next);
        };
        const refreshLocal = () => {
          if (roomRef.current !== room) return;
          const participant = room.localParticipant;
          const camTrack = participant.getTrackPublication(Track.Source.Camera)?.track?.mediaStreamTrack;
          const screenTrack = participant.getTrackPublication(Track.Source.ScreenShare)?.track?.mediaStreamTrack;
          const micTrack = participant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack;
          if (camera.current?.getVideoTracks()[0] !== camTrack) camera.current = camTrack ? new MediaStream([camTrack]) : null;
          if (screen.current?.getVideoTracks()[0] !== screenTrack) {
            screen.current = screenTrack ? new MediaStream([screenTrack]) : null;
            setScreenStream(screen.current);
          }
          if (micTrack) setLocalStream(new MediaStream([micTrack]));
          flags.current.video = participant.isCameraEnabled;
          flags.current.screenSharing = participant.isScreenShareEnabled;
          update();
        };
        for (const event of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected,
          RoomEvent.TrackSubscribed, RoomEvent.TrackUnsubscribed, RoomEvent.TrackPublished,
          RoomEvent.TrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.ActiveSpeakersChanged]) room.on(event, refreshPeers);
        room.on(RoomEvent.LocalTrackPublished, refreshLocal);
        room.on(RoomEvent.LocalTrackUnpublished, refreshLocal);
        room.on(RoomEvent.Disconnected, () => {
          if (roomRef.current !== room || disposed) return;
          generation++;
          release();
          setError('The voice server disconnected. Retry to reconnect.');
        });
        let token = config.token;
        if (usedToken) {
          const response = await fetch('/api/media/token', {
            method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ channelId }),
          });
          const renewed = await response.json();
          if (!response.ok || renewed.mode !== 'sfu') throw new Error(renewed.error || 'Could not renew voice access.');
          token = renewed.token;
        }
        usedToken = true;
        await room.connect(config.url, token, { autoSubscribe: true });
        if (disposed || current !== generation) { void room.disconnect(true); return; }
        await new Promise<void>((resolve, reject) => {
          socket.timeout(10000).emit('voice:join', { channelId }, (timeout: Error | null, response?: { ok: boolean; error?: string; peers?: VoicePeer[] }) => {
            if (timeout || !response?.ok) reject(new Error(response?.error || 'Could not join voice.'));
            else { response.peers?.forEach(rememberUser); resolve(); }
          });
        });
        if (disposed || current !== generation) { socket.emit('voice:leave'); return; }
        joined.current = true;
        if (canPublish) {
          // A muted/deafened join never publishes a microphone. Unmuting later
          // acquires it through setMic, including the configured input volume.
          if (!initialMuted && !initialDeafened) {
            try { await setMic(true); }
            catch (err) {
              if (disposed || current !== generation || roomRef.current !== room) return;
              flags.current.muted = true; setError(message(err));
            }
          }
          if (disposed || current !== generation || roomRef.current !== room) return;
          if (videoOnJoin) {
            try { await setVideoSource('camera', true); }
            catch (err) { setError(message(err)); }
          }
        } else flags.current.muted = true;
        if (disposed || current !== generation) return;
        refreshLocal(); refreshPeers();
        setConnected(true); setConnecting(false);
      } catch (err) {
        if (disposed || current !== generation) return;
        release(); setError(message(err));
      }
    };
    const disconnect = () => { generation++; release(); };
    const revoked = (event: { channelId: string }) => {
      if (event?.channelId !== channelId) return;
      generation++; release(); setError('Your access to this voice channel was removed.');
    };
    const peerUpdate = (peer: VoicePeer) => { rememberUser(peer); if (roomRef.current) {
      setPeers(current => current.map(p => p.userId === peer.userId && peer.user ? { ...p, user: peer.user } : p));
    }};
    socket.on('voice:peer-joined', peerUpdate); socket.on('voice:state', peerUpdate);
    socket.on('connect', start); socket.on('disconnect', disconnect); socket.on('access:revoked', revoked);
    void start();
    return () => {
      disposed = true; generation++;
      socket.off('voice:peer-joined', peerUpdate); socket.off('voice:state', peerUpdate);
      socket.off('connect', start); socket.off('disconnect', disconnect); socket.off('access:revoked', revoked);
      release();
    };
  }, [socket, channelId, config, videoOnJoin, canPublish, initialMuted, initialDeafened, setMic, setVideoSource, update]);

  const toggleMute = useCallback(async () => {
    if (!canPublish) { setError('You do not have permission to speak in this channel.'); return; }
    flags.current.muted = !flags.current.muted;
    try { await setMic(!flags.current.muted && !flags.current.deafened); setError(null); }
    catch (err) { flags.current.muted = true; setError(message(err)); }
    update();
  }, [canPublish, setMic, update]);

  const toggleDeafen = useCallback(async () => {
    flags.current.deafened = !flags.current.deafened;
    if (canPublish) {
      try { await setMic(!flags.current.muted && !flags.current.deafened); }
      catch (err) { setError(message(err)); }
    }
    update();
  }, [canPublish, setMic, update]);

  const toggleVideo = useCallback(async () => {
    if (!canPublish) { setError('You do not have permission to publish media in this channel.'); return; }
    if (!joined.current) return;
    try { await setVideoSource('camera', !mediaWanted.current.camera); setError(null); }
    catch (err) { mediaWanted.current.camera = !!captures.current.camera; setError(message(err)); }
  }, [canPublish, setVideoSource]);

  const toggleScreenShare = useCallback(async () => {
    if (!canPublish) { setError('You do not have permission to publish media in this channel.'); return; }
    if (!joined.current) return;
    try { await setVideoSource('screen', !mediaWanted.current.screen); setError(null); }
    catch (err) { mediaWanted.current.screen = !!captures.current.screen; setError(message(err)); }
  }, [canPublish, setVideoSource]);

  const leave = useCallback(() => { if (joined.current) socket?.emit('voice:leave'); }, [socket]);
  const retry = useCallback(() => {}, []);
  return {
    connected, connecting, error, peers, localStream, screenStream, speaking, ...state,
    toggleMute, toggleDeafen, toggleVideo, toggleScreenShare, leave, retry,
    getCameraStream: () => camera.current,
  };
}
