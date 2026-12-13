import { connectDB } from "@/lib/db";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { User } from "@/lib/models";
import { profileUpdateSchema } from "@/lib/schemas";
import { escapeRegex, publicUser } from "@/lib/serialize";

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 64);
    await connectDB();
    if (!q) return ok({ users: [] });
    const regex = new RegExp(escapeRegex(q), "i");
    const users = await User.find({
      _id: { $ne: session.userId },
      $or: [{ username: regex }, { displayName: regex }],
    })
      .select("username discriminator displayName avatarColor bio status customStatus")
      .limit(20)
      .lean();
    return ok({
      users: users.map((u) => ({
        id: u._id.toString(),
        username: u.username,
        discriminator: u.discriminator,
        displayName: u.displayName,
        avatarColor: u.avatarColor,
        bio: u.bio,
        status: u.status,
        customStatus: u.customStatus,
      })),
    });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    const body = profileUpdateSchema.parse(await readJson(request));
    await connectDB();
    const user = await User.findByIdAndUpdate(
      session.userId,
      { $set: body },
      { returnDocument: "after" },
    );
    if (!user) throw new ApiError("User not found.", 404);
    return ok({ user: publicUser(user) });
  } catch (error) {
    return handleError(error);
  }
}
