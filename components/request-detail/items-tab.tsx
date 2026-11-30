"use client";
import { useState } from "react";
import { AlertTriangle, Camera, ChevronDown, Factory, Lock, PackageCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { can } from "@/lib/permissions";
import { PRODUCTION_STAGES, STATUS } from "@/lib/constants";
import { fmtDateTime, fmtMoney, fmtNum, timeAgo } from "@/lib/format";
import { requestPath, uploadWithProgress } from "@/lib/storage";
import type { ProductionUpdate, RequestItem, RequestStatus } from "@/lib/types";
import { cn, errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Avatar, Card, Checkbox, EmptyState, Field, Input, Progress, Select, Textarea } from "@/components/ui/primitives";
import { Dropzone, toPending, type PendingFile } from "@/components/ui/dropzone";
import { StatusBadge } from "@/components/common/badges";
import { AttachmentList } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";
import type { RequestData } from "./use-request";

export function ItemsTab({ data, reload }: { data: RequestData; reload: () => void }) {
  const { me, categories, people, avatarUrls } = useApp();
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [progressFor, setProgressFor] = useState<{ item: RequestItem; challenge: boolean } | null>(null);
  const [closeFor, setCloseFor] = useState<RequestItem | null>(null);
  const approvedQuote = data.quotes.find((q) => ["approved", "partially_approved"].includes(q.status));
  const lineFor = (itemId: string) => approvedQuote?.lines.find((l) => l.request_item_id === itemId);
  const gfStaff = Object.values(people).filter((p) => p.company_kind === "giraffe" && p.is_active);
  const live = !["on_hold", "cancelled", "completed", "draft"].includes(data.request.status);

  const assign = async (item: RequestItem, uid: string) => {
    const { error } = await supabaseBrowser().from("request_items").update({ assigned_to: uid || null }).eq("id", item.id);
    if (error) toast.error(errorMessage(error)); else { toast.success("Item assigned"); reload(); }
  };

  if (!data.items.length) return <EmptyState icon={Factory} title="No printing items" />;

  return (
    <div className="space-y-3">
      {data.items.map((it) => {
        const line = lineFor(it.id);
        const prodPct = it.quantity_required ? Math.min(100, (it.qty_qc_passed / it.quantity_required) * 100) : 0;
        const delPct = it.quantity_required ? Math.min(100, ((it.qty_accepted + it.qty_closed) / it.quantity_required) * 100) : 0;
        const outstanding = Math.max(0, it.quantity_required - it.qty_accepted - it.qty_closed);
        const updates = data.updates.filter((u) => u.item_id === it.id);
        const artwork = data.files.filter((f) => f.item_id === it.id && ["artwork", "reference"].includes(f.kind));
        const isOpen = open[it.id] ?? data.items.length === 1;
        return (
          <Card key={it.id} className={cn("overflow-hidden", it.is_cancelled && "opacity-60")}>
            <div className="flex flex-wrap items-center gap-4 px-5 py-4">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-electric/10 text-xs font-semibold text-electric">{it.line_no}</span>
              <button className="min-w-0 flex-1 text-left" onClick={() => setOpen((o) => ({ ...o, [it.id]: !isOpen }))}>
                <p className="font-medium">{it.name}</p>
                <p className="text-xs text-muted-foreground">
                  {fmtNum(it.quantity_required)} {it.uom}{it.width && it.height ? ` · ${it.width}×${it.height} ${it.dim_unit}` : ""}
                  {it.category_id ? ` · ${categories.find((c) => c.id === it.category_id)?.name}` : ""}
                  {line ? ` · ${fmtMoney(line.final_cost, approvedQuote!.currency)}` : ""}
                </p>
              </button>
              <div className="hidden w-48 space-y-1.5 md:block">
                <Progress value={prodPct} showLabel />
                <Progress value={delPct} tone="green" showLabel />
              </div>
              <StatusBadge status={it.status} />
              <ChevronDown className={cn("h-4 w-4 cursor-pointer text-muted-foreground transition", isOpen && "rotate-180")} onClick={() => setOpen((o) => ({ ...o, [it.id]: !isOpen }))} />
            </div>

            {isOpen && (
              <div className="border-t">
                <div className="grid grid-cols-2 gap-px bg-border sm:grid-cols-4 lg:grid-cols-8">
                  {[
                    ["Requested", it.quantity_required], ["Printed", it.qty_printed], ["Passed QC", it.qty_qc_passed], ["Rejected", it.qty_rejected],
                    ["Ready to dispatch", it.qty_ready_dispatch], ["Delivered", it.qty_delivered], ["Accepted", it.qty_accepted], ["Outstanding", outstanding],
                  ].map(([k, v]) => (
                    <div key={k as string} className="bg-card px-4 py-3">
                      <p className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{k}</p>
                      <p className={cn("text-lg font-semibold tabular-nums", k === "Rejected" && Number(v) > 0 && "text-urgent", k === "Outstanding" && Number(v) > 0 && "text-warning")}>{fmtNum(v as number)}</p>
                    </div>
                  ))}
                </div>
                <div className="grid gap-6 p-5 lg:grid-cols-2">
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Specifications</p>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                      {([
                        ["Material", it.material], ["Method", it.print_method], ["Colours", it.colour_spec], ["Finishing", it.finishing],
                        ["Lamination", it.lamination], ["Installation", it.installation], ["Proof required", it.proof_required ? "Yes" : "No"],
                        ["Production stage", STATUS[it.production_stage].label],
                      ] as [string, string | null][]).map(([k, v]) => (
                        <div key={k}><dt className="text-[11px] text-muted-foreground">{k}</dt><dd>{v || "—"}</dd></div>
                      ))}
                    </dl>
                    {it.description && <p className="mt-3 text-sm text-muted-foreground">{it.description}</p>}
                    {it.special_instructions && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{it.special_instructions}</p>}
                    {it.closed_reason && <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3 w-3" />Balance of {fmtNum(it.qty_closed)} closed: {it.closed_reason}</p>}
                    <p className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Artwork & references</p>
                    {artwork.length ? <AttachmentList files={artwork} /> : <p className="text-sm text-muted-foreground">No files attached</p>}
                  </div>
                  <div>
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Production updates</p>
                      {can.assignProduction(me.role) && !it.is_cancelled && (
                        <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><UserPlus className="h-3.5 w-3.5" />
                          <select className="bg-transparent text-xs" value={it.assigned_to ?? ""} onChange={(e) => assign(it, e.target.value)}>
                            <option value="">Unassigned</option>
                            {gfStaff.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                          </select>
                        </label>
                      )}
                    </div>
                    <UpdateFeed updates={updates} data={data} people={people} avatarUrls={avatarUrls} />
                    <div className="mt-4 flex flex-wrap gap-2">
                      {can.recordProduction(me.role) && approvedQuote && live && !it.is_cancelled && it.status !== "completed" && (
                        <>
                          <Button size="sm" onClick={() => setProgressFor({ item: it, challenge: false })}><Factory className="h-3.5 w-3.5" />Update progress</Button>
                          <Button size="sm" variant="outline" onClick={() => setProgressFor({ item: it, challenge: true })}><AlertTriangle className="h-3.5 w-3.5" />Report challenge</Button>
                        </>
                      )}
                      {can.closeBalance(me.role) && approvedQuote && !it.is_cancelled && outstanding > 0 && it.qty_delivered > 0 && (
                        <Button size="sm" variant="outline" onClick={() => setCloseFor(it)}><PackageCheck className="h-3.5 w-3.5" />Close outstanding balance</Button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Card>
        );
      })}

      {progressFor && <ProgressDialog item={progressFor.item} challenge={progressFor.challenge} requestId={data.request.id}
        proofApproved={data.proofs.some((p) => p.item_id === progressFor.item.id && p.status === "approved")}
        onClose={() => setProgressFor(null)} onSaved={() => { setProgressFor(null); reload(); }} />}
      <ConfirmDialog open={!!closeFor} onClose={() => setCloseFor(null)} title={`Close the outstanding balance on “${closeFor?.name}”?`} reason="required"
        body={closeFor ? `${fmtNum(closeFor.quantity_required - closeFor.qty_accepted - closeFor.qty_closed)} ${closeFor.uom} will be formally closed so the item can complete with ${fmtNum(closeFor.qty_accepted)} accepted.` : ""}
        confirmLabel="Close balance"
        onConfirm={async (reason) => {
          const { error } = await supabaseBrowser().rpc("close_item_balance", { p_item: closeFor!.id, p_reason: reason });
          if (error) return toast.error(errorMessage(error));
          toast.success("Balance closed"); setCloseFor(null); reload();
        }} />
    </div>
  );
}

function UpdateFeed({ updates, data, people, avatarUrls }: { updates: ProductionUpdate[]; data: RequestData; people: ReturnType<typeof useApp>["people"]; avatarUrls: Record<string, string> }) {
  if (!updates.length) return <p className="text-sm text-muted-foreground">No production updates yet.</p>;
  return (
    <ol className="relative max-h-[380px] space-y-4 overflow-y-auto border-l pl-5 scrollbar-thin">
      {updates.map((u) => {
        const photos = data.files.filter((f) => f.production_update_id === u.id);
        return (
          <li key={u.id} className="relative">
            <span className={cn("absolute -left-[27px] top-1 h-3 w-3 rounded-full ring-4 ring-card", u.is_challenge ? "bg-urgent" : "bg-electric")} />
            <div className="flex items-center gap-2 text-xs">
              <Avatar size={18} name={people[u.author_id]?.full_name} url={avatarUrls[u.author_id]} company="giraffe" />
              <span className="font-medium">{people[u.author_id]?.full_name}</span>
              <span className="text-muted-foreground" title={fmtDateTime(u.created_at)}>{timeAgo(u.created_at)}</span>
            </div>
            <p className="mt-1 text-sm">
              {u.is_challenge && <span className="mr-1.5 font-semibold text-urgent">Challenge:</span>}
              <b>{STATUS[u.stage].label}</b> · printed {fmtNum(u.qty_printed)}, passed QC {fmtNum(u.qty_qc_passed)}, rejected {fmtNum(u.qty_rejected)}, ready {fmtNum(u.qty_ready_dispatch)}
            </p>
            {u.note && <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{u.note}</p>}
            {photos.length > 0 && <AttachmentList files={photos} grid />}
          </li>
        );
      })}
    </ol>
  );
}

function ProgressDialog({ item, challenge, requestId, proofApproved, onClose, onSaved }: {
  item: RequestItem; challenge: boolean; requestId: string; proofApproved: boolean; onClose: () => void; onSaved: () => void;
}) {
  const { me } = useApp();
  const stageDefault: RequestStatus = PRODUCTION_STAGES.includes(item.production_stage) ? item.production_stage : "ready_for_production";
  const [stage, setStage] = useState<RequestStatus>(stageDefault);
  const [q, setQ] = useState({ printed: String(item.qty_printed), qc: String(item.qty_qc_passed), rejected: String(item.qty_rejected), ready: String(item.qty_ready_dispatch) });
  const [note, setNote] = useState("");
  const [isChallenge, setIsChallenge] = useState(challenge);
  const [photos, setPhotos] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const n = (s: string) => Number(s || 0);
  const errs: string[] = [];
  if (n(q.qc) + n(q.rejected) > n(q.printed)) errs.push("Passed + rejected cannot exceed printed.");
  if (n(q.ready) > n(q.qc)) errs.push("Ready for dispatch cannot exceed passed QC.");
  if (n(q.ready) < item.qty_delivered) errs.push(`${fmtNum(item.qty_delivered)} have already been delivered.`);
  const needsProof = item.proof_required && !proofApproved && stage !== "ready_for_production";

  async function save() {
    if (errs.length || needsProof) return;
    if (isChallenge && !note.trim()) return toast.error("Describe the production challenge");
    setBusy(true);
    const sb = supabaseBrowser();
    const { data: uid, error } = await sb.rpc("record_production_progress", {
      p_item: item.id, p_stage: stage, p_printed: n(q.printed), p_qc_passed: n(q.qc), p_rejected: n(q.rejected), p_ready: n(q.ready),
      p_note: note || null, p_is_challenge: isChallenge,
    });
    if (error) { setBusy(false); return toast.error(errorMessage(error)); }
    let current = photos;
    for (const p of photos) {
      try {
        const path = requestPath(requestId, p.file.name);
        await uploadWithProgress(path, p.file, (pct) => { current = current.map((x) => (x.id === p.id ? { ...x, progress: pct } : x)); setPhotos(current); });
        await sb.from("attachments").insert({ request_id: requestId, item_id: item.id, kind: "production_photo", storage_path: path, file_name: p.file.name,
          mime_type: p.file.type, size_bytes: p.file.size, production_update_id: uid, uploaded_by: me.id, company_id: me.company_id });
      } catch (e) { toast.error(errorMessage(e)); }
    }
    setBusy(false);
    toast.success(isChallenge ? "Challenge reported — Probottlers notified" : "Progress updated");
    onSaved();
  }

  return (
    <Dialog open onClose={onClose} size="lg" title={isChallenge ? "Report production challenge" : "Update production progress"} description={`${item.name} · ${fmtNum(item.quantity_required)} ${item.uom} requested`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={isChallenge ? "danger" : "primary"} loading={busy} disabled={!!errs.length || needsProof} onClick={save}>Save update</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Production stage" className="sm:col-span-2">
          <Select value={stage} onChange={(e) => setStage(e.target.value as RequestStatus)}>
            {PRODUCTION_STAGES.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
          </Select>
        </Field>
        <Field label="Quantity printed"><Input type="number" min="0" step="any" value={q.printed} onChange={(e) => setQ({ ...q, printed: e.target.value })} /></Field>
        <Field label="Passed quality control"><Input type="number" min="0" step="any" value={q.qc} onChange={(e) => setQ({ ...q, qc: e.target.value })} /></Field>
        <Field label="Rejected" hint="Rejected units never count as completed."><Input type="number" min="0" step="any" value={q.rejected} onChange={(e) => setQ({ ...q, rejected: e.target.value })} /></Field>
        <Field label="Ready for dispatch"><Input type="number" min="0" step="any" value={q.ready} onChange={(e) => setQ({ ...q, ready: e.target.value })} /></Field>
        <div className="sm:col-span-2">
          <p className="mb-1 text-xs text-muted-foreground">Production progress after this update</p>
          <Progress value={item.quantity_required ? (n(q.qc) / item.quantity_required) * 100 : 0} showLabel />
        </div>
        <Field label={isChallenge ? "Describe the challenge" : "Notes"} className="sm:col-span-2" required={isChallenge}><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="sm:col-span-2">
          <span className="label flex items-center gap-1"><Camera className="h-3.5 w-3.5" />Production photographs</span>
          <Dropzone compact accept="image/*,.pdf" files={photos} onAdd={(f) => setPhotos((l) => [...l, ...toPending(f)])} onRemove={(id) => setPhotos((l) => l.filter((x) => x.id !== id))} />
        </div>
        <Checkbox className="sm:col-span-2" label="Flag as a production challenge (notifies Probottlers)" checked={isChallenge} onChange={(e) => setIsChallenge(e.target.checked)} />
        {(errs.length > 0 || needsProof) && (
          <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300 sm:col-span-2">
            {needsProof && <p>This item needs an approved print proof before printing starts.</p>}
            {errs.map((e) => <p key={e}>{e}</p>)}
          </div>
        )}
      </div>
    </Dialog>
  );
}
