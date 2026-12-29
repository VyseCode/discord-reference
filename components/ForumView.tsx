'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { messagePath } from '../lib/navigation';
import type { Socket } from 'socket.io-client';
import type { Channel, Message, User } from '../lib/types';
import { Avatar } from './Avatar';
import styles from './ForumView.module.css';

type Topic = Message & { title: string; body: string; replyCount: number; lastReplyAt?: string | null };
type TopicList = { topics: Topic[]; nextCursor: string | null };
type Thread = { topic: Topic; replies: Message[]; nextCursor: string | null };

export default function ForumView({ channel, currentUser, socket, focusedMessageId, onNavigateMessage }: {
  channel: Channel; currentUser: User; socket: Socket | null;
  focusedMessageId?: string | null;
  onNavigateMessage?: (id: string | null) => void;
}) {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [listCursor, setListCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [reply, setReply] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [focusError, setFocusError] = useState('');
  const generation = useRef(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef(selected);
  const topicsRef = useRef(topics);
  const focusRef = useRef(focusedMessageId);
  const resolvedReply = useRef<Message | null>(null);
  const handledFocus = useRef<string | null>(null);
  selectedRef.current = selected;
  topicsRef.current = topics;
  focusRef.current = focusedMessageId;
  const path = '/channels/' + channel._id + '/forum';

  const refresh = useCallback(async () => {
    const id = ++generation.current;
    try {
      if (selected) {
        const result = await api<Thread>(path + '/' + selected);
        // The requested reply may be beyond the first page of this thread.
        // Keep it available for the jump while preserving the normal cursor.
        const target = resolvedReply.current;
        if (target && target._id === focusRef.current && target.replyToId === selected &&
            !result.replies.some(item => item._id === target._id)) {
          result.replies.push(target);
          result.replies.sort((a, b) => a._id.localeCompare(b._id));
        }
        if (id !== generation.current) return;
        setThread(old => {
          if (!old || old.topic._id !== result.topic._id || old.replies.length <= result.replies.length) return result;
          const replies = [...new Map([...old.replies, ...result.replies].map(item => [item._id, item])).values()]
            .sort((a, b) => a._id.localeCompare(b._id));
          return { ...result, replies, nextCursor: old.nextCursor };
        });
      } else {
        const result = await api<TopicList>(path);
        if (id !== generation.current) return;
        setTopics(result.topics);
        setListCursor(result.nextCursor);
      }
      setError('');
    } catch (e) {
      if (id === generation.current) setError(e instanceof Error ? e.message : 'Unable to load forum');
    } finally {
      if (id === generation.current) setLoading(false);
    }
  }, [path, selected]);

  useEffect(() => {
    setLoading(true);
    setThread(null);
    setError('');
    void refresh();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const join = () => socket?.emit('channel:join', { channelId: channel._id });
    const update = (message: Partial<Message> & { channelId?: string }) => {
      if (message.channelId !== channel._id) return;
      const deletedId = (message as { messageId?: string }).messageId;
      if (deletedId && selected && deletedId !== selected) {
        setThread(old => old && { ...old, replies: old.replies.filter(item => item._id !== deletedId) });
        return;
      }
      if (selected && message.replyToId === selected && message._id) {
        setThread(old => {
          if (!old) return old;
          const exists = old.replies.some(reply => reply._id === message._id);
          return { ...old, replies: exists
            ? old.replies.map(reply => reply._id === message._id ? { ...reply, ...message } : reply)
            : [...old.replies, message as Message] };
        });
        return;
      }
      if (selected && message._id && message._id !== selected) return;
      clearTimeout(timer);
      timer = setTimeout(() => void refresh(), 200);
    };
    socket?.on('connect', join);
    socket?.on('message:new', update);
    socket?.on('message:update', update);
    socket?.on('message:delete', update);
    if (socket?.connected) join();
    return () => {
      ++generation.current;
      clearTimeout(timer);
      socket?.off('connect', join);
      socket?.off('message:new', update);
      socket?.off('message:update', update);
      socket?.off('message:delete', update);
    };
  }, [channel._id, refresh, socket]);

  useEffect(() => {
    setSelected(null);
    setCreating(false);
    setTitle('');
    setBody('');
    setReply('');
  }, [channel._id]);

  useEffect(() => {
    // Without a navigation callback the forum can still be used locally.
    if (focusedMessageId === undefined && !onNavigateMessage) return;
    let live = true;
    setFocusError('');
    if (!focusedMessageId) {
      setSelected(null);
      resolvedReply.current = null;
      handledFocus.current = null;
      return () => { live = false; };
    }
    if (selectedRef.current === focusedMessageId || topicsRef.current.some(t => t._id === focusedMessageId)) {
      resolvedReply.current = null;
      setSelected(focusedMessageId);
      return () => { live = false; };
    }
    // A link can point to a reply. Resolve its parent using the same
    // permission-checked message endpoint used by channel deep links.
    void api<{ messages: Message[] }>('/channels/' + channel._id + '/messages?around=' + encodeURIComponent(focusedMessageId))
      .then(result => {
        if (!live) return;
        const target = result.messages.find(item => item._id === focusedMessageId);
        if (!target) throw new Error('Post or reply not found');
        resolvedReply.current = target.replyToId ? target : null;
        if (target.replyToId && selectedRef.current === target.replyToId) {
          setThread(old => {
            if (!old || old.topic._id !== target.replyToId || old.replies.some(item => item._id === target._id)) return old;
            return { ...old, replies: [...old.replies, target].sort((a, b) => a._id.localeCompare(b._id)) };
          });
        }
        setSelected(target.replyToId || target._id);
      })
      .catch(e => {
        if (live) {
          setSelected(null);
          setFocusError(e instanceof Error ? e.message : 'Unable to open this post');
        }
      });
    return () => { live = false; };
  }, [channel._id, focusedMessageId, Boolean(onNavigateMessage)]);

  useEffect(() => {
    if (!focusedMessageId) { handledFocus.current = null; return; }
    if (handledFocus.current === focusedMessageId || !thread) return;
    const target = document.getElementById('forum-message-' + focusedMessageId);
    const scroller = scrollRef.current;
    if (!target || !scroller?.contains(target)) return;
    const rect = target.getBoundingClientRect();
    scroller.scrollTop += rect.top - scroller.getBoundingClientRect().top - (scroller.clientHeight - rect.height) / 2;
    target.focus({ preventScroll: true });
    handledFocus.current = focusedMessageId;
  }, [focusedMessageId, thread]);

  function navigatePost(id: string | null) {
    setSelected(id);
    setThread(null);
    setReply('');
    setFocusError('');
    if (id) setCreating(false);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    onNavigateMessage?.(id);
  }

  async function submitTopic(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim() || !body.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ topic: Topic }>(path, {
        method: 'POST', body: JSON.stringify({ title, body }),
      });
      setCreating(false);
      setTitle('');
      setBody('');
      navigatePost(result.topic._id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to create post');
    } finally { setBusy(false); }
  }

  async function submitReply(event: React.FormEvent) {
    event.preventDefault();
    if (!selected || !reply.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ reply: Message }>(path + '/' + selected, {
        method: 'POST', body: JSON.stringify({ body: reply }),
      });
      setThread(old => old && !old.replies.some(item => item._id === result.reply._id)
        ? { ...old, replies: [...old.replies, result.reply] } : old);
      setReply('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to send reply');
    } finally { setBusy(false); }
  }

  async function more() {
    const cursor = selected ? thread?.nextCursor : listCursor;
    if (!cursor || busy) return;
    setBusy(true);
    try {
      if (selected) {
        const page = await api<Thread>(path + '/' + selected + '?cursor=' + cursor);
        setThread(old => {
          if (!old) return page;
          const replies = [...new Map([...old.replies, ...page.replies].map(item => [item._id, item])).values()]
            .sort((a, b) => a._id.localeCompare(b._id));
          return { ...old, replies, nextCursor: page.nextCursor };
        });
      } else {
        const page = await api<TopicList>(path + '?cursor=' + cursor);
        setTopics(old => [...old, ...page.topics]);
        setListCursor(page.nextCursor);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Unable to load more'); }
    finally { setBusy(false); }
  }

  const name = (user?: User) => user?.displayName || user?.username || 'Unknown user';
  const time = (date: string) => new Date(date).toLocaleString();
  return <section className={styles.forum}>
    <div className={styles.scroll} ref={scrollRef}>
      {focusError && <p role="alert" className={styles.error}>{focusError} <button className={styles.back} onClick={() => navigatePost(null)}>Back to posts</button></p>}
      {selected ? <>
        <button className={styles.back} onClick={() => navigatePost(null)}>← Back to posts</button>
        {thread && <>
          <article id={'forum-message-' + thread.topic._id} tabIndex={-1} className={`${styles.post} ${focusedMessageId === thread.topic._id ? styles.focused : ''}`}>
            <h2>{thread.topic.title}</h2>
            <div className={styles.author}><Avatar user={thread.topic.author} size={28}/><strong>{name(thread.topic.author)}</strong><time>{time(thread.topic.createdAt)}</time></div>
            <p>{thread.topic.body}</p>
          </article>
          <h3>Replies</h3>
          {!thread.replies.length && <p className={styles.muted}>No replies yet.</p>}
          {thread.replies.map(item => <article key={item._id} id={'forum-message-' + item._id} tabIndex={-1} className={`${styles.reply} ${focusedMessageId === item._id ? styles.focused : ''}`}>
            <div className={styles.author}><Avatar user={item.author} size={28}/><strong>{name(item.author)}</strong>
              {onNavigateMessage && channel.guildId
                ? <a className={styles.timeLink} href={messagePath(channel.guildId, channel._id, item._id)} title="Link to reply" onClick={event => {
                    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault(); onNavigateMessage(item._id);
                  }}><time dateTime={item.createdAt}>{time(item.createdAt)}</time></a>
                : <time dateTime={item.createdAt}>{time(item.createdAt)}</time>}
            </div>
            <p>{item.content}</p>
          </article>)}
          {thread.nextCursor && <button className={styles.secondary} disabled={busy} onClick={more}>Load more replies</button>}
        </>}
      </> : <>
        <div className={styles.heading}>
          <div><h2>{channel.name}</h2><p className={styles.muted}>{channel.topic || 'Forum posts'}</p></div>
          <button className={styles.primary} onClick={() => setCreating(!creating)}>{creating ? 'Cancel' : 'New Post'}</button>
        </div>
        {creating && <form className={styles.form} onSubmit={submitTopic}>
          <label>Post title<input value={title} maxLength={100} onChange={e => setTitle(e.target.value)} required placeholder="Enter a title"/></label>
          <label>Message<textarea value={body} maxLength={3899} onChange={e => setBody(e.target.value)} required placeholder="Write your post"/></label>
          <button className={styles.primary} disabled={busy || !title.trim() || !body.trim()}>Publish post</button>
        </form>}
        <div className={styles.grid}>
          {topics.map(topic => {
            const content = <>
              <strong className={styles.title}>{topic.title}</strong>
              <span className={styles.preview}>{topic.body}</span>
              <span className={styles.author}><Avatar user={topic.author} size={24}/><span>{name(topic.author)}</span></span>
              <span className={styles.count}>{topic.replyCount} {topic.replyCount === 1 ? 'reply' : 'replies'}</span>
            </>;
            return onNavigateMessage && channel.guildId
              ? <a key={topic._id} className={styles.card} href={messagePath(channel.guildId, channel._id, topic._id)} onClick={event => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault(); navigatePost(topic._id);
                }}>{content}</a>
              : <button key={topic._id} className={styles.card} onClick={() => navigatePost(topic._id)}>{content}</button>;
          })}
        </div>
        {!loading && !topics.length && <p className={styles.muted}>No posts yet. Start the conversation.</p>}
        {listCursor && <button className={styles.secondary} disabled={busy} onClick={more}>Load more posts</button>}
      </>}
      {loading && <p className={styles.muted}>Loading…</p>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
    </div>
    {selected && thread && <form className={styles.composer} onSubmit={submitReply}>
      <Avatar user={currentUser} size={32}/>
      <input value={reply} maxLength={4000} onChange={e => setReply(e.target.value)} placeholder="Write a reply" aria-label="Reply"/>
      <button className={styles.primary} disabled={busy || !reply.trim()}>Send</button>
    </form>}
  </section>;
}
