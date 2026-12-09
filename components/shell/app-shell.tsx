"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronsLeft, LogOut, Menu, Moon, Plus, Sun, User, X } from "lucide-react";
import { useTheme } from "next-themes";
import { cn } from "@/lib/utils";
import { can } from "@/lib/permissions";
import { ROLE_LABEL } from "@/lib/constants";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/primitives";
import { Dropdown, MenuItem } from "@/components/ui/dropdown";
import { useApp } from "./app-context";
import { NAV } from "./nav";
import { CompanyMark, PrintFlowLogo } from "./logos";
import { NotificationBell } from "./notification-bell";
import { GlobalSearch } from "./global-search";

export function AppShell({ children, initialCollapsed }: { children: React.ReactNode; initialCollapsed: boolean }) {
  const { me } = useApp();
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setMobileOpen(false), [pathname]);

  const toggle = async () => {
    const next = !collapsed;
    setCollapsed(next);
    await supabaseBrowser().from("user_preferences").upsert({ user_id: me.id, sidebar_collapsed: next });
  };

  return (
    <div className="flex min-h-screen">
      {/* desktop sidebar */}
      <motion.aside animate={{ width: collapsed ? 76 : 264 }} transition={{ type: "spring", bounce: 0, duration: 0.3 }}
        className="sticky top-0 z-30 hidden h-screen shrink-0 border-r bg-surface lg:block">
        <Sidebar collapsed={collapsed} onToggle={toggle} />
      </motion.aside>

      {/* mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div className="fixed inset-0 z-40 bg-navy/40 backdrop-blur-sm lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileOpen(false)} />
            <motion.aside className="fixed inset-y-0 left-0 z-50 w-72 border-r bg-surface lg:hidden" initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: "spring", bounce: 0, duration: 0.3 }}>
              <button className="absolute right-3 top-4 rounded-lg p-1.5 hover:bg-muted" onClick={() => setMobileOpen(false)} aria-label="Close menu"><X className="h-4 w-4" /></button>
              <Sidebar collapsed={false} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar onMenu={() => setMobileOpen(true)} />
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}

function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle?: () => void }) {
  const { me, company } = useApp();
  const pathname = usePathname();
  const items = NAV.filter((n) => n.show(me.role!));
  const groups = [...new Set(items.map((i) => i.group))];
  // highlight only the most specific matching menu item (e.g. Stock Movements, not also Inventory)
  const activeHref = items.map((i) => i.href)
    .filter((h) => pathname === h || (h !== "/dashboard" && pathname.startsWith(h + "/")))
    .sort((a, b) => b.length - a.length)[0];
  return (
    <div className="flex h-full flex-col">
      <div className={cn("flex h-16 items-center border-b px-5", collapsed && "justify-center px-0")}>
        <Link href="/dashboard"><PrintFlowLogo collapsed={collapsed} /></Link>
      </div>
      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4 scrollbar-thin">
        {groups.map((g) => (
          <div key={g}>
            {!collapsed && <p className="mb-1.5 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">{g}</p>}
            <ul className="space-y-0.5">
              {items.filter((i) => i.group === g).map((item) => {
                const active = item.href === activeHref;
                const label = item.href === "/my" && company === "giraffe" ? "My Jobs" : item.label;
                return (
                  <li key={item.href}>
                    <Link href={item.href} title={collapsed ? label : undefined}
                      className={cn("group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition",
                        active ? "text-electric" : "text-muted-foreground hover:bg-muted hover:text-foreground", collapsed && "justify-center px-0")}>
                      {active && <motion.span layoutId="nav-active" className="absolute inset-0 rounded-lg bg-electric/10" transition={{ type: "spring", bounce: 0.15, duration: 0.4 }} />}
                      <item.icon className="relative h-[18px] w-[18px] shrink-0" />
                      {!collapsed && <span className="relative truncate">{label}</span>}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t p-3">
        {!collapsed && (
          <div className="mb-2 rounded-xl bg-gradient-to-br from-electric/10 to-violet/10 p-3">
            <p className="text-[11px] font-medium text-muted-foreground">Signed in as</p>
            <p className="truncate text-sm font-semibold">{me.full_name}</p>
            <p className="truncate text-[11px] text-muted-foreground">{ROLE_LABEL[me.role!]}</p>
          </div>
        )}
        {onToggle && (
          <button onClick={onToggle} className={cn("flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-muted-foreground hover:bg-muted", collapsed && "justify-center px-0")}>
            <ChevronsLeft className={cn("h-4 w-4 transition", collapsed && "rotate-180")} />
            {!collapsed && "Collapse"}
          </button>
        )}
      </div>
    </div>
  );
}

function Topbar({ onMenu }: { onMenu: () => void }) {
  const { me, company, logoUrls, avatarUrls } = useApp();
  const { resolvedTheme, setTheme } = useTheme();
  const router = useRouter();
  const signOut = async () => {
    await supabaseBrowser().auth.signOut();
    router.replace("/login");
    router.refresh();
  };
  return (
    <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
      <button className="rounded-lg p-2 hover:bg-muted lg:hidden" onClick={onMenu} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
      <div className="hidden items-center gap-2 md:flex">
        <CompanyMark kind="probottlers" logoUrl={logoUrls.probottlers} />
        <span className="text-xs font-semibold text-muted-foreground">×</span>
        <CompanyMark kind="giraffe" logoUrl={logoUrls.giraffe} />
      </div>
      <div className="mx-auto w-full max-w-md flex-1"><GlobalSearch /></div>
      <div className="flex items-center gap-1.5">
        {can.createRequest(me.role) && (
          <Link href="/requests/new" className="hidden sm:block">
            <Button size="sm"><Plus className="h-4 w-4" />New Request</Button>
          </Link>
        )}
        <span className={cn("hidden rounded-full px-2.5 py-1 text-[11px] font-semibold xl:inline-flex",
          company === "probottlers" ? "bg-electric/10 text-electric" : "bg-amber-500/10 text-amber-600 dark:text-amber-400")}>
          {company === "probottlers" ? "Probottlers workspace" : "Giraffe workspace"}
        </span>
        <button className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Toggle theme"
          onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
          <Sun className="h-[18px] w-[18px] dark:hidden" /><Moon className="hidden h-[18px] w-[18px] dark:block" />
        </button>
        <NotificationBell />
        <Dropdown trigger={() => <button className="ml-1 rounded-full" aria-label="Account"><Avatar name={me.full_name} url={avatarUrls[me.id]} company={company} size={32} /></button>}>
          {(close) => (
            <>
              <div className="px-2.5 py-2">
                <p className="text-sm font-semibold">{me.full_name}</p>
                <p className="text-xs text-muted-foreground">{me.email}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{ROLE_LABEL[me.role!]}</p>
              </div>
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={User} onClick={() => { close(); router.push("/settings"); }}>Profile & preferences</MenuItem>
              <MenuItem icon={LogOut} danger onClick={signOut}>Sign out</MenuItem>
            </>
          )}
        </Dropdown>
      </div>
    </header>
  );
}
