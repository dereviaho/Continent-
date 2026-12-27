import { Banknote, ShoppingCart, Bell, Building2, FileText, FolderOpen, Home, LineChart, Package, Settings, Truck, Users, Wallet } from "lucide-react";
import type { NavKey } from "@/lib/permissions";

export const NAV_ICONS: Record<NavKey, React.ComponentType<{ className?: string }>> = {
  dashboard: Home,
  invoices: FileText,
  restaurants: Building2,
  products: Package,
  suppliers: Truck,
  analytics: LineChart,
  finance: Wallet,
  collection: Banknote,
  procurement: ShoppingCart,
  notifications: Bell,
  employees: Users,
  documentation: FolderOpen,
  settings: Settings,
};
