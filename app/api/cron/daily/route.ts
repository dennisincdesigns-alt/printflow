import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Daily job (Vercel Cron, see vercel.json):
 *  1. deadline-approaching / overdue / payment-overdue notifications (idempotent per day)
 *  2. optional email digest of unread notifications via Resend
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = supabaseAdmin();
  const { data: alerts, error } = await db.rpc("run_deadline_alerts");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  let emailed = 0;
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (key && from) {
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? "";
    const { data: pending } = await db.from("notifications")
      .select("id, user_id, title, body, link, created_at, profiles!notifications_user_id_fkey(email, full_name, is_active, user_preferences(email_notifications))")
      .is("read_at", null).is("emailed_at", null).gte("created_at", new Date(Date.now() - 3 * 86400000).toISOString())
      .order("created_at");
    type Row = { id: string; user_id: string; title: string; body: string | null; link: string | null; profiles: { email: string; full_name: string; is_active: boolean; user_preferences: { email_notifications: boolean } | null } };
    const byUser = new Map<string, Row[]>();
    for (const n of (pending ?? []) as unknown as Row[]) {
      if (!n.profiles?.is_active || n.profiles.user_preferences?.email_notifications === false) continue;
      (byUser.get(n.user_id) ?? byUser.set(n.user_id, []).get(n.user_id)!).push(n);
    }
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    for (const [, list] of byUser) {
      const p = list[0]!.profiles;
      const html = `<div style="font-family:Inter,Arial,sans-serif;color:#0F172A">
        <h2 style="margin:0 0 4px">PrintFlow</h2><p style="color:#64748b;margin:0 0 16px">Hi ${esc(p.full_name)}, you have ${list.length} unread update(s).</p>
        ${list.slice(0, 25).map((n) => `<div style="border:1px solid #E2E8F0;border-radius:12px;padding:12px;margin-bottom:8px">
          <a href="${site}${n.link ?? "/notifications"}" style="color:#2563EB;font-weight:600;text-decoration:none">${esc(n.title)}</a>
          ${n.body ? `<div style="color:#475569;font-size:13px;margin-top:4px">${esc(n.body)}</div>` : ""}</div>`).join("")}
        <p style="font-size:12px;color:#94a3b8">Turn these emails off in PrintFlow → Settings.</p></div>`;
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from, to: p.email, subject: `PrintFlow: ${list.length} update(s) waiting`, html }),
      });
      if (r.ok) {
        await db.from("notifications").update({ emailed_at: new Date().toISOString() }).in("id", list.map((n) => n.id));
        emailed++;
      }
    }
  }
  return NextResponse.json({ ok: true, deadlineAlerts: alerts, digestsSent: emailed });
}
