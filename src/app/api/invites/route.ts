import { connectDB } from "@/lib/db";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { Invite, Server } from "@/lib/models";
import { inviteCreateSchema, inviteJoinSchema } from "@/lib/schemas";
import { joinServerByInvite, makeInviteCode, makeSeedKey, requireObjectId, requirePermission } from "@/lib/services";
import { oid, serialize } from "@/lib/serialize";

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const action = url.searchParams.get("action") ?? "create";
    await connectDB();

    if (action === "join") {
      const body = inviteJoinSchema.parse(await readJson(request));
      const { server, alreadyMember } = await joinServerByInvite(session.userId, body.code);
      return ok({ server: serialize(server), alreadyMember }, alreadyMember ? 200 : 201);
    }

    const body = inviteCreateSchema.parse(await readJson(request));
    await requirePermission(body.serverId, session.userId, "MANAGE_SERVER");
    const server = await Server.findById(body.serverId).lean();
    if (!server) throw new ApiError("Server not found.", 404);

    let code = makeInviteCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const taken = await Invite.exists({ code });
      if (!taken) break;
      code = makeInviteCode();
    }
    const expiresAt =
      body.expiresInDays > 0 ? new Date(Date.now() + body.expiresInDays * 86_400_000) : null;
    const invite = await Invite.create({
      seedKey: makeSeedKey("invite"),
      serverId: oid(body.serverId),
      code,
      createdBy: oid(session.userId),
      uses: 0,
      maxUses: body.maxUses,
      expiresAt,
    });
    return ok({ invite: serialize(invite) }, 201);
  } catch (error) {
    return handleError(error);
  }
}

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    if (!code) throw new ApiError("An invite code is required.", 400);
    await connectDB();
    const invite = await Invite.findOne({ code: code.trim().toLowerCase() }).lean();
    if (!invite) throw new ApiError("That invite is invalid.", 404);
    if (invite.expiresAt && invite.expiresAt < new Date()) {
      throw new ApiError("That invite has expired.", 410);
    }
    if (invite.maxUses > 0 && invite.uses >= invite.maxUses) {
      throw new ApiError("That invite has reached its maximum uses.", 410);
    }
    const server = await Server.findById(invite.serverId)
      .select("name description iconColor memberCount discoverable")
      .lean();
    if (!server) throw new ApiError("Server not found.", 404);
    void session;
    return ok({ invite: serialize(invite as never), server: serialize(server as never) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const id = requireObjectId(url.searchParams.get("id"), "invite");
    await connectDB();
    const invite = await Invite.findById(id).lean();
    if (!invite) throw new ApiError("Invite not found.", 404);
    await requirePermission(invite.serverId.toString(), session.userId, "MANAGE_SERVER");
    await Invite.findByIdAndDelete(id);
    return ok({ deleted: true, id });
  } catch (error) {
    return handleError(error);
  }
}
