"use client";
import { useState } from "react";
import { MailPlus, RefreshCw, ShieldCheck, UserX, Users } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery } from "@/lib/hooks";
import { can, ROLES_BY_COMPANY } from "@/lib/permissions";
import { ROLE_LABEL } from "@/lib/constants";
import { fmtDate, timeAgo } from "@/lib/format";
import type { AppRole, Profile } from "@/lib/types";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Avatar, Badge, Card, CardHeader, EmptyState, Field, Input, PageHeader, Select, Skeleton } from "@/components/ui/primitives";
import { useApp } from "@/components/shell/app-context";

export default function TeamPage() {
  const { me, company, avatarUrls, reloadRefs } = useApp();
  const [inviting, setInviting] = useState(false);
  const { data, loading, reload } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [members, signins] = await Promise.all([
      sb.from("profiles").select("*").eq("company_id", me.company_id!).order("full_name"),
      fetch("/api/team/invite").then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    ]);
    return { members: (members.data ?? []) as Profile[], signins: signins as Record<string, string | null> };
  }, [me.company_id]);

  if (!can.manageTeam(me.role)) return <Card><EmptyState icon={ShieldCheck} title="Only administrators manage the team" /></Card>;

  const update = async (p: Profile, role: AppRole, active: boolean) => {
    const { error } = await supabaseBrowser().rpc("update_member", { p_user: p.id, p_role: role, p_active: active });
    if (error) return toast.error(errorMessage(error));
    toast.success("Team member updated");
    reload(); reloadRefs();
  };
  const resend = async (p: Profile) => {
    const r = await fetch("/api/team/invite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: p.email, role: p.role, resend: true }) });
    const j = await r.json();
    if (!r.ok) return toast.error(j.error); toast.success("Invitation re-sent");
  };

  return (
    <div>
      <PageHeader title="Team" subtitle={`Manage ${company === "probottlers" ? "Probottlers" : "Giraffe"} users and their roles. Each company manages its own people.`}
        actions={<Button onClick={() => setInviting(true)}><MailPlus className="h-4 w-4" />Invite user</Button>} />
      <Card className="mb-6 p-5">
        <p className="text-sm font-semibold">Role permissions</p>
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {ROLES_BY_COMPANY[company].map((r) => (
            <div key={r} className="rounded-xl bg-muted/50 p-3 text-xs">
              <p className="mb-1 font-semibold">{ROLE_LABEL[r]}</p>
              <p className="text-muted-foreground">{{
                pb_admin: "Create and manage requests, approve quotations, confirm deliveries, sign off branding jobs, close balances, view costs, export reports, manage Probottlers users.",
                pb_requester: "Submit requests and artwork, track progress, view quotations for their own requests, comment and confirm receipt of their own deliveries.",
                pb_finance: "View consolidated costs and invoices, record payments and allocations, dispute invoices, export financial reports.",
                pb_inventory: "Manage inventory: stock received from accepted deliveries, record distributions and stock counts, reorder low stock. Places printing orders like a requester.",
                gf_admin: "Receive requests, enter and revise pricing, submit quotations, assign production, run branding jobs, upload invoices, manage Giraffe users.",
                gf_production: "View jobs, update production stages and quantities, update branding jobs, report challenges, upload photos, record dispatches. No access to pricing.",
              }[r]}</p>
            </div>
          ))}
        </div>
      </Card>
      <Card className="overflow-hidden">
        <CardHeader title={`${data?.members.length ?? 0} members`} />
        {loading ? <Skeleton className="m-5 h-40" /> : !data?.members.length ? <EmptyState icon={Users} title="No members yet" /> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead><tr className="table-head"><th className="px-5 py-2.5">Member</th><th className="px-3 py-2.5">Role</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Last sign-in</th><th className="px-3 py-2.5">Joined</th><th className="px-3 py-2.5" /></tr></thead>
              <tbody className="divide-y">
                {data.members.map((p) => {
                  const self = p.id === me.id;
                  const signedIn = data.signins[p.id];
                  return (
                    <tr key={p.id} className={p.is_active ? "" : "opacity-60"}>
                      <td className="px-5 py-3"><div className="flex items-center gap-3"><Avatar name={p.full_name} url={avatarUrls[p.id]} company={company} /><div><p className="font-medium">{p.full_name}{self && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}</p><p className="text-xs text-muted-foreground">{p.email}</p></div></div></td>
                      <td className="px-3 py-3">
                        <Select className="h-8 w-56 text-xs" value={p.role ?? ""} disabled={self} onChange={(e) => update(p, e.target.value as AppRole, p.is_active)}>
                          {ROLES_BY_COMPANY[company].map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                        </Select>
                      </td>
                      <td className="px-3 py-3">{!p.is_active ? <Badge tone="slate">Deactivated</Badge> : signedIn === null ? <Badge tone="amber">Invitation pending</Badge> : <Badge tone="emerald">Active</Badge>}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{signedIn ? timeAgo(signedIn) : "Never"}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{fmtDate(p.created_at)}</td>
                      <td className="px-3 py-3 text-right">
                        <div className="flex justify-end gap-1">
                          {signedIn === null && p.is_active && <Button size="sm" variant="ghost" onClick={() => resend(p)}><RefreshCw className="h-3.5 w-3.5" />Resend</Button>}
                          {!self && (p.is_active
                            ? <Button size="sm" variant="ghost" className="text-urgent" onClick={() => confirm(`Deactivate ${p.full_name}? They will lose access immediately.`) && update(p, p.role!, false)}><UserX className="h-3.5 w-3.5" />Deactivate</Button>
                            : <Button size="sm" variant="ghost" onClick={() => update(p, p.role!, true)}>Re-activate</Button>)}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {inviting && <InviteDialog onClose={() => setInviting(false)} onDone={() => { setInviting(false); reload(); reloadRefs(); }} />}
    </div>
  );
}

function InviteDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { company } = useApp();
  const roles = ROLES_BY_COMPANY[company];
  const [f, setF] = useState({ email: "", full_name: "", role: roles[roles.length > 2 ? 1 : 1]! as string });
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    const r = await fetch("/api/team/invite", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(f) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) return toast.error(j.error ?? "Could not send the invitation");
    toast.success(`Invitation sent to ${f.email}`);
    onDone();
  };
  return (
    <Dialog open onClose={onClose} title="Invite a team member" size="sm" description="They receive an email to set a password. Roles can only be assigned by administrators."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={send}>Send invitation</Button></>}>
      <div className="space-y-4">
        <Field label="Full name"><Input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></Field>
        <Field label="Work email" required><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{roles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
      </div>
    </Dialog>
  );
}
