import { redirect } from "next/navigation";

// Print proofs are no longer part of the PrintFlow workflow.
export default function ProofsPage() {
  redirect("/requests");
}
