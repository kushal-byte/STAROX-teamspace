import { useState, useEffect, useMemo } from "react";
import { Inbox, Plus, Sparkles, Link2, CheckCircle2, Archive, Code, Copy, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore, type PmxInsight } from "@/lib/pmxStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";

export default function PmxInsights() {
  const {
    projectId,
    insights,
    features,
    portal,
    fetchInsights,
    createInsight,
    updateInsight,
    deleteInsight,
    linkInsightToFeature,
    suggestFeatureLinks,
    fetchFeatures,
    fetchPortalConfig,
  } = usePmxStore();

  const [activeTab, setActiveTab] = useState<"new" | "processed" | "archived">("new");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [selectedInsightId, setSelectedInsightId] = useState<string | null>(null);

  // Linking State
  const [highlightText, setHighlightText] = useState("");
  const [targetFeatureId, setTargetFeatureId] = useState("");
  const [importance, setImportance] = useState<"nice_to_have" | "important" | "critical">("important");
  const [aiSuggestions, setAiSuggestions] = useState<any[]>([]);
  const [suggesting, setSuggesting] = useState(false);

  // New Insight Modal
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newRawText, setNewRawText] = useState("");
  const [newTitle, setNewTitle] = useState("");
  const [newSource, setNewSource] = useState<any>("manual");
  const [newCustomerEmail, setNewCustomerEmail] = useState("");

  // Widget Embed Modal
  const [widgetModalOpen, setWidgetModalOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    if (projectId) {
      fetchInsights();
      fetchFeatures();
      fetchPortalConfig();
    }
  }, [projectId, fetchInsights, fetchFeatures, fetchPortalConfig]);

  // Filtered insights
  const filteredInsights = useMemo(() => {
    return insights.filter((ins) => {
      if (ins.status !== activeTab) return false;
      if (sourceFilter !== "all" && ins.source !== sourceFilter) return false;
      return true;
    });
  }, [insights, activeTab, sourceFilter]);

  const activeInsight = useMemo(() => {
    if (selectedInsightId) {
      return insights.find((i) => i._id === selectedInsightId) || filteredInsights[0];
    }
    return filteredInsights[0];
  }, [insights, filteredInsights, selectedInsightId]);

  // Suggest features that share words with this note
  const handleRunAiSuggestions = async (ins: PmxInsight) => {
    setSuggesting(true);
    try {
      const suggestions = await suggestFeatureLinks(ins._id);
      setAiSuggestions(suggestions);
      if (suggestions[0]) {
        setTargetFeatureId(suggestions[0].featureId);
        setHighlightText(suggestions[0].highlight);
        setImportance(suggestions[0].importance);
      }
    } finally {
      setSuggesting(false);
    }
  };

  // Add Link
  const handleAddLink = async () => {
    if (!activeInsight || !targetFeatureId || !highlightText.trim()) return;
    await linkInsightToFeature(activeInsight._id, targetFeatureId, highlightText.trim(), importance);
    setHighlightText("");
    fetchInsights();
    fetchFeatures();
  };

  // Accept a suggestion directly
  const handleAcceptSuggestion = async (sugg: any) => {
    if (!activeInsight) return;
    await linkInsightToFeature(activeInsight._id, sugg.featureId, sugg.highlight, sugg.importance);
    setAiSuggestions(aiSuggestions.filter((s) => s.featureId !== sugg.featureId));
    fetchInsights();
    fetchFeatures();
  };

  // Process / Archive Note
  const handleSetStatus = async (insId: string, status: "processed" | "archived") => {
    await updateInsight(insId, { status });
  };

  // Create Insight
  const handleCreateInsight = async () => {
    if (!newRawText.trim()) return;
    await createInsight({
      rawText: newRawText.trim(),
      title: newTitle.trim() || undefined,
      source: newSource,
    });
    setNewRawText("");
    setNewTitle("");
    setNewModalOpen(false);
  };

  // The widget script is served by this web app, and posts to this API.
  const widgetHost = window.location.origin;
  const widgetApi = ((import.meta as any).env?.VITE_API_URL as string | undefined)?.replace(/\/+$/, "") || "http://localhost:8080/api";
  const widgetToken = portal?.widgetToken || portal?.publicToken || "";
  const widgetSnippet = `<script src="${widgetHost}/feedback-widget.js" data-token="${widgetToken || "token"}" data-api="${widgetApi}" async></script>`;

  const handleCopyWidget = () => {
    navigator.clipboard.writeText(widgetSnippet);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 md:px-8 py-6 space-y-6 max-w-[1300px] mx-auto text-foreground">
      {/* Top Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/50 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-400">
              <Inbox className="h-5 w-5" />
            </div>
            <h1 className="text-xl font-bold tracking-tight">Feedback</h1>
          </div>
          <p className="text-xs text-muted-foreground mt-1 max-w-xl">
            What customers tell you. Select a sentence to link it to a feature.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setWidgetModalOpen(true)}
            className="text-xs h-8 gap-1.5 border-border/70 hover:bg-muted"
          >
            <Code className="h-3.5 w-3.5" /> Capture Widget
          </Button>
          <Button
            size="sm"
            onClick={() => setNewModalOpen(true)}
            className="text-xs h-8 gap-1.5 bg-purple-500 hover:bg-purple-600 text-white font-medium shadow-sm"
          >
            <Plus className="h-3.5 w-3.5" /> Add feedback
          </Button>
        </div>
      </div>

      {/* Filter Bar & Tabs */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center p-1 rounded-lg bg-muted/40 border border-border/60 text-xs">
          <button
            onClick={() => setActiveTab("new")}
            className={cn("px-3 py-1 rounded-md transition-all font-medium flex items-center gap-1.5", activeTab === "new" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            Inbox ({insights.filter((i) => i.status === "new").length})
          </button>
          <button
            onClick={() => setActiveTab("processed")}
            className={cn("px-3 py-1 rounded-md transition-all font-medium flex items-center gap-1.5", activeTab === "processed" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            Processed ({insights.filter((i) => i.status === "processed").length})
          </button>
          <button
            onClick={() => setActiveTab("archived")}
            className={cn("px-3 py-1 rounded-md transition-all font-medium flex items-center gap-1.5", activeTab === "archived" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}
          >
            Archived ({insights.filter((i) => i.status === "archived").length})
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Source:</span>
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="bg-card/50 border border-border/60 rounded-md px-2 py-1 text-xs"
          >
            <option value="all">All Channels</option>
            <option value="intercom">Intercom</option>
            <option value="zendesk">Zendesk</option>
            <option value="canny">Canny</option>
            <option value="slack">Slack</option>
            <option value="form">Intake Form</option>
            <option value="email">Email</option>
            <option value="widget">Web Widget</option>
            <option value="manual">Manual Entry</option>
          </select>
        </div>
      </div>

      {/* Main Split Layout: Left List + Right Detail & Linking Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[550px]">
        {/* Left List (5 cols) */}
        <div className="lg:col-span-5 space-y-2.5 overflow-y-auto max-h-[650px] pr-1">
          {filteredInsights.length === 0 ? (
            <div className="py-16 text-center border border-dashed border-border/60 rounded-xl bg-card/20">
              <Inbox className="h-8 w-8 mx-auto text-muted-foreground/60 mb-2" />
              <p className="text-xs font-semibold text-foreground">No insights in {activeTab}</p>
              <p className="text-[11px] text-muted-foreground max-w-xs mx-auto mt-0.5">
                Feedback arriving via integrations or widgets will automatically land here.
              </p>
            </div>
          ) : (
            filteredInsights.map((ins) => {
              const isSelected = activeInsight?._id === ins._id;
              return (
                <div
                  key={ins._id}
                  onClick={() => {
                    setSelectedInsightId(ins._id);
                    setAiSuggestions([]);
                  }}
                  className={cn(
                    "p-3.5 rounded-xl border transition-all cursor-pointer space-y-2",
                    isSelected
                      ? "border-purple-500/60 bg-purple-500/[0.04] shadow-sm"
                      : "border-border/60 bg-card/30 hover:border-border"
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.2 rounded bg-muted/60 text-muted-foreground">
                      {ins.source}
                    </span>
                    <span className="text-[10px] text-muted-foreground font-mono">
                      {new Date(ins.createdAt).toLocaleDateString()}
                    </span>
                  </div>

                  <h4 className="text-xs font-semibold text-foreground line-clamp-1">
                    {ins.title || ins.rawText.slice(0, 50)}
                  </h4>

                  <p className="text-[11px] text-muted-foreground line-clamp-2">
                    {ins.rawText}
                  </p>

                  <div className="flex items-center justify-between pt-1 border-t border-border/40 text-[10px]">
                    <span className="text-muted-foreground">
                      {ins.customerName || ins.customerEmail || "Anonymous Visitor"}
                      {ins.customerMrr ? ` · $${ins.customerMrr}/mo` : ""}
                    </span>
                    <Badge variant="outline" className="text-[10px] px-1 py-0 font-mono">
                      {ins.links?.length || 0} link{ins.links?.length === 1 ? "" : "s"}
                    </Badge>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Right Detail & Linking Workbench (7 cols) */}
        <div className="lg:col-span-7">
          {!activeInsight ? (
            <div className="h-full flex items-center justify-center p-12 border rounded-xl border-border/60 bg-card/20 text-xs text-muted-foreground">
              Select an insight from the inbox to analyze and link to roadmap features.
            </div>
          ) : (
            <div className="rounded-xl border border-border/60 bg-card/35 p-5 space-y-5">
              {/* Header */}
              <div className="flex flex-col gap-3 pb-4 border-b border-border/50 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-purple-500/10 text-purple-400 border border-purple-500/20 font-bold">
                      {activeInsight.source}
                    </span>
                    <h3 className="text-sm font-bold text-foreground">
                      {activeInsight.title || "Feedback Note"}
                    </h3>
                  </div>
                  <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1">
                    <span>From: <strong className="text-foreground">{activeInsight.customerName || activeInsight.customerEmail || "User"}</strong></span>
                    {activeInsight.customerMrr ? (
                      <span className="text-emerald-400 font-mono">${activeInsight.customerMrr} MRR</span>
                    ) : null}
                    {activeInsight.customerSegment && (
                      <span className="capitalize px-1.5 py-0.2 rounded bg-muted/60 font-mono text-[10px]">
                        {activeInsight.customerSegment}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleSetStatus(activeInsight._id, "processed")}
                    className="h-7 text-xs border-border/60 hover:bg-muted gap-1"
                  >
                    <CheckCircle2 className="h-3 w-3 text-emerald-400" /> Mark Processed
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleSetStatus(activeInsight._id, "archived")}
                    className="h-7 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Archive className="h-3 w-3 mr-1" /> Archive
                  </Button>
                </div>
              </div>

              {/* Raw Text Box with selection helper */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="font-semibold uppercase text-[10px]">Customer Feedback Transcript</span>
                  <span className="text-[11px] italic">Select text below to highlight into a feature link</span>
                </div>
                <div
                  onMouseUp={() => {
                    const sel = window.getSelection()?.toString();
                    if (sel && sel.trim().length > 3) {
                      setHighlightText(sel.trim());
                    }
                  }}
                  className="p-4 rounded-xl border border-border/60 bg-background/70 text-xs leading-relaxed select-text font-serif text-foreground/90 whitespace-pre-wrap min-h-[100px]"
                >
                  {activeInsight.rawText}
                </div>
              </div>

              {/* Highlight-to-Feature Linking Workbench (R4.2) */}
              <div className="p-4 rounded-xl border border-purple-500/20 bg-purple-500/[0.02] space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-bold text-purple-400">
                    <Link2 className="h-4 w-4" />
                    <span>Link Highlight to Feature</span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleRunAiSuggestions(activeInsight)}
                    disabled={suggesting}
                    className="h-6 text-[11px] text-purple-400 hover:text-purple-300 gap-1"
                  >
                    <Sparkles className={cn("h-3 w-3", suggesting && "animate-spin")} />
                    {suggesting ? "Finding matches..." : "Suggest features"}
                  </Button>
                </div>

                <div className="space-y-2 text-xs">
                  <div>
                    <label className="text-[10px] text-muted-foreground uppercase font-semibold">
                      Highlighted Quote / Sentence
                    </label>
                    <Input
                      value={highlightText}
                      onChange={(e) => setHighlightText(e.target.value)}
                      placeholder="Select text above or type a customer requirement..."
                      className="h-7 text-xs mt-1"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] text-muted-foreground uppercase font-semibold">
                        Target Feature
                      </label>
                      <select
                        value={targetFeatureId}
                        onChange={(e) => setTargetFeatureId(e.target.value)}
                        className="w-full mt-1 bg-background border border-border/70 rounded-md px-2 py-1 text-xs text-foreground focus:outline-none"
                      >
                        <option value="">Select Feature...</option>
                        {features.map((f) => (
                          <option key={f._id} value={f._id}>{f.title} ({f.kind})</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[10px] text-muted-foreground uppercase font-semibold">
                        Customer Importance
                      </label>
                      <select
                        value={importance}
                        onChange={(e) => setImportance(e.target.value as any)}
                        className="w-full mt-1 bg-background border border-border/70 rounded-md px-2 py-1 text-xs text-foreground focus:outline-none"
                      >
                        <option value="nice_to_have">Nice to have (1x weight)</option>
                        <option value="important">Important (2x weight)</option>
                        <option value="critical">Critical / Dealbreaker (3x weight)</option>
                      </select>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    onClick={handleAddLink}
                    disabled={!targetFeatureId || !highlightText.trim()}
                    className="w-full text-xs h-7 bg-purple-500 hover:bg-purple-600 text-white font-medium mt-1"
                  >
                    <Link2 className="h-3 w-3 mr-1" /> Confirm Feature Link
                  </Button>
                </div>

                {/* Suggestions */}
                {aiSuggestions.length > 0 && (
                  <div className="space-y-1.5 pt-2 border-t border-purple-500/20">
                    <span className="text-[10px] text-purple-300 font-bold uppercase">
                      Possible matches
                    </span>
                    <div className="space-y-1.5">
                      {aiSuggestions.map((sugg, idx) => (
                        <div
                          key={idx}
                          className="p-2 rounded-lg border border-purple-500/30 bg-background/80 text-[11px] flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="font-semibold text-foreground">{sugg.featureTitle}</span>
                            <p className="text-[10px] text-muted-foreground truncate italic">"{sugg.highlight}"</p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-[10px] font-mono text-purple-400">
                              {Math.round(sugg.confidence * 100)}%
                            </span>
                            <Button
                              size="sm"
                              onClick={() => handleAcceptSuggestion(sugg)}
                              className="h-6 text-[10px] bg-purple-500 hover:bg-purple-600 text-white px-2"
                            >
                              Accept
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Existing Linked Features List */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-muted-foreground uppercase">
                  Linked Roadmap Features ({activeInsight.links?.length || 0})
                </span>
                <div className="space-y-2">
                  {(!activeInsight.links || activeInsight.links.length === 0) ? (
                    <p className="text-[11px] text-muted-foreground italic">No features linked yet.</p>
                  ) : (
                    activeInsight.links.map((link, idx) => {
                      const feat = features.find((f) => f._id === link.featureId);
                      return (
                        <div
                          key={idx}
                          className="p-3 rounded-lg border border-border/50 bg-background/50 flex items-center justify-between text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-foreground">{feat?.title || "Feature"}</span>
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[10px] px-1.5 py-0 capitalize",
                                  link.importance === "critical" ? "text-rose-400 border-rose-400/30" : "text-purple-400 border-purple-400/30"
                                )}
                              >
                                {link.importance.replace("_", " ")}
                              </Badge>
                            </div>
                            <p className="text-[11px] text-muted-foreground italic mt-0.5">
                              "{link.highlight}"
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Manual Insight Modal */}
      <Dialog open={newModalOpen} onOpenChange={setNewModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Plus className="h-4 w-4 text-purple-400" />
              Capture Customer Insight
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Add user feedback, interview transcripts, or sales call notes.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div>
              <label className="text-[11px] text-muted-foreground font-semibold">Title (optional)</label>
              <Input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g. Enterprise Security Questionnaire"
                className="text-xs mt-1"
              />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground font-semibold">Source Channel</label>
              <select
                value={newSource}
                onChange={(e) => setNewSource(e.target.value)}
                className="w-full mt-1 bg-background border border-border/70 rounded-md px-2 py-1.5 text-xs text-foreground focus:outline-none"
              >
                <option value="manual">Manual Call Note</option>
                <option value="slack">Slack Channel</option>
                <option value="email">Direct Email</option>
                <option value="intercom">Intercom Conversation</option>
                <option value="zendesk">Zendesk Ticket</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground font-semibold">Raw Transcript / Feedback</label>
              <textarea
                value={newRawText}
                onChange={(e) => setNewRawText(e.target.value)}
                rows={4}
                placeholder="Paste the user's exact words, quotes, and requested capabilities..."
                className="w-full mt-1 p-2 bg-background border border-border/70 rounded-md text-xs text-foreground focus:outline-none"
              />
            </div>
          </div>

          <DialogFooter className="flex items-center justify-between">
            <Button size="sm" variant="outline" onClick={() => setNewModalOpen(false)} className="text-xs h-8">
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleCreateInsight}
              disabled={!newRawText.trim()}
              className="text-xs h-8 bg-purple-500 hover:bg-purple-600 text-white font-medium"
            >
              Save Note
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Widget Snippet Modal (R4.8) */}
      <Dialog open={widgetModalOpen} onOpenChange={setWidgetModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-sm font-bold flex items-center gap-2">
              <Code className="h-4 w-4 text-purple-400" />
              Embeddable Feedback Capture Widget
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Embed this script in your web app to let users submit feedback directly into this inbox.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <p className="text-muted-foreground">
              Add this HTML snippet before the closing <code>&lt;/body&gt;</code> tag on your website:
            </p>

            <div className="relative">
              <pre className="p-3 pr-20 rounded-lg bg-muted/60 border border-border/60 text-[11px] font-mono text-purple-300 whitespace-pre-wrap break-all">
                {widgetSnippet}
              </pre>
              <Button
                size="sm"
                onClick={handleCopyWidget}
                className="absolute right-2 top-2 h-6 text-[10px] bg-purple-500 hover:bg-purple-600 text-white"
              >
                {copiedCode ? <Check className="h-3 w-3 mr-1" /> : <Copy className="h-3 w-3 mr-1" />}
                {copiedCode ? "Copied" : "Copy"}
              </Button>
            </div>

          </div>

          <DialogFooter>
            <Button size="sm" variant="outline" onClick={() => setWidgetModalOpen(false)} className="text-xs h-8">
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
