import { connectDB } from "@/lib/db";
import { handleError, ok } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { Server } from "@/lib/models";
import { escapeRegex, serialize } from "@/lib/serialize";

export async function GET(request: Request) {
  try {
    await requireSession();
    const url = new URL(request.url);
    const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
    await connectDB();
    const filter: Record<string, unknown> = { discoverable: true };
    if (q) {
      const regex = new RegExp(escapeRegex(q), "i");
      filter.$or = [{ name: regex }, { description: regex }];
    }
    const servers = await Server.find(filter).sort({ memberCount: -1 }).limit(50).lean();
    return ok({ servers: servers.map((s) => serialize(s as never)) });
  } catch (error) {
    return handleError(error);
  }
}
