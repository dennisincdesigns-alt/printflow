"use client";
import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function StatCard({ label, value, sub, icon: Icon, href, accent = "#2563EB", index = 0 }: {
  label: string; value: React.ReactNode; sub?: React.ReactNode; icon: React.ElementType; href?: string; accent?: string; index?: number;
}) {
  const body = (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.03 }}
      className={cn("card group relative h-full overflow-hidden p-4 transition", href && "hover:-translate-y-0.5 hover:shadow-lift")}>
      <div className="absolute -right-6 -top-6 h-20 w-20 rounded-full opacity-10 blur-xl" style={{ background: accent }} />
      <div className="flex items-start justify-between">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl" style={{ background: `${accent}18`, color: accent }}>
          <Icon className="h-[18px] w-[18px]" />
        </div>
        {href && <ArrowUpRight className="h-4 w-4 text-muted-foreground opacity-0 transition group-hover:opacity-100" />}
      </div>
      <p className="mt-3 text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      {sub && <div className="mt-1 text-[11px] text-muted-foreground">{sub}</div>}
    </motion.div>
  );
  return href ? <Link href={href} className="block h-full">{body}</Link> : body;
}
