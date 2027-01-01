'use client';

import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type { VoiceActivity } from './types';

type Activities = Record<string, VoiceActivity>;
const empty: Activities = {};

export function useFriendVoiceActivity(socket: Socket | null): Activities {
  const [snapshot, setSnapshot] = useState<{ socket: Socket; activities: Activities } | null>(null);

  useEffect(() => {
    if (!socket) return;
    const connection = socket;
    let disposed = false;
    let generation = 0;
    let loading = false;
    let pending = false;
    let failed = 0;
    let scheduled: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;

    function load() {
      if (disposed || !connection.connected || loading || !pending) return;
      loading = true;
      pending = false;
      const request = ++generation;
      connection.timeout(8000).emit('voice:activity', {}, (error: Error | null, result?: { ok: boolean; activities?: Activities; retryAfter?: number }) => {
        if (disposed || request !== generation) return;
        loading = false;
        if (error || !result?.ok || !result.activities) {
          if (!result?.retryAfter) setSnapshot(null);
          if (++failed <= 3) retry = setTimeout(invalidate, result?.retryAfter ?? failed * 2000);
        } else {
          failed = 0;
          if (!pending) setSnapshot({ socket: connection, activities: result.activities });
        }
        if (pending) invalidate();
      });
    }

    function invalidate() {
      pending = true;
      clearTimeout(retry);
      if (loading || scheduled) return;
      scheduled = setTimeout(() => { scheduled = undefined; load(); }, 50);
    }

    function disconnect() {
      generation++;
      loading = false;
      pending = false;
      failed = 0;
      clearTimeout(scheduled);
      clearTimeout(retry);
      scheduled = undefined;
      setSnapshot(null);
    }

    socket.on('connect', invalidate);
    socket.on('voice:activity-changed', invalidate);
    socket.on('social:update', invalidate);
    socket.on('guild:channels-updated', invalidate);
    socket.on('voice:watch-ended', invalidate);
    socket.on('disconnect', disconnect);
    window.addEventListener('focus', invalidate);
    invalidate();
    return () => {
      disposed = true;
      clearTimeout(scheduled);
      clearTimeout(retry);
      socket.off('connect', invalidate);
      socket.off('voice:activity-changed', invalidate);
      socket.off('social:update', invalidate);
      socket.off('guild:channels-updated', invalidate);
      socket.off('voice:watch-ended', invalidate);
      socket.off('disconnect', disconnect);
      window.removeEventListener('focus', invalidate);
    };
  }, [socket]);

  return snapshot && snapshot.socket === socket ? snapshot.activities : empty;
}
