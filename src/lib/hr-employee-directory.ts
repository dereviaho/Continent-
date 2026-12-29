import { isHrOnly, isCollectionOnly } from "./hr-scope";

type DirectoryIdentity = {
  email?: string; email_confirmed_at?: string; banned_until?: string;
  app_metadata?: Record<string, unknown>;
};
export function hrDirectoryStatus(enabled: boolean, identity: DirectoryIdentity | null, collectionOnly=false) {
  if (!enabled) return "disabled";
  if (!identity || !(collectionOnly ? isCollectionOnly(identity.app_metadata) : isHrOnly(identity.app_metadata))) return "unavailable";
  if (identity.banned_until && Date.parse(identity.banned_until) > Date.now()) return "disabled";
  return identity.email_confirmed_at ? "active" : "pending";
}
