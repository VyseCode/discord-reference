'use client';

import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { VoiceRoster, VoiceRosterMember } from './voice-roster';

const emptyRoster: VoiceRoster = {};

/** Subscribe only to the currently viewed guild's authorized voice roster. */
export function useVoiceRoster(socket: Socket | null, guildId: string | null): VoiceRoster {
  const [snapshot, setSnapshot] = useState<{ socket: Socket; guildId: string; channels: VoiceRoster } | null>(null);
  useEffect(() => {
    setSnapshot(null);
    if (!socket || !guildId) return;
    const publish = (channels: VoiceRoster) => setSnapshot({ socket, guildId, channels });
    let live = true;
    let generation = 0;
    let ready = false;
    let watching = false;
    let endedWatch = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let allowed = new Set<string>();
    let pending: Record<string, VoiceRosterMember[]> = {};
    let pendingReset: VoiceRoster | null = null;

    const schedule = (delay: number) => {
      if (!live || endedWatch || timer || watching) return;
      timer = setTimeout(() => {
        timer = undefined;
        if (live && !endedWatch && socket.connected) watch();
      }, delay);
    };
    const watch = () => {
      if (!live || !socket.connected || watching) return;
      if (timer) { clearTimeout(timer); timer = undefined; }
      const current = ++generation;
      watching = true;
      endedWatch = false; pending = {}; pendingReset = null;
      socket.timeout(10000).emit('voice:watch', { guildId }, (
        timeout: Error | null, response?: { ok: boolean; channels?: VoiceRoster; error?: string }
      ) => {
        if (!live || current !== generation) return;
        watching = false;
        if (timeout || !response?.ok) {
          // A transient refresh failure does not invalidate an existing
          // subscription. Explicit rejections clear the previous roster.
          if (timeout || response?.error === 'Unable to load voice roster') {
            schedule(Math.min(15000, 1000 * 2 ** Math.min(failures++, 4)));
          } else {
            ready = false; allowed.clear();
            publish(emptyRoster);
          }
          return;
        }
        const resetDuringWatch = pendingReset !== null;
        const channels = pendingReset || response.channels || {};
        allowed = new Set(Object.keys(channels));
        const next = { ...channels };
        for (const [id, peers] of Object.entries(pending)) if (allowed.has(id)) next[id] = peers;
        ready = true; failures = 0;
        publish(next);
        pending = {}; pendingReset = null;
        // A reset and snapshot can race. Fetch again after the first ack so
        // both membership and permission changes converge on the latest state.
        if (resetDuringWatch) schedule(100);
      });
    };
    const update = (event: { guildId: string; channelId: string; peers: VoiceRosterMember[] }) => {
      if (!live || endedWatch || event.guildId !== guildId) return;
      if (watching) pending[event.channelId] = event.peers;
      if (!ready) return;
      if (!allowed.has(event.channelId)) {
        // A newly created channel may not be in the initial snapshot. Do not
        // trust a stale event after an ACL reset; recheck the authorized list.
        schedule(100); return;
      }
      setSnapshot(current => {
        const channels = current?.socket === socket && current.guildId === guildId ? current.channels : emptyRoster;
        return { socket, guildId, channels: { ...channels, [event.channelId]: event.peers } };
      });
    };
    const reset = (event: { guildId: string; channels: VoiceRoster }) => {
      if (!live || endedWatch || event.guildId !== guildId) return;
      const channels = event.channels || {};
      allowed = new Set(Object.keys(channels));
      // Drop revoked channels immediately, including during an in-flight watch.
      publish(channels);
      if (watching) { pendingReset = channels; pending = {}; }
    };
    const ended = (event: { guildId: string }) => {
      if (event.guildId !== guildId) return;
      generation++; ready = false; watching = false; endedWatch = true;
      pending = {}; pendingReset = null; allowed.clear(); publish(emptyRoster);
      if (timer) { clearTimeout(timer); timer = undefined; }
    };
    const disconnected = () => {
      generation++; ready = false; watching = false; pending = {}; pendingReset = null; allowed.clear(); publish(emptyRoster);
      if (timer) { clearTimeout(timer); timer = undefined; }
    };
    const refreshVisibleRoster = () => {
      if (document.visibilityState === 'visible') schedule(250);
    };
    document.addEventListener('visibilitychange', refreshVisibleRoster);
    window.addEventListener('focus', refreshVisibleRoster);
    socket.on('connect', watch);
    socket.on('disconnect', disconnected);
    socket.on('voice:roster', update);
    socket.on('voice:roster-reset', reset);
    socket.on('voice:watch-ended', ended);
    if (socket.connected) watch();
    return () => {
      live = false; generation++;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', refreshVisibleRoster);
      window.removeEventListener('focus', refreshVisibleRoster);
      socket.off('connect', watch); socket.off('disconnect', disconnected);
      socket.off('voice:roster', update); socket.off('voice:roster-reset', reset); socket.off('voice:watch-ended', ended);
      if (socket.connected) socket.emit('voice:unwatch', { guildId });
    };
  }, [socket, guildId]);
  return snapshot?.socket === socket && snapshot.guildId === guildId ? snapshot.channels : emptyRoster;
}
