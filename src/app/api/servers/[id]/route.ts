import { handleError, ok } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { getServerBootstrap, requireObjectId } from "@/lib/services";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await context.params;
    requireObjectId(id, "server");
    const data = await getServerBootstrap(id, session.userId);
    return ok(data);
  } catch (error) {
    return handleError(error);
  }
}
