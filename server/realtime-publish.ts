// Publishing is best-effort. Persisted messages remain available through the API
// when the realtime service is temporarily unavailable.
export type MessageEvent = "message:new" | "message:update" | "message:delete" | "message:reaction";

export async function publishRealtime(channelId: string, event: MessageEvent, data: unknown): Promise<void> {
  const secret = process.env.REALTIME_INTERNAL_SECRET || process.env.AUTH_SECRET || process.env.JWT_SECRET ||
    (process.env.NODE_ENV === "production" ? "" : "discord-clone-development-only-secret");
  if (!secret) return;
  const base = process.env.REALTIME_INTERNAL_URL || process.env.NEXT_PUBLIC_SOCKET_URL || "http://localhost:3001";
  const url = (base.endsWith("/") ? base.slice(0, -1) : base) + "/internal/publish";
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify({ channelId, event, data }),
      signal: AbortSignal.timeout(1200),
      cache: "no-store",
    });
  } catch {
    // Clients reconcile against the persisted API on reconnect.
  }
}
