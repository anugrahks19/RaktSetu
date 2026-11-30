
export class AppError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}
export function assert(value: unknown, status: number, code: string, message: string): asserts value {
  if (!value) throw new AppError(status, code, message);
}
export function notFound(value: unknown): asserts value {
  assert(value, 404, "NOT_FOUND", "This record is unavailable.");
}
