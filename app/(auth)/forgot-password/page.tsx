"use client";
import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/primitives";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    const origin = process.env.NEXT_PUBLIC_SITE_URL || window.location.origin;
    const { error } = await supabaseBrowser().auth.resetPasswordForEmail(email.trim(), { redirectTo: `${origin}/auth/callback?next=/update-password` });
    setLoading(false);
    if (error) return toast.error(error.message);
    setSent(true);
  }
  return sent ? (
    <div>
      <h2 className="text-2xl font-semibold">Check your email</h2>
      <p className="mt-2 text-sm text-muted-foreground">If an account exists for {email}, a reset link is on its way.</p>
      <Link href="/login" className="mt-6 inline-block text-sm text-electric hover:underline">Back to sign in</Link>
    </div>
  ) : (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Reset password</h2>
        <p className="mt-1 text-sm text-muted-foreground">We&apos;ll email you a secure link.</p>
      </div>
      <Field label="Work email"><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <Button type="submit" className="w-full" loading={loading}>Send reset link</Button>
      <p className="text-center text-sm"><Link href="/login" className="text-electric hover:underline">Back to sign in</Link></p>
    </form>
  );
}
