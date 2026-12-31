export interface WireBadgeData {
  unreadCount: number;
  hasMention: boolean;
}

export function calculateWireUnreadBadge(
  conversations: Array<{ unreadCount?: number; hasMention?: boolean; isMuted?: boolean }> = [],
  unreadSummary?: { unreadConversations?: number; mentions?: number }
): WireBadgeData {
  let unreadCount = 0;
  let hasMention = (unreadSummary?.mentions || 0) > 0;

  for (const c of conversations) {
    if (c.isMuted) continue;
    const count = c.unreadCount || 0;
    unreadCount += count;
    if (c.hasMention) {
      hasMention = true;
    }
  }

  if (unreadCount === 0 && (unreadSummary?.unreadConversations || 0) > 0) {
    unreadCount = unreadSummary?.unreadConversations || 0;
  }

  return { unreadCount, hasMention };
}

export function formatInTabTitle(baseTitle: string, unreadCount: number, hasMention: boolean): string {
  const cleanBase = baseTitle.replace(/^(\*\s*)?(\(\d+\)\s*)?/, "").trim() || "Starox Wire";
  if (hasMention && unreadCount > 0) {
    return `* (${unreadCount}) ${cleanBase}`;
  }
  if (hasMention) {
    return `* ${cleanBase}`;
  }
  if (unreadCount > 0) {
    return `(${unreadCount}) ${cleanBase}`;
  }
  return cleanBase;
}

const originalFaviconHref = "/assets/icons/favicon-cropped.png";
let cachedImage: HTMLImageElement | null = null;

export function updateFaviconDot(hasUnread: boolean, hasMention: boolean): void {
  if (typeof document === "undefined") return;

  const links = Array.from(document.querySelectorAll<HTMLLinkElement>("link[rel*='icon']"));
  if (links.length === 0) return;

  if (!hasUnread && !hasMention) {
    for (const link of links) {
      if (link.dataset.badged === "true") {
        link.href = originalFaviconHref;
        delete link.dataset.badged;
      }
    }
    return;
  }

  const applyCanvasBadge = (img: HTMLImageElement) => {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, 64, 64);
      ctx.drawImage(img, 0, 0, 64, 64);

      // Dot color: red if mention, sky blue for regular unread
      const dotColor = hasMention ? "#ef4444" : "#0ea5e9";
      const x = 50;
      const y = 14;
      const radius = 10;

      // Outer ring for contrast on both dark and light browser themes
      ctx.beginPath();
      ctx.arc(x, y, radius + 2, 0, 2 * Math.PI);
      ctx.fillStyle = "#ffffff";
      ctx.fill();

      // Inner dot
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
      ctx.fillStyle = dotColor;
      ctx.fill();

      const badgedDataUrl = canvas.toDataURL("image/png");
      for (const link of links) {
        link.dataset.badged = "true";
        link.href = badgedDataUrl;
      }
    } catch {
      // Non-critical badge drawing fallback
    }
  };

  if (!cachedImage) {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      cachedImage = img;
      applyCanvasBadge(img);
    };
    img.src = originalFaviconHref;
  } else {
    applyCanvasBadge(cachedImage);
  }
}

export function resetInTabBadges(): void {
  if (typeof document === "undefined") return;
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>("link[rel*='icon']"));
  for (const link of links) {
    if (link.dataset.badged === "true") {
      link.href = originalFaviconHref;
      delete link.dataset.badged;
    }
  }
  const clean = document.title.replace(/^(\*\s*)?(\(\d+\)\s*)?/, "").trim();
  if (clean) document.title = clean;
}
