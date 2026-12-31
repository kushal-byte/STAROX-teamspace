import { Plus, Award } from "lucide-react";

interface EmptyBoardStateProps {
  onCreateTask: () => void;
}

export default function EmptyBoardState({ onCreateTask }: EmptyBoardStateProps) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-center px-6">
      <div className="p-3 rounded-2xl bg-primary/10 border border-primary/20">
        <Award className="h-6 w-6 text-primary" />
      </div>
      <h2 className="text-sm font-bold text-foreground">No work in this sprint yet.</h2>
      <p className="text-xs text-muted-foreground max-w-sm leading-relaxed">
        Create your first task to start planning.
      </p>
      <div className="flex items-center gap-2 mt-1">
        <button onClick={onCreateTask} className="flex items-center gap-1.5 rounded-lg bg-primary hover:bg-primary/90 px-4 py-2 text-xs font-medium text-primary-foreground transition-all">
          <Plus className="h-3.5 w-3.5" /> Create task
        </button>
      </div>
    </div>
  );
}
