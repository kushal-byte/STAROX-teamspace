import { useState, useEffect } from "react";
import { useParams } from "react-router-dom";
import { Kanban } from "lucide-react";
import { Badge } from "@/components/ui/badge";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

export default function PublicBoardView() {
  const { token } = useParams<{ token: string }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [board, setBoard] = useState<any>(null);
  const [tasks, setTasks] = useState<any[]>([]);

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetch(`${API_URL}/public/board/${encodeURIComponent(token)}`)
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          setBoard(data.board);
          setTasks(data.tasks || []);
        } else {
          setError(data.error || "Public board not found or made private.");
        }
      })
      .catch(() => setError("Network error loading public board."))
      .finally(() => setLoading(false));
  }, [token]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center text-xs text-muted-foreground">
        Loading public board...
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center text-center p-6 space-y-2">
        <Kanban className="h-10 w-10 text-muted-foreground/60 mb-1" />
        <h2 className="text-sm font-bold text-foreground">Board Unavailable</h2>
        <p className="text-xs text-muted-foreground max-w-sm">{error}</p>
      </div>
    );
  }

  const columns = board?.columns || [
    { name: "To Do", category: "todo" },
    { name: "In Progress", category: "in_progress" },
    { name: "Done", category: "done" },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col overflow-hidden">
      {/* Brand Header */}
      <header className="border-b border-border/50 bg-card/20 px-6 py-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-lg bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400">
            <Kanban className="h-4 w-4" />
          </div>
          <div>
            <h1 className="text-sm font-bold text-foreground">{board?.name || "Public Board"}</h1>
            <span className="text-[10px] text-muted-foreground">Public Read-Only Kanban View</span>
          </div>
        </div>
      </header>

      {/* Columns Board */}
      <main className="flex-1 overflow-x-auto p-6 flex gap-4 items-start">
        {columns.map((col: any, idx: number) => {
          const colTasks = tasks.filter(
            (t) => (t.columnId && t.columnId === col._id) || t.status === col.category
          );
          return (
            <div
              key={idx}
              className="w-72 shrink-0 rounded-xl border border-border/60 bg-card/25 p-3.5 space-y-3 flex flex-col max-h-[calc(100vh-100px)]"
            >
              <div className="flex items-center justify-between pb-2 border-b border-border/40">
                <span className="font-bold text-xs text-foreground">{col.name}</span>
                <Badge variant="outline" className="text-[10px] font-mono">{colTasks.length}</Badge>
              </div>

              <div className="space-y-2.5 overflow-y-auto flex-1 pr-1">
                {colTasks.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground italic py-4 text-center">No tasks</p>
                ) : (
                  colTasks.map((t) => (
                    <div
                      key={t._id}
                      className="p-3 rounded-lg border border-border/60 bg-background/70 space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                        <span className="font-mono">{t.key || t._id.slice(-5)}</span>
                        {t.priority && (
                          <span className="capitalize font-medium">{t.priority}</span>
                        )}
                      </div>
                      <h4 className="text-xs font-semibold text-foreground leading-snug">{t.title}</h4>
                      {t.labels && t.labels.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-1">
                          {t.labels.map((l: string, i: number) => (
                            <span
                              key={i}
                              className="text-[9px] px-1.5 py-0.2 rounded bg-muted/70 text-muted-foreground border border-border/40"
                            >
                              {l}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </main>
    </div>
  );
}

