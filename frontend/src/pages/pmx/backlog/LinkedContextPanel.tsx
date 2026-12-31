import { useEffect, useState } from "react";
import { ExternalLink, FileText, MessageSquare, Plus, X } from "lucide-react";
import { usePmxStore, getPmxHeaders, type PmxExecutionTask } from "@/lib/pmxStore";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

interface LinkedConvo { _id: string; name: string }

// Pull requests, commits and Wire chats tied to this task. Reads the PR links
// off the already-loaded task and fetches the linked chats once.
export default function LinkedContextPanel({ task }: { task: PmxExecutionTask }) {
  const { projectId } = usePmxStore();
  const [wireConvos, setWireConvos] = useState<LinkedConvo[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    (async () => {
      try {
        const headers = await getPmxHeaders();
        const res = await fetch(`${API_URL}/pmx/tasks/${task._id}/linked-context`, { headers });
        const json = await res.json();
        if (cancelled) return;
        if (json.success) {
          setWireConvos(json.data.wireConversations || []);
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [task._id]);

  const hasDev = task.linkedPrUrls.length > 0 || task.linkedCommitShas.length > 0 || task.linkedBranchNames.length > 0;
  const hasAnything = hasDev || wireConvos.length > 0 || loaded;

  if (!hasAnything) return null;

  return (
    <div className="space-y-3">
      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Linked context</p>

      {hasDev && (
        <Section icon={<FileText className="h-3.5 w-3.5" />} label="Development">
          <div className="space-y-1">
            {task.linkedPrUrls.map((url) => (
              <a key={url} href={url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-[12px] text-sky-400 hover:text-sky-300 truncate">
                <ExternalLink className="h-3 w-3 shrink-0" /> <span className="truncate">{url}</span>
              </a>
            ))}
            {task.linkedCommitShas.map((sha) => (
              <p key={sha} className="text-[11.5px] font-mono text-muted-foreground">{sha.slice(0, 10)}</p>
            ))}
            {task.linkedBranchNames.map((b) => (
              <p key={b} className="text-[11.5px] font-mono text-muted-foreground">{b}</p>
            ))}
          </div>
        </Section>
      )}

      <AttachableSection
        icon={<MessageSquare className="h-3.5 w-3.5" />}
        label="Wire"
        items={wireConvos.map((c) => ({ id: c._id, label: c.name || "Conversation" }))}
        emptyLabel="No Wire conversations linked"
        kind="wireConversationId"
        taskId={task._id}
        projectId={projectId}
        onLinked={(id, label) => setWireConvos((prev) => [...prev, { _id: id, name: label }])}
        onUnlinked={(id) => setWireConvos((prev) => prev.filter((c) => c._id !== id))}
        fetchOptions={async () => {
          const headers = await getPmxHeaders();
          const res = await fetch(`${API_URL}/pmx/wire/projects/${projectId}/conversations`, { headers });
          const json = await res.json();
          return json.success ? (json.data || []).map((c: any) => ({ id: c._id, label: c.name || (c.type === "dm" ? "Direct message" : "Conversation") })) : [];
        }}
      />
    </div>
  );
}

function Section({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border/30 bg-card/5 px-3 py-2.5">
      <p className="text-[10px] text-muted-foreground/70 uppercase tracking-wider font-semibold mb-1.5 flex items-center gap-1.5">
        {icon} {label}
      </p>
      {children}
    </div>
  );
}

function AttachableSection({
  icon, label, items, emptyLabel, kind, taskId, projectId, onLinked, onUnlinked, fetchOptions,
}: {
  icon: React.ReactNode;
  label: string;
  items: { id: string; label: string }[];
  emptyLabel: string;
  kind: "wireConversationId";
  taskId: string;
  projectId: string;
  onLinked: (id: string, label: string) => void;
  onUnlinked: (id: string) => void;
  fetchOptions: () => Promise<{ id: string; label: string }[]>;
}) {
  const [picking, setPicking] = useState(false);
  const [options, setOptions] = useState<{ id: string; label: string }[] | null>(null);

  const openPicker = async () => {
    setPicking(true);
    if (!options) setOptions(await fetchOptions());
  };

  const attach = async (id: string, itemLabel: string) => {
    setPicking(false);
    const headers = await getPmxHeaders();
    await fetch(`${API_URL}/pmx/projects/${projectId}/development/links`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, [kind]: id }),
    });
    onLinked(id, itemLabel);
  };

  const detach = async (id: string) => {
    const headers = await getPmxHeaders();
    await fetch(`${API_URL}/pmx/projects/${projectId}/development/links`, {
      method: "DELETE",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ taskId, [kind]: id }),
    });
    onUnlinked(id);
  };

  const linkedIds = new Set(items.map((i) => i.id));
  const attachable = (options || []).filter((o) => !linkedIds.has(o.id));

  return (
    <Section
      icon={icon}
      label={label}
      children={
        <div className="space-y-1">
          {items.length === 0 && <p className="text-[11.5px] text-muted-foreground/60 italic">{emptyLabel}</p>}
          {items.map((i) => (
            <div key={i.id} className="flex items-center justify-between gap-2 group">
              <span className="text-[12px] text-foreground/85 truncate">{i.label}</span>
              <button onClick={() => detach(i.id)} className="opacity-0 group-hover:opacity-100 touch-reveal p-0.5 rounded text-muted-foreground hover:text-red-400 transition-opacity">
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}

          {picking ? (
            <div className="relative mt-1">
              {attachable.length === 0 && options !== null && (
                <p className="text-[11px] text-muted-foreground/60 italic">Nothing else to attach</p>
              )}
              <div className="max-h-32 overflow-y-auto rounded-md border border-border/30 bg-popover">
                {attachable.map((o) => (
                  <button
                    key={o.id}
                    onClick={() => attach(o.id, o.label)}
                    className="w-full text-left px-2 py-1.5 text-[12px] text-popover-foreground hover:bg-muted/40 truncate"
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <button onClick={() => setPicking(false)} className="text-[10px] text-muted-foreground mt-1">Cancel</button>
            </div>
          ) : (
            <button onClick={openPicker} className="flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300 mt-0.5">
              <Plus className="h-3 w-3" /> Attach
            </button>
          )}
        </div>
      }
    />
  );
}
