"use client";
import { Building2, CalendarClock, Layers, MapPin, Megaphone, User, Users } from "lucide-react";
import { fmtDate, fmtMoney, fmtNum } from "@/lib/format";
import { PRIORITY } from "@/lib/constants";
import { Avatar, Card, Progress } from "@/components/ui/primitives";
import { BrandDot } from "@/components/common/badges";
import { useApp } from "@/components/shell/app-context";
import type { RequestData } from "./use-request";

export function InfoPanel({ data }: { data: RequestData }) {
  const { people, avatarUrls, logoUrls } = useApp();
  const r = data.request;
  const ov = data.overview;
  const assignees = [...new Set([r.assigned_to, ...data.items.map((i) => i.assigned_to)].filter(Boolean))] as string[];
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-center gap-3">
          {r.brand_id && logoUrls[r.brand_id]
            ? <img src={logoUrls[r.brand_id]} alt="" className="h-10 w-10 rounded-xl object-contain" />
            : <span className="flex h-10 w-10 items-center justify-center rounded-xl text-sm font-bold text-white" style={{ background: ov.brand_color ?? "#94a3b8" }}>{(ov.brand_name ?? "?").slice(0, 2)}</span>}
          <div className="min-w-0">
            <p className="font-mono text-xs text-muted-foreground">{r.request_number}</p>
            <BrandDot color={ov.brand_color} name={ov.brand_name} className="text-sm font-medium" />
          </div>
        </div>
        <dl className="mt-5 space-y-3 text-sm">
          <Info icon={User} label="Requested by">
            <span className="flex items-center gap-2"><Avatar size={20} name={ov.requester_name} url={avatarUrls[r.requested_by]} company="probottlers" />{ov.requester_name}</span>
          </Info>
          <Info icon={CalendarClock} label="Requested · Deadline">{fmtDate(r.requested_at)} → <b>{fmtDate(r.required_by)}</b></Info>
          <Info icon={Layers} label="Priority"><span className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${PRIORITY[r.priority].dot}`} />{PRIORITY[r.priority].label} — {PRIORITY[r.priority].hint}</span></Info>
          {r.department && <Info icon={Building2} label="Department">{r.department}</Info>}
          {r.campaign && <Info icon={Megaphone} label="Campaign / project">{r.campaign}</Info>}
          <Info icon={MapPin} label="Delivery location">{r.delivery_location ?? "—"}</Info>
          <Info icon={Users} label="Production team">
            {assignees.length ? (
              <span className="flex flex-wrap gap-2">{assignees.map((id) => (
                <span key={id} className="flex items-center gap-1.5"><Avatar size={20} name={people[id]?.full_name} url={avatarUrls[id]} company="giraffe" />{people[id]?.full_name}</span>
              ))}</span>
            ) : <span className="text-muted-foreground">Not assigned</span>}
          </Info>
        </dl>
        {r.instructions && (
          <div className="mt-5 rounded-xl bg-muted/60 p-3 text-sm">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Instructions</p>
            <p className="whitespace-pre-wrap">{r.instructions}</p>
          </div>
        )}
        {r.close_reason && <p className="mt-3 text-xs text-muted-foreground">Closed: {r.close_reason}</p>}
      </Card>

      <Card className="p-5">
        <p className="text-sm font-semibold">Progress</p>
        <div className="mt-4 space-y-4">
          <div>
            <div className="mb-1.5 flex justify-between text-xs"><span className="text-muted-foreground">Production (passed QC)</span><span className="font-medium">{fmtNum(ov.qty_qc_passed)} / {fmtNum(ov.qty_required)}</span></div>
            <Progress value={Number(ov.production_pct)} showLabel />
          </div>
          <div>
            <div className="mb-1.5 flex justify-between text-xs"><span className="text-muted-foreground">Delivery (accepted)</span><span className="font-medium">{fmtNum(ov.qty_accepted)} / {fmtNum(ov.qty_required)}</span></div>
            <Progress value={Number(ov.delivery_pct)} tone="green" showLabel />
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <Mini label="Rejected" value={fmtNum(ov.qty_rejected)} tone="text-urgent" />
            <Mini label="Delivered" value={fmtNum(ov.qty_delivered)} />
            <Mini label="Outstanding" value={fmtNum(ov.qty_outstanding)} tone="text-warning" />
          </div>
        </div>
        {ov.approved_total != null && (
          <div className="mt-4 rounded-xl bg-gradient-to-br from-electric/10 to-violet/10 p-3">
            <p className="text-[11px] font-medium text-muted-foreground">Approved cost · {ov.quote_number}</p>
            <p className="text-xl font-semibold tabular-nums">{fmtMoney(ov.approved_total, ov.approved_currency ?? "USD")}</p>
          </div>
        )}
      </Card>
    </div>
  );
}

function Info({ icon: Icon, label, children }: { icon: React.ElementType; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0">
        <dt className="text-[11px] text-muted-foreground">{label}</dt>
        <dd className="mt-0.5">{children}</dd>
      </div>
    </div>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg bg-muted/60 px-2 py-2">
      <p className={`text-sm font-semibold tabular-nums ${tone ?? ""}`}>{value}</p>
      <p className="text-[10px] text-muted-foreground">{label}</p>
    </div>
  );
}
