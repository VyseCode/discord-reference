import mongoose from "mongoose";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { connectDB } from "../db";
import { fail, json, requireUser } from "../http";
import { requireChannelAccess } from "./guilds";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MAX_REQUEST_BYTES = MAX_FILE_BYTES + 128 * 1024;

async function readMultipart(request: Request): Promise<FormData> {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().startsWith("multipart/form-data;")) fail("Expected multipart form data", 415);
  const declared = Number(request.headers.get("content-length"));
  if (declared > MAX_REQUEST_BYTES) fail("Upload is too large", 413);
  if (!request.body) fail("Missing upload");
  const reader = request.body.getReader();
  const chunks: Buffer[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_REQUEST_BYTES) {
        await reader.cancel();
        fail("Upload is too large", 413);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return await new Response(Buffer.concat(chunks), { headers: { "content-type": contentType } }).formData();
  } catch {
    return fail("Invalid multipart form data");
  }
}

// Only inline formats with recognized signatures. Everything else is downloaded
// as an opaque file, regardless of its filename or claimed MIME type.
function identify(data: Buffer, claimed: string): string {
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  const prefix = data.subarray(0, 6).toString("ascii");
  if (prefix === "GIF87a" || prefix === "GIF89a") return "image/gif";
  if (data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (data.length >= 12 && data.toString("ascii", 4, 8) === "ftyp") {
    if (claimed === "audio/mp4") return "audio/mp4";
    return "video/mp4";
  }
  if (data.length >= 4 && data.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) {
    return claimed === "audio/webm" ? "audio/webm" : "video/webm";
  }
  if (data.length >= 3 && data.toString("ascii", 0, 3) === "ID3") return "audio/mpeg";
  if (data.length >= 4 && data.toString("ascii", 0, 4) === "OggS") return "audio/ogg";
  return "application/octet-stream";
}

async function bucket() {
  await connectDB();
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB connection unavailable");
  return { db, files: new mongoose.mongo.GridFSBucket(db, { bucketName: "uploads" }) };
}

function safeFilename(name: string) {
  return (name.replace(/\\/g, "/").split("/").pop() || "file")
    .replace(/[\x00-\x1f\x7f]/g, "").slice(0, 180) || "file";
}

export async function handle(request: Request, path: string[]): Promise<Response | null> {
  if (path[0] !== "uploads" || path.length > 2) return null;
  if (path.length === 1 && request.method === "POST") {
    if (request.headers.get("sec-fetch-site") === "cross-site") fail("Forbidden", 403);
    const user = await requireUser(request);
    const form = await readMultipart(request);
    const file = form.get("file");
    if (!file || typeof file === "string" || !file.size) fail("A nonempty file is required");
    const kind = form.get("kind") === "avatar" ? "avatar" : "attachment";
    const channelId = String(form.get("channelId") || "");
    if (kind === "attachment") {
      if (!/^[a-f\d]{24}$/i.test(channelId)) fail("Valid channelId is required");
      await requireChannelAccess(channelId, String(user._id));
    }
    if (file.size > (kind === "avatar" ? MAX_AVATAR_BYTES : MAX_FILE_BYTES)) fail("File is too large", 413);
    const data = Buffer.from(await file.arrayBuffer());
    const contentType = identify(data, file.type);
    if (kind === "avatar" && !["image/png", "image/jpeg", "image/gif", "image/webp"].includes(contentType)) {
      fail("Avatar must be PNG, JPEG, GIF, or WebP", 415);
    }
    const filename = safeFilename(file.name);
    const { files } = await bucket();
    const stream = files.openUploadStream(filename, {
      metadata: {
        ownerId: String(user._id), kind,
        ...(kind === "attachment" ? { channelId } : {}),
        contentType,
      },
    });
    await pipeline(Readable.from([data]), stream);
    const id = String(stream.id);
    return json({ id, url: "/api/uploads/" + id, filename, contentType, size: data.length }, 201);
  }
  if (path.length === 2 && (request.method === "GET" || request.method === "HEAD")) {
    const user = await requireUser(request);
    if (!/^[a-f\d]{24}$/i.test(path[1])) fail("File not found", 404);
    const id = new mongoose.Types.ObjectId(path[1]);
    const { db, files } = await bucket();
    const file = await db.collection("uploads.files").findOne({ _id: id });
    if (!file) fail("File not found", 404);
    const metadata = file.metadata || {};
    if (metadata.kind !== "avatar") {
      if (!metadata.channelId) fail("File not found", 404);
      await requireChannelAccess(String(metadata.channelId), String(user._id));
    }
    const contentType = typeof metadata.contentType === "string" ? metadata.contentType : "application/octet-stream";
    const inline = /^(image\/(png|jpeg|gif|webp)|audio\/(mp4|webm|mpeg|ogg)|video\/(mp4|webm))$/.test(contentType);
    const filename = safeFilename(String(file.filename || "file"));
    const headers = new Headers({
      "Content-Type": inline ? contentType : "application/octet-stream",
      "Content-Disposition": (inline ? "inline" : "attachment") + "; filename*=UTF-8''" + encodeURIComponent(filename),
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
      "Accept-Ranges": "bytes",
    });
    const size = Number(file.length);
    let start = 0;
    let end = size;
    let status = 200;
    const range = request.headers.get("range");
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2]) || size === 0) {
        headers.set("Content-Range", "bytes */" + size);
        return new Response(null, { status: 416, headers });
      }
      if (!match[1]) {
        const suffix = Number(match[2]);
        start = Math.max(0, size - suffix);
      } else {
        start = Number(match[1]);
        end = match[2] ? Math.min(size, Number(match[2]) + 1) : size;
      }
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > size) {
        headers.set("Content-Range", "bytes */" + size);
        return new Response(null, { status: 416, headers });
      }
      status = 206;
      headers.set("Content-Range", `bytes ${start}-${end - 1}/${size}`);
    }
    headers.set("Content-Length", String(end - start));
    if (request.method === "HEAD") return new Response(null, { status, headers });
    const stream = files.openDownloadStream(id, { start, end });
    return new Response(Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>, { status, headers });
  }
  return null;
}
