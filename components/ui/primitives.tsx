"use client";
import { forwardRef } from "react";
import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import { cn, initials } from "@/lib/utils";
import { TONE } from "@/lib/constants";

export function Card({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("card", className)} {...p} />;
}
export function CardHeader({ title, subtitle, action, className }: { title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex items-start justify-between gap-3 border-b px-5 py-4", className)}>
      <div className="min-w-0">
        <h3 className="truncate text-sm font-semibold">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

export function Badge({ tone = "slate", className, children }: { tone?: keyof typeof TONE; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", TONE[tone], className)}>
      {children}
    </span>
  );
}

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cn("input", className)} {...p} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cn("input h-auto min-h-[88px] py-2", className)} {...p} />;
});

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return (
    <select ref={ref} className={cn("input cursor-pointer appearance-none bg-[length:16px] bg-[right_0.6rem_center] bg-no-repeat pr-8", className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2394a3b8' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }}
      {...p}>
      {children}
    </select>
  );
});

export function Field({ label, hint, error, required, className, children }: {
  label: string; hint?: React.ReactNode; error?: string | null; required?: boolean; className?: string; children: React.ReactNode;
}) {
  return (
    <label className={cn("block", className)}>
      <span className="label">{label}{required && <span className="text-urgent"> *</span>}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[11px] text-muted-foreground">{hint}</span>}
      {error && <span className="mt-1 block text-[11px] text-urgent">{error}</span>}
    </label>
  );
}

export function Checkbox({ label, className, ...p }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode }) {
  return (
    <label className={cn("inline-flex cursor-pointer items-center gap-2 text-sm", className)}>
      <input type="checkbox" className="h-4 w-4 rounded border-border accent-electric" {...p} />
      {label}
    </label>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cn("relative overflow-hidden rounded-lg bg-muted", className)}>
      <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/40 to-transparent dark:via-white/5" />
    </div>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn("h-5 w-5 animate-spin text-muted-foreground", className)} />;
}

export function Progress({ value, tone = "blue", className, showLabel }: { value: number; tone?: "blue" | "green" | "violet" | "amber"; className?: string; showLabel?: boolean }) {
  const v = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  const color = { blue: "from-electric to-sky-400", green: "from-emerald-500 to-teal-400", violet: "from-violet to-fuchsia-400", amber: "from-amber-500 to-yellow-400" }[tone];
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted">
        <motion.div className={cn("h-full rounded-full bg-gradient-to-r", color)} initial={{ width: 0 }} animate={{ width: `${v}%` }} transition={{ duration: 0.8, ease: "easeOut" }} />
      </div>
      {showLabel && <span className="w-10 text-right text-xs font-medium tabular-nums text-muted-foreground">{Math.round(v)}%</span>}
    </div>
  );
}

export function Avatar({ name, url, size = 32, className, company }: { name?: string | null; url?: string | null; size?: number; className?: string; company?: "probottlers" | "giraffe" | null }) {
  const ring = company === "giraffe" ? "ring-amber-400" : company === "probottlers" ? "ring-electric" : "ring-transparent";
  return (
    <span className={cn("relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-electric to-violet font-semibold text-white ring-2 ring-offset-1 ring-offset-card", ring, className)}
      style={{ width: size, height: size, fontSize: size * 0.38 }} title={name ?? undefined}>
      {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : initials(name)}
    </span>
  );
}

export function EmptyState({ icon: Icon, title, body, action, className }: { icon?: React.ElementType; title: string; body?: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      {Icon && (
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-electric/10 to-violet/10 text-electric">
          <Icon className="h-6 w-6" />
        </div>
      )}
      <p className="text-sm font-semibold">{title}</p>
      {body && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; className?: string }) {
  return (
    <div className={cn("inline-flex rounded-lg border bg-surface p-0.5", className)}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={cn("relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition",
            value === o.value ? "text-white" : "text-muted-foreground hover:text-foreground")}>
          {value === o.value && <motion.span layoutId={`seg-${options.map((x) => x.value).join("")}`} className="absolute inset-0 rounded-md bg-navy dark:bg-electric" transition={{ type: "spring", bounce: 0.15, duration: 0.4 }} />}
          <span className="relative flex items-center gap-1.5">{o.label}</span>
        </button>
      ))}
    </div>
  );
}
