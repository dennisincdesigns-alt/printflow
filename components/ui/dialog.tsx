"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Textarea } from "./primitives";

export function Dialog({ open, onClose, title, description, children, footer, size = "md", className }: {
  open: boolean; onClose: () => void; title: React.ReactNode; description?: React.ReactNode;
  children?: React.ReactNode; footer?: React.ReactNode; size?: "sm" | "md" | "lg" | "xl" | "full"; className?: string;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [open, onClose]);
  if (!mounted) return null;
  const width = { sm: "max-w-md", md: "max-w-lg", lg: "max-w-3xl", xl: "max-w-5xl", full: "max-w-[96vw]" }[size];
  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[100] flex items-start justify-center overflow-y-auto p-4 sm:items-center">
          <motion.div className="fixed inset-0 bg-navy/50 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div role="dialog" aria-modal
            className={cn("relative my-8 w-full rounded-2xl border bg-card shadow-2xl", width, className)}
            initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ type: "spring", bounce: 0.15, duration: 0.35 }}>
            <div className="flex items-start justify-between gap-4 border-b px-6 py-4">
              <div>
                <h2 className="text-base font-semibold">{title}</h2>
                {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
              </div>
              <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            {children && <div className="max-h-[70vh] overflow-y-auto px-6 py-5 scrollbar-thin">{children}</div>}
            {footer && <div className="flex flex-wrap justify-end gap-2 border-t bg-muted/30 px-6 py-3 rounded-b-2xl">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/** Confirmation dialog with optional required reason. */
export function ConfirmDialog({ open, onClose, onConfirm, title, body, confirmLabel = "Confirm", tone = "primary", reason, reasonLabel = "Reason", loading }: {
  open: boolean; onClose: () => void; onConfirm: (reason: string) => void | Promise<void>; title: string; body?: React.ReactNode;
  confirmLabel?: string; tone?: "primary" | "danger" | "success"; reason?: "required" | "optional"; reasonLabel?: string; loading?: boolean;
}) {
  const [text, setText] = useState("");
  useEffect(() => { if (open) setText(""); }, [open]);
  return (
    <Dialog open={open} onClose={onClose} title={title} size="sm"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant={tone} loading={loading} disabled={reason === "required" && !text.trim()} onClick={() => onConfirm(text.trim())}>{confirmLabel}</Button>
      </>}>
      {body && <div className="text-sm text-muted-foreground">{body}</div>}
      {reason && (
        <div className="mt-4">
          <span className="label">{reasonLabel}{reason === "required" && <span className="text-urgent"> *</span>}</span>
          <Textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} />
        </div>
      )}
    </Dialog>
  );
}
