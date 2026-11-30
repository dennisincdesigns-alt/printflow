import { Suspense } from "react";
import { RequestsWorkspace } from "@/components/requests/requests-workspace";
export const metadata = { title: "Printing Requests" };
export default function Page() {
  return <Suspense><RequestsWorkspace title="Printing Requests" subtitle="Every printing request across Probottlers brands" /></Suspense>;
}
