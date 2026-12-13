import { connectDB } from "@/lib/db";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { Member, Role, Server } from "@/lib/models";
import { memberUpdateSchema } from "@/lib/schemas";
import { requireMembership, requireObjectId, requirePermission } from "@/lib/services";
import { oid, serialize } from "@/lib/serialize";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await context.params;
    requireObjectId(id, "server");
    await connectDB();
    await requireMembership(id, session.userId);
    const members = await Member.find({ serverId: oid(id) }).lean();
    return ok({ members: members.map((m) => serialize(m as never)) });
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await context.params;
    requireObjectId(id, "server");
    const url = new URL(request.url);
    const memberId = requireObjectId(url.searchParams.get("memberId"), "member");
    const body = memberUpdateSchema.parse(await readJson(request));
    await connectDB();

    const server = await Server.findById(id).lean();
    if (!server) throw new ApiError("Server not found.", 404);
    const target = await Member.findById(memberId);
    if (!target || target.serverId.toString() !== id) {
      throw new ApiError("Member not found in this server.", 404);
    }

    const isSelf = target.userId.toString() === session.userId;
    const isOwner = server.ownerId.toString() === session.userId;
    if (!isSelf && !isOwner) {
      await requirePermission(id, session.userId, "MANAGE_ROLES");
    }
    if (body.roleIds !== undefined && !isOwner && !isSelf) {
      // Non-owners managing others need MANAGE_ROLES (checked above).
    }
    if (body.roleIds !== undefined) {
      const roles = await Role.find({ _id: { $in: body.roleIds }, serverId: oid(id) }).lean();
      if (roles.length !== new Set(body.roleIds).size) {
        throw new ApiError("One or more roles do not belong to this server.", 400);
      }
    }
    const update: Record<string, unknown> = {};
    if (body.nickname !== undefined) update.nickname = body.nickname;
    if (body.roleIds !== undefined) update.roleIds = body.roleIds.map((r) => oid(r));
    const updated = await Member.findByIdAndUpdate(memberId, { $set: update }, { returnDocument: "after" });
    return ok({ member: serialize(updated!) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await context.params;
    requireObjectId(id, "server");
    const url = new URL(request.url);
    const memberId = requireObjectId(url.searchParams.get("memberId"), "member");
    await connectDB();
    const server = await Server.findById(id).lean();
    if (!server) throw new ApiError("Server not found.", 404);
    const target = await Member.findById(memberId).lean();
    if (!target || target.serverId.toString() !== id) {
      throw new ApiError("Member not found in this server.", 404);
    }
    if (target.userId.toString() === server.ownerId.toString()) {
      throw new ApiError("The server owner cannot be removed.", 400);
    }
    const isOwner = server.ownerId.toString() === session.userId;
    if (!isOwner) {
      await requirePermission(id, session.userId, "KICK_MEMBERS");
    }
    await Member.findByIdAndDelete(memberId);
    await Server.findByIdAndUpdate(id, { $inc: { memberCount: -1 } });
    return ok({ removed: true, id: memberId });
  } catch (error) {
    return handleError(error);
  }
}
