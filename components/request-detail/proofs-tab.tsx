"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Columns2, Download, FileCheck2, MapPin, Minus, Plus, RotateCcw, Upload, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { PROOF_TYPE } from "@/lib/constants";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { isImage, isPdf, requestPath, uploadWithProgress } from "@/lib/storage";
import type { Pin, ProofType, ProofVersion } from "@/lib/types";
import { cn, errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Avatar, Card, EmptyState, Field, Select, Textarea } from "@/components/ui/primitives";
import { Dropzone, toPending, type PendingFile } from "@/components/ui/dropzone";
import { ProofBadge } from "@/components/common/badges";
import { openFile, useSignedUrl } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";
import type { RequestData } from "./use-request";

export function ProofsTab({ data, reload }: { data: RequestData; reload: () => void }) {
  const { me } = useApp();
  const params = useSearchParams();
  const items = data.items.filter((i) => !i.is_cancelled);
  const initialProof = data.proofs.find((p) => p.id === params.get("proof"));
  const [itemId, setItemId] = useState(initialProof?.item_id ?? items.find((i) => data.proofs.some((p) => p.item_id === i.id))?.id ?? items[0]?.id ?? "");
  const versions = data.proofs.filter((p) => p.item_id === itemId);
  const [proofId, setProofId] = useState<string | null>(initialProof?.id ?? null);
  const current = versions.find((v) => v.id === proofId) ?? versions[0] ?? null;
  const [compareId, setCompareId] = useState<string | null>(null);
  const compare = versions.find((v) => v.id === compareId) ?? null;
  const [uploadOpen, setUploadOpen] = useState(false);
  const artwork = data.files.filter((f) => f.item_id === itemId && f.kind === "artwork");

  useEffect(() => { setProofId(null); setCompareId(null); }, [itemId]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {items.map((i) => {
          const latest = data.proofs.find((p) => p.item_id === i.id);
          return (
            <button key={i.id} onClick={() => setItemId(i.id)}
              className={cn("flex items-center gap-2 rounded-xl border px-3 py-2 text-xs transition", itemId === i.id ? "border-electric bg-electric/5" : "bg-card hover:bg-muted")}>
              <span className="font-medium">{i.name}</span>
              {latest ? <ProofBadge status={latest.status} /> : <span className="text-muted-foreground">{i.proof_required ? "No proof yet" : "Proof optional"}</span>}
            </button>
          );
        })}
        {can.uploadProof(me.role) && itemId && !["cancelled", "completed", "draft"].includes(data.request.status) && (
          <Button size="sm" className="ml-auto" onClick={() => setUploadOpen(true)}><Upload className="h-3.5 w-3.5" />Upload proof</Button>
        )}
      </div>

      {!current ? (
        <Card><EmptyState icon={FileCheck2} title="No print proofs for this item yet"
          body={can.uploadProof(me.role) ? "Upload a digital proof, colour proof, sample photo or mockup for Probottlers to review." : "Giraffe will upload proofs here for review and approval."} /></Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
          <div className="space-y-3">
            <div className={cn("grid gap-3", compare && "md:grid-cols-2")}>
              {compare && <ProofCanvas key={compare.id} proof={compare} label={`v${compare.version_no} (compare)`} readOnly />}
              <ProofCanvas key={current.id} proof={current} label={`v${current.version_no}`} />
            </div>
          </div>
          <div className="space-y-3">
            <Card className="p-4">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Versions</p>
              <ul className="space-y-1.5">
                {versions.map((v) => (
                  <li key={v.id}>
                    <button onClick={() => setProofId(v.id)} className={cn("flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs", current.id === v.id ? "bg-electric/10" : "hover:bg-muted")}>
                      <span><b>v{v.version_no}</b> · {PROOF_TYPE[v.proof_type]}<br /><span className="text-muted-foreground">{timeAgo(v.created_at)}</span></span>
                      <ProofBadge status={v.status} />
                    </button>
                  </li>
                ))}
              </ul>
              {versions.length > 1 && (
                <div className="mt-3 flex items-center gap-2">
                  <Columns2 className="h-4 w-4 text-muted-foreground" />
                  <Select className="h-8 text-xs" value={compareId ?? ""} onChange={(e) => setCompareId(e.target.value || null)}>
                    <option value="">Compare with…</option>
                    {versions.filter((v) => v.id !== current.id).map((v) => <option key={v.id} value={v.id}>Version {v.version_no}</option>)}
                  </Select>
                </div>
              )}
            </Card>
            <Decision proof={current} reload={reload} />
            {artwork.length > 0 && (
              <Card className="p-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Original artwork</p>
                {artwork.map((a) => <button key={a.id} onClick={() => openFile(a.storage_path, a.file_name)} className="block truncate text-sm text-electric hover:underline">{a.file_name}</button>)}
              </Card>
            )}
          </div>
        </div>
      )}
      {uploadOpen && <UploadProofDialog requestId={data.request.id} itemId={itemId} onClose={() => setUploadOpen(false)} onDone={() => { setUploadOpen(false); reload(); }} />}
    </div>
  );
}

function Decision({ proof, reload }: { proof: ProofVersion; reload: () => void }) {
  const { me, people } = useApp();
  const [dialog, setDialog] = useState<null | "approved" | "rejected" | "changes_requested">(null);
  const decide = async (decision: string, note: string) => {
    const { error } = await supabaseBrowser().rpc("decide_proof", { p_proof: proof.id, p_decision: decision, p_note: note || null });
    if (error) return toast.error(errorMessage(error));
    toast.success(decision === "approved" ? "Proof approved — production can begin" : "Feedback sent to Giraffe");
    setDialog(null);
    reload();
  };
  return (
    <Card className="p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold">Version {proof.version_no}</p>
        <ProofBadge status={proof.status} />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{PROOF_TYPE[proof.proof_type]} · uploaded by {people[proof.uploaded_by]?.full_name} · {fmtDateTime(proof.created_at)}</p>
      {proof.notes && <p className="mt-2 text-sm">{proof.notes}</p>}
      {proof.decided_at && (
        <p className="mt-3 rounded-lg bg-muted/60 p-2.5 text-xs">
          <b>{people[proof.decided_by ?? ""]?.full_name}</b> · {fmtDateTime(proof.decided_at)}{proof.decision_note ? <><br />{proof.decision_note}</> : null}
        </p>
      )}
      <Button size="sm" variant="ghost" className="mt-2" onClick={() => openFile(proof.storage_path, proof.file_name, true)}><Download className="h-3.5 w-3.5" />Download proof</Button>
      {proof.status === "pending" && can.approveProof(me.role) && (
        <div className="mt-3 grid gap-2">
          <Button variant="success" onClick={() => setDialog("approved")}><CheckCircle2 className="h-4 w-4" />Approve proof</Button>
          <Button variant="outline" onClick={() => setDialog("changes_requested")}><RotateCcw className="h-4 w-4" />Request corrections</Button>
          <Button variant="ghost" className="text-urgent" onClick={() => setDialog("rejected")}><XCircle className="h-4 w-4" />Reject</Button>
        </div>
      )}
      {proof.status === "pending" && !can.approveProof(me.role) && me.role?.startsWith("pb_") && <p className="mt-3 text-xs text-muted-foreground">Add pinned comments on the proof. A Probottlers administrator gives final approval.</p>}
      <ConfirmDialog open={dialog === "approved"} onClose={() => setDialog(null)} tone="success" title="Approve this proof?" reason="optional" reasonLabel="Note (optional)" confirmLabel="Approve"
        body="Giraffe can start printing this item once it is approved." onConfirm={(n) => decide("approved", n)} />
      <ConfirmDialog open={dialog === "changes_requested"} onClose={() => setDialog(null)} title="Request corrections" reason="required" reasonLabel="Corrections needed" confirmLabel="Send"
        body="Pinned comments on the proof are shared with Giraffe too." onConfirm={(n) => decide("changes_requested", n)} />
      <ConfirmDialog open={dialog === "rejected"} onClose={() => setDialog(null)} tone="danger" title="Reject this proof?" reason="required" confirmLabel="Reject" onConfirm={(n) => decide("rejected", n)} />
    </Card>
  );
}

/** Zoomable proof preview with click-to-pin feedback. */
function ProofCanvas({ proof, label, readOnly }: { proof: ProofVersion; label: string; readOnly?: boolean }) {
  const { people, avatarUrls } = useApp();
  const url = useSignedUrl(proof.storage_path);
  const [zoom, setZoom] = useState(1);
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [text, setText] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const image = isImage(proof.file_name) || isImage(proof.mime_type);
  const { data: pins, reload } = useQuery(async () => {
    const { data } = await supabaseBrowser().from("pinned_feedback").select("*").eq("proof_version_id", proof.id).order("pin_no");
    return (data ?? []) as Pin[];
  }, [proof.id]);
  useRealtime(`pins-${proof.id}`, [{ table: "pinned_feedback", filter: `proof_version_id=eq.${proof.id}` }], () => reload());
  const visible = useMemo(() => (pins ?? []).filter((p) => showResolved || !p.is_resolved), [pins, showResolved]);

  const place = (e: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly || !image) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setDraft({ x: ((e.clientX - rect.left) / rect.width) * 100, y: ((e.clientY - rect.top) / rect.height) * 100 });
    setText("");
  };
  const savePin = async () => {
    if (!draft || !text.trim()) return;
    const { error } = await supabaseBrowser().from("pinned_feedback").insert({ proof_version_id: proof.id, x_pct: draft.x.toFixed(3), y_pct: draft.y.toFixed(3), body: text.trim() });
    if (error) return toast.error(errorMessage(error));
    setDraft(null);
    reload();
  };
  const resolve = async (p: Pin) => {
    const { error } = await supabaseBrowser().from("pinned_feedback").update({ is_resolved: !p.is_resolved }).eq("id", p.id);
    if (error) toast.error(errorMessage(error)); else reload();
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b px-4 py-2">
        <p className="text-sm font-semibold">{label} <span className="font-normal text-muted-foreground">· {proof.file_name}</span></p>
        <div className="flex items-center gap-1">
          {image && <>
            <button className="rounded p-1.5 hover:bg-muted" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Zoom out"><Minus className="h-4 w-4" /></button>
            <span className="w-12 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <button className="rounded p-1.5 hover:bg-muted" onClick={() => setZoom((z) => Math.min(4, z + 0.25))} aria-label="Zoom in"><Plus className="h-4 w-4" /></button>
            <button className="rounded px-2 py-1 text-xs hover:bg-muted" onClick={() => setZoom(1)}>Fit</button>
          </>}
        </div>
      </div>
      <div className="relative max-h-[640px] overflow-auto bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:20px_20px] scrollbar-thin dark:bg-[repeating-conic-gradient(#0f172a_0_25%,#111827_0_50%)]">
        {!url ? <div className="flex h-80 items-center justify-center text-sm text-muted-foreground">Loading…</div>
          : image ? (
            <div ref={frame} className={cn("relative mx-auto origin-top-left", !readOnly && "cursor-crosshair")} style={{ width: `${zoom * 100}%` }} onClick={place}>
              <img src={url} alt={proof.file_name} className="block w-full select-none" draggable={false} />
              {visible.map((p) => (
                <button key={p.id} onClick={(e) => { e.stopPropagation(); setActive(active === p.id ? null : p.id); }}
                  className={cn("absolute flex h-7 w-7 -translate-x-1/2 -translate-y-full items-center justify-center rounded-full rounded-bl-none text-xs font-bold text-white shadow-lg ring-2 ring-white transition hover:scale-110",
                    p.is_resolved ? "bg-slate-400" : "bg-violet", active === p.id && "scale-110 bg-electric")}
                  style={{ left: `${p.x_pct}%`, top: `${p.y_pct}%` }}>{p.pin_no}</button>
              ))}
              {draft && (
                <div className="absolute z-10" style={{ left: `${draft.x}%`, top: `${draft.y}%` }} onClick={(e) => e.stopPropagation()}>
                  <span className="absolute -translate-x-1/2 -translate-y-full"><MapPin className="h-7 w-7 fill-electric text-white" /></span>
                  <div className="absolute left-3 top-1 w-64 rounded-xl border bg-card p-2.5 shadow-lift">
                    <Textarea autoFocus className="min-h-[70px] text-sm" placeholder="e.g. Please adjust the blue colour to match the approved brand guidelines." value={text} onChange={(e) => setText(e.target.value)} />
                    <div className="mt-2 flex justify-end gap-1.5">
                      <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
                      <Button size="sm" onClick={savePin} disabled={!text.trim()}>Pin comment</Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : isPdf(proof.file_name) ? <iframe src={url} title={proof.file_name} className="h-[640px] w-full bg-white" />
          : <div className="flex h-60 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">Preview unavailable for this format.<Button size="sm" variant="outline" onClick={() => openFile(proof.storage_path, proof.file_name, true)}>Download</Button></div>}
      </div>
      {image && (
        <div className="border-t px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pinned feedback {!readOnly && <span className="font-normal normal-case">· click the proof to add a pin</span>}</p>
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />Show resolved</label>
          </div>
          {visible.length === 0 && <p className="text-sm text-muted-foreground">No pinned comments.</p>}
          <ul className="space-y-2">
            {visible.map((p) => (
              <li key={p.id} onMouseEnter={() => setActive(p.id)} className={cn("flex gap-2.5 rounded-lg p-2 text-sm", active === p.id && "bg-muted")}>
                <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white", p.is_resolved ? "bg-slate-400" : "bg-violet")}>{p.pin_no}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-xs"><Avatar size={16} name={people[p.author_id]?.full_name} url={avatarUrls[p.author_id]} company={people[p.author_id]?.company_kind} /><b>{people[p.author_id]?.full_name}</b><span className="text-muted-foreground">{timeAgo(p.created_at)}</span></p>
                  <p className={cn("mt-0.5", p.is_resolved && "text-muted-foreground line-through")}>{p.body}</p>
                </div>
                {!readOnly && <button onClick={() => resolve(p)} className="shrink-0 text-xs text-electric hover:underline">{p.is_resolved ? "Reopen" : "Resolve"}</button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

function UploadProofDialog({ requestId, itemId, onClose, onDone }: { requestId: string; itemId: string; onClose: () => void; onDone: () => void }) {
  const [type, setType] = useState<ProofType>("digital_proof");
  const [notes, setNotes] = useState("");
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const upload = async () => {
    const f = files[0];
    if (!f) return toast.error("Choose a proof file");
    setBusy(true);
    try {
      const path = requestPath(requestId, f.file.name);
      await uploadWithProgress(path, f.file, (pct) => setFiles([{ ...f, progress: pct }]));
      const { error } = await supabaseBrowser().from("proof_versions").insert({
        request_id: requestId, item_id: itemId, proof_type: type, storage_path: path, file_name: f.file.name, mime_type: f.file.type || null, notes: notes || null,
      });
      if (error) throw error;
      toast.success("Proof uploaded — Probottlers notified");
      onDone();
    } catch (e) { toast.error(errorMessage(e)); }
    setBusy(false);
  };
  return (
    <Dialog open onClose={onClose} title="Upload print proof" description="A new version supersedes any proof still awaiting review."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={upload}>Upload</Button></>}>
      <div className="space-y-4">
        <Field label="Proof type"><Select value={type} onChange={(e) => setType(e.target.value as ProofType)}>{Object.entries(PROOF_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Dropzone multiple={false} files={files} onAdd={(f) => setFiles(toPending(f).slice(0, 1))} onRemove={() => setFiles([])} hint="Images can be annotated with pinned comments; PDFs are previewed inline." />
        <Field label="Notes"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}
