import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { AppProvider } from "@/components/shell/app-context";
import { AppShell } from "@/components/shell/app-shell";
import { InactiveAccount } from "@/components/shell/inactive";
import type { Profile } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect("/login");
  const { data: profile } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle<Profile>();
  if (!profile || !profile.is_active || !profile.role) return <InactiveAccount email={user.email ?? ""} />;
  const { data: prefs } = await sb.from("user_preferences").select("sidebar_collapsed").eq("user_id", user.id).maybeSingle();
  return (
    <AppProvider me={profile}>
      <AppShell initialCollapsed={!!prefs?.sidebar_collapsed}>{children}</AppShell>
    </AppProvider>
  );
}
