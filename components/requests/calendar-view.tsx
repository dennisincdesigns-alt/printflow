"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/primitives";
import { todayHarare } from "@/lib/format";
import { cn } from "@/lib/utils";
import { PRIORITY } from "@/lib/constants";
import type { Priority } from "@/lib/types";

export interface CalEvent {
  id: string; date: string; title: string; href: string; kind: "deadline" | "completion" | "delivery" | "delivered" | "campaign" | "branding";
  color?: string | null; priority?: Priority; overdue?: boolean; sub?: string;
}

const KIND_LABEL: Record<CalEvent["kind"], string> = {
  deadline: "Deadline", completion: "Est. completion", delivery: "Expected delivery", delivered: "Delivered", campaign: "Campaign", branding: "Branding date",
};

function iso(d: Date) { return d.toISOString().slice(0, 10); }
function parse(s: string) { return new Date(`${s}T12:00:00Z`); }
function startOfWeek(d: Date) { const x = new Date(d); const dow = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - dow); return x; }

export function CalendarView({ events }: { events: CalEvent[] }) {
  const [view, setView] = useState<"month" | "week" | "day">("month");
  const [cursor, setCursor] = useState(todayHarare());
  const today = todayHarare();
  const byDate = useMemo(() => {
    const m: Record<string, CalEvent[]> = {};
    events.forEach((e) => (m[e.date] ||= []).push(e));
    Object.values(m).forEach((l) => l.sort((a, b) => Number(b.overdue) - Number(a.overdue) || (PRIORITY[a.priority ?? "low"].rank - PRIORITY[b.priority ?? "low"].rank)));
    return m;
  }, [events]);

  const c = parse(cursor);
  const shift = (dir: number) => {
    const d = parse(cursor);
    if (view === "month") d.setUTCMonth(d.getUTCMonth() + dir);
    else d.setUTCDate(d.getUTCDate() + (view === "week" ? 7 : 1) * dir);
    setCursor(iso(d));
  };

  let days: string[] = [];
  if (view === "month") {
    const first = new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), 1, 12));
    const start = startOfWeek(first);
    for (let i = 0; i < 42; i++) { const d = new Date(start); d.setUTCDate(start.getUTCDate() + i); days.push(iso(d)); }
  } else if (view === "week") {
    const start = startOfWeek(c);
    for (let i = 0; i < 7; i++) { const d = new Date(start); d.setUTCDate(start.getUTCDate() + i); days.push(iso(d)); }
  } else days = [cursor];

  const title = view === "day"
    ? c.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : view === "week" ? `Week of ${parse(days[0]!).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}`
    : c.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={() => shift(-1)} aria-label="Previous"><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" onClick={() => shift(1)} aria-label="Next"><ChevronRight className="h-4 w-4" /></Button>
          <Button variant="ghost" size="sm" onClick={() => setCursor(today)}>Today</Button>
          <h3 className="ml-2 text-base font-semibold">{title}</h3>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-3 text-[11px] text-muted-foreground md:flex">
            {(["deadline", "completion", "branding", "delivery", "delivered"] as const).map((k) => <span key={k} className="flex items-center gap-1"><KindIcon kind={k} />{KIND_LABEL[k]}</span>)}
          </div>
          <Segmented value={view} onChange={setView} options={[{ value: "month", label: "Month" }, { value: "week", label: "Week" }, { value: "day", label: "Day" }]} />
        </div>
      </div>
      {view !== "day" && (
        <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-2">{d}</div>)}
        </div>
      )}
      <div className={cn("grid", view === "day" ? "grid-cols-1" : "grid-cols-7")}>
        {days.map((d) => {
          const list = byDate[d] ?? [];
          const outside = view === "month" && parse(d).getUTCMonth() !== c.getUTCMonth();
          const max = view === "month" ? 3 : 50;
          return (
            <div key={d} className={cn("border-b border-r p-1.5", view === "month" ? "min-h-[118px]" : "min-h-[420px]", outside && "bg-muted/30")}>
              <button onClick={() => { setCursor(d); setView("day"); }}
                className={cn("mb-1 flex h-6 w-6 items-center justify-center rounded-full text-xs", d === today ? "bg-electric font-semibold text-white" : outside ? "text-muted-foreground/60" : "text-muted-foreground hover:bg-muted")}>
                {parse(d).getUTCDate()}
              </button>
              <div className="space-y-1">
                {list.slice(0, max).map((e) => (
                  <Link key={e.id} href={e.href} title={`${KIND_LABEL[e.kind]} · ${e.title}`}
                    className={cn("flex items-center gap-1.5 truncate rounded-md border-l-[3px] bg-card px-1.5 py-1 text-[11px] shadow-sm hover:bg-muted", e.overdue && "bg-red-50 dark:bg-red-500/10")}
                    style={{ borderLeftColor: e.color ?? "#94a3b8" }}>
                    <KindIcon kind={e.kind} />
                    {e.priority && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", PRIORITY[e.priority].dot)} />}
                    <span className="truncate">{e.title}</span>
                    {view === "day" && e.sub && <span className="ml-auto truncate text-muted-foreground">{e.sub}</span>}
                  </Link>
                ))}
                {list.length > max && <button onClick={() => { setCursor(d); setView("day"); }} className="px-1.5 text-[11px] font-medium text-electric">+{list.length - max} more</button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function KindIcon({ kind }: { kind: CalEvent["kind"] }) {
  const cls = {
    deadline: "bg-urgent", completion: "bg-sky-500", delivery: "bg-warning", delivered: "bg-success", campaign: "bg-electric", branding: "bg-violet",
  }[kind];
  return <span className={cn("h-1.5 w-3 shrink-0 rounded-sm", cls)} />;
}
