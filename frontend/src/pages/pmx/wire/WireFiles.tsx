import { useEffect, useState } from "react";
import { usePmxStore } from "@/lib/pmxStore";
import { FileText, Image as ImageIcon, Video, Link2, FolderOpen } from "lucide-react";
import { fetchWorkspaceFiles, fetchRecentLinks } from "./api";
import { formatRelativeTime } from "../sources/utils";

type Filter = "all" | "images" | "documents" | "videos" | "links";

function fileIconFor(fileType: string) {
  if (fileType.startsWith("image/")) return ImageIcon;
  if (fileType.startsWith("video/")) return Video;
  return FileText;
}
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
function fileKind(fileType: string): "images" | "videos" | "documents" {
  if (fileType.startsWith("image/")) return "images";
  if (fileType.startsWith("video/")) return "videos";
  return "documents";
}

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: "all", label: "All" },
  { id: "images", label: "Images" },
  { id: "documents", label: "Documents" },
  { id: "videos", label: "Videos" },
  { id: "links", label: "Links" },
];

export default function WireFiles() {
  const projectId = usePmxStore((s) => s.projectId);
  const members = usePmxStore((s) => s.members);
  const [fileMessages, setFileMessages] = useState<any[] | null>(null);
  const [linkMessages, setLinkMessages] = useState<any[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    if (!projectId) return;
    setFileMessages(null);
    setLinkMessages(null);
    fetchWorkspaceFiles(projectId).then((json) => json.success && setFileMessages(json.data));
    fetchRecentLinks(projectId).then((json) => json.success && setLinkMessages(json.data));
  }, [projectId]);

  const memberName = (userId: string) => members.find((m) => m.userId === userId)?.name || "Unknown";

  const fileRows = (fileMessages || []).flatMap((m) =>
    m.attachments.map((a: any) => ({ ...a, senderId: m.senderId, createdAt: m.createdAt, conversationName: m.conversationName, conversationType: m.conversationType, kind: fileKind(a.fileType) }))
  );
  const linkRows = (linkMessages || []).flatMap((m) => m.links.map((l: any) => ({ ...l, senderId: m.senderId, createdAt: m.createdAt, conversationName: m.conversationName })));

  const loading = fileMessages === null || linkMessages === null;
  const showFiles = filter === "all" || filter !== "links";
  const showLinks = filter === "all" || filter === "links";
  const filteredFiles = filter === "all" || filter === "links" ? fileRows : fileRows.filter((f) => f.kind === filter);

  const isEmpty = !loading && (!showFiles || filteredFiles.length === 0) && (!showLinks || linkRows.length === 0);

  return (
    <div className="h-full overflow-y-auto">
      <div className="max-w-3xl mx-auto px-6 py-6">
        <h1 className="text-lg font-bold text-foreground">Files</h1>
        <p className="text-[12.5px] text-muted-foreground mt-0.5">Everything shared across Wire conversations.</p>

        <div className="flex items-center gap-1 mt-4 mb-4">
          {FILTERS.map((f) => (
            <button key={f.id} onClick={() => setFilter(f.id)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors border ${filter === f.id ? "bg-sky-500/10 text-sky-400 border-sky-500/20" : "text-muted-foreground hover:text-foreground border-transparent"}`}>
              {f.label}
            </button>
          ))}
        </div>

        {loading ? (
          <p className="text-[12.5px] text-muted-foreground py-8 text-center">Loading…</p>
        ) : isEmpty ? (
          <div className="text-center py-14">
            <FolderOpen className="h-6 w-6 text-muted-foreground/30 mx-auto mb-2" />
            <p className="text-[13px] text-foreground/80 font-medium">Nothing shared yet</p>
            <p className="text-[12px] text-muted-foreground mt-0.5">Files and links shared in Wire will show up here.</p>
          </div>
        ) : (
          <div className="space-y-0.5">
            {showFiles && filteredFiles.map((f) => {
              const Icon = fileIconFor(f.fileType);
              return (
                <a key={f.id} href={f.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg px-2.5 py-2.5 hover:bg-muted/15 transition-colors">
                  <Icon className="h-4 w-4 text-muted-foreground/60 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] text-foreground/85 truncate">{f.filename}</p>
                    <p className="text-[10.5px] text-muted-foreground/60">{memberName(f.senderId)} · {f.conversationName ? `#${f.conversationName}` : "DM"} · {formatSize(f.size)}</p>
                  </div>
                  <span className="text-[10.5px] text-muted-foreground/50 shrink-0">{formatRelativeTime(f.createdAt)}</span>
                </a>
              );
            })}
            {showLinks && linkRows.map((l) => (
              <a key={l.id} href={l.url} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg px-2.5 py-2.5 hover:bg-muted/15 transition-colors">
                <Link2 className="h-4 w-4 text-muted-foreground/60 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] text-foreground/85 truncate">{l.title || l.domain || l.url}</p>
                  <p className="text-[10.5px] text-muted-foreground/60">{memberName(l.senderId)} · {l.conversationName ? `#${l.conversationName}` : "DM"}</p>
                </div>
                <span className="text-[10.5px] text-muted-foreground/50 shrink-0">{formatRelativeTime(l.createdAt)}</span>
              </a>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
