import { useEffect, useState } from "react";
import { getPmxHeaders, type PmxTaskAttachment } from "@/lib/pmxStore";

const API_URL = (import.meta as any).env.VITE_API_URL || "http://localhost:8080/api";

// The attachment download route needs the Bearer token, which a bare
// <img src> / <a href> can't send — so files are fetched and handed to the
// browser as object URLs instead.
async function fetchAttachmentBlob(taskId: string, attachmentId: string): Promise<Blob | null> {
  const { Authorization } = await getPmxHeaders();
  const res = await fetch(`${API_URL}/pmx/tasks/${taskId}/attachments/${attachmentId}`, { headers: { Authorization } });
  if (!res.ok) return null;
  return res.blob();
}

export function useAttachmentObjectUrl(taskId: string, att: PmxTaskAttachment | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const attId = att?.fileId ? att.id : null;

  useEffect(() => {
    if (!attId) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    fetchAttachmentBlob(taskId, attId)
      .then((blob) => {
        if (cancelled || !blob) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [taskId, attId]);

  return url;
}

// A tab showing a blob: URL counts as this app's own origin, so only types that
// can't run code may be opened. The API sends anything else as a plain download.
const OPENS_IN_TAB = /^(image\/(?!svg)|video\/|audio\/|application\/pdf|text\/plain)/;

/** Opens a stored file in a new tab, or downloads it if it isn't safe to show. */
export async function openTaskAttachment(taskId: string, att: PmxTaskAttachment) {
  // Open the tab synchronously so the popup blocker treats it as user-initiated.
  const win = window.open("", "_blank");
  const blob = await fetchAttachmentBlob(taskId, att.id).catch(() => null);
  if (!blob) {
    win?.close();
    return;
  }
  const objectUrl = URL.createObjectURL(blob);
  if (OPENS_IN_TAB.test(blob.type)) {
    if (win) win.location.href = objectUrl;
  } else {
    win?.close();
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = att.name;
    link.click();
  }
  setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}
