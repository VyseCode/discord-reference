import assert from "node:assert/strict";
import test from "node:test";
import { Types } from "mongoose";
import { messageCreateSchema, pollCreateSchema, pollVoteSchema } from "../src/lib/schemas";
import { applyPollVote, isPollClosed, serializePoll, type PollLike } from "../src/lib/polls";

const oid = "0123456789abcdef01234567";
const userA = new Types.ObjectId().toString();
const userB = new Types.ObjectId().toString();

function makePoll(overrides: Partial<PollLike> = {}): PollLike {
  return {
    options: [
      { label: "Friday", userIds: [] },
      { label: "Saturday", userIds: [] },
      { label: "Sunday", userIds: [] },
    ],
    allowMultiple: false,
    endsAt: new Date(Date.now() + 60 * 60 * 1000),
    endedAt: null,
    ...overrides,
  };
}

test("poll create schema enforces 2-4 non-empty options", () => {
  assert.equal(pollCreateSchema.safeParse({ options: ["Yes", "No"] }).success, true);
  assert.equal(pollCreateSchema.safeParse({ options: ["Only one"] }).success, false);
  assert.equal(pollCreateSchema.safeParse({ options: ["a", "b", "c", "d", "e"] }).success, false);
  assert.equal(pollCreateSchema.safeParse({ options: ["a", "  "] }).success, false);
  assert.equal(pollCreateSchema.safeParse({ options: ["a", "b"], durationHours: 999 }).success, false);
  const parsed = pollCreateSchema.parse({ options: ["a", "b"] });
  assert.equal(parsed.allowMultiple, false);
  assert.equal(parsed.durationHours, 24);
});

test("message create accepts an optional poll payload", () => {
  assert.equal(
    messageCreateSchema.safeParse({
      channelId: oid,
      content: "Lunch Friday?",
      poll: { options: ["Pizza", "Sushi"], allowMultiple: false, durationHours: 1 },
    }).success,
    true,
  );
  assert.equal(
    messageCreateSchema.safeParse({ channelId: oid, content: "Lunch Friday?", poll: { options: ["Pizza"] } }).success,
    false,
  );
});

test("poll vote schema bounds the option index", () => {
  assert.equal(pollVoteSchema.safeParse({ optionIndex: 0 }).success, true);
  assert.equal(pollVoteSchema.safeParse({ optionIndex: 3 }).success, true);
  assert.equal(pollVoteSchema.safeParse({ optionIndex: 4 }).success, false);
  assert.equal(pollVoteSchema.safeParse({ optionIndex: -1 }).success, false);
});

test("single-choice voting moves the vote and retracts on re-vote", () => {
  let options = applyPollVote(makePoll(), userA, 0);
  assert.deepEqual(options.map((o) => o.userIds.length), [1, 0, 0]);

  options = applyPollVote({ ...makePoll(), options }, userA, 1);
  assert.deepEqual(options.map((o) => o.userIds.length), [0, 1, 0]);

  options = applyPollVote({ ...makePoll(), options }, userA, 1);
  assert.deepEqual(options.map((o) => o.userIds.length), [0, 0, 0]);
});

test("multiple-choice voting toggles options independently", () => {
  let options = applyPollVote(makePoll({ allowMultiple: true }), userA, 0);
  options = applyPollVote({ ...makePoll({ allowMultiple: true }), options }, userA, 2);
  assert.deepEqual(options.map((o) => o.userIds.length), [1, 0, 1]);

  options = applyPollVote({ ...makePoll({ allowMultiple: true }), options }, userA, 0);
  assert.deepEqual(options.map((o) => o.userIds.length), [0, 0, 1]);
});

test("votes are rejected after expiry or manual end", () => {
  const expired = makePoll({ endsAt: new Date(Date.now() - 1000) });
  assert.equal(isPollClosed(expired), true);
  assert.throws(() => applyPollVote(expired, userA, 0), /ended/);

  const ended = makePoll({ endedAt: new Date() });
  assert.equal(isPollClosed(ended), true);
  assert.throws(() => applyPollVote(ended, userA, 0), /ended/);

  assert.throws(() => applyPollVote(makePoll(), userA, 9), /does not exist/);
});

test("serializePoll reports counts, percentages, and my votes", () => {
  const poll = makePoll({
    options: [
      { label: "Friday", userIds: [userA, userB] },
      { label: "Saturday", userIds: [userA] },
      { label: "Sunday", userIds: [] },
    ],
  });
  const serialized = serializePoll(poll, userA);
  assert.equal(serialized.totalVotes, 3);
  assert.equal(serialized.closed, false);
  assert.deepEqual(serialized.options.map((o) => o.votes), [2, 1, 0]);
  assert.deepEqual(serialized.options.map((o) => o.percent), [67, 33, 0]);
  assert.deepEqual(serialized.options.map((o) => o.votedByMe), [true, true, false]);
});
