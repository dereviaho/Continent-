/** Матриця прав. Використовується і на сервері (перевірки API), і в інтерфейсі (меню). */
export type Role = "owner" | "accountant" | "restaurant_admin" | "hr_editor" | "collection_editor" | "market_buyer";
export const ROLES: Role[] = ["owner", "accountant", "restaurant_admin"];

const ALL: Role[] = ["owner", "accountant", "restaurant_admin"];
const ORG_WIDE: Role[] = ["owner", "accountant"];
const OWNER: Role[] = ["owner"];

export const CAPABILITIES = {
  viewAllRestaurants: ORG_WIDE,
  manageRestaurants: OWNER,
  manageEmployees: OWNER,
  viewHrPreview: ["owner", "hr_editor", "restaurant_admin"],
  viewAudit: OWNER,
  manageSettings: OWNER,
  manageSuppliers: ORG_WIDE,
  manageProducts: ORG_WIDE,
  manageCategories: ORG_WIDE,
  managePayments: ORG_WIDE,
  viewFinance: ORG_WIDE,
  manageCollection: [...ALL, "hr_editor", "collection_editor"],
  manageProcurement: ALL,
  manageMarketPurchases: [...ORG_WIDE,"market_buyer"],
  viewAnalytics: ORG_WIDE,
  exportData: ORG_WIDE,
  exportCollection: [...ORG_WIDE, "hr_editor", "collection_editor"],
  editConfirmedInvoices: ORG_WIDE,
  deleteInvoices: ORG_WIDE,
  viewPrices: ALL,
  uploadInvoices: ALL,
  confirmInvoices: ALL,
  viewNotifications: ALL,
} as const satisfies Record<string, Role[]>;

export type Capability = keyof typeof CAPABILITIES;

export function can(role: Role | null | undefined, capability: Capability): boolean {
  if (!role) return false;
  return (CAPABILITIES[capability] as readonly Role[]).includes(role);
}

export type NavKey =
  | "procurement" | "collection" | "dashboard" | "invoices" | "restaurants" | "products" | "suppliers"
  | "analytics" | "finance" | "notifications" | "employees" | "settings" | "documentation";

export const NAV: { key: NavKey; href: string; capability: Capability | null; mobile: boolean }[] = [
  { key: "dashboard", href: "/", capability: null, mobile: true },
  { key: "invoices", href: "/invoices", capability: null, mobile: true },
  { key: "restaurants", href: "/restaurants", capability: "viewAllRestaurants", mobile: false },
  { key: "products", href: "/products", capability: "manageProducts", mobile: false },
  { key: "suppliers", href: "/suppliers", capability: "manageSuppliers", mobile: false },
  { key: "analytics", href: "/analytics", capability: "viewAnalytics", mobile: true },
  { key: "finance", href: "/finance", capability: "viewFinance", mobile: true },
  { key: "procurement", href: "/procurement", capability: "manageProcurement", mobile: false },
  { key: "collection", href: "/collection", capability: "manageCollection", mobile: false },
  { key: "notifications", href: "/notifications", capability: "viewNotifications", mobile: true },
  { key: "employees", href: "/employees", capability: "manageEmployees", mobile: false },
  { key: "documentation", href: "/documentation", capability: "viewHrPreview", mobile: false },
  { key: "settings", href: "/settings", capability: null, mobile: false },
];

export function navForRole(role: Role) {
  return NAV.filter((n) => role === "market_buyer" ? false : role === "collection_editor" ? n.key === "collection" : role === "hr_editor" ? n.key === "documentation" : n.capability === null || can(role, n.capability));
}
