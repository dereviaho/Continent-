import { isHrOnly } from "./hr-scope";

type DirectoryIdentity = {
  email?: string; email_confirmed_at?: string; banned_until?: string;
  app_metadata?: Record<string, unknown>;
};
export function hrDirectoryStatus(enabled: boolean, identity: DirectoryIdentity | null) {
  if (!enabled) return "disabled";
  if (!identity || !isHrOnly(identity.app_metadata)) return "unavailable";
  if (identity.banned_until && Date.parse(identity.banned_until) > Date.now()) return "disabled";
  return identity.email_confirmed_at ? "active" : "pending";
}
