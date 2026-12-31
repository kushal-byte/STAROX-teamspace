import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Pin } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { useWireStore, type WireMessage } from "./wireStore";
import { fetchPins } from "./wireExtras";
import { formatRelativeTime } from "../sources/utils";

/** Header button: the conversation's pinned messages; click one to jump to it. */
export function PinsButton({ conversationId, basePath }: { conversationId: string; basePath: string }) {
  const [open, setOpen] = useState(false);
  const [pins, setPins] = useState<WireMessage[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const members = usePmxStore((s) => s.members);
  // Count from the loaded messages so it updates the moment someone pins.
  const loadedPinned = useWireStore((s) => (s.messagesByConversation[conversationId] || []).filter((m) => m.pinnedAt).length);

  useEffect(() => {
    if (!open) return;
    fetchPins(conversationId).then((json) => setPins(json?.success ? json.data : []));
    const onClick = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open, conversationId, loadedPinned]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        title="Pinned messages"
        aria-label="Pinned messages"
        className="flex items-center gap-1 p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/30 transition-colors"
      >
        <Pin className="h-3.5 w-3.5" />
        {loadedPinned > 0 && <span className="text-[10.5px] tabular-nums">{loadedPinned}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 w-80 max-h-96 overflow-y-auto rounded-lg border border-border bg-popover shadow-xl py-1 z-30">
          <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground/80">Pinned</p>
          {pins === null ? (
            <p className="px-3 py-3 text-[12px] text-muted-foreground">Loading…</p>
          ) : pins.length === 0 ? (
            <p className="px-3 py-3 text-[12px] text-muted-foreground">Nothing pinned yet. Hover a message, open ⋯, then Pin to conversation.</p>
          ) : (
            pins.map((m) => (
              <button
                key={m._id}
                onClick={() => { setOpen(false); navigate(`${basePath}?m=${m._id}`); }}
                className="block w-full px-3 py-2 text-left hover:bg-muted/40 transition-colors"
              >
                <p className="text-[11px] text-muted-foreground">
                  <span className="font-medium text-foreground/85">{members.find((x) => x.userId === m.senderId)?.name || "Someone"}</span>
                  {" · "}{formatRelativeTime(m.createdAt)}
                </p>
                <p className="text-[12.5px] text-foreground/90 line-clamp-2">{m.body || (m.attachments.length ? "Attachment" : "Card")}</p>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
