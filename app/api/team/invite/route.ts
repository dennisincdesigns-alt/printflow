import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";

const ROLES = ["pb_admin", "pb_requester", "pb_finance", "gf_admin", "gf_production"] as const;

/**
 * Invite a user. The invitation row is inserted with the CALLER's session, so the
 * database (RLS + trigger) decides whether this admin may invite that role. Only
 * after that succeeds does the server send the Supabase invitation email.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { email?: string; full_name?: string; role?: string; resend?: boolean };
  const email = body.email?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address" }, { status: 400 });
  if (!ROLES.includes(body.role as (typeof ROLES)[number])) return NextResponse.json({ error: "Choose a role" }, { status: 400 });

  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const admin = supabaseAdmin();
  const { data: existing } = await admin.from("profiles").select("id").ilike("email", email).maybeSingle();

  if (body.resend) {
    // Re-send only to people this admin manages who have never signed in
    const { data: me } = await sb.from("profiles").select("company_id, role").eq("id", user.id).single();
    const { data: target } = await admin.from("profiles").select("id, company_id").ilike("email", email).maybeSingle();
    if (!me || !["pb_admin", "gf_admin"].includes(me.role) || !target || target.company_id !== me.company_id)
      return NextResponse.json({ error: "You can only re-send invitations to your own team" }, { status: 403 });
    const { data: au } = await admin.auth.admin.getUserById(target.id);
    if (au.user?.last_sign_in_at) return NextResponse.json({ error: "This person has already signed in" }, { status: 409 });
  } else {
    if (existing) return NextResponse.json({ error: "This person already has an account. Re-activate or change their role from the Team list." }, { status: 409 });
    const { error } = await sb.from("invitations").insert({ email, full_name: body.full_name?.trim() || null, role: body.role, company_id: "00000000-0000-0000-0000-000000000000" });
    if (error) return NextResponse.json({ error: error.message.includes("duplicate") ? "An invitation is already open for this email" : error.message }, { status: 403 });
  }

  const site = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  const { error: mailError } = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${site}/update-password`,
    data: { full_name: body.full_name ?? null },
  });
  if (mailError) return NextResponse.json({ error: `Invitation saved, but the email could not be sent: ${mailError.message}` }, { status: 502 });
  return NextResponse.json({ ok: true });
}

/** Sign-in status for the caller's own team (admins only). */
export async function GET() {
  const sb = await supabaseServer();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { data: me } = await sb.from("profiles").select("company_id, role").eq("id", user.id).single();
  if (!me || !["pb_admin", "gf_admin"].includes(me.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const admin = supabaseAdmin();
  const { data: team } = await admin.from("profiles").select("id").eq("company_id", me.company_id);
  const out: Record<string, string | null> = {};
  await Promise.all((team ?? []).map(async (p) => {
    const { data } = await admin.auth.admin.getUserById(p.id);
    out[p.id] = data.user?.last_sign_in_at ?? null;
  }));
  return NextResponse.json(out);
}
