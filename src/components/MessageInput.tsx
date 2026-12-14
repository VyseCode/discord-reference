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
  const [pollMode, setPollMode] = useState(false);
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [pollMultiple, setPollMultiple] = useState(false);
  const [pollDuration, setPollDuration] = useState("24");

  async function send(event?: FormEvent) {
    event?.preventDefault();
    const content = text.trim();
    if (!content || busy) return;
    setBusy(true);
    setError("");
    try {
      const options = pollOptions.map((o) => o.trim()).filter(Boolean);
      await api("/api/messages", {
        method: "POST",
        body: JSON.stringify({
          channelId,
          content,
          replyToId: replyTo?.id ?? null,
          ...(pollMode
            ? {
                poll: {
                  options,
                  allowMultiple: pollMultiple,
                  durationHours: Number(pollDuration) || 24,
                },
              }
            : {}),
        }),
      });
      setText("");
      setPollOptions(["", ""]);
      setPollMode(false);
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
      {pollMode ? (
        <div className="mb-1 flex flex-col gap-2 rounded-lg bg-[#2b2d31] p-3">
          <p className="text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase">
            📊 New poll — the message above is the question
          </p>
          {pollOptions.map((option, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                value={option}
                onChange={(e) =>
                  setPollOptions((opts) => opts.map((o, i) => (i === index ? e.target.value : o)))
                }
                maxLength={80}
                placeholder={`Option ${index + 1}`}
                aria-label={`Poll option ${index + 1}`}
                className="flex-1 rounded bg-[#1e1f22] px-3 py-2 text-sm text-[#dbdee1] outline-none placeholder:text-[#6d6f78] focus:ring-2 focus:ring-[#00a8fc]/60"
              />
              {pollOptions.length > 2 ? (
                <button
                  type="button"
                  className="rounded px-1.5 text-[#b5bac1] hover:text-white"
                  onClick={() => setPollOptions((opts) => opts.filter((_, i) => i !== index))}
                  aria-label={`Remove option ${index + 1}`}
                >
                  ✕
                </button>
              ) : null}
            </div>
          ))}
          {pollOptions.length < 4 ? (
            <button
              type="button"
              className="self-start rounded px-2 py-1 text-xs text-[#b5bac1] hover:bg-[#35373c] hover:text-white"
              onClick={() => setPollOptions((opts) => [...opts, ""])}
            >
              + Add option
            </button>
          ) : null}
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-[#dbdee1]">
              <input
                type="checkbox"
                checked={pollMultiple}
                onChange={(e) => setPollMultiple(e.target.checked)}
                className="h-4 w-4 accent-[#5865F2]"
              />
              Allow multiple choices
            </label>
            <label className="flex items-center gap-2 text-sm text-[#b5bac1]">
              Duration
              <select
                value={pollDuration}
                onChange={(e) => setPollDuration(e.target.value)}
                className="rounded bg-[#1e1f22] px-2 py-1.5 text-sm text-[#dbdee1] outline-none"
                aria-label="Poll duration"
              >
                <option value="1">1 hour</option>
                <option value="24">1 day</option>
                <option value="168">7 days</option>
              </select>
            </label>
          </div>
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
          className={`mb-1 shrink-0 rounded px-1 text-xl hover:bg-[#4e5058] ${pollMode ? "bg-[#5865F2]/30" : ""}`}
          onClick={() => setPollMode((v) => !v)}
          aria-label="Toggle poll composer"
          title="Create poll"
          aria-pressed={pollMode}
        >
          📊
        </button>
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
