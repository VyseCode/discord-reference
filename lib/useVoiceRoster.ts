'use client';

import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { VoiceRoster, VoiceRosterMember } from './voice-roster';

/** Subscribe only to the currently viewed guild's authorized voice roster. */
export function useVoiceRoster(socket: Socket | null, guildId: string | null): VoiceRoster {
  const [roster, setRoster] = useState<VoiceRoster>({});
  useEffect(() => {
    setRoster({});
    if (!socket || !guildId) return;
    let live = true;
    let generation = 0;
    let ready = false;
    let pending: Record<string, VoiceRosterMember[]> = {};
    let pendingReset: VoiceRoster | null = null;
    const watch = () => {
      const current = ++generation;
      ready = false; pending = {}; pendingReset = null;
      socket.timeout(10000).emit('voice:watch', { guildId }, (
        timeout: Error | null, response?: { ok: boolean; channels?: VoiceRoster }
      ) => {
        if (!live || current !== generation) return;
        if (timeout || !response?.ok) { setRoster({}); return; }
        ready = true;
        setRoster({ ...(pendingReset || response.channels || {}), ...pending });
        pending = {}; pendingReset = null;
      });
    };
    const update = (event: { guildId: string; channelId: string; peers: VoiceRosterMember[] }) => {
      if (!live || event.guildId !== guildId) return;
      if (!ready) { pending[event.channelId] = event.peers; return; }
      setRoster(current => ({ ...current, [event.channelId]: event.peers }));
    };
    const reset = (event: { guildId: string; channels: VoiceRoster }) => {
      if (!live || event.guildId !== guildId) return;
      if (!ready) { pendingReset = event.channels || {}; pending = {}; }
      else setRoster(event.channels || {});
    };
    const ended = (event: { guildId: string }) => {
      if (event.guildId !== guildId) return;
      generation++; ready = false; pending = {}; pendingReset = null; setRoster({});
    };
    const disconnected = () => { generation++; ready = false; pending = {}; pendingReset = null; setRoster({}); };
    socket.on('connect', watch);
    socket.on('disconnect', disconnected);
    socket.on('voice:roster', update);
    socket.on('voice:roster-reset', reset);
    socket.on('voice:watch-ended', ended);
    if (socket.connected) watch();
    return () => {
      live = false; generation++;
      socket.off('connect', watch); socket.off('disconnect', disconnected);
      socket.off('voice:roster', update); socket.off('voice:roster-reset', reset); socket.off('voice:watch-ended', ended);
      if (socket.connected) socket.emit('voice:unwatch', { guildId });
    };
  }, [socket, guildId]);
  return roster;
}
