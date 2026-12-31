import { useState } from "react";
import { useAuthStore } from "@/lib/authStore";
import { Loader2, Trash2 } from "lucide-react";
import type { PmxTaskComment, PmxWorkspaceMember } from "@/lib/pmxStore";
import { formatRelativeTime } from "./utils";

interface CommentsPanelProps {
  comments: PmxTaskComment[];
  members: PmxWorkspaceMember[];
  onAdd: (content: string) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
}

export default function CommentsPanel({ comments, members, onAdd, onDelete }: CommentsPanelProps) {
  const { user } = useAuthStore();
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    await onAdd(trimmed);
    setSubmitting(false);
    setText("");
  };

  const nameFor = (author: string) => (author === user?.uid ? "You" : members.find((m) => m.userId === author)?.name || "Member");

  return (
    <div className="space-y-3">
      {comments.length === 0 ? (
        <p className="text-[11.5px] text-muted-foreground">No comments yet.</p>
      ) : (
        <div className="space-y-3">
          {[...comments].reverse().map((c) => (
            <div key={c.id} className="group flex items-start gap-2">
              <div className="h-6 w-6 rounded-full bg-sky-500/15 border border-sky-500/25 flex items-center justify-center shrink-0 text-[9px] font-bold text-sky-400 mt-0.5">
                {nameFor(c.author)[0]?.toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] text-foreground/90">
                  <span className="font-medium">{nameFor(c.author)}</span>{" "}
                  <span className="text-muted-foreground/60">· {formatRelativeTime(c.createdAt)}</span>
                </p>
                <p className="text-[12px] text-foreground/80 leading-relaxed mt-0.5 whitespace-pre-wrap">{c.content}</p>
              </div>
              {c.author === user?.uid && (
                <button
                  onClick={() => onDelete(c.id)}
                  className="opacity-0 group-hover:opacity-100 touch-reveal p-1 rounded text-muted-foreground/50 hover:text-red-400 transition-all shrink-0"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-start gap-2 pt-1">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
          placeholder="Add a comment…"
          rows={2}
          className="flex-1 bg-background border border-border/50 focus:border-sky-500/40 rounded-lg px-2.5 py-2 text-[12px] text-foreground placeholder:text-muted-foreground outline-none resize-none"
        />
        <button
          onClick={submit}
          disabled={!text.trim() || submitting}
          className="px-3 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-[11px] font-semibold text-black transition-colors shrink-0"
        >
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Post"}
        </button>
      </div>
    </div>
  );
}
