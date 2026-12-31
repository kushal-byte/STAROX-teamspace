import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { usePmxStore } from "@/lib/pmxStore";
import { X, Search, Hash, FileText } from "lucide-react";
import { searchWire } from "./api";

const DEBOUNCE_MS = 300;

export function SearchPanel({ onClose }: { onClose: () => void }) {
  const projectId = usePmxStore((s) => s.projectId);
  const members = usePmxStore((s) => s.members);
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<any[] | null>(null);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSeq = useRef(0);

  const memberName = (userId: string) => members.find((m) => m.userId === userId)?.name || "Unknown";

  useEffect(() => () => { if (debounceRef.current) clearTimeout(debounceRef.current); }, []);

  const onChange = (query: string) => {
    setQ(query);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (!query.trim() || !projectId) { setResults(null); setLoading(false); return; }
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      const seq = ++requestSeq.current;
      const json = await searchWire(projectId, query.trim());
      // A newer keystroke may have started a request after this one — if
      // so, its result (not this stale one) should win. "onbo" resolving
      // after "onboard" must never clobber the newer results.
      if (seq !== requestSeq.current) return;
      setLoading(false);
      if (json.success) setResults(json.data);
    }, DEBOUNCE_MS);
  };

  const openResult = (r: any) => {
    const conv = r.conversation;
    const path = conv.type === "channel" ? `/pmx/wire/channel/${conv._id}` : `/pmx/wire/${conv.type}/${conv._id}`;
    navigate(path, { state: { highlightMessageId: r.message._id } });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 backdrop-blur-sm pt-24" onClick={onClose}>
      <div className="w-full max-w-lg bg-card border border-border rounded-xl overflow-hidden max-h-[70vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="shrink-0 flex items-center gap-2 border-b border-border/50 px-4 py-3">
          <Search className="h-4 w-4 text-muted-foreground/60 shrink-0" />
          <input
            autoFocus
            value={q}
            onChange={(e) => onChange(e.target.value)}
            placeholder='Search Wire — try "in:product" or "from:robert"'
            className="flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground/50"
          />
          <button onClick={onClose} aria-label="Close search" className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {loading && <p className="text-[12px] text-muted-foreground text-center py-6">Searching…</p>}
          {!loading && results !== null && results.length === 0 && <p className="text-[12px] text-muted-foreground text-center py-6">No messages match "{q}".</p>}
          {!loading && results?.map((r) => (
            <button key={r.message._id} onClick={() => openResult(r)}
              className="flex w-full flex-col gap-0.5 rounded-lg px-3 py-2 text-left hover:bg-muted/20 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500/50">
              <div className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground/70">
                <Hash className="h-3 w-3" />
                <span>{r.conversation?.type === "channel" ? r.conversation.name : "Direct message"}</span>
                <span>·</span>
                <span className="font-medium text-foreground/70">{memberName(r.message.senderId)}</span>
                <span>·</span>
                <span>{new Date(r.message.createdAt).toLocaleDateString()}</span>
              </div>
              <p className="text-[12.5px] text-foreground/85 truncate">{r.message.body || (r.message.attachments?.length ? <FileText className="h-3.5 w-3.5 inline" /> : "")}</p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
