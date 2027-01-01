import { User } from "../../models";
import { hashPassword, verifyPassword, publicUser, sessionCookie, signToken } from "../auth";
import { fail, json, readJson, requireUser } from "../http";

const statuses = ["online", "idle", "dnd", "invisible"];
const themes = ["dark", "light", "system", "midnight"];

function optionalString(value: unknown, label: string, max: number): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length > max) fail(`${label} must be a string of at most ${max} characters`);
  return value.trim();
}

function imageUrl(value: unknown, label: string): string | undefined {
  const url = optionalString(value, label, 2048);
  if (url === undefined || url === "") return url;
  if (url.startsWith("/api/") && !url.startsWith("//")) return url;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password) return url;
  } catch { /* Reject malformed URLs below. */ }
  return fail(`${label} must be an HTTPS URL or an uploaded image`);
}

function settingsUser(user: any) {
  return { ...publicUser(user), status: user.status, settings: user.settings || {}, email: user.email, customStatus: user.customStatus || "", banner: user.banner || "" };
}

async function publishPresence(userId: string): Promise<void> {
  const secret = process.env.REALTIME_INTERNAL_SECRET || process.env.AUTH_SECRET || process.env.JWT_SECRET ||
    (process.env.NODE_ENV === "production" ? "" : "discord-clone-development-only-secret");
  if (!secret) return;
  const base = process.env.REALTIME_INTERNAL_URL || process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001";
  try {
    await fetch(`${base.replace(/\/$/, "")}/internal/presence`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ userId }),
      signal: AbortSignal.timeout(1000),
      cache: "no-store",
    });
  } catch {
    // The persisted profile remains available when realtime is offline.
  }
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== "settings") return null;
  const section = path[1];
  if (path.length > 2 || (section && !["profile", "preferences", "status", "password"].includes(section))) return null;
  const method = request.method.toUpperCase();
  if ((!section && method !== "GET") ||
      (section === "password" && method !== "POST") ||
      (section && section !== "password" && method !== "PATCH" && method !== "PUT")) return null;

  const user = await requireUser(request);
  if (!section) return json({ user: settingsUser(user), preferences: user.settings || {} });
  const body = await readJson(request);

  if (section === "password") {
    const { currentPassword, newPassword } = body;
    if (typeof currentPassword !== "string" || Buffer.byteLength(currentPassword, "utf8") > 72 ||
        typeof newPassword !== "string" || newPassword.length < 8 || Buffer.byteLength(newPassword, "utf8") > 72) {
      fail("Enter your current password and a new password of at least 8 characters and at most 72 UTF-8 bytes");
    }
    const credential = await User.findById(user._id).select("+passwordHash");
    if (!credential || !await verifyPassword(currentPassword, credential.passwordHash)) fail("Current password is incorrect", 403);
    credential.passwordHash = await hashPassword(newPassword);
    credential.passwordChangedAt = new Date();
    await credential.save();
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(signToken(String(user._id))) });
  }

  if (section === "profile" || section === "status") {
    if (section === "profile") {
      const displayName = optionalString(body.displayName, "Display name", 32);
      const bio = optionalString(body.bio, "Bio", 190);
      const avatar = imageUrl(body.avatar, "Avatar");
      const banner = imageUrl(body.banner, "Banner");
      if (displayName !== undefined) {
        if (!displayName) fail("Display name cannot be empty");
        user.displayName = displayName;
      }
      if (bio !== undefined) user.bio = bio;
      if (avatar !== undefined) user.avatar = avatar;
      if (banner !== undefined) user.banner = banner;
    }
    const customStatus = optionalString(body.customStatus, "Custom status", 128);
    if (customStatus !== undefined) user.customStatus = customStatus;
    if (body.status !== undefined) {
      if (!statuses.includes(body.status)) fail("Invalid status");
      user.status = body.status;
    }
    await user.save();
    await publishPresence(String(user._id));
    return json({ user: settingsUser(user) });
  }

  const incoming = body.preferences && typeof body.preferences === "object" && !Array.isArray(body.preferences)
    ? body.preferences : body;
  const preferences: Record<string, unknown> = {};
  if (incoming.theme !== undefined) {
    if (!themes.includes(incoming.theme)) fail("Invalid theme");
    preferences.theme = incoming.theme;
  }
  if (incoming.messageDisplay !== undefined) {
    if (!["cozy", "compact"].includes(incoming.messageDisplay)) fail("Invalid message display");
    preferences.messageDisplay = incoming.messageDisplay;
  }
  if (incoming.fontScale !== undefined) {
    if (typeof incoming.fontScale !== "number" || !Number.isFinite(incoming.fontScale) || incoming.fontScale < 0.75 || incoming.fontScale > 2) fail("Invalid font scale");
    preferences.fontScale = incoming.fontScale;
  }
  for (const key of ["compact", "showTimestamps", "notificationSounds", "desktopNotifications", "allowDirectMessages", "allowFriendRequests", "reducedMotion"]) {
    if (incoming[key] !== undefined) {
      if (typeof incoming[key] !== "boolean") fail(`Invalid ${key}`);
      preferences[key] = incoming[key];
    }
  }
  if (incoming.messageFontSize !== undefined) {
    if (typeof incoming.messageFontSize !== "number" || !Number.isFinite(incoming.messageFontSize) ||
        incoming.messageFontSize < 12 || incoming.messageFontSize > 22) fail("Invalid message font size");
    preferences.messageFontSize = incoming.messageFontSize;
  }
  for (const key of ["inputDeviceId", "outputDeviceId"]) {
    if (incoming[key] !== undefined) {
      const value = optionalString(incoming[key], key, 256);
      preferences[key] = value;
    }
  }
  for (const key of ["inputVolume", "outputVolume"]) {
    if (incoming[key] !== undefined) {
      const value = incoming[key];
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) fail(`Invalid ${key}`);
      preferences[key] = value;
    }
  }
  const updates = Object.fromEntries(Object.entries(preferences).map(([key, value]) => ["settings." + key, value]));
  const updated = Object.keys(updates).length
    ? await User.findByIdAndUpdate(user._id, { $set: updates }, { returnDocument: 'after' })
    : user;
  if (!updated) fail("User not found", 404);
  return json({ preferences: updated.settings || {}, user: settingsUser(updated) });
}
