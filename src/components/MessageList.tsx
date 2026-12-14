"use client";

import { useEffect, useRef, useState } from "react";
import { api, dayKey, formatDayLabel, formatTime } from "./api";
import { Avatar } from "./Avatar";
import type { Message, Poll } from "./types";

const QUICK_EMOJI = ["👍", "❤️", "😂", "🔥", "🎉", "👀"];

function pollTimeLeft(poll: Poll): string {
  if (poll.closed) return "Poll ended";
  const ms = new Date(poll.endsAt).getTime() - Date.now();
  if (ms <= 0) return "Poll ended";
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins}m left`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h left`;
  return `${Math.floor(hours / 24)}d left`;
}

function PollBlock({
  poll,
  isAuthor,
  onVote,
  onEnd,
}: {
  poll: Poll;
  isAuthor: boolean;
  onVote: (index: number) => void;
  onEnd: () => void;
}) {
  const showResults = poll.closed || poll.totalVotes > 0;
  return (
    <div className="mt-1.5 max-w-md rounded-lg border border-[#3f4147] bg-[#2b2d31] p-3">
      <div className="mb-2 flex items-center gap-2 text-[11px] font-bold tracking-wide text-[#b5bac1] uppercase">
        <span>📊 Poll</span>
        <span className="font-normal normal-case">{poll.allowMultiple ? "Multiple choice" : "Single choice"}</span>
        <span className="ml-auto font-normal normal-case text-[#949ba4]">{pollTimeLeft(poll)}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {poll.options.map((option, index) => (
          <button
            key={index}
            type="button"
            disabled={poll.closed}
            onClick={() => onVote(index)}
            aria-pressed={option.votedByMe}
            className={`relative overflow-hidden rounded-md border px-2.5 py-1.5 text-left text-sm ${
              option.votedByMe
                ? "border-[#5865F2] bg-[#5865F2]/20 text-white"
                : "border-[#3f4147] bg-[#1e1f22] text-[#dbdee1] hover:border-[#949ba4]"
            } ${poll.closed ? "cursor-not-allowed opacity-80" : ""}`}
          >
            {showResults ? (
              <span
                className="absolute inset-y-0 left-0 bg-[#5865F2]/25"
                style={{ width: `${option.percent}%` }}
                aria-hidden="true"
              />
            ) : null}
            <span className="relative flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{option.label}</span>
              {option.votedByMe ? <span aria-label="You voted for this">✓</span> : null}
              {showResults ? (
                <span className="shrink-0 text-xs font-semibold text-[#b5bac1]">
                  {option.votes} · {option.percent}%
                </span>
              ) : null}
            </span>
          </button>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2 text-xs text-[#949ba4]">
        <span>
          {poll.totalVotes} vote{poll.totalVotes === 1 ? "" : "s"}
        </span>
        {isAuthor && !poll.closed ? (
          <button
            type="button"
            onClick={onEnd}
            className="ml-auto rounded bg-[#2b2d31] px-2 py-1 text-xs font-medium text-[#dbdee1] hover:bg-[#35373c] hover:text-white"
          >
            End poll
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function MessageList({
  messages,
  currentUserId,
  onChanged,
  onReply,
  onCreateThread,
  channelName,
}: {
  messages: Message[];
  currentUserId: string;
  onChanged: () => void;
  onReply: (message: Message) => void;
  onCreateThread?: (message: Message) => void;
  channelName: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  async function react(messageId: string, emoji: string) {
    setError("");
    try {
      await api(`/api/messages?id=${messageId}&action=react`, {
        method: "PUT",
        body: JSON.stringify({ emoji }),
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not react.");
    }
  }

  async function pin(messageId: string) {
    setError("");
    try {
      await api(`/api/messages?id=${messageId}&action=pin`, {
        method: "PUT",
        body: JSON.stringify({ emoji: "📌" }),
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not pin.");
    }
  }

  async function remove(messageId: string) {
    setError("");
    try {
      await api(`/api/messages?id=${messageId}`, { method: "DELETE" });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
    }
  }

  async function votePoll(messageId: string, optionIndex: number) {
    setError("");
    try {
      await api(`/api/messages?id=${messageId}&action=poll-vote`, {
        method: "PUT",
        body: JSON.stringify({ optionIndex }),
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not vote.");
    }
  }

  async function endPoll(messageId: string) {
    setError("");
    try {
      await api(`/api/messages?id=${messageId}&action=poll-end`, {
        method: "PUT",
        body: JSON.stringify({}),
      });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not end poll.");
    }
  }

  async function saveEdit(messageId: string) {
    setError("");
    try {
      await api(`/api/messages?id=${messageId}`, {
        method: "PATCH",
        body: JSON.stringify({ content: editText.trim() }),
      });
      setEditingId(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not edit.");
    }
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col justify-end px-4 pb-2">
        <div className="mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-[#41434a] text-3xl text-white">
          #
        </div>
        <h2 className="text-2xl font-bold text-white">
          Welcome to #{channelName}!
        </h2>
        <p className="text-sm text-[#b5bac1]">
          This is the very beginning of the #{channelName} channel.
        </p>
        {error ? <p className="mt-2 text-sm text-[#f23f43]">{error}</p> : null}
      </div>
    );
  }

  const groupedFlags = messages.map((message, index) => {
    if (index === 0) return { showDay: true, grouped: false };
    const prev = messages[index - 1];
    const showDay = dayKey(message.createdAt) !== dayKey(prev.createdAt);
    const time = new Date(message.createdAt).getTime();
    const prevTime = new Date(prev.createdAt).getTime();
    const grouped =
      !showDay &&
      message.authorId === prev.authorId &&
      time - prevTime < 5 * 60 * 1000 &&
      !message.replyPreview;
    return { showDay, grouped };
  });

  return (
    <div
      ref={scrollRef}
      className="discord-scroll-wide flex-1 overflow-y-auto px-4 pt-4 pb-2"
    >
      {error ? (
        <p role="alert" className="mb-2 text-sm text-[#f23f43]">
          {error}
        </p>
      ) : null}
      {messages.map((message, index) => {
        const { showDay, grouped } = groupedFlags[index];
        const isMine = message.authorId === currentUserId;
        const authorName =
          message.author?.displayName ?? message.author?.username ?? "Unknown";
        const isEditing = editingId === message.id;

        return (
          <div key={message.id}>
            {showDay ? (
              <div className="mt-4 mb-2 flex items-center gap-2">
                <span className="h-px flex-1 bg-[#3f4147]" />
                <span className="text-[11px] font-bold text-[#949ba4]">
                  {formatDayLabel(message.createdAt)}
                </span>
                <span className="h-px flex-1 bg-[#3f4147]" />
              </div>
            ) : null}
            <div
              className="group relative rounded px-2 py-0.5 hover:bg-[#2e3035]"
              onMouseEnter={() => setHoveredId(message.id)}
              onMouseLeave={() => setHoveredId(null)}
            >
              {hoveredId === message.id ? (
                <div className="discord-pop absolute top-[-14px] right-2 z-10 flex items-center gap-0.5 rounded-md border border-[#232428] bg-[#313338] px-1 py-0.5 shadow-lg">
                  {QUICK_EMOJI.slice(0, 4).map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      className="rounded px-1 text-base hover:bg-[#4e5058]"
                      onClick={() => void react(message.id, emoji)}
                      aria-label={`React with ${emoji}`}
                    >
                      {emoji}
                    </button>
                  ))}
                  <button
                    type="button"
                    className="rounded px-1.5 py-0.5 text-xs text-[#b5bac1] hover:bg-[#4e5058] hover:text-white"
                    onClick={() => onReply(message)}
                    aria-label="Reply"
                    title="Reply"
                  >
                    ↩
                  </button>
                  <button
                    type="button"
                    className="rounded px-1.5 py-0.5 text-xs text-[#b5bac1] hover:bg-[#4e5058] hover:text-white"
                    onClick={() => void pin(message.id)}
                    aria-label="Pin message"
                    title="Pin"
                  >
                    📌
                  </button>
                  {onCreateThread && !message.threadId ? (
                    <button
                      type="button"
                      className="rounded px-1.5 py-0.5 text-xs text-[#b5bac1] hover:bg-[#4e5058] hover:text-white"
                      onClick={() => onCreateThread(message)}
                      aria-label="Create thread from message"
                      title="Create Thread"
                    >
                      🧵
                    </button>
                  ) : null}
                  {isMine ? (
                    <>
                      <button
                        type="button"
                        className="rounded px-1.5 py-0.5 text-xs text-[#b5bac1] hover:bg-[#4e5058] hover:text-white"
                        onClick={() => {
                          setEditingId(message.id);
                          setEditText(message.content);
                        }}
                        aria-label="Edit message"
                        title="Edit"
                      >
                        ✎
                      </button>
                      <button
                        type="button"
                        className="rounded px-1.5 py-0.5 text-xs text-[#f23f43] hover:bg-[#4e5058]"
                        onClick={() => void remove(message.id)}
                        aria-label="Delete message"
                        title="Delete"
                      >
                        🗑
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}

              {message.replyPreview ? (
                <div className="mb-0.5 ml-12 flex items-center gap-1.5 text-xs text-[#949ba4]">
                  <span aria-hidden="true">↩</span>
                  <span className="font-semibold">
                    @{message.replyPreview.authorName}
                  </span>
                  <span className="max-w-[420px] truncate">
                    {message.replyPreview.content}
                  </span>
                </div>
              ) : null}

              <div className="flex gap-4">
                {grouped ? (
                  <span className="w-10 shrink-0 pt-1 text-right text-[10px] text-transparent group-hover:text-[#949ba4]">
                    {formatTime(message.createdAt)}
                  </span>
                ) : (
                  <Avatar
                    name={authorName}
                    color={message.author?.avatarColor ?? "#5865F2"}
                    size={40}
                  />
                )}
                <div className="min-w-0 flex-1">
                  {!grouped ? (
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="cursor-pointer font-medium text-white hover:underline">
                        {authorName}
                      </span>
                      {message.pinned ? (
                        <span className="text-[10px] font-bold tracking-wide text-[#f0b232] uppercase">
                          Pinned
                        </span>
                      ) : null}
                      <span className="text-[11px] text-[#949ba4]">
                        Today at {formatTime(message.createdAt)}
                      </span>
                    </div>
                  ) : null}
                  {isEditing ? (
                    <div className="mt-1">
                      <input
                        className="w-full rounded-md bg-[#383a40] px-3 py-2 text-[#dbdee1] outline-none focus:ring-2 focus:ring-[#00a8fc]/60"
                        value={editText}
                        onChange={(e) => setEditText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") void saveEdit(message.id);
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        autoFocus
                        aria-label="Edit message"
                      />
                      <p className="mt-1 text-[11px] text-[#949ba4]">
                        escape to cancel • enter to save
                      </p>
                    </div>
                  ) : (
                    <p className="text-[15px] leading-[1.375rem] break-words whitespace-pre-wrap text-[#dbdee1]">
                      {message.content}
                      {message.editedAt ? (
                        <span className="ml-1.5 text-[10px] text-[#949ba4]">
                          (edited)
                        </span>
                      ) : null}
                    </p>
                  )}
                  {message.poll ? (
                    <PollBlock
                      poll={message.poll}
                      isAuthor={isMine}
                      onVote={(index) => void votePoll(message.id, index)}
                      onEnd={() => void endPoll(message.id)}
                    />
                  ) : null}
                  {message.reactions.length > 0 ? (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {message.reactions.map((reaction) => {
                        const mine = reaction.userIds.includes(currentUserId);
                        return (
                          <button
                            key={reaction.emoji}
                            type="button"
                            onClick={() => void react(message.id, reaction.emoji)}
                            className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-sm ${
                              mine
                                ? "border-[#5865F2] bg-[#5865F2]/25 text-white"
                                : "border-[#3f4147] bg-[#2b2d31] text-[#dbdee1] hover:border-[#949ba4]"
                            }`}
                            aria-label={`React ${reaction.emoji}, ${reaction.userIds.length} reactions`}
                          >
                            <span>{reaction.emoji}</span>
                            <span className="text-xs font-semibold">
                              {reaction.userIds.length}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
