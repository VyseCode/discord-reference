import { connectDB } from "@/lib/db";
import { handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { User } from "@/lib/models";
import { profileUpdateSchema } from "@/lib/schemas";
import { publicUser } from "@/lib/serialize";

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = profileUpdateSchema.parse(await readJson(request));
    await connectDB();
    const update: Record<string, unknown> = { lastSeenAt: new Date() };
    if (body.status) update.status = body.status;
    if (body.customStatus !== undefined) update.customStatus = body.customStatus;
    const user = await User.findByIdAndUpdate(session.userId, { $set: update }, { returnDocument: "after" });
    return ok({ user: user ? publicUser(user) : null });
  } catch (error) {
    return handleError(error);
  }
}
