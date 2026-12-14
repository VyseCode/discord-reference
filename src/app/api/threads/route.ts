import { connectDB } from "@/lib/db";
import { handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { threadArchiveSchema, threadCreateSchema } from "@/lib/schemas";
import { createThread, requireObjectId, setThreadArchived } from "@/lib/services";
import { serialize } from "@/lib/serialize";

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = threadCreateSchema.parse(await readJson(request));
    const thread = await createThread(body.channelId, session.userId, body.name);
    return ok({ thread: serialize(thread) }, 201);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const id = requireObjectId(url.searchParams.get("id"), "thread");
    const body = threadArchiveSchema.parse(await readJson(request));
    await connectDB();
    const thread = await setThreadArchived(id, session.userId, body.archived);
    return ok({ thread: serialize(thread) });
  } catch (error) {
    return handleError(error);
  }
}
