import { connectDB } from "@/lib/db";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { Channel, DM, Message, User } from "@/lib/models";
import { hasPermission } from "@/lib/permissions";
import { getMemberPermissions } from "@/lib/permissions";
import { messageCreateSchema, messageUpdateSchema, pollVoteSchema, reactionSchema } from "@/lib/schemas";
import { applyPollVote, serializePoll } from "@/lib/polls";
import { getChannelMessages, makeSeedKey, requireChannelAccess, requireObjectId } from "@/lib/services";
import { oid, serialize } from "@/lib/serialize";

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const channelId = requireObjectId(url.searchParams.get("channelId"), "channel");
    const limitParam = Number(url.searchParams.get("limit"));
    const limit = Number.isInteger(limitParam) && limitParam > 0 ? limitParam : 50;
    const before = url.searchParams.get("before");
    const messages = await getChannelMessages(channelId, session.userId, { limit, before });
    return ok({ messages });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = messageCreateSchema.parse(await readJson(request));
    await connectDB();
    const channel = await requireChannelAccess(body.channelId, session.userId);

    if (channel.parentThreadId && channel.archivedAt) {
      throw new ApiError("This thread is archived. Unarchive it to send messages.", 403);
    }

    if (channel.serverId) {
      const { permissions } = await getMemberPermissions(
        channel.serverId.toString(),
        session.userId,
      );
      if (!hasPermission(permissions, "SEND_MESSAGES")) {
        throw new ApiError("You do not have permission to send messages in this channel.", 403);
      }
      if (channel.slowmodeSeconds > 0) {
        const recent = await Message.findOne({
          channelId: oid(body.channelId),
          authorId: oid(session.userId),
        }).sort({ createdAt: -1 }).lean();
        if (recent) {
          const createdAt = (recent as unknown as { createdAt?: Date }).createdAt;
          const elapsed = createdAt ? (Date.now() - createdAt.getTime()) / 1000 : Number.POSITIVE_INFINITY;
          if (elapsed < channel.slowmodeSeconds) {
            throw new ApiError(
              `Slowmode is on — wait ${Math.ceil(channel.slowmodeSeconds - elapsed)}s before sending again.`,
              429,
            );
          }
        }
      }
    }

    if (body.replyToId) {
      const reply = await Message.findOne({
        _id: oid(body.replyToId),
        channelId: oid(body.channelId),
      }).lean();
      if (!reply) throw new ApiError("The message you are replying to was not found in this channel.", 404);
    }

    const message = await Message.create({
      seedKey: makeSeedKey("message"),
      channelId: oid(body.channelId),
      serverId: channel.serverId ?? null,
      authorId: oid(session.userId),
      content: body.content,
      replyToId: body.replyToId ? oid(body.replyToId) : null,
      threadId: channel.parentThreadId ?? null,
      editedAt: null,
      pinned: false,
      reactions: [],
      poll: body.poll
        ? {
            options: body.poll.options.map((label) => ({ label, userIds: [] })),
            allowMultiple: body.poll.allowMultiple,
            endsAt: new Date(Date.now() + body.poll.durationHours * 60 * 60 * 1000),
            endedAt: null,
          }
        : null,
    });

    if (!channel.serverId) {
      await DM.findByIdAndUpdate(oid(body.channelId), { lastMessageAt: new Date() });
    }

    if (channel.parentThreadId) {
      // Posting in a thread auto-joins the author as a participant and
      // bumps last-activity for sidebar ordering.
      await Channel.findByIdAndUpdate(oid(body.channelId), {
        $addToSet: { participantIds: oid(session.userId) },
        $set: { lastActivityAt: new Date() },
      });
    }

    const author = await User.findById(session.userId)
      .select("username discriminator displayName avatarColor status")
      .lean();
    return ok(
      {
        message: {
          ...serialize(message),
          poll: message.poll ? serializePoll(message.poll, session.userId) : null,
          author: author
            ? {
                id: author._id.toString(),
                username: author.username,
                discriminator: author.discriminator,
                displayName: author.displayName,
                avatarColor: author.avatarColor,
                status: author.status,
              }
            : null,
        },
      },
      201,
    );
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const id = requireObjectId(url.searchParams.get("id"), "message");
    const body = messageUpdateSchema.parse(await readJson(request));
    await connectDB();
    const message = await Message.findById(id);
    if (!message) throw new ApiError("Message not found.", 404);
    if (message.authorId.toString() !== session.userId) {
      throw new ApiError("You can only edit your own messages.", 403);
    }
    message.content = body.content;
    message.editedAt = new Date();
    await message.save();
    return ok({ message: serialize(message) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const id = requireObjectId(url.searchParams.get("id"), "message");
    await connectDB();
    const message = await Message.findById(id).lean();
    if (!message) throw new ApiError("Message not found.", 404);

    const isAuthor = message.authorId.toString() === session.userId;
    let canModerate = false;
    if (!isAuthor && message.serverId) {
      const { permissions } = await getMemberPermissions(
        message.serverId.toString(),
        session.userId,
      );
      canModerate = hasPermission(permissions, "MANAGE_MESSAGES");
    }
    if (!isAuthor && !canModerate) {
      throw new ApiError("You can only delete your own messages (or moderate with MANAGE_MESSAGES).", 403);
    }
    await Message.findByIdAndDelete(id);
    return ok({ deleted: true, id });
  } catch (error) {
    return handleError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const id = requireObjectId(url.searchParams.get("id"), "message");
    const action = url.searchParams.get("action");
    await connectDB();
    const message = await Message.findById(id);
    if (!message) throw new ApiError("Message not found.", 404);
    await requireChannelAccess(message.channelId.toString(), session.userId);

    if (action === "poll-vote" || action === "poll-end") {
      if (!message.poll) throw new ApiError("That message is not a poll.", 400);
      if (action === "poll-end") {
        if (message.authorId.toString() !== session.userId) {
          throw new ApiError("Only the poll author can end this poll.", 403);
        }
        if (!message.poll.endedAt) {
          message.poll.endedAt = new Date();
          await message.save();
        }
        return ok({ message: { ...serialize(message), poll: serializePoll(message.poll, session.userId) } });
      }
      const vote = pollVoteSchema.parse(await readJson(request));
      message.poll.options = applyPollVote(
        message.poll,
        session.userId,
        vote.optionIndex,
      ) as typeof message.poll.options;
      await message.save();
      return ok({ message: { ...serialize(message), poll: serializePoll(message.poll, session.userId) } });
    }

    const body = reactionSchema.parse(await readJson(request));

    if (action === "pin") {
      if (!message.serverId) throw new ApiError("Pins are only available in servers.", 400);
      const { permissions } = await getMemberPermissions(
        message.serverId.toString(),
        session.userId,
      );
      if (!hasPermission(permissions, "MANAGE_MESSAGES")) {
        throw new ApiError("You need MANAGE_MESSAGES to pin messages.", 403);
      }
      message.pinned = !message.pinned;
      await message.save();
      return ok({ message: serialize(message) });
    }

    const userOid = oid(session.userId);
    const existing = message.reactions.find((r) => r.emoji === body.emoji);
    if (existing) {
      const has = existing.userIds.some((u) => u.toString() === session.userId);
      existing.userIds = has
        ? existing.userIds.filter((u) => u.toString() !== session.userId)
        : [...existing.userIds, userOid];
      if (existing.userIds.length === 0) {
        message.reactions = message.reactions.filter((r) => r.emoji !== body.emoji);
      }
    } else {
      message.reactions.push({ emoji: body.emoji, userIds: [userOid] });
    }
    await message.save();
    return ok({ message: serialize(message) });
  } catch (error) {
    return handleError(error);
  }
}
