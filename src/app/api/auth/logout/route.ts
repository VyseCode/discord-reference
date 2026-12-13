import { cookies } from "next/headers";
import { connectDB } from "@/lib/db";
import { User } from "@/lib/models";
import { handleError, ok } from "@/lib/api";
import { getSession, SESSION_COOKIE } from "@/lib/auth";

export async function POST() {
  try {
    const session = await getSession();
    if (session) {
      await connectDB();
      await User.findByIdAndUpdate(session.userId, {
        status: "invisible",
        lastSeenAt: new Date(),
      });
    }
    const cookieStore = await cookies();
    cookieStore.delete(SESSION_COOKIE);
    return ok({ ok: true });
  } catch (error) {
    return handleError(error);
  }
}
