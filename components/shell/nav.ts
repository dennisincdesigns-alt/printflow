import {
  ArrowLeftRight, Boxes, BarChart3, Bell, CalendarDays, ClipboardList, FileSpreadsheet, KanbanSquare, LayoutDashboard,
  Receipt, Settings, Tags, Truck, UserRound, Users, Wallet,
} from "lucide-react";
import { can } from "@/lib/permissions";
import type { AppRole } from "@/lib/types";

export interface NavItem { href: string; label: string; icon: React.ElementType; show: (r: AppRole) => boolean; group: string }

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, show: () => true, group: "Workspace" },
  { href: "/requests", label: "Printing Requests", icon: ClipboardList, show: () => true, group: "Workspace" },
  { href: "/my", label: "My Requests", icon: UserRound, show: () => true, group: "Workspace" },
  { href: "/board", label: "Production Board", icon: KanbanSquare, show: () => true, group: "Workspace" },
  { href: "/calendar", label: "Printing Calendar", icon: CalendarDays, show: () => true, group: "Workspace" },
  { href: "/quotations", label: "Quotations", icon: Receipt, show: (r) => can.viewQuotations(r), group: "Workflow" },
  { href: "/deliveries", label: "Deliveries", icon: Truck, show: () => true, group: "Workflow" },
  { href: "/cost-sheet", label: "Consolidated Cost Sheet", icon: FileSpreadsheet, show: (r) => can.viewFinance(r), group: "Finance" },
  { href: "/invoices", label: "Invoices & Payments", icon: Wallet, show: (r) => can.viewFinance(r), group: "Finance" },
  { href: "/inventory", label: "Inventory", icon: Boxes, show: (r) => can.viewInventory(r), group: "Inventory" },
  { href: "/inventory/movements", label: "Stock Movements", icon: ArrowLeftRight, show: (r) => can.viewInventory(r), group: "Inventory" },
  { href: "/brands", label: "Brands", icon: Tags, show: () => true, group: "Insights" },
  { href: "/reports", label: "Reports & Analytics", icon: BarChart3, show: () => true, group: "Insights" },
  { href: "/team", label: "Team", icon: Users, show: (r) => can.manageTeam(r), group: "Admin" },
  { href: "/notifications", label: "Notifications", icon: Bell, show: () => true, group: "Admin" },
  { href: "/settings", label: "Settings", icon: Settings, show: () => true, group: "Admin" },
];
