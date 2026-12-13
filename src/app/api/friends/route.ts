import { connectDB } from "@/lib/db";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { Friend, User } from "@/lib/models";
import { friendRequestSchema } from "@/lib/schemas";
import { listFriends, makeSeedKey, requireObjectId } from "@/lib/services";
import { oid, serialize } from "@/lib/serialize";

export async function GET() {
  try {
    const session = await requireSession();
    const friends = await listFriends(session.userId);
    return ok({ friends });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const action = url.searchParams.get("action") ?? "request";
    await connectDB();

    if (action === "request") {
      const body = friendRequestSchema.parse(await readJson(request));
      const target = body.discriminator
        ? await User.findOne({ username: body.username, discriminator: body.discriminator }).lean()
        : await User.findOne({ username: body.username }).lean();
      if (!target) throw new ApiError("We couldn't find that user. Check the username and tag.", 404);
      if (target._id.toString() === session.userId) {
        throw new ApiError("You can't add yourself as a friend.", 400);
      }
      const existing = await Friend.findOne({
        $or: [
          { userId: oid(session.userId), friendId: target._id },
          { userId: target._id, friendId: oid(session.userId) },
        ],
      });
      if (existing) {
        if (existing.status === "accepted") throw new ApiError("You are already friends with this user.", 409);
        if (existing.status === "blocked") throw new ApiError("This friend request can't be sent.", 403);
        throw new ApiError("A friend request already exists between you two.", 409);
      }
      const friend = await Friend.create({
        seedKey: makeSeedKey("friend"),
        userId: oid(session.userId),
        friendId: target._id,
        status: "pending",
        requestedBy: oid(session.userId),
      });
      return ok({ friend: serialize(friend) }, 201);
    }

    if (action === "accept" || action === "decline" || action === "block" || action === "remove") {
      const id = requireObjectId(url.searchParams.get("id"), "friendship");
      const row = await Friend.findById(id);
      if (!row) throw new ApiError("Friendship not found.", 404);
      const isParty =
        row.userId.toString() === session.userId || row.friendId.toString() === session.userId;
      if (!isParty) throw new ApiError("That friendship doesn't involve you.", 403);

      if (action === "accept") {
        if (row.status !== "pending") throw new ApiError("This request is no longer pending.", 409);
        if (row.requestedBy.toString() === session.userId) {
          throw new ApiError("You can't accept your own request.", 400);
        }
        row.status = "accepted";
        await row.save();
        return ok({ friend: serialize(row) });
      }
      if (action === "decline") {
        await Friend.findByIdAndDelete(id);
        return ok({ deleted: true, id });
      }
      if (action === "block") {
        row.status = "blocked";
        await row.save();
        return ok({ friend: serialize(row) });
      }
      await Friend.findByIdAndDelete(id);
      return ok({ deleted: true, id });
    }

    throw new ApiError("Unknown friend action.", 400);
  } catch (error) {
    return handleError(error);
  }
}
