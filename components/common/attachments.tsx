"use client";
import { useEffect, useState } from "react";
import { Download, Eye, File as FileIcon, FileImage, FileText, Lock, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { fmtBytes, isImage, isPdf, signedUrl } from "@/lib/storage";
import { timeAgo } from "@/lib/format";
import type { Attachment } from "@/lib/types";
import { Dialog } from "@/components/ui/dialog";
import { useApp } from "@/components/shell/app-context";
import { cn } from "@/lib/utils";

export function useSignedUrl(path?: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!path) { setUrl(null); return; }
    signedUrl(path).then((u) => live && setUrl(u));
    return () => { live = false; };
  }, [path]);
  return url;
}

export async function openFile(path: string, fileName?: string, download = false) {
  const u = await signedUrl(path, download ? fileName ?? true : undefined);
  if (!u) return toast.error("You don't have access to this file");
  window.open(u, "_blank", "noopener");
}

export function Thumb({ path, name, className }: { path: string; name: string; className?: string }) {
  const url = useSignedUrl(isImage(name) ? path : null);
  if (url) return <img src={url} alt={name} className={cn("h-full w-full object-cover", className)} loading="lazy" />;
  const Icon = isPdf(name) ? FileText : isImage(name) ? FileImage : FileIcon;
  return (
    <div className={cn("flex h-full w-full flex-col items-center justify-center gap-1 bg-muted text-muted-foreground", className)}>
      <Icon className="h-6 w-6" />
      <span className="text-[10px] font-semibold uppercase">{name.split(".").pop()}</span>
    </div>
  );
}

export function AttachmentList({ files, onDeleted, grid }: { files: Attachment[]; onDeleted?: (id: string) => void; grid?: boolean }) {
  const { me, people } = useApp();
  const [preview, setPreview] = useState<Attachment | null>(null);
  if (!files.length) return null;
  const remove = async (a: Attachment) => {
    if (!confirm(`Remove ${a.file_name}?`)) return;
    const { error } = await supabaseBrowser().from("attachments").delete().eq("id", a.id);
    if (error) return toast.error(error.message);
    // the stored object may be shared with a duplicated request, so it is kept
    onDeleted?.(a.id);
  };
  return (
    <>
      {grid ? (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {files.map((a) => (
            <div key={a.id} className="group overflow-hidden rounded-xl border bg-surface">
              <button className="block aspect-[4/3] w-full overflow-hidden" onClick={() => setPreview(a)}><Thumb path={a.storage_path} name={a.file_name} /></button>
              <div className="flex items-center justify-between gap-1 px-2.5 py-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{a.file_name}</p>
                  <p className="text-[10px] text-muted-foreground">{people[a.uploaded_by]?.full_name?.split(" ")[0]} · {timeAgo(a.created_at)}</p>
                </div>
                <button onClick={() => openFile(a.storage_path, a.file_name, true)} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Download"><Download className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {files.map((a) => (
            <li key={a.id} className="flex items-center gap-2.5 rounded-lg border bg-surface px-2.5 py-1.5">
              <div className="h-8 w-8 shrink-0 overflow-hidden rounded-md"><Thumb path={a.storage_path} name={a.file_name} /></div>
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 truncate text-xs font-medium">{a.visibility !== "shared" && <Lock className="h-3 w-3 text-amber-500" />}{a.file_name}</p>
                <p className="text-[10px] text-muted-foreground">{fmtBytes(a.size_bytes)} · {people[a.uploaded_by]?.full_name ?? ""} · {timeAgo(a.created_at)}</p>
              </div>
              {(isImage(a.file_name) || isPdf(a.file_name)) && <button onClick={() => setPreview(a)} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Preview"><Eye className="h-3.5 w-3.5" /></button>}
              <button onClick={() => openFile(a.storage_path, a.file_name, true)} className="rounded p-1 text-muted-foreground hover:bg-muted" aria-label="Download"><Download className="h-3.5 w-3.5" /></button>
              {onDeleted && a.uploaded_by === me.id && <button onClick={() => remove(a)} className="rounded p-1 text-muted-foreground hover:text-urgent" aria-label="Remove"><Trash2 className="h-3.5 w-3.5" /></button>}
            </li>
          ))}
        </ul>
      )}
      <FilePreview file={preview ? { path: preview.storage_path, name: preview.file_name } : null} onClose={() => setPreview(null)} />
    </>
  );
}

export function FilePreview({ file, onClose }: { file: { path: string; name: string } | null; onClose: () => void }) {
  const url = useSignedUrl(file?.path);
  return (
    <Dialog open={!!file} onClose={onClose} title={file?.name ?? ""} size="xl"
      footer={file ? <button onClick={() => openFile(file.path, file.name, true)} className="flex items-center gap-1.5 text-sm font-medium text-electric"><Download className="h-4 w-4" />Download original</button> : null}>
      {file && url && (isPdf(file.name)
        ? <iframe src={url} className="h-[65vh] w-full rounded-lg border" title={file.name} />
        : isImage(file.name) ? <img src={url} alt={file.name} className="mx-auto max-h-[65vh] rounded-lg" />
        : <p className="py-10 text-center text-sm text-muted-foreground">Preview is not available for this file type. Download it to open.</p>)}
    </Dialog>
  );
}
