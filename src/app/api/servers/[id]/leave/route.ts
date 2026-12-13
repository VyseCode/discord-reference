import { handleError, ok } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { leaveServer, requireObjectId } from "@/lib/services";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await context.params;
    requireObjectId(id, "server");
    const result = await leaveServer(id, session.userId);
    return ok(result);
  } catch (error) {
    return handleError(error);
  }
}
