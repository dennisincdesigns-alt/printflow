"use client";
import { ShieldAlert } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

export function InactiveAccount({ email }: { email: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="card max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600"><ShieldAlert /></div>
        <h1 className="text-lg font-semibold">Your account isn&apos;t active yet</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {email} is signed in, but PrintFlow access is granted by a Probottlers or Giraffe administrator.
          Ask your administrator to invite or re-activate you from the Team page.
        </p>
        <Button className="mt-6" variant="outline" onClick={async () => { await supabaseBrowser().auth.signOut(); window.location.href = "/login"; }}>Sign out</Button>
      </div>
    </div>
  );
}
