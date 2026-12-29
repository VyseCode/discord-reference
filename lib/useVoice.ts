'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { useSfuVoice, type SfuConfig } from './useSfuVoice';

export interface VoicePeer {
  socketId: string;
  userId: string;
  stream?: MediaStream;
  muted?: boolean;
  deafened?: boolean;
  video?: boolean;
  screenSharing?: boolean;
}

type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
type PeerConnection = {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  settingAnswer: boolean;
  polite: boolean;
  candidates: RTCIceCandidateInit[];
  stream: MediaStream;
  videoSender?: RTCRtpSender;
};

type VoicePreferences = {
  inputDeviceId?: string;
  outputDeviceId?: string;
  inputVolume?: number;
  outputVolume?: number;
};

export function voicePreferences(): VoicePreferences {
  try {
    return JSON.parse(localStorage.getItem('discord-voice-settings') || '{}') || {};
  } catch {
    return {};
  }
}

function iceServers(): RTCIceServer[] {
  try {
    const configured = JSON.parse(process.env.NEXT_PUBLIC_ICE_SERVERS || 'null');
    if (Array.isArray(configured) && configured.length) return configured;
  } catch { /* Use the default STUN server. */ }
  return [{ urls: 'stun:stun.l.google.com:19302' }];
}

function mediaError(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError' || error.name === 'PermissionDeniedError') return 'Media permission was denied. Allow microphone or camera access in your browser settings and retry.';
    if (error.name === 'NotFoundError' || error.name === 'DevicesNotFoundError') return 'No matching media device was found.';
    if (error.name === 'NotReadableError') return 'The media device is already in use or unavailable.';
  }
  return error instanceof Error ? error.message : 'Could not access the media device.';
}

function useMeshVoice({ socket, channelId, videoOnJoin = false, canPublish = true }: {
  socket: Socket | null;
  channelId: string | null;
  videoOnJoin?: boolean;
  canPublish?: boolean;
}) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peers, setPeers] = useState<VoicePeer[]>([]);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [video, setVideo] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const connections = useRef(new Map<string, PeerConnection>());
  const local = useRef<MediaStream | null>(null);
  const screen = useRef<MediaStream | null>(null);
  const rawMic = useRef<MediaStream | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const camera = useRef<MediaStream | null>(null);
  const flags = useRef({ muted: false, deafened: false, video: false, screenSharing: false });
  const active = useRef(false);
  const joined = useRef(false);

  const announce = useCallback(() => {
    if (socket && joined.current) socket.emit('voice:state', { ...flags.current });
  }, [socket]);

  const syncFlags = useCallback(() => {
    setMuted(flags.current.muted);
    setDeafened(flags.current.deafened);
    setVideo(flags.current.video);
    setScreenSharing(flags.current.screenSharing);
    announce();
  }, [announce]);

  const closePeer = useCallback((id: string) => {
    const entry = connections.current.get(id);
    if (entry) {
      entry.pc.onicecandidate = null;
      entry.pc.onnegotiationneeded = null;
      entry.pc.ontrack = null;
      entry.pc.close();
      connections.current.delete(id);
    }
    setPeers(current => current.filter(peer => peer.socketId !== id));
  }, []);

  const ensurePeer = useCallback((id: string, info?: Partial<VoicePeer>) => {
    const existing = connections.current.get(id);
    if (existing) {
      if (info) setPeers(current => current.map(peer => peer.socketId === id ? { ...peer, ...info } : peer));
      return existing;
    }
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const entry: PeerConnection = {
      pc, makingOffer: false, ignoreOffer: false, settingAnswer: false,
      polite: (socket?.id || '') > id, candidates: [], stream: new MediaStream(),
    };
    connections.current.set(id, entry);
    const stream = local.current;
    if (stream) {
      for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
      const videoTrack = screen.current?.getVideoTracks()[0] || camera.current?.getVideoTracks()[0];
      if (videoTrack) entry.videoSender = pc.addTrack(videoTrack, stream);
    }
    pc.onicecandidate = event => {
      if (event.candidate) socket?.emit('voice:signal', { to: id, signal: { candidate: event.candidate.toJSON() } });
    };
    pc.onnegotiationneeded = async () => {
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        socket?.emit('voice:signal', { to: id, signal: { description: pc.localDescription?.toJSON() } });
      } catch {
        // A simultaneous offer or disconnect can cancel negotiation.
      } finally { entry.makingOffer = false; }
    };
    pc.ontrack = event => {
      if (!entry.stream.getTracks().some(track => track.id === event.track.id)) entry.stream.addTrack(event.track);
      event.track.onended = () => {
        entry.stream.removeTrack(event.track);
        setPeers(current => current.map(peer => peer.socketId === id ? { ...peer, stream: entry.stream } : peer));
      };
      setPeers(current => current.map(peer => peer.socketId === id ? { ...peer, stream: entry.stream } : peer));
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        try { pc.restartIce(); } catch { /* Connection already closed. */ }
      }
    };
    setPeers(current => current.some(peer => peer.socketId === id) ? current : [...current, {
      socketId: id, userId: info?.userId || '', ...info,
    }]);
    return entry;
  }, [socket]);

  const replaceVideo = useCallback(async (track: MediaStreamTrack | null) => {
    for (const entry of connections.current.values()) {
      if (entry.videoSender) await entry.videoSender.replaceTrack(track);
      else if (track && local.current) entry.videoSender = entry.pc.addTrack(track, local.current);
    }
  }, []);

  const stopScreen = useCallback(async () => {
    const current = screen.current;
    screen.current = null;
    current?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    setScreenStream(null);
    flags.current.screenSharing = false;
    await replaceVideo(camera.current?.getVideoTracks()[0] || null);
    syncFlags();
  }, [replaceVideo, syncFlags]);

  useEffect(() => {
    if (!socket || !channelId) return;
    let disposed = false;
    let generation = 0;
    const release = () => {
      active.current = false;
      joined.current = false;
      for (const id of [...connections.current.keys()]) closePeer(id);
      local.current?.getTracks().forEach(track => track.stop());
      rawMic.current?.getTracks().forEach(track => track.stop());
      camera.current?.getTracks().forEach(track => track.stop());
      screen.current?.getTracks().forEach(track => { track.onended = null; track.stop(); });
      void audioContext.current?.close().catch(() => {});
      local.current = rawMic.current = camera.current = screen.current = null;
      audioContext.current = null;
      flags.current = { muted: false, deafened: false, video: false, screenSharing: false };
      setLocalStream(null);
      setScreenStream(null);
      setConnected(false);
      setConnecting(false);
      setPeers([]);
      setMuted(false); setDeafened(false); setVideo(false); setScreenSharing(false);
    };
    const start = async () => {
      if (disposed || active.current || !socket.connected) return;
      active.current = true;
      const currentGeneration = ++generation;
      setConnecting(true);
      setError(null);
      try {
        if (canPublish && !navigator.mediaDevices?.getUserMedia) throw new Error('Voice requires a secure browser context (HTTPS or localhost).');
        const prefs = voicePreferences();
        const audio: MediaTrackConstraints | boolean = prefs.inputDeviceId && prefs.inputDeviceId !== 'default'
          ? { deviceId: { exact: prefs.inputDeviceId }, echoCancellation: true, noiseSuppression: true }
          : { echoCancellation: true, noiseSuppression: true };
        const mic = canPublish ? await navigator.mediaDevices.getUserMedia({ audio, video: false }) : new MediaStream();
        flags.current.muted = !canPublish;
        if (disposed || currentGeneration !== generation) { mic.getTracks().forEach(t => t.stop()); return; }
        rawMic.current = mic;
        let stream = mic;
        const volume = Math.max(0, Math.min(200, Number(prefs.inputVolume ?? 100)));
        if (volume !== 100 && typeof AudioContext !== 'undefined') {
          try {
            const context = new AudioContext();
            audioContext.current = context;
            const source = context.createMediaStreamSource(mic);
            const gain = context.createGain();
            gain.gain.value = volume / 100;
            const destination = context.createMediaStreamDestination();
            source.connect(gain).connect(destination);
            stream = destination.stream;
            void context.resume().catch(() => {});
          } catch { /* Fall back to the microphone track. */ }
        }
        local.current = stream;
        setLocalStream(stream);
        if (videoOnJoin && canPublish) {
          try {
            const cam = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            if (disposed || currentGeneration !== generation) { cam.getTracks().forEach(t => t.stop()); return; }
            camera.current = cam;
            flags.current.video = true;
          } catch (err) { if (!disposed) setError(mediaError(err)); }
        }
        if (disposed || currentGeneration !== generation) return;
        socket.timeout(10000).emit('voice:join', { channelId }, (timeout: Error | null, response?: { ok: boolean; peers?: VoicePeer[]; error?: string }) => {
          if (disposed || currentGeneration !== generation) return;
          if (timeout || !response?.ok) {
            setError(response?.error || 'Could not join the voice channel.');
            release();
            return;
          }
          joined.current = true;
          setConnected(true);
          setConnecting(false);
          syncFlags();
          for (const peer of response.peers || []) ensurePeer(peer.socketId, peer);
        });
      } catch (err) {
        if (disposed || currentGeneration !== generation) return;
        setError(mediaError(err));
        release();
      }
    };
    const disconnect = () => { generation++; release(); };
    const revoked = (event: { channelId: string }) => {
      if (event?.channelId !== channelId) return;
      generation++;
      release();
      setError('Your access to this voice channel was removed.');
    };
    const peerJoined = (peer: VoicePeer) => { if (active.current) ensurePeer(peer.socketId, peer); };
    const peerLeft = (peer: { socketId: string }) => closePeer(peer.socketId);
    const peerState = (state: Partial<VoicePeer> & { socketId: string }) => {
      setPeers(current => current.map(peer => peer.socketId === state.socketId ? { ...peer, ...state } : peer));
    };
    const signal = async ({ from, signal: incoming }: { from: string; signal: Signal }) => {
      if (!active.current || !incoming) return;
      const entry = ensurePeer(from);
      const pc = entry.pc;
      try {
        if (incoming.description) {
          const description = incoming.description;
          const readyForOffer = !entry.makingOffer && (pc.signalingState === 'stable' || entry.settingAnswer);
          const collision = description.type === 'offer' && !readyForOffer;
          entry.ignoreOffer = !entry.polite && collision;
          if (entry.ignoreOffer) return;
          entry.settingAnswer = description.type === 'answer';
          await pc.setRemoteDescription(description);
          entry.settingAnswer = false;
          for (const candidate of entry.candidates.splice(0)) {
            try { await pc.addIceCandidate(candidate); } catch { /* Stale ICE candidate. */ }
          }
          if (description.type === 'offer') {
            await pc.setLocalDescription();
            socket.emit('voice:signal', { to: from, signal: { description: pc.localDescription?.toJSON() } });
          }
        } else if (incoming.candidate && !entry.ignoreOffer) {
          if (pc.remoteDescription) await pc.addIceCandidate(incoming.candidate);
          else entry.candidates.push(incoming.candidate);
        }
      } catch {
        entry.settingAnswer = false;
      }
    };
    socket.on('connect', start);
    socket.on('disconnect', disconnect);
    socket.on('access:revoked', revoked);
    socket.on('voice:peer-joined', peerJoined);
    socket.on('voice:peer-left', peerLeft);
    socket.on('voice:state', peerState);
    socket.on('voice:signal', signal);
    void start();
    return () => {
      disposed = true;
      generation++;
      socket.off('connect', start); socket.off('disconnect', disconnect);
      socket.off('access:revoked', revoked);
      socket.off('voice:peer-joined', peerJoined); socket.off('voice:peer-left', peerLeft);
      socket.off('voice:state', peerState); socket.off('voice:signal', signal);
      if (joined.current) socket.emit('voice:leave');
      release();
    };
  }, [socket, channelId, videoOnJoin, canPublish, attempt, closePeer, ensurePeer, syncFlags]);

  const toggleMute = useCallback(() => {
    if (!canPublish) { setError('You do not have permission to speak in this channel.'); return; }
    flags.current.muted = !flags.current.muted;
    const enabled = !flags.current.muted && !flags.current.deafened;
    local.current?.getAudioTracks().forEach(track => { track.enabled = enabled; });
    syncFlags();
  }, [canPublish, syncFlags]);

  const toggleDeafen = useCallback(() => {
    flags.current.deafened = !flags.current.deafened;
    const enabled = !flags.current.muted && !flags.current.deafened;
    local.current?.getAudioTracks().forEach(track => { track.enabled = enabled; });
    syncFlags();
  }, [syncFlags]);

  const toggleVideo = useCallback(async () => {
    if (!canPublish) { setError('You do not have permission to publish media in this channel.'); return; }
    if (!joined.current) return;
    try {
      if (camera.current) {
        camera.current.getTracks().forEach(track => track.stop());
        camera.current = null;
        flags.current.video = false;
      } else {
        const cam = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        if (!joined.current) { cam.getTracks().forEach(t => t.stop()); return; }
        camera.current = cam;
        flags.current.video = true;
      }
      if (!screen.current) await replaceVideo(camera.current?.getVideoTracks()[0] || null);
      setError(null);
      syncFlags();
    } catch (err) { setError(mediaError(err)); }
  }, [canPublish, replaceVideo, syncFlags]);

  const toggleScreenShare = useCallback(async () => {
    if (!canPublish) { setError('You do not have permission to publish media in this channel.'); return; }
    if (!joined.current) return;
    try {
      if (screen.current) { await stopScreen(); return; }
      if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Screen sharing is unavailable in this browser.');
      const capture = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      if (!joined.current) { capture.getTracks().forEach(t => t.stop()); return; }
      screen.current = capture;
      setScreenStream(capture);
      flags.current.screenSharing = true;
      const track = capture.getVideoTracks()[0];
      track.onended = () => { void stopScreen(); };
      await replaceVideo(track);
      setError(null);
      syncFlags();
    } catch (err) { setError(mediaError(err)); }
  }, [canPublish, replaceVideo, stopScreen, syncFlags]);

  const retry = useCallback(() => setAttempt(value => value + 1), []);
  const leave = useCallback(() => {
    if (joined.current) socket?.emit('voice:leave');
    // Parent should clear channelId to finish the call and release media.
  }, [socket]);

  return {
    connected, connecting, error, peers, localStream, screenStream,
    muted, deafened, video, screenSharing,
    toggleMute, toggleDeafen, toggleVideo, toggleScreenShare, retry, leave,
    getCameraStream: () => camera.current,
  };
}

type MediaConfig = { mode: 'mesh'; canPublish: boolean } | SfuConfig;

export function useVoice({ socket, channelId, videoOnJoin = false }: {
  socket: Socket | null;
  channelId: string | null;
  videoOnJoin?: boolean;
}) {
  const [config, setConfig] = useState<{ channelId: string; attempt: number; value: MediaConfig } | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!channelId || !socket) return;
    const controller = new AbortController();
    setConfig(null);
    setConfigError(null);
    void fetch('/api/media/token', {
      method: 'POST', credentials: 'same-origin', signal: controller.signal,
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channelId }),
    }).then(async response => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not join voice.');
      if (data.mode !== 'mesh' && data.mode !== 'sfu') throw new Error('Invalid voice configuration.');
      if (!controller.signal.aborted) setConfig({ channelId, attempt, value: data });
    }).catch(error => {
      if (!controller.signal.aborted) setConfigError(error instanceof Error ? error.message : 'Could not join voice.');
    });
    return () => controller.abort();
  }, [channelId, socket, attempt]);
  const current = config?.channelId === channelId && config?.attempt === attempt ? config.value : null;
  const mesh = useMeshVoice({ socket, channelId: current?.mode === 'mesh' ? channelId : null, videoOnJoin, canPublish: current?.mode === 'mesh' ? current.canPublish : false });
  const sfu = useSfuVoice({
    socket, channelId: current?.mode === 'sfu' ? channelId : null,
    config: current?.mode === 'sfu' ? current : null, videoOnJoin,
  });
  const voice = current?.mode === 'sfu' ? sfu : mesh;
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return { ...voice, error: configError || voice.error, connecting: !!channelId && !!socket && !current && !configError || voice.connecting, retry };
}
