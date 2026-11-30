"use client";
import { useRef, useState } from "react";
import { UploadCloud, X, FileIcon, CheckCircle2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { ACCEPTED_FILES } from "@/lib/constants";
import { fmtBytes } from "@/lib/storage";

export interface PendingFile { id: string; file: File; progress: number; done?: boolean; error?: string }

/** Drag-and-drop file picker. Uploading happens in the parent (which reports progress back). */
export function Dropzone({ files, onAdd, onRemove, accept = ACCEPTED_FILES, multiple = true, compact, label = "Drag & drop files here, or click to browse", hint }: {
  files: PendingFile[]; onAdd: (f: File[]) => void; onRemove?: (id: string) => void; accept?: string; multiple?: boolean;
  compact?: boolean; label?: string; hint?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const MAX = 100 * 1024 * 1024;
  const add = (list: FileList | null) => {
    if (!list) return;
    const ok = Array.from(list).filter((f) => f.size <= MAX);
    if (ok.length < list.length) alert("Files larger than 100 MB were skipped.");
    onAdd(multiple ? ok : ok.slice(0, 1));
  };
  return (
    <div>
      <div
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files); }}
        className={cn("flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed text-center transition",
          compact ? "px-4 py-4" : "px-6 py-8", over ? "border-electric bg-electric/5" : "border-border hover:border-electric/50 hover:bg-muted/40")}>
        <UploadCloud className={cn("text-electric", compact ? "h-5 w-5" : "h-7 w-7")} />
        <p className={cn("mt-2 font-medium", compact ? "text-xs" : "text-sm")}>{label}</p>
        {!compact && <p className="mt-1 text-xs text-muted-foreground">{hint ?? "PDF, PNG, JPG, AI, EPS, PSD, SVG and other print-ready formats · up to 100 MB"}</p>}
        <input ref={input} type="file" className="hidden" accept={accept} multiple={multiple} onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </div>
      {files.length > 0 && (
        <ul className="mt-3 space-y-2">
          {files.map((f) => (
            <li key={f.id} className="flex items-center gap-3 rounded-lg border bg-surface px-3 py-2">
              {f.done ? <CheckCircle2 className="h-4 w-4 shrink-0 text-success" /> : <FileIcon className="h-4 w-4 shrink-0 text-muted-foreground" />}
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2 text-xs">
                  <span className="truncate font-medium">{f.file.name}</span>
                  <span className="shrink-0 text-muted-foreground">{f.error ? <span className="text-urgent">{f.error}</span> : f.progress > 0 && !f.done ? `${f.progress}%` : fmtBytes(f.file.size)}</span>
                </div>
                {f.progress > 0 && !f.done && (
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full bg-electric transition-all" style={{ width: `${f.progress}%` }} /></div>
                )}
              </div>
              {onRemove && !f.done && (
                <button type="button" onClick={() => onRemove(f.id)} className="rounded p-1 text-muted-foreground hover:bg-muted"><X className="h-3.5 w-3.5" /></button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function toPending(files: File[]): PendingFile[] {
  return files.map((file) => ({ id: crypto.randomUUID(), file, progress: 0 }));
}
