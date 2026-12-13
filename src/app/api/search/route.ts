import { handleError, ok } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { searchMessages } from "@/lib/services";

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const q = url.searchParams.get("q") ?? "";
    const limitParam = Number(url.searchParams.get("limit"));
    const limit = Number.isInteger(limitParam) && limitParam > 0 ? limitParam : 30;
    const results = await searchMessages(session.userId, q, limit);
    return ok({ results });
  } catch (error) {
    return handleError(error);
  }
}
