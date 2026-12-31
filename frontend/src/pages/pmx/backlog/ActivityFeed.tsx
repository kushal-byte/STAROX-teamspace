import { useEffect, useState } from "react";
import { getPmxHeaders } from "@/lib/pmxStore";
import { Loader2 } from "lucide-react";
import { formatRelativeTime } from "./utils";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

interface ActivityEntry {
  _id: string;
  action: string;
  details: string;
  createdAt: string;
}

export default function ActivityFeed({ taskId }: { taskId: string }) {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const headers = await getPmxHeaders();
        const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/activity`, { headers });
        const json = await res.json();
        if (!cancelled && json.success) setEntries(json.data || []);
      } catch {
        /* leave empty */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  if (loading) {
    return (
      <div className="py-6 flex items-center justify-center">
        <Loader2 className="h-4 w-4 text-muted-foreground animate-spin" />
      </div>
    );
  }

  if (entries.length === 0) {
    return <p className="text-[11.5px] text-muted-foreground">No activity yet.</p>;
  }

  return (
    <div className="space-y-2.5">
      {entries.map((e) => (
        <p key={e._id} className="text-[11.5px] text-foreground/80">
          {e.details} <span className="text-muted-foreground/60">· {formatRelativeTime(e.createdAt)}</span>
        </p>
      ))}
    </div>
  );
}
