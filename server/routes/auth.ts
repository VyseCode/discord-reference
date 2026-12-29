import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { User } from "../../models";
import { connectDB } from "../db";
import { getUser, hashPassword, publicUser, sessionCookie, signToken, verifyPassword } from "../auth";
import { fail, json, readJson } from "../http";

const WINDOW_MS = 10 * 60 * 1000;
let rateIndex: Promise<unknown> | undefined;

async function checkRateLimit(request: Request, action: string) {
  await connectDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database unavailable");
  const limits = db.collection("auth_rate_limits");
  rateIndex ??= limits.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }).catch(error => {
    rateIndex = undefined;
    throw error;
  });
  await rateIndex;
  // Configure the reverse proxy to overwrite forwarded headers in production.
  const address = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const bucket = Math.floor(Date.now() / WINDOW_MS);
  const key = createHash("sha256").update(action + ":" + address + ":" + bucket).digest("hex");
  const entry = await limits.findOneAndUpdate(
    { _id: key as any },
    { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 2) * WINDOW_MS) } },
    { upsert: true, returnDocument: "after" }
  );
  if ((entry as any)?.count > 30) fail("Too many attempts. Please try again later.", 429);
}

function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  try {
    const expected = process.env.APP_URL ? new URL(process.env.APP_URL).origin : new URL(request.url).origin;
    const host = request.headers.get("host");
    const actual = new URL(origin);
    if (actual.origin !== expected && (process.env.APP_URL || !host || actual.host !== host)) fail("Invalid origin", 403);
  } catch {
    fail("Invalid origin", 403);
  }
}

function credentials(body: Record<string, any>) {
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!password || Buffer.byteLength(password, "utf8") > 72) fail("Invalid password");
  return { email, password };
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== "auth" || path.length !== 2) return null;
  const action = path[1];
  if (action === "me" && request.method === "GET") {
    const user = await getUser(request);
    if (!user) fail("Authentication required", 401);
    return json({ user: publicUser(user) });
  }
  if (!["register", "login", "logout"].includes(action) || request.method !== "POST") return null;
  checkOrigin(request);
  if (action === "logout") return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
  await checkRateLimit(request, action);
  const body = await readJson(request);
  const { email, password } = credentials(body);
  if (action === "register") {
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const displayName = typeof body.displayName === "string" ? body.displayName.trim() : username;
    if (!/^[a-z0-9_.]{2,32}$/.test(username)) fail("Username must be 2–32 letters, numbers, periods or underscores");
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Invalid email address");
    if (password.length < 8) fail("Password must be at least 8 characters");
    if (!displayName || displayName.length > 32) fail("Display name must be 1–32 characters");
    const passwordHash = await hashPassword(password);
    let user;
    try {
      user = await User.create({ username, email, passwordHash, displayName, status: "online" });
    } catch (error: any) {
      if (error?.code === 11000) fail("Email or username is already in use", 409);
      throw error;
    }
    return json({ user: publicUser(user) }, 201, { "Set-Cookie": sessionCookie(signToken(String(user._id))) });
  }
  const loginName = email || (typeof body.username === "string" ? body.username.trim().toLowerCase() : "");
  if (!loginName || loginName.length > 254) fail("Invalid email or password", 401);
  const user = await User.findOne(loginName.includes("@") ? { email: loginName } : { username: loginName }).select("+passwordHash");
  if (!user || !(await verifyPassword(password, user.passwordHash))) fail("Invalid email or password", 401);
  return json({ user: publicUser(user) }, 200, { "Set-Cookie": sessionCookie(signToken(String(user._id))) });
}
