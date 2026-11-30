"use client";
import { supabaseBrowser } from "./supabase/client";

export const BUCKET = "printflow-files";

function safeName(name: string) {
  return name.normalize("NFKD").replace(/[^\w.\-]+/g, "_").slice(-120);
}

export function requestPath(requestId: string, fileName: string) {
  return `requests/${requestId}/${crypto.randomUUID()}/${safeName(fileName)}`;
}
export function folderPath(folder: "brands" | "payments", fileName: string) {
  return `${folder}/${crypto.randomUUID()}/${safeName(fileName)}`;
}
export function avatarPath(userId: string, fileName: string) {
  return `avatars/${userId}/${Date.now()}-${safeName(fileName)}`;
}

/**
 * Upload with progress reporting. Uses the Storage REST endpoint directly through
 * XHR (supabase-js has no progress events). Storage RLS policies still apply.
 */
export async function uploadWithProgress(path: string, file: File, onProgress?: (pct: number) => void): Promise<string> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Your session has expired. Please sign in again.");
  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/${BUCKET}/${path.split("/").map(encodeURIComponent).join("/")}`;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else {
        let msg = `Upload failed (${xhr.status})`;
        try { msg = JSON.parse(xhr.responseText).message ?? msg; } catch {}
        reject(new Error(msg));
      }
    };
    xhr.onerror = () => reject(new Error("Network error during upload"));
    xhr.send(file);
  });
  return path;
}

const urlCache = new Map<string, { url: string; exp: number }>();

export async function signedUrl(path: string, download?: string | boolean): Promise<string | null> {
  const key = `${path}|${download ?? ""}`;
  const hit = urlCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await supabaseBrowser().storage.from(BUCKET).createSignedUrl(path, 3600, download ? { download } : undefined);
  if (error || !data) return null;
  urlCache.set(key, { url: data.signedUrl, exp: Date.now() + 55 * 60 * 1000 });
  return data.signedUrl;
}

export function isImage(nameOrMime?: string | null) {
  return !!nameOrMime && /(image\/|\.(png|jpe?g|webp|gif|svg)$)/i.test(nameOrMime);
}
export function isPdf(nameOrMime?: string | null) {
  return !!nameOrMime && /(application\/pdf|\.pdf$)/i.test(nameOrMime);
}

export function fmtBytes(n?: number | null) {
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
