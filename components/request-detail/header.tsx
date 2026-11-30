"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive, ArchiveRestore, CheckCircle2, Copy, FileDown, Inbox, MoreHorizontal, Pause, Pencil, Play, Send, Star, Trash2, UserPlus, XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { can } from "@/lib/permissions";
import { PRIORITY, STATUS } from "@/lib/constants";
import { fmtDate, fmtNum } from "@/lib/format";
import { downloadPdf } from "@/lib/export";
import type { Priority } from "@/lib/types";
import { cn, errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dropdown, MenuItem } from "@/components/ui/dropdown";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/primitives";
import { BrandDot, DeadlineChip, PriorityBadge, StatusBadge } from "@/components/common/badges";
import { useApp } from "@/components/shell/app-context";
import type { RequestData } from "./use-request";

export function RequestHeader({ data, reload, onTab }: { data: RequestData; reload: () => void; onTab: (t: string) => void }) {
  const { me, people, categories } = useApp();
  const router = useRouter();
  const r = data.request;
  const ov = data.overview;
  const owner = r.requested_by === me.id;
  const pb = me.role?.startsWith("pb_");
  const closed = ["completed", "cancelled"].includes(r.status);
  const preQuote = ["draft", "request_submitted", "awaiting_quotation"].includes(r.status);
  const canEdit = pb && (me.role === "pb_admin" || owner) && preQuote;
  const [dialog, setDialog] = useState<null | "cancel" | "hold" | "resume" | "assign" | "delete">(null);
  const [busy, setBusy] = useState(false);
  const [assignee, setAssignee] = useState(r.assigned_to ?? "");

  async function rpc(fn: string, args: Record<string, unknown>, ok: string) {
    setBusy(true);
    const { data: res, error } = await supabaseBrowser().rpc(fn, args);
    setBusy(false);
    if (error) { toast.error(errorMessage(error)); return null; }
    toast.success(ok);
    setDialog(null);
    reload();
    return res ?? true;
  }
  async function update(patch: Record<string, unknown>, ok: string) {
    const { error } = await supabaseBrowser().from("printing_requests").update(patch).eq("id", r.id);
    if (error) return toast.error(errorMessage(error));
    toast.success(ok);
    reload();
  }
  async function toggleFav() {
    const sb = supabaseBrowser();
    const { error } = ov.is_favourite
      ? await sb.from("favourites").delete().eq("request_id", r.id).eq("user_id", me.id)
      : await sb.from("favourites").insert({ request_id: r.id, user_id: me.id });
    if (error) toast.error(errorMessage(error)); else reload();
  }
  async function del() {
    const { error } = await supabaseBrowser().from("printing_requests").delete().eq("id", r.id);
    if (error) return toast.error(errorMessage(error));
    toast.success("Draft deleted");
    router.push("/requests");
  }

  const exportForm = () => downloadPdf(`${r.request_number}.pdf`, {
    title: `${r.request_number} — ${r.title}`, subtitle: "Printing request form", landscape: true,
    summary: [
      ["Brand", ov.brand_name ?? "—"], ["Requested by", ov.requester_name ?? "—"], ["Date requested", fmtDate(r.requested_at)],
      ["Required delivery", fmtDate(r.required_by)], ["Priority", PRIORITY[r.priority].label], ["Campaign", r.campaign ?? "—"],
      ["Delivery location", r.delivery_location ?? "—"], ["Department", r.department ?? "—"], ["Status", STATUS[r.status].label],
      ["Instructions", r.instructions ?? "—"],
    ],
    headers: ["#", "Item", "Category", "Qty", "Unit", "Size", "Material", "Method", "Colours", "Finishing", "Lamination", "Installation", "Instructions"],
    rows: data.items.map((i) => [i.line_no, i.name + (i.description ? `\n${i.description}` : ""), categories.find((c) => c.id === i.category_id)?.name ?? "",
      fmtNum(i.quantity_required), i.uom, i.width && i.height ? `${i.width}×${i.height} ${i.dim_unit}` : "", i.material, i.print_method,
      i.colour_spec, i.finishing, i.lamination, i.installation, i.special_instructions]),
  });

  const gfStaff = Object.values(people).filter((p) => p.company_kind === "giraffe" && p.is_active);

  return (
    <div className="mb-5">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Link href="/requests" className="hover:text-foreground">Printing Requests</Link><span>/</span>
        <span className="font-medium text-foreground">{r.request_number}</span>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{r.title}</h1>
            <button onClick={toggleFav} aria-label="Favourite" className="rounded-lg p-1 hover:bg-muted">
              <Star className={cn("h-5 w-5", ov.is_favourite ? "fill-amber-400 text-amber-400" : "text-muted-foreground")} />
            </button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2.5 text-sm">
            <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs">{r.is_template ? "Template" : r.request_number}</span>
            <StatusBadge status={r.status} />
            {pb && !closed ? (
              <Select value={r.priority} onChange={(e) => update({ priority: e.target.value as Priority }, "Priority updated — Giraffe notified")}
                className={cn("h-7 w-auto rounded-full py-0 pl-3 pr-7 text-[11px] font-medium ring-1 ring-inset", PRIORITY[r.priority].chip)}>
                {Object.entries(PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
              </Select>
            ) : <PriorityBadge priority={r.priority} />}
            <BrandDot color={ov.brand_color} name={ov.brand_name} className="text-sm" />
            <span className="text-xs text-muted-foreground">Due {fmtDate(r.required_by)}</span>
            <DeadlineChip date={r.required_by} days={ov.days_to_deadline} overdue={ov.is_overdue} done={closed || r.status === "delivered"} />
            {r.is_archived && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px]">Archived</span>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {r.status === "draft" && (canEdit || r.is_template) && (
            <>
              <Link href={`/requests/${r.id}/edit`}><Button variant="outline"><Pencil className="h-4 w-4" />Edit</Button></Link>
              {!r.is_template && <Button loading={busy} onClick={() => rpc("submit_request", { p_request: r.id }, "Request submitted — Giraffe notified")}><Send className="h-4 w-4" />Submit</Button>}
            </>
          )}
          {r.status !== "draft" && canEdit && <Link href={`/requests/${r.id}/edit`}><Button variant="outline"><Pencil className="h-4 w-4" />Edit details</Button></Link>}
          {me.role === "gf_admin" && r.status === "request_submitted" && (
            <Button loading={busy} onClick={() => rpc("acknowledge_request", { p_request: r.id }, "Acknowledged — quoting started")}><Inbox className="h-4 w-4" />Acknowledge</Button>
          )}
          {me.role === "gf_admin" && ["request_submitted", "awaiting_quotation"].includes(r.status) && !data.quotes.some((q) => ["draft", "submitted"].includes(q.status)) && (
            <Button variant="violet" onClick={() => onTab("quotations")}>Prepare quotation</Button>
          )}
          {me.role === "pb_admin" && data.quotes.some((q) => q.status === "submitted") && (
            <Button variant="violet" onClick={() => onTab("quotations")}><CheckCircle2 className="h-4 w-4" />Review quotation</Button>
          )}
          <Dropdown trigger={() => <Button variant="outline" size="icon" aria-label="More actions"><MoreHorizontal className="h-4 w-4" /></Button>}>
            {(close) => (
              <>
                <MenuItem icon={FileDown} onClick={() => { close(); exportForm(); }}>Download request form (PDF)</MenuItem>
                {can.createRequest(me.role) && <MenuItem icon={Copy} onClick={async () => { close(); const id = await rpc("duplicate_request", { p_request: r.id, p_as_template: false, p_template_name: null }, "Duplicated as a new draft"); if (id) router.push(`/requests/${id}/edit`); }}>Duplicate request</MenuItem>}
                {can.createRequest(me.role) && !r.is_template && <MenuItem icon={Copy} onClick={async () => { close(); const name = prompt("Template name", r.title); if (name) await rpc("duplicate_request", { p_request: r.id, p_as_template: true, p_template_name: name }, "Saved as template"); }}>Save as template</MenuItem>}
                {can.assignProduction(me.role) && !closed && r.status !== "draft" && <MenuItem icon={UserPlus} onClick={() => { close(); setDialog("assign"); }}>Assign production team</MenuItem>}
                {can.holdRequest(me.role) && !closed && r.status !== "draft" && r.status !== "on_hold" && <MenuItem icon={Pause} onClick={() => { close(); setDialog("hold"); }}>Put on hold</MenuItem>}
                {can.holdRequest(me.role) && r.status === "on_hold" && <MenuItem icon={Play} onClick={() => { close(); setDialog("resume"); }}>Resume</MenuItem>}
                {pb && (me.role === "pb_admin" || (owner && preQuote)) && !closed && r.status !== "draft" && <MenuItem icon={XCircle} danger onClick={() => { close(); setDialog("cancel"); }}>Cancel request</MenuItem>}
                {me.role === "pb_admin" && closed && <MenuItem icon={r.is_archived ? ArchiveRestore : Archive} onClick={() => { close(); update({ is_archived: !r.is_archived }, r.is_archived ? "Restored" : "Archived"); }}>{r.is_archived ? "Restore from archive" : "Archive"}</MenuItem>}
                {r.status === "draft" && (owner || me.role === "pb_admin") && <MenuItem icon={Trash2} danger onClick={() => { close(); setDialog("delete"); }}>Delete draft</MenuItem>}
              </>
            )}
          </Dropdown>
        </div>
      </div>

      <ConfirmDialog open={dialog === "cancel"} onClose={() => setDialog(null)} title="Cancel this printing request?" tone="danger" confirmLabel="Cancel request"
        body="Giraffe will be notified. This cannot be undone." reason="required" loading={busy}
        onConfirm={(reason) => rpc("cancel_request", { p_request: r.id, p_reason: reason }, "Request cancelled")} />
      <ConfirmDialog open={dialog === "hold"} onClose={() => setDialog(null)} title="Put request on hold?" reason="optional" loading={busy}
        body="Production and quoting pause until the request is resumed." confirmLabel="Put on hold"
        onConfirm={(reason) => rpc("set_request_hold", { p_request: r.id, p_hold: true, p_reason: reason || null }, "Request on hold")} />
      <ConfirmDialog open={dialog === "resume"} onClose={() => setDialog(null)} title="Resume request?" reason="optional" loading={busy} confirmLabel="Resume"
        onConfirm={(reason) => rpc("set_request_hold", { p_request: r.id, p_hold: false, p_reason: reason || null }, "Request resumed")} />
      <ConfirmDialog open={dialog === "delete"} onClose={() => setDialog(null)} title="Delete this draft?" tone="danger" confirmLabel="Delete" onConfirm={del}
        body="The draft and its item list will be permanently removed." />
      <Dialog open={dialog === "assign"} onClose={() => setDialog(null)} title="Assign production team member" size="sm"
        footer={<><Button variant="ghost" onClick={() => setDialog(null)}>Cancel</Button><Button onClick={() => { update({ assigned_to: assignee || null }, "Assignment saved"); setDialog(null); }}>Save</Button></>}>
        <Select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
          <option value="">Unassigned</option>
          {gfStaff.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
        </Select>
      </Dialog>
    </div>
  );
}
