import { Types } from "mongoose";
import { ApiError } from "@/lib/api";

export type PollOptionLike = {
  label: string;
  userIds: Array<Types.ObjectId | string>;
};

export type PollLike = {
  options: PollOptionLike[];
  allowMultiple: boolean;
  endsAt: Date | string;
  endedAt: Date | string | null;
};

function sameUser(id: Types.ObjectId | string, userId: string): boolean {
  return id.toString() === userId;
}

/** A poll is closed once the author ended it or its deadline has passed. */
export function isPollClosed(poll: PollLike, now: Date = new Date()): boolean {
  if (poll.endedAt) return true;
  return new Date(poll.endsAt).getTime() <= now.getTime();
}

/**
 * Apply one user's vote to a poll's options (pure; returns new options).
 * Single-choice: voting for a new option moves the vote; voting for the
 * current option again retracts it. Multiple-choice: each option toggles
 * independently. Throws ApiError when the poll is closed or the index is
 * out of range.
 */
export function applyPollVote(
  poll: PollLike,
  userId: string,
  optionIndex: number,
  now: Date = new Date(),
): PollOptionLike[] {
  if (isPollClosed(poll, now)) {
    throw new ApiError("This poll has ended — voting is closed.", 403);
  }
  if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= poll.options.length) {
    throw new ApiError("That poll option does not exist.", 400);
  }

  const next: PollOptionLike[] = poll.options.map((opt) => ({
    label: opt.label,
    userIds: [...opt.userIds],
  }));

  const target = next[optionIndex];
  const alreadyVoted = target.userIds.some((id) => sameUser(id, userId));

  if (!poll.allowMultiple) {
    for (const opt of next) {
      opt.userIds = opt.userIds.filter((id) => !sameUser(id, userId));
    }
  }

  if (alreadyVoted) {
    target.userIds = target.userIds.filter((id) => !sameUser(id, userId));
  } else {
    target.userIds = [...target.userIds, new Types.ObjectId(userId)];
  }
  return next;
}

/** Serialize a poll for the client, adding derived vote totals/percentages. */
export function serializePoll(poll: PollLike, currentUserId?: string, now: Date = new Date()) {
  const totalVotes = poll.options.reduce((sum, opt) => sum + opt.userIds.length, 0);
  const closed = isPollClosed(poll, now);
  return {
    options: poll.options.map((opt) => ({
      label: opt.label,
      userIds: opt.userIds.map((id) => id.toString()),
      votes: opt.userIds.length,
      percent: totalVotes > 0 ? Math.round((opt.userIds.length / totalVotes) * 100) : 0,
      votedByMe: currentUserId
        ? opt.userIds.some((id) => sameUser(id, currentUserId))
        : false,
    })),
    allowMultiple: poll.allowMultiple,
    endsAt: new Date(poll.endsAt).toISOString(),
    endedAt: poll.endedAt ? new Date(poll.endedAt).toISOString() : null,
    closed,
    totalVotes,
  };
}
