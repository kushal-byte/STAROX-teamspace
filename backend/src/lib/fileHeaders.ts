import type { Response } from "express";

// Types a browser can show without running anything inside them. The stored
// type comes from the uploader, so everything else is only ever downloaded.
const SHOW_IN_BROWSER = /^(image\/(png|jpe?g|gif|webp|avif|bmp)|video\/(mp4|webm|ogg|quicktime)|audio\/(mpeg|mp4|ogg|wav|x-wav|webm|aac)|application\/pdf|text\/plain)$/;

/** Headers for serving a file somebody uploaded. */
export function setUploadHeaders(res: Response, filename: string, storedType?: string) {
  const type = (storedType || "").split(";")[0].trim().toLowerCase();
  const show = SHOW_IN_BROWSER.test(type);
  const name = encodeURIComponent(filename).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  res.setHeader("Content-Type", show ? type : "application/octet-stream");
  res.setHeader("Content-Disposition", `${show ? "inline" : "attachment"}; filename*=UTF-8''${name}`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!show) res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
}
