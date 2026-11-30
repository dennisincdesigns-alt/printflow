import { Suspense } from "react";
import { RequestsWorkspace } from "@/components/requests/requests-workspace";
export const metadata = { title: "Production Board" };
export default function Page() {
  return <Suspense><RequestsWorkspace defaultView="kanban" title="Production Board" subtitle="Drag jobs between production stages. Approval steps are completed from each request." /></Suspense>;
}
