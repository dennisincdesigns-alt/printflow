"use client";
import { useMemo } from "react";
import Link from "next/link";
import { AlertTriangle, Clock, Paintbrush, Plus, Sparkles } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { STATUS } from "@/lib/constants";
import { fmtDate, timeAgo } from "@/lib/format";
import { isImage } from "@/lib/storage";
import type { RequestOverview } from "@/lib/types";
import { cn } from "@/lib/utils";
import { artKindFor, jobArtSvg } from "@/lib/job-art";
import { Button } from "@/components/ui/button";
import { useSignedUrl } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";

const CLOSED = ["completed", "cancelled"];
const FADE = "linear-gradient(to right, transparent, black 4%, black 96%, transparent)";

type Notice = RequestOverview & { tag: "overdue" | "urgent" | "recent" };

/**
 * Dashboard notice board: urgent / overdue jobs first, then the most recent jobs,
 * as large thumbnails on a strip that scrolls continuously to the left.
 * Hovering (or tabbing into a card) pauses it; reduced-motion users get a
 * normal horizontally scrollable row instead.
 */
export function NoticeBoard({ rows, loading }: { rows: RequestOverview[]; loading: boolean }) {
  const { me } = useApp();
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Harare", hour: "numeric", hour12: false }).format(new Date()));

  const notices = useMemo<Notice[]>(() => {
    const live = rows.filter((r) => r.status !== "draft" && !r.is_template);
    const urgent = live
      .filter((r) => !CLOSED.includes(r.status) && (r.is_overdue || r.priority === "urgent"))
      .sort((a, b) => Number(b.is_overdue) - Number(a.is_overdue) || (a.required_by ?? "9").localeCompare(b.required_by ?? "9"))
      .map((r) => ({ ...r, tag: (r.is_overdue ? "overdue" : "urgent") as Notice["tag"] }));
    const recent = live
      .filter((r) => !urgent.some((u) => u.id === r.id))
      .sort((a, b) => (b.submitted_at ?? b.created_at).localeCompare(a.submitted_at ?? a.created_at))
      .slice(0, 10)
      .map((r) => ({ ...r, tag: "recent" as const }));
    return [...urgent.slice(0, 12), ...recent];
  }, [rows]);

  // first artwork / reference image of each job becomes its thumbnail
  const ids = notices.map((n) => n.id);
  const { data: thumbs } = useQuery(async () => {
    if (!ids.length) return {} as Record<string, string>;
    const { data } = await supabaseBrowser().from("attachments").select("request_id, storage_path, file_name, mime_type, kind, created_at")
      .in("request_id", ids).in("kind", ["artwork", "reference", "production_photo"]).order("created_at");
    const out: Record<string, string> = {};
    for (const a of data ?? []) {
      if (!out[a.request_id] && (isImage(a.mime_type) || isImage(a.file_name))) out[a.request_id] = a.storage_path;
    }
    return out;
  }, [ids.join(",")]);

  const nUrgent = notices.filter((n) => n.tag !== "recent").length;
  // repeat the set so the strip is always wider than the screen, then double it for a seamless loop
  const base = notices.length ? Array.from({ length: Math.max(1, Math.ceil(8 / notices.length)) }, () => notices).flat() : [];
  const track = [...base, ...base];
  const duration = `${Math.max(30, base.length * 7)}s`;

  return (
    <section className="relative overflow-hidden rounded-2xl bg-navy text-white">
      <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-electric/40 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 right-40 h-56 w-56 rounded-full bg-violet/40 blur-3xl" />

      <div className="relative flex flex-wrap items-center justify-between gap-3 px-6 pt-5 sm:px-8">
        <div>
          <p className="text-sm text-sky-200">Good {hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening"}, {me.full_name.split(" ")[0]}</p>
          <h1 className="mt-0.5 flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
            Notice board
            {nUrgent > 0 && <span className="rounded-full bg-urgent px-2.5 py-0.5 text-xs font-semibold">{nUrgent} urgent</span>}
          </h1>
        </div>
        {can.createRequest(me.role) && <Link href="/requests/new"><Button className="bg-white text-navy hover:bg-slate-100"><Plus className="h-4 w-4" />New printing request</Button></Link>}
      </div>

      <div className="relative mt-4 pb-6">
        {loading ? (
          <div className="flex gap-4 overflow-hidden px-6 sm:px-8">
            {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-[230px] w-[300px] shrink-0 animate-pulse rounded-2xl bg-white/10" />)}
          </div>
        ) : notices.length === 0 ? (
          <div className="px-6 pb-2 sm:px-8">
            <p className="max-w-2xl text-sm text-slate-300">No jobs yet. Urgent and recent printing requests will appear here as soon as they&apos;re submitted.</p>
          </div>
        ) : (
          <div className="overflow-x-auto motion-safe:overflow-hidden scrollbar-thin" style={{ maskImage: FADE, WebkitMaskImage: FADE }}>
            <div className="marquee-track flex w-max gap-4 px-4 motion-safe:animate-marquee" style={{ ["--marquee-duration" as string]: duration }}>
              {track.map((n, i) => <NoticeCard key={`${n.id}-${i}`} uid={`${n.id}-${i}`} n={n} thumb={thumbs?.[n.id]} hidden={i >= base.length} />)}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function NoticeCard({ n, thumb, hidden, uid }: { n: Notice; thumb?: string; hidden: boolean; uid: string }) {
  const { logoUrls } = useApp();
  const url = useSignedUrl(thumb);
  const logoUrl = n.brand_id ? logoUrls[n.brand_id] : undefined;
  const art = useMemo(
    () => (url ? "" : jobArtSvg({ kind: artKindFor(n.categories), color: n.brand_color, logoUrl, brandName: n.brand_name, uid })),
    [url, n.categories, n.brand_color, n.brand_name, logoUrl, uid],
  );
  const branding = n.branding_count > 0 && n.print_count === 0;
  const color = n.brand_color ?? "#2563EB";
  return (
    <Link href={`/requests/${n.id}`} aria-hidden={hidden || undefined} tabIndex={hidden ? -1 : undefined}
      className="group/card relative block h-[230px] w-[300px] shrink-0 overflow-hidden rounded-2xl ring-1 ring-white/10 transition duration-300 hover:-translate-y-1 hover:ring-2 hover:ring-white/60 sm:w-[340px]">
      {/* thumbnail */}
      {url ? (
        <img src={url} alt="" className="absolute inset-0 h-full w-full object-cover transition duration-500 group-hover/card:scale-105" loading="lazy" />
      ) : (
        // built-in illustration for the job type, in the brand's colours with its logo
        <div className="absolute inset-0 transition duration-500 group-hover/card:scale-105" dangerouslySetInnerHTML={{ __html: art }} />
      )}
      <div className={cn("absolute inset-0 bg-gradient-to-t", url ? "from-black/85 via-black/35 to-black/10" : "from-black/85 via-black/10 to-transparent")} />

      {/* tag */}
      <div className="absolute left-3 top-3 flex gap-1.5">
        {n.tag === "overdue" && <span className="flex items-center gap-1 rounded-full bg-urgent px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide shadow-lg"><AlertTriangle className="h-3 w-3" />Overdue</span>}
        {n.tag === "urgent" && <span className="flex items-center gap-1 rounded-full bg-orange-500 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide shadow-lg"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />Urgent</span>}
        {n.tag === "recent" && <span className="flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide text-navy shadow-lg"><Sparkles className="h-3 w-3" />New</span>}
        {branding && <span className="flex items-center gap-1 rounded-full bg-violet px-2.5 py-1 text-[11px] font-semibold shadow-lg"><Paintbrush className="h-3 w-3" />Branding</span>}
      </div>

      {/* details */}
      <div className="absolute inset-x-0 bottom-0 p-4">
        <p className="flex items-center gap-1.5 text-[11px] font-medium text-white/75">
          <span className="h-2 w-2 rounded-full ring-1 ring-white/50" style={{ background: color }} />
          {n.brand_name ?? "No brand"} · {n.request_number}
        </p>
        <p className="mt-1 line-clamp-2 text-lg font-semibold leading-snug">{n.title}</p>
        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <span className="rounded-md bg-white/15 px-2 py-0.5 backdrop-blur">{STATUS[n.status].label}</span>
          <span className={cn("flex items-center gap-1 font-medium", n.is_overdue ? "text-red-300" : "text-white/80")}>
            <Clock className="h-3 w-3" />
            {n.tag === "recent" && !n.is_overdue
              ? timeAgo(n.submitted_at ?? n.created_at)
              : n.is_overdue ? `${Math.abs(n.days_to_deadline ?? 0)}d overdue` : n.required_by ? `Due ${fmtDate(n.required_by)}` : "No deadline"}
          </span>
        </div>
      </div>
    </Link>
  );
}
