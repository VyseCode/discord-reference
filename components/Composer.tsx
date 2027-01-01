"use client";

import { useEffect, useRef, useState, type ChangeEvent, type DragEvent, type FormEvent, type KeyboardEvent } from "react";
import { Plus, Gift, Smile, Sticker, Image as ImageIcon, Grid2X2, X, FileText, LoaderCircle } from "lucide-react";
import { api } from "../lib/api";
import type { Attachment, Channel, Message } from "../lib/types";
import styles from "./Composer.module.css";

type Props = {
  channel: Channel;
  currentUserId?: string;
  reply: Message | null;
  onSend: (content: string, attachments: Attachment[], replyTo?: string) => Promise<void>;
  onCancelReply: () => void;
  onTyping: () => void;
};

const emojis = ["😀","😂","🥰","😍","😎","😭","😅","🤣","🥹","😊","😜","🤔","🙃","😴","😬","😇","🥳","😡","😱","🤩","😋","🤗","😏","🫠","👍","👎","👏","🙌","🙏","👋","👌","✌️","🤝","💪","❤️","💜","💙","💚","💛","💖","🔥","✨","💯","🎉","🎊","⭐","💀","👀","🚀","🌟","☕","🍕","🐶","🐱","🦊","🌈","🎮","🎵"];
const stickers = ["🥳🎉","😂💀","❤️✨","👀🍿","🔥💯","🫶💜","😭🫂","😎✌️"];

export default function Composer({ channel, currentUserId, reply, onSend, onCancelReply, onTyping }: Props) {
  const [content, setContent] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [panel, setPanel] = useState<"emoji"|"sticker"|"gif"|"apps"|null>(null);
  const [gifUrl, setGifUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const drafts = useRef<Record<string, {content: string; attachments: Attachment[]}>>({});
  const activeChannel = useRef(channel._id);
  const typingAt = useRef(0);

  useEffect(() => {
    if (activeChannel.current === channel._id) return;
    drafts.current[activeChannel.current] = { content, attachments };
    activeChannel.current = channel._id;
    const draft = drafts.current[channel._id];
    setContent(draft?.content || "");
    setAttachments(draft?.attachments || []);
    setPanel(null);
    setError("");
    // Preserve a separate draft for each channel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channel._id]);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 180) + "px";
  }, [content]);

  useEffect(() => {
    if (!panel) return;
    function dismiss(e: MouseEvent) {
      if (!wrapper.current?.contains(e.target as Node)) setPanel(null);
    }
    function escape(e: globalThis.KeyboardEvent) { if (e.key === "Escape") setPanel(null); }
    document.addEventListener("mousedown", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("mousedown", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [panel]);

  function insert(value: string) {
    const el = input.current;
    const start = el?.selectionStart ?? content.length;
    const end = el?.selectionEnd ?? content.length;
    setContent(content.slice(0, start) + value + content.slice(end));
    setPanel(null);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + value.length, start + value.length); });
  }

  async function upload(files: FileList | File[]) {
    if (uploading || busy) return;
    const list = Array.from(files);
    if (!list.length) return;
    if (attachments.length + list.length > 10) { setError("You can attach up to 10 files per message."); return; }
    const channelId = channel._id;
    setUploading(true); setError(""); setPanel(null);
    try {
      for (const file of list) {
        const form = new FormData();
        form.append("file", file);
        form.append("channelId", channelId);
        const data = await api<{id:string;url:string;filename:string;contentType:string;size:number}>("/uploads", { method: "POST", body: form });
        const attachment = { id: data.id, url: data.url, name: data.filename || file.name, type: data.contentType || file.type, size: data.size ?? file.size };
        if (activeChannel.current === channelId) setAttachments(prev => [...prev, attachment]);
        else {
          const draft = drafts.current[channelId] || { content: "", attachments: [] };
          drafts.current[channelId] = { ...draft, attachments: [...draft.attachments, attachment] };
        }
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Upload failed"); }
    finally { setUploading(false); if (fileInput.current) fileInput.current.value = ""; }
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (busy || uploading || (!content.trim() && !attachments.length)) return;
    const channelId = channel._id;
    setBusy(true); setError(""); setPanel(null);
    try {
      await onSend(content.trim(), attachments, reply?._id);
      if (activeChannel.current === channelId) { setContent(""); setAttachments([]); onCancelReply(); }
      else delete drafts.current[channelId];
    } catch (e) { setError(e instanceof Error ? e.message : "Message could not be sent."); }
    finally { setBusy(false); input.current?.focus(); }
  }

  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
    if (e.key === "Escape") { if (panel) setPanel(null); else if (reply) onCancelReply(); }
  }

  function drop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault(); setDragging(false);
    if (e.dataTransfer.files.length) void upload(e.dataTransfer.files);
  }

  function toggle(next: typeof panel) { setPanel(p => p === next ? null : next); setError(""); }
  const target = channel.type === "dm" ? (channel.recipients?.find(u => u._id !== currentUserId)?.displayName || channel.name) : channel.name;

  return <div ref={wrapper} className={styles.outer} onDragOver={e => { e.preventDefault(); if (e.dataTransfer.types.includes("Files")) setDragging(true); }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }} onDrop={drop}>
    {dragging && <div className={styles.dropOverlay}>Drop files to attach</div>}
    {reply && <div className={styles.reply}>Replying to <strong>{reply.author?.displayName || reply.author?.username || "message"}</strong><span>{reply.content}</span><button type="button" onClick={onCancelReply} aria-label="Cancel reply"><X size={16}/></button></div>}
    {!!attachments.length && <div className={styles.attachments}>{attachments.map((a, i) => <div className={styles.attachment} key={a.url + i}><FileText size={18}/><span>{a.name}</span><button type="button" aria-label={"Remove " + a.name} onClick={() => setAttachments(v => v.filter((_, j) => j !== i))}><X size={14}/></button></div>)}</div>}
    <form className={styles.form} onSubmit={send}>
      <input ref={fileInput} type="file" multiple hidden onChange={(e: ChangeEvent<HTMLInputElement>) => { if (e.target.files) void upload(e.target.files); }}/>
      <button type="button" className={styles.add} title="Attach files" aria-label="Attach files" onClick={() => fileInput.current?.click()} disabled={uploading || busy}>{uploading ? <LoaderCircle size={21} className={styles.spin}/> : <Plus size={23}/>}</button>
      <textarea ref={input} value={content} rows={1} maxLength={4000} placeholder={channel.type === "dm" ? "Message @" + target : "Message #" + target} aria-label="Message" onKeyDown={keyDown} onChange={e => { setContent(e.target.value); if (Date.now() - typingAt.current > 2000) { typingAt.current = Date.now(); onTyping(); } }} onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); void upload(e.clipboardData.files); } }}/>
      <div className={styles.tools}>
        <button type="button" title="GIF picker" aria-label="GIF picker" onClick={() => toggle("gif")} className={styles.gifButton}>GIF</button>
        <button type="button" title="Stickers" aria-label="Stickers" onClick={() => toggle("sticker")}><Sticker size={19}/></button>
        <button type="button" title="Emoji picker" aria-label="Emoji picker" onClick={() => toggle("emoji")}><Smile size={21} fill="currentColor" strokeWidth={1.8}/></button>
        <button type="button" title="More options" aria-label="More options" onClick={() => toggle("apps")}><Grid2X2 size={18}/></button>
      </div>
    </form>
    {panel && <div className={styles.panel}>
      <div className={styles.panelTitle}>{panel === "emoji" ? "Emoji" : panel === "sticker" ? "Stickers" : panel === "gif" ? "Send a GIF" : "Message options"}<button type="button" onClick={() => setPanel(null)} aria-label="Close"><X size={16}/></button></div>
      {panel === "emoji" && <div className={styles.emojiGrid}>{emojis.map(e => <button type="button" key={e} onClick={() => insert(e)}>{e}</button>)}</div>}
      {panel === "sticker" && <div className={styles.emojiGrid}>{stickers.map(e => <button type="button" key={e} onClick={() => insert(e)}>{e}</button>)}</div>}
      {panel === "gif" && <form className={styles.gifForm} onSubmit={e => { e.preventDefault(); try { const url = new URL(gifUrl); if (!["https:", "http:"].includes(url.protocol)) throw new Error(); insert(url.href + " "); setGifUrl(""); } catch { setError("Enter a valid GIF URL."); } }}><input type="url" required placeholder="Paste a GIF URL" value={gifUrl} onChange={e => setGifUrl(e.target.value)}/><button type="submit"><ImageIcon size={16}/> Add</button></form>}
      {panel === "apps" && <button className={styles.option} type="button" onClick={() => { setPanel(null); fileInput.current?.click(); }}><Gift size={16}/> Upload a file</button>}
    </div>}
    {error && <div role="alert" className={styles.error}>{error}<button type="button" onClick={() => setError("")} aria-label="Dismiss error"><X size={14}/></button></div>}
  </div>;
}
