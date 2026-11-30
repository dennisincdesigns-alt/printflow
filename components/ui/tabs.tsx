"use client";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";

export function Tabs<T extends string>({ tabs, value, onChange, className }: {
  tabs: { value: T; label: React.ReactNode; count?: number; hidden?: boolean }[]; value: T; onChange: (v: T) => void; className?: string;
}) {
  return (
    <div className={cn("flex gap-1 overflow-x-auto border-b scrollbar-thin", className)}>
      {tabs.filter((t) => !t.hidden).map((t) => (
        <button key={t.value} type="button" onClick={() => onChange(t.value)}
          className={cn("relative flex shrink-0 items-center gap-1.5 px-3 pb-2.5 pt-1 text-sm font-medium transition",
            value === t.value ? "text-foreground" : "text-muted-foreground hover:text-foreground")}>
          {t.label}
          {!!t.count && <span className="rounded-full bg-muted px-1.5 text-[10px] font-semibold">{t.count}</span>}
          {value === t.value && <motion.span layoutId="tab-underline" className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-electric" />}
        </button>
      ))}
    </div>
  );
}
