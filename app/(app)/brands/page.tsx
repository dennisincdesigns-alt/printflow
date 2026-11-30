"use client";
import { useState } from "react";
import Link from "next/link";
import { ImagePlus, Pencil, Plus, Tags } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { fmtMoney, fmtNum } from "@/lib/format";
import { folderPath, uploadWithProgress } from "@/lib/storage";
import type { Brand } from "@/lib/types";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Card, Checkbox, EmptyState, Field, Input, PageHeader, Skeleton } from "@/components/ui/primitives";
import { useApp } from "@/components/shell/app-context";

type BrandStat = Brand & { total_requests: number; active_jobs: number; completed_jobs: number; expenditure: Record<string, number> };

export default function BrandsPage() {
  const { me, logoUrls, reloadRefs } = useApp();
  const [editing, setEditing] = useState<Partial<Brand> | null>(null);
  const { data, loading, reload } = useQuery(async () => {
    const { data, error } = await supabaseBrowser().from("v_brand_stats").select("*").order("sort_order").order("name");
    if (error) throw error;
    return (data ?? []) as BrandStat[];
  }, []);
  const finance = can.viewFinance(me.role);
  return (
    <div>
      <PageHeader title="Brands" subtitle="Probottlers brands, their printing activity and expenditure"
        actions={can.manageBrands(me.role) && <Button onClick={() => setEditing({ name: "", color: "#2563EB", is_active: true, sort_order: 100 })}><Plus className="h-4 w-4" />Add brand</Button>} />
      {loading ? <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-48" />)}</div> : !data?.length ? <Card><EmptyState icon={Tags} title="No brands" /></Card> : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((b) => (
            <Card key={b.id} className={`relative overflow-hidden p-5 ${b.is_active ? "" : "opacity-60"}`}>
              <div className="absolute inset-x-0 top-0 h-1" style={{ background: b.color }} />
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  {logoUrls[b.id] ? <img src={logoUrls[b.id]} alt="" className="h-12 w-12 rounded-xl border object-contain p-1" />
                    : <span className="flex h-12 w-12 items-center justify-center rounded-xl text-sm font-bold text-white" style={{ background: b.color }}>{b.name.slice(0, 2).toUpperCase()}</span>}
                  <div><p className="font-semibold">{b.name}</p><p className="text-xs text-muted-foreground">{b.is_active ? "Active" : "Inactive"} · <span className="font-mono">{b.color}</span></p></div>
                </div>
                {can.manageBrands(me.role) && <button onClick={() => setEditing(b)} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Edit brand"><Pencil className="h-4 w-4" /></button>}
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2 text-center">
                <Link href={`/requests?brand=${b.id}`} className="rounded-xl bg-muted/60 p-2.5 hover:bg-muted"><p className="text-lg font-semibold tabular-nums">{fmtNum(b.total_requests)}</p><p className="text-[10px] text-muted-foreground">Requests</p></Link>
                <Link href={`/requests?brand=${b.id}&filter=active`} className="rounded-xl bg-muted/60 p-2.5 hover:bg-muted"><p className="text-lg font-semibold tabular-nums text-electric">{fmtNum(b.active_jobs)}</p><p className="text-[10px] text-muted-foreground">Active jobs</p></Link>
                <Link href={`/requests?brand=${b.id}&filter=completed`} className="rounded-xl bg-muted/60 p-2.5 hover:bg-muted"><p className="text-lg font-semibold tabular-nums text-success">{fmtNum(b.completed_jobs)}</p><p className="text-[10px] text-muted-foreground">Completed</p></Link>
              </div>
              {finance && (
                <div className="mt-4 rounded-xl border px-3 py-2.5">
                  <p className="text-[11px] text-muted-foreground">Total printing expenditure (approved)</p>
                  <p className="font-semibold tabular-nums">{Object.keys(b.expenditure ?? {}).length ? Object.entries(b.expenditure).map(([c, v]) => fmtMoney(v, c)).join(" · ") : fmtMoney(0)}</p>
                  <Link href={`/cost-sheet`} className="text-[11px] text-electric hover:underline">Open cost sheet →</Link>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
      {editing && <BrandDialog brand={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); reloadRefs(); }} />}
    </div>
  );
}

function BrandDialog({ brand, onClose, onSaved }: { brand: Partial<Brand>; onClose: () => void; onSaved: () => void }) {
  const [b, setB] = useState(brand);
  const [logo, setLogo] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!b.name?.trim()) return toast.error("Enter a brand name");
    setBusy(true);
    try {
      let logo_path = b.logo_path ?? null;
      if (logo) logo_path = await uploadWithProgress(folderPath("brands", logo.name), logo);
      const row = { name: b.name.trim(), color: b.color ?? "#2563EB", is_active: b.is_active ?? true, sort_order: Number(b.sort_order ?? 100), logo_path };
      const sb = supabaseBrowser();
      const { error } = b.id ? await sb.from("brands").update(row).eq("id", b.id) : await sb.from("brands").insert(row);
      if (error) throw error;
      toast.success("Brand saved");
      onSaved();
    } catch (e) { toast.error(errorMessage(e)); }
    setBusy(false);
  };
  return (
    <Dialog open onClose={onClose} title={b.id ? "Edit brand" : "Add brand"} size="sm" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Save</Button></>}>
      <div className="space-y-4">
        <Field label="Brand name" required><Input value={b.name ?? ""} onChange={(e) => setB({ ...b, name: e.target.value })} /></Field>
        <Field label="Brand colour"><div className="flex gap-2"><input type="color" value={b.color ?? "#2563EB"} onChange={(e) => setB({ ...b, color: e.target.value })} className="h-10 w-14 cursor-pointer rounded-lg border" /><Input value={b.color ?? ""} onChange={(e) => setB({ ...b, color: e.target.value })} /></div></Field>
        <Field label="Display order"><Input type="number" value={b.sort_order ?? 100} onChange={(e) => setB({ ...b, sort_order: Number(e.target.value) })} /></Field>
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed p-3 text-sm text-muted-foreground hover:bg-muted">
          <ImagePlus className="h-5 w-5" />{logo ? logo.name : b.logo_path ? "Replace brand logo" : "Upload brand logo (PNG/SVG)"}
          <input type="file" accept="image/*" className="hidden" onChange={(e) => setLogo(e.target.files?.[0] ?? null)} />
        </label>
        <Checkbox label="Active (available on new requests)" checked={b.is_active ?? true} onChange={(e) => setB({ ...b, is_active: e.target.checked })} />
      </div>
    </Dialog>
  );
}
