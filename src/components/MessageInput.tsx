"use client";

import { useState, type FormEvent, type KeyboardEvent } from "react";
import { api } from "./api";
import type { Message } from "./types";

const EMOJI_ROW = ["😀", "😂", "❤️", "🔥", "🎉", "👍", "👀", "🚀", "💯", "✨"];

export function MessageInput({
  channelId,
  channelName,
  replyTo,
  onCancelReply,
  onSent,
}: {
  channelId: string;
  channelName: string;
  replyTo: Message | null;
  onCancelReply: () => void;
  onSent: () => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showEmoji, setShowEmoji] = useState(false);

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const content = text.trim();
    if (!content || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("/api/messages", {
        method: "POST",
        body: JSON.stringify({
          channelId,
          content,
          replyToId: replyTo?.id ?? null,
        }),
      });
      setText("");
      onCancelReply();
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message.");
    } finally {
      setBusy(false);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send();
    }
  }

  return (
    <div className="px-4 pb-6">
      {replyTo ? (
        <div className="flex items-center justify-between rounded-t-lg bg-[#2b2d31] px-3 py-1.5 text-xs text-[#b5bac1]">
          <span className="truncate">
            Replying to{" "}
            <span className="font-semibold text-white">
              @{replyTo.author?.displayName ?? replyTo.author?.username ?? "Unknown"}
            </span>
            <span className="ml-2 text-[#949ba4]">{replyTo.content}</span>
          </span>
          <button
            type="button"
            onClick={onCancelReply}
            className="ml-2 shrink-0 rounded px-1 text-[#b5bac1] hover:text-white"
            aria-label="Cancel reply"
          >
            ✕
          </button>
        </div>
      ) : null}
      {showEmoji ? (
        <div className="discord-pop mb-1 flex flex-wrap gap-1 rounded-lg bg-[#2b2d31] p-2">
          {EMOJI_ROW.map((emoji) => (
            <button
              key={emoji}
              type="button"
              className="rounded px-1.5 py-1 text-xl hover:bg-[#4e5058]"
              onClick={() => setText((t) => t + emoji)}
              aria-label={`Insert ${emoji}`}
            >
              {emoji}
            </button>
          ))}
        </div>
      ) : null}
      <form
        onSubmit={(e) => void send(e)}
        className={`flex items-end gap-1 bg-[#383a40] px-3 py-1 ${
          replyTo ? "rounded-b-lg" : "rounded-lg"
        }`}
      >
        <button
          type="button"
          className="mb-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#b5bac1] text-lg leading-none text-[#383a40] hover:bg-white"
          aria-label="Upload a file (demo)"
          title="Upload (demo — files stay local in this reference)"
          onClick={() => setError("File uploads are simulated in this local reference.")}
        >
          +
        </button>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder={`Message #${channelName}`}
          aria-label={`Message #${channelName}`}
          className="discord-scroll max-h-32 flex-1 resize-none bg-transparent px-1 py-2.5 text-[#dbdee1] outline-none placeholder:text-[#6d6f78]"
        />
        <button
          type="button"
          className="mb-1 shrink-0 rounded px-1 text-xl hover:bg-[#4e5058]"
          onClick={() => setShowEmoji((v) => !v)}
          aria-label="Open emoji picker"
          title="Emoji"
        >
          😀
        </button>
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="mb-1 shrink-0 rounded px-2 py-1 text-[#b5bac1] hover:text-white disabled:opacity-40"
          aria-label="Send message"
        >
          ➤
        </button>
      </form>
      {error ? (
        <p role="alert" className="mt-1.5 text-xs text-[#f23f43]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
