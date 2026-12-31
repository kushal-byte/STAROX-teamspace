import { useState, useEffect } from "react";
import { Kanban, ChevronDown, Plus, Trash2, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore, type PmxBoard } from "@/lib/pmxStore";

interface BoardSwitcherProps {
  activeBoardId: string | null;
  onSelectBoard: (board: PmxBoard | null) => void;
}

export default function BoardSwitcher({ activeBoardId, onSelectBoard }: BoardSwitcherProps) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [boardName, setBoardName] = useState("");
  const [query, setQuery] = useState("");
  const [swimlaneType, setSwimlaneType] = useState<NonNullable<PmxBoard["swimlaneType"]>>("none");

  const { boards, savedFilters, fetchBoards, createBoard, deleteBoard } = usePmxStore();

  useEffect(() => {
    fetchBoards();
  }, [fetchBoards]);

  const activeBoard = boards.find((b) => b._id === activeBoardId);

  const handleCreate = async () => {
    if (!boardName.trim()) return;
    const newBoard = await createBoard({
      name: boardName.trim(),
      query: query.trim() || undefined,
      swimlaneType,
    });
    if (newBoard) {
      onSelectBoard(newBoard);
    }
    setBoardName("");
    setQuery("");
    setModalOpen(false);
  };

  return (
    <div className="relative inline-block text-left">
      <div className="flex items-center gap-1.5">
        <button
          onClick={() => setDropdownOpen(!dropdownOpen)}
          className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-border/50 bg-card/60 hover:bg-card hover:border-sky-500/40 text-foreground transition-all text-xs font-semibold"
        >
          <Kanban className="h-3.5 w-3.5 text-sky-400 shrink-0" />
          <span className="truncate max-w-[160px]">{activeBoard ? activeBoard.name : "Default Board"}</span>
          <ChevronDown className="h-3 w-3 text-muted-foreground/60 shrink-0" />
        </button>
      </div>

      {dropdownOpen && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setDropdownOpen(false)} />
          <div className="absolute left-0 top-full mt-1.5 w-60 rounded-xl border border-border/70 bg-card p-1.5 shadow-2xl z-50">
            <div className="px-2 py-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
              Workspace Boards
            </div>

            <button
              onClick={() => {
                onSelectBoard(null);
                setDropdownOpen(false);
              }}
              className={cn(
                "w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors text-left",
                activeBoardId === null ? "bg-sky-500/10 text-sky-400 font-medium" : "text-foreground hover:bg-muted/40"
              )}
            >
              <div className="flex items-center gap-2">
                <Kanban className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Default Board</span>
              </div>
              {activeBoardId === null && <Check className="h-3.5 w-3.5 text-sky-400" />}
            </button>

            {boards.map((b) => (
              <div
                key={b._id}
                className={cn(
                  "group/item w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs transition-colors",
                  activeBoardId === b._id ? "bg-sky-500/10 text-sky-400 font-medium" : "text-foreground hover:bg-muted/40"
                )}
              >
                <button
                  onClick={() => {
                    onSelectBoard(b);
                    setDropdownOpen(false);
                  }}
                  className="flex-1 text-left truncate flex items-center gap-2"
                >
                  <Kanban className="h-3.5 w-3.5 text-sky-400/70 shrink-0" />
                  <span className="truncate">{b.name}</span>
                </button>
                <div className="flex items-center gap-1">
                  {activeBoardId === b._id && <Check className="h-3.5 w-3.5 text-sky-400 shrink-0" />}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteBoard(b._id);
                      if (activeBoardId === b._id) onSelectBoard(null);
                    }}
                    className="opacity-0 group-hover/item:opacity-100 p-1 text-muted-foreground hover:text-red-400 transition-opacity"
                    title="Delete board"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}

            <div className="mt-1 pt-1 border-t border-border/30">
              <button
                onClick={() => {
                  setDropdownOpen(false);
                  setModalOpen(true);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-sky-400 hover:text-sky-300 hover:bg-sky-500/10 transition-colors font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Board</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* Create Board Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-xl border border-border/70 bg-card p-4 shadow-2xl">
            <h3 className="text-[13px] font-semibold text-foreground mb-1">Create New Board</h3>
            <p className="text-[11px] text-muted-foreground mb-4">
              Create a custom board scoped to a query or saved filter with custom swimlanes.
            </p>

            <div className="space-y-3 mb-5">
              <div>
                <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Board Name</label>
                <input
                  type="text"
                  placeholder="e.g. Frontend Workstream, Bugs & Escalations"
                  value={boardName}
                  onChange={(e) => setBoardName(e.target.value)}
                  className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-[12px] text-foreground outline-none focus:border-sky-500/50"
                />
              </div>

              <div>
                <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Filter Query (Optional)</label>
                <input
                  type="text"
                  placeholder="e.g. type = bug OR priority in (high, highest)"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-[12px] text-foreground outline-none font-mono focus:border-sky-500/50"
                />
                {savedFilters.length > 0 && (
                  <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                    <span className="text-[10px] text-muted-foreground">Or pick saved:</span>
                    {savedFilters.slice(0, 3).map((f) => (
                      <button
                        key={f._id}
                        type="button"
                        onClick={() => setQuery(f.query)}
                        className="text-[9.5px] px-1.5 py-0.5 rounded bg-muted/40 hover:bg-muted/70 text-foreground/80 font-mono"
                      >
                        {f.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Default Swimlane</label>
                <select
                  value={swimlaneType}
                  onChange={(e) => setSwimlaneType(e.target.value as NonNullable<PmxBoard["swimlaneType"]>)}
                  className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-[12px] text-foreground outline-none"
                >
                  <option value="none">Status columns only (No swimlanes)</option>
                  <option value="assignee">Assignee swimlanes</option>
                  <option value="epic">Epic swimlanes</option>
                  <option value="priority">Priority swimlanes</option>
                  <option value="team">Team swimlanes</option>
                  <option value="label">Label swimlanes</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setModalOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-border/50 text-[11px] text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                onClick={handleCreate}
                disabled={!boardName.trim()}
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-black font-semibold text-[11px] transition-colors"
              >
                Create Board
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
