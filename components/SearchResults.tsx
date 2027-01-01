'use client';

import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { Message } from '../lib/types';
import { Avatar } from './Avatar';
import styles from './SearchResults.module.css';

type Result = Message & { channelName?: string; guildId?: string | null };
type Page = { messages: Result[]; hasMore: boolean; nextCursor: string | null };

export default function SearchResults({ query, onClose, onSelect }: {
  query: string;
  onClose: () => void;
  onSelect: (channelId: string, messageId?: string) => void;
}) {
  const [results, setResults] = useState<Result[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const generation = useRef(0);

  useEffect(() => {
    const requestId = ++generation.current;
    setResults([]);
    setCursor(null);
    setError('');
    const term = query.trim();
    if (!term) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      api<Page>('/search?' + new URLSearchParams({ q: term }).toString())
        .then(page => {
          if (generation.current !== requestId) return;
          setResults(page.messages);
          setCursor(page.nextCursor);
        })
        .catch(e => {
          if (generation.current === requestId) setError(e instanceof Error ? e.message : 'Search failed');
        })
        .finally(() => {
          if (generation.current === requestId) setLoading(false);
        });
    }, 180);
    return () => { clearTimeout(timer); generation.current++; };
  }, [query]);

  async function loadMore() {
    if (!cursor || loading) return;
    const requestId = generation.current;
    setLoading(true);
    setError('');
    try {
      const page = await api<Page>('/search?' + new URLSearchParams({ q: query.trim(), before: cursor }).toString());
      if (generation.current !== requestId) return;
      setResults(old => [...old, ...page.messages]);
      setCursor(page.nextCursor);
    } catch (e) {
      if (generation.current === requestId) setError(e instanceof Error ? e.message : 'Search failed');
    } finally {
      if (generation.current === requestId) setLoading(false);
    }
  }

  return <aside className={styles.panel} aria-label="Search results">
    <header className={styles.header}>
      <strong>Search results</strong>
      <button className={styles.close} onClick={onClose} aria-label="Close search results">×</button>
    </header>
    <div className={styles.summary} aria-live="polite">
      {loading && !results.length ? 'Searching…' : `Results for “${query}”`}
    </div>
    <div className={styles.list}>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {!loading && !error && !results.length && <p className={styles.empty}>No messages found.</p>}
      {results.map(message => <button key={message._id} className={styles.result}
        onClick={() => onSelect(message.channelId, message._id)}>
        <span className={styles.channel}># {message.channelName || 'conversation'}</span>
        <span className={styles.row}>
          <Avatar user={message.author} size={28} />
          <span className={styles.author}>{message.author?.displayName || message.author?.username || 'Unknown user'}</span>
          <time className={styles.time}>{new Date(message.createdAt).toLocaleDateString()}</time>
        </span>
        <span className={styles.content}>{message.content || 'Attachment'}</span>
      </button>)}
      {cursor && <button className={styles.more} onClick={loadMore} disabled={loading}>{loading ? 'Loading…' : 'Load more'}</button>}
    </div>
  </aside>;
}
