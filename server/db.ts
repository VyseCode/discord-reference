import mongoose from "mongoose";

type ConnectionCache = {
  connection: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

const globalDb = globalThis as typeof globalThis & { __discordDb?: ConnectionCache };
const cache = globalDb.__discordDb ??= { connection: null, promise: null };

export async function connectDB(): Promise<typeof mongoose> {
  if (cache.connection && mongoose.connection.readyState === 1) return cache.connection;
  if (!cache.promise) {
    const uri = process.env.MONGODB_URI;
    if (!uri) throw new Error("MONGODB_URI is required");
    cache.promise = mongoose.connect(uri, {
      maxPoolSize: Number(process.env.MONGODB_MAX_POOL_SIZE || 20),
      serverSelectionTimeoutMS: 10000,
    }).catch((error: unknown) => {
      cache.promise = null;
      throw error;
    });
  }
  cache.connection = await cache.promise;
  return cache.connection;
}
