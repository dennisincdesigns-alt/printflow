"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { Activity, ImagePlus, Plus, Save } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { ROLE_LABEL } from "@/lib/constants";
import { fmtDate, todayHarare } from "@/lib/format";
import { avatarPath, folderPath, uploadWithProgress } from "@/lib/storage";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar, Card, CardHeader, Checkbox, Field, Input, PageHeader, Select } from "@/components/ui/primitives";
import { Tabs } from "@/components/ui/tabs";
import { CompanyMark } from "@/components/shell/logos";
import { useApp } from "@/components/shell/app-context";

export default function SettingsPage() {
  const { me } = useApp();
  const admin = can.manageSettings(me.role);
  const [tab, setTab] = useState<"profile" | "workspace" | "finance">("profile");
  return (
    <div>
      <PageHeader title="Settings" actions={can.viewAudit(me.role) && <Link href="/activity"><Button variant="outline" size="sm"><Activity className="h-3.5 w-3.5" />Audit trail</Button></Link>} />
      <Tabs className="mb-6" value={tab} onChange={setTab} tabs={[
        { value: "profile", label: "Profile & preferences" },
        { value: "workspace", label: "Workspace & categories", hidden: !admin },
        { value: "finance", label: "Currencies, tax & exchange rates", hidden: !admin && !can.viewFinance(me.role) },
      ]} />
      {tab === "profile" && <ProfileSettings />}
      {tab === "workspace" && admin && <WorkspaceSettings />}
      {tab === "finance" && <FinanceSettings />}
    </div>
  );
}

function ProfileSettings() {
  const { me, company, avatarUrls, reloadRefs } = useApp();
  const { theme, setTheme } = useTheme();
  const [p, setP] = useState({ full_name: me.full_name, job_title: me.job_title ?? "", phone: me.phone ?? "" });
  const [prefs, setPrefs] = useState({ email_notifications: true, default_view: "list" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    supabaseBrowser().from("user_preferences").select("*").eq("user_id", me.id).maybeSingle().then(({ data }) => data && setPrefs({ email_notifications: data.email_notifications, default_view: data.default_view }));
  }, [me.id]);
  const save = async () => {
    setBusy(true);
    const sb = supabaseBrowser();
    const [a, b] = await Promise.all([
      sb.from("profiles").update({ full_name: p.full_name.trim(), job_title: p.job_title || null, phone: p.phone || null }).eq("id", me.id),
      sb.from("user_preferences").upsert({ user_id: me.id, ...prefs, theme: (theme ?? "system") as string }),
    ]);
    setBusy(false);
    if (a.error || b.error) return toast.error(errorMessage(a.error ?? b.error));
    toast.success("Saved"); reloadRefs();
  };
  const avatar = async (file: File) => {
    try {
      const path = await uploadWithProgress(avatarPath(me.id, file.name), file);
      const { error } = await supabaseBrowser().from("profiles").update({ avatar_path: path }).eq("id", me.id);
      if (error) throw error;
      toast.success("Profile picture updated"); reloadRefs();
    } catch (e) { toast.error(errorMessage(e)); }
  };
  const resetPassword = async () => {
    const origin = process.env.NEXT_PUBLIC_SITE_URL || window.location.origin;
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(me.email, { redirectTo: `${origin}/auth/callback?next=/update-password` });
    if (error) toast.error(error.message); else toast.success("Password reset link sent to your email");
  };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader title="Your profile" subtitle={`${ROLE_LABEL[me.role!]} · ${me.email}`} />
        <div className="space-y-4 p-5">
          <div className="flex items-center gap-4">
            <Avatar name={me.full_name} url={avatarUrls[me.id]} size={64} company={company} />
            <label className="cursor-pointer text-sm font-medium text-electric hover:underline">Change picture<input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && avatar(e.target.files[0])} /></label>
          </div>
          <Field label="Full name"><Input value={p.full_name} onChange={(e) => setP({ ...p, full_name: e.target.value })} /></Field>
          <Field label="Job title"><Input value={p.job_title} onChange={(e) => setP({ ...p, job_title: e.target.value })} /></Field>
          <Field label="Phone"><Input value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} /></Field>
          <Button variant="outline" size="sm" onClick={resetPassword}>Send password reset link</Button>
        </div>
      </Card>
      <Card>
        <CardHeader title="Preferences" />
        <div className="space-y-4 p-5">
          <Field label="Theme"><Select value={theme ?? "system"} onChange={(e) => setTheme(e.target.value)}><option value="system">Match system</option><option value="light">Light</option><option value="dark">Dark</option></Select></Field>
          <Field label="Default requests view"><Select value={prefs.default_view} onChange={(e) => setPrefs({ ...prefs, default_view: e.target.value })}><option value="list">List</option><option value="kanban">Kanban</option><option value="calendar">Calendar</option></Select></Field>
          <Checkbox label="Email me a digest of unread notifications (daily)" checked={prefs.email_notifications} onChange={(e) => setPrefs({ ...prefs, email_notifications: e.target.checked })} />
          <Button loading={busy} onClick={save}><Save className="h-4 w-4" />Save</Button>
        </div>
      </Card>
    </div>
  );
}

function WorkspaceSettings() {
  const { me, company, companies, categories, logoUrls, reloadRefs } = useApp();
  const [name, setName] = useState("");
  const own = companies.find((c) => c.kind === company);
  const addCategory = async () => {
    if (!name.trim()) return;
    const { error } = await supabaseBrowser().from("print_categories").insert({ name: name.trim() });
    if (error) return toast.error(errorMessage(error));
    setName(""); toast.success("Category added"); reloadRefs();
  };
  const toggle = async (id: string, is_active: boolean) => {
    const { error } = await supabaseBrowser().from("print_categories").update({ is_active }).eq("id", id);
    if (error) toast.error(errorMessage(error)); else reloadRefs();
  };
  const setType = async (id: string, job_type: string) => {
    const { error } = await supabaseBrowser().from("print_categories").update({ job_type }).eq("id", id);
    if (error) toast.error(errorMessage(error)); else { toast.success("Category type updated"); reloadRefs(); }
  };
  const logo = async (file: File) => {
    try {
      const path = await uploadWithProgress(folderPath("brands", file.name), file);
      const { error } = await supabaseBrowser().from("companies").update({ logo_path: path }).eq("id", own!.id);
      if (error) throw error;
      toast.success("Logo updated"); reloadRefs();
    } catch (e) { toast.error(errorMessage(e)); }
  };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader title="Company logo" subtitle="Shown in the workspace header next to PrintFlow" />
        <div className="flex items-center gap-4 p-5">
          <div className="flex h-16 min-w-[140px] items-center justify-center rounded-xl border bg-white px-3"><CompanyMark kind={company} logoUrl={logoUrls[company]} className="h-10 max-w-[160px]" /></div>
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-electric"><ImagePlus className="h-4 w-4" />Upload {company === "probottlers" ? "Probottlers" : "Giraffe"} logo
            <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && logo(e.target.files[0])} />
          </label>
        </div>
        <p className="px-5 pb-5 text-xs text-muted-foreground">Each company's administrator uploads its own logo.</p>
      </Card>
      <Card>
        <CardHeader title="Printing categories" subtitle={`${categories.filter((c) => c.is_active).length} active`} />
        <div className="p-5">
          <div className="mb-4 flex gap-2"><Input placeholder="New category name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCategory()} /><Button onClick={addCategory}><Plus className="h-4 w-4" />Add</Button></div>
          <p className="mb-2 text-xs text-muted-foreground"><b>Branding</b> categories (e.g. Vehicle Branding) use the simple branding form: no quantities, Ready for Branding → Branding in Progress → sign-off. Changing a type only affects new items.</p>
          <div className="max-h-[460px] space-y-1.5 overflow-y-auto scrollbar-thin">
            {categories.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5">
                <Checkbox label={c.name} checked={c.is_active} onChange={(e) => toggle(c.id, e.target.checked)} />
                <Select className="h-8 w-36 text-xs" value={c.job_type} disabled={!can.manageCategories(me.role)} onChange={(e) => setType(c.id, e.target.value)}>
                  <option value="print">Printing</option><option value="branding">Branding job</option>
                </Select>
              </div>
            ))}
          </div>
          {!can.manageCategories(me.role) && <p className="mt-2 text-xs text-muted-foreground">Read-only.</p>}
        </div>
      </Card>
    </div>
  );
}

function FinanceSettings() {
  const { me, currencies, taxRates, reloadRefs } = useApp();
  const admin = can.manageSettings(me.role);
  const [cur, setCur] = useState({ code: "", name: "", symbol: "" });
  const [tax, setTax] = useState({ name: "", rate: "", currency: "" });
  const [fx, setFx] = useState({ from: "USD", to: "ZiG", rate: "", date: todayHarare(), source: "" });
  const rates = useQuery(async () => {
    const { data } = await supabaseBrowser().from("exchange_rates").select("*").order("effective_date", { ascending: false }).limit(50);
    return data ?? [];
  }, []);
  const run = async (p: PromiseLike<{ error: unknown }>, ok: string) => { const { error } = await p; if (error) toast.error(errorMessage(error)); else { toast.success(ok); reloadRefs(); rates.reload(); } };
  const sb = supabaseBrowser();
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader title="Currencies" subtitle="Totals are never combined across currencies" />
        <div className="space-y-2 p-5">
          {currencies.map((c) => (
            <div key={c.code} className="flex items-center justify-between rounded-lg border px-3 py-2 text-sm">
              <span><b>{c.code}</b> · {c.name} ({c.symbol})</span>
              {admin && <Checkbox label="Active" checked={c.is_active} onChange={(e) => run(sb.from("currencies").update({ is_active: e.target.checked }).eq("code", c.code), "Currency updated")} />}
            </div>
          ))}
          {admin && (
            <div className="grid grid-cols-4 gap-2 pt-2">
              <Input placeholder="Code" value={cur.code} onChange={(e) => setCur({ ...cur, code: e.target.value })} />
              <Input className="col-span-2" placeholder="Name" value={cur.name} onChange={(e) => setCur({ ...cur, name: e.target.value })} />
              <Input placeholder="Symbol" value={cur.symbol} onChange={(e) => setCur({ ...cur, symbol: e.target.value })} />
              <Button className="col-span-4" variant="secondary" onClick={() => cur.code && run(sb.from("currencies").insert({ code: cur.code.trim(), name: cur.name || cur.code, symbol: cur.symbol || cur.code }), "Currency added")}><Plus className="h-4 w-4" />Add currency</Button>
            </div>
          )}
        </div>
      </Card>
      <Card>
        <CardHeader title="Tax / VAT rates" subtitle="The default rate pre-fills new quotation lines; it can be changed per line" />
        <div className="space-y-2 p-5">
          {taxRates.map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm">
              <span><b>{t.name}</b> · {(Number(t.rate) * 100).toFixed(2)}%{t.currency ? ` · ${t.currency}` : ""}{t.is_default && <span className="ml-2 rounded bg-electric/10 px-1.5 text-[10px] font-semibold text-electric">DEFAULT</span>}</span>
              {admin && <div className="flex gap-1">
                {!t.is_default && <Button size="sm" variant="ghost" onClick={async () => { await sb.from("tax_rates").update({ is_default: false }).neq("id", t.id); await run(sb.from("tax_rates").update({ is_default: true }).eq("id", t.id), "Default tax rate changed"); }}>Make default</Button>}
                <Button size="sm" variant="ghost" onClick={() => run(sb.from("tax_rates").update({ is_active: !t.is_active }).eq("id", t.id), "Updated")}>{t.is_active ? "Disable" : "Enable"}</Button>
              </div>}
            </div>
          ))}
          {admin && (
            <div className="grid grid-cols-4 gap-2 pt-2">
              <Input className="col-span-2" placeholder="Name, e.g. VAT" value={tax.name} onChange={(e) => setTax({ ...tax, name: e.target.value })} />
              <Input type="number" step="0.01" placeholder="%" value={tax.rate} onChange={(e) => setTax({ ...tax, rate: e.target.value })} />
              <Select value={tax.currency} onChange={(e) => setTax({ ...tax, currency: e.target.value })}><option value="">Any</option>{currencies.map((c) => <option key={c.code}>{c.code}</option>)}</Select>
              <Button className="col-span-4" variant="secondary" onClick={() => tax.name && tax.rate && run(sb.from("tax_rates").insert({ name: tax.name, rate: Number(tax.rate) / 100, currency: tax.currency || null }), "Tax rate added")}><Plus className="h-4 w-4" />Add tax rate</Button>
            </div>
          )}
        </div>
      </Card>
      {can.viewFinance(me.role) && (
        <Card className="lg:col-span-2">
          <CardHeader title="Recorded exchange rates" subtitle="For reference and any explicitly converted reporting. PrintFlow never mixes currencies in a total without one of these recorded rates." />
          <div className="p-5">
            {(
              <div className="mb-4 grid gap-2 sm:grid-cols-6">
                <Select value={fx.from} onChange={(e) => setFx({ ...fx, from: e.target.value })}>{currencies.map((c) => <option key={c.code}>{c.code}</option>)}</Select>
                <Select value={fx.to} onChange={(e) => setFx({ ...fx, to: e.target.value })}>{currencies.map((c) => <option key={c.code}>{c.code}</option>)}</Select>
                <Input type="number" step="0.00000001" placeholder={`1 ${fx.from} = ? ${fx.to}`} value={fx.rate} onChange={(e) => setFx({ ...fx, rate: e.target.value })} />
                <Input type="date" value={fx.date} onChange={(e) => setFx({ ...fx, date: e.target.value })} />
                <Input placeholder="Source (e.g. RBZ)" value={fx.source} onChange={(e) => setFx({ ...fx, source: e.target.value })} />
                <Button variant="secondary" onClick={() => fx.rate && run(sb.from("exchange_rates").insert({ from_currency: fx.from, to_currency: fx.to, rate: Number(fx.rate), effective_date: fx.date, source: fx.source || null, recorded_by: me.id }), "Exchange rate recorded")}><Plus className="h-4 w-4" />Record</Button>
              </div>
            )}
            <table className="w-full text-sm">
              <thead><tr className="table-head"><th className="px-3 py-2">Effective</th><th className="px-3 py-2">Rate</th><th className="px-3 py-2">Source</th></tr></thead>
              <tbody className="divide-y">{(rates.data ?? []).map((r) => <tr key={r.id}><td className="px-3 py-2">{fmtDate(r.effective_date)}</td><td className="px-3 py-2 tabular-nums">1 {r.from_currency} = {Number(r.rate)} {r.to_currency}</td><td className="px-3 py-2 text-muted-foreground">{r.source}</td></tr>)}</tbody>
            </table>
            {!(rates.data ?? []).length && <p className="py-4 text-center text-sm text-muted-foreground">No exchange rates recorded</p>}
          </div>
        </Card>
      )}
    </div>
  );
}

