"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, ClipboardPaste, Copy, FileText, Image as ImageIcon, Layers, Paintbrush, Plus, Save, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { brandingFields, DIM_UNITS, PRIORITY, UNITS } from "@/lib/constants";
import { fmtDate, todayHarare } from "@/lib/format";
import { requestPath, uploadWithProgress } from "@/lib/storage";
import type { Attachment, Priority, PrintingRequest, RequestItem } from "@/lib/types";
import { cn, errorMessage } from "@/lib/utils";
import { can } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Card, Checkbox, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { Dialog } from "@/components/ui/dialog";
import { Dropzone, toPending, type PendingFile } from "@/components/ui/dropzone";
import { useApp } from "@/components/shell/app-context";
import { AttachmentList } from "@/components/common/attachments";

interface ItemDraft {
  key: string; id?: string; name: string; description: string; brand_id: string; category_id: string;
  quantity_required: string; uom: string; width: string; height: string; dim_unit: "mm" | "cm" | "m";
  material: string; print_method: string; colour_spec: string; finishing: string; lamination: string;
  installation: string; special_instructions: string;
  vehicle_registration: string; vehicle_description: string; branding_site: string; scheduled_for: string;
  inventory_item_id: string; track_inventory: boolean;
  artwork: PendingFile[]; references: PendingFile[]; open: boolean;
}

interface Header {
  title: string; brand_id: string; department: string; required_by: string; priority: Priority; campaign: string;
  delivery_location: string; instructions: string; is_template: boolean; template_name: string; recurrence: string;
}

const blankItem = (brand = ""): ItemDraft => ({
  key: crypto.randomUUID(), name: "", description: "", brand_id: brand, category_id: "", quantity_required: "", uom: "units",
  width: "", height: "", dim_unit: "mm", material: "", print_method: "", colour_spec: "", finishing: "", lamination: "",
  installation: "", special_instructions: "", vehicle_registration: "", vehicle_description: "", branding_site: "", scheduled_for: "",
  inventory_item_id: "", track_inventory: true, artwork: [], references: [], open: true,
});

const LS_KEY = "printflow:new-request-draft";

export function RequestForm({ existing, existingItems = [], existingFiles = [] }: {
  existing?: PrintingRequest; existingItems?: RequestItem[]; existingFiles?: Attachment[];
}) {
  const router = useRouter();
  const { me, brands, categories, people } = useApp();
  const createdId = useRef<string | undefined>(undefined);
  // inventory roles choose whether a printed item goes into stock and which stock item it tops up
  const canStock = can.viewInventory(me.role);
  const [stockItems, setStockItems] = useState<{ id: string; name: string; sku: string; on_hand: number; uom: string }[]>([]);
  useEffect(() => {
    if (!canStock) return;
    supabaseBrowser().from("inventory_items").select("id, name, sku, on_hand, uom").eq("is_active", true).order("name")
      .then(({ data }) => setStockItems((data ?? []) as typeof stockItems));
  }, [canStock]);
  const [header, setHeader] = useState<Header>(() => ({
    title: existing?.title ?? "", brand_id: existing?.brand_id ?? "", department: existing?.department ?? "",
    required_by: existing?.required_by ?? "", priority: existing?.priority ?? "medium", campaign: existing?.campaign ?? "",
    delivery_location: existing?.delivery_location ?? "", instructions: existing?.instructions ?? "",
    is_template: existing?.is_template ?? false, template_name: existing?.template_name ?? "", recurrence: existing?.recurrence ?? "",
  }));
  const [items, setItems] = useState<ItemDraft[]>(() => existingItems.length
    ? existingItems.map((i) => ({
        key: i.id, id: i.id, name: i.name, description: i.description ?? "", brand_id: i.brand_id ?? "", category_id: i.category_id ?? "",
        quantity_required: String(i.quantity_required), uom: i.uom, width: i.width?.toString() ?? "", height: i.height?.toString() ?? "",
        dim_unit: i.dim_unit ?? "mm", material: i.material ?? "", print_method: i.print_method ?? "", colour_spec: i.colour_spec ?? "",
        finishing: i.finishing ?? "", lamination: i.lamination ?? "", installation: i.installation ?? "",
        special_instructions: i.special_instructions ?? "", vehicle_registration: i.vehicle_registration ?? "", vehicle_description: i.vehicle_description ?? "",
        branding_site: i.branding_site ?? "", scheduled_for: i.scheduled_for ?? "", inventory_item_id: i.inventory_item_id ?? "",
        track_inventory: i.track_inventory ?? true, artwork: [], references: [], open: false,
      }))
    : [blankItem()]);
  const [requestFiles, setRequestFiles] = useState<PendingFile[]>([]);
  const [files, setFiles] = useState<Attachment[]>(existingFiles);
  const [saving, setSaving] = useState<"draft" | "submit" | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pasteOpen, setPasteOpen] = useState(false);
  const restored = useRef(false);
  const editable = !existing || ["draft", "request_submitted", "awaiting_quotation"].includes(existing.status);
  const isDraft = !existing || existing.status === "draft";

  // automatic draft saving (browser) for new requests
  useEffect(() => {
    if (existing || restored.current) return;
    restored.current = true;
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { header: Header; items: ItemDraft[]; at: string };
      if (saved.header.title || saved.items.some((i) => i.name)) {
        toast("Restore your unsaved request?", {
          description: `Auto-saved ${fmtDate(saved.at)}`, duration: 15000,
          action: { label: "Restore", onClick: () => { setHeader(saved.header); setItems(saved.items.map((i) => ({ ...i, artwork: [], references: [] }))); } },
        });
      }
    } catch {}
  }, [existing]);
  useEffect(() => {
    if (existing) return;
    const t = setTimeout(() => {
      try { localStorage.setItem(LS_KEY, JSON.stringify({ header, items: items.map((i) => ({ ...i, artwork: [], references: [] })), at: new Date().toISOString() })); } catch {}
    }, 800);
    return () => clearTimeout(t);
  }, [header, items, existing]);

  const setH = (p: Partial<Header>) => setHeader((h) => ({ ...h, ...p }));
  const setItem = (key: string, p: Partial<ItemDraft>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...p } : i)));
  const isBranding = (i: Pick<ItemDraft, "category_id">) => categories.find((c) => c.id === i.category_id)?.job_type === "branding";
  const brandingJobs = items.filter(isBranding).length;
  const bf = (i: Pick<ItemDraft, "category_id">) => brandingFields(categories.find((c) => c.id === i.category_id)?.name);
  const totalQty = useMemo(() => items.filter((i) => !isBranding(i)).reduce((a, i) => a + (Number(i.quantity_required) || 0), 0), [items, categories]); // eslint-disable-line react-hooks/exhaustive-deps

  function validate(forSubmit: boolean) {
    const e: Record<string, string> = {};
    if (!header.title.trim()) e.title = "Give the request a title";
    if (forSubmit) {
      if (!header.brand_id) e.brand_id = "Choose a brand";
      if (!header.required_by) e.required_by = "Set the required delivery date";
      else if (header.required_by < todayHarare() && isDraft) e.required_by = "The delivery date is in the past";
    }
    items.forEach((i, idx) => {
      if (!i.name.trim()) e[`item-${i.key}-name`] = "Item name is required";
      if (!isBranding(i) && !(Number(i.quantity_required) > 0)) e[`item-${i.key}-qty`] = "Quantity must be more than 0";
      if (isBranding(i) && bf(i).siteRequired && !i.branding_site.trim()) e[`item-${i.key}-site`] = `Enter the ${bf(i).siteLabel.split(" (")[0]!.toLowerCase()}`;
      if ((e[`item-${i.key}-name`] || e[`item-${i.key}-qty`]) && !i.open) setItem(i.key, { open: true });
      void idx;
    });
    if (items.length === 0) e.items = "Add at least one printing item";
    setErrors(e);
    if (Object.keys(e).length) toast.error("Please fix the highlighted fields");
    return Object.keys(e).length === 0;
  }

  async function uploadFiles(requestId: string, list: PendingFile[], kind: "artwork" | "reference", itemId: string | null, update: (f: PendingFile[]) => void) {
    const sb = supabaseBrowser();
    let current = [...list];
    for (const pf of list) {
      if (pf.done) continue;
      try {
        const path = requestPath(requestId, pf.file.name);
        await uploadWithProgress(path, pf.file, (pct) => { current = current.map((x) => (x.id === pf.id ? { ...x, progress: pct } : x)); update(current); });
        const { error } = await sb.from("attachments").insert({
          request_id: requestId, item_id: itemId, kind, storage_path: path, file_name: pf.file.name,
          mime_type: pf.file.type || null, size_bytes: pf.file.size, uploaded_by: me.id, company_id: me.company_id,
        });
        if (error) throw error;
        current = current.map((x) => (x.id === pf.id ? { ...x, done: true, progress: 100 } : x));
      } catch (err) {
        current = current.map((x) => (x.id === pf.id ? { ...x, error: errorMessage(err) } : x));
        update(current);
        throw err;
      }
      update(current);
    }
  }

  async function save(mode: "draft" | "submit") {
    if (!validate(mode === "submit")) return;
    setSaving(mode);
    const sb = supabaseBrowser();
    try {
      const payload = {
        title: header.title.trim(), brand_id: header.brand_id || null, department: header.department || null,
        required_by: header.required_by || null, priority: header.priority, campaign: header.campaign || null,
        delivery_location: header.delivery_location || null, instructions: header.instructions || null,
        is_template: header.is_template, template_name: header.is_template ? header.template_name || header.title : null,
        recurrence: header.recurrence || null,
      };
      let requestId = existing?.id ?? createdId.current;
      if (requestId) {
        const { error } = await sb.from("printing_requests").update(payload).eq("id", requestId);
        if (error) throw error;
      } else {
        const { data, error } = await sb.from("printing_requests").insert({ ...payload, requested_by: me.id }).select("id").single();
        if (error) throw error;
        requestId = data.id as string;
        createdId.current = requestId;
      }

      // items: update existing, insert new, delete removed
      const keepIds = items.filter((i) => i.id).map((i) => i.id!);
      const removed = existingItems.filter((i) => !keepIds.includes(i.id));
      for (const r of removed) {
        const { error } = await sb.from("request_items").delete().eq("id", r.id);
        if (error) throw error;
      }
      for (const [idx, i] of items.entries()) {
        const row = {
          request_id: requestId, line_no: idx + 1 + (existingItems.length ? 1000 : 0), name: i.name.trim(), description: i.description || null,
          brand_id: i.brand_id || null, category_id: i.category_id || null,
          quantity_required: isBranding(i) ? 1 : Number(i.quantity_required), uom: isBranding(i) ? "job" : i.uom,
          width: i.width ? Number(i.width) : null, height: i.height ? Number(i.height) : null, dim_unit: i.dim_unit,
          material: i.material || null, print_method: i.print_method || null, colour_spec: i.colour_spec || null, finishing: i.finishing || null,
          lamination: i.lamination || null, installation: i.installation || null, special_instructions: i.special_instructions || null,
          proof_required: false,
          vehicle_registration: i.vehicle_registration || null, vehicle_description: i.vehicle_description || null,
          branding_site: i.branding_site || null, scheduled_for: i.scheduled_for || null,
          ...(canStock ? { inventory_item_id: i.inventory_item_id || null, track_inventory: i.track_inventory } : {}),
        };
        let itemId = i.id;
        if (itemId) {
          const { error } = await sb.from("request_items").update(row).eq("id", itemId);
          if (error) throw error;
        } else {
          const { data, error } = await sb.from("request_items").insert(row).select("id").single();
          if (error) throw error;
          itemId = data.id as string;
          setItem(i.key, { id: itemId });
        }
        await uploadFiles(requestId, i.artwork, "artwork", itemId, (f) => setItem(i.key, { artwork: f }));
        await uploadFiles(requestId, i.references, "reference", itemId, (f) => setItem(i.key, { references: f }));
      }
      // renumber lines 1..n (temporary offset above avoids unique (request_id,line_no) collisions)
      if (existingItems.length) {
        const { data: fresh } = await sb.from("request_items").select("id").eq("request_id", requestId).order("line_no");
        for (const [idx, f] of (fresh ?? []).entries()) await sb.from("request_items").update({ line_no: idx + 1 }).eq("id", f.id);
      }
      await uploadFiles(requestId, requestFiles, "reference", null, setRequestFiles);

      if (mode === "submit" && isDraft && !header.is_template) {
        const { error } = await sb.rpc("submit_request", { p_request: requestId });
        if (error) throw error;
        toast.success("Request submitted — Giraffe has been notified");
      } else toast.success(header.is_template ? "Template saved" : existing && !isDraft ? "Changes saved" : "Draft saved");

      if (!existing) localStorage.removeItem(LS_KEY);
      router.push(header.is_template ? "/requests/new?tab=templates" : `/requests/${requestId}`);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(null);
    }
  }

  function applyPaste(text: string) {
    const rows = text.split(/\r?\n/).map((l) => l.split("\t")).filter((c) => c[0]?.trim());
    const findCat = (n?: string) => categories.find((c) => c.name.toLowerCase() === n?.trim().toLowerCase())?.id ?? "";
    const parsed = rows.map((c) => ({
      ...blankItem(header.brand_id), open: false, name: c[0]!.trim(), quantity_required: (c[1] ?? "").replace(/[^\d.]/g, ""),
      uom: c[2]?.trim() || "units", width: c[3]?.trim() ?? "", height: c[4]?.trim() ?? "", category_id: findCat(c[5]), material: c[6]?.trim() ?? "",
    }));
    if (!parsed.length) return toast.error("Nothing to import");
    setItems((list) => [...list.filter((i) => i.name.trim() || i.quantity_required), ...parsed]);
    setPasteOpen(false);
    toast.success(`${parsed.length} items added`);
  }

  if (!editable) {
    return <Card className="p-8 text-center text-sm text-muted-foreground">This request is locked because quoting has started. Use comments on the request to ask for changes.</Card>;
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
      <div className="space-y-6">
        <Card className="p-6">
          <SectionTitle n={1} title="Request information" subtitle={existing ? existing.request_number : "A request ID (PR-YYYY-NNNN) is generated automatically when you save."} />
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <Field label="Request title" required error={errors.title} className="md:col-span-2">
              <Input value={header.title} onChange={(e) => setH({ title: e.target.value })} placeholder="e.g. Fizzi summer activation POS" />
            </Field>
            <Field label="Brand" required error={errors.brand_id}>
              <Select value={header.brand_id} onChange={(e) => {
                const v = e.target.value;
                setH({ brand_id: v });
                setItems((l) => l.map((i) => (i.brand_id ? i : { ...i, brand_id: v })));
              }}>
                <option value="">Choose brand…</option>
                {brands.filter((b) => b.is_active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="Department"><Input value={header.department} onChange={(e) => setH({ department: e.target.value })} placeholder="Marketing, Sales, Trade…" /></Field>
            <Field label="Requested by"><Input value={existing ? people[existing.requested_by]?.full_name ?? "" : me.full_name} disabled /></Field>
            <Field label="Date requested"><Input value={fmtDate(existing?.requested_at ?? todayHarare())} disabled /></Field>
            <Field label="Required delivery date" required error={errors.required_by}>
              <Input type="date" value={header.required_by} min={isDraft ? todayHarare() : undefined} onChange={(e) => setH({ required_by: e.target.value })} />
            </Field>
            <Field label="Priority level">
              <div className="grid grid-cols-4 gap-1.5">
                {(Object.keys(PRIORITY) as Priority[]).map((p) => (
                  <button type="button" key={p} onClick={() => setH({ priority: p })} title={PRIORITY[p].hint}
                    className={cn("flex h-10 items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition",
                      header.priority === p ? cn(PRIORITY[p].chip, "ring-2") : "bg-surface text-muted-foreground hover:bg-muted")}>
                    <span className={cn("h-2 w-2 rounded-full", PRIORITY[p].dot)} />{PRIORITY[p].label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Campaign / project name"><Input value={header.campaign} onChange={(e) => setH({ campaign: e.target.value })} /></Field>
            <Field label="Delivery location"><Input value={header.delivery_location} onChange={(e) => setH({ delivery_location: e.target.value })} placeholder="Depot, outlet or address" /></Field>
            <Field label="Additional instructions" className="md:col-span-2"><Textarea value={header.instructions} onChange={(e) => setH({ instructions: e.target.value })} /></Field>
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <SectionTitle n={2} title="Printing items & specifications" subtitle="Pick a category first — Vehicle Branding, Billboards and Signage use a simpler job form with no quantities." />
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setPasteOpen(true)}><ClipboardPaste className="h-3.5 w-3.5" />Bulk paste</Button>
              <Button variant="secondary" size="sm" onClick={() => setItems((l) => [...l.map((i) => ({ ...i, open: false })), blankItem(header.brand_id)])}><Plus className="h-3.5 w-3.5" />Add item</Button>
            </div>
          </div>
          {errors.items && <p className="mt-2 text-xs text-urgent">{errors.items}</p>}
          <div className="mt-5 space-y-3">
            <AnimatePresence initial={false}>
              {items.map((it, idx) => (
                <motion.div key={it.key} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }}
                  className={cn("overflow-hidden rounded-xl border", it.open ? "bg-surface" : "bg-muted/30")}>
                  <div className="flex items-center gap-3 px-4 py-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-electric/10 text-xs font-semibold text-electric">{idx + 1}</span>
                    <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setItem(it.key, { open: !it.open })}>
                      <p className="truncate text-sm font-medium">{it.name || <span className="text-muted-foreground">Untitled item</span>}</p>
                      <p className="text-xs text-muted-foreground">
                        {isBranding(it) ? <span className="font-medium text-violet">{bf(it).kind} job{it.vehicle_registration ? ` · ${it.vehicle_registration}` : ""}{it.branding_site ? ` · ${it.branding_site}` : ""}</span> : it.quantity_required ? `${it.quantity_required} ${it.uom}` : "No quantity"}
                        {it.width && it.height ? ` · ${it.width}×${it.height} ${it.dim_unit}` : ""}
                        {it.category_id ? ` · ${categories.find((c) => c.id === it.category_id)?.name}` : ""}
                        {it.artwork.length ? ` · ${it.artwork.length} artwork file(s)` : ""}
                      </p>
                    </button>
                    <button type="button" title="Duplicate item" onClick={() => setItems((l) => { const c = { ...it, key: crypto.randomUUID(), id: undefined, artwork: [], references: [], open: true }; const n = [...l]; n.splice(idx + 1, 0, c); return n; })} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"><Copy className="h-4 w-4" /></button>
                    {items.length > 1 && <button type="button" title="Remove item" onClick={() => setItems((l) => l.filter((x) => x.key !== it.key))} className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-50 hover:text-urgent"><Trash2 className="h-4 w-4" /></button>}
                    <ChevronDown className={cn("h-4 w-4 text-muted-foreground transition", it.open && "rotate-180")} />
                  </div>
                  {it.open && (
                    <div className="grid gap-4 border-t px-4 py-4 md:grid-cols-6">
                      <Field label="Category / type of job" className="md:col-span-3" hint={isBranding(it) ? undefined : "Vehicle Branding, Billboards and Signage switch to a simpler form with no quantities."}>
                        <Select value={it.category_id} onChange={(e) => setItem(it.key, { category_id: e.target.value })}>
                          <option value="">Choose…</option>
                          <optgroup label="Printing (quantities)">
                            {categories.filter((c) => c.is_active && c.job_type !== "branding").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </optgroup>
                          <optgroup label="Branding jobs (no quantities)">
                            {categories.filter((c) => c.is_active && c.job_type === "branding").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                          </optgroup>
                        </Select>
                      </Field>
                      <Field label={isBranding(it) ? "Job name" : "Item name"} required error={errors[`item-${it.key}-name`]} className="md:col-span-3">
                        <Input value={it.name} onChange={(e) => setItem(it.key, { name: e.target.value })} placeholder={isBranding(it) ? bf(it).jobPlaceholder : "A2 posters"} />
                      </Field>
                      {isBranding(it) ? (
                        <>
                          <div className="flex items-start gap-3 rounded-xl bg-violet/10 px-4 py-3 text-sm md:col-span-6">
                            <Paintbrush className="mt-0.5 h-4 w-4 shrink-0 text-violet" />
                            <p><b>{bf(it).kind} job</b> — no quantities or print sizes needed. Giraffe quotes one price for the job, moves it to <b>Ready for Branding</b>, brands it, and you sign it off when it&apos;s done.</p>
                          </div>
                          <Field label={bf(it).siteLabel} required={bf(it).siteRequired} error={errors[`item-${it.key}-site`]} className={bf(it).siteRequired ? "md:col-span-6" : "hidden"}>
                            <Textarea className="min-h-[64px]" value={it.branding_site} onChange={(e) => setItem(it.key, { branding_site: e.target.value })} placeholder={bf(it).sitePlaceholder} />
                          </Field>
                          <Field label={bf(it).refLabel} className="md:col-span-2"><Input value={it.vehicle_registration} onChange={(e) => setItem(it.key, { vehicle_registration: e.target.value })} placeholder={bf(it).refPlaceholder} /></Field>
                          <Field label={bf(it).descLabel} className="md:col-span-2"><Input value={it.vehicle_description} onChange={(e) => setItem(it.key, { vehicle_description: e.target.value })} placeholder={bf(it).descPlaceholder} /></Field>
                          <Field label="Brand" className="md:col-span-2">
                            <Select value={it.brand_id} onChange={(e) => setItem(it.key, { brand_id: e.target.value })}>
                              <option value="">Same as request</option>
                              {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                            </Select>
                          </Field>
                          {!bf(it).siteRequired && <Field label={bf(it).siteLabel} className="md:col-span-3"><Input value={it.branding_site} onChange={(e) => setItem(it.key, { branding_site: e.target.value })} placeholder={bf(it).sitePlaceholder} /></Field>}
                          <Field label={bf(it).dateLabel} className={bf(it).siteRequired ? "md:col-span-6" : "md:col-span-3"}><Input type="date" value={it.scheduled_for} min={todayHarare()} onChange={(e) => setItem(it.key, { scheduled_for: e.target.value })} /></Field>
                          <Field label="Branding requirements" className="md:col-span-6"><Textarea className="min-h-[70px]" value={it.special_instructions} onChange={(e) => setItem(it.key, { special_instructions: e.target.value })} placeholder={bf(it).requirementsPlaceholder} /></Field>
                        </>
                      ) : (
                        <>
                      <Field label="Item description" className="md:col-span-6"><Textarea className="min-h-[60px]" value={it.description} onChange={(e) => setItem(it.key, { description: e.target.value })} /></Field>
                      <Field label="Brand" className="md:col-span-2">
                        <Select value={it.brand_id} onChange={(e) => setItem(it.key, { brand_id: e.target.value })}>
                          <option value="">Same as request</option>
                          {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                        </Select>
                      </Field>
                      <Field label="Quantity required" required error={errors[`item-${it.key}-qty`]} className="md:col-span-2"><Input type="number" min="0" step="any" value={it.quantity_required} onChange={(e) => setItem(it.key, { quantity_required: e.target.value })} /></Field>
                      <Field label="Unit of measurement" className="md:col-span-2">
                        <Select value={it.uom} onChange={(e) => setItem(it.key, { uom: e.target.value })}>{UNITS.map((u) => <option key={u}>{u}</option>)}</Select>
                      </Field>
                      <Field label="Width" className="md:col-span-2"><Input type="number" min="0" step="any" value={it.width} onChange={(e) => setItem(it.key, { width: e.target.value })} /></Field>
                      <Field label="Height" className="md:col-span-2"><Input type="number" min="0" step="any" value={it.height} onChange={(e) => setItem(it.key, { height: e.target.value })} /></Field>
                      <Field label="Measurement unit" className="md:col-span-2">
                        <Select value={it.dim_unit} onChange={(e) => setItem(it.key, { dim_unit: e.target.value as ItemDraft["dim_unit"] })}>{DIM_UNITS.map((u) => <option key={u} value={u}>{u === "m" ? "metres" : u}</option>)}</Select>
                      </Field>
                      <Field label="Printing material" className="md:col-span-2"><Input value={it.material} onChange={(e) => setItem(it.key, { material: e.target.value })} placeholder="170gsm gloss" /></Field>
                      <Field label="Printing method" className="md:col-span-2"><Input value={it.print_method} onChange={(e) => setItem(it.key, { print_method: e.target.value })} placeholder="Digital, litho, screen…" /></Field>
                      <Field label="Colour specifications" className="md:col-span-2"><Input value={it.colour_spec} onChange={(e) => setItem(it.key, { colour_spec: e.target.value })} placeholder="CMYK, Pantone 286C" /></Field>
                      <Field label="Finishing requirements" className="md:col-span-2"><Input value={it.finishing} onChange={(e) => setItem(it.key, { finishing: e.target.value })} placeholder="Trim, eyelets, die-cut" /></Field>
                      <Field label="Lamination" className="md:col-span-2"><Input value={it.lamination} onChange={(e) => setItem(it.key, { lamination: e.target.value })} placeholder="Matt / gloss / none" /></Field>
                      <Field label="Installation requirements" className="md:col-span-2"><Input value={it.installation} onChange={(e) => setItem(it.key, { installation: e.target.value })} /></Field>
                      <Field label="Special instructions" className="md:col-span-6"><Textarea className="min-h-[60px]" value={it.special_instructions} onChange={(e) => setItem(it.key, { special_instructions: e.target.value })} /></Field>
                      {canStock && (
                        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed px-3 py-2.5 md:col-span-6">
                          <Checkbox label="Add to inventory when delivered" checked={it.track_inventory} onChange={(e) => setItem(it.key, { track_inventory: e.target.checked })} />
                          {it.track_inventory && (
                            <Select className="h-9 max-w-xs flex-1" value={it.inventory_item_id} onChange={(e) => setItem(it.key, { inventory_item_id: e.target.value })}>
                              <option value="">Stock item: match automatically by name</option>
                              {stockItems.map((s) => <option key={s.id} value={s.id}>Top up {s.name} ({s.sku} · {s.on_hand} {s.uom})</option>)}
                            </Select>
                          )}
                        </div>
                      )}
                        </>
                      )}
                      <div className="md:col-span-3">
                        <span className="label flex items-center gap-1"><FileText className="h-3.5 w-3.5" />{isBranding(it) ? "Branding artwork / design" : "Artwork attachment (print-ready)"}</span>
                        <Dropzone compact files={it.artwork} onAdd={(f) => setItem(it.key, { artwork: [...it.artwork, ...toPending(f)] })} onRemove={(id) => setItem(it.key, { artwork: it.artwork.filter((x) => x.id !== id) })} />
                        <AttachmentList files={files.filter((f) => f.item_id === it.id && f.kind === "artwork")} onDeleted={(id) => setFiles((l) => l.filter((x) => x.id !== id))} />
                      </div>
                      <div className="md:col-span-3">
                        <span className="label flex items-center gap-1"><ImageIcon className="h-3.5 w-3.5" />{isBranding(it) ? bf(it).photosLabel : "Reference images"}</span>
                        <Dropzone compact files={it.references} onAdd={(f) => setItem(it.key, { references: [...it.references, ...toPending(f)] })} onRemove={(id) => setItem(it.key, { references: it.references.filter((x) => x.id !== id) })} />
                        <AttachmentList files={files.filter((f) => f.item_id === it.id && f.kind === "reference")} onDeleted={(id) => setFiles((l) => l.filter((x) => x.id !== id))} />
                      </div>
                    </div>
                  )}
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
          <button type="button" onClick={() => setItems((l) => [...l.map((i) => ({ ...i, open: false })), blankItem(header.brand_id)])}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed py-3 text-sm font-medium text-muted-foreground transition hover:border-electric/50 hover:text-electric">
            <Plus className="h-4 w-4" />Add another item
          </button>
        </Card>

        <Card className="p-6">
          <SectionTitle n={3} title="General files" subtitle="Briefs, brand guidelines or other references for the whole request." />
          <div className="mt-4"><Dropzone files={requestFiles} onAdd={(f) => setRequestFiles((l) => [...l, ...toPending(f)])} onRemove={(id) => setRequestFiles((l) => l.filter((x) => x.id !== id))} /></div>
          <AttachmentList files={files.filter((f) => !f.item_id)} onDeleted={(id) => setFiles((l) => l.filter((x) => x.id !== id))} />
        </Card>
      </div>

      <div className="space-y-4 xl:sticky xl:top-24 xl:self-start">
        <Card className="p-5">
          <p className="text-sm font-semibold">Summary</p>
          <dl className="mt-3 space-y-2 text-sm">
            <Row k="Items" v={String(items.length)} />
            <Row k="Print quantity" v={totalQty.toLocaleString()} />
            {brandingJobs > 0 && <Row k="Branding jobs" v={String(brandingJobs)} />}
            <Row k="Brand" v={brands.find((b) => b.id === header.brand_id)?.name ?? "—"} />
            <Row k="Deadline" v={fmtDate(header.required_by || null)} />
            <Row k="Priority" v={PRIORITY[header.priority].label} />
          </dl>
          <div className="mt-5 space-y-2">
            {isDraft && !header.is_template && <Button className="w-full" loading={saving === "submit"} disabled={!!saving} onClick={() => save("submit")}><Send className="h-4 w-4" />Submit request</Button>}
            <Button variant={isDraft && !header.is_template ? "outline" : "primary"} className="w-full" loading={saving === "draft"} disabled={!!saving} onClick={() => save("draft")}>
              <Save className="h-4 w-4" />{header.is_template ? "Save template" : isDraft ? "Save draft" : "Save changes"}
            </Button>
            <Button variant="ghost" className="w-full" disabled={!!saving} onClick={() => { if (confirm("Discard your changes?")) { if (!existing) localStorage.removeItem(LS_KEY); router.back(); } }}>
              <X className="h-4 w-4" />Cancel
            </Button>
          </div>
        </Card>
        {isDraft && (
          <Card className="p-5">
            <p className="flex items-center gap-2 text-sm font-semibold"><Layers className="h-4 w-4 text-violet" />Recurring template</p>
            <p className="mt-1 text-xs text-muted-foreground">Save this as a reusable template for repeat print runs.</p>
            <Checkbox className="mt-3" label="Save as template" checked={header.is_template} onChange={(e) => setH({ is_template: e.target.checked })} />
            {header.is_template && (
              <div className="mt-3 space-y-3">
                <Field label="Template name"><Input value={header.template_name} onChange={(e) => setH({ template_name: e.target.value })} placeholder={header.title} /></Field>
                <Field label="Recurs">
                  <Select value={header.recurrence} onChange={(e) => setH({ recurrence: e.target.value })}>
                    <option value="">Ad hoc</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option>
                  </Select>
                </Field>
              </div>
            )}
          </Card>
        )}
      </div>

      <PasteDialog open={pasteOpen} onClose={() => setPasteOpen(false)} onApply={applyPaste} />
    </div>
  );
}

function SectionTitle({ n, title, subtitle }: { n: number; title: string; subtitle?: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy text-xs font-semibold text-white dark:bg-electric">{n}</span>
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="flex justify-between gap-2"><dt className="text-muted-foreground">{k}</dt><dd className="truncate font-medium">{v}</dd></div>;
}

function PasteDialog({ open, onClose, onApply }: { open: boolean; onClose: () => void; onApply: (t: string) => void }) {
  const [text, setText] = useState("");
  return (
    <Dialog open={open} onClose={onClose} title="Bulk add items" size="lg"
      description="Copy rows from Excel and paste them here. Columns: Item name · Quantity · Unit · Width · Height · Category · Material"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={() => onApply(text)}>Add items</Button></>}>
      <Textarea className="min-h-[220px] font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)}
        placeholder={"A2 Posters\t500\tunits\t420\t594\tPosters\t170gsm gloss\nShelf strips\t1200\tunits\t1000\t40\tShelf Strips\tPVC"} />
    </Dialog>
  );
}
