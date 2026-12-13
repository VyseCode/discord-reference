import { connectDB } from "@/lib/db";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { Server } from "@/lib/models";
import { serverCreateSchema } from "@/lib/schemas";
import { createServerForUser, listUserServers, requireObjectId } from "@/lib/services";
import { serialize } from "@/lib/serialize";

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    if (url.searchParams.get("discover") === "1") {
      await connectDB();
      const servers = await Server.find({ discoverable: true })
        .sort({ memberCount: -1 })
        .limit(50)
        .lean();
      return ok({ servers: servers.map((s) => serialize(s as never)) });
    }
    const servers = await listUserServers(session.userId);
    return ok({ servers });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const body = serverCreateSchema.parse(await readJson(request));
    const server = await createServerForUser(session.userId, body);
    return ok({ server: serialize(server) }, 201);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const id = requireObjectId(url.searchParams.get("id"), "server");
    const { serverUpdateSchema } = await import("@/lib/schemas");
    const { requirePermission } = await import("@/lib/services");
    const body = serverUpdateSchema.parse(await readJson(request));
    await connectDB();
    await requirePermission(id, session.userId, "MANAGE_SERVER");
    const server = await Server.findByIdAndUpdate(id, { $set: body }, { returnDocument: "after" });
    if (!server) throw new ApiError("Server not found.", 404);
    return ok({ server: serialize(server) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const id = requireObjectId(url.searchParams.get("id"), "server");
    await connectDB();
    const server = await Server.findById(id).lean();
    if (!server) throw new ApiError("Server not found.", 404);
    if (server.ownerId.toString() !== session.userId) {
      throw new ApiError("Only the server owner can delete this server.", 403);
    }
    const { deleteServerCascade } = await import("@/lib/services");
    await deleteServerCascade(id);
    return ok({ deleted: true, id });
  } catch (error) {
    return handleError(error);
  }
}
