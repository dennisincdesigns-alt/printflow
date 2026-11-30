"use client";
import { Suspense } from "react";
import { RequestsWorkspace } from "@/components/requests/requests-workspace";
import { useApp } from "@/components/shell/app-context";
function Inner() {
  const { company } = useApp();
  return company === "probottlers"
    ? <RequestsWorkspace scope="mine" title="My Requests" subtitle="Printing requests you have submitted" />
    : <RequestsWorkspace scope="mine" title="My Jobs" subtitle="Printing jobs assigned to you" />;
}
export default function Page() { return <Suspense><Inner /></Suspense>; }
