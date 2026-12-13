import { Types } from "mongoose";
import { connectDB } from "@/lib/db";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { Category, Channel, Message, VoiceSession } from "@/lib/models";
import { categoryCreateSchema, channelCreateSchema, channelUpdateSchema } from "@/lib/schemas";
import { makeSeedKey, requireMembership, requireObjectId, requirePermission } from "@/lib/services";
import { oid, serialize } from "@/lib/serialize";

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const kind = url.searchParams.get("kind") ?? "channel";
    await connectDB();

    if (kind === "category") {
      const body = categoryCreateSchema.parse(await readJson(request));
      await requirePermission(body.serverId, session.userId, "MANAGE_CHANNELS");
      const count = await Category.countDocuments({ serverId: oid(body.serverId) });
      const category = await Category.create({
        seedKey: makeSeedKey("category"),
        serverId: oid(body.serverId),
        name: body.name,
        position: count,
      });
      return ok({ category: serialize(category) }, 201);
    }

    const body = channelCreateSchema.parse(await readJson(request));
    await requirePermission(body.serverId, session.userId, "MANAGE_CHANNELS");
    if (body.categoryId) {
      const category = await Category.findOne({
        _id: oid(body.categoryId),
        serverId: oid(body.serverId),
      });
      if (!category) throw new ApiError("Category not found in this server.", 404);
    }
    const siblings = await Channel.countDocuments({
      serverId: oid(body.serverId),
      categoryId: body.categoryId ? oid(body.categoryId) : null,
    });
    const channel = await Channel.create({
      seedKey: makeSeedKey("channel"),
      serverId: oid(body.serverId),
      categoryId: body.categoryId ? oid(body.categoryId) : null,
      type: body.type,
      name: body.name,
      topic: body.topic,
      position: siblings,
      nsfw: body.nsfw,
      slowmodeSeconds: body.slowmodeSeconds,
      parentThreadId: null,
    });
    return ok({ channel: serialize(channel) }, 201);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const id = requireObjectId(url.searchParams.get("id"), "channel");
    const body = channelUpdateSchema.parse(await readJson(request));
    await connectDB();
    const channel = await Channel.findById(id);
    if (!channel) throw new ApiError("Channel not found.", 404);
    if (!channel.serverId) throw new ApiError("DM channels cannot be edited.", 400);
    await requirePermission(channel.serverId.toString(), session.userId, "MANAGE_CHANNELS");
    const update: Record<string, unknown> = { ...body };
    if (body.categoryId !== undefined) {
      update.categoryId = body.categoryId ? oid(body.categoryId) : null;
    }
    const updated = await Channel.findByIdAndUpdate(id, { $set: update }, { returnDocument: "after" });
    return ok({ channel: serialize(updated!) });
  } catch (error) {
    return handleError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const id = requireObjectId(url.searchParams.get("id"), "channel");
    await connectDB();
    const channel = await Channel.findById(id).lean();
    if (!channel) throw new ApiError("Channel not found.", 404);
    if (!channel.serverId) throw new ApiError("DM channels cannot be deleted.", 400);
    await requirePermission(channel.serverId.toString(), session.userId, "MANAGE_CHANNELS");
    await Promise.all([
      Message.deleteMany({ channelId: oid(id) }),
      VoiceSession.deleteMany({ channelId: oid(id) }),
      Channel.deleteMany({ parentThreadId: oid(id) }),
      Channel.findByIdAndDelete(id),
    ]);
    return ok({ deleted: true, id });
  } catch (error) {
    return handleError(error);
  }
}

export async function GET(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const serverId = url.searchParams.get("serverId");
    if (!serverId || !Types.ObjectId.isValid(serverId)) {
      throw new ApiError("A valid serverId is required.", 400);
    }
    await connectDB();
    await requireMembership(serverId, session.userId);
    const channels = await Channel.find({ serverId: oid(serverId) }).sort({ position: 1 }).lean();
    return ok({ channels: channels.map((c) => serialize(c as never)) });
  } catch (error) {
    return handleError(error);
  }
}
