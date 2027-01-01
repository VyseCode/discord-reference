"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Message, User } from "../lib/types";
import styles from "./MessageList.module.css";
import UserBadge from "./UserBadge";

type Props = {
  messages: Message[];
  currentUser: User;
  onUser?: (user: User) => void;
  onReply: (message: Message) => void;
  onEdit: (message: Message) => void;
  onDelete: (message: Message) => void;
  onReact: (message: Message, emoji: string) => void;
  onPin: (message: Message) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  focusedMessageId?: string | null;
  onCopyLink?: (message: Message) => void;
  hasNewer?: boolean;
  onLoadNewer?: () => void;
};

const paths: Record<string, ReactNode> = {
  reply: <path d="M9 10V5L2 12l7 7v-5c6 0 10 2 13 6-1-7-5-11-13-11z" />,
  edit: <path d="m3 17.25 11-11 4 4-11 11H3zm12-12 2-2a2 2 0 0 1 3 0l1 1a2 2 0 0 1 0 3l-2 2z" />,
  react: <><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2"/><circle cx="9" cy="10" r="1.3"/><circle cx="15" cy="10" r="1.3"/><path d="M7.5 14c2.5 4 6.5 4 9 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/></>,
  more: <><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></>,
  pin: <path d="m15 2 7 7-3 1-3 5 1 3-2 1-5-5-6 7 4-9-5-5 2-2 3 1 5-3z"/>,
  trash: <path d="M4 6h16v2H4zm4 3h8l-1 12H9zM9 3h6l1 2H8z"/>,
  link: <path d="M10.6 13.4a1 1 0 0 0 1.4 0l3.4-3.4a2.8 2.8 0 0 0-4-4L9.5 8a1 1 0 0 1-1.4-1.4L10 4.7a4.8 4.8 0 0 1 6.8 6.8l-3.4 3.4a3 3 0 0 1-4.2 0 1 1 0 0 1 1.4-1.5Zm2.8-2.8a1 1 0 0 0-1.4 0L8.6 14a2.8 2.8 0 0 0 4 4l1.9-1.9a1 1 0 0 1 1.4 1.4L14 19.3a4.8 4.8 0 0 1-6.8-6.8l3.4-3.4a3 3 0 0 1 4.2 0 1 1 0 0 1-1.4 1.5Z"/>,
};
function Icon({ name }: { name: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="currentColor">{paths[name]}</svg>;
}
function nameOf(user?: User) { return user?.displayName || user?.username || "Unknown user"; }
function Avatar({ user }: { user?: User }) {
  return user?.avatar
    ? <img className={styles.avatar} src={user.avatar} alt="" />
    : <span className={styles.avatarFallback} aria-hidden="true">{nameOf(user).slice(0, 1).toUpperCase()}</span>;
}
function stamp(date: string) {
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(undefined, { month: "2-digit", day: "2-digit", year: "2-digit", hour: "numeric", minute: "2-digit" }).format(d);
}
function day(date: string) {
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString();
}
function richText(text: string): ReactNode {
  return text.split(/(https?:\/\/[^\s]+|`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
    if (/^https?:\/\//.test(part)) return <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a>;
    if (part.startsWith("`") && part.endsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    return part;
  });
}
const emojiChoices = ["👍", "✨", "💯", "❤️", "😂", "🔥", "🎉", "👀", "😮", "😢", "🙏", "✅"];
function safeUrl(url: string) { return /^(https?:\/\/|\/(?!\/))/.test(url); }
function imageLinks(text: string): string[] {
  return (text.match(/https?:\/\/[^\s]+?\.(?:gif|png|jpe?g|webp)(?:\?[^\s]*)?(?=\s|$)/gi) || []).slice(0, 3);
}

export default function MessageList({ messages, currentUser, onUser, onReply, onEdit, onDelete, onReact, onPin, onLoadMore, hasMore, focusedMessageId, onCopyLink, hasNewer, onLoadNewer }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const previous = useRef<{ first?: string; last?: string; height: number; top: number; hasNewer?: boolean } | null>(null);
  const handledFocus = useRef<string | null>(null);
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; kind: "emoji" | "more"; x: number; y: number } | null>(null);
  useEffect(() => {
    if (!highlightedId) return;
    const timer = window.setTimeout(() => setHighlightedId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [highlightedId]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  function openMenu(id: string, kind: "emoji" | "more", x: number, y: number) {
    const width = kind === "emoji" ? 200 : 175;
    const height = kind === "emoji" ? 80 : 205;
    setOpen({ id, kind, x: Math.max(4, Math.min(x - width, window.innerWidth - width - 4)),
      y: Math.max(4, y + height > window.innerHeight ? y - height - 36 : y) });
  }
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const first = messages[0]?._id, last = messages[messages.length - 1]?._id;
    const prev = previous.current;
    if (!focusedMessageId) handledFocus.current = null;
    const target = focusedMessageId && handledFocus.current !== focusedMessageId
      ? document.getElementById('message-' + focusedMessageId) : null;
    if (target && el.contains(target)) {
      const targetRect = target.getBoundingClientRect();
      const viewRect = el.getBoundingClientRect();
      el.scrollTop += targetRect.top - viewRect.top - (el.clientHeight - targetRect.height) / 2;
      handledFocus.current = focusedMessageId || null;
      setHighlightedId(focusedMessageId || null);
      target.querySelector<HTMLElement>('article')?.focus({ preventScroll: true });
    } else if (focusedMessageId && handledFocus.current !== focusedMessageId) {
      // The requested message can arrive after the initial empty render.
    } else if (!prev) el.scrollTop = el.scrollHeight;
    else if (first !== prev.first && last === prev.last && prev.first) el.scrollTop = prev.top + el.scrollHeight - prev.height;
    else if (!prev.hasNewer && last !== prev.last && (prev.height - prev.top - el.clientHeight < 140 || messages[messages.length - 1]?.authorId === currentUser._id)) el.scrollTop = el.scrollHeight;
    previous.current = { first, last, height: el.scrollHeight, top: el.scrollTop, hasNewer };
  }, [messages, currentUser._id, focusedMessageId, hasNewer]);
  const closeAnd = (fn: () => void) => { setOpen(null); fn(); };
  return <div ref={scroller} className={styles.scroller} onScroll={() => {
    if (scroller.current && previous.current) {
      previous.current.top = scroller.current.scrollTop;
      previous.current.height = scroller.current.scrollHeight;
    }
  }} onClick={() => open && setOpen(null)}>
    {hasMore && onLoadMore && <button className={styles.load} onClick={onLoadMore}>Load earlier messages</button>}
    {messages.map((message, index) => {
      const prev = messages[index - 1];
      const sameDay = !!prev && day(prev.createdAt) === day(message.createdAt);
      const grouped = !!prev && sameDay && prev.authorId === message.authorId && !message.replyToId && !message.replyTo && new Date(message.createdAt).getTime() - new Date(prev.createdAt).getTime() < 300000;
      const user = message.author || (message.authorId === currentUser._id ? currentUser : undefined);
      return <div key={message._id} id={'message-' + message._id}>
        {prev && !sameDay && <div className={styles.divider}><span>{day(message.createdAt)}</span></div>}
        <article tabIndex={0} className={`${styles.message} ${grouped ? styles.grouped : ""} ${highlightedId === message._id ? styles.highlighted : ""}`} onContextMenu={e => { e.preventDefault(); openMenu(message._id, "more", e.clientX, e.clientY); }}>
          {!grouped && <div className={styles.avatarSlot}>{user && onUser
            ? <button className={styles.avatarButton} aria-label={'View profile for ' + nameOf(user)} onClick={() => onUser(user)}><Avatar user={user}/></button>
            : <Avatar user={user}/>}</div>}
          <div className={styles.body}>
            {(message.replyTo || message.replyToId) && <div className={styles.replyPreview}>
              <span className={styles.replyLine}/>{message.replyTo?.author?.avatar ? <img className={styles.miniAvatar} src={message.replyTo.author.avatar} alt=""/> : <span className={styles.miniAvatar}>{nameOf(message.replyTo?.author).slice(0, 1)}</span>}
              <b>{nameOf(message.replyTo?.author)}</b><span>{message.replyTo?.content || "Original message unavailable"}</span>
            </div>}
            {!grouped && <div className={styles.meta}>{user && onUser
              ? <button className={styles.authorLink} onClick={() => onUser(user)}>{nameOf(user)}</button>
              : <span className={styles.author}>{nameOf(user)}</span>}<UserBadge user={user}/><time dateTime={message.createdAt}>{stamp(message.createdAt)}</time>{message.pinned && <span className={styles.pinned} title="Pinned message"><Icon name="pin"/></span>}</div>}
            <div className={styles.content}>{richText(message.content || "")}{message.editedAt && <span className={styles.edited}> (edited)</span>}</div>
            {imageLinks(message.content || "").map(url => <a key={url} href={url} target="_blank" rel="noreferrer" className={styles.attachment}><img loading="lazy" src={url} alt="Image preview" className={styles.previewImage}/></a>)}
            {!!message.attachments?.length && <div className={styles.attachments}>{message.attachments.map((a, i) => /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(a.url) ? <img key={i} src={a.url} alt={a.name} className={styles.previewImage}/> : safeUrl(a.url) && <a key={i} href={a.url} target="_blank" rel="noreferrer" className={styles.attachment}>
              {a.type?.startsWith("image/") ? <img src={a.url} alt={a.name}/> : a.name}
            </a>)}</div>}
            {!!message.reactions?.length && <div className={styles.reactions}>{message.reactions.map(r => <button key={r.emoji} className={r.me ? styles.reacted : ""} onClick={() => onReact(message, r.emoji)}>{r.emoji} {r.count}</button>)}</div>}
          </div>
          <div className={styles.toolbar} onClick={e => e.stopPropagation()}>
            <button title="Add reaction" aria-label="Add reaction" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); if (open?.id === message._id && open.kind === "emoji") setOpen(null); else openMenu(message._id, "emoji", r.right, r.bottom); }}><Icon name="react"/></button>
            <button title="Reply" aria-label="Reply" onClick={() => closeAnd(() => onReply(message))}><Icon name="reply"/></button>
            {message.authorId === currentUser._id && <button title="Edit" aria-label="Edit" onClick={() => closeAnd(() => onEdit(message))}><Icon name="edit"/></button>}
            <button title="More" aria-label="More message actions" onClick={e => { const r = e.currentTarget.getBoundingClientRect(); if (open?.id === message._id && open.kind === "more") setOpen(null); else openMenu(message._id, "more", r.right, r.bottom); }}><Icon name="more"/></button>
            {open?.id === message._id && <div className={styles.popup} style={{left: open.x, top: open.y}}>
              {open.kind === "emoji" ? <div className={styles.emojiGrid}>{emojiChoices.map(emoji => <button key={emoji} onClick={() => closeAnd(() => onReact(message, emoji))}>{emoji}</button>)}</div> : <>
                <button onClick={() => closeAnd(() => onReply(message))}><Icon name="reply"/> Reply</button>
                <button onClick={() => closeAnd(() => onPin(message))}><Icon name="pin"/> {message.pinned ? "Unpin message" : "Pin message"}</button>
                {onCopyLink && <button onClick={() => closeAnd(() => onCopyLink(message))}><Icon name="link"/> Copy Message Link</button>}
                {message.authorId === currentUser._id && <><button onClick={() => closeAnd(() => onEdit(message))}><Icon name="edit"/> Edit message</button>
                <button className={styles.danger} onClick={() => closeAnd(() => onDelete(message))}><Icon name="trash"/> Delete message</button></>}
              </>}
            </div>}
          </div>
        </article>
      </div>;
    })}
    {hasNewer && onLoadNewer && <button className={`${styles.load} ${styles.loadNewer}`} onClick={onLoadNewer}>Load newer messages</button>}
  </div>;
}
