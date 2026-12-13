import { connectDB } from "@/lib/db";
import { handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { dmCreateSchema } from "@/lib/schemas";
import { getOrCreateDM, listUserDMs } from "@/lib/services";
import { serialize } from "@/lib/serialize";

export async function GET() {
  try {
    const session = await requireSession();
    const dms = await listUserDMs(session.userId);
    return ok({ dms });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = dmCreateSchema.parse(await readJson(request));
    const dm = await getOrCreateDM(session.userId, body.userId);
    await connectDB();
    return ok({ dm: serialize(dm) }, 201);
  } catch (error) {
    return handleError(error);
  }
}
