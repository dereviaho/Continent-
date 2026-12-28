export function isHrOnly(metadata?: Record<string, unknown> | null) {
  return metadata?.cc_scope === "hr_only";
}
const signedInPaths = new Set(["/collection", "/api/collection", "/api/collection/export", "/documentation", "/api/documentation", "/login", "/api/auth/login", "/api/auth/logout", "/api/locale"]);
export function hrPathAllowed(path: string) {
  return signedInPaths.has(path);
}
