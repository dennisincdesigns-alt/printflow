"use client";
import { useState } from "react";
import { Camera, Car, CheckCircle2, MapPin, CalendarDays, Paintbrush, PlayCircle, RotateCcw, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { can } from "@/lib/permissions";
import { BRANDING_STAGE_INFO, brandingFields } from "@/lib/constants";
import { fmtDate, fmtDateTime, fmtMoney, timeAgo } from "@/lib/format";
import { requestPath, uploadWithProgress } from "@/lib/storage";
import type { RequestItem, RequestStatus } from "@/lib/types";
import { cn, errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Avatar, Card, Field, Input, Textarea } from "@/components/ui/primitives";
import { Dropzone, toPending, type PendingFile } from "@/components/ui/dropzone";
import { StatusBadge } from "@/components/common/badges";
import { AttachmentList } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";
import type { RequestData } from "./use-request";

type Stage = "ready_for_branding" | "branding_in_progress" | "branding_completed";
const STEPS: Stage[] = ["ready_for_branding", "branding_in_progress", "branding_completed"];

export function BrandingItemCard({ item: it, data, reload }: { item: RequestItem; data: RequestData; reload: () => void }) {
  const { me, people, avatarUrls, categories } = useApp();
  const bf = brandingFields(categories.find((c) => c.id === it.category_id)?.name);
  const [dialog, setDialog] = useState<null | { stage: Stage }>(null);
  const [pbDialog, setPbDialog] = useState<null | "signoff" | "rework">(null);
  const approved = data.quotes.find((q) => ["approved", "partially_approved"].includes(q.status));
  const line = approved?.lines.find((l) => l.request_item_id === it.id);
  const live = !["on_hold", "cancelled", "completed", "draft"].includes(data.request.status);
  const stage = it.production_stage as RequestStatus;
  const signedOff = !!it.signed_off_at;
  const stepIdx = signedOff ? 3 : STEPS.indexOf(stage as Stage);
  const updates = data.updates.filter((u) => u.item_id === it.id);
  const files = data.files.filter((f) => f.item_id === it.id && ["artwork", "reference"].includes(f.kind));
  const owner = data.request.requested_by === me.id;
  const gfCan = can.recordProduction(me.role) && !!approved && live && !it.is_cancelled && !signedOff;
  const pbCan = can.confirmReceipt(me.role, owner) && stage === "branding_completed" && !signedOff;

  const decide = async (kind: "signoff" | "rework", note: string) => {
    const sb = supabaseBrowser();
    const { error } = kind === "signoff"
      ? await sb.rpc("sign_off_branding", { p_item: it.id, p_note: note || null })
      : await sb.rpc("request_branding_rework", { p_item: it.id, p_note: note });
    if (error) return toast.error(errorMessage(error));
    toast.success(kind === "signoff" ? "Branding signed off" : "Rework requested — Giraffe notified");
    setPbDialog(null);
    reload();
  };

  return (
    <Card className={cn("overflow-hidden", it.is_cancelled && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-4 px-5 py-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet/10 text-violet"><Paintbrush className="h-4 w-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-medium">{it.name}</p>
          <p className="text-xs text-muted-foreground">
            {bf.kind} job{it.vehicle_registration ? ` · ${it.vehicle_registration}` : ""}{it.vehicle_description ? ` · ${it.vehicle_description}` : ""}
            {line ? ` · ${fmtMoney(line.final_cost, approved!.currency)}` : ""}
          </p>
        </div>
        <StatusBadge status={it.status} />
      </div>

      {/* stage stepper */}
      <div className="border-t bg-muted/30 px-5 py-4">
        <ol className="grid grid-cols-4 gap-2">
          {[...STEPS.map((s) => ({ key: s, label: BRANDING_STAGE_INFO[s].label })), { key: "signed", label: "Signed off" }].map((s, i) => {
            const done = approved && (i < stepIdx || (signedOff && i === 3));
            const current = approved && i === stepIdx && !signedOff;
            return (
              <li key={s.key} className="flex flex-col items-center text-center">
                <span className={cn("flex h-8 w-8 items-center justify-center rounded-full border-2 text-xs font-semibold",
                  done ? "border-transparent bg-gradient-to-br from-violet to-electric text-white" : current ? "border-violet bg-card text-violet shadow-glow" : "border-border bg-card text-muted-foreground")}>
                  {done ? <CheckCircle2 className="h-4 w-4" /> : i + 1}
                </span>
                <span className={cn("mt-1.5 text-[11px] font-medium leading-tight", current ? "text-violet" : done ? "" : "text-muted-foreground")}>{s.label}</span>
              </li>
            );
          })}
        </ol>
        {!approved && <p className="mt-3 text-center text-xs text-muted-foreground">Branding starts once the quotation is approved.</p>}
        {approved && !signedOff && STEPS.includes(stage as Stage) && <p className="mt-3 text-center text-xs text-muted-foreground">{BRANDING_STAGE_INFO[stage as Stage].hint}</p>}
      </div>

      <div className="grid gap-6 p-5 lg:grid-cols-2">
        <div className="space-y-3 text-sm">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Info icon={Car} label={bf.refLabel}>{it.vehicle_registration || "—"}</Info>
            <Info icon={Car} label={bf.descLabel}>{it.vehicle_description || "—"}</Info>
            <Info icon={MapPin} label={bf.siteLabel.split(" (")[0]!}>{it.branding_site || data.request.delivery_location || "—"}</Info>
            <Info icon={CalendarDays} label={bf.dateLabel}>{fmtDate(it.scheduled_for)}</Info>
          </dl>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
            <Info icon={ThumbsUp} label="Sign-off">{signedOff ? `${people[it.signed_off_by ?? ""]?.full_name ?? ""} · ${fmtDate(it.signed_off_at)}` : "Pending"}</Info>
          </dl>
          {it.special_instructions && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{it.special_instructions}</p>}
          {it.sign_off_note && <p className="text-muted-foreground">Sign-off note: {it.sign_off_note}</p>}
          <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Artwork & {bf.photosLabel.toLowerCase()}</p>
          {files.length ? <AttachmentList files={files} /> : <p className="text-muted-foreground">No files attached</p>}
        </div>
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Branding updates</p>
          {updates.length === 0 ? <p className="text-sm text-muted-foreground">No updates yet.</p> : (
            <ol className="max-h-[340px] space-y-4 overflow-y-auto border-l pl-5 scrollbar-thin">
              {updates.map((u) => (
                <li key={u.id} className="relative">
                  <span className="absolute -left-[27px] top-1 h-3 w-3 rounded-full bg-violet ring-4 ring-card" />
                  <div className="flex items-center gap-2 text-xs">
                    <Avatar size={18} name={people[u.author_id]?.full_name} url={avatarUrls[u.author_id]} company="giraffe" />
                    <span className="font-medium">{people[u.author_id]?.full_name}</span>
                    <span className="text-muted-foreground" title={fmtDateTime(u.created_at)}>{timeAgo(u.created_at)}</span>
                  </div>
                  <p className="mt-1 text-sm font-medium">{BRANDING_STAGE_INFO[u.stage as Stage]?.label ?? u.stage}</p>
                  {u.note && <p className="text-sm text-muted-foreground">{u.note}</p>}
                  <AttachmentList files={data.files.filter((f) => f.production_update_id === u.id)} grid />
                </li>
              ))}
            </ol>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            {gfCan && stage === "ready_for_branding" && <Button size="sm" variant="violet" onClick={() => setDialog({ stage: "branding_in_progress" })}><PlayCircle className="h-3.5 w-3.5" />Start branding</Button>}
            {gfCan && stage === "ready_for_branding" && <Button size="sm" variant="outline" onClick={() => setDialog({ stage: "ready_for_branding" })}><CalendarDays className="h-3.5 w-3.5" />Set branding date</Button>}
            {gfCan && stage === "branding_in_progress" && <Button size="sm" variant="success" onClick={() => setDialog({ stage: "branding_completed" })}><CheckCircle2 className="h-3.5 w-3.5" />Mark branding complete</Button>}
            {gfCan && stage === "branding_completed" && <p className="text-sm text-muted-foreground">Waiting for Probottlers to sign off.</p>}
            {pbCan && <Button size="sm" variant="success" onClick={() => setPbDialog("signoff")}><ThumbsUp className="h-3.5 w-3.5" />Sign off branding</Button>}
            {pbCan && <Button size="sm" variant="outline" onClick={() => setPbDialog("rework")}><RotateCcw className="h-3.5 w-3.5" />Request rework</Button>}
          </div>
        </div>
      </div>

      {dialog && <StageDialog doneNote={bf.doneNote} item={it} stage={dialog.stage} requestId={data.request.id} onClose={() => setDialog(null)} onDone={() => { setDialog(null); reload(); }} />}
      <ConfirmDialog open={pbDialog === "signoff"} onClose={() => setPbDialog(null)} tone="success" title={`Sign off “${it.name}”?`} confirmLabel="Sign off"
        body="Confirms the branding was done to your satisfaction. The job is then complete." reason="optional" reasonLabel="Comment (optional)" onConfirm={(n) => decide("signoff", n)} />
      <ConfirmDialog open={pbDialog === "rework"} onClose={() => setPbDialog(null)} title="Request rework" reason="required" reasonLabel="What needs fixing?" confirmLabel="Send to Giraffe"
        body="The job goes back to Branding in Progress." onConfirm={(n) => decide("rework", n)} />
    </Card>
  );
}

function Info({ icon: Icon, label, children }: { icon: React.ElementType; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      <div><dt className="text-[11px] text-muted-foreground">{label}</dt><dd>{children}</dd></div>
    </div>
  );
}

function StageDialog({ item, stage, requestId, doneNote, onClose, onDone }: { item: RequestItem; stage: Stage; requestId: string; doneNote: string; onClose: () => void; onDone: () => void }) {
  const { me } = useApp();
  const [note, setNote] = useState("");
  const [date, setDate] = useState(item.scheduled_for ?? "");
  const [photos, setPhotos] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const title = stage === "branding_in_progress" ? "Start branding / installation" : stage === "branding_completed" ? "Mark as complete" : "Set date";
  const save = async () => {
    setBusy(true);
    const sb = supabaseBrowser();
    const { data: uid, error } = await sb.rpc("record_branding_progress", { p_item: item.id, p_stage: stage, p_note: note || null, p_scheduled_for: date || null });
    if (error) { setBusy(false); return toast.error(errorMessage(error)); }
    let cur = photos;
    for (const p of photos) {
      try {
        const path = requestPath(requestId, p.file.name);
        await uploadWithProgress(path, p.file, (pct) => { cur = cur.map((x) => (x.id === p.id ? { ...x, progress: pct } : x)); setPhotos(cur); });
        await sb.from("attachments").insert({ request_id: requestId, item_id: item.id, kind: "production_photo", storage_path: path, file_name: p.file.name,
          mime_type: p.file.type, size_bytes: p.file.size, production_update_id: uid, uploaded_by: me.id, company_id: me.company_id });
      } catch (e) { toast.error(errorMessage(e)); }
    }
    setBusy(false);
    toast.success(stage === "branding_completed" ? "Marked complete — Probottlers asked to sign off" : "Updated");
    onDone();
  };
  return (
    <Dialog open onClose={onClose} title={title} description={item.name}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={stage === "branding_completed" ? "success" : "violet"} loading={busy} onClick={save}>{title}</Button></>}>
      <div className="space-y-4">
        {stage !== "branding_completed" && <Field label="Branding date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>}
        <Field label="Notes"><Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={stage === "branding_completed" ? doneNote : ""} /></Field>
        <div>
          <span className="label flex items-center gap-1"><Camera className="h-3.5 w-3.5" />{stage === "branding_completed" ? "Photos of the finished branding" : "Photos"}</span>
          <Dropzone compact accept="image/*" files={photos} onAdd={(f) => setPhotos((l) => [...l, ...toPending(f)])} onRemove={(id) => setPhotos((l) => l.filter((x) => x.id !== id))} />
        </div>
      </div>
    </Dialog>
  );
}
