import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, Check } from "lucide-react";
import { usePmxStore } from "@/lib/pmxStore";
import { startVisiblePoll } from "@/lib/visiblePoll";

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// Polled, not a live socket — no server-push channel exists for
// notifications yet (unlike Wire's socket). Same interval convention as
// Wire's unread badge poll in Sidebar.tsx.
export default function NotificationBell() {
  const { projectId, notifications, notificationsUnreadCount, fetchNotifications, markNotificationRead, markAllNotificationsRead } = usePmxStore();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (!projectId) return;
    return startVisiblePoll(() => { void fetchNotifications(); }, 30000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative flex items-center justify-center h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
        aria-label="Notifications"
      >
        <Bell className="h-4 w-4" />
        {notificationsUnreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 h-4 min-w-4 px-1 rounded-full bg-sky-500 text-[9px] font-bold text-black flex items-center justify-center">
            {notificationsUnreadCount > 9 ? "9+" : notificationsUnreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.97 }}
            transition={{ duration: 0.12 }}
            className="absolute right-0 top-full mt-2 w-80 max-h-96 overflow-hidden rounded-xl border border-border bg-popover/95 backdrop-blur-xl shadow-2xl z-50 flex flex-col"
          >
            <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border/50">
              <span className="text-xs font-semibold text-foreground">Notifications</span>
              {notificationsUnreadCount > 0 && (
                <button onClick={() => markAllNotificationsRead()} className="flex items-center gap-1 text-[11px] text-sky-400 hover:text-sky-300 transition-colors">
                  <Check className="h-3 w-3" /> Mark all read
                </button>
              )}
            </div>
            <div className="overflow-y-auto flex-1">
              {notifications.length === 0 ? (
                <p className="text-[12.5px] text-muted-foreground text-center py-8">You're all caught up.</p>
              ) : (
                notifications.map((n) => (
                  <button
                    key={n._id}
                    onClick={() => {
                      if (!n.read) markNotificationRead(n._id);
                      setOpen(false);
                      if (n.link) navigate(n.link);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 border-b border-border/20 last:border-0 hover:bg-muted/40 transition-colors ${!n.read ? "bg-sky-500/[0.04]" : ""}`}
                  >
                    <div className="flex items-start gap-2">
                      {!n.read && <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0" />}
                      <div className="min-w-0 flex-1">
                        <p className="text-[12.5px] font-medium text-foreground truncate">{n.title}</p>
                        {n.body && <p className="text-[11.5px] text-muted-foreground truncate mt-0.5">{n.body}</p>}
                        <p className="text-[10.5px] text-muted-foreground/60 mt-1">{timeAgo(n.createdAt)}</p>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
