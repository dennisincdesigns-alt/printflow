"use client";
import Link from "next/link";
import { MOVEMENT_LABEL } from "@/lib/constants";
import { fmtDate, fmtNum } from "@/lib/format";
import type { StockMovement } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/primitives";

export function LedgerTable({ rows, showItem }: { rows: StockMovement[]; showItem?: boolean }) {
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-[860px] text-sm">
        <thead><tr className="table-head">
          <th className="px-4 py-2.5">Date</th>{showItem && <th className="px-3 py-2.5">Item</th>}<th className="px-3 py-2.5">Movement</th>
          <th className="px-3 py-2.5">Details</th><th className="px-3 py-2.5 text-right">In</th><th className="px-3 py-2.5 text-right">Out</th>
          <th className="px-3 py-2.5 text-right">Balance</th><th className="px-3 py-2.5">By</th>
        </tr></thead>
        <tbody className="divide-y">
          {rows.map((m) => (
            <tr key={m.id} className="hover:bg-muted/40">
              <td className="whitespace-nowrap px-4 py-2.5 text-xs">{fmtDate(m.moved_on)}</td>
              {showItem && <td className="px-3 py-2.5"><Link href={`/inventory/${m.inventory_item_id}`} className="font-medium hover:text-electric">{m.item_name}</Link><p className="text-[11px] text-muted-foreground">{m.sku}</p></td>}
              <td className="px-3 py-2.5"><Badge tone={MOVEMENT_LABEL[m.movement_type]?.tone ?? "slate"}>{MOVEMENT_LABEL[m.movement_type]?.label ?? m.movement_type}</Badge></td>
              <td className="px-3 py-2.5 text-xs">
                {m.movement_type === "distributed" ? <><b>{m.distributed_to}</b>{m.distribution_number ? ` · ${m.distribution_number}` : ""}{m.distribution_reference ? ` · ref ${m.distribution_reference}` : ""}</>
                  : m.request_id ? <Link href={`/requests/${m.request_id}?tab=deliveries`} className="text-electric hover:underline">{m.reason ?? m.request_number}</Link>
                  : m.reason}
              </td>
              <td className="px-3 py-2.5 text-right font-medium tabular-nums text-success">{Number(m.quantity) > 0 ? `+${fmtNum(m.quantity)}` : ""}</td>
              <td className="px-3 py-2.5 text-right font-medium tabular-nums text-urgent">{Number(m.quantity) < 0 ? fmtNum(Math.abs(Number(m.quantity))) : ""}</td>
              <td className={cn("px-3 py-2.5 text-right font-semibold tabular-nums")}>{fmtNum(m.balance_after)} <span className="text-[11px] font-normal text-muted-foreground">{m.uom}</span></td>
              <td className="px-3 py-2.5 text-xs text-muted-foreground">{m.recorded_by_name ?? "PrintFlow"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
