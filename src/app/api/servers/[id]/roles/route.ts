import { connectDB } from "@/lib/db";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { Member, Role } from "@/lib/models";
import { PERMISSIONS } from "@/lib/permissions";
import { roleCreateSchema, roleUpdateSchema } from "@/lib/schemas";
import { makeSeedKey, requireObjectId, requirePermission } from "@/lib/services";
import { oid, serialize } from "@/lib/serialize";

function validatePermissions(permissions: string[]) {
  for (const p of permissions) {
    if (!(PERMISSIONS as readonly string[]).includes(p)) {
      throw new ApiError(`Unknown permission: ${p}`, 400);
    }
  }
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await context.params;
    requireObjectId(id, "server");
    await connectDB();
    const roles = await Role.find({ serverId: oid(id) }).sort({ position: -1 }).lean();
    void session;
    return ok({ roles: roles.map((r) => serialize(r as never)) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession();
    const { id } = await context.params;
    requireObjectId(id, "server");
    const body = roleCreateSchema.parse(await readJson(request));
    if (body.serverId !== id) throw new ApiError("Server mismatch.", 400);
    validatePermissions(body.permissions);
    await connectDB();
    await requirePermission(id, session.userId, "MANAGE_ROLES");
    const max = await Role.findOne({ serverId: oid(id) }).sort({ position: -1 }).lean();
    const role = await Role.create({
      seedKey: makeSeedKey("role"),
      serverId: oid(id),
      name: body.name,
      color: body.color,
      permissions: body.permissions,
      position: (max?.position ?? 0) + 1,
      hoist: body.hoist,
      mentionable: body.mentionable,
    });
    return ok({ role: serialize(role) }, 201);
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
    const roleId = requireObjectId(url.searchParams.get("roleId"), "role");
    const body = roleUpdateSchema.parse(await readJson(request));
    if (body.permissions) validatePermissions(body.permissions);
    await connectDB();
    await requirePermission(id, session.userId, "MANAGE_ROLES");
    const role = await Role.findOne({ _id: oid(roleId), serverId: oid(id) });
    if (!role) throw new ApiError("Role not found in this server.", 404);
    if (role.name === "@everyone") {
      throw new ApiError("The @everyone role cannot be renamed or deleted here.", 400);
    }
    const updated = await Role.findByIdAndUpdate(roleId, { $set: body }, { returnDocument: "after" });
    return ok({ role: serialize(updated!) });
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
    const roleId = requireObjectId(url.searchParams.get("roleId"), "role");
    await connectDB();
    await requirePermission(id, session.userId, "MANAGE_ROLES");
    const role = await Role.findOne({ _id: oid(roleId), serverId: oid(id) }).lean();
    if (!role) throw new ApiError("Role not found in this server.", 404);
    if (role.name === "@everyone") throw new ApiError("The @everyone role cannot be deleted.", 400);
    await Role.findByIdAndDelete(roleId);
    await Member.updateMany(
      { serverId: oid(id) },
      { $pull: { roleIds: oid(roleId) } },
    );
    return ok({ deleted: true, id: roleId });
  } catch (error) {
    return handleError(error);
  }
}
