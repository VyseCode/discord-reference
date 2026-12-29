import { createHmac, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { User } from "../models";
import { connectDB } from "./db";

const SESSION_SECONDS = 7 * 24 * 60 * 60;

function secret(): string {
  const value = process.env.AUTH_SECRET || process.env.JWT_SECRET;
  if (value) return value;
  if (process.env.NODE_ENV === "production") throw new Error("AUTH_SECRET is required in production");
  return "discord-clone-development-only-secret";
}

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function signToken(id: string): string {
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({ sub: id, issuedAt: Date.now(), iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS });
  const data = header + "." + payload;
  return data + "." + createHmac("sha256", secret()).update(data).digest("base64url");
}

export function verifyTokenPayload(token: string): { id: string; issuedAt: number } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || token.length > 2048) return null;
    const expected = createHmac("sha256", secret()).update(parts[0] + "." + parts[1]).digest();
    const signature = Buffer.from(parts[2], "base64url");
    if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (typeof payload.sub !== "string" || !/^[a-f\d]{24}$/i.test(payload.sub) ||
        typeof payload.exp !== "number" || payload.exp <= Math.floor(Date.now() / 1000) ||
        typeof payload.issuedAt !== "number") return null;
    return { id: payload.sub, issuedAt: payload.issuedAt };
  } catch {
    return null;
  }
}

export function verifyToken(token: string): string | null {
  return verifyTokenPayload(token)?.id ?? null;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}

export function sessionCookie(token: string, maxAge = SESSION_SECONDS): string {
  const secure = process.env.NODE_ENV === "production" && process.env.AUTH_COOKIE_SECURE !== "false";
  return `session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

export function tokenFromRequest(request: Request): string | null {
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.split(";").map(part => part.trim()).find(part => part.startsWith("session="));
  return match ? match.slice(8) : null;
}

export async function getUser(request: Request) {
  const token = tokenFromRequest(request);
  const claims = token && verifyTokenPayload(token);
  if (!claims) return null;
  await connectDB();
  const user = await User.findById(claims.id).select("-passwordHash");
  if (!user || (user.passwordChangedAt && new Date(user.passwordChangedAt).getTime() > claims.issuedAt)) return null;
  return user;
}

// Return an explicit allowlist so credentials cannot leak through API responses.
export function publicUser(user: any) {
  return {
    id: String(user._id ?? user.id),
    _id: String(user._id ?? user.id),
    username: user.username,
    displayName: user.displayName || user.username,
    avatar: user.avatar || "",
    banner: user.banner || "",
    status: user.status === "invisible" ? "offline" : user.status || "online",
    rewardBadge: user.settings?.rewards?.equippedBadge || undefined,
    rewardBanner: user.settings?.rewards?.equippedBanner || undefined,
    customStatus: user.customStatus || "",
    bio: user.bio || "",
    createdAt: user.createdAt,
  };
}
