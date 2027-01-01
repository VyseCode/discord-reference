'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { useSfuVoice, type SfuConfig } from './useSfuVoice';
import type { User } from './types';

export interface VoicePeer {
  socketId: string;
  userId: string;
  /** Stable audio-only stream for playback. */
  stream?: MediaStream;
  cameraStream?: MediaStream;
  screenStream?: MediaStream;
  speaking?: boolean;
  user?: User;
  muted?: boolean;
  deafened?: boolean;
  video?: boolean;
  screenSharing?: boolean;
}

type MediaSources = Record<string, 'camera' | 'screen'>;
type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; mediaSources?: MediaSources };
type PeerConnection = {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  settingAnswer: boolean;
  polite: boolean;
  candidates: RTCIceCandidateInit[];
  stream: MediaStream;
  cameraSender?: RTCRtpSender;
  screenSender?: RTCRtpSender;
  screenAudioSender?: RTCRtpSender;
  remoteSources: MediaSources;
  legacySources?: boolean;
  remoteFlags?: Partial<VoicePeer>;
  cameraStream?: MediaStream;
  screenStream?: MediaStream;
  sendDescription?: () => void;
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

function useMeshVoice({ socket, channelId, videoOnJoin = false, canPublish = true, initialMuted = false, initialDeafened = false }: {
  socket: Socket | null;
  channelId: string | null;
  videoOnJoin?: boolean;
  canPublish?: boolean;
  initialMuted?: boolean;
  initialDeafened?: boolean;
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
  const [speaking, setSpeaking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const connections = useRef(new Map<string, PeerConnection>());
  const local = useRef<MediaStream | null>(null);
  const screen = useRef<MediaStream | null>(null);
  const rawMic = useRef<MediaStream | null>(null);
  const micRequest = useRef<Promise<MediaStream> | null>(null);
  const micEpoch = useRef(0);
  const mediaWanted = useRef({ camera: false, screen: false });
  const mediaBusy = useRef({ camera: false, screen: false });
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

  const ensureMicrophone = useCallback(async (): Promise<MediaStream> => {
    if (!canPublish) throw new Error('You do not have permission to speak in this channel.');
    if (rawMic.current && local.current) return local.current;
    if (micRequest.current) return micRequest.current;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Voice requires HTTPS or localhost.');
    const epoch = micEpoch.current;
    const request = (async () => {
      const prefs = voicePreferences();
      const audio: MediaTrackConstraints = prefs.inputDeviceId && prefs.inputDeviceId !== 'default'
        ? { deviceId: { exact: prefs.inputDeviceId }, echoCancellation: true, noiseSuppression: true }
        : { echoCancellation: true, noiseSuppression: true };
      const raw = await navigator.mediaDevices.getUserMedia({ audio, video: false });
      if (epoch !== micEpoch.current || !active.current) {
        raw.getTracks().forEach(t => t.stop());
        throw new DOMException('Voice connection closed', 'AbortError');
      }
      rawMic.current = raw;
      let stream = raw;
      const volume = Math.max(0, Math.min(200, Number(prefs.inputVolume ?? 100)));
      if (volume !== 100 && typeof AudioContext !== 'undefined') {
        try {
          const context = new AudioContext();
          audioContext.current = context;
          const source = context.createMediaStreamSource(raw);
          const gain = context.createGain();
          gain.gain.value = volume / 100;
          const destination = context.createMediaStreamDestination();
          source.connect(gain).connect(destination);
          stream = destination.stream;
          void context.resume().catch(() => {});
        } catch { /* Fall back to the microphone track. */ }
      }
      // A permission prompt can outlive a mute or disconnect. Only attach
      // tracks with the latest desired state, never an initially live track.
      stream.getAudioTracks().forEach(track => { track.enabled = !flags.current.muted && !flags.current.deafened; });
      local.current = stream;
      setLocalStream(stream);
      for (const entry of connections.current.values()) {
        if (entry.pc.signalingState === 'closed') continue;
        for (const track of stream.getAudioTracks()) entry.pc.addTrack(track, stream);
      }
      return stream;
    })();
    micRequest.current = request;
    try { return await request; }
    finally { if (micRequest.current === request) micRequest.current = null; }
  }, [canPublish]);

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
      if (info) {
        existing.remoteFlags = { ...existing.remoteFlags, ...info };
        setPeers(current => current.map(peer => peer.socketId === id ? { ...peer, ...info } : peer));
      }
      return existing;
    }
    const pc = new RTCPeerConnection({ iceServers: iceServers() });
    const entry: PeerConnection = {
      pc, makingOffer: false, ignoreOffer: false, settingAnswer: false,
      polite: (socket?.id || '') > id, candidates: [], stream: new MediaStream(), remoteSources: {}, remoteFlags: info,
    };
    connections.current.set(id, entry);
    const stream = local.current;
    if (stream) for (const track of stream.getAudioTracks()) pc.addTrack(track, stream);
    const cam = camera.current;
    const display = screen.current;
    const cameraTrack = cam?.getVideoTracks()[0];
    const screenTrack = display?.getVideoTracks()[0];
    const screenAudio = display?.getAudioTracks()[0];
    if (cam && cameraTrack) entry.cameraSender = pc.addTrack(cameraTrack, cam);
    if (display && screenTrack) entry.screenSender = pc.addTrack(screenTrack, display);
    if (display && screenAudio) entry.screenAudioSender = pc.addTrack(screenAudio, display);
    const sendDescription = () => {
      const sources: MediaSources = {};
      for (const transceiver of pc.getTransceivers()) {
        if (transceiver.mid === null) continue;
        if (transceiver.sender === entry.cameraSender) sources[transceiver.mid] = 'camera';
        if (transceiver.sender === entry.screenSender) sources[transceiver.mid] = 'screen';
      }
      socket?.emit('voice:signal', {
        to: id, signal: { description: pc.localDescription?.toJSON(), mediaSources: sources }
      });
    };
    pc.onicecandidate = event => {
      if (event.candidate) socket?.emit('voice:signal', { to: id, signal: { candidate: event.candidate.toJSON() } });
    };
    pc.onnegotiationneeded = async () => {
      try {
        entry.makingOffer = true;
        await pc.setLocalDescription();
        sendDescription();
      } catch {
        // A simultaneous offer or disconnect can cancel negotiation.
      } finally { entry.makingOffer = false; }
    };
    pc.ontrack = event => {
      const track = event.track;
      const source = (event.transceiver.mid === null ? undefined : entry.remoteSources[event.transceiver.mid]) ||
        (entry.legacySources && entry.remoteFlags?.screenSharing ? 'screen' : undefined);
      if (track.kind === 'audio') {
        if (!entry.stream.getTracks().some(t => t.id === track.id)) entry.stream.addTrack(track);
      } else if (track.kind === 'video') {
        if (source === 'screen') entry.screenStream = new MediaStream([track]);
        else entry.cameraStream = new MediaStream([track]);
      }
      const publish = () => setPeers(current => current.map(peer => peer.socketId === id ? {
        ...peer, stream: entry.stream, cameraStream: entry.cameraStream, screenStream: entry.screenStream
      } : peer));
      track.onended = () => {
        if (track.kind === 'audio') entry.stream.removeTrack(track);
        if (entry.cameraStream?.getTracks().includes(track)) entry.cameraStream = undefined;
        if (entry.screenStream?.getTracks().includes(track)) entry.screenStream = undefined;
        publish();
      };
      publish();
    };
    entry.sendDescription = sendDescription;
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

  const replaceVideo = useCallback(async (source: 'camera' | 'screen', stream: MediaStream | null) => {
    const track = stream?.getVideoTracks()[0] || null;
    let failure: unknown;
    for (const entry of connections.current.values()) {
      if (entry.pc.connectionState === 'closed') continue;
      try {
        const key = source === 'camera' ? 'cameraSender' : 'screenSender';
        const sender = entry[key];
        if (sender) await sender.replaceTrack(track);
        else if (track && stream) entry[key] = entry.pc.addTrack(track, stream);
        if (source === 'screen') {
          const audio = stream?.getAudioTracks()[0] || null;
          if (entry.screenAudioSender) await entry.screenAudioSender.replaceTrack(audio);
          else if (audio && stream) entry.screenAudioSender = entry.pc.addTrack(audio, stream);
        }
      } catch (error) {
        // A peer can leave while replaceTrack is pending. Continue updating
        // the remaining peers and surface genuine publishing failures.
        if (entry.pc.signalingState !== 'closed') failure = error;
      }
    }
    if (failure) throw failure;
  }, []);

  const stopScreen = useCallback(async () => {
    mediaWanted.current.screen = false;
    const current = screen.current;
    screen.current = null;
    current?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    setScreenStream(null);
    flags.current.screenSharing = false;
    try { await replaceVideo('screen', null); }
    catch (err) { setError(mediaError(err)); }
    syncFlags();
  }, [replaceVideo, syncFlags]);

  useEffect(() => {
    if (!socket || !channelId) return;
    let disposed = false;
    let generation = 0;
    const release = () => {
      active.current = false;
      joined.current = false;
      micEpoch.current++;
      micRequest.current = null;
      mediaWanted.current = { camera: false, screen: false };
      mediaBusy.current = { camera: false, screen: false };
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
        flags.current.muted = initialMuted || !canPublish;
        flags.current.deafened = initialDeafened;
        syncFlags();
        const stream = canPublish && !initialMuted && !initialDeafened
          ? await ensureMicrophone() : new MediaStream();
        if (disposed || currentGeneration !== generation) { stream.getTracks().forEach(t => t.stop()); return; }
        local.current = stream;
        setLocalStream(stream);
        if (videoOnJoin && canPublish) {
          try {
            const cam = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
            if (disposed || currentGeneration !== generation) { cam.getTracks().forEach(t => t.stop()); return; }
            camera.current = cam;
            mediaWanted.current.camera = true;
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
      const entry = connections.current.get(state.socketId);
      if (entry) {
        entry.remoteFlags = { ...entry.remoteFlags, ...state };
        // Older clients send one video track and replace it with the screen
        // track while sharing. Keep their stream viewable during upgrades.
        if (entry.legacySources) {
          if (state.screenSharing && entry.cameraStream) {
            entry.screenStream = entry.cameraStream; entry.cameraStream = undefined;
          } else if (!state.screenSharing && entry.screenStream) {
            entry.cameraStream = entry.screenStream; entry.screenStream = undefined;
          }
        }
      }
      setPeers(current => current.map(peer => peer.socketId === state.socketId ? {
        ...peer, ...state, ...(entry?.legacySources ? {
          cameraStream: entry.cameraStream, screenStream: entry.screenStream
        } : {})
      } : peer));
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
          entry.legacySources = !incoming.mediaSources;
          if (incoming.mediaSources && typeof incoming.mediaSources === 'object') {
            entry.remoteSources = Object.fromEntries(Object.entries(incoming.mediaSources)
              .filter(([mid, source]) => /^\d{1,4}$/.test(mid) && (source === 'camera' || source === 'screen'))
              .slice(0, 8)) as MediaSources;
          }
          await pc.setRemoteDescription(description);
          entry.settingAnswer = false;
          for (const candidate of entry.candidates.splice(0)) {
            try { await pc.addIceCandidate(candidate); } catch { /* Stale ICE candidate. */ }
          }
          if (description.type === 'offer') {
            await pc.setLocalDescription();
            entry.sendDescription?.();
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
  }, [socket, channelId, videoOnJoin, canPublish, initialMuted, initialDeafened, attempt, closePeer, ensurePeer, ensureMicrophone, syncFlags]);

  // RTP audio levels are available in Chromium and most WebRTC implementations.
  // Fall back to energy deltas when audioLevel is absent.
  useEffect(() => {
    if (!connected) return;
    let disposed = false;
    let sampling = false;
    const levels = new Map<string, { energy: number; duration: number }>();
    const sample = async () => {
      if (sampling) return;
      sampling = true;
      try {
        const activity = new Map<string, boolean>();
        await Promise.all([...connections.current].map(async ([id, entry]) => {
          try {
            const report = await entry.pc.getStats();
            let level = 0;
            report.forEach(stat => {
              if (stat.type !== 'inbound-rtp' || (stat.kind || stat.mediaType) !== 'audio') return;
              if (typeof stat.audioLevel === 'number') level = Math.max(level, stat.audioLevel);
              else if (typeof stat.totalAudioEnergy === 'number' && typeof stat.totalSamplesDuration === 'number') {
                const key = id + ':' + stat.id;
                const previous = levels.get(key);
                if (previous) {
                  const duration = stat.totalSamplesDuration - previous.duration;
                  if (duration > 0) level = Math.max(level, Math.sqrt(Math.max(0, stat.totalAudioEnergy - previous.energy) / duration));
                }
                levels.set(key, { energy: stat.totalAudioEnergy, duration: stat.totalSamplesDuration });
              }
            });
            activity.set(id, level > 0.025);
          } catch { /* A peer may disconnect during getStats. */ }
        }));
        if (!disposed) setPeers(current => {
          let changed = false;
          const next = current.map(peer => {
            const speaking = !peer.muted && !!activity.get(peer.socketId);
            if (!!peer.speaking === speaking) return peer;
            changed = true; return { ...peer, speaking };
          });
          return changed ? next : current;
        });
      } finally { sampling = false; }
    };
    const timer = window.setInterval(() => void sample(), 600);
    return () => { disposed = true; window.clearInterval(timer); levels.clear(); };
  }, [connected]);

  useEffect(() => {
    if (!connected || !localStream?.getAudioTracks().length || muted || deafened || typeof AudioContext === 'undefined') {
      setSpeaking(false); return;
    }
    let context: AudioContext | undefined;
    let timer: number | undefined;
    try {
      context = new AudioContext();
      const source = context.createMediaStreamSource(localStream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      void context.resume().catch(() => {});
      timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += ((sample - 128) / 128) ** 2;
        setSpeaking(Math.sqrt(energy / samples.length) > 0.025);
      }, 200);
      return () => {
        window.clearInterval(timer);
        source.disconnect(); analyser.disconnect();
        void context?.close().catch(() => {});
      };
    } catch {
      if (timer !== undefined) window.clearInterval(timer);
      void context?.close().catch(() => {});
    }
  }, [connected, localStream, muted, deafened]);

  const toggleMute = useCallback(async () => {
    if (!canPublish) { setError('You do not have permission to speak in this channel.'); return; }
    if (!joined.current) return;
    flags.current.muted = !flags.current.muted;
    const epoch = micEpoch.current;
    local.current?.getAudioTracks().forEach(track => { track.enabled = !flags.current.muted && !flags.current.deafened; });
    syncFlags();
    if (flags.current.muted || flags.current.deafened) return;
    try {
      await ensureMicrophone();
      if (epoch !== micEpoch.current) return;
      local.current?.getAudioTracks().forEach(track => { track.enabled = !flags.current.muted && !flags.current.deafened; });
      setError(null);
    } catch (err) {
      if (epoch !== micEpoch.current) return;
      flags.current.muted = true; setError(mediaError(err)); syncFlags();
    }
  }, [canPublish, ensureMicrophone, syncFlags]);

  const toggleDeafen = useCallback(async () => {
    if (!joined.current) return;
    flags.current.deafened = !flags.current.deafened;
    const epoch = micEpoch.current;
    local.current?.getAudioTracks().forEach(track => { track.enabled = !flags.current.muted && !flags.current.deafened; });
    syncFlags();
    if (flags.current.deafened || flags.current.muted || !canPublish) return;
    try {
      await ensureMicrophone();
      if (epoch !== micEpoch.current) return;
      local.current?.getAudioTracks().forEach(track => { track.enabled = !flags.current.muted && !flags.current.deafened; });
      setError(null);
    } catch (err) {
      if (epoch !== micEpoch.current) return;
      flags.current.muted = true; setError(mediaError(err)); syncFlags();
    }
  }, [canPublish, ensureMicrophone, syncFlags]);

  const toggleVideo = useCallback(async () => {
    if (!canPublish) { setError('You do not have permission to publish media in this channel.'); return; }
    if (!joined.current) return;
    mediaWanted.current.camera = !mediaWanted.current.camera;
    if (mediaBusy.current.camera) return;
    mediaBusy.current.camera = true;
    const epoch = micEpoch.current;
    try {
      while (epoch === micEpoch.current && joined.current && mediaWanted.current.camera !== !!camera.current) {
        if (mediaWanted.current.camera) {
          const cam = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          if (epoch !== micEpoch.current || !joined.current || !mediaWanted.current.camera) {
            cam.getTracks().forEach(t => t.stop()); continue;
          }
          camera.current = cam;
          flags.current.video = true;
          await replaceVideo('camera', cam);
        } else {
          camera.current?.getTracks().forEach(t => t.stop());
          camera.current = null; flags.current.video = false;
          await replaceVideo('camera', null);
        }
        syncFlags();
      }
      if (epoch === micEpoch.current) setError(null);
    } catch (err) {
      if (epoch === micEpoch.current) { mediaWanted.current.camera = !!camera.current; setError(mediaError(err)); }
    } finally { if (epoch === micEpoch.current) mediaBusy.current.camera = false; }
  }, [canPublish, replaceVideo, syncFlags]);

  const toggleScreenShare = useCallback(async () => {
    if (!canPublish) { setError('You do not have permission to publish media in this channel.'); return; }
    if (!joined.current) return;
    mediaWanted.current.screen = !mediaWanted.current.screen;
    if (mediaBusy.current.screen) return;
    mediaBusy.current.screen = true;
    const epoch = micEpoch.current;
    try {
      while (epoch === micEpoch.current && joined.current && mediaWanted.current.screen !== !!screen.current) {
        if (mediaWanted.current.screen) {
          if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Screen sharing is unavailable in this browser.');
          const capture = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
          if (epoch !== micEpoch.current || !joined.current || !mediaWanted.current.screen) {
            capture.getTracks().forEach(t => t.stop()); continue;
          }
          screen.current = capture; setScreenStream(capture); flags.current.screenSharing = true;
          const track = capture.getVideoTracks()[0];
          if (track) track.onended = () => { void stopScreen(); };
          await replaceVideo('screen', capture);
        } else await stopScreen();
        syncFlags();
      }
      if (epoch === micEpoch.current) setError(null);
    } catch (err) {
      if (epoch === micEpoch.current) { mediaWanted.current.screen = !!screen.current; setError(mediaError(err)); }
    } finally { if (epoch === micEpoch.current) mediaBusy.current.screen = false; }
  }, [canPublish, replaceVideo, stopScreen, syncFlags]);

  const retry = useCallback(() => setAttempt(value => value + 1), []);
  const leave = useCallback(() => {
    if (joined.current) socket?.emit('voice:leave');
    // Parent should clear channelId to finish the call and release media.
  }, [socket]);

  return {
    connected, connecting, error, peers, localStream, screenStream,
    muted, deafened, video, screenSharing, speaking,
    toggleMute, toggleDeafen, toggleVideo, toggleScreenShare, retry, leave,
    getCameraStream: () => camera.current,
  };
}

type MediaConfig = { mode: 'mesh'; canPublish: boolean } | SfuConfig;

export function useVoice({ socket, channelId, videoOnJoin = false, initialMuted = false, initialDeafened = false }: {
  socket: Socket | null;
  channelId: string | null;
  videoOnJoin?: boolean;
  initialMuted?: boolean;
  initialDeafened?: boolean;
}) {
  // Snapshot sidebar preferences once per connection. Call controls change
  // the live state without tearing down and rejoining the room.
  const joinPreferences = useRef({ channelId, muted: initialMuted, deafened: initialDeafened });
  if (joinPreferences.current.channelId !== channelId) {
    joinPreferences.current = { channelId, muted: initialMuted, deafened: initialDeafened };
  }
  const join = joinPreferences.current;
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
  const mesh = useMeshVoice({ socket, channelId: current?.mode === 'mesh' ? channelId : null, videoOnJoin, canPublish: current?.mode === 'mesh' ? current.canPublish : false, initialMuted: join.muted, initialDeafened: join.deafened });
  const sfu = useSfuVoice({
    socket, channelId: current?.mode === 'sfu' ? channelId : null,
    config: current?.mode === 'sfu' ? current : null, videoOnJoin, initialMuted: join.muted, initialDeafened: join.deafened,
  });
  const voice = current?.mode === 'sfu' ? sfu : mesh;
  const retry = useCallback(() => setAttempt(value => value + 1), []);
  return { ...voice, error: configError || voice.error, connecting: !!channelId && !!socket && !current && !configError || voice.connecting, retry };
}
