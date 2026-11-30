
export class ApiError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
export const draftCacheKey = "raktsetu.review.v1";

export function timeoutSignal(ms: number, parent?: AbortSignal) {
  if (parent?.aborted) return parent;
  const timeout = AbortSignal.timeout(ms);
  if (!parent) return timeout;
  if (typeof AbortSignal.any === "function") return AbortSignal.any([parent, timeout]);

  const controller = new AbortController();
  const options = { once: true, signal: controller.signal };
  parent.addEventListener("abort", () => controller.abort(parent.reason), options);
  timeout.addEventListener("abort", () => controller.abort(timeout.reason), options);
  return controller.signal;
}

export async function api<T>(path: string, data?: unknown, options?: { key?: string; signal?: AbortSignal }) {
  const response = await fetch("/api/" + path, {
    method: data === undefined ? "GET" : "POST", cache: "no-store", signal: options?.signal ?? timeoutSignal(18_000),
    headers: data === undefined ? undefined : {
      "Content-Type": "application/json",
      ...(options?.key ? { "Idempotency-Key": options.key } : {}),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new ApiError(result.code ?? "SERVICE_ERROR", result.error ?? "The request could not be completed.");
  return result as T;
}
export function message(error: unknown) {
  return error instanceof ApiError ? error.message : "Could not connect. Check your connection and try again.";
}
