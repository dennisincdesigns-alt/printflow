import { cn } from "@/lib/utils";

/** PrintFlow product mark */
export function PrintFlowMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("h-8 w-8", className)} aria-hidden>
      <defs>
        <linearGradient id="pf-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2563EB" /><stop offset="1" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#pf-g)" />
      <path d="M10 22V10h7a4 4 0 0 1 0 8h-7" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="21.5" cy="22" r="2" fill="#fff" />
    </svg>
  );
}

export function PrintFlowLogo({ collapsed, className }: { collapsed?: boolean; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <PrintFlowMark />
      {!collapsed && <span className="text-[17px] font-semibold tracking-tight">Print<span className="text-electric">Flow</span></span>}
    </span>
  );
}

/**
 * Company identifiers for the workspace header. When an administrator uploads the
 * real company logo (Settings → Workspace), it replaces the neutral wordmark.
 */
export function CompanyMark({ kind, logoUrl, className }: { kind: "probottlers" | "giraffe"; logoUrl?: string; className?: string }) {
  if (logoUrl) return <img src={logoUrl} alt={kind === "probottlers" ? "Probottlers" : "Giraffe"} className={cn("h-6 w-auto max-w-[110px] object-contain", className)} />;
  const pb = kind === "probottlers";
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-semibold tracking-wide", pb ? "bg-electric/10 text-electric" : "bg-amber-500/10 text-amber-600 dark:text-amber-400", className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", pb ? "bg-electric" : "bg-amber-500")} />
      {pb ? "PROBOTTLERS" : "GIRAFFE"}
    </span>
  );
}
