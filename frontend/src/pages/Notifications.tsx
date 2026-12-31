/** Every notification from the current workspace: the same list as the bell. */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Bell, CheckCheck, Loader2 } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { cn } from "@/lib/utils";

function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

export default function Notifications() {
  const navigate = useNavigate();
  const { projectId, notifications, notificationsUnreadCount, fetchNotifications, markNotificationRead, markAllNotificationsRead } = usePmxStore();
  const [loading, setLoading] = useState(true);
  const [unreadOnly, setUnreadOnly] = useState(false);

  useEffect(() => {
    let alive = true;
    void fetchNotifications().finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [projectId, fetchNotifications]);

  const shown = unreadOnly ? notifications.filter((n) => !n.read) : notifications;

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="mb-4 inline-flex items-center gap-2 rounded-xl border border-border/60 bg-card/50 px-3 py-2 text-xs font-medium text-foreground/85 transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Go back
      </button>
      <h1 className="font-display text-2xl font-bold text-foreground">Notifications</h1>

      <div className="mb-4 mt-5 flex flex-wrap items-center gap-2">
        {[false, true].map((unread) => (
          <button
            key={String(unread)}
            type="button"
            aria-pressed={unreadOnly === unread}
            onClick={() => setUnreadOnly(unread)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
              unreadOnly === unread ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
            )}
          >
            {unread ? `Unread (${notificationsUnreadCount})` : "All"}
          </button>
        ))}
        {notificationsUnreadCount > 0 && (
          <button type="button" onClick={() => void markAllNotificationsRead()} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground">
            <CheckCheck className="h-4 w-4" /> Mark all read
          </button>
        )}
      </div>

      {loading && notifications.length === 0 ? (
        <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
      ) : shown.length === 0 ? (
        <div className="py-16 text-center">
          <Bell className="mx-auto mb-3 h-8 w-8 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">You're all caught up.</p>
        </div>
      ) : (
        <ul className="divide-y divide-border/40 overflow-hidden rounded-2xl border border-border/50 bg-card/40">
          {shown.map((n) => (
            <li key={n._id}>
              <button
                type="button"
                onClick={() => {
                  if (!n.read) void markNotificationRead(n._id);
                  if (n.link) navigate(n.link);
                }}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40"
              >
                <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.read ? "bg-transparent" : "bg-primary")} />
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[13.5px]", n.read ? "text-foreground/80" : "font-medium text-foreground")}>
                    {n.title}{!n.read && <span className="sr-only"> (unread)</span>}
                  </span>
                  {n.body && <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{n.body}</span>}
                </span>
                <span className="shrink-0 text-[12px] text-muted-foreground">{timeAgo(n.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
