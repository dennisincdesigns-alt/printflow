"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, CornerDownRight, Lock, MessageSquare, Paperclip, Reply, Send } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { requestPath, uploadWithProgress } from "@/lib/storage";
import type { Attachment, Comment, RequestItem, Visibility } from "@/lib/types";
import { cn, errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar, Badge, EmptyState, Select } from "@/components/ui/primitives";
import { AttachmentList } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";

const KINDS = [
  { value: "comment", label: "Comment" },
  { value: "feedback", label: "Feedback" },
  { value: "correction", label: "Correction" },
] as const;

export function CommentsPanel({ requestId, items, compact }: { requestId: string; items: RequestItem[]; compact?: boolean }) {
  const { me, company, people, avatarUrls } = useApp();
  const internal: Visibility = company === "probottlers" ? "probottlers_internal" : "giraffe_internal";
  const [channel, setChannel] = useState<Visibility>("shared");
  const [itemFilter, setItemFilter] = useState<string>("");
  const [showResolved, setShowResolved] = useState(true);
  const bottom = useRef<HTMLDivElement>(null);

  const { data, reload } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [c, a, read] = await Promise.all([
      sb.from("comments").select("*").eq("request_id", requestId).order("created_at"),
      sb.from("attachments").select("*").eq("request_id", requestId).not("comment_id", "is", null),
      sb.from("comment_reads").select("last_read_at").eq("request_id", requestId).eq("user_id", me.id).maybeSingle(),
    ]);
    return { comments: (c.data ?? []) as Comment[], files: (a.data ?? []) as Attachment[], lastRead: read.data?.last_read_at as string | undefined };
  }, [requestId]);
  useRealtime(`comments-${requestId}`, [{ table: "comments", filter: `request_id=eq.${requestId}` }], () => reload());

  const [lastReadAtOpen, setLastReadAtOpen] = useState<string | undefined>();
  useEffect(() => {
    if (!data) return;
    if (lastReadAtOpen === undefined) setLastReadAtOpen(data.lastRead ?? "");
    supabaseBrowser().rpc("mark_request_read", { p_request: requestId });
  }, [data, requestId, lastReadAtOpen]);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "nearest" }); }, [data?.comments.length, channel]);

  const all = data?.comments ?? [];
  const inChannel = all.filter((c) => c.visibility === channel && (!itemFilter || c.item_id === itemFilter));
  const roots = inChannel.filter((c) => !c.parent_id && (showResolved || !c.is_resolved));
  const replies = (id: string) => all.filter((c) => c.parent_id === id);
  const unread = (vis: Visibility) => all.filter((c) => c.visibility === vis && c.author_id !== me.id && lastReadAtOpen !== undefined && c.created_at > (lastReadAtOpen || "")).length;

  return (
    <div className={cn("flex flex-col", compact ? "h-[640px]" : "min-h-[560px]")}>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5">
        <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
          {([["shared", "Shared"], [internal, company === "probottlers" ? "Probottlers only" : "Giraffe only"]] as [Visibility, string][]).map(([v, l]) => (
            <button key={v} onClick={() => setChannel(v)} className={cn("flex items-center gap-1 rounded-md px-2.5 py-1 font-medium", channel === v ? "bg-card shadow-sm" : "text-muted-foreground")}>
              {v !== "shared" && <Lock className="h-3 w-3" />}{l}
              {unread(v) > 0 && <span className="rounded-full bg-electric px-1.5 text-[10px] text-white">{unread(v)}</span>}
            </button>
          ))}
        </div>
        {!compact && items.length > 1 && (
          <Select className="h-8 w-48 text-xs" value={itemFilter} onChange={(e) => setItemFilter(e.target.value)}>
            <option value="">All items</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
        )}
        <label className="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"><input type="checkbox" checked={showResolved} onChange={(e) => setShowResolved(e.target.checked)} />Resolved</label>
      </div>
      {channel !== "shared" && <p className="border-b bg-amber-50 px-4 py-1.5 text-[11px] text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"><Lock className="mr-1 inline h-3 w-3" />Internal notes are only visible to {company === "probottlers" ? "Probottlers" : "Giraffe"}.</p>}

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 scrollbar-thin">
        {roots.length === 0 && <EmptyState icon={MessageSquare} title="No comments yet" body="Start the conversation — mention someone with @." />}
        {roots.map((c) => (
          <Thread key={c.id} c={c} replies={replies(c.id)} files={data?.files ?? []} items={items} requestId={requestId} reload={reload}
            isNew={(id) => lastReadAtOpen !== undefined && all.some((x) => x.id === id && x.author_id !== me.id && x.created_at > (lastReadAtOpen || ""))}
            people={people} avatarUrls={avatarUrls} />
        ))}
        <div ref={bottom} />
      </div>
      <Composer requestId={requestId} visibility={channel} items={items} itemId={itemFilter || null} onPosted={reload} />
    </div>
  );
}

function Thread({ c, replies, files, items, requestId, reload, isNew, people, avatarUrls }: {
  c: Comment; replies: Comment[]; files: Attachment[]; items: RequestItem[]; requestId: string; reload: () => void; isNew: (id: string) => boolean;
  people: ReturnType<typeof useApp>["people"]; avatarUrls: Record<string, string>;
}) {
  const [replying, setReplying] = useState(false);
  const toggleResolved = async () => {
    const { error } = await supabaseBrowser().from("comments").update({ is_resolved: !c.is_resolved }).eq("id", c.id);
    if (error) toast.error(errorMessage(error)); else reload();
  };
  return (
    <div id={`c-${c.id}`} className={cn("rounded-xl", c.is_resolved && "opacity-60")}>
      <Bubble c={c} files={files} items={items} isNew={isNew(c.id)} people={people} avatarUrls={avatarUrls}
        actions={<>
          <button onClick={() => setReplying((r) => !r)} className="flex items-center gap-1 hover:text-foreground"><Reply className="h-3 w-3" />Reply</button>
          <button onClick={toggleResolved} className="flex items-center gap-1 hover:text-foreground"><CheckCircle2 className="h-3 w-3" />{c.is_resolved ? "Reopen" : "Resolve"}</button>
        </>} />
      {(replies.length > 0 || replying) && (
        <div className="ml-6 mt-2 space-y-2 border-l-2 pl-4">
          {replies.map((r) => <Bubble key={r.id} c={r} files={files} items={items} isNew={isNew(r.id)} people={people} avatarUrls={avatarUrls} />)}
          {replying && <Composer requestId={requestId} visibility={c.visibility} items={items} itemId={c.item_id} parentId={c.id} onPosted={() => { setReplying(false); reload(); }} compact />}
        </div>
      )}
    </div>
  );
}

function Bubble({ c, files, items, isNew, actions, people, avatarUrls }: {
  c: Comment; files: Attachment[]; items: RequestItem[]; isNew: boolean; actions?: React.ReactNode;
  people: ReturnType<typeof useApp>["people"]; avatarUrls: Record<string, string>;
}) {
  const author = people[c.author_id];
  const kind = author?.company_kind;
  const item = items.find((i) => i.id === c.item_id);
  return (
    <div className="flex gap-3">
      <Avatar name={author?.full_name} url={avatarUrls[c.author_id]} company={kind} size={30} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="font-semibold">{author?.full_name ?? "Unknown"}</span>
          <span className={cn("rounded px-1.5 py-px text-[10px] font-semibold", kind === "giraffe" ? "bg-amber-500/10 text-amber-600 dark:text-amber-400" : "bg-electric/10 text-electric")}>
            {kind === "giraffe" ? "Giraffe" : "Probottlers"}
          </span>
          {c.kind !== "comment" && <Badge tone={c.kind === "correction" ? "orange" : c.kind === "challenge" ? "red" : "violet"}>{c.kind}</Badge>}
          {item && <span className="text-muted-foreground">on {item.name}</span>}
          <span className="text-muted-foreground" title={fmtDateTime(c.created_at)}>{timeAgo(c.created_at)}{c.edited_at ? " · edited" : ""}</span>
          {isNew && <span className="h-1.5 w-1.5 rounded-full bg-electric" title="Unread" />}
        </div>
        <div className={cn("mt-1 whitespace-pre-wrap rounded-xl rounded-tl-sm px-3 py-2 text-sm", kind === "giraffe" ? "bg-amber-50 dark:bg-amber-500/5" : "bg-muted/70")}>
          {renderMentions(c.body)}
        </div>
        <AttachmentList files={files.filter((f) => f.comment_id === c.id)} />
        {actions && <div className="mt-1 flex gap-3 text-[11px] text-muted-foreground">{actions}</div>}
      </div>
    </div>
  );
}

function renderMentions(body: string) {
  return body.split(/(@\[[^\]]+\]\([0-9a-f-]{36}\))/g).map((part, i) => {
    const m = part.match(/^@\[([^\]]+)\]\(([0-9a-f-]{36})\)$/);
    return m ? <span key={i} className="rounded bg-electric/10 px-1 font-medium text-electric">@{m[1]}</span> : <span key={i}>{part}</span>;
  });
}

function Composer({ requestId, visibility, items, itemId, parentId, onPosted, compact }: {
  requestId: string; visibility: Visibility; items: RequestItem[]; itemId: string | null; parentId?: string; onPosted: () => void; compact?: boolean;
}) {
  const { me, people } = useApp();
  const [text, setText] = useState("");
  const [kind, setKind] = useState<string>("comment");
  const [forItem, setForItem] = useState(itemId ?? "");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [mention, setMention] = useState<{ q: string; start: number } | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setForItem(itemId ?? ""), [itemId]);

  const candidates = useMemo(() => {
    if (!mention) return [];
    const pool = Object.values(people).filter((p) => p.is_active && p.id !== me.id &&
      (visibility === "shared" || (visibility === "probottlers_internal" ? p.company_kind === "probottlers" : p.company_kind === "giraffe")));
    return pool.filter((p) => p.full_name.toLowerCase().includes(mention.q.toLowerCase())).slice(0, 6);
  }, [mention, people, me.id, visibility]);

  const onChange = (v: string) => {
    setText(v);
    const pos = ta.current?.selectionStart ?? v.length;
    const before = v.slice(0, pos);
    const m = before.match(/@([\w .'-]{0,30})$/);
    setMention(m ? { q: m[1]!, start: pos - m[0].length } : null);
  };
  const pick = (p: { id: string; full_name: string }) => {
    if (!mention) return;
    const pos = ta.current?.selectionStart ?? text.length;
    const token = `@[${p.full_name}](${p.id}) `;
    setText(text.slice(0, mention.start) + token + text.slice(pos));
    setMention(null);
    ta.current?.focus();
  };

  async function post() {
    const body = text.trim();
    if (!body && !files.length) return;
    setBusy(true);
    const sb = supabaseBrowser();
    const mentions = [...body.matchAll(/@\[[^\]]+\]\(([0-9a-f-]{36})\)/g)].map((m) => m[1]);
    const { data, error } = await sb.from("comments").insert({
      request_id: requestId, item_id: forItem || null, parent_id: parentId ?? null, visibility, kind, body: body || "(attachment)",
      mentions, author_id: me.id, company_id: me.company_id,
    }).select("id").single();
    if (error) { setBusy(false); return toast.error(errorMessage(error)); }
    for (const f of files) {
      try {
        const path = requestPath(requestId, f.name);
        await uploadWithProgress(path, f);
        await sb.from("attachments").insert({ request_id: requestId, item_id: forItem || null, kind: "comment_attachment", visibility, storage_path: path,
          file_name: f.name, mime_type: f.type, size_bytes: f.size, comment_id: data.id, uploaded_by: me.id, company_id: me.company_id });
      } catch (e) { toast.error(errorMessage(e)); }
    }
    setText(""); setFiles([]); setKind("comment"); setBusy(false);
    onPosted();
  }

  return (
    <div className={cn("relative", compact ? "" : "border-t bg-surface p-3")}>
      {mention && candidates.length > 0 && (
        <div className="absolute bottom-full left-3 z-20 mb-1 w-64 overflow-hidden rounded-xl border bg-card shadow-lift">
          {candidates.map((p) => (
            <button key={p.id} onMouseDown={(e) => { e.preventDefault(); pick(p); }} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-muted">
              <Avatar size={22} name={p.full_name} company={p.company_kind} />{p.full_name}
              <span className="ml-auto text-[10px] text-muted-foreground">{p.company_kind === "giraffe" ? "Giraffe" : "Probottlers"}</span>
            </button>
          ))}
        </div>
      )}
      <div className="rounded-xl border bg-card focus-within:border-electric focus-within:shadow-glow">
        <textarea ref={ta} rows={compact ? 2 : 3} value={text} onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) post(); }}
          placeholder={parentId ? "Write a reply…" : visibility === "shared" ? "Write to both companies — @ to mention" : "Internal note — @ to mention"}
          className="block w-full resize-none bg-transparent px-3 py-2 text-sm outline-none" />
        {files.length > 0 && <div className="flex flex-wrap gap-1.5 px-3 pb-2">{files.map((f, i) => (
          <span key={i} className="flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[11px]">{f.name}<button onClick={() => setFiles((l) => l.filter((_, j) => j !== i))}>×</button></span>
        ))}</div>}
        <div className="flex items-center gap-2 border-t px-2 py-1.5">
          <label className="cursor-pointer rounded p-1.5 text-muted-foreground hover:bg-muted" title="Attach files">
            <Paperclip className="h-4 w-4" />
            <input type="file" multiple className="hidden" onChange={(e) => { setFiles((l) => [...l, ...Array.from((e.target.files ?? []) as FileList)]); e.target.value = ""; }} />
          </label>
          {!parentId && (
            <>
              <select value={kind} onChange={(e) => setKind(e.target.value)} className="rounded bg-transparent text-xs text-muted-foreground">
                {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
              {items.length > 1 && (
                <select value={forItem} onChange={(e) => setForItem(e.target.value)} className="max-w-[140px] truncate rounded bg-transparent text-xs text-muted-foreground">
                  <option value="">Whole request</option>
                  {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              )}
            </>
          )}
          <span className="ml-auto hidden text-[10px] text-muted-foreground sm:block">⌘↵ to send</span>
          <Button size="sm" loading={busy} disabled={!text.trim() && !files.length} onClick={post}>{parentId ? <CornerDownRight className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}{parentId ? "Reply" : "Send"}</Button>
        </div>
      </div>
    </div>
  );
}
