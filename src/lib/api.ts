import { NextResponse } from "next/server";
import { ZodError } from "zod";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function ok<T>(data: T, status = 200) {
  return NextResponse.json(data, { status });
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function handleError(error: unknown) {
  if (error instanceof ApiError) {
    return fail(error.message, error.status);
  }
  if (error instanceof ZodError) {
    return fail(error.issues[0]?.message ?? "Invalid input", 400);
  }
  if (error && typeof error === "object" && "code" in error && error.code === 11000) {
    return fail("That value is already in use.", 409);
  }
  if (error && typeof error === "object" && "name" in error && error.name === "ValidationError") {
    return fail("The record did not pass validation.", 400);
  }
  if (error && typeof error === "object" && "name" in error && error.name === "MongoServerSelectionError") {
    return fail("Local MongoDB is unavailable. Check that MongoDB is running.", 503);
  }
  console.error("[api] unexpected error:", error);
  return fail("Something went wrong. Please try again.", 500);
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new ApiError("Request body must be valid JSON.", 400);
  }
}
