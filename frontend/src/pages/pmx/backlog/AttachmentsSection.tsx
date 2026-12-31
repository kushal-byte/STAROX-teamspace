import { useState, useRef } from "react";
import { Paperclip, Upload, Trash2, ExternalLink, Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePmxStore, type PmxExecutionTask, type PmxTaskAttachment } from "@/lib/pmxStore";
import { useToast } from "@/components/ui/use-toast";
import { openTaskAttachment, useAttachmentObjectUrl } from "@/lib/pmxAttachments";


interface AttachmentsSectionProps {
  task: PmxExecutionTask;
  onUpdate: (id: string, patch: Record<string, any>) => Promise<void>;
}

const COVER_COLORS = [
  { id: "none", label: "None", class: "bg-transparent border-dashed" },
  { id: "slate", label: "Slate", class: "bg-slate-700 border-slate-600" },
  { id: "blue", label: "Blue", class: "bg-sky-600 border-sky-500" },
  { id: "emerald", label: "Emerald", class: "bg-emerald-600 border-emerald-500" },
  { id: "amber", label: "Amber", class: "bg-amber-600 border-amber-500" },
  { id: "rose", label: "Rose", class: "bg-rose-600 border-rose-500" },
  { id: "purple", label: "Purple", class: "bg-purple-600 border-purple-500" },
];

export default function AttachmentsSection({ task, onUpdate }: AttachmentsSectionProps) {
  const { uploadTaskAttachment, deleteTaskAttachment } = usePmxStore();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const attachments = task.attachments || [];

  const handleFileUpload = async (file: File) => {
    try {
      setUploading(true);
      await uploadTaskAttachment(task._id, file);
      toast({ title: "Attachment uploaded successfully." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Upload failed", description: err.message });
    } finally {
      setUploading(false);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFileUpload(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFileUpload(file);
  };

  const handleDeleteAttachment = async (attachmentId: string) => {
    try {
      await deleteTaskAttachment(task._id, attachmentId);
      if (task.coverAttachmentId === attachmentId) {
        await onUpdate(task._id, { coverAttachmentId: null });
      }
      toast({ title: "Attachment removed." });
    } catch (err: any) {
      toast({ variant: "destructive", title: "Failed to remove", description: err.message });
    }
  };

  const handleSetCoverAttachment = async (attachment: PmxTaskAttachment) => {
    const isCurrentCover =
      task.coverAttachmentId === attachment.id ||
      (attachment.fileId && task.coverAttachmentId === attachment.fileId);
    if (isCurrentCover) {
      await onUpdate(task._id, { coverAttachmentId: null });
    } else {
      await onUpdate(task._id, { coverAttachmentId: attachment.id, coverColor: null });
    }
  };

  const handleSelectCoverColor = async (colorId: string) => {
    if (colorId === "none") {
      await onUpdate(task._id, { coverColor: null });
    } else {
      await onUpdate(task._id, { coverColor: colorId, coverAttachmentId: null });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold flex items-center gap-1.5">
          <Paperclip className="h-3.5 w-3.5" /> Attachments & Card Cover
        </p>
        <div className="flex items-center gap-2">
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="text-[11px] text-sky-400 hover:text-sky-300 font-medium inline-flex items-center gap-1 transition-colors"
          >
            <Upload className="h-3 w-3" /> {uploading ? "Uploading..." : "Upload file"}
          </button>
        </div>
      </div>

      <input ref={fileInputRef} type="file" onChange={handleFileInputChange} className="hidden" />

      {/* Cover Color Picker */}
      <div className="flex items-center gap-2 bg-muted/20 border border-border/30 rounded-lg p-2">
        <span className="text-[11px] text-muted-foreground font-medium shrink-0">Cover color:</span>
        <div className="flex items-center gap-1.5 flex-wrap">
          {COVER_COLORS.map((c) => {
            const isSelected = (!task.coverAttachmentId && (task.coverColor || "none") === c.id);
            return (
              <button
                key={c.id}
                onClick={() => handleSelectCoverColor(c.id)}
                className={cn(
                  "h-5 w-5 rounded-md border flex items-center justify-center transition-transform hover:scale-110",
                  c.class,
                  isSelected ? "ring-2 ring-sky-400 scale-110" : "border-border/40"
                )}
                title={c.label}
              >
                {isSelected && <Check className="h-3 w-3 text-white drop-shadow" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Drag & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        className={cn(
          "border-2 border-dashed rounded-lg p-4 text-center cursor-pointer transition-colors",
          isDragging ? "border-sky-500 bg-sky-500/10" : "border-border/40 hover:border-border/80 bg-muted/10"
        )}
      >
        <Upload className="h-5 w-5 text-muted-foreground mx-auto mb-1" />
        <p className="text-[11.5px] text-foreground/80 font-medium">
          Drag & drop files here, or <span className="text-sky-400">browse</span>
        </p>
        <p className="text-[10px] text-muted-foreground/60 mt-0.5">Images, PDFs, documents stored in GridFS</p>
      </div>

      {/* Attachments List */}
      {attachments.length > 0 && (
        <div className="space-y-2">
          {attachments.map((att) => {
            const isImage = !!att.fileId && (att.mime || "").startsWith("image/");
            const isCover =
              task.coverAttachmentId === att.id ||
              (att.fileId && task.coverAttachmentId === att.fileId);

            return (
              <div
                key={att.id || att.fileId}
                className={cn(
                  "flex items-center gap-2.5 p-2 rounded-lg border transition-colors",
                  isCover ? "border-sky-500/60 bg-sky-500/5" : "border-border/30 bg-card/40 hover:bg-muted/20"
                )}
              >
                {isImage ? (
                  <AttachmentThumb taskId={task._id} att={att} />
                ) : (
                  <div className="h-10 w-10 rounded bg-muted/40 border border-border/40 flex items-center justify-center shrink-0">
                    <Paperclip className="h-4 w-4 text-muted-foreground" />
                  </div>
                )}

                <div className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => openTaskAttachment(task._id, att)}
                    className="max-w-full text-left text-[12px] font-medium text-foreground hover:text-sky-400 truncate flex items-center gap-1"
                  >
                    <span className="truncate">{att.name}</span>
                    <ExternalLink className="h-2.5 w-2.5 text-muted-foreground/60 shrink-0" />
                  </button>
                  <p className="text-[10px] text-muted-foreground/60">
                    {`${att.size ? `${(att.size / 1024).toFixed(1)} KB · ` : ""}${att.mime || "Document"}`}
                  </p>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {isImage && (
                    <button
                      onClick={() => handleSetCoverAttachment(att)}
                      className={cn(
                        "text-[10.5px] px-2 py-0.5 rounded border transition-colors",
                        isCover
                          ? "bg-sky-500 text-black font-semibold border-sky-400"
                          : "border-border/40 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {isCover ? "Cover" : "Set cover"}
                    </button>
                  )}
                  <button
                    onClick={() => handleDeleteAttachment(att.id)}
                    className="p-1.5 text-muted-foreground/40 hover:text-red-400 rounded transition-colors"
                    title="Remove attachment"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function AttachmentThumb({ taskId, att }: { taskId: string; att: PmxTaskAttachment }) {
  const src = useAttachmentObjectUrl(taskId, att);
  return src ? (
    <img src={src} alt={att.name} className="h-10 w-10 rounded object-cover border border-border/40 shrink-0" />
  ) : (
    <div className="h-10 w-10 rounded bg-muted/40 border border-border/40 shrink-0" />
  );
}
