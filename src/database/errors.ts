export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { errcode?: unknown; message?: unknown };
  if (candidate.errcode === 2067 || candidate.errcode === 1555) return true;
  return (
    typeof candidate.message === "string" &&
    candidate.message.includes("UNIQUE constraint failed")
  );
}
