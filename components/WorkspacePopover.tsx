'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Bell, CheckCheck, Pin, Trash2, X } from 'lucide-react';
import { api } from '../lib/api';
import type { Channel, Message } from '../lib/types';
import styles from './WorkspacePopover.module.css';

type NotificationItem = {
  _id: string;
  channelId: string;
  messageId?: string;
  type: string;
  read: boolean;
  createdAt: string;
};

type Props = {
  kind: 'pins' | 'notifications';
  channel: Channel | null;
  onClose: () => void;
  onSelect: (channelId: string, messageId?: string) => void;
  onRefresh: () => Promise<void>;
};

/** Contextual workspace panels keep the current channel and URL intact. */
export default function WorkspacePopover({ kind, channel, onClose, onSelect, onRefresh }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      if (kind === 'pins') {
        if (!channel) { setMessages([]); return; }
        const data = await api<{ messages: Message[] }>('/channels/' + encodeURIComponent(channel._id) + '/pins', { signal });
        if (!signal?.aborted) setMessages(data.messages || []);
      } else {
        const data = await api<{ notifications: NotificationItem[]; hasMore: boolean }>('/notifications', { signal });
        if (!signal?.aborted) { setNotifications(data.notifications || []); setHasMore(data.hasMore); }
      }
    } catch (err) {
      if (!signal?.aborted) setError(err instanceof Error ? err.message : 'Unable to load this panel.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [kind, channel?._id]);

  useEffect(() => {
    const controller = new AbortController();
    setMessages([]); setNotifications([]); setHasMore(false);
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panel.current?.querySelector<HTMLElement>('button')?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); return; }
      if (event.key !== 'Tab') return;
      const elements = Array.from(panel.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex="0"]'
      ) || []).filter(element => element.getClientRects().length > 0);
      if (!elements.length) return;
      if (event.shiftKey && document.activeElement === elements[0]) {
        event.preventDefault(); elements[elements.length - 1].focus();
      } else if (!event.shiftKey && document.activeElement === elements[elements.length - 1]) {
        event.preventDefault(); elements[0].focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  async function perform(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : 'Unable to update this panel.'); }
    finally { setBusy(false); }
  }

  async function refreshWorkspace() {
    // A notification action has already succeeded if a refresh fails.
    try { await onRefresh(); } catch { /* A later workspace refresh reconciles it. */ }
  }

  function select(channelId: string, messageId?: string) {
    onClose();
    onSelect(channelId, messageId);
  }

  const title = kind === 'pins' ? 'Pinned messages' : 'Notifications';
  const Icon = kind === 'pins' ? Pin : Bell;

  return (
    <div className={styles.backdrop} onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={panel} className={styles.panel + (kind === 'pins' ? ' ' + styles.pins : '')}
        role="dialog" aria-modal="true" aria-label={title}>
        <header className={styles.header}>
          <span className={styles.icon}><Icon size={19}/></span>
          <h2>{title}</h2>
          <button className={styles.iconButton} onClick={onClose} aria-label="Close panel" title="Close"><X size={19}/></button>
        </header>
        <div className={styles.body}>
          {error && <div className={styles.error} role="alert">
            {error} <button onClick={() => void load()}>Retry</button>
          </div>}
          {loading && <p className={styles.empty} role="status">Loading…</p>}
          {!loading && kind === 'pins' && (
            messages.length ? messages.map(message => (
              <article className={styles.item} key={message._id}>
                <div className={styles.meta}>
                  <strong>{message.author?.displayName || message.author?.username || 'Member'}</strong>
                  <time dateTime={message.createdAt}>{formatDate(message.createdAt)}</time>
                </div>
                <p>{message.content || (message.attachments?.length ? 'Attachment' : 'Message')}</p>
                <button className={styles.action} onClick={() => select(message.channelId, message._id)}>
                  Jump to message <ArrowRight size={14}/>
                </button>
              </article>
            )) : !error && <div className={styles.empty}><Pin size={28}/><strong>No pinned messages</strong><span>Pinned messages in this conversation will appear here.</span></div>
          )}
          {!loading && kind === 'notifications' && <>
            <button className={styles.action + ' ' + styles.markAll} disabled={busy || !notifications.some(n => !n.read)}
              onClick={() => void perform(async () => {
                await api('/notifications/read-all', { method: 'POST' });
                setNotifications(current => current.map(n => ({ ...n, read: true })));
                await refreshWorkspace();
              })}><CheckCheck size={16}/> Mark all as read</button>
            {notifications.length ? notifications.map(notification => (
              <article key={notification._id} className={styles.item + (!notification.read ? ' ' + styles.unread : '')}>
                <div className={styles.meta}>
                  <strong>{notification.type === 'mention' ? 'You were mentioned' : notification.type === 'dm' ? 'New direct message' : 'New activity'}</strong>
                  <time dateTime={notification.createdAt}>{formatDate(notification.createdAt)}</time>
                </div>
                <div className={styles.actions}>
                  <button className={styles.action} disabled={busy} onClick={() => void perform(async () => {
                    if (!notification.read) {
                      await api('/notifications/' + notification._id, { method: 'PATCH' });
                      await refreshWorkspace();
                    }
                    select(notification.channelId, notification.messageId);
                  })}>Jump to channel <ArrowRight size={14}/></button>
                  <button className={styles.iconButton} disabled={busy} aria-label="Dismiss notification" title="Dismiss notification"
                    onClick={() => void perform(async () => {
                      await api('/notifications/' + notification._id, { method: 'DELETE' });
                      setNotifications(current => current.filter(n => n._id !== notification._id));
                      await refreshWorkspace();
                    })}><Trash2 size={15}/></button>
                </div>
              </article>
            )) : !error && <div className={styles.empty}><Bell size={28}/><strong>All caught up</strong><span>New activity will appear here.</span></div>}
            {hasMore && notifications.length > 0 && <button className={styles.action} disabled={busy}
              onClick={() => void perform(async () => {
                const last = notifications[notifications.length - 1];
                const data = await api<{ notifications: NotificationItem[]; hasMore: boolean }>('/notifications?before=' + encodeURIComponent(last._id));
                setNotifications(current => [...current, ...(data.notifications || []).filter(n => !current.some(old => old._id === n._id))]);
                setHasMore(data.hasMore);
              })}>Load older notifications</button>}
          </>}
        </div>
      </div>
    </div>
  );
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString();
}
