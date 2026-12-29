export function isHrOnly(metadata?: Record<string, unknown> | null) {
  return metadata?.cc_scope === "hr_only";
}
export function isCollectionOnly(metadata?: Record<string, unknown> | null) {
  return metadata?.cc_scope === "collection_only";
}
const collectionPaths = new Set(["/collection", "/api/collection", "/api/collection/export", "/login", "/api/auth/login", "/api/auth/logout", "/api/locale", "/hr-activate", "/api/hr-activate"]);
export function collectionPathAllowed(path: string) {
  return collectionPaths.has(path);
}
const signedInPaths = new Set(["/api/collection/banquet-reminders","/collection", "/api/collection", "/api/collection/export", "/documentation", "/api/documentation", "/login", "/api/auth/login", "/api/auth/logout", "/api/locale"]);
export function hrPathAllowed(path: string) {
  return signedInPaths.has(path);
}

export function isMarketOnly(metadata?: Record<string,unknown>|null){return metadata?.cc_scope==="market_only";}
const marketPaths=new Set(["/market-procurement","/api/market-procurement","/login","/api/auth/login","/api/auth/logout","/api/locale"]);
export function marketPathAllowed(path:string){return marketPaths.has(path);}
