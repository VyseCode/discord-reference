let demoMode = false;
export function setDemoMode(value: boolean) { demoMode = value; }
export function isDemoMode() { return demoMode; }
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
export async function api<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  if (demoMode) {
    const { demoRequest } = await import("./demo");
    return demoRequest(path, options) as Promise<T>;
  }
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const response = await fetch('/api' + path, { ...options, headers, credentials: 'same-origin', cache: 'no-store' });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.error || data?.message || 'Request failed', response.status);
  return data as T;
}
