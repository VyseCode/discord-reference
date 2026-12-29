import { getUser } from "./auth";

export class HttpError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "HttpError";
  }
}

export function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  const result = new Headers(headers);
  result.set("Content-Type", "application/json; charset=utf-8");
  result.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(data), { status, headers: result });
}

export function fail(message: string, status = 400): never {
  throw new HttpError(message, status);
}

export async function requireUser(request: Request) {
  const user = await getUser(request);
  if (!user) fail("Authentication required", 401);
  return user;
}

export async function readJson(request: Request): Promise<Record<string, any>> {
  try {
    const value = await request.json();
    if (!value || typeof value !== "object" || Array.isArray(value)) fail("Invalid request body");
    return value;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    return fail("Invalid JSON");
  }
}
