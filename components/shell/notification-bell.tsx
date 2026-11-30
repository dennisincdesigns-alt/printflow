"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, CheckCheck } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Notification } from "@/lib/types";
import { Dropdown } from "@/components/ui/dropdown";
import { useApp } from "./app-context";
import { useRef } from "react";

export function NotificationBell() {
  const { me } = useApp();
  const router = useRouter();
  const seen = useRef<Set<string> | null>(null);
  const { data, reload } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [{ data: rows }, { count }] = await Promise.all([
      sb.from("notifications").select("*").eq("user_id", me.id).order("created_at", { ascending: false }).limit(12),
      sb.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", me.id).is("read_at", null),
    ]);
    const list = (rows ?? []) as Notification[];
    // toast genuinely new notifications (not on first load)
    if (seen.current) {
      list.filter((n) => !seen.current!.has(n.id) && !n.read_at).slice(0, 3).forEach((n) =>
        toast(n.title, { description: n.body ?? undefined, action: n.link ? { label: "Open", onClick: () => router.push(n.link!) } : undefined }));
    }
    seen.current = new Set(list.map((n) => n.id));
    return { list, unread: count ?? 0 };
  }, [me.id]);
  useRealtime("bell", [{ table: "notifications", filter: `user_id=eq.${me.id}` }], () => reload());

  const markAll = async () => { await supabaseBrowser().rpc("mark_notifications_read", { p_ids: null }); reload(); };
  const open = async (n: Notification) => {
    if (!n.read_at) await supabaseBrowser().rpc("mark_notifications_read", { p_ids: [n.id] });
    reload();
  };

  return (
    <Dropdown className="w-[360px] p-0" trigger={() => (
      <button className="relative rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Notifications">
        <Bell className="h-[18px] w-[18px]" />
        {!!data?.unread && (
          <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-urgent px-1 text-[10px] font-semibold text-white">{data.unread > 99 ? "99+" : data.unread}</span>
        )}
      </button>
    )}>
      {(close) => (
        <div>
          <div className="flex items-center justify-between border-b px-4 py-3">
            <p className="text-sm font-semibold">Notifications</p>
            <button onClick={markAll} className="flex items-center gap-1 text-xs text-electric hover:underline"><CheckCheck className="h-3.5 w-3.5" />Mark all read</button>
          </div>
          <div className="max-h-[420px] overflow-y-auto scrollbar-thin">
            {(data?.list ?? []).length === 0 && <p className="px-4 py-10 text-center text-sm text-muted-foreground">You&apos;re all caught up.</p>}
            {(data?.list ?? []).map((n) => (
              <Link key={n.id} href={n.link ?? "/notifications"} onClick={() => { open(n); close(); }}
                className={cn("flex gap-3 border-b px-4 py-3 last:border-0 hover:bg-muted/60", !n.read_at && "bg-electric/[0.04]")}>
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read_at ? "bg-transparent" : "bg-electric")} />
                <div className="min-w-0">
                  <p className="text-sm font-medium leading-snug">{n.title}</p>
                  {n.body && <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{n.body}</p>}
                  <p className="mt-1 text-[11px] text-muted-foreground">{timeAgo(n.created_at)}</p>
                </div>
              </Link>
            ))}
          </div>
          <Link href="/notifications" onClick={close} className="block border-t px-4 py-2.5 text-center text-xs font-medium text-electric hover:bg-muted/50">View all</Link>
        </div>
      )}
    </Dropdown>
  );
}
