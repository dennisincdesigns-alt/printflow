import { Suspense } from "react";
import { RequestsWorkspace } from "@/components/requests/requests-workspace";
export const metadata = { title: "Printing Calendar" };
export default function Page() {
  return <Suspense><RequestsWorkspace defaultView="calendar" title="Printing Calendar" subtitle="Deadlines, expected completion and delivery dates" /></Suspense>;
}
