import { connectDB } from "@/lib/db";
import { ApiError, handleError, ok, readJson } from "@/lib/api";
import { requireSession } from "@/lib/auth";
import { Channel, VoiceSession } from "@/lib/models";
import { voiceJoinSchema, voiceUpdateSchema } from "@/lib/schemas";
import { makeSeedKey, requireChannelAccess, requireObjectId } from "@/lib/services";
import { oid, serialize } from "@/lib/serialize";

export async function GET(request: Request) {
  try {
    await requireSession();
    const url = new URL(request.url);
    const channelId = url.searchParams.get("channelId");
    await connectDB();
    const filter: Record<string, unknown> = {};
    if (channelId) {
      requireObjectId(channelId, "channel");
      filter.channelId = oid(channelId);
    }
    const sessions = await VoiceSession.find(filter).lean();
    return ok({ sessions: sessions.map((s) => serialize(s as never)) });
  } catch (error) {
    return handleError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await requireSession();
    const url = new URL(request.url);
    const action = url.searchParams.get("action") ?? "join";
    await connectDB();

    if (action === "join") {
      const body = voiceJoinSchema.parse(await readJson(request));
      const channel = await Channel.findById(body.channelId).lean();
      if (!channel) throw new ApiError("Channel not found.", 404);
      if (channel.type !== "voice") throw new ApiError("That channel is not a voice channel.", 400);
      await requireChannelAccess(body.channelId, session.userId);
      await VoiceSession.findOneAndDelete({
        userId: oid(session.userId),
        channelId: { $ne: oid(body.channelId) },
      });
      const existing = await VoiceSession.findOne({
        channelId: oid(body.channelId),
        userId: oid(session.userId),
      });
      if (existing) return ok({ session: serialize(existing) });
      const created = await VoiceSession.create({
        seedKey: makeSeedKey("voice"),
        channelId: oid(body.channelId),
        userId: oid(session.userId),
        muted: false,
        deafened: false,
        videoOn: false,
        joinedAt: new Date(),
      });
      return ok({ session: serialize(created) }, 201);
    }

    if (action === "leave") {
      const channelId = requireObjectId(url.searchParams.get("channelId"), "channel");
      await VoiceSession.findOneAndDelete({
        channelId: oid(channelId),
        userId: oid(session.userId),
      });
      return ok({ left: true });
    }

    throw new ApiError("Unknown voice action.", 400);
  } catch (error) {
    return handleError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await requireSession();
    const body = voiceUpdateSchema.parse(await readJson(request));
    await connectDB();
    const sessionRow = await VoiceSession.findOneAndUpdate(
      { userId: oid(session.userId) },
      { $set: body },
      { returnDocument: "after" },
    );
    if (!sessionRow) throw new ApiError("You are not in a voice channel.", 404);
    return ok({ session: serialize(sessionRow) });
  } catch (error) {
    return handleError(error);
  }
}
