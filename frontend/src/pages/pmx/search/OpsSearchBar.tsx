import { useState, useEffect } from "react";
import { Search, SlidersHorizontal, Bookmark, BookmarkPlus, X, HelpCircle, Trash2, Globe, Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore } from "@/lib/pmxStore";

interface OpsSearchBarProps {
  value: string;
  onChange: (query: string) => void;
  onSearch?: (query: string) => void;
  placeholder?: string;
  className?: string;
  /** Show the query builder, saved filters and syntax help. */
  advanced?: boolean;
}

interface FilterRule {
  field: string;
  op: string;
  val: string;
}

const COMMON_FIELDS = [
  { value: "status", label: "Status" },
  { value: "priority", label: "Priority" },
  { value: "issueType", label: "Issue Type" },
  { value: "assignee", label: "Assignee" },
  { value: "sprint", label: "Sprint" },
  { value: "storyPoints", label: "Story Points" },
  { value: "dueDate", label: "Due Date" },
];

const OPERATORS = [
  { value: "=", label: "equals (=)" },
  { value: "!=", label: "not equals (!=)" },
  { value: ">", label: "greater than (>)" },
  { value: "<", label: "less than (<)" },
  { value: "~", label: "contains (~)" },
  { value: "in", label: "in list (in)" },
];

export default function OpsSearchBar({
  value,
  onChange,
  onSearch,
  placeholder = "Search or query (e.g. status != Done AND sprint in openSprints())...",
  className,
  advanced = true,
}: OpsSearchBarProps) {
  const [showBuilder, setShowBuilder] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showSavedModal, setShowSavedModal] = useState(false);
  const [filterName, setFilterName] = useState("");
  const [isShared, setIsShared] = useState(false);

  // Visual builder state
  const [rules, setRules] = useState<FilterRule[]>([
    { field: "status", op: "!=", val: "done" },
  ]);
  const [conjunction, setConjunction] = useState<"AND" | "OR">("AND");
  const [orderByField, setOrderByField] = useState("priority");
  const [orderDir, setOrderDir] = useState<"ASC" | "DESC">("DESC");

  const { savedFilters, fetchSavedFilters, createSavedFilter, deleteSavedFilter } = usePmxStore();

  useEffect(() => {
    fetchSavedFilters();
  }, [fetchSavedFilters]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      onSearch?.(value);
    }
  };

  const applyVisualBuilder = () => {
    const validRules = rules.filter((r) => r.field && r.op && r.val.trim());
    if (validRules.length === 0) {
      onChange("");
      setShowBuilder(false);
      return;
    }

    const clauses = validRules.map((r) => {
      let formattedVal = r.val.trim();
      if (formattedVal.startsWith("(") && formattedVal.endsWith(")")) {
        // e.g. openSprints() or (a, b)
      } else if (!formattedVal.includes(" ") && !formattedVal.includes(",") && isNaN(Number(formattedVal)) && !formattedVal.endsWith("()")) {
        formattedVal = `"${formattedVal}"`;
      }
      return `${r.field} ${r.op} ${formattedVal}`;
    });

    let q = clauses.join(` ${conjunction} `);
    if (orderByField) {
      q += ` ORDER BY ${orderByField} ${orderDir}`;
    }
    onChange(q);
    setShowBuilder(false);
    onSearch?.(q);
  };

  const handleSaveFilter = async () => {
    if (!filterName.trim() || !value.trim()) return;
    await createSavedFilter({
      name: filterName.trim(),
      query: value.trim(),
      isShared,
    });
    setFilterName("");
    setShowSavedModal(false);
  };

  return (
    <div className={cn("relative flex items-center gap-1.5 w-full", className)}>
      {/* Search Input Bar */}
      <div className="relative flex-1 min-w-[220px] flex items-center">
        <Search className="absolute left-2.5 h-3.5 w-3.5 text-muted-foreground/60 pointer-events-none" />
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full h-8 pl-8 pr-16 bg-background border border-border/50 focus:border-sky-500/50 rounded-lg text-[12px] text-foreground outline-none font-mono placeholder:font-sans placeholder:text-muted-foreground/50 transition-colors"
        />
        {value && (
          <button
            onClick={() => {
              onChange("");
              onSearch?.("");
            }}
            className="absolute right-8 p-1 text-muted-foreground/60 hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </button>
        )}
        {advanced && <button
          onClick={() => setShowHelp(!showHelp)}
          className="absolute right-2 p-1 text-muted-foreground/50 hover:text-sky-400"
          title="Query Syntax Guide"
        >
          <HelpCircle className="h-3.5 w-3.5" />
        </button>}
      </div>

      {advanced && (<>
      {/* Visual Builder Toggle */}
      <button
        onClick={() => setShowBuilder(!showBuilder)}
        className={cn(
          "h-8 px-2.5 flex items-center gap-1.5 rounded-lg border text-[11px] font-medium transition-colors shrink-0",
          showBuilder
            ? "bg-sky-500/20 border-sky-500/40 text-sky-400"
            : "bg-muted/30 border-border/50 text-muted-foreground hover:text-foreground hover:bg-muted/50"
        )}
        title="Visual Query Builder"
      >
        <SlidersHorizontal className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Builder</span>
      </button>

      {/* Saved Filters Dropdown */}
      <div className="relative group/filters">
        <button
          className="h-8 px-2.5 flex items-center gap-1.5 rounded-lg border border-border/50 bg-muted/30 hover:bg-muted/50 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors shrink-0"
          title="Saved Filters"
        >
          <Bookmark className="h-3.5 w-3.5 text-sky-400" />
          <span className="hidden sm:inline">Saved Filters</span>
          {savedFilters.length > 0 && (
            <span className="px-1 py-0.2 rounded-full bg-sky-500/20 text-sky-400 text-[9px] font-mono">
              {savedFilters.length}
            </span>
          )}
        </button>

        {/* Dropdown Menu */}
        <div className="hidden group-hover/filters:block absolute right-0 top-full mt-1 w-64 rounded-xl border border-border/70 bg-card p-2 shadow-2xl z-50">
          <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-border/30 px-1">
            <span className="text-[11px] font-semibold text-foreground">Saved Filters</span>
            {value.trim() && (
              <button
                onClick={() => setShowSavedModal(true)}
                className="flex items-center gap-1 text-[10px] text-sky-400 hover:text-sky-300 font-medium"
              >
                <BookmarkPlus className="h-3 w-3" />
                <span>Save Current</span>
              </button>
            )}
          </div>

          <div className="max-h-52 overflow-y-auto space-y-1">
            {savedFilters.length === 0 ? (
              <p className="text-[11px] text-muted-foreground/60 py-2 px-1 text-center italic">
                No saved filters yet
              </p>
            ) : (
              savedFilters.map((filter) => (
                <div
                  key={filter._id}
                  className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-muted/30 transition-colors group/item"
                >
                  <button
                    onClick={() => {
                      onChange(filter.query);
                      onSearch?.(filter.query);
                    }}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-foreground truncate">{filter.name}</span>
                      {filter.isShared ? (
                        <Globe className="h-2.5 w-2.5 text-sky-400 shrink-0" aria-label="Shared with workspace" />
                      ) : (
                        <Lock className="h-2.5 w-2.5 text-muted-foreground/50 shrink-0" aria-label="Private" />
                      )}
                    </div>
                    <p className="text-[9.5px] font-mono text-muted-foreground/60 truncate">{filter.query}</p>
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteSavedFilter(filter._id);
                    }}
                    className="opacity-0 group-hover/item:opacity-100 p-1 text-muted-foreground/40 hover:text-red-400 transition-opacity"
                    title="Delete filter"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
      </>)}

      {/* Query Help Popover */}
      {advanced && showHelp && (
        <div className="absolute right-0 top-full mt-2 w-80 rounded-xl border border-border/70 bg-card p-3 shadow-2xl z-50 text-[11px]">
          <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-border/30">
            <span className="font-semibold text-foreground">Query Syntax Guide</span>
            <button onClick={() => setShowHelp(false)} className="text-muted-foreground hover:text-foreground">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="space-y-2 text-muted-foreground">
            <p>
              Write queries using fields, operators, values, and logical <strong className="text-foreground">AND</strong> / <strong className="text-foreground">OR</strong>.
            </p>
            <div className="bg-muted/20 p-2 rounded-lg font-mono text-[10px] space-y-1 text-foreground/90">
              <p>assignee = me() AND status != Done</p>
              <p>sprint in openSprints() ORDER BY priority DESC</p>
              <p>storyPoints &gt;= 5 AND type = bug</p>
              <p>dueDate &lt;= now()</p>
            </div>
            <div className="pt-1 text-[10px] space-y-0.5 text-muted-foreground/75">
              <p><strong className="text-sky-400">Functions:</strong> me(), openSprints(), startOfWeek(), now()</p>
              <p><strong className="text-sky-400">Operators:</strong> =, !=, &gt;, &lt;, &gt;=, &lt;=, ~, in, not in</p>
            </div>
          </div>
        </div>
      )}

      {/* Visual Builder Modal / Dropdown */}
      {showBuilder && (
        <div className="absolute left-0 top-full mt-2 w-full max-w-xl rounded-xl border border-border/70 bg-card p-3.5 shadow-2xl z-50">
          <div className="flex items-center justify-between pb-2 mb-3 border-b border-border/30">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-sky-400" />
              <span className="text-[12px] font-semibold text-foreground">Visual Query Builder</span>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center rounded-lg border border-border/40 p-0.5 bg-background">
                <button
                  onClick={() => setConjunction("AND")}
                  className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-medium transition-colors",
                    conjunction === "AND" ? "bg-sky-500 text-black font-semibold" : "text-muted-foreground"
                  )}
                >
                  AND
                </button>
                <button
                  onClick={() => setConjunction("OR")}
                  className={cn(
                    "px-2 py-0.5 rounded text-[10px] font-medium transition-colors",
                    conjunction === "OR" ? "bg-sky-500 text-black font-semibold" : "text-muted-foreground"
                  )}
                >
                  OR
                </button>
              </div>
              <button onClick={() => setShowBuilder(false)} className="text-muted-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Rules List */}
          <div className="space-y-2 mb-3">
            {rules.map((rule, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <select
                  value={rule.field}
                  onChange={(e) => {
                    const newRules = [...rules];
                    newRules[idx].field = e.target.value;
                    setRules(newRules);
                  }}
                  className="h-8 bg-background border border-border/50 rounded-lg px-2 text-[11px] text-foreground outline-none"
                >
                  {COMMON_FIELDS.map((f) => (
                    <option key={f.value} value={f.value}>{f.label}</option>
                  ))}
                </select>

                <select
                  value={rule.op}
                  onChange={(e) => {
                    const newRules = [...rules];
                    newRules[idx].op = e.target.value;
                    setRules(newRules);
                  }}
                  className="h-8 bg-background border border-border/50 rounded-lg px-2 text-[11px] text-foreground outline-none"
                >
                  {OPERATORS.map((op) => (
                    <option key={op.value} value={op.value}>{op.label}</option>
                  ))}
                </select>

                <input
                  type="text"
                  value={rule.val}
                  placeholder="Value or function e.g. me(), Done"
                  onChange={(e) => {
                    const newRules = [...rules];
                    newRules[idx].val = e.target.value;
                    setRules(newRules);
                  }}
                  className="flex-1 h-8 bg-background border border-border/50 rounded-lg px-2 text-[11px] text-foreground outline-none font-mono"
                />

                <button
                  onClick={() => setRules(rules.filter((_, i) => i !== idx))}
                  disabled={rules.length === 1}
                  className="p-1.5 rounded-lg text-muted-foreground/50 hover:text-red-400 disabled:opacity-20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}

            <button
              onClick={() => setRules([...rules, { field: "priority", op: "=", val: "high" }])}
              className="text-[11px] text-sky-400 hover:text-sky-300 font-medium"
            >
              + Add Condition
            </button>
          </div>

          {/* Order By */}
          <div className="flex items-center gap-2 pt-2 border-t border-border/30 mb-3 text-[11px]">
            <span className="text-muted-foreground">Order by:</span>
            <select
              value={orderByField}
              onChange={(e) => setOrderByField(e.target.value)}
              className="h-7 bg-background border border-border/50 rounded-lg px-2 text-[11px] text-foreground outline-none"
            >
              <option value="priority">Priority</option>
              <option value="status">Status</option>
              <option value="dueDate">Due Date</option>
              <option value="storyPoints">Story Points</option>
              <option value="createdAt">Created Date</option>
            </select>
            <button
              onClick={() => setOrderDir(orderDir === "ASC" ? "DESC" : "ASC")}
              className="h-7 px-2 bg-muted/30 border border-border/40 rounded-lg text-[10px] font-mono text-muted-foreground hover:text-foreground"
            >
              {orderDir}
            </button>
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-2">
            <button
              onClick={() => setShowBuilder(false)}
              className="px-3 py-1.5 rounded-lg border border-border/50 text-[11px] text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
            <button
              onClick={applyVisualBuilder}
              className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-black font-semibold text-[11px] transition-colors"
            >
              Apply Filter
            </button>
          </div>
        </div>
      )}

      {/* Save Filter Modal */}
      {showSavedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="w-full max-w-sm rounded-xl border border-border/70 bg-card p-4 shadow-2xl">
            <h3 className="text-[13px] font-semibold text-foreground mb-1">Save Current Filter</h3>
            <p className="text-[11px] text-muted-foreground mb-3 font-mono truncate">{value}</p>

            <div className="space-y-3 mb-4">
              <div>
                <label className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">Filter Name</label>
                <input
                  type="text"
                  placeholder="e.g. My Open Bugs, Sprint Remaining"
                  value={filterName}
                  onChange={(e) => setFilterName(e.target.value)}
                  className="w-full h-8 mt-1 bg-background border border-border/50 rounded-lg px-2.5 text-[12px] text-foreground outline-none focus:border-sky-500/50"
                />
              </div>

              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isShared}
                  onChange={(e) => setIsShared(e.target.checked)}
                  className="accent-sky-500"
                />
                <span className="text-[11.5px] text-foreground/80">Share with everyone in workspace</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                onClick={() => setShowSavedModal(false)}
                className="px-3 py-1.5 rounded-lg border border-border/50 text-[11px] text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveFilter}
                disabled={!filterName.trim()}
                className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:opacity-40 text-black font-semibold text-[11px] transition-colors"
              >
                Save Filter
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
