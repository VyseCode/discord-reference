'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { PhoneCall, PhoneOff, Video, VideoOff } from 'lucide-react';
import type { User } from '../lib/types';
import { Avatar } from './Avatar';
import styles from './CallOverlay.module.css';

export type CallInfo = { callId: string; channelId: string; callerId: string; video: boolean };
type OutgoingCall = { callId: string; channelId: string; video: boolean };
export type CallConnection = { channelId: string; video: boolean };

export function useCalls({ socket, onConnect, onError }: {
  socket: Socket | null;
  onConnect: (call: CallConnection) => void;
  onError?: (message: string) => void;
}) {
  const [incoming, setIncoming] = useState<CallInfo | null>(null);
  const [outgoing, setOutgoing] = useState<OutgoingCall | null>(null);
  const incomingRef = useRef<CallInfo | null>(null);
  const outgoingRef = useRef<OutgoingCall | null>(null);
  const ringPending = useRef(false);
  const acceptPending = useRef(false);
  const earlyResult = useRef<{ callId: string; reason: string } | null>(null);
  const callbacks = useRef({ onConnect, onError });
  callbacks.current = { onConnect, onError };

  const updateIncoming = useCallback((value: CallInfo | null) => {
    incomingRef.current = value;
    setIncoming(value);
  }, []);
  const updateOutgoing = useCallback((value: OutgoingCall | null) => {
    outgoingRef.current = value;
    setOutgoing(value);
  }, []);

  useEffect(() => {
    if (!socket) return;
    const receive = (call: CallInfo) => {
      if (incomingRef.current || outgoingRef.current) {
        socket.emit('call:decline', { callId: call.callId });
        return;
      }
      updateIncoming(call);
    };
    const accepted = (event: { callId: string; channelId: string; calleeId: string }) => {
      // The server notifies every session of the callee. Keep the session
      // currently accepting open until its acknowledgement arrives.
      if (incomingRef.current?.callId === event.callId && !acceptPending.current) {
        updateIncoming(null);
      }
      const call = outgoingRef.current;
      if (!call && ringPending.current) earlyResult.current = { callId: event.callId, reason: 'accepted' };
      if (!call || call.callId !== event.callId) return;
      updateOutgoing(null);
      callbacks.current.onConnect({ channelId: call.channelId, video: call.video });
    };
    const ended = (event: { callId: string; reason: string }) => {
      if (!outgoingRef.current && ringPending.current) earlyResult.current = event;
      if (incomingRef.current?.callId === event.callId) updateIncoming(null);
      if (outgoingRef.current?.callId === event.callId) {
        updateOutgoing(null);
        if (event.reason === 'declined' || event.reason === 'timeout') {
          callbacks.current.onError?.(event.reason === 'declined' ? 'Call declined.' : 'Call was not answered.');
        }
      }
    };
    const disconnected = () => { updateIncoming(null); updateOutgoing(null); };
    socket.on('call:incoming', receive);
    socket.on('call:accepted', accepted);
    socket.on('call:ended', ended);
    socket.on('disconnect', disconnected);
    return () => {
      socket.off('call:incoming', receive);
      socket.off('call:accepted', accepted);
      socket.off('call:ended', ended);
      socket.off('disconnect', disconnected);
    };
  }, [socket, updateIncoming, updateOutgoing]);

  const request = useCallback((event: string, data: object): Promise<{ ok: boolean; callId?: string; error?: string }> => {
    if (!socket?.connected) return Promise.resolve({ ok: false, error: 'Realtime connection unavailable.' });
    return new Promise(resolve => {
      socket.timeout(10000).emit(event, data, (timeout: Error | null, response?: { ok: boolean; callId?: string; error?: string }) => {
        resolve(timeout || !response ? { ok: false, error: 'Call request timed out.' } : response);
      });
    });
  }, [socket]);

  const ring = useCallback(async (channelId: string, video = false) => {
    if (outgoingRef.current || incomingRef.current || ringPending.current) return false;
    ringPending.current = true;
    earlyResult.current = null;
    try {
      const result = await request('call:ring', { channelId, video });
      if (!result.ok || !result.callId) {
        callbacks.current.onError?.(result.error || 'Could not start call.');
        return false;
      }
      if (incomingRef.current) {
        socket?.emit('call:cancel', { callId: result.callId });
        return false;
      }
      const early = earlyResult.current as { callId: string; reason: string } | null;
      if (early?.callId === result.callId) {
        const reason = early.reason;
        if (reason === 'accepted') callbacks.current.onConnect({ channelId, video });
        else callbacks.current.onError?.(reason === 'declined' ? 'Call declined.' : 'Call ended.');
        return reason === 'accepted';
      }
      updateOutgoing({ callId: result.callId, channelId, video });
      return true;
    } finally {
      ringPending.current = false;
    }
  }, [request, socket, updateOutgoing]);

  const accept = useCallback(async () => {
    const call = incomingRef.current;
    if (!call || acceptPending.current) return;
    acceptPending.current = true;
    try {
      const result = await request('call:accept', { callId: call.callId });
      if (incomingRef.current?.callId !== call.callId) return;
      updateIncoming(null);
      if (result.ok) callbacks.current.onConnect({ channelId: call.channelId, video: call.video });
      else callbacks.current.onError?.(result.error || 'Could not accept call.');
    } finally {
      acceptPending.current = false;
    }
  }, [request, updateIncoming]);

  const decline = useCallback(() => {
    const call = incomingRef.current;
    if (call) socket?.emit('call:decline', { callId: call.callId });
    updateIncoming(null);
  }, [socket, updateIncoming]);

  const cancel = useCallback(() => {
    const call = outgoingRef.current;
    if (call) socket?.emit('call:cancel', { callId: call.callId });
    updateOutgoing(null);
  }, [socket, updateOutgoing]);

  return { incoming, outgoing, ring, accept, decline, cancel };
}

export default function CallOverlay({ calls, users = [] }: {
  calls: ReturnType<typeof useCalls>;
  users?: User[];
}) {
  const call = calls.incoming || calls.outgoing;
  if (!call) return null;
  const incoming = !!calls.incoming;
  const caller = calls.incoming ? users.find(user => user._id === calls.incoming?.callerId) : undefined;
  const title = incoming ? caller?.displayName || caller?.username || 'Someone' : 'Calling…';
  return (
    <div className={styles.overlay} role="dialog" aria-label={incoming ? 'Incoming call' : 'Outgoing call'}>
      <div className={styles.avatar}>
        {caller ? <Avatar user={caller} size={48} /> : <span className={styles.fallback}>{call.video ? <Video size={24} /> : <PhoneCall size={24} />}</span>}
      </div>
      <div className={styles.info}>
        <strong>{title}</strong>
        <span>{incoming ? `Incoming ${call.video ? 'video' : 'voice'} call` : `Ringing for ${call.video ? 'video' : 'voice'} call`}</span>
      </div>
      <div className={styles.actions}>
        {incoming && <button className={styles.accept} onClick={() => void calls.accept()} title="Accept call" aria-label="Accept call">{call.video ? <Video size={19} /> : <PhoneCall size={19} />}</button>}
        <button className={styles.decline} onClick={incoming ? calls.decline : calls.cancel} title={incoming ? 'Decline call' : 'Cancel call'} aria-label={incoming ? 'Decline call' : 'Cancel call'}>{call.video ? <VideoOff size={19} /> : <PhoneOff size={19} />}</button>
      </div>
    </div>
  );
}
