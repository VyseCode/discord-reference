'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { Room, LocalAudioTrack, LocalTrackPublication, RemoteParticipant } from 'livekit-client';
import type { VoicePeer } from './useVoice';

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

export function useSfuVoice({ socket, channelId, config, videoOnJoin }: {
  socket: Socket | null; channelId: string | null; config: SfuConfig | null; videoOnJoin: boolean;
}) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [state, setState] = useState<Flags>(initialFlags);
  const flags = useRef<Flags>(initialFlags());
  const roomRef = useRef<Room | null>(null);
  const camera = useRef<MediaStream | null>(null);
  const screen = useRef<MediaStream | null>(null);
  const joined = useRef(false);
  const customMic = useRef<LocalTrackPublication | null>(null);
  const customTrack = useRef<LocalAudioTrack | null>(null);
  const micResources = useRef<{ raw: MediaStream; context: AudioContext } | null>(null);
  const canPublish = !!config?.canPublish;

  const update = useCallback(() => {
    setState({ ...flags.current });
    if (joined.current) socket?.emit('voice:state', { ...flags.current });
  }, [socket]);

  const setMic = useCallback(async (enabled: boolean) => {
    const participant = roomRef.current?.localParticipant;
    if (!participant) return;
    if (customMic.current) {
      if (enabled) await customMic.current.unmute();
      else await customMic.current.mute();
    } else {
      const prefs = preferences();
      await participant.setMicrophoneEnabled(enabled, {
        deviceId: prefs.inputDeviceId && prefs.inputDeviceId !== 'default' ? prefs.inputDeviceId : undefined,
        echoCancellation: true, noiseSuppression: true,
      });
    }
  }, []);

  useEffect(() => {
    if (!socket || !channelId || !config) return;
    let disposed = false;
    let active = false;
    let generation = 0;
    let usedToken = false;
    const streams = new Map<string, MediaStream>();

    const release = () => {
      active = false;
      if (joined.current) socket.emit('voice:leave');
      joined.current = false;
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
      if (micResources.current) void micResources.current.context.close().catch(() => {});
      micResources.current = null;
      camera.current = screen.current = null;
      flags.current = initialFlags();
      streams.clear();
      setState(initialFlags());
      setConnected(false); setConnecting(false); setPeers([]);
      setLocalStream(null); setScreenStream(null);
    };

    const start = async () => {
      if (disposed || active || !socket.connected) return;
      active = true;
      const current = ++generation;
      setConnecting(true); setError(null);
      try {
        const { Room, RoomEvent, Track, LocalAudioTrack } = await import('livekit-client');
        if (disposed || current !== generation) return;
        // The UI renders MediaStreams directly, so visibility-based SDK
        // subscriptions cannot observe its video elements.
        const room = new Room({ adaptiveStream: false, dynacast: true });
        roomRef.current = room;

        const refreshPeers = () => {
          if (roomRef.current !== room) return;
          const next: VoicePeer[] = [];
          for (const participant of room.remoteParticipants.values()) {
            let stream = streams.get(participant.identity);
            if (!stream) { stream = new MediaStream(); streams.set(participant.identity, stream); }
            const publications = [...participant.trackPublications.values()];
            const audio = publications.filter(p => p.track?.mediaStreamTrack.kind === 'audio').map(p => p.track!.mediaStreamTrack);
            const video = publications.find(p => p.source === Track.Source.ScreenShare && p.track)?.track?.mediaStreamTrack
              || publications.find(p => p.source === Track.Source.Camera && p.track)?.track?.mediaStreamTrack;
            const wanted = [...audio, ...(video ? [video] : [])];
            for (const track of stream.getTracks()) if (!wanted.includes(track)) stream.removeTrack(track);
            for (const track of wanted) if (!stream.getTracks().includes(track)) stream.addTrack(track);
            next.push({
              socketId: participant.identity, userId: userId(participant), stream,
              muted: !participant.isMicrophoneEnabled, deafened: false,
              video: participant.isCameraEnabled, screenSharing: participant.isScreenShareEnabled,
            });
          }
          for (const id of streams.keys()) if (!room.remoteParticipants.has(id)) streams.delete(id);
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
          RoomEvent.TrackUnpublished, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted]) room.on(event, refreshPeers);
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
          socket.timeout(10000).emit('voice:join', { channelId }, (timeout: Error | null, response?: { ok: boolean; error?: string }) => {
            if (timeout || !response?.ok) reject(new Error(response?.error || 'Could not join voice.'));
            else resolve();
          });
        });
        if (disposed || current !== generation) { socket.emit('voice:leave'); return; }
        joined.current = true;
        if (canPublish) {
          try {
            const prefs = preferences();
            const volume = Math.max(0, Math.min(100, Number(prefs.inputVolume ?? 100)));
            if (volume !== 100 && typeof AudioContext !== 'undefined') {
              const raw = await navigator.mediaDevices.getUserMedia({
                audio: { deviceId: prefs.inputDeviceId && prefs.inputDeviceId !== 'default' ? { exact: prefs.inputDeviceId } : undefined, echoCancellation: true, noiseSuppression: true },
              });
              if (disposed || current !== generation) { raw.getTracks().forEach(t => t.stop()); return; }
              const context = new AudioContext();
              micResources.current = { raw, context };
              const gain = context.createGain();
              gain.gain.value = volume / 100;
              const dest = context.createMediaStreamDestination();
              context.createMediaStreamSource(raw).connect(gain).connect(dest);
              await context.resume();
              const track = new LocalAudioTrack(dest.stream.getAudioTracks()[0], undefined, true);
              customTrack.current = track;
              customMic.current = await room.localParticipant.publishTrack(track, { source: Track.Source.Microphone });
            } else await setMic(true);
          } catch (err) { flags.current.muted = true; setError(message(err)); }
          if (videoOnJoin) {
            try { await room.localParticipant.setCameraEnabled(true); }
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
    socket.on('connect', start); socket.on('disconnect', disconnect); socket.on('access:revoked', revoked);
    void start();
    return () => {
      disposed = true; generation++;
      socket.off('connect', start); socket.off('disconnect', disconnect); socket.off('access:revoked', revoked);
      release();
    };
  }, [socket, channelId, config, videoOnJoin, canPublish, setMic, update]);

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
    const participant = roomRef.current?.localParticipant;
    if (!participant) return;
    try {
      await participant.setCameraEnabled(!participant.isCameraEnabled);
      const { Track } = await import('livekit-client');
      const track = participant.getTrackPublication(Track.Source.Camera)?.track?.mediaStreamTrack;
      camera.current = track ? new MediaStream([track]) : null;
      flags.current.video = participant.isCameraEnabled; setError(null); update();
    } catch (err) { setError(message(err)); }
  }, [canPublish, update]);

  const toggleScreenShare = useCallback(async () => {
    if (!canPublish) { setError('You do not have permission to publish media in this channel.'); return; }
    const participant = roomRef.current?.localParticipant;
    if (!participant) return;
    try {
      await participant.setScreenShareEnabled(!participant.isScreenShareEnabled);
      const { Track } = await import('livekit-client');
      const track = participant.getTrackPublication(Track.Source.ScreenShare)?.track?.mediaStreamTrack;
      screen.current = track ? new MediaStream([track]) : null;
      setScreenStream(screen.current);
      flags.current.screenSharing = participant.isScreenShareEnabled; setError(null); update();
    } catch (err) { setError(message(err)); }
  }, [canPublish, update]);

  const leave = useCallback(() => { if (joined.current) socket?.emit('voice:leave'); }, [socket]);
  const retry = useCallback(() => {}, []);
  return {
    connected, connecting, error, peers, localStream, screenStream, ...state,
    toggleMute, toggleDeafen, toggleVideo, toggleScreenShare, leave, retry,
    getCameraStream: () => camera.current,
  };
}
