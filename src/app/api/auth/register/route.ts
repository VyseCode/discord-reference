import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import { connectDB } from "@/lib/db";
import { User } from "@/lib/models";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { SESSION_COOKIE, sessionCookieOptions, signSession } from "@/lib/auth";
import { registerSchema } from "@/lib/schemas";
import { publicUser } from "@/lib/serialize";

const AVATAR_COLORS = [
  "#5865F2", "#EB459E", "#57F287", "#FEE75C", "#ED4245",
  "#9B59B6", "#E67E22", "#1ABC9C", "#3498DB", "#E91E63",
];

export async function POST(request: Request) {
  try {
    const body = registerSchema.parse(await readJson(request));
    await connectDB();

    if (await User.exists({ email: body.email })) {
      throw new ApiError("An account with that email already exists.", 409);
    }

    const usernameTaken = await User.exists({ username: body.username });
    if (usernameTaken) {
      throw new ApiError("That username is already taken. Try adding numbers or underscores.", 409);
    }

    const passwordHash = await bcrypt.hash(body.password, 12);
    const discriminator = String(randomInt(1000, 10000));
    const user = await User.create({
      seedKey: `user-${body.email}`,
      username: body.username,
      discriminator,
      displayName: body.displayName ?? body.username,
      email: body.email,
      password: passwordHash,
      avatarColor: AVATAR_COLORS[randomInt(0, AVATAR_COLORS.length)],
      bio: "",
      status: "online",
      customStatus: "",
      lastSeenAt: new Date(),
    });

    const token = await signSession({ userId: user._id.toString(), email: user.email });
    const cookieStore = await cookies();
    cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions());

    return ok({ user: publicUser(user) }, 201);
  } catch (error) {
    return handleError(error);
  }
}
